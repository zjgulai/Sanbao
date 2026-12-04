/** @vitest-environment jsdom */
/** BR-04: the shared primitives own variant mapping, the dialog focus contract and the
 *  single-choice keyboard model. The CSS assertions keep every value on the semantic tokens
 *  and the DESIGN.md scale — a new literal colour is how a second theme starts. */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Button, IconButton } from '../../src/product/app/desktop/ui/button.js'
import { ConfirmDialog, Modal } from '../../src/product/app/desktop/ui/dialog.js'
import { Checkbox, SegmentedControl } from '../../src/product/app/desktop/ui/choice-controls.js'
import { ChoiceChip, Select, Switch, TextArea, TextField } from '../../src/product/app/desktop/ui/field-controls.js'
import { Card, CardHeader, CountBadge, InlineNotice, Kbd, PageHeader } from '../../src/product/app/desktop/settings/display.js'

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals(); document.body.replaceChildren() })

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

const key = async (target: EventTarget, value: string): Promise<void> => {
  await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true })) })
}

describe('Button (BR-04)', () => {
  it('maps each variant onto an existing shared class and keeps the default type', async () => {
    const container = await mount(createElement('div', null,
      createElement(Button, { variant: 'primary' }, '主'),
      createElement(Button, { variant: 'secondary' }, '次'),
      createElement(Button, { variant: 'ghost' }, '文字'),
      createElement(Button, { variant: 'danger' }, '危险')))
    const [primary, secondary, ghost, danger] = Array.from(container.querySelectorAll('button'))
    expect(primary!.className).toBe('sg-button')
    expect(secondary!.className).toBe('sg-button sg-button-secondary')
    expect(ghost!.className).toBe('text-button')
    expect(danger!.className).toBe('danger-button')
    for (const button of [primary!, secondary!, ghost!, danger!]) expect(button.type).toBe('button')
  })

  it('busy disables the control and announces the pending action', async () => {
    const container = await mount(createElement(Button, { busy: true }, '保存中'))
    const button = container.querySelector('button')!
    expect(button.disabled).toBe(true)
    expect(button.getAttribute('aria-busy')).toBe('true')
  })

  it('an icon-only control carries an accessible name and the house icon-button class', async () => {
    const container = await mount(createElement(IconButton, { icon: 'close', label: '关闭' }))
    const button = container.querySelector('button')!
    expect(button.getAttribute('aria-label')).toBe('关闭')
    expect(button.getAttribute('title')).toBe('关闭')
    expect(button.className).toBe('icon-button')
  })
})

