import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createRootEligibility } from '../src/base/root-eligibility.js'
import type { SageAppServiceOptions } from '../src/main/app-service-options.js'
import { createTokenVault, type TokenVault } from '../src/main/authority/token-vault.js'
import { createBillingAccountStore } from '../src/main/commerce/billing-account-store.js'
import {
  COMMERCE_OWNER_ENVELOPE_SCHEMA,
  computeCommerceOwnerKey,
  ownerIdentityFromVault,
} from '../src/main/commerce/owner-envelope.js'
import { createCloudCommerceRunners } from '../src/main/commerce/cloud-commerce-runner.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import {
  SIGNUP_QUEUED_LOCAL_RECEIPT_TEXT,
  SIGNUP_SYNCED_RECEIPT_TEXT,
  STORE_SIGNUPS_LEDGER_SCHEMA,
  createStoreWorkflowCatalogStore,
} from '../src/main/commerce/store-catalog-and-signups.js'
import {
  dismissDesktopBillingFallback,
  fetchDesktopBillingAccounts,
  fetchDesktopCloudBilling,
  formatDesktopCreditDisplay,
  openDesktopCloudWebsite,
  selectDesktopBillingAccount,
  type DesktopCloudWebsiteSection,
} from '../src/product/app/desktop/client/client.js'
import {
  acceptStoreRun,
  appealStoreRun,
  cancelStoreRun,
  openStoreWebsite,
  quoteStoreWorkflow,
  readStoreRun,
  readStoreWorkflows,
  signupStoreWorkflow,
  startStoreRun,
} from '../src/product/app/desktop/extensions/store-run-client.js'
import {
  STORE_APPEAL_REASON_MAX_LENGTH,
  appealOpen,
  cancelSettlementSummary,
  resolveEffectiveQuoteBlockReason,
  validateAppealInput,
} from '../src/product/app/desktop/extensions/store-run-contract.js'

const PERSONAL_ACCOUNT_ID = '11111111-1111-4111-8111-000000000101'
const ENTERPRISE_ACCOUNT_ID = '22222222-2222-4222-8222-000000000202'
const ORDER_UUID = '3f2b8c1e-5d4a-4e9b-8a7c-1b2d3e4f5a6b'
const CANCEL_RUN_ID = 'R300000005'
const APPEAL_RUN_ID = 'R300000001'
const ACCEPT_RUN_ID = 'R300000002'

const FIVE_FILE_UUIDS = [
  'f1111111-1111-4111-8111-000000000001',
  'f1111111-1111-4111-8111-000000000002',
  'f1111111-1111-4111-8111-000000000003',
  'f1111111-1111-4111-8111-000000000004',
  'f1111111-1111-4111-8111-000000000005',
] as const

/** Exact allowed payload keys from Sage-2.0 `backend/store_web.py:128-134`. */
const SAGE20_STORE_QUOTE_ALLOWED_WIRE_KEYS = new Set([
  'workflow', 'category', 'file_ids', 'lang', 'product_ref', 'review_window_days',
  'diagnosis_input', 'account_ref', 'objective', 'platform', 'period_days',
  'target_metric', 'report_rows', 'query', 'keywords', 'max_records',
  'days', 'fields', 'category_scope', 'competitor_refs',
])

interface RecordedHttpHit {
  readonly method: string
  readonly url: string
  readonly billingAccount: string | undefined
  readonly authorization: string | undefined
  readonly body: unknown
}

interface MockSage20State {
  rateLimitBilling: boolean
  enterpriseDisabled: boolean
  contentTrialAvailable: boolean
  sentimentBlockedCode: string | false
  appealHits: number
  acceptHits: number
  cancelHits: number
  readonly seenRequests: RecordedHttpHit[]
  readonly signupsBySlug: Map<string, { readonly notify: boolean; readonly created_at: string }>
}

function readRequestBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function startSage20HttpServer(): Promise<{
  readonly server: Server
  readonly baseUrl: string
  readonly state: MockSage20State
  readonly close: () => Promise<void>
}> {
  const state: MockSage20State = {
    rateLimitBilling: false,
    enterpriseDisabled: false,
    contentTrialAvailable: true,
    sentimentBlockedCode: 'INSUFFICIENT_CREDITS',
    appealHits: 0,
    acceptHits: 0,
    cancelHits: 0,
    seenRequests: [],
    signupsBySlug: new Map(),
  }

  let runningCancelled = false
  let appealRecord: Record<string, unknown> | null = null
  let acceptedAtIso: string | null = null
  let quoteCounter = 0

  const buildAccountContext = (accountId: string) => {
    const isEnt = accountId === ENTERPRISE_ACCOUNT_ID
    return {
      account_id: accountId,
      kind: isEnt ? 'business' : 'personal',
      tenant_id: accountId,
      tenant_name: isEnt ? '远航跨境企业组' : '林晓个人工作台',
      role: isEnt ? 'billing_admin' : 'owner',
      extra_ctx_revision: 'sage20-forward-v2',
    }
  }

  const buildSubscriptionItem = (isEnt: boolean) => ({
    id: isEnt ? 'sub-ent-01' : 'sub-per-01',
    plan_code: isEnt ? 'teams' : 'pro_plus',
    billing_cycle: 'monthly',
    status: 'active',
    period_start: '2026-12-01T00:00:00Z',
    period_end: '2027-01-01T00:00:00Z',
    next_credit_grant_at: '2027-01-01T00:00:00Z',
    prepaid_through: '2027-01-01T00:00:00Z',
    auto_renew: true,
    cancellation_state: 'none',
    can_cancel: true,
    renewal_setup: null,
    renewal: { channel: 'alipay', additive_channel_meta: 'v2' },
    capabilities: { cancel: true, upgrade: true, payment_method: false, manual_payment: false, additive_cap: true },
    additive_plan_tier: isEnt ? 'business_tier' : 'pro_plus_tier',
  })

  const buildOrderItem = (accountId: string) => ({
    id: ORDER_UUID,
    account_id: accountId,
    status: 'fulfilled',
    amount_minor: 19900,
    currency: 'CNY',
    snapshot: { kind: 'subscription', code: 'pro_plus', additive_sku_tag: 'SYN0000101' },
    created_at: '2026-12-01T00:00:00Z',
    paid_at: '2026-12-01T00:01:00Z',
    plan_code: 'pro_plus',
    billing_cycle: 'monthly',
    seat_quantity: 1,
    additive_order_channel: 'desktop',
  })

  const unitRow = (pos: number, rowState: string, billable: boolean) => ({
    position: pos, unit_id: String(pos), filename: `img-${String(pos)}.png`,
    state: rowState, reason: rowState === 'cancelled' ? 'user_cancelled' : '', billable, free: false,
  })

  const buildCancelableContentRun = () => ({
    run_id: CANCEL_RUN_ID,
    workflow: 'content-review',
    workflow_name_zh: '工业级内容审核',
    workflow_name_en: 'Industrial-grade content review',
    state: runningCancelled ? 'cancelled' : 'running',
    cancel_requested: runningCancelled,
    category: '护肤',
    units: 5,
    progress: { done: runningCancelled ? 5 : 2, total: 5 },
    beta: false,
    trial_units: 0,
    unit_price: 10,
    reserved: runningCancelled ? 0 : 50,
    max_credits: 50,
    charged: runningCancelled ? 20 : 0,
    list_charge: runningCancelled ? 20 : 0,
    refunded: 0,
    billable_units: 2,
    free_units: 0,
    failure_code: '',
    sample_size: null,
    sample_tier: '',
    deliverables: [],
    finished_at: runningCancelled ? '2026-12-21T03:35:00Z' : null,
    appeal_deadline: null,
    accepted_at: null,
    can_cancel: !runningCancelled,
    can_accept: false,
    can_appeal: false,
    appeal: null,
    unit_rows: runningCancelled
      ? [unitRow(1, 'reviewed', true), unitRow(2, 'reviewed', true), unitRow(3, 'cancelled', false), unitRow(4, 'cancelled', false), unitRow(5, 'cancelled', false)]
      : [unitRow(1, 'reviewed', true), unitRow(2, 'reviewed', true), unitRow(3, 'reviewing', false), unitRow(4, 'queued', false), unitRow(5, 'queued', false)],
  })

  const buildDeliveredAppealRun = () => ({
    run_id: APPEAL_RUN_ID,
    workflow: 'content-review',
    workflow_name_zh: '工业级内容审核',
    state: 'delivered',
    cancel_requested: false,
    category: '护肤',
    units: 2,
    progress: { done: 2, total: 2 },
    beta: false,
    trial_units: 0,
    unit_price: 10,
    reserved: 0,
    max_credits: 20,
    charged: 20,
    list_charge: 20,
    refunded: 0,
    billable_units: 2,
    free_units: 0,
    failure_code: '',
    sample_size: null,
    sample_tier: '',
    deliverables: [],
    finished_at: '2026-12-21T03:20:00Z',
    appeal_deadline: '2026-12-24T03:20:00Z',
    accepted_at: null,
    can_cancel: false,
    can_accept: appealRecord === null,
    can_appeal: appealRecord === null,
    appeal: appealRecord,
    unit_rows: [unitRow(1, 'reviewed', true), unitRow(2, 'reviewed', true)],
  })

  const buildDeliveredAcceptRun = () => ({
    run_id: ACCEPT_RUN_ID,
    workflow: 'user-sentiment-analysis',
    workflow_name_zh: '用户情绪分析',
    state: 'delivered',
    cancel_requested: false,
    units: 1,
    progress: { done: 1, total: 1 },
    beta: false,
    trial_units: 0,
    unit_price: 200,
    reserved: 0,
    max_credits: 200,
    charged: 200,
    list_charge: 200,
    refunded: 0,
    billable_units: 1,
    free_units: 0,
    failure_code: '',
    sample_size: 128,
    sample_tier: 'ok',
    deliverables: [{
      kind: 'report', filename: 'SYN0000101-sentiment-report.pdf', size: 40960,
      url: 'https://sagegogo.com/store/download/R300000002/report',
    }],
    finished_at: '2026-12-21T03:30:00Z',
    appeal_deadline: '2026-12-24T03:30:00Z',
    accepted_at: acceptedAtIso,
    can_cancel: false,
    can_accept: acceptedAtIso === null,
    can_appeal: acceptedAtIso === null,
    appeal: null,
  })

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const rawBody = await readRequestBody(req)
    const parsedBody: unknown = rawBody !== '' ? JSON.parse(rawBody) : undefined
    const url = req.url ?? '/'
    const method = req.method ?? 'GET'
    const billingAccount = typeof req.headers['x-billing-account'] === 'string' ? req.headers['x-billing-account'] : undefined
    const authorization = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined
    state.seenRequests.push({ method, url, billingAccount, authorization, body: parsedBody })

    const sendJson = (status: number, payload: unknown, extraHeaders: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...extraHeaders })
      res.end(JSON.stringify(payload))
    }

    const checkLedgerAccount = (): string | null => {
      if (!billingAccount) { sendJson(400, { state: 'refused', code: 'ACCOUNT_CONTEXT_REQUIRED' }); return null }
      if ((billingAccount === ENTERPRISE_ACCOUNT_ID && state.enterpriseDisabled)
        || (billingAccount !== PERSONAL_ACCOUNT_ID && billingAccount !== ENTERPRISE_ACCOUNT_ID)) {
        sendJson(403, { state: 'refused', code: 'ACCOUNT_MISMATCH' })
        return null
      }
      return billingAccount
    }

    const checkStoreAccount = (required: boolean): string | null | 'handled' => {
      if (!billingAccount) {
        if (required) {
          sendJson(400, { error: { code: 'ACCOUNT_CONTEXT_REQUIRED', message: '请先选择账户。' }, request_id: 'req-store-400' })
          return 'handled'
        }
        return null
      }
      if ((billingAccount === ENTERPRISE_ACCOUNT_ID && state.enterpriseDisabled)
        || (billingAccount !== PERSONAL_ACCOUNT_ID && billingAccount !== ENTERPRISE_ACCOUNT_ID)) {
        sendJson(403, { error: { code: 'ACCOUNT_UNAVAILABLE', message: '这个账户已不可用，请重新选择账户。' }, request_id: 'req-store-403' })
        return 'handled'
      }
      return billingAccount
    }

    if (url === '/api/desktop/billing' && method === 'GET') {
      if (state.rateLimitBilling) {
        return sendJson(
          429,
          { error: { code: 'PROVISIONING_RATE_LIMITED', message: '供给与建档请求过于频繁，请稍后重试。' }, request_id: 'req-429-billing' },
          { 'retry-after': '45' },
        )
      }
      const acct = checkLedgerAccount()
      if (acct === null) return
      const isEnt = acct === ENTERPRISE_ACCOUNT_ID
      return sendJson(200, {
        state: 'read', source: 'django-commerce', currency: 'CNY', server_schema_revision: 2, additive_trace_id: 'trace-ledger-billing',
        account: { id: acct, displayName: isEnt ? '远航跨境企业组' : '林晓个人工作台', additive_account_badge: isEnt ? 'teams' : 'pro_plus' },
        account_context: buildAccountContext(acct),
        credits: {
          available: isEnt ? '6400' : '1280', reserved: isEnt ? '300' : '120', consumed: isEnt ? '1900' : '350',
          expired: '0', frozen: '0', refunded: '20',
          batches: [{ id: isEnt ? 'batch-ent-1' : 'batch-per-1', source: 'subscription', expires_at: '2027-01-01T00:00:00Z', available: isEnt ? '6400' : '1280', additive_batch_note: 'monthly_grant' }],
          refunds_available: false, shared_pool_quota: isEnt ? '10000' : '0', additive_ledger_watermark: 'wm-2026-12',
        },
        capabilities: { subscription: true, invoices: false, payment_methods: false, refunds: false, additive_future_portal: false },
        subscriptions: [buildSubscriptionItem(isEnt)],
      })
    }

    if (url === '/api/desktop/subscriptions' && method === 'GET') {
      const acct = checkLedgerAccount()
      if (acct === null) return
      return sendJson(200, {
        state: 'read', source: 'django-commerce', currency: 'CNY', account_context: buildAccountContext(acct),
        additive_endpoint_meta: 'subscriptions-v2', items: [buildSubscriptionItem(acct === ENTERPRISE_ACCOUNT_ID)],
      })
    }

    if (url === '/api/desktop/usage?offset=0' && method === 'GET') {
      const acct = checkLedgerAccount()
      if (acct === null) return
      return sendJson(200, {
        state: 'read', source: 'django-commerce', currency: 'CNY', account_context: buildAccountContext(acct),
        additive_endpoint_meta: 'usage-v2', account_id: acct, offset: 0, next_offset: null, total: 1,
        items: [{
          id: 'tx-usage-01', kind: 'settle', quantity: '20', batch_id: 'batch-per-1', source: 'subscription',
          order_id: ORDER_UUID, reservation_id: 'res-run-01', seat_id: null, occurred_at: '2026-12-20T12:00:00Z',
          additive_workflow_hint: 'content-review',
        }],
      })
    }

    if (url === '/api/desktop/orders?offset=0' && method === 'GET') {
      const acct = checkLedgerAccount()
      if (acct === null) return
      return sendJson(200, {
        state: 'read', source: 'django-commerce', currency: 'CNY', account_context: buildAccountContext(acct),
        additive_endpoint_meta: 'orders-v2', account_id: acct, next_offset: null, items: [buildOrderItem(acct)],
      })
    }

    if (url === `/api/desktop/orders/${ORDER_UUID}` && method === 'GET') {
      const acct = checkLedgerAccount()
      if (acct === null) return
      return sendJson(200, {
        state: 'read', source: 'django-commerce', currency: 'CNY', account_context: buildAccountContext(acct),
        additive_endpoint_meta: 'order-detail-v2', order: buildOrderItem(acct),
        payments: [{ id: 'pay-01', status: 'accepted', amount_minor: 19900, currency: 'CNY', paid_at: '2026-12-01T00:01:00Z', additive_psp_channel: 'alipay' }],
        delivery: { status: 'completed', additive_fulfilled_by: 'commerce-worker' },
        payment_attempt: null, refunds: [],
        invoice: { status: 'issued', updatedAt: '2026-12-02T00:00:00Z', additive_tax_kind: 'general' },
        needs_review: false, review_reasons: [],
      })
    }

    if (url === '/api/desktop/store/accounts' && method === 'GET') {
      return sendJson(200, {
        user: { id: 'usr-f3-01', display_name: '林晓' },
        accounts: [
          { id: PERSONAL_ACCOUNT_ID, name: '林晓个人工作台', kind: 'personal', role: 'owner', plan_label: 'Pro+ 个人主力版', available_credits: 1280, status: 'active' },
          {
            id: ENTERPRISE_ACCOUNT_ID, name: '远航跨境企业组', kind: 'business', role: 'billing_admin', plan_label: 'Teams 企业共享池',
            available_credits: 6400, cycle_quota_credits: 10000, status: state.enterpriseDisabled ? 'disabled' : 'active',
            ...(state.enterpriseDisabled ? { disabled_reason: '授权已失效' } : {}),
          },
        ],
      })
    }

    if (url === '/api/desktop/store/workflows' && method === 'GET') {
      const checked = checkStoreAccount(false)
      if (checked === 'handled') return
      return sendJson(200, {
        authenticated: true, account_id: checked, product_updates: true,
        items: [
          { slug: 'content-review', status: 'listed', name_zh: '工业级内容审核', name_en: 'Industrial-grade content review', runnable: true, unit_price: 10, trial_available: state.contentTrialAvailable, signup: null },
          { slug: 'user-sentiment-analysis', status: 'listed', name_zh: '用户情绪分析', name_en: 'User sentiment analysis', runnable: true, unit_price: 200, trial_available: false, signup: null },
          { slug: 'storyboard', status: 'preparing', name_zh: '商品分镜', name_en: 'Product storyboard', runnable: false, unit_price: 120, signup: state.signupsBySlug.get('storyboard') ?? null },
          { slug: 'data-collect', status: 'preparing', name_zh: '外部数据采集', name_en: 'External data collection', runnable: false, unit_price: 80, signup: state.signupsBySlug.get('data-collect') ?? null },
        ],
      })
    }

    if (url === '/api/desktop/store/signups' && method === 'POST') {
      const checked = checkStoreAccount(true)
      if (checked === 'handled') return
      const payload = parsedBody as { workflow?: unknown; notify?: unknown }
      if (typeof payload?.workflow !== 'string' || typeof payload?.notify !== 'boolean') {
        return sendJson(400, { error: { code: 'INVALID_REQUEST', message: '参数无效' }, request_id: 'req-400' })
      }
      const existing = state.signupsBySlug.get(payload.workflow)
      if (existing !== undefined) return sendJson(200, { workflow: payload.workflow, ...existing, created: false })
      const record = { notify: payload.notify, created_at: '2026-12-21T03:15:00Z' }
      state.signupsBySlug.set(payload.workflow, record)
      return sendJson(201, { workflow: payload.workflow, ...record, created: true })
    }

    if (url === '/api/desktop/store/quotes' && method === 'POST') {
      const checked = checkStoreAccount(true)
      if (checked === 'handled') return
      if (typeof parsedBody !== 'object' || parsedBody === null || Array.isArray(parsedBody)) {
        return sendJson(400, { error: { code: 'INVALID_REQUEST', message: '无效请求体' }, request_id: 'req-q-400' })
      }
      const bodyObj = parsedBody as Record<string, unknown>
      const disallowed = Object.keys(bodyObj).filter((key) => !SAGE20_STORE_QUOTE_ALLOWED_WIRE_KEYS.has(key))
      if (disallowed.length > 0 || typeof bodyObj.workflow !== 'string') {
        return sendJson(400, { error: { code: 'INVALID_REQUEST', message: `不允许的字段: ${disallowed.join(',')}` }, request_id: 'req-q-disallowed' })
      }
      const quoteId = `QF300${String(++quoteCounter)}`
      if (bodyObj.workflow === 'content-review') {
        const files = Array.isArray(bodyObj.file_ids) ? bodyObj.file_ids : []
        const units = files.length
        const trialUnits = state.contentTrialAvailable ? Math.min(3, units) : 0
        const paidUnits = Math.max(0, units - trialUnits)
        const maxCredits = paidUnits * 10
        return sendJson(201, {
          quote: {
            quote_id: quoteId, workflow: 'content-review', category: typeof bodyObj.category === 'string' ? bodyObj.category : '护肤',
            units, unit_price: 10, price_placeholder: false, trial_units: trialUnits, paid_units: paidUnits, beta: false,
            list_max: units * 10, max_credits: maxCredits, estimated_credits: maxCredits, needs_confirm: false, decision: null,
            processed: false, expires_at: '2026-12-21T04:00:00Z', expired: false,
            funding: { scope: 'account', available: '1280', seat: null, shared: null, cap: null, seatless: false },
            blocked: false,
            summary: trialUnits > 0
              ? `首次免费试用 ${String(trialUnits)} 张 + ${String(paidUnits)} 张按价：最多 ${String(maxCredits)} credits（10 credits / 图）`
              : `预计消耗 ${String(maxCredits)} credits，最多 ${String(maxCredits)} credits（10 credits / 图 × ${String(units)} 张）`,
          },
        })
      }
      if (bodyObj.workflow === 'user-sentiment-analysis') {
        return sendJson(201, {
          quote: {
            quote_id: quoteId, workflow: 'user-sentiment-analysis', units: 1, unit_price: 200, price_placeholder: false,
            trial_units: 0, paid_units: 1, beta: false, list_max: 200, max_credits: 200, estimated_credits: 200,
            needs_confirm: false, decision: null, processed: false, expires_at: '2026-12-21T04:05:00Z', expired: false,
            input: { product_ref: bodyObj.product_ref, review_window_days: bodyObj.review_window_days },
            funding: { scope: 'account', available: state.sentimentBlockedCode === false ? '1280' : '120', seat: null, shared: null, cap: null, seatless: false },
            blocked: state.sentimentBlockedCode, summary: '预计消耗 200 credits（200 credits / 份）',
          },
        })
      }
    }

    if (url === '/api/desktop/store/runs' && method === 'POST') {
      if (checkStoreAccount(true) === 'handled') return
      runningCancelled = false
      return sendJson(201, { run: buildCancelableContentRun() })
    }
    if (url === `/api/desktop/store/runs/${CANCEL_RUN_ID}/cancel` && method === 'POST') {
      if (checkStoreAccount(true) === 'handled') return
      state.cancelHits += 1
      runningCancelled = true
      return sendJson(200, { run: buildCancelableContentRun() })
    }
    if (url === `/api/desktop/store/runs/${CANCEL_RUN_ID}` && method === 'GET') {
      if (checkStoreAccount(true) === 'handled') return
      return sendJson(200, { run: buildCancelableContentRun(), role: 'owner' })
    }
    if (url === `/api/desktop/store/runs/${APPEAL_RUN_ID}` && method === 'GET') {
      if (checkStoreAccount(true) === 'handled') return
      return sendJson(200, { run: buildDeliveredAppealRun(), role: 'owner' })
    }
    if (url === `/api/desktop/store/runs/${APPEAL_RUN_ID}/appeal` && method === 'POST') {
      if (checkStoreAccount(true) === 'handled') return
      state.appealHits += 1
      const payload = parsedBody as { reason?: unknown; item?: unknown; units?: unknown }
      if (typeof payload?.reason !== 'string' || payload.reason.trim().length === 0 || payload.reason.trim().length > 1000) {
        return sendJson(400, { error: { code: 'INVALID_REQUEST', message: '申诉理由无效' }, request_id: 'req-ap-400' })
      }
      appealRecord = {
        number: 'A300000001', state: 'open', units: Array.isArray(payload.units) ? payload.units : ['1'],
        item: typeof payload.item === 'string' ? payload.item : '判定偏差', reason: payload.reason.trim(),
        files: 0, created_at: '2026-12-21T03:40:00Z', materials: [], decisions: null,
        decision_reason: '', decided_at: null, refund_credits: 0,
      }
      return sendJson(200, { run: buildDeliveredAppealRun() })
    }
    if (url === `/api/desktop/store/runs/${ACCEPT_RUN_ID}` && method === 'GET') {
      if (checkStoreAccount(true) === 'handled') return
      return sendJson(200, { run: buildDeliveredAcceptRun(), role: 'owner' })
    }
    if (url === `/api/desktop/store/runs/${ACCEPT_RUN_ID}/accept` && method === 'POST') {
      if (checkStoreAccount(true) === 'handled') return
      state.acceptHits += 1
      acceptedAtIso = '2026-12-21T03:46:00Z'
      return sendJson(200, { run: buildDeliveredAcceptRun() })
    }

    return sendJson(404, { error: { code: 'NOT_FOUND', message: 'not found' }, request_id: 'req-404' })
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const addr = server.address()
  const port = typeof addr === 'object' && addr !== null ? addr.port : 0
  return {
    server,
    baseUrl: `http://127.0.0.1:${String(port)}`,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

function createCommerceTestStack(options: {
  readonly sageRoot: string
  readonly apiBaseUrl: string
  readonly websiteBaseUrl: string
  readonly fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
}) {
  let seq = 0
  const vault: TokenVault = createTokenVault({ mintSessionRef: () => `sess-f3-${String(++seq)}` })
  const signInCloud = () => {
    vault.signOut()
    vault.signIn(vault.beginPending()!, {
      accessToken: 'eyJhbGciOiJFUzI1NiJ9.eyJzY29wZSI6ImRlc2t0b3Auc3RvcmUifQ.sig',
      idToken: 'id-token-f3', displayName: '林晓', identityHandle: 'handle-f3-1',
      issuer: 'https://auth.sagegogo.com', authenticatedAt: '2026-12-21T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z',
    })
  }
  const signInTrialLocal = () => {
    vault.signOut()
    vault.signIn(vault.beginPending()!, {
      accessToken: '', idToken: '', displayName: '本地试用', identityHandle: 'trial-local-1',
      issuer: 'urn:sage:local-byok', authenticatedAt: '2026-12-21T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z',
    })
  }
  signInCloud()

  const rootEligibility = createRootEligibility()
  rootEligibility.activate('root-f3')
  const openExternal = vi.fn(async (_url: string) => {})

  const sessionService = createCloudCommerceSessionService({
    isPackaged: false,
    env: { SAGE_CLOUD_COMMERCE_BASE_URL: options.apiBaseUrl, SAGE_CLOUD_COMMERCE_WEBSITE_URL: options.websiteBaseUrl },
    sageRoot: options.sageRoot, vault,
    identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
    rootEligibility, openExternal,
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
  })

  const dispatchAppService = async (pathWithQuery: string, init?: RequestInit): Promise<Response> => {
    const lease = vault.sessionLease()
    const runners = createCloudCommerceRunners({
      vault, rootEligibility,
      callerBinding: { correlation: 'f3:e2e', frameGeneration: 1, sessionRef: lease?.sessionRef ?? '' },
      framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }),
      cloudCommerceRead: sessionService.read, cloudCommerceAction: sessionService.action,
    } as unknown as SageAppServiceOptions)
    const providers = createUnavailableFirstService(null, runners)
    const normalizedPath = pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`
    return handleSageServiceRequest(new Request(`dsh-app://app${normalizedPath}`, init), { callerBinding: { correlation: 'f3:e2e' }, providers })
  }

  const dispatchJson = async (query: string, method: 'GET' | 'POST', body?: unknown) => {
    const response = await dispatchAppService(`/.sage/cloud-commerce${query}`, {
      method, headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await response.text()
    return { status: response.status, json: text !== '' ? (JSON.parse(text) as Record<string, unknown>) : null }
  }

  return { vault, signInCloud, signInTrialLocal, openExternal, dispatchAppService, dispatchJson }
}

describe('Wave F3 Real node:http Sage-2.0 Protocol-Stack E2E (B-01 / B-06 / B-07)', () => {
  const realNodeFetch = globalThis.fetch
  let sageRoot = ''

  beforeEach(() => { sageRoot = mkdtempSync(join(tmpdir(), 'sage-wave-f3-e2e-')) })
  afterEach(() => {
    globalThis.fetch = realNodeFetch
    if (sageRoot !== '') rmSync(sageRoot, { recursive: true, force: true })
  })

  const installAppServiceBridgeFetch = (dispatchAppService: (pathWithQuery: string, init?: RequestInit) => Promise<Response>) => {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      return rawUrl.startsWith('/.sage/') ? dispatchAppService(rawUrl, init) : realNodeFetch(input, init)
    }) as typeof fetch
  }

  it('Test 1 (B-01): 5 ledger endpoints receive X-Billing-Account, parse forward-compatible account_context/extras, preserve 429 snapshots (null/— before cache), and normalize store.sagegogo.com to sagegogo.com', async () => {
    const rig = await startSage20HttpServer()
    try {
      const stack = createCommerceTestStack({ sageRoot, apiBaseUrl: rig.baseUrl, websiteBaseUrl: rig.baseUrl })
      installAppServiceBridgeFetch(stack.dispatchAppService)

      // 1) Initial 429 BEFORE any cached balance snapshot exists -> cachedSnapshot: null & UI displays '—' (never fake '0')
      await stack.dispatchJson('', 'POST', { action: 'billing-account-select', accountId: PERSONAL_ACCOUNT_ID, confirmInitial: true })
      rig.state.rateLimitBilling = true
      const initial429Ui = await fetchDesktopCloudBilling()
      expect(initial429Ui).toEqual({
        kind: 'rate-limited', code: 'PROVISIONING_RATE_LIMITED', retryAfterSeconds: 45, cachedSnapshot: null,
      })
      expect(formatDesktopCreditDisplay(initial429Ui.kind === 'rate-limited' ? initial429Ui.cachedSnapshot?.credits.available : null)).toBe('—')
      rig.state.rateLimitBilling = false

      // 2) All 5 ledger endpoints send X-Billing-Account and cleanly parse account_context + additive forward-compatible fields
      rig.state.seenRequests.length = 0
      const billingUi = await fetchDesktopCloudBilling()
      expect(billingUi.kind).toBe('read')
      if (billingUi.kind === 'read') {
        expect(billingUi.snapshot.accountId).toBe(PERSONAL_ACCOUNT_ID)
        expect(billingUi.snapshot.accountContext).toMatchObject({
          accountId: PERSONAL_ACCOUNT_ID, kind: 'personal', rawKind: 'personal', role: 'owner', rawRole: 'owner',
        })
        expect(billingUi.snapshot.credits).toMatchObject({ available: '1280', reserved: '120', consumed: '350' })
        expect(formatDesktopCreditDisplay(billingUi.snapshot.credits.available)).toBe('1,280')
      }

      const subsRes = await stack.dispatchJson('?resource=subscriptions', 'GET')
      const usageRes = await stack.dispatchJson('?resource=usage&offset=0', 'GET')
      const ordersRes = await stack.dispatchJson('?resource=orders&offset=0', 'GET')
      const orderDetailRes = await stack.dispatchJson(`?resource=order-detail&orderId=${ORDER_UUID}`, 'GET')

      expect(subsRes).toMatchObject({ status: 200, json: { state: 'read', data: [expect.objectContaining({ id: 'sub-per-01', planCode: 'pro_plus' })] } })
      expect(usageRes).toMatchObject({ status: 200, json: { state: 'read', data: { accountId: PERSONAL_ACCOUNT_ID, total: 1 } } })
      expect(ordersRes).toMatchObject({ status: 200, json: { state: 'read', data: { accountId: PERSONAL_ACCOUNT_ID, items: [expect.objectContaining({ id: ORDER_UUID })] } } })
      expect(orderDetailRes).toMatchObject({ status: 200, json: { state: 'read', data: { order: { id: ORDER_UUID }, delivery: { status: 'completed' } } } })

      for (const path of [
        '/api/desktop/billing', '/api/desktop/subscriptions', '/api/desktop/usage?offset=0',
        '/api/desktop/orders?offset=0', `/api/desktop/orders/${ORDER_UUID}`,
      ]) {
        const hit = rig.state.seenRequests.find((entry) => entry.url === path)
        expect(hit, `expected node:http hit for ${path}`).toBeDefined()
        expect(hit?.billingAccount).toBe(PERSONAL_ACCOUNT_ID)
        expect(hit?.authorization).toMatch(/^Bearer /u)
      }

      // 3) Subsequent 429 (Retry-After: 45, PROVISIONING_RATE_LIMITED) preserves cached '1280' snapshot intact (never wiped to '0')
      rig.state.rateLimitBilling = true
      const cached429Ui = await fetchDesktopCloudBilling()
      expect(cached429Ui.kind).toBe('rate-limited')
      if (cached429Ui.kind === 'rate-limited') {
        expect(cached429Ui.code).toBe('PROVISIONING_RATE_LIMITED')
        expect(cached429Ui.retryAfterSeconds).toBe(45)
        expect(cached429Ui.cachedSnapshot?.credits.available).toBe('1280')
        expect(formatDesktopCreditDisplay(cached429Ui.cachedSnapshot?.credits.available)).toBe('1,280')
      }
      rig.state.rateLimitBilling = false

      // 4) Configuring https://store.sagegogo.com normalizes commerce & Store REST calls to https://sagegogo.com (preventing 301 header/POST-body loss)
      const seenOutboundTargets: string[] = []
      const redirectProtectedRoot = mkdtempSync(join(tmpdir(), 'sage-wave-f3-origin-'))
      try {
        const normalizedStack = createCommerceTestStack({
          sageRoot: redirectProtectedRoot,
          apiBaseUrl: 'https://store.sagegogo.com',
          websiteBaseUrl: 'https://store.sagegogo.com',
          fetchImpl: async (targetUrl: string, init: RequestInit) => {
            seenOutboundTargets.push(targetUrl)
            const parsed = new URL(targetUrl)
            if (parsed.origin === 'https://store.sagegogo.com') {
              return new Response(null, { status: 301, headers: { location: `https://sagegogo.com${parsed.pathname}${parsed.search}` } })
            }
            expect(parsed.origin).toBe('https://sagegogo.com')
            return realNodeFetch(`${rig.baseUrl}${parsed.pathname}${parsed.search}`, init)
          },
        })
        await normalizedStack.dispatchJson('', 'POST', { action: 'billing-account-select', accountId: PERSONAL_ACCOUNT_ID, confirmInitial: true })
        const normBilling = await normalizedStack.dispatchJson('?resource=billing', 'GET')
        expect(normBilling).toMatchObject({ status: 200, json: { state: 'read', data: { credits: { available: '1280' } } } })

        const normSignup = await normalizedStack.dispatchJson('', 'POST', { action: 'store-signup', workflow: 'product-storyboard', notify: true })
        expect(normSignup).toMatchObject({
          status: 200, json: { state: 'read', data: { workflow: 'storyboard', registered: true, receiptText: SIGNUP_SYNCED_RECEIPT_TEXT } },
        })
        expect(seenOutboundTargets).toEqual([
          'https://sagegogo.com/api/desktop/billing',
          'https://sagegogo.com/api/desktop/store/signups',
        ])
      } finally {
        rmSync(redirectProtectedRoot, { recursive: true, force: true })
      }
    } finally {
      await rig.close()
    }
  })

  it('Test 2 (B-06): switches personal <-> enterprise accounts, auto-falls back on disabled/403 ACCOUNT_UNAVAILABLE with [知道了] dismiss, syncs [登记需求] online/offline, and opens all 6 website links with 200', async () => {
    const rig = await startSage20HttpServer()
    try {
      const stack = createCommerceTestStack({ sageRoot, apiBaseUrl: rig.baseUrl, websiteBaseUrl: rig.baseUrl })
      installAppServiceBridgeFetch(stack.dispatchAppService)
      const resolveOwner = () => ownerIdentityFromVault(stack.vault)

      // 1) Sync multi-account roster (personal + business/billing_admin preserved) & switch personal <-> enterprise
      const initialAccounts = await fetchDesktopBillingAccounts()
      expect(initialAccounts.kind).toBe('read')
      if (initialAccounts.kind === 'read') {
        expect(initialAccounts.projection.accounts).toHaveLength(2)
        expect(initialAccounts.projection.accounts.find((a) => a.accountId === ENTERPRISE_ACCOUNT_ID)).toMatchObject({
          kind: 'enterprise', role: 'admin', status: 'active',
        })
      }

      const selectPersonal = await selectDesktopBillingAccount({ accountId: PERSONAL_ACCOUNT_ID, confirmInitial: true })
      expect(selectPersonal.ok).toBe(true)
      expect(createBillingAccountStore({ sageRoot, resolveOwner }).activeAccountId()).toBe(PERSONAL_ACCOUNT_ID)

      rig.state.seenRequests.length = 0
      await fetchDesktopCloudBilling()
      await readStoreWorkflows()
      expect(rig.state.seenRequests.find((r) => r.url === '/api/desktop/billing')?.billingAccount).toBe(PERSONAL_ACCOUNT_ID)
      expect(rig.state.seenRequests.find((r) => r.url === '/api/desktop/store/workflows')?.billingAccount).toBe(PERSONAL_ACCOUNT_ID)

      const selectEnterprise = await selectDesktopBillingAccount({ accountId: ENTERPRISE_ACCOUNT_ID })
      expect(selectEnterprise.ok).toBe(true)
      expect(createBillingAccountStore({ sageRoot, resolveOwner }).activeAccountId()).toBe(ENTERPRISE_ACCOUNT_ID)

      rig.state.seenRequests.length = 0
      const entBilling = await fetchDesktopCloudBilling()
      const entWorkflows = await readStoreWorkflows()
      expect(entBilling.kind).toBe('read')
      if (entBilling.kind === 'read') {
        expect(entBilling.snapshot.accountId).toBe(ENTERPRISE_ACCOUNT_ID)
        expect(entBilling.snapshot.accountContext).toMatchObject({
          kind: 'enterprise', rawKind: 'business', role: 'admin', rawRole: 'billing_admin',
        })
        expect(entBilling.snapshot.credits.available).toBe('6400')
      }
      expect(entWorkflows.state).toBe('read')
      expect(rig.state.seenRequests.find((r) => r.url === '/api/desktop/billing')?.billingAccount).toBe(ENTERPRISE_ACCOUNT_ID)
      expect(rig.state.seenRequests.find((r) => r.url === '/api/desktop/store/workflows')?.billingAccount).toBe(ENTERPRISE_ACCOUNT_ID)

      // 2) Enterprise account becomes disabled / returns 403 ACCOUNT_UNAVAILABLE -> automatic fallback to personal + DS1-A5a fallbackNotice + [知道了] dismiss
      rig.state.enterpriseDisabled = true
      rig.state.seenRequests.length = 0

      const wfAfterDisable = await readStoreWorkflows()
      expect(wfAfterDisable.state).toBe('read')
      expect(rig.state.seenRequests.filter((r) => r.url === '/api/desktop/store/workflows').map((r) => r.billingAccount)).toEqual([
        ENTERPRISE_ACCOUNT_ID, PERSONAL_ACCOUNT_ID,
      ])

      const fallbackAccounts = await fetchDesktopBillingAccounts()
      expect(fallbackAccounts.kind).toBe('read')
      if (fallbackAccounts.kind === 'read') {
        expect(fallbackAccounts.projection).toMatchObject({
          activeBillingAccountId: PERSONAL_ACCOUNT_ID,
          accountState: 'fallback_personal',
          fallbackNotice: { previousAccountName: '远航跨境企业组' },
        })
      }
      expect(createBillingAccountStore({ sageRoot, resolveOwner }).readProjection()?.fallbackNotice).not.toBeNull()

      const dismissed = await dismissDesktopBillingFallback()
      expect(dismissed.ok).toBe(true)
      expect(dismissed.ok && dismissed.projection?.fallbackNotice).toBeNull()
      expect(dismissed.ok && dismissed.projection?.accountState).toBe('ready')
      expect(createBillingAccountStore({ sageRoot, resolveOwner }).readProjection()?.fallbackNotice).toBeNull()

      // 3) [登记需求] online POST /.sage/cloud-commerce { action: 'store-signup', workflow: 'product-storyboard', notify: true } -> POST /api/desktop/store/signups + store-signups.v1
      rig.state.seenRequests.length = 0
      const onlineSignupRaw = await stack.dispatchJson('', 'POST', { action: 'store-signup', workflow: 'product-storyboard', notify: true })
      expect(onlineSignupRaw).toMatchObject({
        status: 200,
        json: {
          state: 'read',
          data: {
            workflow: 'storyboard', uiSlug: 'product-storyboard', registered: true,
            notify: true, syncState: 'synced', receiptText: SIGNUP_SYNCED_RECEIPT_TEXT,
          },
        },
      })
      expect(rig.state.seenRequests.find((r) => r.url === '/api/desktop/store/signups')).toMatchObject({
        method: 'POST', billingAccount: PERSONAL_ACCOUNT_ID, body: { workflow: 'storyboard', notify: true },
      })

      const signupsFilePath = join(sageRoot, 'commerce', 'store-signups.v1.json')
      expect(existsSync(signupsFilePath)).toBe(true)
      const onlineSignupsEnvelope = JSON.parse(readFileSync(signupsFilePath, 'utf8')) as {
        schemaVersion: string
        owners: Record<string, {
          schemaVersion: string
          payload?: {
            schemaVersion: string
            entries: Array<{ workflow: string; uiSlug: string; syncState: string; receiptText: string }>
          }
        }>
      }
      expect(onlineSignupsEnvelope.schemaVersion).toBe(COMMERCE_OWNER_ENVELOPE_SCHEMA)
      const cloudOwnerKey = computeCommerceOwnerKey(ownerIdentityFromVault(stack.vault)!)
      const onlineSignupsDoc = onlineSignupsEnvelope.owners[cloudOwnerKey]?.payload
      expect(onlineSignupsDoc?.schemaVersion).toBe(STORE_SIGNUPS_LEDGER_SCHEMA)
      expect(onlineSignupsDoc?.entries).toContainEqual(
        expect.objectContaining({
          workflow: 'storyboard', uiSlug: 'product-storyboard', syncState: 'synced', receiptText: '已登记需求 · 上架时通知你',
        }),
      )

      // Trial / local-byok offline mode queues locally in store-signups.v1 ('已记录需求（登录云端账号后自动同步）')
      stack.signInTrialLocal()
      rig.state.seenRequests.length = 0
      const offlineSignup = await signupStoreWorkflow('external-data-collection', true)
      expect(offlineSignup).toEqual({
        state: 'read',
        data: expect.objectContaining({
          workflow: 'data-collect', uiSlug: 'external-data-collection', registered: true,
          syncState: 'queued_local', receiptText: SIGNUP_QUEUED_LOCAL_RECEIPT_TEXT,
        }),
      })
      expect(rig.state.seenRequests).toHaveLength(0)
      expect(createStoreWorkflowCatalogStore({ sageRoot, resolveOwner }).readSignups()).toContainEqual(
        expect.objectContaining({ workflow: 'data-collect', syncState: 'queued_local', receiptText: '已记录需求（登录云端账号后自动同步）' }),
      )

      // 4) open-website for all 6 sections returns 200 { state: 'opened' } and opens exact target anchor URLs under baseUrl
      stack.signInCloud()
      const expectedSectionUrls: ReadonlyArray<readonly [DesktopCloudWebsiteSection, string]> = [
        ['enterprise-console', `${rig.baseUrl}/pages/enterprise.html`],
        ['enterprise-members', `${rig.baseUrl}/pages/profile.html#organization`],
        ['enterprise-quota', `${rig.baseUrl}/pages/billing.html#quota`],
        ['enterprise-offboarding', `${rig.baseUrl}/pages/profile.html#organization`],
        ['billing-credits', `${rig.baseUrl}/pages/billing.html#credits`],
        ['store-apply', `${rig.baseUrl}/pages/store.html#apply`],
      ]
      for (const [section, expectedUrl] of expectedSectionUrls) {
        stack.openExternal.mockClear()
        const rawOpen = await stack.dispatchJson('', 'POST', { action: 'open-website', section })
        expect(rawOpen).toEqual({ status: 200, json: { state: 'opened' } })
        expect(stack.openExternal).toHaveBeenCalledWith(expectedUrl)

        stack.openExternal.mockClear()
        const uiOpen = section === 'store-apply' ? await openStoreWebsite(section) : await openDesktopCloudWebsite(section)
        expect('ok' in uiOpen ? uiOpen.ok : uiOpen.state === 'opened').toBe(true)
        expect(stack.openExternal).toHaveBeenCalledWith(expectedUrl)
      }
    } finally {
      await rig.close()
    }
  })

  it('Test 3 (B-07): executes generalized quotes with strict store_web.py keys, settles /cancel partial delivery & hold release, and enforces 1000-char /appeal + /accept lock', async () => {
    const rig = await startSage20HttpServer()
    try {
      const stack = createCommerceTestStack({ sageRoot, apiBaseUrl: rig.baseUrl, websiteBaseUrl: rig.baseUrl })
      installAppServiceBridgeFetch(stack.dispatchAppService)
      await selectDesktopBillingAccount({ accountId: PERSONAL_ACCOUNT_ID, confirmInitial: true })

      // 1a) Generalized store-quote for 工业级内容审核 (5 images, content-review with 5 file UUIDs + category; strips UI-only imageCount)
      rig.state.seenRequests.length = 0
      const contentTrialQuote = await quoteStoreWorkflow({
        workflow: 'industrial-content-audit', category: '护肤', fileIds: FIVE_FILE_UUIDS, imageCount: 5,
      })
      expect(contentTrialQuote.state).toBe('read')
      if (contentTrialQuote.state === 'read') {
        expect(contentTrialQuote.data).toMatchObject({
          workflow: 'content-review', category: '护肤', units: 5, trialUnits: 3, paidUnits: 2,
          unitPrice: 10, listMax: 50, maxCredits: 20, expiresAt: '2026-12-21T04:00:00Z',
          expired: false, blocked: false, quoteBlockReason: null,
        })
      }
      const contentQuoteHit = rig.state.seenRequests.find((r) => r.url === '/api/desktop/store/quotes')
      expect(contentQuoteHit?.billingAccount).toBe(PERSONAL_ACCOUNT_ID)
      const contentWireBody = contentQuoteHit?.body as Record<string, unknown>
      expect(Object.keys(contentWireBody).every((k) => SAGE20_STORE_QUOTE_ALLOWED_WIRE_KEYS.has(k))).toBe(true)
      expect(contentWireBody).toEqual({ workflow: 'content-review', lang: 'zh', category: '护肤', file_ids: [...FIVE_FILE_UUIDS] })

      // 1b) Generalized store-quote for 用户情绪分析 (user-sentiment-analysis, SYN0000101, 90 days; strips UI-only estimatedReviews)
      rig.state.seenRequests.length = 0
      const sentimentQuote = await quoteStoreWorkflow({
        workflow: 'user-sentiment-analysis', productRef: 'SYN0000101', days: 90, estimatedReviews: 128,
      })
      expect(sentimentQuote.state).toBe('read')
      if (sentimentQuote.state === 'read') {
        expect(sentimentQuote.data).toMatchObject({
          workflow: 'user-sentiment-analysis', unitPrice: 200, maxCredits: 200, trialUnits: 0, paidUnits: 1,
          expiresAt: '2026-12-21T04:05:00Z', expired: false, blocked: true, quoteBlockReason: 'personal_balance_insufficient',
        })
        expect(resolveEffectiveQuoteBlockReason(sentimentQuote.data)).toBe('personal_balance_insufficient')
      }
      const sentimentQuoteHit = rig.state.seenRequests.find((r) => r.url === '/api/desktop/store/quotes')
      expect(sentimentQuoteHit?.billingAccount).toBe(PERSONAL_ACCOUNT_ID)
      const sentimentWireBody = sentimentQuoteHit?.body as Record<string, unknown>
      expect(Object.keys(sentimentWireBody).every((k) => SAGE20_STORE_QUOTE_ALLOWED_WIRE_KEYS.has(k))).toBe(true)
      expect(sentimentWireBody).toEqual({ workflow: 'user-sentiment-analysis', lang: 'zh', product_ref: 'SYN0000101', review_window_days: 90 })

      // 2) Start 5-image paid content-review run (POST /api/desktop/store/runs) and invoke /cancel mid-run (2 delivered, 3 released)
      rig.state.contentTrialAvailable = false
      const paidFiveQuote = await quoteStoreWorkflow({ workflow: 'content-review', category: '护肤', fileIds: FIVE_FILE_UUIDS })
      expect(paidFiveQuote.state).toBe('read')
      const startedRun = await startStoreRun(paidFiveQuote.state === 'read' ? paidFiveQuote.data.quoteId : '')
      expect(startedRun).toEqual({
        state: 'read',
        data: expect.objectContaining({
          runId: CANCEL_RUN_ID, state: 'running', units: 5, reserved: 50, maxCredits: 50,
          charged: 0, canCancel: true, progress: { done: 2, total: 5 },
        }),
      })

      const cancelledRun = await cancelStoreRun(CANCEL_RUN_ID)
      expect(rig.state.cancelHits).toBe(1)
      expect(cancelledRun.state).toBe('read')
      if (cancelledRun.state === 'read') {
        expect(cancelledRun.data).toMatchObject({
          runId: CANCEL_RUN_ID, state: 'cancelled', deliveredUnits: 2, billableUnits: 2,
          charged: 20, maxCredits: 50, reserved: 0, releasedCredits: 30, canCancel: false,
        })
        expect(cancelSettlementSummary(cancelledRun.data)).toEqual({
          deliveredCount: 2, chargedCredits: 20, releasedCredits: 30, headline: '已取消 · 交付 2 张 · 未审预留已退回',
        })
      }

      // 3) > 1000 char appeal (1001 chars) rejected consistently by UI validator, client, and POST /.sage/cloud-commerce (400, 0 server hits)
      expect(STORE_APPEAL_REASON_MAX_LENGTH).toBe(1000)
      const reason1001 = '审'.repeat(1001)
      expect(validateAppealInput({ reason: reason1001, item: '判定偏差' })).toEqual({
        ok: false, message: '申诉理由不能超过 1000 字。',
      })
      expect(await appealStoreRun(APPEAL_RUN_ID, reason1001, { item: '判定偏差', units: ['1'] })).toEqual({
        state: 'refused', code: 'INPUT_INVALID',
      })
      expect(rig.state.appealHits).toBe(0)

      const routeAppeal1001 = await stack.dispatchJson('', 'POST', {
        action: 'store-appeal', runId: APPEAL_RUN_ID, item: '判定偏差', units: ['1'], reason: reason1001,
      })
      expect(routeAppeal1001.status).toBe(400)
      expect(rig.state.appealHits).toBe(0)

      // <= 1000 char appeal (exact 1000 chars) hits POST /api/desktop/store/runs/<id>/appeal and projects A10b appealing (can_appeal: false)
      const reason1000 = `SYN0000101-${'复'.repeat(989)}`
      expect(reason1000).toHaveLength(1000)
      expect(validateAppealInput({ reason: reason1000, item: '判定偏差' }).ok).toBe(true)

      const appealedRun = await appealStoreRun(APPEAL_RUN_ID, reason1000, { item: '判定偏差', units: ['1'] })
      expect(rig.state.appealHits).toBe(1)
      expect(appealedRun.state).toBe('read')
      if (appealedRun.state === 'read') {
        expect(appealedRun.data).toMatchObject({
          runId: APPEAL_RUN_ID, state: 'delivered', canAppeal: false, canAccept: false, appealStatus: 'appealing',
          appeal: { number: 'A300000001', state: 'open', status: 'appealing', item: '判定偏差', units: ['1'], reason: reason1000 },
        })
        expect(appealOpen(appealedRun.data, new Date('2026-12-21T03:50:00Z'))).toBe(false)
      }
      expect((await stack.dispatchJson(`?resource=store-run&runId=${APPEAL_RUN_ID}`, 'GET')).json).toMatchObject({
        state: 'read', data: { run_id: APPEAL_RUN_ID, appeal_status: 'appealing', can_appeal: false },
      })

      // 4) Calling /accept (store-accept) on a delivered run hits POST /api/desktop/store/runs/<id>/accept, marks accepted_at, and flips can_appeal: false
      const beforeAccept = await readStoreRun(ACCEPT_RUN_ID)
      expect(beforeAccept.state).toBe('read')
      if (beforeAccept.state === 'read') {
        expect(beforeAccept.data.acceptedAt).toBeNull()
        expect(beforeAccept.data.canAppeal).toBe(true)
        expect(appealOpen(beforeAccept.data, new Date('2026-12-21T03:45:00Z'))).toBe(true)
      }

      const acceptedRun = await acceptStoreRun(ACCEPT_RUN_ID)
      expect(rig.state.acceptHits).toBe(1)
      expect(acceptedRun.state).toBe('read')
      if (acceptedRun.state === 'read') {
        expect(acceptedRun.data).toMatchObject({
          runId: ACCEPT_RUN_ID, state: 'delivered', acceptedAt: '2026-12-21T03:46:00Z', canAccept: false, canAppeal: false,
        })
        expect(appealOpen(acceptedRun.data, new Date('2026-12-21T03:47:00Z'))).toBe(false)
      }
      expect((await stack.dispatchJson(`?resource=store-run&runId=${ACCEPT_RUN_ID}`, 'GET')).json).toMatchObject({
        state: 'read', data: { run_id: ACCEPT_RUN_ID, accepted_at: '2026-12-21T03:46:00Z', can_accept: false, can_appeal: false },
      })
    } finally {
      await rig.close()
    }
  })
})
