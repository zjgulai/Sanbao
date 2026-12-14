import { describe, expect, it, vi } from 'vitest'

import { resolveBridgeStreamCall } from '../src/host/bridge-endpoints.js'
import { createSessionUxWiring } from '../src/main/session/session-ux-wiring.js'
import { createPowerBlockerRuntime } from '../src/main/runtime/power-blocker-runtime.js'

function makePowerPort() {
  const active = new Set<number>()
  let nextId = 1
  return {
    active,
    start: vi.fn((_type: 'prevent-app-suspension') => {
      const id = nextId++
      active.add(id)
      return id
    }),
    stop: vi.fn((id: number) => { active.delete(id) }),
    isStarted: vi.fn((id: number) => active.has(id)),
  }
}

describe('T4-1: TurnMux backpressure on real session/follow and main SSE stream', () => {
  it('holds the 4MB credit window on session/follow until async delivery resolves, preserves order, and stops on async false', async () => {
    const total = 20
    const frameBytes = 512 * 1024
    const bigText = 'a'.repeat(frameBytes)
    const frames = Array.from({ length: total }, (_, index) => ({
      type: 'assistant-stream',
      seq: index,
      frame: { index, text: bigText },
    }))
    let aborted = false
    const ctx = {
      get: (name: string) => name === 'sessionController'
        ? {
            follow: (_input: unknown, signal: AbortSignal) => {
              signal.addEventListener('abort', () => { aborted = true }, { once: true })
              return (async function* () {
                for (const frame of frames) yield frame
              })()
            },
          }
        : undefined,
    }
    const arrivals: number[] = []
    const gates: Array<() => void> = []
    const pending = resolveBridgeStreamCall(
      ctx,
      'session/follow',
      [{ sessionId: 'session-1' }],
      (frame) => {
        arrivals.push((frame as { readonly seq: number }).seq)
        return new Promise<boolean>((resolve) => {
          gates.push(() => resolve(true))
        })
      },
      5_000,
    )

    await new Promise((resolve) => setTimeout(resolve, 25))
    // 8 * 512KB fills the 4MB window; the 9th frame must wait for an ack.
    expect(arrivals).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(aborted).toBe(false)

    const settled = pending.then((value) => ({ done: true as const, value }))
    let outcome: unknown
    for (let guard = 0; guard < 200; guard += 1) {
      while (gates.length > 0) gates.shift()!()
      const raced = await Promise.race([
        settled,
        new Promise<{ readonly done: false }>((resolve) => { setTimeout(() => resolve({ done: false }), 5) }),
      ])
      if (raced.done) {
        outcome = raced.value
        break
      }
    }
    expect(outcome).toEqual({ ok: true, result: { frames: total } })
    expect(arrivals).toEqual(Array.from({ length: total }, (_, index) => index))
    expect(aborted).toBe(true)

    const smallFrames = [0, 1, 2].map((seq) => ({ type: 'assistant-stream', seq, frame: { seq } }))
    const closedArrivals: number[] = []
    const closedOutcome = await resolveBridgeStreamCall(
      {
        get: (name: string) => name === 'sessionController'
          ? { follow: () => (async function* () { for (const f of smallFrames) yield f })() }
          : undefined,
      },
      'session/follow',
      [{ sessionId: 'session-2' }],
      (frame) => {
        closedArrivals.push((frame as { readonly seq: number }).seq)
        return Promise.resolve(false)
      },
      1_000,
    )
    expect(closedOutcome).toEqual({ ok: false, code: 'bridge-stream-closed' })
    expect(closedArrivals).toEqual([0])
  })

  it('drains an ordered SSE burst larger than 4MB through the main sessionStream TurnMux window and closes only after drain', async () => {
    const chunks = Array.from({ length: 24 }, (_, index) => `chunk-${String(index)}-${'x'.repeat(256 * 1024)}`)
    const wiring = createSessionUxWiring({
      scopedMatterRef: () => 'matter-1',
      sessionChannel: {
        followLive: async (input) => {
          input.onTurnActive?.(true)
          for (const text of chunks) input.onDelta(text)
          input.onTurnActive?.(false)
        },
        read: async () => { throw new Error('not called') },
      },
      callBridge: async () => ({ ok: true, result: {} }),
      scratchDir: '/tmp/unused',
      readPromptSuggestionsEnabled: () => false,
      nextId: () => 'stream-1',
      powerBlockerPort: makePowerPort(),
    })
    const response = await wiring.sessionStream()
    expect(response.status).toBe(200)
    expect(wiring.activeStreamCount()).toBe(1)
    const text = await response.text()
    for (const index of [0, 1, 12, 23]) {
      expect(text).toContain(`data: {"text":"chunk-${String(index)}-`)
    }
    expect(text.indexOf('chunk-0-')).toBeLessThan(text.indexOf('chunk-23-'))
    expect(wiring.activeStreamCount()).toBe(0)
    expect(wiring.activePowerLeaseCount()).toBe(0)
  })

  it('acquires a power lease on turn activity and releases it on turn end, cancellation, or abortAllStreams', async () => {
    const port = makePowerPort()
    let releaseFollow: (() => void) | null = null
    let followSignal: AbortSignal | null = null
    const wiring = createSessionUxWiring({
      scopedMatterRef: () => 'matter-1',
      sessionChannel: {
        followLive: async (input) => {
          followSignal = input.signal
          input.onTurnActive?.(true)
          input.onHint?.({ event: 'tool', callId: 'c1', name: 'read_file', state: 'running' })
          await new Promise<void>((resolve) => { releaseFollow = resolve })
          input.onTurnActive?.(false)
          input.onDelta('done')
        },
        read: async () => { throw new Error('not called') },
      },
      callBridge: async () => ({ ok: true, result: {} }),
      scratchDir: '/tmp/unused',
      readPromptSuggestionsEnabled: () => false,
      nextId: () => 'lease-stream',
      powerBlockerPort: port,
    })

    const first = await wiring.sessionStream()
    expect(port.active.size).toBe(1)
    expect(wiring.activePowerLeaseCount()).toBe(1)
    const textPromise = first.text()
    releaseFollow!()
    const text = await textPromise
    expect(text).toContain('done')
    expect(port.active.size).toBe(0)
    expect(wiring.activePowerLeaseCount()).toBe(0)
    expect(wiring.activeStreamCount()).toBe(0)

    let cancelledSignal: AbortSignal | null = null
    const cancelWiring = createSessionUxWiring({
      scopedMatterRef: () => 'matter-1',
      sessionChannel: {
        followLive: async (input) => {
          cancelledSignal = input.signal
          input.onTurnActive?.(true)
          await new Promise<void>((resolve) => {
            if (input.signal.aborted) { resolve(); return }
            input.signal.addEventListener('abort', () => resolve(), { once: true })
          })
        },
        read: async () => { throw new Error('not called') },
      },
      callBridge: async () => ({ ok: true, result: {} }),
      scratchDir: '/tmp/unused',
      readPromptSuggestionsEnabled: () => false,
      nextId: () => 'cancel-stream',
      powerBlockerPort: port,
    })
    const second = await cancelWiring.sessionStream()
    expect(port.active.size).toBe(1)
    await second.body!.cancel()
    expect(cancelledSignal!.aborted).toBe(true)
    expect(followSignal).not.toBeNull()
    expect(port.active.size).toBe(0)
    expect(cancelWiring.activeStreamCount()).toBe(0)

    const abortWiring = createSessionUxWiring({
      scopedMatterRef: () => 'matter-1',
      sessionChannel: {
        followLive: async (input) => {
          input.onTurnActive?.(true)
          await new Promise<void>((resolve) => {
            input.signal.addEventListener('abort', () => resolve(), { once: true })
          })
        },
        read: async () => { throw new Error('not called') },
      },
      callBridge: async () => ({ ok: true, result: {} }),
      scratchDir: '/tmp/unused',
      readPromptSuggestionsEnabled: () => false,
      nextId: () => 'abort-stream',
      powerBlockerPort: port,
    })
    await abortWiring.sessionStream()
    expect(port.active.size).toBe(1)
    abortWiring.abortAllStreams()
    expect(port.active.size).toBe(0)
    expect(abortWiring.activePowerLeaseCount()).toBe(0)
  })
})

