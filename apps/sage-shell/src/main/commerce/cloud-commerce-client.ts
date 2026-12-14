/**
 * BC-19 (BR-21 transport seam): main-owned HTTPS client for the personal commerce resource API.
 *
 * Contract: Sage-2.0 `drafts/restricted-deploy/desktop-bearer-contract.md` (commit ecd08b8, verified
 * on staging) cross-read against the S2 serializers (`backend/desktop_auth.py`,
 * `backend/desktop_billing.py`, `backend/commerce/billing.py`, `backend/commerce/subscriptions.py`).
 * Where the two disagree the S2 source decides and the difference is recorded in ADR-0648 (order and
 * payment `amount_minor` are JSON integers; refund and credit amounts are strings).
 *
 * Invariants:
 *  - The base URL is injected configuration. It is never hardcoded and a packaged build has none
 *    (no production resource server is deployed). `api.*.sagegogo.com` hosts are resource
 *    indicators, not services, and must never be used as a base URL.
 *  - The bearer token is read from main memory per call and only placed in `Authorization`
 *    (no cookie, query or body token, `credentials: 'omit'`). It never appears in a result.
 *  - Bounded: 10 s timeout, 256 KiB response cap, offset range check before any request.
 *  - The root generation is captured before the request and re-read after it; a changed or closed
 *    generation drops the late answer.
 *  - The server's refusal codes (a closed table of 20) pass through unchanged and only with their
 *    documented HTTP status. An unknown code, a mismatched status or any other body is
 *    `cloud-response-invalid`; nothing is remapped or relaxed.
 *  - There is no retry. Sign-out clears the token, so the next call refuses locally without a
 *    request. A revoked refresh token does not end an issued access token before `exp` (<= 1 h);
 *    the client does not try to emulate an immediate kick-out.
 *  - DTOs are exact-key validated. Unknown values never default to empty or zero.
 */
import { isRecord } from '../../base/record.js'
import { validateMarketHttpsUrl } from '../market/safe-fetch.js'

export const CLOUD_COMMERCE_TIMEOUT_MS = 10_000
export const CLOUD_COMMERCE_MAX_BODY_BYTES = 256 * 1024
export const CLOUD_COMMERCE_PAGE_SIZE = 50
const MAX_OFFSET = 999_999_999
const SOURCE = 'django-commerce'

/** Contract §6: every server refusal code and the only HTTP status it may arrive with. */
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
  'desktop-token-not-yet-valid': 401,
  'desktop-token-scope-denied': 403,
  'desktop-account-not-linked': 403,
  'desktop-account-ambiguous': 403,
  'desktop-account-disabled': 403,
  'desktop-account-not-provisioned': 403,
  'desktop-method-not-allowed': 405,
  'desktop-request-invalid': 400,
  'desktop-order-not-found': 404,
  'desktop-auth-unconfigured': 503,
  'desktop-jwks-unavailable': 503,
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

export type CloudRefusalCode = ServerRefusalCode | ClientRefusalCode

export type CloudResult<T> =
  | { readonly state: 'read'; readonly data: T }
  | { readonly state: 'refused'; readonly code: CloudRefusalCode }

export interface CloudAccount { readonly id: string; readonly displayName: string; readonly email: string }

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
  readonly renewalSetup: { readonly status: 'failed'; readonly separateAuthorizationRequired: true } | null
  /** Opaque: the contract names the field but not its shape. */
  readonly renewal: Readonly<Record<string, unknown>> | null
  readonly capabilities: { readonly cancel: boolean; readonly upgrade: boolean; readonly paymentMethod: boolean; readonly manualPayment: boolean }
}

export interface CloudBilling {
  readonly account: { readonly id: string; readonly displayName: string }
  readonly credits: CloudCredits
  /** Fixed by contract: invoices, payment methods and refunds are not open. */
  readonly capabilities: { readonly subscription: true; readonly invoices: false; readonly paymentMethods: false; readonly refunds: false }
  readonly subscriptions: readonly CloudSubscription[]
}

export type CloudUsageKind = 'grant' | 'reserve' | 'settle' | 'release' | 'freeze' | 'unfreeze' | 'refund' | 'unknown'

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

