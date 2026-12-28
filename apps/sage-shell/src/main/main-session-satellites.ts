/** Session satellite stores extracted from `index.ts` (line-count contract, ADR-0429 D69).
 *  Same wiring, same deps — the factory only relocates the assembly so `main()` stays
 *  under its pinned line budget. `commerceToolResultsByMatter` stays in `index.ts`
 *  because `sessionEdits.send` (declared earlier) closes over it.
 *
 *  T-W8-01: the MCP connector read/impact ports moved one directory down to
 *  `extensions/session-mcp-connector-links.ts` for the same line-budget reason; the route
 *  wiring (`capabilityWiring.mcp*`) still lives here. */
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { app, shell } from 'electron'

import { isRuntimeEffectiveObservation } from '../protocol.js'
import { isRecord } from '../base/record.js'

import { materializeWorkspaceWritebackDraft } from './commerce/workspace-writeback-materialize.js'
import { buildCommercePromptEnrichment } from './commerce/commerce-session-bridge.js'
import { resolveRuntimeEmbeddingClient } from './knowledge/embedding-client.js'
import { syncMissingRecallVectorsAsync } from './memory/memory-recall.js'
import type { createCommerceToolResultsStore } from './commerce/commerce-session-bridge.js'
import type { createDraftStore } from './matter/draft-store.js'
import { readExtensionsUserLayer } from './extensions/extensions.js'
import { createMcpConnectorLinkPorts } from './extensions/session-mcp-connector-links.js'
import { createFeedback } from './session/feedback.js'
import type { ShellHostProcess } from './runtime/host-process.js'
/** Structural port shared by `ShellHostProcess` and `HostSupervisor`. */
type SessionHostPort = Pick<ShellHostProcess, 'bridgeCall' | 'bridgeStream' | 'readSnapshot' | 'readRuntimeEffective'>
import { readSessionBindings } from './session/session-bindings.js'
import { createSessionTurnClose } from './session/session-turn-close.js'
import { createSessionControlCloseRecorder } from './session/session-control-close.js'
import { createSessionSendReconcile } from './session/session-send-reconcile.js'
import { createSessionCommandClose } from './session/session-command-close.js'
import type { SessionSendState } from './session/session-prompt-dispatch.js'
import type { SessionPromptAttemptStorePort } from './session/session-prompt-attempt-store.js'
import { createInputSelections } from './session/input-selections.js'
import { buildLocalSkillsRoster } from './main-collaboration-knowledge-wiring.js'
import { createApprovals } from './session/approvals.js'
import type { ScopedCapabilityLeaseStore } from './authority/scoped-capability-lease.js'
import { createBusinessActions, createDefaultLocalBusinessActionExecutor } from './session/business-actions.js'
import { createModelQueue } from './session/model-queue.js'
import { createPlanMode } from './session/plan-mode.js'
import type { createPendingInputs } from './session/pending-inputs.js'
import { classifyPlugins } from './settings/sage-readout.js'
import { createSearch } from './settings/search.js'
import { readExpertDirectory } from './extensions/expert-directory-store.js'
import { readInboxMessages } from './inbox/inbox-message-store.js'
import { searchRecallUnified } from './memory/memory-recall.js'
import type { SessionAttachmentInput, SessionChannel } from './session/session-channel.js'
import { foldSessionFrames, foldSessionRecords } from './session/session-channel-fold.js'
import {
  formatAcceptedPlanForHost,
  readActiveExecutionPlanFromFile,
  type PlansStore,
} from './session/plans.js'
import {
  attachHostRuntimeToolPolicyEnvelope,
  recordExpertWhitelistAuditIfNeeded,
  resolveCanonicalSeatIdentity,
  resolveDynamicExpertCapabilityWhitelist,
  type OrganizationCapabilityBoundary,
} from './session/expert-capability-whitelist.js'
import { createSideChats } from './session/side-chats.js'
import {
  createExpertFanOutRuntime,
  expertPresetIdOf,
  parseExpertFanOutLanes,
  parseExpertSubRunCompletionOutput,
  type ExpertFanOutLaneInput,
} from './session/expert-fanout-runtime.js'
import type { Wave2StorageRuntime } from './runtime/wave2-storage-runtime.js'
import { createTerminal } from './shell/terminal.js'
import { createJobs } from './session/jobs.js'
import { createSchedule, type ScheduleSelector } from './session/schedule.js'
import { createMcpStore, type McpProbeRequest, type McpSaveRequest } from './extensions/mcp.js'
import { createSessionUxWiring } from './session/session-ux-wiring.js'
import { createSessionHistory } from './session/session-history.js'
import { createClarifications } from './session/clarifications.js'
import { createSessionAnchors } from './session/session-anchors.js'
import { createMessageFlags } from './session/message-flags.js'
import { powerSaveBlocker } from 'electron'
import type { RootEligibility } from '../base/root-eligibility.js'
import type { RunTelemetry } from './observability/run-telemetry.js'
import type { SettingsStore } from './settings/settings.js'
import type { MatterList } from './matter/matter-list.js'
import type { MatterAdminStore } from './matter/matter-admin.js'
import { createConnectorRegistry, type ConnectorRegistry } from './extensions/connector-registry.js'
import { createConnectorSecretVault } from './extensions/connector-secret-vault.js'
import type { SafeStorageCipherPort } from './authority/token-vault-persistence.js'
import { createLocalOperationRecovery, createOperationReceiptStore } from './extensions/operation-receipt-store.js'
import { buildLogtoSessionToken, createLogtoMcpPassthroughBroker, createMcpOAuthCoordinator } from './extensions/mcp-oauth.js'
import { clearAllMcpPendingRestart, setMcpMetadataAccountSummary, setMcpMetadataAuthState } from './extensions/mcp-metadata-store.js'
import { readKnowledgeBases } from './knowledge/knowledge-store.js'
import { resolveExpertKnowledgeBases } from './knowledge/expert-kb-bindings.js'
import { checkKnowledgeStrictScope, readLiveMcpToolsSnapshot } from './knowledge/session-kb-context.js'
import type { SessionContextBindingsStore } from './session/context-bindings-store.js'
import { createToolsCatalogReader } from './session/tool-catalog.js'
import { readRuntimeCapabilities } from './runtime/runtime-capabilities-store.js'
import { createPluginCatalogReader } from './extensions/plugin-catalog.js'
import { createPluginInstallStore } from './extensions/plugin-install.js'
import { createPackagedPnpmInstall } from './runtime/packaged-pnpm.js'
import { createMarketController } from './market/market-controller.js'
import { installSkillFiles } from './extensions/skill-install.js'
import { writeExtensionsCategoryLayer } from './extensions/extensions.js'
import { generationProfileDir } from '../profile/paths.js'
import { createGenerationMatrixOverlayMinter, GENERATION_MATRIX_OVERLAY_FILE } from './runtime/generation-matrix-overlay.js'
import { materializePackagedPluginGeneration } from '../profile/packaged-plugin-generation.js'
import { resolveLoginShellPath } from './shell/login-shell-env.js'
import { compareArtifactSetDigest, readRecordedArtifactSetDigest } from '../profile/artifact-set-recording.js'
import { isExtensionsRuntimeState } from './app-service-verdicts.js'
import type { DiagnosticAction } from '../domain/evo-contracts.js'
import type { ExtensionsRuntimeState } from '../appservice/contracts.js'
import type { SagePaths } from '../profile/paths.js'
import type { createRuntimeInventoryReadiness } from './runtime/runtime-inventory-readiness.js'
import type { TokenLimitStore } from './observability/token-limit-store.js'
import { DATA_FILES } from '../persistence/data-files.js'
import { createAutoGoldenEvalHarvester } from './domain/auto-golden-eval-harvester.js'

export interface SessionSatellitesDeps {
  readonly paths: SagePaths
  readonly host: SessionHostPort
  readonly runtimeInventoryReadiness: ReturnType<typeof createRuntimeInventoryReadiness>
  readonly pendingInputs: ReturnType<typeof createPendingInputs>
  readonly sessionChannel: SessionChannel
  readonly trustedDefaultWorkspaceRoot: (matterRef: string) => string | undefined
  readonly drafts: ReturnType<typeof createDraftStore>
  readonly signedIn: () => boolean
  readonly scopedMatterRef: () => string
  readonly commerceToolResultsByMatter: ReturnType<typeof createCommerceToolResultsStore>
  /** needsAction producer hook: fired once per newly-observed approval wait (see approvals.ts). */
  readonly onApprovalPending?: (event: {
    readonly matterRef: string
    readonly requestId: string
    readonly toolName: string
    readonly reason: string | null
    readonly turnTainted?: boolean
  }) => void
  /** B03: fired after an accepted allowed-once answer carrying grantScopes — index.ts verifies
   *  each scope's ref and registers the device-local grant ledger. */
  readonly onApprovalGrantScopes?: (input: {
    readonly scopes: readonly import('../appservice/contracts.js').ApprovalGrantScope[]
    readonly matterRef: string
    readonly requestId: string
    readonly toolName: string
  }) => void
  /** B03: the device-local grant ledger + the matter's workspace resolver. */
  readonly approvalGrants?: import('./authority/approval-grants.js').ApprovalGrantStore
  /** W3: persisted 30m 4-tuple capability leases shared by approvals and auto-answer hooks. */
  readonly capabilityLeases?: ScopedCapabilityLeaseStore
  readonly sessionContextBindings?: SessionContextBindingsStore
  readonly workspaceRootOf?: (matterRef: string) => string | undefined
  readonly workspaceRefOf?: (matterRef: string) => string | null
  readonly hasActiveSessionTurn?: () => Promise<boolean>
  readonly scheduleHostRestart?: () => boolean
  /** NA-03: non-blocking local token limit evaluator & alert logger for user-initiated sends. */
  readonly tokenLimits?: Pick<TokenLimitStore, 'evaluate' | 'recordAlert'>
  readonly saveAutomationDraft?: (name: string, playbookRef: string | null) => Promise<LocalBusinessActionOutcome> | LocalBusinessActionOutcome
  readonly observeMatterArtifacts?: (matterRef: string, workspaceRoot: string) => Promise<readonly string[]>
  readonly openWorkspacePath?: (workspaceRoot: string) => Promise<string>
  readonly invokeLocalBusinessAction?: (action: DiagnosticAction, matterRef: string) => Promise<LocalBusinessActionOutcome>
  /** ADR-0670 T4-4: safeStorage cipher for the connector registry secret vault (fail-closed when null). */
  readonly connectorSecretCipher?: () => SafeStorageCipherPort | null
  /** ADR-0670 T5: startup-owned ledger/recall/lineage/thumbnail runtime. */
  readonly wave2Storage?: Wave2StorageRuntime
  /** TKT-F2-02: optional direct PlansStore port (falls back to reading persisted `matters/plans.json`). */
  readonly plans?: Pick<PlansStore, 'readActiveExecutionPlan' | 'serializeAcceptedPlanForHost'>
  /** TKT-F2-02: optional organization capability boundary override for 3-way tool/KB whitelist intersection. */
  readonly organizationCapabilityPolicy?: OrganizationCapabilityBoundary | (() => OrganizationCapabilityBoundary | undefined)
  /** TKT-F2-02: poll interval & wall-clock timeout for isolated sub-run completion waiting. */
  readonly subRunPollMs?: number
  readonly subRunTimeoutMs?: number
  /** ADR-0670 T2: Logto fleet token source for controlled internal MCP connector passthrough. */
  readonly mcpLogto?: {
    readonly readSession: () => {
      readonly accessToken: string
      readonly issuer: string
      readonly subject: string
      readonly expiresAtIso: string
    } | null
    readonly refreshSession: () => Promise<boolean>
    readonly expectedOrganizationId?: () => string | null
  }
}

