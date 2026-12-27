/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownText, normalizeCiteUrl } from '../../src/product/app/markdown.js'
import { SessionActionDock } from '../../src/product/app/desktop/session/session-action-dock.js'
import { SessionPlanCard } from '../../src/product/app/desktop/session/session-plan-card.js'
import { UserMessageItem } from '../../src/product/app/desktop/session/session-message-items.js'
import { ComposerBindingsRow } from '../../src/product/app/desktop/composer/composer-bindings-row.js'
import { ComposerExpertChip } from '../../src/product/app/desktop/composer/composer-context-extras.js'
import { McpFormV2 } from '../../src/product/app/desktop/extensions/mcp-form-v2.js'
import { AllTasksPage } from '../../src/product/app/desktop/session/all-tasks-page.js'
import { DeliverablesAssetLibrarySection } from '../../src/product/app/desktop/session/deliverables-asset-library.js'
import { KnowledgePage } from '../../src/product/app/desktop/knowledge/observed-pages.js'
import { Sidebar, type SidebarMatterGroup } from '../../src/product/app/desktop/desktop-sidebar-shell.js'
import type { DesktopApprovals, DesktopPlans } from '../../src/product/app/desktop/session/session.js'
import type { DesktopArtifacts, DesktopMatterList, DesktopReadoutKnowledge } from '../../src/product/app/desktop/client/client.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import type { ModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import type { ExpertRecord } from '../../src/product/expert-registry.generated.js'

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  vi.unstubAllGlobals()
})

function mountElement(node: React.ReactElement) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  const unmount = () => { act(() => root.unmount()); container.remove() }
  cleanups.push(unmount)
  return { container, unmount }
}

const inertPreferences: DevicePreferencesController = {
  snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable', code: null }),
  save: async () => ({ outcome: 'refused', read: { kind: 'unavailable', code: null } }),
}

const inertModelRoutes: ModelRoutesController = {
  snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, testing: null, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable', code: null }),
  save: async () => ({ ok: false, code: 'unavailable' }),
  remove: async () => ({ ok: false, code: 'unavailable' }),
  test: async () => ({ ok: false, code: 'unavailable' }),
  selectDefault: async () => ({ ok: false, code: 'unavailable' }),
} as unknown as ModelRoutesController

describe('UX-W4-1: CiteStrip trust tiers & high-risk approval 2-step guard', () => {
  it('distinguishes tool-verified URLs from unverified model links in CiteStrip', () => {
    const verified = new Set([normalizeCiteUrl('https://sellercentral.amazon.com/help/vat/')])
    const md = '参考 [亚马逊税务官方规则](https://sellercentral.amazon.com/help/vat) 与 [第三方博客](https://blog.example.com/post)。'
    const { container } = mountElement(createElement(MarkdownText, { text: md, verifiedUrls: verified, onOpenExternal: () => undefined }))
    const chips = [...container.querySelectorAll<HTMLButtonElement>('.md-cite-chip')]
    expect(chips).toHaveLength(2)
    expect(chips[0]?.getAttribute('data-cite-trust')).toBe('verified')
    expect(chips[0]?.textContent).toContain('已核验')
    expect(chips[1]?.getAttribute('data-cite-trust')).toBe('unverified')
    expect(chips[1]?.textContent).toContain('模型外链')
  })

  it('requires 2-step confirmation for high-risk approvals while keeping immediate reject', async () => {
    const onAnswerApproval = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))
    const highRiskApprovals: DesktopApprovals = {
      state: 'read',
      pending: [{
        requestId: 'req-bash-1',
        toolName: 'bash',
        callId: 'call-1',
        reason: 'rm -rf tmp/staging',
        withdrawable: false,
      }],
      lapsed: [],
      receipts: [],
      code: null,
    }
    const { container } = mountElement(createElement(SessionActionDock, {
      approvals: highRiskApprovals,
      onAnswerApproval,
    }))
    expect(container.querySelector('.control-actions--high-risk[data-high-risk-guard="true"]')).not.toBeNull()
    const allowBtn = container.querySelector<HTMLButtonElement>('.control-actions > button.primary-button')!
    expect(allowBtn.textContent).toBe('批准并执行')
    expect(allowBtn.disabled).toBe(true)

    // Clicking disabled button never submits before checkbox sign-off.
    await act(async () => { allowBtn.click() })
    expect(onAnswerApproval).not.toHaveBeenCalled()

    // ADR-0723: checking high-risk confirmation box unlocks solid primary button.
    const riskCheck = container.querySelector<HTMLInputElement>('.action-dock-risk-confirm input[type="checkbox"]')!
    expect(riskCheck).not.toBeNull()
    await act(async () => { riskCheck.click() })
    expect(allowBtn.disabled).toBe(false)
    expect(container.querySelector('[data-high-risk-armed="true"]')).not.toBeNull()

    // Clicking unlocked button executes approval.
    await act(async () => { allowBtn.click() })
    expect(onAnswerApproval).toHaveBeenCalledWith(highRiskApprovals.pending[0], 'allowed-once', undefined)
  })
})

