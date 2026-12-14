/** @vitest-environment jsdom */
/**
 * Wave 4 acceptance — offline instant clipper, magnetic dialogs, downloads sniffer, clipper UI
 * (`SAGE-W4-03` / `SAGE-W4-04`, `ADR-0669`).
 *
 * Proven here: 5 golden cartons/tiers reproduce their analytically derived ground truth inside
 * `0.0001` and run well under 50 ms offline; the same clipboard text parses to the same values twice
 * (a stateful `/g` regex would not); the magnetic dialog only offers a real non-symlink directory; a
 * detection pass performs 0 file-content reads even against an unreadable file, and the confirmed
 * import lands PII-scrubbed at mode 0600; the archive writer jails its path and feeds recall.
 */
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const isolatedWindow = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock('../../src/main/shell/window.js', () => ({
  createIsolatedSageWindow: (...args: unknown[]) => isolatedWindow.create(...args),
}))
vi.mock('electron', () => ({
  BrowserWindow: class {},
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  nativeTheme: { shouldUseDarkColors: false },
  app: { getName: () => 'Sage', getPath: () => tmpdir(), isPackaged: false },
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() },
  session: { fromPartition: () => ({ protocol: { handle: vi.fn() }, webRequest: { onBeforeRequest: vi.fn() }, setProxy: vi.fn(async () => undefined) }) },
}))

import { act, createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { computeInstantClipperMetrics, type ClipperCostInput } from '../../src/product/commerce/instant-clipper-calc.js'
import { parseCrossBorderClipText } from '../../src/product/commerce/instant-clipper-parse.js'
import { archiveClipSnapshotToMatterInbox, createMatterClipperWindow, isMatterClipperNavigation, matterClipperDocumentUrl } from '../../src/main/shell/matter-clipper-window.js'
import { buildMatterDefaultPathMap, resolveMatterDefaultPath } from '../../src/main/source/magnetic-dialog.js'
import { classifyCrossBorderReportFilename, createDownloadsReportSniffer, DOWNLOADS_FRESHNESS_WINDOW_MS, scanFreshCrossBorderDownloads } from '../../src/main/workspace/downloads-report-sniffer.js'
import { MatterClipperCapsule } from '../../src/product/app/desktop/windows/matter-clipper-capsule.js'
import { DownloadsReportSnifferPill } from '../../src/product/app/desktop/composer/downloads-report-pill.js'

const TOLERANCE = 0.0001
const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
beforeAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })
afterAll(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment })
const BUYER_NAMES = ['{{PERSON_xgfsen4t}}', '{{PERSON_csn5koyi}}']
const BUYER_EMAILS = ['{{EMAIL_u25nrtlt}}', '{{EMAIL_u5f4d23f}}']
const BUYER_PHONES = ['{{PHONE_b44djh5c}}', '{{PHONE_q4yz2btl}}']
const BUYER_STREETS = ['{{ADDRESS_h55d4b5b}}', '{{ADDRESS_w3qeqm5f}}']

let root = ''
let realDir = ''
let symlinkDir = ''

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'sage-w4-b-'))
  realDir = join(root, 'matter-ws')
  symlinkDir = join(root, 'planted')
  mkdirSync(realDir, { recursive: true, mode: 0o700 })
  symlinkSync(join(root, 'nowhere'), symlinkDir)
})
afterEach(() => { rmSync(join(root, 'matters'), { recursive: true, force: true }) })
afterAll(() => { rmSync(root, { recursive: true, force: true }) })

