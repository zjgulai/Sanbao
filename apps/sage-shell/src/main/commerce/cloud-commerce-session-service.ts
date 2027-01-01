/** Main-only personal commerce session boundary. No matter authority is implied. */
import type {
  CloudCommerceAction,
  CloudCommerceRequest,
  CloudCommerceWebsiteSection,
} from '../../appservice/cloud-commerce-contracts.js'
import type { RootEligibility } from '../../base/root-eligibility.js'
import { sanitizeActivationUrl, canonicalizeStoreWorkflowSlug } from '../../domain/billing-account-state.js'
import type { IdentitySessionManager } from '../authority/identity-session-manager.js'
import type { TokenVault, VaultLease } from '../authority/token-vault.js'
import type { LocalOperationRecovery } from '../extensions/operation-receipt-store.js'
import { readArtifactBuildStamp } from '../shell/build-stamp.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'
import type { AccessPlanSessionHandlers } from './access-plan-session-handlers.js'
import {
  createBillingAccountStore,
  projectSellerBilling,
  type BillingAccountPersistenceStore,
} from './billing-account-store.js'
import {
  createCloudCommerceClient,
  resolveCloudCommerceBaseUrl,
  type CloudAccount,
  type CloudCommerceClient,
  type CloudCommerceClientDeps,
  type CloudResult,
} from './cloud-commerce-client.js'
import { createDesktopGovernanceClient } from './desktop-governance-client.js'
import {
  createDesktopStoreClient,
  type DesktopStoreAction,
  type DesktopStoreClient,
  type DesktopStoreDraftExport,
  type DesktopStoreRunSummary,
} from './desktop-store-client.js'
import {
  SIGNUP_SYNCED_RECEIPT_TEXT,
  createStoreWorkflowCatalogStore,
  type StoreWorkflowCatalogStore,
} from './store-catalog-and-signups.js'
import { createStoreFilesAndDeliverablesRuntime } from './store-files-and-deliverables.js'
import { clearWorkflowSchemaCache } from './store-workflow-schema.js'
import { ownerIdentityFromVault } from './owner-envelope.js'
import { purgeCommerceSessionResidue } from './session-residue.js'
import { readCloudUsageLedger } from './usage-ledger-projection.js'
import type { PurgeReason, PurgeSessionResidueResult } from '../security/session-purge.js'

function projectRunReadOutcome(outcome: { readonly state: 'read'; readonly data: unknown } | { readonly state: 'refused'; readonly code: string; readonly retryAfterSeconds?: number | null }) {
  if (outcome.state !== 'read') return outcome
  const project = (run: DesktopStoreRunSummary) => ({
    ...run,
    workflow_name_zh: sanitizeSellerOutputText(run.workflow_name_zh),
  })
  const projectedData = Array.isArray(outcome.data)
    ? (outcome.data as DesktopStoreRunSummary[]).map(project)
    : project(outcome.data as DesktopStoreRunSummary)
  return { ...outcome, data: projectedData }
}

export const cloudRefusal = (code: string): Response => Response.json({ state: 'refused', code })

const MAX_REVOKED_CLOUD_ENTRIES = 8
type RevokedCloudReason = 'desktop-token-revoked'

interface CloudRevocationLedger {
  readonly revokedGenerationReasons: Map<number, RevokedCloudReason>
  readonly revokedSessionReasons: Map<string, RevokedCloudReason>
  stickyPostRevocation: boolean
}

const rootRevocationLedgers = new WeakMap<RootEligibility, CloudRevocationLedger>()
const vaultRevocationLedgers = new WeakMap<TokenVault, CloudRevocationLedger>()

function setBoundedRevocationEntry<K>(map: Map<K, RevokedCloudReason>, key: K): void {
  if (map.has(key)) map.delete(key)
  map.set(key, 'desktop-token-revoked')
  while (map.size > MAX_REVOKED_CLOUD_ENTRIES) {
    const oldest = map.keys().next()
    if (oldest.done) break
    map.delete(oldest.value)
  }
}

function getRevocationLedger(
  rootEligibility: RootEligibility | undefined,
  vault: TokenVault | undefined,
): CloudRevocationLedger | null {
  if (rootEligibility !== undefined) {
    const byRoot = rootRevocationLedgers.get(rootEligibility)
    if (byRoot !== undefined) return byRoot
  }
  if (vault !== undefined) {
    const byVault = vaultRevocationLedgers.get(vault)
    if (byVault !== undefined) return byVault
  }
  return null
}

function getOrCreateRevocationLedger(
  rootEligibility: RootEligibility | undefined,
  vault: TokenVault | undefined,
): CloudRevocationLedger | null {
  if (rootEligibility !== undefined) {
    const existing = rootRevocationLedgers.get(rootEligibility)
    if (existing !== undefined) {
      if (vault !== undefined && !vaultRevocationLedgers.has(vault)) {
        vaultRevocationLedgers.set(vault, existing)
      }
      return existing
    }
  }
  if (vault !== undefined) {
    const existing = vaultRevocationLedgers.get(vault)
    if (existing !== undefined) {
      if (rootEligibility !== undefined && !rootRevocationLedgers.has(rootEligibility)) {
        rootRevocationLedgers.set(rootEligibility, existing)
      }
      return existing
    }
  }
  if (rootEligibility === undefined && vault === undefined) return null
  const created: CloudRevocationLedger = {
    revokedGenerationReasons: new Map<number, RevokedCloudReason>(),
    revokedSessionReasons: new Map<string, RevokedCloudReason>(),
    stickyPostRevocation: false,
  }
  if (rootEligibility !== undefined) rootRevocationLedgers.set(rootEligibility, created)
  if (vault !== undefined) vaultRevocationLedgers.set(vault, created)
  return created
}

export function recordRevokedCloudGeneration(
  rootEligibility: RootEligibility | undefined,
  vault: TokenVault | undefined,
  outgoingGeneration: number | null,
  sessionRef?: string | null,
): void {
  const ledger = getOrCreateRevocationLedger(rootEligibility, vault)
  if (ledger === null) return
  if (outgoingGeneration !== null) {
    setBoundedRevocationEntry(ledger.revokedGenerationReasons, outgoingGeneration)
  }
  const currentLease = typeof vault?.sessionLease === 'function' ? vault.sessionLease() : null
  const effectiveSessionRef = typeof sessionRef === 'string' && sessionRef !== ''
    ? sessionRef
    : (sessionRef === undefined ? (currentLease?.sessionRef ?? null) : null)
  if (effectiveSessionRef !== null && effectiveSessionRef !== '') {
    setBoundedRevocationEntry(ledger.revokedSessionReasons, effectiveSessionRef)
    if (currentLease !== null && currentLease.sessionRef === effectiveSessionRef) {
      setBoundedRevocationEntry(ledger.revokedSessionReasons, `${String(currentLease.epoch)}:${effectiveSessionRef}`)
    }
  }
  ledger.stickyPostRevocation = true
}

export function clearRevokedCloudReasonIfNewSession(
  rootEligibility: RootEligibility | undefined,
  vault: TokenVault | undefined,
): void {
  const ledger = getRevocationLedger(rootEligibility, vault)
  if (ledger === null) return
  const currentLease = typeof vault?.sessionLease === 'function' ? vault.sessionLease() : null
  if (currentLease === null) return
  const leaseKey = `${String(currentLease.epoch)}:${currentLease.sessionRef}`
  if (
    ledger.revokedSessionReasons.has(currentLease.sessionRef)
    || ledger.revokedSessionReasons.has(leaseKey)
  ) {
    return
  }
  ledger.revokedGenerationReasons.clear()
  ledger.revokedSessionReasons.clear()
  ledger.stickyPostRevocation = false
}

