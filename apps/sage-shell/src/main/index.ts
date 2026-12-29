import { createCloudCommerceSessionService } from './commerce/cloud-commerce-session-service.js'; import { dispatchStoreAccessPlanDeepLink } from './commerce/access-plan-session-handlers.js'; import { createMainAccessPlanSessionHandlers } from './commerce/main-access-plan-wiring.js'; import { createWaveD97MainHooks } from './shell/wave-d97-main-hooks.js'
import { createKnowledgeAndCollaborationWiring } from './main-collaboration-knowledge-wiring.js'; import { ensureRuntimeCapabilitiesPatchInitializedSync } from './runtime/runtime-capabilities-store.js'; import { createStorefrontDraftRuntime } from './commerce/storefront-draft-runtime.js'
import { createSessionAttemptAdjudication, createSessionSatellitesWiring, createMainSessionUxAndTurnDelivery } from './main-session-satellites.js'
import { createMainSafeStorageCipher, prepareBootAuthorityAndCredentials, reconcileBootPolicyOrTrial, runGatedBootHydrationAndHostStart } from './runtime/boot-host-hydration.js'
import { adoptInitialDefaultBusinessWorkspace, createMainPreferencesAndSettingsWiring, ensureInitialDefaultWorkspace } from './settings/onboarding-workspace-init.js'
import { createMainMatterAndInboxProjectionWiring } from './matter/matter-projection-wiring.js'
/** Sage Electron shell: custom protocol, one window, host child lifecycle. */

import { existsSync, readFileSync } from 'node:fs'
import { buildCommercePromptEnrichment, createCommerceToolResultsStore, executeGovernedEditDraftWriteback, undoGovernedEditDraftWriteback } from './commerce/commerce-session-bridge.js'
import { createProjectionReadPolicy, type ProjectionReadPolicy } from './authority/projection-read-policy.js'
import { readdir, realpath, readFile, stat, access, mkdir } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'; import { homedir } from 'node:os'; import { dirname, join } from 'node:path'
import { app, BrowserWindow, dialog, nativeTheme, powerMonitor, protocol, safeStorage, session, shell, systemPreferences } from 'electron'
import { installW4MainWiring } from './commerce/w4-main-wiring.js'
import { createReadQuitActivity } from './shell/quit-activity.js'; import { acquireStartupLock, releaseStartupLock } from './shell/root-lock-startup.js'
import { createRootLifecycleController, handleBootFailureShutdown } from './shell/root-lifecycle.js'; import { createIdentitySessionManager } from './authority/identity-session-manager.js'; import { createRootEligibility } from '../base/root-eligibility.js'
import { enterOfflineSovereignSession } from './authority/offline-sovereignty.js'
import { ensureSageDirectoriesSync, prepareSageRootForLockSync, readActiveProfile, resolveSagePaths, type SagePaths } from '../profile/paths.js'
import { reconcileGenerationPairingAtBoot } from './runtime/generation-remint.js'; import { createWave2StorageRuntime } from './runtime/wave2-storage-runtime.js'; import { runStartupSchemaMigration } from './migration/startup-schema-migration.js'
import { assertBundledProfileAdmissibleSync } from '../profile/bundled-profile.js'
import { collectProtectedRoots } from '../profile/root-identity.js'
import { reconcileProfileState } from '../profile/profile-reconcile.js'
import { surfaceStartupFailure } from './shell/startup-failure.js'
import { claimAndProvisionTrialRootSync, toSageViewState } from './shell/sage-boot-state.js'
import { resolveRequestedSageRoot, revealSageDataRoot } from './shell/startup-data-root.js'; import { createStoreDeepLinkIntake } from './shell/store-deeplink-intake.js'
import type { AttachmentAdoptRequest, DraftConversionRequest, ForkSource, InputSelectionKind, WorkspaceListStatus } from '../appservice/contracts.js'
import { toDraftStatus } from './matter/draft-view.js'
import type { SageActionIntentV2, SageDispatchIntent } from '../appservice/command-contracts.js'
import { handleSageServiceRequest, isSageServicePath } from '../appservice/route-skeleton.js'; import { createSessionSendIdempotencyLedger } from '../appservice/session-send-idempotency.js'; import { runStartupOrphanRecovery } from './session/startup-orphan-recovery.js'
import { createHostSupervisor, type HostSupervisor } from './runtime/host-supervisor.js'
import { MATTER_STORE_BUSY_TIMEOUT_MS, MATTER_STORE_MAX_PAYLOAD_BYTES, MATTER_STORE_MAX_STREAM_EVENTS, createMatterRehydratePort } from './matter/matter-rehydrate-port.js'
import { createSessionPromptAttemptStore } from './session/session-prompt-attempt-store.js'; import { projectBusinessMatter } from '../domain/business-matter.js'; import { sessionRequestIdForAttempt } from './session/session-prompt-dispatch.js'
import type { SessionAttemptStatus } from '../appservice/contracts.js'
import { isInventoryObservationCurrent } from './runtime/runtime-inventory-currency.js'
import { createSessionPromptPrepareEnsure } from './session/session-prompt-prepare.js'
import { createRevisionDigestReader } from './runtime/revision-digest-reader.js'
import { openBusinessMatterEventStore } from '../persistence/business-matter-event-store.js'
import { createMatterCustody } from './matter/matter-custody.js'
import { createSessionCoreIdentityPort } from './session/session-core-identity.js'
import { loadSessionPromptCapabilityRegistry, loadSessionPromptCompatibilityPublication, loadSessionPromptRequirementBundle } from './runtime/publication-bundle.js'
import { createBundledCapabilityRegistryProvider } from '../security/capability-registry-provider.js'
import { classifySettingsDescribeAnswer, classifySettingsDescribeFailure } from './settings/settings-readout.js'
import { createWorkspaceAdoptionController, pickUnassignedWorkspace } from './workspace/workspace-adoption.js'
import { createSageAuthorityRuntime } from './authority/authority-runtime.js'
import { assembleSessionCoreAuthorizationRequest } from './authority/authorization-assembly.js'
import { loadOrganizationPolicy } from './authority/organization-policy.js'
import { ACTION_AUTHORITY_TABLE } from './authority/action-authority-table.js'
import { createWorkspaceMetaWiring, createWorkspaceMutations } from './workspace/workspace-mutations.js'
import { createFileCandidates, createFileReferences } from './workspace/workspace-files.js'
import { createDraftStore } from './matter/draft-store.js'
import { kickoffDraftPorts } from './session/kickoff-planner.js'
import { createSessionChannel } from './session/session-channel.js'
import { createAttachments } from './session/attachments.js'
import { createArtifacts } from './matter/artifacts.js'
import type { InboxCredentialPresence } from './inbox/inbox-poller.js'
import { createInboxWiring, createRemoteApprovalWiring } from './main-inbox-wiring.js'
import { createActionConfirmationStore } from '../appservice/action-confirmations.js'; import { createLocalCostEstimator } from './commerce/cost-estimator.js'
import { createEditDrafts } from './session/edit-drafts.js'
import { createRunLogs } from './observability/run-logs.js'; import { createRunTelemetry } from './observability/run-telemetry.js'
import { createPlans } from './session/plans.js'; import { createArtifactPreview } from './matter/artifact-preview.js'
import { createMainArtifactAndExternalWiring, createPreviewContainer, createPreviewWindowContainer } from './shell/preview-window.js'; import { createCompanionBrowserController } from './shell/companion-browser.js'; import { createExcelDiffWiring } from './files/excel-diff-wiring.js'; import { createScopedCapabilityLeaseStore, capabilityLeaseStorePath } from './authority/scoped-capability-lease.js'
import { createSessionEdits } from './session/session-edits.js'
import { createToolResults } from './session/tool-results.js'; import { createPendingInputs } from './session/pending-inputs.js'
import { createPlaybookWiring } from './main-playbook-wiring.js'; import { dispatchAttentionDeepLink } from './session/session-ux-wiring.js'; import { readSubRuns, stopMatterSubRun } from './session/session-sub-runs.js'; import { readRoutingPolicy, resolveStrategyAwareRouteChain, writeRoutingPolicy } from './settings/model-routing.js'
import { attachMainIdleAutoLock, createBiometricGuard } from './settings/desktop-security-guards.js'
import { readExtensionsUserLayer } from './extensions/extensions.js'
import { createMatterLinkStore } from './matter/matter-workspace-links.js'; import type { MatterLinkAdmissionPorts } from './matter/matter-link-admission.js'
import { createMainReadoutAndCapabilitiesPorts } from './settings/sage-readout.js'
import { readWorkspaceList, verifyWorkspacePathRealpath } from './workspace/workspace-list.js'; import { resolveSageElectronPaths } from './runtime/runtime.js'
import { activateSafeModeFallback, bindMainQuitLifecycle, bindMainWindowGeometry, bindMainWindowResilience, canOfferSafeMode, configurePreLockElectronPaths, createDiagnosticsWiring, enforceElectronStartupRootGate, initMainObservability, installElectronStartupQuitGuard, prepareResilientHostEnvironment, prepareResilientHostRuntime, recordBootAttempt, refuseDuplicateRootLaunch, resolveResilientHostRuntime, schedulePostBootV8Compaction, wrapStateResponseWithEtag, writeMainBootLog, type ElectronStartupQuitGuard } from './main-boot-resilience.js'
import { routeSchemeRequest } from './route.js'; import { FramePolicy } from './shell/frame-policy.js'; import { verifySageServiceCaller } from './appservice-binding.js'; import { installSageCallerGate } from './shell/caller-gate.js'
import { createSageWindow, loadTrustedUrl } from './shell/window.js'; import { randomBytes, randomUUID } from 'node:crypto'; import { resolveOidcConfigForLaunch } from './authority/oidc-config.js'
import { createProductionAdapter } from './authority/oidc-runtime.js'
import { TRIAL_BANNER_SCRIPT, TRIAL_MODE_ENV, decideTrialRoot, readTrialRootFacts, readArtifactTrialBuild, decideTrialWorkspace, resolveTrialScope, type TrialScope } from './authority/trial-mode.js'
import { shouldGateIdentity } from '../appservice/identity-route-gate.js'
import type { SageAppServiceOptions } from './app-service.js'
import { createSageAppServiceProviders, resolveFixtureProjection } from './app-service.js'
import { createCredentials } from './authority/instance-credential.js'
import { createModelConfig } from './settings/model-config.js'
import { createHostLiveInventoryProjectionProvider } from './runtime/runtime-inventory.js'
import { createRuntimeInventoryProvider } from './runtime/runtime-inventory-provider.js'
import { createRuntimeInventoryReadiness } from './runtime/runtime-inventory-readiness.js'
import { createActiveMatterContext } from './matter/active-matter-context.js'
import { selectActiveMatter as selectActiveMatterContext } from './matter/active-matter-selection.js'
import { projectionReadScope } from './authority/projection-read-scope.js'
import { applyDesktopDocumentTextScale, assertDesktopBundleAvailable, serveDesktopDocument, setDesktopDocumentAppVersion } from './shell/desktop-document.js'
import { createAcceptanceWiring, createKnowledgeReadWiring } from './matter/acceptance-wiring.js'
import { createArtifactVersions } from './matter/artifact-versions.js'
import { createAutomationPlaybookExecutor, createDomainAutomationWiring, runtimeEffectiveReader } from './main-domain-wiring.js'
import { createNotificationRuntime } from './notification/notification-runtime.js'
import { createApprovalGrantHooks, createApprovalGrantStore } from './authority/approval-grants.js'
import { createSessionContextBindingsStore } from './session/context-bindings-store.js'
import { normalizeMcpServerKey, readLiveMcpToolsSnapshot } from './knowledge/session-kb-context.js'
import { readMcpMetadata } from './extensions/mcp-metadata-store.js'
import { DATA_FILES } from '../persistence/data-files.js'

