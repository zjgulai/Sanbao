/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AutomationRunsPanel } from '../../src/product/app/desktop/automation/automation-runs-panel.js'
import type { DesktopMatterList } from '../../src/product/app/desktop/client/client.js'
import { NotificationCenterPage } from '../../src/product/app/desktop/inbox/notification-center-page.js'
import type { DesktopAutomation } from '../../src/product/app/desktop/lifecycle-actions.js'
import { MatterPartitionPage } from '../../src/product/app/desktop/matter/matter-partition-page.js'
import { AllTasksPage } from '../../src/product/app/desktop/session/all-tasks-page.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

function mount(node: ReturnType<typeof createElement>): HTMLElement {
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  act(() => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); host.remove() })
  return host
}

describe('Wave S4A: core workbenches (automation detail, split inbox, billing notifications, in-progress board & task experts)', () => {
  it('Pillar 1 (app_57 / app_58): opens AutomationRuleDetail, inspects runs, shows 3-way routing & triggers run-now', async () => {
    const fetchMock = vi.fn(async () => Response.json({
      state: 'ran',
      run: {
        runId: 'run-now-1',
        definitionId: 'def-de',
        startedAt: '2026-12-13T12:00:00.000Z',
        endedAt: '2026-12-13T12:01:00.000Z',
        outcome: 'succeeded',
        reason: 'delivered-no-threshold',
      },
    }))
    vi.stubGlobal('fetch', fetchMock)

    const automation: DesktopAutomation = {
      state: 'read',
      schedulerState: 'running',
      definitions: [{
        definitionId: 'def-de',
        name: '每周德国站小家电竞品巡检',
        schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: null,
        contentKind: 'workflow_ref',
        enabled: true,
        nextRunAt: '2027-01-01T01:00:00.000Z',
        misfirePolicy: 'run-once',
        wakeWhenClosed: true,
        workflow: {
          workflowSlug: 'competitor-watch',
          inputs: { market: 'DE' },
          threshold: { metric: 'negative_ratio_pct', atLeast: 25 },
        },
        executor: { workspaceRoot: '/tmp/ws-de', expertRef: 'AGT-001' },
      }],
      runs: [
        {
          runId: 'run-1',
          definitionId: 'def-de',
          startedAt: '2026-12-01T09:00:00.000Z',
          endedAt: '2026-12-01T09:02:00.000Z',
          outcome: 'succeeded',
          reason: 'threshold-met',
        },
        {
          runId: 'run-2',
          definitionId: 'def-de',
          startedAt: '2026-12-08T09:00:00.000Z',
          endedAt: '2026-12-08T09:01:00.000Z',
          outcome: 'skipped',
          reason: 'sample-insufficient',
        },
      ],
    }

    const dom = mount(createElement(AutomationRunsPanel, { automation, onOpenWorkflow: vi.fn() }))
    act(() => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="查看规则详情 每周德国站小家电竞品巡检"]')!.click()
    })

    const detail = dom.querySelector('[aria-label="自动化规则详情 每周德国站小家电竞品巡检"]')!
    expect(detail).not.toBeNull()
    expect(detail.textContent).toContain('休眠错过时段后自动补跑一次')
    expect(detail.textContent).toContain('负面情绪占比 ≥ 25%')
    expect(detail.textContent).toContain('结果三路分流')
    expect(detail.textContent).toContain('正常存成果')
    expect(detail.textContent).toContain('≥25% 推收件')
    expect(detail.textContent).toContain('样本不足免扣费')

    const inspector = detail.querySelector('[aria-label="运行详情检查"]')!
    expect(inspector.getAttribute('data-inspected-run')).toBe('run-2')
    act(() => {
      detail.querySelector<HTMLButtonElement>('button[aria-label="检查运行 run-1"]')!.click()
    })
    expect(detail.querySelector('[aria-label="运行详情检查"]')?.getAttribute('data-inspected-run')).toBe('run-1')

    await act(async () => {
      detail.querySelector<HTMLButtonElement>('button[aria-label="详情立即运行 每周德国站小家电竞品巡检"]')!.click()
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    act(() => {
      detail.querySelector<HTMLButtonElement>('button[aria-label="返回规则列表"]')!.click()
    })
    expect(dom.querySelector('[aria-label="自动化定义列表"]')).not.toBeNull()
  })

  it('Pillar 2 (app_48 / app_48b): renders split-pane InboxDecisionPane, steps with J/K, ignores & clears to Zero-Inbox', () => {
    const onOpenMatter = vi.fn()
    const list: DesktopMatterList = {
      state: 'read',
      code: null,
      items: [
        {
          itemId: 'i1', matterRef: 'm1', title: '确认竞品销量工具授权', partition: 'action',
          workspaceRef: 'ws1', workspaceTitle: '德国市场进入',
          triggers: [{ kind: 'pending-inputs', ref: 'm1', count: 1 }],
          acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-12-13T10:00:00Z',
        },
        {
          itemId: 'i2', matterRef: 'm2', title: 'DE_Q1_BOM_v2.xlsx 到件核对', partition: 'action',
          workspaceRef: 'ws1', workspaceTitle: '德国市场进入',
          triggers: [{ kind: 'attempt-failed', ref: 'm2', count: 1 }],
          acceptanceCandidateCount: 1, lifecycle: 'active', updatedAt: '2026-12-13T09:00:00Z',
          inbox: {
            source: { channelType: 'feishu', channelId: 'ch-1', senderName: '运营群' },
            assignee: '林溪', delegate: null, handoverNote: null,
          },
        },
      ],
      counts: { action: 2, inProgress: 0, acceptance: 0 },
    }

    const dom = mount(createElement(MatterPartitionPage, {
      page: 'action', title: '收件', note: '收件工作台', list, navigate: vi.fn(), onOpenMatter,
    }))

    expect(dom.querySelector('.inbox-decision-pane')?.getAttribute('data-selected-item')).toBe('i1')
    act(() => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="下一条收件"]')!.click()
    })
    expect(dom.querySelector('.inbox-decision-pane')?.getAttribute('data-selected-item')).toBe('i2')
    expect(dom.querySelector('.inbox-decision-pane')?.textContent).toContain('飞书 · 发送人：运营群')

    const splitLayout = dom.querySelector('.inbox-split-layout')!
    act(() => {
      splitLayout.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }))
    })
    expect(dom.querySelector('.inbox-decision-pane')?.getAttribute('data-selected-item')).toBe('i1')

    act(() => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="在决策台进入事项 确认竞品销量工具授权"]')!.click()
    })
    expect(onOpenMatter).toHaveBeenCalledWith('m1')

    act(() => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="忽略并看下一项 确认竞品销量工具授权"]')!.click()
    })
    expect(dom.querySelector('.inbox-decision-pane')?.getAttribute('data-selected-item')).toBe('i2')

    act(() => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="忽略并看下一项 DE_Q1_BOM_v2.xlsx 到件核对"]')!.click()
    })
    expect(dom.textContent).toContain('今日待拍板已清零')
    expect(dom.textContent).toContain('已为你节省约')
    act(() => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="恢复已忽略项"]')!.click()
    })
    expect(dom.querySelectorAll('.partition-list > li')).toHaveLength(2)
  })

  it('Pillar 3 (app_61): adds 账务 tab and matter/billing deep-links on NotificationCenterPage', () => {
    const navigate = vi.fn()
    const onOpenMatter = vi.fn()
    const dom = mount(createElement(NotificationCenterPage, {
      navigate,
      onOpenMatter,
      list: {
        state: 'read',
        code: null,
        items: [{
          itemId: 'm-de', matterRef: 'matter:de-1', title: '德国站竞品格局调研', partition: 'acceptance',
          triggers: [], acceptanceCandidateCount: 1, lifecycle: 'active', updatedAt: '2026-12-13T10:00:00Z',
        }],
        counts: { action: 0, inProgress: 0, acceptance: 1 },
      },
      notifications: {
        state: 'read',
        unread: 2,
        items: [
          { notificationId: 'n-bill', kind: 'service', title: '本期额度已使用 85%', body: '请核对配额余量', readAt: null, createdAt: '2026-12-13T11:00:00Z' },
          { notificationId: 'n-mat', kind: 'task', title: '德国站竞品格局调研 已交付', body: '等待验收', readAt: null, createdAt: '2026-12-13T10:00:00Z' },
        ],
      },
    }))

    const billingTab = dom.querySelector<HTMLButtonElement>('button[aria-label="账务"]')!
    expect(billingTab).not.toBeNull()
    expect(billingTab.textContent).toContain('1')

    act(() => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="打开关联事项 德国站竞品格局调研 已交付"]')!.click()
    })
    expect(onOpenMatter).toHaveBeenCalledWith('matter:de-1')

    act(() => { billingTab.click() })
    expect(dom.querySelectorAll('[data-notification-kind]')).toHaveLength(1)
    act(() => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="查看账单 本期额度已使用 85%"]')!.click()
    })
    expect(navigate).toHaveBeenCalledWith('用量与账单')
  })

  it('Pillar 4 (app_15 / app_15b / app_a22_a22b): filters stalled in-progress items, renders 3-column kanban, and adds 主责专家 column in AllTasksPage', () => {
    const oldStamp = '2026-11-01T00:00:00Z'
    const freshStamp = new Date().toISOString()
    const inProgList: DesktopMatterList = {
      state: 'read',
      code: null,
      items: [
        {
          itemId: 'p-run', matterRef: 'm-run', title: '正常推进调研', partition: 'in-progress',
          workspaceRef: 'w1', workspaceTitle: '德国市场进入', expertIds: ['AGT-001'],
          triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: freshStamp,
        },
        {
          itemId: 'p-stalled', matterRef: 'm-stalled', title: '超时卡住任务', partition: 'in-progress',
          workspaceRef: 'w1', workspaceTitle: '德国市场进入', expertIds: ['AGT-002'],
          triggers: [{ kind: 'attempt-unknown', ref: 'm-stalled', count: 1 }], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: oldStamp,
        },
        {
          itemId: 'p-deliv', matterRef: 'm-deliv', title: '已出候选成果任务', partition: 'in-progress',
          workspaceRef: 'w1', workspaceTitle: '德国市场进入',
          triggers: [], acceptanceCandidateCount: 2, lifecycle: 'active', updatedAt: freshStamp,
        },
      ],
      counts: { action: 0, inProgress: 3, acceptance: 0 },
    }

    const dom = mount(createElement(MatterPartitionPage, {
      page: 'in-progress', title: '进行中', note: '推进状态', list: inProgList, navigate: vi.fn(), onOpenMatter: vi.fn(),
    }))
    const boardTab = [...dom.querySelectorAll<HTMLButtonElement>('[role="tablist"][aria-label="视图"] [role="tab"]')].find((b) => b.textContent === '看板')!
    act(() => { boardTab.click() })
    expect(dom.querySelector('[aria-label="进行中三列看板"]')).not.toBeNull()
    expect(dom.querySelector('[data-kanban-column="running"]')?.textContent).toContain('正常推进调研')
    expect(dom.querySelector('[data-kanban-column="attention"]')?.textContent).toContain('超时卡住任务')
    expect(dom.querySelector('[data-kanban-column="deliverable"]')?.textContent).toContain('已出候选成果任务')

    const stalledChip = [...dom.querySelectorAll<HTMLButtonElement>('[aria-label="进行中筛选"] [role="tab"]')].find((b) => b.textContent?.includes('卡住 1'))!
    act(() => { stalledChip.click() })
    expect(dom.querySelectorAll('.inprogress-kanban-card')).toHaveLength(1)

    const tasksDom = mount(createElement(AllTasksPage, { list: inProgList, navigate: vi.fn() }))
    const headers = [...tasksDom.querySelectorAll('.all-tasks-table thead th')].slice(0, 6).map((th) => th.textContent)
    expect(headers).toEqual(['', '任务', '工作区', '状态', '更新时间', '主责专家'])
    expect(tasksDom.querySelectorAll('.all-tasks-expert-cell')[0]?.textContent).not.toBe('')
  })
})
