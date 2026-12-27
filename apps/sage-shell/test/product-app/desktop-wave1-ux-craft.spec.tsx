/** @vitest-environment jsdom */
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ComposerExpertEntry } from '../../src/product/app/desktop/composer/composer-expert-picker.js'
import { ParameterField } from '../../src/product/app/desktop/composer/parameter-field.js'
import { ExpertsPage } from '../../src/product/app/desktop/experts/experts.js'
import { SearchPage } from '../../src/product/app/desktop/knowledge/monitor-and-search-pages.js'
import { AutomationPage } from '../../src/product/app/desktop/knowledge/observed-pages.js'
import { SessionActionDock } from '../../src/product/app/desktop/session/session-action-dock.js'
import { SessionHistoryBanner } from '../../src/product/app/desktop/session/session-history-banner.js'
import { ANCHOR_ENGAGE_PX, ANCHOR_RELEASE_PX, nextAnchorState } from '../../src/product/app/desktop/session/session-scroll.js'
import type { DesktopApprovals } from '../../src/product/app/desktop/session/session.js'
import { Modal } from '../../src/product/app/desktop/ui/dialog.js'
import { DesktopErrorBoundary } from '../../src/product/app/desktop/ui/error-boundary.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mount(element: ReturnType<typeof createElement>) {
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  act(() => { root.render(element) })
  cleanups.push(() => { act(() => root.unmount()); host.remove() })
  return { host, rerender: (next: ReturnType<typeof createElement>) => act(() => { root.render(next) }) }
}

const APPROVALS: DesktopApprovals = {
  state: 'read',
  pending: [{
    requestId: 'req-w1-1',
    toolName: 'bash',
    callId: 'call-1',
    reason: '执行高风险本机命令',
    withdrawable: false,
  }],
  lapsed: [],
  receipts: [],
  code: null,
}

