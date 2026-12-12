/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { StoreRunPanel, type StoreRunPanelProps } from '../../src/product/app/desktop/store/store-run-panel.js'
import {
  appealOpen,
  chargeText,
  estimateReminder,
  parseEstimate,
  parseRun,
  sampleNotice,
  type StoreRunView,
} from '../../src/product/app/desktop/store/store-run-contract.js'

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
      setter?.call(input, 'B08C1W5N87')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { widen?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(handlers.onEstimate).toHaveBeenCalledWith('B08C1W5N87', 90)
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

  it('renders 样本偏少 and 样本不足 · 未计费 with the one-click retry', () => {
    const low = render({ run: runView({ sampleSize: 40, sampleTier: 'low' }) }).container
    expect(low.textContent).toContain('样本偏少')
    expect(low.textContent).not.toContain('未计费')
    const insufficient = render({ run: runView({ state: 'failed', sampleSize: 29, sampleTier: 'insufficient', failureCode: 'SAMPLE_INSUFFICIENT', charged: 0, deliverables: [] }) }).container
    expect(insufficient.textContent).toContain('样本不足 · 未计费')
    expect(insufficient.textContent).toContain('一键放宽近 90 天重试')
    expect(insufficient.querySelector('.sage-store-result__deliverables')).toBeNull()
  })
})
