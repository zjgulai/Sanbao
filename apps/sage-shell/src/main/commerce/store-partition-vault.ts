/**
 * Anti-Association Multi-Store Physical Partitions & Zero-Plaintext Proxy Vault (`SAGE-W4-01`, `ADR-0669`).
 *
 * Security invariants:
 * - Every registered store binds an immutable Electron partition `persist:sage_store_<storeId>`.
 * - Proxy `user:pass` credentials in `dedicatedProxyUrl` are immediately stripped into `VaultPort`
 *   (`safeStorage`) under `proxy_store_<storeId>`; `$SAGE_ROOT/commerce/stores.json` (`0600`) stores
 *   ONLY credential-free `scheme://host:port` + `proxySecretRef`.
 * - `authorizeStoreOpen` enforces canonical `allowedWorkspaces` tenant/market isolation.
 */
import { chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'

import { isRecord } from '../../base/record.js'
import { writeAtomicJson0600Fsync } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { isUnderRoot } from '../../profile/root-identity.js'
import { assertSafePath } from '../security/path-jail.js'
import {
  STORE_PARTITION_PREFIX,
  type PartitionCookieInput,
  type PartitionCookieRecord,
  type PartitionDriverPort,
  type PartitionSessionHandle,
} from './store-partition-types.js'

export {
  STORE_PARTITION_PREFIX,
  type PartitionCookieInput,
  type PartitionCookieRecord,
  type PartitionDriverPort,
  type PartitionSessionHandle,
}

export const STORE_PLATFORMS = Object.freeze([
  'amazon_seller_central',
  'shopify_admin',
  'meta_bm',
  'tiktok_shop',
  'alibaba_1688',
] as const)
export type StorePlatform = (typeof STORE_PLATFORMS)[number]

export const STORE_MARKETS = Object.freeze(['US', 'CA', 'DE', 'UK', 'EU', 'JP'] as const)
export type StoreMarket = (typeof STORE_MARKETS)[number]

const STORE_ID_RE = /^[a-z0-9_-]{1,48}$/u
const PROXY_SCHEMES = new Set(['http:', 'https:', 'socks5:', 'socks4:'])
const STORES_SCHEMA_VERSION = 'sage.commerce.stores.v1' as const

export interface StoreProfileRecord {
  readonly storeId: string
  readonly displayName: string
  readonly platform: StorePlatform
  readonly market: StoreMarket
  readonly partitionName: string
  readonly allowedWorkspaces: readonly string[]
  readonly dedicatedProxyRule?: string | undefined
  readonly proxySecretRef?: string | undefined
  readonly createdAt: string
  readonly updatedAt: string
}

export interface RegisterStoreInput {
  readonly storeId: string
  readonly displayName: string
  readonly platform: StorePlatform
  readonly market: StoreMarket
  readonly allowedWorkspaces: readonly string[]
  readonly dedicatedProxyUrl?: string | undefined
}

export interface StoreSecretVaultPort {
  setSecret(refId: string, plaintext: string): { readonly ok: true } | { readonly ok: false; readonly code: string }
  getSecret(refId: string): string | null
  deleteSecret?(refId: string): boolean
}

export type StoreVaultOutcome<T> =
  | ({ readonly ok: true } & T)
  | {
    readonly ok: false
    readonly code:
      | 'ERR_STORE_ID_INVALID'
      | 'ERR_STORE_INPUT_INVALID'
      | 'ERR_STORE_NOT_FOUND'
      | 'ERR_STORE_WORKSPACE_MISMATCH'
      | 'ERR_STORE_PARTITION_IMMUTABLE'
      | 'ERR_PROXY_URL_INVALID'
      | 'ERR_PROXY_VAULT_UNAVAILABLE'
      | 'ERR_STORE_PERSISTENCE_FAILED'
  }

function canonicalizePathBestEffort(rawPath: string): string | null {
  if (typeof rawPath !== 'string' || rawPath.trim() === '' || !isAbsolute(rawPath)) return null
  try {
    if (!lstatSync(rawPath).isDirectory()) return null
    return realpathSync.native(rawPath)
  } catch {
    return null
  }
}

export function buildStorePartitionName(storeId: string): string | null {
  return STORE_ID_RE.test(storeId) ? `${STORE_PARTITION_PREFIX}${storeId}` : null
}

function parseAndSanitizeProxyUrl(rawProxyUrl: string):
  | { readonly ok: true; readonly cleanRule: string; readonly credentials: string | null }
  | { readonly ok: false; readonly code: 'ERR_PROXY_URL_INVALID' } {
  const trimmed = rawProxyUrl.trim()
  if (trimmed === '' || /\s/u.test(trimmed)) return { ok: false, code: 'ERR_PROXY_URL_INVALID' }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, code: 'ERR_PROXY_URL_INVALID' }
  }
  const proto = parsed.protocol.toLowerCase()
  if (!PROXY_SCHEMES.has(proto)) return { ok: false, code: 'ERR_PROXY_URL_INVALID' }
  if (parsed.hostname === '' || parsed.port === '' || parsed.search !== '' || parsed.hash !== '') {
    return { ok: false, code: 'ERR_PROXY_URL_INVALID' }
  }
  if (parsed.pathname !== '' && parsed.pathname !== '/') return { ok: false, code: 'ERR_PROXY_URL_INVALID' }
  const portNum = Number.parseInt(parsed.port, 10)
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65_535) {
    return { ok: false, code: 'ERR_PROXY_URL_INVALID' }
  }
  const hasUser = parsed.username !== '' || parsed.password !== ''
  let credentials: string | null = null
  try { if (hasUser) credentials = `${decodeURIComponent(parsed.username)}:${decodeURIComponent(parsed.password)}` }
  catch { return { ok: false, code: 'ERR_PROXY_URL_INVALID' } }
  const cleanRule = `${proto}//${parsed.hostname.toLowerCase()}:${String(portNum)}`
  if (cleanRule.includes('@')) return { ok: false, code: 'ERR_PROXY_URL_INVALID' }
  return { ok: true, cleanRule, credentials }
}

