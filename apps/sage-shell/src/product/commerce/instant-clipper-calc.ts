/**
 * Instant Clipper cross-border unit-economics calculator (`SAGE-W4-03`, `ADR-0669`).
 *
 * PURE module: zero `node:*`, zero `electron`, zero network, zero LLM. Everything is closed-form
 * arithmetic so a clipboard paste answers in well under 50 ms offline. Layer: `product/` may only
 * import `base/` / `domain/` (ADR-0549 `LAYER_RULES`) — this file imports nothing at all.
 *
 * ## Money model (one documented basis, never a silent mix)
 *
 * `grossUnitPrice` is the buyer-facing price (VAT-inclusive on EU/UK marketplaces). Every fee and
 * cost term is expressed on the VAT-stripped basis `netUnitRevenue = gross / (1 + vatRate)`;
 * `vatWithheld = gross - net`.
 *
 * Fee bases, stated explicitly because they are the usual source of a three-point margin error:
 *
 *   referralFeeUnit = netUnitRevenue * referralRate  // the marketplace collects the VAT, so the
 *                                                    // referral commission applies to the
 *                                                    // net-of-VAT sales price
 *   fbaFeeUnit      = fbaFulfillmentFeeUsd           // published flat per-unit rate card
 *   firstLegUnit    = firstLegRatePerKgUsd * chargeableWeightKg
 *   returnCostUnit  = (fbaFeeUnit + cogsUnit) * returnAllowanceRate
 *                                                    // unsellable-return write-down: the seller
 *                                                    // loses the fulfillment fee and the unit cost
 *   adSpendUnit     = adSpendUsd / unitsSold
 *
 *   netProfitUnit   = netUnitRevenue - referralFeeUnit - fbaFeeUnit - firstLegUnit
 *                     - returnCostUnit - cogsUnit - adSpendUnit
 *   netMarginPct    = netProfitUnit / netUnitRevenue * 100   // basis: NET revenue, post-VAT
 *
 * ## Break-even ROAS
 *
 *   cmUnit = netProfitUnit + adSpendUnit           // contribution margin before advertising
 *   breakEvenRoas = netUnitRevenue / cmUnit = 1 / (cmUnit / netUnitRevenue)
 *
 * Each ad dollar must return `breakEvenRoas` net-sales dollars to leave profit at zero. `cmUnit <= 0`
 * means advertising can never pay for itself -> `breakEvenRoas: Infinity`.
 *
 * ## Reverse-solved target purchase cost (`recommendedTargetUnitCostCny`)
 *
 * COGS is solved for the target net margin (default 0.20) with every other term held at its clipped
 * value. Setting `netProfitUnit = target * netUnitRevenue` and expanding `returnCostUnit`:
 *
 *   cogs * (1 + r) = net*(1 - target) - referral - fba - firstLeg - adSpend - fba * r
 *   recommendedTargetUnitCostCny = cogs_usd * fxUsdToCny
 *
 * The trailing `fba * r` term is required: the write-down charges the fulfillment fee on returned
 * units too, so it must leave the cogs-independent side before dividing by `(1 + r)`. Omitting it
 * overstates the affordable purchase cost by `fba * r / (1 + r)`. A non-positive right-hand side
 * means no purchase cost can reach the target: the answer is `0` plus `infeasible: true`, never a
 * negative price.
 */

export const CLIPPER_VAT_RATES = Object.freeze({
  DE: 0.19,
  UK: 0.20,
  EU: 0.20,
  US: 0,
  CA: 0,
  JP: 0,
} as const)

export type ClipperMarket = keyof typeof CLIPPER_VAT_RATES

/** Amazon FBA / EU parcel volumetric divisor on a centimetre-kilogramme basis. */
export const VOLUMETRIC_DIVISOR_CM3_PER_KG = 6_000

export const CLIPPER_TARGET_NET_MARGIN_RATE = 0.20

export interface ClipperCostInput {
  readonly grossUnitPrice: number
  readonly market: ClipperMarket
  readonly cogsUnitCny: number
  readonly fxUsdToCny: number
  readonly referralRate: number
  readonly fbaFulfillmentFeeUsd: number
  readonly firstLegRatePerKgUsd: number
  readonly returnAllowanceRate: number
  readonly adSpendUsd: number
  readonly unitsSold: number
  readonly lengthCm: number
  readonly widthCm: number
  readonly heightCm: number
  readonly actualWeightKg: number
  readonly targetNetMarginRate?: number | undefined
}

