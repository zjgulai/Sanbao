/**
 * Storefront Trust-Brief Dual-Artifact Compiler (`SAGE-W3-04`, `ADR-0668`).
 *
 * Compiles a structured `StorefrontTrustBrief` into:
 *  1. Self-contained zero-network Static HTML/CSS landing page bundle with strict inline CSP
 *     (`default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:`)
 *     and deterministic `buildSha256`;
 *  2. Shopify Online Store 2.0 asset package (`sections/sage-campaign-lp.liquid` with valid
 *     `{% schema %}` JSON + `templates/page.sage-campaign.json`).
 */
import { canonicalJson } from '../../base/canonical-json.js'
import { sha256Hex } from '../../profile/digest.js'

export const STOREFRONT_SANDBOX_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:"

export type StorefrontMarket = 'US' | 'EU' | 'DE' | 'UK'
export type StorefrontCurrency = 'USD' | 'EUR' | 'GBP'

export interface StorefrontPersuasionBlock {
  readonly id: string
  readonly heading: string
  readonly body: string
  readonly proofPoints?: readonly string[]
}

export interface StorefrontTrustBrief {
  readonly skuCode: string
  readonly market: StorefrontMarket
  readonly title: string
  readonly heroHeadline: string
  readonly displayPrice: number
  readonly currency: StorefrontCurrency
  readonly vatIncluded: boolean
  readonly promoCode?: string
  readonly reimbursementBanner?: string
  readonly persuasionBlocks: readonly StorefrontPersuasionBlock[]
  readonly claimsText: string
}

export interface ShopifyOs2AssetPackage {
  readonly sectionKey: 'sections/sage-campaign-lp.liquid'
  readonly sectionLiquid: string
  readonly sectionSchema: Readonly<Record<string, unknown>>
  readonly templateKey: 'templates/page.sage-campaign.json'
  readonly templateJson: string
  readonly packageSha256: string
}

export interface CompiledStorefrontBundle {
  readonly staticHtml: string
  readonly cspPolicy: typeof STOREFRONT_SANDBOX_CSP
  readonly buildSha256: string
  readonly shopifyOs2: ShopifyOs2AssetPackage
}

const CURRENCY_SYMBOL: Readonly<Record<StorefrontCurrency, string>> = Object.freeze({
  USD: '$',
  EUR: '€',
  GBP: '£',
})

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function scrubExternalUrls(raw: string): string {
  return raw.replace(/\b(?:https?|wss?|ftp):\/\/\S+/giu, '[external-link-removed]')
}

function formatPriceBadge(brief: StorefrontTrustBrief): string {
  const sym = CURRENCY_SYMBOL[brief.currency]
  const priceText = `${sym}${brief.displayPrice.toFixed(2)}`
  if (brief.market === 'DE') {
    return `${priceText} ${brief.vatIncluded ? 'inkl. MwSt.' : 'zzgl. MwSt.'}`
  }
  if (brief.market === 'EU' || brief.market === 'UK') {
    return `${priceText} ${brief.vatIncluded ? 'VAT included' : 'Excl. VAT'}`
  }
  return priceText
}

function assertZeroExternalNetworkInHtml(html: string): void {
  if (/\b(?:https?|wss?|ftp):\/\//iu.test(html) || /\b(?:src|href)\s*=\s*["']\/\//iu.test(html)) {
    throw new Error('ERR_STOREFRONT_EXTERNAL_URL_FORBIDDEN')
  }
}