export function lookupRevokedCloudReason(
  rootEligibility: RootEligibility | undefined,
  vault: TokenVault | undefined,
  observedGeneration?: number | null,
  sessionRef?: string | null,
): RevokedCloudReason | null {
  const ledger = getRevocationLedger(rootEligibility, vault)
  if (ledger === null) return null
  const currentLease = typeof vault?.sessionLease === 'function' ? vault.sessionLease() : null
  if (typeof sessionRef === 'string' && sessionRef !== '') {
    if (ledger.revokedSessionReasons.has(sessionRef)) return 'desktop-token-revoked'
    if (currentLease !== null && currentLease.sessionRef === sessionRef) {
      if (ledger.revokedSessionReasons.has(`${String(currentLease.epoch)}:${sessionRef}`)) {
        return 'desktop-token-revoked'
      }
    }
  }
  if (observedGeneration !== undefined && observedGeneration !== null && ledger.revokedGenerationReasons.has(observedGeneration)) {
    return 'desktop-token-revoked'
  }
  if (ledger.stickyPostRevocation && currentLease === null) {
    return 'desktop-token-revoked'
  }
  return null
}

const WEBSITE_SECTION_PATHS: Readonly<Record<CloudCommerceWebsiteSection, string>> = {
  'account-activate': '/pages/auth.html?return=%2Fstore%2F',
  'billing-credits': '/pages/billing.html#credits',
  'enterprise-console': '/pages/enterprise.html',
  'enterprise-members': '/pages/profile.html#organization',
  'enterprise-quota': '/pages/billing.html#quota',
  'enterprise-offboarding': '/pages/profile.html#organization',
  'store-apply': '/pages/store.html#apply',
}

export interface CloudCommerceSessionDeps {
  readonly isPackaged: boolean
  readonly env: Readonly<Record<string, string | undefined>>
  readonly sageRoot?: string
  readonly resourcesPath?: string
  readonly buildStampBaseUrl?: string | null
  readonly buildStampWebsiteUrl?: string | null
  readonly vault: TokenVault
  readonly identitySessions: Pick<IdentitySessionManager, 'ensureFresh'>
  readonly rootEligibility: RootEligibility
  readonly openExternal: (url: string) => Promise<unknown>
  readonly fetchImpl?: CloudCommerceClientDeps['fetchImpl']
  readonly localOperationRecovery?: LocalOperationRecovery
  readonly accessPlanHandlers?: AccessPlanSessionHandlers
  readonly billingAccountStore?: BillingAccountPersistenceStore
  readonly storeCatalogStore?: StoreWorkflowCatalogStore
  readonly resolveWorkspaceRoot?: () => string | null
  readonly desktopVersion?: string
  readonly onCloudSessionInvalidated?: (reason: 'identity-lost' | 'sign-out') => void
  readonly onSessionResiduePurged?: (result: PurgeSessionResidueResult) => void
}

const SESSION_AUTH_REFUSAL_CODES: ReadonlySet<string> = new Set([
  'desktop-bearer-required',
  'desktop-token-malformed',
  'desktop-token-unsupported-algorithm',
  'desktop-token-unknown-key',
  'desktop-token-signature-invalid',
  'desktop-token-issuer-mismatch',
  'desktop-token-audience-mismatch',
  'desktop-token-client-mismatch',
  'desktop-token-expired',
  'desktop-token-revoked',
  'desktop-token-not-yet-valid',
])
const UPGRADE_REQUIRED_REFUSAL_CODES: ReadonlySet<string> = new Set([
  'HOST_VERSION_UNSUPPORTED',
  'UPGRADE_REQUIRED',
])

function isDesktopSessionAuthRefusal(code: string): boolean {
  return SESSION_AUTH_REFUSAL_CODES.has(code)
}

function isUpgradeRequiredRefusal(code: string): boolean {
  return UPGRADE_REQUIRED_REFUSAL_CODES.has(code)
}

function refusalCodeOfOutcome(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as { readonly state?: unknown; readonly code?: unknown }
  return record.state === 'refused' && typeof record.code === 'string' ? record.code : null
}

function isRateLimitedRefusal(code: string): boolean {
  return code === 'PROVISIONING_RATE_LIMITED' || code === 'cloud-rate-limited' || code === 'store-http-429' || code === 'RATE_LIMITED'
}

function isTransientOfflineStoreCode(code: string): boolean {
  return code === 'cloud-unreachable'
    || code === 'cloud-not-configured'
    || code === 'cloud-signed-out'
    || code === 'DATABASE_UNAVAILABLE'
    || /^store-http-5\d\d$/u.test(code)
}

const BOOTSTRAP_GATED_RESOURCES: ReadonlySet<CloudCommerceRequest['resource']> = new Set([
  'account',
  'billing-accounts',
  'billing',
  'subscriptions',
  'orders',
  'order-detail',
  'usage',
  'usage-ledger',
  'store-workflows',
  'store-runs',
  'store-run',
  'store-drafts',
])

interface BootstrapUnlinkedState {
  readonly code: 'desktop-account-not-linked'
  readonly activationUrl?: string
}

interface BootstrapGateState {
  readonly key: string
  inflight: Promise<CloudResult<CloudAccount>> | null
  linked: boolean
  unlinked: BootstrapUnlinkedState | null
  lastActivationUrl?: string | undefined
}

