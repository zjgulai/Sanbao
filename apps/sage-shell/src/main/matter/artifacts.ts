import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs"
import { isUnderRoot } from '../../profile/root-identity.js'
import { readJsonObjectWithCorruptBackup, writeAtomicBytes0600, writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'
/** Ticket 015 (US-031~038/040/042): artifact cards from the session's own observation feed.
 *
 * FW-004's chain, as evidenced by the base:
 *
 * - `workspaceFiles.changes` reports observations of instrumented filesystem operations — "frames
 *   report observations, not deltas" and "the OS is not watched". A change is therefore a **clue**,
 *   never a generation receipt: this store confirms every clue with a fresh `stat` and only then
 *   writes a card whose `ready` means "that exact version was readable".
 * - The card keeps the opaque `version` token; an open reads THAT version (the preview module), so
 *   a newer observation only updates the card — it never moves something already being viewed.
 * - Cards are candidates derived from clues and are worded as such; nothing here claims a
 *   deliverable was accepted, and no generator is ever re-run by any read path.
 */
import type { ArtifactCard, ArtifactKind, ArtifactObserveOutcome, ArtifactStatus } from '../../appservice/contracts.js'
import { inspectArtifactPreflight, type ArtifactPreflightSummary } from './artifact-preflight.js'
import { callBridgeAnswer } from '../workspace/workspace-files.js'
import { isRecord } from '../../base/record.js'

const MAX_OBSERVED = 1_000
const MAX_VERSION_HISTORY = 16
const MAX_SNAPSHOT_BYTES = 262_144
const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true })

function cloneRecord(entry: ArtifactRecord): ArtifactRecord {
  return {
    ...entry,
    ...(entry.preflight === undefined ? {} : { preflight: { ...entry.preflight } }),
    ...(entry.history === undefined ? {} : { history: entry.history.map((h) => ({ ...h })) }),
  }
}

export interface ArtifactHistorySnapshot {
  readonly version: string
  readonly savedAt: string
  readonly size: number | null
  readonly snapshotText?: string
}

export interface ArtifactRecord {
  readonly artifactId: string
  readonly matterRef: string
  /** Main-only: the workspace the clue arrived with, used to re-resolve the file scope. */
  readonly workspaceRoot: string
  /** Main-only: the file's absolute path. Never part of any projection. */
  readonly path: string
  name: string
  kind: ArtifactKind
  version: string
  bytes: number | null
  state: 'ready' | 'absent' | 'unconfirmed'
  observedAt: string
  preflight?: ArtifactPreflightSummary
  history?: readonly ArtifactHistorySnapshot[]
}

export interface ArtifactsStore {
  /** One bounded read of the changes feed + a confirming stat per clue; updates cards only. */
  readonly observe: (input: { readonly matterRef: string, readonly workspaceRoot: string }) => Promise<ArtifactObserveOutcome>
  readonly cardsFor: (matterRef: string) => readonly ArtifactCard[]
  readonly listAllCards?: () => readonly (ArtifactCard & { readonly matterRef: string })[]
  readonly recordFor: (artifactId: string) => ArtifactRecord | undefined
  /** F07 (Figma 帧 56): non-destructive rollback — writes `targetVersion` content and mints a new version (`v<N+1>`). */
  readonly restoreVersion?: (artifactId: string, targetVersion: string) =>
    | { readonly state: 'restored'; readonly artifactId: string; readonly version: string; readonly fromVersion: string }
    | { readonly state: 'unavailable'; readonly reason: string }
}

export interface ArtifactsStoreDeps {
  readonly filePath?: string
  readonly callBridge: BridgeCaller
  /** The stream half of the bridge, for the bounded `workspaceFiles/changes` read. */
  readonly streamCall: (endpoint: string, payload: readonly unknown[], onFrame: (frame: unknown) => boolean) => Promise<unknown>
  readonly now: () => string
  readonly nextId: () => string
  /** BR-68: canonical protected roots. A clue inside one is refused by name, never degraded
   *  into an empty card. Absent preserves the pre-BR-68 behaviour for existing callers. */
  readonly protectedRoots?: readonly string[]
  /** ADR-0670 T5-4: deliver observed ready artifacts to the lineage / thumbnail runtime. */
  readonly onObserved?: (input: {
    readonly matterRef: string
    readonly workspaceRoot: string
    readonly records: readonly {
      readonly artifactId: string
      readonly path: string
      readonly name: string
      readonly state: 'ready' | 'absent' | 'unconfirmed'
      readonly bytes: number | null
    }[]
  }) => void | Promise<void>
}

