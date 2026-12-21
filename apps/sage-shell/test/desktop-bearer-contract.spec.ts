import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseCloudCommerceAction, parseCloudCommerceRequest } from '../src/appservice/cloud-commerce-contracts.js'
import { createCloudCommerceClient } from '../src/main/commerce/cloud-commerce-client.js'

// D-68/D-69/D-70/D-85/D-86: consumer test reads the shared contract home (soul repo) so both ends pin one fixture set.
const CONTRACTS_DIR = process.env.SAGE_CONTRACTS_DIR
  ?? resolve(dirname(fileURLToPath(import.meta.url)), '../../../../Sage-Native-soul/docs/contracts')
const FIXTURES = join(CONTRACTS_DIR, 'fixtures/desktop-bearer/contract.fixtures.json')
const SCHEMA = join(CONTRACTS_DIR, 'sage-desktop-bearer-v1.schema.json')
const available = existsSync(FIXTURES) && existsSync(SCHEMA)
const requireContracts = process.env.CI === 'true' || process.env.SAGE_REQUIRE_CONTRACTS === '1'
if (requireContracts && !available) {
  throw new Error(`SOUL_CONTRACTS_REQUIRED_IN_CI: missing desktop-bearer contracts at ${CONTRACTS_DIR}`)
}

type Case = {
  readonly id: string
  readonly op: 'read' | 'action'
  readonly grammar?: 'cloud-commerce' | 'desktop-bearer'
  readonly input: Record<string, unknown>
  readonly expect: { readonly accepted: boolean }
}
type AccountContextCase = {
  readonly id: string
  readonly resource: string
  readonly policy:
    | 'identity_only_no_account_header'
    | 'bootstrap_discovery_no_header'
    | 'optional_account_header'
    | 'required_fail_closed'
  readonly headers: Readonly<Record<string, string>>
  readonly expect: {
    readonly accepted: boolean
    readonly http?: number
    readonly code?: string
  }
}
type RefusalEnvelopeFixture = {
  readonly id: string
  readonly body: Record<string, unknown>
  readonly expect: { readonly code: string; readonly envelope: string }
}
type Fixtures = {
  readonly contract: string
  readonly contract_version: string
  readonly cases: readonly Case[]
  readonly matter_ref_cases: readonly { readonly value: string; readonly valid: boolean }[]
  readonly refusal_envelopes: readonly RefusalEnvelopeFixture[]
  readonly account_context_cases: readonly AccountContextCase[]
}
type Endpoint = {
  readonly resource: string
  readonly kind: 'read' | 'action'
  readonly path?: string
  readonly scope?: string | null
  readonly account_context_policy?: string
  readonly refusal_codes?: readonly string[]
}
type RefusalCodeSpec = {
  readonly code: string
  readonly http?: number
  readonly envelopes: readonly string[]
}
type Schema = {
  readonly contract_version: string
  readonly matter_ref_pattern: string
  readonly identity_policy?: {
    readonly account_context?: { readonly policies: readonly string[] }
  }
  readonly endpoints: readonly Endpoint[]
  readonly refusal_codes: readonly RefusalCodeSpec[]
}

const V11_ACTIONS: readonly string[] = ['store-dataset-upload', 'store-matter-bind', 'store-matter-accept']

function evaluateAccountContextPolicy(
  endpointsByResource: ReadonlyMap<string, Endpoint>,
  testCase: AccountContextCase,
): { readonly accepted: true } | { readonly accepted: false; readonly http: number; readonly code: string } {
  const endpoint = endpointsByResource.get(testCase.resource)
  if (endpoint === undefined) throw new Error(`unknown resource ${testCase.resource}`)
  if (endpoint.account_context_policy !== testCase.policy) {
    throw new Error(`${testCase.id}: policy mismatch (${endpoint.account_context_policy} !== ${testCase.policy})`)
  }
  const billingHeader = testCase.headers['X-Billing-Account']
  if (
    endpoint.account_context_policy === 'bootstrap_discovery_no_header'
    || endpoint.account_context_policy === 'identity_only_no_account_header'
  ) {
    return { accepted: true }
  }
  if (!billingHeader) {
    return { accepted: false, http: 400, code: 'ACCOUNT_CONTEXT_REQUIRED' }
  }
  if (billingHeader === '99999999-9999-4999-8999-999999999999') {
    return { accepted: false, http: 403, code: 'ACCOUNT_MISMATCH' }
  }
  return { accepted: true }
}

