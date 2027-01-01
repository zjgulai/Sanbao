/**
 * Wave F3 (ADR-0700 · TKT-F3-01 + TKT-F3-02):
 * Main-owned persistence & reconciliation for multi-billing accounts (`activeBillingAccountId`,
 * `initialAccountConfirmed`), automatic personal-account fallback (`DS1-A5a` `fallbackNotice`),
 * and per-account cached `CloudBilling` snapshots preserved across HTTP `429` rate limits.
 *
 * File location: `$SAGE_ROOT/commerce/billing-account-state.v1.json` (`0700` dir, `0600` file,
 * created lazily on first mutation/sync so untouched roots stay zero-write).
 */
import { join } from 'node:path'

import { resolveCommerceOwner, readOwnerSlot, writeOwnerSlot, type CommerceOwnerIdentity, type ResolvedCommerceOwner } from './owner-envelope.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'
import { isRecord } from '../../base/record.js'
import {
  normalizeBillingAccountKind,
  normalizeBillingAccountRole,
  parseBillingAccountProjection,
  resolveBillingAccountState,
  sanitizeActivationUrl,
  type BillingAccountEntry,
  type BillingAccountProjection,
  type BillingAccountStatus,
  type BillingFallbackNotice,
} from '../../domain/billing-account-state.js'
import type { CloudBilling } from './cloud-commerce-client.js'
import type { DesktopStoreAccounts } from './desktop-store-client.js'

export const BILLING_ACCOUNT_STATE_SCHEMA = 'sage.commerce.billing-account-state.v1' as const
const COMMERCE_SUBDIR = 'commerce'
const STATE_FILENAME = 'billing-account-state.v1.json'
const MAX_STATE_BYTES = 512 * 1024
const MAX_CACHED_ACCOUNTS = 16
const ephemeralUnlinkedByOwner = new Map<string, { readonly activationUrl?: string }>()

export type CachedCloudBillingSnapshot = CloudBilling & {
  readonly syncedAt: string
  readonly lastSyncedAt: string
}

interface PersistedBillingAccountDocument {
  readonly schemaVersion: typeof BILLING_ACCOUNT_STATE_SCHEMA
  readonly updatedAt: string
  readonly accounts: readonly BillingAccountEntry[]
  readonly activeBillingAccountId: string | null
  readonly initialAccountConfirmed: boolean
  readonly fallbackNotice: BillingFallbackNotice | null
  readonly lastSyncedAt: string | null
  readonly cachedBillingByAccountId: Readonly<Record<string, CachedCloudBillingSnapshot>>
}

export interface BillingAccountStoreDeps {
  readonly sageRoot: string
  readonly now?: () => string
  readonly resolveOwner?: () => CommerceOwnerIdentity | null
}

export interface BillingAccountPersistenceStore {
  readonly activeAccountId: () => string | null
  readonly readProjection: (options?: {
    readonly includeEmpty?: boolean
    readonly syncState?: 'ok' | 'failed' | 'auth_error'
    readonly syncErrorKind?: 'signed_out' | 'token_expired' | 'desktop-token-revoked' | 'website_unlinked' | 'network_failed' | 'upgrade_required'
    readonly activationUrl?: string
  }) => BillingAccountProjection | null
  readonly selectAccount: (input: {
    readonly accountId: string
    readonly confirmInitial?: boolean
  }) => BillingAccountProjection
  readonly dismissFallbackNotice: () => BillingAccountProjection
  readonly reconcileRemoteAccounts: (remote: DesktopStoreAccounts) => BillingAccountProjection
  readonly handleAccountRefusalFallback: (
    failedAccountId: string | null,
    refusalCode: string,
  ) => BillingAccountProjection | null
  readonly invalidateSnapshot: (accountId?: string | null) => void
  readonly recordBillingSnapshot: (billing: CloudBilling) => CachedCloudBillingSnapshot
  readonly readCachedBilling: (accountId?: string | null) => CachedCloudBillingSnapshot | null
  readonly recordWebsiteUnlinked?: (activationUrl?: string) => void
  readonly clearWebsiteUnlinked?: () => void
}

