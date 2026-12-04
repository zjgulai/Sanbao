/** @vitest-environment jsdom */
/** S023: the review reports section — `reviews` rides the state projection, writes POST
 *  `/.sage/reviews` then ask the page to re-read. Reports filter by matterRef. */
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DesktopReviews } from '../../src/product/app/desktop/client/client.js'
import { ReviewReportsSection } from '../../src/product/app/desktop/session/review-reports-section.js'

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

const REPORT = {
  reportId: 'RPT-A1B2C3D4', matterId: 'matter-001', artifactId: null,
  verdict: '需修改 2 处', expertIds: ['AGT-044', 'AGT-029'],
  createdAt: '2026-11-10T09:00:00.000Z', updatedAt: '2026-11-10T09:00:00.000Z',
}
const OTHER_REPORT = { ...REPORT, reportId: 'RPT-Z9Y8X7W6', matterId: 'matter-999' }

const FINDINGS = [
  {
    findingId: 'FND-1111AAAA', reportId: 'RPT-A1B2C3D4', category: '平台政策', severity: 'high' as const,
    quote: '主图宣称「全网最低价」', suggestion: '改为「限时优惠」', basis: 'Amazon 主图合规政策 §3.2',
    status: 'pending' as const, appliedAt: null, dismissedAt: null,
    createdAt: '2026-11-10T09:00:00.000Z', updatedAt: '2026-11-10T09:00:00.000Z',
  },
  {
    findingId: 'FND-2222BBBB', reportId: 'RPT-A1B2C3D4', category: '事实与数据', severity: 'low' as const,
    quote: "详情页写「月销 1 万+」, 来源缺失", suggestion: '补充数据来源或删除断言', basis: null,
    status: 'dismissed' as const, appliedAt: null, dismissedAt: '2026-11-10T10:00:00.000Z',
    createdAt: '2026-11-10T09:00:00.000Z', updatedAt: '2026-11-10T10:00:00.000Z',
  },
]

function reviewsOf(findings: readonly unknown[] = FINDINGS): DesktopReviews {
  return {
    state: 'read', capturedAt: '2026-11-10T00:00:00.000Z',
    reports: [REPORT, OTHER_REPORT],
    findings,
  } as unknown as DesktopReviews
}

function stubPost() {
  const calls: Array<{ method: string, url: string, body?: unknown }> = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined
    calls.push({ method, url, body })
    return new Response(JSON.stringify({ state: 'saved', entity: 'finding', id: 'FND-1111AAAA', savedAt: '2026-11-10T11:00:00.000Z' }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

function Harness({ initial, matterRef }: { readonly initial: DesktopReviews; readonly matterRef?: string }) {
  const [reviews, setReviews] = useState<DesktopReviews>(initial)
  return createElement(ReviewReportsSection, {
    ...(matterRef === undefined ? {} : { matterRef }),
    reviews,
    onChanged: () => setReviews((current) => current.state === 'read'
      ? { ...current, findings: current.findings.map((f) => f.findingId === 'FND-1111AAAA' ? { ...f, status: 'applied' as const, appliedAt: '2026-11-10T11:00:00.000Z' } : f) }
      : current),
  })
}

async function mount(initial: DesktopReviews, matterRef?: string) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(Harness, { initial, ...(matterRef === undefined ? {} : { matterRef }) }))
  })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  await act(async () => {})
  return container
}

function button(scope: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll('button')).find(item =>
    (item.getAttribute('aria-label') ?? '') === label)
  expect(found, `button: ${label}`).toBeDefined()
  return found!
}