describe('Modal (BR-04)', () => {
  it('closes on Esc and on a backdrop click but not on a click inside the dialog', async () => {
    const onClose = vi.fn()
    const container = await mount(createElement(Modal, { onClose, label: '测试' }, createElement('p', null, '正文')))
    expect(container.querySelector('[role="dialog"]')!.getAttribute('aria-modal')).toBe('true')
    await key(document, 'Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
    container.querySelector<HTMLElement>('.sg-dialog')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onClose).toHaveBeenCalledTimes(1)
    container.querySelector<HTMLElement>('.sg-dialog-backdrop')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('ignores Esc when closeOnEsc is false', async () => {
    const onClose = vi.fn()
    await mount(createElement(Modal, { onClose, closeOnEsc: false }, createElement('p', null, '正文')))
    await key(document, 'Escape')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('moves focus into the dialog and lets only the topmost dialog close', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const container = await mount(createElement('div', null,
      createElement(Modal, { onClose: first, initialFocus: 'button' }, createElement('button', null, '一')),
      createElement(Modal, { onClose: second, initialFocus: 'button' }, createElement('button', null, '二'))))
    expect(document.activeElement).toBe(container.querySelectorAll('button')[1])
    await key(document, 'Escape')
    expect(second).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()
  })

  it('restores focus to the opener after unmount', async () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => { root.render(createElement(Modal, { onClose: () => {} }, createElement('button', null, '确定'))) })
    expect(document.activeElement).toBe(container.querySelector('button'))
    await act(async () => { root.unmount() })
    expect(document.activeElement).toBe(opener)
  })
})

describe('ConfirmDialog (BR-04)', () => {
  it('standard focuses confirm; danger focuses cancel and ignores the backdrop', async () => {
    const standard = { onConfirm: vi.fn(), onCancel: vi.fn() }
    const first = await mount(createElement(ConfirmDialog, { title: '保存', confirmLabel: '保存', cancelLabel: '取消', ...standard }))
    expect(document.activeElement).toBe(first.querySelector('[data-role="confirm"]'))
    first.querySelector<HTMLElement>('.sg-dialog-backdrop')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(standard.onCancel).toHaveBeenCalledTimes(1)

    const danger = { onConfirm: vi.fn(), onCancel: vi.fn() }
    const second = await mount(createElement(ConfirmDialog, { title: '删除', confirmLabel: '删除', cancelLabel: '取消', variant: 'danger', ...danger }))
    expect(document.activeElement).toBe(second.querySelector('[data-role="cancel"]'))
    second.querySelector<HTMLElement>('.sg-dialog-backdrop')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(danger.onCancel).not.toHaveBeenCalled()
    second.querySelector<HTMLElement>('[data-role="confirm"]')!.click()
    expect(danger.onConfirm).toHaveBeenCalledTimes(1)
  })
})

describe('input selection (BR-04)', () => {
  it('checkbox keeps the native input as the accessible control', async () => {
    const onChange = vi.fn()
    const container = await mount(createElement(Checkbox, { checked: false, onChange, label: '记住我' }))
    const input = container.querySelector('input')!
    expect(input.type).toBe('checkbox')
    expect(container.querySelector('label')!.textContent).toContain('记住我')
    await act(async () => { input.click() })
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('segmented control is a radiogroup with roving selection and arrow keys', async () => {
    const onChange = vi.fn()
    const container = await mount(createElement(SegmentedControl, { label: '范围', value: 'a', onChange,
      options: [{ value: 'a', label: '近 7 天' }, { value: 'b', label: '近 30 天' }] }))
    const group = container.querySelector('[role="radiogroup"]')!
    const [a, b] = Array.from(group.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
    expect(group.getAttribute('aria-label')).toBe('范围')
    expect(a!.getAttribute('aria-checked')).toBe('true')
    expect(a!.tabIndex).toBe(0)
    expect(b!.tabIndex).toBe(-1)
    await act(async () => { b!.click() })
    expect(onChange).toHaveBeenCalledWith('b')
    await key(a!, 'ArrowRight')
    expect(onChange).toHaveBeenCalledWith('b')
  })
})

describe('field controls (BR-04)', () => {
  it('text field keeps the native input, reports invalid and emits every value change', async () => {
    const onValueChange = vi.fn()
    const container = await mount(createElement(TextField, { value: '初值', onValueChange, invalid: true, placeholder: '名称' }))
    const input = container.querySelector('input')!
    expect(input.value).toBe('初值')
    expect(input.className).toBe('sg-field is-invalid')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, '新值')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(onValueChange).toHaveBeenCalledWith('新值')
  })

  it('textarea shares the field shell and defaults to three rows', async () => {
    const onValueChange = vi.fn()
    const container = await mount(createElement(TextArea, { value: '正文', onValueChange }))
    const textarea = container.querySelector('textarea')!
    expect(textarea.rows).toBe(3)
    expect(textarea.className).toBe('sg-field sg-field-multiline')
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      setter.call(textarea, '新正文')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(onValueChange).toHaveBeenCalledWith('新正文')
  })

  it('select renders the declared options and keeps the native menu', async () => {
    const onValueChange = vi.fn()
    const container = await mount(createElement(Select, { value: 'b', onValueChange, label: '范围', placeholder: '请选择',
      options: [{ value: 'a', label: '近 7 天' }, { value: 'b', label: '近 30 天' }] }))
    const select = container.querySelector('select')!
    expect(select.className).toBe('sg-select')
    expect(select.getAttribute('aria-label')).toBe('范围')
    expect(select.value).toBe('b')
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual(['请选择', '近 7 天', '近 30 天'])
    expect(select.options[0]!.disabled).toBe(true)
    await act(async () => { select.value = 'a'; select.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(onValueChange).toHaveBeenCalledWith('a')
  })

  it('switch exposes its state and toggles without a visual guess', async () => {
    const onChange = vi.fn()
    const container = await mount(createElement(Switch, { checked: false, onChange, label: '启用' }))
    const button = container.querySelector('button')!
    expect(button.getAttribute('role')).toBe('switch')
    expect(button.getAttribute('aria-checked')).toBe('false')
    expect(button.getAttribute('aria-label')).toBe('启用')
    await act(async () => { button.click() })
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('choice chip states its own role and selection', async () => {
    const onToggle = vi.fn()
    const container = await mount(createElement('div', null,
      createElement(ChoiceChip, { label: '单选', selected: true, onToggle, role: 'radio' }),
      createElement(ChoiceChip, { label: '多选', selected: false, onToggle })))
    const [radio, checkbox] = Array.from(container.querySelectorAll('button'))
    expect(radio!.getAttribute('role')).toBe('radio')
    expect(radio!.getAttribute('aria-checked')).toBe('true')
    expect(radio!.className).toBe('sg-choice-chip is-selected')
    expect(checkbox!.getAttribute('role')).toBe('checkbox')
    expect(checkbox!.getAttribute('aria-checked')).toBe('false')
    await act(async () => { checkbox!.click() })
    expect(onToggle).toHaveBeenCalledTimes(1)
  })
})

describe('display primitives (BR-04)', () => {
  it('card reuses the shared shell and only adds flush when asked', async () => {
    const container = await mount(createElement('div', null,
      createElement(Card, { label: '普通' }, '内容'),
      createElement(Card, { flush: true }, '贴边')))
    const [normal, flush] = Array.from(container.querySelectorAll('section'))
    expect(normal!.className).toBe('sg-card')
    expect(normal!.getAttribute('aria-label')).toBe('普通')
    expect(flush!.className).toBe('sg-card sg-card-flush')
  })

  it('card header keeps the text column shrinkable and marks the stacked layout', async () => {
    const container = await mount(createElement(CardHeader, { icon: 'activity', title: '运行', subtitle: '最近一次' }))
    const header = container.querySelector('.sg-card-header')!
    expect(header.className).toBe('sg-card-header')
    expect(header.querySelector('.sg-card-header-title')!.textContent).toBe('运行')
    expect(header.querySelector('.sg-card-header-subtitle')!.textContent).toBe('最近一次')
    expect(header.querySelector('.sg-card-header-actions')).toBeNull()
    const stacked = await mount(createElement(CardHeader, { icon: 'activity', title: '运行', actions: createElement('button', null, '打开') }))
    expect(stacked.querySelector('.sg-card-header')!.className).toBe('sg-card-header is-stacked')
  })

  it('page header owns the title block and the action column', async () => {
    const container = await mount(createElement(PageHeader, { title: '全部任务', description: '按更新时间排序', actions: createElement('button', null, '新建') }))
    expect(container.querySelector('h1')!.textContent).toBe('全部任务')
    expect(container.querySelector('.sg-page-header p')!.textContent).toBe('按更新时间排序')
    expect(container.querySelector('.sg-page-header-actions button')!.textContent).toBe('新建')
  })

  it('notice separates error alerts from status tones and offers one text action', async () => {
    const onAction = vi.fn()
    const container = await mount(createElement('div', null,
      createElement(InlineNotice, { icon: 'info', text: '已更新', tone: 'muted' }),
      createElement(InlineNotice, { icon: 'info', text: '连接失败', tone: 'error', action: '重试', onAction })))
    const [status, alert] = Array.from(container.querySelectorAll('.sg-inline-notice'))
    expect(status!.getAttribute('role')).toBe('status')
    expect(alert!.getAttribute('role')).toBe('alert')
    await act(async () => { alert!.querySelector('button')!.click() })
    expect(onAction).toHaveBeenCalledTimes(1)
  })

  it('count badge caps at 99+ while keeping the real count as its accessible name', async () => {
    const container = await mount(createElement('div', null,
      createElement(CountBadge, { count: 8 }), createElement(CountBadge, { count: 120, tone: 'accent' })))
    const [small, large] = Array.from(container.querySelectorAll('.sg-count-badge'))
    expect(small!.textContent).toBe('8')
    expect(large!.textContent).toBe('99+')
    expect(large!.getAttribute('aria-label')).toBe('120')
  })

  it('kbd renders one cap per key in a chord', async () => {
    const container = await mount(createElement('div', null,
      createElement(Kbd, { keys: '⌘K' }), createElement(Kbd, { keys: ['⌘', 'K'] })))
    expect(container.querySelectorAll('kbd')).toHaveLength(3)
    expect(container.querySelector('.sg-kbd-group')!.children).toHaveLength(2)
  })
})

describe('shared primitive styles (BR-04)', () => {
  const sheet = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'product', 'app', 'desktop', 'styles-ui.ts'), 'utf8')
  const SCALE = new Set([11, 12, 13, 14, 16, 20, 28])

  it('uses semantic tokens only — no literal colour', () => {
    expect(sheet).not.toMatch(/#[0-9a-f]{3,8}(?![0-9a-z_-])/iu)
    expect(sheet).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/iu)
  })

  it('keeps every font-size on the DESIGN.md scale and adds no animation', () => {
    for (const match of sheet.matchAll(/font-size: ?([0-9.]+)px/gu)) expect(SCALE.has(Number(match[1]))).toBe(true)
    expect(sheet).not.toMatch(/animation:/iu)
  })
})
