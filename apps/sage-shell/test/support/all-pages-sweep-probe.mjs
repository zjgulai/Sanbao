/**
 * All-pages sweep probe (P0).
 *
 * Boots the REAL Electron main process over a real SAGE_ROOT, then walks every navigable page
 * of the desktop renderer with CDP input and records, per page:
 *
 *   - did the page render (its content subtree exists and is non-empty)
 *   - which `/.sage/*` routes the page issued
 *   - did any route answer a refusal, an unavailable, or a transport error
 *   - did the renderer log an uncaught error / console error while the page was open
 *
 * Why this exists: the tracked matrix (`docs/specs/2026-09-27-sanbao-to-sage-ui-state-map.json`)
 * is a hand-maintained delivery tracker. Nothing in the repo walks the shipped UI and reports
 * what a user actually sees. Without that, "all pages are wired" cannot be judged true or false —
 * only argued. This probe is the instrument that turns it into an exit code.
 *
 * It deliberately does NOT:
 *   - serve a fixture document or inject a bridge
 *   - treat a missing route as a pass (an unreached page is `unreached`, never `ok`)
 *   - sign anything into the matrix (that is a separate, human-owned step)
 *
 * Usage:
 *   SAGE_SWEEP_ROOT=<fresh root> node all-pages-sweep-probe.mjs   (run by Electron)
 * or via test/all-pages-sweep.spec.ts which allocates the root and the port.
 *
 * Exit code: 0 only when every page is `ok`. Any other outcome exits 1.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { exitProbe, guardProbeStdio } from './probe-exit.mjs'

const root = process.env.SAGE_SWEEP_ROOT
if (root === undefined || root.length === 0) throw new Error('SAGE_SWEEP_ROOT is required')
const outDir = process.env.SAGE_SWEEP_OUT
if (outDir === undefined || outDir.length === 0) throw new Error('SAGE_SWEEP_OUT is required')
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

mkdirSync(outDir, { recursive: true })

const RESULT_PREFIX = 'SAGE_ALL_PAGES_SWEEP_RESULT '
// Strict P-97 monotonic budget hierarchy across every sequential step in `run()`:
// TEST_TIMEOUT_MS (660s) > MATERIALIZE_TIMEOUT_MS (180s) + KILLER_TIMEOUT_MS (465s),
// KILLER_TIMEOUT_MS (465s) > BASE_WATCHDOG_MS (440s) + FORCE_EXIT_MS (10s),
// BASE_WATCHDOG_MS (440s) > WAIT_WINDOW_MS (180s) + WAIT_LOAD_MS (30s) + SHELL_MOUNT_WAIT_MS (30s)
//   + BOOT_ROUTES_WAIT_MS (10s) + OPEN_ACCOUNT_MENU_MS (10s) + ACCOUNT_MENU_POLL_MS (1.2s)
//   + SWEEP_PAGE_COUNT (13) * (PAGE_CLICK_TIMEOUT_MS (10s) + PAGE_SETTLE_MS (1.2s))
//   + PROBE_OVERHEAD_MS (10s) = 416.8s.
const SWEEP_PAGE_COUNT = 13
const WAIT_WINDOW_MS = 180_000
const WAIT_LOAD_MS = 30_000
const SHELL_MOUNT_WAIT_MS = 30_000
const BOOT_ROUTES_WAIT_MS = 10_000
const OPEN_ACCOUNT_MENU_MS = 10_000
const ACCOUNT_MENU_POLL_MS = 1_200
const PAGE_CLICK_TIMEOUT_MS = 10_000
const PAGE_SETTLE_MS = 1_200
const PROBE_OVERHEAD_MS = 10_000
const FORCE_EXIT_MS = 10_000
const BASE_WATCHDOG_MS = 440_000
const WATCHDOG_MS = BASE_WATCHDOG_MS

/**
 * The navigable pages come from the Figma surface contract, never from the implementation
 * (ADR-0448). Until 2026-11-09 this list was copied from the sidebar as shipped, so it could only
 * prove that the shipped pages render — it kept 通用 / 站点 / 运行模式 green for three cleanup
 * batches after ADR-0438 had retired them. The contract is the one home of "which pages exist";
 * this file only knows how to reach each one and what text proves it rendered.
 *
 * `ANCHORS` is keyed by the contract label. A contract page with no anchor is a loud failure at
 * startup, not a silent skip: a page the sweep cannot verify tells us nothing.
 */
