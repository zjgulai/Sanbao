/**
 * A22: Governed Deterministic Cross-Border Commerce Operators (Main-owned Execution Service).
 *
 * Implements any2skill Ch4/Ch5 deterministic calculation discipline: financial margin, volumetric
 * freight, 1688 landed cost, and EU/US regulatory keyword checks execute in integer-cent / basis-point
 * arithmetic on the main process instead of relying on LLM mental math or renderer-only helpers.
 */

import {
  decimalFromBigInt, divAndQuantizeScaled, formatScaledDecimal, mulScaled,
  parseExactDecimal, quantizeScaled,
} from '../../base/exact-decimal.js'
import { stripNoisyDecimalString, stripNoisyIntegerValue } from './deterministic-calculator-service.js'

type DecimalInput = number | string

export type CommerceOperatorName =
  | 'commerce_margin_calc'
  | 'commerce_freight_calc'
  | 'commerce_1688_sourcing_calc'
  | 'commerce_compliance_check'

export type CommerceOperatorCall =
  | {
    readonly operator: 'commerce_margin_calc'
    readonly salePriceUsd: DecimalInput
    readonly unitCostCny: DecimalInput
    readonly firstLegFreightUsd?: DecimalInput
    readonly fbaFeeUsd?: DecimalInput
    readonly platformReferralRate?: DecimalInput
    readonly adAcosRate?: DecimalInput
    readonly returnAllowanceRate?: DecimalInput
    readonly fxUsdToCny?: DecimalInput
  }
  | {
    readonly operator: 'commerce_freight_calc'
    readonly actualWeightKg: DecimalInput
    readonly lengthCm: DecimalInput
    readonly widthCm: DecimalInput
    readonly heightCm: DecimalInput
    readonly airRateCnyPerKg?: DecimalInput
    readonly seaRateCnyPerKg?: DecimalInput
    readonly fxUsdToCny?: DecimalInput
  }
  | {
    readonly operator: 'commerce_1688_sourcing_calc'
    readonly unitPriceCny: DecimalInput
    readonly moqUnits: DecimalInput
    readonly domesticShippingCny?: DecimalInput
    readonly packagingPerUnitCny?: DecimalInput
    readonly fxUsdToCny?: DecimalInput
  }
  | {
    readonly operator: 'commerce_compliance_check'
    readonly market: 'US' | 'DE' | 'EU' | 'UK' | 'JP'
    readonly category?: string
    readonly listingText: string
  }

export interface CommerceOperatorSuccess {
  readonly ok: true
  readonly operator: CommerceOperatorName
  readonly metrics: Readonly<Record<string, number | string | boolean | null>>
  readonly verdict: string
  readonly warnings: readonly string[]
}

export interface CommerceOperatorIndeterminate {
  readonly ok: true
  readonly operator: CommerceOperatorName
  readonly verdict: 'INDETERMINATE_MISSING_INPUT'
  readonly reason_code: 'NEED_INPUT'
  readonly missing_fields: readonly string[]
  readonly outputs: null
  readonly metrics: null
  readonly warnings: readonly string[]
}

export type CommerceOperatorOutcome =
  | CommerceOperatorSuccess
  | CommerceOperatorIndeterminate
  | { readonly ok: false; readonly code: 'invalid-operator-input'; readonly message: string }

export function isCommerceOperatorIndeterminate(
  outcome: CommerceOperatorOutcome,
): outcome is CommerceOperatorIndeterminate {
  return outcome.ok && outcome.verdict === 'INDETERMINATE_MISSING_INPUT'
}

const MARGIN_REQUIRED_INPUTS = [
  'salePriceUsd',
  'unitCostCny',
  'fxUsdToCny',
  'firstLegFreightUsd',
  'fbaFeeUsd',
  'platformReferralRate',
  'returnAllowanceRate',
  'adAcosRate',
] as const

