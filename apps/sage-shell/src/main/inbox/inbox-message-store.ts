/**
 * Local inbox-message domain (Figma S047–S053, DB-7 projection source).
 *
 *   $SAGE_ROOT/inbox/messages.json   (0600)
 *
 * One record per inbound channel item — the ledger the poll runner appends to and the
 * 收件 page projects through `matterList.inbox`. A message may stay unlinked
 * (`matterRef: null`, still triage) or link to the matter it was organized into; the
 * link carries the Figma inbox fields — `assignee` (@ 与指派), `delegate` (交接来源,
 * S053), `handoverNote` — so the partition view filters on real facts, never on
 * fabricated assignments.
 *
 * `externalId` is the channel's own message id: the poller refetches overlap, so
 * `message-record` dedupes on (channelId, externalId) and returns the existing record
 * instead of double-counting. Credential VALUES never enter this file — the channel's
 * `credentialsRef` name lives on the channel record, not here.
 *
 * An absent file is an honest empty read; a malformed file is `unavailable`, never an
 * empty list. Same atomic-write discipline as every domain store.
 */
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import type { InboxMessageWriteRequest } from '../../appservice/contracts.js'
import type { InboxChannelType } from './inbox-channel-store.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'
import { readEnvelope, writeEnvelope } from '../../persistence/atomic-json-store.js'
import { isRecord } from '../../base/record.js'
import { isIso } from '../../base/time.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export const INBOX_MESSAGES_SCHEMA = 'sage.inbox.messages.v1'

export interface InboxMessageRecord {
  readonly messageId: string
  /** INB- channel this arrived on; validated against inbox/channels.json at write time. */
  readonly channelId: string
  readonly channelType: InboxChannelType
  /** The channel platform's own id for this message — the poller dedupe key. */
  readonly externalId: string
  readonly senderName: string
  readonly text: string
  readonly receivedAt: string
  readonly readAt: string | null
  /** Set when the message was organized into a matter; null while it is still triage. */
  readonly matterRef: string | null
  /** @ 与指派: who this item is assigned to; null when nobody is named. */
  readonly assignee: string | null
  /** 交接给你的事项 (S053): who handed this matter over; null otherwise. */
  readonly delegatedFrom: string | null
  readonly handoverNote: string | null
  readonly linkedDraftId?: string | null
  readonly repliedAt?: string | null
  readonly lastReplyText?: string | null
  readonly createdAt: string
}

export type InboxMessageRead =
  | { readonly state: 'read'; readonly messages: readonly InboxMessageRecord[]; readonly capturedAt: string }
  | { readonly state: 'unavailable' }

export type InboxMessageWriteOutcome =
  | { readonly state: 'saved'; readonly entity: 'message'; readonly id: string; readonly deduplicated: boolean; readonly savedAt: string }
  | { readonly state: 'rejected'; readonly code: string; readonly message: string }
  | { readonly state: 'unavailable' }

export function inboxMessagesPath(root: string): string {
  return join(root, DATA_FILES.inboxMessages)
}

const boundedText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max
const nullableText = (value: unknown, max: number): value is string | null =>
  value === null || (typeof value === 'string' && value.length <= max)
const SAFE_MESSAGE_ID = /^MSG-[A-Za-z0-9]{8}$/u
const SAFE_CHANNEL_ID = /^INB-[A-Za-z0-9]{8}$/u
const SAFE_EXTERNAL_ID = /^[A-Za-z0-9][A-Za-z0-9:._/-]{0,255}$/u
const CHANNEL_TYPES: readonly InboxChannelType[] = ['feishu', 'wecom', 'dingtalk', 'telegram']
const MAX_MESSAGES = 500
const MAX_TEXT = 2000
const MAX_NAME = 120
const MAX_NOTE = 300