export function createCloudCommerceSessionService(deps: CloudCommerceSessionDeps) {
  const pending = new Set<AbortController>()
  const revokedGenerationReasons = new Map<number, RevokedCloudReason>()
  const revokedLeaseKeys = new Map<string, RevokedCloudReason>()
  let bootstrapGate: BootstrapGateState | null = null
  const leaseKeyOf = (lease: VaultLease): string => `${String(lease.epoch)}:${lease.sessionRef}`
  const recordRevocation = (generation: number, lease: VaultLease): void => {
    setBoundedRevocationEntry(revokedGenerationReasons, generation)
    setBoundedRevocationEntry(revokedLeaseKeys, leaseKeyOf(lease))
    recordRevokedCloudGeneration(deps.rootEligibility, deps.vault, generation, lease.sessionRef)
  }
  const clearLocalRevocationsIfNewSession = (lease: VaultLease | null): void => {
    if (lease === null) return
    const leaseKey = leaseKeyOf(lease)
    const ledger = getRevocationLedger(deps.rootEligibility, deps.vault)
    const revokedInLedger = ledger !== null && (
      ledger.revokedSessionReasons.has(lease.sessionRef)
      || ledger.revokedSessionReasons.has(leaseKey)
    )
    if (revokedLeaseKeys.has(leaseKey) || revokedInLedger) return
    if (revokedGenerationReasons.size > 0 || revokedLeaseKeys.size > 0) {
      revokedGenerationReasons.clear()
      revokedLeaseKeys.clear()
    }
    clearRevokedCloudReasonIfNewSession(deps.rootEligibility, deps.vault)
  }
  const revokedReasonFor = (generation: number, lease: VaultLease): RevokedCloudReason | null =>
    revokedGenerationReasons.get(generation)
    ?? revokedLeaseKeys.get(leaseKeyOf(lease))
    ?? lookupRevokedCloudReason(deps.rootEligibility, deps.vault, generation, lease.sessionRef)
  const catchFreshnessRefusal = (
    generation: number,
    lease: VaultLease,
    signal: AbortSignal,
  ): 'cloud-generation-stale' | 'cloud-session-stale' | null => {
    if (deps.rootEligibility.admit(generation).state !== 'admitted') return 'cloud-generation-stale'
    const stillCurrent = sameLease(lease)
    if (!stillCurrent || signal.aborted) return 'cloud-session-stale'
    return null
  }
  const ensureBootstrapGate = (lease: VaultLease): BootstrapGateState => {
    const key = leaseKeyOf(lease)
    if (bootstrapGate === null || bootstrapGate.key !== key) {
      if (bootstrapGate !== null && bootstrapGate.key !== key) {
        billingStore?.clearWebsiteUnlinked?.()
      }
      bootstrapGate = { key, inflight: null, linked: false, unlinked: null }
    }
    return bootstrapGate
  }
  const currentBootstrapGate = (): BootstrapGateState | null => {
    const lease = deps.vault.sessionLease()
    if (lease === null || bootstrapGate === null) return null
    return bootstrapGate.key === leaseKeyOf(lease) ? bootstrapGate : null
  }
  const resolveOwner = () => ownerIdentityFromVault(deps.vault)
  const billingStore = deps.billingAccountStore
    ?? (deps.sageRoot !== undefined ? createBillingAccountStore({ sageRoot: deps.sageRoot, resolveOwner }) : undefined)
  const catalogStore = deps.storeCatalogStore
    ?? (deps.sageRoot !== undefined ? createStoreWorkflowCatalogStore({ sageRoot: deps.sageRoot, resolveOwner }) : undefined)
  const storeFilesHelper = createStoreFilesAndDeliverablesRuntime({
    ...(deps.sageRoot === undefined ? {} : { sageRoot: deps.sageRoot }),
    ...(deps.resolveWorkspaceRoot === undefined ? {} : { resolveWorkspaceRoot: deps.resolveWorkspaceRoot }),
    ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
  })

  const readStamp = () => {
    if (!deps.isPackaged) return null
    const resourcesPath = deps.resourcesPath
      ?? (typeof process !== 'undefined' && typeof (process as { resourcesPath?: unknown }).resourcesPath === 'string'
        ? (process as { resourcesPath: string }).resourcesPath
        : undefined)
    return resourcesPath ? readArtifactBuildStamp(resourcesPath) : null
  }
  const resolveApiConfig = () => {
    const stamp = readStamp()
    const buildStampBaseUrl = deps.buildStampBaseUrl !== undefined
      ? deps.buildStampBaseUrl
      : stamp?.cloudCommerceBaseUrl
    return resolveCloudCommerceBaseUrl({
      isPackaged: deps.isPackaged,
      env: deps.env,
      buildStampBaseUrl,
      buildStamp: stamp,
    })
  }
  const resolveWebsiteConfig = () => {
    const stamp = readStamp()
    const buildStampWebsiteUrl = deps.buildStampWebsiteUrl !== undefined
      ? deps.buildStampWebsiteUrl
      : stamp?.cloudCommerceWebsiteUrl
    return resolveCloudCommerceBaseUrl({
      isPackaged: deps.isPackaged,
      env: { SAGE_CLOUD_COMMERCE_BASE_URL: deps.env.SAGE_CLOUD_COMMERCE_WEBSITE_URL },
      buildStampBaseUrl: buildStampWebsiteUrl,
      buildStamp: stamp,
    })
  }
  const sameLease = (lease: VaultLease): boolean => {
    const current = deps.vault.sessionLease()
    return current?.epoch === lease.epoch && current.sessionRef === lease.sessionRef
  }
  const abortPending = (): void => {
    for (const controller of pending) controller.abort()
    pending.clear()
    bootstrapGate = null
    deps.accessPlanHandlers?.clearCachedPlans()
  }
  const clearSessionMemory = (): boolean => {
    abortPending()
    clearWorkflowSchemaCache()
    billingStore?.clearWebsiteUnlinked?.()
    storeFilesHelper.clearEphemeralState()
    return true
  }
  const purgeResidueNow = (reason: PurgeReason): PurgeSessionResidueResult | null =>
    purgeCommerceSessionResidue({
      reason,
      ...(deps.sageRoot === undefined ? {} : { sageRoot: deps.sageRoot }),
      clearMemory: clearSessionMemory,
      ...(deps.onSessionResiduePurged === undefined ? {} : { onPurged: deps.onSessionResiduePurged }),
    })
  const invalidateCloudSession = (lease: VaultLease, purgeReason?: PurgeReason): void => {
    // Never clear a lease a concurrent sign-out or relogin already replaced.
    if (!deps.vault.clearIfCurrent(lease)) return
    if (purgeReason !== undefined) purgeResidueNow(purgeReason)
    deps.onCloudSessionInvalidated?.('identity-lost')
  }
  const clientDeps = (baseUrl: string, signal: AbortSignal, lease: VaultLease) => ({
    baseUrl,
    isPackaged: deps.isPackaged,
    ...(deps.desktopVersion === undefined ? {} : { desktopVersion: deps.desktopVersion }),
    ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
    signal,
    accessToken: () => sameLease(lease) ? deps.vault.refreshMaterial()?.accessToken ?? null : null,
    idToken: () => sameLease(lease) ? deps.vault.refreshMaterial()?.idToken ?? null : null,
    billingAccountId: () => billingStore?.activeAccountId() ?? null,
    rootGeneration: () => deps.rootEligibility.current()?.generation ?? null,
  })

  const attachWorkflowSummaries = <T extends { readonly items: readonly { readonly slug: string }[] }>(
    projected: T,
    rawItems: readonly { readonly slug: string; readonly summary?: string | null }[],
  ): T => {
    const bySlug = new Map<string, string>()
    for (const raw of rawItems) {
      if (typeof raw.summary === 'string' && raw.summary.trim() !== '') {
        bySlug.set(canonicalizeStoreWorkflowSlug(raw.slug), sanitizeSellerOutputText(raw.summary))
      }
    }
    if (bySlug.size === 0) return projected
    return {
      ...projected,
      items: projected.items.map((item) => {
        const summary = bySlug.get(canonicalizeStoreWorkflowSlug(item.slug))
        return summary === undefined ? item : { ...item, summary }
      }),
    }
  }

  const readPublicWorkflowDetail = async (baseUrl: string, slug: string): Promise<Response> => {
    const controller = new AbortController(); pending.add(controller)
    try {
      const store = createDesktopStoreClient({
        baseUrl,
        isPackaged: deps.isPackaged,
        ...(deps.desktopVersion === undefined ? {} : { desktopVersion: deps.desktopVersion }),
        ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
        signal: controller.signal,
        accessToken: () => null,
        rootGeneration: () => deps.rootEligibility.current()?.generation ?? null,
      })
      const outcome = await store.catalogDetail!(slug)
      return Response.json(outcome)
    } catch {
      return cloudRefusal('cloud-unreachable')
    } finally {
      pending.delete(controller)
    }
  }

  const readPublicWorkflowsFallback = async (baseUrl: string, fallbackCode: string): Promise<Response> => {
    const controller = new AbortController(); pending.add(controller)
    try {
      const store = createDesktopStoreClient({
        baseUrl,
        isPackaged: deps.isPackaged,
        ...(deps.desktopVersion === undefined ? {} : { desktopVersion: deps.desktopVersion }),
        ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
        signal: controller.signal,
        accessToken: () => null,
        rootGeneration: () => deps.rootEligibility.current()?.generation ?? null,
      })
      const publicOutcome = await store.publicCatalog()
      if (publicOutcome.state === 'read') {
        if (catalogStore !== undefined) {
          return Response.json({ state: 'read', data: attachWorkflowSummaries(catalogStore.recordRemoteCatalog(publicOutcome.data), publicOutcome.data.items) })
        }
        return Response.json({
          state: 'read',
          data: {
            cacheState: 'live' as const,
            authenticated: false,
            accountId: null,
            productUpdates: null,
            lastSyncedAt: new Date().toISOString(),
            items: publicOutcome.data.items.map((item) => ({
              ...item,
              name_zh: sanitizeSellerOutputText(item.name_zh),
              name_en: sanitizeSellerOutputText(item.name_en),
              ...(item.summary ? { summary: sanitizeSellerOutputText(item.summary) } : {}),
              ...(item.display_text ? { display_text: sanitizeSellerOutputText(item.display_text) } : {}),
              ...(item.unit_label ? { unit_label: sanitizeSellerOutputText(item.unit_label) } : {}),
            })),
          },
        })
      }
    } catch {
      // Fall through to cached catalog or honest refusal.
    } finally {
      pending.delete(controller)
    }
    const cached = catalogStore?.readCachedCatalog(fallbackCode) ?? null
    return cached !== null
      ? Response.json({ state: 'read', data: cached })
      : Response.json({ state: 'refused', code: fallbackCode, cacheState: 'empty-unreachable' })
  }

  const revokedResponseForRead = (resource: CloudCommerceRequest['resource']): Response => {
    if (resource === 'billing-accounts' && billingStore !== undefined) {
      return Response.json({
        state: 'read',
        code: 'desktop-token-revoked',
        data: billingStore.readProjection({
          includeEmpty: true,
          syncState: 'auth_error',
          syncErrorKind: 'desktop-token-revoked',
        }),
      })
    }
    return cloudRefusal('desktop-token-revoked')
  }

  return {
    cancelPending() {
      abortPending()
    },
    clearSessionMemory,
    purgeSessionResidue(reason: PurgeReason) {
      return purgeResidueNow(reason)
    },
    async read(request: CloudCommerceRequest): Promise<Response> {
      clearLocalRevocationsIfNewSession(deps.vault.sessionLease())
      if (request.resource === 'store-access-plan-pending') {
        if (deps.accessPlanHandlers === undefined) return cloudRefusal('cloud-not-configured')
        if (deps.rootEligibility.current() === null) return cloudRefusal('cloud-root-closed')
        return Response.json(deps.accessPlanHandlers.consumePending())
      }
      const config = resolveApiConfig()
      if (!config.ok) {
        if (deps.rootEligibility.current() === null) return cloudRefusal('cloud-root-closed')
        if (deps.vault.identitySession()?.issuer === 'urn:sage:local-byok') {
          if (request.resource === 'store-workflows') {
            const cached = catalogStore?.readCachedCatalog('cloud-signed-out') ?? null
            return cached !== null
              ? Response.json({ state: 'read', data: cached })
              : Response.json({ state: 'refused', code: 'cloud-signed-out', cacheState: 'empty-unreachable' })
          }
          if (request.resource === 'billing-accounts') {
            const persisted = billingStore?.readProjection({ syncState: 'auth_error', syncErrorKind: 'signed_out' }) ?? null
            if (persisted !== null) return Response.json({ state: 'read', data: persisted })
          }
          return cloudRefusal('cloud-signed-out')
        }
        if (request.resource === 'store-workflows') {
          const cached = catalogStore?.readCachedCatalog(config.code) ?? null
          return cached !== null
            ? Response.json({ state: 'read', data: cached })
            : Response.json({ state: 'refused', code: config.code, cacheState: 'empty-unreachable' })
        }
        if (request.resource === 'billing-accounts') {
          const persisted = billingStore?.readProjection({ syncState: 'failed', syncErrorKind: 'network_failed' }) ?? null
          if (persisted !== null) return Response.json({ state: 'read', data: persisted })
        }
        return cloudRefusal(config.code)
      }
      const root = deps.rootEligibility.current()
      if (root === null) {
        if (lookupRevokedCloudReason(deps.rootEligibility, deps.vault, null, null) === 'desktop-token-revoked'
          && request.resource !== 'store-workflows') {
          return revokedResponseForRead(request.resource)
        }
        return cloudRefusal('cloud-root-closed')
      }
      const lease = deps.vault.sessionLease()
      const identitySession = deps.vault.identitySession()
      const identity = identitySession?.identityHandle
      const material = deps.vault.refreshMaterial()
      if (lease === null || identity === undefined || identitySession?.issuer === 'urn:sage:local-byok' || !material?.accessToken) {
        if (lease === null && request.resource !== 'store-workflows' && request.resource !== 'store-workflow-detail'
          && lookupRevokedCloudReason(deps.rootEligibility, deps.vault, null, null) === 'desktop-token-revoked') {
          return revokedResponseForRead(request.resource)
        }
        if (request.resource === 'store-workflow-detail') {
          return readPublicWorkflowDetail(config.baseUrl, request.slug)
        }
        if (request.resource === 'store-workflows') {
          return readPublicWorkflowsFallback(config.baseUrl, 'cloud-signed-out')
        }
        if (request.resource === 'billing-accounts') {
          const persisted = billingStore?.readProjection({ syncState: 'auth_error', syncErrorKind: 'signed_out' }) ?? null
          if (persisted !== null) return Response.json({ state: 'read', data: persisted })
        }
        return cloudRefusal('cloud-signed-out')
      }
      const controller = new AbortController(); pending.add(controller)
      let bootstrapOutcome: CloudResult<CloudAccount> | null = null
      try {
        const fresh = await deps.identitySessions.ensureFresh()
        if (fresh.state !== 'fresh') {
          if (revokedReasonFor(root.generation, lease) !== null) {
            return revokedResponseForRead(request.resource)
          }
          const staleCode = fresh.code ?? 'cloud-signed-out'
          if (request.resource === 'store-workflows') {
            return readPublicWorkflowsFallback(config.baseUrl, staleCode)
          }
          if (request.resource === 'billing-accounts') {
            const persisted = billingStore?.readProjection({ syncState: 'auth_error', syncErrorKind: 'token_expired' }) ?? null
            if (persisted !== null) return Response.json({ state: 'read', data: persisted })
          }
          return cloudRefusal(staleCode)
        }
        if (deps.rootEligibility.admit(root.generation).state !== 'admitted') {
          return revokedReasonFor(root.generation, lease) !== null
            ? revokedResponseForRead(request.resource)
            : cloudRefusal('cloud-generation-stale')
        }
        if (!sameLease(lease) || deps.vault.identitySession()?.identityHandle !== identity || controller.signal.aborted) {
          return revokedReasonFor(root.generation, lease) !== null
            ? revokedResponseForRead(request.resource)
            : cloudRefusal('cloud-session-stale')
        }
        const sharedDeps = clientDeps(config.baseUrl, controller.signal, lease)
        const client = createCloudCommerceClient(sharedDeps)
        const store = createDesktopStoreClient(sharedDeps)
        const gate = ensureBootstrapGate(lease)
        const shortCircuitUnlinked = async (unlinked: BootstrapUnlinkedState): Promise<Response> => {
          if (request.resource === 'billing-accounts') {
            const projected = billingStore?.readProjection({
              includeEmpty: true,
              syncState: 'auth_error',
              syncErrorKind: 'website_unlinked',
              ...(unlinked.activationUrl === undefined ? {} : { activationUrl: unlinked.activationUrl }),
            }) ?? null
            return Response.json(projected !== null ? { state: 'read', data: projected } : { state: 'refused', ...unlinked })
          }
          if (request.resource === 'store-workflows') {
            return readPublicWorkflowsFallback(config.baseUrl, 'desktop-account-not-linked')
          }
          return Response.json({
            state: 'refused',
            code: 'desktop-account-not-linked',
            ...(unlinked.activationUrl === undefined ? {} : { activationUrl: unlinked.activationUrl }),
          })
        }

        const existingProj = billingStore?.readProjection() ?? null
        const isUnhydrated = existingProj === null || existingProj.syncErrorKind === 'website_unlinked'
        if (
          BOOTSTRAP_GATED_RESOURCES.has(request.resource)
          && !gate.linked
          && isUnhydrated
        ) {
          if (gate.unlinked !== null && request.resource !== 'account') {
            return shortCircuitUnlinked(gate.unlinked)
          }
          if (gate.inflight === null) {
            const bootstrapController = new AbortController()
            pending.add(bootstrapController)
            const bootstrapClient = createCloudCommerceClient(clientDeps(config.baseUrl, bootstrapController.signal, lease))
            const promise = bootstrapClient.account().then((outcome) => {
              if (sameLease(lease) && bootstrapGate === gate) {
                if (outcome.state === 'read') {
                  gate.linked = true
                  gate.unlinked = null
                  gate.lastActivationUrl = undefined
                  billingStore?.clearWebsiteUnlinked?.()
                } else if (outcome.code === 'desktop-account-not-linked') {
                  gate.linked = false
                  gate.unlinked = {
                    code: 'desktop-account-not-linked',
                    ...(outcome.activationUrl === undefined ? {} : { activationUrl: outcome.activationUrl }),
                  }
                  gate.lastActivationUrl = outcome.activationUrl
                  billingStore?.recordWebsiteUnlinked?.(outcome.activationUrl)
                } else if (outcome.code === 'desktop-token-revoked') {
                  recordRevocation(root.generation, lease)
                }
              }
              return outcome
            }).finally(() => {
              pending.delete(bootstrapController)
              if (gate.inflight === promise) gate.inflight = null
            })
            gate.inflight = promise
          }
          bootstrapOutcome = await gate.inflight
          const bootstrapGeneration = root.generation
          if (deps.rootEligibility.admit(bootstrapGeneration).state !== 'admitted') {
            return revokedReasonFor(bootstrapGeneration, lease) !== null
              ? revokedResponseForRead(request.resource)
              : cloudRefusal('cloud-generation-stale')
          }
          if (controller.signal.aborted || !sameLease(lease)) {
            return revokedReasonFor(bootstrapGeneration, lease) !== null
              ? revokedResponseForRead(request.resource)
              : cloudRefusal('cloud-session-stale')
          }
          if (bootstrapOutcome.state === 'refused' && bootstrapOutcome.code === 'desktop-account-not-linked') {
            if (request.resource === 'account') return Response.json(bootstrapOutcome)
            const unlinked: BootstrapUnlinkedState = {
              code: 'desktop-account-not-linked',
              ...(bootstrapOutcome.activationUrl === undefined ? {} : { activationUrl: bootstrapOutcome.activationUrl }),
            }
            return shortCircuitUnlinked(unlinked)
          }
          if (bootstrapOutcome.state === 'refused' && isDesktopSessionAuthRefusal(bootstrapOutcome.code)) {
            if (bootstrapOutcome.code === 'desktop-token-revoked') {
              recordRevocation(bootstrapGeneration, lease)
              invalidateCloudSession(lease, 'token-revoked')
              return revokedResponseForRead(request.resource)
            }
            const honest = request.resource === 'billing-accounts' && billingStore !== undefined
              ? { state: 'read' as const, data: billingStore.readProjection({ syncState: 'auth_error', syncErrorKind: 'token_expired' }) }
              : bootstrapOutcome
            invalidateCloudSession(lease)
            return Response.json(honest)
          }
        }

        let result: unknown
        if (request.resource === 'store-access-plan-receipts') {
          if (deps.accessPlanHandlers === undefined) return cloudRefusal('cloud-not-configured')
          result = deps.accessPlanHandlers.readReceipts()
        } else if (request.resource === 'store-access-plan-preview') {
          if (deps.accessPlanHandlers === undefined) return cloudRefusal('cloud-not-configured')
          result = await deps.accessPlanHandlers.preview(request.code, store)
        } else if (request.resource === 'connector-impact' || request.resource === 'knowledge-resource-tree') {
          const governance = createDesktopGovernanceClient(sharedDeps)
          const outcome = request.resource === 'connector-impact'
            ? await governance.impact(request.connectionId)
            : await governance.resourceTree(request.connectionId)
          if (outcome.state !== 'read') return Response.json(outcome)
          result = outcome.data
        } else if (request.resource === 'billing-accounts') {
          result = await readBillingAccounts(store, billingStore, catalogStore, client, (url) => {
            if (sameLease(lease) && bootstrapGate === gate) gate.lastActivationUrl = url
          })
        } else if (request.resource === 'store-workflows') {
          result = await readStoreWorkflows(store, billingStore, catalogStore)
        } else if (request.resource === 'store-workflow-detail') {
          result = await store.catalogDetail!(request.slug)
        } else if (request.resource === 'store-runs') {
          result = projectRunReadOutcome(await storeFilesHelper.autoSyncRunReadOutcome(
            await readStore(store, billingStore, request) as Awaited<ReturnType<DesktopStoreClient['runs']>>,
            controller.signal,
          ))
        } else if (request.resource === 'store-run') {
          result = projectRunReadOutcome(await storeFilesHelper.autoSyncRunReadOutcome(
            await readStore(store, billingStore, request) as Awaited<ReturnType<DesktopStoreClient['run']>>,
            controller.signal,
          ))
        } else if (request.resource === 'store-drafts') {
          result = await readStore(store, billingStore, request)
        } else if (request.resource === 'account') {
          const accountOutcome = bootstrapOutcome ?? await client.account()
          if (sameLease(lease) && bootstrapGate === gate) {
            if (accountOutcome.state === 'read') {
              gate.linked = true
              gate.unlinked = null
              gate.lastActivationUrl = undefined
              billingStore?.clearWebsiteUnlinked?.()
            } else if (accountOutcome.code === 'desktop-account-not-linked') {
              gate.linked = false
              gate.unlinked = {
                code: 'desktop-account-not-linked',
                ...(accountOutcome.activationUrl === undefined ? {} : { activationUrl: accountOutcome.activationUrl }),
              }
              gate.lastActivationUrl = accountOutcome.activationUrl
              billingStore?.recordWebsiteUnlinked?.(accountOutcome.activationUrl)
            }
          }
          result = accountOutcome
        } else if (request.resource === 'usage-ledger') {
          result = await readCloudUsageLedger((req) => readAccountBoundCommerce(client, store, billingStore, req), request.offset ?? 0)
        } else {
          result = await readAccountBoundCommerce(client, store, billingStore, request)
        }
        if (deps.rootEligibility.admit(root.generation).state !== 'admitted') {
          return revokedReasonFor(root.generation, lease) !== null
            ? revokedResponseForRead(request.resource)
            : cloudRefusal('cloud-generation-stale')
        }
        if (!sameLease(lease) || controller.signal.aborted) {
          return revokedReasonFor(root.generation, lease) !== null
            ? revokedResponseForRead(request.resource)
            : cloudRefusal('cloud-session-stale')
        }
        const refusal = refusalCodeOfOutcome(result)
        if (refusal !== null && isDesktopSessionAuthRefusal(refusal)) {
          if (refusal === 'desktop-token-revoked') {
            recordRevocation(root.generation, lease)
            invalidateCloudSession(lease, 'token-revoked')
            return revokedResponseForRead(request.resource)
          }
          const honest = request.resource === 'billing-accounts' && billingStore !== undefined
            ? { state: 'read' as const, data: billingStore.readProjection({ syncState: 'auth_error', syncErrorKind: 'token_expired' }) }
            : result
          invalidateCloudSession(lease)
          return Response.json(honest)
        }
        if (refusal !== null && isUpgradeRequiredRefusal(refusal) && request.resource === 'billing-accounts' && billingStore !== undefined) {
          return Response.json({ state: 'read', data: billingStore.readProjection({ syncState: 'auth_error', syncErrorKind: 'upgrade_required' }) })
        }
        return Response.json(result)
      } catch {
        if (revokedReasonFor(root.generation, lease) !== null) {
          return revokedResponseForRead(request.resource)
        }
        if (bootstrapOutcome !== null && bootstrapOutcome.state === 'refused' && isDesktopSessionAuthRefusal(bootstrapOutcome.code)) {
          if (bootstrapOutcome.code === 'desktop-token-revoked') {
            recordRevocation(root.generation, lease)
            invalidateCloudSession(lease, 'token-revoked')
            return revokedResponseForRead(request.resource)
          }
          return cloudRefusal(bootstrapOutcome.code)
        }
        const catchRefusal = catchFreshnessRefusal(root.generation, lease, controller.signal)
        if (catchRefusal !== null) return cloudRefusal(catchRefusal)
        if (request.resource === 'store-workflows') {
          const cached = catalogStore?.readCachedCatalog('cloud-unreachable') ?? null
          return cached !== null
            ? Response.json({ state: 'read', data: cached })
            : Response.json({ state: 'refused', code: 'cloud-unreachable', cacheState: 'empty-unreachable' })
        }
        return cloudRefusal('cloud-unreachable')
      }
      finally { pending.delete(controller) }
    },
    async action(action: CloudCommerceAction): Promise<Response> {
      clearLocalRevocationsIfNewSession(deps.vault.sessionLease())
      if ((action.action === 'operation-retry' || action.action === 'operation-reconcile')
        && deps.localOperationRecovery?.handles(action.operationId)) {
        const localOutcome = action.action === 'operation-retry'
          ? await deps.localOperationRecovery.retry(action.operationId, action.stepKey)
          : await deps.localOperationRecovery.reconcile(action.operationId)
        return Response.json(localOutcome)
      }
      if (action.action === 'open-website') {
        const config = resolveWebsiteConfig()
        if (!config.ok) return cloudRefusal(config.code === 'cloud-not-configured' ? 'cloud-website-not-configured' : 'cloud-website-url-invalid')
        try {
          if (action.section !== undefined) {
            const configuredOrigin = new URL(config.baseUrl).origin
            const candidateTarget = action.section === 'account-activate'
              ? (sanitizeActivationUrl(currentBootstrapGate()?.lastActivationUrl) ?? WEBSITE_SECTION_PATHS['account-activate'])
              : WEBSITE_SECTION_PATHS[action.section]
            let resolved = new URL(candidateTarget, config.baseUrl)
            if (resolved.origin !== configuredOrigin) {
              resolved = new URL(WEBSITE_SECTION_PATHS[action.section], config.baseUrl)
            }
            await deps.openExternal(resolved.toString())
          } else {
            await deps.openExternal(config.baseUrl)
          }
          return Response.json({ state: 'opened' })
        }
        catch { return cloudRefusal('cloud-website-open-failed') }
      }
      if (action.action === 'billing-account-select') {
        if (deps.rootEligibility.current() === null) return cloudRefusal('cloud-root-closed')
        if (billingStore === undefined) return cloudRefusal('cloud-not-configured')
        const projection = billingStore.selectAccount({
          accountId: action.accountId,
          ...(action.confirmInitial === undefined ? {} : { confirmInitial: action.confirmInitial }),
        })
        return Response.json({ state: 'read', data: projection })
      }
      if (action.action === 'billing-account-dismiss-fallback') {
        if (deps.rootEligibility.current() === null) return cloudRefusal('cloud-root-closed')
        if (billingStore === undefined) return cloudRefusal('cloud-not-configured')
        const projection = billingStore.dismissFallbackNotice()
        return Response.json({ state: 'read', data: projection })
      }
      const root = deps.rootEligibility.current()
      if (root === null) {
        if (lookupRevokedCloudReason(deps.rootEligibility, deps.vault, null, null) === 'desktop-token-revoked') {
          return cloudRefusal('desktop-token-revoked')
        }
        return cloudRefusal('cloud-root-closed')
      }
      const config = resolveApiConfig()
      const lease = deps.vault.sessionLease()
      const identitySession = deps.vault.identitySession()
      const identity = identitySession?.identityHandle
      const material = deps.vault.refreshMaterial()
      const signedOutOrLocal = lease === null
        || identity === undefined
        || identitySession?.issuer === 'urn:sage:local-byok'
        || !material?.accessToken
      if (!config.ok || signedOutOrLocal) {
        if (config.ok && lease === null && action.action !== 'store-signup'
          && lookupRevokedCloudReason(deps.rootEligibility, deps.vault, null, null) === 'desktop-token-revoked') {
          return cloudRefusal('desktop-token-revoked')
        }
        if (action.action === 'store-signup' && catalogStore !== undefined) {
          const queued = catalogStore.queueLocalSignup({
            workflow: action.workflow,
            ...(action.notify === undefined ? {} : { notify: action.notify }),
          })
          return Response.json({ state: 'read', data: queued })
        }
        return cloudRefusal(!config.ok ? config.code : 'cloud-signed-out')
      }
      const controller = new AbortController(); pending.add(controller)
      try {
        const fresh = await deps.identitySessions.ensureFresh()
        if (fresh.state !== 'fresh') {
          if (revokedReasonFor(root.generation, lease) !== null) {
            return cloudRefusal('desktop-token-revoked')
          }
          if (action.action === 'store-signup' && catalogStore !== undefined) {
            const queued = catalogStore.queueLocalSignup({
              workflow: action.workflow,
              ...(action.notify === undefined ? {} : { notify: action.notify }),
            })
            return Response.json({ state: 'read', data: queued })
          }
          return cloudRefusal(fresh.code ?? 'cloud-signed-out')
        }
        if (deps.rootEligibility.admit(root.generation).state !== 'admitted') {
          return cloudRefusal(revokedReasonFor(root.generation, lease) ?? 'cloud-generation-stale')
        }
        if (!sameLease(lease) || deps.vault.identitySession()?.identityHandle !== identity || controller.signal.aborted) {
          return cloudRefusal(revokedReasonFor(root.generation, lease) ?? 'cloud-session-stale')
        }
        const depsForCloud = clientDeps(config.baseUrl, controller.signal, lease)
        const store = createDesktopStoreClient(depsForCloud)
        const refreshCreditsAfterMutation = async (): Promise<void> => {
          if (billingStore === undefined) return
          try {
            billingStore.invalidateSnapshot(billingStore.activeAccountId())
            const billingClient = createCloudCommerceClient(depsForCloud)
            const refreshed = await billingClient.billing()
            if (refreshed.state === 'read') billingStore.recordBillingSnapshot(refreshed.data)
          } catch {
            // The store action already succeeded; a failed credits refresh leaves the cache invalidated.
          }
        }
        let result: unknown
        if (action.action === 'store-access-plan-confirm' || action.action === 'store-access-plan-receipt-flush') {
          if (deps.accessPlanHandlers === undefined) return cloudRefusal('cloud-not-configured')
          result = action.action === 'store-access-plan-confirm'
            ? await deps.accessPlanHandlers.confirm(action, store)
            : await deps.accessPlanHandlers.flushReceipts(action.code, store)
        } else if (action.action === 'knowledge-validate-range' || action.action === 'knowledge-query-preview'
          || action.action === 'operation-retry' || action.action === 'operation-reconcile') {
          const governance = createDesktopGovernanceClient(depsForCloud)
          const outcome = action.action === 'knowledge-validate-range' ? await governance.validateRange(action)
            : action.action === 'knowledge-query-preview' ? await governance.queryPreview(action.baseId, action.query)
              : action.action === 'operation-retry' ? await governance.retry(action.operationId, action.stepKey)
                : await governance.reconcile(action.operationId)
          if (outcome.state !== 'read') return Response.json(outcome)
          result = outcome.data
        } else if (action.action === 'store-signup') {
          result = await performStoreSignup(store, billingStore, catalogStore, action)
        } else {
          result = await performCustomOrStoreAction(store, billingStore, storeFilesHelper, action, controller.signal, refreshCreditsAfterMutation)
        }
        if (deps.rootEligibility.admit(root.generation).state !== 'admitted') {
          return cloudRefusal(revokedReasonFor(root.generation, lease) ?? 'cloud-generation-stale')
        }
        if (!sameLease(lease) || controller.signal.aborted) {
          return cloudRefusal(revokedReasonFor(root.generation, lease) ?? 'cloud-session-stale')
        }
        const refusal = refusalCodeOfOutcome(result)
        if (refusal !== null && isDesktopSessionAuthRefusal(refusal)) {
          if (refusal === 'desktop-token-revoked') {
            recordRevocation(root.generation, lease)
            invalidateCloudSession(lease, 'token-revoked')
            return cloudRefusal('desktop-token-revoked')
          }
          invalidateCloudSession(lease)
        }
        return Response.json(result)
      } catch {
        if (revokedReasonFor(root.generation, lease) !== null) {
          return cloudRefusal('desktop-token-revoked')
        }
        const catchRefusal = catchFreshnessRefusal(root.generation, lease, controller.signal)
        if (catchRefusal !== null) return cloudRefusal(catchRefusal)
        if (action.action === 'store-signup' && catalogStore !== undefined) {
          const queued = catalogStore.queueLocalSignup({
            workflow: action.workflow,
            ...(action.notify === undefined ? {} : { notify: action.notify }),
          })
          return Response.json({ state: 'read', data: queued })
        }
        return cloudRefusal('cloud-unreachable')
      }
      finally { pending.delete(controller) }
    },
    async revokeToken(accessToken: string, reason = 'desktop_self_logout'): Promise<void> {
      const token = typeof accessToken === 'string' ? accessToken.trim() : ''
      if (token === '') return
      const config = resolveApiConfig()
      if (!config.ok) return
      if (deps.rootEligibility.current() === null) return
      const client = createCloudCommerceClient({
        baseUrl: config.baseUrl,
        isPackaged: deps.isPackaged,
        ...(deps.desktopVersion === undefined ? {} : { desktopVersion: deps.desktopVersion }),
        ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
        timeoutMs: 3_000,
        accessToken: () => token,
        billingAccountId: () => null,
        rootGeneration: () => deps.rootEligibility.current()?.generation ?? null,
      })
      await client.revokeToken(reason).catch(() => undefined)
    },
  }
}