export interface CloudCommerceClient {
  readonly account: () => Promise<CloudResult<CloudAccount>>
  readonly billing: () => Promise<CloudResult<CloudBilling>>
  readonly subscriptions: () => Promise<CloudResult<readonly CloudSubscription[]>>
  readonly usage: (offset: number) => Promise<CloudResult<CloudUsagePage>>
  readonly orders: (offset: number) => Promise<CloudResult<CloudOrdersPage>>
  readonly orderDetail: (orderId: string) => Promise<CloudResult<CloudOrderDetail>>
}

export interface CloudCommerceClientDeps {
  readonly baseUrl: string
  readonly fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  readonly accessToken: () => string | null
  readonly rootGeneration: () => number | null
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
}

export type CloudBaseUrlResolution =
  | { readonly ok: true; readonly baseUrl: string }
  | { readonly ok: false; readonly code: 'cloud-not-configured' | 'cloud-base-url-invalid' }

/** The base URL is configuration, not code. Packaged builds have none until a production
 *  resource server exists; development builds read one injected, origin-only https URL. */
const RESOURCE_INDICATOR_HOST = /^api(?:\.[^.]+)?\.sagegogo\.com$/iu

export function resolveCloudCommerceBaseUrl(input: {
  readonly isPackaged: boolean
  readonly env: Readonly<Record<string, string | undefined>>
  readonly buildStampBaseUrl?: string | null | undefined
}): CloudBaseUrlResolution {
  const raw = input.isPackaged ? (input.buildStampBaseUrl ?? undefined) : input.env.SAGE_CLOUD_COMMERCE_BASE_URL
  if (typeof raw !== 'string' || raw.trim() === '') return { ok: false, code: 'cloud-not-configured' }
  const verdict = validateMarketHttpsUrl(raw)
  if (!verdict.ok) return { ok: false, code: 'cloud-base-url-invalid' }
  const url = new URL(verdict.url)
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') return { ok: false, code: 'cloud-base-url-invalid' }
  if (RESOURCE_INDICATOR_HOST.test(url.hostname)) return { ok: false, code: 'cloud-base-url-invalid' }
  return { ok: true, baseUrl: url.origin }
}

const refuse = (code: CloudRefusalCode): { readonly state: 'refused'; readonly code: CloudRefusalCode } => ({ state: 'refused', code })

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
const str = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= 256
const strOrEmpty = (value: unknown): value is string => typeof value === 'string' && value.length <= 256
const iso = (value: unknown): value is string => typeof value === 'string' && ISO.test(value) && !Number.isNaN(Date.parse(value))
const isoOrNull = (value: unknown): value is string | null => value === null || iso(value)
const strOrNull = (value: unknown): value is string | null => value === null || str(value)
const nonNegInt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const creditText = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= 64 && !/\s/u.test(value)
const oneOf = <T extends string>(value: unknown, set: readonly T[]): value is T => typeof value === 'string' && (set as readonly string[]).includes(value)

function readCommerceEnvelope(body: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (!exact(body, ['state', 'source', 'currency', ...keys])) return null
  if (body.state !== 'read' || body.source !== SOURCE || body.currency !== 'CNY') return null
  return body
}

function parseAccount(body: unknown): CloudAccount | null {
  if (!exact(body, ['state', 'account']) || body.state !== 'read') return null
  const account = body.account
  if (!exact(account, ['id', 'displayName', 'email'])) return null
  if (!str(account.id) || !strOrEmpty(account.displayName) || !strOrEmpty(account.email)) return null
  return { id: account.id, displayName: account.displayName, email: account.email }
}

