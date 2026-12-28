/** Ticket 026: the four rear read-only families, classified once in main.
 *
 * Rules this module exists to keep (US-129~139):
 *
 * - **Only facts that were observed.** Every field either names a value main actually holds
 *   (identity projection, organization policy, matter projection, the runtime inventory, the Host
 *   snapshot, the data root) or reports why it is absent. Nothing is inferred, and nothing an
 *   actor *reports about itself* is promoted into a conclusion.
 * - **Installation evidence is not a running observation, and neither is compatibility.**
 *   The plugin rows carry installation-time identities/digests; the single boot observation is its
 *   own block. The surface prints both and composes neither.
 * - **Version identity comes from a verifiable source.** The diagnostics block reads the Host
 *   snapshot — relayed from the pinned host, which was accepted only after its manifest matched
 *   the pin — and never a value the renderer supplied.
 */
import type { AppUpdaterStatus, ReadoutBuildStamp, ReadoutDiagnostics, ReadoutPlugins, ReadoutVisibility } from '../../appservice/contracts.js'
import { readFileSync } from 'node:fs'
import type { RuntimeInventoryResult } from '../runtime/runtime-inventory-provider.js'
import { isInventoryObservationCurrent } from '../runtime/runtime-inventory-currency.js'
import { readArtifactBuildStamp } from '../shell/build-stamp.js'
import { readRuntimeCapabilities } from '../runtime/runtime-capabilities-store.js'
import { readEmbeddingConfigView } from '../knowledge/embedding-config-store.js'
import { readWorkspaceLockView } from '../security/workspace-lock-store.js'
import type { SealedCredentialStore } from '../authority/sealed-credential-store.js'
import { loadOrganizationPolicy } from '../authority/organization-policy.js'
import { readKnowledgeBases } from '../knowledge/knowledge-store.js'
import { resolveAllExpertKnowledgeBindings } from '../knowledge/expert-kb-bindings.js'
import { readCollaboration } from '../../persistence/collaboration-store.js'
import { createBillingAccountStore } from '../commerce/billing-account-store.js'
import { ownerIdentityFromVault } from '../commerce/owner-envelope.js'
import type { TokenVault } from '../authority/token-vault.js'
import { readQoderDomainStoreCounts } from '../commerce/commerce-session-bridge.js'
import { buildM4DiagnosticsExtras } from './desktop-security-guards.js'
import type { ShellHostRuntimeSnapshot } from '../runtime/host-process.js'
import type { SagePaths } from '../../profile/paths.js'
import type { SageMatterViewState } from '../../product/view-state.js'

const SHORT_DIGEST_LENGTH = 12

/** A digest prefix for display. The value stays a prefix: the full digest is never needed on screen. */
export function shortenDigest(value: string): string {
  return value.length > SHORT_DIGEST_LENGTH ? `${value.slice(0, SHORT_DIGEST_LENGTH)}…` : value
}

export interface VisibilityInput {
  /** `loaded` carries the instance policy's organization id; anything else is its own note. */
  readonly policy: { readonly kind: 'loaded', readonly organizationId: string } | { readonly kind: 'unavailable' | 'invalid' }
  /** The one matter projection slot, or undefined when it is absent (never a placeholder). */
  readonly matterProjection: { readonly matter: { readonly responsiblePartyRoleRef: string } } | undefined
}

export function classifyVisibility(input: VisibilityInput): ReadoutVisibility {
  return {
    organizationRef: input.policy.kind === 'loaded' ? input.policy.organizationId : null,
    organizationNote: input.policy.kind === 'loaded' ? 'read' : 'policy-unreadable',
    responsiblePartyRoleRef: input.matterProjection?.matter.responsiblePartyRoleRef ?? null,
    matterNote: input.matterProjection === undefined ? 'projection-absent' : 'read',
  }
}

export interface HostObservationInput {
  readonly kind: 'active' | 'unavailable'
  readonly bootId?: string
  readonly runtimeGeneration?: number
  readonly loaderPhase?: 'active'
}

/** ADR-0295: an available inventory may be listed only for the epoch it was observed in —
 *  a dead or moved Host epoch makes the rows unavailable, never a mixed-epoch claim. */
