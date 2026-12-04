#!/usr/bin/env node
/**
 * Batch 4: packaged first-run CDP driver.
 *
 * Drives a REAL packaged Sage.app (trial artifact) through the first-run product loop and records
 * what actually happened:
 *   bootstrap → adopt (trial workspace env, no native dialog) → draft create/update/prepare/
 *   convert → matter link + set-default → context/select → session send → attempt/history reads.
 *
 * Why not an existing probe:
 *   - `accept-dmg.mjs` only mounts/launches a DMG and runs the read-only live check.
 *   - the dev probes import `lib/main/index.js`, so `app.isPackaged === false` and the trial
 *     artifact gate never runs.
 *   - `desktop-live-check.mjs` never sends.
 *
 * This driver attaches over CDP to the packaged renderer and calls the real `/.sage/*` routes from
 * inside it. It never mocks a route, never serves a fixture document, and never treats `blocked`
 * as a pass. The only seam it does not touch is the native picker: trial mode supplies the
 * workspace path through the environment, which is exactly the path under test.
 *
 * Usage:
 *   node packaged-first-run-probe.mjs <Sage.app> <SAGE_ROOT> <workspace> <evidence-dir> <port>
 *
 * Exit code 0 only when the send is `accepted`, the turn reached `completed`, the durable run is
 * readable, and the attempt settled `succeeded`. Everything else exits non-zero and names why.
 *
 * A completed turn additionally writes a whitelisted `sage.host-turn-evidence.v2` document (the
 * A2-T5 six-item shape) for the state matrix to cite — default target
 * `docs/notes/implemented/packaging/evidence/`, overridable with
 * SAGE_FIRST_RUN_HOST_TURN_EVIDENCE_DIR (tests redirect it to a temp directory). An incomplete
 * turn writes nothing; the raw result file's `hostTurnEvidence` field names the reason.
 */
import { execFileSync, spawn } from 'node:child_process'
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { buildHostTurnEvidence, writeHostTurnEvidence } from './packaged-first-run-evidence.mjs'

const argv = process.argv.slice(2)
const [appArgument, rootArgument, workspaceArgument, evidenceArgument, portArgument] = argv
if ([appArgument, rootArgument, workspaceArgument, evidenceArgument, portArgument].some((value) => value === undefined)) {
  process.stderr.write('usage: node packaged-first-run-probe.mjs <Sage.app> <SAGE_ROOT> <workspace> <evidence-dir> <port> [--root-mode fresh|prepared]\n')
  process.exit(2)
}
/** `fresh` (default) keeps the first-install claim honest: the root must be absent or empty.
 *  `prepared` is an explicit opt-in for a root that was set up on purpose — a fresh root cannot
 *  carry a credential a human wrote through the app, and verifying a real turn needs one. It is
 *  never inferred from the root's contents: reading a non-empty root as "prepared" would turn
 *  every stale root into a silent first-run reading again. */
const rootModeIndex = argv.indexOf('--root-mode')
const rootMode = rootModeIndex === -1 ? 'fresh' : argv[rootModeIndex + 1]
if (rootMode !== 'fresh' && rootMode !== 'prepared') {
  process.stderr.write(`invalid --root-mode: ${String(rootMode)} (expected fresh or prepared)\n`)
  process.exit(2)
}
const appPath = resolve(appArgument)
const sageRoot = resolve(rootArgument)
const workspace = resolve(workspaceArgument)
const evidenceDir = resolve(evidenceArgument)
const port = Number(portArgument)
if (!Number.isSafeInteger(port) || port <= 0 || port > 65535) {
  process.stderr.write(`invalid CDP port: ${String(portArgument)}\n`)
  process.exit(2)
}
if (!isAbsolute(sageRoot) || !isAbsolute(workspace)) {
  process.stderr.write('SAGE_ROOT and workspace must resolve to absolute paths\n')
  process.exit(2)
}
mkdirSync(evidenceDir, { recursive: true })

/** The settlement window must clear the harness's own stream-idle watchdog before it can claim
 *  "hung": `llm-deepseek/src/defaults.ts` sets DEFAULT_STREAM_IDLE_TIMEOUT_MS = 300_000, and the
 *  watchdog arms at `next()` entry (before the first byte), so a 240 s window ends inside the
 *  harness's own timeout and cannot distinguish a hang from a not-yet-fired idle timeout. */
const SEND_TIMEOUT_MS = 480_000
const CHAIN_TIMEOUT_MS = 60_000
const READY_TIMEOUT_MS = 120_000
/** The runtime-inventory scan is the slowest thing on the first-run path: measured 8.8 s on a
 *  warm root and still unfinished after 24 s on a cold packaged root. The driver waits for it
 *  before sending, because "the user waited for the environment check" is what a first-run
 *  closure claims — sending earlier only proves the backend refuses by the right name.
 *  Same order of magnitude as SEND_TIMEOUT_MS: the scan is local I/O plus one Host round trip. */
const READINESS_TIMEOUT_MS = 120_000
/** 500 ms keeps the wait cheap (the whole scan is seconds, not milliseconds) while still catching
 *  the settlement promptly once it lands. A fixed sleep would not. */
const READINESS_POLL_MS = 500

const evidence = {
  kind: 'sage.packaged-first-run.v1',
  startedAt: new Date().toISOString(),
  inputs: { appPath, sageRoot, workspace, port },
  /** The root-freshness fact the run was admitted on (`absent` / `empty-directory`), or the
   *  deviation that refused it. Declared up front so a refusal still shows what it saw. */
  rootFreshness: null,
  launch: { pid: null, pgid: null, command: null, exit: null },
  /** The launched app's own `Contents/Resources/sage-build.json` facts. Declared up front so a
   *  run that never reaches the artifact read still shows "not read" instead of a missing key. */
  artifact: null,
  /** `GET /.sage/session/stream` observations from CDP Network events in this same run. The route
   *  is the only one `QDR.S01.session.streaming` can bind to (ADR-0399 D3); a send-only reading
   *  cannot stand in for it. No frame text is recorded. */
  stream: {
    route: 'GET /.sage/session/stream',
    observed: false,
    requests: 0,
    responses: [],
    enabledAt: null,
    firstRequestAt: null,
    firstResponseAt: null,
    lastResponseAt: null,
    reason: 'not-observed',
  },
  /** Every `/.sage/*` route the driver observed over CDP in this run, keyed by `METHOD path`.
   *  The stream block above stays a narrow, named reading; this is the broad observation a
   *  multi-row evidence document needs (ADR-0427 D2). A plain object, not a Map: the whole
   *  evidence tree is written with JSON.stringify, which turns a Map into `{}` silently. */
  routeReadings: { routes: {} },
  bootstrap: null,
  steps: { adopt: null, draft: null, link: null, select: null, send: null, attempt: null, history: null },
  /** B1: the two matrix rows this driver closes — real DOM readings, not route echoes. */
  visualReadings: null,
  classification: null,
  admissionStage: null,
  compatibilityBranch: null,
  probeReadout: null,
  /** Milliseconds spent waiting for the runtime-inventory scan to settle. Declared up front (not
   *  only assigned on success) so the key is always present: an assignment-only field disappears
   *  from the result file when the run never reaches it, and "missing" reads as "not measured". */
  readinessWaitMs: null,
  /** How many `/.sage/state` reads the settlement loop made. That read is what fires the
   *  post-turn observer which closes the attempt, so this number is the loop's own activity
   *  proof — zero would mean the closure could never have been triggered. */
  closureTriggerReads: 0,
  code: null,
  requestId: null,
  sourceRpcId: null,
  turnEnd: null,
  /** ADR-0377 era instrumentation: the session-channel turnProcess fold at hang time — the only
   *  observable that bisects "stuck before the first step" (steps: 0, endedAt: null) from
   *  "stuck inside a step". Declared up front so the key survives any hang path. */
  turnProcess: null,
  durable: { runReadable: false, runCompleted: false, assistantVisible: false },
  attemptOutcome: null,
  /** The run's fatal error, when one killed it before any step could answer. Declared up front:
   *  a probe that dies without a result file reads as "never ran", so every fatal path must still
   *  land here and in the written result. */
  fatal: null,
  /** The host-turn evidence write outcome: null until the write path runs, then
   *  `{ written, fileName, reason }` — a not-written run keeps its named reason instead of
   *  leaving "no file" ambiguous. */
  hostTurnEvidence: null,
  blockers: [],
  cleanup: { termSent: false, killSent: false, groupAlive: false, cdpClosed: false },
  finishedAt: null,
}

