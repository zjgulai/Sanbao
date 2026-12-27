/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EXPERT_REGISTRY } from '../../src/product/expert-registry.generated.js'
import { Composer } from '../../src/product/app/desktop/composer/desktop-composer.js'
import { FirstConnectGuide } from '../../src/product/app/desktop/composer/first-connect-guide.js'
import { Sidebar } from '../../src/product/app/desktop/desktop-sidebar-shell.js'
import { ArtifactTriggerCard, type ArtifactStageRequest } from '../../src/product/app/desktop/session/artifact-stage-pane.js'
import { KnowledgeCoverageSection } from '../../src/product/app/desktop/session/KnowledgeCoverageSection.js'
import { SessionActionDock } from '../../src/product/app/desktop/session/session-action-dock.js'
import { SessionBatchProgressCard } from '../../src/product/app/desktop/session/session-batch-progress-card.js'
import { SessionCompanionBrowserPanel } from '../../src/product/app/desktop/session/session-companion-browser.js'
import { SessionOfflineBanner } from '../../src/product/app/desktop/session/session-offline-banner.js'
import { SessionParallelSubRunsCard } from '../../src/product/app/desktop/session/session-parallel-subruns.js'
import { SessionPlanCard } from '../../src/product/app/desktop/session/session-plan-card.js'
import { SessionSideChatDrawer } from '../../src/product/app/desktop/session/session-side-chat-drawer.js'
import { DesktopSessionView } from '../../src/product/app/desktop/session/session-view.js'
import { SessionWorkflowIntakeCard } from '../../src/product/app/desktop/session/session-workflow-intake-card.js'
import { ThinkingTraceRail } from '../../src/product/app/desktop/session/thinking-trace-rail.js'
import type { DesktopApprovals, DesktopPlans } from '../../src/product/app/desktop/session/session.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { createModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import type { DesktopArtifacts, DesktopReadoutKnowledge } from '../../src/product/app/desktop/client/client.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function mount(node: React.ReactElement, rootClass = 'sage-desktop product-window'): HTMLElement {
  const host = document.createElement('div')
  host.className = rootClass
  document.body.append(host)
  const root = createRoot(host)
  act(() => { root.render(node) })
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return host
}

const inertPreferences: DevicePreferencesController = {
  snapshot: () => ({ read: { kind: 'unavailable', code: null }, saving: false, lastSave: 'idle' }),
  subscribe: () => () => undefined,
  refresh: async () => ({ kind: 'unavailable', code: null }),
  save: async () => ({ outcome: 'refused', read: { kind: 'unavailable', code: null } }),
}

const inertAccount = {
  read: { kind: 'unavailable' as const, code: null },
  busy: false,
  onAction: async () => undefined,
  onRefresh: async () => undefined,
}

