import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'

/** ADR-0311: the workspace file-candidate read — the real T03 chain (projection-read admitted;
 *  the same route the walkthrough policy already grants). Display facts only; refusals stay named. */
const SAGE_FILES_CANDIDATES_PATH = '/.sage/workspace/files/candidates'

export interface DesktopFileCandidate {
  readonly name: string
  readonly path: string
}

export type DesktopFileCandidates =
  | { readonly state: 'read'; readonly entries: readonly DesktopFileCandidate[]; readonly truncated: boolean }
  | { readonly state: 'refused'; readonly code: string }

const refused = (code: string): DesktopFileCandidates => ({ state: 'refused', code })

/**
 * The two file-reference halves. A reference is a run-local record: it is created by a stat, and
 * it lives only in the main process's memory (never on disk). Two consequences the surface must
 * respect:
 *
 *   1. The `version` token is opaque. It is compared to detect that the source moved on; it is
 *      never parsed and never rewritten by a later change.
 *   2. A reference does not survive a restart. A stale id answers `file-reference-unavailable`,
 *      which is a named absence — not a reason to fall back to a cached copy of the text.
 *
 * `use` returning `stale` is the interesting case: the record still exists, but the source
 * changed since the reference was minted, so `text` is null. The caller must clear whatever
 * preview it was showing rather than leave the old text on screen next to a "stale" badge.
 */
export interface DesktopFileReference {
  readonly referenceId: string
  readonly matterRef: string
  readonly workspaceRoot: string
  readonly path: string
  readonly version: string
  readonly bytes: number | null
  readonly createdAt: string
  readonly lastUse: 'unused' | 'live' | 'stale'
}

export type DesktopFileReferenceOutcome =
  | { readonly kind: 'created'; readonly reference: DesktopFileReference }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export type DesktopFileUseOutcome =
  | { readonly kind: 'live'; readonly reference: DesktopFileReference; readonly text: string | null }
  | { readonly kind: 'stale'; readonly reference: DesktopFileReference; readonly code: string }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

function parseFileReference(value: unknown): DesktopFileReference | null {
  if (!isRecord(value)) return null
  const required = ['referenceId', 'matterRef', 'workspaceRoot', 'path', 'version', 'createdAt'] as const
  for (const key of required) {
    if (typeof value[key] !== 'string' || value[key] === '') return null
  }
  if (value.lastUse !== 'unused' && value.lastUse !== 'live' && value.lastUse !== 'stale') return null
  const bytes = value.bytes === undefined || value.bytes === null
    ? null
    : (typeof value.bytes === 'number' && Number.isSafeInteger(value.bytes) && value.bytes >= 0 ? value.bytes : undefined)
  if (bytes === undefined) return null
  return {
    referenceId: value.referenceId as string,
    matterRef: value.matterRef as string,
    workspaceRoot: value.workspaceRoot as string,
    path: value.path as string,
    version: value.version as string,
    bytes,
    createdAt: value.createdAt as string,
    lastUse: value.lastUse,
  }
}

/**
 * Mint a reference for one workspace-relative path. The workspace root must be the *trusted*
 * root main resolved, not one the renderer picked out of a listing: the projection-read admission
 * compares it against the active scope and answers `projection-read-denied` on a mismatch.
 */
export async function createDesktopFileReference(
  workspaceRoot: string,
  path: string,
): Promise<DesktopFileReferenceOutcome> {
  if (workspaceRoot === '') return { kind: 'refused', code: 'invalid-file-request' }
  try {
    const response = await fetch('/.sage/workspace/files/reference', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceRoot, path }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return { kind: 'refused', code: response.status === 400 ? 'invalid-file-request' : 'file-reference-unavailable' }
    const result: unknown = await response.json()
    if (!isRecord(result)) return { kind: 'refused', code: 'file-reference-unavailable' }
    if (result.state === 'refused') {
      return { kind: 'refused', code: typeof result.code === 'string' && result.code !== '' ? result.code : 'file-reference-unavailable' }
    }
    if (result.state !== 'created') return { kind: 'refused', code: 'file-reference-unavailable' }
    const reference = parseFileReference(result.reference)
    if (reference === null) return { kind: 'refused', code: 'file-reference-unavailable' }
    return { kind: 'created', reference }
  } catch {
    // The stat may or may not have run; the record lives in main, so treat a timeout as unknown
    // rather than as "no reference exists".
    return { kind: 'unknown' }
  }
}

/** Read one reference's current text. `stale` carries no text on purpose — see the note above. */
export async function useDesktopFileReference(referenceId: string): Promise<DesktopFileUseOutcome> {
  if (referenceId === '') return { kind: 'refused', code: 'invalid-file-request' }
  try {
    const response = await fetch('/.sage/workspace/files/use', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ referenceId }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return { kind: 'refused', code: response.status === 400 ? 'invalid-file-request' : 'file-reference-unavailable' }
    const result: unknown = await response.json()
    if (!isRecord(result)) return { kind: 'refused', code: 'file-reference-unavailable' }
    if (result.state === 'unknown') {
      return { kind: 'refused', code: typeof result.code === 'string' && result.code !== '' ? result.code : 'file-reference-unavailable' }
    }
    if (result.state === 'live') {
      const reference = parseFileReference(result.reference)
      if (reference === null) return { kind: 'refused', code: 'file-reference-unavailable' }
      const text = result.text === null || result.text === undefined ? null : (typeof result.text === 'string' ? result.text : undefined)
      if (text === undefined) return { kind: 'refused', code: 'file-reference-unavailable' }
      return { kind: 'live', reference, text }
    }
    if (result.state === 'stale') {
      const reference = parseFileReference(result.reference)
      if (reference === null) return { kind: 'refused', code: 'file-reference-unavailable' }
      return { kind: 'stale', reference, code: typeof result.code === 'string' && result.code !== '' ? result.code : 'source-changed' }
    }
    return { kind: 'refused', code: 'file-reference-unavailable' }
  } catch {
    return { kind: 'unknown' }
  }
}

export async function listDesktopFileCandidates(workspaceRoot: string, path: string): Promise<DesktopFileCandidates> {
  try {
    const response = await fetch(SAGE_FILES_CANDIDATES_PATH, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceRoot, path }),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (!response.ok) return refused('file-candidates-unavailable')
    const result: unknown = await response.json()
    if (!isRecord(result)) return refused('file-candidates-unavailable')
    if (result.state === 'refused') {
      return refused(typeof result.code === 'string' && result.code !== '' ? result.code : 'file-candidates-unavailable')
    }
    if (result.state !== 'read' || !Array.isArray(result.entries)) return refused('file-candidates-unavailable')
    const entries: DesktopFileCandidate[] = []
    for (const entry of result.entries) {
      if (!isRecord(entry) || typeof entry.name !== 'string' || entry.name === ''
        || typeof entry.path !== 'string' || entry.path === '') continue
      entries.push({ name: entry.name, path: entry.path })
    }
    return { state: 'read', entries, truncated: result.truncated === true }
  } catch {
    return refused('file-candidates-unavailable')
  }
}
