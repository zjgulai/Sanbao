/**
 * W2-2a: Four Constitutional Cross-Border Deterministic Calculators (`sage-deterministic-calculators-v1`).
 *
 * Pure `domain/` module (`LAYER_RULES`: depends only on `base/`, zero `node:*`, zero floating-point
 * currency/rate multiplication or division):
 *   1. `gross_margin_breakeven_roas` (`calc-margin-roas-v1.0.0`)
 *   2. `first_leg_dimensional_freight` (`calc-dim-freight-v1.0.0`)
 *   3. `listing_compliance_threshold` (`calc-listing-compliance-v1.0.0`)
 *   4. `tiered_1688_procurement_quote` (`calc-1688-tiered-v1.0.0`)
 *
 * Honest 3-state verdict (`PASS | FAIL | INDETERMINATE_MISSING_INPUT`):
 * When any required calculation basis input or unit alignment is absent, returns
 * `verdict: "INDETERMINATE_MISSING_INPUT"` with explicit `missing_fields` and `outputs: null`
 * — NEVER fabricates default estimates.
 */
import {
  decimalFromBigInt,
  divAndQuantizeScaled,
  formatScaledDecimal,
  mulAndQuantizeScaled,
  parseExactDecimal,
  quantizeToUnscaled,
} from '../base/exact-decimal.js'
import { isRecord } from '../base/record.js'

export const DETERMINISTIC_CALCULATOR_SCHEMA_VERSION = '1.0' as const

export const DETERMINISTIC_CALCULATOR_KINDS = [
  'gross_margin_breakeven_roas',
  'first_leg_dimensional_freight',
  'listing_compliance_threshold',
  'tiered_1688_procurement_quote',
] as const

export type DeterministicCalculatorKind = (typeof DETERMINISTIC_CALCULATOR_KINDS)[number]

export const DETERMINISTIC_FORMULA_VERSIONS: Readonly<Record<DeterministicCalculatorKind, string>> = Object.freeze({
  gross_margin_breakeven_roas: 'calc-margin-roas-v1.0.0',
  first_leg_dimensional_freight: 'calc-dim-freight-v1.0.0',
  listing_compliance_threshold: 'calc-listing-compliance-v1.0.0',
  tiered_1688_procurement_quote: 'calc-1688-tiered-v1.0.0',
})

export const DETERMINISTIC_CURRENCIES = ['USD', 'EUR', 'GBP', 'CNY', 'JPY', 'CAD', 'AUD'] as const
export type DeterministicCurrencyCode = (typeof DETERMINISTIC_CURRENCIES)[number]

/** ISO 4217 zero-decimal currencies (D-87.7 / W0-06 F4): minor unit equals major unit (exponent 0, not 2). */
export const ZERO_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set(['JPY', 'KRW', 'VND'])

export function currencyMinorExponent(currency?: string): 0 | 2 {
  return currency !== undefined && ZERO_DECIMAL_CURRENCIES.has(currency) ? 0 : 2
}

export type DeterministicVerdict = 'PASS' | 'FAIL' | 'INDETERMINATE_MISSING_INPUT'

export type DeterministicReasonCode =
  | 'OK'
  | 'NEED_INPUT'
  | 'INFEASIBLE_NEGATIVE_MARGIN'
  | 'MOQ_NOT_MET'
  | 'COMPLIANCE_RULE_BREACHED'

export interface DeterministicUnitDeclarations {
  readonly length_unit?: 'cm' | 'mm' | 'in'
  readonly weight_unit?: 'kg' | 'g' | 'lb'
  readonly volume_unit?: 'cbm' | 'cm3' | 'in3'
  readonly quantity_unit?: 'piece' | 'carton' | 'set'
}

export interface MarginRoasOutputs {
  readonly gross_profit_before_ad: string
  readonly gross_profit_minor_units: number
  readonly gross_margin_pct: string
  readonly breakeven_roas: string
  readonly meets_target_margin: boolean
}

export interface DimFreightOutputs {
  readonly dimensional_weight_per_carton: string
  readonly chargeable_weight_per_carton: string
  readonly total_chargeable_weight: string
  readonly applied_rate_per_unit: string
  readonly total_freight_amount: string
  readonly total_freight_minor_units: number
}

export interface ListingComplianceOutputs {
  readonly computed_length_plus_girth: string
  readonly max_dimension_exceeded: boolean
  readonly weight_exceeded: boolean
  readonly title_length_exceeded: boolean
  readonly compliance_passed: boolean
  readonly breached_rules: readonly string[]
}

export interface Procurement1688Outputs {
  readonly moq_satisfied: boolean
  readonly applied_unit_price: string
  readonly subtotal_amount: string
  readonly total_quote_amount: string
  readonly total_quote_minor_units: number
  readonly landed_unit_cost: string
}

export type DeterministicCalculatorOutputs =
  | MarginRoasOutputs
  | DimFreightOutputs
  | ListingComplianceOutputs
  | Procurement1688Outputs

