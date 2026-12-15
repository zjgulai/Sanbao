import { describe, expect, it, vi } from 'vitest'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { rmSync } from 'node:fs'

const electronMock = vi.hoisted(() => {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const app = {
    relaunch: vi.fn(),
    exit: vi.fn(),
    setPath: vi.fn(),
    setAppLogsPath: vi.fn(),
    whenReady: vi.fn(async () => undefined),
    on(event: string, listener: (...args: unknown[]) => void) {
      const bucket = listeners.get(event) ?? new Set<(...args: unknown[]) => void>()
      bucket.add(listener)
      listeners.set(event, bucket)
      return app
    },
    off(event: string, listener: (...args: unknown[]) => void) {
      listeners.get(event)?.delete(listener)
      return app
    },
    emit(event: string, ...args: unknown[]) {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(...args)
    },
    resetListeners() {
      listeners.clear()
    },
  }
  return {
    app,
    dialog: {
      showMessageBox: vi.fn(async () => ({ response: 0 })),
      showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })),
    },
  }
})

vi.mock('electron', () => ({
  app: electronMock.app,
  BrowserWindow: { getAllWindows: () => [] },
  crashReporter: { start: () => undefined },
  dialog: electronMock.dialog,
  nativeTheme: {},
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: () => { throw new Error('unused') },
    decryptString: () => { throw new Error('unused') },
  },
  screen: {},
  session: {},
  shell: { showItemInFolder: () => undefined },
}))

import { bindMainQuitLifecycle, configurePreLockElectronPaths, installElectronStartupQuitGuard, requireUpdateDrainReleased } from '../src/main/main-boot-resilience.js'
import { handleBootFailureShutdown } from '../src/main/shell/root-lifecycle.js'
import { createStartupOwnerRegistry } from '../src/main/shell/startup-quit-guard.js'

function lifecycleInput(overrides: Partial<Parameters<typeof bindMainQuitLifecycle>[0]> = {}) {
  const events: string[] = []
  return {
    events,
    input: {
      stopInbox: () => { events.push('inbox') },
      stopAutomation: () => { events.push('automation') },
      revokeMobileBridge: async () => { events.push('mobile') },
      stopHost: async () => { events.push('host') },
      stopHostManaged: async () => ({ state: 'stopped' as const }),
      closePersistenceStores: () => { events.push('close') },
      releaseStartupLock: () => { events.push('release') },
      readQuitActivity: async () => ({ active: false } as never),
      ...overrides,
    },
  }
}

