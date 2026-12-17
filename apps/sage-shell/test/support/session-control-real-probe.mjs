/**
 * P1-T12 real-machine session-control probe.
 *
 * This boots the REAL Electron main process (lib/main/index.js), the real Host and the real
 * `/.sage/*` routes in a fresh SAGE_ROOT. It does not serve a fixture document and does not
 * inject a fake bridge. Every case either reports a real reading or a named blocker. It never
 * turns a missing prerequisite into a pass.
 *
 * Blockers are honest facts, not skips: identity-signed-out, no-active-matter, no-executing-turn,
 * no-pending-input, send-refused, resume-refused, unknown-not-injectable.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { exitProbe, guardProbeStdio } from './probe-exit.mjs'

const root = process.env.SAGE_SESSION_CONTROL_PROBE_ROOT
if (root === undefined || root.length === 0) throw new Error('SAGE_SESSION_CONTROL_PROBE_ROOT is required')
process.env.SAGE_ROOT = root

const { ensureSageDirectoriesSync, resolveSagePaths } = await import('../../lib/profile/paths.js')
const paths = resolveSagePaths({ home: homedir(), platform: process.platform, root })
ensureSageDirectoriesSync(paths)
app.setPath('userData', paths.electronUserDataDir)
app.setPath('sessionData', paths.sessionDataDir)
app.setPath('crashDumps', paths.crashDumpsDir)
app.setAppLogsPath(paths.logsDir)
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

// stdio 断开守卫：探针的 stdout/stderr 被父进程断开时（pipe 读端消失），
// 写入会产生异步 'error'。没有监听时它走 Electron runtime 默认的
// uncaughtException handler（内嵌 browser_init.js 会弹 showErrorBox），
// 主线程被同步模态框占住，进程不退（2026-10-21 串行对照：不挂 120030ms 被父侧
// SIGKILL，挂上 6150ms code=0）。注册监听即有意的行为改变：错误不再走默认框。
guardProbeStdio()

const RESULT_PREFIX = 'SAGE_SESSION_CONTROL_RESULT '
// Under vitest.electron.config.ts (maxWorkers=4), four full Electron + Cordis Host trees boot
// concurrently; single-run formal boot to window creation is ~39s, which stretches to 65-85s at
// load ~37. Keep strict P-97 monotonic ordering:
// TEST_TIMEOUT_MS (480s) > MATERIALIZE_TIMEOUT_MS (180s) + KILLER_TIMEOUT_MS (275s),
// KILLER_TIMEOUT_MS (275s) > BASE_WATCHDOG_MS (250s) + FORCE_EXIT_MS (10s),
// BASE_WATCHDOG_MS (250s) > WAIT_WINDOW_MS (180s) + WAIT_LOAD_MS (30s) + POLL_PAUSED_MS (2s)
//   + ROUTE_STEPS_BUDGET_MS (18s) = 230s.
const WAIT_WINDOW_MS = 180_000
const WAIT_LOAD_MS = 30_000
const POLL_PAUSED_MS = 2_000
const ROUTE_STEPS_BUDGET_MS = 18_000
const FORCE_EXIT_MS = 10_000
const BASE_WATCHDOG_MS = 250_000
const WATCHDOG_MS = BASE_WATCHDOG_MS
const evidence = {
  booted: false,
  windowAppearMs: null,
  routeStepsBudgetMs: ROUTE_STEPS_BUDGET_MS,
  bootstrap: null,
  state: null,
  cases: [],
  cleanup: { hostExitRequested: false, forceExitUsed: false },
  fatal: null,
}
let window
let finished = false
let forceExit
const watchdog = setTimeout(() => finish(new Error(`session-control probe exceeded ${String(Math.round(WATCHDOG_MS / 1000))} seconds`)), WATCHDOG_MS)

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const evaluate = (source) => window.webContents.executeJavaScript(source)

async function route(path, init) {
  const answer = await evaluate(`fetch(${JSON.stringify(path)}, ${JSON.stringify(init ?? {})}).then(async (response) => ({ status: response.status, body: await response.json().catch(() => null) }))`)
  return answer
}

async function readState() {
  const answer = await route('/.sage/state')
  return answer.status === 200 && answer.body !== null && typeof answer.body === 'object' ? answer.body : null
}

async function waitForWindow(deadlineMs) {
  const start = Date.now()
  while (Date.now() - start < deadlineMs) {
    const candidate = BrowserWindow.getAllWindows()[0]
    if (candidate !== undefined && !candidate.isDestroyed()) return candidate
    await delay(100)
  }
  return undefined
}

async function waitForLoaded(target) {
  if (!target.webContents.isLoading()) return
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`the Sage window did not finish loading within ${String(WAIT_LOAD_MS)}ms`))
    }, WAIT_LOAD_MS)
    target.webContents.once('did-finish-load', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

function blocked(id, reason, detail) {
  evidence.cases.push({ id, status: 'blocked', reason, evidence: detail ?? null })
}

function passed(id, readings) {
  evidence.cases.push({ id, status: 'passed', readings })
}

async function pollPaused(deadlineMs) {
  const start = Date.now()
  while (Date.now() - start <= deadlineMs) {
    const state = await readState()
    if (state?.sessionChannel?.paused === true) return Date.now() - start
    await delay(100)
  }
  return null
}

async function runCases(state) {
  const active = state?.activeContext
  if (active?.state !== 'active') {
    blocked('stop-paused', 'no-active-matter', { activeContext: active?.state ?? null })
    blocked('resume-dispatch', 'no-active-matter')
    blocked('unknown-reconcile', 'unknown-not-injectable')
    return
  }
  const matterRef = active.matterId
  const workspace = Array.isArray(state.workspaces?.entries)
    ? state.workspaces.entries.find((entry) => entry?.workspaceId === active.workspaceRef)
    : undefined
  const workspaceRoot = typeof workspace?.path === 'string' ? workspace.path : undefined
  evidence.state = {
    activeContext: { state: active.state, matterId: matterRef, workspaceRef: active.workspaceRef },
    workspacePathKnown: workspaceRoot !== undefined,
    session: state.sessionChannel === null || state.sessionChannel === undefined
      ? null
      : {
          execution: state.sessionChannel.execution ?? null,
          paused: state.sessionChannel.paused === true,
          pending: Array.isArray(state.sessionChannel.pending) ? state.sessionChannel.pending.length : null,
        },
  }

  // Case 1: a running turn stops within 2 seconds.
  if (state.sessionChannel?.execution !== 'executing') {
    blocked('stop-paused', 'no-executing-turn', { execution: state.sessionChannel?.execution ?? null })
  } else {
    const startedAt = Date.now()
    const stop = await route('/.sage/session/stop', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef }),
    })
    const elapsed = await pollPaused(POLL_PAUSED_MS)
    if (elapsed === null) {
      evidence.cases.push({ id: 'stop-paused', status: 'failed', reason: 'paused-not-observed', readings: { elapsedMs: Date.now() - startedAt, stop: stop.body } })
    } else {
      passed('stop-paused', { elapsedMs: elapsed, stop: stop.body })
    }
  }

  // Case 2: resume after stop dispatches at least one pending input.
  if (workspaceRoot === undefined) {
    blocked('resume-dispatch', 'no-trusted-workspace')
  } else {
    let current = await readState()
    if (current?.sessionChannel?.paused !== true) {
      await route('/.sage/session/stop', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ matterRef }),
      })
      current = await readState()
    }
    let pending = Array.isArray(current?.sessionChannel?.pending) ? current.sessionChannel.pending.length : 0
    let enqueue = null
    if (pending === 0) {
      // A paused send is a deferred local record: it creates the pending item without a model turn.
      const sent = await route('/.sage/session/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ matterRef, workspaceRoot, text: 'P1-T12 real probe pending input', mode: 'queue' }),
      })
      enqueue = sent.body
      if (sent.body?.state !== 'deferred') {
        blocked('resume-dispatch', 'send-refused', sent.body)
        blocked('unknown-reconcile', 'unknown-not-injectable')
        return
      }
      pending = 1
    }
    const resumed = await route('/.sage/session/resume', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef, workspaceRoot }),
    })
    const body = resumed.body
    const dispatched = Array.isArray(body?.dispatched) ? body.dispatched.length : 0
    if ((body?.state === 'resumed' || body?.state === 'interrupted') && dispatched > 0) {
      passed('resume-dispatch', { pendingBefore: pending, enqueue, resume: body })
    } else {
      blocked('resume-dispatch', 'resume-refused', body)
    }
  }

  // Case 3: a thrown prompt is not injectable through the real route without fault injection.
  blocked('unknown-reconcile', 'unknown-not-injectable', {
    note: 'The unknown path requires a real bridge throw; this probe does not inject faults. Unit specs cover the reconcile gate.',
  })
}

async function run() {
  const bootStartedAt = Date.now()
  await import('../../lib/main/index.js')
  await app.whenReady()
  const target = await waitForWindow(WAIT_WINDOW_MS)
  evidence.windowAppearMs = Date.now() - bootStartedAt
  if (target === undefined) throw new Error('the Sage window did not appear')
  window = target
  await waitForLoaded(target)
  evidence.booted = true

  const bootstrap = await route('/.sage/bootstrap')
  evidence.bootstrap = bootstrap.body
  if (bootstrap.status !== 200 || bootstrap.body?.auth?.status !== 'signed-in') {
    blocked('stop-paused', 'identity-signed-out', { bootstrap: bootstrap.body })
    blocked('resume-dispatch', 'identity-signed-out')
    blocked('unknown-reconcile', 'unknown-not-injectable')
    return
  }
  const state = await readState()
  if (state === null) {
    blocked('stop-paused', 'state-unavailable')
    blocked('resume-dispatch', 'state-unavailable')
    blocked('unknown-reconcile', 'unknown-not-injectable')
    return
  }
  await runCases(state)
}

function finish(error) {
  if (finished) return
  finished = true
  clearTimeout(watchdog)
  if (error) evidence.fatal = `${error?.name ?? 'Error'}: ${String(error?.message ?? error).slice(0, 300)}`
  evidence.cleanup.hostExitRequested = true
  // 退出链经 probe-exit：写结果可能 EPIPE（父进程已死），但销毁窗口与退出必须发生。
  // 原来 writeFileSync 直接放在这里，管道一断就把它后面的 destroy/quit/forceExit 全跳过，
  // 进程留在 run loop 成为孤儿（2026-10-20 窗口探针泄漏票）。
  // forceExit 在 exitProbe **之前**装上：退出链可能挂住（app.exit 在真实 Electron 下
  // 未必立即生效），保险必须在风险点之前就位，而不是之后（2026-10-20 泄漏票：
  // 76678 在修复后仍存活 20 分钟，就是因为保险装在退出一条之后）。
  forceExit = setTimeout(() => { evidence.cleanup.forceExitUsed = true; app.exit(2) }, FORCE_EXIT_MS)
  forceExit.unref?.()
  const exited = exitProbe({
    writeStdout: () => { writeFileSync(1, `${RESULT_PREFIX}${JSON.stringify(evidence)}\n`) },
    destroy: () => { if (window !== undefined && !window.isDestroyed()) window.destroy() },
    exit: (code) => { app.exit(code) },
    code: error ? 1 : 0,
  })
  for (const failure of exited.failures) evidence.cleanup.resultWriteFailures = [...(evidence.cleanup.resultWriteFailures ?? []), failure]
}

run().then(() => finish(), finish)
