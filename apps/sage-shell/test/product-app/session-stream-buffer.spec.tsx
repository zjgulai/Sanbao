/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { classifyDesktopState, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import { useDesktopSession } from '../../src/product/app/desktop/session/session-controller.js'
import {
  STREAM_SETTLING_TIMEOUT_MS,
  createSessionStreamBuffer,
  type SessionStreamBufferSnapshot,
} from '../../src/product/app/desktop/session/session-stream-buffer.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

const cleanups: Array<() => void> = []

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function makeRead(overrides: {
  matterRef?: string
  execution?: 'idle' | 'executing'
  lastTurnEnd?: string | null
  streamBroken?: boolean
  paused?: boolean
  messages?: readonly { role: 'user' | 'assistant'; text: string; source: 'history'; at: string; attachments: readonly [] }[]
} = {}): DesktopRead {
  const payload = desktopSessionPayload()
  return classifyDesktopState({
    ...payload,
    activeContext: { ...payload.activeContext, matterId: overrides.matterRef ?? payload.activeContext.matterId },
    matter: {
      ...payload.matter,
      matter: { ...payload.matter.matter, matterId: overrides.matterRef ?? payload.matter.matter.matterId },
    },
    matterLinks: {
      ...payload.matterLinks,
      links: payload.matterLinks.links.map((link) => ({ ...link, matterRef: overrides.matterRef ?? link.matterRef })),
    },
    runMonitor: { ...payload.runMonitor, matterRef: overrides.matterRef ?? payload.runMonitor.matterRef },
    sessionChannel: {
      ...payload.sessionChannel,
      execution: overrides.execution ?? 'idle',
      lastTurnEnd: overrides.lastTurnEnd === undefined ? payload.sessionChannel.lastTurnEnd : overrides.lastTurnEnd,
      streamBroken: overrides.streamBroken ?? false,
      paused: overrides.paused ?? false,
      ...(overrides.messages === undefined ? {} : { transcript: overrides.messages }),
    },
  })
}

describe('CUX-02 createSessionStreamBuffer (pure state + rAF batching)', () => {
  it('coalesces 10 synchronous text/reasoning chunks per frame and schedules 0 frames when idle', () => {
    const updates: SessionStreamBufferSnapshot[] = []
    let frameSeq = 0
    const queued = new Map<number, () => void>()
    const canceled: number[] = []
    const requestFrame = vi.fn((cb: () => void) => {
      const id = ++frameSeq
      queued.set(id, cb)
      return id
    })
    const cancelFrame = vi.fn((id: number) => {
      canceled.push(id)
      queued.delete(id)
    })

    const buffer = createSessionStreamBuffer({
      onChange: (snap) => { updates.push(snap) },
      requestFrame,
      cancelFrame,
    })

    buffer.pushText('ignored-while-idle')
    expect(requestFrame).toHaveBeenCalledTimes(0)
    expect(updates).toHaveLength(0)

    buffer.start('matter:one')
    expect(updates.at(-1)).toMatchObject({ phase: 'thinking', text: '', matterRef: 'matter:one' })
    const commitsBeforeChunks = updates.length

    for (let i = 0; i < 10; i += 1) {
      buffer.pushText(`chunk-${String(i)} `)
      buffer.pushReasoning(`step-${String(i)};`, 0)
    }
    expect(requestFrame).toHaveBeenCalledTimes(1)
    expect(updates).toHaveLength(commitsBeforeChunks)

    queued.get(1)?.()
    expect(updates).toHaveLength(commitsBeforeChunks + 1)
    expect(updates.at(-1)).toMatchObject({
      phase: 'streaming',
      text: 'chunk-0 chunk-1 chunk-2 chunk-3 chunk-4 chunk-5 chunk-6 chunk-7 chunk-8 chunk-9 ',
      reasoning: [{ index: 0, text: 'step-0;step-1;step-2;step-3;step-4;step-5;step-6;step-7;step-8;step-9;' }],
    })

    buffer.dispose()
    expect(canceled).toEqual([])
  })

  it('flushes trailing frame on enterSettling, preserves text across settling, and clears on 4,000ms timeout', () => {
    vi.useFakeTimers()
    const updates: SessionStreamBufferSnapshot[] = []
    let frameSeq = 0
    const cancelFrame = vi.fn()
    const requestFrame = vi.fn(() => ++frameSeq)
    const onTimeout = vi.fn()

    const buffer = createSessionStreamBuffer({
      onChange: (snap) => { updates.push(snap) },
      requestFrame,
      cancelFrame,
    })

    buffer.start('matter:one')
    buffer.pushText('最后一句尚未合批')
    expect(requestFrame).toHaveBeenCalledTimes(1)

    expect(buffer.enterSettling(onTimeout)).toBe(true)
    expect(cancelFrame).toHaveBeenCalledWith(1)
    expect(buffer.snapshot()).toMatchObject({ phase: 'settling', text: '最后一句尚未合批' })

    vi.advanceTimersByTime(STREAM_SETTLING_TIMEOUT_MS - 1)
    expect(buffer.snapshot().phase).toBe('settling')
    expect(onTimeout).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(onTimeout).toHaveBeenCalledTimes(1)
    expect(buffer.snapshot()).toMatchObject({ phase: 'idle', text: null, reasoning: [] })
  })

  it('clears cleanly on settled durable projection, matter switch, streamBroken, or paused', () => {
    const buffer = createSessionStreamBuffer({ onChange: () => {} })

    buffer.start('matter:a')
    buffer.pushText('正文')
    buffer.enterSettling()
    buffer.reconcileDurable({ matterRef: 'matter:a', execution: 'idle', streamBroken: false, paused: false, hasSettledTurn: true })
    expect(buffer.snapshot()).toMatchObject({ phase: 'durable', text: null })

    buffer.start('matter:a')
    buffer.reconcileDurable({ matterRef: 'matter:b', execution: 'executing', streamBroken: false, paused: false, hasSettledTurn: false })
    expect(buffer.snapshot()).toMatchObject({ phase: 'idle', text: null })

    buffer.start('matter:a')
    buffer.reconcileDurable({ matterRef: 'matter:a', execution: 'executing', streamBroken: true, paused: false, hasSettledTurn: false })
    expect(buffer.snapshot()).toMatchObject({ phase: 'idle', text: null })

    buffer.start('matter:a')
    buffer.reconcileDurable({ matterRef: 'matter:a', execution: 'idle', streamBroken: false, paused: true, hasSettledTurn: false })
    expect(buffer.snapshot()).toMatchObject({ phase: 'durable', text: null })
  })
})

describe('CUX-02 useDesktopSession Settling Bridge integration', () => {
  function mountController(readState: () => Promise<DesktopRead>) {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    let latest!: ReturnType<typeof useDesktopSession>
    function Probe() {
      latest = useDesktopSession(readState)
      return null
    }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => { root.render(createElement(Probe)) })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })
    return { get: () => latest }
  }

  it('bridges stream EOF smoothly until durable poll lands, ignores stale Turn-1 lastTurnEnd on Turn 2, and cleans up on withdraw / 4s timeout', async () => {
    vi.useFakeTimers()
    const encoder = new TextEncoder()
    let streamBody!: ReadableStreamDefaultController<Uint8Array>
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/.sage/session/stream') {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { streamBody = controller },
        }), { headers: { 'content-type': 'text/event-stream' } })
      }
      return Response.json({ state: 'ok' })
    }))

    // Turn 2 starts while Turn 1 left lastTurnEnd === 'completed' in projection.
    let current = makeRead({ matterRef: 'matter:one', execution: 'executing', lastTurnEnd: 'completed' })
    const readState = vi.fn(async () => current)
    const { get } = mountController(readState)

    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(get().streamPhase).toBe('thinking')

    await act(async () => {
      streamBody.enqueue(encoder.encode('data: {"text":"第二轮流式输出"}\n\n'))
      await vi.advanceTimersByTimeAsync(20)
    })
    expect(get().streamPhase).toBe('streaming')
    expect(get().streamingText).toBe('第二轮流式输出')

    // Stream closes while projection STILL matches Turn-1 baseline (even if execution flips idle momentarily without new turn content).
    current = makeRead({ matterRef: 'matter:one', execution: 'idle', lastTurnEnd: 'completed' })
    await act(async () => { streamBody.close() })
    expect(get().streamPhase).toBe('settling')
    expect(get().streamingText).toBe('第二轮流式输出')

    // Next read delivers the new Turn-2 assistant reply -> seamless swap to 'durable'.
    current = makeRead({
      matterRef: 'matter:one',
      execution: 'idle',
      lastTurnEnd: 'completed',
      messages: [
        { role: 'user', text: '实际问题', source: 'history', at: '2026-10-05T00:00:00Z', attachments: [] },
        { role: 'assistant', text: '第二轮流式输出\n补充完成', source: 'history', at: '2026-10-05T00:00:05Z', attachments: [] },
      ],
    })
    act(() => { get().refreshNow() })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(get().streamPhase).toBe('durable')
    expect(get().streamingText).toBeNull()

    // Start another executing turn, close stream without durable update -> 4,000ms fallback clears stale settling buffer.
    current = makeRead({ matterRef: 'matter:one', execution: 'executing', lastTurnEnd: null })
    act(() => { get().refreshNow() })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    await act(async () => {
      streamBody.enqueue(encoder.encode('data: {"text":"待超时清理内容"}\n\n'))
      await vi.advanceTimersByTimeAsync(20)
      streamBody.close()
    })
    expect(get().streamPhase).toBe('settling')
    expect(get().streamingText).toBe('待超时清理内容')

    await act(async () => { await vi.advanceTimersByTimeAsync(STREAM_SETTLING_TIMEOUT_MS + 5) })
    expect(get().streamPhase).toBe('idle')
    expect(get().streamingText).toBeNull()

    // Withdraw clears live buffer immediately (transition idle -> executing so stream re-subscribes).
    current = makeRead({ matterRef: 'matter:one', execution: 'idle', lastTurnEnd: 'completed' })
    act(() => { get().refreshNow() })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    current = makeRead({ matterRef: 'matter:one', execution: 'executing', lastTurnEnd: null })
    act(() => { get().refreshNow() })
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    await act(async () => {
      streamBody.enqueue(encoder.encode('data: {"text":"退出前内容"}\n\n'))
      await vi.advanceTimersByTimeAsync(20)
    })
    expect(get().streamingText).toBe('退出前内容')
    act(() => { get().withdraw() })
    expect(get().streamPhase).toBe('idle')
    expect(get().streamingText).toBeNull()
  })

  it('tolerates minimal test-double sessions omitting turns array without throwing', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
    const minimalExecuting = makeRead({ matterRef: 'matter:one', execution: 'executing', lastTurnEnd: null })
    if (minimalExecuting.kind === 'read' && minimalExecuting.session !== undefined) {
      delete (minimalExecuting.session as { turns?: unknown }).turns
    }
    const { get } = mountController(async () => minimalExecuting)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(get().session?.execution).toBe('executing')
    expect(get().streamPhase).toBe('idle')
  })
})