describe('review reports section (S023)', () => {
  it('renders only the reports bound to matterRef with expert names resolved', async () => {
    const container = await mount(reviewsOf(), 'matter-001')
    const cards = container.querySelectorAll('.review-report')
    expect(cards).toHaveLength(1)
    expect(container.textContent).toContain('需修改 2 处')
    expect(container.textContent).toContain('安界')
    expect(container.textContent).toContain('1 条待处理')
    expect(container.textContent).not.toContain('matter-999')
  })

  it('shows finding rows with badges, quote, suggestion, basis and status', async () => {
    const container = await mount(reviewsOf(), 'matter-001')
    const findings = container.querySelectorAll('.review-finding')
    expect(findings).toHaveLength(2)
    expect(container.textContent).toContain('平台政策')
    expect(container.textContent).toContain('主图宣称「全网最低价」')
    expect(container.textContent).toContain('Amazon 主图合规政策 §3.2')
    expect(container.textContent).toContain('已忽略')
  })

  it('posts finding-apply then re-reads via onChanged', async () => {
    const calls = stubPost()
    const container = await mount(reviewsOf(), 'matter-001')
    act(() => { button(container, '应用改写 FND-1111AAAA').click() })
    await act(async () => {})
    await act(async () => {})
    const post = calls.find((call) => call.method === 'POST')
    expect(post?.url).toBe('/.sage/reviews')
    expect(post?.body).toEqual({ action: 'finding-apply', findingId: 'FND-1111AAAA' })
    expect(calls.filter((call) => call.method === 'GET')).toHaveLength(0)
    expect(container.querySelector('.review-finding-applied')).not.toBeNull()
  })

  it('posts finding-dismiss through the route', async () => {
    const calls = stubPost()
    const container = await mount(reviewsOf(), 'matter-001')
    act(() => { button(container, '忽略 FND-1111AAAA').click() })
    await act(async () => {})
    await act(async () => {})
    const post = calls.find((call) => call.method === 'POST')
    expect(post?.body).toEqual({ action: 'finding-dismiss', findingId: 'FND-1111AAAA' })
  })

  it('renders nothing when no report matches the matter', async () => {
    const container = await mount(reviewsOf(), 'matter-404')
    expect(container.querySelector('.review-report')).toBeNull()
    expect(container.querySelector('.review-section')).toBeNull()
  })

  it('renders nothing without a matterRef even when reviews are read', async () => {
    const container = await mount(reviewsOf())
    expect(container.querySelector('.review-section')).toBeNull()
  })

  it('renders the named unavailable state instead of fabricated rows', async () => {
    const container = await mount({ state: 'unavailable', code: 'review-store-unavailable' }, 'matter-001')
    expect(container.querySelector('.review-note')?.getAttribute('data-reason')).toBe('review-store-unavailable') // B3: the code rides data-reason
    expect(container.querySelector('.review-finding')).toBeNull()
  })

  it('shows category counts derived from findings and the rewrite-suggestion label', async () => {
    const container = await mount(reviewsOf(), 'matter-001')
    const counts = container.querySelector('.review-category-counts')
    expect(counts).not.toBeNull()
    expect(counts?.textContent).toContain('平台政策 1')
    expect(counts?.textContent).toContain('事实与数据 1')
    expect(container.textContent).toContain('改写建议：改为「限时优惠」')
  })

  it('copies the finding quote and suggestion through the clipboard', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const container = await mount(reviewsOf(), 'matter-001')
    act(() => { button(container, '复制 FND-1111AAAA').click() })
    await act(async () => {})
    expect(writeText).toHaveBeenCalledWith('主图宣称「全网最低价」\n\n改写建议：改为「限时优惠」')
    expect(button(container, '复制 FND-1111AAAA').textContent).toBe('已复制')
  })

  it('downloads the report as markdown with real finding rows', async () => {
    const blobs: Blob[] = []
    const createObjectURL = vi.fn((blob: Blob) => { blobs.push(blob); return 'blob:mock' })
    const revokeObjectURL = vi.fn()
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const container = await mount(reviewsOf(), 'matter-001')
    act(() => { button(container, '导出报告 RPT-A1B2C3D4').click() })
    await act(async () => {})
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock')
    expect(clickSpy).toHaveBeenCalled()
    const markdown = await blobs[0].text()
    expect(markdown).toContain('# 内容审核报告 RPT-A1B2C3D4')
    expect(markdown).toContain('判定：需修改 2 处')
    expect(markdown).toContain('平台政策')
    expect(markdown).toContain('主图宣称「全网最低价」')
    expect(markdown).toContain('改写建议：改为「限时优惠」')
    expect(markdown).toContain('已忽略')
    delete (URL as { createObjectURL?: unknown }).createObjectURL
    delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL
  })
})
