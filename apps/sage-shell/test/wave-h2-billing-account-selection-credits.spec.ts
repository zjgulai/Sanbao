import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createRootEligibility } from '../src/base/root-eligibility.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { createBillingAccountStore } from '../src/main/commerce/billing-account-store.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { ownerIdentityFromVault } from '../src/main/commerce/owner-envelope.js'

const ENTERPRISE = '12345678-1234-1234-1234-123456789abc'
const PERSONAL = '87654321-4321-4321-4321-cba987654321'
const BUSINESS = '22222222-2222-4222-8222-222222222222'
const RUN = 'R000000001'
const roots: string[] = []

function freshRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sage-h2-billing-'))
  roots.push(dir)
  return dir
}

function cloudBilling(accountId: string, available: string, kind: 'personal' | 'enterprise' = 'enterprise') {
  return {
    account: { id: accountId, displayName: '远航跨境企业组' },
    accountContext: {
      accountId,
      kind,
      rawKind: kind === 'enterprise' ? 'business' : 'personal',
      tenantId: accountId,
      tenantName: '远航跨境企业组',
      role: kind === 'enterprise' ? 'admin' as const : 'owner' as const,
      rawRole: kind === 'enterprise' ? 'billing_admin' as const : 'owner' as const,
    },
    credits: {
      available,
      reserved: '0',
      consumed: '0',
      expired: '0',
      frozen: '0',
      refunded: '0',
      batches: [],
      refundsAvailable: false as const,
    },
    capabilities: { subscription: true as const, invoices: false as const, paymentMethods: false as const, refunds: false as const },
    subscriptions: [],
  }
}

function wireBilling(accountId: string, available: string) {
  return {
    state: 'read',
    source: 'django-commerce',
    currency: 'CNY',
    account: { id: accountId, displayName: '远航跨境企业组' },
    account_context: {
      account_id: accountId,
      kind: 'business',
      tenant_id: accountId,
      tenant_name: '远航跨境企业组',
      role: 'billing_admin',
    },
    credits: {
      available,
      reserved: '0',
      consumed: '0',
      expired: '0',
      frozen: '0',
      refunded: '0',
      batches: [],
      refunds_available: false,
    },
    capabilities: { subscription: true, invoices: false, payment_methods: false, refunds: false },
    subscriptions: [],
  }
}

const runningRun = {
  run_id: RUN,
  workflow: 'user-sentiment-analysis',
  workflow_name_zh: '情绪分析',
  state: 'running',
  sample_size: null,
  sample_tier: null,
  failure_code: '',
  charged: 10,
  beta: false,
  appeal_deadline: null,
  finished_at: null,
  deliverables: [],
}