const FREIGHT_REQUIRED_INPUTS = [
  'actualWeightKg',
  'lengthCm',
  'widthCm',
  'heightCm',
  'fxUsdToCny',
] as const

const SOURCING_REQUIRED_INPUTS = [
  'unitPriceCny',
  'moqUnits',
  'fxUsdToCny',
] as const

function isMissingInput(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '')
}

function sanitizeDecimalField(
  value: unknown,
  options: Parameters<typeof stripNoisyDecimalString>[1] = {},
): DecimalInput | undefined {
  return stripNoisyDecimalString(value, options) as DecimalInput | undefined
}

function omitUndefinedFields<T extends object>(
  call: T,
  sanitizedEntries: Readonly<Record<string, DecimalInput | undefined>>,
): T {
  const out = { ...call } as Record<string, unknown>
  for (const [key, value] of Object.entries(sanitizedEntries)) {
    if (value === undefined) delete out[key]
    else out[key] = value
  }
  return out as T
}

function sanitizeNumericOperatorCall(
  call: Exclude<CommerceOperatorCall, { operator: 'commerce_compliance_check' }>,
): Exclude<CommerceOperatorCall, { operator: 'commerce_compliance_check' }> {
  if (call.operator === 'commerce_margin_calc') {
    return omitUndefinedFields(call, {
      salePriceUsd: sanitizeDecimalField(call.salePriceUsd, { allowCurrency: true, expectedCurrency: 'USD' }),
      unitCostCny: sanitizeDecimalField(call.unitCostCny, { allowCurrency: true, expectedCurrency: 'CNY' }),
      firstLegFreightUsd: sanitizeDecimalField(call.firstLegFreightUsd, { allowCurrency: true, expectedCurrency: 'USD' }),
      fbaFeeUsd: sanitizeDecimalField(call.fbaFeeUsd, { allowCurrency: true, expectedCurrency: 'USD' }),
      platformReferralRate: sanitizeDecimalField(call.platformReferralRate),
      adAcosRate: sanitizeDecimalField(call.adAcosRate),
      returnAllowanceRate: sanitizeDecimalField(call.returnAllowanceRate),
      fxUsdToCny: sanitizeDecimalField(call.fxUsdToCny),
    })
  }
  if (call.operator === 'commerce_freight_calc') {
    return omitUndefinedFields(call, {
      actualWeightKg: sanitizeDecimalField(call.actualWeightKg, { unitKind: 'weight', allowedUnits: ['kg'] }),
      lengthCm: sanitizeDecimalField(call.lengthCm, { unitKind: 'length', allowedUnits: ['cm'] }),
      widthCm: sanitizeDecimalField(call.widthCm, { unitKind: 'length', allowedUnits: ['cm'] }),
      heightCm: sanitizeDecimalField(call.heightCm, { unitKind: 'length', allowedUnits: ['cm'] }),
      airRateCnyPerKg: sanitizeDecimalField(call.airRateCnyPerKg, {
        allowCurrency: true,
        expectedCurrency: 'CNY',
        unitKind: 'rate-weight',
        allowedUnits: ['kg'],
      }),
      seaRateCnyPerKg: sanitizeDecimalField(call.seaRateCnyPerKg, {
        allowCurrency: true,
        expectedCurrency: 'CNY',
        unitKind: 'rate-weight',
        allowedUnits: ['kg'],
      }),
      fxUsdToCny: sanitizeDecimalField(call.fxUsdToCny),
    })
  }
  return omitUndefinedFields(call, {
    unitPriceCny: sanitizeDecimalField(call.unitPriceCny, { allowCurrency: true, expectedCurrency: 'CNY' }),
    moqUnits: stripNoisyIntegerValue(call.moqUnits) as DecimalInput | undefined,
    domesticShippingCny: sanitizeDecimalField(call.domesticShippingCny, { allowCurrency: true, expectedCurrency: 'CNY' }),
    packagingPerUnitCny: sanitizeDecimalField(call.packagingPerUnitCny, { allowCurrency: true, expectedCurrency: 'CNY' }),
    fxUsdToCny: sanitizeDecimalField(call.fxUsdToCny),
  })
}

