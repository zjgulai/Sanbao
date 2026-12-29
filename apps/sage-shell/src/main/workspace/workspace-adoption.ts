/** P0-3 + WSX-06: main-owned picker and authorization, with the Host registry as the only write owner.
 * A cancelled native selection or unconfirmed preview never reaches Host. A write is reported as
 * adopted only after the next fresh workspace/follow fold confirms the exact canonical path and id. */
import { randomUUID } from 'node:crypto'
import { basename, isAbsolute, join } from 'node:path'

import type {
  WorkspaceAdoptOutcome,
  WorkspaceAdoptRequest,
  WorkspaceListStatus,
  WorkspacePickExisting,
  WorkspacePickOutcome,
} from '../../appservice/contracts.js'
import { overlapsDataRoot } from '../authority/trial-mode.js'
import { asBridgeAnswer, type BridgeCaller } from '../runtime/bridge-answer.js'

/**
 * A picker source either yields a path (or null for "cancelled") or refuses with its own named
 * code. Modelling the refusal in the return type is what lets a source refuse for a reason the
 * adoption flow cannot infer — a path-shaped string would otherwise be re-judged as a malformed
 * path and lose the real cause.
 */
export type WorkspaceAdoptMode = 'unassigned'

/** ADR-0449 (frame 03 「未关联工作区」): a matter started from the home composer needs a working
 *  directory without a dialog. It lives under the user's Documents, never under the data root —
 *  the adoption flow refuses any path that overlaps SAGE_ROOT (ADR-0371 D7). */
export async function pickUnassignedWorkspace(
  documentsDir: string,
  mkdir: (path: string, options: { recursive: true }) => Promise<unknown>,
): Promise<PickedDirectory> {
  const unassigned = join(documentsDir, 'Sage', '未关联工作区')
  try {
    await mkdir(unassigned, { recursive: true })
  } catch {
    return { state: 'refused', code: 'unassigned-workspace-unavailable' }
  }
  return { state: 'picked', path: unassigned }
}

export type PickedDirectory =
  | { readonly state: 'picked', readonly path: string | null }
  | { readonly state: 'refused', readonly code: string }

export interface WorkspaceAdoptionPorts {
  /** `unassigned` (ADR-0449): the picker answers Sage's own 「未关联工作区」 directory without a dialog. */
  readonly pickDirectory: (mode?: WorkspaceAdoptMode) => Promise<PickedDirectory>
  readonly realpath: (path: string) => Promise<string>
  readonly stat: (path: string) => Promise<{ isDirectory(): boolean }>
  readonly access: (path: string) => Promise<void>
  readonly readWorkspaces: () => Promise<WorkspaceListStatus>
  readonly authorize: () => Promise<{ readonly state: 'allowed', readonly binding: string } | { readonly state: 'refused', readonly code: string }>
  /** The Sage data root. The adoption flow re-checks overlap against it AFTER its own canonical
   *  resolution — the trial picker checked the raw candidate, and a symlink can be re-pointed
   *  between the two resolutions. Injected, never read from the environment. */
  readonly sageRoot: string
  /** BR-68: the shared canonical protected-root set (formal + trial + legacy). When absent the
   *  data root alone is checked, preserving the pre-BR-67 single-root behaviour. */
  readonly protectedRoots?: readonly string[]
  readonly now?: () => number
  readonly generateToken?: () => string
}

export interface WorkspaceAdoptionController {
  readonly pick: () => Promise<WorkspacePickOutcome>
  readonly adopt: (request?: WorkspaceAdoptRequest) => Promise<WorkspaceAdoptOutcome>
}

interface CandidateTokenRecord {
  readonly rawPath: string
  readonly canonical: string
  readonly authorityBinding: string
  readonly issuedAt: number
}

const CANDIDATE_TOKEN_TTL_MS = 5 * 60 * 1000
const CANDIDATE_TOKEN_MAX_ENTRIES = 32

function readString(value: unknown, key: string): string | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const candidate = (value as Record<string, unknown>)[key]
  return typeof candidate === 'string' && candidate !== '' ? candidate : undefined
}

