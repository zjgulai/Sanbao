/**
 * S01 + S04 satellite wiring for main/index.ts (keeps main/index.ts under the 1680-line census cap).
 */
import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { app, BrowserWindow, crashReporter, dialog, safeStorage, screen, session } from 'electron'
import type { FramePolicy } from './shell/frame-policy.js'
import { resolveLoginShellPath } from './shell/login-shell-env.js'
import { resolveHostRuntime, type HostRuntime } from './runtime/runtime.js'
import { createSafeStorageOwnerCipher } from './shell/root-boot-controller.js'
import { releaseStartupLock, type StartupLockRefusal } from './shell/root-lock-startup.js'
import { surfaceRootLockRefusal } from './shell/root-lock-recovery.js'
import { handleBootFailureShutdown } from './shell/root-lifecycle.js'
import { runStartupRootGate } from './shell/root-startup-gate.js'
import type { DrainOutcome } from './shell/root-drain.js'
import { createStartupOwnerRegistry, installStartupQuitGuard, type StartupOwnerName, type StartupOwnerStop, type StartupQuitGuardHost } from './shell/startup-quit-guard.js'
import { activateSafeModeFallback, canOfferSafeMode, recordBootAttempt, recordBootHealthy } from './shell/safe-mode.js'
import { buildCleanRootRelaunchArgs, revealSageDataRoot } from './shell/startup-data-root.js'
import { resolveSystemProxyEnv } from './shell/system-proxy.js'
import { loadTrustedUrl } from './shell/window.js'
import { attachWindowStatePersistence } from './shell/window-state.js'
import { attachMainWindowRecovery } from './shell/window-recovery.js'
import { createQuitDrain } from './shell/quit-drain.js'
import type { ManagedStop } from './shell/host-stop.js'
import { classifyQuitMatter, decideQuit, INITIAL_QUIT_GUARD, quitPromptCopy, type QuitActivity, type QuitGuardState } from './shell/quit-guard.js'
import type { ActiveProfile, SagePaths } from '../profile/paths.js'
import { DATA_FILES } from '../persistence/data-files.js'
import { createMainLogger, MAX_CRASH_DUMPS, pruneCrashDumps, type MainLogger } from './observability/main-logger.js'
import { createDiagnosticBundle, type DiagnosticExportInput } from './settings/diagnostics-bundle.js'
import { readKnowledgeBases } from './knowledge/knowledge-store.js'
import { readMcpMetadata } from './extensions/mcp-metadata-store.js'
import { createAutomationStore } from './domain/automation-store.js'

let activeMainLogger: MainLogger | null = null

export function initMainObservability(paths: SagePaths): void {
  activeMainLogger = createMainLogger({ logsDir: paths.logsDir, mirrorStderr: true })
  try {
    crashReporter.start({ uploadToServer: false })
  } catch {
    // Headless or already-started environments fail closed without interrupting boot.
  }
  try {
    pruneCrashDumps(paths.crashDumpsDir, MAX_CRASH_DUMPS)
  } catch {
    // Best-effort bounded dump retention.
  }
}

export function writeMainBootLog(line: string): void {
  if (activeMainLogger !== null) {
    activeMainLogger.write(line)
    return
  }
  try { process.stderr.write(line) } catch { /* best-effort */ }
}

export function collectDiagnosticCounts(paths: SagePaths): Pick<
  DiagnosticExportInput,
  'knowledgeBaseCount' | 'connectorCount' | 'automationRuleCount'
> {
  let knowledgeBaseCount: number | null = null
  let connectorCount: number | null = null
  let automationRuleCount: number | null = null
  try {
    const knowledge = readKnowledgeBases(paths.root)
    if (knowledge.state === 'read') knowledgeBaseCount = knowledge.bases.length
  } catch { /* keep unknown */ }
  try {
    const metadata = readMcpMetadata(paths.root)
    if (metadata.state === 'read') connectorCount = metadata.entries.length
  } catch { /* keep unknown */ }
  try {
    const store = createAutomationStore({
      definitionsFile: join(paths.root, DATA_FILES.automationDefinitions),
      runsFile: join(paths.root, DATA_FILES.automationRuns),
      now: () => new Date().toISOString(),
      nextId: () => '',
      randomKey: () => Buffer.alloc(32),
    })
    const ledger = store.read()
    if (ledger !== null) automationRuleCount = ledger.definitions.length
  } catch { /* keep unknown */ }
  return { knowledgeBaseCount, connectorCount, automationRuleCount }
}

