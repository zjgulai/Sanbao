/** @vitest-environment jsdom */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  BUSINESS_ACTION_INTENTS,
  parseContentReviewReport,
  parseDeterministicCalculatorCard,
  parseKnowledgeSelectionIntent,
  parseStoreSentimentSessionCard,
  type CommerceDiagnosticsDTO,
  type DiagnosticAction,
} from '../src/domain/evo-contracts.js'
import { toConnectorInstanceDTO, type DesktopMcpServer } from '../src/product/app/desktop/extensions/mcp-actions.js'
import { ConnectorDrawer } from '../src/product/app/desktop/extensions/connector-drawer.js'
import { BusinessActionGroup } from '../src/product/app/desktop/session/BusinessActionGroup.js'
import { CommerceDiagnosticsCard } from '../src/product/app/desktop/session/CommerceDiagnosticsCard.js'
import { DeterministicCalculatorCard } from '../src/product/app/desktop/session/DeterministicCalculatorCard.js'
import { prepareDesktopBusinessAction } from '../src/product/app/desktop/session/session-business-actions.js'
import { renderNode } from '../src/product/app/desktop/session/session-card-registry.js'
import { SessionSentimentWorkflowCard } from '../src/product/app/desktop/session/session-sentiment-workflow-card.js'
import { buildH1ScenarioWireState } from '../src/web-harness/harness-scenario-presets-h1.js'

const mounted: Array<() => void> = []

afterEach(() => {
  mounted.splice(0).forEach((dispose) => dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mountUi(node: ReturnType<typeof createElement>): HTMLDivElement {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  container.className = 'sage-desktop'
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  mounted.push(() => { act(() => root.unmount()); container.remove() })
  return container
}

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) collectSourceFiles(full, out)
    else if (/\.(ts|tsx)$/u.test(entry.name)) out.push(full)
  }
  return out
}

