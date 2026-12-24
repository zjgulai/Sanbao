import { useState, type ReactNode } from 'react'

import type {
  DeterministicCalculatorKind,
  DeterministicCalculatorInvocation,
  DimFreightOutputs,
  ListingComplianceOutputs,
  MarginRoasOutputs,
  Procurement1688Outputs,
} from '../../../../domain/deterministic-calculators.js'
import type { DeterministicCalculatorCardDTO } from '../../../../domain/evo-contracts.js'

const ABSTAIN_PLACEHOLDER_ROWS: Partial<Readonly<Record<DeterministicCalculatorKind, readonly string[]>>> = {
  first_leg_dimensional_freight: ['单箱材积重', '阶梯单价', '头程总运费'],
}

const CALCULATOR_TITLE: Readonly<Record<DeterministicCalculatorKind, string>> = {
  gross_margin_breakeven_roas: '毛利与保本 ROAS',
  first_leg_dimensional_freight: '头程材积重与阶梯运费',
  listing_compliance_threshold: 'Listing 硬性合规尺寸阈值',
  tiered_1688_procurement_quote: '1688 阶梯采购报价',
}

function outputRowsOf(invocation: DeterministicCalculatorInvocation): readonly { readonly label: string; readonly value: string }[] {
  if (invocation.outputs === null) return []
  const unitW = invocation.unit_declarations.weight_unit ?? ''
  const unitL = invocation.unit_declarations.length_unit ?? ''
  switch (invocation.calculator_kind) {
    case 'gross_margin_breakeven_roas': {
      const o = invocation.outputs as MarginRoasOutputs
      return [
        { label: '广告前净毛利', value: `${invocation.currency} ${o.gross_profit_before_ad}` },
        { label: '净毛利率', value: `${o.gross_margin_pct}%` },
        { label: '保本 ROAS', value: o.breakeven_roas },
        { label: '是否达目标毛利', value: o.meets_target_margin ? '达标' : '未达目标' },
      ]
    }
    case 'first_leg_dimensional_freight': {
      const o = invocation.outputs as DimFreightOutputs
      return [
        { label: '单箱材积重', value: `${o.dimensional_weight_per_carton}${unitW ? ` ${unitW}` : ''}` },
        { label: '单箱计费重', value: `${o.chargeable_weight_per_carton}${unitW ? ` ${unitW}` : ''}` },
        { label: '总计费重', value: `${o.total_chargeable_weight}${unitW ? ` ${unitW}` : ''}` },
        { label: '阶梯单价', value: `${invocation.currency} ${o.applied_rate_per_unit}` },
        { label: '头程总运费', value: `${invocation.currency} ${o.total_freight_amount}` },
      ]
    }
    case 'listing_compliance_threshold': {
      const o = invocation.outputs as ListingComplianceOutputs
      return [
        { label: '围长合计（长 + 2宽 + 2高）', value: `${o.computed_length_plus_girth}${unitL ? ` ${unitL}` : ''}` },
        { label: '最长边核验', value: o.breached_rules.includes('MAX_LONGEST_SIDE_EXCEEDED') ? '超限' : '合规' },
        { label: '围长核验', value: o.breached_rules.includes('MAX_LENGTH_PLUS_GIRTH_EXCEEDED') ? '超限' : '合规' },
        { label: '重量核验', value: o.weight_exceeded ? '超限' : '合规' },
        { label: '标题字符核验', value: o.title_length_exceeded ? '超限' : '合规' },
        ...(o.breached_rules.length > 0 ? [{ label: '触发阈值项', value: o.breached_rules.join('、') }] : []),
      ]
    }
    case 'tiered_1688_procurement_quote': {
      const o = invocation.outputs as Procurement1688Outputs
      return [
        { label: '最小起订量核验', value: o.moq_satisfied ? '已满足 MOQ' : '未满足 MOQ' },
        { label: '阶梯出厂单价', value: `${invocation.currency} ${o.applied_unit_price}` },
        { label: '货款小计', value: `${invocation.currency} ${o.subtotal_amount}` },
        { label: '含杂费总报价', value: `${invocation.currency} ${o.total_quote_amount}` },
        { label: '单件采购成本', value: `${invocation.currency} ${o.landed_unit_cost}` },
      ]
    }
  }
}

export interface DeterministicCalculatorCardProps {
  readonly card: DeterministicCalculatorCardDTO
  readonly onSuggest?: (text: string) => void
}