export function createDiagnosticsWiring(input: {
  readonly appVersion: () => string
  readonly platform: string
  readonly readSnapshot: () => DiagnosticExportInput['snapshot']
  readonly paths: SagePaths
  readonly openPath: (dir: string) => Promise<string>
}) {
  return {
    diagnosticsExport: () => createDiagnosticBundle({
      generatedAt: new Date().toISOString(),
      appVersion: input.appVersion(),
      platform: input.platform,
      snapshot: input.readSnapshot(),
      dataRoot: input.paths.root,
      logsDir: input.paths.logsDir,
      crashDumpsDir: input.paths.crashDumpsDir,
      safeStorageAvailable: (() => {
        try { return safeStorage.isEncryptionAvailable() } catch { return false }
      })(),
      ...collectDiagnosticCounts(input.paths),
    }),
    diagnosticsOpenCrashDumps: async () => {
      try {
        mkdirSync(input.paths.crashDumpsDir, { recursive: true, mode: 0o700 })
        const errorMessage = await input.openPath(input.paths.crashDumpsDir)
        return errorMessage === '' ? { state: 'opened' as const } : { state: 'refused' as const, code: 'crash-dumps-open-failed' }
      } catch {
        return { state: 'refused' as const, code: 'crash-dumps-open-failed' }
      }
    },
  }
}

export async function prepareResilientHostEnvironment(input: {
  readonly env: Readonly<Record<string, string | undefined>>
  readonly resolveProxy?: (url: string) => Promise<string>
}): Promise<{
  readonly loginPath: Awaited<ReturnType<typeof resolveLoginShellPath>>
  readonly proxyEnv: Awaited<ReturnType<typeof resolveSystemProxyEnv>>
}> {
  const [loginPath, proxyEnv] = await Promise.all([
    resolveLoginShellPath({ env: input.env }),
    resolveSystemProxyEnv({
      env: input.env,
      resolveProxy: input.resolveProxy ?? ((url) => session.defaultSession.resolveProxy(url)),
    }),
  ])
  if (loginPath.source === 'inherited') {
    process.stdout.write('sage shell: login-shell PATH inherited\n')
  }
  return { loginPath, proxyEnv }
}

export function resolveResilientHostRuntime(input: {
  readonly execPath: string
  readonly paths: SagePaths
  readonly activeProfile: ActiveProfile
  readonly env: Readonly<Record<string, string | undefined>>
  readonly environment: Awaited<ReturnType<typeof prepareResilientHostEnvironment>>
}): HostRuntime {
  const runtime = resolveHostRuntime({
    execPath: input.execPath,
    paths: input.paths,
    activeProfile: input.activeProfile,
    env: input.env,
    loginShellPath: input.environment.loginPath.path,
    proxyEnv: input.environment.proxyEnv,
  })
  if (isDiagnosticExposeGcEnabled(input.env)) runtime.env.SAGE_DIAGNOSTIC_EXPOSE_GC = '1'
  return runtime
}

export async function prepareResilientHostRuntime(input: {
  readonly execPath: string
  readonly paths: SagePaths
  readonly activeProfile: ActiveProfile
  readonly env: Readonly<Record<string, string | undefined>>
}): Promise<HostRuntime> {
  const environment = await prepareResilientHostEnvironment({ env: input.env })
  return resolveResilientHostRuntime({ ...input, environment })
}

export function bindMainWindowGeometry(window: BrowserWindow, paths: SagePaths): void {
  attachWindowStatePersistence({
    window,
    file: join(paths.root, DATA_FILES.preferencesWindowState),
    screen,
  })
}