export interface ClipperMetrics {
  readonly volumetricWeightKg: number
  readonly chargeableWeightKg: number
  readonly weightBasis: 'VOLUMETRIC' | 'ACTUAL'
  readonly vatRate: number
  readonly vatWithheldUnit: number
  readonly netUnitRevenue: number
  readonly referralFeeUnit: number
  readonly fbaFeeUnit: number
  readonly firstLegUnit: number
  readonly returnCostUnit: number
  readonly cogsUnit: number
  readonly adSpendUnit: number
  readonly totalUnitCost: number
  readonly netProfitUnit: number
  readonly netProfitPeriod: number
  readonly netMarginPct: number
  readonly marginBasis: 'NET_REVENUE_POST_VAT'
  readonly contributionMarginUnit: number
  readonly breakEvenRoas: number
  readonly actualRoas: number
  readonly recommendedTargetUnitCostCny: number
  readonly targetNetMarginRate: number
  readonly infeasible: boolean
  readonly warnings: readonly string[]
}

export type ClipperErrorCode =
  | 'ERR_CLIPPER_INPUT_NOT_FINITE'
  | 'ERR_CLIPPER_NON_POSITIVE_PRICE'
  | 'ERR_CLIPPER_NON_POSITIVE_UNITS'
  | 'ERR_CLIPPER_NON_POSITIVE_FX'

export type ClipperResult =
  | { readonly ok: true; readonly metrics: ClipperMetrics }
  | { readonly ok: false; readonly code: ClipperErrorCode; readonly reason: string }

function allFinite(values: readonly number[]): boolean {
  return values.every((value) => Number.isFinite(value))
}

function round(value: number, digits = 6): number {
  if (!Number.isFinite(value)) return value
  const factor = 10 ** digits
  return Math.round((value + Number.EPSILON) * factor) / factor
}

/** `max(actual, volumetric)` — the weight FBA and first-leg carriers both bill against. */
export function computeChargeableWeightKg(
  lengthCm: number,
  widthCm: number,
  heightCm: number,
  actualWeightKg: number,
): {
  readonly volumetricWeightKg: number
  readonly chargeableWeightKg: number
  readonly basis: 'VOLUMETRIC' | 'ACTUAL'
} {
  const volumetric = (lengthCm * widthCm * heightCm) / VOLUMETRIC_DIVISOR_CM3_PER_KG
  return {
    volumetricWeightKg: volumetric,
    chargeableWeightKg: Math.max(actualWeightKg, volumetric),
    basis: volumetric > actualWeightKg ? 'VOLUMETRIC' : 'ACTUAL',
  }
}

/** Gross -> net-of-VAT amount for the clipped market. */
export function stripMarketVat(grossAmount: number, market: ClipperMarket): {
  readonly net: number
  readonly vat: number
  readonly vatRate: number
} {
  const vatRate = CLIPPER_VAT_RATES[market]
  const net = grossAmount / (1 + vatRate)
  return { net, vat: grossAmount - net, vatRate }
}

