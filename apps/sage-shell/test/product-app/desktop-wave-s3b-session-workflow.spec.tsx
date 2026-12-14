/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DesktopArtifacts, DesktopUsage } from '../../src/product/app/desktop/client/client.js'
import type { ContentReviewReportDTO } from '../../src/domain/evo-contracts.js'
import { ContentReviewCard } from '../../src/product/app/desktop/session/content-review-card.js'
import { DeliveryAcceptanceCard } from '../../src/product/app/desktop/session/delivery-acceptance-card.js'
import { SessionCompanionBrowserPanel } from '../../src/product/app/desktop/session/session-companion-browser.js'
import { SessionPlanCard } from '../../src/product/app/desktop/session/session-plan-card.js'
import { SessionQuoteCard } from '../../src/product/app/desktop/session/session-quote-card.js'
import { SessionSideChatDrawer } from '../../src/product/app/desktop/session/session-side-chat-drawer.js'
import { OrchestrationPage } from '../../src/product/app/desktop/experts/orchestration-page.js'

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

const SAMPLE_USAGE_OK: DesktopUsage = {
  state: 'read',
  period: { startedAt: '2026-12-01', endedAt: '2026-12-31' },
  plan: { total: 4200, used: 100, remaining: 4100 },
  resources: { total: 1000, used: 0, remaining: 1000 },
  byDay: [],
}

const SAMPLE_USAGE_LOW: DesktopUsage = {
  state: 'read',
  period: { startedAt: '2026-12-01', endedAt: '2026-12-31' },
  plan: { total: 1000, used: 980, remaining: 20 },
  resources: { total: 0, used: 0, remaining: 0 },
  byDay: [],
}

const SAMPLE_ARTIFACTS: DesktopArtifacts = {
  state: 'read',
  cards: [
    { artifactId: 'art-1', name: '主图-01-审核报告.md', kind: 'markdown', bytes: 800, state: 'ready' },
    { artifactId: 'art-2', name: '场景-03-审核报告.md', kind: 'markdown', bytes: 640, state: 'ready' },
  ],
  preview: { state: 'closed' },
}

