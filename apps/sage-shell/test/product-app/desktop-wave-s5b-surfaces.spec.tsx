/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { InstalledPluginDetail } from '../../src/product/app/desktop/extensions/installed-plugins-section.js'
import { ExtensionsPage } from '../../src/product/app/desktop/extensions/extensions-page.js'
import type { ExtensionsController } from '../../src/product/app/desktop/extensions/extensions-controller.js'
import { PluginMarketBoard } from '../../src/product/app/desktop/extensions/plugin-market.js'
import { PresetSkillGroups } from '../../src/product/app/desktop/extensions/preset-skills-view.js'
import { WorkflowsPane } from '../../src/product/app/desktop/extensions/workflows-pane.js'
import { StoreRunPanel } from '../../src/product/app/desktop/extensions/store-run-panel.js'
import {
  NewExpertWizardPage,
  evaluateExpertDraftSandbox,
} from '../../src/product/app/desktop/experts/new-expert-wizard-page.js'
import { ExpertProfileView } from '../../src/product/app/desktop/experts/expert-profile-view.js'
import { KnowledgeAuthScopeView } from '../../src/product/app/desktop/knowledge/knowledge-auth-scope-view.js'
import { CreateMcpKnowledgeDialog } from '../../src/product/app/desktop/knowledge/mcp-kb-create-dialog.js'
import { EXPERT_REGISTRY } from '../../src/product/expert-registry.generated.js'
import type { InstalledPluginView } from '../../src/product/plugin-inventory-projection.js'
import type { OperationStepReceipt } from '../../src/domain/evo-contracts.js'
import type { DesktopMatterList, DesktopReadoutKnowledge } from '../../src/product/app/desktop/client/client.js'
import type { DesktopMcpServer } from '../../src/product/app/desktop/extensions/mcp-actions.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

