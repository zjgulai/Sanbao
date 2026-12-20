import type { DesktopOnboarding, DesktopReviewFinding, DesktopReviewReport, DesktopReviews, DesktopSettingsLeaf } from './client.js'
import { isNonEmptyString, isRecord, isSafeCount, parseArrayStrict } from '../../../../base/record.js'
import {
  parseBillingAccountProjection,
  type BillingAccountKind,
  type BillingAccountProjection,
  type BillingAccountRole,
  type BillingAccountStatus,
} from '../../../../domain/billing-account-state.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'

/** ADR-0312: closed-world parse; a malformed list or row omits the whole slot (the page then
 *  shows no leaf region instead of half-read rows). */
export function parseSettingsLeaves(input: unknown): readonly DesktopSettingsLeaf[] | null {
  return parseArrayStrict(input, (leaf) => {
    if (!isRecord(leaf) || !isNonEmptyString(leaf.leafId) || !isNonEmptyString(leaf.title)
      || (leaf.state !== 'read' && leaf.state !== 'unavailable')
      || !isNonEmptyString(leaf.source) || typeof leaf.note !== 'string') return null
    return { leafId: leaf.leafId, title: leaf.title, state: leaf.state, source: leaf.source, note: leaf.note }
  })
}

const REVIEW_SEVERITIES = new Set(['high', 'medium', 'low'])
const REVIEW_STATUSES = new Set(['pending', 'applied', 'dismissed'])

function parseReviewReport(input: unknown): DesktopReviewReport | null {
  if (!isRecord(input) || typeof input.reportId !== 'string' || input.reportId === ''
    || typeof input.matterId !== 'string' || input.matterId === ''
    || (input.artifactId !== null && typeof input.artifactId !== 'string')
    || typeof input.verdict !== 'string'
    || !Array.isArray(input.expertIds) || !input.expertIds.every((id) => typeof id === 'string')
    || typeof input.createdAt !== 'string' || typeof input.updatedAt !== 'string') return null
  if (input.rewrittenText !== undefined && input.rewrittenText !== null && typeof input.rewrittenText !== 'string') return null
  if (input.rewrittenAt !== undefined && input.rewrittenAt !== null && typeof input.rewrittenAt !== 'string') return null
  return {
    reportId: input.reportId, matterId: input.matterId,
    artifactId: input.artifactId as string | null, verdict: input.verdict,
    expertIds: input.expertIds as readonly string[],
    createdAt: input.createdAt, updatedAt: input.updatedAt,
    ...(input.rewrittenText === undefined ? {} : { rewrittenText: input.rewrittenText as string | null }),
    ...(input.rewrittenAt === undefined ? {} : { rewrittenAt: input.rewrittenAt as string | null }),
  }
}

function parseReviewFinding(input: unknown): DesktopReviewFinding | null {
  if (!isRecord(input) || typeof input.findingId !== 'string' || input.findingId === ''
    || typeof input.reportId !== 'string' || input.reportId === ''
    || typeof input.category !== 'string' || typeof input.quote !== 'string'
    || typeof input.suggestion !== 'string'
    || (input.basis !== null && typeof input.basis !== 'string')
    || typeof input.severity !== 'string' || !REVIEW_SEVERITIES.has(input.severity)
    || typeof input.status !== 'string' || !REVIEW_STATUSES.has(input.status)
    || (input.appliedAt !== null && typeof input.appliedAt !== 'string')
    || (input.dismissedAt !== null && typeof input.dismissedAt !== 'string')
    || typeof input.createdAt !== 'string' || typeof input.updatedAt !== 'string') return null
  return {
    findingId: input.findingId, reportId: input.reportId, category: input.category,
    severity: input.severity as DesktopReviewFinding['severity'],
    quote: input.quote, suggestion: input.suggestion,
    basis: input.basis as string | null,
    status: input.status as DesktopReviewFinding['status'],
    appliedAt: input.appliedAt as string | null, dismissedAt: input.dismissedAt as string | null,
    createdAt: input.createdAt, updatedAt: input.updatedAt,
  }
}

