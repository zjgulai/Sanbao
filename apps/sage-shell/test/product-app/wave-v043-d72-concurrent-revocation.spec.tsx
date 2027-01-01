/** @vitest-environment jsdom */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createRootEligibility } from '../../src/base/root-eligibility.js'
import type { BillingAccountProjection } from '../../src/domain/billing-account-state.js'
import type { SageAppServiceOptions } from '../../src/main/app-service-options.js'
import { createTokenVault } from '../../src/main/authority/token-vault.js'
import { createBillingAccountStore } from '../../src/main/commerce/billing-account-store.js'
import { createCloudCommerceRunners } from '../../src/main/commerce/cloud-commerce-runner.js'
import { createCloudCommerceSessionService } from '../../src/main/commerce/cloud-commerce-session-service.js'
import { ownerIdentityFromVault } from '../../src/main/commerce/owner-envelope.js'
import type { DesktopBootstrapRead, DesktopCloudBillingSnapshot } from '../../src/product/app/desktop/client/client.js'
import { CloudAccountSection } from '../../src/product/app/desktop/settings/cloud-account-section.js'
import type { DevicePreferencesController } from '../../src/product/app/desktop/settings/device-preferences.js'
import { ProfilePane } from '../../src/product/app/desktop/settings/settings-profile-pane.js'
import { ACCOUNT_MENU_REFRESH_THROTTLE_MS, AccountEntry } from '../../src/product/app/desktop/ui/sidebar-account-entry.js'
import {
  CLOUD_AUTH_INVALIDATED_EVENT,
  useDesktopAccountAndLock,
} from '../../src/product/app/desktop/ui/use-desktop-account-and-lock.js'

const ACCOUNT_UUID = '11111111-1111-4111-8111-000000000403'
const REVOKED_TEXT_PREFIX = '当前登录已在其他设备撤销，请重新登录 Sage 账号'
const FORBIDDEN_DOWNGRADE_TOKENS = [
  'cloud-generation-stale',
  'cloud-session-stale',
  'cloud-unreachable',
  'token_expired',
] as const

const roots: Root[] = []
const hosts: HTMLDivElement[] = []
const tempDirs: string[] = []
const originalAct = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
const noop = () => undefined
const noopAsync = async () => undefined
const unavailablePrefs = { kind: 'unavailable' as const, code: null }
const inertPrefs: DevicePreferencesController = {
  snapshot: () => ({ read: unavailablePrefs, saving: false, lastSave: 'idle' }),
  subscribe: () => noop,
  refresh: async () => unavailablePrefs,
  save: async () => ({ outcome: 'refused', read: unavailablePrefs }),
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function mountNode(node: ReactNode) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => { root.render(node) })
  roots.push(root)
  hosts.push(container)
  return {
    container,
    rerender: async (next: ReactNode) => { await act(async () => { root.render(next) }) },
  }
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  await act(async () => {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve()
  })
}

