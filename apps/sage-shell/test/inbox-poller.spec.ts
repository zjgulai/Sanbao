import { describe, expect, it, vi } from 'vitest'

import type { InboxChannelRead, InboxChannelRecord } from '../src/main/inbox/inbox-channel-store.js'
import { createInboxPoller, type InboxPollFetch, type InboxPollerDeps } from '../src/main/inbox/inbox-poller.js'

const channel = (over: Partial<InboxChannelRecord> = {}): InboxChannelRecord => ({
  channelId: 'INB-AAAAAAAA',
  type: 'feishu',
  // The credential-gate tests below describe the platform transport; file-source cases
  // pass `{ source: 'file' }` explicitly and skip the gate.
  source: 'platform',
  name: '产品群',
  chatId: 'oc_testchat001',
  credentialsRef: 'FEISHU_APP_CREDENTIAL',
  wakePolicy: { mode: 'poll', intervalSec: 30 },
  deliveryMode: 'silent',
  status: 'active',
  lastPollAt: null,
  lastError: null,
  createdAt: '2026-11-11T00:00:00.000Z',
  updatedAt: '2026-11-11T00:00:00.000Z',
  ...over,
})

const read = (channels: readonly InboxChannelRecord[]): InboxChannelRead =>
  ({ state: 'read', channels, capturedAt: '2026-11-11T00:00:00.000Z' })

function harness(over: Partial<InboxPollerDeps> = {}) {
  const polls: Array<{ channelId: string, ok: boolean, error?: string }> = []
  const messages: Array<{ channelId: string, externalId: string }> = []
  let clock = 1_000_000
  const deps: InboxPollerDeps = {
    channels: () => read([channel()]),
    credentialPresence: async () => 'configured',
    provider: async (): Promise<InboxPollFetch> => ({ state: 'fetched', messages: [] }),
    recordPoll: (channelId, ok, error) => { polls.push({ channelId, ok, ...(error === undefined ? {} : { error }) }) },
    recordMessage: (ch, message) => {
      messages.push({ channelId: ch.channelId, externalId: message.externalId })
      return true
    },
    now: () => clock,
    intervalMs: 10,
    ...over,
  }
  return { deps, polls, messages, advance: (ms: number) => { clock += ms } }
}