/** Ground truth is derived by hand from the documented model, never read back from the module. */
const GOLDEN: readonly { readonly name: string; readonly input: ClipperCostInput; readonly expect: Readonly<Record<string, number | string>> }[] = [
  {
    name: 'G1 US 实重主导 零退货',
    input: { grossUnitPrice: 20, market: 'US', cogsUnitCny: 7.2, fxUsdToCny: 7.2, referralRate: 0.15, fbaFulfillmentFeeUsd: 5, firstLegRatePerKgUsd: 3, returnAllowanceRate: 0, adSpendUsd: 2, unitsSold: 2, lengthCm: 10, widthCm: 10, heightCm: 10, actualWeightKg: 1 },
    expect: { volumetricWeightKg: 0.166667, chargeableWeightKg: 1, weightBasis: 'ACTUAL', netUnitRevenue: 20, netProfitUnit: 7, netMarginPct: 35, breakEvenRoas: 2.5, recommendedTargetUnitCostCny: 28.8 },
  },
  {
    name: 'G2 DE 体积重主导 VAT 剥离含退货',
    input: { grossUnitPrice: 119, market: 'DE', cogsUnitCny: 100, fxUsdToCny: 10, referralRate: 0.15, fbaFulfillmentFeeUsd: 20, firstLegRatePerKgUsd: 2, returnAllowanceRate: 0.1, adSpendUsd: 50, unitsSold: 10, lengthCm: 60, widthCm: 30, heightCm: 20, actualWeightKg: 2 },
    expect: { volumetricWeightKg: 6, chargeableWeightKg: 6, weightBasis: 'VOLUMETRIC', vatRate: 0.19, vatWithheldUnit: 19, netUnitRevenue: 100, returnCostUnit: 3, netProfitUnit: 35, netMarginPct: 35, breakEvenRoas: 2.5, recommendedTargetUnitCostCny: 236.3636 },
  },
  {
    name: 'G3 UK 高毛利 目标成本高于现成本',
    input: { grossUnitPrice: 120, market: 'UK', cogsUnitCny: 40, fxUsdToCny: 8, referralRate: 0.15, fbaFulfillmentFeeUsd: 25, firstLegRatePerKgUsd: 10, returnAllowanceRate: 0, adSpendUsd: 18, unitsSold: 6, lengthCm: 20, widthCm: 15, heightCm: 10, actualWeightKg: 1.2 },
    expect: { netUnitRevenue: 100, chargeableWeightKg: 1.2, weightBasis: 'ACTUAL', firstLegUnit: 12, netProfitUnit: 40, netMarginPct: 40, breakEvenRoas: 2.3256, recommendedTargetUnitCostCny: 200 },
  },
  {
    name: 'G4 费用已吃满营收 反解不可行',
    input: { grossUnitPrice: 100, market: 'US', cogsUnitCny: 100, fxUsdToCny: 10, referralRate: 0.15, fbaFulfillmentFeeUsd: 80, firstLegRatePerKgUsd: 5, returnAllowanceRate: 0, adSpendUsd: 10, unitsSold: 1, lengthCm: 10, widthCm: 10, heightCm: 10, actualWeightKg: 1 },
    expect: { netProfitUnit: -20, netMarginPct: -20, recommendedTargetUnitCostCny: 0 },
  },
  {
    name: 'G5 UK 薄利 退货放大成本',
    input: { grossUnitPrice: 24, market: 'UK', cogsUnitCny: 30, fxUsdToCny: 7.5, referralRate: 0.15, fbaFulfillmentFeeUsd: 6, firstLegRatePerKgUsd: 6.25, returnAllowanceRate: 0.25, adSpendUsd: 4, unitsSold: 4, lengthCm: 12, widthCm: 12, heightCm: 12, actualWeightKg: 0.2 },
    expect: { netUnitRevenue: 20, volumetricWeightKg: 0.288, chargeableWeightKg: 0.288, weightBasis: 'VOLUMETRIC', returnCostUnit: 2.5, netProfitUnit: 1.7, netMarginPct: 8.5, breakEvenRoas: 7.4074, recommendedTargetUnitCostCny: 16.2 },
  },
]

