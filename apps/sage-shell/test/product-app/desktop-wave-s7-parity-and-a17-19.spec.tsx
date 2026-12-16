/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  BUSINESS_FOCUS_AREAS,
  BUSINESS_SCENARIO_CATEGORIES,
  formatScenarioFocusBadge,
  getFocusAreaById,
  getScenarioById,
} from '../../src/domain/business-scenarios-catalog.js'
import {
  isObjectVisibleToSeller,
  validateObjectAdmission,
} from '../../src/domain/evo-admission.js'
import { EXPERT_REGISTRY } from '../../src/product/expert-registry.generated.js'
import type { DesktopMatterList, DesktopWorkspaceList } from '../../src/product/app/desktop/client/client.js'
import { ScenarioQuickEntry } from '../../src/product/app/desktop/composer/scenario-quick-entry.js'
import { ExpertsPage } from '../../src/product/app/desktop/experts/experts.js'
import {
  STORE_CANONICAL_WORKFLOWS,
  STORE_WORKFLOW_ADMISSIONS,
  STORE_WORKFLOW_RELEASES,
} from '../../src/product/app/desktop/extensions/store-workflow-catalog.js'
import { UnifiedMarketBoard } from '../../src/product/app/desktop/extensions/unified-market-board.js'
import { WorkflowsPane } from '../../src/product/app/desktop/extensions/workflows-pane.js'
import { LoginPage } from '../../src/product/app/desktop/login-page.js'
import { AllTasksPage } from '../../src/product/app/desktop/session/all-tasks-page.js'
import { UsageBillingPage } from '../../src/product/app/desktop/settings/usage-billing-page.js'
import { DESKTOP_COPY_EN } from '../../src/product/app/desktop/ui/copy-catalog-en.js'
import { DesktopLocaleProvider } from '../../src/product/app/desktop/ui/i18n.js'
import { WorkspaceOverview } from '../../src/product/app/desktop/workspace/workspace-overview.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountNode(el: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(el) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('Wave S7E (A17–A19 + Bilingual Smoke): 10×52×117 parity, admission & English pack', () => {
  it('A17: matches 10 scenarios × 52 focus areas × 117 tasks, binds valid 53-seat experts, and never leaks raw subIds', () => {
    expect(BUSINESS_SCENARIO_CATEGORIES).toHaveLength(10)
    expect(BUSINESS_SCENARIO_CATEGORIES[2]?.displayOrder).toBe(3)
    expect(BUSINESS_SCENARIO_CATEGORIES[2]?.nameZh).toBe('店铺增长与促销')

    expect(BUSINESS_FOCUS_AREAS).toHaveLength(52)
    const generalCount = BUSINESS_FOCUS_AREAS.filter((item) => item.platform === 'general').length
    const platformCount = BUSINESS_FOCUS_AREAS.filter((item) => item.platform !== 'general').length
    expect(generalCount).toBe(37)
    expect(platformCount).toBe(15)
    expect(BUSINESS_FOCUS_AREAS.reduce((sum, item) => sum + item.taskCount, 0)).toBe(117)

    const expertIds = new Set(EXPERT_REGISTRY.experts.map((item) => item.id))
    for (const category of BUSINESS_SCENARIO_CATEGORIES) {
      for (const id of [...category.leadExpertIds, ...category.collabExpertIds]) {
        expect(expertIds.has(id), `unknown scenario expert ${id}`).toBe(true)
      }
    }
    for (const focus of BUSINESS_FOCUS_AREAS) {
      expect(expertIds.has(focus.leadExpertId), `unknown focus expert ${focus.leadExpertId}`).toBe(true)
    }
    for (const spec of STORE_WORKFLOW_ADMISSIONS) {
      expect(expertIds.has(spec.leadExpertId), `unknown workflow expert ${spec.leadExpertId}`).toBe(true)
    }

    const quick = mountNode(createElement(ScenarioQuickEntry, { onSelectPrompt: () => undefined }))
    expect(quick.textContent).not.toMatch(/\b(?:SH|AM|TT|MP)\d+\b|\bSCN-|\b1\.1\b/u)

    const workflows = mountNode(createElement(WorkflowsPane, {}))
    expect(workflows.querySelector('[aria-label="经营场景筛选"]')?.textContent).not.toMatch(/\b(?:SH|AM|TT|MP)\d+\b|\bSCN-/u)

    const list: DesktopMatterList = {
      state: 'read',
      code: null,
      counts: { all: 1, action: 0, inProgress: 1, acceptance: 0, completed: 0, cancelled: 0 },
      items: [{
        itemId: 'item-a17',
        matterRef: 'm-a17',
        title: 'TikTok Shop 达人短视频带货脚本',
        workspaceRef: null,
        workspaceTitle: null,
        partition: 'in-progress',
        triggers: [],
        acceptanceCandidateCount: 0,
        lifecycle: 'active',
        updatedAt: '2026-12-14T00:00:00.000Z',
        pinned: false,
        unread: false,
        scenarioSubId: 'TT2',
      }],
    }
    const tasks = mountNode(createElement(AllTasksPage, { list, admin: undefined, navigate: () => undefined }))
    const badge = tasks.querySelector('[data-scenario-sub="TT2"]')!
    expect(badge.textContent).toBe(formatScenarioFocusBadge('TT2', 'zh'))
    expect(badge.textContent).toBe('内容与社媒 · 达人分销')
    expect(badge.textContent).not.toContain('TT2')
  })

  it('A18: passes validateObjectAdmission for every Store workflow with zero orphan subScenarioId', () => {
    const categoryIds = new Set(BUSINESS_SCENARIO_CATEGORIES.map((cat) => cat.id))
    for (const spec of STORE_WORKFLOW_ADMISSIONS) {
      const verdict = validateObjectAdmission(spec)
      expect(verdict.ok, `admission failed for ${spec.slug}`).toBe(true)
      const focus = getFocusAreaById(spec.subScenarioId)
      expect(focus, `orphan subScenarioId ${spec.subScenarioId}`).toBeDefined()
      expect(categoryIds.has(focus!.scenarioId)).toBe(true)
      expect(getScenarioById(focus!.scenarioId).id).toBe(focus!.scenarioId)
    }

    expect(formatScenarioFocusBadge('nonexistent-sub-id', 'zh')).toBeNull()
    const badVerdict = validateObjectAdmission({
      ...STORE_WORKFLOW_ADMISSIONS[0]!,
      subScenarioId: 'ORPHAN-999',
    })
    expect(badVerdict).toEqual({
      ok: false,
      code: 'admission-orphan-subscenario',
      field: 'subScenarioId',
    })
  })

  it('A19: trims withheld and internal_only releases for sellers and excludes canary from WorkflowsPane', () => {
    expect(isObjectVisibleToSeller(undefined, 'seller')).toBe(false)
    expect(isObjectVisibleToSeller({
      objectKind: 'workflow',
      objectId: 'withheld-sample',
      releaseState: 'withheld',
    }, 'seller')).toBe(false)
    expect(isObjectVisibleToSeller(STORE_WORKFLOW_RELEASES['internal-eval-canary'], 'seller')).toBe(false)
    expect(isObjectVisibleToSeller(STORE_WORKFLOW_RELEASES['internal-eval-canary'], 'internal_beta')).toBe(true)

    expect(STORE_CANONICAL_WORKFLOWS).toHaveLength(8)
    expect(STORE_CANONICAL_WORKFLOWS.some((wf) => wf.slug === 'internal-eval-canary')).toBe(false)
    expect(STORE_CANONICAL_WORKFLOWS.some((wf) => wf.slug === 'voc-opportunity-insight')).toBe(true)
    expect(STORE_CANONICAL_WORKFLOWS.some((wf) => wf.slug === 'voc-nps-estimation')).toBe(true)

    const container = mountNode(createElement(WorkflowsPane, {}))
    expect(container.querySelector('[data-workflow-slug="internal-eval-canary"]')).toBeNull()
  })

  it('bilingual EN smoke: renders LoginPage, WorkflowsPane, ExpertsPage, UnifiedMarketBoard, WorkspaceOverview & UsageBillingPage under DesktopLocaleProvider(en)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      state: 'unavailable',
      code: 'market-not-configured',
      items: [],
      sources: [],
    })))

    const emptyWorkspaces: DesktopWorkspaceList = { state: 'read', entries: [], order: [] }

    const root = mountNode(createElement(
      DesktopLocaleProvider,
      { locale: 'en' },
      createElement('div', null,
        createElement(LoginPage, { busy: false, notice: null, onLogin: () => undefined, onTrial: () => undefined, trialAvailable: true }),
        createElement(WorkflowsPane, {}),
        createElement(ExpertsPage, {}),
        createElement(UnifiedMarketBoard, { assetKind: 'plugin', query: '' }),
        createElement(WorkspaceOverview, {
          workspaces: emptyWorkspaces,
          onStartAdopt: () => undefined,
          onEnterWorkspace: () => undefined,
          onManageRules: () => undefined,
          onEditWorkspace: () => undefined,
          onRemoveWorkspace: () => undefined,
        }),
        createElement(UsageBillingPage, { usage: undefined }),
      ),
    ))

    await act(async () => {
      await Promise.resolve()
    })

    const text = root.textContent ?? ''
    expect(text).toContain(DESKTOP_COPY_EN.firstRun.loginTitle)
    expect(text).toContain(DESKTOP_COPY_EN.firstRun.loginSubtitle)
    expect(text).toContain(DESKTOP_COPY_EN.firstRun.trialAction)
    expect(text).toContain('Market entry & listing')
    expect(text).toContain(DESKTOP_COPY_EN.experts.directorySubtitle)
    expect(text).toContain(DESKTOP_COPY_EN.scenarios.allScenarios)
    expect(text).toContain(DESKTOP_COPY_EN.workspace.title)
    expect(text).toContain(DESKTOP_COPY_EN.workspace.emptyTitle)
    expect(text).toContain(DESKTOP_COPY_EN.settings.usageTitle)
    expect(text).toContain(DESKTOP_COPY_EN.settings.usageSubtitle)
  })
})
