/**
 * Local inbox-channel domain (Figma S051/S052, DB-5).
 *
 *   $SAGE_ROOT/inbox/channels.json   (0600)
 *
 * Channels are the approved pair — `feishu` and `wecom` (企业微信; 微信即企业微信 per
 * Q-H2). A channel record carries its wake policy (`{mode:'poll', intervalSec}` — local
 * first polling is the approved Q-H3 semantics; `webhook` stays a reserved enum value
 * the local build never enables) and a `credentialsRef` NAME into the existing
 * instance-credential store. Credential VALUES never enter this file — same rule as
 * every other domain store.
 *
 * Message ingestion itself is not this store's job: `inbox/messages.json` belongs to
 * the poll runner (a later slice). This file owns channel configuration, status and
 * wake policy only. An absent file is an honest empty read; a malformed file is
 * `unavailable`, never an empty list.
 */
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'

import type { InboxChannelSource, InboxChannelStatus, InboxChannelType, InboxChannelWriteRequest, InboxDeliveryMode } from '../../appservice/contracts.js'
import { readEnvelope, writeEnvelope } from '../../persistence/atomic-json-store.js'
import { isRecord } from '../../base/record.js'
import { isIso } from '../../base/time.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { adoptablePath } from '../domain/declaration-fields.js'
import { armRemoteApprover, revokeRemoteApprover } from './remote-approver-registry.js'

export type { InboxChannelSource, InboxChannelStatus, InboxChannelType, InboxDeliveryMode } from '../../appservice/contracts.js'

export const INBOX_CHANNELS_SCHEMA = 'sage.inbox.channels.v1'

export type InboxWakeMode = 'poll' | 'webhook' | 'websocket'

export interface InboxWakePolicy {
  readonly mode: InboxWakeMode
  readonly intervalSec: number
}

export interface InboxChannelRecord {
  readonly channelId: string
  readonly type: InboxChannelType
  /** A13/ADR-0468 D2: `file` (the default) reads the local drop directory; `platform`
   *  waits for an approved Feishu/WeCom adapter. Legacy records without the field parse
   *  as `file`. */
  readonly source: InboxChannelSource
  readonly name: string
  /** ADR-0515 D3: the platform chat/container the provider polls — an identifier, not a
   *  secret, so it travels in the channel read view. Meaningful only for `platform`. */
  readonly chatId: string | null
  /** Optional device-local drop directory (`~/...` or absolute path) for `file` channels. */
  readonly dropDirectory?: string | null
  readonly credentialsRef: string | null
  readonly wakePolicy: InboxWakePolicy
  /** Figma F13: how a NEW inbound message reaches the user — absent on legacy records
   *  parses as 'silent', the pre-policy behavior (no notification at all). */
  readonly deliveryMode: InboxDeliveryMode
  readonly status: InboxChannelStatus
  readonly lastPollAt: string | null
  readonly lastError: string | null
  readonly createdAt: string
  readonly updatedAt: string
}

export type InboxChannelRead =
  | { readonly state: 'read'; readonly channels: readonly InboxChannelRecord[]; readonly capturedAt: string }
  | { readonly state: 'unavailable' }

export type InboxChannelWriteOutcome =
  | { readonly state: 'saved'; readonly entity: 'channel'; readonly id: string; readonly savedAt: string }
  | { readonly state: 'rejected'; readonly code: string; readonly message: string }
  | { readonly state: 'unavailable' }

export function inboxChannelsPath(root: string): string {
  return join(root, DATA_FILES.inboxChannels)
}

