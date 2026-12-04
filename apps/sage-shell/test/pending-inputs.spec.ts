import { randomBytes } from 'node:crypto'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createDeviceSealer } from '../src/main/matter/draft-store.js'
import { createPendingInputs } from '../src/main/session/pending-inputs.js'
import { createSessionChannel } from '../src/main/session/session-channel.js'

/**
 * Ticket 006 (US-014~019, 022/023).
 *
 * The acceptance lines that live here: nothing enters the inbox while paused, the race between
 * cancel and a consumed occurrence is reported honestly (never re-queued), a resume dispatches in
 * order, and a restart does not resume anything by itself.
 */

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function fresh() {
  const dir = await mkdtemp(join(tmpdir(), 'sage-pending-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  let counter = 0
  const store = createPendingInputs({
    pendingDir: dir,
    now: () => '2026-10-02T12:00:00.000Z',
    nextId: () => `id-${String(++counter)}`,
    randomKey: () => randomBytes(32),
  })
  return { store, dir }
}

describe('the pending store', () => {
  it('keeps items per matter, sealed at rest, with only pending ones editable', async () => {
    const { store, dir } = await fresh()
    const item = store.enqueue('receipt:1', '待继续的第一句')
    store.pause('receipt:1')
    let snapshot = store.snapshot('receipt:1')
    expect(snapshot.paused).toBe(true)
    expect(snapshot.editable).toEqual([item.itemId])

    // The text is not on disk in the clear.
    const { readdirSync } = await import('node:fs')
    const files = readdirSync(dir).filter((name) => name.endsWith('.pending'))
    expect(files).toHaveLength(1)
    expect(readFileSync(join(dir, files[0]!), 'utf8')).not.toContain('待继续的第一句')

    store.markSubmitted('receipt:1', item.itemId, 'req-1')
    snapshot = store.snapshot('receipt:1')
    expect(snapshot.editable).toEqual([])
    expect(store.edit('receipt:1', item.itemId, '改写')).toEqual({ ok: false, code: 'item-frozen' })
    expect(store.remove('receipt:1', item.itemId)).toEqual({ ok: false, code: 'item-frozen' })
    // The frozen item's text is untouched by a refused edit.
    expect(store.snapshot('receipt:1').items[0]?.text).toBe('待继续的第一句')
  })

  it('folds a queue snapshot: present stays submitted, absent becomes consumed', async () => {
    const { store } = await fresh()
    const kept = store.enqueue('m', 'A')
    const taken = store.enqueue('m', 'B')
    store.markSubmitted('m', kept.itemId, 'req-A')
    store.markSubmitted('m', taken.itemId, 'req-B')
    const snapshot = store.foldQueue('m', [{ queueItemId: 'qi-A', requestId: 'req-A' }])
    expect(snapshot.items.map((item) => item.state)).toEqual(['submitted', 'consumed'])
    expect(snapshot.items[1]?.note).toBe('consumed-by-race')
  })

  it('returns a drained item to pending with its provenance, and keeps the text', async () => {
    const { store } = await fresh()
    const item = store.enqueue('m', '会回来的')
    store.markSubmitted('m', item.itemId, 'req-1')
    const snapshot = store.returnToPending('m', item.itemId, 'drained-at-stop')
    expect(snapshot.items[0]).toMatchObject({ state: 'pending', note: 'drained-at-stop', text: '会回来的' })
    expect(snapshot.editable).toEqual([item.itemId])
  })
})

/** One channel over its own fresh store; shared by the stop/resume describes and the
 *  unreadable-record cases (which corrupt the store's file after this returns). */
async function channelWith(answers: Record<string, unknown>, controlQueues: readonly unknown[][] = []) {
  const { store, dir } = await fresh()
  const calls: string[] = []
  let controlIndex = 0
  let ids = 0
  const channel = createSessionChannel(
    async (endpoint, payload = []) => {
      calls.push(`${endpoint}:${JSON.stringify(payload)}`)
      return answers[endpoint]
    },
    {
      bindingsFile: join(dir, 'sessions', 'bindings.json'),
      now: () => '2026-10-02T12:00:00.000Z',
      nextId: () => `id-${String(++ids)}`,
      pending: store,
      streamCall: async (endpoint, payload, onFrame) => {
        calls.push(endpoint)
        if (endpoint === 'session/control') {
          const queues = controlQueues[Math.min(controlIndex, controlQueues.length - 1)] ?? []
          controlIndex += 1
          onFrame({ type: 'baseline', value: { queues: { 'session-1': queues }, jobs: {}, projections: {} } })
          return { ok: true, result: { frames: 1 } }
        }
        return answers[endpoint]
      },
    },
  )
  return { channel, store, calls, dir }
}

describe('stop: cancel, drain, and report the race honestly', () => {
  it('never lets a paused send reach the inbox: it is stored as a pending item', async () => {
    const { channel, store, calls } = await channelWith({})
    store.pause('receipt:1')
    const outcome = await channel.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '暂停期间的输入' })
    expect(outcome).toMatchObject({ state: 'deferred' })
    expect(calls).toEqual([])
    expect(store.snapshot('receipt:1').items[0]).toMatchObject({ text: '暂停期间的输入', state: 'pending' })
  })

  it('refuses an attachment-bearing send while paused instead of splitting text and receipt (014)', async () => {
    const { channel, store, calls } = await channelWith({})
    store.pause('receipt:1')
    const outcome = await channel.send({
      matterRef: 'receipt:1',
      workspaceRoot: '/a',
      text: '带附件的一条',
      attachments: [{ receiptId: 'receipt-u-1', attachmentId: 'sha-1', name: 'a.bin', bytes: 1 }],
    })
    // The receipt lives exactly as long as this run; a pending text item outlives it. Splitting
    // them apart would promise a pairing the record cannot keep — so the send is refused whole.
    expect(outcome).toEqual({ state: 'refused', code: 'session-paused-attachments' })
    expect(calls).toEqual([])
    expect(store.snapshot('receipt:1').items).toEqual([])
  })

  it('drains what the queue still holds, and freezes what the race already consumed', async () => {
    // The race, made visible: A was still queued at cancel time; B was already taken by a turn
    // that started between cancel and our snapshot.
    const queues: unknown[][] = [[]]
    const { channel, store, calls } = await channelWith(
      { 'session/create': { ok: true, result: { sessionId: 'session-1' } }, 'session/prompt': { ok: true, result: { accepted: true } }, 'session/cancel': { ok: true, result: { accepted: true } }, 'session/queue-remove': { ok: true, result: { accepted: true } } },
      queues,
    )
    // A previous resume dispatched both; the queue still held A when the race took B.
    store.pause('receipt:1')
    await channel.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: 'A' })
    await channel.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: 'B' })
    const resumed = await channel.resume({ matterRef: 'receipt:1', workspaceRoot: '/a' })
    expect(resumed.state).toBe('resumed')
    const items = store.snapshot('receipt:1').items
    // Both sends must have become pending items and both must have been dispatched by the resume;
    // a missing one fails here by name instead of crashing on the next line.
    expect(items.map((item) => item.text)).toEqual(['A', 'B'])
    expect(items.every((item) => item.state === 'submitted')).toBe(true)
    const a = items.find((item) => item.text === 'A')
    const b = items.find((item) => item.text === 'B')
    expect(a?.requestId).toBeDefined()
    expect(b?.requestId).toBeDefined()
    if (a === undefined || b === undefined) return
    // Only A is still in the base's queue at stop time.
    queues[0] = [{ id: 'qi-A', rpcId: a.requestId }]

    const outcome = await channel.stop({ matterRef: 'receipt:1' })
    expect(outcome.state).toBe('stopped')
    expect(outcome.paused).toBe(true)
    expect(outcome.drained).toEqual([a.itemId])
    expect(outcome.consumed).toEqual([b.itemId])
    const after = store.snapshot('receipt:1')
    expect(after.items.find((item) => item.itemId === a.itemId)).toMatchObject({ state: 'pending', note: 'drained-at-stop' })
    // The consumed one is frozen — it is not offered back as something to resend.
    expect(after.items.find((item) => item.itemId === b.itemId)).toMatchObject({ state: 'consumed', note: 'consumed-by-race' })
    expect(after.editable).toEqual([a.itemId])
    expect(calls.some((call) => call.startsWith('session/queue-remove'))).toBe(true)
    // And nothing was re-sent while stopping: the two prompts are the ones resume made.
    expect(calls.filter((call) => call.startsWith('session/prompt'))).toHaveLength(2)
    // And nothing was re-sent while stopping.
    expect(calls.filter((call) => call.startsWith('session/prompt'))).toHaveLength(2)
  })

  it('says it could not drain when no queue snapshot is available, instead of pretending', async () => {
    const { store } = await fresh()
    const channel = createSessionChannel(async () => ({ ok: false, code: 'bridge-provider-failed' }), {
      bindingsFile: join(dirOf(store), 'sessions', 'bindings.json'),
      now: () => 'x',
      nextId: () => 'id',
      pending: store,
      streamCall: async () => ({ ok: false, code: 'bridge-stream-closed' }),
    })
    store.pause('receipt:1')
    const outcome = await channel.stop({ matterRef: 'receipt:1' })
    expect(outcome).toMatchObject({ state: 'stopped', paused: true, drained: [], consumed: [] })
  })

  function dirOf(_store: unknown): string {
    // The channel above never reaches the bindings file: it answers every call with a refusal.
    return join(tmpdir(), `sage-pending-unused-${String(Date.now())}`)
  }
})

