/**
 * BC-19 (BR-21 transport seam) + Wave F3 (ADR-0700): main-owned HTTPS client for `/api/desktop/*`.
 *
 * Contract: Sage-2.0 `drafts/restricted-deploy/desktop-bearer-contract.md` cross-read against
 * `backend/desktop_auth.py`, `backend/desktop_billing.py`, `backend/commerce/billing.py`,
 * and `backend/commerce/subscriptions.py` (`cc86a07`).
 *
 * Invariants:
 *  - Base URL is injected configuration. `https://store.sagegogo.com` is normalized to
 *    `https://sagegogo.com` so `/api/desktop/*` never hits a 301 redirect that drops headers.
 *    Explicit-port loopback `http://127.0.0.1:<port>` / `http://[::1]:<port>` / `http://localhost:<port>`
 *    is permitted only in non-packaged development/E2E runs.
 *  - Bearer token stays in `Authorization` only (`credentials: 'omit'`); `X-Billing-Account` is
 *    injected from main state on all 5 account-bound commerce endpoints (`billing`, `subscriptions`,
 *    `usage`, `orders`, `orderDetail`), never on `/api/desktop/account`.
 *  - Commerce DTOs validate all required keys and field types strictly while ignoring unknown
 *    additive backend fields for forward compatibility (`account_context`, extra metadata).
 *  - HTTP `429` (`PROVISIONING_RATE_LIMITED` or generic `cloud-rate-limited`) parses `Retry-After`
 *    into `retryAfterSeconds` without clearing cached balance snapshots upstream.
 */
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'
import { isRecord } from '../../base/record.js'
import {
  normalizeBillingAccountKind,
  normalizeBillingAccountRole,
  sanitizeActivationUrl,
  type BillingAccountKind,
  type BillingAccountRole,
} from '../../domain/billing-account-state.js'
export { sanitizeActivationUrl }
import { validateMarketHttpsUrl } from '../market/safe-fetch.js'
import {
  OIDC_ID_TOKEN_HEADER,
  protocolNegotiationHeaders,
  resolveSageDesktopVersion,
} from './desktop-protocol.js'

export { CURRENT_SAGE_CONTRACT_EPOCH } from './desktop-protocol.js'

export const CLOUD_COMMERCE_TIMEOUT_MS = 10_000
export const CLOUD_COMMERCE_MAX_BODY_BYTES = 256 * 1024
export const CLOUD_COMMERCE_PAGE_SIZE = 50
const MAX_OFFSET = 999_999_999
const SOURCE = 'django-commerce'

/** Contract §6 + Wave F3 account-context & rate-limit refusal codes bound to HTTP status. */
export const SERVER_REFUSAL_HTTP = Object.freeze({
  'desktop-bearer-required': 401,
  'desktop-token-malformed': 401,
  'desktop-token-unsupported-algorithm': 401,
  'desktop-token-unknown-key': 401,
  'desktop-token-signature-invalid': 401,
  'desktop-token-issuer-mismatch': 401,
  'desktop-token-audience-mismatch': 401,
  'desktop-token-client-mismatch': 401,
  'desktop-token-expired': 401,
  'desktop-token-revoked': 401,
  'desktop-token-not-yet-valid': 401,
  'desktop-token-scope-denied': 403,
  'desktop-account-not-linked': 403,
  'desktop-account-ambiguous': 403,
  'desktop-account-disabled': 403,
  'desktop-account-not-provisioned': 403,
  'desktop-method-not-allowed': 405,
  'desktop-request-invalid': 400,
  'desktop-content-type-required': 415,
  'desktop-request-too-large': 413,
  'desktop-order-not-found': 404,
  HOST_VERSION_UNSUPPORTED: 426,
  UPGRADE_REQUIRED: 426,
  OFFICIAL_REVIEW_PUBLISH_REQUIRED: 409,
  SEPARATION_OF_DUTIES_VIOLATION: 409,
  'desktop-auth-unconfigured': 503,
  'desktop-jwks-unavailable': 503,
  ACCOUNT_CONTEXT_REQUIRED: 400,
  ACCOUNT_MISMATCH: 403,
  PROVISIONING_RATE_LIMITED: 429,
} as const)

export type ServerRefusalCode = keyof typeof SERVER_REFUSAL_HTTP

export type ClientRefusalCode =
  | 'cloud-signed-out'
  | 'cloud-root-closed'
  | 'cloud-generation-stale'
  | 'cloud-request-invalid'
  | 'cloud-unreachable'
  | 'cloud-response-too-large'
  | 'cloud-response-invalid'
  | 'cloud-route-missing'
  | 'cloud-rate-limited'

export type CloudRefusalCode = ServerRefusalCode | ClientRefusalCode

export type CloudResult<T> =
  | { readonly state: 'read'; readonly data: T }
  | {
    readonly state: 'refused'
    readonly code: CloudRefusalCode
    readonly retryAfterSeconds?: number | null
    readonly activationUrl?: string
  }

export interface CloudAccount { readonly id: string; readonly displayName: string; readonly email: string }

export interface CloudAccountContext {
  readonly accountId: string
  readonly kind: BillingAccountKind
  readonly rawKind: 'personal' | 'business' | 'enterprise'
  readonly tenantId: string
  readonly tenantName: string
  readonly role: BillingAccountRole
  readonly rawRole: 'owner' | 'billing_admin' | 'admin' | 'member'
}

export interface CloudCreditBatch {
  readonly id: string
  readonly source: string
  readonly expiresAt: string
  readonly balances: Readonly<Record<string, string>>
}

