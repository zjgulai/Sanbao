/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DesktopReadoutKnowledge } from '../../src/product/app/desktop/client/client.js'
import { KnowledgePage } from '../../src/product/app/desktop/knowledge/observed-pages.js'
import { CreateMcpKnowledgeDialog } from '../../src/product/app/desktop/knowledge/mcp-kb-create-dialog.js'
import { DeliverablesAssetLibrarySection } from '../../src/product/app/desktop/session/deliverables-asset-library.js'
import type { DesktopArtifacts } from '../../src/product/app/desktop/session/session.js'
import { WorkspaceFilesTab } from '../../src/product/app/desktop/workspace/workspace-files-tab.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function mount(element: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const host = document.createElement('div')
  host.className = 'sage-desktop'
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => { root.render(element) })
  cleanups.push(() => { act(() => root.unmount()); host.remove() })
  return host
}

const flush = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

const KNOWLEDGE_READOUT: DesktopReadoutKnowledge = {
  state: 'read',
  bases: [
    {
      baseId: 'kb-local-sop',
      name: '团队投放 SOP',
      kind: 'local',
      scope: 'workspace',
      ownershipScope: 'org',
      workspaceRefs: ['ws-1'],
      documentCount: 3,
      updatedAt: '2026-12-12T09:00:00Z',
      path: '/sage/knowledge/bases/kb-local-sop',
      citationEnabled: true,
    },
    {
      baseId: 'kb-mcp-ad',
      name: '广告投放知识库',
      kind: 'mcp',
      scope: 'user',
      ownershipScope: 'business_domain',
      workspaceRefs: [],
      documentCount: 0,
      updatedAt: '2026-12-12T10:00:00Z',
      path: 'mcp://kb-agent-qa',
      citationEnabled: true,
      mcpBinding: {
        mcpServerName: 'kb-agent-qa',
        usageProtocol: '优先检索投放规则',
        unavailableFallbackText: '外部库暂不可用',
        ownershipScope: 'business_domain',
        sourceRange: {
          connectionId: '11111111-1111-4111-8111-111111111111',
          rangeMode: 'scoped_containers',
          containerRefs: [{ externalId: 'folder-ad', label: '投放文档库', isDynamicContainer: false }],
          validationState: 'verified',
        },
      },
    },
  ],
  repoWiki: {
    projects: [{
      workspaceId: 'ws-1',
      title: 'Amazon DE',
      status: 'generated',
      pageCount: 4,
      cardCount: 6,
      scannedFiles: 38,
    }],
  },
  expertKnowledgeBindings: [{
    expertId: 'AGT-001',
    baseId: 'kb-local-sop',
    serverName: null,
    displayName: '经营目标与资源统筹',
    role: 'primary',
    enabled: true,
    origin: 'user',
    configured: true,
  }],
}

