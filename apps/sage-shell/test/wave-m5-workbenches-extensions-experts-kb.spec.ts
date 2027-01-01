import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { resolveSageBrowserExecutable, waitForBrowserPageTargetWsUrl } from '../../../scripts/lib/browser-executable.mjs'
import { createExcelDiffEngine, deterministicCellDeltaText } from '../src/main/files/excel-diff-engine.js'

const SHELL_ROOT = fileURLToPath(new URL('..', import.meta.url))
const REPO_ROOT = join(SHELL_ROOT, '..', '..')

const FORBIDDEN_JARGON_RE = /(?:FTS5|RRF|BM25|Repo Wiki|techDetail|occurrenceRefs|newPackageRevisionId|言觅|\/mcp\/)/u

const FROZEN_SHA256: ReadonlyArray<readonly [string, string]> = [
  ['docs/specs/2026-11-26-billing-accounts-asset-admission.json', 'aeb7428a1dbc9390919f0edb6479c59e013612e93948d266d7d6a6e0e96dcb01'],
  ['docs/specs/2026-11-26-billing-accounts-desktop-surface-map.json', '8ae9ab7087cf052d93be5233a1b849ade2b89a913f26e909ac8e543e370f744c'],
  ['packaging-sage/product.json', 'd6689206ae5e328a309c1b71777080476fb3850ab9910ccfaa91ba2ecf65a84b'],
  ['apps/sage-shell/DESIGN.md', 'd8e365695b791dc9fa8f4a2069b386978fe075279d53326ae0ab74b6638265c3'],
]

function buildWorkbook(sheetXml: string, shared: readonly string[]): Buffer {
  const files: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="德国站定价" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><sst count="${String(shared.length)}" uniqueCount="${String(shared.length)}">${shared.map((text) => `<si><t>${text}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${sheetXml}</sheetData></worksheet>`),
  }
  return Buffer.from(zipSync(files, { mtime: new Date('2026-01-01T00:00:00Z') }))
}

