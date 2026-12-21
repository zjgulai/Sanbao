/** A13: the inbox poll assembly extracted from `index.ts` (line-count contract, Wave 146).
 *
 * The shipped provider is chosen per channel by `source`:
 * - `file` (the default) reads `$SAGE_ROOT/inbox/drop/<channelId>/*.json` — the first real
 *   source; the user drops one JSON file per inbound message.
 * - `platform` runs the ADR-0515 adapter: `feishu` polls the chat history API through the
 *   scoped `credentials/resolve` seam; `wecom` stays the named `inbox-provider-not-wired`
 *   (no honest poll API exists for self-built apps).
 *
 * Scheduling, backoff, the message ledger and arrival delivery are the same for both.
 */
import { isRecord } from '../base/record.js'
import type { InboxChannelType, InboxChannelRecord } from './inbox/inbox-channel-store.js'
import { mutateInboxChannels, readInboxChannels, subscribeInboxChannelChanges } from './inbox/inbox-channel-store.js'
import { createInboxArrivalDelivery } from './inbox/inbox-delivery.js'
import { mutateInboxMessages, readInboxMessages, recordInboxMessageReply, type InboxMessageWriteOutcome } from './inbox/inbox-message-store.js'
import {
  createInboxFileDropProvider,
  createInboxFileDropWatcher,
  DEFAULT_SAGE_INBOX_DROP_DIR,
  type InboxFileDropWatcher,
} from './inbox/inbox-provider-file.js'
import { createInboxPlatformProvider, sendPlatformMessageReply, type InboxPlatformFetch } from './inbox/inbox-provider-platform.js'
import { createFeishuWsManager, type FeishuWsClientLike } from './inbox/inbox-provider-feishu-ws.js'
import { createWecomWebhookReceiver, type WecomChannelBinding } from './inbox/inbox-provider-wecom-webhook.js'
import { handleInboxRemoteCommand, withInboxRemoteCommandHandlers, type InboxRemoteCommandHandlers } from './inbox/inbox-remote-commands.js'
import { createRemoteApprovalPorts, type RemoteApprovalAnswerInput, type RemoteApprovalCard } from './inbox/remote-approval-ports.js'
import type { CredentialResolveOutcome } from './authority/instance-credential.js'
import type { ApprovalsStore } from './session/approvals.js'
import type { InboxMessageWriteRequest } from '../appservice/contracts.js'
import {
  createInboxPoller,
  type InboxCredentialPresence,
  type InboxInboundMessage,
  type InboxPollProvider,
} from './inbox/inbox-poller.js'

export interface InboxWiringDeps {
  readonly root: string
  readonly credentialPresence: (name: string) => Promise<InboxCredentialPresence>
  /** ADR-0515: resolves a platform credential VALUE for the provider call frame only —
   *  the poller and channel records never see it. */
  readonly resolveCredential?: (name: string) => Promise<CredentialResolveOutcome>
  readonly wecomWebhookPort?: number
  readonly deliver: (input: {
    readonly category: 'needsAction'
    readonly kind: 'task'
    readonly title: string
    readonly body: string
  }) => void
  readonly messageDeps: {
    readonly knownChannel: (channelId: string) => InboxChannelType | null
    readonly knownMatter: (matterRef: string) => boolean
  }
  /** Test seam: the poller's clock. Production passes nothing and uses Date.now. */
  readonly now?: () => number
  /** Test seam: overrides `os.homedir()` when expanding `~/Documents/Sage-Inbox` for active `file` channels. */
  readonly homeDir?: string
  readonly fileDropDebounceMs?: number
  readonly fileDropStabilityMs?: number
  /** Test seam: injectable HTTP/WebSocket factories for Feishu WSClient + reply. */
  readonly fetchImpl?: InboxPlatformFetch
  readonly createWebSocket?: (url: string) => FeishuWsClientLike
  readonly remoteCommandHandlers?: InboxRemoteCommandHandlers
  /** S054: arms remote IM approval for this boot. Absent means `/matters`, `/approve` and `/reject`
   *  answer "未被授权" — a channel that was never wired cannot approve anything, and nothing is
   *  persisted, so a restart re-arms nothing. */
  readonly remoteApproval?: {
    readonly readPending: () => Promise<readonly RemoteApprovalCard[]> | readonly RemoteApprovalCard[]
    readonly answer: (input: RemoteApprovalAnswerInput) => Promise<{ readonly ok: boolean; readonly code?: string }>
    readonly nowMs?: () => number
  }
}