async function verifyCanonicalDirectory(
  path: string,
  ports: WorkspaceAdoptionPorts,
): Promise<{ readonly ok: true, readonly canonical: string } | { readonly ok: false, readonly code: string }> {
  if (!isAbsolute(path) || path.includes('\u0000') || path.length > 4096 || path !== path.trim()) {
    return { ok: false, code: 'bridge-path-invalid' }
  }
  let canonical: string
  try {
    canonical = await ports.realpath(path)
    if (!isAbsolute(canonical) || canonical.includes('\u0000') || canonical.length > 4096
      || canonical !== canonical.trim() || !(await ports.stat(canonical)).isDirectory()) {
      return { ok: false, code: 'workspace-directory-invalid' }
    }
    await ports.access(canonical)
  } catch {
    return { ok: false, code: 'workspace-directory-unavailable' }
  }
  // ADR-0371 D7: the trial picker judged the RAW candidate and handed it over unchanged; the
  // canonical path above is what actually reaches Host. A symlink re-pointed between the two
  // resolutions would otherwise walk the workspace boundary into Sage's own storage, so the
  // overlap rule runs again on physical paths. Both directions, same predicate as the picker.
  let physicalRoot: string
  try {
    physicalRoot = await ports.realpath(ports.sageRoot)
  } catch {
    return { ok: false, code: 'workspace-root-unavailable' }
  }
  // BR-68: every protected root is checked in its canonical spelling. A root that cannot be
  // resolved fails closed — an unverifiable boundary must not read as "no boundary".
  const protectedRoots = ports.protectedRoots === undefined ? [physicalRoot] : ports.protectedRoots
  const physicalRoots: string[] = []
  for (const root of protectedRoots) {
    try {
      physicalRoots.push(await ports.realpath(root))
    } catch {
      return { ok: false, code: 'workspace-root-unavailable' }
    }
  }
  if (physicalRoots.some((root) => overlapsDataRoot(canonical, root))) {
    return { ok: false, code: 'workspace-overlaps-sage-root' }
  }
  return { ok: true, canonical }
}

