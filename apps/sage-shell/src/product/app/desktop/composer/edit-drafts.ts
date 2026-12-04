import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import { isRecord } from '../../../../base/record.js'
import { identityRefusal } from '../client/client-request.js'
import { nonEmpty } from '../../../../base/non-empty.js'

/**
 * Ticket 027, desktop half: one matter edit draft — create / update / diff / prepare-writeback.
 *
 * Main keeps the source snapshot, the workspace root and the source bytes. The wire only carries
 * the controlled view (`appservice/contracts.ts` `EditDraftView`); this module consumes that view
 * and nothing else.
 *
 * Shape discipline follows `desktop/knowledge/search.ts`, `desktop/session/session-family.ts` and
 * `desktop/session/run-log.ts`:
 *
 *   - a locally invalid request never leaves the process;
 *   - the identity gate's `{code, stage:'identity'}` has no `state` field and answers before the
 *     handler runs, so it is a determinate refusal, not `unknown`;
 *   - the projection-read admission's `{state:'unavailable'|'denied'|'stale', code:'projection-read-*'}`
 *     is also determinate: the provider never ran;
 *   - a malformed 200 or a 5xx on a write (create / update / prepare-writeback) is `unknown`,
 *     never `refused`: main may already have committed the draft or minted the confirmation;
 *   - a transport failure or timeout is `unknown`.
 *
 * `/.sage/edit-drafts/writeback` is deliberately absent. Production wires no executor, so that
 * route can only answer `{state:'not-ready', code:'writeback-unavailable'}`
 * (`main/index.ts` createEditDrafts call, `main/session/edit-drafts.ts` writeback port check).
 *
 * `create` takes a `referenceId` minted by `createDesktopFileReference` (`desktop/composer/files.ts`,
 * `/.sage/workspace/files/reference`). The request body is exactly `{referenceId}`: the matter
 * binding comes from the admitted projection scope in main, never from the renderer.
 */

const PATHS = {
  create: '/.sage/edit-drafts/create',
  update: '/.sage/edit-drafts/update',
  diff: '/.sage/edit-drafts/diff',
  prepareWriteback: '/.sage/edit-drafts/prepare-writeback',
  writeback: '/.sage/edit-drafts/writeback',
} as const

/**
 * The transport's body ceiling (`MAX_SAGE_ACTION_BYTES` in `appservice/errors.ts`: 4 * 1024
 * bytes). The parser accepts up to 65,536 characters, so the two limits disagree: about 1,365
 * CJK characters exceed 4,096 UTF-8 bytes and are answered 413 before the parser ever runs.
 * The local guard therefore counts UTF-8 bytes, not characters.
 */
const MAX_ACTION_BYTES = 4 * 1024

/** The parser's own bounds (`route-skeleton.ts` `parseEditDraftRequest`). */
const MAX_REFERENCE_LENGTH = 256
const MAX_PROPOSED_TEXT_LENGTH = 65_536

const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: 'invalid-edit-draft-request',
  403: 'caller-denied',
  405: 'method-not-allowed',
  413: 'request-too-large',
  415: 'content-type-rejected',
}

const UNRECOGNISED = 'edit-draft-result-unrecognised'

/** What a confirmed writeback would change — line counts only, never content. */
export interface DesktopEditDraftImpact {
  readonly addedLines: number
  readonly removedLines: number
  readonly proposedCharacters: number
}

/** The draft's last known writeback state. `prepared` carries the one-time confirmation, but the
 *  credential is only useful to a route this client does not call. */
export type DesktopEditDraftWritebackState =
  | { readonly state: 'none' }
  | {
      readonly state: 'prepared'
      readonly confirmationId: string
      readonly preparedAt: string
      readonly targetVersion: string
      readonly currentVersion: string | null
      readonly impact: DesktopEditDraftImpact
    }
  | { readonly state: 'not-ready'; readonly code: 'writeback-unavailable' }
  | { readonly state: 'refused'; readonly code: string }
  | { readonly state: 'unknown'; readonly code: string }
  | { readonly state: 'written'; readonly receiptRef: string }

/** The controlled draft view. `path` is workspace-relative; the absolute path never crosses. */
export interface DesktopEditDraft {
  readonly draftId: string
  readonly matterRef: string
  readonly path: string
  readonly name: string
  readonly proposedText: string
  readonly basedVersion: string
  readonly generatedBy: 'file-observation'
  readonly createdAt: string
  readonly updatedAt: string
  readonly sourceCharacters: number
  readonly proposedCharacters: number
  readonly sourceState: 'unchecked' | 'unchanged' | 'changed' | 'not-readable'
  readonly writeback: DesktopEditDraftWritebackState
}

