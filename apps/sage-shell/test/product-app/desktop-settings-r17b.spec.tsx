/** @vitest-environment jsdom */
/** R17-B (wave B, QDR.P06): the 模型 page — the observed editor shell over the QB20 capture.
 *  The add-dialog opens/cancels for real, the provider menu reproduces the observed 3-group/
 *  17-entry list with DeepSeek selectable, the type/models/api-type panels open and Escape
 *  back, and the discard confirm offers both outcomes. The API Key stays an always-empty
 *  read-only placeholder and 校验并添加模型 stays disabled — nothing enters, validates, stores
 *  or sends a credential. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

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

function mount() {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(DesktopSettingsView, { controller: inertController })) })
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

function pressEscape(element: HTMLElement): void {
  act(() => { element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
}

describe('R17-B: the models page (QDR.P06.settings.models)', () => {
  it('lands on the observed default page (QB20-01) and opens the add dialog (QB20-02)', () => {
    const { container } = mount()
    click(button(container, '设置项 模型'))
    const pane = container.querySelector('[aria-label="模型"]')!
    expect(pane.querySelector('h2')!.textContent).toBe('模型')
    expect(pane.textContent).toContain('管理自有模型密钥与默认模型。')
    expect(pane.textContent).toContain('还没有添加自定义模型')

    click(button(pane, '添加模型'))
    const dialog = container.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-label')).toBe('添加模型')
    expect(dialog.textContent).toContain('供应商')
    expect(dialog.textContent).toContain('API Key')
    // Q3-20 (ADR-0442): 阿里云百炼 has no writable route and no longer appears in the menu, so
    // the default form opens on DeepSeek — the one provider with a real route.
    expect(dialog.querySelector('[aria-label="供应商"]')!.textContent).toContain('DeepSeek')
    // DeepSeek bills by usage; "Token plan" belongs to the compatible providers only.
    expect(dialog.querySelector('[aria-label="类型"]')!.textContent).toContain('按量付费')
    expect(button(dialog as HTMLElement, '校验并添加模型').disabled).toBe(true)
    // The API Key field is a read-only always-empty placeholder with the named note.
    const apiKey = dialog.querySelector<HTMLInputElement>('input[aria-label="API Key"]')!
    expect(apiKey.readOnly).toBe(true)
    expect(apiKey.value).toBe('')
    expect(dialog.textContent).toContain('当前不可录入或保存密钥')
  })

  it('reproduces the observed provider menu and switches to DeepSeek (QB20-03/04)', () => {
    const { container } = mount()
    click(button(container, '设置项 模型'))
    click(button(container, '添加模型'))
    const dialog = container.querySelector('[role="dialog"]') as HTMLElement
    click(dialog.querySelector<HTMLButtonElement>('[aria-label="供应商"]')!)
    const menu = dialog.querySelector('[role="listbox"][aria-label="供应商"]')!
    // Q3-20 (ADR-0442): only names that map to a writable id or a catalog route survive; the
    // 推荐 group held nothing but unwired names, so it disappears whole. 6 entries / 2 groups.
    for (const group of ['更多', '自定义']) {
      expect(menu.querySelector(`[role="group"][aria-label="${group}"]`), group).not.toBeNull()
    }
    expect(menu.querySelector('[role="group"][aria-label="推荐"]')).toBeNull()
    expect(menu.querySelectorAll('[role="option"]')).toHaveLength(6)
    for (const name of ['OpenAI', 'Google', 'OpenRouter', 'DeepSeek', 'OpenAI Compatible', 'Anthropic Compatible']) {
      expect(menu.textContent, name).toContain(name)
    }
    // The unwired names are gone by name, not merely hidden behind a group that vanished.
    for (const gone of ['阿里云百炼 - 新加坡', '千问AI平台', '智谱', 'Kimi', 'MiniMax', '小米 MIMO']) {
      expect(menu.textContent, gone).not.toContain(gone)
    }
    expect(menu.textContent).toContain('Anthropic Compatible')

    // Selecting DeepSeek lands on its observed form (QB20-04).
    click(button(menu as HTMLElement, 'DeepSeek'))
    const form = container.querySelector('[role="dialog"]') as HTMLElement
    expect(form.querySelector('[aria-label="供应商"]')!.textContent).toContain('DeepSeek')
    expect(form.querySelector('[aria-label="类型"]')!.textContent).toContain('按量付费')
    // QB20-04: the 购买 Token Plan link disappears on DeepSeek (it is aliyun-only).
    expect(form.textContent).not.toContain('购买 Token Plan')
    // The DeepSeek model checklist reproduces the observed three unchecked items (QB20-05).
    click(form.querySelector<HTMLButtonElement>('[aria-label="选择模型"]')!)
    const modelsMenu = form.querySelector('[role="menu"][aria-label="选择模型"]')!
    expect(modelsMenu.querySelectorAll('[role="menuitemcheckbox"]')).toHaveLength(3)
    for (const checkbox of Array.from(modelsMenu.querySelectorAll('[role="menuitemcheckbox"]'))) {
      expect(checkbox.getAttribute('aria-checked')).toBe('false')
    }
    expect(modelsMenu.textContent).toContain('DeepSeek-V4-Pro')
    pressEscape(modelsMenu as HTMLElement)
    // The DeepSeek type panel holds exactly the observed option (QB20-06).
    click(form.querySelector<HTMLButtonElement>('[aria-label="类型"]')!)
    const typeMenu = form.querySelector('[role="listbox"][aria-label="类型"]')!
    expect(typeMenu.querySelectorAll('[role="option"]')).toHaveLength(1)
    expect(typeMenu.textContent).toContain('按量付费')
    pressEscape(typeMenu as HTMLElement)
    expect(container.querySelector('[role="listbox"]')).toBeNull()
  })

  it('renders the compatible forms with the api-type panel and unwired drafts (QB20 variants)', () => {
    const { container } = mount()
    click(button(container, '设置项 模型'))
    click(button(container, '添加模型'))
    click(container.querySelector<HTMLButtonElement>('[aria-label="供应商"]')!)
    const menu = container.querySelector('[role="listbox"][aria-label="供应商"]') as HTMLElement
    click(button(menu, 'OpenAI Compatible'))
    let form = container.querySelector('[role="dialog"]') as HTMLElement
    expect(form.querySelector('[aria-label="API 类型"]')!.textContent).toContain('Chat Completions API')
    click(form.querySelector<HTMLButtonElement>('[aria-label="API 类型"]')!)
    const apiTypeMenu = form.querySelector('[role="listbox"][aria-label="API 类型"]')!
    expect(apiTypeMenu.querySelectorAll('[role="option"]')).toHaveLength(2)
    expect(apiTypeMenu.textContent).toContain('Responses API')
    // The endpoint draft stays a read-only placeholder (nothing is entered).
    const endpoint = form.querySelector<HTMLInputElement>('input[aria-label="接口地址（Base URL）"]')!
    expect(endpoint.readOnly).toBe(true)
    expect(endpoint.value).toBe('')

    // Anthropic Compatible: no api-type panel, endpoint stays read-only.
    pressEscape(apiTypeMenu as HTMLElement)
    click(button(form, '供应商'))
    const menu2 = container.querySelector('[role="listbox"][aria-label="供应商"]') as HTMLElement
    click(button(menu2, 'Anthropic Compatible'))
    form = container.querySelector('[role="dialog"]') as HTMLElement
    expect(form.querySelector('[aria-label="API 类型"]')).toBeNull()
    expect(form.querySelector<HTMLInputElement>('input[aria-label="接口地址（Base URL）"]')!.readOnly).toBe(true)
  })

  it('guards cancellation with the observed discard confirm (QB20-07)', () => {
    const { container } = mount()
    click(button(container, '设置项 模型'))
    click(button(container, '添加模型'))
    click(container.querySelector<HTMLButtonElement>('[aria-label="供应商"]')!)
    const menu = container.querySelector('[role="listbox"][aria-label="供应商"]') as HTMLElement
    // DeepSeek is now the default, so picking it would leave the form clean; a dirty form needs
    // a different provider. OpenAI Compatible switches 类型 to the API-type field as well.
    click(button(menu, 'OpenAI Compatible'))
    // Dirty form: cancel opens the observed confirm with both outcomes.
    click(button(container, '取消'))
    const confirm = container.querySelector('[role="alertdialog"]')!
    expect(confirm.textContent).toContain('关闭后，本次输入的 Endpoint、模型能力和 API Key 都会被清空。')
    expect(confirm.classList.contains('settings-modal')).toBe(true)
    // 继续编辑 returns to the form.
    click(button(confirm as HTMLElement, '继续编辑'))
    expect(container.querySelector('[role="alertdialog"]')).toBeNull()
    expect((container.querySelector('[role="dialog"]') as HTMLElement).getAttribute('aria-label')).toBe('添加模型')
    // 放弃更改 lands back on the empty default page (QB20-07 exit).
    click(button(container, '取消'))
    click(button(container, '放弃更改'))
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(container.querySelector('[aria-label="模型"]')!.textContent).toContain('还没有添加自定义模型')
    expect((container.querySelector('[aria-label="供应商"]') ?? null)).toBeNull()
  })

  it('closes the clean default form directly without the confirm', () => {
    const { container } = mount()
    click(button(container, '设置项 模型'))
    click(button(container, '添加模型'))
    // Unmodified default form: 取消 closes directly (QB20-02 exit, AX/图一致).
    click(button(container, '取消'))
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(container.querySelector('[aria-label="模型"]')!.textContent).toContain('还没有添加自定义模型')
  })

  it('GUI-04-B: moves focus into the model form, closes a clean form on Escape, and restores the opener', () => {
    const { container } = mount()
    click(button(container, '设置项 模型'))
    const opener = button(container, '添加模型')
    opener.focus()
    click(opener)
    const form = container.querySelector('[role="dialog"]')!
    expect(form.contains(document.activeElement)).toBe(true)
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('GUI-04-B: the discard confirm takes focus and Escape returns to the form', () => {
    const { container } = mount()
    click(button(container, '设置项 模型'))
    click(button(container, '添加模型'))
    click(container.querySelector<HTMLButtonElement>('[aria-label="供应商"]')!)
    const menu = container.querySelector('[role="listbox"][aria-label="供应商"]') as HTMLElement
    click(button(menu, 'OpenAI Compatible'))
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    const confirm = container.querySelector('[role="alertdialog"]')
    expect(confirm).not.toBeNull()
    expect(confirm!.contains(document.activeElement)).toBe(true)
    expect((document.activeElement as HTMLElement).textContent).toContain('继续编辑')
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(container.querySelector('[role="alertdialog"]')).toBeNull()
    const form = container.querySelector('[role="dialog"]')!
    expect(form.contains(document.activeElement)).toBe(true)
  })
})
