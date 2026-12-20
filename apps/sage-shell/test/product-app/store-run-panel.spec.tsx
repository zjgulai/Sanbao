/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { StoreRunPanel, type StoreRunPanelProps } from '../../src/product/app/desktop/extensions/store-run-panel.js'
import {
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
    const ready = copyButtons.find((button) => !(button as HTMLButtonElement).disabled)
    act(() => { ready?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(copied).toHaveBeenCalledWith('d-3')
    expect(container.textContent).not.toContain('查看执行台账')
  })
})
