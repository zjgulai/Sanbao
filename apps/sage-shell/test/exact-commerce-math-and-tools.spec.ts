import { describe, expect, it } from 'vitest'

import { invokeDeterministicCalculatorTool } from '../src/main/commerce/deterministic-calculator-service.js'
import { handleCommerceMcpMessage } from '../src/main/commerce-mcp-server.js'
import { createToolResults } from '../src/main/session/tool-results.js'
import { computeCrossBorderMargin, computeVolumetricShipping } from '../src/product/commerce/exact-commerce-math.js'
import type { DeterministicCalculatorKind } from '../src/domain/deterministic-calculators.js'

const parseToolText = (response: ReturnType<typeof handleCommerceMcpMessage>): Record<string, unknown> => {
  const result = response?.result as { content?: readonly { text: string }[] }
  return JSON.parse(result.content?.[0]?.text ?? '{}') as Record<string, unknown>
}

const calculatorInputs: Readonly<Record<DeterministicCalculatorKind, Readonly<Record<string, unknown>>>> = {
  gross_margin_breakeven_roas: {
    selling_price: '19.99', landed_cogs: '7.39', platform_referral_fee: '3', fulfillment_fee: '2', return_reserve: '0.2', min_target_margin_pct: '20',
  },
  first_leg_dimensional_freight: {
    carton_length: '40', carton_width: '30', carton_height: '20', actual_weight_per_carton: '2', carton_count: 1, dimensional_divisor: '5000', rate_tiers: [{ min_weight: '0', max_weight: null, rate_per_unit_weight: '38' }],
  },
  listing_compliance_threshold: {
    marketplace: 'US', package_length: '40', package_width: '30', package_height: '20', package_weight: '2', max_allowed_longest_side: '45', max_allowed_length_plus_girth: '165', max_allowed_weight: '9', title_char_length: 100, max_allowed_title_chars: 200,
  },
  tiered_1688_procurement_quote: {
    order_qty: 37, moq: 10, price_brackets: [{ min_qty: 1, max_qty: null, unit_price: '19.99' }],
  },
}