async function mount(node: React.ReactElement): Promise<HTMLElement> {
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => { root.render(node) })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function click(el: Element | null | undefined): Promise<void> {
  expect(el).not.toBeNull()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
  await flush()
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  act(() => {
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function samplePlugin(overrides: Partial<InstalledPluginView> = {}): InstalledPluginView {
  return {
    id: 'plugin-browser-skill',
    packageName: '@wxg-prc-cpg/browser-skill-dsh-plugin',
    displayName: 'BrowserSkill',
    tier: 'community',
    originLabel: '社区市场',
    category: '自动化',
    version: '1.0.0',
    summary: '浏览器自动化扩展',
    contributions: '1 技能 · 1 连接器',
    permissions: '本地操作',
    lifecycleState: 'active',
    runtimeDetail: '运行时已激活',
    readOnly: false,
    generation: 'gen-20261213-01',
    errorCode: null,
    homepage: null,
    extensionPoints: ['system_tools'],
    declaredSkills: ['shop-audit'],
    declaredConnectors: ['kb-agent-qa'],
    declaredTools: ['bsk_open'],
    capabilityCounts: { skills: 1, connectors: 1, builtinTools: 1 },
    ...overrides,
  }
}

const READOUT_KB: DesktopReadoutKnowledge = {
  state: 'read',
  bases: [
    {
      baseId: 'kb-personal-1',
      name: '个人复盘笔记',
      kind: 'local',
      scope: 'user',
      workspaceRefs: [],
      documentCount: 4,
      updatedAt: '2026-12-10T09:00:00.000Z',
      path: '/sage/kb/personal-1',
      ownershipScope: 'personal',
      citationEnabled: true,
    },
    {
      baseId: 'kb-domain-mcp',
      name: 'Amazon 广告投放库',
      kind: 'mcp',
      scope: 'workspace',
      workspaceRefs: ['ws-1'],
      documentCount: 0,
      updatedAt: '2026-12-12T08:00:00.000Z',
      path: 'mcp://kb-agent-qa',
      ownershipScope: 'business_domain',
      citationEnabled: true,
      mcpBinding: {
        mcpServerName: 'kb-agent-qa',
        usageProtocol: '优先检索广告报表',
        unavailableFallbackText: '暂不可用',
        recommendedPresetRef: 'kb-agent-qa',
      },
    },
    {
      baseId: 'kb-sage-pack',
      name: 'Sage 官方合规词典',
      kind: 'local',
      scope: 'user',
      workspaceRefs: [],
      documentCount: 18,
      updatedAt: '2026-12-11T11:00:00.000Z',
      path: '/sage/kb/sage-pack',
      ownershipScope: 'sage_pack',
      citationEnabled: false,
    },
  ],
  repoWiki: { projects: [] },
  expertKnowledgeBindings: [],
}

describe('Wave S5B Pillar 1: Extensions parity & C9 jargon removal', () => {
  it('wires OperationReceiptPanel retry/reconcile callbacks, shows affectedKnowledgeBases, and strips 世代/物化 copy', async () => {
    const receipts: readonly OperationStepReceipt[] = [
      { operationId: 'op-plugin-1', stepKey: 'save_connection', state: 'succeeded', retryableSingleStep: false, retainedObjectSummary: '清单已写入' },
      { operationId: 'op-plugin-1', stepKey: 'bind_expert', state: 'failed', retryableSingleStep: true, reasonCode: 'operation-retry-failed' },
      { operationId: 'op-plugin-1', stepKey: 'verify_runtime', state: 'unknown_timeout', retryableSingleStep: false },
    ]
    const onRetryStep = vi.fn()
    const onReconcile = vi.fn()
    const container = await mount(createElement(InstalledPluginDetail, {
      plugin: samplePlugin(),
      onBack: () => undefined,
      onAction: () => undefined,
      receipts,
      onRetryStep,
      onReconcile,
      affectedKnowledgeBases: ['Amazon 广告投放库'],
      receiptNotice: '等待重试或核对步骤回执。',
    }))

    expect(container.textContent).not.toContain('世代')
    expect(container.textContent).not.toContain('物化')
    expect(container.textContent).toContain('版本批次')

    await click(container.querySelector('button[aria-label="单步重试 绑定专家"]'))
    expect(onRetryStep).toHaveBeenCalledWith(expect.objectContaining({ operationId: 'op-plugin-1', stepKey: 'bind_expert' }))

    await click(container.querySelector('button[aria-label="核对结果 核对运行状态"]'))
    expect(onReconcile).toHaveBeenCalledWith(expect.objectContaining({ operationId: 'op-plugin-1', stepKey: 'verify_runtime' }))

    await click(container.querySelector('button[aria-label="卸载"]'))
    const impact = container.querySelector('[aria-label="卸载影响面"]')
    expect(impact?.textContent).toContain('受影响的知识库')
    expect(impact?.textContent).toContain('Amazon 广告投放库')
    expect(impact?.textContent).toContain('远端业务资料不受影响，已生成的任务成果与本地知识快照保留；修改将在重启后生效。')
  })

  it('renders pending-restart banner (without status role), 6 connector categories, pinned saved connections, and truth badges', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/.sage/extensions/mcp') {
        return Response.json({
          state: 'read',
          mountNote: '下次启动时挂载',
          servers: [
            {
              id: 'srv-amz',
              serverName: 'amazon-seller-us',
              displayName: 'Amazon 美区店铺',
              connectorType: 'amazon-seller',
              verifiedAccountSummary: 'US Store #1042',
              authState: 'authorized',
              permissionTier: 'read_only',
              boundKnowledgeBaseIds: ['kb-domain-mcp', 'kb-2'],
              transport: 'streamable-http',
              state: 'saved',
              tools: ['get_orders'],
            },
            {
              id: 'srv-feishu',
              serverName: 'feishu-alerts',
              displayName: '飞书告警群',
              connectorType: 'feishu',
              authState: 'reauth_required',
              permissionTier: 'draft_write',
              transport: 'streamable-http',
              state: 'mounted',
              tools: ['send_draft'],
            },
          ],
        })
      }
      if (url === '/.sage/extensions/plugin-install-status') {
        return Response.json({ kind: 'unavailable', code: 'plugin-install-status-unavailable' })
      }
      return Response.json({ state: 'unavailable' })
    }))

    const controller: ExtensionsController = {
      snapshot: () => ({
        read: {
          kind: 'read',
          capturedAt: '2026-12-13T00:00:00.000Z',
          runtime: { state: 'unavailable', code: 'plugin-inventory-unavailable' },
          categories: {
            plugins: { state: 'read', count: 0, code: null, items: [] },
            skills: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
            connectors: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
            agents: { state: 'unavailable', count: null, code: 'extensions-home-absent', items: [] },
          },
        },
        loading: false,
      }),
      refresh: async () => undefined,
      subscribe: () => () => undefined,
    }

    const container = await mount(createElement(ExtensionsPage, {
      controller,
      initialTab: '连接器',
    }))
    await flush()

    const banner = container.querySelector('[data-pending-restart="true"]')
    expect(banner).not.toBeNull()
    expect(banner?.getAttribute('role')).toBe('region')
    expect(banner?.textContent).toContain('1 项扩展或连接变更待重启生效')
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1)

    const savedSection = container.querySelector('section[aria-label="已保存的连接"]')
    const builtinSection = container.querySelector('section[aria-label="内置连接器"]')
    expect(savedSection).not.toBeNull()
    expect(builtinSection).not.toBeNull()
    expect(Boolean(savedSection!.compareDocumentPosition(builtinSection!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)

    expect(savedSection!.textContent).toContain('US Store #1042')
    expect(savedSection!.textContent).toContain('已授权')
    expect(savedSection!.textContent).toContain('需重新授权')
    expect(savedSection!.textContent).toContain('写草稿')
    expect(savedSection!.textContent).toContain('已绑知识库 · 2')

    const categoryGroup = container.querySelector('[aria-label="连接器系统类型筛选"]')!
    expect(categoryGroup.querySelectorAll('button')).toHaveLength(7)

    const imChip = [...categoryGroup.querySelectorAll('button')].find((b) => b.textContent?.startsWith('社媒与消息'))!
    await click(imChip)
    expect(container.querySelector('section[aria-label="已保存的连接"]')?.textContent).toContain('飞书告警群')
    expect(container.querySelector('section[aria-label="已保存的连接"]')?.textContent).not.toContain('Amazon 美区店铺')
  })

  it('shows card-level dependency blocking & solid disabled declaration buttons in PresetSkillGroups, and folds peerNote in PluginMarketBoard', async () => {
    const onOpenConnectorSetup = vi.fn()
    const skillCatalog = (await import('../../src/product/app/desktop/extensions/preset-skills.js')).presetSkillCatalog()
    const targetSkill = skillCatalog.byId.get('ecommerce-quarterly-strategy')!
    const targetExpertId = targetSkill.experts[0]!.id
    const skillsContainer = await mount(createElement(PresetSkillGroups, {
      query: '电商季度战略',
      onOpen: () => undefined,
      onUseSkill: () => undefined,
      readoutKnowledge: {
        state: 'read',
        bases: [],
        repoWiki: { projects: [] },
        expertKnowledgeBindings: [{
          expertId: targetExpertId,
          baseId: 'kb-mcp-required',
          serverName: 'amazon-seller',
          displayName: 'Amazon Seller Central',
          role: 'primary',
          enabled: true,
          origin: 'recommended',
          configured: false,
        }],
      },
      mcpServers: [],
      mcpCatalogRead: true,
      onOpenConnectorSetup,
    }))
    const card = skillsContainer.querySelector('article[data-extension-id="ecommerce-quarterly-strategy"]')
    expect(card?.textContent).toContain('依赖缺失')
    await click(card?.querySelector('button[aria-label="去连接器处理 电商季度战略 依赖"]'))
    expect(onOpenConnectorSetup).toHaveBeenCalledTimes(1)

    const marketContainer = await mount(createElement(PluginMarketBoard, {
      query: '',
      category: '全部',
      installReader: async () => ({ kind: 'unavailable', code: 'plugin-install-status-unavailable' }),
    }))
    await flush()
    const collapsedDetails = marketContainer.querySelectorAll('details[data-tech-detail="true"]')
    expect(collapsedDetails.length).toBeGreaterThan(0)
    expect(collapsedDetails[0]?.querySelector('summary')?.textContent).toBe('兼容性验证详情')
    expect(marketContainer.querySelector('.market-card-facts')?.textContent).not.toContain('兼容说明')
  })
})