export function parseOnboarding(input: unknown): DesktopOnboarding | null {
  if (!isRecord(input)) return null
  if (input.state === 'unavailable') {
    return { state: 'unavailable', code: typeof input.code === 'string' ? input.code : null }
  }
  if (input.state !== 'read' || typeof input.completed !== 'boolean') return null
  return { state: 'read', completed: input.completed }
}

export function parseReviews(input: unknown): DesktopReviews | null {
  if (!isRecord(input)) return null
  if (input.state === 'unavailable') {
    return { state: 'unavailable', code: typeof input.code === 'string' ? input.code : null }
  }
  if (input.state !== 'read' || typeof input.capturedAt !== 'string') return null
  const reports = parseArrayStrict(input.reports, parseReviewReport)
  const findings = reports === null ? null : parseArrayStrict(input.findings, parseReviewFinding)
  return reports !== null && findings !== null ? { state: 'read', capturedAt: input.capturedAt, reports, findings } : null
}

export interface DesktopLocalTokenLimitAlert {
  readonly at: string
  readonly matterRef: string
  readonly exceededKinds: readonly ('daily' | 'session')[]
  readonly source: 'user-send' | 'playbook' | 'automation' | 'domain'
}

export type DesktopLocalTokenLimits =
  | {
    readonly state: 'read'
    readonly status: 'unset' | 'ok' | 'exceeded'
    readonly dailyTokenLimit: number | null
    readonly sessionTokenLimit: number | null
    readonly dailyTokens: number
    readonly sessionTokens: number | null
    readonly sessionScopeKey: string | null
    readonly exceededKinds: readonly ('daily' | 'session')[]
    readonly updatedAt: string | null
    readonly alerts: readonly DesktopLocalTokenLimitAlert[]
  }
  | {
    readonly state: 'unavailable'
    readonly status: 'unavailable'
    readonly reason: string
    readonly dailyTokenLimit: number | null
    readonly sessionTokenLimit: number | null
    readonly dailyTokens: null
    readonly sessionTokens: null
    readonly sessionScopeKey: string | null
    readonly exceededKinds: readonly []
    readonly updatedAt: string | null
    readonly alerts: readonly DesktopLocalTokenLimitAlert[]
  }

function limitOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= Number.MAX_SAFE_INTEGER)
}

function parseTokenLimitAlerts(value: unknown): readonly DesktopLocalTokenLimitAlert[] {
  if (!Array.isArray(value)) return []
  const alerts: DesktopLocalTokenLimitAlert[] = []
  for (const row of value) {
    if (!isRecord(row) || typeof row.at !== 'string' || typeof row.matterRef !== 'string') continue
    if (!Array.isArray(row.exceededKinds) || !row.exceededKinds.every((k) => k === 'daily' || k === 'session')) continue
    if (row.source !== 'user-send' && row.source !== 'playbook' && row.source !== 'automation' && row.source !== 'domain') continue
    alerts.push({ at: row.at, matterRef: row.matterRef, exceededKinds: [...row.exceededKinds], source: row.source })
  }
  return alerts
}

export function parseLocalTokenLimits(input: unknown): DesktopLocalTokenLimits | null {
  if (!isRecord(input)) return null
  if (!limitOrNull(input.dailyTokenLimit) || !limitOrNull(input.sessionTokenLimit)) return null
  const updatedAt = input.updatedAt === null || typeof input.updatedAt === 'string' ? input.updatedAt : null
  const sessionScopeKey = input.sessionScopeKey === null || typeof input.sessionScopeKey === 'string' ? input.sessionScopeKey : null
  const alerts = parseTokenLimitAlerts(input.alerts)
  if (input.state === 'unavailable' && input.status === 'unavailable' && typeof input.reason === 'string' && input.reason !== '') {
    return {
      state: 'unavailable', status: 'unavailable', reason: input.reason,
      dailyTokenLimit: input.dailyTokenLimit, sessionTokenLimit: input.sessionTokenLimit,
      dailyTokens: null, sessionTokens: null, sessionScopeKey, exceededKinds: [], updatedAt, alerts,
    }
  }
  if (input.state !== 'read' || (input.status !== 'unset' && input.status !== 'ok' && input.status !== 'exceeded')) return null
  if (!isSafeCount(input.dailyTokens) || (input.sessionTokens !== null && !isSafeCount(input.sessionTokens))) return null
  if (!Array.isArray(input.exceededKinds) || !input.exceededKinds.every((k) => k === 'daily' || k === 'session')) return null
  return {
    state: 'read', status: input.status,
    dailyTokenLimit: input.dailyTokenLimit, sessionTokenLimit: input.sessionTokenLimit,
    dailyTokens: input.dailyTokens, sessionTokens: input.sessionTokens, sessionScopeKey,
    exceededKinds: [...input.exceededKinds], updatedAt, alerts,
  }
}