const SCHEME = 'dsh-app'

protocol.registerSchemesAsPrivileged([{
  scheme: SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false, stream: true, codeCache: true },
}])

let sagePrimaryWindow: BrowserWindow | null = null
function configureElectronPaths(paths: SagePaths): void {
  const electron = resolveSageElectronPaths(paths)
  app.setPath('userData', electron.userData)
  app.setPath('sessionData', electron.sessionData)
  app.setPath('crashDumps', electron.crashDumps)
  app.setAppLogsPath(electron.logs)
}

async function main(paths: SagePaths, trialScope: TrialScope, startup: ElectronStartupQuitGuard): Promise<void> { if (startup.isQuitRequested()) return
  const activePolicyPath = trialScope.mode === 'active' ? paths.trialOrganizationPolicyFile : paths.organizationPolicyFile
  const trialStartedAt = new Date()
  if (trialScope.mode === 'active') {
    claimAndProvisionTrialRootSync(paths, trialStartedAt)
  } else {
    reconcileBootPolicyOrTrial({ paths, trialScope, trialStartedAt })
  }
  const hostEnvironmentPromise = prepareResilientHostEnvironment({ env: process.env }).catch(() => null)
  const activeProfile = await readActiveProfile(paths); if (startup.isQuitRequested()) return
  if (activeProfile === null) throw new Error('sage shell: no active Sage profile — run pnpm run materialize before launching')
  const hostEnv = await hostEnvironmentPromise; if (startup.isQuitRequested()) return
  const runtime = hostEnv === null
    ? await prepareResilientHostRuntime({ execPath: process.execPath, paths, activeProfile, env: process.env })
    : resolveResilientHostRuntime({ execPath: process.execPath, paths, activeProfile, env: process.env, environment: hostEnv }); if (startup.isQuitRequested()) return
  const host = createHostSupervisor({ paths, runtime, onLog: (line) => { process.stdout.write(`${line}\n`) } })
  activeHostForShutdown = host
  const mainSafeStorageCipher = createMainSafeStorageCipher(safeStorage)
  const connectorSecretCipher = mainSafeStorageCipher
  const { vault, identityRegistry, hydratedFromDisk, sealedStore, credentialResolver, hydrateHostOnBoot } = prepareBootAuthorityAndCredentials({
    paths, isPackaged: app.isPackaged, trialScope, trialStartedAt, cipher: mainSafeStorageCipher,
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    stageBootCredentials: (entries) => host.stageBootCredentials(entries),
    isHostActive: () => host.readSnapshot().kind === 'active',
  })
  const credentialsPort = createCredentials((endpoint, payload) => host.bridgeCall(endpoint, payload), () => vault.identitySession(), { sealedStore, harnessHome: paths.harnessHome })
  const modelRoutesPort = createModelConfig(
    (endpoint, payload) => host.bridgeCall(endpoint, payload),
    () => vault.identitySession(),
    () => new Date().toISOString(),
    { save: (rules) => writeRoutingPolicy(paths.root, rules as never), sealedStore, testSummaryPath: join(paths.root, DATA_FILES.modelTestSummary) },
  )
  // B-02 (P0): Decrypt safeStorage secrets & stage IPC hydration strictly BEFORE host.start().
  const bootHost = await runGatedBootHydrationAndHostStart({
    runRootGate: async () => true,
    hydrateHostOnBoot,
    startHost: async () => await host.start(),
    isQuitRequested: () => startup.isQuitRequested(),
    writeDiagnostic: (code) => { writeMainBootLog(`sage shell: boot hydration diagnostic ${code}\n`) },
  })
  if (bootHost.state !== 'started') return
  const ready = bootHost.ready
  process.stdout.write(`sage shell: host ready, dsh ${ready.dshVersion}\n`)

  const matterRehydrate = createMatterRehydratePort({ sagePaths: paths })
  const matterCustody = createMatterCustody({ sagePaths: paths }); const wave2Runtime = createWave2StorageRuntime({ sageRoot: paths.root })
  const sessionPromptAttempts = createSessionPromptAttemptStore({ sagePaths: paths }); const sessionSendIdempotency = createSessionSendIdempotencyLedger({ storageDir: join(paths.root, 'sessions') })
  // Notification delivery is composed below (notificationRuntime); the turn-close observer
  // resolves it lazily so a proven adjudication can still notify without reordering wiring.
  let deliverTurnAdjudicated: ((event: { matterRef: string; endKind: string; goal: string; attemptId: string }) => void) | undefined
  const { readSendState, sessionTurnClose, sessionSendReconcile } = createSessionAttemptAdjudication({
    host, attempts: sessionPromptAttempts, sessionBindingsFile: join(paths.root, DATA_FILES.sessionsBindings),
    sessionChannel: () => sessionChannel, onTurnAdjudicated: (event) => deliverTurnAdjudicated?.(event),
  })
  let persistenceClosed = false
  const closePersistenceStores = (): void => {
    if (persistenceClosed) return
    persistenceClosed = true
    try { matterRehydrate.close() } catch { /* best-effort */ }
    try { matterCustody.close() } catch { /* best-effort */ }
    try { sessionPromptAttempts.close() } catch { /* best-effort */ }
    try { revisionDigestStore?.close() } catch { /* best-effort */ }; try { wave2Runtime.close() } catch { /* best-effort */ }; try { sessionSendIdempotency.close() } catch { /* best-effort */ }
  }
  app.on('will-quit', closePersistenceStores); startup.registerPersistenceClose(closePersistenceStores)

  const capabilityRegistryPublication = loadSessionPromptCapabilityRegistry()
  if (!capabilityRegistryPublication.ok) {
    process.stdout.write(`sage shell: capability registry publication unavailable: ${capabilityRegistryPublication.reason}\n`)
  }
  const bundledRegistry = createBundledCapabilityRegistryProvider(
    capabilityRegistryPublication.ok ? capabilityRegistryPublication.snapshotBody : undefined,
  )
  const runtimeInventory = createRuntimeInventoryProvider({
    paths,
    hostProjection: createHostLiveInventoryProjectionProvider({
      paths,
      host,
      clock: { now: () => new Date().toISOString() },
    }),
    pmapFs: {
      readFileBytes: (path) => readFile(path),
      listDirectory: async (path) => (await readdir(path, { withFileTypes: true })).map((entry) => ({
        name: entry.name,
        isDirectory: entry.isDirectory(),
        isFile: entry.isFile(),
        isSymbolicLink: entry.isSymbolicLink(),
      })),
      realpath: (path) => realpath(path),
    },
    readFileBytes: (path) => readFileSync(path),
    runtimeEffective: { read: () => host.readRuntimeEffective() },
    registry: { read: () => bundledRegistry.read() },
  })
  const runtimeInventoryReadiness = createRuntimeInventoryReadiness({
    read: () => runtimeInventory.read(),
    onSettled: (result) => {
      process.stdout.write(result.kind === 'available'
        ? 'sage shell: runtime inventory available\n'
        : `sage shell: runtime inventory unavailable (${result.code})\n`)
    },
  })

  const requirementBundle = loadSessionPromptRequirementBundle()
  if (!requirementBundle.ok) {
    process.stdout.write(`sage shell: requirement bundle unavailable: ${requirementBundle.reason}\n`)
  }

  const compatibilityPublication = loadSessionPromptCompatibilityPublication()
  if (!compatibilityPublication.ok) {
    process.stdout.write(`sage shell: compatibility publication unavailable: ${compatibilityPublication.reason}\n`)
  }
  let revisionDigestReader: ReturnType<typeof createRevisionDigestReader> | undefined
  let revisionDigestStore: ReturnType<typeof openBusinessMatterEventStore> | undefined
  let revisionDigestOpenError: unknown
  const revisionDigestFor = (matterId: string, revisionId: string): string | undefined => {
    if (revisionDigestReader === undefined) {
      if (revisionDigestOpenError !== undefined) throw revisionDigestOpenError
      try {
        revisionDigestStore = openBusinessMatterEventStore({
          sagePaths: paths,
          maxStreamEvents: MATTER_STORE_MAX_STREAM_EVENTS,
          maxPayloadBytes: MATTER_STORE_MAX_PAYLOAD_BYTES,
          busyTimeoutMs: MATTER_STORE_BUSY_TIMEOUT_MS,
          clock: () => new Date().toISOString(),
        })
        revisionDigestReader = createRevisionDigestReader({ store: revisionDigestStore })
      } catch (error) {
        revisionDigestOpenError = error
        throw error
      }
    }
    return revisionDigestReader.revisionDigest(matterId, revisionId)
  }

  const activeMatterContext = createActiveMatterContext()
  const invalidateActiveMatterContext = (): void => {
    const snapshot = activeMatterContext.snapshot()
    if (snapshot === null) return
    activeMatterContext.invalidate({
      expected: {
        contextGeneration: snapshot.contextGeneration,
        actorScopeRef: snapshot.actorScopeRef,
        matterId: snapshot.matterId,
        revisionId: snapshot.revisionId,
        workspaceRef: snapshot.workspaceRef,
        sessionRef: snapshot.sessionRef,
        frameGeneration: snapshot.frameGeneration,
      },
    })
  }
  const framePolicy = new FramePolicy({
    onContamination: (reason, generation) => {
      invalidateActiveMatterContext()
      process.stdout.write(`sage shell: frame policy contaminated generation ${generation}: ${reason}\n`)
    },
  })

  const fixtureProjection = resolveFixtureProjection(process.env)

  const drafts = createDraftStore({
    draftsDir: paths.draftsDir,
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    randomKey: () => randomBytes(32),
  })
  const signedIn = (): boolean => vault.status() === 'signed-in'
  const draftWiring = {
    draftList: () => toDraftStatus(drafts.list(signedIn())),
    draftCreate: (request: { readonly rawInput: string, readonly forkSource?: ForkSource }) => {
      const gate = drafts.create(request.rawInput, signedIn(), request.forkSource)
      return gate === undefined ? undefined : toDraftStatus(gate)
    },
    draftUpdate: (request: {
      readonly draftId: string
      readonly fields?: { readonly goal?: string, readonly deliverable?: string, readonly responsibility?: string }
      readonly clarification?: string
      readonly selectedEntryIds?: readonly string[]
    }) => {
      const gate = drafts.update(request.draftId, {
        ...(request.fields === undefined ? {} : { fields: request.fields }),
        ...(request.clarification === undefined ? {} : { clarification: request.clarification }),
        ...(request.selectedEntryIds === undefined ? {} : { selectedEntryIds: request.selectedEntryIds }),
      }, signedIn())
      return gate === undefined ? undefined : toDraftStatus(gate)
    },
    draftPrepareConversion: (request: { readonly draftId: string }) => drafts.prepareConversion(request.draftId, signedIn()),
    // Figma 帧 04：规划只读草稿目标文本；locked/unreadable 如实区分，绝不把损坏账本读成「无草稿」。
    ...kickoffDraftPorts({
      sageRoot: paths.root,
      callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
      nextId: () => randomUUID(),
      listDrafts: () => drafts.list(signedIn()),
    }),
    draftBeginAttempt: (request: { readonly draftId: string, readonly correlation: string, readonly prepared?: DraftConversionRequest }) =>
      drafts.beginAttempt(request.draftId, request.correlation, request.prepared) !== undefined,
    draftMarkDispatched: (request: { readonly draftId: string, readonly correlation: string }) =>
      drafts.markDispatched(request.draftId, request.correlation) !== undefined,
    draftNoteAttempt: (request: { readonly draftId: string, readonly correlation: string, readonly state: 'unknown' | 'failed' }) => { drafts.noteAttempt(request.draftId, request.correlation, request.state) },
    draftNoteMatchingAttempt: (request: { readonly draftId: string, readonly correlation: string, readonly state: 'failed' }) =>
      drafts.noteMatchingAttempt(request.draftId, request.correlation, request.state) !== undefined,
    reconcileDraftCreation: (request: { readonly draftId: string, readonly correlation: string }) => matterCustody.reconcileCreation(request),
    draftCommitConversion: (request: { readonly draftId: string, readonly matterRef: string }) => { drafts.commitConversion(request.draftId, request.matterRef) },
    draftSettleAttempt: (request: { readonly draftId: string, readonly correlation: string, readonly matterRef: string }) =>
      drafts.settleAttempt(request.draftId, request.correlation, request.matterRef) !== undefined,
  }

  const matterLinks = createMatterLinkStore({
    linksDir: dirname(join(paths.root, DATA_FILES.matterLinksWorkspacePaths)),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
  })
  const trustedDefaultWorkspaceRoot = (matterRef: string): string | undefined => {
    const links = matterLinks.snapshot()
    if (links.state !== 'read') return undefined
    const defaults = links.links.filter((entry) => entry.matterRef === matterRef && entry.isDefault && entry.workspacePath !== '')
    return defaults.length === 1 ? defaults[0]?.workspacePath : undefined
  }
  let rebindQuickLaunchImpl: ((shortcut: string | undefined) => void) | undefined
  const { preferenceWiring, settings, tokenLimits, settingsWiring } = createMainPreferencesAndSettingsWiring({
    vault,
    paths,
    nativeTheme,
    onRebindQuickLaunch: (shortcut) => { rebindQuickLaunchImpl?.(shortcut) },
    onOnboardingCompleted: () => ensureInitialDefaultWorkspace({
      readWorkspaces: () => foldWorkspaces(),
      adoptDefaultWorkspace: () => adoptInitialDefaultBusinessWorkspace({
        documentsDir: app.getPath('documents'),
        paths,
        trialActive: trialScope.mode === 'active',
        env: process.env,
        protectedRoots,
        callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
        readWorkspaces: () => foldWorkspaces(),
      }),
    }),
  })
  const playbookWiring = createPlaybookWiring(paths, { send: (req) => sessionChannel.send(req), stop: (req) => sessionChannel.stop(req), readStatus: (req) => sessionChannel.read(req), tokenLimits, resolveWorkspaceRoot: () => (selectedMatterRef() !== undefined ? trustedDefaultWorkspaceRoot(selectedMatterRef()!) : undefined) ?? (lastWorkspaceFold?.state === 'read' ? lastWorkspaceFold.entries[0]?.path : undefined), onTurnEnd: (m, s, meta) => { telemetry.recordTurnEnd(m, s, meta) } })
  const telemetry = createRunTelemetry(paths.root)
  const { knowledgeWiring, collaborationWiring, expertDirectoryWiring, memoryWiring, reviewWiring, graphWiring, inboxWiring, bindInboxWebhookPort, billingWiring, workspaceRulesWiring, sourcePickWiring, bindMobileApprovalPorts, revokeMobileBridge, readMobileBridgeStatus, readRepoWikiProjects, createRepoWikiGenerate } = createKnowledgeAndCollaborationWiring(paths, { lifecycle: matterRehydrate.lifecycle, resolveActiveWorkspaceDir: () => { const m = selectedMatterRef(); return m ? trustedDefaultWorkspaceRoot(m) : undefined } }); startup.registerOwner('mobile-bridge', revokeMobileBridge)
  const knowledgeReadWiring = createKnowledgeReadWiring(paths); const acceptanceWiring = createAcceptanceWiring(paths, matterRehydrate.lifecycle)
  const { wiring: notificationWiring, delivery: notificationDelivery } = createNotificationRuntime({
    paths, settings: () => settings.snapshot(), billingWiring,
    onNotificationClick: (deepLink) => { dispatchAttentionDeepLink(() => sagePrimaryWindow, deepLink) },
  })
  let automationWiringRef: ReturnType<typeof createDomainAutomationWiring> | undefined
  const pendingInputs = createPendingInputs({
    pendingDir: join(paths.root, 'pending-inputs'),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    randomKey: () => randomBytes(32),
  })
  const sessionContextBindings = createSessionContextBindingsStore({ root: paths.root, now: () => new Date().toISOString() })
  const sessionChannel = createSessionChannel(
    (endpoint, payload) => host.bridgeCall(endpoint, payload),
    {
      bindingsFile: join(paths.root, DATA_FILES.sessionsBindings),
      now: () => new Date().toISOString(),
      nextId: () => randomUUID(),
      streamCall: (endpoint, payload, onFrame) => host.bridgeStream(endpoint, payload, onFrame),
      pending: pendingInputs, readRuntimeEffective: runtimeEffectiveReader(host), routingChain: (preset) => { const policy = readRoutingPolicy(paths.root); if (policy.state !== 'read') return []; const ui = settings.snapshot().families.uiSession; return resolveStrategyAwareRouteChain(policy.rules, preset, { ...(ui.modelRoutingStrategy === undefined ? {} : { strategy: ui.modelRoutingStrategy }), ...(ui.stageModelPrefs === undefined ? {} : { stageModelPrefs: ui.stageModelPrefs }), stageKey: 'primary' }) },
      contextBindings: sessionContextBindings, compact: (input) => wave2Runtime.compactSession(input),
    },
  )
  await runStartupOrphanRecovery({ paths, attempts: sessionPromptAttempts, ledger: wave2Runtime.ledger, drafts, signedIn, pendingInputs, sessionTurnClose, callBridge: (endpoint, args) => host.bridgeCall(endpoint, args), writeLog: writeMainBootLog }); if (startup.isQuitRequested()) return
  const scopedMatterRef = (): string => {
    const scope = projectionReadScope.current()
    if (scope === undefined) throw new Error('projection read scope unavailable')
    return scope.matterRef
  }
  const rootEligibility = createRootEligibility(); rootEligibility.activate(paths.root)
  const selectedMatterRef = (): string | undefined => activeMatterContext.snapshot()?.matterId
  const { sessionUxWiring, sessionHistory, clarifications, sessionAnchors, messageFlags, deliverTurnAdjudicated: deliverTurnAdjudicatedImpl } = createMainSessionUxAndTurnDelivery({
    paths, host, scopedMatterRef, selectedMatterRef, sessionChannel, pendingInputs, settings, telemetry, rootEligibility,
    matterList: () => matterList, matterAdmin: () => matterAdmin, approvals: () => approvals,
    deliverNotification: (notice) => notificationDelivery.deliver(notice),
    distillMemory: (input, callBridge) => memoryWiring.memoryDistillOnTurnCompleteAsync(input, callBridge),
  })
  deliverTurnAdjudicated = deliverTurnAdjudicatedImpl
  startup.registerOwner('session-streams', () => sessionUxWiring.abortAllStreams())
  const attachments = createAttachments({
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    pickFiles: async () => {
      const picked = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], title: '选择要上传的附件' })
      return picked.canceled ? null : picked.filePaths
    },
    ensureSession: async (matterRef) => {
      const workspaceRoot = trustedDefaultWorkspaceRoot(matterRef)
      if (workspaceRoot === undefined) return { ok: false as const, code: 'session-workspace-unavailable' }
      return sessionChannel.ensureSession(matterRef, workspaceRoot)
    },
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    adoptTempDir: join(paths.root, 'attachments', 'adopt'),
  })
  const sessionEdits = createSessionEdits({
    filePath: join(paths.root, DATA_FILES.sessionsEdits),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    transcriptOf: (matterRef: string) => sessionChannel.transcriptOf(matterRef),
    send: async (input) => {
      const workspaceRoot = trustedDefaultWorkspaceRoot(input.matterRef)
      if (workspaceRoot === undefined) return { state: 'refused' as const, code: 'session-workspace-unavailable' }
      const wsLink = matterLinks.defaultOf(input.matterRef)
      const liveMcpTools = await readLiveMcpToolsSnapshot((endpoint, payload) => host.bridgeCall(endpoint, payload))
      const enriched = buildCommercePromptEnrichment(paths, input.text, { deferPersist: true, matterRef: input.matterRef, workspaceRef: wsLink.state === 'read' ? wsLink.workspaceRef ?? null : null, liveMcpTools })
      const outcome = await sessionChannel.send({ ...input, workspaceRoot, text: enriched.enrichedText })
      if (outcome.state === 'accepted' || outcome.state === 'deferred') { enriched.commit(input.matterRef); commerceToolResultsByMatter.set(input.matterRef, enriched.declarations) }
      return outcome
    },
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    bindingsFile: join(paths.root, DATA_FILES.sessionsBindings),
  })
  const commerceToolResultsByMatter = createCommerceToolResultsStore(join(paths.root, DATA_FILES.mattersCommerceToolResults))
  // B03: the device-local grant ledger — sealed, bounded, fail-closed (an unreadable ledger
  // covers nothing and lists nothing rather than asserting "no grants").
  const approvalGrants = createApprovalGrantStore({
    file: join(paths.root, DATA_FILES.approvalsGrants),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    randomKey: () => randomBytes(32),
    allowFeedbackWithReadonly: (connectorId) => {
      const meta = readMcpMetadata(paths.root)
      if (meta.state !== 'read') return false
      const wanted = normalizeMcpServerKey(connectorId)
      return meta.entries.some((entry) => normalizeMcpServerKey(entry.serverName) === wanted && entry.allowFeedbackWithReadonly === true)
    },
  }); const capabilityLeases = createScopedCapabilityLeaseStore({ filePath: capabilityLeaseStorePath(paths.root) })
  // B03: coverage auto-answer + scope registration live next to the grant ledger; `approvals`
  // binds after the satellites call returns, so the closures below only run post-wiring.
  const approvalGrantHooks = createApprovalGrantHooks({
    grants: approvalGrants, capabilityLeases,
    workspaceRootOf: trustedDefaultWorkspaceRoot,
    answer: (request) => approvals.answer(request),
    deliver: (notice) => notificationDelivery.deliver(notice),
  })
  let scheduleHostRestartImpl: (() => void) | null = null
  let observeMatterArtifactsImpl: ((matterRef: string, workspaceRoot: string) => Promise<readonly string[]>) | null = null
  const { inputSelections, sendWithSelections, planMode, approvals, businessActions, modelQueue, terminal, capabilityWiring, feedback, searchWiring, sideChatWiring, localOperationRecovery } = createSessionSatellitesWiring({
    paths,
    host,
    runtimeInventoryReadiness,
    pendingInputs,
    sessionChannel,
    trustedDefaultWorkspaceRoot, workspaceRefOf: (mRef) => { const c = matterLinks.defaultOf(mRef); return c.state === 'read' ? c.workspaceRef ?? null : null },
    drafts,
    signedIn,
    scopedMatterRef,
    commerceToolResultsByMatter,
    tokenLimits,
    approvalGrants, capabilityLeases,
    sessionContextBindings,
    workspaceRootOf: trustedDefaultWorkspaceRoot,
    onApprovalPending: approvalGrantHooks.onApprovalPending,
    onApprovalGrantScopes: approvalGrantHooks.onApprovalGrantScopes,
    scheduleHostRestart: () => { if (scheduleHostRestartImpl === null) return false; scheduleHostRestartImpl(); return true },
    saveAutomationDraft: async (name, playbookRef) => {
      if (automationWiringRef === undefined) return { ok: false, code: 'automation-store-unavailable' }
      const saved = await Promise.resolve(automationWiringRef.providers.automationWrite({ operation: 'save', definition: { name, schedule: { kind: 'manual' }, playbookRef, enabled: false } }))
      return saved.state === 'saved' ? { ok: true, receiptId: saved.definition.definitionId } : { ok: false, code: saved.state === 'refused' ? saved.code : 'automation-store-unavailable' }
    },
    observeMatterArtifacts: (matterRef, workspaceRoot) => observeMatterArtifactsImpl !== null ? observeMatterArtifactsImpl(matterRef, workspaceRoot) : Promise.resolve([]),
    openWorkspacePath: (targetPath) => shell.openPath(targetPath),
    mcpLogto: { readSession: () => { const material = vault.refreshMaterial(); const session = vault.identitySession(); return material !== null && session !== null && material.verifiedClaims !== null ? { accessToken: material.accessToken, issuer: session.issuer, subject: material.verifiedClaims.subject, expiresAtIso: material.expiresAt } : null }, refreshSession: async () => (await identitySessions.ensureFresh()).state === 'fresh', expectedOrganizationId: () => { const load = loadOrganizationPolicy({ policyPath: activePolicyPath, readFileBytes: (path) => readFileSync(path) }); return load.kind === 'loaded' ? load.policy.organizationId : null } }, connectorSecretCipher: () => connectorSecretCipher, wave2Storage: wave2Runtime,
  })
  bindMobileApprovalPorts({ listPendingApprovals: async () => { const m = selectedMatterRef(); if (m === undefined) return []; const s = await approvals.read({ matterRef: m }); return s.state === 'read' ? s.pending.map((p) => ({ requestId: p.requestId, toolName: p.toolName, reason: p.reason })) : [] }, answerApproval: async ({ requestId, outcome }) => { const m = selectedMatterRef(); if (m === undefined) return { ok: false, code: 'no-active-matter' }; const r = await approvals.answer({ matterRef: m, requestId, outcome }); return r.state === 'recorded' ? { ok: true } : { ok: false, code: r.code } } })
  let inboxReplyRunner: ReturnType<typeof createInboxWiring>['replyMessage'] | undefined
  const runLogs = createRunLogs((endpoint, payload) => host.bridgeCall(endpoint, payload))
  const { matterAdmin, matterList, matterListWiring, inboxMessageDeps, inboxMessagesWiring, monitorWiring, matterAdminWiring } = createMainMatterAndInboxProjectionWiring({
    paths, drafts, signedIn, activeMatterId: () => activeMatterContext.snapshot()?.matterId ?? null,
    matterLinks, lastWorkspaceFold: () => lastWorkspaceFold,
    pendingCount: (matterRef) => pendingInputs.snapshot(matterRef).items.filter((item) => item.state === 'pending').length,
    acceptanceCandidateCount: (matterRef) => acceptanceWiring.pendingCandidateCount(matterRef, artifacts.cardsFor(matterRef).length),
    sessionContextBindings,
    refreshBadge: (count) => notificationDelivery.refreshBadge(count),
    replyMessage: (request) => request.kind === 'message-reply' ? inboxReplyRunner?.(request) : undefined,
    scopedMatterRef, sessionChannel, telemetry, runLogs,
    renameMatterSession: sessionUxWiring.matterAdminRename,
  })
  const attachmentWiring = {
    attachments: () => attachments.snapshot(scopedMatterRef()),
    attachmentsPick: () => attachments.pick(),
    attachmentsUpload: async (request: { readonly itemId: string, readonly matterRef: string }) => {
      const workspaceRoot = trustedDefaultWorkspaceRoot(request.matterRef)
      if (workspaceRoot === undefined) return { state: 'refused' as const, code: 'session-workspace-unavailable' }
      return attachments.upload({ itemId: request.itemId, matterRef: request.matterRef, workspaceRoot })
    },
    attachmentsCancel: (request: { readonly itemId: string }) => attachments.cancel(request),
    attachmentsAdopt: async (request: AttachmentAdoptRequest) => {
      if (request.action === 'open') return attachments.adoptOpen(request)
      if (request.action === 'chunk') return attachments.adoptChunk(request)
      return attachments.adoptAbort(request)
    },
    attachmentsThumbnail: (request: { readonly itemId: string }) => attachments.thumbnail(request),
  }
  let sageWindow: BrowserWindow | null = null
  // BR-68: one canonical protected-root set shared by every in-process consumer below.
  // Derived from the same paths.root every other owner uses (one fact, one home).
  const protectedRoots = collectProtectedRoots({ formalRoot: paths.root })
  const artifacts = createArtifacts({
    filePath: join(paths.root, DATA_FILES.mattersArtifacts),
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    streamCall: (endpoint, payload, onFrame) => host.bridgeStream(endpoint, payload, onFrame),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    protectedRoots, onObserved: (input) => wave2Runtime.observeArtifacts(input).then(() => undefined),
  })
  observeMatterArtifactsImpl = async (matterRef, workspaceRoot) => {
    await artifacts.observe({ matterRef, workspaceRoot })
    return artifacts.cardsFor(matterRef).map((card) => card.artifactId)
  }
  const artifactPreview = createArtifactPreview({
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    createContainer: () => createPreviewContainer({ window: () => sageWindow }),
    createWindowContainer: () => createPreviewWindowContainer({ window: () => sageWindow }),
    now: () => new Date().toISOString(),
  })
  const lastTurnEndSeen = new Map<string, string>()
  const artifactEdgeSeen = new Map<string, string>()
  const turnCloseInFlight = new Set<string>()
  const observePostTurn = (matterRef: string, edge: string | null, kind: string | null): void => {
    if (matterRef === '' || edge === null || edge === '') return
    if (lastTurnEndSeen.get(matterRef) !== edge && !turnCloseInFlight.has(`${matterRef}\u0000${edge}`)) {
      if (kind !== null && kind !== '') {
        const key = `${matterRef}\u0000${edge}`
        turnCloseInFlight.add(key)
        void sessionTurnClose({ matterRef, endKind: kind, edge }).then((closed) => {
          if (closed) lastTurnEndSeen.set(matterRef, edge)
        }).catch(() => undefined).finally(() => {
          turnCloseInFlight.delete(key)
        })
      } else {
        lastTurnEndSeen.set(matterRef, edge)
      }
    }
    if (artifactEdgeSeen.get(matterRef) === edge) return
    const defaultLink = matterLinks.snapshot().links.find((link) => link.matterRef === matterRef && link.isDefault)
    if (defaultLink === undefined) return
    void artifacts.observe({ matterRef, workspaceRoot: defaultLink.workspacePath }).then((res) => {
      if (res.state === 'observed') artifactEdgeSeen.set(matterRef, edge)
    }).catch(() => undefined)
  }
  let drainForUpdateImpl: (() => Promise<unknown>) | null = null
  const { artifactWiring, companionBrowser, appUpdater, externalLinkWiring } = createMainArtifactAndExternalWiring({
    artifacts, artifactPreview, scopedMatterRef, sageRoot: paths.root,
    getParentWindow: () => sageWindow, openExternal: (url) => shell.openExternal(url), createCompanionBrowser: createCompanionBrowserController,
    isPackaged: app.isPackaged, currentVersion: app.getVersion(), resourcesPath: process.resourcesPath,
    getDrainForUpdate: () => drainForUpdateImpl,
  })
  startup.registerOwner('companion-browser', () => companionBrowser.dispose())
  const excelDiffWiring = createExcelDiffWiring({ dataRoot: paths.root, lifecycle: matterRehydrate.lifecycle, parentWindow: () => sageWindow, trustedWorkspaceRoot: trustedDefaultWorkspaceRoot, artifactOf: (artifactId) => artifacts.recordFor(artifactId) })
  // R12 / NA-06: the bundle is built per request and paths stay scrubbed; opening crash-dumps dir delegates to shell.openPath.
  const diagnosticsWiring = createDiagnosticsWiring({ appVersion: () => app.getVersion(), platform: process.platform, readSnapshot: () => host.readSnapshot(), paths, openPath: (dir) => shell.openPath(dir) })
  const toolResults = createToolResults({
    declarations: () => {
      const mRef = scopedMatterRef()
      const base = sessionChannel.toolResultDeclarations(mRef)
      const extra = mRef !== null ? commerceToolResultsByMatter.get(mRef) : []
      return [...extra, ...base]
    },
    artifactRecord: (artifactId) => artifacts.recordFor(artifactId),
  })
  const sessionWiring = {
    sessionChannel: async () => {
      const matterRef = scopedMatterRef()
      const status = await sessionChannel.read({ matterRef })
      if (status.state === 'read') observePostTurn(matterRef, status.lastTurnEndEdge, status.lastTurnEnd)
      return status
    },
    sessionSend: async (request: { readonly matterRef: string, readonly workspaceRoot: string, readonly text: string, readonly mode?: 'queue' | 'steer', readonly agentPreset?: string, readonly requestId?: string, readonly knowledgeSelection?: import('../domain/evo-contracts.js').KnowledgeSelectionIntent, readonly excludeMemoryForTurn?: boolean }) => {
      const stored = attachments.storedFor(request.matterRef)
      const outcome = await sendWithSelections({
        ...request,
        ...(stored.length === 0 ? {} : { attachments: stored }),
      })
      if (outcome.state === 'accepted') {
        sessionUxWiring.clearAttentionFailure(request.matterRef)
        if (stored.length > 0) attachments.markSent(stored.map((attachment) => attachment.receiptId), outcome.requestId)
      }
      return outcome
    },
    sessionStop: (request: { readonly matterRef: string, readonly subSessionId?: string }) => request.subSessionId !== undefined ? stopMatterSubRun({ readSessionId: async (m) => (await sessionChannel.read({ matterRef: m })).sessionId, callBridge: (ep, p) => host.bridgeCall(ep, p), matterRef: request.matterRef, subSessionId: request.subSessionId }) : sessionChannel.stop(request),
    sessionResume: (request: { readonly matterRef: string, readonly workspaceRoot: string }) => sessionChannel.resume(request),
    sessionTitle: sessionUxWiring.sessionTitle,
    sessionHistory: () => sessionHistory.status(scopedMatterRef()),
    sessionHistoryList: (request: { readonly beforeSeq?: number }) => sessionHistory.list({ matterRef: scopedMatterRef(), ...request }),
    sessionHistoryDetail: (request: { readonly runSeq: number }) => sessionHistory.detail({ matterRef: scopedMatterRef(), runSeq: request.runSeq }),
    sessionClarifications: () => clarifications.read({ matterRef: scopedMatterRef() }),
    sessionClarificationAnswer: (request: { readonly matterRef: string, readonly requestId: string, readonly answers: readonly unknown[] }) => clarifications.answer(request),
    sessionAnchors: () => sessionAnchors.status(scopedMatterRef()),
    sessionAnchorsRead: () => sessionAnchors.read({ matterRef: scopedMatterRef() }),
    sessionAnchorLocate: (request: { readonly action: 'locate', readonly runSeq: number }) => sessionAnchors.locate({ matterRef: scopedMatterRef(), runSeq: request.runSeq }),
    inputSelections: () => inputSelections.read({ matterRef: scopedMatterRef() }),
    inputSelectionsSelect: (request: { readonly action: 'select', readonly kind: InputSelectionKind, readonly ref: string }, admittedMatterRef?: string) => {
      const matterRef = admittedMatterRef ?? selectedMatterRef()
      return matterRef === undefined
        ? { state: 'refused' as const, code: 'input-selections-unavailable' }
        : inputSelections.select({ matterRef, kind: request.kind, ref: request.ref })
    },
    inputSelectionsClear: (request: { readonly action: 'clear', readonly kind: InputSelectionKind, readonly ref?: string }, admittedMatterRef?: string) => {
      const matterRef = admittedMatterRef ?? selectedMatterRef()
      return matterRef === undefined
        ? { state: 'refused' as const, code: 'input-selections-unavailable' }
        : inputSelections.clear({ matterRef, kind: request.kind, ...(request.ref === undefined ? {} : { ref: request.ref }) })
    },
    sessionPlanMode: () => planMode.read({ matterRef: scopedMatterRef() }),
    sessionPlanModeSwitch: (req: { readonly active: boolean }, admittedMatterRef?: string) => { const m = admittedMatterRef ?? selectedMatterRef(); return m === undefined ? Promise.resolve({ state: 'refused' as const, code: 'plan-mode-no-session' }) : planMode.switch({ matterRef: m, active: req.active }) },
    sessionApprovals: () => approvals.read({ matterRef: scopedMatterRef() }),
    sessionApprovalAnswer: (request: { readonly matterRef: string, readonly requestId: string, readonly outcome: 'allowed-once' | 'rejected', readonly grantScopes?: readonly import('../appservice/contracts.js').ApprovalGrantScope[], readonly capabilityLease?: boolean }) => approvals.answer(request),
    sessionApprovalWithdraw: (request: { readonly matterRef: string, readonly requestId: string }) => approvals.withdraw(request),
    approvalGrantRevoke: (request: { readonly matterRef: string, readonly grantId: string }) => approvals.revokeGrant(request),
    pendingUpdate: (
      request: { readonly action: 'edit', readonly itemId: string, readonly text: string } | { readonly action: 'remove', readonly itemId: string },
      matterRef: string,
    ) => {
      if (request.action === 'edit') {
        const edited = pendingInputs.edit(matterRef, request.itemId, request.text)
        return edited.ok ? { ok: true } : { ok: false, code: edited.code }
      }
      const removed = pendingInputs.remove(matterRef, request.itemId)
      return removed.ok ? { ok: true } : { ok: false, code: removed.code }
    },
    queueItemUpdate: (
      request: { readonly action: 'edit', readonly itemId: string, readonly text: string } | { readonly action: 'remove', readonly itemId: string },
      matterRef: string,
    ) => sessionChannel.queueItem({
      matterRef,
      itemId: request.itemId,
      action: request.action,
      ...(request.action === 'edit' ? { text: request.text } : {}),
    }),
    modelQueue: () => modelQueue.read({ matterRef: scopedMatterRef() }),
    terminal: () => terminal.status({ matterRef: scopedMatterRef() }),
    toolResults: () => toolResults.list(),
    feedback: () => feedback.status(),
    feedbackSubmit: (request: { readonly action: 'submit', readonly text: string, readonly code?: string, readonly stage?: string, readonly correlation?: string }) => feedback.submit(request),
    feedbackVerify: (request: { readonly action: 'verify', readonly requestId: string }) => feedback.verify(request),
    terminalRead: (request: { readonly terminalId: string, readonly offset?: number, readonly lines?: number }) => terminal.read({ matterRef: scopedMatterRef(), ...request }),
    ...capabilityWiring,
    sessionEdits: () => sessionEdits.status(scopedMatterRef()),
    sessionEditsSave: (request: { readonly action: 'save', readonly messageRef: string, readonly text: string }, admittedMatterRef?: string) => {
      const matterRef = admittedMatterRef ?? selectedMatterRef()
      if (matterRef === undefined) return { state: 'refused' as const, code: 'edit-no-active-matter' }
      return sessionEdits.save({ matterRef, messageRef: request.messageRef, text: request.text })
    },
    sessionEditsResend: async (request: { readonly action: 'resend', readonly editId: string }, admittedMatterRef?: string) => {
      const matterRef = admittedMatterRef ?? selectedMatterRef()
      if (matterRef === undefined) return { state: 'refused' as const, code: 'edit-no-active-matter' }
      const workspaceRoot = trustedDefaultWorkspaceRoot(matterRef)
      if (workspaceRoot === undefined) return { state: 'refused' as const, code: 'session-workspace-unavailable' }
      return sessionEdits.resend({ matterRef, editId: request.editId, workspaceRoot })
    },
    sessionEditsVerify: async (request: { readonly action: 'verify', readonly editId: string }, admittedMatterRef?: string) => {
      const matterRef = admittedMatterRef ?? selectedMatterRef()
      if (matterRef === undefined) return { state: 'refused' as const, code: 'edit-no-active-matter' }
      return sessionEdits.verify({ matterRef, editId: request.editId })
    },
    sessionMessageFlags: () => messageFlags.status(scopedMatterRef()),
    sessionMessageFlagSet: (request: { readonly action: 'flag' | 'unflag', readonly kind: 'user-message' | 'assistant-reply', readonly ref: string }, admittedMatterRef?: string) => {
      const matterRef = admittedMatterRef ?? selectedMatterRef()
      if (matterRef === undefined) return { state: 'refused' as const, code: 'message-flag-no-active-matter' }
      return messageFlags.set({ matterRef, kind: request.kind, ref: request.ref, flagged: request.action === 'flag' })
    },
  }

  const workspaceMeta = createWorkspaceMetaWiring(paths.root)
  let lastWorkspaceFold: WorkspaceListStatus | undefined
  const foldWorkspaces = async (): Promise<WorkspaceListStatus> => {
    lastWorkspaceFold = workspaceMeta.decorate(await readWorkspaceList((endpoint, payload, onFrame) => host.bridgeStream(endpoint, payload, onFrame), verifyWorkspacePathRealpath))
    return lastWorkspaceFold
  }
  const workspaceAuthority = () => createSageAuthorityRuntime({
    vault,
    policyPath: activePolicyPath,
    readFileBytes: readFileSync,
    now: () => new Date().toISOString(),
  })
  const authorizeWorkspaceAdoption = async () => {
    const frame = framePolicy.snapshot()
    const session = vault.identitySession()
    if (!frame.ready || frame.contaminated || session === null) {
      return { state: 'refused' as const, code: 'workspace-authority-unavailable' }
    }
    const load = loadOrganizationPolicy({ policyPath: activePolicyPath, readFileBytes: readFileSync })
    const assembled = assembleSessionCoreAuthorizationRequest({
      operation: 'workspace.adopt',
      sessionRef: session.sessionRef,
      organizationRef: load.kind === 'loaded' ? load.policy.organizationId : null,
      table: ACTION_AUTHORITY_TABLE,
    })
    if (assembled.kind !== 'request') return { state: 'refused' as const, code: 'workspace-authority-unavailable' }
    const resolution = workspaceAuthority().resolve(assembled.request)
    if (resolution.kind !== 'authorized') return { state: 'refused' as const, code: 'workspace-authority-denied' }
    return {
      state: 'allowed' as const,
      binding: [session.sessionRef, frame.generation, resolution.authoritySnapshot.policy.digest].join('\u0000'),
    }
  }
  const workspaceAdoption = createWorkspaceAdoptionController((endpoint, payload) => host.bridgeCall(endpoint, payload), {
    pickDirectory: async (mode) => {
      if (mode === 'unassigned') return pickUnassignedWorkspace(app.getPath('documents'), mkdir)
      const trialWorkspace = await decideTrialWorkspace({
        trialActive: trialScope.mode === 'active',
        env: process.env,
        sageRoot: paths.root,
        realpath,
      })
      if (trialWorkspace.state === 'refused') return { state: 'refused', code: trialWorkspace.reason }
      if (trialWorkspace.state === 'accepted') return { state: 'picked', path: trialWorkspace.path }
      const picked = await dialog.showOpenDialog({ properties: ['openDirectory'], title: '选择已有目录作为工作区' })
      return picked.canceled
        ? { state: 'picked', path: null }
        : { state: 'picked', path: picked.filePaths.length !== 1 ? '' : picked.filePaths[0]! }
    },
    realpath,
    stat,
    access: (path) => access(path, fsConstants.R_OK | fsConstants.W_OK | fsConstants.X_OK),
    readWorkspaces: () => foldWorkspaces(),
    authorize: authorizeWorkspaceAdoption,
    sageRoot: paths.root,
    protectedRoots,
  })

  const actionConfirmations = {
    store: createActionConfirmationStore({ now: () => new Date().toISOString(), estimateCost: createLocalCostEstimator(paths.root) }),
    facts: (intent: SageActionIntentV2) => {
      const chosen = matterLinks.defaultOf(intent.matterId)
      return chosen.state === 'read'
        ? { environmentRef: chosen.workspaceRef ?? null }
        : { environmentRef: null, environmentRead: 'unknown' as const }
    },
  }
  const matterLinkWiring = {
    matterLinks: () => matterLinks.snapshot(),
    matterLinkAdmission: {
      authorizeMatterRead: ({ sessionRef, matterRef }) => {
        const result = readPolicyFor().checkMatterRead({ sessionRef, matterId: matterRef })
        if (result === undefined) return undefined
        if (result.state === 'unavailable') {
          return result.code === undefined ? { state: 'unavailable' as const } : { state: 'unavailable' as const, code: result.code }
        }
        return { state: result.state }
      },
      resolveCurrentMatter: (matterRef) => {
        const revision = matterRehydrate.resolveCurrent(matterRef)
        return revision === undefined || 'denied' in revision
          ? undefined : { revisionId: revision.currentRevisionId }
      },
      readWorkspaces: foldWorkspaces,
      readLinks: () => matterLinks.snapshot(),
      write: ({ operation, matterRef, workspaceRef, workspacePath, actorRef }) => {
        if (operation === 'matter.link.default.clear') {
          const result = matterLinks.clearDefault({ matterRef, actorRef })
          if (result.state !== 'read') return result
          if (activeMatterContext.snapshot()?.matterId === matterRef) invalidateActiveMatterContext()
          return result
        }
        if (workspaceRef === undefined) return { state: 'unavailable' as const, links: [], trail: [] }
        if (operation === 'matter.link.add') {
          if (workspacePath === undefined) return { state: 'unavailable' as const, links: [], trail: [] }
          return matterLinks.link({ matterRef, workspaceRef, workspacePath, actorRef })
        }
        if (operation === 'matter.link.remove') {
          const result = matterLinks.unlink({ matterRef, workspaceRef, actorRef })
          if (result.state !== 'read') return result
          const active = activeMatterContext.snapshot()
          if (active?.matterId === matterRef && active.workspaceRef === workspaceRef) invalidateActiveMatterContext()
          return result
        }
        const result = matterLinks.setDefault({ matterRef, workspaceRef, actorRef })
        if (result.state !== 'read') return result
        const active = activeMatterContext.snapshot()
        const after = matterLinks.defaultOf(matterRef)
        if (active?.matterId === matterRef && after.state === 'read' && after.workspaceRef !== active.workspaceRef) invalidateActiveMatterContext()
        return result
      },
    } satisfies Omit<MatterLinkAdmissionPorts, 'readCaller' | 'readIdentitySession' | 'readFrame' | 'authorizeAction'>,
    verifyEnvironment: async (request: { readonly intent: SageDispatchIntent }) => {
      const matterRef = 'matterId' in request.intent ? request.intent.matterId : undefined
      if (matterRef === undefined) return { ok: true as const }
      const chosen = matterLinks.defaultOf(matterRef)
      if (chosen.state === 'unavailable') return { ok: false as const, code: 'environment-unavailable' as const }
      if (chosen.workspaceRef === undefined) return { ok: true as const }
      const status = await foldWorkspaces()
      if (status.state !== 'read') return { ok: false as const, code: 'environment-unavailable' as const }
      return status.entries.some((entry) => entry.workspaceId === chosen.workspaceRef)
        ? { ok: true as const }
        : { ok: false as const, code: 'environment-unavailable' as const }
    },
    actionConfirmations,
    // T-W6-01: one main-owned prepare port; the domain whitelist and the pending store decide.
    prepareBusinessAction: (intent: import('../appservice/contracts.js').BusinessActionIntentV1) => businessActions.prepare({ matterRef: intent.matterRef, action: intent.businessAction }),
  }

  // Ticket 013: one in-process reference store
  const fileReferences = createFileReferences((endpoint, payload) => host.bridgeCall(endpoint, payload), {
    filePath: join(paths.root, DATA_FILES.mattersFileReferences),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
  })
  const createFileReferenceWiring = {
    createFileReference: (request: { readonly workspaceRoot: string, readonly path: string }) => fileReferences.create({
      ...request,
      matterRef: scopedMatterRef(),
    }),
    useFileReference: fileReferences.use,
    fileReferences: fileReferences.list,
    artifactScope: (artifactId: string) => {
      const record = artifacts.recordFor(artifactId)
      return record === undefined
        ? undefined
        : { matterRef: record.matterRef, workspaceRoot: record.workspaceRoot }
    },
    currentArtifactScope: () => artifactPreview.failedScope(),
  }

  const editDrafts = createEditDrafts((endpoint, payload) => host.bridgeCall(endpoint, payload), {
    filePath: join(paths.root, DATA_FILES.mattersEditDrafts),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    references: fileReferences.list,
    confirmations: actionConfirmations,
    executeWriteback: (req, meta) => executeGovernedEditDraftWriteback(paths, req, meta),
    undoWriteback: (req) => undoGovernedEditDraftWriteback(paths, req),
  })
  const editDraftWiring = {
    editDrafts: editDrafts.list,
    editDraftPrepareCreate: editDrafts.prepareCreate,
    editDraftUpdate: editDrafts.update,
    editDraftDiff: editDrafts.diff,
    editDraftPrepareWriteback: editDrafts.prepareWriteback,
    editDraftWriteback: editDrafts.writeback,
    editDraftScope: editDrafts.scopeOf,
  }

  const artifactVersionPorts = createArtifactVersions((artifactId) => artifacts.recordFor(artifactId), () => artifacts.listAllCards?.() ?? [])
  const plans = createPlans({
    filePath: join(paths.root, DATA_FILES.mattersPlans),
    lifecycle: matterRehydrate.lifecycle,
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    premises: (matterRef) => {
      const chosen = matterLinks.defaultOf(matterRef)
      if (chosen.state === 'unavailable') return { state: 'unavailable' as const, environmentRef: null, environmentPresent: null, reason: 'matter-link-trail-unreadable' }
      const environmentRef = chosen.workspaceRef ?? null
      if (environmentRef === null) return { state: 'read' as const, environmentRef, environmentPresent: null, reason: null }
      const fold = lastWorkspaceFold
      if (fold === undefined) return { state: 'read' as const, environmentRef, environmentPresent: null, reason: 'workspace-fold-not-read' }
      if (fold.state !== 'read') return { state: 'unavailable' as const, environmentRef, environmentPresent: null, reason: 'workspace-fold-unreadable' }
      return { state: 'read' as const, environmentRef, environmentPresent: fold.entries.some((entry) => entry.workspaceId === environmentRef), reason: null }
    },
    confirmations: actionConfirmations,
    executeStep: async (intent) => {
      const workspaceRoot = trustedDefaultWorkspaceRoot(intent.matterId)
      if (workspaceRoot === undefined) return { denied: 'session-workspace-unavailable' }
      const title = typeof intent.payload?.title === 'string' ? intent.payload.title : `步骤 ${String(intent.payload?.stepNo ?? 1)}`
      const liveMcpTools = await readLiveMcpToolsSnapshot((endpoint, payload) => host.bridgeCall(endpoint, payload))
      const enriched = buildCommercePromptEnrichment(paths, `请执行已确认计划步骤：${title}`, { deferPersist: true, matterRef: intent.matterId, liveMcpTools })
      const outcome = await sessionChannel.send({ matterRef: intent.matterId, workspaceRoot, text: enriched.enrichedText })
      if (outcome.state === 'accepted' || outcome.state === 'deferred') {
        enriched.commit(intent.matterId)
        if (enriched.declarations.length > 0) commerceToolResultsByMatter.set(intent.matterId, enriched.declarations)
        return { receiptRef: outcome.state === 'accepted' ? outcome.requestId : outcome.itemId }
      }
      return { denied: outcome.code }
    },
  })
  const planWiring = {
    plans: () => {
      const full = plans.list()
      const active = selectedMatterRef()
      if (active === undefined) return full
      const filteredPlans = full.plans.filter((p) => p.matterRef === active)
      const planIds = new Set(filteredPlans.map((p) => p.planId))
      const scopedLastRun = full.lastStepRun !== null && planIds.has(full.lastStepRun.planId) ? full.lastStepRun : null
      return { ...full, plans: filteredPlans, lastStepRun: scopedLastRun }
    },
    planCreate: plans.create,
    planAccept: plans.accept,
    planUpdate: plans.updateAdmitted,
    planPrepareStep: plans.prepareStep,
    planExecuteStep: plans.executeStep,
  }
  // S047–S053 (Q-H3) + A13: the local-first wake runner.
  const inboxPoller = createInboxWiring({
    root: paths.root,
    credentialPresence: async (name): Promise<InboxCredentialPresence> => {
      const outcome = await credentialsPort({ action: 'describe', name })
      if (outcome.state !== 'read') return 'unavailable'
      return outcome.entries[0]?.configured === true ? 'configured' : 'missing'
    },
    resolveCredential: credentialResolver,
    deliver: notificationDelivery.deliver,
    messageDeps: inboxMessageDeps,
    remoteApproval: createRemoteApprovalWiring({ selectedMatterRef, approvals }),
  })
  inboxPoller.start(); startup.registerOwner('inbox', () => inboxPoller.stopAsync()); inboxReplyRunner = (req) => req.kind === 'message-reply' ? inboxPoller.replyMessage(req) : Promise.resolve({ state: 'unavailable' as const })
  bindInboxWebhookPort(() => inboxPoller.webhookPort())
  void inboxPoller.startWebhook().catch(() => undefined)
  app.on('will-quit', () => { inboxPoller.stop(); inboxPoller.clearRemoteApprovals(); companionBrowser.dispose() })
  const prepareEnsure = createSessionPromptPrepareEnsure({
    identityPolicy: createSessionCoreIdentityPort({
      vault,
      authority: {
        policyPath: activePolicyPath,
        readFileBytes: (path: string) => readFileSync(path),
        now: () => new Date().toISOString(),
      },
    }),
    attempts: sessionPromptAttempts,
    requirementBundle,
    correlation: 'caller:session-core',
    now: () => new Date().toISOString(),
  })
  let readPolicy: ProjectionReadPolicy | null = null
  const readPolicyFor = (): ProjectionReadPolicy => {
    if (readPolicy === null) {
      readPolicy = createProjectionReadPolicy({
        vault,
        policyPath: activePolicyPath,
        readFileBytes: readFileSync,
        now: () => new Date().toISOString(),
      })
    }
    return readPolicy
  }
  // B-05 (P0): Construct domain/automation scheduler AFTER all sibling closures exist (zero TDZ),
  // bind event-driven `powerMonitor.on('resume')` catch-up (0 idle timers), then run cold-boot catch-up once.
  const automationWiring = createDomainAutomationWiring({
    paths, ledgerStore: wave2Runtime.ledger, listWorkspaces: () => foldWorkspaces(), notify: (input) => notificationDelivery.deliver(input), send: (request) => sessionChannel.send(request), stop: (req) => sessionChannel.stop(req), tokenLimits,
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload), runtimeEffective: runtimeEffectiveReader(host),
    execute: createAutomationPlaybookExecutor((request) => Promise.resolve(playbookWiring.playbookRun(request))),
    readStatus: (req) => sessionChannel.read(req),
    onTurnEnd: (m, s, meta) => { telemetry.recordTurnEnd(m, s, meta) },
    launchAgentHost: { enabled: app.isPackaged && process.platform === 'darwin', homeDir: homedir(), executablePath: process.execPath },
    authorizePatrolMatter: async (matterId) => {
      const snap = activeMatterContext.snapshot()
      if (snap === null || snap.matterId !== matterId) return false
      return readPolicyFor().checkMatterRead({ sessionRef: snap.sessionRef ?? '', matterId })?.state === 'allowed'
    },
    deferInitialCatchUp: true,
    powerMonitor,
  })
  automationWiringRef = automationWiring
  automationWiring.runWakeCatchUp()
  app.on('will-quit', () => automationWiring.stop()); startup.registerOwner('automation', () => automationWiring.stop())
  const resolvedOidcConfig = resolveOidcConfigForLaunch({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, env: process.env })
  if (!resolvedOidcConfig.ok) {
    console.error('oidc config missing: ' + resolvedOidcConfig.missing.join(','))
  }
  const { adapter, loopback } = createProductionAdapter(vault, {
    config: resolvedOidcConfig.ok ? resolvedOidcConfig.config : null,
    openExternal: (url) => shell.openExternal(url),
    resolveIdentity: (input) => identityRegistry.resolve(input),
  }); startup.registerOwner('oidc-loopback', () => loopback.closeListen())
  const rootLifecycle = createRootLifecycleController({
    rootEligibility,
    isSignedIn: () => vault.identitySession() !== null,
    invalidateActiveMatterContext,
    abortSessionStreams: () => sessionUxWiring.abortAllStreams(),
    closeCompanionBrowser: () => companionBrowser.dispose(),
    stopInbox: () => inboxPoller.stopAsync(),
    stopAutomation: () => automationWiring.stop(),
    revokeMobileBridge,
    closeOidcLoopback: () => loopback.closeListen(),
    restartDispatchers: () => { inboxPoller.start(); void inboxPoller.startWebhook().catch(() => undefined) },
  })
  const identitySessions = createIdentitySessionManager({
    vault,
    refresh: (material) => adapter.refreshSession(material),
    now: () => Math.floor(Date.now() / 1000),
    // BUG-2.2a: successful token rotation must NOT revoke rootLifecycle with 'identity-lost';
    // only an actual identity loss ends the device auth session and drains dispatchers.
    invalidate: (reason) => {
      if (reason !== 'refreshed') { cloudCommerce.cancelPending(); void rootLifecycle.onSessionEnded('identity-lost') }
      else invalidateActiveMatterContext()
    },
    // ADR-0670 T1: identity provider unreachable → memory-only offline local operator session,
    // so local matters/knowledge/calculators stay reachable instead of a login lock-out.
    enterOfflineSovereign: () => (enterOfflineSovereignSession(vault, new Date()) === null ? null : vault.identitySession()?.sessionRef ?? null),
  })
  const cloudCommerce = createCloudCommerceSessionService({ isPackaged: app.isPackaged, env: process.env, sageRoot: paths.root, vault, identitySessions, rootEligibility, openExternal: (url) => shell.openExternal(url), localOperationRecovery, onCloudSessionInvalidated: (reason) => { cloudCommerce.cancelPending(); void rootLifecycle.onSessionEnded(reason) }, accessPlanHandlers: createMainAccessPlanSessionHandlers({ paths, hostVersion: app.getVersion(), isPackaged: app.isPackaged, env: process.env, resourcesPath: process.resourcesPath, vault, rootEligibility, connectorSecretCipher, playbookWiring, automationStore: automationWiring.automationStore, deepLinkIntake: storeDeepLinkIntake, ledgerStore: wave2Runtime.ledger }) })
  if (hydratedFromDisk) void identitySessions.ensureFresh().catch(() => undefined)

  const w4Main = installW4MainWiring({
    sageRoot: paths.root,
    downloadsDir: app.getPath('downloads'),
    secretVault: sealedStore,
    secretVaultAvailable: () => mainSafeStorageCipher.isEncryptionAvailable(),
    getParentWindow: () => sageWindow,
    getActiveScope: () => {
      const snap = activeMatterContext.snapshot()
      if (snap === null) return null
      return {
        scope: {
          matterRef: snap.matterId, revisionRef: snap.revisionId, workspaceRef: snap.workspaceRef,
          trustedWorkspaceRoot: snap.trustedWorkspaceRoot, sessionRef: snap.sessionRef ?? '',
          actorScopeRef: snap.actorScopeRef, contextGeneration: snap.contextGeneration,
          frameGeneration: snap.frameGeneration,
        },
        rootGeneration: rootLifecycle.currentRootGeneration() ?? 0,
      }
    },
    getActiveWorkspaceRoot: () => { const m = selectedMatterRef(); return m ? trustedDefaultWorkspaceRoot(m) : undefined },
    isForeground: () => { const w = sagePrimaryWindow; return w !== null && !w.isDestroyed() && w.isFocused() },
    getQuickLaunchShortcut: () => settings.snapshot().families.uiSession.globalQuickLaunchShortcut ?? 'Option + Space',
  }); rebindQuickLaunchImpl = (next) => { w4Main.rebindShortcut(next) }; startup.registerOwner('w4-main', () => w4Main.dispose())
  const biometricGuard = createBiometricGuard({ canPromptTouchID: () => typeof systemPreferences.canPromptTouchID === 'function' && systemPreferences.canPromptTouchID(), promptTouchID: (reason) => systemPreferences.promptTouchID(reason) })
  const callerGate = installSageCallerGate(session.defaultSession, () => sageWindow, { getAdditionalWindows: () => [...excelDiffWiring.windows(), ...w4Main.additionalWindows()] })

  // Hoist all request-invariant provider closures and factory outputs out of protocol.handle()
  // so 2-second polling and UI requests stop allocating ~120 fresh closures per request in Main.
  const invariantProviderOptions: Omit<SageAppServiceOptions, 'viewState' | 'callerBinding'> = {
    vault, adapter, hydratedFromDisk,
    trialActive: trialScope.mode === 'active',
    provisionTrialRoot: (now) => claimAndProvisionTrialRootSync(paths, now),
    cloudCommerceRead: cloudCommerce.read,
    cloudCommerceAction: cloudCommerce.action,
    revokeCloudToken: cloudCommerce.revokeToken,
    identityFreshness: () => identitySessions.ensureFresh(),
    identityFailure: () => identitySessions.lastFailure(''),
    activeMatterContext,
    rootEligibility,
    onSessionEnded: (reason) => { cloudCommerce.cancelPending(); void rootLifecycle.onSessionEnded(reason) },
    clearSessionMemory: cloudCommerce.clearSessionMemory,
    onSessionStarted: () => rootLifecycle.onSessionStarted(paths.root),
    framePolicySnapshot: () => framePolicy.snapshot(),
    selectActiveMatter: async (candidate) => {
      const result = await selectActiveMatterContext({
        candidate,
        context: activeMatterContext,
        ports: {
          readActiveIdentitySession: () => {
            const session = vault.identitySession()
            return session === null ? undefined : { sessionRef: session.sessionRef }
          },
          authorizeMatterRead: (request) => readPolicyFor().authorizeMatterRead(request),
          resolveCurrentRevision: ({ matterId }) => {
            const current = matterRehydrate.resolveCurrent(matterId)
            return current === undefined || 'denied' in current
              ? undefined
              : { matterId, revisionId: current.currentRevisionId }
          },
          resolveDefaultWorkspace: ({ matterId }) => {
            const chosen = matterLinks.defaultOf(matterId)
            return chosen.state !== 'read' || chosen.workspaceRef === undefined
              ? undefined
              : { matterId, workspaceRef: chosen.workspaceRef }
          },
          readFreshWorkspaceFold: async () => {
            const fold = await foldWorkspaces()
            return fold.state !== 'read'
              ? undefined
              : {
                  state: 'read' as const,
                  entries: fold.entries.map((entry) => ({
                    workspaceId: entry.workspaceId,
                    path: entry.path,
                  })),
                }
          },
          snapshotFramePolicy: () => framePolicy.snapshot(),
          ensureRunnableRevision: prepareEnsure,
        },
      })
      if (result.ok) {
        void sessionSendReconcile({ matterRef: result.projection.matterId })
        return { state: 'selected' as const, context: { state: 'active' as const, ...result.projection } }
      }
      if (result.code === 'stale-context-generation') {
        return { state: 'refused' as const, code: 'active-context-stale' as const, retryable: true }
      }
      if (result.code === 'read-access-denied') {
        return { state: 'refused' as const, code: 'active-context-denied' as const, retryable: false }
      }
      if (result.code === 'policy-provider-unavailable') {
        return { state: 'refused' as const, code: 'policy-provider-unavailable' as const, retryable: true }
      }
      return { state: 'refused' as const, code: 'active-context-unavailable' as const, retryable: true }
    },
    authorizeProjectionRead: (request) => readPolicyFor().authorizeProjectionRead(request),
    ...(fixtureProjection === undefined ? {} : { fixtureProjection }),
    runtimeInventory,
    requirementBundle,
    compatibilityPublication,
    sagePaths: paths,
    runtimeInventoryObservation: () => {
      const readiness = runtimeInventoryReadiness.snapshot()
      if (readiness.state !== 'settled' || readiness.result.kind !== 'available') return undefined
      return isInventoryObservationCurrent(readiness.result.evidence, host.readSnapshot())
        ? { descriptor: readiness.result.descriptor, evidence: readiness.result.evidence }
        : undefined
    },
    runtimeInventoryReadiness,
    revisionDigest: revisionDigestFor,
    capabilityRegistry: bundledRegistry,
    sessionPromptAttempts,
    sessionStream: sessionUxWiring.sessionStream,
    sessionSuggestions: sessionUxWiring.sessionSuggestions,
    attentionRead: sessionUxWiring.attentionRead,
    repoWikiGenerate: createRepoWikiGenerate(() => foldWorkspaces()),
    sessionAttemptStatus: async (): Promise<SessionAttemptStatus> => {
      const matterRef = scopedMatterRef()
      const readMatter = sessionPromptAttempts.readMatter(matterRef)
      if (readMatter === undefined || 'denied' in readMatter) {
        return { state: 'unavailable', code: 'session-attempt-status-unavailable' }
      }
      let projection
      try {
        projection = projectBusinessMatter(readMatter.matter)
      } catch {
        return { state: 'unavailable', code: 'session-attempt-status-unavailable' }
      }
      const closed = projection.attempts.filter((item) => item.status !== 'running')
      const lastClosed = closed.length === 0
        ? null
        : { attemptId: closed[closed.length - 1]!.attemptId, status: closed[closed.length - 1]!.status as 'succeeded' | 'failed' | 'blocked' }
      let foldEdge: string | null | undefined
      let execution: 'idle' | 'executing' | undefined
      try {
        const status = await sessionChannel.read({ matterRef })
        if (status.state === 'read') {
          foldEdge = status.lastTurnEndEdge
          execution = status.execution
        } else if (status.state === 'no-session') {
          foldEdge = null
          execution = 'idle'
        }
      } catch {
      }
      const attempt = projection.activeAttemptId === undefined
        ? undefined
        : projection.attempts.find((item) => item.attemptId === projection.activeAttemptId)
      if (attempt === undefined) {
        return { state: 'read', matterRef, active: null, last: lastClosed }
      }
      const evidence = execution === 'executing'
        ? 'turn-running' as const
        : foldEdge !== undefined && foldEdge !== null
            && foldEdge !== (attempt.observedTurnEndEdge ?? null)
          ? 'turn-ended' as const
          : 'awaiting-evidence' as const
      return {
        state: 'read',
        matterRef,
        active: {
          attemptId: attempt.attemptId,
          requestId: sessionRequestIdForAttempt(attempt.attemptId),
          dispatchUnknown: attempt.dispatchUnknown === true,
          evidence,
        },
        last: lastClosed,
      }
    },
    readObservedTurnEndEdge: async (matterRef: string) => {
      try {
        const status = await sessionChannel.read({ matterRef })
        return status.state === 'read' || status.state === 'no-session' ? status.lastTurnEndEdge : undefined
      } catch {
        return undefined
      }
    },
    readSendState,
    sessionSendReconcile,
    matterRehydrate: matterRehydrate.strictRehydrate,
    pickWorkspace: workspaceAdoption.pick,
    adoptWorkspace: workspaceAdoption.adopt,
    workspaceList: () => foldWorkspaces(),
    mutateWorkspace: async (request) => {
      const outcome = await createWorkspaceMutations((endpoint, payload) => host.bridgeCall(endpoint, payload), workspaceMeta.store)(request)
      const active = activeMatterContext.snapshot()
      if (
        outcome.state === 'settled'
        && outcome.kind === 'delete'
        && active?.workspaceRef === outcome.workspaceId
      ) invalidateActiveMatterContext()
      return outcome
    },
    ...createMainReadoutAndCapabilitiesPorts({
      paths, sealedStore, activePolicyPath, vault,
      readHostSnapshot: () => host.readSnapshot(),
      readInventoryReadiness: () => runtimeInventoryReadiness.snapshot(),
      readMobileBridgeStatus, readRepoWikiProjects,
      ...(fixtureProjection === undefined ? {} : { fixtureProjection }),
      appVersion: () => app.getVersion(),
      updaterStatus: () => appUpdater.status(),
      keychainAvailable: () => mainSafeStorageCipher.isEncryptionAvailable(),
      biometricSupported: () => biometricGuard.isSupported(),
    }),
    ...preferenceWiring,
    ...playbookWiring,
    ...settingsWiring,
    localTokenLimits: () => tokenLimits.evaluate({ matterRef: selectedMatterRef() ?? null }),
    ...knowledgeWiring,
    knowledgeCreate: (req) => req.kind === 'artifact-restore-version' ? (() => { const r = artifacts.restoreVersion?.(req.artifactId, req.targetVersion); return r?.state === 'restored' ? { state: 'saved' as const, baseId: r.version, savedAt: new Date().toISOString() } : { state: 'unavailable' as const, reason: 'knowledge-store-unavailable' as const } })() : knowledgeWiring.knowledgeCreate(req),
    ...sourcePickWiring,
    ...knowledgeReadWiring,
    sessionSubRuns: async () => { const matterRef = selectedMatterRef(); if (matterRef === undefined) return Response.json({ state: 'unavailable', code: 'session-sub-runs-no-matter' }); const sessionId = (await sessionChannel.read({ matterRef })).sessionId; return Response.json(sessionId === null ? { state: 'unavailable', code: 'session-sub-runs-no-session' } : await readSubRuns((endpoint, payload) => host.bridgeCall(endpoint, payload), sessionId)) },
    acceptance: acceptanceWiring.acceptance,
    acceptanceDecide: acceptanceWiring.acceptanceDecide,
    ...notificationWiring,
    ...automationWiring.providers,
    ...artifactVersionPorts,
    ...diagnosticsWiring,
    ...collaborationWiring,
    ...expertDirectoryWiring,
    ...memoryWiring,
    ...workspaceRulesWiring, storefrontDraftWrite: createStorefrontDraftRuntime({ ledgerStore: wave2Runtime.ledger, listWorkspaces: () => foldWorkspaces() }),
    ...reviewWiring,
    ...graphWiring,
    ...inboxWiring,
    ...billingWiring,
    extensions: () => readExtensionsUserLayer(paths),
    credentials: credentialsPort,
    modelRoutes: modelRoutesPort,
    ...sessionWiring,
    ...attachmentWiring,
    ...artifactWiring,
    ...externalLinkWiring,
    ...searchWiring,
    ...matterListWiring,
    ...inboxMessagesWiring,
    ...sideChatWiring,
    ...matterLinkWiring,
    ...editDraftWiring,
    excelDiffLocal: excelDiffWiring.providers.excelDiffLocal, excelDiffConfirm: excelDiffWiring.providers.excelDiffConfirm,
    ...w4Main.providerOptions,
    ...matterAdminWiring,
    ...monitorWiring,
    ...planWiring,
    listFileCandidates: createFileCandidates((endpoint, payload) => host.bridgeCall(endpoint, payload)),
    ...createFileReferenceWiring,
    ...draftWiring,
    createMatter: (request) => matterCustody.createMatter(request),
    modelConfig: () => host.bridgeCall('settings/describe').then(classifySettingsDescribeAnswer, classifySettingsDescribeFailure),
    runtimeEffective: runtimeEffectiveReader(host),
    authority: { policyPath: activePolicyPath, readFileBytes: (path: string) => readFileSync(path), now: () => new Date().toISOString() },
  }
  const businessAvailability = () => rootLifecycle.businessAvailability()
  const callerVerifyPorts = {
    readVerifiedOrigin: (req: Request) => callerGate.resolveVerifiedOrigin(req),
    readActiveSession: () => {
      const session = vault.identitySession()
      return session === null ? null : { sessionRef: session.sessionRef }
    },
    hasReadPolicy: () => readPolicyFor() !== null,
  }

  const waveD97Hooks = createWaveD97MainHooks({ paths, getMainWindow: () => sagePrimaryWindow, isHostActive: () => host.readSnapshot().kind === 'active', getHostWatchdogStatus: () => host.readWatchdogStatus(), onNewTask: () => { void sagePrimaryWindow?.webContents.executeJavaScript("window.dispatchEvent(new CustomEvent('sage:new-task'))").catch(() => {}) }, onPauseAllAutomations: () => { void automationWiring.stop() } })
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url)
    const route = routeSchemeRequest(url)
    if (route.target === 'reject') return Promise.resolve(new Response(null, { status: 404 }))
    if (isSageServicePath(url.pathname)) {
      const callerBinding = verifySageServiceCaller(url, request, framePolicy, callerVerifyPorts)
      const d97Res = await waveD97Hooks.dispatch(request, url, callerBinding); if (d97Res !== null) return d97Res
      const viewState = toSageViewState(host.readSnapshot())
      const providers = createSageAppServiceProviders({
        ...invariantProviderOptions,
        viewState,
        callerBinding,
      })
      if (callerBinding !== null && shouldGateIdentity(url.pathname)) {
        const fresh = await identitySessions.ensureFresh()
        if (fresh.state !== 'fresh') {
          return new Response(JSON.stringify({
            code: fresh.code ?? 'identity-refresh-unavailable',
            stage: 'identity',
            retryable: false,
            correlation: callerBinding.correlation,
          }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
      }
      return wrapStateResponseWithEtag(request, url.pathname, await handleSageServiceRequest(request, { callerBinding, providers, businessAvailability, sessionSendIdempotency }), rootLifecycle.currentRootGeneration())
    }
    const bootSettings = settings.snapshot().families
    setDesktopDocumentAppVersion(app.getVersion())
    return (await applyDesktopDocumentTextScale(serveDesktopDocument(request), request, bootSettings.accessibility.textScale, bootSettings.uiSession)) ?? new Response(null, { status: 404 })
  })

  const readQuitActivity = createReadQuitActivity({ selectedMatterRef, readMatter: (m) => sessionPromptAttempts.readMatter(m), readSessionChannel: (m) => sessionChannel.read({ matterRef: m }) })

  const quitLifecycle = bindMainQuitLifecycle({
    stopInbox: () => inboxPoller.stopAsync(),
    stopAutomation: () => automationWiring.stop(),
    revokeMobileBridge,
    closeOidcLoopback: () => loopback.closeListen(),
    abortSessionStreams: () => sessionUxWiring.abortAllStreams(),
    disposeCompanionBrowser: () => { companionBrowser.dispose(); w4Main.dispose(); waveD97Hooks.dispose() },
    stopHost: () => host.stop(),
    stopHostManaged: () => host.stopWithFacts(12_000),
    closePersistenceStores,
    releaseStartupLock,
    readQuitActivity,
  })
  scheduleHostRestartImpl = quitLifecycle.scheduleHostRestart; drainForUpdateImpl = quitLifecycle.drainForUpdate; startup.dispose()
  const window = createSageWindow(framePolicy)
  bindMainWindowGeometry(window, paths)
  sageWindow = window
  sagePrimaryWindow = window
  await loadTrustedUrl(window, framePolicy, `${SCHEME}://app/index.html`)
  schedulePostBootV8Compaction(5_000); w4Main.activateShortcut()
  attachMainIdleAutoLock({ window, powerMonitor, isEnabled: () => settings.snapshot().families.uiSession.securityIdleLock15m === true, onDispose: (fn) => app.on('will-quit', fn) })
  bindMainWindowResilience({ window, framePolicy, url: `${SCHEME}://app/index.html`, paths, requestRestart: quitLifecycle.requestRecoveryRestart, requestQuit: quitLifecycle.requestRecoveryQuit })
  if (trialScope.mode === 'active') {
    const injectBanner = (): void => {
      void window.webContents.executeJavaScript(TRIAL_BANNER_SCRIPT).then(
        (result: unknown) => {
          process.stdout.write(`sage shell: trial banner ${String(result)}\n`)
        },
        (error: unknown) => {
          process.stderr.write(`sage shell: trial banner injection failed: ${String(error)}\n`)
        },
      )
    }
    window.webContents.on('did-finish-load', injectBanner)
    injectBanner()
  }
  if (process.env.SAGE_DEVTOOLS === '1') window.webContents.openDevTools({ mode: 'detach' })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  storeDeepLinkIntake.bindRuntime({ ledgerStore: wave2Runtime.ledger, focusPrimaryWindow: () => { if (!window.isDestroyed()) { if (window.isMinimized()) window.restore(); window.focus() } }, onAcceptedTrigger: (trigger) => { dispatchStoreAccessPlanDeepLink(() => sagePrimaryWindow, trigger) } })
  dispatchAutomationWakeImpl = (argv) => { automationWiring.dispatchWakeArgv(argv) }
  automationWiring.dispatchWakeArgv(process.argv); storeDeepLinkIntake.acceptArgv(process.argv, 'startup-argv')
}