function indeterminateOutcome(
  operator: CommerceOperatorName,
  missingFields: readonly string[],
): CommerceOperatorIndeterminate {
  return {
    ok: true,
    operator,
    verdict: 'INDETERMINATE_MISSING_INPUT',
    reason_code: 'NEED_INPUT',
    missing_fields: missingFields,
    outputs: null,
    metrics: null,
    warnings: [],
  }
}

function decimal(value: DecimalInput | undefined, requirePositive = false): bigint {
  const parsed = parseExactDecimal(typeof value === 'number' ? String(value) : value, { requirePositive })
  if (!parsed) throw new RangeError('请提供有效的十进制参数和正数汇率，最多保留六位小数。')
  return parsed.scaled
}

// Only the legacy response DTO uses numbers. Reject values that lose a cent in transit.
function metric(value: bigint): number {
  const rounded = formatScaledDecimal(value, 2)
  const result = Number(rounded)
  if (parseExactDecimal(String(result), { allowNegative: true })?.scaled !== quantizeScaled(value, 2)) {
    throw new RangeError('核算结果超出可显示范围。')
  }
  return result
}

const PROHIBITED_CLAIMS: readonly { readonly pattern: RegExp; readonly label: string }[] = [
  { pattern: /\b100%\s*(?:cure|guaranteed|safe|natural)\b|包治|100%安全|绝对无毒|国家级|最高级/iu, label: '绝对化或医疗夸大宣称' },
  { pattern: /\bFDA\s*approved\b/iu, label: '未经核实的 FDA Approved 宣称（消费品通常仅限 FDA Registered/Listed）' },
  { pattern: /免费保修终身|\blifetime\s+free\s+replacement\b/iu, label: '无条件终身免费换新承诺风险' },
]

const MARKET_REG_HINTS: Readonly<Record<'US' | 'DE' | 'EU' | 'UK' | 'JP', readonly string[]>> = {
  US: ['FCC / UL 安规（带电类）', 'CPC 儿童产品证书（母婴玩具类）'],
  DE: ['LUCID 德国包装法（EPR）', 'WEEE 电子电气回收注册', 'CE 符合性声明'],
  EU: ['CE 标志与欧盟授权代表（欧代）', 'REACH 化学品限值与电池法碳足迹声明'],
  UK: ['UKCA / CE 标志与英代信息', '英国包装 EPR 申报'],
  JP: ['PSE 圆形/菱形电气安全认证', 'TELEC 无线电认证（蓝牙/Wi-Fi 类）'],
}

export const COMMERCE_GOVERNED_TOOL_SCHEMAS = [
  { name: 'commerce_margin_calc', description: '确定性核算跨境单品净利、净利率、ROI 与盈亏平衡 ROAS（分位精度）' },
  { name: 'commerce_freight_calc', description: '确定性核算材积重（L×W×H/6000）、计费重与空运/海运头程单件折算成本' },
  { name: 'commerce_1688_sourcing_calc', description: '确定性核算 1688 采购起订量（MOQ）含国内运费与包材的到仓总成本与单件美元成本' },
  { name: 'commerce_compliance_check', description: '扫描目标站点违禁绝对化宣称并列出必查认证清单' },
] as const