export interface DesktopReadoutDomainStores {
  readonly briefs: number
  readonly specs: number
  readonly outcomes: number
  readonly goals: number
  readonly schedules: number
  readonly flowRuns: number
  readonly reviews: number
  readonly dreams: number
  readonly auditEvents: number
  readonly metricsIndicators: number
}

const DOMAIN_STORE_KEYS = [
  'briefs', 'specs', 'outcomes', 'goals', 'schedules',
  'flowRuns', 'reviews', 'dreams', 'auditEvents', 'metricsIndicators',
] as const

export function parseReadoutDomainStores(value: unknown): DesktopReadoutDomainStores | null {
  if (!isRecord(value)) return null
  const out: Record<string, number> = {}
  for (const key of DOMAIN_STORE_KEYS) {
    const raw = value[key]
    if (!isSafeCount(raw)) return null
    out[key] = raw
  }
  return out as unknown as DesktopReadoutDomainStores
}

const CLOUD_COMMERCE_ROUTE = '/.sage/cloud-commerce'
const DECIMAL_CREDIT_RE = /^\d+(?:\.\d+)?$/u

export const DESKTOP_CLOUD_WEBSITE_SECTIONS = [
  'billing-credits',
  'enterprise-console',
  'enterprise-members',
  'enterprise-quota',
  'enterprise-offboarding',
  'store-apply',
] as const

export type DesktopCloudWebsiteSection = (typeof DESKTOP_CLOUD_WEBSITE_SECTIONS)[number]

export function isDesktopCloudWebsiteSection(value: unknown): value is DesktopCloudWebsiteSection {
  return typeof value === 'string' && (DESKTOP_CLOUD_WEBSITE_SECTIONS as readonly string[]).includes(value)
}

export interface DesktopCloudAccountContext {
  readonly accountId: string
  readonly kind: BillingAccountKind
  readonly rawKind: 'personal' | 'business' | 'enterprise'
  readonly tenantId: string | null
  readonly tenantName: string | null
  readonly role: BillingAccountRole
  readonly rawRole: 'owner' | 'billing_admin' | 'admin' | 'member'
}

export interface DesktopCloudCreditsSnapshot {
  readonly available: string
  readonly reserved: string
  readonly consumed: string
  readonly expired: string | null
  readonly frozen: string | null
  readonly refunded: string | null
  readonly batchCount: number
  readonly sharedPoolQuota: string | null
  readonly sharedPoolUsed: string | null
}

export interface DesktopCloudSubscriptionSummary {
  readonly id: string
  readonly planCode: string
  readonly billingCycle: string
  readonly status: 'active' | 'scheduled' | 'expired'
  readonly periodStart: string | null
  readonly periodEnd: string | null
}

export interface DesktopCloudBillingSnapshot {
  readonly accountId: string
  readonly displayName: string
  readonly accountContext: DesktopCloudAccountContext | null
  readonly credits: DesktopCloudCreditsSnapshot
  readonly subscriptions: readonly DesktopCloudSubscriptionSummary[]
  readonly planLabel: string | null
  readonly accountStatus: BillingAccountStatus
  readonly syncedAt: string | null
}

export function normalizeDesktopBillingKind(raw: unknown): {
  readonly kind: BillingAccountKind
  readonly rawKind: 'personal' | 'business' | 'enterprise'
} | null {
  if (raw === 'personal') return { kind: 'personal', rawKind: 'personal' }
  if (raw === 'business') return { kind: 'enterprise', rawKind: 'business' }
  if (raw === 'enterprise') return { kind: 'enterprise', rawKind: 'enterprise' }
  return null
}

