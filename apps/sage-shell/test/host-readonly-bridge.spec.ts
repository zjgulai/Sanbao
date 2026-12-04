import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }))

vi.mock('node:child_process', () => ({ spawn: spawnMock }))

import { ShellHostProcess } from '../src/main/runtime/host-process.js'
import {
  SHELL_HOST_PROTOCOL_VERSION,
  isHostCommand,
  isHostEvent,
} from '../src/protocol.js'
import type { HostRuntime } from '../src/main/runtime/runtime.js'

class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough()
  readonly stderr = new PassThrough()
  readonly requestPipe = new PassThrough()
  readonly responsePipe = new PassThrough()
  readonly stdio = [null, this.stdout, this.stderr, this.requestPipe, this.responsePipe]
  connected = true
  readonly send = vi.fn()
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

function bridgeFrames(child: FakeChild): Record<string, unknown>[] {
  return child.send.mock.calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === 'bridge-call')
}

describe('main-side read-only bridge', () => {
  beforeEach(() => {
    spawnMock.mockReset()
  })

  it('refuses before the transport when the Host has not booted', async () => {
    const { child, host } = createHost()
    await expect(host.bridgeCall('settings/describe')).rejects.toMatchObject({ code: 'bridge-host-not-ready' })
    expect(child.send).not.toHaveBeenCalled()
  })

  it('refuses a call whenever the Host is no longer the live generation, even though the child object still exists', async () => {
    // A booted child is not the same thing as an active generation: after an invalidation or a
    // dropped IPC channel the object is still around, and a read-only call must not be sent into it.
    const invalidated = await startReady()
    invalidated.child.emit('message', { type: 'runtime-invalidated' })
    await expect(invalidated.host.bridgeCall('settings/describe')).rejects.toMatchObject({ code: 'bridge-host-not-ready' })
    expect(invalidated.child.send).not.toHaveBeenCalled()

    const disconnected = await startReady()
    disconnected.child.connected = false
    await expect(disconnected.host.bridgeCall('settings/describe')).rejects.toMatchObject({ code: 'bridge-host-not-ready' })
    expect(disconnected.child.send).not.toHaveBeenCalled()

    await expect(disconnected.host.bridgeCall('secure/read-all')).rejects.toMatchObject({ code: 'bridge-endpoint-unsupported' })
    expect(disconnected.child.send).not.toHaveBeenCalled()
  })

  it('sends exactly one frame that the Host-side validator accepts, and resolves with the answered result', async () => {
    const { child, host } = await startReady()
    const call = host.bridgeCall('settings/describe')

    const frames = bridgeFrames(child)
    expect(frames).toHaveLength(1)
    const frame = frames[0]
    expect(frame).toMatchObject({ type: 'bridge-call', endpoint: 'settings/describe', payload: [] })
    // The producer and the consumer must agree on the same frame shape: what main emits has to pass
    // the validator the Host runs on it, otherwise every call would be refused as an invalid command.
    expect(isHostCommand(frame)).toBe(true)
    expect(typeof frame?.callId).toBe('string')

    const answer = { type: 'bridge-result', callId: frame?.callId, ok: true as const, result: { namespaces: [] } }
    expect(isHostEvent(answer)).toBe(true)
    child.emit('message', answer)
    // ADR-0325: the client resolves the declared ANSWER shape every consumer parses via its
    // `asBridgeAnswer` — a bare `message.result` resolved every request-path reader as
    // 'bridge-answer-unrecognised'.
    await expect(call).resolves.toEqual({ ok: true, result: { namespaces: [] } })
    expect(bridgeFrames(child)).toHaveLength(1)
  })

  it('refuses an endpoint outside the allowlist before touching the transport', async () => {
    const { child, host } = await startReady()
    await expect(host.bridgeCall('session/unsupported')).rejects.toMatchObject({ code: 'bridge-endpoint-unsupported' })
    expect(bridgeFrames(child)).toEqual([])
    expect(child.send).not.toHaveBeenCalled()
  })

  it.each([
    ['disconnect', (child: FakeChild) => { child.connected = false; child.emit('disconnect') }],
    ['exit', (child: FakeChild) => { child.emit('exit', 1) }],
  ])('reports %s during an unanswered call as lost instead of resolving', async (_reason, trigger) => {
    const { child, host } = await startReady()
    const call = host.bridgeCall('settings/describe')
    const callId = bridgeFrames(child)[0]?.callId
    trigger(child)
    await expect(call).rejects.toMatchObject({ code: 'bridge-host-lost' })
    child.emit('message', { type: 'bridge-result', callId, ok: true, result: { namespaces: [] } })
    await expect(call).rejects.toMatchObject({ code: 'bridge-host-lost' })
  })

  it('carries a refusal code back instead of a result', async () => {
    const { child, host } = await startReady()
    const call = host.bridgeCall('settings/describe')
    const callId = bridgeFrames(child)[0]?.callId
    child.emit('message', { type: 'bridge-result', callId, ok: false as const, code: 'bridge-provider-unavailable' })
    await expect(call).rejects.toMatchObject({ code: 'bridge-provider-unavailable' })
  })
})

