/** Renderer-side contract for the inbox-message route (`/.sage/inbox/messages`,
 *  Figma S047–S053, DB-7). The wire shapes mirror `src/main/inbox/inbox-message-store.ts`
 *  records; main owns persistence, this module owns only the read/write side the
 *  收件 page consumes. `message-record` is the poller's act — the renderer never
 *  fabricates inbound items; it only reads the ledger and triages it
 *  (message-read / message-update / message-remove). */

export type InboxMessageChannelType = 'feishu' | 'wecom' | 'dingtalk' | 'telegram'

export interface InboxMessageEntry {
  readonly messageId: string
  readonly channelId: string
  readonly channelType: InboxMessageChannelType
  readonly externalId: string
  readonly senderName: string
  readonly text: string
  readonly receivedAt: string
  readonly readAt: string | null
  /** Set when the message was organized into a matter; null while still triage. */
  readonly matterRef: string | null
  /** @ 与指派: who this item is assigned to; null when nobody is named. */
  readonly assignee: string | null
  /** 交接给你的事项 (S053): who handed this item over; null otherwise. */
  readonly delegatedFrom: string | null
  readonly handoverNote: string | null
  readonly linkedDraftId?: string | null
  readonly repliedAt?: string | null
  readonly lastReplyText?: string | null
  readonly createdAt: string
}

export type InboxMessagesReadResult =
  | { readonly state: 'read', readonly messages: readonly InboxMessageEntry[], readonly capturedAt?: string }
  | { readonly state: 'unavailable', readonly code?: string }

export type InboxMessageWriteResult = {
  readonly state: string
  readonly id?: string
  readonly code?: string
  readonly message?: string
}

export const INBOX_MESSAGE_CHANNEL_LABELS: Readonly<Record<InboxMessageChannelType, string>> = {
  feishu: '飞书',
  wecom: '企业微信',
  dingtalk: '钉钉',
  telegram: 'Telegram',
}

const isInboxMessage = (value: unknown): value is InboxMessageEntry => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return typeof record.messageId === 'string'
    && typeof record.channelId === 'string'
    && (record.channelType === 'feishu' || record.channelType === 'wecom' || record.channelType === 'dingtalk' || record.channelType === 'telegram')
    && typeof record.senderName === 'string'
    && typeof record.text === 'string'
    && typeof record.receivedAt === 'string'
    && typeof record.createdAt === 'string'
}

export async function fetchInboxMessages(): Promise<InboxMessagesReadResult> {
  try {
    const response = await fetch('/.sage/inbox/messages')
    const body = await response.json() as { state?: string, code?: string, messages?: unknown, capturedAt?: unknown } & Record<string, unknown>
    return body.state === 'read' && Array.isArray(body.messages) && body.messages.every(isInboxMessage)
      ? { state: 'read', messages: body.messages, ...(typeof body.capturedAt === 'string' ? { capturedAt: body.capturedAt } : {}) }
      : { state: 'unavailable', ...(typeof body.code === 'string' ? { code: body.code } : {}) }
  } catch {
    return { state: 'unavailable' }
  }
}

export async function postInboxMessage(body: Record<string, unknown>): Promise<InboxMessageWriteResult> {
  const response = await fetch('/.sage/inbox/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return await response.json() as InboxMessageWriteResult
}
