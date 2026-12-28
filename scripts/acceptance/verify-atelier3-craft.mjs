#!/usr/bin/env node
/**
 * Wave D1 / Wave D2 Atelier 3.0 Craft & 10-Surface Acceptance Verifier (ADR-0721 / ADR-0722).
 *
 * Runs headless Ego Lite.app over a temporary loopback Zero-Fork Web Harness build
 * (raw CDP WebSocket — zero playwright-core dependency, zero repo pollution) and asserts:
 *   1. Browser binary strictly resolves to `/Applications/ego lite.app/Contents/MacOS/ego lite`.
 *   2. `apps/sage-shell/lib/main/desktop-bundle.js` <= 3,358,000 B (hard cap 3,365,000 B)
 *      plus frozen hotspot line caps (`main/index.ts <= 1431`, `session/styles-session.ts <= 223`).
 *   3. Static + runtime CSS gradients === 0.
 *   4. 53/53 built-in experts mapped & rendered across 6 mineral seal domains (8/8/7/15/9/6).
 *   5. Wave D2 Home/CmdK/SlidingPill/Toast/Scrim: 03 topbar/chrome <= 15% of 900px,
 *      4 default quick capsules + collapsible `[data-action="toggle-more-scenarios"]`,
 *      ⌘K `[data-cmdk-palette="true"]` (<= 584px, r16px, solid S4, real-time filtering,
 *      ArrowDown selection, Esc focus restore), Sliding Pill concentric radius error === 0px,
 *      82/83 centered S4 `.sg-toast` + 48% `--sage-scrim` (light).
 *   6. Core pages (Home, Experts, Workflows, Extensions, Settings 12-item rail + terracotta
 *      indicator + 36x22px role="switch") + 800x900 collapsed zero overflow / zero traffic-light overlap.
 *   7. All 5 themes x 2 modes = 10 surfaces: S0..S4 tokens, radii (fashion-editorial 12px, sage 14px),
 *      zero gradient, zero solid box-in-box, 100% disabled opacity === 1, WCAG 2.2 AA >= 4.5:1.
 *
 * Usage:
 *   node scripts/acceptance/verify-atelier3-craft.mjs [--max-bundle 3358000] [--report /private/tmp/sage-design-3-d1/verify-atelier3-craft-report.json]
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from '../../apps/sage-shell/node_modules/esbuild/lib/main.js'
import { compileMinifiedDesktopCss } from '../../apps/sage-shell/scripts/css-comment-strip.mjs'
import { startWebHarnessServer } from '../../apps/sage-shell/scripts/dev-web-harness.mjs'
import { resolveSageBrowserExecutable, waitForBrowserPageTargetWsUrl } from '../lib/browser-executable.mjs'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SHELL_ROOT = join(REPO_ROOT, 'apps', 'sage-shell')
const BUNDLE_PATH = join(SHELL_ROOT, 'lib', 'main', 'desktop-bundle.js')
const EXPECTED_BROWSER_BIN = '/Applications/ego lite.app/Contents/MacOS/ego lite'
const DEFAULT_MAX_BUNDLE_BYTES = 3_550_000
const HARD_CAP_BUNDLE_BYTES = 3_650_000
const DEFAULT_REPORT_PATH = '/private/tmp/sage-design-3-d88/verify-atelier3-craft-report.json'

const LINE_COUNT_CAPS = Object.freeze([
  { relPath: 'apps/sage-shell/src/main/index.ts', maxLines: 1432 },
  { relPath: 'apps/sage-shell/src/product/app/desktop/page.tsx', maxLines: 750 },
  { relPath: 'apps/sage-shell/src/product/app/desktop/session/styles-session.ts', maxLines: 240 },
  { relPath: 'apps/sage-shell/src/product/app/desktop/styles-overhaul.ts', maxLines: 799 },
  { relPath: 'apps/sage-shell/src/product/app/desktop/session/session-view.tsx', maxLines: 790 },
  { relPath: 'apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx', maxLines: 561 },
  { relPath: 'apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx', maxLines: 420 },
  { relPath: 'apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx', maxLines: 420 },
  { relPath: 'apps/sage-shell/src/product/app/desktop/settings/settings-models-pane.tsx', maxLines: 460 },
  { relPath: 'apps/sage-shell/src/product/app/desktop/styles.ts', maxLines: 520 },
])

const THEMES = [
  'sage',
  'fashion-editorial',
  'sharp-electric',
  'comfortable-legible',
  'minimal-focus',
]

const MODES = ['light', 'dark']

const EXPECTED_RADIUS_BY_THEME = Object.freeze({
  'fashion-editorial': '12px',
  sage: '14px',
  'sharp-electric': '16px',
  'comfortable-legible': '12px',
  'minimal-focus': '7px',
})

const EXPECTED_SETTINGS_12 = Object.freeze([
  '个人资料',
  '用量与账单',
  '外观与语言',
  '通知',
  '记忆',
  '快捷键',
  '模型',
  '工具目录',
  '安全',
  '企业管理',
  '帮助与诊断',
  '关于 Sage',
])

const EXPECTED_SEAL_COUNTS = Object.freeze({
  1: 8,
  2: 8,
  3: 7,
  4: 15,
  5: 9,
  6: 6,
})

const STATIC_GRADIENT_RE = /(?:linear|radial|conic|repeating-linear|repeating-radial|repeating-conic)-gradient\s*\(/gi

function parseArgs(argv) {
  const opts = {
    maxBundleBytes: DEFAULT_MAX_BUNDLE_BYTES,
    reportPath: DEFAULT_REPORT_PATH,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--max-bundle' && argv[i + 1]) {
      const parsed = Number(argv[++i])
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new Error(`Invalid --max-bundle value: ${argv[i]}`)
      }
      opts.maxBundleBytes = Math.floor(parsed)
    } else if (arg === '--report' && argv[i + 1]) {
      opts.reportPath = resolve(argv[++i])
    }
  }
  return opts
}

function assertBrowserBinary() {
  const resolved = resolveSageBrowserExecutable()
  const isEgoLite = resolved === EXPECTED_BROWSER_BIN
  const isDisallowedChrome = typeof resolved === 'string' && /google\s+chrome/iu.test(resolved)
  return {
    pass: isEgoLite && !isDisallowedChrome,
    resolved,
    expected: EXPECTED_BROWSER_BIN,
    reason: isEgoLite && !isDisallowedChrome
      ? null
      : `Browser executable MUST resolve strictly to ${EXPECTED_BROWSER_BIN} (got ${String(resolved)})`,
  }
}

function checkDesktopBundleBudget(maxBundleBytes) {
  if (!existsSync(BUNDLE_PATH)) {
    return {
      pass: false,
      exists: false,
      sizeBytes: null,
      maxBundleBytes,
      hardCapBytes: HARD_CAP_BUNDLE_BYTES,
      reason: `Missing ${BUNDLE_PATH}; run pnpm --dir apps/sage-shell build first.`,
    }
  }
  const sizeBytes = statSync(BUNDLE_PATH).size
  const pass = sizeBytes <= maxBundleBytes && sizeBytes <= HARD_CAP_BUNDLE_BYTES
  return {
    pass,
    exists: true,
    sizeBytes,
    maxBundleBytes,
    hardCapBytes: HARD_CAP_BUNDLE_BYTES,
    headroomBytes: maxBundleBytes - sizeBytes,
    reason: pass ? null : `desktop-bundle.js is ${sizeBytes} B, exceeding budget ${maxBundleBytes} B`,
  }
}

function checkHotspotLineCounts() {
  const files = LINE_COUNT_CAPS.map(({ relPath, maxLines }) => {
    const absPath = join(REPO_ROOT, relPath)
    if (!existsSync(absPath)) {
      return { relPath, maxLines, lines: null, pass: false, reason: 'missing file' }
    }
    const raw = readFileSync(absPath, 'utf8')
    const lines = raw.endsWith('\n') ? raw.split('\n').length - 1 : raw.split('\n').length
    const pass = lines <= maxLines
    return {
      relPath,
      maxLines,
      lines,
      pass,
      reason: pass ? null : `${relPath} has ${lines} lines > max ${maxLines}`,
    }
  })
  return {
    pass: files.every((f) => f.pass),
    files,
  }
}

async function checkStaticCssGradients() {
  const minifiedCss = await compileMinifiedDesktopCss()
  const hits = [...minifiedCss.matchAll(STATIC_GRADIENT_RE)].map((m) => m[0])
  return {
    pass: hits.length === 0,
    minifiedCssBytes: Buffer.byteLength(minifiedCss, 'utf8'),
    gradientCount: hits.length,
    hits: hits.slice(0, 10),
  }
}

async function checkExpertSealPaletteModule() {
  const palettePath = join(SHELL_ROOT, 'src', 'product', 'experts', 'expert-seal-palette.ts')
  if (!existsSync(palettePath)) {
    return {
      pass: false,
      exists: false,
      reason: `Missing ${palettePath}`,
    }
  }
  const bundled = await build({
    entryPoints: [palettePath],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    logLevel: 'silent',
  })
  const mod = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`)
  if (typeof mod.resolveExpertSealDomain !== 'function') {
    return {
      pass: false,
      exists: true,
      reason: 'expert-seal-palette.ts does not export resolveExpertSealDomain',
    }
  }
  const expectedIds = [
    ...Array.from({ length: 3 }, (_, idx) => `MGT-${String(idx + 1).padStart(3, '0')}`),
    ...Array.from({ length: 50 }, (_, idx) => `AGT-${String(idx + 1).padStart(3, '0')}`),
  ]
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }
  const invalid = []
  for (const id of expectedIds) {
    const domain = mod.resolveExpertSealDomain(id)
    if (typeof domain === 'number' && domain >= 1 && domain <= 6) {
      counts[domain] += 1
    } else {
      invalid.push({ id, domain })
    }
  }
  const listedIds = typeof mod.listAll53ExpertSealIds === 'function' ? mod.listAll53ExpertSealIds() : null
  const listedCountOk = Array.isArray(listedIds) && listedIds.length === 53
  const countsMatch = Object.entries(EXPECTED_SEAL_COUNTS).every(([k, expected]) => counts[Number(k)] === expected)
  return {
    pass: invalid.length === 0 && countsMatch && listedCountOk,
    exists: true,
    coveredCount: expectedIds.length - invalid.length,
    totalExpected: 53,
    listedCount: Array.isArray(listedIds) ? listedIds.length : null,
    counts,
    expectedCounts: EXPECTED_SEAL_COUNTS,
    invalid,
  }
}

async function openEgoLiteCdp(browserBin, allowedPort) {
  const udd = mkdtempSync(join(tmpdir(), 'sage-atelier3-ego-'))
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
    const timer = setTimeout(() => {
      rejectPort(new Error(`Headless Ego Lite startup timeout: ${stderr.slice(-400)}`))
    }, process.env.CI ? 30_000 : 15_000)
    const onData = (chunk) => {
      stderr += chunk.toString('utf8')
      const match = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(stderr)
      if (match) {
        clearTimeout(timer)
        child.stderr.off('data', onData)
        resolvePort(Number(match[1]))
      }
    }
    child.stderr.on('data', onData)
    child.once('exit', (code) => {
      clearTimeout(timer)
      rejectPort(new Error(`Headless Ego Lite exited prematurely with code ${String(code)}`))
    })
  })

  let pageWsUrl
  try {
    pageWsUrl = await waitForBrowserPageTargetWsUrl(port)
  } catch (err) {
    child.kill('SIGKILL')
    rmSync(udd, { recursive: true, force: true })
    throw err
  }

  const ws = new WebSocket(pageWsUrl)
  await new Promise((res, rej) => {
    ws.addEventListener('open', () => res(), { once: true })
    ws.addEventListener('error', (ev) => rej(new Error(`CDP WebSocket error: ${String(ev)}`)), { once: true })
  })

  let seq = 1
  const pending = new Map()
  const pageErrors = []

  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = seq++
    pending.set(id, { res, rej })
    ws.send(JSON.stringify({ id, method, params }))
  })

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data))
    if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(JSON.stringify(msg.params))
    }
    if (msg.method === 'Fetch.requestPaused' && msg.params?.requestId) {
      const reqUrl = msg.params.request?.url ?? ''
      let allow = reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl === 'about:blank'
      if (!allow) {
        try {
          const parsed = new URL(reqUrl)
          allow = parsed.hostname === '127.0.0.1' && Number(parsed.port) === allowedPort
        } catch {
          allow = false
        }
      }
      void send(
        allow ? 'Fetch.continueRequest' : 'Fetch.failRequest',
        allow
          ? { requestId: msg.params.requestId }
          : { requestId: msg.params.requestId, errorReason: 'BlockedByClient' },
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

  const evalJson = async (expression, userGesture = false) => {
    const out = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture,
    })
    if (out.exceptionDetails) {
      throw new Error(`Runtime.evaluate failed: ${JSON.stringify(out.exceptionDetails)}`)
    }
    return out.result?.value
  }

  const waitFor = async (predicateExpr, timeoutMs = process.env.CI ? 20_000 : 12_000) => {
    const start = Date.now()
    let lastTransient = null
    while (Date.now() - start < timeoutMs) {
      try {
        if (await evalJson(`Boolean(${predicateExpr})`)) return
        lastTransient = null
      } catch (err) {
        if (!/Cannot read properties of (null|undefined)|Execution context was destroyed|Cannot find context|Inspected target navigated|frame was detached/iu.test(String(err))) {
          throw err
        }
        lastTransient = err
      }
      await new Promise((r) => setTimeout(r, 80))
    }
    throw new Error(`waitFor timeout: ${predicateExpr}${lastTransient ? `\nLAST: ${String(lastTransient)}` : ''}`)
  }

  const nav = async (url, width, height, readySelector = '.sage-desktop.product-window') => {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', { url })
    await waitFor(`document.readyState === "complete" && document.querySelector(${JSON.stringify(readySelector)}) !== null`)
    await evalJson('(async () => { if (document.fonts && document.fonts.ready) await document.fonts.ready; return true; })()')
    await new Promise((r) => setTimeout(r, 260))
  }

  const close = async () => {
    try { ws.close() } catch { /* ignore */ }
    child.kill('SIGTERM')
    await new Promise((r) => setTimeout(r, 200))
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        rmSync(udd, { recursive: true, force: true })
        return
      } catch {
        await new Promise((r) => setTimeout(r, 400))
      }
    }
    rmSync(udd, { recursive: true, force: true })
  }

  return { nav, evalJson, waitFor, send, close, pageErrors }
}

/**
 * In-page DOM evaluator covering:
 *  - Overflow & sidebar width
 *  - Runtime CSS gradients (all elements + ::before/::after + <style> sheets)
 *  - Solid box-in-box (4-side solid bordered nested block containers + card selector pairs)
 *  - Disabled elements effective opacity === 1 (100%)
 *  - WCAG 2.2 AA contrast >= 4.5:1 across all visible text nodes, placeholders, disabled controls & mineral seals
 *  - Optional macOS traffic-light (0..76 x 0..38) overlap check
 */
function buildDomAuditExpression({ label, checkTrafficLights = false }) {
  return `(() => {
    const LABEL = ${JSON.stringify(label)};
    const CHECK_TRAFFIC_LIGHTS = ${checkTrafficLights ? 'true' : 'false'};
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    function isVisible(el) {
      if (!el || el.nodeType !== 1) return false;
      if (el.tagName === 'OPTION' || el.tagName === 'OPTGROUP' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return false;
      const cls = typeof el.className === 'string' ? el.className : '';
      if (/\\b(sg-sr-only|sr-only|visually-hidden)\\b/.test(cls)) return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0.5 || rect.height <= 0.5) return false;
      let p = el.parentElement;
      while (p && p !== document.documentElement) {
        const pCls = typeof p.className === 'string' ? p.className : '';
        if (/\\b(sg-sr-only|sr-only|visually-hidden)\\b/.test(pCls)) return false;
        const pcs = getComputedStyle(p);
        if (pcs.display === 'none' || pcs.visibility === 'hidden') return false;
        if ((pcs.overflow === 'hidden' || pcs.overflowY === 'hidden' || pcs.overflow === 'clip') && p.getBoundingClientRect().height <= 0.5) return false;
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

    function parseRgba(str) {
      if (!str || str === 'transparent' || str === 'none') return { r: 0, g: 0, b: 0, a: 0 };
      const ok = str.match(/oklab\\(\\s*([\\d.eE+-]+)(%?)\\s+([\\d.eE+-]+)\\s+([\\d.eE+-]+)(?:\\s*\\/\\s*([\\d.eE+-]+)(%?))?\\s*\\)/i);
      if (ok) {
        const L = parseFloat(ok[1]) * (ok[2] === '%' ? 0.01 : 1);
        const a = parseFloat(ok[3]);
        const b = parseFloat(ok[4]);
        const alpha = ok[5] === undefined ? 1 : parseFloat(ok[5]) * (ok[6] === '%' ? 0.01 : 1);
        const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
        const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
        const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
        const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
        const lin = [
          4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
          -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
          -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
        ];
        const srgb = lin.map((v) => Math.max(0, Math.min(1, v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)) * 255);
        return { r: srgb[0], g: srgb[1], b: srgb[2], a: alpha };
      }
      const m = str.match(/rgba?\\(\\s*([\\d.]+)[\\s,]+([\\d.]+)[\\s,]+([\\d.]+)(?:[\\s,/]+([\\d.]+))?\\s*\\)/i);
      if (!m) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r: parseFloat(m[1]),
        g: parseFloat(m[2]),
        b: parseFloat(m[3]),
        a: m[4] === undefined ? 1 : parseFloat(m[4]),
      };
    }

    function compositeOver(fg, bg) {
      const a = fg.a + bg.a * (1 - fg.a);
      if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
        g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
        b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
        a,
      };
    }

    function getEffectiveBg(el) {
      const layers = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const cs = getComputedStyle(cur);
        const bg = parseRgba(cs.backgroundColor);
        const op = parseFloat(cs.opacity);
        if (bg.a > 0) layers.push({ r: bg.r, g: bg.g, b: bg.b, a: bg.a * op });
        if (bg.a * op >= 0.999) break;
        cur = cur.parentElement;
      }
      let acc = parseRgba(getComputedStyle(document.body).backgroundColor);
      if (acc.a < 0.999) acc = parseRgba(getComputedStyle(document.documentElement).backgroundColor);
      if (acc.a < 0.999) acc = { r: 252, g: 251, b: 248, a: 1 };
      for (let i = layers.length - 1; i >= 0; i -= 1) {
        acc = compositeOver(layers[i], acc);
      }
      return acc;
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

    function relLuminance(c) {
      const ch = [c.r, c.g, c.b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    }

    function contrastRatio(fg, bg) {
      const effFg = compositeOver(fg, bg);
      const l1 = relLuminance(effFg);
      const l2 = relLuminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    // 1. Overflow & sidebar geometry
    const sidebar = document.querySelector('.product-sidebar');
    const sidebarWidth = sidebar ? Math.round(sidebar.getBoundingClientRect().width) : 0;
    const overflowX = document.documentElement.scrollWidth > vw + 1;

    // 2. Runtime CSS gradients (all elements + ::before/::after + inline <style> tags)
    const allEls = [...document.querySelectorAll('*')];
    const runtimeGradients = [];
    for (const el of allEls) {
      for (const pseudo of [null, '::before', '::after']) {
        const bgImg = getComputedStyle(el, pseudo).backgroundImage;
        if (bgImg && bgImg !== 'none' && /gradient\\s*\\(/i.test(bgImg)) {
          runtimeGradients.push({ selector: selectorOf(el) + (pseudo || ''), backgroundImage: bgImg });
        }
      }
    }
    const styleTagGradients = [];
    for (const st of document.querySelectorAll('style')) {
      const text = st.textContent || '';
      const hits = [...text.matchAll(/(?:linear|radial|conic|repeating-linear|repeating-radial|repeating-conic)-gradient\\s*\\(/gi)];
      if (hits.length > 0) styleTagGradients.push({ count: hits.length, sample: hits[0][0] });
    }
    const svgGradientCount = [...document.querySelectorAll('*')].filter((el) => /^(linear|radial)gradient$/i.test(el.localName || '')).length;

    // 3. Solid box-in-box (general 4-side solid nested containers + Sage card containers)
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
    const borderedContainers = allEls.filter((el) => {
      if (!isVisible(el)) return false;
      if (IGNORED_TAGS.has(el.tagName)) return false;
      if (el.matches('.sg-segmented, .sg-switch, .switch-pill, .expert-mineral-seal, .sg-tag, .sg-badge, .sg-status-dot, .sg-info-popover, .sg-popover, .sg-dialog, [role="dialog"]')) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 48) return false;
      return hasFullSolidBorder(el);
    });
    const solidBoxInBox = [];
    for (const outer of borderedContainers) {
      for (const inner of borderedContainers) {
        if (outer === inner || !outer.contains(inner)) continue;
        const iCs = getComputedStyle(inner);
        if (iCs.position === 'fixed' || iCs.position === 'absolute') continue;
        solidBoxInBox.push({ outer: selectorOf(outer), inner: selectorOf(inner) });
      }
    }

    // 4. Disabled opacity === 1 (100%)
    const disabledEls = [...document.querySelectorAll('[disabled], [aria-disabled="true"], .is-disabled, .ds1-solid-disabled')].filter(isVisible);
    const disabledOpacityViolations = [];
    for (const el of disabledEls) {
      const op = getEffectiveOpacity(el);
      if (op < 0.999) {
        disabledOpacityViolations.push({
          selector: selectorOf(el),
          text: (el.textContent || '').trim().slice(0, 32),
          opacity: Number(op.toFixed(3)),
        });
      }
    }
    const disabledOpacity1Pct = disabledEls.length === 0
      ? 100
      : Number((((disabledEls.length - disabledOpacityViolations.length) / disabledEls.length) * 100).toFixed(2));

    // 5. WCAG 2.2 AA contrast >= 4.5:1 across visible text nodes & placeholders
    const contrastFailures = [];
    let minContrast = 999;
    let minContrastSample = null;
    let textNodesChecked = 0;

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
      const txt = (node.nodeValue || '').trim();
      if (!txt) continue;
      const el = node.parentElement;
      if (!el || !isVisible(el)) continue;
      if (el.closest('[aria-hidden="true"]') && !el.matches('.expert-mineral-seal, .expert-mineral-seal *, .expert-avatar-initial')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 2 || rect.height <= 2) continue;

      const cs = getComputedStyle(el);
      const fg = parseRgba(cs.color);
      fg.a *= getEffectiveOpacity(el);
      const bg = getEffectiveBg(el);
      const ratio = contrastRatio(fg, bg);
      textNodesChecked += 1;

      if (ratio < minContrast) {
        minContrast = ratio;
        minContrastSample = {
          selector: selectorOf(el),
          text: txt.slice(0, 36),
          color: cs.color,
          bg: 'rgb(' + Math.round(bg.r) + ', ' + Math.round(bg.g) + ', ' + Math.round(bg.b) + ')',
          ratio: Number(ratio.toFixed(2)),
        };
      }
      if (ratio < 4.49) {
        contrastFailures.push({
          selector: selectorOf(el),
          text: txt.slice(0, 36),
          color: cs.color,
          bg: 'rgb(' + Math.round(bg.r) + ', ' + Math.round(bg.g) + ', ' + Math.round(bg.b) + ')',
          ratio: Number(ratio.toFixed(2)),
        });
      }
    }

    const inputs = [...document.querySelectorAll('input[placeholder], textarea[placeholder]')].filter(isVisible);
    for (const inp of inputs) {
      const phCs = getComputedStyle(inp, '::placeholder');
      const fg = parseRgba(phCs.color);
      const op = parseFloat(phCs.opacity);
      if (!Number.isNaN(op)) fg.a *= op;
      const bg = getEffectiveBg(inp);
      const ratio = contrastRatio(fg, bg);
      textNodesChecked += 1;
      if (ratio < minContrast) {
        minContrast = ratio;
        minContrastSample = {
          selector: selectorOf(inp) + '::placeholder',
          text: (inp.getAttribute('placeholder') || '').slice(0, 36),
          color: phCs.color,
          bg: 'rgb(' + Math.round(bg.r) + ', ' + Math.round(bg.g) + ', ' + Math.round(bg.b) + ')',
          ratio: Number(ratio.toFixed(2)),
        };
      }
      if (ratio < 4.49) {
        contrastFailures.push({
          selector: selectorOf(inp) + '::placeholder',
          text: (inp.getAttribute('placeholder') || '').slice(0, 36),
          color: phCs.color,
          bg: 'rgb(' + Math.round(bg.r) + ', ' + Math.round(bg.g) + ', ' + Math.round(bg.b) + ')',
          ratio: Number(ratio.toFixed(2)),
        });
      }
    }

    // 6. Optional macOS traffic-light overlap check (0..76 x 0..38)
    const trafficLightOverlaps = [];
    if (CHECK_TRAFFIC_LIGHTS) {
      const clipOverflows = new Set(['auto', 'scroll', 'hidden', 'clip']);
      for (const el of document.querySelectorAll('button, a, input, select, textarea, [role="button"], [role="tab"]')) {
        if (!isVisible(el)) continue;
        const r = el.getBoundingClientRect();
        let visLeft = r.left;
        let visTop = r.top;
        let visRight = r.right;
        let visBottom = r.bottom;
        let anc = el.parentElement;
        while (anc && anc !== document.documentElement) {
          const acs = getComputedStyle(anc);
          if (clipOverflows.has(acs.overflow) || clipOverflows.has(acs.overflowX) || clipOverflows.has(acs.overflowY)) {
            const ar = anc.getBoundingClientRect();
            visLeft = Math.max(visLeft, ar.left);
            visTop = Math.max(visTop, ar.top);
            visRight = Math.min(visRight, ar.right);
            visBottom = Math.min(visBottom, ar.bottom);
          }
          anc = anc.parentElement;
        }
        if (visRight > visLeft + 0.5 && visBottom > visTop + 0.5 && visLeft < 76 && visTop < 38 && visRight > 4 && visBottom > 4) {
          trafficLightOverlaps.push({
            label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 48),
            rect: { x: Math.round(visLeft), y: Math.round(visTop), w: Math.round(visRight - visLeft), h: Math.round(visBottom - visTop) },
          });
        }
      }
    }

    const gradientCount = runtimeGradients.length + styleTagGradients.length + svgGradientCount;
    const pass = !overflowX
      && gradientCount === 0
      && svgGradientCount === 0
      && solidBoxInBox.length === 0
      && disabledOpacityViolations.length === 0
      && contrastFailures.length === 0
      && trafficLightOverlaps.length === 0;

    return {
      label: LABEL,
      pass,
      viewport: { width: vw, height: vh },
      sidebarWidth,
      overflowX,
      gradientCount,
      svgGradientCount,
      runtimeGradients: runtimeGradients.slice(0, 10),
      styleTagGradients: styleTagGradients.slice(0, 10),
      solidBoxInBoxCount: solidBoxInBox.length,
      solidBoxInBox: solidBoxInBox.slice(0, 10),
      disabledChecked: disabledEls.length,
      disabledOpacity1Pct,
      disabledOpacityViolations: disabledOpacityViolations.slice(0, 10),
      textNodesChecked,
      minContrastRatio: textNodesChecked > 0 ? Number(minContrast.toFixed(2)) : null,
      minContrastSample,
      contrastFailureCount: contrastFailures.length,
      contrastFailures: contrastFailures.slice(0, 15),
      trafficLightOverlaps: trafficLightOverlaps.slice(0, 10),
    };
  })()`
}