function readStoredProfiles(filePath: string): StoreProfileRecord[] | null {
  let st
  try {
    st = lstatSync(filePath)
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? [] : null
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size <= 0 || st.size > 1024 * 1024) return null
  try {
    const fd = openSync(filePath, constants.O_RDONLY | constants.O_NOFOLLOW)
    let raw = ''
    try { raw = readFileSync(fd, 'utf8') } finally { closeSync(fd) }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.schemaVersion !== STORES_SCHEMA_VERSION || !Array.isArray(parsed.stores)) {
      return null
    }
    const out: StoreProfileRecord[] = []
    for (const item of parsed.stores) {
      if (!isRecord(item) || typeof item.storeId !== 'string' || !STORE_ID_RE.test(item.storeId)) return null
      const expectedPartition = `${STORE_PARTITION_PREFIX}${item.storeId}`
      if (item.partitionName !== expectedPartition) return null
      if (typeof item.displayName !== 'string' || item.displayName.trim() === '') return null
      if (!(STORE_PLATFORMS as readonly string[]).includes(String(item.platform))) return null
      if (!(STORE_MARKETS as readonly string[]).includes(String(item.market))) return null
      if (!Array.isArray(item.allowedWorkspaces) || item.allowedWorkspaces.some((w) => typeof w !== 'string')) return null
      if (typeof item.dedicatedProxyRule === 'string' && item.dedicatedProxyRule.includes('@')) return null
      out.push({
        storeId: item.storeId,
        displayName: item.displayName,
        platform: item.platform as StorePlatform,
        market: item.market as StoreMarket,
        partitionName: expectedPartition,
        allowedWorkspaces: item.allowedWorkspaces as readonly string[],
        dedicatedProxyRule: typeof item.dedicatedProxyRule === 'string' ? item.dedicatedProxyRule : undefined,
        proxySecretRef: typeof item.proxySecretRef === 'string' ? item.proxySecretRef : undefined,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
      })
    }
    return out
  } catch {
    return null
  }
}

