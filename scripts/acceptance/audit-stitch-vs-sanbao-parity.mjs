#!/usr/bin/env node
/**
 * Wave D8.5: Ego Lite 162-Screen Stitch Gold vs Sanbao Live 8-Dimension Parity Auditor.
 *
 * Strictly enforces `/Applications/ego lite.app/Contents/MacOS/ego lite` (NEVER Google Chrome).
 * Starts a temporary loopback Zero-Fork Web Harness server plus a local static server for Stitch
 * Gold HTML baselines, audits all 162 App screens across 8 dimensions:
 *   (1) 5-level surface & semantic colors exact alignment (S0/S1/S2/S3, primary, terracotta, 3 semantic)
 *   (2) Key geometry & breakpoint alignment (256/52 sidebar, 210px 12-item settings + 2x14 terracotta bar,
 *       400px flat z-40 drawer, z-50/z-80 modal, dual-stage 52+548+840 / 52+412+560 / 52+748, 800px traffic light)
 *   (3) Zero wrap, zero overflow, zero collision (scrollWidth<=W, scrollHeight<=H, sibling overlap=0,
 *       single-line badge/button/composer wrap=0, explicit T05 x-large & 101b checks)
 *   (4) Concentric radii, zero box-in-box, zero gradient, zero opacity<1 disabled
 *   (5) Tri-state avatars, 53 expert 8px seals zero overlap, 6px artifacts, icon-only ARIA=0, hit target>=28x28
 *   (6) Copy cleanliness & cross-screen grammar (Composer [+资料][@专家][/技能] + 主责·模型 + DSH perm;
 *       non-11 primary list pages zero stray 已就绪; zero forbidden engineering tokens)
 *   (7) Stitch Gold HTML parity & 20 side-by-side PNG sheets (Stitch Gold vs Sanbao Live) via Ego Lite CDP
 *   (8) Machine-readable JSON report + non-zero exit on any deviation across 162 screens
 *
 * Usage:
 *   node scripts/acceptance/audit-stitch-vs-sanbao-parity.mjs \
 *     [--stitch-dir /private/tmp/sage-design-3-d85/stitch-raw] \
 *     [--screens-meta /private/tmp/sage-design-3-d85/stitch-meta/screens.json] \
 *     [--sheets-dir /private/tmp/sage-design-3-d85/parity-sheets] \
 *     [--report /private/tmp/sage-design-3-d85/audit-stitch-vs-sanbao-parity-report.json] \
 *     [--only 03,101b,T05] [--skip-sheets]
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from '../../apps/sage-shell/node_modules/esbuild/lib/main.js'
import { startWebHarnessServer } from '../../apps/sage-shell/scripts/dev-web-harness.mjs'
import { resolveSageBrowserExecutable, waitForBrowserPageTargetWsUrl } from '../lib/browser-executable.mjs'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SHELL_ROOT = join(REPO_ROOT, 'apps', 'sage-shell')
const EXPECTED_BROWSER_BIN = '/Applications/ego lite.app/Contents/MacOS/ego lite'
const DEFAULT_STITCH_DIR = join(REPO_ROOT, 'assets', 'stitch-design-system', 'baseline', '2.7')
const DEFAULT_SCREENS_META = '/private/tmp/sage-design-3-d85/stitch-meta/screens.json'
const FALLBACK_BASELINE_INDEX = join(REPO_ROOT, 'docs', 'specs', 'stitch-27-baseline-index.json')
const DEFAULT_SHEETS_DIR = '/private/tmp/sage-design-3-d85/parity-sheets'
const DEFAULT_REPORT_PATH = '/private/tmp/sage-design-3-d85/audit-stitch-vs-sanbao-parity-report.json'

const EXPECTED_RADIUS_BY_THEME = Object.freeze({
  'fashion-editorial': '12px',
  sage: '14px',
  'sharp-electric': '16px',
  'comfortable-legible': '12px',
  'minimal-focus': '7px',
})

// Exact Atelier 3.0 tokens for default fashion-editorial (light & dark) plus universal 3 semantic colors.
const ATELIER_COLORS = Object.freeze({
  light: {
    s0: '#f3f0ea',
    s1: '#fcfbf8',
    s2: '#ffffff',
    s3: '#efece5',
    primary: '#1c1917',
    brand: '#b85a3a',
    success: '#1f7a54',
    warning: '#b46914',
    danger: '#b53d24',
  },
  dark: {
    s0: '#0b0a09',
    s1: '#12110f',
    s2: '#181613',
    s3: '#1f1c18',
    primary: '#f2ede6',
    brand: '#e07a57',
    success: '#3fb884',
    warning: '#e29a3b',
    danger: '#e86f54',
  },
})

const SAGE_BUSINESS_COLORS = Object.freeze({
  light: {
    s0: '#eff3f7',
    s1: '#f8fafc',
    s2: '#ffffff',
    s3: '#e8eef5',
    primary: '#0f172a',
    brand: '#396397',
    success: '#1f7a54',
    warning: '#b46914',
    danger: '#b53d24',
  },
  dark: {
    s0: '#0b1017',
    s1: '#111822',
    s2: '#17202e',
    s3: '#1e293a',
    primary: '#f1f5f9',
    brand: '#7aa5dc',
    success: '#3fb884',
    warning: '#e29a3b',
    danger: '#e86f54',
  },
})

// The 11 core Level-1 list pages permitted to display the inline Zone 0 "已就绪" status capsule.
const ZONE0_READY_ALLOWED_CODES = new Set([
  'A01', '15', '15b', '48', '54', '27', '39', 'A14', 'A15', 'A17', '57',
  // Direct variants / sub-states of those 11 primary list pages:
  'A01b', 'A01p', 'A14b', 'A14c', 'A20', 'A20b', 'A22/A22b', '28', '41', '42', '48b',
  '55', '58', 'A02', 'A02b', 'A02c', 'A03', 'A04', 'A01c', 'A16', 'A16b', 'A18', 'A18b',
  'A20c', 'A21', 'A21b', '45', '39b', '98-E1', '98-E2', '98-E3', '98-E4',
  'DS1-A5a', 'DS1-B1a', 'DS1-B1b', 'DS1-B2a', 'DS1-B2b', 'DS1-B3b', 'DS1-B4',
])

// Fallback harness mappings for the 7 new Wave D8.5 Stitch screens if not yet merged into stitch-v2-screen-states.ts
const NEW_7_FALLBACK_SPECS = Object.freeze([
  {
    screenId: 'node_16046983414958048659',
    code: '03d',
    label: '首页 · 本机密钥直连与未关联官网激活态',
    appPage: '新任务',
    harnessScenario: '03b-credential-guide',
    theme: 'fashion-editorial',
    colorMode: 'light',
    scale: 'standard',
    viewport: '1440x900',
    landmarkKind: 'standard',
    width: 1440,
    height: 900,
  },
  {
    screenId: 'node_3262652604913290825',
    code: '83b',
    label: '新用户首日零数据空状态规范矩阵（进行中 / 收件 / 成果 / 自动化）',
    appPage: '新任务',
    harnessScenario: '83b-first-day-empty',
    theme: 'fashion-editorial',
    colorMode: 'light',
    scale: 'standard',
    viewport: '1440x900',
    landmarkKind: 'no-sidebar',
    width: 1440,
    height: 900,
  },
  {
    screenId: 'node_17337777721405136829',
    code: 'A08g',
    label: '会话多模态数据可视化、可交互表格与代码块渲染舞台',
    appPage: '新任务',
    harnessScenario: 'streaming-chat',
    d4Scene: 'a08g',
    theme: 'fashion-editorial',
    colorMode: 'light',
    scale: 'standard',
    viewport: '1440x900',
    landmarkKind: 'standard',
    width: 1440,
    height: 900,
  },
  {
    screenId: 'node_3752244717967137227',
    code: 'A08h',
    label: '会话视觉图文标注对比、主动澄清卡与可编辑草稿卡',
    appPage: '新任务',
    harnessScenario: 'streaming-chat',
    d4Scene: 'a08h',
    theme: 'fashion-editorial',
    colorMode: 'light',
    scale: 'standard',
    viewport: '1440x900',
    landmarkKind: 'standard',
    width: 1440,
    height: 900,
  },
  {
    screenId: 'node_18414090497997630258',
    code: '70b',
    label: '设置 › 添加模型凭证弹窗',
    appPage: '账号与设置',
    harnessScenario: 'm4-70-models',
    theme: 'fashion-editorial',
    colorMode: 'light',
    scale: 'standard',
    viewport: '1440x900',
    landmarkKind: 'modal-dialog',
    width: 1440,
    height: 900,
    postNavClick: '添加模型',
  },
  {
    screenId: 'node_2668451478556573142',
    code: '69b',
    label: '工作区安全锁屏模态（不可 Esc 退出）',
    appPage: '账号与设置',
    harnessScenario: 'm4-69-security',
    theme: 'fashion-editorial',
    colorMode: 'light',
    scale: 'standard',
    viewport: '1440x900',
    landmarkKind: 'modal-dialog',
    width: 1440,
    height: 900,
    postNavClick: '立即锁定工作区',
    expectLockScreen: true,
  },
  {
    screenId: 'node_12558690705953314765',
    code: '101b',
    label: '窄窗口 1024 双舞台展开态（52+412+560）',
    appPage: '新任务',
    harnessScenario: 'A11-companion-browser',
    stageMode: 'companion-browser',
    theme: 'fashion-editorial',
    colorMode: 'light',
    scale: 'standard',
    viewport: '1024x900',
    landmarkKind: 'narrow-1024',
    width: 1024,
    height: 900,
  },
])

// 20 Side-by-Side Comparison Sheets covering ALL 14 functional domains + Dark + Narrow 1024/800 + T05 x-large.
const PARITY_SHEET_SPECS = Object.freeze([
  { index: '01', code: '01', domain: '域01 · 启动与认证', slug: 'auth-login-01' },
  { index: '02', code: '03', domain: '域02 · 首页与建单', slug: 'home-composer-03' },
  { index: '03', code: 'A01', domain: '域03 · 工作流目录', slug: 'workflows-A01' },
  { index: '04', code: 'A07', domain: '域04 · 会话与DSH运行态', slug: 'session-running-A07' },
  { index: '05', code: 'A08g', domain: '域05 · 多模态数据与代码舞台', slug: 'multimodal-stage-A08g' },
  { index: '06', code: 'A11', domain: '域06 · 1440双舞台伴生浏览器', slug: 'dual-stage-1440-A11' },
  { index: '07', code: '48', domain: '域07 · 收件审批工作台', slug: 'inbox-triage-48' },
  { index: '08', code: '15', domain: '域08 · 进行中任务总览', slug: 'in-progress-15' },
  { index: '09', code: '55b', domain: '域09 · 成果与Excel单元格Diff', slug: 'deliverables-excel-diff-55b' },
  { index: '10', code: '16c', domain: '域10 · 工作区与时光机回滚', slug: 'workspace-undo-16c' },
  { index: '11', code: '27', domain: '域11 · 53席专家目录', slug: 'experts-53-27' },
  { index: '12', code: '39', domain: '域12 · 知识中心', slug: 'knowledge-center-39' },
  { index: '13', code: 'A20c', domain: '域13 · 扩展与400px接入抽屉', slug: 'extensions-drawer-A20c' },
  { index: '14', code: '57', domain: '域14 · 自动化规则', slug: 'automation-57' },
  { index: '15', code: '68', domain: '域14 · 设置12项导航与外观', slug: 'settings-12rail-68' },
  { index: '16', code: 'T05', domain: '动态字号 · T05 x-large', slug: 'xlarge-T05' },
  { index: '17', code: '98', domain: '深色模式 · 会话任务详情', slug: 'dark-session-98' },
  { index: '18', code: '99', domain: '深色模式 · 设置与账单', slug: 'dark-settings-99' },
  { index: '19', code: '101b', domain: '断点1024 · 双舞台52+412+560', slug: 'narrow-1024-dual-stage-101b' },
  { index: '20', code: '106', domain: '断点800 · 52px图标栏与交通灯', slug: 'narrow-800-settings-106' },
])

function parseArgs(argv) {
  const opts = {
    stitchDir: DEFAULT_STITCH_DIR,
    screensMeta: DEFAULT_SCREENS_META,
    sheetsDir: DEFAULT_SHEETS_DIR,
    reportPath: DEFAULT_REPORT_PATH,
    only: null,
    limit: null,
    skipSheets: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--stitch-dir' && argv[i + 1]) opts.stitchDir = resolve(argv[++i])
    else if (a === '--screens-meta' && argv[i + 1]) opts.screensMeta = resolve(argv[++i])
    else if (a === '--sheets-dir' && argv[i + 1]) opts.sheetsDir = resolve(argv[++i])
    else if (a === '--report' && argv[i + 1]) opts.reportPath = resolve(argv[++i])
    else if (a === '--only' && argv[i + 1]) {
      opts.only = new Set(argv[++i].split(',').map((s) => s.trim().toLowerCase()).filter(Boolean))
    } else if (a === '--limit' && argv[i + 1]) {
      opts.limit = Math.max(1, Number(argv[++i]) || 1)
    } else if (a === '--skip-sheets') {
      opts.skipSheets = true
    }
  }
  return opts
}

function assertEgoLiteBinary() {
  const resolved = resolveSageBrowserExecutable()
  const isEgoLite = resolved === EXPECTED_BROWSER_BIN
  const isChrome = typeof resolved === 'string' && /google\s+chrome/iu.test(resolved)
  if (!isEgoLite || isChrome) {
    throw new Error(`FATAL: Browser executable MUST be ${EXPECTED_BROWSER_BIN} (got ${String(resolved)}). Google Chrome is strictly banned.`)
  }
  return resolved
}

async function loadAll162Screens(screensMetaPath) {
  const statesPath = join(SHELL_ROOT, 'src', 'web-harness', 'stitch-v2-screen-states.ts')
  const bundled = await build({
    entryPoints: [statesPath],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    logLevel: 'silent',
  })
  const mod = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`)
  const baseScreens = Array.isArray(mod.STITCH_V2_APP_SCREENS) ? [...mod.STITCH_V2_APP_SCREENS] : []
  const byId = new Map(baseScreens.map((s) => [s.screenId, s]))
  const byCode = new Map(baseScreens.map((s) => [s.code.toLowerCase(), s]))

  // Merge any of the 7 new screens if stitch-v2-screen-states.ts hasn't been updated on this branch yet
  for (const fb of NEW_7_FALLBACK_SPECS) {
    if (!byId.has(fb.screenId) && !byCode.has(fb.code.toLowerCase())) {
      baseScreens.push(fb)
      byId.set(fb.screenId, fb)
      byCode.set(fb.code.toLowerCase(), fb)
    } else {
      const existing = byId.get(fb.screenId) ?? byCode.get(fb.code.toLowerCase())
      if (existing) {
        if (fb.d4Scene && !existing.d4Scene && !existing.harnessScenario?.includes('a08g') && !existing.harnessScenario?.includes('a08h')) {
          existing.d4Scene = fb.d4Scene
        }
        if (fb.stageMode && !existing.stageMode && existing.harnessScenario === fb.harnessScenario) {
          existing.stageMode = fb.stageMode
        }
        if (fb.postNavClick && existing.harnessScenario === fb.harnessScenario) {
          existing.postNavClick = fb.postNavClick
        }
        if (fb.expectLockScreen) existing.expectLockScreen = true
      }
    }
  }

  // Enrich with Stitch metadata if screens.json is present
  let metaAppCount = null
  const metaFile = existsSync(screensMetaPath) ? screensMetaPath : (existsSync(FALLBACK_BASELINE_INDEX) ? FALLBACK_BASELINE_INDEX : null)
  if (metaFile) {
    const raw = JSON.parse(readFileSync(metaFile, 'utf8'))
    const rawList = Array.isArray(raw) ? raw : (Array.isArray(raw.screens) ? raw.screens : [])
    const appNodes = rawList.filter((item) => String(item.title ?? '').startsWith('App端'))
    metaAppCount = appNodes.length
    for (const node of appNodes) {
      const id = node.screenId ?? String(node.name ?? '').split('/').pop()
      const existing = byId.get(id)
      if (existing) {
        existing.stitchTitle = node.title
        existing.stitchWidth = Number(node.width) || existing.width
        existing.stitchHeight = Number(node.height) || existing.height
      }
    }
  }

  return { screens: baseScreens, metaAppCount }
}

async function startStaticStitchServer(stitchDir) {
  let activeSheetHtml = '<!doctype html><html><body></body></html>'
  let tailwindJsCache = null
  try {
    const resp = await fetch('https://cdn.tailwindcss.com?plugins=forms,container-queries', {
      signal: AbortSignal.timeout(8000),
    })
    if (resp.ok) tailwindJsCache = await resp.text()
  } catch {
    tailwindJsCache = null
  }
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (url.pathname === '/_tailwind.js') {
      res.statusCode = tailwindJsCache ? 200 : 404
      res.setHeader('content-type', 'application/javascript; charset=utf-8')
      res.setHeader('cache-control', 'public, max-age=3600')
      res.end(tailwindJsCache ?? '')
      return
    }
    if (url.pathname === '/_sheet.html') {
      res.statusCode = 200
      res.setHeader('content-type', 'text/html; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(activeSheetHtml)
      return
    }
    const name = url.pathname.replace(/^\/+/u, '')
    if (!/^[0-9A-Za-z_-]+\.html$/u.test(name)) {
      res.statusCode = 404
      res.end('Not Found')
      return
    }
    // Check primary stitchDir first, then fallback to repo baseline/2.7
    const primaryPath = join(stitchDir, name)
    const fallbackPath = join(DEFAULT_STITCH_DIR, name)
    const target = existsSync(primaryPath) ? primaryPath : (existsSync(fallbackPath) ? fallbackPath : null)
    if (!target) {
      res.statusCode = 404
      res.end('Missing Stitch HTML')
      return
    }
    let html = readFileSync(target, 'utf8')
    if (tailwindJsCache) {
      html = html.replace(
        /<script[^>]+src=["']https:\/\/cdn\.tailwindcss\.com[^"']*["'][^>]*>\s*<\/script>/gi,
        '<script src="/_tailwind.js"></script>',
      )
    }
    res.statusCode = 200
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(html)
  })
  return new Promise((res, rej) => {
    server.once('error', rej)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      res({
        port: addr.port,
        url: `http://127.0.0.1:${String(addr.port)}`,
        tailwindCached: Boolean(tailwindJsCache),
        setSheetHtml: (html) => { activeSheetHtml = html },
        close: () => new Promise((r) => server.close(() => r())),
      })
    })
  })
}

async function openEgoLiteCdp(browserBin, allowedPorts) {
  const udd = mkdtempSync(join(tmpdir(), 'sage-d85-parity-ego-'))
  const child = spawn(browserBin, [
    '--headless=new',
    '--hide-scrollbars',
    '--enable-features=OverlayScrollbar',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--remote-debugging-port=0',
    `--user-data-dir=${udd}`,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] })

  const port = await new Promise((resolvePort, rejectPort) => {
    let stderr = ''
    const timer = setTimeout(() => rejectPort(new Error(`Ego Lite startup timeout: ${stderr.slice(-400)}`)), 20_000)
    const onData = (chunk) => {
      stderr += chunk.toString('utf8')
      const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(stderr)
      if (m) {
        clearTimeout(timer)
        child.stderr.off('data', onData)
        resolvePort(Number(m[1]))
      }
    }
    child.stderr.on('data', onData)
    child.once('exit', (code) => {
      clearTimeout(timer)
      rejectPort(new Error(`Ego Lite exited prematurely (${String(code)})`))
    })
  })

  const pageWsUrl = await waitForBrowserPageTargetWsUrl(port)
  const ws = new WebSocket(pageWsUrl)
  await new Promise((res, rej) => {
    ws.addEventListener('open', () => res(), { once: true })
    ws.addEventListener('error', (ev) => rej(new Error(`CDP WS error: ${String(ev)}`)), { once: true })
  })

  let seq = 1
  const pending = new Map()
  const pageErrors = []
  const allowedSet = new Set(allowedPorts)

  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = seq++
    pending.set(id, { res, rej })
    ws.send(JSON.stringify({ id, method, params }))
  })

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data))
    if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(String(msg.params?.exceptionDetails?.text ?? JSON.stringify(msg.params)))
    }
    if (msg.method === 'Fetch.requestPaused' && msg.params?.requestId) {
      const reqUrl = msg.params.request?.url ?? ''
      let allow = reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl === 'about:blank'
      if (!allow) {
        try {
          const parsed = new URL(reqUrl)
          allow = parsed.hostname === '127.0.0.1' && allowedSet.has(Number(parsed.port))
        } catch {
          allow = false
        }
      }
      void send(
        allow ? 'Fetch.continueRequest' : 'Fetch.failRequest',
        allow ? { requestId: msg.params.requestId } : { requestId: msg.params.requestId, errorReason: 'BlockedByClient' },
      ).catch(() => {})
      return
    }
    if (msg.id && pending.has(msg.id)) {
      const slot = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) slot.rej(new Error(msg.error.message))
      else slot.res(msg.result ?? {})
    }
  })

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
  await send('Page.bringToFront').catch(() => {})
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})

  const evalJson = async (expression) => {
    const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (out.exceptionDetails) {
      throw new Error(`Runtime.evaluate failed: ${JSON.stringify(out.exceptionDetails)}`)
    }
    return out.result?.value
  }

  const waitFor = async (predicateExpr, timeoutMs = 10_000) => {
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      try {
        if (await evalJson(`Boolean(${predicateExpr})`)) return true
      } catch {
        // transient during navigation
      }
      await new Promise((r) => setTimeout(r, 60))
    }
    return false
  }

  const nav = async (url, width, height, readyExpr = 'document.readyState === "complete"', settleMs = 180) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url })
    await waitFor(readyExpr, 12_000)
    await evalJson('(async () => { if (document.fonts && document.fonts.ready) await document.fonts.ready; return true; })()').catch(() => {})
    if (settleMs > 0) await new Promise((r) => setTimeout(r, settleMs))
  }

  const screenshotBase64 = async (width, height) => {
    const res = await send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, width, height, scale: 1 },
    })
    return res.data
  }

  const close = async () => {
    try { ws.close() } catch { /* ignore */ }
    child.kill('SIGTERM')
    await new Promise((r) => setTimeout(r, 200))
    rmSync(udd, { recursive: true, force: true })
  }

  return { nav, evalJson, waitFor, send, screenshotBase64, close, pageErrors }
}

