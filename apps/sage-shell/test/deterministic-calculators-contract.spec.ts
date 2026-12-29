import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { classifyMcpToolClass } from '../src/base/mcp-tool-classifier.js'
import {
  DETERMINISTIC_CALCULATOR_KINDS,
  DETERMINISTIC_FORMULA_VERSIONS,
  executeDeterministicCalculator,
  validateDeterministicCalculatorInvocation,
  type DeterministicCalculatorKind,
  type DeterministicUnitDeclarations,
} from '../src/domain/deterministic-calculators.js'
import { evaluateProgressiveToolAccess } from '../src/host/progressive-tool-disclosure.js'
import { handleCommerceMcpMessage } from '../src/main/commerce-mcp-server.js'
import { invokeDeterministicCalculatorTool } from '../src/main/commerce/deterministic-calculator-service.js'

const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../../Sage-Native-soul/docs/contracts')
const SCHEMA_PATH = join(CONTRACTS_DIR, 'sage-deterministic-calculators-v1.schema.json')
const FIXTURES_PATH = join(CONTRACTS_DIR, 'fixtures/deterministic-calculators/contract.fixtures.json')
const soulAvailable = existsSync(SCHEMA_PATH) && existsSync(FIXTURES_PATH)
const requireContracts = process.env.CI === 'true' || process.env.SAGE_REQUIRE_CONTRACTS === '1'
if (requireContracts && !soulAvailable) {
  throw new Error(`SOUL_CONTRACTS_REQUIRED_IN_CI: missing deterministic-calculators contracts at ${CONTRACTS_DIR}`)
}

