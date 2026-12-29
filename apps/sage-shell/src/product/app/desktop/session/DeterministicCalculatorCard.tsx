import { useState, type ReactNode } from 'react'

import {
  executeDeterministicCalculator,
  type DeterministicCalculatorInvocation,
  type DeterministicCalculatorKind,
  type DimFreightOutputs,
  type ListingComplianceOutputs,
  type MarginRoasOutputs,
  type Procurement1688Outputs,
} from '../../../../domain/deterministic-calculators.js'
import type { DeterministicCalculatorCardDTO } from '../../../../domain/evo-contracts.js'
import { StatusDot } from '../ui/atelier-primitives.js'

const ABSTAIN_PLACEHOLDER_ROWS: Partial<Readonly<Record<DeterministicCalculatorKind, readonly string[]>>> = {
  first_leg_dimensional_freight: ['单箱材积重', '阶梯单价', '头程总运费'],
}

const CALCULATOR_TITLE: Readonly<Record<DeterministicCalculatorKind, string>> = {
  gross_margin_breakeven_roas: '毛利与保本 ROAS',
  first_leg_dimensional_freight: '头程材积重与阶梯运费',
  listing_compliance_threshold: 'Listing 硬性合规尺寸阈值',
  tiered_1688_procurement_quote: '1688 阶梯采购报价',
}

