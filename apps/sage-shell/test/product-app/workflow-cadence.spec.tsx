/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AutomationRunsPanel } from '../../src/product/app/desktop/automation/automation-runs-panel.js'
import { WorkflowCadenceSection } from '../../src/product/app/desktop/extensions/workflow-cadence-section.js'
import type { DesktopAutomation } from '../../src/product/app/desktop/lifecycle-actions.js'

const mounted: Array<() => void> = []
afterEach(() => {
  mounted.splice(0).forEach((dispose) => { dispose() })
  vi.unstubAllGlobals()
})

function mount(element: ReturnType<typeof createElement>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  mounted.push(() => { act(() => { root.unmount() }); container.remove() })
  return container
}

const AUTOMATION: DesktopAutomation = {
  state: 'read',
  schedulerState: 'running',
  definitions: [
    {
      definitionId: 'auto-1', name: '每月情绪分析', schedule: { kind: 'monthly', day: 1, time: '09:00' },
      playbookRef: null, contentKind: 'workflow_ref', enabled: true, nextRunAt: '2027-01-01T01:00:00.000Z',
      workflow: { workflowSlug: 'user-sentiment-analysis', inputs: { productRef: 'B08C1W5N87', reviewWindowDays: 90 } },
    },
    {
      definitionId: 'auto-2', name: '旧巡检', schedule: { kind: 'manual' }, playbookRef: 'pb-1', enabled: false, nextRunAt: null,
    },
  ],
  runs: [],
}

describe('T-W4-04 workflow ↔ automation cross-links', () => {
  it('lists only workflow_ref definitions and says 不监控阈值 when blank', () => {
    const container = mount(createElement(WorkflowCadenceSection, { automation: AUTOMATION, onOpenAutomationForWorkflow: vi.fn() }))
    expect(container.textContent).toContain('每月情绪分析')
    expect(container.textContent).not.toContain('旧巡检')
    expect(container.textContent).toContain('不监控阈值')
    expect(container.textContent).toContain('每月 1 日 09:00')
  })

  it('navigates from the workflow block to the automation list', () => {
    const open = vi.fn()
    const container = mount(createElement(WorkflowCadenceSection, { automation: AUTOMATION, onOpenAutomationForWorkflow: open }))
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent === '管理定期运行')
    act(() => { button?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(open).toHaveBeenCalledWith('user-sentiment-analysis')
  })

  it('filters the automation list by workflow and navigates back to the workflow', () => {
    const open = vi.fn()
    const container = mount(createElement(AutomationRunsPanel, {
      automation: AUTOMATION, workflowSlugFilter: 'user-sentiment-analysis', onOpenWorkflow: open,
    }))
    expect(container.textContent).toContain('每月情绪分析')
    expect(container.textContent).not.toContain('旧巡检')
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent === '打开工作流')
    act(() => { button?.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(open).toHaveBeenCalledWith('user-sentiment-analysis')
  })
})