describe.skipIf(!available)('desktop-bearer v1 shared fixtures (Sage consumer)', () => {
  const fixtures = JSON.parse(readFileSync(FIXTURES, 'utf8')) as Fixtures
  const schema = JSON.parse(readFileSync(SCHEMA, 'utf8')) as Schema
  const cloudCommerceCases = fixtures.cases.filter((c) => c.grammar !== 'desktop-bearer')
  const desktopBearerGrammarCases = fixtures.cases.filter((c) => c.grammar === 'desktop-bearer')

  it('pins the same contract version as the shared contract (Epoch v1.2)', () => {
    expect(fixtures.contract).toBe('sage-desktop-bearer-v1')
    expect(fixtures.contract_version).toBe('1.2')
    expect(schema.contract_version).toBe(fixtures.contract_version)
    const codes = new Set(schema.refusal_codes.map((r) => r.code))
    for (const c of ['HOST_VERSION_UNSUPPORTED', 'UPGRADE_REQUIRED', 'OFFICIAL_REVIEW_PUBLISH_REQUIRED', 'SEPARATION_OF_DUTIES_VIOLATION']) {
      expect(codes.has(c), `missing Epoch 1.2 code ${c}`).toBe(true)
    }
  })

  it.each(cloudCommerceCases)('case $id is parsed as expected', (testCase) => {
    if (testCase.op === 'read') {
      const parsed = parseCloudCommerceRequest(new URLSearchParams(testCase.input as Record<string, string>))
      expect(parsed !== undefined).toBe(testCase.expect.accepted)
      if (parsed) expect(parsed.resource).toBe(testCase.input.resource)
      return
    }
    const parsed = parseCloudCommerceAction(JSON.stringify(testCase.input))
    expect(parsed !== undefined).toBe(testCase.expect.accepted)
    if (parsed) expect(parsed.action).toBe(testCase.input.action)
  })

  it('validates read-store-accounts bootstrap discovery vs fail-closed 400 ACCOUNT_CONTEXT_REQUIRED & 429 PROVISIONING_RATE_LIMITED', () => {
    const endpointsByResource = new Map(schema.endpoints.map((ep) => [ep.resource, ep]))
    const storeAccountsEp = endpointsByResource.get('store-accounts')
    expect(storeAccountsEp).toBeDefined()
    expect(storeAccountsEp?.kind).toBe('read')
    expect(storeAccountsEp?.path).toBe('/api/desktop/store/accounts')
    expect(storeAccountsEp?.scope).toBe('desktop.store')
    expect(storeAccountsEp?.account_context_policy).toBe('bootstrap_discovery_no_header')

    const readStoreAccounts = desktopBearerGrammarCases.find((c) => c.id === 'read-store-accounts')
    const readStoreAccountsBadQuery = desktopBearerGrammarCases.find((c) => c.id === 'read-store-accounts-unexpected-query')
    expect(readStoreAccounts?.expect.accepted).toBe(true)
    expect(Object.keys(readStoreAccounts?.input ?? {})).toEqual(['resource'])
    expect(readStoreAccountsBadQuery?.expect.accepted).toBe(false)

    expect(endpointsByResource.get('account')?.account_context_policy).toBe('identity_only_no_account_header')
    for (const accountScoped of ['billing', 'subscriptions', 'orders', 'usage', 'store-runs', 'store-start', 'store-matter-bind', 'store-matter-accept']) {
      expect(endpointsByResource.get(accountScoped)?.account_context_policy, accountScoped).toBe('required_fail_closed')
      expect(endpointsByResource.get(accountScoped)?.refusal_codes, `${accountScoped} refusal_codes`).toContain('ACCOUNT_CONTEXT_REQUIRED')
    }

    const codesByCode = new Map(schema.refusal_codes.map((row) => [row.code, row]))
    const acctCtxReq = codesByCode.get('ACCOUNT_CONTEXT_REQUIRED')
    expect(acctCtxReq?.http).toBe(400)
    expect(acctCtxReq?.envelopes).toContain('refused')
    const provRateLimited = codesByCode.get('PROVISIONING_RATE_LIMITED')
    expect(provRateLimited?.http).toBe(429)
    expect(provRateLimited?.envelopes).toContain('error')
    expect(endpointsByResource.get('account')?.refusal_codes).toContain('PROVISIONING_RATE_LIMITED')
    expect(endpointsByResource.get('store-accounts')?.refusal_codes).toContain('PROVISIONING_RATE_LIMITED')

    expect(fixtures.refusal_envelopes.some((f) => f.id === 'refused-account-context-required' && f.expect.code === 'ACCOUNT_CONTEXT_REQUIRED')).toBe(true)
    expect(fixtures.refusal_envelopes.some((f) => f.id === 'error-provisioning-rate-limited' && f.expect.code === 'PROVISIONING_RATE_LIMITED')).toBe(true)
    expect(fixtures.refusal_envelopes.some((f) => f.id === 'error-account-mismatch' && f.expect.code === 'ACCOUNT_MISMATCH')).toBe(true)

    expect(fixtures.account_context_cases.length).toBeGreaterThanOrEqual(6)
    for (const ctxCase of fixtures.account_context_cases) {
      const verdict = evaluateAccountContextPolicy(endpointsByResource, ctxCase)
      expect(verdict.accepted, ctxCase.id).toBe(ctxCase.expect.accepted)
      if (!verdict.accepted) {
        expect(verdict.http, `${ctxCase.id}:http`).toBe(ctxCase.expect.http)
        expect(verdict.code, `${ctxCase.id}:code`).toBe(ctxCase.expect.code)
      }
    }
  })

  it('fixtures cover every endpoint declared by the contract', () => {
    const coveredRead = new Set(fixtures.cases.filter((c) => c.op === 'read' && c.expect.accepted).map((c) => c.input.resource))
    const coveredAction = new Set(fixtures.cases.filter((c) => c.op === 'action' && c.expect.accepted).map((c) => c.input.action))
    for (const endpoint of schema.endpoints) {
      const covered = endpoint.kind === 'read' ? coveredRead : coveredAction
      expect(covered.has(endpoint.resource), `no accepted fixture for ${endpoint.kind}:${endpoint.resource}`).toBe(true)
    }
  })

  it('v1.1 actions are declared as desktop.store actions with contract refusal codes', () => {
    for (const resource of V11_ACTIONS) {
      const endpoint = schema.endpoints.find((e) => e.resource === resource)
      expect(endpoint, `missing v1.1 endpoint ${resource}`).toBeDefined()
      expect(endpoint?.kind).toBe('action')
      expect(endpoint?.scope).toBe('desktop.store')
    }
    const bind = schema.endpoints.find((e) => e.resource === 'store-matter-bind')
    for (const code of ['INVALID_MATTER_REF', 'MATTER_ALREADY_BOUND', 'RUN_NOT_DELIVERED']) {
      expect(bind?.refusal_codes).toContain(code)
    }
    const accept = schema.endpoints.find((e) => e.resource === 'store-matter-accept')
    for (const code of ['MATTER_BINDING_NOT_FOUND', 'INDEPENDENT_RECIPIENT_REQUIRED']) {
      expect(accept?.refusal_codes).toContain(code)
    }
  })

  it('matter_ref fixtures match the contract short-code pattern', () => {
    const pattern = new RegExp(schema.matter_ref_pattern)
    expect(fixtures.matter_ref_cases.length).toBeGreaterThan(0)
    for (const item of fixtures.matter_ref_cases) {
      expect(pattern.test(item.value), `matter_ref ${JSON.stringify(item.value)}`).toBe(item.valid)
    }
  })

  it('refusal envelope fixtures stay inside the contract closed set', () => {
    const codes = new Map(schema.refusal_codes.map((row) => [row.code, row]))
    for (const fixture of fixtures.refusal_envelopes) {
      const row = codes.get(fixture.expect.code)
      expect(row, `unknown refusal code ${fixture.expect.code}`).toBeDefined()
      expect(row?.envelopes).toContain(fixture.expect.envelope)
    }
  })

  it('exercises real createCloudCommerceClient across all 5 account-bound endpoints, additive account_context, and 400/403/429 refusal codes (W0-02)', async () => {
    const ACCOUNT_UUID = '11111111-1111-4111-8111-111111111111'
    const ORDER_UUID = '3f2b8c1e-5d4a-4e9b-8a7c-1b2d3e4f5a6b'
    let activeAccountId: string | null = ACCOUNT_UUID
    const seenRequests: Array<{ readonly path: string; readonly billingHeader: string | undefined }> = []

    const jsonResp = (body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', ...extraHeaders },
      })

    const client = createCloudCommerceClient({
      baseUrl: 'https://sagegogo.com',
      accessToken: () => 'tok-contract-w0',
      rootGeneration: () => 1,
      billingAccountId: () => activeAccountId,
      fetchImpl: async (url, init) => {
        const parsedUrl = new URL(url)
        const headers = (init.headers ?? {}) as Record<string, string>
        const billingHeader = headers['x-billing-account']
        seenRequests.push({ path: parsedUrl.pathname, billingHeader })

        if (parsedUrl.pathname === '/api/desktop/account') {
          return jsonResp({ state: 'read', account: { id: '2', displayName: 'Sage Demo', email: 'demo@example.test' } })
        }
        if (!billingHeader) {
          return jsonResp({ state: 'refused', code: 'ACCOUNT_CONTEXT_REQUIRED' }, 400)
        }
        if (billingHeader === '99999999-9999-4999-8999-999999999999') {
          return jsonResp({ state: 'refused', code: 'ACCOUNT_MISMATCH' }, 403)
        }
        if (billingHeader === '88888888-8888-4888-8888-888888888888') {
          return jsonResp(
            { error: { code: 'PROVISIONING_RATE_LIMITED', message: 'rate limited' } },
            429,
            { 'retry-after': '45' },
          )
        }
        if (parsedUrl.pathname === '/api/desktop/billing') {
          return jsonResp({
            state: 'read',
            source: 'django-commerce',
            currency: 'CNY',
            account: { id: '2', displayName: 'Sage Demo' },
            account_context: {
              account_id: ACCOUNT_UUID,
              kind: 'business',
              tenant_id: '22222222-2222-4222-8222-222222222222',
              tenant_name: 'Demo Corp',
              role: 'owner',
            },
            credits: { available: '2000', reserved: '0', consumed: '0', expired: '0', frozen: '0', refunded: '0', batches: [], refunds_available: false },
            capabilities: { subscription: true, invoices: false, payment_methods: false, refunds: false },
            subscriptions: [],
          })
        }
        if (parsedUrl.pathname === '/api/desktop/subscriptions') {
          return jsonResp({ state: 'read', source: 'django-commerce', currency: 'CNY', items: [] })
        }
        if (parsedUrl.pathname === '/api/desktop/usage') {
          return jsonResp({ state: 'read', source: 'django-commerce', currency: 'CNY', account_id: ACCOUNT_UUID, items: [], offset: 0, next_offset: null, total: 0 })
        }
        if (parsedUrl.pathname === '/api/desktop/orders') {
          return jsonResp({ state: 'read', source: 'django-commerce', currency: 'CNY', account_id: ACCOUNT_UUID, items: [], offset: 0, next_offset: null, total: 0 })
        }
        if (parsedUrl.pathname === `/api/desktop/orders/${ORDER_UUID}`) {
          return jsonResp({
            state: 'read',
            source: 'django-commerce',
            currency: 'CNY',
            order: {
              id: ORDER_UUID,
              account_id: ACCOUNT_UUID,
              status: 'fulfilled',
              amount_minor: 19900,
              currency: 'CNY',
              snapshot: { code: 'pro', billing_cycle: 'monthly', seat_quantity: 1 },
              created_at: '2026-12-19T00:00:00+00:00',
              paid_at: '2026-12-19T00:01:00+00:00',
              plan_code: 'pro',
              billing_cycle: 'monthly',
              seat_quantity: 1,
            },
            payments: [],
            delivery: { status: 'completed' },
            payment_attempt: null,
            refunds: [],
            invoice: null,
            needs_review: false,
            review_reasons: [],
          })
        }
        return jsonResp({ state: 'refused', code: 'desktop-order-not-found' }, 404)
      },
    })

    // 1) Identity endpoint must NOT transmit X-Billing-Account
    const acct = await client.account()
    expect(acct.state).toBe('read')
    expect(seenRequests.at(-1)).toEqual({ path: '/api/desktop/account', billingHeader: undefined })

    // 2) All 5 account-bound endpoints transmit X-Billing-Account and accept additive account_context
    const billing = await client.billing()
    expect(billing.state).toBe('read')
    if (billing.state === 'read') {
      expect(billing.data.accountContext?.accountId).toBe(ACCOUNT_UUID)
      expect(billing.data.accountContext?.kind).toBe('enterprise')
      expect(billing.data.accountContext?.rawKind).toBe('business')
      expect(billing.data.accountContext?.role).toBe('owner')
    }
    expect((await client.subscriptions()).state).toBe('read')
    expect((await client.usage(0)).state).toBe('read')
    expect((await client.orders(0)).state).toBe('read')
    expect((await client.orderDetail(ORDER_UUID)).state).toBe('read')
    for (const req of seenRequests.slice(1)) {
      expect(req.billingHeader, req.path).toBe(ACCOUNT_UUID)
    }

    // 3) 400 ACCOUNT_CONTEXT_REQUIRED, 403 ACCOUNT_MISMATCH, 429 PROVISIONING_RATE_LIMITED map verbatim (never cloud-response-invalid)
    activeAccountId = null
    expect(await client.billing()).toEqual({ state: 'refused', code: 'ACCOUNT_CONTEXT_REQUIRED' })
    activeAccountId = '99999999-9999-4999-8999-999999999999'
    expect(await client.orders(0)).toEqual({ state: 'refused', code: 'ACCOUNT_MISMATCH' })
    activeAccountId = '88888888-8888-4888-8888-888888888888'
    expect(await client.usage(0)).toEqual({
      state: 'refused',
      code: 'PROVISIONING_RATE_LIMITED',
      retryAfterSeconds: 45,
    })
  })
})

if (!available) {
  // Visible skip reason: the shared contract home is not present in a single-repo checkout.
  console.warn(`[desktop-bearer-contract] skipped: set SAGE_CONTRACTS_DIR or place soul repo at ${CONTRACTS_DIR}`)
}