describe('main quit lifecycle relaunch discipline', () => {
  it('relaunches after a clean host stop and releases the startup lock first', async () => {
    electronMock.app.relaunch.mockClear()
    electronMock.app.exit.mockClear()
    electronMock.dialog.showMessageBox.mockClear()
    const h = lifecycleInput()
    const lifecycle = bindMainQuitLifecycle(h.input)
    lifecycle.scheduleHostRestart()
    await vi.waitFor(() => expect(electronMock.app.exit).toHaveBeenCalledWith(0))
    expect(h.events).toContain('release')
    expect(electronMock.app.relaunch).toHaveBeenCalledTimes(1)
    expect(electronMock.dialog.showMessageBox).not.toHaveBeenCalled()
  })

  it('refuses to relaunch and surfaces the kept lock when host stop fails', async () => {
    electronMock.app.relaunch.mockClear()
    electronMock.app.exit.mockClear()
    electronMock.dialog.showMessageBox.mockClear()
    const h = lifecycleInput({ stopHostManaged: async () => ({ state: 'failed', reason: 'host stuck' }) })
    const lifecycle = bindMainQuitLifecycle(h.input)
    lifecycle.scheduleHostRestart()
    await vi.waitFor(() => expect(electronMock.dialog.showMessageBox).toHaveBeenCalledTimes(1))
    expect(electronMock.app.relaunch).not.toHaveBeenCalled()
    expect(electronMock.app.exit).not.toHaveBeenCalled()
    expect(h.events).not.toContain('release')
    expect(electronMock.dialog.showMessageBox).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Sage 无法安全重启',
      message: '后台 Host 未能在限制时间内正常停止，已保留数据目录锁。',
    }))
  })

  it('routes recovery exhaustion restart and quit through the same drain lifecycle', async () => {
    electronMock.app.relaunch.mockClear()
    electronMock.app.exit.mockClear()
    const restartHarness = lifecycleInput()
    const restartLifecycle = bindMainQuitLifecycle(restartHarness.input)
    restartLifecycle.requestRecoveryRestart()
    await vi.waitFor(() => expect(electronMock.app.exit).toHaveBeenCalledWith(1))
    expect(restartHarness.events).toContain('release')
    expect(electronMock.app.relaunch).toHaveBeenCalledTimes(1)

    electronMock.app.relaunch.mockClear()
    electronMock.app.exit.mockClear()
    const quitHarness = lifecycleInput({ stopHostManaged: async () => ({ state: 'unknown', reason: 'timed out' }) })
    const quitLifecycle = bindMainQuitLifecycle(quitHarness.input)
    quitLifecycle.requestRecoveryQuit()
    await vi.waitFor(() => expect(electronMock.app.exit).toHaveBeenCalledWith(1))
    expect(electronMock.app.relaunch).not.toHaveBeenCalled()
    expect(quitHarness.events).not.toContain('release')
  })

  it('isolates pre-lock Electron storage paths outside the Sage root', () => {
    electronMock.app.setPath.mockClear()
    electronMock.app.setAppLogsPath.mockClear()
    const root = join(tmpdir(), 'sage-pre-lock-test-root')
    configurePreLockElectronPaths({ root } as Parameters<typeof configurePreLockElectronPaths>[0])
    const calls = electronMock.app.setPath.mock.calls as unknown as Array<[string, string]>
    const userData = calls.find(([name]) => name === 'userData')?.[1]
    expect(userData).toBeDefined()
    expect(userData!.startsWith(root)).toBe(false)
    expect(userData).toContain('sage-pre-lock')
    expect(calls.map(([name]) => name).sort()).toEqual(['crashDumps', 'sessionData', 'userData'])
    expect(electronMock.app.setAppLogsPath).toHaveBeenCalledTimes(1)
    rmSync(dirname(userData!), { recursive: true, force: true })
  })

  it('requireUpdateDrainReleased requires an explicit released result', async () => {
    await expect(requireUpdateDrainReleased(async () => ({ state: 'released', branch: 'quit' }))).resolves.toBeUndefined()
    await expect(requireUpdateDrainReleased(null)).rejects.toThrow('update drain is unavailable')
    await expect(requireUpdateDrainReleased(async () => ({ state: 'lock-kept', branch: 'quit', failures: ['host: stuck'] })))
      .rejects.toThrow('data-root lock was kept')
    await expect(requireUpdateDrainReleased(async () => ({ state: 'unknown' }))).rejects.toThrow('did not report released')
    await expect(requireUpdateDrainReleased(async () => undefined)).rejects.toThrow('did not report released')
  })

  it('drains startup owners, stops the host, closes persistence, then releases the lock', async () => {
    const events: string[] = []
    const result = await handleBootFailureShutdown({
      host: { stopWithFacts: async () => { events.push('host'); return { state: 'stopped' } } },
      stopOwners: async () => { events.push('owners'); return { state: 'drained' } },
      closePersistence: () => { events.push('persistence') },
      releaseLock: () => { events.push('release') },
    })
    expect(result).toEqual({ state: 'released', branch: 'boot-failure' })
    expect(events).toEqual(['owners', 'host', 'persistence', 'release'])
  })

  it('keeps the lock when owner drain fails but still stops the host and closes persistence', async () => {
    const events: string[] = []
    const released = vi.fn()
    const result = await handleBootFailureShutdown({
      host: { stopWithFacts: async () => { events.push('host'); return { state: 'stopped' } } },
      stopOwners: async () => ({ state: 'locked', failures: [{ name: 'automation', reason: 'timer stuck' }] }),
      closePersistence: () => { events.push('persistence') },
      releaseLock: released,
    })
    expect(result).toEqual({ state: 'lock-kept', branch: 'boot-failure', failures: ['automation: timer stuck'] })
    expect(events).toEqual(['host'])
    expect(released).not.toHaveBeenCalled()
  })

  it('turns a throwing owner drain into a kept lock while still stopping the host', async () => {
    const released = vi.fn()
    const hostStop = vi.fn(async () => ({ state: 'stopped' as const }))
    const result = await handleBootFailureShutdown({
      host: { stopWithFacts: hostStop },
      stopOwners: async () => { throw new Error('owner drain failed') },
      releaseLock: released,
    })
    expect(result).toEqual({ state: 'lock-kept', branch: 'boot-failure', failures: ['startup-owners: owner drain failed'] })
    expect(hostStop).toHaveBeenCalledTimes(1)
    expect(released).not.toHaveBeenCalled()
  })

  it('drains registered startup owners in dispatch-first order', async () => {
    const events: string[] = []
    const registry = createStartupOwnerRegistry()
    registry.register('w4-main', () => { events.push('w4-main') })
    registry.register('companion-browser', () => { events.push('companion-browser') })
    registry.register('inbox', () => { events.push('inbox') })
    registry.register('automation', () => { events.push('automation') })
    expect(await registry.drain()).toEqual({ state: 'drained' })
    expect(events).toEqual(['inbox', 'automation', 'companion-browser', 'w4-main'])
  })

  it('electron startup guard drains owners, stops the host, and closes persistence on early before-quit', async () => {
    electronMock.app.resetListeners()
    electronMock.app.exit.mockClear()
    const events: string[] = []
    const guard = installElectronStartupQuitGuard(() => ({
      stopWithFacts: async () => { events.push('host'); return { state: 'stopped' as const } },
    }))
    guard.registerOwner('automation', () => { events.push('automation') })
    guard.registerOwner('inbox', () => { events.push('inbox') })
    guard.registerPersistenceClose(() => { events.push('persistence') })
    const preventDefault = vi.fn()
    electronMock.app.emit('before-quit', { preventDefault })
    await vi.waitFor(() => expect(electronMock.app.exit).toHaveBeenCalledWith(0))
    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(guard.isQuitRequested()).toBe(true)
    expect(events).toEqual(['inbox', 'automation', 'host', 'persistence'])
    guard.dispose()
  })
})
