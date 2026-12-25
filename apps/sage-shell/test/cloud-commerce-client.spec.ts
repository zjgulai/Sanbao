import { describe, expect, it } from 'vitest'

import { readCloudUsageLedger } from '../src/main/commerce/usage-ledger-projection.js'
import {
  SERVER_REFUSAL_HTTP,
  createCloudCommerceClient,
  resolveCloudCommerceBaseUrl,
} from '../src/main/commerce/cloud-commerce-client.js'

// Contract: Sage-2.0 drafts/restricted-deploy/desktop-bearer-contract.md (ecd08b8), verified on staging.
const BASE = 'https://staging.example.test'
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const refused = (code: string, status: number): Response => json({ state: 'refused', code }, status)

function make(
  fetchImpl: (url: string, init: RequestInit) => Promise<Response>,
  over: { token?: string | null; gen?: number | null } = {},
) {
  let generation = over.gen === undefined ? 1 : over.gen
  const client = createCloudCommerceClient({
    baseUrl: BASE,
    fetchImpl,
    accessToken: () => (over.token === undefined ? 'tok-secret' : over.token),
    rootGeneration: () => generation,
  })
  return { client, bump: () => { generation = (generation ?? 0) + 1 } }
}

const ACCOUNT_OK = { state: 'read', account: { id: '2', displayName: 'sms_e2e_staging', email: '' } }
const CAPS = { subscription: true, invoices: false, payment_methods: false, refunds: false }
const SUB = {
  id: '5', plan_code: 'pro', billing_cycle: 'monthly', status: 'active',
  period_start: '2026-12-01T00:00:00+00:00', period_end: '2027-01-01T00:00:00+00:00',
  next_credit_grant_at: '2027-01-01T00:00:00.123456+00:00', prepaid_through: '2027-01-01T00:00:00+00:00',
  auto_renew: true, cancellation_state: 'none', can_cancel: true, renewal_setup: null, renewal: null,
  capabilities: { cancel: true, upgrade: false, payment_method: false, manual_payment: false },
}
const BILLING_OK = {
  state: 'read', source: 'django-commerce', currency: 'CNY',
  account: { id: '2', displayName: 'sms_e2e_staging' },
  credits: { available: '0', reserved: '0', consumed: '0', expired: '0', frozen: '0', refunded: '0', batches: [], refunds_available: false },
  capabilities: CAPS,
  subscriptions: [],
}
const USAGE_ITEM = {
  id: '9', kind: 'settle', quantity: '3', batch_id: '4', source: 'subscription',
  order_id: null, reservation_id: '7', seat_id: null, occurred_at: '2026-12-08T10:00:00.123456+00:00',
}
const ORDER_ID = '3f2b8c1e-5d4a-4e9b-8a7c-1b2d3e4f5a6b'
const ORDER = {
  id: ORDER_ID, account_id: '2', status: 'fulfilled', amount_minor: 9900, currency: 'CNY',
  snapshot: { code: 'pro', billing_cycle: 'monthly', seat_quantity: 1 },
  created_at: '2026-12-08T09:00:00.123456+00:00', paid_at: '2026-12-08T09:05:00+00:00',
  plan_code: 'pro', billing_cycle: 'monthly', seat_quantity: 1,
}
const DETAIL = {
  state: 'read', source: 'django-commerce', currency: 'CNY',
  order: ORDER,
  payments: [{ id: '11', status: 'accepted', amount_minor: 9900, currency: 'CNY', paid_at: '2026-12-08T09:05:00+00:00' }],
  delivery: { status: 'completed' },
  payment_attempt: { id: '21', status: 'succeeded', needs_reconciliation: false, expires_at: '2026-12-08T09:30:00+00:00' },
  refunds: [{ id: '31', state: 'refunded', amount_minor: '100', currency: 'CNY', created_at: '2026-12-08T09:10:00+00:00', resolved_at: null }],
  invoice: { status: 'requested', updatedAt: '2026-12-08T10:00:00+00:00' },
  needs_review: false,
  review_reasons: [],
}
const usagePage = (over: Record<string, unknown> = {}) => ({
  state: 'read', source: 'django-commerce', currency: 'CNY',
  account_id: '2', items: [USAGE_ITEM], offset: 0, next_offset: null, total: 1, ...over,
})

