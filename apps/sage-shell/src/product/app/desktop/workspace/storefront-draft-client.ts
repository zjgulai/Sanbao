/** T6-5: renderer client for the workspace storefront draft route (`/.sage/workspace/storefront`). */
import type {
  StorefrontDraftGateView,
  StorefrontDraftOutcome,
  StorefrontDraftRequest,
} from '../../../../appservice/contracts.js'
import { isRecord } from '../../../../base/record.js'

const STOREFRONT_DRAFT_PATH = '/.sage/workspace/storefront'
const STOREFRONT_DRAFT_TIMEOUT_MS = 15_000

export type StorefrontDraftClientOutcome =
  | StorefrontDraftOutcome
  | { readonly state: 'unavailable'; readonly code: string }

function isGateView(value: unknown): value is StorefrontDraftGateView {
  if (!isRecord(value)) return false
  if (value.status !== 'PASS' && value.status !== 'BLOCKED_VETO') return false
  if (typeof value.publishLocked !== 'boolean' || typeof value.continuityPassed !== 'boolean' || typeof value.compliancePassed !== 'boolean') return false
  if (!Array.isArray(value.violations)) return false
  return value.violations.every((item) => isRecord(item)
    && typeof item.gateId === 'string'
    && (item.gateGroup === 'ad_hook_continuity' || item.gateGroup === 'p0_compliance')
    && typeof item.categoryZh === 'string' && typeof item.field === 'string'
    && typeof item.offendingSegment === 'string' && typeof item.guidanceZh === 'string')
}

function parseOutcome(value: unknown): StorefrontDraftOutcome | undefined {
  if (!isRecord(value)) return undefined
  if (value.state === 'preview') {
    if (typeof value.workspaceId !== 'string' || typeof value.skuLabel !== 'string'
      || typeof value.marketLabel !== 'string' || typeof value.priceSummary !== 'string'
      || typeof value.buildSha256 !== 'string' || typeof value.srcDoc !== 'string'
      || typeof value.publishable !== 'boolean' || !isGateView(value.gate)) return undefined
    return {
      state: 'preview',
      workspaceId: value.workspaceId,
      skuLabel: value.skuLabel,
      marketLabel: value.marketLabel,
      priceSummary: value.priceSummary,
      buildSha256: value.buildSha256,
      srcDoc: value.srcDoc,
      gate: value.gate,
      publishable: value.publishable,
    }
  }
  if (value.state === 'published') {
    if (typeof value.workspaceId !== 'string'
      || (value.channel !== 'shopify-draft-theme' && value.channel !== 'static-preview-webhook')
      || typeof value.previewUrl !== 'string' || typeof value.buildSha256 !== 'string'
      || typeof value.auditEventId !== 'string' || !isGateView(value.gate)) return undefined
    return {
      state: 'published',
      workspaceId: value.workspaceId,
      channel: value.channel,
      previewUrl: value.previewUrl,
      buildSha256: value.buildSha256,
      auditEventId: value.auditEventId,
      gate: value.gate,
    }
  }
  if (value.state === 'refused') {
    if (typeof value.code !== 'string' || value.code === '') return undefined
    return {
      state: 'refused',
      code: value.code,
      ...(value.gate === undefined ? {} : isGateView(value.gate) ? { gate: value.gate } : {}),
      ...(typeof value.observedRole === 'string' ? { observedRole: value.observedRole } : {}),
      ...(typeof value.messageZh === 'string' ? { messageZh: value.messageZh } : {}),
    }
  }
  return undefined
}

export async function postStorefrontDraft(request: StorefrontDraftRequest): Promise<StorefrontDraftClientOutcome> {
  try {
    const response = await fetch(STOREFRONT_DRAFT_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store',
      signal: AbortSignal.timeout(STOREFRONT_DRAFT_TIMEOUT_MS),
    })
    if (!response.ok) return { state: 'unavailable', code: `storefront-draft-http-${String(response.status)}` }
    const body: unknown = await response.json()
    return parseOutcome(body) ?? { state: 'unavailable', code: 'storefront-draft-reading-failed' }
  } catch {
    return { state: 'unavailable', code: 'storefront-draft-request-failed' }
  }
}

export function previewWorkspaceStorefrontDraft(workspaceId: string): Promise<StorefrontDraftClientOutcome> {
  return postStorefrontDraft({ action: 'preview', workspaceId })
}

export function publishWorkspaceStorefrontDraft(workspaceId: string): Promise<StorefrontDraftClientOutcome> {
  return postStorefrontDraft({ action: 'publish', workspaceId, humanApproved: true })
}