describe('Wave S5B Pillar 2: Workflows default catalog & draft export / deliverables navigation', () => {
  it('renders live sentiment workflow + honest coming-soon scenario cards and scenario filters when catalog prop is omitted', async () => {
    const container = await mount(createElement(WorkflowsPane, {
      onOpenMarket: () => undefined,
    }))

    expect(container.querySelectorAll('.wf-card').length).toBe(8)
    expect(container.textContent).toContain('用户情绪分析')
    expect(container.textContent).toContain('新品机会点洞察')
    expect(container.textContent).toContain('用户口碑净推荐推算')
    expect(container.textContent).toContain('广告投放漏斗诊断')

    const adChip = [...container.querySelectorAll('[aria-label="经营场景筛选"] button')].find((b) => b.textContent === '店铺增长与促销')!
    await click(adChip)
    expect(container.querySelectorAll('.wf-card').length).toBe(1)
    expect(container.querySelector('.wf-card')?.getAttribute('data-workflow-slug')).toBe('ad-diagnosis')
    const comingBtn = container.querySelector<HTMLButtonElement>('.wf-card .wf-signup-cta')!
    expect(comingBtn.disabled).toBe(false)
    expect(comingBtn.textContent).toBe('登记需求')

    const replenishChip = [...container.querySelectorAll('[aria-label="经营场景筛选"] button')].find((b) => b.textContent === '补货、采购与履约')!
    await click(replenishChip)
    expect(container.querySelectorAll('.wf-card').length).toBe(0)
    expect(container.textContent).toContain('即将开放 · 可先和牵头专家聊聊')
  })

  it('gates 导出文件 on copyUnlocked and invokes onExportDraft / onOpenDeliverables', async () => {
    const onExportDraft = vi.fn()
    const onOpenDeliverables = vi.fn()
    const container = await mount(createElement(StoreRunPanel, {
      estimate: { state: 'unavailable' },
      quote: null,
      run: {
        runId: 'R-S5B-1',
        state: 'delivered',
        sampleSize: 64,
        sampleTier: 'ok',
        failureCode: '',
        charged: 0,
        beta: true,
        appealDeadline: new Date(Date.now() + 86_400_000).toISOString(),
        deliverables: [{ kind: 'report', filename: 'report.md', size: 120, url: 'https://example.invalid/report.md' }],
      },
      busy: false,
      message: null,
      onEstimate: () => undefined,
      onQuote: () => undefined,
      onStart: () => undefined,
      onWidenTo90Days: () => undefined,
      onAppeal: () => undefined,
      handoffs: [
        { key: 'a', expertId: 'AGT-022', expertName: '觅位', label: '选品', gated: true },
        { key: 'b', expertId: 'AGT-039', expertName: '同行', label: '竞品', gated: true },
      ],
      drafts: [
        { draftId: 'd-pending', insightKey: 'a', expertId: 'AGT-022', state: 'lvh_reviewing', title: '未复核草稿', canCopy: false },
        { draftId: 'd-ready', insightKey: 'b', expertId: 'AGT-039', state: 'reviewed_ready', title: '竞品应对草稿', canCopy: true },
      ],
      onExportDraft,
      onOpenDeliverables,
    }))

    const pendingExport = container.querySelector<HTMLButtonElement>('button[aria-label="导出文件 未复核草稿"]')!
    const readyExport = container.querySelector<HTMLButtonElement>('button[aria-label="导出文件 竞品应对草稿"]')!
    expect(pendingExport.disabled).toBe(true)
    expect(pendingExport.className).toContain('plugin-uninstall-locked')
    expect(readyExport.disabled).toBe(false)

    await click(readyExport)
    expect(onExportDraft).toHaveBeenCalledWith('d-ready', '竞品应对草稿')

    await click(container.querySelector('button[aria-label="在成果中打开"]'))
    expect(onOpenDeliverables).toHaveBeenCalledTimes(1)
  })
})