export interface CloudCredits {
  readonly available: string
  readonly reserved: string
  readonly consumed: string
  readonly expired: string
  readonly frozen: string
  readonly refunded: string
  readonly batches: readonly CloudCreditBatch[]
  readonly refundsAvailable: false
}

export interface CloudSubscription {
  readonly id: string
  readonly planCode: string
  readonly billingCycle: string
  readonly status: 'active' | 'scheduled' | 'expired'
  readonly periodStart: string | null
  readonly periodEnd: string | null
  readonly nextCreditGrantAt: string | null
  readonly prepaidThrough: string | null
  readonly autoRenew: boolean
  readonly cancellationState: string
  readonly canCancel: boolean
  readonly renewalSetup: { readonly status: 'failed' | 'not_offered'; readonly separateAuthorizationRequired: true } | null
  /** Opaque: the contract names the field but not its shape. */
  readonly renewal: Readonly<Record<string, unknown>> | null
  readonly capabilities: { readonly cancel: boolean; readonly upgrade: boolean; readonly paymentMethod: boolean; readonly manualPayment: boolean }
}

export const SAGE_DESKTOP_VERSION = resolveSageDesktopVersion()

export interface CloudBilling {
  readonly account: { readonly id: string; readonly displayName: string }
  readonly accountContext?: CloudAccountContext | null
  readonly credits: CloudCredits
  /** Fixed by contract: invoices, payment methods and refunds are not open. */
  readonly capabilities: { readonly subscription: true; readonly invoices: false; readonly paymentMethods: false; readonly refunds: false }
  readonly subscriptions: readonly CloudSubscription[]
  readonly syncedAt?: string
  readonly lastSyncedAt?: string
}

export type CloudUsageKind = 'grant' | 'reserve' | 'settle' | 'release' | 'freeze' | 'unfreeze' | 'refund' | 'appeal_refund' | 'unknown'

export interface CloudUsageItem {
  readonly id: string
  readonly kind: CloudUsageKind
  readonly quantity: string | null
  readonly batchId: string
  readonly source: 'subscription' | 'purchased' | 'unknown'
  readonly orderId: string | null
  readonly reservationId: string | null
  readonly seatId: string | null
  readonly occurredAt: string
  readonly reason?: string | null
  readonly sourceKey?: string | null
  readonly runId?: string | null
  readonly appealNumber?: string | null
}

export interface CloudUsagePage {
  readonly accountId: string
  readonly items: readonly CloudUsageItem[]
  readonly offset: number
  readonly nextOffset: number | null
  readonly total: number
}

export interface CloudOrder {
  readonly id: string
  readonly accountId: string
  readonly status: string
  /** JSON integer in minor units (CNY fen). */
  readonly amountMinor: number
  readonly currency: 'CNY'
  /** Opaque product snapshot; the contract names it but not its shape. */
  readonly snapshot: Readonly<Record<string, unknown>>
  readonly createdAt: string
  readonly paidAt: string | null
  readonly planCode: string | null
  readonly billingCycle: string | null
  readonly seatQuantity: number | null
}

export interface CloudOrdersPage {
  readonly accountId: string
  readonly items: readonly CloudOrder[]
  readonly nextOffset: number | null
}

export type CloudPaymentStatus =
  | 'accepted' | 'duplicate_payment_review' | 'identity_mismatch_review'
  | 'amount_mismatch_review' | 'late_payment_review' | 'payment_review_required'

export interface CloudOrderDetail {
  readonly order: CloudOrder
  readonly payments: readonly {
    readonly id: string; readonly status: CloudPaymentStatus; readonly amountMinor: number; readonly currency: 'CNY'; readonly paidAt: string
  }[]
  readonly delivery: { readonly status: 'completed' | 'pending' | 'not_started' }
  readonly paymentAttempt: { readonly id: string; readonly status: string; readonly needsReconciliation: boolean; readonly expiresAt: string } | null
  readonly refunds: readonly {
    /** Refund amounts are decimal strings of integer minor units. */
    readonly id: string; readonly state: string; readonly amountMinor: string; readonly currency: 'CNY'; readonly createdAt: string; readonly resolvedAt: string | null
  }[]
  readonly invoice: { readonly status: string; readonly updatedAt: string } | null
  readonly needsReview: boolean
  readonly reviewReasons: readonly string[]
}

export interface CloudTokenRevocation {
  readonly revoked: true
  readonly jti: boolean
}

export interface CloudCommerceClient {
  readonly account: () => Promise<CloudResult<CloudAccount>>
  readonly billing: () => Promise<CloudResult<CloudBilling>>
  readonly subscriptions: () => Promise<CloudResult<readonly CloudSubscription[]>>
  readonly usage: (offset: number) => Promise<CloudResult<CloudUsagePage>>
  readonly orders: (offset: number) => Promise<CloudResult<CloudOrdersPage>>
  readonly orderDetail: (orderId: string) => Promise<CloudResult<CloudOrderDetail>>
  readonly revokeToken: (reason?: string) => Promise<CloudResult<CloudTokenRevocation>>
}

export interface CloudCommerceClientDeps {
  readonly baseUrl: string
  readonly isPackaged?: boolean
  readonly fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  readonly accessToken: () => string | null
  readonly idToken?: () => string | null
  readonly billingAccountId?: () => string | null
  readonly rootGeneration: () => number | null
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
  readonly desktopVersion?: string
}

export type CloudBaseUrlResolution =
  | { readonly ok: true; readonly baseUrl: string }
  | { readonly ok: false; readonly code: 'cloud-not-configured' | 'cloud-base-url-invalid' }