export function computeInstantClipperMetrics(input: ClipperCostInput): ClipperResult {
  const target = input.targetNetMarginRate ?? CLIPPER_TARGET_NET_MARGIN_RATE
  if (!allFinite([
    input.grossUnitPrice, input.cogsUnitCny, input.fxUsdToCny, input.referralRate,
    input.fbaFulfillmentFeeUsd, input.firstLegRatePerKgUsd, input.returnAllowanceRate,
    input.adSpendUsd, input.unitsSold, input.lengthCm, input.widthCm, input.heightCm,
    input.actualWeightKg, target,
  ])) {
    return { ok: false, code: 'ERR_CLIPPER_INPUT_NOT_FINITE', reason: '所有输入必须是有限数字。' }
  }
  if (input.grossUnitPrice <= 0) return { ok: false, code: 'ERR_CLIPPER_NON_POSITIVE_PRICE', reason: '售价必须大于 0。' }
  if (input.unitsSold <= 0) return { ok: false, code: 'ERR_CLIPPER_NON_POSITIVE_UNITS', reason: '销量必须大于 0。' }
  if (input.fxUsdToCny <= 0) return { ok: false, code: 'ERR_CLIPPER_NON_POSITIVE_FX', reason: '汇率必须大于 0。' }

  const warnings: string[] = []
  if (input.referralRate < 0 || input.referralRate > 0.9) warnings.push('佣金比例超出常见区间。')
  if (input.returnAllowanceRate < 0 || input.returnAllowanceRate > 0.5) warnings.push('退货损耗比例超出常见区间。')
  if (input.cogsUnitCny < 0) warnings.push('拿货成本为负，已按 0 计入。')
  if (input.adSpendUsd < 0) warnings.push('广告花费为负，已按 0 计入。')

  const weight = computeChargeableWeightKg(input.lengthCm, input.widthCm, input.heightCm, input.actualWeightKg)
  const rev = stripMarketVat(input.grossUnitPrice, input.market)
  if (rev.vatRate > 0) warnings.push(`已按 ${input.market} 站点增值税 ${String(Math.round(rev.vatRate * 100))}% 剥离税额。`)

  const cogsUnit = Math.max(0, input.cogsUnitCny) / input.fxUsdToCny
  const adSpendUnit = Math.max(0, input.adSpendUsd) / input.unitsSold
  const referralFeeUnit = rev.net * Math.max(0, input.referralRate)
  const fbaFeeUnit = Math.max(0, input.fbaFulfillmentFeeUsd)
  const firstLegUnit = Math.max(0, input.firstLegRatePerKgUsd) * weight.chargeableWeightKg
  const returnAllowanceRate = Math.max(0, input.returnAllowanceRate)
  const returnCostUnit = (fbaFeeUnit + cogsUnit) * returnAllowanceRate

  const totalUnitCost = referralFeeUnit + fbaFeeUnit + firstLegUnit + returnCostUnit + cogsUnit + adSpendUnit
  const netProfitUnit = rev.net - totalUnitCost
  const contributionMarginUnit = netProfitUnit + adSpendUnit
  const numerator = rev.net * (1 - target)
    - referralFeeUnit - fbaFeeUnit - firstLegUnit - adSpendUnit - fbaFeeUnit * returnAllowanceRate
  const denominator = 1 + returnAllowanceRate
  const infeasible = numerator <= 0
  if (infeasible) warnings.push('在当前售价与费用结构下无法达到目标净利率。')

  return {
    ok: true,
    metrics: {
      volumetricWeightKg: round(weight.volumetricWeightKg),
      chargeableWeightKg: round(weight.chargeableWeightKg),
      weightBasis: weight.basis,
      vatRate: round(rev.vatRate),
      vatWithheldUnit: round(rev.vat),
      netUnitRevenue: round(rev.net),
      referralFeeUnit: round(referralFeeUnit),
      fbaFeeUnit: round(fbaFeeUnit),
      firstLegUnit: round(firstLegUnit),
      returnCostUnit: round(returnCostUnit),
      cogsUnit: round(cogsUnit),
      adSpendUnit: round(adSpendUnit),
      totalUnitCost: round(totalUnitCost),
      netProfitUnit: round(netProfitUnit),
      netProfitPeriod: round(netProfitUnit * input.unitsSold),
      netMarginPct: round((netProfitUnit / rev.net) * 100, 4),
      marginBasis: 'NET_REVENUE_POST_VAT',
      contributionMarginUnit: round(contributionMarginUnit),
      breakEvenRoas: Number.isFinite(contributionMarginUnit) && contributionMarginUnit > 0
        ? round(rev.net / contributionMarginUnit, 4)
        : Number.POSITIVE_INFINITY,
      actualRoas: adSpendUnit > 0 ? round(rev.net / adSpendUnit, 4) : Number.POSITIVE_INFINITY,
      recommendedTargetUnitCostCny: round(infeasible ? 0 : (numerator / denominator) * input.fxUsdToCny, 4),
      targetNetMarginRate: round(target),
      infeasible,
      warnings,
    },
  }
}