describe('resume: the only path that dispatches, and it goes in order', () => {
  it('dispatches pending items in order and marks them submitted', async () => {
    const { store, dir } = await fresh()
    const calls: string[] = []
    const channel = createSessionChannel(async (endpoint, payload = []) => {
      calls.push(`${endpoint}:${JSON.stringify(payload)}`)
      if (endpoint === 'session/create') return { ok: true, result: { sessionId: 'session-1' } }
      return { ok: true, result: { accepted: true } }
    }, {
      bindingsFile: join(dir, 'sessions', 'bindings.json'),
      now: () => '2026-10-02T12:00:00.000Z',
      nextId: () => `id-${String(calls.length)}`,
      pending: store,
      streamCall: async () => ({ ok: true, result: { frames: 0 } }),
    })
    store.pause('receipt:1')
    await channel.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '第一句' })
    await channel.send({ matterRef: 'receipt:1', workspaceRoot: '/a', text: '第二句' })
    expect(store.snapshot('receipt:1').items).toHaveLength(2)

    const outcome = await channel.resume({ matterRef: 'receipt:1', workspaceRoot: '/a' })
    expect(outcome).toMatchObject({ state: 'resumed', paused: false })
    expect(outcome.dispatched).toHaveLength(2)
    const prompts = calls.filter((call) => call.startsWith('session/prompt'))
    expect(prompts[0]).toContain('第一句')
    expect(prompts[1]).toContain('第二句')
    expect(store.snapshot('receipt:1').items.every((item) => item.state === 'submitted')).toBe(true)
  })

  // P1-T11: a thrown prompt keeps the item frozen in `dispatching`; only an explicit resume
  // reconciles it against the authoritative queue snapshot (undefined = snapshot unavailable).
  function throwingChannel(
    store: ReturnType<typeof createPendingInputs>,
    dir: string,
    failures: (call: number) => unknown | undefined,
    queues: () => readonly unknown[] | undefined = () => [],
  ) {
    let promptCalls = 0
    let ids = 0
    const prompts: string[] = []
    const channel = createSessionChannel(async (endpoint, payload = []) => {
      if (endpoint === 'session/create') return { ok: true, result: { sessionId: 'session-1' } }
      if (endpoint === 'session/prompt') {
        promptCalls += 1
        prompts.push(JSON.stringify(payload))
        const failure = failures(promptCalls)
        if (failure !== undefined) throw failure
        return { ok: true, result: { accepted: true } }
      }
      return { ok: true, result: { frames: 0 } }
    }, {
      bindingsFile: join(dir, 'sessions', 'bindings.json'),
      now: () => '2026-10-02T12:00:00.000Z',
      nextId: () => `id-${String(++ids)}`,
      pending: store,
      streamCall: async (endpoint, _payload, onFrame) => {
        if (endpoint !== 'session/control') return { ok: true, result: { frames: 0 } }
        const items = queues()
        if (items === undefined) return { ok: false, code: 'bridge-stream-closed' }
        onFrame({ type: 'baseline', value: { queues: { 'session-1': items }, jobs: {}, projections: {} } })
        return { ok: true, result: { frames: 1 } }
      },
    })
    return { channel, prompts }
  }

  it('keeps an outcome-unknown item frozen, then reconciles it and reuses its requestId', async () => {
    const { store, dir } = await fresh()
    store.pause('receipt:1')
    const item = store.enqueue('receipt:1', '会重试的输入')
    let fail = true
    const { channel, prompts } = throwingChannel(store, dir, () => fail
      ? Object.assign(new Error('timeout'), { code: 'bridge-result-unknown' })
      : undefined, () => [])

    const first = await channel.resume({ matterRef: 'receipt:1', workspaceRoot: '/a' })
    expect(first).toMatchObject({
      state: 'refused',
      code: 'protected-effect-outcome-unknown',
      paused: false,
      drained: [],
      consumed: [],
      dispatched: [],
    })
    // The prompt may have landed: the item is NOT auto-replayable and keeps the identity minted
    // before the call.
    const frozen = store.snapshot('receipt:1').items[0]
    expect(frozen).toMatchObject({ itemId: item.itemId, state: 'dispatching' })
    expect(typeof frozen?.dispatchRequestId).toBe('string')

    // No queue trace: this explicit resume reconciles it back to pending and re-dispatches it
    // with the SAME request id (the base dedupes by source.rpcId).
    fail = false
    const second = await channel.resume({ matterRef: 'receipt:1', workspaceRoot: '/a' })
    expect(second).toMatchObject({ state: 'resumed', dispatched: [item.itemId] })
    expect(store.snapshot('receipt:1').items[0]?.state).toBe('submitted')
    expect(prompts).toHaveLength(2)
    expect(JSON.parse(prompts[1]!)[0].requestId).toBe(JSON.parse(prompts[0]!)[0].requestId)
  })

  it('settles a frozen item as submitted when the queue holds its requestId', async () => {
    const { store, dir } = await fresh()
    store.pause('receipt:1')
    const item = store.enqueue('receipt:1', '可能已经送出的输入')
    let queueItems: unknown[] = []
    const { channel, prompts } = throwingChannel(store, dir, () =>
      Object.assign(new Error('timeout'), { code: 'bridge-result-unknown' }), () => queueItems)

    const first = await channel.resume({ matterRef: 'receipt:1', workspaceRoot: '/a' })
    expect(first).toMatchObject({ state: 'refused', code: 'protected-effect-outcome-unknown' })
    const frozen = store.snapshot('receipt:1').items[0]
    expect(frozen).toMatchObject({ itemId: item.itemId, state: 'dispatching' })

    // The base's queue still holds the request: the effect landed. Settle it without a new prompt.
    queueItems = [{ id: 'qi-1', rpcId: frozen?.dispatchRequestId }]
    const second = await channel.resume({ matterRef: 'receipt:1', workspaceRoot: '/a' })
    expect(second).toMatchObject({ state: 'resumed', dispatched: [] })
    expect(store.snapshot('receipt:1').items[0]).toMatchObject({
      itemId: item.itemId,
      state: 'submitted',
      requestId: frozen?.dispatchRequestId,
    })
    expect(prompts).toHaveLength(1)
  })

  it('refuses to reconcile when the queue snapshot is unavailable and dispatches nothing', async () => {
    const { store, dir } = await fresh()
    store.pause('receipt:1')
    const item = store.enqueue('receipt:1', '无法核对的输入')
    const { channel, prompts } = throwingChannel(store, dir, () =>
      Object.assign(new Error('timeout'), { code: 'bridge-result-unknown' }), () => undefined)

    const first = await channel.resume({ matterRef: 'receipt:1', workspaceRoot: '/a' })
    expect(first).toMatchObject({ state: 'refused', code: 'protected-effect-outcome-unknown' })

    const second = await channel.resume({ matterRef: 'receipt:1', workspaceRoot: '/a' })
    expect(second).toMatchObject({
      state: 'refused',
      code: 'session-resume-reconcile-unavailable',
      dispatched: [],
    })
    expect(store.snapshot('receipt:1').items[0]).toMatchObject({ itemId: item.itemId, state: 'dispatching' })
    expect(prompts).toHaveLength(1)
  })

  it('keeps the bridge own named code when the prompt provably never left', async () => {
    const { store, dir } = await fresh()
    store.pause('receipt:1')
    const item = store.enqueue('receipt:1', '没有送出的输入')
    const { channel } = throwingChannel(store, dir, () =>
      Object.assign(new Error('no host'), { code: 'bridge-host-not-ready' }))

    const outcome = await channel.resume({ matterRef: 'receipt:1', workspaceRoot: '/a' })
    expect(outcome).toMatchObject({
      state: 'refused',
      code: 'bridge-host-not-ready',
      paused: false,
      dispatched: [],
    })
    expect(store.snapshot('receipt:1').items[0]).toMatchObject({ itemId: item.itemId, state: 'pending' })
  })

  it('freezes only the item whose prompt threw', async () => {
    const { store, dir } = await fresh()
    store.pause('receipt:1')
    const first = store.enqueue('receipt:1', '第一句')
    const second = store.enqueue('receipt:1', '第二句')
    const { channel } = throwingChannel(store, dir, (call) => call === 2
      ? Object.assign(new Error('timeout'), { code: 'bridge-result-unknown' })
      : undefined)

    const outcome = await channel.resume({ matterRef: 'receipt:1', workspaceRoot: '/a' })
    expect(outcome).toMatchObject({
      state: 'refused',
      code: 'protected-effect-outcome-unknown',
      dispatched: [first.itemId],
    })
    const items = store.snapshot('receipt:1').items
    expect(items.find((item) => item.itemId === first.itemId)?.state).toBe('submitted')
    expect(items.find((item) => item.itemId === second.itemId)?.state).toBe('dispatching')
  })

  it('does not resume anything by itself after a restart, and rehydrates paused and frozen dispatching items from disk (ADR-0422)', async () => {
    const { store, dir } = await fresh()
    store.pause('receipt:1')
    const first = store.enqueue('receipt:1', '重启前留下的')
    const second = store.enqueue('receipt:1', '派发中断留下的')
    store.beginDispatch('receipt:1', second.itemId, 'req-persisted-2')
    const calls: string[] = []
    let nextCount = 0
    const restartedStore = createPendingInputs({
      pendingDir: dir,
      now: () => '2026-10-02T12:05:00.000Z',
      nextId: () => `restarted-${String(++nextCount)}`,
      randomKey: () => randomBytes(32),
    })
    const restarted = createSessionChannel(async (endpoint, payload = []) => {
      calls.push(`${endpoint}:${JSON.stringify(payload)}`)
      if (endpoint === 'session/create') return { ok: true, result: { sessionId: 'session-restarted' } }
      return { ok: true, result: { accepted: true } }
    }, {
      bindingsFile: join(dir, 'sessions', 'bindings.json'),
      now: () => '2026-10-02T12:05:00.000Z',
      nextId: () => `restarted-ch-${String(++nextCount)}`,
      pending: restartedStore,
      streamCall: async (endpoint, _payload, onFrame) => {
        if (endpoint === 'session/control') {
          onFrame({ type: 'baseline', value: { queues: { 'session-restarted': [] }, jobs: {}, projections: {} } })
          return { ok: true, result: { frames: 1 } }
        }
        return { ok: true, result: { frames: 0 } }
      },
    })
    const readAfterRestart = await restarted.read({ matterRef: 'receipt:1' })
    expect(calls).toEqual([])
    expect(restartedStore.isPaused('receipt:1')).toBe(true)
    expect(readAfterRestart.paused).toBe(true)
    expect(restartedStore.snapshot('receipt:1').items).toMatchObject([
      { itemId: first.itemId, text: '重启前留下的', state: 'pending' },
      { itemId: second.itemId, text: '派发中断留下的', state: 'dispatching', dispatchRequestId: 'req-persisted-2' },
    ])

    const resumed = await restarted.resume({ matterRef: 'receipt:1', workspaceRoot: '/a' })
    expect(resumed).toMatchObject({ state: 'resumed', paused: false, dispatched: [first.itemId, second.itemId] })
    const prompts = calls.filter((entry) => entry.startsWith('session/prompt:'))
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('"requestId":"req-persisted-2"')
  })
})

