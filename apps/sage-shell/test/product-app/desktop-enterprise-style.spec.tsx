/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'

/** B5 (ADR-0438 D6/D5): the enterprise panes and the style-matrix note.
 *
 *  The product has no organisation domain — the only "member" concept is a task group's members,
 *  which is grouping, not staffing. These specs pin that the four enterprise panes stay empty and
 *  say why, because a fabricated member table is the most expensive kind of fake (it implies
 *  permissions and quota that do not exist). */

const cleanups: Array<() => void> = []
const unavailable = { kind: 'unavailable' as const, code: null }
const inertController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailable, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailable,
  save: async () => ({ outcome: 'refused', read: unavailable }),
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

function mount() {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(DesktopSettingsView, { controller: inertController })) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}
const button = (container: HTMLElement, label: string) => {
  const found = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(found, `button ${label}`).not.toBeNull()
  return found!
}
const click = async (node: HTMLElement) => { await act(async () => { node.click() }) }

describe('enterprise panes (frames 75-78)', () => {
  it('renders the four enterprise panes as an empty, explicitly-unwired surface', async () => {
    const container = mount()
    await click(button(container, '设置项 企业管理'))
    for (const [tabLabel, title] of [['成员与角色', '成员与部门'], ['额度分配', '额度'], ['策略与审计', '策略与审计'], ['离职交接', '办理离职']] as const) {
      const tab = [...container.querySelectorAll<HTMLButtonElement>('[role="tablist"][aria-label="企业管理分类"] [role="tab"]')]
        .find((el) => el.textContent?.trim() === tabLabel)!
      expect(tab, `tab ${tabLabel}`).toBeDefined()
      await click(tab)
      const pane = container.querySelector(`section[aria-label="${title}"]`)
      expect(pane, title).not.toBeNull()
      expect(pane?.querySelector('[data-feature-gate-id="enterprise.admin-panes"]')).not.toBeNull()
      expect(pane?.textContent).toContain('后续版本开放')
    }
  })

  it('names what each enterprise pane is missing rather than showing placeholder rows', async () => {
    const container = mount()
    await click(button(container, '设置项 企业管理'))
    const tab = [...container.querySelectorAll<HTMLButtonElement>('[role="tablist"][aria-label="企业管理分类"] [role="tab"]')]
      .find((el) => el.textContent?.trim() === '成员与角色')!
    await click(tab)
    const pane = container.querySelector('section[aria-label="成员与部门"]')!
    expect(pane.textContent).toContain('管理团队成员')
    // No fabricated member rows: the only list is the "what this page needs" card.
    expect(pane.querySelectorAll('[aria-label="成员与部门 成员列表"]')).toHaveLength(0)
  })

  it('says the admin-only gate is also unbuilt instead of pretending to hide', async () => {
    const container = mount()
    await click(button(container, '设置项 企业管理'))
    const tab = [...container.querySelectorAll<HTMLButtonElement>('[role="tablist"][aria-label="企业管理分类"] [role="tab"]')]
      .find((el) => el.textContent?.trim() === '额度分配')!
    await click(tab)
    expect(container.querySelector('section[aria-label="额度"]')?.textContent).toContain('按部门或成员分配每月使用额度')
  })
})

describe('style matrix note (frames 80-81)', () => {
  it('maps the Figma matrix onto the shipped style preference instead of claiming it is absent', async () => {
    const container = mount()
    await click(button(container, '设置项 外观与语言'))
    const note = container.querySelector('[aria-label="风格矩阵说明"]')
    expect(note).not.toBeNull()
    // BR-40: the note names the five cards and the separate appearance mode; it must not
    // contradict the live card selector.
    expect(note?.textContent).toContain('五种预置风格')
    expect(note?.textContent).toContain('明暗由「外观模式」独立控制')
    expect(note?.textContent).toContain('参数组合继续独立可调')
    expect(note?.textContent).not.toContain('尚未接入')
    expect(note?.textContent).not.toContain('本轮不实现')
    // No preset selector was added inside the note: it stays a read-only explanation.
    expect(note?.querySelectorAll('select, button')).toHaveLength(0)
  })
})