const blocked = (step, reason, detail = null) => {
  evidence.blockers.push({ step, reason, detail })
  process.stderr.write(`[first-run] blocked ${step}: ${reason}\n`)
}

/** The two bodies a stuck settlement loop must report, stripped to the fields that tell the three
 *  failure shapes apart. Neither carries message text: the attempt body is ids and statuses, and
 *  the session-channel body is reduced to its edge/execution facts. An unavailable answer keeps
 *  its own code so "endpoint down" is not reported as "still running". */
function sanitizeAttemptStatus(body) {
  if (body === null || typeof body !== 'object') return null
  if (body.state !== 'read') return { state: body.state ?? null, code: body.code ?? null }
  const active = body.active
  return {
    state: body.state,
    active: active === null || active === undefined
      ? null
      : {
          requestId: typeof active.requestId === 'string' ? active.requestId : null,
          evidence: active.evidence ?? null,
          dispatchUnknown: active.dispatchUnknown === true,
        },
    last: body.last === null || body.last === undefined
      ? null
      : { attemptId: body.last.attemptId ?? null, status: body.last.status ?? null },
  }
}

function sanitizeSessionChannel(body) {
  const channel = body?.sessionChannel
  if (channel === null || channel === undefined) return null
  return {
    state: channel.state ?? null,
    execution: channel.execution ?? null,
    lastTurnEnd: channel.lastTurnEnd ?? null,
    lastTurnEndEdge: channel.lastTurnEndEdge ?? null,
    turnProcess: channel.turnProcess ?? null,
  }
}

/** Same shape as accept-dmg's buildLaunchEnvironment, plus the three trial variables. */
function launchEnvironment(source, root, trialWorkspace) {
  const environment = {
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    SAGE_ROOT: root,
    SAGE_TRIAL_MODE: '1',
    SAGE_TRIAL_BUILD: '1',
    SAGE_TRIAL_WORKSPACE: trialWorkspace,
    // The packaged app emits its own branch-level diagnosis on stderr when this is on:
    // `ADMISSION-PROBE` (the full admission result) and `COMPATIBILITY-PROBE` (one line per
    // unavailable branch). Without it a `protected-effect-unavailable` carries no stage in the
    // HTTP body, so the driver can only report the generic code.
    SAGE_DISPATCH_PROBE: '1',
  }
  for (const key of ['HOME', 'TMPDIR', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', '__CF_USER_TEXT_ENCODING']) {
    if (typeof source[key] === 'string' && source[key] !== '') environment[key] = source[key]
  }
  return environment
}

/** Set when the spawn itself failed (most often ENOENT: the app path does not exist). Without a
 *  listener, that async 'error' event is an uncaughtException: the process dies before `cleanup`,
 *  and a run with no result file reads as "the probe never ran" — the failure-of-the-failure this
 *  driver must not have. Recorded, then surfaced by `waitForPage` so the run reaches cleanup. */
let launchFailure = null

function startApp() {
  const executable = join(appPath, 'Contents', 'MacOS', 'Sage')
  const stdoutFd = openSync(join(evidenceDir, 'launch-stdout.log'), 'w')
  const stderrFd = openSync(join(evidenceDir, 'launch-stderr.log'), 'w')
  const child = spawn(executable, [`--remote-debugging-port=${String(port)}`], {
    cwd: join(appPath, 'Contents', 'MacOS'),
    env: launchEnvironment(process.env, sageRoot, workspace),
    detached: true,
    stdio: ['ignore', stdoutFd, stderrFd],
  })
  closeSync(stdoutFd)
  closeSync(stderrFd)
  child.unref()
  evidence.launch.pid = child.pid ?? null
  evidence.launch.pgid = child.pid ?? null
  evidence.launch.command = executable
  child.once('error', (error) => {
    launchFailure = `spawn-failed:${String(error?.code ?? error?.message ?? error).slice(0, 200)}`
    blocked('launch', launchFailure)
  })
  child.once('exit', (code, signal) => { evidence.launch.exit = { code, signal } })
  return child.pid
}

/** Is the launched process group still alive?
 *
 *  Three answers, not two. `ESRCH` means gone; a successful probe means alive; **`EPERM` means we
 *  are not allowed to ask** — the group id no longer belongs to anything we can signal (it was
 *  reaped and possibly reused, or the sandbox refused the call). Reporting `EPERM` as "alive"
 *  would keep cleanup waiting 20 s and then claim an orphan; throwing — which is what this did —
 *  killed the whole driver inside its own `finally`, so a run whose turn had completed cleanly
 *  exited 1 and looked like a product failure (measured 2026-10-23).
 *
 *  The caller must record `'unknown'` as unknown. It must never be silently folded into either
 *  boolean: "could not determine" and "determined" are different facts (P-02).
 */
function groupAlive(pgid) {
  try {
    process.kill(-pgid, 0)
    return 'alive'
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ESRCH') return 'gone'
    if (error !== null && typeof error === 'object' && error.code === 'EPERM') return 'unknown'
    return 'unknown'
  }
}

function signalGroup(pgid, signal) {
  try {
    process.kill(-pgid, signal)
    return true
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ESRCH') return false
    throw error
  }
}

async function waitForPage(deadlineMs) {
  const end = Date.now() + deadlineMs
  while (Date.now() < end) {
    // A failed spawn means the page can never appear; without this check the wait would burn the
    // whole deadline before failing, and a killed run loses the result file to a timeout instead
    // of naming the launch error.
    if (launchFailure !== null) throw new Error(`app launch failed: ${launchFailure}`)
    try {
      const response = await fetch(`http://127.0.0.1:${String(port)}/json/list`, { signal: AbortSignal.timeout(2000) })
      const targets = await response.json()
      const page = Array.isArray(targets)
        ? targets.find((target) => typeof target?.url === 'string' && target.url.startsWith('dsh-app://app/index.html'))
        : undefined
      if (page?.webSocketDebuggerUrl !== undefined) return page
    } catch {
      // The port is not listening yet; retry until the deadline.
    }
    await delay(250)
  }
  throw new Error('CDP page did not appear within the deadline')
}

async function connect(webSocketDebuggerUrl, onEvent = () => {}) {
  const socket = new WebSocket(webSocketDebuggerUrl)
  const pending = new Map()
  let nextId = 0
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data))
    // CDP events carry no `id`; the old handler returned on them, so every Network event was
    // discarded even after Network.enable. The stream observation needs them.
    if (message.id === undefined) { onEvent(message); return }
    const waiter = pending.get(message.id)
    if (waiter === undefined) return
    pending.delete(message.id)
    clearTimeout(waiter.timer)
    if (message.error) waiter.reject(new Error(message.error.message))
    else waiter.resolve(message.result)
  })
  await new Promise((resolveOpen, rejectOpen) => {
    const timer = setTimeout(() => rejectOpen(new Error('CDP connection timeout')), 10_000)
    socket.addEventListener('open', () => { clearTimeout(timer); resolveOpen() }, { once: true })
    socket.addEventListener('error', () => { clearTimeout(timer); rejectOpen(new Error('CDP connection failed')) }, { once: true })
  })
  const send = (method, params = {}) => new Promise((resolveSend, rejectSend) => {
    const id = ++nextId
    const timer = setTimeout(() => { pending.delete(id); rejectSend(new Error(`CDP timeout: ${method}`)) }, 15_000)
    pending.set(id, { resolve: resolveSend, reject: rejectSend, timer })
    socket.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (response.exceptionDetails !== undefined) throw new Error(`evaluate failed: ${String(response.exceptionDetails.text)}`)
    return response.result.value
  }
  return { socket, send, evaluate }
}