const contract = JSON.parse(
  readFileSync(new URL('../../../../docs/specs/2026-12-12-stitch-27-surface-contract.json', import.meta.url), 'utf8'),
)
const ANCHORS = {
  // Frame 03 copy (ADR-0448 batch 1 replaced the mode-dependent kicker).
  '新任务': { group: 'primary', anchor: '写下今天要推进的事' },
  '搜索': { group: 'primary', anchor: '打开完整搜索页' },
  '专家': { group: 'navigation', anchor: '岗位专家' },
  // B4-03 (ADR-0442 Q3-09): the Repo Wiki tab is gone; 知识库 is the page's only tab.
  '知识中心': { group: 'navigation', anchor: '知识库' },
  '扩展': { group: 'navigation', anchor: '扩展管理' },
  '收件': { group: 'navigation', anchor: '外部渠道里需要处理的消息' },
  '成果': { group: 'navigation', anchor: '已有候选成果、等待验收的事项' },
  '自动化': { group: 'navigation', anchor: '运行记录' },
  // ADR-0725 D2: 工作流 now mounts the 2-layer Atelier header (`工作流入口` moved into the unavailable fallback);
  // `仅看可试跑` is always rendered in the live header regardless of Store reachability.
  '工作流': { group: 'navigation', anchor: '仅看可试跑' },
  '进行中': { group: 'navigation', anchor: '你交办的事进展如何' },
  '工作区': { group: 'primary', anchor: '接入工作区' },
  '全部任务': { group: 'navigation', anchor: '查看全部任务' },
  '账号与设置': { group: 'account', anchor: '外观与显示' },
}
const PAGES = contract.sweepPages.map((label) => {
  const reach = ANCHORS[label]
  if (reach === undefined) throw new Error(`contract page "${label}" has no anchor in all-pages-sweep-probe.mjs — add one; do not drop the page`)
  return { label, ...reach }
})
if (PAGES.length !== SWEEP_PAGE_COUNT) {
  throw new Error(`expected ${String(SWEEP_PAGE_COUNT)} sweep pages in surface contract, got ${String(PAGES.length)}`)
}

const evidence = {
  startedAt: new Date().toISOString(),
  root,
  windowAppearMs: null,
  stepBudgetOverheadMs: PROBE_OVERHEAD_MS,
  pages: [],
  routeLog: [],
  // Set after the bounded wait below; the spec asserts this instead of sampling page windows.
  bootRoutesSeen: false,
  consoleErrors: [],
  exceptions: [],
  outcome: 'unknown',
}

function record(pathname, status) {
  evidence.routeLog.push({ pathname, status, at: new Date().toISOString() })
}

/**
 * Progress to a file, not stderr: the vitest worker captures the child's stderr and only prints
 * it on failure, and the failure we are chasing here IS the hang — so the trace has to survive
 * without an exception. Append is synchronous and cheap; the sweep writes at most a few dozen
 * lines.
 */
function trace(line) {
  try {
    appendFileSync(join(outDir, 'sweep-trace.log'), `${new Date().toISOString()} ${line}\n`)
  } catch {
    // A trace that cannot be written must never change the probe's verdict.
  }
}

/**
 * Bound one await so a wedged renderer call cannot eat the whole watchdog. Without it a single
 * `executeJavaScript` that never settles hangs the sweep and the operator learns nothing about
 * which page did it.
 */
function withTimeout(promise, ms, label) {
  let timer
  return Promise.race([
    promise,
    new Promise((_resolve, reject) => {
      timer = setTimeout(() => { reject(new Error(`timeout:${label}:${String(ms)}ms`)) }, ms)
    }),
  ]).finally(() => { clearTimeout(timer) })
}

/**
 * Wait for the window `lib/main/index.js` creates. This probe never makes its own window: the
 * whole point is to walk the shipped product surface, and a window this file created would be
 * a fixture wearing the product's clothes.
 */