describe('T4-2: power-blocker runtime lease semantics', () => {
  it('ref-counts per key, keeps duplicate releases idempotent, releases on TTL, and releases all on teardown', async () => {
    const port = makePowerPort()
    const runtime = createPowerBlockerRuntime(port)
    const a = runtime.acquire('turn-1', { reason: 'turn' })
    const b = runtime.acquire('turn-1', { reason: 'turn' })
    expect(runtime.activeCount()).toBe(1)
    expect(port.active.size).toBe(1)
    a.release()
    a.release()
    expect(runtime.isHeld('turn-1')).toBe(true)
    expect(runtime.activeCount()).toBe(1)
    b.release()
    expect(runtime.isHeld('turn-1')).toBe(false)
    expect(runtime.activeCount()).toBe(0)
    expect(port.active.size).toBe(0)

    runtime.acquire('async-job', { reason: 'async', ttlMs: 20 })
    expect(port.active.size).toBe(1)
    await new Promise((resolve) => setTimeout(resolve, 45))
    expect(runtime.isHeld('async-job')).toBe(false)
    expect(port.active.size).toBe(0)

    runtime.acquire('turn-2')
    runtime.acquire('turn-3')
    expect(runtime.activeCount()).toBe(2)
    runtime.releaseAll()
    expect(runtime.activeCount()).toBe(0)
    expect(port.active.size).toBe(0)
  })
})
