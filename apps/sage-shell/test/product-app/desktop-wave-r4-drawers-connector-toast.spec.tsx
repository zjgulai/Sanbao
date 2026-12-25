/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ExtensionsPage } from '../../src/product/app/desktop/extensions/extensions-page.js'
import { McpFormV2, type McpFormV2Draft } from '../../src/product/app/desktop/extensions/mcp-form-v2.js'
import { PluginMarketBoard } from '../../src/product/app/desktop/extensions/plugin-market.js'
import { InboxChannelsDrawer } from '../../src/product/app/desktop/inbox/inbox-channels-drawer.js'
import { DomainTicketsPanel } from '../../src/product/app/desktop/matter/domain-tickets-panel.js'
import { AllTasksPage } from '../../src/product/app/desktop/session/all-tasks-page.js'
import { SessionRailTechDetail } from '../../src/product/app/desktop/session/session-rail-tech-detail.js'
import { StatePanel } from '../../src/product/app/desktop/ui/state-panel.js'
import type { DesktopMatterList } from '../../src/product/app/desktop/client/client.js'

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

const flush = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function setFieldValue(node: HTMLInputElement | HTMLSelectElement, value: string): void {
  const proto = node instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!
  act(() => {
    setter.call(node, value)
    node.dispatchEvent(new Event('input', { bubbles: true }))
    node.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

describe('Wave R4 · A21/45 400px 抽屉、A18b 连接器分步反馈、82/83 提示条与四态、特色面板对齐', () => {
  it('A21: PluginMarketBoard opens MarketPluginDrawer as 400px docked drawer, installs from drawer, and closes on Escape', async () => {
    const installWriter = vi.fn(async (req: { readonly name: string; readonly spec: string; readonly mountId: string }) => ({
      kind: 'accepted' as const,
      job: {
        id: 'job-bs-1',
        name: req.name,
        spec: req.spec,
        mountId: req.mountId,
        phase: 'installed' as const,
        startedAt: '2026-12-13T10:00:00Z',
        finishedAt: '2026-12-13T10:00:02Z',
        generation: 'gen-bs-001',
        code: null,
        detail: null,
        artifactSetDigest: null,
        pairDrift: false,
      },
    }))

    const host = await mount(createElement(PluginMarketBoard, {
      query: '',
      category: '全部',
      installReader: async () => ({ kind: 'read', job: null, installs: [] }),
      installWriter,
    }))
    await flush()

    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="查看 BrowserSkill 详情"]')?.click()
    })
    const drawer = host.querySelector<HTMLElement>('section.plugin-drawer[aria-label="扩展包市场详情 BrowserSkill"]')!
    expect(drawer).not.toBeNull()
    expect(drawer.textContent).toContain('兼容性与受控扩展点')
    expect(drawer.textContent).toContain('启用步骤')
    expect(drawer.textContent).toContain('BrowserSkill')

    await act(async () => {
      drawer.querySelector<HTMLButtonElement>('button[aria-label="抽屉安装 BrowserSkill"]')?.click()
    })
    await flush()
    expect(installWriter).toHaveBeenCalledTimes(1)
    expect(drawer.textContent).toContain('已安装 · 将于重载后生效')

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(host.querySelector('section.plugin-drawer[aria-label="扩展包市场详情 BrowserSkill"]')).toBeNull()
  })

  it('45 / 98_e4: ExtensionsPage keeps skill list visible when opening 400px PresetSkillDetail drawer and closes on Escape', async () => {
    const host = await mount(createElement(ExtensionsPage, { initialTab: '技能' }))
    expect(host.querySelector('[aria-label="预置技能"]')).not.toBeNull()

    const inspectBtn = host.querySelector<HTMLButtonElement>('article[data-extension-id="ecommerce-quarterly-strategy"] button[aria-label^="查看 "]')!
    await act(async () => { inspectBtn.click() })

    expect(host.querySelector('[aria-label="预置技能"]')).not.toBeNull()
    const drawer = host.querySelector<HTMLElement>('section.plugin-drawer[aria-label="技能详情抽屉"]')!
    expect(drawer).not.toBeNull()
    expect(drawer.querySelector('section[aria-label^="技能详情 "]')).not.toBeNull()

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(host.querySelector('section.plugin-drawer[aria-label="技能详情抽屉"]')).toBeNull()
    expect(host.querySelector('[aria-label="预置技能"]')).not.toBeNull()
  })

  it('A18b: McpFormV2 folds advanced custom params for fresh setup, warns on edit, and updates ConnectorStepFeedback live', async () => {
    // 1. Fresh wizard folds custom stdio args inside <details>
    const freshHost = await mount(createElement(McpFormV2, {
      onClose: () => {},
      onProbe: async () => ({ ok: true, durationMs: 12 }),
      onSave: async () => ({ ok: true, restartRequired: true }),
    }))
    const advancedDetails = freshHost.querySelectorAll<HTMLDetailsElement>('details.sg-mcp-advanced')
    expect(advancedDetails.length).toBeGreaterThanOrEqual(2)
    expect(Array.from(advancedDetails).every((el) => !el.open)).toBe(true)
    expect(freshHost.querySelector('[aria-label="分步执行与状态反馈"]')).not.toBeNull()
    expect(freshHost.textContent).not.toContain('变更目标服务或授权账号会影响已关联的外部知识库')

    // 2. Editing existing server shows rebind warning, tracks probe/OAuth/save timeout & retry
    const draft: McpFormV2Draft = {
      serverName: 'feishu-east',
      displayName: '飞书 · 华东运营团队',
      transport: 'streamable-http',
      command: '',
      args: [],
      cwd: '',
      env: [],
      envMode: 'preserve',
      additionalWritableRoots: [],
      url: 'https://open.feishu.cn/mcp/v2/east-ops',
      headers: [],
      autoCreateKnowledgeBase: true,
    }
    const onSave = vi.fn()
      .mockResolvedValueOnce({ ok: false, code: 'mcp-save-timeout' })
      .mockResolvedValueOnce({ ok: true, restartRequired: true })
    const onProbe = vi.fn(async () => ({ ok: true, durationMs: 18, truncated: true }))
    const onOAuthAuthorize = vi.fn(async () => ({
      kind: 'oauth-authorized' as const,
      serverName: 'feishu-east',
      credentialRef: 'OAUTH_FEISHU_EAST',
      resource: 'https://open.feishu.cn/mcp/v2/east-ops',
      expiresAt: null,
    }))

    const editHost = await mount(createElement(McpFormV2, {
      editingServer: draft,
      onClose: () => {},
      onProbe,
      onSave,
      onOAuthAuthorize,
    }))
    expect(editHost.querySelector('.mcp-a18b-rebind-warn')?.textContent).toContain('变更目标服务或授权账号会影响已关联的外部知识库')

    const buttonNamed = (label: string) => Array.from(editHost.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === label)!
    await act(async () => { buttonNamed('测试连接').click() })
    await act(async () => { buttonNamed('浏览器安全登录授权').click() })
    await act(async () => { buttonNamed('保存连接器').click() })
    await flush()

    const steps = editHost.querySelector('[aria-label="分步执行与状态反馈"]')!
    expect(steps.textContent).toContain('测试通过 · 18 ms（已截断')
    expect(steps.textContent).toContain('授权完成（已安全保存到本机）')
    expect(steps.textContent).toContain('结果待核对')

    const retrySaveBtn = editHost.querySelector<HTMLButtonElement>('button[aria-label="仅重试保存配置"]')!
    expect(retrySaveBtn).not.toBeNull()
    await act(async () => { retrySaveBtn.click() })
    await flush()
    expect(onSave).toHaveBeenCalledTimes(2)
    expect(steps.textContent).toContain('配置已保存 · 待重启生效')
  })

  it('82 / 83 & Sage-unique panels: renders AllTasksPage Undo/Failure toast, 4-state StatePanel, and polished Sage panels', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ state: 'batch' }))
      .mockResolvedValueOnce(Response.json({ state: 'batch' }))
      .mockResolvedValueOnce(Response.json({ state: 'refused', code: 'caller-denied' }))
    vi.stubGlobal('fetch', fetchMock)

    const list: DesktopMatterList = {
      state: 'read',
      code: null,
      counts: { action: 1, inProgress: 0, acceptance: 0 },
      items: [{
        itemId: 'item-1',
        matterRef: 'm-1',
        title: '德站库存核查',
        workspaceRef: 'ws-1',
        workspaceTitle: 'Amazon DE',
        partition: 'action',
        triggers: [],
        acceptanceCandidateCount: 0,
        lifecycle: 'active',
        updatedAt: '2026-12-13T09:00:00Z',
        pinned: false,
        unread: false,
      }],
    }
    const onChanged = vi.fn()
    const tasksHost = await mount(createElement(AllTasksPage, {
      list,
      navigate: () => {},
      onChanged,
    }))

    await act(async () => {
      tasksHost.querySelector<HTMLInputElement>('input[type="checkbox"][aria-label="选择任务 德站库存核查"]')?.click()
    })
    await act(async () => {
      tasksHost.querySelector<HTMLButtonElement>('button[aria-label="批量归档所选事项"]')?.click()
    })
    await act(async () => {
      tasksHost.querySelector<HTMLButtonElement>('button[aria-label="确认批量归档"]')?.click()
    })
    await flush()

    const undoToast = tasksHost.querySelector('.sg-toast[data-toast-tone="undo"]')!
    expect(undoToast).not.toBeNull()
    expect(undoToast.textContent).toContain('已归档 1 个任务')

    await act(async () => {
      undoToast.querySelector<HTMLButtonElement>('button[aria-label="撤销"]')?.click()
    })
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(onChanged).toHaveBeenCalledTimes(2)
    expect(tasksHost.querySelector('.sg-toast')).toBeNull()

    // Failure toast stays persistent until dismissed
    await act(async () => {
      tasksHost.querySelector<HTMLInputElement>('input[type="checkbox"][aria-label="选择任务 德站库存核查"]')?.click()
    })
    await act(async () => {
      tasksHost.querySelector<HTMLButtonElement>('button[aria-label="批量归档所选事项"]')?.click()
    })
    await act(async () => {
      tasksHost.querySelector<HTMLButtonElement>('button[aria-label="确认批量归档"]')?.click()
    })
    await flush()

    const dangerToast = tasksHost.querySelector('.sg-toast[data-toast-tone="danger"][role="alert"]')!
    expect(dangerToast).not.toBeNull()
    expect(dangerToast.textContent).toContain('批量归档失败，任务保持原状')
    await act(async () => {
      dangerToast.querySelector<HTMLButtonElement>('button[aria-label="关闭提示"]')?.click()
    })
    expect(tasksHost.querySelector('.sg-toast')).toBeNull()

    // StatePanel 4 states: empty / loading / unavailable / denied
    const stateHost = await mount(createElement('div', null,
      createElement(StatePanel, { tone: 'empty', icon: 'grid', title: '空态' }),
      createElement(StatePanel, { tone: 'loading', icon: 'refresh', title: '加载中', detail: '正在读取…' }),
      createElement(StatePanel, { tone: 'unavailable', icon: 'refresh', title: '不可用', reason: 'store-down' }),
      createElement(StatePanel, { tone: 'denied', icon: 'shield', title: '暂无查看权限', detail: '不泄露对象详情' }),
    ))
    expect(stateHost.querySelector('.state-panel[data-tone="loading"] .state-panel-skeleton')).not.toBeNull()
    expect(stateHost.querySelector('.state-panel[data-tone="denied"]')?.textContent).toContain('暂无查看权限')
    expect(stateHost.querySelector('.state-panel[data-tone="unavailable"][data-reason="store-down"]')).not.toBeNull()

    // Sage-unique panels alignment
    const sagePanelsHost = await mount(createElement('div', null,
      createElement(DomainTicketsPanel, {
        domain: { state: 'read', sources: [], tickets: [] },
      }),
      createElement(InboxChannelsDrawer, {
        open: true,
        onClose: () => {},
        messagesSlot: createElement('div'),
        channelsSlot: createElement('div'),
      }),
      createElement(SessionRailTechDetail, {
        sections: [{ id: 'jobs', label: '后台任务', content: createElement('div') }],
      }),
    ))
    expect(sagePanelsHost.textContent).toContain('0 条工单 · 0 个来源')
    expect(sagePanelsHost.textContent).toContain('支持飞书与企业微信外部消息接入')
    expect(sagePanelsHost.textContent).toContain('技术详情（1）')

    // Keep setFieldValue helper referenced if needed in future expansions
    expect(typeof setFieldValue).toBe('function')
  })
})
