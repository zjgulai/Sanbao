/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createRootEligibility } from '../src/base/root-eligibility.js'
import {
  parseBillingAccountProjection,
  sanitizeActivationUrl,
} from '../src/domain/billing-account-state.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { createBillingAccountStore } from '../src/main/commerce/billing-account-store.js'
import {
  classifyFailure,
  createCloudCommerceClient,
} from '../src/main/commerce/cloud-commerce-client.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import { OIDC_ID_TOKEN_HEADER } from '../src/main/commerce/desktop-protocol.js'
import { createDesktopStoreClient } from '../src/main/commerce/desktop-store-client.js'
import { DesktopShellOverlays } from '../src/product/app/desktop/ui/desktop-shell-overlays.js'

const ACCOUNT_UUID = '11111111-1111-4111-8111-000000000101'
const disposers: Array<() => void> = []

afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function makeFreshSession(fetchImpl: (url: string, init: RequestInit) => Promise<Response>) {
  const vault = createTokenVault({ mintSessionRef: () => 'sess-d2-1' })
  vault.signIn(vault.beginPending()!, {
    accessToken: 'tok-access-d2',
    idToken: 'tok-oidc-id-jwt',
    displayName: 'Seller D2',
    identityHandle: 'ident-d2-1',
    issuer: 'https://auth.sagegogo.com/oidc',
    authenticatedAt: '2026-12-26T00:00:00Z',
    expiresAt: '2099-01-01T00:00:00Z',
  })
  const rootEligibility = createRootEligibility()
  rootEligibility.activate('root-d2')
  const openExternal = vi.fn(async (_url: string) => {})
  const tmpDir = mkdtempSync(join(tmpdir(), 'sage-d2-l3-'))
  disposers.push(() => rmSync(tmpDir, { recursive: true, force: true }))
  const billingStore = createBillingAccountStore({ sageRoot: tmpDir })
  const service = createCloudCommerceSessionService({
    isPackaged: false,
    env: {
      SAGE_CLOUD_COMMERCE_BASE_URL: 'https://sagegogo.com',
      SAGE_CLOUD_COMMERCE_WEBSITE_URL: 'https://sagegogo.com',
    },
    vault,
    identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
    rootEligibility,
    openExternal,
    fetchImpl,
    billingAccountStore: billingStore,
  })
  return { service, openExternal, billingStore, vault, tmpDir }
}

function mountNode(node: ReturnType<typeof createElement>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  disposers.push(() => {
    act(() => root.unmount())
    container.remove()
  })
  return {
    container,
    async render() {
      await act(async () => {
        root.render(node)
      })
    },
  }
}

