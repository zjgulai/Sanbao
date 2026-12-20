/**
 * T-W4-02-WIRE + AP-T01 (ADR-0687): main-owned HTTPS client for `Sage-2.0 /api/desktop/store/*`.
 *
 * Contract source (read-only cross-check, 2026-12-12 & 2026-12-18):
 *   `Sage-2.0/backend/desktop_store.py` (bearer + `X-Billing-Account`),
 *   `Sage-2.0/backend/store_web.py` (routes and JSON shapes),
 *   `Sage-2.0/backend/store_runs.py` (`run_dict` / `quote_dict`),
 *   `Sage-2.0/backend/store_drafts.py` (`draft_dict` + the 403 REVIEW_REQUIRED gate),
 *   `Sage-2.0/backend/store_v2_access.py` (`access-plans/<plan_code>` & `.../receipt`).
 *
 * Invariants:
 *  - The base URL and the bearer token are injected; this module never hardcodes a host or secret.
 *  - `X-Billing-Account` is resolved from `/api/desktop/store/accounts` (or explicit override) and
 *    cached per client. A store with no active account refuses locally with `store-account-unavailable`.
 *  - Responses are bounded (256 KiB) and parsed field by field. An unreadable field refuses the
 *    whole call; it never defaults to zero/empty.
 *  - Server refusal codes pass through unchanged. The 403 `REVIEW_REQUIRED` gate is therefore
 *    visible to the renderer as a refusal, never as a successful copy.
 *  - No retry and no cache inside the transport client: retry queuing lives in `access-plan-receipt-queue.ts`.
 */
import { isRecord } from '../../base/record.js'
import {
  normalizeQuoteBlockReason,
  resolveBillingAccountState,
  type BillingAccountEntry,
  type BillingAccountStatus,
  type QuoteBlockReason,
} from '../../domain/billing-account-state.js'
export { resolveBillingAccountState, normalizeQuoteBlockReason, type BillingAccountEntry, type QuoteBlockReason }
import {
  ACCESS_PLAN_CODE_RE,
  type AccessReceiptReportRequestWire,
  type DesktopStoreAccessPlanPullResponse,
  type DesktopStoreAccessReceiptReportResponse,
} from '../../domain/access-plan-contracts.js'
import { readBoundedCloudBody } from './cloud-commerce-client.js'
import {
  assertControlledStoreOrigin,
  bearerTokenAllowsDesktopStoreScope,
  parseDesktopAccessReceiptReportResponse,
  validateAccessReceiptReportRequest,
  verifyAndParsePulledAccessPlan,
} from './desktop-store-access-plan.js'

export const DESKTOP_STORE_TIMEOUT_MS = 10_000
export const DESKTOP_STORE_MAX_BODY_BYTES = 256 * 1024
/** 55 成果 needs deliverable links; the list route has none, so at most this many recent
 *  delivered runs are re-read one by one. A bound keeps one page from becoming a fan-out. */
const MAX_DELIVERABLE_RUNS = 5

export type DesktopStoreResult<T> =
  | { readonly state: 'read'; readonly data: T }
  | { readonly state: 'refused'; readonly code: string }

export interface DesktopStoreRunSummary {
  readonly run_id: string
  readonly workflow: string
  readonly workflow_name_zh: string
  readonly state: 'queued' | 'running' | 'delivered' | 'failed' | 'cancelled'
  readonly sample_size: number | null
  readonly sample_tier: 'ok' | 'low' | 'insufficient' | null
  readonly failure_code: string
  readonly charged: number
  readonly beta: boolean
  readonly appeal_deadline: string | null
  readonly finished_at: string | null
  readonly deliverables: readonly DesktopStoreDeliverable[]
}

export interface DesktopStoreDeliverable {
  readonly kind: 'report' | 'reviews' | 'topics'
  readonly filename: string
  readonly size: number
  readonly url: string | null
}

