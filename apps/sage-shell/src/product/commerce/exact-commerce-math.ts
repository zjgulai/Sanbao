/** Exact adapters for the existing commerce presentation DTOs. */
import {
  decimalFromBigInt,
  divAndQuantizeScaled,
  formatScaledDecimal,
  mulAndQuantizeScaled,
  parseExactDecimal,
  quantizeScaled,
} from '../../base/exact-decimal.js'
import {
  computeFirstLegDimensionalFreight,
  computeGrossMarginBreakevenRoas,
  currencyMinorExponent,
  DETERMINISTIC_CURRENCIES,
  type DeterministicCurrencyCode,
} from '../../domain/deterministic-calculators.js'

type DecimalInput = string | number

export interface VolumetricShippingInput {
  readonly lengthCm: DecimalInput
  readonly widthCm: DecimalInput
  readonly heightCm: DecimalInput
  readonly actualWeightKg: DecimalInput
  readonly divisor?: DecimalInput
  readonly ratePerKgCny?: DecimalInput
  readonly currency?: DeterministicCurrencyCode
}

export interface VolumetricShippingResult {
  readonly volumeCm3: number
  readonly volumetricWeightKg: number
  readonly volumetricWeightKgText: string
  readonly chargeableWeightKg: number
  readonly chargeableWeightKgText: string
  readonly isVolumetric: boolean
  readonly shippingCostCny: number
  readonly shippingCostText: string
  readonly ratio: number
  readonly recommendation: string
  readonly estimatedInputs: readonly string[]
  readonly tableColumns: readonly string[]
  readonly tableRows: readonly (readonly string[])[]
}

export interface CrossBorderMarginInput {
  readonly priceUsd: DecimalInput
  readonly sourcingCostCny: DecimalInput
  readonly firstLegShippingCny: DecimalInput
  readonly fbaOrFulfillmentUsd?: DecimalInput
  readonly platformFeeRate?: DecimalInput
  readonly returnRate?: DecimalInput
  readonly exchangeRate?: DecimalInput
  readonly currency?: DeterministicCurrencyCode
}

export interface CrossBorderMarginResult {
  readonly revenueUsd: number
  readonly totalCostBeforeAdsUsd: number
  readonly grossProfitBeforeAdsUsd: number
  readonly grossProfitBeforeAdsCny: number
  readonly grossMarginRate: number
  readonly grossMarginPctText: string
  readonly breakEvenRoas: number
  readonly breakEvenRoasText: string
  readonly hasFeasibleBreakEvenRoas: boolean
  readonly breakEvenAcosRate: number
  readonly maxCpaAt15NetMarginUsd: number
  readonly estimatedInputs: readonly string[]
  readonly tableColumns: readonly string[]
  readonly tableRows: readonly (readonly string[])[]
}

const ONE = decimalFromBigInt(1n)
const HUNDRED = decimalFromBigInt(100n)

function decimal(value: DecimalInput | undefined, field: string, positive = false): { raw: string; scaled: bigint } {
  // The legacy number DTO is accepted only when its string representation is an exact schema decimal.
  const parsed = parseExactDecimal(typeof value === 'number' ? String(value) : value, { requirePositive: positive })
  if (parsed === null) throw new RangeError(`Invalid or missing ${field}`)
  return parsed
}

function currencyOf(currency: DeterministicCurrencyCode | undefined, fallback: DeterministicCurrencyCode): DeterministicCurrencyCode {
  const result = currency ?? fallback
  if (!DETERMINISTIC_CURRENCIES.includes(result)) throw new RangeError('Invalid currency')
  return result
}

function numberOf(value: bigint, scale = 2): number {
  const result = Number(formatScaledDecimal(value, scale))
  const roundTrip = parseExactDecimal(String(result), { allowNegative: true })
  if (roundTrip === null || roundTrip.scaled !== quantizeScaled(value, scale)) {
    throw new RangeError('Decimal cannot be represented in legacy number DTO')
  }
  return result
}

