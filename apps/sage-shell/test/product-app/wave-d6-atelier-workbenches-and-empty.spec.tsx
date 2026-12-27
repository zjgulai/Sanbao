// @vitest-environment jsdom
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MatterPartitionPage } from '../../src/product/app/desktop/matter/matter-partition-page.js'
import { AllTasksPage } from '../../src/product/app/desktop/session/all-tasks-page.js'
import { OrchestrationPage } from '../../src/product/app/desktop/experts/orchestration-page.js'
import { NotificationCenterPage } from '../../src/product/app/desktop/inbox/notification-center-page.js'
import { InboxChannelsDrawer } from '../../src/product/app/desktop/inbox/inbox-channels-drawer.js'
import { DeliverablesAssetLibrarySection } from '../../src/product/app/desktop/session/deliverables-asset-library.js'
import { DeliverablePreviewPanel } from '../../src/product/app/desktop/session/deliverable-preview-panel.js'
import { ExcelDiffPanel } from '../../src/product/app/desktop/windows/excel-diff-panel.js'
import { WorkspaceCard } from '../../src/product/app/desktop/workspace/workspace-card.js'
import { WorkspaceDetailView } from '../../src/product/app/desktop/workspace/workspace-detail-view.js'
import { UndoWritebackStack } from '../../src/product/app/desktop/workspace/undo-writeback-stack.js'
import { DeliverableToAutomationModal } from '../../src/product/app/desktop/automation/deliverable-to-automation-modal.js'
import { AutomationPage } from '../../src/product/app/desktop/knowledge/observed-pages.js'
import { AutomationRuleDetail } from '../../src/product/app/desktop/automation/automation-rule-detail.js'
import { AtelierEmptyState } from '../../src/product/app/desktop/ui/atelier-empty-state.js'
import { DesktopLocaleProvider } from '../../src/product/app/desktop/ui/i18n.js'
import type { DesktopMatterList } from '../../src/product/app/desktop/client/client.js'
import type { ExcelDiffReviewView } from '../../src/appservice/contracts.js'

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

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await act(async () => {
      root.unmount()
    })
  }
  for (const host of hosts.splice(0)) host.remove()
  vi.restoreAllMocks()
})

const SAMPLE_LIST: DesktopMatterList = {
  state: 'read',
  counts: { all: 3, action: 1, inProgress: 1, acceptance: 1, completed: 0, cancelled: 0 },
  items: [
    {
      itemId: 'matter:d6-act-1',
      matterRef: 'matter:d6-act-1',
      title: '确认 SYN0000101 德站调价草案',
      workspaceRef: 'ws:de',
      workspaceTitle: '德国站工作区',
      partition: 'action',
      expertIds: ['AGT-016'],
      triggers: [{ kind: 'pending-inputs', ref: 't-1', count: 1 }],
      acceptanceCandidateCount: 0,
      lifecycle: 'active',
      updatedAt: '2026-12-27T02:40:00.000Z',
      pinned: false,
      unread: true,
      inbox: {
        source: { channelType: 'feishu', channelId: 'ch-1', senderName: '陈晨' },
        assignee: '运营负责人',
        delegate: '听澜',
      },
    },
    {
      itemId: 'matter:m61-a22-04',
      matterRef: 'matter:m61-a22-04',
      title: '德国站主图合规批次审核',
      workspaceRef: 'ws:de',
      workspaceTitle: '德国站工作区',
      partition: 'in-progress',
      expertIds: ['AGT-043'],
      triggers: [],
      acceptanceCandidateCount: 0,
      lifecycle: 'active',
      updatedAt: '2026-12-27T02:42:00.000Z',
      pinned: false,
      unread: false,
    },
    {
      itemId: 'matter:d6-acc-1',
      matterRef: 'matter:d6-acc-1',
      title: '欧盟站合规交付物验收',
      workspaceRef: 'ws:de',
      workspaceTitle: '德国站工作区',
      partition: 'acceptance',
      expertIds: ['AGT-030'],
      triggers: [],
      acceptanceCandidateCount: 1,
      lifecycle: 'active',
      updatedAt: '2026-12-27T02:30:00.000Z',
      pinned: false,
      unread: false,
    },
  ],
}

