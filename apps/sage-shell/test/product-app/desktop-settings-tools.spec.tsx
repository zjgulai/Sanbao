/** @vitest-environment jsdom */
/** A11: the read-only tool catalog pane — registration in the settings nav, search, source
 *  filter, and the two honest non-read states. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { ToolsCatalogPane } from '../../src/product/app/desktop/settings/settings-tools-pane.js'
import type { DesktopToolsCatalog } from '../../src/product/app/desktop/settings/tools-catalog-parser.js'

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

const read: DesktopToolsCatalog = {
  state: 'read',
  grantsState: 'read',
  entries: [
    {
      name: 'mcp__files__read', description: 'Read a file from the workspace',
      parameterNames: ['path', 'offset'], requiredParameters: ['path'],
      source: 'mcp', connectorId: 'files', connectorGrants: 2,
    },
    {
      name: 'bash', description: 'Run a shell command',
      parameterNames: ['command'], requiredParameters: ['command'],
      source: 'shared', connectorId: null, connectorGrants: null,
    },
  ],
}

function search(container: HTMLElement, value: string): void {
  const input = container.querySelector<HTMLInputElement>('input[aria-label="搜索工具名或说明"]')!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  act(() => { input.dispatchEvent(new Event('input', { bubbles: true })) })
}

describe('A11: the tool catalog pane', () => {
  it('registers under 集成 and renders every entry with its source and approval fact', () => {
    const { container } = mount(createElement(DesktopSettingsView, { toolsCatalog: read }))
    const nav = container.querySelector('[aria-label="设置导航"]')!
    expect(nav.textContent).toContain('工具目录')
    act(() => { button(container, '设置项 工具目录').click() })
    const pane = container.querySelector('[aria-label="工具目录"]')!
    expect(pane.querySelector('h2')?.textContent).toBe('工具目录')
    expect(pane.textContent).toContain('共有 2 个可用工具（其中外部连接 1 个）。')
    expect(pane.textContent).toContain('mcp__files__read')
    expect(pane.textContent).toContain('bash')
    expect(pane.textContent).toContain('输入参数：path（必填）、offset')
    expect(pane.textContent).toContain('连接器 files：已授权 2 项')
    expect(pane.textContent).toContain('权限：按任务或工作区单独确认')
  })

  it('filters by tool name and by source', () => {
    const { container } = mount(createElement(ToolsCatalogPane, { toolsCatalog: read }))
    search(container, 'bash')
    const list = container.querySelector('[aria-label="工具列表"]')!
    expect(list.textContent).toContain('bash')
    expect(list.textContent).not.toContain('mcp__files__read')
    search(container, '')
    act(() => { button(container, '外部连接工具').click() })
    expect(container.querySelector('[aria-label="工具列表"]')!.textContent).not.toContain('bash')
    expect(button(container, '外部连接工具').getAttribute('aria-pressed')).toBe('true')
  })

  it('names the refusal instead of showing an empty catalog', () => {
    const { container } = mount(createElement(ToolsCatalogPane, {
      toolsCatalog: { state: 'unavailable', code: 'bridge-provider-unavailable' },
    }))
    const status = container.querySelector('[role="status"]')!
    expect(status.textContent).toContain('没加载出来，请重试')
    expect(status.getAttribute('data-reason')).toBe('bridge-provider-unavailable')
    expect(container.querySelector('[aria-label="工具列表"]')).toBeNull()
  })

  it('keeps the shell honest when the producer predates the slot', () => {
    const { container } = mount(createElement(ToolsCatalogPane, {}))
    expect(container.textContent).toContain('还没加载到工具目录。')
  })
})
