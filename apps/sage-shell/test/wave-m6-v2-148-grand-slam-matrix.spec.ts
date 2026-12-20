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
import { resolveEffectiveDensity } from '../src/appservice/contracts.js'
import { STITCH_V2_APP_SCREENS } from '../src/web-harness/stitch-v2-screens.js'
import {
  HARNESS_PAGES,
  HARNESS_SCALE_OPTIONS,
  HARNESS_SCENARIO_IDS,
  HARNESS_THEMES,
} from '../src/web-harness/url-state.js'

const SHELL_ROOT = fileURLToPath(new URL('..', import.meta.url))
const REPO_ROOT = join(SHELL_ROOT, '..', '..')
const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
]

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
  const chromePath = CHROME_CANDIDATES.find((candidate) => existsSync(candidate))
  if (chromePath === undefined) {
    throw new Error(`Headless Chrome not found in: ${CHROME_CANDIDATES.join(', ')}`)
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
    const timer = setTimeout(() => rejPort(new Error(`Chrome timeout: ${stderr.slice(-400)}`)), 15_000)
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

  const targets = (await (await fetch(`http://127.0.0.1:${String(port)}/json/list`)).json()) as Array<{
    type?: string
    webSocketDebuggerUrl?: string
  }>
  const pageTarget = targets.find((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string')
  if (pageTarget?.webSocketDebuggerUrl === undefined) {
    child.kill('SIGKILL')
    rmSync(udd, { recursive: true, force: true })
    throw new Error('No Chrome page target found')
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl)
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

  const waitFor = async (predicateJs: string, timeoutMs = 10_000): Promise<void> => {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      if (await evalJson<boolean>(`Boolean(${predicateJs})`)) return
      await new Promise((r) => setTimeout(r, 40))
    }
    const text = await evalJson<string>('document.body?.innerText?.slice(0, 600) ?? ""').catch(() => '')
    throw new Error(`waitFor timeout: ${predicateJs}\nTEXT: ${text}`)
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
        status: string
      }>
    }
    const baselineIndex = JSON.parse(
      readFileSync(join(REPO_ROOT, 'docs/specs/stitch-27-baseline-index.json'), 'utf8'),
    ) as {
      screens: Array<{ screenId: string; title: string }>
    }
    const v2Source = readFileSync(join(SHELL_ROOT, 'src/web-harness/stitch-v2-screens.ts'), 'utf8')
    const v2SourceIds = new Set([...v2Source.matchAll(/screenId:\s*"([^"]+)"/gu)].map((m) => m[1]))
    const v2ExportIds = new Set(STITCH_V2_APP_SCREENS.map((s) => s.screenId))
    const indexIds = new Set(baselineIndex.screens.map((s) => s.screenId))
    const validScenarios = new Set<string>(HARNESS_SCENARIO_IDS)
    const validPages = new Set<string>(HARNESS_PAGES)

    expect(HARNESS_SCENARIO_IDS.length).toBeGreaterThanOrEqual(82)
    expect(D04_05_FORBIDDEN_RULES).toHaveLength(18)
    expect(coverageMap.totalAppScreens).toBe(148)
    expect(coverageMap.coveredCount).toBe(148)
    expect(coverageMap.screens).toHaveLength(148)
    expect(STITCH_V2_APP_SCREENS).toHaveLength(148)

    const danglingScenarios: string[] = []
    const invalidPages: string[] = []
    const uncovered: string[] = []
    const missingIdx: string[] = []
    const missingV2: string[] = []
    const missingPng: string[] = []
    const seenIds = new Set<string>()

    for (const item of coverageMap.screens) {
      expect(seenIds.has(item.screenId), `duplicate screenId ${item.screenId}`).toBe(false)
      seenIds.add(item.screenId)
      if (item.status !== 'covered') uncovered.push(`${item.screenId}:${item.status}`)
      if (!validScenarios.has(item.harnessScenario)) danglingScenarios.push(`${item.screenId}->${item.harnessScenario}`)
      if (!validPages.has(item.appPage)) invalidPages.push(`${item.screenId}->${item.appPage}`)
      if (!indexIds.has(item.screenId)) missingIdx.push(item.screenId)
      if (!v2SourceIds.has(item.screenId) || !v2ExportIds.has(item.screenId)) missingV2.push(item.screenId)
      if (!existsSync(join(baselinePngDir, `${item.screenId}.png`))) missingPng.push(item.screenId)
    }

    expect(uncovered, 'uncovered screens').toEqual([])
    expect(danglingScenarios, 'dangling harnessScenario IDs').toEqual([])
    expect(invalidPages, 'invalid appPage entries').toEqual([])
    expect(missingIdx, 'missing baseline-index entries').toEqual([])
    expect(missingV2, 'missing stitch-v2-screens.ts entries').toEqual([])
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
      'document.readyState === "complete" && document.querySelector(".product-sidebar") !== null && document.querySelector(".shell-topline") !== null',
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
            if (metrics.topH < 40 || metrics.topH > 44 || metrics.topY > 2) {
              failures.push(`${label}: topline h=${String(metrics.topH)} y=${String(metrics.topY)}`)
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
  }, 180_000)
})