/** The plugin/extension family: installation evidence rows plus the one boot observation. */
export function classifyPlugins(inventory: RuntimeInventoryResult | undefined, observation: HostObservationInput): ReadoutPlugins {
  const observed = observation.kind === 'active'
    ? {
        loaderPhase: observation.loaderPhase ?? null,
        runtimeGeneration: observation.runtimeGeneration ?? null,
        bootIdShort: observation.bootId === undefined ? null : shortenDigest(observation.bootId),
      }
    : { loaderPhase: null, runtimeGeneration: null, bootIdShort: null }
  if (inventory === undefined) {
    return { state: 'unavailable', code: 'inventory-not-read', components: [], observation: observed }
  }
  if (inventory.kind === 'unavailable') {
    return { state: 'unavailable', code: inventory.code, components: [], observation: observed }
  }
  // ADR-0295: the rows belong to the observed epoch — a gone or moved epoch claims nothing.
  if (observation.kind !== 'active') {
    return { state: 'unavailable', code: 'host-epoch-unavailable', components: [], observation: observed }
  }
  if (!isInventoryObservationCurrent(inventory.evidence, observation)) {
    return { state: 'unavailable', code: 'inventory-epoch-stale', components: [], observation: observed }
  }
  const { descriptor } = inventory
  const rows = [descriptor.host, descriptor.harness, descriptor.provider, descriptor.model, descriptor.agent, descriptor.preset]
    .map((component) => ({
      identity: component.identity,
      version: component.version,
      artifactDigestShort: shortenDigest(component.artifactDigest),
    }))
  return { state: 'read', code: null, components: rows, observation: observed }
}

export interface DiagnosticsInput {
  /** The shell's own version; a fact about this binary, independent of host state. */
  readonly appVersion: string
  /** The packaged `sage-build.json` stamp. Omitted reads the real stamp (memoized); an explicit
   *  `null` declares "no posture claim" — the diagnostics bundle uses that. */
  readonly build?: ReadoutBuildStamp | null
  readonly snapshot: {
    readonly kind: 'active' | 'unavailable'
    readonly harnessVersion?: string
    readonly hostProtocolVersion?: string
    readonly activeGeneration?: string
    readonly manifestSha256?: string
    readonly bootId?: string
    readonly runtimeGeneration?: number
  }
  /** Sage's own data root, as resolved at boot; never a value the renderer supplies. */
  readonly dataRoot: string
  readonly lastCommand: { readonly code: string | null, readonly correlation: string } | null
  readonly updater?: AppUpdaterStatus
  readonly biometricSupported?: boolean
  readonly rootSealSummary?: import('../../domain/security-display.js').RootSealReceiptSummary
  readonly orgPolicySummary?: import('../../domain/security-display.js').OrgPolicySummary
  readonly c07AuditRows?: readonly import('../../domain/security-display.js').C07AuditSummaryRow[]
}

export function classifyDiagnostics(input: DiagnosticsInput): ReadoutDiagnostics {
  const active = input.snapshot.kind === 'active'
  // The snapshot only exists after the ready event was accepted against the pin, so an active
  // snapshot *is* the verification; an unavailable one claims nothing about identity.
  const lastError = input.lastCommand !== null && input.lastCommand.code !== null
    ? { code: input.lastCommand.code, correlation: input.lastCommand.correlation }
    : null
  return {
    appVersion: input.appVersion,
    build: input.build === undefined ? readArtifactBuildStamp(process.resourcesPath) : input.build,
    harnessVersion: active ? (input.snapshot.harnessVersion ?? null) : null,
    protocolVersion: active ? (input.snapshot.hostProtocolVersion ?? null) : null,
    profileGeneration: active ? (input.snapshot.activeGeneration ?? null) : null,
    manifestSha256Short: active && input.snapshot.manifestSha256 !== undefined ? shortenDigest(input.snapshot.manifestSha256) : null,
    manifestVerified: active,
    dataRoot: input.dataRoot,
    lastError,
    ...(input.updater === undefined ? {} : { updater: input.updater }),
    ...(input.biometricSupported === undefined ? {} : { biometricSupported: input.biometricSupported }),
    ...(input.rootSealSummary === undefined ? {} : { rootSealSummary: input.rootSealSummary }),
    ...(input.orgPolicySummary === undefined ? {} : { orgPolicySummary: input.orgPolicySummary }),
    ...(input.c07AuditRows === undefined ? {} : { c07AuditRows: input.c07AuditRows }),
  }
}

