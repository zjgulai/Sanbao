/** Renderer-side contract for the inbox-channel route (`/.sage/inbox/channels`,
 *  Figma S051/S052, DB-5). The wire shapes mirror `src/main/inbox/inbox-channel-store.ts`
 *  records; main owns persistence, this module owns only the read/write side the
 *  收件 page consumes. credentialsRef is a credential NAME — values never cross. */

import type { InboxChannelSource, InboxChannelStatus, InboxChannelType, InboxDeliveryMode } from '../../../../appservice/contracts.js'

export type { InboxChannelSource, InboxChannelStatus, InboxChannelType, InboxDeliveryMode } from '../../../../appservice/contracts.js'

export interface InboxChannelEntry {
  readonly channelId: string
  readonly type: InboxChannelType
  readonly source: InboxChannelSource
  readonly name: string
  /** ADR-0515: the platform chat/container the provider polls — identifier, not secret. */
  readonly chatId: string | null
  readonly credentialsRef: string | null
  readonly wakePolicy: { readonly mode: 'poll' | 'webhook' | 'websocket', readonly intervalSec: number }
  readonly deliveryMode: InboxDeliveryMode
  readonly status: InboxChannelStatus
  readonly lastPollAt: string | null
  readonly lastError: string | null
  /** A13: the absolute drop directory for `file` channels (main derives it); null otherwise. */
  readonly dropDirectory: string | null
  /** E2E-07: the loopback HTTP callback URL for `wecom` webhook channels (main derives it); null otherwise. */
  readonly webhookEndpoint?: string | null
  /** S054: true when at least one principal is armed for remote approval on this channel this boot. */
  readonly remoteApprovalArmed?: boolean
  readonly createdAt: string
  readonly updatedAt: string
}

export type InboxChannelsReadResult =
  | { readonly state: 'read', readonly channels: readonly InboxChannelEntry[], readonly capturedAt?: string }
  | { readonly state: 'unavailable', readonly code?: string }

export const INBOX_CHANNEL_TYPE_LABELS: Readonly<Record<InboxChannelType, string>> = {
  feishu: '飞书',
  wecom: '企业微信',
  dingtalk: '钉钉',
  telegram: 'Telegram',
}

export const INBOX_CHANNEL_STATUS_LABELS: Readonly<Record<InboxChannelStatus, string>> = {
  active: '运行中',
  paused: '已暂停',
  error: '异常',
}

export const INBOX_CHANNEL_SOURCE_LABELS: Readonly<Record<InboxChannelSource, string>> = {
  file: '文件投放',
  platform: '平台接入',
}

/** Figma F13 (帧 51/52): per-source delivery policy — how a NEW inbound message reaches
 *  the user. `wakePolicy` stays the polling mechanics; these labels describe arrival
 *  delivery, not fetch cadence. */
export const INBOX_DELIVERY_MODE_LABELS: Readonly<Record<InboxDeliveryMode, string>> = {
  realtime: '实时通知',
  digest: '摘要通知',
  silent: '静默',
}

export async function fetchInboxChannels(): Promise<InboxChannelsReadResult> {
  try {
    const response = await fetch('/.sage/inbox/channels')
    const body = await response.json() as { state?: string, code?: string, channels?: unknown } & Record<string, unknown>
    return body.state === 'read' && Array.isArray(body.channels)
      ? { state: 'read', channels: body.channels as readonly InboxChannelEntry[], ...(typeof body.capturedAt === 'string' ? { capturedAt: body.capturedAt } : {}) }
      : { state: 'unavailable', ...(typeof body.code === 'string' ? { code: body.code } : {}) }
  } catch {
    return { state: 'unavailable' }
  }
}

export async function postInboxChannel(body: Record<string, unknown>): Promise<{ readonly state: string, readonly id?: string, readonly code?: string, readonly message?: string }> {
  const response = await fetch('/.sage/inbox/channels', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return await response.json() as { state: string, id?: string, code?: string, message?: string }
}