describe('SAGE-W4-03 offline instant clipper math', () => {
  it('reproduces 5 golden cases within 0.0001 and stays under 50ms offline', () => {
    for (const caseOf of GOLDEN) {
      const startedAt = performance.now()
      const result = computeInstantClipperMetrics(caseOf.input)
      const elapsedMs = performance.now() - startedAt
      expect(result.ok, caseOf.name).toBe(true)
      if (!result.ok) continue
      expect(elapsedMs, `${caseOf.name} took ${String(elapsedMs)}ms`).toBeLessThan(50)
      for (const [key, want] of Object.entries(caseOf.expect)) {
        const got = result.metrics[key as keyof typeof result.metrics] as number | string
        if (typeof want === 'string') {
          expect(got, `${caseOf.name}.${key} got ${String(got)}`).toBe(want)
        } else {
          expect(Number.isFinite(got as number) ? Math.abs((got as number) - want) : Number.MAX_SAFE_INTEGER, `${caseOf.name}.${key} got ${String(got)}`).toBeLessThan(TOLERANCE)
        }
      }
    }
    const g4 = computeInstantClipperMetrics(GOLDEN[3]!.input)
    if (!g4.ok) return expect(g4.ok).toBe(true)
    expect(g4.metrics.infeasible).toBe(true)
    expect(g4.metrics.warnings.some((w) => w.includes('目标净利率'))).toBe(true)
  })

  it('states the margin basis and refuses impossible inputs', () => {
    const result = computeInstantClipperMetrics(GOLDEN[1]!.input)
    if (!result.ok) return expect(result.ok).toBe(true)
    expect(result.metrics.marginBasis).toBe('NET_REVENUE_POST_VAT')
    expect(result.metrics.targetNetMarginRate).toBeCloseTo(0.2, 10)
    expect(result.metrics.weightBasis).toBe('VOLUMETRIC')
    expect(computeInstantClipperMetrics({ ...GOLDEN[0]!.input, grossUnitPrice: 0 }).ok).toBe(false)
    expect(computeInstantClipperMetrics({ ...GOLDEN[0]!.input, unitsSold: 0 }).ok).toBe(false)
    expect(computeInstantClipperMetrics({ ...GOLDEN[0]!.input, fxUsdToCny: 0 }).ok).toBe(false)
    expect(computeInstantClipperMetrics({ ...GOLDEN[0]!.input, grossUnitPrice: Number.NaN }).ok).toBe(false)
    const dead = computeInstantClipperMetrics({ ...GOLDEN[0]!.input, fbaFulfillmentFeeUsd: 90 })
    if (!dead.ok) return expect(dead.ok).toBe(true)
    expect(dead.metrics.breakEvenRoas).toBe(Number.POSITIVE_INFINITY)
  })

  it('parses a bilingual clipboard snippet deterministically (same text twice, same values)', () => {
    const text = ['售价：119', '站点：DE', '采购价：100', '汇率：10', '佣金比例：15%', 'FBA配送费：20',
      '头程单价：2', '退货率：10%', '广告花费：50', '销量：10', '长：60', '宽：30', '高：20', '重量：2',
      '这一行没有标签'].join('\n')
    const first = parseCrossBorderClipText(text)
    const second = parseCrossBorderClipText(text)
    expect(first.byKey).toEqual(second.byKey)
    expect(first.toInput()).toEqual(second.toInput())
    expect(first.byKey.market).toBe('DE')
    expect(first.byKey.referralRate).toBeCloseTo(0.15, 10)
    expect(first.unrecognized).toEqual(['这一行没有标签'])
    const computed = computeInstantClipperMetrics(first.toInput())
    if (!computed.ok) return expect(computed.ok).toBe(true)
    expect(Math.abs(computed.metrics.netMarginPct - 35)).toBeLessThan(TOLERANCE)
    expect(Math.abs(computed.metrics.recommendedTargetUnitCostCny - 236.3636)).toBeLessThan(TOLERANCE)
  })
})

