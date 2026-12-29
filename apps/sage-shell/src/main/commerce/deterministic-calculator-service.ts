/**
 * W2-2a: Main-process execution service & MCP tool definitions for the four constitutional
 * deterministic calculators (`sage-deterministic-calculators-v1.schema.json`).
 *
 * Bridges pure `domain/deterministic-calculators.ts` with canonical JSON `input_snapshot_sha256`
 * stamping and stdio MCP `sage-commerce-operators` dispatch so all authorized expert seats can
 * invoke exact decimal calculators mid-turn without LLM mental arithmetic.
 */
import { canonicalJson } from '../../base/canonical-json.js'
import { isRecord } from '../../base/record.js'
import {
  DETERMINISTIC_CALCULATOR_KINDS,
  DETERMINISTIC_CALCULATOR_SCHEMA_VERSION,
  DETERMINISTIC_CURRENCIES,
  DETERMINISTIC_FORMULA_VERSIONS,
  executeDeterministicCalculator,
  isDeterministicCalculatorKind,
  isDeterministicCurrency,
  validateUnitDeclarations,
  type DeterministicCalculatorInvocation,
  type DeterministicCalculatorKind,
  type DeterministicCurrencyCode,
  type DeterministicRefusalCode,
  type DeterministicUnitDeclarations,
} from '../../domain/deterministic-calculators.js'
import { sha256Hex } from '../../profile/digest.js'

export type DeterministicCalculatorServiceOutcome =
  | {
    readonly ok: true
    readonly invocation: DeterministicCalculatorInvocation
    /** Convenience mirror of `invocation.missing_fields` for tool callers checking `missing_inputs`. */
    readonly missing_inputs: readonly string[]
  }
  | {
    readonly ok: false
    readonly code: DeterministicRefusalCode
    readonly message: string
  }