/** One real `/.sage/*` call from inside the packaged renderer. */
function routeCall(evaluate) {
  return async (path, body) => evaluate(`fetch(${JSON.stringify(path)}, ${JSON.stringify({
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
  })}).then(async (response) => ({ status: response.status, body: await response.json().catch(() => null) }))`)
}

/** Poll `readout.plugins` until the runtime-inventory scan settles. Returns the last read body on
 *  success, `undefined` after writing the named blocker on timeout.
 *
 *  `read` is the only settled-and-usable state (a current observation exists). Every other value
 *  is a distinct fact in the readout (`inventory-not-read` while the scan runs, the scan's own
 *  code when it failed, `host-epoch-unavailable` / `inventory-epoch-stale` when the epoch moved)
 *  and none of them is worth waiting longer for — so a timeout reports whatever the last read was
 *  instead of guessing which one it should have been. */
async function waitForReadiness(call) {
  const end = Date.now() + READINESS_TIMEOUT_MS
  let last = null
  while (Date.now() < end) {
    const state = await call('/.sage/state').catch(() => ({ body: null }))
    const plugins = state?.body?.readout?.plugins ?? null
    last = plugins
    if (plugins?.state === 'read') return state.body
    await delay(READINESS_POLL_MS)
  }
  blocked('readiness', 'runtime-inventory-not-settled', last)
  return undefined
}

async function waitFor(probe, deadlineMs, label) {
  const end = Date.now() + deadlineMs
  while (Date.now() < end) {
    const value = await probe().catch(() => undefined)
    if (value !== undefined && value !== null && value !== false) return value
    await delay(200)
  }
  throw new Error(`timed out waiting for ${label}`)
}

function failureCodeOf(body, fallback) {
  if (body !== null && typeof body === 'object') {
    if (typeof body.code === 'string' && body.code !== '') {
      evidence.code = body.code
      // 能力探测：当前 `SessionSendOutcome`（contracts.ts:966）只有 `{state, code}`，不含
      // `stage`，所以这一行当前恒不命中。契约扩展后自动生效，不需要再改这里。
      if (typeof body.stage === 'string' && body.stage !== '') evidence.admissionStage = body.stage
      return body.code
    }
    // 同上：契约扩展后自动生效，当前恒不命中。
    if (typeof body.stage === 'string' && body.stage !== '') return `${fallback}:${body.stage}`
  }
  return fallback
}

async function runChain(call, evaluate) {
  // 1. Bootstrap: trial mode signs the ordinary vault in with synthetic facts.
  const bootstrap = await call('/.sage/bootstrap')
  evidence.bootstrap = bootstrap.body
  const auth = bootstrap.body?.auth?.status ?? 'unavailable'
  if (auth !== 'signed-in') {
    blocked('bootstrap', 'trial-mode-not-active', { auth, status: bootstrap.status })
    blocked('bootstrap', `identity-${String(auth)}`)
    return false
  }

  // 2. Adopt: SAGE_TRIAL_WORKSPACE feeds the picker, so no native dialog is needed.
  const adopt = await call('/.sage/workspace/adopt', {})
  evidence.steps.adopt = adopt.body
  if (adopt.body?.state !== 'adopted') {
    blocked('adopt', 'no-trusted-workspace', adopt.body)
    return false
  }
  const workspaceId = adopt.body.workspaceId
  const workspaceRoot = typeof adopt.body.path === 'string' ? adopt.body.path : workspace

  // 3. Draft chain: create → update → prepare-confirm → convert.
  const created = await call('/.sage/draft/create', { rawInput: 'P2 打包版首运闭环事项' })
  const draft = Array.isArray(created.body?.drafts) ? created.body.drafts[0] : undefined
  evidence.steps.draft = { create: { status: created.status, state: created.body?.state }, draftId: draft?.draftId ?? null }
  if (created.body?.state !== 'unlocked' || draft?.draftId === undefined) {
    blocked('draft', `draft-create-refused:${failureCodeOf(created.body, 'draft-create-failed')}`, created.body)
    return false
  }
  const draftId = draft.draftId
  const updated = await call('/.sage/draft/update', {
    draftId,
    fields: { goal: 'P2 打包版首运闭环事项', deliverable: '一页闭环读数', responsibility: '探针操作员' },
  })
  evidence.steps.draft.update = { status: updated.status, state: updated.body?.state }
  if (updated.body?.state !== 'unlocked') {
    blocked('draft', `draft-update-refused:${failureCodeOf(updated.body, 'draft-update-failed')}`, updated.body)
    return false
  }
  const prepared = await call('/.sage/draft/prepare-confirm', { draftId })
  evidence.steps.draft.prepare = { status: prepared.status, state: prepared.body?.state, confirmationId: prepared.body?.card?.confirmationId ?? null }
  if (prepared.body?.state !== 'prepared') {
    blocked('draft', `draft-prepare-refused:${failureCodeOf(prepared.body, 'draft-prepare-failed')}`, prepared.body)
    return false
  }
  const convert = await call('/.sage/draft/convert', {
    draftId,
    ...(typeof prepared.body?.card?.confirmationId === 'string' ? { confirmationId: prepared.body.card.confirmationId } : {}),
  })
  evidence.steps.draft.convert = convert.body
  if (convert.body?.state !== 'converted' || typeof convert.body?.matterRef !== 'string') {
    blocked('draft', `draft-convert-${String(convert.body?.state ?? 'failed')}:${failureCodeOf(convert.body, 'draft-convert-failed')}`, convert.body)
    return false
  }
  const matterRef = convert.body.matterRef

  // 4. Bind the matter to the workspace, then select it as the active context.
  const link = await call('/.sage/matter/link', { action: 'link', matterRef, workspaceRef: workspaceId })
  const setDefault = await call('/.sage/matter/link', { action: 'set-default', matterRef, workspaceRef: workspaceId })
  evidence.steps.link = { link: link.body, setDefault: setDefault.body }
  // `/.sage/matter/link` answers 200 for a domain refusal too; the body's `state` is the only
  // success signal (`MatterLinkState.state === 'read'`, contracts.ts). A status-only check let a
  // refused link through and the chain then failed later on an unrelated step.
  if (link.body?.state !== 'read') {
    blocked('link', `matter-link-refused:${failureCodeOf(link.body, 'matter-link-failed')}`, link.body)
    return false
  }
  if (setDefault.body?.state !== 'read') {
    blocked('link', `matter-link-default-refused:${failureCodeOf(setDefault.body, 'matter-link-failed')}`, setDefault.body)
    return false
  }
  const state = await call('/.sage/state')
  const generation = Number(state.body?.activeContext?.contextGeneration ?? 0)
  const select = await call('/.sage/context/select', { matterId: matterRef, expectedContextGeneration: generation })
  evidence.steps.select = select.body
  if (select.body?.state !== 'selected' || select.body?.context?.state !== 'active') {
    blocked('select', `context-select-refused:${failureCodeOf(select.body, 'context-select-failed')}`, select.body)
    return false
  }
  evidence.steps.select.contextGeneration = select.body?.context?.contextGeneration ?? null

  // 4b. Wait for the runtime-inventory scan to settle before sending. `readout.plugins` is the
  // observable surface of that scan (`/.sage/state` → `readout.plugins`, ReadoutState in
  // appservice/contracts.ts): it reads `unavailable/inventory-not-read` until the scan settles and
  // `read` once a current observation exists. A first-run closure means the user waited for the
  // environment check; sending earlier would only exercise the refusal path.
  const readinessStarted = Date.now()
  const readiness = await waitForReadiness(call)
  evidence.readinessWaitMs = Date.now() - readinessStarted
  if (readiness === undefined) return false

  // 4c. Supply the model credential through the product's own write route.
  //
  // A `fresh` root cannot carry a credential a human typed through the app, so without this step
  // the send is accepted and the turn dies at the model call — an accepted-then-error turn that
  // says nothing about whether the product works. The value comes from this process's
  // environment and is deliberately NEVER recorded: the evidence keeps only the route's answer
  // (state + name), never the secret, so the JSON stays safe to commit.
  const credentialSecret = process.env.DEEPSEEK_API_KEY
  if (typeof credentialSecret === 'string' && credentialSecret !== '') {
    const described = await call('/.sage/credentials', { action: 'describe', name: 'DEEPSEEK_API_KEY' })
    const written = described.body?.state === 'present'
      ? described
      : await call('/.sage/credentials', { action: 'set', name: 'DEEPSEEK_API_KEY', value: credentialSecret })
    evidence.steps.credential = {
      describeState: described.body?.state ?? null,
      wrote: described.body?.state !== 'present',
      state: written.body?.state ?? null,
      code: written.body?.code ?? null,
      name: 'DEEPSEEK_API_KEY',
    }
    if (written.body?.state === 'refused') {
      blocked('credential', `credential-refused:${failureCodeOf(written.body, 'credential-refused')}`, { state: written.body?.state, code: written.body?.code })
      return false
    }
  } else {
    evidence.steps.credential = { describeState: null, wrote: false, state: 'absent-from-environment', name: 'DEEPSEEK_API_KEY' }
    blocked('credential', 'model-credential-absent')
    return false
  }

  // 5. Send once, idle queue mode. The request body is recorded verbatim.
  //
  // The prompt must be answerable WITHOUT any context from this repository. The previous text was
  // an internal ticket name from October ("P2 打包版首运闭环发送"); the model did the right thing
  // and asked which phase was meant, which this probe has no way to answer — so the turn sat in
  // `executing` forever, 20 iterations deep, and every reading said "attempt not settled".
  // That is the probe's defect, not the product's: a trial turn must be self-contained.
  const send = await call('/.sage/session/send', {
    matterRef,
    workspaceRoot,
    // Self-contained, and long enough that the mounted UI's 2 s state poll can observe
    // `execution === 'executing'` and subscribe to GET /.sage/session/stream. The previous
    // one-word answer finished before the UI's first poll, so the route the streaming row must
    // bind to was never opened (measured 2026-10-24: turn completed, stream requests 0).
    text: '用 Markdown 写一个三步计划，每一步一句短句。',
  })
  evidence.steps.send = { status: send.status, body: send.body }
  const sendState = send.body?.state
  evidence.classification = ['accepted', 'deferred', 'refused', 'unknown'].includes(sendState) ? sendState : 'unrecognised'
  if (sendState !== 'accepted') {
    // A named stage is required for refusals; `protected-effect-unavailable` without one is not
    // reportable evidence.
    blocked('send', sendState === 'refused'
      ? `send-refused:${failureCodeOf(send.body, 'send-refused')}`
      : `send-${String(sendState)}`, send.body)
    return false
  }
  evidence.requestId = typeof send.body?.requestId === 'string' ? send.body.requestId : null
  return { matterRef, workspaceRoot, requestId: evidence.requestId }
}

