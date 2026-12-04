/** @vitest-environment jsdom */
/** ADR-0444 / BUI-II-1: the parameter field's Blender editing rules.
 *
 *  Each case here is one rule from the ADR. The point is not coverage for its own sake: every one
 *  of these is a way a numeric control can silently lie (a drag that overshoots, a reset that
 *  fires on the wrong keystroke, a "not set" field rendering as 0).
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ParameterField, type ParameterFieldProps } from '../src/product/app/desktop/composer/parameter-field.js'

const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })

function mount(overrides: Partial<ParameterFieldProps> = {}) {
  const onChange = vi.fn()
  const props: ParameterFieldProps = {
    label: '预算阈值', value: 100, min: 0, max: 1000, step: 1,
    ...overrides,
    onChange: overrides.onChange ?? onChange,
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(createElement(ParameterField, props)) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  const field = container.querySelector<HTMLElement>('[role="spinbutton"]')!
  return { container, field, onChange: props.onChange as ReturnType<typeof vi.fn> }
}

/** jsdom has no PointerEvent constructor in every version; a plain Event with the fields the
 *  handler reads is enough and avoids depending on that. */
function pointer(element: HTMLElement, type: string, init: { clientX?: number, shiftKey?: boolean, button?: number, pointerId?: number }) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { clientX: 0, shiftKey: false, button: 0, pointerId: 1, ...init })
  // Every dispatch that can set state goes through act: React batches, and an unwrapped update
  // leaves the assertion looking at the previous render.
  act(() => { element.dispatchEvent(event) })
}
function keydown(element: HTMLElement, key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  act(() => { element.dispatchEvent(event) })
}

