/** @vitest-environment jsdom */
/** S064/S066: the local billing-estimate section over `/.sage/billing` — real
 *  estimate records (period/amount/status/breakdown), the generate act and the
 *  price-book editor; writes re-read the route, unavailable shows the named code. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BillingEstimateSection } from '../../src/product/app/desktop/settings/billing-estimate-section.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })

afterEach(() => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    cleanup()
    cleanup = cleanups.pop()
  }
  vi.unstubAllGlobals()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
})

const RECORDS = [
  {
    recordId: 'BILL-AAAABBBB', period: '2026-11', estimated: true, status: 'estimated',
    currency: 'CNY', amount: 8.5,
    sourceBreakdown: [
      { unit: 'flow-run', label: '专家流程运行', count: 1, unitPrice: 2, amount: 2 },
      { unit: 'review-report', label: '审核报告', count: 2, unitPrice: 1.5, amount: 3 },
      { unit: 'outcome-evaluation', label: '成果评估', count: 1, unitPrice: 0.5, amount: 0.5 },
      { unit: 'playbook-run', label: '自动化剧本运行', count: 1, unitPrice: 3, amount: 3 },
    ],
    generatedAt: '2026-11-10T08:00:00.000Z', createdAt: '2026-11-10T08:00:00.000Z', updatedAt: '2026-11-10T08:00:00.000Z',
  },
] as const

const PRICE_BOOK = {
  currency: 'CNY',
  units: [
    { unit: 'flow-run', unitPrice: 2 },
    { unit: 'review-report', unitPrice: 1.5 },
    { unit: 'outcome-evaluation', unitPrice: 0.5 },
    { unit: 'playbook-run', unitPrice: 3 },
  ],
} as const

function stubFetch() {
  const calls: Array<{ method: string, url: string, body?: unknown }> = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : undefined
    calls.push({ method, url, body })
    if (method === 'GET') {
      return new Response(JSON.stringify({ state: 'read', records: RECORDS, priceBook: PRICE_BOOK, capturedAt: '2026-11-10T00:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ state: 'saved', entity: 'billing', id: 'BILL-AAAABBBB', savedAt: '2026-11-10T00:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

async function mountSection() {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(BillingEstimateSection))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  await act(async () => {})
  await act(async () => {})
  return container
}

function button(scope: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll('button')).find(item =>
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)
  expect(found, `button: ${label}`).toBeDefined()
  return found!
}

describe('billing estimate section (S064/S066)', () => {
  it('renders estimate records with period, amount, status and breakdown', async () => {
    stubFetch()
    const container = await mountSection()
    const region = container.querySelector('[aria-label="本地用量预估"]') as HTMLElement
    expect(region).not.toBeNull()
    expect(region.textContent).toContain('2026 年 11 月')
    expect(region.textContent).toContain('CNY 8.50')
    expect(region.textContent).toContain('估算')
    const details = region.querySelector('details.billing-record-details') as HTMLDetailsElement
    expect(details).not.toBeNull()
    expect(details.textContent).toContain('审核报告')
    expect(details.textContent).toContain('BILL-AAAABBBB')
    // The honest framing: estimate, not invoice; no third-party payment.
    expect(region.textContent).toContain('非官方扣费账单')
  })

  it('生成估算 posts billing-generate with the picked period and re-reads', async () => {
    const calls = stubFetch()
    const container = await mountSection()
    const region = container.querySelector('[aria-label="本地用量预估"]') as HTMLElement
    const readsBefore = calls.filter((call) => call.method === 'GET').length
    act(() => { button(region, '生成账期估算').click() })
    await act(async () => {})
    const post = calls.find((call) => call.method === 'POST')
    expect(post?.body).toMatchObject({ action: 'billing-generate' })
    expect(typeof (post?.body as { period?: string }).period).toBe('string')
    expect(calls.filter((call) => call.method === 'GET').length).toBeGreaterThan(readsBefore)
  })

  it('保存单价 posts price-book-update with all four units and re-reads', async () => {
    const calls = stubFetch()
    const container = await mountSection()
    const region = container.querySelector('[aria-label="本地用量预估"]') as HTMLElement
    const priceInput = region.querySelector<HTMLInputElement>('input[aria-label="专家流程运行单价"]')!
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(priceInput, '4.5')
      priceInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { button(region, '保存估算单价').click() })
    await act(async () => {})
    const post = calls.find((call) => call.method === 'POST')
    const body = post?.body as { action: string, units: { unit: string, unitPrice: number }[] }
    expect(body.action).toBe('price-book-update')
    expect(body.units).toHaveLength(4)
    expect(body.units.find((item) => item.unit === 'flow-run')?.unitPrice).toBe(4.5)
  })

  it('shows the honest empty state when no records exist', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ state: 'read', records: [], priceBook: PRICE_BOOK, capturedAt: '2026-11-10T00:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } })))
    const container = await mountSection()
    const region = container.querySelector('[aria-label="本地用量预估"]') as HTMLElement
    expect(region.textContent).toContain('还没有估算记录')
    expect(region.textContent).toContain('生成估算')
  })

  it('shows the named unavailable code instead of an empty list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'billing-unavailable' }), { status: 200 })))
    const container = await mountSection()
    const region = container.querySelector('[aria-label="本地用量预估"]') as HTMLElement
    // B4: the sentence speaks the user's language; the code is machine-readable only.
    expect(region.textContent).toContain('估算记录没加载出来')
    expect(region.textContent).not.toContain('billing-unavailable')
    expect(region.querySelector('[data-reason="billing-unavailable"]')).not.toBeNull()
    expect(region.textContent).not.toContain('还没有估算记录')
  })
})
