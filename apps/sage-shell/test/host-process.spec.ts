import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }))

vi.mock('node:child_process', () => ({ spawn: spawnMock }))

import { ShellHostProcess } from '../src/main/runtime/host-process.js'
import { SHELL_HOST_PROTOCOL_VERSION } from '../src/protocol.js'
import type { HostRuntime } from '../src/main/runtime/runtime.js'

class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough()
  readonly stderr = new PassThrough()
  readonly requestPipe = new PassThrough()
  readonly responsePipe = new PassThrough()
  readonly stdio = [null, this.stdout, this.stderr, this.requestPipe, this.responsePipe]
  connected = true
  readonly send = vi.fn((message: unknown) => {
    if ((message as { type?: unknown }).type === 'shutdown') {
      this.connected = false
      queueMicrotask(() => { this.emit('exit', 0) })
    }
  })
  readonly kill = vi.fn()
}

const runtime: HostRuntime = {
  node: '/opt/node',
  entry: '/profile/sage-host/host/index.js',
  sageRoot: '/sage',
  profileDir: '/sage/profiles/sage-dev',
  expectedProfileGeneration: 'sage-dev',
  expectedManifestSha256: 'a'.repeat(64),
  env: {},
}

const ready = {
  type: 'ready' as const,
  protocolVersion: SHELL_HOST_PROTOCOL_VERSION,
  dshVersion: '0.2.1-rc.5',
  profileGeneration: runtime.expectedProfileGeneration,
  manifestSha256: runtime.expectedManifestSha256,
  loaderPhase: 'active' as const,
  runtimeEffective: {
    kind: 'observed' as const,
    defaultPresetId: 'standard',
    presets: [
      { id: 'standard', isDefault: true },
      { id: 'cordis', isDefault: false },
    ],
  },
}

function createHost(): { child: FakeChild; host: ShellHostProcess } {
  const child = new FakeChild()
  spawnMock.mockReturnValueOnce(child)
  return { child, host: new ShellHostProcess(runtime) }
}

async function startReady(): Promise<{ child: FakeChild; host: ShellHostProcess }> {
  const fixture = createHost()
  const started = fixture.host.start()
  fixture.child.emit('message', ready)
  await started
  return fixture
}

