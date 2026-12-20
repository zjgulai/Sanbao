/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  classifyDesktopState,
  openDesktopCloudWebsite,
  parseDesktopCloudBillingSnapshot,
  type DesktopCloudBillingSnapshot,
} from '../../src/product/app/desktop/client/client.js'
import type { BillingAccountProjection } from '../../src/domain/billing-account-state.js'
import type { DevicePreferencesController, DevicePreferencesSnapshot } from '../../src/product/app/desktop/settings/device-preferences.js'
import { DesktopSettingsView } from '../../src/product/app/desktop/settings/settings-view.js'
import { ProfilePane } from '../../src/product/app/desktop/settings/settings-profile-pane.js'
import { UsageBillingPage } from '../../src/product/app/desktop/settings/usage-billing-page.js'
import { DesktopShellOverlays } from '../../src/product/app/desktop/ui/desktop-shell-overlays.js'
import { AccountEntry } from '../../src/product/app/desktop/ui/sidebar-account-entry.js'
import { UsageEntry } from '../../src/product/app/desktop/ui/sidebar-usage-entry.js'

const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse()) dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function mountNode(node: ReturnType<typeof createElement>): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(node)
  })
  await flushAsync()
  cleanups.push(() => {
    act(() => { root.unmount() })
    container.remove()
  })
  return container
}