describe('BC-19 base URL resolution (never hardcoded, never production by default)', () => {
  it('packaged builds are not configured: no production resource server is deployed', () => {
    expect(resolveCloudCommerceBaseUrl({ isPackaged: true, env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://staging.sagegogo.com' } }))
      .toEqual({ ok: false, code: 'cloud-not-configured' })
  })

  it('unpackaged builds read only the injected variable; absent means not configured', () => {
    expect(resolveCloudCommerceBaseUrl({ isPackaged: false, env: {} })).toEqual({ ok: false, code: 'cloud-not-configured' })
    expect(resolveCloudCommerceBaseUrl({ isPackaged: false, env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://staging.example.test' } }))
      .toEqual({ ok: true, baseUrl: 'https://staging.example.test' })
  })

  it('rejects non-https, private hosts, paths, queries and credentials', () => {
    for (const bad of [
      'http://staging.example.test', 'https://127.0.0.1', 'https://localhost', 'https://staging.example.test/api',
      'https://staging.example.test/?x=1', 'https://staging.example.test/#f', 'https://u:p@staging.example.test', 'not a url',
    ]) {
      expect(resolveCloudCommerceBaseUrl({ isPackaged: false, env: { SAGE_CLOUD_COMMERCE_BASE_URL: bad } }), bad)
        .toEqual({ ok: false, code: 'cloud-base-url-invalid' })
    }
  })
})

describe('BC-19 cloud commerce client (BR-21 main-owned transport)', () => {
  it('sends bearer only from main (header only, no cookie or query token) and parses the account envelope', async () => {
    let seen: { url: string; init: RequestInit } | undefined
    const { client } = make(async (url, init) => { seen = { url, init }; return json(ACCOUNT_OK) })
    expect(await client.account()).toEqual({ state: 'read', data: { id: '2', displayName: 'sms_e2e_staging', email: '' } })
    expect(seen!.url).toBe(`${BASE}/api/desktop/account`)
    expect((seen!.init.headers as Record<string, string>).authorization).toBe('Bearer tok-secret')
    expect(seen!.init.method).toBe('GET')
    expect(seen!.init.credentials).toBe('omit')
    expect(seen!.url).not.toContain('tok-secret')
  })

  it('refuses without a session token or a root and never calls the network', async () => {
    let calls = 0
    const f = async () => { calls += 1; return json({}) }
    expect(await make(f, { token: null }).client.account()).toEqual({ state: 'refused', code: 'cloud-signed-out' })
    expect(await make(f, { gen: null }).client.account()).toEqual({ state: 'refused', code: 'cloud-root-closed' })
    expect(calls).toBe(0)
  })

  it('stops after sign-out: no retry, no request once the token is gone', async () => {
    let token: string | null = 'tok'
    let calls = 0
    const client = createCloudCommerceClient({
      baseUrl: BASE, fetchImpl: async () => { calls += 1; return refused('desktop-token-expired', 401) },
      accessToken: () => token, rootGeneration: () => 1,
    })
    expect(await client.account()).toEqual({ state: 'refused', code: 'desktop-token-expired' })
    expect(calls).toBe(1)
    token = null
    expect(await client.account()).toEqual({ state: 'refused', code: 'cloud-signed-out' })
    expect(calls).toBe(1)
  })

  it('refuses a non-https base URL at construction', () => {
    expect(() => createCloudCommerceClient({
      baseUrl: 'http://staging.example.test', fetchImpl: async () => json({}), accessToken: () => 't', rootGeneration: () => 1,
    })).toThrow(/https/u)
  })

  it('passes every contract refusal code through unchanged, bound to its documented HTTP status', async () => {
    const entries = Object.entries(SERVER_REFUSAL_HTTP)
    expect(entries).toHaveLength(30)
    for (const [code, status] of entries) {
      const { client } = make(async () => refused(code, status))
      expect(await client.account(), code).toEqual({ state: 'refused', code })
    }
  })

  it('treats a refusal whose status disagrees with the contract table, or an unknown code, as invalid', async () => {
    const mismatched = make(async () => refused('desktop-token-expired', 403))
    expect(await mismatched.client.account()).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    const unknown = make(async () => refused('desktop-something-new', 403))
    expect(await unknown.client.account()).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    const proto = make(async () => refused('toString', 401))
    expect(await proto.client.account()).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    const extra = make(async () => json({ state: 'refused', code: 'desktop-bearer-required', message: 'x' }, 401))
    expect(await extra.client.account()).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it('names the website catch-all (route missing) instead of reading it as an auth failure', async () => {
    const catchAll = make(async () => json({ error: { code: 'AUTH_REQUIRED', message: '请先登录。' }, request_id: 'r' }, 401))
    expect(await catchAll.client.account()).toEqual({ state: 'refused', code: 'cloud-route-missing' })
    const html = make(async () => new Response('<html>502</html>', { status: 502 }))
    expect(await html.client.account()).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it('rejects malformed account envelopes instead of defaulting', async () => {
    const bad: unknown[] = [
      { state: 'read', account: { id: 2, displayName: 'A', email: 'a@b.c' } },
      { state: 'read', account: { id: '2', displayName: 'A' } },
      { state: 'read', account: { id: '2', displayName: 'A', email: 'a@b.c', extra: 1 } },
      { state: 'read', source: 'django-commerce', account: { id: '2', displayName: 'A', email: '' } },
      { account: { id: '2', displayName: 'A', email: '' } },
      { state: 'read' }, [], 'text',
    ]
    for (const body of bad) {
      expect(await make(async () => json(body)).client.account(), JSON.stringify(body))
        .toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    }
    const non200 = make(async () => json(ACCOUNT_OK, 201))
    expect(await non200.client.account()).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it('parses billing: fixed capabilities, string credits, subscription rows with Python ISO timestamps', async () => {
    const ok = make(async (url) => { expect(url).toBe(`${BASE}/api/desktop/billing`); return json({ ...BILLING_OK, subscriptions: [SUB] }) })
    const out = await ok.client.billing()
    expect(out.state).toBe('read')
    if (out.state !== 'read') return
    expect(out.data.capabilities).toEqual({ subscription: true, invoices: false, paymentMethods: false, refunds: false })
    expect(out.data.credits.available).toBe('0')
    expect(out.data.subscriptions[0]).toMatchObject({ id: '5', status: 'active', planCode: 'pro' })
  })

  it('rejects billing that opens invoice, payment-method or refund capabilities, or numeric credits', async () => {
    for (const caps of [{ ...CAPS, invoices: true }, { ...CAPS, payment_methods: true }, { ...CAPS, refunds: true }, { ...CAPS, subscription: false }]) {
      expect(await make(async () => json({ ...BILLING_OK, capabilities: caps })).client.billing())
        .toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    }
    expect(await make(async () => json({ ...BILLING_OK, credits: { ...BILLING_OK.credits, available: 0 } })).client.billing())
      .toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    expect(await make(async () => json({ ...BILLING_OK, currency: 'USD' })).client.billing())
      .toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    expect(await make(async () => json({ ...BILLING_OK, source: 'other' })).client.billing())
      .toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it('rejects subscription rows with an unknown status while ignoring additive keys', async () => {
    for (const row of [{ ...SUB, status: 'paused' }, { ...SUB, auto_renew: 'yes' }, { ...SUB, period_end: 'tomorrow' }]) {
      expect(await make(async () => json({ state: 'read', source: 'django-commerce', currency: 'CNY', items: [row] })).client.subscriptions())
        .toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    }
    const ok = await make(async () => json({ state: 'read', source: 'django-commerce', currency: 'CNY', items: [{ ...SUB, extra: 1 }], additive_env_flag: true })).client.subscriptions()
    expect(ok.state).toBe('read')
  })

  it('parses usage pages: offset only, 50 per page, next_offset = offset + 50 or null', async () => {
    let url = ''
    const { client } = make(async (u) => { url = u; return json(usagePage({ offset: 50, next_offset: 100 })) })
    const out = await client.usage(50)
    expect(url).toBe(`${BASE}/api/desktop/usage?offset=50`)
    expect(out).toMatchObject({ state: 'read', data: { accountId: '2', offset: 50, nextOffset: 100, total: 1 } })
  })

  it('rejects usage pages that break the paging or item contract', async () => {
    const bad: Array<[string, unknown]> = [
      ['offset echo differs', usagePage({ offset: 7 })],
      ['next_offset not offset+50', usagePage({ next_offset: 51 })],
      ['known kind without quantity', usagePage({ items: [{ ...USAGE_ITEM, quantity: null }] })],
      ['unknown kind with quantity', usagePage({ items: [{ ...USAGE_ITEM, kind: 'unknown' }] })],
      ['numeric quantity', usagePage({ items: [{ ...USAGE_ITEM, quantity: 3 }] })],
      ['bad kind', usagePage({ items: [{ ...USAGE_ITEM, kind: 'burn' }] })],
      ['bad source', usagePage({ items: [{ ...USAGE_ITEM, source: 'gift' }] })],
      ['51 items', usagePage({ items: Array.from({ length: 51 }, (_, i) => ({ ...USAGE_ITEM, id: String(i) })) })],
      ['non-iso time', usagePage({ items: [{ ...USAGE_ITEM, occurred_at: 'yesterday' }] })],
      ['negative total', usagePage({ total: -1 })],
    ]
    for (const [label, body] of bad) {
      expect(await make(async () => json(body)).client.usage(0), label).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    }
  })

  it('rejects invalid offsets without a request', async () => {
    let calls = 0
    const { client } = make(async () => { calls += 1; return json({}) })
    for (const bad of [-1, 1.5, Number.NaN, 1_000_000_000]) {
      expect(await client.usage(bad), String(bad)).toEqual({ state: 'refused', code: 'cloud-request-invalid' })
    }
    expect(calls).toBe(0)
  })

  it('parses paged orders: exact 11-key order, integer amount_minor, next_offset = offset + 50 or null', async () => {
    let url = ''
    const { client } = make(async (u) => { url = u; return json({ state: 'read', source: 'django-commerce', currency: 'CNY', account_id: '2', items: [ORDER], next_offset: 100 }) })
    const out = await client.orders(50)
    expect(url).toBe(`${BASE}/api/desktop/orders?offset=50`)
    expect(out).toMatchObject({ state: 'read', data: { accountId: '2', nextOffset: 100, items: [{ id: ORDER_ID, amountMinor: 9900, planCode: 'pro', seatQuantity: 1 }] } })
  })

  it('rejects orders with string or float amounts, missing keys, or a wrong currency while ignoring additive keys', async () => {
    const bad: Array<[string, unknown]> = [
      ['string amount', { ...ORDER, amount_minor: '9900' }],
      ['float amount', { ...ORDER, amount_minor: 99.5 }],
      ['negative amount', { ...ORDER, amount_minor: -1 }],
      ['unsafe integer', { ...ORDER, amount_minor: 2 ** 60 }],
      ['USD', { ...ORDER, currency: 'USD' }],
      ['missing seat_quantity', (() => { const { seat_quantity: _s, ...rest } = ORDER; return rest })()],
      ['bad created_at', { ...ORDER, created_at: 'x' }],
      ['string seat_quantity', { ...ORDER, seat_quantity: '1' }],
    ]
    for (const [label, order] of bad) {
      const env = { state: 'read', source: 'django-commerce', currency: 'CNY', account_id: '2', items: [order], next_offset: null }
      expect(await make(async () => json(env)).client.orders(0), label).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    }
    const additiveEnv = { state: 'read', source: 'django-commerce', currency: 'CNY', account_id: '2', items: [{ ...ORDER, extra: 1 }], next_offset: null, extra_top: 'ok' }
    expect((await make(async () => json(additiveEnv)).client.orders(0)).state).toBe('read')
    const wrongNext = { state: 'read', source: 'django-commerce', currency: 'CNY', account_id: '2', items: [ORDER], next_offset: 7 }
    expect(await make(async () => json(wrongNext)).client.orders(0)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it('parses order detail with integer payment amounts and string refund amounts', async () => {
    let url = ''
    const { client } = make(async (u) => { url = u; return json(DETAIL) })
    const out = await client.orderDetail(ORDER_ID)
    expect(url).toBe(`${BASE}/api/desktop/orders/${ORDER_ID}`)
    expect(out.state).toBe('read')
    if (out.state !== 'read') return
    expect(out.data.payments[0]).toMatchObject({ status: 'accepted', amountMinor: 9900 })
    expect(out.data.refunds[0]).toMatchObject({ amountMinor: '100', state: 'refunded' })
    expect(out.data.invoice).toEqual({ status: 'requested', updatedAt: '2026-12-08T10:00:00+00:00' })
  })

  it('rejects order detail that breaks the payment, refund, delivery or review contract while ignoring additive keys', async () => {
    const bad: Array<[string, Record<string, unknown>]> = [
      ['string payment amount', { payments: [{ ...DETAIL.payments[0], amount_minor: '9900' }] }],
      ['unknown payment status', { payments: [{ ...DETAIL.payments[0], status: 'ok' }] }],
      ['integer refund amount', { refunds: [{ ...DETAIL.refunds[0], amount_minor: 100 }] }],
      ['bad delivery', { delivery: { status: 'done' } }],
      ['review flag not boolean', { needs_review: 'no' }],
    ]
    for (const [label, patch] of bad) {
      expect(await make(async () => json({ ...DETAIL, ...patch })).client.orderDetail(ORDER_ID), label)
        .toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    }
    expect((await make(async () => json({ ...DETAIL, extra: 1 })).client.orderDetail(ORDER_ID)).state).toBe('read')
  })

  it('sends an order id only when it is a canonical lowercase UUID (else the website catch-all would answer)', async () => {
    let calls = 0
    const { client } = make(async () => { calls += 1; return json(DETAIL) })
    for (const bad of ['abc', ORDER_ID.toUpperCase(), `${ORDER_ID}/x`, `${ORDER_ID}?a=1`, '../account', '']) {
      expect(await client.orderDetail(bad), bad).toEqual({ state: 'refused', code: 'cloud-request-invalid' })
    }
    expect(calls).toBe(0)
    expect(await make(async () => refused('desktop-order-not-found', 404)).client.orderDetail(ORDER_ID))
      .toEqual({ state: 'refused', code: 'desktop-order-not-found' })
  })

  it('rejects orders offsets outside the contract without a request', async () => {
    let calls = 0
    const { client } = make(async () => { calls += 1; return json({}) })
    for (const bad of [-1, 2.5, Number.NaN, 1_000_000_000]) {
      expect(await client.orders(bad), String(bad)).toEqual({ state: 'refused', code: 'cloud-request-invalid' })
    }
    expect(calls).toBe(0)
  })

  it('drops a late response when the root generation changed mid-flight (no cross-subject leak)', async () => {
    let release: (r: Response) => void = () => undefined
    const gate = new Promise<Response>((resolve) => { release = resolve })
    const h = make(() => gate)
    const pending = h.client.account()
    h.bump()
    release(json(ACCOUNT_OK))
    expect(await pending).toEqual({ state: 'refused', code: 'cloud-generation-stale' })
  })

  it('enforces a response size cap and a timeout', async () => {
    const big = make(async () => new Response('x'.repeat(300_000), { status: 200 }))
    expect(await big.client.account()).toEqual({ state: 'refused', code: 'cloud-response-too-large' })
    const slow = createCloudCommerceClient({
      baseUrl: BASE, timeoutMs: 20,
      fetchImpl: (_url, init) => new Promise((_resolve, reject) => { init.signal?.addEventListener('abort', () => reject(new Error('aborted'))) }),
      accessToken: () => 't', rootGeneration: () => 1,
    })
    expect(await slow.account()).toEqual({ state: 'refused', code: 'cloud-unreachable' })
  })

  it('never leaks the token into refusals', async () => {
    const { client } = make(async () => { throw new Error('boom tok-secret') })
    expect(JSON.stringify(await client.account())).not.toContain('tok-secret')
  })

  it('normalizes https://store.sagegogo.com to https://sagegogo.com and allows unpackaged explicit-port loopback http', async () => {
    expect(resolveCloudCommerceBaseUrl({
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://store.sagegogo.com' },
    })).toEqual({ ok: true, baseUrl: 'https://sagegogo.com' })

    expect(resolveCloudCommerceBaseUrl({
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'http://127.0.0.1:18420' },
    })).toEqual({ ok: true, baseUrl: 'http://127.0.0.1:18420' })

    expect(resolveCloudCommerceBaseUrl({
      isPackaged: true,
      env: {},
      buildStampBaseUrl: 'http://127.0.0.1:18420',
    })).toEqual({ ok: false, code: 'cloud-base-url-invalid' })

    let seenUrl = ''
    const client = createCloudCommerceClient({
      baseUrl: 'https://store.sagegogo.com',
      fetchImpl: async (url) => { seenUrl = url; return json(ACCOUNT_OK) },
      accessToken: () => 'tok',
      rootGeneration: () => 1,
    })
    await client.account()
    expect(seenUrl).toBe('https://sagegogo.com/api/desktop/account')
  })

  it('injects X-Billing-Account on all 5 account-bound endpoints, parses account_context, and parses 429 Retry-After', async () => {
    const ACCT_UUID = '22222222-2222-4222-8222-000000000002'
    const seenHeaders: Array<{ url: string; billingHeader: string | undefined }> = []
    const client = createCloudCommerceClient({
      baseUrl: BASE,
      accessToken: () => 'tok-1',
      billingAccountId: () => ACCT_UUID,
      rootGeneration: () => 1,
      fetchImpl: async (url, init) => {
        const headers = init.headers as Record<string, string>
        seenHeaders.push({ url, billingHeader: headers['x-billing-account'] })
        if (url.endsWith('/account')) return json(ACCOUNT_OK)
        if (url.endsWith('/billing')) {
          return json({
            ...BILLING_OK,
            account_context: {
              account_id: ACCT_UUID,
              kind: 'business',
              tenant_id: ACCT_UUID,
              tenant_name: '领航贸易有限公司',
              role: 'billing_admin',
              additive_server_field: 'ignored',
            },
          })
        }
        if (url.endsWith('/subscriptions')) return json({ state: 'read', source: 'django-commerce', currency: 'CNY', items: [SUB] })
        if (url.includes('/usage')) return json(usagePage())
        if (url.endsWith('/orders?offset=0')) return json({ state: 'read', source: 'django-commerce', currency: 'CNY', account_id: ACCT_UUID, items: [ORDER], next_offset: null })
        return json(DETAIL)
      },
    })

    await client.account()
    const billingRes = await client.billing()
    await client.subscriptions()
    await client.usage(0)
    await client.orders(0)
    await client.orderDetail(ORDER_ID)

    expect(seenHeaders[0]?.billingHeader).toBeUndefined()
    for (const call of seenHeaders.slice(1)) {
      expect(call.billingHeader, call.url).toBe(ACCT_UUID)
    }
    expect(billingRes.state).toBe('read')
    if (billingRes.state === 'read') {
      expect(billingRes.data.accountContext).toEqual({
        accountId: ACCT_UUID,
        kind: 'enterprise',
        rawKind: 'business',
        tenantId: ACCT_UUID,
        tenantName: '领航贸易有限公司',
        role: 'admin',
        rawRole: 'billing_admin',
      })
    }

    const rateLimited = createCloudCommerceClient({
      baseUrl: BASE,
      accessToken: () => 'tok-1',
      billingAccountId: () => ACCT_UUID,
      rootGeneration: () => 1,
      fetchImpl: async () => new Response(
        JSON.stringify({ error: { code: 'PROVISIONING_RATE_LIMITED', message: '请求过于频繁' }, request_id: 'req-1' }),
        { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '45' } },
      ),
    })
    expect(await rateLimited.billing()).toEqual({
      state: 'refused',
      code: 'PROVISIONING_RATE_LIMITED',
      retryAfterSeconds: 45,
    })

    const generic429 = createCloudCommerceClient({
      baseUrl: BASE,
      accessToken: () => 'tok-1',
      rootGeneration: () => 1,
      fetchImpl: async () => new Response('Too Many Requests', { status: 429, headers: { 'retry-after': '12' } }),
    })
    expect(await generic429.billing()).toEqual({
      state: 'refused',
      code: 'cloud-rate-limited',
      retryAfterSeconds: 12,
    })
  })

  it('Wave V1 A13b: accepts not_offered renewal_setup, appeal_refund items, paginates up to 10 pages, and separates release/unfreeze', async () => {
    const subOk = await make(async () => json({
      state: 'read', source: 'django-commerce', currency: 'CNY',
      items: [{ ...SUB, renewal_setup: { status: 'not_offered', separate_authorization_required: true } }],
    })).client.subscriptions()
    expect(subOk).toMatchObject({ state: 'read', data: [{ renewalSetup: { status: 'not_offered', separateAuthorizationRequired: true } }] })

    const usageOk = await make(async () => json(usagePage({
      items: [{ ...USAGE_ITEM, kind: 'appeal_refund', reason: 'appeal_refund', source_key: 'store-appeal:A123', run_id: 'R123456789', appeal_number: 'A123' }],
    }))).client.usage(0)
    expect(usageOk).toMatchObject({
      state: 'read',
      data: { items: [{ kind: 'appeal_refund', reason: 'appeal_refund', sourceKey: 'store-appeal:A123', runId: 'R123456789', appealNumber: 'A123' }] },
    })

    const calls: number[] = []
    const paged = await readCloudUsageLedger(async (req) => {
      if (req.resource === 'billing') {
        return {
          state: 'read',
          data: {
            account: { id: 'acct-1', displayName: '林晓' },
            credits: { available: '500', reserved: '0', consumed: '100', expired: '0', frozen: '0', refunded: '0', batches: [], refundsAvailable: false },
            capabilities: { subscription: true, invoices: false, paymentMethods: false, refunds: false },
            subscriptions: [],
            syncedAt: '2026-12-26T00:00:00Z',
          },
        }
      }
      calls.push(req.offset)
      return {
        state: 'read',
        data: {
          accountId: 'acct-1',
          offset: req.offset,
          nextOffset: req.offset + 50,
          total: 600,
          items: req.offset === 0
            ? [
                { id: 'r1', kind: 'grant', quantity: '200', batchId: 'b1', source: 'purchased', orderId: null, reservationId: null, seatId: null, occurredAt: '2026-12-25T10:00:00Z' },
                { id: 'r2', kind: 'grant', quantity: '50', batchId: 'b2', source: 'purchased', orderId: 'ord-1', reservationId: null, seatId: null, occurredAt: '2026-12-25T10:01:00Z' },
                { id: 'r3', kind: 'appeal_refund', quantity: '100', batchId: 'b3', source: 'purchased', orderId: null, reservationId: null, seatId: null, occurredAt: '2026-12-25T10:02:00Z', appealNumber: 'A-99' },
                { id: 'u1', kind: 'unfreeze', quantity: '40', batchId: 'b4', source: 'subscription', orderId: null, reservationId: 'res-1', seatId: null, occurredAt: '2026-12-25T10:03:00Z' },
              ]
            : [],
        },
      }
    })
    expect(calls).toHaveLength(10)
    expect(paged.state).toBe('read')
    if (paged.state !== 'read') return
    expect(paged.data.summary.syncComplete).toBe(false)
    expect(paged.data.summary.refundedCredits).toBe(300)
    expect(paged.data.nextOffset).toBe(500)
    expect(paged.data.entries.map((e) => [e.entryId, e.kind, e.statusLabel, e.creditsDisplay])).toEqual([
      ['r1', 'refund', '已退回', '+200 credits'],
      ['r3', 'refund', '已退回', '+100 credits'],
      ['u1', 'release', '预留解冻', '解冻 40 credits'],
    ])
  })
})
