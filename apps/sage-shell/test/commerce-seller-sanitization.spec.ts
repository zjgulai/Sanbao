import { createServer, type Server } from 'node:http'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createRootEligibility } from '../src/base/root-eligibility.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { createBillingAccountStore } from '../src/main/commerce/billing-account-store.js'
import { computeCommerceOwnerKey, ownerIdentityFromVault } from '../src/main/commerce/owner-envelope.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'

const sensitive = '可见文本 /Users/alice/secret AGT-005 D04-05 A3'
const accountId = '550e8400-e29b-41d4-a716-446655440000'
const draftId = '550e8400-e29b-41d4-a716-446655440001'
const url = 'https://example.test/AGT-005?code=D04-05#A3'
const accounts = { accounts: [{ id: accountId, name: sensitive, display_name: sensitive, plan_label: sensitive, disabled_reason: sensitive, kind: 'personal', role: 'owner', status: 'active', available_credits: 123 }] }
const billing = {
  state: 'read', source: 'django-commerce', currency: 'CNY',
  account: { id: 'A3', displayName: sensitive },
  account_context: { account_id: accountId, kind: 'personal', tenant_id: accountId, tenant_name: sensitive, role: 'owner' },
  credits: { available: '123', reserved: '0', consumed: '0', expired: '0', frozen: '0', refunded: '0', batches: [], refunds_available: false },
  capabilities: { subscription: true, invoices: false, payment_methods: false, refunds: false }, subscriptions: [],
}
const catalog = { authenticated: true, account_id: accountId, product_updates: false, items: [{ slug: 'user-sentiment-analysis', status: 'listed', name_zh: sensitive, name_en: sensitive, runnable: true, unit_price: 200, signup: null }] }
const run = { run_id: 'R000000001', workflow: 'user-sentiment-analysis', workflow_name_zh: sensitive, state: 'running', sample_size: null, sample_tier: null, failure_code: 'AGT-005', charged: 0, beta: false, appeal_deadline: null, finished_at: null, deliverables: [] }

function expectSafe(text: string) {
  expect(text).toContain('可见文本')
  for (const token of ['/Users/alice/secret', 'AGT-005', 'D04-05', 'A3']) expect(text).not.toContain(token)
}