const RESOURCE_INDICATOR_HOST = /^api(?:\.[^.]+)?\.sagegogo\.com$/iu
const STORE_REDIRECT_HOST_ORIGIN = 'https://store.sagegogo.com'
const CANONICAL_SAGEGOGO_ORIGIN = 'https://sagegogo.com'

export const PRODUCTION_CLOUD_COMMERCE_BASE_URL = CANONICAL_SAGEGOGO_ORIGIN
export const EXTERNAL_STORE_INSTALL_DOCS_URL = 'https://store.sagegogo.com/install/market.md' as const
export const EXTERNAL_STORE_MCP_V1_URL = 'https://store.sagegogo.com/mcp/v1' as const

export interface CloudCommerceBuildStampHint {
  readonly distribution?: string | null | undefined
  readonly trialBuild?: boolean | null | undefined
  readonly notarized?: boolean | null | undefined
}

export function isProductionReleaseBuildStamp(
  stamp: CloudCommerceBuildStampHint | null | undefined,
): boolean {
  return stamp !== null
    && stamp !== undefined
    && stamp.distribution === 'release'
    && stamp.trialBuild !== true
    && stamp.notarized === true
}

/**
 * Normalize origin-only `https://store.sagegogo.com` -> `https://sagegogo.com` to avoid 301
 * header/body drops while leaving path-bearing external docs/MCP URLs (`.../install/market.md`,
 * `.../mcp/v1`) untouched.
 */
export function normalizeCloudCommerceOrigin(origin: string): string {
  const trimmed = origin.trim().replace(/\/+$/u, '')
  if (trimmed.toLowerCase() === STORE_REDIRECT_HOST_ORIGIN) return CANONICAL_SAGEGOGO_ORIGIN
  try {
    const parsed = new URL(trimmed)
    if (
      parsed.protocol === 'https:'
      && (parsed.hostname.toLowerCase() === 'store.sagegogo.com' || parsed.hostname.toLowerCase() === 'sagegogo.com')
      && (parsed.port === '' || parsed.port === '443')
      && parsed.pathname === '/'
      && parsed.search === ''
      && parsed.hash === ''
      && parsed.username === ''
      && parsed.password === ''
    ) {
      return CANONICAL_SAGEGOGO_ORIGIN
    }
  } catch {
    // Preserve raw trimmed string so downstream URL validators reject malformed inputs.
  }
  return trimmed
}

/** Allow explicit-port `http://127.0.0.1:<port>` / `http://[::1]:<port>` / `http://localhost:<port>` only in unpackaged runs. */
export function validateLoopbackHttpOrigin(
  raw: string,
): { readonly ok: true; readonly origin: string } | { readonly ok: false } {
  const trimmed = raw.trim()
  if (trimmed === '' || trimmed.length > 2048) return { ok: false }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false }
  }
  if (parsed.protocol !== 'http:' || parsed.port === '') return { ok: false }
  if (parsed.username !== '' || parsed.password !== '') return { ok: false }
  if (parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') return { ok: false }
  const portNum = Number.parseInt(parsed.port, 10)
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65_535) return { ok: false }
  const bareHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/gu, '')
  if (bareHost !== '127.0.0.1' && bareHost !== '::1' && bareHost !== 'localhost') return { ok: false }
  return { ok: true, origin: parsed.origin }
}

export function resolveCloudCommerceBaseUrl(input: {
  readonly isPackaged: boolean
  readonly env: Readonly<Record<string, string | undefined>>
  readonly buildStampBaseUrl?: string | null | undefined
  readonly buildStamp?: CloudCommerceBuildStampHint | null | undefined
}): CloudBaseUrlResolution {
  const explicitStampUrl = typeof input.buildStampBaseUrl === 'string' && input.buildStampBaseUrl.trim() !== ''
    ? input.buildStampBaseUrl
    : undefined
  const releaseDefault = input.isPackaged
    && input.buildStampBaseUrl !== null
    && explicitStampUrl === undefined
    && isProductionReleaseBuildStamp(input.buildStamp)
    ? CANONICAL_SAGEGOGO_ORIGIN
    : undefined
  const raw = input.isPackaged
    ? (explicitStampUrl ?? releaseDefault)
    : input.env.SAGE_CLOUD_COMMERCE_BASE_URL
  if (typeof raw !== 'string' || raw.trim() === '') return { ok: false, code: 'cloud-not-configured' }
  if (!input.isPackaged) {
    const loopback = validateLoopbackHttpOrigin(raw)
    if (loopback.ok) return { ok: true, baseUrl: loopback.origin }
  }
  const verdict = validateMarketHttpsUrl(raw)
  if (!verdict.ok) return { ok: false, code: 'cloud-base-url-invalid' }
  const url = new URL(verdict.url)
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') return { ok: false, code: 'cloud-base-url-invalid' }
  if (RESOURCE_INDICATOR_HOST.test(url.hostname)) return { ok: false, code: 'cloud-base-url-invalid' }
  return { ok: true, baseUrl: normalizeCloudCommerceOrigin(url.origin) }
}

export interface PublicBillingCatalogTier {
  readonly code: string
  readonly cycle: 'monthly' | 'annual' | 'one_time'
  readonly amountMinor: number
}

export interface PublicBillingCatalogSummary {
  readonly version: string
  readonly termsVersion: string
  readonly currency: 'CNY'
  readonly planCount: number
  readonly creditPackCount: number
  readonly pricedTiers: readonly PublicBillingCatalogTier[]
  readonly pricedTierCount: number
  readonly oneFenTierCount: number
}