describe('Wave D6 (ADR-0726): Layer 3 workbenches, IM provenance, automation de-noising & 83b empty states', () => {
  it('15/15b/A22/21: renders InfoPopover, Sliding Pill controls, linear task sheet, and swimlane stage cards', async () => {
    const inProgHost = await mount(createElement(MatterPartitionPage, {
      page: 'in-progress',
      title: '进行中',
      note: '后台推进中。',
      list: SAMPLE_LIST,
      navigate: () => undefined,
      onOpenMatter: () => undefined,
    }))
    expect(inProgHost.querySelector('.sg-info-popover-trigger')).not.toBeNull()
    expect(inProgHost.querySelector('.sg-segmented[aria-label="视图"]')).not.toBeNull()
    expect(inProgHost.querySelector('.atelier-task-sheet')).not.toBeNull()
    expect(inProgHost.querySelector('.sg-status-dot')).not.toBeNull()
    expect(inProgHost.textContent).not.toMatch(/([^\s])\s*·\s*\1/u)
    expect(inProgHost.textContent).not.toContain('Zone 0')

    const allTasksHost = await mount(createElement(AllTasksPage, {
      list: SAMPLE_LIST,
      navigate: () => undefined,
      onOpenMatter: () => undefined,
    }))
    expect(allTasksHost.querySelector('.sg-segmented[aria-label="任务筛选"]')).not.toBeNull()
    expect(allTasksHost.querySelector('.all-tasks-sheet')).not.toBeNull()
    expect(allTasksHost.querySelector('.all-tasks-table .sg-status-dot')).not.toBeNull()

    const orchHost = await mount(createElement(OrchestrationPage, {
      playbooks: [{
        playbookRef: 'pb-1',
        name: '合规审核编排',
        steps: [
          { ordinal: 1, instruction: '理解法规目标', expertRef: 'AGT-043' },
          { ordinal: 2, instruction: '复核文案风险', expertRef: 'AGT-030', dependsOn: [1] },
        ],
      }],
      playbookRuns: [],
    }))
    expect(orchHost.querySelector('.orch-swimlane-stage-grid')).not.toBeNull()
    expect(orchHost.querySelectorAll('.orch-stage-card').length).toBeGreaterThanOrEqual(2)
    expect(orchHost.textContent).toContain('credits')
  })

  it('48/48b/61: renders M3 List-Detail split, IM remote approval provenance badge, 400px drawer, and 61 unread dot', async () => {
    const inboxHost = await mount(createElement(MatterPartitionPage, {
      page: 'action',
      title: '收件',
      note: '待我决策。',
      list: SAMPLE_LIST,
      navigate: () => undefined,
      onOpenMatter: () => undefined,
      pendingApprovalsByMatter: {
        'matter:d6-act-1': [{
          requestId: 'req-1',
          toolName: 'price_update',
          callId: 'c-1',
          reason: '需确认售价调整',
          withdrawable: true,
          summary: { action: '修改德站草稿价', target: 'SYN0000101', scope: '仅草稿' },
        }],
      },
      approvalReceipts: [{
        requestId: 'req-0',
        state: 'effective',
        outcome: 'allowed-once',
        submittedAt: '2026-12-27T02:42:00.000Z',
        code: null,
        verifyOnly: false,
        via: 'remote-im',
      }],
      onAnswerApproval: async () => ({ ok: true, state: 'accepted' as const, code: null }),
    }))
    expect(inboxHost.querySelector('.inbox-workbench-split[data-inbox-layout="list-detail"]')).not.toBeNull()
    expect(inboxHost.querySelector('.inbox-queue-sheet')).not.toBeNull()
    expect(inboxHost.querySelector('.inbox-remote-im-badge[data-remote-approval-provenance="remote-im"]')?.textContent)
      .toContain('通过飞书远程批准 · 10:42')
    expect(inboxHost.querySelector('button[aria-label="拒绝执行 price_update"]')?.textContent).toBe('驳回')
    expect(inboxHost.querySelector('button[aria-label="批准并下一条 price_update"]')?.textContent).toBe('批准并执行')

    const drawerHost = await mount(createElement(InboxChannelsDrawer, {
      open: true,
      onClose: () => undefined,
      channelsSlot: createElement('div', null, '渠道插槽'),
      messagesSlot: createElement('div', null, '消息插槽'),
    }))
    expect(drawerHost.querySelector('.sage-drawer-scrim')).not.toBeNull()
    expect(drawerHost.querySelector('.inbox-channels-drawer[role="dialog"]')).not.toBeNull()

    const notifHost = await mount(createElement(NotificationCenterPage, {
      list: SAMPLE_LIST,
      navigate: () => undefined,
      notifications: {
        state: 'read',
        items: [
          { notificationId: 'n1', kind: 'task', title: '调价草案待审批', body: '已转入收件', readAt: null, createdAt: '2026-12-27T02:40:00.000Z' },
          { notificationId: 'n2', kind: 'system', title: '自动化完成', body: '成果已存档', readAt: '2026-12-27T02:00:00.000Z', createdAt: '2026-12-27T01:50:00.000Z' },
        ],
      },
    }))
    expect(notifHost.querySelector('.sg-segmented[aria-label="通知筛选"]')?.textContent).toContain('审批与自动化')
    expect(notifHost.querySelector('[data-unread-dot="true"]')).not.toBeNull()
  })

  it('54/55/55b & 16/16b/16c: enforces zero duplicate expert char, zero sha256 leak, and Time-Machine copy', async () => {
    const libHost = await mount(createElement(DeliverablesAssetLibrarySection, {
      artifacts: {
        state: 'read',
        preview: { state: 'closed' },
        cards: [{
          artifactId: 'a1',
          name: '德国站竞品分析报告.md',
          kind: 'markdown',
          bytes: 2048,
          state: 'ready',
          preflight: { status: 'passed', summary: '预检通过', checks: ['utf8-clean:passed'] },
        }],
      },
    }))
    expect(libHost.querySelector('.sg-segmented[aria-label="成果类型筛选"]')).not.toBeNull()
    expect(libHost.textContent).toContain('望野')
    expect(libHost.textContent).not.toMatch(/([^\s])\s*·\s*\1/u)

    const previewHost = await mount(createElement(DeliverablePreviewPanel, {
      card: { artifactId: 'a1', name: '报告.md', kind: 'markdown', bytes: 100, state: 'ready' },
      categoryLabel: '市场分析报告',
      busy: false,
      onClose: () => undefined,
      onExport: () => undefined,
      onPromote: () => undefined,
    }))
    expect(previewHost.querySelector('.deliverable-doc-stage')).not.toBeNull()
    expect(previewHost.textContent).not.toContain('译 · 译境')
    expect(previewHost.textContent).not.toContain('律 · 律衡')

    const review: ExcelDiffReviewView = {
      reviewId: 'r1',
      matterRef: 'm1',
      fileName: 'pricing.xlsx',
      path: 'finance/pricing.xlsx',
      originalSha256: 'sha256:1122334455667788',
      draftSha256: 'sha256:99aabbccddeeff00',
      originalBytes: 1000,
      draftBytes: 1024,
      preparedAt: '2026-12-27T02:40:00.000Z',
      changes: [{
        sheetName: '定价',
        cellRef: 'C4',
        changeType: 'value-changed',
        oldValue: '€26.90',
        newValue: '€31.90',
        oldFormula: null,
        newFormula: null,
        deltaText: '+€5.00',
      }],
      changeCounts: { added: 0, removed: 0, 'value-changed': 1, 'formula-changed': 0, 'value-and-formula-changed': 0 },
      redlines: [{
        rule: 'gross-margin',
        label: '毛利率',
        cellRef: 'D4',
        observed: 0.228,
        threshold: 0.15,
        state: 'ok',
        regression: false,
        observedText: '毛利率 22.8%',
        thresholdText: '底线 ≥ 15.0%',
      }],
      truncated: false,
    }
    const diffHost = await mount(createElement(ExcelDiffPanel, { reviewId: 'r1', initialReview: review, embedded: true }))
    expect(diffHost.textContent).toContain('文件校验指纹')
    expect(diffHost.innerHTML).not.toMatch(/sha256|SHA-256/iu)
    expect(diffHost.querySelector('.excel-diff-cell-old')).not.toBeNull()
    expect(diffHost.querySelector('.excel-diff-cell-new')).not.toBeNull()

    const wsCardHost = await mount(createElement(WorkspaceCard, {
      entry: {
        workspaceId: 'ws:1',
        title: '德国站工作区',
        path: '/Users/demo/de',
        icon: 'folder',
        color: 'default',
        sessionCount: 2,
      },
      taskCount: 5,
      ruleCount: 2,
      onEnter: () => undefined,
      onManageRules: () => undefined,
      onEdit: () => undefined,
      onRemove: () => undefined,
    }))
    expect(wsCardHost.querySelector('.ws-card-metrics-tnum')?.textContent).toContain('任务 5 个')
    expect(wsCardHost.querySelector('.ws-card-metrics-tnum')?.textContent).toContain('规则 2 条')
    expect(wsCardHost.querySelectorAll('.ws-card-meta .control-item-badge').length).toBe(0)

    const wsDetailHost = await mount(createElement(WorkspaceDetailView, {
      entry: {
        workspaceId: 'ws:1',
        title: '德国站工作区',
        path: '/Users/demo/de',
        icon: 'folder',
        color: 'default',
        sessionCount: 2,
      },
      activeTab: 'tasks',
      onSelectTab: () => undefined,
      onBackToOverview: () => undefined,
      onNewTaskInWorkspace: () => undefined,
      onEditWorkspace: () => undefined,
      onRemoveWorkspace: () => undefined,
      matterList: SAMPLE_LIST,
      onOpenMatter: () => undefined,
    }))
    expect(wsDetailHost.querySelector('.sg-segmented#ws-detail-tab-tasks, .sg-segmented [id="ws-detail-tab-files"]')).not.toBeNull()

    const undoHost = await mount(createElement(UndoWritebackStack, {
      defaultOpen: true,
      excelSnapshotsLoaded: true,
      excelSnapshots: [{
        reviewId: 'r1',
        path: 'finance/pricing.xlsx',
        writtenAt: '2026-12-27T02:40:00.000Z',
        originalSha256: 'sha256:11223344',
        draftSha256: 'sha256:55667788',
        undoState: 'available',
        diffLines: ['sha256:11223344 -> sha256:55667788'],
      }],
      onRollbackExcelSnapshot: async () => ({ ok: true, receiptRef: 'rc-1', restoredSha256: '11223344' }),
    }))
    expect(undoHost.textContent).toContain('每次修改自动留存快照')
    expect(undoHost.textContent).toContain('知量')
    expect(undoHost.textContent).not.toMatch(/([^\s])\s*·\s*\1/u)
  })

  it('56/57/58 & 83b: enforces C7 zero cost-cap input, InfoPopover de-noising, 2x3 S3 spec grid, and 4 empty states', async () => {
    const modalHost = await mount(createElement(DeliverableToAutomationModal, {
      seed: { name: '月度复盘', instruction: '执行复核', artifactName: '报告.md', categoryLabel: '市场分析报告' },
      onClose: () => undefined,
    }))
    expect(modalHost.textContent).not.toMatch(/单次费用上限|预算上限/u)
    expect(modalHost.querySelector<HTMLButtonElement>('.deliverable-auto-freq-card[aria-pressed="true"]')?.textContent).toContain('每月')
    expect(modalHost.querySelector<HTMLInputElement>('input[aria-label="监控触发阈值"]')?.value).toBe('')

    const autoHost = await mount(createElement(AutomationPage, {
      onBack: () => undefined,
      automation: { state: 'read', schedulerState: 'running', definitions: [], runs: [] },
    }))
    expect(autoHost.querySelector('[data-automation-routing-note="true"]')).toBeNull()
    expect(autoHost.querySelector('[data-empty-surface="57"]')?.textContent).toContain('创建第一条规则')
    const infoBtn = autoHost.querySelector<HTMLButtonElement>('.sg-page-header .sg-info-popover-trigger')
    expect(infoBtn).not.toBeNull()
    await act(async () => { infoBtn!.click() })
    expect(document.body.textContent).toContain('需 Mac 开机且 Sage 运行时才执行')
    expect(document.body.textContent).toContain('结果三路分流')

    const detailHost = await mount(createElement(AutomationRuleDetail, {
      definition: {
        definitionId: 'def-1',
        name: '竞品追踪',
        enabled: true,
        schedule: { kind: 'monthly', day: 1, time: '09:00' },
        playbookRef: 'pb-1',
        nextRunAt: '2027-01-01T01:00:00.000Z',
        misfirePolicy: 'run-once',
        wakeWhenClosed: false,
      },
      runs: [{
        runId: 'run-1',
        definitionId: 'def-1',
        startedAt: '2026-12-27T01:00:00.000Z',
        endedAt: '2026-12-27T01:00:08.000Z',
        outcome: 'succeeded',
        reason: 'delivered-no-threshold',
        playbookRunRef: null,
      }],
      scheduleText: '每月 1 日 09:00',
      playbookLabel: '竞品追踪模板',
      busy: false,
      runRoutingBadge: () => ({ label: '正常完成 · 已存入成果', routeKey: 'deliverable' }),
      runNote: () => null,
      runDuration: () => '8 秒',
      formatMoment: (v) => v,
      onBack: () => undefined,
      onRunNow: () => undefined,
      onToggleEnabled: () => undefined,
    }))
    expect(detailHost.querySelectorAll('.automation-spec-grid-2x3[data-spec-grid="2x3"] .automation-spec-cell-s3').length).toBe(6)
    expect(detailHost.textContent).toContain('credits')

    const e15 = await mount(createElement(MatterPartitionPage, {
      page: 'in-progress', title: '进行中', note: '', list: { state: 'read', counts: { all: 0, action: 0, inProgress: 0, acceptance: 0 }, items: [] }, navigate: () => undefined,
    }))
    const e48 = await mount(createElement(MatterPartitionPage, {
      page: 'action', title: '收件', note: '', list: { state: 'read', counts: { all: 0, action: 0, inProgress: 0, acceptance: 0 }, items: [] }, navigate: () => undefined,
    }))
    const e54 = await mount(createElement(DeliverablesAssetLibrarySection, {
      artifacts: { state: 'read', cards: [], preview: { state: 'closed' } },
    }))
    const eDirect = await mount(createElement(AtelierEmptyState, {
      surfaceCode: '57', icon: 'clock', title: '还没有自动化规则', actionLabel: '创建第一条规则', onAction: () => undefined,
    }))
    expect(e15.textContent).toContain('发起第一个任务')
    expect(e48.textContent).toContain('待办已全部清零')
    expect(e54.textContent).toContain('体验示例工作流')
    expect(eDirect.textContent).toContain('创建第一条规则')
  })
})