async function openChrome(allowedPort: number) {
  const chromePath = resolveSageBrowserExecutable()
  if (chromePath === null) throw new Error('Headless browser binary not found (set SAGE_BROWSER_BIN or install Ego Lite / Playwright Chromium)')
  const udd = mkdtempSync(join(tmpdir(), 'sage-m5-chrome-'))
  const child = spawn(chromePath, [
    '--headless=new',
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
    const text = await evalJson<string>('document.body?.innerText?.slice(0, 700) ?? ""').catch(() => '')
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

describe('Wave M5 (ADR-0696): workbenches, extension failures, experts, and knowledge dual-mode verification', () => {
  it('locks frozen manifests, line caps, preview theming, and excel-diff UndoWritebackStack snapshots', () => {
    for (const [rel, expectedSha] of FROZEN_SHA256) {
      const actual = createHash('sha256').update(readFileSync(join(REPO_ROOT, rel))).digest('hex')
      expect(actual, rel).toBe(expectedSha)
    }

    const lineCount = (rel: string) => readFileSync(join(REPO_ROOT, rel), 'utf8').trimEnd().split('\n').length
    expect(lineCount('apps/sage-shell/src/main/index.ts')).toBeLessThan(1680)
    expect(lineCount('apps/sage-shell/src/product/app/desktop/extensions/extensions-page.tsx')).toBeLessThanOrEqual(395)
    expect(lineCount('apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx')).toBeLessThanOrEqual(420)
    const parsersLines = lineCount('apps/sage-shell/src/product/app/desktop/client/client-readout-parsers.ts')
    expect(parsersLines).toBeGreaterThanOrEqual(551)
    expect(parsersLines).toBeLessThanOrEqual(620)

    const previewSrc = readFileSync(join(SHELL_ROOT, 'src/main/matter/artifact-preview.ts'), 'utf8')
    expect(previewSrc.toLowerCase()).not.toContain('#111a18')

    expect(deterministicCellDeltaText('€26.90', '€31.90')).toBe('+€5.00')
    expect(deterministicCellDeltaText('19.4%', '22.8%')).toBe('+3.4%')
    expect(deterministicCellDeltaText('3.79', '3.15')).toBe('-0.64')
    expect(deterministicCellDeltaText('标准定价', '建议提价复核')).toBeUndefined()

    const container = mkdtempSync(join(tmpdir(), 'sage-m5-xlsx-'))
    try {
      const workspaceRoot = join(container, 'ws')
      const dataRoot = join(container, 'data')
      mkdirSync(workspaceRoot, { recursive: true })
      mkdirSync(dataRoot, { recursive: true })
      const original = buildWorkbook('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>26.90</v></c></row>', ['德站售价'])
      const draft = buildWorkbook('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>31.90</v></c></row>', ['德站售价'])
      writeFileSync(join(workspaceRoot, 'pricing.xlsx'), original)
      writeFileSync(join(workspaceRoot, 'pricing.draft.xlsx'), draft)

      const pushed: string[] = []
      const engine = createExcelDiffEngine({
        dataRoot,
        onWritebackSnapshot: (snap) => pushed.push(snap.reviewId),
      })
      const opened = engine.prepare({ matterRef: 'matter:m5-55b', workspaceRoot, path: 'pricing.xlsx' })
      expect(opened.state).toBe('opened')
      if (opened.state !== 'opened') return
      const written = engine.confirm(opened.review.reviewId, 'matter:m5-55b')
      expect(written.state).toBe('written')
      expect(pushed).toEqual([opened.review.reviewId])
      const snapshots = engine.listSnapshots('matter:m5-55b')
      expect(snapshots).toHaveLength(1)
      expect(snapshots[0]?.undoState).toBe('available')
      expect(readFileSync(join(workspaceRoot, 'pricing.xlsx')).equals(draft)).toBe(true)

      const undone = engine.rollback(opened.review.reviewId, 'matter:m5-55b')
      expect(undone.state).toBe('undone')
      expect(readFileSync(join(workspaceRoot, 'pricing.xlsx')).equals(original)).toBe(true)
      expect(engine.listSnapshots('matter:m5-55b')[0]?.undoState).toBe('restored')
    } finally {
      rmSync(container, { recursive: true, force: true })
    }
  })

  it('verifies all 16 Wave M5 screens, interactions, geometry, and 800×900 narrow layout in Headless Chrome', async () => {
    const { startWebHarnessServer } = await import('../../sage-shell/scripts/dev-web-harness.mjs')
    const srv = await startWebHarnessServer({ port: 0 })
    const chrome = await openChrome(srv.port)
    const baseUrl = srv.url.replace(/\/$/u, '')

    const scanShell = async (label: string, opts: { readonly expectSidebar?: boolean; readonly expectTopline?: boolean; readonly forbidSellerProtocol?: boolean } = {}) => {
      const m = await chrome.evalJson<{
        sbW: number; topH: number; topY: number; overflowX: boolean; visibleText: string
      }>(`(() => {
        const sb = document.querySelector('.product-sidebar');
        const top = document.querySelector('.shell-topline');
        const clone = document.body.cloneNode(true);
        for (const el of clone.querySelectorAll('[data-tech-detail="true"], .sage-tech-detail-flat')) el.remove();
        return {
          sbW: sb ? Math.round(sb.getBoundingClientRect().width) : 0,
          topH: top ? Math.round(top.getBoundingClientRect().height) : 0,
          topY: top ? Math.round(top.getBoundingClientRect().top) : -1,
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
          visibleText: clone.innerText || clone.textContent || '',
        };
      })()`)
      if (opts.expectSidebar !== false) expect(m.sbW, `${label} sidebar`).toBe(256)
      if (opts.expectTopline !== false) {
        expect(m.topH, `${label} topline bar removed in ADR-0714`).toBe(0)
      }
      expect(m.overflowX, `${label} horizontal overflow`).toBe(false)
      expect(m.visibleText, `${label} jargon`).not.toMatch(FORBIDDEN_JARGON_RE)
      if (opts.forbidSellerProtocol === true) {
        expect(m.visibleText, `${label} Seller Protocol`).not.toContain('Seller Protocol')
      }
      return m
    }

    const nav = async (scenario: string) => {
      await chrome.send('Page.navigate', {
        url: `${baseUrl}/?hud=hidden&mode=fixture&theme=fashion-editorial&colorMode=light&scenario=${scenario}`,
      })
    }

    try {
      await chrome.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

      // 54: empty deliverables keeps tab bar & switches to cross-task all
      await nav('m5-54-empty-deliverables')
      await chrome.waitFor('document.querySelector(\'[data-surface="54"]\') !== null && document.querySelector(\'[role="tablist"][aria-label="成果范围"]\') !== null')
      await scanShell('54')
      await chrome.evalJson('document.querySelector(\'button[aria-label="切换跨任务成果"]\').click()')
      await chrome.waitFor('document.body.innerText.includes("德国站吸奶器定价与毛利分析报告.md")')

      // 55: semantic preview + 3 relay cards clickable
      await nav('m5-55-preview-relay')
      await chrome.waitFor('document.querySelector(\'[data-relay-strip="true"]\') !== null')
      await scanShell('55')
      const relayCheck = await chrome.evalJson<{ labels: string[]; clickable: boolean }>(`(() => {
        const btns = [...document.querySelectorAll('[data-relay-strip="true"] button')];
        return {
          labels: btns.map((b) => b.getAttribute('aria-label') || b.textContent || ''),
          clickable: btns.every((b) => !b.hasAttribute('disabled')),
        };
      })()`)
      expect(relayCheck.labels).toEqual(['拉起译境', '生成核查清单', '存为定期追踪'])
      expect(relayCheck.clickable).toBe(true)

      // 55b: 5 columns including backend deltaText with tabular-nums
      await nav('m5-55b-excel-diff-5col')
      await chrome.waitFor('document.querySelector(\'[data-surface="55b"]\') !== null && document.body.innerText.includes("+€5.00")')
      await scanShell('55b', { expectSidebar: false, expectTopline: false })
      const diffCheck = await chrome.evalJson<{ headers: string[]; hasTabularNums: boolean; hasDeltas: boolean }>(`(() => {
        const headers = [...document.querySelectorAll('.excel-diff-table thead th')].map((el) => el.textContent?.trim() || '');
        const deltaCell = document.querySelector('.excel-diff-cell-delta') || document.querySelector('.excel-diff-table tbody td:nth-child(5)');
        const cs = deltaCell ? getComputedStyle(deltaCell) : null;
        const text = document.body.innerText;
        return {
          headers,
          hasTabularNums: cs ? cs.fontVariantNumeric.includes('tabular-nums') : false,
          hasDeltas: text.includes('+€5.00') && text.includes('+3.4%') && text.includes('-0.64'),
        };
      })()`)
      expect(diffCheck.headers).toHaveLength(5)
      expect(diffCheck.headers[4]).toContain('变动差值')
      expect(diffCheck.hasTabularNums).toBe(true)
      expect(diffCheck.hasDeltas).toBe(true)

      // 48: inline approve stays in inbox; left card title stays horizontal; draining queue shows completion banner
      await nav('m5-48-inbox-inline')
      await chrome.waitFor('document.querySelector(\'.inbox-decision-pane\') !== null && document.querySelector(\'button[aria-label^="批准并下一条 "]\') !== null')
      await scanShell('48')
      const titleGeom48 = await chrome.evalJson<{ w: number; h: number }>(`(() => {
        const title = document.querySelector('.inbox-workbench-split .inbox-queue-title') || document.querySelector('.inbox-split-layout .sg-task-row-title') || document.querySelector('.sg-task-row-title');
        const r = title ? title.getBoundingClientRect() : { width: 0, height: 999 };
        return { w: r.width, h: r.height };
      })()`)
      // ADR-0726 D3 340px List-Detail left queue sheet (with 6px StatusDot + 24px portrait + padding).
      expect(titleGeom48.w, '48 left card title width').toBeGreaterThanOrEqual(180)
      expect(titleGeom48.h, '48 left card title height').toBeLessThanOrEqual(46)
      await chrome.evalJson('document.querySelector(\'button[aria-label^="批准并下一条 "]\').click()')
      await chrome.waitFor('document.querySelector(\'[aria-current="page"]\')?.textContent?.includes("收件") && document.body.innerText.includes("今日待拍板已清零") && document.body.innerText.includes("分钟整理时间")')

      // A08d: source locator + jargon scrub
      await nav('m5-a08d-source-locate')
      await chrome.waitFor('document.querySelector(\'[data-node-kind="market-insights"]\') !== null && (document.querySelector(\'button[aria-label^="定位来源 引用 1"]\') !== null || document.querySelector(\'button[aria-label^="查看原文档 "]\') !== null)')
      await scanShell('A08d', { expectTopline: false })
      await chrome.waitFor('(() => { const t = document.querySelector(\'[data-node-kind="market-insights"]\')?.innerText || ""; return t.includes("经验推测") && t.includes("来源结论冲突") && t.includes("命中原文段落"); })()')
      const insightsText = await chrome.evalJson<string>('document.querySelector(\'[data-node-kind="market-insights"]\').innerText')
      expect(insightsText).toContain('经验推测')
      expect(insightsText).toContain('来源结论冲突')
      expect(insightsText).toContain('命中原文段落')
      await chrome.evalJson('(document.querySelector(\'button[aria-label^="定位来源 引用 1"]\') || document.querySelector(\'button[aria-label^="查看原文档 "]\')).click()')
      await chrome.waitFor('document.querySelector(\'aside[aria-label="命中原文段落"]\') !== null')

      // A14b: centered StatePanel
      await nav('m5-a14b-ext-read-failed')
      await chrome.waitFor('document.querySelector(\'[data-m5-screen="a14b"] .state-panel\') !== null')
      const a14b = await scanShell('A14b')
      expect(a14b.visibleText).toContain('扩展暂时无法读取')

      // A14c: banner keeps cached 3+ cards
      await nav('m5-a14c-ext-refresh-failed')
      await chrome.waitFor('document.querySelector(\'[data-m5-screen="a14c"]\') !== null')
      const a14c = await scanShell('A14c')
      expect(a14c.visibleText).toContain('刷新失败：列表显示的是上次读取的结果。')
      const a14cCards = await chrome.evalJson<number>('document.querySelectorAll(\'[data-extension-id]\').length')
      expect(a14cCards).toBeGreaterThanOrEqual(3)

      // A20b: persistent danger FloatingToast (44px / 12px Atelier 3.0 ADR-0722)
      await nav('m5-a20b-market-install-toast')
      await chrome.waitFor('document.querySelector(\'.sg-toast[data-toast-tone="danger"]\') !== null')
      await scanShell('A20b', { forbidSellerProtocol: true })
      const toastGeom = await chrome.evalJson<{ h: number; radius: string; text: string }>(`(() => {
        const t = document.querySelector('.sg-toast[data-toast-tone="danger"]');
        const r = t.getBoundingClientRect();
        const cs = getComputedStyle(t);
        return { h: Math.round(r.height), radius: cs.borderRadius, text: t.textContent || '' };
      })()`)
      expect(toastGeom.h).toBeGreaterThanOrEqual(44)
      expect(toastGeom.radius).toBe('12px')
      expect(toastGeom.text).toContain('BrowserSkill')
      const toastHit = await chrome.evalJson<{ retryOk: boolean; closeOk: boolean; retryTag: string; closeTag: string }>(`(() => {
        const toast = document.querySelector('.sg-toast[data-toast-tone="danger"]');
        const btns = [...toast.querySelectorAll('button')];
        const retryBtn = btns.find((b) => b.textContent?.trim() === '重试');
        const closeBtn = btns.find((b) => b.getAttribute('aria-label')?.includes('关闭') || b.textContent?.trim() === '×');
        const checkBtn = (btn) => {
          if (!btn) return { ok: false, tag: 'missing' };
          const r = btn.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { ok: hit !== null && (hit === btn || btn.contains(hit)), tag: hit ? hit.tagName + '.' + (hit.className?.toString?.() || '') : 'null' };
        };
        const rt = checkBtn(retryBtn);
        const cl = checkBtn(closeBtn);
        return { retryOk: rt.ok, closeOk: cl.ok, retryTag: rt.tag, closeTag: cl.tag };
      })()`)
      expect(toastHit.retryOk, `A20b toast retry uncovered (${toastHit.retryTag})`).toBe(true)
      expect(toastHit.closeOk, `A20b toast close uncovered (${toastHit.closeTag})`).toBe(true)
      await new Promise((r) => setTimeout(r, 1_200))
      expect(await chrome.evalJson<boolean>('document.querySelector(\'.sg-toast[data-toast-tone="danger"]\') !== null')).toBe(true)

      // A21b: 400px sharp shadowless drawer inline red text, NO Toast
      await nav('m5-a21b-drawer-install-inline')
      await chrome.waitFor('document.querySelector(\'[data-install-error-inline="true"]\') !== null')
      await scanShell('A21b', { forbidSellerProtocol: true })
      const a21b = await chrome.evalJson<{ w: number; h: number; radius: string; shadow: string; hasToast: boolean }>(`(() => {
        const d = document.querySelector('.plugin-drawer');
        const r = d.getBoundingClientRect();
        const cs = getComputedStyle(d);
        return {
          w: Math.round(r.width),
          h: Math.round(r.height),
          radius: cs.borderRadius,
          shadow: cs.boxShadow,
          hasToast: document.querySelector('.sg-toast') !== null,
        };
      })()`)
      expect(a21b.w).toBeGreaterThanOrEqual(398)
      expect(a21b.w).toBeLessThanOrEqual(402)
      expect(a21b.h).toBe(900)
      expect(a21b.radius).toBe('0px')
      expect(a21b.shadow).toBe('none')
      expect(a21b.hasToast).toBe(false)

      // A16b: uninstall impact panel
      await nav('m5-a16b-uninstall-impact')
      await chrome.waitFor('document.querySelector(\'[data-m5-screen="a16b"]\') !== null')
      const a16b = await scanShell('A16b')
      expect(a16b.visibleText).toContain('停用并卸载「Nexscope」？')
      expect(a16b.visibleText).toContain('远端业务资料不受影响')

      // A01p: pre-launch silent blank without StatePanel
      await nav('m5-a01p-market-prelaunch')
      await chrome.waitFor('document.querySelector(\'[data-m5-screen="a01p"]\') !== null')
      await scanShell('A01p', { forbidSellerProtocol: true })
      expect(await chrome.evalJson<boolean>('document.querySelector(\'.state-panel\') === null')).toBe(true)

      // 32b: Step 6 sandbox test interactive + draft persists across remount
      await nav('m5-32b-wizard-step6-sandbox')
      await chrome.waitFor('document.querySelector(\'input[aria-label="沙盒测试输入"]\') !== null')
      await scanShell('32b')
      await chrome.evalJson(`(() => {
        const input = document.querySelector('input[aria-label="沙盒测试输入"]');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, '测试德语标题与合规边界');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('button[aria-label="发送沙箱测试"]').click();
      })()`)
      await chrome.waitFor('document.querySelector(\'[aria-label="沙盒测试回复"]\') !== null && document.body.innerText.includes("已声明 ≠ 已加载")')
      await chrome.evalJson(`(() => {
        const step1 = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('1. 身份'));
        if (step1) step1.click();
      })()`)
      await chrome.waitFor('document.querySelector(\'input[aria-label="专家名称"]\') !== null')
      await chrome.evalJson(`(() => {
        const input = document.querySelector('input[aria-label="专家名称"]');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, '德站复核专家M5');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`)
      await new Promise((r) => setTimeout(r, 600))
      // Unmount and remount wizard within the same session store (no browser storage / no full reload).
      await chrome.evalJson('document.querySelector(\'button[aria-label="返回专家目录"]\').click()')
      await chrome.waitFor('document.querySelector(\'button[aria-label="新建专家"]\') !== null')
      await chrome.evalJson('document.querySelector(\'button[aria-label="新建专家"]\').click()')
      await chrome.waitFor('document.querySelector(\'input[aria-label="专家名称"]\') !== null && document.body.innerText.includes("已自动保存本地草稿 · 断点可恢复")')
      const draftRestored = await chrome.evalJson<string>('document.querySelector(\'input[aria-label="专家名称"]\').value')
      expect(draftRestored).toBe('德站复核专家M5')

      // 33: 3-part flat assembly + 53-seat collaborators
      await nav('m5-33-expert-profile')
      await chrome.waitFor('document.querySelector(\'[data-expert-assembly="three-part"]\') !== null')
      const p33 = await scanShell('33')
      expect(p33.visibleText).toContain('岗位 SOP 职责')
      expect(p33.visibleText).toContain('岗位默认知识库')
      expect(p33.visibleText).toContain('声明取用的扩展能力')
      expect(p33.visibleText).toContain('律衡')
      expect(p33.visibleText).toContain('听澜')
      expect(p33.visibleText).toContain('译境')
      expect(p33.visibleText).toContain('知量')

      // 39b: 640px / 14px modal with Mode A tree + Mode B manual verify + 5-state badges
      await nav('m5-39b-kb-dualmode-5state')
      await chrome.waitFor('document.querySelector(\'[data-modal-size="640"]\') !== null && document.querySelector(\'input[aria-label="指定文档或容器"]\') !== null')
      await chrome.evalJson('document.querySelector(\'input[aria-label="指定文档或容器"]\').click()')
      await chrome.waitFor('document.querySelector(\'[data-range-input-mode="tree"]\') !== null && document.querySelector(\'[data-range-input-mode="manual"]\') !== null && getComputedStyle(document.querySelector(\'[data-modal-size="640"]\')).transform === "none"')
      await scanShell('39b')
      const m39b = await chrome.evalJson<{ w: number; maxW: string; radius: string; hasTree: boolean; hasManual: boolean; hasVerifyBtn: boolean; states: number }>(`(() => {
        const d = document.querySelector('[data-modal-size="640"]');
        const r = d.getBoundingClientRect();
        const cs = getComputedStyle(d);
        return {
          w: Math.round(r.width),
          maxW: cs.maxWidth,
          radius: cs.borderRadius,
          hasTree: document.querySelector('[data-range-input-mode="tree"]') !== null,
          hasManual: document.querySelector('[data-range-input-mode="manual"]') !== null,
          hasVerifyBtn: document.querySelector('button[aria-label="校验范围"]') !== null,
          states: document.querySelectorAll('[data-validation-option]').length,
        };
      })()`)
      expect(m39b.maxW).toBe('640px')
      expect(m39b.w, '39b modal outer width').toBeGreaterThanOrEqual(639)
      expect(m39b.w, '39b modal outer width').toBeLessThanOrEqual(641)
      // ADR-0727 D2 standardizes 39b ([data-modal-size="640"]) to 16px S4 modal radius.
      expect(m39b.radius).toBe('16px')
      expect(m39b.hasTree).toBe(true)
      expect(m39b.hasManual).toBe(true)
      expect(m39b.hasVerifyBtn).toBe(true)
      expect(m39b.states).toBe(5)

      // 41: graph node click syncs detail panel
      await nav('m5-41-kb-graph')
      await chrome.waitFor('document.querySelector(\'.knowledge-graph-detail\') !== null && document.querySelector(\'[data-node-id]\') !== null')
      await scanShell('41')
      const clickedId = await chrome.evalJson<string>(`(() => {
        const node = document.querySelector('[data-node-id]');
        const id = node.getAttribute('data-node-id') || '';
        node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return id;
      })()`)
      await chrome.waitFor(`document.querySelector('.knowledge-graph-detail')?.getAttribute('data-selected-node-id') === ${JSON.stringify(clickedId)}`)

      // 42: auth scope honest notice + InfoPopover six-layer rule + 53-seat names
      await nav('m5-42-kb-auth-scope')
      await chrome.waitFor('document.querySelector(\'[data-redacted-count="0"]\') !== null')
      await chrome.evalJson('document.querySelector(\'button[aria-label="查看六层权限不向上冒规则"]\').click()')
      await chrome.waitFor('document.body.innerText.includes("有 1 条你无权查看的依据")')
      await chrome.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await chrome.waitFor('document.querySelector(".sg-info-popover") === null')
      const p42 = await scanShell('42')
      expect(p42.visibleText).toContain('律衡')
      expect(p42.visibleText).toContain('觅位')

      // Narrow 800×900 checks on key screens
      await chrome.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 900, deviceScaleFactor: 1, mobile: false })
      for (const sc of ['m5-a14b-ext-read-failed', 'm5-54-empty-deliverables', 'm5-39b-kb-dualmode-5state', 'm5-48-inbox-inline'] as const) {
        await nav(sc)
        await chrome.waitFor('document.querySelector(".product-sidebar") !== null')
        const narrow = await chrome.evalJson<{ sbW: number; overflowX: boolean }>(`(() => ({
          sbW: Math.round(document.querySelector('.product-sidebar').getBoundingClientRect().width),
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
        }))()`)
        expect(narrow.sbW, `${sc} @ 800px sidebar`).toBe(52)
        expect(narrow.overflowX, `${sc} @ 800px overflow`).toBe(false)
      }

      expect(chrome.pageErrors).toEqual([])
    } finally {
      await chrome.close()
      srv.server.closeAllConnections?.()
      await new Promise<void>((resolveClose) => srv.server.close(() => resolveClose()))
    }
  }, 120_000)
})
