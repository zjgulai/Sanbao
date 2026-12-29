import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { resolveSageBrowserExecutable, waitForBrowserPageTargetWsUrl } from '../../../scripts/lib/browser-executable.mjs'

const SHELL_ROOT = fileURLToPath(new URL('..', import.meta.url))

async function openChrome(allowedPort: number) {
  const chromePath = resolveSageBrowserExecutable()
  if (chromePath === null) throw new Error('Headless browser binary not found (set SAGE_BROWSER_BIN or install Ego Lite / Playwright Chromium)')
  const udd = mkdtempSync(join(tmpdir(), 'sage-m2-chrome-'))
  const child = spawn(chromePath, [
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
  const port = await new Promise<number>((resolve, reject) => {
    let stderr = ''
    const t = setTimeout(() => reject(new Error(`Chrome timeout: ${stderr.slice(-400)}`)), process.env.CI ? 30_000 : 15_000)
    const onData = (c: Buffer) => {
      stderr += c.toString('utf8')
      const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(stderr)
      if (m) { clearTimeout(t); child.stderr.off('data', onData); resolve(Number(m[1])) }
    }
    child.stderr.on('data', onData)
    child.once('exit', (code) => { clearTimeout(t); reject(new Error(`Chrome exit ${String(code)}`)) })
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
    ws.addEventListener('error', (e) => rej(new Error(String(e))), { once: true })
  })
  let id = 1
  const pending = new Map<number, { res: (v: Record<string, unknown>) => void; rej: (e: Error) => void }>()
  const pageErrors: string[] = []
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data)) as { id?: number; result?: Record<string, unknown>; error?: { message: string }; method?: string; params?: Record<string, unknown> }
    if (msg.method === 'Runtime.exceptionThrown') pageErrors.push(JSON.stringify(msg.params))
    if (msg.id && pending.has(msg.id)) {
      const slot = pending.get(msg.id)!
      pending.delete(msg.id)
      if (msg.error) slot.rej(new Error(msg.error.message))
      else slot.res(msg.result ?? {})
    }
  })
  const send = (method: string, params: Record<string, unknown> = {}) => new Promise<Record<string, unknown>>((res, rej) => {
    const seq = id++
    pending.set(seq, { res, rej })
    ws.send(JSON.stringify({ id: seq, method, params }))
  })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data)) as { method?: string; params?: { requestId?: string; request?: { url?: string } } }
    if (msg.method !== 'Fetch.requestPaused' || !msg.params?.requestId) return
    const reqUrl = msg.params.request?.url ?? ''
    let allow = reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl === 'about:blank'
    if (!allow) {
      try {
        const parsed = new URL(reqUrl)
        allow = parsed.hostname === '127.0.0.1' && Number(parsed.port) === allowedPort
      } catch { allow = false }
    }
    void send(allow ? 'Fetch.continueRequest' : 'Fetch.failRequest', allow ? { requestId: msg.params.requestId } : { requestId: msg.params.requestId, errorReason: 'BlockedByClient' }).catch(() => {})
  })
  const evalJson = async <T,>(expr: string): Promise<T> => {
    const out = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
    if (out.exceptionDetails) throw new Error(JSON.stringify(out.exceptionDetails))
    return (out.result as { value: T }).value
  }
  const waitFor = async (pred: string, timeoutMs = process.env.CI ? 20_000 : 10_000) => {
    const start = Date.now()
    let lastTransient: unknown = null
    while (Date.now() - start < timeoutMs) {
      try {
        if (await evalJson<boolean>(`Boolean(${pred})`)) return
        lastTransient = null
      } catch (err) {
        if (!/Cannot read properties of (null|undefined)|Execution context was destroyed|Cannot find context|Inspected target navigated|frame was detached/iu.test(String(err))) throw err
        lastTransient = err
      }
      await new Promise((r) => setTimeout(r, 80))
    }
    throw new Error(`waitFor timeout: ${pred}${lastTransient ? `\nLAST: ${String(lastTransient)}` : ''}`)
  }
  const nav = async (url: string, width: number, height: number) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url })
    await waitFor('document.readyState === "complete" && document.querySelector(".sage-desktop.product-window") !== null')
    await new Promise((r) => setTimeout(r, 350))
  }
  const close = async () => {
    ws.close()
    child.kill('SIGTERM')
    await new Promise((r) => setTimeout(r, 200))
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
  }
  return { nav, evalJson, waitFor, close, pageErrors }
}