async function flushAsync(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function click(el: Element | null | undefined): Promise<void> {
  expect(el).toBeTruthy()
  await act(async () => {
    ;(el as HTMLElement).click()
  })
  await flushAsync()
}

const PERSONAL_ID = '11111111-1111-4111-8111-000000000001'
const ENTERPRISE_ID = '22222222-2222-4222-8222-000000000002'

const MULTI_ACCOUNTS_PROJECTION: BillingAccountProjection = {
  accounts: [
    {
      accountId: PERSONAL_ID,
      kind: 'personal',
      displayName: '李琳 · 个人',
      planLabel: 'Pro+ 个人主力版',
      role: 'owner',
      availableCredits: 4820,
      cycleQuotaCredits: 6000,
      status: 'active',
    },
    {
      accountId: ENTERPRISE_ID,
      kind: 'enterprise',
      displayName: '众妙跨境 · 企业',
      planLabel: 'Teams 企业版',
      role: 'admin',
      availableCredits: 6820,
      cycleQuotaCredits: 10000,
      status: 'active',
    },
  ],
  activeBillingAccountId: PERSONAL_ID,
  initialAccountConfirmed: true,
  accountState: 'ready',
  needsInitialSelection: false,
  fallbackNotice: null,
  syncState: 'ok',
  lastSyncedAt: '2026-12-21T02:30:00.000Z',
}

function makeCloudBillingRaw(overrides: {
  readonly accountId: string
  readonly displayName: string
  readonly kind: 'personal' | 'business' | 'enterprise'
  readonly role: 'owner' | 'billing_admin' | 'admin' | 'member'
  readonly planCode: string
  readonly available: string
  readonly consumed: string
  readonly reserved: string
  readonly sharedPoolQuota?: string
  readonly syncedAt?: string
}) {
  return {
    account: { id: overrides.accountId, displayName: overrides.displayName },
    account_context: {
      account_id: overrides.accountId,
      kind: overrides.kind,
      tenant_id: overrides.accountId,
      tenant_name: overrides.displayName,
      role: overrides.role,
    },
    credits: {
      available: overrides.available,
      reserved: overrides.reserved,
      consumed: overrides.consumed,
      expired: '0',
      frozen: '0',
      refunded: '0',
      batches: [],
      refunds_available: false,
      ...(overrides.sharedPoolQuota === undefined ? {} : { shared_pool_quota: overrides.sharedPoolQuota }),
    },
    capabilities: { subscription: true, invoices: false, payment_methods: false, refunds: false },
    subscriptions: [
      {
        id: 'sub-01',
        plan_code: overrides.planCode,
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
        renewal: null,
        capabilities: { cancel: true, upgrade: true, payment_method: false, manual_payment: false },
      },
    ],
    syncedAt: overrides.syncedAt ?? '2026-12-21T03:00:00.000Z',
  }
}

const inertPreferencesSnapshot: DevicePreferencesSnapshot = {
  read: {
    kind: 'read',
    value: {
      requested: {
        theme: 'system',
        density: 'comfortable',
        language: 'zh',
        fontStyle: 'sans',
        contentWidth: 'standard',
        terminalTheme: 'follow',
        iconAppearance: 'system',
        fileIcons: 'product',
      },
      effective: { theme: 'light', density: 'comfortable' },
    },
  },
  saving: false,
  lastOutcome: 'idle',
}

const inertPreferences: DevicePreferencesController = {
  snapshot: () => inertPreferencesSnapshot,
  subscribe: () => () => undefined,
  refresh: async () => inertPreferencesSnapshot.read,
  save: async () => ({ outcome: 'saved', read: inertPreferencesSnapshot.read }),
}

describe('Wave F3 Billing, Multi-Account Switching & Enterprise External-Link UI', () => {
  it('TKT-F3-01: normalizes business/billing_admin account_context and reads readout.billingAccounts & readout.cloudBilling from /.sage/state', () => {
    const rawBilling = makeCloudBillingRaw({
      accountId: ENTERPRISE_ID,
      displayName: '众妙跨境 · 企业',
      kind: 'business',
      role: 'billing_admin',
      planCode: 'teams',
      available: '6820.5',
      consumed: '1450',
      reserved: '320',
      sharedPoolQuota: '10000',
    })
    const parsed: DesktopCloudBillingSnapshot | null = parseDesktopCloudBillingSnapshot(rawBilling)
    expect(parsed).not.toBeNull()
    expect(parsed?.accountContext?.kind).toBe('enterprise')
    expect(parsed?.accountContext?.rawKind).toBe('business')
    expect(parsed?.accountContext?.role).toBe('admin')
    expect(parsed?.accountContext?.rawRole).toBe('billing_admin')
    expect(parsed?.planLabel).toBe('Teams 企业版')
    expect(parsed?.credits.available).toBe('6820.5')
    expect(parsed?.credits.consumed).toBe('1450')
    expect(parsed?.credits.reserved).toBe('320')
    expect(parsed?.credits.sharedPoolQuota).toBe('10000')

    const state = classifyDesktopState({
      service: { status: 'unavailable', reason: 'authenticated', correlation: 'corr-f3' },
      runtime: { status: 'ready', message: 'ok', retryable: false },
      matter: null,
      readout: {
        billingAccounts: { ...MULTI_ACCOUNTS_PROJECTION, activeBillingAccountId: ENTERPRISE_ID },
        cloudBilling: rawBilling,
      },
    })
    expect(state.kind).toBe('read')
    if (state.kind === 'read') {
      expect(state.billingAccounts?.activeBillingAccountId).toBe(ENTERPRISE_ID)
      expect(state.cloudBilling?.accountContext?.kind).toBe('enterprise')
      expect(state.cloudBilling?.accountContext?.role).toBe('admin')
    }
  })

  it('TKT-F3-01: A13 UsageBillingPage and 25b UsageEntry consume real cloud ledger metrics with tabular-nums', async () => {
    const enterpriseProjection: BillingAccountProjection = {
      ...MULTI_ACCOUNTS_PROJECTION,
      activeBillingAccountId: ENTERPRISE_ID,
    }
    const enterpriseBilling = makeCloudBillingRaw({
      accountId: ENTERPRISE_ID,
      displayName: '众妙跨境 · 企业',
      kind: 'business',
      role: 'billing_admin',
      planCode: 'teams',
      available: '6820',
      consumed: '1450',
      reserved: '320',
      sharedPoolQuota: '10000',
      syncedAt: '2026-12-21T03:05:00.000Z',
    })

    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/.sage/cloud-commerce?resource=billing-accounts') {
        return Response.json({ state: 'read', data: enterpriseProjection })
      }
      if (url === '/.sage/cloud-commerce?resource=billing') {
        return Response.json({ state: 'read', data: enterpriseBilling })
      }
      return Response.json({ state: 'refused', code: 'cloud-request-invalid' }, { status: 400 })
    })
    vi.stubGlobal('fetch', fetcher)

    const page = await mountNode(createElement(UsageBillingPage, { usage: undefined }))
    const card = page.querySelector('[data-cloud-ledger-card="true"]')!
    expect(card).not.toBeNull()
    expect(card.classList.contains('ds1-num')).toBe(true)
    expect(card.querySelector('[data-ledger-available="true"]')?.textContent).toBe('6,820')
    expect(card.querySelector('[data-ledger-breakdown="true"]')?.textContent).toContain('本期已消耗 1,450 · 预留冻结 320 · 共享池配额 10,000')
    expect(card.querySelector('[data-ledger-context="true"]')?.textContent).toContain('众妙跨境 · 企业 · 企业账户 · Teams 企业版 · 角色：计费管理员 · 状态：正常 · 同步：2026-12-21T03:05:00.000Z')

    const sidebarUsage = await mountNode(createElement(UsageEntry, { onOpenUsage: vi.fn() }))
    await click(sidebarUsage.querySelector('button[aria-label="用量"]'))
    const popover = sidebarUsage.querySelector('#sidebar-usage-panel')!
    expect(popover.textContent).toContain('在线')
    expect(popover.querySelector('[data-cloud-available="true"]')?.textContent).toBe('6,820')
    expect(popover.querySelector('[data-cloud-consumed="true"]')?.textContent).toBe('1,450')
    expect(popover.querySelector('[data-cloud-reserved="true"]')?.textContent).toBe('320')
    expect(popover.querySelector('[data-cloud-shared-quota="true"]')?.textContent).toBe('10,000')
    expect(popover.textContent).toContain('计费管理员')
    expect(popover.textContent).not.toMatch(/token|套餐额度|资源包/iu)
  })

  it('TKT-F3-01 (DS1-B5): 429 rate-limit preserves cached balance snapshot and renders "—" (never "0") when uncached', async () => {
    let rateLimitNow = false
    const personalBilling = makeCloudBillingRaw({
      accountId: PERSONAL_ID,
      displayName: '李琳 · 个人',
      kind: 'personal',
      role: 'owner',
      planCode: 'pro_plus',
      available: '4820',
      consumed: '910',
      reserved: '50',
      syncedAt: '2026-12-21T03:10:00.000Z',
    })

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/.sage/cloud-commerce?resource=billing-accounts') {
        return Response.json({ state: 'read', data: MULTI_ACCOUNTS_PROJECTION })
      }
      if (url === '/.sage/cloud-commerce?resource=billing') {
        if (!rateLimitNow) return Response.json({ state: 'read', data: personalBilling })
        return Response.json(
          {
            state: 'refused',
            code: 'PROVISIONING_RATE_LIMITED',
            rateLimited: true,
            retryAfterSeconds: 45,
            cachedSnapshot: null,
          },
          { status: 429 },
        )
      }
      return Response.json({ state: 'refused', code: 'cloud-request-invalid' }, { status: 400 })
    }))

    const cachedPage = await mountNode(createElement(UsageBillingPage, { usage: undefined }))
    expect(cachedPage.querySelector('[data-ledger-available="true"]')?.textContent).toBe('4,820')

    rateLimitNow = true
    const selectorTrigger = cachedPage.querySelector('button[aria-label="切换计费账户"]')
    expect(selectorTrigger).not.toBeNull()

    // Trigger retry via programmatic mount of uncached 429 first, and verify retry on cachedPage preserves 4,820.
    const uncachedFetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/.sage/cloud-commerce?resource=billing-accounts') {
        return Response.json(
          { state: 'refused', code: 'cloud-rate-limited', rateLimited: true, retryAfterSeconds: 30, cachedSnapshot: null },
          { status: 429 },
        )
      }
      return Response.json(
        { state: 'refused', code: 'PROVISIONING_RATE_LIMITED', rateLimited: true, retryAfterSeconds: 30, cachedSnapshot: null },
        { status: 429 },
      )
    })
    vi.stubGlobal('fetch', uncachedFetcher)

    // Re-trigger sync on cachedPage via rate-limit banner after forcing a refresh:
    // First mount a fresh uncached 429 page and verify it renders '—' and NEVER '0'
    const uncachedPage = await mountNode(createElement(UsageBillingPage, { usage: undefined }))
    const rlBanner = uncachedPage.querySelector('[data-rate-limited="true"]')!
    expect(rlBanner).not.toBeNull()
    expect(rlBanner.textContent).toContain('30 秒后重试')
    expect(rlBanner.textContent).toContain('暂无历史余额快照')
    expect(uncachedPage.querySelector('[data-ledger-available="true"]')?.textContent).toBe('—')
    expect(uncachedPage.querySelector('[data-ledger-breakdown="true"]')?.textContent).toBe('本期已消耗 — · 预留冻结 —')

    // Click 稍后重试 on uncachedPage when main now returns 429 WITH cachedSnapshot:
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/.sage/cloud-commerce?resource=billing-accounts') {
        return Response.json({ state: 'read', data: { ...MULTI_ACCOUNTS_PROJECTION, rateLimited: true, retryAfterSeconds: 20 } })
      }
      return Response.json(
        {
          state: 'refused',
          code: 'PROVISIONING_RATE_LIMITED',
          rateLimited: true,
          retryAfterSeconds: 20,
          cachedSnapshot: personalBilling,
        },
        { status: 429 },
      )
    }))
    await click(rlBanner.querySelector('button'))
    expect(uncachedPage.querySelector('[data-rate-limited="true"]')?.textContent).toContain('20 秒后重试')
    expect(uncachedPage.querySelector('[data-rate-limited="true"]')?.textContent).toContain('已保留上次同步余额快照')
    expect(uncachedPage.querySelector('[data-ledger-available="true"]')?.textContent).toBe('4,820')

    // Also verify 25b UsageEntry uncached 429 renders '—' and never '0'
    vi.stubGlobal('fetch', uncachedFetcher)
    const uncachedPopoverHost = await mountNode(createElement(UsageEntry, {}))
    await click(uncachedPopoverHost.querySelector('button[aria-label="用量"]'))
    const pop = uncachedPopoverHost.querySelector('#sidebar-usage-panel')!
    expect(pop.querySelector('[data-rate-limited="true"]')?.textContent).toContain('30 秒后重试')
    expect(pop.querySelector('[data-cloud-available="true"]')?.textContent).toBe('—')
    expect(pop.querySelector('[data-cloud-consumed="true"]')?.textContent).toBe('—')
    expect(pop.querySelector('[data-cloud-reserved="true"]')?.textContent).toBe('—')
  })

  it('TKT-F3-02: switches billing accounts end-to-end across FirstAccountModal, SwitchAccountConfirmModal, fallback dismiss, Sidebar AccountEntry & ProfilePane', async () => {
    let activeId = PERSONAL_ID
    let initialConfirmed = false
    let fallbackNotice: BillingAccountProjection['fallbackNotice'] = {
      previousAccountName: '华东分部 · 企业',
      fallbackAccountName: '李琳 · 个人（Pro+）',
      reason: '授权已失效',
    }
    const postCalls: Array<Record<string, unknown>> = []

    const buildCurrentProjection = (): BillingAccountProjection => ({
      ...MULTI_ACCOUNTS_PROJECTION,
      activeBillingAccountId: activeId,
      initialAccountConfirmed: initialConfirmed,
      needsInitialSelection: !initialConfirmed,
      accountState: initialConfirmed ? 'ready' : 'needs_initial_selection',
      fallbackNotice,
    })

    const buildCurrentBilling = () => (activeId === ENTERPRISE_ID
      ? makeCloudBillingRaw({
          accountId: ENTERPRISE_ID,
          displayName: '众妙跨境 · 企业',
          kind: 'business',
          role: 'billing_admin',
          planCode: 'teams',
          available: '6820',
          consumed: '1450',
          reserved: '320',
          sharedPoolQuota: '10000',
        })
      : makeCloudBillingRaw({
          accountId: PERSONAL_ID,
          displayName: '李琳 · 个人',
          kind: 'personal',
          role: 'owner',
          planCode: 'pro_plus',
          available: '4820',
          consumed: '910',
          reserved: '50',
        }))

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (init?.method === 'POST' && url === '/.sage/cloud-commerce') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        postCalls.push(body)
        if (body.action === 'billing-account-select') {
          activeId = String(body.accountId)
          if (body.confirmInitial === true) initialConfirmed = true
          return Response.json({ state: 'read', data: buildCurrentProjection() })
        }
        if (body.action === 'billing-account-dismiss-fallback') {
          fallbackNotice = null
          return Response.json({ state: 'read', data: buildCurrentProjection() })
        }
      }
      if (url === '/.sage/cloud-commerce?resource=billing-accounts') {
        return Response.json({ state: 'read', data: buildCurrentProjection() })
      }
      if (url === '/.sage/cloud-commerce?resource=billing') {
        return Response.json({ state: 'read', data: buildCurrentBilling() })
      }
      if (url === '/.sage/cloud-commerce?resource=account') {
        return Response.json({ state: 'read', data: { id: 'u-1', displayName: '李琳', email: 'lilin@example.invalid' } })
      }
      return Response.json({ state: 'refused', code: 'cloud-request-invalid' }, { status: 400 })
    }))

    // 1. FirstAccountModal in DesktopShellOverlays persists initial selection to main
    const onConfirmFirstAccount = vi.fn()
    const refreshNow = vi.fn()
    const setNotice = vi.fn()
    const overlays = await mountNode(createElement(DesktopShellOverlays, {
      state: { kind: 'read', runtime: { status: 'ready', message: 'ok', retryable: false } },
      currentPage: '工作流',
      searchOpen: false,
      setSearchOpen: vi.fn(),
      searchTrigger: createRef<HTMLButtonElement>(),
      navigate: vi.fn(),
      setPage: vi.fn(),
      setComposeNew: vi.fn(),
      setSelectedWorkspaceId: vi.fn(),
      setInitialExpertId: vi.fn(),
      setFocusTaskInput: vi.fn(),
      setNotice,
      openMatterFromRoster: vi.fn(),
      openArtifactById: vi.fn(),
      refreshNow,
      billingAccounts: buildCurrentProjection(),
      firstAccountConfirmed: false,
      onConfirmFirstAccount,
      workspaceLocked: false,
      workspaceLockReason: null,
      onUnlockWorkspace: vi.fn(),
    }))
    const radios = [...overlays.querySelectorAll<HTMLButtonElement>('[data-ds1-modal="first-select"] [role="radio"]')]
    expect(radios).toHaveLength(2)
    await click(radios[1]) // pick enterprise
    await click(overlays.querySelector('[data-ds1-modal="first-select"] .primary-button'))
    expect(postCalls[0]).toEqual({
      action: 'billing-account-select',
      accountId: ENTERPRISE_ID,
      confirmInitial: true,
    })
    expect(onConfirmFirstAccount).toHaveBeenCalledTimes(1)
    expect(refreshNow).toHaveBeenCalledTimes(1)

    // 2. DS1-A5a fallback dismiss + DS1-A2/A4 SwitchAccountConfirmModal in UsageBillingPage
    const onRefreshState = vi.fn()
    const usagePage = await mountNode(createElement(UsageBillingPage, {
      usage: undefined,
      billingAccounts: buildCurrentProjection(),
      onRefreshState,
    }))
    expect(usagePage.querySelector('[data-ledger-available="true"]')?.textContent).toBe('6,820')

    const fallbackBanner = usagePage.querySelector('[data-ds1-screen="ds1-a5a"]')!
    expect(fallbackBanner.textContent).toContain('华东分部 · 企业')
    await click([...fallbackBanner.querySelectorAll('button')].find((b) => b.textContent === '知道了'))
    expect(postCalls[1]).toEqual({ action: 'billing-account-dismiss-fallback' })
    expect(usagePage.querySelector('[data-ds1-screen="ds1-a5a"]')).toBeNull()
    expect(onRefreshState).toHaveBeenCalledTimes(1)

    // Switch back from enterprise -> personal via BillingAccountSelector + SwitchAccountConfirmModal
    await click(usagePage.querySelector('button[aria-label="切换计费账户"]'))
    const personalOption = [...usagePage.querySelectorAll<HTMLButtonElement>('[data-ds1-account-popover="true"] [role="option"]')]
      .find((b) => b.textContent?.includes('李琳 · 个人'))!
    await click(personalOption)
    const confirmModal = usagePage.querySelector('[data-ds1-modal="switch-confirm"]')!
    expect(confirmModal.textContent).toContain('李琳 · 个人')
    await click(confirmModal.querySelector('.primary-button'))
    expect(postCalls[2]).toEqual({
      action: 'billing-account-select',
      accountId: PERSONAL_ID,
      confirmInitial: true,
    })
    expect(usagePage.querySelector('[data-ledger-available="true"]')?.textContent).toBe('4,820')
    expect(onRefreshState).toHaveBeenCalledTimes(2)

    // 3. 25 Sidebar AccountEntry switches personal -> enterprise via POST /.sage/cloud-commerce
    const onAccountRefresh = vi.fn(async () => undefined)
    const sidebarAccount = await mountNode(createElement(AccountEntry, {
      account: {
        read: { kind: 'read', state: { auth: 'signed-in', runtime: 'ready', theme: 'system', density: 'comfortable' } },
        busy: false,
        onAction: async () => undefined,
        onRefresh: onAccountRefresh,
      },
      billingAccounts: buildCurrentProjection(),
      navigate: vi.fn(),
      preferences: inertPreferences,
    }))
    await click(sidebarAccount.querySelector('button[aria-label="账号与设置"]'))
    const switcher = sidebarAccount.querySelector('[data-sidebar-account-switcher="true"]')!
    expect(switcher).not.toBeNull()
    const entMenuBtn = [...switcher.querySelectorAll('button')].find((b) => b.textContent?.includes('众妙跨境 · 企业'))!
    await click(entMenuBtn)
    expect(postCalls[3]).toEqual({
      action: 'billing-account-select',
      accountId: ENTERPRISE_ID,
      confirmInitial: true,
    })
    expect(onAccountRefresh).toHaveBeenCalledTimes(1)
    expect(sidebarAccount.querySelector('#sage-account-menu')?.textContent).toContain('可用 6,820')

    // 4. ProfilePane switches enterprise -> personal via POST /.sage/cloud-commerce
    const onProfileRefresh = vi.fn()
    const profileNode = await mountNode(createElement(ProfilePane, {
      account: { auth: 'signed-in', busy: false, onAction: () => undefined },
      onRefreshState: onProfileRefresh,
    }))
    const profileChip = [...profileNode.querySelectorAll<HTMLButtonElement>('[aria-label="快捷切换计费账户"] button')]
      .find((b) => b.textContent?.includes('李琳 · 个人'))!
    await click(profileChip)
    expect(postCalls[4]).toEqual({
      action: 'billing-account-select',
      accountId: PERSONAL_ID,
      confirmInitial: true,
    })
    expect(onProfileRefresh).toHaveBeenCalledTimes(1)
    expect(profileNode.textContent).toContain('4,820 credits')
  })

  it('TKT-F3-02 (79/80/81/DS1-A5c): sends canonical open-website sections and surfaces explicit refusal alerts instead of swallowing errors', async () => {
    const sentBodies: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        sentBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>)
        return Response.json({ state: 'refused', code: 'cloud-website-not-configured' }, { status: 503 })
      }
      return Response.json({ state: 'read', data: null })
    }))

    // Rejects unknown section client-side without firing a 400 request
    const invalidOutcome = await openDesktopCloudWebsite('https://untrusted.example' as never)
    expect(invalidOutcome).toEqual({ ok: false, code: 'cloud-request-invalid' })
    expect(sentBodies).toHaveLength(0)

    // DesktopSettingsView on enterprise pane (even without usageBilling.navigate!)
    const settingsView = await mountNode(createElement(DesktopSettingsView, {
      initialPane: 'enterprise-members',
    }))
    await click(settingsView.querySelector('button[aria-label="前往官网企业控制台"]'))
    expect(sentBodies[0]).toEqual({ action: 'open-website', section: 'enterprise-members' })
    const membersAlert = settingsView.querySelector('[role="alert"][data-reason="cloud-website-not-configured"]')!
    expect(membersAlert).not.toBeNull()
    expect(membersAlert.textContent).toContain('官网企业控制台未能打开')

    // Switch to quota tab (80)
    const quotaTab = [...settingsView.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((t) => t.textContent === '额度分配')!
    await click(quotaTab)
    await click(settingsView.querySelector('button[aria-label="前往官网管理共享额度"]'))
    expect(sentBodies[1]).toEqual({ action: 'open-website', section: 'enterprise-quota' })
    expect(settingsView.querySelector('[role="alert"][data-reason="cloud-website-not-configured"]')).not.toBeNull()

    // Switch to offboarding tab (81)
    const offboardTab = [...settingsView.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((t) => t.textContent === '离职交接')!
    await click(offboardTab)
    await click(settingsView.querySelector('button[aria-label="前往官网企业控制台办理交接"]'))
    expect(sentBodies[2]).toEqual({ action: 'open-website', section: 'enterprise-offboarding' })
    expect(settingsView.querySelector('[role="alert"][data-reason="cloud-website-not-configured"]')).not.toBeNull()

    // DS1-A5c in UsageBillingPage (none_available -> 前往官网开通) surfaces refusal alert
    const noAcctPage = await mountNode(createElement(UsageBillingPage, {
      usage: undefined,
      billingAccounts: {
        accounts: [],
        activeBillingAccountId: null,
        initialAccountConfirmed: true,
        accountState: 'none_available',
        needsInitialSelection: false,
        fallbackNotice: null,
      },
    }))
    const openSiteBtn = [...noAcctPage.querySelectorAll('button')].find((b) => b.textContent === '前往官网开通')!
    await click(openSiteBtn)
    expect(sentBodies[3]).toEqual({ action: 'open-website', section: 'billing-credits' })
    const billingAlert = noAcctPage.querySelector('[role="alert"][data-reason="cloud-website-not-configured"]')!
    expect(billingAlert).not.toBeNull()
    expect(billingAlert.textContent).toContain('官网计费页面未能打开')
  })
})