beforeEach(() => {
  spawnMock.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ShellHostProcess live snapshot', () => {
  it('uses a main-owned namespaced UUID and publishes an exact frozen active snapshot', async () => {
    const { child, host } = createHost()
    const initial = host.readSnapshot()

    expect(initial).toEqual({
      kind: 'unavailable',
      bootId: expect.stringMatching(/^sage-host:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u),
      runtimeGeneration: 1,
      reason: 'not-ready',
    })
    expect(Object.isFrozen(initial)).toBe(true)

    const started = host.start()
    child.emit('message', ready)
    await expect(started).resolves.toEqual(ready)

    const active = host.readSnapshot()
    expect(active).toEqual({
      kind: 'active',
      bootId: initial.bootId,
      runtimeGeneration: 1,
      activeGeneration: 'sage-dev',
      manifestSha256: 'a'.repeat(64),
      loaderPhase: 'active',
      hostProtocolVersion: '5',
      harnessVersion: '0.2.1-rc.5',
    })
    expect(Object.isFrozen(active)).toBe(true)
    expect(Object.keys(active)).toEqual([
      'kind',
      'bootId',
      'runtimeGeneration',
      'activeGeneration',
      'manifestSha256',
      'loaderPhase',
      'hostProtocolVersion',
      'harnessVersion',
    ])
  })

  it('stores the frozen runtime-effective observation for the live epoch and drops it on invalidation', async () => {
    const { child, host } = await startReady()
    const observation = host.readRuntimeEffective()
    expect(observation).toEqual({
      kind: 'observed',
      defaultPresetId: 'standard',
      presets: [
        { id: 'standard', isDefault: true },
        { id: 'cordis', isDefault: false },
      ],
    })
    expect(Object.isFrozen(observation)).toBe(true)
    const rows = (observation as { presets: readonly unknown[] }).presets
    expect(Object.isFrozen(rows)).toBe(true)
    expect(Object.isFrozen(rows[0])).toBe(true)

    child.emit('message', { type: 'runtime-invalidated' })
    expect(host.readRuntimeEffective()).toBeUndefined()
  })

  it('has no runtime-effective observation before ready', () => {
    const { host } = createHost()
    expect(host.readRuntimeEffective()).toBeUndefined()
  })

  it('binds ready to the expected profile facts and never reuses an invalidated epoch', async () => {
    const { child, host } = createHost()
    const started = host.start()

    child.emit('message', { ...ready, profileGeneration: 'stale-generation' })

    await expect(started).rejects.toThrow(/profile generation/u)
    expect(host.readSnapshot()).toMatchObject({
      kind: 'unavailable',
      runtimeGeneration: 2,
      reason: 'fatal',
    })
    child.emit('message', ready)
    expect(host.readSnapshot()).toMatchObject({
      kind: 'unavailable',
      runtimeGeneration: 2,
      reason: 'fatal',
    })
  })

  it('rejects a ready event bound to a different active-profile manifest', async () => {
    const { child, host } = createHost()
    const started = host.start()

    child.emit('message', { ...ready, manifestSha256: 'b'.repeat(64) })

    await expect(started).rejects.toThrow(/manifest digest/u)
    expect(host.readSnapshot()).toMatchObject({
      kind: 'unavailable',
      runtimeGeneration: 2,
      reason: 'fatal',
    })
  })

  it('rejects invalidation before ready and cannot consume a later ready event', async () => {
    const { child, host } = createHost()
    const started = host.start()

    child.emit('message', { type: 'runtime-invalidated' })

    await expect(started).rejects.toThrow(/invalidated before ready/u)
    const invalidated = host.readSnapshot()
    child.emit('message', ready)
    expect(host.readSnapshot()).toBe(invalidated)
  })

  it('invalidates once and cannot be revived by a late ready or teardown noise', async () => {
    const { child, host } = await startReady()

    child.emit('message', { type: 'runtime-invalidated' })
    const invalidated = host.readSnapshot()
    expect(invalidated).toMatchObject({
      kind: 'unavailable',
      runtimeGeneration: 2,
      reason: 'invalidated',
    })
    expect(Object.isFrozen(invalidated)).toBe(true)

    child.emit('message', ready)
    child.emit('disconnect')
    child.emit('exit', 0)
    expect(host.readSnapshot()).toBe(invalidated)
  })

  it('rejects in-flight bridge calls immediately when post-ready runtime-invalidated arrives', async () => {
    const { child, host } = await startReady()

    const inflight = host.bridgeCall('session/page', [{ sessionId: 's1' }])
    child.emit('message', { type: 'runtime-invalidated' })

    await expect(inflight).rejects.toMatchObject({ code: 'bridge-host-lost' })
    expect(host.readSnapshot()).toMatchObject({
      kind: 'unavailable',
      runtimeGeneration: 2,
      reason: 'invalidated',
    })
  })

  it.each([
    ['fatal', (child: FakeChild) => { child.emit('message', { type: 'fatal', message: 'boom' }) }],
    ['disconnect', (child: FakeChild) => { child.connected = false; child.emit('disconnect') }],
    ['exit', (child: FakeChild) => { child.emit('exit', 1) }],
  ] as const)('marks a ready child unavailable on %s', async (reason, trigger) => {
    const { child, host } = await startReady()

    trigger(child)

    expect(host.readSnapshot()).toMatchObject({
      kind: 'unavailable',
      runtimeGeneration: 2,
      reason,
    })
  })

  it('marks stop unavailable synchronously and keeps that state after child exit', async () => {
    const { host } = await startReady()

    const stopped = host.stop()
    const snapshot = host.readSnapshot()
    expect(snapshot).toMatchObject({
      kind: 'unavailable',
      runtimeGeneration: 2,
      reason: 'stopped',
    })
    await stopped
    expect(host.readSnapshot()).toBe(snapshot)
  })

  it('cannot spawn a new child after stop made the lifecycle terminal', async () => {
    const { host } = createHost()

    await host.stop()

    await expect(host.start()).rejects.toThrow(/cannot be reused/u)
    expect(spawnMock).not.toHaveBeenCalled()
    expect(host.readSnapshot()).toMatchObject({
      kind: 'unavailable',
      runtimeGeneration: 2,
      reason: 'stopped',
    })
  })
})