function buildStaticHtml(brief: StorefrontTrustBrief): string {
  const priceBadge = escapeHtml(formatPriceBadge(brief))
  const safeTitle = escapeHtml(scrubExternalUrls(brief.title))
  const safeHero = escapeHtml(scrubExternalUrls(brief.heroHeadline))
  const safeSku = escapeHtml(scrubExternalUrls(brief.skuCode))
  const safeClaims = escapeHtml(scrubExternalUrls(brief.claimsText))
  const promoMarkup = brief.promoCode !== undefined && brief.promoCode.trim() !== ''
    ? `<span class="lp-promo">Code: ${escapeHtml(scrubExternalUrls(brief.promoCode.trim()))}</span>`
    : ''
  const bannerMarkup = brief.reimbursementBanner !== undefined && brief.reimbursementBanner.trim() !== ''
    ? `<div class="lp-banner">${escapeHtml(scrubExternalUrls(brief.reimbursementBanner.trim()))}</div>`
    : ''

  const blocksMarkup = brief.persuasionBlocks.map((b) => {
    const points = (b.proofPoints ?? [])
      .map((pt) => `<li>${escapeHtml(scrubExternalUrls(pt))}</li>`)
      .join('')
    return [
      `<article class="lp-card" data-block-id="${escapeHtml(b.id)}">`,
      `<h2>${escapeHtml(scrubExternalUrls(b.heading))}</h2>`,
      `<p>${escapeHtml(scrubExternalUrls(b.body))}</p>`,
      points !== '' ? `<ul>${points}</ul>` : '',
      '</article>',
    ].join('')
  }).join('')

  const html = [
    '<!doctype html>',
    `<html lang="${brief.market === 'DE' ? 'de' : 'en'}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${STOREFRONT_SANDBOX_CSP}">`,
    `<title>${safeTitle}</title>`,
    '<style>',
    '*,*::before,*::after{box-sizing:border-box}',
    'body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;line-height:1.5}',
    '.lp-wrap{max-width:960px;margin:0 auto;padding:28px 20px}',
    '.lp-banner{background:#e2e8f0;color:#1e293b;padding:8px 14px;border-radius:10px;font-size:13px;margin-bottom:16px}',
    '.lp-hero{background:#ffffff;border:1px solid #cbd5e1;border-radius:14px;padding:24px;margin-bottom:20px}',
    '.lp-sku{font-size:12px;color:#475569;text-transform:uppercase;letter-spacing:.04em}',
    '.lp-hero h1{margin:8px 0 14px;font-size:28px;line-height:1.25}',
    '.lp-price-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-variant-numeric:tabular-nums}',
    '.lp-price{font-size:20px;font-weight:700;color:#0f172a;font-variant-numeric:tabular-nums}',
    '.lp-promo{background:#0f172a;color:#ffffff;padding:4px 10px;border-radius:999px;font-size:12px}',
    '.lp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px}',
    '.lp-card{background:#ffffff;border:1px solid #cbd5e1;border-radius:14px;padding:18px}',
    '.lp-card h2{margin:0 0 8px;font-size:16px}',
    '.lp-card p{margin:0 0 8px;font-size:14px;color:#334155}',
    '.lp-claims{margin-top:20px;padding:14px;border-radius:10px;background:#f1f5f9;font-size:13px;color:#475569}',
    '</style>',
    '</head>',
    '<body>',
    '<main class="lp-wrap">',
    bannerMarkup,
    '<section class="lp-hero">',
    `<div class="lp-sku">SKU · ${safeSku} · ${escapeHtml(brief.market)}</div>`,
    `<h1>${safeHero}</h1>`,
    `<div class="lp-price-row"><span class="lp-price">${priceBadge}</span>${promoMarkup}</div>`,
    '</section>',
    `<section class="lp-grid">${blocksMarkup}</section>`,
    `<footer class="lp-claims" data-spec-toggle="ready">${safeClaims}</footer>`,
    '</main>',
    '<script>',
    'document.addEventListener("click",function(e){var t=e.target;if(t&&t.getAttribute("data-block-id")){t.setAttribute("data-selected","true");}});',
    '</script>',
    '</body>',
    '</html>',
  ].join('\n')

  assertZeroExternalNetworkInHtml(html)
  return html
}