function parseMessage(value: unknown): InboxMessageRecord | null {
  if (!isRecord(value)) return null
  const { messageId, channelId, channelType, externalId, senderName, text, receivedAt, readAt, matterRef, assignee, delegatedFrom, handoverNote, linkedDraftId, repliedAt, lastReplyText, createdAt } = value
  if (typeof messageId !== 'string' || !SAFE_MESSAGE_ID.test(messageId)) return null
  if (typeof channelId !== 'string' || !SAFE_CHANNEL_ID.test(channelId)) return null
  if (typeof channelType !== 'string' || !CHANNEL_TYPES.includes(channelType as InboxChannelType)) return null
  if (typeof externalId !== 'string' || !SAFE_EXTERNAL_ID.test(externalId)) return null
  if (!boundedText(senderName, MAX_NAME)) return null
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null
  if (!isIso(receivedAt) || !isIso(createdAt)) return null
  if (!(readAt === null || isIso(readAt))) return null
  if (!(matterRef === null || boundedText(matterRef, 200))) return null
  if (!nullableText(assignee, MAX_NAME) || !nullableText(delegatedFrom, MAX_NAME) || !nullableText(handoverNote, MAX_NOTE)) return null
  if (!(linkedDraftId === undefined || linkedDraftId === null || boundedText(linkedDraftId, 128))) return null
  if (!(repliedAt === undefined || repliedAt === null || isIso(repliedAt))) return null
  if (!(lastReplyText === undefined || lastReplyText === null || (typeof lastReplyText === 'string' && lastReplyText.length <= 500))) return null
  return {
    messageId, channelId, channelType: channelType as InboxChannelType, externalId,
    senderName, text, receivedAt, readAt: readAt as string | null,
    matterRef: matterRef as string | null,
    assignee: assignee as string | null, delegatedFrom: delegatedFrom as string | null,
    handoverNote: handoverNote as string | null,
    linkedDraftId: (linkedDraftId ?? null) as string | null,
    ...(repliedAt == null ? {} : { repliedAt }),
    ...(lastReplyText == null ? {} : { lastReplyText }),
    createdAt,
  }
}

export function readInboxMessages(root: string): InboxMessageRead {
  const filePath = inboxMessagesPath(root)
  const messages = readEnvelope(filePath, INBOX_MESSAGES_SCHEMA, parseMessage)
  if (messages === 'absent') return { state: 'read', messages: [], capturedAt: new Date().toISOString() }
  if (messages === 'invalid') return { state: 'unavailable' }
  return { state: 'read', messages, capturedAt: new Date().toISOString() }
}

function writeMessages(root: string, messages: readonly InboxMessageRecord[]): boolean {
  const filePath = inboxMessagesPath(root)
  return writeEnvelope(filePath, INBOX_MESSAGES_SCHEMA, messages)
}

const reject = (code: string, message: string): InboxMessageWriteOutcome => ({ state: 'rejected', code, message })

export interface InboxMessageDeps {
  /** Cross-store fact: the channel's declared type, or null when no such channel exists.
   *  The record's channelType must match — a message claiming a different platform than
   *  its channel is inconsistent data, not a new fact. */
  readonly knownChannel: (channelId: string) => InboxChannelType | null
  /** Cross-store fact: a linked matterRef must name a real matter (matterList projection). */
  readonly knownMatter: (matterRef: string) => boolean
}

