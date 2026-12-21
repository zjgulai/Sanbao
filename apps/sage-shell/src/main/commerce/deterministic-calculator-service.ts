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
  type DeterministicRefusalCode,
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

  const computed = executeDeterministicCalculator(kind, rawArgs.inputs, units, rawArgs.currency)
  if (!computed.ok) return computed

  const snapshotSha = sha256Hex(Buffer.from(canonicalJson(rawArgs.inputs), 'utf8'))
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
    inputs: rawArgs.inputs,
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
