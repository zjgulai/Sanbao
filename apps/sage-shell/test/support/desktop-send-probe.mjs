/**
 * P1-T13 desktop send probe.
 *
 * Boots the REAL Electron main process (lib/main/index.js), the real Host and the real
 * `/.sage/*` routes in a fresh SAGE_ROOT, then drives the real composer with CDP input and
 * records what `/.sage/session/send` actually answered.
 *
 * It never serves a fixture document, never injects a bridge, and never fabricates a receipt.
 * A missing prerequisite is a named blocker, not a pass.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, dialog } from 'electron'
import { exitProbe, guardProbeStdio } from './probe-exit.mjs'

const root = process.env.SAGE_SEND_PROBE_ROOT
if (root === undefined || root.length === 0) throw new Error('SAGE_SEND_PROBE_ROOT is required')
process.env.SAGE_ROOT = root

/**
 * The native directory picker is the only OS seam stubbed: `dialog.showOpenDialog` answers the
 * adopt title with this workspace. The path comes from the probe's own process environment, i.e.
 * the main side — never from the renderer — so the adopt route still runs its full chain
 * (authorize -> realpath -> stat -> access -> Host workspace/create -> fresh fold). Only the
 * human click in a modal that CDP cannot reach is replaced.
 */
const workspaceDir = process.env.SAGE_SEND_PROBE_WORKSPACE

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

const RESULT_PREFIX = 'SAGE_DESKTOP_SEND_RESULT '
// Strict P-97 monotonic budget hierarchy across every sequential step in `run()`:
// TEST_TIMEOUT_MS (600s) > MATERIALIZE_TIMEOUT_MS (180s) + KILLER_TIMEOUT_MS (400s),
// KILLER_TIMEOUT_MS (400s) > BASE_WATCHDOG_MS (375s) + FORCE_EXIT_MS (10s),
// BASE_WATCHDOG_MS (375s) > WAIT_WINDOW_MS (120s) + 2 * COMPOSER_MOUNT_MS (60s)
//   + ONBOARDING_SETTLE_MS (3.6s) + ADOPT_PICK_WAIT_MS (5s) + ADOPT_CONFIRM_WAIT_MS (5s)
//   + ADOPT_SETTLE_MS (20s) + ROSTER_WAIT_MS (5s) + SELECT_MATTER_WAIT_MS (5s)
//   + 3 * WIZARD_STEP_WAIT_MS (15s) + CONFIRM_CARD_WAIT_MS (8s) + CREATE_ACTIVE_WAIT_MS (10s)
//   + RETURN_COMPOSER_WAIT_MS (5s) + SEND_CAPTURE_WAIT_MS (20s) + TURN_SETTLE_MS (60s)
//   + MICRO_DELAYS_AND_ROUTES_BUDGET_MS (13.4s) = 355s.
const WAIT_WINDOW_MS = 120_000
const COMPOSER_MOUNT_MS = 30_000
const ONBOARDING_SETTLE_MS = 3_600
const ADOPT_PICK_WAIT_MS = 5_000
const ADOPT_CONFIRM_WAIT_MS = 5_000
const ADOPT_SETTLE_MS = 20_000
const ROSTER_WAIT_MS = 5_000
const SELECT_MATTER_WAIT_MS = 5_000
const WIZARD_STEP_WAIT_MS = 5_000
const CONFIRM_CARD_WAIT_MS = 8_000
const CREATE_ACTIVE_WAIT_MS = 10_000
const RETURN_COMPOSER_WAIT_MS = 5_000
const SEND_CAPTURE_WAIT_MS = 20_000
const TURN_SETTLE_MS = 60_000
const MICRO_DELAYS_AND_ROUTES_BUDGET_MS = 13_400
const FORCE_EXIT_MS = 10_000
const BASE_WATCHDOG_MS = 375_000
const requestedPrewaitMs = Number(process.env.SAGE_SEND_PROBE_PREWAIT_MS ?? '0')
const prewaitMs = Number.isFinite(requestedPrewaitMs) && requestedPrewaitMs > 0 ? Math.trunc(requestedPrewaitMs) : 0
const WATCHDOG_MS = BASE_WATCHDOG_MS + prewaitMs
const evidence = {
  booted: false,
  trialModeEnv: process.env.SAGE_TRIAL_MODE ?? null,
  microDelaysAndRoutesBudgetMs: MICRO_DELAYS_AND_ROUTES_BUDGET_MS,
  bootstrap: null,
  state: null,
  canSubmit: null,
  submitSurface: null,
  typed: false,
  sendRequest: null,
  receipt: null,
  dialogStub: null,
  adopt: null,
  classification: null,
  blockers: [],
  cleanup: { hostExitRequested: false, forceExitUsed: false },
  fatal: null,
}
let window
let finished = false
let forceExit
const watchdog = setTimeout(() => finish(new Error(`desktop send probe exceeded ${String(Math.round(WATCHDOG_MS / 1000))} seconds`)), WATCHDOG_MS)

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const evaluate = (source) => window.webContents.executeJavaScript(source)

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
    await Promise.race([
      new Promise((resolve) => target.webContents.once('did-finish-load', resolve)),
      delay(remaining),
    ])
  }
  // The React root mounts after the document; wait for the composer to exist.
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