describe('Wave F7 canonical calculator real service and MCP boundary', () => {
  it.each(Object.entries(calculatorInputs))('%s is executable from canonical service', (kind, inputs) => {
    const outcome = invokeDeterministicCalculatorTool(kind as DeterministicCalculatorKind, {
      currency: 'EUR', unit_declarations: { length_unit: 'cm', weight_unit: 'kg', quantity_unit: 'piece' }, inputs,
    })
    expect(outcome.ok).toBe(true)
    if (outcome.ok) expect(outcome.invocation.reason_code).toBe('OK')
  })

  it.each(['USD', 'EUR', 'GBP', 'JPY', 'CNY'])('emits exact currency amounts for %s', (currency) => {
    const outcome = invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', {
      currency, unit_declarations: { quantity_unit: 'piece' },
      inputs: { ...calculatorInputs.gross_margin_breakeven_roas, selling_price: '0.30', landed_cogs: '0.10', platform_referral_fee: '0.05', fulfillment_fee: '0.03', return_reserve: '0.02' },
    })
    expect(outcome.ok).toBe(true)
    if (outcome.ok && outcome.invocation.outputs && 'gross_profit_minor_units' in outcome.invocation.outputs) {
      expect(outcome.invocation.outputs.gross_profit_before_ad).toBe('0.10')
      expect(outcome.invocation.outputs.gross_profit_minor_units).toBe(currency === 'JPY' ? 0 : 10)
    }
  })

  const expectedOutputs = {
    gross_margin_breakeven_roas: { gross_profit_before_ad: '7.40', breakeven_roas: '2.7014' },
    first_leg_dimensional_freight: { dimensional_weight_per_carton: '4.8000', total_freight_amount: '182.40' },
    listing_compliance_threshold: { computed_length_plus_girth: '140.0', compliance_passed: true },
    tiered_1688_procurement_quote: { total_quote_amount: '739.63', landed_unit_cost: '19.9900' },
  } as const

  it.each(Object.entries(calculatorInputs))('projects %s through MCP and A08f', (kind, inputs) => {
    const response = handleCommerceMcpMessage({
      jsonrpc: '2.0', id: 'F7', method: 'tools/call',
      params: { name: kind, arguments: { currency: 'USD', unit_declarations: { quantity_unit: 'piece', length_unit: 'cm', weight_unit: 'kg' }, inputs } },
    })
    const outcome = parseToolText(response)
    expect(outcome).toMatchObject({ ok: true, invocation: { calculator_kind: kind, currency: 'USD', reason_code: 'OK', outputs: expectedOutputs[kind as DeterministicCalculatorKind] } })
    const store = createToolResults({ declarations: () => [{ resultId: 'r', tool: `mcp__sage_commerce_operators__${kind}`, title: '核算', at: 't', type: 'text', text: JSON.stringify(outcome) }], artifactRecord: () => undefined })
    const listed = store.list()
    expect(listed).toMatchObject({ state: 'read', results: [{ businessCard: { kind: 'deterministic-calculator', card: { invocations: [{ calculator_kind: kind, currency: 'USD', outputs: expectedOutputs[kind as DeterministicCalculatorKind] }] } } }] })
  })

  it.each([
    ['4.80001', '4.80001'],
    ['4.800049', '4.800049'],
    ['4.800000', '4.8000'],
    ['4.799999', '4.8000'],
    ['5', '5.0000'],
  ])('preserves extra decimals only when actual weight %s exceeds dimensional weight', (weight, expected) => {
    const result = invokeDeterministicCalculatorTool('first_leg_dimensional_freight', {
      currency: 'USD', unit_declarations: { length_unit: 'cm', weight_unit: 'kg' },
      inputs: { ...calculatorInputs.first_leg_dimensional_freight, actual_weight_per_carton: weight },
    })
    expect(result).toMatchObject({ ok: true, invocation: { outputs: { chargeable_weight_per_carton: expected } } })
  })

  it('refuses a valid card for a different tool kind', () => {
    const response = handleCommerceMcpMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'tiered_1688_procurement_quote', arguments: { currency: 'USD', unit_declarations: { quantity_unit: 'piece' }, inputs: calculatorInputs.tiered_1688_procurement_quote } } })
    const store = createToolResults({ declarations: () => [{ resultId: 'r', tool: 'mcp__sage_commerce_operators__gross_margin_breakeven_roas', title: '核算', at: 't', type: 'text', text: JSON.stringify(parseToolText(response)) }], artifactRecord: () => undefined })
    const listed = store.list()
    expect(listed.state).toBe('read')
    const first = listed.state === 'read' ? listed.results[0] : undefined
    expect(first?.state === 'read' && first.businessCard).toBeUndefined()
  })

  it('lists canonical decimal schemas and legacy schemas that require explicit FX', () => {
    const response = handleCommerceMcpMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    const tools = (response?.result as { tools: Array<{ name: string; inputSchema: { required: string[]; properties: Record<string, { type?: unknown; enum?: readonly string[]; properties?: Record<string, { type?: unknown }> }> } }> }).tools
    for (const kind of Object.keys(calculatorInputs)) {
      const tool = tools.find(item => item.name === kind)
      expect(tool?.inputSchema.required).toEqual(['currency', 'unit_declarations', 'inputs'])
      expect(tool?.inputSchema.properties.currency?.enum).toEqual(expect.arrayContaining(['USD', 'EUR', 'GBP', 'JPY', 'CNY']))
    }
    for (const name of ['commerce_margin_calc', 'commerce_freight_calc', 'commerce_1688_sourcing_calc']) {
      const schema = tools.find(item => item.name === name)?.inputSchema
      expect(schema?.required).toContain('fxUsdToCny')
      expect(schema?.properties.fxUsdToCny?.type).toEqual(['number', 'string'])
    }
  })

  it('fails closed on malformed and non-positive decimal strings', () => {
    for (const selling_price of ['0', '-1', '1.2e3', 'NaN', 'Infinity', ' 1']) {
      const outcome = invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', { currency: 'USD', unit_declarations: { quantity_unit: 'piece' }, inputs: { ...calculatorInputs.gross_margin_breakeven_roas, selling_price } })
      expect(outcome).toMatchObject({ ok: false, code: 'INVALID_INPUT_VALUE' })
    }
    expect(() => computeVolumetricShipping({ lengthCm: '40', widthCm: '30', heightCm: '20', actualWeightKg: 'NaN', divisor: '5000', ratePerKgCny: '38' })).toThrow(RangeError)
  })

  it('sanitizes wrapped noise while still rejecting quoted malformed decimals and mismatched currency/units', () => {
    const clean = invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', {
      currency: 'USD',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: {
        ...calculatorInputs.gross_margin_breakeven_roas,
        selling_price: '"$19.99"',
        landed_cogs: '7.39 USD',
        min_target_margin_pct: '"20%"',
      },
    })
    expect(clean).toMatchObject({ ok: true, invocation: { verdict: 'PASS', inputs: { selling_price: '19.99', landed_cogs: '7.39', min_target_margin_pct: '20' } } })

    for (const selling_price of ['"0"', '"-1"', '"1.2e3"', '"NaN"', '€19.99', '¥19.99', '19.99cm']) {
      const outcome = invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', {
        currency: 'USD',
        unit_declarations: { quantity_unit: 'piece' },
        inputs: { ...calculatorInputs.gross_margin_breakeven_roas, selling_price },
      })
      expect(outcome, selling_price).toMatchObject({ ok: false, code: 'INVALID_INPUT_VALUE' })
    }
    expect(invokeDeterministicCalculatorTool('gross_margin_breakeven_roas', {
      currency: 'USD',
      unit_declarations: { quantity_unit: 'piece' },
      inputs: { ...calculatorInputs.gross_margin_breakeven_roas, selling_price: '""' },
    })).toMatchObject({ ok: true, invocation: { verdict: 'INDETERMINATE_MISSING_INPUT', missing_fields: ['selling_price'] } })
  })
})