export const DETERMINISTIC_CALCULATOR_MCP_TOOL_DEFINITIONS = [
  {
    name: 'gross_margin_breakeven_roas',
    description:
      '确定性核算毛利、净毛利率与保本 ROAS（calc-margin-roas-v1.0.0）：强制显式币种/单位与十进制字符串输入，缺依据返回 INDETERMINATE_MISSING_INPUT，严禁心算或默认估算。',
    inputSchema: {
      type: 'object',
      required: ['currency', 'unit_declarations', 'inputs'],
      properties: {
        invocation_id: { type: 'string', description: '可选调用追踪 ID' },
        currency: { type: 'string', enum: DETERMINISTIC_CURRENCIES, description: '显式币种代码' },
        unit_declarations: {
          type: 'object',
          properties: { quantity_unit: { type: 'string', enum: ['piece', 'carton', 'set'] } },
        },
        inputs: {
          type: 'object',
          properties: {
            selling_price: { type: 'string', description: '到手净售价（十进制字符串）' },
            landed_cogs: { type: 'string', description: '单件到仓成本（十进制字符串）' },
            platform_referral_fee: { type: 'string', description: '平台佣金（十进制字符串）' },
            fulfillment_fee: { type: 'string', description: '尾程履约费（十进制字符串）' },
            return_reserve: { type: 'string', description: '退货损耗预留额（十进制字符串）' },
            min_target_margin_pct: { type: 'string', description: '目标毛利率下限百分比（十进制字符串）' },
          },
        },
      },
    },
  },
  {
    name: 'first_leg_dimensional_freight',
    description:
      '确定性核算头程材积重、计费重与阶梯总运费（calc-dim-freight-v1.0.0）：强制显式长度/重量单位与十进制字符串，缺箱规或材积除数返回 INDETERMINATE_MISSING_INPUT。',
    inputSchema: {
      type: 'object',
      required: ['currency', 'unit_declarations', 'inputs'],
      properties: {
        invocation_id: { type: 'string', description: '可选调用追踪 ID' },
        currency: { type: 'string', enum: DETERMINISTIC_CURRENCIES, description: '显式运费币种' },
        unit_declarations: {
          type: 'object',
          properties: {
            length_unit: { type: 'string', enum: ['cm', 'mm', 'in'] },
            weight_unit: { type: 'string', enum: ['kg', 'g', 'lb'] },
            quantity_unit: { type: 'string', enum: ['piece', 'carton', 'set'] },
          },
        },
        inputs: {
          type: 'object',
          properties: {
            carton_length: { type: 'string' },
            carton_width: { type: 'string' },
            carton_height: { type: 'string' },
            actual_weight_per_carton: { type: 'string' },
            carton_count: { type: 'integer', minimum: 1 },
            dimensional_divisor: { type: 'string', description: '渠道材积除数（如 "5000" 或 "6000"）' },
            fixed_surcharge: { type: 'string' },
            rate_tiers: { type: 'array' },
          },
        },
      },
    },
  },
  {
    name: 'listing_compliance_threshold',
    description:
      '确定性裁决平台商品页硬性尺寸（最长边、长+围度）、重量与标题字符上限合规性（calc-listing-compliance-v1.0.0），输出命中违规规则编码。',
    inputSchema: {
      type: 'object',
      required: ['currency', 'unit_declarations', 'inputs'],
      properties: {
        invocation_id: { type: 'string' },
        currency: { type: 'string', enum: DETERMINISTIC_CURRENCIES },
        unit_declarations: {
          type: 'object',
          properties: {
            length_unit: { type: 'string', enum: ['cm', 'mm', 'in'] },
            weight_unit: { type: 'string', enum: ['kg', 'g', 'lb'] },
          },
        },
        inputs: {
          type: 'object',
          properties: {
            marketplace: { type: 'string', enum: ['US', 'DE', 'UK', 'JP', 'FR', 'SHOPIFY_GLOBAL'] },
            package_length: { type: 'string' },
            package_width: { type: 'string' },
            package_height: { type: 'string' },
            package_weight: { type: 'string' },
            max_allowed_longest_side: { type: 'string' },
            max_allowed_length_plus_girth: { type: 'string' },
            max_allowed_weight: { type: 'string' },
            title_char_length: { type: 'integer', minimum: 1 },
            max_allowed_title_chars: { type: 'integer', minimum: 1 },
          },
        },
      },
    },
  },
  {
    name: 'tiered_1688_procurement_quote',
    description:
      '确定性核算 1688 阶梯采购报价、MOQ 起订量满足度、模具/打样与国内运费分摊后的综合单件成本（calc-1688-tiered-v1.0.0）。',
    inputSchema: {
      type: 'object',
      required: ['currency', 'unit_declarations', 'inputs'],
      properties: {
        invocation_id: { type: 'string' },
        currency: { type: 'string', enum: DETERMINISTIC_CURRENCIES },
        unit_declarations: {
          type: 'object',
          properties: { quantity_unit: { type: 'string', enum: ['piece', 'carton', 'set'] } },
        },
        inputs: {
          type: 'object',
          properties: {
            order_qty: { type: 'integer', minimum: 1 },
            moq: { type: 'integer', minimum: 1 },
            mold_or_setup_fee: { type: 'string' },
            domestic_freight_fee: { type: 'string' },
            price_brackets: { type: 'array' },
          },
        },
      },
    },
  },
] as const

const DETERMINISTIC_KIND_SET = new Set<string>(DETERMINISTIC_CALCULATOR_KINDS)

const STRICT_DECIMAL_CORE_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/u
const STRICT_POSITIVE_INT_CORE_RE = /^[1-9]\d*$/u
const PAIRED_DOUBLE_QUOTE_RE = /^"([^"]*)"$/u
const PAIRED_SINGLE_QUOTE_RE = /^'([^']*)'$/u
const MISSING_SENTINEL_RE = /^(?:—|null|n\/a)$/iu

const CURRENCY_TOKEN_MAP: Readonly<Record<string, readonly DeterministicCurrencyCode[]>> = {
  '¥': ['CNY', 'JPY'],
  '￥': ['CNY', 'JPY'],
  $: ['USD'],
  '€': ['EUR'],
  '£': ['GBP'],
  元: ['CNY'],
  USD: ['USD'],
  EUR: ['EUR'],
  GBP: ['GBP'],
  CNY: ['CNY'],
  RMB: ['CNY'],
  JPY: ['JPY'],
  CAD: ['CAD'],
  AUD: ['AUD'],
}

