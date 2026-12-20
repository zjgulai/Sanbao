/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { InstalledPluginDetail } from '../../src/product/app/desktop/extensions/installed-plugins-section.js'
import type { InstalledPluginView } from '../../src/product/plugin-inventory-projection.js'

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

function plugin(overrides: Partial<InstalledPluginView> = {}): InstalledPluginView {
  return {
    id: 'p1', packageName: 'pkg-1', displayName: '示例扩展包', tier: 'community',
    originLabel: '社区市场', category: '自动化', version: '1.0.0', summary: '示例摘要',
    contributions: '声明摘要', permissions: '只读', lifecycleState: 'active',
    runtimeDetail: '运行时已激活', readOnly: false, generation: null, errorCode: null,
    homepage: null, extensionPoints: ['context_management', 'system_tools'],
    declaredSkills: ['复盘技能'], declaredConnectors: ['amazon-seller'], declaredTools: ['工具一', '工具二'],
    capabilityCounts: { skills: 1, connectors: 1, builtinTools: 2 },
    ...overrides,
  }
}

describe('A16/A16b extension-package drawer', () => {
  it('renders the five-point declaration and the capability counts as flat segments', async () => {
    const container = await mount(createElement(InstalledPluginDetail, {
      plugin: plugin(), onBack: () => undefined, receipts: [],
    }))
    expect(container.querySelector('.plugin-drawer')).not.toBeNull()
    expect(container.textContent).toContain('受控扩展点')
    expect(container.textContent).toContain('上下文管理')
    expect(container.textContent).toContain('系统工具')
    expect(container.textContent).toContain('技能')
    expect(container.textContent).toContain('1 项：复盘技能')
    expect(container.textContent).toContain('2 项：工具一、工具二')
  })

  it('keeps the built-in uninstall control solid-disabled and never offers a fake action', async () => {
    const container = await mount(createElement(InstalledPluginDetail, {
      plugin: plugin({ readOnly: true, tier: 'preinstalled', originLabel: 'Sage 内置' }),
      onBack: () => undefined,
    }))
    const locked = container.querySelector<HTMLButtonElement>('button.plugin-uninstall-locked')!
    expect(locked).not.toBeNull()
    expect(locked.disabled).toBe(true)
    expect(locked.textContent).toContain('随内核集成 · 不可卸载')
    expect(locked.style.opacity).not.toBe('0.5')
  })

  it('shows the remote-unaffected impact and reuses the step-receipt view for market uninstall', async () => {
    const actions: string[] = []
    const container = await mount(createElement(InstalledPluginDetail, {
      plugin: plugin(), onBack: () => undefined, receipts: null,
      onAction: (action) => actions.push(action),
    }))
    const uninstall = container.querySelector<HTMLButtonElement>('button[aria-label="卸载"]')!
    await act(async () => { uninstall.click() })
    expect(container.querySelector('[aria-label="卸载影响面"]')).not.toBeNull()
    expect(container.textContent).toContain('停用并卸载「示例扩展包」？')
    expect(container.textContent).toContain('远端业务资料不受影响，已生成的任务成果与本地知识快照保留；修改将在重启后生效。')
    expect(container.querySelector('[data-operation-receipt="not-provided"]')).not.toBeNull()
    const confirm = container.querySelector<HTMLButtonElement>('button[aria-label="确认卸载 示例扩展包"]')!
    await act(async () => { confirm.click() })
    expect(actions).toEqual(['uninstall'])
  })
})