async function adoptVerifiedCanonical(
  canonical: string,
  checkedBinding: string,
  callBridge: BridgeCaller,
  ports: WorkspaceAdoptionPorts,
): Promise<WorkspaceAdoptOutcome> {
  const before = await ports.readWorkspaces()
  if (before.state !== 'read' || before.frames === 0 || before.unapplied > 0) {
    return { state: 'refused', code: 'workspace-follow-unavailable' }
  }
  const matches = before.entries.filter((entry) => entry.path === canonical)
  if (matches.length > 1 || before.entries.some((entry) => entry.path === canonical && !before.order.includes(entry.workspaceId))) {
    return { state: 'refused', code: 'workspace-follow-conflict' }
  }
  if (matches.length === 1) {
    const existing = matches[0]!
    const fresh = await ports.authorize()
    if (fresh.state !== 'allowed' || fresh.binding !== checkedBinding) {
      return { state: 'refused', code: fresh.state === 'refused' ? fresh.code : 'workspace-authority-stale' }
    }
    return { state: 'adopted', workspaceId: existing.workspaceId, path: existing.path, title: existing.title }
  }
  const fresh = await ports.authorize()
  if (fresh.state !== 'allowed' || fresh.binding !== checkedBinding) {
    return { state: 'refused', code: fresh.state === 'refused' ? fresh.code : 'workspace-authority-stale' }
  }
  const created = await callBridge('workspace/create', [{ path: canonical }]).then(asBridgeAnswer, (error: unknown) => ({
    ok: false as const,
    code: error !== null && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string' && (error as { code: string }).code !== ''
      ? (error as { code: string }).code
      : 'bridge-host-not-ready',
  }))
  if (!created.ok) return { state: 'refused', code: created.code }
  const workspace = (created.result as { workspace?: unknown } | null | undefined)?.workspace
  const workspaceId = readString(workspace, 'workspaceId')
  const adoptedPath = readString(workspace, 'path')
  if (workspaceId === undefined || adoptedPath !== canonical) {
    return { state: 'refused', code: 'bridge-answer-unrecognised' }
  }
  let after = await ports.readWorkspaces()
  for (let retry = 0; ; retry += 1) {
    if (after.state !== 'read' || after.frames === 0 || after.unapplied > 0) {
      return { state: 'refused', code: 'workspace-follow-unavailable' }
    }
    const pathMatches = after.entries.filter((entry) => entry.path === canonical)
    const idMismatchForPath = pathMatches.some((entry) => entry.workspaceId !== workspaceId)
    const pathMismatchForId = after.entries.some((entry) => entry.workspaceId === workspaceId && entry.path !== canonical)
    if (pathMatches.length > 1 || idMismatchForPath || pathMismatchForId) {
      return { state: 'refused', code: 'workspace-follow-conflict' }
    }
    const matched = pathMatches[0]
    if (matched !== undefined && after.order.includes(workspaceId)) {
      return { state: 'adopted', workspaceId, path: canonical, title: matched.title }
    }
    if (retry >= 4) {
      return {
        state: 'adopted',
        workspaceId,
        path: canonical,
        title: matched?.title ?? readString(workspace, 'title') ?? basename(canonical),
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
    after = await ports.readWorkspaces()
  }
}

export function createWorkspaceAdoptionController(
  callBridge: BridgeCaller,
  ports: WorkspaceAdoptionPorts,
): WorkspaceAdoptionController {
  const now = ports.now ?? Date.now
  const generateToken = ports.generateToken ?? randomUUID
  const candidates = new Map<string, CandidateTokenRecord>()
  let pendingPick: Promise<WorkspacePickOutcome> | null = null
  let pendingAdopt: Promise<WorkspaceAdoptOutcome> | null = null

  const pruneExpired = (timestamp: number): void => {
    for (const [token, record] of candidates) {
      if (timestamp - record.issuedAt > CANDIDATE_TOKEN_TTL_MS) {
        candidates.delete(token)
      }
    }
  }

  const pick = (): Promise<WorkspacePickOutcome> => {
    if (pendingPick !== null) return pendingPick
    pendingPick = (async () => {
      const initial = await ports.authorize()
      if (initial.state === 'refused') return { state: 'refused', code: initial.code }
      let picked: PickedDirectory
      try {
        picked = await ports.pickDirectory()
      } catch {
        return { state: 'refused', code: 'workspace-picker-unavailable' }
      }
      if (picked.state === 'refused') return { state: 'refused', code: picked.code }
      const rawPath = picked.path
      if (rawPath === null) return { state: 'cancelled' }

      const checked = await ports.authorize()
      if (checked.state !== 'allowed' || checked.binding !== initial.binding) {
        return { state: 'refused', code: checked.state === 'refused' ? checked.code : 'workspace-authority-stale' }
      }

      const verified = await verifyCanonicalDirectory(rawPath, ports)
      if (!verified.ok) return { state: 'refused', code: verified.code }
      const { canonical } = verified

      const before = await ports.readWorkspaces()
      if (before.state !== 'read' || before.frames === 0 || before.unapplied > 0) {
        return { state: 'refused', code: 'workspace-follow-unavailable' }
      }
      const matches = before.entries.filter((entry) => entry.path === canonical)
      if (matches.length > 1 || before.entries.some((entry) => entry.path === canonical && !before.order.includes(entry.workspaceId))) {
        return { state: 'refused', code: 'workspace-follow-conflict' }
      }

      const fresh = await ports.authorize()
      if (fresh.state !== 'allowed' || fresh.binding !== checked.binding) {
        return { state: 'refused', code: fresh.state === 'refused' ? fresh.code : 'workspace-authority-stale' }
      }

      const issuedAt = now()
      pruneExpired(issuedAt)
      while (candidates.size >= CANDIDATE_TOKEN_MAX_ENTRIES) {
        const oldestKey = candidates.keys().next().value
        if (oldestKey === undefined) break
        candidates.delete(oldestKey)
      }
      const candidateToken = generateToken()
      candidates.set(candidateToken, {
        rawPath,
        canonical,
        authorityBinding: fresh.binding,
        issuedAt,
      })

      const existing = matches[0]
      if (existing !== undefined) {
        const existingWorkspace: WorkspacePickExisting = {
          workspaceId: existing.workspaceId,
          title: existing.title,
          ...(existing.icon === undefined ? {} : { icon: existing.icon }),
          ...(existing.color === undefined ? {} : { color: existing.color }),
          ...(existing.description === undefined ? {} : { description: existing.description }),
        }
        return {
          state: 'picked',
          candidateToken,
          suggestedTitle: existing.title,
          displayPath: canonical,
          alreadyAdopted: true,
          existingWorkspace,
        }
      }
      return {
        state: 'picked',
        candidateToken,
        suggestedTitle: basename(canonical) || canonical,
        displayPath: canonical,
        alreadyAdopted: false,
      }
    })()
    void pendingPick.then(() => { pendingPick = null }, () => { pendingPick = null })
    return pendingPick
  }

  const commitCandidate = async (candidateToken: string): Promise<WorkspaceAdoptOutcome> => {
    const currentNow = now()
    const record = candidates.get(candidateToken)
    // Consume immediately on first commit attempt; expired/replayed tokens never succeed twice.
    candidates.delete(candidateToken)
    pruneExpired(currentNow)
    if (record === undefined || currentNow - record.issuedAt > CANDIDATE_TOKEN_TTL_MS) {
      return { state: 'refused', code: 'workspace-pick-expired' }
    }
    const checked = await ports.authorize()
    if (checked.state !== 'allowed' || checked.binding !== record.authorityBinding) {
      return { state: 'refused', code: checked.state === 'refused' ? checked.code : 'workspace-authority-stale' }
    }
    const reverified = await verifyCanonicalDirectory(record.rawPath, ports)
    if (!reverified.ok) return { state: 'refused', code: reverified.code }
    if (reverified.canonical !== record.canonical) {
      return { state: 'refused', code: 'workspace-pick-expired' }
    }
    return adoptVerifiedCanonical(reverified.canonical, checked.binding, callBridge, ports)
  }

  const adopt = (request?: WorkspaceAdoptRequest): Promise<WorkspaceAdoptOutcome> => {
    if (pendingAdopt !== null) return pendingAdopt
    pendingAdopt = (async () => {
      if (request !== undefined && 'candidateToken' in request) {
        return commitCandidate(request.candidateToken)
      }
      const mode: WorkspaceAdoptMode | undefined = request?.mode
      const initial = await ports.authorize()
      if (initial.state === 'refused') return { state: 'refused', code: initial.code }
      let picked: PickedDirectory
      try {
        picked = await ports.pickDirectory(mode)
      } catch {
        return { state: 'refused', code: 'workspace-picker-unavailable' }
      }
      // A source that refuses names its own reason; only a picked value is ever judged as a path.
      if (picked.state === 'refused') return { state: 'refused', code: picked.code }
      const path = picked.path
      if (path === null) return { state: 'cancelled' }
      const checked = await ports.authorize()
      if (checked.state !== 'allowed' || checked.binding !== initial.binding) {
        return { state: 'refused', code: checked.state === 'refused' ? checked.code : 'workspace-authority-stale' }
      }
      const verified = await verifyCanonicalDirectory(path, ports)
      if (!verified.ok) return { state: 'refused', code: verified.code }
      return adoptVerifiedCanonical(verified.canonical, checked.binding, callBridge, ports)
    })()
    void pendingAdopt.then(() => { pendingAdopt = null }, () => { pendingAdopt = null })
    return pendingAdopt
  }

  return { pick, adopt }
}

export function createWorkspaceAdoption(
  callBridge: BridgeCaller,
  ports: WorkspaceAdoptionPorts,
): (mode?: WorkspaceAdoptMode) => Promise<WorkspaceAdoptOutcome> {
  const controller = createWorkspaceAdoptionController(callBridge, ports)
  return (mode?: WorkspaceAdoptMode) => controller.adopt(mode === undefined ? undefined : { mode })
}