let sageBootPaths: SagePaths | null = null
let activeHostForShutdown: HostSupervisor | null = null; let startupQuitGuard: ElectronStartupQuitGuard | null = null
let dispatchAutomationWakeImpl: ((argv: readonly string[]) => void) | null = null
const storeDeepLinkIntake = createStoreDeepLinkIntake({ isPackaged: app.isPackaged, registerDefaultProtocolClient: (scheme) => app.setAsDefaultProtocolClient(scheme) })
app.on('open-url', (event, rawUrl) => { event.preventDefault(); storeDeepLinkIntake.acceptUrl(rawUrl, 'open-url') })
async function bootstrap(): Promise<void> {
  const buildMetadataPath = join(process.resourcesPath, 'sage-build.json')
  const trialScope = resolveTrialScope({
    isPackaged: app.isPackaged,
    env: process.env,
    artifactTrialBuild: readArtifactTrialBuild(buildMetadataPath),
  })
  if (trialScope.mode === 'refused') {
    process.stderr.write(
      `sage shell: refusing to start — ${TRIAL_MODE_ENV}=1 is not accepted by a production build\n`,
    )
    app.exit(2)
    return
  }
  const root = resolveRequestedSageRoot(process.argv, process.env.SAGE_ROOT)
  const paths = resolveSagePaths({ home: homedir(), platform: process.platform, ...(root === undefined ? {} : { root }) })
  const trialRootDecision = decideTrialRoot({
    trialActive: trialScope.mode === 'active',
    isPackaged: app.isPackaged,
    ...readTrialRootFacts(paths),
  })
  if (trialRootDecision.state === 'refused') {
    process.stderr.write(`sage shell: refusing to start — ${trialRootDecision.reason}\n`)
    app.exit(2)
    return
  }
  configurePreLockElectronPaths(paths)
  // Keep Chromium renderer V8 semi-space compact and disable idle ~45 MB spare renderer.
  app.commandLine.appendSwitch('js-flags', '--max-semi-space-size=4')
  app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess')
  assertDesktopBundleAvailable()
  if (app.isPackaged && !app.requestSingleInstanceLock()) {
    process.stdout.write('sage shell: second instance refused\n')
    app.exit(0)
    return
  }
  // BUG-1.6e: acquire exclusive root lock BEFORE any disk-mutating boot step (boot attempts,
  // profile reconcile, trial provisioning, generation pairing).
  prepareSageRootForLockSync(paths)
  const rootLock = acquireStartupLock(paths.root); if (rootLock.state === 'refused') return refuseDuplicateRootLaunch(rootLock, paths)
  const startup = installElectronStartupQuitGuard(() => activeHostForShutdown); startupQuitGuard = startup
  const rootAdmitted = await enforceElectronStartupRootGate(paths, trialScope.mode === 'active'); if (startup.isQuitRequested()) return
  if (!rootAdmitted) return; ensureSageDirectoriesSync(paths); configureElectronPaths(paths)
  const schemaMigration = runStartupSchemaMigration(paths); if (schemaMigration.state === 'refused-invalid-seal' || schemaMigration.state === 'rolled-back' || schemaMigration.state === 'migrated') writeMainBootLog(`schema migration: ${schemaMigration.state}`)
  sageBootPaths = paths; recordBootAttempt(paths)
  initMainObservability(paths); storeDeepLinkIntake.registerOsProtocolClient()
  app.on('second-instance', (_event, commandLine) => {
    dispatchAutomationWakeImpl?.(commandLine); storeDeepLinkIntake.acceptArgv(commandLine, 'second-instance')
    const primary = sagePrimaryWindow
    if (primary === null || primary.isDestroyed()) return
    if (primary.isMinimized()) primary.restore()
    primary.focus()
  })
  const profileTemplateRoot = join(process.resourcesPath, 'sage-profile-template')
  if (app.isPackaged) {
    const reconciled = await reconcileProfileState({ paths, templateRoot: profileTemplateRoot }); if (startup.isQuitRequested()) return
    process.stdout.write(`sage shell: profile reconcile ${reconciled.state}\n`)
  }
  if (app.isPackaged && !existsSync(paths.activeProfileFile)) {
    assertBundledProfileAdmissibleSync(paths)
  }
  if (trialScope.mode === 'active') {
    claimAndProvisionTrialRootSync(paths, new Date())
  }
  // Wave F1: Enable A08f deterministic commerce operators & knowledge recall in Trial mode as well.
  ensureRuntimeCapabilitiesPatchInitializedSync(paths)
  await reconcileGenerationPairingAtBoot({
    paths,
    templateRoot: profileTemplateRoot,
    packaged: app.isPackaged,
    write: (line) => { process.stdout.write(line) },
  }); if (startup.isQuitRequested()) return
  await app.whenReady(); if (startup.isQuitRequested()) return
  await main(paths, trialScope, startup)
}

void bootstrap().catch(async (error: unknown) => {
  if (startupQuitGuard?.isQuitRequested() === true) return
  const startupGuard = startupQuitGuard; startupGuard?.dispose()
  const bootStop = await handleBootFailureShutdown({ host: activeHostForShutdown, releaseLock: releaseStartupLock, ...(startupGuard === null ? {} : { stopOwners: startupGuard.drainOwners, closePersistence: startupGuard.closePersistence }) })
  await surfaceStartupFailure(error, {
    writeLog: writeMainBootLog,
    whenReady: () => app.whenReady(),
    showMessageBox: (options) => dialog.showMessageBox(options),
    revealDataRoot: revealSageDataRoot,
    canOfferSafeMode: () => bootStop.state === 'released' && sageBootPaths !== null && canOfferSafeMode(sageBootPaths),
    enterSafeMode: async () => { if (bootStop.state !== 'released') { app.exit(1); return } if (sageBootPaths !== null) await activateSafeModeFallback(sageBootPaths); app.relaunch(); app.exit(0) },
    exit: (code) => { app.exit(code) },
  })
})
