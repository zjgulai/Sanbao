import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import { identityRefusal } from '../client/client-request.js'
import { nonEmpty } from '../../../../base/non-empty.js'

/**
 * The session archive family: cold history, message anchors and input selections.
 *
 * All three routes are already implemented in main and carry real providers
 * (`main/index.ts` sessionHistory / sessionAnchors / inputSelections), and history/anchors ride
 * the active-matter projection read. What was missing was the renderer half: the desktop bundle
 * consumed none of them, so the archive rail had no way to ask.
 *
 * Shape discipline follows `desktop/knowledge/search.ts`:
 *   - a locally invalid request never leaves the process
 *   - a projection refusal keeps the service's own code, never becomes an empty list
 *   - an unrecognised 200 body is a named refusal, not a silent success
 *   - a transport failure is `unknown` and must be shown as unverified
 *
 * Two rules that are specific to this family:
 *
 * 1. `runs: []` only means "no runs" when `state === 'read'`. Every other state carries a code
 *    and the surface must say 未核验 rather than draw an empty list. The status slot in
 *    `/.sage/state` is documented the same way (contracts.ts `SessionHistoryStatus`).
 * 2. A history cursor can go stale. `session-history.ts` answers `history-cursor-stale` when the
 *    page it was minted from no longer exists; the correct recovery is to re-read without a
 *    cursor, not to treat the stale cursor as a permanent failure.
 */

const PATHS = {
  history: '/.sage/session/history',
  anchors: '/.sage/session/anchors',
  selections: '/.sage/session/selections',
} as const

export type DesktopRunOutcome =
  | {
    readonly kind: 'read'
    readonly runs: readonly DesktopHistoryRun[]
    readonly hasMore: boolean
    readonly nextBeforeSeq: number | null
  }
  | { readonly kind: 'no-session' }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export interface DesktopHistoryRun {
  readonly runSeq: number
  readonly turn: number | null
  readonly provider: string | null
  readonly model: string | null
  readonly endSeq: number | null
  readonly endReason: string | null
  readonly messages: number
}

export type DesktopRunDetail =
  | {
    readonly kind: 'read'
    readonly runSeq: number
    readonly provider: string | null
    readonly model: string | null
    readonly endSeq: number | null
    readonly endReason: string | null
    readonly errorCode: string | null
    readonly errorMessage: string | null
    readonly retries: number | null
    readonly outputPreview: string | null
    readonly outputTruncated: boolean
    readonly userTexts: readonly string[]
    readonly clarifications: readonly DesktopRunClarification[]
    readonly toolAudit: readonly DesktopToolAuditEntry[]
    readonly toolAuditDropped: number
  }
  | { readonly kind: 'missing'; readonly runSeq: number; readonly code: string }
  | { readonly kind: 'no-session' }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export interface DesktopRunClarification {
  readonly question: string
  readonly selected: readonly string[]
  readonly custom: string | null
  readonly answered: boolean
}

/** A12: one tool call from a run's durable log, with its result and durable approval pair. */
export interface DesktopToolAuditEntry {
  readonly callId: string
  readonly name: string
  readonly seq: number
  readonly at: number | null
  readonly state: 'ok' | 'failed' | 'pending'
  readonly resultAt: number | null
  readonly failureText: string | null
  readonly approvalAskedReason: string | null
  readonly approvalOutcome: 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable' | 'pending' | null
  readonly approvalAmbiguous: boolean
}

export type DesktopAnchorOutcome =
  | { readonly kind: 'read'; readonly anchors: readonly DesktopAnchor[] }
  | { readonly kind: 'no-session' }
  | { readonly kind: 'unavailable'; readonly code: string }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export interface DesktopAnchor {
  readonly runSeq: number
  readonly turn: number | null
  readonly promptPreview: string | null
}

export type DesktopAnchorLocateOutcome =
  | { readonly kind: 'located'; readonly runSeq: number; readonly turn: number | null; readonly promptPreview: string | null }
  | { readonly kind: 'missing'; readonly runSeq: number; readonly code: string }
  | { readonly kind: 'no-session' }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export type DesktopSelectionOutcome =
  | { readonly kind: 'selected'; readonly selected: readonly DesktopSelectedRef[] }
  | { readonly kind: 'cleared'; readonly selected: readonly DesktopSelectedRef[] }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export interface DesktopSelectedRef {
  readonly kind: 'skill' | 'plugin'
  readonly ref: string
}

/**
 * Transport-level refusals. The service answers most business refusals as HTTP 200 with a
 * `code`, so a non-200 here is the transport's own verdict and gets a fixed local code — except
 * 400, which the routes scope to their own request grammar.
 */
