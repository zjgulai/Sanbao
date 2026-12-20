/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { StoreRunPanel, type StoreRunPanelProps } from '../../src/product/app/desktop/extensions/store-run-panel.js'
import {
  DRAFT_LOCKED_TOOLTIP,
  SYNTHETIC_BENCHMARK_PRODUCT_URL,
  appealOpen,
  chargeText,
  copyUnlocked,
  estimateReminder,
  parseDrafts,
  parseEstimate,
  parseRun,
  sampleNotice,
  type StoreRunView,
} from '../../src/product/app/desktop/extensions/store-run-contract.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach((dispose) => { dispose() }) })

function render(props: Partial<StoreRunPanelProps> = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  const handlers = {
    onEstimate: vi.fn(), onQuote: vi.fn(), onStart: vi.fn(), onWidenTo90Days: vi.fn(), onAppeal: vi.fn(),
  }
  act(() => {
    root.render(createElement(StoreRunPanel, {
      estimate: { state: 'ok', estimatedReviews: 12, tier: 'insufficient', suggest90Days: true },
      quote: null, run: null, busy: false, message: null, ...handlers, ...props,
    }))
  })
  mounted.push(() => { act(() => { root.unmount() }); container.remove() })
  return { container, handlers }
}

function runView(overrides: Partial<StoreRunView> = {}): StoreRunView {
  return {
    runId: 'R123456789', state: 'delivered', sampleSize: 60, sampleTier: 'ok', failureCode: '',
    charged: 200, beta: false, appealDeadline: new Date(Date.now() + 86_400_000).toISOString(),
    deliverables: [
      { kind: 'report', filename: 'sentiment-report.md', size: 10, url: 'https://example.invalid/report' },
      { kind: 'reviews', filename: 'reviews.csv', size: 11, url: 'https://example.invalid/reviews' },
      { kind: 'topics', filename: 'topic-coding.csv', size: 12, url: 'https://example.invalid/topics' },
    ],
    ...overrides,
  }
}

describe('T-W4-02 sentiment presentation contract', () => {
  it('parses a real estimate and keeps an unreadable one unavailable', () => {
    expect(parseEstimate({ state: 'ok', estimated_reviews: 12, tier: 'insufficient', suggest_90_days: true }))
      .toEqual({ state: 'ok', estimatedReviews: 12, tier: 'insufficient', suggest90Days: true })
    expect(parseEstimate({ state: 'ok', estimated_reviews: '12' })).toEqual({ state: 'unavailable' })
    expect(parseEstimate({ state: 'unavailable' })).toEqual({ state: 'unavailable' })
  })

  it('shows the <30 reminder and a 90-day widening hint', () => {
    expect(estimateReminder({ state: 'ok', estimatedReviews: 12, tier: 'insufficient', suggest90Days: true }))
      .toContain('建议把时间窗放宽到近 90 天')
    expect(estimateReminder({ state: 'ok', estimatedReviews: 50, tier: 'ok', suggest90Days: false })).toBeNull()
  })

  it('keeps the 29/30/49/50 sample bands exact', () => {
    const bands = [29, 30, 49, 50].map((size) => sampleNotice(runView({ sampleSize: size, sampleTier: size <= 29 ? 'insufficient' : size < 50 ? 'low' : 'ok' }))?.tone)
    expect(bands).toEqual(['insufficient', 'low', 'low', 'ok'])
    expect(sampleNotice(runView({ sampleSize: null }))).toBeNull()
  })

  it('never invents a charge or an appeal window', () => {
    expect(chargeText(runView({ beta: true, charged: 0 }))).toBe('内测期间不收费')
    expect(chargeText(runView({ sampleTier: 'insufficient', charged: 0, state: 'failed', failureCode: 'SAMPLE_INSUFFICIENT' }))).toBe('未计费')
    expect(appealOpen(runView({ appealDeadline: new Date(Date.now() - 1000).toISOString() }), new Date())).toBe(false)
    expect(appealOpen(runView(), new Date())).toBe(true)
  })

  it('rejects a malformed run instead of rendering a partial success', () => {
    expect(parseRun({ state: 'delivered', run_id: 'R1', deliverables: [{ kind: 'nope', filename: 'x', size: 1 }] })).toBeNull()
    expect(parseRun({ state: 'delivered', run_id: 'R1', deliverables: [] })).not.toBeNull()
  })
})