async function waitForProductWindow(deadlineMs) {
  const start = Date.now()
  while (Date.now() - start < deadlineMs) {
    const candidate = BrowserWindow.getAllWindows().find((entry) => !entry.isDestroyed())
    if (candidate !== undefined) return candidate
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return undefined
}

let window

/**
 * Report and leave — always.
 *
 * This used to start as a stub that returned an object without writing stdout or calling exit,
 * and only became real once `observe()` installed it. So the one path that matters most — the
 * window never appearing — called the stub, printed nothing, and hung until the parent
 * SIGKILLed it 300 s later. A report function that can silently do nothing is worse than none:
 * the probe looked like it ran and left no verdict.
 *
 * `target` stays mutable so the window can be wired later; `destroy` tolerates it being absent.
 */
let target
/** How many responses the observer actually saw. Zero means the instrument is blind, and the
 *  `failedRoutes` assertion cannot fire — that must be a failure, not a pass. */
let observedResponses = 0
/** True once an observer is attached, so the early and late attach sites cannot both run. */
let observed = false
let finished = false
let forceExit
function finish(code, extra) {
  if (finished) return
  finished = true
  clearTimeout(watchdog)
  Object.assign(evidence, extra)
  evidence.finishedAt = new Date().toISOString()
  evidence.outcome = code === 0 ? 'ok' : 'not-ok'
  evidence.observedResponses = observedResponses
  forceExit = setTimeout(() => app.exit(2), FORCE_EXIT_MS)
  forceExit.unref?.()
  return exitProbe({
    writeStdout: () => process.stdout.write(RESULT_PREFIX + JSON.stringify(evidence) + '\n'),
    writeFiles: () => {
      writeFileSync(join(outDir, 'all-pages-sweep-result.json'), JSON.stringify(evidence, null, 2))
    },
    destroy: () => {
      if (target !== undefined && !target.isDestroyed()) target.destroy()
    },
    exit: (value) => app.exit(value),
    code,
  })
}

/**
 * Wire the observers onto the product window. Kept separate from the walk so that a window that
 * never appears reports `window-missing` instead of hanging until the watchdog.
 */
function observe(productWindow) {
  target = productWindow
  // Read every `/.sage/*` response the renderer issues without altering any of them. The
  // listener reads the request URL and the status only; it never rewrites a body.
  //
  // CDP, not `session.webRequest`. Measured 2026-10-23 on this build: with the webRequest
  // listener installed, `onBeforeRequest`/`onCompleted` fired **zero** times during a full
  // 11-page walk while CDP saw 58 responses, all on `dsh-app:`. The shell serves the renderer
  // over a privileged custom scheme, and webRequest's URL filter does not match it — so every
  // `failedRoutes` assertion in this file was dead code that could never fire.
  // `Network.responseReceived` carries the status code, which is all this needs.
  productWindow.webContents.debugger.attach('1.3')
  void productWindow.webContents.debugger.sendCommand('Network.enable')
  productWindow.webContents.debugger.on('message', (_event, method, params) => {
    if (method !== 'Network.responseReceived') return
    const url = params?.response?.url
    if (typeof url !== 'string') return
    try {
      const parsed = new URL(url)
      observedResponses += 1
      if (!parsed.pathname.startsWith('/.sage/')) return
      const status = typeof params?.response?.status === 'number' ? params.response.status : 0
      record(parsed.pathname, status)
    } catch {
      // A malformed URL is not this probe's finding; the renderer already logged it.
    }
  })

  productWindow.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) evidence.consoleErrors.push(message)
  })
}

/**
 * One page visit. The click target is the sidebar row's own `aria-label`; a page whose control
 * cannot be found is `unreached` — never `ok`, because a page the walk could not open tells us
 * nothing about whether it works.
 */