const CODE_EXTENSIONS = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'swift', 'json', 'yaml', 'yml', 'toml', 'ini', 'sh', 'bash', 'zsh', 'css', 'scss', 'sql', 'xml'])
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'])
const OFFICE_EXTENSIONS = new Set(['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp'])
const TEXT_EXTENSIONS = new Set(['txt', 'log', 'text'])

/** First-release viewer selection by extension; content decides readability, extension picks the lens. */
export function kindOf(name: string): ArtifactKind {
  const dot = name.lastIndexOf('.')
  const extension = dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
  if (extension === 'md' || extension === 'markdown') return 'markdown'
  if (extension === 'csv' || extension === 'tsv') return 'csv'
  if (extension === 'html' || extension === 'htm') return 'html'
  if (extension === 'pdf') return 'pdf'
  if (OFFICE_EXTENSIONS.has(extension)) return 'office'
  if (IMAGE_EXTENSIONS.has(extension)) return 'image'
  if (TEXT_EXTENSIONS.has(extension)) return 'text'
  if (CODE_EXTENSIONS.has(extension)) return 'code'
  return 'binary'
}

function nameOf(path: string): string {
  const parts = path.split('/')
  return parts[parts.length - 1] === '' ? path : parts[parts.length - 1]!
}

/** One clue from the feed, after consolidation (last observation per path wins). */
interface Clue {
  readonly path: string
  readonly version: string | null
  readonly absent: boolean
}

function cluesOf(frames: readonly unknown[]): { readonly clues: readonly Clue[], readonly ready: boolean } {
  const byPath = new Map<string, Clue>()
  let ready = false
  for (const frame of frames) {
    if (!isRecord(frame)) continue
    if (frame.kind === 'ready') {
      ready = true
      continue
    }
    if (frame.kind !== 'change' || !isRecord(frame.change)) continue
    const change = frame.change
    if (typeof change.absolutePath !== 'string' || change.absolutePath === '') continue
    if (change.absent === true) {
      byPath.set(change.absolutePath, { path: change.absolutePath, version: null, absent: true })
      continue
    }
    if (typeof change.version === 'string' && change.version !== '') {
      byPath.set(change.absolutePath, { path: change.absolutePath, version: change.version, absent: false })
    }
  }
  return { clues: [...byPath.values()].slice(-MAX_OBSERVED), ready }
}