export function computeVolumetricShipping(input: VolumetricShippingInput): VolumetricShippingResult {
  const length = decimal(input.lengthCm, 'lengthCm', true)
  const width = decimal(input.widthCm, 'widthCm', true)
  const height = decimal(input.heightCm, 'heightCm', true)
  const actual = decimal(input.actualWeightKg, 'actualWeightKg', true)
  const estimatedInputs: string[] = []
  if (input.divisor === undefined) estimatedInputs.push('divisor')
  if (input.ratePerKgCny === undefined) estimatedInputs.push('ratePerKgCny')
  const divisor = decimal(input.divisor ?? '5000', 'divisor', true)
  const rate = decimal(input.ratePerKgCny ?? '38', 'ratePerKgCny', true)
  const currency = currencyOf(input.currency, 'CNY')
  const calculate = (heightValue: string) => computeFirstLegDimensionalFreight({
    carton_length: length.raw, carton_width: width.raw, carton_height: heightValue,
    actual_weight_per_carton: actual.raw, carton_count: 1, dimensional_divisor: divisor.raw,
    rate_tiers: [{ min_weight: '0', max_weight: null, rate_per_unit_weight: rate.raw }],
  }, { length_unit: 'cm', weight_unit: 'kg' }, currency)
  const canonical = calculate(height.raw)
  if (!canonical.ok || canonical.outputs === null || !('dimensional_weight_per_carton' in canonical.outputs)) {
    throw new RangeError('Unable to calculate freight')
  }
  const dimensional = decimal(canonical.outputs.dimensional_weight_per_carton, 'dimensional weight').scaled
  const chargeable = decimal(canonical.outputs.chargeable_weight_per_carton, 'chargeable weight').scaled
  const freight = decimal(canonical.outputs.total_freight_amount, 'freight').scaled
  const volume = divAndQuantizeScaled(length.scaled * width.scaled * height.scaled, ONE * ONE * ONE, 2)
  const ratio = divAndQuantizeScaled(dimensional, actual.scaled, 2)
  const isVolumetric = dimensional > actual.scaled
  const currencyScale = currencyMinorExponent(currency)
  const shippingCostText = formatScaledDecimal(freight, currencyScale)
  let recommendation = '实重与材积重匹配良好，当前包装尺寸处于合理计费区间。'
  if (isVolumetric && ratio >= decimal('1.3', 'ratio').scaled) {
    const shorter = height.scaled - decimalFromBigInt(2n)
    if (shorter > 0n) {
      const shortened = calculate(formatScaledDecimal(shorter, 6))
      if (shortened.ok && shortened.outputs !== null && 'total_freight_amount' in shortened.outputs) {
        const saving = freight - decimal(shortened.outputs.total_freight_amount, 'freight').scaled
        recommendation = `泡重比达 ${formatScaledDecimal(ratio, 2).replace(/\.?0+$/u, '')}x，建议优化包装；高度缩减 2cm 可节省约 ${formatScaledDecimal(saving, currencyScale)} ${currency}/件。`
      }
    }
  }
  if (estimatedInputs.length > 0) recommendation = `估算：${recommendation}`
  return {
    estimatedInputs,
    volumeCm3: numberOf(volume),
    volumetricWeightKg: numberOf(dimensional, 4),
    volumetricWeightKgText: formatScaledDecimal(dimensional, 4),
    chargeableWeightKg: numberOf(chargeable, 4),
    chargeableWeightKgText: formatScaledDecimal(chargeable, 4),
    isVolumetric,
    shippingCostCny: numberOf(freight, currencyScale), shippingCostText, ratio: numberOf(ratio), recommendation,
    tableColumns: ['核算指标', '数值', '计费说明'],
    tableRows: [
      ['外箱/包装尺寸', `${length.raw}×${width.raw}×${height.raw} cm`, `体积 ${formatScaledDecimal(volume, 2)} cm³`],
      ['实重 vs 材积重', `${actual.raw} kg vs ${formatScaledDecimal(dimensional, 4)} kg`, `材积系数 /${divisor.raw}${input.divisor === undefined ? '（估算）' : ''}`],
      ['最终计费重', `${formatScaledDecimal(chargeable, 4)} kg`, isVolumetric ? '按材积重计费（抛货）' : '按实重计费（重货）'],
      ['单件头程运费', `${currency} ${shippingCostText}`, `按 ${currency} ${rate.raw}/kg 测算${input.ratePerKgCny === undefined ? '（估算）' : ''}`],
    ],
  }
}