export type LocalBusinessActionOutcome =
  | {
    readonly ok: true
    readonly receiptId: string
    readonly pendingVerification?: boolean
    readonly revisionId?: string | null
    readonly code?: string | null
  }
  | { readonly ok: false, readonly code: string }

function firstNonEmptyPayloadString(payload: Readonly<Record<string, unknown>>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = payload[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return undefined
}

export interface BusinessActionExecutorDeps {
  readonly sendWithSelections: (request: {
    readonly matterRef: string
    readonly workspaceRoot: string
    readonly text: string
    readonly agentPreset?: string
  }) => Promise<{ readonly state: string, readonly requestId?: string, readonly itemId?: string, readonly code?: string }>
  readonly trustedDefaultWorkspaceRoot: (matterRef: string) => string | undefined
  readonly readLiveMcpTools: () => Promise<import('./knowledge/session-kb-context.js').LiveMcpToolsSnapshot>
  readonly saveAutomationDraft?: (name: string, playbookRef: string | null) => Promise<LocalBusinessActionOutcome> | LocalBusinessActionOutcome
  readonly observeMatterArtifacts?: (matterRef: string, workspaceRoot: string) => Promise<readonly string[]>
  readonly createDraft: (rawInput: string, allowed: boolean) => { readonly state: string, readonly drafts?: readonly { readonly draftId: string }[] } | undefined
  readonly signedIn: () => boolean
  readonly openWorkspacePath?: (workspaceRoot: string) => Promise<string>
  readonly invokeLocalBusinessAction?: (action: DiagnosticAction, matterRef: string) => Promise<LocalBusinessActionOutcome>
  /** ADR-0670 T5-5: multi-expert 3-lane DAG fan-out entry (max 3 lanes). */
  readonly runExpertFanOut?: (input: {
    readonly matterRef: string
    readonly workspaceRoot: string
    readonly lanes: readonly ExpertFanOutLaneInput[]
  }) => Promise<LocalBusinessActionOutcome>
  readonly nextReceiptSuffix?: () => string
  readonly defaultLocalExecutor?: (action: DiagnosticAction, matterRef: string) => Promise<LocalBusinessActionOutcome>
  readonly requireExternalRevisionVerification?: boolean
}

function sendFailureCode(outcome: { readonly code?: string }): string {
  return typeof outcome.code === 'string' && outcome.code !== '' ? outcome.code : 'business-action-send-failed'
}

export function createBusinessActionExecutor(
  deps: BusinessActionExecutorDeps,
): (action: DiagnosticAction, matterRef: string) => Promise<LocalBusinessActionOutcome> {
  const nextReceiptSuffix = deps.nextReceiptSuffix ?? (() => randomUUID())
  return async (action, matterRef): Promise<LocalBusinessActionOutcome> => {
    switch (action.intent) {
      case 'dispatch_expert': {
        const workspaceRoot = deps.trustedDefaultWorkspaceRoot(matterRef)
        const fanOutLanes = parseExpertFanOutLanes(action.payload)
        if (fanOutLanes !== null && deps.runExpertFanOut !== undefined) {
          return deps.runExpertFanOut({ matterRef, workspaceRoot: workspaceRoot ?? matterRef, lanes: fanOutLanes })
        }
        if (workspaceRoot === undefined) {
          return deps.defaultLocalExecutor !== undefined
            ? deps.defaultLocalExecutor(action, matterRef)
            : { ok: false, code: 'session-workspace-unavailable' }
        }
        const text = firstNonEmptyPayloadString(action.payload, ['prompt', 'instruction', 'summary']) ?? action.label
        const agentPreset = firstNonEmptyPayloadString(action.payload, ['expertId', 'agentPreset'])
        const outcome = await deps.sendWithSelections({
          matterRef,
          workspaceRoot,
          text,
          ...(agentPreset === undefined ? {} : { agentPreset }),
        })
        if (outcome.state === 'accepted' && typeof outcome.requestId === 'string') return { ok: true, receiptId: `ba-exec:${outcome.requestId}` }
        if (outcome.state === 'deferred' && typeof outcome.itemId === 'string') return { ok: true, receiptId: `ba-exec:${outcome.itemId}` }
        return deps.defaultLocalExecutor !== undefined ? deps.defaultLocalExecutor(action, matterRef) : { ok: false, code: sendFailureCode(outcome) }
      }
      case 'adjust_free_shipping': {
        const liveMcpTools = await deps.readLiveMcpTools()
        if (liveMcpTools.state !== 'read') return { ok: false, code: 'connector-not-connected' }
        const hasStorefrontShippingTool = Object.entries(liveMcpTools.toolsByServer).some(([server, tools]) =>
          tools.some((tool) => /shipping|freight|delivery/iu.test(tool))
          || (/shopify|amazon|store|erp|woo|tiktok|temu|lazada|shopee/iu.test(server) && tools.length > 0),
        )
        if (!hasStorefrontShippingTool) return { ok: false, code: 'connector-not-connected' }
        if (deps.invokeLocalBusinessAction !== undefined) return deps.invokeLocalBusinessAction(action, matterRef)
        const workspaceRoot = deps.trustedDefaultWorkspaceRoot(matterRef)
        if (workspaceRoot === undefined) return { ok: false, code: 'session-workspace-unavailable' }
        const summary = firstNonEmptyPayloadString(action.payload, ['prompt', 'instruction', 'summary']) ?? action.label
        const outcome = await deps.sendWithSelections({ matterRef, workspaceRoot, text: `请执行已批准的店铺免邮门槛调整：${summary}` })
        const pendingFlag = deps.requireExternalRevisionVerification === true ? { pendingVerification: true, revisionId: null } : {}
        if (outcome.state === 'accepted' && typeof outcome.requestId === 'string') return { ok: true, receiptId: `ba-exec:${outcome.requestId}`, ...pendingFlag }
        if (outcome.state === 'deferred' && typeof outcome.itemId === 'string') return { ok: true, receiptId: `ba-exec:${outcome.itemId}`, ...pendingFlag }
        return { ok: false, code: sendFailureCode(outcome) }
      }
      case 'create_automation_draft': {
        const name = (firstNonEmptyPayloadString(action.payload, ['name', 'title', 'label']) ?? action.label).slice(0, 200)
        const playbookRef = firstNonEmptyPayloadString(action.payload, ['playbookRef']) ?? null
        if (deps.saveAutomationDraft !== undefined) {
          const saved = await deps.saveAutomationDraft(name, playbookRef)
          if (saved.ok || deps.defaultLocalExecutor === undefined) return saved
        }
        if (deps.invokeLocalBusinessAction !== undefined) return deps.invokeLocalBusinessAction(action, matterRef)
        return deps.defaultLocalExecutor !== undefined ? deps.defaultLocalExecutor(action, matterRef) : { ok: false, code: 'automation-writer-unavailable' }
      }
      case 'save_deliverable': {
        const workspaceRoot = deps.trustedDefaultWorkspaceRoot(matterRef)
        if (workspaceRoot !== undefined && deps.observeMatterArtifacts !== undefined) {
          const artifactIds = await deps.observeMatterArtifacts(matterRef, workspaceRoot)
          const requestedId = firstNonEmptyPayloadString(action.payload, ['artifactId'])
          if (requestedId !== undefined && artifactIds.includes(requestedId)) {
            return { ok: true, receiptId: `ba-exec:${requestedId}` }
          }
          if (artifactIds.length > 0) {
            return { ok: true, receiptId: `ba-exec:${artifactIds[0]!}` }
          }
        }
        const rawInput = firstNonEmptyPayloadString(action.payload, ['rawInput', 'summary', 'content']) ?? action.label
        const created = deps.createDraft(rawInput, deps.signedIn())
        if (created !== undefined && created.state === 'ready' && created.drafts?.[0] !== undefined) {
          return { ok: true, receiptId: `ba-exec:${created.drafts[0].draftId}` }
        }
        if (deps.invokeLocalBusinessAction !== undefined) {
          return deps.invokeLocalBusinessAction(action, matterRef)
        }
        if (deps.defaultLocalExecutor !== undefined) {
          return deps.defaultLocalExecutor(action, matterRef)
        }
        return {
          ok: false,
          code: workspaceRoot === undefined ? 'session-workspace-unavailable' : 'deliverable-save-unavailable',
        }
      }
      case 'open_workspace_writeback': {
        const workspaceRoot = deps.trustedDefaultWorkspaceRoot(matterRef)
        if (workspaceRoot === undefined) return { ok: false, code: 'session-workspace-unavailable' }
        const requestedRel = firstNonEmptyPayloadString(action.payload, ['path'])
        const targetPath = resolveContainedWorkspaceTarget(workspaceRoot, requestedRel)
        if (targetPath === null) return { ok: false, code: 'workspace-path-outside-root' }
        const draftBody = firstNonEmptyPayloadString(action.payload, ['content', 'rawInput', 'summary'])
        let materializedPath: string | undefined
        if (draftBody !== undefined) {
          const writeOutcome = materializeWorkspaceWritebackDraft({
            workspaceRoot,
            ...(requestedRel === undefined ? {} : { relativePath: requestedRel }),
            content: draftBody,
          })
          if (!writeOutcome.ok) return { ok: false, code: writeOutcome.code }
          materializedPath = writeOutcome.writtenPath
        }
        const targetToOpen = materializedPath ?? targetPath
        if (deps.openWorkspacePath !== undefined) {
          const openError = await deps.openWorkspacePath(targetToOpen)
          return openError === ''
            ? { ok: true, receiptId: `ba-exec:${nextReceiptSuffix()}` }
            : { ok: false, code: 'workspace-open-failed' }
        }
        if (materializedPath !== undefined) {
          return { ok: true, receiptId: `ba-exec:${nextReceiptSuffix()}` }
        }
        return deps.invokeLocalBusinessAction !== undefined
          ? deps.invokeLocalBusinessAction(action, matterRef)
          : deps.defaultLocalExecutor !== undefined
            ? deps.defaultLocalExecutor(action, matterRef)
            : { ok: false, code: 'workspace-open-unavailable' }
      }
      default:
        return deps.invokeLocalBusinessAction !== undefined
          ? deps.invokeLocalBusinessAction(action, matterRef)
          : deps.defaultLocalExecutor !== undefined
            ? deps.defaultLocalExecutor(action, matterRef)
            : { ok: false, code: 'unsupported-business-action' }
    }
  }
}

function resolveContainedWorkspaceTarget(workspaceRoot: string, rawPath: string | undefined): string | null {
  if (rawPath === undefined) return workspaceRoot
  const candidate = resolve(workspaceRoot, rawPath)
  const rel = relative(workspaceRoot, candidate)
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) return candidate
  return null
}

