import { describe, expect, it } from 'vitest'

import { buildStoreWorkflowCatalog } from '../src/product/app/desktop/extensions/store-workflow-catalog.js'

// W51-T12 / D-8: the static fallback catalog never self-reports a price; real prices come only from a cloud quote.
const NUMERIC_CREDITS = /\d+\s*credits/iu

describe('store workflow fallback catalog carries no numeric price', () => {
  it('positive control: the pattern flags a numeric credits label', () => {
    expect(NUMERIC_CREDITS.test('200 credits（占位价）')).toBe(true)
    expect(NUMERIC_CREDITS.test('开放后按次报价')).toBe(false)
  })

  for (const role of ['seller', 'internal_beta'] as const) {
    it(`no priceLabel or priceBadge contains a numeric credits amount (${role})`, () => {
      const items = buildStoreWorkflowCatalog(role)
      expect(items.length).toBeGreaterThan(0)
      const offenders = items
        .flatMap((item) => [item.priceLabel, item.priceBadge].map((text) => ({ slug: item.slug, text })))
        .filter(({ text }) => NUMERIC_CREDITS.test(text))
      expect(offenders).toEqual([])
    })
  }
})