const CURRENCY_PREFIX_RE = /^(-?)(¥|￥|\$|€|£|元|USD|EUR|GBP|CNY|RMB|JPY|CAD|AUD)\s*(.+)$/iu
const CURRENCY_SUFFIX_RE = /^(.+?)\s*(¥|￥|\$|€|£|元|USD|EUR|GBP|CNY|RMB|JPY|CAD|AUD)$/iu
const LENGTH_UNIT_SUFFIX_RE = /^(.+?)\s*(cm|mm|in)$/iu
const WEIGHT_UNIT_SUFFIX_RE = /^(.+?)\s*(kg|g|lb)$/iu
const RATE_WEIGHT_UNIT_SUFFIX_RE = /^(.+?)\s*\/\s*(kg|g|lb)$/iu
const PERCENT_SUFFIX_RE = /^(.+?)\s*%$/u
const INT_UNIT_SUFFIX_RE = /^(.+?)\s*(?:箱|件|个|套|字符|字|pcs?|pieces?|cartons?|sets?|units?|chars?)$/iu

export interface NoisyDecimalSanitizeOptions {
  readonly allowCurrency?: boolean
  readonly expectedCurrency?: DeterministicCurrencyCode
  readonly unitKind?: 'length' | 'weight' | 'rate-weight' | 'percent'
  readonly allowedUnits?: readonly string[]
}

function currencyTokenMatches(token: string, expected: DeterministicCurrencyCode | undefined): boolean {
  const key = token.length === 1 ? token : token.toUpperCase()
  const mapped = CURRENCY_TOKEN_MAP[key]
  if (mapped === undefined) return false
  return expected === undefined || mapped.includes(expected)
}

function unwrapPairedQuotes(raw: string): { readonly text: string; readonly quoted: boolean } {
  const dq = PAIRED_DOUBLE_QUOTE_RE.exec(raw)
  if (dq !== null) return { text: dq[1]!.trim(), quoted: true }
  const sq = PAIRED_SINGLE_QUOTE_RE.exec(raw)
  if (sq !== null) return { text: sq[1]!.trim(), quoted: true }
  return { text: raw, quoted: false }
}

/**
 * Tolerantly strips explicit LLM formatting noise (paired quotes, matching currency tokens,
 * matching unit suffixes) while keeping JS numbers and bare malformed/leading-space strings
 * untouched so domain-layer strict validation still rejects them.
 */
export function stripNoisyDecimalString(value: unknown, options: NoisyDecimalSanitizeOptions = {}): unknown {
  if (typeof value !== 'string') return value
  const unwrapped = unwrapPairedQuotes(value)
  if (unwrapped.quoted) {
    if (unwrapped.text === '' || MISSING_SENTINEL_RE.test(unwrapped.text)) return ''
  } else if (MISSING_SENTINEL_RE.test(unwrapped.text)) {
    return ''
  }

  let work = unwrapped.text
  let stripped = unwrapped.quoted

  if (options.unitKind === 'rate-weight') {
    const rateMatch = RATE_WEIGHT_UNIT_SUFFIX_RE.exec(work)
    if (rateMatch !== null) {
      const unit = rateMatch[2]!.toLowerCase()
      const allowed = options.allowedUnits ?? ['kg', 'g', 'lb']
      if (!allowed.includes(unit)) return value
      work = rateMatch[1]!
      stripped = true
    }
  } else if (options.unitKind === 'length' || options.unitKind === 'weight') {
    const re = options.unitKind === 'length' ? LENGTH_UNIT_SUFFIX_RE : WEIGHT_UNIT_SUFFIX_RE
    const unitMatch = re.exec(work)
    if (unitMatch !== null) {
      const unit = unitMatch[2]!.toLowerCase()
      const allowed = options.allowedUnits ?? (options.unitKind === 'length' ? ['cm', 'mm', 'in'] : ['kg', 'g', 'lb'])
      if (!allowed.includes(unit)) return value
      work = unitMatch[1]!
      stripped = true
    }
  } else if (options.unitKind === 'percent') {
    const pctMatch = PERCENT_SUFFIX_RE.exec(work)
    if (pctMatch !== null) {
      work = pctMatch[1]!
      stripped = true
    }
  }

  if (options.allowCurrency === true) {
    const prefixMatch = CURRENCY_PREFIX_RE.exec(work)
    if (prefixMatch !== null) {
      if (!currencyTokenMatches(prefixMatch[2]!, options.expectedCurrency)) return value
      const sign = prefixMatch[1]!
      const rest = prefixMatch[3]!
      if (sign === '-' && rest.startsWith('-')) return value
      work = `${sign}${rest}`
      stripped = true
    }
    const suffixMatch = CURRENCY_SUFFIX_RE.exec(work)
    if (suffixMatch !== null) {
      if (!currencyTokenMatches(suffixMatch[2]!, options.expectedCurrency)) return value
      work = suffixMatch[1]!
      stripped = true
    }
  }

  if (!stripped) return value
  const core = work.trim()
  return STRICT_DECIMAL_CORE_RE.test(core) ? core : value
}