function heroMetricOf(invocation: DeterministicCalculatorInvocation): { readonly value: string; readonly label: string } {
  if (invocation.outputs === null) return { value: '—', label: '待补齐参数' }
  const unitL = invocation.unit_declarations.length_unit ?? ''
  switch (invocation.calculator_kind) {
    case 'gross_margin_breakeven_roas':
      return { value: `${(invocation.outputs as MarginRoasOutputs).gross_margin_pct}%`, label: '净毛利率' }
    case 'first_leg_dimensional_freight':
      return { value: `${invocation.currency} ${(invocation.outputs as DimFreightOutputs).total_freight_amount}`, label: '头程总运费' }
    case 'listing_compliance_threshold': {
      const o = invocation.outputs as ListingComplianceOutputs
      return { value: `${o.computed_length_plus_girth}${unitL ? ` ${unitL}` : ''}`, label: '围长合计' }
    }
    case 'tiered_1688_procurement_quote':
      return { value: `${invocation.currency} ${(invocation.outputs as Procurement1688Outputs).landed_unit_cost}`, label: '单件采购成本' }
  }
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

function FreightSupplementForm({
  invocation,
  skuLabel,
  onComputed,
  onSuggest,
}: {
  readonly invocation: DeterministicCalculatorInvocation
  readonly skuLabel: string
  readonly onComputed: (next: DeterministicCalculatorInvocation, prompt: string) => void
  readonly onSuggest?: ((text: string) => void) | undefined
}): ReactNode {
  const [length, setLength] = useState('')
  const [width, setWidth] = useState('')
  const [height, setHeight] = useState('')
  const [rate, setRate] = useState('')
  const [formErr, setFormErr] = useState<string | null>(null)
  const unitL = invocation.unit_declarations.length_unit ?? 'cm'
  const unitW = invocation.unit_declarations.weight_unit ?? 'kg'

  const handleRecalculate = (): void => {
    const l = length.trim()
    const w = width.trim()
    const h = height.trim()
    const r = rate.trim()
    if (!l || !w || !h || !r) {
      setFormErr('请填写外箱长、宽、高与阶梯单价。')
      return
    }
    const mergedInputs: Record<string, unknown> = {
      ...invocation.inputs,
      carton_length: l,
      carton_width: w,
      carton_height: h,
      rate_tiers: [{ min_weight: '0', max_weight: null, rate_per_unit_weight: r }],
    }
    const res = executeDeterministicCalculator(
      'first_leg_dimensional_freight',
      mergedInputs,
      { length_unit: invocation.unit_declarations.length_unit ?? 'cm', weight_unit: invocation.unit_declarations.weight_unit ?? 'kg' },
      invocation.currency,
    )
    if (!res.ok) {
      setFormErr('参数格式无效，请输入大于 0 的数字。')
      return
    }
    if (res.verdict === 'INDETERMINATE_MISSING_INPUT' || res.outputs === null) {
      setFormErr(`仍缺必填依据：${res.missingFields.join('、')}`)
      return
    }
    setFormErr(null)
    const out = res.outputs as DimFreightOutputs
    const next: DeterministicCalculatorInvocation = {
      ...invocation,
      inputs: mergedInputs,
      verdict: res.verdict,
      reason_code: res.reasonCode,
      missing_fields: [],
      outputs: res.outputs,
    }
    const prompt = `已补齐 ${skuLabel} 头程参数：外箱 ${l}×${w}×${h} ${unitL}，阶梯单价 ${invocation.currency} ${r}/${unitW}，重算头程总运费 ${invocation.currency} ${out.total_freight_amount}（总计费重 ${out.total_chargeable_weight} ${unitW}）。请据此更新利润表。`
    onComputed(next, prompt)
    if (onSuggest !== undefined) onSuggest(prompt)
  }

  const fields = [
    [`外箱长 (${unitL})`, length, setLength, '如 60'],
    [`外箱宽 (${unitL})`, width, setWidth, '如 40'],
    [`外箱高 (${unitL})`, height, setHeight, '如 35'],
    [`阶梯单价 (${invocation.currency}/${unitW})`, rate, setRate, '如 2.40'],
  ] as const

  return (
    <div className="det-calc-supplement-s3" role="form" aria-label="原位补齐头程参数">
      <div className="det-calc-supplement-grid">
        {fields.map(([label, val, setVal, ph]) => (
          <label key={label} className="det-calc-field">
            <span>{label}</span>
            <input value={val} inputMode="decimal" placeholder={ph} onChange={(e) => setVal(e.currentTarget.value)} />
          </label>
        ))}
      </div>
      {formErr !== null ? <p className="control-note" role="alert">{formErr}</p> : null}
      <div className="control-actions">
        <button type="button" className="primary-button" onClick={handleRecalculate}>
          重算头程运费
        </button>
      </div>
    </div>
  )
}

export interface DeterministicCalculatorCardProps {
  readonly card: DeterministicCalculatorCardDTO
  readonly inStage?: boolean | undefined
  readonly onSuggest?: (text: string) => void
}

export function DeterministicCalculatorCard({ card, inStage, onSuggest }: DeterministicCalculatorCardProps): ReactNode {
  const [actionNote, setActionNote] = useState<string | null>(null)
  const [openForms, setOpenForms] = useState<ReadonlySet<string>>(() => new Set())
  const [overrides, setOverrides] = useState<Readonly<Record<string, DeterministicCalculatorInvocation>>>({})

  const invocations = card.invocations.map((item) => overrides[item.invocation_id] ?? item)
  const decidedCount = invocations.filter((item) => item.verdict !== 'INDETERMINATE_MISSING_INPUT').length
  const abstainList = invocations.filter((item) => item.verdict === 'INDETERMINATE_MISSING_INPUT')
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
  const toggleForm = (invocationId: string): void => {
    setOpenForms((prev) => {
      const next = new Set(prev)
      if (next.has(invocationId)) next.delete(invocationId)
      else next.add(invocationId)
      return next
    })
  }

  return (
    <section
      className="det-calc-card sage-chat-card-l1"
      data-node-kind="deterministic-calculator"
      data-in-stage={inStage ? 'true' : undefined}
      aria-label={card.title ?? '会话确定性业务核算卡'}
    >
      <header className="det-calc-head">
        <span className="det-calc-title">
          <StatusDot tone={abstainList.length > 0 ? 'warning' : 'success'} />
          <strong>确定性核算引擎直出 · 零模型心算误差</strong>
        </span>
        <span className="det-calc-meta">{metaParts.join(' · ')}</span>
      </header>

      <div className="det-calc-grid">
        {invocations.map((invocation) => {
          const abstain = invocation.verdict === 'INDETERMINATE_MISSING_INPUT'
          const badgeTone = invocation.verdict === 'PASS' ? 'success' : abstain ? 'warning' : 'danger'
          const badgeText = invocation.verdict === 'PASS' ? '已核算' : abstain ? '缺失弃权' : '未达标'
          const rows = outputRowsOf(invocation)
          const hero = heroMetricOf(invocation)
          const canSupplementFreight = abstain && invocation.calculator_kind === 'first_leg_dimensional_freight'
          const formExpanded = openForms.has(invocation.invocation_id)
          return (
            <div
              key={invocation.invocation_id}
              className="det-calc-item"
              data-calc-kind={invocation.calculator_kind}
              data-calc-verdict={invocation.verdict}
            >
              <div className="det-calc-item-head">
                <span className="det-calc-title">
                  {abstain ? <StatusDot tone="warning" /> : null}
                  <strong>{CALCULATOR_TITLE[invocation.calculator_kind]}</strong>
                </span>
                <span className="sage-tone-badge" data-tone={badgeTone}>{badgeText}</span>
              </div>

              <div className="det-calc-hero">
                <span className="det-calc-hero-val ds1-num">{hero.value}</span>
                <span className="det-calc-label">{hero.label}</span>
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
                    {canSupplementFreight ? (
                      <div className="control-actions">
                        <button
                          type="button"
                          className="text-button"
                          aria-expanded={formExpanded}
                          onClick={() => toggleForm(invocation.invocation_id)}
                        >
                          {formExpanded ? '收起补参表单' : '原位补齐参数'}
                        </button>
                      </div>
                    ) : null}
                  </div>
                  {canSupplementFreight && formExpanded ? (
                    <FreightSupplementForm
                      invocation={invocation}
                      skuLabel={skuLabel}
                      onSuggest={onSuggest}
                      onComputed={(next, prompt) => {
                        setOverrides((prev) => ({ ...prev, [invocation.invocation_id]: next }))
                        toggleForm(invocation.invocation_id)
                        setActionNote(onSuggest !== undefined
                          ? '已重算头程运费并回填至输入框。'
                          : `已重算头程运费：${prompt}`)
                      }}
                    />
                  ) : null}
                  {(ABSTAIN_PLACEHOLDER_ROWS[invocation.calculator_kind] ?? []).length > 0 ? (
                    <dl className="det-calc-rows det-calc-abstain-rows">
                      {ABSTAIN_PLACEHOLDER_ROWS[invocation.calculator_kind]!.map((label) => (
                        <div key={label} className="det-calc-row">
                          <dt className="det-calc-label">{label}</dt>
                          <dd className="det-calc-value det-calc-value-missing">—</dd>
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
          onClick={() => {
            const freightAbstains = abstainList.filter((item) => item.calculator_kind === 'first_leg_dimensional_freight')
            if (freightAbstains.length > 0) {
              setOpenForms((prev) => {
                const next = new Set(prev)
                for (const item of freightAbstains) next.add(item.invocation_id)
                return next
              })
            }
            triggerAction(
              '补充头程必填依据',
              `请协助补充 ${skuLabel} 的头程外箱长宽高（cm）与起运港渠道阶梯报价，完成后重算头程材积重与总运费。`,
            )
          }}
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