export interface DesktopStoreEstimate {
  readonly state: 'ok' | 'unknown' | 'unavailable'
  readonly estimated_reviews: number | null
  readonly tier: 'ok' | 'low' | 'insufficient' | null
  readonly suggest_90_days: boolean
}

export interface DesktopStoreQuote {
  readonly quote_id: string
  readonly workflow: string
  readonly summary: string
  readonly unit_price: number
  readonly max_credits: number
  readonly beta: boolean
  readonly blocked: boolean
  readonly block_reason?: QuoteBlockReason | string
}

export interface DesktopStoreDraft {
  readonly draft_id: string
  readonly insight_key: string
  readonly expert_id: string
  readonly state: 'drafting' | 'lvh_reviewing' | 'reviewed_ready'
  readonly title: string
  readonly can_copy: boolean
}

export interface DesktopStoreHandoff {
  readonly key: string
  readonly expert_id: string
  readonly expert_name: string
  readonly label: string
  readonly gated: boolean
}

export interface DesktopStoreDrafts {
  readonly drafts: readonly DesktopStoreDraft[]
  readonly handoffs: readonly DesktopStoreHandoff[]
}

export interface DesktopStoreAccounts {
  readonly accounts: readonly {
    readonly id: string
    readonly name: string
    readonly kind: string
    readonly role: string
    readonly displayName?: string
    readonly planLabel?: string
    readonly availableCredits?: number | null
    readonly cycleQuotaCredits?: number | null
    readonly status?: BillingAccountStatus
    readonly disabledReason?: string | null
  }[]
}

export interface DesktopStoreDraftExport {
  readonly draft_id: string
  readonly title: string
  readonly body: string
  readonly expert_id: string
  readonly state: 'reviewed_ready'
}

export type DesktopStoreAction =
  | { readonly action: 'store-estimate'; readonly productRef: string; readonly days: 30 | 90 }
  | { readonly action: 'store-quote'; readonly productRef: string; readonly days: 30 | 90 }
  | { readonly action: 'store-start'; readonly quoteId: string }
  | { readonly action: 'store-appeal'; readonly runId: string; readonly reason: string }
  | { readonly action: 'store-draft-export'; readonly draftId: string; readonly format: 'copy' | 'export' }

export interface DesktopStoreClientDeps {
  readonly baseUrl: string
  readonly accessToken: () => string | null
  readonly rootGeneration: () => number | null
  /** Optional explicit `X-Billing-Account` UUID provider; falls back to `/api/desktop/store/accounts`. */
  readonly billingAccountId?: () => string | null
  readonly fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
  readonly nowMs?: () => number
}

export interface DesktopStoreAccessPlanCallOptions {
  readonly billingAccountId?: string
  readonly nowMs?: number
}

export interface DesktopStoreClient {
  readonly runs: () => Promise<DesktopStoreResult<readonly DesktopStoreRunSummary[]>>
  readonly run: (runId: string) => Promise<DesktopStoreResult<DesktopStoreRunSummary>>
  readonly drafts: (runId: string) => Promise<DesktopStoreResult<DesktopStoreDrafts>>
  readonly act: (action: DesktopStoreAction) => Promise<DesktopStoreResult<unknown>>
  readonly getAccessPlan: (
    planCode: string,
    options?: DesktopStoreAccessPlanCallOptions,
  ) => Promise<DesktopStoreResult<DesktopStoreAccessPlanPullResponse>>
  readonly reportAccessPlanReceipt: (
    planCode: string,
    receipt: AccessReceiptReportRequestWire,
    options?: { readonly billingAccountId?: string },
  ) => Promise<DesktopStoreResult<DesktopStoreAccessReceiptReportResponse>>
}

const RUN_ID = /^R[0-9A-Z]{9}$/u
const QUOTE_ID = /^[0-9A-Z]{2,8}$/u
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const MAX_TEXT = 4096

