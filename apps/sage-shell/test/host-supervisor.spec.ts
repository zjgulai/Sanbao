import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }))
vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return { ...actual, spawn: spawnMock }
})

import {
  createHostSupervisor,
  defaultRevalidateHostRestart,
} from '../src/main/runtime/host-supervisor.js'
import { SHELL_HOST_PROTOCOL_VERSION } from '../src/protocol.js'
import { ROOT_LOCK_FILE, acquireRootLock } from '../src/main/shell/root-lock.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'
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
    presets: [{ id: 'standard', isDefault: true }],
  },
}

const tempDirs: string[] = []

function makePaths() {
  const base = mkdtempSync(join(tmpdir(), 'sage-host-supervisor-'))
  tempDirs.push(base)
  const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
  ensureSageDirectoriesSync(paths)
  return paths
}

function makeSupervisor(overrides: Partial<Parameters<typeof createHostSupervisor>[0]> = {}) {
  const paths = overrides.paths ?? makePaths()
  const revalidate = vi.fn(async () => ({ ok: true as const, runtime }))
  const supervisor = createHostSupervisor({
    paths,
    runtime,
    readyTimeoutMs: 1_000,
    fetchDeadlineMs: 500,
    restartBaseDelayMs: 100,
    restartMaxDelayMs: 1_000,
    revalidate,
    ...overrides,
  })
  return { supervisor, revalidate, paths }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

function lastCallId(child: FakeChild, endpoint: string): string {
  for (const [message] of [...child.send.mock.calls].reverse()) {
    const record = message as { type?: unknown; endpoint?: unknown; callId?: unknown }
    if (record.type === 'bridge-call' && record.endpoint === endpoint && typeof record.callId === 'string') {
      return record.callId
    }
  }
  throw new Error(`missing bridge-call for ${endpoint}`)
}

beforeEach(() => {
  spawnMock.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('SANBAO-06 HostSupervisor', () => {
  it('rejects startup after readyTimeout and stops the hanging child', async () => {
    vi.useFakeTimers()
    const child = new FakeChild()
    spawnMock.mockReturnValueOnce(child)
    const { supervisor } = makeSupervisor()
    const started = supervisor.start()
    const rejection = expect(started).rejects.toMatchObject({ code: 'host-ready-timeout' })
    await vi.advanceTimersByTimeAsync(1_000)
    await rejection
    expect(spawnMock).toHaveBeenCalledTimes(1)
    expect(child.send).toHaveBeenCalledWith(expect.objectContaining({ type: 'shutdown' }))
  })

  it('auto-restarts on unexpected exit after exponential backoff and revalidating root-lock/generation', async () => {
    vi.useFakeTimers()
    const child1 = new FakeChild()
    const child2 = new FakeChild()
    spawnMock.mockReturnValueOnce(child1).mockReturnValueOnce(child2)
    const { supervisor, revalidate } = makeSupervisor()

    const started = supervisor.start()
    child1.emit('message', ready)
    await started
    expect(supervisor.readStatus()).toMatchObject({ state: 'running', epoch: 1, restartAttempts: 0 })

    child1.emit('exit', 1)
    expect(supervisor.readStatus()).toMatchObject({
      state: 'restarting',
      restartAttempts: 1,
      lastRestartDelayMs: 100,
    })
    await vi.advanceTimersByTimeAsync(99)
    expect(spawnMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await flushMicrotasks()
    expect(revalidate).toHaveBeenCalledTimes(1)
    expect(spawnMock).toHaveBeenCalledTimes(2)

    child2.emit('message', ready)
    await flushMicrotasks()
    expect(supervisor.readStatus()).toMatchObject({ state: 'running', epoch: 2, restartAttempts: 0 })

    const call = supervisor.bridgeCall('settings/describe')
    await flushMicrotasks()
    const callId = lastCallId(child2, 'settings/describe')
    child2.emit('message', { type: 'bridge-result', callId, ok: true, result: { ok: true } })
    await expect(call).resolves.toEqual({ ok: true, result: { ok: true } })
  })

  it('doubles the restart delay when a restart attempt fails before ready', async () => {
    vi.useFakeTimers()
    const child1 = new FakeChild()
    const child2 = new FakeChild()
    const child3 = new FakeChild()
    spawnMock.mockReturnValueOnce(child1).mockReturnValueOnce(child2).mockReturnValueOnce(child3)
    const { supervisor } = makeSupervisor()

    const started = supervisor.start()
    child1.emit('message', ready)
    await started

    child1.emit('exit', 1)
    await vi.advanceTimersByTimeAsync(100)
    await flushMicrotasks()
    expect(spawnMock).toHaveBeenCalledTimes(2)
    expect(supervisor.readStatus().restartAttempts).toBe(1)

    // Second host fails before ready -> next attempt backs off to 200ms.
    child2.emit('message', { type: 'fatal', message: 'boom' })
    await flushMicrotasks()
    expect(supervisor.readStatus()).toMatchObject({
      state: 'restarting',
      restartAttempts: 2,
      lastRestartDelayMs: 200,
    })
    await vi.advanceTimersByTimeAsync(200)
    await flushMicrotasks()
    expect(spawnMock).toHaveBeenCalledTimes(3)
    child3.emit('message', ready)
    await flushMicrotasks()
    expect(supervisor.readStatus()).toMatchObject({ state: 'running', epoch: 3, restartAttempts: 0 })
  })

  it('does not restart after an intentional stop()', async () => {
    vi.useFakeTimers()
    const child = new FakeChild()
    spawnMock.mockReturnValueOnce(child)
    const { supervisor, revalidate } = makeSupervisor()
    const started = supervisor.start()
    child.emit('message', ready)
    await started

    await supervisor.stop()
    expect(supervisor.readStatus().state).toBe('stopped')
    await vi.advanceTimersByTimeAsync(10_000)
    await flushMicrotasks()
    expect(spawnMock).toHaveBeenCalledTimes(1)
    expect(revalidate).not.toHaveBeenCalled()
    await expect(supervisor.bridgeCall('settings/describe')).rejects.toMatchObject({ code: 'host-stopped' })
  })

  it('refuses restart when root-lock/generation revalidation fails', async () => {
    vi.useFakeTimers()
    const child = new FakeChild()
    spawnMock.mockReturnValueOnce(child)
    const { supervisor } = makeSupervisor({
      revalidate: async () => ({ ok: false as const, code: 'root-lock-not-owned' }),
    })
    const started = supervisor.start()
    child.emit('message', ready)
    await started

    child.emit('exit', 1)
    await vi.advanceTimersByTimeAsync(100)
    await flushMicrotasks()
    expect(spawnMock).toHaveBeenCalledTimes(1)
    expect(supervisor.readStatus()).toMatchObject({
      state: 'refused',
      lastErrorCode: 'root-lock-not-owned',
    })
  })

  it('enforces a deadline on ordinary fetch and aborts the in-flight request', async () => {
    vi.useFakeTimers()
    const child = new FakeChild()
    spawnMock.mockReturnValueOnce(child)
    const { supervisor } = makeSupervisor({ fetchDeadlineMs: 500 })
    const started = supervisor.start()
    child.emit('message', ready)
    await started

    const writes = vi.spyOn(child.requestPipe, 'write')
    const fetchPromise = supervisor.fetch(new Request('dsh-app://app/slow'))
    const rejection = expect(fetchPromise).rejects.toMatchObject({ code: 'host-fetch-timeout' })
    await vi.advanceTimersByTimeAsync(0)
    expect(writes).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(500)
    await rejection
    await vi.advanceTimersByTimeAsync(0)
    // Request start frame + abort cancel frame must both have left Electron.
    expect(writes.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('uses the new runtime generation when the active profile pointer moves before restart', async () => {
    const paths = makePaths()
    const lock = acquireRootLock({ canonicalRoot: paths.root })
    expect(lock.state).toBe('held')

    const writePointer = (generation: string, manifestSha256: string): void => {
      mkdirSync(dirname(paths.activeProfileFile), { recursive: true })
      writeFileSync(paths.activeProfileFile, JSON.stringify({
        schemaVersion: 1,
        generation,
        manifestSha256,
        activatedAt: '2026-12-23T00:00:00.000Z',
      }), { mode: 0o600 })
    }
    writePointer(runtime.expectedProfileGeneration, runtime.expectedManifestSha256)
    expect(await defaultRevalidateHostRestart({ paths, runtime })).toEqual({ ok: true, runtime })

    writePointer('sage-dev-v2', 'b'.repeat(64))
    const revalidated = await defaultRevalidateHostRestart({ paths, runtime })
    expect(revalidated.ok).toBe(true)
    if (revalidated.ok) {
      expect(revalidated.runtime).toMatchObject({
        expectedProfileGeneration: 'sage-dev-v2',
        expectedManifestSha256: 'b'.repeat(64),
        profileDir: expect.stringContaining('profiles'),
      })
      expect(revalidated.runtime?.entry).toContain('sage-dev-v2')
    }

    writeFileSync(join(paths.root, ROOT_LOCK_FILE), JSON.stringify({
      token: 'other',
      pid: process.pid + 12345,
      acquiredAt: '2026-12-23T00:00:00.000Z',
    }), { mode: 0o600 })
    expect(await defaultRevalidateHostRestart({ paths, runtime })).toEqual({
      ok: false,
      code: 'root-lock-not-owned',
    })
  })
})
