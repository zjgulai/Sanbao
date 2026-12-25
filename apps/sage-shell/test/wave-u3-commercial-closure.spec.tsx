/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  APPEAL_IMAGE_MAX_BYTES,
  buildUsageLedgerCsv,
  parseAppealVerdict,
  parseUsageLedgerSnapshot,
  validateAppealImageFile,
} from '../src/product/app/desktop/client/commerce-closure-parsers.js'
import { readCloudUsageLedger } from '../src/main/commerce/usage-ledger-projection.js'
import { SAGE_DESKTOP_SIDEBAR_CSS } from '../src/product/app/desktop/styles-sidebar.js'
import {
  retryStoreRun,
  uploadAppealSupplementFiles,
} from '../src/product/app/desktop/extensions/store-run-client.js'
import {
  StoreAppealVerdictDualCard,
  StoreInterruptedRetryCard,
  StorePartialDeliveryCard,
} from '../src/product/app/desktop/extensions/store-run-closure-cards.js'
import { StoreRunPanel } from '../src/product/app/desktop/extensions/store-run-panel.js'
import { AppealSupplementModal } from '../src/product/app/desktop/session/appeal-supplement-modal.js'
import { SessionQuoteCard, resolveQuoteClosureContexts } from '../src/product/app/desktop/session/session-quote-card.js'
import { SessionSentimentWorkflowCard } from '../src/product/app/desktop/session/session-sentiment-workflow-card.js'
import { UsageBillingPage } from '../src/product/app/desktop/settings/usage-billing-page.js'
import { UsageLedgerRefundsPage } from '../src/product/app/desktop/settings/usage-ledger-refunds-page.js'
import { Button } from '../src/product/app/desktop/ui/button.js'
import { DesktopLocaleProvider } from '../src/product/app/desktop/ui/i18n.js'
import {
  U3_A07F_CACHED_UNITS,
  U3_A08F_UNITS,
  U3_A10C_VERDICTS,
  U3_A10D_ATTACHMENTS,
  U3_CACHED_IMAGES,
  U3_LEDGER_FIXTURE,
} from '../src/web-harness/harness-scenario-presets-u3.js'
import { STITCH_V2_APP_SCREENS } from '../src/web-harness/stitch-v2-screen-states.js'

const SHELL_ROOT = resolve(process.cwd())
const mounted: Array<() => void> = []