const refused = (code: string): { readonly state: 'refused'; readonly code: string } => ({ state: 'refused', code })
const nonNegInt = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const text = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= MAX_TEXT
const textOrNull = (value: unknown): value is string | null => value === null || (typeof value === 'string' && value.length <= MAX_TEXT)
const oneOf = <T extends string>(value: unknown, set: readonly T[]): value is T =>
  typeof value === 'string' && (set as readonly string[]).includes(value)

const RUN_STATES = ['queued', 'running', 'delivered', 'failed', 'cancelled'] as const
const TIERS = ['ok', 'low', 'insufficient'] as const
const DELIVERABLE_KINDS = ['report', 'reviews', 'topics'] as const

function parseDeliverable(value: unknown): DesktopStoreDeliverable | null {
  if (!isRecord(value) || !oneOf(value.kind, DELIVERABLE_KINDS)) return null
  if (!text(value.filename) || !nonNegInt(value.size)) return null
  const url = value.url === undefined ? null : value.url
  if (url !== null && (!text(url) || !/^https?:\/\//u.test(url))) return null
  return { kind: value.kind, filename: value.filename, size: value.size, url }
}

/** `run_dict` in detail mode. Every field the panel renders is required and validated. */
function parseRun(value: unknown): DesktopStoreRunSummary | null {
  if (!isRecord(value) || !text(value.run_id) || !RUN_ID.test(value.run_id)) return null
  if (!text(value.workflow) || typeof value.workflow_name_zh !== 'string' || !oneOf(value.state, RUN_STATES)) return null
  if (value.sample_size !== null && !nonNegInt(value.sample_size)) return null
  // Sage-2.0 stores "not computed yet" as the CharField default ''. Count-based workflows
  // (ad diagnosis, data collection) record a delivery as '<n>_items'; the count is already in
  // sample_size, so it has no review tier. Both map to null; any other value is a contract failure.
  const sampleTier = value.sample_tier === '' || (typeof value.sample_tier === 'string' && /^[0-9]+_items$/u.test(value.sample_tier))
    ? null
    : value.sample_tier
  if (sampleTier !== null && !oneOf(sampleTier, TIERS)) return null
  if (typeof value.failure_code !== 'string' || typeof value.beta !== 'boolean') return null
  if (!nonNegInt(value.charged) || !textOrNull(value.appeal_deadline) || !textOrNull(value.finished_at)) return null
  if (!Array.isArray(value.deliverables)) return null
  const deliverables: DesktopStoreDeliverable[] = []
  for (const raw of value.deliverables) {
    const item = parseDeliverable(raw)
    if (item === null) return null
    deliverables.push(item)
  }
  return {
    run_id: value.run_id,
    workflow: value.workflow,
    workflow_name_zh: value.workflow_name_zh,
    state: value.state,
    sample_size: value.sample_size as number | null,
    sample_tier: sampleTier as (typeof TIERS)[number] | null,
    failure_code: value.failure_code,
    charged: value.charged,
    beta: value.beta,
    appeal_deadline: value.appeal_deadline as string | null,
    finished_at: value.finished_at as string | null,
    deliverables,
  }
}

function parseEstimate(value: unknown): DesktopStoreEstimate | null {
  if (!isRecord(value) || !oneOf(value.state, ['ok', 'unknown', 'unavailable'] as const)) return null
  if (value.estimated_reviews !== null && !nonNegInt(value.estimated_reviews)) return null
  if (value.tier !== null && !oneOf(value.tier, TIERS)) return null
  if (typeof value.suggest_90_days !== 'boolean') return null
  return {
    state: value.state,
    estimated_reviews: value.estimated_reviews as number | null,
    tier: value.tier as (typeof TIERS)[number] | null,
    suggest_90_days: value.suggest_90_days,
  }
}

function parseQuote(value: unknown): DesktopStoreQuote | null {
  if (!isRecord(value) || !text(value.quote_id) || !QUOTE_ID.test(value.quote_id)) return null
  if (!text(value.workflow) || !text(value.summary)) return null
  if (!nonNegInt(value.unit_price) || !nonNegInt(value.max_credits)) return null
  if (typeof value.beta !== 'boolean') return null
  // Sage-2.0's web Store returns `null` when affordable and a named reason string when
  // blocked (`MEMBER_SHARED_CAP_REACHED` / `INSUFFICIENT_CREDITS` / enterprise role variants).
  // Wave M3 (ADR-0694): preserve structured `block_reason` alongside `blocked: boolean`.
  const blocked = value.blocked === null ? false : typeof value.blocked === 'string' ? true : value.blocked
  if (typeof blocked !== 'boolean') return null
  const rawReason = typeof value.blocked === 'string'
    ? value.blocked
    : typeof value.block_reason === 'string'
      ? value.block_reason
      : null
  const blockReason = rawReason === null ? null : (normalizeQuoteBlockReason(rawReason) ?? rawReason)
  return {
    quote_id: value.quote_id,
    workflow: value.workflow,
    summary: value.summary,
    unit_price: value.unit_price,
    max_credits: value.max_credits,
    beta: value.beta,
    blocked,
    ...(blockReason === null ? {} : { block_reason: blockReason }),
  }
}

function parseDrafts(value: unknown): DesktopStoreDrafts | null {
  if (!isRecord(value) || !Array.isArray(value.drafts) || !Array.isArray(value.handoffs)) return null
  const drafts: DesktopStoreDraft[] = []
  for (const raw of value.drafts) {
    if (!isRecord(raw) || !text(raw.draft_id) || !text(raw.insight_key) || !text(raw.expert_id)) return null
    if (!oneOf(raw.state, ['drafting', 'lvh_reviewing', 'reviewed_ready'] as const)) return null
    if (typeof raw.title !== 'string' || typeof raw.can_copy !== 'boolean') return null
    drafts.push({
      draft_id: raw.draft_id, insight_key: raw.insight_key, expert_id: raw.expert_id,
      state: raw.state, title: raw.title, can_copy: raw.can_copy,
    })
  }
  const handoffs: DesktopStoreHandoff[] = []
  for (const raw of value.handoffs) {
    if (!isRecord(raw) || !text(raw.key) || !text(raw.expert_id) || !text(raw.expert_name) || !text(raw.label)) return null
    if (typeof raw.gated !== 'boolean') return null
    handoffs.push({ key: raw.key, expert_id: raw.expert_id, expert_name: raw.expert_name, label: raw.label, gated: raw.gated })
  }
  return { drafts, handoffs }
}

function parseAccounts(value: unknown): DesktopStoreAccounts | null {
  if (!isRecord(value) || !Array.isArray(value.accounts)) return null
  const accounts: DesktopStoreAccounts['accounts'][number][] = []
  for (const raw of value.accounts) {
    if (!isRecord(raw) || !text(raw.id) || !UUID.test(raw.id)) return null
    if (typeof raw.name !== 'string' || typeof raw.role !== 'string') return null
    if (raw.kind !== undefined && typeof raw.kind !== 'string') return null
    const status = raw.status === 'active' || raw.status === 'disabled' || raw.status === 'expired' || raw.status === 'frozen'
      ? raw.status
      : undefined
    accounts.push({
      id: raw.id,
      name: raw.name,
      kind: raw.kind ?? '',
      role: raw.role,
      ...(typeof raw.display_name === 'string' ? { displayName: raw.display_name } : typeof raw.displayName === 'string' ? { displayName: raw.displayName } : {}),
      ...(typeof raw.plan_label === 'string' ? { planLabel: raw.plan_label } : typeof raw.planLabel === 'string' ? { planLabel: raw.planLabel } : {}),
      ...(typeof raw.available_credits === 'number' || raw.available_credits === null ? { availableCredits: raw.available_credits } : {}),
      ...(typeof raw.cycle_quota_credits === 'number' || raw.cycle_quota_credits === null ? { cycleQuotaCredits: raw.cycle_quota_credits } : {}),
      ...(status === undefined ? {} : { status }),
      ...(typeof raw.disabled_reason === 'string' || raw.disabled_reason === null ? { disabledReason: raw.disabled_reason } : {}),
    })
  }
  return { accounts }
}

function parseDraftExport(value: unknown): DesktopStoreDraftExport | null {
  if (!isRecord(value) || !isRecord(value.draft)) return null
  const draft = value.draft
  if (!text(draft.draft_id) || !text(draft.title) || typeof draft.body !== 'string' || !text(draft.expert_id)) return null
  if (draft.state !== 'reviewed_ready') return null
  return { draft_id: draft.draft_id, title: draft.title, body: draft.body, expert_id: draft.expert_id, state: draft.state }
}

/** The two envelopes Sage-2.0 uses: desktop-auth refusals and web-Store errors. */
function refusalCode(status: number, body: unknown): string {
  if (isRecord(body)) {
    if (isRecord(body.error) && typeof body.error.code === 'string' && body.error.code !== '') return body.error.code
    if (body.state === 'refused' && typeof body.code === 'string' && body.code !== '') return body.code
  }
  if (status >= 500 || status === 429) return `store-http-${String(status)}`
  return status === 401 ? 'desktop-bearer-required' : 'cloud-response-invalid'
}

export function createDesktopStoreClient(deps: DesktopStoreClientDeps): DesktopStoreClient {
  const base = deps.baseUrl.replace(/\/$/u, '')
  const fetchImpl = deps.fetchImpl ?? ((url, init) => fetch(url, init))
  const timeoutMs = deps.timeoutMs ?? DESKTOP_STORE_TIMEOUT_MS
  let accountId: string | undefined

  async function call<T>(
    path: string,
    init: { readonly method: 'GET' | 'POST'; readonly body?: unknown },
    parse: (body: unknown) => T | null,
    withAccount: boolean,
  ): Promise<DesktopStoreResult<T>> {
    const token = deps.accessToken()
    if (token === null || token === '') return refused('cloud-signed-out')
    const generation = deps.rootGeneration()
    if (generation === null) return refused('cloud-root-closed')
    if (withAccount) {
      const account = await resolveAccount()
      if ('code' in account) return refused(account.code)
      return send(path, init, parse, token, generation, account.id)
    }
    return send(path, init, parse, token, generation, null)
  }

  async function send<T>(
    path: string,
    init: { readonly method: 'GET' | 'POST'; readonly body?: unknown; readonly extraHeaders?: Readonly<Record<string, string>> },
    parse: (body: unknown) => T | null,
    token: string,
    generation: number,
    account: string | null,
  ): Promise<DesktopStoreResult<T>> {
    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: `Bearer ${token}`,
      ...(init.extraHeaders ?? {}),
    }
    if (account !== null) headers['x-billing-account'] = account
    if (init.body !== undefined) headers['content-type'] = 'application/json'
    let response: Response
    let raw: string | 'too-large'
    try {
      response = await fetchImpl(`${base}${path}`, {
        method: init.method,
        redirect: 'manual',
        credentials: 'omit',
        headers,
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: deps.signal === undefined
          ? AbortSignal.timeout(timeoutMs)
          : AbortSignal.any([deps.signal, AbortSignal.timeout(timeoutMs)]),
      })
      raw = await readBoundedCloudBody(response, DESKTOP_STORE_MAX_BODY_BYTES)
    } catch {
      return refused('cloud-unreachable')
    }
    if (deps.rootGeneration() !== generation) return refused('cloud-generation-stale')
    if (raw === 'too-large') return refused('cloud-response-too-large')
    let body: unknown
    try {
      body = JSON.parse(raw)
    } catch {
      if (response.status >= 500 || response.status === 429) {
        return refused(`store-http-${String(response.status)}`)
      }
      return refused('cloud-response-invalid')
    }
    if (!response.ok) return refused(refusalCode(response.status, body))
    const data = parse(body)
    return data === null ? refused('cloud-response-invalid') : { state: 'read', data }
  }

  async function resolveAccount(): Promise<{ readonly id: string } | { readonly code: string }> {
    if (accountId !== undefined) return { id: accountId }
    const result = await call('/api/desktop/store/accounts', { method: 'GET' }, parseAccounts, false)
    if (result.state !== 'read') return { code: result.code }
    // Store runs are billed to the personal wallet only; a business account is never a fallback.
    // ADR-0679 D2: with more than one personal account and no explicit selection, refuse instead of picking one.
    const personal = result.data.accounts.filter((account) => account.kind === 'personal')
    if (personal.length > 1) return { code: 'store-account-selection-required' }
    const preferred = personal[0]
    if (preferred === undefined) return { code: 'store-account-unavailable' }
    accountId = preferred.id
    return { id: accountId }
  }

  async function resolveTargetAccount(overrideAccountId?: string): Promise<{ readonly id: string } | { readonly code: string }> {
    const candidate = overrideAccountId ?? deps.billingAccountId?.() ?? null
    if (candidate !== null) {
      const normalized = candidate.trim().toLowerCase()
      return UUID.test(normalized) ? { id: normalized } : { code: 'cloud-request-invalid' }
    }
    return resolveAccount()
  }

  return {
    runs: async () => {
      const listed = await call(
        '/api/desktop/store/runs?offset=0',
        { method: 'GET' },
        (body) => {
          if (!isRecord(body) || !Array.isArray(body.items)) return null
          const runs: DesktopStoreRunSummary[] = []
          for (const raw of body.items) {
            const run = parseRun(raw)
            if (run === null) return null
            runs.push(run)
          }
          return runs
        },
        true,
      )
      if (listed.state !== 'read') return listed
      // The list route carries no signed URLs. Re-read only the few recent delivered runs whose
      // three files the 55 library can actually open.
      const targets = listed.data
        .filter((run) => run.state === 'delivered' && run.workflow === 'user-sentiment-analysis')
        .slice(0, MAX_DELIVERABLE_RUNS)
      const detailed: DesktopStoreRunSummary[] = []
      for (const run of listed.data) {
        const target = targets.find((item) => item.run_id === run.run_id)
        if (target === undefined) { detailed.push(run); continue }
        const detail = await call(`/api/desktop/store/runs/${run.run_id}`, { method: 'GET' }, (body) => {
          if (!isRecord(body)) return null
          return parseRun(body.run)
        }, true)
        detailed.push(detail.state === 'read' ? detail.data : run)
      }
      return { state: 'read', data: detailed }
    },
    run: (runId) => RUN_ID.test(runId)
      ? call(`/api/desktop/store/runs/${runId}`, { method: 'GET' }, (body) => {
          if (!isRecord(body)) return null
          return parseRun(body.run)
        }, true)
      : Promise.resolve(refused('cloud-request-invalid')),
    drafts: (runId) => RUN_ID.test(runId)
      ? call(`/api/desktop/store/runs/${runId}/drafts`, { method: 'GET' }, parseDrafts, true)
      : Promise.resolve(refused('cloud-request-invalid')),
    act: (action) => {
      const target = actionBinding(action)
      if (target === null) return Promise.resolve(refused('cloud-request-invalid'))
      return call(target.path, { method: 'POST', body: target.body }, target.parse, true)
    },
    getAccessPlan: async (planCode, options) => {
      if (!ACCESS_PLAN_CODE_RE.test(planCode)) return refused('cloud-request-invalid')
      const originCheck = assertControlledStoreOrigin(base)
      if (!originCheck.ok) return refused(originCheck.code)
      const token = deps.accessToken()
      if (token === null || token === '') return refused('cloud-signed-out')
      if (!bearerTokenAllowsDesktopStoreScope(token)) return refused('desktop-token-scope-denied')
      const generation = deps.rootGeneration()
      if (generation === null) return refused('cloud-root-closed')
      const account = await resolveTargetAccount(options?.billingAccountId)
      if ('code' in account) return refused(account.code)
      const rawOutcome = await send(
        `/api/desktop/store/access-plans/${planCode}`,
        { method: 'GET' },
        (body) => (isRecord(body) ? body : null),
        token,
        generation,
        account.id,
      )
      if (rawOutcome.state !== 'read') return rawOutcome
      const now = options?.nowMs ?? deps.nowMs?.()
      return verifyAndParsePulledAccessPlan(rawOutcome.data, {
        requestedPlanCode: planCode,
        expectedAccountId: account.id,
        ...(now === undefined ? {} : { nowMs: now }),
      })
    },
    reportAccessPlanReceipt: async (planCode, receipt, options) => {
      if (!ACCESS_PLAN_CODE_RE.test(planCode)) return refused('cloud-request-invalid')
      const originCheck = assertControlledStoreOrigin(base)
      if (!originCheck.ok) return refused(originCheck.code)
      const validated = validateAccessReceiptReportRequest(receipt)
      if (validated === null) return refused('cloud-request-invalid')
      const token = deps.accessToken()
      if (token === null || token === '') return refused('cloud-signed-out')
      if (!bearerTokenAllowsDesktopStoreScope(token)) return refused('desktop-token-scope-denied')
      const generation = deps.rootGeneration()
      if (generation === null) return refused('cloud-root-closed')
      const account = await resolveTargetAccount(options?.billingAccountId)
      if ('code' in account) return refused(account.code)
      const outcome = await send(
        `/api/desktop/store/access-plans/${planCode}/receipt`,
        {
          method: 'POST',
          body: validated,
          extraHeaders: { 'idempotency-key': validated.idempotency_key },
        },
        parseDesktopAccessReceiptReportResponse,
        token,
        generation,
        account.id,
      )
      if (outcome.state === 'read' && outcome.data.plan_code !== planCode) {
        return refused('cloud-response-invalid')
      }
      return outcome
    },
  }
}

/** A typed action never carries a URL, token or account selector; account stays in main memory. */
function actionBinding(action: DesktopStoreAction): {
  readonly path: string
  readonly body: unknown
  readonly parse: (body: unknown) => unknown
} | null {
  if (action.action === 'store-estimate') {
    if (action.productRef.trim() === '' || action.productRef.length > 512) return null
    return {
      path: '/api/desktop/store/sentiment/estimate',
      body: { product_ref: action.productRef.trim(), review_window_days: action.days },
      parse: (body) => (isRecord(body) ? parseEstimate(body.estimate) : null),
    }
  }
  if (action.action === 'store-quote') {
    if (action.productRef.trim() === '' || action.productRef.length > 512) return null
    return {
      path: '/api/desktop/store/quotes',
      body: {
        workflow: 'user-sentiment-analysis', product_ref: action.productRef.trim(),
        review_window_days: action.days, lang: 'zh',
      },
      parse: (body) => (isRecord(body) ? parseQuote(body.quote) : null),
    }
  }
  if (action.action === 'store-start') {
    if (!QUOTE_ID.test(action.quoteId)) return null
    return {
      path: '/api/desktop/store/runs',
      body: { quote_id: action.quoteId },
      parse: (body) => (isRecord(body) ? parseRun(body.run) : null),
    }
  }
  if (action.action === 'store-appeal') {
    if (!RUN_ID.test(action.runId) || action.reason.trim() === '' || action.reason.length > 2000) return null
    return {
      path: `/api/desktop/store/runs/${action.runId}/appeal`,
      body: { reason: action.reason.trim() },
      parse: (body) => (isRecord(body) ? parseRun(body.run) : null),
    }
  }
  if (!UUID.test(action.draftId)) return null
  return {
    path: `/api/desktop/store/drafts/${action.draftId}/${action.format}`,
    body: {},
    parse: parseDraftExport,
  }
}