function parseWebhookChannelCredential(raw: string): { readonly verifyKey: string; readonly hmacSecret?: string } | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const verifyRaw = typeof parsed.verifyKey === 'string' ? parsed.verifyKey.trim()
    : typeof parsed.secret === 'string' ? parsed.secret.trim() : ''
  if (verifyRaw === '' || verifyRaw.length > 512) return null
  const hmacRaw = typeof parsed.hmacSecret === 'string' ? parsed.hmacSecret.trim() : ''
  return hmacRaw !== '' && hmacRaw.length <= 512
    ? { verifyKey: verifyRaw, hmacSecret: hmacRaw }
    : { verifyKey: verifyRaw }
}

export function createInboxWiring(deps: InboxWiringDeps) {
  const fileProvider = createInboxFileDropProvider({ root: deps.root })
  const resolveCredential = deps.resolveCredential ?? (async (): Promise<CredentialResolveOutcome> => ({ state: 'refused', code: 'credentials-unavailable' }))
  const platformProvider = createInboxPlatformProvider({
    resolveCredential,
    ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
    ...(deps.now === undefined ? {} : { now: deps.now }),
  })
  const provider: InboxPollProvider = async (input) =>
    input.channel.source === 'file' ? fileProvider(input) : platformProvider(input)
  const recordPoll = (channelId: string, ok: boolean, error?: string): void => {
    mutateInboxChannels(deps.root, { kind: 'channel-poll-record', channelId, ok, ...(error === undefined ? {} : { error }) })
  }
  const recordMessage = (channel: InboxChannelRecord, message: InboxInboundMessage): boolean => {
    const outcome = mutateInboxMessages(deps.root, {
      kind: 'message-record',
      channelId: channel.channelId,
      channelType: channel.type,
      externalId: message.externalId,
      senderName: message.senderName,
      text: message.text,
      ...(message.receivedAt === undefined ? {} : { receivedAt: message.receivedAt }),
    }, deps.messageDeps)
    const isNew = outcome.state === 'saved' && outcome.deduplicated !== true
    if (isNew && channel.source === 'platform' && channel.status === 'active') {
      void handleInboxRemoteCommand({
        channel,
        message,
        handlers: commandHandlers(),
      }).then(async (cmdOutcome) => {
        if (!cmdOutcome.handled || cmdOutcome.replyText === undefined) return
        const sent = await sendPlatformMessageReply(
          {
            resolveCredential,
            ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
            ...(deps.now === undefined ? {} : { now: deps.now }),
          },
          { channel, externalId: message.externalId, senderName: message.senderName, text: cmdOutcome.replyText },
        ).catch(() => null)
        if (sent?.ok === true && outcome.state === 'saved') {
          recordInboxMessageReply(deps.root, outcome.id, cmdOutcome.replyText)
        }
      }).catch(() => undefined)
    }
    return isNew
  }
  const deliverArrival = createInboxArrivalDelivery({ deliver: deps.deliver })
  // Built once per boot: the code store is memory-bound, single-use and expiring.
  const remoteApprovals = deps.remoteApproval === undefined
    ? null
    : createRemoteApprovalPorts({
      readPending: deps.remoteApproval.readPending,
      answer: deps.remoteApproval.answer,
      ...(deps.remoteApproval.nowMs === undefined ? {} : { nowMs: deps.remoteApproval.nowMs }),
    })
  // Resolved per message, not once here: `main-domain-wiring` registers the `/status` and `/stop`
  // handlers after this wiring is constructed, and a snapshot taken now would silently drop them.
  const commandHandlers = (): InboxRemoteCommandHandlers => withInboxRemoteCommandHandlers({
    ...(deps.remoteCommandHandlers ?? {}),
    ...(remoteApprovals === null ? {} : { approvals: remoteApprovals.ports }),
  })
  const poller = createInboxPoller({
    channels: () => readInboxChannels(deps.root),
    credentialPresence: deps.credentialPresence,
    provider,
    recordPoll,
    recordMessage,
    deliverArrival,
    ...(deps.now === undefined ? {} : { now: deps.now }),
  })
  let wiringRunning = false
  let unsubscribeChannels: (() => void) | null = null
  const fileWatchers = new Map<string, { readonly directorySpec: string; readonly watcher: InboxFileDropWatcher }>()
  const stopAllFileWatchers = (): void => {
    for (const entry of fileWatchers.values()) entry.watcher.close()
    fileWatchers.clear()
  }
  const resolveFileWatchDirSpec = (channel: InboxChannelRecord): string | null => {
    if (typeof channel.dropDirectory === 'string' && channel.dropDirectory.trim() !== '') {
      return channel.dropDirectory.trim()
    }
    // In production (or when tests inject an isolated homeDir), active file channels arm `~/Documents/Sage-Inbox`.
    // Legacy unit tests without homeDir or explicit dropDirectory never touch the developer's real `~/Documents`.
    if (deps.homeDir !== undefined || process.env.VITEST === undefined) {
      return DEFAULT_SAGE_INBOX_DROP_DIR
    }
    return null
  }
  const syncFileWatchers = (): void => {
    if (!wiringRunning) {
      stopAllFileWatchers()
      return
    }
    const snap = readInboxChannels(deps.root)
    if (snap.state !== 'read') {
      stopAllFileWatchers()
      return
    }
    const desired = new Map<string, { readonly channel: InboxChannelRecord; readonly directorySpec: string }>()
    for (const ch of snap.channels) {
      if (ch.source !== 'file' || ch.status === 'paused') continue
      const spec = resolveFileWatchDirSpec(ch)
      if (spec !== null) desired.set(ch.channelId, { channel: ch, directorySpec: spec })
    }
    for (const [channelId, active] of [...fileWatchers.entries()]) {
      const target = desired.get(channelId)
      if (target === undefined || target.directorySpec !== active.directorySpec || !active.watcher.armed()) {
        active.watcher.close()
        fileWatchers.delete(channelId)
      }
    }
    for (const [channelId, target] of desired.entries()) {
      if (fileWatchers.has(channelId)) continue
      const watcher = createInboxFileDropWatcher({
        directory: target.directorySpec,
        ...(deps.homeDir === undefined ? {} : { homeDir: deps.homeDir }),
        root: deps.root,
        channelId,
        enabled: true,
        createOnEnable: true,
        ...(deps.fileDropDebounceMs === undefined ? {} : { debounceMs: deps.fileDropDebounceMs }),
        ...(deps.fileDropStabilityMs === undefined ? {} : { stabilityMs: deps.fileDropStabilityMs }),
        onArrival: (arrived) => {
          const cur = readInboxChannels(deps.root)
          const liveCh = cur.state === 'read' ? cur.channels.find((c) => c.channelId === channelId) : target.channel
          if (liveCh !== undefined && liveCh.status !== 'paused') {
            deliverArrival(liveCh, arrived)
          }
        },
        onError: (code) => {
          recordPoll(channelId, false, code)
        },
      })
      if (watcher.start()) {
        fileWatchers.set(channelId, { directorySpec: target.directorySpec, watcher })
      }
    }
  }
  const receiver = createWecomWebhookReceiver({
    ...(deps.wecomWebhookPort === undefined ? {} : { port: deps.wecomWebhookPort }),
    ...(deps.now === undefined ? {} : { now: deps.now }),
    resolveChannel: async (channelId): Promise<WecomChannelBinding | null> => {
      if (deps.resolveCredential === undefined) return null
      const channels = readInboxChannels(deps.root)
      if (channels.state !== 'read') return null
      const entry = channels.channels.find((item) => item.channelId === channelId)
      if (
        entry === undefined
        || entry.status === 'paused'
        || (entry.type !== 'wecom' && entry.type !== 'dingtalk')
        || entry.source !== 'platform'
        || entry.wakePolicy.mode !== 'webhook'
        || entry.credentialsRef === null
      ) {
        return null
      }
      const outcome = await resolveCredential(entry.credentialsRef)
      if (outcome.state !== 'resolved') return null
      const parsed = parseWebhookChannelCredential(outcome.value)
      if (parsed === null) return null
      return {
        channelId: entry.channelId,
        verifyKey: parsed.verifyKey,
        ...(parsed.hmacSecret === undefined ? {} : { hmacSecret: parsed.hmacSecret }),
      }
    },
    onMessage: (channelId, message) => {
      const channels = readInboxChannels(deps.root)
      if (channels.state !== 'read') return
      const entry = channels.channels.find((item) => item.channelId === channelId)
      if (entry === undefined) return
      const recorded = recordMessage(entry, message)
      if (recorded) deliverArrival(entry, [message])
      recordPoll(channelId, true)
    },
  })
  const feishuWs = createFeishuWsManager({
    channels: () => readInboxChannels(deps.root),
    resolveCredential,
    recordPoll,
    recordMessage,
    deliverArrival,
    ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
    ...(deps.createWebSocket === undefined ? {} : { createWebSocket: deps.createWebSocket }),
  })
  const replyMessage = async (
    request: Extract<InboxMessageWriteRequest, { kind: 'message-reply' }>,
  ): Promise<InboxMessageWriteOutcome> => {
    if (request.confirmed !== true) {
      return { state: 'rejected', code: 'reply-confirmation-required', message: '外发回复须人工确认后发送。' }
    }
    const messages = readInboxMessages(deps.root)
    if (messages.state !== 'read') return { state: 'unavailable' }
    const message = messages.messages.find((item) => item.messageId === request.messageId)
    if (message === undefined) return { state: 'rejected', code: 'message-not-found', message: '收件消息不存在。' }
    const channels = readInboxChannels(deps.root)
    if (channels.state !== 'read') return { state: 'unavailable' }
    const channel = channels.channels.find((item) => item.channelId === message.channelId)
    if (channel === undefined) return { state: 'rejected', code: 'channel-not-found', message: '来源渠道不存在。' }
    const sent = await sendPlatformMessageReply(
      {
        resolveCredential,
        ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
        ...(deps.now === undefined ? {} : { now: deps.now }),
      },
      { channel, externalId: message.externalId, senderName: message.senderName, text: request.text },
    )
    if (!sent.ok) return { state: 'rejected', code: sent.code, message: sent.message }
    return recordInboxMessageReply(deps.root, request.messageId, request.text)
  }
  return {
    ...poller,
    start: () => {
      wiringRunning = true
      if (unsubscribeChannels === null) {
        unsubscribeChannels = subscribeInboxChannelChanges(deps.root, () => {
          syncFileWatchers()
          void feishuWs.sync()
        })
      }
      poller.start()
      feishuWs.start()
      syncFileWatchers()
    },
    tick: async () => {
      syncFileWatchers()
      await poller.tick()
    },
    syncFileWatchers,
    activeFileWatchChannelIds: (): readonly string[] =>
      [...fileWatchers.entries()].filter(([, e]) => e.watcher.armed()).map(([id]) => id),
    startWebhook: () => receiver.start(),
    stopWebhook: () => receiver.stop(),
    webhookPort: () => receiver.port(),
    syncFeishuWs: () => feishuWs.sync(),
    activeFeishuWsChannels: () => feishuWs.activeChannelIds(),
    replyMessage,
    /** Logout, scope loss and matter closure must invalidate the codes already sent out. */
    revokeRemoteApprovalMatter: (matterId: string): void => remoteApprovals?.revokeMatter(matterId),
    clearRemoteApprovals: (): void => remoteApprovals?.clear(),
    stop: () => {
      wiringRunning = false
      unsubscribeChannels?.()
      unsubscribeChannels = null
      stopAllFileWatchers()
      poller.stop()
      feishuWs.stop()
      void receiver.stop()
    },
    stopAsync: async (): Promise<void> => {
      wiringRunning = false
      unsubscribeChannels?.()
      unsubscribeChannels = null
      stopAllFileWatchers()
      poller.stop()
      feishuWs.stop()
      await receiver.stop()
    },
  }
}