export function bindMainWindowResilience(input: {
  readonly window: BrowserWindow
  readonly framePolicy: FramePolicy
  readonly url: string
  readonly paths: SagePaths
  readonly requestRestart: () => void
  readonly requestQuit: () => void
}): void {
  recordBootHealthy(input.paths)
  attachMainWindowRecovery({
    contents: input.window.webContents,
    reloadTrusted: () => loadTrustedUrl(input.window, input.framePolicy, input.url),
    writeLog: writeMainBootLog,
    onExhausted: ({ lastReason }) => {
      void dialog.showMessageBox({
        type: 'error',
        title: 'Sage 页面恢复未成功',
        message: '窗口连续三次自动恢复未完成。',
        detail: `可以重启应用后再试（${lastReason}）。你的本地任务与记忆数据未受影响。`,
        buttons: ['立即重启', '退出'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      }).then(({ response }) => {
        if (response === 0) {
          input.requestRestart()
          return
        }
        input.requestQuit()
      }, () => { input.requestQuit() })
    },
  })
}

export function isDiagnosticExposeGcEnabled(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.SAGE_DIAGNOSTIC_EXPOSE_GC === '1'
}

/** Diagnostic-only GC switch: disabled unless SAGE_DIAGNOSTIC_EXPOSE_GC=1 is explicitly set. */
export function schedulePostBootV8Compaction(
  delayMs = 5_000,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (!isDiagnosticExposeGcEnabled(env)) return false
  const compact = (): void => {
    try {
      setFlagsFromString('--expose_gc')
      const runGc = runInNewContext('gc') as (() => void) | undefined
      runGc?.()
    } catch { /* non-fatal */ }
  }
  compact()
  setTimeout(compact, delayMs).unref()
  return true
}

export async function refuseDuplicateRootLaunch(refusal: StartupLockRefusal, paths: SagePaths): Promise<void> {
  await surfaceRootLockRefusal({
    refusal,
    root: paths.root,
    whenReady: () => app.whenReady(),
    showMessageBox: (options) => dialog.showMessageBox(options),
    showOpenDialog: (options) => dialog.showOpenDialog(options),
    revealDataRoot: () => revealSageDataRoot(paths.root),
    relaunch: (targetRoot) => {
      app.relaunch({ args: buildCleanRootRelaunchArgs(process.argv.slice(1), targetRoot) })
    },
    exit: (code) => { app.exit(code) },
    writeLog: writeMainBootLog,
  })
}

/** Point Electron's pre-lock storage at an isolated temp directory before single-instance
 *  locking. Requesting the singleton lock writes `Singleton*` into `userData`; keeping that
 *  outside the Sage root makes stale-lock refusal, recovery dialogs, and startup root-gate
 *  refusal/migration dialogs leave the old root untouched. The real root paths are installed
 *  by `configureElectronPaths` only after the startup root gate admits the root (ADR-0675/0677). */
export function configurePreLockElectronPaths(paths: SagePaths): void {
  const key = createHash('sha256').update(paths.root).digest('hex').slice(0, 24)
  const base = join(tmpdir(), 'sage-pre-lock', key)
  const userData = join(base, 'user-data')
  const sessionData = join(base, 'session-data')
  const crashDumps = join(base, 'crash-dumps')
  const logs = join(base, 'logs')
  for (const directory of [base, userData, sessionData, crashDumps, logs]) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
  }
  app.setPath('userData', userData)
  app.setPath('sessionData', sessionData)
  app.setPath('crashDumps', crashDumps)
  app.setAppLogsPath(logs)
}

export interface ElectronStartupQuitGuard {
  readonly dispose: () => void
  readonly isQuitRequested: () => boolean
  readonly registerOwner: (name: StartupOwnerName, stop: StartupOwnerStop) => void
  readonly registerPersistenceClose: (close: () => void) => void
  readonly closePersistence: () => void
  readonly drainOwners: () => Promise<DrainOutcome>
}

