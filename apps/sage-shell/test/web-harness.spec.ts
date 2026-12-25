import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { classifyBootstrapState } from '../src/product/app/desktop/client/client-bootstrap.js'
import { classifyDesktopState } from '../src/product/app/desktop/client/client.js'
import { classifyExtensionsRead, classifyPluginCatalogRead } from '../src/product/app/desktop/extensions/extensions-controller.js'
import { classifyDevicePreferences } from '../src/product/app/desktop/settings/device-preferences.js'
import { classifyModelRoutesList } from '../src/product/app/desktop/settings/model-routes.js'
import { classifySettingsRead } from '../src/product/app/desktop/settings/settings-controller.js'
import { createHarnessFixtureStore } from '../src/web-harness/harness-fixtures.js'
import { HARNESS_SCENARIOS, createScenarioSseResponse } from '../src/web-harness/harness-sse-scenarios.js'
import {
  DEFAULT_HARNESS_URL_STATE,
  HARNESS_THEMES,
  readHarnessUrlState,
  serializeHarnessUrlState,
} from '../src/web-harness/url-state.js'

const SHELL_ROOT = fileURLToPath(new URL('..', import.meta.url))
const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
]

function listFilesRecursive(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listFilesRecursive(full))
    else out.push(full)
  }
  return out
}

interface CdpSession {
  send: (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>
  evaluate: <T = unknown>(expression: string) => Promise<T>
  waitFor: (predicateJs: string, timeoutMs?: number) => Promise<void>
  navigate: (url: string) => Promise<void>
  reload: () => Promise<void>
  close: () => Promise<void>
  readonly externalAttempts: string[]
  readonly httpErrors: Array<{ url: string; status: number }>
  readonly networkFailures: Array<{ url: string; errorText: string }>
  readonly consoleErrors: string[]
  readonly pageExceptions: string[]
}

async function openHeadlessChrome(allowedPort: number): Promise<CdpSession> {
  const chromePath = CHROME_CANDIDATES.find((candidate) => existsSync(candidate))
  if (chromePath === undefined) {
    throw new Error(`Headless Chrome binary not found in: ${CHROME_CANDIDATES.join(', ')}`)
  }
  const userDataDir = mkdtempSync(join(tmpdir(), 'sage-wh-chrome-'))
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

  const targetsResp = await fetch(`http://127.0.0.1:${String(port)}/json/list`)
  const targets = await targetsResp.json() as Array<{ type?: string; webSocketDebuggerUrl?: string }>
  const pageTarget = targets.find((t) => t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string')
  if (pageTarget?.webSocketDebuggerUrl === undefined) {
    child.kill('SIGKILL')
    rmSync(userDataDir, { recursive: true, force: true })
    throw new Error('Failed to locate headless Chrome page target WebSocket URL')
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl)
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
      await new Promise((r) => setTimeout(r, 40))
    }
    const snapshot = await evaluate<string>('document.body ? document.body.innerText.slice(0, 400) : ""').catch(() => '')
    throw new Error(`Timed out waiting for predicate: ${predicateJs}${lastTransient ? `\nLast error: ${String(lastTransient)}` : ''}\nBody preview: ${snapshot}`)
  }

  const navigate = async (url: string) => {
    await send('Page.navigate', { url })
    await waitFor('document.readyState === "complete" && document.querySelector(".sage-desktop") !== null')
  }

