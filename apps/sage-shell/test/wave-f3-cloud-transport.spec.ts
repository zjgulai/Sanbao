import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createRootEligibility } from '../src/base/root-eligibility.js'
import type { SageAppServiceOptions } from '../src/main/app-service-options.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { createBillingAccountStore } from '../src/main/commerce/billing-account-store.js'
import { createCloudCommerceRunners } from '../src/main/commerce/cloud-commerce-runner.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { createStoreWorkflowCatalogStore } from '../src/main/commerce/store-catalog-and-signups.js'
import { ownerIdentityFromVault } from '../src/main/commerce/owner-envelope.js'

const PERSONAL_ID = '11111111-1111-4111-8111-000000000001'
const ENTERPRISE_ID = '22222222-2222-4222-8222-000000000002'
const ORDER_UUID = '3f2b8c1e-5d4a-4e9b-8a7c-1b2d3e4f5a6b'
const RUN_ID = 'R123456789'

function readBodyText(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

describe('Wave F3 Cloud Commerce & Store Transport E2E (real node:http loopback)', () => {
  let sageRoot = ''

  beforeEach(() => {
    sageRoot = mkdtempSync(join(tmpdir(), 'sage-f3-transport-'))
  })

  afterEach(() => {
    if (sageRoot !== '') rmSync(sageRoot, { recursive: true, force: true })
  })

  it('propagates X-Billing-Account, preserves 429 cached snapshot (null when uncached), auto-falls back disabled enterprise account, and syncs catalog/signups/lifecycle', async () => {
    let enterpriseActive = true
    let rateLimitBilling = false
    let failWorkflows = false
    const seenRequests: Array<{ method: string; url: string; billingAccount: string | undefined; body: unknown }> = []
    const serverSignups = new Map<string, { notify: boolean; created_at: string }>()

    const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      const rawBody = await readBodyText(req)
      const parsedBody = rawBody ? JSON.parse(rawBody) : undefined
      const url = req.url ?? '/'
      const billingHeader = typeof req.headers['x-billing-account'] === 'string' ? req.headers['x-billing-account'] : undefined
      seenRequests.push({ method: req.method ?? 'GET', url, billingAccount: billingHeader, body: parsedBody })

      const sendJson = (status: number, payload: unknown, extraHeaders: Record<string, string> = {}) => {
        res.writeHead(status, { 'content-type': 'application/json', ...extraHeaders })
        res.end(JSON.stringify(payload))
      }

      if (url === '/api/desktop/store/accounts') {
        const accounts = [
          { id: PERSONAL_ID, name: '林晓个人工作台', kind: 'personal', role: 'owner' },
          ...(enterpriseActive
            ? [{ id: ENTERPRISE_ID, name: '远航跨境企业组', kind: 'business', role: 'billing_admin' }]
            : []),
        ]
        return sendJson(200, { user: { id: 'u-1', display_name: '林晓' }, accounts })
      }

      if (url === '/api/desktop/billing') {
        if (rateLimitBilling) {
          return sendJson(
            429,
            { error: { code: 'PROVISIONING_RATE_LIMITED', message: '请求过于频繁' }, request_id: 'r-429' },
            { 'retry-after': '30' },
          )
        }
        if (!billingHeader) {
          return sendJson(400, { state: 'refused', code: 'ACCOUNT_CONTEXT_REQUIRED' })
        }
        if (billingHeader === ENTERPRISE_ID && !enterpriseActive) {
          return sendJson(403, { state: 'refused', code: 'ACCOUNT_MISMATCH' })
        }
        const isEnt = billingHeader === ENTERPRISE_ID
        return sendJson(200, {
          state: 'read',
          source: 'django-commerce',
          currency: 'CNY',
          account: { id: billingHeader, displayName: isEnt ? '远航跨境企业组' : '林晓个人工作台' },
          account_context: {
            account_id: billingHeader,
            kind: isEnt ? 'business' : 'personal',
            tenant_id: billingHeader,
            tenant_name: isEnt ? '远航跨境企业组' : '林晓个人工作台',
            role: isEnt ? 'billing_admin' : 'owner',
          },
          credits: {
            available: isEnt ? '4800' : '320',
            reserved: isEnt ? '200' : '0',
            consumed: isEnt ? '1200' : '80',
            expired: '0',
            frozen: '0',
            refunded: '0',
            batches: [],
            refunds_available: false,
          },
          capabilities: { subscription: true, invoices: false, payment_methods: false, refunds: false },
          subscriptions: [],
        })
      }

      if (url === '/api/desktop/store/workflows') {
        if (failWorkflows) return sendJson(503, { error: { code: 'DATABASE_UNAVAILABLE', message: 'unavailable' } })
        return sendJson(200, {
          authenticated: true,
          account_id: billingHeader ?? null,
          product_updates: true,
          items: [
            {
              slug: 'user-sentiment-analysis',
              status: 'listed',
              name_zh: '用户情绪分析',
              name_en: 'User sentiment analysis',
              runnable: true,
              unit_price: 200,
              trial_available: false,
              signup: null,
            },
            {
              slug: 'storyboard',
              status: 'preparing',
              name_zh: '商品分镜',
              name_en: 'Product storyboard',
              runnable: false,
              unit_price: 120,
              signup: serverSignups.get('storyboard') ?? null,
            },
          ],
        })
      }

      if (url === '/api/desktop/store/signups' && req.method === 'POST') {
        const body = parsedBody as { workflow: string; notify: boolean }
        const existing = serverSignups.get(body.workflow)
        if (existing !== undefined) {
          return sendJson(200, { workflow: body.workflow, ...existing, created: false })
        }
        const entry = { notify: body.notify, created_at: '2026-12-21T03:00:00Z' }
        serverSignups.set(body.workflow, entry)
        return sendJson(201, { workflow: body.workflow, ...entry, created: true })
      }

      if (url === `/api/desktop/store/runs/${RUN_ID}` && req.method === 'GET') {
        return sendJson(200, {
          run: {
            run_id: RUN_ID,
            workflow: 'content-review',
            workflow_name_zh: '工业级内容审核',
            state: 'delivered',
            sample_size: null,
            sample_tier: '',
            failure_code: '',
            charged: 40,
            refunded: 20,
            beta: false,
            appeal_deadline: '2026-12-24T00:00:00Z',
            finished_at: '2026-12-21T03:00:00Z',
            accepted_at: null,
            can_cancel: false,
            can_accept: false,
            can_appeal: false,
            deliverables: [],
            appeal: {
              number: 'A987654321',
              state: 'decided',
              units: ['1'],
              item: '误判违规',
              reason: '合规主图被误标',
              created_at: '2026-12-21T03:05:00Z',
              decisions: { '1': 'upheld' },
              decision_reason: '复核确认为误判，已退回额度',
              decided_at: '2026-12-21T03:30:00Z',
              refund_credits: 20,
            },
          },
        })
      }

      return sendJson(404, { error: { code: 'NOT_FOUND', message: 'not found' } })
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const address = server.address()
    const port = typeof address === 'object' && address !== null ? address.port : 0
    const baseUrl = `http://127.0.0.1:${String(port)}`

    try {
      let seq = 0
      const vault = createTokenVault({ mintSessionRef: () => `sess-${++seq}` })
      const loginCloud = () => vault.signIn(vault.beginPending()!, {
        accessToken: 'eyJhbGciOiJFUzI1NiJ9.eyJzY29wZSI6ImRlc2t0b3Auc3RvcmUifQ.sig',
        idToken: 'id-tok',
        displayName: '林晓',
        identityHandle: 'handle-1',
        issuer: 'https://auth.sagegogo.com',
        authenticatedAt: '2026-12-21T00:00:00Z',
        expiresAt: '2099-01-01T00:00:00Z',
        verifiedClaims: { issuer: 'https://auth.sagegogo.com', subject: 'subject-cloud-1', audience: [] },
      })
      const loginLocalByok = () => vault.signIn(vault.beginPending()!, {
        accessToken: '',
        idToken: '',
        displayName: 'Local',
        identityHandle: 'local-1',
        issuer: 'urn:sage:local-byok',
        authenticatedAt: '2026-12-21T00:00:00Z',
        expiresAt: '2099-01-01T00:00:00Z',
      })
      loginCloud()
      const resolveOwner = () => ownerIdentityFromVault(vault)

      const rootEligibility = createRootEligibility()
      rootEligibility.activate('root-1')
      const openExternal = vi.fn(async (_url: string) => {})
      const service = createCloudCommerceSessionService({
        isPackaged: false,
        env: {
          SAGE_CLOUD_COMMERCE_BASE_URL: baseUrl,
          SAGE_CLOUD_COMMERCE_WEBSITE_URL: 'https://store.sagegogo.com',
        },
        sageRoot,
        vault,
        identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
        rootEligibility,
        openExternal,
      })

      const dispatchRoute = async (query: string, method: 'GET' | 'POST', body?: unknown) => {
        const lease = vault.sessionLease()
        const runners = createCloudCommerceRunners({
          vault,
          rootEligibility,
          callerBinding: { correlation: 'f3:test', frameGeneration: 1, sessionRef: lease?.sessionRef ?? '' },
          framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }),
          cloudCommerceRead: service.read,
          cloudCommerceAction: service.action,
        } as unknown as SageAppServiceOptions)
        const providers = createUnavailableFirstService(null, runners)
        const response = await handleSageServiceRequest(
          new Request(`dsh-app://app/.sage/cloud-commerce${query}`, {
            method,
            headers: { 'content-type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          }),
          { callerBinding: { correlation: 'f3:test' }, providers },
        )
        return { status: response.status, json: (await response.json()) as Record<string, unknown> }
      }

      // 1) First-load workflows failure with NO cache -> empty-unreachable
      failWorkflows = true
      const emptyFail = await dispatchRoute('?resource=store-workflows', 'GET')
      expect(emptyFail.json).toEqual({
        state: 'refused',
        code: 'DATABASE_UNAVAILABLE',
        cacheState: 'empty-unreachable',
      })
      failWorkflows = false

      // 2) First-load 429 on uncached billing -> cachedSnapshot: null (NEVER fake '0')
      const acctSync1 = await dispatchRoute('?resource=billing-accounts', 'GET')
      expect(acctSync1.json).toMatchObject({
        state: 'read',
        data: {
          accountState: 'needs_initial_selection',
          needsInitialSelection: true,
        },
      })
      rateLimitBilling = true
      const uncached429 = await dispatchRoute('?resource=billing', 'GET')
      expect(uncached429.json).toEqual({
        state: 'refused',
        code: 'PROVISIONING_RATE_LIMITED',
        rateLimited: true,
        retryAfterSeconds: 30,
        cachedSnapshot: null,
      })
      rateLimitBilling = false

      // 3) Select enterprise billing account + confirmInitial -> persists 0600 and injects X-Billing-Account
      const selectEnt = await dispatchRoute('', 'POST', {
        action: 'billing-account-select',
        accountId: ENTERPRISE_ID,
        confirmInitial: true,
      })
      expect(selectEnt.json).toMatchObject({
        state: 'read',
        data: {
          activeBillingAccountId: ENTERPRISE_ID,
          initialAccountConfirmed: true,
          accountState: 'ready',
        },
      })
      const stateMode = statSync(join(sageRoot, 'commerce', 'billing-account-state.v1.json')).mode & 0o777
      expect(stateMode).toBe(0o600)

      const billingEnt = await dispatchRoute('?resource=billing', 'GET')
      expect(billingEnt.json).toMatchObject({
        state: 'read',
        data: {
          account: { id: ENTERPRISE_ID },
          accountContext: { kind: 'enterprise', rawKind: 'business', role: 'admin', rawRole: 'billing_admin' },
          credits: { available: '4800', reserved: '200', consumed: '1200' },
        },
      })

      // 4) Subsequent 429 preserves cached 4800 snapshot!
      rateLimitBilling = true
      const cached429 = await dispatchRoute('?resource=billing', 'GET')
      expect(cached429.json).toMatchObject({
        state: 'refused',
        code: 'PROVISIONING_RATE_LIMITED',
        rateLimited: true,
        retryAfterSeconds: 30,
        cachedSnapshot: {
          account: { id: ENTERPRISE_ID },
          credits: { available: '4800' },
        },
      })
      rateLimitBilling = false

      // 5) Enterprise account deactivated -> auto-falls back to personal account with fallbackNotice + dismiss
      enterpriseActive = false
      const fallbackBilling = await dispatchRoute('?resource=billing', 'GET')
      expect(fallbackBilling.json).toMatchObject({
        state: 'read',
        data: {
          account: { id: PERSONAL_ID },
          credits: { available: '320' },
        },
      })
      const reloadedStore = createBillingAccountStore({ sageRoot, resolveOwner })
      const projAfterFallback = reloadedStore.readProjection()
      expect(projAfterFallback).toMatchObject({
        activeBillingAccountId: PERSONAL_ID,
        accountState: 'fallback_personal',
        fallbackNotice: {
          previousAccountName: '远航跨境企业组',
        },
      })
      const dismissed = await dispatchRoute('', 'POST', { action: 'billing-account-dismiss-fallback' })
      expect(dismissed.json).toMatchObject({
        state: 'read',
        data: {
          activeBillingAccountId: PERSONAL_ID,
          accountState: 'ready',
          fallbackNotice: null,
        },
      })

      // 6) Offline / local-byok signup queues locally under its OWN owner; cloud reconnect must not read/flush it
      vault.signOut()
      loginLocalByok()
      const localOwner = ownerIdentityFromVault(vault)
      const localSignup = await dispatchRoute('', 'POST', {
        action: 'store-signup',
        workflow: 'product-storyboard',
        notify: true,
      })
      expect(localSignup.json).toMatchObject({
        state: 'read',
        data: {
          workflow: 'storyboard',
          uiSlug: 'product-storyboard',
          registered: true,
          syncState: 'queued_local',
          receiptText: '已记录需求（登录云端账号后自动同步）',
        },
      })

      // Re-login to cloud -> GET store-workflows caches live catalog but MUST NOT read or flush local-byok's queue
      vault.signOut()
      loginCloud()
      const liveWf = await dispatchRoute('?resource=store-workflows', 'GET')
      expect(liveWf.json).toMatchObject({
        state: 'read',
        data: {
          cacheState: 'live',
          items: [
            { slug: 'user-sentiment-analysis', uiSlug: 'user-sentiment-analysis', status: 'listed' },
            { slug: 'storyboard', uiSlug: 'product-storyboard', status: 'preparing', signup: null },
          ],
        },
      })
      expect(createStoreWorkflowCatalogStore({ sageRoot, resolveOwner }).readSignups()).toEqual([])
      expect(createStoreWorkflowCatalogStore({ sageRoot, resolveOwner: () => localOwner }).readSignups()[0]?.syncState).toBe('queued_local')

      // Network outage after cache -> stale cache returned
      failWorkflows = true
      const staleWf = await dispatchRoute('?resource=store-workflows', 'GET')
      expect(staleWf.json).toMatchObject({
        state: 'read',
        data: { cacheState: 'stale' },
      })
      failWorkflows = false

      // 7) Decided upheld appeal projects appeal_approved + store.sagegogo.com website section normalizes to sagegogo.com
      const decidedRun = await dispatchRoute(`?resource=store-run&runId=${RUN_ID}`, 'GET')
      expect(decidedRun.json).toMatchObject({
        state: 'read',
        data: {
          run_id: RUN_ID,
          refunded: 20,
          can_appeal: false,
          appeal_status: 'appeal_approved',
          appeal: { number: 'A987654321', refund_credits: 20 },
        },
      })

      const websiteOpened = await dispatchRoute('', 'POST', { action: 'open-website', section: 'enterprise-members' })
      expect(websiteOpened.json).toEqual({ state: 'opened' })
      expect(openExternal).toHaveBeenCalledWith('https://sagegogo.com/pages/profile.html#organization')
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})
