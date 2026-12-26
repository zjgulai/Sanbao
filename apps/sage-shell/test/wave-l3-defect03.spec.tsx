/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SAGE_ENV_REGISTRY } from '../src/base/env-registry.js'
import { createRootEligibility } from '../src/base/root-eligibility.js'
import { DEFAULT_OIDC_SCOPES } from '../src/main/authority/oidc-config.js'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { createBillingAccountStore } from '../src/main/commerce/billing-account-store.js'
import { createCloudCommerceClient } from '../src/main/commerce/cloud-commerce-client.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import {
  classifyDesktopHttpRefusalCode,
  OIDC_ID_TOKEN_HEADER,
} from '../src/main/commerce/desktop-protocol.js'
import { BillingAccountStatusView } from '../src/product/app/desktop/settings/billing-account-modals.js'
import { CloudAccountSection } from '../src/product/app/desktop/settings/cloud-account-section.js'
import { DesktopShellOverlays } from '../src/product/app/desktop/ui/desktop-shell-overlays.js'

const disposers: Array<() => void> = []
afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose())
  vi.unstubAllGlobals()
})

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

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

describe('Wave L3 DEFECT-03: OIDC email/phone scopes, X-Sage-Oidc-Id-Token & website activation', () => {
  it('includes email and phone in DEFAULT_OIDC_SCOPES and SAGE_ENV_REGISTRY', () => {
    const scopes = DEFAULT_OIDC_SCOPES.split(/\s+/u)
    expect(scopes).toEqual(expect.arrayContaining([
      'openid',
      'profile',
      'email',
      'phone',
      'offline_access',
      'urn:logto:scope:organizations',
      'desktop.commerce.read',
      'desktop.store',
    ]))
    expect(SAGE_ENV_REGISTRY.SAGE_OIDC_SCOPES.defaultValue).toBe(DEFAULT_OIDC_SCOPES)
  })

  it('attaches X-Sage-Oidc-Id-Token only on /api/desktop/account when idToken is non-empty', async () => {
    const seen: Array<{ url: string; headers: Record<string, string> }> = []
    const fetchImpl = async (url: string, init: RequestInit): Promise<Response> => {
      seen.push({ url, headers: (init.headers ?? {}) as Record<string, string> })
      if (url.endsWith('/api/desktop/account')) {
        return json({ state: 'read', account: { id: '2', displayName: 'Seller', email: 's@example.test' } })
      }
      return json({
        state: 'read',
        source: 'django-commerce',
        currency: 'CNY',
        account: { id: '2', displayName: 'Seller' },
        credits: { available: '10', reserved: '0', consumed: '0', expired: '0', frozen: '0', refunded: '0', batches: [], refunds_available: false },
        capabilities: { subscription: true, invoices: false, payment_methods: false, refunds: false },
        subscriptions: [],
      })
    }

    let currentIdToken: string | null = '  id-token-jwt-value  '
    const client = createCloudCommerceClient({
      baseUrl: 'https://sagegogo.com',
      fetchImpl,
      accessToken: () => 'access-token-value',
      idToken: () => currentIdToken,
      rootGeneration: () => 1,
    })

    expect((await client.account()).state).toBe('read')
    expect(seen[0]?.headers[OIDC_ID_TOKEN_HEADER]).toBe('id-token-jwt-value')

    expect((await client.billing()).state).toBe('read')
    expect(seen[1]?.headers[OIDC_ID_TOKEN_HEADER]).toBe('id-token-jwt-value')

    currentIdToken = '   '
    expect((await client.account()).state).toBe('read')
    expect(seen[2]?.headers[OIDC_ID_TOKEN_HEADER]).toBeUndefined()

    currentIdToken = null
    expect((await client.account()).state).toBe('read')
    expect(seen[3]?.headers[OIDC_ID_TOKEN_HEADER]).toBeUndefined()
  })

  it('unifies desktop store and governance HTTP refusal code classification', () => {
    expect(classifyDesktopHttpRefusalCode(403, { error: { code: 'ACCOUNT_MISMATCH' } }, { allowBareCode: false })).toBe('ACCOUNT_MISMATCH')
    expect(classifyDesktopHttpRefusalCode(403, { state: 'refused', code: 'desktop-account-not-linked' }, { allowBareCode: false })).toBe('desktop-account-not-linked')
    expect(classifyDesktopHttpRefusalCode(403, { code: 'BARE_CODE' }, { allowBareCode: false })).toBe('cloud-response-invalid')
    expect(classifyDesktopHttpRefusalCode(403, { code: 'BARE_CODE' }, { allowBareCode: true })).toBe('BARE_CODE')
    expect(classifyDesktopHttpRefusalCode(401, {}, { allowBareCode: false })).toBe('desktop-bearer-required')
    expect(classifyDesktopHttpRefusalCode(426, {}, { allowBareCode: true })).toBe('UPGRADE_REQUIRED')
    expect(classifyDesktopHttpRefusalCode(503, {}, { allowBareCode: false })).toBe('store-http-503')
  })

  it('resolves account-activate URL, forwards idToken, and auto-links/falls back on billing-accounts', async () => {
    const vault = createTokenVault({ mintSessionRef: () => 'session-1' })
    vault.signIn(vault.beginPending()!, {
      accessToken: 'tok-access',
      idToken: 'tok-id-jwt',
      displayName: 'Seller',
      identityHandle: 'id-1',
      issuer: 'https://auth.sagegogo.com/oidc',
      authenticatedAt: '2026-01-01T00:00:00Z',
      expiresAt: '2099-01-01T00:00:00Z',
    })
    const rootEligibility = createRootEligibility()
    rootEligibility.activate('root-1')
    const openExternal = vi.fn(async (_url: string) => {})
    const tmpDir = mkdtempSync(join(tmpdir(), 'sage-defect03-'))
    disposers.push(() => rmSync(tmpDir, { recursive: true, force: true }))
    const billingStore = createBillingAccountStore({ sageRoot: tmpDir })

    const calls: Array<{ url: string; idToken: string | undefined }> = []
    let accountLinked = false
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      const headers = (init.headers ?? {}) as Record<string, string>
      calls.push({ url, idToken: headers[OIDC_ID_TOKEN_HEADER] })
      if (url.endsWith('/api/desktop/store/accounts')) {
        if (!accountLinked) return json({ state: 'refused', code: 'desktop-account-not-linked' }, 403)
        return json({
          accounts: [{ id: '12345678-1234-1234-1234-123456789abc', kind: 'personal', name: '个人账户', role: 'owner', status: 'active' }],
        })
      }
      if (url.endsWith('/api/desktop/account')) {
        if (!accountLinked) return json({ state: 'refused', code: 'desktop-account-not-linked' }, 403)
        return json({ state: 'read', account: { id: '2', displayName: 'Seller', email: 's@example.test' } })
      }
      return json({}, 404)
    })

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

    // 1. account-activate opens the exact website auth URL
    expect(await (await service.action({ action: 'open-website', section: 'account-activate' })).json()).toEqual({ state: 'opened' })
    expect(openExternal).toHaveBeenCalledWith('https://sagegogo.com/pages/auth.html?return=%2Fstore%2F')

    // 2. When still unlinked, billing-accounts probes /api/desktop/account with idToken and returns website_unlinked projection
    const unlinkedRes = await (await service.read({ resource: 'billing-accounts' })).json()
    expect(unlinkedRes).toMatchObject({
      state: 'read',
      data: {
        syncState: 'auth_error',
        syncErrorKind: 'website_unlinked',
      },
    })
    expect(calls.some((c) => c.url.endsWith('/api/desktop/account') && c.idToken === 'tok-id-jwt')).toBe(true)

    // 3. After website activation (focus refresh calls account -> clears unlinked gate), billing-accounts succeeds
    let firstAccountsAttempt = true
    fetchImpl.mockImplementation(async (url: string, init: RequestInit) => {
      const headers = (init.headers ?? {}) as Record<string, string>
      if (url.endsWith('/api/desktop/store/accounts')) {
        if (firstAccountsAttempt) {
          firstAccountsAttempt = false
          return json({ state: 'refused', code: 'desktop-account-not-linked' }, 403)
        }
        return json({
          accounts: [{ id: '12345678-1234-1234-1234-123456789abc', kind: 'personal', name: '个人账户', role: 'owner', status: 'active' }],
        })
      }
      if (url.endsWith('/api/desktop/account')) {
        expect(headers[OIDC_ID_TOKEN_HEADER]).toBe('tok-id-jwt')
        return json({ state: 'read', account: { id: '2', displayName: 'Seller', email: 's@example.test' } })
      }
      return json({}, 404)
    })
    expect((await (await service.read({ resource: 'account' })).json()).state).toBe('read')
    const autoLinkedRes = await (await service.read({ resource: 'billing-accounts' })).json()
    expect(autoLinkedRes).toMatchObject({
      state: 'read',
      data: {
        syncState: 'ok',
        activeBillingAccountId: '12345678-1234-1234-1234-123456789abc',
      },
    })
  })

  it('renders activation CTA in CloudAccountSection on 403 desktop-account-not-linked and auto-refreshes on window focus', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ state: 'refused', code: 'desktop-account-not-linked' }, 403))
      .mockResolvedValueOnce(json({ state: 'opened' }))
      .mockResolvedValueOnce(json({ state: 'read', data: { id: 'acct-9', displayName: '已激活卖家', email: 'active@example.test' } }))
    vi.stubGlobal('fetch', fetcher)

    const { container, render } = mountNode(createElement(CloudAccountSection, { auth: 'signed-in', busy: false }))
    await render()

    const activateBtn = container.querySelector<HTMLButtonElement>('button[data-action="activate-website-account"]')
    expect(activateBtn).not.toBeNull()
    expect(activateBtn?.textContent).toBe('打开官网完成首次账号激活 ↗')

    await act(async () => {
      activateBtn!.click()
    })
    expect(fetcher.mock.calls[1]?.[0]).toBe('/.sage/cloud-commerce')
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({
      action: 'open-website',
      section: 'account-activate',
    })

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(fetcher.mock.calls[2]?.[0]).toBe('/.sage/cloud-commerce?resource=account')
    expect(container.textContent).toContain('已激活卖家')
    expect(container.textContent).toContain('active@example.test')
    expect(container.querySelector('button[data-action="activate-website-account"]')).toBeNull()
  })

  it('renders top-level activation banner in DesktopShellOverlays on website_unlinked and clears on window focus', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({ state: 'opened' }))
      .mockResolvedValueOnce(json({ state: 'read', data: { id: 'acct-9', displayName: '已激活卖家', email: 'active@example.test' } }))
    vi.stubGlobal('fetch', fetcher)
    const refreshNow = vi.fn()

    const overlayProps = {
      state: { kind: 'read' as const, runtime: { status: 'ready' as const, message: 'ok' } },
      billingAccounts: {
        accounts: [],
        activeBillingAccountId: null,
        initialAccountConfirmed: false,
        accountState: 'none_available' as const,
        needsInitialSelection: false,
        fallbackNotice: null,
        syncState: 'auth_error' as const,
        syncErrorKind: 'website_unlinked' as const,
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
      refreshNow,
      firstAccountConfirmed: true,
      onConfirmFirstAccount: vi.fn(),
      workspaceLocked: false,
      workspaceLockReason: null,
      onUnlockWorkspace: vi.fn(),
    }

    const { container, render } = mountNode(createElement(DesktopShellOverlays, overlayProps))
    await render()

    expect(fetcher).not.toHaveBeenCalled()
    const banner = container.querySelector('[data-account-activation-banner="true"]')
    expect(banner).not.toBeNull()
    expect(banner?.getAttribute('data-tone')).toBe('warning')
    expect(banner?.getAttribute('role')).toBe('status')

    const activateBtn = banner?.querySelector<HTMLButtonElement>('button[data-action="activate-website-account"]')
    expect(activateBtn?.textContent).toBe('打开官网完成首次账号激活 ↗')

    await act(async () => {
      activateBtn!.click()
    })
    expect(fetcher.mock.calls[0]?.[0]).toBe('/.sage/cloud-commerce')
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({
      action: 'open-website',
      section: 'account-activate',
    })

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(fetcher.mock.calls[1]?.[0]).toBe('/.sage/cloud-commerce?resource=account')
    expect(container.querySelector('[data-account-activation-banner="true"]')).toBeNull()
    expect(refreshNow).toHaveBeenCalledTimes(1)
  })

  it('renders ZERO activation banner and triggers ZERO mount fetches in DesktopShellOverlays when not website_unlinked', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const { container, render } = mountNode(createElement(DesktopShellOverlays, {
      state: { kind: 'read', runtime: { status: 'ready', message: 'ok' } },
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
    expect(container.querySelector('[data-account-activation-banner="true"]')).toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('renders activation primary CTA in BillingAccountStatusView for website_unlinked', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({ state: 'opened' }))
    vi.stubGlobal('fetch', fetcher)
    const onRefresh = vi.fn()
    const { container, render } = mountNode(createElement(BillingAccountStatusView, {
      projection: {
        accounts: [],
        activeBillingAccountId: null,
        initialAccountConfirmed: false,
        accountState: 'none_available',
        needsInitialSelection: false,
        fallbackNotice: null,
        syncState: 'auth_error',
        syncErrorKind: 'website_unlinked',
      },
      onSwitchPersonal: vi.fn(),
      onRefresh,
    }))
    await render()
    const buttons = [...container.querySelectorAll('button')]
    const activateBtn = buttons.find((btn) => btn.textContent === '打开官网完成首次账号激活 ↗')
    const refreshBtn = buttons.find((btn) => btn.textContent === '刷新状态')
    expect(activateBtn).toBeDefined()
    expect(refreshBtn).toBeDefined()

    await act(async () => {
      activateBtn!.click()
    })
    expect(fetcher).toHaveBeenCalledWith('/.sage/cloud-commerce', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ action: 'open-website', section: 'account-activate' }),
    }))

    await act(async () => {
      refreshBtn!.click()
    })
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })
})