/**
 * A record that exists but cannot be read is a different fact from "no queued inputs". Folding the
 * two together let the next mutation atomically overwrite the original with a fabricated empty
 * record — and one of the mutations is the 「停止」 button (session-channel's stop pauses first).
 * The criterion these cases exist for: **the unreadable file must stay byte-identical.**
 */
describe('an unreadable record refuses every mutation and is preserved, never burned', () => {
  const fileOf = (dir: string, matterRef: string): string =>
    join(dir, `${matterRef.replace(/[^A-Za-z0-9_-]/gu, '_').slice(0, 96)}.pending`)

  it('a corrupted record: every mutation refuses by name and the bytes are untouched', async () => {
    const { store, dir } = await fresh()
    store.enqueue('receipt:1', '先有一条合法记录')
    const path = fileOf(dir, 'receipt:1')
    const before = readFileSync(path)
    // Corrupt the sealed bytes: the GCM tag can no longer verify.
    writeFileSync(path, Buffer.concat([before.subarray(0, 20), Buffer.from('corrupted')]))
    const corrupted = readFileSync(path)

    const snapshot = store.snapshot('receipt:1')
    expect(snapshot.state).toBe('unreadable')
    expect(snapshot).toMatchObject({ code: 'pending-store-auth-failed', items: [] })
    expect(store.isPaused('receipt:1')).toBe(false)

    expect(store.pause('receipt:1')).toMatchObject({ state: 'unreadable', code: 'pending-store-auth-failed' })
    expect(store.resume('receipt:1')).toMatchObject({ state: 'unreadable', code: 'pending-store-auth-failed' })
    expect(() => store.enqueue('receipt:1', '不该写进去')).toThrowError(/pending-store-auth-failed/)
    expect(store.edit('receipt:1', 'pending-x', '改')).toEqual({ ok: false, code: 'pending-store-auth-failed' })
    expect(store.remove('receipt:1', 'pending-x')).toEqual({ ok: false, code: 'pending-store-auth-failed' })
    expect(store.beginDispatch('receipt:1', 'pending-x')).toMatchObject({ state: 'unreadable' })
    expect(store.revertDispatch('receipt:1', 'pending-x')).toMatchObject({ state: 'unreadable' })
    expect(store.markSubmitted('receipt:1', 'pending-x', 'req-9')).toMatchObject({ state: 'unreadable' })
    expect(store.returnToPending('receipt:1', 'pending-x', 'drained-at-stop')).toMatchObject({ state: 'unreadable' })
    expect(store.foldQueue('receipt:1', [])).toMatchObject({ state: 'unreadable' })

    // The whole point: the corrupted bytes are exactly what they were — nothing repaired them,
    // and nothing replaced them with a fabricated empty record.
    expect(readFileSync(path).equals(corrupted)).toBe(true)
  })

  it('a schema-drifted record is its own refusal, not an authentication failure', async () => {
    const { store, dir } = await fresh()
    store.enqueue('receipt:1', 'x') // creates the device key
    const path = fileOf(dir, 'receipt:1')
    // A VALID envelope carrying a record this store never writes: only the schema check can tell
    // this from tampering, and the two need different fixes.
    const sealer = createDeviceSealer({ keyFile: join(dir, '.device-key'), directory: dir, randomKey: () => randomBytes(32) })
    writeFileSync(path, sealer.seal({ schemaVersion: 'sage.pending-inputs.v0', paused: false, revision: 0, items: [] }))
    const drifted = readFileSync(path)

    expect(store.snapshot('receipt:1')).toMatchObject({ state: 'unreadable', code: 'pending-store-schema-invalid' })
    expect(store.pause('receipt:1')).toMatchObject({ state: 'unreadable', code: 'pending-store-schema-invalid' })
    expect(() => store.enqueue('receipt:1', 'y')).toThrowError(/pending-store-schema-invalid/)
    expect(readFileSync(path).equals(drifted)).toBe(true)
  })

  it('refuses a file past the derived legal ceiling by size, before any parse, and preserves it', async () => {
    const { store, dir } = await fresh()
    const path = fileOf(dir, 'receipt:1')
    // ~9 MiB of garbage: larger than any record this store can legally write, so the size guard
    // refuses before spending a parse on it.
    writeFileSync(path, Buffer.alloc(9 * 1024 * 1024, 0x41))
    const oversize = readFileSync(path)

    expect(store.snapshot('receipt:1')).toMatchObject({ state: 'unreadable', code: 'pending-store-oversize' })
    expect(() => store.enqueue('receipt:1', 'x')).toThrowError(/pending-store-oversize/)
    expect(readFileSync(path).equals(oversize)).toBe(true)
  })

  it('reads a legal record larger than the old 4 MiB guard instead of burning it (the self-trigger path)', async () => {
    // The store's own write allowance (128 items × 16,384 CJK chars) seals to ~8.4 MB. The old
    // read guard was 4 MiB — smaller than the store's own maximum — so a full record tripped its
    // own guard: the UI showed 未暂停/空队列, and the next mutation burned the file. This is that
    // exact record, produced by the store's own writes.
    const { store, dir } = await fresh()
    store.pause('receipt:1')
    const text = '汉'.repeat(16_384)
    for (let index = 0; index < 128; index += 1) store.enqueue('receipt:1', text)
    const path = fileOf(dir, 'receipt:1')
    expect(statSync(path).size).toBeGreaterThan(4 * 1024 * 1024)

    const snapshot = store.snapshot('receipt:1')
    expect(snapshot.state).toBe('read') // NOT read as empty
    expect(snapshot.paused).toBe(true) // the paused fact survives
    expect(snapshot.items).toHaveLength(128) // every item survives

    // And a further mutation keeps them: the self-burn path is closed.
    store.resume('receipt:1')
    const after = store.snapshot('receipt:1')
    expect(after.state).toBe('read')
    expect(after.items).toHaveLength(128)
    expect(after.items[0]?.text).toHaveLength(16_384)
    expect(store.isPaused('receipt:1')).toBe(false)
  }, 30_000)

  it('stop refuses by name on an unreadable record — the 停止 button no longer completes the burn', async () => {
    const { channel, store, dir } = await channelWith({})
    store.enqueue('receipt:1', 'x')
    const path = fileOf(dir, 'receipt:1')
    writeFileSync(path, Buffer.from('not a sealed record'))
    const corrupted = readFileSync(path)

    const outcome = await channel.stop({ matterRef: 'receipt:1' })
    expect(outcome).toMatchObject({ state: 'refused', code: 'pending-store-auth-failed' })
    expect(readFileSync(path).equals(corrupted)).toBe(true)
  })

  it('send and read carry the unreadable code to the caller instead of inventing not-paused/empty', async () => {
    const { channel, store, dir, calls } = await channelWith({})
    store.enqueue('receipt:1', 'x')
    const path = fileOf(dir, 'receipt:1')
    writeFileSync(path, Buffer.from('not a sealed record'))
    const corrupted = readFileSync(path)

    expect(await channel.send({ matterRef: 'receipt:1', workspaceRoot: '/w', text: '你好' }))
      .toEqual({ state: 'refused', code: 'pending-store-auth-failed' })
    expect(calls).toEqual([]) // the bridge was never reached
    const read = await channel.read({ matterRef: 'receipt:1' })
    expect(read).toMatchObject({ paused: false, code: 'pending-store-auth-failed', pending: [] })
    expect(readFileSync(path).equals(corrupted)).toBe(true)
  })

  it('resume refuses by name on an unreadable record and dispatching never starts', async () => {
    // `session/create` is answered so the run reaches the pending store: the refusal under test is
    // the store's, not the bridge's.
    const { channel, store, dir, calls } = await channelWith({ 'session/create': { ok: true, result: { sessionId: 'session-1' } } })
    store.enqueue('receipt:1', 'x')
    const path = fileOf(dir, 'receipt:1')
    writeFileSync(path, Buffer.from('not a sealed record'))
    const corrupted = readFileSync(path)

    const outcome = await channel.resume({ matterRef: 'receipt:1', workspaceRoot: '/w' })
    expect(outcome).toMatchObject({ state: 'refused', code: 'pending-store-auth-failed' })
    expect(calls.filter((entry) => entry.startsWith('session/prompt:'))).toEqual([])
    expect(readFileSync(path).equals(corrupted)).toBe(true)
  })

  it('writes pending records via non-predictable wx temp files without following pre-planted .tmp symlinks (ADR-0426 D6)', async () => {
    const { store, dir } = await fresh()
    const { symlinkSync, readdirSync } = await import('node:fs')
    const outsideTarget = join(dir, '..', `outside-pending-${Date.now()}.txt`)
    writeFileSync(outsideTarget, 'untouched', 'utf8')
    cleanups.push(() => rm(outsideTarget, { force: true }))
    symlinkSync(outsideTarget, `${fileOf(dir, 'receipt:1')}.tmp`)

    store.pause('receipt:1')
    store.enqueue('receipt:1', '安全写入')
    expect(readFileSync(outsideTarget, 'utf8')).toBe('untouched')
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp') && name !== 'receipt_1.pending.tmp')).toEqual([])
  })
})