describe('Wave 1 UI/UX craft & P0 closure regressions', () => {
  it('DesktopErrorBoundary catches render errors, isolates raw error message in tech detail, and recovers on reset', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let shouldCrash = true
    function Flaky(): ReturnType<typeof createElement> {
      if (shouldCrash) throw new Error('internal-crash-token-999')
      return createElement('div', { 'data-ok': 'true' }, '正常内容')
    }
    const { host } = mount(createElement(DesktopErrorBoundary, null, createElement(Flaky)))
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('界面遇到意外中断')
    expect(host.querySelector('[data-tech-detail="true"]')?.textContent).toContain('internal-crash-token-999')
    shouldCrash = false
    act(() => { host.querySelector<HTMLButtonElement>('button.primary-button')?.click() })
    expect(host.querySelector('[data-ok="true"]')?.textContent).toBe('正常内容')
    consoleSpy.mockRestore()
  })

  it('SessionActionDock renders visible Checkbox box, textual risk badge, expiry picker, and blocks same-tick double submit', async () => {
    let resolveAnswer!: (val: { ok: boolean; code: string | null; receiptState: 'accepted' }) => void
    const onAnswerApproval = vi.fn(() => new Promise<{ ok: boolean; code: string | null; receiptState: 'accepted' }>((r) => { resolveAnswer = r }))
    const { host } = mount(createElement(SessionActionDock, {
      approvals: APPROVALS,
      grantScopes: [{ scope: 'workspace', ref: 'de-shop', allowedOnce: false, expiresAt: null }],
      onAnswerApproval,
    }))
    expect(host.querySelector('.sg-checkbox-box')).not.toBeNull()
    expect(host.querySelector('.sg-approval-risk-group [data-risk-level]')).not.toBeNull()

    const checkbox = host.querySelector<HTMLInputElement>('[data-scope-disclosure="true"] input[type="checkbox"]')!
    const expirySelect = host.querySelector<HTMLSelectElement>('select[aria-label="授权有效期"]')!
    act(() => {
      checkbox.click()
      expirySelect.value = '24'
      expirySelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const allowBtn = host.querySelector<HTMLButtonElement>('button.primary-button')!
    // ADR-0723: high-risk tool (`bash`) stays disabled until sign-off checkbox is checked.
    expect(allowBtn.textContent).toBe('批准并执行')
    expect(allowBtn.disabled).toBe(true)
    act(() => { allowBtn.click() })
    expect(onAnswerApproval).toHaveBeenCalledTimes(0)

    const riskCheck = host.querySelector<HTMLInputElement>('.action-dock-risk-confirm input[type="checkbox"]')!
    expect(riskCheck).not.toBeNull()
    act(() => { riskCheck.click() })
    expect(allowBtn.disabled).toBe(false)
    act(() => {
      allowBtn.click()
      allowBtn.click()
    })
    expect(onAnswerApproval).toHaveBeenCalledTimes(1)
    const scopesArg = onAnswerApproval.mock.calls[0]?.[2] as readonly { expiresAt: string | null }[] | undefined
    expect(scopesArg?.[0]?.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u)
    await act(async () => { resolveAnswer({ ok: true, code: null, receiptState: 'accepted' }) })
  })

  it('nextAnchorState applies dual-threshold hysteresis (48px engage / 120px release)', () => {
    expect(ANCHOR_ENGAGE_PX).toBe(48)
    expect(ANCHOR_RELEASE_PX).toBe(120)
    expect(nextAnchorState(true, 100)).toBe(true)
    expect(nextAnchorState(true, 121)).toBe(false)
    expect(nextAnchorState(false, 90)).toBe(false)
    expect(nextAnchorState(false, 48)).toBe(true)
  })

  it('SessionHistoryBanner isolates in-flight fetches when matterRef changes', async () => {
    let resolveRuns!: (res: Response) => void
    const fetchMock = vi.fn(() => new Promise<Response>((r) => { resolveRuns = r }))
    vi.stubGlobal('fetch', fetchMock)
    const { host, rerender } = mount(createElement(SessionHistoryBanner, { matterRef: 'matter:a', turnsCount: 14 }))
    act(() => { host.querySelector<HTMLButtonElement>('button[aria-label="加载更早对话记录"]')?.click() })
    rerender(createElement(SessionHistoryBanner, { matterRef: 'matter:b', turnsCount: 14 }))
    await act(async () => {
      resolveRuns(new Response(JSON.stringify({
        state: 'read',
        runs: [{ runSeq: 1, startedAt: '2026-12-01T00:00:00Z', userPreview: '旧任务消息' }],
        hasMore: false,
      }), { status: 200 }))
      await Promise.resolve()
    })
    expect(host.querySelectorAll('.historical-turn')).toHaveLength(0)
  })

  it('ParameterField applies touch dead-zone, cancels on window blur, and commits valid draft on blur', () => {
    const onChange = vi.fn()
    const { host } = mount(createElement(ParameterField, { label: '阈值', value: 100, min: 0, max: 500, step: 2, onChange }))
    const field = host.querySelector<HTMLElement>('[role="spinbutton"]')!
    const down = Object.assign(new Event('pointerdown', { bubbles: true, cancelable: true }), { clientX: 200, button: 0, pointerId: 1, pointerType: 'touch' })
    const smallMove = Object.assign(new Event('pointermove', { bubbles: true, cancelable: true }), { clientX: 205, pointerId: 1, pointerType: 'touch' })
    const bigMove = Object.assign(new Event('pointermove', { bubbles: true, cancelable: true }), { clientX: 210, pointerId: 1, pointerType: 'touch' })
    act(() => { field.dispatchEvent(down); field.dispatchEvent(smallMove) })
    expect(onChange).not.toHaveBeenCalled()
    act(() => { field.dispatchEvent(bigMove) })
    // 10px - 8px touch deadzone = 2px * step(2) = +4 -> 104
    expect(onChange).toHaveBeenLastCalledWith(104)
    act(() => { window.dispatchEvent(new Event('blur')) })
    expect(onChange).toHaveBeenLastCalledWith(100)

    // Click without travel -> edit -> blur commits valid arithmetic expression
    const clickDown = Object.assign(new Event('pointerdown', { bubbles: true, cancelable: true }), { clientX: 200, button: 0, pointerId: 2, pointerType: 'mouse' })
    const clickUp = Object.assign(new Event('pointerup', { bubbles: true, cancelable: true }), { clientX: 200, button: 0, pointerId: 2, pointerType: 'mouse' })
    act(() => { field.dispatchEvent(clickDown); field.dispatchEvent(clickUp) })
    const input = host.querySelector<HTMLInputElement>('.parameter-field-input')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      input.focus()
      setter.call(input, '50 * 3')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { input.blur() })
    expect(onChange).toHaveBeenLastCalledWith(150)
  })

  it('ComposerExpertEntry preserves ArrowLeft cursor movement inside search input without closing menu', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ state: 'unavailable' }), { status: 200 })))
    function Harness() {
      const [open, setOpen] = useState(true)
      return createElement(ComposerExpertEntry, { current: null, onPick: () => {}, open, onOpenChange: setOpen })
    }
    const { host } = mount(createElement(Harness))
    const input = host.querySelector<HTMLInputElement>('#composer-expert-menu input')!
    expect(input).not.toBeNull()
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))
    })
    expect(host.querySelector('#composer-expert-menu')).not.toBeNull()
  })

  it('Modal traps Tab back inside the dialog when activeElement is outside', () => {
    const outside = document.createElement('button')
    outside.textContent = '外部按钮'
    document.body.append(outside)
    cleanups.push(() => outside.remove())
    const { host } = mount(createElement(Modal, { label: '测试弹窗', onClose: () => {} },
      createElement('button', { type: 'button' }, '弹窗按钮 A'),
      createElement('button', { type: 'button' }, '弹窗按钮 B'),
    ))
    outside.focus()
    expect(document.activeElement).toBe(outside)
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })) })
    expect(host.querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(true)
  })

  it('SearchPage supports ArrowDown + Enter selection across page and federated expert tabs', () => {
    const navigated: string[] = []
    const openedExperts: string[] = []
    const { host } = mount(createElement(SearchPage, {
      navigate: (p: string) => navigated.push(p),
      federated: { onOpenExpert: (id) => openedExperts.push(id) },
    }))
    const pageTab = host.querySelector<HTMLButtonElement>('button[role="tab"][aria-label="页面"]')!
    act(() => { pageTab.click() })
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="搜索查询"]')!
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    act(() => {
      setter.call(textarea, 'zj')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const hits = [...host.querySelectorAll<HTMLElement>('.search-page-hit')]
    expect(hits.length).toBeGreaterThan(1)
    act(() => { textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })) })
    expect(hits[1]?.getAttribute('aria-selected')).toBe('true')
    act(() => { hits[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(navigated.length).toBe(1)

    const expertTab = host.querySelector<HTMLButtonElement>('button[role="tab"][aria-label="专家"]')!
    act(() => { expertTab.click() })
    act(() => {
      setter.call(textarea, '运营')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const expertHits = [...host.querySelectorAll<HTMLElement>('[role="option"]')]
    expect(expertHits.length).toBeGreaterThan(0)
    act(() => { textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })) })
    expect(openedExperts.length).toBe(1)
  })

  it('ExpertsPage 清空搜索 resets query, kind, AND domain filter', () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ experts: [] }), { status: 200 })))
    const { host } = mount(createElement(ExpertsPage, {}))
    const domainSelect = host.querySelector<HTMLSelectElement>('select[aria-label="按经营域筛选"]')!
    const searchInput = host.querySelector<HTMLInputElement>('input[aria-label="搜索专家"]')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const secondOption = domainSelect.options[1]!.value
    act(() => {
      domainSelect.value = secondOption
      domainSelect.dispatchEvent(new Event('change', { bubbles: true }))
      setter.call(searchInput, '不存在的专家关键词ZZZ')
      searchInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const clearBtn = host.querySelector<HTMLButtonElement>('button[aria-label="清空搜索"]')!
    expect(clearBtn).not.toBeNull()
    act(() => { clearBtn.click() })
    expect(domainSelect.value).toBe('all')
    expect(searchInput.value).toBe('')
  })

  it('AutomationPage template selection prefills both name and instruction in instruction mode', () => {
    const { host } = mount(createElement(AutomationPage, { onBack: () => {} }))
    const tplTab = host.querySelector<HTMLButtonElement>('button[aria-label="自动化页签 模板"]')!
    act(() => { tplTab.click() })
    const pickBtn = host.querySelector<HTMLButtonElement>('button[aria-label^="选用自动化模板"]')!
    act(() => { pickBtn.click() })
    const nameInput = host.querySelector<HTMLInputElement>('input[aria-label="自动化名称"]')!
    const instrArea = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="运行指令内容"]')!
    expect(nameInput.value).toContain('巡检')
    expect(instrArea).not.toBeNull()
    expect(instrArea.value.length).toBeGreaterThan(10)
  })
})
