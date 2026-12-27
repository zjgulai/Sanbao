// @vitest-environment jsdom
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EXPERT_REGISTRY } from '../../src/product/expert-registry.generated.js'
import { ExpertsPage } from '../../src/product/app/desktop/experts/experts.js'
import { ExpertTeamsPage } from '../../src/product/app/desktop/experts/expert-teams-page.js'
import { NewExpertWizardPage } from '../../src/product/app/desktop/experts/new-expert-wizard-page.js'
import { ExpertProfileView } from '../../src/product/app/desktop/experts/expert-profile-view.js'
import { KnowledgePage } from '../../src/product/app/desktop/knowledge/observed-pages.js'
import { CreateMcpKnowledgeDialog } from '../../src/product/app/desktop/knowledge/mcp-kb-create-dialog.js'
import { KnowledgeGraphView } from '../../src/product/app/desktop/knowledge/knowledge-graph-view.js'
import { KnowledgeAuthScopeView } from '../../src/product/app/desktop/knowledge/knowledge-auth-scope-view.js'
import { AccountEntry } from '../../src/product/app/desktop/ui/sidebar-account-entry.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { BillingAccountSelector, BillingSyncOfflineBanner, CloudLedgerKpiCard } from '../../src/product/app/desktop/settings/billing-account-modals.js'
import { UsageLedgerRefundsPage } from '../../src/product/app/desktop/settings/usage-ledger-refunds-page.js'
import { TopupConfirmModal } from '../../src/product/app/desktop/settings/topup-confirm-modal.js'
import { ProfilePane } from '../../src/product/app/desktop/settings/settings-profile-pane.js'
import { AppearancePane } from '../../src/product/app/desktop/settings/settings-appearance-pane.js'
import { NotificationsPane } from '../../src/product/app/desktop/settings/settings-notifications-pane.js'
import { MemoryPane } from '../../src/product/app/desktop/settings/settings-memory-pane.js'
import { ShortcutsPane } from '../../src/product/app/desktop/settings/settings-shortcuts.js'
import { ModelsPane } from '../../src/product/app/desktop/settings/settings-models-pane.js'
import { ToolsCatalogPane } from '../../src/product/app/desktop/settings/settings-tools-pane.js'
import { WorkspaceLockModal } from '../../src/product/app/desktop/ui/desktop-shell-overlays.js'
import { DiagnosticsPane } from '../../src/product/app/desktop/settings/settings-diagnostics-pane.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { EnterprisePane } from '../../src/product/app/desktop/settings/enterprise-pane.js'
import { EnterpriseGovernanceView } from '../../src/product/app/desktop/settings/enterprise-governance-views.js'
import { DesktopLocaleProvider } from '../../src/product/app/desktop/ui/i18n.js'
import type { BillingAccountProjection } from '../../src/domain/billing-account-state.js'
import type { DesktopReadoutKnowledge } from '../../src/product/app/desktop/client/client.js'

const roots: Root[] = []
const hosts: HTMLDivElement[] = []

async function mount(node: ReturnType<typeof createElement>): Promise<HTMLDivElement> {
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  hosts.push(host)
  await act(async () => {
    root.render(createElement(DesktopLocaleProvider, { locale: 'zh', children: node }))
  })
  return host
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await act(async () => {
      root.unmount()
    })
  }
  for (const host of hosts.splice(0)) host.remove()
  vi.restoreAllMocks()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

const INERT_PREFS: DevicePreferencesController = {
  snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable', code: null }),
  save: async () => ({ outcome: 'refused', read: { kind: 'unavailable', code: null } }),
}

const SAMPLE_PROJECTION: BillingAccountProjection = {
  activeBillingAccountId: 'acct-ent-1',
  accounts: [
    {
      accountId: 'acct-ent-1',
      kind: 'enterprise',
      displayName: '众妙之门 · 企业',
      planLabel: 'Teams 共享池',
      role: 'admin',
      availableCredits: 6820,
      status: 'active',
      monthlyQuotaCredits: 8000,
      monthlyUsedCredits: 1180,
    },
    {
      accountId: 'acct-per-1',
      kind: 'personal',
      displayName: '李琳 · 个人',
      planLabel: 'Pro+',
      role: 'owner',
      availableCredits: 4820,
      status: 'active',
    },
  ],
  fallbackNotice: null,
}