export function executeCommerceOperatorCall(call: CommerceOperatorCall): CommerceOperatorOutcome {
  if (call.operator !== 'commerce_compliance_check') {
    const sanitized = sanitizeNumericOperatorCall(call)
    // Validate every supplied value even when abstaining so malformed input never sneaks past as "just missing".
    try {
      if (!isMissingInput(sanitized.fxUsdToCny)) decimal(sanitized.fxUsdToCny, true)
      if (sanitized.operator === 'commerce_margin_calc') {
        if (!isMissingInput(sanitized.salePriceUsd)) decimal(sanitized.salePriceUsd, true)
        if (!isMissingInput(sanitized.unitCostCny)) decimal(sanitized.unitCostCny)
        for (const field of ['firstLegFreightUsd', 'fbaFeeUsd', 'platformReferralRate', 'returnAllowanceRate', 'adAcosRate'] as const) {
          if (!isMissingInput(sanitized[field])) decimal(sanitized[field])
        }
        const missing = MARGIN_REQUIRED_INPUTS.filter((field) => isMissingInput(sanitized[field]))
        if (missing.length > 0) return indeterminateOutcome(sanitized.operator, missing)
      } else if (sanitized.operator === 'commerce_freight_calc') {
        for (const field of ['actualWeightKg', 'lengthCm', 'widthCm', 'heightCm'] as const) {
          if (!isMissingInput(sanitized[field])) decimal(sanitized[field], true)
        }
        for (const field of ['airRateCnyPerKg', 'seaRateCnyPerKg'] as const) {
          if (!isMissingInput(sanitized[field])) decimal(sanitized[field])
        }
        const missing = FREIGHT_REQUIRED_INPUTS.filter((field) => isMissingInput(sanitized[field]))
        if (missing.length > 0) return indeterminateOutcome(sanitized.operator, missing)
      } else {
        if (!isMissingInput(sanitized.unitPriceCny)) decimal(sanitized.unitPriceCny, true)
        if (!isMissingInput(sanitized.moqUnits)) {
          const qty = decimal(sanitized.moqUnits, true)
          if (qty !== quantizeScaled(qty, 0) || qty > decimalFromBigInt(BigInt(Number.MAX_SAFE_INTEGER))) {
            throw new RangeError('MOQ 必须为安全范围内的正整数。')
          }
        }
        for (const field of ['domesticShippingCny', 'packagingPerUnitCny'] as const) {
          if (!isMissingInput(sanitized[field])) decimal(sanitized[field])
        }
        const missing = SOURCING_REQUIRED_INPUTS.filter((field) => isMissingInput(sanitized[field]))
        if (missing.length > 0) return indeterminateOutcome(sanitized.operator, missing)
      }
      return calculate(sanitized, decimal(sanitized.fxUsdToCny, true))
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      return { ok: false, code: 'invalid-operator-input', message: error.message }
    }
  }

  if (call.listingText.trim() === '') {
    return { ok: false, code: 'invalid-operator-input', message: '待审查的 Listing 文本不能为空。' }
  }
  const hits = PROHIBITED_CLAIMS.filter((rule) => rule.pattern.test(call.listingText)).map((r) => r.label)
  const requiredDocs = MARKET_REG_HINTS[call.market] ?? []
  return {
    ok: true,
    operator: call.operator,
    metrics: {
      market: call.market,
      violationCount: hits.length,
      compliant: hits.length === 0,
    },
    verdict: hits.length === 0 ? `${call.market} 站点文案未命中高危违禁词` : `命中 ${String(hits.length)} 类高危合规风险`,
    warnings: [...hits, ...requiredDocs.map((d) => `必查资质：${d}`)],
  }
}