describe('SAGE-W4-03 clipper window and archive', () => {
  class FakeWindow {
    destroyed = false
    shown = 0
    focused = 0
    loadedUrls: string[] = []
    handlers = new Map<string, () => void>()
    isDestroyed(): boolean { return this.destroyed }
    show(): void { this.shown += 1 }
    focus(): void { this.focused += 1 }
    destroy(): void { this.destroyed = true; this.handlers.get('closed')?.() }
    loadURL(url: string): Promise<void> { this.loadedUrls.push(url); return Promise.resolve() }
    once(event: string, handler: () => void): this { this.handlers.set(event, handler); return this }
    on(event: string, handler: () => void): this { this.handlers.set(event, handler); return this }
    emit(event: string): void { this.handlers.get(event)?.() }
  }

  it('opens one clipper HUD window, reuses it while open, and resets after close', () => {
    const created: FakeWindow[] = []
    isolatedWindow.create.mockImplementation((options: { parent: { isDestroyed(): boolean }; width: number; height: number; minWidth: number; minHeight: number; allowNavigation(url: string): boolean }) => {
      const win = new FakeWindow()
      created.push(win)
      expect(options.parent.isDestroyed()).toBe(false)
      expect([options.width, options.height, options.minWidth, options.minHeight]).toEqual([560, 460, 380, 280])
      expect(options.allowNavigation('dsh-app://app/index.html#matter-clipper')).toBe(true)
      expect(options.allowNavigation('dsh-app://app/index.html#other')).toBe(false)
      return win
    })
    const parent = { isDestroyed: () => false }
    const ctrl = createMatterClipperWindow({ parent: () => parent as never })
    expect(ctrl.current()).toBeNull()
    expect(ctrl.open()).toBe(true)
    expect(created).toHaveLength(1)
    expect(created[0]!.loadedUrls).toEqual(['dsh-app://app/index.html#matter-clipper'])
    created[0]!.emit('ready-to-show')
    expect(created[0]!.shown).toBe(1)
    expect(ctrl.current()).toBe(created[0])
    expect(ctrl.open()).toBe(true)
    expect(created).toHaveLength(1)
    expect(created[0]!.shown).toBe(2)
    expect(created[0]!.focused).toBe(1)
    ctrl.close()
    expect(ctrl.current()).toBeNull()
    expect(created[0]!.isDestroyed()).toBe(true)
    expect(ctrl.open()).toBe(true)
    expect(created).toHaveLength(2)
    expect(createMatterClipperWindow({ parent: () => null }).open()).toBe(false)
  })

  it('accepts only the exact clipper document as a navigation target', () => {
    expect(matterClipperDocumentUrl()).toBe('dsh-app://app/index.html#matter-clipper')
    expect(isMatterClipperNavigation('dsh-app://app/index.html#matter-clipper')).toBe(true)
    for (const rejected of ['https://evil.example/index.html#matter-clipper', 'dsh-app://app/index.html',
      'dsh-app://app/index.html#excel-diff=0', 'dsh-app://app/index.html?x=1#matter-clipper',
      'dsh-app://app:9090/index.html#matter-clipper', 'dsh-app://other/index.html#matter-clipper', 'not a url']) {
      expect(isMatterClipperNavigation(rejected), rejected).toBe(false)
    }
  })

  it('archives a snapshot as 0600 JSON plus Markdown inside the matter inbox and jails the path', () => {
    const indexed: string[] = []
    const recall = {
      upsertDocument: (input: { relPath: string; fileSha256: string; byteSize: number; bodyText: string }) => {
        expect(input.fileSha256).toHaveLength(64)
        expect(input.byteSize).toBeGreaterThan(0)
        expect(input.bodyText).toContain('净毛利率')
        indexed.push(input.relPath)
        return input
      },
    }
    const outcome = archiveClipSnapshotToMatterInbox({
      sageRoot: root,
      matterId: 'matter_w4_clip',
      snapshot: { sourceText: '售价：119', market: 'DE', grossUnitPrice: 119, netMarginPct: 35, breakEvenRoas: 2.5, recommendedTargetUnitCostCny: 236.3636, chargeableWeightKg: 6, netProfitUnit: 35, title: '欧站单品' },
      now: () => '2026-12-14T10:11:12.000Z',
      recall: recall as never,
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.relPath).toBe('matters/matter_w4_clip/inbox/2026-12-14T10-11-12-000Z-clip.json')
    expect(indexed).toEqual([outcome.relPath])
    expect(lstatSync(join(root, outcome.relPath)).mode & 0o777).toBe(0o600)
    expect(JSON.parse(readFileSync(join(root, outcome.relPath), 'utf8')).schema).toBe('sage.matter.clip-snapshot.v1')
    const markdown = join(root, 'matters/matter_w4_clip/inbox/2026-12-14T10-11-12-000Z-clip.md')
    expect(lstatSync(markdown).mode & 0o777).toBe(0o600)
    expect(readFileSync(markdown, 'utf8')).toContain('建议目标拿货价')
    expect(lstatSync(join(root, 'matters/matter_w4_clip/inbox')).mode & 0o777).toBe(0o700)

    for (const bad of ['', '..', 'a/b', '../etc', 'x'.repeat(65), '中文事项', 'has space']) {
      const refused = archiveClipSnapshotToMatterInbox({
        sageRoot: root, matterId: bad,
        snapshot: { sourceText: 'x', market: 'US', grossUnitPrice: 1, netMarginPct: 1, breakEvenRoas: 1, recommendedTargetUnitCostCny: 1, chargeableWeightKg: 1, netProfitUnit: 1 },
      })
      expect(refused.ok, bad).toBe(false)
      if (!refused.ok) expect(refused.code, bad).toBe('ERR_CLIPPER_MATTER_ID_INVALID')
    }
  })
})

describe('SAGE-W4-04 magnetic dialog and downloads sniffer', () => {
  it('offers defaultPath only for an existing non-symlink absolute directory', () => {
    expect(resolveMatterDefaultPath(realDir)).toBe(realDir)
    expect(resolveMatterDefaultPath(symlinkDir)).toBeUndefined()
    expect(resolveMatterDefaultPath(join(root, 'missing'))).toBeUndefined()
    expect(resolveMatterDefaultPath('relative/dir')).toBeUndefined()
    expect(resolveMatterDefaultPath('')).toBeUndefined()
    expect(resolveMatterDefaultPath(undefined)).toBeUndefined()
    const map = buildMatterDefaultPathMap({ m1: realDir, m2: join(root, 'gone'), m3: symlinkDir }, { resolveActiveWorkspaceDir: () => realDir })
    expect(map).toEqual({ m1: realDir, active: realDir })
  })

  it('detects fresh reports with 0 file-content reads, then imports scrubbed at 0600', () => {
    const downloadsDir = join(root, 'downloads')
    const sageRoot = join(root, 'sage-b')
    mkdirSync(downloadsDir, { recursive: true, mode: 0o700 })
    mkdirSync(sageRoot, { recursive: true, mode: 0o700 })
    const meta = join(downloadsDir, 'sync_campaign_ads-insights_2026.csv')
    const orders = join(downloadsDir, 'Shopify Orders-2026.csv')
    const noise = join(downloadsDir, 'holiday-photo.png')
    const stale = join(downloadsDir, 'sync_2020.csv')
    const piiCsv = `order_id,buyer_name,buyer_phone,buyer_email,street\n1,${BUYER_NAMES[0]},${BUYER_PHONES[0]},${BUYER_EMAILS[0]},${BUYER_STREETS[0]}\n`
    for (const [path, body] of [[meta, piiCsv], [orders, piiCsv], [noise, 'not-a-report'], [stale, piiCsv]] as const) {
      writeFileSync(path, body, { encoding: 'utf8', mode: 0o600 })
    }
    const past = Math.floor(Date.now() / 1000) - 3_600
    utimesSync(stale, past, past)
    expect(classifyCrossBorderReportFilename(meta)).toBe('meta_ads_csv')
    expect(classifyCrossBorderReportFilename(orders)).toBe('shopify_orders_csv')
    expect(classifyCrossBorderReportFilename(noise)).toBeNull()

    // Unreadable bytes, still detected: only possible if detection never opens the file.
    chmodSync(meta, 0o000)
    expect(() => readFileSync(meta, 'utf8')).toThrow()
    const scan = scanFreshCrossBorderDownloads({ downloadsDir, nowMs: Date.now() })
    expect(scan.candidates.map((c) => c.fileName).sort())
      .toEqual(['Shopify Orders-2026.csv', 'sync_campaign_ads-insights_2026.csv'])
    expect(scan.skipped.map((s) => s.reason)).toContain('outside-freshness-window')
    chmodSync(meta, 0o600)

    const found: number[] = []
    const sniffer = createDownloadsReportSniffer({
      downloadsDir, sageRoot,
      resolveActiveMatter: () => ({ matterId: 'matter_w4_ingress' }),
      onFound: (candidates) => { found.push(candidates.length) },
    })
    expect(sniffer.scan().length).toBe(2)
    expect(found).toEqual([2])
    const imported = sniffer.importDetectedReport({ fileName: 'Shopify Orders-2026.csv', kind: 'shopify_orders_csv' })
    sniffer.stop()
    expect(imported.ok ? 'ok' : imported.code).toBe('ok')
    if (!imported.ok) return
    const artifactAbsolute = join(sageRoot, imported.artifactPath)
    const artifactText = readFileSync(artifactAbsolute, 'utf8')
    for (const leak of [...BUYER_NAMES, ...BUYER_PHONES, ...BUYER_EMAILS, ...BUYER_STREETS]) {
      expect(artifactText, leak).not.toContain(leak)
    }
    expect(artifactText).toContain('[PII_REDACTED]')
    expect(lstatSync(artifactAbsolute).mode & 0o777).toBe(0o600)
    expect(imported.maskedColumnCount).toBe(4)
    expect(imported.bytesWritten).toBe(Buffer.byteLength(artifactText, 'utf8'))
    expect(sniffer.importDetectedReport({ fileName: '../../etc/passwd', kind: 'meta_ads_csv' }).ok).toBe(false)
    expect(sniffer.importDetectedReport({ fileName: 'holiday-photo.png', kind: 'meta_ads_csv' }).ok).toBe(false)
    expect(DOWNLOADS_FRESHNESS_WINDOW_MS).toBe(60_000)
  })
})

function mount(node: ReactNode): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const rootHandle = createRoot(container)
  act(() => { rootHandle.render(node) })
  return container
}

