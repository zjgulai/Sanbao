/**
 * Wave F3 (ADR-0700 · TKT-F3-02):
 * Main-owned disk snapshot cache for dynamic Store workflow catalog (`store-workflows-cache.v1.json`)
 * and online/offline idempotent demand signup ledger (`store-signups.v1.json`) under `$SAGE_ROOT/commerce/`.
 *
 * Invariants:
 *  - Created lazily on write (`0700` dir, `0600` file, symlink-guarded atomic temp rename).
 *  - When cloud refresh succeeds, writes `store-workflows-cache.v1.json` (`cacheState: 'live'`).
 *  - When network/cloud refresh fails and a cached snapshot exists, returns `cacheState: 'stale'` (`DS1-B2a`).
 *  - When first load fails with no cached snapshot, returns `null` so session service emits
 *    `{ state: 'refused', code, cacheState: 'empty-unreachable' }` (`DS1-B2b`).
 *  - Demand signups (`store-signup`) persist idempotently in `store-signups.v1.json` (`synced` when
 *    cloud accepts `POST /api/desktop/store/signups`, `queued_local` in trial / local-byok / signed-out /
 *    offline modes, auto-flushing pending local entries on next cloud sync).
 */
import { join } from 'node:path'

import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'
import { isRecord } from '../../base/record.js'
import {
  resolveCommerceOwner,
  readOwnerSlot,
  writeOwnerSlot,
  type CommerceOwnerIdentity,
  type ResolvedCommerceOwner,
} from './owner-envelope.js'
import {
  canonicalizeStoreWorkflowSlug,
  toDesktopCatalogWorkflowSlug,
} from '../../domain/billing-account-state.js'
import type {
  DesktopStoreResult,
  DesktopStoreSignupWireReceipt,
  DesktopStoreWorkflowCatalog,
  DesktopStoreWorkflowCatalogWireItem,
} from './desktop-store-client.js'

export const STORE_WORKFLOWS_CACHE_SCHEMA = 'sage.commerce.store-workflows-cache.v1' as const
export const STORE_SIGNUPS_LEDGER_SCHEMA = 'sage.commerce.store-signups.v1' as const

export const SIGNUP_SYNCED_RECEIPT_TEXT = '已登记需求 · 上架时通知你' as const
export const SIGNUP_QUEUED_LOCAL_RECEIPT_TEXT = '已记录需求（登录云端账号后自动同步）' as const

const COMMERCE_SUBDIR = 'commerce'
const WORKFLOWS_CACHE_FILENAME = 'store-workflows-cache.v1.json'
const SIGNUPS_LEDGER_FILENAME = 'store-signups.v1.json'
const MAX_FILE_BYTES = 512 * 1024
const MAX_SIGNUP_ENTRIES = 64
const WORKFLOW_SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/u

export type StoreSignupSyncState = 'synced' | 'queued_local'

export interface StoreSignupRecord {
  readonly workflow: string
  readonly uiSlug: string
  readonly notify: boolean
  readonly createdAt: string
  readonly updatedAt: string
  readonly syncState: StoreSignupSyncState
  readonly receiptText: string
}

export interface StoreWorkflowCatalogProjectedItem {
  readonly slug: string
  readonly uiSlug: string
  readonly status: 'listed' | 'preparing'
  readonly name_zh: string
  readonly name_en: string
  readonly runnable: boolean
  readonly unit_price: number | null
  readonly trial_available?: boolean
  readonly display_text?: string | null
  readonly unit_label?: string | null
  readonly price_placeholder?: boolean
  readonly signup: {
    readonly notify: boolean
    readonly created_at: string
    readonly syncState: StoreSignupSyncState
    readonly receiptText: string
  } | null
}

export interface StoreWorkflowCatalogData {
  readonly cacheState: 'live' | 'stale'
  readonly authenticated: boolean
  readonly accountId: string | null
  readonly productUpdates: boolean | null
  readonly lastSyncedAt: string | null
  readonly errorCode?: string | null
  readonly items: readonly StoreWorkflowCatalogProjectedItem[]
}