afterEach(() => {
  vi.restoreAllMocks()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('Wave H2 billing account selection and credits refresh (SANBAO-13/14)', () => {
  it('returns no active account before selecting among multiple active accounts, then honors the selected account regardless of kind', () => {
    const sageRoot = freshRoot()
    const store = createBillingAccountStore({ sageRoot })
    store.reconcileRemoteAccounts({
      accounts: [
        { id: PERSONAL, name: '我', kind: 'personal', role: 'owner', status: 'active' },
        { id: ENTERPRISE, name: '公司', kind: 'enterprise', role: 'owner', status: 'active' },
      ],
    })
    expect(store.activeAccountId()).toBeNull()
    expect(store.readProjection()?.needsInitialSelection).toBe(true)

    store.selectAccount({ accountId: ENTERPRISE, confirmInitial: true })
    expect(store.activeAccountId()).toBe(ENTERPRISE)
  })

  it('prefers an explicitly selected activeBillingAccountId even before initial confirmation, and fails closed when multiple active accounts remain after a refusal', () => {
    const sageRoot = freshRoot()
    const store = createBillingAccountStore({ sageRoot })
    store.reconcileRemoteAccounts({
      accounts: [
        { id: PERSONAL, name: '个人', kind: 'personal', role: 'owner', status: 'active' },
        { id: ENTERPRISE, name: '企业 A', kind: 'enterprise', role: 'owner', status: 'active' },
      ],
    })
    store.selectAccount({ accountId: ENTERPRISE, confirmInitial: false })
    expect(store.activeAccountId()).toBe(ENTERPRISE)

    const fallbackRoot = freshRoot()
    const multi = createBillingAccountStore({ sageRoot: fallbackRoot })
    multi.reconcileRemoteAccounts({
      accounts: [
        { id: PERSONAL, name: '个人', kind: 'personal', role: 'owner', status: 'active' },
        { id: ENTERPRISE, name: '企业 A', kind: 'enterprise', role: 'owner', status: 'active' },
        { id: BUSINESS, name: '企业 B', kind: 'enterprise', role: 'owner', status: 'active' },
      ],
    })
    multi.selectAccount({ accountId: ENTERPRISE, confirmInitial: true })
    const afterRefusal = multi.handleAccountRefusalFallback(ENTERPRISE, 'ACCOUNT_UNAVAILABLE')
    expect(afterRefusal?.activeBillingAccountId).not.toBe(ENTERPRISE)
    expect(afterRefusal?.accountState).toBe('needs_initial_selection')
    expect(multi.activeAccountId()).toBeNull()
  })

  it('allows refusal fallback to any active account without a personal-account hard lock and prefers a concurrently selected active account', () => {
    const sageRoot = freshRoot()
    const store = createBillingAccountStore({ sageRoot })
    store.reconcileRemoteAccounts({
      accounts: [
        { id: ENTERPRISE, name: '企业旧账户', kind: 'enterprise', role: 'owner', status: 'active' },
        { id: BUSINESS, name: '企业新账户', kind: 'enterprise', role: 'owner', status: 'active' },
      ],
    })
    store.selectAccount({ accountId: ENTERPRISE, confirmInitial: true })
    const fallback = store.handleAccountRefusalFallback(ENTERPRISE, 'ACCOUNT_UNAVAILABLE')
    expect(fallback).not.toBeNull()
    expect(fallback?.activeBillingAccountId).toBe(BUSINESS)
    expect(fallback?.accounts.find((entry) => entry.accountId === ENTERPRISE)?.status).toBe('disabled')
    expect(fallback?.fallbackNotice?.fallbackAccountName).toContain('企业新账户')
    expect(store.activeAccountId()).toBe(BUSINESS)

    const selectedRoot = freshRoot()
    const selected = createBillingAccountStore({ sageRoot: selectedRoot })
    selected.reconcileRemoteAccounts({
      accounts: [
        { id: ENTERPRISE, name: '企业', kind: 'enterprise', role: 'owner', status: 'active' },
        { id: PERSONAL, name: '个人', kind: 'personal', role: 'owner', status: 'active' },
      ],
    })
    selected.selectAccount({ accountId: PERSONAL, confirmInitial: true })
    const preferred = selected.handleAccountRefusalFallback(ENTERPRISE, 'ACCOUNT_MISMATCH')
    expect(preferred?.activeBillingAccountId).toBe(PERSONAL)
  })

  it('invalidates cached credits and clears stale availableCredits without touching a never-written root', () => {
    const untouched = freshRoot()
    createBillingAccountStore({ sageRoot: untouched }).invalidateSnapshot(null)
    expect(createBillingAccountStore({ sageRoot: untouched }).readProjection()).toBeNull()

    const sageRoot = freshRoot()
    const store = createBillingAccountStore({ sageRoot })
    store.reconcileRemoteAccounts({
      accounts: [{ id: ENTERPRISE, name: '企业', kind: 'enterprise', role: 'owner', status: 'active' }],
    })
    store.recordBillingSnapshot(cloudBilling(ENTERPRISE, '4800') as never)
    expect(store.readCachedBilling(ENTERPRISE)?.credits.available).toBe('4800')
    expect(store.readProjection()?.accounts[0]?.availableCredits).toBe(4800)

    store.invalidateSnapshot(ENTERPRISE)
    expect(store.readCachedBilling(ENTERPRISE)).toBeNull()
    expect(store.readProjection()?.accounts[0]?.availableCredits).toBeNull()
  })

  it.each([
    ['store-start', { action: 'store-start' as const, quoteId: 'AB12CD' }],
    ['store-cancel', { action: 'store-cancel' as const, runId: RUN }],
    ['store-accept', { action: 'store-accept' as const, runId: RUN }],
    ['store-appeal', { action: 'store-appeal' as const, runId: RUN, reason: '复核误判' }],
  ])('invalidates and refreshes the billing credits snapshot after successful %s', async (_name, action) => {
    const sageRoot = freshRoot()
    const vault = createTokenVault({ mintSessionRef: () => 'session-h2-billing' })
    vault.signIn(vault.beginPending()!, {
      accessToken: 'test-token',
      idToken: 'id-token',
      displayName: '测试用户',
      identityHandle: 'handle-h2',
      issuer: 'https://idp.example.test',
      authenticatedAt: '2026-01-01T00:00:00Z',
      expiresAt: '2099-01-01T00:00:00Z',
      verifiedClaims: { issuer: 'https://idp.example.test', subject: 'subject-h2', audience: [] },
    })
    const rootEligibility = createRootEligibility()
    rootEligibility.activate('root-h2')
    const resolveOwner = () => ownerIdentityFromVault(vault)
    let billingAvailable = '100'
    let billingCalls = 0
    const seen: string[] = []
    const service = createCloudCommerceSessionService({
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://api.example.test' },
      sageRoot,
      vault,
      rootEligibility,
      identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
      openExternal: async () => {},
      fetchImpl: async (url, init) => {
        const path = new URL(url).pathname
        seen.push(`${init.method ?? 'GET'} ${path}`)
        if (path === '/api/desktop/billing') {
          billingCalls += 1
          return Response.json(wireBilling(ENTERPRISE, billingAvailable))
        }
        if (path === '/api/desktop/store/runs' || path.endsWith(`/runs/${RUN}/cancel`) || path.endsWith(`/runs/${RUN}/accept`) || path.endsWith(`/runs/${RUN}/appeal`)) {
          return Response.json({ run: runningRun })
        }
        return Response.json({ state: 'refused', code: 'NOT_FOUND' }, { status: 404 })
      },
    })

    const selected = await (await service.action({ action: 'billing-account-select', accountId: ENTERPRISE, confirmInitial: true })).json()
    expect(selected).toMatchObject({ state: 'read', data: { activeBillingAccountId: ENTERPRISE } })
    const initialBilling = await (await service.read({ resource: 'billing' })).json()
    expect(initialBilling).toMatchObject({ state: 'read', data: { credits: { available: '100' } } })
    const callsBefore = billingCalls

    billingAvailable = '777'
    const result = await (await service.action(action)).json()
    expect(result.state).toBe('read')
    expect(billingCalls).toBe(callsBefore + 1)
    expect(seen.some((entry) => entry === 'GET /api/desktop/billing')).toBe(true)
    const cached = createBillingAccountStore({ sageRoot, resolveOwner }).readCachedBilling(ENTERPRISE)
    expect(cached?.credits.available).toBe('777')
  })

  it('keeps the successful store action result but leaves credits invalidated when the refresh fails', async () => {
    const sageRoot = freshRoot()
    const vault = createTokenVault({ mintSessionRef: () => 'session-h2-billing-fail' })
    vault.signIn(vault.beginPending()!, {
      accessToken: 'test-token',
      idToken: 'id-token',
      displayName: '测试用户',
      identityHandle: 'handle-h2',
      issuer: 'https://idp.example.test',
      authenticatedAt: '2026-01-01T00:00:00Z',
      expiresAt: '2099-01-01T00:00:00Z',
      verifiedClaims: { issuer: 'https://idp.example.test', subject: 'subject-h2', audience: [] },
    })
    const rootEligibility = createRootEligibility()
    rootEligibility.activate('root-h2')
    const resolveOwner = () => ownerIdentityFromVault(vault)
    let failBilling = false
    const service = createCloudCommerceSessionService({
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://api.example.test' },
      sageRoot,
      vault,
      rootEligibility,
      identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
      openExternal: async () => {},
      fetchImpl: async (url) => {
        const path = new URL(url).pathname
        if (path === '/api/desktop/billing') {
          return failBilling
            ? Response.json({ error: { code: 'DATABASE_UNAVAILABLE' } }, { status: 503 })
            : Response.json(wireBilling(ENTERPRISE, '100'))
        }
        if (path === '/api/desktop/store/runs') return Response.json({ run: runningRun })
        return Response.json({ state: 'refused', code: 'NOT_FOUND' }, { status: 404 })
      },
    })
    await service.action({ action: 'billing-account-select', accountId: ENTERPRISE, confirmInitial: true })
    await service.read({ resource: 'billing' })
    expect(createBillingAccountStore({ sageRoot, resolveOwner }).readCachedBilling(ENTERPRISE)?.credits.available).toBe('100')

    failBilling = true
    const result = await (await service.action({ action: 'store-start', quoteId: 'AB12CD' })).json()
    expect(result.state).toBe('read')
    const store = createBillingAccountStore({ sageRoot, resolveOwner })
    expect(store.readCachedBilling(ENTERPRISE)).toBeNull()
    expect(store.readProjection()?.accounts.find((entry) => entry.accountId === ENTERPRISE)?.availableCredits).toBeNull()
  })
})
