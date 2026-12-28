import type { CloudCommerceRequest } from '../appservice/cloud-commerce-contracts.js'
import type { ExcelDiffConfirmPortRequest, StorefrontDraftOutcome, StorefrontDraftRequest } from '../appservice/contracts.js'
/** The single options contract for every provider the app-service assembly wires.
 *  Lifted out of app-service.ts under the ADR-0426 2000-line ceiling: the runner bodies and
 *  their admission contracts stay pinned in the assembly module; the options surface they read
 *  lives here. Consumers keep importing from app-service.js, which re-exports this type. */
import type { AcceptanceDecideOutcome, AcceptanceDecisionRequest, AcceptanceStatus, ActiveMatterSelectionOutcome, ActiveMatterSelectionRequest, AppUpdaterActionOutcome, AppUpdaterActionRequest, ApprovalAnswerOutcome, ApprovalCardView, ApprovalGrantRevokeOutcome, ApprovalGrantRevokeRequest, ApprovalGrantScope, ApprovalStatus, ApprovalWithdrawOutcome, ArtifactAllListResult, ArtifactCloseOutcome, ArtifactDiff, ArtifactExportResult, ArtifactFullscreenOutcome, ArtifactObserveOutcome, ArtifactOpenOutcome, ArtifactStatus, ArtifactVersionList, ArtifactWindowOutcome, AttachmentAdoptOutcome, AttachmentAdoptRequest, AttachmentControlOutcome, AttachmentPickOutcome, AttachmentStatus, AttachmentThumbnail, AttachmentUploadOutcome, AttentionSummaryView, AutomationStatus, AutomationWriteOutcome, AutomationWriteRequest, CompanionBrowserOutcome, CompanionBrowserRequest, DomainStatus, DomainTicketWriteOutcome, DomainTicketWriteRequest, BillingWriteRequest, CallerBinding, ClarificationAnswerOutcome, ClarificationStatus, CollaborationWriteRequest, CredentialOutcome, DiagnosticBundle, DiagnosticsOpenCrashDumpsOutcome, DraftCallerScope, DraftConversionRequest, DraftStatus, EditDraftCreatePreparation, EditDraftDiffOutcome, EditDraftPrepareWritebackOutcome, EditDraftStatus, EditDraftUpdateOutcome, EditDraftWritebackOutcome, ExcelDiffConfirmOutcome, ExcelDiffLocalOutcome, ExcelDiffLocalRequest, ExpertDirectoryWriteRequest, ExtensionsRuntimeState, ExtensionsStoreStatus, ExternalLinkOutcome, FeedbackReceiptView, FeedbackStatus, FileCandidateStatus, FileReferenceOutcome, FileReferenceRecord, FileReferenceUse, GraphWriteRequest, InboxChannelWriteRequest, InboxMessageWriteRequest, ImportSourcePickOutcome, InputSelectionKind, InputSelectionOutcome, InputSelectionsStatus, JobOutputOutcome, JobsStatus, KickoffPlanOutcome, KnowledgeBaseCreateRequest, KnowledgeBaseDetail, LocalTokenLimitStatus, MatterAdminOutcome, MatterAdminStatus, MatterBatchResult, MatterLinkState, MatterListState, MatterRenameResult, MemoryWriteRequest, ModelConfigOutcome, ModelConfigStatus, ModelQueueStatus, NotificationStatus, NotificationWriteOutcome, NotificationWriteRequest, OnboardingGateStatus, PlanModeSwitchReceipt, PlanOutcome, PlanStepExecuteOutcome, PlanStepOutcome, PlansStatus, PlaybookListStatus, PlaybookOutcome, PlaybookRunRecord, PreferencesStatus, QueueItemOutcome, ReadoutProvider, ReviewStatus, ReviewWriteRequest, RunLogOutcome, RunMonitorView, RuntimeCapabilitiesStatus, ScheduleCatalogStatus, ScheduleWriteOutcome, SearchOutcome, SessionAnchorListOutcome, SessionAnchorLocateOutcome, SessionAnchorsStatus, SessionAttemptStatus, SessionChannelStatus, SessionControlOutcome, SessionEditResendOutcome, SessionEditSaveOutcome, SessionEditVerifyOutcome, SessionEditsStatus, SessionHistoryStatus, SessionMessageFlagOutcome, SessionMessageFlagsStatus, SessionPlanModeStatus, SessionRunDetailOutcome, SessionRunListOutcome, SessionSendOutcome, SessionSuggestionsOutcome, SessionSuggestionsRequest, SettingsLeaf, SettingsStatus, SettingsWriteRequest, SideChatCreateOutcome, SkillSourcePickOutcome, SideChatReadOutcome, SideChatReturnOutcome, SideChatSendOutcome, SideChatsStatus, TerminalReadOutcome, TerminalStatus, ToolResultsStatus, WorkspaceAdoptOutcome, WorkspaceAdoptRequest, WorkspaceListStatus, WorkspaceMutationOutcome, WorkspaceMutationRequest, WorkspacePickOutcome, WorkspaceRuleWriteRequest } from '../appservice/contracts.js'
import type { ActionConfirmationsWiring } from '../appservice/action-confirmations.js'
import type { ActiveMatterContext } from './matter/active-matter-context.js'
import type { BillingRead, BillingWriteOutcome } from './commerce/billing-store.js'
import type { CollaborationWriteOutcome } from './app-service-verdicts.js'
import type { CommandPipelinePorts, SageDispatchIntent } from '../appservice/command-contracts.js'
import type { CompatibilityMatrixPublicationLoad, RequirementBundleLoad } from './runtime/publication-bundle.js'
import type { SessionRenameOutcome } from './session/session-channel.js'
import type { SagePaths } from '../profile/paths.js'
import type { CustomExpertRecord, ExpertDirectoryWriteOutcome, ExpertTeamRecord } from './extensions/expert-directory-store.js'
import type { FramePolicyState } from './shell/frame-policy.js'
import type { GraphWriteOutcome, KnowledgeGraphProjection } from './knowledge/graph-store.js'
import type { InboxChannelRecord, InboxChannelWriteOutcome } from './inbox/inbox-channel-store.js'
import type { InboxMessageRead, InboxMessageWriteOutcome } from './inbox/inbox-message-store.js'
import type { KnowledgeBaseCreate } from './knowledge/knowledge-store.js'
import type { MatterLinkAdmissionPorts } from './matter/matter-link-admission.js'
import type { McpProbeRequest, McpSaveRequest, McpServersStatus, McpWriteOutcome } from './extensions/mcp.js'
import type { MemoryItemRecord, MemorySettingsRecord, MemoryWriteOutcome } from './memory/memory-store.js'
import type { OidcAdapter } from './authority/oidc-adapter.js'
import type { RootEligibility } from '../base/root-eligibility.js'
import type { PluginCatalogRead } from './extensions/plugin-catalog.js'
import type { PluginInstallStatus, PluginInstallWriteOutcome } from './extensions/plugin-install.js'
import type { ProjectionReadOperation } from '../appservice/projection-read-admission.js'
import type { RegistrySnapshotPort, RuntimeInventoryProvider } from './runtime/runtime-inventory-provider.js'
import type { ReviewFindingRecord, ReviewReportRecord, ReviewWriteOutcome } from './matter/review-store.js'
import type { RuntimeEffectiveObservation } from '../protocol.js'
import type { RuntimeInventoryObservation } from './session/session-prompt-compatibility.js'
import type { RuntimeInventoryReadinessPort } from './runtime/runtime-inventory-readiness.js'
import type { SageMatterViewState } from '../product/view-state.js'
import type { SageViewState } from '../product/contracts.js'
import type { SessionPromptAttemptStorePort } from './session/session-prompt-attempt-store.js'
import type { SessionSendReconcile } from './session/session-send-reconcile.js'
import type { SessionSendState } from './session/session-prompt-dispatch.js'
import type { StrictRehydratePort } from './matter/matter-rehydrate-port.js'
import type { TokenVault } from './authority/token-vault.js'
import type { WorkspaceRuleRecord, WorkspaceRuleWriteOutcome } from './workspace/workspace-rules-store.js'