async function collectOutcome(call) {
  // Attempt status: the reconciliation read for this send. Poll until the attempt CLOSES.
  //
  // Two facts make this loop non-obvious:
  //
  // 1. `/.sage/session/attempt-status` is READ-ONLY — it closes nothing (index.ts
  //    `sessionAttemptStatus`). The only writer is the observer behind `/.sage/state`'s
  //    `sessionChannel` provider, which calls `observePostTurn()`, and that is what appends
  //    `attempt-succeeded` / `attempt-failed`. So a loop that polls attempt-status alone can
  //    never see `active` become null: it deadlocks against the very thing it waits for.
  //    Every iteration therefore reads `/.sage/state` too, BEFORE judging this iteration.
  // 2. `last` is the most recently CLOSED attempt. Reading it while `active` is still set can
  //    return null (or an older attempt) and settle the driver on the wrong record, so the only
  //    honest terminal state is `active === null` — the same form the renderer uses
  //    (session-controller.ts resolveUncertainty). Reaching for `evidence === 'turn-ended'`
  //    instead would skip the domain closure and leave `attemptSucceeded` permanently false.
  const end = Date.now() + SEND_TIMEOUT_MS
  let lastAttempt = null
  let lastSession = null
  let settle
  while (Date.now() < end) {
    const attempt = await call('/.sage/session/attempt-status', {}).catch(() => ({ body: null }))
    lastAttempt = attempt.body
    if (lastAttempt?.state === 'read' && lastAttempt.active != null) {
      evidence.sourceRpcId = typeof lastAttempt.active.requestId === 'string'
        ? lastAttempt.active.requestId
        : evidence.sourceRpcId
    }
    // The closure trigger. This ordering is the fix: the state read must happen after this
    // iteration's attempt read and before this iteration's judgement, so the observer it fires
    // gets a chance to land before the next poll.
    const state = await call('/.sage/state').catch(() => ({ body: null }))
    lastSession = state.body
    evidence.closureTriggerReads += 1
    if (lastAttempt?.state === 'read' && lastAttempt.active === null
      && lastAttempt.last !== null && lastAttempt.last !== undefined) {
      settle = lastAttempt
      break
    }
    await delay(READINESS_POLL_MS)
  }
  if (settle === undefined) {
    // Report which of the three states the loop was actually stuck in. Without both bodies the
    // name `attempt-not-settled` cannot tell "endpoint unavailable" from "still running" from
    // "turn ended but closure never fired" — the three need different fixes.
    const channel = sanitizeSessionChannel(lastSession)
    evidence.turnProcess = channel?.turnProcess ?? null
    blocked('attempt', 'attempt-not-settled', {
      attemptStatus: sanitizeAttemptStatus(lastAttempt),
      sessionChannel: channel,
    })
    return false
  }
  evidence.steps.attempt = settle
  evidence.attemptOutcome = settle.last?.status ?? null

  // `lastTurnEndEdge` lives on the session-channel projection, not at the state root
  // (contracts.ts `SessionChannelStatus.lastTurnEndEdge`). Reading the root answered null on
  // every run, which made the `:completed` check below unreachable.
  evidence.turnEnd = lastSession?.sessionChannel?.lastTurnEndEdge ?? null

  // Durable run: list, then read the newest run's detail. A blank page is not a durable reply.
  const list = await call('/.sage/session/history', { action: 'list' })
  const run = Array.isArray(list.body?.runs) ? list.body.runs[0] : undefined
  evidence.steps.history = { list: list.body }
  if (list.body?.state !== 'read' || run === undefined) {
    blocked('history', `history-run-missing:${failureCodeOf(list.body, 'history-unavailable')}`)
    return false
  }
  const detail = await call('/.sage/session/history', { action: 'detail', runSeq: run.runSeq })
  evidence.steps.history.detail = detail.body
  evidence.durable.runReadable = detail.body?.state === 'read'
  evidence.durable.runCompleted = detail.body?.endReason === 'completed'
  evidence.durable.assistantVisible = typeof detail.body?.outputPreview === 'string' && detail.body.outputPreview.length > 0

  const turnEnded = typeof evidence.turnEnd === 'string' && evidence.turnEnd.endsWith(':completed')
  const attemptSucceeded = evidence.attemptOutcome === 'succeeded'
  if (!turnEnded) blocked('turn', `turn-end-not-completed:${String(evidence.turnEnd)}`)
  if (!evidence.durable.runCompleted) blocked('history', `run-not-completed:${String(detail.body?.endReason)}`)
  if (!evidence.durable.assistantVisible) blocked('history', 'durable-assistant-empty')
  if (!attemptSucceeded) blocked('attempt', `attempt-${String(evidence.attemptOutcome)}`)
  return turnEnded && evidence.durable.runCompleted && evidence.durable.assistantVisible && attemptSucceeded
}

