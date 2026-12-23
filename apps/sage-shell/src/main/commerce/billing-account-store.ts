/**
 * Wave F3 (ADR-0700 · TKT-F3-01 + TKT-F3-02):
 * Main-owned persistence & reconciliation for multi-billing accounts (`activeBillingAccountId`,
 * `initialAccountConfirmed`), automatic personal-account fallback (`DS1-A5a` `fallbackNotice`),
 * and per-account cached `CloudBilling` snapshots preserved across HTTP `429` rate limits.
 *
 * File location: `$SAGE_ROOT/commerce/billing-account-state.v1.json` (`0700` dir, `0600` file,
 * created lazily on first mutation/sync so untouched roots stay zero-write).
 */
import { chmodSync, closeSync, constants, existsSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'
import { isRecord } from '../../base/record.js'
import {
  normalizeBillingAccountKind,
  normalizeBillingAccountRole,
  parseBillingAccountProjection,
  resolveBillingAccountState,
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

let atomicSeq = 0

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
}

export interface BillingAccountPersistenceStore {
  readonly activeAccountId: () => string | null
  readonly readProjection: (options?: {
    readonly includeEmpty?: boolean
    readonly syncState?: 'ok' | 'failed' | 'auth_error'
    readonly syncErrorKind?: 'signed_out' | 'token_expired' | 'website_unlinked' | 'network_failed' | 'upgrade_required'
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
  readonly recordBillingSnapshot: (billing: CloudBilling) => CachedCloudBillingSnapshot
  readonly readCachedBilling: (accountId?: string | null) => CachedCloudBillingSnapshot | null
}

function resolveStateFilePath(sageRoot: string): string {
  const dir = join(sageRoot, COMMERCE_SUBDIR)
  return join(dir, STATE_FILENAME)
}

function readSafeJsonFile(filePath: string): unknown {
  if (!existsSync(filePath)) return null
  try {
    const st = lstatSync(filePath)
    if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > MAX_STATE_BYTES) return null
    const fd = openSync(filePath, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      return JSON.parse(readFileSync(fd, 'utf8'))
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
}

function writeSafeJsonFile0600(filePath: string, payload: unknown): boolean {
  const dir = dirname(filePath)
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const dirStat = lstatSync(dir)
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return false
    chmodSync(dir, 0o700)
    if (existsSync(filePath) && lstatSync(filePath).isSymbolicLink()) return false
  } catch {
    return false
  }
  const partPath = `${filePath}.part-${String(process.pid)}-${String(++atomicSeq)}`
  try {
    writeFileSync(partPath, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    chmodSync(partPath, 0o600)
    renameSync(partPath, filePath)
    chmodSync(filePath, 0o600)
    return true
  } catch {
    try { unlinkSync(partPath) } catch { /* best-effort cleanup */ }
    return false
  }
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
    readonly syncErrorKind?: 'signed_out' | 'token_expired' | 'website_unlinked' | 'network_failed' | 'upgrade_required'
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
    lastSyncedAt: doc.lastSyncedAt,
    activeQuoteBlock: null,
    initialModal: derived.needsInitialSelection ? 'first-select' : 'none',
  }
}

export function createBillingAccountStore(deps: BillingAccountStoreDeps): BillingAccountPersistenceStore {
  const now = deps.now ?? (() => new Date().toISOString())
  const filePath = resolveStateFilePath(deps.sageRoot)

  function load(): { readonly doc: PersistedBillingAccountDocument; readonly exists: boolean } {
    const raw = readSafeJsonFile(filePath)
    if (raw === null) return { doc: emptyDocument(now()), exists: false }
    const parsed = parsePersistedDocument(raw, now())
    return parsed === null ? { doc: emptyDocument(now()), exists: false } : { doc: parsed, exists: true }
  }

  function save(next: PersistedBillingAccountDocument): PersistedBillingAccountDocument {
    writeSafeJsonFile0600(filePath, next)
    return next
  }

  return {
    activeAccountId() {
      const { doc } = load()
      if (doc.accounts.length === 0) return doc.activeBillingAccountId
      const derived = resolveBillingAccountState({
        accounts: doc.accounts,
        activeBillingAccountId: doc.activeBillingAccountId,
        initialAccountConfirmed: doc.initialAccountConfirmed,
      })
      return derived.activeBillingAccountId ?? doc.activeBillingAccountId
    },

    readProjection(options) {
      const { doc, exists } = load()
      if (!exists && doc.accounts.length === 0 && doc.activeBillingAccountId === null && options?.includeEmpty !== true) {
        return null
      }
      return buildProjectionFromDoc(doc, options)
    },

    selectAccount(input) {
      const nowIso = now()
      const { doc } = load()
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
      })
      return buildProjectionFromDoc(next)
    },

    dismissFallbackNotice() {
      const nowIso = now()
      const { doc } = load()
      const next = save({
        ...doc,
        updatedAt: nowIso,
        fallbackNotice: null,
      })
      return buildProjectionFromDoc(next)
    },

    reconcileRemoteAccounts(remote) {
      const nowIso = now()
      const { doc } = load()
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
      const nextActiveId = derived.activeBillingAccountId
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
      })
      return buildProjectionFromDoc(next)
    },

    handleAccountRefusalFallback(failedAccountId, refusalCode) {
      if (refusalCode !== 'ACCOUNT_MISMATCH' && refusalCode !== 'ACCOUNT_UNAVAILABLE') return null
      const { doc } = load()
      const targetId = failedAccountId ?? doc.activeBillingAccountId
      if (targetId === null) return null
      const failedEntry = doc.accounts.find((entry) => entry.accountId === targetId)
      if (failedEntry === undefined || failedEntry.kind !== 'enterprise') return null
      const personalFallback = doc.accounts.find((entry) => entry.kind === 'personal' && entry.status === 'active') ?? null
      if (personalFallback === null) return null

      const nowIso = now()
      const updatedAccounts = doc.accounts.map((entry) => (
        entry.accountId === targetId
          ? { ...entry, status: 'disabled' as const, disabledReason: '授权已失效' }
          : entry
      ))
      const fallbackNotice: BillingFallbackNotice = {
        previousAccountName: failedEntry.displayName,
        fallbackAccountName: `${personalFallback.displayName}（${personalFallback.planLabel.split(' ')[0] ?? '个人'}）`,
        reason: '授权已失效',
      }
      const next = save({
        ...doc,
        updatedAt: nowIso,
        accounts: updatedAccounts,
        activeBillingAccountId: personalFallback.accountId,
        initialAccountConfirmed: true,
        fallbackNotice,
      })
      return buildProjectionFromDoc(next)
    },

    recordBillingSnapshot(billing) {
      const nowIso = now()
      const { doc } = load()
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
      })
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