const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: 'invalid-session-request',
  403: 'caller-denied',
  405: 'method-not-allowed',
  413: 'request-too-large',
  415: 'content-type-rejected',
}

const UNRECOGNISED = 'session-result-unrecognised'

/**
 * The identity freshness gate answers before the route handler runs, with a body that has no
 * `state` field at all (`main/index.ts` — `{code, stage:'identity', retryable, correlation}`).
 * It is a determinate refusal: the handler never ran, so nothing was read and nothing was
 * written. Mapping it to `unknown` would tell the user their action may have happened when it
 * provably did not.
 */
function intOrNull(value: unknown): number | null | undefined {
  if (value === null) return null
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
  return undefined
}

function strOrNull(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

function numOrNull(value: unknown): number | null | undefined {
  if (value === null) return null
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

const APPROVAL_OUTCOMES = ['allowed-once', 'rejected', 'cancelled', 'unavailable', 'pending'] as const

function parseToolAuditEntry(value: unknown): DesktopToolAuditEntry | null {
  if (!isRecord(value)) return null
  const seq = intOrNull(value.seq)
  const at = numOrNull(value.at)
  const resultAt = numOrNull(value.resultAt)
  const failureText = strOrNull(value.failureText)
  const approvalAskedReason = strOrNull(value.approvalAskedReason)
  if (typeof value.callId !== 'string' || value.callId === '' || typeof value.name !== 'string') return null
  if (seq === null || seq === undefined || at === undefined || resultAt === undefined) return null
  if (failureText === undefined || approvalAskedReason === undefined) return null
  if (value.state !== 'ok' && value.state !== 'failed' && value.state !== 'pending') return null
  const outcome = value.approvalOutcome
  if (!(outcome === null || APPROVAL_OUTCOMES.some((candidate) => candidate === outcome))) return null
  if (typeof value.approvalAmbiguous !== 'boolean') return null
  return {
    callId: value.callId,
    name: value.name,
    seq,
    at,
    state: value.state,
    resultAt,
    failureText,
    approvalAskedReason,
    approvalOutcome: outcome as DesktopToolAuditEntry['approvalOutcome'],
    approvalAmbiguous: value.approvalAmbiguous,
  }
}

function parseRun(value: unknown): DesktopHistoryRun | null {
  if (!isRecord(value)) return null
  const runSeq = intOrNull(value.runSeq)
  const messages = intOrNull(value.messages)
  const turn = intOrNull(value.turn)
  const endSeq = intOrNull(value.endSeq)
  const provider = strOrNull(value.provider)
  const model = strOrNull(value.model)
  const endReason = strOrNull(value.endReason)
  if (runSeq === null || runSeq === undefined) return null
  if (messages === null || messages === undefined) return null
  if (turn === undefined || endSeq === undefined || provider === undefined
    || model === undefined || endReason === undefined) return null
  return { runSeq, turn, provider, model, endSeq, endReason, messages }
}

/** Validate a `list` answer field by field; any deviation is a named refusal. */
export function classifyRunList(input: unknown): DesktopRunOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') {
    return { kind: 'refused', code: nonEmpty(input.code) ? input.code : UNRECOGNISED }
  }
  if (input.state === 'no-session') return { kind: 'no-session' }
  if (input.state !== 'read') return { kind: 'refused', code: UNRECOGNISED }
  if (!Array.isArray(input.runs) || typeof input.hasMore !== 'boolean') {
    return { kind: 'refused', code: UNRECOGNISED }
  }
  const nextBeforeSeq = intOrNull(input.nextBeforeSeq)
  if (nextBeforeSeq === undefined) return { kind: 'refused', code: UNRECOGNISED }
  const runs: DesktopHistoryRun[] = []
  for (const candidate of input.runs) {
    const run = parseRun(candidate)
    if (run === null) return { kind: 'refused', code: UNRECOGNISED }
    runs.push(run)
  }
  return { kind: 'read', runs, hasMore: input.hasMore, nextBeforeSeq }
}

function parseClarification(value: unknown): DesktopRunClarification | null {
  if (!isRecord(value) || typeof value.question !== 'string') return null
  if (!Array.isArray(value.selected) || typeof value.answered !== 'boolean') return null
  const selected: string[] = []
  for (const entry of value.selected) {
    if (typeof entry !== 'string') return null
    selected.push(entry)
  }
  const custom = strOrNull(value.custom)
  if (custom === undefined) return null
  return { question: value.question, selected, custom, answered: value.answered }
}

