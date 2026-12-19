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
  { id: 'a08f-calculators-pass-and-abstain', label: '12 · A08f 确定性核算与缺参弃权', defaultPage: '新任务', summary: '十进制精确核算直出卡片 + 缺参琥珀色诚实弃权卡' },
  { id: 'a08e-compliance-gate', label: '13 · A08e 律衡合规门禁与按行改写', defaultPage: '新任务', summary: '合规专家「律衡」未复核通过前禁止复制与导出' },
  { id: 'a17-a18-connectors-4states', label: '14 · A17/A18 连接器四态与六大分类', defaultPage: '扩展', summary: '旧配置运行中、六分类系统筛选、脱敏摘要与影响面撤销' },
  { id: '39b-external-kb-6layer', label: '15 · 39b 知识六层归属与外部未知计数', defaultPage: '知识中心', summary: 'Sage 知识包（官方只读）、外部未知条数与无权依据诚实计数' },
  { id: '56-58-automation-3way', label: '16 · 56–58 自动化每月默认与三路分流', defaultPage: '自动化', summary: '正常存成果 / 触发阈值推收件 / 样本不足免扣费 + 工作流互跳' },
  { id: '81-enterprise-offboarding', label: '17 · 81 企业成员离职与资产交接', defaultPage: '账号与设置', summary: '自动化规则、私有知识库与进行中会话勾选交接及审计留痕' },
]

export const H1_STREAM_FRAMES: Readonly<Record<H1ScenarioId, readonly Record<string, unknown>[]>> = {
  '01b-startup-gate': [{ text: '启动门控演示激活中。' }],
  '03b-credential-guide': [{ text: '首页模型凭证引导就绪。' }],
  'a08f-calculators-pass-and-abstain': [
    { reasoning: '已调用跨境确定性核算算子计算净毛利率与保本 ROAS，并核查包装合规必填参数。', block: 0 },
    { text: '已完成两组确定性核算校验（零模型估算）；参数缺失项已按诚实弃权规则阻断推算。' },
  ],
  'a08e-compliance-gate': [
    { text: '已生成德站五点描述合规修订建议；在「律衡」复核完成前已锁定对外复制与导出。' },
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
  if (!passRes.ok || !abstainRes.ok) {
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
          { role: 'user', text: '请核算 SKU-DE-09 德国站毛利保本 ROAS，并校验包装尺寸门槛（暂缺高度与实重）。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h1-a08f' },
          { role: 'assistant', text: '已完成两组确定性核算校验：毛利核算已直出，包装维度因缺失高度与实重触发诚实弃权。', source: 'history', at: AT_2, attachments: [] },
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
                title: '德国站 SKU-DE-09 盈利与合规门槛双核',
                skuRef: 'SKU-DE-09',
                engineVersion: 'calc-engine-2.7.0',
                invocations: buildPassAndAbstainInvocations(),
              },
            },
          }],
        },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['补充包装高度与实重后重算'],
      }

    case 'a08e-compliance-gate':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '审核德站新款不锈钢保温壶五点文案，并在律衡复核前锁住导出。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h1-a08e' },
          { role: 'assistant', text: '已生成按行号定位的修订建议；在合规专家「律衡」复核完成前禁止导出或复制对外稿件。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: {
          state: 'read',
          results: [{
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
          }],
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