export interface StoreSignupActionData {
  readonly workflow: string
  readonly uiSlug: string
  readonly registered: true
  readonly notify: boolean
  readonly created: boolean
  readonly created_at: string
  readonly syncState: StoreSignupSyncState
  readonly receiptText: typeof SIGNUP_SYNCED_RECEIPT_TEXT | typeof SIGNUP_QUEUED_LOCAL_RECEIPT_TEXT
}

export interface StoreWorkflowCatalogStoreDeps {
  readonly sageRoot: string
  readonly now?: () => string
  readonly resolveOwner?: () => CommerceOwnerIdentity | null
}

export interface StoreWorkflowCatalogStore {
  readonly recordRemoteCatalog: (catalog: DesktopStoreWorkflowCatalog) => StoreWorkflowCatalogData
  readonly readCachedCatalog: (errorCode?: string | null) => StoreWorkflowCatalogData | null
  readonly recordSyncedSignup: (receipt: DesktopStoreSignupWireReceipt) => StoreSignupActionData
  readonly queueLocalSignup: (input: { readonly workflow: string; readonly notify?: boolean }) => StoreSignupActionData
  readonly readSignups: () => readonly StoreSignupRecord[]
  readonly flushPendingSignups: (
    submitRemote: (entry: { readonly workflow: string; readonly notify: boolean }) => Promise<DesktopStoreResult<DesktopStoreSignupWireReceipt>>,
  ) => Promise<number>
}

interface PersistedWorkflowCatalogDocument {
  readonly schemaVersion: typeof STORE_WORKFLOWS_CACHE_SCHEMA
  readonly lastSyncedAt: string
  readonly authenticated: boolean
  readonly accountId: string | null
  readonly productUpdates: boolean | null
  readonly items: readonly DesktopStoreWorkflowCatalogWireItem[]
}

interface PersistedSignupsLedgerDocument {
  readonly schemaVersion: typeof STORE_SIGNUPS_LEDGER_SCHEMA
  readonly updatedAt: string
  readonly entries: readonly StoreSignupRecord[]
}

function resolveCommerceFilePath(sageRoot: string, filename: string): string {
  const dir = join(sageRoot, COMMERCE_SUBDIR)
  return join(dir, filename)
}

function parsePersistedSignups(raw: unknown): readonly StoreSignupRecord[] {
  if (!isRecord(raw) || raw.schemaVersion !== STORE_SIGNUPS_LEDGER_SCHEMA || !Array.isArray(raw.entries)) return []
  const out: StoreSignupRecord[] = []
  const seen = new Set<string>()
  for (const item of raw.entries) {
    if (out.length >= MAX_SIGNUP_ENTRIES) break
    if (!isRecord(item) || typeof item.workflow !== 'string') continue
    const canonical = canonicalizeStoreWorkflowSlug(item.workflow)
    if (!WORKFLOW_SLUG.test(canonical) || seen.has(canonical)) continue
    if (typeof item.notify !== 'boolean' || typeof item.createdAt !== 'string' || item.createdAt === '') continue
    if (item.syncState !== 'synced' && item.syncState !== 'queued_local') continue
    seen.add(canonical)
    out.push({
      workflow: canonical,
      uiSlug: toDesktopCatalogWorkflowSlug(canonical),
      notify: item.notify,
      createdAt: item.createdAt,
      updatedAt: typeof item.updatedAt === 'string' && item.updatedAt !== '' ? item.updatedAt : item.createdAt,
      syncState: item.syncState,
      receiptText: item.syncState === 'synced' ? SIGNUP_SYNCED_RECEIPT_TEXT : SIGNUP_QUEUED_LOCAL_RECEIPT_TEXT,
    })
  }
  return out
}