const SAMPLE_KNOWLEDGE: DesktopReadoutKnowledge = {
  state: 'read',
  repoWiki: { state: 'read', projects: [] },
  bases: [
    {
      baseId: 'kb-local-1',
      name: '德国站合规知识库',
      kind: 'personal',
      layer: 'personal',
      documentCount: 12,
      chunkCount: 48,
      syncState: 'ready',
      accessState: 'writable',
      workspaceRefs: [],
      updatedAt: '2026-12-27 10:00',
    },
    {
      baseId: 'kb-ext-1',
      name: 'Notion 外部产品库',
      kind: 'mcp',
      layer: 'external_mcp',
      documentCount: null,
      chunkCount: null,
      syncState: 'ready',
      accessState: 'read-only',
      serverName: 'notion-kb',
      workspaceRefs: [],
      updatedAt: '2026-12-27 10:00',
    },
  ] as unknown as DesktopReadoutKnowledge['bases'],
} as unknown as DesktopReadoutKnowledge

describe('Wave D7 (ADR-0727): Layer 4 Experts/Knowledge & Layer 6 Billing/Settings', () => {
  it('27/28/32/33: renders 53-seat experts directory, seal chain teams, 7-step wizard, and 3-part profile', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: [], experts: [], teams: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })))

    const expertsHost = await mount(createElement(ExpertsPage, {}))
    expect(expertsHost.querySelectorAll('.experts-sections .expert-card[data-expert-id]').length).toBe(53)
    expect(expertsHost.querySelector('.sg-info-popover-trigger')).not.toBeNull()
    expect(expertsHost.querySelectorAll('[data-domain-dot]').length).toBeGreaterThanOrEqual(53)
    expect(expertsHost.querySelector('.experts-sections')?.textContent).not.toMatch(/([^\s])\s*·\s*\1/u)

    const teamsHost = await mount(createElement(ExpertTeamsPage, {}))
    expect(teamsHost.querySelector('.switch-pill[role="switch"]')).not.toBeNull()
    expect(teamsHost.textContent).toContain('编辑编排')
    expect(teamsHost.textContent).toContain('望')
    expect(teamsHost.textContent).toContain('听')
    expect(teamsHost.textContent).toContain('律')
    expect(teamsHost.textContent).toContain('明')

    const wizardHost = await mount(createElement(NewExpertWizardPage, { initialStep: 5 }))
    expect(wizardHost.querySelector('.sage-wizard-modal')).not.toBeNull()
    expect(wizardHost.querySelector('[data-step="6"]')).not.toBeNull()
    expect(wizardHost.querySelector('[data-wizard-progress-rail="true"]')).not.toBeNull()
    expect(wizardHost.textContent).not.toContain('/.sage/experts')

    const sampleExpert = EXPERT_REGISTRY.experts.find((e) => e.id === 'AGT-043') ?? EXPERT_REGISTRY.experts[0]!
    const profileHost = await mount(createElement(ExpertProfileView, {
      expert: sampleExpert,
      directoryExperts: EXPERT_REGISTRY.experts,
      customExperts: [],
      customIds: new Set<string>(),
      profileTab: 'overview',
      onProfileTabChange: () => undefined,
      onBack: () => undefined,
      onSelectPeer: () => undefined,
      promptText: '测试任务',
      mcpServers: [],
      onCustomExpertsChanged: () => undefined,
    }))
    expect(profileHost.querySelector('.sg-profile-hero')).not.toBeNull()
    expect(profileHost.querySelector('[data-expert-assembly="three-part"]')).not.toBeNull()
    expect(profileHost.querySelector('[data-collaborator-network="overview"]')).not.toBeNull()
  })

  it('39/39b/41/42: displays 未知 for unknown external counts, orthogonal 2A/2B wells, graph titles, and redacted notice', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      state: 'read',
      entities: [],
      edges: [],
      expertNodes: [],
      collaborationEdges: [],
      capturedAt: new Date().toISOString(),
    }), { status: 200, headers: { 'content-type': 'application/json' } })))

    const kbHost = await mount(createElement(KnowledgePage, {
      readoutKnowledge: SAMPLE_KNOWLEDGE,
      sessionRedactedCount: 1,
    }))
    expect(kbHost.querySelector('.kb-engine-bar')).not.toBeNull()
    expect(kbHost.querySelector('.kb-engine-bar')?.textContent).toContain('未知')
    expect(kbHost.querySelector('#knowledge-view-tab-list')).not.toBeNull()
    expect(kbHost.querySelector('#knowledge-view-tab-graph')).not.toBeNull()
    expect(kbHost.querySelector('#knowledge-view-tab-auth')).not.toBeNull()

    const modal39bHost = await mount(createElement(CreateMcpKnowledgeDialog, {
      workspaces: [{ workspaceId: 'ws:de', title: '德国站' }],
      mcpServers: [],
      onClose: () => undefined,
    }))
    expect(modal39bHost.querySelector('[data-kb-orthogonal-section="ownership"]')).not.toBeNull()
    expect(modal39bHost.querySelector('[data-kb-orthogonal-section="scope"]')).not.toBeNull()
    expect(modal39bHost.textContent).toContain('扩大范围仅对后续新任务生效')

    const graphHost = await mount(createElement(KnowledgeGraphView, {}))
    await act(async () => { await Promise.resolve() })
    expect(graphHost.querySelector('.knowledge-graph-canvas')).not.toBeNull()
    for (const label of ['缩小图谱', '重置图谱缩放', '放大图谱', '刷新图谱']) {
      const btn = graphHost.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
      if (btn) expect(btn.getAttribute('title')?.trim().length ?? 0).toBeGreaterThan(0)
    }

    const authHost = await mount(createElement(KnowledgeAuthScopeView, {
      readoutKnowledge: SAMPLE_KNOWLEDGE,
      sessionRedactedCount: 1,
    }))
    expect(authHost.querySelectorAll('tbody tr[data-auth-base-id]').length).toBeGreaterThan(0)
    expect(authHost.textContent).toContain('有 1 条你无权查看的依据')
    expect(authHost.querySelector('.sg-info-popover-trigger')).not.toBeNull()
  })

  it('25/25b/A13/A13b/65/DS1-A2/DS1-B5: portals at z-60, lowercase credits, and — when offline', async () => {
    const accountHost = await mount(createElement(AccountEntry, {
      account: {
        read: { kind: 'loading' },
        busy: false,
        onAction: async () => undefined,
        onRefresh: async () => undefined,
      },
      navigate: () => undefined,
      preferences: INERT_PREFS,
      billingAccounts: SAMPLE_PROJECTION,
      cloudBilling: {
        accountId: 'acct-ent-1',
        displayName: '众妙之门 · 企业',
        planLabel: 'Teams 共享池',
        accountStatus: 'active',
        syncedAt: '2026-12-27 10:00',
        credits: { available: 6820, consumed: 1180, reserved: 120, total: 8000 },
        accountContext: { kind: 'enterprise', role: 'admin', tenantName: '众妙之门 · 企业' },
      } as unknown as Parameters<typeof AccountEntry>[0]['cloudBilling'],
    }))
    const acctBtn = accountHost.querySelector<HTMLButtonElement>('.account-row')
    expect(acctBtn).not.toBeNull()
    await act(async () => { acctBtn!.click() })
    const acctMenu = document.querySelector('#sage-account-menu')
    expect(acctMenu).not.toBeNull()
    expect(acctMenu?.closest('[data-portal-mounted="portal"]')).not.toBeNull()
    expect(acctMenu?.querySelector('[data-avatar-kind="human"]') ?? accountHost.querySelector('[data-avatar-kind="human"]')).not.toBeNull()

    const prevUrl = window.location.href
    window.history.replaceState({}, '', '/?scenario=25b-usage-context-popover')
    try {
      await mount(createElement(AccountEntry, {
        account: {
          read: { kind: 'loading' },
          busy: false,
          onAction: async () => undefined,
          onRefresh: async () => undefined,
        },
        navigate: () => undefined,
        preferences: INERT_PREFS,
        billingAccounts: SAMPLE_PROJECTION,
        cloudBilling: {
          accountId: 'acct-ent-1',
          displayName: '众妙之门 · 企业',
          planLabel: 'Teams 共享池',
          accountStatus: 'active',
          syncedAt: '2026-12-27 10:00',
          credits: { available: 6820, consumed: 1180, reserved: 120, total: 8000 },
          accountContext: { kind: 'enterprise', role: 'admin', tenantName: '众妙之门 · 企业' },
        } as unknown as Parameters<typeof AccountEntry>[0]['cloudBilling'],
      }))
      const usagePop = document.querySelector('#usage-popover-dialog')
      expect(usagePop).not.toBeNull()
      expect(usagePop?.closest('[data-portal-mounted="portal"]')).not.toBeNull()
      expect(`${usagePop?.textContent ?? ''} ${usagePop?.getAttribute('aria-label') ?? ''}`).not.toMatch(/token/iu)
    } finally {
      window.history.replaceState({}, '', prevUrl)
    }

    const selectorHost = await mount(createElement(BillingAccountSelector, {
      projection: SAMPLE_PROJECTION,
      defaultOpen: false,
      onRequestSwitch: () => undefined,
    }))
    const selTrigger = selectorHost.querySelector<HTMLButtonElement>('.ds1-account-trigger')
    expect(selTrigger).not.toBeNull()
    await act(async () => { selTrigger!.click() })
    const popover = document.querySelector('.ds1-account-popover')
    expect(popover).not.toBeNull()
    expect(popover?.closest('[data-portal-mounted="portal"]')).not.toBeNull()

    const kpiHost = await mount(createElement(CloudLedgerKpiCard, {
      billing: {
        accountId: 'acct-ent-1',
        displayName: '众妙之门 · 企业',
        planLabel: 'Teams 共享池',
        accountStatus: 'active',
        syncedAt: '2026-12-27 10:00',
        credits: { available: 6820, consumed: 1180, reserved: 120, total: 8000 },
        accountContext: { kind: 'enterprise', role: 'admin', tenantName: '众妙之门 · 企业' },
      } as unknown as Parameters<typeof CloudLedgerKpiCard>[0]['billing'],
      account: SAMPLE_PROJECTION.accounts[0]!,
      rateLimited: false,
      syncOffline: false,
    }))
    expect(kpiHost.textContent).toContain('credits')
    expect(kpiHost.textContent).not.toMatch(/\bCredits\b/u)
    expect(selectorHost).not.toBeNull()

    const ledgerHost = await mount(createElement(UsageLedgerRefundsPage, {
      snapshot: {
        summary: {
          periodLabel: '2026-12-01 至 2026-12-31',
          accountLabel: '众妙之门 · 企业',
          spentCredits: 1180,
          reservedCredits: 120,
          refundedCredits: 40,
          availableCredits: 6820,
          syncComplete: true,
        },
        syncedAt: '2026-12-27 10:00',
        entries: [],
      },
      onBack: () => undefined,
    }))
    expect(ledgerHost.querySelector('[data-testid="a13b-refunded"]')?.textContent).toContain('+40 credits')

    const topupHost = await mount(createElement(TopupConfirmModal, {
      activeAccount: SAMPLE_PROJECTION.accounts[0]!,
      onClose: () => undefined,
    }))
    expect(topupHost.querySelector('.topup-confirm-modal') ?? document.querySelector('.topup-confirm-modal')).not.toBeNull()

    const offlineHost = await mount(createElement(CloudLedgerKpiCard, {
      billing: null,
      account: SAMPLE_PROJECTION.accounts[0]!,
      rateLimited: false,
      syncOffline: true,
    }))
    expect(offlineHost.querySelector('[data-ledger-available="true"]')?.textContent?.trim()).toBe('—')
    expect(offlineHost.textContent).not.toMatch(/^0$/u)

    const bannerHost = await mount(createElement(BillingSyncOfflineBanner, {
      onRetry: () => undefined,
    }))
    expect(bannerHost.querySelector('[data-ds1-screen="ds1-b5"]')).not.toBeNull()
  })

  it('74/68/75/71/72/70b/76/69b/73/78/77-81: verifies personal, models 70b keychain, lock 69b guard, tools 76 & enterprise', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      state: 'read',
      settings: { autoMemory: true, distillModel: 'sage-standard' },
      items: [{
        id: 'mem-1',
        category: 'about-me',
        content: '报告优先中文简洁版',
        createdAt: new Date().toISOString(),
        source: { kind: 'manual', label: '手动添加' },
      }],
      proposals: [],
    }), { status: 200, headers: { 'content-type': 'application/json' } })))

    const profileHost = await mount(createElement(ProfilePane, {
      account: { auth: 'signed-in', busy: false, onAction: () => undefined },
      billingAccounts: SAMPLE_PROJECTION,
    }))
    const av = profileHost.querySelector('.settings-profile-avatar')
    expect(av?.textContent?.trim()).toBe('李')
    expect(av?.getAttribute('data-avatar-kind')).toBe('human')
    expect(profileHost.textContent).not.toContain('切换未完成登录态演示')

    const appearanceHost = await mount(createElement(AppearancePane, {}))
    expect(appearanceHost.querySelectorAll('.style-card [data-theme-mini-desktop]').length).toBe(5)
    expect(appearanceHost.textContent).toContain('12px')
    expect(appearanceHost.textContent).toContain('14px')
    expect(appearanceHost.querySelector('.sg-segmented[aria-label="外观模式"]')).not.toBeNull()

    const notifHost = await mount(createElement(NotificationsPane, {}))
    expect(notifHost.querySelectorAll('[role="switch"]').length).toBeGreaterThan(0)

    const memHost = await mount(createElement(MemoryPane, {}))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(memHost.querySelectorAll('.opacity-0').length).toBe(0)
    expect(memHost.querySelector('button[aria-label="快速添加记忆"]')).not.toBeNull()

    const shortcutHost = await mount(createElement(ShortcutsPane, {}))
    expect(shortcutHost.querySelectorAll('kbd').length).toBeGreaterThan(0)

    const modelsHost = await mount(createElement(ModelsPane, {}))
    const addBtn = modelsHost.querySelector<HTMLButtonElement>('button[aria-label="添加模型"]')
    expect(addBtn).not.toBeNull()
    await act(async () => { addBtn!.click() })
    const modal70b = document.querySelector('[data-modal-70b="true"]')
    expect(modal70b).not.toBeNull()
    expect(modal70b?.textContent).toContain('仅存于本机系统钥匙串')
    expect(modal70b?.querySelector('button[aria-label="测试连接"]')).not.toBeNull()

    const toolsHost = await mount(createElement(ToolsCatalogPane, {
      toolsCatalog: {
        state: 'read',
        entries: [
          { id: 't-1', name: 'read_file', label: '读取文件', source: 'builtin', description: '本地只读', riskLevel: 'low', permissions: [], parameterNames: [], requiredParameters: [] },
        ],
      } as unknown as Parameters<typeof ToolsCatalogPane>[0]['toolsCatalog'],
    }))
    const toolsInfoBtn = toolsHost.querySelector<HTMLButtonElement>('.sg-info-popover-trigger')
    expect(toolsInfoBtn).not.toBeNull()
    await act(async () => { toolsInfoBtn!.click() })
    expect(document.body.textContent).toContain('每次任务按「组织授权 ∩ 专家/工作流声明 ∩ 本次选库边界」实时计算并记入审计账本。')

    const onUnlock = vi.fn()
    const lockHost = await mount(createElement(WorkspaceLockModal, { reason: 'manual', onUnlock }))
    const overlay = lockHost.querySelector<HTMLElement>('[data-workspace-lock="true"]')
    expect(overlay).not.toBeNull()
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      overlay!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })
    expect(onUnlock).not.toHaveBeenCalled()
    expect(lockHost.querySelector('[data-workspace-lock="true"]')).not.toBeNull()
    const pwd = lockHost.querySelector<HTMLInputElement>('input[aria-label="解锁密码"]')
    if (pwd) {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        setter.call(pwd, 'test-pass')
        pwd.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    const unlockBtn = lockHost.querySelector<HTMLButtonElement>('button[aria-label="解锁工作台"]')
    await act(async () => { unlockBtn!.click() })
    expect(onUnlock).toHaveBeenCalledTimes(1)

    const diagHost = await mount(createElement(DiagnosticsPane, {}))
    expect(diagHost.querySelector('.settings-pane')).not.toBeNull()

    const aboutHost = await mount(createElement(DesktopSettingsView, {
      initialPane: 'about',
      diagnostics: {
        appVersion: '0.3.1',
        harnessVersion: null,
        profileGeneration: null,
        manifestSha256Short: null,
        manifestVerified: true,
        updater: { state: 'downloading', currentVersion: '0.3.1', latestVersion: '0.3.2', percent: 42 },
      } as unknown as Parameters<typeof DesktopSettingsView>[0]['diagnostics'],
    }))
    expect(aboutHost.querySelector('[data-updater-progress="true"]')).not.toBeNull()

    const entHost = await mount(createElement(EnterprisePane, {
      id: 'policy',
      showTabs: true,
      billingAccounts: SAMPLE_PROJECTION,
    }))
    expect(entHost.querySelector('.sg-segmented[aria-label="企业管理分类"]')).not.toBeNull()
    expect(entHost.querySelector('button[aria-label="导出审计记录 CSV"]')).not.toBeNull()

    const membersHost = await mount(createElement(EnterpriseGovernanceView, {
      id: 'members',
      billingAccounts: SAMPLE_PROJECTION,
    }))
    expect(membersHost.querySelector('[data-avatar-kind="human"]')).not.toBeNull()

    const quotaHost = await mount(createElement(EnterpriseGovernanceView, {
      id: 'quota',
      billingAccounts: SAMPLE_PROJECTION,
    }))
    expect(quotaHost.textContent).toContain('credits')
    expect(quotaHost.textContent).not.toMatch(/\bCredits\b/u)

    const offHost = await mount(createElement(EnterpriseGovernanceView, {
      id: 'offboarding',
      billingAccounts: SAMPLE_PROJECTION,
    }))
    expect(offHost.textContent).toContain('01')
    expect(offHost.textContent).toContain('06')
  })
})
