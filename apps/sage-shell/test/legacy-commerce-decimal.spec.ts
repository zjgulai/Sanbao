import { expect, it } from 'vitest'
import { executeCommerceOperatorCall as run } from '../src/main/commerce/commerce-operator-service.js'
import { handleCommerceMcpMessageAsync } from '../src/main/commerce-mcp-server.js'

it('keeps the legacy numeric DTO but rounds negative half cents away from zero', () => {
  const costs = { operator: 'commerce_margin_calc', salePriceUsd: '1', unitCostCny: '1.005',
    firstLegFreightUsd: 0, fbaFeeUsd: 0, platformReferralRate: 0, adAcosRate: 0, returnAllowanceRate: 0 } as const
  expect(run({ ...costs, fxUsdToCny: '1' })).toMatchObject({ ok: true, metrics: { netProfitUsd: -0.01, cogsUsd: 1.01, netMarginPct: -1 } })
  expect(run(costs)).toMatchObject({
    ok: true,
    verdict: 'INDETERMINATE_MISSING_INPUT',
    missing_fields: ['fxUsdToCny'],
    outputs: null,
  })
  expect(run({ ...costs, fxUsdToCny: '1e1' }).ok).toBe(false)
})

it('abstains honestly instead of silently filling the five default margin cost rates', () => {
  const outcome = run({ operator: 'commerce_margin_calc', salePriceUsd: '30', unitCostCny: '36', fxUsdToCny: '7.2' })
  expect(outcome).toMatchObject({
    ok: true,
    verdict: 'INDETERMINATE_MISSING_INPUT',
    outputs: null,
    metrics: null,
  })
  if (outcome.ok && outcome.verdict === 'INDETERMINATE_MISSING_INPUT') {
    expect(outcome.missing_fields).toEqual([
      'firstLegFreightUsd',
      'fbaFeeUsd',
      'platformReferralRate',
      'returnAllowanceRate',
      'adAcosRate',
    ])
  } else {
    throw new Error('expected honest missing-input abstention')
  }
})

it('quantizes freight and MOQ on the declared decimal scale without concatenating strings', () => {
  expect(run({ operator: 'commerce_freight_calc', actualWeightKg: '0.1', lengthCm: '30', widthCm: '20',
    heightCm: '20', airRateCnyPerKg: '19.99', seaRateCnyPerKg: '0.10', fxUsdToCny: '2' }))
    .toMatchObject({ ok: true, metrics: { volumetricKg: 2, chargeableKg: 2, airFreightUsd: 19.99, seaFreightUsd: 0.1 } })
  const quote = { operator: 'commerce_1688_sourcing_calc', unitPriceCny: '19.99', moqUnits: '37',
    domesticShippingCny: '0.1', packagingPerUnitCny: '0.2', fxUsdToCny: '1' } as const
  expect(run(quote)).toMatchObject({ ok: true, metrics: { moqUnits: 37, totalBatchCny: 747.13, landedUnitUsd: 20.19 } })
  for (const moqUnits of ['0', '1.5', '9007199254740993']) expect(run({ ...quote, moqUnits }).ok).toBe(false)
})

const marginInputs = { salePriceUsd: '999', fxUsdToCny: '1', firstLegFreightUsd: 0, fbaFeeUsd: 0,
  platformReferralRate: 0, adAcosRate: '0.15', returnAllowanceRate: 0 } as const

it('uses nullable ROAS and hasFeasibleBreakEvenRoas instead of the 999 infeasible sentinel', () => {
  for (const unitCostCny of ['999', '1000']) {
    expect(run({ operator: 'commerce_margin_calc', ...marginInputs, unitCostCny }))
      .toMatchObject({ ok: true, metrics: { breakEvenRoas: null, hasFeasibleBreakEvenRoas: false } })
  }
  expect(run({ operator: 'commerce_margin_calc', ...marginInputs, unitCostCny: '998' }))
    .toMatchObject({ ok: true, metrics: { breakEvenRoas: 999, hasFeasibleBreakEvenRoas: true } })
})

it('projects infeasible ROAS clearly to the MCP model without leaking its numeric sentinel', async () => {
  for (const [unitCostCny, feasible] of [['999', false], ['1000', false], ['998', true]] as const) {
    const response = await handleCommerceMcpMessageAsync({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'commerce_margin_calc', arguments: { ...marginInputs, unitCostCny } } })
    expect(response?.error).toBeUndefined()
    const result = response?.result as { isError: boolean; content: Array<{ text: string }> }
    expect(result.isError).toBe(false)
    expect(result.content).toHaveLength(1)
    const outcome = JSON.parse(result.content[0]!.text) as { metrics: { breakEvenRoas: number | string; hasFeasibleBreakEvenRoas: boolean } }
    expect(outcome.metrics.hasFeasibleBreakEvenRoas).toBe(feasible)
    expect(outcome.metrics.breakEvenRoas).toBe(feasible ? 999 : '无可行保本 ROAS')
  }
})

it('exposes honest INDETERMINATE_MISSING_INPUT through MCP instead of fabricating defaults', async () => {
  const response = await handleCommerceMcpMessageAsync({ jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'commerce_margin_calc', arguments: { salePriceUsd: '30', unitCostCny: '36', fxUsdToCny: '7.2' } } })
  expect(response?.error).toBeUndefined()
  const result = response?.result as { isError: boolean; content: Array<{ text: string }> }
  expect(result.isError).toBe(false)
  const outcome = JSON.parse(result.content[0]!.text) as Record<string, unknown>
  expect(outcome).toMatchObject({
    ok: true,
    verdict: 'INDETERMINATE_MISSING_INPUT',
    missing_fields: ['firstLegFreightUsd', 'fbaFeeUsd', 'platformReferralRate', 'returnAllowanceRate', 'adAcosRate'],
    outputs: null,
  })
})
