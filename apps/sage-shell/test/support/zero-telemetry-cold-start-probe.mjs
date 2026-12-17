/**
 * SAGE-W5-04a: real Electron cold-start 30s idle zero-telemetry probe.
 *
 * Boots the shipped Electron main process against a fresh SAGE_ROOT (trial mode, never logs in),
 * records every request observed by the default session and cancels every non-loopback external
 * request so the probe never reaches a real external business interface. A local loopback marker
 * request proves the observer callback is reachable; an optional injected URL (negative control,
 * e.g. https://www.google-analytics.com/x) is recorded and cancelled so `checkObservedLifecycleRequests`
 * must fail on it. The observation JSON is written for `scripts/gates/gate-zero-telemetry.mjs`.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, session } from 'electron'
import { exitProbe, guardProbeStdio } from './probe-exit.mjs'

const root = process.env.SAGE_ZERO_TELEMETRY_PROBE_ROOT
if (root === undefined || root.length === 0) throw new Error('SAGE_ZERO_TELEMETRY_PROBE_ROOT is required')
const observationFile = process.env.SAGE_ZERO_TELEMETRY_OBSERVATION_FILE
if (observationFile === undefined || observationFile.length === 0) throw new Error('SAGE_ZERO_TELEMETRY_OBSERVATION_FILE is required')
const injectUrl = typeof process.env.SAGE_ZERO_TELEMETRY_PROBE_INJECT_URL === 'string'
  && process.env.SAGE_ZERO_TELEMETRY_PROBE_INJECT_URL.trim() !== ''
  ? process.env.SAGE_ZERO_TELEMETRY_PROBE_INJECT_URL.trim()
  : null
const DEFAULT_IDLE_MS = 30_000
const requestedIdleMs = Number(process.env.SAGE_ZERO_TELEMETRY_IDLE_MS ?? String(DEFAULT_IDLE_MS))
const idleMs = Number.isFinite(requestedIdleMs) && requestedIdleMs > 0 ? Math.trunc(requestedIdleMs) : DEFAULT_IDLE_MS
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
guardProbeStdio()

const RESULT_PREFIX = 'SAGE_ZERO_TELEMETRY_RESULT '
// P-97 monotonic budget hierarchy:
// TEST_TIMEOUT_MS (420s) > MATERIALIZE_TIMEOUT_MS (180s) + KILLER_TIMEOUT_MS (225s),
// KILLER_TIMEOUT_MS (225s) > BASE_WATCHDOG_MS (200s) + FORCE_EXIT_MS (10s),
// BASE_WATCHDOG_MS (200s) > WAIT_WINDOW_MS (120s) + WAIT_LOAD_MS (15s) + 2 * HIDDEN_LOAD_MS (10s)
//   + DEFAULT_IDLE_MS (30s) + PROBE_OVERHEAD_MS (10s) = 185s.
const WAIT_WINDOW_MS = 120_000
const WAIT_LOAD_MS = 15_000
const HIDDEN_LOAD_MS = 5_000
const PROBE_OVERHEAD_MS = 10_000
const FORCE_EXIT_MS = 10_000
const BASE_WATCHDOG_MS = 200_000
const WATCHDOG_MS = BASE_WATCHDOG_MS + Math.max(0, idleMs - DEFAULT_IDLE_MS)
const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

const evidence = {
  schemaVersion: 'sage.zero-telemetry.observation.v1',
  kind: 'zero-telemetry-cold-start',
  probe: 'zero-telemetry-cold-start-probe',
  startedAt: new Date().toISOString(),
  completedAt: null,
  idleMs: 0,
  observedCount: 0,
  observedRequests: [],
  negativeControl: injectUrl,
  observerReachable: false,
  completed: false,
  fatal: null,
}
let markerServer = null
let finished = false
let forceExit = null
let mainWindow

async function waitForWindow(deadlineMs) {
  const started = Date.now()
  while (Date.now() - started < deadlineMs) {
    const candidate = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed())
    if (candidate !== undefined) return candidate
    await delay(100)
  }
  return undefined
}

async function loadHidden(url) {
  const hidden = new BrowserWindow({
    show: false,
    width: 240,
    height: 160,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  try {
    await Promise.race([
      hidden.loadURL(url).catch(() => undefined),
      delay(HIDDEN_LOAD_MS),
    ])
  } finally {
    if (!hidden.isDestroyed()) hidden.destroy()
  }
}

const observedRequests = []

function attachObserver() {
  // The shipped main installs its caller gate on onBeforeRequest/onBeforeSendHeaders; observe
  // with independent webRequest events so both layers coexist. External requests are routed to
  // a dead loopback proxy (loopback itself bypasses) so no real external network is reached.
  session.defaultSession.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
    observedRequests.push(details.url)
    callback({})
  })
  session.defaultSession.webRequest.onErrorOccurred({ urls: ['<all_urls>'] }, (details) => {
    observedRequests.push(details.url)
  })
}

function assertObserverObserved() {
  if (observedRequests.length === 0) throw new Error('zero-telemetry probe observed no webRequest events')
}

async function run() {
  const bootStartedAt = Date.now()
  markerServer = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    response.end('<!doctype html><html><body>zero-telemetry-local-marker</body></html>')
  })
  await new Promise((resolve) => { markerServer.listen(0, '127.0.0.1', resolve) })
  const address = markerServer.address()
  if (address === null || typeof address !== 'object') throw new Error('local marker server did not bind')
  const markerUrl = `http://127.0.0.1:${String(address.port)}/__zero_telemetry_marker__`

  const readyGate = app.whenReady().then(async () => {
    attachObserver()
    await session.defaultSession.setProxy({
      proxyRules: 'http://127.0.0.1:9',
      proxyBypassRules: '127.0.0.1;localhost',
    })
  })
  await import('../../lib/main/index.js')
  await readyGate
  mainWindow = await waitForWindow(WAIT_WINDOW_MS)
  if (mainWindow === undefined) throw new Error('Sage cold start did not create a window')
  await Promise.race([
    mainWindow.webContents.isLoading() ? new Promise((resolve) => { mainWindow.webContents.once('did-finish-load', resolve) }) : Promise.resolve(),
    delay(WAIT_LOAD_MS),
  ])

  // Local loopback marker proves the observer callback is reachable without external network.
  await loadHidden(markerUrl)
  if (injectUrl !== null) {
    const parsedInject = new URL(injectUrl)
    if (parsedInject.protocol !== 'http:' && parsedInject.protocol !== 'https:') {
      throw new Error('SAGE_ZERO_TELEMETRY_PROBE_INJECT_URL must be http(s)')
    }
    await loadHidden(injectUrl)
  }

  const idleStartedAt = Date.now()
  await delay(idleMs)
  const measuredIdleMs = Math.max(idleMs, Date.now() - idleStartedAt)
  assertObserverObserved()

  evidence.completedAt = new Date().toISOString()
  evidence.idleMs = measuredIdleMs
  evidence.observedCount = observedRequests.length
  evidence.observedRequests = observedRequests.slice(0, 1024)
  evidence.observerReachable = true
  evidence.completed = true
  evidence.bootMs = Date.now() - bootStartedAt - measuredIdleMs
  evidence.stepBudgetOverheadMs = PROBE_OVERHEAD_MS
}

function finish(error) {
  if (finished) return
  finished = true
  clearTimeout(watchdog)
  if (error !== undefined && error !== null) {
    evidence.fatal = `${error?.name ?? 'Error'}: ${String(error?.message ?? error).slice(0, 300)}`
  }
  if (markerServer !== null) {
    try { markerServer.close() } catch { /* best-effort */ }
  }
  forceExit = setTimeout(() => { app.exit(2) }, FORCE_EXIT_MS)
  forceExit.unref?.()
  const exitCode = error === undefined || error === null ? 0 : 1
  const exited = exitProbe({
    writeStdout: () => {
      writeFileSync(1, `${RESULT_PREFIX}${JSON.stringify({
        outcome: evidence.fatal === null ? 'pass' : 'fatal',
        observationFile,
        observedCount: evidence.observedCount,
        observerReachable: evidence.observerReachable,
        completed: evidence.completed,
        negativeControl: evidence.negativeControl,
        fatal: evidence.fatal,
      })}\n`)
    },
    writeFiles: () => {
      mkdirSync(dirname(observationFile), { recursive: true })
      writeFileSync(observationFile, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8')
    },
    destroy: () => {
      if (mainWindow !== undefined && !mainWindow.isDestroyed()) mainWindow.destroy()
    },
    exit: (code) => { app.exit(code) },
    code: exitCode,
  })
  for (const failure of exited.failures) {
    process.stderr.write(`zero-telemetry probe result write failure: ${failure}\n`)
  }
}

const watchdog = setTimeout(() => {
  finish(new Error(`zero-telemetry cold-start probe exceeded ${String(Math.round(WATCHDOG_MS / 1000))} seconds`))
}, WATCHDOG_MS)
watchdog.unref?.()

run()
  .then(() => { finish(null) })
  .catch((error) => { finish(error) })
