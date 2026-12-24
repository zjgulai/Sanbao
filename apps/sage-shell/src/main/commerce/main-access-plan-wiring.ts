/**
 * Wave F4 (`TKT-F4-03` / `B-04`): Cohesive main-process factory assembling all 6 real
 * `AccessPlan` mounters (`skill`, `workflow`, `knowledge_base`, `extension_package`,
 * `workbench` / `DutySlot`, `tool_service` / `connector`), `/artifacts/<slug>` controlled
 * puller fallback, `.sagepack` / extension unpacker, `connectorRegistry` pre-registration,
 * and `profile-current.json` JSON / `seatId` binding.
 *
 * Keeps `src/main/index.ts` under its `<= 1,460L` hard budget (`1,426L`).
 */
import { isRecord } from '../../base/record.js'
import type { RootEligibility } from '../../base/root-eligibility.js'
import {
  ACCESS_PLAN_CODE_RE,
  type DesktopStoreAccessPlanPullResponse,
} from '../../domain/access-plan-contracts.js'
import type { LedgerSqliteStore } from '../../persistence/ledger-sqlite-store.js'
import type { SagePaths } from '../../profile/paths.js'
import type { TokenVault } from '../authority/token-vault.js'
import type { SafeStorageCipherPort } from '../authority/token-vault-persistence.js'
import type { AutomationStore } from '../domain/automation-store.js'
import { createConnectorRegistry } from '../extensions/connector-registry.js'
import { createConnectorSecretVault } from '../extensions/connector-secret-vault.js'
import type { PlaybookStore } from '../knowledge/playbook-store.js'
import { readArtifactBuildStamp } from '../shell/build-stamp.js'
import type { StoreDeepLinkIntake } from '../shell/store-deeplink-intake.js'
import type { AccessPlanComponentSupplementalSpecs } from './access-plan-coordinator.js'
import {
  ensurePendingConnectorPreRegistered,
  readActiveProfileGenerationPlugins,
  unpackAndMountHostExtensionPackage,
  type AccessPlanConnectorRegistryPort,
} from './access-plan-item-mounters.js'
import type { AccessPlanReceiptQueue } from './access-plan-receipt-queue.js'
import {
  adaptPlaybookWiringToStore,
  createAccessPlanSessionHandlers,
  type AccessPlanArtifactPullFn,
  type AccessPlanSessionHandlers,
  type PlaybookWiringSurface,
} from './access-plan-session-handlers.js'
import { createBillingAccountStore } from './billing-account-store.js'
import { ownerIdentityFromVault } from './owner-envelope.js'
import {
  normalizeCloudCommerceOrigin,
  parseRetryAfterSeconds,
  readBoundedCloudBody,
  resolveCloudCommerceBaseUrl,
  validateLoopbackHttpOrigin,
} from './cloud-commerce-client.js'
import {
  assertControlledStoreOrigin,
  bearerTokenAllowsDesktopStoreScope,
  parseDesktopAccessPlanArtifactResponse,
} from './desktop-store-access-plan.js'
import { protocolNegotiationHeaders } from './desktop-protocol.js'

const ARTIFACT_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u
const MAX_ARTIFACT_BUNDLE_BYTES = 4 * 1024 * 1024
const ARTIFACT_FETCH_TIMEOUT_MS = 10_000

export interface DirectArtifactPullerDeps {
  readonly isPackaged: boolean
  readonly env: Readonly<Record<string, string | undefined>>
  readonly resourcesPath?: string
  readonly buildStampBaseUrl?: string | null
  readonly baseUrl?: string
  readonly accessToken: () => string | null
  readonly billingAccountId?: () => string | null
  readonly rootGeneration?: () => number | null
  readonly fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  readonly timeoutMs?: number
  readonly desktopVersion?: string
}

/**
 * Controlled-origin `/api/desktop/store/access-plans/<plan_code>/artifacts/<slug>` puller.
 * Used automatically whenever a `DesktopStoreClient` instance does not expose
 * `getAccessPlanArtifact` directly (e.g. standalone main wiring tests).
 */