/** #9: a first-run reading is only attributable to a first install when the root is fresh.
 *  "No marker" is NOT fresh — the p4 root (`sage-cred-KQkUip`) carried `drifts/`, `harness/`
 *  and an `existing` bundled profile while having no marker, so every refusal or success on it
 *  could have come from the old contents. Only two states are fresh: the path is absent, or it
 *  is an empty directory. This is a contents fact, not a heuristic. */
function checkFreshRoot(root) {
  let entry
  try {
    entry = lstatSync(root)
  } catch (error) {
    if (error?.code === 'ENOENT') return { fresh: true, state: 'absent' }
    return { fresh: false, state: `unreadable:${String(error?.code ?? error?.message ?? error)}` }
  }
  if (!entry.isDirectory()) return { fresh: false, state: 'not-a-directory' }
  try {
    const entries = readdirSync(root)
    return entries.length === 0
      ? { fresh: true, state: 'empty-directory' }
      : { fresh: false, state: `non-empty:${String(entries.length)}` }
  } catch (error) {
    return { fresh: false, state: `unreadable:${String(error?.code ?? error?.message ?? error)}` }
  }
}

/** B1 readings: the two matrix rows this driver exists to close.
 *
 *  `QDR.S10.context.usage` needs the composer chip to show a real occupancy figure after a real
 *  turn, and `QDR.O02.files.menu.open` needs the 资料 → 工作区文件 submenu to answer its
 *  read route. Neither is visible from the route bodies alone: the chip only renders when both
 *  halves of the projection arrive, and the menu only exists inside the composer.
 *
 *  Both readings are DOM facts, taken from the packaged renderer after the turn settled. An
 *  absent chip is recorded as `null` with the reason — never as a zero, which would read like a
 *  measured occupancy of 0% (P-02: "no reading" and "reading is zero" must not share a shape). */