describe('Wave M2: shell pixel handshake, 68/68b horizontal cards, honest i18n gate & 25/25b/A13/65 (ADR-0693)', () => {
  it('passes exact geometry assertions across 03/03c, 68/68b, A07+A13, 25/25b, A02, and 106 (800x900)', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'sage-m2-wh-'))
    const { startWebHarnessServer } = await import('../scripts/dev-web-harness.mjs') as {
      startWebHarnessServer: (opts: { outDir: string; port: number; baselinePngDir?: string | null }) => Promise<{
        server: { close: (cb: () => void) => void; closeAllConnections?: () => void }
        port: number
        url: string
      }>
    }
    const srv = await startWebHarnessServer({ outDir, port: 0, baselinePngDir: null })
    const chrome = await openChrome(srv.port)
    try {
      // 1) 03 Home (fashion-editorial, 12px Atelier 3.0 ADR-0721)
      await chrome.nav(`${srv.url}?hud=hidden&page=%E6%96%B0%E4%BB%BB%E5%8A%A1&scenario=03c-home-sage&theme=fashion-editorial`, 1440, 900)
      await chrome.waitFor('document.querySelector(".home-composer") !== null')
      const m03 = await chrome.evalJson<{
        hasTopline: boolean; sbW: number; navRowH: number; acctH: number; acctBottom: number
        composerW: number; radius: string
      }>(`(() => {
        const b = (s) => document.querySelector(s).getBoundingClientRect();
        return {
          hasTopline: document.querySelector('.shell-topline') !== null,
          sbW: Math.round(b('.product-sidebar').width),
          navRowH: Math.round(b('.sidebar-nav-section .sidebar-row').height),
          acctH: Math.round(b('.account-row').height),
          acctBottom: Math.round(b('.account-row').bottom),
          composerW: Math.round(b('.home-composer').width),
          radius: getComputedStyle(document.documentElement).getPropertyValue('--sage-radius').trim(),
        };
      })()`)
      expect(m03.hasTopline).toBe(false)
      expect(m03.sbW).toBe(256)
      expect(m03.navRowH).toBeGreaterThanOrEqual(33)
      expect(m03.navRowH).toBeLessThanOrEqual(35)
      expect(m03.acctH).toBeGreaterThanOrEqual(43)
      expect(m03.acctH).toBeLessThanOrEqual(45)
      expect(m03.acctBottom).toBeGreaterThanOrEqual(898)
      expect(m03.acctBottom).toBeLessThanOrEqual(901)
      expect(m03.composerW).toBeGreaterThanOrEqual(718)
      expect(m03.composerW).toBeLessThanOrEqual(722)
      expect(m03.radius).toBe('12px')

      // 2) 03c Home (sage, 14px)
      await chrome.nav(`${srv.url}?hud=hidden&page=%E6%96%B0%E4%BB%BB%E5%8A%A1&scenario=03c-home-sage&theme=sage`, 1440, 900)
      const r03c = await chrome.evalJson<string>('getComputedStyle(document.documentElement).getPropertyValue("--sage-radius").trim()')
      expect(r03c).toBe('14px')

      // 3) 68 / 68b Settings & Appearance (256 + 210 + 840, 12 items, horizontal 5 theme cards, honest i18n)
      await chrome.nav(`${srv.url}?hud=hidden&page=%E8%B4%A6%E5%8F%B7%E4%B8%8E%E8%AE%BE%E7%BD%AE&scenario=68b-appearance-switched&theme=fashion-editorial`, 1440, 900)
      await chrome.waitFor('document.querySelectorAll(".style-card").length === 5')
      const m68 = await chrome.evalJson<{
        sbW: number; navW: number; navX: number; navCount: number; navLabels: string[]
        paneInnerW: number; cardCount: number; miniDesktopCount: number; cardW: number; cardH: number
        avatarCount: number; avatarsLoaded: boolean; disabledEn: boolean; disabledDe: boolean
      }>(`(() => {
        const b = (s) => document.querySelector(s).getBoundingClientRect();
        const btns = [...document.querySelectorAll('.settings-nav ul button')];
        const cards = [...document.querySelectorAll('.style-card')];
        const minis = [...document.querySelectorAll('[data-theme-mini-desktop]')];
        const card = b('.style-card');
        const imgs = [...document.querySelectorAll('.appearance-preview-experts img')];
        const lang = document.querySelector('#device-preferences-language');
        return {
          sbW: Math.round(b('.product-sidebar').width),
          navW: Math.round(b('.settings-nav-slot').width),
          navX: Math.round(b('.settings-nav-slot').x),
          navCount: btns.length,
          navLabels: btns.map((el) => (el.textContent || '').trim()),
          paneInnerW: Math.round(b('.settings-appearance').width),
          cardCount: cards.length,
          miniDesktopCount: minis.length,
          cardW: Math.round(card.width),
          cardH: Math.round(card.height),
          avatarCount: imgs.length,
          avatarsLoaded: imgs.every((img) => img.complete && img.naturalWidth > 0),
          disabledEn: Boolean(lang?.querySelector('option[value="en"]')?.disabled),
          disabledDe: Boolean(lang?.querySelector('option[value="de"]')?.disabled),
        };
      })()`)
      expect(m68.sbW).toBe(256)
      expect(Math.abs(m68.navW - 210)).toBeLessThanOrEqual(2)
      expect(Math.abs(m68.navX - 256)).toBeLessThanOrEqual(2)
      expect(m68.navCount).toBe(12)
      expect(m68.navLabels).not.toContain('扩展管理')
      expect(m68.navLabels).not.toContain('扩展')
      expect(m68.paneInnerW).toBeGreaterThanOrEqual(836)
      expect(m68.paneInnerW).toBeLessThanOrEqual(842)
      // ADR-0727 D4: 5-column miniature desktop theme preview cards replace stacked horizontal rows.
      expect(m68.cardCount).toBe(5)
      expect(m68.miniDesktopCount).toBe(5)
      expect(m68.cardW).toBeGreaterThanOrEqual(140)
      expect(m68.cardW).toBeLessThanOrEqual(185)
      expect(m68.cardH).toBeGreaterThanOrEqual(110)
      expect(m68.cardH).toBeLessThanOrEqual(260)
      expect(m68.avatarCount).toBe(3)
      expect(m68.avatarsLoaded).toBe(true)
      expect(m68.disabledEn).toBe(true)
      expect(m68.disabledDe).toBe(true)

      // 68b toast on clicking a different theme card (sage is [0] while fashion-editorial is [1])
      await chrome.evalJson('document.querySelector(".style-card[aria-checked=\\"false\\"]").click()')
      await chrome.waitFor('document.querySelector(".settings-switch-toast") !== null')

      // 4) A07 + A13 (256 + 884 + 300, 42px session header, 75% amber warning)
      await chrome.nav(`${srv.url}?hud=hidden&page=%E6%96%B0%E4%BB%BB%E5%8A%A1&scenario=a13-context-warning-75&theme=fashion-editorial`, 1440, 900)
      await chrome.waitFor('document.querySelector(".session-header") !== null')
      const mA07 = await chrome.evalJson<{
        hdrH: number; hdrY: number; sbW: number; mainW: number; railW: number; hasWarn: boolean; warnHasToken: boolean
      }>(`(() => {
        const b = (s) => document.querySelector(s)?.getBoundingClientRect() || { width: 0, height: 0, y: -1 };
        const w = document.querySelector('.session-context-warning');
        return {
          hdrH: Math.round(b('.session-header').height),
          hdrY: Math.round(b('.session-header').y),
          sbW: Math.round(b('.product-sidebar').width),
          mainW: Math.round(b('.session-main').width),
          railW: Math.round(b('.artifact-rail').width),
          hasWarn: w !== null,
          warnHasToken: /token/i.test(w?.textContent || ''),
        };
      })()`)
      expect(mA07.hdrH).toBeGreaterThanOrEqual(40)
      expect(mA07.hdrH).toBeLessThanOrEqual(44)
      expect(mA07.hdrY).toBe(0)
      expect(mA07.sbW).toBe(256)
      expect(Math.abs(mA07.mainW - 884)).toBeLessThanOrEqual(2)
      expect(Math.abs(mA07.railW - 300)).toBeLessThanOrEqual(2)
      expect(mA07.hasWarn).toBe(true)
      expect(mA07.warnHasToken).toBe(false)

      // 5) 25 updater pill + 25b usage popover (zero token text)
      await chrome.nav(`${srv.url}?hud=hidden&page=%E6%96%B0%E4%BB%BB%E5%8A%A1&scenario=25-updater-ready-account&theme=fashion-editorial`, 1440, 900)
      await chrome.waitFor('document.querySelector("[data-updater-pill=downloaded]") !== null')
      await chrome.evalJson('document.querySelector("[data-updater-pill=downloaded]").click()')
      await chrome.waitFor('document.querySelector(".updater-popover") !== null')
      await chrome.evalJson('document.querySelector("button[aria-label=账号与设置]").click()')
      await chrome.waitFor('document.querySelector("button[aria-label=实时用量与上下文]") !== null')
      await chrome.evalJson('document.querySelector("button[aria-label=实时用量与上下文]").click()')
      await chrome.waitFor('document.querySelector("#usage-popover-dialog") !== null')
      const portal25Check = await chrome.evalJson<{ hasToken: boolean; portalZ: number }>(`(() => {
        const dlg = document.querySelector("#usage-popover-dialog");
        const layer = dlg?.closest(".sg-portal-billing-layer");
        return {
          hasToken: /\\btoken(s)?\\b/i.test(dlg?.textContent || ""),
          portalZ: layer ? Number(getComputedStyle(layer).zIndex) : -1,
        };
      })()`)
      expect(portal25Check.hasToken).toBe(false)
      expect(portal25Check.portalZ).toBe(60)

      // 6) A02 right drawer 400x900 @ x=1040, rad=0, shadow=none
      await chrome.nav(`${srv.url}?hud=hidden&page=%E6%89%A9%E5%B1%95&scenario=a20c-store-access-plan&theme=fashion-editorial`, 1440, 900)
      await chrome.waitFor('document.querySelector(".plugin-drawer") !== null')
      const mDrawer = await chrome.evalJson<{ x: number; w: number; h: number; rad: string; shadow: string }>(`(() => {
        const el = document.querySelector('.plugin-drawer');
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { x: Math.round(r.x), w: Math.round(r.width), h: Math.round(r.height), rad: cs.borderRadius, shadow: cs.boxShadow };
      })()`)
      expect(Math.abs(mDrawer.w - 400)).toBeLessThanOrEqual(1)
      expect(Math.abs(mDrawer.x - 1040)).toBeLessThanOrEqual(1)
      expect(mDrawer.h).toBe(900)
      expect(mDrawer.rad).toBe('0px')
      expect(mDrawer.shadow).toBe('none')

      // 7) 106 ultra-narrow settings (800x900) — compact trigger + 2-column theme preview grid
      await chrome.nav(`${srv.url}?hud=hidden&page=%E8%B4%A6%E5%8F%B7%E4%B8%8E%E8%AE%BE%E7%BD%AE&scenario=streaming-chat&theme=fashion-editorial`, 800, 900)
      await chrome.waitFor('document.querySelector(".settings-appearance") !== null')
      const m106 = await chrome.evalJson<{ sbW: number; hY: number; triggerW: number; triggerH: number; cardW: number; overflow: boolean }>(`(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect();
        const trig = document.querySelector('.settings-nav-trigger');
        const tr = trig ? trig.getBoundingClientRect() : { width: 0, height: 0 };
        return {
          sbW: Math.round(r('.product-sidebar').width),
          hY: Math.round(r('#device-preferences-title').y),
          triggerW: Math.round(tr.width),
          triggerH: Math.round(tr.height),
          cardW: Math.round(r('.style-card').width),
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      })()`)
      expect(m106.sbW).toBe(52)
      expect(m106.hY).toBeLessThanOrEqual(112)
      expect(m106.triggerH).toBeGreaterThanOrEqual(36)
      expect(m106.triggerW).toBeGreaterThan(0)
      expect(m106.triggerW).toBeLessThan(360)
      expect(m106.cardW).toBeGreaterThanOrEqual(260)
      expect(m106.cardW).toBeLessThanOrEqual(380)
      expect(m106.overflow).toBe(false)

      // 8) 65 Topup modal opens from A13 inside settings shell
      await chrome.nav(`${srv.url}?hud=hidden&page=%E7%94%A8%E9%87%8F%E4%B8%8E%E8%B4%A6%E5%8D%95&scenario=65-topup-credits-modal&theme=fashion-editorial`, 1440, 900)
      await chrome.waitFor('document.querySelector(".usage-page") !== null && document.querySelector(".settings-nav-slot") !== null')
      await chrome.evalJson('document.querySelector("button[aria-label=前往官网加购额度]").click()')
      await chrome.waitFor('document.querySelector(".topup-confirm-modal") !== null')

      expect(chrome.pageErrors).toEqual([])
      console.log('M2_GEOMETRY_PROOF', JSON.stringify({ m03, r03c, m68: { ...m68, navLabels: undefined }, mA07, mDrawer, m106 }))
    } finally {
      await chrome.close()
      srv.server.closeAllConnections?.()
      await new Promise<void>((r) => srv.server.close(() => r()))
      rmSync(outDir, { recursive: true, force: true })
    }
  }, 60_000)
})
