/** Unavailable-first composition: no provider assembled, stable denials (spec §3.2). */
import { randomUUID } from 'node:crypto'
import { isProbeEnabled, writeProbeStderr } from '../base/probe-log.js'
import type { SageViewState } from '../product/contracts.js'
import type { SageMatterViewState } from '../product/view-state.js'
import type { StorefrontDraftRequest, ExcelDiffConfirmPortRequest, ExcelDiffConfirmRequest } from './contracts.js'
import type { AcceptanceDecisionRequest, AcceptanceStatus, ActionConfirmationPrepareOutcome, AppUpdaterActionOutcome, AppUpdaterActionRequest, ApprovalAnswerOutcome, ApprovalCardView, ApprovalGrantRevokeRequest, ApprovalGrantScope, ApprovalStatus, ApprovalWithdrawOutcome, ArtifactCloseOutcome, ArtifactFullscreenOutcome, ArtifactObserveOutcome, ArtifactOpenOutcome, ArtifactStatus, ArtifactWindowOutcome, AttachmentAdoptOutcome, AttachmentAdoptRequest, AttachmentControlOutcome, AttachmentPickOutcome, AttachmentStatus, AttachmentUploadOutcome, AutomationStatus, AutomationWriteRequest, BusinessActionIntentV1, BusinessActionPrepareOutcome, CompanionBrowserOutcome, CompanionBrowserRequest, DomainStatus, DomainTicketWriteRequest, CapabilityStatus, ClarificationAnswerOutcome, ClarificationStatus, CredentialEntryView, CredentialOutcome, DraftConfirmationOutcome, DraftCallerScope, KickoffPlanOutcome, DraftConversionRequest, DraftConvertOutcome, DraftReconcileOutcome, DraftStatus, EditDraftDiffOutcome, EditDraftPrepareWritebackOutcome, EditDraftStatus, EditDraftUpdateOutcome, EditDraftWritebackOutcome, ExcelDiffConfirmOutcome, ExcelDiffLocalRequest, ExternalLinkOutcome, ExternalLinkRouteRequest, FeedbackReceiptView, FeedbackStatus, FileCandidateStatus, FileReferenceOutcome, FileReferenceRecord, FileReferenceUse, InputSelectionKind, InputSelectionOutcome, InputSelectionsStatus, JobOutputOutcome, JobsStatus, LocalTokenLimitStatus, ScheduleCatalogStatus, ScheduleWriteOutcome, McpRouteWriteRequest, PluginInstallRouteRequest, CollaborationWriteRequest, KnowledgeBaseCreateRequest, ExpertWriteRequest, MemoryWriteRequest, WorkspaceRuleWriteRequest, GraphWriteRequest, InboxChannelWriteRequest, InboxMessageWriteRequest, BillingWriteRequest, ReviewStatus, ReviewWriteRequest, TeamWriteRequest, MatterAdminOutcome, MatterAdminStatus, MatterBatchResult, MatterLinkState, MatterListState, MatterRenameResult, ModelConfigOutcome, OnboardingGateStatus, ModelConfigStatus, ModelQueueStatus, NotificationStatus, NotificationWriteRequest, PlanModeSwitchReceipt, PlanOutcome, PlanStepExecuteOutcome, PlanStepOutcome, PlansStatus, PreferencesSaveOutcome, PreferencesStatus, QueueItemOutcome, ReadoutProvider, ReadoutState, RunLogOutcome, RunMonitorView, RuntimeCapabilitiesStatus, SageServiceState, SearchOutcome, ServiceCommandOutcome, ServiceCommandStatus, ServiceProviders, SessionAnchorListOutcome, SessionAnchorLocateOutcome, SessionAnchorsStatus, SessionAttemptStatus, SessionChannelStatus, SessionControlOutcome, SessionEditResendOutcome, SessionEditSaveOutcome, SessionEditVerifyOutcome, SessionEditsStatus, SessionHistoryStatus, SessionMessageFlagOutcome, SessionMessageFlagsStatus, SessionPlanModeStatus, SessionRunDetailOutcome, SessionRunListOutcome, SessionSendOutcome, SessionSuggestionsOutcome, SessionSuggestionsRequest, SettingsLeaf, SideChatCreateOutcome, SideChatReadOutcome, SideChatReturnOutcome, SideChatSendOutcome, SideChatsStatus, TerminalReadOutcome, TerminalStatus, ToolResultsStatus, UsageStatus, SettingsWriteRequest, UsageTokensStatus, WorkspaceAdoptOutcome, WorkspaceAdoptRequest, WorkspaceListStatus, WorkspaceMutationOutcome, WorkspaceMutationRequest } from './contracts.js'
import type { KnowledgeSelectionIntent } from '../domain/evo-contracts.js'
import { DEFAULT_DISPLAY_PREFERENCE_VALUES, PlaybookListStatus, PlaybookRunRecord, PlaybookOutcome} from './contracts.js'
import type {
  EditDraftCreatePreparation,
  ProjectionReadValue,
  ActiveMatterContextStatus,
  ActiveMatterSelectionOutcome,
  ActiveMatterSelectionRequest,
  ProjectionReadRouteRunner,
} from './contracts.js'
import type { RuntimeEffectiveObservation } from '../protocol.js'
import { serviceJson } from './errors.js'
import { createSessionSendIdempotencyLedger, type SessionSendIdempotencyLedger } from './session-send-idempotency.js'
import { runCommand } from './command-pipeline.js'
import type { CommandDenied, CommandPipelinePorts, CommandResult, SageActionIntentV2, SageDispatchIntent } from './command-contracts.js'
import type { ActionConfirmationsWiring } from './action-confirmations.js'
import {
  admitDraftConversionPrecheck,
  admitDraftCustodyEffect,
  type DraftCustodyAdmissionPorts,
  type DraftCustodyAdmissionResult,
} from './draft-custody-admission.js'
import {
  admitMatterGovernanceEffect,
  type MatterGovernanceAdmissionPorts,
  type MatterGovernanceAdmissionResult,
} from './matter-governance-admission.js'
import {
  admitAuthLifecycle,
  type AuthLifecycleOperation,
  type AuthLifecyclePorts,
} from './auth-lifecycle-admission.js'
import { admitSessionCorePrecheck } from './protected-effect-admission.js'
import { admitProtectedEffect } from './protected-effect-admission.js'
import type {
  ProtectedEffectAdmissionFailure,
  ProtectedEffectAdmissionPorts,
  ProtectedEffectAdmissionResult,
  SessionCoreProtectedEffectCandidate,
} from './protected-effect-admission.js'

/** Production has no provider for any step: every port fails closed (spec §5).
 * Exported for the main-side authorization assembly (WT-02D.2A) to merge real step-2 ports over. */
export const PRODUCTION_FAIL_CLOSED_PORTS: CommandPipelinePorts = {
  checkAuthorizationAvailability: () => undefined,
  resolveIdentityPolicy: () => undefined,
  strictRehydrate: () => undefined,
  resolveTarget: () => undefined,
  resolveCompatibility: () => undefined,
  resolveRegistry: () => undefined,
  preflightAvailability: () => undefined,
  persistPreparation: () => undefined,
  dispatchOperation: () => undefined,
  now: () => '1970-01-01T00:00:00.000Z',
}

export interface ServiceOptions {
  readonly commerceStores?: (request: import('./contracts.js').CommerceStoresRequest) => Promise<Response>
  readonly matterIntakeScan?: () => Promise<Response>
  readonly matterIntakeWrite?: (request: import('./contracts.js').MatterIntakeWriteRequest) => Promise<Response>