function makeTempRoot(prefix = 'sage-v043-d72-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function makeSeededSession(options: {
  readonly fetchImpl: (url: string, init: RequestInit) => Promise<Response>
  readonly invalidationMode?: 'rotate' | 'invalidate'
  readonly sessionRef?: string
}) {
  const sageRoot = makeTempRoot()
  let nextRefIndex = 1
  const vault = createTokenVault({
    mintSessionRef: () => options.sessionRef ?? `sess-v043-${String(nextRefIndex++)}`,
  })
  const signInFresh = (suffix = '1') => {
    vault.signIn(vault.beginPending()!, {
      accessToken: `access-v043-${suffix}`,
      idToken: `id-jwt-v043-${suffix}`,
      displayName: '测试商家',
      identityHandle: 'seller-v043',
      issuer: 'https://auth.sagegogo.com/oidc',
      authenticatedAt: '2027-01-01T00:00:00Z',
      expiresAt: '2099-01-01T00:00:00Z',
    })
  }
  signInFresh('1')

  const rootEligibility = createRootEligibility()
  rootEligibility.activate('root-v043-initial')
  const billingStore = createBillingAccountStore({
    sageRoot,
    resolveOwner: () => ownerIdentityFromVault(vault),
  })
  billingStore.reconcileRemoteAccounts({
    accounts: [{
      id: ACCOUNT_UUID,
      name: '个人主力账户',
      kind: 'personal',
      role: 'owner',
      status: 'active',
      availableCredits: 500,
      cycleQuotaCredits: 1000,
    }],
  })

  const invalidated = vi.fn(() => {
    service.cancelPending()
    if (options.invalidationMode === 'invalidate') rootEligibility.invalidate()
    else rootEligibility.activate('root-v043-rotated')
  })

  const service = createCloudCommerceSessionService({
    isPackaged: false,
    env: {
      SAGE_CLOUD_COMMERCE_BASE_URL: 'https://api.example.test',
      SAGE_CLOUD_COMMERCE_WEBSITE_URL: 'https://web.example.test',
    },
    sageRoot,
    vault,
    rootEligibility,
    identitySessions: { ensureFresh: vi.fn(async () => ({ state: 'fresh' as const })) },
    openExternal: vi.fn(noopAsync),
    fetchImpl: options.fetchImpl,
    billingAccountStore: billingStore,
    onCloudSessionInvalidated: invalidated,
  })

  const createRunner = (correlation: string) => createCloudCommerceRunners({
    vault,
    rootEligibility,
    callerBinding: {
      correlation,
      frameGeneration: 1,
      sessionRef: vault.sessionLease()!.sessionRef,
    },
    framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }),
    cloudCommerceRead: service.read,
    cloudCommerceAction: service.action,
  } as unknown as SageAppServiceOptions)

  return { sageRoot, vault, rootEligibility, billingStore, service, invalidated, createRunner, signInFresh }
}

const HEALTHY_BILLING_WIRE = {
  state: 'read',
  source: 'django-commerce',
  currency: 'CNY',
  account: { id: ACCOUNT_UUID, displayName: '个人主力账户' },
  credits: {
    available: '500',
    reserved: '0',
    consumed: '120',
    expired: '0',
    frozen: '0',
    refunded: '0',
    batches: [],
    refunds_available: false,
  },
  capabilities: { subscription: true, invoices: false, payment_methods: false, refunds: false },
  subscriptions: [],
}

const HEALTHY_ACCOUNTS_WIRE = {
  accounts: [{
    id: ACCOUNT_UUID,
    name: '个人主力账户',
    kind: 'personal',
    role: 'owner',
    status: 'active',
    availableCredits: 500,
    cycleQuotaCredits: 1000,
  }],
}

const HEALTHY_ACCOUNT_WIRE = {
  state: 'read',
  account: { id: 'u-v043', displayName: '测试商家', email: 'seller@example.invalid' },
}

const STATIC_PROJECTION: BillingAccountProjection = {
  accounts: [{
    accountId: ACCOUNT_UUID,
    kind: 'personal',
    displayName: '个人主力账户',
    planLabel: 'Pro 个人版',
    role: 'owner',
    availableCredits: 500,
    cycleQuotaCredits: 1000,
    status: 'active',
  }],
  activeBillingAccountId: ACCOUNT_UUID,
  initialAccountConfirmed: true,
  accountState: 'ready',
  needsInitialSelection: false,
  fallbackNotice: null,
  syncState: 'ok',
  lastSyncedAt: '2027-01-01T00:00:00Z',
  activeQuoteBlock: null,
  initialModal: 'none',
}

