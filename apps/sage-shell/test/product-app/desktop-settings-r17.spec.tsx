/** @vitest-environment jsdom */
/** R17-A (wave 1, QDR.P06): the settings shell — observed navigation (search / back / entries)
 *  over the reproduced panes. Structure rows carry the observed labels verbatim and the honest
 *  未接线 state; the profile pane keeps only real identity facts and the real login/logout act. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'

const originalActEnvironment = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const cleanups: Array<() => void> = []

beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true })

afterEach(() => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    cleanup()
    cleanup = cleanups.pop()
  }
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
})

const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}

function mount(node: React.ReactElement) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return { container }
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find(item =>
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label)
  expect(found, `button: ${label}`).toBeDefined()
  return found!
}

function click(element: HTMLElement): void {
  act(() => { element.click() })
}

function search(container: HTMLElement, value: string): void {
  const input = container.querySelector<HTMLInputElement>('input[aria-label="搜索设置"]')!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}

describe('R17-A: the settings shell (QDR.P06)', () => {
  it('lands on the appearance pane with the observed navigation around it', () => {
    const { container } = mount(createElement(DesktopSettingsView, { controller: inertController }))
    expect(container.querySelector('.settings-appearance h2')?.textContent).toBe('外观与显示')
    const nav = container.querySelector('[aria-label="设置导航"]')!
    for (const label of ['设置项 个人资料', '设置项 用量与账单', '设置项 快捷键', '设置项 外观与语言', '设置项 模型', '设置项 工具目录', '设置项 企业管理']) {
      expect(button(container, label), label).toBeDefined()
    }
    expect(button(container, '设置项 外观与语言').getAttribute('aria-current')).toBe('page')
    expect(nav.textContent).toContain('搜索设置')
    expect(container.querySelector('[aria-label="设置项 扩展管理"]')).toBeNull()
  })

  it('renders the 工具目录 pane honestly without any 扩展 nav entry (Wave M2)', () => {
    const { container } = mount(createElement(DesktopSettingsView, { controller: inertController, onNavigatePage: vi.fn() }))
    click(button(container, '设置项 工具目录'))
    const pane = container.querySelector('[aria-label="工具目录"]')!
    expect(pane.querySelector('h2')?.textContent).toBe('工具目录')
    expect(pane.textContent).toContain('还没加载到工具目录')
    expect(pane.querySelectorAll('select, input')).toHaveLength(0)
  })

  it('no longer offers the seven Figma-absent panes (ADR-0474)', () => {
    const { container } = mount(createElement(DesktopSettingsView, { controller: inertController }))
    for (const label of ['常规', '任务监控', '语音', '工作区索引', '连接', '已归档', '审计与账本']) {
      expect(container.querySelector(`[aria-label="设置项 ${label}"]`), label).toBeNull()
    }
  })

  it('keeps the profile pane on real identity facts and the real login/logout act', () => {
    const onAction = vi.fn()
    const { container } = mount(createElement(DesktopSettingsView, {
      controller: inertController,
      account: { auth: 'signed-in', busy: false, onAction },
    }))
    click(button(container, '设置项 个人资料'))
    const pane = container.querySelector('[aria-label="个人资料"]')!
    expect(pane.textContent).toContain('已登录')
    expect(pane.textContent).toContain('不会显示密码或密钥')
    expect(pane.querySelector('[data-feature-gate-id="billing.cloud-quota"]')).not.toBeNull()
    expect(pane.textContent).toContain('当前版本尚未连接云端商业账户服务')
    click(button(container, '退出登录'))
    expect(onAction).toHaveBeenCalledWith('logout')

    const signedOut = mount(createElement(DesktopSettingsView, {
      controller: inertController,
      account: { auth: 'signed-out', busy: false, onAction },
    }))
    click(button(signedOut.container, '设置项 个人资料'))
    click(button(signedOut.container, '登录'))
    expect(onAction).toHaveBeenCalledWith('login')
    // A display-only consumer gets no account control at all.
    const readOnly = mount(createElement(DesktopSettingsView, { controller: inertController }))
    click(button(readOnly.container, '设置项 个人资料'))
    expect(readOnly.container.querySelector('[aria-label="退出登录"]')).toBeNull()
    expect(readOnly.container.querySelector('[aria-label="登录"]')).toBeNull()
  })

  it('filters the entries by the search box and restores with 清空搜索', () => {
    const { container } = mount(createElement(DesktopSettingsView, { controller: inertController }))
    search(container, '外观')
    expect(container.querySelector('[aria-label="设置项 外观与语言"]')).not.toBeNull()
    expect(container.querySelector('[aria-label="设置项 快捷键"]')).toBeNull()
    search(container, 'sanbao-fixture-no-match')
    expect(container.querySelector('[aria-label="设置导航"]')!.textContent).toContain('没有匹配的设置项')
    click(button(container, '清空搜索'))
    expect(container.querySelector('[aria-label="设置项 快捷键"]')).not.toBeNull()
  })

  it('routes 返回应用 through the provided back navigation', () => {
    const onBack = vi.fn()
    const { container } = mount(createElement(DesktopSettingsView, { controller: inertController, onBack }))
    click(button(container, '返回应用'))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  // Wave M2 (ADR-0693 / Stitch 68): strictly 12 visible entries in 3 groups, with 企业管理
  // consolidated into one item backed by four segmented tabs.
  it('renders the 12-entry grouped settings navigation and opens the supplemental panes', () => {
    const { container } = mount(createElement(DesktopSettingsView, { controller: inertController }))
    const nav = container.querySelector('[aria-label="设置导航"]')!
    expect(nav.querySelectorAll('li button')).toHaveLength(12)
    for (const group of ['个人与外观', '能力与安全', '系统与支持']) {
      expect(nav.textContent).toContain(group)
    }
    search(container, '崩溃')
    expect(container.querySelector('[aria-label="设置项 帮助与诊断"]')).not.toBeNull()
    search(container, '')
    expect(nav.textContent).not.toContain('归档管理')
    expect(nav.querySelector('details.settings-nav-fold')).toBeNull()
    click(button(container, '设置项 企业管理'))
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('.enterprise-tabs [role="tab"]')]
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(['策略与审计', '成员与角色', '额度分配', '离职交接'])
    click(tabs.find((tab) => tab.textContent?.trim() === '成员与角色')!)
    expect(container.querySelector('section[aria-label="成员与部门"]')).not.toBeNull()
    click(button(container, '设置项 安全'))
    const security = container.querySelector('[aria-label="安全"]')!
    expect(security.querySelector('h2')?.textContent).toBe('安全')
    expect(security.textContent).toContain('敏感信息检查')
    expect(security.textContent).toContain('已默认开启')

    // B4-02 (ADR-0442 Q3-04): the 移动端 entry is gone with its page — the product has no
    // mobile client, so the pane had no fact to show. The navigation must not offer it.
    expect(container.querySelector('[aria-label="设置项 移动端"]')).toBeNull()
  })
})
