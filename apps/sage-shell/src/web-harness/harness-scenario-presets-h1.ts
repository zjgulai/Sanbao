import { executeDeterministicCalculator } from '../domain/deterministic-calculators.js'
import type { Page } from '../product/app/desktop/desktop-home-content.js'
import type { HarnessScenarioWireOverrides } from './harness-scenario-presets.js'

export type H1ScenarioId =
  | '01b-startup-gate'
  | '03b-credential-guide'
  | 'a08f-calculators-pass-and-abstain'
  | 'a08e-compliance-gate'
  | 'a17-a18-connectors-4states'
  | '39b-external-kb-6layer'
  | '56-58-automation-3way'
  | '81-enterprise-offboarding'

export const H1_SCENARIO_IDS: readonly H1ScenarioId[] = [
  '01b-startup-gate',
  '03b-credential-guide',
  'a08f-calculators-pass-and-abstain',
  'a08e-compliance-gate',
  'a17-a18-connectors-4states',
  '39b-external-kb-6layer',
  '56-58-automation-3way',
  '81-enterprise-offboarding',
]

export const H1_SCENARIO_META: ReadonlyArray<{
  readonly id: H1ScenarioId
  readonly label: string
  readonly defaultPage: Page
  readonly summary: string
}> = [
  { id: '01b-startup-gate', label: '10 · 01b 启动目录归属门控', defaultPage: '新任务', summary: '非空未绑定目录三选一确认与钥匙串解封失败硬拒绝' },
  { id: '03b-credential-guide', label: '11 · 03b 首页模型凭据引导', defaultPage: '新任务', summary: '未配置内置模型凭证时首页呈现零密钥泄漏四态引导卡' },
  { id: 'a08f-calculators-pass-and-abstain', label: '12 · A08f 四大确定性核算与缺参弃权', defaultPage: '新任务', summary: '毛利/头程弃权/合规尺寸/1688 阶梯采购四卡直出与底部动作条' },
  { id: 'a08e-compliance-gate', label: '13 · A08e 用户情绪三件交付与律衡门禁', defaultPage: '新任务', summary: '三档样本结算、三件标准交付、5 位专家接力与律衡硬门禁' },
  { id: 'a17-a18-connectors-4states', label: '14 · A17/A18 连接器四态与六大分类', defaultPage: '扩展', summary: '旧配置运行中、六分类系统筛选、脱敏摘要与影响面撤销' },
  { id: '39b-external-kb-6layer', label: '15 · 39b 知识六层归属与外部未知计数', defaultPage: '知识中心', summary: 'Sage 知识包（官方只读）、外部未知条数与无权依据诚实计数' },
  { id: '56-58-automation-3way', label: '16 · 56–58 自动化每月默认与三路分流', defaultPage: '自动化', summary: '正常存成果 / 触发阈值推收件 / 样本不足免扣费 + 工作流互跳' },
  { id: '81-enterprise-offboarding', label: '17 · 81 企业成员离职与资产交接', defaultPage: '账号与设置', summary: '自动化规则、私有知识库与进行中会话勾选交接及审计留痕' },
]

export const H1_STREAM_FRAMES: Readonly<Record<H1ScenarioId, readonly Record<string, unknown>[]>> = {
  '01b-startup-gate': [{ text: '启动门控演示激活中。' }],
  '03b-credential-guide': [{ text: '首页模型凭证引导就绪。' }],
  'a08f-calculators-pass-and-abstain': [
    { reasoning: '已调用全部 4 项跨境确定性核算算子：净毛利率与保本 ROAS、头程材积重运费、包装合规尺寸阈值、1688 阶梯采购报价。', block: 0 },
    { text: '已完成全部 4 项确定性核算校验（零模型估算）；缺参项（头程外箱尺寸与起运港渠道价阶、包装高度与实重）已按诚实弃权规则阻断推算。' },
  ],
  'a08e-compliance-gate': [
    { text: '已生成「用户情绪分析」三件标准交付、样本三档结算与 5 位专家接力卡，并附德站五点文案合规修订建议；在「律衡」复核完成前已锁定对外复制与导出。' },
  ],
  'a17-a18-connectors-4states': [{ text: '已读取已保存连接器四态清单与影响面统计。' }],
  '39b-external-kb-6layer': [{ text: '已加载六层知识库归属矩阵与跨层脱敏拦截统计。' }],
  '56-58-automation-3way': [{ text: '已同步自动化巡检规则与最近三次运行三路分流回执。' }],
  '81-enterprise-offboarding': [{ text: '已打开企业成员离职与资产交接审计视图。' }],
}

const AT_1 = '2026-12-19T00:02:00.000Z'
const AT_2 = '2026-12-19T00:02:05.000Z'
const EMPTY_APPROVALS = { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null }

