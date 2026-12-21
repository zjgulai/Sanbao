/**
 * W1-07 / D-87.7: Exact BigInt Commerce Math Adapters for `overseas-commerce-engine.ts`.
 *
 * Extracted as an SRP module so `overseas-commerce-engine.ts` stays well under the 800-line
 * Wave-140 structural threshold while eliminating IEEE-754 floating-point drift from legacy
 * volumetric shipping and cross-border margin calculators.
 */
import {
  decimalFromBigInt,
  divAndQuantizeScaled,
  formatScaledDecimal,
  mulAndQuantizeScaled,
  parseExactDecimal,
} from '../../base/exact-decimal.js'
import { computeFirstLegDimensionalFreight } from '../../domain/deterministic-calculators.js'

export interface VolumetricShippingInput {
  readonly lengthCm: number
  readonly widthCm: number
  readonly heightCm: number
  readonly actualWeightKg: number
  readonly divisor?: number
  readonly ratePerKgCny?: number
}

export interface VolumetricShippingResult {
  readonly volumeCm3: number
  readonly volumetricWeightKg: number
  readonly chargeableWeightKg: number
  readonly isVolumetric: boolean
  readonly shippingCostCny: number
  readonly ratio: number
  readonly recommendation: string
  readonly tableColumns: readonly string[]
  readonly tableRows: readonly (readonly string[])[]
}

export interface CrossBorderMarginInput {
  readonly priceUsd: number
  readonly sourcingCostCny: number
  readonly firstLegShippingCny: number
  readonly fbaOrFulfillmentUsd?: number
  readonly platformFeeRate?: number
  readonly returnRate?: number
  readonly exchangeRate?: number
}

export interface CrossBorderMarginResult {
  readonly revenueUsd: number
  readonly totalCostBeforeAdsUsd: number
  readonly grossProfitBeforeAdsUsd: number
  readonly grossProfitBeforeAdsCny: number
  readonly grossMarginRate: number
  readonly breakEvenRoas: number
  readonly breakEvenAcosRate: number
  readonly maxCpaAt15NetMarginUsd: number
  readonly tableColumns: readonly string[]
  readonly tableRows: readonly (readonly string[])[]
}

function exactDec(value: number): bigint {
  const safe = Number.isFinite(value) ? value : 0
  const parsed = parseExactDecimal(safe.toFixed(6), { allowNegative: true })
  return parsed !== null ? parsed.scaled : 0n
}

function scaledToNumber(scaled: bigint, decimals: number): number {
  return Number(formatScaledDecimal(scaled, decimals))
}

