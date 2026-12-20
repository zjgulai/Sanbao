/** @vitest-environment jsdom */
/** R17-C (wave C, QDR.P06): the 快捷键 page — observed structure verbatim, the REAL local
 *  shortcut search (QB18-01/02), the modal shell (QB18-04 / QB19-02) and the device-persisted
 *  custom binding. ADR-0474 deleted the 语音 page and its voice shortcut rows; the shortcuts
 *  stay local and save through `saveShortcuts` (POST /.sage/settings, shortcuts family). */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GENERAL_SETTINGS_DEFAULTS } from '../../src/appservice/contracts.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import type { SettingsController, SettingsRead } from '../../src/product/app/desktop/settings/settings-controller.js'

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

function mount(options: {
  readonly settings?: SettingsController
  readonly onNavigatePage?: (page: '扩展' | '工作区' | '运行模式') => void
} = {}) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(DesktopSettingsView, {
      controller: inertController,
      ...(options.settings === undefined ? {} : { settings: options.settings }),
      ...(options.onNavigatePage === undefined ? {} : { onNavigatePage: options.onNavigatePage }),
    }))
  })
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

function typeInto(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}

describe('R17-C: the shortcuts page (QDR.P06.settings.shortcuts)', () => {
  it('reproduces the four observed groups and filters over command or description', () => {
    const { container } = mount()
    click(button(container, '设置项 快捷键'))
    const pane = container.querySelector('[aria-label="快捷键"]')!
    // BR-41 / frame 675:2: four groups / fifteen rows from the billing-accounts prototype.
    for (const group of ['全局', '输入框', '任务', '收件']) {
      expect(pane.querySelector(`[aria-label="${group}"]`), group).not.toBeNull()
    }
    expect(pane.querySelectorAll('.settings-observed-row')).toHaveLength(15)
    expect(pane.textContent).toContain('共 15 条常用操作（只读）。')
    expect(pane.textContent).toContain('发送任务')
    expect(pane.querySelectorAll('.sg-kbd').length).toBeGreaterThan(15)

    // The real local search narrows to the matching rows.
    const search = pane.querySelector<HTMLInputElement>('input[aria-label="搜索快捷键"]')!
    typeInto(search, '关闭浮层')
    expect(pane.querySelectorAll('.settings-observed-row')).toHaveLength(1)
    expect(pane.textContent).toContain('关闭当前浮层或抽屉。')

    // The no-match copy and the clear-restores behaviour (QB18-02).
    typeInto(search, 'sanbao-fixture-no-match')
    expect(pane.querySelectorAll('.settings-observed-row')).toHaveLength(0)
    expect(pane.textContent).toContain('没有找到包含“sanbao-fixture-no-match”的命令、说明或组合键。')
    click(button(pane, '清空搜索'))
    expect(pane.querySelectorAll('.settings-observed-row')).toHaveLength(15)
  })

  it('opens the observed edit-modal shell from a pencil and cancels back', () => {
    const { container } = mount()
    click(button(container, '设置项 快捷键'))
    const pane = container.querySelector('[aria-label="快捷键"]')!
    // The 发送任务 row has no pencil; its observed interaction is the combo menu.
    expect(Array.from(pane.querySelectorAll('button')).some(item => item.getAttribute('aria-label') === '修改 发送任务 快捷键')).toBe(false)
    click(button(pane, '修改 打开设置 快捷键'))
    const modal = container.querySelector('[role="dialog"]')!
    expect(modal.getAttribute('aria-label')).toBe('修改“打开设置”快捷键')
    expect(modal.textContent).toContain('按下包含 ⌘/Ctrl、⌃ 或 Option/Alt 的新组合键。Escape 可取消修改。')
    expect(modal.textContent).toContain('当前为只读模式，不能录制或修改快捷键')
    expect(button(modal as HTMLElement, '按下新快捷键').disabled).toBe(true)
    expect(button(modal as HTMLElement, '保存快捷键').disabled).toBe(true)
    click(button(modal as HTMLElement, '取消修改'))
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('opens the 发送任务 combobox menu with Enter and ⌘ Enter and closes on Escape restoring Enter (QDR.P06.settings.shortcuts.send-menu.open)', () => {
    const { container } = mount()
    click(button(container, '设置项 快捷键'))
    const pane = container.querySelector('[aria-label="快捷键"]')!
    const trigger = pane.querySelector<HTMLButtonElement>('#settings-shortcuts-send-trigger')!
    expect(trigger).not.toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(trigger.textContent).toContain('Enter')

    click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const listbox = pane.querySelector<HTMLElement>('#settings-shortcuts-send-options[role="listbox"]')!
    expect(listbox).not.toBeNull()
    const options = Array.from(listbox.querySelectorAll<HTMLButtonElement>('[role="option"]'))
    expect(options.map((item) => item.querySelector('span')?.textContent?.trim())).toEqual(['Enter', '⌘ Enter'])
    expect(options[0]!.getAttribute('aria-selected')).toBe('true')
    expect(options[1]!.getAttribute('aria-selected')).toBe('false')

    act(() => {
      listbox.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(pane.querySelector('#settings-shortcuts-send-options')).toBeNull()
    expect(trigger.textContent).toContain('Enter')
  })

  it('does not offer editing for a command with no dispatcher', () => {
    const { container } = mount({
      settings: {
        snapshot: () => ({ read: { kind: 'read', value: { general: GENERAL_SETTINGS_DEFAULTS, shortcuts: { bindings: [] } }, savedAt: null }, saving: false, lastSave: 'idle' }),
        subscribe: () => () => undefined,
        refresh: async () => ({ kind: 'read', value: { general: GENERAL_SETTINGS_DEFAULTS, shortcuts: { bindings: [] } }, savedAt: null }),
        saveShortcuts: async () => ({ outcome: 'saved' as const, read: { kind: 'read', value: { general: GENERAL_SETTINGS_DEFAULTS, shortcuts: { bindings: [] } }, savedAt: null } }),
      },
    })
    click(button(container, '设置项 快捷键'))
    const pane = container.querySelector('[aria-label="快捷键"]')!
    expect(Array.from(pane.querySelectorAll('button')).some(item => item.getAttribute('aria-label') === '修改 换行 快捷键')).toBe(false)
    expect(Array.from(pane.querySelectorAll('button')).some(item => item.getAttribute('aria-label') === '修改 从当前消息分叉 快捷键')).toBe(false)
    expect(pane.textContent).toContain('默认')
  })

  it('keeps the previous binding when the save is refused as a conflict', async () => {
    const read: SettingsRead = {
      kind: 'read',
      value: { general: GENERAL_SETTINGS_DEFAULTS, shortcuts: { bindings: [] } },
      savedAt: '2026-10-28T00:00:00.000Z',
    }
    const saveShortcuts = vi.fn(async () => ({ outcome: 'refused' as const, read }))
    const controller: SettingsController = {
      snapshot: () => ({ read, saving: false, lastSave: 'idle' }),
      subscribe: () => () => undefined,
      refresh: vi.fn(async () => read),
      saveShortcuts,
    }
    const { container } = mount({ settings: controller })
    click(button(container, '设置项 快捷键'))
    const pane = container.querySelector('[aria-label="快捷键"]')!
    click(button(pane as HTMLElement, '修改 打开设置 快捷键'))
    const modal = container.querySelector('[role="dialog"]')!
    const content = modal.querySelector('.settings-modal-content') ?? modal
    act(() => {
      content.dispatchEvent(new KeyboardEvent('keydown', { key: ',', metaKey: true, bubbles: true }))
    })
    click(button(modal as HTMLElement, '保存快捷键'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(saveShortcuts).toHaveBeenCalledTimes(1)
    expect(pane.textContent).toContain('已自定义 0 条')
    expect(pane.textContent).toContain('没保存成功：这个按键已经绑给别的命令了')
  })

  it('does not record a key while an IME composition is active', () => {
    const read: SettingsRead = {
      kind: 'read',
      value: { general: GENERAL_SETTINGS_DEFAULTS, shortcuts: { bindings: [] } },
      savedAt: '2026-10-28T00:00:00.000Z',
    }
    const controller: SettingsController = {
      snapshot: () => ({ read, saving: false, lastSave: 'idle' }),
      subscribe: () => () => undefined,
      refresh: vi.fn(async () => read),
      saveShortcuts: vi.fn(async () => ({ outcome: 'saved' as const, read })),
    }
    const { container } = mount({ settings: controller })
    click(button(container, '设置项 快捷键'))
    const pane = container.querySelector('[aria-label="快捷键"]')!
    click(button(pane as HTMLElement, '修改 打开设置 快捷键'))
    const modal = container.querySelector('[role="dialog"]')!
    const content = modal.querySelector('.settings-modal-content') ?? modal
    act(() => {
      content.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, isComposing: true, bubbles: true }))
    })
    expect(modal.textContent).not.toContain('⌘ + K')
    expect(modal.textContent).toContain('新快捷键：⌘ + ,')
  })

  it('restores defaults through saveShortcuts and clears the custom count', async () => {
    const read: SettingsRead = {
      kind: 'read',
      value: { general: GENERAL_SETTINGS_DEFAULTS, shortcuts: { bindings: [{ command: '打开设置', keys: '⌘ + Shift + ,' }] } },
      savedAt: '2026-11-27T00:00:00.000Z',
    }
    const saveShortcuts = vi.fn(async () => ({ outcome: 'saved' as const, read }))
    const controller: SettingsController = {
      snapshot: () => ({ read, saving: false, lastSave: 'idle' }),
      subscribe: () => () => undefined,
      refresh: vi.fn(async () => read),
      saveShortcuts,
    }
    const { container } = mount({ settings: controller })
    click(button(container, '设置项 快捷键'))
    const pane = container.querySelector('[aria-label="快捷键"]')!
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(pane.textContent).toContain('已自定义 1 条')
    click(button(pane as HTMLElement, '恢复默认'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(saveShortcuts).toHaveBeenLastCalledWith([])
    expect(pane.textContent).toContain('已自定义 0 条')
    expect(pane.textContent).toContain('已恢复默认快捷键')
  })

  it('records a custom shortcut through saveShortcuts and jumps to 扩展管理 page', async () => {
    const read: SettingsRead = {
      kind: 'read',
      value: {
          general: GENERAL_SETTINGS_DEFAULTS,
        shortcuts: { bindings: [] },
      },
      savedAt: '2026-10-28T00:00:00.000Z',
    }
    const saveShortcuts = vi.fn(async () => ({ outcome: 'saved' as const, read }))
    const controller: SettingsController = {
      snapshot: () => ({ read, saving: false, lastSave: 'idle' }),
      subscribe: () => () => undefined,
      refresh: vi.fn(async () => read),
      saveShortcuts,
    }
    const onNavigatePage = vi.fn()
    const { container } = mount({ settings: controller, onNavigatePage })
    click(button(container, '设置项 快捷键'))
    const pane = container.querySelector('[aria-label="快捷键"]')!

    click(button(pane as HTMLElement, '修改 打开设置 快捷键'))
    const modal = container.querySelector('[role="dialog"]')!
    const content = modal.querySelector('.settings-modal-content') ?? modal
    act(() => {
      content.dispatchEvent(new KeyboardEvent('keydown', { key: ',', metaKey: true, bubbles: true }))
    })
    click(button(modal as HTMLElement, '保存快捷键'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(saveShortcuts).toHaveBeenCalledWith([
      expect.objectContaining({ command: '打开设置', keys: '⌘ + ,' }),
    ])
    expect(pane.textContent).toContain('已自定义 1 条')

    // Wave M2 (ADR-0693): 扩展管理 is consolidated out of the 12-item V2 settings nav into 工具目录.
    expect(container.querySelector('[aria-label="设置项 扩展管理"]')).toBeNull()
    click(button(container, '设置项 工具目录'))
    expect(container.querySelector('[aria-label="工具目录"]')).not.toBeNull()
    expect(onNavigatePage).not.toHaveBeenCalled()
  })

  it('GUI-04-B: moves focus into the shortcut modal, closes on Escape, and restores the opener', () => {
    const read: SettingsRead = {
      kind: 'read',
      value: { general: GENERAL_SETTINGS_DEFAULTS, shortcuts: { bindings: [] } },
      savedAt: '2026-10-28T00:00:00.000Z',
    }
    const controller: SettingsController = {
      snapshot: () => ({ read, saving: false, lastSave: 'idle' }),
      subscribe: () => () => undefined,
      refresh: vi.fn(async () => read),
      saveShortcuts: vi.fn(async () => ({ outcome: 'saved' as const, read })),
    }
    const { container } = mount({ settings: controller })
    click(button(container, '设置项 快捷键'))
    const pane = container.querySelector('[aria-label="快捷键"]')!
    const opener = button(pane as HTMLElement, '修改 打开设置 快捷键')
    opener.focus()
    click(opener)
    const modal = container.querySelector('[role="dialog"]')!
    expect(modal.classList.contains('settings-modal')).toBe(true)
    expect(modal.parentElement?.classList.contains('settings-modal-backdrop')).toBe(true)
    expect(modal.contains(document.activeElement)).toBe(true)
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
})