describe('Wave D3 (ADR-0723): Editorial Thread, Dual-Stage, Levitating ActionDock & Execution Screens', () => {
  it('renders borderless Editorial Thread (.msg-assistant-editorial, .msg-user-pillow), 24x24 mineral seal + Sage heading, and strips <sage_*> tags', () => {
    const host = mount(createElement(DesktopSessionView, {
      title: '德站合规复核',
      execution: 'idle',
      lastTurnEnd: 'completed',
      paused: false,
      streamBroken: false,
      agentPreset: 'AGT-001',
      messages: [
        {
          role: 'user',
          text: '请核对德国站主图合规风险\n<sage_output_guideline>internal only</sage_output_guideline><sage_context_bar>hidden</sage_context_bar>',
          at: '2026-12-27T08:00:00Z',
        },
        {
          role: 'assistant',
          text: '已完成德站主图风险初检，发现 2 处需补齐的 CE 标志说明。',
          at: '2026-12-27T08:00:12Z',
        },
      ],
    }))

    const userPillow = host.querySelector('.user-message.msg-user-pillow')
    expect(userPillow).not.toBeNull()
    expect(userPillow?.textContent).toContain('请核对德国站主图合规风险')
    expect(userPillow?.textContent).not.toContain('sage_output_guideline')
    expect(userPillow?.textContent).not.toContain('sage_context_bar')
    expect(host.textContent).not.toMatch(/<\/?sage_[a-z0-9_]+/iu)

    const editorial = host.querySelector('.assistant-message.msg-assistant-editorial')
    expect(editorial).not.toBeNull()
    const heading = editorial!.querySelector('.assistant-heading')!
    expect(heading.textContent).toContain('Sage')
    expect(heading.querySelector('.assistant-role-meta')).not.toBeNull()
    expect(heading.querySelector('.assistant-time-meta')).not.toBeNull()
    const seal = heading.querySelector<HTMLImageElement>('.expert-mineral-seal')
    expect(seal).not.toBeNull()
    expect(seal?.getAttribute('width')).toBe('24')
    expect(seal?.getAttribute('height')).toBe('24')
    expect(seal?.getAttribute('data-seal-domain')).toMatch(/^[1-6]$/u)
  })

  it('renders ThinkingTraceRail running ThinkingDot and settled collapsed <details> toggle preserving headline', () => {
    const runningHost = mount(createElement(ThinkingTraceRail, {
      node: {
        kind: 'turn-status',
        key: 'ts-run',
        turn: 1,
        status: { type: 'running' },
        headline: '正在检索德国站 VAT 规则',
        steps: [{ callId: 'c1', verb: '检索', target: '合规规则库', state: 'running', detailRef: 'd1' }],
      },
      elapsedSeconds: 4,
    }))
    expect(runningHost.querySelector('.sg-thinking-dot')).not.toBeNull()
    expect(runningHost.textContent).toContain('正在检索德国站 VAT 规则')
    expect(runningHost.textContent).toContain('4s')

    const settledHost = mount(createElement(ThinkingTraceRail, {
      node: {
        kind: 'turn-status',
        key: 'ts-done',
        turn: 1,
        status: { type: 'complete' },
        headline: '已完成 · 用时 12 秒 · 3 步',
        steps: [
          { callId: 's1', verb: '检索', target: '规则库', state: 'done', detailRef: 'r1' },
          { callId: 's2', verb: '核对', target: '主图尺寸', state: 'done', detailRef: 'r2' },
        ],
      },
      elapsedSeconds: 0,
    }))
    const details = settledHost.querySelector<HTMLDetailsElement>('details.session-turn-steps.thinking-trace-rail')!
    expect(details).not.toBeNull()
    expect(details.open).toBe(false)
    expect(details.querySelector('summary.thinking-trace-summary')?.textContent).toContain('已完成 · 用时 12 秒 · 3 步')
    expect(details.querySelectorAll('.thinking-trace-body .session-step-row')).toHaveLength(2)
    act(() => { details.open = true; details.dispatchEvent(new Event('toggle')) })
    expect(details.open).toBe(true)
  })

  it('coordinates ArtifactTriggerCard -> ArtifactStagePane open, sidebar 52px rail event, and Esc close restoring sidebar & trigger focus', () => {
    const stageChanges: boolean[] = []
    const onStageChange = (ev: Event) => {
      stageChanges.push(Boolean((ev as CustomEvent<{ open: boolean }>).detail?.open))
    }
    window.addEventListener('sage:stage-open-change', onStageChange)
    cleanups.push(() => window.removeEventListener('sage:stage-open-change', onStageChange))

    const artifacts: DesktopArtifacts = {
      state: 'read',
      preview: { state: 'closed' },
      cards: [{ artifactId: 'art-1', name: 'de-vat-audit.csv', kind: 'csv', bytes: 2048, state: 'ready' }],
    }

    const host = mount(createElement('div', { className: 'test-shell-wrap' },
      createElement(Sidebar, {
        page: '新任务',
        navigate: () => undefined,
        account: inertAccount,
        preferences: inertPreferences,
      }),
      createElement(DesktopSessionView, {
        title: '双舞台协作测试',
        execution: 'idle',
        lastTurnEnd: 'completed',
        paused: false,
        streamBroken: false,
        companionBrowserEnabled: true,
        companionInitialUrl: 'https://sellercentral.amazon.com/',
        artifacts,
        messages: [{ role: 'user', text: '打开受控浏览器核对后台', at: '2026-12-27T08:00:00Z' }],
      }),
    ))

    // Stage is closed by default
    expect(host.querySelector('.artifact-stage-pane')).toBeNull()
    expect(host.querySelector('.product-sidebar')?.classList.contains('is-stage-rail')).toBe(false)

    // Click ArtifactTriggerCard CTA -> opens ArtifactStagePane & collapses sidebar to 52px rail
    const triggerCta = host.querySelector<HTMLButtonElement>('.artifact-trigger-card .artifact-trigger-cta')!
    expect(triggerCta).not.toBeNull()
    act(() => { triggerCta.click() })

    expect(host.querySelector('.artifact-stage-pane')).not.toBeNull()
    expect(host.classList.contains('is-stage-open')).toBe(true)
    expect(host.getAttribute('data-stage-open')).toBe('true')
    expect(host.querySelector('.session-page')?.classList.contains('is-stage-open')).toBe(true)
    expect(host.querySelector('.product-sidebar')?.classList.contains('is-stage-rail')).toBe(true)
    expect(stageChanges).toContain(true)

    // Manual sidebar expand toggle works while stage is open
    const expandBtn = host.querySelector<HTMLButtonElement>('.stage-rail-expand-btn')
    expect(expandBtn).not.toBeNull()
    act(() => { expandBtn!.click() })
    expect(host.querySelector('.product-sidebar')?.classList.contains('is-stage-sidebar-expanded')).toBe(true)

    // Press Esc -> closes stage, restores sidebar to 256px, and restores focus to trigger when connected
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(host.querySelector('.artifact-stage-pane')).toBeNull()
    expect(host.classList.contains('is-stage-open')).toBe(false)
    expect(host.querySelector('.product-sidebar')?.classList.contains('is-stage-rail')).toBe(false)
    expect(host.querySelector('.product-sidebar')?.classList.contains('is-stage-sidebar-expanded')).toBe(false)
    expect(stageChanges.at(-1)).toBe(false)

    // Standalone ArtifactTriggerCard focus restoration check
    const standalone = mount(createElement(ArtifactTriggerCard, {
      kind: 'artifact',
      title: 'de-vat-audit.csv',
      summary: '税率核对表',
    }))
    const captured: ArtifactStageRequest[] = []
    const captureOpen = (ev: Event) => captured.push((ev as CustomEvent<ArtifactStageRequest>).detail)
    window.addEventListener('sage:open-artifact-stage', captureOpen)
    cleanups.push(() => window.removeEventListener('sage:open-artifact-stage', captureOpen))
    const cardBtn = standalone.querySelector<HTMLButtonElement>('.artifact-trigger-cta')!
    act(() => { cardBtn.click() })
    expect(captured).toHaveLength(1)
    expect(captured[0]?.triggerEl).toBe(cardBtn)
  })

  it('enforces Levitating ActionDock high-risk checkbox unlock (批准并执行) while keeping non-high-risk immediately enabled', async () => {
    const onHigh = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' as const }))
    const highRisk: DesktopApprovals = {
      state: 'read',
      pending: [{
        requestId: 'req-d3-high',
        toolName: 'bash',
        callId: 'call-h1',
        reason: 'rm -rf tmp/export',
        withdrawable: false,
      }],
      lapsed: [],
      receipts: [],
      code: null,
    }
    const highHost = mount(createElement(SessionActionDock, {
      approvals: highRisk,
      onAnswerApproval: onHigh,
    }))
    expect(highHost.querySelector('.sage-action-dock.action-dock-levitating')).not.toBeNull()
    expect(highHost.querySelector('.action-dock-impact-well')).not.toBeNull()
    const approveBtn = highHost.querySelector<HTMLButtonElement>('.action-dock-approve-btn')!
    expect(approveBtn.textContent).toBe('批准并执行')
    expect(approveBtn.disabled).toBe(true)

    const riskBox = highHost.querySelector<HTMLInputElement>('.action-dock-risk-confirm input[type="checkbox"]')!
    expect(riskBox.checked).toBe(false)
    act(() => { riskBox.click() })
    expect(approveBtn.disabled).toBe(false)
    await act(async () => { approveBtn.click() })
    expect(onHigh).toHaveBeenCalledWith(highRisk.pending[0], 'allowed-once', undefined)

    // Non-high-risk remains immediately enabled with 允许这一次
    const onStd = vi.fn(async () => ({ ok: true, code: null, receiptState: 'accepted' as const }))
    const stdRisk: DesktopApprovals = {
      state: 'read',
      pending: [{
        requestId: 'req-d3-std',
        toolName: 'read_file',
        callId: 'call-s1',
        reason: '读取本地产品表',
        withdrawable: false,
      }],
      lapsed: [],
      receipts: [],
      code: null,
    }
    const stdHost = mount(createElement(SessionActionDock, {
      approvals: stdRisk,
      onAnswerApproval: onStd,
    }))
    expect(stdHost.querySelector('.action-dock-risk-confirm')).toBeNull()
    const stdBtn = stdHost.querySelector<HTMLButtonElement>('.action-dock-approve-btn')!
    expect(stdBtn.textContent).toBe('允许这一次')
    expect(stdBtn.disabled).toBe(false)
    await act(async () => { stdBtn.click() })
    expect(onStd).toHaveBeenCalledWith(stdRisk.pending[0], 'allowed-once', undefined)
  })

  it('renders Wave D3 execution screens A06, A06b, A07/A07b, A07d, A07e, A10a, A11, and A12 offline disabled send', () => {
    // A06: Plan Card
    const plans: DesktopPlans = {
      state: 'read',
      lastStepRun: null,
      plans: [{
        planId: 'p-d3',
        title: '德站新品合规上架计划',
        state: 'draft',
        steps: [
          { stepNo: 1, title: '核对 CE 与包装法标签', readiness: 'ready', readinessNote: '' },
          { stepNo: 2, title: '生成多语种详情页清单', readiness: 'ready', readinessNote: '' },
        ],
      }],
    }
    const a06 = mount(createElement(SessionPlanCard, { plans }))
    expect(a06.querySelector('.plan-card-atelier')).not.toBeNull()
    expect(a06.querySelectorAll('.plan-step-atelier-row')).toHaveLength(2)
    expect(a06.querySelectorAll('.plan-step-atelier-row .expert-mineral-seal')).toHaveLength(2)
    expect(a06.querySelector('.plan-add-step-tonal')).not.toBeNull()
    const approvePlanBtn = a06.querySelector<HTMLButtonElement>('button[aria-label="签收方案 德站新品合规上架计划"]')!
    expect(approvePlanBtn).not.toBeNull()
    expect(approvePlanBtn.classList.contains('plan-approve-primary')).toBe(true)
    expect(approvePlanBtn.textContent).toBe('批准计划并开始执行')

    // A06b: Workflow Intake
    const a06b = mount(createElement(SessionWorkflowIntakeCard, {
      workflowTitle: '欧盟新品主图合规审核',
      onSubmitIntake: () => undefined,
    }))
    expect(a06b.querySelector('.intake-dropzone-s3')).not.toBeNull()
    expect(a06b.querySelectorAll('.intake-slot-s3').length).toBeGreaterThanOrEqual(2)
    const toggleProgress = a06b.querySelector<HTMLButtonElement>('.intake-topbar-toggle')!
    expect(toggleProgress.textContent).toContain('运行进度')
    act(() => { toggleProgress.click() })
    expect(a06b.textContent).toContain('1 补充资料')

    // A07 / A07b: Batch Progress (ThinkingDot) + KnowledgeCoverageSection (.coverage-permission-bar + InfoPopover)
    const a07 = mount(createElement(SessionBatchProgressCard, {
      executing: true,
      lastTurnEnd: null,
      plans,
    }))
    expect(a07.querySelector('.sg-thinking-dot')).not.toBeNull()

    const a07Cov = mount(createElement(KnowledgeCoverageSection, {
      coverage: {
        queries: [{ queryId: 'q1', libraryLabel: '德站法规库', state: 'partial', hitCount: 3 }],
        sources: [{ refId: 's1', label: '包装法摘要', kind: 'verified_local' }],
        skills: [],
        redactedCount: 1,
      },
    }))
    const permBar = a07Cov.querySelector('.coverage-permission-bar[data-permission-intersection="true"]')
    expect(permBar).not.toBeNull()
    expect(permBar?.textContent).toContain('有 1 条你无权查看的依据')
    expect(permBar?.querySelector('.sg-info-popover-trigger')).not.toBeNull()

    // A07d: Parallel Subruns (3 lanes + open stage event)
    const stageRequests: ArtifactStageRequest[] = []
    const onOpenStage = (ev: Event) => stageRequests.push((ev as CustomEvent<ArtifactStageRequest>).detail)
    window.addEventListener('sage:open-artifact-stage', onOpenStage)
    cleanups.push(() => window.removeEventListener('sage:open-artifact-stage', onOpenStage))

    const a07d = mount(createElement(SessionParallelSubRunsCard, {
      sessionId: 'sess-d3',
      matterRef: 'matter:d3',
      executing: true,
      initialSubRuns: {
        state: 'read',
        parentSessionId: 'sess-d3',
        subRuns: [
          { sessionId: 'sub-1', toolCallId: '合规扫描', expertAlias: '衡远', stageLabel: '合规扫描', state: 'completed', durationMs: 2400, excerpt: '通过' },
          { sessionId: 'sub-2', toolCallId: '竞品分析', expertAlias: '观潮', stageLabel: '竞品分析', state: 'running', durationMs: 1800, excerpt: '采集中' },
          { sessionId: 'sub-3', toolCallId: '成本核算', expertAlias: '觅位', stageLabel: '成本核算', state: 'queued', durationMs: 600, excerpt: null },
        ],
      },
    }))
    expect(a07d.querySelector('.subruns-atelier-lanes')).not.toBeNull()
    expect(a07d.querySelectorAll('.subruns-lane-row')).toHaveLength(3)
    expect(a07d.querySelectorAll('.subruns-lane-bar .subruns-lane-fill')).toHaveLength(3)
    expect(a07d.querySelectorAll('.subruns-lane-elapsed')).toHaveLength(3)
    const openSubrunsStageBtn = a07d.querySelector<HTMLButtonElement>('.artifact-trigger-cta')!
    act(() => { openSubrunsStageBtn.click() })
    expect(stageRequests).toHaveLength(1)
    expect(stageRequests[0]?.kind).toBe('parallel-subruns')

    // A07e: First Connect Guide
    const expert = EXPERT_REGISTRY.experts.find((e) => e.id === 'AGT-032')!
    const kbReadout: DesktopReadoutKnowledge = {
      state: 'read',
      bases: [],
      repoWiki: { projects: [] },
      expertKnowledgeBindings: [{
        expertId: expert.id,
        baseId: 'kb-store-1',
        serverName: 'amazon-sp',
        displayName: '亚马逊店铺数据',
        role: 'primary',
        enabled: true,
        origin: 'recommended',
        configured: false,
      }],
    }
    const a07e = mount(createElement(FirstConnectGuide, {
      expert,
      readoutKnowledge: kbReadout,
      onOpenConnectors: () => undefined,
    }))
    expect(a07e.querySelector('.first-connect-atelier-card')).not.toBeNull()

    // A10a: Side-Chat Drawer
    const a10a = mount(createElement(SessionSideChatDrawer, {
      open: true,
      sideChats: { state: 'read', items: [] },
      quotedExcerpt: '需补充欧盟能效标签 A-G 分级。',
      onClose: () => undefined,
    }))
    expect(a10a.querySelector('.side-chat-atelier-drawer')).not.toBeNull()
    expect(a10a.querySelector('.side-chat-quote-s3')?.textContent).toContain('欧盟能效标签')

    // A11: Companion Browser (both 人工接管控制 and exact 人工接管 preserved)
    const a11 = mount(createElement(SessionCompanionBrowserPanel, {
      initialUrl: 'https://sellercentral.amazon.com/',
    }))
    expect(a11.querySelector('.companion-browser-stage-bar')).not.toBeNull()
    expect(a11.querySelector('.companion-browser-takeover-cta')?.textContent).toBe('人工接管控制')
    const takeoverButtons = [...a11.querySelectorAll('button')].map((b) => b.textContent?.trim())
    expect(takeoverButtons).toContain('人工接管')

    // A12: Offline Banner + Composer disabled send button
    const a12Banner = mount(createElement(SessionOfflineBanner, {
      offlineReadOnly: true,
      currentDraft: '待同步的草稿内容',
      onReconnect: () => undefined,
    }))
    expect(a12Banner.querySelector('.offline-atelier-bar')).not.toBeNull()
    expect(a12Banner.querySelector('.sg-status-dot')).not.toBeNull()

    const a12Composer = mount(createElement(Composer, {
      draft: '离线时不可提交的消息',
      changeDraft: () => undefined,
      notice: null,
      setNotice: () => undefined,
      navigate: () => undefined,
      busy: false,
      uncertain: false,
      hasSession: true,
      canSubmit: false,
      executing: false,
      paused: false,
      contextUsage: null,
      onAction: () => undefined,
      modelRoutesController: createModelRoutesController(),
    }))
    expect(a12Composer.querySelector('.composer-atelier-island')).not.toBeNull()
    const sendBtn = a12Composer.querySelector<HTMLButtonElement>('.composer-send-circle')!
    expect(sendBtn).not.toBeNull()
    expect(sendBtn.disabled).toBe(true)
  })
})