export interface DeterministicCalculatorInvocation {
  readonly schema_version: typeof DETERMINISTIC_CALCULATOR_SCHEMA_VERSION
  readonly invocation_id: string
  readonly calculator_kind: DeterministicCalculatorKind
  readonly formula_version: string
  readonly currency: DeterministicCurrencyCode
  readonly unit_declarations: DeterministicUnitDeclarations
  readonly llm_freehand_arithmetic_allowed: false
  readonly input_snapshot_sha256: string
  readonly inputs: Readonly<Record<string, unknown>>
  readonly verdict: DeterministicVerdict
  readonly reason_code?: DeterministicReasonCode
  readonly missing_fields: readonly string[]
  readonly outputs: DeterministicCalculatorOutputs | null
}

export type DeterministicRefusalCode =
  | 'INVALID_CALCULATOR_KIND'
  | 'INVALID_SCHEMA_VERSION'
  | 'INVALID_INVOCATION_ID'
  | 'INVALID_FORMULA_VERSION'
  | 'MISSING_OR_INVALID_CURRENCY'
  | 'INVALID_UNIT_DECLARATIONS'
  | 'LLM_FREEHAND_ARITHMETIC_FORBIDDEN'
  | 'INVALID_INPUT_SNAPSHOT_DIGEST'
  | 'FLOAT_PRECISION_FORBIDDEN'
  | 'INVALID_INPUT_VALUE'
  | 'ABSTAIN_INVARIANT_VIOLATION'
  | 'OUTPUT_REQUIRED_FOR_DECIDED_VERDICT'
  | 'OUTPUT_MISMATCH'
  | 'UNEXPECTED_PROPERTY'

export type DeterministicComputeResult =
  | {
    readonly ok: true
    readonly formulaVersion: string
    readonly verdict: DeterministicVerdict
    readonly reasonCode: DeterministicReasonCode
    readonly missingFields: readonly string[]
    readonly outputs: DeterministicCalculatorOutputs | null
  }
  | {
    readonly ok: false
    readonly code: DeterministicRefusalCode
    readonly message: string
  }

const HEX_64_RE = /^[0-9a-f]{64}$/u
const FORMULA_VERSION_RE = /^calc-(?:margin-roas|dim-freight|listing-compliance|1688-tiered)-v[0-9]+\.[0-9]+\.[0-9]+$/u
const ALLOWED_LENGTH_UNITS = new Set(['cm', 'mm', 'in'])
const ALLOWED_WEIGHT_UNITS = new Set(['kg', 'g', 'lb'])
const ALLOWED_VOLUME_UNITS = new Set(['cbm', 'cm3', 'in3'])
const ALLOWED_QUANTITY_UNITS = new Set(['piece', 'carton', 'set'])
const ALLOWED_MARKETPLACES = new Set(['US', 'DE', 'UK', 'JP', 'FR', 'SHOPIFY_GLOBAL'])

const ALLOWED_INVOCATION_KEYS = new Set([
  'schema_version',
  'invocation_id',
  'calculator_kind',
  'formula_version',
  'currency',
  'unit_declarations',
  'llm_freehand_arithmetic_allowed',
  'input_snapshot_sha256',
  'inputs',
  'verdict',
  'reason_code',
  'missing_fields',
  'outputs',
])

const ALLOWED_REASON_CODES = new Set<string>([
  'OK',
  'NEED_INPUT',
  'INFEASIBLE_NEGATIVE_MARGIN',
  'MOQ_NOT_MET',
  'COMPLIANCE_RULE_BREACHED',
])

const MARGIN_KEYS = new Set([
  'selling_price',
  'landed_cogs',
  'platform_referral_fee',
  'fulfillment_fee',
  'return_reserve',
  'min_target_margin_pct',
])
const FREIGHT_KEYS = new Set([
  'carton_length',
  'carton_width',
  'carton_height',
  'actual_weight_per_carton',
  'carton_count',
  'dimensional_divisor',
  'fixed_surcharge',
  'rate_tiers',
])
const COMPLIANCE_KEYS = new Set([
  'marketplace',
  'package_length',
  'package_width',
  'package_height',
  'package_weight',
  'max_allowed_longest_side',
  'max_allowed_length_plus_girth',
  'max_allowed_weight',
  'title_char_length',
  'max_allowed_title_chars',
])
const PROCUREMENT_KEYS = new Set([
  'order_qty',
  'moq',
  'price_brackets',
  'mold_or_setup_fee',
  'domestic_freight_fee',
])

export function isDeterministicCurrency(value: unknown): value is DeterministicCurrencyCode {
  return typeof value === 'string' && (DETERMINISTIC_CURRENCIES as readonly string[]).includes(value)
}

export function isDeterministicCalculatorKind(value: unknown): value is DeterministicCalculatorKind {
  return typeof value === 'string' && (DETERMINISTIC_CALCULATOR_KINDS as readonly string[]).includes(value)
}