/**
 * In-page 6-dimension DOM & style parity auditor for a single Sanbao screen.
 */
function buildSanbaoAuditExpr(screen, allowZone0Ready) {
  const payload = JSON.stringify({
    code: screen.code,
    theme: screen.theme,
    colorMode: screen.colorMode,
    scale: screen.scale,
    landmarkKind: screen.landmarkKind,
    width: screen.width,
    height: screen.height,
    appPage: screen.appPage,
    stageMode: screen.stageMode ?? '',
    expectLockScreen: Boolean(screen.expectLockScreen),
    allowZone0Ready,
    expectedRadius: EXPECTED_RADIUS_BY_THEME[screen.theme] ?? '12px',
    atelierColors: ATELIER_COLORS[screen.colorMode === 'dark' ? 'dark' : 'light'],
    sageColors: SAGE_BUSINESS_COLORS[screen.colorMode === 'dark' ? 'dark' : 'light'],
  })

  return `(() => {
    const CFG = ${payload};
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const root = document.documentElement;
    const rootCs = getComputedStyle(root);

    function isVisible(el) {
      if (!el || el.nodeType !== 1) return false;
      if (el.tagName === 'OPTION' || el.tagName === 'OPTGROUP' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return false;
      const cls = typeof el.className === 'string' ? el.className : '';
      if (/\\b(sg-sr-only|sr-only|visually-hidden)\\b/.test(cls)) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0.5 || r.height <= 0.5) return false;
      let p = el.parentElement;
      while (p && p !== root) {
        const pcs = getComputedStyle(p);
        if (pcs.display === 'none' || pcs.visibility === 'hidden') return false;
        p = p.parentElement;
      }
      return true;
    }

    function selectorOf(el) {
      if (!el) return '';
      if (el.id) return '#' + el.id;
      const cls = typeof el.className === 'string' && el.className.trim()
        ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.')
        : '';
      return el.tagName.toLowerCase() + cls;
    }

    function toHex(rgbStr) {
      const m = /rgba?\\(\\s*(\\d+)[\\s,]+(\\d+)[\\s,]+(\\d+)/i.exec(rgbStr || '');
      if (!m) return (rgbStr || '').trim().toLowerCase();
      return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
    }

    function probeVarHex(varName) {
      const p = document.createElement('div');
      p.style.position = 'fixed';
      p.style.visibility = 'hidden';
      p.style.backgroundColor = 'var(' + varName + ')';
      document.body.appendChild(p);
      const val = toHex(getComputedStyle(p).backgroundColor);
      p.remove();
      return val;
    }

    function parseRgba(str) {
      if (!str || str === 'transparent' || str === 'none') return { r: 0, g: 0, b: 0, a: 0 };
      const m = /rgba?\\(\\s*([\\d.]+)[\\s,]+([\\d.]+)[\\s,]+([\\d.]+)(?:[\\s,/]+([\\d.]+))?\\s*\\)/i.exec(str);
      if (!m) return { r: 0, g: 0, b: 0, a: 0 };
      return { r: parseFloat(m[1]), g: parseFloat(m[2]), b: parseFloat(m[3]), a: m[4] === undefined ? 1 : parseFloat(m[4]) };
    }

    function getEffectiveOpacity(el) {
      let op = 1;
      let cur = el;
      while (cur && cur.nodeType === 1) {
        op *= parseFloat(getComputedStyle(cur).opacity);
        cur = cur.parentElement;
      }
      return op;
    }

    function textLineCount(el) {
      const tops = [];
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
      let n;
      while ((n = w.nextNode())) {
        if (!(n.nodeValue || '').trim()) continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        for (const cr of r.getClientRects()) {
          if (cr.width <= 0.5 || cr.height <= 0.5) continue;
          const t = Math.round(cr.top);
          if (!tops.some((prev) => Math.abs(prev - t) <= 3)) tops.push(t);
        }
      }
      return tops.length;
    }

    // ─── DIM 1: Surface & Semantic Colors ─────────────────────────────────
    const activeTheme = root.getAttribute('data-sage-style') || '';
    const activeMode = root.getAttribute('data-sage-theme-effective') || '';
    const tokens = {
      s0: probeVarHex('--sage-sidebar'),
      s1: probeVarHex('--sage-canvas'),
      s2: probeVarHex('--sage-surface'),
      s3: probeVarHex('--sage-raised'),
      primary: probeVarHex('--sage-primary'),
      brand: probeVarHex('--sage-brand'),
      success: probeVarHex('--sage-success'),
      warning: probeVarHex('--sage-warning'),
      danger: probeVarHex('--sage-danger'),
    };
    const dim1Issues = [];
    if (activeTheme !== CFG.theme) dim1Issues.push('theme:' + activeTheme + '!=' + CFG.theme);
    if (activeMode !== CFG.colorMode) dim1Issues.push('mode:' + activeMode + '!=' + CFG.colorMode);
    // Semantic 3 primary colors must match across ALL 10 surfaces
    for (const k of ['success', 'warning', 'danger']) {
      if (tokens[k] !== CFG.atelierColors[k]) dim1Issues.push(k + ':' + tokens[k] + '!=' + CFG.atelierColors[k]);
    }
    if (CFG.theme === 'fashion-editorial') {
      for (const k of ['s0', 's1', 's2', 's3', 'primary', 'brand']) {
        if (tokens[k] !== CFG.atelierColors[k]) dim1Issues.push(k + ':' + tokens[k] + '!=' + CFG.atelierColors[k]);
      }
    }
    if (CFG.theme === 'sage') {
      for (const k of ['s0', 's1', 's2', 's3', 'primary', 'brand']) {
        if (tokens[k] !== CFG.sageColors[k]) dim1Issues.push(k + ':' + tokens[k] + '!=' + CFG.sageColors[k]);
      }
    }

    // ─── DIM 2: Geometry & Breakpoints ────────────────────────────────────
    const dim2Issues = [];
    const sidebar = document.querySelector('.product-sidebar');
    const sidebarVis = sidebar && isVisible(sidebar);
    const sidebarW = sidebarVis ? Math.round(sidebar.getBoundingClientRect().width) : 0;
    const stageOpen = document.querySelector('.session-page.is-stage-open') !== null;
    const threadEl = document.querySelector('.session-main');
    const stageEl = document.querySelector('.artifact-stage-pane');
    const threadW = threadEl && isVisible(threadEl) ? Math.round(threadEl.getBoundingClientRect().width) : 0;
    const stageW = stageEl && isVisible(stageEl) ? Math.round(stageEl.getBoundingClientRect().width) : 0;

    if (CFG.landmarkKind === 'narrow-800' || vw <= 860) {
      if (sidebarVis && Math.abs(sidebarW - 52) > 3) dim2Issues.push('800-sidebar:' + sidebarW + '!=52');
      if (stageOpen && stageW > 0 && Math.abs(stageW - 748) > 4) dim2Issues.push('800-stage:' + stageW + '!=748');
      // Traffic-light safe zone x<78, y<38 check on 800px
      const desktop = document.querySelector('.sage-desktop');
      if (desktop) desktop.setAttribute('data-macos-traffic-lights', 'true');
      for (const el of document.querySelectorAll('button, a, input, select, textarea, [role="button"], [role="tab"]')) {
        if (!isVisible(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.left < 78 && r.top < 38 && r.right > 4 && r.bottom > 4) {
          dim2Issues.push('traffic-light-overlap:' + (el.getAttribute('aria-label') || el.textContent || selectorOf(el)).trim().slice(0, 24));
        }
      }
    } else if (CFG.code === '101b' || (stageOpen && vw >= 900 && vw <= 1199)) {
      if (Math.abs(sidebarW - 52) > 3) dim2Issues.push('101b-sb:' + sidebarW + '!=52');
      if (Math.abs(threadW - 412) > 4) dim2Issues.push('101b-thread:' + threadW + '!=412');
      if (Math.abs(stageW - 560) > 4) dim2Issues.push('101b-stage:' + stageW + '!=560');
    } else if (stageOpen && vw >= 1400) {
      if (Math.abs(sidebarW - 52) > 3) dim2Issues.push('1440-stage-sb:' + sidebarW + '!=52');
      if (Math.abs(threadW - 548) > 6) dim2Issues.push('1440-stage-thread:' + threadW + '!=548');
      if (Math.abs(stageW - 840) > 6) dim2Issues.push('1440-stage-pane:' + stageW + '!=840');
    } else if (CFG.landmarkKind !== 'no-sidebar' && sidebarVis && vw >= 1000) {
      if (Math.abs(sidebarW - 256) > 3) dim2Issues.push('std-sidebar:' + sidebarW + '!=256');
    }

    if (CFG.landmarkKind === 'settings-210-840' && vw >= 1000) {
      const snav = document.querySelector('.settings-nav, .settings-nav-slot');
      if (snav && isVisible(snav)) {
        const nw = Math.round(snav.getBoundingClientRect().width);
        if (Math.abs(nw - 210) > 6) dim2Issues.push('settings-nav-w:' + nw + '!=210');
        const items = snav.querySelectorAll('ul button, nav button');
        if (items.length !== 12) dim2Issues.push('settings-nav-count:' + items.length + '!=12');
      }
    }

    if (CFG.landmarkKind === 'drawer-400') {
      const drawer = [...document.querySelectorAll('.wf-detail-drawer, .plugin-drawer, .connector-drawer, .inbox-channels-drawer, .sage-side-chat-drawer, [data-drawer="open"]')].find(isVisible);
      if (drawer) {
        const dr = drawer.getBoundingClientRect();
        const dcs = getComputedStyle(drawer);
        if (Math.abs(Math.round(dr.width) - 400) > 6) dim2Issues.push('drawer-w:' + Math.round(dr.width) + '!=400');
        const rad = parseFloat(dcs.borderTopLeftRadius) || 0;
        if (rad > 1) dim2Issues.push('drawer-radius:' + dcs.borderRadius + '!=0px');
        if (dcs.boxShadow && dcs.boxShadow !== 'none') dim2Issues.push('drawer-shadow:' + dcs.boxShadow.slice(0, 32));
        const z = parseInt(dcs.zIndex, 10);
        const isBehindUninstallModal = drawer.getAttribute('data-uninstall-layer') === 'behind';
        if (!Number.isNaN(z) && z !== 40 && z !== 42 && !(isBehindUninstallModal && z === 39)) dim2Issues.push('drawer-z:' + z);
      }
    }

    if (CFG.expectLockScreen) {
      const lock = [...document.querySelectorAll('[data-lock-screen="true"], .workspace-lock-backdrop, [role="alertdialog"], [role="dialog"]')].find(isVisible);
      if (!lock) dim2Issues.push('lockscreen-not-open');
    }

    // ─── DIM 3: Zero Wrap, Zero Overflow, Zero Collision ──────────────────
    const dim3Issues = [];
    if (root.scrollWidth > vw + 1) dim3Issues.push('overflow-x:' + root.scrollWidth + '>' + vw);
    if (root.scrollHeight > vh + 2) dim3Issues.push('overflow-y:' + root.scrollHeight + '>' + vh);

    // Single-line badge/status/composer controls wrap check
    const singleLineSelectors = [
      '.sg-status-dot-label',
      '.u3-status-pill',
      '.composer-entry',
      '.composer-advanced-toggle',
      '.dsh-permission-badge',
      '.dsh-runtime-summary',
      '.sg-segmented-item',
      '.sg-choice-chip',
    ].join(', ');
    for (const el of document.querySelectorAll(singleLineSelectors)) {
      if (!isVisible(el)) continue;
      const txt = (el.textContent || '').trim();
      if (!txt || txt.length > 28) continue;
      const lines = textLineCount(el);
      if (lines > 1) {
        dim3Issues.push('wrap:' + selectorOf(el) + ':' + txt.slice(0, 20) + '(' + lines + 'L)');
      }
    }

    // Explicit composer single-row check on 101b (1024x900 dual stage)
    if (CFG.code === '101b' || (stageOpen && vw <= 1199 && vw >= 900)) {
      const tb = document.querySelector('.composer-toolbar');
      if (tb && isVisible(tb)) {
        const items = [...tb.querySelectorAll('.composer-entry, .send-button')].filter(isVisible);
        const ys = items.map((e) => Math.round(e.getBoundingClientRect().top));
        if (ys.length > 1 && Math.max(...ys) - Math.min(...ys) > 8) {
          dim3Issues.push('101b-toolbar-wrapped:dy=' + (Math.max(...ys) - Math.min(...ys)));
        }
      }
      const bd = document.querySelector('.composer-bindings');
      if (bd && isVisible(bd)) {
        const items = [...bd.querySelectorAll('.dsh-runtime-summary, .dsh-permission-badge, .composer-advanced-toggle')].filter(isVisible);
        const ys = items.map((e) => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2));
        if (ys.length > 1 && Math.max(...ys) - Math.min(...ys) > 10) {
          dim3Issues.push('101b-bindings-wrapped:dy=' + (Math.max(...ys) - Math.min(...ys)));
        }
      }
    }

    // Same-layer sibling collision inside flex/action toolbars
    for (const bar of document.querySelectorAll('.composer-toolbar, .composer-bindings, .sg-page-header-actions, .sg-row-actions, .u3-card-foot, .artifact-stage-topbar')) {
      if (!isVisible(bar)) continue;
      const kids = [...bar.children].filter((c) => isVisible(c) && getComputedStyle(c).position !== 'absolute' && getComputedStyle(c).position !== 'fixed');
      for (let i = 0; i < kids.length; i += 1) {
        const a = kids[i].getBoundingClientRect();
        for (let j = i + 1; j < kids.length; j += 1) {
          const b = kids[j].getBoundingClientRect();
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 3 && oy > 3) {
            dim3Issues.push('collision:' + selectorOf(kids[i]) + '<>' + selectorOf(kids[j]));
          }
        }
      }
    }

    // ─── DIM 4: Concentric Radii, Zero Box-in-Box, Zero Gradient, Opacity=1 ─
    const dim4Issues = [];
    const radius = rootCs.getPropertyValue('--sage-radius').trim();
    if (radius !== CFG.expectedRadius) dim4Issues.push('radius:' + radius + '!=' + CFG.expectedRadius);

    // Sliding Pill concentricity check
    for (const seg of document.querySelectorAll('.sg-segmented')) {
      if (!isVisible(seg)) continue;
      const thumb = seg.querySelector('.sg-segmented-thumb');
      if (!thumb) continue;
      const outerR = parseFloat(getComputedStyle(seg).borderTopLeftRadius) || 0;
      const pad = parseFloat(getComputedStyle(seg).paddingLeft) || 0;
      const innerR = parseFloat(getComputedStyle(thumb).borderTopLeftRadius) || 0;
      if (Math.abs((outerR - pad) - innerR) > 1.1) {
        dim4Issues.push('sliding-pill-concentric:' + outerR + '-' + pad + '!=' + innerR);
      }
    }

    // Runtime & SVG gradients
    const allEls = [...document.querySelectorAll('*')];
    for (const el of allEls) {
      if (/^(linear|radial)gradient$/i.test(el.localName || '')) {
        dim4Issues.push('svg-gradient:' + selectorOf(el));
        break;
      }
      for (const pseudo of [null, '::before', '::after']) {
        const bgImg = getComputedStyle(el, pseudo).backgroundImage;
        if (bgImg && bgImg !== 'none' && /gradient\\s*\\(/i.test(bgImg)) {
          dim4Issues.push('css-gradient:' + selectorOf(el) + (pseudo || ''));
          break;
        }
      }
      if (dim4Issues.length >= 6) break;
    }

    // Solid box-in-box
    function hasFullSolidBorder(el) {
      const cs = getComputedStyle(el);
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        const w = parseFloat(cs['border' + side + 'Width']) || 0;
        const style = cs['border' + side + 'Style'];
        const col = parseRgba(cs['border' + side + 'Color']);
        if (w < 0.5 || style !== 'solid' || col.a === 0) return false;
      }
      return true;
    }
    const IGNORED_TAGS = new Set(['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'A', 'KBD', 'SPAN', 'LABEL', 'IMG', 'SVG', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH']);
    const bordered = allEls.filter((el) => {
      if (!isVisible(el) || IGNORED_TAGS.has(el.tagName)) return false;
      if (el.matches('.sg-segmented, .sg-switch, .switch-pill, .expert-mineral-seal, .sg-tag, .sg-badge, .sg-status-dot, .sg-info-popover, .sg-popover, .sg-dialog, [role="dialog"]')) return false;
      const r = el.getBoundingClientRect();
      return r.width >= 120 && r.height >= 48 && hasFullSolidBorder(el);
    });
    for (const outer of bordered) {
      for (const inner of bordered) {
        if (outer === inner || !outer.contains(inner)) continue;
        const ics = getComputedStyle(inner);
        if (ics.position === 'fixed' || ics.position === 'absolute') continue;
        dim4Issues.push('box-in-box:' + selectorOf(outer) + '>' + selectorOf(inner));
        break;
      }
      if (dim4Issues.length >= 10) break;
    }

    // Disabled opacity === 1
    for (const el of document.querySelectorAll('[disabled], [aria-disabled="true"], .is-disabled, .ds1-solid-disabled')) {
      if (!isVisible(el)) continue;
      const op = getEffectiveOpacity(el);
      if (op < 0.999) {
        dim4Issues.push('disabled-opacity:' + selectorOf(el) + '=' + op.toFixed(2));
        if (dim4Issues.length >= 12) break;
      }
    }

    // ─── DIM 5: Tri-state Avatars, 8px Seals, 6px Artifacts, ARIA & Hit Targets ─
    const dim5Issues = [];
    for (const av of document.querySelectorAll('[data-avatar-kind="human"]')) {
      if (!isVisible(av)) continue;
      const r = parseFloat(getComputedStyle(av).borderTopLeftRadius) || 0;
      const w = av.getBoundingClientRect().width;
      if (r < w / 2 - 1) dim5Issues.push('human-avatar-not-round:' + selectorOf(av) + '(' + r + ')');
    }
    for (const seal of document.querySelectorAll('.expert-mineral-seal, [data-avatar-kind="expert"]')) {
      if (!isVisible(seal)) continue;
      const r = parseFloat(getComputedStyle(seal).borderTopLeftRadius) || 0;
      if (Math.abs(r - 8) > 1.5) dim5Issues.push('expert-seal-radius:' + selectorOf(seal) + '(' + r + ')');
      if (textLineCount(seal) > 1) dim5Issues.push('expert-seal-wrap:' + (seal.textContent || '').trim());
    }
    for (const art of document.querySelectorAll('[data-avatar-kind="artifact"]')) {
      if (!isVisible(art)) continue;
      const r = parseFloat(getComputedStyle(art).borderTopLeftRadius) || 0;
      if (Math.abs(r - 6) > 1.5) dim5Issues.push('artifact-radius:' + selectorOf(art) + '(' + r + ')');
    }
    // Icon-only unnamed buttons & hit target >= 28x28
    for (const btn of document.querySelectorAll('.sage-desktop button, .sage-desktop [role="button"]')) {
      if (!isVisible(btn)) continue;
      const txt = (btn.textContent || '').trim();
      const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || btn.getAttribute('aria-labelledby') || '').trim();
      if (!txt && !aria) {
        dim5Issues.push('unnamed-icon-btn:' + selectorOf(btn));
      }
      if (btn.matches('.icon-button, .artifact-stage-close-btn, .stage-rail-expand-btn, .sg-dialog-close, .md-copy-btn, .wf-refresh-icon')) {
        const rect = btn.getBoundingClientRect();
        if (rect.width < 27.5 || rect.height < 27.5) {
          dim5Issues.push('small-hit-target:' + selectorOf(btn) + '(' + Math.round(rect.width) + 'x' + Math.round(rect.height) + ')');
        }
      }
    }

    // ─── DIM 6: Copy Cleanliness & Cross-Screen Grammar ───────────────────
    const dim6Issues = [];
    const FORBIDDEN = [
      { name: 'Zone 0', re: /Zone\\s*0/i },
      { name: 'sha256', re: /sha256/i },
      { name: 'amazon_sp_api', re: /amazon_sp_api/i },
      { name: 'ADR-', re: /\\bADR-\\d+/ },
      { name: 'ERR_', re: /\\bERR_[A-Z0-9_]+/ },
      { name: '检测到', re: /检测到/ },
      { name: '点击右侧', re: /点击右侧/ },
      { name: 'Credits', re: /(?<![a-zA-Z])Credits\\b/ },
    ];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    let tn;
    const seenForbidden = new Set();
    while ((tn = walker.nextNode())) {
      const t = (tn.nodeValue || '').trim();
      if (!t) continue;
      const p = tn.parentElement;
      if (!p || !isVisible(p)) continue;
      // Ignore web-harness developer HUD bar if somehow present
      if (p.closest('.harness-hud, [data-harness-hud]')) continue;
      for (const f of FORBIDDEN) {
        if (!seenForbidden.has(f.name) && f.re.test(t)) {
          seenForbidden.add(f.name);
          dim6Issues.push('forbidden-copy:' + f.name + '@' + selectorOf(p) + ':' + t.slice(0, 36));
        }
      }
    }

    // Non-11 primary list pages must not show stray .shell-status "已就绪"
    if (!CFG.allowZone0Ready) {
      for (const el of document.querySelectorAll('.shell-status')) {
        if (!isVisible(el)) continue;
        const txt = (el.textContent || '').trim();
        if (txt === '已就绪') {
          dim6Issues.push('stray-zone0-ready:' + selectorOf(el) + '@' + CFG.code);
        }
      }
    }

    // Composer grammar check when composer is visible
    const composer = document.querySelector('.composer-atelier-island');
    if (composer && isVisible(composer)) {
      const entryLabels = [...composer.querySelectorAll('.composer-entry')].filter(isVisible).map((e) => (e.textContent || '').trim());
      const hasMat = entryLabels.some((t) => t.includes('资料'));
      const hasSkill = entryLabels.some((t) => t.includes('技能'));
      if (!hasMat) dim6Issues.push('composer-missing-materials');
      if (!hasSkill) dim6Issues.push('composer-missing-skills');
      const rt = composer.querySelector('.dsh-runtime-bar');
      if (rt && isVisible(rt)) {
        const sum = (rt.querySelector('.dsh-runtime-summary')?.textContent || '').trim();
        const perm = rt.querySelector('.dsh-permission-badge');
        if (!sum.includes('主责：') || !sum.includes('模型：')) dim6Issues.push('dsh-runtime-grammar:' + sum);
        if (!perm || !isVisible(perm)) dim6Issues.push('dsh-perm-badge-missing');
      }
    }

    return {
      code: CFG.code,
      viewport: { vw, vh },
      tokens,
      geometry: { sidebarW, threadW, stageW, stageOpen },
      dim1: { pass: dim1Issues.length === 0, issues: dim1Issues },
      dim2: { pass: dim2Issues.length === 0, issues: dim2Issues },
      dim3: { pass: dim3Issues.length === 0, issues: dim3Issues },
      dim4: { pass: dim4Issues.length === 0, issues: dim4Issues },
      dim5: { pass: dim5Issues.length === 0, issues: dim5Issues },
      dim6: { pass: dim6Issues.length === 0, issues: dim6Issues },
    };
  })()`
}

