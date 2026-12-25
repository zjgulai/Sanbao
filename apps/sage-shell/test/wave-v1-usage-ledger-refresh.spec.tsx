/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UsageLedgerRefundsPage } from '../src/product/app/desktop/settings/usage-ledger-refunds-page.js'

const roots: Array<{ root: Root; host: HTMLElement }> = []
function mount(node: ReturnType<typeof createElement>): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  act(() => { root.render(node) })
  roots.push({ root, host })
  return host
}
afterEach(() => { while (roots.length > 0) { const e = roots.pop()!; act(() => e.root.unmount()); e.host.remove() } })

const SNAP = {
  summary: { periodLabel: '2026-12-01 至 2027-01-01', accountLabel: '测试账户', spentCredits: 10, reservedCredits: 0, refundedCredits: 20, availableCredits: 90, syncComplete: false },
  entries: [{ entryId: 'e1', referenceNo: 'R1', occurredAt: '2026-12-26 10:00', title: '申诉退款退回', detail: '', kind: 'refund' as const, statusLabel: '已退回', creditsDelta: 20, creditsDisplay: '+20 credits' }],
  syncedAt: '2026-12-26 10:00',
}

describe('UsageLedgerRefundsPage refresh await & load-more', () => {
  it('awaits onRefresh and shows real error on failure without claiming refreshed', async () => {
    const onRefresh = vi.fn(async () => ({ ok: false, error: '云端暂不可用' }))
    const dom = mount(createElement(UsageLedgerRefundsPage, { snapshot: SNAP, onBack: () => {}, onRefresh }))
    const btn = [...dom.querySelectorAll('button')].find((b) => b.textContent?.includes('刷新明细'))!
    await act(async () => { btn.click() })
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(dom.querySelector('[data-testid="a13b-export-status"]')?.textContent).toBe('云端暂不可用')
    expect(dom.textContent).not.toContain('已刷新用量明细')
  })

  it('shows refreshed notice after ok result and renders [加载更多流水] when incomplete', async () => {
    const onRefresh = vi.fn(async () => ({ ok: true }))
    const onLoadMore = vi.fn(async () => ({ ok: true }))
    const dom = mount(createElement(UsageLedgerRefundsPage, { snapshot: SNAP, onBack: () => {}, onRefresh, onLoadMore }))
    const btn = [...dom.querySelectorAll('button')].find((b) => b.textContent?.includes('刷新明细'))!
    await act(async () => { btn.click() })
    expect(dom.querySelector('[data-testid="a13b-export-status"]')?.textContent).toBe('已刷新用量明细。')
    const more = dom.querySelector<HTMLButtonElement>('[data-testid="a13b-load-more"]')!
    expect(more.textContent).toContain('加载更多流水')
    await act(async () => { more.click() })
    expect(onLoadMore).toHaveBeenCalledTimes(1)
  })
})
