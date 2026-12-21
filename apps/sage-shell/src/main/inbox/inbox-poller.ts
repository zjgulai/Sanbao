/**
 * S047–S053 wake runner: the local-first poll loop approved by Q-H3.
 *
 * The rules this file exists to keep:
 *  1. One supervisory interval lives here, inside Electron main — the same carrier shape as
 *     `automation-scheduler.ts`. No renderer creates a poll; the surface only reads channel
 *     state and sends the named writes.
 *  2. Each channel polls at its own `wakePolicy.intervalSec`; consecutive failures stretch
 *     the delay exponentially (`intervalSec * 2^failures`, capped at one hour) and a success
 *     resets the streak. Backoff state is in-memory only — a restart re-baselines every
 *     channel to its configured interval, which is honest: no persisted failure count
 *     pretends to survive a reboot it never measured.
 *  3. The poller sees credential NAMES only. For `platform` channels it asks
 *     `credentialPresence` for a configured/missing/unavailable answer over the
 *     `credentialsRef`; it never sees a secret value, and the provider port receives
 *     the ref. The ADR-0515 platform provider alone resolves the value through the
 *     scoped `credentials/resolve` seam inside its own call frame. `file` channels
 *     carry no secret and skip that gate.
 *  4. Every attempt is recorded through `recordPoll` (`channel-poll-record`): a success
 *     clears `lastError` and re-activates the channel; a failure writes the named code into
 *     `lastError` and flips status to `error`. `error` channels keep polling so a recovered
 *     credential or provider heals them; `paused` channels are skipped.
 *  5. A successful fetch with zero new messages is silent — the only write is the poll
 *     record. Message dedupe on (channelId, externalId) lives in the message store, so an
 *     overlapping refetch cannot double-count.
 *  6. A13 + ADR-0515: the shipped provider is chosen by the channel's `source`. `file`
 *     reads the local drop directory and needs no credential; `platform` runs the
 *     scoped platform adapter (Feishu polls; WeCom stays the named
 *     `inbox-provider-not-wired`). The runner, scheduling, backoff and persistence
 *     are real for both.
 */
import type { InboxChannelRead, InboxChannelRecord } from './inbox-channel-store.js'

/** One raw inbound item as a provider reports it — the shape `message-record` persists. */
export interface InboxInboundMessage {
  readonly externalId: string
  readonly senderName: string
  readonly text: string
  readonly receivedAt?: string
}

/** What one provider call answers. `fetched` carries the raw inbound items; `unavailable`
 *  carries the named cause (missing adapter, refused credentials upstream, HTTP failure). */
export type InboxPollFetch =
  | { readonly state: 'fetched'; readonly messages: readonly InboxInboundMessage[] }
  | { readonly state: 'unavailable'; readonly code: string }

export type InboxPollProvider = (input: {
  readonly channel: InboxChannelRecord
  /** The credential NAME — never the secret value. Null for sources that need none
   *  (A13: the file-drop source never reads a secret). */
  readonly credentialsRef: string | null
}) => Promise<InboxPollFetch>

export type InboxCredentialPresence = 'configured' | 'missing' | 'unavailable'

export interface InboxPollerDeps {
  /** Fresh channel read on every pass — adds, removals and wake-policy edits apply without restart. */
  readonly channels: () => InboxChannelRead
  /** Presence probe over the credentials bridge; 'unavailable' means the check itself failed. */
  readonly credentialPresence: (name: string) => Promise<InboxCredentialPresence>
  readonly provider: InboxPollProvider
  /** Reports one attempt outcome onto the channel record (`channel-poll-record`). */
  readonly recordPoll: (channelId: string, ok: boolean, error?: string) => void
  /** Persists one inbound item (`message-record`); dedupe lives in the message store.
   *  Returns true only when the item was newly recorded — a deduplicated refetch is not
   *  a new arrival and must never notify twice. */
  readonly recordMessage: (channel: InboxChannelRecord, message: InboxInboundMessage) => boolean
  /** Figma F13: one call per channel per successful poll carrying ONLY the newly recorded
   *  messages. The dep owns the deliveryMode switch (realtime/digest/silent); the poller
   *  stays policy-agnostic — it reports arrivals, it does not decide delivery. */
  readonly deliverArrival?: (channel: InboxChannelRecord, arrived: readonly InboxInboundMessage[]) => void
  readonly now?: () => number
  /** Supervisory cadence; tests inject a fake clock and call `tick` directly. */
  readonly intervalMs?: number
  /** Optional event-driven file-drop watchers started and stopped in lockstep with the poller. */
  readonly liveWatchers?: ReadonlyArray<{ readonly start: () => unknown; readonly stop: () => void }>
}

export interface InboxPoller {
  readonly state: () => 'running' | 'stopped'
  readonly start: () => void
  readonly stop: () => void
  /** One supervisory pass: polls every channel whose backoff-adjusted delay has elapsed.
   *  Awaited by tests; the production interval fires it and forgets. */
  readonly tick: () => Promise<void>
  /** Polls one channel immediately, bypassing the due check — the manual-trigger seam a
   *  future `poll-now` action rides. Still honours paused/in-flight guards. */
  readonly pollNow: (channelId: string) => Promise<void>
}