export function validateUnitDeclarations(raw: unknown): DeterministicUnitDeclarations | null {
  if (!isRecord(raw)) return null
  const keys = Object.keys(raw)
  if (keys.length === 0) return null
  for (const key of keys) {
    const val = raw[key]
    if (key === 'length_unit') {
      if (typeof val !== 'string' || !ALLOWED_LENGTH_UNITS.has(val)) return null
    } else if (key === 'weight_unit') {
      if (typeof val !== 'string' || !ALLOWED_WEIGHT_UNITS.has(val)) return null
    } else if (key === 'volume_unit') {
      if (typeof val !== 'string' || !ALLOWED_VOLUME_UNITS.has(val)) return null
    } else if (key === 'quantity_unit') {
      if (typeof val !== 'string' || !ALLOWED_QUANTITY_UNITS.has(val)) return null
    } else {
      return null
    }
  }
  return raw as DeterministicUnitDeclarations
}

function isMissingInput(value: unknown): boolean {
  return value === undefined || value === null || value === ''
}

function minorUnitsFromScaled(scaledAmount: bigint, currency?: string): number {
  const minor = quantizeToUnscaled(scaledAmount, currencyMinorExponent(currency))
  const asNum = Number(minor)
  if (!Number.isSafeInteger(asNum)) {
    throw new RangeError('Minor unit integer exceeds IEEE-754 safe integer range')
  }
  return asNum
}

/** 1. `gross_margin_breakeven_roas` — exact BigInt decimal margin & break-even ROAS calculator. */
export function computeGrossMarginBreakevenRoas(
  inputs: Readonly<Record<string, unknown>>,
  unitDeclarations: DeterministicUnitDeclarations,
  currency?: DeterministicCurrencyCode,
): DeterministicComputeResult {
  for (const key of Object.keys(inputs)) {
    if (!MARGIN_KEYS.has(key)) {
      return { ok: false, code: 'UNEXPECTED_PROPERTY', message: `Unexpected input field: ${key}` }
    }
    if (typeof inputs[key] === 'number') {
      return { ok: false, code: 'FLOAT_PRECISION_FORBIDDEN', message: `Binary float forbidden for ${key}; use exact decimal string.` }
    }
  }

  // Honest abstention: all cost & target basis fields must be explicitly provided; zero silent defaults.
  const requiredBasis = [
    'selling_price',
    'landed_cogs',
    'platform_referral_fee',
    'fulfillment_fee',
    'return_reserve',
    'min_target_margin_pct',
  ] as const
  const missing: string[] = []
  if (unitDeclarations.quantity_unit === undefined) missing.push('unit_declarations.quantity_unit')
  for (const field of requiredBasis) {
    if (isMissingInput(inputs[field])) missing.push(field)
  }

  // Validate format of any supplied fields even when abstaining so malformed numbers never sneak past.
  const price = isMissingInput(inputs.selling_price)
    ? null
    : parseExactDecimal(inputs.selling_price, { requirePositive: true })
  if (!isMissingInput(inputs.selling_price) && price === null) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'selling_price must be a positive decimal string.' }
  }
  const minTarget = isMissingInput(inputs.min_target_margin_pct)
    ? null
    : parseExactDecimal(inputs.min_target_margin_pct, { allowNegative: true })
  if (!isMissingInput(inputs.min_target_margin_pct) && minTarget === null) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'min_target_margin_pct must be a decimal string.' }
  }
  const costFields = ['landed_cogs', 'platform_referral_fee', 'fulfillment_fee', 'return_reserve'] as const
  const parsedCosts: bigint[] = []
  for (const cf of costFields) {
    if (isMissingInput(inputs[cf])) continue
    const parsed = parseExactDecimal(inputs[cf])
    if (parsed === null) {
      return { ok: false, code: 'INVALID_INPUT_VALUE', message: `${cf} must be a non-negative decimal string.` }
    }
    parsedCosts.push(parsed.scaled)
  }

  if (missing.length > 0) {
    return {
      ok: true,
      formulaVersion: DETERMINISTIC_FORMULA_VERSIONS.gross_margin_breakeven_roas,
      verdict: 'INDETERMINATE_MISSING_INPUT',
      reasonCode: 'NEED_INPUT',
      missingFields: missing,
      outputs: null,
    }
  }

  const totalCost = parsedCosts.reduce((acc, item) => acc + item, 0n)
  const gpScaled = divAndQuantizeScaled(price!.scaled - totalCost, decimalFromBigInt(1n), 2)
  if (gpScaled <= 0n) {
    return {
      ok: false,
      code: 'INVALID_INPUT_VALUE',
      message: 'Non-positive pre-ad gross profit has no finite positive break-even ROAS under schema PositiveDecimalString.',
    }
  }
  const hundred = decimalFromBigInt(100n)
  const gmPctScaled = divAndQuantizeScaled(gpScaled * hundred, price!.scaled * decimalFromBigInt(1n), 4)
  const roasScaled = divAndQuantizeScaled(price!.scaled, gpScaled, 4)
  const minTargetQuantized = divAndQuantizeScaled(minTarget!.scaled, decimalFromBigInt(1n), 4)
  const meetsTarget = gmPctScaled >= minTargetQuantized

  return {
    ok: true,
    formulaVersion: DETERMINISTIC_FORMULA_VERSIONS.gross_margin_breakeven_roas,
    verdict: meetsTarget ? 'PASS' : 'FAIL',
    reasonCode: meetsTarget ? 'OK' : 'INFEASIBLE_NEGATIVE_MARGIN',
    missingFields: [],
    outputs: {
      gross_profit_before_ad: formatScaledDecimal(gpScaled, 2),
      gross_profit_minor_units: minorUnitsFromScaled(gpScaled, currency),
      gross_margin_pct: formatScaledDecimal(gmPctScaled, 4),
      breakeven_roas: formatScaledDecimal(roasScaled, 4),
      meets_target_margin: meetsTarget,
    },
  }
}