export function createDirectAccessPlanArtifactPuller(
  deps: DirectArtifactPullerDeps,
): AccessPlanArtifactPullFn {
  const fetchFn = deps.fetchImpl ?? ((url: string, init: RequestInit) => fetch(url, init))
  const timeoutMs = deps.timeoutMs ?? ARTIFACT_FETCH_TIMEOUT_MS
  const negotiationHeaders = protocolNegotiationHeaders(deps.desktopVersion)

  const resolveOrigin = (): { readonly ok: true; readonly origin: string } | { readonly ok: false; readonly code: string } => {
    if (typeof deps.baseUrl === 'string' && deps.baseUrl.trim() !== '') {
      if (!deps.isPackaged) {
        const loopback = validateLoopbackHttpOrigin(deps.baseUrl)
        if (loopback.ok) return { ok: true, origin: loopback.origin }
      }
      const controlled = assertControlledStoreOrigin(deps.baseUrl)
      if (!controlled.ok) return controlled
      return { ok: true, origin: normalizeCloudCommerceOrigin(controlled.origin) }
    }
    const resourcesPath = deps.resourcesPath
      ?? (typeof process !== 'undefined' && typeof (process as { resourcesPath?: unknown }).resourcesPath === 'string'
        ? (process as { resourcesPath: string }).resourcesPath
        : undefined)
    const stamp = deps.isPackaged && typeof resourcesPath === 'string' && resourcesPath !== ''
      ? readArtifactBuildStamp(resourcesPath)
      : null
    const stampUrl = deps.buildStampBaseUrl !== undefined
      ? deps.buildStampBaseUrl
      : stamp?.cloudCommerceBaseUrl
    const resolved = resolveCloudCommerceBaseUrl({
      isPackaged: deps.isPackaged,
      env: deps.env,
      buildStampBaseUrl: stampUrl,
      buildStamp: stamp,
    })
    return resolved.ok ? { ok: true, origin: resolved.baseUrl } : { ok: false, code: resolved.code }
  }

  return async (planCode, slug, options) => {
    if (!ACCESS_PLAN_CODE_RE.test(planCode) || !ARTIFACT_SLUG_RE.test(slug)) {
      return { state: 'refused', code: 'INVALID_REQUEST' }
    }
    if (deps.rootGeneration !== undefined && deps.rootGeneration() === null) {
      return { state: 'refused', code: 'cloud-root-closed' }
    }
    const originOutcome = resolveOrigin()
    if (!originOutcome.ok) return { state: 'refused', code: originOutcome.code }

    const token = deps.accessToken()
    if (token === null || token.trim() === '') {
      return { state: 'refused', code: 'cloud-signed-out' }
    }
    if (!bearerTokenAllowsDesktopStoreScope(token)) {
      return { state: 'refused', code: 'desktop-token-scope-denied' }
    }

    const accountId = options?.billingAccountId?.trim() || deps.billingAccountId?.()?.trim() || ''
    if (accountId === '') {
      return { state: 'refused', code: 'ACCOUNT_CONTEXT_REQUIRED' }
    }

    const url = `${originOutcome.origin}/api/desktop/store/access-plans/${encodeURIComponent(planCode)}/artifacts/${encodeURIComponent(slug)}`
    let response: Response
    try {
      response = await fetchFn(url, {
        method: 'GET',
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          ...negotiationHeaders,
          accept: 'application/json',
          authorization: `Bearer ${token}`,
          'x-billing-account': accountId,
        },
      })
    } catch {
      return { state: 'refused', code: 'cloud-unreachable' }
    }

    const rawBody = await readBoundedCloudBody(response, MAX_ARTIFACT_BUNDLE_BYTES).catch(() => null)
    if (rawBody === 'too-large') return { state: 'refused', code: 'cloud-response-too-large' }
    if (rawBody === null) return { state: 'refused', code: 'cloud-unreachable' }

    let parsedJson: unknown = null
    try {
      parsedJson = rawBody.trim() === '' ? null : JSON.parse(rawBody)
    } catch {
      parsedJson = null
    }

    if (!response.ok) {
      const retryAfterSeconds = response.status === 429
        ? parseRetryAfterSeconds(response.headers.get('retry-after'), options?.nowMs)
        : undefined
      if (isRecord(parsedJson)) {
        if (isRecord(parsedJson.error) && typeof parsedJson.error.code === 'string' && parsedJson.error.code !== '') {
          return retryAfterSeconds === undefined
            ? { state: 'refused', code: parsedJson.error.code }
            : { state: 'refused', code: parsedJson.error.code, retryAfterSeconds }
        }
        if (typeof parsedJson.code === 'string' && parsedJson.code !== '') {
          return retryAfterSeconds === undefined
            ? { state: 'refused', code: parsedJson.code }
            : { state: 'refused', code: parsedJson.code, retryAfterSeconds }
        }
      }
      const fallbackCode = response.status === 426 ? 'UPGRADE_REQUIRED' : `store-http-${String(response.status)}`
      return retryAfterSeconds === undefined
        ? { state: 'refused', code: fallbackCode }
        : { state: 'refused', code: fallbackCode, retryAfterSeconds }
    }

    const parsedArtifact = parseDesktopAccessPlanArtifactResponse(parsedJson, planCode)
    if (parsedArtifact === null) {
      return { state: 'refused', code: 'cloud-response-invalid' }
    }
    return { state: 'read', data: parsedArtifact }
  }
}

