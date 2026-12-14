/**
 * Clipboard parser for the Instant Clipper (`SAGE-W4-03`, `ADR-0669`).
 *
 * PURE module: zero `node:*`, zero `electron`, zero LLM. Kept separate from
 * `instant-clipper-calc.ts` so the arithmetic stays one responsibility and the label vocabulary
 * can grow without touching the money model.
 *
 * Contract: label-driven, deterministic, never a guess. A line that does not match a known label,
 * or whose market token is unknown, is returned in `unrecognized` so the UI can show what was
 * skipped instead of silently inventing a number.
 */

import type { ClipperCostInput, ClipperMarket } from './instant-clipper-calc.js'
import { CLIPPER_TARGET_NET_MARGIN_RATE } from './instant-clipper-calc.js'

export interface ParsedClipField {
  readonly key: string
  readonly value: number | string
  readonly raw: string
}

/** Label vocabulary mapping a clipboard line onto a `ClipperCostInput` field. */
const CLIP_LABELS: ReadonlyArray<readonly [string, readonly string[], 'number' | 'market']> = Object.freeze([
  ['grossUnitPrice', ['售价', '成交价', '销售价格', 'listing price', 'sale price', 'price'], 'number'],
  ['market', ['站点', '市场', 'marketplace', 'market', 'country'], 'market'],
  ['cogsUnitCny', ['采购价', '拿货价', '采购成本', 'unit cost', 'cogs', 'cost'], 'number'],
  ['fxUsdToCny', ['汇率', 'exchange rate', 'fx', 'usdcny'], 'number'],
  ['referralRate', ['佣金比例', '佣金率', 'referral rate', 'commission', 'referral'], 'number'],
  ['fbaFulfillmentFeeUsd', ['fba配送费', 'fba fee', 'fulfillment fee', '配送费'], 'number'],
  ['firstLegRatePerKgUsd', ['头程单价', '头程费率', '头程', 'first leg', 'freight per kg'], 'number'],
  ['returnAllowanceRate', ['退货率', '退货损耗', 'return allowance', 'return rate'], 'number'],
  ['adSpendUsd', ['广告花费', '广告支出', '广告费', 'ad spend', 'spend', 'ppc'], 'number'],
  ['unitsSold', ['销量', '已售', 'units sold', 'quantity', 'units'], 'number'],
  ['lengthCm', ['长', 'length'], 'number'],
  ['widthCm', ['宽', 'width'], 'number'],
  ['heightCm', ['高', 'height'], 'number'],
  ['actualWeightKg', ['实重', '实际重量', '重量', 'actual weight', 'weight'], 'number'],
  ['targetNetMarginRate', ['目标净利率', '目标利润率', 'target margin'], 'number'],
])

const MARKET_ALIASES: Readonly<Record<string, ClipperMarket>> = Object.freeze({
  DE: 'DE', DEU: 'DE', GERMANY: 'DE', 德国: 'DE',
  UK: 'UK', GB: 'UK', UNITEDKINGDOM: 'UK', 英国: 'UK',
  FR: 'EU', IT: 'EU', ES: 'EU', NL: 'EU', PL: 'EU', EU: 'EU', EUROPE: 'EU', 欧洲: 'EU',
  US: 'US', USA: 'US', 美国: 'US',
  CA: 'CA', CANADA: 'CA', 加拿大: 'CA',
  JP: 'JP', JAPAN: 'JP', 日本: 'JP',
})

// No `g` flag: this is used with `.exec()` and a stateful `lastIndex` would leak across calls,
// returning a later match on the second parse of the very same text (ADR-0669 P-02 class).
const NUMERIC_VALUE_RE = /-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/u

function firstNumber(raw: string): number | null {
  const match = NUMERIC_VALUE_RE.exec(raw)
  if (match === null) return null
  const parsed = Number.parseFloat(match[0])
  return Number.isFinite(parsed) ? parsed : null
}

