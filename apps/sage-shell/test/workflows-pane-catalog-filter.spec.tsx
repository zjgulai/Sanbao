/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  STORE_CANONICAL_WORKFLOWS,
  deriveStoreAutomationWorkflowOptions,
  deriveStoreRunnableWorkflows,
  mergeDynamicWorkflowCatalog,
  sortWorkflowCatalogLiveFirst,
} from '../src/product/app/desktop/extensions/store-workflow-catalog.js'
import { WorkflowsPane } from '../src/product/app/desktop/extensions/workflows-pane.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'read', data: [] })))
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function mount(element: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => {
    act(() => { root.unmount() })
    container.remove()
  })
  return container
}

async function click(element: Element | null): Promise<void> {
  expect(element).not.toBeNull()
  await act(async () => {
    ;(element as HTMLElement).click()
    await Promise.resolve()
  })
}

function buttonByText(scope: ParentNode, text: string): HTMLButtonElement {
  const found = [...scope.querySelectorAll('button')].find((item) => item.textContent?.includes(text))
  expect(found, `button: ${text}`).toBeDefined()
  return found as HTMLButtonElement
}

describe('SANBAO-36 / SANBAO-18: store catalog single source, live-first order, live-only filter & collapsible roadmap', () => {
  it('derives runnable and automation workflow options from the single catalog source without content-review injection', () => {
    expect(deriveStoreRunnableWorkflows(STORE_CANONICAL_WORKFLOWS)).toEqual([
      { slug: 'user-sentiment-analysis', title: '用户情绪分析' },
    ])
    expect(deriveStoreAutomationWorkflowOptions(STORE_CANONICAL_WORKFLOWS)).toEqual([
      { workflowSlug: 'user-sentiment-analysis', name: '用户情绪分析' },
    ])
    expect(deriveStoreRunnableWorkflows(STORE_CANONICAL_WORKFLOWS).some((item) => item.slug === 'content-review')).toBe(false)

    const reversed = [...STORE_CANONICAL_WORKFLOWS].reverse()
    const sorted = sortWorkflowCatalogLiveFirst(reversed)
    expect(sorted[0]?.status).toBe('live')
    expect(sorted[0]?.slug).toBe('user-sentiment-analysis')
    expect(sorted.slice(1).every((item) => item.status !== 'live')).toBe(true)

    const merged = mergeDynamicWorkflowCatalog(reversed, null, new Map())
    expect(merged[0]?.status).toBe('live')
    expect(merged[0]?.slug).toBe('user-sentiment-analysis')
  })

  it('places live workflows first, expands/collapses 筹备中路线图, and filters by 仅看可试跑 with accessible states', async () => {
    const reversed = [...STORE_CANONICAL_WORKFLOWS].reverse()
    const container = mount(createElement(WorkflowsPane, { catalog: reversed }))

    const liveSection = container.querySelector('[data-section="live"]')!
    const roadmapSection = container.querySelector('[data-section="roadmap"]')!
    expect(liveSection).not.toBeNull()
    expect(roadmapSection).not.toBeNull()
    expect(liveSection.querySelectorAll('.wf-card')).toHaveLength(1)
    expect(liveSection.querySelector('.wf-card')?.getAttribute('data-workflow-slug')).toBe('user-sentiment-analysis')
    expect(roadmapSection.querySelectorAll('.wf-card')).toHaveLength(7)
    expect(liveSection.compareDocumentPosition(roadmapSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const roadmapToggle = container.querySelector<HTMLButtonElement>('#wf-roadmap-toggle')!
    expect(roadmapToggle).not.toBeNull()
    expect(roadmapToggle.textContent).toContain('筹备中路线图')
    expect(roadmapToggle.textContent).toContain('7')
    expect(roadmapToggle.getAttribute('aria-expanded')).toBe('false')
    expect(roadmapToggle.getAttribute('aria-controls')).toBe('wf-roadmap-grid')
    expect(roadmapSection.getAttribute('aria-labelledby')).toBe('wf-roadmap-toggle')
    const roadmapGrid = container.querySelector<HTMLElement>('#wf-roadmap-grid')!
    expect(roadmapGrid.hidden).toBe(true)

    await click(roadmapToggle)
    expect(roadmapToggle.getAttribute('aria-expanded')).toBe('true')
    expect(roadmapGrid.hidden).toBe(false)
    await click(roadmapToggle)
    expect(roadmapToggle.getAttribute('aria-expanded')).toBe('false')
    expect(roadmapGrid.hidden).toBe(true)

    const liveOnlyToggle = container.querySelector<HTMLButtonElement>('[data-testid="wf-live-only-toggle"]')!
    expect(liveOnlyToggle).not.toBeNull()
    expect(liveOnlyToggle.textContent).toContain('仅看可试跑')
    expect(liveOnlyToggle.getAttribute('aria-pressed')).toBe('false')
    await click(liveOnlyToggle)
    expect(liveOnlyToggle.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelectorAll('.wf-card')).toHaveLength(1)
    expect(container.querySelector('[data-section="roadmap"]')).toBeNull()
    expect(container.querySelector('#wf-roadmap-toggle')).toBeNull()

    await click(liveOnlyToggle)
    expect(liveOnlyToggle.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelectorAll('.wf-card')).toHaveLength(8)
    expect(container.querySelector('[data-section="roadmap"]')).not.toBeNull()
  })

  it('auto-expands roadmap when filters leave only coming-soon matches, and shows honest empty state with 仅看可试跑', async () => {
    const container = mount(createElement(WorkflowsPane, { catalog: STORE_CANONICAL_WORKFLOWS }))

    const adScenarioChip = [...container.querySelectorAll('[aria-label="经营场景筛选"] button')]
      .find((item) => item.textContent === '店铺增长与促销') as HTMLButtonElement
    await click(adScenarioChip)
    const roadmapToggle = container.querySelector<HTMLButtonElement>('#wf-roadmap-toggle')!
    expect(roadmapToggle).not.toBeNull()
    expect(roadmapToggle.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector<HTMLElement>('#wf-roadmap-grid')!.hidden).toBe(false)
    expect(container.querySelectorAll('.wf-card')).toHaveLength(1)
    expect(container.querySelector('.wf-card')?.getAttribute('data-workflow-slug')).toBe('ad-diagnosis')

    const liveOnlyToggle = container.querySelector<HTMLButtonElement>('[data-testid="wf-live-only-toggle"]')!
    await click(liveOnlyToggle)
    expect(container.querySelector('.wf-empty-search')).not.toBeNull()
    expect(container.querySelector('.empty-card')).toBeNull()
    expect(container.querySelectorAll('.wf-card')).toHaveLength(0)

    await click(container.querySelector('.wf-empty-search button'))
    expect(container.querySelector<HTMLButtonElement>('[data-testid="wf-live-only-toggle"]')!.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelectorAll('.wf-card')).toHaveLength(8)
  })
})
