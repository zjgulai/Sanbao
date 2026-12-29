import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import { createSideChats } from '../src/main/session/side-chats.js'

/**
 * Ticket 024 (US-102~106): the side-chat store.
 *
 * The load-bearing separation: every prompt a side chat issues targets the CHILD session; the main
 * session appears only as the fork source and the explicit carry-back target; a corrupt record
 * file refuses rather than fabricating history.
 */

const cleanups = useCleanupStack()

function store(bridge: (endpoint: string, payload?: readonly unknown[]) => Promise<unknown>, over: Record<string, unknown> = {}) {
  const calls: Array<{ readonly endpoint: string, readonly payload: readonly unknown[] }> = []
  let counter = 0
  const instance = createSideChats({
    callBridge: async (endpoint, payload = []) => { calls.push({ endpoint, payload }); return bridge(endpoint, payload) },
    streamCall: async (endpoint, payload, onFrame) => {
      calls.push({ endpoint, payload })
      onFrame({ type: 'event', event: { type: 'assistant/message', seq: 1, time: 1, data: { message: { content: [{ type: 'text', text: '侧聊答复' }] } } } })
      return { ok: true, result: { frames: 1 } }
    },
    ensureMainSession: async () => ({ ok: true as const, sessionId: 'session-main' }),
    sendToMain: async (matterRef, text) => { calls.push({ endpoint: 'sendToMain', payload: [matterRef, text] }); return { state: 'accepted' as const } },
    isPaused: () => false,
    now: () => '2026-10-02T12:00:00.000Z',
    nextId: () => String(++counter),
    file: join('/tmp', `side-${String(Math.random()).slice(2)}`, 'side-chats.json'),
    ...over,
  } as never)
  return { instance, calls }
}

async function tempStore(bridge: (endpoint: string, payload?: readonly unknown[]) => Promise<unknown>, over: Record<string, unknown> = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sage-side-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  return store(bridge, { file: join(dir, 'sessions', 'side-chats.json'), ...over })
}

const forkOk = async (endpoint: string) => {
  if (endpoint === 'session/fork') return { ok: true, result: { sessionId: 'session-child-1' } }
  if (endpoint === 'session/prompt') return { ok: true, result: { accepted: true } }
  return { ok: false, code: 'bridge-endpoint-unsupported' }
}

describe('side-chat ownership is an opaque resolver, not a list side effect (ADR-0389)', () => {
  it('answers the owning matter for a live id and never leaks sessionId', async () => {
    const { instance } = await tempStore(forkOk)
    const created = await instance.create('matter-a')
    if (created.state !== 'created') throw new Error('expected a created side chat')

    expect(instance.scopeOf(created.item.sideChatId)).toEqual({ matterRef: 'matter-a' })
    // Ownership only: the resolver's answer must not carry the child session.
    expect(Object.keys(instance.scopeOf(created.item.sideChatId) ?? {})).toEqual(['matterRef'])
  })

  it('collapses an unknown id and a corrupt store to the same undefined answer', async () => {
    const { instance } = await tempStore(forkOk)
    const created = await instance.create('matter-a')
    if (created.state !== 'created') throw new Error('expected a created side chat')
    expect(instance.scopeOf('no-such-id')).toBeUndefined()

    // A corrupt file must not turn into "id exists, owner unknown" or an empty-matter allow.
    // The bytes are planted before the store is constructed so the very first load() fails.
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-corrupt-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'sessions', 'side-chats.json')
    await mkdir(join(dir, 'sessions'), { recursive: true })
    writeFileSync(file, 'not json at all')
    const broken = store(forkOk, { file })
    expect(broken.instance.scopeOf(created.item.sideChatId)).toBeUndefined()
  })

  it('still answers the original matter after a restart reloads from disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-scope-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'sessions', 'side-chats.json')

    const first = store(forkOk, { file })
    const created = await first.instance.create('matter-b')
    if (created.state !== 'created') throw new Error('expected a created side chat')

    // A second store instance over the same file is the restart: ownership must come back.
    const second = store(forkOk, { file })
    expect(second.instance.scopeOf(created.item.sideChatId)).toEqual({ matterRef: 'matter-b' })
  })
})