  readonly authSnapshot?: () => { readonly status: 'signed-out' | 'signed-in' | 'pending'; readonly displayName: string | null }
  readonly login?: (mode?: 'local-byok' | 'trial') => Promise<Response>
  readonly logout?: () => Promise<Response>
  /** CTX-01B: read-only public projection of the main-owned selection kernel. */
  readonly activeMatterContext?: () => ActiveMatterContextStatus
  /** CTX-01B: explicit selection only. The route candidate is never itself authority. */
  readonly selectActiveMatter?: (request: ActiveMatterSelectionRequest) => Promise<ActiveMatterSelectionOutcome>
  /** READ-01A: route-level projection reads use one request-scoped main runner. */
  readonly runProjectionRead?: ProjectionReadRouteRunner
  /** T02: the local-system bootstrap read; assembled by main, absent keeps the stable denial. */
  readonly bootstrapRead?: () => Promise<Response>
  /** Device-local preference read; main owns admission and the exact DTO projection. */
  readonly devicePreferencesRead?: () => Promise<Response>
  /** The local settings families — the read half and the write half, each behind
   *  the local-system admission family with its own route-specific unavailable code. */
  readonly settingsRead?: () => Promise<Response>
  readonly settingsWrite?: (request: SettingsWriteRequest) => Promise<Response>
  /** T12: the local knowledge-base write half; absent keeps its own named denial. */
  readonly knowledgeWrite?: (request: KnowledgeBaseCreateRequest) => Promise<Response>
  /** R8: the knowledge detail read; absent keeps the same named denial as its write half. */
  readonly knowledgeRead?: (request: { readonly baseId: string }) => Promise<Response>
  /** A07 / E2E-12: bounded on-demand repoWiki generator behind local-system write admission. */
  readonly repoWikiGenerate?: (request: import('./contracts.js').RepoWikiGenerateRequest) => Promise<Response>
  /** BR-65: main-owned source picks; absent keeps the named pick denial. */
  readonly importSourcePick?: () => Promise<Response>
  readonly skillSourcePick?: () => Promise<Response>
  /** R5: the acceptance write half; absent keeps the named store denial. */
  readonly acceptanceDecide?: (request: AcceptanceDecisionRequest) => Promise<Response>
  /** R10: the notification write half; absent keeps the named store denial. */
  readonly notificationWrite?: (request: NotificationWriteRequest) => Promise<Response>
  /** R11: the automation write half; absent keeps the named store denial. */
  readonly automationWrite?: (request: AutomationWriteRequest) => Promise<Response>
  /** T9: the domain Ticket decide write; absent keeps the named store denial. */
  readonly domainWrite?: (request: DomainTicketWriteRequest) => Promise<Response>
  /** R12: the exportable diagnostic bundle; absent keeps the named diagnostics denial. */
  readonly diagnosticsExport?: () => Promise<Response>
  /** NA-06: open crash-dumps folder in OS file manager; absent keeps the named diagnostics denial. */
  readonly diagnosticsOpenCrashDumps?: () => Promise<Response>
  /** CUX-15: cross-matter attention summary; absent keeps the named attention denial. */
  readonly attentionRead?: () => Promise<Response>
  /** R13: the artifact version history and the two-version diff; absent keeps the named denial. */
  readonly artifactVersions?: (request: { readonly artifactId?: string, readonly scope?: 'all', readonly download?: boolean }) => Promise<Response>
  readonly artifactDiff?: (request: { readonly artifactId: string, readonly fromVersion: string, readonly toVersion: string }) => Promise<Response>
  /** T7: the attachment thumbnail read; absent keeps the named attachment-thumbnail denial. */
  readonly attachmentThumbnail?: (request: { readonly itemId: string }) => Promise<Response>
  /** QDR.P07: the collaboration write half; absent keeps its own named denial. */
  readonly collaborationWrite?: (request: CollaborationWriteRequest) => Promise<Response>
  /** P04: the local extensions store read; absent keeps the stable extensions-store denial. */
  readonly extensionsRead?: () => Promise<Response>
  /** T6: the MCP server layer (`/.sage/extensions/mcp` GET/POST runners). */
  readonly mcpRead?: () => Promise<Response>
  readonly mcpWrite?: (request: McpRouteWriteRequest) => Promise<Response>
  /** T16 (ADR-0477): the community plugin catalog proxy read; absent keeps the named
   *  plugin-catalog denial instead of an empty directory. */
  readonly extensionsCatalogRead?: (request: import('./contracts.js').PluginCatalogQuery) => Promise<Response>
  /** T17 (ADR-0486): the generational plugin install — status read + install write;
   *  absent keeps the named plugin-install denial. */
  readonly pluginInstallRead?: () => Promise<Response>
  readonly pluginInstallWrite?: (request: PluginInstallRouteRequest) => Promise<Response>
  /** Figma expert directory; absent keeps the named store denial on all four providers. */
  readonly expertsRead?: () => Promise<Response>
  readonly expertsWrite?: (request: ExpertWriteRequest) => Promise<Response>
  readonly teamsRead?: () => Promise<Response>
  readonly teamsWrite?: (request: TeamWriteRequest) => Promise<Response>
  /** Figma memory domain (S070); absent keeps the named store denial on both providers. */
  readonly memoryRead?: () => Promise<Response>
  readonly memoryWrite?: (request: MemoryWriteRequest) => Promise<Response>
  /** Figma workspace-rules domain (帧 17); absent keeps the named store denial. */
  readonly workspaceRulesRead?: () => Promise<Response>
  readonly workspaceRulesWrite?: (request: WorkspaceRuleWriteRequest) => Promise<Response>
  /** T6-5 (W3): workspace storefront draft preview + publish; absent keeps the named denial. */
  readonly storefrontDraftWrite?: (request: StorefrontDraftRequest) => Promise<Response>
  /** Figma review domain (S023); absent keeps the named store denial on both providers. */
  readonly reviewRead?: () => Promise<Response>
  readonly reviewWrite?: (request: ReviewWriteRequest) => Promise<Response>
  readonly knowledgeGraphRead?: () => Promise<Response>
  readonly knowledgeGraphWrite?: (request: GraphWriteRequest) => Promise<Response>
  readonly inboxChannelsRead?: () => Promise<Response>
  readonly inboxChannelsWrite?: (request: InboxChannelWriteRequest) => Promise<Response>
  readonly inboxMessagesRead?: () => Promise<Response>
  readonly inboxMessagesWrite?: (request: InboxMessageWriteRequest) => Promise<Response>
  readonly cloudCommerceRead?: (request: import('./cloud-commerce-contracts.js').CloudCommerceRequest) => Promise<Response>
  readonly cloudCommerceAction?: (action: import('./cloud-commerce-contracts.js').CloudCommerceAction) => Promise<Response>
  readonly billingRead?: () => Promise<Response>
  readonly billingWrite?: (request: BillingWriteRequest) => Promise<Response>
  /** Figma review domain (S023): the state-poll read of reports + findings. */
  readonly reviews?: () => ReviewStatus
  /** S002: the first-run guide gate fact (completed flag only). */
  readonly onboarding?: () => OnboardingGateStatus
  /** Explicit fixture-mode matter projection (WT-02D.1): injected by main only under its fixture switch; absent keeps the slot null. */
  readonly fixtureProjection?: () => SageMatterViewState
  /** WT-02D.2A: composed command ports (real step-2 over fail-closed defaults); absent keeps every port fail-closed. */
  readonly commandPorts?: CommandPipelinePorts
  /** AUTH-02A: request-scoped session-effect checks. Dispatch is deliberately absent until the
   * remaining identity/policy, compatibility, Registry, preflight and persistence ports exist. */
  // ADR-0289/0290: the withheld-dispatch era of AUTH-02A has ended — the assembled ports now
  // include the real dispatch step; the route still fails closed because the chain itself does.
  readonly protectedEffectPorts?: ProtectedEffectAdmissionPorts
  /** L1-A (ADR-0320): the matter-governance family's five-step ports. Absent = unavailable-first. */
  readonly matterGovernancePorts?: MatterGovernanceAdmissionPorts
  /** L1-C (ADR-0323): the draft-custody family's five-step ports. Absent = unavailable-first. */
  readonly draftCustodyPorts?: DraftCustodyAdmissionPorts
  /** T05 prepare (ADR-0290): the governed local preparation write before the first send. */
  readonly prepareSessionPrompt?: (request: { readonly matterRef: string, readonly text: string }) => Promise<
    | { readonly state: 'prepared', readonly revisionId: string }
    | { readonly state: 'not-needed' }
    | { readonly state: 'refused'; readonly code: string }
  >
  /** ADR-0293 (alternative C): the best-effort attempt reconcile that rides the next send —
   *  a stuck active attempt from a turn the observer never saw ends, self-healed before this
   *  send's admission. Never denies the send; failures are swallowed on the reconcile side too. */
  readonly reconcileSessionAttempt?: (request: { readonly matterRef: string }) => Promise<void>
  /** TKT-F2-03: persistent + in-flight `x-sage-client-request-id` idempotency deduplication ledger. */
  readonly sessionSendIdempotency?: SessionSendIdempotencyLedger
  /** ADR-0401 D1: a mid-turn followup never creates an attempt. When the channel is executing and
   *  the caller asked for `queue`, this port answers the channel fact that decides the branch —
   *  the send then rides the base's own `agent.followup` instead of the attempt-building chain.
   *  Absent keeps every send on the pre-ADR path, so an unwired shell behaves exactly as before. */
  readonly readMidTurnSendState?: (request: { readonly matterRef: string }) => Promise<
    | { readonly state: 'executing'; readonly queueAccepting: boolean }
    | { readonly state: 'not-executing' }
    | { readonly state: 'unavailable'; readonly code: string }
  >
  /** ADR-0401 D1: the followup dispatch itself — one `session/prompt` with `mode: 'queue'` and no
   *  attempt, no prepare and no durable governance event. Its own requestId is minted here and is
   *  used only for the base's queue dedup (`source.rpcId`); it never enters attempt closure. */
  readonly midTurnFollowup?: (request: {
    readonly matterRef: string
    readonly text: string
    /** ADR-0401 D1: the base owns the difference — `queue` -> `agent.followup`,
     *  `steer` -> `agent.steer`. Sage passes the user's own choice through unchanged. */
    readonly mode: 'queue' | 'steer'
    readonly agentPreset?: string
    readonly knowledgeSelection?: KnowledgeSelectionIntent
    readonly excludeMemoryForTurn?: boolean
  }) => Promise<
    | { readonly state: 'accepted'; readonly sessionId: string, readonly requestId: string, readonly mode: 'queue' | 'steer', readonly agentPreset?: string | null }
    | { readonly state: 'refused'; readonly code: string }
  >
  /** The verified request binding owns this correlation when assembled by Electron main. */
  readonly protectedEffectCorrelation?: () => string
  /** Ticket 030: main-owned read of the live runtime roster; absent keeps the surface at 未核验. */
  readonly runtimeEffective?: () => RuntimeEffectiveObservation | undefined
  /** Ticket 017: main-owned classified settings read; absent keeps the model view unread. */
  readonly modelConfig?: () => ModelConfigStatus | Promise<ModelConfigStatus>
  /** A17: per-route aggregate over the local telemetry ledger; absent keeps the status as-is. */
  readonly routeMetricsRead?: () => import('./contracts.js').RouteMetricsView | null
  /** NA-01: per-preset aggregate over the local telemetry ledger. */
  readonly agentPresetMetricsRead?: () => import('./contracts.js').AgentPresetMetricsView | null
  /** A11: main-owned tool catalog over the bridge; absent keeps the slot's named denial. */
  readonly toolsCatalog?: () => import('./contracts.js').ToolsCatalogStatus | Promise<import('./contracts.js').ToolsCatalogStatus>
  /** A17 ①: the per-preset routing rules read from the local policy file. */
  readonly routingRead?: () => { readonly state: 'read', readonly rules: readonly unknown[] } | { readonly state: 'unavailable' }
  /** WSX-06: read-only directory picker issuing a single-use candidateToken without calling Host. */
  readonly pickWorkspace?: () => Promise<Response>
  /** Ticket 010: main-owned adoption over the bridge; absent reports the workspace custodian as unwired. */
  readonly adoptWorkspace?: (request?: WorkspaceAdoptRequest) => Promise<WorkspaceAdoptOutcome>
  /** Ticket 012: main-owned read of the folded workspace list; absent reports it unread. */
  readonly workspaceList?: () => Promise<WorkspaceListStatus>
  /** Ticket 012 (write half): main-owned rename / delete-registration / reorder; absent refuses with its own code. */
  readonly mutateWorkspace?: (request: WorkspaceMutationRequest) => Promise<WorkspaceMutationOutcome>
  /** Ticket 013: main-owned candidate listing; absent refuses with its own code. */
  readonly listFileCandidates?: (request: { readonly workspaceRoot: string, readonly path: string, readonly includeDirectories?: boolean }) => Promise<FileCandidateStatus>
  /** Ticket 013: main-owned reference creation (a stat, never a content read); absent refuses. */
  readonly createFileReference?: (request: { readonly workspaceRoot: string, readonly path: string }) => Promise<FileReferenceOutcome>
  /** Ticket 013: main-owned reference use with the version recheck; absent refuses. */
  readonly useFileReference?: (request: { readonly referenceId: string, readonly offset?: number, readonly limit?: number }) => Promise<FileReferenceUse>
  /** Ticket 013: the in-process reference records, read for the state projection. */
  readonly fileReferences?: () => readonly FileReferenceRecord[]
  /** ADR-0438 / B2: the plan quota read. Absent keeps the honest unavailable. */
  readonly usage?: () => UsageStatus
  /** NA-03: local device token limits & current consumption status. */
  readonly localTokenLimits?: () => LocalTokenLimitStatus
  /** R5: the device's acceptance decisions and locks. Absent answers the named store unavailable. */
  readonly acceptance?: () => AcceptanceStatus
  /** R10: the device's notifications and the unread count computed from them. */
  readonly notifications?: () => NotificationStatus
  /** R11: the saved automations, their runs, and main's live scheduler state. */
  readonly automation?: () => AutomationStatus
  /** T9: the domain read half — Tickets and armed Sources ride this state slot. */
  readonly domain?: () => DomainStatus
  /** ADR-0441 / B6: the saved Playbooks. Absent keeps `unavailable` with its reason. */
  readonly playbooks?: () => PlaybookListStatus
  /** ADR-0441 / B6: the runs a Playbook actually started. */
  readonly playbookRuns?: () => readonly PlaybookRunRecord[]
  /** ADR-0441 / B6 + E2E-12: the four Playbook writes. Absent answers `playbook-store-unavailable`. */
  readonly playbookSave?: (request: unknown) => PlaybookOutcome
  readonly playbookUpdate?: (request: unknown) => PlaybookOutcome
  readonly playbookDelete?: (request: unknown) => PlaybookOutcome
  readonly playbookRun?: (request: unknown) => PlaybookOutcome | Promise<PlaybookOutcome>
  /** Ticket 026: one main-owned read of the four rear read-only families. */
  readonly readout?: ReadoutProvider
  readonly draftCreate?: (request: { readonly rawInput: string }) => DraftStatus | undefined
  readonly draftUpdate?: (request: {
    readonly draftId: string
    readonly fields?: { readonly goal?: string, readonly deliverable?: string, readonly responsibility?: string }
    readonly clarification?: string
    readonly selectedEntryIds?: readonly string[]
  }) => DraftStatus | undefined
  /** Ticket 002: validate + build the custody action; a refusal never reaches the pipeline. */
  readonly draftPrepareConversion?: (request: { readonly draftId: string }) =>
    { readonly state: 'locked' | 'missing' | 'incomplete' | 'already-converted' | 'attempt-pending' | 'attempt-dispatching' | 'attempt-unknown' }
    | { readonly state: 'unreadable', readonly code: string }
    | { readonly state: 'ready', readonly request: DraftConversionRequest }
  /** Figma kickoff 规划卡：草稿目标文本 + 一次性工具会话规划器。目标文本离开本机
   *  交给模型——这是 external-write，两端缺一即具名拒绝，绝不本地伪造计划。 */
  readonly draftKickoffGoal?: (request: { readonly draftId: string }) =>
    | { readonly state: 'read', readonly goal: string }
    | { readonly state: 'missing' }
    | { readonly state: 'unavailable', readonly code: string }
  readonly kickoffPlanner?: { readonly plan: (goal: string) => Promise<KickoffPlanOutcome> }
  /** Ticket 002: record the custody receipt (the only place a matterRef is written). */
  readonly draftCommitConversion?: (request: { readonly draftId: string, readonly matterRef: string }) => void
  readonly draftSettleAttempt?: (request: { readonly draftId: string, readonly correlation: string, readonly matterRef: string }) => boolean
  /** Ticket 005: the session channel's two verbs — read the projection, send one prompt. */
  readonly sessionChannel?: () => Promise<SessionChannelStatus>
  readonly sessionSend?: (request: { readonly matterRef: string, readonly workspaceRoot: string, readonly text: string, readonly mode?: 'queue' | 'steer', readonly agentPreset?: string, readonly knowledgeSelection?: KnowledgeSelectionIntent, readonly excludeMemoryForTurn?: boolean }) => Promise<SessionSendOutcome>
  /** Ticket 014: the attachment chain — this run's items, and the pick/upload/cancel acts. */
  readonly attachments?: () => AttachmentStatus
  readonly attachmentsPick?: () => Promise<AttachmentPickOutcome>
  readonly attachmentsUpload?: (request: { readonly itemId: string, readonly matterRef: string }) => Promise<AttachmentUploadOutcome>
  readonly attachmentsCancel?: (request: { readonly itemId: string }) => Promise<AttachmentControlOutcome>
  /** Composer drop/paste: renderer bytes adopt into run-local candidates (open/chunk/abort). */
  readonly attachmentsAdopt?: (request: AttachmentAdoptRequest) => Promise<AttachmentAdoptOutcome>
  /** Ticket 015: artifact cards (from observed changes) and the one side-preview's acts. */
  readonly artifacts?: () => ArtifactStatus
  readonly artifactsObserve?: (request: { readonly matterRef: string, readonly workspaceRoot: string }) => Promise<ArtifactObserveOutcome>
  readonly artifactOpen?: (request: { readonly artifactId: string }) => Promise<ArtifactOpenOutcome>
  readonly artifactClose?: () => Promise<ArtifactCloseOutcome>
  readonly artifactRetry?: () => Promise<ArtifactOpenOutcome>
  /** Ticket 009: cold-history verbs + the readout slot (absent keeps honest refusals). */
  readonly sessionHistory?: () => SessionHistoryStatus
  readonly sessionHistoryList?: (request: { readonly beforeSeq?: number }) => Promise<SessionRunListOutcome>
  readonly sessionHistoryDetail?: (request: { readonly runSeq: number }) => Promise<SessionRunDetailOutcome>
  /** A10: the active matter's session subagent children. */
  readonly sessionSubRuns?: () => Promise<Response>
  /** ADR-0297: the attempt-status reconciliation read (absent keeps its honest unavailable). */
  readonly sessionAttemptStatus?: () => Promise<SessionAttemptStatus>
  /** ADR-0298: the live session stream builder (absent keeps its honest unavailable). */
  readonly sessionStream?: () => Promise<Response>
  /** CUX-14: model-generated follow-up suggestions (absent keeps honest unavailable). */
  readonly sessionSuggestions?: (request: SessionSuggestionsRequest) => Promise<SessionSuggestionsOutcome>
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
  /** Ticket 041: the approval waits — the live read plus the answer/withdraw writes. */
  readonly sessionApprovals?: () => Promise<ApprovalStatus>
  /** Ticket 042: the model-queue verdict (a pure read; retries never re-submitted here). */
  readonly modelQueue?: () => Promise<ModelQueueStatus>
  /** Ticket 043: the read-only terminal (sessions + bounded scrollback; no write face exists). */
  readonly terminal?: () => Promise<TerminalStatus>
  readonly terminalRead?: (request: { readonly terminalId: string, readonly offset?: number, readonly lines?: number }) => Promise<TerminalReadOutcome>
  /** Ticket T3: the read-only background-job roster (owner-fenced list + bounded output ring;
   *  no write face exists). */
  readonly jobs?: () => Promise<JobsStatus>
  readonly jobRead?: (request: { readonly jobId: string, readonly offset?: number }) => Promise<JobOutputOutcome>
  /** Ticket T4: the durable Host reminder catalog. The create/delete writes moved into the
   *  dispatch seam (T18): the route admits, the dispatch port invokes the providers and owns
   *  the attempt closure — no schedule write may bypass that step, so they are not route
   *  options anymore. */
  readonly scheduleCatalog?: () => Promise<ScheduleCatalogStatus>
  /** Ticket 048: the feedback receipts + the two named actions (submit / verify — never resubmit). */
  readonly feedback?: () => FeedbackStatus
  readonly feedbackSubmit?: (request: { readonly action: 'submit', readonly text: string, readonly code?: string, readonly stage?: string, readonly correlation?: string }) => Promise<FeedbackReceiptView>
  readonly feedbackVerify?: (request: { readonly action: 'verify', readonly requestId: string }) => Promise<FeedbackReceiptView>
  readonly sessionApprovalAnswer?: (request: { readonly matterRef: string, readonly requestId: string, readonly outcome: 'allowed-once' | 'rejected', readonly grantScopes?: readonly ApprovalGrantScope[], readonly capabilityLease?: boolean }) => Promise<ApprovalAnswerOutcome>
  readonly sessionApprovalWithdraw?: (request: { readonly matterRef: string, readonly requestId: string }) => Promise<ApprovalWithdrawOutcome>
  /** B03: revoke one recorded approval grant — the local-system runner (Response), assembled
   *  by app-service; absent keeps the stable device-local denial. */
  readonly approvalGrantRevoke?: (request: ApprovalGrantRevokeRequest) => Promise<Response>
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
  /** Ticket 033: preview layout switch + the controlled external-link entry + typed tool results. */
  readonly artifactFullscreen?: (request: { readonly on: boolean }) => ArtifactFullscreenOutcome
  /** Ticket 044: the separate preview window (explicit actions only; same loaded version). */
  readonly artifactWindowOpen?: () => Promise<ArtifactWindowOutcome>
  readonly artifactWindowClose?: () => ArtifactWindowOutcome
  readonly externalLinkOpen?: (raw: string) => Promise<ExternalLinkOutcome>
  readonly companionBrowserAction?: (request: CompanionBrowserRequest) => Promise<CompanionBrowserOutcome>
  readonly appUpdaterAction?: (request: AppUpdaterActionRequest) => Promise<AppUpdaterActionOutcome>
  readonly toolResults?: () => ToolResultsStatus
  /** Ticket 021: the read-only search over local matters and base session content. */
  readonly search?: (request: { readonly query: string }) => Promise<SearchOutcome>
  /** Ticket 022: the action-need-partitioned matter list, derived in main on every read. */
  readonly matterList?: () => MatterListState
  /** Ticket 024: the current matter's side chats and their four acts. */
  readonly sideChats?: () => SideChatsStatus
  readonly sideChatCreate?: (request: { readonly matterRef: string }) => Promise<SideChatCreateOutcome>
  readonly sideChatSend?: (request: { readonly sideChatId: string, readonly text: string }) => Promise<SideChatSendOutcome>
  readonly sideChatRead?: (request: { readonly sideChatId: string }) => Promise<SideChatReadOutcome>
  readonly sideChatReturn?: (request: { readonly sideChatId: string, readonly text: string }) => Promise<SideChatReturnOutcome>
  /** Ticket 027: matter edit drafts over adopted-workspace files — view + five acts. */
  readonly editDrafts?: (caller?: DraftCallerScope) => EditDraftStatus
  readonly editDraftPrepareCreate?: (request: { readonly referenceId: string, readonly matterRef: string }) => Promise<EditDraftCreatePreparation>
  readonly editDraftUpdate?: (request: { readonly draftId: string, readonly proposedText: string, readonly caller?: DraftCallerScope }) => EditDraftUpdateOutcome
  readonly editDraftDiff?: (request: { readonly draftId: string, readonly caller?: DraftCallerScope }) => Promise<EditDraftDiffOutcome>
  readonly editDraftPrepareWriteback?: (request: { readonly draftId: string, readonly caller?: DraftCallerScope }) => Promise<EditDraftPrepareWritebackOutcome>
  readonly editDraftWriteback?: (request: { readonly draftId: string, readonly confirmationId?: string, readonly action?: 'undo', readonly caller?: DraftCallerScope }) => Promise<EditDraftWritebackOutcome>
  /** T-W3-04: the local review runner (already returns the route Response) and the protected
   *  confirm port. Absent keeps the named denial. */
  readonly excelDiffReview?: (request: ExcelDiffLocalRequest) => Promise<Response>
  readonly excelDiffConfirm?: (request: ExcelDiffConfirmPortRequest) => ExcelDiffConfirmOutcome
  /** Ticket 028: the project grouping (create / assign / unassign); read via the same slot. */
  /** Ticket 029: matter administration — archive/restore/batch/rename (view via the same slot). */
  readonly matterAdmin?: () => MatterAdminStatus
  readonly matterAdminArchive?: (request: { readonly matterRef: string, readonly ground: 'completed' | 'stopped' }) => MatterAdminOutcome
  readonly matterAdminRestore?: (request: { readonly matterRef: string }) => MatterAdminOutcome
  readonly matterAdminBatch?: (request: { readonly operation: 'archive' | 'restore' | 'pin' | 'unpin' | 'mark-read' | 'mark-unread', readonly targets: readonly string[], readonly ground?: 'completed' | 'stopped' }) => MatterBatchResult
  readonly matterAdminRename?: (request: { readonly matterRef: string, readonly title: string }) => MatterRenameResult
  /** Ticket 031: the run monitor (four axes from the session projection) + the run-log read. */
  readonly runMonitor?: () => Promise<RunMonitorView>
  readonly runLogRead?: (request: { readonly workspaceRoot: string, readonly path: string, readonly fromLine?: number, readonly expectVersion?: string, readonly expectBytes?: number }) => Promise<RunLogOutcome>
  /** Ticket 032: the plan deliverable + the two-stage step dispatch. */
  readonly plans?: () => PlansStatus
  readonly planCreate?: (request: { readonly matterRef: string, readonly title: string, readonly steps: readonly string[] }) => PlanOutcome
  readonly planAccept?: (request: { readonly planId: string }) => PlanOutcome
  readonly planUpdate?: (request: { readonly planId: string, readonly title: string, readonly steps: readonly string[] }, admittedMatterRef?: string) => PlanOutcome
  readonly planPrepareStep?: (request: { readonly planId: string, readonly stepNo: number }) => PlanStepOutcome
  readonly planExecuteStep?: (request: { readonly planId: string, readonly stepNo: number, readonly confirmationId?: string }) => Promise<PlanStepExecuteOutcome>
  /** Ticket 046: the eleven leaf rows, already classified by main. */
  readonly settingsLeaves?: () => readonly SettingsLeaf[]
  /** B03 (ADR-0526): the runtime-capabilities read half; absent answers the named unavailable. */
  readonly runtimeCapabilities?: () => RuntimeCapabilitiesStatus
  /** Ticket 020/047: the device preferences read + save halves (eight items, one record). */
  readonly preferences?: () => PreferencesStatus
  readonly preferencesSave?: (request: Partial<PreferencesStatus['requested']>) => PreferencesStatus | undefined
  /** C14 (ADR-0546 B3): the session-title rename act — main forwards the admitted ask over its
   *  bridge to the base's own `session/title` durable event. A metadata write; absent ⇒ the
   *  route answers its own unavailable code. */
  readonly sessionTitle?: (request: { readonly matterRef: string, readonly title: string }) =>
    | { readonly state: 'renamed' | 'refused', readonly code: string | null }
    | Promise<{ readonly state: 'renamed' | 'refused', readonly code: string | null }>
  /** ADR-0334: the instance credential surface. Both directions are main-owned: describe never
   *  carries a value, set is write-only, and the assembly refuses while no identity session
   *  exists (a signed-out app must not accept secrets). Absent ⇒ the route answers its own
   *  unavailable code. */
  readonly credentials?: (request: { readonly action: 'describe' | 'set' | 'unset', readonly name: string, readonly value?: string }) =>
    | { readonly state: 'read', readonly entries: readonly CredentialEntryView[] }
    | { readonly state: 'saved', readonly name: string }
    | { readonly state: 'removed', readonly name: string }
    | { readonly state: 'refused', readonly code: string, readonly retryable: boolean }
    | Promise<
      | { readonly state: 'read', readonly entries: readonly CredentialEntryView[] }
      | { readonly state: 'saved', readonly name: string }
      | { readonly state: 'removed', readonly name: string }
      | { readonly state: 'refused', readonly code: string, readonly retryable: boolean }
    >
  /** ADR-0339: the saved-model-routes port (list / save-route / remove-route / test-connection);
   *  distinct from the read-only `modelConfig` leaf (Ticket 017) above. */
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
  }) => ModelConfigOutcome | Promise<ModelConfigOutcome>
  /** Ticket 006: stop/resume and the pending-item edits. */
  readonly sessionStop?: (request: { readonly matterRef: string, readonly subSessionId?: string }) => Promise<SessionControlOutcome>
  readonly sessionResume?: (request: { readonly matterRef: string, readonly workspaceRoot: string }) => Promise<SessionControlOutcome>
  readonly pendingUpdate?: (request: { readonly action: 'edit', readonly itemId: string, readonly text: string } | { readonly action: 'remove', readonly itemId: string }, matterRef: string) => { readonly ok: boolean, readonly code?: string }
  /** Ticket 008: queue-item edit/remove; absent keeps an honest refusal. */
  readonly queueItemUpdate?: (request: { readonly action: 'edit', readonly itemId: string, readonly text: string } | { readonly action: 'remove', readonly itemId: string }, matterRef: string) => QueueItemOutcome | Promise<QueueItemOutcome>
  /** Ticket 003: the two halves of the attempt bookkeeping — open/close it, and ask the custodian. */
  readonly draftBeginAttempt?: (request: { readonly draftId: string, readonly correlation: string, readonly prepared?: DraftConversionRequest }) => boolean
  readonly draftMarkDispatched?: (request: { readonly draftId: string, readonly correlation: string }) => boolean
  readonly draftNoteAttempt?: (request: { readonly draftId: string, readonly correlation: string, readonly state: 'unknown' | 'failed' }) => void
  readonly draftNoteMatchingAttempt?: (request: { readonly draftId: string, readonly correlation: string, readonly state: 'failed' }) => boolean
  /** Ask the same request what happened. Absent → the answer stays unknown (never auto-settled). */
  readonly reconcileDraftCreation?: (request: { readonly draftId: string, readonly correlation: string }) =>
    | { readonly state: 'settled', readonly matterRef: string }
    | { readonly state: 'unknown', readonly code: string }
    | { readonly state: 'failed', readonly code: string }
  /** Ticket 011: the Sage-owned link state (associations + trail + defaults), read-only here. */
  readonly matterLinks?: () => MatterLinkState
  readonly admitMatterLink?: (request: { readonly action: 'link' | 'unlink' | 'set-default', readonly matterRef: string, readonly workspaceRef?: string }) => Promise<MatterLinkState & { readonly code?: string }>
  /** Ticket 011: re-verify the matter's default environment right before a dispatch. Returning a
   *  refusal blocks that dispatch; the pipeline is not reached at all. */
  readonly verifyEnvironment?: (request: { readonly intent: SageDispatchIntent }) => { readonly ok: true } | { readonly ok: false, readonly code: 'environment-unavailable' } | Promise<{ readonly ok: true } | { readonly ok: false, readonly code: 'environment-unavailable' }>
  /** Ticket 025: the single-card pre-execution confirmation (US-124~128). Absent keeps every
   *  dispatch path at its pre-025 shape; present makes a valid, unconsumed confirmation the
   *  necessary condition for each external-effect dispatch (the retry probe is not one). */
  readonly actionConfirmations?: ActionConfirmationsWiring
  /** T-W6-01: the controlled chat business-action prepare port. Absent = honest refusal. */
  readonly prepareBusinessAction?: (intent: BusinessActionIntentV1) =>
    | { readonly state: 'prepared', readonly card: ApprovalCardView }
    | { readonly state: 'refused', readonly code: string }
  readonly authLifecyclePorts?: AuthLifecyclePorts
}