export interface MainAccessPlanWiringDeps {
  readonly paths: SagePaths
  readonly hostVersion: string
  readonly hostInstanceId?: string
  readonly isPackaged?: boolean
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly resourcesPath?: string
  readonly buildStampBaseUrl?: string | null
  readonly baseUrl?: string
  readonly vault?: Pick<TokenVault, 'refreshMaterial' | 'identitySession'>
  readonly rootEligibility?: Pick<RootEligibility, 'current'>
  readonly connectorSecretCipher?: SafeStorageCipherPort | null
  readonly connectorRegistry?: AccessPlanConnectorRegistryPort
  readonly playbookStore?: PlaybookStore
  readonly playbookWiring?: PlaybookWiringSurface
  readonly automationStore: AutomationStore
  readonly deepLinkIntake?: Pick<StoreDeepLinkIntake, 'consumePendingTrigger'>
  readonly receiptQueue?: AccessPlanReceiptQueue
  readonly fetchImpl?: (url: string, init: RequestInit) => Promise<Response>
  readonly pullArtifact?: AccessPlanArtifactPullFn
  readonly desktopVersion?: string
  readonly supplementalSpecsForPlan?: (
    pulled: DesktopStoreAccessPlanPullResponse,
  ) => AccessPlanComponentSupplementalSpecs | undefined
  readonly ledgerStore?: Pick<LedgerSqliteStore, 'recordAuditCheckpoint'> | null
  readonly knownSecrets?: () => readonly string[]
  readonly nowMs?: () => number
}