export function parsePublicBillingCatalog(body: unknown): PublicBillingCatalogSummary | null {
  if (!isRecord(body)) return null
  if (typeof body.version !== 'string' || body.version.trim() === '') return null
  if (typeof body.terms_version !== 'string' || body.terms_version.trim() === '') return null
  if (body.currency !== 'CNY' || !Array.isArray(body.plans) || !Array.isArray(body.credit_packs)) return null
  const pricedTiers: PublicBillingCatalogTier[] = []
  for (const rawPlan of body.plans) {
    if (!isRecord(rawPlan) || typeof rawPlan.code !== 'string' || rawPlan.code.trim() === '') return null
    if (rawPlan.monthly_amount_minor !== null && (typeof rawPlan.monthly_amount_minor !== 'number' || !Number.isSafeInteger(rawPlan.monthly_amount_minor) || rawPlan.monthly_amount_minor < 0)) {
      return null
    }
    if (rawPlan.annual_amount_minor !== null && (typeof rawPlan.annual_amount_minor !== 'number' || !Number.isSafeInteger(rawPlan.annual_amount_minor) || rawPlan.annual_amount_minor < 0)) {
      return null
    }
    if (typeof rawPlan.monthly_amount_minor === 'number' && rawPlan.monthly_amount_minor > 0) {
      pricedTiers.push({ code: rawPlan.code, cycle: 'monthly', amountMinor: rawPlan.monthly_amount_minor })
    }
    if (typeof rawPlan.annual_amount_minor === 'number' && rawPlan.annual_amount_minor > 0) {
      pricedTiers.push({ code: rawPlan.code, cycle: 'annual', amountMinor: rawPlan.annual_amount_minor })
    }
  }
  for (const rawPack of body.credit_packs) {
    if (!isRecord(rawPack) || typeof rawPack.code !== 'string' || rawPack.code.trim() === '') return null
    if (typeof rawPack.unit_amount_minor !== 'number' || !Number.isSafeInteger(rawPack.unit_amount_minor) || rawPack.unit_amount_minor <= 0) {
      return null
    }
    pricedTiers.push({ code: rawPack.code, cycle: 'one_time', amountMinor: rawPack.unit_amount_minor })
  }
  const oneFenTierCount = pricedTiers.filter((tier) => tier.amountMinor === 1).length
  return {
    version: body.version,
    termsVersion: body.terms_version,
    currency: 'CNY',
    planCount: body.plans.length,
    creditPackCount: body.credit_packs.length,
    pricedTiers,
    pricedTierCount: pricedTiers.length,
    oneFenTierCount,
  }
}

export function parseRetryAfterSeconds(header: string | null | undefined, nowMs = Date.now()): number | null {
  if (typeof header !== 'string') return null
  const trimmed = header.trim()
  if (trimmed === '') return null
  if (/^\d{1,7}$/u.test(trimmed)) return Number.parseInt(trimmed, 10)
  const targetMs = Date.parse(trimmed)
  if (!Number.isFinite(targetMs)) return null
  return Math.max(0, Math.ceil((targetMs - nowMs) / 1000))
}

const refuse = (
  code: CloudRefusalCode,
  retryAfterSeconds?: number | null,
  activationUrl?: string,
): {
  readonly state: 'refused'
  readonly code: CloudRefusalCode
  readonly retryAfterSeconds?: number | null
  readonly activationUrl?: string
} => ({
  state: 'refused',
  code,
  ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  ...(activationUrl === undefined ? {} : { activationUrl }),
})

// ---------- primitive validators (all return null / false on mismatch, never default) ----------

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/u
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const DECIMAL = /^\d{1,30}$/u

function exact(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (!isRecord(value)) return false
  const actual = Object.keys(value).sort()
  const expected = [...keys].sort()
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}

function hasKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (!isRecord(value)) return false
  return keys.every((key) => Object.hasOwn(value, key))
}

const str = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= 256
const strOrEmpty = (value: unknown): value is string => typeof value === 'string' && value.length <= 256
const iso = (value: unknown): value is string => typeof value === 'string' && ISO.test(value) && !Number.isNaN(Date.parse(value))
const isoOrNull = (value: unknown): value is string | null => value === null || iso(value)
const strOrNull = (value: unknown): value is string | null => value === null || str(value)
const nonNegInt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const creditText = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= 64 && !/\s/u.test(value)
const oneOf = <T extends string>(value: unknown, set: readonly T[]): value is T => typeof value === 'string' && (set as readonly string[]).includes(value)

function readCommerceEnvelope(body: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (!hasKeys(body, ['state', 'source', 'currency', ...keys])) return null
  if (body.state !== 'read' || body.source !== SOURCE || body.currency !== 'CNY') return null
  return body
}

function parseAccount(body: unknown): CloudAccount | null {
  if (!exact(body, ['state', 'account']) || body.state !== 'read') return null
  const account = body.account
  if (!exact(account, ['id', 'displayName', 'email'])) return null
  if (!str(account.id) || !strOrEmpty(account.displayName) || !strOrEmpty(account.email)) return null
  return { id: account.id, displayName: sanitizeSellerOutputText(account.displayName), email: account.email }
}

function parseAccountContext(value: unknown): CloudAccountContext | null {
  if (!hasKeys(value, ['account_id', 'kind', 'tenant_id', 'tenant_name', 'role'])) return null
  if (!str(value.account_id) || !str(value.tenant_id) || !strOrEmpty(value.tenant_name)) return null
  if (!oneOf(value.kind, ['personal', 'business', 'enterprise'] as const)) return null
  if (!oneOf(value.role, ['owner', 'billing_admin', 'admin', 'member'] as const)) return null
  const kind = normalizeBillingAccountKind(value.kind)
  const role = normalizeBillingAccountRole(value.role)
  if (kind === null || role === null) return null
  return {
    accountId: value.account_id,
    kind,
    rawKind: value.kind,
    tenantId: value.tenant_id,
    tenantName: value.tenant_name,
    role,
    rawRole: value.role,
  }
}

