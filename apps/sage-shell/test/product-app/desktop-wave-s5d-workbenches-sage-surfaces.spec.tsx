/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { buildTextDocument } from '../../src/main/matter/artifact-preview.js'
import { AutomationForm } from '../../src/product/app/desktop/automation/automation-form.js'
import type { DesktopMatterList, DesktopReadoutCollaboration, DesktopWorkspaceEntry } from '../../src/product/app/desktop/client/client.js'
import type { DesktopRepoWikiProject } from '../../src/product/app/desktop/client/client-knowledge-parser.js'
import type { DesktopKnowledgeBase } from '../../src/product/app/desktop/client/client-readout-parsers.js'
import type { ExternalQueryPreviewOutcome } from '../../src/product/app/desktop/client/external-query-preview.js'
import type { DesktopEditDraftSlot } from '../../src/product/app/desktop/composer/edit-drafts.js'
import { EditDraftsSection } from '../../src/product/app/desktop/composer/edit-drafts-view.js'
import { OrchestrationEvolutionSection } from '../../src/product/app/desktop/experts/orchestration-evolution-section.js'
import { CollaborationPage } from '../../src/product/app/desktop/knowledge/collaboration-page.js'
import { ExternalKnowledgeBaseDetail } from '../../src/product/app/desktop/knowledge/external-kb-detail.js'
import { ExternalQueryPreview } from '../../src/product/app/desktop/knowledge/mcp-query-preview.js'
import { RepoWikiSection } from '../../src/product/app/desktop/knowledge/repo-wiki-section.js'
import { UnifiedMarketBoard } from '../../src/product/app/desktop/extensions/unified-market-board.js'
import { DomainSourcesPanel } from '../../src/product/app/desktop/matter/domain-sources-panel.js'
import { DomainTicketsPanel } from '../../src/product/app/desktop/matter/domain-tickets-panel.js'
import { MatterPartitionPage } from '../../src/product/app/desktop/matter/matter-partition-page.js'
import { MarketInsightsCard } from '../../src/product/app/desktop/session/MarketInsightsCard.js'
import { SchedulePanel } from '../../src/product/app/desktop/session/schedule-panel.js'
import type { DesktopApprovalCard } from '../../src/product/app/desktop/session/session.js'
import { BillingEstimateSection } from '../../src/product/app/desktop/settings/billing-estimate-section.js'
import { DiagnosticsExportSection } from '../../src/product/app/desktop/settings/diagnostics-export-section.js'
import { RecentRefusalsSection } from '../../src/product/app/desktop/settings/recent-refusals-section.js'
import { DiagnosticsPane } from '../../src/product/app/desktop/settings/settings-diagnostics-pane.js'
import { MemoryPane } from '../../src/product/app/desktop/settings/settings-memory-pane.js'
import { NotificationsPane } from '../../src/product/app/desktop/settings/settings-notifications-pane.js'
import { RouteMetricsSection } from '../../src/product/app/desktop/settings/settings-route-metrics.js'
import { SettingsSandboxCompanionsSection } from '../../src/product/app/desktop/settings/settings-sandbox-companions-pane.js'
import { ShortcutsPane } from '../../src/product/app/desktop/settings/settings-shortcuts.js'
import { ToolsCatalogPane } from '../../src/product/app/desktop/settings/settings-tools-pane.js'
import { DESKTOP_COPY_EN } from '../../src/product/app/desktop/ui/copy-catalog-en.js'
import { DesktopLocaleProvider } from '../../src/product/app/desktop/ui/i18n.js'
import { deterministicCellDeltaText } from '../../src/main/files/excel-diff-engine.js'
import { ExcelDiffPanel } from '../../src/product/app/desktop/windows/excel-diff-panel.js'
import { WorkspaceDetailView } from '../../src/product/app/desktop/workspace/workspace-detail-view.js'

const cleanups: Array<() => void> = []