/** 2. `first_leg_dimensional_freight` — exact volumetric vs actual weight & tiered freight calculator. */
export function computeFirstLegDimensionalFreight(
  inputs: Readonly<Record<string, unknown>>,
  unitDeclarations: DeterministicUnitDeclarations,
  currency?: DeterministicCurrencyCode,
): DeterministicComputeResult {
  for (const key of Object.keys(inputs)) {
    if (!FREIGHT_KEYS.has(key)) {
      return { ok: false, code: 'UNEXPECTED_PROPERTY', message: `Unexpected input field: ${key}` }
    }
    if (key !== 'carton_count' && typeof inputs[key] === 'number') {
      return { ok: false, code: 'FLOAT_PRECISION_FORBIDDEN', message: `Binary float forbidden for ${key}; use exact decimal string.` }
    }
  }

  const requiredFields = [
    'carton_length',
    'carton_width',
    'carton_height',
    'actual_weight_per_carton',
    'carton_count',
    'dimensional_divisor',
    'rate_tiers',
  ] as const
  const missing: string[] = []
  if (unitDeclarations.length_unit === undefined) missing.push('unit_declarations.length_unit')
  if (unitDeclarations.weight_unit === undefined) missing.push('unit_declarations.weight_unit')
  for (const field of requiredFields) {
    if (isMissingInput(inputs[field])) missing.push(field)
  }
  if (missing.length > 0) {
    return {
      ok: true,
      formulaVersion: DETERMINISTIC_FORMULA_VERSIONS.first_leg_dimensional_freight,
      verdict: 'INDETERMINATE_MISSING_INPUT',
      reasonCode: 'NEED_INPUT',
      missingFields: missing,
      outputs: null,
    }
  }

  const len = parseExactDecimal(inputs.carton_length, { requirePositive: true })
  const wid = parseExactDecimal(inputs.carton_width, { requirePositive: true })
  const hgt = parseExactDecimal(inputs.carton_height, { requirePositive: true })
  const actW = parseExactDecimal(inputs.actual_weight_per_carton, { requirePositive: true })
  const divisor = parseExactDecimal(inputs.dimensional_divisor, { requirePositive: true })
  const surcharge = inputs.fixed_surcharge === undefined
    ? { scaled: 0n }
    : parseExactDecimal(inputs.fixed_surcharge)
  const count = inputs.carton_count
  if (
    len === null || wid === null || hgt === null || actW === null || divisor === null || surcharge === null
    || typeof count !== 'number' || !Number.isInteger(count) || count < 1
  ) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Invalid dimensional freight inputs.' }
  }
  if (!Array.isArray(inputs.rate_tiers) || inputs.rate_tiers.length === 0) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'rate_tiers must be a non-empty array.' }
  }

  const parsedTiers: { readonly min: bigint; readonly max: bigint | null; readonly rate: bigint; readonly rateRaw: string }[] = []
  for (const rawTier of inputs.rate_tiers) {
    if (!isRecord(rawTier)) return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Invalid rate_tier object.' }
    for (const k of Object.keys(rawTier)) {
      if (k !== 'min_weight' && k !== 'max_weight' && k !== 'rate_per_unit_weight') {
        return { ok: false, code: 'UNEXPECTED_PROPERTY', message: `Unexpected rate_tier field: ${k}` }
      }
      if (typeof rawTier[k] === 'number') {
        return { ok: false, code: 'FLOAT_PRECISION_FORBIDDEN', message: `Binary float forbidden in rate_tiers.${k}` }
      }
    }
    const minW = parseExactDecimal(rawTier.min_weight)
    const maxW = rawTier.max_weight === null || rawTier.max_weight === undefined
      ? null
      : parseExactDecimal(rawTier.max_weight, { requirePositive: true })
    const rate = parseExactDecimal(rawTier.rate_per_unit_weight, { requirePositive: true })
    if (minW === null || rate === null || (rawTier.max_weight !== null && rawTier.max_weight !== undefined && maxW === null)) {
      return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Invalid decimal string in rate_tiers.' }
    }
    parsedTiers.push({ min: minW.scaled, max: maxW?.scaled ?? null, rate: rate.scaled, rateRaw: rate.raw })
  }

  // Exact volume = (len * wid * hgt) / 10^36 (preserving 10^18 scale without intermediate loss), then divide by divisor to 4dp.
  const unitFactor = 10n ** 18n
  const exactVolumeNum = len.scaled * wid.scaled * hgt.scaled
  const exactDivisorDen = divisor.scaled * unitFactor * unitFactor
  const dimWeightPerCarton = divAndQuantizeScaled(exactVolumeNum, exactDivisorDen, 4)
  const actWeightQuant = divAndQuantizeScaled(actW.scaled, unitFactor, 4)
  const chgPerCarton = dimWeightPerCarton >= actWeightQuant ? dimWeightPerCarton : actWeightQuant
  const totalChgWeight = mulAndQuantizeScaled(chgPerCarton, decimalFromBigInt(BigInt(count)), 4)

  const matchedTier = parsedTiers.find(
    (tier) => totalChgWeight >= tier.min && (tier.max === null || totalChgWeight <= tier.max),
  )
  if (matchedTier === undefined) {
    return {
      ok: true,
      formulaVersion: DETERMINISTIC_FORMULA_VERSIONS.first_leg_dimensional_freight,
      verdict: 'INDETERMINATE_MISSING_INPUT',
      reasonCode: 'NEED_INPUT',
      missingFields: ['rate_tiers.matching_bracket'],
      outputs: null,
    }
  }

  const variableFreight = mulAndQuantizeScaled(totalChgWeight, matchedTier.rate, 4)
  const totalFreight = divAndQuantizeScaled(variableFreight + surcharge.scaled, unitFactor, 2)

  return {
    ok: true,
    formulaVersion: DETERMINISTIC_FORMULA_VERSIONS.first_leg_dimensional_freight,
    verdict: 'PASS',
    reasonCode: 'OK',
    missingFields: [],
    outputs: {
      dimensional_weight_per_carton: formatScaledDecimal(dimWeightPerCarton, 4),
      chargeable_weight_per_carton: formatScaledDecimal(chgPerCarton, 4),
      total_chargeable_weight: formatScaledDecimal(totalChgWeight, 4),
      applied_rate_per_unit: matchedTier.rateRaw,
      total_freight_amount: formatScaledDecimal(totalFreight, 2),
      total_freight_minor_units: minorUnitsFromScaled(totalFreight, currency),
    },
  }
}