describe('Wave S5B Pillar 3: Expert sandbox context & real KPI / collaboration graph', () => {
  it('evaluates sandbox with real KB & MCP context while preserving backward compatibility', async () => {
    const servers: readonly DesktopMcpServer[] = [{
      id: 's1', serverName: 'amazon-seller', transport: 'streamable-http', state: 'saved', tools: [],
    }]
    const report = evaluateExpertDraftSandbox(
      {
        name: '欧规顾问',
        role: '合规专家',
        duty: '核查包装法条款',
        style: '结构化结论',
        skills: ['demand-analysis'],
        tools: ['外部连接'],
        knowledge: 'Amazon 广告投放库',
      },
      { readoutKnowledge: READOUT_KB, mcpServers: servers },
    )
    expect(report.passed).toBe(true)
    expect(report.checks[1]?.detail).toContain('本机当前已接入 3 座知识库，匹配 1 座')
    expect(report.checks[2]?.detail).toContain('当前尚未挂载可用连接器')

    const wizard = await mount(createElement(NewExpertWizardPage, { readoutKnowledge: READOUT_KB }))
    for (let i = 0; i < 5; i += 1) {
      await click(wizard.querySelector('button[aria-label="下一步"]'))
    }
    setInputValue(wizard.querySelector<HTMLInputElement>('input[aria-label="沙盒测试输入"]')!, '核查德国包装法')
    await click(wizard.querySelector('button[aria-label="发送沙箱测试"]'))
    const preview = wizard.querySelector('[aria-label="沙盒测试回复"]')
    expect(preview?.textContent).toContain('仅本地确定性校验')
    expect(preview?.textContent).toContain('核查德国包装法')
    expect(preview?.textContent).toContain('已声明 ≠ 已加载')
  })

  it('renders ExpertProfileView real KPI overview, related matters, and live 90-day collaboration edges from /.sage/knowledge/graph', async () => {
    const target = EXPERT_REGISTRY.experts[0]!
    const peer = EXPERT_REGISTRY.experts[1]!

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/.sage/knowledge/graph') {
        return Response.json({
          state: 'read',
          entities: [],
          edges: [],
          expertNodes: [],
          collaborationEdges: [{
            fromId: `expert:${target.id}`,
            toId: `expert:${peer.id}`,
            kind: 'executed-handoff',
            count: 3,
            lastSeenAt: '2026-12-12T10:00:00.000Z',
            sources: ['flow-1'],
          }],
          capturedAt: '2026-12-13T00:00:00.000Z',
        })
      }
      return Response.json({ state: 'unavailable' })
    }))

    const matters: DesktopMatterList = {
      state: 'read',
      code: null,
      counts: { action: 0, inProgress: 1, acceptance: 0 },
      items: [{
        itemId: 'm-1',
        matterRef: 'matter-1',
        title: `${target.alias}：Q4 成本盘点`,
        workspaceRef: 'ws-1',
        workspaceTitle: '欧美店',
        partition: 'in-progress',
        triggers: [],
        acceptanceCandidateCount: 0,
        lifecycle: 'active',
        terminal: null,
        expertIds: [target.id],
        updatedAt: '2026-12-12T10:00:00.000Z',
        pinned: false,
        unread: false,
      }],
    }
    const onOpenMatter = vi.fn()
    const onSelectPeer = vi.fn()

    let tab: 'overview' | 'network' = 'overview'
    const container = await mount(createElement(ExpertProfileView, {
      expert: target,
      directoryExperts: EXPERT_REGISTRY.experts,
      customExperts: [],
      customIds: new Set(),
      profileTab: tab,
      onProfileTabChange: (next) => { tab = next },
      onBack: () => undefined,
      onSelectPeer,
      promptText: '测试交办',
      mcpServers: [],
      readoutKnowledge: READOUT_KB,
      matterList: matters,
      onOpenMatter,
      onCustomExpertsChanged: () => undefined,
    }))

    const assembly = container.querySelector('[data-expert-assembly="three-part"]')!
    expect(assembly.textContent).toContain('解绑不删库')
    expect(assembly.textContent).toContain('已选择 ≠ 已加载')
    const partners = container.querySelector('[data-collaborator-network="overview"]')!
    expect(partners.textContent).toContain('律衡')
    expect(partners.textContent).toContain('听澜')
    expect(partners.textContent).toContain('译境')
    expect(partners.textContent).toContain('知量')
    expect(container.querySelector('[data-redacted-count]')).toBeNull()

    const kpi = container.querySelector('[aria-label="专家能力与实绩概览"]')!
    expect(kpi.textContent).toContain('关联事项')
    expect(kpi.textContent).toContain('1 项')
    expect(kpi.textContent).not.toContain('%')

    const relatedCard = container.querySelector('[aria-label="关联事项记录"]')!
    expect(relatedCard.textContent).toContain('Q4 成本盘点')
    await click(relatedCard.querySelector('button[aria-label^="打开关联事项"]'))
    expect(onOpenMatter).toHaveBeenCalledWith('matter-1')

    const networkContainer = await mount(createElement(ExpertProfileView, {
      expert: target,
      directoryExperts: EXPERT_REGISTRY.experts,
      customExperts: [],
      customIds: new Set(),
      profileTab: 'network',
      onProfileTabChange: () => undefined,
      onBack: () => undefined,
      onSelectPeer,
      promptText: '测试交办',
      mcpServers: [],
      onCustomExpertsChanged: () => undefined,
    }))
    await flush()

    const collabList = networkContainer.querySelector('[aria-label="近90天实测协作记录"]')!
    expect(collabList.textContent).toContain(peer.alias)
    expect(collabList.textContent).toContain('实测交接 · 3 次')
    await click(collabList.querySelector('button'))
    expect(onSelectPeer).toHaveBeenCalledWith(peer.id)
  })
})

