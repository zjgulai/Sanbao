/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BusinessActionGroup } from '../../src/product/app/desktop/session/BusinessActionGroup.js'
import type { DiagnosticAction } from '../../src/domain/evo-contracts.js'

const mounted: Array<() => void> = []
afterEach(() => { mounted.splice(0).forEach(dispose => dispose()); vi.unstubAllGlobals() })

function action(
  actionId: string,
  availability: DiagnosticAction['availability'],
  label = actionId,
  unavailableHint?: string,
): DiagnosticAction {
  return {
    actionId,
    label,
    intent: 'adjust_free_shipping',
    availability,
    ...(unavailableHint === undefined ? {} : { unavailableHint }),
    payload: {},
  }
}

function render(actions: readonly DiagnosticAction[], onInvoke?: (action: DiagnosticAction) => void) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(createElement(BusinessActionGroup, { actions, ...(onInvoke === undefined ? {} : { onInvoke }) }))
  })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('UI-T14 / UI-T15 — controlled action seam (A08b)', () => {
  it('gives each region exactly one solid primary ready action and dispatches only that one', async () => {
    const invoked: string[] = []
    const node = render([
      action('a1', 'ready', '调整满减阈值'),
      action('a2', 'ready', '导出诊断'),
    ], (selected) => { invoked.push(selected.actionId) })
    const primaries = node.querySelectorAll('button.primary-button')
    expect(primaries).toHaveLength(1)
    expect(primaries[0]?.getAttribute('data-action-id')).toBe('a1')
    expect(node.querySelectorAll('button.text-button.business-action-secondary')).toHaveLength(1)
    await act(async () => { (primaries[0] as HTMLButtonElement).click() })
    expect(invoked).toEqual(['a1'])
  })

  it('renders missing_connector / unauthorized as solid disabled states with hover hints', () => {
    const invoked: string[] = []
    const node = render([
      action('missing', 'missing_connector', '同步至 Shopify', '未接入 Shopify 连接器'),
      action('denied', 'unauthorized', '批量改运费模板'),
    ], (selected) => { invoked.push(selected.actionId) })

    const disabled = Array.from(node.querySelectorAll<HTMLButtonElement>('button.business-action-disabled'))
    expect(disabled).toHaveLength(2)
    for (const button of disabled) {
      // Physically untriggerable: disabled attribute plus no click handler survived the click.
      expect(button.disabled).toBe(true)
      expect(button.getAttribute('aria-disabled')).toBe('true')
      expect(button.className).toContain('business-action-disabled')
      expect(button.className).not.toMatch(/opacity-(?:40|50)/u)
      button.click()
    }
    expect(invoked).toEqual([])
    expect(node.textContent).toContain('未接入 Shopify 连接器')
    expect(node.textContent).toContain('当前角色无权执行此操作')
    expect(disabled[0]?.getAttribute('title')).toBe('未接入 Shopify 连接器')
    expect(disabled[1]?.getAttribute('title')).toBe('当前角色无权执行此操作')
    expect(node.querySelectorAll('button.primary-button')).toHaveLength(0)
  })

  it('keeps ready actions visibly disabled when no controlled entry is wired', () => {
    const node = render([action('a1', 'ready', '调整满减阈值')])
    const button = node.querySelector<HTMLButtonElement>('button.primary-button')
    expect(button).not.toBeNull()
    expect(button!.disabled).toBe(true)
    expect(node.textContent).toContain('受控执行入口尚未接入')
  })
})