// Session attempt adjudication relocated from `index.ts` under the same line-count contract:
// the matter → session binding read, the send-state read, the durable page and persisted-end
// reads, the turn-close observer runner and the send-path reconcile that reuses it. The
// channel is read lazily because `index.ts` declares it after this assembly.
export function createSessionAttemptAdjudication(deps: {
  readonly host: Pick<ShellHostProcess, 'bridgeCall'>
  readonly attempts: SessionPromptAttemptStorePort
  readonly sessionBindingsFile: string
  readonly sessionChannel: () => SessionChannel
  readonly onTurnAdjudicated: (event: { matterRef: string; endKind: string; goal: string; attemptId: string }) => void
}) {
  const readSessionId = (matterRef: string): string | undefined => {
    const read = readSessionBindings({ bindingsFile: deps.sessionBindingsFile })
    return read.state === 'read' ? read.bindings[matterRef] : undefined
  }
  const readSendState = async (matterRef: string): Promise<SessionSendState | undefined> => {
    try {
      const status = await deps.sessionChannel().read({ matterRef })
      return {
        state: status.state,
        execution: status.execution,
        paused: status.paused,
        pending: status.pending,
        queue: status.queue,
        code: status.code,
      }
    } catch {
      return undefined
    }
  }
  const readDurablePage = async (request: {
    readonly matterRef: string
    readonly throughSeq: number
    readonly beforeSeq?: number
    readonly maxMessages: number
  }): Promise<{ readonly sessionId: string; readonly records: readonly unknown[]; readonly hasMore: boolean } | undefined> => {
    const sessionId = readSessionId(request.matterRef)
    if (sessionId === undefined) return undefined
    const payload: Record<string, unknown> = {
      sessionId,
      throughSeq: request.throughSeq,
      maxMessages: request.maxMessages,
    }
    if (request.beforeSeq !== undefined) payload.beforeSeq = request.beforeSeq
    try {
      const answer = await deps.host.bridgeCall('session/page', [payload])
      if (answer === null || typeof answer !== 'object' || (answer as { ok?: unknown }).ok !== true) return undefined
      const result = (answer as { result?: unknown }).result
      if (result === null || typeof result !== 'object' || Array.isArray(result)) return undefined
      const records = (result as { records?: unknown }).records
      const hasMore = (result as { hasMore?: unknown }).hasMore
      return Array.isArray(records) && typeof hasMore === 'boolean' ? { sessionId, records, hasMore } : undefined
    } catch {
      return undefined
    }
  }
  const readPersistedTurnEnd = createSessionPersistedTurnEndRead(deps.host, readSessionId)
  const sessionTurnClose = createSessionTurnClose({
    attempts: deps.attempts,
    now: () => new Date().toISOString(),
    readDurablePage: async (request) => readDurablePage(request),
    readPersistedTurnEnd,
    onAdjudicated: deps.onTurnAdjudicated,
  })
  // ADR-0576: the `/`-command attempt closes on its own durable command/done.
  const latestPage = async (matterRef: string): Promise<{ readonly sessionId: string, readonly records: readonly unknown[] } | undefined> => {
    const sessionId = readSessionId(matterRef)
    if (sessionId === undefined) return undefined
    try {
      const answer = await deps.host.bridgeCall('session/page', [{ sessionId, maxMessages: 200 }]) as { ok?: unknown, result?: { records?: unknown } }
      return answer?.ok === true && Array.isArray(answer.result?.records) ? { sessionId, records: answer.result.records } : undefined
    } catch {
      return undefined
    }
  }
  const closeCommand = createSessionCommandClose({
    attempts: deps.attempts,
    now: () => new Date().toISOString(),
    commandOf: (requestId) => deps.sessionChannel().commandOf?.(requestId),
    readLatestPage: latestPage,
    readPersistedCommandDone: async ({ matterRef, sessionId, seq, commandId }) => {
      if (readSessionId(matterRef) !== sessionId) return undefined
      try {
        const answer = await deps.host.bridgeCall('session/durable-command', [{ sessionId, seq, commandId }]) as { ok?: unknown, result?: { persisted?: unknown, kind?: unknown } }
        const kind = answer?.ok === true && answer.result?.persisted === true ? answer.result.kind : undefined
        return kind === 'success' || kind === 'error' ? kind : undefined
      } catch {
        return undefined
      }
    },
  })
  const sessionSendReconcile = createSessionSendReconcile({
    attempts: deps.attempts,
    closeCommand,
    readChannel: (matterRef: string) => deps.sessionChannel().read({ matterRef }),
    close: sessionTurnClose,
    closeOrphanUnknown: createSessionControlCloseRecorder({ attempts: deps.attempts, now: () => new Date().toISOString() }),
    // Captured once at wiring (bootstrap): any attempt older than this predates the process
    // and cannot have a live dispatch — pre-boot crash-window orphan adjudication.
    processStartedAt: new Date().toISOString(),
  })
  return { readSendState, sessionTurnClose, sessionSendReconcile }
}

// ADR-0296/0347: persisted-end proof for turn-close, relocated from `index.ts` under the
// same line-count contract. `host` and the bindings lookup stay injected so the
// route-authority source facts keep their literals inside the main-index concat.
export function createSessionPersistedTurnEndRead(
  host: Pick<ShellHostProcess, 'bridgeCall'>,
  readSessionId: (matterRef: string) => string | undefined,
): (request: {
  readonly matterRef: string
  readonly sessionId: string
  readonly endSeq: number
  readonly endKind: string
}) => Promise<boolean> {
  return async (request) => {
    const sessionId = readSessionId(request.matterRef)
    if (sessionId === undefined || sessionId !== request.sessionId) return false
    try {
      const answer = await host.bridgeCall('session/durable-end', [{
        sessionId, endSeq: request.endSeq, endKind: request.endKind,
      }])
      return answer !== null && typeof answer === 'object'
        && (answer as { ok?: unknown }).ok === true
        && (answer as { result?: unknown }).result !== null
        && typeof (answer as { result?: unknown }).result === 'object'
        && (answer as { result: { persisted?: unknown } }).result.persisted === true
        && readSessionId(request.matterRef) === sessionId
    } catch {
      return false
    }
  }
}

