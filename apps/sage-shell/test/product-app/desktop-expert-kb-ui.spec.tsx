/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ExpertKnowledgePanel,
  type ExpertKnowledgeBindingItem,
} from '../../src/product/app/desktop/experts/expert-knowledge-panel.js'
import {
  ComposerKnowledgeSubmenu,
  type ComposerKnowledgeItem,
} from '../../src/product/app/desktop/composer/composer-knowledge-submenu.js'

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

const cleanups: Array<() => void> = []
afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('MKB-04 ExpertKnowledgePanel', () => {
  it('renders recommended/user bindings with live mount states, toggles enabled, removes manual bindings, and adds new ones', async () => {
    const onToggleBinding = vi.fn()
    const onAddBinding = vi.fn()
    const onRemoveBinding = vi.fn()
    const onOpenConnectorSetup = vi.fn()

    const bindings: readonly ExpertKnowledgeBindingItem[] = [
      {
        baseId: 'kb-ad',
        name: '广告投放知识库',
        kind: 'mcp',
        role: 'primary',
        origin: 'recommended',
        enabled: true,
        configured: true,
        mountState: 'mounted',
        toolCount: 11,
      },
      {
        baseId: 'kb-native',
        name: 'NativeAgent知识库',
        kind: 'mcp',
        role: 'secondary',
        origin: 'recommended',
        enabled: false,
        configured: false,
      },
      {
        baseId: 'kb-local-sop',
        name: '投放复盘笔记',
        kind: 'local',
        role: 'secondary',
        origin: 'user',
        enabled: true,
        configured: true,
      },
    ]

    const root = await mount(createElement(ExpertKnowledgePanel, {
      expertId: 'AGT-032',
      bindings,
      availableBases: [{ baseId: 'kb-extra', name: '独立站指南', kind: 'local' }],
      onToggleBinding,
      onAddBinding,
      onRemoveBinding,
      onOpenConnectorSetup,
    }))

    expect(root.textContent).toContain('已挂载 · 11 工具可用')
    expect(root.textContent).toContain('未接入，前往连接器配置')
    expect(root.textContent).toContain('投放复盘笔记')

    // Click connector setup for unconfigured recommended KB
    const setupBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes('未接入，前往连接器配置'))
    await act(async () => { setupBtn?.click() })
    expect(onOpenConnectorSetup).toHaveBeenCalledWith('kb-native')

    // Toggle enabled on mounted KB
    const adCheckbox = root.querySelector<HTMLInputElement>('input[type="checkbox"][data-base-id="kb-ad"]')
    expect(adCheckbox?.checked).toBe(true)
    await act(async () => { adCheckbox?.click() })
    expect(onToggleBinding).toHaveBeenCalledWith('kb-ad', false)

    // Remove user binding
    const removeBtn = Array.from(root.querySelectorAll('button')).find((b) => b.dataset.removeBaseId === 'kb-local-sop')
    await act(async () => { removeBtn?.click() })
    expect(onRemoveBinding).toHaveBeenCalledWith('kb-local-sop')

    // Add binding from available bases dropdown
    const addBtn = Array.from(root.querySelectorAll('button')).find((b) => b.textContent === '添加绑定')
    await act(async () => { addBtn?.click() })
    expect(onAddBinding).toHaveBeenCalledWith('kb-extra', 'secondary')
  })

  it('keeps the three binding states apart and shows a per-base failure without a raw code', async () => {
    const root = await mount(createElement(ExpertKnowledgePanel, {
      expertId: 'AGT-032',
      bindings: [
        { baseId: 'kb-ready', name: '已就绪库', kind: 'mcp', role: 'primary', origin: 'recommended', enabled: true, configured: true, mountState: 'mounted', toolCount: 3 },
        { baseId: 'kb-paused', name: '暂停库', kind: 'mcp', role: 'secondary', origin: 'user', enabled: false, configured: true, mountState: 'mounted', toolCount: 2 },
        { baseId: 'kb-missing', name: '推荐库', kind: 'mcp', role: 'secondary', origin: 'recommended', enabled: true, configured: false },
      ],
      availableBases: [],
      onToggleBinding: () => {},
      onAddBinding: () => {},
      onRemoveBinding: () => {},
      bindingErrors: { 'kb-paused': { message: '保存没成功：服务暂时连不上，请稍后重试。', code: 'knowledge-store-unavailable' } },
    }))
    expect(root.querySelector('[data-kb-state="bound_queryable"]')?.textContent).toContain('已绑定可查询')
    expect(root.querySelector('[data-kb-state="bound_unavailable"]')?.textContent).toContain('已绑定不可用')
    expect(root.querySelector('[data-kb-state="recommended_unconnected"]')?.textContent).toContain('推荐未接入')
    const error = root.querySelector('[data-reason="knowledge-store-unavailable"]')
    expect(error?.textContent).toContain('保存没成功')
    expect(error?.textContent).not.toContain('knowledge-store-unavailable')
    expect(root.textContent).toContain('解绑仅解除关联，不删除知识库')
  })
})

describe('MKB-04 ComposerKnowledgeSubmenu', () => {
  it('groups expert defaults above other bases, supports unchecking expert bindings, and marks unmounted MCP badges amber', async () => {
    const onToggleBase = vi.fn()
    const items: readonly ComposerKnowledgeItem[] = [
      {
        baseId: 'kb-ad',
        name: '广告投放知识库',
        kind: 'mcp',
        isExpertRecommended: true,
        selected: true,
        mountState: 'mounted',
        toolCount: 11,
      },
      {
        baseId: 'kb-native',
        name: 'NativeAgent知识库',
        kind: 'mcp',
        isExpertRecommended: false,
        selected: false,
        mountState: 'saved',
      },
      {
        baseId: 'kb-local',
        name: '团队复盘库',
        kind: 'local',
        isExpertRecommended: false,
        selected: true,
      },
    ]

    const root = await mount(createElement(ComposerKnowledgeSubmenu, {
      activeExpertName: '效果广告投放 · 点火',
      items,
      onToggleBase,
    }))

    expect(root.textContent).toContain('当前专家已绑定库')
    expect(root.textContent).toContain('其他可选知识库')

    // Amber indicator for unmounted external MCP KB
    const unmountedBadge = root.querySelector('[data-status="unmounted"]')
    expect(unmountedBadge).not.toBeNull()
    expect(unmountedBadge?.textContent).toContain('待重启')

    // Uncheck expert recommended KB -> emits exclusion toggle (baseId, false)
    const adCheck = root.querySelector<HTMLInputElement>('input[type="checkbox"][data-base-id="kb-ad"]')
    expect(adCheck?.checked).toBe(true)
    await act(async () => { adCheck?.click() })
    expect(onToggleBase).toHaveBeenCalledWith('kb-ad', false)

    // Check secondary KB -> emits (baseId, true)
    const nativeCheck = root.querySelector<HTMLInputElement>('input[type="checkbox"][data-base-id="kb-native"]')
    expect(nativeCheck?.checked).toBe(false)
    await act(async () => { nativeCheck?.click() })
    expect(onToggleBase).toHaveBeenCalledWith('kb-native', true)
  })
})
