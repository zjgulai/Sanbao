import { describe, expect, it } from 'vitest'

import { formatStoreUnitPrice, parseStoreWorkflowsSnapshot } from '../src/product/app/desktop/extensions/store-run-contract.js'
import { buildStoreWorkflowCatalog, mergeDynamicWorkflowCatalog } from '../src/product/app/desktop/extensions/store-workflow-catalog.js'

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

  it('honors server display_text, unit_label, price_placeholder without double suffix, and strips stale beta badge on preparing', () => {
    expect(formatStoreUnitPrice('storyboard', 300, { displayText: '300 credits / 套（占位价）', pricePlaceholder: true })).toBe('300 credits / 套（占位价）')
    expect(formatStoreUnitPrice('viral-remake', 300, { unitLabel: '每条视频', pricePlaceholder: true })).toBe('300 credits / 条视频（占位价）')
    expect(formatStoreUnitPrice('data-collect', 20)).toBe('20 credits / 次')
    expect(formatStoreUnitPrice('content-review', 10)).toBe('10 credits / 图')
    expect(formatStoreUnitPrice('ad-diagnosis', 200)).toBe('200 credits / 份')

    const parsed = parseStoreWorkflowsSnapshot({
      items: [
        { slug: 'user-sentiment-analysis', status: 'preparing', name_zh: '用户情绪分析', name_en: 'Sentiment', runnable: false, unit_price: 200 },
        { slug: 'storyboard', status: 'preparing', name_zh: '分镜', name_en: 'Storyboard', runnable: false, pricing: { unit_price_credits: 300, unit_label: '每套', price_placeholder: true, display_text: '300 credits / 套（占位价）' } },
      ],
    })
    expect(parsed).not.toBeNull()
    const merged = mergeDynamicWorkflowCatalog(buildStoreWorkflowCatalog('seller'), parsed!.items, new Map())
    const sentiment = merged.find((item) => item.slug === 'user-sentiment-analysis')!
    expect(sentiment.status).toBe('coming-soon')
    expect(sentiment.priceBadge).not.toBe('内测白名单免扣费')
    const storyboard = merged.find((item) => item.slug === 'product-storyboard')!
    expect(storyboard.priceLabel).toBe('300 credits / 套（占位价）')
  })
})
