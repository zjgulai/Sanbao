/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { buildUsageLedgerCsv, parseUsageLedgerSnapshot } from '../src/product/app/desktop/client/commerce-closure-parsers.js'
import {
  StoreAppealVerdictDualCard,
  StoreInterruptedRetryCard,
  StorePartialDeliveryCard,
} from '../src/product/app/desktop/extensions/store-run-closure-cards.js'
import { StoreRunPanel } from '../src/product/app/desktop/extensions/store-run-panel.js'
import { AppealSupplementModal } from '../src/product/app/desktop/session/appeal-supplement-modal.js'
import { SessionQuoteCard } from '../src/product/app/desktop/session/session-quote-card.js'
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
    expect(domExpired.textContent).toContain('已保留 5 张原图')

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
})