function calculate(call: Exclude<CommerceOperatorCall, { operator: 'commerce_compliance_check' }>, fx: bigint): CommerceOperatorSuccess {
  if (call.operator === 'commerce_margin_calc') {
    const sale = decimal(call.salePriceUsd, true)
    const cost = decimal(call.unitCostCny)
    const freight = decimal(call.firstLegFreightUsd)
    const fba = decimal(call.fbaFeeUsd)
    const referral = decimal(call.platformReferralRate)
    const returns = decimal(call.returnAllowanceRate)
    const ads = decimal(call.adAcosRate)
    // Keep the FX denominator until the final division, including for ROAS and ROI.
    const investedCny = cost + mulScaled(freight, fx)
    const preAdCny = mulScaled(sale - fba - mulScaled(sale, referral + returns), fx) - investedCny
    const net = divAndQuantizeScaled(preAdCny - mulScaled(mulScaled(sale, ads), fx), fx, 2)
    const margin = divAndQuantizeScaled(net * 100n, sale, 2)
    const roi = investedCny > 0n ? divAndQuantizeScaled(mulScaled(net, fx) * 100n, investedCny, 2) : 0n
    const warnings: string[] = []
    if (margin < decimalFromBigInt(10n)) warnings.push('净利率低于 10% 安全红线，抗广告波动能力弱')
    if (net <= 0n) warnings.push('当前参数下处于亏损状态，建议重新核定售价或头程方案')
    const feasibleBreakEvenRoas = preAdCny > 0n
    return {
      ok: true, operator: call.operator,
      metrics: {
        salePriceUsd: metric(sale), cogsUsd: metric(divAndQuantizeScaled(cost, fx, 2)),
        netProfitUsd: metric(net), netMarginPct: metric(margin), unitRoiPct: metric(roi),
        breakEvenRoas: feasibleBreakEvenRoas ? metric(divAndQuantizeScaled(mulScaled(sale, fx), preAdCny, 2)) : null,
        hasFeasibleBreakEvenRoas: feasibleBreakEvenRoas,
      },
      verdict: margin >= decimalFromBigInt(15n) ? '利润健康' : margin >= decimalFromBigInt(8n) ? '利润偏薄' : '高危亏损预警',
      warnings,
    }
  }
  if (call.operator === 'commerce_freight_calc') {
    const actual = decimal(call.actualWeightKg, true)
    const volume = mulScaled(mulScaled(decimal(call.lengthCm, true), decimal(call.widthCm, true)), decimal(call.heightCm, true))
    const volumetric = divAndQuantizeScaled(volume, decimalFromBigInt(6000n), 2)
    const chargeable = volumetric > actual ? volumetric : quantizeScaled(actual, 2)
    const freight = (rate: DecimalInput) => metric(divAndQuantizeScaled(quantizeScaled(mulScaled(chargeable, decimal(rate)), 2), fx, 2))
    return {
      ok: true, operator: call.operator,
      metrics: {
        actualWeightKg: metric(actual), volumetricKg: metric(volumetric), chargeableKg: metric(chargeable),
        airFreightUsd: freight(call.airRateCnyPerKg ?? 42), seaFreightUsd: freight(call.seaRateCnyPerKg ?? 11),
      },
      verdict: volumetric > actual ? '按材积重计费' : '按实重计费',
      warnings: volumetric * 10n > actual * 13n
        ? [`材积重（${formatScaledDecimal(volumetric, 2)}kg）显著高于实重（${String(call.actualWeightKg)}kg），建议优化彩盒尺寸抛重`]
        : [],
    }
  }
  const qty = decimal(call.moqUnits, true)
  if (qty !== quantizeScaled(qty, 0) || qty > decimalFromBigInt(BigInt(Number.MAX_SAFE_INTEGER))) {
    throw new RangeError('MOQ 必须为安全范围内的正整数。')
  }
  const price = decimal(call.unitPriceCny, true) + decimal(call.packagingPerUnitCny ?? 0)
  const batch = quantizeScaled(mulScaled(price, qty) + decimal(call.domesticShippingCny ?? 0), 2)
  const unit = divAndQuantizeScaled(batch, qty, 2)
  return {
    ok: true, operator: call.operator,
    metrics: {
      moqUnits: metric(qty), totalBatchCny: metric(batch), landedUnitCny: metric(unit),
      landedUnitUsd: metric(divAndQuantizeScaled(unit, fx, 2)),
    },
    verdict: `MOQ ${formatScaledDecimal(qty, 0)} 件首批资金占用 ¥${formatScaledDecimal(batch, 2)}`,
    warnings: [],
  }
}