async function visit(page) {
  const before = evidence.routeLog.length
  const startedAt = new Date().toISOString()
  trace(`visit:${page.label}:start`)
  const selector = page.group === 'account'
    ? '[aria-label="账号与设置页"]'
    : `[aria-label="${page.label}"]`
  const finder = `document.querySelector(${JSON.stringify(selector)})`
  /**
   * 账号与设置 lives in the account menu, which only exists after the account entry opens. It
   * was reported as `unreached` once — a working page called broken because the sweep clicked
   * before the control could exist.
   */
  if (page.group === 'account') {
    await withTimeout(
      window.webContents.executeJavaScript(`(() => {
        const entry = document.querySelector('[aria-label="账号菜单"], .account-root [aria-expanded], .account-root button')
        if (entry === null) return false
        entry.click()
        return true
      })()`),
      OPEN_ACCOUNT_MENU_MS,
      'open-account-menu',
    ).catch(() => false)
    const menuDeadline = Date.now() + ACCOUNT_MENU_POLL_MS
    while (Date.now() < menuDeadline) {
      const present = await window.webContents.executeJavaScript(`${finder} !== null`).catch(() => false)
      if (present) break
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
  }
  // Click, then settle via event-driven anchor/DOM polling in this Node process (unthrottled even
  // when the window is hidden) up to PAGE_SETTLE_MS, so fast pages finish in ~80ms instead of a
  // blind 900ms sleep while slow pages still retain the full settle ceiling.
  const clicked = await withTimeout(
    window.webContents.executeJavaScript(`(() => {
    const node = ${finder}
    if (node === null || node === undefined) return { kind: 'unreached', reason: 'control-missing' }
    node.click()
    return { kind: 'clicked' }
  })()`),
    PAGE_CLICK_TIMEOUT_MS,
    'click',
  ).catch((error) => ({ kind: 'threw', reason: String(error) }))
  trace(`visit:${page.label}:clicked=${clicked.kind}`)

  if (clicked.kind !== 'clicked') {
    return { page: page.label, group: page.group, ...clicked, startedAt, routes: [], failedRoutes: [] }
  }
  const readPageOutcome = () => window.webContents.executeJavaScript(`(() => {
    // The shipped page container is \`main.product-surface[aria-label="Sage 桌面"]\` (page.tsx).
    // Reading its innerText distinguishes "the page rendered something" from "the shell is up
    // but the page is blank" — the second is the failure this probe exists to catch.
    const main = document.querySelector('main.product-surface') ?? document.querySelector('main')
    const text = (main ?? document.body).innerText ?? ''
    return {
      chars: text.length,
      empty: text.trim().length === 0,
      anchor: ${JSON.stringify(page.anchor)},
      anchorFound: text.includes(${JSON.stringify(page.anchor)}),
      // The renderer's own honesty markers: a page that renders a refusal or an unavailable
      // banner is reachable but not working. Both are matched by their shipped wording.
      refused: /读取被拒绝|服务状态不可用|不可用（原因码|暂时读不出来/.test(text),
    }
  })()`).catch((error) => ({ kind: 'threw', reason: String(error) }))

  const settleDeadline = Date.now() + PAGE_SETTLE_MS
  let outcome = await readPageOutcome()
  while (Date.now() < settleDeadline && (outcome.kind === 'threw' || outcome.anchorFound !== true)) {
    await new Promise((resolve) => setTimeout(resolve, 35))
    outcome = await readPageOutcome()
  }
  // Brief quiet window after anchor mounts so any synchronous route responses land in routeLog.
  await new Promise((resolve) => setTimeout(resolve, 60))
  outcome = await readPageOutcome()

  const routes = evidence.routeLog.slice(before)
  const failures = routes.filter((entry) => entry.status >= 400)
  return {
    page: page.label,
    group: page.group,
    kind: outcome.kind ?? 'reached',
    ...outcome,
    startedAt,
    routes,
    failedRoutes: failures,
  }
}

const watchdog = setTimeout(() => {
  trace('watchdog:fired')
  finish(1, { watchdog: true })
}, WATCHDOG_MS)

/**
 * The walk, as a function rather than top-level awaits.
 *
 * Electron starts its event loop only after the entry module finishes evaluating. A top-level
 * `await app.whenReady()` therefore deadlocks against itself: the module waits for ready, and
 * ready waits for the module. Measured directly — a two-line probe that awaits `whenReady()` at
 * top level logs `imported` and never `ready`, and the sweep's own trace stopped at
 * `boot:import-after` for the full 240 s watchdog.
 *
 * `desktop-first-run-probe.mjs` uses the same shape for the same reason: call an async function
 * and let the module finish.
 */
async function run() {
  const bootStartedAt = Date.now()
  trace('boot:import-before')
  /**
   * Attach to the product window the moment it exists — not after `whenReady()` and a poll.
   *
   * `lib/main/index.js` calls `createSageWindow()` and then `loadTrustedUrl()` back to back, so the
   * renderer's first `/.sage/bootstrap` and `/.sage/state` leave the wire before `whenReady()`
   * resolves. Polling for the window after ready therefore raced the boot it is supposed to
   * observe: on a fast boot the debugger attached late and `bootRoutes` came back without them,
   * which made the assertion fail intermittently while the product was fine (measured 2026-10-23:
   * green when run alone, red inside the full electron suite). `browser-window-created` fires
   * inside the `new BrowserWindow(...)` constructor, so attaching there cannot miss the load.
   */
  app.on('browser-window-created', (_event, created) => {
    if (observed) return
    observed = true
    // Let main finish constructing the window before attaching: the debugger needs webContents
    // and the same tick is still inside the constructor.
    queueMicrotask(() => {
      trace(`boot:observe-early=${created.isDestroyed() ? 'destroyed' : 'ok'}`)
      if (!created.isDestroyed()) observe(created)
    })
  })
  await import('../../lib/main/index.js')
  trace('boot:import-after')
  await app.whenReady()
  trace('boot:ready')
  window = await waitForProductWindow(WAIT_WINDOW_MS)
  evidence.windowAppearMs = Date.now() - bootStartedAt
  trace(`boot:window=${window === undefined ? 'missing' : 'found'}`)
  if (window === undefined) {
    clearTimeout(watchdog)
    finish(1, { error: 'window-missing' })
    return
  }
  // The early hook normally got here first; this covers a window created without the event.
  if (!observed) {
    observe(window)
    trace('boot:observed-late')
  }
  if (window.webContents.isLoading()) {
    let onLoaded
    let loadTimer
    try {
      await Promise.race([
        new Promise((resolve) => {
          onLoaded = resolve
          window.webContents.once('did-finish-load', onLoaded)
        }),
        new Promise((resolve) => {
          loadTimer = setTimeout(resolve, WAIT_LOAD_MS)
        }),
      ])
    } finally {
      clearTimeout(loadTimer)
      if (onLoaded !== undefined && !window.isDestroyed()) {
        window.webContents.removeListener('did-finish-load', onLoaded)
      }
    }
  }
  // S002/ADR-0463: a fresh root reads onboarding.completed=false and the shell swaps to the
  // first-run wizard, which has no sidebar for the sweep to walk. Complete the guide through
  // the real settings write; the next unbound state poll (3s cadence) flips the gate back.
  // The settle delay covers one full poll period so a state read already in flight cannot
  // publish a stale completed:false after the sweep starts clicking.
  await window.webContents.executeJavaScript(`fetch('/.sage/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ family: 'onboarding', patch: { completed: true } }) }).then((response) => response.json().catch(() => null)).then(() => { window.dispatchEvent(new Event('focus')); return true })`).catch(() => null)
  // Wait for the shell to mount before the first click, then verify stability across a brief
  // window so an in-flight stale state read cannot flip onboarding back after clicking begins.
  const mounted = await (async () => {
    const end = Date.now() + SHELL_MOUNT_WAIT_MS
    while (Date.now() < end) {
      const ready = await window.webContents
        .executeJavaScript(`document.querySelector('[aria-label="新任务"]') !== null`)
        .catch(() => false)
      if (ready) {
        await new Promise((resolve) => setTimeout(resolve, 250))
        const stillReady = await window.webContents
          .executeJavaScript(`document.querySelector('[aria-label="新任务"]') !== null`)
          .catch(() => false)
        if (stillReady) return true
      }
      await new Promise((resolve) => setTimeout(resolve, 60))
    }
    return false
  })()
  trace(`boot:mounted=${String(mounted)}`)
  if (!mounted) {
    clearTimeout(watchdog)
    finish(1, { error: 'shell-not-mounted' })
    return
  }
  /**
   * Wait for the two boot reads to be OBSERVED, not sampled.
   *
   * `Network.enable` is asynchronous and can be processed after the first response leaves the
   * wire; the unbound surface re-reads `/.sage/state` every 3 s, so a missed boot response
   * arrives on the next poll. The spec used to collect routes from a fixed 900 ms window around
   * each page click and assert the boot routes from those slices — under load both the boot
   * response and the 3 s poll can fall outside every window (measured 2026-10-24: red inside
   * the full gate at load ~6.7, green alone). Wait for the event with a deadline: a product
   * that never reads these routes still fails, and a slow machine is not misread as one.
   */
  const bootSeen = await (async () => {
    const end = Date.now() + BOOT_ROUTES_WAIT_MS
    while (Date.now() < end) {
      const paths = new Set(evidence.routeLog.map((entry) => entry.pathname))
      if (paths.has('/.sage/bootstrap') && paths.has('/.sage/state')) return true
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    return false
  })()
  evidence.bootRoutesSeen = bootSeen
  trace(`boot:routes=${bootSeen ? 'seen' : 'missing'}`)
  for (const page of PAGES) {
    evidence.pages.push(await visit(page))
  }
  trace(`walk:done=${String(evidence.pages.length)}`)

  const bad = evidence.pages.filter(
    (entry) => entry.kind !== 'reached' || entry.empty === true || entry.refused === true
      || entry.anchorFound !== true || entry.failedRoutes.length > 0,
  )
  clearTimeout(watchdog)
  finish(bad.length === 0 ? 0 : 1, { badPages: bad.map((entry) => entry.page) })
}

void run().catch((error) => {
  clearTimeout(watchdog)
  finish(1, { error: String(error?.stack ?? error) })
})