const boundedText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max
const SAFE_CHANNEL_ID = /^INB-[A-Za-z0-9]{8}$/u
// credentialsRef is a NAME into the instance-credential store — the same grammar the
// `/.sage/credentials` route enforces (`/^[A-Z][A-Z0-9_]*$/`). A channel's composite
// secret material (e.g. Feishu appId+appSecret) lives inside that one write-only value.
const SAFE_CRED_REF = /^[A-Z][A-Z0-9_]{0,127}$/u
// chatId is a platform chat/container identifier (Feishu `oc_*`, WeCom chatid) — bounded,
// not a secret, and it must never carry whitespace or path-ish characters.
const SAFE_CHAT_ID = /^-?[A-Za-z0-9][A-Za-z0-9:._-]{0,127}$/u
const CHANNEL_TYPES: readonly InboxChannelType[] = ['feishu', 'wecom', 'dingtalk', 'telegram']
const WAKE_MODES: readonly InboxWakeMode[] = ['poll', 'webhook', 'websocket']
const STATUSES: readonly InboxChannelStatus[] = ['active', 'paused', 'error']
const DELIVERY_MODES: readonly InboxDeliveryMode[] = ['realtime', 'digest', 'silent']
const SOURCES: readonly InboxChannelSource[] = ['file', 'platform']
const MAX_CHANNELS = 16
const MIN_INTERVAL_SEC = 30
const MAX_INTERVAL_SEC = 3600

function parseWakePolicy(value: unknown, type: InboxChannelType): InboxWakePolicy | null {
  if (!isRecord(value)) return null
  if (typeof value.mode !== 'string' || !WAKE_MODES.includes(value.mode as InboxWakeMode)) return null
  if (typeof value.intervalSec !== 'number' || !Number.isSafeInteger(value.intervalSec)
    || value.intervalSec < MIN_INTERVAL_SEC || value.intervalSec > MAX_INTERVAL_SEC) return null
  if (value.mode === 'webhook' && type !== 'wecom' && type !== 'dingtalk') return null
  if (value.mode === 'websocket' && type !== 'feishu') return null
  return { mode: value.mode as InboxWakeMode, intervalSec: value.intervalSec }
}

function parseChannel(value: unknown): InboxChannelRecord | null {
  if (!isRecord(value)) return null
  const { channelId, type, source, name, chatId, dropDirectory, credentialsRef, wakePolicy, deliveryMode, status, lastPollAt, lastError, createdAt, updatedAt } = value
  if (typeof channelId !== 'string' || !SAFE_CHANNEL_ID.test(channelId)) return null
  if (typeof type !== 'string' || !CHANNEL_TYPES.includes(type as InboxChannelType)) return null
  // A13 migration: a record written before the source field existed parses as the DEFAULT
  // file source. An explicit unknown value is a broken table, not a silent fallback.
  if (source !== undefined && (typeof source !== 'string' || !SOURCES.includes(source as InboxChannelSource))) return null
  if (!boundedText(name, 80)) return null
  if (!(chatId === undefined || chatId === null || (typeof chatId === 'string' && SAFE_CHAT_ID.test(chatId)))) return null
  if (!(dropDirectory === undefined || dropDirectory === null || adoptablePath(dropDirectory))) return null
  if (!(credentialsRef === null || (typeof credentialsRef === 'string' && SAFE_CRED_REF.test(credentialsRef)))) return null
  const policy = parseWakePolicy(wakePolicy, type as InboxChannelType)
  if (policy === null) return null
  if (!(deliveryMode === undefined || (typeof deliveryMode === 'string' && DELIVERY_MODES.includes(deliveryMode as InboxDeliveryMode)))) return null
  if (typeof status !== 'string' || !STATUSES.includes(status as InboxChannelStatus)) return null
  if (!(lastPollAt === null || isIso(lastPollAt))) return null
  if (!(lastError === null || (typeof lastError === 'string' && lastError.length <= 300))) return null
  if (!isIso(createdAt) || !isIso(updatedAt)) return null
  return {
    channelId, type: type as InboxChannelType,
    source: (source ?? 'file') as InboxChannelSource,
    name,
    chatId: (chatId ?? null) as string | null,
    ...(dropDirectory === undefined ? {} : { dropDirectory: dropDirectory as string | null }),
    credentialsRef: credentialsRef as string | null, wakePolicy: policy,
    deliveryMode: (deliveryMode ?? 'silent') as InboxDeliveryMode,
    status: status as InboxChannelStatus,
    lastPollAt: lastPollAt as string | null, lastError: lastError as string | null,
    createdAt, updatedAt,
  }
}