function buildPassAndAbstainInvocations(): readonly Record<string, unknown>[] {
  const passInputs = {
    selling_price: '39.90',
    landed_cogs: '9.20',
    platform_referral_fee: '5.99',
    fulfillment_fee: '4.10',
    return_reserve: '1.20',
    min_target_margin_pct: '20.00',
  }
  const passUnits = { quantity_unit: 'piece' } as const
  const passRes = executeDeterministicCalculator('gross_margin_breakeven_roas', passInputs, passUnits)

  const freightInputs = {
    actual_weight_per_carton: '12.5',
    carton_count: 40,
    dimensional_divisor: '6000',
  }
  const freightUnits = { length_unit: 'cm', weight_unit: 'kg' } as const
  const freightRes = executeDeterministicCalculator('first_leg_dimensional_freight', freightInputs, freightUnits, 'USD')

  const abstainInputs = {
    marketplace: 'amazon_de',
    package_length: '42.0',
    package_width: '28.5',
    max_allowed_longest_side: '45.0',
    max_allowed_length_plus_girth: '165.0',
    max_allowed_weight: '23.0',
    title_char_length: 142,
    max_allowed_title_chars: 200,
  }
  const abstainUnits = { length_unit: 'cm', weight_unit: 'kg' } as const
  const abstainRes = executeDeterministicCalculator('listing_compliance_threshold', abstainInputs, abstainUnits)

  const quote1688Inputs = {
    order_qty: 500,
    moq: 100,
    price_brackets: [
      { min_qty: 100, max_qty: 499, unit_price: '21.80' },
      { min_qty: 500, max_qty: 1999, unit_price: '18.50' },
      { min_qty: 2000, max_qty: null, unit_price: '16.20' },
    ],
    mold_or_setup_fee: '800.00',
    domestic_freight_fee: '500.00',
  }
  const quote1688Units = { quantity_unit: 'piece' } as const
  const quote1688Res = executeDeterministicCalculator('tiered_1688_procurement_quote', quote1688Inputs, quote1688Units, 'CNY')

  if (!passRes.ok || !freightRes.ok || !abstainRes.ok || !quote1688Res.ok) {
    throw new Error('h1 deterministic calculator fixture failed')
  }

  return [
    {
      schema_version: '1.0',
      invocation_id: 'inv-h1-gm-pass',
      calculator_kind: 'gross_margin_breakeven_roas',
      formula_version: passRes.formulaVersion,
      currency: 'EUR',
      unit_declarations: passUnits,
      llm_freehand_arithmetic_allowed: false,
      input_snapshot_sha256: 'a'.repeat(64),
      inputs: passInputs,
      verdict: passRes.verdict,
      missing_fields: passRes.missingFields,
      outputs: passRes.outputs,
    },
    {
      schema_version: '1.0',
      invocation_id: 'inv-h1-freight-abstain',
      calculator_kind: 'first_leg_dimensional_freight',
      formula_version: freightRes.formulaVersion,
      currency: 'USD',
      unit_declarations: freightUnits,
      llm_freehand_arithmetic_allowed: false,
      input_snapshot_sha256: 'c'.repeat(64),
      inputs: freightInputs,
      verdict: freightRes.verdict,
      missing_fields: freightRes.missingFields,
      outputs: freightRes.outputs,
    },
    {
      schema_version: '1.0',
      invocation_id: 'inv-h1-comp-abstain',
      calculator_kind: 'listing_compliance_threshold',
      formula_version: abstainRes.formulaVersion,
      currency: 'EUR',
      unit_declarations: abstainUnits,
      llm_freehand_arithmetic_allowed: false,
      input_snapshot_sha256: 'b'.repeat(64),
      inputs: abstainInputs,
      verdict: abstainRes.verdict,
      missing_fields: abstainRes.missingFields,
      outputs: abstainRes.outputs,
    },
    {
      schema_version: '1.0',
      invocation_id: 'inv-h1-1688-pass',
      calculator_kind: 'tiered_1688_procurement_quote',
      formula_version: quote1688Res.formulaVersion,
      currency: 'CNY',
      unit_declarations: quote1688Units,
      llm_freehand_arithmetic_allowed: false,
      input_snapshot_sha256: 'd'.repeat(64),
      inputs: quote1688Inputs,
      verdict: quote1688Res.verdict,
      missing_fields: quote1688Res.missingFields,
      outputs: quote1688Res.outputs,
    },
  ]
}

