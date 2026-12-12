/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApprovalsSection } from '../../src/product/app/desktop/session/session-control-sections.js'
import { SessionActionDock, type SessionActionDockProps } from '../../src/product/app/desktop/session/session-action-dock.js'
import {
  SessionEstimatePanel,
  type EstimatePanelState,
  type SessionEstimatePanelProps,
} from '../../src/product/app/desktop/session/session-estimate-panel.js'
import type { DesktopApprovals, DesktopClarifications } from '../../src/product/app/desktop/session/session.js'

const mounted: Array<() => void> = []

afterEach(() => {
  mounted.splice(0).forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

function mountElement(element: ReturnType<typeof createElement>): HTMLElement {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  act(() => {
    root.render(element)
  })
  mounted.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return host
}

function visibleText(node: ParentNode): string {
  const clone = node.cloneNode(true) as HTMLElement
  for (const el of clone.querySelectorAll('[data-tech-detail]')) el.remove()
  return clone.textContent ?? ''
}

const ALL_ESTIMATE_STATES: readonly EstimatePanelState[] = [
  'selected-50',
  'pending-estimate',
  'checking',
  'estimated',
  'approved',
  'rejected-pending-estimate',
  'rejected-estimated',
  'rejected-direct',
  'unavailable',
  'unavailable-editing-scope',
]

const APPROVALS_ONE: DesktopApprovals = {
  state: 'read',
  pending: [{
    requestId: 'req-app-1',
    toolName: 'apply_patch',
    callId: 'call-9',
    reason: '更新 listing-us.csv 的合规字段',
    withdrawable: true,
  }],
  lapsed: [],
  receipts: [],
  code: null,
}

const CLARIFICATIONS_ONE: DesktopClarifications = {
  state: 'read',
  pending: [{
    requestId: 'req-clar-1',
    raisedAt: '2026-12-01T08:00:00Z',
    run: null,
    questions: [{
      questionId: 'q1',
      question: '先核对哪个站点？',
      header: '站点选择',
      detail: '支持多选或补充说明',
      options: [
        { label: '德国站', description: '优先合规' },
        { label: '美国站', description: '优先库存' },
      ],
      multiSelect: false,
      intentKind: null,
      approveLabel: '发送答案',
    }],
  }],
  code: null,
}

describe('CUX-05 SessionEstimatePanel & SessionActionDock', () => {
  it('renders all 9 EstimatePanelState variants cleanly and never fabricates 0 when unavailable', () => {
    for (const state of ALL_ESTIMATE_STATES) {
      const props: SessionEstimatePanelProps = {
        estimate: {
          state,
          scopeSummary: '最近 50 个在售商品',
          estimatedUsageLabel: state === 'estimated' || state === 'approved' || state === 'rejected-estimated' ? '约 1.2 元' : null,
          maxItems: 50,
          code: state === 'unavailable' ? 'billing-unavailable' : null,
        },
        ...(state === 'unavailable-editing-scope' ? { onEditScope: vi.fn() } : {}),
      }
      const dom = mountElement(createElement(SessionEstimatePanel, props))
      const card = dom.querySelector('[data-estimate-card="true"]')
      expect(card?.getAttribute('data-estimate-state')).toBe(state)
      if (state === 'unavailable') {
        expect(visibleText(dom)).toContain('暂不可用')
        expect(visibleText(dom)).not.toMatch(/\b0(?:\.00)?\b/u)
      }
    }

    const onEditScope = vi.fn()
    const editDom = mountElement(createElement(SessionEstimatePanel, {
      estimate: { state: 'unavailable-editing-scope', scopeSummary: '' },
      onEditScope,
    }))
    const input = editDom.querySelector<HTMLInputElement>('input[aria-label="调整范围说明"]')!
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      nativeSetter.call(input, '仅核对最近 20 个高退货商品')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => {
      editDom.querySelector<HTMLButtonElement>('button.primary-button')?.click()
    })
    expect(onEditScope).toHaveBeenCalledWith('仅核对最近 20 个高退货商品')
  })

  it('renders Frame 761:2 quota-exhausted guard with zero dead buttons when handlers omitted', () => {
    const readOnlyDom = mountElement(createElement(SessionEstimatePanel, {
      quota: { exhausted: true, code: 'quota-exhausted', techDetail: 'plan:pro' },
    }))
    const quotaCard = readOnlyDom.querySelector('[data-frame="761:2"]')
    expect(quotaCard?.getAttribute('data-estimate-variant')).toBe('quota-exhausted')
    expect(visibleText(readOnlyDom)).toContain('本月额度已用完')
    expect(readOnlyDom.querySelectorAll('button')).toHaveLength(0)

    const onOpenBilling = vi.fn()
    const onEditScope = vi.fn()
    const interactiveDom = mountElement(createElement(SessionEstimatePanel, {
      quota: { exhausted: true },
      onOpenBilling,
      onEditScope,
    }))
    const buttons = interactiveDom.querySelectorAll<HTMLButtonElement>('button')
    expect(buttons).toHaveLength(2)
    act(() => {
      buttons[0]?.click()
      buttons[1]?.click()
    })
    expect(onOpenBilling).toHaveBeenCalledTimes(1)
    expect(onEditScope).toHaveBeenCalledTimes(1)
  })

  it('enforces priority order quota -> approval -> clarification -> lapsed and 第 i / n 项 count', () => {
    const quotaFirst = mountElement(createElement(SessionActionDock, {
      quota: { exhausted: true },
      approvals: APPROVALS_ONE,
      clarifications: CLARIFICATIONS_ONE,
    }))
    expect(quotaFirst.querySelector('.sage-action-dock')?.getAttribute('data-dock-kind')).toBe('quota')

    const approvalSecond = mountElement(createElement(SessionActionDock, {
      quota: { exhausted: false },
      approvals: APPROVALS_ONE,
      clarifications: CLARIFICATIONS_ONE,
    }))
    expect(approvalSecond.querySelector('.sage-action-dock')?.getAttribute('data-dock-kind')).toBe('approval')
    expect(visibleText(approvalSecond)).toContain('第 1 / 2 项')

    const clarificationThird = mountElement(createElement(SessionActionDock, {
      approvals: { state: 'read', pending: [], lapsed: [], receipts: [], code: null },
      clarifications: CLARIFICATIONS_ONE,
    }))
    expect(clarificationThird.querySelector('.sage-action-dock')?.getAttribute('data-dock-kind')).toBe('clarification')
    expect(visibleText(clarificationThird)).toContain('第 1 / 1 项')

    const onAcknowledgeLapsed = vi.fn()
    const lapsedFourth = mountElement(createElement(SessionActionDock, {
      approvals: {
        state: 'read',
        pending: [],
        lapsed: [{ requestId: 'req-old', toolName: 'bash', callId: null, reason: null, withdrawable: false, lapse: 'stopped' }],
        receipts: [],
        code: null,
      },
      onAcknowledgeLapsed,
    }))
    expect(lapsedFourth.querySelector('.sage-action-dock')?.getAttribute('data-dock-kind')).toBe('lapsed')
    expect(visibleText(lapsedFourth)).toContain('这项请求已失效')
    const ackBtn = lapsedFourth.querySelector<HTMLButtonElement>('button.primary-button')!
    expect(ackBtn.textContent).toBe('知道了')
    act(() => {
      ackBtn.click()
    })
    expect(onAcknowledgeLapsed).toHaveBeenCalledTimes(1)
    expect(lapsedFourth.querySelector('.sage-action-dock')).toBeNull()
  })

  it('renders 3-line approval summary, keeps raw ids in tech detail, submits #scope, and blocks Escape', async () => {
    const onAnswerApproval = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))
    const parentSpy = vi.fn()
    const wrapper = mountElement(createElement('div', { onKeyDown: parentSpy },
      createElement(SessionActionDock, {
        approvals: APPROVALS_ONE,
        workspaceRoot: '/work/de-shop',
        grantScopes: [{ scope: 'workspace', ref: 'de-shop', allowedOnce: false, expiresAt: null }],
        estimate: { state: 'estimated', scopeSummary: '修改 1 个文件', estimatedUsageLabel: '约 0.2 元' },
        onAnswerApproval,
      } satisfies SessionActionDockProps),
    ))

    const text = visibleText(wrapper)
    expect(text).toContain('将要做什么：')
    expect(text).toContain('修改文件')
    expect(text).toContain('影响范围：')
    expect(text).toContain('de-shop')
    expect(text).toContain('预计影响：')
    expect(text).not.toContain('apply_patch')
    expect(text).not.toContain('req-app-1')
    expect(wrapper.querySelector('[data-tech-detail="true"]')?.textContent).toContain('apply_patch')
    expect(wrapper.querySelector('[data-tech-detail="true"]')?.textContent).toContain('req-app-1')

    const scopeCheckbox = wrapper.querySelector<HTMLInputElement>('[data-scope-disclosure="true"] input[type="checkbox"]')!
    act(() => {
      scopeCheckbox.click()
    })
    await act(async () => {
      wrapper.querySelector<HTMLButtonElement>('button.primary-button')?.click()
    })
    expect(onAnswerApproval).toHaveBeenCalledWith(
      APPROVALS_ONE.pending[0],
      'allowed-once',
      [{ scope: 'workspace', ref: 'de-shop', allowedOnce: false, expiresAt: null }],
    )

    const dock = wrapper.querySelector<HTMLElement>('.sage-action-dock')!
    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    act(() => {
      dock.dispatchEvent(escEvent)
    })
    expect(escEvent.defaultPrevented).toBe(true)
    expect(parentSpy).not.toHaveBeenCalled()
    expect(wrapper.querySelector('.sage-action-dock')).not.toBeNull()
  })

  it('keeps warning diagnostics and pending actions without exposing codes or inventing waits', async () => {
    const partialWarning = 'lapsed-item-malformed,receipts-malformed'
    const onAnswerApproval = vi.fn(async () => ({ ok: true, code: null, receiptState: 'unknown' }))
    const approvals = { ...APPROVALS_ONE, partialWarning }
    const dom = mountElement(createElement(SessionActionDock, { approvals, onAnswerApproval }))
    const warning = dom.querySelector('[data-approval-warning]')!
    expect(warning.getAttribute('data-approval-warning')).toBe(partialWarning)
    expect(warning.textContent).toBe('部分确认记录暂时无法显示。当前可处理的请求仍保留。')
    expect(visibleText(dom)).not.toContain(partialWarning)
    expect([...dom.querySelectorAll('.control-actions > button')].map(el => el.textContent)).toEqual(['允许这一次', '不允许'])
    await act(async () => { dom.querySelector<HTMLButtonElement>('button.primary-button')!.click() })
    expect(onAnswerApproval).toHaveBeenCalledWith(APPROVALS_ONE.pending[0], 'allowed-once', undefined)
    expect(dom.textContent).toContain('未知')

    const standalone = { ...approvals, pending: [] }
    const history = mountElement(createElement(ApprovalsSection, { approvals: standalone }))
    expect(history.querySelector('[data-approval-warning]')?.textContent).toBe('部分确认记录暂时无法显示。')
    expect(history.querySelector('[data-approval-warning]')?.getAttribute('data-approval-warning')).toBe(partialWarning)
    expect(history.querySelectorAll('button')).toHaveLength(0)
    expect(mountElement(createElement(SessionActionDock, { approvals: standalone })).querySelector('.sage-action-dock')).toBeNull()
    const noWarning = mountElement(createElement(SessionActionDock, { approvals: APPROVALS_ONE }))
    expect(noWarning.querySelector('[data-approval-warning]')).toBeNull()
    const legacyPending = mountElement(createElement(ApprovalsSection, { approvals }))
    expect(legacyPending.querySelector('[data-approval-warning]')?.textContent).toBe(warning.textContent)
  })

  it('handles lettered clarification options, primary CTA, optional skip, and display-only zero dead buttons', async () => {
    const readOnlyApproval = mountElement(createElement(SessionActionDock, { approvals: APPROVALS_ONE }))
    expect(readOnlyApproval.querySelectorAll('button')).toHaveLength(0)

    const onAnswerClarification = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))
    const onSkipClarification = vi.fn()
    const dom = mountElement(createElement(SessionActionDock, {
      clarifications: CLARIFICATIONS_ONE,
      canSkipClarification: true,
      onAnswerClarification,
      onSkipClarification,
    }))

    const badges = [...dom.querySelectorAll('.clarification-badge')].map((el) => el.textContent)
    expect(badges).toEqual(['A', 'B'])
    const submitBtn = dom.querySelector<HTMLButtonElement>('button.primary-button')!
    expect(submitBtn.disabled).toBe(true)

    act(() => {
      dom.querySelector<HTMLButtonElement>('button.clarification-option')?.click()
    })
    expect(submitBtn.disabled).toBe(false)
    await act(async () => {
      submitBtn.click()
    })
    expect(onAnswerClarification).toHaveBeenCalledWith(CLARIFICATIONS_ONE.pending[0], [{
      questionId: 'q1',
      selected: ['德国站'],
    }])

    const skipBtn = [...dom.querySelectorAll<HTMLButtonElement>('button.text-button')].find((btn) => btn.textContent === '跳过')!
    expect(skipBtn).toBeDefined()
    await act(async () => {
      skipBtn.click()
    })
    expect(onSkipClarification).toHaveBeenCalledTimes(1)
  })
})

