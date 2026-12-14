/**
 * Workspace storefront draft runtime (`T6-5`, `ADR-0668`/`ADR-0670`).
 *
 * Reads the workspace-owned draft file `storefront-draft.json`, compiles the static + Shopify
 * OS 2.0 artifacts, evaluates the dual pre-publish gates, and delegates publish to the existing
 * `storefront-service-bridge` (draft-only Shopify theme or SSRF-checked preview webhook) with
 * every verified build logged to the real ledger SQLite store.
 */
import { lstatSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

import type {
  StorefrontDraftGateView,
  StorefrontDraftOutcome,
  StorefrontDraftRequest,
  WorkspaceListStatus,
} from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import type { LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'
import { assertSafePath } from '../security/path-jail.js'
import {
  compileStorefrontBundle,
  type StorefrontCurrency,
  type StorefrontMarket,
  type StorefrontPersuasionBlock,
  type StorefrontTrustBrief,
} from './storefront-compiler.js'
import {
  evaluateStorefrontPrePublishGate,
  publishStorefrontDraft,
  type AdHookContract,
  type ShopifyDraftThemePort,
  type StaticPreviewWebhookPort,
} from './storefront-service-bridge.js'

export interface StorefrontDraftPublishConfig {
  readonly channel?: 'shopify-draft-theme' | 'static-preview-webhook'
  readonly gatewayUrl?: string
  readonly shopDomain?: string
  readonly targetThemeId?: string | number
  readonly pageHandle?: string
  readonly secretRef?: string
}

interface StorefrontDraftFile {
  readonly brief: StorefrontTrustBrief
  readonly adHook: AdHookContract
  readonly publish?: StorefrontDraftPublishConfig
}

export interface StorefrontDraftRuntimeOptions {
  readonly listWorkspaces: () => Promise<WorkspaceListStatus> | WorkspaceListStatus
  readonly ledgerStore: LedgerSqliteStore
  readonly webhookPort?: StaticPreviewWebhookPort
  readonly shopifyPort?: ShopifyDraftThemePort
  readonly secretReader?: (refId: string) => string | null
}

export type StorefrontDraftRuntime = (request: StorefrontDraftRequest) => Promise<StorefrontDraftOutcome>

const MARKETS: readonly StorefrontMarket[] = ['US', 'EU', 'DE', 'UK']
const CURRENCIES: readonly StorefrontCurrency[] = ['USD', 'EUR', 'GBP']
const MAX_DRAFT_BYTES = 512 * 1024

function boundedString(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max && !value.includes('\0')
}

function parseBrief(value: unknown): StorefrontTrustBrief | undefined {
  if (!isRecord(value)) return undefined
  const { skuCode, market, title, heroHeadline, displayPrice, currency, vatIncluded, promoCode, reimbursementBanner, persuasionBlocks, claimsText } = value
  if (!boundedString(skuCode, 128) || skuCode.trim() === '') return undefined
  if (!MARKETS.includes(market as StorefrontMarket)) return undefined
  if (!boundedString(title, 256) || !boundedString(heroHeadline, 512)) return undefined
  if (typeof displayPrice !== 'number' || !Number.isFinite(displayPrice) || displayPrice <= 0) return undefined
  if (!CURRENCIES.includes(currency as StorefrontCurrency)) return undefined
  if (typeof vatIncluded !== 'boolean') return undefined
  if (promoCode !== undefined && !boundedString(promoCode, 64)) return undefined
  if (reimbursementBanner !== undefined && !boundedString(reimbursementBanner, 512)) return undefined
  if (!boundedString(claimsText, 4096)) return undefined
  if (!Array.isArray(persuasionBlocks) || persuasionBlocks.length > 32) return undefined
  const blocks: StorefrontPersuasionBlock[] = []
  for (const raw of persuasionBlocks) {
    if (!isRecord(raw)) return undefined
    if (!boundedString(raw.id, 64) || !boundedString(raw.heading, 256) || !boundedString(raw.body, 2048)) return undefined
    if (raw.proofPoints !== undefined && (!Array.isArray(raw.proofPoints) || raw.proofPoints.length > 16 || !raw.proofPoints.every((pt) => boundedString(pt, 512)))) return undefined
    blocks.push({
      id: raw.id,
      heading: raw.heading,
      body: raw.body,
      ...(raw.proofPoints === undefined ? {} : { proofPoints: raw.proofPoints as readonly string[] }),
    })
  }
  return {
    skuCode,
    market: market as StorefrontMarket,
    title,
    heroHeadline,
    displayPrice,
    currency: currency as StorefrontCurrency,
    vatIncluded,
    ...(promoCode === undefined ? {} : { promoCode }),
    ...(reimbursementBanner === undefined ? {} : { reimbursementBanner }),
    persuasionBlocks: blocks,
    claimsText,
  }
}

function parseAdHook(value: unknown): AdHookContract | undefined {
  if (!isRecord(value)) return undefined
  const { matterId, skuCode, targetMarket, promisedPrice, currency, promoCode } = value
  if (!boundedString(matterId, 256) || matterId.trim() === '') return undefined
  if (!boundedString(skuCode, 128) || skuCode.trim() === '') return undefined
  if (!MARKETS.includes(targetMarket as StorefrontMarket)) return undefined
  if (typeof promisedPrice !== 'number' || !Number.isFinite(promisedPrice) || promisedPrice <= 0) return undefined
  if (!CURRENCIES.includes(currency as StorefrontCurrency)) return undefined
  if (promoCode !== undefined && !boundedString(promoCode, 64)) return undefined
  return {
    matterId,
    skuCode,
    targetMarket: targetMarket as StorefrontMarket,
    promisedPrice,
    currency: currency as StorefrontCurrency,
    ...(promoCode === undefined ? {} : { promoCode }),
  }
}

function parsePublishConfig(value: unknown): StorefrontDraftPublishConfig | undefined | null {
  if (value === undefined) return undefined
  if (!isRecord(value)) return null
  const { channel, gatewayUrl, shopDomain, targetThemeId, pageHandle, secretRef } = value
  if (channel !== undefined && channel !== 'shopify-draft-theme' && channel !== 'static-preview-webhook') return null
  if (gatewayUrl !== undefined && !boundedString(gatewayUrl, 2048)) return null
  if (shopDomain !== undefined && !boundedString(shopDomain, 253)) return null
  if (targetThemeId !== undefined && ((typeof targetThemeId !== 'string' && typeof targetThemeId !== 'number') || String(targetThemeId).length > 64)) return null
  if (pageHandle !== undefined && !boundedString(pageHandle, 128)) return null
  if (secretRef !== undefined && !boundedString(secretRef, 128)) return null
  return {
    ...(channel === undefined ? {} : { channel }),
    ...(gatewayUrl === undefined ? {} : { gatewayUrl }),
    ...(shopDomain === undefined ? {} : { shopDomain }),
    ...(targetThemeId === undefined ? {} : { targetThemeId }),
    ...(pageHandle === undefined ? {} : { pageHandle }),
    ...(secretRef === undefined ? {} : { secretRef }),
  }
}

function parseDraftFile(value: unknown): StorefrontDraftFile | undefined {
  if (!isRecord(value)) return undefined
  const brief = parseBrief(value.brief)
  const adHook = parseAdHook(value.adHook)
  const publish = parsePublishConfig(value.publish)
  if (brief === undefined || adHook === undefined || publish === null) return undefined
  return { brief, adHook, ...(publish === undefined ? {} : { publish }) }
}

function readDraftFile(workspaceRoot: string): { readonly ok: true; readonly draft: StorefrontDraftFile } | { readonly ok: false; readonly code: string } {
  let filePath: string
  try {
    filePath = assertSafePath(join(workspaceRoot, 'storefront-draft.json'), { allowedRoots: [workspaceRoot] })
    const stat = lstatSync(filePath)
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_DRAFT_BYTES) return { ok: false, code: 'storefront-draft-invalid' }
    const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'))
    const draft = parseDraftFile(parsed)
    return draft === undefined ? { ok: false, code: 'storefront-draft-invalid' } : { ok: true, draft }
  } catch (error) {
    const code = isRecord(error) && typeof error.code === 'string' ? error.code : ''
    return { ok: false, code: code === 'ENOENT' ? 'storefront-draft-missing' : 'storefront-draft-unreadable' }
  }
}

function gateView(verdict: ReturnType<typeof evaluateStorefrontPrePublishGate>): StorefrontDraftGateView {
  return {
    status: verdict.status,
    publishLocked: verdict.publishLocked,
    continuityPassed: verdict.continuityPassed,
    compliancePassed: verdict.compliancePassed,
    violations: verdict.violations.map((violation) => ({
      gateId: violation.gateId,
      gateGroup: violation.gateGroup,
      categoryZh: violation.categoryZh,
      field: violation.field,
      offendingSegment: violation.offendingSegment,
      guidanceZh: violation.guidanceZh,
    })),
  }
}

const defaultWebhookPort: StaticPreviewWebhookPort = {
  async pushStaticPreview(input) {
    const response = await fetch(input.gatewayUrl, {
      method: 'POST',
      headers: { ...input.headers },
      body: input.html,
    })
    if (!response.ok) throw new Error(`storefront-preview-gateway-${String(response.status)}`)
    const body: unknown = await response.json()
    if (!isRecord(body) || typeof body.previewUrl !== 'string' || body.previewUrl.trim() === '') {
      throw new Error('storefront-preview-url-missing')
    }
    return { previewUrl: body.previewUrl }
  },
}

const defaultShopifyPort: ShopifyDraftThemePort = {
  async getTheme({ shopDomain, accessToken, themeId }) {
    const response = await fetch(`https://${shopDomain}/admin/api/2024-10/themes/${encodeURIComponent(String(themeId))}.json`, {
      headers: { 'X-Shopify-Access-Token': accessToken },
    })
    if (!response.ok) throw new Error(`storefront-shopify-theme-${String(response.status)}`)
    const body: unknown = await response.json()
    const theme = isRecord(body) && isRecord(body.theme) ? body.theme : null
    if (theme === null || (typeof theme.id !== 'string' && typeof theme.id !== 'number')
      || typeof theme.name !== 'string' || typeof theme.role !== 'string') {
      throw new Error('storefront-shopify-theme-invalid')
    }
    return { id: theme.id, name: theme.name, role: theme.role }
  },
  async uploadAsset({ shopDomain, accessToken, themeId, key, value }) {
    const response = await fetch(`https://${shopDomain}/admin/api/2024-10/themes/${encodeURIComponent(String(themeId))}/assets.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
      body: JSON.stringify({ asset: { key, value } }),
    })
    if (!response.ok) throw new Error(`storefront-shopify-asset-${String(response.status)}`)
  },
}

async function resolveWorkspaceRoot(
  listWorkspaces: StorefrontDraftRuntimeOptions['listWorkspaces'],
  workspaceId: string,
): Promise<{ readonly ok: true; readonly root: string } | { readonly ok: false; readonly code: string }> {
  let list: WorkspaceListStatus
  try {
    list = await listWorkspaces()
  } catch {
    return { ok: false, code: 'storefront-workspaces-unavailable' }
  }
  if (list.state !== 'read') return { ok: false, code: 'storefront-workspaces-unavailable' }
  const entry = list.entries.find((candidate) => candidate.workspaceId === workspaceId)
  if (entry === undefined) return { ok: false, code: 'storefront-workspace-unknown' }
  if (!isAbsolute(entry.path)) return { ok: false, code: 'storefront-workspace-unavailable' }
  return { ok: true, root: entry.path }
}

export function createStorefrontDraftRuntime(options: StorefrontDraftRuntimeOptions): StorefrontDraftRuntime {
  const webhookPort = options.webhookPort ?? defaultWebhookPort
  const shopifyPort = options.shopifyPort ?? defaultShopifyPort

  return async (request) => {
    const resolved = await resolveWorkspaceRoot(options.listWorkspaces, request.workspaceId)
    if (!resolved.ok) return { state: 'refused', code: resolved.code }
    const loaded = readDraftFile(resolved.root)
    if (!loaded.ok) return { state: 'refused', code: loaded.code }
    const { brief, adHook, publish } = loaded.draft

    if (request.action === 'preview') {
      let compiled: ReturnType<typeof compileStorefrontBundle>
      try {
        compiled = compileStorefrontBundle(brief)
      } catch {
        return { state: 'refused', code: 'storefront-draft-invalid' }
      }
      const verdict = evaluateStorefrontPrePublishGate(brief, adHook)
      return {
        state: 'preview',
        workspaceId: request.workspaceId,
        skuLabel: brief.skuCode,
        marketLabel: brief.market,
        priceSummary: `${brief.currency} ${brief.displayPrice.toFixed(2)}`,
        buildSha256: compiled.buildSha256,
        srcDoc: compiled.staticHtml,
        gate: gateView(verdict),
        publishable: verdict.status === 'PASS',
      }
    }

    const channel = request.channel ?? publish?.channel
    if (channel === undefined) return { state: 'refused', code: 'storefront-publish-config-missing' }
    try {
      if (channel === 'static-preview-webhook') {
        const gatewayUrl = request.gatewayUrl ?? publish?.gatewayUrl
        if (gatewayUrl === undefined || gatewayUrl.trim() === '') {
          return { state: 'refused', code: 'storefront-publish-config-missing' }
        }
        const outcome = await publishStorefrontDraft({
          channel,
          brief,
          adHook,
          humanApproved: request.humanApproved,
          gatewayUrl,
          webhookPort,
          ledgerStore: options.ledgerStore,
          actor: 'workspace-storefront',
        })
        if (!outcome.ok) {
          return {
            state: 'refused',
            code: outcome.code,
            gate: gateView(outcome.gate),
            messageZh: outcome.messageZh,
            ...(outcome.observedRole === undefined ? {} : { observedRole: outcome.observedRole }),
          }
        }
        return {
          state: 'published',
          workspaceId: request.workspaceId,
          channel: outcome.channel,
          previewUrl: outcome.previewUrl,
          buildSha256: outcome.buildSha256,
          auditEventId: outcome.auditEventId,
          gate: gateView(outcome.gate),
        }
      }
      const shopDomain = request.shopDomain ?? publish?.shopDomain
      const targetThemeId = request.targetThemeId ?? publish?.targetThemeId
      const secretRef = request.secretRef ?? publish?.secretRef
      const pageHandle = request.pageHandle ?? publish?.pageHandle
      if (shopDomain === undefined || targetThemeId === undefined || secretRef === undefined) {
        return { state: 'refused', code: 'storefront-publish-config-missing' }
      }
      const outcome = await publishStorefrontDraft({
        channel,
        brief,
        adHook,
        humanApproved: request.humanApproved,
        vault: { getSecret: (refId) => options.secretReader?.(refId) ?? null },
        secretRef,
        shopDomain,
        targetThemeId,
        ...(pageHandle === undefined ? {} : { pageHandle }),
        shopifyPort,
        ledgerStore: options.ledgerStore,
        actor: 'workspace-storefront',
      })
      if (!outcome.ok) {
        return {
          state: 'refused',
          code: outcome.code,
          gate: gateView(outcome.gate),
          messageZh: outcome.messageZh,
          ...(outcome.observedRole === undefined ? {} : { observedRole: outcome.observedRole }),
        }
      }
      return {
        state: 'published',
        workspaceId: request.workspaceId,
        channel: outcome.channel,
        previewUrl: outcome.previewUrl,
        buildSha256: outcome.buildSha256,
        auditEventId: outcome.auditEventId,
        gate: gateView(outcome.gate),
      }
    } catch {
      return { state: 'refused', code: 'storefront-publish-failed' }
    }
  }
}