function resolveStateFilePath(sageRoot: string): string {
  const dir = join(sageRoot, COMMERCE_SUBDIR)
  return join(dir, STATE_FILENAME)
}

function parseCreditNumber(raw: string | undefined): number | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null
  const num = Number(raw)
  return Number.isFinite(num) ? num : null
}

function emptyDocument(nowIso: string): PersistedBillingAccountDocument {
  return {
    schemaVersion: BILLING_ACCOUNT_STATE_SCHEMA,
    updatedAt: nowIso,
    accounts: [],
    activeBillingAccountId: null,
    initialAccountConfirmed: false,
    fallbackNotice: null,
    lastSyncedAt: null,
    cachedBillingByAccountId: {},
  }
}

function parseCachedBillingMap(raw: unknown): Readonly<Record<string, CachedCloudBillingSnapshot>> {
  if (!isRecord(raw)) return {}
  const out: Record<string, CachedCloudBillingSnapshot> = {}
  let count = 0
  for (const [accountId, entry] of Object.entries(raw)) {
    if (count >= MAX_CACHED_ACCOUNTS) break
    if (!isRecord(entry) || !isRecord(entry.account) || !isRecord(entry.credits) || !isRecord(entry.capabilities)) continue
    if (typeof entry.account.id !== 'string' || typeof entry.account.displayName !== 'string') continue
    if (typeof entry.credits.available !== 'string' || !Array.isArray(entry.subscriptions)) continue
    const syncedAt = typeof entry.syncedAt === 'string'
      ? entry.syncedAt
      : typeof entry.lastSyncedAt === 'string'
        ? entry.lastSyncedAt
        : ''
    if (syncedAt === '') continue
    out[accountId] = {
      ...(entry as unknown as CloudBilling),
      syncedAt,
      lastSyncedAt: syncedAt,
    }
    count += 1
  }
  return out
}

function parsePersistedDocument(raw: unknown, nowIso: string): PersistedBillingAccountDocument | null {
  if (!isRecord(raw) || raw.schemaVersion !== BILLING_ACCOUNT_STATE_SCHEMA) return null
  const parsedProjection = parseBillingAccountProjection({
    accounts: Array.isArray(raw.accounts) ? raw.accounts : [],
    activeBillingAccountId: typeof raw.activeBillingAccountId === 'string' ? raw.activeBillingAccountId : null,
    initialAccountConfirmed: raw.initialAccountConfirmed === true,
    ...(isRecord(raw.fallbackNotice) ? { fallbackNotice: raw.fallbackNotice } : {}),
    ...(typeof raw.lastSyncedAt === 'string' || raw.lastSyncedAt === null ? { lastSyncedAt: raw.lastSyncedAt } : {}),
  })
  if (parsedProjection === null) return null
  const fallbackNotice = isRecord(raw.fallbackNotice)
    && typeof raw.fallbackNotice.previousAccountName === 'string'
    && typeof raw.fallbackNotice.fallbackAccountName === 'string'
    && typeof raw.fallbackNotice.reason === 'string'
    ? {
        previousAccountName: raw.fallbackNotice.previousAccountName,
        fallbackAccountName: raw.fallbackNotice.fallbackAccountName,
        reason: raw.fallbackNotice.reason,
      }
    : null
  return {
    schemaVersion: BILLING_ACCOUNT_STATE_SCHEMA,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso,
    accounts: parsedProjection.accounts,
    activeBillingAccountId: typeof raw.activeBillingAccountId === 'string' ? raw.activeBillingAccountId : null,
    initialAccountConfirmed: raw.initialAccountConfirmed === true,
    fallbackNotice,
    lastSyncedAt: typeof raw.lastSyncedAt === 'string' ? raw.lastSyncedAt : null,
    cachedBillingByAccountId: parseCachedBillingMap(raw.cachedBillingByAccountId),
  }
}

export function projectSellerBilling<T extends CloudBilling>(billing: T): T {
  const context = billing.accountContext
  return {
    ...billing,
    account: { ...billing.account, displayName: sanitizeSellerOutputText(billing.account.displayName) },
    ...(context != null && typeof context.tenantName === 'string'
      ? { accountContext: { ...context, tenantName: sanitizeSellerOutputText(context.tenantName) } }
      : {}),
  }
}