export function createSessionSatellitesWiring(deps: SessionSatellitesDeps) {
  const { paths, host, runtimeInventoryReadiness, pendingInputs, sessionChannel, trustedDefaultWorkspaceRoot, drafts, signedIn, scopedMatterRef, commerceToolResultsByMatter } = deps
  const inputSelections = createInputSelections({
    filePath: join(paths.root, DATA_FILES.sessionsInputSelections),
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    now: () => new Date().toISOString(),
    plugins: () => {
      const snapshot = host.readSnapshot()
      const readiness = runtimeInventoryReadiness.snapshot()
      const classified = classifyPlugins(readiness.state === 'settled' ? readiness.result : undefined, snapshot.kind === 'active'
        ? { kind: 'active', bootId: snapshot.bootId, runtimeGeneration: snapshot.runtimeGeneration, loaderPhase: snapshot.loaderPhase }
        : { kind: 'unavailable' })
      if (classified.state !== 'read') return { state: 'unavailable', code: classified.code ?? 'inventory-not-read' }
      const extPlugins = readExtensionsUserLayer(paths).entries.plugins
      const userPluginRows = extPlugins.state === 'read' ? extPlugins.items.map((p) => ({ identity: p.id, version: p.version || null, digestShort: null })) : []
      const baseRows = classified.components.map((component) => ({ identity: component.identity, version: component.version, digestShort: component.artifactDigestShort }))
      const seen = new Set(baseRows.map((r) => r.identity))
      return { state: 'read', rows: [...baseRows, ...userPluginRows.filter((u) => !seen.has(u.identity))] }
    },
    localSkills: () => buildLocalSkillsRoster(paths),
    ...(deps.sessionContextBindings === undefined ? {} : { contextBindings: deps.sessionContextBindings }),
    knowledgeBases: () => {
      const read = readKnowledgeBases(paths.root)
      return read.state === 'read'
        ? { state: 'read' as const, baseIds: read.bases.map((b) => b.baseId) }
        : { state: 'unavailable' as const, code: 'knowledge-store-unavailable' }
    },
    isExpertDefaultKnowledgeBase: (matterRef, baseId) => {
      const preset = deps.sessionContextBindings?.get(matterRef)?.activePresetId ?? null
      if (preset === null || !/^(?:mgt|agt|usr)-[a-z0-9_-]{1,32}$/iu.test(preset.trim())) return false
      const expertId = preset.trim().replace(/^(?:mgt|agt|usr)-/iu, (p) => p.toUpperCase())
      return resolveExpertKnowledgeBases(paths.root, expertId).some((b) => b.baseId === baseId && b.enabled)
    },
  })
  const lastAuditedExpertByMatter = new Map<string, { readonly expertId: string; readonly signature: string }>()
  const resolveOrgCapabilityPolicy = (): OrganizationCapabilityBoundary | undefined =>
    typeof deps.organizationCapabilityPolicy === 'function'
      ? deps.organizationCapabilityPolicy()
      : deps.organizationCapabilityPolicy

  const readLiveCatalogToolNames = async (): Promise<readonly string[] | undefined> => {
    try {
      const answer = await host.bridgeCall('tools/catalog', [{}])
      if (!isRecord(answer) || answer.ok !== true || !isRecord(answer.result) || !Array.isArray(answer.result.tools)) {
        return undefined
      }
      const names = answer.result.tools
        .map((row) => (isRecord(row) && typeof row.name === 'string' ? row.name.trim() : ''))
        .filter((name) => name !== '')
      return names.length > 0 ? names : undefined
    } catch {
      return undefined
    }
  }

  const stripPhysicalLongTermMemoryBlocks = (text: string): string =>
    text
      .replace(/<untrusted_reference source="(?:workspace-)?memory">[\s\S]*?<\/untrusted_reference>\n?/gu, '')
      .replace(/【记忆召回失败：[^】]*】\n?/gu, '')

  const abortableSleep = (ms: number, signal: AbortSignal): Promise<void> =>
    new Promise((resolveSleep) => {
      if (signal.aborted) {
        resolveSleep()
        return
      }
      const onAbort = (): void => {
        clearTimeout(timer)
        resolveSleep()
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort)
        resolveSleep()
      }, ms)
      signal.addEventListener('abort', onAbort, { once: true })
    })

  const waitForIsolatedSubRunCompletion = async (
    subSessionId: string,
    signal: AbortSignal,
  ): Promise<
    | { readonly ok: true; readonly assistantText: string }
    | { readonly ok: false; readonly code: string }
  > => {
    const pollMs = deps.subRunPollMs ?? 25
    const timeoutMs = deps.subRunTimeoutMs ?? 90_000
    const deadline = performance.now() + timeoutMs
    let pageUnsupported = false

    for (;;) {
      if (signal.aborted) {
        return { ok: false, code: 'expert-branch-aborted' }
      }
      if (!pageUnsupported) {
        try {
          const pageAns = await host.bridgeCall('session/page', [{ sessionId: subSessionId, maxMessages: 200 }])
          if (isRecord(pageAns) && pageAns.ok === true && isRecord(pageAns.result) && Array.isArray(pageAns.result.records)) {
            const fold = foldSessionRecords(pageAns.result.records)
            if (fold.executingTurn === null && fold.lastTurnEnd !== null) {
              const completedOk = fold.lastTurnEnd === 'completed'
                || (fold.lastTurnEnd === 'ended' && (fold.assistantText ?? '').trim() !== '')
              if (!completedOk) {
                return { ok: false, code: `expert-subrun-${fold.lastTurnEnd}` }
              }
              return { ok: true, assistantText: fold.assistantText ?? '' }
            }
          } else if (isRecord(pageAns) && pageAns.ok === false && pageAns.code === 'bridge-endpoint-unsupported') {
            pageUnsupported = true
          }
        } catch {
          // Retry until timeout or abort
        }
      }
      if (pageUnsupported) {
        const frames: unknown[] = []
        try {
          const followAns = await host.bridgeStream('session/follow', [{ sessionId: subSessionId }], (frame) => {
            frames.push(frame)
            return frames.length < 256
          })
          if (isRecord(followAns) && followAns.ok === true) {
            const fold = foldSessionFrames(frames)
            if (fold.executingTurn === null && fold.lastTurnEnd !== null) {
              const completedOk = fold.lastTurnEnd === 'completed'
                || (fold.lastTurnEnd === 'ended' && (fold.assistantText ?? '').trim() !== '')
              if (!completedOk) {
                return { ok: false, code: `expert-subrun-${fold.lastTurnEnd}` }
              }
              return { ok: true, assistantText: fold.assistantText ?? '' }
            }
          }
        } catch {
          // Retry until timeout or abort
        }
      }
      if (performance.now() >= deadline) {
        return { ok: false, code: 'expert-subrun-timeout' }
      }
      await abortableSleep(pollMs, signal)
    }
  }

  const sendWithSelections = async (request: {
    readonly matterRef: string
    readonly workspaceRoot: string
    readonly text: string
    readonly mode?: 'queue' | 'steer'
    readonly agentPreset?: string
    readonly attachments?: readonly SessionAttachmentInput[]
    readonly requestId?: string
    readonly knowledgeSelection?: import('../domain/evo-contracts.js').KnowledgeSelectionIntent
    readonly excludeMemoryForTurn?: boolean
  }) => {
    if (deps.tokenLimits !== undefined) {
      const check = deps.tokenLimits.evaluate({ matterRef: request.matterRef })
      if (check.status === 'exceeded') {
        deps.tokenLimits.recordAlert({ matterRef: request.matterRef, source: 'user-send', exceededKinds: check.exceededKinds })
      }
    }
    // T-W2-05 / EVO-R051: the send carries the explicit three-state knowledge intent. Apply it
    // as ONE atomic binding replacement before any enrichment, so a first send cannot race the
    // renderer's pre-send select calls and a strict-range gap refuses before dispatch.
    if (request.knowledgeSelection !== undefined) {
      const kbRead = readKnowledgeBases(paths.root)
      if (kbRead.state !== 'read') return { state: 'refused' as const, code: 'knowledge-store-unavailable' }
      const selected = request.knowledgeSelection.mode === 'explicit_none'
        ? []
        : request.knowledgeSelection.mode === 'use_default'
          ? request.knowledgeSelection.resolvedDefaultKbIds
          : request.knowledgeSelection.selectedKbIds
      if (selected.length > 4) return { state: 'refused' as const, code: 'selection-limit-reached' }
      const scopeFailure = checkKnowledgeStrictScope(kbRead.bases, selected)
      if (scopeFailure !== null) return { state: 'refused' as const, code: scopeFailure.code }
      if (deps.sessionContextBindings === undefined) return { state: 'refused' as const, code: 'persistence-unavailable' }
      const applied = deps.sessionContextBindings.replaceKnowledgeBases(request.matterRef, selected, [])
      if (applied.state !== 'saved') return { state: 'refused' as const, code: applied.code }
    }
    const prefix = inputSelections.carryPrefix(request.matterRef)
    const combinedRaw = prefix + request.text
    const isSlashCommand = combinedRaw.replace(/^\[\s*@(?:preset|expert):[a-z0-9-]+\]\s*/iu, '').trimStart().startsWith('/')
    const activePlan = isSlashCommand
      ? null
      : (deps.plans !== undefined
        ? deps.plans.readActiveExecutionPlan(request.matterRef)
        : readActiveExecutionPlanFromFile(join(paths.root, DATA_FILES.mattersPlans), request.matterRef))
    const acceptedPlanContext = activePlan === null
      ? null
      : (deps.plans?.serializeAcceptedPlanForHost(request.matterRef) ?? formatAcceptedPlanForHost(activePlan))
    const excludeMemoryForTurn = request.excludeMemoryForTurn === true
      || activePlan?.excludeMemoryForTurn === true
      || combinedRaw.includes('[memory:skip-turn]')

    const liveMcpTools = await readLiveMcpToolsSnapshot((endpoint, payload) => host.bridgeCall(endpoint, payload))
    const persistedContextBinding = deps.sessionContextBindings?.get(request.matterRef) ?? null
    const boundPreset = persistedContextBinding?.activePresetId ?? null
    const planLeadExpertId = activePlan?.steps.find((s) => s.expertId !== null)?.expertId ?? null
    const previousSeat = resolveCanonicalSeatIdentity({ paths, boundPresetId: boundPreset })
    const targetSeat = isSlashCommand
      ? null
      : resolveCanonicalSeatIdentity({
        paths,
        explicitPresetOrExpert: request.agentPreset ?? null,
        boundPresetId: boundPreset,
        planLeadExpertId,
        rawText: combinedRaw,
      })

    const orgBoundary = resolveOrgCapabilityPolicy()
    let whitelist: ReturnType<typeof resolveDynamicExpertCapabilityWhitelist> | undefined
    if (targetSeat !== null) {
      const catalogToolNames = await readLiveCatalogToolNames()
      whitelist = resolveDynamicExpertCapabilityWhitelist({
        paths,
        expertId: targetSeat.expertId,
        presetId: targetSeat.presetId,
        ...(targetSeat.customTools === undefined ? {} : { customDeclaredTools: targetSeat.customTools }),
        persistedBinding: persistedContextBinding,
        ...(request.knowledgeSelection === undefined ? {} : { knowledgeSelection: request.knowledgeSelection }),
        liveMcpTools,
        ...(catalogToolNames === undefined ? {} : { catalogToolNames }),
        ...(orgBoundary === undefined ? {} : { organizationPolicy: orgBoundary }),
      })
      const prevTracked = lastAuditedExpertByMatter.get(request.matterRef)
      const fromExpertId = prevTracked?.expertId
        ?? (previousSeat !== null && previousSeat.expertId !== targetSeat.expertId ? previousSeat.expertId : null)
      const signature = JSON.stringify([
        whitelist.expertId,
        whitelist.allowedCategories,
        whitelist.allowedMcpServers,
        whitelist.allowedKnowledgeBaseIds,
        whitelist.allowExternalWrite,
      ])
      if (prevTracked === undefined || prevTracked.expertId !== whitelist.expertId || prevTracked.signature !== signature) {
        const trigger = prevTracked === undefined && fromExpertId === null ? 'initial-bind' : 'lead-switch'
        recordExpertWhitelistAuditIfNeeded({
          paths,
          matterRef: request.matterRef,
          fromExpertId,
          trigger,
          resolution: whitelist,
        })
        lastAuditedExpertByMatter.set(request.matterRef, { expertId: whitelist.expertId, signature })
      }
    }

    const runtimeEmbed = resolveRuntimeEmbeddingClient(process.env, undefined, paths.root)
    let queryVector: readonly number[] | null = null
    if (runtimeEmbed !== null && !excludeMemoryForTurn) {
      await syncMissingRecallVectorsAsync(paths.root, runtimeEmbed, 16).catch(() => 0)
      queryVector = await runtimeEmbed.embed(combinedRaw).catch(() => null)
    }
    const trustedRoot = trustedDefaultWorkspaceRoot(request.matterRef) ?? request.workspaceRoot
    const effectiveActivePresetId = request.agentPreset ?? targetSeat?.presetId ?? boundPreset ?? null
    const enrichmentOptions: Parameters<typeof buildCommercePromptEnrichment>[2] & {
      readonly excludeMemoryForTurn?: boolean
      readonly acceptedPlanContext?: string | null
    } = {
      deferPersist: true,
      matterRef: request.matterRef,
      workspaceRef: deps.workspaceRefOf?.(request.matterRef) ?? null,
      workspaceRoot: trustedRoot,
      activePresetId: effectiveActivePresetId,
      ...(request.knowledgeSelection === undefined ? {} : { knowledgeSelection: request.knowledgeSelection }),
      liveMcpTools,
      ...(runtimeEmbed === null || excludeMemoryForTurn ? {} : { queryVector, embedModel: runtimeEmbed.model }),
      ...(excludeMemoryForTurn ? { excludeMemoryForTurn: true } : {}),
      ...(acceptedPlanContext === null ? {} : { acceptedPlanContext }),
    }
    const enriched = buildCommercePromptEnrichment(paths, combinedRaw, enrichmentOptions)
    let outboundText = enriched.enrichedText
    if (!isSlashCommand) {
      if (excludeMemoryForTurn) {
        outboundText = stripPhysicalLongTermMemoryBlocks(outboundText)
      }
      if (acceptedPlanContext !== null && !outboundText.includes('<sage_accepted_plan')) {
        outboundText = `${outboundText}\n${acceptedPlanContext}`
      }
      if (whitelist !== undefined) {
        outboundText = attachHostRuntimeToolPolicyEnvelope(outboundText, whitelist.hostEnvelope)
      }
    }
    const planAssignedHostPreset = request.agentPreset === undefined
      && boundPreset === null
      && targetSeat !== null
      && /^(?:agt-(?:00[1-9]|0[1-4][0-9]|050)|mgt-00[1-3])$/u.test(targetSeat.presetId)
      ? targetSeat.presetId
      : undefined
    const outcome = await sessionChannel.send({
      ...request,
      ...(planAssignedHostPreset === undefined ? {} : { agentPreset: planAssignedHostPreset }),
      workspaceRoot: trustedRoot,
      text: outboundText,
    })
    if (outcome.state === 'accepted' || outcome.state === 'deferred') {
      enriched.commit(request.matterRef)
      inputSelections.consume(request.matterRef)
      commerceToolResultsByMatter.set(request.matterRef, enriched.declarations)
    }
    return outcome
  }
  const planMode = createPlanMode({
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    bindingsFile: join(paths.root, DATA_FILES.sessionsBindings),
    now: () => new Date().toISOString(),
  })

  const expertFanOut = createExpertFanOutRuntime({
    onBranchAborted: ({ subSessionId }) => {
      if (subSessionId !== null && subSessionId !== '') {
        void host.bridgeCall('session/cancel', [{ sessionId: subSessionId }]).catch(() => undefined)
      }
    },
    dispatchLane: async (lane) => {
      if (lane.signal.aborted) {
        return { ok: false, code: 'expert-branch-aborted' }
      }
      const matterRef = typeof lane.sharedSnapshot.matterRef === 'string' ? lane.sharedSnapshot.matterRef : scopedMatterRef()
      const rawWorkspaceRoot = typeof lane.sharedSnapshot.workspaceRoot === 'string' ? lane.sharedSnapshot.workspaceRoot : matterRef
      const trustedRoot = trustedDefaultWorkspaceRoot(matterRef) ?? rawWorkspaceRoot
      const persistedBinding = deps.sessionContextBindings?.get(matterRef) ?? null
      const leadSeat = resolveCanonicalSeatIdentity({ paths, boundPresetId: persistedBinding?.activePresetId ?? null })
      const branchSeat = resolveCanonicalSeatIdentity({ paths, explicitPresetOrExpert: lane.seatId }) ?? {
        expertId: lane.seatId.trim().toUpperCase(),
        presetId: expertPresetIdOf(lane.seatId) ?? 'standard',
      }
      const [liveMcpTools, catalogToolNames] = await Promise.all([
        readLiveMcpToolsSnapshot((endpoint, payload) => host.bridgeCall(endpoint, payload)),
        readLiveCatalogToolNames(),
      ])
      const orgBoundary = resolveOrgCapabilityPolicy()
      const branchWhitelist = resolveDynamicExpertCapabilityWhitelist({
        paths,
        expertId: branchSeat.expertId,
        presetId: branchSeat.presetId,
        ...('customTools' in branchSeat && branchSeat.customTools !== undefined ? { customDeclaredTools: branchSeat.customTools } : {}),
        persistedBinding,
        liveMcpTools,
        ...(catalogToolNames === undefined ? {} : { catalogToolNames }),
        ...(orgBoundary === undefined ? {} : { organizationPolicy: orgBoundary }),
      })
      recordExpertWhitelistAuditIfNeeded({
        paths,
        matterRef,
        fromExpertId: leadSeat?.expertId ?? null,
        trigger: 'branch-delegation',
        resolution: branchWhitelist,
      })

      const hostPresetId = /^(?:agt-(?:00[1-9]|0[1-4][0-9]|050)|mgt-00[1-3])$/u.test(branchSeat.presetId)
        ? branchSeat.presetId
        : expertPresetIdOf(lane.seatId)
      const created = await host.bridgeCall('session/create', [{
        cwd: trustedRoot,
        ...(hostPresetId === undefined ? {} : {
          agentPreset: hostPresetId,
          allowedToolCategories: branchWhitelist.allowedCategories,
          allowedMcpServers: branchWhitelist.allowedMcpServers,
          allowExternalWrite: branchWhitelist.allowExternalWrite,
          ...(branchWhitelist.hostEnvelope.allowedToolNames === undefined
            ? {}
            : { allowedTools: branchWhitelist.hostEnvelope.allowedToolNames }),
        }),
      }])
      if (!isRecord(created) || created.ok !== true || !isRecord(created.result)) {
        const code = isRecord(created) && typeof created.code === 'string' && created.code !== ''
          ? created.code
          : 'expert-fanout-subsession-create-failed'
        return { ok: false, code }
      }
      const subSessionId = typeof created.result.sessionId === 'string' && created.result.sessionId !== ''
        ? created.result.sessionId
        : (typeof created.result.id === 'string' && created.result.id !== '' ? created.result.id : undefined)
      if (subSessionId === undefined) {
        return { ok: false, code: 'bridge-answer-unrecognised' }
      }
      lane.bindSubSession(subSessionId)

      const parentBindings = readSessionBindings({ bindingsFile: join(paths.root, DATA_FILES.sessionsBindings) })
      const parentSessionId = parentBindings.state === 'read' ? parentBindings.bindings[matterRef] : undefined
      if (parentSessionId !== undefined && parentSessionId !== '') {
        deps.wave2Storage?.recordSessionFork({ matterRef, parentSessionId, childSessionId: subSessionId })
      }

      if (lane.signal.aborted) {
        await host.bridgeCall('session/cancel', [{ sessionId: subSessionId }]).catch(() => undefined)
        return { ok: false, code: 'expert-branch-aborted', subSessionId }
      }

      const activePlan = deps.plans !== undefined
        ? deps.plans.readActiveExecutionPlan(matterRef)
        : readActiveExecutionPlanFromFile(join(paths.root, DATA_FILES.mattersPlans), matterRef)
      const acceptedPlanContext = activePlan === null
        ? null
        : (deps.plans?.serializeAcceptedPlanForHost(matterRef) ?? formatAcceptedPlanForHost(activePlan))
      const excludeMemoryForTurn = activePlan?.excludeMemoryForTurn === true
      const depContext = lane.dependencyDeliverables.length > 0
        ? `\n【前置阶段交付摘要】\n${lane.dependencyDeliverables.map((d) => `- ${d.seatId}（${d.domain}）：${d.summary}`).join('\n')}`
        : ''
      const rawBranchPrompt = `[fan-out:${lane.seatId}] ${lane.objective}${depContext}`
      const branchEnrichmentOptions: Parameters<typeof buildCommercePromptEnrichment>[2] & {
        readonly excludeMemoryForTurn?: boolean
        readonly acceptedPlanContext?: string | null
      } = {
        deferPersist: true,
        matterRef,
        workspaceRef: deps.workspaceRefOf?.(matterRef) ?? null,
        workspaceRoot: trustedRoot,
        activePresetId: hostPresetId ?? branchSeat.presetId,
        liveMcpTools,
        ...(excludeMemoryForTurn ? { excludeMemoryForTurn: true } : {}),
        ...(acceptedPlanContext === null ? {} : { acceptedPlanContext }),
      }
      const enriched = buildCommercePromptEnrichment(paths, rawBranchPrompt, branchEnrichmentOptions)
      let branchOutboundText = enriched.enrichedText
      if (excludeMemoryForTurn) {
        branchOutboundText = stripPhysicalLongTermMemoryBlocks(branchOutboundText)
      }
      if (acceptedPlanContext !== null && !branchOutboundText.includes('<sage_accepted_plan')) {
        branchOutboundText = `${branchOutboundText}\n${acceptedPlanContext}`
      }
      branchOutboundText = attachHostRuntimeToolPolicyEnvelope(branchOutboundText, branchWhitelist.hostEnvelope)

      const branchRequestId = `fanout-${lane.branchId}-${randomUUID().slice(0, 8)}`
      let settled = false
      const onSignalAbort = (): void => {
        if (!settled) {
          void host.bridgeCall('session/cancel', [{ sessionId: subSessionId }]).catch(() => undefined)
        }
      }
      lane.signal.addEventListener('abort', onSignalAbort, { once: true })
      try {
        const prompted = await host.bridgeCall('session/prompt', [{
          requestId: branchRequestId,
          sessionId: subSessionId,
          mode: 'queue',
          text: branchOutboundText,
          ...(hostPresetId === undefined ? {} : { agentPreset: hostPresetId }),
          allowedToolCategories: branchWhitelist.allowedCategories,
          allowedMcpServers: branchWhitelist.allowedMcpServers,
          allowExternalWrite: branchWhitelist.allowExternalWrite,
          ...(branchWhitelist.hostEnvelope.allowedToolNames === undefined
            ? {}
            : { allowedTools: branchWhitelist.hostEnvelope.allowedToolNames }),
        }])
        if (!isRecord(prompted) || prompted.ok !== true || !isRecord(prompted.result) || prompted.result.accepted !== true) {
          const code = isRecord(prompted) && typeof prompted.code === 'string' && prompted.code !== ''
            ? prompted.code
            : 'expert-fanout-dispatch-failed'
          return { ok: false, code, subSessionId }
        }
        enriched.commit(matterRef)

        const completion = await waitForIsolatedSubRunCompletion(subSessionId, lane.signal)
        settled = completion.ok
        if (!completion.ok) {
          return { ok: false, code: completion.code, subSessionId }
        }
        const parsed = parseExpertSubRunCompletionOutput(completion.assistantText, lane.domain, lane.seatId)
        return {
          ok: true,
          subSessionId,
          ...parsed,
        }
      } finally {
        lane.signal.removeEventListener('abort', onSignalAbort)
        if (!settled) {
          await host.bridgeCall('session/cancel', [{ sessionId: subSessionId }]).catch(() => undefined)
        }
      }
    },
  })

  const invokeBusinessAction = createBusinessActionExecutor({
    sendWithSelections,
    trustedDefaultWorkspaceRoot,
    readLiveMcpTools: () => readLiveMcpToolsSnapshot((endpoint, payload) => host.bridgeCall(endpoint, payload)),
    ...(deps.saveAutomationDraft === undefined ? {} : { saveAutomationDraft: deps.saveAutomationDraft }),
    ...(deps.observeMatterArtifacts === undefined ? {} : { observeMatterArtifacts: deps.observeMatterArtifacts }),
    createDraft: (rawInput, allowed) => drafts.create(rawInput, allowed),
    signedIn,
    ...(deps.openWorkspacePath === undefined ? {} : { openWorkspacePath: deps.openWorkspacePath }),
    ...(deps.invokeLocalBusinessAction === undefined ? {} : { invokeLocalBusinessAction: deps.invokeLocalBusinessAction }),
    runExpertFanOut: async ({ matterRef, workspaceRoot, lanes }) => {
      const result = await expertFanOut.run({ matterRef, workspaceRoot, lanes })
      return result.ok ? { ok: true, receiptId: result.receiptId } : { ok: false, code: result.code }
    },
    nextReceiptSuffix: () => randomUUID(),
    defaultLocalExecutor: createDefaultLocalBusinessActionExecutor({
      draftsFile: join(paths.root, DATA_FILES.mattersBusinessActionDrafts),
      now: () => new Date().toISOString(),
      trustedDefaultWorkspaceRoot,
    }),
    requireExternalRevisionVerification: true,
  })
  const businessActions = createBusinessActions({
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    invoke: invokeBusinessAction,
  })
  const approvals = createApprovals({
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    bindingsFile: join(paths.root, DATA_FILES.sessionsBindings),
    now: () => new Date().toISOString(),
    pending: pendingInputs,
    ...(deps.onApprovalPending === undefined ? {} : { onNewPending: deps.onApprovalPending }),
    ...(deps.onApprovalGrantScopes === undefined ? {} : { onGrantScopes: deps.onApprovalGrantScopes }),
    ...(deps.approvalGrants === undefined ? {} : { grants: deps.approvalGrants }),
    ...(deps.capabilityLeases === undefined ? {} : { capabilityLeases: deps.capabilityLeases }),
    ...(deps.workspaceRootOf === undefined ? {} : { workspaceRootOf: deps.workspaceRootOf }),
    businessActions,
    readSandboxMode: () => readRuntimeCapabilities(paths.root).sandboxMode,
    // SAGE-W5-04: an accepted rejection with a human reason becomes a scrubbed golden-eval
    // candidate. The observer never throws into the answer path.
    onRejected: (input) => {
      createAutoGoldenEvalHarvester({ root: paths.root, now: () => new Date().toISOString() }).harvest({
        source: 'approval-rejected', matterRef: input.matterRef, requestId: input.requestId,
        toolName: input.toolName, reason: input.reason, inputSummary: `approval:${input.requestId}`,
      })
    },
  })
  const modelQueue = createModelQueue({
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    bindingsFile: join(paths.root, DATA_FILES.sessionsBindings),
    now: () => new Date().toISOString(),
  })
  const terminal = createTerminal({
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    bindingsFile: join(paths.root, DATA_FILES.sessionsBindings),
    now: () => new Date().toISOString(),
  })
  const jobs = createJobs({
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    bindingsFile: join(paths.root, DATA_FILES.sessionsBindings),
  })
  const schedule = createSchedule({
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    bindingsFile: join(paths.root, DATA_FILES.sessionsBindings),
    // T15: the Executor-binding write path — the same schedule-bindings document
    // the domain Source polls, the matter's trusted default workspace, and the
    // live preset roster for honest ref-validation.
    executor: {
      bindingsFile: join(paths.root, DATA_FILES.domainScheduleBindings),
      stateFile: join(paths.root, DATA_FILES.domainScheduleState),
      workspaceRootOf: trustedDefaultWorkspaceRoot,
      runtimeEffective: () => {
        const observation = host.readRuntimeEffective()
        return isRuntimeEffectiveObservation(observation) ? observation : undefined
      },
      randomKey: () => randomBytes(32),
    },
  })
  const feedback = createFeedback({
    filePath: join(paths.root, DATA_FILES.feedbackFeedback),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
  })
  const search = createSearch({
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    listMatterFacts: () => {
      const gate = drafts.list(signedIn())
      if (gate.state !== 'ready') return []
      const facts = []
      for (const draft of gate.drafts) {
        if (draft.status !== 'converted' || draft.matterRef === null || draft.matterRef === '') continue
        facts.push({
          matterRef: draft.matterRef,
          goal: draft.fields.goal,
          deliverable: draft.fields.deliverable,
          responsibility: draft.fields.responsibility,
          projectRef: draft.fields.projectRef,
        })
      }
      return facts
    },
    recallKnowledge: (query, limit) => {
      const unified = searchRecallUnified(paths.root, query, limit)
      const indexed = deps.wave2Storage?.recall.searchRecallIndex({ query, limit }) ?? []
      const merged = [...unified]
      const seen = new Set(merged.map((hit) => hit.id))
      for (const hit of indexed) {
        if (merged.length >= limit) break
        if (seen.has(hit.docId)) continue
        seen.add(hit.docId)
        merged.push({ id: hit.docId, kind: 'knowledge', title: hit.title, snippet: hit.snippet, baseId: hit.baseId ?? '' })
      }
      return merged
    },
    excludeSessionIds: () => new Set(sideChats.sessionIds?.() ?? []),
    customExperts: () => {
      const read = readExpertDirectory(paths.root)
      return read.state === 'read' ? read.experts : []
    },
    inboxMessages: () => {
      const read = readInboxMessages(paths.root)
      return read.state === 'read' ? read.messages : []
    },
  })
  const searchWiring = {
    search: (request: { readonly query: string }) => search.search(request.query),
  }
  const sideChats = createSideChats({
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    streamCall: (endpoint, payload, onFrame) => host.bridgeStream(endpoint, payload, onFrame),
    ensureMainSession: async (matterRef) => {
      const workspaceRoot = trustedDefaultWorkspaceRoot(matterRef)
      if (workspaceRoot === undefined) return { ok: false as const, code: 'session-workspace-unavailable' }
      return sessionChannel.ensureSession(matterRef, workspaceRoot)
    },
    sendToMain: async (matterRef, text) => {
      const workspaceRoot = trustedDefaultWorkspaceRoot(matterRef)
      if (workspaceRoot === undefined) return { state: 'refused' as const, code: 'session-workspace-unavailable' }
      const liveMcpTools = await readLiveMcpToolsSnapshot((endpoint, payload) => host.bridgeCall(endpoint, payload))
      const enriched = buildCommercePromptEnrichment(paths, text, { deferPersist: true, matterRef, workspaceRef: deps.workspaceRefOf?.(matterRef) ?? null, liveMcpTools })
      const outcome = await sessionChannel.send({ matterRef, workspaceRoot, text: enriched.enrichedText })
      if (outcome.state === 'accepted' || outcome.state === 'deferred') { enriched.commit(matterRef); commerceToolResultsByMatter.set(matterRef, enriched.declarations) }
      if (outcome.state === 'accepted') return { state: 'accepted' as const, requestId: outcome.requestId }
      if (outcome.state === 'deferred') return { state: 'deferred' as const, requestId: outcome.itemId }
      if (outcome.state === 'unknown') return { state: 'unknown' as const, code: outcome.code }
      return { state: 'refused' as const, code: outcome.code }
    },
    isPaused: (matterRef) => pendingInputs.isPaused(matterRef),
    now: () => new Date().toISOString(),
    nextId: () => randomUUID(),
    file: join(paths.root, DATA_FILES.sessionsSideChats),
    onForked: (input) => { deps.wave2Storage?.recordSessionFork(input) },
  })
  const sideChatWiring = {
    sideChats: () => sideChats.list(scopedMatterRef()),
    sideChatCreate: (request: { readonly matterRef: string }) => sideChats.create(request.matterRef),
    sideChatSend: (request: { readonly sideChatId: string, readonly text: string }) => sideChats.send(request),
    sideChatRead: (request: { readonly sideChatId: string }) => sideChats.read(request),
    sideChatReturn: (request: { readonly sideChatId: string, readonly text: string }) => sideChats.returnToMain(request),
    sideChatScope: sideChats.scopeOf,
  }
  const { findBoundKnowledgeBaseId, findBoundKnowledgeBaseIds, findConnectorImpact, onAutoCreateKnowledgeBase, onServerDeleted } = createMcpConnectorLinkPorts({ paths })
  const operationReceipts = createOperationReceiptStore({
    filePath: join(paths.root, DATA_FILES.extensionsOperationReceipts),
    now: () => new Date().toISOString(),
  })
  // T6 + MKB-05/06: one saved server IS one plugin row in cordis.local.patch.yml plus unwrapped
  // metadata and optional linked external MCP knowledge base.
  const mcpLogto = deps.mcpLogto
  const mcpLogtoBroker = mcpLogto === undefined ? null : createLogtoMcpPassthroughBroker({
    readToken: () => {
      const session = mcpLogto.readSession()
      if (session === null) return null
      const expiresMs = Date.parse(session.expiresAtIso)
      return buildLogtoSessionToken({
        accessToken: session.accessToken,
        issuer: session.issuer,
        subject: session.subject,
        expiresAtMs: Number.isFinite(expiresMs) ? expiresMs : null,
      })
    },
    refreshToken: () => mcpLogto.refreshSession(),
    ...(mcpLogto.expectedOrganizationId === undefined ? {} : { expectedOrganizationId: mcpLogto.expectedOrganizationId }),
  })
  const mcpStore = createMcpStore({
    sageRoot: paths.root,
    paths,
    callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
    findBoundKnowledgeBaseId,
    findBoundKnowledgeBaseIds,
    findConnectorImpact,
    onAutoCreateKnowledgeBase,
    onServerDeleted,
    operationReceipts,
    ...(mcpLogtoBroker === null ? {} : {
      resolveLogtoAuthorization: ({ serverName, declaration, forceRefresh }) =>
        mcpLogtoBroker.resolve(serverName, declaration, forceRefresh === true ? { forceRefresh: true } : undefined),
    }),
  })
  const mcpOAuth = createMcpOAuthCoordinator({
    sageRoot: paths.root,
    openExternal: (url) => shell.openExternal(url),
    setCredential: async (name, value) => {
      try {
        const answer = await host.bridgeCall('credentials/set', [{ name, value }]) as { readonly ok?: unknown } | null
        return answer?.ok === true
      } catch {
        return false
      }
    },
    unsetCredential: async (name) => {
      try {
        const answer = await host.bridgeCall('credentials/unset', [{ name }]) as { readonly ok?: unknown } | null
        return answer?.ok === true
      } catch {
        return false
      }
    },
  })
  // T17 (ADR-0486): the generational install store — one owner for the busy flag, the
  // install ledger, the mount row and the whole-generation transaction. The pair-drift
  // read is informational: a successful install DOES move the artifact set, and the
  // ADR-0326 republish is the remedy, not a blocker. `packaged`/`shellRoot` are computed
  // here (same facts the materialize script uses) rather than threaded through index.ts.
  const shellRoot = fileURLToPath(new URL('../..', import.meta.url))
  const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url))
  // T19 (ADR-0490): every generation transaction mints its own compatibility
  // overlay — the same shipped publications the admission path loads. In packaged
  // lineage the publications ride inside `Resources/app/publications`, so the same
  // minter resolves there; PM10 wires the clone transaction + bundled pnpm runner.
  const matrixOverlayMinter = createGenerationMatrixOverlayMinter({ now: () => new Date().toISOString() })
  // PM10 (ADR-0534): packaged installs clone the ACTIVE generation and resolve
  // through the bundled pnpm (`Resources/app/pnpm-runtime`) — env is resolved once,
  // lazily, with the login-shell PATH Wave 1 already proved necessary on GUI launch.
  let packagedEnv: Promise<NodeJS.ProcessEnv> | undefined
  const packagedPnpm = app.isPackaged
    ? createPackagedPnpmInstall({
      shellRoot,
      env: () => packagedEnv ??= (async () => {
        const login = await resolveLoginShellPath({ env: process.env }).catch(() => null)
        return {
          ...process.env,
          ...(login !== null && login.path !== undefined && login.path !== '' ? { PATH: login.path } : {}),
          HOME: app.getPath('home'),
        }
      })(),
    })
    : undefined
  const pluginInstallStore = createPluginInstallStore({
    paths,
    packaged: app.isPackaged,
    seedDir: join(shellRoot, 'seed'),
    shellRoot,
    now: () => new Date().toISOString(),
    materializePackaged: materializePackagedPluginGeneration,
    ...(packagedPnpm === undefined ? {} : { packagedInstall: packagedPnpm }),
    resealedArtifacts: [GENERATION_MATRIX_OVERLAY_FILE],
    mintCompatibilityOverlay: async (request) => {
      const mint = await matrixOverlayMinter(request)
      if (mint.kind === 'skipped') {
        process.stderr.write(`sage shell: generation matrix overlay skipped (${mint.code}${mint.detail === undefined ? '' : `: ${mint.detail}`})\n`)
        return []
      }
      process.stderr.write(`sage shell: generation matrix overlay minted (matrix ${mint.matrixId})\n`)
      return mint.files
    },
    pairDriftOf: (artifactSetDigest) => {
      const recorded = readRecordedArtifactSetDigest((relPath) => {
        try {
          return readFileSync(join(repoRoot, relPath), 'utf8')
        } catch {
          return null
        }
      })
      return recorded === undefined ? undefined : compareArtifactSetDigest(artifactSetDigest, recorded) !== null
    },
    findBoundKnowledgeBaseIds,
    operationReceipts,
  })
  const localOperationRecovery = createLocalOperationRecovery({
    store: operationReceipts,
    isMcpServerMounted: async (serverName) => {
      const live = await readLiveMcpToolsSnapshot((endpoint, payload) => host.bridgeCall(endpoint, payload))
      const key = serverName.trim().toLowerCase().replace(/-/gu, '_')
      return live.state === 'read' && (live.toolsByServer[key]?.length ?? 0) > 0
    },
    findBoundKnowledgeBaseIds,
    probeMcpServer: async (serverName) => {
      const cat = await mcpStore.catalog()
      if (cat.state !== 'read') return { ok: false, code: cat.code }
      const entry = cat.servers.find((s) => s.serverName === serverName)
      if (entry === undefined) return { ok: false, code: 'mcp-not-listed' }
      const cfg = entry.editableConfig
      const probed = await mcpStore.probe({
        serverName: entry.serverName,
        transport: entry.transport,
        ...(cfg?.transport === 'stdio' ? { command: cfg.command, args: [...cfg.args] } : {}),
        ...(cfg?.transport === 'streamable-http' ? { url: cfg.url } : {}),
      })
      return probed.state === 'probed'
        ? { ok: probed.result.ok, ...(probed.result.ok ? {} : { code: 'mcp-probe-failed' }) }
        : { ok: false, code: probed.state === 'refused' || probed.state === 'unavailable' ? probed.code : 'mcp-probe-failed' }
    },
    isPluginPending: async (name) => {
      const st = await pluginInstallStore.status()
      if (st.state !== 'read') return 'pending'
      if (st.job?.name === name) {
        if (st.job.phase === 'running') return 'pending'
        if (st.job.phase === 'failed') return 'failed'
      }
      return st.installs.some((i) => i.name === name && i.state === 'installed') ? 'installed' : 'uninstalled'
    },
  })
  // T3/T4/T6 service ports — jobs/schedule are owner-fenced bridge reads + bounded writes,
  // pluginCatalog/mcp are the local-store catalog and the local-patch server ledger.
  let connectorRegistry: ConnectorRegistry | null = null
  const getConnectorRegistry = (): ConnectorRegistry => {
    if (connectorRegistry === null) {
      connectorRegistry = createConnectorRegistry({
        sageRoot: paths.root,
        vault: createConnectorSecretVault({ sageRoot: paths.root, cipher: deps.connectorSecretCipher?.() ?? null }),
      })
    }
    return connectorRegistry
  }
  const capabilityWiring = {
    jobs: () => jobs.status({ matterRef: scopedMatterRef() }),
    jobRead: (request: { readonly jobId: string, readonly offset?: number }) => jobs.read({ matterRef: scopedMatterRef(), ...request }),
    scheduleCatalog: () => schedule.catalog(),
    scheduleCreate: (request: Record<string, unknown>, admittedMatterRef?: string) => {
      const matterRef = admittedMatterRef ?? (typeof request.matterRef === 'string' ? request.matterRef : '')
      // T15: `executorRef` is the Executor declaration, never a timing selector —
      // it must not leak into the upstream `schedule/create` payload.
      const { matterRef: _ref, action: _action, title, prompt, executorRef, ...selector } = request
      return schedule.create({
        matterRef,
        title: typeof title === 'string' ? title : '',
        prompt: typeof prompt === 'string' ? prompt : '',
        selector: selector as ScheduleSelector,
        ...(typeof executorRef === 'string' && executorRef !== '' ? { executorRef } : {}),
      })
    },
    scheduleDelete: (request: { readonly matterRef: string, readonly sessionId: string, readonly id: string }) => schedule.remove({ sessionId: request.sessionId, id: request.id }),
    pluginCatalog: createPluginCatalogReader(),
    marketController: createMarketController({
      root: paths.root,
      getActiveProfileDir: () => {
        try {
          const parsed = JSON.parse(readFileSync(paths.activeProfileFile, 'utf8')) as { generation?: unknown }
          return typeof parsed.generation === 'string' && parsed.generation !== '' ? generationProfileDir(paths, parsed.generation) : null
        } catch { return null }
      },
      getActiveGeneration: () => {
        try {
          const parsed = JSON.parse(readFileSync(paths.activeProfileFile, 'utf8')) as { generation?: unknown }
          return typeof parsed.generation === 'string' && parsed.generation !== '' ? parsed.generation : null
        } catch { return null }
      },
      installPlugin: (req) => pluginInstallStore.install(req),
      togglePlugin: (req) => pluginInstallStore.toggle(req),
      checkPluginUpdate: (req) => pluginInstallStore.checkUpdate(req),
      updatePlugin: (req) => pluginInstallStore.update(req),
      uninstallPlugin: (req) => pluginInstallStore.uninstall(req),
      installSkill: (req) => {
        const res = installSkillFiles(paths.harnessHome, req.id, req.files)
        if (res.state !== 'installed') return { ok: false, code: res.code }
        writeExtensionsCategoryLayer(paths, 'skills', [{ id: req.id, name: req.displayName, version: req.version }])
        return { ok: true, id: req.id }
      },
    }),
    // T16 (ADR-0477): the host pluginManager inventory fold — the only runtime evidence the
    // preinstalled market cards may cite. A bridge refusal or an unreadable fold degrades to
    // a named unavailable; nothing here claims installation.
    pluginInventory: async (): Promise<ExtensionsRuntimeState> => {
      const answer = await host.bridgeCall('extensions/plugin-inventory', [{}])
      if (answer === null || typeof answer !== 'object' || Array.isArray(answer)) {
        return { state: 'unavailable', code: 'plugin-inventory-unavailable' }
      }
      const outcome = answer as { readonly ok?: unknown, readonly code?: unknown, readonly result?: unknown }
      if (outcome.ok !== true) {
        return {
          state: 'unavailable',
          code: typeof outcome.code === 'string' && outcome.code !== '' ? outcome.code : 'plugin-inventory-unavailable',
        }
      }
      const result = outcome.result
      const candidate = {
        state: 'read' as const,
        entries: result !== null && typeof result === 'object' && !Array.isArray(result)
          ? (result as { readonly entries?: unknown }).entries : undefined,
      }
      return isExtensionsRuntimeState(candidate)
        ? candidate
        : { state: 'unavailable', code: 'plugin-inventory-unreadable' }
    },
    mcpCatalog: () => mcpStore.catalog(),
    mcpSave: (request: McpSaveRequest) => mcpStore.save(request),
    mcpDelete: (id: string, deleteOptions?: { readonly clearCredentials?: boolean }) => mcpStore.remove(id, deleteOptions),
    mcpProbe: (request: McpProbeRequest) => mcpStore.probe(request),
    mcpSmokeCheck: (request: Extract<import('../appservice/contracts.js').McpRouteWriteRequest, { readonly action: 'smoke-check' }>) => mcpStore.smokeCheck(request),
    mcpRestartHost: async ({ force }: { readonly force: boolean }) => {
      if (!force) {
        let busy = false
        if (deps.hasActiveSessionTurn !== undefined) {
          busy = await deps.hasActiveSessionTurn()
        } else {
          const matterRef = scopedMatterRef()
          if (matterRef !== '') {
            const status = await sessionChannel.read({ matterRef }).catch(() => undefined)
            busy = status?.state === 'read' && status.execution === 'executing'
          }
        }
        if (busy) return { state: 'refused' as const, code: 'session-busy-confirm-required' }
      }
      if (deps.scheduleHostRestart === undefined || !deps.scheduleHostRestart()) {
        return { state: 'refused' as const, code: 'host-restart-unavailable' }
      }
      clearAllMcpPendingRestart(paths.root)
      return { state: 'restarting' as const }
    },
    mcpOAuth: async (request: Extract<import('../appservice/contracts.js').McpRouteWriteRequest, { readonly action: 'oauth-start' | 'oauth-refresh' | 'oauth-revoke' }>) => {
      if (request.action === 'oauth-start' || request.action === 'oauth-refresh') {
        const outcome = request.action === 'oauth-start'
          ? await mcpOAuth.authorize(request)
          : await mcpOAuth.refresh(request)
        if (outcome.state === 'oauth-authorized') {
          let accountSummary = request.serverName
          try {
            accountSummary = new URL(outcome.resource).host || request.serverName
          } catch {
            accountSummary = request.serverName
          }
          setMcpMetadataAccountSummary(paths.root, request.serverName, accountSummary, 'authorized')
        }
        return outcome
      }
      const outcome = await mcpOAuth.revoke(request)
      if (outcome.state === 'refused') return outcome
      setMcpMetadataAuthState(paths.root, request.serverName, 'revoked')
      const operationId = `mcp-revoke:${request.serverName}:${randomUUID().slice(0, 8)}`
      const steps: import('../domain/evo-contracts.js').OperationStepReceipt[] = [
        {
          operationId,
          stepKey: 'save_connection',
          state: 'succeeded',
          retainedObjectSummary: `已清除 ${request.serverName} 本机授权凭据`,
          retryableSingleStep: false,
        },
        {
          operationId,
          stepKey: 'verify_auth',
          state: outcome.remote === 'revoked' ? 'succeeded' : 'unknown_timeout',
          retainedObjectSummary: outcome.remote === 'revoked'
            ? '远端授权服务端已确认吊销'
            : '远端吊销状态待核对（本机授权已清除）',
          retryableSingleStep: outcome.remote !== 'revoked',
        },
      ]
      const recorded = operationReceipts.record({ operationId, targetType: 'mcp', targetRef: request.serverName, steps })
      return {
        ...outcome,
        serverName: request.serverName,
        operationSteps: recorded?.steps ?? steps,
      }
    },
    mcpConnectorRegistry: async (request: Extract<import('../appservice/contracts.js').McpRouteWriteRequest, { readonly action: 'connector-export' | 'connector-discover' | 'connector-revoke' }>) => {
      try {
        const registry = getConnectorRegistry()
        if (request.action === 'connector-export') {
          return {
            state: 'connector-registry' as const,
            operation: 'export' as const,
            payload: { mcpServers: registry.exportSanitizedConnectors().mcpServers },
          }
        }
        if (request.action === 'connector-revoke') {
          const revoked = await registry.revokeConnector(request.id)
          return {
            state: 'connector-registry' as const,
            operation: 'revoke' as const,
            payload: { ok: revoked.ok, purgedSecretRefs: [...revoked.purgedSecretRefs], terminated: revoked.terminated },
          }
        }
        const discovered = await registry.discoverManifest(
          request.baseUrl,
          request.connectorId === undefined ? {} : { connectorId: request.connectorId },
        )
        if (!discovered.ok) return { state: 'refused' as const, code: discovered.code }
        return {
          state: 'connector-registry' as const,
          operation: 'discover' as const,
          payload: { manifest: discovered.manifest, sourceUrl: discovered.sourceUrl },
        }
      } catch {
        return { state: 'unavailable' as const, code: 'mcp-connector-registry-unavailable' }
      }
    },
    // A11: the global tool catalog + the connector-grant footnote. The reader never consumes
    // grants (list() is the revocation surface); an absent ledger reports `grantsState:
    // unavailable`, never "no grants".
    toolsCatalog: createToolsCatalogReader({
      callBridge: (endpoint, payload) => host.bridgeCall(endpoint, payload),
      ...(deps.approvalGrants === undefined ? {} : { grants: deps.approvalGrants }),
    }),
    pluginInstall: (request: import('../appservice/contracts.js').PluginInstallLegacyRequest) => pluginInstallStore.install(request),
    pluginInstallStatus: () => pluginInstallStore.status(),
  }
  return { inputSelections, sendWithSelections, planMode, approvals, businessActions, expertFanOut, modelQueue, terminal, jobs, schedule, feedback, searchWiring, sideChatWiring, capabilityWiring, localOperationRecovery }
}