export function readInboxChannels(root: string): InboxChannelRead {
  const filePath = inboxChannelsPath(root)
  const channels = readEnvelope(filePath, INBOX_CHANNELS_SCHEMA, parseChannel)
  if (channels === 'absent') return { state: 'read', channels: [], capturedAt: new Date().toISOString() }
  if (channels === 'invalid') return { state: 'unavailable' }
  return { state: 'read', channels, capturedAt: new Date().toISOString() }
}

function writeChannels(root: string, channels: readonly InboxChannelRecord[]): boolean {
  const filePath = inboxChannelsPath(root)
  return writeEnvelope(filePath, INBOX_CHANNELS_SCHEMA, channels)
}

const reject = (code: string, message: string): InboxChannelWriteOutcome => ({ state: 'rejected', code, message })

const channelChangeListeners = new Set<(normalizedRoot: string) => void>()

export function subscribeInboxChannelChanges(root: string, listener: () => void): () => void {
  const targetRoot = resolve(root)
  const wrapped = (changedRoot: string): void => {
    if (changedRoot === targetRoot) listener()
  }
  channelChangeListeners.add(wrapped)
  return () => {
    channelChangeListeners.delete(wrapped)
  }
}

function notifyInboxChannelChanges(root: string): void {
  const normalized = resolve(root)
  for (const listener of [...channelChangeListeners]) {
    try {
      listener(normalized)
    } catch {
      // Isolate listener errors from channel store persistence.
    }
  }
}

