/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { OperationStepReceipt } from '../../src/domain/evo-contracts.js'
import { createExtensionsController, type ExtensionsController, type ExtensionsControllerSnapshot, type ExtensionsRead } from '../../src/product/app/desktop/extensions/extensions-controller.js'
import { ExtensionsPage } from '../../src/product/app/desktop/extensions/extensions-page.js'
import { PluginMarketBoard } from '../../src/product/app/desktop/extensions/plugin-market.js'
import { WorkflowsPane } from '../../src/product/app/desktop/extensions/workflows-pane.js'
import { UnifiedMarketBoard } from '../../src/product/app/desktop/extensions/unified-market-board.js'
import { SAGE_V2_DS1_CSS } from '../../src/product/app/desktop/ui/styles-v2-ds1.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function mount(element: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => { root.render(element) })
  cleanups.push(() => { act(() => root.unmount()); host.remove() })
  return host
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

const CACHED_READ: Extract<ExtensionsRead, { kind: 'read' }> = {
  kind: 'read',
  capturedAt: '2026-12-20T09:00:00.000Z',
  runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
  categories: {
    plugins: {
      state: 'read',
      count: 3,
      code: null,
      items: [
        { id: 'ppt-gen', displayName: 'PPT 生成', version: '1.4', origin: 'user' },
        { id: 'sheet-kit', displayName: '表格处理', version: '1.2', origin: 'user' },
        { id: 'nexscope', displayName: '@nexscope/dsh-nexscope', version: '2.1.0', origin: 'user' },
      ],
    },
    skills: { state: 'read', count: 0, code: null, items: [] },
    connectors: { state: 'read', count: 0, code: null, items: [] },
    agents: { state: 'read', count: 0, code: null, items: [] },
  },
}

