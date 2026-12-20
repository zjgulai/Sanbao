/** @vitest-environment jsdom */
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  DesktopArtifacts,
  DesktopMatterLinks,
  DesktopMatterList,
  DesktopReadoutKnowledge,
  DesktopWorkspaceEntry,
} from '../../src/product/app/desktop/client/client.js'
import { ExpertTeamsPage } from '../../src/product/app/desktop/experts/expert-teams-page.js'
import { SearchPage } from '../../src/product/app/desktop/knowledge/monitor-and-search-pages.js'
import { renderHighlightedText } from '../../src/product/app/desktop/knowledge/search-federated.js'
import { DeliverablesAssetLibrarySection } from '../../src/product/app/desktop/session/deliverables-asset-library.js'
import { WorkspaceDetailView, type WorkspaceDetailTab } from '../../src/product/app/desktop/workspace/workspace-detail-view.js'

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
  cleanups.splice(0).reverse().forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

describe('Wave S4B Workbenches: Workspace KPI/Rollback, Scoped Search/Highlight, Team Edit/Lead, Deliverable Preview', () => {
  it('Pillar 1: renders real workspace KPIs, preserves 3 detail tabs, and triggers quick-rollback on versioned rules', async () => {
    const posts: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        posts.push(body)
        return Response.json({ state: 'saved', entity: 'rule', id: 'WR-ABCDEFGH', savedAt: '2026-12-10T01:00:00.000Z' })
      }
      return Response.json({
        state: 'read',
        capturedAt: '2026-12-10T00:00:00.000Z',
        rules: [{
          ruleId: 'WR-ABCDEFGH',
          workspaceRef: 'ws-de',
          title: '德语输出标准',
          body: 'v2 正文内容',
          status: 'active',
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-09T00:00:00.000Z',
          versions: [
            { version: 1, body: 'v1 正文内容', savedAt: '2026-12-01T00:00:00.000Z' },
            { version: 2, body: 'v2 正文内容', savedAt: '2026-12-09T00:00:00.000Z' },
          ],
        }],
      })
    }))

    const entry: DesktopWorkspaceEntry = {
      workspaceId: 'ws-de',
      path: '/Users/demo/amazon-de',
      title: 'Amazon DE',
      sessionCount: 2,
      createdAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }
    const matterList: DesktopMatterList = {
      state: 'read',
      code: null,
      counts: { action: 1, inProgress: 1, acceptance: 0 },
      items: [
        {
          itemId: 'i1',
          matterRef: 'm-de-1',
          title: '德语主图规范',
          workspaceRef: 'ws-de',
          workspaceTitle: 'Amazon DE',
          partition: 'action',
          triggers: [],
          acceptanceCandidateCount: 0,
          lifecycle: 'active',
          updatedAt: '2026-12-01T10:00:00.000Z',
          pinned: false,
          unread: false,
        },
        {
          itemId: 'i2',
          matterRef: 'm-us-1',
          title: '美站补货',
          workspaceRef: 'ws-us',
          workspaceTitle: 'Amazon US',
          partition: 'in-progress',
          triggers: [],
          acceptanceCandidateCount: 0,
          lifecycle: 'active',
          updatedAt: '2026-12-01T10:00:00.000Z',
          pinned: false,
          unread: false,
        },
      ],
    }
    const matterLinks: DesktopMatterLinks = { state: 'read', code: null, links: [] }
    const readoutKnowledge: DesktopReadoutKnowledge = {
      state: 'read',
      bases: [
        { baseId: 'kb-global', name: '全站规范', scope: 'user', workspaceRefs: [], documentCount: 3, updatedAt: '2026-12-01', path: '/kb/g' },
        { baseId: 'kb-de', name: '德国税务', scope: 'workspace', workspaceRefs: ['ws-de'], documentCount: 2, updatedAt: '2026-12-01', path: '/kb/de' },
        { baseId: 'kb-us', name: '美国关税', scope: 'workspace', workspaceRefs: ['ws-us'], documentCount: 9, updatedAt: '2026-12-01', path: '/kb/us' },
      ],
      repoWiki: { projects: [] },
    }

    function Harness() {
      const [tab, setTab] = useState<WorkspaceDetailTab>('tasks')
      return createElement(WorkspaceDetailView, {
        entry,
        activeTab: tab,
        onSelectTab: setTab,
        onBackToOverview: vi.fn(),
        onNewTaskInWorkspace: vi.fn(),
        onEditWorkspace: vi.fn(),
        onRemoveWorkspace: vi.fn(),
        matterList,
        matterLinks,
        readoutKnowledge,
        onOpenMatter: vi.fn(),
        listFiles: async () => ({ state: 'read', entries: [], truncated: false }),
      })
    }

    const root = await mount(createElement(Harness))
    const kpi = root.querySelector('[aria-label="工作区运行概览"]')!
    expect(kpi.textContent).toContain('1 项')
    expect(kpi.textContent).toContain('2 个')
    expect(kpi.textContent).toContain('5 篇资料')
    expect(kpi.textContent).toContain('未核验')
    expect(kpi.textContent).not.toContain('已校验')

    const tabs = Array.from(root.querySelectorAll('[role="tab"]'))
    expect(tabs.map((t) => t.textContent)).toEqual(['任务', '规则', '文件与草稿'])

    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="跳转到工作区规则"]')?.click()
    })
    await act(async () => { await Promise.resolve() })

    expect(kpi.textContent).toContain('1 条')
    expect(root.querySelector('.ws-rules-summary')?.textContent).toContain('当前生效规则 1 条')

    const quickRollback = root.querySelector<HTMLButtonElement>('button[aria-label="一键回滚到上一版 v1"]')!
    expect(quickRollback).not.toBeNull()
    await act(async () => { quickRollback.click() })
    expect(posts).toContainEqual({ action: 'rule-rollback', ruleId: 'WR-ABCDEFGH', version: 1 })
  })

  it('Pillar 2: adds workspace scoping & workspace hits without altering the 9 search tabs, and safely highlights matches', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      state: 'read',
      query: '合规',
      matters: [
        { matterRef: 'm-de-1', title: '德国合规检查', matchedField: 'goal' },
        { matterRef: 'm-us-1', title: '美国合规检查', matchedField: 'goal' },
      ],
      sessions: { state: 'available', items: [{ sessionId: 's-01', snippet: '请核对最新合规清单' }], hasMore: false },
    })))

    const openedWorkspaces: string[] = []
    const root = await mount(createElement(SearchPage, {
      navigate: vi.fn(),
      federated: {
        workspaces: [
          { workspaceId: 'ws-de', title: '德国站工作区', path: '/Users/demo/amazon-de' },
          { workspaceId: 'ws-us', title: '美国站工作区', path: '/Users/demo/amazon-us' },
        ],
        onOpenWorkspace: (wsId) => openedWorkspaces.push(wsId),
        readoutKnowledge: {
          state: 'read',
          bases: [
            { baseId: 'kb-de', name: '德站合规库', scope: 'workspace', workspaceRefs: ['ws-de'], documentCount: 4, updatedAt: '2026-12-01', path: '/kb/de' },
            { baseId: 'kb-us', name: '美站合规库', scope: 'workspace', workspaceRefs: ['ws-us'], documentCount: 6, updatedAt: '2026-12-01', path: '/kb/us' },
          ],
          repoWiki: { projects: [] },
        },
        matterList: {
          state: 'read',
          code: null,
          counts: { action: 2, inProgress: 0, acceptance: 0 },
          items: [
            { itemId: 'i1', matterRef: 'm-de-1', title: '德国合规收件待办', workspaceRef: 'ws-de', workspaceTitle: '德国站工作区', partition: 'action', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-12-01', pinned: false, unread: false },
            { itemId: 'i2', matterRef: 'm-us-1', title: '美国合规收件待办', workspaceRef: 'ws-us', workspaceTitle: '美国站工作区', partition: 'action', triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: '2026-12-01', pinned: false, unread: false },
          ],
        },
      },
    }))

    expect(root.querySelectorAll('[role="tab"]')).toHaveLength(9)

    const textarea = root.querySelector<HTMLTextAreaElement>('textarea[aria-label="搜索查询"]')!
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(textarea, '德国')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const wsHitSection = root.querySelector('[aria-label="工作区命中"]')!
    expect(wsHitSection.textContent).toContain('德国站工作区')
    expect(wsHitSection.querySelector('mark.search-highlight')?.textContent).toBe('德国')
    await act(async () => {
      wsHitSection.querySelector<HTMLElement>('li.search-hit')?.click()
    })
    expect(openedWorkspaces).toEqual(['ws-de'])

    await act(async () => {
      setter.call(textarea, '合规')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="执行搜索"]')?.click()
    })
    await act(async () => { await Promise.resolve() })

    expect(root.textContent).toContain('德国合规检查')
    expect(root.textContent).toContain('美国合规检查')
    expect(root.querySelectorAll('mark.search-highlight').length).toBeGreaterThan(0)

    const deChip = root.querySelector<HTMLButtonElement>('.search-scope-bar button[data-workspace-scope="ws-de"]')!
    await act(async () => { deChip.click() })
    expect(deChip.getAttribute('aria-pressed')).toBe('true')
    expect(root.textContent).toContain('德国合规检查')
    expect(root.textContent).not.toContain('美国合规检查')
    expect(root.textContent).toContain('德站合规库')
    expect(root.textContent).not.toContain('美站合规库')

    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="清除工作区范围"]')?.click()
    })
    expect(root.textContent).toContain('美国合规检查')
    expect(renderHighlightedText('Regex (test)+', '(test)+')).not.toBeNull()
  })

  it('Pillar 3: supports inline team rename/member editing and lead expert designation with live UI refresh', async () => {
    let currentTeam = {
      teamId: 'TEAM-12345678',
      name: '新品攻坚组',
      memberRefs: ['AGT-001', 'USR-12345678'],
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }
    const posts: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/.sage/experts') {
        return Response.json({
          state: 'read',
          experts: [{
            expertId: 'USR-12345678',
            name: '欧规通',
            role: '合规顾问',
            duty: '负责欧盟合规核查',
            style: '严谨',
            skills: [],
            tools: [],
            knowledge: '',
            group: '合规域',
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-01T00:00:00.000Z',
          }],
        })
      }
      if (url === '/.sage/teams' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { action: string; name?: string; memberRefs?: string[] }
        posts.push(body as unknown as Record<string, unknown>)
        if (body.action === 'update') {
          currentTeam = {
            ...currentTeam,
            ...(body.name === undefined ? {} : { name: body.name }),
            ...(body.memberRefs === undefined ? {} : { memberRefs: body.memberRefs }),
            updatedAt: '2026-12-02T00:00:00.000Z',
          }
        }
        return Response.json({ state: 'saved', id: currentTeam.teamId })
      }
      if (url === '/.sage/teams') {
        return Response.json({ state: 'read', teams: [currentTeam] })
      }
      return Response.json({ state: 'unavailable' }, { status: 404 })
    }))

    const root = await mount(createElement(ExpertTeamsPage, {}))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="编辑团队 新品攻坚组"]')?.click()
    })
    const nameInput = root.querySelector<HTMLInputElement>('div[aria-label="编辑自建团队表单"] input[type="text"]')!
    expect(nameInput.value).toBe('新品攻坚组')
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    await act(async () => {
      setter.call(nameInput, '新品欧洲组')
      nameInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const saveBtn = [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '保存修改')!
    await act(async () => { saveBtn.click() })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    expect(posts[0]).toEqual({
      action: 'update',
      teamId: 'TEAM-12345678',
      name: '新品欧洲组',
      memberRefs: ['AGT-001', 'USR-12345678'],
    })
    expect(root.textContent).toContain('新品欧洲组')

    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="展开 新品欧洲组"]')?.click()
    })
    expect(root.querySelector('.team-lead-badge')?.textContent).toBe('主责')
    const promoteBtn = root.querySelector<HTMLButtonElement>('button[aria-label="设 欧规通 为 新品欧洲组 主责"]')!
    await act(async () => { promoteBtn.click() })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    expect(posts[1]).toEqual({
      action: 'update',
      teamId: 'TEAM-12345678',
      memberRefs: ['USR-12345678', 'AGT-001'],
    })
    expect(root.textContent).toContain('主责：欧规通')
  })

  it('Pillar 4: opens DeliverablePreviewPanel with version diff, cross-matter filter, and source matter handoff', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/.sage/artifacts/versions?scope=all') {
        return Response.json({
          state: 'read',
          cards: [
            { artifactId: 'a-de', name: '德国市场报告.md', kind: 'markdown', bytes: 512, state: 'ready', matterRef: 'm-de-1', preflight: { status: 'passed', summary: '格式完整' } },
            { artifactId: 'a-us', name: '美国竞品报告.md', kind: 'markdown', bytes: 640, state: 'ready', matterRef: 'm-us-1', preflight: { status: 'warning', summary: '待人工核对' } },
          ],
        })
      }
      if (url.startsWith('/.sage/artifacts/versions')) {
        return Response.json({
          state: 'read',
          artifactId: 'a-de',
          name: '德国市场报告.md',
          versions: [{ version: 'v1', savedAt: '2026-12-01T00:00:00.000Z', size: 420 }],
        })
      }
      return Response.json({ state: 'unavailable' }, { status: 404 })
    }))

    const openedMatters: string[] = []
    const relaySeeds: Array<{ expertId: string; deliverableName: string; prompt: string }> = []
    const artifacts: DesktopArtifacts = {
      state: 'read',
      preview: { state: 'closed' },
      cards: [{ artifactId: 'a-de', name: '德国市场报告.md', kind: 'markdown', bytes: 512, state: 'ready', preflight: { status: 'passed', summary: '格式完整' } }],
    }

    const root = await mount(createElement(DeliverablesAssetLibrarySection, {
      artifacts,
      matterTitle: '德国市场调研',
      onOpenMatter: (ref) => openedMatters.push(ref),
      onLaunchRelayTask: (seed) => relaySeeds.push({ expertId: seed.expertId, deliverableName: seed.deliverableName, prompt: seed.prompt }),
      onPromoteToAutomation: vi.fn(),
    }))

    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="切换跨任务成果"]')?.click()
    })
    await act(async () => { await Promise.resolve() })

    const matterSelect = root.querySelector<HTMLSelectElement>('select[aria-label="按来源事项筛选成果"]')!
    expect(matterSelect).not.toBeNull()
    await act(async () => {
      matterSelect.value = 'm-de-1'
      matterSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(root.textContent).toContain('德国市场报告.md')
    expect(root.textContent).not.toContain('美国竞品报告.md')

    await act(async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="查看成果详情 德国市场报告.md"]')?.click()
    })
    const panel = root.querySelector('aside[aria-label="成果详情 德国市场报告.md"]')!
    expect(panel).not.toBeNull()
    expect(panel.textContent).toContain('格式完整')

    await act(async () => {
      panel.querySelector<HTMLButtonElement>('button[aria-label="对比成果版本 德国市场报告.md"]')?.click()
    })
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(panel.textContent).toContain('版本历史')

    await act(async () => {
      panel.querySelector<HTMLButtonElement>('button[aria-label="回到来源事项 m-de-1"]')?.click()
    })
    expect(openedMatters).toEqual(['m-de-1'])
    expect(panel.querySelector('[data-relay-strip="true"]')?.textContent).toContain('基于这份报告 · 下一轮动作')
    await act(async () => {
      panel.querySelector<HTMLButtonElement>('button[aria-label="拉起译境"]')?.click()
      panel.querySelector<HTMLButtonElement>('button[aria-label="生成核查清单"]')?.click()
    })
    expect(relaySeeds.map((seed) => seed.expertId)).toEqual(['AGT-028', 'AGT-043'])
    expect(relaySeeds[0]?.prompt).toContain('德国市场报告.md')
  })
})