export function classifyRunDetail(input: unknown): DesktopRunDetail {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') {
    return { kind: 'refused', code: nonEmpty(input.code) ? input.code : UNRECOGNISED }
  }
  if (input.state === 'no-session') return { kind: 'no-session' }
  if (input.state === 'missing') {
    const runSeq = intOrNull(input.runSeq)
    if (runSeq === null || runSeq === undefined) return { kind: 'refused', code: UNRECOGNISED }
    return { kind: 'missing', runSeq, code: nonEmpty(input.code) ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'read') return { kind: 'refused', code: UNRECOGNISED }
  const runSeq = intOrNull(input.runSeq)
  const endSeq = intOrNull(input.endSeq)
  const provider = strOrNull(input.provider)
  const model = strOrNull(input.model)
  const endReason = strOrNull(input.endReason)
  const outputPreview = strOrNull(input.outputPreview)
  if (runSeq === null || runSeq === undefined) return { kind: 'refused', code: UNRECOGNISED }
  if (endSeq === undefined || provider === undefined || model === undefined
    || endReason === undefined || outputPreview === undefined) return { kind: 'refused', code: UNRECOGNISED }
  if (typeof input.outputTruncated !== 'boolean' || !Array.isArray(input.userTexts)
    || !Array.isArray(input.clarifications)) return { kind: 'refused', code: UNRECOGNISED }

  const userTexts: string[] = []
  for (const text of input.userTexts) {
    if (typeof text !== 'string') return { kind: 'refused', code: UNRECOGNISED }
    userTexts.push(text)
  }
  const clarifications: DesktopRunClarification[] = []
  for (const candidate of input.clarifications) {
    const parsed = parseClarification(candidate)
    if (parsed === null) return { kind: 'refused', code: UNRECOGNISED }
    clarifications.push(parsed)
  }
  if (!Array.isArray(input.toolAudit)) return { kind: 'refused', code: UNRECOGNISED }
  const toolAudit: DesktopToolAuditEntry[] = []
  for (const candidate of input.toolAudit) {
    const parsed = parseToolAuditEntry(candidate)
    if (parsed === null) return { kind: 'refused', code: UNRECOGNISED }
    toolAudit.push(parsed)
  }
  const toolAuditDropped = intOrNull(input.toolAuditDropped)
  if (toolAuditDropped === null || toolAuditDropped === undefined) return { kind: 'refused', code: UNRECOGNISED }
  // `error` and `retries` are optional on the wire (older producers omit them); an absent one
  // becomes null rather than failing the whole read.
  let errorCode: string | null = null
  let errorMessage: string | null = null
  if (input.error !== undefined && input.error !== null) {
    if (!isRecord(input.error) || !nonEmpty(input.error.code)) return { kind: 'refused', code: UNRECOGNISED }
    errorCode = input.error.code
    errorMessage = typeof input.error.message === 'string' ? input.error.message : null
  }
  const retries = input.retries === undefined ? null : intOrNull(input.retries)
  if (retries === undefined) return { kind: 'refused', code: UNRECOGNISED }

  return {
    kind: 'read',
    runSeq,
    provider,
    model,
    endSeq,
    endReason,
    errorCode,
    errorMessage,
    retries,
    outputPreview,
    outputTruncated: input.outputTruncated,
    userTexts,
    clarifications,
    toolAudit,
    toolAuditDropped,
  }
}

export function classifyAnchorList(input: unknown): DesktopAnchorOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'unavailable', code: identity }
  if (input.state === 'no-session') return { kind: 'no-session' }
  if (input.state === 'unavailable') {
    return { kind: 'unavailable', code: nonEmpty(input.code) ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'read' || !Array.isArray(input.anchors)) {
    return { kind: 'refused', code: UNRECOGNISED }
  }
  const anchors: DesktopAnchor[] = []
  for (const candidate of input.anchors) {
    if (!isRecord(candidate)) return { kind: 'refused', code: UNRECOGNISED }
    const runSeq = intOrNull(candidate.runSeq)
    const turn = intOrNull(candidate.turn)
    const promptPreview = strOrNull(candidate.promptPreview)
    if (runSeq === null || runSeq === undefined) return { kind: 'refused', code: UNRECOGNISED }
    if (turn === undefined || promptPreview === undefined) return { kind: 'refused', code: UNRECOGNISED }
    anchors.push({ runSeq, turn, promptPreview })
  }
  return { kind: 'read', anchors }
}

export function classifyAnchorLocate(input: unknown): DesktopAnchorLocateOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'no-session') return { kind: 'no-session' }
  const runSeq = intOrNull(input.runSeq)
  if (runSeq === null || runSeq === undefined) return { kind: 'refused', code: UNRECOGNISED }
  if (input.state === 'missing') {
    return { kind: 'missing', runSeq, code: nonEmpty(input.code) ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'located') return { kind: 'refused', code: UNRECOGNISED }
  const turn = intOrNull(input.turn)
  const promptPreview = strOrNull(input.promptPreview)
  if (turn === undefined || promptPreview === undefined) return { kind: 'refused', code: UNRECOGNISED }
  return { kind: 'located', runSeq, turn, promptPreview }
}