export function buildH1ScenarioWireState(
  scenarioId: string,
  _streamingSettled: boolean,
): HarnessScenarioWireOverrides | null {
  switch (scenarioId) {
    case '01b-startup-gate':
    case '03b-credential-guide':
      return {
        execution: 'idle',
        lastTurnEnd: null,
        streamBroken: false,
        transcript: [],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: [],
      }

    case 'a08f-calculators-pass-and-abstain':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '请对 SKU-DE-09 执行全部 4 项跨境确定性核算：毛利保本 ROAS、头程材积重运费（暂缺外箱尺寸与渠道阶梯）、包装尺寸门槛（暂缺高度与实重）及 1688 阶梯采购报价。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h1-a08f' },
          { role: 'assistant', text: '已完成全部 4 项确定性核算校验：毛利保本 ROAS 与 1688 阶梯采购报价已直出；头程材积重运费与包装尺寸门槛因缺必填依据触发琥珀色诚实弃权。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: {
          state: 'read',
          results: [{
            resultId: 'res-a08f-pair',
            tool: 'gross_margin_breakeven_roas',
            title: '确定性核算与缺参诚实弃权（A08f）',
            at: AT_2,
            turn: null,
            state: 'read',
            fields: [],
            businessCard: {
              kind: 'deterministic-calculator',
              card: {
                title: '德国站 SKU-DE-09 四大跨境确定性核算',
                skuRef: 'SKU-DE-09',
                engineVersion: 'calc-engine-2.7.0',
                invocations: buildPassAndAbstainInvocations(),
              },
            },
          }],
        },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['生成完整利润表', '补充头程必填依据'],
      }

    case 'a08e-compliance-gate':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '使用「用户情绪分析」生成 SYN0000204 三件标准交付与 5 位专家接力，并审核德站五点文案（律衡复核前锁住复制与导出）。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h1-a08e' },
          { role: 'assistant', text: '已呈现「用户情绪分析（主责：听澜）」三档样本结算、三件标准交付与 5 位专家接力卡，并附按行定位合规修订建议；在「律衡」复核完成前禁止导出或复制对外稿件。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: {
          state: 'read',
          results: [
            {
              resultId: 'res-a08e-sentiment',
              tool: 'store_sentiment_workflow',
              title: '用户情绪分析三件交付与律衡门禁（A08e）',
              at: AT_2,
              turn: null,
              state: 'read',
              fields: [],
              businessCard: {
                kind: 'store-sentiment',
                card: {
                  workflowSlug: 'user-sentiment-analysis',
                  title: '用户情绪分析',
                  ownerAlias: '听澜',
                  productRef: 'SYN0000204',
                  days: 90,
                  estimatedReviews: 68,
                  betaEligible: true,
                  unitPrice: 200,
                  maxCredits: 200,
                  sampleTier: 'ok',
                  sampleSize: 68,
                  runState: 'delivered',
                  mode: 'result',
                  initialSafeReplaced: false,
                },
              },
            },
            {
              resultId: 'res-a08e-review',
              tool: 'content_review',
              title: '德站合规审核与律衡门禁（A08e）',
              at: AT_2,
              turn: null,
              state: 'read',
              fields: [],
              businessCard: {
                kind: 'content-review',
                report: {
                  baselinePackageRevisionId: 'pkg-rev-a08e-01',
                  coverageState: 'complete',
                  riskSummary: 'has_risk',
                  operationState: 'idle',
                  proposals: [{
                    proposalId: 'prop-lvh-01',
                    occurrenceRef: {
                      filePath: 'listings/de/pitch.md',
                      revisionId: 'pkg-rev-a08e-01',
                      startLine: 5,
                      endLine: 5,
                      exactQuote: '医疗级零细菌内胆，全德销量第一',
                    },
                    replacementText: '316L 食品接触级不锈钢内胆，长效保温耐用',
                    ruleCitation: '德国 UWG 不正当竞争法与站点医疗禁词规范',
                  }],
                },
              },
            },
          ],
        },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['采用安全表达并交由律衡复核'],
      }

    case 'a17-a18-connectors-4states':
    case '39b-external-kb-6layer':
    case '56-58-automation-3way':
    case '81-enterprise-offboarding':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '查看当前工作台治理视图与运行真值。', source: 'history', at: AT_1, attachments: [], messageRef: `req-${scenarioId}` },
          { role: 'assistant', text: '已加载对应治理模块与实时读出数据。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: scenarioId === '39b-external-kb-6layer'
          ? {
              state: 'read',
              results: [{
                resultId: 'res-kb-redacted',
                tool: 'kb_search_guard',
                title: '跨层知识权限核查',
                at: AT_2,
                turn: null,
                state: 'read',
                fields: [],
                businessCard: {
                  kind: 'knowledge-coverage',
                  coverage: {
                    queries: [{ queryId: 'q-eu-1', libraryLabel: '德国站退货与欧代合规规则', state: 'hit', hitCount: 4 }],
                    sources: [{ refId: 'kb-eu-rules', label: '欧盟站合规准则库', kind: 'verified_local' }],
                    skills: [{ skillId: 'skill-eu-compliance', label: '欧规核查指引', state: 'loaded' }],
                    redactedCount: 3,
                  },
                },
              }],
            }
          : { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: [],
      }

    default:
      return null
  }
}