describe('product calculator adapter exact and explicit inputs', () => {
  const freight = { lengthCm: '40', widthCm: '30', heightCm: '20', actualWeightKg: '2', divisor: '5000', ratePerKgCny: '38' } as const
  const margin = { priceUsd: '19.99', sourcingCostCny: '0.1', firstLegShippingCny: '0.2', fbaOrFulfillmentUsd: '1', platformFeeRate: '0.1', returnRate: '0', exchangeRate: '1' } as const

  it('uses exact dimensions and shows the canonical freight amount', () => {
    const result = computeVolumetricShipping(freight)
    expect(result.volumeCm3).toBe(24000)
    expect(result.volumetricWeightKg).toBe(4.8)
    expect(result.volumetricWeightKgText).toBe('4.8000')
    expect(result.chargeableWeightKgText).toBe('4.8000')
    expect(result.shippingCostText).toBe('182.40')
    expect(result.recommendation).toContain('18.24')
  })
  it('retains legacy non-FX defaults and marks every estimate', () => {
    const shipped = computeVolumetricShipping({
      lengthCm: freight.lengthCm, widthCm: freight.widthCm, heightCm: freight.heightCm, actualWeightKg: freight.actualWeightKg,
    })
    expect(shipped.shippingCostText).toBe('182.40')
    expect(shipped.estimatedInputs).toEqual(['divisor', 'ratePerKgCny'])
    expect(shipped.tableRows.flat().join(' ')).toContain('估算')
    const calculated = computeCrossBorderMargin({
      priceUsd: margin.priceUsd, sourcingCostCny: margin.sourcingCostCny, firstLegShippingCny: margin.firstLegShippingCny, exchangeRate: margin.exchangeRate,
    })
    expect(calculated.estimatedInputs).toEqual(['fbaOrFulfillmentUsd', 'platformFeeRate', 'returnRate'])
    expect(calculated.tableRows.flat().join(' ')).toContain('估算')
    expect(computeCrossBorderMargin(margin).estimatedInputs).toEqual([])
  })
  it('requires explicit FX and rejects malformed or invalid amounts', () => {
    expect(() => computeCrossBorderMargin({
      priceUsd: margin.priceUsd, sourcingCostCny: margin.sourcingCostCny, firstLegShippingCny: margin.firstLegShippingCny,
      fbaOrFulfillmentUsd: margin.fbaOrFulfillmentUsd, platformFeeRate: margin.platformFeeRate, returnRate: margin.returnRate,
    })).toThrow(RangeError)
    for (const value of ['NaN', 'Infinity', '0', '-1', '1e3', '0.1234567']) {
      expect(() => computeVolumetricShipping({ ...freight, lengthCm: value })).toThrow(RangeError)
    }
    expect(() => computeCrossBorderMargin({ ...margin, sourcingCostCny: '-1' })).toThrow(RangeError)
  })
  it.each(['USD', 'EUR', 'GBP', 'JPY', 'CNY'] as const)('uses %s with exact displayed amounts', currency => {
    const result = computeCrossBorderMargin({ ...margin, currency })
    expect(result.tableRows[1]?.[2]).toBe('CNY 0.30')
    expect(result.tableColumns[1]).toContain(currency)
    expect(result.grossMarginPctText).not.toContain('999999')
    expect(result.breakEvenRoasText).not.toContain('999999')
  })
  it('rounds negative half cents away from zero and preserves exact strings', () => {
    const result = computeCrossBorderMargin({ ...margin, priceUsd: '1', sourcingCostCny: '1.005', firstLegShippingCny: '0', fbaOrFulfillmentUsd: '0', platformFeeRate: '0', returnRate: '0' })
    expect(result.totalCostBeforeAdsUsd).toBe(1.01)
    expect(result.grossProfitBeforeAdsUsd).toBe(-0.01)
    expect(result.grossMarginPctText).toBe('-1.00')
    expect(result.tableRows[3]?.[1]).toBe('USD -0.01')
    const shipment = computeVolumetricShipping({ lengthCm: '30', widthCm: '20', heightCm: '20', actualWeightKg: '0.1', divisor: '6000', ratePerKgCny: '19.99' })
    expect(shipment.chargeableWeightKgText).toBe('2.0000')
    expect(shipment.shippingCostText).toBe('39.98')
    expect(computeCrossBorderMargin({ ...margin, currency: 'JPY' }).tableRows[0]?.[1]).toBe('JPY 20')
  })
  it('rejects number DTO projections that lose decimal precision', () => {
    expect(() => computeCrossBorderMargin({ ...margin, priceUsd: '90071992547409.93' })).toThrow(RangeError)
  })
  it('keeps loss results without manufacturing a positive canonical calculation', () => {
    const result = computeCrossBorderMargin({ ...margin, sourcingCostCny: '30' })
    expect(result.grossProfitBeforeAdsUsd).toBeLessThan(0)
    expect(result.breakEvenRoas).toBe(999)
    expect(result.hasFeasibleBreakEvenRoas).toBe(false)
    expect(result.tableRows[4]?.[1]).toBe('无可行保本 ROAS')
  })
  it('keeps break-even feasible when profit is positive but below the target margin', () => {
    const result = computeCrossBorderMargin({ ...margin, priceUsd: '10', sourcingCostCny: '9', firstLegShippingCny: '0', fbaOrFulfillmentUsd: '0', platformFeeRate: '0' })
    expect(result.hasFeasibleBreakEvenRoas).toBe(true)
    expect(result.tableRows[4]?.[1]).toBe('10.00x')
  })
  it('rejects an unknown currency rather than falling back', () => {
    expect(() => computeCrossBorderMargin({ ...margin, currency: 'CHF' as never })).toThrow(RangeError)
  })
  it('supports CAD and AUD currencies', () => {
    expect(computeCrossBorderMargin({ ...margin, currency: 'CAD' }).tableRows[0]?.[1]).toBe('CAD 19.99')
    expect(computeCrossBorderMargin({ ...margin, currency: 'AUD' }).tableRows[0]?.[1]).toBe('AUD 19.99')
  })
  it('rejects CNY margin when exchangeRate is not 1', () => {
    expect(() => computeCrossBorderMargin({ ...margin, currency: 'CNY', exchangeRate: '2' })).toThrow(RangeError)
  })
  it.each([
    { weight: '1', count: 1, rate: '1.00495', surcharge: '0', totalWeight: '1.0000', total: '1.00', minor: 100 },
    { weight: '1', count: 1, rate: '1.00494', surcharge: '0.00006', totalWeight: '1.0000', total: '1.01', minor: 101 },
    { weight: '1.000049', count: 100, rate: '20', surcharge: '0', totalWeight: '100.0049', total: '2000.10', minor: 200010 },
  ])('rounds freight only at the specified boundaries: $weight x $count at $rate', ({ weight, count, rate, surcharge, totalWeight, total, minor }) => {
    const freight = invokeDeterministicCalculatorTool('first_leg_dimensional_freight', {
      currency: 'USD',
      unit_declarations: { length_unit: 'cm', weight_unit: 'kg' },
      inputs: {
        carton_length: '10', carton_width: '10', carton_height: '10', dimensional_divisor: '5000',
        actual_weight_per_carton: weight, carton_count: count, fixed_surcharge: surcharge,
        rate_tiers: [{ min_weight: totalWeight, max_weight: null, rate_per_unit_weight: rate }],
      },
    })
    expect(freight).toMatchObject({ ok: true, invocation: { outputs: {
      total_chargeable_weight: totalWeight, total_freight_amount: total, total_freight_minor_units: minor,
    } } })
  })
})