function lastBridgeCallId(child: FakeChild, endpoint: string): string {
  for (const [message] of [...child.send.mock.calls].reverse()) {
    const record = message as { type?: unknown; endpoint?: unknown; callId?: unknown }
    if (record.type === 'bridge-call' && record.endpoint === endpoint && typeof record.callId === 'string') {
      return record.callId
    }
  }
  throw new Error(`missing bridge-call for ${endpoint}`)
}

describe('ShellHostProcess bridgeStream inter-frame idle timeout', () => {
  it('keeps a >10s stream alive when frames arrive within the idle window', async () => {
    vi.useFakeTimers()
    const { child, host } = await startReady()
    const frames: unknown[] = []
    const stream = host.bridgeStream('session/follow', [{ sessionId: 's1' }], (frame) => frames.push(frame))
    const callId = lastBridgeCallId(child, 'session/follow')

    await vi.advanceTimersByTimeAsync(9_000)
    child.emit('message', { type: 'bridge-frame', callId, seq: 0, frame: { n: 1 } })
    await vi.advanceTimersByTimeAsync(9_000)
    child.emit('message', { type: 'bridge-frame', callId, seq: 1, frame: { n: 2 } })
    await vi.advanceTimersByTimeAsync(9_000)
    // Total elapsed is 27s (well past the old fixed 10s cap), yet the stream is still live.
    child.emit('message', { type: 'bridge-result', callId, ok: true, result: { done: true } })

    await expect(stream).resolves.toEqual({ ok: true, result: { done: true } })
    expect(frames).toEqual([{ n: 1 }, { n: 2 }])
  })

  it('rejects with bridge-result-unknown only after a full 10s idle gap', async () => {
    vi.useFakeTimers()
    const { host } = await startReady()
    const stream = host.bridgeStream('session/follow', [{ sessionId: 's1' }], () => {})
    const rejection = expect(stream).rejects.toMatchObject({
      code: 'bridge-result-unknown',
      message: expect.stringMatching(/idle timeout/u),
    })
    await vi.advanceTimersByTimeAsync(9_999)
    await vi.advanceTimersByTimeAsync(2)
    await rejection
  })

  it('D95-05: applies 30s timeout to session/workspace bridge calls instead of 10s read timeout', async () => {
    vi.useFakeTimers()
    const { host } = await startReady()
    const call = host.bridgeCall('session/prompt', [{ requestId: 'r1', sessionId: 's1', mode: 'queue', text: 'hi' }])
    let settled = false
    const rejection = call.then(
      () => { settled = true },
      (error: unknown) => { settled = true; return error },
    )
    await vi.advanceTimersByTimeAsync(10_005)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(20_000)
    await expect(rejection).resolves.toMatchObject({ code: 'bridge-result-unknown' })
  })

  it('notifies unavailable listeners with stopped vs unexpected reasons', async () => {
    const first = await startReady()
    const reasons: string[] = []
    first.host.onUnavailable((reason) => reasons.push(reason))
    first.child.emit('exit', 1)
    expect(reasons).toEqual(['exit'])

    const second = await startReady()
    const stopReasons: string[] = []
    second.host.onUnavailable((reason) => stopReasons.push(reason))
    await second.host.stop()
    expect(stopReasons).toEqual(['stopped'])
  })
})
