/** @vitest-environment jsdom */
/**
 * T-W1-02 (ADR-0653 D2 / Stitch 68): the settings directory slide-out drawer.
 *
 * What must hold: above 1024px the wrapper adds no chrome and the nav renders inline; below it
 * the trigger opens a dialog-labelled panel, Escape closes it and returns focus, and the scrim
 * closes it too. The breakpoint itself lives in CSS, so these tests assert the *state machine*,
 * not the computed layout — the layout half is the `@media (max-width: 1024px)` block.
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { SettingsNavDrawer } from '../../src/product/app/desktop/settings/settings-nav-drawer.js'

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

function mount(ui: Parameters<typeof createElement>[0], props: Record<string, unknown>): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(ui, props)) })
  cleanups.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

const node = (text: string) => createElement('p', null, text)

describe('SettingsNavDrawer：1024px 滑出设置目录', () => {
  it('初始为关闭态，导航内容仍然渲染（CSS 控制显隐，JS 不卸载）', () => {
    const container = mount(SettingsNavDrawer, { currentLabel: '外观与语言', children: node('个人资料') })
    expect(container.querySelector('.settings-nav-panel')?.getAttribute('data-drawer')).toBe('closed')
    expect(container.textContent).toContain('个人资料')
    expect(container.querySelector('.settings-nav-scrim')).toBeNull()
    expect(container.querySelector('.settings-nav-close')).toBeNull()
  })

  it('触发按钮显示当前 pane 名，并声明 aria-expanded=false', () => {
    const container = mount(SettingsNavDrawer, { currentLabel: '外观与语言', children: node('x') })
    const trigger = container.querySelector('.settings-nav-trigger')
    expect(trigger?.getAttribute('aria-expanded')).toBe('false')
    expect(trigger?.getAttribute('aria-controls')).toBe('settings-nav-panel')
    expect(trigger?.textContent).toContain('设置目录')
    expect(trigger?.textContent).toContain('外观与语言')
  })

  it('点击触发按钮打开抽屉：data-drawer=open + role=dialog + aria-modal + 遮罩', () => {
    const container = mount(SettingsNavDrawer, { currentLabel: '外观与语言', children: node('x') })
    act(() => { (container.querySelector('.settings-nav-trigger') as HTMLButtonElement).click() })
    const panel = container.querySelector('.settings-nav-panel')
    expect(panel?.getAttribute('data-drawer')).toBe('open')
    expect(panel?.getAttribute('role')).toBe('dialog')
    expect(panel?.getAttribute('aria-modal')).toBe('true')
    expect(panel?.getAttribute('aria-label')).toBe('设置目录')
    expect(container.querySelector('.settings-nav-scrim')).not.toBeNull()
    expect(container.querySelector('.settings-nav-trigger')?.getAttribute('aria-expanded')).toBe('true')
  })

  it('Escape 关闭抽屉并把焦点还给触发按钮', () => {
    const container = mount(SettingsNavDrawer, { currentLabel: '外观与语言', children: node('x') })
    const trigger = container.querySelector('.settings-nav-trigger') as HTMLButtonElement
    act(() => { trigger.click() })
    expect(container.querySelector('.settings-nav-panel')?.getAttribute('data-drawer')).toBe('open')
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(container.querySelector('.settings-nav-panel')?.getAttribute('data-drawer')).toBe('closed')
    expect(document.activeElement).toBe(trigger)
  })

  it('关闭态不响应 Escape（不产生副作用）', () => {
    const container = mount(SettingsNavDrawer, { currentLabel: '外观与语言', children: node('x') })
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(container.querySelector('.settings-nav-panel')?.getAttribute('data-drawer')).toBe('closed')
  })

  it('点遮罩关闭抽屉', () => {
    const container = mount(SettingsNavDrawer, { currentLabel: '外观与语言', children: node('x') })
    act(() => { (container.querySelector('.settings-nav-trigger') as HTMLButtonElement).click() })
    act(() => { (container.querySelector('.settings-nav-scrim') as HTMLElement).click() })
    expect(container.querySelector('.settings-nav-panel')?.getAttribute('data-drawer')).toBe('closed')
  })

  it('「关闭」按钮关闭抽屉并归还焦点', () => {
    const container = mount(SettingsNavDrawer, { currentLabel: '外观与语言', children: node('x') })
    const trigger = container.querySelector('.settings-nav-trigger') as HTMLButtonElement
    act(() => { trigger.click() })
    const close = container.querySelector('.settings-nav-close') as HTMLButtonElement
    expect(close.getAttribute('aria-label')).toBe('关闭设置目录')
    act(() => { close.click() })
    expect(container.querySelector('.settings-nav-panel')?.getAttribute('data-drawer')).toBe('closed')
    expect(document.activeElement).toBe(trigger)
  })

  it('打开态以外不声明 dialog 角色（避免读屏误报模态）', () => {
    const container = mount(SettingsNavDrawer, { currentLabel: '设置', children: node('x') })
    const panel = container.querySelector('.settings-nav-panel')
    expect(panel?.getAttribute('role')).toBeNull()
    expect(panel?.getAttribute('aria-modal')).toBeNull()
  })
})