function buildProjectionFromDoc(
  doc: PersistedBillingAccountDocument,
  options?: {
    readonly syncState?: 'ok' | 'failed' | 'auth_error'
    readonly syncErrorKind?: 'signed_out' | 'token_expired' | 'desktop-token-revoked' | 'website_unlinked' | 'network_failed' | 'upgrade_required'
    readonly activationUrl?: string
  },
): BillingAccountProjection {
  const derived = resolveBillingAccountState({
    accounts: doc.accounts,
    activeBillingAccountId: doc.activeBillingAccountId,
    initialAccountConfirmed: doc.initialAccountConfirmed,
  })
  const fallbackNotice = doc.fallbackNotice ?? derived.fallbackNotice
  const accountState = fallbackNotice !== null && derived.accountState === 'ready'
    ? 'fallback_personal'
    : derived.accountState
  const activeBillingAccountId = doc.accounts.length === 0
    ? doc.activeBillingAccountId
    : derived.activeBillingAccountId
  const syncState = options?.syncState ?? 'ok'
  const activationUrl = sanitizeActivationUrl(options?.activationUrl)
  return {
    accounts: doc.accounts.map((account) => ({
      ...account,
      displayName: sanitizeSellerOutputText(account.displayName),
      planLabel: sanitizeSellerOutputText(account.planLabel),
      ...(typeof account.disabledReason === 'string' ? { disabledReason: sanitizeSellerOutputText(account.disabledReason) } : {}),
    })),
    activeBillingAccountId,
    initialAccountConfirmed: doc.initialAccountConfirmed,
    accountState,
    needsInitialSelection: derived.needsInitialSelection,
    fallbackNotice: fallbackNotice === null ? null : {
      ...fallbackNotice,
      previousAccountName: sanitizeSellerOutputText(fallbackNotice.previousAccountName),
      fallbackAccountName: sanitizeSellerOutputText(fallbackNotice.fallbackAccountName),
      reason: sanitizeSellerOutputText(fallbackNotice.reason),
    },
    syncState,
    ...(options?.syncErrorKind === undefined ? {} : { syncErrorKind: options.syncErrorKind }),
    ...(activationUrl === undefined ? {} : { activationUrl }),
    lastSyncedAt: doc.lastSyncedAt,
    activeQuoteBlock: null,
    initialModal: derived.needsInitialSelection ? 'first-select' : 'none',
  }
}

