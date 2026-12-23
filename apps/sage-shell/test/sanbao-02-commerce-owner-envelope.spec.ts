import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createRootEligibility } from '../src/base/root-eligibility.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createTokenVault, type TokenVault } from '../src/main/authority/token-vault.js'
import { BILLING_ACCOUNT_STATE_SCHEMA, createBillingAccountStore } from '../src/main/commerce/billing-account-store.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
import {
  COMMERCE_OWNER_ENVELOPE_SCHEMA,
  LEGACY_UNOWNED_OWNER_KEY,
  computeCommerceOwnerKey,
  ownerIdentityFromVault,
  type CommerceOwnerIdentity,
} from '../src/main/commerce/owner-envelope.js'
import { purgeCommerceSessionResidue } from '../src/main/commerce/session-residue.js'
import {
  SIGNUP_QUEUED_LOCAL_RECEIPT_TEXT,
  STORE_SIGNUPS_LEDGER_SCHEMA,
  createStoreWorkflowCatalogStore,
} from '../src/main/commerce/store-catalog-and-signups.js'
import { FramePolicy } from '../src/main/shell/frame-policy.js'

const roots: string[] = []

function freshRoot(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  roots.push(dir)
  return dir
}

function signInAccount(
  vault: TokenVault,
  input: CommerceOwnerIdentity & { readonly handle: string },
): void {
  if (vault.status() !== 'signed-out') vault.signOut()
  const flow = vault.beginPending()
  expect(flow).not.toBeNull()
  expect(vault.signIn(flow!, {
    accessToken: 'fixture-access',
    idToken: 'fixture-id',
    displayName: 'Fixture User',
    identityHandle: input.handle,
    issuer: input.issuer,
    authenticatedAt: '2026-12-21T00:00:00Z',
    expiresAt: '2099-01-01T00:00:00Z',
    verifiedClaims: { issuer: input.issuer, subject: input.subject, audience: [] },
  })).toBe(true)
}