/** 3. `listing_compliance_threshold` — deterministic marketplace dimension, weight & title compliance adjudicator. */
export function computeListingComplianceThreshold(
  inputs: Readonly<Record<string, unknown>>,
  unitDeclarations: DeterministicUnitDeclarations,
): DeterministicComputeResult {
  for (const key of Object.keys(inputs)) {
    if (!COMPLIANCE_KEYS.has(key)) {
      return { ok: false, code: 'UNEXPECTED_PROPERTY', message: `Unexpected input field: ${key}` }
    }
    if (key !== 'title_char_length' && key !== 'max_allowed_title_chars' && typeof inputs[key] === 'number') {
      return { ok: false, code: 'FLOAT_PRECISION_FORBIDDEN', message: `Binary float forbidden for ${key}; use exact decimal string.` }
    }
  }

  const requiredFields = [
    'marketplace',
    'package_length',
    'package_width',
    'package_height',
    'package_weight',
    'max_allowed_longest_side',
    'max_allowed_length_plus_girth',
    'max_allowed_weight',
    'title_char_length',
    'max_allowed_title_chars',
  ] as const
  const missing: string[] = []
  if (unitDeclarations.length_unit === undefined) missing.push('unit_declarations.length_unit')
  if (unitDeclarations.weight_unit === undefined) missing.push('unit_declarations.weight_unit')
  for (const field of requiredFields) {
    if (isMissingInput(inputs[field])) missing.push(field)
  }
  if (missing.length > 0) {
    return {
      ok: true,
      formulaVersion: DETERMINISTIC_FORMULA_VERSIONS.listing_compliance_threshold,
      verdict: 'INDETERMINATE_MISSING_INPUT',
      reasonCode: 'NEED_INPUT',
      missingFields: missing,
      outputs: null,
    }
  }

  if (typeof inputs.marketplace !== 'string' || !ALLOWED_MARKETPLACES.has(inputs.marketplace)) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Unsupported marketplace code.' }
  }
  const pLen = parseExactDecimal(inputs.package_length, { requirePositive: true })
  const pWid = parseExactDecimal(inputs.package_width, { requirePositive: true })
  const pHgt = parseExactDecimal(inputs.package_height, { requirePositive: true })
  const pWgt = parseExactDecimal(inputs.package_weight, { requirePositive: true })
  const maxLong = parseExactDecimal(inputs.max_allowed_longest_side, { requirePositive: true })
  const maxLpg = parseExactDecimal(inputs.max_allowed_length_plus_girth, { requirePositive: true })
  const maxWgt = parseExactDecimal(inputs.max_allowed_weight, { requirePositive: true })
  const titleLen = inputs.title_char_length
  const maxTitleLen = inputs.max_allowed_title_chars
  if (
    pLen === null || pWid === null || pHgt === null || pWgt === null
    || maxLong === null || maxLpg === null || maxWgt === null
    || typeof titleLen !== 'number' || !Number.isInteger(titleLen) || titleLen < 1
    || typeof maxTitleLen !== 'number' || !Number.isInteger(maxTitleLen) || maxTitleLen < 1
  ) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Invalid listing compliance threshold inputs.' }
  }

  const dims = [pLen.scaled, pWid.scaled, pHgt.scaled].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const longestSide = dims[2]!
  const lpgScaled = longestSide + 2n * (dims[0]! + dims[1]!)
  const lpgDisplayScale = Math.max(1, pLen.inputScale, pWid.inputScale, pHgt.inputScale)

  const breachedRules: string[] = []
  const longestExceeded = longestSide > maxLong.scaled
  const lpgExceeded = lpgScaled > maxLpg.scaled
  if (longestExceeded) breachedRules.push('MAX_LONGEST_SIDE_EXCEEDED')
  if (lpgExceeded) breachedRules.push('MAX_LENGTH_PLUS_GIRTH_EXCEEDED')

  const maxDimExceeded = longestExceeded || lpgExceeded
  const weightExceeded = pWgt.scaled > maxWgt.scaled
  if (weightExceeded) breachedRules.push('MAX_PACKAGE_WEIGHT_EXCEEDED')

  const titleExceeded = titleLen > maxTitleLen
  if (titleExceeded) breachedRules.push('MAX_TITLE_CHARS_EXCEEDED')

  const passed = !maxDimExceeded && !weightExceeded && !titleExceeded

  return {
    ok: true,
    formulaVersion: DETERMINISTIC_FORMULA_VERSIONS.listing_compliance_threshold,
    verdict: passed ? 'PASS' : 'FAIL',
    reasonCode: passed ? 'OK' : 'COMPLIANCE_RULE_BREACHED',
    missingFields: [],
    outputs: {
      computed_length_plus_girth: formatScaledDecimal(lpgScaled, lpgDisplayScale),
      max_dimension_exceeded: maxDimExceeded,
      weight_exceeded: weightExceeded,
      title_length_exceeded: titleExceeded,
      compliance_passed: passed,
      breached_rules: breachedRules,
    },
  }
}