async function collectVisualReadings(call, evaluate) {
  const readings = { contextUsage: null, contextUsageSource: null, filesMenu: null }

  // S10: read the chip the user would see. The class is the renderer's own contract
  // (composer-context-ring.tsx `.context-ring`), and the title carries the raw token pair.
  readings.contextUsage = await evaluate(`(() => {
    const node = document.querySelector('.context-ring')
    const hint = [...document.querySelectorAll('p')]
      .map((entry) => entry.textContent ?? '')
      .find((text) => text.includes('结果未知') || text.includes('先接入工作区并创建事项') || text.includes('发送尚未接通') || text.includes('开工确认卡') || text.includes('上下文'))
      ?? null
    if (node === null) return { rendered: false, text: null, title: null, composerHint: hint, composerMounted: hint !== null, visibility: document.visibilityState, focused: document.hasFocus() }
    return { rendered: true, text: node.textContent?.trim() ?? null, title: node.getAttribute('title'), composerHint: hint, composerMounted: true, visibility: document.visibilityState, focused: document.hasFocus() }
  })()`)

  // Does the chip appear if we wait? The renderer polls `/.sage/state` on a 2 s timer, and this
  // window is created with the default `backgroundThrottling: true` — a window that never becomes
  // visible gets its timers throttled, so a snapshot taken the instant the turn settles can be
  // older than the data. Distinguishing "never renders" from "renders late" decides whether the
  // remaining defect is in the render path or in the driver's timing (P-72: an instrument window
  // narrower than the object it measures reads as absence).
  readings.contextUsageAfterWait = null
  if (readings.contextUsage?.rendered !== true) {
    const waitEnd = Date.now() + 30_000
    while (Date.now() < waitEnd) {
      await delay(2_000)
      const again = await evaluate(`(() => {
        const node = document.querySelector('.context-ring')
        return node === null
          ? { rendered: false, visibility: document.visibilityState }
          : { rendered: true, text: node.textContent?.trim() ?? null, title: node.getAttribute('title'), visibility: document.visibilityState }
      })()`).catch(() => ({ rendered: false, visibility: null }))
      if (again?.rendered === true) {
        readings.contextUsageAfterWait = { ...again, waitedMs: 30_000 - (waitEnd - Date.now()) }
        break
      }
    }
    if (readings.contextUsageAfterWait === null) readings.contextUsageAfterWait = { rendered: false, waitedMs: 30_000 }
  }

  // S10, the other half: the value the renderer had to work with. `rendered:false` alone cannot
  // tell "the host sends no projection, so the chip is honestly absent" from "the projection
  // arrived and the renderer dropped it". Those need opposite fixes, and this reading is what
  // separates them.
  const stateBody = await call('/.sage/state').catch(() => ({ body: null }))
  // Dump the raw body beside the evidence so the real `classifyDesktopState` can be run against
  // it afterwards. Transcribing that function's guards into this file proved unreliable — three
  // rounds of "all guards green" while the renderer still had no session — and a transcription
  // that keeps agreeing with itself is not evidence about the code it imitates.
  // Local debug artifact: it can carry absolute workspace paths, so it stays in the evidence
  // directory (outside the repo) and is never committed.
  try {
    if (stateBody?.body !== null && stateBody?.body !== undefined) {
      writeFileSync(join(evidenceDir, 'state-body.json'), JSON.stringify(stateBody.body, null, 2))
    }
  } catch {
    // A debug dump that cannot be written must not change the run's verdict.
  }
  const rawUsage = stateBody?.body?.sessionChannel?.contextUsage ?? null
  const channelState = stateBody?.body?.sessionChannel?.state ?? null
  readings.contextUsageSource = rawUsage === null
    ? { present: false, channelState }
    : { present: true, channelState, pressureTokens: rawUsage.pressureTokens ?? null, contextWindow: rawUsage.contextWindow ?? null }

  // Why the renderer has no `session` at all — the chip cannot render without one.
  // `parseDesktopSession` (product/app/desktop/session/session.ts) returns null on the FIRST failing
  // precondition, so the useful reading is not "session is absent" but "which condition refused
  // it". The checks below are a transcription of that function's guards; each is reported by
  // name so the next step is a fix, not another round of guessing.
  readings.sessionPreconditions = await evaluate(`(() => {
    const state = ${JSON.stringify(stateBody?.body ?? null)}
    if (state === null) return { stateRead: false }
    const rec = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
    const ref = (value) => typeof value === 'string' && value.length > 0
    const gen = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    const service = state.service
    const active = state.activeContext
    const matter = state.matter ?? null
    const workspaces = state.workspaces
    const matterLinks = state.matterLinks
    const channel = state.sessionChannel
    const failed = []
    if (!rec(service) || service.reason !== 'authenticated') failed.push('service-not-authenticated')
    else if (!rec(service.auth) || service.auth.status !== 'signed-in') failed.push('auth-not-signed-in')
    if (!rec(active) || active.state !== 'active') failed.push('active-context-not-active')
    else {
      if (!ref(active.matterId)) failed.push('active-matterId')
      if (!ref(active.revisionId)) failed.push('active-revisionId')
      if (!ref(active.workspaceRef)) failed.push('active-workspaceRef')
      if (!gen(active.contextGeneration)) failed.push('active-contextGeneration')
      if (!gen(active.frameGeneration)) failed.push('active-frameGeneration')
    }
    if (matter !== null) {
      if (!rec(matter) || matter.projectionSource !== 'live') failed.push('matter-not-live')
      else if (!rec(matter.matter)) failed.push('matter-body-missing')
      else if (!rec(active) || matter.matter.matterId !== active.matterId) failed.push('matter-id-mismatch')
      else if (matter.matter.currentRevisionId !== active.revisionId) failed.push('matter-revision-mismatch')
      else if (typeof matter.matter.goal !== 'string') failed.push('matter-goal-not-string')
    }
    if (!rec(workspaces) || workspaces.state !== 'read') failed.push('workspaces-not-read')
    if (!rec(matterLinks) || matterLinks.state !== 'read') failed.push('matter-links-not-read')
    if (!rec(channel)) failed.push('channel-missing')
    else {
      if (channel.state !== 'read' && channel.state !== 'no-session') failed.push('channel-state-invalid')
      if (!Array.isArray(channel.transcript)) failed.push('channel-transcript-not-array')
    }
    // The roster fallback: a null matter is admitted only through a matching matter-list entry.
    // Checking the list state alone is NOT enough — that was the first version of this reading
    // and it reported rosterUsable true while the renderer still had no session. The real
    // condition also needs one ACTIVE row whose matterRef equals the active context and whose
    // title is non-empty (session.ts:616).
    const matterList = state.matterList
    const listRead = rec(matterList) && matterList.state === 'read'
    const rows = listRead && Array.isArray(matterList.items) ? matterList.items : []
    const activeMatterId = rec(active) ? active.matterId : null
    const matching = rows.filter((row) => rec(row) && row.matterRef === activeMatterId)
    const rosterMatch = matching.find((row) => row.lifecycle === 'active' && typeof row.title === 'string' && row.title.trim() !== '')

    // Second half: the guards that run AFTER the early-return block. These were missing from the
    // first version of this reading, and with them absent every precondition reported green while
    // the renderer still produced no session — the reading was narrower than the thing it claimed
    // to explain.
    const second = []
    const wsRows = rec(workspaces) && Array.isArray(workspaces.entries) ? workspaces.entries : []
    const wsMatches = wsRows.filter((entry) => rec(entry) && entry.workspaceId === (rec(active) ? active.workspaceRef : null))
    const workspace = wsMatches[0]
    const links = rec(matterLinks) && Array.isArray(matterLinks.links) ? matterLinks.links : []
    const defaults = links.filter((entry) => rec(entry) && entry.matterRef === activeMatterId && entry.isDefault === true)
    const link = defaults[0]
    if (wsMatches.length !== 1) second.push('workspace-match-count:' + String(wsMatches.length))
    if (!rec(workspace) || typeof workspace.path !== 'string' || workspace.path.trim().length === 0
      || workspace.path.length > 4096) second.push('workspace-path-invalid')
    if (defaults.length !== 1) second.push('default-link-count:' + String(defaults.length))
    else if (!rec(link)) second.push('link-not-record')
    else {
      if (link.workspaceRef !== active.workspaceRef) second.push('link-workspace-ref-mismatch')
      if (rec(workspace) && link.workspacePath !== workspace.path) second.push('link-path-differs-from-workspace-path')
    }
    if (rec(channel)) {
      if (channel.execution !== 'idle' && channel.execution !== 'executing') second.push('channel-execution-invalid:' + String(channel.execution))
      if (typeof channel.paused !== 'boolean') second.push('channel-paused-not-boolean')
      if (typeof channel.streamBroken !== 'boolean') second.push('channel-streamBroken-not-boolean')
      if (channel.lastTurnEnd !== null && typeof channel.lastTurnEnd !== 'string') second.push('channel-lastTurnEnd-not-string')
      if (channel.state === 'read' && !ref(channel.sessionId)) second.push('channel-read-without-sessionId')
      const transcript = Array.isArray(channel.transcript) ? channel.transcript : []
      const badRow = transcript.findIndex((entry) => !rec(entry)
        || (entry.role !== 'user' && entry.role !== 'assistant')
        || typeof entry.text !== 'string'
        || (entry.source !== 'echo' && entry.source !== 'history')
        || (entry.at !== null && typeof entry.at !== 'string')
        || !Array.isArray(entry.attachments))
      if (badRow !== -1) second.push('transcript-row-invalid:' + String(badRow))
    }
    return {
      stateRead: true,
      failed,
      second,
      matterIsNull: matter === null,
      rosterUsable: matter === null && listRead && rosterMatch !== undefined,
      matterListState: listRead ? matterList.state : null,
      matterListRowCount: rows.length,
      matchingRowCount: matching.length,
      matchingRow: matching.length === 0 ? null : {
        lifecycle: matching[0]?.lifecycle ?? null,
        titleLength: typeof matching[0]?.title === 'string' ? matching[0].title.trim().length : null,
      },
      workspaceMatchCount: wsMatches.length,
      defaultLinkCount: defaults.length,
      activeContextState: rec(active) ? active.state : null,
      channelState: rec(channel) ? channel.state : null,
      channelSessionIdPresent: rec(channel) ? ref(channel.sessionId) : null,
      transcriptRows: rec(channel) && Array.isArray(channel.transcript) ? channel.transcript.length : null,
      workspacesState: rec(workspaces) ? workspaces.state : null,
      matterLinksState: rec(matterLinks) ? matterLinks.state : null,
      serviceReason: rec(service) ? service.reason : null,
      sessionSlotPresent: state.session !== undefined && state.session !== null,
      // The outermost gate: classifyDesktopState decides kind before any session parse runs.
      // It returns 'unavailable' (dropping the session entirely) unless service.status is
      // literally 'unavailable', the correlation is a non-empty string, and runtime carries the
      // three fields it validates. Without this reading the guards above can all be green while
      // the renderer never reaches them.
      outerGate: {
        serviceStatus: rec(service) ? service.status : null,
        serviceCorrelationPresent: rec(service) && typeof service.correlation === 'string' && service.correlation.length > 0,
        runtimeStatus: rec(state.runtime) ? state.runtime.status : null,
        runtimeMessageIsString: rec(state.runtime) && typeof state.runtime.message === 'string',
        runtimeRetryableIsBoolean: rec(state.runtime) && typeof state.runtime.retryable === 'boolean',
        codePresent: typeof state.code === 'string',
      },
    }
  })()`)

  // O02: open the composer's add-context menu and read what the workspace-files entry answers.
  // The route is called directly as well — a menu that renders a refusal while the route answers
  // a read is a different fact from a menu that never opened.
  //
  // The route validates its body (`parseFileRequest`), so the call carries the real workspace the
  // session is bound to. Calling it with `{}` answers `invalid-file-request` — that is the
  // caller's error, not a product refusal, and recording it as one would be the exact false
  // negative this reading exists to avoid.
  //
  // The workspace is this driver's own `workspace` argument (the trial workspace it adopted and
  // bound the matter to), not a value re-derived from the state body: reading it back through
  // several optional layers would let a shape change silently downgrade this to "no workspace",
  // which reads the same as a product refusal.
  readings.filesMenu = { route: null, entry: null, workspaceRoot: 'driver-argument' }
  const candidates = await call('/.sage/workspace/files/candidates', { workspaceRoot: workspace, path: '' })
  readings.filesMenu.route = {
    status: candidates.status,
    state: candidates.body?.state ?? null,
    code: candidates.body?.code ?? null,
    // The route's own field is `entries` (main/workspace/workspace-files.ts createFileCandidates →
    // FileCandidateStatus). Reading `items` here counted nothing on every run and would have
    // recorded a working listing as an empty one.
    entryCount: Array.isArray(candidates.body?.entries) ? candidates.body.entries.length : null,
    truncated: candidates.body?.truncated ?? null,
  }
  const opened = await evaluate(`(() => {
    const trigger = document.querySelector('[aria-label="资料"]')
    if (trigger === null) return { opened: false, reason: 'trigger-absent' }
    trigger.click()
    return { opened: true, reason: null }
  })()`)
  if (opened?.opened === true) {
    await delay(500)
    readings.filesMenu.entry = await evaluate(`(() => {
      const nodes = [...document.querySelectorAll('[role="menuitem"], button, li')]
      const node = nodes.find((entry) => (entry.textContent ?? '').includes('工作区文件'))
      if (node === undefined) return { found: false, text: null, disabled: null }
      return { found: true, text: node.textContent?.trim() ?? null, disabled: node.getAttribute('aria-disabled') === 'true' || node.disabled === true }
    })()`)
    // Close the menu again so the evidence run does not leave the surface in an open state.
    await evaluate(`document.body.click()`)
  } else {
    readings.filesMenu.entry = { found: false, text: null, disabled: null, reason: opened?.reason ?? null }
  }
  return readings
}

