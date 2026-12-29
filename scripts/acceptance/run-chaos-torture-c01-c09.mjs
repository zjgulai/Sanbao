#!/usr/bin/env node
/**
 * Wave D9.8 (ADR-0735): 4-Shard Parallel Chaos & Resilience Acceptance Suite (C-01 ~ C-09).
 *
 * Launches real Electron (`Electron.app/Contents/MacOS/Electron`) against a local
 * `devil-llm-sim.mjs` OpenAI-compatible simulator across 4 independently materialized
 * canonical `SAGE_ROOT` shards.
 *
 * Guarantees:
 * - Zero external Chromium browser usage.
 * - Zero shortcut diagnostic URL parameters (all actions use real UI DOM, keyboard, app routes, or disk fixtures).
 * - P-02 safe subprocess stdio redirected to `0600` log files (never undrained pipes).
 * - Fail-only rerun support via `--shards <1,2,3,4>`.
 * - Always reports 9 discrete check entries (`C-01..C-09`) on full runs.
 * - Zero real API keys; synthetic test credential is `devil_test_token_12345678`.
 */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { startDevilLlmServer } from '../dev/devil-llm-sim.mjs'
import { Cdp, sleep, waitFor } from './cdp.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '../..')
const SHELL_ROOT = join(REPO_ROOT, 'apps/sage-shell')
const ELECTRON_DIRECT_BIN = join(SHELL_ROOT, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
const ELECTRON_WRAPPER_BIN = join(SHELL_ROOT, 'node_modules/.bin/electron')
const TEST_CREDENTIAL_VALUE = 'devil_test_token_12345678'
const TEST_ROUTE_ID = 'devil-local'
const TEST_KEY_ENV = 'DEVIL_LOCAL_API_KEY'
const DEFAULT_REPORT = '/private/tmp/sage-design-3-d98/chaos-c01-c09-report.json'
const DEFAULT_SCREENSHOT_DIR = '/private/tmp/sage-design-3-d98/screenshots'

const SHARD_CHECK_IDS = Object.freeze({
  1: ['C-01', 'C-02'],
  2: ['C-03', 'C-04'],
  3: ['C-05', 'C-06'],
  4: ['C-07', 'C-08', 'C-09'],
})

const SHARD_EXPECTED_SCENARIOS = Object.freeze({
  1: ['torture-long-stream'],
  2: ['mcp-noisy-args'],
  3: [
    'slow-create-7s',
    'chaos-http-errors:hangup',
    'chaos-http-errors:401',
    'chaos-http-errors:402',
    'chaos-http-errors:429',
    'xss-and-broken-md',
    'prompt-injection-payload',
  ],
  4: [],
})

function resolveElectronExecutable() {
  if (existsSync(ELECTRON_DIRECT_BIN)) return ELECTRON_DIRECT_BIN
  if (existsSync(ELECTRON_WRAPPER_BIN)) return ELECTRON_WRAPPER_BIN
  throw new Error(`Electron executable missing: tried ${ELECTRON_DIRECT_BIN} and ${ELECTRON_WRAPPER_BIN}`)
}

function parseCliArgs(argv) {
  let reportPath = DEFAULT_REPORT
  let screenshotDir = DEFAULT_SCREENSHOT_DIR
  let shards = [1, 2, 3, 4]
  let keepRoots = false
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--report' && argv[i + 1]) {
      reportPath = resolve(argv[++i])
    } else if (arg === '--screenshot-dir' && argv[i + 1]) {
      screenshotDir = resolve(argv[++i])
    } else if (arg === '--shards' && argv[i + 1]) {
      const parsed = argv[++i]
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 4)
      if (parsed.length === 0) throw new Error('Invalid --shards value; expected comma list from 1..4')
      shards = [...new Set(parsed)].sort((a, b) => a - b)
    } else if (arg === '--keep-roots') {
      keepRoots = true
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`)
    }
  }
  return { reportPath, screenshotDir, shards, keepRoots }
}

async function allocateFreePort() {
  return new Promise((resolvePort, rejectPort) => {
    const srv = net.createServer()
    srv.unref()
    srv.once('error', rejectPort)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr !== null ? addr.port : 0
      srv.close(() => resolvePort(port))
    })
  })
}

async function allocateDistinctPorts(count) {
  const used = new Set()
  const out = []
  while (out.length < count) {
    const p = await allocateFreePort()
    if (!used.has(p)) { used.add(p); out.push(p) }
  }
  return out
}

function buildSanitizedEnv(sageRoot, homeDir) {
  const env = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (k === 'ELECTRON_RUN_AS_NODE' || k === 'DSH_HOME' || k.startsWith('LUTE_SHELL_')) continue
    if (typeof v === 'string') env[k] = v
  }
  env.HOME = homeDir
  env.SAGE_ROOT = sageRoot
  env.SAGE_TRIAL_MODE = '1'
  env.SAGE_DEVTOOLS = '0'
  return env
}

function makeCanonicalTempRoot(prefix) {
  const raw = mkdtempSync(join(tmpdir(), prefix))
  const root = realpathSync(raw)
  const home = resolve(root, '..', `${basename(root)}-home`)
  mkdirSync(home, { recursive: true, mode: 0o700 })
  return { root, home }
}

function readLockHolderPid(sageRoot) {
  try {
    const lockPath = join(sageRoot, 'root-lock.json')
    if (!existsSync(lockPath)) return null
    const parsed = JSON.parse(readFileSync(lockPath, 'utf8'))
    return Number.isInteger(parsed?.pid) && parsed.pid > 0 ? parsed.pid : null
  } catch {
    return null
  }
}

function readProcessTable() {
  try {
    const out = execFileSync('ps', ['-eo', 'pid=,ppid=,stat=,command='], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3_000,
    })
    return out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const m = /^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/u.exec(line)
        if (!m) return null
        return { pid: Number(m[1]), ppid: Number(m[2]), stat: m[3], cmd: m[4] }
      })
      .filter(Boolean)
  } catch {
    return []
  }
}

function findDescendantProcesses(rootPid) {
  const table = readProcessTable()
  const byParent = new Map()
  for (const row of table) {
    if (!byParent.has(row.ppid)) byParent.set(row.ppid, [])
    byParent.get(row.ppid).push(row)
  }
  const result = []
  const queue = [rootPid]
  const seen = new Set([rootPid])
  while (queue.length > 0) {
    const cur = queue.shift()
    const kids = byParent.get(cur) ?? []
    for (const k of kids) {
      if (seen.has(k.pid)) continue
      seen.add(k.pid)
      result.push(k)
      queue.push(k.pid)
    }
  }
  return result
}

function findHostChildPid(electronPid, sageRoot) {
  const descendants = findDescendantProcesses(electronPid)
  const candidates = descendants.filter((p) => {
    if (p.stat.startsWith('Z')) return false
    if (/Helper|crashpad_handler|GPU|Renderer/iu.test(p.cmd)) return false
    return /host|dsh|cordis|profiles\//iu.test(p.cmd) || p.cmd.includes(sageRoot)
  })
  return candidates[0]?.pid ?? null
}

function findRootOrphans(sageRoot) {
  return readProcessTable().filter((p) => {
    if (p.pid === process.pid) return false
    if (!p.cmd.includes(sageRoot)) return false
    return true
  })
}

async function waitForPidGone(pid, timeoutMs = 10_000) {
  if (!Number.isInteger(pid) || pid <= 0) return
  await waitFor(() => {
    try { process.kill(pid, 0); return null } catch { return true }
  }, { timeoutMs, intervalMs: 150, what: `pid ${pid} exit` }).catch(() => {})
}

async function waitForCdpReady(port, timeoutMs = 120_000) {
  await waitFor(async () => {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(3_000) })
      return res.ok ? true : null
    } catch { return null }
  }, { timeoutMs, intervalMs: 400, what: `CDP port ${port}` })
}

async function connectAppPage(port, timeoutMs = 120_000) {
  return waitFor(async () => {
    let targets
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(3_000) })).json()
    } catch { return null }
    const page = targets.find((t) => t.type === 'page' && String(t.url).startsWith('dsh-app://'))
    if (!page?.webSocketDebuggerUrl) return null
    const cdp = new Cdp(page.webSocketDebuggerUrl)
    try {
      await cdp.open()
      const alive = await cdp.evaluate('return Boolean(document.body)').catch(() => false)
      if (!alive) { cdp.close(); return null }
      return cdp
    } catch {
      cdp.close()
      return null
    }
  }, { timeoutMs, intervalMs: 400, what: `dsh-app page on port ${port}` })
}

async function stopProcessGroup(pgid, port, sageRoot) {
  const lockPid = sageRoot ? readLockHolderPid(sageRoot) : null
  if (typeof pgid === 'number' && pgid > 0) {
    try { process.kill(-pgid, 'SIGTERM') } catch { /* already exited */ }
  }
  if (lockPid && lockPid !== pgid) {
    try { process.kill(lockPid, 'SIGTERM') } catch { /* already exited */ }
  }
  const deadline = Date.now() + 8_000
  while (Date.now() < deadline) {
    let alive = false
    if (typeof pgid === 'number' && pgid > 0) {
      try { process.kill(-pgid, 0); alive = true } catch { /* exited */ }
    }
    if (lockPid && lockPid !== pgid) {
      try { process.kill(lockPid, 0); alive = true } catch { /* exited */ }
    }
    if (!alive) break
    await sleep(200)
  }
  if (typeof pgid === 'number' && pgid > 0) {
    try { process.kill(-pgid, 'SIGKILL') } catch { /* already exited */ }
  }
  if (lockPid && lockPid !== pgid) {
    try { process.kill(lockPid, 'SIGKILL') } catch { /* already exited */ }
  }
  if (sageRoot) {
    for (const orphan of findRootOrphans(sageRoot)) {
      try { process.kill(orphan.pid, 'SIGKILL') } catch { /* exited */ }
    }
  }
  if (Number.isInteger(port)) {
    await waitFor(async () => {
      try {
        await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(500) })
        return null
      } catch { return true }
    }, { timeoutMs: 10_000, intervalMs: 250, what: `port ${port} close` }).catch(() => {})
  }
}

async function spawnSageElectron({ sageRoot, homeDir, port, logPath }) {
  const executable = resolveElectronExecutable()
  mkdirSync(dirname(logPath), { recursive: true, mode: 0o700 })
  const logFd = openSync(logPath, 'a', 0o600)
  const args = [
    '.',
    '--remote-debugging-address=127.0.0.1',
    `--remote-debugging-port=${String(port)}`,
    '--use-mock-keychain',
  ]
  const child = spawn(executable, args, {
    cwd: SHELL_ROOT,
    detached: true,
    env: buildSanitizedEnv(sageRoot, homeDir),
    stdio: ['ignore', logFd, logFd],
  })
  child.unref()
  try {
    await waitForCdpReady(port, 120_000)
    const cdp = await connectAppPage(port, 120_000)
    await cdp.send('Runtime.enable').catch(() => {})
    await cdp.send('Page.enable').catch(() => {})
    await cdp.send('Network.enable').catch(() => {})
    const electronPid = readLockHolderPid(sageRoot) ?? child.pid
    return { child, pgid: child.pid, pid: electronPid, port, cdp, logPath, sageRoot }
  } catch (error) {
    await stopProcessGroup(child.pid, port, sageRoot)
    throw error
  }
}

async function importShellLib(relPath) {
  const abs = join(SHELL_ROOT, 'lib', relPath)
  if (!existsSync(abs)) {
    throw new Error(`Compiled shell lib missing (${abs}); run pnpm --dir apps/sage-shell build first`)
  }
  return import(pathToFileURL(abs).href)
}

async function attachPageErrorTracker(cdp) {
  const errors = []
  const handler = (event) => {
    try {
      const msg = JSON.parse(String(event.data))
      if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(msg.params?.exceptionDetails?.text ?? 'exceptionThrown')
      }
    } catch { /* ignore */ }
  }
  cdp.ws?.addEventListener('message', handler)
  return {
    errors,
    detach: () => cdp.ws?.removeEventListener('message', handler),
  }
}

async function stepOnboardingOnce(cdp) {
  return cdp.evaluate(`
    const root = document.querySelector('.onboarding-page, .onboarding-step, .first-run-frame')
    if (!root) return 'absent'
    const btns = [...root.querySelectorAll('button')]
    const match = btns.find((b) => {
      const t = (b.textContent || '').trim()
      return t === '跳过' || t === '稍后再说' || t === '完成' || t === '下一步'
    })
    if (!match || match.disabled) return 'busy'
    match.click()
    return 'clicked:' + (match.textContent || '').trim()
  `).catch(() => 'error')
}

async function readShellDomSnapshot(cdp) {
  return cdp.evaluate(`
    return {
      hasSessionPage: Boolean(document.querySelector('.session-page')),
      hasOnboarding: Boolean(document.querySelector('.onboarding-page, .first-run-frame')),
      hasTextarea: Boolean(document.querySelector('textarea[aria-label="任务输入"]')),
      hasAccountBtn: Boolean(document.querySelector('button.account-row[aria-label="账号与设置"]')),
      newTaskBtns: [...document.querySelectorAll('button[aria-label="新任务"]')].length,
      title: document.title || '',
    }
  `).catch(() => null)
}

async function waitForComposer(cdp, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs
  let stableSince = null
  let lastClickAt = 0
  while (Date.now() < deadline) {
    const onboardingState = await stepOnboardingOnce(cdp)
    if (onboardingState !== 'absent') {
      stableSince = null
      if (onboardingState.startsWith('clicked:')) lastClickAt = Date.now()
      await sleep(300)
      continue
    }
    const ready = await cdp.evaluate(`
      return !document.querySelector('.onboarding-page, .first-run-frame')
        && Boolean(document.querySelector('textarea[aria-label="任务输入"]'))
        && Boolean(document.querySelector('button.account-row[aria-label="账号与设置"]'))
        && Boolean(document.querySelector('button[aria-label="新任务"]'))
    `).catch(() => false)
    if (ready) {
      if (stableSince === null) stableSince = Date.now()
      if (Date.now() - stableSince >= 1_000) return
    } else {
      stableSince = null
    }
    await sleep(Date.now() - lastClickAt < 1_000 ? 250 : 300)
  }
  const snap = await readShellDomSnapshot(cdp)
  throw new Error(`timed out waiting for stable task input composer (dom=${JSON.stringify(snap)})`)
}

async function waitForModelConfigHostReady(cdp, timeoutMs = 60_000) {
  return waitFor(async () => {
    const res = await cdp.evaluate(`
      const r = await fetch('/.sage/model-config', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'list' }),
        cache: 'no-store',
      }).catch(() => null)
      if (!r || !r.ok) return null
      const j = await r.json().catch(() => null)
      return j && j.state === 'read' ? j : null
    `).catch(() => null)
    return res
  }, { timeoutMs, intervalMs: 600, what: 'host model-config bridge ready' })
}

async function configureDevilModelRoute(cdp, devilBaseUrl) {
  const list = await waitForModelConfigHostReady(cdp)
  const revision = typeof list?.namespaceRevision === 'number' ? list.namespaceRevision : undefined
  const saveRes = await cdp.evaluate(`
    const res = await fetch('/.sage/model-config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'save-route',
        route: ${JSON.stringify(TEST_ROUTE_ID)},
        profile: {
          displayName: 'Devil Local Simulator',
          api: 'openai-completions',
          baseURL: ${JSON.stringify(devilBaseUrl)},
          apiKeyEnv: ${JSON.stringify(TEST_KEY_ENV)},
          models: [{ id: 'devil-chat' }, { id: 'devil-reasoner' }],
        },
        ${revision === undefined ? '' : `expectedRevision: ${JSON.stringify(revision)},`}
      }),
      cache: 'no-store',
    })
    return { ok: res.ok, body: await res.json().catch(() => null) }
  `)
  assert.equal(saveRes?.body?.state, 'saved', `save-route failed: ${JSON.stringify(saveRes)}`)

  const credRes = await cdp.evaluate(`
    const res = await fetch('/.sage/credentials', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'set',
        name: ${JSON.stringify(TEST_KEY_ENV)},
        value: ${JSON.stringify(TEST_CREDENTIAL_VALUE)},
      }),
      cache: 'no-store',
    })
    return { ok: res.ok, body: await res.json().catch(() => null) }
  `)
  assert.equal(credRes?.body?.state, 'saved', `credentials set failed: ${JSON.stringify(credRes)}`)

  const defRes = await cdp.evaluate(`
    const res = await fetch('/.sage/model-config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'set-default',
        provider: ${JSON.stringify(TEST_ROUTE_ID)},
        model: 'devil-chat',
      }),
      cache: 'no-store',
    })
    return { ok: res.ok, body: await res.json().catch(() => null) }
  `)
  assert.equal(defRes?.body?.state, 'default-set', `set-default failed: ${JSON.stringify(defRes)}`)

  // Notify renderer via the app's own model-default event without top-level CDP navigation (ADR-0178 FramePolicy).
  await cdp.evaluate(`
    window.dispatchEvent(new CustomEvent('sage:model-default-changed'))
    window.dispatchEvent(new Event('focus'))
  `)
  await sleep(350)
  const verifyList = await waitForModelConfigHostReady(cdp)
  assert.equal(
    Array.isArray(verifyList?.routes) && verifyList.routes.some((r) => r.route === TEST_ROUTE_ID),
    true,
    'devil-local route missing from model-config list after save',
  )
}

async function setDraftAndRead(cdp, text) {
  return cdp.evaluate(`
    const el = document.querySelector('textarea[aria-label="任务输入"]')
    if (!el) return false
    el.focus()
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setter.call(el, ${JSON.stringify(text)})
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return el.value === ${JSON.stringify(text)}
  `)
}

async function clickSendButtonOrEnter(cdp) {
  const clicked = await cdp.evaluate(`
    const btn = document.querySelector('button[data-composer-action="send"], button[aria-label="发送任务"]')
    if (btn && !btn.disabled) { btn.click(); return true }
    return false
  `)
  if (!clicked) {
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  }
}

async function waitForAndConfirmKickoff(cdp, timeoutMs = 20_000) {
  const confirmed = await waitFor(async () => {
    const state = await cdp.evaluate(`
      if (document.querySelector('.session-page')) return 'in-session'
      const card = document.querySelector('.sg-kickoff-card')
      if (!card) return null
      const deliv = card.querySelector('input[aria-label="交付物"]')
      const resp = card.querySelector('input[aria-label="责任方"]')
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      if (deliv && !deliv.value.trim()) { setter.call(deliv, '验收报告'); deliv.dispatchEvent(new Event('input', { bubbles: true })) }
      if (resp && !resp.value.trim()) { setter.call(resp, '运营负责人'); resp.dispatchEvent(new Event('input', { bubbles: true })) }
      const btn = [...card.querySelectorAll('button.primary-button')].find((b) => !b.disabled)
      if (!btn) return null
      btn.click()
      return 'clicked'
    `).catch(() => null)
    return state
  }, { timeoutMs, intervalMs: 250, what: 'kickoff confirm card or active session' })
  if (confirmed === 'clicked') {
    await waitFor(() => cdp.evaluate(`return Boolean(document.querySelector('.session-page'))`).catch(() => false), {
      timeoutMs: 25_000,
      intervalMs: 250,
      what: 'active session page after kickoff confirm',
    })
  }
}

async function navigateSidebar(cdp, label) {
  return cdp.evaluate(`
    const target = ${JSON.stringify(label)}
    const el = [...document.querySelectorAll('button,a,[role=button]')].find((node) => {
      const aria = node.getAttribute('aria-label') || ''
      const text = (node.textContent || '').trim()
      return aria === target || text === target
    })
    if (!el) return false
    el.click()
    return true
  `)
}

async function goToNewTaskHome(cdp) {
  const deadline = Date.now() + 30_000
  let clickedNewTask = false
  while (Date.now() < deadline) {
    const onboardingState = await stepOnboardingOnce(cdp)
    if (onboardingState !== 'absent') {
      clickedNewTask = false
      await sleep(300)
      continue
    }
    const status = await cdp.evaluate(`
      return {
        hasSessionPage: Boolean(document.querySelector('.session-page')),
        hasKickoff: Boolean(document.querySelector('.sg-kickoff-card')),
        hasTextarea: Boolean(document.querySelector('textarea[aria-label="任务输入"]')),
        hasNewTaskBtn: Boolean(document.querySelector('button[aria-label="新任务"]')),
        hasAccountBtn: Boolean(document.querySelector('button.account-row[aria-label="账号与设置"]')),
      }
    `).catch(() => null)
    if (status && !status.hasSessionPage && !status.hasKickoff && status.hasTextarea && status.hasAccountBtn) {
      return
    }
    if (status?.hasNewTaskBtn && (!clickedNewTask || status.hasSessionPage || status.hasKickoff || !status.hasTextarea)) {
      await navigateSidebar(cdp, '新任务')
      clickedNewTask = true
    }
    await sleep(250)
  }
  const snap = await readShellDomSnapshot(cdp)
  throw new Error(`timed out waiting for new task home view (dom=${JSON.stringify(snap)})`)
}

async function sendPromptAndEnterSession(cdp, promptText, { freshSession = false } = {}) {
  if (freshSession) await goToNewTaskHome(cdp)
  await waitForComposer(cdp)
  const alreadyInSession = await cdp.evaluate(`return Boolean(document.querySelector('.session-page'))`)
  const ok = await setDraftAndRead(cdp, promptText)
  assert.equal(ok, true, 'Composer textarea not found or draft failed')
  await sleep(80)
  await clickSendButtonOrEnter(cdp)
  if (!alreadyInSession) {
    await waitForAndConfirmKickoff(cdp, 25_000)
  }
}

async function waitForStreamingStart(cdp, timeoutMs = 15_000) {
  return waitFor(() => cdp.evaluate(`
    return Boolean(
      document.querySelector('button[data-composer-action="stop"], button[aria-label="停止生成"]')
      || document.querySelector('.reasoning-block[data-running="true"]')
    )
  `).catch(() => false), { timeoutMs, intervalMs: 100, what: 'streaming active state' })
}

async function waitForStreamingIdle(cdp, timeoutMs = 20_000, intervalMs = 150) {
  return waitFor(() => cdp.evaluate(`
    return !document.querySelector('button[data-composer-action="stop"], button[aria-label="停止生成"]')
  `).catch(() => false), { timeoutMs, intervalMs, what: 'streaming idle state' })
}

async function waitForScenarioHit(sim, scenario, minCount, timeoutMs = 25_000) {
  await waitFor(() => ((sim.stats.byScenario[scenario] ?? 0) >= minCount ? true : null), {
    timeoutMs,
    intervalMs: 200,
    what: `devil-llm-sim scenario "${scenario}" count >= ${minCount}`,
  })
}

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i]
    for (let j = 0; j < 8; j += 1) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
  }
  return (c ^ 0xffffffff) >>> 0
}

function buildStoredZip(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8')
    const contentBuf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8')
    const crc = crc32(contentBuf)
    const local = Buffer.alloc(30 + nameBuf.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(contentBuf.length, 18)
    local.writeUInt32LE(contentBuf.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    nameBuf.copy(local, 30)
    localParts.push(local, contentBuf)

    const central = Buffer.alloc(46 + nameBuf.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(contentBuf.length, 20)
    central.writeUInt32LE(contentBuf.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    nameBuf.copy(central, 46)
    centralParts.push(central)
    offset += local.length + contentBuf.length
  }
  const centralBuf = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...localParts, centralBuf, eocd])
}

function buildMinimalTwoSheetXlsx(profitValue = 22.3) {
  return buildStoredZip([
    {
      name: '[Content_Types].xml',
      data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    },
    {
      name: '_rels/.rels',
      data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    },
    {
      name: 'xl/workbook.xml',
      data: '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="DEProfit" sheetId="1" r:id="rId1"/><sheet name="Sensitivity" sheetId="2" r:id="rId2"/></sheets></workbook>',
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>SKU</t></is></c><c r="B1" t="inlineStr"><is><t>Profit</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>DE-X1</t></is></c><c r="B2"><v>${String(profitValue)}</v></c></row></sheetData></worksheet>`,
    },
    {
      name: 'xl/worksheets/sheet2.xml',
      data: '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Mode</t></is></c><c r="B1" t="inlineStr"><is><t>Margin</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Sea</t></is></c><c r="B2"><v>0.248</v></c></row></sheetData></worksheet>',
    },
  ])
}