const STATIC_BILLING: DesktopCloudBillingSnapshot = {
  accountId: ACCOUNT_UUID,
  displayName: '个人主力账户',
  accountContext: {
    accountId: ACCOUNT_UUID,
    kind: 'personal',
    rawKind: 'personal',
    tenantId: null,
    tenantName: '个人主力账户',
    role: 'owner',
    rawRole: 'owner',
  },
  credits: {
    available: '500',
    reserved: '0',
    consumed: '120',
    expired: '0',
    frozen: '0',
    refunded: '0',
    batchCount: 1,
    sharedPoolQuota: '1000',
    sharedPoolUsed: '120',
  },
  subscriptions: [],
  planLabel: 'Pro 个人版',
  accountStatus: 'active',
  syncedAt: '2027-01-01T00:00:00Z',
}

const SIGNED_IN_BOOTSTRAP: DesktopBootstrapRead = {
  kind: 'read',
  state: {
    auth: 'signed-in',
    runtime: 'ready',
    displayName: '测试商家',
    identityFailure: null,
  } as unknown as Extract<DesktopBootstrapRead, { readonly kind: 'read' }>['state'],
}

const SIGNED_OUT_BOOTSTRAP: DesktopBootstrapRead = {
  kind: 'read',
  state: {
    auth: 'signed-out',
    runtime: 'ready',
    displayName: null,
    identityFailure: null,
  } as unknown as Extract<DesktopBootstrapRead, { readonly kind: 'read' }>['state'],
}

function makeAbortError(): Error {
  const err = new Error('The operation was aborted.')
  err.name = 'AbortError'
  return err
}

function countByPath(calls: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const path of calls) out[path] = (out[path] ?? 0) + 1
  return out
}

function assertNoForbiddenDowngrade(payload: unknown): void {
  const serialized = JSON.stringify(payload)
  for (const token of FORBIDDEN_DOWNGRADE_TOKENS) {
    expect(serialized, `unexpected downgrade token: ${token}`).not.toContain(token)
  }
}

function createDeferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  while (roots.length > 0) act(() => { roots.pop()!.unmount() })
  while (hosts.length > 0) hosts.pop()!.remove()
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
  vi.unstubAllGlobals()
  vi.useRealTimers()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = originalAct
})

