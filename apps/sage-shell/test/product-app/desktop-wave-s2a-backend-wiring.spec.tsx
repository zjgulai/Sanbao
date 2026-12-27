/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ContentReviewReportDTO } from '../../src/domain/evo-contracts.js'
import { HomeContent } from '../../src/product/app/desktop/desktop-home-content.js'
import { AutomationPage } from '../../src/product/app/desktop/knowledge/observed-pages.js'
import { applyContentReviewReport } from '../../src/product/app/desktop/session/review-directory.js'
import { SessionMainColumn } from '../../src/product/app/desktop/session/session-main-column.js'
import type { DesktopReviews } from '../../src/product/app/desktop/client/client.js'
import type { ConversationNode } from '../../src/product/app/desktop/session/session-assembly.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  vi.unstubAllGlobals()
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
})

function mountElement(element: ReturnType<typeof createElement>): HTMLElement {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(element) })
  cleanups.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  descriptor?.set?.call(input, value)
  act(() => {
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function click(el: Element): Promise<void> {
  await act(async () => {
    ;(el as HTMLElement).click()
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe('Wave S2A desktop UI & wiring integration', () => {
  it('1) renders workflow_ref routing badges and 3-way routing footer in AutomationPage', async () => {
    const container = mountElement(createElement(AutomationPage, {
      onBack: () => undefined,
      automation: {
        state: 'read',
        schedulerState: 'running',
        definitions: [{
          definitionId: 'auto-wf-1',
          name: '新品情感分析定时任务',
          schedule: { kind: 'minutes', everyMinutes: 30 },
          playbookRef: null,
          contentKind: 'workflow_ref',
          workflow: { workflowSlug: 'user-sentiment-analysis', inputs: { market: 'US' } },
          enabled: true,
          nextRunAt: '2026-12-12T10:35:00.000Z',
        }],
        runs: [{
          runId: 'automation-run-1',
          definitionId: 'auto-wf-1',
          startedAt: '2026-12-12T10:05:00.000Z',
          endedAt: '2026-12-12T10:05:00.000Z',
          outcome: 'skipped',
          reason: 'workflow-executor-not-wired',
        }],
      },
    }))
    expect(container.textContent).toContain('待云端通道 · 未扣费')
    expect(container.querySelector('[data-automation-routing-note="true"]')).toBeNull()
    await click(container.querySelector<HTMLButtonElement>('.sg-info-popover-trigger')!)
    expect(document.querySelector('.sg-info-popover')?.textContent).toContain('结果三路分流')
    expect(container.textContent).toContain('新品情感分析定时任务')
  })

  it('2) transitions 03b CredentialGuideCard through saving -> verifying -> auth_failed and saving -> verifying -> verified', async () => {
    const onSave = vi.fn(async () => ({ kind: 'saved' as const }))
    let testResult = {
      kind: 'tested' as const,
      test: { state: 'failed' as 'failed' | 'ok', testedAt: '2026-12-12T10:00:00.000Z', current: true },
    }
    const onTest = vi.fn(async () => testResult)
    const onVerified = vi.fn()

    const container = mountElement(createElement(HomeContent, {
      suggest: vi.fn(),
      credentialGuide: {
        onConfigure: vi.fn(),
        onDismiss: vi.fn(),
        onSave,
        onTest,
        onVerified,
      },
    }))

    const guide = container.querySelector('[aria-label="模型密钥配置引导"]')!
    expect(guide.textContent).toContain('本机安全存储')

    const input = guide.querySelector<HTMLInputElement>('input[aria-label="模型服务密钥"]')!
    const submit = guide.querySelector<HTMLButtonElement>('button[aria-label="保存模型密钥"]')!

    setInputValue(input, 'sk-bad-key')
    await click(submit)
    expect(onSave).toHaveBeenCalledWith('sk-bad-key')
    expect(onTest).toHaveBeenCalledTimes(1)
    expect(onVerified).not.toHaveBeenCalled()
    expect(guide.querySelector('[role="alert"]')?.getAttribute('data-reason')).toBe('failed')
    expect(guide.textContent).toContain('验证失败')

    testResult = {
      kind: 'tested' as const,
      test: { state: 'ok', testedAt: '2026-12-12T10:00:05.000Z', current: true },
    }
    setInputValue(input, 'sk-good-key')
    await click(submit)
    expect(onTest).toHaveBeenCalledTimes(2)
    expect(onVerified).toHaveBeenCalledTimes(1)
    expect(guide.textContent).toContain('已验证可用')
  })

  it('3) wires applyContentReviewReport (report-create -> report-apply-all), visibleDocIds, and onOpenDocument into SessionMainColumn', async () => {
    const fetchCalls: Array<{ readonly url: string, readonly body: Record<string, unknown> }> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { readonly body?: string }) => {
      const parsed = JSON.parse(init?.body ?? '{}') as Record<string, unknown>
      fetchCalls.push({ url, body: parsed })
      if (parsed.action === 'report-create') {
        return { json: async () => ({ state: 'saved', id: 'rep-88' }) }
      }
      return { json: async () => ({ state: 'saved', id: 'pkg-rev-2' }) }
    }))

    const report: ContentReviewReportDTO = {
      baselinePackageRevisionId: 'pkg-rev-1',
      coverageState: 'complete',
      riskSummary: 'has_risk',
      operationState: 'idle',
      proposals: [{
        proposalId: 'prop-1',
        occurrenceRef: { filePath: 'listing.md', revisionId: 'rev-1', startLine: 2, endLine: 2, exactQuote: '绝对第一' },
        replacementText: '口碑优选',
        ruleCitation: '广告法禁忌词条款',
      }],
    }

    const directResult = await applyContentReviewReport('matter:1', report, 'art-1')
    expect(directResult).toMatchObject({ operationState: 'saved_pending_recheck', newPackageRevisionId: 'pkg-rev-2' })
    expect(fetchCalls.map((c) => c.body.action)).toEqual(['report-create', 'report-apply-all'])

    fetchCalls.length = 0
    const onArtifactOpen = vi.fn()
    const onReviewsChanged = vi.fn()
    const reviews: DesktopReviews = { state: 'read', reports: [], findings: [] }
    const nodes: readonly ConversationNode[] = [
      {
        kind: 'market-insights',
        key: 'mi-1',
        turn: 1,
        items: [
          {
            insightId: 'ins-1',
            evidenceLevel: 'high_confidence',
            claimText: '德语说明书缺失触发高退货',
            occurrenceRefs: [
              { docId: 'art-visible-1', docTitle: '德国站退货月报', excerpt: '退货原因 42% 为说明书缺失' },
              { docId: 'art-outside-2', docTitle: '竞品客服原声汇总', excerpt: '消费者反映缺少德语指引' },
            ],
          },
        ],
      },
      {
        kind: 'content-review',
        key: 'cr-1',
        turn: 1,
        report,
      },
    ]

    const container = mountElement(createElement(SessionMainColumn, {
      scrollerRef: createRef<HTMLDivElement>(),
      transcriptEndRef: createRef<HTMLDivElement>(),
      measureDistance: () => 0,
      onAnchoredScrollBottom: () => undefined,
      showScrollBottom: false,
      turns: [],
      nodes,
      messages: [{ role: 'user', text: '分析德国站市场并审核文案' }],
      userFlagProps: () => ({}),
      userFlagPropsForRef: () => ({}),
      flagControls: false,
      assistantTurn: null,
      assistantFlagged: false,
      onToggleAssistantFlag: () => undefined,
      execution: 'idle',
      lastTurnEnd: 'done',
      streamBroken: false,
      streaming: null,
      streamingReasoning: [],
      streamPhase: 'idle',
      approvals: null,
      clarifications: null,
      pending: [],
      queue: { state: 'read', occurrences: [], reason: null },
      matterRef: 'matter:1',
      sessionId: 'sess-1',
      reviews,
      onReviewsChanged,
      artifacts: {
        state: 'read',
        preview: { state: 'idle' },
        cards: [{
          artifactId: 'art-visible-1',
          matterRef: 'matter:1',
          name: '德国站退货月报',
          path: 'reports/de-returns.md',
          artifactType: 'markdown',
          status: 'ready',
          updatedAt: '2026-12-12T10:00:00.000Z',
        }],
      },
      onArtifactOpen,
      showCompletedReplyActions: false,
      replyMenuOpen: false,
      onReplyMenuOpenChange: () => undefined,
      replyNote: '',
      onReplyNote: () => undefined,
      feedbackRequestId: null,
      onFeedbackRequestId: () => undefined,
    }))

    expect(container.textContent).not.toContain('写入入口尚未接入')
    expect(container.textContent).toContain('查看原文档')
    const outsideOpenBtn = [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === '查看原文档 竞品客服原声汇总')
    expect(outsideOpenBtn).toBeDefined()
    await click(outsideOpenBtn!)
    expect(onArtifactOpen).toHaveBeenCalledWith('art-outside-2')

    const applyAllBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === '采用全部')!
    expect(applyAllBtn.disabled).toBe(false)
    await click(applyAllBtn)
    expect(fetchCalls.map((c) => c.body.action)).toEqual(['report-create', 'report-apply-all'])
    expect(onReviewsChanged).toHaveBeenCalledTimes(1)
  })
})
