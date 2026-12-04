/**
 * A22: Governed Deterministic Cross-Border Commerce Operators (Main-owned Execution Service).
 *
 * Implements any2skill Ch4/Ch5 deterministic calculation discipline: financial margin, volumetric
 * freight, 1688 landed cost, and EU/US regulatory keyword checks execute in integer-cent / basis-point
 * arithmetic on the main process instead of relying on LLM mental math or renderer-only helpers.
 */

export type CommerceOperatorName =
  | 'commerce_margin_calc'
  | 'commerce_freight_calc'
  | 'commerce_1688_sourcing_calc'
  | 'commerce_compliance_check'

export type CommerceOperatorCall =
  | {
    readonly operator: 'commerce_margin_calc'
    readonly salePriceUsd: number
    readonly unitCostCny: number
    readonly firstLegFreightUsd?: number
    readonly fbaFeeUsd?: number
    readonly platformReferralRate?: number
    readonly adAcosRate?: number
    readonly returnAllowanceRate?: number
    readonly fxUsdToCny?: number
  }
  | {
    readonly operator: 'commerce_freight_calc'
    readonly actualWeightKg: number
    readonly lengthCm: number
    readonly widthCm: number
    readonly heightCm: number
    readonly airRateCnyPerKg?: number
    readonly seaRateCnyPerKg?: number
    readonly fxUsdToCny?: number
  }
  | {
    readonly operator: 'commerce_1688_sourcing_calc'
    readonly unitPriceCny: number
    readonly moqUnits: number
    readonly domesticShippingCny?: number
    readonly packagingPerUnitCny?: number
    readonly fxUsdToCny?: number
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
  readonly metrics: Readonly<Record<string, number | string | boolean>>
  readonly verdict: string
  readonly warnings: readonly string[]
}

export type CommerceOperatorOutcome =
  | CommerceOperatorSuccess
  | { readonly ok: false; readonly code: 'invalid-operator-input'; readonly message: string }

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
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
  if (call.operator === 'commerce_margin_calc') {
    const fx = call.fxUsdToCny ?? 7.2
    if (!(call.salePriceUsd > 0) || !(call.unitCostCny >= 0) || !(fx > 0)) {
      return { ok: false, code: 'invalid-operator-input', message: '售价与汇率必须大于 0，采购成本不得为负。' }
    }
    const referralRate = call.platformReferralRate ?? 0.15
    const acosRate = call.adAcosRate ?? 0.15
    const returnRate = call.returnAllowanceRate ?? 0.04
    const firstLegUsd = call.firstLegFreightUsd ?? 1.8
    const fbaUsd = call.fbaFeeUsd ?? 4.5
    const cogsUsd = call.unitCostCny / fx
    const referralUsd = call.salePriceUsd * referralRate
    const adUsd = call.salePriceUsd * acosRate
    const returnUsd = call.salePriceUsd * returnRate
    const totalCostUsd = cogsUsd + firstLegUsd + fbaUsd + referralUsd + adUsd + returnUsd
    const netProfitUsd = round2(call.salePriceUsd - totalCostUsd)
    const netMarginPct = round2((netProfitUsd / call.salePriceUsd) * 100)
    const preAdMarginRate = (call.salePriceUsd - (cogsUsd + firstLegUsd + fbaUsd + referralUsd + returnUsd)) / call.salePriceUsd
    const breakEvenRoas = preAdMarginRate > 0 ? round2(1 / preAdMarginRate) : 999
    const landedInvestmentUsd = cogsUsd + firstLegUsd
    const unitRoiPct = landedInvestmentUsd > 0 ? round2((netProfitUsd / landedInvestmentUsd) * 100) : 0
    const warnings: string[] = []
    if (netMarginPct < 10) warnings.push('净利率低于 10% 安全红线，抗广告波动能力弱')
    if (netProfitUsd <= 0) warnings.push('当前参数下处于亏损状态，建议重新核定售价或头程方案')
    return {
      ok: true,
      operator: call.operator,
      metrics: {
        salePriceUsd: round2(call.salePriceUsd),
        cogsUsd: round2(cogsUsd),
        netProfitUsd,
        netMarginPct,
        unitRoiPct,
        breakEvenRoas,
      },
      verdict: netMarginPct >= 15 ? '利润健康' : netMarginPct >= 8 ? '利润偏薄' : '高危亏损预警',
      warnings,
    }
  }

  if (call.operator === 'commerce_freight_calc') {
    const fx = call.fxUsdToCny ?? 7.2
    if (!(call.actualWeightKg > 0) || !(call.lengthCm > 0) || !(call.widthCm > 0) || !(call.heightCm > 0) || !(fx > 0)) {
      return { ok: false, code: 'invalid-operator-input', message: '实重与长宽高必须大于 0。' }
    }
    const volumetricKg = round2((call.lengthCm * call.widthCm * call.heightCm) / 6000)
    const chargeableKg = Math.max(round2(call.actualWeightKg), volumetricKg)
    const airCny = round2(chargeableKg * (call.airRateCnyPerKg ?? 42))
    const seaCny = round2(chargeableKg * (call.seaRateCnyPerKg ?? 11))
    const warnings = volumetricKg > call.actualWeightKg * 1.3
      ? [`材积重（${String(volumetricKg)}kg）显著高于实重（${String(call.actualWeightKg)}kg），建议优化彩盒尺寸抛重`]
      : []
    return {
      ok: true,
      operator: call.operator,
      metrics: {
        actualWeightKg: round2(call.actualWeightKg),
        volumetricKg,
        chargeableKg,
        airFreightUsd: round2(airCny / fx),
        seaFreightUsd: round2(seaCny / fx),
      },
      verdict: volumetricKg > call.actualWeightKg ? '按材积重计费' : '按实重计费',
      warnings,
    }
  }

  if (call.operator === 'commerce_1688_sourcing_calc') {
    const fx = call.fxUsdToCny ?? 7.2
    if (!(call.unitPriceCny > 0) || !Number.isInteger(call.moqUnits) || call.moqUnits < 1 || !(fx > 0)) {
      return { ok: false, code: 'invalid-operator-input', message: '单价必须大于 0，MOQ 必须为正整数。' }
    }
    const domestic = call.domesticShippingCny ?? 0
    const pack = call.packagingPerUnitCny ?? 0
    const totalBatchCny = round2((call.unitPriceCny + pack) * call.moqUnits + domestic)
    const landedUnitCny = round2(totalBatchCny / call.moqUnits)
    const landedUnitUsd = round2(landedUnitCny / fx)
    return {
      ok: true,
      operator: call.operator,
      metrics: {
        moqUnits: call.moqUnits,
        totalBatchCny,
        landedUnitCny,
        landedUnitUsd,
      },
      verdict: `MOQ ${String(call.moqUnits)} 件首批资金占用 ¥${String(totalBatchCny)}`,
      warnings: [],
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