export function computeVolumetricShipping(input: VolumetricShippingInput): VolumetricShippingResult {
  const divisor = input.divisor !== undefined && input.divisor > 0 ? input.divisor : 5000
  const rate = input.ratePerKgCny !== undefined && input.ratePerKgCny >= 0 ? input.ratePerKgCny : 38
  const len = Math.max(0, input.lengthCm)
  const wid = Math.max(0, input.widthCm)
  const hgt = Math.max(0, input.heightCm)
  const act = Math.max(0, input.actualWeightKg)

  const unitFactor = 10n ** 18n
  const lenS = exactDec(len)
  const widS = exactDec(wid)
  const hgtS = exactDec(hgt)
  const divS = exactDec(divisor)
  const rateS = exactDec(rate)
  const actS = divAndQuantizeScaled(exactDec(act), unitFactor, 2)

  const volumeRawScaled = divAndQuantizeScaled(lenS * widS * hgtS, unitFactor * unitFactor, 2)
  const volumeCm3 = scaledToNumber(volumeRawScaled, 2)

  let volumetricWeightKg = scaledToNumber(divAndQuantizeScaled(volumeRawScaled, divS, 2), 2)
  let chargeableWeightKg = Math.max(scaledToNumber(actS, 2), volumetricWeightKg)
  let shippingCostCny = scaledToNumber(mulAndQuantizeScaled(exactDec(chargeableWeightKg), rateS, 2), 2)

  if (len > 0 && wid > 0 && hgt > 0 && act > 0 && rate > 0) {
    const canonical = computeFirstLegDimensionalFreight(
      {
        carton_length: len.toFixed(4),
        carton_width: wid.toFixed(4),
        carton_height: hgt.toFixed(4),
        actual_weight_per_carton: act.toFixed(4),
        carton_count: 1,
        dimensional_divisor: divisor.toFixed(4),
        rate_tiers: [{ min_weight: '0', max_weight: null, rate_per_unit_weight: rate.toFixed(4) }],
      },
      { length_unit: 'cm', weight_unit: 'kg' },
      'CNY',
    )
    if (canonical.ok && canonical.outputs && 'dimensional_weight_per_carton' in canonical.outputs) {
      volumetricWeightKg = scaledToNumber(parseExactDecimal(canonical.outputs.dimensional_weight_per_carton)!.scaled, 2)
      chargeableWeightKg = scaledToNumber(parseExactDecimal(canonical.outputs.chargeable_weight_per_carton)!.scaled, 2)
      shippingCostCny = scaledToNumber(parseExactDecimal(canonical.outputs.total_freight_amount)!.scaled, 2)
    }
  }

  const actualWeightKg = scaledToNumber(actS, 2)
  const isVolumetric = volumetricWeightKg > actualWeightKg
  const ratio = actualWeightKg > 0
    ? scaledToNumber(divAndQuantizeScaled(exactDec(volumetricWeightKg), exactDec(actualWeightKg), 2), 2)
    : 1
  const savedPer2cm = scaledToNumber(
    mulAndQuantizeScaled(
      divAndQuantizeScaled(lenS * widS * decimalFromBigInt(2n), divS * unitFactor, 4),
      rateS,
      2,
    ),
    2,
  )
  const recommendation = isVolumetric && ratio >= 1.3
    ? `泡重比达 ${String(ratio)}x（按材积重 ${String(volumetricWeightKg)}kg 计费），建议改用真空压缩或折叠内托包装，每缩减 2cm 高度可节省约 ${String(savedPer2cm)} 元/件。`
    : '实重与材积重匹配良好，当前包装尺寸处于合理计费区间。'

  return {
    volumeCm3,
    volumetricWeightKg,
    chargeableWeightKg,
    isVolumetric,
    shippingCostCny,
    ratio,
    recommendation,
    tableColumns: ['核算指标', '数值', '计费说明'],
    tableRows: [
      ['外箱/包装尺寸', `${String(input.lengthCm)}×${String(input.widthCm)}×${String(input.heightCm)} cm`, `体积 ${String(volumeCm3)} cm³`],
      ['实重 vs 材积重', `${String(actualWeightKg)} kg vs ${String(volumetricWeightKg)} kg`, `材积系数 /${String(divisor)}`],
      ['最终计费重', `${String(chargeableWeightKg)} kg`, isVolumetric ? '按材积重计费（抛货）' : '按实重计费（重货）'],
      ['单件头程运费', `¥${String(shippingCostCny)}`, `按 ¥${String(rate)}/kg 测算`],
    ],
  }
}