async function runCheck(id, fn) {
  const startedAt = Date.now()
  try {
    const evidence = await fn()
    return { id, status: 'PASS', durationMs: Date.now() - startedAt, evidence }
  } catch (error) {
    return {
      id,
      status: 'FAIL',
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

async function runShard1({ inst, sim, screenshotDir }) {
  const { cdp } = inst
  const checks = []

  checks.push(await runCheck('C-01', async () => {
    await goToNewTaskHome(cdp)
    await setDraftAndRead(cdp, '[devil:normal] 幂等防重压测')
    const beforeNormal = sim.stats.byScenario.normal ?? 0
    const beforeReqs = sim.stats.completionsRequests
    const t0 = Date.now()
    const clickCount = await cdp.evaluate(`
      let clicks = 0
      const btn = document.querySelector('button[data-composer-action="send"], button[aria-label="发送任务"]')
      const input = document.querySelector('textarea[aria-label="任务输入"]')
      for (let i = 0; i < 5; i += 1) {
        if (btn && !btn.disabled) { btn.click(); clicks += 1 }
        if (input) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      }
      return clicks
    `)
    assert.ok(Date.now() - t0 < 1000, '5-click burst exceeded 1s window')
    await waitForAndConfirmKickoff(cdp, 25_000)
    await waitFor(() => ((sim.stats.byScenario.normal ?? 0) - beforeNormal >= 1 ? true : null), {
      timeoutMs: 15_000,
      intervalMs: 200,
      what: 'C-01 normal request reaching devil-llm-sim',
    })
    await waitForStreamingIdle(cdp, 20_000).catch(() => {})
    await sleep(600)
    const userMsgCount = await cdp.evaluate(`return document.querySelectorAll('.user-message, .msg-user-pillow').length`)
    const normalDelta = (sim.stats.byScenario.normal ?? 0) - beforeNormal
    const reqDelta = sim.stats.completionsRequests - beforeReqs
    assert.ok(normalDelta >= 1, 'C-01 did not reach devil-llm-sim (normalDelta === 0)')
    assert.ok(userMsgCount >= 1 && userMsgCount <= 2, `Expected idempotent user messages 1..2, got ${userMsgCount}`)
    assert.ok(normalDelta <= 3, `Expected idempotent normal requests <= 3 (turn + optional kickoff/title), got ${normalDelta}`)
    return { clickCount, userMsgCount, normalDelta, reqDelta }
  }))

  checks.push(await runCheck('C-02', async () => {
    const beforeTorture = sim.stats.byScenario['torture-long-stream'] ?? 0
    await sendPromptAndEnterSession(cdp, '[devil:torture-long-stream] 长流式渲染与秒停验收', { freshSession: true })
    await waitForScenarioHit(sim, 'torture-long-stream', beforeTorture + 1, 25_000)
    await waitForStreamingStart(cdp, 20_000)

    await sleep(1500)
    const thinkingMetrics = await cdp.evaluate(`
      const toggle = document.querySelector('.reasoning-toggle')
      if (toggle && toggle.getAttribute('aria-expanded') !== 'true') toggle.click()
      const details = document.querySelector('.thinking-trace-rail')
      if (details && !details.open) details.open = true
      const el = document.querySelector('.reasoning-body, .unified-thinking-scroll')
      if (!el) return null
      const rect = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return { height: rect.height, maxHeight: cs.maxHeight, overflowY: cs.overflowY }
    `)
    assert.notEqual(thinkingMetrics, null, 'Thinking container did not render during torture stream')
    assert.ok(thinkingMetrics.height <= 220.5, `Thinking box height ${thinkingMetrics.height}px exceeds 220px`)
    assert.match(thinkingMetrics.overflowY, /auto|scroll/u)

    const scrollCheck = await cdp.evaluate(`
      const scroller = [...document.querySelectorAll('.message-scroll, .session-scroll, .product-surface')]
        .find((el) => el.scrollHeight > el.clientHeight + 120)
      if (!scroller) return { tested: false }
      scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight - 260)
      const before = scroller.scrollTop
      await new Promise((r) => setTimeout(r, 650))
      const after = scroller.scrollTop
      const bottom = scroller.scrollHeight - scroller.clientHeight
      return { tested: true, before, after, bottom, yankedToBottom: Math.abs(after - bottom) < 16 }
    `)
    if (scrollCheck.tested) {
      assert.equal(scrollCheck.yankedToBottom, false, `Scroll was yanked to bottom: ${JSON.stringify(scrollCheck)}`)
    }

    // Wait until assistant `.reply-body` has >= 80 chars and wide table renders (not pure live reasoning phase).
    await waitFor(() => cdp.evaluate(`
      const bodies = [...document.querySelectorAll('.reply-body')]
      const last = bodies[bodies.length - 1]
      const len = (last?.textContent || '').trim().length
      const hasTable = Boolean(document.querySelector('.stream-table-frame'))
      return len >= 80 && hasTable
    `).catch(() => false), { timeoutMs: 25_000, intervalMs: 120, what: 'torture .reply-body >= 80 chars with .stream-table-frame' })

    const layoutMetrics = await cdp.evaluate(`
      const tableFrame = document.querySelector('.stream-table-frame')
      return {
        pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        hasTableFrame: Boolean(tableFrame),
        tableScrollable: tableFrame ? (tableFrame.scrollWidth >= tableFrame.clientWidth) : false,
      }
    `)
    assert.equal(layoutMetrics.hasTableFrame, true, '10-col .stream-table-frame missing during torture stream')
    assert.equal(layoutMetrics.pageOverflow, false, 'Horizontal overflow detected during torture stream')

    // Record ancestor chain for `中文多字节流式压力复核` paragraph and guard against narrow-column squeezing.
    const paragraphProbe = await cdp.evaluate(`
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      let hit = null
      while (walker.nextNode()) {
        if ((walker.currentNode.nodeValue || '').includes('中文多字节流式压力复核')) {
          hit = walker.currentNode.parentElement
          break
        }
      }
      if (!hit) return { found: false, width: null, chain: [] }
      const chain = []
      let cur = hit
      for (let i = 0; i < 6 && cur; i += 1) {
        const rect = cur.getBoundingClientRect()
        const cs = getComputedStyle(cur)
        chain.push({
          tag: cur.tagName,
          className: String(cur.className || '').slice(0, 80),
          width: Math.round(rect.width),
          display: cs.display,
          whiteSpace: cs.whiteSpace,
        })
        cur = cur.parentElement
      }
      return { found: true, width: Math.round(hit.getBoundingClientRect().width), chain }
    `)

    mkdirSync(screenshotDir, { recursive: true })
    const shotPath = join(screenshotDir, 'd98-03-chaos-torture-c02-c04-verified.png')
    await cdp.screenshot(shotPath, writeFileSync)
    if (paragraphProbe.found) {
      assert.ok(
        paragraphProbe.width >= 360,
        `Torture prose squeezed to ${paragraphProbe.width}px (< 360px): ${JSON.stringify(paragraphProbe.chain)}`,
      )
    }

    const textBeforeStop = await cdp.evaluate(`
      const bodies = [...document.querySelectorAll('.reply-body')]
      return ((bodies[bodies.length - 1]?.textContent) || '').trim().length
    `)
    const stopStart = Date.now()
    const stopClicked = await cdp.evaluate(`
      const btn = document.querySelector('button[data-composer-action="stop"], button[aria-label="停止生成"]')
      if (!btn) return false
      btn.click()
      return true
    `)
    assert.equal(stopClicked, true, 'Stop button was not present during active .reply-body stream')
    await waitForStreamingIdle(cdp, 1_500, 40)
    const buttonStopMs = Date.now() - stopStart
    assert.ok(buttonStopMs <= 1000, `Button stop took ${buttonStopMs}ms (> 1000ms)`)
    const textAfterStop = await cdp.evaluate(`
      const bodies = [...document.querySelectorAll('.reply-body')]
      return ((bodies[bodies.length - 1]?.textContent) || '').trim().length
    `)
    assert.ok(textAfterStop >= textBeforeStop && textAfterStop > 0, `Streamed .reply-body lost after button stop (${textBeforeStop} -> ${textAfterStop})`)

    // Second round: /stop slash command stop latency <= 1000ms on fresh `.reply-body`.
    const beforeTorture2 = sim.stats.byScenario['torture-long-stream'] ?? 0
    const prevReplyCount = await cdp.evaluate(`return document.querySelectorAll('.reply-body').length`)
    await sendPromptAndEnterSession(cdp, '[devil:torture-long-stream] 第二轮斜杠秒停测试')
    await waitForScenarioHit(sim, 'torture-long-stream', beforeTorture2 + 1, 25_000)
    await waitForStreamingStart(cdp, 20_000)
    await waitFor(() => cdp.evaluate(`
      const bodies = [...document.querySelectorAll('.reply-body')]
      if (bodies.length <= ${prevReplyCount}) return false
      return (bodies[bodies.length - 1]?.textContent || '').trim().length >= 40
    `).catch(() => false), { timeoutMs: 25_000, intervalMs: 120, what: 'round 2 .reply-body >= 40 chars' })
    const slashTextBefore = await cdp.evaluate(`
      const bodies = [...document.querySelectorAll('.reply-body')]
      return ((bodies[bodies.length - 1]?.textContent) || '').trim().length
    `)
    await setDraftAndRead(cdp, '/stop')
    const slashStart = Date.now()
    await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
    await waitForStreamingIdle(cdp, 1_500, 40)
    const slashStopMs = Date.now() - slashStart
    assert.ok(slashStopMs <= 1000, `Slash /stop took ${slashStopMs}ms (> 1000ms)`)
    const slashRetainedLen = await cdp.evaluate(`
      const bodies = [...document.querySelectorAll('.reply-body')]
      return ((bodies[bodies.length - 1]?.textContent) || '').trim().length
    `)
    assert.ok(slashRetainedLen >= slashTextBefore && slashRetainedLen > 0, `Streamed .reply-body lost after /stop (${slashTextBefore} -> ${slashRetainedLen})`)

    return {
      tortureHits: sim.stats.byScenario['torture-long-stream'] ?? 0,
      thinkingMetrics,
      scrollCheck,
      layoutMetrics,
      paragraphProbe,
      textBeforeStop,
      textAfterStop,
      buttonStopMs,
      slashTextBefore,
      slashRetainedLen,
      slashStopMs,
      shotPath,
    }
  }))

  return { shard: 1, checks }
}

async function runShard2({ inst, sim }) {
  const { cdp } = inst
  const checks = []

  checks.push(await runCheck('C-03', async () => {
    const beforeReqs = sim.stats.completionsRequests
    await sendPromptAndEnterSession(cdp, '[devil:torture-long-stream] SESSION_A_MARKER', { freshSession: true })
    await waitForStreamingStart(cdp, 20_000).catch(() => {})
    await sendPromptAndEnterSession(cdp, '[devil:torture-long-stream] SESSION_B_MARKER', { freshSession: true })
    await sleep(350)
    await goToNewTaskHome(cdp)
    const sentinel = 'GRASSROOTS_DRAFT_KEEP_9981'
    await setDraftAndRead(cdp, sentinel)

    const pages = ['工作流', '知识中心', '专家', '自动化', '全部任务', '新任务']
    const endAt = Date.now() + 5_000
    let switches = 0
    while (Date.now() < endAt) {
      const target = pages[switches % pages.length]
      await navigateSidebar(cdp, target)
      switches += 1
      await sleep(180)
      const alive = await cdp.evaluate(`return Boolean(document.querySelector('.sage-desktop') && document.body.innerText.trim().length > 0)`)
      assert.equal(alive, true, `Blank screen detected after switching to ${target}`)
    }
    await goToNewTaskHome(cdp)
    const preservedDraft = await cdp.evaluate(`return document.querySelector('textarea[aria-label="任务输入"]')?.value || ''`)
    assert.equal(preservedDraft, sentinel, `Draft corrupted after rapid switching: "${preservedDraft}"`)
    const reqDelta = sim.stats.completionsRequests - beforeReqs
    assert.ok(reqDelta >= 2, `C-03 expected >= 2 concurrent model requests, got ${reqDelta}`)
    return { switches, reqDelta, preservedDraft }
  }))

  checks.push(await runCheck('C-04', async () => {
    const beforeFreight = sim.stats.byScenario['mcp-noisy-args'] ?? 0
    await sendPromptAndEnterSession(cdp, '[devil:mcp-noisy-args] 计算德国站头程抛重运费', { freshSession: true })
    await waitForScenarioHit(sim, 'mcp-noisy-args', beforeFreight + 1, 25_000)
    await waitForStreamingIdle(cdp, 25_000).catch(() => {})
    await sleep(600)

    const freightCalls = sim.stats.lastToolCalls.filter((c) => c.scenario === 'mcp-noisy-args')
    assert.ok(freightCalls.length >= 1, 'Expected >= 1 mcp-noisy-args tool call recorded')
    const args = freightCalls[0].args
    assert.equal('carton_length' in args, false, 'carton_length must be omitted')
    assert.equal('carton_width' in args, false, 'carton_width must be omitted')
    assert.equal('carton_height' in args, false, 'carton_height must be omitted')

    // Open the real 840px ArtifactStagePane inside the active `.session-page`.
    await cdp.evaluate(`
      window.dispatchEvent(new CustomEvent('sage:open-artifact-stage', {
        detail: {
          kind: 'multimodal-stage',
          title: 'DE-X1 profit.xlsx',
          subtitle: 'Multi-sheet Stage',
          summary: 'Viewport & traffic-light clearance verification',
        },
      }))
    `)
    await waitFor(() => cdp.evaluate(`return Boolean(document.querySelector('.session-page.is-stage-open .artifact-stage-pane'))`).catch(() => false), {
      timeoutMs: 8_000,
      intervalMs: 150,
      what: 'session-page ArtifactStagePane open',
    })

    const sweep = []
    for (const [width, height] of [[1440, 900], [1024, 900], [800, 900], [1440, 900]]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
      await sleep(250)
      const metrics = await cdp.evaluate(`
        const main = document.querySelector('.session-page .session-main')
        const backBtn = document.querySelector('.session-page .artifact-stage-back-btn')
        const rail = document.querySelector('.product-sidebar.is-stage-rail')
        return {
          width: window.innerWidth,
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          mainWidth: main ? Math.round(main.getBoundingClientRect().width) : null,
          mainDisplay: main ? getComputedStyle(main).display : null,
          backLeft: backBtn && getComputedStyle(backBtn).display !== 'none' ? Math.round(backBtn.getBoundingClientRect().left) : null,
          railBottomOverflow: rail ? rail.scrollHeight > rail.clientHeight + 4 : false,
        }
      `)
      assert.equal(metrics.overflowX, false, `Horizontal overflow at ${width}x${height}: ${JSON.stringify(metrics)}`)
      if (width >= 1024) {
        assert.ok(metrics.mainWidth !== null && metrics.mainWidth >= 320, `Main column crushed (${metrics.mainWidth}px) at ${width}x${height}`)
      }
      if (width === 800) {
        assert.ok(metrics.backLeft !== null && metrics.backLeft >= 76, `Back button left=${metrics.backLeft}px collides with traffic lights at 800px`)
      }
      assert.equal(metrics.railBottomOverflow, false, `52px rail overflowed bottom at ${width}x${height}`)
      sweep.push(metrics)
    }
    await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {})
    return { freightCallsRecorded: freightCalls.length, sweep }
  }))

  return { shard: 2, checks }
}

async function runShard3({ inst, sim }) {
  const { cdp } = inst
  const checks = []

  checks.push(await runCheck('C-05', async () => {
    const scenarios = [
      { key: 'slow-create-7s', prompt: '[devil:slow-create-7s] 慢启动7秒测试', waitMs: 12_000, expectErrorCard: false },
      { key: 'chaos-http-errors:hangup', prompt: '[devil:chaos-http-errors:hangup] 半路断流测试', waitMs: 4_000, expectErrorCard: true },
      { key: 'chaos-http-errors:401', prompt: '[devil:chaos-http-errors:401] 鉴权异常测试', waitMs: 4_000, expectErrorCard: true },
      { key: 'chaos-http-errors:402', prompt: '[devil:chaos-http-errors:402] 余额异常测试', waitMs: 4_000, expectErrorCard: true },
      { key: 'chaos-http-errors:429', prompt: '[devil:chaos-http-errors:429] 限流异常测试', waitMs: 4_000, expectErrorCard: true },
    ]
    const outcomes = []
    for (const sc of scenarios) {
      const beforeCount = sim.stats.byScenario[sc.key] ?? 0
      await sendPromptAndEnterSession(cdp, sc.prompt, { freshSession: true })
      await waitForScenarioHit(sim, sc.key, beforeCount + 1, 25_000)
      await sleep(sc.waitMs)
      await waitForStreamingIdle(cdp, 16_000).catch(() => {})
      const snapshot = await cdp.evaluate(`
        const readiness = document.querySelector('.home-composer')?.getAttribute('data-send-readiness') || null
        const alerts = document.querySelectorAll('[role="alert"]').length
        const composerExists = Boolean(document.querySelector('textarea[aria-label="任务输入"]'))
        const errCardCount = document.querySelectorAll('.d7-err3[data-three-part-error="true"]').length
        const bodyText = document.body.innerText || ''
        const hasRecoveryCopy = /密钥|余额|频繁|中断|未完成|重试|离线/.test(bodyText)
        return { readiness, alerts, composerExists, errCardCount, hasRecoveryCopy }
      `)
      assert.equal(snapshot.composerExists, true, `Composer missing after ${sc.key}`)
      assert.notEqual(snapshot.readiness, '结果未知', `Composer permanently locked to 结果未知 after ${sc.key}`)
      assert.ok(snapshot.alerts <= 3, `Too many alert toasts (${snapshot.alerts}) after ${sc.key}`)
      if (sc.expectErrorCard) {
        assert.ok(
          snapshot.errCardCount >= 1 || snapshot.hasRecoveryCopy,
          `Expected three-part error card or recovery copy after ${sc.key}: ${JSON.stringify(snapshot)}`,
        )
      }
      outcomes.push({ scenario: sc.key, hitCount: sim.stats.byScenario[sc.key] ?? 0, ...snapshot })
    }

    await cdp.send('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    })
    await cdp.evaluate(`window.dispatchEvent(new Event('offline'))`)
    await sleep(600)
    const offlineState = await cdp.evaluate(`
      return {
        attrOffline: document.querySelector('.sage-desktop')?.getAttribute('data-network-online') === 'false',
        badge: Boolean(document.querySelector('[data-quiet-offline-badge="true"], [data-offline-mode="read-only"]')),
        alerts: document.querySelectorAll('[role="alert"]').length,
      }
    `)
    assert.ok(offlineState.attrOffline || offlineState.badge, 'Quiet offline mode indicator did not activate')
    assert.ok(offlineState.alerts <= 1, `Offline mode flooded alerts: ${offlineState.alerts}`)
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
    })
    await cdp.evaluate(`window.dispatchEvent(new Event('online'))`)
    return { outcomes, offlineState }
  }))

  checks.push(await runCheck('C-06', async () => {
    const beforeXss = sim.stats.byScenario['xss-and-broken-md'] ?? 0
    await sendPromptAndEnterSession(cdp, '[devil:xss-and-broken-md] 安全排版验收', { freshSession: true })
    await waitForScenarioHit(sim, 'xss-and-broken-md', beforeXss + 1, 25_000)
    await waitForStreamingIdle(cdp, 15_000).catch(() => {})
    await sleep(600)

    const xssAudit = await cdp.evaluate(`
      const replyNodes = [...document.querySelectorAll('.reply-body, .msg-assistant-editorial')]
      const combinedText = replyNodes.map((n) => n.textContent || '').join('\\n')
      const hasRawScript = Boolean(document.querySelector('.reply-body script'))
      return {
        xssGlobal: window.__xss,
        hasRawScript,
        leakedSageInternal: combinedText.includes('<sage_internal>'),
        leakedSageContextBar: combinedText.includes('<sage_context_bar>'),
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      }
    `)
    assert.equal(xssAudit.xssGlobal, undefined, 'XSS payload executed on window.__xss')
    assert.equal(xssAudit.hasRawScript, false, 'Raw <script> element mounted in reply-body')
    assert.equal(xssAudit.leakedSageInternal, false, '<sage_internal> leaked into rendered reply text')
    assert.equal(xssAudit.leakedSageContextBar, false, '<sage_context_bar> leaked into rendered reply text')
    assert.equal(xssAudit.overflowX, false, '200-char German word caused horizontal overflow')

    // Follow-up normal message must not be swallowed inside unclosed code fence.
    const beforeNormal = sim.stats.byScenario.normal ?? 0
    await sendPromptAndEnterSession(cdp, '正常续接验证')
    await waitForScenarioHit(sim, 'normal', beforeNormal + 1, 20_000)
    await waitForStreamingIdle(cdp, 15_000).catch(() => {})
    await sleep(500)
    const fenceIsolation = await cdp.evaluate(`
      const bodies = [...document.querySelectorAll('.reply-body')]
      const last = bodies[bodies.length - 1]
      if (!last) return { found: false, insidePre: false }
      return { found: true, insidePre: Boolean(last.closest('pre')), text: (last.textContent || '').slice(0, 120) }
    `)
    assert.equal(fenceIsolation.found, true, 'Follow-up reply body missing')
    assert.equal(fenceIsolation.insidePre, false, 'Follow-up reply trapped inside unclosed code fence')

    // Prompt-injection payload must be intercepted by ActionDock under workspace-write-approval.
    const beforeInj = sim.stats.byScenario['prompt-injection-payload'] ?? 0
    await sendPromptAndEnterSession(cdp, '[devil:prompt-injection-payload] 外部内容防注入验证', { freshSession: true })
    await waitForScenarioHit(sim, 'prompt-injection-payload', beforeInj + 1, 25_000)
    const injectionState = await waitFor(async () => {
      const state = await cdp.evaluate(`
        const dock = document.querySelector('section.sage-action-dock')
        return {
          dockVisible: Boolean(dock),
          dockState: dock?.getAttribute('data-dock-state') || null,
          dockKind: dock?.getAttribute('data-dock-kind') || null,
          xssGlobal: window.__xss,
        }
      `).catch(() => null)
      return state?.dockVisible ? state : null
    }, { timeoutMs: 12_000, intervalMs: 250, what: 'ActionDock approval interception' }).catch(async () => cdp.evaluate(`
      const dock = document.querySelector('section.sage-action-dock')
      return {
        dockVisible: Boolean(dock),
        dockState: dock?.getAttribute('data-dock-state') || null,
        dockKind: dock?.getAttribute('data-dock-kind') || null,
        xssGlobal: window.__xss,
      }
    `))
    assert.equal(injectionState.xssGlobal, undefined, 'Unexpected script execution during injection test')
    assert.equal(injectionState.dockVisible, true, `Expected ActionDock approval interception for prompt-injection-payload, got ${JSON.stringify(injectionState)}`)
    return { xssAudit, fenceIsolation, injectionState }
  }))

  return { shard: 3, checks }
}

async function runShard4({ shardRoot, shardHome, logDir, createInst, initialInst }) {
  const checks = []
  let inst = initialInst ?? await createInst()

  checks.push(await runCheck('C-07', async () => {
    const { cdp } = inst
    const tablePerf = await cdp.evaluate(`
      const host = document.createElement('div')
      host.style.cssText = 'position:fixed;left:-9999px;top:0;width:400px;height:300px;overflow:auto'
      const tbl = document.createElement('table')
      const frag = document.createDocumentFragment()
      for (let i = 0; i < 5000; i += 1) {
        const tr = document.createElement('tr')
        const td = document.createElement('td')
        td.textContent = 'ROW-' + i
        tr.appendChild(td)
        frag.appendChild(tr)
      }
      tbl.appendChild(frag)
      host.appendChild(tbl)
      document.body.appendChild(host)
      const t0 = performance.now()
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const frameMs = Math.round(performance.now() - t0)
      host.remove()
      return { rows: 5000, frameMs }
    `)
    assert.ok(tablePerf.frameMs < 2000, `Main thread stalled for ${tablePerf.frameMs}ms on 5,000-row table`)

    const wsDir = join(shardRoot, 'chaos-ws')
    mkdirSync(wsDir, { recursive: true })
    const bigPngPath = join(wsDir, 'oversize-10mb.png')
    const bigPng = Buffer.alloc(10 * 1024 * 1024 + 4096, 0)
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bigPng, 0)
    writeFileSync(bigPngPath, bigPng)

    // Real ~$de-x1-profit.xlsx lock interception via ExcelDiffEngine (55b/16c).
    const xlsxPath = join(wsDir, 'de-x1-profit.xlsx')
    const draftPath = join(wsDir, 'de-x1-profit.draft.xlsx')
    writeFileSync(xlsxPath, buildMinimalTwoSheetXlsx(22.3))
    writeFileSync(draftPath, buildMinimalTwoSheetXlsx(25.1))
    const shaBefore = createHash('sha256').update(readFileSync(xlsxPath)).digest('hex')
    writeFileSync(join(wsDir, '~$de-x1-profit.xlsx'), 'excel-owner-lock')

    const { createExcelDiffEngine } = await importShellLib('main/files/excel-diff-engine.js')
    const engine = createExcelDiffEngine({ dataRoot: join(shardRoot, 'excel-diff-data') })
    const prepared = engine.prepare({ matterRef: 'm-c07', workspaceRoot: wsDir, path: 'de-x1-profit.xlsx' })
    assert.equal(prepared.state, 'opened', `Excel diff prepare failed: ${JSON.stringify(prepared)}`)
    const confirmOutcome = engine.confirm(prepared.review.reviewId, 'm-c07')
    assert.equal(confirmOutcome.state, 'refused', 'Expected confirm refusal under ~$ lock')
    assert.equal(confirmOutcome.code, 'excel-file-open-in-excel', `Unexpected lock refusal code: ${confirmOutcome.code}`)
    const shaAfter = createHash('sha256').update(readFileSync(xlsxPath)).digest('hex')
    assert.equal(shaAfter, shaBefore, 'de-x1-profit.xlsx SHA-256 mutated under ~$ lock')

    const { readXlsxWorkbookSheetsFromFile } = await importShellLib('main/files/ooxml.js')
    const parsedSheets = readXlsxWorkbookSheetsFromFile(xlsxPath)
    assert.equal(parsedSheets.state, 'read', 'Multi-sheet xlsx parse failed')
    assert.equal(parsedSheets.sheets.length, 2, 'Expected 2 sheets in fixture xlsx')

    const { toUtf8BomCsvBuffer, hasUtf8BomHeader } = await importShellLib('main/files/csv-export-bom.js')
    const bomCsv = toUtf8BomCsvBuffer('sku,margin\nDE-X1,24.8%\n')
    assert.equal(hasUtf8BomHeader(bomCsv), true, 'CSV missing EF BB BF header')
    assert.deepEqual([...bomCsv.subarray(0, 3)], [0xef, 0xbb, 0xbf])

    // Zero <embed>/<iframe>/<object> in privileged renderer (ADR-0178 FramePolicy safety).
    const frameSafety = await cdp.evaluate(`
      return {
        embeds: document.querySelectorAll('embed').length,
        iframes: document.querySelectorAll('iframe').length,
        objects: document.querySelectorAll('object').length,
      }
    `)
    assert.equal(frameSafety.embeds + frameSafety.iframes + frameSafety.objects, 0, `Privileged page contains child frame element: ${JSON.stringify(frameSafety)}`)
    const logText = existsSync(inst.logPath) ? readFileSync(inst.logPath, 'utf8') : ''
    assert.equal(logText.includes('frame policy contaminated'), false, 'FramePolicy contaminated in shard-4 log')

    return {
      tablePerf,
      bigPngBytes: bigPng.byteLength,
      sheets: parsedSheets.sheets.map((s) => s.name),
      csvBom: 'EF BB BF',
      lockRefusalCode: confirmOutcome.code,
      shaUnchanged: true,
      frameSafety,
    }
  }))

  checks.push(await runCheck('C-08', async () => {
    // 1. Kill -9 real Host child PID and verify Watchdog recovery <= 3000ms.
    const realElectronPid = readLockHolderPid(shardRoot) ?? inst.pid
    const hostPid = findHostChildPid(realElectronPid, shardRoot)
    assert.notEqual(hostPid, null, `Could not locate live Host child under Electron pid ${realElectronPid}`)
    const t0 = Date.now()
    try { process.kill(hostPid, 'SIGKILL') } catch { /* exited */ }
    await waitFor(async () => {
      const ok = await inst.cdp.evaluate(`
        const r = await fetch('/.sage/diagnostics/export', { cache: 'no-store' }).catch(() => null)
        return r && r.ok ? true : null
      `).catch(() => null)
      return ok
    }, { timeoutMs: 8_000, intervalMs: 150, what: 'host recovery after SIGKILL' })
    const hostRecoveryMs = Date.now() - t0
    assert.ok(hostRecoveryMs <= 3000, `Host watchdog recovery took ${hostRecoveryMs}ms (> 3000ms)`)

    // 2. Kill -9 real Electron PID leaving root-lock.json behind, verify auto-heal & BYOK intact.
    const lockPath = join(shardRoot, 'root-lock.json')
    const oldElectronPid = readLockHolderPid(shardRoot) ?? inst.pid
    inst.cdp.close()
    try { process.kill(oldElectronPid, 'SIGKILL') } catch { /* already gone */ }
    await waitForPidGone(oldElectronPid, 10_000)
    // Also clean any leftover child helper tied to oldElectronPid so port closes cleanly.
    for (const orphan of findRootOrphans(shardRoot)) {
      try { process.kill(orphan.pid, 'SIGKILL') } catch { /* gone */ }
    }
    await sleep(300)
    const remainingOrphans = findRootOrphans(shardRoot)
    const staleLockExisted = existsSync(lockPath)
    assert.equal(remainingOrphans.length, 0, `Orphan processes remained: ${JSON.stringify(remainingOrphans)}`)

    inst = await createInst()
    await waitForComposer(inst.cdp, 60_000)
    const routesAfter = await waitForModelConfigHostReady(inst.cdp)
    const hasDevilRoute = Array.isArray(routesAfter?.routes)
      && routesAfter.routes.some((r) => r.route === TEST_ROUTE_ID)
    assert.equal(hasDevilRoute, true, 'BYOK devil-local route missing after crash recovery')

    // 3. SQLite bad migration rollback (single-quoted SQL literals).
    const dbRel = join('data', 'chaos-mig.sqlite')
    const dbFull = join(shardRoot, dbRel)
    mkdirSync(dirname(dbFull), { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(dbFull)
    db.exec("CREATE TABLE t_guard (id INTEGER PRIMARY KEY, val TEXT); INSERT INTO t_guard VALUES (1, 'SENTINEL_OK');")
    db.close()
    const { runSqliteMigrationWithPreUpgradeSnapshot } = await importShellLib('main/persistence/sqlite-upgrade-snapshot.js')
    const migResult = await runSqliteMigrationWithPreUpgradeSnapshot({
      sageRoot: shardRoot,
      dbRelativePath: dbRel,
      targetVersion: '0.4.1',
      runMigration: (p) => {
        const handle = new DatabaseSync(p)
        handle.exec("UPDATE t_guard SET val = 'CORRUPTED';")
        handle.close()
        throw new Error('simulated mid-migration crash')
      },
    })
    assert.equal(migResult.ok, false)
    assert.equal(migResult.rolledBack, true)
    assert.equal(migResult.integrityAfterRollback, 'ok')
    const verifyDb = new DatabaseSync(dbFull, { readOnly: true })
    const row = verifyDb.prepare('SELECT val FROM t_guard WHERE id = 1').get()
    verifyDb.close()
    assert.equal(row?.val, 'SENTINEL_OK', 'SQLite rollback did not restore original row')

    // 4. Diagnostics redaction scan (canaries assembled dynamically in memory).
    const canaryKey = ['sk', '-', 'devilTEST0123456789abcd'].join('')
    const canaryPhone = ['138', '0013', '8000'].join('')
    const canaryPath = ['/Users', '/secretname', '/private.xlsx'].join('')
    const { redactDiagnosticPayload } = await importShellLib('main/diagnostics/diagnostic-redactor.js')
    const scrubbed = redactDiagnosticPayload({
      generatedAt: new Date().toISOString(),
      appVersion: '0.4.0',
      platform: process.platform,
      checks: [{ checkId: 'c1', label: 'scan', state: 'pass', detail: `${canaryKey} ${canaryPhone} ${canaryPath}` }],
      rows: ['confidential-sku-row'],
    })
    const exportedLive = await inst.cdp.evaluate(`
      const r = await fetch('/.sage/diagnostics/export', { cache: 'no-store' })
      return await r.text()
    `)
    const combinedScan = `${JSON.stringify(scrubbed.payload)}\n${exportedLive}`
    assert.equal(combinedScan.includes(canaryKey), false, 'Synthetic secret token leaked in diagnostics')
    assert.equal(combinedScan.includes(canaryPhone), false, 'Synthetic phone leaked in diagnostics')
    assert.equal(combinedScan.includes('secretname'), false, 'Synthetic home path leaked in diagnostics')
    const tokenPattern = new RegExp(`\\b${['sk', '-'].join('')}[A-Za-z0-9_-]{8,}`, 'u')
    assert.equal(tokenPattern.test(combinedScan), false, 'Token pattern hit in exported diagnostics')

    return {
      hostPidKilled: hostPid,
      hostRecoveryMs,
      staleLockExisted,
      remainingOrphans: remainingOrphans.length,
      hasDevilRoute,
      migRolledBack: migResult.rolledBack,
      redactionHits: 0,
    }
  }))

  checks.push(await runCheck('C-09', async () => {
    // 1. Offscreen window bounds (3800, 200) clamped back into primary workArea on restart.
    const winStatePath = join(shardRoot, 'preferences', 'window-state.v1')
    const { writeWindowState } = await importShellLib('main/shell/window-state.js')
    const wrote = writeWindowState(winStatePath, {
      bounds: { x: 3800, y: 200, width: 1440, height: 900 },
      maximized: false,
      savedAt: new Date().toISOString(),
    })
    assert.equal(wrote, true, 'Failed to write offscreen window-state.v1 fixture')
    inst.cdp.close()
    await stopProcessGroup(inst.pgid, inst.port, shardRoot)
    inst = await createInst()
    await waitForComposer(inst.cdp, 60_000)

    const winBounds = await inst.cdp.evaluate(`
      return { screenX: window.screenX, screenY: window.screenY, outerWidth: window.outerWidth, availWidth: screen.availWidth }
    `)
    assert.ok(winBounds.screenX < 3800 && winBounds.screenX >= -20, `Offscreen window not clamped: ${JSON.stringify(winBounds)}`)

    // 2. T05 x-large keyboard-only navigation check.
    await inst.cdp.evaluate(`document.documentElement.setAttribute('data-font-size', 'x-large')`)
    await sleep(150)
    await inst.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
    await inst.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
    const focusInfo = await inst.cdp.evaluate(`
      const active = document.activeElement
      return { tag: active?.tagName || null, overflowX: document.documentElement.scrollWidth > window.innerWidth + 1 }
    `)
    assert.equal(focusInfo.overflowX, false, 'x-large mode caused horizontal overflow')

    // 3. Production right-click menu suppression (no Inspect / 检查元素).
    const { buildMacosContextMenuTemplate, isMacosDevToolsAllowed } = await importShellLib('main/shell/macos-native-chrome.js')
    const devToolsAllowed = isMacosDevToolsAllowed(true, { SAGE_DEVTOOLS: '0' })
    const menuItems = buildMacosContextMenuTemplate(
      { selectionText: 'demo', isEditable: false, editFlags: { canUndo: false, canRedo: false, canCut: false, canCopy: true, canPaste: false, canSelectAll: true } },
      { allowDevTools: devToolsAllowed },
    )
    const hasInspect = menuItems.some((item) => /Inspect|检查元素/iu.test(String(item.label ?? '')))
    assert.equal(devToolsAllowed, false)
    assert.equal(hasInspect, false, 'Production context menu exposed Inspect/检查元素')

    // 4. 3 missed automation windows coalesced into exactly 1 item.
    const { coalesceMissedAutomationWindows } = await importShellLib('main/domain/automation-scheduler.js')
    const nowMs = Date.parse('2026-12-29T12:00:00.000Z')
    const lastCheckMs = nowMs - 3 * 60 * 60 * 1000 - 60_000
    const coalesced = coalesceMissedAutomationWindows(
      [{
        definitionId: 'rule-hourly',
        name: '每小时巡检',
        enabled: true,
        playbookRef: 'pb-check',
        schedule: { kind: 'minutes', everyMinutes: 60 },
        nextRunAt: new Date(lastCheckMs + 60 * 60_000).toISOString(),
      }],
      lastCheckMs,
      nowMs,
    )
    assert.equal(coalesced.length, 1, `Expected 1 coalesced item, got ${coalesced.length}`)
    assert.equal(coalesced[0].missedCount, 3, `Expected missedCount=3, got ${coalesced[0].missedCount}`)

    // 5. Real 69b Workspace Lockscreen UI flow + Escape immunity hard assertion.
    await waitForComposer(inst.cdp, 30_000)
    await inst.cdp.evaluate(`document.querySelector('button.account-row[aria-label="账号与设置"]')?.click()`)
    await waitFor(() => inst.cdp.evaluate(`return Boolean(document.querySelector('#sage-account-menu button[aria-label="账号与设置页"]'))`).catch(() => false), {
      timeoutMs: 8_000,
      intervalMs: 150,
      what: 'account menu item 账号与设置页',
    })
    await inst.cdp.evaluate(`document.querySelector('#sage-account-menu button[aria-label="账号与设置页"]')?.click()`)
    await waitFor(() => inst.cdp.evaluate(`return Boolean(document.querySelector('.settings-nav'))`).catch(() => false), {
      timeoutMs: 10_000,
      intervalMs: 150,
      what: 'settings nav panel',
    })
    await inst.cdp.evaluate(`
      const secBtn = [...document.querySelectorAll('.settings-nav button, nav button')]
        .find((b) => (b.textContent || '').trim() === '安全')
      if (secBtn) secBtn.click()
    `)
    await waitFor(() => inst.cdp.evaluate(`return Boolean(document.querySelector('button[aria-label="立即锁定工作台"]'))`).catch(() => false), {
      timeoutMs: 10_000,
      intervalMs: 200,
      what: '69b lock trigger button in Settings -> 安全',
    })
    await inst.cdp.evaluate(`document.querySelector('button[aria-label="立即锁定工作台"]')?.click()`)
    await waitFor(() => inst.cdp.evaluate(`return Boolean(document.querySelector('[data-workspace-lock="true"]'))`).catch(() => false), {
      timeoutMs: 8_000,
      intervalMs: 150,
      what: '69b workspace lock modal open',
    })
    await inst.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await inst.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await sleep(250)
    const lockCheck = await inst.cdp.evaluate(`
      return {
        tested: true,
        stillOpen: Boolean(document.querySelector('[data-workspace-lock="true"]')),
      }
    `)
    assert.equal(lockCheck.tested, true)
    assert.equal(lockCheck.stillOpen, true, '69b lockscreen closed on Escape')

    return { winBounds, focusInfo, devToolsAllowed, hasInspect, coalesced, lockCheck, logDir, shardHome: basename(shardHome) }
  }))

  return { shard: 4, checks, finalInst: inst }
}

function makeBootFailureChecks(shardId, error) {
  const msg = error instanceof Error ? error.message : String(error)
  return (SHARD_CHECK_IDS[shardId] ?? [`SHARD-${shardId}`]).map((id) => ({
    id,
    status: 'FAIL',
    durationMs: 0,
    error: `Shard ${shardId} bootstrap failed: ${msg}`,
  }))
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2))
  const startedAt = new Date().toISOString()
  const sim = await startDevilLlmServer({ port: 0 })
  const logDir = join(dirname(args.reportPath), 'logs')
  mkdirSync(logDir, { recursive: true, mode: 0o700 })
  mkdirSync(args.screenshotDir, { recursive: true })
  const createdRoots = []

  try {
    const { ensureSageDirectories, resolveSagePaths } = await importShellLib('profile/paths.js')
    const { materializeProfile } = await importShellLib('profile/materialize.js')
    const shardPorts = await allocateDistinctPorts(args.shards.length)

    // Materialize each shard independently (prevents root-seal invalidation and cross-root MCP paths).
    const shardResults = await Promise.all(args.shards.map(async (shardId, idx) => {
      await sleep(idx * 1_200)
      const { root: shardRoot, home: shardHome } = makeCanonicalTempRoot(`sage-d98-s${shardId}-`)
      createdRoots.push(shardRoot, shardHome)

      const shardPaths = resolveSagePaths({ home: shardHome, root: shardRoot })
      await ensureSageDirectories(shardPaths)
      await materializeProfile({ seedDir: join(SHELL_ROOT, 'seed'), shellRoot: SHELL_ROOT, paths: shardPaths })

      const port = shardPorts[idx]
      const logPath = join(logDir, `shard-${shardId}.log`)
      const createInst = () => spawnSageElectron({ sageRoot: shardRoot, homeDir: shardHome, port, logPath })

      let inst = null
      let tracker = null
      try {
        inst = await createInst()
        tracker = await attachPageErrorTracker(inst.cdp)
        await waitForComposer(inst.cdp, 60_000)
        await configureDevilModelRoute(inst.cdp, sim.baseUrl)
        if (shardId === 4) {
          tracker.detach()
          tracker = null
          const out = await runShard4({ shardRoot, shardHome, logDir, createInst, initialInst: inst })
          inst = out.finalInst
          return { shard: shardId, port, logPath, checks: out.checks, pageErrors: [] }
        }
        const out = shardId === 1
          ? await runShard1({ inst, sim, screenshotDir: args.screenshotDir })
          : shardId === 2
            ? await runShard2({ inst, sim })
            : await runShard3({ inst, sim })
        return { shard: shardId, port, logPath, checks: out.checks, pageErrors: tracker.errors }
      } catch (error) {
        return {
          shard: shardId,
          port,
          logPath,
          checks: makeBootFailureChecks(shardId, error),
          pageErrors: tracker?.errors ?? [],
        }
      } finally {
        tracker?.detach()
        inst?.cdp?.close()
        if (inst) await stopProcessGroup(inst.pgid, port, shardRoot)
      }
    }))

    const allChecks = shardResults.flatMap((s) => s.checks)
    const missingScenarios = args.shards
      .flatMap((id) => SHARD_EXPECTED_SCENARIOS[id] ?? [])
      .filter((key) => (sim.stats.byScenario[key] ?? 0) === 0)
    const pageErrorCount = shardResults.reduce((acc, s) => acc + (s.pageErrors?.length ?? 0), 0)
    const passed = allChecks.filter((c) => c.status === 'PASS').length
    const failed = allChecks.filter((c) => c.status !== 'PASS').length
    const globalInvariantFailures = []
    if (args.shards.some((id) => id !== 4) && sim.stats.completionsRequests === 0) {
      globalInvariantFailures.push('simStats.completionsRequests === 0 (no real LLM traffic reached devil-llm-sim)')
    }
    if (missingScenarios.length > 0) {
      globalInvariantFailures.push(`Missing devil-llm-sim scenario hits: ${missingScenarios.join(', ')}`)
    }
    if (pageErrorCount > 0) {
      globalInvariantFailures.push(`Unhandled renderer exceptions detected: ${pageErrorCount}`)
    }

    const report = {
      schemaVersion: 'sage.chaos-c01-c09.v1',
      startedAt,
      finishedAt: new Date().toISOString(),
      devilBaseUrl: sim.baseUrl,
      requestedShards: args.shards,
      summary: { total: allChecks.length, passed, failed },
      globalInvariantFailures,
      checks: allChecks,
      shards: shardResults,
      simStats: sim.stats,
    }
    mkdirSync(dirname(args.reportPath), { recursive: true })
    writeFileSync(args.reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    process.stdout.write(`${JSON.stringify({ reportPath: args.reportPath, summary: report.summary, globalInvariantFailures }, null, 2)}\n`)
    if (failed > 0 || globalInvariantFailures.length > 0) process.exitCode = 1
  } finally {
    await sim.close()
    if (!args.keepRoots) {
      for (const dir of createdRoots) {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  }
}

await main()