export type DesktopEditDraftCreateOutcome =
  | { readonly kind: 'created'; readonly draft: DesktopEditDraft }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export type DesktopEditDraftUpdateOutcome =
  | { readonly kind: 'updated'; readonly draft: DesktopEditDraft }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export interface DesktopEditDraftDiffLine {
  readonly kind: 'context' | 'add' | 'remove'
  readonly text: string
}

/** A content diff computed by Sage, always labelled with the two versions it compared. */
export interface DesktopEditDraftDiff {
  readonly draftId: string
  readonly basedVersion: string
  readonly currentVersion: string | null
  readonly sourceChanged: boolean
  readonly addedLines: number
  readonly removedLines: number
  readonly lines: readonly DesktopEditDraftDiffLine[]
  readonly truncated: boolean
}

export type DesktopEditDraftDiffOutcome =
  | { readonly kind: 'read'; readonly diff: DesktopEditDraftDiff }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

/** The single pre-execution card. `effect:'not-yet-happened'` is the whole contract. */
export interface DesktopWritebackCard {
  readonly confirmationId: string
  readonly preparedAt: string
  readonly target: { readonly matterRef: string; readonly draftId: string; readonly path: string }
  readonly action: 'writeback-source-file'
  readonly targetVersion: string
  readonly currentVersion: string | null
  readonly impact: DesktopEditDraftImpact
  readonly costEstimate: { readonly state: 'unavailable'; readonly note: 'estimate-unavailable' }
  readonly effect: 'not-yet-happened'
}

export type DesktopPrepareWritebackOutcome =
  | { readonly kind: 'prepared'; readonly draftId: string; readonly card: DesktopWritebackCard }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

/** A wire count: a non-negative safe integer, or null when the value is not one. */
function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