function buildShopifyOs2Package(brief: StorefrontTrustBrief): ShopifyOs2AssetPackage {
  const sectionSchema = {
    name: 'Sage Campaign Landing',
    tag: 'section',
    class: 'sage-campaign-lp-section',
    settings: [
      { type: 'text', id: 'sku_code', label: 'SKU Code', default: scrubExternalUrls(brief.skuCode) },
      { type: 'text', id: 'hero_headline', label: 'Hero Headline', default: scrubExternalUrls(brief.heroHeadline) },
      { type: 'text', id: 'price_badge', label: 'Display Price', default: formatPriceBadge(brief) },
      { type: 'text', id: 'promo_code', label: 'Promo Code', default: scrubExternalUrls(brief.promoCode ?? '') },
      { type: 'textarea', id: 'claims_text', label: 'Compliance & Spec Notes', default: scrubExternalUrls(brief.claimsText) },
    ],
    blocks: [
      {
        type: 'persuasion_card',
        name: 'Persuasion Block',
        settings: [
          { type: 'text', id: 'heading', label: 'Heading' },
          { type: 'textarea', id: 'body', label: 'Body' },
        ],
      },
    ],
    presets: [{ name: 'Sage Campaign Landing' }],
  } as const

  const sectionLiquid = [
    '<div class="sage-os2-campaign" data-sku="{{ section.settings.sku_code | escape }}">',
    '  <header class="sage-os2-hero">',
    '    <h1>{{ section.settings.hero_headline | escape }}</h1>',
    '    <div class="sage-os2-price" style="font-variant-numeric: tabular-nums;">{{ section.settings.price_badge | escape }}</div>',
    '    {% if section.settings.promo_code != blank %}',
    '      <span class="sage-os2-promo">{{ section.settings.promo_code | escape }}</span>',
    '    {% endif %}',
    '  </header>',
    '  <div class="sage-os2-blocks">',
    '    {% for block in section.blocks %}',
    '      <article class="sage-os2-card" {{ block.shopify_attributes }}>',
    '        <h2>{{ block.settings.heading | escape }}</h2>',
    '        <p>{{ block.settings.body | escape }}</p>',
    '      </article>',
    '    {% endfor %}',
    '  </div>',
    '  <footer class="sage-os2-claims">{{ section.settings.claims_text | escape }}</footer>',
    '</div>',
    '',
    '{% schema %}',
    JSON.stringify(sectionSchema, null, 2),
    '{% endschema %}',
  ].join('\n')

  const blocksRecord: Record<string, { readonly type: string; readonly settings: { readonly heading: string; readonly body: string } }> = {}
  const blockOrder: string[] = []
  for (const [idx, b] of brief.persuasionBlocks.entries()) {
    const key = `card_${String(idx + 1)}`
    blockOrder.push(key)
    blocksRecord[key] = {
      type: 'persuasion_card',
      settings: {
        heading: scrubExternalUrls(b.heading),
        body: scrubExternalUrls(b.body),
      },
    }
  }

  const templateObj = {
    sections: {
      main: {
        type: 'sage-campaign-lp',
        settings: {
          sku_code: scrubExternalUrls(brief.skuCode),
          hero_headline: scrubExternalUrls(brief.heroHeadline),
          price_badge: formatPriceBadge(brief),
          promo_code: scrubExternalUrls(brief.promoCode ?? ''),
          claims_text: scrubExternalUrls(brief.claimsText),
        },
        blocks: blocksRecord,
        block_order: blockOrder,
      },
    },
    order: ['main'],
  }

  const templateJson = JSON.stringify(templateObj, null, 2)
  const packageSha256 = sha256Hex(canonicalJson({ sectionLiquid, templateObj }))

  return {
    sectionKey: 'sections/sage-campaign-lp.liquid',
    sectionLiquid,
    sectionSchema,
    templateKey: 'templates/page.sage-campaign.json',
    templateJson,
    packageSha256,
  }
}

export function compileStorefrontBundle(brief: StorefrontTrustBrief): CompiledStorefrontBundle {
  if (!Number.isFinite(brief.displayPrice) || brief.displayPrice <= 0) {
    throw new Error('ERR_STOREFRONT_INVALID_PRICE')
  }
  const staticHtml = buildStaticHtml(brief)
  const shopifyOs2 = buildShopifyOs2Package(brief)
  return {
    staticHtml,
    cspPolicy: STOREFRONT_SANDBOX_CSP,
    buildSha256: sha256Hex(staticHtml),
    shopifyOs2,
  }
}