function parsePersistedCatalog(raw: unknown): PersistedWorkflowCatalogDocument | null {
  if (!isRecord(raw) || raw.schemaVersion !== STORE_WORKFLOWS_CACHE_SCHEMA) return null
  if (typeof raw.lastSyncedAt !== 'string' || typeof raw.authenticated !== 'boolean' || !Array.isArray(raw.items)) return null
  if (raw.accountId !== null && typeof raw.accountId !== 'string') return null
  if (raw.productUpdates !== null && typeof raw.productUpdates !== 'boolean') return null
  const items: DesktopStoreWorkflowCatalogWireItem[] = []
  for (const entry of raw.items) {
    if (!isRecord(entry) || typeof entry.slug !== 'string' || !WORKFLOW_SLUG.test(entry.slug)) return null
    if (entry.status !== 'listed' && entry.status !== 'preparing') return null
    if (typeof entry.name_zh !== 'string' || typeof entry.name_en !== 'string' || typeof entry.runnable !== 'boolean') return null
    if (entry.unit_price !== null && (typeof entry.unit_price !== 'number' || !Number.isSafeInteger(entry.unit_price) || entry.unit_price < 0)) {
      return null
    }
    if (entry.trial_available !== undefined && typeof entry.trial_available !== 'boolean') return null
    if (entry.display_text !== undefined && entry.display_text !== null && typeof entry.display_text !== 'string') return null
    if (entry.unit_label !== undefined && entry.unit_label !== null && typeof entry.unit_label !== 'string') return null
    if (entry.price_placeholder !== undefined && typeof entry.price_placeholder !== 'boolean') return null
    let signup: DesktopStoreWorkflowCatalogWireItem['signup'] = null
    if (entry.signup !== null && entry.signup !== undefined) {
      if (!isRecord(entry.signup) || typeof entry.signup.notify !== 'boolean' || typeof entry.signup.created_at !== 'string') {
        return null
      }
      signup = { notify: entry.signup.notify, created_at: entry.signup.created_at }
    }
    items.push({
      slug: entry.slug,
      uiSlug: toDesktopCatalogWorkflowSlug(entry.slug),
      status: entry.status,
      name_zh: entry.name_zh,
      name_en: entry.name_en,
      runnable: entry.runnable,
      unit_price: entry.unit_price as number | null,
      ...(entry.trial_available === undefined ? {} : { trial_available: entry.trial_available }),
      ...(entry.display_text === undefined ? {} : { display_text: entry.display_text as string | null }),
      ...(entry.unit_label === undefined ? {} : { unit_label: entry.unit_label as string | null }),
      ...(entry.price_placeholder === undefined ? {} : { price_placeholder: entry.price_placeholder }),
      signup,
    })
  }
  return {
    schemaVersion: STORE_WORKFLOWS_CACHE_SCHEMA,
    lastSyncedAt: raw.lastSyncedAt,
    authenticated: raw.authenticated,
    accountId: raw.accountId as string | null,
    productUpdates: raw.productUpdates as boolean | null,
    items,
  }
}

function mergeItemsWithSignups(
  items: readonly DesktopStoreWorkflowCatalogWireItem[],
  signups: readonly StoreSignupRecord[],
): readonly StoreWorkflowCatalogProjectedItem[] {
  const byWorkflow = new Map(signups.map((entry) => [entry.workflow, entry]))
  return items.map((item) => {
    const canonical = canonicalizeStoreWorkflowSlug(item.slug)
    const localRecord = byWorkflow.get(canonical)
    const signup: StoreWorkflowCatalogProjectedItem['signup'] = item.signup !== null
      ? {
          notify: item.signup.notify,
          created_at: item.signup.created_at,
          syncState: 'synced',
          receiptText: SIGNUP_SYNCED_RECEIPT_TEXT,
        }
      : localRecord !== undefined
        ? {
            notify: localRecord.notify,
            created_at: localRecord.createdAt,
            syncState: localRecord.syncState,
            receiptText: localRecord.receiptText,
          }
        : null
    return {
      slug: canonical,
      uiSlug: toDesktopCatalogWorkflowSlug(canonical),
      status: item.status,
      name_zh: sanitizeSellerOutputText(item.name_zh),
      name_en: sanitizeSellerOutputText(item.name_en),
      runnable: item.runnable,
      unit_price: item.unit_price,
      ...(item.trial_available === undefined ? {} : { trial_available: item.trial_available }),
      ...(item.display_text === undefined ? {} : { display_text: item.display_text === null ? null : sanitizeSellerOutputText(item.display_text) }),
      ...(item.unit_label === undefined ? {} : { unit_label: item.unit_label === null ? null : sanitizeSellerOutputText(item.unit_label) }),
      ...(item.price_placeholder === undefined ? {} : { price_placeholder: item.price_placeholder }),
      signup,
    }
  })
}