function parseSelected(value: unknown): DesktopSelectedRef | null {
  if (!isRecord(value)) return null
  if (value.kind !== 'skill' && value.kind !== 'plugin') return null
  if (!nonEmpty(value.ref)) return null
  return { kind: value.kind, ref: value.ref }
}

export function classifySelection(input: unknown): DesktopSelectionOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') {
    return { kind: 'refused', code: nonEmpty(input.code) ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'selected' && input.state !== 'cleared') {
    return { kind: 'refused', code: UNRECOGNISED }
  }
  if (!Array.isArray(input.selected)) return { kind: 'refused', code: UNRECOGNISED }
  const selected: DesktopSelectedRef[] = []
  for (const candidate of input.selected) {
    const parsed = parseSelected(candidate)
    if (parsed === null) return { kind: 'refused', code: UNRECOGNISED }
    selected.push(parsed)
  }
  return { kind: input.state, selected }
}

/** POST one request and fold the answer into the three honest ends. */
async function post(path: string, body: unknown): Promise<unknown> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
  })
  const transportRefusal = TRANSPORT_REFUSALS[response.status]
  if (transportRefusal !== undefined) return { state: 'refused', code: transportRefusal }
  if (!response.ok) return { state: 'refused', code: UNRECOGNISED }
  return await response.json()
}

/**
 * Read cold runs. `beforeSeq` is a cursor minted by a previous read; passing a stale one yields
 * `history-cursor-stale`, which the caller recovers from by re-reading without a cursor.
 */
export async function readDesktopRuns(beforeSeq?: number): Promise<DesktopRunOutcome> {
  if (beforeSeq !== undefined && (!Number.isSafeInteger(beforeSeq) || beforeSeq < 0)) {
    return { kind: 'refused', code: 'invalid-session-request' }
  }
  try {
    const body = beforeSeq === undefined ? { action: 'list' } : { action: 'list', beforeSeq }
    return classifyRunList(await post(PATHS.history, body))
  } catch {
    return { kind: 'unknown' }
  }
}

/** Read one run's bounded detail. */
export async function readDesktopRunDetail(runSeq: number): Promise<DesktopRunDetail> {
  if (!Number.isSafeInteger(runSeq) || runSeq < 0) return { kind: 'refused', code: 'invalid-session-request' }
  try {
    return classifyRunDetail(await post(PATHS.history, { action: 'detail', runSeq }))
  } catch {
    return { kind: 'unknown' }
  }
}

export async function readDesktopAnchors(): Promise<DesktopAnchorOutcome> {
  try {
    return classifyAnchorList(await post(PATHS.anchors, { action: 'read' }))
  } catch {
    return { kind: 'unknown' }
  }
}

export async function locateDesktopAnchor(runSeq: number): Promise<DesktopAnchorLocateOutcome> {
  if (!Number.isSafeInteger(runSeq) || runSeq < 0) return { kind: 'refused', code: 'invalid-session-request' }
  try {
    return classifyAnchorLocate(await post(PATHS.anchors, { action: 'locate', runSeq }))
  } catch {
    return { kind: 'unknown' }
  }
}

/**
 * Select or clear one per-request skill/plugin or persistent session knowledge-base reference.
 * Skill/plugin are per-request ephemeral refs; knowledge stays bound on the matter session.
 */
export async function selectDesktopInput(
  action: { readonly kind: 'skill' | 'plugin' | 'knowledge'; readonly ref: string },
): Promise<DesktopSelectionOutcome> {
  if (action.ref.trim() === '' || action.ref.length > 128) {
    return { kind: 'refused', code: 'invalid-session-request' }
  }
  try {
    return classifySelection(await post(PATHS.selections, {
      action: 'select',
      kind: action.kind,
      ref: action.ref,
    }))
  } catch {
    return { kind: 'unknown' }
  }
}

export async function clearDesktopInput(
  kind: 'skill' | 'plugin' | 'knowledge',
  ref?: string,
): Promise<DesktopSelectionOutcome> {
  if (ref !== undefined && (ref.trim() === '' || ref.length > 128)) {
    return { kind: 'refused', code: 'invalid-session-request' }
  }
  try {
    const body = ref === undefined ? { action: 'clear', kind } : { action: 'clear', kind, ref }
    return classifySelection(await post(PATHS.selections, body))
  } catch {
    return { kind: 'unknown' }
  }
}