export function normalizeDesktopBillingRole(raw: unknown): {
  readonly role: BillingAccountRole
  readonly rawRole: 'owner' | 'billing_admin' | 'admin' | 'member'
} | null {
  if (raw === 'owner') return { role: 'owner', rawRole: 'owner' }
  if (raw === 'billing_admin') return { role: 'admin', rawRole: 'billing_admin' }
  if (raw === 'admin') return { role: 'admin', rawRole: 'admin' }
  if (raw === 'member') return { role: 'member', rawRole: 'member' }
  return null
}

function parseCreditDecimalText(raw: unknown): string | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null
    return String(raw)
  }
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return DECIMAL_CREDIT_RE.test(trimmed) ? trimmed : null
}

export function formatDesktopCreditDisplay(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '—'
  const normalized = parseCreditDecimalText(raw)
  if (normalized === null) return '—'
  const [whole, fraction] = normalized.split('.')
  if (whole === undefined) return '—'
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/gu, ',')
  return fraction === undefined ? grouped : `${grouped}.${fraction}`
}

function formatPlanCodeLabel(planCode: string | null | undefined, kind?: BillingAccountKind): string | null {
  if (!isNonEmptyString(planCode)) return null
  const lower = planCode.trim().toLowerCase()
  if (lower === 'pro_plus' || lower === 'pro+' || lower === 'pro-plus') return 'Pro+ 个人主力版'
  if (lower === 'pro') return 'Pro 个人版'
  if (lower === 'teams' || lower === 'team') return 'Teams 企业版'
  if (lower === 'enterprise') return 'Enterprise 企业版'
  if (lower === 'free' || lower === 'starter') return kind === 'enterprise' ? '企业基础版' : '基础版'
  return planCode.trim()
}

export function parseDesktopCloudAccountContext(raw: unknown): DesktopCloudAccountContext | null {
  if (!isRecord(raw)) return null
  const accountId = isNonEmptyString(raw.accountId)
    ? raw.accountId.trim()
    : isNonEmptyString(raw.account_id)
      ? raw.account_id.trim()
      : null
  if (accountId === null) return null
  const kindParsed = normalizeDesktopBillingKind(raw.rawKind ?? raw.kind)
  const roleParsed = normalizeDesktopBillingRole(raw.rawRole ?? raw.role)
  if (kindParsed === null || roleParsed === null) return null
  const tenantId = isNonEmptyString(raw.tenantId)
    ? raw.tenantId.trim()
    : isNonEmptyString(raw.tenant_id)
      ? raw.tenant_id.trim()
      : null
  const tenantName = typeof raw.tenantName === 'string' && raw.tenantName.trim() !== ''
    ? raw.tenantName.trim()
    : typeof raw.tenant_name === 'string' && raw.tenant_name.trim() !== ''
      ? raw.tenant_name.trim()
      : null
  return {
    accountId,
    kind: kindParsed.kind,
    rawKind: kindParsed.rawKind,
    tenantId,
    tenantName,
    role: roleParsed.role,
    rawRole: roleParsed.rawRole,
  }
}

function parseSubscriptionRows(raw: unknown): readonly DesktopCloudSubscriptionSummary[] {
  if (!Array.isArray(raw)) return []
  const rows: DesktopCloudSubscriptionSummary[] = []
  for (const item of raw) {
    if (!isRecord(item) || !isNonEmptyString(item.id)) continue
    const planCode = typeof item.planCode === 'string'
      ? item.planCode
      : typeof item.plan_code === 'string'
        ? item.plan_code
        : ''
    const billingCycle = isNonEmptyString(item.billingCycle)
      ? item.billingCycle
      : isNonEmptyString(item.billing_cycle)
        ? item.billing_cycle
        : 'monthly'
    const status = item.status === 'active' || item.status === 'scheduled' || item.status === 'expired'
      ? item.status
      : null
    if (status === null) continue
    const periodStart = isNonEmptyString(item.periodStart)
      ? item.periodStart
      : isNonEmptyString(item.period_start)
        ? item.period_start
        : null
    const periodEnd = isNonEmptyString(item.periodEnd)
      ? item.periodEnd
      : isNonEmptyString(item.period_end)
        ? item.period_end
        : null
    rows.push({ id: item.id, planCode, billingCycle, status, periodStart, periodEnd })
  }
  return rows
}