export function createMainAccessPlanSessionHandlers(
  deps: MainAccessPlanWiringDeps,
): AccessPlanSessionHandlers {
  const playbookStore = deps.playbookStore
    ?? (deps.playbookWiring !== undefined ? adaptPlaybookWiringToStore(deps.playbookWiring) : null)
  if (playbookStore === null) {
    throw new Error('sage shell: createMainAccessPlanSessionHandlers requires playbookStore or playbookWiring')
  }

  const connectorRegistry: AccessPlanConnectorRegistryPort = deps.connectorRegistry
    ?? createConnectorRegistry({
      sageRoot: deps.paths.root,
      vault: createConnectorSecretVault({
        sageRoot: deps.paths.root,
        cipher: deps.connectorSecretCipher ?? null,
      }),
    })

  const billingStore = createBillingAccountStore({
    sageRoot: deps.paths.root,
    resolveOwner: () => ownerIdentityFromVault(deps.vault),
  })

  const pullArtifact: AccessPlanArtifactPullFn = deps.pullArtifact
    ?? createDirectAccessPlanArtifactPuller({
      isPackaged: deps.isPackaged ?? false,
      env: deps.env ?? {},
      ...(deps.resourcesPath === undefined ? {} : { resourcesPath: deps.resourcesPath }),
      ...(deps.buildStampBaseUrl === undefined ? {} : { buildStampBaseUrl: deps.buildStampBaseUrl }),
      ...(deps.baseUrl === undefined ? {} : { baseUrl: deps.baseUrl }),
      ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
      ...(deps.desktopVersion === undefined ? {} : { desktopVersion: deps.desktopVersion }),
      accessToken: () => {
        const session = deps.vault?.identitySession() ?? null
        if (session === null || session.issuer === 'urn:sage:local-byok') return null
        const token = deps.vault?.refreshMaterial()?.accessToken ?? null
        return token !== null && token !== '' ? token : null
      },
      billingAccountId: () => billingStore.activeAccountId(),
      rootGeneration: () => (deps.rootEligibility === undefined ? 1 : deps.rootEligibility.current()?.generation ?? null),
    })

  const collectKnownSecrets = (): readonly string[] => {
    const out: string[] = []
    const vaultToken = deps.vault?.refreshMaterial()?.accessToken
    if (typeof vaultToken === 'string' && vaultToken !== '') out.push(vaultToken)
    for (const extra of deps.knownSecrets?.() ?? []) {
      if (typeof extra === 'string' && extra !== '' && !out.includes(extra)) out.push(extra)
    }
    return out
  }

  return createAccessPlanSessionHandlers({
    paths: deps.paths,
    hostVersion: deps.hostVersion,
    ...(deps.hostInstanceId === undefined ? {} : { hostInstanceId: deps.hostInstanceId }),
    playbookStore,
    automationStore: deps.automationStore,
    ...(deps.deepLinkIntake === undefined ? {} : { deepLinkIntake: deps.deepLinkIntake }),
    ...(deps.receiptQueue === undefined ? {} : { receiptQueue: deps.receiptQueue }),
    connectorRegistry,
    activeGenerationPlugins: () => readActiveProfileGenerationPlugins(deps.paths),
    mountExtensionPackage: (extInput) => {
      const expectedArtifactSha256 = extInput.item?.artifact_delivery?.artifact_sha256
        ?? extInput.bundle?.expectedArtifactSha256
      return unpackAndMountHostExtensionPackage(deps.paths, {
        slug: extInput.slug,
        packageName: extInput.packageName,
        version: extInput.item?.pinned_version ?? extInput.spec,
        ...(extInput.planCode === undefined ? {} : { planCode: extInput.planCode }),
        requiresHostRestart: extInput.bundle?.requiresHostRestart
          ?? extInput.item?.artifact_delivery?.requires_host_restart
          ?? true,
        expectedSlug: extInput.item?.slug ?? extInput.slug,
        expectedArtifactKind: 'extension_package',
        ...(expectedArtifactSha256 === undefined ? {} : { expectedArtifactSha256 }),
        ...(extInput.bundle === undefined ? {} : { bundle: extInput.bundle }),
      })
    },
    mountConnector: (connInput) => {
      const reg = ensurePendingConnectorPreRegistered(
        { paths: deps.paths, connectorRegistry },
        connInput.slug,
        connInput.version,
        connInput.bundle,
      )
      if (!reg.ok) return { state: 'failed', code: reg.code }
      return reg.authorizedAndActive
        ? { state: 'mounted-active' }
        : { state: 'pending-auth-or-restart', code: 'connector-pending-auth-or-restart' }
    },
    pullArtifact,
    ...(deps.supplementalSpecsForPlan === undefined ? {} : { supplementalSpecsForPlan: deps.supplementalSpecsForPlan }),
    ledgerStore: deps.ledgerStore ?? null,
    knownSecrets: collectKnownSecrets,
    ...(deps.nowMs === undefined ? {} : { nowMs: deps.nowMs }),
  })
}