describe('Wave v0.4.3-Prep (ADR-0739): D-72 concurrent revocation & #sage-account-menu sync', () => {
  it('1a. converges 3 concurrent cloud requests on abort-on-signal AbortError to desktop-token-revoked with zero retry', async () => {
    const calls: string[] = []
    let releaseRevocation!: () => void
    const revocationGate = new Promise<void>((resolve) => { releaseRevocation = resolve })

    const fetchImpl = vi.fn(async (url: string, init: RequestInit): Promise<Response> => {
      const path = new URL(url).pathname
      calls.push(path)
      if (path === '/api/desktop/store/accounts') {
        await revocationGate
        return json({ state: 'refused', code: 'desktop-token-revoked' }, 401)
      }
      return new Promise<Response>((_resolve, reject) => {
        const signal = init.signal
        if (signal?.aborted) {
          reject(makeAbortError())
          return
        }
        signal?.addEventListener('abort', () => reject(makeAbortError()), { once: true })
      })
    })

    const ctx = makeSeededSession({ fetchImpl, invalidationMode: 'rotate' })
    const runnerAccount = ctx.createRunner('corr-account')
    const runnerBillingAccounts = ctx.createRunner('corr-billing-accounts')
    const runnerBilling = ctx.createRunner('corr-billing')

    const pending = Promise.all([
      runnerAccount.cloudCommerceRead({ resource: 'account' }),
      runnerBillingAccounts.cloudCommerceRead({ resource: 'billing-accounts' }),
      runnerBilling.cloudCommerceRead({ resource: 'billing' }),
    ])

    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    releaseRevocation()

    const [accountRes, billingAccountsRes, billingRes] = await pending
    const accountBody = await accountRes.json()
    const billingAccountsBody = await billingAccountsRes.json() as {
      state: string
      code?: string
      data?: { syncState?: string; syncErrorKind?: string }
    }
    const billingBody = await billingRes.json()

    expect(accountBody).toEqual({ state: 'refused', code: 'desktop-token-revoked' })
    expect(billingBody).toEqual({ state: 'refused', code: 'desktop-token-revoked' })
    expect(billingAccountsBody.code).toBe('desktop-token-revoked')
    expect(billingAccountsBody.data?.syncErrorKind).toBe('desktop-token-revoked')
    assertNoForbiddenDowngrade([accountBody, billingAccountsBody, billingBody])

    const counts = countByPath(calls)
    expect(counts['/api/desktop/store/accounts']).toBe(1)
    expect(counts['/api/desktop/account'] ?? 0).toBeLessThanOrEqual(1)
    expect(counts['/api/desktop/billing'] ?? 0).toBeLessThanOrEqual(1)
    expect(ctx.invalidated).toHaveBeenCalledTimes(1)
    expect(ctx.vault.sessionLease()).toBeNull()
  })

  it('1b. converges 4 concurrent cloud requests (including store-workflows) on delayed late-return after rootEligibility.invalidate()', async () => {
    const calls: string[] = []
    let releaseRevocation!: () => void
    const revocationGate = new Promise<void>((resolve) => { releaseRevocation = resolve })

    const fetchImpl = vi.fn(async (url: string): Promise<Response> => {
      const path = new URL(url).pathname
      calls.push(path)
      if (path === '/api/desktop/store/accounts') {
        await revocationGate
        return json({ state: 'refused', code: 'desktop-token-revoked' }, 401)
      }
      await new Promise((resolve) => setTimeout(resolve, 25))
      if (path === '/api/desktop/account') return json(HEALTHY_ACCOUNT_WIRE)
      if (path === '/api/desktop/billing') return json(HEALTHY_BILLING_WIRE)
      if (path === '/api/desktop/store/workflows') {
        return json({ authenticated: true, account_id: ACCOUNT_UUID, product_updates: true, items: [] })
      }
      return json({}, 404)
    })

    const ctx = makeSeededSession({ fetchImpl, invalidationMode: 'invalidate' })
    const runnerAccount = ctx.createRunner('corr-late-account')
    const runnerBillingAccounts = ctx.createRunner('corr-late-billing-accounts')
    const runnerBilling = ctx.createRunner('corr-late-billing')
    const runnerWorkflows = ctx.createRunner('corr-late-workflows')

    const pending = Promise.all([
      runnerAccount.cloudCommerceRead({ resource: 'account' }),
      runnerBillingAccounts.cloudCommerceRead({ resource: 'billing-accounts' }),
      runnerBilling.cloudCommerceRead({ resource: 'billing' }),
      runnerWorkflows.cloudCommerceRead({ resource: 'store-workflows' }),
    ])

    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    releaseRevocation()

    const [accountRes, billingAccountsRes, billingRes, workflowsRes] = await pending
    const accountBody = await accountRes.json()
    const billingAccountsBody = await billingAccountsRes.json() as {
      state: string
      code?: string
      data?: { syncState?: string; syncErrorKind?: string }
    }
    const billingBody = await billingRes.json()
    const workflowsBody = await workflowsRes.json()

    expect(accountBody).toEqual({ state: 'refused', code: 'desktop-token-revoked' })
    expect(billingBody).toEqual({ state: 'refused', code: 'desktop-token-revoked' })
    expect(workflowsBody).toEqual({ state: 'refused', code: 'desktop-token-revoked' })
    expect(billingAccountsBody.code).toBe('desktop-token-revoked')
    expect(billingAccountsBody.data?.syncErrorKind).toBe('desktop-token-revoked')
    assertNoForbiddenDowngrade([accountBody, billingAccountsBody, billingBody, workflowsBody])

    const counts = countByPath(calls)
    for (const [path, count] of Object.entries(counts)) {
      expect(count, path).toBeLessThanOrEqual(1)
    }
    expect(ctx.invalidated).toHaveBeenCalledTimes(1)
  })

  it('1c. renders Settings ProfilePane against real concurrent runner stack with unified revocation copy and zero stale flicker', async () => {
    const calls: string[] = []
    let releaseRevocation!: () => void
    const revocationGate = new Promise<void>((resolve) => { releaseRevocation = resolve })

    const fetchImpl = vi.fn(async (url: string, init: RequestInit): Promise<Response> => {
      const path = new URL(url).pathname
      calls.push(path)
      if (path === '/api/desktop/store/accounts') {
        await revocationGate
        return json({ state: 'refused', code: 'desktop-token-revoked' }, 401)
      }
      return new Promise<Response>((_resolve, reject) => {
        const signal = init.signal
        if (signal?.aborted) {
          reject(makeAbortError())
          return
        }
        signal?.addEventListener('abort', () => reject(makeAbortError()), { once: true })
      })
    })

    const ctx = makeSeededSession({ fetchImpl, invalidationMode: 'rotate' })
    const runnerAccount = ctx.createRunner('corr-ui-account')
    const runnerBillingAccounts = ctx.createRunner('corr-ui-billing-accounts')
    const runnerBilling = ctx.createRunner('corr-ui-billing')

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const parsed = new URL(url, 'http://127.0.0.1')
      const resource = parsed.searchParams.get('resource')
      if (resource === 'account') return runnerAccount.cloudCommerceRead({ resource: 'account' })
      if (resource === 'billing-accounts') return runnerBillingAccounts.cloudCommerceRead({ resource: 'billing-accounts' })
      if (resource === 'billing') return runnerBilling.cloudCommerceRead({ resource: 'billing' })
      return json({ state: 'refused', code: 'cloud-route-missing' }, 404)
    }))

    const { container } = mountNode(createElement(ProfilePane, {
      account: { auth: 'signed-in', busy: false, onAction: noopAsync },
      billingAccounts: STATIC_PROJECTION,
      cloudBilling: STATIC_BILLING,
    }))

    await flushMicrotasks()
    releaseRevocation()
    await flushMicrotasks(12)

    expect(container.textContent).toContain(REVOKED_TEXT_PREFIX)
    expect(container.textContent).not.toContain('数据根状态已变更')
    expect(container.textContent).not.toContain('云端登录已过期')
    const counts = countByPath(calls)
    for (const [path, count] of Object.entries(counts)) {
      expect(count, path).toBeLessThanOrEqual(1)
    }
  })

  it('2a. throttles #sage-account-menu expansion, blocks overlap, surfaces revocation & relogin CTA, and prevents 401 retry storms', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-01T00:00:00.000Z'))
    expect(ACCOUNT_MENU_REFRESH_THROTTLE_MS).toBe(1_500)

    let mode: 'healthy-held' | 'healthy' | 'revoked' = 'healthy-held'
    const held: Array<ReturnType<typeof createDeferred<Response>>> = []
    const requestedUrls: string[] = []

    const fetchMock = vi.fn((input: RequestInfo | URL): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      requestedUrls.push(url)
      if (mode === 'revoked') {
        return Promise.resolve(json({ state: 'refused', code: 'desktop-token-revoked' }, 401))
      }
      if (mode === 'healthy-held') {
        const d = createDeferred<Response>()
        held.push(d)
        return d.promise
      }
      if (url.includes('resource=billing-accounts')) return Promise.resolve(json({ state: 'read', data: STATIC_PROJECTION }))
      return Promise.resolve(json({ state: 'read', data: HEALTHY_BILLING_WIRE }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const onAction = vi.fn(noopAsync)
    const { container } = mountNode(createElement(AccountEntry, {
      account: { read: SIGNED_IN_BOOTSTRAP, busy: false, onAction, onRefresh: noopAsync },
      navigate: noop,
      preferences: inertPrefs,
      billingAccounts: STATIC_PROJECTION,
      cloudBilling: STATIC_BILLING,
    }))
    await flushMicrotasks()
    expect(fetchMock).toHaveBeenCalledTimes(0)

    const toggleMenu = async () => {
      await act(async () => {
        container.querySelector<HTMLButtonElement>('button[aria-label="账号与设置"]')!.click()
      })
      await flushMicrotasks()
    }

    // First expand starts one overlapping-protected round (billing-accounts + billing).
    await toggleMenu()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // Close & reopen while in-flight -> non-overlapping guard prevents duplicate calls.
    await toggleMenu()
    await toggleMenu()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // Resolve held requests.
    held[0]?.resolve(json({ state: 'read', data: STATIC_PROJECTION }))
    held[1]?.resolve(json({ state: 'read', data: HEALTHY_BILLING_WIRE }))
    await flushMicrotasks()

    // Within 1500ms cooldown -> throttled.
    vi.advanceTimersByTime(500)
    await toggleMenu()
    await toggleMenu()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // Switch backend to 401 revoked after throttle window -> close & reopen fires once, immediately shows revocation copy + relogin CTA.
    mode = 'revoked'
    vi.advanceTimersByTime(1_000)
    await toggleMenu() // close
    await toggleMenu() // open
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(document.body.querySelector('#sage-account-menu [data-reason="desktop-token-revoked"]')?.textContent).toContain(`${REVOKED_TEXT_PREFIX}。`)
    const reloginBtn = document.body.querySelector<HTMLButtonElement>('#sage-account-menu [aria-label="重新登录 Sage 账号"][data-account-action="relogin-sage"]')
    expect(reloginBtn).not.toBeNull()

    // Close & reopen 3 times past 1500ms -> 0 additional 401 requests (0 retry storm).
    for (let i = 0; i < 3; i += 1) {
      await toggleMenu() // close
      vi.advanceTimersByTime(2_000)
      await toggleMenu() // open
    }
    expect(fetchMock).toHaveBeenCalledTimes(4)

    const clickTarget = document.body.querySelector<HTMLButtonElement>('#sage-account-menu [aria-label="重新登录 Sage 账号"][data-account-action="relogin-sage"]')
    expect(clickTarget).not.toBeNull()
    await act(async () => { clickTarget!.click() })
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(onAction).toHaveBeenCalledWith('login')
  })

  it('2b. syncs Settings desktop-token-revoked & identity-refresh-unavailable to #sage-account-menu and preserves signed-in shell', async () => {
    for (const code of ['desktop-token-revoked', 'identity-refresh-unavailable'] as const) {
      let bootstrapState: DesktopBootstrapRead = SIGNED_IN_BOOTSTRAP
      const readBootstrap = vi.fn(async () => bootstrapState)
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        if (url.includes('resource=account')) {
          bootstrapState = SIGNED_OUT_BOOTSTRAP
          return json({ state: 'refused', code }, 401)
        }
        return json({ state: 'refused', code }, 401)
      })
      vi.stubGlobal('fetch', fetchMock)

      const seenEvents: string[] = []
      const onEvent = (e: Event) => { seenEvents.push(String((e as CustomEvent<{ code?: string }>).detail?.code ?? '')) }
      window.addEventListener(CLOUD_AUTH_INVALIDATED_EVENT, onEvent)

      let observedAuth = ''
      let observedStale: string | null = null
      function SyncHarness() {
        const hook = useDesktopAccountAndLock({
          readBootstrap,
          withdraw: noop,
          refreshNow: noop,
          setNotice: noop,
        })
        observedAuth = hook.accountRead.kind === 'read' ? hook.accountRead.state.auth : hook.accountRead.kind
        observedStale = hook.authStaleCode
        const resolvedAuth = hook.accountRead.kind === 'read' ? hook.accountRead.state.auth : 'pending'
        return createElement('div', null,
          createElement(CloudAccountSection, { auth: resolvedAuth, busy: false }),
          createElement(AccountEntry, {
            account: {
              read: hook.accountRead,
              busy: false,
              authStaleCode: hook.authStaleCode,
              onAction: noopAsync,
              onRefresh: noopAsync,
            },
            navigate: noop,
            preferences: inertPrefs,
            billingAccounts: STATIC_PROJECTION,
            cloudBilling: STATIC_BILLING,
          }),
        )
      }

      const { container } = mountNode(createElement(SyncHarness))
      await flushMicrotasks(12)
      window.removeEventListener(CLOUD_AUTH_INVALIDATED_EVENT, onEvent)

      expect(seenEvents).toContain(code)
      expect(readBootstrap, code).toHaveBeenCalledTimes(2)
      expect(observedAuth, code).toBe('signed-in')
      expect(observedStale, code).toBe(code)

      const callsBeforeOpen = fetchMock.mock.calls.length
      await act(async () => {
        container.querySelector<HTMLButtonElement>('button[aria-label="账号与设置"]')!.click()
      })
      await flushMicrotasks(8)

      expect(document.body.querySelector('#sage-account-menu [aria-label="重新登录 Sage 账号"]')).not.toBeNull()
      expect(fetchMock).toHaveBeenCalledTimes(callsBeforeOpen)

      act(() => { roots.pop()!.unmount() })
      hosts.pop()!.remove()
    }
  })

  it('3. resets revocation state on fresh relogin while keeping normal root-switch cloud-generation-stale enforcement', async () => {
    let phase: 'revoked' | 'healthy' = 'revoked'
    const fetchImpl = vi.fn(async (url: string): Promise<Response> => {
      const path = new URL(url).pathname
      if (phase === 'revoked') {
        return json({ state: 'refused', code: 'desktop-token-revoked' }, 401)
      }
      if (path === '/api/desktop/account') return json(HEALTHY_ACCOUNT_WIRE)
      if (path === '/api/desktop/store/accounts') return json(HEALTHY_ACCOUNTS_WIRE)
      if (path === '/api/desktop/billing') return json(HEALTHY_BILLING_WIRE)
      return json({}, 404)
    })

    const ctx = makeSeededSession({ fetchImpl, invalidationMode: 'rotate' })
    const oldRunner = ctx.createRunner('corr-old')
    const revokedRes = await oldRunner.cloudCommerceRead({ resource: 'account' })
    expect(await revokedRes.json()).toEqual({ state: 'refused', code: 'desktop-token-revoked' })
    expect(ctx.vault.sessionLease()).toBeNull()

    // Fresh relogin + new root activation clears revocation ledger.
    phase = 'healthy'
    ctx.signInFresh('2')
    ctx.rootEligibility.activate('root-v043-relogin')
    const newRunner = ctx.createRunner('corr-relogin')

    const [acctRes, billAcctRes, billRes] = await Promise.all([
      newRunner.cloudCommerceRead({ resource: 'account' }),
      newRunner.cloudCommerceRead({ resource: 'billing-accounts' }),
      newRunner.cloudCommerceRead({ resource: 'billing' }),
    ])
    expect(acctRes.status).toBe(200)
    expect(billAcctRes.status).toBe(200)
    expect(billRes.status).toBe(200)
    expect((await acctRes.json() as { state: string }).state).toBe('read')
    const reloginBillingAccounts = await billAcctRes.json() as { state: string; code?: string; data?: { syncState?: string } }
    expect(reloginBillingAccounts.state).toBe('read')
    expect(reloginBillingAccounts.code).toBeUndefined()
    expect(reloginBillingAccounts.data?.syncState).toBe('ok')
    expect((await billRes.json() as { state: string }).state).toBe('read')

    // Subsequent normal (non-revoked) root switch must still yield cloud-generation-stale.
    ctx.rootEligibility.activate('root-v043-normal-switch')
    const staleRes = await newRunner.cloudCommerceRead({ resource: 'account' })
    expect(await staleRes.json()).toEqual({ state: 'refused', code: 'cloud-generation-stale' })
  })
})
