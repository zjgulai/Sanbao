import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import { nonEmpty } from '../../../../base/non-empty.js'

/**
 * Two read-only surfaces with the same shape discipline but different failure meanings.
 *
 * `/.sage/run-log` reads one bounded, cursor-based page of a workspace run log. Its cursor is
 * a (version, fromLine) pair, and the version is what detects rotation: when the file was
 * rotated between reads the service answers `rotation: 'file-rotated'` and the cursor is void —
 * the caller must restart from line 1 rather than append, or the timeline silently duplicates.
 *
 * `/.sage/artifacts/observe` asks the service to look for file changes and stat-confirm them
 * into artifact cards. It answers counts only; the cards themselves arrive on the next
 * `/.sage/state` read. So "observed 3, cards 2" is the honest reading — it means one clue did
 * not survive the stat, not that the surface is stale.
 *
 * Both wrap `runProjectionRead`, so a refusal can arrive in three shapes:
 *   - the route's own `{state:'refused', code}` (or `'unavailable'` for the log writer)
 *   - the projection's typed denial `{state:'unavailable'|'denied'|'stale', code:'projection-read-*'}`
 *   - the identity gate's `{code, stage:'identity'}` (no `state`)
 *
 * All three are determinate: the handler either did not run or ran and declined. None of them
 * may be drawn as "no log" / "no artifacts".
 */

const PATHS = {
  runLog: '/.sage/run-log',
  observe: '/.sage/artifacts/observe',
} as const

export interface DesktopRunLogLine {
  readonly no: number
  readonly text: string
}

export type DesktopRunLogOutcome =
  | {
    readonly kind: 'read'
    readonly path: string
    readonly version: string
    readonly bytes?: number
    readonly fromLine: number
    readonly nextLine: number
    readonly lines: readonly DesktopRunLogLine[]
    readonly eof: boolean
    readonly truncatedLines: number
    readonly rotated: boolean
  }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export type DesktopObserveOutcome =
  | { readonly kind: 'observed'; readonly observed: number; readonly cards: number }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

/**
 * The three determinate refusal shapes, in the order they can arrive. Returns the code, or null
 * when this body is not a refusal. `stage:'identity'` has no `state` field at all.
 */
function refusalCode(value: Record<string, unknown>): string | null {
  if (value.state === 'refused' || value.state === 'unavailable' || value.state === 'denied' || value.state === 'stale') {
    return nonEmpty(value.code) ? value.code : 'request-refused'
  }
  if (value.stage === 'identity') {
    return nonEmpty(value.code) ? value.code : 'identity-refresh-unavailable'
  }
  return null
}

export async function readDesktopRunLog(
  request: {
    readonly workspaceRoot: string
    readonly path: string
    readonly fromLine?: number
    readonly expectVersion?: string
    readonly expectBytes?: number
  },
): Promise<DesktopRunLogOutcome> {
  // Mirror the service grammar locally so a malformed cursor never becomes a 400 round trip.
  if (request.workspaceRoot === '' || request.workspaceRoot.length > 4096) {
    return { kind: 'refused', code: 'invalid-run-log-request' }
  }
  if (request.path.length > 4096) return { kind: 'refused', code: 'invalid-run-log-request' }
  if (request.fromLine !== undefined && (!Number.isSafeInteger(request.fromLine) || request.fromLine < 1)) {
    return { kind: 'refused', code: 'invalid-run-log-request' }
  }
  if (request.expectVersion !== undefined && (request.expectVersion === '' || request.expectVersion.length > 256)) {
    return { kind: 'refused', code: 'invalid-run-log-request' }
  }
  if (request.expectBytes !== undefined && (!Number.isSafeInteger(request.expectBytes) || request.expectBytes < 0)) {
    return { kind: 'refused', code: 'invalid-run-log-request' }
  }
  try {
    const response = await fetch(PATHS.runLog, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (response.status === 400) return { kind: 'refused', code: 'invalid-run-log-request' }
    if (!response.ok) return { kind: 'refused', code: 'run-log-unavailable' }
    const result: unknown = await response.json()
    if (!isRecord(result)) return { kind: 'refused', code: 'run-log-unavailable' }
    const refusal = refusalCode(result)
    if (refusal !== null) return { kind: 'refused', code: refusal }
    if (result.state !== 'read') return { kind: 'refused', code: 'run-log-unavailable' }
    if (typeof result.path !== 'string' || !nonEmpty(result.version)) {
      return { kind: 'refused', code: 'run-log-unavailable' }
    }
    const fromLine = count(result.fromLine)
    const nextLine = count(result.nextLine)
    const truncatedLines = count(result.truncatedLines)
    if (fromLine === null || nextLine === null || truncatedLines === null) {
      return { kind: 'refused', code: 'run-log-unavailable' }
    }
    if (typeof result.eof !== 'boolean' || !Array.isArray(result.lines)) {
      return { kind: 'refused', code: 'run-log-unavailable' }
    }
    if (result.rotation !== null && result.rotation !== 'file-rotated') {
      return { kind: 'refused', code: 'run-log-unavailable' }
    }
    const lines: DesktopRunLogLine[] = []
    for (const entry of result.lines) {
      if (!isRecord(entry)) return { kind: 'refused', code: 'run-log-unavailable' }
      const no = count(entry.no)
      if (no === null || typeof entry.text !== 'string') return { kind: 'refused', code: 'run-log-unavailable' }
      lines.push({ no, text: entry.text })
    }
    const parsedBytes = count(result.bytes)
    return {
      kind: 'read',
      path: result.path,
      version: result.version,
      ...(parsedBytes === null ? {} : { bytes: parsedBytes }),
      fromLine,
      nextLine,
      lines,
      eof: result.eof,
      truncatedLines,
      rotated: result.rotation === 'file-rotated',
    }
  } catch {
    return { kind: 'unknown' }
  }
}

/**
 * Ask the service to look for file changes and confirm them into artifact cards. The counts are
 * the whole answer: the cards arrive on the next state read, so the caller refreshes after this
 * returns rather than expecting them here.
 */
export async function observeDesktopArtifacts(
  matterRef: string,
  workspaceRoot: string,
): Promise<DesktopObserveOutcome> {
  if (matterRef === '' || matterRef.length > 256) return { kind: 'refused', code: 'invalid-artifact-request' }
  if (workspaceRoot === '' || workspaceRoot.length > 4096) return { kind: 'refused', code: 'invalid-artifact-request' }
  try {
    const response = await fetch(PATHS.observe, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef, workspaceRoot }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    if (response.status === 400) return { kind: 'refused', code: 'invalid-artifact-request' }
    if (!response.ok) return { kind: 'refused', code: 'artifact-store-unavailable' }
    const result: unknown = await response.json()
    if (!isRecord(result)) return { kind: 'refused', code: 'artifact-store-unavailable' }
    const refusal = refusalCode(result)
    if (refusal !== null) return { kind: 'refused', code: refusal }
    if (result.state !== 'observed') return { kind: 'refused', code: 'artifact-store-unavailable' }
    const observed = count(result.observed)
    const cards = count(result.cards)
    if (observed === null || cards === null) return { kind: 'refused', code: 'artifact-store-unavailable' }
    return { kind: 'observed', observed, cards }
  } catch {
    return { kind: 'unknown' }
  }
}