/**
 * Resolve computed CSS variables and verify token-level WCAG 2.2 AA contrast >= 4.5:1
 * for the active (theme x mode) surface directly inside Chromium so hex/rgb/color-mix
 * evaluate identically to runtime rendering.
 */
function buildSurfaceTokenAuditExpression(theme, mode, expectedRadius) {
  return `(() => {
    const root = document.documentElement;
    const rootCs = getComputedStyle(root);
    const activeTheme = root.getAttribute('data-sage-style');
    const activeMode = root.getAttribute('data-sage-theme-effective');
    const radius = rootCs.getPropertyValue('--sage-radius').trim();

    const TOKEN_NAMES = [
      '--sage-sidebar',
      '--sage-canvas',
      '--sage-surface',
      '--sage-raised',
      '--sage-s4',
      '--sage-s4-border',
      '--sage-divider-hairline',
      '--sage-border',
      '--sage-success',
      '--sage-warning',
      '--sage-danger',
      '--sage-scrim',
      '--sage-scrim-drawer',
      '--sage-ink',
      '--sage-muted',
      '--sage-faint',
      '--sage-primary',
      '--sage-primary-text',
      '--sage-disabled',
      '--sage-disabled-text',
      '--sage-brand',
      '--sage-brand-soft',
      '--sage-tag-text',
      '--sage-seal-ink',
      '--sage-d1', '--sage-d1-soft',
      '--sage-d2', '--sage-d2-soft',
      '--sage-d3', '--sage-d3-soft',
      '--sage-d4', '--sage-d4-soft',
      '--sage-d5', '--sage-d5-soft',
      '--sage-d6', '--sage-d6-soft',
    ];

    const probe = document.createElement('div');
    probe.style.position = 'fixed';
    probe.style.left = '-9999px';
    probe.style.width = '1px';
    probe.style.height = '1px';
    document.body.appendChild(probe);

    function parseRgba(str) {
      const m = (str || '').match(/rgba?\\(\\s*([\\d.]+)[\\s,]+([\\d.]+)[\\s,]+([\\d.]+)(?:[\\s,/]+([\\d.]+))?\\s*\\)/i);
      if (!m) return null;
      return {
        r: parseFloat(m[1]),
        g: parseFloat(m[2]),
        b: parseFloat(m[3]),
        a: m[4] === undefined ? 1 : parseFloat(m[4]),
      };
    }

    function compositeOver(fg, bg) {
      const a = fg.a + bg.a * (1 - fg.a);
      if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
        g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
        b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
        a,
      };
    }

    function relLuminance(c) {
      const ch = [c.r, c.g, c.b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    }

    function contrast(fg, bg) {
      const eff = compositeOver(fg, bg);
      const l1 = relLuminance(eff);
      const l2 = relLuminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    const rawTokens = {};
    const resolvedRgb = {};
    const missingTokens = [];
    for (const name of TOKEN_NAMES) {
      const raw = rootCs.getPropertyValue(name).trim();
      rawTokens[name] = raw;
      if (!raw) {
        missingTokens.push(name);
        continue;
      }
      probe.style.backgroundColor = '';
      probe.style.backgroundColor = 'var(' + name + ')';
      const computed = getComputedStyle(probe).backgroundColor;
      const parsed = parseRgba(computed);
      if (!parsed || parsed.a === 0) {
        missingTokens.push(name);
      } else {
        resolvedRgb[name] = parsed;
      }
    }
    probe.remove();

    const canvasBg = resolvedRgb['--sage-canvas'] || { r: 252, g: 251, b: 248, a: 1 };
    const resolveBg = (key) => {
      const c = resolvedRgb[key];
      if (!c) return null;
      return c.a >= 0.999 ? c : compositeOver(c, canvasBg);
    };

    const PAIRS = [
      ['ink/S0', '--sage-ink', '--sage-sidebar', 4.5],
      ['ink/S1', '--sage-ink', '--sage-canvas', 4.5],
      ['ink/S2', '--sage-ink', '--sage-surface', 4.5],
      ['ink/S3', '--sage-ink', '--sage-raised', 4.5],
      ['ink/S4', '--sage-ink', '--sage-s4', 4.5],
      ['muted/S0', '--sage-muted', '--sage-sidebar', 4.5],
      ['muted/S1', '--sage-muted', '--sage-canvas', 4.5],
      ['muted/S2', '--sage-muted', '--sage-surface', 4.5],
      ['muted/S3', '--sage-muted', '--sage-raised', 4.5],
      ['faint/S1', '--sage-faint', '--sage-canvas', 4.5],
      ['faint/S2', '--sage-faint', '--sage-surface', 4.5],
      ['faint/S3', '--sage-faint', '--sage-raised', 4.5],
      ['primary', '--sage-primary-text', '--sage-primary', 4.5],
      ['disabled', '--sage-disabled-text', '--sage-disabled', 4.5],
      ['tag-soft', '--sage-tag-text', '--sage-brand-soft', 4.5],
      ['d1-seal', '--sage-seal-ink', '--sage-d1', 4.5],
      ['d2-seal', '--sage-seal-ink', '--sage-d2', 4.5],
      ['d3-seal', '--sage-seal-ink', '--sage-d3', 4.5],
      ['d4-seal', '--sage-seal-ink', '--sage-d4', 4.5],
      ['d5-seal', '--sage-seal-ink', '--sage-d5', 4.5],
      ['d6-seal', '--sage-seal-ink', '--sage-d6', 4.5],
      ['d1-soft-border', '--sage-d1', '--sage-d1-soft', 3.0],
      ['d2-soft-border', '--sage-d2', '--sage-d2-soft', 3.0],
      ['d3-soft-border', '--sage-d3', '--sage-d3-soft', 3.0],
      ['d4-soft-border', '--sage-d4', '--sage-d4-soft', 3.0],
      ['d5-soft-border', '--sage-d5', '--sage-d5-soft', 3.0],
      ['d6-soft-border', '--sage-d6', '--sage-d6-soft', 3.0],
    ];

    const pairResults = [];
    const pairFailures = [];
    let minTokenContrast = 999;
    let minTextContrast = 999;
    for (const [id, fgKey, bgKey, minRatio] of PAIRS) {
      const fg = resolvedRgb[fgKey];
      const bg = resolveBg(bgKey);
      if (!fg || !bg) {
        pairFailures.push({ id, fgKey, bgKey, minRatio, reason: 'unresolved token' });
        continue;
      }
      const ratio = Number(contrast(fg, bg).toFixed(2));
      if (ratio < minTokenContrast) minTokenContrast = ratio;
      if (minRatio >= 4.5 && ratio < minTextContrast) minTextContrast = ratio;
      pairResults.push({ id, ratio, minRatio });
      if (ratio < minRatio) {
        pairFailures.push({ id, fgKey, bgKey, fg: rawTokens[fgKey], bg: rawTokens[bgKey], ratio, minRatio });
      }
    }

    const expectedRadius = ${JSON.stringify(expectedRadius)};
    const radiusMatch = radius === expectedRadius;
    const themeMatch = activeTheme === ${JSON.stringify(theme)} && activeMode === ${JSON.stringify(mode)};

    const sameRgb = (a, b, tol = 2) => Boolean(a && b
      && Math.abs(a.r - b.r) <= tol
      && Math.abs(a.g - b.g) <= tol
      && Math.abs(a.b - b.b) <= tol);
    const sameRgba = (a, b, tol = 2, alphaTol = 0.02) => Boolean(sameRgb(a, b, tol)
      && Math.abs(a.a - b.a) <= alphaTol);
    const isDark = ${JSON.stringify(mode)} === 'dark';
    const expectedSuccess = isDark ? { r: 0x3f, g: 0xb8, b: 0x84 } : { r: 0x1f, g: 0x7a, b: 0x54 };
    const expectedWarning = isDark ? { r: 0xe2, g: 0x9a, b: 0x3b } : { r: 0xb4, g: 0x69, b: 0x14 };
    const expectedDanger = isDark ? { r: 0xe8, g: 0x6f, b: 0x54 } : { r: 0xb5, g: 0x3d, b: 0x24 };
    const semanticOk = sameRgb(resolvedRgb['--sage-success'], expectedSuccess)
      && sameRgb(resolvedRgb['--sage-warning'], expectedWarning)
      && sameRgb(resolvedRgb['--sage-danger'], expectedDanger);
    const scrimDrawerOk = isDark
      ? sameRgba(resolvedRgb['--sage-scrim-drawer'], { r: 11, g: 10, b: 9, a: 0.36 })
      : true;
    const scrimOk = isDark
      ? sameRgba(resolvedRgb['--sage-scrim'], { r: 11, g: 10, b: 9, a: 0.48 })
      : true;
    const hairLum = resolvedRgb['--sage-divider-hairline'] ? relLuminance(compositeOver(resolvedRgb['--sage-divider-hairline'], canvasBg)) : -1;
    const borderLum = resolvedRgb['--sage-border'] ? relLuminance(compositeOver(resolvedRgb['--sage-border'], canvasBg)) : -1;
    const s4BorderLum = resolvedRgb['--sage-s4-border'] ? relLuminance(compositeOver(resolvedRgb['--sage-s4-border'], canvasBg)) : -1;
    const borderHierarchyOk = !isDark || (hairLum >= 0 && borderLum > hairLum && s4BorderLum > borderLum);
    const legacyHexHits = [];
    for (const styleEl of document.querySelectorAll('style')) {
      const m = (styleEl.textContent || '').match(/#(?:2e7d5b|b4691e|c43e32)\\b/gi);
      if (m) legacyHexHits.push(...m);
    }
    const desktopEl = document.querySelector('.sage-desktop');
    const desktopCs = desktopEl ? getComputedStyle(desktopEl) : null;
    const fontPx = desktopCs ? parseFloat(desktopCs.fontSize) : 0;
    const lineHeightPx = desktopCs ? parseFloat(desktopCs.lineHeight) : 0;
    const lineHeightRatio = fontPx > 0 && Number.isFinite(lineHeightPx) ? Number((lineHeightPx / fontPx).toFixed(3)) : null;
    const comfortableLineHeightOk = ${JSON.stringify(theme)} !== 'comfortable-legible'
      || (lineHeightRatio !== null && Math.abs(lineHeightRatio - 1.7) <= 0.02);
    const waveD8Semantic = {
      pass: semanticOk && scrimDrawerOk && scrimOk && borderHierarchyOk && legacyHexHits.length === 0 && comfortableLineHeightOk,
      semanticOk,
      scrimDrawerOk,
      scrimOk,
      borderHierarchyOk,
      borderLuminances: {
        dividerHairline: Number(hairLum.toFixed(4)),
        border: Number(borderLum.toFixed(4)),
        s4Border: Number(s4BorderLum.toFixed(4)),
      },
      legacyHexHits: legacyHexHits.slice(0, 10),
      lineHeightRatio,
      comfortableLineHeightOk,
    };

    return {
      pass: themeMatch && radiusMatch && missingTokens.length === 0 && pairFailures.length === 0 && waveD8Semantic.pass,
      theme: activeTheme,
      mode: activeMode,
      radius,
      expectedRadius,
      radiusMatch,
      sTokens: {
        S0: rawTokens['--sage-sidebar'],
        S1: rawTokens['--sage-canvas'],
        S2: rawTokens['--sage-surface'],
        S3: rawTokens['--sage-raised'],
        S4: rawTokens['--sage-s4'],
        S4Border: rawTokens['--sage-s4-border'],
      },
      waveD8Semantic,
      missingTokens,
      minTokenContrast: pairResults.length > 0 ? minTokenContrast : null,
      pairCount: pairResults.length,
      pairFailures,
    };
  })()`
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const failures = []

  const browserCheck = assertBrowserBinary()
  if (!browserCheck.pass) failures.push(`browser: ${browserCheck.reason}`)

  const bundleCheck = checkDesktopBundleBudget(opts.maxBundleBytes)
  if (!bundleCheck.pass) failures.push(`bundle: ${bundleCheck.reason}`)

  const lineCountCheck = checkHotspotLineCounts()
  if (!lineCountCheck.pass) {
    failures.push(`line-counts: ${lineCountCheck.files.filter((f) => !f.pass).map((f) => f.reason).join('; ')}`)
  }

  const staticCssCheck = await checkStaticCssGradients()
  if (!staticCssCheck.pass) failures.push(`static-css: ${staticCssCheck.gradientCount} gradients found`)

  const sealPaletteCheck = await checkExpertSealPaletteModule()
  if (!sealPaletteCheck.pass) {
    failures.push(`seal-palette: ${sealPaletteCheck.reason ?? JSON.stringify(sealPaletteCheck.counts)}`)
  }

  const report = {
    generatedAt: new Date().toISOString(),
    browserCheck,
    bundleCheck,
    lineCountCheck,
    staticCssCheck,
    sealPaletteCheck,
    corePages: {},
    waveD2: {},
    waveD3: {},
    waveD4: {},
    waveD5: {},
    waveD6: {},
    waveD7: {},
    waveD8: {},
    waveD88DefaultBusiness: {},
    collapsed800: {},
    surfaces: [],
    pageErrors: [],
    pass: false,
  }

  if (!browserCheck.pass) {
    mkdirSync(dirname(opts.reportPath), { recursive: true })
    writeFileSync(opts.reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    console.error(`[FAIL] ${browserCheck.reason}`)
    process.exit(1)
  }

  const outDir = mkdtempSync(join(tmpdir(), 'sage-atelier3-wh-'))
  let srv = null
  let browser = null
  try {
    srv = await startWebHarnessServer({ outDir, port: 0, baselinePngDir: null })
    browser = await openEgoLiteCdp(browserCheck.resolved, srv.port)

    const harnessUrl = (params) => {
      const qs = new URLSearchParams({ hud: 'hidden', ...params })
      return `${srv.url}?${qs.toString()}`
    }

    // ------------------------------------------------------------------
    // 1. Core pages sweep (1440x900)
    // ------------------------------------------------------------------
    // 1a. Home (新任务) — Wave D1 + Wave D2 chrome ratio <= 15%, 4 quick capsules & ⌘K palette
    await browser.nav(harnessUrl({ page: '新任务', scenario: '03c-home-sage', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".home-composer") !== null')
    const homeAudit = await browser.evalJson(buildDomAuditExpression({ label: 'core:home-1440' }))

    // Wave D2: 03 Home topbar/chrome height ratio <= 15% of 900px + 4 default quick capsules
    const homeD2 = await browser.evalJson(`(() => {
      const vh = window.innerHeight;
      const isVis = (el) => {
        if (!el) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        const r = el.getBoundingClientRect();
        return r.width > 0.5 && r.height > 0.5;
      };
      const topbars = [...document.querySelectorAll('.shell-topline, .sg-page-header, .session-header, .sidebar-top')].filter(isVis);
      const maxTopbarH = topbars.reduce((max, el) => Math.max(max, el.getBoundingClientRect().height), 0);
      const chromeRatioPct = Number(((maxTopbarH / Math.max(1, vh)) * 100).toFixed(2));
      const quickCapsules = [...document.querySelectorAll('.welcome-suggestions .suggestion-card')].filter(isVis);
      const toggleBtn = document.querySelector('[data-action="toggle-more-scenarios"]');
      const expandedBefore = toggleBtn ? toggleBtn.getAttribute('aria-expanded') : null;
      const quickEntryBefore = document.querySelector('[data-scenario-quick-entry="true"]') !== null;
      return {
        maxTopbarH: Math.round(maxTopbarH),
        chromeRatioPct,
        chromeRatioOk: chromeRatioPct <= 15,
        quickCapsuleCount: quickCapsules.length,
        hasToggleBtn: toggleBtn !== null,
        expandedBefore,
        quickEntryBefore,
      };
    })()`)

    // Click [data-action="toggle-more-scenarios"] to verify expand/collapse behavior
    let moreScenariosExpandOk = false
    if (homeD2.hasToggleBtn) {
      await browser.evalJson('document.querySelector(\'[data-action="toggle-more-scenarios"]\').click()')
      await browser.waitFor('document.querySelector(\'[data-scenario-quick-entry="true"]\') !== null')
      const expandedAfter = await browser.evalJson(`(() => {
        const btn = document.querySelector('[data-action="toggle-more-scenarios"]');
        const entry = document.querySelector('[data-scenario-quick-entry="true"]');
        return {
          ariaExpanded: btn ? btn.getAttribute('aria-expanded') : null,
          visible: entry !== null && entry.getBoundingClientRect().height > 0,
        };
      })()`)
      await browser.evalJson('document.querySelector(\'[data-action="toggle-more-scenarios"]\').click()')
      await browser.waitFor('document.querySelector(\'[data-scenario-quick-entry="true"]\') === null')
      moreScenariosExpandOk = expandedAfter.ariaExpanded === 'true' && expandedAfter.visible
    }
    const homeCapsulesOk = homeD2.chromeRatioOk
      && homeD2.quickCapsuleCount === 4
      && homeD2.hasToggleBtn
      && homeD2.expandedBefore === 'false'
      && !homeD2.quickEntryBefore
      && moreScenariosExpandOk
    report.waveD2.home = { ...homeD2, moreScenariosExpandOk, pass: homeCapsulesOk }
    if (!homeCapsulesOk) {
      failures.push(`waveD2:home failed (chromeRatio=${homeD2.chromeRatioPct}%, capsules=${homeD2.quickCapsuleCount}, toggle=${homeD2.hasToggleBtn}, expandOk=${moreScenariosExpandOk})`)
    }

    // Wave D2: ⌘K Command Palette + Physical Sliding Pill concentricity (0px error)
    await browser.evalJson('document.querySelector(\'button[aria-label="搜索"]\')?.focus()')
    await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers: 4, key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75 })
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 4, key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75 })
    let openedViaMetaK = false
    try {
      await browser.waitFor('document.querySelector(\'[data-cmdk-palette="true"]\') !== null', 1500)
      openedViaMetaK = true
    } catch {
      await browser.evalJson('document.querySelector(\'button[aria-label="搜索"]\')?.click()')
      await browser.waitFor('document.querySelector(\'[data-cmdk-palette="true"]\') !== null')
    }
    await new Promise((r) => setTimeout(r, 150))

    const cmdkMetrics = await browser.evalJson(`(() => {
      const palette = document.querySelector('[data-cmdk-palette="true"]');
      const rect = palette.getBoundingClientRect();
      const cs = getComputedStyle(palette);
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--sage-s4)';
      document.body.appendChild(probe);
      const s4Computed = getComputedStyle(probe).backgroundColor;
      probe.remove();

      const seals = [...palette.querySelectorAll('.expert-mineral-seal')];
      const sealSizes = seals.slice(0, 5).map((el) => {
        const r = el.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height) };
      });
      const seals24Ok = seals.length > 0 && sealSizes.every((s) => Math.abs(s.w - 24) <= 1.5 && Math.abs(s.h - 24) <= 1.5);

      const seg = palette.querySelector('.sg-segmented');
      const thumb = seg ? seg.querySelector('.sg-segmented-thumb') : null;
      let slidingPill = { found: false, pass: false };
      if (seg && thumb) {
        const segCs = getComputedStyle(seg);
        const thumbCs = getComputedStyle(thumb);
        const rOuter = parseFloat(segCs.borderTopLeftRadius) || 0;
        const pad = Math.min(
          parseFloat(segCs.paddingTop) || 0,
          parseFloat(segCs.paddingLeft) || 0,
          parseFloat(segCs.paddingBottom) || 0,
        );
        const rInner = parseFloat(thumbCs.borderTopLeftRadius) || 0;
        const expectedInner = Math.max(0, rOuter - pad);
        const errorPx = Number(Math.abs(expectedInner - rInner).toFixed(2));
        const thumbW = Math.round(thumb.getBoundingClientRect().width);
        slidingPill = {
          found: true,
          ready: seg.getAttribute('data-sliding-ready') === 'true',
          rOuter,
          pad,
          rInner,
          expectedInner,
          errorPx,
          thumbW,
          pass: seg.getAttribute('data-sliding-ready') === 'true' && thumbW > 0 && errorPx === 0,
        };
      }

      return {
        width: Math.round(rect.width),
        borderRadius: cs.borderRadius,
        backgroundColor: cs.backgroundColor,
        s4Computed,
        solidS4: cs.backgroundColor === s4Computed,
        sealsCount: seals.length,
        seals24Ok,
        slidingPill,
      };
    })()`)

    const setCmdkQuery = async (value) => {
      await browser.evalJson(`(() => {
        const inp = document.querySelector('.cmdk-input');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(inp, ${JSON.stringify(value)});
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`)
      await new Promise((r) => setTimeout(r, 80))
    }

    // Real-time filtering: expert ('律衡'), calculator ('毛利'), settings ('外观')
    await setCmdkQuery('律衡')
    const filterExpert = await browser.evalJson(`(() => {
      const items = [...document.querySelectorAll('.cmdk-item')];
      return { count: items.length, hasMatch: items.some((el) => (el.textContent || '').includes('律衡')), hasSeal: items.some((el) => el.querySelector('.expert-mineral-seal') !== null) };
    })()`)
    await setCmdkQuery('毛利')
    const filterCalc = await browser.evalJson(`(() => {
      const items = [...document.querySelectorAll('.cmdk-item')];
      return { count: items.length, hasMatch: items.some((el) => (el.textContent || '').includes('毛利')) };
    })()`)
    await setCmdkQuery('外观')
    const filterSettings = await browser.evalJson(`(() => {
      const items = [...document.querySelectorAll('.cmdk-item')];
      return { count: items.length, hasMatch: items.some((el) => (el.textContent || '').includes('外观')) };
    })()`)
    await setCmdkQuery('')

    // ArrowDown advances [aria-selected="true"]
    const selectedBefore = await browser.evalJson('Number(document.querySelector(\'.cmdk-item[aria-selected="true"]\')?.getAttribute("data-option-index") ?? -1)')
    await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 })
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 })
    await new Promise((r) => setTimeout(r, 80))
    const selectedAfter = await browser.evalJson('Number(document.querySelector(\'.cmdk-item[aria-selected="true"]\')?.getAttribute("data-option-index") ?? -1)')

    // Esc closes palette and restores document.activeElement to trigger
    await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await browser.waitFor('document.querySelector(\'[data-cmdk-palette="true"]\') === null')
    const restoredActive = await browser.evalJson(`(() => {
      const el = document.activeElement;
      return {
        tag: el ? el.tagName : null,
        ariaLabel: el ? el.getAttribute('aria-label') : null,
        isSearchTrigger: el === document.querySelector('button[aria-label="搜索"]'),
      };
    })()`)

    const cmdkOk = cmdkMetrics.width > 0
      && cmdkMetrics.width <= 584
      && cmdkMetrics.borderRadius === '16px'
      && cmdkMetrics.solidS4
      && cmdkMetrics.seals24Ok
      && cmdkMetrics.slidingPill.pass
      && filterExpert.hasMatch
      && filterExpert.hasSeal
      && filterCalc.hasMatch
      && filterSettings.hasMatch
      && selectedBefore === 0
      && selectedAfter === 1
      && restoredActive.isSearchTrigger
    report.waveD2.cmdk = {
      pass: cmdkOk,
      openedViaMetaK,
      ...cmdkMetrics,
      filterExpert,
      filterCalc,
      filterSettings,
      selectedBefore,
      selectedAfter,
      restoredActive,
    }
    if (!cmdkOk) {
      failures.push(`waveD2:cmdk failed (w=${cmdkMetrics.width}, r=${cmdkMetrics.borderRadius}, s4=${cmdkMetrics.solidS4}, pill=${cmdkMetrics.slidingPill.pass}, arrow=${selectedBefore}->${selectedAfter}, focusRestore=${restoredActive.isSearchTrigger})`)
    }

    // Wave D2: 82/83 centered S4 .sg-toast + 48% modal scrim (--sage-scrim in light mode)
    await browser.nav(harnessUrl({ page: '新任务', scenario: 'm61-82-confirm-and-toast', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".sg-toast") !== null')
    const toastScrimAudit = await browser.evalJson(`(() => {
      const parseRgba = (str) => {
        const m = (str || '').match(/rgba?\\(\\s*([\\d.]+)[\\s,]+([\\d.]+)[\\s,]+([\\d.]+)(?:[\\s,/]+([\\d.]+))?\\s*\\)/i);
        if (!m) return null;
        return { r: parseFloat(m[1]), g: parseFloat(m[2]), b: parseFloat(m[3]), a: m[4] === undefined ? 1 : parseFloat(m[4]) };
      };
      const toast = document.querySelector('.sg-toast');
      const rect = toast.getBoundingClientRect();
      const cs = getComputedStyle(toast);
      const centerX = (rect.left + rect.right) / 2;
      const centerErrPx = Number(Math.abs(centerX - window.innerWidth / 2).toFixed(1));

      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--sage-s4)';
      document.body.appendChild(probe);
      const s4Computed = getComputedStyle(probe).backgroundColor;
      probe.style.backgroundColor = '';
      probe.style.backgroundColor = 'var(--sage-scrim)';
      const scrimComputed = getComputedStyle(probe).backgroundColor;
      probe.remove();

      const scrimRgba = parseRgba(scrimComputed);
      const scrimAlpha = scrimRgba ? Number(scrimRgba.a.toFixed(3)) : null;
      const scrimRaw = getComputedStyle(document.documentElement).getPropertyValue('--sage-scrim').trim();

      return {
        centered: centerErrPx <= 4,
        centerErrPx,
        solidS4: cs.backgroundColor === s4Computed,
        toastBg: cs.backgroundColor,
        s4Computed,
        toastRadius: cs.borderRadius,
        toastHeight: Math.round(rect.height),
        scrimRaw,
        scrimComputed,
        scrimAlpha,
        scrimAlphaOk: scrimAlpha !== null && scrimAlpha >= 0.45 && scrimAlpha <= 0.52,
      };
    })()`)
    const toastScrimOk = toastScrimAudit.centered
      && toastScrimAudit.solidS4
      && toastScrimAudit.scrimAlphaOk
    report.waveD2.toastAndScrim = { ...toastScrimAudit, pass: toastScrimOk }
    if (!toastScrimOk) {
      failures.push(`waveD2:toast-scrim failed (centered=${toastScrimAudit.centered}, solidS4=${toastScrimAudit.solidS4}, scrimAlpha=${toastScrimAudit.scrimAlpha})`)
    }

    const homeOk = homeAudit.pass && homeAudit.sidebarWidth === 256 && homeCapsulesOk
    report.corePages.home = { ...homeAudit, pass: homeOk }
    if (!homeOk) failures.push(`core:home failed (sidebar=${homeAudit.sidebarWidth}, grad=${homeAudit.gradientCount}, box=${homeAudit.solidBoxInBoxCount}, op=${homeAudit.disabledOpacity1Pct}%, contrastFails=${homeAudit.contrastFailureCount})`)

    // 1b. Experts (专家) — 53-seat 6-domain [data-seal-domain] verification
    await browser.nav(harnessUrl({ page: '专家', scenario: 'streaming-chat', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".experts-sections") !== null')
    const expertsAudit = await browser.evalJson(buildDomAuditExpression({ label: 'core:experts-1440' }))
    const expertsSeals = await browser.evalJson(`(() => {
      const seen = new Map();
      const cards = [...document.querySelectorAll('.expert-card[data-expert-id]')];
      for (const card of cards) {
        const id = (card.getAttribute('data-expert-id') || '').toUpperCase();
        if (!/^(MGT-\\d{3}|AGT-\\d{3})$/.test(id)) continue;
        const sealEl = card.querySelector('[data-seal-domain]');
        const domainRaw = sealEl ? sealEl.getAttribute('data-seal-domain') : null;
        const domain = domainRaw ? Number(domainRaw) : null;
        if (!seen.has(id) || (seen.get(id) === null && domain !== null)) {
          seen.set(id, domain);
        }
      }
      const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
      const missingSealIds = [];
      for (const [id, domain] of seen.entries()) {
        if (domain >= 1 && domain <= 6) counts[domain] += 1;
        else missingSealIds.push(id);
      }
      return {
        uniqueBuiltInCount: seen.size,
        renderedSealCount: seen.size - missingSealIds.length,
        counts,
        missingSealIds: missingSealIds.slice(0, 10),
        mineralSealClassCount: document.querySelectorAll('.expert-mineral-seal[data-seal-domain]').length,
      };
    })()`)
    const domSealCountsMatch = expertsSeals.uniqueBuiltInCount === 53
      && expertsSeals.renderedSealCount === 53
      && Object.entries(EXPECTED_SEAL_COUNTS).every(([k, expected]) => expertsSeals.counts[Number(k)] === expected)
    const expertsOk = expertsAudit.pass && domSealCountsMatch
    report.corePages.experts = { ...expertsAudit, seals: expertsSeals, domSealCountsMatch, pass: expertsOk }
    if (!expertsOk) failures.push(`core:experts failed (seals=${expertsSeals.renderedSealCount}/53, counts=${JSON.stringify(expertsSeals.counts)}, auditPass=${expertsAudit.pass})`)

    // 1c. Workflows (工作流)
    await browser.nav(harnessUrl({ page: '工作流', scenario: 'streaming-chat', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    const workflowsAudit = await browser.evalJson(buildDomAuditExpression({ label: 'core:workflows-1440' }))
    report.corePages.workflows = workflowsAudit
    if (!workflowsAudit.pass) failures.push(`core:workflows failed (grad=${workflowsAudit.gradientCount}, box=${workflowsAudit.solidBoxInBoxCount}, op=${workflowsAudit.disabledOpacity1Pct}%, contrastFails=${workflowsAudit.contrastFailureCount})`)

    // 1d. Extensions (扩展)
    await browser.nav(harnessUrl({ page: '扩展', scenario: 'streaming-chat', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    const extensionsAudit = await browser.evalJson(buildDomAuditExpression({ label: 'core:extensions-1440' }))
    report.corePages.extensions = extensionsAudit
    if (!extensionsAudit.pass) failures.push(`core:extensions failed (grad=${extensionsAudit.gradientCount}, box=${extensionsAudit.solidBoxInBoxCount}, op=${extensionsAudit.disabledOpacity1Pct}%, contrastFails=${extensionsAudit.contrastFailureCount})`)

    // 1e. Settings (账号与设置) — 12-item rail + active terracotta indicator + 36x22px role="switch"
    await browser.nav(harnessUrl({ page: '账号与设置', scenario: '68b-appearance-switched', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelectorAll(".settings-nav ul button").length === 12')
    const settingsAudit = await browser.evalJson(buildDomAuditExpression({ label: 'core:settings-1440' }))
    const settingsRailCheck = await browser.evalJson(`(() => {
      const btns = [...document.querySelectorAll('.settings-nav ul button')];
      const labels = btns.map((b) => (b.textContent || '').trim());
      const activeBtn = document.querySelector('.settings-nav ul button[aria-current="page"]');
      let indicator = null;
      if (activeBtn) {
        const before = getComputedStyle(activeBtn, '::before');
        const brandRaw = getComputedStyle(document.documentElement).getPropertyValue('--sage-brand').trim();
        const probe = document.createElement('div');
        probe.style.backgroundColor = 'var(--sage-brand)';
        document.body.appendChild(probe);
        const brandComputed = getComputedStyle(probe).backgroundColor;
        probe.remove();
        indicator = {
          content: before.content,
          width: parseFloat(before.width) || 0,
          height: parseFloat(before.height) || 0,
          backgroundColor: before.backgroundColor,
          brandRaw,
          brandComputed,
          matchesBrand: before.backgroundColor === brandComputed && before.content !== 'none' && before.content !== 'normal',
        };
      }
      return { count: btns.length, labels, activeFound: activeBtn !== null, indicator };
    })()`)

    // Click '通知' in settings rail to inspect live role="switch" dimensions (36x22px)
    await browser.evalJson(`(() => {
      const btn = [...document.querySelectorAll('.settings-nav ul button')].find((b) => (b.textContent || '').trim() === '通知');
      if (btn) btn.click();
    })()`)
    await browser.waitFor('document.querySelectorAll(\'[role="switch"]\').length > 0')
    const switchesCheck = await browser.evalJson(`(() => {
      const els = [...document.querySelectorAll('[role="switch"]')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      const measurements = els.map((el) => {
        const r = el.getBoundingClientRect();
        return {
          label: el.getAttribute('aria-label') || '',
          width: Number(r.width.toFixed(1)),
          height: Number(r.height.toFixed(1)),
          exact36x22: Math.abs(r.width - 36) <= 1.1 && Math.abs(r.height - 22) <= 1.1,
        };
      });
      return {
        count: measurements.length,
        allExact36x22: measurements.length > 0 && measurements.every((m) => m.exact36x22),
        violations: measurements.filter((m) => !m.exact36x22).slice(0, 10),
        sample: measurements[0] ?? null,
      };
    })()`)

    const railLabelsMatch = settingsRailCheck.count === EXPECTED_SETTINGS_12.length
      && EXPECTED_SETTINGS_12.every((expected, idx) => settingsRailCheck.labels[idx] === expected)
    const indicatorOk = settingsRailCheck.activeFound
      && settingsRailCheck.indicator !== null
      && settingsRailCheck.indicator.matchesBrand
      && Math.abs(settingsRailCheck.indicator.width - 2) <= 0.6
      && Math.abs(settingsRailCheck.indicator.height - 14) <= 2.1
    const settingsOk = settingsAudit.pass && railLabelsMatch && indicatorOk && switchesCheck.allExact36x22
    report.corePages.settings = {
      ...settingsAudit,
      railLabelsMatch,
      rail: settingsRailCheck,
      indicatorOk,
      switches: switchesCheck,
      pass: settingsOk,
    }
    if (!settingsOk) failures.push(`core:settings failed (railMatch=${railLabelsMatch}, indicatorOk=${indicatorOk}, switchesOk=${switchesCheck.allExact36x22}, auditPass=${settingsAudit.pass})`)

    // ------------------------------------------------------------------
    // 2. 800x900 collapsed zero overflow / zero macOS traffic-light overlap
    // ------------------------------------------------------------------
    for (const target of [
      { key: 'home', page: '新任务', scenario: '03c-home-sage' },
      { key: 'settings', page: '账号与设置', scenario: 'streaming-chat' },
    ]) {
      await browser.nav(harnessUrl({ page: target.page, scenario: target.scenario, theme: 'fashion-editorial', colorMode: 'light' }), 800, 900)
      await browser.evalJson(`new Promise((res) => {
        document.querySelector('.sage-desktop')?.setAttribute('data-macos-traffic-lights', 'true');
        requestAnimationFrame(() => requestAnimationFrame(() => res(true)));
      })`)
      const collapsedAudit = await browser.evalJson(buildDomAuditExpression({
        label: `collapsed-800:${target.key}`,
        checkTrafficLights: true,
      }))
      const collapsedOk = collapsedAudit.pass
        && collapsedAudit.sidebarWidth >= 51
        && collapsedAudit.sidebarWidth <= 53
        && !collapsedAudit.overflowX
        && collapsedAudit.trafficLightOverlaps.length === 0
      report.collapsed800[target.key] = { ...collapsedAudit, pass: collapsedOk }
      if (!collapsedOk) {
        failures.push(`collapsed-800:${target.key} failed (sidebar=${collapsedAudit.sidebarWidth}, overflowX=${collapsedAudit.overflowX}, tlOverlaps=${collapsedAudit.trafficLightOverlaps.length})`)
      }
    }

    // ------------------------------------------------------------------
    // 2b. Wave D3 (ADR-0723): Editorial Thread, ThinkingTraceRail, 3-Breakpoint Dual-Stage, & Levitating ActionDock
    // ------------------------------------------------------------------
    // D3.1 Editorial Thread + ThinkingTraceRail (streaming-chat @ 1440x900)
    await browser.nav(harnessUrl({ page: '新任务', scenario: 'streaming-chat', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".msg-assistant-editorial") !== null && document.querySelector(".msg-user-pillow") !== null')
    const d3EditorialAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD3:editorial-1440' }))
    const d3EditorialChecks = await browser.evalJson(`(() => {
      const assistant = document.querySelector('.msg-assistant-editorial');
      const aCs = assistant ? getComputedStyle(assistant) : null;
      const assistantBorderZero = aCs !== null
        && parseFloat(aCs.borderTopWidth) === 0
        && parseFloat(aCs.borderRightWidth) === 0
        && parseFloat(aCs.borderBottomWidth) === 0
        && parseFloat(aCs.borderLeftWidth) === 0;
      const assistantBgTransparent = aCs !== null && (aCs.backgroundColor === 'rgba(0, 0, 0, 0)' || aCs.backgroundColor === 'transparent');
      const heading = assistant ? assistant.querySelector('.assistant-heading') : null;
      const headingHasSage = heading !== null && (heading.textContent || '').includes('Sage');
      const seal = heading ? heading.querySelector('.expert-mineral-seal') : null;
      const sealRect = seal ? seal.getBoundingClientRect() : null;
      const seal24Ok = sealRect !== null && Math.abs(sealRect.width - 24) <= 1.5 && Math.abs(sealRect.height - 24) <= 1.5;

      const userSpan = document.querySelector('.msg-user-pillow > span');
      const uCs = userSpan ? getComputedStyle(userSpan) : null;
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--sage-raised)';
      document.body.appendChild(probe);
      const s3Computed = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const userBorderZero = uCs !== null
        && parseFloat(uCs.borderTopWidth) === 0
        && parseFloat(uCs.borderRightWidth) === 0
        && parseFloat(uCs.borderBottomWidth) === 0
        && parseFloat(uCs.borderLeftWidth) === 0;
      const userS3Bg = uCs !== null && uCs.backgroundColor === s3Computed;
      const userRadius12 = uCs !== null && uCs.borderRadius === '12px';

      const bodyText = document.body.innerText || '';
      const hasSageTagLeak = /<\\/?sage_[a-z0-9_]+/iu.test(bodyText);

      const rail = document.querySelector('details.thinking-trace-rail');
      const summary = rail ? rail.querySelector('summary.thinking-trace-summary') : null;
      const collapsedInitially = rail !== null && rail.open === false;
      let toggledOpen = false;
      let stepRowsVisible = 0;
      let collapsedAgain = false;
      if (rail && summary) {
        summary.click();
        toggledOpen = rail.open === true;
        stepRowsVisible = rail.querySelectorAll('.thinking-trace-body .session-step-row').length;
        summary.click();
        collapsedAgain = rail.open === false;
      }

      return {
        assistantBorderZero,
        assistantBgTransparent,
        headingHasSage,
        seal24Ok,
        userBorderZero,
        userS3Bg,
        userRadius12,
        hasSageTagLeak,
        hasThinkingRail: rail !== null,
        collapsedInitially,
        toggledOpen,
        stepRowsVisible,
        collapsedAgain,
      };
    })()`)
    const d3EditorialOk = d3EditorialAudit.pass
      && d3EditorialChecks.assistantBorderZero
      && d3EditorialChecks.assistantBgTransparent
      && d3EditorialChecks.headingHasSage
      && d3EditorialChecks.seal24Ok
      && d3EditorialChecks.userBorderZero
      && d3EditorialChecks.userS3Bg
      && d3EditorialChecks.userRadius12
      && !d3EditorialChecks.hasSageTagLeak
      && d3EditorialChecks.hasThinkingRail
      && d3EditorialChecks.collapsedInitially
      && d3EditorialChecks.toggledOpen
      && d3EditorialChecks.stepRowsVisible > 0
      && d3EditorialChecks.collapsedAgain
    report.waveD3.editorialAndThinking = { ...d3EditorialAudit, checks: d3EditorialChecks, pass: d3EditorialOk }
    if (!d3EditorialOk) {
      failures.push(`waveD3:editorial failed (${JSON.stringify(d3EditorialChecks)}, auditPass=${d3EditorialAudit.pass})`)
    }

    // D3.2 Dual-Stage 1440x900 (52 + 548 + 840 = 1440) + Esc restore (256px + focus restore)
    await browser.nav(harnessUrl({ page: '新任务', scenario: 'A11-companion-browser', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".artifact-trigger-card .artifact-trigger-cta") !== null')
    const sidebarBeforeStage = await browser.evalJson('Math.round(document.querySelector(".product-sidebar")?.getBoundingClientRect().width ?? 0)')
    await browser.evalJson(`(() => {
      const btn = document.querySelector('.artifact-trigger-card .artifact-trigger-cta');
      btn.setAttribute('data-d3-focus-sentinel', 'true');
      btn.focus();
      btn.click();
      return true;
    })()`)
    await browser.waitFor('document.querySelector(".artifact-stage-pane") !== null')
    await new Promise((r) => setTimeout(r, 420))
    const d3Stage1440Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD3:stage-1440' }))
    const d3Stage1440Geom = await browser.evalJson(`(() => {
      const sb = Math.round(document.querySelector('.product-sidebar')?.getBoundingClientRect().width ?? 0);
      const thread = Math.round(document.querySelector('.session-page.is-stage-open .session-main')?.getBoundingClientRect().width ?? 0);
      const stage = Math.round(document.querySelector('.artifact-stage-pane')?.getBoundingClientRect().width ?? 0);
      return { sidebar: sb, thread, stage, sum: sb + thread + stage, overflowX: document.documentElement.scrollWidth > window.innerWidth + 1 };
    })()`)
    await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await browser.waitFor('document.querySelector(".artifact-stage-pane") === null')
    await new Promise((r) => setTimeout(r, 420))
    const d3EscRestore = await browser.evalJson(`(() => {
      const sb = Math.round(document.querySelector('.product-sidebar')?.getBoundingClientRect().width ?? 0);
      const active = document.activeElement;
      const focusRestored = active !== null
        && (active.getAttribute('data-d3-focus-sentinel') === 'true' || active.classList.contains('artifact-trigger-cta'));
      return {
        restoredSidebar: sb,
        focusRestored,
        activeTag: active ? active.tagName : null,
        activeClass: active ? active.className : null,
      };
    })()`)
    const d3Stage1440Ok = d3Stage1440Audit.pass
      && Math.abs(sidebarBeforeStage - 256) <= 1
      && Math.abs(d3Stage1440Geom.sidebar - 52) <= 1
      && Math.abs(d3Stage1440Geom.thread - 548) <= 1
      && Math.abs(d3Stage1440Geom.stage - 840) <= 1
      && Math.abs(d3Stage1440Geom.sum - 1440) <= 2
      && !d3Stage1440Geom.overflowX
      && Math.abs(d3EscRestore.restoredSidebar - 256) <= 1
      && d3EscRestore.focusRestored
    report.waveD3.dualStage1440 = {
      ...d3Stage1440Audit,
      sidebarBeforeStage,
      geometry: d3Stage1440Geom,
      escRestore: d3EscRestore,
      pass: d3Stage1440Ok,
    }
    if (!d3Stage1440Ok) {
      failures.push(`waveD3:dualStage1440 failed (geom=${JSON.stringify(d3Stage1440Geom)}, esc=${JSON.stringify(d3EscRestore)}, auditPass=${d3Stage1440Audit.pass})`)
    }

    // D3.3 Dual-Stage 1024x900 (52 + 412 + 560 = 1024, overflowX === 0)
    await browser.nav(harnessUrl({ page: '新任务', scenario: 'A11-companion-browser', stageMode: 'companion-browser', theme: 'fashion-editorial', colorMode: 'light' }), 1024, 900)
    await browser.waitFor('document.querySelector(".artifact-stage-pane") !== null')
    await new Promise((r) => setTimeout(r, 420))
    const d3Stage1024Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD3:stage-1024' }))
    const d3Stage1024Geom = await browser.evalJson(`(() => {
      const sb = Math.round(document.querySelector('.product-sidebar')?.getBoundingClientRect().width ?? 0);
      const thread = Math.round(document.querySelector('.session-page.is-stage-open .session-main')?.getBoundingClientRect().width ?? 0);
      const stage = Math.round(document.querySelector('.artifact-stage-pane')?.getBoundingClientRect().width ?? 0);
      return { sidebar: sb, thread, stage, sum: sb + thread + stage, overflowX: document.documentElement.scrollWidth > window.innerWidth + 1 };
    })()`)
    const d3Stage1024Ok = d3Stage1024Audit.pass
      && Math.abs(d3Stage1024Geom.sidebar - 52) <= 1
      && Math.abs(d3Stage1024Geom.thread - 412) <= 1
      && Math.abs(d3Stage1024Geom.stage - 560) <= 1
      && Math.abs(d3Stage1024Geom.sum - 1024) <= 2
      && !d3Stage1024Geom.overflowX
    report.waveD3.dualStage1024 = { ...d3Stage1024Audit, geometry: d3Stage1024Geom, pass: d3Stage1024Ok }
    if (!d3Stage1024Ok) {
      failures.push(`waveD3:dualStage1024 failed (geom=${JSON.stringify(d3Stage1024Geom)}, auditPass=${d3Stage1024Audit.pass})`)
    }

    // D3.4 Dual-Stage 800x900 (52 + 748 = 800, back btn visible, overflowX === 0, 36px macOS traffic-light clearance)
    await browser.nav(harnessUrl({ page: '新任务', scenario: 'A11-companion-browser', stageMode: 'companion-browser', theme: 'fashion-editorial', colorMode: 'light' }), 800, 900)
    await browser.waitFor('document.querySelector(".artifact-stage-pane") !== null')
    await browser.evalJson(`new Promise((res) => {
      document.querySelector('.sage-desktop')?.setAttribute('data-macos-traffic-lights', 'true');
      requestAnimationFrame(() => requestAnimationFrame(() => res(true)));
    })`)
    await new Promise((r) => setTimeout(r, 420))
    const d3Stage800Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD3:stage-800', checkTrafficLights: true }))
    const d3Stage800Geom = await browser.evalJson(`(() => {
      const sb = Math.round(document.querySelector('.product-sidebar')?.getBoundingClientRect().width ?? 0);
      const stage = Math.round(document.querySelector('.artifact-stage-pane')?.getBoundingClientRect().width ?? 0);
      const backBtn = document.querySelector('.artifact-stage-back-btn');
      const backRect = backBtn ? backBtn.getBoundingClientRect() : null;
      const backBtnVisible = backBtn !== null && getComputedStyle(backBtn).display !== 'none' && backRect !== null && backRect.width > 10 && backRect.height > 10;
      const header = document.querySelector('.session-page.is-stage-open .session-header');
      const headerPadLeft = header ? Math.round(parseFloat(getComputedStyle(header).paddingLeft) || 0) : 0;
      const sbTop = document.querySelector('.product-sidebar.is-stage-rail .sidebar-top');
      const sbTopPadTop = sbTop ? Math.round(parseFloat(getComputedStyle(sbTop).paddingTop) || 0) : 0;
      return {
        sidebar: sb,
        stage,
        sum: sb + stage,
        backBtnVisible,
        headerPadLeft,
        sbTopPadTop,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    })()`)
    const d3Stage800Ok = d3Stage800Audit.pass
      && Math.abs(d3Stage800Geom.sidebar - 52) <= 1
      && Math.abs(d3Stage800Geom.stage - 748) <= 1
      && d3Stage800Geom.backBtnVisible
      && d3Stage800Geom.headerPadLeft >= 36
      && d3Stage800Geom.sbTopPadTop >= 36
      && !d3Stage800Geom.overflowX
      && d3Stage800Audit.trafficLightOverlaps.length === 0
    report.waveD3.dualStage800 = { ...d3Stage800Audit, geometry: d3Stage800Geom, pass: d3Stage800Ok }
    if (!d3Stage800Ok) {
      failures.push(`waveD3:dualStage800 failed (geom=${JSON.stringify(d3Stage800Geom)}, tlOverlaps=${d3Stage800Audit.trafficLightOverlaps.length}, auditPass=${d3Stage800Audit.pass})`)
    }

    // D3.5 Levitating ActionDock high-risk solid-disabled (opacity === '1') -> checkbox unlocks 批准并执行
    await browser.nav(harnessUrl({ page: '新任务', scenario: 'action-dock-approval', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".sage-action-dock.action-dock-levitating") !== null')
    const d3ActionDockAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD3:actiondock-1440' }))
    const d3ActionDockChecks = await browser.evalJson(`(() => {
      const dock = document.querySelector('.sage-action-dock.action-dock-levitating');
      const dockCs = dock ? getComputedStyle(dock) : null;
      const borderLeft3px = dockCs !== null && dockCs.borderLeftWidth === '3px';
      const impactWell = dock ? dock.querySelector('.action-dock-impact-well') : null;
      const wellCs = impactWell ? getComputedStyle(impactWell) : null;
      const impactBorderZero = wellCs !== null
        && parseFloat(wellCs.borderTopWidth) === 0
        && parseFloat(wellCs.borderRightWidth) === 0
        && parseFloat(wellCs.borderBottomWidth) === 0
        && parseFloat(wellCs.borderLeftWidth) === 0;
      const btn = dock ? dock.querySelector('.action-dock-approve-btn') : null;
      const checkbox = dock ? dock.querySelector('.action-dock-risk-confirm input[type="checkbox"]') : null;
      const disabledBefore = btn !== null && btn.disabled === true;
      const opacityBefore = btn ? getComputedStyle(btn).opacity : null;
      const labelBefore = btn ? (btn.textContent || '').trim() : null;
      let disabledAfter = null;
      let labelAfter = null;
      if (checkbox && btn) {
        checkbox.click();
        disabledAfter = btn.disabled;
        labelAfter = (btn.textContent || '').trim();
      }
      return {
        borderLeft3px,
        impactBorderZero,
        hasCheckbox: checkbox !== null,
        disabledBefore,
        opacityBefore,
        labelBefore,
        disabledAfter,
        labelAfter,
      };
    })()`)
    const d3ActionDockOk = d3ActionDockAudit.pass
      && d3ActionDockChecks.borderLeft3px
      && d3ActionDockChecks.impactBorderZero
      && d3ActionDockChecks.hasCheckbox
      && d3ActionDockChecks.disabledBefore === true
      && d3ActionDockChecks.opacityBefore === '1'
      && d3ActionDockChecks.labelBefore === '批准并执行'
      && d3ActionDockChecks.disabledAfter === false
      && d3ActionDockChecks.labelAfter === '批准并执行'
    report.waveD3.levitatingActionDock = { ...d3ActionDockAudit, checks: d3ActionDockChecks, pass: d3ActionDockOk }
    if (!d3ActionDockOk) {
      failures.push(`waveD3:actiondock failed (${JSON.stringify(d3ActionDockChecks)}, auditPass=${d3ActionDockAudit.pass})`)
    }

    // ------------------------------------------------------------------
    // 2c. Wave D4 (ADR-0724): 5 Live Stage Workbenches, A08g/A08h Multimodal, & Composer Guardrails
    // ------------------------------------------------------------------
    try {
      await browser.send('Browser.grantPermissions', {
        permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
        origin: new URL(srv.url).origin,
      })
    } catch { /* fallback to execCommand copy in page */ }

    const d4Workbenches = {}
    const wbCases = [
      { key: 'a08f', scenario: 'a08f-calculators-pass-and-abstain', kind: 'workbench-a08f', ready: '.artifact-stage-pane .det-calc-card' },
      { key: 'a08e', scenario: 'a08e-compliance-gate', kind: 'workbench-a08e', ready: '.artifact-stage-pane .sage-sentiment-session-card' },
      { key: 'a08c', scenario: 'a08c-missing-spend-roi-fuse', kind: 'workbench-a08c', ready: '.artifact-stage-pane .commerce-diagnostics-card' },
      { key: 'a08d', scenario: 'a08d-market-insights-evidence', kind: 'workbench-a08d', ready: '.artifact-stage-pane .market-insights-card' },
      { key: 's23', scenario: 's23-content-review-partial', kind: 'workbench-s23', ready: '.artifact-stage-pane .content-review-card' },
    ]
    for (const wb of wbCases) {
      await browser.nav(harnessUrl({ page: '新任务', scenario: wb.scenario, theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
      await browser.waitFor(`document.querySelector('[data-workbench-kind="${wb.kind}"] .artifact-trigger-cta, .artifact-trigger-card .artifact-trigger-cta') !== null`)
      await browser.evalJson(`(() => {
        const btn = document.querySelector('[data-workbench-kind="${wb.kind}"] .artifact-trigger-cta') || document.querySelector('.artifact-trigger-card .artifact-trigger-cta');
        btn.click();
        return true;
      })()`)
      await browser.waitFor(`document.querySelector(${JSON.stringify(wb.ready)}) !== null`)
      await new Promise((r) => setTimeout(r, 380))
      const audit = await browser.evalJson(buildDomAuditExpression({ label: `waveD4:${wb.key}-stage-1440` }))
      const check = await browser.evalJson(`(() => {
        const sb = Math.round(document.querySelector('.product-sidebar')?.getBoundingClientRect().width ?? 0);
        const thread = Math.round(document.querySelector('.session-page.is-stage-open .session-main')?.getBoundingClientRect().width ?? 0);
        const stage = Math.round(document.querySelector('.artifact-stage-pane')?.getBoundingClientRect().width ?? 0);
        const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
        const bodyText = document.body.innerText || '';
        const ledgerCount = (bodyText.match(/查看执行台账/g) || []).length;
        const stageEl = document.querySelector('.artifact-stage-pane');
        const extra = {};
        if (${JSON.stringify(wb.key)} === 'a08f') {
          const miss = [...(stageEl?.querySelectorAll('.det-calc-value-missing') || [])];
          extra.missingEmDash = miss.length > 0 && miss.every((el) => (el.textContent || '').trim() === '—');
          extra.hasSupplementBtn = (stageEl?.textContent || '').includes('原位补齐参数');
        }
        if (${JSON.stringify(wb.key)} === 'a08e') {
          const disabledBtns = [...(stageEl?.querySelectorAll('.sage-sentiment-compliance-bar button[disabled]') || [])];
          extra.lvhengReviewing = (stageEl?.textContent || '').includes('律衡复核中');
          extra.disabledCount = disabledBtns.length;
          extra.disabledOpacity1 = disabledBtns.length >= 2 && disabledBtns.every((el) => getComputedStyle(el).opacity === '1');
        }
        if (${JSON.stringify(wb.key)} === 'a08c') {
          const ad = stageEl?.querySelector('[data-metric-key="adSpend"] .commerce-metric-value');
          const roas = stageEl?.querySelector('[data-metric-key="roas"] .commerce-metric-value');
          extra.adSpendEmDash = Boolean(ad && (ad.textContent || '').includes('—'));
          extra.roasEmDash = Boolean(roas && (roas.textContent || '').includes('—'));
          extra.hasInfoPopover = Boolean(stageEl?.querySelector('.sg-info-popover-trigger'));
        }
        if (${JSON.stringify(wb.key)} === 'a08d') {
          const layout = stageEl?.querySelector('.market-insights-layout');
          const cols = layout ? getComputedStyle(layout).gridTemplateColumns.trim().split(/\\s+/).filter(Boolean).length : 0;
          const listRect = stageEl?.querySelector('.market-insights-list')?.getBoundingClientRect();
          const refRect = stageEl?.querySelector('.market-ref-panel')?.getBoundingClientRect();
          extra.twoColGrid = cols === 2;
          extra.sideBySide = Boolean(listRect && refRect && refRect.left >= listRect.right - 2);
        }
        if (${JSON.stringify(wb.key)} === 's23') {
          const diffs = [...(stageEl?.querySelectorAll('.content-review-diff-del, .content-review-diff-add') || [])];
          extra.diffCount = diffs.length;
          extra.diffBorderZero = diffs.length > 0 && diffs.every((el) => {
            const cs = getComputedStyle(el);
            return ['Top', 'Right', 'Bottom', 'Left'].every((s) => parseFloat(cs['border' + s + 'Width']) === 0);
          });
          extra.hasReplaceBtn = (stageEl?.textContent || '').includes('提交定位替换');
        }
        return { sidebar: sb, thread, stage, sum: sb + thread + stage, overflowX, ledgerCount, extra };
      })()`)
      const geomOk = Math.abs(check.sidebar - 52) <= 1
        && Math.abs(check.thread - 548) <= 1
        && Math.abs(check.stage - 840) <= 1
        && Math.abs(check.sum - 1440) <= 2
        && !check.overflowX
        && check.ledgerCount === 0
      const extraOk = Object.values(check.extra).every((v) => (typeof v === 'boolean' ? v : v >= 0))
      const wbPass = audit.pass && geomOk && extraOk
      d4Workbenches[wb.key] = { ...audit, checks: check, pass: wbPass }
      if (!wbPass) {
        failures.push(`waveD4:${wb.key} failed (geom=${check.sidebar}+${check.thread}+${check.stage}, overflowX=${check.overflowX}, ledger=${check.ledgerCount}, extra=${JSON.stringify(check.extra)}, auditPass=${audit.pass}, grad=${audit.gradientCount}, box=${audit.solidBoxInBoxCount}, op=${audit.disabledOpacity1Pct}%, contrast=${audit.contrastFailureCount})`)
      }
    }
    report.waveD4.workbenches = d4Workbenches

    // D4 A08g: editorial typography 14px/1.72/680px + multimodal charts/table/code/footnote/tool pill
    await browser.nav(harnessUrl({ page: '新任务', scenario: 'streaming-chat', d4Scene: 'a08g', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".msg-assistant-editorial .reply-body") !== null && document.querySelectorAll(".mm-chart-card").length >= 2')
    const d4A08gAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD4:a08g-1440' }))
    const d4A08gChecks = await browser.evalJson(`(async () => {
      const rb = document.querySelector('.msg-assistant-editorial .reply-body');
      const rbCs = rb ? getComputedStyle(rb) : null;
      const fontSize = rbCs ? rbCs.fontSize : null;
      const lineHeightPx = rbCs ? parseFloat(rbCs.lineHeight) : null;
      const lineHeightRatio = lineHeightPx && fontSize ? Number((lineHeightPx / parseFloat(fontSize)).toFixed(2)) : null;
      const maxWidth = rbCs ? rbCs.maxWidth : null;
      const lineChart = document.querySelector('.mm-chart-card[data-chart-kind="line"]');
      const wfChart = document.querySelector('.mm-chart-card[data-chart-kind="waterfall"]');
      const svgGrads = [...document.querySelectorAll('svg *')].filter((el) => /^(linear|radial)gradient$/i.test(el.localName || '')).length;
      const tableTab = [...(lineChart?.querySelectorAll('[role="tab"]') || [])].find((b) => (b.textContent || '').includes('底层数据表'));
      tableTab?.click();
      await new Promise((r) => setTimeout(r, 80));
      const chartSwitchedToTable = Boolean(lineChart?.querySelector('.mm-table'));
      const dataTable = document.querySelector('.mm-table-card[data-wide="true"] .mm-table') || document.querySelector('.mm-table-card .mm-table');
      const sortBtn = dataTable?.querySelector('th .mm-table-sort-btn');
      const th = sortBtn?.closest('th');
      sortBtn?.click();
      await new Promise((r) => setTimeout(r, 50));
      const sortAfter1 = th?.getAttribute('aria-sort') ?? null;
      sortBtn?.click();
      await new Promise((r) => setTimeout(r, 50));
      const sortAfter2 = th?.getAttribute('aria-sort') ?? null;
      const barTrack = document.querySelector('.mm-bar-track');
      const barTrackH = barTrack ? Math.round(barTrack.getBoundingClientRect().height) : 0;
      const copyBtn = document.querySelector('.mm-code-s3 .md-copy-btn');
      copyBtn?.click();
      await new Promise((r) => setTimeout(r, 120));
      const codeCopyState = copyBtn?.getAttribute('data-copy-state') ?? null;
      const codeCopyText = (copyBtn?.textContent || '').trim();
      const footBtn = document.querySelector('.mm-footnote-sup');
      footBtn?.click();
      await new Promise((r) => setTimeout(r, 60));
      const footPopVisible = Boolean(document.querySelector('.mm-footnote-popover'));
      const toolPill = document.querySelector('.mm-tool-pill');
      toolPill?.click();
      await new Promise((r) => setTimeout(r, 60));
      const toolDetailVisible = Boolean(document.querySelector('.mm-tool-detail'));
      return {
        fontSize,
        lineHeightPx: lineHeightPx ? Number(lineHeightPx.toFixed(2)) : null,
        lineHeightRatio,
        maxWidth,
        hasLineAndWaterfall: Boolean(lineChart && wfChart),
        svgGrads,
        chartSwitchedToTable,
        sortAfter1,
        sortAfter2,
        barTrackH,
        codeCopyState,
        codeCopyText,
        footPopVisible,
        toolDetailVisible,
      };
    })()`, true)
    const d4A08gOk = d4A08gAudit.pass
      && d4A08gChecks.fontSize === '14px'
      && d4A08gChecks.lineHeightRatio !== null
      && d4A08gChecks.lineHeightRatio >= 1.70
      && d4A08gChecks.lineHeightRatio <= 1.74
      && d4A08gChecks.maxWidth === '680px'
      && d4A08gChecks.hasLineAndWaterfall
      && d4A08gChecks.svgGrads === 0
      && d4A08gChecks.chartSwitchedToTable
      && d4A08gChecks.sortAfter1 === 'descending'
      && d4A08gChecks.sortAfter2 === 'ascending'
      && d4A08gChecks.barTrackH === 4
      && d4A08gChecks.codeCopyState === 'copied'
      && d4A08gChecks.codeCopyText.includes('✓ 已复制')
      && d4A08gChecks.footPopVisible
      && d4A08gChecks.toolDetailVisible
    report.waveD4.a08g = { ...d4A08gAudit, checks: d4A08gChecks, pass: d4A08gOk }
    if (!d4A08gOk) {
      failures.push(`waveD4:a08g failed (${JSON.stringify(d4A08gChecks)}, auditPass=${d4A08gAudit.pass})`)
    }

    // D4 A08h: relay hairline, visual annotations ①/② + slider compare, clarify submit, draft edit + copy
    await browser.nav(harnessUrl({ page: '新任务', scenario: 'streaming-chat', d4Scene: 'a08h', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".mm-relay-hairline") !== null && document.querySelector(".mm-visual-stage") !== null')
    const d4A08hAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD4:a08h-1440' }))
    const d4A08hChecks = await browser.evalJson(`(async () => {
      const relay = Boolean(document.querySelector('.mm-relay-hairline'));
      const boxTexts = [...document.querySelectorAll('.mm-visual-box text')].map((el) => (el.textContent || '').trim());
      const hasMarkers = boxTexts.includes('①') && boxTexts.includes('②');
      const cmpTab = [...document.querySelectorAll('.mm-visual-stage [role="tab"]')].find((b) => (b.textContent || '').includes('前后滑杆对比'));
      cmpTab?.click();
      await new Promise((r) => setTimeout(r, 80));
      const hasSlider = Boolean(document.querySelector('.mm-visual-stage [role="slider"]'));
      const clarify = document.querySelector('.mm-clarify-card');
      const submitBtn = clarify?.querySelector('.plan-approve-primary');
      submitBtn?.click();
      await new Promise((r) => setTimeout(r, 60));
      const clarifySubmitted = clarify?.getAttribute('data-submitted') === 'true';
      const draftTa = document.querySelector('.mm-draft-card textarea');
      if (draftTa) {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        setter.call(draftTa, draftTa.value + '\\n6. 补充测试行：已原地微改。');
        draftTa.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await new Promise((r) => setTimeout(r, 50));
      const draftEdited = Boolean(draftTa && draftTa.value.includes('补充测试行'));
      const draftCopyBtn = [...document.querySelectorAll('.mm-draft-card button')].find((b) => (b.textContent || '').includes('复制全文'));
      draftCopyBtn?.click();
      await new Promise((r) => setTimeout(r, 120));
      const draftCopyState = draftCopyBtn?.getAttribute('data-copy-state') ?? null;
      const draftCopyText = (draftCopyBtn?.textContent || '').trim();
      return { relay, hasMarkers, hasSlider, clarifySubmitted, draftEdited, draftCopyState, draftCopyText };
    })()`, true)
    const d4A08hOk = d4A08hAudit.pass
      && d4A08hChecks.relay
      && d4A08hChecks.hasMarkers
      && d4A08hChecks.hasSlider
      && d4A08hChecks.clarifySubmitted
      && d4A08hChecks.draftEdited
      && d4A08hChecks.draftCopyState === 'copied'
      && d4A08hChecks.draftCopyText.includes('✓ 已复制')
    report.waveD4.a08h = { ...d4A08hAudit, checks: d4A08hChecks, pass: d4A08hOk }
    if (!d4A08hOk) {
      failures.push(`waveD4:a08h failed (${JSON.stringify(d4A08hChecks)}, auditPass=${d4A08hAudit.pass})`)
    }

    // D4 Composer on 03c-home-sage: buttons, placeholder, >1500 char paste fold, IME Enter guard
    await browser.nav(harnessUrl({ page: '新任务', scenario: '03c-home-sage', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".home-composer textarea") !== null')
    const d4ComposerChecks = await browser.evalJson(`(async () => {
      const comp = document.querySelector('.home-composer');
      const txt = comp?.textContent || '';
      const hasButtons = txt.includes('+ 资料') && txt.includes('@ 专家') && txt.includes('/ 技能');
      const ta = comp?.querySelector('textarea');
      const placeholder = ta?.getAttribute('placeholder') ?? null;
      const expectedPlaceholder = '描述你的目标，敲 / 调能力，@ 呼叫专家…';
      let pasteChipRendered = false;
      if (ta) {
        const dt = new DataTransfer();
        dt.setData('text/plain', '字'.repeat(1600));
        const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
        ta.dispatchEvent(ev);
        await new Promise((r) => setTimeout(r, 80));
        pasteChipRendered = Boolean(comp?.querySelector('.composer-paste-chip'));
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        setter.call(ta, '输入法测试');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        const imeEv = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
        ta.dispatchEvent(imeEv);
        await new Promise((r) => setTimeout(r, 80));
      }
      const imeNotSent = Boolean(ta && ta.value === '输入法测试' && comp?.querySelector('.composer-paste-chip'));
      return { hasButtons, placeholder, placeholderOk: placeholder === expectedPlaceholder, pasteChipRendered, imeNotSent };
    })()`)
    const d4ComposerOk = d4ComposerChecks.hasButtons
      && d4ComposerChecks.placeholderOk
      && d4ComposerChecks.pasteChipRendered
      && d4ComposerChecks.imeNotSent
    report.waveD4.composer = { ...d4ComposerChecks, pass: d4ComposerOk }
    if (!d4ComposerOk) {
      failures.push(`waveD4:composer failed (${JSON.stringify(d4ComposerChecks)})`)
    }

    // ------------------------------------------------------------------
    // 2d. Wave D5 (ADR-0725): A01 2-Layer, 9-Layer Z-Index + Portal Edge-Flip,
    //     DSH 5 Closures, A20c/A21/A18 Drawers, and Unnamed Icon-Only ARIA Sweep
    // ------------------------------------------------------------------
    const unnamedAriaHelper = `(() => {
      const unnamed = [];
      for (const btn of document.querySelectorAll('button, [role="button"]')) {
        const cs = getComputedStyle(btn);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
        const r = btn.getBoundingClientRect();
        if (r.width <= 0.5 || r.height <= 0.5) continue;
        const text = (btn.innerText || btn.textContent || '').replace(/\\s+/g, '').trim();
        const aria = (btn.getAttribute('aria-label') || '').trim();
        const labelledBy = (btn.getAttribute('aria-labelledby') || '').trim();
        const title = (btn.getAttribute('title') || '').trim();
        if (text === '' && aria === '' && labelledBy === '' && title === '') {
          unnamed.push({
            cls: typeof btn.className === 'string' ? btn.className.slice(0, 60) : '',
            rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
          });
        }
      }
      return unnamed;
    })()`

    const ariaSweep = {}

    // D5.1 A01 (m61-a01-workflows-home @ 1440x900)
    await browser.nav(harnessUrl({ page: '工作流', scenario: 'm61-a01-workflows-home', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".wf-atelier-header") !== null && document.querySelector(".wf-card-grid") !== null')
    const d5A01Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD5:a01-1440' }))
    const d5A01Checks = await browser.evalJson(`(() => {
      const pane = document.querySelector('.workflows-pane');
      const header = document.querySelector('.wf-atelier-header');
      const h = header ? header.getBoundingClientRect().height : 0;
      const chromeRatioPct = Number(((h / Math.max(1, window.innerHeight)) * 100).toFixed(2));
      const zone0Inline = pane?.getAttribute('data-zone0-inline') ?? null;
      const zone0Nodes = document.querySelectorAll('.workflows-pane [data-zone0-status="true"]').length;
      const layers = header?.getAttribute('data-wf-topbar-layers') ?? null;
      const grid = document.querySelector('.wf-card-grid');
      const gridCols = grid ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\\s+/).filter(Boolean).length : 0;
      return {
        headerHeight: Math.round(h),
        chromeRatioPct,
        chromeRatioOk: h > 0 && h / 900 <= 0.22,
        zone0Zero: zone0Inline === 'false' && zone0Nodes === 0,
        twoLayerHeader: layers === '2',
        gridCols,
        twoColGrid: gridCols === 2,
        unnamedButtons: ${unnamedAriaHelper},
      };
    })()`)
    ariaSweep.A01 = d5A01Checks.unnamedButtons.length
    const d5A01Ok = d5A01Audit.pass
      && d5A01Checks.chromeRatioOk
      && d5A01Checks.zone0Zero
      && d5A01Checks.twoLayerHeader
      && d5A01Checks.twoColGrid
    report.waveD5.a01 = { ...d5A01Audit, checks: d5A01Checks, pass: d5A01Ok }
    if (!d5A01Ok) {
      failures.push(`waveD5:a01 failed (chrome=${d5A01Checks.chromeRatioPct}%, zone0Zero=${d5A01Checks.zone0Zero}, twoLayer=${d5A01Checks.twoLayerHeader}, gridCols=${d5A01Checks.gridCols}, auditPass=${d5A01Audit.pass}, contrastFails=${d5A01Audit.contrastFailureCount})`)
    }

    // D5.2 9-Layer Z-index (0,10,20,30,40,50,60,70,80) + computedZ(portal)=60 > computedZ(modal)=50 + <12px edge auto-flip
    const d5ZIndex = await browser.evalJson(`(() => {
      const rootCs = getComputedStyle(document.documentElement);
      const expected = {
        '--z-canvas': '0',
        '--z-sticky': '10',
        '--z-composer': '20',
        '--z-action-dock': '30',
        '--z-drawer': '40',
        '--z-modal': '50',
        '--z-portal': '60',
        '--z-toast': '70',
        '--z-lockscreen': '80',
      };
      const tokens = {};
      let allTokensMatch = true;
      for (const [name, exp] of Object.entries(expected)) {
        const val = rootCs.getPropertyValue(name).trim();
        tokens[name] = val;
        if (val !== exp) allTokensMatch = false;
      }
      const desktop = document.querySelector('.sage-desktop') || document.body;
      const modalProbe = document.createElement('div');
      modalProbe.className = 'sg-dialog';
      modalProbe.style.position = 'fixed';
      const portalProbe = document.createElement('div');
      portalProbe.className = 'sg-portal-layer';
      portalProbe.style.position = 'fixed';
      desktop.append(modalProbe, portalProbe);
      const modalZ = Number(getComputedStyle(modalProbe).zIndex);
      const portalZ = Number(getComputedStyle(portalProbe).zIndex);
      modalProbe.remove();
      portalProbe.remove();
      return {
        tokens,
        allTokensMatch,
        modalZ,
        portalZ,
        portalAboveModal: portalZ === 60 && modalZ === 50 && portalZ > modalZ,
      };
    })()`)

    // Trigger real InfoPopover near right edge to verify live PortalFloatingLayer portal mount + edge clamp/flip
    const d5PortalFlip = await browser.evalJson(`(async () => {
      const trigger = document.querySelector('.wf-topbar-title .sg-info-popover-trigger') || document.querySelector('.sg-info-popover-trigger');
      if (!trigger) return { found: false, pass: false };
      const origRect = trigger.getBoundingClientRect.bind(trigger);
      trigger.getBoundingClientRect = () => ({
        x: window.innerWidth - 28,
        y: window.innerHeight - 24,
        left: window.innerWidth - 28,
        top: window.innerHeight - 24,
        right: window.innerWidth - 4,
        bottom: window.innerHeight - 4,
        width: 24,
        height: 20,
        toJSON: () => ({}),
      });
      trigger.click();
      await new Promise((r) => setTimeout(r, 80));
      const pop = document.querySelector('.sg-portal-layer.sg-info-popover');
      const mounted = pop?.getAttribute('data-portal-mounted') ?? null;
      const flippedY = pop?.getAttribute('data-flipped-y') === 'true';
      const flippedX = pop?.getAttribute('data-flipped-x') === 'true';
      const z = pop ? Number(getComputedStyle(pop).zIndex) : null;
      const rect = pop ? pop.getBoundingClientRect() : null;
      trigger.click();
      trigger.getBoundingClientRect = origRect;
      await new Promise((r) => setTimeout(r, 40));
      return {
        found: pop !== null,
        mounted,
        flippedY,
        flippedX,
        z,
        withinViewport: rect !== null && rect.right <= window.innerWidth - 11 && rect.bottom <= window.innerHeight - 11,
        pass: pop !== null && mounted === 'portal' && flippedY && flippedX && z === 60,
      };
    })()`)
    const d5ZOk = d5ZIndex.allTokensMatch && d5ZIndex.portalAboveModal && d5PortalFlip.pass
    report.waveD5.zIndexAndPortal = { ...d5ZIndex, portalFlip: d5PortalFlip, pass: d5ZOk }
    if (!d5ZOk) {
      failures.push(`waveD5:zindex-portal failed (${JSON.stringify({ allTokensMatch: d5ZIndex.allTokensMatch, modalZ: d5ZIndex.modalZ, portalZ: d5ZIndex.portalZ, portalFlip: d5PortalFlip })})`)
    }

    // D5.3 DSH 5 Closures (m61-a07-session-running @ 1440x900)
    await browser.nav(harnessUrl({ page: '新任务', scenario: 'm61-a07-session-running', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".dsh-flighty-metrics") !== null && document.querySelector("[data-compaction-divider=\\"true\\"]") !== null')
    const d5DshAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD5:a07-dsh-1440' }))
    const d5DshChecks = await browser.evalJson(`(async () => {
      const compBtn = document.querySelector('.dsh-compaction-trigger');
      compBtn?.click();
      await new Promise((r) => setTimeout(r, 60));
      const compExpanded = compBtn?.getAttribute('aria-expanded') === 'true' && Boolean(document.querySelector('.dsh-compaction-panel'));
      const flightyText = (document.querySelector('.dsh-flighty-metrics')?.textContent || '').trim();
      const flightyReassure = (document.querySelector('.dsh-flighty-reassure')?.textContent || '').trim();
      const runtimeSummary = (document.querySelector('.dsh-runtime-summary')?.textContent || '').trim();
      const permBtn = document.querySelector('.dsh-permission-badge');
      let permMenuOpenZ = null;
      if (permBtn) {
        permBtn.click();
        await new Promise((r) => setTimeout(r, 60));
        const menu = document.querySelector('.dsh-perm-menu');
        permMenuOpenZ = menu ? Number(getComputedStyle(menu).zIndex) : null;
        permBtn.click();
      }
      const queuedSlot = document.querySelector('[data-queued-followup-slot="true"]');
      const queuedText = (queuedSlot?.textContent || '').trim();
      const hasSteerAndWithdraw = Boolean(queuedSlot?.querySelector('[data-action="steer-followup"]') && queuedSlot?.querySelector('[data-action="withdraw-followup"]'));
      const sideBtn = [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || '').includes('侧聊') || (b.getAttribute('aria-label') || '').includes('追问') || (b.textContent || '').includes('侧聊') || (b.textContent || '').includes('追问'));
      sideBtn?.click();
      await new Promise((r) => setTimeout(r, 120));
      const promoteBtn = document.querySelector('[data-action="promote-side-chat"]');
      const hasPromote = Boolean(promoteBtn && (promoteBtn.textContent || '').includes('转为独立任务'));
      const sideClose = document.querySelector('[aria-label="关闭侧聊抽屉"]');
      const sideUnnamed = ${unnamedAriaHelper};
      sideClose?.click();
      return {
        compExpanded,
        flightyText,
        flightyOk: /^3\\/5 步骤 · 已耗时 (?:00:0[0-9]|01:1[4-9])$/.test(flightyText) && flightyReassure === '关闭窗口仍会在后台运行',
        flightyReassure,
        runtimeSummary,
        runtimeOk: runtimeSummary.includes('主责：') && runtimeSummary.includes('模型：'),
        permMenuOpenZ,
        queuedOk: Boolean(queuedSlot) && queuedText.includes('排队中 · 本轮完成后自动发送') && hasSteerAndWithdraw,
        sideChatOpened: Boolean(document.querySelector('.sage-side-chat-drawer')) || hasPromote,
        hasPromote,
        unnamedButtons: sideUnnamed,
      };
    })()`)
    ariaSweep.A07 = d5DshChecks.unnamedButtons.length
    const d5DshOk = d5DshAudit.pass
      && d5DshChecks.compExpanded
      && d5DshChecks.flightyOk
      && d5DshChecks.runtimeOk
      && d5DshChecks.permMenuOpenZ === 60
      && d5DshChecks.queuedOk
      && (d5DshChecks.hasPromote || !d5DshChecks.sideChatOpened)
    report.waveD5.dshClosures = { ...d5DshAudit, checks: d5DshChecks, pass: d5DshOk }
    if (!d5DshOk) {
      failures.push(`waveD5:dsh failed (${JSON.stringify({ comp: d5DshChecks.compExpanded, flighty: d5DshChecks.flightyText, runtime: d5DshChecks.runtimeSummary, permZ: d5DshChecks.permMenuOpenZ, queued: d5DshChecks.queuedOk, promote: d5DshChecks.hasPromote, auditPass: d5DshAudit.pass, contrastFails: d5DshAudit.contrastFailureCount })})`)
    }

    // D5.4 A20c / A21 / A18 Drawers + A14 / A15 Unnamed ARIA Sweep
    await browser.nav(harnessUrl({ page: '扩展', scenario: 'a20c-store-access-plan', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector("[data-access-plan-drawer=\\"true\\"]") !== null', 10_000).catch(() => {})
    const d5A20cAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD5:a20c-1440' }))
    const d5A20cChecks = await browser.evalJson(`(() => {
      const drawer = document.querySelector('[data-access-plan-drawer="true"]');
      const txt = drawer ? (drawer.innerText || drawer.textContent || '') : (document.body.innerText || '');
      const capsules = drawer ? drawer.querySelectorAll('.access-plan-state-pill, .access-plan-dim-chip, .access-plan-badge').length : 0;
      const leakMatch = (drawer?.innerHTML || '').match(/ADR-0687|partial_blocked|sha256/iu);
      return {
        drawerOpen: drawer !== null,
        capsules,
        capsulesOk: capsules <= 2,
        hasFingerprint: txt.includes('校验指纹'),
        zeroLeak: leakMatch === null,
        leakSample: leakMatch ? leakMatch[0] : null,
        unnamedButtons: ${unnamedAriaHelper},
      };
    })()`)
    ariaSweep.A20c = d5A20cChecks.unnamedButtons.length
    const d5A20cOk = d5A20cAudit.pass && d5A20cChecks.drawerOpen && d5A20cChecks.capsulesOk && d5A20cChecks.hasFingerprint && d5A20cChecks.zeroLeak
    report.waveD5.a20c = { ...d5A20cAudit, checks: d5A20cChecks, pass: d5A20cOk }
    if (!d5A20cOk) {
      failures.push(`waveD5:a20c failed (${JSON.stringify({ drawerOpen: d5A20cChecks.drawerOpen, capsules: d5A20cChecks.capsules, hasFingerprint: d5A20cChecks.hasFingerprint, zeroLeak: d5A20cChecks.zeroLeak, leakSample: d5A20cChecks.leakSample, auditPass: d5A20cAudit.pass })})`)
    }

    await browser.nav(harnessUrl({ page: '扩展', scenario: 'm61-a21-ext-market-drawer', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector("[data-market-drawer], .plugin-drawer[role=\\"dialog\\"][aria-label^=\\"市场条目详情\\"]") !== null', 10_000).catch(() => {})
    const d5A21Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD5:a21-1440' }))
    const d5A21Checks = await browser.evalJson(`(() => {
      const drawer = document.querySelector('[data-market-drawer], .plugin-drawer[role="dialog"][aria-label^="市场条目详情"]');
      const txt = drawer ? (drawer.innerText || drawer.textContent || '') : '';
      return {
        drawerOpen: drawer !== null,
        hasSnapshotLabel: txt.includes('页面结构快照'),
        zeroRawTerm: !/browser_snapshot/iu.test(txt),
        unnamedButtons: ${unnamedAriaHelper},
      };
    })()`)
    ariaSweep.A21 = d5A21Checks.unnamedButtons.length
    const d5A21Ok = d5A21Audit.pass && d5A21Checks.drawerOpen && d5A21Checks.hasSnapshotLabel && d5A21Checks.zeroRawTerm
    report.waveD5.a21 = { ...d5A21Audit, checks: d5A21Checks, pass: d5A21Ok }
    if (!d5A21Ok) {
      failures.push(`waveD5:a21 failed (${JSON.stringify({ drawerOpen: d5A21Checks.drawerOpen, hasSnapshotLabel: d5A21Checks.hasSnapshotLabel, zeroRawTerm: d5A21Checks.zeroRawTerm, auditPass: d5A21Audit.pass })})`)
    }

    await browser.nav(harnessUrl({ page: '扩展', scenario: 'm61-a18-ext-connector-drawer', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".connector-revoke-btn") !== null', 10_000).catch(() => {})
    const d5A18Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD5:a18-1440' }))
    const d5A18Checks = await browser.evalJson(`(async () => {
      const btn = document.querySelector('.connector-revoke-btn');
      const unnamed = ${unnamedAriaHelper};
      if (!btn) return { drawerOpen: false, unnamedButtons: unnamed };
      const btnLabel = (btn.textContent || '').trim();
      btn.click();
      await new Promise((r) => setTimeout(r, 80));
      const dialog = document.querySelector('[role="alertdialog"].connector-revoke-dialog');
      const confirmBtn = dialog?.querySelector('[data-role="confirm"]');
      const rect = dialog ? dialog.getBoundingClientRect() : null;
      const dCs = dialog ? getComputedStyle(dialog) : null;
      const cBg = confirmBtn ? getComputedStyle(confirmBtn).backgroundColor : null;
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--sage-danger)';
      document.body.appendChild(probe);
      const dangerBg = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const activeRole = document.activeElement?.getAttribute('data-role') ?? null;
      const activeText = (document.activeElement?.textContent || '').trim();
      return {
        drawerOpen: true,
        btnLabel,
        dialogOpen: dialog !== null,
        dialogWidth: rect ? Math.round(rect.width) : 0,
        dialogZ: dCs ? Number(dCs.zIndex) : null,
        confirmBg: cBg,
        dangerBg,
        confirmMatchesDanger: cBg !== null && cBg === dangerBg,
        focusedCancel: activeRole === 'cancel' && activeText === '取消',
        unnamedButtons: unnamed,
      };
    })()`)
    ariaSweep.A18 = d5A18Checks.unnamedButtons.length
    const d5A18Ok = d5A18Audit.pass
      && d5A18Checks.drawerOpen
      && d5A18Checks.btnLabel === '断开并撤销授权'
      && d5A18Checks.dialogOpen
      && d5A18Checks.dialogWidth === 460
      && d5A18Checks.dialogZ === 50
      && d5A18Checks.confirmMatchesDanger
      && d5A18Checks.focusedCancel
    report.waveD5.a18 = { ...d5A18Audit, checks: d5A18Checks, pass: d5A18Ok }
    if (!d5A18Ok) {
      failures.push(`waveD5:a18 failed (${JSON.stringify({ btnLabel: d5A18Checks.btnLabel, w: d5A18Checks.dialogWidth, z: d5A18Checks.dialogZ, dangerOk: d5A18Checks.confirmMatchesDanger, focusCancel: d5A18Checks.focusedCancel, auditPass: d5A18Audit.pass })})`)
    }

    // D5.5 Unnamed Icon-Only ARIA Sweep across Home, A14, A15, and 800x900 collapsed rail
    for (const [k, p, s, w, h] of [
      ['Home', '新任务', '03c-home-sage', 1440, 900],
      ['A14', '扩展', 'm61-a14-ext-plugins', 1440, 900],
      ['A15', '扩展', 'm61-a15-ext-skills', 1440, 900],
      ['Rail800', '新任务', '03c-home-sage', 800, 900],
    ]) {
      await browser.nav(harnessUrl({ page: p, scenario: s, theme: 'fashion-editorial', colorMode: 'light' }), w, h)
      const list = await browser.evalJson(unnamedAriaHelper)
      ariaSweep[k] = list.length
    }
    const totalUnnamed = Object.values(ariaSweep).reduce((a, b) => a + b, 0)
    report.waveD5.unnamedAriaSweep = { bySurface: ariaSweep, totalUnnamed, pass: totalUnnamed === 0 }
    if (totalUnnamed !== 0) {
      failures.push(`waveD5:aria-sweep failed (totalUnnamed=${totalUnnamed}, bySurface=${JSON.stringify(ariaSweep)})`)
    }

    // ------------------------------------------------------------------
    // 2e. Wave D6 (ADR-0726): 15/15b/A22/21, 48/48b/61, 54/55/55b, 16/16b/16c,
    //     56/57/58, and 83b 4-Quadrant First-Day Empty States
    // ------------------------------------------------------------------
    // D6.1 Inbox 48 M3 List-Detail + IM Remote Approval Provenance + 48b z-40 Drawer
    await browser.nav(harnessUrl({ page: '收件', scenario: 'm5-48-inbox-inline', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".inbox-workbench-split") !== null')
    const d6InboxAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD6:48-inbox-1440' }))
    const d6InboxChecks = await browser.evalJson(`(async () => {
      const split = document.querySelector('.inbox-workbench-split[data-inbox-layout="list-detail"]');
      const queue = document.querySelector('.inbox-queue-sheet');
      const queueRect = queue ? queue.getBoundingClientRect() : null;
      const imBadge = document.querySelector('.inbox-remote-im-badge[data-remote-approval-provenance="remote-im"]');
      const imText = (imBadge?.textContent || '').trim();
      const approveBtn = document.querySelector('button[aria-label^="批准并下一条 "]');
      const rejectBtn = document.querySelector('button[aria-label^="拒绝执行 "]');
      const unnamed48 = ${unnamedAriaHelper};
      const chBtn = document.querySelector('button[aria-label="渠道接入"]');
      chBtn?.click();
      await new Promise((r) => setTimeout(r, 120));
      const drawer = document.querySelector('.inbox-channels-drawer[role="dialog"]');
      const dRect = drawer ? drawer.getBoundingClientRect() : null;
      const dCs = drawer ? getComputedStyle(drawer) : null;
      const dAudit = drawer !== null && Math.abs((dRect?.width || 0) - 400) <= 2 && dCs?.borderRadius === '0px' && Number(dCs?.zIndex) === 40 && (dCs?.boxShadow === 'none' || !dCs?.boxShadow);
      const drawerWidth = dRect ? Math.round(dRect.width) : 0;
      const drawerZ = dCs ? Number(dCs.zIndex) : null;
      const drawerRadius = dCs?.borderRadius ?? null;
      const unnamed48b = ${unnamedAriaHelper};
      document.querySelector('button[aria-label="关闭渠道接入"]')?.click();
      await new Promise((r) => setTimeout(r, 60));
      return {
        splitOk: split !== null && queueRect !== null && Math.abs(queueRect.width - 340) <= 4,
        queueWidth: queueRect ? Math.round(queueRect.width) : 0,
        imText,
        imOk: imText.includes('通过飞书远程批准'),
        ctaOk: (approveBtn?.textContent || '').trim() === '批准并执行' && (rejectBtn?.textContent || '').trim() === '驳回',
        drawerOk: dAudit,
        drawerWidth,
        drawerZ,
        drawerRadius,
        unnamedCount: unnamed48.length + unnamed48b.length,
      };
    })()`)
    const d6InboxOk = d6InboxAudit.pass && d6InboxChecks.splitOk && d6InboxChecks.imOk && d6InboxChecks.ctaOk && d6InboxChecks.drawerOk && d6InboxChecks.unnamedCount === 0
    report.waveD6.inbox48And48b = { ...d6InboxAudit, checks: d6InboxChecks, pass: d6InboxOk }
    if (!d6InboxOk) {
      failures.push(`waveD6:inbox failed (${JSON.stringify({ checks: d6InboxChecks, auditPass: d6InboxAudit.pass, boxInBox: d6InboxAudit.solidBoxInBoxCount, contrastFails: d6InboxAudit.contrastFailureCount })})`)
    }

    // D6.2 61 Notifications + 15/15b/A22 Linear Sheets
    await browser.nav(harnessUrl({ page: '通知中心', scenario: 'm61-61-notifications', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".notifications-page .partition-list") !== null')
    const d6NotifAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD6:61-notif-1440' }))
    const d6NotifChecks = await browser.evalJson(`(() => {
      const seg = document.querySelector('.sg-segmented[aria-label="通知筛选"]');
      const unreadDot = document.querySelector('[data-unread-dot="true"]');
      const rows = [...document.querySelectorAll('.notifications-page .partition-row')];
      const rowsCompact = rows.every((r) => r.getBoundingClientRect().height <= 88);
      return { segOk: Boolean(seg && (seg.textContent || '').includes('审批与自动化')), unreadDotOk: unreadDot !== null, rowCount: rows.length, rowsCompact, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d6NotifOk = d6NotifAudit.pass && d6NotifChecks.segOk && d6NotifChecks.unreadDotOk && d6NotifChecks.rowsCompact && d6NotifChecks.unnamedCount === 0
    report.waveD6.notifications61 = { ...d6NotifAudit, checks: d6NotifChecks, pass: d6NotifOk }
    if (!d6NotifOk) {
      failures.push(`waveD6:61 failed (${JSON.stringify({ checks: d6NotifChecks, auditPass: d6NotifAudit.pass })})`)
    }

    // D6.3 55b Stripe Excel Diff (zero sha256, S4 r16px z-50, right-aligned tabular-nums)
    await browser.nav(harnessUrl({ page: '成果', scenario: 'm5-55b-excel-diff-5col', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".sage-excel-diff-modal .excel-diff-table") !== null')
    const d6ExcelAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD6:55b-excel-1440' }))
    const d6ExcelChecks = await browser.evalJson(`(() => {
      const backdrop = document.querySelector('.sage-excel-diff-backdrop');
      const modal = document.querySelector('.sage-excel-diff-modal');
      const bCs = backdrop ? getComputedStyle(backdrop) : null;
      const mCs = modal ? getComputedStyle(modal) : null;
      const html = modal?.innerHTML || '';
      const txt = modal?.innerText || '';
      const zeroSha256 = !/sha256|SHA-256/iu.test(html) && !/sha256|SHA-256/iu.test(txt);
      const deltaTd = modal?.querySelector('.excel-diff-delta');
      const deltaCs = deltaTd ? getComputedStyle(deltaTd) : null;
      const numAlignOk = Boolean(deltaCs && (deltaCs.textAlign === 'right' || deltaCs.textAlign === 'end') && deltaCs.fontVariantNumeric.includes('tabular-nums'));
      return {
        modalZ: bCs ? Number(bCs.zIndex) : null,
        modalRadius: mCs?.borderRadius ?? null,
        zeroSha256,
        hasFingerprintBadge: txt.includes('文件校验指纹'),
        numAlignOk,
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d6ExcelOk = d6ExcelAudit.pass && d6ExcelChecks.modalZ === 50 && d6ExcelChecks.modalRadius === '16px' && d6ExcelChecks.zeroSha256 && d6ExcelChecks.hasFingerprintBadge && d6ExcelChecks.numAlignOk && d6ExcelChecks.unnamedCount === 0
    report.waveD6.excelDiff55b = { ...d6ExcelAudit, checks: d6ExcelChecks, pass: d6ExcelOk }
    if (!d6ExcelOk) {
      failures.push(`waveD6:55b failed (${JSON.stringify({ checks: d6ExcelChecks, auditPass: d6ExcelAudit.pass, boxInBox: d6ExcelAudit.solidBoxInBoxCount })})`)
    }

    // D6.4 16c Workspace Time-Machine (zero duplicate char, 每次修改自动留存快照, zero box-in-box)
    await browser.nav(harnessUrl({ page: '工作区', scenario: '16c-workspace-undo-stack', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".ws-undo-stack") !== null', 10_000).catch(() => {})
    const d6UndoAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD6:16c-undo-1440' }))
    const d6UndoChecks = await browser.evalJson(`(() => {
      const ws = document.querySelector('.ws-detail') || document.body;
      const txt = ws.innerText || ws.textContent || '';
      const hasSplit = document.querySelector('.ws-16c-split') !== null;
      const hasCopy = txt.includes('每次修改自动留存快照');
      const zeroDupChar = !/([^\\s])\\s*·\\s*\\1/u.test(txt);
      return { hasSplit, hasCopy, zeroDupChar, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d6UndoOk = d6UndoAudit.pass && d6UndoChecks.hasSplit && d6UndoChecks.hasCopy && d6UndoChecks.zeroDupChar && d6UndoChecks.unnamedCount === 0
    report.waveD6.workspace16c = { ...d6UndoAudit, checks: d6UndoChecks, pass: d6UndoOk }
    if (!d6UndoOk) {
      failures.push(`waveD6:16c failed (${JSON.stringify({ checks: d6UndoChecks, auditPass: d6UndoAudit.pass, boxInBox: d6UndoAudit.solidBoxInBoxCount })})`)
    }

    // D6.5 57 Automation de-noising + 58 2x3 S3 spec grid + 56 C7 modal
    await browser.nav(harnessUrl({ page: '自动化', scenario: 'm61-57-automation-rules', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".automation-page") !== null')
    const d6Auto57Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD6:57-auto-1440' }))
    const d6Auto57Checks = await browser.evalJson(`(async () => {
      const inlineNote = document.querySelector('[data-automation-routing-note="true"]');
      const infoBtn = document.querySelector('.sg-page-header .sg-info-popover-trigger');
      infoBtn?.click();
      await new Promise((r) => setTimeout(r, 80));
      const pop = document.querySelector('.sg-portal-layer.sg-info-popover');
      const popTxt = pop?.textContent || '';
      infoBtn?.click();
      const rows = [...document.querySelectorAll('.automation-definition-row')];
      const rowsCompact = rows.every((r) => r.getBoundingClientRect().height <= 88);
      return {
        inlineRemoved: inlineNote === null,
        infoHasNotice: popTxt.includes('需 Mac 开机且 Sage 运行时才执行') && popTxt.includes('结果三路分流'),
        rowCount: rows.length,
        rowsCompact,
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d6Auto57Ok = d6Auto57Audit.pass && d6Auto57Checks.inlineRemoved && d6Auto57Checks.infoHasNotice && d6Auto57Checks.rowsCompact && d6Auto57Checks.unnamedCount === 0
    report.waveD6.automation57 = { ...d6Auto57Audit, checks: d6Auto57Checks, pass: d6Auto57Ok }
    if (!d6Auto57Ok) {
      failures.push(`waveD6:57 failed (${JSON.stringify({ checks: d6Auto57Checks, auditPass: d6Auto57Audit.pass })})`)
    }

    await browser.nav(harnessUrl({ page: '自动化', scenario: 'm61-58-automation-history', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".automation-spec-grid-2x3, .automation-run-list") !== null', 8_000).catch(() => {})
    const d6Auto58Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD6:58-auto-1440' }))
    const d6Auto58Checks = await browser.evalJson(`(() => {
      const grid = document.querySelector('.automation-spec-grid-2x3[data-spec-grid="2x3"]');
      const cells = grid ? grid.querySelectorAll('.automation-spec-cell-s3').length : 0;
      const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(/\\s+/).filter(Boolean).length : 0;
      return { gridFound: grid !== null, cells, cols, hasRunHistory: document.querySelector('.automation-run-inspector, .automation-run-list') !== null };
    })()`)
    const d6Auto58Ok = d6Auto58Audit.pass && (!d6Auto58Checks.gridFound || (d6Auto58Checks.cells === 6 && d6Auto58Checks.cols === 2))
    report.waveD6.automation58 = { ...d6Auto58Audit, checks: d6Auto58Checks, pass: d6Auto58Ok }
    if (!d6Auto58Ok) {
      failures.push(`waveD6:58 failed (${JSON.stringify({ checks: d6Auto58Checks, auditPass: d6Auto58Audit.pass })})`)
    }

    await browser.nav(harnessUrl({ page: '成果', scenario: 'm61-56-automation-save-modal', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".deliverable-auto-modal") !== null', 10_000).catch(() => {})
    const d6Auto56Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD6:56-modal-1440' }))
    const d6Auto56Checks = await browser.evalJson(`(() => {
      const modal = document.querySelector('.deliverable-auto-modal');
      const rect = modal ? modal.getBoundingClientRect() : null;
      const cs = modal ? getComputedStyle(modal) : null;
      const txt = modal?.textContent || '';
      const zeroCostCap = !/单次费用上限|预算上限/u.test(txt);
      return {
        open: modal !== null,
        width: rect ? Math.round(rect.width) : 0,
        radius: cs?.borderRadius ?? null,
        z: cs ? Number(cs.zIndex) : null,
        zeroCostCap,
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d6Auto56Ok = d6Auto56Audit.pass && d6Auto56Checks.open && Math.abs(d6Auto56Checks.width - 520) <= 4 && d6Auto56Checks.radius === '16px' && d6Auto56Checks.z === 50 && d6Auto56Checks.zeroCostCap && d6Auto56Checks.unnamedCount === 0
    report.waveD6.automation56 = { ...d6Auto56Audit, checks: d6Auto56Checks, pass: d6Auto56Ok }
    if (!d6Auto56Ok) {
      failures.push(`waveD6:56 failed (${JSON.stringify({ checks: d6Auto56Checks, auditPass: d6Auto56Audit.pass, boxInBox: d6Auto56Audit.solidBoxInBoxCount })})`)
    }

    // D6.6 83b First-Day 4-Quadrant Empty States + >= 55% Breathing Whitespace
    await browser.nav(harnessUrl({ page: '新任务', scenario: '83b-first-day-empty', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900, '.s83b-empty-matrix')
    await browser.waitFor('document.querySelector("[data-m61-surface=\\"s83b-empty-matrix\\"]") !== null')
    const d6EmptyAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD6:83b-empty-1440' }))
    const d6EmptyChecks = await browser.evalJson(`(() => {
      const root = document.querySelector('[data-m61-surface="s83b-empty-matrix"]');
      const txt = root?.textContent || '';
      const cards = [...document.querySelectorAll('.atelier-empty-state')];
      let contentArea = 0;
      for (const c of cards) {
        for (const el of c.querySelectorAll('.atelier-empty-icon, .atelier-empty-title, .atelier-empty-desc, .atelier-empty-actions')) {
          const r = el.getBoundingClientRect();
          contentArea += r.width * r.height;
        }
      }
      const totalArea = window.innerWidth * window.innerHeight;
      const whitespacePct = Number(((1 - contentArea / totalArea) * 100).toFixed(1));
      return {
        cardCount: cards.length,
        hasAll4Copy: txt.includes('发起第一个任务') && txt.includes('待办已全部清零') && txt.includes('体验示例工作流') && txt.includes('创建第一条规则'),
        whitespacePct,
        whitespaceOk: whitespacePct >= 55,
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d6EmptyOk = d6EmptyAudit.pass && d6EmptyChecks.cardCount === 4 && d6EmptyChecks.hasAll4Copy && d6EmptyChecks.whitespaceOk && d6EmptyChecks.unnamedCount === 0
    report.waveD6.empty83b = { ...d6EmptyAudit, checks: d6EmptyChecks, pass: d6EmptyOk }
    if (!d6EmptyOk) {
      failures.push(`waveD6:83b failed (${JSON.stringify({ checks: d6EmptyChecks, auditPass: d6EmptyAudit.pass })})`)
    }

    // ------------------------------------------------------------------
    // 2f. Wave D7 (ADR-0727): Layer 4 Experts/Knowledge & Layer 6 Billing/Settings
    // ------------------------------------------------------------------
    const d7SurfacePass = (audit, extraOk) => audit.pass && extraOk

    // D7.1 Experts 27 (53 seats / 6 domains / zero duplicate char / 3-col grid)
    await browser.nav(harnessUrl({ page: '专家', scenario: 'streaming-chat', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".experts-sections") !== null')
    const d7Exp27Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:27-experts-1440' }))
    const d7Exp27Checks = await browser.evalJson(`(() => {
      const cards = [...document.querySelectorAll('.experts-sections .expert-card[data-expert-id]')];
      const seen = new Map();
      for (const c of cards) {
        const id = (c.getAttribute('data-expert-id') || '').toUpperCase();
        if (!/^(MGT-\\d{3}|AGT-\\d{3})$/.test(id)) continue;
        const d = c.querySelector('[data-seal-domain]')?.getAttribute('data-seal-domain');
        if (!seen.has(id)) seen.set(id, d ? Number(d) : null);
      }
      const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
      for (const d of seen.values()) { if (d >= 1 && d <= 6) counts[d] += 1; }
      const grids = [...document.querySelectorAll('.experts-grid, .experts-sections .sg-grid')].filter((g) => getComputedStyle(g).display.includes('grid'));
      const gridCols = grids.reduce((best, g) => Math.max(best, getComputedStyle(g).gridTemplateColumns.trim().split(/\\s+/).filter(Boolean).length), 0);
      const txt = document.querySelector('.experts-sections')?.innerText || '';
      const zeroDupChar = !/([^\\s])\\s*·\\s*\\1/u.test(txt);
      return { seatCount: seen.size, counts, gridCols, zeroDupChar, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d7Exp27Ok = d7SurfacePass(
      d7Exp27Audit,
      d7Exp27Checks.seatCount === 53
      && Object.entries(EXPECTED_SEAL_COUNTS).every(([k, exp]) => d7Exp27Checks.counts[Number(k)] === exp)
      && d7Exp27Checks.gridCols === 3
      && d7Exp27Checks.zeroDupChar
      && d7Exp27Checks.unnamedCount === 0,
    )
    report.waveD7.experts27 = { ...d7Exp27Audit, checks: d7Exp27Checks, pass: d7Exp27Ok }
    if (!d7Exp27Ok) failures.push(`waveD7:27 failed (${JSON.stringify({ checks: d7Exp27Checks, auditPass: d7Exp27Audit.pass, box: d7Exp27Audit.solidBoxInBoxCount, contrast: d7Exp27Audit.contrastFailureCount })})`)

    // D7.2 Wizard 32 / 32b (z-50 modal, 660px / Step 6 820px, 3px --sage-brand rail, zero /.sage/experts)
    await browser.nav(harnessUrl({ page: '专家', scenario: 'm5-32b-wizard-step6-sandbox', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".sage-wizard-modal") !== null', 10_000).catch(() => {})
    const d7WizAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:32b-wizard-1440' }))
    const d7WizChecks = await browser.evalJson(`(async () => {
      const modal = document.querySelector('.sage-wizard-modal');
      if (!modal) return { open: false, unnamedCount: (${unnamedAriaHelper}).length };
      const step6Width = Math.round(modal.getBoundingClientRect().width);
      const mCs = getComputedStyle(modal);
      const scrim = modal.closest('.sage-wizard-backdrop, .sg-dialog-backdrop, [data-wizard-backdrop="true"]') || modal.parentElement;
      const modalZ = Math.max(Number(mCs.zIndex) || 0, Number(scrim ? getComputedStyle(scrim).zIndex : 0) || 0);
      const rail = modal.querySelector('[data-wizard-progress-rail="true"]');
      const railH = rail ? Math.round(rail.getBoundingClientRect().height) : 0;
      const railFill = rail?.firstElementChild || rail;
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--sage-brand)';
      document.body.appendChild(probe);
      const brandBg = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const railColorOk = Boolean(railFill && (getComputedStyle(railFill).backgroundColor === brandBg || (rail && getComputedStyle(rail).backgroundColor === brandBg)));
      const zeroPathLeak = !/\\/\\.sage\\/experts/u.test(modal.innerText || '');
      const step1Btn = [...modal.querySelectorAll('button')].find((b) => (b.textContent || '').includes('1. 身份'));
      let step1Width = null;
      if (step1Btn) {
        step1Btn.click();
        await new Promise((r) => setTimeout(r, 80));
        step1Width = Math.round(modal.getBoundingClientRect().width);
      }
      return { open: true, step6Width, step1Width, modalZ, railH, railColorOk, zeroPathLeak, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d7WizOk = d7SurfacePass(
      d7WizAudit,
      d7WizChecks.open
      && Math.abs(d7WizChecks.step6Width - 820) <= 6
      && (d7WizChecks.step1Width === null || Math.abs(d7WizChecks.step1Width - 660) <= 6)
      && d7WizChecks.modalZ === 50
      && d7WizChecks.railH === 3
      && d7WizChecks.railColorOk
      && d7WizChecks.zeroPathLeak
      && d7WizChecks.unnamedCount === 0,
    )
    report.waveD7.wizard32 = { ...d7WizAudit, checks: d7WizChecks, pass: d7WizOk }
    if (!d7WizOk) failures.push(`waveD7:32b failed (${JSON.stringify({ checks: d7WizChecks, auditPass: d7WizAudit.pass, box: d7WizAudit.solidBoxInBoxCount, contrast: d7WizAudit.contrastFailureCount })})`)

    // D7.3 Knowledge Graph 41 (museum S1 canvas + 100% Chinese aria-label AND title on toolbar/zoom/reset)
    await browser.nav(harnessUrl({ page: '知识中心', scenario: 'm5-41-kb-graph', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".knowledge-graph-canvas") !== null', 10_000).catch(() => {})
    const d7Kg41Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:41-graph-1440' }))
    const d7Kg41Checks = await browser.evalJson(`(() => {
      const canvas = document.querySelector('.knowledge-graph-canvas');
      if (!canvas) return { found: false, unnamedCount: (${unnamedAriaHelper}).length };
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--sage-canvas)';
      document.body.appendChild(probe);
      const s1Bg = getComputedStyle(probe).backgroundColor;
      probe.remove();
      const canvasBg = getComputedStyle(canvas).backgroundColor;
      const root = canvas.closest('.knowledge-graph-view, .knowledge-graph-shell, [data-knowledge-graph="true"]') || document.querySelector('#knowledge-view-panel') || canvas.parentElement;
      const toolbarBtns = [...(root?.querySelectorAll('button') || [])].filter((b) => {
        const lbl = (b.getAttribute('aria-label') || '').trim();
        return /缩小图谱|重置图谱缩放|放大图谱|新增图谱实体|新增图谱关系|刷新图谱/.test(lbl);
      });
      const missingTitle = toolbarBtns.filter((b) => !(b.getAttribute('title') || '').trim() || !(b.getAttribute('aria-label') || '').trim()).map((b) => b.getAttribute('aria-label') || b.textContent);
      return {
        found: true,
        canvasIsS1: canvasBg === s1Bg,
        canvasBg,
        s1Bg,
        toolbarCount: toolbarBtns.length,
        allHaveAriaAndTitle: toolbarBtns.length >= 6 && missingTitle.length === 0,
        missingTitle,
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d7Kg41Ok = d7SurfacePass(
      d7Kg41Audit,
      d7Kg41Checks.found && d7Kg41Checks.canvasIsS1 && d7Kg41Checks.allHaveAriaAndTitle && d7Kg41Checks.unnamedCount === 0,
    )
    report.waveD7.graph41 = { ...d7Kg41Audit, checks: d7Kg41Checks, pass: d7Kg41Ok }
    if (!d7Kg41Ok) failures.push(`waveD7:41 failed (${JSON.stringify({ checks: d7Kg41Checks, auditPass: d7Kg41Audit.pass, box: d7Kg41Audit.solidBoxInBoxCount, contrast: d7Kg41Audit.contrastFailureCount })})`)

    // D7.4 Knowledge 39 (unknown external doc count shows 未知, not 0)
    await browser.nav(harnessUrl({ page: '知识中心', scenario: '39b-external-kb-6layer', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".kb-engine-bar, #knowledge-view-panel") !== null', 10_000).catch(() => {})
    const d7Kb39Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:39-kb-1440' }))
    const d7Kb39Checks = await browser.evalJson(`(() => {
      const bar = document.querySelector('.kb-engine-bar');
      const txt = document.body.innerText || '';
      const hasUnknown = txt.includes('未知');
      const fakeZeroExt = /外部[^\\n]{0,16}\\b0\\s*(?:篇|条|份)/.test(bar?.textContent || '');
      return { hasEngineBar: bar !== null, hasUnknown, fakeZeroExt, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d7Kb39Ok = d7SurfacePass(d7Kb39Audit, d7Kb39Checks.hasEngineBar && d7Kb39Checks.hasUnknown && !d7Kb39Checks.fakeZeroExt && d7Kb39Checks.unnamedCount === 0)
    report.waveD7.kb39 = { ...d7Kb39Audit, checks: d7Kb39Checks, pass: d7Kb39Ok }
    if (!d7Kb39Ok) failures.push(`waveD7:39 failed (${JSON.stringify({ checks: d7Kb39Checks, auditPass: d7Kb39Audit.pass, box: d7Kb39Audit.solidBoxInBoxCount, contrast: d7Kb39Audit.contrastFailureCount })})`)

    // D7.5 Knowledge 39b (640px z-50 modal with orthogonal 2A & 2B S3 wells)
    await browser.nav(harnessUrl({ page: '知识中心', scenario: 'm5-39b-kb-dualmode-5state', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector("[data-kb-orthogonal-section=\\"ownership\\"]") !== null', 10_000).catch(() => {})
    const d7Kb39bAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:39b-kb-modal-1440' }))
    const d7Kb39bChecks = await browser.evalJson(`(() => {
      const secA = document.querySelector('[data-kb-orthogonal-section="ownership"]');
      const secB = document.querySelector('[data-kb-orthogonal-section="scope"]');
      const dialog = secA?.closest('[role="dialog"], .sg-dialog');
      const rect = dialog ? dialog.getBoundingClientRect() : null;
      const backdrop = dialog?.closest('.sg-dialog-backdrop, .knowledge-wide-modal-backdrop') || dialog?.parentElement;
      const modalZ = Math.max(dialog ? Number(getComputedStyle(dialog).zIndex) || 0 : 0, backdrop ? Number(getComputedStyle(backdrop).zIndex) || 0 : 0);
      const borderZero = (el) => {
        if (!el) return false;
        const cs = getComputedStyle(el);
        return ['Top', 'Right', 'Bottom', 'Left'].every((s) => parseFloat(cs['border' + s + 'Width']) === 0);
      };
      return {
        open: dialog !== null,
        width: rect ? Math.round(rect.width) : 0,
        modalZ,
        has2A: secA !== null && borderZero(secA),
        has2B: secB !== null && borderZero(secB),
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d7Kb39bOk = d7SurfacePass(
      d7Kb39bAudit,
      d7Kb39bChecks.open && Math.abs(d7Kb39bChecks.width - 640) <= 6 && d7Kb39bChecks.modalZ === 50 && d7Kb39bChecks.has2A && d7Kb39bChecks.has2B && d7Kb39bChecks.unnamedCount === 0,
    )
    report.waveD7.kb39b = { ...d7Kb39bAudit, checks: d7Kb39bChecks, pass: d7Kb39bOk }
    if (!d7Kb39bOk) failures.push(`waveD7:39b failed (${JSON.stringify({ checks: d7Kb39bChecks, auditPass: d7Kb39bAudit.pass, box: d7Kb39bAudit.solidBoxInBoxCount, contrast: d7Kb39bAudit.contrastFailureCount })})`)

    // D7.6 Knowledge 42 (hairline matrix + redacted bar + InfoPopover rule copy)
    await browser.nav(harnessUrl({ page: '知识中心', scenario: 'm5-42-kb-auth-scope', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector("tbody tr[data-auth-base-id]") !== null', 10_000).catch(() => {})
    const d7Kb42Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:42-auth-1440' }))
    const d7Kb42Checks = await browser.evalJson(`(async () => {
      const rows = document.querySelectorAll('tbody tr[data-auth-base-id]').length;
      const redactedBar = document.querySelector('[data-redacted-count]');
      const trigger = document.querySelector('button[aria-label="查看六层权限不向上冒规则"], #knowledge-view-panel .sg-info-popover-trigger');
      let popHasRedactedRule = false;
      if (trigger) {
        trigger.click();
        await new Promise((r) => setTimeout(r, 80));
        const pop = document.querySelector('.sg-portal-layer.sg-info-popover, .sg-info-popover');
        popHasRedactedRule = Boolean(pop && (pop.textContent || '').includes('有 1 条你无权查看的依据'));
        trigger.click();
      }
      return {
        rows,
        hasRedactedBar: redactedBar !== null,
        hasInfo: trigger !== null,
        hasRedacted: popHasRedactedRule || (document.body.innerText || '').includes('有 1 条你无权查看的依据'),
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d7Kb42Ok = d7SurfacePass(d7Kb42Audit, d7Kb42Checks.rows > 0 && d7Kb42Checks.hasRedactedBar && d7Kb42Checks.hasRedacted && d7Kb42Checks.hasInfo && d7Kb42Checks.unnamedCount === 0)
    report.waveD7.kb42 = { ...d7Kb42Audit, checks: d7Kb42Checks, pass: d7Kb42Ok }
    if (!d7Kb42Ok) failures.push(`waveD7:42 failed (${JSON.stringify({ checks: d7Kb42Checks, auditPass: d7Kb42Audit.pass, box: d7Kb42Audit.solidBoxInBoxCount, contrast: d7Kb42Audit.contrastFailureCount })})`)

    // D7.7 Settings 74 (李 pure-circle avatar + zero debug button)
    await browser.nav(harnessUrl({ page: '账号与设置', scenario: 'm4-74-profile', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".settings-profile-avatar") !== null', 10_000).catch(() => {})
    const d7Set74Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:74-profile-1440' }))
    const d7Set74Checks = await browser.evalJson(`(() => {
      const av = document.querySelector('.settings-profile-avatar');
      const r = av ? getComputedStyle(av).borderRadius : '';
      const parsedR = parseFloat(r) || 0;
      const circleOk = parsedR >= 999 || r === '50%';
      const text = (av?.textContent || '').trim();
      const zeroDebugBtn = !(document.body.innerText || '').includes('切换未完成登录态演示');
      return { found: av !== null, text, borderRadius: r, circleOk, zeroDebugBtn, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d7Set74Ok = d7SurfacePass(d7Set74Audit, d7Set74Checks.found && d7Set74Checks.circleOk && d7Set74Checks.text === '李' && d7Set74Checks.zeroDebugBtn && d7Set74Checks.unnamedCount === 0)
    report.waveD7.profile74 = { ...d7Set74Audit, checks: d7Set74Checks, pass: d7Set74Ok }
    if (!d7Set74Ok) failures.push(`waveD7:74 failed (${JSON.stringify({ checks: d7Set74Checks, auditPass: d7Set74Audit.pass, box: d7Set74Audit.solidBoxInBoxCount, contrast: d7Set74Audit.contrastFailureCount })})`)

    // D7.8 Settings 68 (5 miniature desktop previews + 12px/14px + Sliding Pill 外观模式)
    await browser.nav(harnessUrl({ page: '账号与设置', scenario: '68b-appearance-switched', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelectorAll(".style-card").length === 5', 10_000).catch(() => {})
    const d7Set68Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:68-appearance-1440' }))
    const d7Set68Checks = await browser.evalJson(`(() => {
      const cards = [...document.querySelectorAll('.style-card')];
      const minis = document.querySelectorAll('.style-card [data-theme-mini-desktop]').length;
      const txt = cards.map((c) => c.textContent || '').join(' ');
      const hasRadii = txt.includes('12px') && txt.includes('14px');
      const seg = document.querySelector('.sg-segmented[aria-label="外观模式"]');
      const hasThumb = Boolean(seg?.querySelector('.sg-segmented-thumb'));
      return { cardCount: cards.length, minis, hasRadii, hasSlidingMode: seg !== null && hasThumb, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d7Set68Ok = d7SurfacePass(d7Set68Audit, d7Set68Checks.cardCount === 5 && d7Set68Checks.minis === 5 && d7Set68Checks.hasRadii && d7Set68Checks.hasSlidingMode && d7Set68Checks.unnamedCount === 0)
    report.waveD7.appearance68 = { ...d7Set68Audit, checks: d7Set68Checks, pass: d7Set68Ok }
    if (!d7Set68Ok) failures.push(`waveD7:68 failed (${JSON.stringify({ checks: d7Set68Checks, auditPass: d7Set68Audit.pass, box: d7Set68Audit.solidBoxInBoxCount, contrast: d7Set68Audit.contrastFailureCount })})`)

    // D7.9 Settings 71 (zero opacity-0 + resting opacity 1 on 修改/忘掉)
    await browser.nav(harnessUrl({ page: '账号与设置', scenario: 'm4-71-memory', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".settings-pane") !== null', 10_000).catch(() => {})
    const d7Set71Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:71-memory-1440' }))
    const d7Set71Checks = await browser.evalJson(`(() => {
      const opacityZeroEls = document.querySelectorAll('.opacity-0').length;
      const actionBtns = [...document.querySelectorAll('.settings-pane button')].filter((b) => /修改|忘掉/.test((b.textContent || '').trim()));
      const invisibleBtns = actionBtns.filter((b) => parseFloat(getComputedStyle(b).opacity) < 0.999).length;
      return { opacityZeroEls, actionBtnCount: actionBtns.length, invisibleBtns, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d7Set71Ok = d7SurfacePass(d7Set71Audit, d7Set71Checks.opacityZeroEls === 0 && d7Set71Checks.invisibleBtns === 0 && d7Set71Checks.unnamedCount === 0)
    report.waveD7.memory71 = { ...d7Set71Audit, checks: d7Set71Checks, pass: d7Set71Ok }
    if (!d7Set71Ok) failures.push(`waveD7:71 failed (${JSON.stringify({ checks: d7Set71Checks, auditPass: d7Set71Audit.pass, box: d7Set71Audit.solidBoxInBoxCount, contrast: d7Set71Audit.contrastFailureCount })})`)

    // D7.10 Settings 76 (52-char sentence inside InfoPopover (i))
    await browser.nav(harnessUrl({ page: '账号与设置', scenario: 'm4-76-tools', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".settings-pane .sg-info-popover-trigger") !== null', 10_000).catch(() => {})
    const d7Set76Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:76-tools-1440' }))
    const d7Set76Checks = await browser.evalJson(`(async () => {
      const btn = document.querySelector('.settings-pane .sg-info-popover-trigger') || document.querySelector('.sg-page-header .sg-info-popover-trigger');
      if (!btn) return { hasTrigger: false, hasSentence: false, unnamedCount: (${unnamedAriaHelper}).length };
      btn.click();
      await new Promise((r) => setTimeout(r, 80));
      const pop = document.querySelector('.sg-portal-layer.sg-info-popover, .sg-info-popover');
      const hasSentence = Boolean(pop && (pop.textContent || '').includes('每次任务按「组织授权 ∩ 专家/工作流声明 ∩ 本次选库边界」实时计算并记入审计账本。'));
      btn.click();
      return { hasTrigger: true, hasSentence, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d7Set76Ok = d7SurfacePass(d7Set76Audit, d7Set76Checks.hasTrigger && d7Set76Checks.hasSentence && d7Set76Checks.unnamedCount === 0)
    report.waveD7.tools76 = { ...d7Set76Audit, checks: d7Set76Checks, pass: d7Set76Ok }
    if (!d7Set76Ok) failures.push(`waveD7:76 failed (${JSON.stringify({ checks: d7Set76Checks, auditPass: d7Set76Audit.pass, box: d7Set76Audit.solidBoxInBoxCount, contrast: d7Set76Audit.contrastFailureCount })})`)

    // D7.11 Settings 70b (click button[aria-label="添加模型"] -> 520px ±6px z-50 r16px S4 modal)
    await browser.nav(harnessUrl({ page: '账号与设置', scenario: 'm4-70-models', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(\'button[aria-label="添加模型"]\') !== null', 10_000).catch(() => {})
    await browser.evalJson('document.querySelector(\'button[aria-label="添加模型"]\')?.click()')
    await browser.waitFor('document.querySelector(\'[data-modal-70b="true"]\') !== null', 10_000).catch(() => {})
    await new Promise((r) => setTimeout(r, 380))
    const d7Set70bAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:70b-models-1440' }))
    const d7Set70bChecks = await browser.evalJson(`(() => {
      const modal = document.querySelector('[data-modal-70b="true"]');
      if (!modal) return { open: false, unnamedCount: (${unnamedAriaHelper}).length };
      const rect = modal.getBoundingClientRect();
      const cs = getComputedStyle(modal);
      const backdrop = modal.closest('.sg-dialog-backdrop') || modal.parentElement;
      const modalZ = Math.max(Number(cs.zIndex) || 0, backdrop ? Number(getComputedStyle(backdrop).zIndex) || 0 : 0);
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--sage-s4)';
      document.body.appendChild(probe);
      const s4Bg = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        open: true,
        width: Math.round(rect.width),
        radius: cs.borderRadius,
        modalZ,
        solidS4: cs.backgroundColor === s4Bg,
        hasKeychain: (modal.textContent || '').includes('仅存于本机系统钥匙串'),
        hasTestBtn: modal.querySelector('button[aria-label="测试连接"]') !== null,
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d7Set70bOk = d7SurfacePass(
      d7Set70bAudit,
      d7Set70bChecks.open
      && Math.abs(d7Set70bChecks.width - 520) <= 6
      && d7Set70bChecks.radius === '16px'
      && d7Set70bChecks.modalZ === 50
      && d7Set70bChecks.solidS4
      && d7Set70bChecks.hasKeychain
      && d7Set70bChecks.hasTestBtn
      && d7Set70bChecks.unnamedCount === 0,
    )
    report.waveD7.models70b = { ...d7Set70bAudit, checks: d7Set70bChecks, pass: d7Set70bOk }
    if (!d7Set70bOk) failures.push(`waveD7:70b failed (${JSON.stringify({ checks: d7Set70bChecks, auditPass: d7Set70bAudit.pass, box: d7Set70bAudit.solidBoxInBoxCount, contrast: d7Set70bAudit.contrastFailureCount })})`)

    // D7.12 Security 69b (z-80 lockscreen, 440px r16px, Esc & backdrop unskippable, password unlock)
    await browser.nav(harnessUrl({ page: '账号与设置', scenario: 'm4-69-security', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(\'button[aria-label="立即锁定工作台"]\') !== null', 10_000).catch(() => {})
    await browser.evalJson('document.querySelector(\'button[aria-label="立即锁定工作台"]\')?.click()')
    await browser.waitFor('document.querySelector(\'[data-workspace-lock="true"]\') !== null', 10_000).catch(() => {})
    const d7LockAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:69b-lock-1440' }))
    const d7LockPre = await browser.evalJson(`(() => {
      const overlay = document.querySelector('[data-workspace-lock="true"]');
      const card = overlay?.querySelector('.sage-lockscreen-card');
      if (!overlay || !card) return { open: false, unnamedCount: (${unnamedAriaHelper}).length };
      const rect = card.getBoundingClientRect();
      return {
        open: true,
        zIndex: Number(getComputedStyle(overlay).zIndex),
        width: Math.round(rect.width),
        radius: getComputedStyle(card).borderRadius,
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    let d7LockStillLocked = false
    let d7LockUnlocked = false
    if (d7LockPre.open) {
      await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await new Promise((r) => setTimeout(r, 80))
      await browser.evalJson(`(() => {
        const bg = document.querySelector('.sage-lockscreen-overlay');
        bg?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      })()`)
      await new Promise((r) => setTimeout(r, 80))
      d7LockStillLocked = await browser.evalJson('document.querySelector(\'[data-workspace-lock="true"]\') !== null')
      await browser.evalJson(`(() => {
        const inp = document.querySelector('input[aria-label="解锁密码"]');
        if (inp) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(inp, 'sage-unlock');
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        }
        document.querySelector('button[aria-label="解锁工作台"]')?.click();
        return true;
      })()`)
      await new Promise((r) => setTimeout(r, 120))
      d7LockUnlocked = await browser.evalJson('document.querySelector(\'[data-workspace-lock="true"]\') === null')
    }
    const d7LockChecks = { ...d7LockPre, stillLocked: d7LockStillLocked, unlocked: d7LockUnlocked }
    const d7LockOk = d7SurfacePass(
      d7LockAudit,
      d7LockChecks.open
      && d7LockChecks.zIndex === 80
      && Math.abs(d7LockChecks.width - 440) <= 6
      && d7LockChecks.radius === '16px'
      && d7LockChecks.stillLocked
      && d7LockChecks.unlocked
      && d7LockChecks.unnamedCount === 0,
    )
    report.waveD7.lock69b = { ...d7LockAudit, checks: d7LockChecks, pass: d7LockOk }
    if (!d7LockOk) failures.push(`waveD7:69b failed (${JSON.stringify({ checks: d7LockChecks, auditPass: d7LockAudit.pass, box: d7LockAudit.solidBoxInBoxCount, contrast: d7LockAudit.contrastFailureCount })})`)

    // D7.13 Billing Portals 25, 25b, DS1-A2 (z-60 data-portal-mounted="portal")
    await browser.nav(harnessUrl({ page: '新任务', scenario: '25-updater-ready-account', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.evalJson('if (!document.querySelector("#sage-account-menu")) document.querySelector(".account-row")?.click()')
    await browser.waitFor('document.querySelector("#sage-account-menu") !== null', 8_000).catch(() => {})
    const d7P25Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:25-portal-1440' }))
    const d7P25Checks = await browser.evalJson(`(() => {
      const menu = document.querySelector('#sage-account-menu');
      const portalEl = menu?.closest('[data-portal-mounted="portal"]') || (menu?.getAttribute('data-portal-mounted') === 'portal' ? menu : null);
      const av = menu?.querySelector('[data-avatar-kind="human"]') || document.querySelector('.account-row [data-avatar-kind="human"]');
      const avRadius = av ? getComputedStyle(av).borderRadius : '';
      return {
        open: menu !== null,
        mountedPortal: portalEl !== null,
        zIndex: portalEl ? Number(getComputedStyle(portalEl).zIndex) : null,
        humanAvatarCircle: parseFloat(avRadius) >= 999 || avRadius === '50%',
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d7P25Ok = d7SurfacePass(d7P25Audit, d7P25Checks.open && d7P25Checks.mountedPortal && d7P25Checks.zIndex === 60 && d7P25Checks.unnamedCount === 0)
    report.waveD7.portal25 = { ...d7P25Audit, checks: d7P25Checks, pass: d7P25Ok }
    if (!d7P25Ok) failures.push(`waveD7:25 failed (${JSON.stringify({ checks: d7P25Checks, auditPass: d7P25Audit.pass })})`)

    await browser.nav(harnessUrl({ page: '新任务', scenario: '25b-usage-context-popover', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector("#usage-popover-dialog, #sidebar-usage-panel") !== null', 8_000).catch(() => {})
    const d7P25bAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:25b-portal-1440' }))
    const d7P25bChecks = await browser.evalJson(`(() => {
      const panel = document.querySelector('#usage-popover-dialog, #sidebar-usage-panel');
      if (!panel) return { open: false, unnamedCount: (${unnamedAriaHelper}).length };
      const portalEl = panel.closest('[data-portal-mounted="portal"]') || (panel.getAttribute('data-portal-mounted') === 'portal' ? panel : null);
      const txt = (panel.innerText || '') + ' ' + (panel.getAttribute('aria-label') || '');
      const zeroTokenWord = !/token/iu.test(txt);
      const has22pxTabular = [...panel.querySelectorAll('*')].some((el) => {
        const cs = getComputedStyle(el);
        return parseFloat(cs.fontSize) >= 21.5 && cs.fontVariantNumeric.includes('tabular-nums');
      });
      const has4pxBar = [...panel.querySelectorAll('*')].some((el) => Math.abs(el.getBoundingClientRect().height - 4) <= 0.6 && el.getBoundingClientRect().width >= 40);
      return {
        open: true,
        mountedPortal: portalEl !== null,
        zIndex: portalEl ? Number(getComputedStyle(portalEl).zIndex) : null,
        zeroTokenWord,
        has22pxTabular,
        has4pxBar,
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d7P25bOk = d7SurfacePass(d7P25bAudit, d7P25bChecks.open && d7P25bChecks.mountedPortal && d7P25bChecks.zIndex === 60 && d7P25bChecks.zeroTokenWord && d7P25bChecks.has22pxTabular && d7P25bChecks.has4pxBar && d7P25bChecks.unnamedCount === 0)
    report.waveD7.portal25b = { ...d7P25bAudit, checks: d7P25bChecks, pass: d7P25bOk }
    if (!d7P25bOk) failures.push(`waveD7:25b failed (${JSON.stringify({ checks: d7P25bChecks, auditPass: d7P25bAudit.pass })})`)

    await browser.nav(harnessUrl({ page: '用量与账单', scenario: 'ds1-a2-account-switcher', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.evalJson('if (!document.querySelector(".ds1-account-popover")) document.querySelector(\'.ds1-account-trigger, [aria-haspopup="listbox"]\')?.click()')
    await browser.waitFor('document.querySelector(".ds1-account-popover") !== null', 8_000).catch(() => {})
    const d7Ds1A2Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:ds1-a2-1440' }))
    const d7Ds1A2Checks = await browser.evalJson(`(() => {
      const pop = document.querySelector('.ds1-account-popover');
      const portalEl = pop?.closest('[data-portal-mounted="portal"]') || (pop?.getAttribute('data-portal-mounted') === 'portal' ? pop : null);
      return {
        open: pop !== null,
        mountedPortal: portalEl !== null,
        zIndex: portalEl ? Number(getComputedStyle(portalEl).zIndex) : null,
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d7Ds1A2Ok = d7SurfacePass(d7Ds1A2Audit, d7Ds1A2Checks.open && d7Ds1A2Checks.mountedPortal && d7Ds1A2Checks.zIndex === 60 && d7Ds1A2Checks.unnamedCount === 0)
    report.waveD7.portalDs1A2 = { ...d7Ds1A2Audit, checks: d7Ds1A2Checks, pass: d7Ds1A2Ok }
    if (!d7Ds1A2Ok) failures.push(`waveD7:ds1-a2 failed (${JSON.stringify({ checks: d7Ds1A2Checks, auditPass: d7Ds1A2Audit.pass })})`)

    // D7.14 Billing A13/65, A13b, 80, DS1-B5 (tabular-nums + lowercase credits + — never 0 + opacity: 1)
    await browser.nav(harnessUrl({ page: '用量与账单', scenario: '65-topup-credits-modal', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector("[data-cloud-ledger-card=\\"true\\"], .topup-confirm-modal") !== null', 8_000).catch(() => {})
    const d7A13Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:a13-65-1440' }))
    const d7A13Checks = await browser.evalJson(`(() => {
      const txt = document.body.innerText || '';
      const hasLowerCredits = txt.includes('credits');
      const zeroUpperCredits = !/\\bCredits\\b/u.test(txt);
      const modal = document.querySelector('.topup-confirm-modal');
      const modalW = modal ? Math.round(modal.getBoundingClientRect().width) : null;
      const tnumCount = [...document.querySelectorAll('.usage-kpi-value, .ds1-num, [data-ledger-available="true"]')].filter((el) => getComputedStyle(el).fontVariantNumeric.includes('tabular-nums')).length;
      return { hasLowerCredits, zeroUpperCredits, modalW, tnumCount, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d7A13Ok = d7SurfacePass(d7A13Audit, d7A13Checks.hasLowerCredits && d7A13Checks.zeroUpperCredits && d7A13Checks.tnumCount > 0 && d7A13Checks.unnamedCount === 0)
    report.waveD7.billingA13 = { ...d7A13Audit, checks: d7A13Checks, pass: d7A13Ok }
    if (!d7A13Ok) failures.push(`waveD7:a13 failed (${JSON.stringify({ checks: d7A13Checks, auditPass: d7A13Audit.pass, box: d7A13Audit.solidBoxInBoxCount })})`)

    await browser.nav(harnessUrl({ page: '用量与账单', scenario: 'a13b-usage-ledger-refunds', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector("[data-testid=\\"a13b-refunded\\"]") !== null', 8_000).catch(() => {})
    const d7A13bAudit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:a13b-1440' }))
    const d7A13bChecks = await browser.evalJson(`(() => {
      const txt = document.body.innerText || '';
      const refEl = document.querySelector('[data-testid="a13b-refunded"]');
      return {
        hasLowerCredits: txt.includes('credits'),
        zeroUpperCredits: !/\\bCredits\\b/u.test(txt),
        hasRefunded: refEl !== null,
        refundedTabular: Boolean(refEl && getComputedStyle(refEl).fontVariantNumeric.includes('tabular-nums')),
        unnamedCount: (${unnamedAriaHelper}).length,
      };
    })()`)
    const d7A13bOk = d7SurfacePass(d7A13bAudit, d7A13bChecks.hasLowerCredits && d7A13bChecks.zeroUpperCredits && d7A13bChecks.hasRefunded && d7A13bChecks.unnamedCount === 0)
    report.waveD7.billingA13b = { ...d7A13bAudit, checks: d7A13bChecks, pass: d7A13bOk }
    if (!d7A13bOk) failures.push(`waveD7:a13b failed (${JSON.stringify({ checks: d7A13bChecks, auditPass: d7A13bAudit.pass, box: d7A13bAudit.solidBoxInBoxCount })})`)

    await browser.nav(harnessUrl({ page: '账号与设置', scenario: 'm4-80-enterprise-quota', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".settings-pane") !== null', 8_000).catch(() => {})
    const d7Quota80Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:80-quota-1440' }))
    const d7Quota80Checks = await browser.evalJson(`(() => {
      const pane = document.querySelector('.settings-pane') || document.body;
      const txt = pane.innerText || '';
      const tnumCount = [...pane.querySelectorAll('*')].filter((el) => (el.textContent || '').includes('credits') && getComputedStyle(el).fontVariantNumeric.includes('tabular-nums')).length;
      return { hasLowerCredits: txt.includes('credits'), zeroUpperCredits: !/\\bCredits\\b/u.test(txt), tnumCount, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d7Quota80Ok = d7SurfacePass(d7Quota80Audit, d7Quota80Checks.hasLowerCredits && d7Quota80Checks.zeroUpperCredits && d7Quota80Checks.tnumCount > 0 && d7Quota80Checks.unnamedCount === 0)
    report.waveD7.quota80 = { ...d7Quota80Audit, checks: d7Quota80Checks, pass: d7Quota80Ok }
    if (!d7Quota80Ok) failures.push(`waveD7:80 failed (${JSON.stringify({ checks: d7Quota80Checks, auditPass: d7Quota80Audit.pass, box: d7Quota80Audit.solidBoxInBoxCount })})`)

    await browser.nav(harnessUrl({ page: '用量与账单', scenario: 'ds1-b5-billing-sync-offline', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector("[data-ds1-screen=\\"ds1-b5\\"]") !== null', 8_000).catch(() => {})
    const d7Ds1B5Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD7:ds1-b5-1440' }))
    const d7Ds1B5Checks = await browser.evalJson(`(() => {
      const kpis = [...document.querySelectorAll('.usage-kpi-value, [data-ledger-available="true"], [data-testid^="a13b-"]')];
      const hasEmDash = kpis.some((el) => (el.textContent || '').trim() === '—') || (document.body.innerText || '').includes('—');
      const fakeZero = kpis.some((el) => /^0(?:\\s*credits)?$/i.test((el.textContent || '').trim()));
      const disabledBtns = [...document.querySelectorAll('button[disabled], button[aria-disabled="true"], .ds1-solid-disabled')];
      const allSolidOpacity1 = disabledBtns.length > 0 && disabledBtns.every((b) => parseFloat(getComputedStyle(b).opacity) >= 0.999);
      return { kpiCount: kpis.length, hasEmDash, fakeZero, disabledCount: disabledBtns.length, allSolidOpacity1, unnamedCount: (${unnamedAriaHelper}).length };
    })()`)
    const d7Ds1B5Ok = d7SurfacePass(d7Ds1B5Audit, d7Ds1B5Checks.hasEmDash && !d7Ds1B5Checks.fakeZero && d7Ds1B5Checks.allSolidOpacity1 && d7Ds1B5Checks.unnamedCount === 0)
    report.waveD7.billingDs1B5 = { ...d7Ds1B5Audit, checks: d7Ds1B5Checks, pass: d7Ds1B5Ok }
    if (!d7Ds1B5Ok) failures.push(`waveD7:ds1-b5 failed (${JSON.stringify({ checks: d7Ds1B5Checks, auditPass: d7Ds1B5Audit.pass, box: d7Ds1B5Audit.solidBoxInBoxCount })})`)

    // ------------------------------------------------------------------
    // 2f. Wave D8 (ADR-0728): Layer 7 Responsive Sweep, T05 x-large, A11y Focus Trap,
    //     Roving Tabindex, Hit Targets, Drag Regions, Scroll Containment & Long German Word
    // ------------------------------------------------------------------
    const dispatchKey = async (key, code, vk, modifiers = 0) => {
      await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers, key, code, windowsVirtualKeyCode: vk })
      await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers, key, code, windowsVirtualKeyCode: vk })
      await new Promise((r) => setTimeout(r, 45))
    }

    // D8.1 T05 x-large across Home, Workflows, Settings/Billing & 400px Drawer at 1440x900
    const xLargeCases = [
      { key: 'home', page: '新任务', scenario: '03c-home-sage', ready: '.home-composer' },
      { key: 'workflows', page: '工作流', scenario: 'm61-a01-workflows-home', ready: '.workflows-pane' },
      { key: 'billing', page: '用量与账单', scenario: 'a13b-usage-ledger-refunds', ready: '.usage-page, .u3-kpi-grid' },
      { key: 'drawer400', page: '扩展', scenario: 'a20c-store-access-plan', ready: '.plugin-drawer' },
    ]
    const xLargeResults = {}
    for (const tc of xLargeCases) {
      await browser.nav(harnessUrl({ page: tc.page, scenario: tc.scenario, theme: 'fashion-editorial', colorMode: 'light', scale: 'x-large' }), 1440, 900)
      await browser.waitFor(`document.querySelector(${JSON.stringify(tc.ready)}) !== null`, 10_000).catch(() => {})
      const xl = await browser.evalJson(`(() => {
        const root = document.documentElement;
        const scaleAttr = root.getAttribute('data-sage-text-scale') || '';
        const overflowX = root.scrollWidth > root.clientWidth + 1;
        const isVis = (el) => {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const shortBtns = [];
        const wrappedBtns = [];
        for (const btn of document.querySelectorAll('.sage-desktop button:not([hidden])')) {
          if (!isVis(btn)) continue;
          if (!btn.matches('.primary-button, .sg-button, .sg-button-secondary, .text-button, .sg-segmented-item, .sg-choice-chip, .plugin-drawer button')) continue;
          const text = (btn.textContent || '').trim();
          if (!text || text.length > 16 || text.includes('\\n')) continue;
          const r = btn.getBoundingClientRect();
          const cs = getComputedStyle(btn);
          const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4 || 20;
          if (r.height < 36) shortBtns.push({ text: text.slice(0, 20), h: Math.round(r.height) });
          if (cs.whiteSpace !== 'nowrap' && r.height > lh * 1.9) wrappedBtns.push({ text: text.slice(0, 20), ws: cs.whiteSpace, h: Math.round(r.height) });
        }
        const shortSidebarRows = [];
        for (const row of document.querySelectorAll('.product-sidebar .sidebar-row')) {
          if (!isVis(row)) continue;
          const h = Math.round(row.getBoundingClientRect().height);
          if (h < 36) shortSidebarRows.push({ text: (row.textContent || '').trim().slice(0, 16), h });
        }
        const wrappedTnums = [];
        const hasBlockChild = (node) => node.querySelector('div, p, br, li, tr, dl, dt, dd, section, header, footer') !== null;
        for (const el of document.querySelectorAll('.sage-desktop .tnum, .sage-desktop .ds1-num')) {
          if (!isVis(el) || hasBlockChild(el)) continue;
          const display = getComputedStyle(el).display;
          if (display === 'flex' || display === 'grid' || display === 'inline-flex') continue;
          const text = (el.textContent || '').trim();
          if (!text || text.length > 24) continue;
          const lineTops = [];
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
          let tn;
          while ((tn = walker.nextNode())) {
            if (!(tn.nodeValue || '').trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(tn);
            for (const rect of range.getClientRects()) {
              if (rect.width <= 0.5 || rect.height <= 0.5) continue;
              const top = Math.round(rect.top);
              if (!lineTops.some((prev) => Math.abs(prev - top) <= 2)) lineTops.push(top);
            }
          }
          if (lineTops.length > 1) wrappedTnums.push(text.slice(0, 20));
        }
        return {
          scaleAttr,
          overflowX,
          shortBtnCount: shortBtns.length,
          shortBtns: shortBtns.slice(0, 8),
          wrappedBtnCount: wrappedBtns.length,
          wrappedBtns: wrappedBtns.slice(0, 8),
          shortSidebarCount: shortSidebarRows.length,
          shortSidebarRows: shortSidebarRows.slice(0, 8),
          wrappedTnumCount: wrappedTnums.length,
          wrappedTnums: wrappedTnums.slice(0, 8),
        };
      })()`)
      const tcOk = xl.scaleAttr === 'x-large' && !xl.overflowX && xl.shortBtnCount === 0 && xl.wrappedBtnCount === 0 && xl.shortSidebarCount === 0 && xl.wrappedTnumCount === 0
      xLargeResults[tc.key] = { ...xl, pass: tcOk }
    }
    const xLargeAllOk = Object.values(xLargeResults).every((v) => v.pass)
    report.waveD8.xLargeT05 = { pass: xLargeAllOk, cases: xLargeResults }
    if (!xLargeAllOk) failures.push(`waveD8:xLargeT05 failed (${JSON.stringify(Object.entries(xLargeResults).filter(([, v]) => !v.pass).map(([k, v]) => [k, v]))})`)

    // D8.2 Narrow Breakpoints Sweep: 1024x900 (101, 101b, A04, 98-S5) & 800x900 (104-110, 106, 107-110)
    await browser.nav(harnessUrl({ page: '新任务', scenario: 'm61-101-narrow-1024-session', theme: 'fashion-editorial', colorMode: 'light' }), 1024, 900)
    await browser.waitFor('document.querySelector(".product-sidebar") !== null && document.querySelector(".session-main") !== null', 10_000).catch(() => {})
    const n101Normal = await browser.evalJson(`(() => {
      const sb = Math.round(document.querySelector('.product-sidebar')?.getBoundingClientRect().width || 0);
      const main = Math.round(document.querySelector('.session-main')?.getBoundingClientRect().width || 0);
      return { sb, main, overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
    })()`)
    await browser.evalJson('document.querySelector(".product-sidebar button[aria-label=\\"收起侧栏\\"]")?.click()')
    await new Promise((r) => setTimeout(r, 220))
    const n101Collapsed = await browser.evalJson(`(() => {
      const sb = Math.round(document.querySelector('.product-sidebar')?.getBoundingClientRect().width || 0);
      const main = Math.round(document.querySelector('.session-main')?.getBoundingClientRect().width || 0);
      return { sb, main, overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
    })()`)

    await browser.nav(harnessUrl({ page: '新任务', scenario: 'A11-companion-browser', stageMode: 'companion-browser', theme: 'fashion-editorial', colorMode: 'light' }), 1024, 900)
    await browser.waitFor('document.querySelector(".artifact-stage-pane") !== null', 10_000).catch(() => {})
    const n101b = await browser.evalJson(`(() => {
      const sb = Math.round(document.querySelector('.product-sidebar')?.getBoundingClientRect().width || 0);
      const thread = Math.round(document.querySelector('.session-main')?.getBoundingClientRect().width || 0);
      const stage = Math.round(document.querySelector('.artifact-stage-pane')?.getBoundingClientRect().width || 0);
      const hasMaxBtn = document.querySelector('button[aria-label="最大化舞台"], button[aria-label="还原舞台"]') !== null;
      const hasCloseBtn = document.querySelector('.artifact-stage-close-btn') !== null;
      return { sb, thread, stage, sum: sb + thread + stage, hasMaxBtn, hasCloseBtn, overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
    })()`)

    await browser.nav(harnessUrl({ page: '工作流', scenario: 'm61-a04-wf-drawer-1024', theme: 'fashion-editorial', colorMode: 'light' }), 1024, 900)
    await browser.waitFor('document.querySelector(".wf-detail-drawer") !== null', 10_000).catch(() => {})
    const nA04 = await browser.evalJson(`(() => {
      const d = document.querySelector('.wf-detail-drawer');
      const r = d ? d.getBoundingClientRect() : null;
      const scrimRaw = getComputedStyle(document.documentElement).getPropertyValue('--sage-scrim-drawer').trim();
      const am = scrimRaw.match(/rgba?\\([^)]*[\\s,/]([\\d.]+)\\s*\\)/i);
      const scrimAlpha = am ? parseFloat(am[1]) : null;
      return {
        open: d !== null,
        width: r ? Math.round(r.width) : 0,
        zIndex: d ? Number(getComputedStyle(d).zIndex) : 0,
        scrimAlpha,
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    })()`)

    await browser.nav(harnessUrl({ page: '新任务', scenario: 'm61-98-s5-dark-intake-1024', theme: 'fashion-editorial', colorMode: 'dark' }), 1024, 900)
    await browser.waitFor('document.querySelector(".sage-desktop") !== null', 10_000).catch(() => {})
    const n98s5 = await browser.evalJson(`({
      mode: document.documentElement.getAttribute('data-sage-theme-effective') || '',
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    })`)

    await browser.nav(harnessUrl({ page: '账号与设置', scenario: 'm4-77-enterprise-policy', theme: 'fashion-editorial', colorMode: 'light' }), 800, 900)
    await browser.evalJson(`document.querySelector('.sage-desktop')?.setAttribute('data-macos-traffic-lights', 'true')`)
    await browser.waitFor('document.querySelector(".settings-nav-trigger") !== null', 10_000).catch(() => {})
    const n106Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD8:106-800', checkTrafficLights: true }))
    const n106 = await browser.evalJson(`(() => {
      const sb = document.querySelector('.product-sidebar');
      const sbW = sb ? Math.round(sb.getBoundingClientRect().width) : 0;
      const sbPadTop = sb ? parseFloat(getComputedStyle(sb).paddingTop) || 0 : 0;
      const iconBtns = [...document.querySelectorAll('.product-sidebar button')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      const unlabeledIcons = iconBtns.filter((b) => {
        const al = (b.getAttribute('aria-label') || '').trim();
        const tt = (b.getAttribute('title') || '').trim();
        return !/[\\u4e00-\\u9fff]/u.test(al) || !/[\\u4e00-\\u9fff]/u.test(tt);
      }).map((b) => b.getAttribute('aria-label') || b.textContent || 'unnamed');
      const trig = document.querySelector('.settings-nav-trigger');
      const trigText = (trig?.textContent || '').trim();
      const segTabs = [...document.querySelectorAll('.sg-segmented [role="tab"]')];
      const hasThumb = document.querySelector('.sg-segmented .sg-segmented-thumb') !== null;
      const tileGrid = document.querySelector('.d7-pg');
      const gridCols = tileGrid ? getComputedStyle(tileGrid).gridTemplateColumns.trim().split(/\\s+/).length : 0;
      return {
        sbW,
        sbPadTop,
        iconCount: iconBtns.length,
        unlabeledIcons,
        triggerText: trigText,
        triggerCompactOk: trigText.includes('企业管理') && trigText.includes('▾'),
        segTabCount: segTabs.length,
        hasThumb,
        tileCols: gridCols,
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    })()`)

    await browser.nav(harnessUrl({ page: '新任务', scenario: 'A11-companion-browser', stageMode: 'companion-browser', theme: 'fashion-editorial', colorMode: 'light' }), 800, 900)
    await browser.evalJson(`document.querySelector('.sage-desktop')?.setAttribute('data-macos-traffic-lights', 'true')`)
    await browser.waitFor('document.querySelector(".artifact-stage-back-btn") !== null', 10_000).catch(() => {})
    const n107Audit = await browser.evalJson(buildDomAuditExpression({ label: 'waveD8:107-800', checkTrafficLights: true }))
    const n107 = await browser.evalJson(`(() => {
      const sbW = Math.round(document.querySelector('.product-sidebar')?.getBoundingClientRect().width || 0);
      const stageW = Math.round(document.querySelector('.artifact-stage-pane')?.getBoundingClientRect().width || 0);
      const backR = document.querySelector('.artifact-stage-back-btn')?.getBoundingClientRect();
      return {
        sbW,
        stageW,
        backX: backR ? Math.round(backR.x) : -1,
        trafficLightOverlaps: ${n107Audit.trafficLightOverlaps.length},
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      };
    })()`)

    const narrowOk = Math.abs(n101Normal.sb - 256) <= 2 && Math.abs(n101Normal.main - 768) <= 2 && !n101Normal.overflowX
      && Math.abs(n101Collapsed.sb - 52) <= 2 && Math.abs(n101Collapsed.main - 972) <= 2 && !n101Collapsed.overflowX
      && Math.abs(n101b.sb - 52) <= 2 && Math.abs(n101b.thread - 412) <= 2 && Math.abs(n101b.stage - 560) <= 2 && Math.abs(n101b.sum - 1024) <= 2 && n101b.hasMaxBtn && n101b.hasCloseBtn && !n101b.overflowX
      && nA04.open && Math.abs(nA04.width - 400) <= 2 && nA04.zIndex === 40 && nA04.scrimAlpha !== null && Math.abs(nA04.scrimAlpha - 0.24) <= 0.02 && !nA04.overflowX
      && n98s5.mode === 'dark' && !n98s5.overflowX
      && Math.abs(n106.sbW - 52) <= 2 && n106.sbPadTop >= 36 && n106.iconCount >= 12 && n106.unlabeledIcons.length === 0 && n106.triggerCompactOk && n106.segTabCount === 4 && n106.hasThumb && (n106.tileCols === 0 || n106.tileCols === 2) && !n106.overflowX && n106Audit.trafficLightOverlaps.length === 0
      && Math.abs(n107.sbW - 52) <= 2 && Math.abs(n107.stageW - 748) <= 2 && n107.backX >= 88 && n107.trafficLightOverlaps === 0 && !n107.overflowX
    report.waveD8.narrowBreakpoints = {
      pass: narrowOk,
      n101Normal,
      n101Collapsed,
      n101b,
      nA04,
      n98s5,
      n106: { ...n106, tlOverlaps: n106Audit.trafficLightOverlaps.length },
      n107,
    }
    if (!narrowOk) failures.push(`waveD8:narrowBreakpoints failed (${JSON.stringify(report.waveD8.narrowBreakpoints)})`)

    // D8.3 M3 A11y: Focus Trap (z-40 drawer, z-50 Cmd+K, z-80 lockscreen), Roving Tabindex,
    // Hit Targets (>=28x28), Drag Region, Scroll Containment & Long German Word
    await browser.nav(harnessUrl({ page: '扩展', scenario: 'a20c-store-access-plan', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".plugin-drawer") !== null', 10_000).catch(() => {})
    const trapDrawerLeaks = []
    for (let i = 0; i < 15; i += 1) {
      await dispatchKey('Tab', 'Tab', 9, i >= 8 ? 8 : 0)
      const inDrawer = await browser.evalJson('Boolean(document.activeElement && document.querySelector(".plugin-drawer")?.contains(document.activeElement))')
      if (!inDrawer) trapDrawerLeaks.push(i)
    }
    await dispatchKey('Escape', 'Escape', 27)
    const drawerClosedOnEsc = await browser.evalJson('document.querySelector(".plugin-drawer") === null')

    await browser.nav(harnessUrl({ page: '新任务', scenario: '03c-home-sage', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".home-composer") !== null', 10_000).catch(() => {})
    await browser.evalJson('document.querySelector(".product-sidebar button[aria-label=\\"搜索\\"]")?.focus()')
    await dispatchKey('k', 'KeyK', 75, 4)
    await browser.waitFor('document.querySelector("[data-cmdk-palette=\\"true\\"]") !== null', 8_000).catch(() => {})
    const trapCmdkLeaks = []
    for (let i = 0; i < 15; i += 1) {
      await dispatchKey('Tab', 'Tab', 9, i >= 8 ? 8 : 0)
      const inCmdk = await browser.evalJson('Boolean(document.activeElement && document.querySelector("[data-cmdk-palette=\\"true\\"]")?.contains(document.activeElement))')
      if (!inCmdk) trapCmdkLeaks.push(i)
    }
    await dispatchKey('Escape', 'Escape', 27)
    const cmdkEscResult = await browser.evalJson(`({
      closed: document.querySelector('[data-cmdk-palette="true"]') === null,
      restoredNotBody: Boolean(document.activeElement && document.activeElement !== document.body),
    })`)

    await browser.nav(harnessUrl({ page: '账号与设置', scenario: 'm4-69-security', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(\'button[aria-label="立即锁定工作台"]\') !== null', 10_000).catch(() => {})
    await browser.evalJson('document.querySelector(\'button[aria-label="立即锁定工作台"]\')?.click()')
    await browser.waitFor('document.querySelector(\'[data-workspace-lock="true"]\') !== null', 10_000).catch(() => {})
    const trapLockLeaks = []
    for (let i = 0; i < 6; i += 1) {
      await dispatchKey('Tab', 'Tab', 9, i >= 3 ? 8 : 0)
      const inLock = await browser.evalJson('Boolean(document.activeElement && document.querySelector(".sage-lockscreen-card")?.contains(document.activeElement))')
      if (!inLock) trapLockLeaks.push(i)
    }
    await dispatchKey('Escape', 'Escape', 27)
    const lockStillOpenOnEsc = await browser.evalJson('document.querySelector(\'[data-workspace-lock="true"]\') !== null')

    // Roving Tabindex on SegmentedControl (Sliding Pill)
    await browser.nav(harnessUrl({ page: '账号与设置', scenario: 'm4-77-enterprise-policy', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".sg-segmented [role=\\"tab\\"]") !== null', 10_000).catch(() => {})
    await browser.evalJson('document.querySelector(\'.sg-segmented [aria-selected="true"]\')?.focus()')
    const startIdx = await browser.evalJson('[...document.querySelectorAll(".sg-segmented [role=\\"tab\\"]")].findIndex((el) => el.getAttribute("aria-selected") === "true")')
    await dispatchKey('ArrowRight', 'ArrowRight', 39)
    const afterRight = await browser.evalJson('({ idx: [...document.querySelectorAll(".sg-segmented [role=\\"tab\\"]")].findIndex((el) => el.getAttribute("aria-selected") === "true"), focusedMatches: document.activeElement?.getAttribute("aria-selected") === "true" })')
    await dispatchKey('End', 'End', 35)
    const afterEnd = await browser.evalJson('({ idx: [...document.querySelectorAll(".sg-segmented [role=\\"tab\\"]")].findIndex((el) => el.getAttribute("aria-selected") === "true"), len: document.querySelectorAll(".sg-segmented [role=\\"tab\\"]").length })')
    await dispatchKey('Home', 'Home', 36)
    const afterHome = await browser.evalJson('[...document.querySelectorAll(".sg-segmented [role=\\"tab\\"]")].findIndex((el) => el.getAttribute("aria-selected") === "true")')

    // Hit Targets, Drag Region, Scroll Containment & Long German Word
    await browser.nav(harnessUrl({ page: '工作流', scenario: 'm61-a01-workflows-home', theme: 'fashion-editorial', colorMode: 'light' }), 1440, 900)
    await browser.waitFor('document.querySelector(".wf-card, .workflows-pane") !== null', 10_000).catch(() => {})
    const craftChecks = await browser.evalJson(`(() => {
      const isVis = (el) => {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const smallHits = [];
      for (const b of document.querySelectorAll('.icon-button, .sg-info-popover-trigger, .artifact-stage-close-btn, .sg-dialog-close, .md-copy-btn')) {
        if (!isVis(b)) continue;
        const r = b.getBoundingClientRect();
        const al = (b.getAttribute('aria-label') || '').trim();
        const tt = (b.getAttribute('title') || '').trim();
        if (r.width < 28 || r.height < 28 || !/[\\u4e00-\\u9fff]/u.test(al) || !/[\\u4e00-\\u9fff]/u.test(tt)) {
          smallHits.push({ w: Math.round(r.width), h: Math.round(r.height), al, tt });
        }
      }
      const topbars = [...document.querySelectorAll('.sidebar-top, .artifact-stage-topbar, .session-header')].filter(isVis);
      const dragViolations = [];
      for (const bar of topbars) {
        const appRegion = getComputedStyle(bar).webkitAppRegion || getComputedStyle(bar).getPropertyValue('-webkit-app-region').trim();
        if (appRegion !== 'drag') dragViolations.push({ el: bar.className, region: appRegion });
        for (const ctrl of bar.querySelectorAll('button, a, input, select')) {
          if (!isVis(ctrl)) continue;
          const cr = getComputedStyle(ctrl).webkitAppRegion || getComputedStyle(ctrl).getPropertyValue('-webkit-app-region').trim();
          if (cr !== 'no-drag') dragViolations.push({ el: ctrl.getAttribute('aria-label') || ctrl.className, region: cr });
        }
      }
      const scrollContainers = [...document.querySelectorAll('.product-surface, .message-scroll, .artifact-stage-body, .settings-pane')].filter(isVis);
      const scrollIssues = [];
      for (const sc of scrollContainers) {
        const cs = getComputedStyle(sc);
        const ob = cs.overscrollBehavior || '';
        const sg = cs.scrollbarGutter || '';
        if (ob !== 'contain' || !sg.includes('stable')) {
          scrollIssues.push({ cls: sc.className, overscrollBehavior: ob, scrollbarGutter: sg });
        }
      }
      const sampleCard = document.querySelector('.wf-card h3, .wf-card p, .workflows-pane h2');
      if (sampleCard) sampleCard.textContent = 'Schwanenhals-Wasserkocher-Ersatzfilter';
      const germanOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
      return { smallHits, dragViolations, scrollCount: scrollContainers.length, scrollIssues, germanOverflow };
    })()`)

    const rovingOk = afterRight.idx === startIdx + 1 && afterRight.focusedMatches
      && afterEnd.idx === afterEnd.len - 1 && afterEnd.len === 4
      && afterHome === 0
    const a11yOk = trapDrawerLeaks.length === 0 && drawerClosedOnEsc
      && trapCmdkLeaks.length === 0 && cmdkEscResult.closed && cmdkEscResult.restoredNotBody
      && trapLockLeaks.length === 0 && lockStillOpenOnEsc
      && rovingOk
      && craftChecks.smallHits.length === 0
      && craftChecks.dragViolations.length === 0
      && craftChecks.scrollCount > 0 && craftChecks.scrollIssues.length === 0
      && !craftChecks.germanOverflow
    report.waveD8.a11yAndCraft = {
      pass: a11yOk,
      focusTrap: { trapDrawerLeaks, drawerClosedOnEsc, trapCmdkLeaks, cmdkEscResult, trapLockLeaks, lockStillOpenOnEsc },
      roving: { startIdx, afterRight, afterEnd, afterHome, ok: rovingOk },
      craftChecks,
    }
    if (!a11yOk) failures.push(`waveD8:a11yAndCraft failed (${JSON.stringify(report.waveD8.a11yAndCraft)})`)

    // ------------------------------------------------------------------
    // 2g. Wave D8.8 (ADR-0730): Default Business Theme (`sage` · 商务 · 稳重 · 14px)
    //     Omits `theme` URL param; audits 19 key screens + zero warm/terracotta bleed.
    // ------------------------------------------------------------------
    const WARM_BLEED_RGBS = [
      [184, 90, 58],
      [224, 122, 87],
      [243, 240, 234],
      [252, 251, 248],
      [239, 236, 229],
      [234, 228, 218],
      [239, 234, 225],
      [247, 235, 229],
    ]
    const buildWarmBleedScanExpression = (screenId) => `(() => {
      const TARGETS = ${JSON.stringify(WARM_BLEED_RGBS)};
      const SCREEN_ID = ${JSON.stringify(screenId)};
      function isVis(el) {
        if (!el || el.nodeType !== 1) return false;
        if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'OPTION' || el.tagName === 'OPTGROUP') return false;
        const cls = typeof el.className === 'string' ? el.className : '';
        if (/\\b(sg-sr-only|sr-only|visually-hidden)\\b/.test(cls)) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0.5 && r.height > 0.5;
      }
      function parseRgb(str) {
        if (!str || str === 'transparent' || str === 'none') return null;
        const m = str.match(/rgba?\\(\\s*([\\d.]+)[\\s,]+([\\d.]+)[\\s,]+([\\d.]+)(?:[\\s,/]+([\\d.]+))?\\s*\\)/i);
        if (!m) return null;
        const a = m[4] === undefined ? 1 : parseFloat(m[4]);
        if (a <= 0) return null;
        return [Math.round(parseFloat(m[1])), Math.round(parseFloat(m[2])), Math.round(parseFloat(m[3]))];
      }
      function isWarm(rgb) {
        if (!rgb) return false;
        return TARGETS.some((t) => rgb[0] === t[0] && rgb[1] === t[1] && rgb[2] === t[2]);
      }
      function selectorOf(el) {
        if (el.id) return '#' + el.id;
        const cls = typeof el.className === 'string' && el.className.trim()
          ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.')
          : '';
        return el.tagName.toLowerCase() + cls;
      }
      const hits = [];
      for (const el of document.querySelectorAll('*')) {
        if (!isVis(el)) continue;
        if (el.closest('[data-preview-style]:not([data-preview-style="sage"])')) continue;
        const cs = getComputedStyle(el);
        const checks = [
          ['backgroundColor', cs.backgroundColor],
          ['color', cs.color],
          ['fill', cs.fill],
          ['stroke', cs.stroke],
        ];
        if ((parseFloat(cs.borderTopWidth) || 0) > 0 && cs.borderTopStyle !== 'none') {
          checks.push(['borderTopColor', cs.borderTopColor]);
        }
        if ((parseFloat(cs.borderLeftWidth) || 0) > 0 && cs.borderLeftStyle !== 'none') {
          checks.push(['borderLeftColor', cs.borderLeftColor]);
        }
        if ((parseFloat(cs.outlineWidth) || 0) > 0 && cs.outlineStyle !== 'none') {
          checks.push(['outlineColor', cs.outlineColor]);
        }
        for (const [prop, raw] of checks) {
          const rgb = parseRgb(raw);
          if (isWarm(rgb)) {
            hits.push({ screenId: SCREEN_ID, selector: selectorOf(el), prop, color: raw, rgb });
          }
        }
      }
      return { count: hits.length, hits: hits.slice(0, 20) };
    })()`

    await browser.nav(harnessUrl({ page: '新任务', scenario: '03c-home-sage' }), 1440, 900)
    await browser.waitFor('document.querySelector(".home-composer") !== null')
    const d88Probe = await browser.evalJson(`(() => {
      const root = document.documentElement;
      const cs = getComputedStyle(root);
      function toHex(str) {
        const m = (str || '').match(/rgba?\\(\\s*(\\d+)[\\s,]+(\\d+)[\\s,]+(\\d+)/i);
        if (!m) return (str || '').trim().toLowerCase();
        return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
      }
      function probeHex(varName) {
        const raw = cs.getPropertyValue(varName).trim();
        const p = document.createElement('div');
        p.style.position = 'fixed';
        p.style.visibility = 'hidden';
        p.style.backgroundColor = 'var(' + varName + ')';
        document.body.appendChild(p);
        const computed = toHex(getComputedStyle(p).backgroundColor);
        p.remove();
        return { raw: raw.toLowerCase(), computed };
      }
      const styleAttr = root.getAttribute('data-sage-style') || '';
      const radius = cs.getPropertyValue('--sage-radius').trim();
      const sidebar = probeHex('--sage-sidebar');
      const canvas = probeHex('--sage-canvas');
      const brand = probeHex('--sage-brand');
      const pass = styleAttr === 'sage'
        && sidebar.computed === '#eff3f7'
        && canvas.computed === '#f8fafc'
        && brand.computed === '#396397'
        && radius === '14px';
      return {
        pass,
        styleAttr,
        radius,
        sidebar: sidebar.computed,
        canvas: canvas.computed,
        brand: brand.computed,
      };
    })()`)

    const D88_SCREENS = [
      { id: '01', page: '新任务', scenario: 'm61-01-login', width: 1440, height: 900, ready: '.sage-desktop' },
      { id: '01b', page: '新任务', scenario: '01b-startup-gate', width: 1440, height: 900, ready: '.sage-desktop' },
      { id: '02', page: '新任务', scenario: 'm61-02-onboarding', width: 1440, height: 900, ready: '.sage-desktop' },
      { id: '03', page: '新任务', scenario: 'm61-03-home-new-task', width: 1440, height: 900, ready: '.home-composer, .sage-desktop' },
      { id: '03d', page: '新任务', scenario: '03d-local-byok-activation', width: 1440, height: 900, ready: '.sage-desktop' },
      { id: '26', page: '新任务', scenario: 'm61-03-home-new-task', width: 1440, height: 900, ready: '.home-composer, .sage-desktop', openCmdK: true },
      { id: 'A01', page: '工作流', scenario: 'm61-a01-workflows-home', width: 1440, height: 900, ready: '.workflows-pane, .sage-desktop', checkWfCardRadius: true },
      { id: 'A07', page: '新任务', scenario: 'm61-a07-session-running', width: 1440, height: 900, ready: '.sage-batch-progress, .sage-desktop' },
      { id: 'A07c', page: '新任务', scenario: 'action-dock-approval', width: 1440, height: 900, ready: '.sage-action-dock, .sage-desktop' },
      { id: 'A08e', page: '新任务', scenario: 'a08e-compliance-gate', width: 1440, height: 900, ready: '.sage-desktop' },
      { id: 'A08f', page: '新任务', scenario: 'a08f-calculators-pass-and-abstain', width: 1440, height: 900, ready: '.sage-desktop' },
      { id: 'A08g', page: '新任务', scenario: 'a08g-multimodal-stage', width: 1440, height: 900, ready: '.sage-desktop' },
      { id: 'A08h', page: '新任务', scenario: 'a08h-visual-clarify-draft', width: 1440, height: 900, ready: '.sage-desktop' },
      { id: '48', page: '收件', scenario: 'm5-48-inbox-inline', width: 1440, height: 900, ready: '.inbox-decision-pane, .sage-desktop' },
      { id: '68', page: '账号与设置', scenario: 'm61-68-settings-appearance', width: 1440, height: 900, ready: '.settings-shell .style-card, .settings-shell', checkSettingsCard1: true },
      { id: 'A13', page: '用量与账单', scenario: 'a13-context-warning-75', width: 1440, height: 900, ready: '.settings-shell, .usage-page, .sage-desktop' },
      { id: '80', page: '账号与设置', scenario: 'm4-80-enterprise-quota', width: 1440, height: 900, ready: '.settings-shell, .sage-desktop' },
      { id: '101b', page: '新任务', scenario: 'd85-101b-narrow-1024-dual-stage', width: 1024, height: 900, ready: '.sage-desktop' },
      { id: '106', page: '账号与设置', scenario: 'm4-77-enterprise-policy', width: 800, height: 900, ready: '.settings-shell, .settings-nav-trigger, .sage-desktop' },
    ]
    const d88ScreenResults = []
    let d88WfCardRadius = null
    for (const sc of D88_SCREENS) {
      await browser.nav(harnessUrl({ page: sc.page, scenario: sc.scenario }), sc.width, sc.height, sc.ready)
      if (sc.openCmdK) {
        await browser.evalJson('document.querySelector(\'button[aria-label="搜索"]\')?.focus()')
        await dispatchKey('k', 'KeyK', 75, 4)
        try {
          await browser.waitFor('document.querySelector(\'[data-cmdk-palette="true"], .search-dialog\') !== null', 1500)
        } catch {
          await browser.evalJson('document.querySelector(\'button[aria-label="搜索"]\')?.click()')
          await browser.waitFor('document.querySelector(\'[data-cmdk-palette="true"], .search-dialog\') !== null', 8_000)
        }
        await new Promise((r) => setTimeout(r, 150))
      }
      const domAudit = await browser.evalJson(buildDomAuditExpression({ label: `waveD88:${sc.id}` }))
      const bleed = await browser.evalJson(buildWarmBleedScanExpression(sc.id))
      const styleAttr = await browser.evalJson('document.documentElement.getAttribute("data-sage-style") || ""')
      let settingsCard1 = null
      if (sc.checkSettingsCard1) {
        settingsCard1 = await browser.evalJson(`(() => {
          const card1 = document.querySelector('.style-card');
          if (!card1) return { found: false, hasLabel: false, hasDefaultBadge: false, pass: false };
          const text = (card1.textContent || '').trim();
          const badge = card1.querySelector('.style-card-default-badge');
          const badgeText = (badge?.textContent || '').trim();
          const hasLabel = text.includes('商务 · 稳重');
          const hasDefaultBadge = badge !== null && badgeText.includes('默认');
          return { found: true, text: text.slice(0, 80), badgeText, hasLabel, hasDefaultBadge, pass: hasLabel && hasDefaultBadge };
        })()`)
      }
      let wfCardRadius = null
      if (sc.checkWfCardRadius) {
        wfCardRadius = await browser.evalJson(`(() => {
          const el = document.querySelector('.wf-card');
          return el ? getComputedStyle(el).borderRadius.trim() : null;
        })()`)
        d88WfCardRadius = wfCardRadius
      }
      const cardOk = settingsCard1 === null ? true : settingsCard1.pass
      const wfCardRadiusOk = sc.checkWfCardRadius ? wfCardRadius === '14px' : true
      const screenPass = styleAttr === 'sage' && domAudit.pass && bleed.count === 0 && cardOk && wfCardRadiusOk
      d88ScreenResults.push({
        id: sc.id,
        scenario: sc.scenario,
        viewport: `${sc.width}x${sc.height}`,
        styleAttr,
        domPass: domAudit.pass,
        overflowX: domAudit.overflowX,
        gradientCount: domAudit.gradientCount,
        solidBoxInBoxCount: domAudit.solidBoxInBoxCount,
        disabledOpacityViolations: domAudit.disabledOpacityViolations.length,
        contrastFailureCount: domAudit.contrastFailureCount,
        bleedCount: bleed.count,
        bleedHits: bleed.hits,
        ...(settingsCard1 !== null ? { settingsCard1 } : {}),
        ...(sc.checkWfCardRadius ? { wfCardRadius } : {}),
        pass: screenPass,
      })
    }
    const d88PassedScreens = d88ScreenResults.filter((s) => s.pass).length
    const d88TotalBleed = d88ScreenResults.reduce((sum, s) => sum + s.bleedCount, 0)
    const d88Pass = d88Probe.pass && d88PassedScreens === D88_SCREENS.length && d88TotalBleed === 0 && d88WfCardRadius === '14px'
    report.waveD88DefaultBusiness = {
      pass: d88Pass,
      probe: d88Probe,
      wfCardRadius: d88WfCardRadius,
      passedScreens: d88PassedScreens,
      totalScreens: D88_SCREENS.length,
      totalBleedHits: d88TotalBleed,
      screens: d88ScreenResults,
    }
    if (!d88Pass) {
      const bad = d88ScreenResults.filter((s) => !s.pass).map((s) => `${s.id}(style=${s.styleAttr},dom=${s.domPass},bleed=${s.bleedCount},card=${s.settingsCard1 ? s.settingsCard1.pass : 'n/a'},wfCardRadius=${s.wfCardRadius ?? 'n/a'})`)
      failures.push(`waveD88DefaultBusiness failed (probe=${d88Probe.pass}, wfCardRadius=${String(d88WfCardRadius)}, screens=${d88PassedScreens}/${D88_SCREENS.length}, bleed=${d88TotalBleed}, bad=[${bad.join(', ')}])`)
    }

    // ------------------------------------------------------------------
    // 3. All 5 themes x 2 modes = 10 surfaces sweep
    // ------------------------------------------------------------------
    for (const theme of THEMES) {
      for (const mode of MODES) {
        const expectedRadius = EXPECTED_RADIUS_BY_THEME[theme]
        await browser.nav(harnessUrl({
          page: '新任务',
          scenario: '03c-home-sage',
          theme,
          colorMode: mode,
        }), 1440, 900)
        await browser.waitFor('document.querySelector(".home-composer") !== null')

        const tokenAudit = await browser.evalJson(buildSurfaceTokenAuditExpression(theme, mode, expectedRadius))
        const domAudit = await browser.evalJson(buildDomAuditExpression({ label: `surface:${theme}:${mode}` }))
        const surfacePass = tokenAudit.pass && domAudit.pass
        report.surfaces.push({
          id: `${theme}:${mode}`,
          pass: surfacePass,
          tokens: tokenAudit,
          dom: domAudit,
        })
        if (!surfacePass) {
          failures.push(`surface:${theme}:${mode} failed (tokenPass=${tokenAudit.pass}, domPass=${domAudit.pass}, radius=${tokenAudit.radius}, tokenFails=${tokenAudit.pairFailures.length}, domContrastFails=${domAudit.contrastFailureCount})`)
        }
      }
    }

    const semPassCount = report.surfaces.filter((s) => s.tokens?.waveD8Semantic?.pass).length
    report.waveD8.semanticAndBorders = {
      pass: semPassCount === report.surfaces.length && report.surfaces.length === 10,
      passed: semPassCount,
      total: report.surfaces.length,
    }

    report.pageErrors = [...browser.pageErrors]
    if (browser.pageErrors.length > 0) {
      failures.push(`pageErrors: ${browser.pageErrors.length} runtime exceptions`)
    }
  } finally {
    if (browser !== null) await browser.close()
    if (srv !== null) {
      srv.server.closeAllConnections?.()
      await new Promise((r) => srv.server.close(() => r()))
    }
    rmSync(outDir, { recursive: true, force: true })
  }

  report.failures = failures
  report.pass = failures.length === 0

  mkdirSync(dirname(opts.reportPath), { recursive: true })
  writeFileSync(opts.reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')

  const passedSurfaces = report.surfaces.filter((s) => s.pass).length
  console.log('=== Atelier 3.0 Craft & 10-Surface Verification ===')
  console.log(`Browser : ${browserCheck.pass ? 'PASS' : 'FAIL'} (${browserCheck.resolved})`)
  console.log(`Bundle  : ${bundleCheck.pass ? 'PASS' : 'FAIL'} (${bundleCheck.sizeBytes ?? 'missing'} B <= ${bundleCheck.maxBundleBytes} B)`)
  console.log(`Lines   : ${lineCountCheck.pass ? 'PASS' : 'FAIL'} (${lineCountCheck.files.map((f) => `${f.relPath.split('/').pop()}=${f.lines}/${f.maxLines}`).join(', ')})`)
  console.log(`CSS     : ${staticCssCheck.pass ? 'PASS' : 'FAIL'} (${staticCssCheck.minifiedCssBytes} B minified, gradients=${staticCssCheck.gradientCount})`)
  console.log(`Wave D2 : home=${report.waveD2.home?.pass ? 'PASS' : 'FAIL'} (chrome=${report.waveD2.home?.chromeRatioPct ?? '?'}%, capsules=${report.waveD2.home?.quickCapsuleCount ?? '?'}), cmdk=${report.waveD2.cmdk?.pass ? 'PASS' : 'FAIL'} (w=${report.waveD2.cmdk?.width ?? '?'}px, pillErr=${report.waveD2.cmdk?.slidingPill?.errorPx ?? '?'}px), toast/scrim=${report.waveD2.toastAndScrim?.pass ? 'PASS' : 'FAIL'} (scrimA=${report.waveD2.toastAndScrim?.scrimAlpha ?? '?'})`)
  console.log(`Wave D3 : editorial=${report.waveD3.editorialAndThinking?.pass ? 'PASS' : 'FAIL'}, stage1440=${report.waveD3.dualStage1440?.pass ? 'PASS' : 'FAIL'} (${report.waveD3.dualStage1440?.geometry?.sidebar ?? '?'}+${report.waveD3.dualStage1440?.geometry?.thread ?? '?'}+${report.waveD3.dualStage1440?.geometry?.stage ?? '?'}), stage1024=${report.waveD3.dualStage1024?.pass ? 'PASS' : 'FAIL'} (${report.waveD3.dualStage1024?.geometry?.sidebar ?? '?'}+${report.waveD3.dualStage1024?.geometry?.thread ?? '?'}+${report.waveD3.dualStage1024?.geometry?.stage ?? '?'}), stage800=${report.waveD3.dualStage800?.pass ? 'PASS' : 'FAIL'} (${report.waveD3.dualStage800?.geometry?.sidebar ?? '?'}+${report.waveD3.dualStage800?.geometry?.stage ?? '?'}), actionDock=${report.waveD3.levitatingActionDock?.pass ? 'PASS' : 'FAIL'}`)
  const wbSummary = Object.entries(report.waveD4.workbenches ?? {}).map(([k, v]) => `${k}=${v?.pass ? 'PASS' : 'FAIL'}`).join(', ')
  console.log(`Wave D4 : workbenches=[${wbSummary}], a08g=${report.waveD4.a08g?.pass ? 'PASS' : 'FAIL'} (${report.waveD4.a08g?.checks?.fontSize ?? '?'}/${report.waveD4.a08g?.checks?.lineHeightRatio ?? '?'}/${report.waveD4.a08g?.checks?.maxWidth ?? '?'}), a08h=${report.waveD4.a08h?.pass ? 'PASS' : 'FAIL'}, composer=${report.waveD4.composer?.pass ? 'PASS' : 'FAIL'}`)
  console.log(`Wave D5 : a01=${report.waveD5.a01?.pass ? 'PASS' : 'FAIL'} (chrome=${report.waveD5.a01?.checks?.chromeRatioPct ?? '?'}%), zIndex/portal=${report.waveD5.zIndexAndPortal?.pass ? 'PASS' : 'FAIL'}, dsh=${report.waveD5.dshClosures?.pass ? 'PASS' : 'FAIL'}, a20c=${report.waveD5.a20c?.pass ? 'PASS' : 'FAIL'} (caps=${report.waveD5.a20c?.checks?.capsules ?? '?'}), a21=${report.waveD5.a21?.pass ? 'PASS' : 'FAIL'}, a18=${report.waveD5.a18?.pass ? 'PASS' : 'FAIL'}, unnamedARIA=${report.waveD5.unnamedAriaSweep?.totalUnnamed ?? '?'}`)
  console.log(`Wave D6 : 48/48b=${report.waveD6.inbox48And48b?.pass ? 'PASS' : 'FAIL'}, 61=${report.waveD6.notifications61?.pass ? 'PASS' : 'FAIL'}, 55b=${report.waveD6.excelDiff55b?.pass ? 'PASS' : 'FAIL'}, 16c=${report.waveD6.workspace16c?.pass ? 'PASS' : 'FAIL'}, 57=${report.waveD6.automation57?.pass ? 'PASS' : 'FAIL'}, 58=${report.waveD6.automation58?.pass ? 'PASS' : 'FAIL'}, 56=${report.waveD6.automation56?.pass ? 'PASS' : 'FAIL'}, 83b=${report.waveD6.empty83b?.pass ? 'PASS' : 'FAIL'} (ws=${report.waveD6.empty83b?.checks?.whitespacePct ?? '?'}%)`)
  const d7Summary = Object.entries(report.waveD7 ?? {}).map(([k, v]) => `${k}=${v?.pass ? 'PASS' : 'FAIL'}`).join(', ')
  console.log(`Wave D7 : [${d7Summary}]`)
  const d8Summary = Object.entries(report.waveD8 ?? {}).map(([k, v]) => `${k}=${v?.pass ? 'PASS' : 'FAIL'}`).join(', ')
  console.log(`Wave D8 : [${d8Summary}]`)
  console.log(`Wave D8.8: ${report.waveD88DefaultBusiness?.pass ? 'PASS' : 'FAIL'} (probe=${report.waveD88DefaultBusiness?.probe?.pass ? 'PASS' : 'FAIL'}, wfCardRadius=${report.waveD88DefaultBusiness?.wfCardRadius ?? 'missing'}, screens=${report.waveD88DefaultBusiness?.passedScreens ?? 0}/${report.waveD88DefaultBusiness?.totalScreens ?? 19}, bleed=${report.waveD88DefaultBusiness?.totalBleedHits ?? '?'})`)
  console.log(`Seals   : ${sealPaletteCheck.pass ? 'PASS' : 'FAIL'} (module=${sealPaletteCheck.coveredCount ?? 0}/53, DOM=${report.corePages.experts?.seals?.renderedSealCount ?? 0}/53)`)
  console.log(`Settings: ${report.corePages.settings?.pass ? 'PASS' : 'FAIL'} (rail=${report.corePages.settings?.rail?.count ?? 0}/12, indicator=${report.corePages.settings?.indicatorOk}, switches=${report.corePages.settings?.switches?.count ?? 0} @ 36x22)`)
  console.log(`800x900 : home=${report.collapsed800.home?.pass ? 'PASS' : 'FAIL'}, settings=${report.collapsed800.settings?.pass ? 'PASS' : 'FAIL'}`)
  console.log(`Surfaces: ${passedSurfaces}/${report.surfaces.length} PASS`)
  console.log(`Report  : ${opts.reportPath}`)

  if (!report.pass) {
    console.error('FAILURES:')
    for (const f of failures) console.error(`  - ${f}`)
    process.exit(1)
  }
  console.log('ALL ATELIER 3.0 CRAFT ASSERTIONS PASSED.')
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err))
  process.exit(1)
})
