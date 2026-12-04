/** Ticket 011 (US-065~070): Sage-owned matter ↔ workspace links.
 *
 * The trail is the store. Every link, unlink and default-environment change is one appended record
 * with its own id, instant and actor reference; the current association set is the **fold** of that
 * trail, so "可追溯" is not a second feature bolted onto a mutable table — the history *is* the
 * state. Nothing here reads file content: a link names a workspace that the adopted-workspace
 * registry already reported, and nothing else.
 *
 * Preferences and links share this file because they are the same fact family (which environments
 * this matter runs in); a second store would be a second home for it.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

const MAX_TRAIL_BYTES = 4 * 1024 * 1024

export type MatterLinkAction = 'linked' | 'unlinked' | 'default-set' | 'default-cleared'

import type { MatterLinkState, MatterLinkTrailRecord, MatterLinkView } from '../../appservice/contracts.js'
export type MatterLinkRecord = MatterLinkTrailRecord
export type { MatterLinkState, MatterLinkView }

export interface MatterLinkStore {
  readonly snapshot: () => MatterLinkState
  readonly link: (input: { readonly matterRef: string, readonly workspaceRef: string, readonly workspacePath: string, readonly actorRef: string }) => MatterLinkState
  readonly unlink: (input: { readonly matterRef: string, readonly workspaceRef: string, readonly actorRef: string }) => MatterLinkState
  readonly setDefault: (input: { readonly matterRef: string, readonly workspaceRef: string, readonly actorRef: string }) => MatterLinkState
  readonly clearDefault: (input: { readonly matterRef: string, readonly actorRef: string }) => MatterLinkState
  /**
   * The matter's default environment, or why that question could not be answered.
   *
   * It used to answer a bare `string | undefined`, which made "this matter has no default" and
   * "the trail cannot be read" the same value. Two consumers turned that into fail-open behaviour:
   * `verifyEnvironment` skipped its dispatch check (`chosen === undefined` → ok), and the plans
   * premises reported `environmentRef: null` with `state: 'read'`. The snapshot says `unavailable`
   * for the same read — one fact, two answers.
   */
  readonly defaultOf: (matterRef: string) =>
    | { readonly state: 'read', readonly workspaceRef: string | undefined }
    | { readonly state: 'unavailable', readonly code: string }
}

export interface MatterLinkStoreDeps {
  readonly linksDir: string
  readonly now: () => string
  readonly nextId: () => string
}

const ACTIONS: readonly MatterLinkAction[] = ['linked', 'unlinked', 'default-set', 'default-cleared']

function parseRecord(value: unknown): MatterLinkRecord | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (typeof record.linkId !== 'string' || record.linkId === '') return undefined
  if (typeof record.at !== 'string' || typeof record.matterRef !== 'string' || record.matterRef === '') return undefined
  if (typeof record.actorRef !== 'string' || record.actorRef === '') return undefined
  if (typeof record.action !== 'string' || !ACTIONS.includes(record.action as MatterLinkAction)) return undefined
  const workspaceRef = record.workspaceRef
  if (record.action === 'default-cleared') {
    if (workspaceRef !== undefined) return undefined
    return { linkId: record.linkId, at: record.at, action: 'default-cleared', matterRef: record.matterRef, actorRef: record.actorRef }
  }
  if (typeof workspaceRef !== 'string' || workspaceRef === '') return undefined
  return { linkId: record.linkId, at: record.at, action: record.action as MatterLinkAction, matterRef: record.matterRef, workspaceRef, actorRef: record.actorRef }
}

/** Fold the trail into the current association set and defaults. */
export function foldLinks(trail: readonly MatterLinkRecord[]): { links: readonly MatterLinkView[], defaults: ReadonlyMap<string, string> } {
  const links = new Map<string, MatterLinkView>()
  const defaults = new Map<string, string>()
  const key = (matterRef: string, workspaceRef: string): string => `${matterRef}\u0000${workspaceRef}`
  for (const record of trail) {
    if (record.action === 'linked') {
      const ref = record.workspaceRef as string
      if (!links.has(key(record.matterRef, ref))) {
        links.set(key(record.matterRef, ref), { matterRef: record.matterRef, workspaceRef: ref, workspacePath: '', linkedAt: record.at, isDefault: false })
      }
      continue
    }
    if (record.action === 'unlinked') {
      links.delete(key(record.matterRef, record.workspaceRef as string))
      // Unlinking the default clears the default: an association that no longer exists cannot be
      // the environment a dispatch runs in (and nothing silently slides to another workspace).
      if (defaults.get(record.matterRef) === record.workspaceRef) defaults.delete(record.matterRef)
      continue
    }
    if (record.action === 'default-set') {
      const ref = record.workspaceRef as string
      // Only a currently linked workspace can become the default: a preference without a link
      // would make "the environment" a fact with no home.
      if (links.has(key(record.matterRef, ref))) defaults.set(record.matterRef, ref)
      continue
    }
    defaults.delete(record.matterRef)
  }
  return { links: [...links.values()], defaults }
}