async function mount(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(node)
  })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Wave S5D: workbench micro-gaps, feature gates, useDesktopCopy & Sage-unique 2.7 surfaces', () => {
  it('Gap 54: offers cross-matter switch when current asset library is empty and handles empty all-scope cleanly', async () => {
    let scopeAllEmpty = false
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/.sage/artifacts/versions?scope=all')) {
        return Response.json(scopeAllEmpty
          ? { state: 'read', cards: [] }
          : {
            state: 'read',
            cards: [{ artifactId: 'ext-1', name: '跨任务竞品总结.md', kind: 'markdown', bytes: 120, state: 'ready', matterRef: 'm-other' }],
          })
      }
      return Response.json({ state: 'unavailable', reason: 'unexpected-route' })
    }))

    const list: DesktopMatterList = {
      state: 'read', code: null, counts: { action: 0, inProgress: 0, acceptance: 1 },
      items: [{
        itemId: 'acc-1', matterRef: 'm-acc', title: '德国站待验收', workspaceRef: 'ws-1', workspaceTitle: '德国站',
        partition: 'acceptance', triggers: [], acceptanceCandidateCount: 1, lifecycle: 'active',
        updatedAt: '2026-12-13T10:00:00.000Z', pinned: false, unread: false,
      }],
    }
    const dom = await mount(createElement(MatterPartitionPage, {
      page: 'acceptance', title: '成果', note: '成果工作台', list,
      artifacts: { state: 'read', cards: [], preview: { state: 'closed' } },
      navigate: vi.fn(),
    }))

    await act(async () => {
      dom.querySelector<HTMLButtonElement>('#matter-deliverable-tab-library')!.click()
    })
    expect(dom.textContent).toContain('还没有产物资产。')
    expect(dom.querySelector('button[aria-label="查看待验收事项"]')).not.toBeNull()
    const crossBtn = dom.querySelector<HTMLButtonElement>('button[aria-label="切换跨任务成果"]')!
    expect(crossBtn).not.toBeNull()

    await act(async () => { crossBtn.click() })
    expect(dom.textContent).toContain('跨任务竞品总结.md')

    scopeAllEmpty = true
    const domEmptyAll = await mount(createElement(MatterPartitionPage, {
      page: 'acceptance', title: '成果', note: '成果工作台', list,
      artifacts: { state: 'read', cards: [], preview: { state: 'closed' } },
      navigate: vi.fn(),
    }))
    await act(async () => {
      domEmptyAll.querySelector<HTMLButtonElement>('#matter-deliverable-tab-library')!.click()
    })
    await act(async () => {
      domEmptyAll.querySelector<HTMLButtonElement>('button[aria-label="切换跨任务成果"]')!.click()
    })
    expect(domEmptyAll.textContent).toContain('跨任务范围内暂无产物资产。')
  })

  it('Gap 55: renders script-free offline Markdown preview with CSS radio tabs and strict XSS escaping', () => {
    const doc = buildTextDocument({
      name: 'market-brief.md',
      kind: 'markdown',
      text: '# Market Brief\n\n| Metric | Value |\n| --- | --- |\n| ROAS | **3.4x** |\n\n<script>alert(1)</script>\n\n[Docs](https://example.com) [Bad](javascript:alert(1))',
      lines: 9,
      eof: false,
      bytes: 256,
    })
    expect(doc).toContain('<article class="md-rendered">')
    expect(doc).toContain('<h1>Market Brief</h1>')
    expect(doc).toContain('<table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody><tr><td>ROAS</td><td><strong>3.4x</strong></td></tr></tbody></table>')
    expect(doc).toContain('<a href="https://example.com" rel="noreferrer noopener">Docs</a>')
    expect(doc).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(doc).not.toContain('<script>')
    expect(doc).not.toContain('href="javascript:')
    expect(doc).toContain('<pre class="md-source">')
    expect(doc).toContain('id="md-rendered"')
    expect(doc).toContain('id="md-source"')
    expect(doc).toContain('本页到第 9 行')
  })

  it('Gap 55b: renders 5-column Excel diff with backend deltaText (no frontend math) and pre-writeback snapshot badge', async () => {
    expect(deterministicCellDeltaText('€54.99', '€59.99')).toBe('+€5.00')
    expect(deterministicCellDeltaText('21.4%', '24.8%')).toBe('+3.4%')
    expect(deterministicCellDeltaText('4.67', '4.03')).toBe('-0.64')
    expect(deterministicCellDeltaText('42', '42')).toBe('0')
    expect(deterministicCellDeltaText('USD', '100')).toBeUndefined()

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      state: 'read',
      review: {
        reviewId: 'rev-1', matterRef: 'm-1', fileName: 'de_margin.xlsx', path: 'calc/de_margin.xlsx',
        originalSha256: 'sha256:111111111111', draftSha256: 'sha256:222222222222',
        originalBytes: 1200, draftBytes: 1300, preparedAt: '2026-12-13T10:00:00.000Z',
        changes: [
          { sheetName: 'DE', cellRef: 'D4', changeType: 'value-changed', oldValue: '€54.99', newValue: '€59.99', oldFormula: null, newFormula: null, deltaText: '+€5.00' },
          { sheetName: 'DE', cellRef: 'E4', changeType: 'value-changed', oldValue: '100', newValue: '125', oldFormula: null, newFormula: null },
        ],
        changeCounts: { total: 2, valueChanged: 2, formulaChanged: 0, added: 0, removed: 0 },
        redlines: [], truncated: false,
      },
    })))

    const excelDom = await mount(createElement(ExcelDiffPanel, { reviewId: 'rev-1' }))
    const headers = Array.from(excelDom.querySelectorAll('.excel-diff-table th')).map((th) => th.textContent)
    expect(headers).toEqual(['单元格', '字段说明', '修改前（原值 / 公式）', '修改后（新值 / 公式）', '变动差值'])
    const deltaCells = excelDom.querySelectorAll('.excel-diff-delta')
    expect(deltaCells[0]?.getAttribute('data-delta-dir')).toBe('up')
    expect(deltaCells[0]?.textContent).toBe('+€5.00')
    expect(deltaCells[1]?.getAttribute('data-delta-dir')).toBe('none')
    expect(deltaCells[1]?.textContent).toBe('—')

    const draftSlot: DesktopEditDraftSlot = {
      state: 'read',
      code: null,
      drafts: [{
        draftId: 'd-1', matterRef: 'm-1', path: 'listing.md', name: 'listing.md',
        proposedText: 'Pure stainless steel bottle', basedVersion: 'sha256:1234567890ab',
        generatedBy: 'file-observation', createdAt: '2026-12-13T09:00:00.000Z',
        updatedAt: '2026-12-13T10:00:00.000Z', sourceCharacters: 20, proposedCharacters: 27,
        sourceState: 'unchanged', writeback: { state: 'written', receiptRef: 'rcpt-1' },
      }],
    }
    const draftsDom = await mount(createElement(DesktopLocaleProvider, {
      locale: 'en',
      children: createElement(EditDraftsSection, { slot: draftSlot, matterSelected: true }),
    }))
    expect(draftsDom.querySelector('.edit-draft-snapshot-badge')?.textContent).toBe('已留存写前备份')
    expect(draftsDom.textContent).toContain(DESKTOP_COPY_EN.composer.draftIntro)
  })

  it('Gap 48 & Gap a08d: executes inline InboxDecisionPane approval and degrades off-viewport MarketInsightsCard citations', async () => {
    const onAnswerApproval = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))
    const approval: DesktopApprovalCard = {
      requestId: 'req-1', toolName: 'shopify_price_update', callId: 'call-1',
      reason: '毛利低于阈值需确认改价', withdrawable: true,
      summary: { action: '调整德国站售价', target: 'SKU-DE-01', scope: '当前任务' },
    }
    const list: DesktopMatterList = {
      state: 'read', code: null, counts: { action: 2, inProgress: 0, acceptance: 0 },
      items: [
        {
          itemId: 'i-1', matterRef: 'm-approve', title: '确认调价申请', workspaceRef: 'ws-1', workspaceTitle: '德国站',
          partition: 'action', triggers: [{ kind: 'pending-inputs', ref: 't-1', count: 1 }],
          acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-12-13T10:00:00.000Z', pinned: false, unread: false,
        },
        {
          itemId: 'i-2', matterRef: 'm-other', title: '另一条无关事项', workspaceRef: 'ws-1', workspaceTitle: '德国站',
          partition: 'action', triggers: [],
          acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-12-13T09:00:00.000Z', pinned: false, unread: false,
        },
      ],
    }

    const inboxDom = await mount(createElement(MatterPartitionPage, {
      page: 'action', title: '收件', note: '收件工作台', list, navigate: vi.fn(),
      pendingApprovalsByMatter: { 'm-approve': [approval] },
      onAnswerApproval,
    }))
    expect(inboxDom.querySelector('.inbox-decision-approval')?.textContent).toContain('调整德国站售价')
    await act(async () => {
      inboxDom.querySelector<HTMLButtonElement>('button[aria-label="批准执行 shopify_price_update"]')!.click()
    })
    expect(onAnswerApproval).toHaveBeenCalledWith('m-approve', 'req-1', 'allowed-once')
    expect(inboxDom.querySelector('.inbox-decision-approval')?.textContent).toContain('已记录批准执行')

    await act(async () => {
      inboxDom.querySelector<HTMLButtonElement>('button[aria-label="下一条收件"]')!.click()
    })
    expect(inboxDom.querySelector('.inbox-decision-approval')).toBeNull()

    const onDecideAcceptance = vi.fn(async () => ({ kind: 'saved' as const, outcome: 'accepted' as const, locked: true }))
    const drainList: DesktopMatterList = {
      state: 'read', code: null, counts: { action: 2, inProgress: 0, acceptance: 0 },
      items: [
        {
          itemId: 'd-1', matterRef: 'm-approve', title: '审批项', workspaceRef: 'ws-1', workspaceTitle: '德国站',
          partition: 'action', triggers: [{ kind: 'pending-inputs', ref: 't-1', count: 1 }],
          acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-12-13T10:00:00.000Z', pinned: false, unread: false,
        },
        {
          itemId: 'd-2', matterRef: 'm-accept', title: '验收项', workspaceRef: 'ws-1', workspaceTitle: '德国站',
          partition: 'action', triggers: [],
          acceptanceCandidateCount: 1, lifecycle: 'active', updatedAt: '2026-12-13T09:00:00.000Z', pinned: false, unread: false,
        },
      ],
    }
    const drainDom = await mount(createElement(MatterPartitionPage, {
      page: 'action', title: '收件', note: '收件工作台', list: drainList, navigate: vi.fn(),
      pendingApprovalsByMatter: { 'm-approve': [approval] },
      onAnswerApproval,
      onDecideAcceptance,
    }))
    await act(async () => {
      drainDom.querySelector<HTMLButtonElement>('button[aria-label="批准并下一条 shopify_price_update"]')!.click()
    })
    expect(drainDom.querySelector('.inbox-decision-acceptance')).not.toBeNull()
    await act(async () => {
      drainDom.querySelector<HTMLButtonElement>('button[aria-label="验收通过并下一条 验收项"]')!.click()
    })
    expect(onDecideAcceptance).toHaveBeenCalledWith({
      matterRef: 'm-accept', outcome: 'accepted', reason: '收件台快捷验收通过', artifactVersion: null, lock: true,
    })
    expect(drainDom.textContent).toContain('今日待拍板已清零')
    expect(drainDom.textContent).toContain('已为你节省约')

    const onOpenDocument = vi.fn()
    const insightsDom = await mount(createElement(MarketInsightsCard, {
      items: [{
        insightId: 'ins-1', evidenceLevel: 'high_confidence', claimText: '德国站保温杯退货主因为密封圈',
        occurrenceRefs: [
          { docId: 'doc-in', docTitle: '店内报告', excerpt: '密封圈反馈 18 次' },
          { docId: 'doc-out', docTitle: '外部评测', excerpt: '防漏测试说明' },
        ],
      }],
      visibleDocIds: new Set(['doc-in']),
      onOpenDocument,
    }))
    expect(insightsDom.querySelector('[data-ref-key^="doc-in:"]')?.textContent).toContain('定位来源')
    const outChip = insightsDom.querySelector<HTMLButtonElement>('[data-ref-key^="doc-out:"][data-ref-outside="true"]')!
    expect(outChip.textContent).toContain('查看原文档')
    await act(async () => { outChip.click() })
    expect(onOpenDocument).toHaveBeenCalledWith('doc-out')
  })

  it('mounts FeatureGateNotice for computer-use & workspace sharing and switches settings panes via useDesktopCopy()', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/.sage/memory')) {
        return Response.json({ state: 'read', items: [], settings: { autoMemory: true, distillModel: 'sage-standard', recallEnabled: true } })
      }
      if (url.includes('/.sage/billing')) {
        return Response.json({ state: 'read', priceBook: { currency: 'CNY', units: [] }, records: [] })
      }
      return Response.json({ state: 'unavailable', reason: 'not-stubbed' })
    }))

    const entry: DesktopWorkspaceEntry = {
      workspaceId: 'ws-de', path: '/Users/demo/amazon-de', title: 'Amazon DE', sessionCount: 1,
      createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-13T00:00:00.000Z', icon: '方格', color: '蓝',
    }
    const emptyList: DesktopMatterList = { state: 'read', code: null, counts: { action: 0, inProgress: 0, acceptance: 0 }, items: [] }

    const gatesDom = await mount(createElement(DesktopLocaleProvider, {
      locale: 'en',
      children: createElement('div', null,
        createElement(SettingsSandboxCompanionsSection),
        createElement(AutomationForm, { onClose: vi.fn() }),
        createElement(WorkspaceDetailView, {
          entry, activeTab: 'tasks', onSelectTab: vi.fn(), onBackToOverview: vi.fn(),
          onNewTaskInWorkspace: vi.fn(), onEditWorkspace: vi.fn(), onRemoveWorkspace: vi.fn(),
          matterList: emptyList, onOpenMatter: vi.fn(),
        }),
        createElement(MemoryPane),
        createElement(NotificationsPane),
        createElement(ToolsCatalogPane, { toolsCatalog: { state: 'read', entries: [] } }),
        createElement(ShortcutsPane),
        createElement(DiagnosticsPane),
        createElement(DiagnosticsExportSection),
        createElement(BillingEstimateSection),
      ),
    }))

    expect(gatesDom.querySelectorAll('[data-feature-gate-id="automation.computer-use"]').length).toBeGreaterThanOrEqual(2)
    expect(gatesDom.querySelector('[data-feature-gate-id="workspace.member-sharing"]')).not.toBeNull()
    expect(gatesDom.textContent).not.toContain('成员与权限')
    expect(gatesDom.textContent).toContain(DESKTOP_COPY_EN.settings.sandboxTitle)
    expect(gatesDom.textContent).toContain(DESKTOP_COPY_EN.workspace.backToOverview)
    expect(gatesDom.textContent).toContain(DESKTOP_COPY_EN.settings.memoryAutoNote)
    expect(gatesDom.textContent).toContain(DESKTOP_COPY_EN.settings.notificationsSubtitle)
    expect(gatesDom.textContent).toContain(DESKTOP_COPY_EN.settings.toolsTitle)
    expect(gatesDom.textContent).toContain(DESKTOP_COPY_EN.settings.shortcutsTitle)
    expect(gatesDom.textContent).toContain(DESKTOP_COPY_EN.settings.diagnosticsTitle)
    expect(gatesDom.textContent).toContain(DESKTOP_COPY_EN.settings.diagnosticsOpenCrashDumps)
    expect(gatesDom.textContent).toContain(DESKTOP_COPY_EN.settings.billingEstimateNote)
  })

  it('aligns Sage-unique surfaces to Stitch 2.7 PageHeader, usage-card, sage-tone-badge and usage-table-wrap', async () => {
    const collabReadout: DesktopReadoutCollaboration = {
      state: 'read', code: null, projects: [], issues: [], discussions: [], workItems: [],
    }
    const wikiProjects: readonly DesktopRepoWikiProject[] = [{
      workspaceId: 'ws-1', title: 'Sage', status: 'generated', pageCount: 2, cardCount: 1,
    }]
    const kbBase: DesktopKnowledgeBase = {
      baseId: 'kb-1', name: '外部政策库', kind: 'mcp', scope: 'user', workspaceRefs: [],
      documentCount: 0, updatedAt: '2026-12-13T00:00:00.000Z', path: 'mcp://amazon',
      mcpBinding: {
        mcpServerName: 'amazon', usageProtocol: '', unavailableFallbackText: '', ownershipScope: 'personal',
        sourceRange: { connectionId: 'c-1', rangeMode: 'scoped_containers', containerRefs: [], validationState: 'pending' },
      },
    }
    const previewFn = async (): Promise<ExternalQueryPreviewOutcome> => ({ state: 'hit', total: 1, items: [{ docId: 'd1', title: 'FBA', excerpt: 'ok' }] })

    const dom = await mount(createElement('div', null,
      createElement(CollaborationPage, { readoutCollaboration: collabReadout, embedded: false }),
      createElement(RepoWikiSection, { projects: wikiProjects }),
      createElement(OrchestrationEvolutionSection, { runs: [] }),
      createElement(DomainTicketsPanel, {
        domain: {
          state: 'read',
          sources: [{ kind: 'fs-watch', watchId: 'w1', directory: 'inbox', armed: true, reason: null }],
          tickets: [{
            ticketId: 'tk-1', threadKey: 'th-1', state: 'pending',
            mandate: { policyVersion: '1', scope: {}, matchedRules: ['r1'], grantedAt: '2026-12-13T00:00:00.000Z' },
            triggerKeys: ['k1'], summary: '核对到货', instruction: 'check', createdAt: '2026-12-13T00:00:00.000Z',
            decidedAt: null, endedAt: null, endReason: null, lastDispatch: null,
          }],
        },
      }),
      createElement(SchedulePanel, {
        catalog: {
          state: 'read',
          entries: [{ id: 's1', sessionId: 'sess-1', kind: 'daily', title: '巡检', prompt: 'run', status: 'active', scheduledAt: '2026-12-13T09:00:00.000Z', lastDeliveryAt: null }],
        },
        matterRef: 'm-1',
      }),
      createElement(UnifiedMarketBoard, { assetKind: 'plugin', query: '' }),
      createElement(ExternalQueryPreview, { baseId: 'kb-1', preview: previewFn }),
      createElement(ExternalKnowledgeBaseDetail, { base: kbBase }),
      createElement(DomainSourcesPanel, { sources: [{ kind: 'fs-watch', watchId: 'w2', directory: 'docs', armed: false, reason: 'paused' }] }),
      createElement(RouteMetricsSection, {
        routeMetrics: {
          routes: [{
            route: 'deepseek-chat', turns: 3, turnsWithoutTokens: 0, failedTurns: 0,
            inputTokens: 100, outputTokens: 50, cacheReadTokens: 20, cacheWriteTokens: 0,
            failuresByCode: [], failureCodesOmitted: 0,
          }],
          unattributedTurns: 0,
        },
      }),
      createElement(RecentRefusalsSection),
    ))

    expect(dom.querySelector('.collaboration-page .sg-page-header h1')?.textContent).toBe('项目协作')
    expect(dom.querySelectorAll('.usage-card').length).toBeGreaterThanOrEqual(7)
    expect(dom.querySelectorAll('.sage-tone-badge').length).toBeGreaterThanOrEqual(6)
    expect(dom.querySelector('.usage-table-wrap .usage-table')).not.toBeNull()
  })
})