export function DeterministicCalculatorCard({ card, onSuggest }: DeterministicCalculatorCardProps): ReactNode {
  const [actionNote, setActionNote] = useState<string | null>(null)
  const decidedCount = card.invocations.filter((item) => item.verdict !== 'INDETERMINATE_MISSING_INPUT').length
  const abstainList = card.invocations.filter((item) => item.verdict === 'INDETERMINATE_MISSING_INPUT')
  const metaParts = [
    card.engineVersion ?? '128-bit decimal',
    ...(card.skuRef === undefined ? [] : [card.skuRef]),
    `${String(decidedCount)} 项已直出`,
    ...(abstainList.length > 0 ? [`${String(abstainList.length)} 项缺参弃权`] : []),
  ]
  const skuLabel = card.skuRef ?? '当前商品'
  const triggerAction = (label: string, prompt: string): void => {
    if (onSuggest !== undefined) {
      onSuggest(prompt)
      setActionNote(`已将「${label}」指令填入输入框。`)
    } else {
      setActionNote(`已生成「${label}」指令摘要：${prompt}`)
    }
  }

  return (
    <section
      className="det-calc-card sage-chat-card-l1"
      data-node-kind="deterministic-calculator"
      aria-label={card.title ?? '会话确定性业务核算卡'}
    >
      <header className="det-calc-head">
        <span className="det-calc-title">
          <span className="det-calc-dot" aria-hidden="true" />
          <strong>确定性核算引擎直出 · 零模型心算误差</strong>
        </span>
        <span className="det-calc-meta">{metaParts.join(' · ')}</span>
      </header>

      <div className="det-calc-grid">
        {card.invocations.map((invocation) => {
          const abstain = invocation.verdict === 'INDETERMINATE_MISSING_INPUT'
          const badgeTone = invocation.verdict === 'PASS' ? 'success' : abstain ? 'warning' : 'danger'
          const badgeText = invocation.verdict === 'PASS' ? '已核算' : abstain ? '缺失弃权' : '未达标'
          const rows = outputRowsOf(invocation)
          return (
            <div
              key={invocation.invocation_id}
              className="det-calc-item"
              data-calc-kind={invocation.calculator_kind}
              data-calc-verdict={invocation.verdict}
            >
              <div className="det-calc-item-head">
                <strong>{CALCULATOR_TITLE[invocation.calculator_kind]}</strong>
                <span className="sage-tone-badge" data-tone={badgeTone}>{badgeText}</span>
              </div>

              {abstain ? (
                <>
                  <div className="det-calc-abstain" role="note">
                    <div className="det-calc-abstain-head">
                      <strong>无法计算 · 缺少必填依据（不编造默认估算值）</strong>
                      <span className="det-calc-version">{`公式版本：${invocation.formula_version}`}</span>
                    </div>
                    <p className="det-calc-abstain-list">
                      {`缺失必填字段：${invocation.missing_fields.join('、')}`}
                    </p>
                  </div>
                  {(ABSTAIN_PLACEHOLDER_ROWS[invocation.calculator_kind] ?? []).length > 0 ? (
                    <dl className="det-calc-rows det-calc-abstain-rows">
                      {ABSTAIN_PLACEHOLDER_ROWS[invocation.calculator_kind]!.map((label) => (
                        <div key={label} className="det-calc-row">
                          <dt className="det-calc-label">{label}</dt>
                          <dd className="det-calc-value det-calc-value-missing">-</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </>
              ) : (
                <>
                  <dl className="det-calc-rows">
                    {rows.map((row) => (
                      <div key={row.label} className="det-calc-row">
                        <dt className="det-calc-label">{row.label}</dt>
                        <dd className="det-calc-value">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="det-calc-version">{`公式版本：${invocation.formula_version}`}</div>
                </>
              )}
            </div>
          )
        })}
      </div>

      <footer className="det-calc-actions" aria-label="核算后续动作">
        <button
          type="button"
          className="text-button"
          onClick={() => triggerAction(
            '补充头程必填依据',
            `请协助补充 ${skuLabel} 的头程外箱长宽高（cm）与起运港渠道阶梯报价，完成后重算头程材积重与总运费。`,
          )}
        >
          补充头程必填依据
        </button>
        <button
          type="button"
          className="primary-button"
          onClick={() => triggerAction(
            '生成完整利润表',
            `请基于 ${skuLabel} 的确定性核算结果与已补齐参数生成完整单件利润表与保本 ROAS 明细。`,
          )}
        >
          生成完整利润表
        </button>
      </footer>
      {actionNote !== null ? <p className="det-calc-action-note control-note" role="status">{actionNote}</p> : null}
    </section>
  )
}