export function mutateInboxMessages(root: string, request: InboxMessageWriteRequest, deps: InboxMessageDeps): InboxMessageWriteOutcome {
  const current = readInboxMessages(root)
  if (current.state !== 'read') return { state: 'unavailable' }
  const now = new Date().toISOString()
  const byId = new Map(current.messages.map((message) => [message.messageId, message]))

  const persist = (messages: readonly InboxMessageRecord[]): InboxMessageWriteOutcome | null => {
    if (messages.length > MAX_MESSAGES) return reject('inbox-capacity-exceeded', '收件消息数量超出上限。')
    return writeMessages(root, messages) ? null : { state: 'unavailable' }
  }

  switch (request.kind) {
    case 'message-record': {
      const channelType = deps.knownChannel(request.channelId)
      if (channelType === null) return reject('channel-not-found', '收件渠道不存在。')
      if (channelType !== request.channelType) return reject('channel-type-mismatch', '消息渠道类型与渠道记录不一致。')
      const duplicate = current.messages.find((message) => message.channelId === request.channelId && message.externalId === request.externalId)
      if (duplicate !== undefined) {
        return { state: 'saved', entity: 'message', id: duplicate.messageId, deduplicated: true, savedAt: now }
      }
      if (current.messages.length >= MAX_MESSAGES) return reject('inbox-capacity-exceeded', '收件消息数量超出上限。')
      const messageId = `MSG-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`
      const message: InboxMessageRecord = {
        messageId,
        channelId: request.channelId,
        channelType,
        externalId: request.externalId,
        senderName: request.senderName.trim(),
        text: request.text,
        receivedAt: request.receivedAt ?? now,
        readAt: null,
        matterRef: null,
        assignee: null,
        delegatedFrom: null,
        handoverNote: null,
        linkedDraftId: null,
        createdAt: now,
      }
      const failure = persist([...current.messages, message])
      return failure ?? { state: 'saved', entity: 'message', id: messageId, deduplicated: false, savedAt: now }
    }
    case 'message-read': {
      const target = byId.get(request.messageId)
      if (target === undefined) return reject('message-not-found', '收件消息不存在。')
      if (target.readAt !== null) {
        return { state: 'saved', entity: 'message', id: request.messageId, deduplicated: true, savedAt: now }
      }
      const updated: InboxMessageRecord = { ...target, readAt: now }
      const failure = persist(current.messages.map((message) => message.messageId === request.messageId ? updated : message))
      return failure ?? { state: 'saved', entity: 'message', id: request.messageId, deduplicated: false, savedAt: now }
    }
    case 'message-update': {
      const target = byId.get(request.messageId)
      if (target === undefined) return reject('message-not-found', '收件消息不存在。')
      // Every patch field absent means there is nothing to persist — answering saved
      // would claim a change that never happened.
      if (request.matterRef === undefined && request.assignee === undefined
        && request.delegatedFrom === undefined && request.handoverNote === undefined
        && request.linkedDraftId === undefined) {
        return reject('empty-patch', '消息更新没有携带任何字段。')
      }
      // Explicit null clears a field; undefined keeps it. A linked matter must be a real
      // matter — an inbox row pointing at nothing would be a fabricated association.
      const matterRef = request.matterRef === undefined ? target.matterRef : request.matterRef
      if (matterRef !== null && matterRef !== target.matterRef && !deps.knownMatter(matterRef)) {
        return reject('matter-not-found', '关联的事项不存在。')
      }
      const updated: InboxMessageRecord = {
        ...target,
        ...(request.matterRef === undefined ? {} : { matterRef }),
        ...(request.assignee === undefined ? {} : { assignee: request.assignee }),
        ...(request.delegatedFrom === undefined ? {} : { delegatedFrom: request.delegatedFrom }),
        ...(request.handoverNote === undefined ? {} : { handoverNote: request.handoverNote }),
        ...(request.linkedDraftId === undefined ? {} : { linkedDraftId: request.linkedDraftId }),
      }
      const failure = persist(current.messages.map((message) => message.messageId === request.messageId ? updated : message))
      return failure ?? { state: 'saved', entity: 'message', id: request.messageId, deduplicated: false, savedAt: now }
    }
    case 'message-remove': {
      if (!byId.has(request.messageId)) return reject('message-not-found', '收件消息不存在。')
      const failure = persist(current.messages.filter((message) => message.messageId !== request.messageId))
      return failure ?? { state: 'saved', entity: 'message', id: request.messageId, deduplicated: false, savedAt: now }
    }
    case 'message-reply': {
      return reject('reply-runner-not-wired', '飞书回复执行器未连接。')
    }
  }
}

export function recordInboxMessageReply(root: string, messageId: string, replyText: string): InboxMessageWriteOutcome {
  const current = readInboxMessages(root)
  if (current.state !== 'read') return { state: 'unavailable' }
  const target = current.messages.find((message) => message.messageId === messageId)
  if (target === undefined) return reject('message-not-found', '收件消息不存在。')
  const now = new Date().toISOString()
  const updated: InboxMessageRecord = {
    ...target,
    readAt: target.readAt ?? now,
    repliedAt: now,
    lastReplyText: sanitizeSellerOutputText(replyText.trim()).slice(0, 500),
  }
  const ok = writeMessages(root, current.messages.map((message) => message.messageId === messageId ? updated : message))
  return ok
    ? { state: 'saved', entity: 'message', id: messageId, deduplicated: false, savedAt: now }
    : { state: 'unavailable' }
}
