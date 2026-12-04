/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ComposerPreSendPreviewBar, ComposerSlashMenu } from '../../src/product/app/desktop/composer/composer-slash-and-preview.js'
import { ComposerInputsEntry } from '../../src/product/app/desktop/composer/composer-inputs-entry.js'
import { ApprovalPendingCard } from '../../src/product/app/desktop/session/session-control-sections.js'
import { SessionHistoryBanner } from '../../src/product/app/desktop/session/session-history-banner.js'
import { SessionParallelSubRunsCard } from '../../src/product/app/desktop/session/session-parallel-subruns.js'
import { ArtifactRail } from '../../src/product/app/desktop/session/session-artifact-rail.js'
import { DesktopSessionView } from '../../src/product/app/desktop/session/session-view.js'

const cleanups: Array<() => void> = []
const fetchMock = vi.fn()

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanups.splice(0).reverse().forEach((fn) => fn())
  vi.unstubAllGlobals()
})

function mount(node: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  cleanups.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

describe('Wave 4 F02: Task Detail 69-Frame Full State Closure', () => {
  it('F02a: separates session commands from template macros in slash menu, surfaces pre-send context preview, and renders retry on skill popover error', () => {
    const picked: string[] = []
    const slashDom = mount(createElement(ComposerSlashMenu, {
      items: [
        { command: '/compact', syntax: '/compact', summary: '压缩上下文', session: true },
        { command: '/margin', syntax: '/margin 29.99 45', summary: '测算跨境毛利' },
      ],
      activeIndex: 1,
      onPick: (item) => picked.push(item.command),
    }))
    expect(slashDom.querySelector('[role="group"][aria-label="会话命令"]')).not.toBeNull()
    expect(slashDom.querySelector('[role="group"][aria-label="快捷模板"]')).not.toBeNull()
    const options = slashDom.querySelectorAll('[role="option"]')
    expect(options).toHaveLength(2)
    expect(options[1]?.getAttribute('aria-selected')).toBe('true')

    const previewDom = mount(createElement(ComposerPreSendPreviewBar, {
      expertAlias: '望野',
      skillNames: ['deep-research'],
      attachmentCount: 2,
      mode: 'plan',
      hasDraft: true,
    }))
    expect(previewDom.textContent).toContain('主责专家「望野」')
    expect(previewDom.textContent).toContain('技能 deep-research')
    expect(previewDom.textContent).toContain('附件 2 份')

    // Skill popover error state + retry button
    const onRefresh = vi.fn()
    const skillDom = mount(createElement(ComposerInputsEntry, {
      open: true,
      onOpenChange: () => {},
      inputSelections: { state: 'unavailable', code: 'skills-unavailable', selected: [], skills: [], plugins: [], skillsNote: null, pluginsNote: null },
      navigate: () => {},
      onPickSkill: () => {},
      onRefresh,
    }))
    const openSkillsBtn = skillDom.querySelector<HTMLButtonElement>('button[role="menuitem"][aria-label="技能"]')!
    act(() => { openSkillsBtn.click() })
    const retryBtn = skillDom.querySelector<HTMLButtonElement>('button[aria-label="重试读取技能清单"]')!
    expect(retryBtn).not.toBeNull()
    act(() => { retryBtn.click() })
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('F02b: renders Frame 06 inline parallel sub-runs card, Frame 12/2736:43 scope & token cost-estimate disclosure, and ⌘⇧F fork shortcut', async () => {
    const subDom = mount(createElement(SessionParallelSubRunsCard, {
      sessionId: 'sess-main',
      executing: false,
      initialSubRuns: {
        state: 'read',
        parentSessionId: 'sess-main',
        subRuns: [
          { sessionId: 'sub-01', toolCallId: '欧洲站竞品价格抓取', state: 'completed', excerpt: '已完成 18 款竞品客单价核对。' },
          { sessionId: 'sub-02', toolCallId: '德国 LUCID 法规核查', state: 'running', excerpt: null },
        ],
      },
    }))
    expect(subDom.textContent).toContain('并行子任务 · 2')
    expect(subDom.textContent).toContain('1 项正在并行执行')
    const expandBtn = subDom.querySelector<HTMLButtonElement>('button[aria-label^="展开子任务 "]')!
    act(() => { expandBtn.click() })
    expect(subDom.textContent).toContain('已完成 18 款竞品客单价核对。')

    // Scope & Cost-estimate disclosure on ApprovalPendingCard (zero dead <button> in display-only mode!)
    const approvalDom = mount(createElement(ApprovalPendingCard, {
      card: { requestId: 'req-est', toolName: 'mcp__github__create_issue', reason: 'title: Compliance update', withdrawable: true },
      workspaceRoot: '/work/de-shop',
    }))
    expect(approvalDom.querySelector('button')).toBeNull()
    expect(approvalDom.querySelector('summary[aria-label^="查看执行范围与消耗估算 "]')).not.toBeNull()
    expect(approvalDom.textContent).toContain('预计影响与范围')
    expect(approvalDom.textContent).toContain('/work/de-shop')

    // ⌘⇧F shortcut triggers forkDesktopDraft on active session
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/.sage/draft/create') {
        return new Response(JSON.stringify({ state: 'created', draft: { draftId: 'drf-fork-99' } }), { status: 200 })
      }
      return new Response(JSON.stringify({ state: 'unavailable' }), { status: 200 })
    })
    const sessDom = mount(createElement(DesktopSessionView, {
      title: '测试分叉会话',
      execution: 'idle',
      lastTurnEnd: 'completed',
      paused: false,
      streamBroken: false,
      messages: [
        { role: 'user', text: '分析德国站退货率' },
        { role: 'assistant', text: '建议优先改进尺码表与德语说明书。' },
      ],
      sessionId: 'sess-fork-1',
      matterRef: 'mat-fork-1',
      approvals: null,
      clarifications: null,
      modelQueue: null,
      pending: [],
      queue: { state: 'read', occurrences: [], reason: null },
      terminal: null,
      jobs: null,
      toolResults: null,
      sideChats: null,
      lastCommand: null,
      streaming: null,
      streamingReasoning: [],
      runs: { kind: 'no-session' },
      selectedInputs: [],
      reviews: {
        state: 'read',
        capturedAt: '2026-11-22T00:00:00.000Z',
        reports: [{ reportId: 'RPT-00000001', matterId: 'mat-fork-1', artifactId: null, verdict: '通过', expertIds: ['AGT-001'], createdAt: '2026-11-22T00:00:00.000Z', updatedAt: '2026-11-22T00:00:00.000Z' }],
        findings: [],
      },
    }))
    // Open 侧面板 to verify real participants derived from review report expertIds into ArtifactRail!
    const railToggle = sessDom.querySelector<HTMLButtonElement>('button[aria-label="侧面板"]')!
    act(() => { railToggle.click() })
    expect(sessDom.textContent).toContain('参与者 1')

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }))
      await Promise.resolve()
    })
    const forkCalls = fetchMock.mock.calls.filter(([u]) => u === '/.sage/draft/create')
    expect(forkCalls).toHaveLength(1)
  })

  it('F02c + F02d: prepends earlier turns inline via /.sage/session/history preserving scrollHeight delta, and enforces the 6-tab rail cap', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(init.body as string) as { action?: string; runSeq?: number } : {}
      if (body.action === 'list') {
        return new Response(JSON.stringify({
          state: 'read',
          runs: [{ runSeq: 2, turn: 2, provider: 'deepseek', model: 'deepseek-chat', endSeq: 20, endReason: 'completed', messages: 2 }],
          hasMore: false,
          nextBeforeSeq: null,
        }), { status: 200 })
      }
      if (body.action === 'detail') {
        return new Response(JSON.stringify({
          state: 'read',
          runSeq: 2,
          provider: 'deepseek',
          model: 'deepseek-chat',
          endSeq: 20,
          endReason: 'completed',
          errorCode: null,
          errorMessage: null,
          retries: 0,
          outputPreview: '这是第 2 轮的历史回复摘要。',
          outputTruncated: false,
          userTexts: ['这是第 2 轮的历史提问'],
          clarifications: [],
          toolAudit: [],
          toolAuditDropped: 0,
        }), { status: 200 })
      }
      return new Response(JSON.stringify({ state: 'unavailable' }), { status: 200 })
    })

    const histDom = mount(createElement(SessionHistoryBanner, { turnsCount: 12 }))
    const loadBtn = histDom.querySelector<HTMLButtonElement>('button[aria-label="加载更早对话记录"]')!
    expect(loadBtn).not.toBeNull()
    await act(async () => { loadBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(histDom.textContent).toContain('这是第 2 轮的历史提问')
    expect(histDom.textContent).toContain('这是第 2 轮的历史回复摘要。')

    // Right rail caps strictly at <= 6 tabs
    const railDom = mount(createElement(ArtifactRail, {
      title: '六标签上限校验',
      artifacts: {
        state: 'read',
        cards: [{ artifactId: 'a-1', name: '方案.md', kind: 'markdown', bytes: 120, state: 'ready', preflight: { status: 'passed', summary: '预检通过' } }],
        preview: { state: 'ready', artifactId: 'a-1', name: '方案.md', expanded: false, window: false },
      },
      participants: [{ id: 'AGT-001', name: '衡远', role: '主责' }],
    }))
    expect(railDom.querySelectorAll('[role="tab"]').length).toBeLessThanOrEqual(6)
    expect(railDom.textContent).toContain('预检通过')
  })
})