/** 4. `tiered_1688_procurement_quote` — deterministic 1688 bracket pricing, MOQ & landed unit cost calculator. */
export function computeTiered1688ProcurementQuote(
  inputs: Readonly<Record<string, unknown>>,
  unitDeclarations: DeterministicUnitDeclarations,
  currency?: DeterministicCurrencyCode,
): DeterministicComputeResult {
  for (const key of Object.keys(inputs)) {
    if (!PROCUREMENT_KEYS.has(key)) {
      return { ok: false, code: 'UNEXPECTED_PROPERTY', message: `Unexpected input field: ${key}` }
    }
    if ((key === 'mold_or_setup_fee' || key === 'domestic_freight_fee') && typeof inputs[key] === 'number') {
      return { ok: false, code: 'FLOAT_PRECISION_FORBIDDEN', message: `Binary float forbidden for ${key}; use exact decimal string.` }
    }
  }

  const missing: string[] = []
  if (unitDeclarations.quantity_unit === undefined) missing.push('unit_declarations.quantity_unit')
  for (const field of ['order_qty', 'moq', 'price_brackets'] as const) {
    if (isMissingInput(inputs[field])) missing.push(field)
  }
  if (missing.length > 0) {
    return {
      ok: true,
      formulaVersion: DETERMINISTIC_FORMULA_VERSIONS.tiered_1688_procurement_quote,
      verdict: 'INDETERMINATE_MISSING_INPUT',
      reasonCode: 'NEED_INPUT',
      missingFields: missing,
      outputs: null,
    }
  }

  const orderQty = inputs.order_qty
  const moq = inputs.moq
  const moldFee = inputs.mold_or_setup_fee === undefined ? { scaled: 0n } : parseExactDecimal(inputs.mold_or_setup_fee)
  const domesticFee = inputs.domestic_freight_fee === undefined ? { scaled: 0n } : parseExactDecimal(inputs.domestic_freight_fee)
  if (
    typeof orderQty !== 'number' || !Number.isInteger(orderQty) || orderQty < 1
    || typeof moq !== 'number' || !Number.isInteger(moq) || moq < 1
    || moldFee === null || domesticFee === null
    || !Array.isArray(inputs.price_brackets) || inputs.price_brackets.length === 0
  ) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Invalid 1688 procurement quote inputs.' }
  }

  const brackets: { readonly minQty: number; readonly maxQty: number | null; readonly unitPrice: bigint; readonly unitPriceRaw: string }[] = []
  for (const rawBracket of inputs.price_brackets) {
    if (!isRecord(rawBracket)) return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Invalid price_bracket object.' }
    for (const k of Object.keys(rawBracket)) {
      if (k !== 'min_qty' && k !== 'max_qty' && k !== 'unit_price') {
        return { ok: false, code: 'UNEXPECTED_PROPERTY', message: `Unexpected price_bracket field: ${k}` }
      }
    }
    if (typeof rawBracket.unit_price === 'number') {
      return { ok: false, code: 'FLOAT_PRECISION_FORBIDDEN', message: 'Binary float forbidden in price_brackets.unit_price.' }
    }
    const minQ = rawBracket.min_qty
    const maxQ = rawBracket.max_qty === undefined || rawBracket.max_qty === null ? null : rawBracket.max_qty
    const uPrice = parseExactDecimal(rawBracket.unit_price, { requirePositive: true })
    if (
      typeof minQ !== 'number' || !Number.isInteger(minQ) || minQ < 1
      || (maxQ !== null && (typeof maxQ !== 'number' || !Number.isInteger(maxQ) || maxQ < minQ))
      || uPrice === null
    ) {
      return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Invalid price_bracket bounds or unit_price.' }
    }
    brackets.push({ minQty: minQ, maxQty: maxQ, unitPrice: uPrice.scaled, unitPriceRaw: uPrice.raw })
  }

  const moqSatisfied = orderQty >= moq
  let matched = brackets.find((b) => orderQty >= b.minQty && (b.maxQty === null || orderQty <= b.maxQty))
  if (matched === undefined && !moqSatisfied) {
    matched = [...brackets].sort((a, b) => a.minQty - b.minQty)[0]
  }
  if (matched === undefined) {
    return {
      ok: true,
      formulaVersion: DETERMINISTIC_FORMULA_VERSIONS.tiered_1688_procurement_quote,
      verdict: 'INDETERMINATE_MISSING_INPUT',
      reasonCode: 'NEED_INPUT',
      missingFields: ['price_brackets.matching_bracket'],
      outputs: null,
    }
  }

  const qtyScaled = decimalFromBigInt(BigInt(orderQty))
  const subtotalScaled = mulAndQuantizeScaled(qtyScaled, matched.unitPrice, 2)
  const totalScaled = divAndQuantizeScaled(
    subtotalScaled + moldFee.scaled + domesticFee.scaled,
    decimalFromBigInt(1n),
    2,
  )
  const landedUnitScaled = divAndQuantizeScaled(totalScaled, qtyScaled, 4)

  return {
    ok: true,
    formulaVersion: DETERMINISTIC_FORMULA_VERSIONS.tiered_1688_procurement_quote,
    verdict: moqSatisfied ? 'PASS' : 'FAIL',
    reasonCode: moqSatisfied ? 'OK' : 'MOQ_NOT_MET',
    missingFields: [],
    outputs: {
      moq_satisfied: moqSatisfied,
      applied_unit_price: matched.unitPriceRaw,
      subtotal_amount: formatScaledDecimal(subtotalScaled, 2),
      total_quote_amount: formatScaledDecimal(totalScaled, 2),
      total_quote_minor_units: minorUnitsFromScaled(totalScaled, currency),
      landed_unit_cost: formatScaledDecimal(landedUnitScaled, 4),
    },
  }
}