afterEach(() => {
  mounted.splice(0).forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountUi(node: ReturnType<typeof createElement>): HTMLDivElement {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(DesktopLocaleProvider, { locale: 'zh' }, node)) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('Wave U3 (ADR-0715): Commercial closure, 7 live screens, and 155-screen parity', () => {
  it('A13b: renders honest skeleton/dash before sync, filters ledger entries, exports CSV, and navigates back to A13', () => {
    const unsyncedDom = mountUi(createElement(UsageLedgerRefundsPage, {
      snapshot: {
        ...U3_LEDGER_FIXTURE,
        summary: { ...U3_LEDGER_FIXTURE.summary, syncComplete: false, spentCredits: 0, availableCredits: 0 },
      },
      loading: false,
      onBack: vi.fn(),
    }))
    expect(unsyncedDom.querySelector('[data-testid="a13b-spent"]')?.textContent).toBe('—')
    expect(unsyncedDom.querySelector('[data-testid="a13b-available"]')?.textContent).toBe('—')
    expect(unsyncedDom.textContent).not.toContain('0 credits\n')

    const onBack = vi.fn()
    const onExportCsv = vi.fn()
    const dom = mountUi(createElement(UsageLedgerRefundsPage, {
      snapshot: U3_LEDGER_FIXTURE,
      onBack,
      onExportCsv,
    }))
    const text = dom.textContent ?? ''
    expect(text).toContain('1,180 credits')
    expect(text).toContain('6,820 credits')
    expect(text).toContain('律衡')
    expect(text).not.toContain('林溪')
    expect(text).not.toContain('Credits')
    expect(dom.querySelector('[data-testid="a13b-count"]')?.textContent).toBe('共 6 条记录')

    const refundChip = Array.from(dom.querySelectorAll<HTMLButtonElement>('.sg-choice-chip'))
      .find((b) => b.textContent?.includes('已退回'))!
    act(() => { refundChip.click() })
    expect(refundChip.getAttribute('aria-pressed')).toBe('true')
    expect(dom.querySelector('[data-testid="a13b-count"]')?.textContent).toBe('共 2 条记录')

    const exportBtn = Array.from(dom.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.includes('导出明细 CSV'))!
    act(() => { exportBtn.click() })
    expect(onExportCsv).toHaveBeenCalledTimes(1)
    expect(dom.querySelector('[data-testid="a13b-export-status"]')?.textContent).toContain('已导出明细 CSV（共 2 条记录）')

    const backBtn = dom.querySelector<HTMLButtonElement>('.u3-breadcrumb button')!
    act(() => { backBtn.click() })
    expect(onBack).toHaveBeenCalledTimes(1)

    const csv = buildUsageLedgerCsv(U3_LEDGER_FIXTURE.entries)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('#RF-122409')
    expect(parseUsageLedgerSnapshot(U3_LEDGER_FIXTURE)?.entries).toHaveLength(6)
  })

  it('A13 -> A13b upstream mount opens ledger sub-view via [查看用量详情 →]', () => {
    const dom = mountUi(createElement(UsageBillingPage, {
      usage: { state: 'read', plan: { remaining: 6820, total: 8000 }, resources: { remaining: 0, total: 0 }, readAt: '11:20' },
      cloudSyncEnabled: false,
      usageLedger: U3_LEDGER_FIXTURE,
    }))
    const openBtn = dom.querySelector<HTMLButtonElement>('[data-testid="a13-open-ledger"]')!
    expect(openBtn.textContent).toContain('查看用量详情 →')
    act(() => { openBtn.click() })
    expect(dom.querySelector('[data-u3-screen="a13b"]')).not.toBeNull()
  })

  it('DS3-A05d & DS3-A05e: preserves 5 cached images and enforces async 提交中… solid-disabled lock', async () => {
    let releaseRequote: () => void = () => {}
    const requotePromise = new Promise<void>((res) => { releaseRequote = res })
    const domExpired = mountUi(createElement(SessionQuoteCard, {
      title: '工业级内容审核',
      deliverableSummary: '5 张图',
      basisSummary: 'v0.3.1',
      expiredContext: {
        workflowTitle: '用工作流「工业级内容审核」审核这 5 张图',
        generatedAtLabel: '10:31',
        expiredAtLabel: '11:01',
        accountLabel: '众妙之门 · 企业 · Teams',
        previousEstimateLabel: '50 credits',
        latestRulesLabel: '内容审核规则库 v0.3.1',
        cachedFiles: U3_CACHED_IMAGES,
        onRequoteSameAccount: () => requotePromise,
      },
    }))
    expect(domExpired.textContent).toContain('原报价已过期（超过 30 分钟未确认，原预留已释放）')
    expect(domExpired.textContent).toContain('主图-01.jpg')
    expect(domExpired.textContent).toContain('细节-05.jpg')
    const requoteBtn = Array.from(domExpired.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.includes('按原账户重新获取报价'))!
    act(() => { requoteBtn.click() })
    expect(requoteBtn.disabled).toBe(true)
    expect(requoteBtn.className).toContain('ds1-solid-disabled')
    expect(requoteBtn.textContent).toBe('提交中…')
    await act(async () => { releaseRequote(); await requotePromise })
    expect(domExpired.textContent).not.toContain('已保留 5 张原图，无需重传')

    const onStart = vi.fn()
    const domResume = mountUi(createElement(SessionQuoteCard, {
      title: '工业级内容审核',
      deliverableSummary: '5 张图',
      basisSummary: 'v0.3.1',
      topupResumeContext: {
        workflowTitle: '用工作流「工业级内容审核」审核这 5 张图',
        topupDeltaCredits: 1000,
        availableCredits: 1020,
        requiredCredits: 50,
        remainingMinutes: 24,
        accountLabel: '李琳 · 个人（Pro+）',
        estimateDetailLabel: '50 credits',
        cachedFiles: U3_CACHED_IMAGES,
        protectionNote: '不合格项不计费',
        onConfirmAndStart: onStart,
      },
    }))
    expect(domResume.textContent).toContain('余额已更新')
    expect(domResume.textContent).toContain('1,020 credits')
    const startBtn = Array.from(domResume.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.includes('确认并开始运行'))!
    await act(async () => { startBtn.click() })
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('DS3-A07f & DS3-A08f: zero ERR_* visible, 0 credits protection, and partial delivery settlement', async () => {
    const onRetry = vi.fn()
    const onCancel = vi.fn()
    const onExportLog = vi.fn()
    const domA07f = mountUi(createElement(StoreInterruptedRetryCard, {
      runId: 'run-a07f',
      interruptedTime: '10:39:14',
      interruptedUnitPosition: 3,
      totalUnits: 5,
      interruptedFilename: '场景-03.jpg',
      reservedCredits: 50,
      accountName: '众妙之门 · 企业',
      cachedUnits: U3_A07F_CACHED_UNITS,
      cachedInputCount: 5,
      onRetryFromCheckpoint: onRetry,
      onCancelAndRelease: onCancel,
      onExportDiagnosticLog: onExportLog,
    }))
    const text7 = domA07f.textContent ?? ''
    expect(text7).toContain('连接超时 · 10:39:14（详细诊断码已记入本地诊断包）')
    expect(text7).not.toMatch(/ERR_[A-Z0-9_]+/u)
    expect(text7).toContain('额度保护已生效：本次中断实扣 0 credits')
    expect(text7).toContain('5 张原图已锁定（无需重传）')

    const retryBtn = Array.from(domA07f.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.includes('免重传立即重试'))!
    await act(async () => { retryBtn.click() })
    expect(onRetry).toHaveBeenCalledWith('run-a07f')

    const onAppeal = vi.fn()
    const onDownload = vi.fn()
    const domA08f = mountUi(createElement(StorePartialDeliveryCard, {
      runId: 'run-a08f',
      workflowTitle: '工业级内容审核',
      appealDeadlineLabel: '交付后 72 小时内可申诉',
      reservedCredits: 50,
      chargedCredits: 40,
      refundedCredits: 10,
      units: U3_A08F_UNITS,
      onAppeal,
      onDownloadQualifiedReport: onDownload,
    }))
    expect(domA08f.textContent).toContain('未计费 · 已退回预留 10 credits')
    expect(domA08f.textContent).toContain('40 credits')
    const appealBtn = Array.from(domA08f.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.includes('72 小时内申诉'))!
    act(() => { appealBtn.click() })
    expect(onAppeal).toHaveBeenCalledWith('run-a08f')
  })

  it('DS2-A10d & DS3-A10c: Escape closes modal restoring focus, A10b opens supplement modal, dual verdicts switch cleanly', async () => {
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()
    mounted.push(() => trigger.remove())

    const onCancel = vi.fn()
    const onSubmit = vi.fn()
    const domModal = mountUi(createElement(AppealSupplementModal, {
      appealNumber: '#AP-20261202-03',
      deadlineLabel: '运营复核中（距补充截止还剩 36 小时）',
      originalClaim: '场景-03.jpg · 第 3 条',
      initialAttachments: U3_A10D_ATTACHMENTS,
      initialNote: '补充规格书与标尺图',
      onSubmit,
      onCancel,
    }))
    const dialog = domModal.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.className).toContain('ds1-modal-card')

    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(onCancel).toHaveBeenCalledTimes(1)

    const domPanel = mountUi(createElement(StoreRunPanel, {
      estimate: { state: 'unavailable' },
      quote: null,
      run: {
        runId: 'run-a10b',
        state: 'delivered',
        sampleSize: null,
        sampleTier: null,
        failureCode: '',
        charged: 40,
        beta: false,
        appealDeadline: null,
        deliverables: [],
        appeal: {
          number: '#AP-20261202-03',
          state: 'open',
          status: 'appealing',
          units: [],
          item: '判定偏差',
          reason: '场景-03.jpg 安全距离可测算',
          createdAt: '2026-12-24',
          decisions: null,
          decisionReason: '',
          decidedAt: null,
          refundCredits: 0,
        },
        appealStatus: 'appealing',
      },
      busy: false,
      message: null,
      onEstimate: vi.fn(),
      onQuote: vi.fn(),
      onStart: vi.fn(),
      onWidenTo90Days: vi.fn(),
      onAppeal: vi.fn(),
    }))
    const supBtn = domPanel.querySelector<HTMLButtonElement>('[data-testid="store-appeal-supplement-btn"]')!
    act(() => { supBtn.click() })
    expect(domPanel.querySelector('[data-ds2-modal="appeal-supplement"]')).not.toBeNull()

    const onOpenLedger = vi.fn()
    const domDual = mountUi(createElement(StoreAppealVerdictDualCard, {
      appealNumber: '#AP-20261202-03',
      approved: U3_A10C_VERDICTS.approved,
      rejected: U3_A10C_VERDICTS.rejected,
      onOpenRefundLedger: onOpenLedger,
    }))
    expect(domDual.querySelector('[data-verdict-outcome="appeal_approved"]')).not.toBeNull()
    expect(domDual.querySelector('[data-verdict-outcome="appeal_rejected"]')).not.toBeNull()
    const approvedTab = Array.from(domDual.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
      .find((b) => b.textContent === '成立退费')!
    act(() => { approvedTab.click() })
    expect(domDual.querySelector('[data-verdict-outcome="appeal_rejected"]')).toBeNull()
    const ledgerBtn = Array.from(domDual.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.includes('查看退款流水（A13b）'))!
    act(() => { ledgerBtn.click() })
    expect(onOpenLedger).toHaveBeenCalledTimes(1)
  })

  it('S2-24 Button busy lock, 155-screen registry, and A08f collision guard', () => {
    const btnDom = mountUi(createElement(Button, { busy: true, busyLabel: '提交中…' }, '提交'))
    const btn = btnDom.querySelector('button')!
    expect(btn.disabled).toBe(true)
    expect(btn.className).toContain('ds1-solid-disabled')
    expect(btn.getAttribute('aria-busy')).toBe('true')
    expect(btn.textContent).toBe('提交中…')

    expect(STITCH_V2_APP_SCREENS).toHaveLength(155)
    expect(STITCH_V2_APP_SCREENS.find((s) => s.code === 'A08f')?.screenId).toBe('node_3373369438450972353')
    expect(STITCH_V2_APP_SCREENS.find((s) => s.code === 'DS3-A08f')?.screenId).toBe('node_5455676792598722506')
    expect(STITCH_V2_APP_SCREENS.find((s) => s.code === 'DS3-A08f')?.harnessScenario).toBe('ds3-a08f-partial-delivery')

    for (const rel of ['src/web-harness/url-state.ts', 'src/web-harness/main.tsx']) {
      const content = readFileSync(join(SHELL_ROOT, rel), 'utf8')
      expect(content.split('\n').length, rel).toBeLessThan(400)
      expect(content, rel).not.toMatch(/localStorage|sessionStorage/u)
    }

    const stylesOverhaulLines = readFileSync(resolve(SHELL_ROOT, 'src/product/app/desktop/styles-overhaul.ts'), 'utf8').split('\n').length
    expect(stylesOverhaulLines).toBeGreaterThan(450)
    expect(stylesOverhaulLines).toBeLessThan(800)
  })

  it('A13b usage-ledger main projection & sidebar attention responsive CSS guards', async () => {
    const refused = await readCloudUsageLedger(async () => ({ state: 'refused', code: 'cloud-signed-out' }))
    expect(refused).toEqual({ state: 'refused', code: 'cloud-signed-out' })

    const outcome = await readCloudUsageLedger(async (req) => {
      if (req.resource === 'billing') {
        return {
          state: 'read',
          data: {
            account: { id: 'acct-1', displayName: '李明' },
            accountContext: {
              accountId: 'acct-1',
              kind: 'enterprise',
              rawKind: 'enterprise',
              tenantId: 't-1',
              tenantName: '星海跨境企业池',
              role: 'admin',
              rawRole: 'admin',
            },
            credits: {
              available: '5012',
              reserved: '40',
              consumed: '1180',
              expired: '0',
              frozen: '0',
              refunded: '120',
              batches: [],
              refundsAvailable: false,
            },
            capabilities: { subscription: true, invoices: false, paymentMethods: false, refunds: false },
            subscriptions: [{
              id: 'sub-1',
              planCode: 'enterprise_pool',
              billingCycle: 'monthly',
              status: 'active',
              periodStart: '2026-12-01T00:00:00.000Z',
              periodEnd: '2027-01-01T00:00:00.000Z',
              nextCreditGrantAt: null,
              prepaidThrough: null,
              autoRenew: true,
              cancellationState: 'none',
              canCancel: true,
              renewalSetup: null,
              renewal: null,
              capabilities: { cancel: true, upgrade: true, paymentMethod: false, manualPayment: false },
            }],
            syncedAt: '2026-12-25T11:30:00.000Z',
          },
        }
      }
      return {
        state: 'read',
        data: {
          accountId: 'acct-1',
          offset: 0,
          nextOffset: null,
          total: 6,
          items: [
            { id: 'u1', kind: 'grant', quantity: '5000', batchId: 'b1', source: 'subscription', orderId: 'o1', reservationId: null, seatId: null, occurredAt: '2026-12-01T00:00:00.000Z' },
            { id: 'u2', kind: 'settle', quantity: '60', batchId: 'b1', source: 'subscription', orderId: null, reservationId: 'res-1', seatId: null, occurredAt: '2026-12-20T09:00:00.000Z' },
            { id: 'u3', kind: 'reserve', quantity: '40', batchId: 'b1', source: 'subscription', orderId: null, reservationId: 'res-2', seatId: null, occurredAt: '2026-12-21T10:00:00.000Z' },
            { id: 'u4', kind: 'refund', quantity: '30', batchId: 'b1', source: 'purchased', orderId: null, reservationId: 'res-3', seatId: null, occurredAt: '2026-12-22T11:00:00.000Z' },
            { id: 'u5', kind: 'release', quantity: '10', batchId: 'b1', source: 'subscription', orderId: null, reservationId: 'res-4', seatId: null, occurredAt: '2026-12-23T12:00:00.000Z' },
            { id: 'u6', kind: 'unknown', quantity: '5', batchId: 'b1', source: 'unknown', orderId: null, reservationId: null, seatId: null, occurredAt: '2026-12-24T13:00:00.000Z' },
          ],
        },
      }
    })
    expect(outcome.state).toBe('read')
    if (outcome.state !== 'read') return
    expect(outcome.data.summary).toEqual({
      periodLabel: '2026-12-01 至 2027-01-01',
      accountLabel: '星海跨境企业池',
      spentCredits: 1180,
      reservedCredits: 40,
      refundedCredits: 120,
      availableCredits: 5012,
      syncComplete: true,
    })
    expect(outcome.data.entries.map((e) => [e.kind, e.creditsDelta, e.creditsDisplay])).toEqual([
      ['charge', -60, '-60 credits'],
      ['reserve', -40, '预留 40 credits'],
      ['refund', 30, '+30 credits'],
      ['release', 10, '解冻 10 credits'],
    ])
    expect(outcome.data.entries.map((e) => `${e.title} ${e.statusLabel} ${e.creditsDisplay}`).join(' ')).not.toMatch(/\bCredits\b/u)
    expect(parseUsageLedgerSnapshot(outcome.data)?.entries).toHaveLength(4)

    expect(SAGE_DESKTOP_SIDEBAR_CSS).toContain('.sidebar-attention-header { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 30px;')
    expect(SAGE_DESKTOP_SIDEBAR_CSS).toContain(':root:is([data-sage-text-scale="large"], [data-sage-text-scale="x-large"], [data-font-scale="x-large"]) .sage-desktop :is(.sidebar-attention-header, .sidebar-tree-workspace, .sidebar-tree-matter, .sidebar-tree-more) { min-height: 36px; }')
    expect(SAGE_DESKTOP_SIDEBAR_CSS).toContain('@media (max-width: 860px) { .sage-desktop .product-sidebar:not(.mobile-expanded) .sidebar-attention { display: none; } }')
  })

  it('DS2-A10d real wiring: PNG/JPG/WEBP <=5MB magic check, chunked >1800B upload, failure keeps modal open', async () => {
    const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(validateAppealImageFile('doc.pdf', 1024, pngHead).ok).toBe(false)
    expect(validateAppealImageFile('big.png', APPEAL_IMAGE_MAX_BYTES + 1, pngHead).ok).toBe(false)
    expect(validateAppealImageFile('fake.png', 200, new Uint8Array(16)).ok).toBe(false)
    expect(validateAppealImageFile('ok.png', 2048, pngHead).ok).toBe(true)

    const bigPng = new Uint8Array(3700)
    bigPng.set(pngHead.subarray(0, 8), 0)
    const calls: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      calls.push(body)
      if (body.action === 'store-upload-chunk') {
        const isLast = body.chunkIndex === (body.totalChunks as number) - 1
        return new Response(JSON.stringify({
          state: 'read',
          data: isLast
            ? { staged: false, file: { id: '11111111-1111-4111-8111-111111111111', filename: 'ok.png', size: 3700, content_type: 'image/png', expires_at: '2026-12-27T00:00:00.000Z' } }
            : { staged: true },
        }), { status: 200 })
      }
      return new Response(JSON.stringify({ state: 'refused', code: 'APPEAL_DECIDED' }), { status: 409 })
    }))

    const upRes = await uploadAppealSupplementFiles([{
      name: 'ok.png',
      size: bigPng.byteLength,
      arrayBuffer: async () => bigPng.buffer,
    }])
    expect(upRes.state).toBe('read')
    if (upRes.state === 'read') expect(upRes.data.fileIds).toEqual(['11111111-1111-4111-8111-111111111111'])
    expect(calls).toHaveLength(3)
    expect(calls.every((c) => c.action === 'store-upload-chunk' && c.purpose === 'appeal')).toBe(true)

    const onRefreshRun = vi.fn()
    const domPanel = mountUi(createElement(StoreRunPanel, {
      estimate: { state: 'unavailable' },
      quote: null,
      run: {
        runId: 'R23456789A', state: 'delivered', sampleSize: null, sampleTier: null, failureCode: '', charged: 40, beta: false, appealDeadline: null, deliverables: [],
        appeal: { number: 'A23456789B', state: 'open', status: 'appealing', units: ['1'], item: '判定偏差', reason: '原主张', createdAt: '2026-12-25', decisions: null, decisionReason: '', decidedAt: null, refundCredits: 0 },
        appealStatus: 'appealing',
      },
      busy: false, message: null, onEstimate: vi.fn(), onQuote: vi.fn(), onStart: vi.fn(), onWidenTo90Days: vi.fn(), onAppeal: vi.fn(), onRefreshRun,
    }))
    act(() => { domPanel.querySelector<HTMLButtonElement>('[data-testid="store-appeal-supplement-btn"]')!.click() })
    const accept = domPanel.querySelector<HTMLInputElement>('input[type="file"]')?.getAttribute('accept') ?? ''
    expect(accept).not.toContain('.pdf')
    const noteBox = domPanel.querySelector<HTMLTextAreaElement>('textarea[aria-label="补充说明"]')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(noteBox, '保留说明')
      noteBox.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const submitBtn = Array.from(domPanel.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((b) => b.textContent?.includes('提交补充材料'))!
    await act(async () => { submitBtn.click() })
    expect(domPanel.querySelector('[data-ds2-modal="appeal-supplement"]')).not.toBeNull()
    expect(domPanel.querySelector('[data-testid="appeal-supplement-error"]')).not.toBeNull()
    expect(noteBox.value).toBe('保留说明')
    expect(onRefreshRun).not.toHaveBeenCalled()
  })

  it('DS3-A07f/A08f/A10c real wiring: parseQuote retry, UNIT_STATES, no failed cancel, dynamic price, decided verdict + ledger event', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/.sage/diagnostics/export') {
        return new Response(JSON.stringify({ generatedAt: '2026-12-26T00:00:00.000Z', appVersion: '0.3.2', platform: 'darwin', checks: [] }), { status: 200 })
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      if (body.action === 'store-retry') {
        return new Response(JSON.stringify({
          state: 'read',
          data: { quote_id: 'Q999999999', workflow: 'content-review', summary: '重试报价', unit_price: 25, max_credits: 50, beta: false, blocked: false, expires_at: '2026-12-27T00:00:00.000Z' },
        }), { status: 200 })
      }
      return new Response(JSON.stringify({ state: 'refused', code: 'RUN_FINISHED' }), { status: 409 })
    }))

    const retryRes = await retryStoreRun('R23456789C')
    expect(retryRes.state).toBe('read')
    if (retryRes.state === 'read') expect(retryRes.data.quoteId).toBe('Q999999999')

    const onCancelRun = vi.fn()
    const onRetryQuote = vi.fn()
    const domFail = mountUi(createElement(StoreRunPanel, {
      estimate: { state: 'unavailable' }, quote: null,
      run: {
        runId: 'R23456789C', state: 'failed', sampleSize: null, sampleTier: null, failureCode: 'TIMEOUT', charged: 0, maxCredits: 75, unitPrice: 25, beta: false, appealDeadline: null, deliverables: [],
        interruptedUnitIndex: 2,
        unitRows: [
          { position: 1, unitId: '1', filename: 'a.png', state: 'reviewed', reason: '', billable: true, free: false, verdictBadge: 'compliant', counts: { notCompliant: 0, cannotJudge: 0 }, items: [], inputUrl: null, annotationUrl: null },
          { position: 2, unitId: '2', filename: 'b.png', state: 'no_content', reason: '', billable: false, free: false, verdictBadge: 'cannot_judge', counts: { notCompliant: 0, cannotJudge: 0 }, items: [], inputUrl: null, annotationUrl: null },
          { position: 3, unitId: '3', filename: 'c.png', state: 'delivered', reason: '', billable: false, free: false, verdictBadge: 'compliant', counts: { notCompliant: 0, cannotJudge: 0 }, items: [], inputUrl: null, annotationUrl: null },
        ],
      },
      busy: false, message: null, onEstimate: vi.fn(), onQuote: vi.fn(), onStart: vi.fn(), onCancelRun, onRetryQuote, onWidenTo90Days: vi.fn(), onAppeal: vi.fn(),
    }))
    expect(domFail.textContent).toContain('已完成缓存（2 / 3 张）')
    expect(domFail.textContent).not.toContain('取消并释放预留')
    await act(async () => {
      Array.from(domFail.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes('免重传立即重试'))!.click()
    })
    expect(onRetryQuote).toHaveBeenCalledTimes(1)
    expect(onCancelRun).not.toHaveBeenCalled()

    const domPartial = mountUi(createElement(StoreRunPanel, {
      estimate: { state: 'unavailable' }, quote: null,
      run: {
        runId: 'R23456789D', state: 'delivered', sampleSize: null, sampleTier: null, failureCode: '', charged: 25, maxCredits: 50, refunded: 25, unitPrice: 25, beta: false, appealDeadline: null, deliverables: [],
        unitRows: [
          { position: 1, unitId: '1', filename: 'ok.png', state: 'reviewed', reason: '', billable: true, free: false, verdictBadge: 'compliant', counts: { notCompliant: 0, cannotJudge: 0 }, items: [], inputUrl: null, annotationUrl: null },
          { position: 2, unitId: '2', filename: 'bad.png', state: 'no_content', reason: '模糊', billable: false, free: false, verdictBadge: 'cannot_judge', counts: { notCompliant: 0, cannotJudge: 0 }, items: [], inputUrl: null, annotationUrl: null },
        ],
        appeal: { number: 'A23456789E', state: 'decided', status: 'appeal_approved', units: ['2'], item: '计费争议', reason: 'ok', createdAt: '2026-12-25', decisions: { '2': 'upheld' }, decisionReason: '核实退费', decidedAt: '2026-12-26', refundCredits: 25 },
        appealStatus: 'appeal_approved',
      },
      busy: false, message: null, onEstimate: vi.fn(), onQuote: vi.fn(), onStart: vi.fn(), onWidenTo90Days: vi.fn(), onAppeal: vi.fn(),
    }))
    expect(domPartial.textContent).toContain('实扣 25 credits')
    expect(domPartial.textContent).toContain('未计费 · 已退回预留 25 credits')
    expect(domPartial.querySelector('[data-ds3-screen="ds3-a10c"]')).not.toBeNull()
    expect(domPartial.querySelector('[data-verdict-outcome="appeal_rejected"]')).toBeNull()

    const ledgerEvents: Event[] = []
    window.addEventListener('sage:open-usage-ledger', (e) => ledgerEvents.push(e))
    act(() => {
      Array.from(domPartial.querySelectorAll<HTMLButtonElement>('[data-ds3-screen="ds3-a10c"] button'))
        .find((b) => b.textContent?.includes('查看退款流水（A13b）'))!.click()
    })
    expect(ledgerEvents).toHaveLength(1)

    const rawRejected = { number: 'A23456789F', state: 'decided', units: ['3'], item: '判定偏差', reason: 'x', decisions: { '3': 'rejected' }, decision_reason: '透视误差超限', decided_at: '2026-12-26T00:00:00Z', refund_credits: 0 }
    expect(parseAppealVerdict(rawRejected)?.outcome).toBe('appeal_rejected')
    const domSent = mountUi(createElement(SessionSentimentWorkflowCard, {
      card: { workflowSlug: 'user-sentiment-analysis', title: '用户情绪分析', ownerAlias: '听澜', mode: 'result', productRef: 'SYN1', days: 90, estimatedReviews: 68, suggest90Days: false, betaEligible: false, unitPrice: 200, maxCredits: 200, appeal: rawRejected },
    }))
    expect(domSent.querySelector('[data-verdict-outcome="appeal_rejected"]')).not.toBeNull()
  })

  it('DS3-A05d & DS3-A05e: resolveQuoteClosureContexts requotes with original fileIds and resumes after topup', async () => {
    const reqs: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      reqs.push(body)
      if (body.action === 'store-quote') {
        return new Response(JSON.stringify({
          state: 'read',
          data: { quote_id: 'QNEW123456', workflow: 'content-review', summary: '新报价', unit_price: 25, max_credits: 50, beta: false, blocked: false, expires_at: '2026-12-27T01:00:00.000Z' },
        }), { status: 200 })
      }
      return new Response(JSON.stringify({
        state: 'read',
        data: { run_id: 'RNEW123456', state: 'queued', sample_size: null, sample_tier: null, failure_code: '', charged: 0, beta: false, appeal_deadline: null, deliverables: [] },
      }), { status: 200 })
    }))

    const onQuoteUpdated = vi.fn()
    const expired = resolveQuoteClosureContexts({
      quote: { quoteId: 'QOLD123456', workflow: 'content-review', summary: '旧报价', unitPrice: 25, maxCredits: 50, beta: false, blocked: false, expired: true, expiresAt: '2026-12-25T00:00:00.000Z' },
      quoteInput: { workflow: 'content-review', category: '家居', fileIds: ['fid-1', 'fid-2'] },
      cachedFiles: ['a.png', 'b.png'],
      onQuoteUpdated,
    })
    expect(expired.expiredContext).not.toBeNull()
    await expired.expiredContext!.onRequoteSameAccount?.()
    expect(reqs[0]).toMatchObject({ action: 'store-quote', fileIds: ['fid-1', 'fid-2'] })
    expect(onQuoteUpdated).toHaveBeenCalledTimes(1)

    const onRunStarted = vi.fn()
    const resumed = resolveQuoteClosureContexts({
      quote: { quoteId: 'QEXPBLK123', workflow: 'content-review', summary: '已充值', unitPrice: 25, maxCredits: 50, beta: false, blocked: true, expired: true, expiresAt: '2026-12-25T00:00:00.000Z', funding: { scope: 'account', available: 10, seat: null, shared: null, capUsed: null, capLimit: null, capReached: false, seatless: false } },
      quoteInput: { workflow: 'content-review', category: '家居', fileIds: ['fid-1'] },
      availableCredits: 200,
      onRunStarted,
    })
    expect(resumed.topupResumeContext).not.toBeNull()
    await resumed.topupResumeContext!.onConfirmAndStart?.()
    expect(reqs[1]).toMatchObject({ action: 'store-quote', fileIds: ['fid-1'] })
    expect(reqs[2]).toMatchObject({ action: 'store-start', quoteId: 'QNEW123456' })
    expect(onRunStarted).toHaveBeenCalledTimes(1)
  })
})