export function createMatterLinkStore(deps: MatterLinkStoreDeps): MatterLinkStore {
  const trailFile = join(deps.linksDir, 'trail.jsonl')
  // Paths are presentation metadata for the fold; they live beside the trail, never inside it.
  const pathsFile = join(deps.linksDir, basename(DATA_FILES.matterLinksWorkspacePaths))

  const readTrail = (): MatterLinkRecord[] | undefined => {
    if (!existsSync(trailFile)) return []
    let text: string
    try {
      const bytes = readFileSync(trailFile)
      if (bytes.length > MAX_TRAIL_BYTES) return undefined
      const decoded = bytes.toString('utf8')
      if (!Buffer.from(decoded, 'utf8').equals(bytes)) return undefined
      text = decoded
    } catch {
      return undefined
    }
    const records: MatterLinkRecord[] = []
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue
      let value: unknown
      try {
        value = JSON.parse(line) as unknown
      } catch {
        // A corrupt line makes the whole trail untrustworthy: an association set folded from a
        // half-read history could silently drop a link.
        return undefined
      }
      const record = parseRecord(value)
      if (record === undefined) return undefined
      records.push(record)
    }
    return records
  }

  /**
   * Three states, never two (ADR-0392 D1). Only "the file does not exist" may fold to empty:
   * an unreadable paths file that returned `{}` let the next `rememberPath` rewrite the whole
   * table from an empty base, permanently dropping every other workspaceRef. Measured before the
   * fix: three entries became the single new one.
   */
  const readPaths = (): { readonly ok: true, readonly paths: Record<string, string> }
    | { readonly ok: false, readonly code: 'workspace-paths-unreadable' | 'workspace-paths-archive-failed' } => {
    if (!existsSync(pathsFile)) return { ok: true, paths: {} }
    let bytes: Buffer
    try {
      bytes = readFileSync(pathsFile)
    } catch {
      return { ok: false, code: 'workspace-paths-unreadable' }
    }
    try {
      // A lossy decode is a corrupted file, not a read: `readFileSync(…, 'utf8')` swaps invalid
      // bytes for U+FFFD and JSON still parses, so the next write would freeze the substitution
      // into the file forever (ADR-0392 D1, the same defect the bindings table had).
      const decoded = bytes.toString('utf8')
      if (!Buffer.from(decoded, 'utf8').equals(bytes)) throw new Error('workspace paths are not valid UTF-8')
      const value = JSON.parse(decoded) as unknown
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('workspace paths are not an object')
      }
      const out: Record<string, string> = {}
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        if (key === '' || typeof entry !== 'string' || entry === '') {
          throw new Error('workspace paths have an invalid entry')
        }
        out[key] = entry
      }
      return { ok: true, paths: out }
    } catch {
      try {
        const backups = readdirSync(deps.linksDir).filter((name) => name.startsWith(`${basename(pathsFile)}.corrupt-`))
        if (!backups.some((name) => readFileSync(join(deps.linksDir, name)).equals(bytes))) {
          writeFileSync(`${pathsFile}.corrupt-${deps.now().replaceAll(':', '-')}-${deps.nextId()}`, bytes, { mode: 0o600, flag: 'wx' })
        }
      } catch {
        return { ok: false, code: 'workspace-paths-archive-failed' }
      }
      return { ok: false, code: 'workspace-paths-unreadable' }
    }
  }

  /** D2: an unreadable paths file refuses every write. Reporting success over it would let the
   *  caller believe the link landed while the table stayed corrupt. */
  const rememberPath = (workspaceRef: string, workspacePath: string): { readonly ok: true } | { readonly ok: false, readonly code: string } => {
    mkdirSync(deps.linksDir, { recursive: true, mode: 0o700 })
    const read = readPaths()
    if (!read.ok) return read
    const paths = { ...read.paths }
    if (paths[workspaceRef] === workspacePath) return { ok: true }
    paths[workspaceRef] = workspacePath
    // ADR-0580: canonical write (byte shape gains the trailing newline; readPaths JSON.parse
    // is byte-tolerant). The failure keeps the workspace-paths-write-failed shape.
    if (!writeAtomicJson0600(pathsFile, paths).ok) return { ok: false, code: 'workspace-paths-write-failed' }
    return { ok: true }
  }

  const append = (record: MatterLinkRecord): void => {
    if (readTrail() === undefined) throw new Error('sage shell: matter link history unavailable')
    mkdirSync(deps.linksDir, { recursive: true, mode: 0o700 })
    appendFileSync(trailFile, `${JSON.stringify(record)}\n`, { mode: 0o600 })
  }

  const snapshot = (): MatterLinkState => {
    const trail = readTrail()
    if (trail === undefined) return { state: 'unavailable', code: 'matter-link-trail-unreadable', links: [], trail: [] }
    const folded = foldLinks(trail)
    const read = readPaths()
    // Unreadable paths is `unavailable`, not "read with empty paths": the surface would render a
    // matter as linked-but-pathless, and every downstream path comparison would answer `stale`
    // for a reason that is about the file, not about the workspace.
    if (!read.ok) return { state: 'unavailable', code: read.code, links: [], trail: [] }
    const paths = read.paths
    return {
      state: 'read',
      code: null,
      links: folded.links.map((link) => ({
        ...link,
        workspacePath: paths[link.workspaceRef] ?? '',
        isDefault: folded.defaults.get(link.matterRef) === link.workspaceRef,
      })),
      trail,
    }
  }

  return {
    snapshot,
    link(input) {
      const current = snapshot()
      // A name, not a throw. The caller's port contract returns states, and its catch-all turns
      // any exception into `matter-link-outcome-unknown` — a code that tells the user to read back
      // and retry, when the truth is that nothing happened and the paths file needs repair.
      if (current.state !== 'read') return current
      if (current.links.some((entry) => entry.matterRef === input.matterRef && entry.workspaceRef === input.workspaceRef)) return current
      // Fail closed before the trail append: a link whose path could not be recorded would leave
      // a trail record pointing at no path, which is worse than refusing the link.
      const recorded = rememberPath(input.workspaceRef, input.workspacePath)
      if (!recorded.ok) return { state: 'unavailable', code: recorded.code, links: [], trail: [] }
      append({ linkId: `link-${deps.nextId()}`, at: deps.now(), action: 'linked', matterRef: input.matterRef, workspaceRef: input.workspaceRef, actorRef: input.actorRef })
      return snapshot()
    },
    unlink(input) {
      const current = snapshot()
      if (current.state !== 'read') throw new Error('sage shell: matter link history unavailable')
      if (!current.links.some((entry) => entry.matterRef === input.matterRef && entry.workspaceRef === input.workspaceRef)) return current
      append({ linkId: `link-${deps.nextId()}`, at: deps.now(), action: 'unlinked', matterRef: input.matterRef, workspaceRef: input.workspaceRef, actorRef: input.actorRef })
      return snapshot()
    },
    setDefault(input) {
      const current = snapshot()
      if (current.state !== 'read') throw new Error('sage shell: matter link history unavailable')
      if (current.links.some((entry) => entry.matterRef === input.matterRef && entry.workspaceRef === input.workspaceRef && entry.isDefault)) return current
      if (!current.links.some((entry) => entry.matterRef === input.matterRef && entry.workspaceRef === input.workspaceRef)) return current
      append({ linkId: `link-${deps.nextId()}`, at: deps.now(), action: 'default-set', matterRef: input.matterRef, workspaceRef: input.workspaceRef, actorRef: input.actorRef })
      return snapshot()
    },
    clearDefault(input) {
      const current = snapshot()
      if (current.state !== 'read') throw new Error('sage shell: matter link history unavailable')
      if (!current.links.some((entry) => entry.matterRef === input.matterRef && entry.isDefault)) return current
      append({ linkId: `link-${deps.nextId()}`, at: deps.now(), action: 'default-cleared', matterRef: input.matterRef, actorRef: input.actorRef })
      return snapshot()
    },
    defaultOf(matterRef) {
      const trail = readTrail()
      // Same read, same answer as `snapshot`: an unreadable trail is `unavailable`, never "no
      // default was chosen". Callers that skip a check on `undefined` would otherwise fail open.
      if (trail === undefined) return { state: 'unavailable', code: 'matter-link-trail-unreadable' }
      return { state: 'read', workspaceRef: foldLinks(trail).defaults.get(matterRef) }
    },
  }
}