function parseSubscription(value: unknown): CloudSubscription | null {
  if (!exact(value, [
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
    if (!exact(setup, ['status', 'separate_authorization_required']) || setup.status !== 'failed' || setup.separate_authorization_required !== true) return null
    renewalSetup = { status: 'failed', separateAuthorizationRequired: true }
  }
  if (value.renewal !== null && !isRecord(value.renewal)) return null
  const caps = value.capabilities
  if (!exact(caps, ['cancel', 'upgrade', 'payment_method', 'manual_payment'])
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
  if (!exact(value, [...BALANCE_KEYS, 'batches', 'refunds_available'])) return null
  for (const key of BALANCE_KEYS) if (!creditText(value[key])) return null
  if (value.refunds_available !== false || !Array.isArray(value.batches)) return null
  const batches: CloudCreditBatch[] = []
  for (const raw of value.batches) {
    if (!isRecord(raw) || !str(raw.id) || !str(raw.source) || !iso(raw.expires_at)) return null
    const balances: Record<string, string> = {}
    for (const [key, entry] of Object.entries(raw)) {
      if (key === 'id' || key === 'source' || key === 'expires_at') continue
      if (!(BALANCE_KEYS as readonly string[]).includes(key) || !creditText(entry)) return null
      balances[key] = entry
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
  if (!exact(account, ['id', 'displayName']) || !str(account.id) || !strOrEmpty(account.displayName)) return null
  const credits = parseCredits(env.credits)
  const subscriptions = parseSubscriptionList(env.subscriptions)
  const caps = env.capabilities
  if (credits === null || subscriptions === null) return null
  if (!exact(caps, ['subscription', 'invoices', 'payment_methods', 'refunds'])
    || caps.subscription !== true || caps.invoices !== false || caps.payment_methods !== false || caps.refunds !== false) return null
  return {
    account: { id: account.id, displayName: account.displayName }, credits,
    capabilities: { subscription: true, invoices: false, paymentMethods: false, refunds: false }, subscriptions,
  }
}

const USAGE_KINDS = ['grant', 'reserve', 'settle', 'release', 'freeze', 'unfreeze', 'refund', 'unknown'] as const

function parseUsage(offset: number) {
  return (body: unknown): CloudUsagePage | null => {
    const env = readCommerceEnvelope(body, ['account_id', 'items', 'offset', 'next_offset', 'total'])
    if (env === null || !str(env.account_id) || env.offset !== offset || !nonNegInt(env.total) || !Array.isArray(env.items)) return null
    if (env.next_offset !== null && env.next_offset !== offset + CLOUD_COMMERCE_PAGE_SIZE) return null
    if (env.items.length > CLOUD_COMMERCE_PAGE_SIZE) return null
    const items: CloudUsageItem[] = []
    for (const raw of env.items) {
      if (!exact(raw, ['id', 'kind', 'quantity', 'batch_id', 'source', 'order_id', 'reservation_id', 'seat_id', 'occurred_at'])) return null
      if (!str(raw.id) || !oneOf(raw.kind, USAGE_KINDS) || !str(raw.batch_id) || !iso(raw.occurred_at)) return null
      if (!oneOf(raw.source, ['subscription', 'purchased', 'unknown'] as const)) return null
      if (!strOrNull(raw.order_id) || !strOrNull(raw.reservation_id) || !strOrNull(raw.seat_id)) return null
      // Source: quantity is null exactly when the kind is unknown.
      if (raw.kind === 'unknown' ? raw.quantity !== null : !creditText(raw.quantity)) return null
      items.push({
        id: raw.id, kind: raw.kind, quantity: raw.quantity as string | null, batchId: raw.batch_id, source: raw.source,
        orderId: raw.order_id, reservationId: raw.reservation_id, seatId: raw.seat_id, occurredAt: raw.occurred_at,
      })
    }
    return { accountId: env.account_id, items, offset, nextOffset: env.next_offset as number | null, total: env.total }
  }
}

function parseOrder(value: unknown): CloudOrder | null {
  if (!exact(value, [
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
    if (!exact(raw, ['id', 'status', 'amount_minor', 'currency', 'paid_at'])) return null
    if (!str(raw.id) || !oneOf(raw.status, PAYMENT_STATUSES) || !nonNegInt(raw.amount_minor) || raw.currency !== 'CNY' || !iso(raw.paid_at)) return null
    payments.push({ id: raw.id, status: raw.status, amountMinor: raw.amount_minor, currency: 'CNY', paidAt: raw.paid_at })
  }
  const delivery = env.delivery
  if (!exact(delivery, ['status']) || !oneOf(delivery.status, ['completed', 'pending', 'not_started'] as const)) return null
  let paymentAttempt: CloudOrderDetail['paymentAttempt'] = null
  if (env.payment_attempt !== null) {
    const attempt = env.payment_attempt
    if (!exact(attempt, ['id', 'status', 'needs_reconciliation', 'expires_at'])) return null
    if (!str(attempt.id) || !str(attempt.status) || typeof attempt.needs_reconciliation !== 'boolean' || !iso(attempt.expires_at)) return null
    paymentAttempt = { id: attempt.id, status: attempt.status, needsReconciliation: attempt.needs_reconciliation, expiresAt: attempt.expires_at }
  }
  const refunds: CloudOrderDetail['refunds'][number][] = []
  for (const raw of env.refunds) {
    if (!exact(raw, ['id', 'state', 'amount_minor', 'currency', 'created_at', 'resolved_at'])) return null
    if (!str(raw.id) || !str(raw.state) || typeof raw.amount_minor !== 'string' || !DECIMAL.test(raw.amount_minor)
      || raw.currency !== 'CNY' || !iso(raw.created_at) || !isoOrNull(raw.resolved_at)) return null
    refunds.push({ id: raw.id, state: raw.state, amountMinor: raw.amount_minor, currency: 'CNY', createdAt: raw.created_at, resolvedAt: raw.resolved_at })
  }
  let invoice: CloudOrderDetail['invoice'] = null
  if (env.invoice !== null) {
    if (!exact(env.invoice, ['status', 'updatedAt']) || !str(env.invoice.status) || !iso(env.invoice.updatedAt)) return null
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

/** The website catch-all answers any unknown `/api/*` path with this envelope: it proves only that
 *  the route does not exist on that deployment, never that the caller is unauthenticated. */
function isWebsiteCatchAll(body: unknown): boolean {
  return exact(body, ['error', 'request_id']) && exact(body.error, ['code', 'message'])
    && body.error.code === 'AUTH_REQUIRED' && typeof body.request_id === 'string'
}

function classifyFailure(status: number, body: unknown): CloudRefusalCode {
  if (exact(body, ['state', 'code']) && body.state === 'refused' && typeof body.code === 'string'
    && Object.hasOwn(SERVER_REFUSAL_HTTP, body.code)) {
    const code = body.code as ServerRefusalCode
    return SERVER_REFUSAL_HTTP[code] === status ? code : 'cloud-response-invalid'
  }
  return status === 401 && isWebsiteCatchAll(body) ? 'cloud-route-missing' : 'cloud-response-invalid'
}

export function createCloudCommerceClient(deps: CloudCommerceClientDeps): CloudCommerceClient {
  const verdict = validateMarketHttpsUrl(deps.baseUrl)
  if (!verdict.ok) throw new Error(`cloud commerce base URL must be a public https URL (${verdict.code})`)
  const base = verdict.url.replace(/\/$/u, '')
  const fetchImpl = deps.fetchImpl ?? ((url, init) => fetch(url, init))
  const timeoutMs = deps.timeoutMs ?? CLOUD_COMMERCE_TIMEOUT_MS

  async function get<T>(path: string, parse: (body: unknown) => T | null): Promise<CloudResult<T>> {
    const token = deps.accessToken()
    if (token === null || token === '') return refuse('cloud-signed-out')
    const generation = deps.rootGeneration()
    if (generation === null) return refuse('cloud-root-closed')

    let response: Response
    let text: string | 'too-large'
    try {
      response = await fetchImpl(`${base}${path}`, {
        method: 'GET',
        redirect: 'manual',
        credentials: 'omit',
        headers: { accept: 'application/json', authorization: `Bearer ${token}` },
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
    if (response.status !== 200) return refuse(classifyFailure(response.status, body))
    const data = body === undefined ? null : parse(body)
    return data === null ? refuse('cloud-response-invalid') : { state: 'read', data }
  }

  const validOffset = (offset: number): boolean => Number.isSafeInteger(offset) && offset >= 0 && offset <= MAX_OFFSET

  return {
    account: () => get('/api/desktop/account', parseAccount),
    billing: () => get('/api/desktop/billing', parseBilling),
    subscriptions: () => get('/api/desktop/subscriptions', (body) => {
      const env = readCommerceEnvelope(body, ['items'])
      return env === null ? null : parseSubscriptionList(env.items)
    }),
    usage: (offset) => validOffset(offset)
      ? get(`/api/desktop/usage?offset=${String(offset)}`, parseUsage(offset))
      : Promise.resolve(refuse('cloud-request-invalid')),
    orders: (offset) => validOffset(offset)
      ? get(`/api/desktop/orders?offset=${String(offset)}`, parseOrders(offset))
      : Promise.resolve(refuse('cloud-request-invalid')),
    // A non-canonical id never reaches the server: Django's uuid converter would not match it and the
    // request would fall into the website catch-all.
    orderDetail: (orderId) => UUID.test(orderId)
      ? get(`/api/desktop/orders/${orderId}`, parseOrderDetail)
      : Promise.resolve(refuse('cloud-request-invalid')),
  }
}
