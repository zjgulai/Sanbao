/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  parseContentReviewReport,
  parseDeterministicCalculatorCard,
  parseStoreSentimentSessionCard,
  type CommerceDiagnosticsDTO,
  type MarketInsightItemDTO,
} from '../../src/domain/evo-contracts.js'
import { Composer } from '../../src/product/app/desktop/composer/desktop-composer.js'
import { isTextOnlyModel } from '../../src/product/app/desktop/composer/composer-runtime-bar.js'
import { StoreAppealVerdictDualCard } from '../../src/product/app/desktop/extensions/store-run-closure-cards.js'
import { AppealSupplementModal } from '../../src/product/app/desktop/session/appeal-supplement-modal.js'
import { CommerceDiagnosticsCard } from '../../src/product/app/desktop/session/CommerceDiagnosticsCard.js'
import { ContentReviewCard } from '../../src/product/app/desktop/session/content-review-card.js'
import { DeterministicCalculatorCard } from '../../src/product/app/desktop/session/DeterministicCalculatorCard.js'
import { MarketInsightsCard } from '../../src/product/app/desktop/session/MarketInsightsCard.js'
import {
  DeliverableFileCapsule,
  EditableDeliverableDraftCard,
  ExpertRelayHairline,
  InlineCitationFootnote,
  MultimodalChartCard,
  MultimodalCodeBlock,
  MultimodalDataTable,
  ProactiveClarificationCard,
  ToolCallPill,
  VisualAnnotationStage,
} from '../../src/product/app/desktop/session/multimodal/index.js'
import { SessionQuoteCard } from '../../src/product/app/desktop/session/session-quote-card.js'
import {
  SessionQuoteExpiredCard,
  SessionTopupResumeCard,
} from '../../src/product/app/desktop/session/session-quote-closure-states.js'
import { SessionReplyActions } from '../../src/product/app/desktop/session/session-reply-actions.js'
import { SessionSentimentWorkflowCard } from '../../src/product/app/desktop/session/session-sentiment-workflow-card.js'
import {
  createMagneticScrollController,
  stabilizeInFlightMarkdownStream,
} from '../../src/product/app/desktop/session/stream-frame-coalescer.js'
import { createModelRoutesController } from '../../src/product/app/desktop/settings/model-routes.js'
import { buildH1ScenarioWireState } from '../../src/web-harness/harness-scenario-presets-h1.js'
import { buildPresetScenarioWireState } from '../../src/web-harness/harness-scenario-presets.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function mount(node: React.ReactElement): HTMLElement {
  const host = document.createElement('div')
  host.className = 'sage-desktop product-window'
  document.body.append(host)
  const root = createRoot(host)
  act(() => { root.render(node) })
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return host
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  setter?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

function stubClipboard(): ReturnType<typeof vi.fn> {
  const writeText = vi.fn(async () => undefined)
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
  return writeText
}

function dispatchPasteText(target: HTMLTextAreaElement, text: string): boolean {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & {
    clipboardData: { files: File[]; getData: (type: string) => string }
  }
  event.clipboardData = {
    files: [],
    getData: (type: string) => (type === 'text/plain' ? text : ''),
  }
  let notCancelled = true
  act(() => { notCancelled = target.dispatchEvent(event) })
  return notCancelled
}