describe('Wave S3B: Stitch 2.7 session workflow & inspection cards', () => {
  it('Pillar 1 (app_a05 / app_a05b): renders quote card, insufficient breakdown, honest unread balance, and integrates into draft plan', () => {
    const onAccept = vi.fn()
    const onReject = vi.fn()
    const onOpenBilling = vi.fn()

    const okDom = mount(createElement(SessionQuoteCard, {
      title: '工业级内容审核',
      deliverableSummary: '每张图一份审核报告',
      basisSummary: '内容审核规则库 v0.3',
      steps: ['解析主图文字', '逐项核查合规条款'],
      usage: SAMPLE_USAGE_OK,
      onAccept,
      onReject,
    }))
    expect(okDom.querySelector('[data-quote-state="ready"]')).not.toBeNull()
    expect(okDom.textContent).toContain('报价有效 30 分钟')
    expect(okDom.textContent).toContain('4100 / 4200')
    const detailBtn = [...okDom.querySelectorAll('button')].find((b) => b.textContent === '看详情')!
    act(() => { detailBtn.click() })
    expect(okDom.textContent).toContain('1. 解析主图文字')
    const useBtn = [...okDom.querySelectorAll('button')].find((b) => b.textContent === '使用')!
    act(() => { useBtn.click() })
    expect(onAccept).toHaveBeenCalledTimes(1)

    const lowDom = mount(createElement(SessionQuoteCard, {
      title: '工业级内容审核',
      deliverableSummary: '5 份报告',
      basisSummary: '规则库',
      usage: SAMPLE_USAGE_LOW,
      estimatedCredits: 50,
      onOpenBilling,
    }))
    expect(lowDom.querySelector('[data-quote-state="insufficient"]')).not.toBeNull()
    expect(lowDom.textContent).toContain('还差 30')
    const billingBtn = [...lowDom.querySelectorAll('button')].find((b) => b.textContent === '去用量与账单')!
    act(() => { billingBtn.click() })
    expect(onOpenBilling).toHaveBeenCalledTimes(1)

    const unreadDom = mount(createElement(SessionQuoteCard, {
      title: '试算',
      deliverableSummary: '摘要',
      basisSummary: '规则',
      usage: { state: 'unavailable' },
    }))
    expect(unreadDom.textContent).toContain('不以 0 充数')

    const planDom = mount(createElement(SessionPlanCard, {
      matterRef: 'matter:q1',
      usage: SAMPLE_USAGE_OK,
      plans: {
        state: 'read',
        plans: [{
          planId: 'plan-1',
          title: '主图审核方案',
          state: 'draft',
          steps: [{ stepNo: 1, title: '核对白底与医疗宣称', readiness: 'ready', readinessNote: '' }],
        }],
      },
    }))
    expect(planDom.querySelector('[data-quote-state="ready"]')).not.toBeNull()
  })

  it('Pillar 2 (app_23): filters proposals by category tab, renders diff rows, submits single proposal, toggles ignore & exports report', async () => {
    const reportData: ContentReviewReportDTO = {
      baselinePackageRevisionId: 'rev_882a',
      coverageState: 'partial',
      riskSummary: 'has_risk',
      operationState: 'idle',
      proposals: [
        {
          proposalId: 'p-reg',
          occurrenceRef: { filePath: 'listing.md', revisionId: 'rev_882a', startLine: 14, endLine: 14, exactQuote: 'tötet 99,9 % aller Viren' },
          replacementText: 'filtert Partikel ab 0,3 µm',
          ruleCitation: '德国 UWG §5 · 医疗宣称法规',
        },
        {
          proposalId: 'p-brand',
          occurrenceRef: { filePath: 'listing.md', revisionId: 'rev_882a', startLine: 42, endLine: 42, exactQuote: 'Du wirst es lieben' },
          replacementText: 'Sie werden es lieben',
          ruleCitation: '品牌规范：正式称谓 Sie',
        },
      ],
    }
    const onApplyAll = vi.fn(async (submitted: ContentReviewReportDTO): Promise<ContentReviewReportDTO> => ({
      ...submitted,
      operationState: 'saved_pending_recheck',
      newPackageRevisionId: 'rev_new_123',
    }))

    const dom = mount(createElement(ContentReviewCard, { report: reportData, onApplyAll }))
    expect(dom.textContent).not.toContain('审核通过')
    expect(dom.textContent).toContain('- L14 tötet 99,9 % aller Viren')
    expect(dom.textContent).toContain('+ L42 Sie werden es lieben')

    const brandTab = [...dom.querySelectorAll('[role="tab"]')].find((el) => el.textContent?.includes('品牌规范 1')) as HTMLButtonElement
    act(() => { brandTab.click() })
    expect(dom.querySelectorAll('[data-proposal-id]')).toHaveLength(1)
    expect(dom.querySelector('[data-proposal-id="p-brand"]')).not.toBeNull()

    const singleBtn = dom.querySelector<HTMLButtonElement>('button[aria-label="提交定位替换 p-brand"]')!
    await act(async () => { singleBtn.click() })
    expect(onApplyAll).toHaveBeenCalledTimes(1)
    expect(onApplyAll.mock.calls[0]![0].proposals.map((p) => p.proposalId)).toEqual(['p-brand'])
    expect(dom.querySelector('[data-review-operation]')?.getAttribute('data-review-operation')).toBe('saved_pending_recheck')
  })

  it('Pillar 3 (app_a08 / app_a09 / app_a10b): opens structured appeal modal, submits to acceptance ledger, shows pending appeal timeline & next steps', async () => {
    const fetcher = vi.fn(async () => Response.json({
      state: 'saved',
      decision: {
        decisionId: 'dec-1',
        matterRef: 'matter:a1',
        outcome: 'returned',
        reason: '【申诉】对象：场景-03-审核报告.md｜原因分类：结论判错｜补充说明：图中有婴儿床参照物',
        artifactVersion: 'art-2',
        decidedAt: '2026-12-13T10:00:00Z',
      },
      lock: null,
    }))
    vi.stubGlobal('fetch', fetcher)
    const onNextStep = vi.fn()

    const dom = mount(createElement(DeliveryAcceptanceCard, {
      artifacts: SAMPLE_ARTIFACTS,
      matterRef: 'matter:a1',
      enableAppeal: true,
      verifiedSourceCount: 2,
      onNextStep,
    }))

    expect(dom.textContent).toContain('已核验知识库来源 2 条')
    act(() => {
      dom.querySelector<HTMLButtonElement>('button[aria-label="申诉这次交付"]')!.click()
    })
    const modal = dom.querySelector('[role="dialog"][aria-label="申诉这次交付"]')!
    expect(modal).not.toBeNull()
    const otherChip = [...modal.querySelectorAll('button')].find((b) => b.textContent === '其他')!
    const submitBtn = modal.querySelector<HTMLButtonElement>('button[aria-label="提交申诉"]')!
    act(() => { otherChip.click() })
    expect(submitBtn.disabled).toBe(true)

    const textarea = modal.querySelector<HTMLTextAreaElement>('textarea[aria-label="申诉补充理由"]')!
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, '图中有婴儿床作参照物')
    act(() => { textarea.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(submitBtn.disabled).toBe(false)

    await act(async () => { submitBtn.click() })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(dom.querySelector('[data-appeal-status="pending"]')).not.toBeNull()
    expect(dom.textContent).toContain('运营受理')
    expect(dom.querySelector('button[aria-label="补充申诉材料"]')).not.toBeNull()

    const nextBtn = [...dom.querySelectorAll('[aria-label="下一轮建议动作"] button')][0] as HTMLButtonElement
    act(() => { nextBtn.click() })
    expect(onNextStep).toHaveBeenCalledTimes(1)
  })

  it('Pillar 4 (app_a10a_side_chat / app_a11): adopts side-chat reply to main session, toggles companion takeover mode & captures page snapshot', async () => {
    const adopted: string[] = []
    const clipboardMock = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText: clipboardMock } })
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/.sage/side-chats')) {
        const payload = JSON.parse(String(init?.body ?? '{}')) as { action?: string }
        if (payload.action === 'read') {
          return Response.json({
            state: 'read',
            item: { sideChatId: 'side-1', sessionId: 'sess-1', atSeq: 2, createdAt: '2026-12-13T10:00:00Z', execution: 'idle', lastTurnEnd: 'completed' },
            channel: {
              execution: 'idle',
              transcript: [
                { role: 'user', text: '德国站怎么改？' },
                { role: 'assistant', text: '建议统一改为食品接触级材质描述。' },
              ],
            },
          })
        }
        return Response.json({ state: 'accepted', mainRequestId: 'req-adopt-1' })
      }
      if (url === '/.sage/external-link') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { action?: string }
        if (body.action === 'companion-navigate') {
          return Response.json({ state: 'ready', url: 'https://www.amazon.de/dp/B09K7M2X8Q', title: 'DE Product' })
        }
        if (body.action === 'companion-capture') {
          return Response.json({
            state: 'captured',
            url: 'https://www.amazon.de/dp/B09K7M2X8Q',
            title: 'DE Product',
            width: 1280,
            height: 800,
            byteLength: 32000,
            capturedAt: '2026-12-13T10:15:00.000Z',
            excerpt: '<untrusted_reference source="companion-browser" url="https://www.amazon.de/dp/B09K7M2X8Q">\n已截取当前画面\n</untrusted_reference>',
          })
        }
      }
      return Response.json({ state: 'refused', code: 'unexpected' })
    })
    vi.stubGlobal('fetch', fetcher)

    const drawerDom = mount(createElement(SessionSideChatDrawer, {
      open: true,
      matterRef: 'matter:sc1',
      quotedExcerpt: '主图角标存在风险',
      onAdoptToMain: (text) => adopted.push(text),
      sideChats: {
        state: 'read',
        code: null,
        items: [{ sideChatId: 'side-1', sessionId: 'sess-1', atSeq: 2, createdAt: '2026-12-13T10:00:00Z', execution: 'idle', lastTurnEnd: 'completed' }],
      },
    }))
    expect(drawerDom.querySelector('[data-sidechat-quote="true"]')?.textContent).toContain('主图角标存在风险')
    await act(async () => {
      drawerDom.querySelector<HTMLButtonElement>('button[aria-label="单独回看 side-1"]')!.click()
    })
    await act(async () => {
      drawerDom.querySelector<HTMLButtonElement>('button[aria-label="采纳回复到主会话 1"]')!.click()
    })
    expect(adopted).toEqual(['建议统一改为食品接触级材质描述。'])
    act(() => {
      drawerDom.querySelector<HTMLButtonElement>('button[aria-label="复制侧聊回复 1"]')!.click()
    })
    expect(clipboardMock).toHaveBeenCalledWith('建议统一改为食品接触级材质描述。')

    const insertedExcerpts: string[] = []
    const browserDom = mount(createElement(SessionCompanionBrowserPanel, {
      onInsertExcerpt: (txt) => insertedExcerpts.push(txt),
    }))
    const panel = browserDom.querySelector('[data-companion-mode]')!
    expect(panel.getAttribute('data-companion-mode')).toBe('observe')
    const takeoverBtn = [...browserDom.querySelectorAll('button')].find((b) => b.textContent === '人工接管')!
    act(() => { takeoverBtn.click() })
    expect(panel.getAttribute('data-companion-mode')).toBe('takeover')

    await act(async () => {
      browserDom.querySelector<HTMLButtonElement>('button[aria-label="在伴随浏览器打开"]')!.click()
    })
    await act(async () => {
      browserDom.querySelector<HTMLButtonElement>('button[aria-label="截取当前画面"]')!.click()
    })
    expect(browserDom.querySelector('[data-companion-capture="ready"]')?.textContent).toContain('1280×800')
    expect(browserDom.querySelector('img[src^="data:"]')).toBeNull()
    act(() => {
      browserDom.querySelector<HTMLButtonElement>('button[aria-label="插入截图引用"]')!.click()
    })
    expect(insertedExcerpts[0]).toContain('<untrusted_reference source="companion-browser"')
  })

  it('Pillar 5 (app_21): renders 5-phase orchestration strip, interactive step inspector, dependency jumps & ADR-0493 D12 honesty', async () => {
    const runRefs: string[] = []
    const dom = mount(createElement(OrchestrationPage, {
      playbooks: [{
        playbookRef: 'pb-de',
        name: '德国站竞品调研',
        steps: [
          { ordinal: 1, instruction: '建立任务账本与研究目标', expertRef: 'AGT-001' },
          { ordinal: 2, instruction: '估算竞品月销量与定价策略', expertRef: 'AGT-002', dependsOn: [1] },
          { ordinal: 3, instruction: '汇总交付最终建议报告', expertRef: 'AGT-001', dependsOn: [2] },
        ],
        savedAt: '2026-12-13T09:00:00Z',
        savedFrom: 'orchestration',
      }],
      playbookRuns: [{
        runRef: 'run-de-1',
        playbookRef: 'pb-de',
        playbookName: '德国站竞品调研',
        stepCount: 3,
        startedAt: '2026-12-13T10:00:00Z',
        steps: [
          { ordinal: 1, instruction: '建立任务账本与研究目标', expertRef: 'AGT-001', status: 'succeeded', outputRef: 'out-1', reason: null, startedAt: '2026-12-13T10:00:00Z', endedAt: '2026-12-13T10:01:00Z' },
          { ordinal: 2, instruction: '估算竞品月销量与定价策略', expertRef: 'AGT-002', status: 'failed', outputRef: null, ackRef: 'ack-2', reason: 'timeout', dependsOn: [1], startedAt: '2026-12-13T10:01:00Z', endedAt: '2026-12-13T10:02:00Z' },
          { ordinal: 3, instruction: '汇总交付最终建议报告', expertRef: 'AGT-001', status: 'unrun', outputRef: null, reason: null, dependsOn: [2], startedAt: null, endedAt: null },
        ],
      }],
      onRunPlaybook: async (ref) => { runRefs.push(ref); return null },
    }))

    expect(dom.querySelector('[aria-label="五阶段编排概览"]')?.textContent).toContain('1 · 理解')
    const inspector = dom.querySelector('[aria-label="步骤详情检查器"]')!
    expect(inspector.getAttribute('data-focused-step')).toBe('2')
    expect(inspector.textContent).toContain('已投递 ack-2（投递回执不代表已完成）')

    const nextJump = inspector.querySelector<HTMLButtonElement>('button[aria-label="定位后续步骤 #3"]')!
    act(() => { nextJump.click() })
    expect(dom.querySelector('[aria-label="步骤详情检查器"]')?.getAttribute('data-focused-step')).toBe('3')

    const step1Node = dom.querySelector<SVGGElement>('[data-step-ordinal="1"]')!
    act(() => { step1Node.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(dom.querySelector('[aria-label="步骤详情检查器"]')?.getAttribute('data-focused-step')).toBe('1')

    const runInInspector = dom.querySelector<HTMLButtonElement>('button[aria-label="在检查器运行当前流程"]')!
    await act(async () => { runInInspector.click() })
    expect(runRefs).toEqual(['pb-de'])
  })
})