describe('UX-W4-2: autonomy badge, fork-with-summary, multiline edit, inline plan tuning & MCP copy', () => {
  it('displays resolved autonomy policy tier in ComposerBindingsRow and fork button on locked expert chip', () => {
    const expert = { id: 'MGT-COMPLIANCE', alias: '林合规', title: '跨境合规官' } as unknown as ExpertRecord
    const { container } = mountElement(createElement(ComposerBindingsRow, {
      activeExpert: expert,
      contextUsage: null,
      modelRoutesController: inertModelRoutes,
    }))
    const badge = container.querySelector('.composer-autonomy-badge')
    expect(badge?.getAttribute('data-autonomy-tier')).toBe('read-only-advisory')
    expect(badge?.textContent).toContain('只读顾问与合规审查')
    expect(container.textContent).not.toContain('模型：')

    const onFork = vi.fn()
    const chip = mountElement(createElement(ComposerExpertChip, {
      expert,
      locked: true,
      onRemove: () => undefined,
      onForkWithSummary: onFork,
    }))
    const forkBtn = chip.container.querySelector<HTMLButtonElement>('button[aria-label="带摘要派生新任务"]')!
    expect(forkBtn).not.toBeNull()
    act(() => { forkBtn.click() })
    expect(onFork).toHaveBeenCalledTimes(1)
  })

  it('supports multiline textarea editing for user messages and inline plan step tuning', () => {
    const { container } = mountElement(createElement(UserMessageItem, {
      text: '第一行需求\n第二行补充细节',
      messageRef: 'msg:multi',
    }))
    act(() => { container.querySelector<HTMLButtonElement>('button[aria-label^="编辑消息「"]')?.click() })
    expect(container.querySelector('.user-message-edit textarea')).not.toBeNull()

    const plans: DesktopPlans = {
      state: 'read',
      plans: [{
        planId: 'plan-1',
        title: '德站上架方案',
        state: 'draft',
        steps: [{ stepNo: 1, title: '拉取竞品关键词', readiness: 'ready', readinessNote: '' }],
      }],
      lastStepRun: null,
    }
    const planView = mountElement(createElement(SessionPlanCard, { plans }))
    act(() => { planView.container.querySelector<HTMLButtonElement>('button[aria-label="微调步骤 德站上架方案 第 1 步"]')?.click() })
    const input = planView.container.querySelector<HTMLInputElement>('input[aria-label="微调步骤输入 德站上架方案 第 1 步"]')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '拉取德站 Top 20 竞品词')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const applyBtn = [...planView.container.querySelectorAll('button')].find((b) => b.textContent === '应用微调')!
    act(() => { applyBtn.click() })
    expect(planView.container.textContent).toContain('拉取德站 Top 20 竞品词')
    expect(planView.container.textContent).toContain('已微调')
  })

  it('replaces visible protocol jargon with seller-friendly labels in McpFormV2 and folds advanced params', () => {
    const { container } = mountElement(createElement(McpFormV2, {
      onClose: () => undefined,
      onProbe: async () => ({ ok: true, durationMs: 1 }),
      onSave: async () => ({ ok: true, restartRequired: false }),
    }))
    const visibleClone = container.cloneNode(true) as HTMLElement
    visibleClone.querySelectorAll('[data-tech-detail]').forEach((el) => el.remove())
    expect(visibleClone.textContent).not.toContain('STDIO')
    expect(visibleClone.textContent).not.toContain('PKCE S256')
    expect(visibleClone.textContent).not.toContain('RFC 8707')
    expect(container.querySelector('details.sg-mcp-advanced')).not.toBeNull()
  })
})

