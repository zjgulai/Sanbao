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
import { mutateInboxChannels, readInboxChannels } from './inbox/inbox-channel-store.js'
import { createInboxArrivalDelivery } from './inbox/inbox-delivery.js'
import { mutateInboxMessages } from './inbox/inbox-message-store.js'
import { createInboxFileDropProvider } from './inbox/inbox-provider-file.js'
import { createInboxPlatformProvider } from './inbox/inbox-provider-platform.js'
import { createWecomWebhookReceiver, type WecomChannelBinding } from './inbox/inbox-provider-wecom-webhook.js'
import type { CredentialResolveOutcome } from './authority/instance-credential.js'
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
}

function parseWecomCredential(raw: string): { readonly verifyKey: string; readonly hmacSecret?: string } | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  const verifyKey = typeof parsed.verifyKey === 'string' ? parsed.verifyKey.trim() : ''
  if (verifyKey === '' || verifyKey.length > 512) return null
  const hmacRaw = typeof parsed.hmacSecret === 'string' ? parsed.hmacSecret.trim() : ''
  return hmacRaw !== '' && hmacRaw.length <= 512
    ? { verifyKey, hmacSecret: hmacRaw }
    : { verifyKey }
}

export function createInboxWiring(deps: InboxWiringDeps) {
  const fileProvider = createInboxFileDropProvider({ root: deps.root })
  const resolveCredential = deps.resolveCredential ?? (async (): Promise<CredentialResolveOutcome> => ({ state: 'refused', code: 'credentials-unavailable' }))
  const platformProvider = createInboxPlatformProvider({ resolveCredential })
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
    return outcome.state === 'saved' && outcome.deduplicated !== true
  }
  const deliverArrival = createInboxArrivalDelivery({ deliver: deps.deliver })
  const poller = createInboxPoller({
    channels: () => readInboxChannels(deps.root),
    credentialPresence: deps.credentialPresence,
    provider,
    recordPoll,
    recordMessage,
    deliverArrival,
    ...(deps.now === undefined ? {} : { now: deps.now }),
  })
  const receiver = createWecomWebhookReceiver({
    ...(deps.wecomWebhookPort === undefined ? {} : { port: deps.wecomWebhookPort }),
    resolveChannel: async (channelId): Promise<WecomChannelBinding | null> => {
      if (deps.resolveCredential === undefined) return null
      const channels = readInboxChannels(deps.root)
      if (channels.state !== 'read') return null
      const entry = channels.channels.find((item) => item.channelId === channelId)
      if (
        entry === undefined
        || entry.status === 'paused'
        || entry.type !== 'wecom'
        || entry.source !== 'platform'
        || entry.wakePolicy.mode !== 'webhook'
        || entry.credentialsRef === null
      ) {
        return null
      }
      const outcome = await resolveCredential(entry.credentialsRef)
      if (outcome.state !== 'resolved') return null
      const parsed = parseWecomCredential(outcome.value)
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
  return {
    ...poller,
    startWebhook: () => receiver.start(),
    stopWebhook: () => receiver.stop(),
    webhookPort: () => receiver.port(),
    stop: () => {
      poller.stop()
      void receiver.stop()
    },
  }
}
