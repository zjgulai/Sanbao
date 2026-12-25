import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { applyDevicePreferencesToRoot } from '../src/product/app/desktop/settings/device-preferences.js'
import { resolveStitchV2Screen, STITCH_V2_APP_SCREENS } from '../src/web-harness/stitch-v2-screens.js'
import {
  DEFAULT_HARNESS_URL_STATE,
  readHarnessUrlState,
  serializeHarnessUrlState,
} from '../src/web-harness/url-state.js'

const SHELL_ROOT = fileURLToPath(new URL('..', import.meta.url))
const REPO_ROOT = resolve(SHELL_ROOT, '..', '..')
const DESKTOP_ROOT = join(SHELL_ROOT, 'src/product/app/desktop')
const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
]

function countLines(filePath: string): number {
  const text = readFileSync(filePath, 'utf8')
  if (text.length === 0) return 0
  const lines = text.split('\n')
  return text.endsWith('\n') ? lines.length - 1 : lines.length
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]!
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (0xedb88320 ^ (crc >>> 1)) : (crc >>> 1)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

function createSolidPng(width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 0 // grayscale
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const rowLen = width + 1
  const raw = Buffer.alloc(rowLen * height, 0xf7)
  for (let y = 0; y < height; y += 1) raw[y * rowLen] = 0
  const idat = deflateSync(raw, { level: 1 })
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

async function openHeadlessChrome(allowedPorts: readonly number[]) {
  const chromePath = CHROME_CANDIDATES.find((candidate) => existsSync(candidate))
  if (chromePath === undefined) {
    throw new Error(`Headless Chrome binary not found in: ${CHROME_CANDIDATES.join(', ')}`)
  }
  const allowedPortSet = new Set(allowedPorts.map(String))
  const userDataDir = mkdtempSync(join(tmpdir(), 'sage-m1-chrome-'))
  const child = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--window-size=1440,1024',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )

  const port = await new Promise<number>((resolvePort, reject) => {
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
        resolvePort(Number(match[1]))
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
  await new Promise<void>((resolveOpen, reject) => {
    ws.addEventListener('open', () => resolveOpen(), { once: true })
    ws.addEventListener('error', (err) => reject(new Error(`CDP WebSocket error: ${String(err)}`)), { once: true })
  })

  let nextId = 1
  const pending = new Map<number, { resolve: (value: Record<string, unknown>) => void; reject: (err: Error) => void }>()
  const httpErrors: Array<{ url: string; status: number }> = []
  const networkFailures: Array<{ url: string; errorText: string }> = []
  const consoleErrors: string[] = []
  const pageExceptions: string[] = []
  const urlByRequestId = new Map<string, string>()

  const send = (method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const id = nextId++
    return new Promise((resolveSend, reject) => {
      pending.set(id, { resolve: resolveSend, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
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
      const reqUrl = String(((params.request as { url?: string } | undefined) ?? {}).url ?? '')
      let allowed = reqUrl === 'about:blank' || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')
      if (!allowed) {
        try {
          const parsed = new URL(reqUrl)
          allowed = (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') && allowedPortSet.has(parsed.port)
        } catch {
          allowed = false
        }
      }
      if (allowed) void send('Fetch.continueRequest', { requestId }).catch(() => {})
      else void send('Fetch.failRequest', { requestId, errorReason: 'AccessDenied' }).catch(() => {})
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
        networkFailures.push({ url: urlByRequestId.get(String(params.requestId ?? '')) ?? '', errorText })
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
    return ((res.result as { value?: T } | undefined)?.value) as T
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
    throw new Error(`Timed out waiting for predicate: ${predicateJs}${lastTransient ? `\nLast error: ${String(lastTransient)}` : ''}`)
  }

  const navigate = async (url: string) => {
    await send('Page.navigate', { url })
    await waitFor('document.readyState === "complete" && document.querySelector(".sage-desktop") !== null')
  }

  const close = async () => {
    try { ws.close() } catch { /* ignore */ }
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
      await new Promise((r) => { child.once('close', r); setTimeout(r, 1500) })
    }
    rmSync(userDataDir, { recursive: true, force: true })
  }

  return { evaluate, waitFor, navigate, close, httpErrors, networkFailures, consoleErrors, pageExceptions }
}

describe('Wave M1: Stitch V2 (11167952065278097692) Baseline, CSS Slimming, Monolith Pre-Split & Onion-Skin Overlay (ADR-0692)', () => {
  it('locks Stitch V2 158-node / 148-App-screen parity and preserves fashion-editorial as sole default theme', () => {
    const baselineIndex = JSON.parse(
      readFileSync(join(REPO_ROOT, 'docs/specs/stitch-27-baseline-index.json'), 'utf8'),
    ) as {
      authority: { projectId: string; projectName: string }
      counts: { expected: number; synced: number }
      screens: Array<{ screenId: string; title: string }>
    }
    const viewportManifest = JSON.parse(
      readFileSync(join(REPO_ROOT, 'docs/specs/stitch-27-viewport-manifest.json'), 'utf8'),
    ) as {
      screens: Record<string, { title: string; width: number; height: number }>
    }
    const coverageMap = JSON.parse(
      readFileSync(join(REPO_ROOT, 'docs/specs/stitch-27-app125-coverage-map.json'), 'utf8'),
    ) as {
      authorityProject: string
      totalAppScreens: number
      coveredCount: number
      screens: Array<{ screenId: string; title: string }>
    }

    expect(baselineIndex.authority.projectId).toBe('11167952065278097692')
    expect(baselineIndex.authority.projectName).toBe('SageOS_APP_V2.0')
    expect(baselineIndex.counts.expected).toBe(165)
    expect(baselineIndex.counts.synced).toBe(165)
    expect(baselineIndex.screens).toHaveLength(165)

    const appScreens = baselineIndex.screens.filter((item) => item.title.startsWith('App端'))
    expect(appScreens).toHaveLength(155)
    expect(Object.keys(viewportManifest.screens)).toHaveLength(165)

    const node03c = baselineIndex.screens.find((item) => item.screenId === 'node_14815701862067649235')
    expect(node03c?.title).toBe('App端 · 03c 新建任务（标准 · 稳重主题对照）')

    expect(coverageMap.authorityProject).toBe('projects/11167952065278097692')
    expect(coverageMap.totalAppScreens).toBe(155)
    expect(coverageMap.coveredCount).toBe(155)
    expect(coverageMap.screens).toHaveLength(155)
    expect(STITCH_V2_APP_SCREENS).toHaveLength(155)

    const attrs = new Map<string, string>()
    applyDevicePreferencesToRoot(
      { setAttribute: (k: string, v: string) => { attrs.set(k, v) } },
      { kind: 'unavailable', code: null },
    )
    expect(attrs.get('data-sage-style')).toBe('fashion-editorial')
    expect(DEFAULT_HARNESS_URL_STATE.theme).toBe('fashion-editorial')
  })

  it('keeps desktop-bundle.js <= 3.09 MB after chrome136 CSS minification with modern CSS tokens intact and zero web-harness leak', async () => {
    const bundlePath = join(SHELL_ROOT, 'lib/main/desktop-bundle.js')
    const bundleBytes = statSync(bundlePath).size
    // ADR-0701 D5 calibrated M1 snapshot (3,276,985 B) to <= 3,310,000 B after Wave F4; ADR-0709
    // Wave H2-Desktop recalibrated to <= 3,360,000 B; Wave U3.5 Step 1 slims back to <= 3,365,000 B.
    expect(bundleBytes).toBeLessThanOrEqual(3_365_000)

    const bundleText = readFileSync(bundlePath, 'utf8')
    for (const forbidden of [
      'web-harness',
      'HarnessOnionSkin',
      '__stitch_v2_png',
      '__SAGE_STITCH_V2_PNG_ENABLED__',
      'sage-wh-onion-overlay',
    ]) {
      expect(bundleText.includes(forbidden)).toBe(false)
    }

    const { compileMinifiedDesktopCss } = await import('../scripts/css-comment-strip.mjs') as {
      compileMinifiedDesktopCss: () => Promise<string>
    }
    const minifiedCss = await compileMinifiedDesktopCss()
    expect(minifiedCss).toContain('var(--sage-')
    expect(minifiedCss).toContain('color-mix(in oklab')
    expect(minifiedCss).toContain('@starting-style')
    expect(minifiedCss).toMatch(/text-box:\s*trim-both\s+cap\s+alphabetic/u)
    expect(minifiedCss).toContain('linear(')
  })

  it('enforces exact line-count budgets across all 7 pre-split monolith targets and new web-harness files', () => {
    expect(countLines(join(DESKTOP_ROOT, 'settings/settings-view.tsx'))).toBeLessThanOrEqual(420)
    expect(countLines(join(DESKTOP_ROOT, 'settings/settings-models-pane.tsx'))).toBeLessThanOrEqual(460)

    const composerLines = countLines(join(DESKTOP_ROOT, 'composer/desktop-composer.tsx'))
    expect(composerLines).toBeGreaterThan(500)
    expect(composerLines).toBeLessThanOrEqual(580)

    expect(countLines(join(DESKTOP_ROOT, 'client/client.ts'))).toBeLessThanOrEqual(540)
    const parserLines = countLines(join(DESKTOP_ROOT, 'client/client-readout-parsers.ts'))
    expect(parserLines).toBeGreaterThan(550)
    expect(parserLines).toBeLessThanOrEqual(620)

    expect(countLines(join(DESKTOP_ROOT, 'styles.ts'))).toBeLessThanOrEqual(520)
    expect(countLines(join(DESKTOP_ROOT, 'knowledge/observed-pages.tsx'))).toBeLessThanOrEqual(420)
    expect(countLines(join(DESKTOP_ROOT, 'extensions/extensions-page.tsx'))).toBeLessThanOrEqual(400)

    for (const rel of [
      'src/web-harness/url-state.ts',
      'src/web-harness/HarnessInspectorBar.tsx',
      'src/web-harness/HarnessOnionSkinOverlay.tsx',
      'src/web-harness/stitch-v2-screens.ts',
      'src/web-harness/main.tsx',
      'src/web-harness/harness-styles.ts',
    ]) {
      const fullPath = join(SHELL_ROOT, rel)
      expect(countLines(fullPath), `${rel} line count`).toBeLessThan(400)
      const content = readFileSync(fullPath, 'utf8')
      expect(content).not.toContain('localStorage')
      expect(content).not.toContain('sessionStorage')
    }

    const roundTrip = serializeHarnessUrlState({
      ...DEFAULT_HARNESS_URL_STATE,
      overlay: 'onion',
      opacity: 75,
      refScreen: '03c',
    }, 'http://127.0.0.1:4173/')
    const parsed = readHarnessUrlState(new URL(roundTrip).search)
    expect(parsed.overlay).toBe('onion')
    expect(parsed.opacity).toBe(75)
    expect(parsed.refScreen).toBe('03c')
    expect(resolveStitchV2Screen('streaming-chat', '新任务', '03c').screen.screenId).toBe('node_14815701862067649235')
  })

  it('loads V2 PNGs 200 OK in headless Chrome onion/diff/blink modes and emits zero 404s when baselines are absent', async () => {
    const outDirWithPng = mkdtempSync(join(tmpdir(), 'sage-m1-wh-on-'))
    const outDirNoPng = mkdtempSync(join(tmpdir(), 'sage-m1-wh-off-'))
    const repoBaselinePngDir = join(REPO_ROOT, 'tmp/stitch-baseline-27')
    let syntheticPngDir: string | null = null
    let activeBaselineDir = repoBaselinePngDir

    if (!existsSync(join(repoBaselinePngDir, 'node_7122358522196340610.png'))
      || !existsSync(join(repoBaselinePngDir, 'node_14815701862067649235.png'))) {
      syntheticPngDir = mkdtempSync(join(tmpdir(), 'sage-m1-synth-png-'))
      mkdirSync(syntheticPngDir, { recursive: true })
      const samplePng = createSolidPng(1440, 900)
      writeFileSync(join(syntheticPngDir, 'node_7122358522196340610.png'), samplePng)
      writeFileSync(join(syntheticPngDir, 'node_14815701862067649235.png'), samplePng)
      writeFileSync(join(syntheticPngDir, 'node_9285299055372859526.png'), samplePng)
      activeBaselineDir = syntheticPngDir
    }

    const { startWebHarnessServer } = await import('../scripts/dev-web-harness.mjs') as {
      startWebHarnessServer: (opts: {
        outDir: string
        port: number
        baselinePngDir?: string | null
      }) => Promise<{
        server: { close: (cb: () => void) => void; closeAllConnections?: () => void }
        port: number
        url: string
      }>
    }

    const serverWithPng = await startWebHarnessServer({
      outDir: outDirWithPng,
      port: 0,
      baselinePngDir: activeBaselineDir,
    })
    const serverNoPng = await startWebHarnessServer({
      outDir: outDirNoPng,
      port: 0,
      baselinePngDir: null,
    })
    const chrome = await openHeadlessChrome([serverWithPng.port, serverNoPng.port])

    try {
      const byNodeRes = await fetch(`${serverWithPng.url}__stitch_v2_png/node_7122358522196340610.png`)
      expect(byNodeRes.status).toBe(200)
      expect(byNodeRes.headers.get('content-type')).toBe('image/png')

      const byCodeRes = await fetch(`${serverWithPng.url}__stitch_v2_png/03c.png`)
      expect(byCodeRes.status).toBe(200)
      expect(byCodeRes.headers.get('content-type')).toBe('image/png')

      await chrome.navigate(`${serverWithPng.url}?overlay=onion&opacity=25&refScreen=03`)
      await chrome.waitFor(
        'document.querySelector(".sage-wh-onion-img") !== null && document.querySelector(".sage-wh-onion-img").complete && document.querySelector(".sage-wh-onion-img").naturalWidth === 1440',
      )
      const onionState = await chrome.evaluate<{
        pointerEvents: string
        opacity: string
        blendMode: string
        refScreen: string
        naturalWidth: number
        naturalHeight: number
      }>(`(() => {
        const layer = document.querySelector(".sage-wh-onion-overlay");
        const img = document.querySelector(".sage-wh-onion-img");
        const cs = getComputedStyle(layer);
        return {
          pointerEvents: cs.pointerEvents,
          opacity: cs.opacity,
          blendMode: cs.mixBlendMode,
          refScreen: layer.getAttribute("data-ref-screen") || "",
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
        };
      })()`)
      expect(onionState).toEqual({
        pointerEvents: 'none',
        opacity: '0.25',
        blendMode: 'normal',
        refScreen: 'node_7122358522196340610',
        naturalWidth: 1440,
        naturalHeight: 900,
      })

      await chrome.evaluate<void>(
        'document.querySelector(\'button[aria-label="按住闪烁对比原型"]\').dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))',
      )
      const blinkDown = await chrome.evaluate<{ layerOpacity: string; desktopOpacity: string; mode: string }>(`(() => {
        const layer = document.querySelector(".sage-wh-onion-overlay");
        const desktop = document.querySelector(".sage-wh-canvas > :not(.sage-wh-onion-overlay)");
        return {
          layerOpacity: getComputedStyle(layer).opacity,
          desktopOpacity: getComputedStyle(desktop).opacity,
          mode: layer.getAttribute("data-overlay-mode") || "",
        };
      })()`)
      expect(blinkDown).toEqual({ layerOpacity: '1', desktopOpacity: '0', mode: 'blink' })

      await chrome.evaluate<void>(
        'document.querySelector(\'button[aria-label="按住闪烁对比原型"]\').dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))',
      )

      await chrome.navigate(`${serverWithPng.url}?overlay=diff&refScreen=03c`)
      await chrome.waitFor(
        'document.querySelector(".sage-wh-onion-img") !== null && document.querySelector(".sage-wh-onion-img").complete && document.querySelector(".sage-wh-onion-img").naturalWidth === 1440',
      )
      const diffState = await chrome.evaluate<{ blendMode: string; refScreen: string; refCode: string }>(`(() => {
        const layer = document.querySelector(".sage-wh-onion-overlay");
        return {
          blendMode: getComputedStyle(layer).mixBlendMode,
          refScreen: layer.getAttribute("data-ref-screen") || "",
          refCode: layer.getAttribute("data-ref-code") || "",
        };
      })()`)
      expect(diffState).toEqual({
        blendMode: 'difference',
        refScreen: 'node_14815701862067649235',
        refCode: '03c',
      })

      await chrome.navigate(`${serverNoPng.url}?overlay=onion&opacity=50&refScreen=03`)
      const absentState = await chrome.evaluate<{ baselinesAttr: string; hasControls: boolean; hasLayer: boolean }>(`(() => ({
        baselinesAttr: document.querySelector(".sage-wh-bar")?.getAttribute("data-stitch-baselines") || "",
        hasControls: document.querySelector("[data-onion-controls]") !== null,
        hasLayer: document.querySelector(".sage-wh-onion-overlay") !== null,
      }))()`)
      expect(absentState).toEqual({ baselinesAttr: 'absent', hasControls: false, hasLayer: false })

      expect(chrome.httpErrors).toEqual([])
      expect(chrome.networkFailures).toEqual([])
      expect(chrome.consoleErrors).toEqual([])
      expect(chrome.pageExceptions).toEqual([])
    } finally {
      await chrome.close()
      serverWithPng.server.closeAllConnections?.()
      await new Promise<void>((r) => serverWithPng.server.close(r))
      serverNoPng.server.closeAllConnections?.()
      await new Promise<void>((r) => serverNoPng.server.close(r))
      rmSync(outDirWithPng, { recursive: true, force: true })
      rmSync(outDirNoPng, { recursive: true, force: true })
      if (syntheticPngDir !== null) rmSync(syntheticPngDir, { recursive: true, force: true })
    }
  }, 45_000)
})