export function installElectronStartupQuitGuard(getActiveHost: () => StartupQuitGuardHost | null): ElectronStartupQuitGuard {
  const owners = createStartupOwnerRegistry()
  let closePersistence: (() => void) | undefined
  const guard = installStartupQuitGuard({
    onBeforeQuit: (listener) => { app.on('before-quit', listener) },
    offBeforeQuit: (listener) => { app.off('before-quit', listener) },
    onProcessExit: (listener) => { process.once('exit', listener) },
    offProcessExit: (listener) => { process.off('exit', listener) },
    getActiveHost,
    shutdown: (input) => handleBootFailureShutdown({
      ...input,
      stopOwners: owners.drain,
      ...(closePersistence === undefined ? {} : { closePersistence }),
    }),
    releaseLock: releaseStartupLock,
    exit: (code) => { app.exit(code) },
  })
  return {
    dispose: guard.dispose,
    isQuitRequested: guard.isQuitRequested,
    registerOwner: owners.register,
    registerPersistenceClose: (close) => { closePersistence = close },
    closePersistence: () => { closePersistence?.() },
    drainOwners: owners.drain,
  }
}

export async function requireUpdateDrainReleased(drain: (() => Promise<unknown>) | null): Promise<void> {
  if (drain === null) throw new Error('sage shell: update drain is unavailable; update install aborted')
  const result = await drain()
  const state = result !== null && typeof result === 'object' && 'state' in result
    ? (result as { readonly state?: unknown }).state
    : undefined
  if (state !== 'released') {
    const detail = state === 'lock-kept' ? 'data-root lock was kept' : 'data-root drain did not report released'
    throw new Error(`sage shell: ${detail}; update install aborted`)
  }
}

export async function enforceElectronStartupRootGate(paths: SagePaths, trialMode: boolean): Promise<boolean> {
  const outcome = await runStartupRootGate({
    paths,
    trialMode,
    isPackaged: app.isPackaged,
    cipher: createSafeStorageOwnerCipher(safeStorage),
    whenReady: () => app.whenReady(),
    showMessageBox: (options) => dialog.showMessageBox(options),
    showOpenDialog: (options) => dialog.showOpenDialog(options),
    revealDataRoot: () => revealSageDataRoot(paths.root),
    releaseLock: releaseStartupLock,
    relaunch: (targetRoot) => {
      app.relaunch({ args: buildCleanRootRelaunchArgs(process.argv.slice(1), targetRoot) })
    },
    exit: (code) => { app.exit(code) },
    writeLog: writeMainBootLog,
  })
  return outcome.state === 'proceed'
}

