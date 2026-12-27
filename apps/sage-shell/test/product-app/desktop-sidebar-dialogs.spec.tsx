/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopPage } from '../../src/product/app/desktop/page.js'
import { classifyDesktopState, type DesktopBootstrapRead, type DesktopMatterList, type DesktopRead } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { desktopSessionPayload } from '../support/desktop-session-fixture.js'

/** GUI-04 S1: sidebar modal shells use the shared focus contract; two menu defects stay fixed. */

const cleanups: Array<() => void> = []
const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
const unavailablePreferences = { kind: 'unavailable' as const, code: null }
const inertPreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => unavailablePreferences,
  save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
}
const readablePreferences = {
  kind: 'read' as const,
  value: {
    requested: {
      theme: 'light' as const, language: 'zh' as const, density: 'follow' as const,
      fontStyle: 'sans' as const, contentWidth: 'standard' as const, terminalTheme: 'follow' as const,
      fileIcons: 'product' as const, iconAppearance: 'system' as const, style: 'sage' as const,
    },
    savedAt: '2026-12-06T00:00:00.000Z',
    effectiveTheme: 'light' as const,
  },
}
const readablePreferencesController: DevicePreferencesController = {
  snapshot: () => ({ read: readablePreferences, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => readablePreferences,
  save: async () => ({ outcome: 'saved', read: readablePreferences }),
}
const settle = async () => { await act(async () => { await Promise.resolve() }) }
const item = (id: string) => ({
  itemId: `matter:${id}`, matterRef: `matter:${id}`, title: `事项 ${id}`,
  partition: 'in-progress' as const, triggers: [], acceptanceCandidateCount: 0,
  lifecycle: 'active' as const, updatedAt: '2026-11-06T00:00:00.000Z',
  workspaceRef: 'workspace:one', workspaceTitle: '工作区一',
})
const matterList = (items: readonly unknown[]): DesktopMatterList => ({
  state: 'read', code: null, items: items as never,
  counts: { action: 0, inProgress: items.length, acceptance: 0 },
})

async function mount(list: DesktopMatterList = matterList([item('a')]), preferencesController: DevicePreferencesController = inertPreferencesController) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const readState = async (): Promise<DesktopRead> => classifyDesktopState({
    ...desktopSessionPayload(), matter: null, matterList: list,
  })
  await act(async () => {
    root.render(createElement(DesktopPage, { readState, readBootstrap: unavailableBootstrap, preferencesController }))
  })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  await settle()
  return container
}
const sidebar = (container: HTMLElement) => container.querySelector<HTMLElement>('.product-sidebar')
const button = (container: HTMLElement, label: string) =>
  [...(sidebar(container)?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    .find(node => node.getAttribute('aria-label') === label || node.textContent?.trim() === label) ?? null
const menuItem = (container: HTMLElement, text: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(node => node.textContent === text) ?? null
const panelButton = (_container: HTMLElement, text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('#sage-account-menu button')].find(node => node.textContent?.trim() === text) ?? null
const contextMenu = (node: HTMLElement | null) => {
  act(() => { node?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 })) })
}
const keydown = async (node: Element | null, key: string, shiftKey = false) => {
  const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
  await act(async () => { node?.dispatchEvent(event) })
  return event
}

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

describe('sidebar modal shells (GUI-04 S1)', () => {
  it('workspace remove success moves focus to the 工作区 section control', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'settled', kind: 'delete', workspaceId: 'workspace:one' })))
    const container = await mount()
    await act(async () => { button(container, '工作区 工作区一 操作')?.click() })
    await settle()
    await act(async () => { menuItem(container, '移除工作区')?.click() })
    await settle()
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('.sidebar-ws-dialog button')].find(node => node.textContent === '移除工作区')?.click() })
    await settle()
    await settle()
    expect(container.querySelector('.sidebar-ws-dialog')).toBeNull()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('工作区')
  })

  it('matter archive success moves focus to the 全部任务 section control', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'ok', status: { archived: [{ matterRef: 'matter:a', archivedAt: '2026-12-06T00:00:00.000Z', ground: 'completed' }], trail: [] } })))
    const container = await mount()
    const row = button(container, '事项 a')!
    contextMenu(row)
    await settle()
    await act(async () => { menuItem(container, '归档任务')?.click() })
    await settle()
    await act(async () => { [...container.querySelectorAll<HTMLButtonElement>('.sidebar-ws-dialog button')].find(node => node.textContent === '归档任务')?.click() })
    await settle()
    await settle()
    expect(container.querySelector('.sidebar-ws-dialog')).toBeNull()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('全部任务')
  })

  it('account panel is a menu and appearance is a disclosure (ADR-0714)', async () => {
    const container = await mount(matterList([item('a')]), readablePreferencesController)
    const opener = button(container, '账号与设置')!
    expect(opener.getAttribute('aria-haspopup')).toBe('menu')
    await act(async () => { opener.click() })
    await settle()
    const panel = document.querySelector<HTMLElement>('#sage-account-menu')!
    expect(panel.getAttribute('role')).toBe('menu')
    expect(panel.hasAttribute('aria-modal')).toBe(false)
    expect(panel.querySelector('[role="menuitem"]')).not.toBeNull()
    expect(panel.contains(document.activeElement)).toBe(true)
    const appearance = panelButton(container, '外观')!
    expect(appearance.getAttribute('aria-controls')).toBe('sage-account-appearance')
    await act(async () => { appearance.click() })
    await settle()
    expect(document.querySelector('#sage-account-appearance')?.getAttribute('role')).toBe('group')
  })

  it('account panel stays open on OS window blur (relatedTarget null) and closes on Tab-out', async () => {
    const container = await mount(matterList([item('a')]), readablePreferencesController)
    const opener = button(container, '账号与设置')!
    await act(async () => { opener.click() })
    await settle()
    expect(document.querySelector('#sage-account-menu')).not.toBeNull()
    await act(async () => {
      document.activeElement?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
    })
    await settle()
    expect(document.querySelector('#sage-account-menu')).not.toBeNull()
    await act(async () => {
      document.activeElement?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: button(container, '新任务') }))
    })
    await settle()
    expect(document.querySelector('#sage-account-menu')).toBeNull()
  })

  it('关于 Sage: focus enters the dialog and Escape returns to the account row', async () => {
    const container = await mount()
    const opener = button(container, '账号与设置')!
    await act(async () => { opener.click() })
    await settle()
    await act(async () => { panelButton(container, '关于 Sage')?.click() })
    await settle()
    const dialog = container.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="sage-about-title"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.contains(document.activeElement)).toBe(true)
    await keydown(document.activeElement, 'Escape')
    await settle()
    expect(container.querySelector('[role="dialog"][aria-labelledby="sage-about-title"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('workspace rename: focus enters, Shift+Tab wraps, and Escape returns to the workspace trigger', async () => {
    const container = await mount()
    const trigger = button(container, '工作区 工作区一 操作')!
    await act(async () => { trigger.click() })
    await settle()
    const rename = menuItem(container, '编辑工作区')!
    await act(async () => {
      rename.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      rename.click()
    })
    await settle()
    const dialog = container.querySelector<HTMLElement>('.sidebar-ws-dialog')!
    expect(dialog).not.toBeNull()
    const input = dialog.querySelector<HTMLInputElement>('input')!
    expect(document.activeElement).toBe(input)
    await keydown(input, 'Tab', true)
    expect(document.activeElement?.textContent).toContain('取消')
    await keydown(document.activeElement, 'Escape')
    await settle()
    expect(container.querySelector('.sidebar-ws-dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('workspace remove: focus starts on cancel, backdrop is inert, Escape returns to the trigger', async () => {
    const container = await mount()
    const trigger = button(container, '工作区 工作区一 操作')!
    await act(async () => { trigger.click() })
    await settle()
    await act(async () => { menuItem(container, '移除工作区')?.click() })
    await settle()
    const dialog = container.querySelector<HTMLElement>('.sidebar-ws-dialog')!
    expect(dialog.getAttribute('role')).toBe('alertdialog')
    expect(document.activeElement?.textContent).toContain('取消')
    const backdrop = dialog.parentElement!
    await act(async () => { backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(container.querySelector('.sidebar-ws-dialog')).not.toBeNull()
    await keydown(document.activeElement, 'Escape')
    await settle()
    expect(container.querySelector('.sidebar-ws-dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('matter rename: focus enters and Escape returns to the task row', async () => {
    const container = await mount()
    const row = button(container, '事项 a')!
    contextMenu(row)
    await settle()
    await act(async () => { menuItem(container, '重命名')?.click() })
    await settle()
    const dialog = container.querySelector<HTMLElement>('.sidebar-ws-dialog')!
    const input = dialog.querySelector<HTMLInputElement>('input')!
    expect(document.activeElement).toBe(input)
    await keydown(input, 'Escape')
    await settle()
    expect(container.querySelector('.sidebar-ws-dialog')).toBeNull()
    expect(document.activeElement).toBe(row)
  })

  it('matter archive: focus starts on cancel and Escape returns to the task row', async () => {
    const container = await mount()
    const row = button(container, '事项 a')!
    contextMenu(row)
    await settle()
    await act(async () => { menuItem(container, '归档任务')?.click() })
    await settle()
    const dialog = container.querySelector<HTMLElement>('.sidebar-ws-dialog')!
    expect(dialog.getAttribute('role')).toBe('alertdialog')
    expect(document.activeElement?.textContent).toContain('取消')
    await keydown(document.activeElement, 'Escape')
    await settle()
    expect(container.querySelector('.sidebar-ws-dialog')).toBeNull()
    expect(document.activeElement).toBe(row)
  })

  it('workspace menu: first item focused, arrows cycle, Escape restores the trigger', async () => {
    const container = await mount()
    const trigger = button(container, '工作区 工作区一 操作')!
    await act(async () => { trigger.click() })
    await settle()
    expect(document.activeElement?.textContent).toBe('编辑工作区')
    await keydown(document.activeElement, 'ArrowDown')
    expect(document.activeElement?.textContent).toBe('移除工作区')
    await keydown(document.activeElement, 'Escape')
    await settle()
    expect(container.querySelector('.sidebar-tree-ws-menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('matter menu: Shift+F10 opens, first item focused, Escape restores the row', async () => {
    const container = await mount()
    const row = button(container, '事项 a')!
    act(() => { row.focus() })
    await keydown(row, 'F10', true)
    await settle()
    expect(container.querySelector('.sidebar-tree-matter-menu')).not.toBeNull()
    expect(document.activeElement?.textContent).toBe('重命名')
    await keydown(document.activeElement, 'ArrowDown')
    expect(document.activeElement?.textContent).toBe('置顶任务')
    await keydown(document.activeElement, 'Escape')
    await settle()
    expect(container.querySelector('.sidebar-tree-matter-menu')).toBeNull()
    expect(document.activeElement).toBe(row)
  })

  it('appearance submenu does not intercept arrow keys on its selects', async () => {
    const container = await mount(matterList([item('a')]), readablePreferencesController)
    await act(async () => { button(container, '账号与设置')?.click() })
    await settle()
    await act(async () => { panelButton(container, '外观')?.click() })
    await settle()
    const select = document.querySelector<HTMLSelectElement>('#sage-account-appearance select')!
    expect(select).not.toBeNull()
    select.focus()
    const event = await keydown(select, 'ArrowDown')
    expect(event.defaultPrevented).toBe(false)
  })
})