/** The custody intent a confirmed draft produces; one home so prepare and convert fingerprint
 *  the exact same action (ticket 025). */
function conversionIntent(request: DraftConversionRequest): SageActionIntentV2 {
  return {
    matterId: request.matterId,
    revisionId: request.revisionId,
    actionType: 'create-matter',
    actionScope: 'revision',
    payload: request.payload,
    origin: 'renderer-action',
  }
}

/** Readiness denials: a missing provider, not a refused action. Their `retryable:true` means
 * "ask again once the prerequisite exists", never "fire the same action again now" (US-120/121). */
const NOT_READY_CODES: ReadonlySet<string> = new Set([
  'identity-unavailable',
  'compatibility-unknown',
  'registry-unavailable',
  'capability-unavailable',
  'persistence-unavailable',
  // Ticket 011: the matter's chosen environment is gone or unlinked. The dispatch is blocked and
  // the surface prompts — nothing slides to another workspace.
  'environment-unavailable',
  // ADR-0390 D5: the two store failures the user can only wait out. Their renderer copy says
  // "not ready yet"; leaving them out of this set would project `failed` instead, so the same
  // refusal would read as a hard failure on screen and as retryable in the body. One fact, one
  // state.
  'matter-store-io-unavailable',
  'matter-store-storage-busy',
])

/** Classify one pipeline result for the surface. Unknown is its own state because the shell cannot
 * tell whether the effect happened, and must offer 核对 rather than a replay. */
function commandStatus(result: CommandResult): ServiceCommandStatus {
  if ('receiptRef' in result || 'availability' in result) {
    return { correlation: result.correlation, outcome: 'settled', code: null, retryable: false }
  }
  const outcome: ServiceCommandOutcome = result.code === 'outcome-unknown'
    ? 'unknown'
    : NOT_READY_CODES.has(result.code) ? 'not-ready' : 'failed'
  return { correlation: result.correlation, outcome, code: result.code, retryable: result.retryable }
}

/** Route one session-core mutation through the asynchronous authority entry. This slice has no
 * dispatch port by construction, so even a complete pre-dispatch test harness cannot reach a raw
 * session provider through the product service. */
type SessionCoreProtectedEffectOperation =
  | 'session.send'
  | 'session.stop'
  | 'session.resume'
  | 'session.pending.edit'
  | 'session.pending.remove'
  | 'session.queue.edit'
  | 'session.queue.remove'
  | 'session.clarification.answer'
  | 'session.edits.save'
  | 'session.edits.resend'
  | 'session.edits.verify'
  // C14 (ADR-0546 B3): the session-title rename — a session-core effect because the title is
  // Session-bound Host state written through the base's own durable event, same family as the
  // pending/queue edits (never a second title home beside the matter goal).
  | 'session.title.rename'
  | 'session.message-flags.flag'
  | 'session.message-flags.unflag'
  | 'session.plan-mode.switch'
  | 'session.approval.answer'
  | 'session.approval.withdraw'
  // T4: the two dsh-schedule management writes. Create binds the admitted matter's session;
  // delete removes a row the catalog actually listed — both are session-core effects because the
  // task store is Session-bound Host state, never device-local ledger data.
  | 'schedule.create'
  | 'schedule.delete'
  // ADR-0441 / B6: the two Playbook writes. They join the session-core family because they are
  // business commands over Sage-owned local state with the same caller/context/candidate/identity
  // chain — not a fourth kind of authority.
  | 'playbook.save'
  | 'playbook.update'
  | 'playbook.delete'
  | 'playbook.run'
  | 'session.attachment.upload'
  | 'session.attachment.cancel'
  // Ticket 024's side chats had no admission at all: the four providers called `options.sideChat*`
  // directly, so any frame-bearing caller could create a side chat under any `matterRef` and read
  // or write any `sideChatId`. They now ride this union like every sibling; none is registered in
  // ACTION_AUTHORITY_TABLE yet, so each answers `protected-effect-unavailable` before its port.
  | 'session.side-chat.create'
  | 'session.side-chat.send'
  | 'session.side-chat.read'
  | 'session.side-chat.return'
  | 'edit-drafts.update'
  | 'plan.create'
  | 'plan.accept'
  | 'plan.prepare-step'
  | 'external-link.open'
  | 'workspace.adopt'
  | 'workspace.mutate'
  | 'attachment.pick'
  | 'attachment.adopt'
  | 'edit-drafts.prepare-writeback'
  | 'actions.prepare'
  | 'session.selections.select'
  | 'session.selections.clear'
  | 'artifact.close'
  | 'artifact.fullscreen'
  | 'artifact.window.open'
  | 'artifact.window.close'
  | 'preferences.save'
  | 'feedback.submit'
  | 'feedback.verify'
  | 'edit-drafts.writeback'
  | 'matter.intake.clip-archive'
  | 'matter.intake.downloads-import'
  | 'excel-diff.confirm'
  | 'plan.execute-step'

async function admitSessionCoreProtectedEffect(
  options: ServiceOptions,
  operation: SessionCoreProtectedEffectOperation,
  candidate: SessionCoreProtectedEffectCandidate,
  payload: Readonly<Record<string, unknown>>,
): Promise<ProtectedEffectAdmissionResult> {
  const correlation = options.protectedEffectCorrelation?.() ?? randomUUID()
  return admitProtectedEffect({
    intent: {
      family: 'session-core',
      // ADR-0288: the operation identity is service-issued and per-request unique. The caller
      // correlation stays the correlation (it may be a constant binding ref); reusing it as the
      // requestId would mint the same attempt identity for every request of one caller.
      requestId: randomUUID(),
      operation,
      candidate,
      payload,
    },
    correlation,
    ports: options.protectedEffectPorts ?? {},
  })
}

function protectedEffectFailureCode(result: ProtectedEffectAdmissionResult): string {
  return result.state === 'dispatched' ? 'protected-effect-outcome-unknown' : result.code
}

/** P1-T4 (ADR-0370): stop/resume are control acts over the session family, not published
 *  compatibility targets. Their target / registry publication is still the open P0-5 ticket, so
 *  the full protected-effect chain cannot pass for them: its target and registry steps have no
 *  entry and would answer `protected-effect-unavailable` even for an authorized caller. The gate
 *  here is the session family's own front authority chain (caller → context → candidate →
 *  identity/policy); once it allows, the injected channel port performs the effect and owns every
 *  named outcome. `dispatched` is unreachable without a dispatch step, and this helper never
 *  claims it. A missing port is an assembly gap and answers with its own named code. */
async function runSessionControl(
  options: ServiceOptions,
  operation: 'session.stop' | 'session.resume',
  matterRef: string,
  run: (() => Promise<SessionControlOutcome>) | undefined,
  codes: { readonly unavailable: string, readonly unknown: string },
): Promise<SessionControlOutcome> {
  const precheck = await admitSessionCorePrecheck({
    intent: {
      family: 'session-core',
      requestId: randomUUID(),
      operation,
      candidate: { kind: 'matter', matterRef },
      payload: {},
    },
    correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
    ports: options.protectedEffectPorts ?? {},
  })
  if (precheck.state !== 'allowed') {
    return {
      state: 'refused',
      code: protectedEffectFailureCode(precheck),
      paused: false,
      drained: [],
      consumed: [],
      dispatched: [],
    }
  }
  if (run === undefined) {
    return { state: 'refused', code: codes.unavailable, paused: false, drained: [], consumed: [], dispatched: [] }
  }
  try {
    return await run()
  } catch {
    // The effect may have landed before the transport failed: stop persists the pause before it
    // cancels, and resume may already have dispatched earlier items. Name the unsettled outcome
    // and read the live pause projection instead of inventing a settled one. The three item
    // arrays stay empty because this layer has no authority to reconstruct them.
    let paused = false
    try {
      paused = (await options.sessionChannel?.())?.paused ?? false
    } catch {
      // The projection read can fail for the same transport reason; the named code still stands.
    }
    return { state: 'refused', code: codes.unknown, paused, drained: [], consumed: [], dispatched: [] }
  }
}

async function admitMatterGovernanceProtectedEffect(
  options: ServiceOptions,
  operation: 'matter.admin.archive' | 'matter.admin.restore' | 'matter.admin.batch' | 'matter.admin.rename',
  candidate: { readonly kind: 'matter', readonly matterRef: string } | { readonly kind: 'active-session' },
  payload: Readonly<Record<string, unknown>>,
): Promise<MatterGovernanceAdmissionResult> {
  const correlation = options.protectedEffectCorrelation?.() ?? randomUUID()
  return admitMatterGovernanceEffect({
    intent: {
      family: 'matter-governance',
      // The same per-request identity rule the session family follows (ADR-0288): the caller
      // correlation stays the correlation; the requestId is service-issued per request.
      requestId: randomUUID(),
      operation,
      candidate,
      payload,
    },
    correlation,
    ports: options.matterGovernancePorts ?? {},
  })
}

function matterGovernanceFailureCode(result: MatterGovernanceAdmissionResult): string {
  return result.state === 'dispatched' ? 'protected-effect-outcome-unknown' : result.code
}

/** B2 (D3): the main-owned precheck the two confirmation routes run before they touch the draft
 *  store. It evaluates the family's front steps (caller → device context → candidate →
 *  identity-policy → frame) over the same `draftCustodyPorts`, so a missing caller, session,
 *  frame, grant or authority refuses by name before any draft read, card mint/spend or Attempt.
 *  `convert` adds the layered creation grant (D2b). Returns the staged denial to surface, or
 *  `undefined` when the route may proceed. */
async function precheckDraftConversion(
  options: ServiceOptions,
  operation: 'draft.prepare-confirm' | 'draft.convert' | 'draft.kickoff-plan',
  draftId: string,
): Promise<ProtectedEffectAdmissionFailure | undefined> {
  const correlation = options.protectedEffectCorrelation?.() ?? randomUUID()
  const result = await admitDraftConversionPrecheck({
    intent: {
      family: 'draft-custody',
      requestId: randomUUID(),
      operation,
      candidate: { kind: 'device-draft', draftId },
      payload: { draftId },
    },
    correlation,
    ports: options.draftCustodyPorts ?? {},
    ...(operation === 'draft.convert' ? { layeredOperations: ['create-matter'] } : {}),
  })
  return result.state === 'allowed' ? undefined : result
}

/** P0-5-T2a: map a non-dispatched admission onto the public DraftStatus, keeping its named
 *  cause when the admission produced one. A `dispatched` admission is handled by the caller
 *  (it answers with the receipt's own status); the defensive branch here never loses data. */
function refusalStatus(admission: DraftCustodyAdmissionResult): DraftStatus {
  const raw = 'code' in admission && typeof admission.code === 'string' ? admission.code : undefined
  // Only *named* causes travel. The generic `protected-effect-*` codes are already implied by
  // `state: 'unavailable'`; re-publishing them would widen the public contract without adding
  // information, and it made an unwired deployment look like a policy failure.
  const code = raw === undefined || raw.startsWith('protected-effect-') ? undefined : raw
  return code === undefined
    ? { state: 'unavailable', drafts: [] }
    : { state: 'unavailable', drafts: [], code }
}

async function admitDraftCustodyProtectedEffect(
  options: ServiceOptions,
  operation: 'draft.create' | 'draft.update' | 'draft.reconcile',
  payload: Readonly<Record<string, unknown>>,
): Promise<DraftCustodyAdmissionResult> {
  const correlation = options.protectedEffectCorrelation?.() ?? randomUUID()
  if (operation === 'draft.create') {
    return admitDraftCustodyEffect({
      intent: {
        family: 'draft-custody',
        requestId: randomUUID(),
        operation,
        candidate: { kind: 'device-draft' },
        payload,
      },
      correlation,
      ports: options.draftCustodyPorts ?? {},
    })
  }
  const draftId = typeof payload.draftId === 'string' ? payload.draftId : ''
  return admitDraftCustodyEffect({
    intent: {
      family: 'draft-custody',
      requestId: randomUUID(),
      operation,
      candidate: { kind: 'device-draft', draftId },
      payload,
    },
    correlation,
    ports: options.draftCustodyPorts ?? {},
  })
}

async function precheckLocalPlaybookWrite(
  options: ServiceOptions,
  operation: 'playbook.save' | 'playbook.update' | 'playbook.delete',
  request: unknown,
): Promise<Response | undefined> {
  if (options.protectedEffectPorts?.resolveIdentityPolicy !== undefined && options.activeMatterContext?.()?.state === 'active') {
    const precheck = await admitSessionCorePrecheck({
      intent: {
        family: 'session-core',
        requestId: randomUUID(),
        operation,
        candidate: { kind: 'active-session' },
        payload: request === null ? {} : { ...(request as Record<string, unknown>) },
      },
      correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
      ports: options.protectedEffectPorts,
    })
    if (precheck.state !== 'allowed') {
      return serviceJson({ state: 'refused', code: protectedEffectFailureCode(precheck) } satisfies PlaybookOutcome, 200)
    }
    return undefined
  }
  if (options.authLifecyclePorts !== undefined) {
    const admission = await admitAuthLifecycle({
      operation,
      correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
      ports: options.authLifecyclePorts,
    })
    if (admission.state !== 'admitted') {
      return serviceJson({ state: 'refused', code: admission.code } satisfies PlaybookOutcome, 200)
    }
  }
  return undefined
}

async function precheckAuthLifecycleRoute(
  options: ServiceOptions,
  operation: Extract<AuthLifecycleOperation, 'auth.login' | 'auth.logout'>,
): Promise<Response | undefined> {
  if (options.authLifecyclePorts === undefined) return undefined
  const admission = await admitAuthLifecycle({
    operation,
    correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
    ports: options.authLifecyclePorts,
  })
  if (admission.state === 'admitted') return undefined
  return serviceJson({
    code: admission.code,
    stage: admission.stage,
    retryable: admission.retryable,
    correlation: admission.correlation,
  }, 200)
}

/** Ticket 030: classify the main-observed roster once. A failed row keeps its own state and loses
 *  the base's free text — the surface receives a code it owns wording for (no paths or secrets). */
function capabilityStatus(observation: RuntimeEffectiveObservation | undefined): CapabilityStatus {
  const external = { state: 'not-wired' as const, reason: 'capability-registry-unavailable' as const }
  if (observation === undefined) {
    return { source: 'runtime-effective', observed: false, reason: 'observation-not-read', agentPresets: [], external }
  }
  if (observation.kind === 'unavailable') {
    return { source: 'runtime-effective', observed: false, reason: observation.reason, agentPresets: [], external }
  }
  return {
    source: 'runtime-effective',
    observed: true,
    reason: null,
    agentPresets: observation.presets.map((preset) => preset.broken === undefined
      ? { id: preset.id, state: 'enabled' as const, reason: null }
      : { id: preset.id, state: 'configured-not-enabled' as const, reason: 'preset-failed-to-activate' as const }),
    external,
  }
}

/** T09: Repo Wiki projects are a projection of the real workspace read. A workspace with no
 *  generated wiki is `ungenerated` with real zero counts; no fabricated example rows. */
function withRepoWikiProjects(readout: ReadoutState, workspaces: WorkspaceListStatus): ReadoutState {
  if (readout.knowledge.state !== 'read') return readout
  const existingMap = new Map(readout.knowledge.repoWiki.projects.map((p) => [p.workspaceId, p]))
  const projects = workspaces.state === 'read'
    ? workspaces.entries.map((entry) => existingMap.get(entry.workspaceId) ?? ({
      workspaceId: entry.workspaceId,
      title: entry.title,
      status: 'ungenerated' as const,
      pageCount: 0,
      cardCount: 0,
    }))
    : []
  return { ...readout, knowledge: { ...readout.knowledge, repoWiki: { projects } } }
}

function localSystemFallback(code: string): () => Promise<Response> {
  return async () => serviceJson({ code, stage: 'local-system', retryable: true, correlation: randomUUID() }, 200)
}