export function bindMainQuitLifecycle(input: {
  readonly stopInbox: () => void | Promise<unknown>
  readonly stopAutomation: () => void | Promise<unknown>
  readonly revokeMobileBridge: () => Promise<unknown>
  readonly closeOidcLoopback?: () => Promise<unknown>
  readonly abortSessionStreams?: () => void
  readonly disposeCompanionBrowser?: () => void | Promise<unknown>
  readonly stopHost: () => Promise<void>
  readonly stopHostManaged?: () => Promise<ManagedStop>
  readonly closePersistenceStores: () => void
  readonly releaseStartupLock: () => void
  readonly readQuitActivity: () => Promise<QuitActivity>
}): {
  readonly scheduleHostRestart: () => void
  readonly requestRecoveryRestart: () => void
  readonly requestRecoveryQuit: () => void
  readonly drainForUpdate: () => Promise<unknown>
} {
  let quitGuard: QuitGuardState = INITIAL_QUIT_GUARD
  const stopCoordinator = createQuitDrain({
    stopInbox: input.stopInbox,
    stopAutomation: input.stopAutomation,
    revokeMobileBridge: input.revokeMobileBridge,
    ...(input.closeOidcLoopback === undefined ? {} : { closeOidcLoopback: input.closeOidcLoopback }),
    ...(input.abortSessionStreams === undefined ? {} : { abortSessionStreams: input.abortSessionStreams }),
    ...(input.disposeCompanionBrowser === undefined ? {} : { disposeCompanionBrowser: input.disposeCompanionBrowser }),
    stopHost: input.stopHost,
    ...(input.stopHostManaged === undefined ? {} : { stopHostManaged: input.stopHostManaged }),
    releaseLock: () => { input.closePersistenceStores(); input.releaseStartupLock() },
    hostStopBudgetMs: 12_000,
  })
  const finishQuit = (relaunch: boolean, exitCode = 0): void => {
    void stopCoordinator.stop('quit').then((result) => {
      input.closePersistenceStores()
      if (relaunch) {
        if (result.state !== 'released') {
          const reason = result.failures.join('；') || 'unknown'
          writeMainBootLog(`sage shell: refusing relaunch while root lock is kept (${reason})\n`)
          const win = BrowserWindow.getAllWindows()[0]
          const opts = {
            type: 'error' as const,
            title: 'Sage 无法安全重启',
            message: '后台 Host 未能在限制时间内正常停止，已保留数据目录锁。',
            detail: `为避免两个 Sage 实例同时写入本地数据，本次不会重启。\n原因：${reason}\n请稍后重试，或退出 Sage 后按残留锁提示处理。`,
            buttons: ['知道了'],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          }
          void (win === undefined ? dialog.showMessageBox(opts) : dialog.showMessageBox(win, opts)).catch(() => undefined)
          return
        }
        app.relaunch()
      }
      app.exit(exitCode)
    }, () => {
      input.closePersistenceStores()
      app.exit(exitCode)
    })
  }
  const restart = (exitCode: number): void => {
    quitGuard = { asked: true, decided: 'proceed' }
    finishQuit(true, exitCode)
  }
  app.on('before-quit', (event) => {
    const gate = decideQuit(quitGuard, undefined)
    if (gate === 'proceed') {
      event.preventDefault()
      finishQuit(false)
      return
    }
    if (quitGuard.asked) {
      event.preventDefault()
      return
    }
    event.preventDefault()
    quitGuard = { asked: true, decided: null }
    void (async () => {
      const copy = quitPromptCopy(await input.readQuitActivity(), 'quit')
      if (copy === null) {
        quitGuard = { asked: true, decided: 'proceed' }
        finishQuit(false)
        return
      }
      const win = BrowserWindow.getAllWindows()[0]
      const opts = {
        type: 'warning' as const,
        buttons: [copy.confirmLabel, copy.cancelLabel],
        defaultId: 1,
        cancelId: 1,
        title: 'Sage',
        message: copy.message,
        detail: copy.detail,
        noLink: true,
      }
      const result = win === undefined ? await dialog.showMessageBox(opts) : await dialog.showMessageBox(win, opts)
      if (result.response !== 0) { quitGuard = INITIAL_QUIT_GUARD; return }
      quitGuard = { asked: true, decided: 'proceed' }
      finishQuit(false)
    })()
  })
  return {
    scheduleHostRestart: () => { restart(0) },
    requestRecoveryRestart: () => { restart(1) },
    requestRecoveryQuit: () => {
      quitGuard = { asked: true, decided: 'proceed' }
      finishQuit(false, 1)
    },
    drainForUpdate: () => stopCoordinator.stop('quit'),
  }
}

export async function wrapStateResponseWithEtag(
  request: Request,
  pathname: string,
  response: Response,
  rootGeneration?: number | null,
): Promise<Response> {
  if (rootGeneration === null || request.method !== 'GET' || pathname !== '/.sage/state' || response.status !== 200) {
    return response
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) return response
  const bytes = Buffer.from(await response.arrayBuffer())
  const hash = createHash('sha256')
  if (typeof rootGeneration === 'number') hash.update(`gen:${String(rootGeneration)}:`)
  const etag = `"${hash.update(bytes).digest('base64url').slice(0, 22)}"`
  const ifNoneMatch = request.headers.get('if-none-match')
  if (ifNoneMatch !== null && ifNoneMatch.trim() === etag) {
    return new Response(null, {
      status: 304,
      headers: { etag, 'cache-control': 'no-store' },
    })
  }
  const headers = new Headers(response.headers)
  headers.set('etag', etag)
  return new Response(bytes, { status: 200, headers })
}

export { activateSafeModeFallback, canOfferSafeMode, classifyQuitMatter, recordBootAttempt, type QuitActivity }