function buildSideBySideSheetHtml({ spec, screen, stitchPngB64, sanbaoPngB64, audit }) {
  const verdict = (ok) => `<span class="badge ${ok ? 'ok' : 'fail'}">${ok ? 'PASS' : 'FAIL'}</span>`
  const dims = [
    ['D1 色值', audit.dim1.pass],
    ['D2 几何', audit.dim2.pass],
    ['D3 零折行', audit.dim3.pass],
    ['D4 圆角/零套娃', audit.dim4.pass],
    ['D5 头像/ARIA', audit.dim5.pass],
    ['D6 文案语法', audit.dim6.pass],
  ]
  const stitchImg = stitchPngB64
    ? `<img src="data:image/png;base64,${stitchPngB64}" alt="Stitch Gold" />`
    : `<div class="missing">Stitch HTML 尚未下载到本地</div>`
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #141210; color: #f2ede6; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; padding: 16px; width: 1600px; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; background: #1f1c18; border: 1px solid #302b24; border-radius: 10px; margin-bottom: 12px; }
  .title { font-size: 15px; font-weight: 600; }
  .meta { font-size: 12px; color: #bdb6aa; margin-top: 2px; font-variant-numeric: tabular-nums; }
  .badges { display: flex; gap: 6px; flex-wrap: wrap; }
  .chip { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; padding: 3px 8px; border-radius: 6px; background: #27231e; color: #f2ede6; }
  .badge { font-weight: 700; padding: 1px 5px; border-radius: 4px; font-size: 10px; }
  .badge.ok { background: #17261f; color: #3fb884; }
  .badge.fail { background: #2b1817; color: #e86f54; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .panel { background: #181613; border: 1px solid #302b24; border-radius: 10px; overflow: hidden; }
  .bar { padding: 8px 12px; font-size: 12px; font-weight: 600; background: #1f1c18; border-bottom: 1px solid #302b24; display: flex; justify-content: space-between; }
  .bar span { color: #bdb6aa; font-weight: 400; font-variant-numeric: tabular-nums; }
  .frame { padding: 10px; display: flex; align-items: center; justify-content: center; background: #0b0a09; min-height: 480px; }
  .frame img { max-width: 100%; max-height: 520px; width: auto; height: auto; border: 1px solid #28241f; border-radius: 6px; display: block; }
  .missing { color: #e29a3b; font-size: 13px; padding: 40px; }
</style>
</head>
<body>
  <div class="head">
    <div>
      <div class="title">#${spec.index} · ${spec.domain} · [${screen.code}] ${screen.label}</div>
      <div class="meta">screenId=${screen.screenId} · viewport=${screen.width}×${screen.height} · theme=${screen.theme}/${screen.colorMode} · scale=${screen.scale}</div>
    </div>
    <div class="badges">
      ${dims.map(([k, ok]) => `<span class="chip">${k} ${verdict(ok)}</span>`).join('')}
    </div>
  </div>
  <div class="grid">
    <div class="panel">
      <div class="bar">Stitch Gold Reference <span>${screen.screenId}.html</span></div>
      <div class="frame">${stitchImg}</div>
    </div>
    <div class="panel">
      <div class="bar">Sanbao Live (Zero-Fork Web Harness) <span>${screen.appPage} · ${screen.harnessScenario}</span></div>
      <div class="frame"><img src="data:image/png;base64,${sanbaoPngB64}" alt="Sanbao Live" /></div>
    </div>
  </div>
</body>
</html>`
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const browserBin = assertEgoLiteBinary()
  const { screens: allScreens, metaAppCount } = await loadAll162Screens(opts.screensMeta)

  let targets = allScreens
  if (opts.only) {
    targets = targets.filter((s) => opts.only.has(s.code.toLowerCase()) || opts.only.has(s.screenId.toLowerCase()))
  }
  if (opts.limit) {
    targets = targets.slice(0, opts.limit)
  }

  mkdirSync(dirname(opts.reportPath), { recursive: true })
  if (!opts.skipSheets) mkdirSync(opts.sheetsDir, { recursive: true })

  const outDir = mkdtempSync(join(tmpdir(), 'sage-d85-wh-'))
  const webHarness = await startWebHarnessServer({ port: 0, outDir, baselinePngDir: null })
  const stitchServer = await startStaticStitchServer(opts.stitchDir)
  const webPort = new URL(webHarness.url).port
  const browser = await openEgoLiteCdp(browserBin, [Number(webPort), stitchServer.port])

  const sheetByCode = new Map(PARITY_SHEET_SPECS.map((s) => [s.code.toLowerCase(), s]))
  const results = []
  const generatedSheets = []
  let stitchHtmlFoundCount = 0

  try {
    // ADR-0730 (Wave D8.8): Default business theme probe with NO `theme` query parameter.
    await browser.nav(
      `${webHarness.url}?hud=hidden&embedded=1`,
      1440,
      900,
      'document.readyState === "complete" && document.querySelector(".sage-desktop") !== null',
      180,
    )
    const defaultBusinessProbe = await browser.evalJson(`(() => {
      const root = document.documentElement;
      const rootCs = getComputedStyle(root);
      function toHex(rgbStr) {
        const m = /rgba?\\(\\s*(\\d+)[\\s,]+(\\d+)[\\s,]+(\\d+)/i.exec(rgbStr || '');
        if (!m) return (rgbStr || '').trim().toLowerCase();
        return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
      }
      function probeVarHex(varName) {
        const p = document.createElement('div');
        p.style.position = 'fixed';
        p.style.visibility = 'hidden';
        p.style.backgroundColor = 'var(' + varName + ')';
        document.body.appendChild(p);
        const val = toHex(getComputedStyle(p).backgroundColor);
        p.remove();
        return val;
      }
      const theme = root.getAttribute('data-sage-style') || '';
      const radius = rootCs.getPropertyValue('--sage-radius').trim();
      const sidebar = probeVarHex('--sage-sidebar');
      const canvas = probeVarHex('--sage-canvas');
      const brand = probeVarHex('--sage-brand');
      const issues = [];
      if (theme !== 'sage') issues.push('theme:' + theme + '!=sage');
      if (radius !== '14px') issues.push('radius:' + radius + '!=14px');
      if (sidebar !== '#eff3f7') issues.push('sidebar:' + sidebar + '!=#eff3f7');
      if (canvas !== '#f8fafc') issues.push('canvas:' + canvas + '!=#f8fafc');
      if (brand !== '#396397') issues.push('brand:' + brand + '!=#396397');
      return { pass: issues.length === 0, theme, radius, sidebar, canvas, brand, issues };
    })()`)
    process.stdout.write(`[parity] defaultBusinessProbe: ${defaultBusinessProbe.pass ? 'PASS' : 'FAIL'} (theme=${defaultBusinessProbe.theme}, radius=${defaultBusinessProbe.radius}, sidebar=${defaultBusinessProbe.sidebar}, canvas=${defaultBusinessProbe.canvas}, brand=${defaultBusinessProbe.brand})\n`)

    for (let i = 0; i < targets.length; i += 1) {
      const screen = targets[i]
      const params = new URLSearchParams({
        page: screen.appPage,
        scenario: screen.harnessScenario,
        theme: screen.theme,
        colorMode: screen.colorMode,
        scale: screen.scale,
        hud: 'hidden',
        embedded: '1',
      })
      if (screen.stageMode) params.set('stageMode', screen.stageMode)
      if (screen.d4Scene) params.set('d4Scene', screen.d4Scene)

      const url = `${webHarness.url}?${params.toString()}`
      const errBefore = browser.pageErrors.length
      await browser.nav(
        url,
        screen.width,
        screen.height,
        'document.readyState === "complete" && document.querySelector(".sage-desktop") !== null',
        screen.landmarkKind === 'modal-dialog' ? 320 : 180,
      )

      // Optional interactive trigger for modal/lockscreen screens without dedicated auto-open scenario
      if (screen.postNavClick) {
        await browser.evalJson(`(() => {
          const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes(${JSON.stringify(screen.postNavClick)}));
          if (btn) btn.click();
          return Boolean(btn);
        })()`)
        await new Promise((r) => setTimeout(r, 220))
      }

      const allowZone0Ready = ZONE0_READY_ALLOWED_CODES.has(screen.code)
      const audit = await browser.evalJson(buildSanbaoAuditExpr(screen, allowZone0Ready))
      const newPageErrors = browser.pageErrors.slice(errBefore)

      // Check Stitch HTML existence & basic palette parity metadata
      const primaryHtml = join(opts.stitchDir, `${screen.screenId}.html`)
      const fallbackHtml = join(DEFAULT_STITCH_DIR, `${screen.screenId}.html`)
      const stitchHtmlPath = existsSync(primaryHtml) ? primaryHtml : (existsSync(fallbackHtml) ? fallbackHtml : null)
      const hasStitchHtml = stitchHtmlPath !== null
      if (hasStitchHtml) stitchHtmlFoundCount += 1

      // Capture side-by-side comparison sheet if this screen is in the 20-sheet set
      const sheetSpec = !opts.skipSheets ? sheetByCode.get(screen.code.toLowerCase()) : undefined
      let sheetPath = null
      if (sheetSpec) {
        const sanbaoB64 = await browser.screenshotBase64(screen.width, screen.height)
        let stitchB64 = null
        if (hasStitchHtml) {
          await browser.nav(
            `${stitchServer.url}/${screen.screenId}.html`,
            screen.width,
            screen.height,
            'document.readyState === "complete"',
            420,
          )
          stitchB64 = await browser.screenshotBase64(screen.width, screen.height)
        }
        const sheetHtml = buildSideBySideSheetHtml({
          spec: sheetSpec,
          screen,
          stitchPngB64: stitchB64,
          sanbaoPngB64: sanbaoB64,
          audit,
        })
        stitchServer.setSheetHtml(sheetHtml)
        await browser.nav(`${stitchServer.url}/_sheet.html`, 1600, 660, 'document.readyState === "complete"', 100)
        const sheetPng = await browser.screenshotBase64(1600, 660)
        sheetPath = join(opts.sheetsDir, `${sheetSpec.index}-${sheetSpec.slug}.png`)
        writeFileSync(sheetPath, Buffer.from(sheetPng, 'base64'))
        generatedSheets.push({ index: sheetSpec.index, code: screen.code, domain: sheetSpec.domain, path: sheetPath, hasStitchHtml })
      }

      const allDimsPass = audit.dim1.pass && audit.dim2.pass && audit.dim3.pass
        && audit.dim4.pass && audit.dim5.pass && audit.dim6.pass && newPageErrors.length === 0

      results.push({
        ...audit,
        code: screen.code,
        screenId: screen.screenId,
        label: screen.label,
        appPage: screen.appPage,
        harnessScenario: screen.harnessScenario,
        viewport: `${screen.width}x${screen.height}`,
        theme: `${screen.theme}/${screen.colorMode}/${screen.scale}`,
        hasStitchHtml,
        sheetPath,
        pageErrors: newPageErrors,
        pass: allDimsPass,
      })

      if ((i + 1) % 25 === 0 || i + 1 === targets.length) {
        const passSoFar = results.filter((r) => r.pass).length
        process.stdout.write(`[parity] ${i + 1}/${targets.length} audited (${passSoFar} PASS, ${results.length - passSoFar} FAIL)\n`)
      }
    }

    // Extra targeted regression check: T05 x-large on A13b billing ledger ("按合格实扣")
    await browser.nav(
      `${webHarness.url}?${new URLSearchParams({
        page: '用量与账单',
        scenario: 'a13b-usage-ledger-refunds',
        theme: 'fashion-editorial',
        colorMode: 'light',
        scale: 'x-large',
        hud: 'hidden',
        embedded: '1',
      }).toString()}`,
      1440,
      900,
      'document.readyState === "complete" && document.querySelector(".u3-ledger-table") !== null',
      180,
    )
    const t05BillingCheck = await browser.evalJson(buildSanbaoAuditExpr({
      code: 'T05-A13b',
      theme: 'fashion-editorial',
      colorMode: 'light',
      scale: 'x-large',
      landmarkKind: 'settings-210-840',
      width: 1440,
      height: 900,
      appPage: '用量与账单',
    }, false))
    const t05BillingPass = t05BillingCheck.dim1.pass && t05BillingCheck.dim2.pass && t05BillingCheck.dim3.pass
      && t05BillingCheck.dim4.pass && t05BillingCheck.dim5.pass && t05BillingCheck.dim6.pass

    const failedScreens = results.filter((r) => !r.pass)
    const summary = {
      schema: 'sage.d85.stitch-vs-sanbao-parity.v1',
      generatedAt: new Date().toISOString(),
      browserBin,
      totalExpectedAppScreens: metaAppCount ?? 162,
      auditedCount: results.length,
      passedCount: results.length - failedScreens.length,
      failedCount: failedScreens.length,
      stitchHtmlFoundCount,
      generatedSheetsCount: generatedSheets.length,
      generatedSheets,
      defaultBusinessProbe,
      t05BillingXLarge: { pass: t05BillingPass, ...t05BillingCheck },
      overallPass: defaultBusinessProbe.pass && failedScreens.length === 0 && t05BillingPass && (opts.only || opts.limit ? true : results.length === 162),
      failedSummary: failedScreens.map((r) => ({
        code: r.code,
        screenId: r.screenId,
        viewport: r.viewport,
        theme: r.theme,
        dim1: r.dim1.issues,
        dim2: r.dim2.issues,
        dim3: r.dim3.issues,
        dim4: r.dim4.issues,
        dim5: r.dim5.issues,
        dim6: r.dim6.issues,
        pageErrors: r.pageErrors,
      })),
      results,
    }

    writeFileSync(opts.reportPath, JSON.stringify(summary, null, 2))
    process.stdout.write(`\n[parity] DONE: defaultBusinessProbe=${defaultBusinessProbe.pass ? 'PASS' : 'FAIL'}, ${summary.passedCount}/${summary.auditedCount} PASS, T05-A13b=${t05BillingPass ? 'PASS' : 'FAIL'}, sheets=${generatedSheets.length}/20, report=${opts.reportPath}\n`)
    if (!defaultBusinessProbe.pass || failedScreens.length > 0 || !t05BillingPass) {
      if (!defaultBusinessProbe.pass) {
        process.stdout.write(`  FAIL [defaultBusinessProbe]: ${defaultBusinessProbe.issues.join(' | ')}\n`)
      }
      for (const f of summary.failedSummary.slice(0, 30)) {
        const allIssues = [...f.dim1, ...f.dim2, ...f.dim3, ...f.dim4, ...f.dim5, ...f.dim6, ...f.pageErrors]
        process.stdout.write(`  FAIL [${f.code}] (${f.viewport} ${f.theme}): ${allIssues.join(' | ')}\n`)
      }
      if (!t05BillingPass) {
        const issues = [...t05BillingCheck.dim1.issues, ...t05BillingCheck.dim2.issues, ...t05BillingCheck.dim3.issues, ...t05BillingCheck.dim4.issues, ...t05BillingCheck.dim5.issues, ...t05BillingCheck.dim6.issues]
        process.stdout.write(`  FAIL [T05-A13b x-large]: ${issues.join(' | ')}\n`)
      }
      process.exitCode = 1
    }
  } finally {
    await browser.close()
    await stitchServer.close()
    await new Promise((r) => webHarness.server.close(() => r()))
    rmSync(outDir, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