export function parseDesktopCloudBillingSnapshot(raw: unknown): DesktopCloudBillingSnapshot | null {
  if (!isRecord(raw)) return null
  const payload = raw.state === 'read' && isRecord(raw.data) ? raw.data : raw
  if (!isRecord(payload)) return null
  const accountContext = parseDesktopCloudAccountContext(payload.accountContext ?? payload.account_context)
  const accountObj = isRecord(payload.account) ? payload.account : null
  const accountId = accountObj !== null && isNonEmptyString(accountObj.id)
    ? accountObj.id.trim()
    : accountContext?.accountId ?? null
  if (accountId === null) return null
  const displayName = accountContext?.tenantName
    ?? (accountObj !== null && typeof accountObj.displayName === 'string' ? accountObj.displayName.trim() : '')
  const creditsObj = isRecord(payload.credits) ? payload.credits : null
  if (creditsObj === null) return null
  const available = parseCreditDecimalText(creditsObj.available)
  const reserved = parseCreditDecimalText(creditsObj.reserved ?? creditsObj.held)
  const consumed = parseCreditDecimalText(creditsObj.consumed)
  if (available === null || reserved === null || consumed === null) return null
  const expired = parseCreditDecimalText(creditsObj.expired)
  const frozen = parseCreditDecimalText(creditsObj.frozen)
  const refunded = parseCreditDecimalText(creditsObj.refunded)
  const batchCount = Array.isArray(creditsObj.batches) ? creditsObj.batches.length : 0
  const sharedPoolQuota = parseCreditDecimalText(
    creditsObj.sharedPoolQuota
    ?? creditsObj.shared_pool_quota
    ?? creditsObj.cycleQuota
    ?? creditsObj.cycle_quota
    ?? payload.sharedPoolQuota
    ?? payload.cycleQuotaCredits,
  )
  const sharedPoolUsed = parseCreditDecimalText(
    creditsObj.sharedPoolUsed
    ?? creditsObj.shared_pool_used
    ?? payload.sharedPoolUsed
    ?? payload.sharedCapUsed,
  )
  const subscriptions = parseSubscriptionRows(payload.subscriptions)
  const activeSub = subscriptions.find((s) => s.status === 'active') ?? subscriptions[0]
  const planLabel = isNonEmptyString(payload.planLabel)
    ? payload.planLabel.trim()
    : formatPlanCodeLabel(activeSub?.planCode, accountContext?.kind)
  const rawStatus = payload.accountStatus ?? payload.status
  const accountStatus: BillingAccountStatus = rawStatus === 'disabled' || rawStatus === 'expired' || rawStatus === 'frozen'
    ? rawStatus
    : 'active'
  const syncedAt = isNonEmptyString(payload.syncedAt)
    ? payload.syncedAt.trim()
    : isNonEmptyString(payload.lastSyncedAt)
      ? payload.lastSyncedAt.trim()
      : isNonEmptyString(raw.syncedAt)
        ? raw.syncedAt.trim()
        : null
  return {
    accountId,
    displayName,
    accountContext,
    credits: {
      available,
      reserved,
      consumed,
      expired,
      frozen,
      refunded,
      batchCount,
      sharedPoolQuota,
      sharedPoolUsed,
    },
    subscriptions,
    planLabel,
    accountStatus,
    syncedAt,
  }
}

export function parseDesktopBillingAccountsSlot(input: unknown): BillingAccountProjection | null {
  if (!isRecord(input)) return null
  const readout = isRecord(input.readout) ? input.readout : null
  const candidate = input.billingAccounts ?? (readout === null ? undefined : readout.billingAccounts)
  return parseBillingAccountProjection(candidate)
}

export function parseDesktopCloudBillingSlot(input: unknown): DesktopCloudBillingSnapshot | null {
  if (!isRecord(input)) return null
  const readout = isRecord(input.readout) ? input.readout : null
  const candidate = input.cloudBilling ?? (readout === null ? undefined : readout.cloudBilling)
  return parseDesktopCloudBillingSnapshot(candidate)
}

function extractRefusalCode(body: unknown): string | null {
  if (!isRecord(body)) return null
  if (typeof body.code === 'string' && body.code.trim() !== '') return body.code.trim()
  if (isRecord(body.error) && typeof body.error.code === 'string' && body.error.code.trim() !== '') {
    return body.error.code.trim()
  }
  return null
}