describe('T-W4-02 quote and result surface', () => {
  it('renders three steps, the estimate reminder and a widen action', () => {
    const { container, handlers } = render()
    expect(container.querySelectorAll('.sage-store-quote__steps > li')).toHaveLength(3)
    expect(container.textContent).toContain('建议把时间窗放宽到近 90 天')
    const widen = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === '放宽到近 90 天')
    expect(widen).toBeDefined()
    act(() => { widen?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(handlers.onEstimate).not.toHaveBeenCalled()
    const input = container.querySelector('input') as HTMLInputElement
    expect(input.placeholder).toBe(`${SYNTHETIC_BENCHMARK_PRODUCT_URL} 或 10 位编码`)
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, 'SYN0000101')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { widen?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(handlers.onEstimate).toHaveBeenCalledWith('SYN0000101', 90)
  })

  it('renders the three deliverables and the appeal entry with no ledger button', () => {
    const { container, handlers } = render({ run: runView() })
    const kinds = Array.from(container.querySelectorAll('.sage-store-result__deliverables li')).map((item) => item.getAttribute('data-kind'))
    expect(kinds).toEqual(['report', 'reviews', 'topics'])
    expect(container.querySelectorAll('.sage-store-result__deliverables a')).toHaveLength(3)
    expect(container.textContent).not.toContain('台账')
    const appeal = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === '去申诉')
    act(() => { appeal?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(handlers.onAppeal).toHaveBeenCalledWith('R123456789')
  })

  it('renders 样本偏少 and 样本不足 · 未计费 with the one-click retry', () => {    const low = render({ run: runView({ sampleSize: 40, sampleTier: 'low' }) }).container
    expect(low.textContent).toContain('样本偏少')
    expect(low.textContent).not.toContain('未计费')
    const insufficient = render({ run: runView({ state: 'failed', sampleSize: 29, sampleTier: 'insufficient', failureCode: 'SAMPLE_INSUFFICIENT', charged: 0, deliverables: [] }) }).container
    expect(insufficient.textContent).toContain('样本不足 · 未计费')
    expect(insufficient.textContent).toContain('实扣 0 credits')
    expect(insufficient.textContent).toContain('一键放宽近 90 天重试')
    expect(insufficient.querySelector('.sage-store-result__deliverables')).toBeNull()
  })
})

const HANDOFFS = [
  { key: 'assortment', expert_id: 'AGT-022', expert_name: '觅位', label: '选品机会', gated: true },
  { key: 'narrative', expert_id: 'AGT-030', expert_name: '叙事', label: '品牌叙事', gated: true },
  { key: 'competitor', expert_id: 'AGT-039', expert_name: '同行', label: '竞品对照', gated: true },
  { key: 'echo', expert_id: 'AGT-038', expert_name: '回声', label: '评论回声', gated: false },
  { key: 'market', expert_id: 'AGT-021', expert_name: '北辰', label: '市场方向', gated: true },
] as const

const DRAFTS = [
  { draft_id: 'd-1', insight_key: 'assortment', expert_id: 'AGT-022', state: 'drafting', title: '宣称风险提示', can_copy: false },
  { draft_id: 'd-2', insight_key: 'narrative', expert_id: 'AGT-030', state: 'lvh_reviewing', title: '宣称风险提示', can_copy: false },
  { draft_id: 'd-3', insight_key: 'competitor', expert_id: 'AGT-039', state: 'reviewed_ready', title: '宣称风险提示', can_copy: true },
  { draft_id: 'd-4', insight_key: 'market', expert_id: 'AGT-021', state: 'drafting', title: '宣称风险提示', can_copy: false },
] as const

describe('T-W4-03 five handoffs and the review gate', () => {
  it('parses drafts and treats a client-only claim as locked', () => {
    const parsed = parseDrafts({ drafts: DRAFTS, handoffs: HANDOFFS })
    expect(parsed).not.toBeNull()
    expect(parsed?.handoffs).toHaveLength(5)
    expect(parsed?.drafts.map((draft) => draft.state)).toEqual(['drafting', 'lvh_reviewing', 'reviewed_ready', 'drafting'])
    expect(copyUnlocked(parsed!.drafts[2]!)).toBe(true)
    expect(copyUnlocked({ ...parsed!.drafts[2]!, canCopy: false })).toBe(false)
    expect(parseDrafts({ drafts: [{ draft_id: 'x', insight_key: 'a', expert_id: 'e', state: 'done', title: '' }], handoffs: [] })).toBeNull()
  })

  it('renders five handoffs and only unlocks copy after reviewed_ready', () => {
    const copied = vi.fn()
    const { container, handlers } = render({
      run: runView(),
      drafts: DRAFTS.map((draft) => ({
        draftId: draft.draft_id, insightKey: draft.insight_key, expertId: draft.expert_id,
        state: draft.state as 'drafting' | 'lvh_reviewing' | 'reviewed_ready', title: draft.title, canCopy: draft.can_copy,
      })),
      handoffs: HANDOFFS.map((item) => ({ key: item.key, expertId: item.expert_id,
        expertName: item.expert_name, label: item.label, gated: item.gated })),
      onHandoff: vi.fn(),
      onCopyDraft: copied,
    })
    const rows = Array.from(container.querySelectorAll('.sage-store-handoff'))
    expect(rows).toHaveLength(5)
    expect(container.textContent).toContain('交给 觅位')
    expect(container.textContent).toContain('专家接力 · 免复核')
    const copyButtons = Array.from(container.querySelectorAll('.sage-store-handoff button')).filter((button) => button.textContent === '复制')
    expect(copyButtons.filter((button) => !(button as HTMLButtonElement).disabled)).toHaveLength(1)
    const lockedCopy = copyButtons.find((button) => (button as HTMLButtonElement).disabled) as HTMLButtonElement
    expect(lockedCopy.getAttribute('title')).toBe(DRAFT_LOCKED_TOOLTIP)
    expect(lockedCopy.style.opacity).toBe('1')
    const refreshBtn = container.querySelector('[data-testid="store-refresh-drafts-btn"]')
    expect(refreshBtn).not.toBeNull()
    const ready = copyButtons.find((button) => !(button as HTMLButtonElement).disabled)
    act(() => { ready?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(copied).toHaveBeenCalledWith('d-3')
    expect(container.textContent).not.toContain('查看执行台账')
  })

  it('renders content-review verdicts, Excel export action, and amber 状态待核定 until revisionId is confirmed', () => {
    const onApply = vi.fn()
    const onConfirm = vi.fn()
    const onExportXlsx = vi.fn()
    const auditRun = parseRun({
      run_id: 'R987654321',
      workflow: 'content-review',
      workflow_name_zh: '商品内容合规预审',
      state: 'delivered',
      sample_size: null,
      sample_tier: '',
      failure_code: '',
      charged: 20,
      beta: false,
      appeal_deadline: '2026-12-25T00:00:00Z',
      deliverables: [{ kind: 'audit_xlsx', filename: 'audit-summary-R987654321.xlsx', size: 2048, url: null }],
      workspace_files: [{
        artifact_id: 'store-R987654321-audit-xlsx',
        kind: 'audit_xlsx',
        filename: 'audit-summary-R987654321.xlsx',
        relative_path: 'deliverables/R987654321/audit-summary-R987654321.xlsx',
        size: 2048,
        sha256: 'a'.repeat(64),
      }],
      unit_rows: [
        {
          position: 1,
          unit_id: 'u1',
          filename: 'hero-1.png',
          state: 'reviewed',
          billable: true,
          free: false,
          items: [{
            item_no: '1',
            category: 'legal',
            verdict: 'not_compliant',
            rule_ref: { control_code: 'FDA-CLAIM-01' },
            explanation: { zh: '禁止出现医疗级无菌绝对化宣称' },
            suggestion: { zh: '改为日常清洁护理配件' },
            location: {
              kind: 'text_span',
              quote: '100% 医疗级无菌',
              file_path: 'listing.md',
              start_line: 2,
              end_line: 2,
              revision_id: 'rev-111122223333',
            },
          }],
        },
        {
          position: 2,
          unit_id: 'u2',
          filename: 'blank-2.png',
          state: 'no_content',
          billable: false,
          free: false,
          reason: '图片无文字内容',
          items: [],
        },
        {
          position: 3,
          unit_id: 'u3',
          filename: 'clean-3.png',
          state: 'reviewed',
          billable: true,
          free: true,
          items: [],
        },
      ],
    })!

    const { container } = render({
      run: auditRun,
      onExportAuditXlsx: onExportXlsx,
      onApplyOccurrenceReplacement: onApply,
      onConfirmOccurrenceReplacement: onConfirm,
      occurrenceReplacements: {
        'u1-1': {
          draftId: 'ed-001',
          runId: 'R987654321',
          proposalId: 'u1-1',
          filePath: 'listing.md',
          basedRevisionId: 'rev-111122223333',
          newRevisionId: null,
          status: 'awaiting_revision_receipt',
        },
      },
    })

    expect(container.textContent).toContain('不符合')
    expect(container.textContent).toContain('无法判断·未计费')
    expect(container.textContent).toContain('符合')
    expect(container.textContent).toContain('deliverables/R987654321/audit-summary-R987654321.xlsx')

    const statusBadge = container.querySelector('[data-testid="store-replacement-status-u1-1"]')
    expect(statusBadge?.getAttribute('data-replacement-state')).toBe('awaiting_revision_receipt')
    expect(statusBadge?.getAttribute('data-tone')).toBe('warning')
    expect(statusBadge?.textContent).toContain('状态待核定')

    const replaceBtn = container.querySelector('[data-testid="store-submit-occurrence-replace-u1-1"]')
    act(() => { replaceBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      runId: 'R987654321',
      proposalId: 'u1-1',
      filePath: 'listing.md',
      revisionId: 'rev-111122223333',
    }))

    const exportXlsxBtn = container.querySelector('[data-testid="store-export-audit-xlsx-btn"]')
    act(() => { exportXlsxBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(onExportXlsx).toHaveBeenCalledWith('R987654321')
  })

  it('validates PNG magic bytes on A06b file selection and triggers [提交资料并生成报价]', async () => {
    const onUploadAndQuote = vi.fn()
    const { container } = render({
      workflowSlug: 'content-review',
      workflowTitle: '商品内容合规预审',
      onUploadAndQuoteContentReview: onUploadAndQuote,
    })

    const submitBtn = container.querySelector('[data-testid="store-upload-and-quote-btn"]') as HTMLButtonElement
    expect(submitBtn).not.toBeNull()
    expect(submitBtn.disabled).toBe(true)

    const fileInput = container.querySelector('input[aria-label="上传待审图片文件"]') as HTMLInputElement
    expect(fileInput).not.toBeNull()

    const validPng = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], 'pump-1.png', {
      type: 'image/png',
    })
    Object.defineProperty(fileInput, 'files', { value: [validPng], configurable: true })
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }))
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(container.textContent).toContain('已选择 1 张本地图片：pump-1.png')
    expect(submitBtn.disabled).toBe(false)
    act(() => { submitBtn.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(onUploadAndQuote).toHaveBeenCalledWith({
      category: '吸奶器',
      files: [validPng],
    })
  })
})
