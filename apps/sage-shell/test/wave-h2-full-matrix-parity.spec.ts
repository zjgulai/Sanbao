import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { HARNESS_SCENARIOS } from '../src/web-harness/harness-sse-scenarios.js'
import {
  HARNESS_PAGES,
  HARNESS_SCALE_OPTIONS,
  HARNESS_SCENARIO_IDS,
  HARNESS_THEMES,
} from '../src/web-harness/url-state.js'
import {
  containsTerm,
  FORBIDDEN_TERMS,
  matchD0405Rules,
} from '../../../scripts/gates/gate-ui-terminology.mjs'
import { resolveSageBrowserExecutable, waitForBrowserPageTargetWsUrl } from '../../../scripts/lib/browser-executable.mjs'

const SHELL_ROOT = fileURLToPath(new URL('..', import.meta.url))
const REPO_ROOT = join(SHELL_ROOT, '..', '..')

interface CdpSession {
  send: (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>
  evaluate: <T = unknown>(expression: string) => Promise<T>
  waitFor: (predicateJs: string, timeoutMs?: number) => Promise<void>
  navigate: (url: string) => Promise<void>
  close: () => Promise<void>
  readonly externalAttempts: string[]
  readonly httpErrors: Array<{ url: string; status: number }>
  readonly networkFailures: Array<{ url: string; errorText: string }>
  readonly consoleErrors: string[]
  readonly pageExceptions: string[]
}

async function openHeadlessChrome(allowedPort: number): Promise<CdpSession> {
  const chromePath = resolveSageBrowserExecutable()
  if (chromePath === null) {
    throw new Error('Headless browser binary not found (set SAGE_BROWSER_BIN or install Ego Lite / Playwright Chromium)')
  }
  const userDataDir = mkdtempSync(join(tmpdir(), 'sage-wh-h2-chrome-'))
  const child = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )

  const port = await new Promise<number>((resolve, reject) => {
    let stderrBuf = ''
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chrome DevTools port. stderr=${stderrBuf}`))
    }, process.env.CI ? 30_000 : 15_000)
    const onData = (chunk: Buffer) => {
      stderrBuf += chunk.toString('utf8')
      const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(stderrBuf)
      if (match !== null) {
        clearTimeout(timer)
        child.stderr.off('data', onData)
        resolve(Number(match[1]))
      }
    }
    child.stderr.on('data', onData)
    child.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`Chrome exited before listening (code=${String(code)}): ${stderrBuf}`))
    })
  })

  let pageWsUrl: string
  try {
    pageWsUrl = await waitForBrowserPageTargetWsUrl(port)
  } catch (err) {
    child.kill('SIGKILL')
    rmSync(userDataDir, { recursive: true, force: true })
    throw err
  }

  const ws = new WebSocket(pageWsUrl)
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true })
    ws.addEventListener('error', (err) => reject(new Error(`CDP WebSocket error: ${String(err)}`)), { once: true })
  })

  let nextId = 1
  const pending = new Map<number, { resolve: (value: Record<string, unknown>) => void; reject: (err: Error) => void }>()
  const externalAttempts: string[] = []
  const httpErrors: Array<{ url: string; status: number }> = []
  const networkFailures: Array<{ url: string; errorText: string }> = []
  const consoleErrors: string[] = []
  const pageExceptions: string[] = []
  const urlByRequestId = new Map<string, string>()

  const send = (method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const id = nextId++
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
  }

  const isLoopbackAllowed = (rawUrl: string): boolean => {
    if (rawUrl === 'about:blank' || rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) return true
    try {
      const parsed = new URL(rawUrl)
      return (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
        && parsed.port === String(allowedPort)
    } catch {
      return false
    }
  }

  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data)) as {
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
        if (msg.error !== undefined) slot.reject(new Error(msg.error.message ?? 'CDP error'))
        else slot.resolve(msg.result ?? {})
      }
      return
    }
    const params = msg.params ?? {}
    if (msg.method === 'Fetch.requestPaused') {
      const requestId = String(params.requestId ?? '')
      const req = (params.request as { url?: string } | undefined) ?? {}
      const reqUrl = String(req.url ?? '')
      if (isLoopbackAllowed(reqUrl)) {
        void send('Fetch.continueRequest', { requestId }).catch(() => {})
      } else {
        externalAttempts.push(reqUrl)
        void send('Fetch.failRequest', { requestId, errorReason: 'AccessDenied' }).catch(() => {})
      }
    } else if (msg.method === 'Network.requestWillBeSent') {
      const req = (params.request as { url?: string } | undefined) ?? {}
      urlByRequestId.set(String(params.requestId ?? ''), String(req.url ?? ''))
    } else if (msg.method === 'Network.responseReceived') {
      const resp = (params.response as { url?: string; status?: number } | undefined) ?? {}
      if (typeof resp.status === 'number' && resp.status >= 400) {
        httpErrors.push({ url: String(resp.url ?? ''), status: resp.status })
      }
    } else if (msg.method === 'Network.loadingFailed') {
      const canceled = params.canceled === true
      const errorText = String(params.errorText ?? '')
      if (!canceled && errorText !== 'net::ERR_ABORTED') {
        networkFailures.push({
          url: urlByRequestId.get(String(params.requestId ?? '')) ?? '',
          errorText,
        })
      }
    } else if (msg.method === 'Runtime.consoleAPICalled' && params.type === 'error') {
      const args = Array.isArray(params.args) ? params.args : []
      consoleErrors.push(args.map((a) => String((a as { value?: unknown; description?: unknown }).value ?? (a as { description?: unknown }).description ?? '')).join(' '))
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const details = (params.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined) ?? {}
      pageExceptions.push(details.exception?.description ?? details.text ?? 'Unknown exception')
    }
  })

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] })

  const evaluate = async <T = unknown>(expression: string): Promise<T> => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (res.exceptionDetails !== undefined) {
      throw new Error(`Page evaluation error: ${JSON.stringify(res.exceptionDetails)}`)
    }
    const remote = res.result as { value?: T } | undefined
    return remote?.value as T
  }

  const waitFor = async (predicateJs: string, timeoutMs = process.env.CI ? 20_000 : 10_000): Promise<void> => {
    const deadline = Date.now() + timeoutMs
    let lastTransient: unknown = null
    while (Date.now() < deadline) {
      try {
        if (await evaluate<boolean>(`Boolean(${predicateJs})`)) return
        lastTransient = null
      } catch (err) {
        if (!/Cannot read properties of (null|undefined)|Execution context was destroyed|Cannot find context|Inspected target navigated|frame was detached/iu.test(String(err))) throw err
        lastTransient = err
      }
      await new Promise((r) => setTimeout(r, 35))
    }
    const snapshot = await evaluate<string>('document.body ? document.body.innerText.slice(0, 400) : ""').catch(() => '')
    throw new Error(`Timed out waiting for predicate: ${predicateJs}${lastTransient ? `\nLast error: ${String(lastTransient)}` : ''}\nBody preview: ${snapshot}`)
  }

  const navigate = async (url: string) => {
    await send('Page.navigate', { url })
    await waitFor('document.readyState === "complete" && document.querySelector(".sage-desktop") !== null')
  }

  const close = async () => {
    try { ws.close() } catch { /* ignore */ }
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
      await new Promise((resolve) => {
        child.once('close', resolve)
        setTimeout(resolve, 1500)
      })
    }
    rmSync(userDataDir, { recursive: true, force: true })
  }

  return { send, evaluate, waitFor, navigate, close, externalAttempts, httpErrors, networkFailures, consoleErrors, pageExceptions }
}

function assertCleanSellerText(visibleText: string, scenarioLabel: string): void {
  const hits: string[] = []
  for (const term of FORBIDDEN_TERMS) {
    if (containsTerm(visibleText, term)) hits.push(`A3:${term}`)
  }
  for (const d04 of matchD0405Rules(visibleText)) {
    hits.push(`D04-05:${d04.id}=${d04.matched}`)
  }
  expect(hits, `${scenarioLabel} leaked internal terminology`).toEqual([])
}

describe('Wave H2 (ADR-0691 / ADR-0692): 148 App Screens, Craft 2.7 Inline-Style Purification & 10×4×3 Chrome Matrix', () => {
  it('locks 148/148 App端 Stitch V2 screens, purifies 5 desktop inline-style files, and registers 27 scenarios', () => {
    const baseline = JSON.parse(readFileSync(join(REPO_ROOT, 'docs/specs/stitch-27-baseline-index.json'), 'utf8')) as {
      readonly screens: readonly { readonly screenId: string; readonly title: string }[]
    }
    const coverage = JSON.parse(readFileSync(join(REPO_ROOT, 'docs/specs/stitch-27-app125-coverage-map.json'), 'utf8')) as {
      readonly totalAppScreens: number
      readonly coveredCount: number
      readonly screens: readonly {
        readonly screenId: string
        readonly title: string
        readonly appPage: string
        readonly surfaceAnchor: string
        readonly harnessScenario: string
        readonly status: string
      }[]
    }

    const appBaseline = baseline.screens.filter((s) => s.title.startsWith('App端 · '))
    expect(appBaseline).toHaveLength(155)
    expect(coverage.totalAppScreens).toBe(155)
    expect(coverage.coveredCount).toBe(155)
    expect(coverage.screens).toHaveLength(155)

    const validPages = new Set<string>(HARNESS_PAGES)
    const validScenarios = new Set<string>(HARNESS_SCENARIO_IDS)
    // ADR-0726 D2 registers 83b-first-day-empty as a standalone preset without expanding STITCH_V2_APP_SCREENS (155).
    expect(HARNESS_SCENARIO_IDS).toHaveLength(156)
    expect(validScenarios.has('83b-first-day-empty')).toBe(true)

    const baselineIds = appBaseline.map((s) => s.screenId)
    const coverageIds = coverage.screens.map((s) => s.screenId)
    expect(coverageIds).toEqual(baselineIds)

    for (const item of coverage.screens) {
      expect(item.status).toBe('covered')
      expect(validPages.has(item.appPage), `invalid page ${item.appPage} for ${item.screenId}`).toBe(true)
      expect(validScenarios.has(item.harnessScenario), `invalid scenario ${item.harnessScenario} for ${item.screenId}`).toBe(true)
      expect(item.surfaceAnchor.trim().length).toBeGreaterThan(0)
    }

    const desktopDir = join(SHELL_ROOT, 'src/product/app/desktop')
    const zeroStyleFiles = [
      'session/keyboard-approval-dock.tsx',
      'extensions/effective-toolset-inspector.tsx',
      'extensions/connector-self-heal-card.tsx',
      'windows/standalone-clipper-window.tsx',
    ]
    for (const rel of zeroStyleFiles) {
      const code = readFileSync(join(desktopDir, rel), 'utf8')
      expect(code, `${rel} must have zero inline style=`).not.toMatch(/\bstyle=\{\{/u)
      expect(code, `${rel} must have zero inline style=var`).not.toMatch(/\bstyle=\{[a-zA-Z_]/u)
    }
    const storefrontCode = readFileSync(join(desktopDir, 'workspace/business-canvas-storefront-pane.tsx'), 'utf8')
    const styleMatches = [...storefrontCode.matchAll(/\bstyle=\{/gu)]
    expect(styleMatches, 'BusinessCanvasStorefrontPane only keeps dynamic iframe height').toHaveLength(1)
    expect(storefrontCode).toContain('height: `${String(heightPx)}px`')
  })

  it('passes real headless Chrome 10 surfaces × 4 scales × 3 breakpoints matrix (120 combos) and all 27 interactive scenarios', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'sage-wh-h2-e2e-'))
    const { startWebHarnessServer } = await import('../scripts/dev-web-harness.mjs') as {
      startWebHarnessServer: (opts: { outDir: string; port: number; subpath: string; apiOrigin: string }) => Promise<{
        server: { close: (cb: () => void) => void; closeAllConnections?: () => void }
        port: number
        url: string
      }>
    }

    const harness = await startWebHarnessServer({
      outDir,
      port: 0,
      subpath: '/internal/app-crowdtest/',
      apiOrigin: '',
    })
    const chrome = await openHeadlessChrome(harness.port)

    try {
      // ─── Part A: 10 surfaces × 4 font scales × 3 breakpoints = 120 combinations ───
      await chrome.navigate(`${harness.url}?scenario=streaming-chat&page=${encodeURIComponent('新任务')}&hud=open`)

      const breakpoints = [
        { label: '1280x840', width: 1280, height: 840 },
        { label: '1024x840', width: 1024, height: 840 },
        { label: '800x840', width: 800, height: 840 },
      ] as const

      let checkedCombos = 0
      for (const bp of breakpoints) {
        await chrome.send('Emulation.setDeviceMetricsOverride', {
          width: bp.width,
          height: bp.height,
          deviceScaleFactor: 1,
          mobile: false,
        })
        if (bp.width <= 800) {
          await chrome.waitFor('(() => { const s = document.querySelector(".product-sidebar"); return s !== null && Math.round(s.getBoundingClientRect().width) <= 56; })()', 3000)
        } else {
          await new Promise((r) => setTimeout(r, 260))
        }

        for (const theme of HARNESS_THEMES) {
          for (const colorMode of ['light', 'dark'] as const) {
            for (const scaleOpt of HARNESS_SCALE_OPTIONS) {
              const check = await chrome.evaluate<{
                scrollWidth: number
                clientWidth: number
                sidebarWidth: number
                missingSidebarAttrs: string[]
                clippedButtons: number
              }>(`new Promise((resolve) => {
                const root = document.documentElement;
                root.setAttribute('data-sage-style', ${JSON.stringify(theme.id)});
                root.setAttribute('data-sage-theme-requested', ${JSON.stringify(colorMode)});
                root.setAttribute('data-sage-theme-effective', ${JSON.stringify(colorMode)});
                root.setAttribute('data-sage-text-scale', ${JSON.stringify(scaleOpt.id)});
                requestAnimationFrame(() => requestAnimationFrame(() => {
                  const sidebar = document.querySelector('.product-sidebar');
                  const sidebarRect = sidebar ? sidebar.getBoundingClientRect() : null;
                  const missingSidebarAttrs = [];
                  if (${String(bp.width)} <= 800 && sidebar) {
                    const btns = Array.from(sidebar.querySelectorAll('button'));
                    for (const btn of btns) {
                      const cs = getComputedStyle(btn);
                      const r = btn.getBoundingClientRect();
                      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
                      const title = (btn.getAttribute('title') || '').trim();
                      const aria = (btn.getAttribute('aria-label') || '').trim();
                      if (!title || !aria) missingSidebarAttrs.push(btn.className + ':' + title + '/' + aria);
                    }
                  }
                  let clippedButtons = 0;
                  const clientWidth = root.clientWidth;
                  if (${JSON.stringify(scaleOpt.id)} === 'x-large') {
                    const checks = Array.from(document.querySelectorAll('.sage-desktop button:not([hidden])'));
                    for (const b of checks) {
                      const r = b.getBoundingClientRect();
                      if (r.width === 0 || r.height === 0) continue;
                      if (r.right > clientWidth + 2) clippedButtons += 1;
                    }
                  }
                  resolve({
                    scrollWidth: root.scrollWidth,
                    clientWidth,
                    sidebarWidth: sidebarRect ? Math.round(sidebarRect.width) : 0,
                    missingSidebarAttrs,
                    clippedButtons,
                  });
                }));
              })`)

              expect(check.scrollWidth, `${bp.label} ${theme.id} ${colorMode} ${scaleOpt.id} horizontal overflow`)
                .toBeLessThanOrEqual(check.clientWidth)
              if (bp.width === 800) {
                expect(check.sidebarWidth, `${bp.label} sidebar collapsed width`).toBeLessThanOrEqual(60)
                expect(check.sidebarWidth, `${bp.label} sidebar visible width`).toBeGreaterThanOrEqual(48)
                expect(check.missingSidebarAttrs, `${bp.label} collapsed sidebar buttons missing title/aria-label`)
                  .toEqual([])
              }
              if (scaleOpt.id === 'x-large') {
                expect(check.clippedButtons, `${bp.label} ${theme.id} ${colorMode} x-large button clipping`).toBe(0)
              }
              checkedCombos += 1
            }
          }
        }
      }
      expect(checkedCombos).toBe(120)

      // Extra x-large check on dense Wave H2 cards (55b Excel Diff & A05c Quote Card at 800x840)
      await chrome.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 840, deviceScaleFactor: 1, mobile: false })
      for (const denseScenario of ['A05c-sentiment-3step-quote', '55b-excel-cell-diff'] as const) {
        const meta = HARNESS_SCENARIOS.find((s) => s.id === denseScenario)!
        await chrome.navigate(`${harness.url}?scenario=${denseScenario}&page=${encodeURIComponent(meta.defaultPage)}&scale=x-large&hud=hidden`)
        const ov = await chrome.evaluate<{ sw: number; cw: number }>('({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })')
        expect(ov.sw, `${denseScenario} at 800px x-large overflow`).toBeLessThanOrEqual(ov.cw)
      }

      // ─── Part B: All 27 Scenarios (H0 + H1 + H2) + Interactive Functional Checks ───
      await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 840, deviceScaleFactor: 1, mobile: false })
      for (const meta of HARNESS_SCENARIOS) {
        await chrome.navigate(`${harness.url}?scenario=${encodeURIComponent(meta.id)}&page=${encodeURIComponent(meta.defaultPage)}&hud=open`)
        await chrome.waitFor('document.querySelector(".sage-desktop") !== null && document.querySelector("[data-harness-bar=true]") !== null')

        const scan = await chrome.evaluate<{
          scrollWidth: number
          clientWidth: number
          visibleSellerText: string
        }>(`(() => {
          const desktop = document.querySelector('.sage-desktop');
          if (!desktop) return { scrollWidth: 0, clientWidth: 0, visibleSellerText: '' };
          const clone = desktop.cloneNode(true);
          for (const el of clone.querySelectorAll('[data-tech-detail="true"], .sage-tech-detail-flat')) {
            el.remove();
          }
          return {
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            visibleSellerText: clone.textContent || '',
          };
        })()`)

        expect(scan.scrollWidth, `${meta.id} horizontal overflow`).toBeLessThanOrEqual(scan.clientWidth)
        assertCleanSellerText(scan.visibleSellerText, meta.id)

        if (meta.id === 'A05c-sentiment-3step-quote') {
          await chrome.waitFor('document.querySelector("[data-node-kind=\\"store-sentiment\\"]") !== null')
          await chrome.evaluate(`(() => {
            const btn = Array.from(document.querySelectorAll('[data-node-kind="store-sentiment"] button')).find((b) => b.textContent?.includes('一键切到近 90 天'));
            if (btn) btn.click();
          })()`)
          await chrome.waitFor('document.querySelector("[data-node-kind=\\"store-sentiment\\"]")?.innerText.includes("68")')
          await chrome.evaluate(`(() => {
            const tab = Array.from(document.querySelectorAll('[data-node-kind="store-sentiment"] [role="tab"]')).find((b) => b.textContent?.includes('三件交付'));
            if (tab) tab.click();
          })()`)
          await chrome.waitFor('document.querySelector("[data-testid=\\"session-sentiment-result\\"]") !== null')
          const beforeUnlock = await chrome.evaluate<{ disabledCopy: boolean; noLedger: boolean }>(`(() => {
            const card = document.querySelector('[data-node-kind="store-sentiment"]');
            const copyBtn = Array.from(card.querySelectorAll('button')).find((b) => b.textContent?.includes('复制稿件'));
            return { disabledCopy: Boolean(copyBtn?.disabled), noLedger: !card.textContent.includes('查看执行台账') };
          })()`)
          expect(beforeUnlock.disabledCopy).toBe(true)
          expect(beforeUnlock.noLedger).toBe(true)
          await chrome.evaluate(`(() => {
            const btn = Array.from(document.querySelectorAll('[data-node-kind="store-sentiment"] button')).find((b) => b.textContent?.includes('一键替换为安全表达'));
            if (btn) btn.click();
          })()`)
          await chrome.waitFor('!Array.from(document.querySelectorAll("[data-node-kind=\\"store-sentiment\\"] button")).find((b) => b.textContent?.includes("复制稿件"))?.disabled')
        } else if (meta.id === 'A07d-parallel-subruns') {
          await chrome.waitFor('document.querySelector("[data-node-kind=\\"parallel-subruns\\"]") !== null && document.body.innerText.includes("排队中") && document.querySelector(".sage-subrun-duration") !== null')
        } else if (meta.id === 'A07e-first-connector-guide') {
          await chrome.waitFor('document.querySelector("[data-first-connect=\\"required\\"]") !== null && document.body.innerText.includes("只读")')
          await chrome.evaluate('document.querySelector("button[aria-label=\\"去连接器授权\\"]").click()')
          await chrome.waitFor('document.querySelector("[data-return-to-session=\\"true\\"]")?.innerText.includes("已就绪 · 点击返回原会话继续执行")')
        } else if (meta.id === 'A10a-side-chat') {
          await chrome.waitFor('(() => { const c = document.querySelector(".conversation"); return c !== null && c.scrollHeight > c.clientHeight + 80 && document.querySelector("button.side-panel-toggle") !== null && document.querySelector("[data-rail]") !== null; })()')
          const wasOpen = await chrome.evaluate<boolean>(`(() => {
            const c = document.querySelector('.conversation');
            c.scrollTop = 120;
            c.dispatchEvent(new Event('scroll', { bubbles: false }));
            return document.querySelector('[data-rail="open"]') !== null;
          })()`)
          await new Promise((r) => setTimeout(r, 60))
          await chrome.evaluate('document.querySelector("button.side-panel-toggle").click()')
          await chrome.waitFor(wasOpen ? 'document.querySelector("[data-rail=\\"closed\\"]") !== null' : 'document.querySelector("[data-rail=\\"open\\"]") !== null')
          const scrollAfterRail = await chrome.evaluate<number>('document.querySelector(".conversation").scrollTop')
          expect(Math.abs(scrollAfterRail - 120)).toBeLessThanOrEqual(2)
          if (wasOpen) {
            await chrome.evaluate('document.querySelector("button.side-panel-toggle").click()')
            await chrome.waitFor('document.querySelector("[data-rail=\\"open\\"]") !== null')
          }
          await chrome.evaluate(`(() => {
            document.getElementById('artifact-rail-tab-thread')?.click();
            document.querySelector('button[aria-label="打开侧聊抽屉"]')?.click();
          })()`)
          await chrome.waitFor('document.querySelector(".sage-side-chat-drawer") !== null')
          const scrollAfterDrawer = await chrome.evaluate<number>('document.querySelector(".conversation").scrollTop')
          expect(Math.abs(scrollAfterDrawer - 120)).toBeLessThanOrEqual(2)
        } else if (meta.id === 'A11-companion-browser') {
          await chrome.waitFor('document.querySelector("[data-companion-slot=\\"true\\"]") !== null')
          await chrome.evaluate('document.querySelector("button[aria-label=\\"填入示例商品页\\"]").click()')
          const sampleUrl = await chrome.evaluate<string>('document.querySelector("input[aria-label=\\"伴随浏览器地址\\"]").value')
          expect(sampleUrl).toBe('https://www.amazon.de/dp/SYN0000101')
        } else if (meta.id === 'A12-offline-resilience') {
          await chrome.waitFor('document.querySelector("[data-offline-mode=\\"read-only\\"]") !== null && document.querySelector("[data-reconnect-countdown=\\"true\\"]") !== null && document.querySelector("[data-idempotency-lock=\\"true\\"]") !== null')
          const hasIdem = await chrome.evaluate<boolean>('document.body.innerText.includes("幂等键已锁定 · 重试不会重复扣费或重复提交") && document.querySelector("button[aria-label=\\"导出差异清单\\"]") !== null')
          expect(hasIdem).toBe(true)
        } else if (meta.id === '21-multi-expert-dag') {
          await chrome.waitFor('document.querySelector("[aria-label=\\"协作流程图\\"]") !== null && document.querySelector("button[aria-label=\\"返回对话\\"]") !== null && document.querySelector("[aria-label=\\"五阶段编排概览\\"]") !== null')
        } else if (meta.id === '48-48b-inbox-triage-and-channels') {
          await chrome.waitFor('document.querySelector(".inbox-decision-pane") !== null && document.body.innerText.includes("一句话决策点") && document.querySelector("[aria-label=\\"影响面对比条\\"]") !== null')
          await chrome.evaluate('document.querySelector("button[aria-label^=\\"批准并下一条 \\"]").click()')
          await chrome.waitFor('document.querySelector(".inbox-decision-pane")?.innerText.includes("复核德语五点卖点安全改写稿")')
          await chrome.evaluate('document.querySelector("button[aria-label=\\"渠道接入\\"]").click()')
          await chrome.waitFor('document.querySelector(".inbox-channels-drawer")?.textContent?.includes("~/Documents/Sage-Inbox") === true')
          const drawerStyle = await chrome.evaluate<{ width: number; radius: string; shadow: string; hasInboxPath: boolean }>(`(() => {
            const d = document.querySelector('.inbox-channels-drawer');
            const cs = getComputedStyle(d);
            return {
              width: Math.round(d.getBoundingClientRect().width),
              radius: cs.borderRadius,
              shadow: cs.boxShadow,
              hasInboxPath: d.textContent.includes('~/Documents/Sage-Inbox'),
            };
          })()`)
          expect(drawerStyle.width).toBeLessThanOrEqual(402)
          expect(drawerStyle.radius).toBe('0px')
          expect(drawerStyle.shadow).toBe('none')
          expect(drawerStyle.hasInboxPath).toBe(true)
        } else if (meta.id === '55b-excel-cell-diff') {
          await chrome.waitFor('document.querySelector("[data-surface=\\"55b\\"]") !== null && document.querySelector("[data-persist-verdict=\\"pending_verification\\"]") !== null')
          const diffCheck = await chrome.evaluate<{ hasOld: boolean; hasNew: boolean; hasRedline: boolean; hasFingerprint: boolean; noVisibleSha256: boolean }>(`(() => {
            const root = document.querySelector('[data-surface="55b"]');
            const txt = root ? root.innerText : '';
            const fp = document.querySelector('.excel-diff-fingerprint-s3');
            return {
              hasOld: document.querySelector('.excel-diff-cell-old') !== null,
              hasNew: document.querySelector('.excel-diff-cell-new') !== null,
              hasRedline: txt.includes('毛利率 / 保本 ROAS 业务红线核验条'),
              hasFingerprint: fp !== null && (fp.textContent || '').includes('文件校验指纹'),
              noVisibleSha256: !/\\bSHA-256\\b/i.test(txt),
            };
          })()`)
          expect(diffCheck).toEqual({ hasOld: true, hasNew: true, hasRedline: true, hasFingerprint: true, noVisibleSha256: true })
          await chrome.evaluate('document.querySelector("button[aria-label=\\"确认并写回本地文件\\"]").click()')
          await chrome.waitFor('document.querySelector("[data-persist-verdict=\\"verified\\"]") !== null')
        } else if (meta.id === '16c-workspace-undo-stack') {
          await chrome.waitFor('document.querySelector("section[aria-label=\\"撤销写回堆栈\\"] button[aria-label^=\\"预览写回差异 \\"]") !== null')
          await chrome.evaluate('document.querySelector("section[aria-label=\\"撤销写回堆栈\\"] button[aria-label^=\\"预览写回差异 \\"]").click()')
          await chrome.waitFor('document.querySelector(".ws-undo-diff")?.innerText.includes("316L")')
        }
      }

      // Inspector stepper checks (上一个剧本 / 下一个剧本)
      await chrome.navigate(`${harness.url}?scenario=streaming-chat&page=${encodeURIComponent('新任务')}&hud=open`)
      await chrome.evaluate('document.querySelector("button[aria-label=\\"下一个剧本\\"]").click()')
      await chrome.waitFor('document.querySelector(".sage-action-dock") !== null')
      await chrome.evaluate('document.querySelector("button[aria-label=\\"上一个剧本\\"]").click()')
      await chrome.waitFor('document.body.innerText.includes("SKU-DEMO-01")')

      expect(chrome.externalAttempts, 'unexpected external network calls').toEqual([])
      expect(chrome.httpErrors, 'unexpected >=400 HTTP responses').toEqual([])
      expect(chrome.networkFailures, 'unexpected network failures').toEqual([])
      expect(chrome.consoleErrors, 'console.error detected').toEqual([])
      expect(chrome.pageExceptions, 'uncaught pageerror detected').toEqual([])
    } finally {
      await chrome.close()
      await new Promise<void>((resolve) => {
        harness.server.close(() => resolve())
        harness.server.closeAllConnections?.()
      })
      rmSync(dirname(join(outDir, 'index.html')), { recursive: true, force: true })
    }
  }, 180_000)
})
