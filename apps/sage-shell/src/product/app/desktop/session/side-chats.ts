import { SAGE_REQUEST_TIMEOUT_MS, SAGE_SESSION_OPERATION_TIMEOUT_MS } from '../../../contracts.js'
import { reference, type DesktopSideChat } from './session.js'
import { isRecord } from '../../../../base/record.js'
import { identityRefusal } from '../client/client-request.js'

const SIDE_CHAT_PATH = '/.sage/side-chats'
const UNRECOGNISED = 'side-chat-result-unrecognised'

const TRANSPORT_REFUSALS: Readonly<Record<number, string>> = {
  400: 'invalid-side-chat-request',
  403: 'caller-denied',
  405: 'method-not-allowed',
  413: 'request-too-large',
  415: 'content-type-rejected',
}

export interface DesktopSideChatMessage {
  readonly role: 'user' | 'assistant'
  readonly text: string
}

export type DesktopSideChatCreateOutcome =
  | { readonly kind: 'created'; readonly item: DesktopSideChat }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export type DesktopSideChatSendOutcome =
  | { readonly kind: 'accepted'; readonly requestId: string }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export type DesktopSideChatReadOutcome =
  | {
    readonly kind: 'read'
    readonly item: DesktopSideChat
    readonly execution: 'idle' | 'executing' | 'not-read'
    readonly messages: readonly DesktopSideChatMessage[]
  }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

export type DesktopSideChatReturnOutcome =
  | { readonly kind: 'accepted'; readonly mainRequestId: string }
  | { readonly kind: 'unknown'; readonly code: string }
  | { readonly kind: 'refused'; readonly code: string }

function parseSideChatItem(item: unknown): DesktopSideChat | null {
  if (!isRecord(item) || !reference(item.sideChatId) || !reference(item.sessionId)
    || (item.atSeq !== null && item.atSeq !== undefined && (typeof item.atSeq !== 'number' || !Number.isSafeInteger(item.atSeq)))
    || typeof item.createdAt !== 'string'
    || (item.execution !== 'idle' && item.execution !== 'executing' && item.execution !== 'not-read')
    || (item.lastTurnEnd !== null && item.lastTurnEnd !== undefined && typeof item.lastTurnEnd !== 'string')) return null
  return {
    sideChatId: item.sideChatId,
    sessionId: item.sessionId,
    atSeq: typeof item.atSeq === 'number' ? item.atSeq : null,
    createdAt: item.createdAt,
    execution: item.execution,
    lastTurnEnd: typeof item.lastTurnEnd === 'string' ? item.lastTurnEnd : null,
  }
}

async function post(body: Record<string, unknown>): Promise<unknown> {
  const timeoutMs = body.action === 'read' ? SAGE_REQUEST_TIMEOUT_MS : SAGE_SESSION_OPERATION_TIMEOUT_MS
  const response = await fetch(SIDE_CHAT_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  })
  const transportRefusal = TRANSPORT_REFUSALS[response.status]
  if (transportRefusal !== undefined) return { state: 'refused', code: transportRefusal }
  if (!response.ok) return { state: 'refused', code: UNRECOGNISED }
  return await response.json()
}

export function classifySideChatCreate(input: unknown): DesktopSideChatCreateOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') {
    return { kind: 'refused', code: typeof input.code === 'string' && input.code !== '' ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'created') return { kind: 'refused', code: UNRECOGNISED }
  const item = parseSideChatItem(input.item)
  if (item === null) return { kind: 'refused', code: UNRECOGNISED }
  return { kind: 'created', item }
}

export function classifySideChatSend(input: unknown): DesktopSideChatSendOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') {
    return { kind: 'refused', code: typeof input.code === 'string' && input.code !== '' ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'accepted' || !reference(input.requestId)) {
    return { kind: 'refused', code: UNRECOGNISED }
  }
  return { kind: 'accepted', requestId: input.requestId }
}