/** `string | null` on the wire; `undefined` means the field is malformed. */
function stringOrNull(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

function boundedRef(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value.length <= MAX_REFERENCE_LENGTH
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length
}

/** The identity freshness gate answers before dispatch with no `state` field at all. The handler
 *  provably never ran, so this is a determinate refusal even on a write route. */
/** The projection-read admission's own envelope (`projection-read-admission.ts` `failure()`).
 *  It is emitted only before the provider runs, so it is determinate on write routes too. */
function projectionReadRefusal(value: Record<string, unknown>): string | null {
  if (value.state !== 'unavailable' && value.state !== 'denied' && value.state !== 'stale') return null
  return nonEmpty(value.code) && value.code.startsWith('projection-read-') ? value.code : null
}

function parseImpact(value: unknown): DesktopEditDraftImpact | null {
  if (!isRecord(value)) return null
  const addedLines = count(value.addedLines)
  const removedLines = count(value.removedLines)
  const proposedCharacters = count(value.proposedCharacters)
  if (addedLines === null || removedLines === null || proposedCharacters === null) return null
  return { addedLines, removedLines, proposedCharacters }
}

function parseWritebackState(value: unknown): DesktopEditDraftWritebackState | null {
  if (!isRecord(value)) return null
  if (value.state === 'none') return { state: 'none' }
  if (value.state === 'prepared') {
    if (!nonEmpty(value.confirmationId) || !nonEmpty(value.preparedAt) || !nonEmpty(value.targetVersion)) return null
    const currentVersion = stringOrNull(value.currentVersion)
    if (currentVersion === undefined) return null
    const impact = parseImpact(value.impact)
    if (impact === null) return null
    return {
      state: 'prepared',
      confirmationId: value.confirmationId,
      preparedAt: value.preparedAt,
      targetVersion: value.targetVersion,
      currentVersion,
      impact,
    }
  }
  if (value.state === 'not-ready') {
    return value.code === 'writeback-unavailable' ? { state: 'not-ready', code: 'writeback-unavailable' } : null
  }
  if (value.state === 'refused') {
    return nonEmpty(value.code) ? { state: 'refused', code: value.code } : null
  }
  if (value.state === 'unknown') {
    return nonEmpty(value.code) ? { state: 'unknown', code: value.code } : null
  }
  if (value.state === 'written') {
    return nonEmpty(value.receiptRef) ? { state: 'written', receiptRef: value.receiptRef } : null
  }
  return null
}

/** Validate a draft view field by field; a deviation is null, and the caller decides whether that
 *  becomes `unknown` (write routes) or a named refusal (read routes). */
function parseDraftView(value: unknown): DesktopEditDraft | null {
  if (!isRecord(value)) return null
  const strings = ['draftId', 'matterRef', 'path', 'name', 'basedVersion', 'createdAt', 'updatedAt'] as const
  for (const key of strings) {
    if (!nonEmpty(value[key])) return null
  }
  // The working copy may legitimately be empty (the user removed everything).
  if (typeof value.proposedText !== 'string') return null
  if (value.generatedBy !== 'file-observation') return null
  const sourceCharacters = count(value.sourceCharacters)
  const proposedCharacters = count(value.proposedCharacters)
  if (sourceCharacters === null || proposedCharacters === null) return null
  const sourceState = value.sourceState
  if (sourceState !== 'unchecked' && sourceState !== 'unchanged'
    && sourceState !== 'changed' && sourceState !== 'not-readable') return null
  const writeback = parseWritebackState(value.writeback)
  if (writeback === null) return null
  return {
    draftId: value.draftId as string,
    matterRef: value.matterRef as string,
    path: value.path as string,
    name: value.name as string,
    proposedText: value.proposedText,
    basedVersion: value.basedVersion as string,
    generatedBy: 'file-observation',
    createdAt: value.createdAt as string,
    updatedAt: value.updatedAt as string,
    sourceCharacters,
    proposedCharacters,
    sourceState,
    writeback,
  }
}

function parseDiff(value: unknown, draftId: string): DesktopEditDraftDiff | null {
  if (!isRecord(value)) return null
  if (value.draftId !== draftId) return null
  if (!nonEmpty(value.basedVersion)) return null
  const currentVersion = stringOrNull(value.currentVersion)
  if (currentVersion === undefined) return null
  if (typeof value.sourceChanged !== 'boolean' || typeof value.truncated !== 'boolean') return null
  const addedLines = count(value.addedLines)
  const removedLines = count(value.removedLines)
  if (addedLines === null || removedLines === null) return null
  if (!Array.isArray(value.lines)) return null
  const lines: DesktopEditDraftDiffLine[] = []
  for (const candidate of value.lines) {
    if (!isRecord(candidate) || typeof candidate.text !== 'string') return null
    if (candidate.kind !== 'context' && candidate.kind !== 'add' && candidate.kind !== 'remove') return null
    lines.push({ kind: candidate.kind, text: candidate.text })
  }
  return {
    draftId,
    basedVersion: value.basedVersion,
    currentVersion,
    sourceChanged: value.sourceChanged,
    addedLines,
    removedLines,
    lines,
    truncated: value.truncated,
  }
}

function parseWritebackCard(value: unknown, draftId: string): DesktopWritebackCard | null {
  if (!isRecord(value)) return null
  if (!nonEmpty(value.confirmationId) || !nonEmpty(value.preparedAt)) return null
  if (!isRecord(value.target)) return null
  if (!nonEmpty(value.target.matterRef) || value.target.draftId !== draftId || !nonEmpty(value.target.path)) return null
  if (value.action !== 'writeback-source-file') return null
  if (!nonEmpty(value.targetVersion)) return null
  const currentVersion = stringOrNull(value.currentVersion)
  if (currentVersion === undefined) return null
  const impact = parseImpact(value.impact)
  if (impact === null) return null
  if (!isRecord(value.costEstimate) || value.costEstimate.state !== 'unavailable'
    || value.costEstimate.note !== 'estimate-unavailable') return null
  if (value.effect !== 'not-yet-happened') return null
  return {
    confirmationId: value.confirmationId,
    preparedAt: value.preparedAt,
    target: { matterRef: value.target.matterRef, draftId, path: value.target.path },
    action: 'writeback-source-file',
    targetVersion: value.targetVersion,
    currentVersion,
    impact,
    costEstimate: { state: 'unavailable', note: 'estimate-unavailable' },
    effect: 'not-yet-happened',
  }
}

/** A write route: only the two determinate envelopes and an explicit `state:'refused'` may claim
 *  "did not happen". Everything else is indeterminate because main may have committed. */
function classifyCreateOutcome(input: unknown): DesktopEditDraftCreateOutcome {
  if (!isRecord(input)) return { kind: 'unknown' }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  const projection = projectionReadRefusal(input)
  if (projection !== null) return { kind: 'refused', code: projection }
  if (input.state === 'refused') {
    return { kind: 'refused', code: nonEmpty(input.code) ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'created') return { kind: 'unknown' }
  const draft = parseDraftView(input.draft)
  return draft === null ? { kind: 'unknown' } : { kind: 'created', draft }
}

function classifyUpdateOutcome(input: unknown, draftId: string): DesktopEditDraftUpdateOutcome {
  if (!isRecord(input)) return { kind: 'unknown' }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  const projection = projectionReadRefusal(input)
  if (projection !== null) return { kind: 'refused', code: projection }
  if (input.state === 'refused') {
    return { kind: 'refused', code: nonEmpty(input.code) ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'updated') return { kind: 'unknown' }
  const draft = parseDraftView(input.draft)
  if (draft === null || draft.draftId !== draftId) return { kind: 'unknown' }
  return { kind: 'updated', draft }
}

function classifyDiffOutcome(input: unknown, draftId: string): DesktopEditDraftDiffOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  const projection = projectionReadRefusal(input)
  if (projection !== null) return { kind: 'refused', code: projection }
  if (input.state === 'refused') {
    return { kind: 'refused', code: nonEmpty(input.code) ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'read') return { kind: 'refused', code: UNRECOGNISED }
  const diff = parseDiff(input.diff, draftId)
  return diff === null ? { kind: 'refused', code: UNRECOGNISED } : { kind: 'read', diff }
}

/** Preparing a writeback mints a one-time confirmation, so this route is a write for outcome
 *  purposes even though it touches no source file itself. */
function classifyPrepareOutcome(input: unknown, draftId: string): DesktopPrepareWritebackOutcome {
  if (!isRecord(input)) return { kind: 'unknown' }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  const projection = projectionReadRefusal(input)
  if (projection !== null) return { kind: 'refused', code: projection }
  if (input.state === 'refused') {
    return { kind: 'refused', code: nonEmpty(input.code) ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'prepared' || input.draftId !== draftId) return { kind: 'unknown' }
  const card = parseWritebackCard(input.card, draftId)
  return card === null ? { kind: 'unknown' } : { kind: 'prepared', draftId, card }
}

interface RawAnswer {
  readonly ok: boolean
  readonly status: number
  readonly body: unknown
}

/** POST one exact body. A non-2xx keeps only its status; a 2xx body that is not JSON throws into
 *  the caller's catch — either way the result cannot be read as a success. */
async function post(path: string, body: string): Promise<RawAnswer> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    cache: 'no-store',
    signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) return { ok: false, status: response.status, body: null }
  return { ok: true, status: response.status, body: await response.json() }
}

/**
 * Create one draft from a workspace file reference. The reference must come from
 * `createDesktopFileReference`; the route resolves it against the active matter and trusted
 * workspace root and refuses `projection-read-unavailable` when it cannot.
 */
export async function createDesktopEditDraft(referenceId: string): Promise<DesktopEditDraftCreateOutcome> {
  if (!boundedRef(referenceId)) return { kind: 'refused', code: 'invalid-edit-draft-request' }
  const body = JSON.stringify({ referenceId })
  if (utf8Length(body) > MAX_ACTION_BYTES) return { kind: 'refused', code: 'request-too-large' }
  try {
    const answer = await post(PATHS.create, body)
    const transportRefusal = TRANSPORT_REFUSALS[answer.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!answer.ok) return { kind: 'unknown' }
    return classifyCreateOutcome(answer.body)
  } catch {
    return { kind: 'unknown' }
  }
}

/**
 * Replace the draft's working copy. `proposedText` may be empty (removing everything is an edit);
 * its 65,536-character parser bound is unreachable in practice because the 4,096-byte transport
 * bound refuses first.
 */
export async function updateDesktopEditDraft(
  draftId: string,
  proposedText: string,
): Promise<DesktopEditDraftUpdateOutcome> {
  if (!boundedRef(draftId)) return { kind: 'refused', code: 'invalid-edit-draft-request' }
  if (typeof proposedText !== 'string' || proposedText.length > MAX_PROPOSED_TEXT_LENGTH) {
    return { kind: 'refused', code: 'invalid-edit-draft-request' }
  }
  const body = JSON.stringify({ draftId, proposedText })
  if (utf8Length(body) > MAX_ACTION_BYTES) return { kind: 'refused', code: 'request-too-large' }
  try {
    const answer = await post(PATHS.update, body)
    const transportRefusal = TRANSPORT_REFUSALS[answer.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!answer.ok) return { kind: 'unknown' }
    return classifyUpdateOutcome(answer.body, draftId)
  } catch {
    return { kind: 'unknown' }
  }
}

/** Read the version-bound diff. `sourceChanged` is the honest reading of a moved source; the
 *  caller must never merge or silently re-base on it. */
export async function readDesktopEditDraftDiff(draftId: string): Promise<DesktopEditDraftDiffOutcome> {
  if (!boundedRef(draftId)) return { kind: 'refused', code: 'invalid-edit-draft-request' }
  const body = JSON.stringify({ draftId })
  if (utf8Length(body) > MAX_ACTION_BYTES) return { kind: 'refused', code: 'request-too-large' }
  try {
    const answer = await post(PATHS.diff, body)
    const transportRefusal = TRANSPORT_REFUSALS[answer.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!answer.ok) return { kind: 'refused', code: UNRECOGNISED }
    return classifyDiffOutcome(answer.body, draftId)
  } catch {
    return { kind: 'unknown' }
  }
}

/** Mint the pre-execution card for one writeback. Preparing changes no source file; the card says
 *  `effect:'not-yet-happened'` and carries the versions it was prepared against. */
export async function prepareDesktopWriteback(draftId: string): Promise<DesktopPrepareWritebackOutcome> {
  if (!boundedRef(draftId)) return { kind: 'refused', code: 'invalid-edit-draft-request' }
  const body = JSON.stringify({ draftId })
  if (utf8Length(body) > MAX_ACTION_BYTES) return { kind: 'refused', code: 'request-too-large' }
  try {
    const answer = await post(PATHS.prepareWriteback, body)
    const transportRefusal = TRANSPORT_REFUSALS[answer.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!answer.ok) return { kind: 'unknown' }
    return classifyPrepareOutcome(answer.body, draftId)
  } catch {
    return { kind: 'unknown' }
  }
}

/**
 * The `editDrafts` slot of `/.sage/state`.
 *
 * Main filters this slot by the caller's active matter (see `edit-drafts.ts` `list`), so what
 * arrives here is already scoped. The renderer still validates it field by field: a malformed
 * row is dropped with the whole slot, never rendered half-read.
 *
 * Three states, kept distinct on purpose:
 *   read        — the list is the truth, including "zero drafts"
 *   unavailable — either the assembly has no port, or no matter is selected. NOT "no drafts".
 */
export interface DesktopEditDraftSlot {
  readonly state: 'read' | 'unavailable'
  readonly drafts: readonly DesktopEditDraft[]
}

function parseEditDraftSlot(input: unknown): DesktopEditDraftSlot | null {
  if (!isRecord(input)) return null
  if (input.state !== 'read' && input.state !== 'unavailable') return null
  if (!Array.isArray(input.drafts)) return null
  const drafts: DesktopEditDraft[] = []
  for (const candidate of input.drafts) {
    const parsed = parseDraftView(candidate)
    if (parsed === null) return null
    drafts.push(parsed)
  }
  return { state: input.state, drafts }
}

export { parseEditDraftSlot }

export type DesktopWritebackOutcome =
  | { readonly kind: 'written'; readonly draftId: string; readonly receiptRef: string }
  | { readonly kind: 'not-ready'; readonly draftId: string; readonly code: string }
  | { readonly kind: 'refused'; readonly draftId?: string; readonly code: string }
  | { readonly kind: 'unknown'; readonly code?: string }

export async function writebackDesktopEditDraft(draftId: string, confirmationId: string): Promise<DesktopWritebackOutcome> {
  if (!boundedRef(draftId) || !boundedRef(confirmationId)) return { kind: 'refused', code: 'invalid-edit-draft-request' }
  const body = JSON.stringify({ draftId, confirmationId })
  if (utf8Length(body) > MAX_ACTION_BYTES) return { kind: 'refused', code: 'request-too-large' }
  try {
    const answer = await post(PATHS.writeback, body)
    const transportRefusal = TRANSPORT_REFUSALS[answer.status]
    if (transportRefusal !== undefined) return { kind: 'refused', code: transportRefusal }
    if (!answer.ok || !isRecord(answer.body)) return { kind: 'unknown' }
    const b = answer.body
    const idRef = identityRefusal(b)
    if (idRef !== null) return { kind: 'refused', code: idRef }
    if (b.state === 'written' && typeof b.receiptRef === 'string' && b.receiptRef !== '') {
      return { kind: 'written', draftId, receiptRef: b.receiptRef }
    }
    if (b.state === 'not-ready') {
      return { kind: 'not-ready', draftId, code: typeof b.code === 'string' ? b.code : 'writeback-unavailable' }
    }
    if (b.state === 'refused') {
      return { kind: 'refused', draftId, code: typeof b.code === 'string' ? b.code : UNRECOGNISED }
    }
    return { kind: 'unknown', ...(typeof b.code === 'string' ? { code: b.code } : {}) }
  } catch {
    return { kind: 'unknown' }
  }
}
