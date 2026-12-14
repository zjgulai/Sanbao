/**
 * Storefront Pre-Publish Dual Veto Gate & Safe Draft Publishing Bridge (`SAGE-W3-04`, `ADR-0668`).
 *
 * Enforces Ad-Hook to Hero Continuity + Four P0 Compliance Veto Gates before allowing draft-only
 * publishing to Shopify `unpublished` draft themes (`ERR_SHOPIFY_MAIN_THEME_PROTECTED` on `main`)
 * or SSRF-checked static preview webhooks, auditing every verified `buildSha256` to `ledger-v1.sqlite3`.
 */
import { randomUUID } from 'node:crypto'

import type { LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'
import { checkSsrfUrl } from '../security/ssrf-guard.js'
import {
  compileStorefrontBundle,
  type CompiledStorefrontBundle,
  type StorefrontCurrency,
  type StorefrontMarket,
  type StorefrontTrustBrief,
} from './storefront-compiler.js'

export interface AdHookContract {
  readonly matterId: string
  readonly skuCode: string
  readonly targetMarket: StorefrontMarket
  readonly promisedPrice: number
  readonly currency: StorefrontCurrency
  readonly promoCode?: string
}

export type StorefrontVetoGateId =
  | 'AD_HOOK_SKU_DISCONTINUITY'
  | 'AD_HOOK_MARKET_DISCONTINUITY'
  | 'AD_HOOK_PRICE_OR_CURRENCY_DISCONTINUITY'
  | 'AD_HOOK_PROMO_DISCONTINUITY'
  | 'AD_HOOK_EU_VAT_REQUIRED'
  | 'P0_MATERNAL_MEDICAL_THERAPEUTIC'
  | 'P0_INFANT_CLINICAL_SAFETY_EXAGGERATION'
  | 'P0_UNVERIFIED_GREENWASHING'
  | 'P0_CROSS_MARKET_INSURANCE_FRAUD'

export interface StorefrontGateViolation {
  readonly gateId: StorefrontVetoGateId
  readonly gateGroup: 'ad_hook_continuity' | 'p0_compliance'
  readonly categoryZh: string
  readonly field: string
  readonly offendingSegment: string
  readonly guidanceZh: string
}

export interface StorefrontPrePublishVerdict {
  readonly status: 'PASS' | 'BLOCKED_VETO'
  readonly publishLocked: boolean
  readonly continuityPassed: boolean
  readonly compliancePassed: boolean
  readonly violations: readonly StorefrontGateViolation[]
}

export interface VaultSecretReaderPort {
  getSecret(refId: string): string | null
}

export interface ShopifyThemeMetadata {
  readonly id: number | string
  readonly name: string
  readonly role: string
}

export interface ShopifyDraftThemePort {
  getTheme(input: { readonly shopDomain: string; readonly accessToken: string; readonly themeId: number | string }): Promise<ShopifyThemeMetadata>
  uploadAsset(input: { readonly shopDomain: string; readonly accessToken: string; readonly themeId: number | string; readonly key: string; readonly value: string }): Promise<void>
}

export interface StaticPreviewWebhookPort {
  pushStaticPreview(input: {
    readonly gatewayUrl: string
    readonly html: string
    readonly buildSha256: string
    readonly headers: Readonly<Record<string, string>>
  }): Promise<{ readonly previewUrl: string }>
}

const NON_US_MARKETS: ReadonlySet<StorefrontMarket> = new Set(['EU', 'DE', 'UK'])

const P0_RULES: readonly {
  readonly gateId: StorefrontVetoGateId
  readonly categoryZh: string
  readonly pattern: RegExp
  readonly nonUsOnly?: boolean
  readonly guidanceZh: string
}[] = Object.freeze([
  {
    gateId: 'P0_MATERNAL_MEDICAL_THERAPEUTIC',
    categoryZh: '母婴与医疗疾病疗效违禁宣称',
    pattern: /\b(?:cures?\s+mastitis|treats?\s+mastitis|prevents?\s+(?:mastitis|infection)|100%\s*cure|medical\s+treatment|FDA\s+approved)\b|治愈?乳腺炎|预防乳腺炎|预防感染|包治/iu,
    guidanceZh: '消费级母婴产品严禁宣称治疗乳腺炎、预防感染或未经核实的 FDA Approved 医疗资质。',
  },
  {
    gateId: 'P0_INFANT_CLINICAL_SAFETY_EXAGGERATION',
    categoryZh: '婴幼儿临床安全绝对化夸大',
    pattern: /\b(?:prevents?\s+SIDS|0%\s*SIDS|100%\s*suffocation[- ]proof|zero\s+allergy\s+guaranteed)\b|预防婴儿猝死|绝对防窒息|100%\s*零过敏/iu,
    guidanceZh: '移除绝对化婴幼儿临床医学安全承诺，改为引用具体实验室物理检测标准编号。',
  },
  {
    gateId: 'P0_UNVERIFIED_GREENWASHING',
    categoryZh: '无权威认证的环保漂绿绝对化宣称',
    pattern: /\b(?:100%\s*biodegradable|zero\s+carbon(?:\s+footprint)?|100%\s*carbon\s+neutral|100%\s*plastic[- ]free)\b|100%\s*可生物?降解|零碳排放/iu,
    guidanceZh: '欧盟与英国反漂绿法规禁止无第三方认证编号的 100% 可降解或零碳绝对化表述。',
  },
  {
    gateId: 'P0_CROSS_MARKET_INSURANCE_FRAUD',
    categoryZh: '跨市场美国医保补贴错配宣称',
    pattern: /\$\s*0\s*US\s+Insurance|\bUS\s+Insurance\b|\bMedicare\b|\bMedicaid\b|\bTricare\b|\bFSA\s*\/\s*HSA\b|\bHSA\s*\/\s*FSA\b/iu,
    nonUsOnly: true,
    guidanceZh: '欧英站点严禁搬运美国商业医保 $0 报销或 Medicare/FSA 补贴横幅。',
  },
])

function collectTextSurfaces(brief: StorefrontTrustBrief): readonly { readonly field: string; readonly text: string }[] {
  const surfaces: Array<{ field: string; text: string }> = [
    { field: 'title', text: brief.title },
    { field: 'heroHeadline', text: brief.heroHeadline },
    { field: 'claimsText', text: brief.claimsText },
  ]
  if (brief.reimbursementBanner !== undefined && brief.reimbursementBanner !== '') {
    surfaces.push({ field: 'reimbursementBanner', text: brief.reimbursementBanner })
  }
  for (const block of brief.persuasionBlocks) {
    surfaces.push({ field: `persuasionBlocks.${block.id}.heading`, text: block.heading })
    surfaces.push({ field: `persuasionBlocks.${block.id}.body`, text: block.body })
    for (const [idx, pt] of (block.proofPoints ?? []).entries()) {
      surfaces.push({ field: `persuasionBlocks.${block.id}.proofPoints[${String(idx)}]`, text: pt })
    }
  }
  return surfaces
}

export function evaluateStorefrontPrePublishGate(
  brief: StorefrontTrustBrief,
  adHook: AdHookContract,
): StorefrontPrePublishVerdict {
  const violations: StorefrontGateViolation[] = []
  const addContinuity = (
    gateId: StorefrontVetoGateId, categoryZh: string, field: string, offendingSegment: string, guidanceZh: string,
  ): void => {
    violations.push({ gateId, gateGroup: 'ad_hook_continuity', categoryZh, field, offendingSegment, guidanceZh })
  }

  if (brief.skuCode.trim() !== adHook.skuCode.trim()) {
    addContinuity('AD_HOOK_SKU_DISCONTINUITY', '商品编码与广告承诺不一致', 'skuCode', `${brief.skuCode} ≠ ${adHook.skuCode}`, '落地页首屏商品编码必须与投放素材绑定编码完全一致。')
  }
  if (brief.market !== adHook.targetMarket) {
    addContinuity('AD_HOOK_MARKET_DISCONTINUITY', '目标站点与投放国家错位', 'market', `${brief.market} ≠ ${adHook.targetMarket}`, '落地页目标国家站点必须与投放承诺站点一致。')
  }
  const expectedNonUsCurrency = brief.market === 'UK' ? 'GBP' : (brief.market === 'EU' || brief.market === 'DE' ? 'EUR' : null)
  if (
    brief.currency !== adHook.currency
    || Math.abs(brief.displayPrice - adHook.promisedPrice) >= 0.005
    || (expectedNonUsCurrency !== null && brief.currency !== expectedNonUsCurrency)
  ) {
    addContinuity(
      'AD_HOOK_PRICE_OR_CURRENCY_DISCONTINUITY', '首屏价格或币种与广告承诺脱节', 'displayPrice',
      `${brief.currency} ${brief.displayPrice.toFixed(2)} (广告承诺 ${adHook.currency} ${adHook.promisedPrice.toFixed(2)})`,
      '校准首屏展示售价与站点法定结算币种，严禁诱饵加价。',
    )
  }
  if ((adHook.promoCode ?? '').trim() !== (brief.promoCode ?? '').trim()) {
    addContinuity('AD_HOOK_PROMO_DISCONTINUITY', '优惠码与广告承诺不一致', 'promoCode', `${brief.promoCode ?? '无'} ≠ ${adHook.promoCode ?? '无'}`, '同步广告素材承诺的折扣码至落地页首屏。')
  }
  if (NON_US_MARKETS.has(brief.market) && brief.vatIncluded !== true) {
    addContinuity('AD_HOOK_EU_VAT_REQUIRED', '欧英站点必须展示含增值税售价', 'vatIncluded', `${brief.market} vatIncluded=false`, '欧盟、德国与英国消费者保护法要求落地页标价必须包含 VAT 增值税。')
  }

  const isNonUs = NON_US_MARKETS.has(brief.market)
  for (const surface of collectTextSurfaces(brief)) {
    for (const rule of P0_RULES) {
      if (rule.nonUsOnly === true && !isNonUs) continue
      const match = rule.pattern.exec(surface.text)
      if (match !== null) {
        violations.push({
          gateId: rule.gateId, gateGroup: 'p0_compliance', categoryZh: rule.categoryZh,
          field: surface.field, offendingSegment: match[0], guidanceZh: rule.guidanceZh,
        })
      }
    }
  }

  const continuityPassed = !violations.some((v) => v.gateGroup === 'ad_hook_continuity')
  const compliancePassed = !violations.some((v) => v.gateGroup === 'p0_compliance')
  const passed = violations.length === 0
  return { status: passed ? 'PASS' : 'BLOCKED_VETO', publishLocked: !passed, continuityPassed, compliancePassed, violations }
}

export type StorefrontPublishRequest =
  | {
    readonly channel: 'shopify-draft-theme'
    readonly brief: StorefrontTrustBrief
    readonly adHook: AdHookContract
    readonly humanApproved: boolean
    readonly vault: VaultSecretReaderPort
    readonly secretRef: string
    readonly shopDomain: string
    readonly targetThemeId: number | string
    readonly pageHandle?: string
    readonly shopifyPort: ShopifyDraftThemePort
    readonly ledgerStore: LedgerSqliteStore
    readonly actor?: string
  }
  | {
    readonly channel: 'static-preview-webhook'
    readonly brief: StorefrontTrustBrief
    readonly adHook: AdHookContract
    readonly humanApproved: boolean
    readonly gatewayUrl: string
    readonly webhookPort: StaticPreviewWebhookPort
    readonly ledgerStore: LedgerSqliteStore
    readonly actor?: string
  }

export type StorefrontPublishOutcome =
  | {
    readonly ok: false
    readonly code: 'ERR_PUBLISH_VETO_LOCKED' | 'ERR_SHOPIFY_TOKEN_UNAVAILABLE' | 'ERR_SHOPIFY_MAIN_THEME_PROTECTED' | 'ERR_PREVIEW_GATEWAY_SSRF_BLOCKED'
    readonly gate: StorefrontPrePublishVerdict
    readonly observedRole?: string
    readonly messageZh: string
  }
  | {
    readonly ok: true
    readonly channel: 'shopify-draft-theme' | 'static-preview-webhook'
    readonly previewUrl: string
    readonly buildSha256: string
    readonly auditEventId: string
    readonly compiled: CompiledStorefrontBundle
    readonly gate: StorefrontPrePublishVerdict
  }

export async function publishStorefrontDraft(request: StorefrontPublishRequest): Promise<StorefrontPublishOutcome> {
  const gate = evaluateStorefrontPrePublishGate(request.brief, request.adHook)
  if (gate.status !== 'PASS' || request.humanApproved !== true) {
    return { ok: false, code: 'ERR_PUBLISH_VETO_LOCKED', gate, messageZh: '预发布双门禁未通过或尚未完成人工签认，发布通道已物理锁定。' }
  }

  const compiled = compileStorefrontBundle(request.brief)

  if (request.channel === 'shopify-draft-theme') {
    const cleanShop = request.shopDomain.trim().replace(/^https?:\/\//iu, '').replace(/\/.*$/u, '')
    if (!checkSsrfUrl(`https://${cleanShop}`).ok) {
      return { ok: false, code: 'ERR_PREVIEW_GATEWAY_SSRF_BLOCKED', gate, messageZh: '目标店铺域名未通过公网安全校验。' }
    }
    const accessToken = request.vault.getSecret(request.secretRef)
    if (accessToken === null || accessToken.trim() === '') {
      return { ok: false, code: 'ERR_SHOPIFY_TOKEN_UNAVAILABLE', gate, messageZh: '凭据库中未找到有效店铺草稿访问令牌。' }
    }
    const theme = await request.shopifyPort.getTheme({ shopDomain: cleanShop, accessToken, themeId: request.targetThemeId })
    if (theme.role === 'main' || theme.role !== 'unpublished') {
      return {
        ok: false, code: 'ERR_SHOPIFY_MAIN_THEME_PROTECTED', observedRole: theme.role, gate,
        messageZh: `严禁直接覆盖线上在售主题（当前角色：${theme.role}）；仅允许推送至未发布草稿主题。`,
      }
    }

    await request.shopifyPort.uploadAsset({ shopDomain: cleanShop, accessToken, themeId: theme.id, key: compiled.shopifyOs2.sectionKey, value: compiled.shopifyOs2.sectionLiquid })
    await request.shopifyPort.uploadAsset({ shopDomain: cleanShop, accessToken, themeId: theme.id, key: compiled.shopifyOs2.templateKey, value: compiled.shopifyOs2.templateJson })

    const handle = (request.pageHandle ?? `sage-${request.brief.skuCode.toLowerCase()}`).replace(/[^a-z0-9-]/giu, '-')
    const previewCheck = checkSsrfUrl(`https://${cleanShop}/pages/${handle}?preview_theme_id=${encodeURIComponent(String(theme.id))}`)
    if (!previewCheck.ok) {
      return { ok: false, code: 'ERR_PREVIEW_GATEWAY_SSRF_BLOCKED', gate, messageZh: '草稿预览地址未通过安全校验。' }
    }

    const audit = request.ledgerStore.recordAuditCheckpoint(
      {
        eventId: `sf-pub-${randomUUID()}`, matterId: request.adHook.matterId, checkpoint: 'TERMINAL',
        actor: request.actor ?? 'seller-operator', toolOrAction: 'storefront.publish_draft.shopify',
        artifactSha256: compiled.buildSha256,
        eventData: {
          channel: 'shopify-draft-theme', previewUrl: previewCheck.url, buildSha256: compiled.buildSha256,
          packageSha256: compiled.shopifyOs2.packageSha256, themeId: String(theme.id), themeRole: theme.role,
          skuCode: request.brief.skuCode, market: request.brief.market,
        },
      },
      { autoRegisterMatter: true, knownSecrets: [accessToken] },
    )
    return { ok: true, channel: 'shopify-draft-theme', previewUrl: previewCheck.url, buildSha256: compiled.buildSha256, auditEventId: audit.eventId, compiled, gate }
  }

  const gatewayCheck = checkSsrfUrl(request.gatewayUrl)
  if (!gatewayCheck.ok) {
    return { ok: false, code: 'ERR_PREVIEW_GATEWAY_SSRF_BLOCKED', gate, messageZh: '静态预览网关地址命中内网或非加密协议限制，已被安全阻断。' }
  }
  const posted = await request.webhookPort.pushStaticPreview({
    gatewayUrl: gatewayCheck.url, html: compiled.staticHtml, buildSha256: compiled.buildSha256,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Sage-Build-Sha256': compiled.buildSha256 },
  })
  const previewCheck = checkSsrfUrl(posted.previewUrl)
  if (!previewCheck.ok) {
    return { ok: false, code: 'ERR_PREVIEW_GATEWAY_SSRF_BLOCKED', gate, messageZh: '返回的静态预览链接不安全。' }
  }
  const audit = request.ledgerStore.recordAuditCheckpoint(
    {
      eventId: `sf-pub-${randomUUID()}`, matterId: request.adHook.matterId, checkpoint: 'TERMINAL',
      actor: request.actor ?? 'seller-operator', toolOrAction: 'storefront.publish_draft.static_preview',
      artifactSha256: compiled.buildSha256,
      eventData: {
        channel: 'static-preview-webhook', previewUrl: previewCheck.url, buildSha256: compiled.buildSha256,
        skuCode: request.brief.skuCode, market: request.brief.market,
      },
    },
    { autoRegisterMatter: true },
  )
  return { ok: true, channel: 'static-preview-webhook', previewUrl: previewCheck.url, buildSha256: compiled.buildSha256, auditEventId: audit.eventId, compiled, gate }
}