describe('Wave R3 · Stitch 2.7 知识授权范围(39/39b/42)、工作区撤销写回(16c)与成果就地沉淀自动化(56)', () => {
  it('app_39/39b/42: renders RAG v4 strip, 6-layer filter, Repo Wiki, and Auth Scope matrix with real toggles', async () => {
    const postCalls: Array<{ url: string; body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (init?.method === 'POST') {
        postCalls.push({ url, body: JSON.parse(String(init.body)) })
      }
      return Response.json({ state: 'saved', baseId: 'kb-local-sop', savedAt: '2026-12-12T10:05:00Z' })
    }))

    const onKnowledgeChanged = vi.fn()
    const host = await mount(createElement(KnowledgePage, {
      readoutKnowledge: KNOWLEDGE_READOUT,
      workspaces: [{ workspaceId: 'ws-1', title: 'Amazon DE' }],
      onKnowledgeChanged,
    }))

    expect(host.querySelector('.kb-engine-bar')?.textContent).toContain('全文与语义混合检索（离线可用）')
    expect(host.querySelector('.kb-engine-bar')?.textContent).not.toMatch(/Schema v4|FTS5|RRF|BM25/u)
    expect(host.querySelector('.knowledge-wiki')?.textContent).toContain('章节结构智能索引')
    expect(host.querySelector('.knowledge-wiki')?.textContent).toContain('更新资料结构索引')
    expect(host.querySelectorAll('[data-ownership-layer]')).toHaveLength(6)

    // Filter down to 业务域, then back to 全部层级
    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="筛选归属层级 业务域"]')?.click()
    })
    expect(host.querySelectorAll('[data-ownership-layer]')).toHaveLength(1)
    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="筛选归属层级 全部层级"]')?.click()
    })
    expect(host.querySelectorAll('[data-ownership-layer]')).toHaveLength(6)

    // Switch to 授权范围 tab (app_42)
    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[role="tab"][aria-label="授权范围"]')?.click()
    })
    const table = host.querySelector('table[aria-label="知识库授权范围矩阵"]')!
    expect(table).not.toBeNull()
    expect(table.textContent).toContain('3 条')
    expect(table.querySelector('[data-document-count="unknown"]')?.textContent).toBe('未知')
    expect(table.textContent).toContain('衡远')

    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="暂停引用 团队投放 SOP"]')?.click()
    })
    await flush()
    expect(postCalls[0]).toEqual({
      url: '/.sage/knowledge/bases',
      body: { kind: 'citation-toggle', baseId: 'kb-local-sop', citationEnabled: false },
    })
    expect(onKnowledgeChanged).toHaveBeenCalledTimes(1)

    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="暂停全部引用"]')?.click()
    })
    await flush()
    expect(postCalls.length).toBeGreaterThanOrEqual(2)

    // app_39b: orthogonal 2A/2B sections and 5-state validation strip
    const dialogHost = await mount(createElement(CreateMcpKnowledgeDialog, {
      workspaces: [{ workspaceId: 'ws-1', title: 'Amazon DE' }],
      mcpServers: [{
        id: 'srv-1',
        serverName: 'kb-agent-qa',
        displayName: '广告知识',
        connectionId: '11111111-1111-4111-8111-111111111111',
        transport: 'streamable-http',
        url: 'https://example.test/mcp',
        enabled: true,
        source: 'manual',
      }],
      onClose: () => {},
    }))
    expect(dialogHost.textContent).toContain('2A · 资料归属')
    expect(dialogHost.textContent).toContain('2B · 外部资料范围')
    await act(async () => {
      dialogHost.querySelector<HTMLInputElement>('input[type="radio"][aria-label="指定文档或容器"]')?.click()
    })
    expect(dialogHost.querySelector('[aria-label="范围五态校验契约"]')?.textContent).toContain('无法访问')
    expect(dialogHost.textContent).toContain('扩大范围不影响进行中任务')
  })

  it('app_16c: renders UndoWritebackStack alongside EditDraftsSection, previews diff, and executes rollback', async () => {
    const postCalls: Array<{ url: string; body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (init?.method === 'POST') postCalls.push({ url, body })
      if (url === '/.sage/edit-drafts/diff') {
        return Response.json({
          state: 'read',
          diff: {
            draftId: 'draft-w1',
            basedVersion: 'sha-base-000001',
            currentVersion: 'sha-curr-000002',
            sourceChanged: false,
            addedLines: 1,
            removedLines: 1,
            lines: [
              { kind: 'remove', text: 'old line' },
              { kind: 'add', text: 'new line' },
            ],
            truncated: false,
          },
        })
      }
      if (url === '/.sage/edit-drafts/writeback') {
        return Response.json({ state: 'undone', draftId: 'draft-w1', receiptRef: 'undo-rec-9' })
      }
      return Response.json({ state: 'read', entries: [], truncated: false })
    }))

    const onDraftsChanged = vi.fn()
    const onRollbackExcelSnapshot = vi.fn(async () => ({ ok: true, receiptRef: 'xlsx-undo-1' }))
    const host = await mount(createElement(WorkspaceFilesTab, {
      workspaceRoot: '/Users/demo/amazon-de',
      listFiles: async () => ({ state: 'read', truncated: false, entries: [] }),
      matterSelected: true,
      excelSnapshots: [{
        reviewId: 'xlsx-rev-1',
        path: 'pricing/de-margin.xlsx',
        writtenAt: '2026-12-20T10:00:00Z',
        originalSha256: 'sha256:aaaa11112222',
        draftSha256: 'sha256:bbbb33334444',
        undoState: 'available',
        diffLines: ['DE!D4: €54.99 → €59.99 (+€5.00)'],
      }],
      onRollbackExcelSnapshot,
      editDrafts: {
        state: 'read',
        drafts: [
          {
            draftId: 'draft-w1',
            matterRef: 'matter:1',
            path: 'note.md',
            name: 'note.md',
            proposedText: 'new line',
            basedVersion: 'sha-base-000001',
            generatedBy: 'file-observation',
            createdAt: '2026-12-12T08:00:00Z',
            updatedAt: '2026-12-12T10:00:00Z',
            sourceCharacters: 8,
            proposedCharacters: 8,
            sourceState: 'unchanged',
            writeback: { state: 'written', receiptRef: 'wb-1' },
          },
          {
            draftId: 'draft-w2',
            matterRef: 'matter:1',
            path: 'done.md',
            name: 'done.md',
            proposedText: 'done',
            basedVersion: 'sha-base-000002',
            generatedBy: 'file-observation',
            createdAt: '2026-12-12T07:00:00Z',
            updatedAt: '2026-12-12T09:00:00Z',
            sourceCharacters: 4,
            proposedCharacters: 4,
            sourceState: 'unchanged',
            writeback: { state: 'undone', receiptRef: 'undo-old' },
          },
        ],
      },
      onDraftsChanged,
    }))
    await flush()

    const stack = host.querySelector('section[aria-label="撤销写回堆栈"]')!
    expect(stack.textContent).toContain('2 条可回滚')
    // Distinct aria-labels from EditDraftsSection's 撤销写回 note.md
    expect(host.querySelector('button[aria-label="撤销写回 note.md"]')).not.toBeNull()

    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="切换撤销写回堆栈"]')?.click()
    })
    expect(stack.querySelector('[data-writeback-state="undone"] button[aria-label^="一键回滚"]')).toBeNull()
    expect(stack.querySelector('[data-writeback-state="undone"]')?.textContent).toContain('已恢复写前备份')

    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="预览写回差异 pricing/de-margin.xlsx"]')?.click()
    })
    expect(stack.querySelector('[aria-label="写回差异预览 pricing/de-margin.xlsx"]')?.textContent).toContain('+€5.00')
    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="一键回滚 pricing/de-margin.xlsx"]')?.click()
    })
    await flush()
    expect(onRollbackExcelSnapshot).toHaveBeenCalledWith('xlsx-rev-1')

    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="预览写回差异 note.md"]')?.click()
    })
    await flush()
    expect(stack.querySelector('[aria-label="写回差异预览 note.md"]')?.textContent).toContain('+ new line')

    await act(async () => {
      stack.querySelector<HTMLButtonElement>('button[aria-label="一键回滚 note.md"]')?.click()
    })
    await flush()
    expect(postCalls.some((c) => c.url === '/.sage/edit-drafts/writeback' && JSON.stringify(c.body).includes('"action":"undo"'))).toBe(true)
    expect(onDraftsChanged).toHaveBeenCalledTimes(2)
  })

  it('app_56: opens DeliverableToAutomationModal in place, defaults to monthly, shows gentle hint + advanced Cron, and saves', async () => {
    const postCalls: Array<{ url: string; body: unknown }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (init?.method === 'POST') postCalls.push({ url, body })
      if (url === '/.sage/playbook') {
        return Response.json({ state: 'saved', playbook: { playbookRef: 'pb-56' } })
      }
      if (url === '/.sage/automation') {
        return Response.json({
          state: 'saved',
          definition: {
            definitionId: 'auto-56',
            name: '德国站竞品格局报告.md 定期复跑',
            schedule: { kind: 'weekly', weekdays: [1, 3, 5], time: '09:00' },
            playbookRef: 'pb-56',
            enabled: true,
            nextRunAt: '2026-12-19T09:00:00Z',
          },
        })
      }
      return Response.json({ state: 'read' })
    }))

    const onSaved = vi.fn()
    const onOpenWorkflow = vi.fn()
    const artifacts: DesktopArtifacts = {
      state: 'read',
      code: null,
      cards: [{
        artifactId: 'art-de-comp',
        name: '德国站竞品格局报告.md',
        sizeBytes: 2048,
        summary: '覆盖 TOP20 竞品价格带',
        tags: ['竞品'],
        createdAt: '2026-12-12T10:00:00Z',
        opened: false,
      }],
    }
    const host = await mount(createElement(DeliverablesAssetLibrarySection, {
      artifacts,
      matterTitle: '德国站Q4复盘',
      automationModalContext: {
        workflowOptions: [{ workflowSlug: 'user-sentiment-analysis', name: '用户情绪分析' }],
        onSaved,
        onOpenWorkflow,
      },
    }))

    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="将成果沉淀为自动化 德国站竞品格局报告.md"]')?.click()
    })
    const modal = host.querySelector('[role="dialog"][aria-label="将流程存为自动化"]')!
    expect(modal).not.toBeNull()
    expect(modal.querySelector<HTMLInputElement>('input[aria-label="自动化规则名称"]')?.value).toBe('德国站竞品格局报告.md 定期复跑')
    expect(modal.querySelector<HTMLInputElement>('input[aria-label="监控触发阈值"]')?.value).toBe('')
    expect(modal.textContent).not.toMatch(/单次费用上限|报价上限|perRunCostCap/u)
    expect(modal.textContent).not.toContain('样本不足')

    // Switch to 每周 -> gentle low-sample hint appears
    const weeklyCard = Array.from(modal.querySelectorAll<HTMLButtonElement>('.deliverable-auto-freq-card'))
      .find((btn) => btn.textContent?.includes('每周'))!
    await act(async () => { weeklyCard.click() })
    expect(modal.textContent).toContain('样本不足')

    // Advanced disclosure exposes Cron & wakeWhenClosed
    const cronBtn = Array.from(modal.querySelectorAll<HTMLButtonElement>('button'))
      .find((btn) => btn.textContent === 'Cron 表达式')!
    await act(async () => { cronBtn.click() })
    expect(modal.querySelector('input[aria-label="高级 Cron 表达式"]')).not.toBeNull()
    expect(modal.querySelector('input[aria-label="应用关闭时后台定时唤醒"]')).not.toBeNull()

    // Bidirectional workflow link works
    const switchWorkflow = Array.from(modal.querySelectorAll<HTMLButtonElement>('button'))
      .find((btn) => btn.textContent === '关联工作流')!
    await act(async () => { switchWorkflow.click() })
    await act(async () => {
      modal.querySelector<HTMLButtonElement>('button[aria-label="查看关联工作流详情"]')?.click()
    })
    expect(onOpenWorkflow).toHaveBeenCalledWith('user-sentiment-analysis')

    // Reopen and submit instruction-based automation
    await act(async () => {
      host.querySelector<HTMLButtonElement>('button[aria-label="将成果沉淀为自动化 德国站竞品格局报告.md"]')?.click()
    })
    const reopened = host.querySelector('[role="dialog"][aria-label="将流程存为自动化"]')!
    await act(async () => {
      reopened.querySelector<HTMLButtonElement>('button[aria-label="创建并启用自动化"]')?.click()
    })
    await flush()
    expect(postCalls.some((c) => c.url === '/.sage/playbook')).toBe(true)
    expect(postCalls.some((c) => c.url === '/.sage/automation')).toBe(true)
    expect(onSaved).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[role="dialog"][aria-label="将流程存为自动化"]')).toBeNull()
  })
})