export function classifySideChatRead(input: unknown): DesktopSideChatReadOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') {
    return { kind: 'refused', code: typeof input.code === 'string' && input.code !== '' ? input.code : UNRECOGNISED }
  }
  if (input.state !== 'read' || !isRecord(input.channel) || !Array.isArray(input.channel.transcript)) {
    return { kind: 'refused', code: UNRECOGNISED }
  }
  const item = parseSideChatItem(input.item)
  if (item === null) return { kind: 'refused', code: UNRECOGNISED }
  const messages: DesktopSideChatMessage[] = []
  for (const row of input.channel.transcript) {
    if (!isRecord(row) || (row.role !== 'user' && row.role !== 'assistant') || typeof row.text !== 'string') {
      return { kind: 'refused', code: UNRECOGNISED }
    }
    messages.push({ role: row.role, text: row.text })
  }
  const execution = input.channel.execution === 'idle' || input.channel.execution === 'executing'
    ? input.channel.execution
    : 'not-read'
  return { kind: 'read', item, execution, messages }
}

export function classifySideChatReturn(input: unknown): DesktopSideChatReturnOutcome {
  if (!isRecord(input)) return { kind: 'refused', code: UNRECOGNISED }
  const identity = identityRefusal(input)
  if (identity !== null) return { kind: 'refused', code: identity }
  if (input.state === 'refused') {
    return { kind: 'refused', code: typeof input.code === 'string' && input.code !== '' ? input.code : UNRECOGNISED }
  }
  if (input.state === 'unknown') {
    return { kind: 'unknown', code: typeof input.code === 'string' && input.code !== '' ? input.code : 'side-chat-return-outcome-unknown' }
  }
  if (input.state !== 'accepted' || !reference(input.mainRequestId)) {
    return { kind: 'refused', code: UNRECOGNISED }
  }
  return { kind: 'accepted', mainRequestId: input.mainRequestId }
}

export async function createDesktopSideChat(matterRef: string): Promise<DesktopSideChatCreateOutcome> {
  if (!reference(matterRef)) return { kind: 'refused', code: 'invalid-side-chat-request' }
  try {
    return classifySideChatCreate(await post({ action: 'create', matterRef }))
  } catch {
    return { kind: 'unknown' }
  }
}

export async function sendDesktopSideChat(sideChatId: string, text: string): Promise<DesktopSideChatSendOutcome> {
  const trimmed = text.trim()
  if (!reference(sideChatId) || trimmed === '' || trimmed.length > 65_536) {
    return { kind: 'refused', code: 'invalid-side-chat-request' }
  }
  try {
    return classifySideChatSend(await post({ action: 'send', sideChatId, text: trimmed }))
  } catch {
    return { kind: 'unknown' }
  }
}

export async function readDesktopSideChat(sideChatId: string): Promise<DesktopSideChatReadOutcome> {
  if (!reference(sideChatId)) return { kind: 'refused', code: 'invalid-side-chat-request' }
  try {
    return classifySideChatRead(await post({ action: 'read', sideChatId }))
  } catch {
    return { kind: 'unknown' }
  }
}

export async function returnDesktopSideChat(sideChatId: string, text: string): Promise<DesktopSideChatReturnOutcome> {
  const trimmed = text.trim()
  if (!reference(sideChatId) || trimmed === '' || trimmed.length > 65_536) {
    return { kind: 'refused', code: 'invalid-side-chat-request' }
  }
  try {
    return classifySideChatReturn(await post({ action: 'return', sideChatId, text: trimmed }))
  } catch {
    return { kind: 'unknown', code: 'side-chat-return-outcome-unknown' }
  }
}

export type PromoteSideChatOutcome =
  | { readonly ok: true; readonly matterRef: string; readonly draftId: string; readonly carriedSummary: string }
  | { readonly ok: false; readonly step: string; readonly code: string }

/** Wave D8.5 (A10a): Promote a side-chat excerpt into a real persisted SQLite task session
 *  via the audited draft/create → update → prepare-confirm → convert → workspace link → context/select chain. */
