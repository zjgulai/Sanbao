import { afterEach, describe, expect, it, vi } from 'vitest'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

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
  Menu: { setApplicationMenu: () => undefined, buildFromTemplate: () => ({}) },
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

import { bindMainQuitLifecycle, collectDiagnosticCounts, configurePreLockElectronPaths, createDiagnosticsWiring, installElectronStartupQuitGuard, isDiagnosticExposeGcEnabled, requireUpdateDrainReleased, resolveResilientHostRuntime, schedulePostBootV8Compaction } from '../src/main/main-boot-resilience.js'
import { handleBootFailureShutdown } from '../src/main/shell/root-lifecycle.js'
import { createStartupOwnerRegistry } from '../src/main/shell/startup-quit-guard.js'
import { BOOT_HYDRATION_FAILURE_CODE, runGatedBootHydrationAndHostStart } from '../src/main/runtime/boot-host-hydration.js'
import { createKnowledgeBase } from '../src/main/knowledge/knowledge-store.js'
import { upsertMcpMetadata } from '../src/main/extensions/mcp-metadata-store.js'
import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { resolveSagePaths } from '../src/profile/paths.js'
import { scheduleDiagnosticHostHeapCompaction } from '../src/host/index.js'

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

describe('SANBAO-17/39/40b: diagnostics counts, boot hydration diagnostics & --expose_gc gate', () => {
  const dirs: string[] = []
  const makeTempDir = (prefix: string): string => {
    const dir = mkdtempSync(join(tmpdir(), prefix))
    dirs.push(dir)
    return dir
  }
  afterEach(() => {
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
  })

  it('collects real knowledge, connector and automation counts and falls back to unknown on corrupt stores', () => {
    const base = makeTempDir('sage-h2-diag-')
    const root = join(base, 'root')
    mkdirSync(join(root, 'electron', 'logs'), { recursive: true })
    mkdirSync(join(root, 'electron', 'crash-dumps'), { recursive: true })
    const paths = {
      root,
      logsDir: join(root, 'electron', 'logs'),
      crashDumpsDir: join(root, 'electron', 'crash-dumps'),
    } as Parameters<typeof collectDiagnosticCounts>[0]

    expect(createKnowledgeBase(root, { name: '诊断测试库', scope: 'user', workspaceRefs: [] }).state).toBe('saved')
    expect(upsertMcpMetadata(root, {
      serverName: 'diag-mcp',
      displayName: 'Diag MCP',
      transport: 'stdio',
      stdio: { command: '/bin/echo', args: [], cwd: root, env: {}, additionalWritableRoots: [] },
      credentialRefs: [],
      updatedAt: '2026-12-23T00:00:00.000Z',
    }).state).toBe('saved')
    const automationStore = createAutomationStore({
      definitionsFile: join(root, DATA_FILES.automationDefinitions),
      runsFile: join(root, DATA_FILES.automationRuns),
      now: () => '2026-12-23T00:00:00.000Z',
      nextId: () => '1',
      randomKey: () => Buffer.alloc(32, 1),
    })
    expect(automationStore.writeRequest({
      operation: 'save',
      definition: { name: '每日巡检', schedule: { kind: 'manual' }, playbookRef: 'playbook-1', enabled: false },
    }).state).toBe('saved')

    expect(collectDiagnosticCounts(paths)).toEqual({
      knowledgeBaseCount: 1,
      connectorCount: 1,
      automationRuleCount: 1,
    })

    const wiring = createDiagnosticsWiring({
      appVersion: () => '2.5.0',
      platform: 'darwin',
      readSnapshot: () => ({ kind: 'active', harnessVersion: '2.0.10', hostProtocolVersion: '1.0.0' }),
      paths,
      openPath: async () => '',
    })
    const bundle = wiring.diagnosticsExport()
    const check = (checkId: string) => bundle.checks.find((entry) => entry.checkId === checkId)
    expect(check('local-knowledge-index')).toMatchObject({ state: 'pass', detail: '1 bases' })
    expect(check('local-connectors-inventory')).toMatchObject({ state: 'pass', detail: '1 connectors' })
    expect(check('local-automation-rules')).toMatchObject({ state: 'pass', detail: '1 rules' })

    const corruptBase = makeTempDir('sage-h2-diag-corrupt-')
    const corruptRoot = join(corruptBase, 'root')
    mkdirSync(join(corruptRoot, 'knowledge', 'bases'), { recursive: true })
    mkdirSync(join(corruptRoot, 'extensions'), { recursive: true })
    mkdirSync(join(corruptRoot, 'automation'), { recursive: true })
    writeFileSync(join(corruptRoot, DATA_FILES.knowledgeBasesIndex), '{broken')
    writeFileSync(join(corruptRoot, DATA_FILES.extensionsMcpMetadata), '{broken')
    writeFileSync(join(corruptRoot, DATA_FILES.automationDefinitions), 'not-a-sealed-document')
    const corruptPaths = {
      root: corruptRoot,
      logsDir: join(corruptRoot, 'electron', 'logs'),
      crashDumpsDir: join(corruptRoot, 'electron', 'crash-dumps'),
    } as Parameters<typeof collectDiagnosticCounts>[0]
    expect(collectDiagnosticCounts(corruptPaths)).toEqual({
      knowledgeBaseCount: null,
      connectorCount: null,
      automationRuleCount: null,
    })
    const corruptBundle = createDiagnosticsWiring({
      appVersion: () => '2.5.0',
      platform: 'darwin',
      readSnapshot: () => ({ kind: 'unavailable' }),
      paths: corruptPaths,
      openPath: async () => '',
    }).diagnosticsExport()
    for (const checkId of ['local-knowledge-index', 'local-connectors-inventory', 'local-automation-rules']) {
      expect(corruptBundle.checks.find((entry) => entry.checkId === checkId)).toMatchObject({ state: 'unknown', detail: null })
    }
  })

  it('records boot hydration failure diagnostic codes while still starting the host', async () => {
    expect(BOOT_HYDRATION_FAILURE_CODE).toBe('boot-hydration-failed')
    const codes: string[] = []
    const startHost = vi.fn(async () => 'ready-1')
    await expect(runGatedBootHydrationAndHostStart({
      runRootGate: async () => true,
      hydrateHostOnBoot: async () => { throw Object.assign(new Error('unseal failed'), { code: 'credential-unseal-failed' }) },
      startHost,
      writeDiagnostic: (code) => { codes.push(code) },
    })).resolves.toEqual({ state: 'started', ready: 'ready-1' })
    expect(startHost).toHaveBeenCalledTimes(1)
    expect(codes).toEqual(['boot-hydration-failed:credential-unseal-failed'])

    const plainCodes: string[] = []
    await expect(runGatedBootHydrationAndHostStart({
      runRootGate: async () => true,
      hydrateHostOnBoot: async () => { throw new Error('no code') },
      startHost: async () => 'ready-2',
      writeDiagnostic: (code) => { plainCodes.push(code) },
    })).resolves.toEqual({ state: 'started', ready: 'ready-2' })
    expect(plainCodes).toEqual(['boot-hydration-failed'])

    let quit = false
    const abortedStart = vi.fn(async () => 'never')
    const abortedCodes: string[] = []
    await expect(runGatedBootHydrationAndHostStart({
      runRootGate: async () => true,
      hydrateHostOnBoot: async () => { quit = true; throw new Error('late failure') },
      startHost: abortedStart,
      isQuitRequested: () => quit,
      writeDiagnostic: (code) => { abortedCodes.push(code) },
    })).resolves.toEqual({ state: 'aborted' })
    expect(abortedStart).not.toHaveBeenCalled()
    expect(abortedCodes).toEqual(['boot-hydration-failed'])

    const blockedHydrate = vi.fn(async () => undefined)
    const blockedStart = vi.fn(async () => 'never')
    await expect(runGatedBootHydrationAndHostStart({
      runRootGate: async () => false,
      hydrateHostOnBoot: blockedHydrate,
      startHost: blockedStart,
    })).resolves.toEqual({ state: 'aborted' })
    expect(blockedHydrate).not.toHaveBeenCalled()
    expect(blockedStart).not.toHaveBeenCalled()
  })

  it('gates --expose_gc behind the explicit SAGE_DIAGNOSTIC_EXPOSE_GC=1 diagnostic env switch', () => {
    expect(isDiagnosticExposeGcEnabled({})).toBe(false)
    expect(isDiagnosticExposeGcEnabled({ SAGE_DIAGNOSTIC_EXPOSE_GC: 'true' })).toBe(false)
    expect(isDiagnosticExposeGcEnabled({ SAGE_DIAGNOSTIC_EXPOSE_GC: '0' })).toBe(false)
    expect(isDiagnosticExposeGcEnabled({ SAGE_DIAGNOSTIC_EXPOSE_GC: '1' })).toBe(true)
    expect(schedulePostBootV8Compaction(10, {})).toBe(false)
    expect(schedulePostBootV8Compaction(10, { SAGE_DIAGNOSTIC_EXPOSE_GC: 'true' })).toBe(false)
    expect(schedulePostBootV8Compaction(60_000, { SAGE_DIAGNOSTIC_EXPOSE_GC: '1' })).toBe(true)
    expect(scheduleDiagnosticHostHeapCompaction({})).toBe(false)
    expect(scheduleDiagnosticHostHeapCompaction({ SAGE_DIAGNOSTIC_EXPOSE_GC: 'yes' })).toBe(false)
    expect(scheduleDiagnosticHostHeapCompaction({ SAGE_DIAGNOSTIC_EXPOSE_GC: '1' }, 60_000)).toBe(true)

    const mainSource = readFileSync(join(import.meta.dirname, '../src/main/index.ts'), 'utf8')
    expect(mainSource).toContain('schedulePostBootV8Compaction(5_000)')
    expect(mainSource).not.toContain('--expose_gc')
    const hostSource = readFileSync(join(import.meta.dirname, '../src/host/index.ts'), 'utf8')
    expect(hostSource).toContain("env.SAGE_DIAGNOSTIC_EXPOSE_GC !== '1'")

    const paths = resolveSagePaths({ home: '/home/lute', root: '/home/lute/Library/Application Support/Sage' })
    const activeProfile = {
      generation: 'sage-dev',
      profileDir: join(paths.generationsDir, 'sage-dev'),
      manifestSha256: 'a'.repeat(64),
      activatedAt: '2026-09-24T00:00:00.000Z',
    }
    const environment = { loginPath: { path: '/usr/bin:/bin', source: 'inherited' }, proxyEnv: {} } as never
    const enabledRuntime = resolveResilientHostRuntime({
      execPath: '/Applications/Sage Shell.app/Contents/MacOS/Sage Shell', paths, activeProfile,
      env: { SAGE_DIAGNOSTIC_EXPOSE_GC: '1' }, environment,
    })
    expect(enabledRuntime.env.SAGE_DIAGNOSTIC_EXPOSE_GC).toBe('1')
    const defaultRuntime = resolveResilientHostRuntime({
      execPath: '/Applications/Sage Shell.app/Contents/MacOS/Sage Shell', paths, activeProfile,
      env: {}, environment,
    })
    expect(defaultRuntime.env.SAGE_DIAGNOSTIC_EXPOSE_GC).toBeUndefined()
  })
})
