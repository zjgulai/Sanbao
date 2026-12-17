/**
 * P1-T19 first-run product-loop probe.
 *
 * Boots the REAL Electron main process, the real Host and the real `/.sage/*` routes in a fresh
 * SAGE_ROOT, then drives the real first-run chain with CDP input:
 * adopt workspace → create matter (draft create/update/prepare-confirm/convert) → automatic
 * link/set-default/context-select → composer send.
 *
 * It never serves a fixture document, never injects a bridge, and never fabricates a receipt.
 * The native directory picker is the only OS seam stubbed: `dialog.showOpenDialog` answers the
 * adopt title with the probe's temp workspace, so the real adopt route still runs. Every missing
 * prerequisite or refusal is a named blocker, not a pass.
 */
import { mkdirSync, writeFileSync, openSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import { exitProbe, guardProbeStdio } from './probe-exit.mjs'

const root = process.env.SAGE_FIRST_RUN_PROBE_ROOT
if (root === undefined || root.length === 0) throw new Error('SAGE_FIRST_RUN_PROBE_ROOT is required')
const workspaceDir = process.env.SAGE_FIRST_RUN_WORKSPACE
if (workspaceDir === undefined || workspaceDir.length === 0) throw new Error('SAGE_FIRST_RUN_WORKSPACE is required')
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

const RESULT_PREFIX = 'SAGE_DESKTOP_FIRST_RUN_RESULT '
// Strict P-97 monotonic budget hierarchy across every sequential step in `run()`:
// TEST_TIMEOUT_MS (720s) > MATERIALIZE_TIMEOUT_MS (180s) + KILLER_TIMEOUT_MS (525s),
// KILLER_TIMEOUT_MS (525s) > BASE_WATCHDOG_MS (500s) + FORCE_EXIT_MS (10s),
// BASE_WATCHDOG_MS (500s) > WAIT_WINDOW_MS (180s) + 2 * COMPOSER_MOUNT_MS (60s)
//   + ONBOARDING_SETTLE_MS (3.6s) + 3 * ADOPT_UI_WAIT_MS (15s) + 3 * ADOPT_ROUTE_WAIT_MS (30s)
//   + SHELL_READY_WAIT_MS (10s) + ROSTER_ENTRY_WAIT_MS (10s) + 8 * WIZARD_STEP_WAIT_MS (40s)
//   + CONFIRM_CARD_WAIT_MS (10s) + DRAFT_CONVERT_WAIT_MS (15s) + 3 * AUTOBIND_STEP_WAIT_MS (45s)
//   + MAX_SEND_DELAY_MS (10s) + ENTER_SESSION_WAIT_MS (5s) + TASK_INPUT_WAIT_MS (10s)
//   + SEND_REQUEST_WAIT_MS (20s) + MICRO_DELAYS_AND_ROUTES_BUDGET_MS (15s) = 478.6s.
const WAIT_WINDOW_MS = 180_000
const COMPOSER_MOUNT_MS = 30_000
const ONBOARDING_SETTLE_MS = 3_600
const ADOPT_UI_WAIT_MS = 5_000
const ADOPT_ROUTE_WAIT_MS = 10_000
const SHELL_READY_WAIT_MS = 10_000
const ROSTER_ENTRY_WAIT_MS = 10_000
const WIZARD_STEP_WAIT_MS = 5_000
const CONFIRM_CARD_WAIT_MS = 10_000
const DRAFT_CONVERT_WAIT_MS = 15_000
const AUTOBIND_STEP_WAIT_MS = 15_000
const MAX_SEND_DELAY_MS = 10_000
const ENTER_SESSION_WAIT_MS = 5_000
const TASK_INPUT_WAIT_MS = 10_000
const SEND_REQUEST_WAIT_MS = 20_000
const MICRO_DELAYS_AND_ROUTES_BUDGET_MS = 15_000
const ERROR_STACK_SLICE_CHARS = 2_000
const FORCE_EXIT_MS = 10_000
const BASE_WATCHDOG_MS = 500_000
const WATCHDOG_MS = BASE_WATCHDOG_MS
const RECORDED_PATHS = [
  '/.sage/workspace/pick',
  '/.sage/workspace/adopt',
  '/.sage/draft/',
  '/.sage/matter/link',
  '/.sage/context/select',
  '/.sage/session/send',
]
const evidence = {
  booted: false,
  windowAppearMs: null,
  microDelaysAndRoutesBudgetMs: MICRO_DELAYS_AND_ROUTES_BUDGET_MS,
  trialModeEnv: process.env.SAGE_TRIAL_MODE ?? null,
  trialWorkspaceEnv: process.env.SAGE_TRIAL_WORKSPACE ?? null,
  workspaceDir,
  dialogStub: { installed: false, calls: 0, error: null },
  bootstrap: null,
  initialState: null,
  trialWorkspaceEffect: null,
  steps: {
    ready: null,
    adopt: null,
    draft: null,
    autoBind: null,
    stateAfterBind: null,
    send: null,
  },
  classification: null,
  blockers: [],
  cleanup: { hostExitRequested: false, forceExitUsed: false },
  fatal: null,
}
let window
let finished = false
let forceExit
const watchdog = setTimeout(() => {
  trace('watchdog:fired')
  finish(new Error(`desktop first-run probe exceeded ${String(Math.round(WATCHDOG_MS / 1000))} seconds`))
}, WATCHDOG_MS)

/**
 * 文件打点（显式 opt-in，默认关闭）。
 *
 * 为什么写文件而不是 stdout：断管道验收里 stdout 正是被断掉的那一条，
 * 缺输出无法区分「没执行」与「执行了但写失败」（2026-10-20 验收报告的教训）。
 *
 * 为什么不能落在 SAGE_ROOT：启动前在该根里落盘会污染 fresh-root 判据
 * （探针要断言根是 pristine 的 0700 空根）。所以路径由调用方显式给出，
 * 落在本轮的 tmp/outputs 证据目录。
 *
 * 只写单调时钟、pid、固定阶段名与允许表内的错误码；不写正文、凭据、
 * actor 或完整路径。打点自身失败绝不阻断退出。
 */
const TRACE_PATH = process.env.SAGE_FIRST_RUN_TRACE
let traceFd = null
if (typeof TRACE_PATH === 'string' && TRACE_PATH.length > 0) {
  try {
    // O_APPEND：中途被 SIGKILL 也保留已写行；不 truncate，便于多轮追加。
    traceFd = openSync(TRACE_PATH, 'a')
  } catch {
    traceFd = null // 打点不可用不阻断探针
  }
}
const TRACE_CODES = new Set(['EPIPE', 'EBADF', 'EIO', 'ENOSPC', 'EROFS'])
function trace(phase, code) {
  if (traceFd === null) return
  const codePart = typeof code === 'string' && TRACE_CODES.has(code) ? ` code=${code}` : ''
  try {
    writeFileSync(traceFd, `${process.hrtime.bigint()} pid=${process.pid} phase=${phase}${codePart}\n`)
  } catch {
    // 打点失败不阻断退出；这条路径本身也不再重试。
  }
}

/**
 * stdio 断开守卫（见 probe-exit.mjs 的 guardProbeStdio）。
 *
 * 2026-10-21 串行对照读数：不挂监听时 stdout-only 臂 120030ms 被父侧 SIGKILL；
 * 挂上后 6150ms 正常以 0 退出。
 *
 * 这是**修复**不是观测。它注册 'error' 监听后，该事件不再走 Electron runtime 默认的
 * `uncaughtException` handler（内嵌 `browser_init.js` 会弹 `showErrorBox`），
 * 因此也不会再有那个同步模态框。**这是有意的行为改变**——监听器不重抛，
 * 把这条错误从「未处理」变成「已处理」。
 *
 * 边界：两轮对照是本机串行观测，不是同源严格 A/B（探针摘要与旗标未同时记录）。
 * 「异步 'error' → 默认错误框 → 永久挂起」的**同刻**因果仍未被取证。
 *
 * SAGE_PROBE_NO_STDIO_ERROR_LISTENER=1 只为做反证而保留，默认不设。
 */
if (process.env.SAGE_PROBE_NO_STDIO_ERROR_LISTENER !== '1') {
  guardProbeStdio({ onError: (stream, code) => { trace(`stream:${stream}-error`, code) } })
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const evaluate = (source) => window.webContents.executeJavaScript(source)
const blocked = (step, reason, detail) => evidence.blockers.push({ step, reason, detail: detail ?? null })
const stopAt = (step, reason, detail) => {
  blocked(step, reason, detail)
  evidence.classification = 'blocked'
}

async function route(path, init) {
  return evaluate(`fetch(${JSON.stringify(path)}, ${JSON.stringify(init ?? {})}).then(async (response) => ({ status: response.status, body: await response.json().catch(() => null) }))`)
}
const readState = async () => {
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
  const end = Date.now() + COMPOSER_MOUNT_MS
  if (target.webContents.isLoading()) {
    const remaining = Math.max(0, end - Date.now())
    let onLoaded
    let timer
    try {
      await Promise.race([
        new Promise((resolve) => {
          onLoaded = resolve
          target.webContents.once('did-finish-load', onLoaded)
        }),
        new Promise((resolve) => {
          timer = setTimeout(resolve, remaining)
        }),
      ])
    } finally {
      clearTimeout(timer)
      if (onLoaded !== undefined && !target.isDestroyed()) {
        target.webContents.removeListener('did-finish-load', onLoaded)
      }
    }
  }
  while (Date.now() < end) {
    const ready = await target.webContents.executeJavaScript(
      `document.querySelector('textarea[aria-label="任务输入"]') !== null`,
    ).catch(() => false)
    if (ready) return true
    await delay(100)
  }
  return false
}
async function command(method, params = {}) {
  return window.webContents.debugger.sendCommand(method, params)
}
async function pointOf(selector) {
  return evaluate(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (node === null) throw new Error('Missing target: ' + ${JSON.stringify(selector)});
    node.scrollIntoView({ block: 'center' });
    const r = node.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`)
}
async function clickSelector(selector) {
  const point = await pointOf(selector)
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
  await delay(60)
}
async function clickLabelField(label, text) {
  const point = await evaluate(`(() => {
    const label = ${JSON.stringify(label)};
    const field = [...document.querySelectorAll('label')].find((node) => (node.textContent ?? '').includes(label));
    const input = field?.querySelector('textarea, input');
    if (!input) throw new Error('Missing field: ' + label);
    input.scrollIntoView({ block: 'center' });
    const r = input.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`)
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
  await delay(40)
  await command('Input.insertText', { text })
  await delay(60)
}
async function waitFor(predicate, timeoutMs) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    const value = await predicate().catch(() => undefined)
    if (value) return value
    await delay(100)
  }
  return undefined
}

/** Click without letting a missing target become an opaque Electron evaluate failure. */
async function clickSelectorSafe(selector) {
  const probe = await evaluate(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    return node === null ? { found: false } : { found: true, disabled: node.disabled === true };
  })()`).catch((error) => ({ found: false, error: String(error?.message ?? error) }))
  if (!probe.found) throw new Error(`ui-target-missing:${selector}`)
  if (probe.disabled === true) throw new Error(`ui-target-disabled:${selector}`)
  await clickSelector(selector)
}

/** Install a recorder in the renderer around the REAL fetch; it never replaces a response. */
async function installRecorder() {
  await evaluate(`(() => {
    if (window.__sageFirstRunProbe !== undefined) return;
    window.__sageFirstRunProbe = [];
    const paths = ${JSON.stringify(RECORDED_PATHS)};
    const original = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const url = String(args[0]);
      const response = await original(...args);
      try {
        if (window.__sageFirstRunProbe.length < 80 && paths.some((path) => url.includes(path))) {
          const body = await response.clone().json().catch(() => null);
          let requestBody = null;
          try { requestBody = args[1]?.body === undefined ? null : JSON.parse(String(args[1].body)); } catch { /* non-JSON request body */ }
          window.__sageFirstRunProbe.push({ url, method: String(args[1]?.method ?? 'GET'), requestBody, status: response.status, body });
        }
      } catch { /* recording must never break the request */ }
      return response;
    };
  })()`)
}
const readRecorder = () => evaluate(`window.__sageFirstRunProbe ?? []`)
const requestsFor = async (path) => (await readRecorder()).filter((entry) => entry.url.includes(path))

/** Capture renderer exceptions with their stacks; React's minified error page loses them. */
async function installErrorRecorder() {
  const maxStackChars = ERROR_STACK_SLICE_CHARS
  await evaluate(`(() => {
    if (window.__sageFirstRunErrors !== undefined) return;
    window.__sageFirstRunErrors = [];
    window.addEventListener('error', (event) => {
      if (window.__sageFirstRunErrors.length >= 10) return;
      window.__sageFirstRunErrors.push({ message: String(event.message), stack: String(event.error?.stack ?? '').slice(0, ${String(maxStackChars)}) });
    });
    window.addEventListener('unhandledrejection', (event) => {
      if (window.__sageFirstRunErrors.length >= 10) return;
      window.__sageFirstRunErrors.push({ message: 'unhandledrejection: ' + String(event.reason), stack: String(event.reason?.stack ?? '').slice(0, ${String(maxStackChars)}) });
    });
  })()`)
}
const readErrors = () => evaluate(`window.__sageFirstRunErrors ?? []`).catch(() => [])

/** Stub only the OS directory picker; the adopt route itself stays real. */
function installDialogStub() {
  try {
    const original = dialog.showOpenDialog.bind(dialog)
    dialog.showOpenDialog = async (...args) => {
      const options = args.length === 1 ? args[0] : args[1]
      if (options !== null && typeof options === 'object' && options.title === '选择已有目录作为工作区') {
        evidence.dialogStub.calls += 1
        return { canceled: false, filePaths: [workspaceDir] }
      }
      return original(...args)
    }
    evidence.dialogStub.installed = true
  } catch (error) {
    evidence.dialogStub.error = String(error?.message ?? error).slice(0, 200)
  }
}

function failureCodeOf(body, fallback) {
  if (body !== null && typeof body === 'object') {
    if (typeof body.code === 'string' && body.code !== '') return body.code
    if (typeof body.stage === 'string' && body.stage !== '') return `${fallback}:${body.stage}`
  }
  return fallback
}

async function adoptWorkspace() {
  const before = await readState()
  if (before === null) { stopAt('state', 'state-unavailable'); return undefined }
  evidence.initialState = {
    service: before.service ?? null,
    workspaces: before.workspaces ?? null,
    activeContext: before.activeContext ?? null,
  }
  const entries = Array.isArray(before.workspaces?.entries) ? before.workspaces.entries : []
  const envWorkspace = entries.find((entry) => entry?.path === workspaceDir)
  evidence.trialWorkspaceEffect = {
    effective: envWorkspace !== undefined,
    workspaceCount: entries.length,
    matchingWorkspaceId: envWorkspace?.workspaceId ?? null,
    note: envWorkspace === undefined
      ? 'SAGE_TRIAL_WORKSPACE 未生效（实现依赖 P1-T16）；探针改用真实 adopt 入口'
      : null,
  }
  if (envWorkspace !== undefined) {
    evidence.steps.adopt = { viaEnv: true, workspaceId: envWorkspace.workspaceId, path: envWorkspace.path }
    await clickSelector('button[aria-label="工作区"]')
    const enterBtnSelector = `button[aria-label="进入工作区 ${envWorkspace.title}"]`
    await waitFor(() => evaluate(`document.querySelector(${JSON.stringify(enterBtnSelector)}) !== null`).catch(() => false), ADOPT_UI_WAIT_MS)
    await clickSelector(enterBtnSelector)
    await waitFor(() => evaluate(`document.querySelector('.ws-detail') !== null`).catch(() => false), ADOPT_UI_WAIT_MS)
    return envWorkspace.workspaceId
  }
  await clickSelector('button[aria-label="工作区"]')
  await waitFor(() => evaluate(`document.querySelector('button[aria-label="接入工作区"]') !== null`).catch(() => false), ADOPT_UI_WAIT_MS)
  await clickSelector('button[aria-label="接入工作区"]')
  await waitFor(() => evaluate(`document.querySelector('button[aria-label="选择本机文件夹"]') !== null`).catch(() => false), ADOPT_UI_WAIT_MS)
  await clickSelector('button[aria-label="选择本机文件夹"]')
  const pickRequest = await waitFor(async () => (await requestsFor('/.sage/workspace/pick'))[0], ADOPT_ROUTE_WAIT_MS)
  if (pickRequest === undefined) { stopAt('adopt', 'adopt-pick-request-not-observed'); return undefined }
  if (pickRequest.status !== 200 || pickRequest.body?.state !== 'picked') {
    stopAt('adopt', `adopt-pick-refused:${failureCodeOf(pickRequest.body, 'pick-failed')}`, pickRequest)
    evidence.steps.adopt = { pickRequest }
    return undefined
  }
  const confirmReady = await waitFor(() => evaluate(`(() => {
    const b = document.querySelector('button[aria-label="确认接入"]');
    return b !== null && !b.disabled;
  })()`).catch(() => false), ADOPT_UI_WAIT_MS)
  if (!confirmReady) { stopAt('adopt', 'adopt-confirm-disabled'); return undefined }
  await clickSelector('button[aria-label="确认接入"]')
  const adoptRequest = await waitFor(async () => (await requestsFor('/.sage/workspace/adopt'))[0], ADOPT_ROUTE_WAIT_MS)
  if (adoptRequest === undefined) { stopAt('adopt', 'adopt-request-not-observed'); return undefined }
  if (adoptRequest.status !== 200 || adoptRequest.body?.state !== 'adopted') {
    stopAt('adopt', `adopt-refused:${failureCodeOf(adoptRequest.body, 'adopt-failed')}`, adoptRequest)
    evidence.steps.adopt = { pickRequest, request: adoptRequest }
    return undefined
  }
  const adoptedId = adoptRequest.body.workspaceId
  const after = await waitFor(async () => {
    const state = await readState()
    const list = Array.isArray(state?.workspaces?.entries) ? state.workspaces.entries : []
    return list.find((entry) => entry?.workspaceId === adoptedId) ?? undefined
  }, ADOPT_ROUTE_WAIT_MS)
  evidence.steps.adopt = {
    viaEnv: false,
    pickRequest,
    request: adoptRequest,
    workspaceId: adoptedId,
    listEntry: after ?? null,
  }
  if (after === undefined) { stopAt('adopt', 'workspace-list-not-refreshed', { adoptedId }); return undefined }
  // P1-T21 follow-up: keep the post-adopt projection facts so the next blocker is locatable
  // without a second run.
  const projections = await readState()
  evidence.steps.adopt.stateAfterAdopt = projections === null ? null : {
    matterList: projections.matterList ?? null,
    workspaces: projections.workspaces ?? null,
    activeContext: projections.activeContext ?? null,
  }
  return adoptedId
}

async function createMatter() {
  const snapshot = () => evaluate(`(() => ({
    href: location.href,
    readyState: document.readyState,
    bodyChildren: document.body?.children.length ?? -1,
    bodyText: document.body?.innerText?.slice(0, 200) ?? null,
    page: document.querySelector('.sidebar-row.active')?.getAttribute('aria-label') ?? null,
    newTask: document.querySelector('button[aria-label="新任务"]') !== null,
    roster: document.querySelector('.matter-roster') !== null,
    newMatter: (() => { const b = document.querySelector('button[aria-label="新建事项"]'); return b === null ? null : { disabled: b.disabled === true } })(),
    matterText: document.querySelector('.matter-section')?.innerText?.slice(0, 200) ?? null,
    panel: document.querySelector('section.new-matter') !== null,
  }))()`).catch((error) => ({ snapshotError: String(error?.message ?? error) }))
  evidence.steps.draft = { cardSeen: false, requests: [], note: null, snapshots: {} }
  const shellReady = await waitFor(() => evaluate(`document.querySelector('.sidebar-row') !== null`).catch(() => false), SHELL_READY_WAIT_MS)
  if (!shellReady) {
    evidence.steps.draft.snapshots.shellMissing = await snapshot()
    evidence.renderer.errors = await readErrors()
    const reactError = evidence.renderer.errors.map((entry) => String(entry?.message ?? '')).join('\n').match(/React error #(\d+)/u)
    stopAt('draft', reactError === null ? 'renderer-shell-missing' : `renderer-react-crash:${reactError[1]}`, {
      dom: evidence.steps.draft.snapshots.shellMissing,
      errors: evidence.renderer.errors,
      console: evidence.renderer.console,
    })
    return undefined
  }
  // WSX-07: adopt opens WorkspaceDetailView -> WorkspaceTasksTab (.matter-roster & 新建事项). Wait for the
  // roster read plus its creation entry before opening the wizard.
  const entry = await waitFor(() => evaluate(`(() => {
    const roster = document.querySelector('.matter-roster');
    const button = document.querySelector('button[aria-label="新建事项"]');
    return roster !== null && button !== null && !button.disabled;
  })()`).catch(() => false), ROSTER_ENTRY_WAIT_MS)
  evidence.steps.draft.snapshots.beforeOpen = await snapshot()
  if (!entry) {
    const state = await readState()
    const matterList = state?.matterList ?? null
    const detail = {
      dom: evidence.steps.draft.snapshots.beforeOpen,
      matterList,
      workspaces: state?.workspaces ?? null,
      activeContext: state?.activeContext ?? null,
    }
    if (matterList?.state !== 'read') {
      stopAt('draft', `matter-list-not-read:${String(matterList?.code ?? 'unavailable')}`, detail)
    } else {
      stopAt('draft', 'matter-create-entry-unavailable', detail)
    }
    return undefined
  }
  try {
    await clickSelectorSafe('button[aria-label="新建事项"]')
    await waitFor(() => evaluate(`document.querySelector('section.new-matter') !== null`).catch(() => false), WIZARD_STEP_WAIT_MS)
    // W3 (ADR-0508): the creation panel is a four-step wizard — 目标 → 证据 → 判据 → 责任角色.
    const waitStep = (title) => waitFor(() => evaluate(
      `document.querySelector('.new-matter-steps li[aria-current="step"]')?.textContent === ${JSON.stringify(title)}`,
    ).catch(() => false), WIZARD_STEP_WAIT_MS)
    const clickNextStep = async () => {
      await waitFor(() => evaluate(`(() => {
        const b = document.querySelector('button[aria-label="下一步事项步骤"]');
        return b !== null && b.disabled !== true;
      })()`).catch(() => false), WIZARD_STEP_WAIT_MS)
      await clickSelectorSafe('button[aria-label="下一步事项步骤"]')
    }
    await clickLabelField('目标', 'P1-T19 首次运行闭环事项')
    await clickNextStep()
    await waitStep('证据')
    await clickNextStep() // 证据 is optional — walk straight through
    await waitStep('判据')
    await clickLabelField('交付物', '一页闭环读数')
    await clickNextStep()
    await waitStep('责任角色')
    await clickLabelField('责任角色', '探针操作员')
    await waitFor(() => evaluate(`(() => {
      const b = document.querySelector('button[aria-label="生成确认卡"]');
      return b !== null && b.disabled !== true;
    })()`).catch(() => false), WIZARD_STEP_WAIT_MS)
    await clickSelectorSafe('button[aria-label="生成确认卡"]')
  } catch (error) {
    evidence.steps.draft.snapshots.afterOpen = await snapshot()
    stopAt('draft', `draft-ui-failed:${String(error?.message ?? error)}`, evidence.steps.draft.snapshots.afterOpen)
    return undefined
  }
  const cardSeen = await waitFor(() => evaluate(`document.querySelector('[aria-label="创建确认卡"]') !== null`).catch(() => false), CONFIRM_CARD_WAIT_MS)
  const draftRequests = (await readRecorder()).filter((entry) => entry.url.includes('/.sage/draft/'))
  const note = await evaluate(`document.querySelector('.new-matter [role="status"]')?.textContent ?? null`).catch(() => null)
  evidence.steps.draft = { ...evidence.steps.draft, cardSeen: Boolean(cardSeen), requests: draftRequests, note }
  if (!cardSeen) {
    const failing = draftRequests.find((entry) => entry.status !== 200 || entry.body?.state === 'locked' || typeof entry.body?.code === 'string')
    const stage = failing?.url?.includes('/create') ? 'create' : failing?.url?.includes('/update') ? 'update' : 'prepare'
    stopAt('draft', `draft-${stage}-refused:${failureCodeOf(failing?.body, 'draft-failed')}`, { requests: draftRequests, note })
    return undefined
  }
  await clickSelectorSafe('button[aria-label="确认创建事项"]')
  const convert = await waitFor(async () => (await requestsFor('/.sage/draft/convert'))[0], DRAFT_CONVERT_WAIT_MS)
  if (convert === undefined) { stopAt('draft', 'draft-convert-not-observed', { note }); return undefined }
  evidence.steps.draft.convert = convert
  if (convert.status !== 200 || convert.body?.state !== 'converted' || typeof convert.body?.matterRef !== 'string') {
    const state = convert.body?.state === 'unknown' ? 'unknown' : 'refused'
    stopAt('draft', `draft-convert-${state}:${failureCodeOf(convert.body, 'draft-convert-failed')}`, convert)
    return undefined
  }
  evidence.steps.draft.matterRef = convert.body.matterRef
  return convert.body.matterRef
}

async function waitForAutoBind() {
  const link = await waitFor(async () => (await requestsFor('/.sage/matter/link')).find((entry) => entry.requestBody?.action === 'link'), AUTOBIND_STEP_WAIT_MS)
  const setDefault = await waitFor(async () => (await requestsFor('/.sage/matter/link')).find((entry) => entry.requestBody?.action === 'set-default'), AUTOBIND_STEP_WAIT_MS)
  const select = await waitFor(async () => (await requestsFor('/.sage/context/select'))[0], AUTOBIND_STEP_WAIT_MS)
  const linkNote = await evaluate(`document.querySelector('.matter-roster .workspace-note[role="status"]')?.textContent ?? null`).catch(() => null)
  evidence.steps.autoBind = { link: link ?? null, setDefault: setDefault ?? null, select: select ?? null, linkNote }
  const missing = [
    link === undefined ? 'matter/link' : null,
    setDefault === undefined ? 'matter/link(set-default)' : null,
    select === undefined ? 'context/select' : null,
  ].filter(Boolean)
  if (missing.length > 0) {
    const failed = [link, setDefault, select].find((entry) => entry !== undefined && entry.status !== 200)
    stopAt('auto-bind', `auto-bind-missing:${missing.join('+')}`, { failed: failed ?? null, linkNote })
    return false
  }
  if ([link, setDefault, select].some((entry) => entry.status !== 200)) {
    const failed = [link, setDefault, select].find((entry) => entry.status !== 200)
    stopAt('auto-bind', `auto-bind-refused:${failureCodeOf(failed?.body, 'auto-bind-failed')}`, failed)
    return false
  }
  return true
}

async function send() {
  const hasInputNow = await evaluate(`document.querySelector('textarea[aria-label="任务输入"]') !== null`).catch(() => false)
  if (!hasInputNow) {
    const enterReady = await waitFor(() => evaluate(`document.querySelector('button[aria-label="进入当前事项会话"]') !== null`).catch(() => false), ENTER_SESSION_WAIT_MS)
    if (!enterReady) { stopAt('send', 'ui-enter-session-missing'); return }
    await clickSelectorSafe('button[aria-label="进入当前事项会话"]')
  }
  const inputReady = await waitFor(() => evaluate(`document.querySelector('textarea[aria-label="任务输入"]') !== null`).catch(() => false), TASK_INPUT_WAIT_MS)
  if (!inputReady) { stopAt('send', 'ui-task-input-missing'); return }
  await clickSelector('textarea[aria-label="任务输入"]')
  await command('Input.insertText', { text: 'P1-T19 首次运行闭环发送' })
  await delay(120)
  const typed = await evaluate(`document.querySelector('textarea[aria-label="任务输入"]').value.length > 0`).catch(() => false)
  await clickSelector('button[aria-label="发送任务"]')
  const request = await waitFor(async () => (await requestsFor('/.sage/session/send'))[0], SEND_REQUEST_WAIT_MS)
  const notice = await evaluate(`document.querySelector('.composer-local-note')?.textContent ?? null`).catch(() => null)
  evidence.steps.send = { typed, request: request ?? null, notice }
  if (request === undefined) { stopAt('send', 'no-send-request-observed', { typed, notice }); return }
  const receipt = request.body
  evidence.steps.send.receipt = receipt
  evidence.classification = ['accepted', 'deferred', 'refused', 'unknown'].includes(receipt?.state)
    ? receipt.state
    : 'unrecognised'
  if (evidence.classification === 'refused') {
    blocked('send', `send-refused:${failureCodeOf(receipt, 'send-refused')}`, { status: request.status })
  }
}

async function run() {
  const bootStartedAt = Date.now()
  trace('run:enter')
  installDialogStub()
  trace('run:import-before')
  await import('../../lib/main/index.js')
  trace('run:import-after')
  trace('run:whenready-before')
  await app.whenReady()
  trace('run:whenready-after')
  trace('run:window-before')
  const target = await waitForWindow(WAIT_WINDOW_MS)
  evidence.windowAppearMs = Date.now() - bootStartedAt
  trace('run:window-after')
  if (target === undefined) throw new Error('the Sage window did not appear')
  window = target
  evidence.renderer = { console: [], gone: null, failedLoad: null }
  target.webContents.on('console-message', (...args) => {
    if (evidence.renderer.console.length >= 30) return
    evidence.renderer.console.push(args.slice(1).map((value) => String(value).slice(0, 300)))
  })
  target.webContents.on('render-process-gone', (_event, details) => { evidence.renderer.gone = details })
  target.webContents.on('did-fail-load', (_event, code, description, url) => { evidence.renderer.failedLoad = { code, description, url } })
  trace('run:loaded-before')
  if (!await waitForLoaded(target)) throw new Error('the desktop composer did not mount')
  trace('run:loaded-after')
  evidence.booted = true
  // S002/ADR-0463: a fresh root reads onboarding.completed=false; once the state poll lands the
  // shell swaps to the first-run wizard and unmounts the composer this probe drives. Complete
  // the guide through the real settings write; the next unbound state poll (3s cadence) flips
  // the gate back and remounts the composer. A webContents.reload() must NOT be used here: an
  // unowned top navigation contaminates the frame policy and every /.sage/* read answers 403.
  // The settle delay covers one full poll period so a state read already in flight when the
  // write landed cannot publish a stale completed:false after we start driving the DOM.
  evidence.onboardingWrite = (await route('/.sage/settings', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ family: 'onboarding', patch: { completed: true } }),
  })).body
  await delay(ONBOARDING_SETTLE_MS)
  if (!await waitForLoaded(target)) throw new Error('the desktop composer did not remount after onboarding')
  window.webContents.debugger.attach('1.3')
  trace('run:recorder-before')
  await installRecorder()
  trace('run:recorder-after')
  await installErrorRecorder()
  trace('run:errorrecorder-after')

  trace('run:bootstrap-before')
  const bootstrap = await route('/.sage/bootstrap')
  trace('run:bootstrap-after')
  evidence.bootstrap = bootstrap.body
  if (bootstrap.body?.auth?.status !== 'signed-in') {
    stopAt('identity', `identity-${String(bootstrap.body?.auth?.status ?? 'unavailable')}`, bootstrap.body)
    return
  }
  evidence.steps.ready = { composer: true, auth: bootstrap.body?.auth?.status ?? null }

  trace('run:adopt-before')
  const workspaceId = await adoptWorkspace()
  trace('run:adopt-after')
  if (workspaceId === undefined) return
  trace('run:create-before')
  const matterRef = await createMatter()
  trace('run:create-after')
  if (matterRef === undefined) return
  trace('run:autobind-before')
  if (!await waitForAutoBind()) { trace('run:autobind-failed'); return }
  trace('run:autobind-after')

  const after = await readState()
  evidence.steps.stateAfterBind = after === null ? null : {
    activeContext: after.activeContext ?? null,
    contextGeneration: after.activeContext?.contextGeneration ?? null,
  }
  if (after?.activeContext?.state !== 'active') {
    stopAt('state-after-bind', `context-not-active:${String(after?.activeContext?.state ?? 'unavailable')}`, evidence.steps.autoBind)
    return
  }
  // P1-T25 verification: the startup inventory composition is asynchronous. A probe run may
  // wait for it explicitly before sending; zero keeps the default first-run timing.
  const sendDelayMs = Number(process.env.SAGE_FIRST_RUN_SEND_DELAY_MS ?? '0')
  if (Number.isFinite(sendDelayMs) && sendDelayMs > 0) await delay(Math.min(sendDelayMs, MAX_SEND_DELAY_MS))
  trace('run:send-before')
  await send()
  trace('run:send-after')
  trace('run:return')
}

function finish(error) {
  if (finished) return
  finished = true
  trace('finish:enter')
  clearTimeout(watchdog)
  if (error) evidence.fatal = `${error?.name ?? 'Error'}: ${String(error?.message ?? error).slice(0, 300)}`
  try { if (window !== undefined && !window.isDestroyed()) window.webContents.debugger.detach() } catch { /* already detached */ }
  evidence.cleanup.hostExitRequested = true
  // 退出链经 probe-exit：写结果可能 EPIPE（父进程已死），但销毁窗口与退出必须发生。
  // 原来 writeFileSync 直接放在这里，管道一断就把它后面的 destroy/quit/forceExit 全跳过，
  // 进程留在 run loop 成为孤儿（2026-10-20 窗口探针泄漏票）。
  // forceExit 在 exitProbe **之前**装上：退出链可能挂住（app.exit 在真实 Electron 下
  // 未必立即生效），保险必须在风险点之前就位，而不是之后（2026-10-20 泄漏票：
  // 76678 在修复后仍存活 20 分钟，就是因为保险装在退出一条之后）。
  forceExit = setTimeout(() => {
    trace('finish:forceexit-fired')
    evidence.cleanup.forceExitUsed = true
    app.exit(2)
    trace('finish:forceexit-exit-returned')
  }, FORCE_EXIT_MS)
  forceExit.unref?.()
  const exited = exitProbe({
    writeStdout: () => {
      trace('finish:result-write-before')
      try {
        writeFileSync(1, `${RESULT_PREFIX}${JSON.stringify(evidence)}\n`)
      } catch (writeError) {
        // 只记允许表内的 code；传播仍交给 exitProbe（不在这里吞掉）。
        trace('finish:result-write-failed', String(writeError?.code ?? ''))
        throw writeError
      }
      trace('finish:result-write-after')
    },
    destroy: () => {
      trace('finish:destroy-before')
      if (window !== undefined && !window.isDestroyed()) window.destroy()
      trace('finish:destroy-after')
    },
    exit: (code) => {
      // 判别三态：抛错 / 返回但未退出 / 调用边界内未返回。
      // 只记允许表内的 code，不记 message；异常原样 rethrow 交 exitProbe 处理，
      // 不改变现有捕获与退出语义。
      trace('finish:exit-call-before')
      try {
        app.exit(code)
      } catch (exitError) {
        trace('finish:exit-call-threw', String(exitError?.code ?? ''))
        throw exitError
      }
      trace('finish:exit-call-returned')
    },
    code: error ? 1 : 0,
  })
  trace('finish:helper-returned')
  for (const failure of exited.failures) evidence.cleanup.resultWriteFailures = [...(evidence.cleanup.resultWriteFailures ?? []), failure]
}

run().then(() => finish(), finish)
