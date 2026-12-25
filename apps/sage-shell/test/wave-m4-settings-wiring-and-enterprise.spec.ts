import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { formatAuditCsv, sanitizeDisplayDataRoot } from '../src/domain/security-display.js'
import {
  createBiometricGuard,
  createIdleAutoLockController,
  formatGlobalAccelerator,
  shouldDisableSystemHooks,
} from '../src/main/settings/desktop-security-guards.js'
import { resolveStrategyAwareRouteChain, type RoutingRule } from '../src/main/settings/model-routing.js'

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
]

async function openChrome(allowedPort: number) {
  const chromePath = CHROME_CANDIDATES.find((p) => existsSync(p))
  if (chromePath === undefined) throw new Error('Headless Chrome not found')
  const udd = mkdtempSync(join(tmpdir(), 'sage-m4-chrome-'))
  const child = spawn(chromePath, [
    '--headless=new',
    '--hide-scrollbars',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--remote-debugging-port=0',
    `--user-data-dir=${udd}`,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] })
  const port = await new Promise<number>((resPort, rejPort) => {
    let stderr = ''
    const t = setTimeout(() => rejPort(new Error(`Chrome timeout: ${stderr.slice(-400)}`)), process.env.CI ? 30_000 : 15_000)
    const onData = (c: Buffer) => {
      stderr += c.toString('utf8')
      const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//u.exec(stderr)
      if (m) { clearTimeout(t); child.stderr.off('data', onData); resPort(Number(m[1])) }
    }
    child.stderr.on('data', onData)
    child.once('exit', (code) => { clearTimeout(t); rejPort(new Error(`Chrome exit ${String(code)}`)) })
  })
  const targets = await (await fetch(`http://127.0.0.1:${String(port)}/json/list`)).json() as Array<{ type?: string; webSocketDebuggerUrl?: string }>
  const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
  if (!page?.webSocketDebuggerUrl) throw new Error('No Chrome page target')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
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
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') pageErrors.push(JSON.stringify(msg.params))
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
    void send(allow ? 'Fetch.continueRequest' : 'Fetch.failRequest', allow ? { requestId: msg.params.requestId } : { requestId: msg.params.requestId, errorReason: 'BlockedByClient' })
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
      await new Promise((r) => setTimeout(r, 60))
    }
    const text = await evalJson<string>('document.body?.innerText?.slice(0, 600) ?? ""').catch(() => '')
    throw new Error(`waitFor timeout: ${pred}${lastTransient ? `\nLAST: ${String(lastTransient)}` : ''}\nTEXT: ${text}`)
  }
  return {
    send,
    evalJson,
    waitFor,
    pageErrors,
    async close() {
      ws.close()
      child.kill('SIGKILL')
      await new Promise((r) => child.once('exit', r))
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

const SETTINGS_CASES = [
  { id: '69', scenario: 'm4-69-security', mode: 'light', expectText: '数据目录归属与启动保护' },
  { id: '70', scenario: 'm4-70-models', mode: 'light', expectText: '默认路由策略' },
  { id: '71', scenario: 'm4-71-memory', mode: 'light', expectText: '快速添加固定偏好' },
  { id: '72', scenario: 'm4-72-shortcuts', mode: 'light', expectText: '桌面全局快速唤起' },
  { id: '73', scenario: 'm4-73-diagnostics', mode: 'light', expectText: '本机运行环境健康自检' },
  { id: '74', scenario: 'm4-74-profile', mode: 'light', expectText: '经营范围与默认业务上下文' },
  { id: '75', scenario: 'm4-75-notifications', mode: 'light', expectText: '勿扰时段' },
  { id: '76', scenario: 'm4-76-tools', mode: 'light', expectText: 'Sage 系统内置基础工具' },
  { id: '77', scenario: 'm4-77-enterprise-policy', mode: 'light', expectText: '90 天本地审计与拒答记录' },
  { id: '78', scenario: 'm4-78-about', mode: 'light', expectText: '更新通道与安装策略' },
  { id: '79', scenario: 'm4-79-enterprise-members', mode: 'light', expectText: '云端统一治理' },
  { id: '80', scenario: 'm4-80-enterprise-quota', mode: 'light', expectText: '企业共享池额度摘要' },
  { id: '81', scenario: 'm4-81-enterprise-offboarding', mode: 'light', expectText: '成员离职与资产交接核对清单' },
  { id: '99', scenario: 'm4-99-dark-profile', mode: 'dark', expectText: '经营范围与默认业务上下文' },
] as const

const FORBIDDEN_LEAK_RE = /(?:root-owner\.json|safeStorage|explainRefusal|data-reason|\/Users\/)/u
const FAKE_MEMBER_RE = /(?:林安|陈默|DEFAULT_MEMBERS)/u

describe('Wave M4 (ADR-0695): settings wiring, main guards, memory bars, and honest enterprise governance', () => {
  it('verifies main-process security guards, accelerator formatting, path redaction, CSV export, and strategy-aware model routing', async () => {
    expect(sanitizeDisplayDataRoot('/Users/alice/Library/Application Support/Sage/data-root')).toBe('~/Library/Application Support/Sage/data-root')
    const csv = formatAuditCsv([{ at: '2026-12-20T09:00:00Z', kindLabel: '工具授权账本', title: '=calc', decisionLabel: '放行', detail: '/Users/bob/data' }])
    expect(csv).toContain("'=calc")
    expect(csv).toContain('~/data')
    expect(csv).not.toContain('/Users/bob')

    expect(formatGlobalAccelerator('Option + Space')).toBe('Alt+Space')
    expect(formatGlobalAccelerator('⌘ + Shift + K')).toBe('CommandOrControl+Shift+K')
    expect(shouldDisableSystemHooks({ SAGE_DISABLE_GLOBAL_SHORTCUTS: '1' })).toBe(true)

    const guard = createBiometricGuard({
      canPromptTouchID: () => true,
      promptTouchID: async () => undefined,
      env: { SAGE_DISABLE_GLOBAL_SHORTCUTS: '1' },
    })
    expect(guard.isSupported()).toBe(false)
    expect(await guard.verifyHighRiskAction('test')).toEqual({ supported: false, verified: false, fallback: 'explicit-confirm' })

    const reasons: string[] = []
    const listeners = new Map<string, () => void>()
    let idleSeconds = 100
    const lockCtrl = createIdleAutoLockController({
      getIdleSeconds: () => idleSeconds,
      isEnabled: () => true,
      thresholdSec: 900,
      onLock: (r) => reasons.push(r),
      powerMonitor: { on: (ev, fn) => { listeners.set(ev, fn) } },
    })
    expect(lockCtrl.evaluateOnFocus()).toBe(false)
    idleSeconds = 950
    expect(lockCtrl.evaluateOnFocus()).toBe(true)
    expect(lockCtrl.isLocked()).toBe(true)
    lockCtrl.unlock()
    listeners.get('lock-screen')?.()
    expect(reasons).toEqual(['idle-timeout', 'system-lock'])

    const rules: RoutingRule[] = [{
      preset: 'amazon-ops',
      primary: { provider: 'deepseek', model: 'deepseek-chat' },
      fallbacks: [
        { provider: 'deepseek', model: 'deepseek-reasoner' },
        { provider: 'openai', model: 'gpt-5.4-mini' },
      ],
    }]
    expect(resolveStrategyAwareRouteChain(rules, 'amazon-ops', { strategy: 'balanced' })[0]?.model).toBe('deepseek-chat')
    expect(resolveStrategyAwareRouteChain(rules, 'amazon-ops', { strategy: 'deep' })[0]?.model).toBe('deepseek-reasoner')
    expect(resolveStrategyAwareRouteChain(rules, 'amazon-ops', { strategy: 'fast' })[0]?.model).toBe('gpt-5.4-mini')
    expect(resolveStrategyAwareRouteChain(rules, 'amazon-ops', {
      strategy: 'balanced',
      stageKey: 'deepAnalysis',
      stageModelPrefs: { deepAnalysis: 'anthropic/claude-opus-4' },
    })[0]).toEqual({ provider: 'anthropic', model: 'claude-opus-4' })
  })

  it('verifies all 14 settings screens (69–81, 99), narrow 106, A06/A08 memory bars, ⌘2/⇧Tab, and enterprise de-faking in Headless Chrome', async () => {
    const { startWebHarnessServer } = await import('../../sage-shell/scripts/dev-web-harness.mjs')
    const srv = await startWebHarnessServer({ port: 0 })
    const chrome = await openChrome(srv.port)
    const baseUrl = srv.url.replace(/\/$/u, '')
    const proofs: Array<Record<string, unknown>> = []
    try {
      await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

      for (const item of SETTINGS_CASES) {
        await chrome.send('Page.navigate', {
          url: `${baseUrl}/?hud=hidden&mode=fixture&theme=fashion-editorial&colorMode=${item.mode}&scenario=${item.scenario}`,
        })
        await chrome.waitFor(`document.querySelector('.settings-nav') !== null && document.body.innerText.includes(${JSON.stringify(item.expectText)})`)
        const m = await chrome.evalJson<{
          sbW: number; navW: number; navX: number; navCount: number; navHasExt: boolean;
          mainW: number; topH: number; topY: number; overflowX: boolean; text: string;
        }>(`(() => {
          const sb = document.querySelector('.product-sidebar');
          const nav = document.querySelector('.settings-nav-slot') || document.querySelector('.settings-nav');
          const pane = document.querySelector('.settings-shell > .settings-pane > *') || document.querySelector('.settings-pane');
          const top = document.querySelector('.shell-topline');
          const navBtns = [...document.querySelectorAll('.settings-nav button[aria-label^="设置项 "]')];
          const sbR = sb ? sb.getBoundingClientRect() : { width: 0 };
          const navR = nav ? nav.getBoundingClientRect() : { width: 0, left: 0 };
          const paneR = pane ? pane.getBoundingClientRect() : { width: 0 };
          const topR = top ? top.getBoundingClientRect() : { height: 0, top: -1 };
          return {
            sbW: Math.round(sbR.width),
            navW: Math.round(navR.width),
            navX: Math.round(navR.left),
            navCount: navBtns.length,
            navHasExt: navBtns.some((b) => b.textContent?.includes('扩展')),
            mainW: Math.round(paneR.width),
            topH: Math.round(topR.height),
            topY: Math.round(topR.top),
            overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
            text: document.body.innerText,
          };
        })()`)
        expect(m.sbW, item.id).toBe(256)
        expect(m.navW, item.id).toBe(210)
        expect(Math.abs(m.navX - 256), item.id).toBeLessThanOrEqual(2)
        expect(m.navCount, item.id).toBe(12)
        expect(m.navHasExt, item.id).toBe(false)
        expect(m.mainW, item.id).toBeGreaterThanOrEqual(834)
        expect(m.mainW, item.id).toBeLessThanOrEqual(844)
        expect(m.topH, item.id).toBe(0)
        expect(m.overflowX, item.id).toBe(false)
        if (item.id === '69' || item.id === '99') {
          expect(m.text, item.id).not.toMatch(FORBIDDEN_LEAK_RE)
        }
        if (item.id === '79' || item.id === '80' || item.id === '81') {
          expect(m.text, item.id).not.toMatch(FAKE_MEMBER_RE)
        }
        proofs.push({ id: item.id, sbW: m.sbW, nav: `${m.navW}@${m.navX}(${m.navCount})`, main: m.mainW, top: `${m.topH}@${m.topY}` })
      }

      // Interactive checks on 69 (receipt + lock modal)
      await chrome.send('Page.navigate', { url: `${baseUrl}/?hud=hidden&mode=fixture&scenario=m4-69-security` })
      await chrome.waitFor('document.querySelector(\'button[aria-label="立即锁定工作台"]\') !== null')
      await chrome.evalJson('document.querySelector(\'[data-owner-receipt="true"] summary\').click(); document.querySelector(\'button[aria-label="立即锁定工作台"]\').click()')
      await chrome.waitFor('document.querySelector(\'[data-workspace-lock="true"]\') !== null')
      const lockText = await chrome.evalJson<string>('document.querySelector(\'[data-workspace-lock="true"]\').innerText')
      expect(lockText).toContain('锁定期间自动化规则仍在后台按计划执行')
      await chrome.evalJson('document.querySelector(\'button[aria-label="解锁工作台"]\').click()')
      await chrome.waitFor('document.querySelector(\'[data-workspace-lock="true"]\') === null')

      // Interactive check on 74 (add/remove target market tag)
      await chrome.send('Page.navigate', { url: `${baseUrl}/?hud=hidden&mode=fixture&scenario=m4-74-profile` })
      await chrome.waitFor('document.querySelector(\'input[aria-label="添加市场"]:not(:disabled)\') !== null')
      await chrome.evalJson(`(() => {
        const input = document.querySelector('input[aria-label="添加市场"]');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, '英国');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('button[aria-label="确认添加市场"]').click();
      })()`)
      await chrome.waitFor('document.querySelector(\'button[aria-label="移除市场 英国"]\') !== null')

      // Interactive check on 77 (filter & CSV export)
      await chrome.send('Page.navigate', { url: `${baseUrl}/?hud=hidden&mode=fixture&scenario=m4-77-enterprise-policy` })
      await chrome.waitFor('document.querySelector(\'button[aria-label="导出审计记录 CSV"]\') !== null')
      await chrome.evalJson('document.querySelector(\'button[aria-label="导出审计记录 CSV"]\').click()')
      await chrome.waitFor('document.body.innerText.includes("已导出审计记录 CSV")')

      // Interactive check on A06 memory reuse bar
      await chrome.send('Page.navigate', { url: `${baseUrl}/?hud=hidden&mode=fixture&scenario=m4-a06-memory-plan` })
      await chrome.waitFor('document.querySelector(\'[data-memory-plan-bar="active"]\') !== null')
      await chrome.evalJson('document.querySelector(\'button[aria-label="本次不用长期记忆"]\').click()')
      await chrome.waitFor('document.querySelector(\'[data-memory-plan-bar="disabled"]\') !== null')

      // Interactive check on A08 memory receipt bar + real retract
      await chrome.send('Page.navigate', { url: `${baseUrl}/?hud=hidden&mode=fixture&scenario=m4-a08-memory-receipt` })
      await chrome.waitFor('document.querySelector(\'[data-memory-receipt="active"]\') !== null')
      await chrome.evalJson('document.querySelector(\'button[aria-label="撤回这条新记忆"]\').click()')
      await chrome.waitFor('document.querySelector(\'[data-memory-receipt="retracted"]\') !== null')

      // Interactive check on 72 (⌘2 -> 收件, ⇧Tab -> 规划 toggle)
      await chrome.send('Page.navigate', { url: `${baseUrl}/?hud=hidden&mode=fixture&scenario=m4-72-shortcuts` })
      await chrome.waitFor('document.body.innerText.includes("桌面全局快速唤起")')
      await chrome.evalJson('window.dispatchEvent(new KeyboardEvent("keydown", { key: "2", metaKey: true, bubbles: true, cancelable: true }))')
      await chrome.waitFor('document.querySelector(\'[aria-current="page"]\')?.textContent?.includes("收件")')
      await chrome.send('Page.navigate', { url: `${baseUrl}/?hud=hidden&mode=fixture&scenario=m4-a06-memory-plan` })
      await chrome.waitFor('document.querySelector(\'textarea[aria-label="任务输入"]\') !== null')
      await chrome.evalJson('document.querySelector(\'textarea[aria-label="任务输入"]\').dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }))')
      await chrome.waitFor('document.querySelector(\'button[aria-label="切换规划模式"]\')?.getAttribute("aria-pressed") === "true"')

      // Narrow 800x900 (106) check
      await chrome.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 900, deviceScaleFactor: 1, mobile: false })
      await chrome.send('Page.navigate', { url: `${baseUrl}/?hud=hidden&mode=fixture&scenario=m4-77-enterprise-policy` })
      await chrome.waitFor('document.querySelector(\'.settings-pane\') !== null')
      const m106 = await chrome.evalJson<{ sbW: number; h1Y: number; overflowX: boolean; text: string }>(`(() => {
        const sb = document.querySelector('.product-sidebar');
        const h1 = document.querySelector('.settings-pane h1');
        return {
          sbW: Math.round(sb ? sb.getBoundingClientRect().width : 0),
          h1Y: Math.round(h1 ? h1.getBoundingClientRect().top : 999),
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          text: document.body.innerText,
        };
      })()`)
      expect(m106.sbW).toBe(52)
      expect(m106.overflowX).toBe(false)
      expect(m106.text).not.toMatch(FORBIDDEN_LEAK_RE)

      expect(chrome.pageErrors).toEqual([])
      console.log('M4_SETTINGS_14_PROOF', JSON.stringify(proofs), 'NARROW_106', JSON.stringify({ sbW: m106.sbW, h1Y: m106.h1Y, overflowX: m106.overflowX }))
    } finally {
      await chrome.close()
      srv.server.closeAllConnections?.()
      await new Promise<void>((resolveClose) => srv.server.close(() => resolveClose()))
    }
  }, 60_000)
})