async function readBillingAccounts(
  store: DesktopStoreClient,
  billingStore: BillingAccountPersistenceStore | undefined,
  catalogStore: StoreWorkflowCatalogStore | undefined,
  client?: CloudCommerceClient,
  onActivationUrl?: (url: string | undefined) => void,
) {
  const outcome = await store.accounts()
  if (outcome.state === 'read') {
    const projection = billingStore !== undefined
      ? billingStore.reconcileRemoteAccounts(outcome.data)
      : {
          accounts: [],
          activeBillingAccountId: null,
          initialAccountConfirmed: false,
          accountState: 'none_available' as const,
          needsInitialSelection: false,
          fallbackNotice: null,
        }
    if (catalogStore !== undefined && catalogStore.readSignups().some((s) => s.syncState === 'queued_local')) {
      await catalogStore.flushPendingSignups((entry) => store.signup(entry)).catch(() => 0)
    }
    return { state: 'read' as const, data: projection }
  }
  if (outcome.code === 'desktop-account-not-linked') {
    let activationUrl = outcome.activationUrl
    if (client !== undefined) {
      const linked = await client.account()
      if (linked.state === 'read') return readBillingAccounts(store, billingStore, catalogStore)
      if (linked.code === 'desktop-account-not-linked' && linked.activationUrl !== undefined) {
        activationUrl = linked.activationUrl
      }
    }
    onActivationUrl?.(activationUrl)
    billingStore?.recordWebsiteUnlinked?.(activationUrl)
    const unlinked = billingStore?.readProjection({
      includeEmpty: true,
      syncState: 'auth_error',
      syncErrorKind: 'website_unlinked',
      ...(activationUrl === undefined ? {} : { activationUrl }),
    }) ?? null
    return unlinked !== null ? { state: 'read' as const, data: unlinked } : outcome
  }
  if (isDesktopSessionAuthRefusal(outcome.code)) return outcome
  if (isUpgradeRequiredRefusal(outcome.code)) {
    const upgraded = billingStore?.readProjection({ syncState: 'auth_error', syncErrorKind: 'upgrade_required' }) ?? null
    return upgraded !== null ? { state: 'read' as const, data: upgraded } : outcome
  }
  if (isRateLimitedRefusal(outcome.code)) {
    const cached = billingStore?.readProjection({ syncState: 'failed', syncErrorKind: 'network_failed' }) ?? null
    const code = outcome.code === 'store-http-429' ? 'PROVISIONING_RATE_LIMITED' : outcome.code
    if (cached !== null) {
      return {
        state: 'read' as const,
        data: {
          ...cached,
          rateLimited: true,
          retryAfterSeconds: outcome.retryAfterSeconds ?? null,
          cachedSnapshot: cached,
        },
      }
    }
    return {
      state: 'refused' as const,
      code,
      rateLimited: true,
      retryAfterSeconds: outcome.retryAfterSeconds ?? null,
      cachedSnapshot: null,
    }
  }
  const cached = billingStore?.readProjection({ syncState: 'failed', syncErrorKind: 'network_failed' }) ?? null
  return cached !== null ? { state: 'read' as const, data: cached } : outcome
}