export function stripNoisyIntegerValue(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const unwrapped = unwrapPairedQuotes(value)
  if (unwrapped.quoted) {
    if (unwrapped.text === '' || MISSING_SENTINEL_RE.test(unwrapped.text)) return ''
  } else if (MISSING_SENTINEL_RE.test(unwrapped.text)) {
    return ''
  }
  let work = unwrapped.text
  const unitMatch = INT_UNIT_SUFFIX_RE.exec(work)
  if (unitMatch !== null) {
    work = unitMatch[1]!
  }
  const core = unwrapped.quoted || unitMatch !== null ? work.trim() : work
  if (!STRICT_POSITIVE_INT_CORE_RE.test(core)) return value
  const parsed = Number(core)
  return Number.isSafeInteger(parsed) ? parsed : value
}

const LENGTH_INPUT_FIELDS = new Set([
  'carton_length',
  'carton_width',
  'carton_height',
  'package_length',
  'package_width',
  'package_height',
  'max_allowed_longest_side',
  'max_allowed_length_plus_girth',
])
const WEIGHT_INPUT_FIELDS = new Set([
  'actual_weight_per_carton',
  'package_weight',
  'max_allowed_weight',
])
const CURRENCY_INPUT_FIELDS = new Set([
  'selling_price',
  'landed_cogs',
  'platform_referral_fee',
  'fulfillment_fee',
  'return_reserve',
  'fixed_surcharge',
  'mold_or_setup_fee',
  'domestic_freight_fee',
])
const INT_INPUT_FIELDS = new Set([
  'carton_count',
  'order_qty',
  'moq',
  'title_char_length',
  'max_allowed_title_chars',
])

export function sanitizeNoisyCalculatorInputs(
  kind: DeterministicCalculatorKind,
  inputs: Readonly<Record<string, unknown>>,
  units: DeterministicUnitDeclarations,
  currency: DeterministicCurrencyCode,
): Record<string, unknown> {
  const allowedLength = units.length_unit === undefined ? ['cm', 'mm', 'in'] : [units.length_unit]
  const allowedWeight = units.weight_unit === undefined ? ['kg', 'g', 'lb'] : [units.weight_unit]
  const out: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(inputs)) {
    if (LENGTH_INPUT_FIELDS.has(key)) {
      out[key] = stripNoisyDecimalString(val, { unitKind: 'length', allowedUnits: allowedLength })
    } else if (WEIGHT_INPUT_FIELDS.has(key)) {
      out[key] = stripNoisyDecimalString(val, { unitKind: 'weight', allowedUnits: allowedWeight })
    } else if (key === 'min_target_margin_pct') {
      out[key] = stripNoisyDecimalString(val, { unitKind: 'percent' })
    } else if (CURRENCY_INPUT_FIELDS.has(key)) {
      out[key] = stripNoisyDecimalString(val, { allowCurrency: true, expectedCurrency: currency })
    } else if (key === 'dimensional_divisor') {
      out[key] = stripNoisyDecimalString(val)
    } else if (INT_INPUT_FIELDS.has(key)) {
      out[key] = stripNoisyIntegerValue(val)
    } else if (kind === 'first_leg_dimensional_freight' && key === 'rate_tiers' && Array.isArray(val)) {
      out[key] = val.map((tier) => {
        if (!isRecord(tier)) return tier
        const cleanTier: Record<string, unknown> = { ...tier }
        if ('min_weight' in cleanTier) {
          cleanTier.min_weight = stripNoisyDecimalString(cleanTier.min_weight, { unitKind: 'weight', allowedUnits: allowedWeight })
        }
        if ('max_weight' in cleanTier) {
          cleanTier.max_weight = stripNoisyDecimalString(cleanTier.max_weight, { unitKind: 'weight', allowedUnits: allowedWeight })
        }
        if ('rate_per_unit_weight' in cleanTier) {
          cleanTier.rate_per_unit_weight = stripNoisyDecimalString(cleanTier.rate_per_unit_weight, {
            allowCurrency: true,
            expectedCurrency: currency,
            unitKind: 'rate-weight',
            allowedUnits: allowedWeight,
          })
        }
        return cleanTier
      })
    } else if (kind === 'tiered_1688_procurement_quote' && key === 'price_brackets' && Array.isArray(val)) {
      out[key] = val.map((bracket) => {
        if (!isRecord(bracket)) return bracket
        const cleanBracket: Record<string, unknown> = { ...bracket }
        if ('min_qty' in cleanBracket) cleanBracket.min_qty = stripNoisyIntegerValue(cleanBracket.min_qty)
        if ('max_qty' in cleanBracket) cleanBracket.max_qty = stripNoisyIntegerValue(cleanBracket.max_qty)
        if ('unit_price' in cleanBracket) {
          cleanBracket.unit_price = stripNoisyDecimalString(cleanBracket.unit_price, {
            allowCurrency: true,
            expectedCurrency: currency,
          })
        }
        return cleanBracket
      })
    } else {
      out[key] = val
    }
  }
  return out
}