/** Wave F1 (ADR-0698): hoisted `runtimeCapabilities` and `readout` builders extracted from `main/index.ts`. */
export function createMainReadoutAndCapabilitiesPorts<TRepoWiki extends readonly unknown[]>(input: {
  readonly paths: SagePaths
  readonly sealedStore: SealedCredentialStore
  readonly vault?: Pick<TokenVault, 'identitySession' | 'refreshMaterial'>
  readonly activePolicyPath: string
  readonly readHostSnapshot: () => ShellHostRuntimeSnapshot
  readonly readInventoryReadiness: () => { readonly state: 'pending' | 'settled'; readonly result?: RuntimeInventoryResult }
  readonly readMobileBridgeStatus: () => { readonly running: boolean; readonly url: string | null; readonly lanEnabled?: boolean; readonly qrSvg?: string | null }
  readonly readRepoWikiProjects: () => TRepoWiki
  readonly fixtureProjection?: () => SageMatterViewState
  readonly appVersion: () => string
  readonly updaterStatus: () => AppUpdaterStatus
  readonly keychainAvailable: () => boolean
  readonly biometricSupported: () => boolean
}) {
  const billingAccountStore = createBillingAccountStore({
    sageRoot: input.paths.root,
    resolveOwner: () => ownerIdentityFromVault(input.vault),
  })
  return {
    runtimeCapabilities: () => {
      const caps = readRuntimeCapabilities(input.paths.root)
      const bridge = input.readMobileBridgeStatus()
      return {
        state: 'read' as const,
        sandboxMode: caps.sandboxMode,
        agentTeamEnabled: caps.agentTeamEnabled,
        worktreeIsolationEnabled: caps.worktreeIsolationEnabled,
        sessionSearchEnabled: caps.sessionSearchEnabled,
        commerceOperatorsMcpEnabled: caps.commerceOperatorsMcpEnabled,
        knowledgeRecallMcpEnabled: caps.knowledgeRecallMcpEnabled,
        companionBrowserEnabled: caps.companionBrowserEnabled,
        pairingCode: caps.mobilePairing.pairingCode,
        pairingExpiresAt: caps.mobilePairing.expiresAt,
        pairingAllowLan: caps.mobilePairing.allowLan === true,
        pairingUrl: bridge.running ? bridge.url : null,
        pairingLanEnabled: bridge.running && bridge.lanEnabled === true,
        pairingQrSvg: bridge.running ? (bridge.qrSvg ?? null) : null,
        embeddingConfig: readEmbeddingConfigView(input.paths.root, input.sealedStore),
        workspaceLock: readWorkspaceLockView(input.paths.root),
      }
    },
    readout: (context: { readonly lastCommand: { readonly code: string | null; readonly correlation: string } | null }) => {
      const snapshot = input.readHostSnapshot()
      const readiness = input.readInventoryReadiness()
      const policy = loadOrganizationPolicy({ policyPath: input.activePolicyPath, readFileBytes: (path) => readFileSync(path) })
      const knowledge = readKnowledgeBases(input.paths.root)
      const collaboration = readCollaboration(input.paths.root)
      const ds = readQoderDomainStoreCounts(input.paths)
      const billingAccounts = billingAccountStore.readProjection()
      const cloudBilling = billingAccountStore.readCachedBilling()
      return {
        domainStores: { briefs: ds.briefs ?? 0, specs: ds.specs ?? 0, outcomes: ds.outcomes ?? 0, goals: ds.goals ?? 0, schedules: ds.schedules ?? 0, flowRuns: ds.flowRuns ?? 0, reviews: ds.reviews ?? 0, dreams: ds.dreams ?? 0, auditEvents: ds.auditEvents ?? 0, metricsIndicators: ds.metricsIndicators ?? 0 },
        ...(billingAccounts === null ? {} : { billingAccounts }),
        ...(cloudBilling === null ? {} : { cloudBilling }),
        visibility: classifyVisibility({ policy: policy.kind === 'loaded' ? { kind: 'loaded', organizationId: policy.policy.organizationId } : { kind: policy.kind }, matterProjection: input.fixtureProjection?.() }),
        plugins: classifyPlugins(readiness.state === 'settled' ? readiness.result : undefined, snapshot.kind === 'active' ? { kind: 'active', bootId: snapshot.bootId, runtimeGeneration: snapshot.runtimeGeneration, loaderPhase: snapshot.loaderPhase } : { kind: 'unavailable' }),
        knowledge: knowledge.state === 'read' ? { state: 'read' as const, bases: knowledge.bases, repoWiki: { projects: input.readRepoWikiProjects() }, expertKnowledgeBindings: resolveAllExpertKnowledgeBindings(input.paths.root, knowledge.bases) } : knowledge,
        collaboration: collaboration.state === 'read' ? { state: 'read' as const, projects: collaboration.projects, issues: collaboration.issues, discussions: collaboration.discussions, workItems: collaboration.workItems } : collaboration,
        diagnostics: classifyDiagnostics({
          snapshot: snapshot.kind === 'active' ? { kind: 'active', harnessVersion: snapshot.harnessVersion, hostProtocolVersion: snapshot.hostProtocolVersion, activeGeneration: snapshot.activeGeneration, manifestSha256: snapshot.manifestSha256, bootId: snapshot.bootId, runtimeGeneration: snapshot.runtimeGeneration } : { kind: 'unavailable' },
          dataRoot: input.paths.root, appVersion: input.appVersion(), lastCommand: context.lastCommand, updater: input.updaterStatus(),
          ...buildM4DiagnosticsExtras({ rootPath: input.paths.root, keychainAvailable: input.keychainAvailable(), biometricSupported: input.biometricSupported(), manifestSha256: snapshot.kind === 'active' ? snapshot.manifestSha256 : undefined, policy }),
        }),
      }
    },
  }
}