export function computeCrossBorderMargin(input: CrossBorderMarginInput): CrossBorderMarginResult {
  const price = decimal(input.priceUsd, 'priceUsd', true)
  const sourcing = decimal(input.sourcingCostCny, 'sourcingCostCny')
  const shipping = decimal(input.firstLegShippingCny, 'firstLegShippingCny')
  const estimatedInputs: string[] = []
  if (input.fbaOrFulfillmentUsd === undefined) estimatedInputs.push('fbaOrFulfillmentUsd')
  if (input.platformFeeRate === undefined) estimatedInputs.push('platformFeeRate')
  if (input.returnRate === undefined) estimatedInputs.push('returnRate')
  const fba = decimal(input.fbaOrFulfillmentUsd ?? '4.5', 'fbaOrFulfillmentUsd')
  const feeRate = decimal(input.platformFeeRate ?? '0.15', 'platformFeeRate')
  const returnRate = decimal(input.returnRate ?? '0.05', 'returnRate')
  const fx = decimal(input.exchangeRate, 'exchangeRate', true)
  const currency = currencyOf(input.currency, 'USD')
  if (currency === 'CNY' && fx.scaled !== ONE) throw new RangeError('CNY exchange rate must be 1')
  if (feeRate.scaled > ONE || returnRate.scaled > ONE) throw new RangeError('Rates must not exceed one')
  const supply = divAndQuantizeScaled(sourcing.scaled + shipping.scaled, fx.scaled, 6)
  const fee = mulAndQuantizeScaled(price.scaled, feeRate.scaled, 6)
  const returns = mulAndQuantizeScaled(price.scaled, returnRate.scaled, 6)
  const total = supply + fee + returns + fba.scaled
  const canonical = computeGrossMarginBreakevenRoas({
    selling_price: price.raw, landed_cogs: formatScaledDecimal(supply, 6),
    platform_referral_fee: formatScaledDecimal(fee, 6), fulfillment_fee: fba.raw,
    return_reserve: formatScaledDecimal(returns, 6), min_target_margin_pct: '15',
  }, { quantity_unit: 'piece' }, currency)
  let gross = divAndQuantizeScaled(price.scaled - total, ONE, 2)
  // Legacy loss DTO remains meaningful; the canonical schema does not define a finite ROAS for loss.
  if (gross > 0n && (!canonical.ok || canonical.outputs === null || !('gross_profit_before_ad' in canonical.outputs))) {
    throw new RangeError('Unable to calculate margin')
  }
  let grossMargin = divAndQuantizeScaled(gross * HUNDRED, price.scaled * ONE, 4)
  let roas = gross > 0n ? divAndQuantizeScaled(price.scaled, gross, 4) : decimalFromBigInt(999n)
  if (canonical.ok && canonical.outputs !== null && 'gross_profit_before_ad' in canonical.outputs) {
    gross = decimal(canonical.outputs.gross_profit_before_ad, 'gross profit').scaled
    grossMargin = decimal(canonical.outputs.gross_margin_pct, 'gross margin').scaled
    roas = decimal(canonical.outputs.breakeven_roas, 'break-even ROAS').scaled
  }
  const hasFeasible = gross > 0n
  const target = mulAndQuantizeScaled(price.scaled, decimal('0.15', 'target').scaled, 6)
  const cpa = gross > target ? gross - target : 0n
  const feeBundle = fee + fba.scaled + returns
  const priceCny = mulAndQuantizeScaled(price.scaled, fx.scaled, 2)
  const grossCny = mulAndQuantizeScaled(gross, fx.scaled, 2)
  const feeCny = mulAndQuantizeScaled(feeBundle, fx.scaled, 2)
  const grossMarginPctText = formatScaledDecimal(grossMargin, 2)
  const breakEvenRoasText = formatScaledDecimal(roas, 2)
  const currencyScale = currencyMinorExponent(currency)
  const money = (value: bigint) => `${currency} ${formatScaledDecimal(value, currencyScale)}`
  return {
    estimatedInputs,
    revenueUsd: numberOf(price.scaled), totalCostBeforeAdsUsd: numberOf(total),
    grossProfitBeforeAdsUsd: numberOf(gross), grossProfitBeforeAdsCny: numberOf(grossCny),
    grossMarginRate: numberOf(grossMargin), grossMarginPctText,
    breakEvenRoas: numberOf(roas), breakEvenRoasText,
    hasFeasibleBreakEvenRoas: hasFeasible,
    breakEvenAcosRate: grossMargin > 0n ? numberOf(grossMargin) : 0,
    maxCpaAt15NetMarginUsd: numberOf(cpa),
    tableColumns: ['财务指标', `结算币种 (${currency})`, '人民币 (CNY)', '基准/结论'],
    tableRows: [
      ['终端售价 (ASP)', money(price.scaled), `CNY ${formatScaledDecimal(priceCny, 2)}`, `汇率 ${fx.raw}`],
      ['采购 + 头程成本', money(supply), `CNY ${formatScaledDecimal(sourcing.scaled + shipping.scaled, 2)}`, '1688 采购 + 头程物流'],
      ['平台佣金 + FBA + 退货损耗', money(feeBundle), `CNY ${formatScaledDecimal(feeCny, 2)}`, `佣金 ${formatScaledDecimal(feeRate.scaled * 100n, 2)}% / 退货 ${formatScaledDecimal(returnRate.scaled * 100n, 2)}%${estimatedInputs.length > 0 ? '（含估算）' : ''}`],
      ['广告前单件毛利', money(gross), `CNY ${formatScaledDecimal(grossCny, 2)}`, `广告前毛利率 ${grossMarginPctText}%`],
      ['保本 ROAS / 保本 ACOS', hasFeasible ? `${breakEvenRoasText}x` : '无可行保本 ROAS', `${formatScaledDecimal(grossMargin > 0n ? grossMargin : 0n, 2)}%`, `留 15% 净利最高 CPA ${money(cpa)}`],
    ],
  }
}