/** QDR.P07: what the collaboration store port hands back.
 *
 *  `receipt` is the store's own read-back (id + resulting status + stamp) — the admitted value
 *  the kernel validates. `rejected` is a determinate domain refusal (e.g. `invalid-transition`);
 *  it travels as a written value too, so the kernel's freshness re-check still runs and the route
 *  can answer with the domain code instead of collapsing every failure into store-unavailable. */
export interface SageAppServiceOptions {
  readonly commerceVaultAvailable?: () => boolean
  readonly commerceStoresLocal?: (request: import('../appservice/contracts.js').CommerceStoresRequest) => import('../appservice/contracts.js').CommerceStoresOutcome
  readonly matterIntakeScanLocal?: () => import('../appservice/contracts.js').MatterIntakeScanOutcome
  readonly matterIntakePrepare?: (request: import('../appservice/contracts.js').MatterIntakeWriteRequest, scope: import('../appservice/projection-read-admission.js').ProjectionReadScope) => (() => import('../appservice/contracts.js').MatterIntakeWriteOutcome) | { readonly state: 'refused'; readonly code: string }

  readonly viewState: SageViewState
  readonly cloudCommerceRead?: (request: CloudCommerceRequest) => Promise<Response>
  readonly cloudCommerceAction?: (action: import('../appservice/cloud-commerce-contracts.js').CloudCommerceAction) => Promise<Response>
  readonly vault: TokenVault
  readonly adapter: OidcAdapter
  readonly hydratedFromDisk?: boolean
  /** ADR-0371: build-scoped trial identity fact exposed through the device bootstrap DTO. */
  readonly trialActive?: boolean
  readonly provisionTrialRoot?: (now: Date) => void
  /** AUTH-02A: request-local caller and main-owned active context. Neither may be reconstructed
   * from renderer fields, draft recency, Host state, or an earlier request. */
  readonly callerBinding?: CallerBinding | null
  readonly activeMatterContext?: ActiveMatterContext
  readonly framePolicySnapshot?: () => FramePolicyState
  /** BR-71/78: one device-level end path for sign-out and identity loss; main wires it
   *  to the device-auth facade so a later business gate cannot outlive the session. */
  readonly onSessionEnded?: (reason: 'sign-out' | 'identity-lost') => void
  /** Wave S2-Desktop (ADR-0705): best-effort cloud token self-revocation (`POST /api/desktop/token/revoke`) on sign-out. */
  readonly revokeCloudToken?: (accessToken: string, reason?: string) => Promise<void>
  /** BR-71: a completed device-level sign-in re-arms business availability. */
  readonly onSessionStarted?: () => void
  /** SANBAO-02: clears in-memory pending/resident commerce state during logout/switch residue purge. */
  readonly clearSessionMemory?: () => boolean
  /** BR-72: root eligibility + access-generation gate shared across projection reads and SSE. */
  readonly rootEligibility?: RootEligibility
  /** CTX-01B: the only path that may replace the active matter tuple. */
  readonly selectActiveMatter?: (request: ActiveMatterSelectionRequest) => Promise<ActiveMatterSelectionOutcome>
  /** READ-01A: authentication is not read authority. This independent provider must bind one
   * current session + matter + operation to an actor scope before any store or Host read. */
  readonly authorizeProjectionRead?: (request: {
    readonly sessionRef: string
    readonly matterId: string
    readonly operation: ProjectionReadOperation
  }) =>
    | { readonly state: 'allowed'; readonly actorScopeRef: string; readonly decisionRef: string }
    | { readonly state: 'denied' }
    | undefined
    | Promise<
      | { readonly state: 'allowed'; readonly actorScopeRef: string; readonly decisionRef: string }
      | { readonly state: 'denied' }
      | undefined
    >
  readonly fixtureProjection?: () => SageMatterViewState
  /** A3: the main-owned identity freshness gate. Absent keeps the pre-A3 behavior exactly. */
  readonly identityFreshness?: () => Promise<{ readonly state: 'fresh' } | { readonly state: 'signed-out', readonly code: string | null }>
  /** A3: the sticky non-secret failure notice exposed by the local bootstrap projection. */
  readonly identityFailure?: () => 'identity-refresh-unavailable' | 'identity-refresh-rejected' | null
  /** WT-02C.2E.2: main-owned runtime inventory provider; the seam exists ahead of its
   * C2E.2 resolver consumer and carries no behavior change for current routes. */
  readonly runtimeInventory?: Pick<RuntimeInventoryProvider, 'read'>
  /** WT-02D.2A authorization wiring; absent keeps every command port fail closed. */
  readonly authority?: {
    readonly policyPath: string
    readonly readFileBytes: (absolutePath: string) => Buffer
    readonly now: () => string
  }
  /** T05-mid (ADR-0282): the startup-loaded, kernel-sealed C2.2T requirement bundle. Absent
   *  keeps the target step absent exactly as before; a failed load keeps it present but
   *  unavailable-first. Wired on its own switch so the two steps stay independently observable. */
  readonly requirementBundle?: RequirementBundleLoad
  /** T05-mid step 6 (ADR-0284): the shipped matrix/revocation publication plus the main-owned
   *  observation and store-validated revision surfaces. All must exist for the real
   *  compatibility step; otherwise it stays absent (fail closed, same as before). */
  readonly compatibilityPublication?: CompatibilityMatrixPublicationLoad
  /** T19 (ADR-0490): the Sage path layout the generation-local overlay load resolves
   *  receipts through. The overlay is consulted only after the shipped matrix answers
   *  `matrix-pair-not-found`; absent keeps the shipped-only path unchanged. */
  readonly sagePaths?: SagePaths
  readonly runtimeInventoryObservation?: () => RuntimeInventoryObservation | undefined
  /** WT-02D: the main-owned readiness of the single inventory read. Consumers read a
   *  synchronous snapshot, so a scan still running is answerable by name instead of looking
   *  like "no observation". Absent keeps the compatibility step absent (fail closed). */
  readonly runtimeInventoryReadiness?: RuntimeInventoryReadinessPort
  readonly revisionDigest?: (matterId: string, revisionId: string) => string | undefined
  /** T05-mid step 7 (ADR-0286): the main-owned registry provider — the same published snapshot
   *  instance the runtime inventory observed. Absent keeps the registry step absent (fail closed). */
  readonly capabilityRegistry?: RegistrySnapshotPort
  /** T05-mid step 9 (ADR-0288): the persist step's store handle over the matter event store.
   *  Absent keeps the persistence step absent (fail closed). */
  readonly sessionPromptAttempts?: SessionPromptAttemptStorePort
  /** ADR-0296: the persist step's closure baseline read (the session fold's turn-end edge,
   *  observed before the attempt is recorded). Absent keeps the persistence step absent. */
  readonly readObservedTurnEndEdge?: (matterRef: string) => Promise<string | null | undefined>
  /** The channel's current idle/queue facts, read again before an attempt and before dispatch. */
  readonly readSendState?: (matterRef: string) => Promise<SessionSendState | undefined>
  /** ADR-0293 (alternative C): the send-path reconcile fallback for a stuck active attempt.
   *  Absent keeps the send path without the self-heal (the observer runner still owns closure). */
  readonly sessionSendReconcile?: SessionSendReconcile
  /** ADR-0297: the read-only attempt-status entry (main-owned matter + fold reads); absent keeps
   *  the route's honest unavailable. */
  readonly sessionAttemptStatus?: () => Promise<SessionAttemptStatus>
  /** ADR-0298: the live session stream (SSE) builder; absent keeps the route honest. */
  readonly sessionStream?: () => Promise<Response>
  /** CUX-14: model-generated follow-up suggestions per completed turn. */
  readonly sessionSuggestions?: (request: SessionSuggestionsRequest) => Promise<SessionSuggestionsOutcome>
  /** Ticket 030: main-owned read of the live runtime roster (the same observation the inventory
   *  provider uses); absent keeps the capability surface at 未核验 rather than inventing rows. */
  readonly runtimeEffective?: () => RuntimeEffectiveObservation | undefined
  /** Step-3 wiring over the Sage-owned matter store; absent keeps step 3 fail closed (steps 4-10
   *  stay fail closed either way — this port only replaces "no provider" with a real read). */
  readonly matterRehydrate?: StrictRehydratePort
  /** Ticket 017: main-owned classified read of the base settings document (via the read-only
   *  bridge). Absent keeps the model view unread instead of showing an empty configuration. */
  /** A17: per-route telemetry aggregate merged into the model-config status. */
  readonly routeMetricsRead?: () => import('../appservice/contracts.js').RouteMetricsView | null
  /** NA-01: per-expert/preset telemetry aggregate merged into the model-config status. */
  readonly agentPresetMetricsRead?: () => import('../appservice/contracts.js').AgentPresetMetricsView | null
  /** A11: the global tool catalog read over the bridge; absent keeps the state slot's denial. */
  readonly toolsCatalog?: () => import('../appservice/contracts.js').ToolsCatalogStatus | Promise<import('../appservice/contracts.js').ToolsCatalogStatus>
  /** A17 ①: the per-preset routing rules. */
  readonly routingRead?: () => { readonly state: 'read', readonly rules: readonly unknown[] } | { readonly state: 'unavailable' }
  readonly modelConfig?: () => ModelConfigStatus | Promise<ModelConfigStatus>
  /** WSX-06 (ADR-0587 D2): main-owned read-only workspace pick + candidateToken ledger. */
  readonly pickWorkspace?: () => Promise<WorkspacePickOutcome>
  /** Ticket 010: main-owned adoption (pick + create over the bridge); absent reports it unwired. */
  readonly adoptWorkspace?: (request?: WorkspaceAdoptRequest) => Promise<WorkspaceAdoptOutcome>
  /** Ticket 012: main-owned folded workspace list; absent reports it unread. */
  readonly workspaceList?: () => Promise<WorkspaceListStatus>
  /** Ticket 012 (write half): main-owned workspace mutations; absent refuses with its own code. */
  readonly mutateWorkspace?: (request: WorkspaceMutationRequest) => Promise<WorkspaceMutationOutcome>
  /** Ticket 013: main-owned file candidates / references / use; absent refuses with its own code. */
  readonly listFileCandidates?: (request: { readonly workspaceRoot: string, readonly path: string, readonly includeDirectories?: boolean }) => Promise<FileCandidateStatus>
  readonly createFileReference?: (request: { readonly workspaceRoot: string, readonly path: string }) => Promise<FileReferenceOutcome>
  readonly useFileReference?: (request: { readonly referenceId: string, readonly offset?: number, readonly limit?: number }) => Promise<FileReferenceUse>
  readonly fileReferences?: () => readonly FileReferenceRecord[]
  /** ADR-0403: main-owned artifact scope for the opaque resolver. The artifact id is only a clue;
   *  the record's own matter and workspace must match the fresh scope, exactly like
   *  file-reference and edit-draft. Before this, `artifacts.open` could never pass candidate-match
   *  (S13/A05 could not even reach their failure state) and preview was dead for every card. */
  readonly artifactScope?: (artifactId: string) => { readonly matterRef: string, readonly workspaceRoot: string } | undefined
  /** ADR-0422: main-owned scope of the currently failed artifact preview (`lastFailed`).
   *  `/.sage/artifacts/retry` takes `{}` and re-opens `lastFailed` at its exact failed version;
   *  this resolver binds that private selection to `scope.matterRef` and `scope.trustedWorkspaceRoot`
   *  without delegating to `artifactScope(artifactId)` (whose card version may have advanced). */
  readonly currentArtifactScope?: () => { readonly artifactId: string, readonly matterRef: string, readonly workspaceRoot: string } | undefined
  /** Ticket 026: main-owned read of the four rear read-only families; absent shows the
   *  unavailable-first fallback rather than empty rows. */
  readonly readout?: ReadoutProvider
  /** Ticket 002: the device's drafts (locked/unlocked included) and the confirm path's two halves. */
  readonly draftList?: () => DraftStatus
  readonly draftCreate?: (request: { readonly rawInput: string }) => DraftStatus | undefined
  readonly draftUpdate?: SageAppServiceOptionsDraftUpdate
  readonly draftPrepareConversion?: (request: { readonly draftId: string }) =>
    { readonly state: 'locked' | 'missing' | 'incomplete' | 'already-converted' | 'attempt-pending' | 'attempt-dispatching' | 'attempt-unknown' }
    | { readonly state: 'unreadable', readonly code: string }
    | { readonly state: 'ready', readonly request: DraftConversionRequest }
  /** Figma kickoff 规划卡：草稿目标读取 + 一次性工具会话规划器（external-write）。 */
  readonly draftKickoffGoal?: (request: { readonly draftId: string }) =>
    | { readonly state: 'read', readonly goal: string }
    | { readonly state: 'missing' }
    | { readonly state: 'unavailable', readonly code: string }
  readonly kickoffPlanner?: { readonly plan: (goal: string) => Promise<KickoffPlanOutcome> }
  readonly draftCommitConversion?: (request: { readonly draftId: string, readonly matterRef: string }) => void
  readonly draftSettleAttempt?: (request: { readonly draftId: string, readonly correlation: string, readonly matterRef: string }) => boolean
  /** Ticket 005: the session channel read + send halves. */
  readonly sessionChannel?: () => Promise<SessionChannelStatus>
  readonly sessionSend?: (request: { readonly matterRef: string, readonly workspaceRoot: string, readonly text: string, readonly mode?: 'queue' | 'steer', readonly agentPreset?: string, readonly knowledgeSelection?: import('../domain/evo-contracts.js').KnowledgeSelectionIntent, readonly excludeMemoryForTurn?: boolean }) => Promise<SessionSendOutcome>
  /** Ticket 046: the eleven leaf rows. */
  readonly settingsLeaves?: () => readonly SettingsLeaf[]
  /** B03 (ADR-0526): the runtime-capabilities state-poll read; absent answers the named
   *  `runtime-capabilities-unavailable` slot. */
  readonly runtimeCapabilities?: () => RuntimeCapabilitiesStatus
  /** Ticket 020: the device preferences read + save halves. */
  readonly preferences?: () => PreferencesStatus
  readonly preferencesSave?: (request: Partial<PreferencesStatus['requested']>) => PreferencesStatus | undefined
  /** ADR-0441 / B6 + E2E-12: Playbook read halves and the four write ports. */
  readonly playbooks?: () => PlaybookListStatus
  readonly playbookRuns?: () => readonly PlaybookRunRecord[]
  readonly playbookSave?: (request: unknown) => PlaybookOutcome
  readonly playbookUpdate?: (request: unknown) => PlaybookOutcome
  readonly playbookDelete?: (request: unknown) => PlaybookOutcome
  readonly playbookRun?: (request: unknown) => PlaybookOutcome | Promise<PlaybookOutcome>
  /** The local settings store halves behind `/.sage/settings`. */
  readonly settings?: () => SettingsStatus
  readonly settingsSave?: (request: SettingsWriteRequest) => Promise<SettingsStatus | undefined> | SettingsStatus | undefined
  /** NA-03: local device token limits & current consumption / exceed status. */
  readonly localTokenLimits?: () => LocalTokenLimitStatus
  /** T12: the local knowledge-base create port; absent keeps the named store denial. */
  readonly knowledgeCreate?: (request: KnowledgeBaseCreateRequest) => KnowledgeBaseCreate | Promise<KnowledgeBaseCreate | undefined> | undefined
  /** R8: the knowledge detail port (one named base + its entries); absent keeps the same denial. */
  readonly knowledgeRead?: (request: { readonly baseId: string }) => KnowledgeBaseDetail | undefined
  /** A07 / E2E-12: explicit on-demand repoWiki generator port. */
  readonly repoWikiGenerate?: (request: import('../appservice/contracts.js').RepoWikiGenerateRequest) => Promise<import('../appservice/contracts.js').RepoWikiGenerateOutcome> | import('../appservice/contracts.js').RepoWikiGenerateOutcome
  /** BR-65: main-owned source picks for document-import and skill bundles. */
  readonly importSourcePick?: () => Promise<ImportSourcePickOutcome>
  readonly skillSourcePick?: () => Promise<SkillSourcePickOutcome>
  /** R5: the acceptance read half (the state slot) and the one decision write. */
  readonly acceptance?: () => AcceptanceStatus
  readonly acceptanceDecide?: (request: AcceptanceDecisionRequest) => AcceptanceDecideOutcome
  /** R10: the notification read half (the state slot) and the one write port. */
  readonly notifications?: () => NotificationStatus
  readonly notificationWrite?: (request: NotificationWriteRequest) => NotificationWriteOutcome
  /** R11: the automation read half (the state slot) and the one write port. */
  readonly automation?: () => AutomationStatus
  readonly automationWrite?: (request: AutomationWriteRequest) => Promise<AutomationWriteOutcome> | AutomationWriteOutcome
  /** T9: the domain read half (tickets + armed Sources ride the state slot) and the
   *  decide write. Decide awaits dispatch, so the port is async end to end. */
  readonly domain?: () => DomainStatus
  readonly domainDecide?: (request: DomainTicketWriteRequest) => Promise<DomainTicketWriteOutcome>
  /** R12: the exportable diagnostics bundle (versions, platform, check tri-states only). */
  readonly diagnosticsExport?: () => DiagnosticBundle | undefined
  /** NA-06: reveal the main-owned crash-dumps directory in the OS file manager. */
  readonly diagnosticsOpenCrashDumps?: () => Promise<DiagnosticsOpenCrashDumpsOutcome>
  /** CUX-15 (B5): cross-matter attention summary across pending approvals, clarifications and failures. */
  readonly attentionRead?: () => Promise<AttentionSummaryView | undefined> | AttentionSummaryView | undefined
  /** R13: artifact version history and the two-version diff over the one observed version. */
  readonly artifactVersions?: (request: { readonly artifactId?: string }) => ArtifactVersionList | undefined
  readonly artifactDiff?: (request: { readonly artifactId: string, readonly fromVersion: string, readonly toVersion: string }) => ArtifactDiff | undefined
  readonly artifactExport?: (request: { readonly artifactId: string }) => ArtifactExportResult | undefined
  readonly artifactListAll?: () => ArtifactAllListResult | undefined
  /** QDR.P07: the collaboration write port (project / issue create + status move). Absent keeps the
   *  named store denial. A domain refusal is returned as `{state:'rejected'}` so the route can
   *  answer with its own code — never collapsed into the store-unavailable path. */
  readonly collaborationWrite?: (request: CollaborationWriteRequest) => CollaborationWriteOutcome | undefined
  /** P04: the local extensions store read behind `/.sage/extensions`. */
  readonly extensions?: () => ExtensionsStoreStatus
  /** T16 (ADR-0477): the host pluginManager inventory fold — the only runtime evidence the
   *  preinstalled market cards may cite. Absent keeps `runtime.state: 'unavailable'`. */
  readonly pluginInventory?: () => Promise<ExtensionsRuntimeState>
  /** T16 (ADR-0477): the main-owned community catalog reader behind
   *  `/.sage/extensions/catalog`. Absent keeps the route's named denial. */
  readonly pluginCatalog?: (request: { readonly query: string, readonly limit: number }) => Promise<PluginCatalogRead>
  /** T17 (ADR-0486): the generational plugin-install store — POST submits one ledger entry
   *  plus its mount row and runs a new-generation transaction; GET folds the current job
   *  with ledger state and active-generation proof. Absent keeps the named denial. */
  readonly pluginInstall?: (request: import('../appservice/contracts.js').PluginInstallLegacyRequest) => Promise<PluginInstallWriteOutcome>
  readonly pluginInstallStatus?: () => Promise<PluginInstallStatus>
  /** Wave M3 (ADR-0533): unified multi-source market controller for v2 catalog & two-phase preview/confirm. */
  readonly marketController?: ReturnType<typeof import('./market/market-controller.js').createMarketController>
  /** Ticket T6 + MKB-05/06: the MCP server layer — patch rows merged with live tool registry,
   *  plus save/delete/probe/restart-host writes. */
  readonly mcpCatalog?: () => Promise<McpServersStatus>
  readonly mcpSave?: (request: McpSaveRequest) => Promise<McpWriteOutcome>
  readonly mcpDelete?: (id: string, options?: { readonly clearCredentials?: boolean }) => Promise<McpWriteOutcome>
  readonly mcpProbe?: (request: McpProbeRequest) => Promise<McpWriteOutcome>
  readonly mcpSmokeCheck?: (request: Extract<import('../appservice/contracts.js').McpRouteWriteRequest, { readonly action: 'smoke-check' }>) => Promise<McpWriteOutcome>
  readonly mcpRestartHost?: (request: { readonly force: boolean }) => Promise<McpWriteOutcome>
  readonly mcpOAuth?: (request: Extract<import('../appservice/contracts.js').McpRouteWriteRequest, { readonly action: 'oauth-start' | 'oauth-refresh' | 'oauth-revoke' }>) => Promise<McpWriteOutcome>
  readonly mcpConnectorRegistry?: (request: Extract<import('../appservice/contracts.js').McpRouteWriteRequest, { readonly action: 'connector-export' | 'connector-discover' | 'connector-revoke' }>) => Promise<McpWriteOutcome>
  /** Figma expert directory: custom experts + user teams under the data root. Absent keeps the
   *  named store denial. Same local-system family as the collaboration write — device-local
   *  catalogue data that binds no matter, session or external system. */
  readonly expertDirectoryRead?: () => {
    readonly experts: readonly CustomExpertRecord[]
    readonly teams: readonly ExpertTeamRecord[]
    readonly capturedAt: string
  } | undefined
  readonly expertDirectoryWrite?: (request: ExpertDirectoryWriteRequest) => ExpertDirectoryWriteOutcome | undefined
  /** Figma memory domain (S070): personal memory items + auto-memory settings under the data
   *  root. Same local-system family — device-local personal data that binds no matter,
   *  session or external system. */
  readonly memoryStoreRead?: () => {
    readonly items: readonly MemoryItemRecord[]
    readonly settings: MemorySettingsRecord
    /** A16: the proposal ledger, or null when its file is unreadable. */
    readonly proposals: readonly import('../appservice/contracts.js').MemoryProposalView[] | null
    /** A19: auto-distilled memory candidates awaiting human confirmation. */
    readonly candidates?: readonly import('./memory/memory-candidates.js').MemoryCandidateRecord[] | null
    readonly capturedAt: string
  } | undefined
  readonly memoryStoreWrite?: (request: MemoryWriteRequest) => MemoryWriteOutcome | undefined
  /** Figma workspace-rules domain (帧 17): workspace-scoped convention rules with
   *  append-only version history. Same local-system family — device-local ledger
   *  keyed by workspaceRef, never a workspace file write. */
  readonly workspaceRulesStoreRead?: () => {
    readonly rules: readonly WorkspaceRuleRecord[]
    readonly capturedAt: string
  } | undefined
  readonly workspaceRulesStoreWrite?: (request: WorkspaceRuleWriteRequest) => WorkspaceRuleWriteOutcome | undefined
  /** T6-5 (W3): workspace storefront draft preview + publish port. */
  readonly storefrontDraftWrite?: (request: StorefrontDraftRequest) => Promise<StorefrontDraftOutcome> | StorefrontDraftOutcome
  /** Figma review domain (S023): review reports + findings under matters/. Same
   *  local-system family — device-local review ledger bound to a matter reference,
   *  never a runtime grant. */
  readonly reviewStoreRead?: () => {
    readonly reports: readonly ReviewReportRecord[]
    readonly findings: readonly ReviewFindingRecord[]
    readonly capturedAt: string
  } | undefined
  readonly reviewStoreWrite?: (request: ReviewWriteRequest) => ReviewWriteOutcome | undefined
  /** Figma knowledge-graph domain (S042, DB-9): business entity/edge stores plus the
   *  merged read projection (expert nodes + computed collaboration edges). Same
   *  local-system family — device-local graph, never a runtime grant. */
  readonly knowledgeGraphRead?: () => KnowledgeGraphProjection | { readonly state: 'unavailable' }
  readonly knowledgeGraphWrite?: (request: GraphWriteRequest) => GraphWriteOutcome | undefined
  /** Figma inbox-channel domain (S051/S052): device-local channel configuration. Same
   *  local-system family — the store needs the data root, which only main holds. */
  readonly inboxChannelsStoreRead?: () => { readonly channels: readonly InboxChannelRecord[], readonly capturedAt: string } | undefined
  readonly inboxChannelsStoreWrite?: (request: InboxChannelWriteRequest) => InboxChannelWriteOutcome | undefined
  /** Figma inbox-message domain (S047–S053): the inbound message ledger. Same
   *  local-system family — deps (knownChannel/knownMatter) are bound by main where the
   *  sibling stores live. */
  readonly inboxMessagesStoreRead?: () => InboxMessageRead | undefined
  readonly inboxMessagesStoreWrite?: (request: InboxMessageWriteRequest) => InboxMessageWriteOutcome | undefined | Promise<InboxMessageWriteOutcome | undefined>
  /** Figma billing domain (S064/S066): device-local estimate records + price book.
   *  Same local-system family — aggregation reads the domain ledgers under the
   *  data root, which only main holds. */
  readonly billingStoreRead?: () => BillingRead | undefined
  readonly billingStoreWrite?: (request: BillingWriteRequest) => BillingWriteOutcome | undefined
  /** Figma review domain (S023): the state-poll read riding `/.sage/state` — reports +
   *  findings in one snapshot; writes stay on the `/.sage/reviews` route. */
  readonly reviews?: () => ReviewStatus
  /** S002: the first-run guide gate fact riding `/.sage/state` (completed flag only). */
  readonly onboarding?: () => OnboardingGateStatus
  /** ADR-0334: the instance credential port (`describe` / `set` / `unset`); values are write-only. */
  readonly credentials?: (request: { readonly action: 'describe' | 'set' | 'unset', readonly name: string, readonly value?: string }) => Promise<CredentialOutcome>
  /** ADR-0339: the saved-model-routes port (list / save-route / remove-route / test-connection). */
  readonly modelRoutes?: (request: {
    readonly action: 'list' | 'save-route' | 'remove-route' | 'test-connection' | 'test-draft' | 'catalog' | 'set-default' | 'providers' | 'save-provider-models'
    readonly route?: string
    readonly profile?: unknown
    readonly expectedRevision?: number
    readonly provider?: string
    readonly model?: string
    readonly reasoningEffort?: string
    readonly modelIds?: readonly string[]
    readonly api?: 'openai-completions' | 'openai-responses' | 'anthropic-messages'
    readonly baseURL?: string
    readonly apiKey?: string
  }) => Promise<ModelConfigOutcome>
  /** Ticket 006: stop/resume and the pending-item edits. */
  readonly sessionStop?: (request: { readonly matterRef: string, readonly subSessionId?: string }) => Promise<SessionControlOutcome>
  readonly sessionResume?: (request: { readonly matterRef: string, readonly workspaceRoot: string }) => Promise<SessionControlOutcome>
  /** C14 (ADR-0546 B3): the session-title rename act — wired to `sessionChannel.rename`. */
  readonly sessionTitle?: (request: { readonly matterRef: string, readonly title: string }) => Promise<SessionRenameOutcome>
  readonly pendingUpdate?: (request: { readonly action: 'edit', readonly itemId: string, readonly text: string } | { readonly action: 'remove', readonly itemId: string }, matterRef: string) => { readonly ok: boolean, readonly code?: string }
  readonly queueItemUpdate?: (request: { readonly action: 'edit', readonly itemId: string, readonly text: string } | { readonly action: 'remove', readonly itemId: string }, matterRef: string) => QueueItemOutcome | Promise<QueueItemOutcome>
  readonly sessionHistory?: () => SessionHistoryStatus
  readonly sessionHistoryList?: (request: { readonly beforeSeq?: number }) => Promise<SessionRunListOutcome>
  /** A10: the active matter's session subagent children. */
  readonly sessionSubRuns?: () => Promise<Response>
  readonly sessionHistoryDetail?: (request: { readonly runSeq: number }) => Promise<SessionRunDetailOutcome>
  /** Ticket 034: the clarification loop — the live pending cards plus the one answer write. */
  readonly sessionClarifications?: () => Promise<ClarificationStatus>
  readonly sessionClarificationAnswer?: (request: { readonly matterRef: string, readonly requestId: string, readonly answers: readonly unknown[] }) => Promise<ClarificationAnswerOutcome>
  /** Ticket 038 / MKB-08: the input-area selectors — read-only lists plus select/clear of carried refs. */
  readonly inputSelections?: () => Promise<InputSelectionsStatus>
  readonly inputSelectionsSelect?: (request: { readonly action: 'select', readonly kind: InputSelectionKind, readonly ref: string }, admittedMatterRef?: string) => InputSelectionOutcome
  readonly inputSelectionsClear?: (request: { readonly action: 'clear', readonly kind: InputSelectionKind, readonly ref?: string }, admittedMatterRef?: string) => InputSelectionOutcome
  /** Ticket 039: the plan/goal mode projection plus the one named switch (no default write). */
  readonly sessionPlanMode?: () => Promise<SessionPlanModeStatus>
  readonly sessionPlanModeSwitch?: (request: { readonly active: boolean }, admittedMatterRef?: string) => Promise<PlanModeSwitchReceipt>
  /** Ticket 040: the read-only site starting-template catalog (no write face exists at all). */
  /** Ticket 041: the approval waits — the live read plus the answer/withdraw writes. */
  readonly sessionApprovals?: () => Promise<ApprovalStatus>
  /** Ticket 042: the model-queue verdict (a pure read; retries never re-submitted here). */
  readonly modelQueue?: () => Promise<ModelQueueStatus>
  /** Ticket 043: the read-only terminal (sessions + bounded scrollback; no write face exists). */
  readonly terminal?: () => Promise<TerminalStatus>
  readonly terminalRead?: (request: { readonly terminalId: string, readonly offset?: number, readonly lines?: number }) => Promise<TerminalReadOutcome>
  /** Ticket T3: the read-only background-job roster (owner-fenced list + bounded output ring). */
  readonly jobs?: () => Promise<JobsStatus>
  readonly jobRead?: (request: { readonly jobId: string, readonly offset?: number }) => Promise<JobOutputOutcome>
  /** Ticket T4: the durable Host reminder catalog + the two management writes. */
  readonly scheduleCatalog?: () => Promise<ScheduleCatalogStatus>
  readonly scheduleCreate?: (request: Record<string, unknown>, admittedMatterRef?: string) => Promise<ScheduleWriteOutcome>
  readonly scheduleDelete?: (request: { readonly matterRef: string, readonly sessionId: string, readonly id: string }) => Promise<ScheduleWriteOutcome>
  /** Ticket 048: the feedback receipts + the two named actions (submit / verify — never resubmit). */
  readonly feedback?: () => FeedbackStatus
  readonly feedbackSubmit?: (request: { readonly action: 'submit', readonly text: string, readonly code?: string, readonly stage?: string, readonly correlation?: string }) => Promise<FeedbackReceiptView>
  readonly feedbackVerify?: (request: { readonly action: 'verify', readonly requestId: string }) => Promise<FeedbackReceiptView>
  readonly sessionApprovalAnswer?: (request: { readonly matterRef: string, readonly requestId: string, readonly outcome: 'allowed-once' | 'rejected', readonly grantScopes?: readonly ApprovalGrantScope[], readonly capabilityLease?: boolean }) => Promise<ApprovalAnswerOutcome>
  readonly sessionApprovalWithdraw?: (request: { readonly matterRef: string, readonly requestId: string }) => Promise<ApprovalWithdrawOutcome>
  /** B03: revoke one recorded approval grant — device-local ledger domain port; the
   *  local-system runner wraps it with caller/frame admission before it reaches the route. */
  readonly approvalGrantRevoke?: (request: ApprovalGrantRevokeRequest) => ApprovalGrantRevokeOutcome
  /** Ticket 036: sent-message edit versions — save / resend through the session entry / verify. */
  readonly sessionEdits?: () => SessionEditsStatus
  readonly sessionEditsSave?: (request: { readonly action: 'save', readonly messageRef: string, readonly text: string }, admittedMatterRef?: string) => SessionEditSaveOutcome
  readonly sessionEditsResend?: (request: { readonly action: 'resend', readonly editId: string, readonly workspaceRoot?: string }, admittedMatterRef?: string) => Promise<SessionEditResendOutcome>
  readonly sessionEditsVerify?: (request: { readonly action: 'verify', readonly editId: string }, admittedMatterRef?: string) => Promise<SessionEditVerifyOutcome>
  /** A2-5: the matter's flagged message keys (state slot) + the flag/unflag write. */
  readonly sessionMessageFlags?: () => SessionMessageFlagsStatus
  readonly sessionMessageFlagSet?: (request: { readonly action: 'flag' | 'unflag', readonly kind: 'user-message' | 'assistant-reply', readonly ref: string }, admittedMatterRef?: string) => SessionMessageFlagOutcome
  /** Ticket 035: message anchors — the rail read plus one run's locate (pure page reads). */
  readonly sessionAnchors?: () => SessionAnchorsStatus
  readonly sessionAnchorsRead?: (request: { readonly action: 'read' }) => Promise<SessionAnchorListOutcome>
  readonly sessionAnchorLocate?: (request: { readonly action: 'locate', readonly runSeq: number }) => Promise<SessionAnchorLocateOutcome>
  /** Ticket 003: attempt bookkeeping and the reconcile half. */
  readonly draftBeginAttempt?: (request: { readonly draftId: string, readonly correlation: string, readonly prepared?: DraftConversionRequest }) => boolean
  readonly draftMarkDispatched?: (request: { readonly draftId: string, readonly correlation: string }) => boolean
  readonly draftNoteAttempt?: (request: { readonly draftId: string, readonly correlation: string, readonly state: 'unknown' | 'failed' }) => void
  readonly draftNoteMatchingAttempt?: (request: { readonly draftId: string, readonly correlation: string, readonly state: 'failed' }) => boolean
  readonly reconcileDraftCreation?: (request: { readonly draftId: string, readonly correlation: string }) =>
    | { readonly state: 'settled', readonly matterRef: string }
    | { readonly state: 'unknown', readonly code: string }
    | { readonly state: 'failed', readonly code: string }
  /** T04: the creation branch's custodian (the Sage-owned authoritative store). Absent keeps the
   *  pipeline's honest "custodian not wired" denial. */
  readonly createMatter?: NonNullable<CommandPipelinePorts['createMatter']>
  /** Ticket 011: the Sage-owned link state and its three named operations; the gate runs per dispatch. */
  readonly matterLinks?: () => MatterLinkState
  /** A link may be established before active selection; the main-owned ports bind that matter explicitly. */
  readonly matterLinkAdmission?: Omit<MatterLinkAdmissionPorts, 'readCaller' | 'readIdentitySession' | 'readFrame' | 'authorizeAction'>
  readonly verifyEnvironment?: (request: { readonly intent: SageDispatchIntent }) => { readonly ok: true } | { readonly ok: false, readonly code: 'environment-unavailable' } | Promise<{ readonly ok: true } | { readonly ok: false, readonly code: 'environment-unavailable' }>
  /** Ticket 025: the confirmation store + its facts home (the matter's chosen environment). */
  readonly actionConfirmations?: ActionConfirmationsWiring
  /** T-W6-01: the chat business-action prepare port (main-owned whitelist + pending store). */
  readonly prepareBusinessAction?: (intent: import('../appservice/contracts.js').BusinessActionIntentV1) =>
    | { readonly state: 'prepared', readonly card: ApprovalCardView }
    | { readonly state: 'refused', readonly code: string }
  /** Ticket 027: matter edit drafts — the view and the five acts; absent keeps the family at
   *  its honest 'edit-draft-unavailable' refusal instead of pretending an empty shelf. */
  readonly editDrafts?: (caller?: DraftCallerScope) => EditDraftStatus
  readonly editDraftPrepareCreate?: (request: { readonly referenceId: string, readonly matterRef: string }) => Promise<EditDraftCreatePreparation>
  readonly editDraftUpdate?: (request: { readonly draftId: string, readonly proposedText: string }) => EditDraftUpdateOutcome
  readonly editDraftDiff?: (request: { readonly draftId: string }) => Promise<EditDraftDiffOutcome>
  readonly editDraftPrepareWriteback?: (request: { readonly draftId: string, readonly matterRef?: string }) => Promise<EditDraftPrepareWritebackOutcome>
  readonly editDraftWriteback?: (request: { readonly draftId: string, readonly confirmationId?: string, readonly action?: 'undo', readonly matterRef?: string }) => Promise<EditDraftWritebackOutcome>
  /** T-W3-04: the device-local review acts and the protected confirm port. */
  readonly excelDiffLocal?: (request: ExcelDiffLocalRequest) => ExcelDiffLocalOutcome
  readonly excelDiffConfirm?: (request: ExcelDiffConfirmPortRequest) => ExcelDiffConfirmOutcome
  readonly editDraftScope?: (draftId: string) => { readonly matterRef: string, readonly workspaceRoot: string } | undefined
  readonly sideChatScope?: (sideChatId: string) => { readonly matterRef: string } | undefined
  readonly matterAdmin?: () => MatterAdminStatus
  readonly matterAdminArchive?: (request: { readonly matterRef: string, readonly ground: 'completed' | 'stopped' }) => MatterAdminOutcome
  readonly matterAdminRestore?: (request: { readonly matterRef: string }) => MatterAdminOutcome
  readonly matterAdminBatch?: (request: { readonly operation: 'archive' | 'restore' | 'pin' | 'unpin' | 'mark-read' | 'mark-unread', readonly targets: readonly string[], readonly ground?: 'completed' | 'stopped' }) => MatterBatchResult
  readonly matterAdminRename?: (request: { readonly matterRef: string, readonly title: string }) => MatterRenameResult
  readonly runMonitor?: () => Promise<RunMonitorView>
  readonly runLogRead?: (request: { readonly workspaceRoot: string, readonly path: string, readonly fromLine?: number, readonly expectVersion?: string, readonly expectBytes?: number }) => Promise<RunLogOutcome>
  readonly artifactWindowOpen?: () => Promise<ArtifactWindowOutcome>
  readonly artifactWindowClose?: () => ArtifactWindowOutcome
  readonly plans?: () => PlansStatus
  readonly planCreate?: (request: { readonly matterRef: string, readonly title: string, readonly steps: readonly string[] }) => PlanOutcome
  readonly planAccept?: (request: { readonly planId: string }) => PlanOutcome
  readonly planUpdate?: (request: { readonly planId: string, readonly title: string, readonly steps: readonly string[] }, admittedMatterRef?: string) => PlanOutcome
  readonly planPrepareStep?: (request: { readonly planId: string, readonly stepNo: number }) => PlanStepOutcome
  readonly planExecuteStep?: (request: { readonly planId: string, readonly stepNo: number, readonly confirmationId?: string }) => Promise<PlanStepExecuteOutcome>
  readonly attachments?: () => AttachmentStatus
  readonly attachmentsPick?: () => Promise<AttachmentPickOutcome>
  readonly attachmentsUpload?: (request: { readonly itemId: string, readonly matterRef: string }) => Promise<AttachmentUploadOutcome>
  readonly attachmentsCancel?: (request: { readonly itemId: string }) => Promise<AttachmentControlOutcome>
  readonly attachmentsAdopt?: (request: AttachmentAdoptRequest) => Promise<AttachmentAdoptOutcome>
  /** T7: the 资料 rail's thumbnail read — the store's sealed image bytes or its named refusal. */
  readonly attachmentsThumbnail?: (request: { readonly itemId: string }) => Promise<AttachmentThumbnail | undefined>
  readonly artifacts?: () => ArtifactStatus
  readonly artifactsObserve?: (request: { readonly matterRef: string, readonly workspaceRoot: string }) => Promise<ArtifactObserveOutcome>
  readonly artifactOpen?: (request: { readonly artifactId: string }) => Promise<ArtifactOpenOutcome>
  readonly artifactClose?: () => Promise<ArtifactCloseOutcome>
  readonly artifactRetry?: () => Promise<ArtifactOpenOutcome>
  readonly artifactFullscreen?: (request: { readonly on: boolean }) => ArtifactFullscreenOutcome
  readonly externalLinkOpen?: (raw: string) => Promise<ExternalLinkOutcome>
  readonly companionBrowserAction?: (request: CompanionBrowserRequest) => Promise<CompanionBrowserOutcome>
  readonly appUpdaterAction?: (request: AppUpdaterActionRequest) => Promise<AppUpdaterActionOutcome>
  readonly search?: (request: { readonly query: string }) => Promise<SearchOutcome>
  readonly matterList?: () => MatterListState
  readonly sideChats?: () => SideChatsStatus
  readonly sideChatCreate?: (request: { readonly matterRef: string }) => Promise<SideChatCreateOutcome>
  readonly sideChatSend?: (request: { readonly sideChatId: string, readonly text: string }) => Promise<SideChatSendOutcome>
  readonly sideChatRead?: (request: { readonly sideChatId: string }) => Promise<SideChatReadOutcome>
  readonly sideChatReturn?: (request: { readonly sideChatId: string, readonly text: string }) => Promise<SideChatReturnOutcome>
  /** Ticket 033: typed tool results; no production source exists yet, so index leaves it unwired. */
  readonly toolResults?: () => ToolResultsStatus
}

type SageAppServiceOptionsDraftUpdate = (request: {
  readonly draftId: string
  readonly fields?: { readonly goal?: string, readonly deliverable?: string, readonly responsibility?: string }
  readonly clarification?: string
  readonly selectedEntryIds?: readonly string[]
}) => DraftStatus | undefined