function parseSubscription(value: unknown): CloudSubscription | null {
  if (!hasKeys(value, [
    'id', 'plan_code', 'billing_cycle', 'status', 'period_start', 'period_end', 'next_credit_grant_at', 'prepaid_through',
    'auto_renew', 'cancellation_state', 'can_cancel', 'renewal_setup', 'renewal', 'capabilities',
  ])) return null
  if (!str(value.id) || !strOrEmpty(value.plan_code) || !str(value.billing_cycle)) return null
  if (!oneOf(value.status, ['active', 'scheduled', 'expired'] as const)) return null
  if (!isoOrNull(value.period_start) || !isoOrNull(value.period_end) || !isoOrNull(value.next_credit_grant_at) || !isoOrNull(value.prepaid_through)) return null
  if (typeof value.auto_renew !== 'boolean' || typeof value.can_cancel !== 'boolean' || !str(value.cancellation_state)) return null
  let renewalSetup: CloudSubscription['renewalSetup'] = null
  if (value.renewal_setup !== null) {
    const setup = value.renewal_setup
    if (!hasKeys(setup, ['status', 'separate_authorization_required'])
      || (setup.status !== 'failed' && setup.status !== 'not_offered')
      || setup.separate_authorization_required !== true) return null
    renewalSetup = { status: setup.status, separateAuthorizationRequired: true }
  }
  if (value.renewal !== null && !isRecord(value.renewal)) return null
  const caps = value.capabilities
  if (!hasKeys(caps, ['cancel', 'upgrade', 'payment_method', 'manual_payment'])
    || typeof caps.cancel !== 'boolean' || typeof caps.upgrade !== 'boolean'
    || typeof caps.payment_method !== 'boolean' || typeof caps.manual_payment !== 'boolean') return null
  return {
    id: value.id, planCode: value.plan_code, billingCycle: value.billing_cycle, status: value.status,
    periodStart: value.period_start, periodEnd: value.period_end, nextCreditGrantAt: value.next_credit_grant_at,
    prepaidThrough: value.prepaid_through, autoRenew: value.auto_renew, cancellationState: value.cancellation_state,
    canCancel: value.can_cancel, renewalSetup, renewal: value.renewal as Record<string, unknown> | null,
    capabilities: { cancel: caps.cancel, upgrade: caps.upgrade, paymentMethod: caps.payment_method, manualPayment: caps.manual_payment },
  }
}

function parseSubscriptionList(value: unknown): CloudSubscription[] | null {
  if (!Array.isArray(value)) return null
  const rows: CloudSubscription[] = []
  for (const item of value) {
    const row = parseSubscription(item)
    if (row === null) return null
    rows.push(row)
  }
  return rows
}

const BALANCE_KEYS = ['available', 'reserved', 'consumed', 'expired', 'frozen', 'refunded'] as const

function parseCredits(value: unknown): CloudCredits | null {
  if (!hasKeys(value, [...BALANCE_KEYS, 'batches', 'refunds_available'])) return null
  for (const key of BALANCE_KEYS) if (!creditText(value[key])) return null
  if (value.refunds_available !== false || !Array.isArray(value.batches)) return null
  const batches: CloudCreditBatch[] = []
  for (const raw of value.batches) {
    if (!isRecord(raw) || !str(raw.id) || !str(raw.source) || !iso(raw.expires_at)) return null
    const balances: Record<string, string> = {}
    for (const [key, entry] of Object.entries(raw)) {
      if (key === 'id' || key === 'source' || key === 'expires_at') continue
      if ((BALANCE_KEYS as readonly string[]).includes(key)) {
        if (!creditText(entry)) return null
        balances[key] = entry
      }
    }
    batches.push({ id: raw.id, source: raw.source, expiresAt: raw.expires_at, balances })
  }
  return {
    available: value.available as string, reserved: value.reserved as string, consumed: value.consumed as string,
    expired: value.expired as string, frozen: value.frozen as string, refunded: value.refunded as string,
    batches, refundsAvailable: false,
  }
}

function parseBilling(body: unknown): CloudBilling | null {
  const env = readCommerceEnvelope(body, ['account', 'credits', 'capabilities', 'subscriptions'])
  if (env === null) return null
  const account = env.account
  if (!hasKeys(account, ['id', 'displayName']) || !str(account.id) || !strOrEmpty(account.displayName)) return null
  let accountContext: CloudAccountContext | null | undefined
  if (Object.hasOwn(env, 'account_context')) {
    if (env.account_context === null) {
      accountContext = null
    } else {
      const parsedCtx = parseAccountContext(env.account_context)
      if (parsedCtx === null) return null
      accountContext = parsedCtx
    }
  }
  const credits = parseCredits(env.credits)
  const subscriptions = parseSubscriptionList(env.subscriptions)
  const caps = env.capabilities
  if (credits === null || subscriptions === null) return null
  if (!hasKeys(caps, ['subscription', 'invoices', 'payment_methods', 'refunds'])
    || caps.subscription !== true || caps.invoices !== false || caps.payment_methods !== false || caps.refunds !== false) return null
  return {
    account: { id: account.id, displayName: account.displayName },
    ...(accountContext === undefined ? {} : { accountContext }),
    credits,
    capabilities: { subscription: true, invoices: false, paymentMethods: false, refunds: false },
    subscriptions,
  }
}

