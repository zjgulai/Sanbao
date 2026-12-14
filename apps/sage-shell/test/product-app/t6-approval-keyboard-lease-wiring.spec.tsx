/** @vitest-environment jsdom */
import { act, createElement, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SessionActionDock } from '../../src/product/app/desktop/session/session-action-dock.js'
import { ApprovalPendingCard } from '../../src/product/app/desktop/session/session-control-sections.js'
import type { DesktopApprovalCard, DesktopApprovals } from '../../src/product/app/desktop/session/session-approvals.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
  vi.restoreAllMocks()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function mountElement(element: ReactElement): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const READONLY_CARD: DesktopApprovalCard = {
  requestId: 'req-ro',
  toolName: 'mcp__kb_agent_qa__kb_search',
  callId: 'call-1',
  reason: '- 旧关键词: roas\n+ 新关键词: acos',
  withdrawable: true,
}

function approvalsOf(card: DesktopApprovalCard): DesktopApprovals {
  return { state: 'read', pending: [card], code: null }
}

describe('T6-2 desktop approval keyboard dock + lease request wiring', () => {
  it('drives Space diff preview, Cmd+Enter single approval, Cmd+Shift+Enter lease, and Cmd+Backspace rejection through SessionActionDock', async () => {
    const onAnswerApproval = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))
    const container = mountElement(createElement(SessionActionDock, {
      approvals: approvalsOf(READONLY_CARD),
      onAnswerApproval,
    }))
    const dock = container.querySelector<HTMLElement>('[role="region"][aria-label="操作确认台"]')
    expect(dock).not.toBeNull()
    expect(dock?.getAttribute('data-lease-eligible')).toBe('true')

    act(() => {
      dock!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }))
    })
    expect(container.querySelector('[aria-label="经营影响预演对比"]')?.textContent).toContain('新关键词: acos')

    await act(async () => {
      dock!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }))
      await Promise.resolve()
    })
    expect(onAnswerApproval).toHaveBeenCalledWith(READONLY_CARD, 'allowed-once', undefined)

    await act(async () => {
      dock!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, shiftKey: true, bubbles: true }))
      await Promise.resolve()
    })
    expect(onAnswerApproval).toHaveBeenCalledWith(READONLY_CARD, 'allowed-once', undefined, true)
    expect(container.querySelector('[role="status"]')?.textContent).toContain('30 分钟')

    act(() => {
      dock!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', metaKey: true, bubbles: true }))
    })
    const input = container.querySelector<HTMLInputElement>('input[aria-label="驳回批注说明"]')
    expect(input).not.toBeNull()
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '关键词范围过大')
      input!.dispatchEvent(new Event('input', { bubbles: true }))
      dock!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', metaKey: true, bubbles: true }))
      await Promise.resolve()
    })
    expect(onAnswerApproval).toHaveBeenCalledWith(READONLY_CARD, 'rejected', undefined)
  })

  it('hides the 30m lease action on high-risk and tainted cards in SessionActionDock and ApprovalPendingCard', () => {
    const highRisk: DesktopApprovalCard = { ...READONLY_CARD, requestId: 'req-wr', toolName: 'mcp__kb_agent_qa__kb_ingest_propose' }
    const tainted: DesktopApprovalCard = { ...READONLY_CARD, requestId: 'req-taint', turnTainted: true }
    const onAnswerApproval = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))

    for (const card of [highRisk, tainted]) {
      const dockDom = mountElement(createElement(SessionActionDock, {
        approvals: approvalsOf(card),
        onAnswerApproval,
      }))
      const keyboardDock = dockDom.querySelector<HTMLElement>('[role="region"][aria-label="操作确认台"]')
      expect(keyboardDock).not.toBeNull()
      expect(keyboardDock?.getAttribute('data-lease-eligible')).toBe('false')
      expect(dockDom.querySelector('[data-action="approve-lease-30m"]')).toBeNull()
      const pendingDom = mountElement(createElement(ApprovalPendingCard, {
        card,
        onAnswer: vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' })),
      }))
      expect(pendingDom.querySelector('[data-action="approve-lease-30m"]')).toBeNull()
    }

    const taintedCard = mountElement(createElement(ApprovalPendingCard, {
      card: { ...READONLY_CARD, turnTainted: true },
      onAnswer: vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' })),
    }))
    expect(taintedCard.querySelector('[data-turn-tainted="true"]')).not.toBeNull()
  })

  it('routes ApprovalPendingCard Cmd+Shift+Enter to onAnswer with capabilityLease=true', async () => {
    const onAnswer = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))
    const container = mountElement(createElement(ApprovalPendingCard, {
      card: READONLY_CARD,
      matterRef: 'matter:1',
      workspaceRoot: '/work/de',
      onAnswer,
    }))
    const dock = container.querySelector<HTMLElement>('[role="region"][aria-label="操作确认台"]')
    expect(dock).not.toBeNull()
    await act(async () => {
      dock!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, shiftKey: true, bubbles: true }))
      await Promise.resolve()
    })
    expect(onAnswer).toHaveBeenCalledWith('req-ro', 'allowed-once', undefined, true)
  })
})