describe('MCP boundary privacy and namespaces', () => {
  it('does not reflect arbitrary method or tool names', () => {
    for (const call of [
      { jsonrpc: '2.0', id: 1, method: '/Users/alice/secret AGT-005' },
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: '/Users/alice/secret AGT-005', arguments: {} } },
    ]) {
      const response = JSON.stringify(handleCommerceMcpMessage(call))
      expect(response).not.toContain('/Users/alice/secret')
      expect(response).not.toContain('AGT-005')
    }
  })
  it.each(['tiered_1688_procurement_quote', 'mcp__sage_commerce_operators__tiered_1688_procurement_quote', 'mcp__sage-commerce-operators__tiered_1688_procurement_quote'])('accepts authorized namespace %s', tool => {
    const response = handleCommerceMcpMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'tiered_1688_procurement_quote', arguments: { currency: 'USD', unit_declarations: { quantity_unit: 'piece' }, inputs: calculatorInputs.tiered_1688_procurement_quote } } })
    const store = createToolResults({ declarations: () => [{ resultId: 'r', tool, title: '核算', at: 't', type: 'text', text: JSON.stringify(parseToolText(response)) }], artifactRecord: () => undefined })
    const listed = store.list()
    expect(listed.state).toBe('read')
    const first = listed.state === 'read' ? listed.results[0] : undefined
    expect(first?.state === 'read' ? first.businessCard?.kind : undefined).toBe('deterministic-calculator')
  })
})