async function readStoreWorkflows(
  store: DesktopStoreClient,
  billingStore: BillingAccountPersistenceStore | undefined,
  catalogStore: StoreWorkflowCatalogStore | undefined,
) {
  if (catalogStore !== undefined && catalogStore.readSignups().some((s) => s.syncState === 'queued_local')) {
    await catalogStore.flushPendingSignups((entry) => store.signup(entry)).catch(() => 0)
  }
  const attemptedAccount = billingStore?.activeAccountId() ?? null
  let outcome = await store.workflows()
  if (
    outcome.state === 'refused'
    && (outcome.code === 'ACCOUNT_UNAVAILABLE' || outcome.code === 'ACCOUNT_MISMATCH')
    && billingStore !== undefined
  ) {
    const fallback = billingStore.handleAccountRefusalFallback(attemptedAccount, outcome.code)
    if (fallback !== null) outcome = await store.workflows()
  }
  if (outcome.state === 'read') {
    if (catalogStore !== undefined) {
      const projected = catalogStore.recordRemoteCatalog(outcome.data)
      const bySlug = new Map<string, string>()
      for (const raw of outcome.data.items) {
        if (typeof raw.summary === 'string' && raw.summary.trim() !== '') {
          bySlug.set(canonicalizeStoreWorkflowSlug(raw.slug), sanitizeSellerOutputText(raw.summary))
        }
      }
      return {
        state: 'read' as const,
        data: bySlug.size === 0 ? projected : {
          ...projected,
          items: projected.items.map((item) => {
            const summary = bySlug.get(canonicalizeStoreWorkflowSlug(item.slug))
            return summary === undefined ? item : { ...item, summary }
          }),
        },
      }
    }
    return {
      state: 'read' as const,
      data: {
        cacheState: 'live' as const,
        authenticated: outcome.data.authenticated,
        accountId: outcome.data.account_id,
        productUpdates: outcome.data.product_updates,
        lastSyncedAt: new Date().toISOString(),
        items: outcome.data.items.map((item) => ({
          ...item,
          name_zh: sanitizeSellerOutputText(item.name_zh),
          name_en: sanitizeSellerOutputText(item.name_en),
          ...(item.summary ? { summary: sanitizeSellerOutputText(item.summary) } : {}),
          ...(item.display_text ? { display_text: sanitizeSellerOutputText(item.display_text) } : {}),
          ...(item.unit_label ? { unit_label: sanitizeSellerOutputText(item.unit_label) } : {}),
          signup: item.signup === null
            ? null
            : {
                ...item.signup,
                syncState: 'synced' as const,
                receiptText: SIGNUP_SYNCED_RECEIPT_TEXT,
              },
        })),
      },
    }
  }
  if (isDesktopSessionAuthRefusal(outcome.code)) return outcome
  const cached = catalogStore?.readCachedCatalog(outcome.code) ?? null
  if (cached !== null) return { state: 'read' as const, data: cached }
  return { state: 'refused' as const, code: outcome.code, cacheState: 'empty-unreachable' as const }
}