describe('the parameter field', () => {
  it('shows "not set" instead of a zero', () => {
    const { container, field } = mount({ value: null })
    expect(field.getAttribute('aria-valuetext')).toBe('未设置')
    expect(container.querySelector('.parameter-field-value')?.textContent).toBe('未设置')
    expect(field.getAttribute('aria-valuenow')).toBeNull()
    // The distinction that matters: null must not read as 0 anywhere in the accessible name.
    expect(field.getAttribute('aria-valuetext')).not.toContain('0')
  })

  it('scrubs sideways by one step per pixel', () => {
    const { field, onChange } = mount({ value: 100, step: 5 })
    pointer(field, 'pointerdown', { clientX: 200 })
    pointer(field, 'pointermove', { clientX: 203 })
    expect(onChange).toHaveBeenLastCalledWith(115)
  })

  it('drops to a tenth of the travel when Shift is held', () => {
    const { field, onChange } = mount({ value: 100, step: 5 })
    pointer(field, 'pointerdown', { clientX: 200 })
    pointer(field, 'pointermove', { clientX: 210, shiftKey: true })
    // 10px at 1/10 travel = 1 effective pixel
    expect(onChange).toHaveBeenLastCalledWith(105)
  })

  it('restores the starting value on Escape mid-drag', () => {
    const { field, onChange } = mount({ value: 100, step: 5 })
    pointer(field, 'pointerdown', { clientX: 200 })
    pointer(field, 'pointermove', { clientX: 210 })
    expect(onChange).toHaveBeenLastCalledWith(150)
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(onChange).toHaveBeenLastCalledWith(100)
  })

  it('opens the text editor on a click without travel', () => {
    const { container, field } = mount({ value: 100 })
    pointer(field, 'pointerdown', { clientX: 200 })
    pointer(field, 'pointerup', { clientX: 200 })
    expect(container.querySelector('.parameter-field-input')).not.toBeNull()
  })

  it('commits an arithmetic expression typed into the field', () => {
    const { container, field, onChange } = mount({ value: 100 })
    pointer(field, 'pointerdown', { clientX: 200 })
    pointer(field, 'pointerup', { clientX: 200 })
    const input = container.querySelector<HTMLInputElement>('.parameter-field-input')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(input, '90/4 + 10')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    expect(onChange).toHaveBeenLastCalledWith(32.5)
  })

  it('reports a parse failure with a caret instead of committing a wrong number', () => {
    const { container, field, onChange } = mount({ value: 100 })
    pointer(field, 'pointerdown', { clientX: 200 })
    pointer(field, 'pointerup', { clientX: 200 })
    const input = container.querySelector<HTMLInputElement>('.parameter-field-input')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(input, '1 + * 2')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(container.querySelector('.parameter-field-error')?.textContent).toContain('无法解析')
    onChange.mockClear()
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('snaps to integers when told to', () => {
    const { field, onChange } = mount({ value: 100, step: 0.4, snap: 'integer' })
    pointer(field, 'pointerdown', { clientX: 200 })
    pointer(field, 'pointermove', { clientX: 201 })
    // 0.4 step would give 100.4; integer snapping makes it 100.
    expect(onChange).toHaveBeenLastCalledWith(100)
  })

  it('clamps to the declared range instead of running past it', () => {
    const { field, onChange } = mount({ value: 990, max: 1000, step: 50 })
    pointer(field, 'pointerdown', { clientX: 200 })
    pointer(field, 'pointermove', { clientX: 210 })
    expect(onChange).toHaveBeenLastCalledWith(1000)
  })

  it('steps with the arrow keys and negates with the minus key', () => {
    const { field, onChange } = mount({ value: 100, step: 5 })
    keydown(field, 'ArrowUp')
    expect(onChange).toHaveBeenLastCalledWith(105)
    keydown(field, 'ArrowDown')
    expect(onChange).toHaveBeenLastCalledWith(95)
    // Negation is clamped like any other change: with the default min of 0 there is nothing
    // negative to reach, so `-` lands on the floor rather than escaping the declared range.
    keydown(field, '-')
    expect(onChange).toHaveBeenLastCalledWith(0)
  })

  it('negates below zero when the range allows it', () => {
    const { field, onChange } = mount({ value: 100, min: -1000, max: 1000, step: 5 })
    keydown(field, '-')
    expect(onChange).toHaveBeenLastCalledWith(-100)
  })

  it('resets to the default on Backspace, but only when the field is already empty', () => {
    const { container, field, onChange } = mount({ value: 100, defaultValue: 250 })
    pointer(field, 'pointerdown', { clientX: 200 })
    pointer(field, 'pointerup', { clientX: 200 })
    const input = container.querySelector<HTMLInputElement>('.parameter-field-input')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    // With text present, Backspace is just an edit.
    act(() => {
      setter.call(input, '12')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    onChange.mockClear()
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true })) })
    expect(onChange).not.toHaveBeenCalled()
    // Empty field: reset.
    act(() => {
      setter.call(input, '')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true })) })
    expect(onChange).toHaveBeenLastCalledWith(250)
  })

  it('steps on Ctrl+wheel but leaves a bare wheel to the page', () => {
    const { field, onChange } = mount({ value: 100, step: 5 })
    const bare = new Event('wheel', { bubbles: true, cancelable: true })
    Object.assign(bare, { deltaY: -100, ctrlKey: false, metaKey: false })
    act(() => { field.dispatchEvent(bare) })
    expect(onChange).not.toHaveBeenCalled()
    const withCtrl = new Event('wheel', { bubbles: true, cancelable: true })
    Object.assign(withCtrl, { deltaY: -100, ctrlKey: true, metaKey: false })
    act(() => { field.dispatchEvent(withCtrl) })
    expect(onChange).toHaveBeenLastCalledWith(105)
  })

  it('exposes spinbutton semantics a screen reader can read', () => {
    const { field } = mount({ value: 375, min: 0, max: 500, unit: 'tokens' })
    expect(field.getAttribute('role')).toBe('spinbutton')
    expect(field.getAttribute('aria-valuenow')).toBe('375')
    expect(field.getAttribute('aria-valuemin')).toBe('0')
    expect(field.getAttribute('aria-valuemax')).toBe('500')
    expect(field.getAttribute('aria-valuetext')).toBe('375 tokens')
    expect(field.getAttribute('tabindex')).toBe('0')
  })

  it('takes no input at all when disabled', () => {
    const { field, onChange } = mount({ value: 100, disabled: true })
    pointer(field, 'pointerdown', { clientX: 200 })
    pointer(field, 'pointermove', { clientX: 210 })
    keydown(field, 'ArrowUp')
    expect(onChange).not.toHaveBeenCalled()
    expect(field.getAttribute('aria-disabled')).toBe('true')
    expect(field.getAttribute('tabindex')).toBe('-1')
  })
})