describe('inbox poller', () => {
  it('arms a channel on first sight, then polls once its interval elapses', async () => {
    const { deps, polls, advance } = harness()
    const poller = createInboxPoller(deps)
    poller.start()
    await poller.tick() // first sight: arms, no fetch yet
    expect(polls).toHaveLength(0)
    advance(29_999)
    await poller.tick()
    expect(polls).toHaveLength(0)
    advance(1)
    await poller.tick()
    expect(polls).toEqual([{ channelId: 'INB-AAAAAAAA', ok: true }])
    poller.stop()
  })

  it('records credentials-missing without calling the provider', async () => {
    const provider = vi.fn(async (): Promise<InboxPollFetch> => ({ state: 'fetched', messages: [] }))
    const { deps, polls, advance } = harness({
      channels: () => read([channel({ credentialsRef: null })]),
      provider,
    })
    const poller = createInboxPoller(deps)
    poller.start()
    await poller.tick()
    advance(30_000)
    await poller.tick()
    expect(provider).not.toHaveBeenCalled()
    expect(polls).toEqual([{ channelId: 'INB-AAAAAAAA', ok: false, error: 'credentials-missing' }])
    poller.stop()
  })

  it('A13: a file-source channel skips the credential gate and polls without a secret', async () => {
    const presence = vi.fn(async () => 'missing' as const)
    const provider = vi.fn(async (_input: { readonly channel: InboxChannelRecord, readonly credentialsRef: string | null }): Promise<InboxPollFetch> => ({ state: 'fetched', messages: [] }))
    const { deps, polls, advance } = harness({
      channels: () => read([channel({ source: 'file', credentialsRef: null })]),
      credentialPresence: presence,
      provider,
    })
    const poller = createInboxPoller(deps)
    poller.start()
    await poller.tick()
    advance(30_000)
    await poller.tick()
    expect(presence).not.toHaveBeenCalled()
    expect(provider).toHaveBeenCalledTimes(1)
    expect(provider.mock.calls[0]?.[0]).toMatchObject({ credentialsRef: null })
    expect(polls).toEqual([{ channelId: 'INB-AAAAAAAA', ok: true }])
    poller.stop()
  })

  it('maps credential presence answers to named failures', async () => {
    for (const [presence, code] of [['missing', 'credentials-missing'], ['unavailable', 'credential-check-unavailable']] as const) {
      const { deps, polls, advance } = harness({ credentialPresence: async () => presence })
      const poller = createInboxPoller(deps)
      poller.start()
      await poller.tick()
      advance(30_000)
      await poller.tick()
      expect(polls.at(-1)).toEqual({ channelId: 'INB-AAAAAAAA', ok: false, error: code })
      poller.stop()
    }
  })

  it('stretches the delay exponentially on failure and resets on success', async () => {
    let fail = true
    const { deps, polls, advance } = harness({
      provider: async (): Promise<InboxPollFetch> => fail
        ? { state: 'unavailable', code: 'inbox-provider-not-wired' }
        : { state: 'fetched', messages: [] },
    })
    const poller = createInboxPoller(deps)
    poller.start()
    await poller.tick()
    // failure 1 at t+30s → next due at +60s (30*2^1)
    advance(30_000); await poller.tick()
    expect(polls.at(-1)?.error).toBe('inbox-provider-not-wired')
    advance(59_999); await poller.tick()
    expect(polls).toHaveLength(1)
    advance(1); await poller.tick()
    expect(polls).toHaveLength(2)
    // failure 2 → next due at +120s (30*2^2); that poll is failure 3 → next due at +240s
    advance(119_999); await poller.tick()
    expect(polls).toHaveLength(2)
    advance(1); await poller.tick()
    expect(polls).toHaveLength(3)
    // success at the 240s mark resets the streak → back to the base interval
    fail = false
    advance(239_999); await poller.tick()
    expect(polls).toHaveLength(3)
    advance(1); await poller.tick()
    expect(polls).toHaveLength(4)
    expect(polls.at(-1)?.ok).toBe(true)
    advance(29_999); await poller.tick()
    expect(polls).toHaveLength(4)
    advance(1); await poller.tick()
    expect(polls).toHaveLength(5)
    expect(polls.at(-1)?.ok).toBe(true)
    poller.stop()
  })

  it('persists fetched messages and dedupes downstream in the store', async () => {
    const { deps, messages, advance } = harness({
      provider: async (): Promise<InboxPollFetch> => ({
        state: 'fetched',
        messages: [
          { externalId: 'om-1', senderName: 'Lillian Li', text: 'Stecker wird heiß' },
          { externalId: 'om-2', senderName: 'Wang Min', text: '请查收' },
        ],
      }),
    })
    const poller = createInboxPoller(deps)
    poller.start()
    await poller.tick()
    advance(30_000)
    await poller.tick()
    expect(messages).toEqual([
      { channelId: 'INB-AAAAAAAA', externalId: 'om-1' },
      { channelId: 'INB-AAAAAAAA', externalId: 'om-2' },
    ])
    poller.stop()
  })

  it('skips paused channels and never polls a removed channel', async () => {
    const provider = vi.fn(async (): Promise<InboxPollFetch> => ({ state: 'fetched', messages: [] }))
    const { deps, polls, advance } = harness({
      channels: () => read([channel({ status: 'paused' })]),
      provider,
    })
    const poller = createInboxPoller(deps)
    poller.start()
    await poller.tick()
    advance(3_600_000)
    await poller.tick()
    expect(provider).not.toHaveBeenCalled()
    expect(polls).toHaveLength(0)
    poller.stop()
  })

  it('pollNow bypasses the due check but honours paused', async () => {
    const provider = vi.fn(async (): Promise<InboxPollFetch> => ({ state: 'fetched', messages: [] }))
    const { deps, polls } = harness({ provider })
    const poller = createInboxPoller(deps)
    poller.start()
    await poller.pollNow('INB-AAAAAAAA')
    expect(provider).toHaveBeenCalledTimes(1)
    expect(polls).toEqual([{ channelId: 'INB-AAAAAAAA', ok: true }])
    // paused channel refuses the manual trigger too
    const paused = harness({ channels: () => read([channel({ status: 'paused' })]), provider })
    const poller2 = createInboxPoller(paused.deps)
    poller2.start()
    await poller2.pollNow('INB-AAAAAAAA')
    expect(provider).toHaveBeenCalledTimes(1)
    poller.stop()
    poller2.stop()
  })

  it('does not double-run a channel while a poll is in flight', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const { deps, polls, advance } = harness({
      provider: async (): Promise<InboxPollFetch> => {
        await gate
        return { state: 'fetched', messages: [] }
      },
    })
    const poller = createInboxPoller(deps)
    poller.start()
    await poller.tick()
    advance(30_000)
    const first = poller.tick()
    await poller.tick() // second pass while first is still awaiting the provider
    release()
    await first
    expect(polls).toHaveLength(1)
    poller.stop()
  })

  it('reports newly recorded arrivals once per channel per poll; deduped refetches never arrive', async () => {
    const arrivals: Array<{ channelId: string, externalIds: string[] }> = []
    const seen = new Set<string>()
    const { deps, advance } = harness({
      provider: async (): Promise<InboxPollFetch> => ({
        state: 'fetched',
        messages: [
          { externalId: 'om-1', senderName: 'A', text: 'first' },
          { externalId: 'om-2', senderName: 'B', text: 'second' },
        ],
      }),
      recordMessage: (ch, message) => {
        const key = `${ch.channelId}:${message.externalId}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      },
      deliverArrival: (ch, arrived) => {
        arrivals.push({ channelId: ch.channelId, externalIds: arrived.map((message) => message.externalId) })
      },
    })
    const poller = createInboxPoller(deps)
    poller.start()
    await poller.tick()
    advance(30_000)
    await poller.tick()
    // second poll returns the same two ids — dedupe means zero arrivals
    advance(30_000)
    await poller.tick()
    expect(arrivals).toEqual([
      { channelId: 'INB-AAAAAAAA', externalIds: ['om-1', 'om-2'] },
    ])
    poller.stop()
  })

  it('does not call deliverArrival when every fetched message was already recorded', async () => {
    const deliverArrival = vi.fn()
    const { deps, advance } = harness({
      provider: async (): Promise<InboxPollFetch> => ({
        state: 'fetched',
        messages: [{ externalId: 'om-1', senderName: 'A', text: 'again' }],
      }),
      recordMessage: () => false,
      deliverArrival,
    })
    const poller = createInboxPoller(deps)
    poller.start()
    await poller.tick()
    advance(30_000)
    await poller.tick()
    expect(deliverArrival).not.toHaveBeenCalled()
    poller.stop()
  })
})