type AccountBoundCommerceRequest =
  | { readonly resource: 'billing' | 'subscriptions' }
  | { readonly resource: 'orders' | 'usage'; readonly offset: number }
  | { readonly resource: 'order-detail'; readonly orderId: string }

async function readAccountBoundCommerce(
  client: CloudCommerceClient,
  store: DesktopStoreClient,
  billingStore: BillingAccountPersistenceStore | undefined,
  request: AccountBoundCommerceRequest,
) {
  if (billingStore !== undefined && billingStore.activeAccountId() === null) {
    const accountsRes = await store.accounts()
    if (accountsRes.state === 'read') {
      billingStore.reconcileRemoteAccounts(accountsRes.data)
    } else if (isDesktopSessionAuthRefusal(accountsRes.code)) {
      return accountsRes
    }
  }
  const attemptedAccountId = billingStore?.activeAccountId() ?? null
  if (request.resource === 'billing') {
    let outcome = await client.billing()
    if (
      outcome.state === 'refused'
      && outcome.code === 'ACCOUNT_MISMATCH'
      && billingStore !== undefined
    ) {
      const fallback = billingStore.handleAccountRefusalFallback(attemptedAccountId, outcome.code)
      if (fallback !== null && fallback.activeBillingAccountId !== attemptedAccountId) {
        outcome = await client.billing()
      }
    }
    if (outcome.state === 'read') {
      if (billingStore === undefined) return { ...outcome, data: projectSellerBilling(outcome.data) }
      const stamped = billingStore.recordBillingSnapshot(outcome.data)
      return { state: 'read' as const, data: stamped }
    }
    if (isRateLimitedRefusal(outcome.code)) {
      if (billingStore === undefined && outcome.retryAfterSeconds === undefined) return outcome
      const cachedSnapshot = billingStore?.readCachedBilling(attemptedAccountId) ?? null
      return {
        state: 'refused' as const,
        code: outcome.code,
        rateLimited: true,
        retryAfterSeconds: outcome.retryAfterSeconds ?? null,
        cachedSnapshot,
      }
    }
    return outcome
  }
  const invoke = () => {
    if (request.resource === 'order-detail') return client.orderDetail(request.orderId)
    if (request.resource === 'orders' || request.resource === 'usage') return client[request.resource](request.offset)
    return client.subscriptions()
  }
  let outcome = await invoke()
  if (
    outcome.state === 'refused'
    && outcome.code === 'ACCOUNT_MISMATCH'
    && billingStore !== undefined
  ) {
    const fallback = billingStore.handleAccountRefusalFallback(attemptedAccountId, outcome.code)
    if (fallback !== null && fallback.activeBillingAccountId !== attemptedAccountId) {
      outcome = await invoke()
    }
  }
  return outcome
}

