import { expect, it } from 'vitest'
import { executeCommerceOperatorCall as run } from '../src/main/commerce/commerce-operator-service.js'

it('keeps the legacy numeric DTO but rounds negative half cents away from zero', () => {
  const costs = { operator: 'commerce_margin_calc', salePriceUsd: '1', unitCostCny: '1.005',
    firstLegFreightUsd: 0, fbaFeeUsd: 0, platformReferralRate: 0, adAcosRate: 0, returnAllowanceRate: 0 } as const
  expect(run({ ...costs, fxUsdToCny: '1' })).toMatchObject({ ok: true, metrics: { netProfitUsd: -0.01, cogsUsd: 1.01, netMarginPct: -1 } })
  expect(run(costs)).toMatchObject({ ok: false, code: 'invalid-operator-input' })
  expect(run({ ...costs, fxUsdToCny: '1e1' }).ok).toBe(false)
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