describe('Wave D4 (ADR-0724): 5 Stage Workbenches, Voucher De-AI-Slop, 6 Multimodal Primitives & Composer', () => {
  it('renders A08f 2x2 calculator grid with literal — abstention and recalculates freight in place', () => {
    const wire = buildH1ScenarioWireState('a08f-calculators-pass-and-abstain', true)!
    const results = (wire.toolResults as { results: Array<{ businessCard: { card: unknown } }> }).results
    const card = parseDeterministicCalculatorCard(results[0]!.businessCard.card)!
    const onSuggest = vi.fn()
    const host = mount(createElement(DeterministicCalculatorCard, { card, inStage: true, onSuggest }))

    expect(host.querySelector('.det-calc-card')?.getAttribute('data-in-stage')).toBe('true')
    expect(host.querySelectorAll('.det-calc-item')).toHaveLength(4)
    const missingCells = [...host.querySelectorAll('.det-calc-value-missing')]
    expect(missingCells.length).toBeGreaterThanOrEqual(3)
    expect(missingCells.every((el) => el.textContent === '—')).toBe(true)

    const supplementBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('原位补齐参数'))!
    act(() => { supplementBtn.click() })
    const inputs = [...host.querySelectorAll<HTMLInputElement>('.det-calc-supplement-s3 input')]
    expect(inputs).toHaveLength(4)
    act(() => {
      setInputValue(inputs[0]!, '60')
      setInputValue(inputs[1]!, '40')
      setInputValue(inputs[2]!, '35')
      setInputValue(inputs[3]!, '2.40')
    })
    const recalcBtn = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('重算头程运费'))!
    act(() => { recalcBtn.click() })
    const freightEl = host.querySelector('[data-calc-kind="first_leg_dimensional_freight"]')!
    expect(freightEl.getAttribute('data-calc-verdict')).toBe('PASS')
    expect(onSuggest).toHaveBeenCalledTimes(1)
    expect(onSuggest.mock.calls[0]?.[0]).toContain('重算头程总运费')
  })

  it('renders A08e compliance gate, 3-tier SegmentedControl, 5 mineral seals, and 0 ledger link', () => {
    const wire = buildH1ScenarioWireState('a08e-compliance-gate', true)!
    const results = (wire.toolResults as { results: Array<{ businessCard: { card?: unknown } }> }).results
    const card = parseStoreSentimentSessionCard(results[0]!.businessCard.card)!
    const host = mount(createElement(SessionSentimentWorkflowCard, { card, inStage: true }))

    expect(host.textContent).toContain('律衡复核中')
    expect(host.textContent).not.toContain('查看执行台账')
    expect(host.querySelectorAll('[role="group"][aria-label="样本三档结算模拟"] .sg-segmented button')).toHaveLength(3)
    expect(host.querySelectorAll('.sentiment-relay-seals .expert-mineral-seal')).toHaveLength(5)

    const disabledBtns = [...host.querySelectorAll<HTMLButtonElement>('.sage-sentiment-compliance-bar button[disabled]')]
    expect(disabledBtns.length).toBeGreaterThanOrEqual(2)
    expect(disabledBtns.every((b) => b.classList.contains('ds1-solid-disabled'))).toBe(true)
    expect(disabledBtns.map((b) => b.getAttribute('title')).join(' ')).toContain('复制草稿')
    expect(disabledBtns.map((b) => b.getAttribute('title')).join(' ')).toContain('导出文件')
  })

  it('renders A08c 4 KPI tiles with missing adSpend/roas — + InfoPopover, A08d 4-level Chinese evidence, and S23 dimension filter + diff', () => {
    const a08cWire = buildPresetScenarioWireState('a08c-missing-spend-roi-fuse', true)!
    const a08cCard = (a08cWire.toolResults as { results: Array<{ businessCard: { diagnostics: CommerceDiagnosticsDTO } }> }).results[0]!.businessCard.diagnostics
    const a08cHost = mount(createElement(CommerceDiagnosticsCard, { diagnostics: a08cCard, inStage: true }))
    expect(a08cHost.querySelectorAll('.commerce-metric')).toHaveLength(4)
    expect(a08cHost.querySelector('[data-metric-key="adSpend"] .commerce-metric-value')?.textContent).toBe('—')
    expect(a08cHost.querySelector('[data-metric-key="roas"] .commerce-metric-value')?.textContent).toBe('—')
    expect(a08cHost.querySelectorAll('.sg-info-popover-trigger').length).toBeGreaterThanOrEqual(1)

    const a08dWire = buildPresetScenarioWireState('a08d-market-insights-evidence', true)!
    const a08dItems = (a08dWire.toolResults as { results: Array<{ businessCard: { items: readonly MarketInsightItemDTO[] } }> }).results[0]!.businessCard.items
    const a08dHost = mount(createElement(MarketInsightsCard, { items: a08dItems, inStage: true }))
    const a08dText = a08dHost.textContent ?? ''
    expect(a08dText).toContain('高置信 · 多渠道交叉印证')
    expect(a08dText).toContain('少量案例支撑')
    expect(a08dText).toContain('经验推测 · 尚无实证抓取支撑')
    expect(a08dText).toContain('来源结论冲突 · 双栏对照')
    const chip = a08dHost.querySelector<HTMLButtonElement>('.market-ref-chip:not(.market-ref-outside)')
    if (chip) {
      act(() => { chip.click() })
      expect(a08dHost.querySelector('.market-ref-card[data-active="true"]')).not.toBeNull()
    }

    const s23Wire = buildPresetScenarioWireState('s23-content-review-partial', true)!
    const s23Report = parseContentReviewReport(
      (s23Wire.toolResults as { results: Array<{ businessCard: { report: unknown } }> }).results[0]!.businessCard.report,
    )!
    const s23Host = mount(createElement(ContentReviewCard, { report: s23Report, inStage: true, onApplyAll: async () => null }))
    expect(s23Host.querySelector('.content-review-tabs.sg-segmented')).not.toBeNull()
    expect(s23Host.querySelector('.content-review-diff-del')).not.toBeNull()
    expect(s23Host.querySelector('.content-review-diff-add')).not.toBeNull()
    expect(s23Host.textContent).toContain('提交定位替换')
  })

  it('keeps Voucher commerce & appeal cards strictly lowercase credits with zero AI slop phrasing', () => {
    const host = mount(createElement('div', null,
      createElement(SessionQuoteCard, {
        title: '德站情绪分析',
        deliverableSummary: '三件标准交付物',
        basisSummary: '近 90 天有效评论',
        estimatedCredits: 200,
        usage: {
          state: 'read',
          plan: { used: 100, remaining: 500, total: 600 },
          resources: { used: 0, remaining: 0, total: 0 },
        },
        onAccept: () => undefined,
      }),
      createElement(SessionQuoteExpiredCard, {
        workflowTitle: '工业级内容审核',
        generatedAtLabel: '10:00',
        expiredAtLabel: '10:30',
        accountLabel: '个人计费账户',
        previousEstimateLabel: '120 credits',
        latestRulesLabel: '按最新规则库重新核价',
        cachedFiles: ['a.png'],
        onRequoteSameAccount: () => undefined,
      }),
      createElement(SessionTopupResumeCard, {
        workflowTitle: '工业级内容审核',
        topupDeltaCredits: 300,
        availableCredits: 420,
        requiredCredits: 120,
        remainingMinutes: 18,
        accountLabel: '个人计费账户',
        estimateDetailLabel: '120 credits（仅合格交付项扣费）',
        cachedFiles: ['a.png'],
        protectionNote: '不合格项不计费',
        onConfirmAndStart: () => undefined,
      }),
      createElement(StoreAppealVerdictDualCard, {
        appealNumber: 'AP-D4-01',
        approved: {
          outcome: 'appeal_approved',
          referenceNo: 'AP-D4-01',
          creditsLabel: '+60 credits',
          decidedAt: '2026-12-27 12:00',
          headline: '已成立并退回预占额度',
          targetSubject: '主图 02',
          basisLabel: '复核依据',
          basisText: '原图无绝对化宣称',
        },
        rejected: {
          outcome: 'appeal_rejected',
          referenceNo: 'AP-D4-01',
          creditsLabel: '0 credits',
          decidedAt: '2026-12-27 12:00',
          headline: '维持原判',
          targetSubject: '主图 03',
          basisLabel: '复核依据',
          basisText: '左上角存在未授权医疗声称',
        },
      }),
      createElement(AppealSupplementModal, {
        appealNumber: 'AP-D4-01',
        deadlineLabel: '截止 2026-12-29',
        originalClaim: '申请复核主图 03 判罚',
        onSubmit: () => undefined,
        onCancel: () => undefined,
      }),
    ))
    const text = host.textContent ?? ''
    expect(text).toContain('credits')
    expect(text).not.toContain('Credits')
    expect(text).not.toContain('点击右侧按钮将即时')
    expect(text).not.toContain('检测到你的 credits 已补足')
  })

  it('renders all 6 multimodal primitives cleanly with zero SVG gradients and working interactions', async () => {
    vi.useFakeTimers()
    const writeText = stubClipboard()

    const lineChart = createElement(MultimodalChartCard, {
      data: {
        kind: 'line',
        title: '德国站净毛利率趋势',
        unit: '%',
        points: [
          { label: 'W50', value: 26.4 },
          { label: 'W51', value: 27.8 },
        ],
      },
    })
    const waterfallChart = createElement(MultimodalChartCard, {
      data: {
        kind: 'waterfall',
        title: '单件毛利拆解',
        unit: '€',
        steps: [
          { label: '售价', delta: 31.9, kind: 'start' },
          { label: '采购', delta: -7.2 },
          { label: '净毛利', delta: 24.7, kind: 'total' },
        ],
      },
    })
    const dataTable = createElement(MultimodalDataTable, {
      data: {
        title: '盈利明细',
        wide: true,
        columns: [
          { key: 'sku', label: 'SKU' },
          { key: 'margin', label: '净毛利率', numeric: true, format: 'percent' },
        ],
        rows: [
          { sku: 'SKU-1', margin: 28.5 },
          { sku: 'SKU-2', margin: 18.7 },
        ],
      },
    })
    const host = mount(createElement('div', null,
      lineChart,
      waterfallChart,
      dataTable,
      createElement(MultimodalCodeBlock, { code: '=ROUND(A1,2)', lang: 'excel' }),
      createElement(MultimodalCodeBlock, { code: '{{ product.title }}', lang: 'liquid' }),
      createElement(MultimodalCodeBlock, { code: '{"ok":true}', lang: 'json' }),
      createElement(MultimodalCodeBlock, { code: 'x = 1\ny = 2', lang: 'python' }),
      createElement(InlineCitationFootnote, { citation: { index: 1, title: '结算表', excerpt: '覆盖 W47-W52', verified: true } }),
      createElement(ToolCallPill, { label: '利润核验', durationLabel: '0.4s', detail: '样本 5 款 SKU' }),
      createElement(DeliverableFileCapsule, { name: '报告.xlsx', sizeLabel: '42.8 KB', kindLabel: '电子表格' }),
      createElement(VisualAnnotationStage, {
        data: {
          title: '主图审核',
          boxes: [
            { id: 'b1', marker: '①', tone: 'risk', label: '夸大角标', detail: '建议删除', x: 10, y: 10, w: 80, h: 30 },
            { id: 'b2', marker: '②', tone: 'pass', label: '主标识清晰', detail: '可保留', x: 120, y: 50, w: 80, h: 90 },
          ],
        },
      }),
      createElement(ProactiveClarificationCard, {
        data: {
          title: '确认参数',
          fields: [{ key: 'site', label: '站点', options: ['德国站', '法国站'], defaultValue: '德国站' }],
        },
      }),
      createElement(EditableDeliverableDraftCard, {
        data: { title: '五点草稿', initialText: '1. 初始卖点' },
      }),
      createElement(ExpertRelayHairline, {
        data: { fromSeal: '律', fromName: '律衡', toSeal: '叙', toName: '叙事', fromDomain: 3, toDomain: 4 },
      }),
    ))

    // Zero <linearGradient> or <radialGradient>
    expect(host.querySelectorAll('linearGradient, radialGradient')).toHaveLength(0)

    // Chart switch [图表 | 底层数据表]
    const firstChart = host.querySelector('.mm-chart-card[data-chart-kind="line"]')!
    const tableTab = [...firstChart.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent?.includes('底层数据表'))!
    act(() => { tableTab.click() })
    expect(firstChart.querySelector('.mm-table')).not.toBeNull()

    // Table asc/desc sort + 4px bar track + wide CTA
    const tableCard = host.querySelector('.mm-table-card[data-wide="true"]')!
    expect(tableCard.textContent).toContain('在右侧舞台全宽查看 ▸')
    expect(tableCard.querySelector('.mm-bar-track')).not.toBeNull()
    const sortBtn = tableCard.querySelectorAll<HTMLButtonElement>('.mm-table-sort-btn')[1]!
    const th = sortBtn.closest('th')!
    act(() => { sortBtn.click() })
    expect(th.getAttribute('aria-sort')).toBe('descending')
    act(() => { sortBtn.click() })
    expect(th.getAttribute('aria-sort')).toBe('ascending')

    // Code block language labels, line numbers, [复制] -> 1.8s ✓ 已复制
    const codeText = [...host.querySelectorAll('.mm-code-lang')].map((el) => el.textContent)
    expect(codeText).toEqual(['Excel 公式', 'Liquid', 'JSON', 'Python'])
    expect(host.querySelectorAll('.mm-code-gutter span').length).toBeGreaterThanOrEqual(5)
    const copyBtn = host.querySelector<HTMLButtonElement>('.mm-code-s3 .md-copy-btn')!
    await act(async () => { copyBtn.click(); await Promise.resolve() })
    expect(writeText).toHaveBeenCalledWith('=ROUND(A1,2)')
    expect(copyBtn.textContent).toBe('✓ 已复制')
    act(() => { vi.advanceTimersByTime(1850) })
    expect(copyBtn.textContent).toBe('复制')

    // Inline citation, ToolCallPill, DeliverableFileCapsule
    act(() => { host.querySelector<HTMLButtonElement>('.mm-footnote-sup')!.click() })
    expect(host.querySelector('.mm-footnote-popover')?.textContent).toContain('结算表')
    expect(host.querySelector('.mm-tool-pill')?.textContent).toContain('0.4s ▸')
    act(() => { host.querySelector<HTMLButtonElement>('.mm-tool-pill')!.click() })
    expect(host.querySelector('.mm-tool-detail')?.textContent).toContain('样本 5 款 SKU')
    expect(host.querySelector('.mm-file-capsule')?.textContent).toContain('报告.xlsx')

    // Visual annotation ①/② + slider switch
    expect(host.textContent).toContain('①')
    expect(host.textContent).toContain('②')
    const compareTab = [...host.querySelectorAll<HTMLButtonElement>('.mm-visual-stage [role="tab"]')].find((b) => b.textContent?.includes('前后滑杆对比'))!
    act(() => { compareTab.click() })
    expect(host.querySelector('.mm-visual-stage [role="slider"]')).not.toBeNull()

    // Clarification, Editable draft, Relay hairline
    act(() => { host.querySelector<HTMLButtonElement>('.mm-clarify-card .plan-approve-primary')!.click() })
    expect(host.querySelector('.mm-clarify-card')?.getAttribute('data-submitted')).toBe('true')
    const draftTa = host.querySelector<HTMLTextAreaElement>('.mm-draft-textarea')!
    act(() => { setInputValue(draftTa, '1. 修改后的卖点') })
    expect(draftTa.value).toBe('1. 修改后的卖点')
    expect(host.querySelector('.mm-relay-hairline')?.textContent).toContain('律衡')
  })

  it('enforces Composer 10 states (placeholder, IME guard, >1500 paste fold, drop overlay, running stop) & Streaming 9 specs', () => {
    const onAction = vi.fn(async () => undefined)
    const onPickExpert = vi.fn()
    const host = mount(createElement(Composer, {
      draft: '',
      changeDraft: () => undefined,
      notice: null,
      setNotice: () => undefined,
      navigate: () => undefined,
      busy: false,
      uncertain: false,
      hasSession: true,
      canSubmit: true,
      executing: false,
      paused: false,
      contextUsage: null,
      onAction,
      onPickExpert,
      modelRoutesController: createModelRoutesController(),
    }))

    expect(host.textContent).toContain('+ 资料')
    expect(host.textContent).toContain('@ 专家')
    expect(host.textContent).toContain('/ 技能')
    const ta = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="任务输入"]')!
    expect(ta.getAttribute('placeholder')).toBe('描述你的目标，敲 / 调能力，@ 呼叫专家…')

    // Short paste passes through without folding
    const shortPassed = dispatchPasteText(ta, '简短粘贴内容')
    expect(shortPassed).toBe(true)
    expect(host.querySelector('.composer-paste-chip')).toBeNull()

    // >1,500 char paste folds into chip with expand & remove
    const longText = '长'.repeat(1600)
    const longNotCancelled = dispatchPasteText(ta, longText)
    expect(longNotCancelled).toBe(false)
    const chip = host.querySelector('.composer-paste-chip')!
    expect(chip.textContent).toContain('1,600')
    act(() => { host.querySelector<HTMLButtonElement>('.composer-paste-toggle')!.click() })
    expect(host.querySelector('.composer-paste-preview')?.textContent).toBe(longText)
    act(() => { host.querySelector<HTMLButtonElement>('.composer-paste-remove')!.click() })
    expect(host.querySelector('.composer-paste-chip')).toBeNull()

    // IME isComposing Enter guard
    act(() => {
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }))
    })
    expect(onAction).not.toHaveBeenCalled()

    // Drag-over shows .composer-drop-overlay
    const island = host.querySelector<HTMLElement>('.composer-atelier-island')!
    const dragEv = new Event('dragover', { bubbles: true, cancelable: true }) as Event & { dataTransfer: { types: string[] } }
    dragEv.dataTransfer = { types: ['Files'] }
    act(() => { island.dispatchEvent(dragEv) })
    expect(host.querySelector('.composer-drop-overlay')).not.toBeNull()

    // Running state shows stop pill while textarea stays editable and stop stays clickable under busy/uncertain (P1-4a)
    const runningHost = mount(createElement(Composer, {
      draft: '',
      changeDraft: () => undefined,
      notice: null,
      setNotice: () => undefined,
      navigate: () => undefined,
      busy: true,
      uncertain: true,
      hasSession: true,
      canSubmit: true,
      executing: true,
      paused: false,
      contextUsage: null,
      onAction,
      modelRoutesController: createModelRoutesController(),
    }))
    const stopBtn = runningHost.querySelector<HTMLButtonElement>('.composer-stop-pill')!
    expect(stopBtn.textContent).toContain('停止')
    expect(stopBtn.disabled).toBe(false)
    expect(runningHost.querySelector<HTMLTextAreaElement>('textarea')?.disabled).toBe(false)
    act(() => { stopBtn.click() })
    expect(onAction).toHaveBeenCalledWith('stop')

    // P1-4a: TEXT_ONLY_MODEL_RE covers non-VL DeepSeek models while keeping deepseek-vl multimodal
    for (const id of ['DeepSeek-V4.1-Flash', 'deepseek-chat', 'deepseek-reasoner', 'DeepSeek Chat', 'DeepSeek Reasoner', 'deepseek-v3-0324', 'deepseek-v4-mini', 'deepseek-r1-distill', 'deepseek-coder']) {
      expect(isTextOnlyModel(id), id).toBe(true)
    }
    expect(isTextOnlyModel('deepseek-vl')).toBe(false)
    expect(isTextOnlyModel('deepseek-vl2')).toBe(false)

    // stabilizeInFlightMarkdownStream closes unclosed fence & pads GFM table
    const stabilized = stabilizeInFlightMarkdownStream('| 列A | 列B |\n| ---\n| 值1')
    expect(stabilized.split('\n')[1]).toContain('| --- | --- |')
    const fenced = stabilizeInFlightMarkdownStream('```python\nprint(1)')
    expect(fenced.endsWith('\n```')).toBe(true)

    // >24px scroll-up unlocks auto-bottom follow
    const scroll = createMagneticScrollController()
    expect(scroll.isLocked()).toBe(true)
    scroll.onUserScroll({ scrollTop: 100, scrollHeight: 1000, clientHeight: 876 })
    expect(scroll.isLocked()).toBe(true)
    scroll.onUserScroll({ scrollTop: 99, scrollHeight: 1000, clientHeight: 876 })
    expect(scroll.isLocked()).toBe(false)

    // Reply actions [复制]/[重新生成]/[追问]/[存为成果]
    const actionsHost = mount(createElement(SessionReplyActions, {
      text: '德站毛利分析正文',
      forkTurn: 1,
      flagControls: false,
      assistantTurn: 1,
      assistantFlagged: false,
      onToggleAssistantFlag: () => undefined,
      onRegenerate: () => undefined,
      menuOpen: false,
      onMenuOpenChange: () => undefined,
      note: '',
      onNote: () => undefined,
      feedbackRequestId: null,
      onFeedbackRequestId: () => undefined,
    }))
    const actionLabels = [...actionsHost.querySelectorAll('.reply-actions > button')].map((b) => b.textContent?.trim())
    expect(actionLabels).toEqual(expect.arrayContaining(['复制', '重新生成', '追问', '存为成果']))
  })
})