describe('Wave S5B Pillar 4: Knowledge auth-scope filtering & cloud-not-configured range fallback', () => {
  it('filters KnowledgeAuthScopeView by 6 ownership layers and shows honest sessionRedactedCount states', async () => {
    const container = await mount(createElement(KnowledgeAuthScopeView, {
      readoutKnowledge: READOUT_KB,
      sessionRedactedCount: 2,
      onOpenBase: () => undefined,
    }))

    expect(container.querySelector('[data-redacted-count="2"]')?.textContent).toContain('当前会话命中 2 条无权查看的依据')
    expect(container.querySelectorAll('tbody tr[data-auth-base-id]')).toHaveLength(3)

    const packChip = container.querySelector('[data-layer-summary="sage_pack"]')!
    expect(packChip.textContent).toContain('Sage 知识包（官方只读） · 1')
    await click(packChip)
    const rows = container.querySelectorAll('tbody tr[data-auth-base-id]')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.getAttribute('data-auth-base-id')).toBe('kb-sage-pack')
  })

  it('keeps scoped range blocked on cloud-not-configured and lets the user switch to entire_connection', async () => {
    const server: DesktopMcpServer = {
      id: 'srv-1',
      serverName: 'amazon-seller',
      connectionId: '11111111-1111-4111-8111-111111111111',
      transport: 'streamable-http',
      state: 'mounted',
      tools: [],
      displayName: 'Amazon 店铺',
    }
    const validateRange = vi.fn(async () => ({ state: 'unsupported' as const, reason: 'cloud-not-configured' }))
    const container = await mount(createElement(CreateMcpKnowledgeDialog, {
      workspaces: [],
      mcpServers: [server],
      onClose: () => undefined,
      validateRange,
    }))

    const submit = () => document.querySelector<HTMLButtonElement>('button[aria-label="确认创建外部知识库"]')!
    await click(document.querySelector('input[aria-label="指定文档或容器"]'))
    setInputValue(document.querySelector<HTMLInputElement>('input[aria-label="外部文档或容器 ID"]')!, 'folder-1')
    await click(document.querySelector('button[aria-label="添加外部范围"]'))
    await click(document.querySelector('button[aria-label="校验范围"]'))

    expect(submit().disabled).toBe(true)
    const fallback = document.querySelector('[data-local-range-fallback="true"]')
    expect(fallback).not.toBeNull()
    expect(container.ownerDocument.body.textContent).toContain('改用「整个连接」')

    await click(fallback?.querySelector('button[aria-label="改用整个连接创建"]'))
    expect(document.querySelector<HTMLInputElement>('input[aria-label="整个连接"]')?.checked).toBe(true)
    expect(submit().disabled).toBe(false)
  })
})