export function computeCrossBorderMargin(input: CrossBorderMarginInput): CrossBorderMarginResult {
  const fx = input.exchangeRate !== undefined && input.exchangeRate > 0 ? input.exchangeRate : 7.2
  const fbaUsd = input.fbaOrFulfillmentUsd ?? 4.5
  const feeRate = input.platformFeeRate ?? 0.15
  const returnRate = input.returnRate ?? 0.05
  const priceUsd = Math.max(0.01, input.priceUsd)

  const unitFactor = 10n ** 18n
  const hundred = decimalFromBigInt(100n)
  const fxS = exactDec(fx)
  const priceS = exactDec(priceUsd)
  const sourcingUsdS = divAndQuantizeScaled(exactDec(input.sourcingCostCny), fxS, 6)
  const shippingUsdS = divAndQuantizeScaled(exactDec(input.firstLegShippingCny), fxS, 6)
  const fbaS = exactDec(fbaUsd)
  const platformFeeS = mulAndQuantizeScaled(priceS, exactDec(feeRate), 6)
  const returnLossS = mulAndQuantizeScaled(priceS, exactDec(returnRate), 6)

  const totalCostRaw = sourcingUsdS + shippingUsdS + fbaS + platformFeeS + returnLossS
  const totalCostScaled = divAndQuantizeScaled(totalCostRaw, unitFactor, 2)
  const grossProfitScaled = divAndQuantizeScaled(priceS - totalCostScaled, unitFactor, 2)
  const grossProfitCnyScaled = mulAndQuantizeScaled(grossProfitScaled, fxS, 2)
  const grossMarginRateScaled = divAndQuantizeScaled(grossProfitScaled * hundred, priceS * unitFactor, 2)

  const totalCostBeforeAdsUsd = scaledToNumber(totalCostScaled, 2)
  const grossProfitBeforeAdsUsd = scaledToNumber(grossProfitScaled, 2)
  const grossProfitBeforeAdsCny = scaledToNumber(grossProfitCnyScaled, 2)
  const grossMarginRate = scaledToNumber(grossMarginRateScaled, 2)
  const breakEvenRoas = grossProfitScaled > 0n
    ? scaledToNumber(divAndQuantizeScaled(priceS, grossProfitScaled, 2), 2)
    : 999
  const breakEvenAcosRate = Math.max(0, grossMarginRate)
  const targetNetS = mulAndQuantizeScaled(priceS, exactDec(0.15), 6)
  const maxCpaRaw = grossProfitScaled > targetNetS ? grossProfitScaled - targetNetS : 0n
  const maxCpaAt15NetMarginUsd = scaledToNumber(divAndQuantizeScaled(maxCpaRaw, unitFactor, 2), 2)

  const priceCny = scaledToNumber(mulAndQuantizeScaled(priceS, fxS, 2), 2)
  const supplyUsd = scaledToNumber(divAndQuantizeScaled(sourcingUsdS + shippingUsdS, unitFactor, 2), 2)
  const feeBundleUsdScaled = divAndQuantizeScaled(platformFeeS + fbaS + returnLossS, unitFactor, 2)
  const feeBundleUsd = scaledToNumber(feeBundleUsdScaled, 2)
  const feeBundleCny = scaledToNumber(mulAndQuantizeScaled(feeBundleUsdScaled, fxS, 2), 2)

  return {
    revenueUsd: priceUsd,
    totalCostBeforeAdsUsd,
    grossProfitBeforeAdsUsd,
    grossProfitBeforeAdsCny,
    grossMarginRate,
    breakEvenRoas,
    breakEvenAcosRate,
    maxCpaAt15NetMarginUsd,
    tableColumns: ['财务指标', '美元 (USD)', '人民币 (CNY)', '基准/结论'],
    tableRows: [
      ['终端售价 (ASP)', `$${String(priceUsd)}`, `¥${String(priceCny)}`, `汇率 ${String(fx)}`],
      ['采购 + 头程成本', `$${String(supplyUsd)}`, `¥${String(input.sourcingCostCny + input.firstLegShippingCny)}`, '1688 采购 + 头程物流'],
      ['平台佣金 + FBA + 退货损耗', `$${String(feeBundleUsd)}`, `¥${String(feeBundleCny)}`, `佣金 ${String(feeRate * 100)}% / 退货 ${String(returnRate * 100)}%`],
      ['广告前单件毛利', `$${String(grossProfitBeforeAdsUsd)}`, `¥${String(grossProfitBeforeAdsCny)}`, `广告前毛利率 ${String(grossMarginRate)}%`],
      ['保本 ROAS / 保本 ACOS', `${String(breakEvenRoas)}x`, `${String(breakEvenAcosRate)}%`, `留 15% 净利最高 CPA $${String(maxCpaAt15NetMarginUsd)}`],
    ],
  }
}