export function createBillingAccountStore(deps: BillingAccountStoreDeps): BillingAccountPersistenceStore {
  const now = deps.now ?? (() => new Date().toISOString())
  const filePath = resolveStateFilePath(deps.sageRoot)
  const ephemeralKey = (owner: ResolvedCommerceOwner): string => `${deps.sageRoot}::${owner.ownerKey}`

  function load(): {
    readonly doc: PersistedBillingAccountDocument
    readonly exists: boolean
    readonly owner: ResolvedCommerceOwner
    readonly legacySchema: boolean
  } {
    const owner = resolveCommerceOwner(deps.resolveOwner)
    const read = readOwnerSlot(filePath, owner, MAX_STATE_BYTES * 8)
    const payload = read.slot !== null ? read.slot.payload : (read.legacySchema ? read.legacyDoc : null)
    if (payload === null) {
      return { doc: emptyDocument(now()), exists: false, owner, legacySchema: false }
    }
    const parsed = parsePersistedDocument(payload, now())
    return parsed === null
      ? { doc: emptyDocument(now()), exists: false, owner, legacySchema: false }
      : { doc: parsed, exists: true, owner, legacySchema: read.legacySchema }
  }

  function save(next: PersistedBillingAccountDocument, owner: ResolvedCommerceOwner): PersistedBillingAccountDocument {
    writeOwnerSlot({
      filePath,
      owner,
      schemaVersion: BILLING_ACCOUNT_STATE_SCHEMA,
      payload: next,
      updatedAt: next.updatedAt,
    })
    return next
  }

  return {
    activeAccountId() {
      const { doc } = load()
      if (doc.accounts.length === 0) return doc.activeBillingAccountId
      const active = doc.accounts.filter((entry) => entry.status === 'active')
      if (active.length === 0) return null
      const requested = doc.activeBillingAccountId === null
        ? undefined
        : doc.accounts.find((entry) => entry.accountId === doc.activeBillingAccountId)
      if (requested?.status === 'active') return requested.accountId
      if (active.length === 1) return active[0]!.accountId
      const derived = resolveBillingAccountState({
        accounts: doc.accounts,
        activeBillingAccountId: doc.activeBillingAccountId,
        initialAccountConfirmed: doc.initialAccountConfirmed,
      })
      if (derived.accountState === 'fallback_personal' && derived.activeBillingAccountId !== null) {
        const fallback = doc.accounts.find((entry) => entry.accountId === derived.activeBillingAccountId)
        if (fallback?.status === 'active') return fallback.accountId
      }
      return null
    },

    readProjection(options) {
      const { doc, exists, owner } = load()
      const unlinked = ephemeralUnlinkedByOwner.get(ephemeralKey(owner))
      if (!exists && doc.accounts.length === 0 && doc.activeBillingAccountId === null) {
        if (options?.includeEmpty === true) {
          return buildProjectionFromDoc(doc, {
            ...options,
            ...(options.activationUrl === undefined && unlinked?.activationUrl !== undefined
              ? { activationUrl: unlinked.activationUrl }
              : {}),
          })
        }
        if (unlinked !== undefined && options === undefined) {
          return buildProjectionFromDoc(doc, {
            syncState: 'auth_error',
            syncErrorKind: 'website_unlinked',
            ...(unlinked.activationUrl === undefined ? {} : { activationUrl: unlinked.activationUrl }),
          })
        }
        return null
      }
      return buildProjectionFromDoc(doc, options)
    },

    recordWebsiteUnlinked(activationUrl) {
      const owner = resolveCommerceOwner(deps.resolveOwner)
      const safeUrl = sanitizeActivationUrl(activationUrl)
      ephemeralUnlinkedByOwner.set(ephemeralKey(owner), safeUrl === undefined ? {} : { activationUrl: safeUrl })
    },

    clearWebsiteUnlinked() {
      const owner = resolveCommerceOwner(deps.resolveOwner)
      ephemeralUnlinkedByOwner.delete(ephemeralKey(owner))
    },

    selectAccount(input) {
      const nowIso = now()
      const { doc, owner } = load()
      ephemeralUnlinkedByOwner.delete(ephemeralKey(owner))
      const trimmedId = input.accountId.trim()
      const confirmInitial = input.confirmInitial === undefined
        ? (doc.initialAccountConfirmed || doc.accounts.filter((a) => a.status === 'active').length >= 2)
        : input.confirmInitial
      const next = save({
        ...doc,
        updatedAt: nowIso,
        activeBillingAccountId: trimmedId,
        initialAccountConfirmed: confirmInitial,
        fallbackNotice: null,
      }, owner)
      return buildProjectionFromDoc(next)
    },

    dismissFallbackNotice() {
      const nowIso = now()
      const { doc, owner } = load()
      const next = save({
        ...doc,
        updatedAt: nowIso,
        fallbackNotice: null,
      }, owner)
      return buildProjectionFromDoc(next)
    },

    reconcileRemoteAccounts(remote) {
      const nowIso = now()
      const { doc, owner } = load()
      ephemeralUnlinkedByOwner.delete(ephemeralKey(owner))
      const previousById = new Map(doc.accounts.map((entry) => [entry.accountId, entry]))
      const prevActive = doc.activeBillingAccountId === null
        ? null
        : (previousById.get(doc.activeBillingAccountId) ?? null)

      const mapped: BillingAccountEntry[] = remote.accounts.map((row) => {
        const kind = normalizeBillingAccountKind(row.kind) ?? 'personal'
        const role = normalizeBillingAccountRole(row.role) ?? 'member'
        const prevEntry = previousById.get(row.id)
        const cachedSnap = doc.cachedBillingByAccountId[row.id]
        const cachedCredits = parseCreditNumber(cachedSnap?.credits.available)
        const availableCredits = row.availableCredits !== undefined
          ? row.availableCredits
          : cachedCredits !== null
            ? cachedCredits
            : (prevEntry?.availableCredits ?? null)
        const status: BillingAccountStatus = row.status ?? 'active'
        const displayName = (row.displayName ?? row.name).trim() || (kind === 'enterprise' ? '企业计费账户' : '个人计费账户')
        const planLabel = row.planLabel ?? prevEntry?.planLabel ?? (kind === 'enterprise' ? '企业共享池' : '个人账户')
        return {
          accountId: row.id,
          kind,
          displayName,
          planLabel,
          role,
          availableCredits,
          ...(row.cycleQuotaCredits !== undefined
            ? { cycleQuotaCredits: row.cycleQuotaCredits }
            : prevEntry?.cycleQuotaCredits !== undefined
              ? { cycleQuotaCredits: prevEntry.cycleQuotaCredits }
              : {}),
          status,
          ...(row.disabledReason !== undefined ? { disabledReason: row.disabledReason } : {}),
        }
      })

      const derived = resolveBillingAccountState({
        accounts: mapped,
        activeBillingAccountId: doc.activeBillingAccountId,
        initialAccountConfirmed: doc.initialAccountConfirmed,
        previousActiveAccount: prevActive === null
          ? null
          : {
              accountId: prevActive.accountId,
              kind: prevActive.kind,
              displayName: prevActive.displayName,
              ...(prevActive.disabledReason === undefined ? {} : { disabledReason: prevActive.disabledReason }),
            },
      })

      const nextFallbackNotice = derived.fallbackNotice ?? doc.fallbackNotice
      const nextActiveId = derived.accountState === 'needs_initial_selection'
        ? null
        : derived.activeBillingAccountId
      const nextConfirmed = derived.accountState === 'fallback_personal' || mapped.filter((a) => a.status === 'active').length === 1
        ? true
        : doc.initialAccountConfirmed

      const next = save({
        ...doc,
        updatedAt: nowIso,
        accounts: mapped,
        activeBillingAccountId: nextActiveId,
        initialAccountConfirmed: nextConfirmed,
        fallbackNotice: nextFallbackNotice,
        lastSyncedAt: nowIso,
      }, owner)
      return buildProjectionFromDoc(next)
    },

    handleAccountRefusalFallback(failedAccountId, refusalCode) {
      if (refusalCode !== 'ACCOUNT_MISMATCH' && refusalCode !== 'ACCOUNT_UNAVAILABLE') return null
      const { doc, owner } = load()
      const targetId = failedAccountId ?? doc.activeBillingAccountId
      if (targetId === null) return null
      const failedEntry = doc.accounts.find((entry) => entry.accountId === targetId)
      if (failedEntry === undefined) return null
      const alternatives = doc.accounts.filter((entry) => entry.accountId !== targetId && entry.status === 'active')
      if (alternatives.length === 0) return null
      const selectedFallback = doc.activeBillingAccountId !== null && doc.activeBillingAccountId !== targetId
        ? alternatives.find((entry) => entry.accountId === doc.activeBillingAccountId) ?? null
        : null
      const fallback = selectedFallback ?? (alternatives.length === 1 ? alternatives[0]! : null)

      const nowIso = now()
      const updatedAccounts = doc.accounts.map((entry) => (
        entry.accountId === targetId
          ? { ...entry, status: 'disabled' as const, disabledReason: '授权已失效' }
          : entry
      ))
      const fallbackNotice: BillingFallbackNotice = {
        previousAccountName: failedEntry.displayName,
        fallbackAccountName: fallback === null
          ? '请重新选择可用计费账户'
          : `${fallback.displayName}（${fallback.planLabel.split(' ')[0] ?? '个人'}）`,
        reason: '授权已失效',
      }
      const next = save({
        ...doc,
        updatedAt: nowIso,
        accounts: updatedAccounts,
        activeBillingAccountId: fallback?.accountId ?? null,
        initialAccountConfirmed: fallback === null ? false : true,
        fallbackNotice,
      }, owner)
      return buildProjectionFromDoc(next)
    },

    invalidateSnapshot(accountId) {
      const { doc, owner, exists } = load()
      const explicit = typeof accountId === 'string' && accountId.trim() !== '' ? accountId.trim() : null
      const singleActive = doc.accounts.filter((entry) => entry.status === 'active').length === 1
        ? doc.accounts.find((entry) => entry.status === 'active')?.accountId ?? null
        : null
      const targetId = explicit ?? doc.activeBillingAccountId ?? singleActive
      const hasCached = targetId !== null && Object.hasOwn(doc.cachedBillingByAccountId, targetId)
      const hasAccount = targetId !== null && doc.accounts.some((entry) => entry.accountId === targetId)
      if (!exists && !hasCached && !hasAccount) return
      if (targetId === null && Object.keys(doc.cachedBillingByAccountId).length === 0) return
      const nextCached = { ...doc.cachedBillingByAccountId }
      if (targetId !== null) delete nextCached[targetId]
      else for (const key of Object.keys(nextCached)) delete nextCached[key]
      const accounts = targetId === null
        ? doc.accounts
        : doc.accounts.map((entry) => (entry.accountId === targetId && entry.availableCredits !== null
            ? { ...entry, availableCredits: null }
            : entry))
      save({
        ...doc,
        updatedAt: now(),
        accounts,
        cachedBillingByAccountId: nextCached,
      }, owner)
    },

    recordBillingSnapshot(billing) {
      const nowIso = now()
      const { doc, owner } = load()
      ephemeralUnlinkedByOwner.delete(ephemeralKey(owner))
      const accountId = billing.accountContext?.accountId ?? billing.account.id
      const stamped: CachedCloudBillingSnapshot = {
        ...billing,
        syncedAt: nowIso,
        lastSyncedAt: nowIso,
      }
      const availableNum = parseCreditNumber(billing.credits.available)
      let found = false
      const updatedAccounts = doc.accounts.map((entry) => {
        if (entry.accountId !== accountId) return entry
        found = true
        return {
          ...entry,
          ...(availableNum === null ? {} : { availableCredits: availableNum }),
          ...(billing.accountContext === undefined || billing.accountContext === null
            ? {}
            : {
                kind: billing.accountContext.kind,
                role: billing.accountContext.role,
                displayName: billing.accountContext.tenantName || entry.displayName,
              }),
        }
      })
      const accounts = !found && billing.accountContext != null
        ? [
            ...updatedAccounts,
            {
              accountId,
              kind: billing.accountContext.kind,
              displayName: billing.accountContext.tenantName || billing.account.displayName || '计费账户',
              planLabel: billing.subscriptions[0]?.planCode
                ? `计划 ${billing.subscriptions[0].planCode}`
                : (billing.accountContext.kind === 'enterprise' ? '企业共享池' : '个人账户'),
              role: billing.accountContext.role,
              availableCredits: availableNum,
              status: 'active' as const,
            },
          ]
        : updatedAccounts

      const nextCached: Record<string, CachedCloudBillingSnapshot> = {
        ...doc.cachedBillingByAccountId,
        [accountId]: stamped,
      }
      save({
        ...doc,
        updatedAt: nowIso,
        accounts,
        activeBillingAccountId: doc.activeBillingAccountId ?? accountId,
        lastSyncedAt: nowIso,
        cachedBillingByAccountId: nextCached,
      }, owner)
      return projectSellerBilling(stamped)
    },

    readCachedBilling(accountId) {
      const { doc } = load()
      const targetId = accountId ?? (
        doc.activeBillingAccountId
        ?? doc.accounts.find((entry) => entry.status === 'active')?.accountId
        ?? Object.keys(doc.cachedBillingByAccountId)[0]
        ?? null
      )
      if (targetId === null) return null
      const cached = doc.cachedBillingByAccountId[targetId]
      return cached === undefined ? null : projectSellerBilling(cached)
    },
  }
}