async function readStore(
  store: DesktopStoreClient,
  billingStore: BillingAccountPersistenceStore | undefined,
  request: Extract<CloudCommerceRequest, { resource: 'store-runs' | 'store-run' | 'store-drafts' }>,
) {
  const invoke = () => {
    if (request.resource === 'store-runs') return store.runs()
    if (request.resource === 'store-run') return store.run(request.runId)
    return store.drafts(request.runId)
  }
  const attempted = billingStore?.activeAccountId() ?? null
  const outcome = await invoke()
  if (
    outcome.state === 'refused'
    && (outcome.code === 'ACCOUNT_UNAVAILABLE' || outcome.code === 'ACCOUNT_MISMATCH')
    && billingStore !== undefined
  ) {
    const fallback = billingStore.handleAccountRefusalFallback(attempted, outcome.code)
    if (fallback !== null && fallback.activeBillingAccountId !== attempted) {
      return invoke()
    }
  }
  return outcome
}

async function performStoreSignup(
  store: DesktopStoreClient,
  billingStore: BillingAccountPersistenceStore | undefined,
  catalogStore: StoreWorkflowCatalogStore | undefined,
  action: Extract<CloudCommerceAction, { action: 'store-signup' }>,
) {
  const attempted = billingStore?.activeAccountId() ?? null
  let outcome = await store.signup({
    workflow: action.workflow,
    ...(action.notify === undefined ? {} : { notify: action.notify }),
  })
  if (
    outcome.state === 'refused'
    && (outcome.code === 'ACCOUNT_UNAVAILABLE' || outcome.code === 'ACCOUNT_MISMATCH')
    && billingStore !== undefined
  ) {
    const fallback = billingStore.handleAccountRefusalFallback(attempted, outcome.code)
    if (fallback !== null && fallback.activeBillingAccountId !== attempted) {
      outcome = await store.signup({
        workflow: action.workflow,
        ...(action.notify === undefined ? {} : { notify: action.notify }),
      })
    }
  }
  if (outcome.state === 'read') {
    const data = catalogStore !== undefined
      ? catalogStore.recordSyncedSignup(outcome.data)
      : {
          workflow: outcome.data.workflow,
          uiSlug: outcome.data.uiSlug,
          registered: true as const,
          notify: outcome.data.notify,
          created: outcome.data.created,
          created_at: outcome.data.created_at,
          syncState: 'synced' as const,
          receiptText: SIGNUP_SYNCED_RECEIPT_TEXT,
        }
    return { state: 'read' as const, data }
  }
  if (isTransientOfflineStoreCode(outcome.code) && catalogStore !== undefined) {
    const queued = catalogStore.queueLocalSignup({
      workflow: action.workflow,
      ...(action.notify === undefined ? {} : { notify: action.notify }),
    })
    return { state: 'read' as const, data: queued }
  }
  return outcome
}