describe('Wave U1: A08e sentiment gate, A08f 4 calculators, and evo-contracts consumer closure', () => {
  it('P0-02: A08e emits store-sentiment + content-review with 3 tiers, 3 deliverables, 5 experts, locked copy/export, and 0 ledger entry', () => {
    const wire = buildH1ScenarioWireState('a08e-compliance-gate', true)
    expect(wire).not.toBeNull()
    const results = (wire!.toolResults as { results: Array<{ businessCard: Record<string, unknown> }> }).results
    expect(results.map((r) => r.businessCard.kind)).toEqual(['store-sentiment', 'content-review'])

    const sentimentCard = parseStoreSentimentSessionCard(results[0]!.businessCard.card)
    expect(sentimentCard).not.toBeNull()
    expect(sentimentCard?.mode).toBe('result')
    expect(sentimentCard?.sampleTier).toBe('ok')
    expect(sentimentCard?.initialSafeReplaced).toBeUndefined()

    const reviewReport = parseContentReviewReport(results[1]!.businessCard.report)
    expect(reviewReport).not.toBeNull()

    const onSuggest = vi.fn()
    const dom = mountUi(createElement(SessionSentimentWorkflowCard, { card: sentimentCard!, onSuggest }))
    const text = dom.textContent ?? ''

    // 3 sample settlement tiers
    expect(text).toContain('≥50 条 · 正常计费')
    expect(text).toContain('30–49 条 · 黄标低置信')
    expect(text).toContain('≤29 条 · 100% 解冻免计费')

    // 3 standard deliverables
    expect(text).toContain('结构化洞察报告 .md')
    expect(text).toContain('清洗后有效评论明细 .csv')
    expect(text).toContain('主题编码明细表 .csv')

    // 5-expert relay including 回声→质守
    for (const expert of ['觅位', '叙事', '同行', '回声→质守', '北辰']) {
      expect(text).toContain(expert)
    }

    // Physically 0 ledger entry and strictly lowercase credits
    expect(text).not.toContain('查看执行台账')
    expect(text).not.toContain('Credits')

    // Pre-律衡 solid-disabled copy/export buttons
    const copyBtn = Array.from(dom.querySelectorAll('button')).find((b) => b.textContent?.includes('复制稿件'))
    const exportBtn = Array.from(dom.querySelectorAll('button')).find((b) => b.textContent?.includes('导出交付物'))
    expect(copyBtn?.disabled).toBe(true)
    expect(exportBtn?.disabled).toBe(true)
    expect(copyBtn?.className).toContain('ds1-solid-disabled')
    expect(exportBtn?.className).toContain('ds1-solid-disabled')
    expect(copyBtn?.getAttribute('aria-disabled')).toBe('true')
    expect(exportBtn?.getAttribute('aria-disabled')).toBe('true')

    // Interactive tier switch: 30-49 amber warning, <=29 unbilled
    const lowTierBtn = Array.from(dom.querySelectorAll('button')).find((b) => b.textContent?.includes('30–49'))!
    act(() => { lowTierBtn.click() })
    expect(dom.textContent).toContain('样本偏少')
    const insufficientBtn = Array.from(dom.querySelectorAll('button')).find((b) => b.textContent?.includes('≤29'))!
    act(() => { insufficientBtn.click() })
    expect(dom.textContent).toContain('未计费')
    expect(dom.textContent).toContain('0 credits')

    // Session card registry enforces 律衡 compliance gate on risky content-review card
    const reviewDom = mountUi(createElement('div', null, renderNode({
      kind: 'content-review',
      key: 'cr-a08e',
      turn: null,
      report: reviewReport!,
    })))
    const lockedExport = reviewDom.querySelector<HTMLButtonElement>('button[aria-label="导出审核报告"]')
    expect(lockedExport?.disabled).toBe(true)
    expect(lockedExport?.className).toContain('ds1-solid-disabled')
  })

  it('P0-03: A08f emits all 4 calculators, shows strict "-" on freight abstention rows, and wires bottom action bar', () => {
    const wire = buildH1ScenarioWireState('a08f-calculators-pass-and-abstain', true)
    expect(wire).not.toBeNull()
    const results = (wire!.toolResults as { results: Array<{ businessCard: { card: unknown } }> }).results
    const card = parseDeterministicCalculatorCard(results[0]!.businessCard.card)
    expect(card).not.toBeNull()
    expect(card!.invocations).toHaveLength(4)
    expect(card!.invocations.map((i) => i.calculator_kind)).toEqual([
      'gross_margin_breakeven_roas',
      'first_leg_dimensional_freight',
      'listing_compliance_threshold',
      'tiered_1688_procurement_quote',
    ])
    expect(card!.invocations.map((i) => i.verdict)).toEqual([
      'PASS',
      'INDETERMINATE_MISSING_INPUT',
      'INDETERMINATE_MISSING_INPUT',
      'PASS',
    ])

    const onSuggest = vi.fn()
    const dom = mountUi(createElement(DeterministicCalculatorCard, { card: card!, onSuggest }))
    const freightEl = dom.querySelector('[data-calc-kind="first_leg_dimensional_freight"]')!
    expect(freightEl.querySelector('.det-calc-abstain')).not.toBeNull()
    const freightRows = Array.from(freightEl.querySelectorAll('.det-calc-abstain-rows .det-calc-row')).map((row) => ({
      label: row.querySelector('dt')?.textContent,
      value: row.querySelector('dd')?.textContent,
    }))
    expect(freightRows).toEqual([
      { label: '单箱材积重', value: '-' },
      { label: '阶梯单价', value: '-' },
      { label: '头程总运费', value: '-' },
    ])

    const actionButtons = Array.from(dom.querySelectorAll('.det-calc-actions button'))
    expect(actionButtons.map((b) => b.textContent?.trim())).toEqual(['补充头程必填依据', '生成完整利润表'])
    act(() => { (actionButtons[0] as HTMLButtonElement).click() })
    expect(onSuggest).toHaveBeenCalledTimes(1)
    expect(onSuggest.mock.calls[0]?.[0]).toContain('头程外箱长宽高')
    expect(dom.querySelector('[role="status"]')?.textContent).toContain('已将「补充头程必填依据」指令填入输入框')

    act(() => { (actionButtons[1] as HTMLButtonElement).click() })
    expect(onSuggest).toHaveBeenCalledTimes(2)
    expect(onSuggest.mock.calls[1]?.[0]).toContain('完整单件利润表')

    // Without onSuggest, button still gives honest inline feedback (zero DEAD_NOOP)
    const fallbackDom = mountUi(createElement(DeterministicCalculatorCard, { card: card! }))
    const fallbackBtn = fallbackDom.querySelector<HTMLButtonElement>('.det-calc-actions button.primary-button')!
    act(() => { fallbackBtn.click() })
    expect(fallbackDom.querySelector('[role="status"]')?.textContent).toContain('已生成「生成完整利润表」指令摘要')
  })

  it('P1-01: CommerceDiagnosticsCard uses metricValue & roasFromBackend to block ROAS when adSpend is missing', () => {
    const diagnostics = {
      coreMetrics: {
        sessions: { state: 'ok', value: 1200, periodLabel: '近7天' },
        conversionRatePct: { state: 'ok', value: 3.5, periodLabel: '近7天' },
        adSpend: { state: 'missing', periodLabel: '近7天' },
        // Even if an upstream bug slipped a numeric ROAS while adSpend is missing, UI must render '-'
        roas: { state: 'ok', value: 4.2, periodLabel: '近7天' },
      },
      derivedInsights: [],
      actions: [],
    } as unknown as CommerceDiagnosticsDTO
    const dom = mountUi(createElement(CommerceDiagnosticsCard, { diagnostics }))
    const adSpendVal = dom.querySelector('[data-metric-key="adSpend"] .commerce-metric-value')?.textContent
    const roasVal = dom.querySelector('[data-metric-key="roas"] .commerce-metric-value')?.textContent
    expect(adSpendVal).toBe('-')
    expect(roasVal).toBe('-')
    expect(dom.querySelector('[role="note"]')?.textContent).toContain('广告花费未接入')
  })

  it('P1-01: parseKnowledgeSelectionIntent rejects empty arrays for use_default and explicit_selected', () => {
    expect(parseKnowledgeSelectionIntent({ mode: 'use_default', resolvedDefaultKbIds: [] })).toBeNull()
    expect(parseKnowledgeSelectionIntent({ mode: 'explicit_selected', selectedKbIds: [], strictFailClosed: true })).toBeNull()
    expect(parseKnowledgeSelectionIntent({ mode: 'explicit_selected', selectedKbIds: ['kb-1'], strictFailClosed: true })).toEqual({
      mode: 'explicit_selected',
      selectedKbIds: ['kb-1'],
      strictFailClosed: true,
    })
    expect(parseKnowledgeSelectionIntent({ mode: 'explicit_none' })).toEqual({ mode: 'explicit_none' })
  })

  it('P1-01: toConnectorInstanceDTO maps separated states and renders "未知" for unverified summary', () => {
    const server: DesktopMcpServer = {
      id: 'srv-1',
      serverName: 'amazon-de-seller',
      transport: 'streamable-http',
      state: 'saved',
      tools: ['orders.list'],
      verifiedAccountSummary: null,
    }
    const dto = toConnectorInstanceDTO(server)
    expect(dto.systemCategory).toBe('ecommerce')
    expect(dto.verifiedAccountSummary).toBeNull()
    expect(dto.configState).toBe('pending_restart')
    expect(dto.authState).toBe('unauthorized')
    expect(dto.runtimeState).toBe('unavailable')
    expect(dto.permissionTier).toBe('read_only')

    const dom = mountUi(createElement(ConnectorDrawer, { server, onClose: () => undefined }))
    expect(dom.textContent).toContain('未知')
    expect(dom.textContent).toContain('电商平台')
  })

  it('P1-01: BusinessActionGroup & prepareDesktopBusinessAction validate via parseDiagnosticAction and BUSINESS_ACTION_INTENTS', async () => {
    const valid: DiagnosticAction = {
      actionId: 'act-1',
      label: '调整包邮门槛',
      intent: 'adjust_free_shipping',
      availability: 'ready',
      payload: { threshold: 49 },
    }
    const malformed = { actionId: '', label: '坏动作', intent: 'unknown', availability: 'ready', payload: {} } as unknown as DiagnosticAction
    const dom = mountUi(createElement(BusinessActionGroup, { actions: [malformed, valid], onInvoke: () => undefined }))
    const buttons = dom.querySelectorAll('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]?.getAttribute('data-effect-class')).toBe(BUSINESS_ACTION_INTENTS.adjust_free_shipping.effectClass)

    const refused = await prepareDesktopBusinessAction('matter:1', malformed)
    expect(refused).toEqual({ ok: false, code: 'business-action-malformed', receiptState: null })
  })

  it('P1-01: ALL 38 exports of domain/evo-contracts.ts have >= 1 desktop consumer and >= 1 production consumer', () => {
    const appRoot = resolve(import.meta.dirname, '..')
    const evoPath = join(appRoot, 'src', 'domain', 'evo-contracts.ts')
    const evoSrc = readFileSync(evoPath, 'utf8')
    const exports = [...evoSrc.matchAll(/^export\s+(?:type|interface|const|function|class|enum)\s+([A-Za-z0-9_]+)/gmu)].map((m) => m[1]!)
    expect(exports.length).toBe(38)

    const desktopText = collectSourceFiles(join(appRoot, 'src', 'product', 'app', 'desktop'))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n')
    const prodText = collectSourceFiles(join(appRoot, 'src'))
      .filter((file) => file !== evoPath)
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n')

    const zeroDesktop = exports.filter((sym) => !new RegExp(`\\b${sym}\\b`, 'u').test(desktopText))
    const zeroProduction = exports.filter((sym) => !new RegExp(`\\b${sym}\\b`, 'u').test(prodText))
    expect(zeroDesktop).toEqual([])
    expect(zeroProduction).toEqual([])
  })
})