/** Wave F1 (ADR-0698): session UX wiring, turn-adjudicated notification delivery, and per-matter
 *  history/clarification/anchor/flag stores extracted from `main/index.ts`. */
export function createMainSessionUxAndTurnDelivery(input: {
  readonly paths: import('../profile/paths.js').SagePaths
  readonly host: SessionHostPort
  readonly scopedMatterRef: () => string
  readonly selectedMatterRef: () => string | undefined
  readonly sessionChannel: SessionChannel
  readonly pendingInputs: ReturnType<typeof createPendingInputs>
  readonly settings: SettingsStore
  readonly telemetry: RunTelemetry
  readonly rootEligibility: RootEligibility
  readonly matterList: () => Pick<MatterList, 'derive'>
  readonly matterAdmin: () => Pick<MatterAdminStore, 'rename'>
  readonly approvals: () => { readonly read: NonNullable<Parameters<typeof createSessionUxWiring>[0]['attention']>['readApprovals'] }
  readonly deliverNotification: (notice: {
    readonly category: 'taskDone' | 'needsAction'
    readonly kind: 'task'
    readonly title: string
    readonly body: string
    readonly deepLink?: { readonly matterRef: string; readonly requestId: string | null }
  }) => void
  readonly distillMemory: (input: { readonly matterRef: string; readonly goal: string; readonly readReply: () => Promise<string | null> }, callBridge: import('./runtime/bridge-answer.js').BridgeCaller) => Promise<unknown>
}) {
  const clipNoticeText = (text: string): string => (text.length > 200 ? `${text.slice(0, 200)}…` : text)
  const clarifications = createClarifications({
    callBridge: (endpoint, payload) => input.host.bridgeCall(endpoint, payload),
    bindingsFile: join(input.paths.root, DATA_FILES.sessionsBindings),
    now: () => new Date().toISOString(),
    pending: input.pendingInputs,
    onNewPending: (event) => {
      input.deliverNotification({
        category: 'needsAction',
        kind: 'task',
        title: '需要你补充',
        body: clipNoticeText(event.question),
        deepLink: { matterRef: event.matterRef, requestId: event.requestId },
      })
    },
  })
  const sessionUxWiring = createSessionUxWiring({
    scopedMatterRef: input.scopedMatterRef,
    sessionChannel: input.sessionChannel,
    callBridge: (endpoint, payload) => input.host.bridgeCall(endpoint, payload),
    scratchDir: join(input.paths.root, 'session-suggestions'),
    readPromptSuggestionsEnabled: () => input.settings.snapshot().families.general.promptSuggestions !== false,
    recordUsage: (matterRef, status, meta) => { input.telemetry.recordTurnEnd(matterRef, status, meta) },
    nextId: () => randomUUID(),
    rootEligibility: input.rootEligibility,
    powerBlockerPort: {
      start: (type) => powerSaveBlocker.start(type),
      stop: (id) => powerSaveBlocker.stop(id),
      isStarted: (id) => powerSaveBlocker.isStarted(id),
    },
    attention: {
      bindingsFile: join(input.paths.root, DATA_FILES.sessionsBindings),
      listActiveMatters: () => {
        const list = input.matterList().derive()
        const active = input.selectedMatterRef()
        return list.state === 'read'
          ? list.items.filter((i) => i.lifecycle === 'active' && i.matterRef !== null).map((i) => ({ matterRef: i.matterRef!, title: i.title, updatedAt: i.updatedAt, active: i.matterRef === active }))
          : []
      },
      readApprovals: (req) => input.approvals().read(req),
      readClarifications: (req) => clarifications.read(req),
      now: () => new Date().toISOString(),
    },
    titleSync: {
      renameSession: (req) => input.sessionChannel.rename(req),
      renameMatter: (req) => input.matterAdmin().rename(req),
    },
  })
  const sessionHistory = createSessionHistory({
    callBridge: (endpoint, payload) => input.host.bridgeCall(endpoint, payload),
    bindingsFile: join(input.paths.root, DATA_FILES.sessionsBindings),
    now: () => new Date().toISOString(),
  })
  const sessionAnchors = createSessionAnchors({
    callBridge: (endpoint, payload) => input.host.bridgeCall(endpoint, payload),
    bindingsFile: join(input.paths.root, DATA_FILES.sessionsBindings),
    now: () => new Date().toISOString(),
  })
  const messageFlags = createMessageFlags({
    filePath: join(input.paths.root, DATA_FILES.sessionsMessageFlags),
    now: () => new Date().toISOString(),
  })
  const deliverTurnAdjudicated = (event: { readonly matterRef: string; readonly endKind: string; readonly goal: string; readonly attemptId: string }): void => {
    const goal = clipNoticeText(event.goal)
    sessionUxWiring.recordAttentionTurnEnd(event.matterRef, event.endKind)
    if (event.endKind === 'completed') {
      void input.distillMemory({
        matterRef: event.matterRef,
        goal: event.goal,
        readReply: async () => {
          const s = await input.sessionChannel.read({ matterRef: event.matterRef })
          return s.state === 'read' ? s.reply.text : null
        },
      }, (ep, pl) => input.host.bridgeCall(ep, pl)).catch(() => undefined)
      input.deliverNotification({ category: 'taskDone', kind: 'task', title: '回复已完成', body: goal === '' ? '会话回合已完成' : goal })
      return
    }
    if (event.endKind === 'aborted') return
    const title = event.endKind === 'interrupted' ? '回合被中断' : event.endKind === 'max-tokens' ? '回复超出长度上限' : '回复失败'
    input.deliverNotification({
      category: 'needsAction',
      kind: 'task',
      title,
      body: goal === '' ? '本次回合未完成' : goal,
      deepLink: { matterRef: event.matterRef, requestId: null },
    })
  }
  return { sessionUxWiring, sessionHistory, clarifications, sessionAnchors, messageFlags, deliverTurnAdjudicated }
}
