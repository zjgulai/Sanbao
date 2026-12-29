import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { resolveSageBrowserExecutable, waitForBrowserPageTargetWsUrl } from '../../../scripts/lib/browser-executable.mjs'
import {
  normalizeQuoteBlockReason,
  resolveBillingAccountState,
} from '../src/domain/billing-account-state.js'

const SHELL_ROOT = fileURLToPath(new URL('..', import.meta.url))
const REPO_ROOT = resolve(SHELL_ROOT, '..', '..')

const FROZEN_SHAS: Readonly<Record<string, string>> = {
  'docs/specs/2026-11-26-billing-accounts-asset-admission.json': 'aeb7428a1dbc9390919f0edb6479c59e013612e93948d266d7d6a6e0e96dcb01',
  'docs/specs/2026-11-26-billing-accounts-desktop-surface-map.json': '8ae9ab7087cf052d93be5233a1b849ade2b89a913f26e909ac8e543e370f744c',
}

async function openChrome(allowedPort: number) {
  const chromePath = resolveSageBrowserExecutable()
  if (chromePath === null) throw new Error('Headless browser binary not found (set SAGE_BROWSER_BIN or install Ego Lite / Playwright Chromium)')
  const udd = mkdtempSync(join(tmpdir(), 'sage-m3-chrome-'))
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
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
      pageErrors.push(JSON.stringify(msg.params))
    }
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
      await new Promise((r) => setTimeout(r, 60))
    }
    const bodyHead = await evalJson<string>('document.body ? document.body.innerText.slice(0, 300) : "no-body"').catch(() => 'eval-err')
    throw new Error(`waitFor timeout: ${pred}${lastTransient ? ` | last=${String(lastTransient)}` : ''} | errors=${pageErrors.join(' || ').slice(0, 600)} | body=${bodyHead}`)
  }
  const nav = async (url: string, width: number, height: number) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url })
    await waitFor('document.readyState === "complete" && document.querySelector(".sage-desktop.product-window") !== null')
    await new Promise((r) => setTimeout(r, 260))
  }
  const close = async () => {
    ws.close()
    child.kill('SIGTERM')
    await new Promise((r) => setTimeout(r, 150))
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

const DS1_MATRIX = [
  { id: 'DS1-A2', scenario: 'ds1-a2-account-switcher', page: '用量与账单', group: 'settings' },
  { id: 'DS1-A3', scenario: 'ds1-a3-first-account-modal', page: '新任务', group: 'modal-560' },
  { id: 'DS1-A4', scenario: 'ds1-a4-switch-confirm-modal', page: '用量与账单', group: 'modal-480' },
  { id: 'DS1-A5a', scenario: 'ds1-a5a-fallback-personal', page: '工作流', group: 'workspace' },
  { id: 'DS1-A5b', scenario: 'ds1-a5b-account-unavailable', page: '用量与账单', group: 'settings' },
  { id: 'DS1-A5c', scenario: 'ds1-a5c-no-billing-account', page: '用量与账单', group: 'settings' },
  { id: 'DS1-A6a', scenario: 'ds1-a6a-member-cap-reached', page: '新任务', group: 'quote' },
  { id: 'DS1-A6b', scenario: 'ds1-a6b-member-org-low', page: '新任务', group: 'quote' },
  { id: 'DS1-A6c', scenario: 'ds1-a6c-admin-org-low', page: '新任务', group: 'quote' },
  { id: 'DS1-B1a', scenario: 'ds1-b1a-store-unreachable', page: '扩展', group: 'workspace' },
  { id: 'DS1-B1b', scenario: 'ds1-b1b-store-offline-readonly', page: '扩展', group: 'workspace' },
  { id: 'DS1-B2a', scenario: 'ds1-b2a-workflows-refresh-failed', page: '工作流', group: 'workspace' },
  { id: 'DS1-B2b', scenario: 'ds1-b2b-workflows-read-failed', page: '工作流', group: 'workspace' },
  { id: 'DS1-B3a', scenario: 'ds1-b3a-auth-link-error', page: '用量与账单', group: 'settings' },
  { id: 'DS1-B3b', scenario: 'ds1-b3b-store-access-denied', page: '工作流', group: 'workspace' },
  { id: 'DS1-B4', scenario: 'ds1-b4-store-slow-timeout', page: '工作流', group: 'workspace' },
  { id: 'DS1-B5', scenario: 'ds1-b5-billing-sync-offline', page: '用量与账单', group: 'settings' },
] as const

const FORBIDDEN_VISIBLE = /\b(techDetail|spend\.state|occurrenceRefs|newPackageRevisionId|safeStorage|FTS5|RRF|BM25)\b|root-owner\.json/u

describe('Wave M3 (ADR-0694): 17 DS1-* multi-billing accounts & cloud Store resilience', () => {
  it('verifies frozen 2026-11-26 manifests are byte-identical and pure state machines work accurately', () => {
    for (const [rel, expectedSha] of Object.entries(FROZEN_SHAS)) {
      const sha = createHash('sha256').update(readFileSync(join(REPO_ROOT, rel))).digest('hex')
      expect(sha, rel).toBe(expectedSha)
    }

    expect(normalizeQuoteBlockReason('MEMBER_SHARED_CAP_REACHED')).toBe('member_shared_cap_reached')
    expect(normalizeQuoteBlockReason('MEMBER_ENTERPRISE_BALANCE_INSUFFICIENT')).toBe('member_enterprise_balance_insufficient')
    expect(normalizeQuoteBlockReason('ADMIN_ENTERPRISE_BALANCE_INSUFFICIENT')).toBe('admin_enterprise_balance_insufficient')
    expect(normalizeQuoteBlockReason('ENTERPRISE_NO_SHARED_SEAT')).toBe('enterprise_no_shared_seat')
    expect(normalizeQuoteBlockReason('INSUFFICIENT_CREDITS')).toBe('personal_balance_insufficient')

    const personal = { accountId: 'p1', kind: 'personal' as const, displayName: '李琳 · 个人', planLabel: 'Pro+ 个人主力版', role: 'owner' as const, availableCredits: 4820, status: 'active' as const }
    const entActive = { accountId: 'e1', kind: 'enterprise' as const, displayName: '众妙之门 · 企业', planLabel: 'Teams 企业版', role: 'member' as const, availableCredits: 6820, status: 'active' as const }
    const entExpired = { accountId: 'e2', kind: 'enterprise' as const, displayName: '华东分部 · 企业', planLabel: 'Teams 企业版', role: 'member' as const, availableCredits: 0, status: 'expired' as const }

    expect(resolveBillingAccountState({ accounts: [personal, entActive], initialAccountConfirmed: false }).accountState).toBe('needs_initial_selection')
    expect(resolveBillingAccountState({ accounts: [personal, entExpired], activeBillingAccountId: 'e2', initialAccountConfirmed: true }).accountState).toBe('fallback_personal')
    expect(resolveBillingAccountState({ accounts: [{ ...entActive, status: 'frozen' }], activeBillingAccountId: 'e1', initialAccountConfirmed: true }).accountState).toBe('none_available')
    expect(resolveBillingAccountState({ accounts: [personal, { ...entActive, status: 'frozen' }], activeBillingAccountId: 'e1', initialAccountConfirmed: true }).accountState).toBe('unavailable')
  })

  it('opens all 17 DS1-* scenarios in Headless Chrome (1440x900) and asserts exact geometry, solid disabled states, and abortable loading', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'sage-m3-wh-'))
    const { startWebHarnessServer } = await import('../scripts/dev-web-harness.mjs') as {
      startWebHarnessServer: (opts: { outDir: string; port: number; baselinePngDir?: string | null }) => Promise<{
        server: { close: (cb: () => void) => void; closeAllConnections?: () => void }
        port: number
        url: string
      }>
    }
    const srv = await startWebHarnessServer({ outDir, port: 0, baselinePngDir: null })
    const chrome = await openChrome(srv.port)
    const report: Array<Record<string, unknown>> = []
    try {
      for (const entry of DS1_MATRIX) {
        const baseUrl = srv.url.replace(/\/$/u, '')
        const url = `${baseUrl}/?hud=hidden&mode=fixture&page=${encodeURIComponent(entry.page)}&scenario=${entry.scenario}&theme=fashion-editorial`
        await chrome.nav(url, 1440, 900)
        const probe = await chrome.evalJson<{
          sbW: number; navW: number | null; navX: number | null; navCount: number | null; paneInnerW: number | null;
          mainW: number | null; railW: number | null; topH: number | null; topY: number | null;
          winOverflow: boolean; bodyText: string; lead: string | null;
          modalW: number | null; modalRad: string | null;
          disabledIssues: string[]; comingLabels: string[];
          hasPopover: boolean; hasFallback: boolean; hasRefreshBanner: boolean;
          hasSlow: boolean; hasOfflineBanner: boolean; hasUnreachable: boolean;
        }>(`(() => {
          const sb = document.querySelector('.product-sidebar');
          const navSlot = document.querySelector('.settings-nav-slot');
          const navBtns = document.querySelectorAll('.settings-nav li button');
          const paneChild = document.querySelector('.settings-shell > .settings-pane > *');
          const top = document.querySelector('.shell-topline') || document.querySelector('.session-header');
          const main = document.querySelector('.session-main');
          const rail = document.querySelector('.artifact-rail');
          const win = document.querySelector('.sage-desktop.product-window');
          const modal = document.querySelector('.ds1-modal-card');
          const disabledIssues = [...document.querySelectorAll('.ds1-solid-disabled, .ds1-account-option.is-disabled')].flatMap((el) => {
            const cs = getComputedStyle(el);
            const issues = [];
            if (cs.opacity !== '1') issues.push('opacity=' + cs.opacity);
            if (!el.getAttribute('title')) issues.push('missing-title');
            return issues;
          });
          const comingLabels = [...document.querySelectorAll('.wf-card .wf-signup-cta, .wf-card .wf-disabled-cta')].map((b) => b.textContent?.trim() || '');
          const quoteEl = document.querySelector('[data-ds1-quote-lead]');
          return {
            sbW: sb ? Math.round(sb.getBoundingClientRect().width) : -1,
            navW: navSlot ? Math.round(navSlot.getBoundingClientRect().width) : null,
            navX: navSlot ? Math.round(navSlot.getBoundingClientRect().left) : null,
            navCount: navSlot ? navBtns.length : null,
            paneInnerW: paneChild ? Math.round(paneChild.getBoundingClientRect().width) : null,
            mainW: main ? Math.round(main.getBoundingClientRect().width) : null,
            railW: rail ? Math.round(rail.getBoundingClientRect().width) : null,
            topH: top ? Math.round(top.getBoundingClientRect().height) : null,
            topY: top ? Math.round(top.getBoundingClientRect().top) : null,
            winOverflow: win ? (win.scrollWidth > win.clientWidth + 1 || win.scrollHeight > win.clientHeight + 1) : true,
            bodyText: document.body.innerText || '',
            lead: quoteEl ? quoteEl.getAttribute('data-ds1-quote-lead') : null,
            modalW: modal ? Math.round(modal.getBoundingClientRect().width) : null,
            modalRad: modal ? getComputedStyle(modal).borderRadius : null,
            disabledIssues,
            comingLabels,
            hasPopover: Boolean(document.querySelector('[data-ds1-account-popover="true"]')),
            hasFallback: Boolean(document.querySelector('[data-ds1-screen="ds1-a5a"]')),
            hasRefreshBanner: Boolean(document.querySelector('[data-ds1-screen="ds1-b2a"]')),
            hasSlow: Boolean(document.querySelector('[data-ds1-screen="ds1-b4"]')),
            hasOfflineBanner: Boolean(document.querySelector('[data-ds1-screen="ds1-b1b"]')),
            hasUnreachable: Boolean(document.querySelector('[data-ds1-screen="ds1-b1a"]')),
          };
        })()`)

        expect(probe.winOverflow, `${entry.id} overflow`).toBe(false)
        expect(probe.sbW, `${entry.id} sbW`).toBe(256)
        expect(probe.disabledIssues, `${entry.id} solid disabled`).toEqual([])
        expect(FORBIDDEN_VISIBLE.test(probe.bodyText), `${entry.id} forbidden copy`).toBe(false)

        if (entry.group === 'settings') {
          expect(probe.navW, `${entry.id} navW`).toBe(210)
          expect(probe.navX, `${entry.id} navX`).toBe(256)
          expect(probe.navCount, `${entry.id} navCount`).toBe(12)
          expect(probe.paneInnerW, `${entry.id} paneInnerW`).toBeGreaterThanOrEqual(836)
          expect(probe.paneInnerW, `${entry.id} paneInnerW`).toBeLessThanOrEqual(844)
        } else if (entry.group === 'quote') {
          expect(probe.topH, `${entry.id} hdrH`).toBe(42)
          expect(probe.topY, `${entry.id} hdrY`).toBe(0)
          expect(probe.mainW, `${entry.id} mainW`).toBeGreaterThanOrEqual(882)
          expect(probe.mainW, `${entry.id} mainW`).toBeLessThanOrEqual(886)
          expect(probe.railW, `${entry.id} railW`).toBeGreaterThanOrEqual(298)
          expect(probe.railW, `${entry.id} railW`).toBeLessThanOrEqual(302)
          expect(probe.lead, `${entry.id} lead`).toBe('律衡')
        } else if (entry.group === 'workspace') {
          expect(probe.topH, `${entry.id} topH`).toBeNull()
        } else if (entry.group === 'modal-560') {
          // ADR-0727 D3 unifies .ds1-modal-card.is-first-select with Atelier 3.0 480px centered S4 modals.
          expect(probe.modalW, `${entry.id} modalW`).toBe(480)
          expect(probe.modalRad, `${entry.id} modalRad`).toBe('16px')
        } else if (entry.group === 'modal-480') {
          expect(probe.modalW, `${entry.id} modalW`).toBe(480)
          expect(probe.modalRad, `${entry.id} modalRad`).toBe('16px')
        }

        if (entry.id === 'DS1-A2') expect(probe.hasPopover).toBe(true)
        if (entry.id === 'DS1-A5a') {
          expect(probe.hasFallback).toBe(true)
          expect(probe.comingLabels.length).toBeGreaterThan(0)
          expect(probe.comingLabels.every((l) => l === '登记需求')).toBe(true)
        }
        if (entry.id === 'DS1-B1a') expect(probe.hasUnreachable).toBe(true)
        if (entry.id === 'DS1-B1b') expect(probe.hasOfflineBanner).toBe(true)
        if (entry.id === 'DS1-B2a') {
          expect(probe.hasRefreshBanner).toBe(true)
          expect(probe.comingLabels.length).toBeGreaterThan(0)
          expect(probe.comingLabels.every((l) => l === '登记需求')).toBe(true)
        }
        if (entry.id === 'DS1-B4') {
          expect(probe.hasSlow).toBe(true)
          await chrome.evalJson(`document.querySelector('[data-ds1-screen="ds1-b4"] .primary-button')?.click()`)
          await chrome.waitFor(`document.querySelector('[data-ds1-screen="ds1-b4-cancelled"]') !== null`)
        }
        if (entry.id === 'DS1-B5') {
          expect(probe.bodyText).toContain('连接中断 · 本地只读')
        }

        report.push({
          id: entry.id,
          sbW: probe.sbW,
          nav: probe.navW !== null ? `${probe.navW}@${probe.navX}(${probe.navCount})` : null,
          main: probe.mainW ?? probe.paneInnerW,
          rail: probe.railW,
          top: probe.topH !== null ? `${probe.topH}@${probe.topY}` : null,
          modal: probe.modalW !== null ? `${probe.modalW}/${probe.modalRad}` : null,
          disabledOk: probe.disabledIssues.length === 0,
        })
      }
      expect(chrome.pageErrors, `pageErrors: ${chrome.pageErrors.join(';')}`).toEqual([])
      console.log('M3_DS1_17_PROOF', JSON.stringify(report))
    } finally {
      await chrome.close()
      srv.server.closeAllConnections?.()
      await new Promise<void>((resolveClose) => srv.server.close(() => resolveClose()))
      rmSync(outDir, { recursive: true, force: true })
    }
  }, 60_000)
})