/** S054: the production remote-approval adapter. Reads pending waits for the ACTIVE matter and
 *  answers through the same approvals store the desktop dock uses (so `via: 'remote-im'` is
 *  recorded by the single writer). Kept here instead of `main/index.ts` for its line budget. */
export function createRemoteApprovalWiring(input: {
  readonly selectedMatterRef: () => string | undefined
  readonly approvals: Pick<ApprovalsStore, 'read' | 'answer'>
}): {
  readonly readPending: () => Promise<readonly RemoteApprovalCard[]>
  readonly answer: (request: RemoteApprovalAnswerInput) => Promise<{ readonly ok: boolean; readonly code?: string }>
} {
  return {
    readPending: async (): Promise<readonly RemoteApprovalCard[]> => {
      const matterRef = input.selectedMatterRef()
      if (matterRef === undefined) return []
      const status = await input.approvals.read({ matterRef })
      if (status.state !== 'read') return []
      return status.pending.map((card) => ({ requestId: card.requestId, matterRef, toolName: card.toolName, reason: card.reason }))
    },
    answer: async (request: RemoteApprovalAnswerInput): Promise<{ readonly ok: boolean; readonly code?: string }> => {
      const outcome = await input.approvals.answer({
        matterRef: request.matterRef, requestId: request.requestId, outcome: request.outcome, via: 'remote-im',
      })
      return outcome.state === 'recorded' ? { ok: true } : { ok: false, ...(outcome.code === undefined ? {} : { code: outcome.code }) }
    },
  }
}
