/** @vitest-environment jsdom */
/** W4 (ADR-0509): FormField is the single label-wraps-control contract for the settings
 *  form family. These assertions pin the two visual variants and the nesting rule — a
 *  control outside the label would break the accessible-name wiring the forms rely on. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FormField } from '../../src/product/app/desktop/ui/form-field.js'

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
const cleanups: Array<() => void> = []
afterEach(() => { cleanups.splice(0).reverse().forEach((dispose) => dispose()); vi.unstubAllGlobals() })

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('FormField (W4 / ADR-0509)', () => {
  it('wraps the control in a label carrying the mcp-field contract by default', async () => {
    const container = await mount(createElement(FormField, { label: '名称' },
      createElement('input', { 'aria-label': '名称' })))
    const label = container.querySelector('label.mcp-field')
    expect(label).not.toBeNull()
    expect(label!.textContent).toContain('名称')
    expect(label!.querySelector('input')).not.toBeNull()
    expect(container.querySelector('label.new-matter-field')).toBeNull()
  })

  it('keeps the matter variant on the new-matter-field styling hook', async () => {
    const container = await mount(createElement(FormField, { label: '职责描述', variant: 'matter' },
      createElement('textarea', { 'aria-label': '职责描述' })))
    const label = container.querySelector('label.new-matter-field')
    expect(label).not.toBeNull()
    expect(label!.querySelector('textarea')).not.toBeNull()
  })
})