describe('seller-facing commerce projections over HTTP', () => {
  let server: Server
  let root: string
  let service: ReturnType<typeof createCloudCommerceSessionService>
  let vault: ReturnType<typeof createTokenVault>
  let status = 200
  const calls: string[] = []
  const requestBodies = new Map<string, unknown>()

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'sage-commerce-seller-'))
    status = 200
    calls.length = 0
    requestBodies.clear()
    server = createServer(async (request, response) => {
      const path = request.url ?? ''
      calls.push(`${request.method} ${path}`)
      const requestBytes: Buffer[] = []
      for await (const chunk of request) requestBytes.push(Buffer.from(chunk))
      if (requestBytes.length > 0) requestBodies.set(path, JSON.parse(Buffer.concat(requestBytes).toString('utf8')))
      response.setHeader('content-type', 'application/json')
      if (status !== 200 && (path === '/api/desktop/billing' || path === '/api/desktop/store/workflows')) {
        response.statusCode = status
        response.setHeader('retry-after', '5')
        response.end(JSON.stringify({ code: 'AGT-005', message: sensitive }))
        return
      }
      let body: unknown
      if (path === '/api/desktop/account') body = { state: 'read', account: { id: 'A3', displayName: sensitive, email: 'alice@example.test' } }
      else if (path === '/api/desktop/billing') body = billing
      else if (path === '/api/desktop/store/accounts') body = accounts
      else if (path === '/api/desktop/store/workflows') body = catalog
      else if (path === '/api/desktop/store/quotes') body = { quote: { quote_id: 'A3', workflow: 'user-sentiment-analysis', summary: sensitive, unit_price: 200, max_credits: 200, beta: false, blocked: null, confirm_url: url } }
      else if (path === '/api/desktop/store/runs?offset=0') body = { items: [run] }
      else if (path === '/api/desktop/store/runs/R000000001/cancel') body = { run }
      else if (path === '/api/desktop/store/runs/R000000001/accept') body = { run }
      else if (path === '/api/desktop/store/runs/R000000001/appeal') body = { run }
      else if (path === '/api/desktop/store/runs/R000000001/drafts') body = { drafts: [{ draft_id: draftId, insight_key: 'A3', expert_id: 'AGT-005', state: 'reviewed_ready', title: sensitive, can_copy: true }], handoffs: [{ key: 'A3', expert_id: 'AGT-005', expert_name: sensitive, label: sensitive, gated: false }] }
      else if (path === `/api/desktop/store/drafts/${draftId}/copy`) body = { draft: { draft_id: draftId, title: sensitive, body: sensitive, expert_id: 'AGT-005', state: 'reviewed_ready' } }
      else { response.statusCode = 404; body = {} }
      response.end(JSON.stringify(body))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('missing HTTP port')
    vault = createTokenVault({ mintSessionRef: () => 'session-1' })
    vault.signIn(vault.beginPending()!, { accessToken: 'test-token', idToken: 'test-id', displayName: null, identityHandle: 'identity', issuer: 'issuer', authenticatedAt: '2026-01-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z' })
    const rootEligibility = createRootEligibility()
    rootEligibility.activate('test-root')
    service = createCloudCommerceSessionService({
      isPackaged: false, env: { SAGE_CLOUD_COMMERCE_BASE_URL: `http://127.0.0.1:${address.port}` },
      vault, rootEligibility, identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
      openExternal: async () => {}, sageRoot: root,
    })
  })
  afterEach(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    rmSync(root, { recursive: true, force: true })
  })

  it('filters account display without changing identifiers', async () => {
    const result = await (await service.read({ resource: 'account' })).json()
    expect(result.state).toBe('read')
    expectSafe(result.data.displayName)
    expect(result.data).toMatchObject({ id: 'A3', email: 'alice@example.test' })
    expect(calls).toContain('GET /api/desktop/account')
  })

  it('filters account projection but persists the original account text', async () => {
    const result = await (await service.read({ resource: 'billing-accounts' })).json()
    expect(result.state).toBe('read')
    const account = result.data.accounts[0]
    for (const field of ['displayName', 'planLabel', 'disabledReason']) expectSafe(account[field])
    expect(account).toMatchObject({ accountId, availableCredits: 123, status: 'active' })
    const owner = ownerIdentityFromVault(vault)!
    const ownerKey = computeCommerceOwnerKey(owner)
    const disk = JSON.parse(readFileSync(join(root, 'commerce', 'billing-account-state.v1.json'), 'utf8'))
    const payload = disk.owners[ownerKey].payload
    expect(payload.accounts[0]).toMatchObject({ accountId, displayName: sensitive, planLabel: sensitive, disabledReason: sensitive })
    expectSafe(createBillingAccountStore({ sageRoot: root, resolveOwner: () => ownerIdentityFromVault(vault) }).readProjection()!.accounts[0]!.displayName)
  })

  it('filters live and rate-limited cached billing while storing original text', async () => {
    const result = await (await service.read({ resource: 'billing' })).json()
    expect(result.state).toBe('read')
    expectSafe(result.data.account.displayName)
    expectSafe(result.data.accountContext.tenantName)
    expect(result.data.account.id).toBe('A3')
    expect(result.data.accountContext.accountId).toBe(accountId)
    expect(result.data.credits.available).toBe('123')
    const ownerKey = computeCommerceOwnerKey(ownerIdentityFromVault(vault)!)
    const disk = JSON.parse(readFileSync(join(root, 'commerce', 'billing-account-state.v1.json'), 'utf8'))
    const payload = disk.owners[ownerKey].payload
    expect(payload.cachedBillingByAccountId[accountId].account.displayName).toBe(sensitive)
    expect(payload.cachedBillingByAccountId[accountId].accountContext.tenantName).toBe(sensitive)
    const cached = createBillingAccountStore({ sageRoot: root, resolveOwner: () => ownerIdentityFromVault(vault) }).readCachedBilling(accountId)!
    expectSafe(cached.account.displayName)
    expectSafe(cached.accountContext!.tenantName)
    status = 429
    const limited = await (await service.read({ resource: 'billing' })).json()
    expect(limited.state).toBe('refused')
    expect(limited.rateLimited).toBe(true)
    expectSafe(limited.cachedSnapshot.account.displayName)
    expectSafe(limited.cachedSnapshot.accountContext.tenantName)
    expect(limited.cachedSnapshot.account.id).toBe('A3')
  })

  it('filters live and stale catalog names without changing the cached source', async () => {
    const live = await (await service.read({ resource: 'store-workflows' })).json()
    expect(live.state).toBe('read')
    expect(live.data.cacheState).toBe('live')
    expectSafe(live.data.items[0].name_zh)
    expectSafe(live.data.items[0].name_en)
    expect(live.data.items[0]).toMatchObject({ slug: 'user-sentiment-analysis', unit_price: 200 })
    const ownerKey = computeCommerceOwnerKey(ownerIdentityFromVault(vault)!)
    const disk = JSON.parse(readFileSync(join(root, 'commerce', 'store-workflows-cache.v1.json'), 'utf8'))
    expect(disk.owners[ownerKey].payload.items[0]).toMatchObject({ name_zh: sensitive, name_en: sensitive })
    status = 503
    const stale = await (await service.read({ resource: 'store-workflows' })).json()
    expect(stale.data.cacheState).toBe('stale')
    expectSafe(stale.data.items[0].name_zh)
    expectSafe(stale.data.items[0].name_en)
  })

  it('filters run action projections while preserving appeal input and structure', async () => {
    const cancel = await (await service.action({ action: 'store-cancel', runId: 'R000000001' })).json()
    const accept = await (await service.action({ action: 'store-accept', runId: 'R000000001' })).json()
    const appealReason = `复核原文 ${sensitive}`
    const appeal = await (await service.action({
      action: 'store-appeal', runId: 'R000000001', reason: appealReason, item: 'D04-05', units: ['A3'],
    })).json()
    for (const result of [cancel, accept, appeal]) {
      expect(result.state).toBe('read')
      expectSafe(result.data.workflow_name_zh)
      expect(result.data).toMatchObject({ run_id: 'R000000001', failure_code: 'AGT-005' })
    }
    expect(requestBodies.get('/api/desktop/store/runs/R000000001/appeal')).toEqual({
      reason: appealReason, item: 'D04-05', units: ['A3'],
    })
  })

  it('filters quote, run and list titles but preserves codes, URLs and copy content', async () => {
    const quote = await (await service.action({ action: 'store-quote', productRef: 'amazon-ref', days: 90 })).json()
    expect(quote.state).toBe('read')
    expectSafe(quote.data.summary)
    expect(quote.data).toMatchObject({ quote_id: 'A3', confirm_url: url, unit_price: 200 })
    const runs = await (await service.read({ resource: 'store-runs' })).json()
    expect(runs.state).toBe('read')
    expectSafe(runs.data[0].workflow_name_zh)
    expect(runs.data[0]).toMatchObject({ run_id: 'R000000001', failure_code: 'AGT-005' })
    const drafts = await (await service.read({ resource: 'store-drafts', runId: 'R000000001' })).json()
    expect(drafts.state).toBe('read')
    expectSafe(drafts.data.drafts[0].title)
    expectSafe(drafts.data.handoffs[0].expert_name)
    expectSafe(drafts.data.handoffs[0].label)
    expect(drafts.data.drafts[0]).toMatchObject({ draft_id: draftId, expert_id: 'AGT-005', insight_key: 'A3' })
    const copied = await (await service.action({ action: 'store-draft-export', draftId, format: 'copy' })).json()
    expect(copied.state).toBe('read')
    expect(copied.data).toMatchObject({ title: sensitive, body: sensitive, expert_id: 'AGT-005' })
  })
})