function cloudBilling(
  accountId: string,
  displayName: string,
  available: string,
  kind: 'personal' | 'enterprise' = 'personal',
) {
  return {
    account: { id: accountId, displayName, email: `${accountId}@example.test` },
    accountContext: {
      accountId,
      kind,
      rawKind: kind,
      tenantId: accountId,
      tenantName: displayName,
      role: kind === 'enterprise' ? 'admin' as const : 'owner' as const,
      rawRole: kind === 'enterprise' ? 'admin' as const : 'owner' as const,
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

function readyFrame(): FramePolicy {
  const policy = new FramePolicy({ onContamination: () => {} })
  policy.ownedNavigationIntent('dsh-app://app/index.html')
  policy.onNavigationCommitted({ isMainFrame: true, url: 'dsh-app://app/index.html', singleFrameTree: true })
  return policy
}

afterEach(() => {
  vi.restoreAllMocks()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('SANBAO-02: commerce owner envelope isolation and real session-residue purge', () => {
  it('derives ownerKey = sha256(issuer|subject) and separates same subject across different issuers', () => {
    const vault = createTokenVault({ mintSessionRef: () => 'sess-1' })
    signInAccount(vault, { issuer: 'https://idp-a.example.test', subject: 'shared-subject', handle: 'handle-a' })
    const ownerA = ownerIdentityFromVault(vault)
    signInAccount(vault, { issuer: 'https://idp-b.example.test', subject: 'shared-subject', handle: 'handle-a' })
    const ownerB = ownerIdentityFromVault(vault)

    expect(ownerA).toEqual({ issuer: 'https://idp-a.example.test', subject: 'shared-subject' })
    expect(ownerB).toEqual({ issuer: 'https://idp-b.example.test', subject: 'shared-subject' })
    expect(computeCommerceOwnerKey(ownerA!)).not.toBe(computeCommerceOwnerKey(ownerB!))

    vault.signOut()
    expect(ownerIdentityFromVault(vault)).toBeNull()
  })

  it('keeps billing account state owner-scoped across A -> B -> A without leaks or slot loss', () => {
    const root = freshRoot('sage-owner-billing-')
    const vault = createTokenVault({ mintSessionRef: () => 'sess-billing' })
    const store = createBillingAccountStore({
      sageRoot: root,
      resolveOwner: () => ownerIdentityFromVault(vault),
    })
    const ownerA: CommerceOwnerIdentity = { issuer: 'https://idp-a.example.test', subject: 'sub-a' }
    const ownerB: CommerceOwnerIdentity = { issuer: 'https://idp-a.example.test', subject: 'sub-b' }

    signInAccount(vault, { ...ownerA, handle: 'handle-a' })
    store.reconcileRemoteAccounts({
      accounts: [{ id: 'acct-a', name: 'Alice Personal', kind: 'personal', role: 'owner', status: 'active', availableCredits: 320 }],
    })
    store.selectAccount({ accountId: 'acct-a', confirmInitial: true })
    store.recordBillingSnapshot(cloudBilling('acct-a', 'Alice Personal', '320'))

    signInAccount(vault, { ...ownerB, handle: 'handle-b' })
    expect(store.activeAccountId()).toBeNull()
    expect(store.readProjection()).toBeNull()
    expect(store.readCachedBilling('acct-a')).toBeNull()
    store.reconcileRemoteAccounts({
      accounts: [{ id: 'acct-b', name: 'Bob Enterprise', kind: 'enterprise', role: 'admin', status: 'active', availableCredits: 6400 }],
    })
    store.selectAccount({ accountId: 'acct-b', confirmInitial: true })
    store.recordBillingSnapshot(cloudBilling('acct-b', 'Bob Enterprise', '6400', 'enterprise'))

    signInAccount(vault, { ...ownerA, handle: 'handle-a' })
    expect(store.activeAccountId()).toBe('acct-a')
    expect(store.readProjection()?.accounts.map((entry) => entry.accountId)).toEqual(['acct-a'])
    expect(store.readCachedBilling('acct-a')?.credits.available).toBe('320')
    expect(store.readCachedBilling('acct-b')).toBeNull()

    const disk = JSON.parse(readFileSync(join(root, 'commerce', 'billing-account-state.v1.json'), 'utf8')) as {
      schemaVersion: string
      owners: Record<string, { payload: { accounts: Array<{ accountId: string }> } }>
    }
    expect(disk.schemaVersion).toBe(COMMERCE_OWNER_ENVELOPE_SCHEMA)
    expect(Object.keys(disk.owners).sort()).toEqual([computeCommerceOwnerKey(ownerA), computeCommerceOwnerKey(ownerB)].sort())
    expect(disk.owners[computeCommerceOwnerKey(ownerA)]?.payload.accounts[0]?.accountId).toBe('acct-a')
    expect(disk.owners[computeCommerceOwnerKey(ownerB)]?.payload.accounts[0]?.accountId).toBe('acct-b')

    // Logout leaves owner slots on disk but never exposes them as unowned/legacy data.
    vault.signOut()
    expect(store.activeAccountId()).toBeNull()
    expect(store.readProjection()).toBeNull()
    expect(Object.keys(disk.owners)).toHaveLength(2)
  })

  it('keeps legacy pre-envelope files under legacy-unowned, never assigns them to a login, and never auto-flushes', async () => {
    const root = freshRoot('sage-owner-legacy-')
    mkdirSync(join(root, 'commerce'), { recursive: true })
    const legacyBilling = {
      schemaVersion: BILLING_ACCOUNT_STATE_SCHEMA,
      updatedAt: '2026-12-20T00:00:00.000Z',
      accounts: [{
        accountId: 'legacy-acct',
        kind: 'personal',
        displayName: 'Legacy Personal',
        planLabel: '个人账户',
        role: 'owner',
        availableCredits: 10,
        status: 'active',
      }],
      activeBillingAccountId: 'legacy-acct',
      initialAccountConfirmed: true,
      fallbackNotice: null,
      lastSyncedAt: null,
      cachedBillingByAccountId: {},
    }
    const legacySignups = {
      schemaVersion: STORE_SIGNUPS_LEDGER_SCHEMA,
      updatedAt: '2026-12-20T00:00:00.000Z',
      entries: [{
        workflow: 'storyboard',
        uiSlug: 'product-storyboard',
        notify: true,
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
        syncState: 'queued_local',
        receiptText: SIGNUP_QUEUED_LOCAL_RECEIPT_TEXT,
      }],
    }
    writeFileSync(join(root, 'commerce', 'billing-account-state.v1.json'), JSON.stringify(legacyBilling, null, 2))
    writeFileSync(join(root, 'commerce', 'store-signups.v1.json'), JSON.stringify(legacySignups, null, 2))

    const submit = vi.fn(async (entry: { readonly workflow: string; readonly notify: boolean }) => ({
      state: 'read' as const,
      data: {
        workflow: entry.workflow,
        uiSlug: `ui-${entry.workflow}`,
        notify: entry.notify,
        created_at: '2026-12-21T00:00:00.000Z',
        created: false,
      },
    }))

    // Unnamed/unowned mode can still read the legacy schema for fallback, but never auto-flushes it.
    const unownedBilling = createBillingAccountStore({ sageRoot: root })
    expect(unownedBilling.activeAccountId()).toBe('legacy-acct')
    const unownedCatalog = createStoreWorkflowCatalogStore({ sageRoot: root })
    expect(unownedCatalog.readSignups()).toEqual([expect.objectContaining({ workflow: 'storyboard', syncState: 'queued_local' })])
    await expect(unownedCatalog.flushPendingSignups(submit)).resolves.toBe(0)
    expect(submit).not.toHaveBeenCalled()

    // A logged-in owner must not inherit legacy rows.
    const vault = createTokenVault({ mintSessionRef: () => 'sess-legacy' })
    signInAccount(vault, { issuer: 'https://idp-a.example.test', subject: 'sub-a', handle: 'handle-a' })
    const ownerA = ownerIdentityFromVault(vault)!
    const ownerKeyA = computeCommerceOwnerKey(ownerA)
    const resolveOwner = () => ownerIdentityFromVault(vault)
    const namedBilling = createBillingAccountStore({ sageRoot: root, resolveOwner })
    const namedCatalog = createStoreWorkflowCatalogStore({ sageRoot: root, resolveOwner })
    expect(namedBilling.activeAccountId()).toBeNull()
    expect(namedBilling.readProjection()).toBeNull()
    expect(namedCatalog.readSignups()).toEqual([])
    await expect(namedCatalog.flushPendingSignups(submit)).resolves.toBe(0)
    expect(submit).not.toHaveBeenCalled()

    // First named write preserves the legacy document in the legacy-unowned slot.
    namedCatalog.queueLocalSignup({ workflow: 'ad-diagnosis', notify: false })
    namedBilling.reconcileRemoteAccounts({
      accounts: [{ id: 'owner-a-acct', name: 'Owner A', kind: 'personal', role: 'owner', status: 'active' }],
    })
    const billingDisk = JSON.parse(readFileSync(join(root, 'commerce', 'billing-account-state.v1.json'), 'utf8')) as {
      schemaVersion: string
      owners: Record<string, { payload: Record<string, unknown> }>
    }
    expect(billingDisk.schemaVersion).toBe(COMMERCE_OWNER_ENVELOPE_SCHEMA)
    expect(billingDisk.owners[LEGACY_UNOWNED_OWNER_KEY]?.payload).toMatchObject({ activeBillingAccountId: 'legacy-acct' })
    expect(billingDisk.owners[ownerKeyA]?.payload).toMatchObject({ accounts: [expect.objectContaining({ accountId: 'owner-a-acct' })] })

    const signupsDisk = JSON.parse(readFileSync(join(root, 'commerce', 'store-signups.v1.json'), 'utf8')) as {
      schemaVersion: string
      owners: Record<string, { payload: { entries: Array<{ workflow: string; syncState: string }> } }>
    }
    expect(signupsDisk.schemaVersion).toBe(COMMERCE_OWNER_ENVELOPE_SCHEMA)
    expect(signupsDisk.owners[LEGACY_UNOWNED_OWNER_KEY]?.payload.entries[0]).toMatchObject({ workflow: 'storyboard', syncState: 'queued_local' })
    expect(signupsDisk.owners[ownerKeyA]?.payload.entries.map((entry) => entry.workflow)).toEqual(['ad-diagnosis'])

    // Legacy-unowned remains readable for unowned fallback and still never auto-flushes.
    expect(createStoreWorkflowCatalogStore({ sageRoot: root }).readSignups().map((entry) => entry.workflow)).toEqual(['storyboard'])
    await expect(createStoreWorkflowCatalogStore({ sageRoot: root }).flushPendingSignups(submit)).resolves.toBe(0)
    expect(submit).not.toHaveBeenCalled()
  })

  it('flushes queued signups only for the current named owner across A -> B(same subject other issuer) -> logout -> A', async () => {
    const root = freshRoot('sage-owner-flush-')
    const vault = createTokenVault({ mintSessionRef: () => 'sess-flush' })
    const catalog = createStoreWorkflowCatalogStore({
      sageRoot: root,
      resolveOwner: () => ownerIdentityFromVault(vault),
    })
    const ownerA: CommerceOwnerIdentity = { issuer: 'https://idp-a.example.test', subject: 'same-subject' }
    const ownerB: CommerceOwnerIdentity = { issuer: 'https://idp-b.example.test', subject: 'same-subject' }
    const submitted: Array<{ workflow: string; notify: boolean }> = []
    const submitRemote = vi.fn(async (entry: { readonly workflow: string; readonly notify: boolean }) => {
      submitted.push({ workflow: entry.workflow, notify: entry.notify })
      return {
        state: 'read' as const,
        data: {
          workflow: entry.workflow,
          uiSlug: `ui-${entry.workflow}`,
          notify: entry.notify,
          created_at: '2026-12-21T00:00:00.000Z',
          created: false,
        },
      }
    })

    signInAccount(vault, { ...ownerA, handle: 'handle-a' })
    catalog.queueLocalSignup({ workflow: 'storyboard', notify: true })
    expect(catalog.readSignups()).toEqual([expect.objectContaining({ workflow: 'storyboard', syncState: 'queued_local' })])

    // B has the same subject under another issuer: it must not read, flush or overwrite A's queue.
    signInAccount(vault, { ...ownerB, handle: 'handle-a' })
    expect(catalog.readSignups()).toEqual([])
    await expect(catalog.flushPendingSignups(submitRemote)).resolves.toBe(0)
    expect(submitRemote).not.toHaveBeenCalled()

    catalog.queueLocalSignup({ workflow: 'ad-diagnosis', notify: false })
    await expect(catalog.flushPendingSignups(submitRemote)).resolves.toBe(1)
    expect(submitted).toEqual([{ workflow: 'ad-diagnosis', notify: false }])
    expect(catalog.readSignups().map((entry) => [entry.workflow, entry.syncState])).toEqual([['ad-diagnosis', 'synced']])

    // Logout: unowned flush must not send A's queued item or expose B/A rows.
    vault.signOut()
    expect(catalog.readSignups()).toEqual([])
    await expect(catalog.flushPendingSignups(submitRemote)).resolves.toBe(0)
    expect(submitRemote).toHaveBeenCalledTimes(1)

    // Back to A: only A's still-queued signup flushes, exactly once.
    signInAccount(vault, { ...ownerA, handle: 'handle-a' })
    expect(catalog.readSignups().map((entry) => [entry.workflow, entry.syncState])).toEqual([['storyboard', 'queued_local']])
    await expect(catalog.flushPendingSignups(submitRemote)).resolves.toBe(1)
    expect(submitted).toEqual([
      { workflow: 'ad-diagnosis', notify: false },
      { workflow: 'storyboard', notify: true },
    ])
    expect(catalog.readSignups().map((entry) => [entry.workflow, entry.syncState])).toEqual([['storyboard', 'synced']])
    await expect(catalog.flushPendingSignups(submitRemote)).resolves.toBe(0)
  })

  it('purges session residue inside $SAGE_ROOT and reports path-jail / remove failures honestly', () => {
    const root = freshRoot('sage-purge-root-')
    const outside = freshRoot('sage-purge-outside-')
    mkdirSync(join(root, 'cache'), { recursive: true })
    mkdirSync(join(root, 'pending-inputs'), { recursive: true })
    mkdirSync(join(root, 'commerce'), { recursive: true })
    writeFileSync(join(root, 'cache', 'temp.bin'), 'residue')
    writeFileSync(join(root, 'pending-inputs', 'draft.txt'), 'residue')
    writeFileSync(join(root, 'commerce', 'billing-account-state.v1.json'), '{"durable":true}')
    writeFileSync(join(outside, 'secret.txt'), 'outside')
    symlinkSync(join(outside, 'secret.txt'), join(root, 'cache', 'escape'))

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const memoryCleared = vi.fn(() => true)
    const result = purgeCommerceSessionResidue({ reason: 'logout', sageRoot: root, clearMemory: memoryCleared })
    expect(memoryCleared).toHaveBeenCalledTimes(1)
    expect(errorSpy).toHaveBeenCalled()
    expect(result).toMatchObject({ reason: 'logout', complete: false, memoryCleared: true })
    expect(result?.removedPaths).toEqual(expect.arrayContaining([
      join(root, 'cache', 'temp.bin'),
      join(root, 'pending-inputs', 'draft.txt'),
    ]))
    expect(result?.failedPaths).toEqual([{ path: join(root, 'cache', 'escape'), code: 'PathJailError' }])
    expect(existsSync(join(outside, 'secret.txt'))).toBe(true)
    expect(existsSync(join(root, 'commerce', 'billing-account-state.v1.json'))).toBe(true)

    mkdirSync(join(root, 'scratch'), { recursive: true })
    writeFileSync(join(root, 'scratch', 'draft.txt'), 'residue')
    const failedRemove = purgeCommerceSessionResidue({
      reason: 'token-revoked',
      sageRoot: root,
      clearMemory: () => false,
      remove: () => { throw new Error('remove-failed') },
    })
    expect(failedRemove).toMatchObject({ reason: 'token-revoked', complete: false, memoryCleared: false })
    expect(failedRemove?.failedPaths.some((entry) => entry.code === 'Error')).toBe(true)
  })

  it('clears session memory and purges residue on desktop-token-revoked', async () => {
    const root = freshRoot('sage-revoke-purge-')
    mkdirSync(join(root, 'cache'), { recursive: true })
    mkdirSync(join(root, 'scratch'), { recursive: true })
    mkdirSync(join(root, 'commerce'), { recursive: true })
    writeFileSync(join(root, 'cache', 'session.bin'), 'residue')
    writeFileSync(join(root, 'scratch', 'draft.txt'), 'residue')
    writeFileSync(join(root, 'commerce', 'billing-account-state.v1.json'), '{"durable":true}')

    const vault = createTokenVault({ mintSessionRef: () => 'sess-revoked' })
    signInAccount(vault, { issuer: 'https://idp-a.example.test', subject: 'sub-a', handle: 'handle-a' })
    const rootEligibility = createRootEligibility()
    rootEligibility.activate(root)
    const clearCachedPlans = vi.fn()
    const onSessionResiduePurged = vi.fn()
    const service = createCloudCommerceSessionService({
      isPackaged: false,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://commerce.example.test' },
      sageRoot: root,
      vault,
      rootEligibility,
      identitySessions: { ensureFresh: async () => ({ state: 'fresh' as const }) },
      openExternal: async () => undefined,
      fetchImpl: async () => new Response(
        JSON.stringify({ state: 'refused', code: 'desktop-token-revoked' }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      ),
      accessPlanHandlers: { clearCachedPlans } as never,
      onSessionResiduePurged,
    })

    const response = await service.read({ resource: 'billing-accounts' })
    expect(response.status).toBe(200)
    expect(vault.identitySession()).toBeNull()
    expect(clearCachedPlans).toHaveBeenCalledTimes(1)
    expect(onSessionResiduePurged).toHaveBeenCalledTimes(1)
    expect(onSessionResiduePurged.mock.calls[0]?.[0]).toMatchObject({
      reason: 'token-revoked',
      complete: true,
      memoryCleared: true,
    })
    expect(existsSync(join(root, 'cache', 'session.bin'))).toBe(false)
    expect(existsSync(join(root, 'scratch', 'draft.txt'))).toBe(false)
    expect(existsSync(join(root, 'commerce', 'billing-account-state.v1.json'))).toBe(true)
    expect(service.clearSessionMemory()).toBe(true)
  })

  it('runs real purgeSessionResidue on app-service logout and surfaces incomplete purge + path-jail failures', async () => {
    const root = freshRoot('sage-logout-purge-')
    const outside = freshRoot('sage-logout-outside-')
    mkdirSync(join(root, 'cache'), { recursive: true })
    mkdirSync(join(root, 'commerce'), { recursive: true })
    writeFileSync(join(root, 'cache', 'temp.bin'), 'residue')
    writeFileSync(join(root, 'commerce', 'billing-account-state.v1.json'), '{"durable":true}')

    const makeProviders = (input: { readonly clearSessionMemory?: () => boolean }) => createSageAppServiceProviders({
      viewState: null,
      vault: {
        status: () => 'signed-out',
        snapshot: () => ({ status: 'signed-out', displayName: null }),
        signOut: vi.fn(),
        identitySession: () => null,
        refreshMaterial: () => null,
        sessionLease: () => null,
      } as never,
      adapter: {
        startLogin: vi.fn(async () => ({ ok: true as const, displayName: 'Fixture' })),
        revokeRefreshToken: vi.fn(async () => undefined),
      } as never,
      callerBinding: { correlation: 'c-logout', frameGeneration: 1, sessionRef: null, readPolicyBound: true },
      framePolicySnapshot: () => readyFrame().snapshot(),
      sagePaths: { root } as never,
      ...(input.clearSessionMemory === undefined ? {} : { clearSessionMemory: input.clearSessionMemory }),
    })

    const clearSessionMemory = vi.fn(() => true)
    const first = await makeProviders({ clearSessionMemory }).logout()
    expect(await first.json()).toEqual({ auth: 'signed-out' })
    expect(clearSessionMemory).toHaveBeenCalledTimes(1)
    expect(existsSync(join(root, 'cache', 'temp.bin'))).toBe(false)
    expect(existsSync(join(root, 'commerce', 'billing-account-state.v1.json'))).toBe(true)

    // Incomplete memory clear is surfaced honestly in the logout response.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const incomplete = await makeProviders({ clearSessionMemory: () => false }).logout()
    expect(await incomplete.json()).toEqual({
      auth: 'signed-out',
      residuePurge: { complete: false, failedPaths: [] },
    })

    // Path-jail refusal is surfaced honestly, and the outside target is not deleted.
    writeFileSync(join(outside, 'secret.txt'), 'outside')
    symlinkSync(join(outside, 'secret.txt'), join(root, 'cache', 'escape'))
    const jailed = await makeProviders({ clearSessionMemory: () => true }).logout()
    const jailedBody = await jailed.json() as {
      auth: string
      residuePurge: { complete: boolean; failedPaths: Array<{ path: string; code: string }> }
    }
    expect(jailedBody.auth).toBe('signed-out')
    expect(jailedBody.residuePurge.complete).toBe(false)
    expect(jailedBody.residuePurge.failedPaths).toEqual([
      { path: join(root, 'cache', 'escape'), code: 'PathJailError' },
    ])
    expect(existsSync(join(outside, 'secret.txt'))).toBe(true)
    expect(errorSpy).toHaveBeenCalled()
  })

  it('purges session residue when app-service login switches away from a local-byok account', async () => {
    const root = freshRoot('sage-switch-purge-')
    mkdirSync(join(root, 'cache'), { recursive: true })
    writeFileSync(join(root, 'cache', 'adhoc.bin'), 'residue')
    const signOut = vi.fn()
    const clearSessionMemory = vi.fn(() => true)
    const startLogin = vi.fn(async () => ({ ok: true as const, displayName: 'Cloud User' }))
    const providers = createSageAppServiceProviders({
      viewState: null,
      vault: {
        status: () => 'signed-in',
        snapshot: () => ({ status: 'signed-in', displayName: '本机密钥模式' }),
        signOut,
        identitySession: () => ({
          sessionRef: 'sess-local',
          iss: 'urn:sage:local-byok',
          issuer: 'urn:sage:local-byok',
          identityHandle: 'identity:local-byok-operator',
          displayName: '本机密钥模式',
          authenticatedAt: '2026-12-21T00:00:00Z',
          expiresAt: '2099-01-01T00:00:00Z',
        }),
        refreshMaterial: () => null,
        sessionLease: () => null,
      } as never,
      adapter: { startLogin, revokeRefreshToken: vi.fn(async () => undefined) } as never,
      callerBinding: { correlation: 'c-switch', frameGeneration: 1, sessionRef: null, readPolicyBound: true },
      framePolicySnapshot: () => readyFrame().snapshot(),
      sagePaths: { root } as never,
      clearSessionMemory,
    })

    const response = await providers.login()
    expect(await response.json()).toEqual({ auth: 'signed-in', displayName: 'Cloud User' })
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(startLogin).toHaveBeenCalledTimes(1)
    expect(clearSessionMemory).toHaveBeenCalledTimes(1)
    expect(existsSync(join(root, 'cache', 'adhoc.bin'))).toBe(false)
  })
})
