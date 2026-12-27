/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import { KnowledgeCoverageSection } from '../../src/product/app/desktop/session/KnowledgeCoverageSection.js'
import { SessionComposerSlot } from '../../src/product/app/desktop/session/session-composer-slot.js'
import { SessionParallelSubRunsCard } from '../../src/product/app/desktop/session/session-parallel-subruns.js'
import { SessionPlanCard } from '../../src/product/app/desktop/session/session-plan-card.js'
import type { DesktopApprovals, DesktopPlans } from '../../src/product/app/desktop/session/session.js'

const mounted: Array<() => void> = []
afterEach(() => {
  while (mounted.length > 0) mounted.pop()!()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mount(element: ReturnType<typeof createElement>): HTMLElement {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(element)
  })
  mounted.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return container
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('Wave S2B Desktop UI wiring', () => {
  it('Pillar 1: SessionPlanCard updates revised plan in place and saves reusable workflow template', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/.sage/plans') {
        return Response.json({ state: 'ok', planId: 'plan-1', plans: { state: 'read', plans: [], lastStepRun: null } })
      }
      if (url === '/.sage/playbook') {
        return Response.json({ state: 'saved', playbookRef: 'pb-1' })
      }
      return Response.json({ state: 'refused', code: 'unexpected-route' }, { status: 400 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const onPlansChanged = vi.fn()
    const plans: DesktopPlans = {
      state: 'read',
      lastStepRun: null,
      plans: [{
        planId: 'plan-1',
        title: '德国站新品核查方案',
        state: 'accepted',
        steps: [
          { stepNo: 1, title: '核对成本与头程', readiness: 'ready', readinessNote: '' },
          { stepNo: 2, title: '合规扫描上架文案', readiness: 'ready', readinessNote: '' },
        ],
      }],
    }
    const dom = mount(createElement(SessionPlanCard, { plans, matterRef: 'matter:ui-1', onPlansChanged }))

    // Add a step to enable Save Revised Plan in place
    await act(async () => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="添加步骤 德国站新品核查方案"]')!.click()
    })
    const input = dom.querySelector<HTMLInputElement>('input[aria-label="新增步骤输入 德国站新品核查方案"]')!
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(input, '生成投放预算表')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const addBtn = [...dom.querySelectorAll('.sage-plan-add-row button')].find((b) => b.textContent === '添加') as HTMLButtonElement
    await act(async () => { addBtn.click() })

    await act(async () => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="保存修订方案 德国站新品核查方案"]')!.click()
    })
    await flush()
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/.sage/plans', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        action: 'update',
        planId: 'plan-1',
        title: '德国站新品核查方案',
        steps: ['核对成本与头程', '合规扫描上架文案', '生成投放预算表'],
      }),
    }))
    expect(onPlansChanged).toHaveBeenCalledTimes(1)

    await act(async () => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="存为流程模板 德国站新品核查方案"]')!.click()
    })
    await flush()
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/.sage/playbook', expect.objectContaining({ method: 'POST' }))
    expect(dom.textContent).toContain('已保存为可复用流程模板。')
  })

  it('Pillar 2: SessionParallelSubRunsCard shows convergence summary and stops a running branch via /.sage/session/stop', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/.sage/session/stop') {
        return Response.json({ state: 'stopped', code: null, paused: false, drained: [], consumed: [], dispatched: [] })
      }
      if (url === '/.sage/session/history') {
        return Response.json({
          state: 'read',
          parentSessionId: 'sess-main',
          subRuns: [
            { sessionId: 'sub-1', toolCallId: '竞品比价', state: 'completed', excerpt: '已完成' },
            { sessionId: 'sub-2', toolCallId: '合规核查', state: 'failed', excerpt: '已中止' },
          ],
        })
      }
      return Response.json({}, { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const dom = mount(createElement(SessionParallelSubRunsCard, {
      sessionId: 'sess-main',
      matterRef: 'matter:sub-ui',
      executing: false,
      initialSubRuns: {
        state: 'read',
        parentSessionId: 'sess-main',
        subRuns: [
          { sessionId: 'sub-1', toolCallId: '竞品比价', state: 'completed', excerpt: '已完成' },
          { sessionId: 'sub-2', toolCallId: '合规核查', state: 'running', excerpt: null },
        ],
      },
    }))

    expect(dom.querySelector('[data-subruns-convergence="true"]')?.textContent).toContain('1 项正在并行执行 · 已完成 1 / 2')
    const stopBtn = dom.querySelector<HTMLButtonElement>('button[aria-label^="停止子分支 "]')!
    expect(stopBtn).not.toBeNull()
    await act(async () => { stopBtn.click() })
    await flush()

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/.sage/session/stop', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ matterRef: 'matter:sub-ui', subSessionId: 'sub-2' }),
    }))
    expect(dom.querySelector('[data-subruns-convergence="true"]')?.textContent).toContain('全部子任务已收敛完成')
  })

  it('Pillar 4: KnowledgeCoverageSection renders [data-redacted-count] badge when secrets were redacted', () => {
    const dom = mount(createElement(KnowledgeCoverageSection, {
      coverage: {
        queries: [{ queryId: 'q1', libraryLabel: '合规规则库', state: 'hit', hitCount: 2 }],
        sources: [{ refId: 's1', label: '规则文档', kind: 'verified_local' }],
        skills: [],
        redactedCount: 3,
      },
    }))
    const badge = dom.querySelector('[data-redacted-count]')
    expect(badge?.getAttribute('data-redacted-count')).toBe('3')
    expect(badge?.textContent).toContain('已自动脱敏 3 处敏感信息')
  })

  it('Pillar 5: SessionComposerSlot renders EstimatePanel without fabricating 0 and invokes onExpandKnowledgeScope only when checked + allowed without mutating grantScopes', async () => {
    const modelRoutesController = createModelRoutesController({ refresh: () => {}, navigateToSettings: () => {} })
    const onAnswerApproval = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' }))
    const onExpandKnowledgeScope = vi.fn(async () => ({ ok: true, code: null, receiptState: null }))
    const approvals: DesktopApprovals = {
      state: 'read',
      pending: [{
        requestId: 'req-write-s2b',
        toolName: 'mcp__amazon-seller__update_listing',
        callId: 'call-1',
        reason: '更新Listing标题',
        withdrawable: false,
      }],
      lapsed: [],
      receipts: [],
      code: null,
    }

    const dom = mount(createElement(SessionComposerSlot, {
      draft: '保留草稿',
      changeDraft: () => {},
      notice: null,
      setNotice: () => {},
      navigate: () => {},
      busy: false,
      uncertain: false,
      hasSession: true,
      canSubmit: true,
      executing: false,
      paused: false,
      contextUsage: null,
      usage: { state: 'read', plan: { remaining: 0, total: 0 }, resources: { remaining: 0, total: 0 }, readAt: '2026-12-13T00:00:00Z' },
      approvals,
      matterRef: 'matter:dock-s2b',
      onAction: () => {},
      onAnswerApproval,
      onExpandKnowledgeScope,
      modelRoutesController,
      onConfigureModels: () => {},
    }))

    // EstimatePanel inside disclosure reflects pending-estimate rather than fabricating 0
    const disclosure = dom.querySelector('[data-scope-disclosure="true"]')
    expect(disclosure).not.toBeNull()
    expect(disclosure?.textContent).toContain('待估算')
    expect(disclosure?.querySelector('input[type="checkbox"]')).toBeNull()

    // Unchecked by default
    const expandBox = dom.querySelector<HTMLInputElement>('[data-knowledge-scope-expanded] input[type="checkbox"]')!
    expect(expandBox.checked).toBe(false)
    act(() => { expandBox.click() })
    expect(expandBox.checked).toBe(true)

    // ADR-0723: high-risk tool requires checkbox confirmation to unlock 批准并执行 without dropping expandBox
    const approveBtn = [...dom.querySelectorAll<HTMLButtonElement>('button.primary-button')].find((b) => b.textContent === '批准并执行')!
    expect(approveBtn).toBeDefined()
    expect(approveBtn.disabled).toBe(true)
    const riskCheck = dom.querySelector<HTMLInputElement>('.action-dock-risk-confirm input[type="checkbox"]')!
    expect(riskCheck).not.toBeNull()
    act(() => { riskCheck.click() })
    expect(expandBox.checked).toBe(true)
    expect(approveBtn.disabled).toBe(false)
    await act(async () => { approveBtn.click() })
    await flush()

    expect(onAnswerApproval).toHaveBeenCalledWith('req-write-s2b', 'allowed-once', undefined)
    expect(onExpandKnowledgeScope).toHaveBeenCalledWith('amazon-seller')
    expect(expandBox.checked).toBe(false)
    expect(dom.textContent).toContain('已单次放行，并扩展本轮关联知识库查询范围。')

    // Standalone EstimatePanel when provided explicitly
    const standalone = mount(createElement(SessionComposerSlot, {
      draft: '',
      changeDraft: () => {},
      notice: null,
      setNotice: () => {},
      navigate: () => {},
      busy: false,
      uncertain: false,
      hasSession: true,
      canSubmit: true,
      executing: false,
      paused: false,
      contextUsage: null,
      estimate: { state: 'estimated', scopeSummary: '工作区只读扫描', estimatedUsageLabel: '约 2 轮额度' },
      matterRef: 'matter:est-only',
      onAction: () => {},
      modelRoutesController,
      onConfigureModels: () => {},
    }))
    expect(standalone.querySelector('[data-dock-kind="estimate"]')?.textContent).toContain('约 2 轮额度')
  })
})