describe('SAGE-W4-03/04 renderer surfaces', () => {
  it('renders the clipper metric strip from the real engine and archives one snapshot', () => {
    const archived: unknown[] = []
    const sourceText = ['售价：119', '站点：DE', '采购价：100', '汇率：10', '佣金比例：15%', 'FBA配送费：20',
      '头程单价：2', '退货率：10%', '广告花费：50', '销量：10', '长：60', '宽：30', '高：20', '重量：2'].join('\n')
    const container = mount(createElement(MatterClipperCapsule, { sourceText, title: '欧站单品', archiveState: 'idle', onArchive: (payload) => { archived.push(payload) } }))
    const text = container.textContent ?? ''
    expect(text).toContain('35.00%')
    expect(text).toContain('2.50')
    expect(text).not.toMatch(/NaN|Infinity|undefined/u)
    const button = container.querySelector('button')
    expect(button).not.toBeNull()
    act(() => { button?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(archived).toHaveLength(1)
    expect(archived[0]).toMatchObject({ market: 'DE', netMarginPct: 35, chargeableWeightKg: 6 })
    container.remove()

    const busy = mount(createElement(MatterClipperCapsule, { sourceText: '售价：119\n站点：DE', archiveState: 'archiving' }))
    expect((busy.querySelector('button') as HTMLButtonElement | null)?.disabled).toBe(true)
    busy.remove()
  })

  it('renders the single-line downloads pill and stays silent with nothing to offer', () => {
    const imported: string[] = []
    const hidden = mount(createElement(DownloadsReportSnifferPill, {
      candidates: [], visible: true, importingName: null, lastImportMessage: null,
      onImport: (name) => { imported.push(name) }, onDismiss: () => undefined,
    }))
    expect(hidden.querySelector('.downloads-report-pill')).toBeNull()
    hidden.remove()
    const shown = mount(createElement(DownloadsReportSnifferPill, {
      candidates: [{ fileName: 'sync_campaign.csv', kind: 'meta_ads_csv', ageMs: 4_000 }],
      visible: true, importingName: null, lastImportMessage: null,
      onImport: (name) => { imported.push(name) }, onDismiss: () => undefined,
    }))
    expect(shown.textContent).toContain('广告投放数据')
    expect(shown.textContent).toContain('刚刚')
    expect(shown.textContent).not.toContain('sync_campaign.csv')
    act(() => { shown.querySelector<HTMLButtonElement>('.downloads-report-pill-import')?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(imported).toEqual(['sync_campaign.csv'])
    shown.remove()
  })
})