/** A bare `15` or `15%` is a percentage; `0.15` is already a fraction. */
function normalizeRate(value: number): number {
  return value > 1 ? value / 100 : value
}

const RATE_KEYS = new Set(['referralRate', 'returnAllowanceRate', 'targetNetMarginRate'])

export interface ClipParseResult {
  readonly fields: readonly ParsedClipField[]
  readonly byKey: Readonly<Record<string, number | string>>
  readonly unrecognized: readonly string[]
  readonly toInput: (overrides?: Readonly<Partial<ClipperCostInput>>) => ClipperCostInput
}

/**
 * Label-driven, zero-LLM parse of a copied seller-console or spreadsheet snippet. Accepts
 * `label: value`, `label＝value`, `label=value`, one-per-line, `|`- or `;`-separated forms.
 * Percentages on rate labels normalise to fractions. Unknown labels are reported, never guessed.
 */
export function parseCrossBorderClipText(text: string): ClipParseResult {
  const fields: ParsedClipField[] = []
  const unrecognized: string[] = []
  const seen = new Set<string>()
  const lines = String(text ?? '')
    .split(/[\n\r|;]+/u)
    .map((line) => line.trim())
    .filter((line) => line !== '')

  for (const line of lines) {
    const parts = line.split(/\s*[:：=＝]\s*/u)
    if (parts.length < 2) {
      unrecognized.push(line)
      continue
    }
    const label = parts.shift()!.toLowerCase().replace(/\s+/gu, '')
    const raw = parts.join(':').trim()
    const hit = CLIP_LABELS.find(([key, aliases]) => !seen.has(key)
      && aliases.some((alias) => {
        const needle = alias.toLowerCase().replace(/\s+/gu, '')
        return label === needle || (needle.length > 2 && label.includes(needle))
      }))
    if (hit === undefined) {
      unrecognized.push(line)
      continue
    }
    const [key, , kind] = hit
    if (kind === 'market') {
      const alias = raw.toUpperCase().replace(/[^A-Z\u4E00-\u9FA5]/gu, '')
      const market = MARKET_ALIASES[alias]
      if (market === undefined) {
        unrecognized.push(line)
        continue
      }
      seen.add(key)
      fields.push({ key, value: market, raw })
      continue
    }
    const num = firstNumber(raw)
    if (num === null) {
      unrecognized.push(line)
      continue
    }
    seen.add(key)
    fields.push({ key, value: RATE_KEYS.has(key) ? normalizeRate(num) : num, raw })
  }

  const byKey: Record<string, number | string> = {}
  for (const field of fields) byKey[field.key] = field.value

  return {
    fields,
    byKey,
    unrecognized,
    toInput: (overrides) => ({
      grossUnitPrice: Number(byKey.grossUnitPrice ?? 0),
      market: (byKey.market as ClipperMarket | undefined) ?? 'US',
      cogsUnitCny: Number(byKey.cogsUnitCny ?? 0),
      fxUsdToCny: Number(byKey.fxUsdToCny ?? 7.2),
      referralRate: Number(byKey.referralRate ?? 0.15),
      fbaFulfillmentFeeUsd: Number(byKey.fbaFulfillmentFeeUsd ?? 0),
      firstLegRatePerKgUsd: Number(byKey.firstLegRatePerKgUsd ?? 0),
      returnAllowanceRate: Number(byKey.returnAllowanceRate ?? 0),
      adSpendUsd: Number(byKey.adSpendUsd ?? 0),
      unitsSold: Number(byKey.unitsSold ?? 1),
      lengthCm: Number(byKey.lengthCm ?? 0),
      widthCm: Number(byKey.widthCm ?? 0),
      heightCm: Number(byKey.heightCm ?? 0),
      actualWeightKg: Number(byKey.actualWeightKg ?? 0),
      targetNetMarginRate: byKey.targetNetMarginRate === undefined
        ? CLIPPER_TARGET_NET_MARGIN_RATE
        : Number(byKey.targetNetMarginRate),
      ...overrides,
    }),
  }
}