async function main() {
  // `prepared` is opt-in only (see the --root-mode note at the top): the freshness check stays
  // exactly as strict for every default run.
  if (rootMode === 'prepared') {
    evidence.rootFreshness = { fresh: false, state: 'prepared-resume', optedIn: true }
    process.stderr.write('[first-run] root-mode: prepared-resume (explicit opt-in; readings are not a first-install baseline)\n')
  } else {
    const freshness = checkFreshRoot(sageRoot)
    evidence.rootFreshness = freshness
    process.stderr.write(`[first-run] root-freshness: ${freshness.state}\n`)
    if (!freshness.fresh) {
      blocked('precondition', 'root-not-fresh', { sageRoot, state: freshness.state })
      return 2
    }
  }
  evidence.artifact = readArtifactBinding()
  if (evidence.launch.pid === null) startApp()
  const page = await waitForPage(READY_TIMEOUT_MS)
  // requestId -> `METHOD /path` for the routes we care about. `Network.responseReceived` carries
  // no request method on every CDP build, so the response half resolves its key from the request
  // half instead of re-reading it off the event.
  const pendingRoutes = new Map()
  const client = await connect(page.webSocketDebuggerUrl, (message) => {
    const isRequest = message.method === 'Network.requestWillBeSent'
    if (!isRequest && message.method !== 'Network.responseReceived') return
    const requestId = message.params?.requestId
    if (typeof requestId !== 'string') return
    const routes = evidence.routeReadings.routes
    if (isRequest) {
      const url = message.params?.request?.url
      const method = message.params?.request?.method
      if (typeof url !== 'string' || typeof method !== 'string') return
      let pathname
      try { pathname = new URL(url).pathname } catch { return }
      // Every /.sage/* route is recorded, not just the stream. A reading that only watches one
      // route cannot support a row whose routeRefs name another — that gap is exactly what let 16
      // rows cite a stream reading for GET /.sage/state rows (ADR-0427 D2).
      if (!pathname.startsWith('/.sage/')) return
      const key = `${method} ${pathname}`
      pendingRoutes.set(requestId, key)
      const at = new Date().toISOString()
      const seen = routes[key]
      if (seen === undefined) routes[key] = { requests: 1, responses: 0, firstRequestAt: at, statuses: [] }
      else seen.requests += 1
      if (pathname === '/.sage/session/stream') {
        evidence.stream.requests += 1
        if (evidence.stream.firstRequestAt === null) evidence.stream.firstRequestAt = at
      }
      return
    }
    const key = pendingRoutes.get(requestId)
    if (key === undefined) return
    pendingRoutes.delete(requestId)
    const at = new Date().toISOString()
    const seen = routes[key] ?? { requests: 1, responses: 0, firstRequestAt: at, statuses: [] }
    seen.responses += 1
    const status = typeof message.params?.response?.status === 'number' ? message.params.response.status : null
    if (status !== null && !seen.statuses.includes(status)) seen.statuses.push(status)
    routes[key] = seen
    if (!key.endsWith(' /.sage/session/stream')) return
    evidence.stream.observed = true
    evidence.stream.reason = null
    if (evidence.stream.firstResponseAt === null) evidence.stream.firstResponseAt = at
    evidence.stream.lastResponseAt = at
    evidence.stream.responses.push({
      status,
      mimeType: typeof message.params?.response?.mimeType === 'string' ? message.params.response.mimeType : null,
      at,
    })
  })
  await client.send('Runtime.enable')
  // The stream route is consumed by the mounted UI, not by this driver's fetch calls. Observe it
  // from the page target's Network domain in the same run; a failure here is recorded, not hidden.
  try {
    await client.send('Network.enable')
    evidence.stream.enabledAt = new Date().toISOString()
  } catch (error) {
    evidence.stream.reason = `network-enable-failed:${String(error?.message ?? error).slice(0, 120)}`
  }
  const call = routeCall(client.evaluate)
  try {
    const ready = await waitFor(async () => {
      const bootstrap = await call('/.sage/bootstrap')
      return bootstrap.status === 200 ? true : undefined
    }, CHAIN_TIMEOUT_MS, 'bootstrap route')
    if (!ready) return 1
    const chain = await runChain(call, client.evaluate)
    if (chain === false) return 1
    const outcomeOk = await collectOutcome(call)
    // B1: after the turn settles, read what the user would actually see. A missing reading never
    // changes the exit code — B1's honest outcome may be "the chip is absent because the host
    // sends no projection", and that is a fact to record, not a driver failure.
    evidence.visualReadings = await collectVisualReadings(call, client.evaluate).catch((error) => ({
      error: String(error?.message ?? error),
    }))
    return outcomeOk ? 0 : 1
  } finally {
    try { client.socket.close() } catch { /* already closed */ }
  }
}

/** Read back the two probe lines the packaged app writes to stderr when SAGE_DISPATCH_PROBE=1.
 *  The HTTP body of a refusal carries only `{state, code}`, so without this the driver cannot say
 *  WHICH admission step refused. Parsing happens after the child is gone: the file is complete.
 *
 *  Nothing here may throw. This runs inside `cleanup()`, which runs inside the top-level
 *  `finally`; an exception escaping it would skip both the result write and `process.exit`,
 *  leaving a finished run with no evidence file at all — worse than a wrong exit code.
 *
 *  `probeReadout` keeps two different facts apart: 'absent' means no probe line was found (the
 *  file is missing, or the switch did not take effect), 'partial' means a probe line was found
 *  but did not parse — the signature of a log truncated mid-write. Reading `admissionStage` alone
 *  cannot tell those apart, and they mean opposite things about the run. */
function collectProbeLines() {
  try {
    let text
    try {
      // No `existsSync` pre-check: a check-then-read pair can still lose the file in between and
      // throw ENOENT unguarded. Reading directly folds ENOENT and EISDIR into one handled path.
      text = readFileSync(join(evidenceDir, 'launch-stderr.log'), 'utf8')
    } catch {
      evidence.probeReadout = 'absent'
      return
    }
    let markerCount = 0
    let parsedCount = 0
    for (const line of text.split('\n')) {
      const admission = line.indexOf('ADMISSION-PROBE ')
      if (admission !== -1) {
        markerCount += 1
        try {
          const parsed = JSON.parse(line.slice(admission + 'ADMISSION-PROBE '.length))
          parsedCount += 1
          if (typeof parsed?.stage === 'string') evidence.admissionStage = parsed.stage
        } catch { /* a line cut off mid-write is not evidence; `probeReadout` records that it happened */ }
        continue
      }
      const compatibility = line.indexOf('COMPATIBILITY-PROBE ')
      if (compatibility !== -1) {
        markerCount += 1
        try {
          const parsed = JSON.parse(line.slice(compatibility + 'COMPATIBILITY-PROBE '.length))
          parsedCount += 1
          // The first non-`enter` branch is the one that answered unavailable.
          if (typeof parsed?.branch === 'string' && parsed.branch !== 'enter' && evidence.compatibilityBranch === null) {
            evidence.compatibilityBranch = parsed.branch
          }
        } catch { /* see above */ }
      }
    }
    evidence.probeReadout = markerCount === 0 ? 'absent' : parsedCount === markerCount ? 'present' : 'partial'
  } catch {
    // Unknown-unexpected: still must not reach the caller.
    evidence.probeReadout = 'absent'
  }
}