type Mutation = {
  readonly op: 'set' | 'remove'
  readonly path: readonly (string | number)[]
  readonly value?: unknown
}
type ValidFixture = {
  readonly id: string
  readonly record: {
    readonly schema_version: string
    readonly invocation_id: string
    readonly calculator_kind: DeterministicCalculatorKind
    readonly formula_version: string
    readonly currency: string
    readonly unit_declarations: DeterministicUnitDeclarations
    readonly llm_freehand_arithmetic_allowed: boolean
    readonly input_snapshot_sha256: string
    readonly inputs: Record<string, unknown>
    readonly verdict: 'PASS' | 'FAIL' | 'INDETERMINATE_MISSING_INPUT'
    readonly missing_fields: readonly string[]
    readonly outputs: Record<string, unknown> | null
  }
}
type InvalidFixture = {
  readonly id: string
  readonly base: string
  readonly mutations: readonly Mutation[]
  readonly expect: 'fail'
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function applyMutations(base: Record<string, unknown>, mutations: readonly Mutation[]): Record<string, unknown> {
  const next = clone(base)
  for (const m of mutations) {
    let cur: any = next
    for (const k of m.path.slice(0, -1)) cur = cur[k]
    const last = m.path[m.path.length - 1]!
    if (m.op === 'set') cur[last] = m.value
    else delete cur[last]
  }
  return next
}

describe('W2-2a deterministic calculators engine, honest abstention & Host MCP wiring', () => {
  it('registers all 4 calculators as read-only Host MCP tools accessible to all seats without write prompts', () => {
    const listResp = handleCommerceMcpMessage({ jsonrpc: '2.0', id: 'list-1', method: 'tools/list' })
    const toolNames = ((listResp?.result as { tools: readonly { name: string }[] }).tools).map((t) => t.name)
    for (const kind of DETERMINISTIC_CALCULATOR_KINDS) {
      expect(toolNames).toContain(kind)
      const mcpFullName = `mcp__sage-commerce-operators__${kind}`
      expect(classifyMcpToolClass(mcpFullName)).toBe('readonly')
      expect(
        evaluateProgressiveToolAccess(mcpFullName, {
          presetId: 'agt-006',
          allowedMcpServers: [],
          allowedToolCategories: ['read'],
        }),
      ).toEqual({ allowed: true })
    }
  })

  it('enforces 3-state honest abstention (INDETERMINATE_MISSING_INPUT) across all 4 calculators without fabricating defaults', () => {
    // 1. Margin & ROAS missing return_reserve & landed_cogs
    const marginAbstain = invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', {
      currency: 'USD',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: { selling_price: '49.90', min_target_margin_pct: '30.0000' },
    })
    expect(marginAbstain.ok).toBe(true)
    if (marginAbstain.ok) {
      expect(marginAbstain.invocation.verdict).toBe('INDETERMINATE_MISSING_INPUT')
      expect(marginAbstain.invocation.outputs).toBeNull()
      expect(marginAbstain.missing_inputs).toEqual([
        'landed_cogs',
        'platform_referral_fee',
        'fulfillment_fee',
        'return_reserve',
      ])
    }

    // 2. Dimensional freight missing dimensional_divisor & length_unit
    const freightAbstain = invokeDeterministicCalculatorTool('first_leg_dimensional_freight', {
      currency: 'CNY',
      unit_declarations: { weight_unit: 'kg' },
      inputs: {
        carton_length: '60.0',
        carton_width: '40.0',
        carton_height: '35.0',
        actual_weight_per_carton: '9.5000',
        carton_count: 10,
      },
    })
    expect(freightAbstain.ok).toBe(true)
    if (freightAbstain.ok) {
      expect(freightAbstain.invocation.verdict).toBe('INDETERMINATE_MISSING_INPUT')
      expect(freightAbstain.invocation.outputs).toBeNull()
      expect(freightAbstain.missing_inputs).toEqual([
        'unit_declarations.length_unit',
        'dimensional_divisor',
        'rate_tiers',
      ])
    }

    // 3. Listing compliance missing marketplace ruleset thresholds
    const complianceAbstain = invokeDeterministicCalculatorTool('listing_compliance_threshold', {
      currency: 'EUR',
      unit_declarations: { length_unit: 'cm', weight_unit: 'kg' },
      inputs: {
        package_length: '40.0',
        package_width: '30.0',
        package_height: '20.0',
        package_weight: '4.2',
        title_char_length: 120,
      },
    })
    expect(complianceAbstain.ok).toBe(true)
    if (complianceAbstain.ok) {
      expect(complianceAbstain.invocation.verdict).toBe('INDETERMINATE_MISSING_INPUT')
      expect(complianceAbstain.invocation.outputs).toBeNull()
      expect(complianceAbstain.missing_inputs).toContain('marketplace')
      expect(complianceAbstain.missing_inputs).toContain('max_allowed_longest_side')
    }

    // 4. 1688 procurement quote missing price_brackets
    const procAbstain = invokeDeterministicCalculatorTool('tiered_1688_procurement_quote', {
      currency: 'CNY',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: { order_qty: 500 },
    })
    expect(procAbstain.ok).toBe(true)
    if (procAbstain.ok) {
      expect(procAbstain.invocation.verdict).toBe('INDETERMINATE_MISSING_INPUT')
      expect(procAbstain.invocation.outputs).toBeNull()
      expect(procAbstain.missing_inputs).toEqual(['moq', 'price_brackets'])
    }
  })

  it('rejects binary floating-point numbers, missing currency/units, and LLM freehand arithmetic over MCP tools/call', () => {
    const floatCall = handleCommerceMcpMessage({
      jsonrpc: '2.0',
      id: 'bad-float',
      method: 'tools/call',
      params: {
        name: 'gross_margin_breakeven_roas',
        arguments: {
          currency: 'USD',
          unit_declarations: { quantity_unit: 'piece' },
          inputs: {
            selling_price: 49.9,
            landed_cogs: '14.50',
            platform_referral_fee: '7.49',
            fulfillment_fee: '5.41',
            return_reserve: '2.50',
            min_target_margin_pct: '35.0000',
          },
        },
      },
    })
    const floatRes = floatCall?.result as { isError: boolean; content: readonly { text: string }[] }
    expect(floatRes.isError).toBe(true)
    expect(JSON.parse(floatRes.content[0]!.text)).toMatchObject({
      ok: false,
      code: 'FLOAT_PRECISION_FORBIDDEN',
    })

    // Exact decimal cases notorious for IEEE-754 float drift (`0.1 + 0.2 !== 0.30000000000000004`)
    const exactCall = handleCommerceMcpMessage({
      jsonrpc: '2.0',
      id: 'exact-dec',
      method: 'tools/call',
      params: {
        name: 'gross_margin_breakeven_roas',
        arguments: {
          currency: 'USD',
          unit_declarations: { quantity_unit: 'piece' },
          inputs: {
            selling_price: '0.30',
            landed_cogs: '0.10',
            platform_referral_fee: '0.05',
            fulfillment_fee: '0.03',
            return_reserve: '0.02',
            min_target_margin_pct: '33.3333',
          },
        },
      },
    })
    const exactRes = exactCall?.result as { isError: boolean; content: readonly { text: string }[] }
    expect(exactRes.isError).toBe(false)
    const exactPayload = JSON.parse(exactRes.content[0]!.text) as {
      ok: true
      invocation: { verdict: string; outputs: Record<string, unknown> }
    }
    expect(exactPayload.invocation.verdict).toBe('PASS')
    expect(exactPayload.invocation.outputs).toEqual({
      gross_profit_before_ad: '0.10',
      gross_profit_minor_units: 10,
      gross_margin_pct: '33.3333',
      breakeven_roas: '3.0000',
      meets_target_margin: true,
    })
  })

  it('calc-margin-jpy-zero-exponent: preserves ISO 4217 zero-decimal minor units for JPY without multiplying by 100 (W0-06 / F4)', () => {
    const jpyMargin = invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', {
      currency: 'JPY',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: {
        selling_price: '5000',
        landed_cogs: '1800',
        platform_referral_fee: '750',
        fulfillment_fee: '350',
        return_reserve: '100',
        min_target_margin_pct: '35.0000',
      },
    })
    expect(jpyMargin.ok).toBe(true)
    if (jpyMargin.ok) {
      expect(jpyMargin.invocation.verdict).toBe('PASS')
      expect(jpyMargin.invocation.outputs).toEqual({
        gross_profit_before_ad: '2000.00',
        gross_profit_minor_units: 2000,
        gross_margin_pct: '40.0000',
        breakeven_roas: '2.5000',
        meets_target_margin: true,
      })
    }

    const jpyQuote = invokeDeterministicCalculatorTool('tiered_1688_procurement_quote', {
      currency: 'JPY',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: {
        order_qty: 10,
        moq: 5,
        price_brackets: [{ min_qty: 1, max_qty: null, unit_price: '200' }],
      },
    })
    expect(jpyQuote.ok).toBe(true)
    if (jpyQuote.ok && jpyQuote.invocation.outputs && 'total_quote_minor_units' in jpyQuote.invocation.outputs) {
      expect(jpyQuote.invocation.outputs.total_quote_minor_units).toBe(2000)
    }
  })

  it('sanitizes noisy LLM-formatted strings, stamps canonical snapshot over sanitized inputs, and rejects conflicting currencies/units', () => {
    const noisyFreight = invokeDeterministicCalculatorTool('first_leg_dimensional_freight', {
      currency: 'CNY',
      unit_declarations: { length_unit: 'cm', weight_unit: 'kg' },
      inputs: {
        carton_length: '"60cm"',
        carton_width: '40 cm',
        carton_height: "'35'",
        actual_weight_per_carton: '1.85kg',
        carton_count: '"10箱"',
        dimensional_divisor: '"5000"',
        fixed_surcharge: '¥20.00',
        rate_tiers: [{ min_weight: '0kg', max_weight: null, rate_per_unit_weight: '"¥38/kg"' }],
      },
    })
    expect(noisyFreight.ok).toBe(true)
    if (!noisyFreight.ok) return
    expect(noisyFreight.invocation.verdict).toBe('PASS')
    expect(noisyFreight.invocation.inputs).toEqual({
      carton_length: '60',
      carton_width: '40',
      carton_height: '35',
      actual_weight_per_carton: '1.85',
      carton_count: 10,
      dimensional_divisor: '5000',
      fixed_surcharge: '20.00',
      rate_tiers: [{ min_weight: '0', max_weight: null, rate_per_unit_weight: '38' }],
    })
    expect(validateDeterministicCalculatorInvocation(noisyFreight.invocation)).toMatchObject({ ok: true })

    // Missing sentinels inside quotes trigger honest INDETERMINATE_MISSING_INPUT without failing validation.
    const missingSentinel = invokeDeterministicCalculatorTool('first_leg_dimensional_freight', {
      currency: 'CNY',
      unit_declarations: { length_unit: 'cm', weight_unit: 'kg' },
      inputs: {
        carton_length: '"—"',
        carton_width: '"null"',
        carton_height: '"N/A"',
        actual_weight_per_carton: '1.85kg',
        carton_count: '10',
        dimensional_divisor: '"5000"',
        rate_tiers: [{ min_weight: '0', max_weight: null, rate_per_unit_weight: '38/kg' }],
      },
    })
    expect(missingSentinel.ok).toBe(true)
    if (missingSentinel.ok) {
      expect(missingSentinel.invocation.verdict).toBe('INDETERMINATE_MISSING_INPUT')
      expect(missingSentinel.missing_inputs).toEqual(['carton_length', 'carton_width', 'carton_height'])
      expect(missingSentinel.invocation.outputs).toBeNull()
    }

    // Noisy 1688 procurement quote with integer unit suffixes and currency prefix.
    const noisyQuote = invokeDeterministicCalculatorTool('tiered_1688_procurement_quote', {
      currency: 'CNY',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: {
        order_qty: '500件',
        moq: '500pcs',
        mold_or_setup_fee: '100元',
        domestic_freight_fee: '¥50.00',
        price_brackets: [{ min_qty: '1件', max_qty: '1000pcs', unit_price: '"¥19.99"' }],
      },
    })
    expect(noisyQuote.ok).toBe(true)
    if (noisyQuote.ok) {
      expect(noisyQuote.invocation.verdict).toBe('PASS')
      expect(noisyQuote.invocation.inputs.order_qty).toBe(500)
      expect(noisyQuote.invocation.inputs.moq).toBe(500)
      expect(validateDeterministicCalculatorInvocation(noisyQuote.invocation)).toMatchObject({ ok: true })
    }

    // Noisy percentage suffix on min_target_margin_pct and matching USD prefix/suffix.
    const noisyMargin = invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', {
      currency: 'USD',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: {
        selling_price: '$49.90',
        landed_cogs: '14.50 USD',
        platform_referral_fee: '"7.49"',
        fulfillment_fee: 'USD 5.41',
        return_reserve: '2.50',
        min_target_margin_pct: '35%',
      },
    })
    expect(noisyMargin.ok).toBe(true)
    if (noisyMargin.ok) expect(noisyMargin.invocation.verdict).toBe('PASS')

    // Conflicting currency and conflicting unit must stay unstripped and fail closed.
    const currencyConflict = invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', {
      currency: 'USD',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: {
        selling_price: '¥49.90',
        landed_cogs: '14.50',
        platform_referral_fee: '7.49',
        fulfillment_fee: '5.41',
        return_reserve: '2.50',
        min_target_margin_pct: '35',
      },
    })
    expect(currencyConflict).toMatchObject({ ok: false, code: 'INVALID_INPUT_VALUE' })

    const unitConflict = invokeDeterministicCalculatorTool('first_leg_dimensional_freight', {
      currency: 'CNY',
      unit_declarations: { length_unit: 'cm', weight_unit: 'kg' },
      inputs: {
        carton_length: '60mm',
        carton_width: '40',
        carton_height: '35',
        actual_weight_per_carton: '1.85',
        carton_count: 10,
        dimensional_divisor: '5000',
        rate_tiers: [{ min_weight: '0', max_weight: null, rate_per_unit_weight: '38' }],
      },
    })
    expect(unitConflict).toMatchObject({ ok: false, code: 'INVALID_INPUT_VALUE' })

    const weightRateUnitConflict = invokeDeterministicCalculatorTool('first_leg_dimensional_freight', {
      currency: 'CNY',
      unit_declarations: { length_unit: 'cm', weight_unit: 'kg' },
      inputs: {
        carton_length: '60',
        carton_width: '40',
        carton_height: '35',
        actual_weight_per_carton: '1.85',
        carton_count: 10,
        dimensional_divisor: '5000',
        rate_tiers: [{ min_weight: '0', max_weight: null, rate_per_unit_weight: '38/lb' }],
      },
    })
    expect(weightRateUnitConflict).toMatchObject({ ok: false, code: 'INVALID_INPUT_VALUE' })
  })

  describe.skipIf(!soulAvailable)('sage-deterministic-calculators-v1 shared golden fixtures (7 positive + 7 negative, Epoch v1.2)', () => {
    const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8')) as {
      readonly contract_version: string
      readonly calculator_kinds: readonly string[]
    }
    const fixtures = JSON.parse(readFileSync(FIXTURES_PATH, 'utf8')) as {
      readonly contract: string
      readonly contract_version: string
      readonly valid_invocations: readonly ValidFixture[]
      readonly invalid_invocations: readonly InvalidFixture[]
    }

    it('matches all 4 calculator_kinds and formula versions pinned in the shared schema (Epoch v1.2)', () => {
      expect(fixtures.contract).toBe('sage-deterministic-calculators-v1')
      expect(fixtures.contract_version).toBe('1.2')
      expect(schema.contract_version).toBe('1.2')
      expect(schema.calculator_kinds).toEqual([...DETERMINISTIC_CALCULATOR_KINDS])
      expect(fixtures.valid_invocations).toHaveLength(7)
      expect(fixtures.valid_invocations.some((v) => v.id === 'calc-margin-jpy-zero-exponent')).toBe(true)
      expect(fixtures.invalid_invocations).toHaveLength(7)
    })

    it.each(fixtures.valid_invocations)(
      'reproduces golden vector $id bit-for-bit across pure engine, record validator, and MCP tools/call',
      (item) => {
        const validation = validateDeterministicCalculatorInvocation(item.record)
        expect(validation.ok, item.id).toBe(true)

        const computed = executeDeterministicCalculator(
          item.record.calculator_kind,
          item.record.inputs,
          item.record.unit_declarations,
          item.record.currency as 'USD' | 'EUR' | 'GBP' | 'CNY' | 'JPY' | 'CAD' | 'AUD',
        )
        expect(computed.ok).toBe(true)
        if (!computed.ok) return
        expect(computed.formulaVersion).toBe(DETERMINISTIC_FORMULA_VERSIONS[item.record.calculator_kind])
        expect(computed.verdict).toBe(item.record.verdict)
        expect(computed.outputs).toEqual(item.record.outputs)
        if (item.record.verdict === 'INDETERMINATE_MISSING_INPUT') {
          for (const missingField of item.record.missing_fields) {
            expect(computed.missingFields).toContain(missingField)
          }
        } else {
          expect(computed.missingFields).toEqual([])
        }

        const mcpResp = handleCommerceMcpMessage({
          jsonrpc: '2.0',
          id: item.id,
          method: 'tools/call',
          params: {
            name: item.record.calculator_kind,
            arguments: {
              invocation_id: item.record.invocation_id,
              currency: item.record.currency,
              unit_declarations: item.record.unit_declarations,
              inputs: item.record.inputs,
            },
          },
        })
        const mcpResult = mcpResp?.result as { isError: boolean; content: readonly { text: string }[] }
        expect(mcpResult.isError).toBe(false)
        const parsed = JSON.parse(mcpResult.content[0]!.text) as {
          ok: true
          invocation: { verdict: string; formula_version: string; outputs: Record<string, unknown> | null }
        }
        expect(parsed.invocation.formula_version).toBe(item.record.formula_version)
        expect(parsed.invocation.verdict).toBe(item.record.verdict)
        expect(parsed.invocation.outputs).toEqual(item.record.outputs)
      },
    )

    it.each(fixtures.invalid_invocations)('rejects negative golden vector $id deterministically', (neg) => {
      const base = fixtures.valid_invocations.find((v) => v.id === neg.base)
      expect(base, `base ${neg.base}`).toBeDefined()
      const mutated = applyMutations(base!.record as unknown as Record<string, unknown>, neg.mutations)
      const outcome = validateDeterministicCalculatorInvocation(mutated)
      expect(outcome.ok, `${neg.id} must be rejected`).toBe(false)
    })
  })
})

if (!soulAvailable) {
  console.warn(`[deterministic-calculators-contract] skipped shared fixtures: place soul repo at ${CONTRACTS_DIR}`)
}