export function createArtifacts(deps: ArtifactsStoreDeps): ArtifactsStore {
  const records: ArtifactRecord[] = []
  const persisted = readJsonObjectWithCorruptBackup(deps.filePath, (parsed) => Array.isArray(parsed.records))
  if (persisted !== null) {
    for (const row of persisted.records as ArtifactRecord[]) {
      if (row && typeof row.artifactId === 'string' && typeof row.matterRef === 'string') records.push(row)
    }
  }
  const persist = (): boolean => {
    if (deps.filePath === undefined) return true
    // ADR-0579: canonical byte shape gains the trailing newline; JSON.parse semantics unchanged.
    return writeAtomicJson0600(deps.filePath, { schemaVersion: 1, records }).ok
  }

  return {
    async observe(input) {
      const frames: unknown[] = []
      try {
        const answer = asBridgeAnswer(await deps.streamCall('workspaceFiles/changes', [{ workspaceRoot: input.workspaceRoot }], (frame) => {
          frames.push(frame)
          return frames.length < 256
        }))
        if (!answer.ok) return { state: 'refused', code: answer.code }
      } catch (error) {
        const code = isRecord(error) && typeof error.code === 'string' ? error.code : 'bridge-host-not-ready'
        return { state: 'refused', code }
      }
      const { clues, ready } = cluesOf(frames)
      if (!ready) return { state: 'refused', code: 'artifact-feed-not-ready' }
      const prevRecords = records.map(cloneRecord)
      let observed = 0
      for (const clue of clues) {
        observed += 1
        // BR-68: a clue that canonicalizes into a protected root is refused with a named code —
        // never read, never silently dropped. An unresolvable clue keeps the old stat-only path.
        if (deps.protectedRoots !== undefined && deps.protectedRoots.length > 0) {
          let canonical: string | null = null
          try { canonical = realpathSync(clue.path) } catch { canonical = null }
          if (canonical !== null && deps.protectedRoots.some((root) => isUnderRoot(canonical, root))) {
            records.splice(0, records.length, ...prevRecords)
            return { state: 'refused', code: 'artifact-source-protected' }
          }
        }
        const name = nameOf(clue.path)
        if (name.startsWith('.')) continue
        let record = records.find((entry) => entry.matterRef === input.matterRef && entry.path === clue.path)
        const upsert = (state: ArtifactRecord['state'], version: string, bytes: number | null): void => {
          const kind = kindOf(name)
          const now = deps.now()
          let preflight: ArtifactPreflightSummary | undefined
          let snapshotText: string | undefined
          if (state === 'ready' && existsSync(clue.path) && (bytes === null || bytes <= MAX_SNAPSHOT_BYTES)) {
            try {
              const st = lstatSync(clue.path)
              if (st.isFile() && !st.isSymbolicLink()) {
                const rawBytes = readFileSync(clue.path)
                preflight = inspectArtifactPreflight({ name, kind, bytes: rawBytes.byteLength, rawBytes })
                try {
                  snapshotText = UTF8_FATAL.decode(rawBytes)
                } catch {
                  // Non-UTF-8 binary payload: keep stat + preflight only.
                }
              }
            } catch { /* stat-only fallback */ }
          } else if (state === 'ready') {
            preflight = inspectArtifactPreflight({ name, kind, bytes })
          }
          const appendHistory = (prev: readonly ArtifactHistorySnapshot[] | undefined): readonly ArtifactHistorySnapshot[] | undefined => {
            if (state !== 'ready' || version === '') return prev
            const list = prev === undefined ? [] : [...prev]
            if (!list.some((h) => h.version === version)) {
              list.push({ version, savedAt: now, size: bytes, ...(snapshotText === undefined ? {} : { snapshotText }) })
            }
            return list.length > MAX_VERSION_HISTORY ? list.slice(list.length - MAX_VERSION_HISTORY) : list
          }
          if (record === undefined) {
            record = {
              artifactId: `art-${deps.nextId()}`,
              matterRef: input.matterRef,
              workspaceRoot: input.workspaceRoot,
              path: clue.path,
              name,
              kind,
              version,
              bytes,
              state,
              observedAt: now,
              ...(preflight === undefined ? {} : { preflight }),
              ...(state === 'ready' ? { history: appendHistory(undefined) ?? [] } : {}),
            }
            records.push(record)
            if (records.length > MAX_OBSERVED * 2) records.splice(0, records.length - MAX_OBSERVED * 2)
            return
          }
          record.name = name
          record.kind = kind
          record.version = version
          record.bytes = bytes
          record.state = state
          record.observedAt = now
          if (preflight !== undefined) record.preflight = preflight
          const nextHist = appendHistory(record.history)
          if (nextHist !== undefined) record.history = nextHist
        }
        if (clue.absent) {
          // The clue says gone; stat would only repeat it. Keep the last known version visible on
          // the card so the wording can say "观察时不存在" without erasing what it once was.
          if (record !== undefined) {
            record.state = 'absent'
            record.observedAt = deps.now()
          }
          continue
        }
        // Confirm the clue: only a fresh stat names a readable version (US-031/034).
        const stat = await callBridgeAnswer(deps.callBridge, 'workspaceFiles/stat', [{ workspaceRoot: input.workspaceRoot, path: clue.path }])
        if (!stat.ok) {
          if (stat.code === 'bridge-file-not-found') {
            if (record !== undefined) record.state = 'absent'
            continue
          }
          // A directory or an unreadable path is not an artifact; anything else stays unconfirmed.
          if (stat.code === 'bridge-file-not-regular') continue
          if (record !== undefined) {
            record.state = 'unconfirmed'
            record.observedAt = deps.now()
          } else {
            upsert('unconfirmed', clue.version ?? '', null)
          }
          continue
        }
        const result = stat.result
        const statVersion = isRecord(result) && typeof result.version === 'string' && result.version !== '' ? result.version : null
        const statBytes = isRecord(result) && typeof result.bytes === 'number' ? result.bytes : null
        if (statVersion === null || statVersion !== clue.version) {
          // The clue and the stat disagree: something moved between them; say unconfirmed, take nothing.
          if (record !== undefined) {
            record.state = 'unconfirmed'
            record.observedAt = deps.now()
          } else {
            upsert('unconfirmed', clue.version ?? '', statBytes)
          }
          continue
        }
        upsert('ready', statVersion, statBytes)
      }
      if (observed > 0 && !persist()) {
        records.splice(0, records.length, ...prevRecords)
        return { state: 'refused', code: 'persistence-unavailable' }
      }
      if (observed > 0 && deps.onObserved !== undefined) {
        const matterRecords = records
          .filter((entry) => entry.matterRef === input.matterRef && entry.state === 'ready')
          .map((entry) => ({
            artifactId: entry.artifactId,
            path: entry.path,
            name: entry.name,
            state: entry.state,
            bytes: entry.bytes,
          }))
        await Promise.resolve(deps.onObserved({
          matterRef: input.matterRef,
          workspaceRoot: input.workspaceRoot,
          records: matterRecords,
        })).catch(() => undefined)
      }
      return { state: 'observed', observed, cards: records.filter((entry) => entry.matterRef === input.matterRef).length }
    },

    cardsFor(matterRef) {
      return records
        .filter((record) => record.matterRef === matterRef)
        .map((record): ArtifactCard => ({
          artifactId: record.artifactId,
          name: record.name,
          kind: record.kind,
          bytes: record.bytes,
          version: record.version,
          state: record.state,
          source: 'changes-observed',
          observedAt: record.observedAt,
          ...(record.preflight === undefined ? {} : { preflight: { status: record.preflight.status, summary: record.preflight.summary, checks: [...record.preflight.checks] } }),
        }))
    },

    listAllCards() {
      return records.map((record) => ({
        artifactId: record.artifactId,
        matterRef: record.matterRef,
        name: record.name,
        kind: record.kind,
        bytes: record.bytes,
        version: record.version,
        state: record.state,
        source: 'changes-observed' as const,
        observedAt: record.observedAt,
        ...(record.preflight === undefined ? {} : { preflight: { status: record.preflight.status, summary: record.preflight.summary } }),
      }))
    },

    recordFor(artifactId) {
      return records.find((record) => record.artifactId === artifactId)
    },

    restoreVersion(artifactId, targetVersion) {
      const record = records.find((r) => r.artifactId === artifactId)
      if (record === undefined) return { state: 'unavailable', reason: 'artifact-unknown' }
      const history = record.history ?? []
      const target = history.find((h) => h.version === targetVersion)
      if (target === undefined || target.snapshotText === undefined) {
        return { state: 'unavailable', reason: 'artifact-version-snapshot-unavailable' }
      }
      try {
        if (existsSync(record.path)) {
          const st = lstatSync(record.path)
          if (st.isSymbolicLink()) return { state: 'unavailable', reason: 'artifact-symlink-refused' }
        }
        const buf = Buffer.from(target.snapshotText, 'utf8')
        // ADR-0579: canonical write self-cleans and creates the parent; a failure folds into
        // the same artifact-restore-failed outcome through the catch below.
        if (!writeAtomicBytes0600(record.path, buf).ok) throw new Error('artifact write failed: persistence-unavailable')
        const taken = new Set(history.map((h) => h.version))
        let seq = history.length + 1
        let minted = `v${String(seq)}`
        while (taken.has(minted)) { seq += 1; minted = `v${String(seq)}` }
        const now = deps.now()
        const preflight = inspectArtifactPreflight({ name: record.name, kind: record.kind, bytes: buf.byteLength, rawBytes: buf })
        const nextHistory = [...history, { version: minted, savedAt: now, size: buf.byteLength, snapshotText: target.snapshotText }]
          .slice(-MAX_VERSION_HISTORY)
        const prevRecord = cloneRecord(record)
        record.version = minted
        record.bytes = buf.byteLength
        record.state = 'ready'
        record.observedAt = now
        record.preflight = preflight
        record.history = nextHistory
        if (!persist()) {
          record.version = prevRecord.version
          record.bytes = prevRecord.bytes
          record.state = prevRecord.state
          record.observedAt = prevRecord.observedAt
          if (prevRecord.preflight === undefined) delete record.preflight
          else record.preflight = prevRecord.preflight
          if (prevRecord.history === undefined) delete record.history
          else record.history = prevRecord.history
          return { state: 'unavailable', reason: 'persistence-unavailable' }
        }
        return { state: 'restored', artifactId: record.artifactId, version: minted, fromVersion: targetVersion }
      } catch {
        return { state: 'unavailable', reason: 'artifact-restore-failed' }
      }
    },
  }
}

/** One card-free status for matters the page has not observed anything for yet. */
export function emptyArtifactStatus(): ArtifactStatus {
  return { state: 'read', cards: [], preview: { state: 'closed' } }
}
