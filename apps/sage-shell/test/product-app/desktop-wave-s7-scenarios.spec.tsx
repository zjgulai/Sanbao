/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ExpertsPage } from '../../src/product/app/desktop/experts/experts.js'
import { HomeContent } from '../../src/product/app/desktop/desktop-home-content.js'
import { PluginMarketBoard } from '../../src/product/app/desktop/extensions/plugin-market.js'
import { UnifiedMarketBoard } from '../../src/product/app/desktop/extensions/unified-market-board.js'
import { WorkflowsPane } from '../../src/product/app/desktop/extensions/workflows-pane.js'
import { KnowledgeOwnershipGroups } from '../../src/product/app/desktop/knowledge/knowledge-ownership-view.js'
import { AllTasksPage } from '../../src/product/app/desktop/session/all-tasks-page.js'
import { SessionEmptyState } from '../../src/product/app/desktop/session/session-empty-state.js'
import type { DesktopKnowledgeBase, DesktopMatterList } from '../../src/product/app/desktop/client/client.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function mountNode(el: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(el) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('Wave S7B: 5 App Business Scenario entries + 8 Store canonical workflows', () => {
  it('Entry 1 (03 Home): renders 4 quick capsules by default, collapses ScenarioQuickEntry behind toggle-more-scenarios, and expands 10 scenarios with zero raw subId codes', () => {
    const suggest = vi.fn()
    const container = mountNode(createElement(HomeContent, { suggest }))
    expect(container.textContent).toContain('试试这些')
    expect(container.querySelectorAll('.welcome-suggestions .suggestion-card')).toHaveLength(4)
    const toggleBtn = container.querySelector<HTMLButtonElement>('[data-action="toggle-more-scenarios"]')!
    expect(toggleBtn).not.toBeNull()
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-scenario-quick-entry="true"]')).toBeNull()

    act(() => { toggleBtn.click() })
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    expect(container.textContent).toContain('从一个经营场景开始')
    const chips = [...container.querySelectorAll('[aria-label="首页经营场景选择"] button')]
    expect(chips).toHaveLength(10)
    expect(chips[2]?.textContent).toBe('店铺增长与促销')
    expect(container.querySelector('[data-scenario-quick-entry="true"]')?.textContent).not.toMatch(/\bSH\d|\bTT\d|\bAM\d|\bMP\d|\bSCN-/u)
    act(() => { (chips[2] as HTMLButtonElement).click() })
    const focusBtn = container.querySelector('[data-scenario-quick-entry="true"] .suggestion-grid button') as HTMLButtonElement
    act(() => { focusBtn.click() })
    expect(suggest).toHaveBeenCalledTimes(1)
    expect(suggest.mock.calls[0]?.[0]).toContain('店铺增长与促销')
  })

  it('Entry 2 (Session empty state): labels templates as 常用工作 instead of 常用场景示例', () => {
    const container = mountNode(createElement(SessionEmptyState, {
      templates: [{ id: 't1', title: '巡检广告波动', prompt: '查看昨日花费异常' }],
    }))
    expect(container.textContent).toContain('常用工作')
    expect(container.textContent).not.toContain('常用场景示例')
  })

  it('Entry 3 (A01 Workflows): renders all 10 scenarios, 2nd-level focus areas, 5 platforms, 8 Store workflows (incl. VOC dual forms) and trims canary', () => {
    const onOpenExpert = vi.fn()
    const container = mountNode(createElement(WorkflowsPane, { onOpenExpert }))
    const scenarioButtons = [...container.querySelectorAll('[aria-label="经营场景筛选"] button')]
    expect(scenarioButtons).toHaveLength(11) // 全部场景 + 10 canonical scenarios
    expect(container.querySelector('[data-workflow-slug="voc-opportunity-insight"]')).not.toBeNull()
    expect(container.querySelector('[data-workflow-slug="voc-nps-estimation"]')).not.toBeNull()
    expect(container.querySelector('[data-workflow-slug="internal-eval-canary"]')).toBeNull()

    // Select Cat 2 -> check 2nd-level focus filter strips raw codes and reveals 5 platforms (ADR-0725 2-layer A01 header)
    act(() => {
      scenarioButtons.find((btn) => btn.textContent === '新品机会与老品改良')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    const platformButtons = [...container.querySelectorAll('[aria-label="平台筛选"] button')]
    expect(platformButtons).toHaveLength(6) // 全部平台 + 5 platforms
    const focusStrip = container.querySelector('[aria-label="经营细分筛选"]')!
    expect(focusStrip).not.toBeNull()
    expect(focusStrip.textContent).toContain('证据收集与监测')
    expect(focusStrip.textContent).not.toContain('2.1')

    // Select empty Cat 6 -> empty category guidance card + lead expert CTA
    act(() => {
      scenarioButtons.find((btn) => btn.textContent === '经营复盘与财务')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.querySelector('[data-empty-scenario="business_review_finance"]')?.textContent).toContain('即将开放 · 可先和牵头专家聊聊')
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-empty-scenario="business_review_finance"] .primary-button')!.click()
    })
    expect(onOpenExpert).toHaveBeenCalledWith('AGT-003')
  })

  it('Entry 5a (39 Knowledge): filters business_scenario bases across the 10 canonical categories', () => {
    const bases: DesktopKnowledgeBase[] = [
      {
        baseId: 'kb-s1', name: '店铺增长与促销 · 投放规范', kind: 'local', scope: 'workspace',
        workspaceRefs: [], documentCount: 12, updatedAt: '2026-12-14', path: '/tmp/kb1',
        ownershipScope: 'business_scenario',
      },
      {
        baseId: 'kb-s2', name: '品牌建设 · VI 手册', kind: 'local', scope: 'workspace',
        workspaceRefs: [], documentCount: 6, updatedAt: '2026-12-14', path: '/tmp/kb2',
        ownershipScope: 'business_scenario',
      },
    ]
    const container = mountNode(createElement(KnowledgeOwnershipGroups, {
      bases,
      renderBase: (b) => createElement('li', { key: b.baseId }, b.name),
    }))
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="筛选归属层级 经营场景"]')!.click()
    })
    const filterBar = container.querySelector('[aria-label="经营场景知识筛选"]')!
    expect(filterBar.querySelectorAll('button')).toHaveLength(11)
    act(() => {
      [...filterBar.querySelectorAll('button')].find((b) => b.textContent === '品牌建设')!.click()
    })
    expect(container.textContent).toContain('品牌建设 · VI 手册')
    expect(container.textContent).not.toContain('店铺增长与促销 · 投放规范')
  })

  it('Entry 5b (15/15b Task List): renders formatted scenario · focus badge without raw subScenarioId code', () => {
    const list: DesktopMatterList = {
      state: 'read',
      code: null,
      counts: { all: 1, action: 0, inProgress: 1, acceptance: 0, completed: 0, cancelled: 0 },
      items: [{
        itemId: 'i1',
        matterRef: 'm1',
        title: '美国站广告投放周报',
        workspaceRef: null,
        workspaceTitle: null,
        partition: 'in-progress',
        triggers: [],
        acceptanceCandidateCount: 0,
        lifecycle: 'active',
        updatedAt: '2026-12-14T00:00:00.000Z',
        pinned: false,
        unread: false,
        scenarioSubId: '3.4',
      }],
    }
    const container = mountNode(createElement(AllTasksPage, {
      list,
      admin: undefined,
      navigate: () => undefined,
    }))
    const tag = container.querySelector('[data-scenario-sub="3.4"]')!
    expect(tag.textContent).toBe('店铺增长与促销 · 广告投放监控与复盘')
    expect(tag.textContent).not.toContain('3.4')
  })

  it('Wave S7C (T08): filters 53 experts by scenario and displays active scenarios + workbenches in ExpertProfileView', () => {
    const onStartChat = vi.fn()
    const container = mountNode(createElement(ExpertsPage, { onStartChat }))
    const filterBar = container.querySelector('[aria-label="按经营场景筛选专家"]')!
    expect(filterBar.querySelectorAll('button')).toHaveLength(11)

    act(() => {
      [...filterBar.querySelectorAll('button')].find((b) => b.textContent === '店铺增长与促销')!.click()
    })
    const ids = [...container.querySelectorAll('.expert-card')].map((el) => el.getAttribute('data-expert-id'))
    expect(ids).toContain('AGT-032')
    expect(ids).toContain('AGT-021')

    // Open AGT-032 (点火) profile -> verify 常参与的经营场景 & 可访问的工作台 (AD 广告工作台 live link)
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="查看点火资料"]')!.click()
    })
    expect(container.querySelector('section[aria-label="常参与的经营场景"]')?.textContent).toContain('店铺增长与促销')
    const wbSection = container.querySelector('section[aria-label="可访问的工作台"]')!
    expect(wbSection).not.toBeNull()
    expect(wbSection.textContent).toContain('AD 广告工作台')
    const adButton = wbSection.querySelector<HTMLButtonElement>('button[data-workbench-state="ready"]')!
    expect(adButton).not.toBeNull()
    expect(adButton.textContent).toBe('进入工作台')

    // Return to directory and open AGT-006 -> VOC 洞察工作台 stays honestly in 独立部署准备中
    act(() => {
      container.querySelector<HTMLButtonElement>('button[aria-label="返回专家目录"]')!.click()
    })
    act(() => {
      [...container.querySelectorAll('[aria-label="按经营场景筛选专家"] button')].find((b) => b.textContent === '全部场景')!.click()
    })
    act(() => {
      container.querySelector<HTMLButtonElement>('.expert-card[data-expert-id="AGT-006"] button[aria-label^="查看"]')!.click()
    })
    const vocSection = container.querySelector('section[aria-label="可访问的工作台"]')!
    expect(vocSection.textContent).toContain('VOC 洞察工作台')
    expect(vocSection.textContent).toContain('独立部署准备中')
    expect(vocSection.querySelector('[data-workbench-state="preparing"]')).not.toBeNull()
  })

  it('Wave S7C (T07): hides bare dsh-* package names on PluginMarketBoard main face and removes 来源 tab from UnifiedMarketBoard', () => {
    const market = mountNode(createElement(UnifiedMarketBoard, { assetKind: 'plugin', query: '' }))
    expect(market.querySelector('[role="tablist"][aria-label="市场视图"]')?.textContent).not.toContain('来源')

    const plugins = mountNode(createElement(PluginMarketBoard, {
      query: '',
      category: '全部',
      installReader: async () => ({ kind: 'unavailable', code: 'plugin-install-status-unavailable' }),
    }))
    expect(plugins.querySelector('[data-market-entry="dsh-plugin-seller-protocol"]')).toBeNull()
    expect(plugins.textContent).not.toContain('Seller Protocol')
    const translatorCard = plugins.querySelector('[data-market-entry="dsh-experimental-translator"]')!
    const visibleNotes = [...translatorCard.children].filter((el) => el.classList.contains('page-note')).map((el) => el.textContent)
    expect(visibleNotes.join(' ')).not.toContain('dsh-experimental-translator')
  })
})