export function mutateInboxChannels(
  root: string,
  request: InboxChannelWriteRequest & { readonly dropDirectory?: string | null },
): InboxChannelWriteOutcome {
  const current = readInboxChannels(root)
  if (current.state !== 'read') return { state: 'unavailable' }
  const now = new Date().toISOString()
  const byId = new Map(current.channels.map((channel) => [channel.channelId, channel]))

  const persist = (channels: readonly InboxChannelRecord[]): InboxChannelWriteOutcome | null => {
    if (channels.length > MAX_CHANNELS) return reject('inbox-capacity-exceeded', '收件渠道数量超出上限。')
    return writeChannels(root, channels) ? null : { state: 'unavailable' }
  }

  switch (request.kind) {
    case 'channel-create': {
      if (current.channels.length >= MAX_CHANNELS) return reject('inbox-capacity-exceeded', '收件渠道数量超出上限。')
      if (current.channels.some((channel) => channel.type === request.type && channel.name === request.name.trim())) {
        return reject('channel-duplicate', '同类型同名渠道已存在。')
      }
      if (request.wakePolicy?.mode === 'webhook' && request.type !== 'wecom' && request.type !== 'dingtalk') {
        return reject('webhook-unsupported-channel', '仅企业微信与钉钉渠道支持本机回调模式。')
      }
      if (request.wakePolicy?.mode === 'websocket' && request.type !== 'feishu') {
        return reject('websocket-unsupported-channel', '仅飞书渠道支持出站长连接模式。')
      }
      if (request.dropDirectory !== undefined && request.dropDirectory !== null
        && !adoptablePath(request.dropDirectory, { sageRoot: root })) {
        return reject('drop-directory-invalid', '文件投递监听目录无效或命中受保护路径。')
      }
      const channelId = `INB-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`
      const defaultWake: InboxWakePolicy = (request.type === 'wecom' || request.type === 'dingtalk') && request.source === 'platform'
        ? { mode: 'webhook', intervalSec: 300 }
        : { mode: 'poll', intervalSec: 300 }
      const channel: InboxChannelRecord = {
        channelId,
        type: request.type,
        // ADR-0515 D3: `source` is writable now that a real platform adapter exists;
        // absent still means the shipped file-drop default.
        source: request.source ?? 'file',
        name: request.name.trim(),
        chatId: request.chatId ?? null,
        ...(request.dropDirectory === undefined ? {} : { dropDirectory: request.dropDirectory }),
        credentialsRef: request.credentialsRef ?? null,
        wakePolicy: request.wakePolicy ?? defaultWake,
        deliveryMode: request.deliveryMode ?? 'silent',
        status: 'active',
        lastPollAt: null,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      }
      const failure = persist([...current.channels, channel])
      if (failure !== null) return failure
      notifyInboxChannelChanges(root)
      return { state: 'saved', entity: 'channel', id: channelId, savedAt: now }
    }
    case 'channel-update': {
      const target = byId.get(request.channelId)
      if (target === undefined) return reject('channel-not-found', '收件渠道不存在。')
      if (request.wakePolicy?.mode === 'webhook' && target.type !== 'wecom' && target.type !== 'dingtalk') {
        return reject('webhook-unsupported-channel', '仅企业微信与钉钉渠道支持本机回调模式。')
      }
      if (request.wakePolicy?.mode === 'websocket' && target.type !== 'feishu') {
        return reject('websocket-unsupported-channel', '仅飞书渠道支持出站长连接模式。')
      }
      if (request.dropDirectory !== undefined && request.dropDirectory !== null
        && !adoptablePath(request.dropDirectory, { sageRoot: root })) {
        return reject('drop-directory-invalid', '文件投递监听目录无效或命中受保护路径。')
      }
      const wakePolicy: InboxWakePolicy = request.wakePolicy === undefined
        ? target.wakePolicy
        : { mode: request.wakePolicy.mode, intervalSec: request.wakePolicy.intervalSec }
      const updated: InboxChannelRecord = {
        ...target,
        ...(request.name === undefined ? {} : { name: request.name.trim() }),
        ...(request.source === undefined ? {} : { source: request.source }),
        ...(request.chatId === undefined ? {} : { chatId: request.chatId }),
        ...(request.dropDirectory === undefined ? {} : { dropDirectory: request.dropDirectory }),
        ...(request.credentialsRef === undefined ? {} : { credentialsRef: request.credentialsRef }),
        ...(request.status === undefined ? {} : { status: request.status }),
        ...(request.deliveryMode === undefined ? {} : { deliveryMode: request.deliveryMode }),
        wakePolicy,
        updatedAt: now,
      }
      const failure = persist(current.channels.map((channel) => channel.channelId === request.channelId ? updated : channel))
      if (failure !== null) return failure
      notifyInboxChannelChanges(root)
      return { state: 'saved', entity: 'channel', id: request.channelId, savedAt: now }
    }
    case 'channel-remove': {
      if (!byId.has(request.channelId)) return reject('channel-not-found', '收件渠道不存在。')
      const failure = persist(current.channels.filter((channel) => channel.channelId !== request.channelId))
      if (failure !== null) return failure
      notifyInboxChannelChanges(root)
      return { state: 'saved', entity: 'channel', id: request.channelId, savedAt: now }
    }
    case 'channel-poll-record': {
      // The poll runner reports an attempt outcome; the store only records it. A poll
      // without a wired runner never reaches here — the route answers unavailable.
      const target = byId.get(request.channelId)
      if (target === undefined) return reject('channel-not-found', '收件渠道不存在。')
      const updated: InboxChannelRecord = {
        ...target,
        lastPollAt: request.ok ? now : target.lastPollAt,
        lastError: request.ok ? null : (request.error ?? 'poll-failed').slice(0, 300),
        status: request.ok ? 'active' : 'error',
        updatedAt: now,
      }
      const failure = persist(current.channels.map((channel) => channel.channelId === request.channelId ? updated : channel))
      if (failure !== null) return failure
      notifyInboxChannelChanges(root)
      return { state: 'saved', entity: 'channel', id: request.channelId, savedAt: now }
    }
    case 'remote-approver-arm': {
      // S054: arming writes NOTHING to inbox/channels.json — the grant lives only in the
      // process-memory registry for this boot. Only a platform channel can arm a principal.
      const target = byId.get(request.channelId)
      if (target === undefined) return reject('channel-not-found', '收件渠道不存在。')
      if (target.source !== 'platform') return reject('remote-approval-channel-not-platform', '仅平台接入渠道可武装远程审批人。')
      if (request.armed) {
        if (!armRemoteApprover(target.channelId, request.principalId)) {
          return reject('remote-approver-invalid-or-limit', '远程审批主体无效或已达上限。')
        }
      } else {
        revokeRemoteApprover(target.channelId, request.principalId)
      }
      return { state: 'saved', entity: 'channel', id: target.channelId, savedAt: now }
    }
  }
}