  const reload = async () => {
    await send('Page.reload', { ignoreCache: true })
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

  return { send, evaluate, waitFor, navigate, reload, close, externalAttempts, httpErrors, networkFailures, consoleErrors, pageExceptions }
}

describe('Zero-Fork Web Harness (ADR-0689)', () => {
  it('keeps Electron desktop-bundle.js free of web-harness code and emits self-contained assets without .map files', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'sage-wh-build-'))
    try {
      const { buildWebHarness } = await import('../scripts/build-web-harness.mjs') as {
        buildWebHarness: (opts: { outDir: string }) => Promise<{
          outDir: string
          bundleBytes: number
          htmlBytes: number
          fontCount: number
          themedAvatarCount: number
          fallbackAvatarCount: number
          totalFiles: number
        }>
      }
      const summary = await buildWebHarness({ outDir })
      expect(summary.fontCount).toBe(7)
      expect(summary.themedAvatarCount).toBe(265)
      expect(summary.fallbackAvatarCount).toBe(53)
      expect(summary.bundleBytes).toBeGreaterThan(100_000)

      const html = readFileSync(join(outDir, 'index.html'), 'utf8')
      expect(html).toContain('url(./assets/fonts/manrope-var.woff2)')
      expect(html).toContain('url(./assets/fonts/noto-sans-sc-600.woff2)')
      expect(html).not.toContain('url(/assets/fonts/')

      const files = listFilesRecursive(outDir)
      expect(files.some((f) => f.endsWith('.map'))).toBe(false)
      expect(files.length).toBe(summary.totalFiles)

      const bundlePath = join(SHELL_ROOT, 'lib/main/desktop-bundle.js')
      expect(statSync(bundlePath).size).toBeLessThanOrEqual(3_600_000)
      const bundleText = readFileSync(bundlePath, 'utf8')
      for (const forbidden of ['web-harness', 'HarnessInspectorBar', 'sage-wh-bar', 'harness-transport']) {
        expect(bundleText.includes(forbidden)).toBe(false)
      }
    } finally {
      rmSync(outDir, { recursive: true, force: true })
    }
  }, 30_000)

  it('keeps URL state round-trip, zero localStorage, valid wire contracts across all 9 scenarios, and clean SSE abort', async () => {
    const srcFiles = listFilesRecursive(join(SHELL_ROOT, 'src/web-harness'))
    for (const file of srcFiles) {
      const content = readFileSync(file, 'utf8')
      expect(content).not.toContain('localStorage')
      expect(content).not.toContain('sessionStorage')
    }

    const roundTrip = serializeHarnessUrlState({
      ...DEFAULT_HARNESS_URL_STATE,
      mode: 'live',
      apiOrigin: 'http://127.0.0.1:9464',
      theme: 'sharp-electric',
      colorMode: 'dark',
      scale: 'large',
      viewport: '1024x840',
      page: '专家',
      scenario: 'a08d-market-insights-evidence',
      hud: 'hidden',
    }, 'http://127.0.0.1:4173/internal/app-crowdtest/')
    const parsed = readHarnessUrlState(new URL(roundTrip).search)
    expect(parsed.mode).toBe('live')
    expect(parsed.apiOrigin).toBe('http://127.0.0.1:9464')
    expect(parsed.theme).toBe('sharp-electric')
    expect(parsed.colorMode).toBe('dark')
    expect(parsed.scale).toBe('large')
    expect(parsed.viewport).toBe('1024x840')
    expect(parsed.page).toBe('专家')
    expect(parsed.scenario).toBe('a08d-market-insights-evidence')
    expect(parsed.hud).toBe('hidden')

    const sanitized = readHarnessUrlState('?mode=live&apiOrigin=https://evil.example.com')
    expect(sanitized.apiOrigin).toBe('')

    const store = createHarnessFixtureStore({ initialState: DEFAULT_HARNESS_URL_STATE })
    const bootRes = await store.handleRequest(new URL('http://127.0.0.1/.sage/bootstrap'), { method: 'GET', body: null })
    expect(classifyBootstrapState(await bootRes.json())).toEqual({
      kind: 'read',
      state: {
        auth: 'signed-in',
        density: 'comfortable',
        identityFailure: null,
        runtime: 'ready',
        theme: 'light',
        trialActive: false,
      },
    })

    const prefRes = await store.handleRequest(new URL('http://127.0.0.1/.sage/device-preferences'), { method: 'GET', body: null })
    expect(classifyDevicePreferences(await prefRes.json()).kind).toBe('read')

    const settingsRes = await store.handleRequest(new URL('http://127.0.0.1/.sage/settings'), { method: 'GET', body: null })
    expect(classifySettingsRead(await settingsRes.json()).kind).toBe('read')

    const extRes = await store.handleRequest(new URL('http://127.0.0.1/.sage/extensions'), { method: 'GET', body: null })
    expect(classifyExtensionsRead(await extRes.json()).kind).toBe('read')

    const catalogRes = await store.handleRequest(new URL('http://127.0.0.1/.sage/extensions/catalog'), { method: 'GET', body: null })
    expect(classifyPluginCatalogRead(await catalogRes.json()).kind).toBe('read')

    const routesRes = await store.handleRequest(
      new URL('http://127.0.0.1/.sage/model-config'),
      { method: 'POST', body: { action: 'list' } },
    )
    expect(classifyModelRoutesList(await routesRes.json()).kind).toBe('read')

    for (const meta of HARNESS_SCENARIOS) {
      store.syncState({ ...DEFAULT_HARNESS_URL_STATE, scenario: meta.id, page: meta.defaultPage })
      const stateRes = await store.handleRequest(new URL('http://127.0.0.1/.sage/state'), { method: 'GET', body: null })
      const read = classifyDesktopState(await stateRes.json())
      expect(read.kind).toBe('read')
      if (meta.id === 's83-honest-errors' && read.kind === 'read') {
        expect(read.session.streamBroken).toBe(true)
        expect(read.session.lastTurnEnd).toBe('error')
        expect(read.session.replyError?.code).toBe('upstream-connection-lost')
      }
    }

    const abortController = new AbortController()
    const sseRes = createScenarioSseResponse('streaming-chat', abortController.signal)
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream')
    const reader = sseRes.body?.getReader()
    expect(reader).toBeDefined()
    const firstChunk = await reader!.read()
    expect(firstChunk.done).toBe(false)
    abortController.abort()
    await expect(reader!.read()).resolves.toMatchObject({ done: true })
  })

  it('passes real headless Chrome 10-surface, subpath asset, SSE replay, safety card, A20c drawer, and loopback proxy checks', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'sage-wh-e2e-'))
    const liveOriginServer = createServer((req, res) => {
      if ((req.url ?? '').startsWith('/.sage/bootstrap')) {
        res.statusCode = 200
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ proxied: true, host: '127.0.0.1-live-target' }))
        return
      }
      res.statusCode = 404
      res.end('not found')
    })

    await new Promise<void>((resolve) => liveOriginServer.listen(0, '127.0.0.1', resolve))
    const liveAddr = liveOriginServer.address()
    const livePort = typeof liveAddr === 'object' && liveAddr !== null ? liveAddr.port : 0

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
      apiOrigin: `http://127.0.0.1:${String(livePort)}`,
    })
    const chrome = await openHeadlessChrome(harness.port)

    try {
      const proxyRes = await fetch(`http://127.0.0.1:${String(harness.port)}/internal/app-crowdtest/_live_proxy/.sage/bootstrap`)
      expect(proxyRes.status).toBe(200)
      expect(await proxyRes.json()).toEqual({ proxied: true, host: '127.0.0.1-live-target' })

      for (const theme of HARNESS_THEMES) {
        const bgByMode: Record<string, string> = {}
        for (const colorMode of ['light', 'dark'] as const) {
          await chrome.navigate(`${harness.url}?theme=${theme.id}&colorMode=${colorMode}&hud=open`)
          const readback = await chrome.evaluate<{
            style: string
            effective: string
            bg: string
            bar: boolean
          }>(`(() => ({
            style: document.documentElement.dataset.sageStyle || "",
            effective: document.documentElement.dataset.sageThemeEffective || "",
            bg: getComputedStyle(document.body).backgroundColor,
            bar: document.querySelector(".sage-wh-bar") !== null,
          }))()`)
          expect(readback.style).toBe(theme.id)
          expect(readback.effective).toBe(colorMode)
          expect(readback.bar).toBe(true)
          bgByMode[colorMode] = readback.bg
        }
        expect(bgByMode.light).not.toBe(bgByMode.dark)
      }

      await chrome.navigate(`${harness.url}?theme=fashion-editorial&colorMode=light&page=${encodeURIComponent('专家')}`)
      await chrome.waitFor('document.querySelectorAll("img").length > 0 && Array.from(document.querySelectorAll("img")).every((img) => img.complete && img.naturalWidth > 0)')
      const loadedAssets = await chrome.evaluate<{ fontCount: number; imgCount: number; sampleSrc: string }>(`(async () => {
        await document.fonts.ready;
        const imgs = Array.from(document.querySelectorAll("img"));
        return {
          fontCount: Array.from(document.fonts).filter((f) => f.status === "loaded").length,
          imgCount: imgs.length,
          sampleSrc: imgs[0] ? imgs[0].getAttribute("src") || "" : "",
        };
      })()`)
      expect(loadedAssets.fontCount).toBeGreaterThan(0)
      expect(loadedAssets.imgCount).toBeGreaterThan(0)
      expect(loadedAssets.sampleSrc).toContain('./assets/')

      await chrome.navigate(`${harness.url}?scenario=streaming-chat`)
      await chrome.evaluate<void>('document.querySelector(".sage-wh-bar button")?.click?.()')
      await chrome.waitFor('document.body.innerText.includes("26.40%") && document.body.innerText.includes("3.79")')

      await chrome.navigate(`${harness.url}?scenario=a08b-link-fuse-fallback`)
      await chrome.waitFor('document.body.innerText.includes("未知结构降级校验（UI-T14）") && document.body.innerText.includes("保存优化方案（待核定）")')
      const appLinks = await chrome.evaluate<number>('document.querySelectorAll("a[href^=\\"app://\\"]").length')
      expect(appLinks).toBe(0)

      await chrome.navigate(`${harness.url}?scenario=a08c-missing-spend-roi-fuse`)
      await chrome.waitFor('document.querySelector(".commerce-diagnostics-card") !== null && document.body.innerText.includes("部分数据源未接入")')
      const a08cMetrics = await chrome.evaluate<{ titlePresent: boolean; adSpend: string; roas: string }>(`(() => ({
        titlePresent: document.body.innerText.includes("独立站经营诊断"),
        adSpend: (document.querySelector('[data-metric-key="adSpend"][data-metric-state="missing"] .commerce-metric-value')?.textContent || "").trim(),
        roas: (document.querySelector('[data-metric-key="roas"][data-metric-state="missing"] .commerce-metric-value')?.textContent || "").trim(),
      }))()`)
      expect(a08cMetrics).toEqual({ titlePresent: true, adSpend: '-', roas: '-' })

      await chrome.navigate(`${harness.url}?scenario=a08d-market-insights-evidence`)
      await chrome.waitFor('document.body.innerText.includes("渠道 A（商超独立站）") && document.body.innerText.includes("渠道 B（高周转电商站）")')

      await chrome.navigate(`${harness.url}?scenario=s23-content-review-partial`)
      await chrome.waitFor('document.body.innerText.includes("已检查范围内未发现")')
      const reviewText = await chrome.evaluate<string>('document.body.innerText')
      expect(reviewText).not.toContain('审核通过')

      await chrome.navigate(`${harness.url}?scenario=a20c-store-access-plan&scale=large`)
      await chrome.waitFor('document.body.innerText.includes("Store 接入计划核验与装配确认单") && document.body.innerText.includes("AP-20261219-DEMO1") && document.querySelector(\'button[aria-label="确认执行装配"]\') !== null')
      await chrome.evaluate<void>('document.querySelector(\'button[aria-label="确认执行装配"]\').click()')
      await chrome.waitFor('document.body.innerText.includes("部分阻塞（安全锁定）")')
      await chrome.reload()
      await chrome.waitFor('document.body.innerText.includes("AP-20261219-DEMO1")')
      expect(await chrome.evaluate<string>('document.documentElement.dataset.sageTextScale || ""')).toBe('large')

      await chrome.navigate(`${harness.url}?scenario=s83-honest-errors`)
      await chrome.waitFor('document.querySelector(\'[data-offline-mode="read-only"]\') !== null && document.body.innerText.includes("连接中断 · 本地只读") && document.body.innerText.includes("已完成欧洲 3 仓前序检查")')

      await chrome.navigate(`${harness.url}?scenario=01b-startup-gate`)
      await chrome.waitFor('document.querySelector(\'[data-startup-gate="01b"]\') !== null && document.body.innerText.includes("确认认领此目录")')

      await chrome.navigate(`${harness.url}?scenario=03b-credential-guide`)
      await chrome.waitFor('document.querySelector(\'[aria-label="模型密钥配置引导"]\') !== null && document.body.innerText.includes("未配置可用模型")')

      await chrome.navigate(`${harness.url}?scenario=a08f-calculators-pass-and-abstain`)
      await chrome.waitFor('document.querySelector(".det-calc-card") !== null && document.querySelector(".det-calc-abstain") !== null && document.body.innerText.includes("calc-margin-roas-v1.0.0")')

      await chrome.navigate(`${harness.url}?scenario=a08e-compliance-gate`)
      await chrome.waitFor('document.querySelector(".content-review-card") !== null && document.body.innerText.includes("德国 UWG 不正当竞争法")')

      await chrome.navigate(`${harness.url}?scenario=a17-a18-connectors-4states`)
      await chrome.waitFor('document.querySelector(\'[role="tab"][aria-label="连接器"]\') !== null')
      await chrome.evaluate<void>('document.querySelector(\'[role="tab"][aria-label="连接器"]\').click()')
      await chrome.waitFor('document.body.innerText.includes("Amazon 德国店铺授权连接器") && document.body.innerText.includes("社媒与消息")')

      await chrome.navigate(`${harness.url}?scenario=39b-external-kb-6layer`)
      await chrome.waitFor('document.body.innerText.includes("Sage 知识包（官方只读）")')

      await chrome.navigate(`${harness.url}?scenario=56-58-automation-3way`)
      await chrome.waitFor('document.body.innerText.includes("德站月度评论与退货巡检")')

      await chrome.navigate(`${harness.url}?scenario=81-enterprise-offboarding`)
      await chrome.waitFor('document.querySelector(\'[aria-label="成员离职与资产交接核对清单"]\') !== null && document.body.innerText.includes("前往官网企业控制台办理交接")')
      const overflowCheck = await chrome.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth + 1')
      expect(overflowCheck).toBe(true)

      expect(chrome.externalAttempts).toEqual([])
      expect(chrome.httpErrors).toEqual([])
      expect(chrome.networkFailures).toEqual([])
      expect(chrome.consoleErrors).toEqual([])
      expect(chrome.pageExceptions).toEqual([])
    } finally {
      await chrome.close()
      harness.server.closeAllConnections?.()
      await new Promise<void>((resolve) => harness.server.close(resolve))
      liveOriginServer.closeAllConnections?.()
      await new Promise<void>((resolve) => liveOriginServer.close(resolve))
      rmSync(outDir, { recursive: true, force: true })
    }
  }, 60_000)
})