async function cleanup() {
  // Every teardown step below can throw (a signal against a reaped pgid, a fetch against a dead
  // port). The result file is the whole point of the run, so it is written by the `finally`
  // whatever the teardown did — and `writeResultFile` itself never throws.
  try {
    const pgid = evidence.launch.pgid
    if (typeof pgid === 'number') {
      evidence.cleanup.termSent = signalGroup(pgid, 'SIGTERM')
      const end = Date.now() + 15_000
      // Wait only while the group is positively alive. 'unknown' (EPERM) is not a reason to
      // wait: the group is beyond our reach either way, and waiting 20 s on it turns a clean run
      // into a slow one. It is recorded as `unknown`, never as false.
      while (Date.now() < end && groupAlive(pgid) === 'alive') await delay(200)
      if (groupAlive(pgid) === 'alive') {
        evidence.cleanup.killSent = signalGroup(pgid, 'SIGKILL')
        const killEnd = Date.now() + 5000
        while (Date.now() < killEnd && groupAlive(pgid) === 'alive') await delay(100)
      }
      const settled = groupAlive(pgid)
      evidence.cleanup.groupAlive = settled === 'alive' ? true : settled === 'gone' ? false : 'unknown'
    }
    try {
      const response = await fetch(`http://127.0.0.1:${String(port)}/json/list`, { signal: AbortSignal.timeout(1000) })
      evidence.cleanup.cdpClosed = !response.ok
    } catch {
      evidence.cleanup.cdpClosed = true
    }
  } finally {
    evidence.finishedAt = new Date().toISOString()
    collectProbeLines()
    // Host-turn evidence first: its outcome must land in the raw result file, which is written
    // last. Both writers can fail; neither may take the other (or process.exit) down.
    writeHostTurnEvidenceFile()
    writeResultFile()
  }
}

/** The worktree the driver and the trial artifact are built from. Found dynamically (git, from
 *  this file's own location) — a hardcoded machine path would violate the rule the evidence file
 *  itself is scanned for. An unreadable binding refuses the write, never guesses. */
function readSourceBinding() {
  try {
    const root = fileURLToPath(new URL('../../../../', import.meta.url))
    const commit = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    const status = execFileSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8' })
    return { commit: /^[0-9a-f]{7,40}$/u.test(commit) ? commit : null, worktreeClean: isClean(status, root) }
  } catch {
    return { commit: null, worktreeClean: null }
  }
}

/**
 * Cleanliness, minus this probe's OWN output.
 *
 * Writing a completed run's evidence into the tracked evidence directory made every subsequent
 * run dirty by exactly one untracked file — the one the previous run had just written. So
 * `provesCurrentHead` could never be true, and the evidence it protects could never be cited.
 * A self-referential dirtiness check is not a safety property; it is a guaranteed false negative.
 *
 * Only the evidence directory is excluded. Any other untracked or modified path still counts.
 */
function isClean(porcelain, root) {
  // Normalise: `fileURLToPath(new URL('../../../../', ...))` keeps a trailing separator, and a
  // double slash makes every prefix comparison fail. That silently broke an earlier version of
  // this function — it answered "clean" for a worktree with real uncommitted edits.
  const base = root.endsWith('/') ? root.slice(0, -1) : root
  const evidenceDir = `${join(base, 'docs', 'notes', 'implemented', 'packaging', 'evidence')}/`
  return porcelain.split('\n').every((line) => {
    if (line.trim() === '') return true
    const path = line.slice(3).trim()
    // Ignorable = this probe's own output. Everything else means the worktree is not the commit.
    return `${base}/${path}`.startsWith(evidenceDir)
  })
}

/** Where a completed run's host-turn evidence lands. Default: this repo's tracked evidence
 *  directory — the point of the output is a committable file. The environment override exists so
 *  a test run can redirect it and never dirty the repo. */
function hostTurnEvidenceDirectory() {
  const override = process.env.SAGE_FIRST_RUN_HOST_TURN_EVIDENCE_DIR
  if (typeof override === 'string' && override !== '') return resolve(override)
  return join(fileURLToPath(new URL('../../../../', import.meta.url)), 'docs', 'notes', 'implemented', 'packaging', 'evidence')
}

/** Build and write the host-turn evidence document, or record by name why not. Never throws: it
 *  runs inside `cleanup()`'s finally, next to the result write that must survive it. */
function readArtifactBinding() {
  try {
    const build = JSON.parse(readFileSync(join(appPath, 'Contents', 'Resources', 'sage-build.json'), 'utf8'))
    const commit = build?.source?.commit
    return {
      commit: typeof commit === 'string' && /^[0-9a-f]{7,40}$/u.test(commit) ? commit : null,
      trialBuild: build?.product?.trialBuild === true,
      worktreeClean: build?.source?.relevantTrackedWorktreeClean === true,
      product: typeof build?.product?.name === 'string' ? build.product.name : null,
      version: typeof build?.product?.version === 'string' ? build.product.version : null,
    }
  } catch {
    return { commit: null, trialBuild: null, worktreeClean: null, product: null, version: null }
  }
}

function writeHostTurnEvidenceFile() {
  try {
    const repo = readSourceBinding()
    const artifact = evidence.artifact ?? readArtifactBinding()
    const built = buildHostTurnEvidence(evidence, {
      commit: artifact.commit,
      worktreeClean: artifact.worktreeClean,
      trialBuild: artifact.trialBuild,
      headCommit: repo.commit,
    })
    if (!built.ok) {
      evidence.hostTurnEvidence = { written: false, fileName: null, reason: built.reason }
      // `turn-not-completed` is the normal path (most runs end in a refusal or a model error);
      // only the unexpected refusals deserve a stderr line.
      if (built.reason !== 'turn-not-completed') {
        process.stderr.write(`[first-run] host-turn evidence not written: ${built.reason}\n`)
      }
      return
    }
    writeHostTurnEvidence(hostTurnEvidenceDirectory(), built)
    evidence.hostTurnEvidence = { written: true, fileName: built.fileName, reason: null }
    process.stderr.write(`[first-run] host-turn evidence written: ${built.fileName}\n`)
  } catch (error) {
    evidence.hostTurnEvidence = { written: false, fileName: null, reason: `write-failed:${String(error?.message ?? error).slice(0, 200)}` }
    process.stderr.write(`[first-run] host-turn evidence write failed: ${String(error?.message ?? error)}\n`)
  }
}

/** Write the evidence file, or at worst report why not. Never throws: it is the last thing the
 *  driver does, and a throw here (or after it) would take `process.exit` down with it. */
function writeResultFile() {
  try {
    writeFileSync(join(evidenceDir, 'packaged-first-run-result.json'), `${JSON.stringify(evidence, null, 2)}\n`)
  } catch (error) {
    process.stderr.write(`[first-run] result write failed: ${String(error?.message ?? error)}\n`)
  }
}

let exitCode = 1
try {
  exitCode = await main()
} catch (error) {
  // The fatal fact lands in the evidence, not only in a blocker: a result file that cannot say
  // the run died has to be read as "completed with no findings", which is the opposite.
  evidence.fatal = String(error?.message ?? error).slice(0, 300)
  blocked('driver', `fatal:${evidence.fatal}`)
  exitCode = 1
} finally {
  await cleanup()
  process.exit(exitCode)
}