describe('A07c (T-W3-03) — single write approval is separate from knowledge-scope expansion', () => {
  it('renders the knowledge expansion unchecked by default and toggles it independently', () => {
    const approvals: DesktopApprovals = {
      state: 'read',
      pending: [{
        requestId: 'req-write-1',
        toolName: 'mcp__amazon-seller__update_listing',
        callId: 'call-write-1',
        reason: '更新 listing 标题',
        withdrawable: true,
      }],
      lapsed: [],
      receipts: [],
      code: null,
    }
    const dom = mountElement(createElement(SessionActionDock, {
      approvals,
      onAnswerApproval: vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' })),
    }))
    expect(dom.textContent).toContain('本次仅批准这一次写入')
    const scope = dom.querySelector('[data-knowledge-scope-expanded]')
    expect(scope).not.toBeNull()
    expect(scope!.getAttribute('data-knowledge-scope-expanded')).toBe('false')
    expect(scope!.textContent).toContain('默认不勾选')
    const checkbox = scope!.querySelector<HTMLInputElement>('input[type="checkbox"]')
    expect(checkbox).not.toBeNull()
    expect(checkbox!.checked).toBe(false)
    act(() => { checkbox!.click() })
    expect(scope!.getAttribute('data-knowledge-scope-expanded')).toBe('true')
  })
})