const BILLING_WIRE = {
  state: 'read',
  source: 'django-commerce',
  currency: 'CNY',
  account: { id: ACCOUNT_UUID, displayName: '个人账户' },
  credits: {
    available: '500',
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

describe('Wave D2 (ADR-0722): L3-DEFECT-01 & L3-DEFECT-02 single-flight bootstrap & 3-key 403 sanitization', () => {
  it('Test 1: serializes concurrent cold-start reads behind one GET /api/desktop/account with X-Sage-Oidc-Id-Token before store/accounts & billing', async () => {
    const events: string[] = []
    const seen: Array<{ path: string; idToken: string | undefined }> = []
    let releaseAccount!: () => void
    const accountGate = new Promise<void>((resolve) => { releaseAccount = resolve })

    const fetchImpl = vi.fn(async (url: string, init: RequestInit): Promise<Response> => {
      const path = new URL(url).pathname
      const headers = (init.headers ?? {}) as Record<string, string>
      seen.push({ path, idToken: headers[OIDC_ID_TOKEN_HEADER] })
      events.push(`start:${path}`)

      if (path === '/api/desktop/account') {
        await accountGate
        events.push(`end:${path}`)
        return json({ state: 'read', account: { id: 'u-1', displayName: 'Seller D2', email: 'seller@example.test' } })
      }
      if (path === '/api/desktop/store/accounts') {
        return json({
          accounts: [{ id: ACCOUNT_UUID, name: '个人账户', kind: 'personal', role: 'owner', status: 'active' }],
        })
      }
      if (path === '/api/desktop/billing') {
        return json(BILLING_WIRE)
      }
      if (path === '/api/desktop/store/workflows') {
        return json({
          authenticated: true,
          account_id: ACCOUNT_UUID,
          product_updates: true,
          items: [{
            slug: 'content-review',
            status: 'listed',
            name_zh: '工业级内容审核',
            name_en: 'Content Review',
            runnable: true,
            unit_price: 10,
            signup: null,
          }],
        })
      }
      return json({}, 404)
    })

    const { service } = makeFreshSession(fetchImpl)

    const burst = Promise.all([
      service.read({ resource: 'billing-accounts' }),
      service.read({ resource: 'billing' }),
      service.read({ resource: 'store-workflows' }),
    ])

    // Wait a few microtasks so all 3 concurrent readers hit the single-flight gate while /account is paused.
    for (let i = 0; i < 6; i += 1) await Promise.resolve()
    expect(seen).toEqual([{ path: '/api/desktop/account', idToken: 'tok-oidc-id-jwt' }])

    releaseAccount()
    const [accountsRes, billingRes, workflowsRes] = await burst

    expect(accountsRes.status).toBe(200)
    expect(billingRes.status).toBe(200)
    expect(workflowsRes.status).toBe(200)
    expect(await accountsRes.json()).toMatchObject({
      state: 'read',
      data: { activeBillingAccountId: ACCOUNT_UUID, syncState: 'ok' },
    })
    expect(await billingRes.json()).toMatchObject({
      state: 'read',
      data: { credits: { available: '500' } },
    })
    expect(await workflowsRes.json()).toMatchObject({
      state: 'read',
      data: { authenticated: true },
    })

    // Strictly ONE /api/desktop/account call, and it completed BEFORE any other endpoint started.
    const accountCalls = seen.filter((entry) => entry.path === '/api/desktop/account')
    expect(accountCalls).toHaveLength(1)
    expect(events[0]).toBe('start:/api/desktop/account')
    expect(events[1]).toBe('end:/api/desktop/account')

    // Both /api/desktop/store/accounts and /api/desktop/billing carry X-Sage-Oidc-Id-Token.
    const storeAccountsCall = seen.find((entry) => entry.path === '/api/desktop/store/accounts')
    const billingCall = seen.find((entry) => entry.path === '/api/desktop/billing')
    expect(storeAccountsCall?.idToken).toBe('tok-oidc-id-jwt')
    expect(billingCall?.idToken).toBe('tok-oidc-id-jwt')
  })

  it('Test 2: short-circuits concurrent burst on 403 desktop-account-not-linked with 1 authenticated call total (0 billing/store-accounts/429)', async () => {
    const seenPaths: string[] = []
    let releaseAccount!: () => void
    const accountGate = new Promise<void>((resolve) => { releaseAccount = resolve })
    let linkedNow = false

    const fetchImpl = vi.fn(async (url: string): Promise<Response> => {
      const path = new URL(url).pathname
      seenPaths.push(path)
      if (path === '/api/desktop/account') {
        if (!linkedNow) {
          await accountGate
          return json({
            state: 'refused',
            code: 'desktop-account-not-linked',
            activation_url: '/pages/auth.html?return=%2Fstore%2F',
          }, 403)
        }
        return json({ state: 'read', account: { id: 'u-1', displayName: 'Seller D2', email: 'seller@example.test' } })
      }
      if (path === '/api/store/v1/catalog') {
        return json({
          items: [{
            slug: 'content-review',
            canonical_slug: 'content-review',
            asset_kind: 'workflow',
            name_zh: '工业级内容审核',
            name_en: 'Content Review',
            declared_supply_state: 'runnable',
            executor_wired: true,
            pricing: { unit_price_credits: 10 },
          }],
        })
      }
      if (path === '/api/desktop/store/accounts') {
        return json({
          accounts: [{ id: ACCOUNT_UUID, name: '个人账户', kind: 'personal', role: 'owner', status: 'active' }],
        })
      }
      if (path === '/api/desktop/billing') return json(BILLING_WIRE)
      return json({ state: 'refused', code: 'PROVISIONING_RATE_LIMITED' }, 429)
    })

    const { service } = makeFreshSession(fetchImpl)

    const burst = Promise.all([
      service.read({ resource: 'billing-accounts' }),
      service.read({ resource: 'billing' }),
      service.read({ resource: 'store-workflows' }),
    ])

    for (let i = 0; i < 6; i += 1) await Promise.resolve()
    releaseAccount()
    const [accountsRes, billingRes, workflowsRes] = await burst

    const authenticatedCalls = seenPaths.filter((p) => p.startsWith('/api/desktop/'))
    expect(authenticatedCalls).toEqual(['/api/desktop/account'])
    expect(seenPaths).not.toContain('/api/desktop/billing')
    expect(seenPaths).not.toContain('/api/desktop/store/accounts')
    expect(seenPaths).not.toContain('/api/desktop/store/workflows')

    expect(await accountsRes.json()).toMatchObject({
      state: 'read',
      data: {
        syncState: 'auth_error',
        syncErrorKind: 'website_unlinked',
        activationUrl: '/pages/auth.html?return=%2Fstore%2F',
      },
    })
    expect(await billingRes.json()).toEqual({
      state: 'refused',
      code: 'desktop-account-not-linked',
      activationUrl: '/pages/auth.html?return=%2Fstore%2F',
    })
    expect(await workflowsRes.json()).toMatchObject({
      state: 'read',
      data: { authenticated: false },
    })

    // Subsequent non-account reads while still unlinked make ZERO additional /api/desktop/* calls.
    expect(await (await service.read({ resource: 'billing' })).json()).toEqual({
      state: 'refused',
      code: 'desktop-account-not-linked',
      activationUrl: '/pages/auth.html?return=%2Fstore%2F',
    })
    expect(await (await service.read({ resource: 'billing-accounts' })).json()).toMatchObject({
      state: 'read',
      data: { syncErrorKind: 'website_unlinked', activationUrl: '/pages/auth.html?return=%2Fstore%2F' },
    })
    expect(seenPaths.filter((p) => p.startsWith('/api/desktop/'))).toHaveLength(1)

    // After activation, probing resource=account clears the unlinked latch and restores reads.
    linkedNow = true
    expect(await (await service.read({ resource: 'account' })).json()).toMatchObject({ state: 'read' })
    expect(await (await service.read({ resource: 'billing-accounts' })).json()).toMatchObject({
      state: 'read',
      data: { syncState: 'ok', activeBillingAccountId: ACCOUNT_UUID },
    })
  })

  it('Test 3: sanitizes 3-key 403 activation_url, opens sanitized account-activate URL, and renders DesktopShellOverlays banner', async () => {
    // 3a. Pure sanitizer allow/deny matrix
    expect(sanitizeActivationUrl('/pages/auth.html?return=%2Fstore%2F')).toBe('/pages/auth.html?return=%2Fstore%2F')
    expect(sanitizeActivationUrl('https://sagegogo.com/pages/auth.html?return=%2Fstore%2F')).toBe(
      'https://sagegogo.com/pages/auth.html?return=%2Fstore%2F',
    )
    for (const bad of [
      '',
      '   ',
      'https://evil.example/pages/auth.html',
      'https://sagegogo.com.evil.example/pages/auth.html',
      '//evil.example/pages/auth.html',
      'http://sagegogo.com/pages/auth.html',
      'https://sagegogo.com:8443/pages/auth.html',
      'https://user:pass@sagegogo.com/pages/auth.html',
      'javascript:alert(1)',
      '/pages/../admin',
      '/pages/auth.html\r\nX-Injected: 1',
      '/pages/auth\\evil',
      `/pages/${'a'.repeat(512)}`,
      null,
      123,
    ]) {
      expect(sanitizeActivationUrl(bad), String(bad)).toBeUndefined()
    }

    // 3b. classifyFailure & clients accept 3-key 403 with activation_url and strip external URLs
    const validBody = {
      state: 'refused',
      code: 'desktop-account-not-linked',
      activation_url: '/pages/auth.html?return=%2Fstore%2F',
    }
    expect(classifyFailure(403, validBody)).toBe('desktop-account-not-linked')
    expect(classifyFailure(403, { ...validBody, reason: 'not_linked' })).toBe('desktop-account-not-linked')

    const validClient = createCloudCommerceClient({
      baseUrl: 'https://sagegogo.com',
      accessToken: () => 'tok-1',
      idToken: () => 'id-1',
      rootGeneration: () => 1,
      fetchImpl: async () => json(validBody, 403),
    })
    expect(await validClient.account()).toEqual({
      state: 'refused',
      code: 'desktop-account-not-linked',
      activationUrl: '/pages/auth.html?return=%2Fstore%2F',
    })

    const externalClient = createCloudCommerceClient({
      baseUrl: 'https://sagegogo.com',
      accessToken: () => 'tok-1',
      rootGeneration: () => 1,
      fetchImpl: async () => json({
        state: 'refused',
        code: 'desktop-account-not-linked',
        activation_url: 'https://evil.example/steal',
      }, 403),
    })
    expect(await externalClient.account()).toEqual({
      state: 'refused',
      code: 'desktop-account-not-linked',
    })

    const protoRelClient = createCloudCommerceClient({
      baseUrl: 'https://sagegogo.com',
      accessToken: () => 'tok-1',
      rootGeneration: () => 1,
      fetchImpl: async () => json({
        state: 'refused',
        code: 'desktop-account-not-linked',
        activation_url: '//evil.example/steal',
      }, 403),
    })
    expect(await protoRelClient.account()).toEqual({
      state: 'refused',
      code: 'desktop-account-not-linked',
    })

    // DesktopStoreClient forwards X-Sage-Oidc-Id-Token on /api/desktop/store/accounts and attaches sanitized activationUrl
    let seenStoreIdToken: string | undefined
    const storeClient = createDesktopStoreClient({
      baseUrl: 'https://sagegogo.com',
      accessToken: () => 'tok-1',
      idToken: () => 'id-store-jwt',
      rootGeneration: () => 1,
      fetchImpl: async (_url, init) => {
        seenStoreIdToken = ((init.headers ?? {}) as Record<string, string>)[OIDC_ID_TOKEN_HEADER]
        return json({
          state: 'refused',
          code: 'desktop-account-not-linked',
          activation_url: 'https://sagegogo.com/pages/auth.html?return=%2Fstore%2F&source=desktop',
        }, 403)
      },
    })
    expect(await storeClient.accounts()).toEqual({
      state: 'refused',
      code: 'desktop-account-not-linked',
      activationUrl: 'https://sagegogo.com/pages/auth.html?return=%2Fstore%2F&source=desktop',
    })
    expect(seenStoreIdToken).toBe('id-store-jwt')

    // parseBillingAccountProjection preserves safe activationUrl and strips external URLs
    expect(parseBillingAccountProjection({
      accounts: [],
      activeBillingAccountId: null,
      initialAccountConfirmed: false,
      syncState: 'auth_error',
      syncErrorKind: 'website_unlinked',
      activationUrl: '/pages/auth.html?return=%2Fstore%2F',
    })?.activationUrl).toBe('/pages/auth.html?return=%2Fstore%2F')
    expect(parseBillingAccountProjection({
      accounts: [],
      activeBillingAccountId: null,
      initialAccountConfirmed: false,
      syncState: 'auth_error',
      syncErrorKind: 'website_unlinked',
      activationUrl: 'https://evil.example/phish',
    })?.activationUrl).toBeUndefined()

    // 3c. open-website account-activate uses sanitized activationUrl from 403 (or default fallback on malicious URL)
    const customSession = makeFreshSession(async () => json({
      state: 'refused',
      code: 'desktop-account-not-linked',
      activation_url: '/pages/auth.html?return=%2Fstore%2F&from=d2',
    }, 403))
    await customSession.service.read({ resource: 'billing-accounts' })
    expect(await (await customSession.service.action({ action: 'open-website', section: 'account-activate' })).json())
      .toEqual({ state: 'opened' })
    expect(customSession.openExternal).toHaveBeenCalledWith('https://sagegogo.com/pages/auth.html?return=%2Fstore%2F&from=d2')

    const evilSession = makeFreshSession(async () => json({
      state: 'refused',
      code: 'desktop-account-not-linked',
      activation_url: 'https://evil.example/phish',
    }, 403))
    await evilSession.service.read({ resource: 'billing-accounts' })
    expect(await (await evilSession.service.action({ action: 'open-website', section: 'account-activate' })).json())
      .toEqual({ state: 'opened' })
    expect(evilSession.openExternal).toHaveBeenCalledWith('https://sagegogo.com/pages/auth.html?return=%2Fstore%2F')

    // 3d. DesktopShellOverlays renders [data-account-activation-banner="true"] with button '打开官网完成首次账号激活 ↗'
    const overlayFetch = vi.fn().mockResolvedValueOnce(json({ state: 'opened' }))
    vi.stubGlobal('fetch', overlayFetch)
    const { container, render } = mountNode(createElement(DesktopShellOverlays, {
      state: { kind: 'read', runtime: { status: 'ready', message: 'ok' } },
      billingAccounts: {
        accounts: [],
        activeBillingAccountId: null,
        initialAccountConfirmed: false,
        accountState: 'none_available',
        needsInitialSelection: false,
        fallbackNotice: null,
        syncState: 'auth_error',
        syncErrorKind: 'website_unlinked',
        activationUrl: '/pages/auth.html?return=%2Fstore%2F',
      },
      searchOpen: false,
      setSearchOpen: vi.fn(),
      searchTrigger: createRef<HTMLButtonElement>(),
      navigate: vi.fn(),
      setPage: vi.fn(),
      setComposeNew: vi.fn(),
      setSelectedWorkspaceId: vi.fn(),
      setInitialExpertId: vi.fn(),
      setFocusTaskInput: vi.fn(),
      setNotice: vi.fn(),
      openMatterFromRoster: vi.fn(),
      openArtifactById: vi.fn(),
      refreshNow: vi.fn(),
      firstAccountConfirmed: true,
      onConfirmFirstAccount: vi.fn(),
      workspaceLocked: false,
      workspaceLockReason: null,
      onUnlockWorkspace: vi.fn(),
    }))
    await render()

    const banner = container.querySelector('[data-account-activation-banner="true"]')
    expect(banner).not.toBeNull()
    const button = banner?.querySelector<HTMLButtonElement>('button[data-action="activate-website-account"]')
    expect(button?.textContent).toBe('打开官网完成首次账号激活 ↗')

    await act(async () => {
      button!.click()
    })
    expect(overlayFetch).toHaveBeenCalledWith('/.sage/cloud-commerce', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ action: 'open-website', section: 'account-activate' }),
    }))
  })

  it('Test 4: surfaces ephemeral website_unlinked projection across store instances with zero disk writes and clears on account 200 or clearSessionMemory', async () => {
    let linked = false
    const seenPaths: string[] = []
    const { service, tmpDir } = makeFreshSession(async (url) => {
      const path = new URL(url).pathname
      seenPaths.push(path)
      if (path === '/api/desktop/account') {
        if (!linked) {
          return json({
            state: 'refused',
            code: 'desktop-account-not-linked',
            activation_url: '/pages/auth.html?return=%2Fstore%2F',
          }, 403)
        }
        return json({ state: 'read', account: { id: 'u-4', displayName: 'Seller D2', email: 's@example.test' } })
      }
      return json({}, 404)
    })

    const readoutStore = createBillingAccountStore({ sageRoot: tmpDir })
    expect(readoutStore.readProjection()).toBeNull()

    const billingRes = await (await service.read({ resource: 'billing' })).json()
    expect(billingRes).toEqual({
      state: 'refused',
      code: 'desktop-account-not-linked',
      activationUrl: '/pages/auth.html?return=%2Fstore%2F',
    })

    // Readout store sees website_unlinked + activationUrl immediately with ZERO disk writes
    expect(readoutStore.readProjection()).toMatchObject({
      accounts: [],
      syncState: 'auth_error',
      syncErrorKind: 'website_unlinked',
      activationUrl: '/pages/auth.html?return=%2Fstore%2F',
    })
    expect(existsSync(join(tmpDir, 'commerce', 'billing-account-state.v1.json'))).toBe(false)

    // Subsequent non-account reads still short-circuit with 0 additional network calls
    expect(await (await service.read({ resource: 'billing' })).json()).toEqual({
      state: 'refused',
      code: 'desktop-account-not-linked',
      activationUrl: '/pages/auth.html?return=%2Fstore%2F',
    })
    expect(seenPaths).toEqual(['/api/desktop/account'])

    // Account 200 clears ephemeral unlinked state
    linked = true
    expect(await (await service.read({ resource: 'account' })).json()).toMatchObject({ state: 'read' })
    expect(readoutStore.readProjection()).toBeNull()

    // Re-entering unlinked state and clearing session memory also clears ephemeral unlinked state
    linked = false
    service.clearSessionMemory()
    await service.read({ resource: 'billing' })
    expect(readoutStore.readProjection()?.syncErrorKind).toBe('website_unlinked')
    service.clearSessionMemory()
    expect(readoutStore.readProjection()).toBeNull()
  })
})