export function createStorePartitionVault(options: {
  readonly sageRoot: string
  readonly vault: StoreSecretVaultPort | null
  readonly partitionDriver: PartitionDriverPort
  readonly now?: () => string
}) {
  const filePath = assertSafePath(join(options.sageRoot, DATA_FILES.commerceStores), {
    allowedRoots: [options.sageRoot],
    realpath: realpathSync.native,
  })
  const driver = options.partitionDriver
  const now = options.now ?? (() => new Date().toISOString())

  const persistAll = (stores: readonly StoreProfileRecord[]): boolean => {
    try {
      mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
      chmodSync(dirname(filePath), 0o700)
    } catch { return false }
    const written = writeAtomicJson0600Fsync(filePath, {
      schemaVersion: STORES_SCHEMA_VERSION,
      updatedAt: now(),
      stores,
    })
    if (!written.ok) return false
    try { chmodSync(filePath, 0o600); return true } catch { return false }
  }

  const registerStore = (input: RegisterStoreInput): StoreVaultOutcome<{ readonly store: StoreProfileRecord }> => {
    const partitionName = buildStorePartitionName(input.storeId)
    if (partitionName === null) return { ok: false, code: 'ERR_STORE_ID_INVALID' }
    if (
      typeof input.displayName !== 'string' || input.displayName.trim() === ''
      || !(STORE_PLATFORMS as readonly string[]).includes(input.platform)
      || !(STORE_MARKETS as readonly string[]).includes(input.market)
      || !Array.isArray(input.allowedWorkspaces) || input.allowedWorkspaces.length === 0
    ) {
      return { ok: false, code: 'ERR_STORE_INPUT_INVALID' }
    }
    const canonicalWorkspaces: string[] = []
    for (const ws of input.allowedWorkspaces) {
      const canonical = canonicalizePathBestEffort(ws)
      if (canonical === null) return { ok: false, code: 'ERR_STORE_INPUT_INVALID' }
      canonicalWorkspaces.push(canonical)
    }
    const existing = readStoredProfiles(filePath)
    if (existing === null) return { ok: false, code: 'ERR_STORE_PERSISTENCE_FAILED' }
    const prev = existing.find((s) => s.storeId === input.storeId)
    if (prev !== undefined && prev.partitionName !== partitionName) {
      return { ok: false, code: 'ERR_STORE_PARTITION_IMMUTABLE' }
    }

    let dedicatedProxyRule: string | undefined
    let proxySecretRef: string | undefined
    if (input.dedicatedProxyUrl !== undefined && input.dedicatedProxyUrl.trim() !== '') {
      const parsedProxy = parseAndSanitizeProxyUrl(input.dedicatedProxyUrl)
      if (!parsedProxy.ok) return parsedProxy
      dedicatedProxyRule = parsedProxy.cleanRule
      if (parsedProxy.credentials !== null) {
        if (options.vault === null) return { ok: false, code: 'ERR_PROXY_VAULT_UNAVAILABLE' }
        const refId = `proxy_store_${input.storeId}`
        const sealed = options.vault.setSecret(refId, parsedProxy.credentials)
        if (!sealed.ok) return { ok: false, code: 'ERR_PROXY_VAULT_UNAVAILABLE' }
        proxySecretRef = refId
      }
    }

    const ts = now()
    const record: StoreProfileRecord = {
      storeId: input.storeId,
      displayName: input.displayName.trim(),
      platform: input.platform,
      market: input.market,
      partitionName,
      allowedWorkspaces: [...new Set(canonicalWorkspaces)],
      dedicatedProxyRule,
      proxySecretRef,
      createdAt: prev?.createdAt || ts,
      updatedAt: ts,
    }
    const next = [...existing.filter((s) => s.storeId !== input.storeId), record]
    if (!persistAll(next)) return { ok: false, code: 'ERR_STORE_PERSISTENCE_FAILED' }
    return { ok: true, store: record }
  }

  const removeStore = (storeId: string): StoreVaultOutcome<{ readonly storeId: string }> => {
    if (!STORE_ID_RE.test(storeId)) return { ok: false, code: 'ERR_STORE_ID_INVALID' }
    const existing = readStoredProfiles(filePath)
    if (existing === null) return { ok: false, code: 'ERR_STORE_PERSISTENCE_FAILED' }
    const record = existing.find((store) => store.storeId === storeId)
    if (record === undefined) return { ok: false, code: 'ERR_STORE_NOT_FOUND' }
    if (!persistAll(existing.filter((store) => store.storeId !== storeId))) return { ok: false, code: 'ERR_STORE_PERSISTENCE_FAILED' }
    if (record.proxySecretRef !== undefined) options.vault?.deleteSecret?.(record.proxySecretRef)
    return { ok: true, storeId }
  }

  const getStore = (storeId: string): StoreProfileRecord | null =>
    readStoredProfiles(filePath)?.find((s) => s.storeId === storeId) ?? null

  const listStores = (): readonly StoreProfileRecord[] => readStoredProfiles(filePath) ?? []

  const authorizeStoreOpen = (req: {
    readonly storeId: string
    readonly activeWorkspaceRoot: string
  }): StoreVaultOutcome<{ readonly store: StoreProfileRecord; readonly partitionName: string }> => {
    const store = getStore(req.storeId)
    if (store === null) return { ok: false, code: 'ERR_STORE_NOT_FOUND' }
    const activeCanonical = canonicalizePathBestEffort(req.activeWorkspaceRoot)
    if (activeCanonical === null) return { ok: false, code: 'ERR_STORE_WORKSPACE_MISMATCH' }
    const allowed = store.allowedWorkspaces.some((ws) => {
      const wsCanonical = canonicalizePathBestEffort(ws)
      return wsCanonical !== null && isUnderRoot(activeCanonical, wsCanonical)
    })
    if (!allowed) return { ok: false, code: 'ERR_STORE_WORKSPACE_MISMATCH' }
    return { ok: true, store, partitionName: store.partitionName }
  }

  const openAuthorizedStoreSession = (req: {
    readonly storeId: string
    readonly activeWorkspaceRoot: string
  }): StoreVaultOutcome<{ readonly store: StoreProfileRecord; readonly session: PartitionSessionHandle }> => {
    const auth = authorizeStoreOpen(req)
    if (!auth.ok) return auth
    return { ok: true, store: auth.store, session: driver(auth.partitionName) }
  }

  const resolveProxyAuthInMemory = (storeId: string): { readonly username: string; readonly password: string } | null => {
    const store = getStore(storeId)
    if (store?.proxySecretRef === undefined || options.vault === null) return null
    const secret = options.vault.getSecret(store.proxySecretRef)
    if (secret === null) return null
    const sepIdx = secret.indexOf(':')
    if (sepIdx === -1) return null
    return { username: secret.slice(0, sepIdx), password: secret.slice(sepIdx + 1) }
  }

  return {
    filePath,
    registerStore,
    removeStore,
    getStore,
    listStores,
    authorizeStoreOpen,
    openAuthorizedStoreSession,
    resolveProxyAuthInMemory,
  }
}
