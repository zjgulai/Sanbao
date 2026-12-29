import { existsSync, mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { surfaceRootLockRefusal, type RootLockRefusalSurfaceInput } from '../src/main/shell/root-lock-recovery.js'
import type { StartupLockRefusal } from '../src/main/shell/root-lock-startup.js'
import { installStartupQuitGuard, type StartupQuitGuardDeps } from '../src/main/shell/startup-quit-guard.js'

const tempDirs: string[] = []
function makeTmp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function staleRefusal(lockPath = '/Users/ll/Library/Application Support/Sage/root-lock.json'): StartupLockRefusal {
  return {
    state: 'refused',
    code: 'holder-stale',
    problem: 'stale（pid 11156，进程已不存在）',
    lockPath,
    holder: { token: 'stale-token', pid: 11156, acquiredAt: '2026-12-15T01:02:03.000Z' },
    holderAlive: false,
  }
}

function surfaceHarness(
  refusal: StartupLockRefusal,
  overrides: Partial<RootLockRefusalSurfaceInput> = {},
): { readonly events: string[]; readonly input: RootLockRefusalSurfaceInput } {
  const events: string[] = []
  const base: RootLockRefusalSurfaceInput = {
    refusal,
    root: '/Users/ll/Library/Application Support/Sage',
    whenReady: async () => { events.push('ready') },
    showMessageBox: async (options) => {
      events.push(`box:${options.title}:${options.message}:${options.buttons.join('/')}`)
      return { response: options.buttons.length - 1 }
    },
    showOpenDialog: async () => ({ canceled: true, filePaths: [] }),
    revealDataRoot: () => { events.push('reveal') },
    relaunch: (targetRoot) => { events.push(`relaunch:${targetRoot}`) },
    exit: (code) => { events.push(`exit:${code}`) },
    writeLog: (line) => { events.push(`log:${line.trim()}`) },
  }
  return { events, input: { ...base, ...overrides } }
}

describe('startup root-lock refusal surface', () => {
  it('names root-lock.json and stale holder PID, with one-click cleanup as default (ADR-0732)', async () => {
    const h = surfaceHarness(staleRefusal(), {
      showMessageBox: async (options) => {
        h.events.push(`box:${options.title}:${options.message}:${options.buttons.join('/')}`)
        expect(options.defaultId).toBe(0)
        expect(options.cancelId).toBe(3)
        expect(options.detail).toContain('root-lock.json')
        expect(options.detail).toContain('PID 11156')
        expect(options.detail).toContain('2026-12-15T01:02:03.000Z')
        return { response: 3 }
      },
    })
    await surfaceRootLockRefusal(h.input)
    expect(h.events).toEqual([
      'log:sage shell: startup root lock refused (holder-stale: stale（pid 11156，进程已不存在）)',
      'log:sage shell: lock file /Users/ll/Library/Application Support/Sage/root-lock.json; holder pid 11156; acquiredAt 2026-12-15T01:02:03.000Z',
      'ready',
      'box:Sage 无法启动:上次异常退出留下了数据目录锁（root-lock.json）:清理陈旧锁并继续/打开数据目录/选择独立新空目录启动/退出',
      'exit:2',
    ])
  })

  it('unlinks non-symlink lock on response 0 and relaunches on original root; refuses symlinks', async () => {
    const base = makeTmp('root-lock-heal-')
    const lockPath = join(base, 'root-lock.json')
    writeFileSync(lockPath, JSON.stringify({ token: 'stale-token', pid: 11156, acquiredAt: '2026-12-15T01:02:03.000Z' }))
    const h = surfaceHarness(staleRefusal(lockPath), {
      root: base,
      showMessageBox: async () => ({ response: 0 }),
    })
    const outcome = await surfaceRootLockRefusal(h.input)
    expect(outcome).toEqual({ state: 'relaunching', targetRoot: base })
    expect(existsSync(lockPath)).toBe(false)
    expect(h.events).toContain(`relaunch:${base}`)
    expect(h.events.at(-1)).toBe('exit:0')

    const symRoot = makeTmp('root-lock-sym-')
    const targetFile = join(base, 'do-not-delete.json')
    const symLock = join(symRoot, 'root-lock.json')
    writeFileSync(targetFile, '{}')
    symlinkSync(targetFile, symLock)
    let calls = 0
    const symHarness = surfaceHarness(staleRefusal(symLock), {
      root: symRoot,
      showMessageBox: async () => ({ response: calls++ === 0 ? 0 : 3 }),
    })
    const symOutcome = await surfaceRootLockRefusal(symHarness.input)
    expect(symOutcome).toEqual({ state: 'exited', exitCode: 2 })
    expect(existsSync(targetFile)).toBe(true)
  })

  it('shows corrupted wording and 4 recovery buttons for record-invalid', async () => {
    const invalid: StartupLockRefusal = {
      state: 'refused',
      code: 'record-invalid',
      problem: 'recovery-required（记录不可读）',
      lockPath: '/root/root-lock.json',
      holder: null,
      holderAlive: null,
    }
    const h = surfaceHarness(invalid, {
      showMessageBox: async (options) => {
        h.events.push(`box:${options.message}:${options.buttons.join('/')}`)
        expect(options.defaultId).toBe(0)
        expect(options.cancelId).toBe(3)
        expect(options.detail).toContain('root-lock.json')
        expect(options.detail).toContain('锁记录已损坏')
        return { response: 3 }
      },
    })
    await surfaceRootLockRefusal(h.input)
    expect(h.events).toContain('box:数据目录锁文件（root-lock.json）已损坏或无法读取:清理陈旧锁并继续/打开数据目录/选择独立新空目录启动/退出')
  })

  it('keeps a live holder to reveal/exit only while showing root-lock.json and holder PID', async () => {
    const live: StartupLockRefusal = {
      state: 'refused',
      code: 'holder-alive',
      problem: 'busy（pid 22222）',
      lockPath: '/root/root-lock.json',
      holder: { token: 'live-token', pid: 22222, acquiredAt: '2026-12-15T01:02:03.000Z' },
      holderAlive: true,
    }
    const h = surfaceHarness(live, {
      showMessageBox: async (options) => {
        h.events.push(`box:${options.message}:${options.buttons.join('/')}`)
        expect(options.detail).toContain('root-lock.json')
        expect(options.detail).toContain('PID 22222')
        expect(options.detail).toContain('2026-12-15T01:02:03.000Z')
        return { response: 1 }
      },
    })
    await surfaceRootLockRefusal(h.input)
    expect(h.events).toEqual([
      'log:sage shell: startup root lock refused (holder-alive: busy（pid 22222）)',
      'log:sage shell: lock file /root/root-lock.json; holder pid 22222; acquiredAt 2026-12-15T01:02:03.000Z',
      'ready',
      'box:另一个 Sage 正在使用此数据目录:打开数据目录/退出',
      'exit:2',
    ])
  })

  it('reveals the data root then exits without restart', async () => {
    const h = surfaceHarness(staleRefusal(), {
      showMessageBox: async () => ({ response: 1 }),
    })
    await surfaceRootLockRefusal(h.input)
    expect(h.events).toContain('reveal')
    expect(h.events.at(-1)).toBe('exit:2')
  })

  it('rejects a non-empty target root and relaunches on a clean empty target', async () => {
    const base = makeTmp('root-lock-recovery-')
    const currentRoot = join(base, 'current')
    const cleanRoot = join(base, 'clean')
    mkdirSync(currentRoot)
    mkdirSync(cleanRoot)
    writeFileSync(join(currentRoot, 'state.json'), '{}')
    let mainBoxCalls = 0
    const openTargets = [currentRoot, cleanRoot]
    const h = surfaceHarness(staleRefusal(), {
      root: currentRoot,
      showMessageBox: async (options) => {
        h.events.push(`box:${options.title}:${options.buttons.join('/')}`)
        if (options.title !== 'Sage 无法启动') return { response: 0 }
        mainBoxCalls += 1
        return { response: 2 }
      },
      showOpenDialog: async () => ({ canceled: false, filePaths: [openTargets.shift()!] }),
    })
    const outcome = await surfaceRootLockRefusal(h.input)
    expect(outcome).toEqual({ state: 'exited', exitCode: 0 })
    expect(mainBoxCalls).toBe(2)
    expect(h.events).toContain('box:Sage 无法启动:清理陈旧锁并继续/打开数据目录/选择独立新空目录启动/退出')
    expect(h.events).toContain('box:所选目录不可用作全新数据目录:重新选择')
    expect(h.events).toContain(`relaunch:${cleanRoot}`)
    expect(h.events.at(-1)).toBe('exit:0')
  })
})

describe('startup quit guard', () => {
  it('stops the active host and releases the lock on before-quit, then disposes listeners', async () => {
    const events: string[] = []
    let beforeQuit: ((event: { preventDefault: () => void }) => void) | null = null
    let exitListener: (() => void) | null = null
    const host = { stopWithFacts: async () => ({ state: 'stopped' as const }) }
    const deps: StartupQuitGuardDeps = {
      onBeforeQuit: (listener) => { beforeQuit = listener },
      offBeforeQuit: (listener) => { if (beforeQuit === listener) beforeQuit = null },
      onProcessExit: (listener) => { exitListener = listener },
      offProcessExit: (listener) => { if (exitListener === listener) exitListener = null },
      getActiveHost: () => host,
      shutdown: async (input) => {
        events.push(`shutdown:${input.host === null ? 'none' : 'host'}`)
        input.releaseLock()
      },
      releaseLock: () => { events.push('release') },
      exit: (code) => { events.push(`exit:${code}`) },
    }
    const guard = installStartupQuitGuard(deps)
    let prevented = false
    beforeQuit!({ preventDefault: () => { prevented = true } })
    expect(prevented).toBe(true)
    expect(guard.isQuitRequested()).toBe(true)
    await vi.waitFor(() => expect(events).toContain('exit:0'))
    expect(events).toEqual(['shutdown:host', 'release', 'exit:0'])

    exitListener!()
    expect(events.filter((event) => event === 'release')).toHaveLength(1)
    guard.dispose()
    expect(beforeQuit).toBeNull()
    expect(exitListener).toBeNull()
  })

  it('releases the lock synchronously on process exit only while no host started', () => {
    const events: string[] = []
    let beforeQuit: ((event: { preventDefault: () => void }) => void) | null = null
    let exitListener: (() => void) | null = null
    const deps: StartupQuitGuardDeps = {
      onBeforeQuit: (listener) => { beforeQuit = listener },
      offBeforeQuit: () => { beforeQuit = null },
      onProcessExit: (listener) => { exitListener = listener },
      offProcessExit: () => { exitListener = null },
      getActiveHost: () => null,
      shutdown: async () => undefined,
      releaseLock: () => { events.push('release') },
      exit: (code) => { events.push(`exit:${code}`) },
    }
    const guard = installStartupQuitGuard(deps)
    exitListener!()
    expect(events).toEqual(['release'])
    expect(guard.isQuitRequested()).toBe(false)
    guard.dispose()
    expect(beforeQuit).toBeNull()
  })

  it('does not exit after dispose takes over an in-flight shutdown', async () => {
    const events: string[] = []
    let beforeQuit: ((event: { preventDefault: () => void }) => void) | null = null
    let finishShutdown!: () => void
    const pending = new Promise<void>((resolve) => { finishShutdown = resolve })
    const deps: StartupQuitGuardDeps = {
      onBeforeQuit: (listener) => { beforeQuit = listener },
      offBeforeQuit: () => { beforeQuit = null },
      onProcessExit: () => undefined,
      offProcessExit: () => undefined,
      getActiveHost: () => null,
      shutdown: async () => { events.push('shutdown'); await pending },
      releaseLock: () => { events.push('release') },
      exit: (code) => { events.push(`exit:${code}`) },
    }
    const guard = installStartupQuitGuard(deps)
    beforeQuit!({ preventDefault: () => {} })
    expect(guard.isQuitRequested()).toBe(true)
    guard.dispose()
    finishShutdown()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(events).toEqual(['shutdown'])
  })

  it('handles optional SIGTERM shutdown and unregisters on dispose', async () => {
    const events: string[] = []
    let sigtermListener: (() => void) | null = null
    const guard = installStartupQuitGuard({
      onBeforeQuit: () => undefined,
      offBeforeQuit: () => undefined,
      onProcessExit: () => undefined,
      offProcessExit: () => undefined,
      onSigterm: (listener) => { sigtermListener = listener },
      offSigterm: (listener) => { if (sigtermListener === listener) sigtermListener = null },
      getActiveHost: () => null,
      shutdown: async (input) => {
        events.push('sigterm-shutdown')
        input.releaseLock()
      },
      releaseLock: () => { events.push('release') },
      exit: (code) => { events.push(`exit:${code}`) },
    })
    sigtermListener!()
    expect(guard.isQuitRequested()).toBe(true)
    await vi.waitFor(() => expect(events).toContain('exit:0'))
    expect(events).toEqual(['sigterm-shutdown', 'release', 'exit:0'])
    guard.dispose()
    expect(sigtermListener).toBeNull()
  })
})