const USAGE_KINDS = ['grant', 'reserve', 'settle', 'release', 'freeze', 'unfreeze', 'refund', 'appeal_refund', 'unknown'] as const

function parseUsage(offset: number) {
  return (body: unknown): CloudUsagePage | null => {
    const env = readCommerceEnvelope(body, ['account_id', 'items', 'offset', 'next_offset', 'total'])
    if (env === null || !str(env.account_id) || env.offset !== offset || !nonNegInt(env.total) || !Array.isArray(env.items)) return null
    if (env.next_offset !== null && env.next_offset !== offset + CLOUD_COMMERCE_PAGE_SIZE) return null
    if (env.items.length > CLOUD_COMMERCE_PAGE_SIZE) return null
    const items: CloudUsageItem[] = []
    for (const raw of env.items) {
      if (!hasKeys(raw, ['id', 'kind', 'quantity', 'batch_id', 'source', 'order_id', 'reservation_id', 'seat_id', 'occurred_at'])) return null
      if (!str(raw.id) || !oneOf(raw.kind, USAGE_KINDS) || !str(raw.batch_id) || !iso(raw.occurred_at)) return null
      if (!oneOf(raw.source, ['subscription', 'purchased', 'unknown'] as const)) return null
      if (!strOrNull(raw.order_id) || !strOrNull(raw.reservation_id) || !strOrNull(raw.seat_id)) return null
      if (raw.reason !== undefined && !strOrNull(raw.reason)) return null
      if (raw.source_key !== undefined && !strOrNull(raw.source_key)) return null
      if (raw.run_id !== undefined && !strOrNull(raw.run_id)) return null
      if (raw.appeal_number !== undefined && !strOrNull(raw.appeal_number)) return null
      if (raw.kind === 'unknown' ? raw.quantity !== null : !creditText(raw.quantity)) return null
      items.push({
        id: raw.id, kind: raw.kind, quantity: raw.quantity as string | null, batchId: raw.batch_id, source: raw.source,
        orderId: raw.order_id, reservationId: raw.reservation_id, seatId: raw.seat_id, occurredAt: raw.occurred_at,
        ...(raw.reason === undefined ? {} : { reason: raw.reason as string | null }),
        ...(raw.source_key === undefined ? {} : { sourceKey: raw.source_key as string | null }),
        ...(raw.run_id === undefined ? {} : { runId: raw.run_id as string | null }),
        ...(raw.appeal_number === undefined ? {} : { appealNumber: raw.appeal_number as string | null }),
      })
    }
    return { accountId: env.account_id, items, offset, nextOffset: env.next_offset as number | null, total: env.total }
  }
}

function parseOrder(value: unknown): CloudOrder | null {
  if (!hasKeys(value, [
    'id', 'account_id', 'status', 'amount_minor', 'currency', 'snapshot', 'created_at', 'paid_at', 'plan_code', 'billing_cycle', 'seat_quantity',
  ])) return null
  if (!str(value.id) || !str(value.account_id) || !str(value.status) || !nonNegInt(value.amount_minor) || value.currency !== 'CNY') return null
  if (!isRecord(value.snapshot) || !iso(value.created_at) || !isoOrNull(value.paid_at)) return null
  if (!strOrNull(value.plan_code) || !strOrNull(value.billing_cycle)) return null
  if (value.seat_quantity !== null && !nonNegInt(value.seat_quantity)) return null
  return {
    id: value.id, accountId: value.account_id, status: value.status, amountMinor: value.amount_minor, currency: 'CNY',
    snapshot: value.snapshot, createdAt: value.created_at, paidAt: value.paid_at, planCode: value.plan_code,
    billingCycle: value.billing_cycle, seatQuantity: value.seat_quantity,
  }
}

function parseOrders(offset: number) {
  return (body: unknown): CloudOrdersPage | null => {
    const env = readCommerceEnvelope(body, ['account_id', 'items', 'next_offset'])
    if (env === null || !str(env.account_id) || !Array.isArray(env.items) || env.items.length > CLOUD_COMMERCE_PAGE_SIZE) return null
    if (env.next_offset !== null && env.next_offset !== offset + CLOUD_COMMERCE_PAGE_SIZE) return null
    const items: CloudOrder[] = []
    for (const raw of env.items) {
      const order = parseOrder(raw)
      if (order === null) return null
      items.push(order)
    }
    return { accountId: env.account_id, items, nextOffset: env.next_offset as number | null }
  }
}

const PAYMENT_STATUSES = [
  'accepted', 'duplicate_payment_review', 'identity_mismatch_review',
  'amount_mismatch_review', 'late_payment_review', 'payment_review_required',
] as const