export function createStoreWorkflowCatalogStore(deps: StoreWorkflowCatalogStoreDeps): StoreWorkflowCatalogStore {
  const now = deps.now ?? (() => new Date().toISOString())
  const cachePath = resolveCommerceFilePath(deps.sageRoot, WORKFLOWS_CACHE_FILENAME)
  const signupsPath = resolveCommerceFilePath(deps.sageRoot, SIGNUPS_LEDGER_FILENAME)

  function loadSignups(owner: ResolvedCommerceOwner): { readonly entries: readonly StoreSignupRecord[]; readonly legacySchema: boolean } {
    const read = readOwnerSlot(signupsPath, owner, MAX_FILE_BYTES * 8)
    const payload = read.slot !== null ? read.slot.payload : (read.legacySchema ? read.legacyDoc : null)
    return { entries: parsePersistedSignups(payload), legacySchema: read.legacySchema }
  }

  function saveSignups(entries: readonly StoreSignupRecord[], updatedAt: string, owner: ResolvedCommerceOwner): void {
    const doc: PersistedSignupsLedgerDocument = {
      schemaVersion: STORE_SIGNUPS_LEDGER_SCHEMA,
      updatedAt,
      entries,
    }
    writeOwnerSlot({
      filePath: signupsPath,
      owner,
      schemaVersion: STORE_SIGNUPS_LEDGER_SCHEMA,
      payload: doc,
      updatedAt,
    })
  }

  function loadCatalog(owner: ResolvedCommerceOwner): PersistedWorkflowCatalogDocument | null {
    const read = readOwnerSlot(cachePath, owner, MAX_FILE_BYTES * 8)
    const payload = read.slot !== null ? read.slot.payload : (read.legacySchema ? read.legacyDoc : null)
    return parsePersistedCatalog(payload)
  }

  return {
    recordRemoteCatalog(catalog) {
      const nowIso = now()
      const owner = resolveCommerceOwner(deps.resolveOwner)
      const currentSignups = [...loadSignups(owner).entries]
      const byWorkflow = new Map(currentSignups.map((entry) => [entry.workflow, entry]))
      let signupsChanged = false
      for (const item of catalog.items) {
        if (item.signup === null) continue
        const canonical = canonicalizeStoreWorkflowSlug(item.slug)
        const prev = byWorkflow.get(canonical)
        if (prev === undefined || prev.syncState !== 'synced') {
          byWorkflow.set(canonical, {
            workflow: canonical,
            uiSlug: toDesktopCatalogWorkflowSlug(canonical),
            notify: item.signup.notify,
            createdAt: item.signup.created_at,
            updatedAt: nowIso,
            syncState: 'synced',
            receiptText: SIGNUP_SYNCED_RECEIPT_TEXT,
          })
          signupsChanged = true
        }
      }
      const nextSignups = [...byWorkflow.values()]
      if (signupsChanged) saveSignups(nextSignups, nowIso, owner)

      const cacheDoc: PersistedWorkflowCatalogDocument = {
        schemaVersion: STORE_WORKFLOWS_CACHE_SCHEMA,
        lastSyncedAt: nowIso,
        authenticated: catalog.authenticated,
        accountId: catalog.account_id,
        productUpdates: catalog.product_updates,
        items: catalog.items,
      }
      writeOwnerSlot({
        filePath: cachePath,
        owner,
        schemaVersion: STORE_WORKFLOWS_CACHE_SCHEMA,
        payload: cacheDoc,
        updatedAt: nowIso,
      })

      return {
        cacheState: 'live',
        authenticated: catalog.authenticated,
        accountId: catalog.account_id,
        productUpdates: catalog.product_updates,
        lastSyncedAt: nowIso,
        items: mergeItemsWithSignups(catalog.items, nextSignups),
      }
    },

    readCachedCatalog(errorCode) {
      const owner = resolveCommerceOwner(deps.resolveOwner)
      const cached = loadCatalog(owner)
      if (cached === null) return null
      const signups = loadSignups(owner).entries
      return {
        cacheState: 'stale',
        authenticated: cached.authenticated,
        accountId: cached.accountId,
        productUpdates: cached.productUpdates,
        lastSyncedAt: cached.lastSyncedAt,
        ...(errorCode === undefined ? {} : { errorCode }),
        items: mergeItemsWithSignups(cached.items, signups),
      }
    },

    recordSyncedSignup(receipt) {
      const nowIso = now()
      const owner = resolveCommerceOwner(deps.resolveOwner)
      const canonical = canonicalizeStoreWorkflowSlug(receipt.workflow)
      const uiSlug = toDesktopCatalogWorkflowSlug(canonical)
      const byWorkflow = new Map(loadSignups(owner).entries.map((entry) => [entry.workflow, entry]))
      byWorkflow.set(canonical, {
        workflow: canonical,
        uiSlug,
        notify: receipt.notify,
        createdAt: receipt.created_at,
        updatedAt: nowIso,
        syncState: 'synced',
        receiptText: SIGNUP_SYNCED_RECEIPT_TEXT,
      })
      saveSignups([...byWorkflow.values()], nowIso, owner)
      return {
        workflow: canonical,
        uiSlug,
        registered: true,
        notify: receipt.notify,
        created: receipt.created,
        created_at: receipt.created_at,
        syncState: 'synced',
        receiptText: SIGNUP_SYNCED_RECEIPT_TEXT,
      }
    },

    queueLocalSignup(input) {
      const nowIso = now()
      const owner = resolveCommerceOwner(deps.resolveOwner)
      const canonical = canonicalizeStoreWorkflowSlug(input.workflow)
      const uiSlug = toDesktopCatalogWorkflowSlug(canonical)
      const notify = input.notify ?? true
      const byWorkflow = new Map(loadSignups(owner).entries.map((entry) => [entry.workflow, entry]))
      const existing = byWorkflow.get(canonical)
      if (existing !== undefined && existing.syncState === 'synced') {
        return {
          workflow: canonical,
          uiSlug,
          registered: true,
          notify: existing.notify,
          created: false,
          created_at: existing.createdAt,
          syncState: 'synced',
          receiptText: SIGNUP_SYNCED_RECEIPT_TEXT,
        }
      }
      const createdAt = existing?.createdAt ?? nowIso
      const created = existing === undefined
      byWorkflow.set(canonical, {
        workflow: canonical,
        uiSlug,
        notify,
        createdAt,
        updatedAt: nowIso,
        syncState: 'queued_local',
        receiptText: SIGNUP_QUEUED_LOCAL_RECEIPT_TEXT,
      })
      saveSignups([...byWorkflow.values()], nowIso, owner)
      return {
        workflow: canonical,
        uiSlug,
        registered: true,
        notify,
        created,
        created_at: createdAt,
        syncState: 'queued_local',
        receiptText: SIGNUP_QUEUED_LOCAL_RECEIPT_TEXT,
      }
    },

    readSignups() {
      const owner = resolveCommerceOwner(deps.resolveOwner)
      return loadSignups(owner).entries
    },

    async flushPendingSignups(submitRemote) {
      const owner = resolveCommerceOwner(deps.resolveOwner)
      // Only the currently logged-in account may auto-flush; legacy-unowned old files never flush.
      if (!owner.named) return 0
      const { entries, legacySchema } = loadSignups(owner)
      if (legacySchema) return 0
      const pending = entries.filter((entry) => entry.syncState === 'queued_local')
      if (pending.length === 0) return 0
      const byWorkflow = new Map(entries.map((entry) => [entry.workflow, entry]))
      let flushed = 0
      const nowIso = now()
      for (const item of pending) {
        const res = await submitRemote({ workflow: item.workflow, notify: item.notify })
        if (res.state === 'read') {
          byWorkflow.set(item.workflow, {
            workflow: item.workflow,
            uiSlug: item.uiSlug,
            notify: res.data.notify,
            createdAt: res.data.created_at,
            updatedAt: nowIso,
            syncState: 'synced',
            receiptText: SIGNUP_SYNCED_RECEIPT_TEXT,
          })
          flushed += 1
        }
      }
      if (flushed > 0) saveSignups([...byWorkflow.values()], nowIso, owner)
      return flushed
    },
  }
}