describe('UX-W4-3: secondary facet filtering + clear-all and decoupled sidebar chevron', () => {
  it('filters AllTasksPage, DeliverablesAssetLibrarySection, and KnowledgePage via secondary facets and clears all', () => {
    const list: DesktopMatterList = {
      state: 'read',
      code: null,
      counts: { action: 1, inProgress: 1, acceptance: 0 },
      items: [
        { itemId: '1', matterRef: 'm1', title: '美站补货', workspaceRef: 'ws1', workspaceTitle: '美国站', partition: 'action', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-12-08T00:00:00Z', pinned: false, unread: false },
        { itemId: '2', matterRef: 'm2', title: '欧站清关', workspaceRef: 'ws2', workspaceTitle: '欧洲站', partition: 'in-progress', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'archived', updatedAt: '2026-12-08T00:00:00Z', pinned: false, unread: false },
      ],
    }
    const tasks = mountElement(createElement(AllTasksPage, { list, navigate: () => undefined }))
    const archivedChip = [...tasks.container.querySelectorAll<HTMLButtonElement>('.sg-facet-chip')].find((b) => b.textContent === '已归档')!
    act(() => { archivedChip.click() })
    expect(tasks.container.textContent).toContain('欧站清关')
    expect(tasks.container.textContent).not.toContain('美站补货')
    act(() => { tasks.container.querySelector<HTMLButtonElement>('button[aria-label="清空任务筛选"]')?.click() })
    expect(tasks.container.textContent).toContain('美站补货')

    const artifacts: DesktopArtifacts = {
      state: 'read',
      preview: { state: 'closed' },
      cards: [
        { artifactId: 'a1', name: 'pass-report.csv', kind: 'csv', bytes: 120, state: 'ready', preflight: { status: 'passed', summary: 'ok' } },
        { artifactId: 'a2', name: 'warn-list.csv', kind: 'csv', bytes: 80, state: 'ready', preflight: { status: 'warning', summary: 'warn' } },
      ],
    }
    const lib = mountElement(createElement(DeliverablesAssetLibrarySection, { artifacts }))
    const reviewChip = [...lib.container.querySelectorAll<HTMLButtonElement>('.sg-facet-chip')].find((b) => b.textContent === '需复核')!
    act(() => { reviewChip.click() })
    expect(lib.container.textContent).toContain('warn-list.csv')
    expect(lib.container.textContent).not.toContain('pass-report.csv')
    act(() => { lib.container.querySelector<HTMLButtonElement>('button[aria-label="清空成果筛选"]')?.click() })
    expect(lib.container.textContent).toContain('pass-report.csv')

    const readoutKnowledge: DesktopReadoutKnowledge = {
      state: 'read',
      bases: [
        { baseId: 'kb1', name: '开启库', kind: 'local', scope: 'user', path: '/kb1', documentCount: 2, updatedAt: '2026-12-08', workspaceRefs: [], citationEnabled: true },
        { baseId: 'kb2', name: '关闭库', kind: 'local', scope: 'user', path: '/kb2', documentCount: 1, updatedAt: '2026-12-08', workspaceRefs: [], citationEnabled: false },
      ],
      repoWiki: { projects: [] },
    }
    const kb = mountElement(createElement(KnowledgePage, { readoutKnowledge }))
    const disabledChip = [...kb.container.querySelectorAll<HTMLButtonElement>('.sg-facet-chip')].find((b) => b.textContent === '引用已关闭')!
    act(() => { disabledChip.click() })
    expect(kb.container.textContent).toContain('关闭库')
    expect(kb.container.textContent).not.toContain('开启库')
    act(() => { kb.container.querySelector<HTMLButtonElement>('button[aria-label="清空知识库筛选"]')?.click() })
    expect(kb.container.textContent).toContain('开启库')
  })

  it('expands/collapses sidebar workspace rows via independent chevron without triggering workspace navigation', () => {
    const onOpenWorkspace = vi.fn()
    const groups: readonly SidebarMatterGroup[] = [{
      key: 'ws:eu',
      label: '欧洲站点',
      items: [1, 2, 3, 4].map((n) => ({
        itemId: `i:${String(n)}`,
        matterRef: `m:${String(n)}`,
        title: `任务 ${String(n)}`,
        workspaceRef: 'ws:eu',
        workspaceTitle: '欧洲站点',
        partition: 'action',
        triggers: [],
        acceptanceCandidateCount: 0,
        lifecycle: 'active',
        updatedAt: '2026-12-08T00:00:00Z',
        pinned: false,
        unread: false,
      })),
    }]
    const { container } = mountElement(createElement(Sidebar, {
      page: '新任务',
      navigate: () => undefined,
      account: { read: { kind: 'unavailable', code: null }, busy: false, onAction: async () => undefined, onRefresh: async () => undefined },
      preferences: inertPreferences,
      matterGroups: groups,
      onOpenWorkspace,
    }))
    expect(container.querySelectorAll('.sidebar-tree-matter')).toHaveLength(3)
    const chevron = container.querySelector<HTMLButtonElement>('button[aria-label="展开工作区列表 欧洲站点"]')!
    expect(chevron).not.toBeNull()
    act(() => { chevron.click() })
    expect(container.querySelectorAll('.sidebar-tree-matter')).toHaveLength(4)
    expect(onOpenWorkspace).not.toHaveBeenCalled()
  })
})