describe('Wave M5 Extensions (A14b, A14c, A20b, A21b, A01, A20, A01p, A16b, 45/98-E4)', () => {
  it('A14b: renders centered StatePanel on initial read failure with [重试] and [查看诊断]', async () => {
    const onOpenDiagnostics = vi.fn()
    const refresh = vi.fn(async (): Promise<ExtensionsRead> => ({ kind: 'unavailable', code: 'extensions-store-unavailable' }))
    const controller: ExtensionsController = {
      snapshot: () => ({ read: { kind: 'unavailable', code: 'extensions-store-unavailable' } }),
      subscribe: () => () => undefined,
      refresh,
    }
    const host = await mount(createElement(ExtensionsPage, { controller, onOpenDiagnostics }))
    const panel = host.querySelector('[data-m5-screen="a14b"] .state-panel')!
    expect(panel).not.toBeNull()
    expect(panel.textContent).toContain('扩展暂时无法读取')
    expect(panel.textContent).toContain('本机扩展目录读取失败，已安装的扩展仍在运行。可以重试，或查看诊断信息。')
    const buttons = [...panel.querySelectorAll('button')]
    expect(buttons.map((b) => b.textContent)).toEqual(['重试', '查看诊断'])
    await act(async () => { buttons[1]!.click() })
    expect(onOpenDiagnostics).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-extensions-diagnostics="open"]')).not.toBeNull()
    expect(host.textContent).not.toContain('暂无已安装扩展')
  })

  it('A14c: keeps cached 3-card list and shows single-line refresh-failed banner', async () => {
    let calls = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1
      if (calls === 1) {
        return Response.json({
          state: 'read',
          capturedAt: CACHED_READ.capturedAt,
          runtime: CACHED_READ.runtime,
          entries: {
            plugins: { state: 'read', items: CACHED_READ.categories.plugins.items },
            skills: { state: 'read', items: [] },
            connectors: { state: 'read', items: [] },
            agents: { state: 'read', items: [] },
          },
        })
      }
      return Response.json({ code: 'extensions-store-unavailable', stage: 'local-system', retryable: true, correlation: 'corr:m5-a14c' })
    }))

    const controller = createExtensionsController()
    const host = await mount(createElement(ExtensionsPage, { controller }))
    await flush()
    expect(host.querySelectorAll('[data-extension-id]')).toHaveLength(3)
    expect(host.textContent).toContain('Nexscope')
    expect(host.textContent).toContain('v2.1.0')
    expect(host.textContent).not.toContain('@nexscope/dsh-nexscope')

    await act(async () => { await controller.refresh() })
    await flush()
    const banner = host.querySelector('[data-m5-screen="a14c"]')!
    expect(banner).not.toBeNull()
    expect(banner.textContent).toContain('刷新失败：列表显示的是上次读取的结果。')
    expect(banner.querySelector('button')?.textContent).toBe('重试')
    expect(host.querySelectorAll('[data-extension-id]')).toHaveLength(3)
    expect(host.textContent).toContain('PPT 生成')
    expect(host.textContent).toContain('表格处理')
    expect(host.textContent).toContain('Nexscope')

    // Stub snapshot path used by web-harness presets
    const snap: ExtensionsControllerSnapshot = {
      read: { kind: 'unavailable', code: 'extensions-store-unavailable' },
      lastRead: CACHED_READ,
      refreshFailed: true,
      refreshErrorCode: 'extensions-store-unavailable',
    }
    const stubHost = await mount(createElement(ExtensionsPage, {
      controller: {
        snapshot: () => snap,
        subscribe: () => () => undefined,
        refresh: async () => snap.read,
      },
    }))
    expect(stubHost.querySelector('[data-m5-screen="a14c"]')).not.toBeNull()
    expect(stubHost.querySelectorAll('[data-extension-id]')).toHaveLength(3)
  })

  it('A20b & A21b: list install failure shows persistent danger FloatingToast; drawer failure shows inline red error beneath [重试安装] with NO Toast', async () => {
    const installWriter = vi.fn(async () => ({ kind: 'unavailable' as const, code: 'plugin-install-verification-failed' }))
    const host = await mount(createElement(PluginMarketBoard, {
      query: '',
      category: '全部',
      installReader: async () => ({ kind: 'read', job: null, installs: [] }),
      installWriter,
    }))
    await flush()

    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="安装 BrowserSkill"]')?.click()
    })
    await flush()
    const toast = host.querySelector('.sg-toast[data-toast-tone="danger"][role="alert"]')!
    expect(toast).not.toBeNull()
    expect(toast.textContent).toContain('「BrowserSkill」安装失败：本地扩展目录校验未通过')
    expect(toast.querySelector('button[aria-label="重试"]')).not.toBeNull()
    expect(toast.querySelector('button[aria-label="关闭提示"]')).not.toBeNull()
    expect(SAGE_V2_DS1_CSS).toContain('.sage-desktop .sg-toast { border-radius: 14px; min-height: 44px; }')

    // Open drawer for BrowserSkill (A21b) -> NO bottom-right Toast, inline error beneath [重试安装]
    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="查看 BrowserSkill 详情"]')?.click()
    })
    expect(host.querySelector('.sg-toast')).toBeNull()
    const drawer = host.querySelector('section.plugin-drawer[data-market-drawer="browser-skill"]')!
    expect(drawer).not.toBeNull()
    const retryBtn = drawer.querySelector<HTMLButtonElement>('button[aria-label="抽屉安装 BrowserSkill"]')!
    expect(retryBtn.textContent).toBe('重试安装')
    const inlineErr = drawer.querySelector('[data-install-error-inline="true"]')!
    expect(inlineErr).not.toBeNull()
    expect(inlineErr.textContent).toContain('安装失败：')
  })

  it('A20 & A01p: installable market filters installed & Seller Protocol; prelaunch renders silent blank space without StatePanel', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input)
      if (url.includes('mode=sources')) {
        return Response.json({
          state: 'read',
          config: { activePluginSourceId: 'sage-official', activeSkillSourceId: 'sage-official', sources: [] },
        })
      }
      return Response.json({
        state: 'read',
        kind: 'plugin',
        source: { id: 'sage-official', kind: 'plugin', name: 'Sage 官方源', adapter: 'builtin', url: null, builtin: true, description: '' },
        categories: ['全部'],
        total: 3,
        nextOffset: null,
        items: [
          { id: 'seller-protocol', kind: 'plugin', sourceId: 'sage-official', name: 'dsh-plugin-seller-protocol', displayName: 'Seller Protocol', summary: '', category: '电商运营', author: null, version: '1.0.0', trust: 'verified', peerStatus: 'ok', installable: true, nonInstallableReason: null, blacklistedReason: null, exclusiveOwnerWarning: null, permissions: '', homepage: null, manualHint: null },
          { id: 'nexscope', kind: 'plugin', sourceId: 'sage-official', name: '@nexscope/dsh-nexscope', displayName: '@nexscope/dsh-nexscope', summary: '选品', category: '数据分析', author: null, version: '2.1.0', trust: 'official', peerStatus: 'ok', installable: true, nonInstallableReason: null, blacklistedReason: null, exclusiveOwnerWarning: null, permissions: '', homepage: null, manualHint: null },
          { id: 'browser-skill', kind: 'plugin', sourceId: 'sage-official', name: '@wxg-prc-cpg/browser-skill-dsh-plugin', displayName: 'BrowserSkill', summary: '网页浏览', category: '自动化', author: null, version: '2.1.0', trust: 'official', peerStatus: 'ok', installable: true, nonInstallableReason: null, blacklistedReason: null, exclusiveOwnerWarning: null, permissions: '', homepage: null, manualHint: null },
        ],
      })
    }))

    const marketHost = await mount(createElement(UnifiedMarketBoard, {
      assetKind: 'plugin',
      query: '',
      pluginProjection: {
        preinstalled: [],
        totalCount: 2,
        activeCount: 0,
        pendingRestartCount: 0,
        community: [
          {
            id: 'browser-skill', packageName: '@wxg-prc-cpg/browser-skill-dsh-plugin', displayName: 'BrowserSkill',
            tier: 'community', originLabel: '社区市场', category: '自动化', version: '2.1.0', summary: '', contributions: '',
            permissions: '', lifecycleState: 'error', runtimeDetail: '安装失败', readOnly: false, generation: null,
            errorCode: 'plugin-install-verification-failed', homepage: null, extensionPoints: [], declaredSkills: [],
            declaredConnectors: [], declaredTools: [], capabilityCounts: { skills: null, connectors: null, builtinTools: null },
          },
          {
            id: 'nexscope', packageName: '@nexscope/dsh-nexscope', displayName: 'Nexscope',
            tier: 'community', originLabel: '社区市场', category: '数据分析', version: '2.1.0', summary: '', contributions: '',
            permissions: '', lifecycleState: 'installing', runtimeDetail: '安装中', readOnly: false, generation: null,
            errorCode: null, homepage: null, extensionPoints: [], declaredSkills: [],
            declaredConnectors: [], declaredTools: [], capabilityCounts: { skills: null, connectors: null, builtinTools: null },
          },
        ],
      },
    }))
    await flush()
    expect(marketHost.textContent).not.toContain('Seller Protocol')
    const bsInstallBtn = marketHost.querySelector<HTMLButtonElement>('button[aria-label="安装 BrowserSkill"]')!
    expect(bsInstallBtn).not.toBeNull()
    expect(bsInstallBtn.disabled).toBe(false)
    expect(bsInstallBtn.textContent).toBe('安装')
    await act(async () => {
      marketHost.querySelector<HTMLButtonElement>('#market-view-tab-installable')!.click()
    })
    await flush()
    const officialInfoBtn = marketHost.querySelector<HTMLButtonElement>('button[aria-label="查看官方源与生效说明"]')
    expect(officialInfoBtn).not.toBeNull()
    await act(async () => {
      officialInfoBtn!.click()
    })
    await flush()
    const combinedMarketText = `${marketHost.textContent ?? ''} ${document.body.textContent ?? ''}`
    expect(combinedMarketText).toContain('仅展示 Sage 官方源')
    expect(combinedMarketText).toContain('配置修改需重启生效')
    expect(marketHost.textContent).toContain('Nexscope')
    expect(marketHost.textContent).toContain('BrowserSkill')
    expect(marketHost.textContent).not.toContain('@nexscope/dsh-nexscope')

    const prelaunchHost = await mount(createElement(ExtensionsPage, { initialTab: '市场', marketPrelaunch: true }))
    expect(prelaunchHost.querySelector('h1')?.textContent).toBe('扩展管理')
    expect(prelaunchHost.querySelector('[role="tablist"][aria-label="扩展类型"]')).not.toBeNull()
    expect(prelaunchHost.querySelector('[data-m5-screen="a01p"]')).not.toBeNull()
    expect(prelaunchHost.querySelector('.state-panel')).toBeNull()
    expect(prelaunchHost.querySelector('.market-snapshot-card')).toBeNull()
  })

  it('A01, A16b & 45/98-E4: workflow card footers, builtin solid disabled & uninstall impact + receipts, 53-seat skill experts', async () => {
    const wfHost = await mount(createElement(WorkflowsPane))
    const liveCard = wfHost.querySelector('[data-workflow-slug="user-sentiment-analysis"]')!
    expect(liveCard.textContent).toContain('示例试跑（免授权）')
    expect(liveCard.textContent).toContain('使用')
    const comingCard = wfHost.querySelector('[data-workflow-slug="product-storyboard"]')!
    expect(comingCard.textContent).toContain('查看详情')
    expect(comingCard.textContent).toContain('登记需求')
    expect(comingCard.querySelector<HTMLButtonElement>('.wf-signup-cta')?.disabled).toBe(false)

    const receipts: readonly OperationStepReceipt[] = [
      { operationId: 'op-m5-1', stepKey: 'save_config', state: 'succeeded', retainedObjectSummary: '已停用 2 项技能', retryableSingleStep: false },
      { operationId: 'op-m5-1', stepKey: 'revoke_auth', state: 'failed', retainedObjectSummary: '钥匙串忙碌', retryableSingleStep: true },
      { operationId: 'op-m5-1', stepKey: 'verify_auth', state: 'unknown_timeout', retainedObjectSummary: '请求超时', retryableSingleStep: false },
    ]
    const readWithRuntime: ExtensionsRead = {
      kind: 'read',
      capturedAt: '2026-12-20T09:00:00.000Z',
      runtime: { state: 'read', entries: [{ entryId: 'e-nx', moduleName: '@nexscope/dsh-nexscope', enabled: true, fiberPhase: 'active', patchId: 'nexscope', readOnlyReason: null }] },
      categories: {
        plugins: { state: 'read', count: 1, code: null, items: [{ id: 'nexscope', displayName: '@nexscope/dsh-nexscope', version: '2.1.0', origin: 'user', declaredSkills: ['竞品抓取'], declaredConnectors: ['nexscope-api'] }] },
        skills: { state: 'read', count: 0, code: null, items: [] },
        connectors: { state: 'read', count: 0, code: null, items: [] },
        agents: { state: 'read', count: 0, code: null, items: [] },
      },
    }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'unavailable' }, { status: 404 })))

    const impactHost = await mount(createElement(ExtensionsPage, {
      controller: { snapshot: () => ({ read: readWithRuntime }), subscribe: () => () => undefined, refresh: async () => readWithRuntime },
      initialTab: '扩展包',
      initialPluginId: 'nexscope',
      initialUninstallConfirm: true,
      initialPluginReceipts: receipts,
    }))
    await flush()
    const drawer = impactHost.querySelector('section.plugin-drawer')!
    expect(impactHost.textContent).toContain('停用并卸载「Nexscope」？')
    expect(impactHost.textContent).toContain('一并停用的技能')
    expect(impactHost.textContent).toContain('一并停用的连接器')
    expect(drawer.textContent).toContain('部分成功')
    expect(drawer.textContent).toContain('单步重试')
    expect(drawer.textContent).toContain('结果待核对')
    expect(drawer.textContent).toContain('核对结果')

    const builtinHost = await mount(createElement(ExtensionsPage, {
      controller: { snapshot: () => ({ read: readWithRuntime }), subscribe: () => () => undefined, refresh: async () => readWithRuntime },
      initialTab: '扩展包',
      initialPluginId: 'office-kit',
    }))
    await flush()
    const locked = builtinHost.querySelector<HTMLButtonElement>('button.plugin-uninstall-locked')!
    expect(locked.textContent).toBe('随内核集成 · 不可卸载')
    expect(locked.disabled).toBe(true)
    expect(locked.getAttribute('title')).toBe('随内核集成，不可卸载')

    const skillHost = await mount(createElement(ExtensionsPage, { initialTab: '技能' }))
    const skillCardBtn = skillHost.querySelector<HTMLButtonElement>('article[data-extension-id="ecommerce-quarterly-strategy"] button[aria-label^="查看 "]')!
    await act(async () => { skillCardBtn.click() })
    const expertChips = [...skillHost.querySelectorAll('.review-expert')].map((el) => el.textContent)
    expect(expertChips.length).toBeGreaterThan(0)
    expect(expertChips.every((t) => /^\p{L} · /u.test(t ?? ''))).toBe(true)
    expect(skillHost.textContent).not.toContain('言觅')
  })
})