const DEFAULT_INTERVAL_MS = 30_000
const MAX_BACKOFF_MULTIPLIER = 16
const MAX_DELAY_SEC = 3600

function effectiveDelaySec(intervalSec: number, consecutiveFailures: number): number {
  const multiplier = Math.min(2 ** Math.min(consecutiveFailures, 4), MAX_BACKOFF_MULTIPLIER)
  return Math.min(intervalSec * multiplier, MAX_DELAY_SEC)
}

export function createInboxPoller(deps: InboxPollerDeps): InboxPoller {
  const intervalMs = deps.intervalMs ?? DEFAULT_INTERVAL_MS
  const now = deps.now ?? (() => Date.now())
  let running = false
  let timer: ReturnType<typeof setInterval> | undefined
  /** channelId → ms epoch of the last attempt (success or failure). */
  const lastAttempt = new Map<string, number>()
  const failures = new Map<string, number>()
  const inFlight = new Set<string>()

  const eligible = (channel: InboxChannelRecord): boolean =>
    channel.wakePolicy.mode === 'poll' && channel.status !== 'paused'

  const pollChannel = async (channel: InboxChannelRecord): Promise<void> => {
    if (inFlight.has(channel.channelId)) return
    inFlight.add(channel.channelId)
    const fail = (code: string): void => {
      failures.set(channel.channelId, (failures.get(channel.channelId) ?? 0) + 1)
      deps.recordPoll(channel.channelId, false, code)
    }
    try {
      // A13: the credential gate belongs to the platform transports. The file-drop source
      // reads a local directory under the data root, so demanding a secret would fail every
      // drop channel before its provider is ever called.
      if (channel.source === 'platform') {
        if (channel.credentialsRef === null) {
          fail('credentials-missing')
          return
        }
        const presence = await deps.credentialPresence(channel.credentialsRef)
        if (presence === 'missing') {
          fail('credentials-missing')
          return
        }
        if (presence === 'unavailable') {
          fail('credential-check-unavailable')
          return
        }
      }
      const fetched = await deps.provider({ channel, credentialsRef: channel.credentialsRef })
      if (fetched.state === 'unavailable') {
        fail(fetched.code.slice(0, 300) || 'poll-failed')
        return
      }
      const arrived: InboxInboundMessage[] = []
      for (const message of fetched.messages) {
        if (deps.recordMessage(channel, message)) arrived.push(message)
      }
      if (arrived.length > 0) deps.deliverArrival?.(channel, arrived)
      failures.delete(channel.channelId)
      deps.recordPoll(channel.channelId, true)
    } catch {
      // A throwing dep is still one failed attempt — the named generic keeps the channel
      // record honest without leaking internals into lastError.
      fail('poll-failed')
    } finally {
      inFlight.delete(channel.channelId)
    }
  }

  const tick = async (): Promise<void> => {
    if (!running) return
    const read = deps.channels()
    if (read.state !== 'read') return
    const at = now()
    const passes: Promise<void>[] = []
    for (const channel of read.channels) {
      if (!eligible(channel)) continue
      const previous = lastAttempt.get(channel.channelId)
      // First sight of a channel arms the clock instead of polling immediately — a boot or
      // a fresh channel waits one configured interval before its first fetch, so app start
      // never stampedes every provider at once.
      if (previous === undefined) {
        lastAttempt.set(channel.channelId, at)
        continue
      }
      const delayMs = effectiveDelaySec(channel.wakePolicy.intervalSec, failures.get(channel.channelId) ?? 0) * 1000
      if (at - previous < delayMs) continue
      lastAttempt.set(channel.channelId, at)
      passes.push(pollChannel(channel))
    }
    // Forget channels that disappeared so a re-created id starts clean.
    const live = new Set(read.channels.map((channel) => channel.channelId))
    for (const key of [...lastAttempt.keys()]) if (!live.has(key)) lastAttempt.delete(key)
    for (const key of [...failures.keys()]) if (!live.has(key)) failures.delete(key)
    await Promise.all(passes)
  }

  return {
    state: () => (running ? 'running' : 'stopped'),
    start() {
      if (running) return
      running = true
      timer = setInterval(() => { void tick() }, intervalMs)
      timer.unref?.()
      if (deps.liveWatchers !== undefined) {
        for (const watcher of deps.liveWatchers) watcher.start()
      }
    },
    stop() {
      running = false
      if (timer !== undefined) clearInterval(timer)
      timer = undefined
      if (deps.liveWatchers !== undefined) {
        for (const watcher of deps.liveWatchers) watcher.stop()
      }
    },
    tick,
    async pollNow(channelId) {
      const read = deps.channels()
      if (read.state !== 'read') return
      const channel = read.channels.find((candidate) => candidate.channelId === channelId)
      if (channel === undefined || !eligible(channel)) return
      await pollChannel(channel)
      lastAttempt.set(channelId, now())
    },
  }
}