async function clickSelector(selector) {
  const point = await pointOf(selector)
  await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
  await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
  await delay(60)
}
const blocked = (id, reason, detail) => evidence.blockers.push({ id, reason, detail: detail ?? null })

/** Install a recorder in the renderer around the REAL fetch; it never replaces a response. */
async function installRecorder() {
  await evaluate(`(() => {
    if (window.__sageSendProbe !== undefined) return;
    window.__sageSendProbe = [];
    const original = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await original(...args);
      try {
        if (String(args[0]).includes('/.sage/session/send')) {
          const body = await response.clone().json().catch(() => null);
          window.__sageSendProbe.push({ status: response.status, body });
        }
      } catch { /* recording must never break the request */ }
      return response;
    };
  })()`)
}
const readRecorder = () => evaluate(`window.__sageSendProbe ?? []`)

/** Answer exactly the adopt title with the probe's own workspace; leave every other dialog real.
 *  The adopt route still runs authorize -> realpath -> stat -> access -> Host create -> fold. */
function installDialogStub() {
  evidence.dialogStub = { installed: false, calls: 0 }
  if (workspaceDir === undefined || workspaceDir.length === 0) return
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

/** Drive the product's own adopt button; the receipt is the route's real answer. */
async function adoptViaProduct() {
  const before = await readState()
  const known = Array.isArray(before?.workspaces?.entries) ? before.workspaces.entries.length : 0
  await clickSelector('button[aria-label="工作区"]').catch(() => {})
  await delay(200)
  const entry = await evaluate(`document.querySelector('button[aria-label="接入工作区"]') !== null`).catch(() => false)
  if (!entry) { evidence.adopt = { attempted: false, reason: 'adopt-entry-missing', known }; return false }
  await clickSelector('button[aria-label="接入工作区"]')
  const pickReady = await evaluate(`(() => {
    const start = Date.now()
    return new Promise((resolve) => {
      const check = () => {
        if (document.querySelector('button[aria-label="选择本机文件夹"]') !== null) { resolve(true); return }
        if (Date.now() - start > ${String(ADOPT_PICK_WAIT_MS)}) { resolve(false); return }
        setTimeout(check, 50)
      }
      check()
    })
  })()`).catch(() => false)
  if (!pickReady) { evidence.adopt = { attempted: false, reason: 'adopt-pick-entry-missing', known }; return false }
  await clickSelector('button[aria-label="选择本机文件夹"]')
  const confirmReady = await evaluate(`(() => {
    const start = Date.now()
    return new Promise((resolve) => {
      const check = () => {
        const b = document.querySelector('button[aria-label="确认接入"]')
        if (b !== null && !b.disabled) { resolve(true); return }
        if (Date.now() - start > ${String(ADOPT_CONFIRM_WAIT_MS)}) { resolve(false); return }
        setTimeout(check, 50)
      }
      check()
    })
  })()`).catch(() => false)
  if (!confirmReady) { evidence.adopt = { attempted: false, reason: 'adopt-confirm-disabled', known }; return false }
  await clickSelector('button[aria-label="确认接入"]')
  const end = Date.now() + ADOPT_SETTLE_MS
  while (Date.now() < end) {
    const current = await readState()
    const count = Array.isArray(current?.workspaces?.entries) ? current.workspaces.entries.length : 0
    if (count > known) {
      const notice = await evaluate(`document.querySelector('.workspace-note')?.textContent ?? null`).catch(() => null)
      evidence.adopt = { attempted: true, known, count, dialogCalls: evidence.dialogStub?.calls ?? 0, notice }
      return true
    }
    await delay(150)
  }
  const notice = await evaluate(`document.querySelector('.workspace-note')?.textContent ?? null`).catch(() => null)
  evidence.adopt = { attempted: true, known, count: known, dialogCalls: evidence.dialogStub?.calls ?? 0, notice: notice ?? null, outcome: 'workspace-count-unchanged' }
  return false
}

/** Mirror of the renderer's own submit gate (`parseDesktopSession` in
 *  src/product/app/desktop/session/session.ts): an absent slot is not a claim, only an explicit
 *  unverified/not-ready claim blocks, and the precedence is stream-broken -> capability ->
 *  runtime -> matter. Mirroring the old `matter === null -> true` rule would stop this probe
 *  from testing what the product actually does (the renderer blocks the send locally under an
 *  unverified capability roster or a not-ready runtime). */
function classify(state) {
  const matter = state?.matter ?? null
  const capability = state?.capability
  const runtime = state?.runtime
  const isPlainRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  const capabilityVerified = capability === undefined || (isPlainRecord(capability) && capability.observed === true)
  const runtimeReady = runtime === undefined || (isPlainRecord(runtime) && runtime.status === 'ready')
  const matterReady = matter === null || (
    matter.actionability === 'allowed'
    && matter.authorizationState === 'authorized'
    && matter.compatibilityOutcome === 'equivalent'
    && matter.availabilityState === 'available'
  )
  const submitBlocked =
    state?.sessionChannel?.streamBroken === true ? 'stream-broken'
    : !capabilityVerified ? 'capability-unverified'
    : !runtimeReady ? 'runtime-not-ready'
    : !matterReady ? 'matter-not-ready'
    : null
  const canSubmit = submitBlocked === null
  evidence.canSubmit = {
    value: canSubmit,
    submitBlocked,
    capabilitySlot: capability === undefined ? 'absent'
      : isPlainRecord(capability) ? { observed: capability.observed ?? null, reason: capability.reason ?? null } : 'malformed',
    runtimeSlot: runtime === undefined ? 'absent'
      : isPlainRecord(runtime) ? runtime.status ?? null : 'malformed',
    matterSlot: matter === null ? 'null' : 'present',
    ...(matter === null ? {} : {
      actionability: matter.actionability ?? null,
      authorizationState: matter.authorizationState ?? null,
      compatibilityOutcome: matter.compatibilityOutcome ?? null,
      availabilityState: matter.availabilityState ?? null,
    }),
    streamBroken: state?.sessionChannel?.streamBroken ?? null,
  }
  const active = state?.activeContext ?? null
  const workspaces = Array.isArray(state?.workspaces?.entries) ? state.workspaces.entries : []
  const links = Array.isArray(state?.matterLinks?.links) ? state.matterLinks.links : []
  const activeWorkspace = active?.state === 'active'
    ? workspaces.find((entry) => entry?.workspaceId === active.workspaceRef)
    : undefined
  const defaultLink = active?.state === 'active'
    ? links.find((entry) => entry?.matterRef === active.matterId && entry?.isDefault === true)
    : undefined
  evidence.submitSurface = {
    auth: state?.service?.auth?.status ?? null,
    activeContext: active?.state ?? null,
    workspaceKnown: typeof activeWorkspace?.path === 'string' && activeWorkspace.path !== '',
    defaultLinkKnown: defaultLink !== undefined,
    sessionState: state?.sessionChannel?.state ?? null,
    canSubmit,
  }
  return { active, workspaceRoot: activeWorkspace?.path, canSubmit }
}

async function run() {
  installDialogStub()
  await import('../../lib/main/index.js')
  await app.whenReady()
  const target = await waitForWindow(WAIT_WINDOW_MS)
  if (target === undefined) throw new Error('the Sage window did not appear')
  window = target
  if (!await waitForLoaded(target)) throw new Error('the desktop composer did not mount')
  evidence.booted = true
  // S002/ADR-0463: a fresh root reads onboarding.completed=false; once the state poll lands the
  // shell swaps to the first-run wizard and unmounts the composer this probe drives. Complete
  // the guide through the real settings write; the next unbound state poll (3s cadence) flips
  // the gate back and remounts the composer. A webContents.reload() must NOT be used here: an
  // unowned top navigation contaminates the frame policy and every /.sage/* read answers 403.
  // The settle delay covers one full poll period so a state read that was already in flight
  // when the write landed cannot publish a stale completed:false after we start driving the DOM.
  evidence.onboardingWrite = (await route('/.sage/settings', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ family: 'onboarding', patch: { completed: true } }),
  })).body
  await delay(ONBOARDING_SETTLE_MS)
  if (!await waitForLoaded(target)) throw new Error('the desktop composer did not remount after onboarding')
  window.webContents.debugger.attach('1.3')
  await installRecorder()

  const bootstrap = await route('/.sage/bootstrap')
  evidence.bootstrap = bootstrap.body
  const state = await readState()
  evidence.state = state === null ? null : { service: state.service ?? null, activeContext: state.activeContext ?? null }
  if (state === null) { blocked('send', 'state-unavailable'); evidence.classification = 'blocked'; return }
  const surface = classify(state)
  // P1-T17: before declaring no-active-matter, try the product's own selection entry. The roster
  // lives on the workspace page; the button is a real control, so the probe clicks it for real.
  if (surface.active?.state !== 'active') {
    // A fresh trial root has no workspace at all. The real adopt entrance is the only product
    // path that creates one, so drive it first; only the OS modal is answered by the stub.
    if (workspaceDir !== undefined && workspaceDir.length > 0
      && !(Array.isArray(state?.workspaces?.entries) && state.workspaces.entries.length > 0)) {
      await adoptViaProduct()
      const adopted = await readState()
      if (adopted !== null) Object.assign(surface, classify(adopted))
      evidence.stateAfterAdopt = adopted === null ? null : { workspaces: adopted.workspaces ?? null, activeContext: adopted.activeContext ?? null }
    }
    const alreadyInDetail = await evaluate(`document.querySelector('.ws-detail') !== null`).catch(() => false)
    if (!alreadyInDetail) {
      await clickSelector('button[aria-label="工作区"]').catch(() => {})
      await delay(200)
      const hasEnter = await evaluate(`document.querySelector('article.ws-card button[aria-label^="进入工作区"]') !== null`).catch(() => false)
      if (hasEnter) {
        await clickSelector('article.ws-card button[aria-label^="进入工作区"]').catch(() => {})
      }
    }
    const rosterWaitEnd = Date.now() + ROSTER_WAIT_MS
    while (Date.now() < rosterWaitEnd) {
      const ready = await evaluate(`document.querySelector('.matter-roster') !== null`).catch(() => false)
      if (ready) break
      await delay(100)
    }
    evidence.dom = await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('button[aria-label^=\\"选择事项\\"]')];
      return {
        matterRows: document.querySelectorAll('.matter-row').length,
        rosterPresent: document.querySelector('.matter-roster') !== null,
        rosterText: document.querySelector('.matter-roster')?.textContent ?? null,
        selectButtons: buttons.length,
        selectEnabled: buttons.filter((button) => !button.disabled).length,
        newMatterEntry: document.querySelector('button[aria-label=\\"新建事项\\"]') !== null,
        activeButtons: [...document.querySelectorAll('button[aria-label=\\"当前事项\\"], button[aria-label^=\\"当前事项 \\"]')].length,
      };
    })()`).catch(() => null)
    const readable = evidence.dom
    if (readable !== null && readable.selectEnabled > 0) {
      await clickSelector('button[aria-label^="选择事项"]').catch(() => {})
      const end = Date.now() + SELECT_MATTER_WAIT_MS
      while (Date.now() < end) {
        const current = await readState()
        if (current?.activeContext?.state === 'active') {
          evidence.activeAfterSelect = {
            activeContext: current.activeContext,
            contextGeneration: current.activeContext?.contextGeneration ?? null,
          }
          break
        }
        await delay(100)
      }
    }
    let after = await readState()
    // Read the count from the post-adopt state: `state` was captured before the workspace existed.
    const workspaceCount = Array.isArray(after?.workspaces?.entries) ? after.workspaces.entries.length : 0
    if (after?.activeContext?.state !== 'active' && readable !== null
      && readable.matterRows === 0 && readable.newMatterEntry && workspaceCount === 1) {
      evidence.matterCreation = { attempted: true, workspaceCount }
      try {
        await clickSelector('button[aria-label="新建事项"]')
        await delay(120)
        // W3 (ADR-0508): the creation panel is a four-step wizard — 目标 → 证据 → 判据 → 责任角色.
        const clickNextStep = async () => {
          const end = Date.now() + WIZARD_STEP_WAIT_MS
          while (Date.now() < end) {
            const ready = await evaluate(`(() => {
              const b = document.querySelector('button[aria-label="下一步事项步骤"]');
              return b !== null && b.disabled !== true;
            })()`).catch(() => false)
            if (ready) break
            await delay(100)
          }
          await clickSelector('button[aria-label="下一步事项步骤"]')
          await delay(200)
        }
        await clickLabelField('目标', 'P1-T17 真机探针事项')
        await clickNextStep()
        await clickNextStep() // 证据 is optional — walk straight through
        await clickLabelField('交付物', '一页结论')
        await clickNextStep()
        await clickLabelField('责任角色', '探针操作员')
        await clickSelector('button[aria-label="生成确认卡"]')
        const cardEnd = Date.now() + CONFIRM_CARD_WAIT_MS
        let cardSeen = false
        while (Date.now() < cardEnd) {
          cardSeen = await evaluate(`document.querySelector('[aria-label="创建确认卡"]') !== null`).catch(() => false)
          if (cardSeen) break
          await delay(100)
        }
        evidence.matterCreation.cardSeen = cardSeen
        if (cardSeen) {
          await clickSelector('button[aria-label="确认创建事项"]')
          const activeEnd = Date.now() + CREATE_ACTIVE_WAIT_MS
          while (Date.now() < activeEnd) {
            after = await readState()
            if (after?.activeContext?.state === 'active') break
            await delay(150)
          }
          if (after?.activeContext?.state !== 'active') {
            // A failed create must name its own cause: the panel renders one note per outcome.
            evidence.matterCreation.panel = await evaluate(`(() => ({
              notes: [...document.querySelectorAll('.new-matter-note')].map(n => n.textContent),
              cardPresent: document.querySelector('[aria-label="创建确认卡"]') !== null,
              reconcilePresent: document.querySelector('button[aria-label="核对创建结果"]') !== null,
              linkNote: document.querySelector('.link-note')?.textContent ?? null,
              bodyNote: [...document.querySelectorAll('[role="status"]')].map(n => n.textContent).slice(0, 6),
            }))()`).catch(() => null)
          }
        }
      } catch (error) {
        evidence.matterCreation.error = String(error?.message ?? error).slice(0, 200)
      }
    }
    evidence.stateAfterSelect = after === null ? null : { activeContext: after.activeContext ?? null }
    if (after?.activeContext?.state !== 'active') {
      const reason = readable === null ? 'state-unavailable'
        : readable.matterRows === 0 && !readable.rosterPresent ? 'matter-list-unreadable'
          : readable.selectButtons === 0 && readable.matterRows === 0 ? 'matter-list-empty'
            : readable.selectButtons > 0 && readable.selectEnabled === 0 ? 'no-default-link'
              : 'context-select-refused'
      blocked('send', reason, { dom: readable, selectAttempted: readable !== null && readable.selectEnabled > 0, matterCreation: evidence.matterCreation ?? null })
      evidence.classification = 'blocked'
      return
    }
    Object.assign(surface, classify(after))
  }
  if (surface.workspaceRoot === undefined || surface.workspaceRoot === '') {
    blocked('send', 'no-trusted-workspace', evidence.submitSurface); evidence.classification = 'blocked'; return
  }

  // The boot `runtime inventory` read is fire-and-forget; the compatibility step reads whatever
  // variable it has left behind. A settable pre-wait makes the race observable instead of hidden.
  if (prewaitMs > 0) {
    evidence.prewaitMs = prewaitMs
    await delay(prewaitMs)
  }

  // Real input: leave workspace detail into the session surface if needed, focus textarea, insert text, send.
  const hasTextarea = await evaluate(`document.querySelector('textarea[aria-label="任务输入"]') !== null`).catch(() => false)
  if (!hasTextarea) {
    const hasEnterSession = await evaluate(`document.querySelector('button[aria-label="进入当前事项会话"]') !== null`).catch(() => false)
    if (hasEnterSession) await clickSelector('button[aria-label="进入当前事项会话"]').catch(() => {})
    else await clickSelector('button[aria-label="新任务"]').catch(() => {})
    const inputEnd = Date.now() + RETURN_COMPOSER_WAIT_MS
    while (Date.now() < inputEnd) {
      if (await evaluate(`document.querySelector('textarea[aria-label="任务输入"]') !== null`).catch(() => false)) break
      await delay(100)
    }
  }
  await clickSelector('textarea[aria-label="任务输入"]')
  await command('Input.insertText', { text: 'P1-T13 真机发送探针' })
  await delay(120)
  evidence.typed = await evaluate(`document.querySelector('textarea[aria-label="任务输入"]').value.length > 0`)
  await clickSelector('button[aria-label="发送任务"]')

  const end = Date.now() + SEND_CAPTURE_WAIT_MS
  let captured = []
  while (Date.now() < end) {
    captured = await readRecorder()
    if (captured.length > 0) break
    await delay(100)
  }
  evidence.sendRequest = captured[0] ?? null
  if (captured.length === 0) {
    const notice = await evaluate(`document.querySelector('.composer-local-note')?.textContent ?? null`).catch(() => null)
    blocked('send', 'no-send-request-observed', { typed: evidence.typed, notice, surface: evidence.submitSurface })
    evidence.classification = 'blocked'
    return
  }
  const receipt = captured[0].body
  evidence.receipt = {
    status: captured[0].status,
    state: receipt?.state ?? null,
    code: receipt?.code ?? null,
    sessionId: receipt?.sessionId ?? null,
    requestId: receipt?.requestId ?? null,
    mode: receipt?.mode ?? null,
  }
  evidence.classification = ['accepted', 'deferred', 'refused', 'unknown'].includes(receipt?.state)
    ? receipt.state
    : 'unrecognised'
  // ADR-0428 D5: verify that the newly admitted session-core routes reach their main-owned
  // stores (answering store-level verdicts rather than protected-effect-unavailable/denied).
  const activeMatterRef = surface.active?.matterId ?? 'matter:probe'
  const planModeRes = await route('/.sage/session/plan-mode', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ active: true }),
  }).catch(() => null)
  const sideChatCreateRes = await route('/.sage/side-chats', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'create', matterRef: activeMatterRef }),
  }).catch(() => null)
  const attachmentUploadRes = await route('/.sage/attachments/upload', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ itemId: 'att-nonexistent', matterRef: activeMatterRef, workspaceRoot: surface.workspaceRoot }),
  }).catch(() => null)
  const attachmentCancelRes = await route('/.sage/attachments/cancel', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ itemId: 'att-nonexistent' }),
  }).catch(() => null)
  const sessionEditSaveRes = await route('/.sage/session/edits', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'save', messageRef: 'msg-nonexistent', text: 'probe edit' }),
  }).catch(() => null)
  evidence.sessionCoreRoutes = {
    planMode: planModeRes?.body ?? null,
    sideChatCreate: sideChatCreateRes?.body ?? null,
    attachmentUpload: attachmentUploadRes?.body ?? null,
    attachmentCancel: attachmentCancelRes?.body ?? null,
    sessionEditSave: sessionEditSaveRes?.body ?? null,
  }

  // A receipt is only the send's acknowledgement. Host-turn evidence additionally needs the
  // facts that prove the turn actually reached the Host and settled. Each is read through the
  // product route, never inferred from the receipt:
  //   - attempt-status carries the Host-side requestId the attempt is running under;
  //   - /state's sessionChannel carries the turn-end verdict;
  //   - /state's durable assistant text proves the transcript persisted.
  // A send that is accepted but never observed to settle leaves these null; that is a named
  // gap, not a pass.
  if (evidence.classification === 'accepted') {
    const attempt = await route('/.sage/session/attempt-status', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    }).catch(() => null)
    evidence.attemptStatus = attempt === null
      ? null
      : {
          status: attempt.status,
          state: attempt.body?.state ?? null,
          code: attempt.body?.code ?? null,
          activeRequestId: attempt.body?.active?.requestId ?? null,
        }

    // The turn settles asynchronously: poll the same state route the product polls.
    const settleEnd = Date.now() + TURN_SETTLE_MS
    let last = null
    while (Date.now() < settleEnd) {
      last = await readState()
      const channel = last?.sessionChannel
      if (channel?.lastTurnEnd !== null && channel?.lastTurnEnd !== undefined) break
      await delay(250)
    }
    // Counts and lengths only: the transcript's own text never leaves the renderer here.
    const transcript = Array.isArray(last?.sessionChannel?.transcript) ? last.sessionChannel.transcript : []
    const assistantRows = transcript.filter((entry) => entry?.role === 'assistant')
    evidence.turnEnd = last === null
      ? null
      : {
          lastTurnEnd: last.sessionChannel?.lastTurnEnd ?? null,
          lastTurnEndEdge: last.sessionChannel?.lastTurnEndEdge ?? null,
          streamBroken: last.sessionChannel?.streamBroken ?? null,
          reconciled: last.sessionChannel?.reconciled ?? null,
          records: last.sessionChannel?.records ?? null,
          transcriptRows: transcript.length,
          assistantRows: assistantRows.length,
          assistantTextLength: assistantRows.reduce((n, entry) => n + (typeof entry?.text === 'string' ? entry.text.length : 0), 0),
          userMessageRefs: transcript.filter((entry) => entry?.role === 'user' && typeof entry?.messageRef === 'string' && entry.messageRef !== '').length,
        }
  }
}

function finish(error) {
  if (finished) return
  finished = true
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
