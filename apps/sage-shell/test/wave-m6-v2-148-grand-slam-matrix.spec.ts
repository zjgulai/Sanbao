import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  containsTerm,
  D04_05_FORBIDDEN_RULES,
  FORBIDDEN_TERMS,
  matchD0405Rules,
} from '../../../scripts/gates/gate-ui-terminology.mjs'
import { resolveSageBrowserExecutable, waitForBrowserPageTargetWsUrl } from '../../../scripts/lib/browser-executable.mjs'
import { resolveEffectiveDensity } from '../src/appservice/contracts.js'
import { STITCH_V2_APP_SCREENS } from '../src/web-harness/stitch-v2-screens.js'
import {
  HARNESS_PAGES,
  HARNESS_SCALE_OPTIONS,
  HARNESS_SCENARIO_IDS,
  HARNESS_THEMES,
  readHarnessUrlState,
  type HarnessThemeStyle,
} from '../src/web-harness/url-state.js'

const SHELL_ROOT = fileURLToPath(new URL('..', import.meta.url))
const REPO_ROOT = join(SHELL_ROOT, '..', '..')

const COLOR_MODES = ['light', 'dark'] as const
const MATRIX_VIEWPORTS = [
  { label: '1440x900', width: 1440, height: 900, expectedSidebarMin: 255, expectedSidebarMax: 257 },
  { label: '1024x900', width: 1024, height: 900, expectedSidebarMin: 255, expectedSidebarMax: 257 },
  { label: '800x900', width: 800, height: 900, expectedSidebarMin: 51, expectedSidebarMax: 53 },
] as const

const INTERNAL_IDENTIFIER_RULES: ReadonlyArray<{ readonly id: string; readonly pattern: RegExp }> = [
  { id: 'root-owner.json', pattern: /root-owner\.json/u },
  { id: 'safeStorage', pattern: /\bsafeStorage\b/u },
  { id: 'explainRefusal', pattern: /\bexplainRefusal\b/u },
  { id: 'FTS5', pattern: /\bFTS5\b/u },
  { id: 'RRF', pattern: /\bRRF\b/u },
  { id: 'BM25', pattern: /\bBM25\b/u },
  { id: 'Repo Wiki', pattern: /Repo Wiki/u },
  { id: 'techDetail', pattern: /\btechDetail\b/u },
  { id: 'spend.state', pattern: /spend\.state/u },
  { id: 'occurrenceRefs', pattern: /\boccurrenceRefs\b/u },
  { id: 'newPackageRevisionId', pattern: /\bnewPackageRevisionId\b/u },
  { id: 'user-home-abs-path', pattern: new RegExp('\\/Users\\/', 'u') },
]

const GHOST_NAMES = ['林溪', '言觅', '周宁', '望舒', '青崖', '知微', '明澜', '苏合'] as const

const CHINESE_CHAR_RE = /[\u4e00-\u9fff]/u

const NO_SIDEBAR_CODES = new Set(['01', '01b', '02', '83', '83b'])
const DETAIL_DRAWER_CODES = new Set([
  'A01c', 'A02', 'A02b', 'A02c', 'A03', 'A04', '48b',
  'A16', 'A16b', 'A20c', 'A21', 'A21b', 'A18', '45',
  '98-E1', '98-E2', '98-E3', '98-E4',
])
const SIDE_CHAT_DRAWER_CODES = new Set(['A10a'])
const DRAWER_CODES = new Set([...DETAIL_DRAWER_CODES, ...SIDE_CHAT_DRAWER_CODES])
const MODAL_SPEC_WIDTHS: Readonly<Partial<Record<string, number>>> = {
  // ADR-0727 D3 standardizes 65 (.topup-confirm-modal) and DS1-A3 (.is-first-select) to 480px Atelier 3.0 modals.
  '65': 480,
  A09: 460,
  '82': 460,
  'DS1-A4': 480,
  'DS2-A10d': 480,
  '01b': 520,
  'DS1-A3': 480,
  // ADR-0726 D4 sizes 56 (.deliverable-auto-modal) to 520px S4 modal.
  '56': 520,
  '39b': 640,
  '26': 580,
  // Wave D8.5 adds 70b (520px S4 add-model modal) and 69b (440px z-80 workspace lockscreen modal).
  '70b': 520,
  '69b': 440,
}
const MODAL_CODES = new Set([...Object.keys(MODAL_SPEC_WIDTHS), '04'])
const THEME_RADIUS_CODES = new Set(['03', '03c', 'T01', 'T02', 'T03', 'T04', 'T06', 'T07', 'T08', 'T09'])
const THEME_RADIUS_PX: Readonly<Record<HarnessThemeStyle, string>> = {
  'fashion-editorial': '12px',
  sage: '14px',
  'sharp-electric': '16px',
  'comfortable-legible': '12px',
  'minimal-focus': '7px',
}
const SETTINGS_1440_CODES = new Set([
  '14', '68', '68b', '69', '70', '71', '72', '73', '74', '75', '76', '77', '78', '79', '80', '81',
  '99', 'A13', 'A13b', 'DS1-A2', 'DS1-A5b', 'DS1-A5c', 'DS1-B3a', 'DS1-B5',
])

const DRAWER_SELECTOR = '.wf-detail-drawer, .plugin-drawer, .connector-drawer, .inbox-channels-drawer, .sage-side-chat-drawer'
const DETAIL_DRAWER_SELECTOR = '.wf-detail-drawer, .plugin-drawer, .connector-drawer, .inbox-channels-drawer'
const MODAL_SELECTOR = '.sg-dialog, .search-dialog, .knowledge-dialog, .automation-dialog, .ds1-modal-card, .task-templates-modal, .topup-confirm-modal'

const AUTO_SYNC_SAMPLES = [
  {
    code: 'T02',
    screenId: 'node_16753618787873932216',
    scenario: 'm61-t02-theme-sharp-electric',
    page: '新任务',
    theme: 'sharp-electric',
    colorMode: 'light',
    scale: 'standard',
    viewport: '1440x900',
  },
  {
    code: '98-S5',
    screenId: 'node_14698885985268984499',
    scenario: 'm61-98-s5-dark-intake-1024',
    page: '新任务',
    theme: 'fashion-editorial',
    colorMode: 'dark',
    scale: 'standard',
    viewport: '1024x900',
  },
  {
    code: 'T05',
    screenId: 'node_7236367263549140873',
    scenario: 'm61-t05-scale-xlarge',
    page: '新任务',
    theme: 'fashion-editorial',
    colorMode: 'light',
    scale: 'x-large',
    viewport: '1440x900',
  },
  {
    code: 'A16',
    screenId: 'node_7596196978219764986',
    scenario: 'm61-a16-ext-plugin-drawer',
    page: '扩展',
    theme: 'fashion-editorial',
    colorMode: 'light',
    scale: 'standard',
    viewport: '1440x900',
  },
] as const

function parseRgbAverage(raw: string): number | null {
  const match = /rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)/u.exec(raw)
  if (match === null) return null
  const alpha = match[4] === undefined ? 1 : Number(match[4])
  if (!Number.isFinite(alpha) || alpha === 0) return null
  const r = Number(match[1])
  const g = Number(match[2])
  const b = Number(match[3])
  return (r + g + b) / 3
}

