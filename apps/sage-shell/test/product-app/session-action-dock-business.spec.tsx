/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SessionActionDock } from '../../src/product/app/desktop/session/session-action-dock.js'
import type { DesktopApprovalCard, DesktopApprovals } from '../../src/product/app/desktop/session/session-approvals.js'

/**
 * T-W6-01 (A08b): the ActionDock renders a locally minted business action as one amber
 * 状态待核定 wait. The approve button calls the same answer path as a tool wait; the card never
 * shows a green/executed state before the route records a receipt.
 */

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

const card = (overrides: Partial<DesktopApprovalCard> = {}): DesktopApprovalCard => ({
  requestId: 'ba:1',
  toolName: 'business-action:adjust_free_shipping',
  callId: null,
  reason: null,
  withdrawable: false,
  businessAction: { actionId: 'act-1', intent: 'adjust_free_shipping', label: '调整包邮门槛' },
  ...overrides,
})

const approvals = (pending: readonly DesktopApprovalCard[]): DesktopApprovals => ({
  state: 'read',
  pending,
  lapsed: [],
  receipts: [],
  code: null,
})

function render(node: ReturnType<typeof createElement>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('T-W6-01 — the business-action dock card', () => {
  it('renders the amber 状态待核定 state and submits allowed-once through the answer port', async () => {
    const seen: Array<{ requestId: string, outcome: string }> = []
    const node = render(createElement(SessionActionDock, {
      approvals: approvals([card()]),
      onAnswerApproval: async (selected: DesktopApprovalCard, outcome: 'allowed-once' | 'rejected') => {
        seen.push({ requestId: selected.requestId, outcome })
        return { ok: true, code: null, receiptState: 'unknown' }
      },
    }))
    const dock = node.querySelector('[data-dock-kind="business-action"]')
    expect(dock).not.toBeNull()
    expect(dock?.getAttribute('data-dock-state')).toBe('awaiting_approval')
    expect(dock?.getAttribute('data-business-intent')).toBe('adjust_free_shipping')
    expect(dock?.textContent).toContain('状态待核定')
    expect(dock?.textContent).toContain('未获批准与回执前不会执行')
    // Intent stays in the collapsed technical detail, not the primary copy.
    expect(dock?.querySelector('.sage-tech-detail')?.textContent).toContain('intent:adjust_free_shipping')

    const approve = Array.from(node.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === '允许这一次')
    expect(approve).not.toBeNull()
    await act(async () => { approve!.click() })
    expect(seen).toEqual([{ requestId: 'ba:1', outcome: 'allowed-once' }])
    expect(node.textContent).toContain('结果未知（已记录，待核对，不自动重试）。')
  })

  it('does not render a business card as executed before any receipt exists', () => {
    const node = render(createElement(SessionActionDock, { approvals: approvals([card()]) }))
    expect(node.textContent).not.toContain('已执行')
    expect(node.textContent).not.toContain('已批准')
    // No answer port = the honest seam note; the buttons do not pretend to work.
    expect(node.textContent).toContain('受控执行入口尚未接入')
  })
})
