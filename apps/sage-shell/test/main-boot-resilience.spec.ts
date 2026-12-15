import { describe, expect, it, vi } from 'vitest'

const electronMock = vi.hoisted(() => {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const app = {
    relaunch: vi.fn(),
    exit: vi.fn(),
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

import { bindMainQuitLifecycle, requireUpdateDrainReleased } from '../src/main/main-boot-resilience.js'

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

  it('requireUpdateDrainReleased aborts update install only when the lock was kept', async () => {
    await expect(requireUpdateDrainReleased(async () => ({ state: 'released', branch: 'quit' }))).resolves.toBeUndefined()
    await expect(requireUpdateDrainReleased(null)).resolves.toBeUndefined()
    await expect(requireUpdateDrainReleased(async () => ({ state: 'lock-kept', branch: 'quit', failures: ['host: stuck'] })))
      .rejects.toThrow('data-root lock was kept')
  })
})
