/**
 * T-W6-02 real-machine probe: the isolated `#excel-diff` window end to end.
 *
 * This boots the REAL Electron main process (`lib/main/index.js`), seeds one matter → workspace
 * link in a fresh SAGE_ROOT, prepares a real OOXML pair, opens the review through the real
 * `/.sage/excel-diff` route, drives the isolated window's real confirm button, and writes a PNG of
 * the filled panel. It never injects a fake bridge, never serves a fixture document and never
 * replaces the engine: every reading is the product's own.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, protocol, session } from 'electron'
import { strToU8, zipSync } from 'fflate'
import { serveDesktopDocument } from '../../lib/main/shell/desktop-document.js'
import { createExcelDiffWiring } from '../../lib/main/files/excel-diff-wiring.js'
import { installSageCallerGate } from '../../lib/main/shell/caller-gate.js'
import { isSageServicePath } from '../../lib/appservice/route-skeleton.js'
import { SAGE_APP_ORIGIN } from '../../lib/product/contracts.js'
import { SAGE_WINDOW_WEB_PREFERENCES } from '../../lib/main/shell/window.js'
import { exitProbe, guardProbeStdio } from './probe-exit.mjs'

const root = process.env.SAGE_EXCEL_DIFF_PROBE_ROOT
const workspace = process.env.SAGE_EXCEL_DIFF_PROBE_WORKSPACE
const evidencePng = process.env.SAGE_EXCEL_DIFF_PROBE_EVIDENCE_PNG
if (root === undefined || root === '' || workspace === undefined || workspace === '' || evidencePng === undefined) {
  throw new Error('SAGE_EXCEL_DIFF_PROBE_ROOT / _WORKSPACE / _EVIDENCE_PNG are required')
}
process.env.SAGE_ROOT = root

const MATTER_REF = 'matter:excel-probe'

function workbook(sheetXml, shared) {
  const files = {
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="报价表" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><sst count="${String(shared.length)}" uniqueCount="${String(shared.length)}">${shared.map((text) => `<si><t>${text}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${sheetXml}</sheetData></worksheet>`),
  }
  return Buffer.from(zipSync(files, { mtime: new Date('2026-01-01T00:00:00Z') }))
}

const ORIGINAL_SHEET = [
  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>0.25</v></c></row>',
  '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>9</v></c></row>',
  '<row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4"><v>100</v></c><c r="C4"><f>A4*2</f><v>200</v></c></row>',
].join('')
const DRAFT_SHEET = [
  '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>0.18</v></c></row>',
  '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>9.5</v></c></row>',
  '<row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4"><v>120</v></c><c r="C4"><f>A4*3</f><v>300</v></c><c r="D4"><v>1</v></c></row>',
].join('')
const SHARED = ['毛利率', '保本 ROAS', '毛利率（备用）', '销售额']

function seed() {
  mkdirSync(join(root, 'matter-links'), { recursive: true, mode: 0o700 })
  const now = new Date().toISOString()
  const trail = [
    { linkId: 'probe-link', at: now, action: 'linked', matterRef: MATTER_REF, workspaceRef: 'ws-probe', actorRef: 'probe' },
    { linkId: 'probe-default', at: now, action: 'default-set', matterRef: MATTER_REF, workspaceRef: 'ws-probe', actorRef: 'probe' },
  ]
  writeFileSync(join(root, 'matter-links', 'trail.jsonl'), `${trail.map((record) => JSON.stringify(record)).join('\n')}\n`, { mode: 0o600 })
  writeFileSync(join(root, 'matter-links', 'workspace-paths.json'), JSON.stringify({ 'ws-probe': workspace }), { mode: 0o600 })
  writeFileSync(join(workspace, 'quote.xlsx'), workbook(ORIGINAL_SHEET, SHARED), { mode: 0o600 })
  writeFileSync(join(workspace, 'quote.draft.xlsx'), workbook(DRAFT_SHEET, SHARED), { mode: 0o600 })
}

seed()

// The probe assembles the real review stack (engine + isolated window + CB1 caller gate) without
// the full app-service identity gate. The review is device-local; the identity refresh is not part
// of its authority, so skipping it here does not relax CB1, path-jail, or the engine.
protocol.registerSchemesAsPrivileged([{
  scheme: 'dsh-app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false, stream: true, codeCache: true },
}])
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

guardProbeStdio()

const RESULT_PREFIX = 'SAGE_EXCEL_DIFF_RESULT '
// Strict P-97 monotonic budget hierarchy across every sequential step in `run()`:
// TEST_TIMEOUT_MS (390s) > MATERIALIZE_TIMEOUT_MS (180s) + KILLER_TIMEOUT_MS (185s),
// KILLER_TIMEOUT_MS (185s) > BASE_WATCHDOG_MS (160s) + FORCE_EXIT_MS (10s),
// BASE_WATCHDOG_MS (160s) > MAIN_LOAD_MS (30s) + ROUTE_TIMEOUT_MS (10s) + WAIT_ISOLATED_MS (30s)
//   + ISOLATED_DOC_LOAD_MS (10s) + WAIT_READY_MS (30s) + WAIT_WRITTEN_MS (15s)
//   + CAPTURE_AND_EVAL_OVERHEAD_MS (15s) = 140s.
const MAIN_WINDOW_WIDTH = 1_280
const MAIN_WINDOW_HEIGHT = 860
const MAIN_LOAD_MS = 30_000
const ROUTE_TIMEOUT_MS = 10_000
const WAIT_ISOLATED_MS = 30_000
const ISOLATED_CANDIDATE_LOAD_MS = 3_000
const ISOLATED_DOC_LOAD_MS = 10_000
const WAIT_READY_MS = 30_000
const PANEL_QUERY_TIMEOUT_MS = 2_000
const WAIT_WRITTEN_MS = 15_000
const CAPTURE_AND_EVAL_OVERHEAD_MS = 15_000
const FORCE_EXIT_MS = 10_000
const BASE_WATCHDOG_MS = 160_000
const WATCHDOG_MS = BASE_WATCHDOG_MS
const evidence = {
  booted: false,
  captureAndEvalOverheadMs: CAPTURE_AND_EVAL_OVERHEAD_MS,
  open: null,
  windowUrl: null,
  panel: null,
  written: null,
  screenshot: evidencePng,
  fatal: null,
}
let finished = false
const watchdog = setTimeout(() => finish(new Error(`excel-diff probe exceeded ${String(Math.round(WATCHDOG_MS / 1000))} seconds`)), WATCHDOG_MS)

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const stage = (name) => { process.stderr.write(`probe stage: ${name}\n`) }
const evaluate = (target, source) => target.webContents.executeJavaScript(source)

async function withTimeout(promise, ms, label) {
  let timer
  return Promise.race([
    promise,
    new Promise((_resolve, reject) => {
      timer = setTimeout(() => { reject(new Error(`${label} exceeded ${String(ms)} ms`)) }, ms)
    }),
  ]).finally(() => { clearTimeout(timer) })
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

async function waitForLoaded(target, timeoutMs) {
  if (!target.webContents.isLoading()) return
  await new Promise((resolve, reject) => {
    let timer
    const onLoaded = () => {
      clearTimeout(timer)
      resolve()
    }
    timer = setTimeout(() => {
      if (!target.isDestroyed()) target.webContents.removeListener('did-finish-load', onLoaded)
      reject(new Error(`isolated load exceeded ${String(timeoutMs)} ms`))
    }, timeoutMs)
    target.webContents.once('did-finish-load', onLoaded)
  })
}

async function route(target, path, init) {
  const answer = await withTimeout(evaluate(target, `fetch(${JSON.stringify(path)}, ${JSON.stringify(init ?? {})}).then(async (response) => ({ status: response.status, body: await response.json().catch(() => null) }))`), ROUTE_TIMEOUT_MS, `route ${path}`)
  return answer
}

async function waitForIsolated(mainWindow, deadlineMs) {
  const deadline = Date.now() + deadlineMs
  while (Date.now() < deadline) {
    const windows = BrowserWindow.getAllWindows().filter((candidate) => candidate !== mainWindow && !candidate.isDestroyed())
    for (const candidate of windows) {
      const candidateWaitMs = Math.min(ISOLATED_CANDIDATE_LOAD_MS, Math.max(1, deadline - Date.now()))
      await waitForLoaded(candidate, candidateWaitMs).catch(() => undefined)
      if (!candidate.isDestroyed() && candidate.webContents.getURL().includes('#excel-diff=')) return candidate
    }
    if (Date.now() >= deadline) break
    await delay(Math.min(100, Math.max(1, deadline - Date.now())))
  }
  return undefined
}

async function panelState(target) {
  try {
    return await withTimeout(evaluate(target, `(() => ({
      url: location.href,
      title: document.title,
      hasBody: document.querySelector('.excel-diff-body') !== null,
      changeKinds: Array.from(document.querySelectorAll('.excel-diff-kind')).map((node) => node.getAttribute('data-kind')),
      changeRows: document.querySelectorAll('.excel-diff-table tbody tr').length,
      redlines: Array.from(document.querySelectorAll('.excel-diff-redline')).map((node) => ({
        state: node.getAttribute('data-state'),
        text: node.textContent ?? '',
      })),
      confirmDisabled: document.querySelector('.excel-diff-confirm')?.disabled ?? null,
      confirmText: document.querySelector('.excel-diff-confirm')?.textContent ?? null,
      footer: document.querySelector('.excel-diff-footer')?.textContent ?? '',
    }))()`), PANEL_QUERY_TIMEOUT_MS, 'panelState')
  } catch {
    // A renderer that cannot answer within 2 s is not ready; the waiting loop decides.
    return { url: '', title: '', hasBody: false, changeKinds: [], changeRows: 0, redlines: [], confirmDisabled: true, confirmText: null, footer: '' }
  }
}

async function waitForReady(target, deadlineMs) {
  const start = Date.now()
  while (Date.now() - start < deadlineMs) {
    const state = await panelState(target)
    if (state.hasBody && state.confirmDisabled === false) return state
    await delay(100)
  }
  return null
}

async function waitForWritten(target, deadlineMs) {
  const start = Date.now()
  while (Date.now() - start < deadlineMs) {
    const state = await panelState(target)
    if (state.confirmText === '已写回本地文件') return state
    await delay(100)
  }
  return null
}

async function run() {
  stage('whenReady')
  await app.whenReady()
  stage('ready')
  let mainWindow = null
  const wiring = createExcelDiffWiring({
    dataRoot: root,
    parentWindow: () => mainWindow,
    trustedWorkspaceRoot: () => workspace,
    artifactOf: () => undefined,
  })
  const gate = installSageCallerGate(session.defaultSession, () => mainWindow, {
    getAdditionalWindows: () => wiring.windows(),
  })
  protocol.handle('dsh-app', async (request) => {
    const url = new URL(request.url)
    if (isSageServicePath(url.pathname)) {
      // The real CB1 gate is the only admission here: no renderer-injected header survives and a
      // request without the frame proof is refused before the wiring sees it.
      if (gate.resolveVerifiedOrigin(request) === null) return new Response(null, { status: 403 })
      if (url.pathname === '/.sage/excel-diff') {
        const body = await request.json().catch(() => null)
        return Response.json(body === null ? { state: 'refused', code: 'invalid-excel-diff-request' } : wiring.providers.excelDiffLocal(body))
      }
      if (url.pathname === '/.sage/excel-diff/confirm') {
        const body = await request.json().catch(() => null)
        return Response.json(body === null ? { state: 'refused', code: 'invalid-excel-diff-request' } : wiring.providers.excelDiffConfirm(body))
      }
      return new Response(null, { status: 404 })
    }
    return serveDesktopDocument(request) ?? new Response(null, { status: 404 })
  })
  evidence.booted = true
  mainWindow = new BrowserWindow({
    width: MAIN_WINDOW_WIDTH, height: MAIN_WINDOW_HEIGHT, show: true,
    webPreferences: { ...SAGE_WINDOW_WEB_PREFERENCES },
  })
  await withTimeout(mainWindow.loadURL(`${SAGE_APP_ORIGIN}/index.html`), MAIN_LOAD_MS, 'main loadURL')
  stage('mainLoaded')

  const open = await route(mainWindow, '/.sage/excel-diff', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'open', matterRef: MATTER_REF, path: 'quote.xlsx' }),
  })
  evidence.open = open
  stage(`open:${open.status}`)
  stage(`windowsAfterOpen:${BrowserWindow.getAllWindows().length}`)
  if (open.status !== 200 || open.body?.state !== 'opened') {
    throw new Error(`open refused: ${JSON.stringify(open)}`)
  }

  stage('waitIsolated')
  const isolated = await waitForIsolated(mainWindow, WAIT_ISOLATED_MS)
  if (isolated === undefined) throw new Error('isolated excel-diff window never appeared')
  stage('isolatedFound')
  await waitForLoaded(isolated, ISOLATED_DOC_LOAD_MS).catch(() => undefined)
  stage('isolatedLoaded')
  evidence.windowUrl = isolated.webContents.getURL()
  stage('isolatedUrl')

  const ready = await waitForReady(isolated, WAIT_READY_MS)
  if (ready === null) throw new Error(`excel-diff panel never became ready: ${JSON.stringify(await panelState(isolated))}`)
  evidence.panel = ready
  stage('panelReady')
  await delay(350)
  const image = await isolated.webContents.capturePage()
  writeFileSync(evidencePng, image.toPNG())

  stage('confirmClick')
  await evaluate(isolated, `document.querySelector('.excel-diff-confirm').click(); true`)
  const written = await waitForWritten(isolated, WAIT_WRITTEN_MS)
  if (written === null) throw new Error(`writeback never confirmed: ${JSON.stringify(await panelState(isolated))}`)
  evidence.written = written
  stage('written')
}

function finish(error) {
  if (finished) return
  finished = true
  clearTimeout(watchdog)
  evidence.fatal = error === undefined ? null : String(error?.stack ?? error)
  for (const window of BrowserWindow.getAllWindows()) {
    try { window.destroy() } catch { /* already gone */ }
  }
  const line = `${RESULT_PREFIX}${JSON.stringify(evidence)}\n`
  setTimeout(() => {
    setTimeout(() => { process.exit(evidence.fatal === null ? 0 : 1) }, FORCE_EXIT_MS).unref?.()
    exitProbe({
      writeStdout: () => { process.stdout.write(line) },
      destroy: () => {},
      exit: (code) => { app.exit(code) },
      code: evidence.fatal === null ? 0 : 1,
    })
  }, 50)
}

run().then(() => finish(), (error) => finish(error))