export function executeDeterministicCalculator(
  kind: DeterministicCalculatorKind,
  inputs: Readonly<Record<string, unknown>>,
  unitDeclarations: DeterministicUnitDeclarations,
  currency?: DeterministicCurrencyCode,
): DeterministicComputeResult {
  switch (kind) {
    case 'gross_margin_breakeven_roas':
      return computeGrossMarginBreakevenRoas(inputs, unitDeclarations, currency)
    case 'first_leg_dimensional_freight':
      return computeFirstLegDimensionalFreight(inputs, unitDeclarations, currency)
    case 'listing_compliance_threshold':
      return computeListingComplianceThreshold(inputs, unitDeclarations)
    case 'tiered_1688_procurement_quote':
      return computeTiered1688ProcurementQuote(inputs, unitDeclarations, currency)
  }
}

/**
 * Validates a full `CalculatorInvocation` wire/fixture record against `sage-deterministic-calculators-v1.schema.json`
 * AND cross-checks exact BigInt decimal output equality when `verdict` is `PASS` or `FAIL`.
 */
export function validateDeterministicCalculatorInvocation(
  raw: unknown,
):
  | { readonly ok: true; readonly record: DeterministicCalculatorInvocation }
  | { readonly ok: false; readonly code: DeterministicRefusalCode; readonly message: string } {
  if (!isRecord(raw)) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Invocation record must be a plain object.' }
  }
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_INVOCATION_KEYS.has(key)) {
      return { ok: false, code: 'UNEXPECTED_PROPERTY', message: `Unexpected top-level field: ${key}` }
    }
  }
  if (raw.schema_version !== DETERMINISTIC_CALCULATOR_SCHEMA_VERSION) {
    return { ok: false, code: 'INVALID_SCHEMA_VERSION', message: 'schema_version must be "1.0".' }
  }
  if (typeof raw.invocation_id !== 'string' || raw.invocation_id.trim() === '' || raw.invocation_id.length > 128) {
    return { ok: false, code: 'INVALID_INVOCATION_ID', message: 'invocation_id must be a non-empty string <= 128 chars.' }
  }
  if (!isDeterministicCalculatorKind(raw.calculator_kind)) {
    return { ok: false, code: 'INVALID_CALCULATOR_KIND', message: 'Unsupported calculator_kind.' }
  }
  if (
    typeof raw.formula_version !== 'string'
    || !FORMULA_VERSION_RE.test(raw.formula_version)
    || raw.formula_version !== DETERMINISTIC_FORMULA_VERSIONS[raw.calculator_kind]
  ) {
    return { ok: false, code: 'INVALID_FORMULA_VERSION', message: 'Missing or mismatched formula_version.' }
  }
  if (!isDeterministicCurrency(raw.currency)) {
    return { ok: false, code: 'MISSING_OR_INVALID_CURRENCY', message: 'Explicit supported currency is required.' }
  }
  const units = validateUnitDeclarations(raw.unit_declarations)
  if (units === null) {
    return { ok: false, code: 'INVALID_UNIT_DECLARATIONS', message: 'Non-empty valid unit_declarations required.' }
  }
  if (raw.llm_freehand_arithmetic_allowed !== false) {
    return { ok: false, code: 'LLM_FREEHAND_ARITHMETIC_FORBIDDEN', message: 'llm_freehand_arithmetic_allowed must be false.' }
  }
  if (typeof raw.input_snapshot_sha256 !== 'string' || !HEX_64_RE.test(raw.input_snapshot_sha256)) {
    return { ok: false, code: 'INVALID_INPUT_SNAPSHOT_DIGEST', message: 'input_snapshot_sha256 must be 64 lowercase hex chars.' }
  }
  if (!isRecord(raw.inputs)) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'inputs must be an object.' }
  }
  if (
    raw.verdict !== 'PASS'
    && raw.verdict !== 'FAIL'
    && raw.verdict !== 'INDETERMINATE_MISSING_INPUT'
  ) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Invalid verdict enum.' }
  }
  if (
    raw.reason_code !== undefined
    && (typeof raw.reason_code !== 'string' || !ALLOWED_REASON_CODES.has(raw.reason_code))
  ) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Invalid reason_code enum.' }
  }
  if (
    !Array.isArray(raw.missing_fields)
    || !raw.missing_fields.every((item) => typeof item === 'string' && item.trim() !== '')
    || new Set(raw.missing_fields).size !== raw.missing_fields.length
  ) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'missing_fields must be an array of unique non-empty strings.' }
  }

  if (raw.verdict === 'INDETERMINATE_MISSING_INPUT') {
    if (raw.outputs !== null || raw.missing_fields.length === 0) {
      return {
        ok: false,
        code: 'ABSTAIN_INVARIANT_VIOLATION',
        message: 'INDETERMINATE_MISSING_INPUT requires outputs === null and non-empty missing_fields.',
      }
    }
    const check = executeDeterministicCalculator(raw.calculator_kind, raw.inputs, units, raw.currency)
    if (!check.ok) return check
    if (check.verdict !== 'INDETERMINATE_MISSING_INPUT') {
      return { ok: false, code: 'ABSTAIN_INVARIANT_VIOLATION', message: 'Complete inputs must not abstain.' }
    }
    return { ok: true, record: raw as unknown as DeterministicCalculatorInvocation }
  }

  if (raw.outputs === null || !isRecord(raw.outputs) || raw.missing_fields.length > 0) {
    return {
      ok: false,
      code: 'OUTPUT_REQUIRED_FOR_DECIDED_VERDICT',
      message: 'PASS/FAIL verdict requires non-null outputs object and empty missing_fields.',
    }
  }

  const computed = executeDeterministicCalculator(raw.calculator_kind, raw.inputs, units, raw.currency)
  if (!computed.ok) return computed
  if (computed.verdict !== raw.verdict || JSON.stringify(computed.outputs) !== JSON.stringify(raw.outputs)) {
    return {
      ok: false,
      code: 'OUTPUT_MISMATCH',
      message: `Deterministically computed verdict/outputs did not match record for ${raw.invocation_id}.`,
    }
  }

  return { ok: true, record: raw as unknown as DeterministicCalculatorInvocation }
}