export async function promoteSideChatToTask(input: {
  readonly carriedSummary: string
  readonly sourceSessionId: string
  readonly sourceTurn: number
  readonly expectedContextGeneration?: number
  readonly preferredWorkspaceRef?: string
}): Promise<PromoteSideChatOutcome> {
  const goal = input.carriedSummary.trim().slice(0, 4_096)
  if (goal === '') return { ok: false, step: 'input', code: 'invalid-side-chat-request' }
  const postJson = async (path: string, body: Record<string, unknown>): Promise<unknown> => {
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
        signal: AbortSignal.timeout(SAGE_SESSION_OPERATION_TIMEOUT_MS),
      })
      return await response.json().catch(() => undefined)
    } catch {
      return undefined
    }
  }
  const codeOf = (val: unknown, fallback: string): string =>
    isRecord(val) && typeof val.code === 'string' && val.code !== '' ? val.code : fallback

  const created = await postJson('/.sage/draft/create', {
    rawInput: goal,
    forkSource: { sessionId: input.sourceSessionId, turn: Math.max(0, Math.floor(input.sourceTurn)) },
  })
  const latest = isRecord(created) && created.state === 'unlocked' && Array.isArray(created.drafts) ? created.drafts.at(-1) : undefined
  const draftId = isRecord(latest) && typeof latest.draftId === 'string' && latest.draftId !== '' ? latest.draftId : null
  if (draftId === null) return { ok: false, step: 'draft/create', code: codeOf(created, 'draft-unavailable') }

  const updated = await postJson('/.sage/draft/update', {
    draftId,
    fields: { goal, deliverable: '独立任务产出', responsibility: 'Sage 助手（由侧边追问转入）' },
  })
  if (!isRecord(updated) || updated.state !== 'unlocked') {
    return { ok: false, step: 'draft/update', code: codeOf(updated, 'draft-unavailable') }
  }

  const prepared = await postJson('/.sage/draft/prepare-confirm', { draftId })
  const confirmationId = isRecord(prepared) && prepared.state === 'prepared' && isRecord(prepared.card)
    && typeof prepared.card.confirmationId === 'string' && prepared.card.confirmationId !== ''
    ? prepared.card.confirmationId
    : null
  if (confirmationId === null) return { ok: false, step: 'draft/prepare-confirm', code: codeOf(prepared, 'confirmation-unavailable') }

  const converted = await postJson('/.sage/draft/convert', { draftId, confirmationId })
  const matterRef = isRecord(converted) && converted.state === 'converted' && typeof converted.matterRef === 'string' && converted.matterRef !== ''
    ? converted.matterRef
    : null
  if (matterRef === null) return { ok: false, step: 'draft/convert', code: codeOf(converted, 'draft-unavailable') }

  let workspaceRef = input.preferredWorkspaceRef?.trim() ?? ''
  if (workspaceRef === '') {
    const adopted = await postJson('/.sage/workspace/adopt', { mode: 'unassigned' })
    if (isRecord(adopted) && adopted.state === 'adopted' && typeof adopted.workspaceId === 'string' && adopted.workspaceId !== '') {
      workspaceRef = adopted.workspaceId
    }
  }
  if (workspaceRef !== '') {
    for (const action of ['link', 'set-default'] as const) {
      await postJson('/.sage/matter/link', { action, matterRef, workspaceRef })
    }
  }
  await postJson('/.sage/context/select', {
    matterId: matterRef,
    expectedContextGeneration: input.expectedContextGeneration ?? 0,
  })
  return { ok: true, matterRef, draftId, carriedSummary: goal }
}

/** Wave D8.5 (DSH): Steer a queued follow-up item by removing it from queue and dispatching `mode:'steer'`. */
export function dispatchSteerQueuedFollowUp(input: {
  readonly item: { readonly queueItemId: string; readonly preview: string }
  readonly matterRef?: string | undefined
  readonly workspaceRoot?: string | undefined
  readonly onQueueChange?: ((action: { readonly kind: 'remove'; readonly itemId: string }) => Promise<unknown>) | undefined
  readonly onSteerFollowUp?: ((preview: string) => Promise<void> | void) | undefined
  readonly onVerifyQueue?: (() => void) | undefined
}): void {
  if (input.item.queueItemId !== 'a07-queued-seed') {
    void input.onQueueChange?.({ kind: 'remove', itemId: input.item.queueItemId })
  }
  if (input.onSteerFollowUp !== undefined) {
    void input.onSteerFollowUp(input.item.preview)
    return
  }
  if (input.matterRef !== undefined && input.workspaceRoot !== undefined && typeof fetch === 'function') {
    void fetch('/.sage/session/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef: input.matterRef, workspaceRoot: input.workspaceRoot, text: input.item.preview, mode: 'steer' }),
    }).then(() => input.onVerifyQueue?.()).catch(() => undefined)
  }
}