function isCloudRateLimited(code: string | null, status?: number, body?: unknown): boolean {
  if (status === 429) return true
  if (code === 'PROVISIONING_RATE_LIMITED' || code === 'cloud-rate-limited') return true
  if (isRecord(body) && body.rateLimited === true) return true
  return false
}

function extractRetryAfterSeconds(body: unknown, response?: Response): number | null {
  if (isRecord(body)) {
    const direct = body.retryAfterSeconds ?? body.retry_after_seconds
    if (typeof direct === 'number' && Number.isFinite(direct) && direct > 0) return Math.ceil(direct)
    if (isRecord(body.data)) {
      const nested = body.data.retryAfterSeconds ?? body.data.retry_after_seconds
      if (typeof nested === 'number' && Number.isFinite(nested) && nested > 0) return Math.ceil(nested)
    }
    if (isRecord(body.error)) {
      const errRetry = body.error.retryAfterSeconds ?? body.error.retry_after_seconds
      if (typeof errRetry === 'number' && Number.isFinite(errRetry) && errRetry > 0) return Math.ceil(errRetry)
    }
  }
  const headerVal = response?.headers?.get?.('retry-after')?.trim()
  if (headerVal !== undefined && /^\d+$/u.test(headerVal)) {
    const parsed = Number(headerVal)
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return null
}

function isUnstubbedRelativeFetchError(err: unknown): boolean {
  return err instanceof TypeError && /Failed to parse URL|Invalid URL/iu.test(err.message)
}

export type DesktopCloudBillingFetchResult =
  | { readonly kind: 'read'; readonly snapshot: DesktopCloudBillingSnapshot }
  | {
    readonly kind: 'rate-limited'
    readonly code: string
    readonly retryAfterSeconds: number | null
    readonly cachedSnapshot: DesktopCloudBillingSnapshot | null
  }
  | { readonly kind: 'empty' }
  | { readonly kind: 'refused'; readonly code: string }

export async function fetchDesktopCloudBilling(signal?: AbortSignal): Promise<DesktopCloudBillingFetchResult> {
  if (typeof fetch !== 'function') return { kind: 'empty' }
  try {
    const response = await fetch(`${CLOUD_COMMERCE_ROUTE}?resource=billing`, {
      method: 'GET',
      cache: 'no-store',
      signal: signal ?? AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => null)
    const code = extractRefusalCode(body)
    if (isCloudRateLimited(code, response.status, body)) {
      const cachedCandidate = isRecord(body)
        ? (body.cachedSnapshot ?? (body.state === 'read' ? body.data : undefined))
        : undefined
      return {
        kind: 'rate-limited',
        code: code ?? 'PROVISIONING_RATE_LIMITED',
        retryAfterSeconds: extractRetryAfterSeconds(body, response),
        cachedSnapshot: parseDesktopCloudBillingSnapshot(cachedCandidate),
      }
    }
    if (code !== null && (!response.ok || (isRecord(body) && body.state === 'refused'))) {
      return { kind: 'refused', code }
    }
    if (response.ok && isRecord(body) && body.state === 'read') {
      if (body.data === null) return { kind: 'empty' }
      const snapshot = parseDesktopCloudBillingSnapshot(body.data ?? body)
      if (snapshot !== null) return { kind: 'read', snapshot }
    }
    return { kind: 'refused', code: code ?? 'cloud-response-invalid' }
  } catch (err) {
    if (isUnstubbedRelativeFetchError(err)) return { kind: 'empty' }
    return { kind: 'refused', code: 'cloud-unreachable' }
  }
}

export type DesktopBillingAccountsFetchResult =
  | {
    readonly kind: 'read'
    readonly projection: BillingAccountProjection
    readonly rateLimited: boolean
    readonly retryAfterSeconds: number | null
  }
  | {
    readonly kind: 'rate-limited'
    readonly code: string
    readonly retryAfterSeconds: number | null
    readonly cachedProjection: BillingAccountProjection | null
  }
  | { readonly kind: 'empty' }
  | { readonly kind: 'refused'; readonly code: string }

export async function fetchDesktopBillingAccounts(signal?: AbortSignal): Promise<DesktopBillingAccountsFetchResult> {
  if (typeof fetch !== 'function') return { kind: 'empty' }
  try {
    const response = await fetch(`${CLOUD_COMMERCE_ROUTE}?resource=billing-accounts`, {
      method: 'GET',
      cache: 'no-store',
      signal: signal ?? AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => null)
    const code = extractRefusalCode(body)
    const retryAfterSeconds = extractRetryAfterSeconds(body, response)
    if (response.ok && isRecord(body) && body.state === 'read') {
      if (body.data === null) return { kind: 'empty' }
      const projection = parseBillingAccountProjection(body.data ?? body)
      if (projection !== null) {
        const rateLimited = isCloudRateLimited(code, response.status, body)
          || (isRecord(body.data) && body.data.rateLimited === true)
        return { kind: 'read', projection, rateLimited, retryAfterSeconds }
      }
    }
    if (isCloudRateLimited(code, response.status, body)) {
      const cachedCandidate = isRecord(body) ? (body.cachedSnapshot ?? body.data) : undefined
      return {
        kind: 'rate-limited',
        code: code ?? 'PROVISIONING_RATE_LIMITED',
        retryAfterSeconds,
        cachedProjection: parseBillingAccountProjection(cachedCandidate),
      }
    }
    return { kind: 'refused', code: code ?? 'cloud-response-invalid' }
  } catch (err) {
    if (isUnstubbedRelativeFetchError(err)) return { kind: 'empty' }
    return { kind: 'refused', code: 'cloud-unreachable' }
  }
}

export type DesktopBillingAccountActionOutcome =
  | { readonly ok: true; readonly projection: BillingAccountProjection | null }
  | { readonly ok: false; readonly code: string }

export async function selectDesktopBillingAccount(
  input: { readonly accountId: string; readonly confirmInitial?: boolean },
  signal?: AbortSignal,
): Promise<DesktopBillingAccountActionOutcome> {
  const accountId = input.accountId.trim()
  if (accountId === '') return { ok: false, code: 'cloud-request-invalid' }
  try {
    const response = await fetch(CLOUD_COMMERCE_ROUTE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'billing-account-select',
        accountId,
        ...(input.confirmInitial === undefined ? {} : { confirmInitial: input.confirmInitial }),
      }),
      cache: 'no-store',
      signal: signal ?? AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => null)
    const code = extractRefusalCode(body)
    if (response.ok && isRecord(body) && body.state === 'read') {
      return { ok: true, projection: parseBillingAccountProjection(body.data ?? body) }
    }
    return { ok: false, code: code ?? 'cloud-response-invalid' }
  } catch {
    return { ok: false, code: 'cloud-unreachable' }
  }
}

export async function dismissDesktopBillingFallback(signal?: AbortSignal): Promise<DesktopBillingAccountActionOutcome> {
  try {
    const response = await fetch(CLOUD_COMMERCE_ROUTE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'billing-account-dismiss-fallback' }),
      cache: 'no-store',
      signal: signal ?? AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => null)
    const code = extractRefusalCode(body)
    if (response.ok && isRecord(body) && body.state === 'read') {
      return { ok: true, projection: parseBillingAccountProjection(body.data ?? body) }
    }
    return { ok: false, code: code ?? 'cloud-response-invalid' }
  } catch {
    return { ok: false, code: 'cloud-unreachable' }
  }
}

export type DesktopCloudWebsiteOpenOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: string }

export async function openDesktopCloudWebsite(
  section?: DesktopCloudWebsiteSection,
  signal?: AbortSignal,
): Promise<DesktopCloudWebsiteOpenOutcome> {
  if (section !== undefined && !isDesktopCloudWebsiteSection(section)) {
    return { ok: false, code: 'cloud-request-invalid' }
  }
  try {
    const response = await fetch(CLOUD_COMMERCE_ROUTE, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(section === undefined ? { action: 'open-website' } : { action: 'open-website', section }),
      cache: 'no-store',
      signal: signal ?? AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => null)
    if (response.ok && isRecord(body) && body.state === 'opened') {
      return { ok: true }
    }
    return { ok: false, code: extractRefusalCode(body) ?? 'cloud-response-invalid' }
  } catch {
    return { ok: false, code: 'cloud-unreachable' }
  }
}