async function performCustomOrStoreAction(
  store: DesktopStoreClient,
  billingStore: BillingAccountPersistenceStore | undefined,
  storeFilesHelper: ReturnType<typeof createStoreFilesAndDeliverablesRuntime>,
  action: CloudCommerceAction,
  signal: AbortSignal,
  refreshCredits?: () => Promise<void>,
) {
  const attempted = billingStore?.activeAccountId() ?? null
  const custom = await storeFilesHelper.handleCustomStoreAction(store, action, signal)
  if (custom !== null) {
    if (
      custom.state === 'refused'
      && (custom.code === 'ACCOUNT_UNAVAILABLE' || custom.code === 'ACCOUNT_MISMATCH')
      && billingStore !== undefined
    ) {
      const fallback = billingStore.handleAccountRefusalFallback(attempted, custom.code)
      if (fallback !== null && fallback.activeBillingAccountId !== attempted) {
        const retried = await storeFilesHelper.handleCustomStoreAction(store, action, signal)
        if (retried !== null) return retried
      }
    }
    return custom
  }
  const outcome = await performStoreAction(store, billingStore, action as DesktopStoreAction)
  if (outcome.state !== 'read') return outcome
  const creditsMutating = action.action === 'store-start'
    || action.action === 'store-cancel'
    || action.action === 'store-accept'
    || action.action === 'store-appeal'
  if (creditsMutating && refreshCredits !== undefined) await refreshCredits()
  if (action.action === 'store-start') {
    return projectRunReadOutcome(await storeFilesHelper.autoSyncRunReadOutcome(
      outcome as { readonly state: 'read'; readonly data: DesktopStoreRunSummary },
      signal,
    ))
  }
  if (action.action === 'store-cancel' || action.action === 'store-accept' || action.action === 'store-appeal' || action.action === 'store-appeal-supplement') {
    return projectRunReadOutcome(outcome as { readonly state: 'read'; readonly data: DesktopStoreRunSummary })
  }
  if (action.action === 'store-draft-export' && action.format === 'export') {
    return {
      state: 'read' as const,
      data: storeFilesHelper.materializeReviewedDraftExport(outcome.data as DesktopStoreDraftExport),
    }
  }
  return outcome
}

async function performStoreAction(
  store: DesktopStoreClient,
  billingStore: BillingAccountPersistenceStore | undefined,
  action: DesktopStoreAction,
) {
  const attempted = billingStore?.activeAccountId() ?? null
  const outcome = await store.act(action)
  if (
    outcome.state === 'refused'
    && (outcome.code === 'ACCOUNT_UNAVAILABLE' || outcome.code === 'ACCOUNT_MISMATCH')
    && billingStore !== undefined
  ) {
    const fallback = billingStore.handleAccountRefusalFallback(attempted, outcome.code)
    if (fallback !== null && fallback.activeBillingAccountId !== attempted) {
      return store.act(action)
    }
  }
  return outcome
}