function parseOrderDetail(body: unknown): CloudOrderDetail | null {
  const env = readCommerceEnvelope(body, [
    'order', 'payments', 'delivery', 'payment_attempt', 'refunds', 'invoice', 'needs_review', 'review_reasons',
  ])
  if (env === null) return null
  const order = parseOrder(env.order)
  if (order === null || !Array.isArray(env.payments) || !Array.isArray(env.refunds) || !Array.isArray(env.review_reasons)) return null
  const payments: CloudOrderDetail['payments'][number][] = []
  for (const raw of env.payments) {
    if (!hasKeys(raw, ['id', 'status', 'amount_minor', 'currency', 'paid_at'])) return null
    if (!str(raw.id) || !oneOf(raw.status, PAYMENT_STATUSES) || !nonNegInt(raw.amount_minor) || raw.currency !== 'CNY' || !iso(raw.paid_at)) return null
    payments.push({ id: raw.id, status: raw.status, amountMinor: raw.amount_minor, currency: 'CNY', paidAt: raw.paid_at })
  }
  const delivery = env.delivery
  if (!hasKeys(delivery, ['status']) || !oneOf(delivery.status, ['completed', 'pending', 'not_started'] as const)) return null
  let paymentAttempt: CloudOrderDetail['paymentAttempt'] = null
  if (env.payment_attempt !== null) {
    const attempt = env.payment_attempt
    if (!hasKeys(attempt, ['id', 'status', 'needs_reconciliation', 'expires_at'])) return null
    if (!str(attempt.id) || !str(attempt.status) || typeof attempt.needs_reconciliation !== 'boolean' || !iso(attempt.expires_at)) return null
    paymentAttempt = { id: attempt.id, status: attempt.status, needsReconciliation: attempt.needs_reconciliation, expiresAt: attempt.expires_at }
  }
  const refunds: CloudOrderDetail['refunds'][number][] = []
  for (const raw of env.refunds) {
    if (!hasKeys(raw, ['id', 'state', 'amount_minor', 'currency', 'created_at', 'resolved_at'])) return null
    if (!str(raw.id) || !str(raw.state) || typeof raw.amount_minor !== 'string' || !DECIMAL.test(raw.amount_minor)
      || raw.currency !== 'CNY' || !iso(raw.created_at) || !isoOrNull(raw.resolved_at)) return null
    refunds.push({ id: raw.id, state: raw.state, amountMinor: raw.amount_minor, currency: 'CNY', createdAt: raw.created_at, resolvedAt: raw.resolved_at })
  }
  let invoice: CloudOrderDetail['invoice'] = null
  if (env.invoice !== null) {
    if (!hasKeys(env.invoice, ['status', 'updatedAt']) || !str(env.invoice.status) || !iso(env.invoice.updatedAt)) return null
    invoice = { status: env.invoice.status, updatedAt: env.invoice.updatedAt }
  }
  if (typeof env.needs_review !== 'boolean' || !env.review_reasons.every(str)) return null
  return {
    order, payments, delivery: { status: delivery.status }, paymentAttempt, refunds, invoice,
    needsReview: env.needs_review, reviewReasons: env.review_reasons as string[],
  }
}

// ---------- transport ----------

export async function readBoundedCloudBody(response: Response, maxBytes = CLOUD_COMMERCE_MAX_BODY_BYTES): Promise<string | 'too-large'> {
  const declared = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) return 'too-large'
  const reader = response.body?.getReader()
  if (reader === undefined) {
    const text = await response.text()
    return Buffer.byteLength(text, 'utf8') > maxBytes ? 'too-large' : text
  }
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (value === undefined) continue
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined)
      return 'too-large'
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function isWebsiteCatchAll(body: unknown): boolean {
  return exact(body, ['error', 'request_id']) && exact(body.error, ['code', 'message'])
    && body.error.code === 'AUTH_REQUIRED' && typeof body.request_id === 'string'
}

const ALLOWED_REFUSAL_ENVELOPE_KEYS = new Set(['state', 'code', 'activation_url', 'reason'])

function isRefusalEnvelope(body: unknown): body is Record<string, unknown> & { readonly state: 'refused'; readonly code: string } {
  if (!isRecord(body)) return false
  if (body.state !== 'refused' || typeof body.code !== 'string') return false
  return Object.keys(body).every((key) => ALLOWED_REFUSAL_ENVELOPE_KEYS.has(key))
}

function extractSanitizedActivationUrl(code: CloudRefusalCode, body: unknown): string | undefined {
  if (code !== 'desktop-account-not-linked' || !isRecord(body)) return undefined
  const nested = isRecord(body.error) ? body.error.activation_url : undefined
  return sanitizeActivationUrl(body.activation_url ?? nested)
}

export function classifyFailure(status: number, body: unknown): CloudRefusalCode {
  if (isRefusalEnvelope(body) && Object.hasOwn(SERVER_REFUSAL_HTTP, body.code)) {
    const code = body.code as ServerRefusalCode
    return SERVER_REFUSAL_HTTP[code] === status ? code : 'cloud-response-invalid'
  }
  if (isRecord(body) && isRecord(body.error) && typeof body.error.code === 'string'
    && Object.hasOwn(SERVER_REFUSAL_HTTP, body.error.code)) {
    const code = body.error.code as ServerRefusalCode
    if (SERVER_REFUSAL_HTTP[code] === status) return code
  }
  if (status === 429) return 'cloud-rate-limited'
  if (status === 426) return 'UPGRADE_REQUIRED'
  return status === 401 && isWebsiteCatchAll(body) ? 'cloud-route-missing' : 'cloud-response-invalid'
}