export function isDeterministicCalculatorToolName(name: string): name is DeterministicCalculatorKind {
  return DETERMINISTIC_KIND_SET.has(name)
}

export function invokeDeterministicCalculatorTool(
  kind: DeterministicCalculatorKind,
  rawArgs: unknown,
): DeterministicCalculatorServiceOutcome {
  if (!isDeterministicCalculatorKind(kind)) {
    return { ok: false, code: 'INVALID_CALCULATOR_KIND', message: 'Unknown calculator kind' }
  }
  if (!isRecord(rawArgs)) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'Tool arguments must be a JSON object.' }
  }
  if (
    rawArgs.llm_freehand_arithmetic_allowed !== undefined
    && rawArgs.llm_freehand_arithmetic_allowed !== false
  ) {
    return {
      ok: false,
      code: 'LLM_FREEHAND_ARITHMETIC_FORBIDDEN',
      message: 'llm_freehand_arithmetic_allowed must be false.',
    }
  }
  if (!isDeterministicCurrency(rawArgs.currency)) {
    return {
      ok: false,
      code: 'MISSING_OR_INVALID_CURRENCY',
      message: 'Explicit currency code (USD/EUR/GBP/CNY/JPY/CAD/AUD) is required.',
    }
  }
  const units = validateUnitDeclarations(rawArgs.unit_declarations)
  if (units === null) {
    return {
      ok: false,
      code: 'INVALID_UNIT_DECLARATIONS',
      message: 'Explicit non-empty unit_declarations object is required.',
    }
  }
  if (!isRecord(rawArgs.inputs)) {
    return { ok: false, code: 'INVALID_INPUT_VALUE', message: 'inputs object is required.' }
  }
  const expectedFormula = DETERMINISTIC_FORMULA_VERSIONS[kind]
  if (rawArgs.formula_version !== undefined && rawArgs.formula_version !== expectedFormula) {
    return { ok: false, code: 'INVALID_FORMULA_VERSION', message: `formula_version must be ${expectedFormula}.` }
  }

  const sanitizedInputs = sanitizeNoisyCalculatorInputs(kind, rawArgs.inputs, units, rawArgs.currency)
  const computed = executeDeterministicCalculator(kind, sanitizedInputs, units, rawArgs.currency)
  if (!computed.ok) return computed

  const snapshotSha = sha256Hex(Buffer.from(canonicalJson(sanitizedInputs), 'utf8'))
  const invocationId =
    typeof rawArgs.invocation_id === 'string' && rawArgs.invocation_id.trim() !== '' && rawArgs.invocation_id.length <= 128
      ? rawArgs.invocation_id.trim()
      : `calc-${kind}-${snapshotSha.slice(0, 12)}`

  const invocation: DeterministicCalculatorInvocation = {
    schema_version: DETERMINISTIC_CALCULATOR_SCHEMA_VERSION,
    invocation_id: invocationId,
    calculator_kind: kind,
    formula_version: computed.formulaVersion,
    currency: rawArgs.currency,
    unit_declarations: units,
    llm_freehand_arithmetic_allowed: false,
    input_snapshot_sha256: snapshotSha,
    inputs: sanitizedInputs,
    verdict: computed.verdict,
    reason_code: computed.reasonCode,
    missing_fields: computed.missingFields,
    outputs: computed.outputs,
  }

  return {
    ok: true,
    invocation,
    missing_inputs: computed.missingFields,
  }
}
