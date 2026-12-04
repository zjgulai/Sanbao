import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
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
  const response = await fetch(SIDE_CHAT_PATH, {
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
  if (!reference(sideChatId) || trimmed === '' || trimmed.length > 16_384) {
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
  if (!reference(sideChatId) || trimmed === '' || trimmed.length > 16_384) {
    return { kind: 'refused', code: 'invalid-side-chat-request' }
  }
  try {
    return classifySideChatReturn(await post({ action: 'return', sideChatId, text: trimmed }))
  } catch {
    return { kind: 'unknown', code: 'side-chat-return-outcome-unknown' }
  }
}