export function createUnavailableFirstService(runtime: SageViewState | null, options: ServiceOptions = {}): ServiceProviders {
  const snapshot = options.authSnapshot ?? (() => ({ status: 'signed-out' as const, displayName: null }))
  let lastCommand: ServiceCommandStatus | null = null
  let lastAdoption: WorkspaceAdoptOutcome | null = null
  let lastMutation: WorkspaceMutationOutcome | null = null
  let lastCandidates: FileCandidateStatus | null = null
  let lastReferenceUse: FileReferenceUse | null = null
  // Ticket 026: an unassembled readout says so in its own fields rather than showing empty rows.
  const fallbackReadout: ReadoutState = {
    visibility: { organizationRef: null, organizationNote: 'policy-unreadable', responsiblePartyRoleRef: null, matterNote: 'projection-absent' },
    plugins: { state: 'unavailable', code: 'inventory-not-read', components: [], observation: { loaderPhase: null, runtimeGeneration: null, bootIdShort: null } },
    knowledge: { state: 'unavailable', reason: 'knowledge-store-unavailable' },
    collaboration: { state: 'unavailable', reason: 'collaboration-store-unavailable' },
    diagnostics: { appVersion: null, build: null, harnessVersion: null, protocolVersion: null, profileGeneration: null, manifestSha256Short: null, manifestVerified: false, dataRoot: '', lastError: null },
  }
  /**
   * Who is calling, for the four id-addressed edit-draft routes.
   *
   * Three distinct facts, and collapsing any two of them is the bug an adversarial review found:
   *
   *   - no port at all      → `no-context`. Fixture and test assemblies have no context concept;
   *                           the id alone resolves, exactly as before this gate existed.
   *   - context says active → `matter`, the caller's own matter.
   *   - context says inactive / unavailable → `no-matter`. This is reachable in production: a
   *                           token refresh invalidates the active matter context (index.ts:1262)
   *                           before the same request reaches dispatch, and clear-default does the
   *                           same. These four routes never pass projection-read admission, so
   *                           this gate is the only one they meet — and a request that cannot name
   *                           its caller's matter must fail closed, not skip the gate.
   */
  const callerScope = (): DraftCallerScope => {
    const port = options.activeMatterContext
    if (port === undefined) return { kind: 'no-context' }
    const active = port()
    return active.state === 'active'
      ? { kind: 'matter', matterRef: active.matterId }
      : { kind: 'no-matter' }
  }
  const defaultSendIdempotency = options.sessionSendIdempotency ?? createSessionSendIdempotencyLedger()
  return {
    ...(options.runProjectionRead === undefined ? {} : { runProjectionRead: options.runProjectionRead }),
    // T02: without the main-assembled runner the local-system route answers its stable denial —
    // never a synthesized runtime/auth/display fact.
    bootstrapRead: options.bootstrapRead ?? localSystemFallback('bootstrap-unavailable'),
    devicePreferencesRead: options.devicePreferencesRead ?? localSystemFallback('device-preferences-unavailable'),
    settingsRead: options.settingsRead ?? localSystemFallback('settings-unavailable'),
    settingsWrite: options.settingsWrite ?? localSystemFallback('settings-unavailable'),
    knowledgeWrite: options.knowledgeWrite ?? localSystemFallback('knowledge-store-unavailable'),
    knowledgeRead: options.knowledgeRead ?? localSystemFallback('knowledge-store-unavailable'),
    importSourcePick: options.importSourcePick ?? (async (): Promise<Response> => serviceJson({ state: 'refused', code: 'source-pick-unavailable' }, 200)),
    skillSourcePick: options.skillSourcePick ?? (async (): Promise<Response> => serviceJson({ state: 'refused', code: 'source-pick-unavailable' }, 200)),
    acceptanceDecide: options.acceptanceDecide ?? localSystemFallback('acceptance-store-unavailable'),
    notificationWrite: options.notificationWrite ?? localSystemFallback('notification-store-unavailable'),
    approvalGrantRevoke: options.approvalGrantRevoke ?? localSystemFallback('approval-grants-unavailable'),
    automationWrite: options.automationWrite ?? localSystemFallback('automation-store-unavailable'),
    domainWrite: options.domainWrite ?? localSystemFallback('domain-store-unavailable'),
    diagnosticsExport: options.diagnosticsExport ?? localSystemFallback('diagnostics-unavailable'),
    diagnosticsOpenCrashDumps: options.diagnosticsOpenCrashDumps ?? localSystemFallback('diagnostics-unavailable'),
    attentionRead: options.attentionRead ?? localSystemFallback('attention-unavailable'),
    repoWikiGenerate: options.repoWikiGenerate ?? localSystemFallback('repo-wiki-store-unavailable'),
    pickWorkspace: options.pickWorkspace ?? localSystemFallback('workspace-pick-unavailable'),
    artifactVersions: options.artifactVersions ?? localSystemFallback('artifact-versions-unavailable'),
    artifactDiff: options.artifactDiff ?? localSystemFallback('artifact-versions-unavailable'),
    attachmentThumbnail: options.attachmentThumbnail ?? localSystemFallback('attachment-thumbnail-unavailable'),
    collaborationWrite: options.collaborationWrite ?? localSystemFallback('collaboration-store-unavailable'),
    extensionsRead: options.extensionsRead ?? localSystemFallback('extensions-store-unavailable'),
    extensionsCatalogRead: options.extensionsCatalogRead ?? localSystemFallback('plugin-catalog-unavailable'),
    pluginInstallRead: options.pluginInstallRead ?? localSystemFallback('plugin-install-unavailable'),
    pluginInstallWrite: options.pluginInstallWrite ?? localSystemFallback('plugin-install-unavailable'),
    mcpRead: options.mcpRead ?? localSystemFallback('mcp-store-unavailable'),
    mcpWrite: options.mcpWrite ?? localSystemFallback('mcp-store-unavailable'),
    expertsRead: options.expertsRead ?? localSystemFallback('expert-directory-store-unavailable'),
    expertsWrite: options.expertsWrite ?? localSystemFallback('expert-directory-store-unavailable'),
    teamsRead: options.teamsRead ?? localSystemFallback('expert-directory-store-unavailable'),
    teamsWrite: options.teamsWrite ?? localSystemFallback('expert-directory-store-unavailable'),
    memoryRead: options.memoryRead ?? localSystemFallback('memory-store-unavailable'),
    memoryWrite: options.memoryWrite ?? localSystemFallback('memory-store-unavailable'),
    workspaceRulesRead: options.workspaceRulesRead ?? localSystemFallback('workspace-rules-unavailable'),
    workspaceRulesWrite: options.workspaceRulesWrite ?? localSystemFallback('workspace-rules-unavailable'),
    storefrontDraftWrite: options.storefrontDraftWrite ?? localSystemFallback('storefront-draft-unavailable'),
    reviewRead: options.reviewRead ?? localSystemFallback('review-store-unavailable'),
    reviewWrite: options.reviewWrite ?? localSystemFallback('review-store-unavailable'),
    knowledgeGraphRead: options.knowledgeGraphRead ?? localSystemFallback('knowledge-graph-unavailable'),
    knowledgeGraphWrite: options.knowledgeGraphWrite ?? localSystemFallback('knowledge-graph-unavailable'),
    inboxChannelsRead: options.inboxChannelsRead ?? localSystemFallback('inbox-channels-unavailable'),
    inboxChannelsWrite: options.inboxChannelsWrite ?? localSystemFallback('inbox-channels-unavailable'),
    inboxMessagesRead: options.inboxMessagesRead ?? localSystemFallback('inbox-messages-unavailable'),
    inboxMessagesWrite: options.inboxMessagesWrite ?? localSystemFallback('inbox-messages-unavailable'),
    cloudCommerceRead: options.cloudCommerceRead ?? (async () => Response.json({ state: 'refused', code: 'cloud-not-configured' })),
    cloudCommerceAction: options.cloudCommerceAction ?? (async () => Response.json({ state: 'refused', code: 'cloud-not-configured' })),
    billingRead: options.billingRead ?? localSystemFallback('billing-unavailable'),
    billingWrite: options.billingWrite ?? localSystemFallback('billing-unavailable'),
    async readBlockedState(): Promise<Response> {
      return serviceJson({
        code: 'projection-read-unavailable',
        stage: 'read-policy',
        retryable: true,
        correlation: randomUUID(),
      }, 200)
    },
    async readState(): Promise<Response> {
      const snap = snapshot()
      const activeContext = options.activeMatterContext?.()
        ?? { state: 'unavailable' as const, contextGeneration: null }
      // CTX-01C (ADR-0324): the device aggregation read also serves while the context is
      // inactive. Matter-scoped providers refuse to run outside an admitted matter scope
      // (their scopedMatterRef throws by design), so the inactive assembly answers each such
      // slot with its own unavailable face instead of running the provider. Only the explicit
      // 'inactive' state takes this path — an absent context port (fixture/test assemblies)
      // keeps calling every provider exactly as before.
      const runMatterScoped = activeContext.state !== 'inactive'
      const scopedOr = <T>(read: (() => T) | undefined, fallback: T): T =>
        runMatterScoped && read !== undefined ? read() : fallback
      const modelConfigRead = options.modelConfig?.()
      const [
        modelConfig,
        workspaces,
        sessionClarifications,
        inputSelections,
        sessionPlanMode,
        sessionApprovals,
        modelQueue,
        terminal,
        jobs,
        scheduleCatalog,
        runMonitorRaw,
        sessionChannel,
        toolsCatalog,
      ] = await Promise.all([
        (async () => {
          const status = modelConfigRead === undefined
            ? { source: 'settings-describe' as const, state: 'unavailable' as const, reason: 'not-read' as const, writable: null, hasDocument: null, namespaces: [], connectivityTest: 'untested' as const }
            : await modelConfigRead
          const metrics = options.routeMetricsRead?.()
          const presetMetrics = options.agentPresetMetricsRead?.()
          const routing = options.routingRead?.()
          // A17: an unreadable ledger is `null` on the status, never an empty table; an unreadable
          // policy is `unavailable`, never an empty rule list.
          return {
            ...status,
            ...(metrics === undefined ? {} : { routeMetrics: metrics }),
            ...(presetMetrics === undefined ? {} : { agentPresetMetrics: presetMetrics }),
            ...(routing === undefined ? {} : { routing }),
          }
        })(),
        options.workspaceList?.() ?? Promise.resolve({
          source: 'workspace-follow' as const, state: 'unavailable' as const, reason: 'not-read' as const,
          entries: [], order: [], archivedSessions: 0, frames: 0, unapplied: 0,
        }),
        scopedOr(options.sessionClarifications, Promise.resolve({ state: 'unavailable' as const, pending: [], deferred: [], receipts: [], code: null, at: null })),
        scopedOr(options.inputSelections, Promise.resolve({ state: 'unavailable' as const, skills: [], skillsNote: null, plugins: [], pluginsNote: null, selected: [], code: 'input-selections-unavailable', at: null })),
        scopedOr(options.sessionPlanMode, Promise.resolve({ state: 'unavailable' as const, reason: 'plan-mode-provider-unavailable', active: null, pending: false })),
        scopedOr(options.sessionApprovals, Promise.resolve({ state: 'unavailable' as const, pending: [], lapsed: [], receipts: [], code: 'approval-relay-unavailable', at: null })),
        scopedOr(options.modelQueue, Promise.resolve({ state: 'unavailable' as const, verdict: 'idle' as const, retries: [], verifyOnly: false, reason: 'model-queue-provider-unavailable', at: null })),
        scopedOr(options.terminal, Promise.resolve({ state: 'unavailable' as const, reason: 'terminals-provider-unavailable', terminals: [] })),
        scopedOr(options.jobs, Promise.resolve({ state: 'unavailable' as const, reason: 'jobs-provider-unavailable', jobs: [] })),
        (options.scheduleCatalog?.() ?? Promise.resolve({ state: 'unavailable' as const, reason: 'schedule-provider-unavailable', entries: [] } satisfies ScheduleCatalogStatus))
          .catch((): ScheduleCatalogStatus => ({ state: 'unavailable' as const, reason: 'schedule-provider-failed', entries: [] })),
        scopedOr<Promise<RunMonitorView | null>>(options.runMonitor, Promise.resolve(null)),
        scopedOr(options.sessionChannel, Promise.resolve({
          state: 'unavailable' as const, sessionId: null, execution: 'idle' as const, lastTurnEnd: null, lastTurnEndEdge: null,
          turnProcess: { durationMs: null, endedAt: null, iterations: null, fileWrites: [] },
          contextUsage: null,
          reply: { text: null, endKind: null, failed: false, actions: [] },
          transcript: [], turns: [], reconciled: false, streamBroken: false, code: null, records: 0, unapplied: 0,
          paused: false, pending: [],
          queue: { state: 'unavailable' as const, occurrences: [], reason: 'session-channel-unavailable' },
        })),
        options.toolsCatalog?.() ?? Promise.resolve({ state: 'unavailable' as const, source: 'tools-catalog' as const, code: 'tools-catalog-unavailable' }),
      ])
      const rawReadout = options.readout?.({ lastCommand }) ?? fallbackReadout
      const readout = withRepoWikiProjects(rawReadout, workspaces)
      const state: SageServiceState = {
        service: {
          status: 'unavailable',
          // Spec §6: identity established once a session exists (signed-in) or is being established (pending).
          reason: snap.status === 'signed-out' ? 'identity-unavailable' : 'authenticated',
          auth: { status: snap.status, displayName: snap.displayName },
          correlation: randomUUID(),
          command: lastCommand,
        },
        activeContext,
        matter: options.fixtureProjection?.() ?? null,
        capability: capabilityStatus(options.runtimeEffective?.()),
        modelConfig,
        workspaceAdoption: lastAdoption,
        workspaces,
        workspaceMutation: lastMutation,
        fileCandidates: lastCandidates,
        fileReferences: options.fileReferences?.() ?? [],
        fileReferenceUse: lastReferenceUse,
        readout,
        matterLinks: options.matterLinks?.() ?? { state: 'unavailable' as const, links: [], trail: [] },
        settingsLeaves: options.settingsLeaves?.() ?? [],
        runtimeCapabilities: options.runtimeCapabilities?.() ?? { state: 'unavailable' as const, code: 'runtime-capabilities-unavailable' as const },
        preferences: options.preferences?.() ?? { requested: DEFAULT_DISPLAY_PREFERENCE_VALUES, savedAt: null, effectiveTheme: null, systemDark: null, applies: 'live' },
        attachments: scopedOr(options.attachments, { state: 'unavailable' as const, items: [] }),
        artifacts: scopedOr(options.artifacts, { state: 'unavailable' as const, cards: [], preview: { state: 'closed' as const } }),
        sessionHistory: scopedOr(options.sessionHistory, { state: 'unavailable' as const, runs: [], hasMore: false, nextBeforeSeq: null, detail: null, at: null }),
        sessionClarifications,
        sessionAnchors: scopedOr(options.sessionAnchors, { state: 'unavailable' as const, anchors: [], located: null, code: null, at: null }),
        sessionEdits: scopedOr(options.sessionEdits, { state: 'read' as const, records: [], code: null, at: null }),
        sessionMessageFlags: scopedOr(options.sessionMessageFlags, { state: 'read' as const, flags: [], code: null, at: null }),
        inputSelections,
        sessionPlanMode,
        sessionApprovals,
        modelQueue,
        terminal,
        jobs,
        scheduleCatalog,
        toolsCatalog,
        feedback: options.feedback?.() ?? { state: 'read' as const, receipts: [] },
        matterList: options.matterList?.() ?? { state: 'unavailable' as const, code: 'matter-list-unavailable', items: [], counts: { all: 0, action: 0, inProgress: 0, acceptance: 0, completed: 0, cancelled: 0 } },
        usage: options.usage?.() ?? { state: 'unavailable' as const, reason: 'usage-provider-unavailable' },
        ...(options.localTokenLimits === undefined ? {} : { localTokenLimits: options.localTokenLimits() }),
        // R5: the acceptance read rides the same state poll as the artifact cards it decides on.
        acceptance: options.acceptance?.() ?? { state: 'unavailable' as const, reason: 'acceptance-store-unavailable' },
        // R10: records and the unread count they imply share one slot, so they cannot disagree.
        notifications: options.notifications?.() ?? { state: 'unavailable' as const, reason: 'notification-store-unavailable' },
        // R11: definitions, run ledger and the live timer fact; absent keeps the named store denial.
        automation: options.automation?.() ?? { state: 'unavailable' as const, reason: 'automation-store-unavailable' },
        // T9: tickets and the armed Source roster; absent keeps the named store denial.
        domain: options.domain?.() ?? { state: 'unavailable' as const, reason: 'domain-store-unavailable' },
        // ADR-0441 / B6: saved Playbooks and their runs. `unavailable` carries a reason, never
        // an empty list standing in for "the store could not be read".
        playbooks: options.playbooks?.() ?? { state: 'unavailable' as const, playbooks: [], reason: 'playbook-store-unavailable' },
        playbookRuns: options.playbookRuns?.() ?? [],
        // ADR-0439: tokens come from the very projection the session chip reads, so the chip and
        // this page can never disagree. `contextUsage === null` means the host sent nothing for
        // this turn — reported as unavailable with a reason, never as zero tokens.
        usageTokens: ((): UsageTokensStatus => {
          // `contextUsage` is a projection read from outside this process: absent, null and
          // malformed all mean "the host told us nothing". None of them is zero tokens.
          const usage = sessionChannel.contextUsage as { readonly pressureTokens?: unknown, readonly contextWindow?: unknown } | null | undefined
          if (usage === null || usage === undefined || typeof usage !== 'object') {
            return { state: 'unavailable', reason: sessionChannel.state === 'read' ? 'context-usage-unavailable' : 'session-channel-unavailable' }
          }
          const count = (value: unknown): number | null =>
            typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
          const pressureTokens = count(usage.pressureTokens)
          const contextWindow = count(usage.contextWindow)
          if (pressureTokens === null && contextWindow === null) {
            return { state: 'unavailable', reason: 'context-usage-unavailable' }
          }
          return {
            state: 'read',
            pressureTokens,
            contextWindow,
            readAt: new Date().toISOString(),
          }
        })(),
        sideChats: scopedOr(options.sideChats, { state: 'unavailable' as const, code: 'side-chat-unavailable', items: [] }),
        reviews: options.reviews?.() ?? { state: 'unavailable' as const, code: 'review-store-unavailable', reports: [], findings: [] },
        // S002: optional slot — absent means the composition has no onboarding read, and the
        // renderer reads absence as "not confirmed", never as "incomplete".
        ...(options.onboarding === undefined ? {} : { onboarding: options.onboarding() }),
        // Matter-scoped on the same three-way rule as the write gate (`callerScope()`):
        // no-context reads every record (fixture/test wiring), a selected matter reads only its
        // own, and a context with no matter reads nothing. The view carries `matterRef` and
        // `proposedText`, so handing back every record while one matter is selected published
        // other matters' draft *text* — a content leak, not a listing.
        editDrafts: callerScope().kind === 'no-matter'
          ? { state: 'unavailable' as const, drafts: [] }
          : (options.editDrafts?.(callerScope()) ?? { state: 'unavailable' as const, drafts: [] }),
        matterAdmin: options.matterAdmin?.() ?? { state: 'unavailable' as const, entries: [], trail: [], rename: null, batch: null },
        runMonitor: runMonitorRaw ?? { state: 'unavailable' as const, matterRef: null, steps: { state: 'unavailable' as const, lastTurnEnd: null, observedRecords: 0, reason: 'monitor-not-read' }, budget: { reserved: { state: 'unknown' as const, reason: 'usage-provider-unavailable' as const }, consumed: { state: 'unknown' as const, reason: 'usage-provider-unavailable' as const }, billed: { state: 'unknown' as const, reason: 'usage-provider-unavailable' as const } }, device: { state: 'unknown' as const, reason: 'device-binding-unavailable' as const }, background: { state: 'unknown' as const, reason: 'background-host-unavailable' as const }, context: { state: 'unknown' as const, reason: 'context-usage-unavailable' as const, compaction: 'unknown' as const } },
        plans: options.plans?.() ?? { state: 'unavailable' as const, plans: [], lastStepRun: null },
        sessionChannel,
        // ADR-0314: evaluated AFTER sessionChannel so the tool-result declarations come from the
        // fold THIS request refreshed — never the previous poll's stash (review finding: the
        // order previously sat before sessionChannel and only runMonitor's own read rescued it).
        toolResults: scopedOr(options.toolResults, { state: 'unavailable' as const, reason: 'tool-results-provider-unavailable' }),
        runtime,
      }
      return serviceJson(state, 200)
    },
    async selectActiveMatter(request: ActiveMatterSelectionRequest): Promise<Response> {
      const select = options.selectActiveMatter
      const outcome: ActiveMatterSelectionOutcome = select === undefined
        ? { state: 'refused', code: 'active-context-unavailable', retryable: true }
        : await select(request).catch((): ActiveMatterSelectionOutcome => ({
            state: 'refused',
            code: 'active-context-unavailable',
            retryable: true,
          }))
      return serviceJson(outcome, 200)
    },
    async adoptWorkspace(request?: WorkspaceAdoptRequest): Promise<Response> {
      const adopt = options.adoptWorkspace
      if (adopt === undefined && options.protectedEffectPorts?.resolveIdentityPolicy !== undefined) {
        const outcome: WorkspaceAdoptOutcome = {
          state: 'refused',
          code: protectedEffectFailureCode(await admitSessionCoreProtectedEffect(options, 'workspace.adopt', { kind: 'active-session' }, {})),
        }
        lastAdoption = outcome
        return serviceJson(outcome, 200)
      }
      let outcome: WorkspaceAdoptOutcome = adopt === undefined
        ? { state: 'refused', code: 'workspace-adoption-unavailable' }
        : { state: 'refused', code: 'workspace-adoption-failed' }
      if (adopt !== undefined) {
        try {
          outcome = await adopt(request)
        } catch {
          outcome = { state: 'refused', code: 'workspace-adoption-failed' }
        }
      }
      lastAdoption = outcome
      return serviceJson(outcome, 200)
    },
    async mutateWorkspace(request: WorkspaceMutationRequest): Promise<Response> {
      const mutate = options.mutateWorkspace
      if (mutate === undefined && options.protectedEffectPorts?.resolveIdentityPolicy !== undefined) {
        const outcome: WorkspaceMutationOutcome = {
          state: 'refused',
          kind: request.kind,
          code: protectedEffectFailureCode(await admitSessionCoreProtectedEffect(options, 'workspace.mutate', { kind: 'active-session' }, { kind: request.kind })),
        }
        lastMutation = outcome
        return serviceJson(outcome, 200)
      }
      let outcome: WorkspaceMutationOutcome = { state: 'refused', kind: request.kind, code: 'workspace-mutation-unavailable' }
      if (mutate !== undefined) {
        try {
          outcome = await mutate(request)
        } catch {
          outcome = { state: 'refused', kind: request.kind, code: 'workspace-mutation-failed' }
        }
      }
      lastMutation = outcome
      return serviceJson(outcome, 200)
    },
    async listFileCandidates(request): Promise<Response> {
      const provider = options.listFileCandidates
      const outcome: FileCandidateStatus = provider === undefined
        ? { state: 'refused', code: 'file-candidates-unavailable', entries: [], truncated: false, path: '' }
        : await provider(request).catch((): FileCandidateStatus => ({ state: 'refused', code: 'file-candidates-failed', entries: [], truncated: false, path: '' }))
      lastCandidates = outcome
      return serviceJson(outcome, 200)
    },
    async createFileReference(request): Promise<Response> {
      const provider = options.createFileReference
      const outcome: FileReferenceOutcome = provider === undefined
        ? { state: 'refused', code: 'file-reference-unavailable', reference: null }
        : await provider(request).catch((): FileReferenceOutcome => ({ state: 'refused', code: 'file-reference-failed', reference: null }))
      return serviceJson(outcome, 200)
    },
    async useFileReference(request): Promise<Response> {
      const provider = options.useFileReference
      const outcome: FileReferenceUse = provider === undefined
        ? { state: 'unknown', code: 'file-reference-unavailable', reference: null, text: null }
        : await provider(request).catch((): FileReferenceUse => ({ state: 'unknown', code: 'file-reference-failed', reference: null, text: null }))
      lastReferenceUse = outcome
      return serviceJson(outcome, 200)
    },
    async createDraft(request: { readonly rawInput: string }): Promise<Response> {
      // L1-C (ADR-0323): the route maps the dispatched receipt 1:1 — the DraftStatus contract has
      // no refusal code, so every non-dispatched path keeps its honest 'unavailable' status.
      const admission = await admitDraftCustodyProtectedEffect(options, 'draft.create', { rawInput: request.rawInput })
      const outcome: DraftStatus = admission.state === 'dispatched' && admission.detail.kind === 'draft-created'
        ? admission.detail.status
        : refusalStatus(admission)
      return serviceJson(outcome, 200)
    },
    async updateDraft(request): Promise<Response> {
      const admission = await admitDraftCustodyProtectedEffect(options, 'draft.update', {
        draftId: request.draftId,
        ...(request.fields === undefined ? {} : { fields: request.fields }),
        ...(request.clarification === undefined ? {} : { clarification: request.clarification }),
        ...(request.selectedEntryIds === undefined ? {} : { selectedEntryIds: request.selectedEntryIds }),
      })
      const outcome: DraftStatus = admission.state === 'dispatched'
        && admission.detail.kind === 'draft-updated'
        && admission.detail.draftId === request.draftId
        ? admission.detail.status
        : { state: 'unavailable', drafts: [] }
      return serviceJson(outcome, 200)
    },
    async convertDraft(request: { readonly draftId: string, readonly confirmationId?: string }): Promise<Response> {
      // B2 (D3/D4): the main-owned precheck runs FIRST — a missing caller/session/frame/grant or
      // the layered creation grant refuses by name here, before the draft is read or any card
      // spent. Only a missing provider (unwired deployment) keeps the older "draft-unavailable".
      const precheck = await precheckDraftConversion(options, 'draft.convert', request.draftId)
      if (precheck !== undefined) {
        return serviceJson({
          state: 'denied',
          draftId: request.draftId,
          code: precheck.code,
          stage: precheck.stage,
          retryable: precheck.retryable,
        } satisfies DraftConvertOutcome, 200)
      }
      const prepare = options.draftPrepareConversion
      if (prepare === undefined) {
        return serviceJson({ state: 'refused', draftId: request.draftId, code: 'draft-unavailable' } satisfies DraftConvertOutcome, 200)
      }
      const prepared = prepare(request)
      if (prepared.state !== 'ready') {
        return serviceJson({ state: 'refused', draftId: prepared.state === 'missing' ? null : request.draftId, code: `draft-${prepared.state}` } satisfies DraftConvertOutcome, 200)
      }
      // The conversion runs the same pipeline every command runs: identity → authorization → the
      // creation branch → the custody port. Nothing here short-circuits a step (ADR-0190/0201).
      const command = conversionIntent(prepared.request)
      // Ticket 025: the single-card confirmation is this dispatch's necessary condition. Missing,
      // changed (fields included) or already-spent denies here — before an attempt is opened.
      const confirmations = options.actionConfirmations
      if (confirmations === undefined) {
        return serviceJson({ state: 'denied', draftId: request.draftId, code: 'confirmation-required', stage: 'confirmation', retryable: false } satisfies DraftConvertOutcome, 200)
      }
      const verdict = confirmations.store.consume(command, request.confirmationId, {
        ...confirmations.facts(command),
        ...(prepared.request.draftVersion === undefined ? {} : { draftVersion: prepared.request.draftVersion }),
      })
      if (!verdict.ok) {
        return serviceJson({ state: 'denied', draftId: request.draftId, code: verdict.code, stage: 'confirmation', retryable: false } satisfies DraftConvertOutcome, 200)
      }
      const correlation = randomUUID()
      if (options.draftBeginAttempt?.({ draftId: prepared.request.draftId, correlation, prepared: prepared.request }) !== true) {
        return serviceJson({ state: 'refused', draftId: request.draftId, code: 'draft-attempt-unavailable' } satisfies DraftConvertOutcome, 200)
      }
      if (options.draftMarkDispatched?.({ draftId: prepared.request.draftId, correlation }) !== true) {
        options.draftNoteAttempt?.({ draftId: prepared.request.draftId, correlation, state: 'unknown' })
        return serviceJson({ state: 'unknown', draftId: request.draftId, correlation } satisfies DraftConvertOutcome, 200)
      }
      const result = runCommand({ intent: command, correlation, ports: options.commandPorts ?? PRODUCTION_FAIL_CLOSED_PORTS })
      lastCommand = commandStatus(result)
      if ('receiptRef' in result) {
        if (options.draftSettleAttempt?.({ draftId: prepared.request.draftId, correlation, matterRef: result.receiptRef }) !== true) {
          return serviceJson({ state: 'unknown', draftId: prepared.request.draftId, correlation } satisfies DraftConvertOutcome, 200)
        }
        return serviceJson({ state: 'converted', draftId: prepared.request.draftId, matterRef: result.receiptRef } satisfies DraftConvertOutcome, 200)
      }
      if ('availability' in result) {
        options.draftNoteAttempt?.({ draftId: prepared.request.draftId, correlation, state: 'failed' })
        return serviceJson({ state: 'refused', draftId: prepared.request.draftId, code: 'outcome-unknown' } satisfies DraftConvertOutcome, 200)
      }
      if (result.code === 'outcome-unknown') {
        options.draftNoteAttempt?.({ draftId: prepared.request.draftId, correlation, state: 'unknown' })
        return serviceJson({ state: 'unknown', draftId: prepared.request.draftId, correlation } satisfies DraftConvertOutcome, 200)
      }
      options.draftNoteAttempt?.({ draftId: prepared.request.draftId, correlation, state: 'failed' })
      return serviceJson({ state: 'denied', draftId: prepared.request.draftId, code: result.code, stage: result.stage, retryable: result.retryable } satisfies DraftConvertOutcome, 200)
    },
    async prepareDraftConfirmation(request: { readonly draftId: string }): Promise<Response> {
      // B2 (D3/D4): same main-owned precheck as convert, run before the draft read or any card.
      const precheck = await precheckDraftConversion(options, 'draft.prepare-confirm', request.draftId)
      if (precheck !== undefined) {
        return serviceJson({
          state: 'denied',
          draftId: request.draftId,
          code: precheck.code,
          stage: precheck.stage,
          retryable: precheck.retryable,
        } satisfies DraftConfirmationOutcome, 200)
      }
      const confirmations = options.actionConfirmations
      if (confirmations === undefined) {
        return serviceJson({ state: 'refused', draftId: request.draftId, code: 'confirmation-unavailable' } satisfies DraftConfirmationOutcome, 200)
      }
      const prepare = options.draftPrepareConversion
      if (prepare === undefined) {
        return serviceJson({ state: 'refused', draftId: request.draftId, code: 'draft-unavailable' } satisfies DraftConfirmationOutcome, 200)
      }
      const prepared = prepare(request)
      if (prepared.state !== 'ready') {
        return serviceJson({ state: 'refused', draftId: prepared.state === 'missing' ? null : request.draftId, code: `draft-${prepared.state}` } satisfies DraftConfirmationOutcome, 200)
      }
      // Same builder as convertDraft: the card describes exactly the intent the convert will
      // rebuild, so a field change in between is a fingerprint change, not a silent swap.
      const command = conversionIntent(prepared.request)
      const card = confirmations.store.prepare(command, {
        ...confirmations.facts(command),
        ...(prepared.request.draftVersion === undefined ? {} : { draftVersion: prepared.request.draftVersion }),
      })
      return serviceJson({ state: 'prepared', draftId: request.draftId, card } satisfies DraftConfirmationOutcome, 200)
    },
    async kickoffPlanDraft(request: { readonly draftId: string }): Promise<Response> {
      // Figma 帧 04：同一 admission 前置（caller→context→identity→frame→candidate），
      // external-write 授权独立于 convert——目标文本出域是另一笔 grant。
      const precheck = await precheckDraftConversion(options, 'draft.kickoff-plan', request.draftId)
      if (precheck !== undefined) {
        return serviceJson({
          state: 'denied',
          draftId: request.draftId,
          code: precheck.code,
          stage: precheck.stage,
          retryable: precheck.retryable,
        } satisfies KickoffPlanOutcome, 200)
      }
      const goalOf = options.draftKickoffGoal
      const planner = options.kickoffPlanner
      if (goalOf === undefined || planner === undefined) {
        return serviceJson({ state: 'refused', draftId: request.draftId, code: 'kickoff-planner-unavailable' } satisfies KickoffPlanOutcome, 200)
      }
      const goal = goalOf(request)
      if (goal.state === 'missing') {
        return serviceJson({ state: 'refused', draftId: null, code: 'draft-missing' } satisfies KickoffPlanOutcome, 200)
      }
      if (goal.state === 'unavailable') {
        return serviceJson({ state: 'unavailable', code: goal.code } satisfies KickoffPlanOutcome, 200)
      }
      const outcome = await planner.plan(goal.goal)
      return serviceJson(outcome, 200)
    },
    async reconcileDraft(request: { readonly draftId: string }): Promise<Response> {
      // The custodian's verdict (settled/failed/unknown) rides the dispatched receipt; anything
      // short of that keeps the conservative unknown — unknown never settles itself.
      const admission = await admitDraftCustodyProtectedEffect(options, 'draft.reconcile', { draftId: request.draftId })
      const outcome: DraftReconcileOutcome = admission.state === 'dispatched'
        && admission.detail.kind === 'draft-reconciled'
        && admission.detail.draftId === request.draftId
        ? admission.detail.outcome
        : { state: 'unknown', draftId: request.draftId, code: 'reconcile-unavailable' }
      return serviceJson(outcome, 200)
    },
    async dispatch(intent: SageDispatchIntent, confirmationId?: string): Promise<Response> {
      // Ticket 011: the chosen execution environment is verified per dispatch, before anything
      // else runs. A missing default blocks this command; it never falls back to another workspace.
      const environment = await options.verifyEnvironment?.( { intent } )
      if (environment !== undefined && !environment.ok) {
        const denial: CommandDenied = {
          code: environment.code,
          stage: 'environment',
          retryable: true,
          correlation: randomUUID(),
        }
        lastCommand = commandStatus(denial)
        return serviceJson(denial, 200)
      }
      // Ticket 025: every external-effect dispatch needs its single pre-execution confirmation,
      // consumed exactly once and re-checked against fresh facts right here (US-125/126). The
      // transport retry probe has no external effect and never walks this gate.
      if (!('type' in intent) && options.actionConfirmations !== undefined) {
        const verdict = options.actionConfirmations.store.consume(intent, confirmationId, options.actionConfirmations.facts(intent))
        if (!verdict.ok) {
          const denial: CommandDenied = {
            code: verdict.code,
            stage: 'confirmation',
            retryable: false,
            correlation: randomUUID(),
          }
          lastCommand = commandStatus(denial)
          return serviceJson(denial, 200)
        }
      }
      const result = runCommand({
        intent,
        correlation: randomUUID(),
        ports: options.commandPorts ?? PRODUCTION_FAIL_CLOSED_PORTS,
      })
      lastCommand = commandStatus(result)
      return serviceJson(result, 'code' in result && result.code === 'invalid-intent' ? 400 : 200)
    },
    async prepareActionConfirmation(intent: SageActionIntentV2 | BusinessActionIntentV1): Promise<Response> {
      // T-W6-01: the business-action prepare rides the same prepare operation and the same
      // protected-admission seam. The domain whitelist (`BUSINESS_ACTION_INTENTS`) is enforced
      // by the main-owned store, never by the renderer.
      if ('businessAction' in intent) {
        return runPrecheckedSessionCoreEffect<BusinessActionPrepareOutcome>({
          options, operation: 'actions.prepare',
          candidate: { kind: 'matter', matterRef: intent.matterRef },
          payload: { actionId: intent.businessAction.actionId, intent: intent.businessAction.intent },
          optionalPolicy: true,
          run: options.prepareBusinessAction === undefined ? undefined : () => options.prepareBusinessAction!(intent),
          unavailable: () => ({ state: 'refused', code: 'business-action-unavailable' }),
          refuse: (code) => ({ state: 'refused', code }),
        })
      }
      const confirmations = options.actionConfirmations
      return runPrecheckedSessionCoreEffect<ActionConfirmationPrepareOutcome>({
        options, operation: 'actions.prepare', candidate: { kind: 'matter', matterRef: intent.matterId }, payload: {},
        optionalPolicy: true,
        run: confirmations === undefined ? undefined : () => ({ state: 'prepared', card: confirmations.store.prepare(intent, confirmations.facts(intent)) }),
        unavailable: () => ({ state: 'refused', code: 'confirmation-unavailable' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async sendSessionPrompt(
      request: {
        readonly matterRef: string
        readonly workspaceRoot: string
        readonly text: string
        readonly mode?: 'queue' | 'steer'
        readonly agentPreset?: string
        readonly knowledgeSelection?: KnowledgeSelectionIntent
        readonly clientRequestId?: string
        readonly excludeMemoryForTurn?: boolean
      },
      overrideIdempotency?: SessionSendIdempotencyLedger,
    ): Promise<Response> {
      // P0-5-T2b: run the front ports BEFORE the two pre-admission repairs below. Both repairs
      // read the Sage-owned matter store, and opening that store creates
      // `data/business-matter/business-matter-v1.sqlite3` when it is absent — so a send on a
      // fresh root with no organization policy used to write a database before any authority
      // step could refuse it, and P0-5-T2's "零写" could not hold. The precheck answers with the
      // same named, staged refusal the full admission would have produced, having touched nothing.
      const sendPayload = {
        text: request.text,
        ...(request.mode === undefined ? {} : { mode: request.mode }),
        ...(request.agentPreset === undefined ? {} : { agentPreset: request.agentPreset }),
        ...(request.knowledgeSelection === undefined ? {} : { knowledgeSelection: request.knowledgeSelection }),
        ...(request.excludeMemoryForTurn === undefined ? {} : { excludeMemoryForTurn: request.excludeMemoryForTurn }),
      }
      const precheck = await admitSessionCorePrecheck({
        intent: {
          family: 'session-core',
          requestId: randomUUID(),
          operation: 'session.send',
          candidate: { kind: 'matter', matterRef: request.matterRef },
          payload: sendPayload,
        },
        correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
        ports: options.protectedEffectPorts ?? {},
      })
      if (precheck.state !== 'allowed') {
        return serviceJson({ state: 'refused', code: protectedEffectFailureCode(precheck) } satisfies SessionSendOutcome, 200)
      }
      const executeAdmittedSend = async (): Promise<SessionSendOutcome> => {
        // ADR-0293 (alternative C): before this send's admission, give a stuck active attempt one
        // chance to self-heal from the observable fold. Best-effort — a failure never denies the send.
        if (options.reconcileSessionAttempt !== undefined) {
          try {
            await options.reconcileSessionAttempt({ matterRef: request.matterRef })
          } catch {
            // The reconcile is a repair step, not a gate: the honest downstream refusals stand.
          }
        }
        // ADR-0401 D1: a mid-turn followup rides the base's own `agent.followup` and never builds an
        // attempt. The domain forbids two open attempts (`startAttempt` answers `active-attempt`), so
        // routing this send into the attempt-building chain could only fail further down — and it
        // used to fail at persist behind `protected-effect-unavailable`, a code that names no cause.
        // The branch is taken only while the channel is executing; every other case keeps the pre-ADR
        // path unchanged, including the first send. `steer` rides the same branch because the base owns
        // that difference (`agent.steer` vs `agent.followup`), and the channel already exposes both.
        if (options.readMidTurnSendState !== undefined && options.midTurnFollowup !== undefined) {
          const midTurn = await options.readMidTurnSendState({ matterRef: request.matterRef })
          if (midTurn.state === 'executing') {
            if (!midTurn.queueAccepting) {
              return { state: 'refused', code: 'session-queue-full' }
            }
            let followed
            try {
              followed = await options.midTurnFollowup({
                matterRef: request.matterRef,
                text: request.text,
                mode: request.mode === 'steer' ? 'steer' : 'queue',
                ...(request.agentPreset === undefined ? {} : { agentPreset: request.agentPreset }),
                ...(request.knowledgeSelection === undefined ? {} : { knowledgeSelection: request.knowledgeSelection }),
                ...(request.excludeMemoryForTurn === undefined ? {} : { excludeMemoryForTurn: request.excludeMemoryForTurn }),
              })
            } catch (error) {
              // The channel outcome is uncertain: the base may or may not have admitted the text.
              // ADR-0401 D5 keeps that its own named answer rather than a generic collapse.
              if (isProbeEnabled('SAGE_DISPATCH_PROBE')) {
                writeProbeStderr('FOLLOWUP-PROBE', error instanceof Error ? `${error.name}: ${error.message}` : String(error))
              }
              return { state: 'unknown', code: 'session-followup-outcome-unknown' }
            }
            if (followed.state !== 'accepted') {
              return { state: 'refused', code: followed.code }
            }
            return {
              state: 'accepted',
              sessionId: followed.sessionId,
              requestId: followed.requestId,
              mode: followed.mode,
              ...(followed.agentPreset === undefined ? {} : { agentPreset: followed.agentPreset }),
            }
          }
          if (midTurn.state === 'unavailable') {
            return { state: 'refused', code: midTurn.code }
          }
        }
        // ADR-0290: the first send on a fresh matter enters its working revision first. The runner
        // answers not-needed when a revision exists; a refusal stops the send before admission.
        if (options.prepareSessionPrompt !== undefined) {
          let prepared
          try {
            prepared = await options.prepareSessionPrompt({ matterRef: request.matterRef, text: request.text })
          } catch (error) {
            if (isProbeEnabled('SAGE_DISPATCH_PROBE')) {
              writeProbeStderr('PREPARE-PROBE', error instanceof Error ? `${error.name}: ${error.message}` : String(error))
            }
            prepared = { state: 'refused' as const, code: 'protected-effect-unavailable' }
          }
          if (prepared.state === 'refused') {
            return { state: 'refused', code: prepared.code }
          }
        }
        const admission = await admitSessionCoreProtectedEffect(
          options,
          'session.send',
          { kind: 'matter', matterRef: request.matterRef },
          sendPayload,
        )
        // ADR-0289: a dispatched receipt speaks with the channel's own outcome detail. A receipt
        // without detail (or any pre-dispatch failure) stays on the conservative refusal path; the
        // renderer's no-retry rule for protected-effect-outcome-unknown remains the last resort.
        if (isProbeEnabled('SAGE_DISPATCH_PROBE')) writeProbeStderr('ADMISSION-PROBE', JSON.stringify(admission))
        return admission.state === 'dispatched'
          ? admission.detail?.kind === 'session-send-accepted'
            ? {
                state: 'accepted',
                sessionId: admission.detail.sessionId,
                requestId: admission.detail.requestId,
                mode: admission.detail.mode,
                ...(admission.detail.agentPreset === undefined ? {} : { agentPreset: admission.detail.agentPreset }),
              }
            : admission.detail?.kind === 'session-send-deferred'
              ? { state: 'deferred', itemId: admission.detail.itemId }
              : { state: 'refused', code: 'protected-effect-outcome-unknown' }
          : { state: 'refused', code: protectedEffectFailureCode(admission) }
      }
      if (request.clientRequestId === undefined) {
        return serviceJson(await executeAdmittedSend(), 200)
      }
      const idempotency = overrideIdempotency ?? defaultSendIdempotency
      const settled = await idempotency.execute(
        {
          clientRequestId: request.clientRequestId,
          matterRef: request.matterRef,
          text: request.text,
          ...(request.mode === undefined ? {} : { mode: request.mode }),
          ...(request.excludeMemoryForTurn === undefined ? {} : { excludeMemoryForTurn: request.excludeMemoryForTurn }),
        },
        executeAdmittedSend,
      )
      return serviceJson(settled.outcome, 200)
    },
    async savePreferences(request): Promise<Response> {
      const save = options.preferencesSave
      return runPrecheckedSessionCoreEffect<PreferencesSaveOutcome>({
        options, operation: 'preferences.save', candidate: { kind: 'active-session' }, payload: { ...request },
        optionalPolicy: true, allowStale: true, requireActiveMatterForPolicy: true,
        run: save === undefined ? undefined : () => {
          const saved = save(request)
          return saved === undefined ? { state: 'refused', code: 'preferences-write-failed' } : { state: 'saved', preferences: saved }
        },
        unavailable: () => ({ state: 'refused', code: 'preferences-unavailable' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    /** ADR-0441 / B6 + E2E-14: save a Playbook behind active-session precheck or device caller/frame admission. */
    async savePlaybook(request): Promise<Response> {
      const save = options.playbookSave
      if (save === undefined) return serviceJson({ state: 'refused', code: 'playbook-store-unavailable' }, 200)
      const blocked = await precheckLocalPlaybookWrite(options, 'playbook.save', request)
      if (blocked !== undefined) return blocked
      return serviceJson(save(request), 200)
    },
    /** E2E-12 + E2E-14: update a saved Playbook in-place behind session-core precheck or device caller/frame admission. */
    async updatePlaybook(request): Promise<Response> {
      const update = options.playbookUpdate
      if (update === undefined) return serviceJson({ state: 'refused', code: 'playbook-store-unavailable' }, 200)
      const blocked = await precheckLocalPlaybookWrite(options, 'playbook.update', request)
      if (blocked !== undefined) return blocked
      return serviceJson(update(request), 200)
    },
    /** E2E-12 + E2E-14: remove an idle saved Playbook behind session-core precheck or device caller/frame admission. */
    async deletePlaybook(request): Promise<Response> {
      const remove = options.playbookDelete
      if (remove === undefined) return serviceJson({ state: 'refused', code: 'playbook-store-unavailable' }, 200)
      const blocked = await precheckLocalPlaybookWrite(options, 'playbook.delete', request)
      if (blocked !== undefined) return blocked
      return serviceJson(remove(request), 200)
    },
    /** ADR-0441 / B6: start one run. `started` says the run was recorded, not that it finished. */
    async runPlaybook(request): Promise<Response> {
      const run = options.playbookRun
      if (run === undefined) return serviceJson({ state: 'refused', code: 'playbook-store-unavailable' }, 200)
      // A run dispatches agent turns, so it is a protected effect and admits every time. The old
      // guard skipped admission whenever no matter was active, which is exactly the state in which
      // `executeStep` falls back to the first workspace of the fold.
      const precheck = await admitSessionCorePrecheck({
        intent: { family: 'session-core', requestId: randomUUID(), operation: 'playbook.run', candidate: { kind: 'active-session' }, payload: request === null ? {} : { ...(request as Record<string, unknown>) } },
        correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
        ports: options.protectedEffectPorts ?? {},
      })
      if (precheck.state !== 'allowed') return serviceJson({ state: 'refused', code: protectedEffectFailureCode(precheck) } satisfies PlaybookOutcome, 200)
      return serviceJson(await run(request), 200)
    },
    async modelRoutes(request): Promise<Response> {
      const port = options.modelRoutes
      if (port === undefined) {
        return serviceJson({ state: 'refused', code: 'model-config-unavailable', retryable: true } satisfies ModelConfigOutcome, 200)
      }
      let outcome: ModelConfigOutcome
      try {
        outcome = await port(request)
      } catch {
        outcome = { state: 'refused', code: 'model-config-failed', retryable: true }
      }
      return serviceJson(outcome, 200)
    },
    async credentials(request): Promise<Response> {
      const port = options.credentials
      if (port === undefined) {
        return serviceJson({ state: 'refused', code: 'credentials-unavailable', retryable: true } satisfies CredentialOutcome, 200)
      }
      let outcome: CredentialOutcome
      try {
        outcome = await port(request)
      } catch {
        outcome = { state: 'refused', code: 'credentials-failed', retryable: true }
      }
      return serviceJson(outcome, 200)
    },
    async stopSession(request: { readonly matterRef: string, readonly subSessionId?: string }): Promise<Response> {
      const stop = options.sessionStop
      const outcome = await runSessionControl(
        options,
        'session.stop',
        request.matterRef,
        stop === undefined
          ? undefined
          : () => stop({ matterRef: request.matterRef, ...(request.subSessionId === undefined ? {} : { subSessionId: request.subSessionId }) }),
        { unavailable: 'session-stop-unavailable', unknown: 'protected-effect-outcome-unknown' },
      )
      return serviceJson(outcome, 200)
    },
    async resumeSession(request: { readonly matterRef: string, readonly workspaceRoot: string }): Promise<Response> {
      const resume = options.sessionResume
      // ADR-0250 / ADR-0370: the renderer-submitted root is a transport hint, never authority.
      // The Host uses this value as the cwd when it must create the matter's session, so it must
      // be the main-owned default link's path — the same one the authority front just verified.
      const links = options.matterLinks?.()
      const defaults = links?.state === 'read'
        ? links.links.filter((link) => link.matterRef === request.matterRef && link.isDefault)
        : []
      const workspaceRoot = defaults.length === 1 ? defaults[0]?.workspacePath : undefined
      const outcome = await runSessionControl(
        options,
        'session.resume',
        request.matterRef,
        resume === undefined || workspaceRoot === undefined
          ? undefined
          : () => resume({ matterRef: request.matterRef, workspaceRoot }),
        {
          unavailable: resume === undefined ? 'session-resume-unavailable' : 'session-workspace-unavailable',
          unknown: 'protected-effect-outcome-unknown',
        },
      )
      return serviceJson(outcome, 200)
    },
    async renameSession(request: { readonly matterRef: string, readonly title: string }): Promise<Response> {
      // C14 (ADR-0546 B3): the rename rides the session-core FRONT chain (precheck) like its
      // sibling metadata writes (plan-mode switch, pending/queue edits): caller → context →
      // candidate → identity-policy, then the provider executes. Deliberately NOT the full
      // protected-effect chain — the title is a metadata write, and the full chain's persistence
      // step carries the known approval-answer wedge (Sanbao#1, activeAttemptId
      // singleton) that would wedge every rename behind an open send attempt. The precheck
      // pattern is the family precedent (ADR-0351 ordering note).
      const rename = options.sessionTitle
      if (rename === undefined) {
        return serviceJson({ state: 'refused', code: 'session-title-unavailable', retryable: true }, 200)
      }
      const precheck = await admitSessionCorePrecheck({
        intent: {
          family: 'session-core',
          requestId: randomUUID(),
          operation: 'session.title.rename',
          candidate: { kind: 'matter', matterRef: request.matterRef },
          payload: { title: request.title },
        },
        correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
        ports: options.protectedEffectPorts ?? {},
      })
      if (precheck.state !== 'allowed') {
        return serviceJson({ state: 'refused', code: protectedEffectFailureCode(precheck), retryable: true }, 200)
      }
      let outcome: { readonly state: 'refused' | 'renamed', readonly code: string | null }
      try {
        outcome = await rename({ matterRef: request.matterRef, title: request.title })
      } catch {
        outcome = { state: 'refused', code: 'session-title-failed' }
      }
      return serviceJson(outcome, 200)
    },
    async updatePendingInput(request): Promise<Response> {
      const admission = await admitSessionCoreProtectedEffect(
        options,
        request.action === 'edit' ? 'session.pending.edit' : 'session.pending.remove',
        { kind: 'active-session' },
        request.action === 'edit'
          ? { itemId: request.itemId, text: request.text }
          : { itemId: request.itemId },
      )
      // B batch stage 3 (ADR-0317 D4): a dispatched receipt names the exact item it edited or
      // removed; the route maps it 1:1. A dispatched admission with a mismatched detail stays on
      // the conservative unknown path.
      const outcome = admission.state === 'dispatched'
        && admission.detail?.kind === (request.action === 'edit' ? 'pending-edited' : 'pending-removed')
        && admission.detail.itemId === request.itemId
        ? { ok: true }
        : { ok: false, code: protectedEffectFailureCode(admission) }
      return serviceJson(outcome, 200)
    },
    async sessionHistoryList(request: { readonly beforeSeq?: number }): Promise<Response> {
      const run = options.sessionHistoryList
      const outcome: SessionRunListOutcome = run === undefined
        ? { state: 'refused', code: 'session-history-unavailable' }
        : await run(request).catch((): SessionRunListOutcome => ({ state: 'refused', code: 'session-history-failed' }))
      return serviceJson(outcome, 200)
    },
    async sessionAttemptStatus(): Promise<Response> {
      const run = options.sessionAttemptStatus
      const outcome: SessionAttemptStatus = run === undefined
        ? { state: 'unavailable', code: 'session-attempt-status-unavailable' }
        : await run().catch((): SessionAttemptStatus => ({ state: 'unavailable', code: 'session-attempt-status-read-failed' }))
      return serviceJson(outcome, 200)
    },
    async sessionStream(): Promise<Response> {
      const build = options.sessionStream
      return build === undefined
        ? serviceJson({ state: 'unavailable', code: 'session-stream-unavailable' }, 200)
        : await build().catch((): Response => serviceJson({ state: 'unavailable', code: 'session-stream-unavailable' }, 200))
    },
    async sessionSuggestions(request: SessionSuggestionsRequest): Promise<Response> {
      const run = options.sessionSuggestions
      const outcome: SessionSuggestionsOutcome = run === undefined
        ? { state: 'unavailable', items: [], code: 'session-suggestions-unavailable' }
        : await run(request).catch((): SessionSuggestionsOutcome => ({ state: 'unavailable', items: [], code: 'session-suggestions-failed' }))
      return serviceJson(outcome, 200)
    },
    /** A10: the active matter's session subagent children; unavailable-first without a runner. */
    async sessionSubRuns(): Promise<Response> {
      const port = options.sessionSubRuns
      if (port === undefined) return serviceJson({ state: 'unavailable', code: 'session-sub-runs-unavailable' }, 200)
      return port()
    },
    async sessionHistoryDetail(request: { readonly runSeq: number }): Promise<Response> {
      const run = options.sessionHistoryDetail
      const outcome: SessionRunDetailOutcome = run === undefined
        ? { state: 'missing', runSeq: request.runSeq, code: 'session-history-unavailable' }
        : await run(request).catch((): SessionRunDetailOutcome => ({ state: 'missing', runSeq: request.runSeq, code: 'session-history-failed' }))
      return serviceJson(outcome, 200)
    },
    async sessionClarificationAnswer(request: { readonly matterRef: string, readonly requestId: string, readonly answers: readonly unknown[] }): Promise<Response> {
      const answer = options.sessionClarificationAnswer
      return runPrecheckedSessionCoreEffect<ClarificationAnswerOutcome>({
        options, operation: 'session.clarification.answer', candidate: { kind: 'matter', matterRef: request.matterRef },
        payload: { requestId: request.requestId, answers: request.answers },
        run: answer === undefined ? undefined : () => answer(request),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async inputSelectionsSelect(request: { readonly action: 'select', readonly kind: InputSelectionKind, readonly ref: string }): Promise<Response> {
      const select = options.inputSelectionsSelect
      return runPrecheckedSessionCoreEffect<InputSelectionOutcome>({
        options, operation: 'session.selections.select', candidate: { kind: 'active-session' }, payload: { kind: request.kind, ref: request.ref },
        optionalPolicy: true, run: select === undefined ? undefined : (matterRef) => select(request, matterRef),
        unavailable: () => ({ state: 'refused', code: 'input-selections-unavailable' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async inputSelectionsClear(request: { readonly action: 'clear', readonly kind: InputSelectionKind, readonly ref?: string }): Promise<Response> {
      const clear = options.inputSelectionsClear
      return runPrecheckedSessionCoreEffect<InputSelectionOutcome>({
        options, operation: 'session.selections.clear', candidate: { kind: 'active-session' },
        payload: { kind: request.kind, ...(request.ref === undefined ? {} : { ref: request.ref }) },
        optionalPolicy: true, run: clear === undefined ? undefined : (matterRef) => clear(request, matterRef),
        unavailable: () => ({ state: 'refused', code: 'input-selections-unavailable' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async feedbackSubmit(request: { readonly action: 'submit', readonly text: string, readonly code?: string, readonly stage?: string, readonly correlation?: string }): Promise<Response> {
      const submit = options.feedbackSubmit
      return runPrecheckedSessionCoreEffect<FeedbackReceiptView>({
        options, operation: 'feedback.submit', candidate: { kind: 'active-session' }, payload: { text: request.text },
        optionalPolicy: true, run: submit === undefined ? undefined : () => submit(request),
        unavailable: () => ({ state: 'unavailable', requestId: null, at: null, code: 'feedback-sink-unavailable' }),
        onThrow: () => ({ state: 'unavailable', requestId: null, at: null, code: 'feedback-submit-failed' }),
        refuse: (code) => ({ state: 'refused', requestId: null, at: null, code }),
      })
    },
    async feedbackVerify(request: { readonly action: 'verify', readonly requestId: string }): Promise<Response> {
      const verify = options.feedbackVerify
      return runPrecheckedSessionCoreEffect<FeedbackReceiptView>({
        options, operation: 'feedback.verify', candidate: { kind: 'active-session' }, payload: { requestId: request.requestId },
        optionalPolicy: true, run: verify === undefined ? undefined : () => verify(request),
        unavailable: () => ({ state: 'unavailable', requestId: null, at: null, code: 'feedback-sink-unavailable' }),
        onThrow: () => ({ state: 'not-found', requestId: null, at: null, code: 'feedback-verify-failed' }),
        refuse: (code) => ({ state: 'refused', requestId: null, at: null, code }),
      })
    },
    async terminalRead(request: { readonly terminalId: string, readonly offset?: number, readonly lines?: number }): Promise<Response> {
      const read = options.terminalRead
      const outcome: TerminalReadOutcome = read === undefined
        ? { state: 'unavailable', code: 'terminals-provider-unavailable' }
        : await read(request).catch((): TerminalReadOutcome => ({ state: 'unavailable', code: 'terminal-read-failed' }))
      return serviceJson(outcome, 200)
    },
    async jobRead(request: { readonly jobId: string, readonly offset?: number }): Promise<Response> {
      const read = options.jobRead
      const outcome: JobOutputOutcome = read === undefined
        ? { state: 'unavailable', code: 'jobs-provider-unavailable' }
        : await read(request).catch((): JobOutputOutcome => ({ state: 'unavailable', code: 'job-read-failed' }))
      return serviceJson(outcome, 200)
    },
    async scheduleWrite(request): Promise<Response> {
      const admission = await admitSessionCoreProtectedEffect(
        options,
        request.action === 'create' ? 'schedule.create' : 'schedule.delete',
        { kind: 'matter', matterRef: request.matterRef },
        { ...request },
      )
      // T18: the dispatch step itself performs the write and owns the attempt closure; the
      // route maps its receipt 1:1 and never re-invokes the provider — the same contract the
      // approval stage-3 route established (ADR-0317 D4). A dispatched admission carrying a
      // foreign detail is a seam violation, not a schedule answer, so it degrades to refused.
      const outcome: ScheduleWriteOutcome = admission.state === 'dispatched'
        && admission.detail?.kind === 'schedule-created'
        && request.action === 'create'
        ? { state: 'created', record: admission.detail.record }
        : admission.state === 'dispatched'
          && admission.detail?.kind === 'schedule-deleted'
          && request.action === 'delete'
          ? { state: 'deleted', id: admission.detail.id }
          : { state: 'refused', code: protectedEffectFailureCode(admission) }
      return serviceJson(outcome, 200)
    },
    async sessionApprovalAnswer(request: { readonly matterRef: string, readonly requestId: string, readonly outcome: 'allowed-once' | 'rejected', readonly grantScopes?: readonly ApprovalGrantScope[], readonly capabilityLease?: boolean }): Promise<Response> {
      const admission = await admitSessionCoreProtectedEffect(
        options,
        'session.approval.answer',
        { kind: 'matter', matterRef: request.matterRef },
        { requestId: request.requestId, outcome: request.outcome, ...(request.grantScopes === undefined ? {} : { grantScopes: request.grantScopes }), ...(request.capabilityLease === true ? { capabilityLease: true } : {}) },
      )
      // B batch stage 3 (ADR-0317 D4): the dispatched receipt carries the handler's own receipt
      // view, paired to the request's identity — no re-read, no re-derivation at the route.
      const outcome: ApprovalAnswerOutcome = admission.state === 'dispatched'
        && admission.detail?.kind === 'approval-answer-recorded'
        && admission.detail.requestId === request.requestId
        ? { state: 'recorded', receipt: admission.detail.receipt }
        : { state: 'refused', code: protectedEffectFailureCode(admission) }
      return serviceJson(outcome, 200)
    },
    async sessionApprovalWithdraw(request: { readonly matterRef: string, readonly requestId: string }): Promise<Response> {
      const admission = await admitSessionCoreProtectedEffect(
        options,
        'session.approval.withdraw',
        { kind: 'matter', matterRef: request.matterRef },
        { requestId: request.requestId },
      )
      const outcome: ApprovalWithdrawOutcome = admission.state === 'dispatched'
        && admission.detail?.kind === 'approval-withdraw-recorded'
        && admission.detail.requestId === request.requestId
        ? { state: 'recorded', receipt: admission.detail.receipt }
        : { state: 'refused', code: protectedEffectFailureCode(admission) }
      return serviceJson(outcome, 200)
    },
    async sessionPlanModeSwitch(request: { readonly active: boolean }): Promise<Response> {
      const run = options.sessionPlanModeSwitch
      return runPrecheckedSessionCoreEffect<PlanModeSwitchReceipt>({
        options, operation: 'session.plan-mode.switch', candidate: { kind: 'active-session' }, payload: { active: request.active },
        run: run === undefined ? undefined : (matterRef) => run(request, matterRef),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async sessionEditsSave(request: { readonly action: 'save', readonly messageRef: string, readonly text: string }): Promise<Response> {
      const run = options.sessionEditsSave
      return runPrecheckedSessionCoreEffect<SessionEditSaveOutcome>({
        options, operation: 'session.edits.save', candidate: { kind: 'active-session' }, payload: { messageRef: request.messageRef, text: request.text },
        run: run === undefined ? undefined : (matterRef) => run(request, matterRef),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async sessionEditsResend(request: { readonly action: 'resend', readonly editId: string, readonly workspaceRoot?: string }): Promise<Response> {
      const run = options.sessionEditsResend
      return runPrecheckedSessionCoreEffect<SessionEditResendOutcome>({
        options, operation: 'session.edits.resend', candidate: { kind: 'active-session' }, payload: { editId: request.editId },
        run: run === undefined ? undefined : (matterRef) => run({ action: 'resend', editId: request.editId }, matterRef),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async sessionEditsVerify(request: { readonly action: 'verify', readonly editId: string }): Promise<Response> {
      const run = options.sessionEditsVerify
      return runPrecheckedSessionCoreEffect<SessionEditVerifyOutcome>({
        options, operation: 'session.edits.verify', candidate: { kind: 'active-session' }, payload: { editId: request.editId },
        run: run === undefined ? undefined : (matterRef) => run(request, matterRef),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async sessionMessageFlagSet(request: { readonly action: 'flag' | 'unflag', readonly kind: 'user-message' | 'assistant-reply', readonly ref: string }): Promise<Response> {
      const run = options.sessionMessageFlagSet
      return runPrecheckedSessionCoreEffect<SessionMessageFlagOutcome>({
        options, operation: request.action === 'flag' ? 'session.message-flags.flag' : 'session.message-flags.unflag',
        candidate: { kind: 'active-session' }, payload: { kind: request.kind, ref: request.ref },
        run: run === undefined ? undefined : (matterRef) => run(request, matterRef),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async sessionAnchorsRead(request: { readonly action: 'read' }): Promise<Response> {
      const read = options.sessionAnchorsRead
      const outcome: SessionAnchorListOutcome = read === undefined
        ? { state: 'unavailable', code: 'session-anchors-unavailable' }
        : await read(request).catch((): SessionAnchorListOutcome => ({ state: 'unavailable', code: 'session-anchors-failed' }))
      return serviceJson(outcome, 200)
    },
    async sessionAnchorLocate(request: { readonly action: 'locate', readonly runSeq: number }): Promise<Response> {
      const locate = options.sessionAnchorLocate
      const outcome: SessionAnchorLocateOutcome = locate === undefined
        ? { state: 'missing', runSeq: request.runSeq, code: 'session-anchors-unavailable' }
        : await locate(request).catch((): SessionAnchorLocateOutcome => ({ state: 'missing', runSeq: request.runSeq, code: 'session-anchors-failed' }))
      return serviceJson(outcome, 200)
    },
    async updateQueueItem(request): Promise<Response> {
      const admission = await admitSessionCoreProtectedEffect(
        options,
        request.action === 'edit' ? 'session.queue.edit' : 'session.queue.remove',
        { kind: 'active-session' },
        request.action === 'edit'
          ? { itemId: request.itemId, text: request.text }
          : { itemId: request.itemId },
      )
      // B batch stage 3 (ADR-0317 D4): a dispatched receipt names the exact item it edited or
      // removed; the route maps it 1:1. A dispatched admission with a mismatched detail stays on
      // the conservative unknown path.
      const outcome: QueueItemOutcome = admission.state === 'dispatched'
        && admission.detail?.kind === (request.action === 'edit' ? 'queue-edited' : 'queue-removed')
        && admission.detail.itemId === request.itemId
        ? { state: 'ok' }
        : { state: 'refused', code: protectedEffectFailureCode(admission) }
      return serviceJson(outcome, 200)
    },
    async pickAttachments(): Promise<Response> {
      const pick = options.attachmentsPick
      if (pick === undefined && options.protectedEffectPorts?.resolveIdentityPolicy !== undefined) {
        const admission = await admitSessionCoreProtectedEffect(options, 'attachment.pick', { kind: 'active-session' }, {})
        return serviceJson({ state: 'refused', code: protectedEffectFailureCode(admission) } satisfies AttachmentPickOutcome, 200)
      }
      const outcome: AttachmentPickOutcome = pick === undefined
        ? { state: 'refused', code: 'attachment-store-unavailable' }
        : await pick().catch((): AttachmentPickOutcome => ({ state: 'refused', code: 'attachment-pick-failed' }))
      return serviceJson(outcome, 200)
    },
    async uploadAttachment(request: { readonly itemId: string, readonly matterRef: string, readonly workspaceRoot: string }): Promise<Response> {
      const run = options.attachmentsUpload
      if (run !== undefined) {
        const precheck = await admitSessionCorePrecheck({
          intent: {
            family: 'session-core',
            requestId: randomUUID(),
            operation: 'session.attachment.upload',
            candidate: { kind: 'matter', matterRef: request.matterRef },
            payload: { itemId: request.itemId },
          },
          correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
          ports: options.protectedEffectPorts ?? {},
        })
        if (precheck.state === 'allowed') {
          const settled = await run({ itemId: request.itemId, matterRef: request.matterRef }).catch((): AttachmentUploadOutcome => ({
            state: 'refused',
            code: 'protected-effect-outcome-unknown',
          }))
          return serviceJson(settled, 200)
        }
        return serviceJson({ state: 'refused', code: protectedEffectFailureCode(precheck) } satisfies AttachmentUploadOutcome, 200)
      }
      const admission = await admitSessionCoreProtectedEffect(
        options,
        'session.attachment.upload',
        { kind: 'matter', matterRef: request.matterRef },
        { itemId: request.itemId },
      )
      const outcome: AttachmentUploadOutcome = {
        state: 'refused',
        code: protectedEffectFailureCode(admission),
      }
      return serviceJson(outcome, 200)
    },
    async cancelAttachment(request: { readonly itemId: string }): Promise<Response> {
      const run = options.attachmentsCancel
      if (run !== undefined) {
        const precheck = await admitSessionCorePrecheck({
          intent: {
            family: 'session-core',
            requestId: randomUUID(),
            operation: 'session.attachment.cancel',
            candidate: { kind: 'active-session' },
            payload: { itemId: request.itemId },
          },
          correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
          ports: options.protectedEffectPorts ?? {},
        })
        if (precheck.state === 'allowed') {
          const settled = await run({ itemId: request.itemId }).catch((): AttachmentControlOutcome => ({
            state: 'refused',
            code: 'protected-effect-outcome-unknown',
          }))
          return serviceJson(settled, 200)
        }
        return serviceJson({ state: 'refused', code: protectedEffectFailureCode(precheck) } satisfies AttachmentControlOutcome, 200)
      }
      const admission = await admitSessionCoreProtectedEffect(
        options,
        'session.attachment.cancel',
        { kind: 'active-session' },
        { itemId: request.itemId },
      )
      const outcome: AttachmentControlOutcome = {
        state: 'refused',
        code: protectedEffectFailureCode(admission),
      }
      return serviceJson(outcome, 200)
    },
    async adoptAttachment(request: AttachmentAdoptRequest): Promise<Response> {
      const run = options.attachmentsAdopt
      return runPrecheckedSessionCoreEffect<AttachmentAdoptOutcome>({
        options, operation: 'attachment.adopt', candidate: { kind: 'active-session' }, payload: { action: request.action },
        run: run === undefined ? undefined : () => run(request),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async observeArtifacts(request: { readonly matterRef: string, readonly workspaceRoot: string }): Promise<Response> {
      const observe = options.artifactsObserve
      const outcome: ArtifactObserveOutcome = observe === undefined
        ? { state: 'refused', code: 'artifact-store-unavailable' }
        : await observe(request).catch((): ArtifactObserveOutcome => ({ state: 'refused', code: 'artifact-observe-failed' }))
      return serviceJson(outcome, 200)
    },
    async openArtifact(request: { readonly artifactId: string }): Promise<Response> {
      const open = options.artifactOpen
      const outcome: ArtifactOpenOutcome = open === undefined
        ? { state: 'refused', code: 'artifact-preview-unavailable' }
        : await open(request).catch((): ArtifactOpenOutcome => ({ state: 'refused', code: 'artifact-open-failed' }))
      return serviceJson(outcome, 200)
    },
    async closeArtifact(): Promise<Response> {
      const close = options.artifactClose
      return runPrecheckedSessionCoreEffect<ArtifactCloseOutcome>({
        options, operation: 'artifact.close', candidate: { kind: 'active-session' }, payload: {},
        optionalPolicy: true, run: close === undefined ? undefined : () => close(),
        unavailable: () => ({ state: 'refused', code: 'artifact-preview-unavailable' }),
        onThrow: () => ({ state: 'refused', code: 'artifact-close-failed' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async retryArtifact(): Promise<Response> {
      const retry = options.artifactRetry
      const outcome: ArtifactOpenOutcome = retry === undefined
        ? { state: 'refused', code: 'artifact-preview-unavailable' }
        : await retry().catch((): ArtifactOpenOutcome => ({ state: 'refused', code: 'artifact-retry-failed' }))
      return serviceJson(outcome, 200)
    },
    async fullscreenArtifact(request: { readonly on: boolean }): Promise<Response> {
      const run = options.artifactFullscreen
      return runPrecheckedSessionCoreEffect<ArtifactFullscreenOutcome>({
        options, operation: 'artifact.fullscreen', candidate: { kind: 'active-session' }, payload: { on: request.on },
        optionalPolicy: true, run: run === undefined ? undefined : () => run(request),
        unavailable: () => ({ state: 'refused', code: 'artifact-preview-unavailable' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async artifactWindowOpen(): Promise<Response> {
      const open = options.artifactWindowOpen
      return runPrecheckedSessionCoreEffect<ArtifactWindowOutcome>({
        options, operation: 'artifact.window.open', candidate: { kind: 'active-session' }, payload: {},
        optionalPolicy: true, run: open === undefined ? undefined : () => open(),
        unavailable: () => ({ state: 'refused', code: 'artifact-window-unavailable' }),
        onThrow: () => ({ state: 'refused', code: 'artifact-window-failed' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async artifactWindowClose(): Promise<Response> {
      const close = options.artifactWindowClose
      return runPrecheckedSessionCoreEffect<ArtifactWindowOutcome>({
        options, operation: 'artifact.window.close', candidate: { kind: 'active-session' }, payload: {},
        optionalPolicy: true, run: close === undefined ? undefined : () => close(),
        unavailable: () => ({ state: 'refused', code: 'artifact-window-unavailable' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async openExternalLink(request: ExternalLinkRouteRequest): Promise<Response> {
      if ('updater' in request) {
        const updaterRun = options.appUpdaterAction
        return runPrecheckedSessionCoreEffect<AppUpdaterActionOutcome>({
          options, operation: 'external-link.open', candidate: { kind: 'active-session' }, payload: request,
          optionalPolicy: true, run: updaterRun === undefined ? undefined : () => updaterRun(request.updater),
          unavailable: () => ({ state: 'refused', code: 'updater-unavailable' }),
          onThrow: () => ({ state: 'refused', code: 'updater-failed' }),
          refuse: (code) => ({ state: 'refused', code }),
        })
      }
      if ('action' in request) {
        const companionRun = options.companionBrowserAction
        return runPrecheckedSessionCoreEffect<CompanionBrowserOutcome>({
          options, operation: 'external-link.open', candidate: { kind: 'active-session' }, payload: request,
          optionalPolicy: true, run: companionRun === undefined ? undefined : () => companionRun(request),
          unavailable: () => ({ state: 'refused', code: 'companion-unavailable' }),
          onThrow: () => ({ state: 'refused', code: 'companion-failed' }),
          refuse: (code) => ({ state: 'refused', code }),
        })
      }
      const run = options.externalLinkOpen
      return runPrecheckedSessionCoreEffect<ExternalLinkOutcome>({
        options, operation: 'external-link.open', candidate: { kind: 'active-session' }, payload: { url: request.url },
        optionalPolicy: true, run: run === undefined ? undefined : () => run(request.url),
        unavailable: () => ({ state: 'refused', code: 'external-open-unavailable' }),
        onThrow: () => ({ state: 'refused', code: 'external-open-failed' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async search(request: { readonly query: string }): Promise<Response> {
      const run = options.search
      const outcome: SearchOutcome = run === undefined
        ? { state: 'refused', code: 'search-unavailable' }
        : await run(request).catch((): SearchOutcome => ({ state: 'refused', code: 'search-failed' }))
      return serviceJson(outcome, 200)
    },
    async createSideChat(request: { readonly matterRef: string }): Promise<Response> {
      // The one side-chat command that carries a matter: the renderer's ref is only a candidate,
      // matched against main-owned active context by the candidate-match step.
      const run = options.sideChatCreate
      if (run !== undefined) {
        const precheck = await admitSessionCorePrecheck({
          intent: {
            family: 'session-core',
            requestId: randomUUID(),
            operation: 'session.side-chat.create',
            candidate: { kind: 'matter', matterRef: request.matterRef },
            payload: {},
          },
          correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
          ports: options.protectedEffectPorts ?? {},
        })
        if (precheck.state === 'allowed') {
          const settled = await run({ matterRef: request.matterRef }).catch((): SideChatCreateOutcome => ({
            state: 'refused',
            code: 'protected-effect-outcome-unknown',
          }))
          return serviceJson(settled, 200)
        }
        return serviceJson({ state: 'refused', code: protectedEffectFailureCode(precheck) } satisfies SideChatCreateOutcome, 200)
      }
      const admission = await admitSessionCoreProtectedEffect(
        options,
        'session.side-chat.create',
        { kind: 'matter', matterRef: request.matterRef },
        {},
      )
      const outcome: SideChatCreateOutcome = {
        state: 'refused',
        code: protectedEffectFailureCode(admission),
      }
      return serviceJson(outcome, 200)
    },
    async sendSideChat(request: { readonly sideChatId: string, readonly text: string }): Promise<Response> {
      const run = options.sideChatSend
      if (run !== undefined) {
        const precheck = await admitSessionCorePrecheck({
          intent: {
            family: 'session-core',
            requestId: randomUUID(),
            operation: 'session.side-chat.send',
            candidate: { kind: 'side-chat', sideChatId: request.sideChatId },
            payload: { sideChatId: request.sideChatId, text: request.text },
          },
          correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
          ports: options.protectedEffectPorts ?? {},
        })
        if (precheck.state === 'allowed') {
          const settled = await run({ sideChatId: request.sideChatId, text: request.text }).catch((): SideChatSendOutcome => ({
            state: 'refused',
            code: 'protected-effect-outcome-unknown',
          }))
          return serviceJson(settled, 200)
        }
        return serviceJson({ state: 'refused', code: protectedEffectFailureCode(precheck) } satisfies SideChatSendOutcome, 200)
      }
      const admission = await admitSessionCoreProtectedEffect(
        options,
        'session.side-chat.send',
        { kind: 'side-chat', sideChatId: request.sideChatId },
        { sideChatId: request.sideChatId, text: request.text },
      )
      const outcome: SideChatSendOutcome = {
        state: 'refused',
        code: protectedEffectFailureCode(admission),
      }
      return serviceJson(outcome, 200)
    },
    async readSideChat(request: { readonly sideChatId: string }): Promise<Response> {
      const run = options.sideChatRead
      if (run !== undefined) {
        const precheck = await admitSessionCorePrecheck({
          intent: {
            family: 'session-core',
            requestId: randomUUID(),
            operation: 'session.side-chat.read',
            candidate: { kind: 'side-chat', sideChatId: request.sideChatId },
            payload: { sideChatId: request.sideChatId },
          },
          correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
          ports: options.protectedEffectPorts ?? {},
        })
        if (precheck.state === 'allowed') {
          const settled = await run({ sideChatId: request.sideChatId }).catch((): SideChatReadOutcome => ({
            state: 'refused',
            code: 'protected-effect-outcome-unknown',
          }))
          return serviceJson(settled, 200)
        }
        return serviceJson({ state: 'refused', code: protectedEffectFailureCode(precheck) } satisfies SideChatReadOutcome, 200)
      }
      const admission = await admitSessionCoreProtectedEffect(
        options,
        'session.side-chat.read',
        { kind: 'side-chat', sideChatId: request.sideChatId },
        { sideChatId: request.sideChatId },
      )
      const outcome: SideChatReadOutcome = {
        state: 'refused',
        code: protectedEffectFailureCode(admission),
      }
      return serviceJson(outcome, 200)
    },
    async returnSideChat(request: { readonly sideChatId: string, readonly text: string }): Promise<Response> {
      const run = options.sideChatReturn
      if (run !== undefined) {
        const precheck = await admitSessionCorePrecheck({
          intent: {
            family: 'session-core',
            requestId: randomUUID(),
            operation: 'session.side-chat.return',
            candidate: { kind: 'side-chat', sideChatId: request.sideChatId },
            payload: { sideChatId: request.sideChatId, text: request.text },
          },
          correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
          ports: options.protectedEffectPorts ?? {},
        })
        if (precheck.state === 'allowed') {
          const settled = await run({ sideChatId: request.sideChatId, text: request.text }).catch((): SideChatReturnOutcome => ({
            state: 'refused',
            code: 'protected-effect-outcome-unknown',
          }))
          return serviceJson(settled, 200)
        }
        return serviceJson({ state: 'refused', code: protectedEffectFailureCode(precheck) } satisfies SideChatReturnOutcome, 200)
      }
      const admission = await admitSessionCoreProtectedEffect(
        options,
        'session.side-chat.return',
        { kind: 'side-chat', sideChatId: request.sideChatId },
        { sideChatId: request.sideChatId, text: request.text },
      )
      const outcome: SideChatReturnOutcome = {
        state: 'refused',
        code: protectedEffectFailureCode(admission),
      }
      return serviceJson(outcome, 200)
    },
    async prepareEditDraftCreate(request: { readonly referenceId: string, readonly matterRef: string }): Promise<ProjectionReadValue> {
      const run = options.editDraftPrepareCreate
      if (run !== undefined && options.protectedEffectPorts?.resolveIdentityPolicy !== undefined) {
        const precheck = await admitSessionCorePrecheck({
          intent: {
            family: 'session-core',
            requestId: randomUUID(),
            operation: 'edit-drafts.create',
            candidate: { kind: 'matter', matterRef: request.matterRef },
            payload: { referenceId: request.referenceId },
          },
          correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
          ports: options.protectedEffectPorts,
        })
        if (precheck.state !== 'allowed') {
          return serviceJson({ state: 'refused', code: protectedEffectFailureCode(precheck) }, 200)
        }
      }
      const preparation: EditDraftCreatePreparation = run === undefined
        ? { state: 'refused', code: 'edit-draft-unavailable' }
        : await run(request).catch((): EditDraftCreatePreparation => ({ state: 'refused', code: 'edit-draft-create-failed' }))
      if (preparation.state === 'refused') return serviceJson(preparation, 200)
      return { kind: 'edit-draft-create', commit: () => serviceJson(preparation.commit(), 200) }
    },
    async updateEditDraft(request: { readonly draftId: string, readonly proposedText: string }): Promise<Response> {
      const run = options.editDraftUpdate
      return runPrecheckedSessionCoreEffect<EditDraftUpdateOutcome>({
        options, operation: 'edit-drafts.update', candidate: { kind: 'active-session' }, payload: { draftId: request.draftId, proposedText: request.proposedText },
        optionalPolicy: true, run: run === undefined ? undefined : () => run({ ...request, caller: callerScope() }),
        unavailable: () => ({ state: 'refused', code: 'edit-draft-unavailable' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async diffEditDraft(request: { readonly draftId: string }): Promise<Response> {
      const run = options.editDraftDiff
      const outcome: EditDraftDiffOutcome = run === undefined
        ? { state: 'refused', code: 'edit-draft-unavailable' }
        : await run({ ...request, caller: callerScope() }).catch((): EditDraftDiffOutcome => ({ state: 'refused', code: 'edit-draft-diff-failed' }))
      return serviceJson(outcome, 200)
    },
    async prepareEditDraftWriteback(request: { readonly draftId: string }): Promise<Response> {
      const run = options.editDraftPrepareWriteback
      return runPrecheckedSessionCoreEffect<EditDraftPrepareWritebackOutcome>({
        options, operation: 'edit-drafts.prepare-writeback', candidate: { kind: 'active-session' }, payload: { draftId: request.draftId },
        optionalPolicy: true, run: run === undefined ? undefined : () => run({ ...request, caller: callerScope() }),
        unavailable: () => ({ state: 'refused', draftId: request.draftId, code: 'edit-draft-unavailable' }),
        onThrow: () => ({ state: 'refused', draftId: request.draftId, code: 'edit-draft-prepare-failed' }),
        refuse: (code) => ({ state: 'refused', draftId: request.draftId, code }),
      })
    },
    async writebackEditDraft(request: { readonly draftId: string, readonly confirmationId?: string, readonly action?: 'undo' }): Promise<Response> {
      const run = options.editDraftWriteback
      return runPrecheckedSessionCoreEffect<EditDraftWritebackOutcome>({
        options, operation: 'edit-drafts.writeback', candidate: { kind: 'active-session' }, payload: { draftId: request.draftId },
        optionalPolicy: true, run: run === undefined ? undefined : () => run({ ...request, caller: callerScope() }),
        unavailable: () => ({ state: 'refused', draftId: request.draftId, code: 'edit-draft-unavailable' }),
        onThrow: () => ({ state: 'refused', draftId: request.draftId, code: 'edit-draft-writeback-failed' }),
        refuse: (code) => ({ state: 'refused', draftId: request.draftId, code }),
      })
    },
    async commerceStores(request): Promise<Response> {
      return options.commerceStores?.(request) ?? serviceJson({ state: 'refused', code: 'commerce-stores-unavailable' }, 200)
    },
    async matterIntakeScan(): Promise<Response> {
      return options.matterIntakeScan?.() ?? serviceJson({ state: 'refused', code: 'matter-intake-unavailable' }, 200)
    },
    async matterIntakeWrite(request): Promise<Response> {
      if (options.matterIntakeWrite !== undefined) return options.matterIntakeWrite(request)
      // No main producer: refuse through the protected-effect kernel instead of a bare 200.
      const denial = await admitSessionCoreProtectedEffect(
        options,
        request.action === 'clip-archive' ? 'matter.intake.clip-archive' : 'matter.intake.downloads-import',
        { kind: 'active-session' },
        { action: request.action },
      )
      return serviceJson({ state: 'refused', code: protectedEffectFailureCode(denial) }, 200)
    },
    async excelDiffReview(request: ExcelDiffLocalRequest): Promise<Response> {
      const run = options.excelDiffReview
      if (run === undefined) return serviceJson({ state: 'refused', code: 'excel-diff-unavailable' }, 200)
      try {
        return await run(request)
      } catch {
        return serviceJson({ state: 'refused', code: 'excel-diff-open-failed' }, 200)
      }
    },
    async confirmExcelDiff(request: ExcelDiffConfirmRequest): Promise<Response> {
      const run = options.excelDiffConfirm
      if ('reviewId' in request) {
        return runPrecheckedSessionCoreEffect<ExcelDiffConfirmOutcome>({
          options,
          operation: 'excel-diff.confirm',
          candidate: { kind: 'active-session' },
          payload: { reviewId: request.reviewId },
          optionalPolicy: true,
          run: run === undefined ? undefined : (matterRef) => run({ reviewId: request.reviewId, ...(matterRef === undefined ? {} : { admittedMatterRef: matterRef }) }),
          unavailable: () => ({ state: 'refused', code: 'excel-diff-unavailable' }),
          onThrow: () => ({ state: 'refused', code: 'excel-diff-confirm-failed' }),
          refuse: (code) => ({ state: 'refused', code }),
        })
      }
      return runPrecheckedSessionCoreEffect<ExcelDiffConfirmOutcome>({
        options,
        operation: 'excel-diff.confirm',
        candidate: { kind: 'active-session' },
        payload: {
          action: 'rollback',
          snapshotId: request.snapshotId,
          ...(request.forceOverwriteConflict === undefined ? {} : { forceOverwriteConflict: request.forceOverwriteConflict }),
        },
        optionalPolicy: true,
        allowStale: true,
        requireActiveMatterForPolicy: true,
        run: run === undefined
          ? undefined
          : (matterRef) => run({
            action: 'rollback',
            snapshotId: request.snapshotId,
            ...(request.forceOverwriteConflict === undefined ? {} : { forceOverwriteConflict: request.forceOverwriteConflict }),
            ...(request.workspaceId === undefined ? {} : { workspaceId: request.workspaceId }),
            ...(request.matterRef !== undefined
              ? { admittedMatterRef: request.matterRef }
              : (request.workspaceId === undefined && matterRef !== undefined ? { admittedMatterRef: matterRef } : {})),
          }),
        unavailable: () => ({ state: 'refused', code: 'excel-diff-unavailable' }),
        onThrow: () => ({ state: 'refused', code: 'excel-rollback-failed' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async archiveMatter(request: { readonly matterRef: string, readonly ground: 'completed' | 'stopped' }): Promise<Response> {
      // L1-A (ADR-0320): the route maps the dispatched receipt 1:1; the renderer's matterRef is
      // only a candidate the admission matched against the active context.
      const admission = await admitMatterGovernanceProtectedEffect(
        options,
        'matter.admin.archive',
        { kind: 'matter', matterRef: request.matterRef },
        { ground: request.ground },
      )
      const outcome: MatterAdminOutcome = admission.state === 'dispatched'
        && admission.detail.kind === 'matter-archived'
        && admission.detail.matterRef === request.matterRef
        && admission.detail.ground === request.ground
        ? { state: 'ok', status: admission.detail.status }
        : { state: 'refused', code: matterGovernanceFailureCode(admission) }
      return serviceJson(outcome, 200)
    },
    async restoreMatter(request: { readonly matterRef: string }): Promise<Response> {
      const admission = await admitMatterGovernanceProtectedEffect(
        options,
        'matter.admin.restore',
        { kind: 'matter', matterRef: request.matterRef },
        {},
      )
      const outcome: MatterAdminOutcome = admission.state === 'dispatched'
        && admission.detail.kind === 'matter-restored'
        && admission.detail.matterRef === request.matterRef
        ? { state: 'ok', status: admission.detail.status }
        : { state: 'refused', code: matterGovernanceFailureCode(admission) }
      return serviceJson(outcome, 200)
    },
    async batchMatters(request: { readonly operation: 'archive' | 'restore' | 'pin' | 'unpin' | 'mark-read' | 'mark-unread', readonly targets: readonly string[], readonly ground?: 'completed' | 'stopped' }): Promise<Response> {
      const admission = await admitMatterGovernanceProtectedEffect(
        options,
        'matter.admin.batch',
        { kind: 'active-session' },
        {
          operation: request.operation,
          targets: request.targets,
          ...(request.ground === undefined ? {} : { ground: request.ground }),
        },
      )
      const outcome: MatterBatchResult = admission.state === 'dispatched'
        && admission.detail.kind === 'matter-batch'
        && admission.detail.operation === request.operation
        ? { state: 'batch', status: admission.detail.status }
        : { state: 'refused', code: matterGovernanceFailureCode(admission) }
      return serviceJson(outcome, 200)
    },
    async renameMatter(request: { readonly matterRef: string, readonly title: string }): Promise<Response> {
      const admission = await admitMatterGovernanceProtectedEffect(
        options,
        'matter.admin.rename',
        { kind: 'matter', matterRef: request.matterRef },
        { title: request.title },
      )
      const outcome: MatterRenameResult = admission.state === 'dispatched'
        && admission.detail.kind === 'matter-renamed'
        && admission.detail.matterRef === request.matterRef
        && admission.detail.title === request.title
        ? { state: 'renamed', status: admission.detail.status }
        : { state: 'refused', code: matterGovernanceFailureCode(admission) }
      return serviceJson(outcome, 200)
    },
    async readRunLog(request: { readonly workspaceRoot: string, readonly path: string, readonly fromLine?: number, readonly expectVersion?: string, readonly expectBytes?: number }): Promise<Response> {
      const run = options.runLogRead
      const outcome: RunLogOutcome = run === undefined
        ? { state: 'refused', code: 'run-log-unavailable' }
        : await run(request).catch((): RunLogOutcome => ({ state: 'refused', code: 'run-log-read-failed' }))
      return serviceJson(outcome, 200)
    },
    async createPlan(request: { readonly matterRef: string, readonly title: string, readonly steps: readonly string[] }): Promise<Response> {
      const run = options.planCreate
      return runPrecheckedSessionCoreEffect<PlanOutcome>({
        options, operation: 'plan.create', candidate: { kind: 'matter', matterRef: request.matterRef }, payload: { title: request.title, steps: request.steps },
        optionalPolicy: true, run: run === undefined ? undefined : () => run(request),
        unavailable: () => ({ state: 'refused', code: 'plans-unavailable' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async acceptPlan(request: { readonly planId: string }): Promise<Response> {
      const run = options.planAccept
      return runPrecheckedSessionCoreEffect<PlanOutcome>({
        options, operation: 'plan.accept', candidate: { kind: 'active-session' }, payload: { planId: request.planId },
        optionalPolicy: true, run: run === undefined ? undefined : () => run(request),
        unavailable: () => ({ state: 'refused', code: 'plans-unavailable' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async updatePlan(request: { readonly planId: string, readonly title: string, readonly steps: readonly string[] }): Promise<Response> {
      const run = options.planUpdate
      return runPrecheckedSessionCoreEffect<PlanOutcome>({
        options, operation: 'plan.accept', candidate: { kind: 'active-session' }, payload: { planId: request.planId, title: request.title, steps: request.steps },
        optionalPolicy: true, run: run === undefined ? undefined : (matterRef) => run(request, matterRef),
        unavailable: () => ({ state: 'refused', code: 'plans-unavailable' }),
        refuse: (code) => ({ state: 'refused', code }),
      })
    },
    async preparePlanStep(request: { readonly planId: string, readonly stepNo: number }): Promise<Response> {
      const run = options.planPrepareStep
      return runPrecheckedSessionCoreEffect<PlanStepOutcome>({
        options, operation: 'plan.prepare-step', candidate: { kind: 'active-session' }, payload: { planId: request.planId, stepNo: request.stepNo },
        optionalPolicy: true, run: run === undefined ? undefined : () => run(request),
        unavailable: () => ({ state: 'refused', planId: request.planId, stepNo: request.stepNo, code: 'plans-unavailable' }),
        refuse: (code) => ({ state: 'refused', planId: request.planId, stepNo: request.stepNo, code }),
      })
    },
    async executePlanStep(request: { readonly planId: string, readonly stepNo: number, readonly confirmationId?: string }): Promise<Response> {
      const run = options.planExecuteStep
      const emptyPlans = { state: 'unavailable' as const, plans: [], lastStepRun: null }
      return runPrecheckedSessionCoreEffect<PlanStepExecuteOutcome>({
        options, operation: 'plan.execute-step', candidate: { kind: 'active-session' }, payload: { planId: request.planId, stepNo: request.stepNo },
        optionalPolicy: true, run: run === undefined ? undefined : () => run(request),
        unavailable: () => ({ state: 'not-ready', plans: emptyPlans, code: 'plans-unavailable' }),
        onThrow: () => ({ state: 'unknown', plans: emptyPlans, code: 'plan-execute-failed' }),
        refuse: (code) => ({ state: 'not-ready', plans: emptyPlans, code }),
      })
    },
    async linkWorkspace(request): Promise<Response> {
      const state = await options.admitMatterLink?.(request)
      return serviceJson(state ?? { state: 'unavailable', code: 'matter-link-unavailable', links: [], trail: [] }, 200)
    },
    async login(mode?: 'local-byok' | 'trial'): Promise<Response> {
      const blocked = await precheckAuthLifecycleRoute(options, 'auth.login')
      if (blocked !== undefined) return blocked
      if (options.login !== undefined) {
        return mode === 'local-byok' || mode === 'trial' ? options.login(mode) : options.login()
      }
      return serviceJson({ auth: 'signed-out' }, 200)
    },
    async logout(): Promise<Response> {
      const blocked = await precheckAuthLifecycleRoute(options, 'auth.logout')
      if (blocked !== undefined) return blocked
      if (options.logout !== undefined) return options.logout()
      return serviceJson({ auth: 'signed-out' }, 200)
    },
  }
}

async function runPrecheckedSessionCoreEffect<Outcome>(input: {
  readonly options: ServiceOptions
  readonly operation: Parameters<typeof admitSessionCoreProtectedEffect>[1]
  readonly candidate: SessionCoreProtectedEffectCandidate
  readonly payload: Readonly<Record<string, unknown>>
  readonly run: ((matterRef?: string) => Outcome | Promise<Outcome>) | undefined
  readonly optionalPolicy?: boolean
  readonly allowStale?: boolean
  readonly requireActiveMatterForPolicy?: boolean
  readonly unavailable?: () => Outcome
  readonly onThrow?: () => Outcome
  readonly refuse: (code: string) => Outcome
}): Promise<Response> {
  const { options, operation, candidate, payload, run, optionalPolicy = false } = input
  const policyWired = options.protectedEffectPorts?.resolveIdentityPolicy !== undefined
  const exec = async (matterRef?: string): Promise<Response> => {
    if (input.onThrow === undefined && optionalPolicy) return serviceJson(await run!(matterRef), 200)
    try { return serviceJson(await run!(matterRef), 200) }
    catch { return serviceJson(input.onThrow ? input.onThrow() : input.refuse('protected-effect-outcome-unknown'), 200) }
  }
  if (run !== undefined) {
    if (optionalPolicy && (!policyWired || (input.requireActiveMatterForPolicy && options.activeMatterContext?.()?.state !== 'active'))) {
      return exec()
    }
    const precheck = await admitSessionCorePrecheck({
      intent: { family: 'session-core', requestId: randomUUID(), operation, candidate, payload },
      correlation: options.protectedEffectCorrelation?.() ?? randomUUID(),
      ports: options.protectedEffectPorts ?? {},
    })
    if (precheck.state === 'allowed' || (input.allowStale === true && precheck.state === 'stale')) {
      return exec(precheck.state === 'allowed' ? precheck.context?.matterRef : undefined)
    }
    return serviceJson(input.refuse(protectedEffectFailureCode(precheck)), 200)
  }
  if (optionalPolicy && !policyWired && input.unavailable !== undefined) {
    return serviceJson(input.unavailable(), 200)
  }
  const admission = await admitSessionCoreProtectedEffect(options, operation, candidate, payload)
  return serviceJson(input.refuse(protectedEffectFailureCode(admission)), 200)
}