function resolveBaselinePngDir(): string {
  const localDir = join(REPO_ROOT, 'tmp/stitch-baseline-27')
  if (existsSync(localDir)) return localDir
  const commonDirRaw = execFileSync('git', ['rev-parse', '--git-common-dir'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim()
  const primaryRoot = dirname(resolve(REPO_ROOT, commonDirRaw))
  return join(primaryRoot, 'tmp/stitch-baseline-27')
}

interface CdpSession {
  readonly send: (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>
  readonly evalJson: <T>(expression: string) => Promise<T>
  readonly waitFor: (predicateJs: string, timeoutMs?: number) => Promise<void>
  readonly close: () => Promise<void>
  readonly consoleErrors: string[]
  readonly pageErrors: string[]
  readonly externalRequests: string[]
}

async function openChrome(allowedPort: number): Promise<CdpSession> {
  const chromePath = resolveSageBrowserExecutable()
  if (chromePath === null) {
    throw new Error('Headless browser binary not found (set SAGE_BROWSER_BIN or install Ego Lite / Playwright Chromium)')
  }
  const udd = mkdtempSync(join(tmpdir(), 'sage-m6-chrome-'))
  const child = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--remote-debugging-port=0',
      `--user-data-dir=${udd}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )

  const port = await new Promise<number>((resPort, rejPort) => {
    let stderr = ''
    const timer = setTimeout(() => rejPort(new Error(`Chrome timeout: ${stderr.slice(-400)}`)), process.env.CI ? 30_000 : 15_000)
    const onData = (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
      const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(stderr)
      if (match !== null) {
        clearTimeout(timer)
        child.stderr.off('data', onData)
        resPort(Number(match[1]))
      }
    }
    child.stderr.on('data', onData)
    child.once('exit', (code) => {
      clearTimeout(timer)
      rejPort(new Error(`Chrome exited early (${String(code)}): ${stderr.slice(-400)}`))
    })
  })

  let pageWsUrl: string
  try {
    pageWsUrl = await waitForBrowserPageTargetWsUrl(port)
  } catch (err) {
    child.kill('SIGKILL')
    rmSync(udd, { recursive: true, force: true })
    throw err
  }

  const ws = new WebSocket(pageWsUrl)
  await new Promise<void>((res, rej) => {
    ws.addEventListener('open', () => res(), { once: true })
    ws.addEventListener('error', (err) => rej(new Error(String(err))), { once: true })
  })

  let nextId = 1
  const pending = new Map<number, { res: (v: Record<string, unknown>) => void; rej: (e: Error) => void }>()
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const externalRequests: string[] = []

  const send = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<Record<string, unknown>>((res, rej) => {
      const seq = nextId++
      pending.set(seq, { res, rej })
      ws.send(JSON.stringify({ id: seq, method, params }))
    })

  const isAllowedUrl = (rawUrl: string): boolean => {
    if (
      rawUrl === 'about:blank'
      || rawUrl.startsWith('data:')
      || rawUrl.startsWith('blob:')
      || rawUrl.startsWith('about:')
    ) {
      return true
    }
    try {
      const parsed = new URL(rawUrl)
      return (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
        && Number(parsed.port) === allowedPort
    } catch {
      return false
    }
  }

  const isExternalUrl = (rawUrl: string): boolean => {
    if (
      rawUrl === ''
      || rawUrl.startsWith('data:')
      || rawUrl.startsWith('blob:')
      || rawUrl.startsWith('about:')
    ) {
      return false
    }
    try {
      const parsed = new URL(rawUrl)
      return parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost'
    } catch {
      return true
    }
  }

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data)) as {
      id?: number
      method?: string
      params?: Record<string, unknown>
      result?: Record<string, unknown>
      error?: { message?: string }
    }
    if (typeof msg.id === 'number') {
      const slot = pending.get(msg.id)
      pending.delete(msg.id)
      if (slot !== undefined) {
        if (msg.error !== undefined) slot.rej(new Error(msg.error.message ?? 'CDP error'))
        else slot.res(msg.result ?? {})
      }
      return
    }
    const params = msg.params ?? {}
    if (msg.method === 'Runtime.exceptionThrown') {
      const details = (params.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined) ?? {}
      pageErrors.push(details.exception?.description ?? details.text ?? 'Unknown exception')
    } else if (msg.method === 'Runtime.consoleAPICalled' && params.type === 'error') {
      const args = Array.isArray(params.args) ? params.args : []
      consoleErrors.push(
        args
          .map((arg) => {
            const item = arg as { value?: unknown; description?: unknown }
            return String(item.value ?? item.description ?? '')
          })
          .join(' '),
      )
    } else if (msg.method === 'Network.requestWillBeSent') {
      const req = (params.request as { url?: string } | undefined) ?? {}
      const reqUrl = String(req.url ?? '')
      if (isExternalUrl(reqUrl)) externalRequests.push(reqUrl)
    } else if (msg.method === 'Fetch.requestPaused') {
      const requestId = String(params.requestId ?? '')
      const req = (params.request as { url?: string } | undefined) ?? {}
      const reqUrl = String(req.url ?? '')
      const allow = isAllowedUrl(reqUrl)
      void send(
        allow ? 'Fetch.continueRequest' : 'Fetch.failRequest',
        allow ? { requestId } : { requestId, errorReason: 'BlockedByClient' },
      ).catch(() => {})
    }
  })

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] })

  const evalJson = async <T,>(expression: string): Promise<T> => {
    const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (out.exceptionDetails !== undefined) {
      throw new Error(`Page evaluation error: ${JSON.stringify(out.exceptionDetails)}`)
    }
    return (out.result as { value: T }).value
  }

  const waitFor = async (predicateJs: string, timeoutMs = process.env.CI ? 20_000 : 10_000): Promise<void> => {
    const start = Date.now()
    let lastTransient: unknown = null
    while (Date.now() - start < timeoutMs) {
      try {
        if (await evalJson<boolean>(`Boolean(${predicateJs})`)) return
        lastTransient = null
      } catch (err) {
        if (!/Cannot read properties of (null|undefined)|Execution context was destroyed|Cannot find context|Inspected target navigated|frame was detached/iu.test(String(err))) throw err
        lastTransient = err
      }
      await new Promise((r) => setTimeout(r, 40))
    }
    const text = await evalJson<string>('document.body?.innerText?.slice(0, 600) ?? ""').catch(() => '')
    throw new Error(`waitFor timeout: ${predicateJs}${lastTransient ? `\nLAST: ${String(lastTransient)}` : ''}\nTEXT: ${text}`)
  }

  return {
    send,
    evalJson,
    waitFor,
    consoleErrors,
    pageErrors,
    externalRequests,
    async close() {
      try {
        ws.close()
      } catch {
        /* ignore */
      }
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL')
        await new Promise((r) => {
          child.once('exit', r)
          setTimeout(r, 1500)
        })
      }
      // Chrome helper processes may linger briefly after exit; retries absorb the rm race.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          rmSync(udd, { recursive: true, force: true })
          return
        } catch {
          await new Promise((r) => setTimeout(r, 500))
        }
      }
      rmSync(udd, { recursive: true, force: true })
    },
  }
}

function collectSellerViolations(visibleText: string): string[] {
  const hits: string[] = []
  for (const d04 of matchD0405Rules(visibleText)) {
    hits.push(`D04-05:${d04.id}=${d04.matched}`)
  }
  for (const term of FORBIDDEN_TERMS) {
    if (containsTerm(visibleText, term)) {
      hits.push(`A3:${term}`)
    }
  }
  for (const rule of INTERNAL_IDENTIFIER_RULES) {
    const match = rule.pattern.exec(visibleText)
    if (match !== null) {
      hits.push(`IDENT:${rule.id}=${match[0]}`)
    }
  }
  for (const ghost of GHOST_NAMES) {
    if (visibleText.includes(ghost)) {
      hits.push(`GHOST:${ghost}`)
    }
  }
  return hits
}

interface HarnessServerHandle {
  readonly server: { close: (cb: () => void) => void; closeAllConnections?: () => void }
  readonly port: number
  readonly url: string
}

describe('Wave M6 (ADR-0697): 148/148 Stitch V2 grand slam coverage, 120-combo matrix & full preset sweep', () => {
  let outDir = ''
  let baselinePngDir = ''
  let srv: HarnessServerHandle | null = null
  let baseUrl = ''
  let chrome: CdpSession | null = null

  const summary = {
    coverage: '0/0',
    pngRoutes: '0/0',
    matrix: '0/0',
    disabledSeen: 0,
    presets: '0/0',
  }

  const landmarkSummary = {
    total: '0/148',
    noSidebar: '0/0',
    drawers: '0/0',
    modals: '0/0',
    dark: '0/0',
    themeRadius: '0/0',
    settings: '0/0',
  }

  beforeAll(async () => {
    outDir = mkdtempSync(join(tmpdir(), 'sage-m6-wh-'))
    baselinePngDir = resolveBaselinePngDir()
    const { startWebHarnessServer } = (await import('../scripts/dev-web-harness.mjs')) as {
      startWebHarnessServer: (opts: {
        outDir: string
        port: number
        baselinePngDir: string
      }) => Promise<HarnessServerHandle>
    }
    srv = await startWebHarnessServer({
      outDir,
      port: 0,
      baselinePngDir,
    })
    baseUrl = srv.url.replace(/\/$/u, '')
    chrome = await openChrome(srv.port)
  }, 60_000)

  afterAll(async () => {
    console.log(
      `M6_GRAND_SLAM_SUMMARY coverage=${summary.coverage} pngRoutes=${summary.pngRoutes} matrix=${summary.matrix} disabledChecked=${String(summary.disabledSeen)} presets=${summary.presets}`,
    )
    console.log(
      `M61_LANDMARK_SUMMARY total=${landmarkSummary.total} noSidebar=${landmarkSummary.noSidebar} drawers=${landmarkSummary.drawers} modals=${landmarkSummary.modals} dark=${landmarkSummary.dark} themeRadius=${landmarkSummary.themeRadius} settings=${landmarkSummary.settings}`,
    )
    await chrome?.close()
    if (srv !== null) {
      srv.server.closeAllConnections?.()
      await new Promise<void>((resolveClose) => srv!.server.close(() => resolveClose()))
    }
    if (outDir !== '') {
      rmSync(outDir, { recursive: true, force: true })
    }
  })

  it('verifies 148/148 Stitch V2 coverage map integrity and HTTP 200 on all 148 baseline PNG routes', async () => {
    const coverageMap = JSON.parse(
      readFileSync(join(REPO_ROOT, 'docs/specs/stitch-27-app125-coverage-map.json'), 'utf8'),
    ) as {
      totalAppScreens: number
      coveredCount: number
      screens: Array<{
        screenId: string
        title: string
        appPage: string
        surfaceAnchor: string
        harnessScenario: string
        theme?: string
        colorMode?: string
        scale?: string
        viewport?: string
        landmarkKind?: string
        status: string
      }>
    }
    const baselineIndex = JSON.parse(
      readFileSync(join(REPO_ROOT, 'docs/specs/stitch-27-baseline-index.json'), 'utf8'),
    ) as {
      screens: Array<{ screenId: string; title: string }>
    }
    const v2Source = readFileSync(join(SHELL_ROOT, 'src/web-harness/stitch-v2-screen-states.ts'), 'utf8')
    const v2SourceIds = new Set([...v2Source.matchAll(/screenId:\s*"([^"]+)"/gu)].map((m) => m[1]))
    const v2ById = new Map(STITCH_V2_APP_SCREENS.map((s) => [s.screenId, s]))
    const v2ExportIds = new Set(v2ById.keys())
    const indexIds = new Set(baselineIndex.screens.map((s) => s.screenId))
    const validScenarios = new Set<string>(HARNESS_SCENARIO_IDS)
    const validPages = new Set<string>(HARNESS_PAGES)

    expect(HARNESS_SCENARIO_IDS.length).toBeGreaterThanOrEqual(82)
    expect(D04_05_FORBIDDEN_RULES).toHaveLength(24)
    expect(coverageMap.totalAppScreens).toBe(162)
    expect(coverageMap.coveredCount).toBe(162)
    expect(coverageMap.screens).toHaveLength(162)
    expect(STITCH_V2_APP_SCREENS).toHaveLength(162)

    const danglingScenarios: string[] = []
    const invalidPages: string[] = []
    const uncovered: string[] = []
    const missingIdx: string[] = []
    const missingV2: string[] = []
    const missingPng: string[] = []
    const stateMismatches: string[] = []
    const uniqueStateKeys = new Set<string>()
    const seenIds = new Set<string>()

    for (const item of coverageMap.screens) {
      expect(seenIds.has(item.screenId), `duplicate screenId ${item.screenId}`).toBe(false)
      seenIds.add(item.screenId)
      if (item.status !== 'covered') uncovered.push(`${item.screenId}:${item.status}`)
      if (!validScenarios.has(item.harnessScenario)) danglingScenarios.push(`${item.screenId}->${item.harnessScenario}`)
      if (!validPages.has(item.appPage)) invalidPages.push(`${item.screenId}->${item.appPage}`)
      if (!indexIds.has(item.screenId)) missingIdx.push(item.screenId)
      const meta = v2ById.get(item.screenId)
      if (!v2SourceIds.has(item.screenId) || !v2ExportIds.has(item.screenId) || meta === undefined) {
        missingV2.push(item.screenId)
      } else {
        if (meta.appPage !== item.appPage || meta.harnessScenario !== item.harnessScenario) {
          stateMismatches.push(`${item.screenId}:page/scenario`)
        }
        if (item.theme !== undefined && meta.theme !== item.theme) stateMismatches.push(`${item.screenId}:theme`)
        if (item.colorMode !== undefined && meta.colorMode !== item.colorMode) stateMismatches.push(`${item.screenId}:colorMode`)
        if (item.scale !== undefined && meta.scale !== item.scale) stateMismatches.push(`${item.screenId}:scale`)
        if (item.viewport !== undefined && meta.viewport !== item.viewport) stateMismatches.push(`${item.screenId}:viewport`)
        if (item.landmarkKind !== undefined && meta.landmarkKind !== item.landmarkKind) stateMismatches.push(`${item.screenId}:landmarkKind`)
        uniqueStateKeys.add(`${meta.harnessScenario}|${meta.appPage}|${meta.theme}|${meta.colorMode}|${meta.scale}|${meta.viewport}`)
      }
      if (!existsSync(join(baselinePngDir, `${item.screenId}.png`))) missingPng.push(item.screenId)
    }

    expect(uncovered, 'uncovered screens').toEqual([])
    expect(danglingScenarios, 'dangling harnessScenario IDs').toEqual([])
    expect(invalidPages, 'invalid appPage entries').toEqual([])
    expect(missingIdx, 'missing baseline-index entries').toEqual([])
    expect(missingV2, 'missing stitch-v2-screen-states.ts entries').toEqual([])
    expect(stateMismatches, 'coverage-map vs stitch-v2-screen-states drift').toEqual([])
    expect(uniqueStateKeys.size, 'expected 162 unique full screen states').toBe(162)
    expect(missingPng, `missing baseline PNGs in ${baselinePngDir}`).toEqual([])

    const failedRoutes: string[] = []
    const batchSize = 16
    for (let i = 0; i < coverageMap.screens.length; i += batchSize) {
      const batch = coverageMap.screens.slice(i, i + batchSize)
      const results = await Promise.all(
        batch.map(async (item) => {
          const url = `${baseUrl}/__stitch_v2_png/${encodeURIComponent(item.screenId)}.png`
          const res = await fetch(url)
          const contentType = res.headers.get('content-type') ?? ''
          const buf = await res.arrayBuffer()
          if (res.status !== 200 || !contentType.includes('image/png') || buf.byteLength === 0) {
            return `${item.screenId}:status=${String(res.status)},ct=${contentType},bytes=${String(buf.byteLength)}`
          }
          return null
        }),
      )
      for (const err of results) {
        if (err !== null) failedRoutes.push(err)
      }
    }
    expect(failedRoutes, 'failed /__stitch_v2_png routes').toEqual([])

    summary.coverage = `${String(coverageMap.coveredCount)}/${String(coverageMap.totalAppScreens)}`
    summary.pngRoutes = `${String(coverageMap.screens.length - failedRoutes.length)}/${String(coverageMap.screens.length)}`
  }, 60_000)

  it('passes 10 × 4 × 3 = 120/120 Grand Slam visual matrix on representative home surface', async () => {
    expect(chrome).not.toBeNull()
    const cdp = chrome!

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await cdp.send('Page.navigate', {
      url: `${baseUrl}/?hud=hidden&mode=fixture&theme=fashion-editorial&colorMode=light&scale=standard&scenario=68b-appearance-switched`,
    })
    await cdp.waitFor(
      'document.readyState === "complete" && document.querySelector(".product-sidebar") !== null',
    )

    let comboCount = 0
    const failures: string[] = []

    for (const vp of MATRIX_VIEWPORTS) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await cdp.waitFor(
        `(() => {
          const sb = document.querySelector('.product-sidebar');
          if (!sb) return false;
          const w = sb.getBoundingClientRect().width;
          return w >= ${String(vp.expectedSidebarMin)} && w <= ${String(vp.expectedSidebarMax)};
        })()`,
        5_000,
      )

      for (const theme of HARNESS_THEMES) {
        const density = resolveEffectiveDensity('follow', theme.id)
        for (const colorMode of COLOR_MODES) {
          for (const scaleOpt of HARNESS_SCALE_OPTIONS) {
            const metrics = await cdp.evalJson<{
              appliedTheme: string
              appliedMode: string
              appliedScale: string
              scrollWidth: number
              clientWidth: number
              topH: number
              topY: number
              sbW: number
              missingSidebarLabels: string[]
              smallOrClippedButtons: string[]
              dimDisabledButtons: string[]
              disabledButtonCount: number
            }>(`new Promise((resolve) => {
              const root = document.documentElement;
              root.setAttribute('data-sage-style', ${JSON.stringify(theme.id)});
              root.setAttribute('data-sage-theme-requested', ${JSON.stringify(colorMode)});
              root.setAttribute('data-sage-theme-effective', ${JSON.stringify(colorMode)});
              root.setAttribute('data-sage-text-scale', ${JSON.stringify(scaleOpt.id)});
              root.setAttribute('data-sage-density', ${JSON.stringify(density)});
              requestAnimationFrame(() => requestAnimationFrame(() => {
                const isVisible = (el) => {
                  const cs = getComputedStyle(el);
                  if (cs.display === 'none' || cs.visibility === 'hidden') return false;
                  const r = el.getBoundingClientRect();
                  return r.width > 0 && r.height > 0;
                };
                const top = document.querySelector('.shell-topline');
                const topR = top ? top.getBoundingClientRect() : { height: 0, top: 999 };
                const sb = document.querySelector('.product-sidebar');
                const sbR = sb ? sb.getBoundingClientRect() : { width: 0 };
                const missingSidebarLabels = [];
                if (${String(vp.width)} === 800 && sb) {
                  for (const btn of sb.querySelectorAll('button')) {
                    if (!isVisible(btn)) continue;
                    const title = (btn.getAttribute('title') || '').trim();
                    const aria = (btn.getAttribute('aria-label') || '').trim();
                    if (!title || !aria || !${CHINESE_CHAR_RE.toString()}.test(title) || !${CHINESE_CHAR_RE.toString()}.test(aria)) {
                      missingSidebarLabels.push((btn.className || btn.tagName) + '[title=' + title + ',aria=' + aria + ']');
                    }
                  }
                }
                const isInsideHorizontalScroller = (el) => {
                  let node = el.parentElement;
                  while (node && node !== document.body && node !== document.documentElement) {
                    const ovx = getComputedStyle(node).overflowX;
                    if ((ovx === 'auto' || ovx === 'scroll') && node.scrollWidth > node.clientWidth + 1) {
                      return true;
                    }
                    node = node.parentElement;
                  }
                  return false;
                };
                const smallOrClippedButtons = [];
                const clientWidth = root.clientWidth;
                if (${JSON.stringify(scaleOpt.id)} === 'x-large') {
                  for (const btn of document.querySelectorAll('.sage-desktop button:not([hidden])')) {
                    if (!isVisible(btn)) continue;
                    const r = btn.getBoundingClientRect();
                    if (r.right > clientWidth + 2 && !isInsideHorizontalScroller(btn)) {
                      smallOrClippedButtons.push('clip:' + (btn.getAttribute('aria-label') || btn.textContent || btn.className).trim().slice(0, 24) + '@' + Math.round(r.right) + '>' + clientWidth);
                    }
                    if (!btn.matches('.primary-button, .sg-button, .sg-button-secondary, .text-button, .sg-segmented-item, .sg-choice-chip')) {
                      continue;
                    }
                    const text = (btn.textContent || '').trim();
                    if (text.length > 0 && text.length <= 16 && !text.includes('\\n') && r.height < 36) {
                      smallOrClippedButtons.push('h=' + Math.round(r.height) + ':' + (btn.getAttribute('aria-label') || text).trim().slice(0, 24));
                    }
                  }
                }
                const dimDisabledButtons = [];
                let disabledButtonCount = 0;
                for (const btn of document.querySelectorAll('.sage-desktop button:disabled')) {
                  if (!isVisible(btn)) continue;
                  disabledButtonCount += 1;
                  const op = getComputedStyle(btn).opacity;
                  if (op !== '1') {
                    dimDisabledButtons.push((btn.getAttribute('aria-label') || btn.textContent || btn.className).trim().slice(0, 24) + ':opacity=' + op);
                  }
                }
                resolve({
                  appliedTheme: root.getAttribute('data-sage-style') || '',
                  appliedMode: root.getAttribute('data-sage-theme-effective') || '',
                  appliedScale: root.getAttribute('data-sage-text-scale') || '',
                  scrollWidth: root.scrollWidth,
                  clientWidth,
                  topH: Math.round(topR.height),
                  topY: Math.round(topR.top),
                  sbW: Math.round(sbR.width),
                  missingSidebarLabels,
                  smallOrClippedButtons,
                  dimDisabledButtons,
                  disabledButtonCount,
                });
              }));
            })`)

            const label = `${vp.label} ${theme.id} ${colorMode} ${scaleOpt.id}`
            if (metrics.appliedTheme !== theme.id || metrics.appliedMode !== colorMode || metrics.appliedScale !== scaleOpt.id) {
              failures.push(`${label}: attrs mismatch`)
            }
            if (metrics.scrollWidth > metrics.clientWidth) {
              failures.push(`${label}: overflow ${String(metrics.scrollWidth)}>${String(metrics.clientWidth)}`)
            }
            if (metrics.topH !== 0) {
              failures.push(`${label}: unexpected .shell-topline h=${String(metrics.topH)}`)
            }
            if (metrics.sbW < vp.expectedSidebarMin || metrics.sbW > vp.expectedSidebarMax) {
              failures.push(`${label}: sidebar w=${String(metrics.sbW)}`)
            }
            if (metrics.missingSidebarLabels.length > 0) {
              failures.push(`${label}: sidebar labels ${metrics.missingSidebarLabels.join(', ')}`)
            }
            if (metrics.smallOrClippedButtons.length > 0) {
              failures.push(`${label}: x-large buttons ${metrics.smallOrClippedButtons.join(', ')}`)
            }
            if (metrics.disabledButtonCount > summary.disabledSeen) {
              summary.disabledSeen = metrics.disabledButtonCount
            }
            if (metrics.dimDisabledButtons.length > 0) {
              failures.push(`${label}: disabled opacity ${metrics.dimDisabledButtons.join(', ')}`)
            }
            comboCount += 1
          }
        }
      }
    }

    summary.matrix = `${String(comboCount - failures.length)}/${String(comboCount)}`
    expect(comboCount).toBe(120)
    expect(failures, `120-combo matrix violations:\n${failures.join('\n')}`).toEqual([])
  }, 120_000)

  it('sweeps all HARNESS_SCENARIO_IDS (82+ presets) with zero console/page/external errors and zero forbidden terms', async () => {
    expect(chrome).not.toBeNull()
    const cdp = chrome!

    cdp.consoleErrors.length = 0
    cdp.pageErrors.length = 0
    cdp.externalRequests.length = 0

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })

    const violations: string[] = []
    let swept = 0

    for (const scenario of HARNESS_SCENARIO_IDS) {
      await cdp.send('Page.navigate', { url: 'about:blank' })
      await cdp.waitFor('window.location.href === "about:blank"', 2_000)
      await cdp.send('Page.navigate', {
        url: `${baseUrl}/?hud=hidden&mode=fixture&theme=fashion-editorial&colorMode=light&scenario=${encodeURIComponent(scenario)}`,
      })
      await cdp.waitFor(
        `document.readyState === "complete" && (() => {
          const root = document.querySelector('#sage-desktop-root');
          if (!root) return false;
          const surface = root.querySelector('.sage-desktop, [data-startup-gate], [data-surface="55b"]');
          return surface !== null && ((root.innerText || '').trim().length > 0);
        })()`,
        10_000,
      )
      const visibleText = await cdp.evalJson<string>(`new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const root = document.querySelector('#sage-desktop-root');
          if (!root) { resolve(''); return; }
          const hiddenNodes = [];
          for (const el of root.querySelectorAll('[data-tech-detail="true"], .sage-tech-detail-flat')) {
            if (!el.matches('details:not([open])')) {
              hiddenNodes.push({ el, prev: el.style.display });
              el.style.display = 'none';
            }
          }
          const text = root.innerText || '';
          for (const item of hiddenNodes) item.el.style.display = item.prev;
          resolve(text);
        }));
      })`)
      const hits = collectSellerViolations(visibleText)
      if (hits.length > 0) {
        violations.push(`${scenario}: ${hits.join(', ')}`)
      }
      swept += 1
    }

    expect(swept).toBe(HARNESS_SCENARIO_IDS.length)
    expect(cdp.externalRequests, 'external network requests during preset sweep').toEqual([])
    expect(cdp.consoleErrors, 'console.error during preset sweep').toEqual([])
    expect(cdp.pageErrors, 'pageerror during preset sweep').toEqual([])
    expect(violations, `terminology/identifier/ghost violations:\n${violations.join('\n')}`).toEqual([])
    summary.presets = `${String(swept - violations.length)}/${String(HARNESS_SCENARIO_IDS.length)}`
  }, 240_000)

  it('passes real 148/148 per-screen 5-landmark DOM & geometry parity gate plus HarnessInspectorBar auto-sync', async () => {
    expect(chrome).not.toBeNull()
    const cdp = chrome!

    cdp.consoleErrors.length = 0
    cdp.pageErrors.length = 0
    cdp.externalRequests.length = 0

    const failures: string[] = []
    let totalPassed = 0
    let noSidebarTotal = 0
    let noSidebarPassed = 0
    let drawersTotal = 0
    let drawersPassed = 0
    let modalsTotal = 0
    let modalsPassed = 0
    let darkTotal = 0
    let darkPassed = 0
    let themeRadiusTotal = 0
    let themeRadiusPassed = 0
    let settingsTotal = 0
    let settingsPassed = 0

    // 1. HarnessInspectorBar / refScreen dropdown auto-sync
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await cdp.send('Page.navigate', {
      url: `${baseUrl}/?mode=fixture&theme=fashion-editorial&colorMode=light&scale=standard&scenario=m61-03-home-new-task`,
    })
    await cdp.waitFor(
      'document.readyState === "complete" && document.querySelector(\'select[aria-label="选择 V2 基准原型屏"]\') !== null',
      10_000,
    )
    for (const sample of AUTO_SYNC_SAMPLES) {
      const synced = await cdp.evalJson<{
        search: string
        styleAttr: string
        modeAttr: string
        scaleAttr: string
      }>(`new Promise((resolve) => {
        const sel = document.querySelector('select[aria-label="选择 V2 基准原型屏"]');
        if (!(sel instanceof HTMLSelectElement)) {
          resolve({ search: '', styleAttr: '', modeAttr: '', scaleAttr: '' });
          return;
        }
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
        if (setter) setter.call(sel, ${JSON.stringify(sample.screenId)});
        else sel.value = ${JSON.stringify(sample.screenId)};
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const root = document.documentElement;
          resolve({
            search: window.location.search,
            styleAttr: root.getAttribute('data-sage-style') || '',
            modeAttr: root.getAttribute('data-sage-theme-effective') || '',
            scaleAttr: root.getAttribute('data-sage-text-scale') || '',
          });
        }));
      })`)
      const parsed = readHarnessUrlState(synced.search)
      if (
        parsed.refScreen !== sample.screenId
        || parsed.scenario !== sample.scenario
        || parsed.page !== sample.page
        || parsed.theme !== sample.theme
        || parsed.colorMode !== sample.colorMode
        || parsed.scale !== sample.scale
        || parsed.viewport !== sample.viewport
        || synced.styleAttr !== sample.theme
        || synced.modeAttr !== sample.colorMode
        || synced.scaleAttr !== sample.scale
      ) {
        failures.push(
          `auto-sync(${sample.code}): got ref=${parsed.refScreen} sc=${parsed.scenario} page=${parsed.page} theme=${parsed.theme}/${synced.styleAttr} mode=${parsed.colorMode}/${synced.modeAttr} scale=${parsed.scale}/${synced.scaleAttr} vp=${parsed.viewport}`,
        )
      }
    }

    // 2. Full 148/148 per-screen 5-landmark DOM & geometry audit
    for (const screen of STITCH_V2_APP_SCREENS) {
      const consoleStart = cdp.consoleErrors.length
      const pageErrStart = cdp.pageErrors.length
      const extStart = cdp.externalRequests.length

      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: screen.width,
        height: screen.height,
        deviceScaleFactor: 1,
        mobile: false,
      })

      const params = new URLSearchParams({
        hud: 'hidden',
        mode: 'fixture',
        scenario: screen.harnessScenario,
        page: screen.appPage,
        theme: screen.theme,
        colorMode: screen.colorMode,
        scale: screen.scale,
      })
      // Reset document first so prior screen's autodrive timers/popovers cannot leak across screens.
      await cdp.send('Page.navigate', { url: 'about:blank' })
      await cdp.waitFor('window.location.href === "about:blank"', 2_000)
      // Keep viewport out of top-level URL so Emulation.setDeviceMetricsOverride drives real viewport geometry.
      await cdp.send('Page.navigate', {
        url: `${baseUrl}/?${params.toString()}`,
      })

      const readinessPredicates: string[] = [
        'document.readyState === "complete"',
        '(() => { const r = document.querySelector("#sage-desktop-root"); return r !== null && (r.innerText || "").trim().length > 0; })()',
      ]
      if (screen.code === '01') {
        readinessPredicates.push('document.querySelector(".first-run-panel") !== null')
      } else if (screen.code === '01b') {
        readinessPredicates.push('document.querySelector("[data-startup-gate=\\"01b\\"]") !== null && document.querySelector("[role=\\"dialog\\"]") !== null')
      } else if (screen.code === '02') {
        readinessPredicates.push('document.querySelector(".onboarding-card") !== null')
      } else if (screen.code === '83') {
        readinessPredicates.push('document.querySelectorAll(".s83-matrix .state-panel").length >= 4')
      } else if (screen.code === '83b') {
        readinessPredicates.push('document.querySelectorAll(".s83b-empty-matrix .s83b-grid > div").length >= 4')
      } else if (screen.code === '55b') {
        readinessPredicates.push('document.querySelector("[data-surface=\\"55b\\"]") !== null')
      } else {
        readinessPredicates.push(
          'document.querySelector(".product-sidebar") !== null',
          'document.querySelector(\'.sage-desktop[data-desktop-read]:not([data-desktop-read="loading"])\') !== null',
        )
      }
      if (DRAWER_CODES.has(screen.code)) {
        readinessPredicates.push(
          `Array.from(document.querySelectorAll(${JSON.stringify(DETAIL_DRAWER_CODES.has(screen.code) ? DETAIL_DRAWER_SELECTOR : '.sage-side-chat-drawer')})).some((el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0; })`,
        )
      }
      const modalRoleSelector = screen.code === '82' ? '[role="dialog"], [role="alertdialog"]' : '[role="dialog"]'
      const modalAllowedRoles = screen.code === '82' ? ['dialog', 'alertdialog'] : ['dialog']
      if (MODAL_CODES.has(screen.code)) {
        readinessPredicates.push(
          `Array.from(document.querySelectorAll(${JSON.stringify(`${MODAL_SELECTOR}, ${modalRoleSelector}`)})).some((el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return ${JSON.stringify(modalAllowedRoles)}.includes(el.getAttribute("role") || "") && cs.display !== "none" && cs.visibility !== "hidden" && r.width > 0 && r.height > 0; })`,
        )
      }
      if (screen.code === '21') {
        readinessPredicates.push('document.querySelectorAll(\'[aria-label="协作流程图"] .orch-phase-pill\').length === 5')
      }
      if (screen.code === '32') {
        readinessPredicates.push('document.querySelector(\'nav[aria-label="七步向导进度"] [aria-current="step"]\') !== null')
      }
      if (screen.code === '15b') {
        readinessPredicates.push('document.querySelector(\'.product-sidebar [aria-label="全部任务"]\') !== null')
      }
      if (screen.code === '101b') {
        readinessPredicates.push('document.querySelector(".artifact-stage-pane") !== null && Math.round(document.querySelector(".product-sidebar")?.getBoundingClientRect().width || 999) <= 53')
      }
      if (SETTINGS_1440_CODES.has(screen.code)) {
        readinessPredicates.push('document.querySelector(".settings-nav-slot") !== null')
      }

      const screenErrors: string[] = []
      const label = `${screen.code} (${screen.screenId})`

      try {
        await cdp.waitFor(readinessPredicates.join(' && '), 8_000)
        if (DRAWER_CODES.has(screen.code) || MODAL_CODES.has(screen.code) || screen.code === '101b') {
          await cdp.evalJson('Promise.race([Promise.all((document.getAnimations ? document.getAnimations({ subtree: true }) : []).map((a) => a.finished.catch(() => {}))), new Promise((r) => setTimeout(r, 800))]).then(() => true)')
        }
      } catch (err) {
        screenErrors.push(`ready-timeout: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`)
      }

      const probe = await cdp.evalJson<{
        scrollWidth: number
        clientWidth: number
        sidebar: { width: number; left: number } | null
        header: { kind: string; height: number; top: number } | null
        noSidebarCard: { width: number; centerX: number; top: number; bottom: number } | null
        s83Count: number
        drawer: { width: number; right: number; borderRadius: string; boxShadow: string; className: string } | null
        modal: { width: number; top: number; bottom: number; scrollHeight: number; clientHeight: number; borderRadius: string; label: string } | null
        canvasBg: string
        desktopBg: string
        rootRadius: string
        rootStyle: string
        rootMode: string
        rootScale: string
        xLargeSmallButtons: string[]
        settingsNav: { width: number; left: number; itemCount: number; contentColWidth: number | null } | null
        orchPhaseCount: number
        hasOrchDiagram: boolean
        wizardStepText: string
        allTasksActive: boolean
        visibleText: string
      }>(`new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const isVisible = (el) => {
            if (!el) return false;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden') return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };
          const root = document.documentElement;
          const desktopRoot = document.querySelector('#sage-desktop-root');
          const sb = Array.from(document.querySelectorAll('.product-sidebar')).find(isVisible) || null;
          const sbR = sb ? sb.getBoundingClientRect() : null;
          const topline = Array.from(document.querySelectorAll('.shell-topline')).find(isVisible) || null;
          const sessionHeader = Array.from(document.querySelectorAll('.session-header')).find(isVisible) || null;
          const hdrEl = topline || sessionHeader;
          const hdrR = hdrEl ? hdrEl.getBoundingClientRect() : null;
          const cardEl = ${JSON.stringify(screen.code)} === '01'
            ? document.querySelector('.first-run-panel')
            : ${JSON.stringify(screen.code)} === '01b'
              ? document.querySelector('.startup-gate-dialog, [role="dialog"]')
              : ${JSON.stringify(screen.code)} === '02'
                ? document.querySelector('.onboarding-card')
                : ${JSON.stringify(screen.code)} === '83'
                  ? document.querySelector('.s83-matrix-main')
                  : ${JSON.stringify(screen.code)} === '83b'
                    ? document.querySelector('.s83b-grid')
                    : null;
          const cardR = isVisible(cardEl) ? cardEl.getBoundingClientRect() : null;
          const drawerSel = ${JSON.stringify(DETAIL_DRAWER_CODES.has(screen.code) ? DETAIL_DRAWER_SELECTOR : DRAWER_SELECTOR)};
          const drawerEl = Array.from(document.querySelectorAll(drawerSel)).find(isVisible) || null;
          const drawerCs = drawerEl ? getComputedStyle(drawerEl) : null;
          const drawerR = drawerEl ? drawerEl.getBoundingClientRect() : null;
          const modalCandidates = Array.from(document.querySelectorAll(${JSON.stringify(`${MODAL_SELECTOR}, ${modalRoleSelector}`)}))
            .filter((el) => ${JSON.stringify(modalAllowedRoles)}.includes(el.getAttribute('role') || '') && isVisible(el))
            .filter((el) => !el.matches('.sage-side-chat-drawer, .composer-advanced-popover, .small-menu, .settings-nav-panel, .wf-detail-drawer, .plugin-drawer, .connector-drawer, .inbox-channels-drawer'));
          const modalEl = ${JSON.stringify(screen.code)} === '69b'
            ? (Array.from(document.querySelectorAll('.sage-lockscreen-card')).find(isVisible) || null)
            : (modalCandidates.find((el) => el.matches(${JSON.stringify(MODAL_SELECTOR)})) || modalCandidates[0] || null);
          const modalCs = modalEl ? getComputedStyle(modalEl) : null;
          const modalR = modalEl ? modalEl.getBoundingClientRect() : null;
          const desktopEl = document.querySelector('.sage-desktop');
          const navSlot = Array.from(document.querySelectorAll('.settings-nav-slot')).find(isVisible) || null;
          const navSlotR = navSlot ? navSlot.getBoundingClientRect() : null;
          const navItemCount = navSlot ? navSlot.querySelectorAll('.settings-nav ul button').length : 0;
          const pane = document.querySelector('.settings-shell > .settings-pane');
          const paneChild = pane ? Array.from(pane.children).find(isVisible) || null : null;
          const orchEl = document.querySelector('[aria-label="协作流程图"]');
          const wizardStep = document.querySelector('nav[aria-label="七步向导进度"] [aria-current="step"]');
          const allTasksBtn = document.querySelector('.product-sidebar [aria-label="全部任务"]');
          const xLargeSmallButtons = [];
          if (${JSON.stringify(screen.scale)} === 'x-large') {
            for (const btn of document.querySelectorAll('.sage-desktop button:not([hidden])')) {
              if (!isVisible(btn)) continue;
              if (!btn.matches('.primary-button, .sg-button, .sg-button-secondary, .text-button, .sg-segmented-item, .sg-choice-chip')) continue;
              const text = (btn.textContent || '').trim();
              const r = btn.getBoundingClientRect();
              if (text.length > 0 && text.length <= 16 && !text.includes('\\n') && r.height < 36) {
                xLargeSmallButtons.push('h=' + Math.round(r.height) + ':' + (btn.getAttribute('aria-label') || text).trim().slice(0, 24));
              }
            }
          }
          const hiddenNodes = [];
          if (desktopRoot) {
            for (const el of desktopRoot.querySelectorAll('[data-tech-detail="true"], .sage-tech-detail-flat')) {
              if (!el.matches('details:not([open])')) {
                hiddenNodes.push({ el, prev: el.style.display });
                el.style.display = 'none';
              }
            }
          }
          const visibleText = desktopRoot ? (desktopRoot.innerText || '') : '';
          for (const item of hiddenNodes) item.el.style.display = item.prev;
          resolve({
            scrollWidth: root.scrollWidth,
            clientWidth: root.clientWidth,
            sidebar: sbR ? { width: sbR.width, left: sbR.left } : null,
            header: hdrR ? { kind: topline ? 'topline' : 'session-header', height: hdrR.height, top: hdrR.top } : null,
            noSidebarCard: cardR ? { width: cardR.width, centerX: (cardR.left + cardR.right) / 2, top: cardR.top, bottom: cardR.bottom } : null,
            s83Count: document.querySelectorAll('.s83-matrix .state-panel').length,
            drawer: drawerR && drawerCs ? {
              width: drawerR.width,
              right: drawerR.right,
              borderRadius: drawerCs.borderRadius,
              boxShadow: drawerCs.boxShadow,
              className: drawerEl.className,
            } : null,
            modal: modalR && modalCs ? {
              width: modalR.width,
              top: modalR.top,
              bottom: modalR.bottom,
              scrollHeight: modalEl.scrollHeight,
              clientHeight: modalEl.clientHeight,
              borderRadius: modalCs.borderRadius,
              label: modalEl.getAttribute('aria-label') || modalEl.className,
            } : null,
            canvasBg: getComputedStyle(document.body).backgroundColor,
            desktopBg: desktopEl ? getComputedStyle(desktopEl).backgroundColor : '',
            rootRadius: getComputedStyle(root).getPropertyValue('--sage-radius').trim(),
            rootStyle: root.getAttribute('data-sage-style') || '',
            rootMode: root.getAttribute('data-sage-theme-effective') || '',
            rootScale: root.getAttribute('data-sage-text-scale') || '',
            xLargeSmallButtons,
            settingsNav: navSlotR ? {
              width: navSlotR.width,
              left: navSlotR.left,
              itemCount: navItemCount,
              contentColWidth: paneChild ? paneChild.getBoundingClientRect().width : null,
            } : null,
            orchPhaseCount: document.querySelectorAll('[aria-label="协作流程图"] .orch-phase-pill').length,
            hasOrchDiagram: isVisible(orchEl),
            wizardStepText: wizardStep ? (wizardStep.textContent || '').trim() : '',
            allTasksActive: allTasksBtn !== null && (
              allTasksBtn.getAttribute('aria-current') === 'page'
              || allTasksBtn.classList.contains('active')
              || allTasksBtn.classList.contains('is-active')
            ),
            visibleText,
          });
        }));
      })`)

      // Landmark 1: Viewport & Sidebar
      if (NO_SIDEBAR_CODES.has(screen.code)) {
        noSidebarTotal += 1
        const before = screenErrors.length
        if (probe.sidebar !== null) {
          screenErrors.push(`no-sidebar has visible .product-sidebar w=${Math.round(probe.sidebar.width)}`)
        }
        if (probe.noSidebarCard === null) {
          screenErrors.push('no-sidebar main card missing')
        } else {
          const offset = Math.abs(probe.noSidebarCard.centerX - screen.width / 2)
          if (offset > 12) {
            screenErrors.push(`no-sidebar card not centered dx=${Math.round(offset)}px`)
          }
          if (probe.noSidebarCard.top < -2 || probe.noSidebarCard.bottom > screen.height + 2) {
            screenErrors.push(`no-sidebar card vertical clip top=${Math.round(probe.noSidebarCard.top)} bottom=${Math.round(probe.noSidebarCard.bottom)}`)
          }
        }
        if (screen.code === '83' && probe.s83Count < 4) {
          screenErrors.push(`s83 expected 4 StatePanel cards, got ${String(probe.s83Count)}`)
        }
        if (probe.scrollWidth > probe.clientWidth) {
          screenErrors.push(`overflow ${String(probe.scrollWidth)}>${String(probe.clientWidth)}`)
        }
        if (screenErrors.length === before) noSidebarPassed += 1
      } else if (screen.code === '55b') {
        if (probe.scrollWidth > probe.clientWidth) {
          screenErrors.push(`overflow ${String(probe.scrollWidth)}>${String(probe.clientWidth)}`)
        }
      } else if (screen.width === 800 || screen.code === '101b') {
        if (probe.sidebar === null || probe.sidebar.width < 51 || probe.sidebar.width > 53) {
          screenErrors.push(`collapsed sidebar w=${probe.sidebar === null ? 'missing' : String(Math.round(probe.sidebar.width))}`)
        }
        if (probe.scrollWidth > probe.clientWidth) {
          screenErrors.push(`narrow overflow ${String(probe.scrollWidth)}>${String(probe.clientWidth)}`)
        }
      } else {
        if (probe.sidebar === null || probe.sidebar.width < 255 || probe.sidebar.width > 257) {
          screenErrors.push(`sidebar w=${probe.sidebar === null ? 'missing' : String(Math.round(probe.sidebar.width))}`)
        }
        if (probe.header !== null) {
          if (probe.header.kind === 'topline') {
            screenErrors.push(`unexpected .shell-topline h=${String(Math.round(probe.header.height))}`)
          } else if (probe.header.height < 40 || probe.header.height > 44 || probe.header.top > 2) {
            screenErrors.push(`${probe.header.kind} h=${String(Math.round(probe.header.height))} y=${String(Math.round(probe.header.top))}`)
          }
        }
      }

      // Landmark 2: Drawers (19 right-edge drawers: 18 detail + A10a side-chat)
      if (DRAWER_CODES.has(screen.code)) {
        drawersTotal += 1
        const before = screenErrors.length
        if (probe.drawer === null) {
          screenErrors.push('drawer not open/visible')
        } else {
          if (probe.drawer.width < 398 || probe.drawer.width > 402) {
            screenErrors.push(`drawer w=${String(Math.round(probe.drawer.width))} (expected 398..402)`)
          }
          if (Math.abs(probe.drawer.right - screen.width) > 2) {
            screenErrors.push(`drawer right=${String(Math.round(probe.drawer.right))} vpW=${String(screen.width)}`)
          }
          if (DETAIL_DRAWER_CODES.has(screen.code)) {
            if (probe.drawer.borderRadius !== '0px') {
              screenErrors.push(`detail drawer borderRadius=${probe.drawer.borderRadius} (expected 0px)`)
            }
            if (probe.drawer.boxShadow !== 'none') {
              screenErrors.push(`detail drawer boxShadow=${probe.drawer.boxShadow} (expected none)`)
            }
          }
        }
        if (screenErrors.length === before) drawersPassed += 1
      }

      // Landmark 3: Modals
      if (MODAL_CODES.has(screen.code)) {
        modalsTotal += 1
        const before = screenErrors.length
        if (probe.modal === null) {
          screenErrors.push('modal [role="dialog"] not open/visible')
        } else {
          // ADR-0727 D2 upgrades 39b (data-modal-size="640") to border-radius 16px matching all Atelier 3.0 S4 modals.
          const expectedModalRadius = '16px'
          if (probe.modal.borderRadius !== expectedModalRadius) {
            screenErrors.push(`modal borderRadius=${probe.modal.borderRadius} (expected ${expectedModalRadius})`)
          }
          const expectedWidth = MODAL_SPEC_WIDTHS[screen.code]
          if (expectedWidth !== undefined && Math.abs(probe.modal.width - expectedWidth) > 16) {
            screenErrors.push(`modal w=${String(Math.round(probe.modal.width))} (expected ${String(expectedWidth)}±16)`)
          }
          if (probe.modal.scrollHeight > probe.modal.clientHeight + 2) {
            screenErrors.push(`modal vertical overflow scrollH=${String(probe.modal.scrollHeight)}>clientH=${String(probe.modal.clientHeight)}`)
          }
          if (probe.modal.top < -2 || probe.modal.bottom > screen.height + 2) {
            screenErrors.push(`modal viewport clip top=${String(Math.round(probe.modal.top))} bottom=${String(Math.round(probe.modal.bottom))}`)
          }
        }
        if (screenErrors.length === before) modalsPassed += 1
      }

      // Landmark 4: Theme, Dark Mode & x-large
      if (screen.colorMode === 'dark') {
        darkTotal += 1
        const before = screenErrors.length
        if (probe.rootMode !== 'dark') {
          screenErrors.push(`dark mode attr=${probe.rootMode}`)
        }
        const bgAvg = parseRgbAverage(probe.desktopBg) ?? parseRgbAverage(probe.canvasBg)
        if (bgAvg === null || bgAvg >= 40) {
          screenErrors.push(`dark bg not dark: desktop=${probe.desktopBg} body=${probe.canvasBg} avg=${bgAvg === null ? 'null' : bgAvg.toFixed(1)}`)
        }
        if (screenErrors.length === before) darkPassed += 1
      }

      if (THEME_RADIUS_CODES.has(screen.code)) {
        themeRadiusTotal += 1
        const before = screenErrors.length
        const expectedRadius = THEME_RADIUS_PX[screen.theme]
        if (probe.rootStyle !== screen.theme) {
          screenErrors.push(`theme attr=${probe.rootStyle} (expected ${screen.theme})`)
        }
        if (probe.rootRadius !== expectedRadius) {
          screenErrors.push(`--sage-radius=${probe.rootRadius} (expected ${expectedRadius})`)
        }
        if (screenErrors.length === before) themeRadiusPassed += 1
      }

      if (screen.code === 'T05' || screen.scale === 'x-large') {
        if (probe.rootScale !== 'x-large') {
          screenErrors.push(`x-large attr=${probe.rootScale}`)
        }
        if (probe.xLargeSmallButtons.length > 0) {
          screenErrors.push(`x-large buttons < 36px: ${probe.xLargeSmallButtons.join(', ')}`)
        }
      }

      // Landmark 5: Surface-specific landmarks & zero jargon
      if (SETTINGS_1440_CODES.has(screen.code)) {
        settingsTotal += 1
        const before = screenErrors.length
        if (probe.settingsNav === null) {
          screenErrors.push('settings .settings-nav-slot missing')
        } else {
          if (Math.abs(probe.settingsNav.width - 210) > 2) {
            screenErrors.push(`settings-nav w=${String(Math.round(probe.settingsNav.width))} (expected 210±2)`)
          }
          if (Math.abs(probe.settingsNav.left - 256) > 2) {
            screenErrors.push(`settings-nav x=${String(Math.round(probe.settingsNav.left))} (expected 256±2)`)
          }
          if (probe.settingsNav.itemCount !== 12) {
            screenErrors.push(`settings-nav items=${String(probe.settingsNav.itemCount)} (expected 12)`)
          }
          if (probe.settingsNav.contentColWidth === null || Math.abs(probe.settingsNav.contentColWidth - 840) > 2) {
            screenErrors.push(`settings contentCol w=${probe.settingsNav.contentColWidth === null ? 'null' : String(Math.round(probe.settingsNav.contentColWidth))} (expected 840±2)`)
          }
        }
        if (screenErrors.length === before) settingsPassed += 1
      }

      if (screen.code === '21' && (!probe.hasOrchDiagram || probe.orchPhaseCount !== 5)) {
        screenErrors.push(`21 orchestration view expected 5 stages, visible=${String(probe.hasOrchDiagram)} phases=${String(probe.orchPhaseCount)}`)
      }
      if (screen.code === '32' && !probe.wizardStepText.startsWith('1.')) {
        screenErrors.push(`32 new expert wizard expected Step 1, got "${probe.wizardStepText}"`)
      }
      if (screen.code === '15b' && !probe.allTasksActive) {
        screenErrors.push('15b sidebar does not highlight 全部任务')
      }

      const termHits = collectSellerViolations(probe.visibleText)
      if (termHits.length > 0) {
        screenErrors.push(`terms: ${termHits.join(', ')}`)
      }
      if (cdp.consoleErrors.length > consoleStart) {
        screenErrors.push(`console.error: ${cdp.consoleErrors.slice(consoleStart).join(' | ')}`)
      }
      if (cdp.pageErrors.length > pageErrStart) {
        screenErrors.push(`pageerror: ${cdp.pageErrors.slice(pageErrStart).join(' | ')}`)
      }
      if (cdp.externalRequests.length > extStart) {
        screenErrors.push(`externalReq: ${cdp.externalRequests.slice(extStart).join(' | ')}`)
      }

      if (screenErrors.length === 0) {
        totalPassed += 1
      } else {
        failures.push(`${label}: ${screenErrors.join('; ')}`)
      }
    }

    landmarkSummary.total = `${String(totalPassed)}/${String(STITCH_V2_APP_SCREENS.length)}`
    landmarkSummary.noSidebar = `${String(noSidebarPassed)}/${String(noSidebarTotal)}`
    landmarkSummary.drawers = `${String(drawersPassed)}/${String(drawersTotal)}`
    landmarkSummary.modals = `${String(modalsPassed)}/${String(modalsTotal)}`
    landmarkSummary.dark = `${String(darkPassed)}/${String(darkTotal)}`
    landmarkSummary.themeRadius = `${String(themeRadiusPassed)}/${String(themeRadiusTotal)}`
    landmarkSummary.settings = `${String(settingsPassed)}/${String(settingsTotal)}`

    expect(failures, `M6.1 148-screen 5-landmark parity failures (${String(failures.length)}):\n${failures.join('\n')}`).toEqual([])
  }, 360_000)
})