describe('side chats fork the main session and stay separate (US-102~104)', () => {
  it('creates a child from the main session, persists the record, and lists it', async () => {
    const { instance, calls } = await tempStore(forkOk)
    const created = await instance.create('receipt:1')
    expect(created).toMatchObject({ state: 'created', item: { sessionId: 'session-child-1', atSeq: null, execution: 'not-read' } })
    expect(calls[0]).toEqual({ endpoint: 'session/fork', payload: [{ sessionId: 'session-main' }] })
    expect(instance.list('receipt:1').items).toHaveLength(1)
    expect(instance.list('receipt:2').items).toHaveLength(0)
  })

  it('sends only to the child; reads fold the child log; the main session is never prompted', async () => {
    const { instance, calls } = await tempStore(forkOk)
    await instance.create('receipt:1')
    const sideChatId = instance.list('receipt:1').items[0]!.sideChatId
    await expect(instance.send({ sideChatId, text: '侧聊问一句' })).resolves.toMatchObject({ state: 'accepted' })
    const read = await instance.read({ sideChatId })
    expect(read).toMatchObject({ state: 'read' })
    if (read.state !== 'read') throw new Error('read refused')
    expect(read.channel.transcript.map((entry) => [entry.role, entry.text])).toEqual([['user', '侧聊问一句'], ['assistant', '侧聊答复']])
    // Every prompt/read since the fork addressed the child; the main session id only ever appears
    // as the fork source (US-104: no side content enters the main chat on its own).
    const productiveCalls = calls.filter((call) => call.endpoint !== 'sendToMain')
    for (const call of productiveCalls) {
      if (call.endpoint === 'session/fork') continue
      expect((call.payload[0] as { sessionId?: string }).sessionId).toBe('session-child-1')
    }
  })

  it('reconciles a broken empty fold through the latest cut and a known fold through its own cut (A1a)', async () => {
    const pages: unknown[] = []
    const bridge = async (endpoint: string, payload?: readonly unknown[]) => {
      if (endpoint === 'session/page') { pages.push(payload); return { ok: true, result: { records: [], hasMore: false } } }
      return forkOk(endpoint)
    }
    // No frames at all (stream broke before delivering): the fold cursor is -1, so the read asks
    // for the latest cut; a `0` cut would silently return the empty prefix.
    const broken = await tempStore(bridge, { streamCall: async () => ({ ok: false, code: 'bridge-stream-broken' }) })
    await broken.instance.create('receipt:1')
    const brokenId = broken.instance.list('receipt:1').items[0]!.sideChatId
    await broken.instance.read({ sideChatId: brokenId })
    expect(pages[0]).toEqual([{ sessionId: 'session-child-1', maxMessages: 200 }])

    // A known cursor keeps its explicit cut — it is a fact this fold already observed.
    const known = await tempStore(bridge, {
      streamCall: async (_endpoint, _payload, onFrame) => {
        onFrame({ type: 'event', event: { type: 'turn/start', seq: 5, time: 1, data: { turn: 1 } } })
        return { ok: true, result: { frames: 1 } }
      },
    })
    await known.instance.create('receipt:1')
    const knownId = known.instance.list('receipt:1').items[0]!.sideChatId
    await known.instance.read({ sideChatId: knownId })
    expect(pages[1]).toEqual([{ sessionId: 'session-child-1', throughSeq: 5, maxMessages: 200 }])
  })

  it('refuses a paused matter before any call, and propagates the fork refusal honestly', async () => {
    const paused = await tempStore(forkOk, { isPaused: () => true })
    await paused.instance.create('receipt:1')
    const sideChatId = paused.instance.list('receipt:1').items[0]!.sideChatId
    const before = paused.calls.length
    await expect(paused.instance.send({ sideChatId, text: 'x' })).resolves.toEqual({ state: 'refused', code: 'side-chat-paused' })
    expect(paused.calls.length).toBe(before)

    const noTurn = await tempStore(async (endpoint) => (endpoint === 'session/fork' ? { ok: false, code: 'bridge-fork-unavailable' } : { ok: false, code: 'x' }))
    await expect(noTurn.instance.create('receipt:1')).resolves.toEqual({ state: 'refused', code: 'bridge-fork-unavailable' })
  })

  it('carries text back only through the explicit act, via the one main send path (US-105)', async () => {
    const { instance, calls } = await tempStore(forkOk)
    await instance.create('receipt:1')
    const sideChatId = instance.list('receipt:1').items[0]!.sideChatId
    const outcome = await instance.returnToMain({ sideChatId, text: '把这段结论带回' })
    expect(outcome).toMatchObject({ state: 'accepted' })
    expect(calls.find((call) => call.endpoint === 'sendToMain')).toEqual({ endpoint: 'sendToMain', payload: ['receipt:1', '把这段结论带回'] })
    // Nothing about the side chat changed: no side prompt, no fork, no merge.
    expect(calls.some((call) => call.endpoint === 'session/prompt')).toBe(false)
  })

  it('does not report an unconfirmed bring-back as a definite refusal', async () => {
    // The main session MAY already hold this text. Calling it `refused` invites a retry that
    // sends the same text twice; `unknown` is the honest answer and the surface offers 核对.
    const { instance } = await tempStore(forkOk, {
      sendToMain: async () => ({ state: 'unknown' as const, code: 'session-binding-outcome-unknown' }),
    })
    const created = await instance.create('matter-unknown')
    if (created.state !== 'created') throw new Error('expected a created side chat')

    const outcome = await instance.returnToMain({ sideChatId: created.item.sideChatId, text: '带回这段' })
    expect(outcome.state).toBe('unknown')
    expect(outcome).toMatchObject({ code: 'session-binding-outcome-unknown' })
  })

  it('refuses to fabricate anything from a corrupt record file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-bad-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'side-chats.json')
    const { instance } = store(forkOk, { file })
    await instance.create('receipt:1')
    renameSync(file, `${file}.keep`)
    writeFileSync(file, '{not json')
    const corrupt = store(forkOk, { file })
    expect(corrupt.instance.list('receipt:1')).toMatchObject({ state: 'unavailable', code: 'side-chat-store-unreadable', items: [] })
    await expect(corrupt.instance.create('receipt:1')).resolves.toEqual({ state: 'refused', code: 'side-chat-store-unreadable' })
  })

  it('reloads persisted records after a restart, marked not-read until looked at', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-reopen-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'side-chats.json')
    const first = store(forkOk, { file })
    await first.instance.create('receipt:1')
    const second = store(forkOk, { file })
    expect(second.instance.list('receipt:1').items[0]).toMatchObject({ sessionId: 'session-child-1', execution: 'not-read' })
    expect(readFileSync(file, 'utf8')).toContain('session-child-1')
  })

  it('ADR-0392 D1: rejects invalid UTF-8 bytes even when UTF-8 replacement would parse as JSON, preserving the file byte-for-byte', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-utf8-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'side-chats.json')
    // Valid JSON structure except the matter key contains raw 0xff, which `readFileSync(file, 'utf8')`
    // would turn into U+FFFD and parse as valid JSON, overwriting the file on the next `create()`.
    const invalidUtf8 = Buffer.concat([
      Buffer.from('{"matter-', 'utf8'),
      Buffer.from([0xff]),
      Buffer.from('":[{"sideChatId":"side-1","sessionId":"s-1","atSeq":null,"createdAt":"2026-10-02T12:00:00.000Z"}]}', 'utf8'),
    ])
    writeFileSync(file, invalidUtf8)
    const instance = store(forkOk, { file }).instance
    expect(instance.list('receipt:1')).toEqual({
      state: 'unavailable',
      code: 'side-chat-store-unreadable',
      items: [],
    })
    await expect(instance.create('receipt:1')).resolves.toEqual({
      state: 'refused',
      code: 'side-chat-store-unreadable',
    })
    expect(readFileSync(file).equals(invalidUtf8)).toBe(true)
  })

  it('ADR-0392 D2: refuses to overwrite a file that became corrupt after the store already loaded a record', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-midcorrupt-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'side-chats.json')
    const { instance } = store(forkOk, { file })
    await expect(instance.create('receipt:1')).resolves.toMatchObject({ state: 'created' })
    const corruptBytes = Buffer.from('{corrupt-after-first-create', 'utf8')
    writeFileSync(file, corruptBytes)
    await expect(instance.create('receipt:1')).resolves.toEqual({
      state: 'refused',
      code: 'side-chat-store-unreadable',
    })
    expect(readFileSync(file).equals(corruptBytes)).toBe(true)
  })

  it('retains an unrecorded fork when side-chats.json vanishes during session/fork and reuses it on retry without forking twice (ADR-0426 D4)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-chats-vanish-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'side-chats.json')
    writeFileSync(file, JSON.stringify({ 'matter:existing': [{ sideChatId: 'side-old', sessionId: 'child-old', atSeq: null, createdAt: '2026-10-02T00:00:00.000Z' }] }))

    let forkCount = 0
    const instance = createSideChats({
      callBridge: async (endpoint) => {
        if (endpoint === 'session/fork') {
          forkCount += 1
          if (forkCount === 1) await rm(file, { force: true })
          return { ok: true, result: { sessionId: `child-session-${forkCount}` } }
        }
        return { ok: true, result: {} }
      },
      streamCall: async () => ({ ok: true, result: { frames: [] } }),
      ensureMainSession: async () => ({ ok: true, sessionId: 'main-session-1' }),
      sendToMain: async () => ({ state: 'accepted' }),
      isPaused: () => false,
      now: () => '2026-10-02T00:00:00.000Z',
      nextId: () => `id-${forkCount}`,
      file,
    })

    await expect(instance.create('matter:new')).resolves.toEqual({
      state: 'refused',
      code: 'side-chat-store-unreadable',
    })
    expect(forkCount).toBe(1)

    const retried = await instance.create('matter:new')
    expect(retried).toEqual({
      state: 'created',
      item: {
        sideChatId: 'side-id-1',
        sessionId: 'child-session-1',
        atSeq: null,
        createdAt: '2026-10-02T00:00:00.000Z',
        execution: 'not-read',
        lastTurnEnd: null,
      },
    })
    expect(forkCount).toBe(1)
  })

  it('degrades cleanly when both session/follow and session/page throw BridgeCallError during read (ADR-0426 D9)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-chats-page-throw-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'side-chats.json')
    writeFileSync(file, JSON.stringify({
      'matter:1': [{ sideChatId: 'side-1', sessionId: 'child-1', atSeq: null, createdAt: '2026-10-02T00:00:00.000Z' }],
    }))
    const instance = createSideChats({
      callBridge: async () => {
        throw Object.assign(new Error('page failed'), { code: 'bridge-page-unavailable' })
      },
      streamCall: async () => {
        throw Object.assign(new Error('follow failed'), { code: 'bridge-follow-unavailable' })
      },
      ensureMainSession: async () => ({ ok: true, sessionId: 'main-1' }),
      sendToMain: async () => ({ state: 'accepted' }),
      isPaused: () => false,
      now: () => '2026-10-02T00:00:00.000Z',
      nextId: () => 'id-1',
      file,
    })

    const result = await instance.read({ sideChatId: 'side-1' })
    expect(result).toMatchObject({
      state: 'read',
      channel: {
        state: 'read',
        streamBroken: true,
        code: 'bridge-follow-unavailable',
      },
    })
  })

  it('sanitizes generated side-chat replies and parts without rewriting user echo, tool data or URLs', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-chats-redaction-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'side-chats.json')
    writeFileSync(file, JSON.stringify({
      'matter:1': [
        { sideChatId: 'side-history', sessionId: 'child-history', atSeq: null, createdAt: '2026-10-02T00:00:00.000Z' },
        { sideChatId: 'side-live', sessionId: 'child-live', atSeq: null, createdAt: '2026-10-02T00:00:00.000Z' },
      ],
    }))
    const userText = '原话 /Users/alice/secret AGT-005'
    const generated = '答复 /Users/alice/answer AGT-005 https://example.org/AGT-005?code=D04-05#A3，席位AGT-008。'
    const instance = createSideChats({
      callBridge: async () => ({ ok: true, result: { records: [
        { type: 'event', event: { seq: 1, type: 'turn/start', time: 1, data: { turn: 1 } } },
        { type: 'event', event: { seq: 2, type: 'user/message', time: 1, data: { content: [{ type: 'text', text: userText }], source: { kind: 'user', rpcId: 'request-user' } } } },
        { type: 'event', event: { seq: 3, type: 'assistant/message', time: 2, data: { message: { content: [{ type: 'reasoning', text: '思考 /Users/alice/reason AGT-005 https://example.org/AGT-005?code=D04-05#A3' }, { type: 'text', text: generated }] } } } },
        { type: 'event', event: { seq: 4, type: 'tool/call', time: 3, data: { turn: 1, step: 1, callId: 'call-read', name: 'read', arguments: { path: '/Users/alice/keep' } } } },
        { type: 'event', event: { seq: 5, type: 'tool/result', time: 4, data: { turn: 1, step: 1, message: { callId: 'call-read', content: [{ type: 'text', text: '不存在 /Users/alice/result AGT-005 https://example.org/AGT-005?code=D04-05#A3' }], isError: true } } } },
        { type: 'event', event: { seq: 6, type: 'turn/end', time: 5, data: { reason: { kind: 'error', error: { code: 'TRANSPORT', message: '失败 /Users/alice/error AGT-005' } } } } },
      ] } }),
      streamCall: async () => ({ ok: true, result: { records: [] } }),
      ensureMainSession: async () => ({ ok: true, sessionId: 'main-1' }),
      sendToMain: async () => ({ state: 'accepted' }),
      isPaused: () => false,
      now: () => '2026-10-02T00:00:00.000Z',
      nextId: () => 'id-1',
      file,
    })
    const history = await instance.read({ sideChatId: 'side-history' })
    expect(history.state).toBe('read')
    if (history.state !== 'read') return
    expect(history.channel.reply.text).toBe('答复 [REDACTED] [REDACTED] https://example.org/AGT-005?code=D04-05#A3，席位[REDACTED]。')
    expect(history.channel.transcript.map((entry) => [entry.role, entry.text])).toEqual([
      ['assistant', '答复 [REDACTED] [REDACTED] https://example.org/AGT-005?code=D04-05#A3，席位[REDACTED]。'],
    ])
    const turn = history.channel.turns[0]!
    expect(turn.endError).toEqual({ code: 'TRANSPORT', message: '失败 [REDACTED] [REDACTED]' })
    expect(turn.parts).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'user', text: userText, requestId: 'request-user' }),
      expect.objectContaining({ kind: 'reasoning', text: '思考 [REDACTED] [REDACTED] https://example.org/AGT-005?code=D04-05#A3' }),
      expect.objectContaining({ kind: 'text', text: '答复 [REDACTED] [REDACTED] https://example.org/AGT-005?code=D04-05#A3，席位[REDACTED]。' }),
      expect.objectContaining({ kind: 'tool', callId: 'call-read', name: 'read', resultText: '不存在 [REDACTED] [REDACTED] https://example.org/AGT-005?code=D04-05#A3' }),
    ]))
    expect(turn.parts.find((part) => part.kind === 'user')).toMatchObject({ text: userText })
  })

  it('sanitizes the complete final side-chat reply after live deltas before truncation', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-chats-live-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'side-chats.json')
    writeFileSync(file, JSON.stringify({
      'matter:1': [{ sideChatId: 'side-live', sessionId: 'child-live', atSeq: null, createdAt: '2026-10-02T00:00:00.000Z' }],
    }))
    const chunks = ['/Use', 'rs/alice/sec', 'ret AGT-', '005 查看 https://example.test/a，', '席位AGT-', '008。']
    const instance = createSideChats({
      callBridge: async () => ({ ok: true, result: { records: [] } }),
      streamCall: async (_ep, _payload, onFrame) => {
        onFrame({ type: 'event', event: { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } } })
        for (const [index, text] of chunks.entries()) {
          onFrame({ type: 'assistant-stream', index, chunk: { type: 'text-delta', text } })
        }
        return { ok: true, result: { frames: chunks.length + 1 } }
      },
      ensureMainSession: async () => ({ ok: true, sessionId: 'main-1' }),
      sendToMain: async () => ({ state: 'accepted' }),
      isPaused: () => false,
      now: () => '2026-10-02T00:00:00.000Z',
      nextId: () => 'id-1',
      file,
    })
    const result = await instance.read({ sideChatId: 'side-live' })
    expect(result).toMatchObject({ state: 'read', channel: { execution: 'executing', reply: { text: '[REDACTED] [REDACTED] 查看 https://example.test/a，席位[REDACTED]。' } } })
    if (result.state !== 'read') return
    const part = result.channel.turns[0]?.parts.find((item) => item.kind === 'text')
    expect(part?.text).toBe('[REDACTED] [REDACTED] 查看 https://example.test/a，席位[REDACTED]。')
  })

  it('surfaces live assistant-stream partial tokens during executing side-chat turns and exposes sessionIds()', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-chats-stream-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'side-chats.json')
    writeFileSync(file, JSON.stringify({
      'matter:1': [{ sideChatId: 'side-live', sessionId: 'child-live', atSeq: null, createdAt: '2026-10-02T00:00:00.000Z' }],
    }))
    const instance = createSideChats({
      callBridge: async () => ({ ok: true, result: { records: [] } }),
      streamCall: async (_ep, _payload, onFrame) => {
        onFrame({ type: 'event', event: { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } } })
        onFrame({ type: 'assistant-stream', index: 0, chunk: { type: 'text-delta', text: '实时分段' } })
        onFrame({ type: 'assistant-stream', index: 1, chunk: { type: 'text-delta', text: '响应内容' } })
        return { ok: true, result: { frames: 3 } }
      },
      ensureMainSession: async () => ({ ok: true, sessionId: 'main-1' }),
      sendToMain: async () => ({ state: 'accepted' }),
      isPaused: () => false,
      now: () => '2026-10-02T00:00:00.000Z',
      nextId: () => 'id-1',
      file,
    })

    const result = await instance.read({ sideChatId: 'side-live' })
    expect(result).toMatchObject({
      state: 'read',
      channel: {
        execution: 'executing',
        reply: { text: '实时分段响应内容', actions: [] },
      },
    })
    if (result.state === 'read') {
      expect(result.channel.turns[0]?.parts.some((p) => p.kind === 'text' && p.text === '实时分段响应内容')).toBe(true)
    }
    expect(instance.sessionIds?.()).toEqual(['child-live'])
  })

  it('handles >512 assistant-stream deltas without breaking side-chat read and clears streamBroken on batch-cap reconcile (P0-1)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sage-side-chats-p01-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    const file = join(dir, 'side-chats.json')
    writeFileSync(file, JSON.stringify({
      'matter:1': [
        { sideChatId: 'side-many', sessionId: 'child-many', atSeq: null, createdAt: '2026-10-02T00:00:00.000Z' },
        { sideChatId: 'side-ovf', sessionId: 'child-ovf', atSeq: null, createdAt: '2026-10-02T00:00:00.000Z' },
      ],
    }))
    const instance = createSideChats({
      callBridge: async () => ({ ok: true, result: { records: [{ type: 'event', event: { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } } }], hasMore: false } }),
      streamCall: async (_ep, payload, onFrame) => {
        const sid = (payload[0] as { sessionId: string }).sessionId
        if (sid === 'child-ovf') return { ok: false, code: 'bridge-stream-overflow' }
        onFrame({ type: 'event', event: { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } } })
        for (let i = 0; i < 600; i += 1) {
          if (!onFrame({ type: 'assistant-stream', index: i, chunk: { type: 'text-delta', text: 'x' } })) {
            return { ok: false, code: 'bridge-stream-closed' }
          }
        }
        return { ok: true, result: { frames: 1 } }
      },
      ensureMainSession: async () => ({ ok: true, sessionId: 'main-1' }),
      sendToMain: async () => ({ state: 'accepted' }),
      isPaused: () => false,
      now: () => '2026-10-02T00:00:00.000Z',
      nextId: () => 'id-1',
      file,
    })

    const many = await instance.read({ sideChatId: 'side-many' })
    expect(many).toMatchObject({ state: 'read', channel: { streamBroken: false, reply: { text: 'x'.repeat(600) } } })
    const ovf = await instance.read({ sideChatId: 'side-ovf' })
    expect(ovf).toMatchObject({ state: 'read', channel: { streamBroken: false, reconciled: true, code: null } })
  })
})