export function createCloudCommerceClient(deps: CloudCommerceClientDeps): CloudCommerceClient {
  const loopback = deps.isPackaged === true ? { ok: false as const } : validateLoopbackHttpOrigin(deps.baseUrl)
  let base: string
  if (loopback.ok) {
    base = loopback.origin
  } else {
    const verdict = validateMarketHttpsUrl(deps.baseUrl)
    if (!verdict.ok) throw new Error(`cloud commerce base URL must be a public https URL (${verdict.code})`)
    base = normalizeCloudCommerceOrigin(verdict.url.replace(/\/$/u, ''))
  }
  const fetchImpl = deps.fetchImpl ?? ((url, init) => fetch(url, init))
  const timeoutMs = deps.timeoutMs ?? CLOUD_COMMERCE_TIMEOUT_MS
  const negotiationHeaders = protocolNegotiationHeaders(deps.desktopVersion)

  async function get<T>(
    path: string,
    parse: (body: unknown) => T | null,
    accountBound: boolean,
    includeIdToken = false,
  ): Promise<CloudResult<T>> {
    const token = deps.accessToken()
    if (token === null || token === '') return refuse('cloud-signed-out')
    const generation = deps.rootGeneration()
    if (generation === null) return refuse('cloud-root-closed')

    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: `Bearer ${token}`,
      ...negotiationHeaders,
    }
    if (accountBound) {
      const accountId = deps.billingAccountId?.()?.trim() ?? null
      if (accountId !== null && accountId !== '') {
        headers['x-billing-account'] = accountId
      }
    }
    if (includeIdToken) {
      const rawIdToken = deps.idToken?.()?.trim() ?? null
      if (rawIdToken !== null && rawIdToken !== '') {
        headers[OIDC_ID_TOKEN_HEADER] = rawIdToken
      }
    }

    let response: Response
    let text: string | 'too-large'
    try {
      response = await fetchImpl(`${base}${path}`, {
        method: 'GET',
        redirect: 'manual',
        credentials: 'omit',
        headers,
        signal: deps.signal === undefined ? AbortSignal.timeout(timeoutMs) : AbortSignal.any([deps.signal, AbortSignal.timeout(timeoutMs)]),
      })
      text = await readBoundedCloudBody(response)
    } catch {
      return refuse('cloud-unreachable')
    }
    if (deps.rootGeneration() !== generation) return refuse('cloud-generation-stale')
    if (text === 'too-large') return refuse('cloud-response-too-large')

    let body: unknown
    try {
      body = JSON.parse(text)
    } catch {
      body = undefined
    }
    if (response.status !== 200) {
      const code = classifyFailure(response.status, body)
      const activationUrl = extractSanitizedActivationUrl(code, body)
      if (response.status === 429) {
        const rawRetryAfter = response.headers.get('retry-after')
        if (rawRetryAfter !== null) {
          return refuse(code, parseRetryAfterSeconds(rawRetryAfter), activationUrl)
        }
      }
      return refuse(code, undefined, activationUrl)
    }
    const data = body === undefined ? null : parse(body)
    return data === null ? refuse('cloud-response-invalid') : { state: 'read', data }
  }

  const validOffset = (offset: number): boolean => Number.isSafeInteger(offset) && offset >= 0 && offset <= MAX_OFFSET

  return {
    account: () => get('/api/desktop/account', parseAccount, false, true),
    billing: () => get('/api/desktop/billing', parseBilling, true, true),
    subscriptions: () => get('/api/desktop/subscriptions', (body) => {
      const env = readCommerceEnvelope(body, ['items'])
      return env === null ? null : parseSubscriptionList(env.items)
    }, true),
    usage: (offset) => validOffset(offset)
      ? get(`/api/desktop/usage?offset=${String(offset)}`, parseUsage(offset), true)
      : Promise.resolve(refuse('cloud-request-invalid')),
    orders: (offset) => validOffset(offset)
      ? get(`/api/desktop/orders?offset=${String(offset)}`, parseOrders(offset), true)
      : Promise.resolve(refuse('cloud-request-invalid')),
    orderDetail: (orderId) => UUID.test(orderId)
      ? get(`/api/desktop/orders/${orderId}`, parseOrderDetail, true)
      : Promise.resolve(refuse('cloud-request-invalid')),
    revokeToken: async (reason) => {
      const token = deps.accessToken()
      if (token === null || token === '') return refuse('cloud-signed-out')
      const generation = deps.rootGeneration()
      if (generation === null) return refuse('cloud-root-closed')
      let normalizedReason = 'desktop_self_logout'
      if (reason !== undefined) {
        if (typeof reason !== 'string' || reason.trim() === '' || reason.trim().length > 200) {
          return refuse('cloud-request-invalid')
        }
        normalizedReason = reason.trim()
      }
      const headers: Record<string, string> = {
        ...negotiationHeaders,
        accept: 'application/json',
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      }
      let response: Response
      let text: string | 'too-large'
      try {
        response = await fetchImpl(`${base}/api/desktop/token/revoke`, {
          method: 'POST',
          redirect: 'manual',
          credentials: 'omit',
          headers,
          body: JSON.stringify({ reason: normalizedReason }),
          signal: deps.signal === undefined
            ? AbortSignal.timeout(timeoutMs)
            : AbortSignal.any([deps.signal, AbortSignal.timeout(timeoutMs)]),
        })
        text = await readBoundedCloudBody(response)
      } catch {
        return refuse('cloud-unreachable')
      }
      if (deps.rootGeneration() !== generation) return refuse('cloud-generation-stale')
      if (text === 'too-large') return refuse('cloud-response-too-large')
      let body: unknown
      try { body = JSON.parse(text) } catch { body = undefined }
      if (response.status !== 200) {
        const code = classifyFailure(response.status, body)
        const activationUrl = extractSanitizedActivationUrl(code, body)
        if (response.status === 429) {
          const rawRetryAfter = response.headers.get('retry-after')
          if (rawRetryAfter !== null) return refuse(code, parseRetryAfterSeconds(rawRetryAfter), activationUrl)
        }
        return refuse(code, undefined, activationUrl)
      }
      if (body === undefined || !exact(body, ['state', 'revoked', 'jti'])) return refuse('cloud-response-invalid')
      if (body.state !== 'revoked' || body.revoked !== true || typeof body.jti !== 'boolean') {
        return refuse('cloud-response-invalid')
      }
      return { state: 'read', data: { revoked: true, jti: body.jti } }
    },
  }
}
