/** R5 / R8: the two device-local runners that have no matter or session binding, kept out of
 *  `app-service.ts` so the assembler stays under its 2000-line contract.
 *
 *  Both ride the same admission kernel as the settings and knowledge writes; only the DTO and
 *  the unavailable code differ. Their validators live here too, next to the runner that consumes
 *  them, so a wire change cannot update one half. */
import { randomUUID } from 'node:crypto'

import { serviceJson } from '../appservice/errors.js'
import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'
import { NOTIFICATION_CATEGORIES } from '../appservice/contracts.js'
import type {
  AcceptanceDecideOutcome,
  AcceptanceDecisionRequest,
  ApprovalGrantRevokeOutcome,
  ApprovalGrantRevokeRequest,
  ArtifactAllListResult,
  ArtifactDiff,
  ArtifactExportResult,
  ArtifactVersionList,
  AttachmentThumbnail,
  AttentionSummaryView,
  AutomationWriteOutcome,
  AutomationWriteRequest,
  DiagnosticBundle,
  DiagnosticsOpenCrashDumpsOutcome,
  DomainTicketWriteOutcome,
  DomainTicketWriteRequest,
  ExcelDiffLocalOutcome,
  ExcelDiffLocalRequest,
  KnowledgeBaseDetail,
  NotificationWriteOutcome,
  NotificationWriteRequest,
  RepoWikiGenerateOutcome,
  RepoWikiGenerateRequest,
  WorkspacePickExisting,
  WorkspacePickOutcome,
  WorkspaceRuleRecord,
  WorkspaceRuleWriteOutcome,
  WorkspaceRuleWriteRequest,
  StorefrontDraftOutcome,
  StorefrontDraftRequest,
} from '../appservice/contracts.js'
import { isArtifactAllListResult, isArtifactDiff, isArtifactExportResult, isArtifactVersionList } from './matter/artifact-versions.js'
import { isDiagnosticBundle } from './settings/diagnostics-bundle.js'
import type { FramePolicyState } from './shell/frame-policy.js'
import type { McpRouteWriteRequest, PluginInstallRouteRequest } from '../appservice/contracts.js'
import type { McpProbeRequest, McpSaveRequest, McpServersStatus, McpWriteOutcome } from './extensions/mcp.js'
import { isCredentialRefHeaderValue, isMcpProbeResultView, isSensitiveHeaderName } from './extensions/mcp-config-codec.js'
import type { PluginInstallStatus, PluginInstallWriteOutcome } from './extensions/plugin-install.js'
import { hasExactKeys, isCanonicalIsoTimestamp } from './dto-validation.js'
import { isValidAutomationSchedule } from '../base/automation-schedule.js'
import { isRecord } from '../base/record.js'

/** The narrow option surface these runners read; `SageAppServiceOptions` satisfies it. */
export interface LocalSystemRunnerOptions {
  readonly callerBinding?: { readonly correlation: string } | null
  readonly framePolicySnapshot?: () => FramePolicyState
  readonly knowledgeRead?: (request: { readonly baseId: string }) => KnowledgeBaseDetail | undefined
  readonly repoWikiGenerate?: (request: RepoWikiGenerateRequest) => Promise<RepoWikiGenerateOutcome> | RepoWikiGenerateOutcome
  readonly acceptanceDecide?: (request: AcceptanceDecisionRequest) => AcceptanceDecideOutcome
  readonly notificationWrite?: (request: NotificationWriteRequest) => NotificationWriteOutcome
  readonly approvalGrantRevoke?: (request: ApprovalGrantRevokeRequest) => ApprovalGrantRevokeOutcome
  readonly automationWrite?: (request: AutomationWriteRequest) => Promise<AutomationWriteOutcome> | AutomationWriteOutcome
  /** T9: the domain Ticket decide port; async because confirm runs the Assignment dispatch. */
  readonly domainDecide?: (request: DomainTicketWriteRequest) => Promise<DomainTicketWriteOutcome>
  readonly diagnosticsExport?: () => DiagnosticBundle | undefined
  readonly diagnosticsOpenCrashDumps?: () => Promise<DiagnosticsOpenCrashDumpsOutcome>
  /** CUX-15: cross-matter attention summary read behind device-local admission. */
  readonly attentionRead?: () => Promise<AttentionSummaryView | undefined> | AttentionSummaryView | undefined
  readonly pickWorkspace?: () => Promise<WorkspacePickOutcome>
  readonly artifactVersions?: (request: { readonly artifactId?: string }) => ArtifactVersionList | undefined
  readonly artifactDiff?: (request: {
    readonly artifactId: string
    readonly fromVersion: string
    readonly toVersion: string
  }) => ArtifactDiff | undefined
  readonly artifactExport?: (request: { readonly artifactId: string }) => ArtifactExportResult | undefined
  readonly artifactListAll?: () => ArtifactAllListResult | undefined
  /** T-W3-04: the device-local Excel review acts behind the local-system admission. */
  readonly excelDiffLocal?: (request: ExcelDiffLocalRequest) => ExcelDiffLocalOutcome
  /** T7: one run-local attachment's thumbnail read (sealed image bytes or the named refusal). */
  readonly attachmentsThumbnail?: (request: { readonly itemId: string }) => Promise<AttachmentThumbnail | undefined> | AttachmentThumbnail | undefined
  /** Figma workspace-rules domain (帧 17): device-local ledger keyed by workspaceRef. */
  readonly workspaceRulesStoreRead?: () => {
    readonly rules: readonly WorkspaceRuleRecord[]
    readonly capturedAt: string
  } | undefined
  readonly workspaceRulesStoreWrite?: (request: WorkspaceRuleWriteRequest) => WorkspaceRuleWriteOutcome | undefined
  /** T6-5 (W3): workspace storefront draft preview + publish port. */
  readonly storefrontDraftWrite?: (request: StorefrontDraftRequest) => Promise<StorefrontDraftOutcome> | StorefrontDraftOutcome
  /** Ticket T6 + MKB-05/06: the MCP server layer — patch rows + live registry fold, save/delete/probe/restart writes. */
  readonly mcpCatalog?: () => Promise<McpServersStatus>
  readonly mcpSave?: (request: McpSaveRequest) => Promise<McpWriteOutcome>
  readonly mcpDelete?: (id: string, options?: { readonly clearCredentials?: boolean }) => Promise<McpWriteOutcome>
  readonly mcpProbe?: (request: McpProbeRequest) => Promise<McpWriteOutcome>
  readonly mcpSmokeCheck?: (request: Extract<McpRouteWriteRequest, { readonly action: 'smoke-check' }>) => Promise<McpWriteOutcome>
  readonly mcpRestartHost?: (request: { readonly force: boolean }) => Promise<McpWriteOutcome>
  readonly mcpOAuth?: (request: Extract<McpRouteWriteRequest, { readonly action: 'oauth-start' | 'oauth-refresh' | 'oauth-revoke' }>) => Promise<McpWriteOutcome>
  /** T4-4: Universal connector registry bridge (export / discover / revoke). */
  readonly mcpConnectorRegistry?: (request: Extract<McpRouteWriteRequest, { readonly action: 'connector-export' | 'connector-discover' | 'connector-revoke' }>) => Promise<McpWriteOutcome>
  /** T17 (ADR-0486): the generational plugin-install store — status read + install write. */
  readonly pluginInstallStatus?: () => Promise<PluginInstallStatus>
  readonly pluginInstall?: (request: import('../appservice/contracts.js').PluginInstallLegacyRequest) => Promise<PluginInstallWriteOutcome>
  readonly marketController?: ReturnType<typeof import('./market/market-controller.js').createMarketController>
  /** The vault freshness port the write half samples before/after — optional because the
   *  callers that never write never needed to provide it. */
  readonly vault?: { readonly status: () => unknown }
}

/** Shared local-system admission ports: caller binding, pre-op ready/uncontaminated frame, and
 *  post-op frame generation freshness. Single canonical home for all local-system runners. */
export function createLocalSystemBasePorts(options: LocalSystemRunnerOptions) {
  const checkFresh = async (frameGeneration: number) => {
    const frame = options.framePolicySnapshot?.()
    if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
    return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
  }
  return {
    verifyCaller: async () => {
      const binding = options.callerBinding
      return binding === undefined || binding === null
        ? { state: 'unavailable' as const }
        : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
    },
    verifyFrame: async () => {
      const frame = options.framePolicySnapshot?.()
      return frame === undefined || !frame.ready || frame.contaminated
        ? { state: 'unavailable' as const }
        : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
    },
    checkPostReadFreshness: checkFresh,
    checkPostWriteFreshness: checkFresh,
  }
}

export function localSystemReply<T>(
  result:
    | { readonly state: 'read' | 'saved', readonly value: T }
    | { readonly code: string, readonly stage: string, readonly retryable: boolean, readonly correlation: string },
): Response {
  return 'value' in result
    ? serviceJson(result.value, 200)
    : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
}

/** R8: the knowledge detail read. Same local-system kernel as the write half — one named base,
 *  its entries, and the store's own summary of it. */
export function createKnowledgeReadRunner(options: LocalSystemRunnerOptions): (request: { readonly baseId: string }) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<KnowledgeBaseDetail>({
      correlation,
      unavailableCode: 'knowledge-store-unavailable',
      validatesReadValue: isKnowledgeBaseDetail,
      ports: {
        ...createLocalSystemBasePorts(options),
        read: async () => {
          const detail = options.knowledgeRead?.(request)
          if (detail === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: detail }
        },
      },
    })
    return localSystemReply(result)
  }
}

/** R5: the acceptance decision write. The store answers a rule refusal (`acceptance-locked`, …)
 *  as a written value so the kernel's post-write freshness still runs; the route then reports the
 *  refusal with its own code, never as a transport failure. */
export function createAcceptanceDecideRunner(options: LocalSystemRunnerOptions): (request: AcceptanceDecisionRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<AcceptanceDecideOutcome>({
      correlation,
      unavailableCode: 'acceptance-store-unavailable',
      validatesWriteValue: isAcceptanceDecideOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const written = options.acceptanceDecide?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
      },
    })
    return localSystemReply(result)
  }
}

function hasOnlyAllowedKeys(record: Record<string, unknown>, required: readonly string[], optional: readonly string[]): boolean {
  const keys = Object.keys(record)
  return required.every((k) => keys.includes(k)) && keys.every((k) => required.includes(k) || optional.includes(k))
}

function isValidMcpBindingView(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!hasOnlyAllowedKeys(value, ['mcpServerName', 'usageProtocol', 'unavailableFallbackText'], ['recommendedPresetRef', 'connectorRemoved', 'ownershipScope', 'sourceRange', 'connectorRemovedReason', 'connectorRemovedAt'])) return false
  return typeof value.mcpServerName === 'string' && value.mcpServerName !== ''
    && typeof value.usageProtocol === 'string'
    && typeof value.unavailableFallbackText === 'string'
    && (value.recommendedPresetRef === undefined || typeof value.recommendedPresetRef === 'string')
    && (value.connectorRemoved === undefined || typeof value.connectorRemoved === 'boolean')
    && (value.ownershipScope === undefined || (typeof value.ownershipScope === 'string' && ['personal', 'org', 'business_domain', 'business_scenario', 'company', 'sage_pack'].includes(value.ownershipScope)))
    && (value.sourceRange === undefined || isValidSourceRangeView(value.sourceRange))
    && (value.connectorRemovedReason === undefined || (typeof value.connectorRemovedReason === 'string' && value.connectorRemovedReason.length <= 64))
    && (value.connectorRemovedAt === undefined || (typeof value.connectorRemovedAt === 'string' && !Number.isNaN(Date.parse(value.connectorRemovedAt))))
}

function isValidSourceRangeView(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!hasOnlyAllowedKeys(value, ['connectionId', 'rangeMode', 'containerRefs', 'validationState'], [])) return false
  if (typeof value.connectionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value.connectionId)) return false
  if (value.rangeMode !== 'entire_connection' && value.rangeMode !== 'scoped_containers') return false
  if (value.validationState !== 'pending' && value.validationState !== 'verified' && value.validationState !== 'inaccessible' && value.validationState !== 'unsupported' && value.validationState !== 'stale') return false
  if (!Array.isArray(value.containerRefs) || value.containerRefs.length > 64) return false
  return value.containerRefs.every((raw) => {
    if (!isRecord(raw)) return false
    if (!hasOnlyAllowedKeys(raw, ['externalId', 'isDynamicContainer'], ['label'])) return false
    return typeof raw.externalId === 'string' && raw.externalId !== ''
      && (raw.label === undefined || typeof raw.label === 'string')
      && typeof raw.isDynamicContainer === 'boolean'
  })
}

/** R8 + MKB-06: the detail DTO is closed — a base summary plus entries, or the named unavailable. */
function isKnowledgeBaseDetail(value: unknown): value is KnowledgeBaseDetail {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') {
    return hasExactKeys(record, ['reason', 'state'])
      && (record.reason === 'knowledge-store-unavailable' || record.reason === 'knowledge-base-not-found')
  }
  if (record.state !== 'read' || !hasExactKeys(record, ['base', 'entries', 'state'])) return false
  const base = record.base
  if (base === null || typeof base !== 'object' || Array.isArray(base)) return false
  const baseRec = base as Record<string, unknown>
  if (!hasOnlyAllowedKeys(baseRec, ['baseId', 'documentCount', 'name', 'path', 'scope', 'updatedAt', 'workspaceRefs'], ['citationEnabled', 'kind', 'mcpBinding'])) {
    return false
  }
  if (baseRec.citationEnabled !== undefined && typeof baseRec.citationEnabled !== 'boolean') return false
  if (baseRec.kind !== undefined && baseRec.kind !== 'local' && baseRec.kind !== 'mcp') return false
  if (baseRec.mcpBinding !== undefined && !isValidMcpBindingView(baseRec.mcpBinding)) return false
  if (!Array.isArray(record.entries)) return false
  return record.entries.every((entry) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return false
    const row = entry as Record<string, unknown>
    return hasExactKeys(row, ['baseId', 'content', 'createdAt', 'entryId', 'sourceRef', 'title'])
      && typeof row.entryId === 'string' && row.entryId !== ''
      && typeof row.baseId === 'string' && row.baseId !== ''
      && typeof row.title === 'string'
      && typeof row.content === 'string'
      && typeof row.createdAt === 'string'
      && (row.sourceRef === null || typeof row.sourceRef === 'string')
  })
}

/** R5: the decision receipt is the store's own value — a saved decision (+ optional lock), a
 *  named rule refusal, or the store unavailable. Nothing else may leave the write path. */
function isAcceptanceDecideOutcome(value: unknown): value is AcceptanceDecideOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') {
    return hasExactKeys(record, ['reason', 'state']) && record.reason === 'acceptance-store-unavailable'
  }
  if (record.state === 'refused') {
    return hasExactKeys(record, ['code', 'state'])
      && (record.code === 'acceptance-locked' || record.code === 'acceptance-reason-required' || record.code === 'acceptance-invalid')
  }
  if (record.state !== 'saved' || !hasExactKeys(record, ['decision', 'lock', 'state'])) return false
  const decision = record.decision
  if (decision === null || typeof decision !== 'object' || Array.isArray(decision)) return false
  const row = decision as Record<string, unknown>
  if (!hasExactKeys(row, ['artifactVersion', 'decidedAt', 'decisionId', 'matterRef', 'outcome', 'reason'])) return false
  if (typeof row.decisionId !== 'string' || row.decisionId === '') return false
  if (row.outcome !== 'accepted' && row.outcome !== 'returned') return false
  if (typeof row.reason !== 'string') return false
  if (row.artifactVersion !== null && typeof row.artifactVersion !== 'string') return false
  if (typeof row.decidedAt !== 'string' || !isCanonicalIsoTimestamp(row.decidedAt)) return false
  if (record.lock === null) return true
  if (typeof record.lock !== 'object' || Array.isArray(record.lock)) return false
  const lock = record.lock as Record<string, unknown>
  return hasExactKeys(lock, ['artifactVersion', 'lockedAt', 'matterRef'])
    && typeof lock.matterRef === 'string'
    && typeof lock.artifactVersion === 'string' && lock.artifactVersion !== ''
    && typeof lock.lockedAt === 'string' && isCanonicalIsoTimestamp(lock.lockedAt)
}

/** P04: the local extensions store read. Same admission family as the other device-local reads;
 *  the per-category empty-vs-absent distinction rides the DTO, never a synthesized row. */

/** R10: the notification write. Same local-system kernel as the acceptance write: the store's
 *  named refusal (`notification-not-found`) is a written value, so the post-write freshness check
 *  still runs and the route reports the refusal with its own code. */
export function createNotificationWriteRunner(options: LocalSystemRunnerOptions): (request: NotificationWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<NotificationWriteOutcome>({
      correlation,
      unavailableCode: 'notification-store-unavailable',
      validatesWriteValue: isNotificationWriteOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const written = options.notificationWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
      },
    })
    return localSystemReply(result)
  }
}

/** B03: the approval-grant revoke. Same local-system kernel as the notification write: the
 *  store's named refusal (`approval-grant-not-found`) is a written value, so the post-write
 *  freshness check still runs and the route reports the refusal with its own code. */
export function createApprovalGrantRevokeRunner(options: LocalSystemRunnerOptions): (request: ApprovalGrantRevokeRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<ApprovalGrantRevokeOutcome>({
      correlation,
      unavailableCode: 'approval-grants-unavailable',
      validatesWriteValue: isApprovalGrantRevokeOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const written = options.approvalGrantRevoke?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
      },
    })
    return localSystemReply(result)
  }
}

/** B03: the receipt is the store's own value — a recorded revocation or a named refusal. */
function isApprovalGrantRevokeOutcome(value: unknown): value is ApprovalGrantRevokeOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'refused') {
    return hasExactKeys(record, ['code', 'state'])
      && (record.code === 'approval-grant-not-found' || record.code === 'approval-grants-unavailable')
  }
  return record.state === 'recorded'
    && hasExactKeys(record, ['grantId', 'state'])
    && typeof record.grantId === 'string' && record.grantId !== ''
}

/** R11: the automation write. The refusal (`automation-no-playbook`, `automation-not-found`) is
 *  the store's own named answer and travels whole, exactly like the acceptance family. */
export function createAutomationWriteRunner(options: LocalSystemRunnerOptions): (request: AutomationWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<AutomationWriteOutcome>({
      correlation,
      unavailableCode: 'automation-store-unavailable',
      validatesWriteValue: isAutomationWriteOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const written = options.automationWrite?.(request)
          const resolved = await written
          if (resolved === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: resolved }
        },
      },
    })
    return localSystemReply(result)
  }
}

function isNotificationRecord(value: unknown): value is { readonly notificationId: string, readonly kind: 'task' | 'service' | 'system', readonly title: string, readonly body: string, readonly readAt: string | null, readonly createdAt: string, readonly category?: string } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  // `category`/`action` are the delivery path's optional main-minted tags — strip them before
  // the exact-keys check, then validate each against its own closed shape when present.
  const { category, action, ...rest } = record
  const actionOk = action === undefined
    || (isRecord(action)
      && hasExactKeys(action, ['kind', 'ticketId'])
      && action.kind === 'domain-ticket'
      && typeof action.ticketId === 'string' && action.ticketId !== '' && action.ticketId.length <= 128)
  return hasExactKeys(rest, ['body', 'createdAt', 'kind', 'notificationId', 'readAt', 'title'])
    && (category === undefined || (typeof category === 'string' && (NOTIFICATION_CATEGORIES as readonly string[]).includes(category)))
    && actionOk
    && typeof record.notificationId === 'string' && record.notificationId !== ''
    && (record.kind === 'task' || record.kind === 'service' || record.kind === 'system')
    && typeof record.title === 'string'
    && typeof record.body === 'string'
    && (record.readAt === null || (typeof record.readAt === 'string' && isCanonicalIsoTimestamp(record.readAt)))
    && typeof record.createdAt === 'string' && isCanonicalIsoTimestamp(record.createdAt)
}

/** R10: the receipt is the store's own value — one saved record (or null after mark-all-read)
 *  with a real changed count, a named refusal, or the store unavailable. */
function isNotificationWriteOutcome(value: unknown): value is NotificationWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') {
    return hasExactKeys(record, ['reason', 'state']) && record.reason === 'notification-store-unavailable'
  }
  if (record.state === 'refused') {
    return hasExactKeys(record, ['code', 'state'])
      && (record.code === 'notification-not-found' || record.code === 'notification-invalid')
  }
  return record.state === 'saved'
    && hasExactKeys(record, ['changed', 'record', 'state'])
    && Number.isSafeInteger(record.changed) && (record.changed as number) >= 0
    && (record.record === null || isNotificationRecord(record.record))
}

function isAutomationSchedule(value: unknown): boolean {
  return isValidAutomationSchedule(value)
}

function isAutomationDefinition(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  // T9 + BC-15: `executor` and `misfirePolicy` are optional fields stripped before exact-keys check.
  const { executor, misfirePolicy, ...rest } = record
  const misfireOk = misfirePolicy === undefined || misfirePolicy === 'skip' || misfirePolicy === 'run-once'
  const executorOk = executor === undefined || executor === null
    || (isRecord(executor)
      && typeof executor.workspaceRoot === 'string' && executor.workspaceRoot !== ''
      && typeof executor.expertRef === 'string' && executor.expertRef !== ''
      && (executor.matterRef === undefined || executor.matterRef === null || typeof executor.matterRef === 'string')
      && Object.keys(executor).every((key) => ['workspaceRoot', 'expertRef', 'matterRef'].includes(key)))
  return hasExactKeys(rest, ['definitionId', 'enabled', 'name', 'nextRunAt', 'playbookRef', 'schedule'])
    && misfireOk
    && executorOk
    && typeof record.definitionId === 'string' && record.definitionId !== ''
    && typeof record.name === 'string' && record.name !== ''
    && isAutomationSchedule(record.schedule)
    && (record.playbookRef === null || (typeof record.playbookRef === 'string' && record.playbookRef !== ''))
    && typeof record.enabled === 'boolean'
    && (record.nextRunAt === null || (typeof record.nextRunAt === 'string' && isCanonicalIsoTimestamp(record.nextRunAt)))
}

function isAutomationRun(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return hasExactKeys(record, ['definitionId', 'endedAt', 'outcome', 'reason', 'runId', 'startedAt'])
    && typeof record.runId === 'string' && record.runId !== ''
    && typeof record.definitionId === 'string' && record.definitionId !== ''
    && typeof record.startedAt === 'string' && isCanonicalIsoTimestamp(record.startedAt)
    && (record.endedAt === null || (typeof record.endedAt === 'string' && isCanonicalIsoTimestamp(record.endedAt)))
    && (record.outcome === 'running' || record.outcome === 'succeeded' || record.outcome === 'failed' || record.outcome === 'skipped')
    && (record.reason === null || typeof record.reason === 'string')
}

/** R11: the receipt is a saved definition, one written run, a named refusal, or the store
 *  unavailable. A run is `skipped`/`executor-not-wired` until an executor exists. */
function isAutomationWriteOutcome(value: unknown): value is AutomationWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') {
    return hasExactKeys(record, ['reason', 'state']) && record.reason === 'automation-store-unavailable'
  }
  if (record.state === 'refused') {
    return hasExactKeys(record, ['code', 'state'])
      && (
        record.code === 'automation-not-found'
        || record.code === 'automation-no-playbook'
        || record.code === 'automation-invalid'
        || record.code === 'mgt-advisory-only-unattended-forbidden'
        || record.code === 'launch-agent-schedule-unsupported'
        || record.code === 'launch-agent-sync-failed'
      )
  }
  if (record.state === 'saved') {
    return hasExactKeys(record, ['definition', 'state']) && isAutomationDefinition(record.definition)
  }
  if (record.state === 'deleted') {
    return hasExactKeys(record, ['definitionId', 'state'])
      && typeof record.definitionId === 'string' && record.definitionId !== ''
  }
  return record.state === 'ran' && hasExactKeys(record, ['run', 'state']) && isAutomationRun(record.run)
}

function isDomainTicketRecord(value: unknown): boolean {
  if (!isRecord(value)) return false
  return hasExactKeys(value, ['createdAt', 'decidedAt', 'endReason', 'endedAt', 'instruction', 'lastDispatch', 'mandate', 'state', 'summary', 'threadKey', 'ticketId', 'triggerKeys'])
    && typeof value.ticketId === 'string' && value.ticketId !== ''
    && (value.state === 'pending' || value.state === 'confirmed' || value.state === 'running' || value.state === 'ended')
}

function isDomainSourceView(value: unknown): boolean {
  if (!isRecord(value) || typeof value.armed !== 'boolean'
    || (value.reason !== null && typeof value.reason !== 'string')) return false
  if (value.kind === 'fs-watch') {
    return hasExactKeys(value, ['armed', 'directory', 'kind', 'reason', 'watchId'])
      && typeof value.watchId === 'string' && value.watchId !== ''
      && typeof value.directory === 'string'
  }
  if (value.kind === 'schedule') {
    return hasExactKeys(value, ['armed', 'kind', 'reason', 'scheduleId'])
      && typeof value.scheduleId === 'string' && value.scheduleId !== ''
  }
  if (value.kind === 'webhook') {
    return hasExactKeys(value, ['armed', 'kind', 'reason', 'sourceId'])
      && typeof value.sourceId === 'string' && value.sourceId !== ''
  }
  return false
}

function isDomainTicketWriteOutcome(value: unknown): value is DomainTicketWriteOutcome {
  if (!isRecord(value)) return false
  if (value.state === 'unavailable') {
    return hasExactKeys(value, ['reason', 'state']) && value.reason === 'domain-store-unavailable'
  }
  if (value.state === 'refused') {
    return hasExactKeys(value, ['code', 'state'])
      && (value.code === 'ticket-not-found'
        || value.code === 'ticket-not-pending'
        || value.code === 'source-not-found'
        || value.code === 'source-invalid'
        || value.code === 'workspace-path-not-adoptable')
  }
  if (value.state === 'sources-saved') {
    return hasExactKeys(value, ['sources', 'state'])
      && Array.isArray(value.sources)
      && value.sources.every(isDomainSourceView)
  }
  return value.state === 'saved'
    && hasExactKeys(value, ['state', 'ticket'])
    && isDomainTicketRecord(value.ticket)
}

function isRepoWikiProjectValue(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (typeof value.workspaceId !== 'string' || value.workspaceId === '') return false
  if (typeof value.title !== 'string' || value.title === '') return false
  if (value.status !== 'ungenerated' && value.status !== 'generated' && value.status !== 'failed') return false
  if (typeof value.pageCount !== 'number' || !Number.isSafeInteger(value.pageCount) || value.pageCount < 0) return false
  if (typeof value.cardCount !== 'number' || !Number.isSafeInteger(value.cardCount) || value.cardCount < 0) return false
  if (value.failureCode !== undefined && typeof value.failureCode !== 'string') return false
  if (value.updatedAt !== undefined && typeof value.updatedAt !== 'string') return false
  if (value.scannedFiles !== undefined && (!Number.isSafeInteger(value.scannedFiles) || (value.scannedFiles as number) < 0)) return false
  if (value.skippedSymlinks !== undefined && (!Number.isSafeInteger(value.skippedSymlinks) || (value.skippedSymlinks as number) < 0)) return false
  if (value.truncated !== undefined && typeof value.truncated !== 'boolean') return false
  return true
}

function isRepoWikiGenerateOutcome(value: unknown): value is RepoWikiGenerateOutcome {
  if (!isRecord(value)) return false
  if (value.state === 'unavailable') {
    return hasExactKeys(value, ['reason', 'state']) && value.reason === 'repo-wiki-store-unavailable'
  }
  if (value.state === 'refused') {
    return hasExactKeys(value, ['code', 'state'])
      && (value.code === 'workspace-not-found' || value.code === 'workspace-path-not-adoptable')
  }
  if (value.state === 'failed') {
    return hasExactKeys(value, ['code', 'project', 'state'])
      && typeof value.code === 'string' && value.code !== ''
      && isRepoWikiProjectValue(value.project)
  }
  return value.state === 'generated'
    && hasExactKeys(value, ['project', 'state'])
    && isRepoWikiProjectValue(value.project)
}

/** A07 / E2E-12: on-demand repoWiki generation behind local-system write admission. */
export function createRepoWikiGenerateRunner(options: LocalSystemRunnerOptions): (request: RepoWikiGenerateRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<RepoWikiGenerateOutcome>({
      correlation,
      unavailableCode: 'repo-wiki-store-unavailable',
      validatesWriteValue: isRepoWikiGenerateOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const written = await options.repoWikiGenerate?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
      },
    })
    return localSystemReply(result)
  }
}

/** T9: the domain decide write. The engine's own refusal codes (`ticket-not-found`,
 *  `ticket-not-pending`) travel whole; the dispatch await lives inside the port. */
export function createDomainWriteRunner(options: LocalSystemRunnerOptions): (request: DomainTicketWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<DomainTicketWriteOutcome>({
      correlation,
      unavailableCode: 'domain-store-unavailable',
      validatesWriteValue: isDomainTicketWriteOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const written = await options.domainDecide?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
      },
    })
    return localSystemReply(result)
  }
}

/** R12: the diagnostics export. Same device-local read kernel as the knowledge detail read; the
 *  value is the closed bundle, never the raw readout (which carries the machine data root). */
export function createDiagnosticsExportRunner(options: LocalSystemRunnerOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<DiagnosticBundle>({
      correlation,
      unavailableCode: 'diagnostics-unavailable',
      validatesReadValue: isDiagnosticBundle,
      ports: {
        ...createLocalSystemBasePorts(options),
        read: async () => {
          const bundle = options.diagnosticsExport?.()
          if (bundle === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: bundle }
        },
      },
    })
    return localSystemReply(result)
  }
}

function isNonNegativeSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** CUX-15: strict validator for cross-matter attention summary payloads. */
export function isAttentionSummaryView(value: unknown): value is AttentionSummaryView {
  if (!isRecord(value)) return false
  if (!hasExactKeys(value, ['counts', 'items', 'state', 'total', 'updatedAt'])) return false
  if (value.state !== 'read' || !isNonNegativeSafeInt(value.total) || !isCanonicalIsoTimestamp(value.updatedAt)) return false
  if (!isRecord(value.counts) || !hasExactKeys(value.counts, ['approval', 'clarification', 'failed'])) return false
  const { approval, clarification, failed } = value.counts
  if (!isNonNegativeSafeInt(approval) || !isNonNegativeSafeInt(clarification) || !isNonNegativeSafeInt(failed)) return false
  if (approval + clarification + failed !== value.total) return false
  if (!Array.isArray(value.items) || value.items.length !== value.total) return false
  return value.items.every((item) => {
    if (!isRecord(item) || !hasExactKeys(item, ['kind', 'label', 'matterRef', 'matterTitle', 'requestId', 'updatedAt'])) return false
    if (item.kind !== 'approval' && item.kind !== 'clarification' && item.kind !== 'failed') return false
    if (typeof item.matterRef !== 'string' || item.matterRef === '') return false
    if (typeof item.matterTitle !== 'string' || typeof item.label !== 'string') return false
    if (item.requestId !== null && (typeof item.requestId !== 'string' || item.requestId === '')) return false
    return isCanonicalIsoTimestamp(item.updatedAt)
  })
}

/** CUX-15 (B5): cross-matter attention summary behind local-system read admission. */
export function createAttentionReadRunner(options: LocalSystemRunnerOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<AttentionSummaryView>({
      correlation,
      unavailableCode: 'attention-unavailable',
      validatesReadValue: isAttentionSummaryView,
      ports: {
        ...createLocalSystemBasePorts(options),
        read: async () => {
          const summary = await options.attentionRead?.()
          if (summary === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: summary }
        },
      },
    })
    return localSystemReply(result)
  }
}

function isExcelDiffLocalOutcome(value: unknown): value is ExcelDiffLocalOutcome {
  if (!isRecord(value) || typeof value.state !== 'string') return false
  if (value.state === 'opened' || value.state === 'read') {
    return isRecord(value.review) && typeof value.review.reviewId === 'string' && value.review.reviewId !== ''
  }
  if (value.state === 'snapshots-listed') {
    return Array.isArray(value.snapshots) && value.snapshots.every((snap) => (
      isRecord(snap)
      && typeof snap.snapshotId === 'string' && snap.snapshotId !== ''
      && typeof snap.path === 'string' && snap.path !== ''
      && typeof snap.createdAt === 'string' && snap.createdAt !== ''
      && typeof snap.beforeSha256 === 'string' && snap.beforeSha256 !== ''
      && typeof snap.afterSha256 === 'string' && snap.afterSha256 !== ''
      && isNonNegativeSafeInt(snap.changedCellsCount)
      && typeof snap.diskConflict === 'boolean'
      && (snap.undoState === 'available' || snap.undoState === 'restored')
    ))
  }
  if (value.state === 'snapshot-diff') {
    return isRecord(value.diff)
      && typeof value.diff.snapshotId === 'string' && value.diff.snapshotId !== ''
      && typeof value.diff.path === 'string' && value.diff.path !== ''
      && typeof value.diff.beforeSha256 === 'string' && value.diff.beforeSha256 !== ''
      && typeof value.diff.afterSha256 === 'string' && value.diff.afterSha256 !== ''
      && typeof value.diff.diskConflict === 'boolean'
      && isNonNegativeSafeInt(value.diff.changedCellsCount)
      && Array.isArray(value.diff.changes)
      && Array.isArray(value.diff.rows)
      && Array.isArray(value.diff.diffLines)
  }
  if (value.state === 'workbook-preview') {
    return isRecord(value.workbook)
      && typeof value.workbook.path === 'string' && value.workbook.path !== ''
      && typeof value.workbook.fileName === 'string' && value.workbook.fileName !== ''
      && typeof value.workbook.sha256 === 'string' && value.workbook.sha256 !== ''
      && isNonNegativeSafeInt(value.workbook.bytes)
      && Array.isArray(value.workbook.sheets)
  }
  if (value.state === 'unsupported') {
    return typeof value.code === 'string' && value.code !== '' && (value.side === 'original' || value.side === 'draft')
  }
  if (value.state === 'refused') return typeof value.code === 'string' && value.code !== ''
  return value.state === 'discarded'
}

/** T-W3-04: open/read/discard the isolated workbook review. Opening reads two local files and
 *  may open one window; every act is an explicit user act with a device-local side effect, so
 *  the family rides the write admission (the read kernel would not cover the window/discard). */
export function createExcelDiffReviewRunner(options: LocalSystemRunnerOptions): (request: ExcelDiffLocalRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<ExcelDiffLocalOutcome>({
      correlation,
      unavailableCode: 'excel-diff-unavailable',
      validatesWriteValue: isExcelDiffLocalOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const run = options.excelDiffLocal
          if (run === undefined) return { state: 'unavailable' as const }
          const outcome = run(request)
          return { state: 'allowed' as const, value: outcome }
        },
      },
    })
    return localSystemReply(result)
  }
}

function isDiagnosticsOpenCrashDumpsOutcome(value: unknown): value is DiagnosticsOpenCrashDumpsOutcome {
  if (!isRecord(value)) return false
  if (value.state === 'opened') return hasExactKeys(value, ['state'])
  if (value.state === 'refused') {
    return hasExactKeys(value, ['code', 'state']) && typeof value.code === 'string' && value.code !== ''
  }
  return false
}

/** NA-06: reveal the main-owned crash-dumps directory behind the same local-system read admission. */
export function createDiagnosticsOpenCrashDumpsRunner(options: LocalSystemRunnerOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<DiagnosticsOpenCrashDumpsOutcome>({
      correlation,
      unavailableCode: 'diagnostics-unavailable',
      validatesReadValue: isDiagnosticsOpenCrashDumpsOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        read: async () => {
          const open = options.diagnosticsOpenCrashDumps
          if (open === undefined) return { state: 'unavailable' as const }
          const outcome = await open().catch(() => undefined)
          return outcome === undefined
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: outcome }
        },
      },
    })
    return localSystemReply(result)
  }
}

function isWorkspacePickExisting(value: unknown): value is WorkspacePickExisting {
  if (!isRecord(value)) return false
  for (const key of Object.keys(value)) {
    if (key !== 'workspaceId' && key !== 'title' && key !== 'icon' && key !== 'color' && key !== 'description') {
      return false
    }
  }
  if (typeof value.workspaceId !== 'string' || value.workspaceId === '') return false
  if (typeof value.title !== 'string' || value.title === '') return false
  if (value.icon !== undefined && typeof value.icon !== 'string') return false
  if (value.color !== undefined && typeof value.color !== 'string') return false
  if (value.description !== undefined && typeof value.description !== 'string') return false
  return true
}

function isWorkspacePickOutcome(value: unknown): value is WorkspacePickOutcome {
  if (!isRecord(value)) return false
  if (value.state === 'cancelled') return hasExactKeys(value, ['state'])
  if (value.state === 'refused') {
    return hasExactKeys(value, ['code', 'state']) && typeof value.code === 'string' && value.code !== ''
  }
  if (value.state === 'picked') {
    for (const key of Object.keys(value)) {
      if (
        key !== 'state'
        && key !== 'candidateToken'
        && key !== 'suggestedTitle'
        && key !== 'displayPath'
        && key !== 'alreadyAdopted'
        && key !== 'existingWorkspace'
      ) {
        return false
      }
    }
    if (
      typeof value.candidateToken !== 'string' || value.candidateToken === ''
      || typeof value.suggestedTitle !== 'string' || value.suggestedTitle === ''
      || typeof value.displayPath !== 'string' || value.displayPath === ''
      || typeof value.alreadyAdopted !== 'boolean'
    ) {
      return false
    }
    if (value.existingWorkspace !== undefined && !isWorkspacePickExisting(value.existingWorkspace)) {
      return false
    }
    return true
  }
  return false
}

/** WSX-06 (ADR-0587 D2): main-owned workspace directory pick behind local-system read admission. */
export function createWorkspacePickRunner(options: LocalSystemRunnerOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<WorkspacePickOutcome>({
      correlation,
      unavailableCode: 'workspace-pick-unavailable',
      validatesReadValue: isWorkspacePickOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        read: async () => {
          const pick = options.pickWorkspace
          if (pick === undefined) return { state: 'unavailable' as const }
          const outcome = await pick().catch(() => undefined)
          return outcome === undefined
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: outcome }
        },
      },
    })
    return localSystemReply(result)
  }
}

/** T7: the closed thumbnail DTO — a read with sealed image bytes, or the store's own named
 *  refusal. An unknown item is a refusal of the read, not of the store. */
function isAttachmentThumbnail(value: unknown): value is AttachmentThumbnail {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'refused') {
    return hasExactKeys(record, ['code', 'state'])
      && (record.code === 'attachment-unknown' || record.code === 'attachment-not-image'
        || record.code === 'attachment-too-large' || record.code === 'attachment-source-changed'
        || record.code === 'attachment-unreadable')
  }
  if (record.state !== 'read' || !hasExactKeys(record, ['item', 'state'])) return false
  const item = record.item
  if (item === null || typeof item !== 'object' || Array.isArray(item)) return false
  const view = item as Record<string, unknown>
  return hasExactKeys(view, ['data', 'itemId', 'mime', 'name'])
    && typeof view.itemId === 'string' && view.itemId !== ''
    && typeof view.name === 'string' && typeof view.mime === 'string' && view.mime.startsWith('image/')
    && typeof view.data === 'string' && view.data !== ''
}

/** T7: the 资料 rail's thumbnail read — the same device-local read kernel as the diagnostics
 *  export. The store decides what it can serve; the kernel keeps caller + frame authority. */
export function createAttachmentThumbnailRunner(options: LocalSystemRunnerOptions): (request: { readonly itemId: string }) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<AttachmentThumbnail>({
      correlation,
      unavailableCode: 'attachment-thumbnail-unavailable',
      validatesReadValue: isAttachmentThumbnail,
      ports: {
        ...createLocalSystemBasePorts(options),
        read: async () => {
          const thumbnail = await options.attachmentsThumbnail?.(request)
          if (thumbnail === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: thumbnail }
        },
      },
    })
    return localSystemReply(result)
  }
}

/** R13: the artifact version list. Read-only over the artifact store's own record; an unknown
 *  artifact answers the named unavailable, never an empty history. */
export function createArtifactVersionsRunner(options: LocalSystemRunnerOptions): (request: {
  readonly artifactId?: string
  readonly scope?: 'all'
  readonly download?: boolean
}) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    if (request.scope === 'all') {
      const result = await admitLocalSystemRead<ArtifactAllListResult>({
        correlation,
        unavailableCode: 'artifact-versions-unavailable',
        validatesReadValue: isArtifactAllListResult,
        ports: {
          ...createLocalSystemBasePorts(options),
          read: async () => {
            const list = options.artifactListAll?.()
            if (list === undefined) return { state: 'unavailable' as const }
            return { state: 'allowed' as const, value: list }
          },
        },
      })
      return localSystemReply(result)
    }
    if (request.download === true && request.artifactId !== undefined) {
      const targetId = request.artifactId
      const result = await admitLocalSystemRead<ArtifactExportResult>({
        correlation,
        unavailableCode: 'artifact-versions-unavailable',
        validatesReadValue: isArtifactExportResult,
        ports: {
          ...createLocalSystemBasePorts(options),
          read: async () => {
            const exported = options.artifactExport?.({ artifactId: targetId })
            if (exported === undefined) return { state: 'unavailable' as const }
            return { state: 'allowed' as const, value: exported }
          },
        },
      })
      return localSystemReply(result)
    }
    const result = await admitLocalSystemRead<ArtifactVersionList>({
      correlation,
      unavailableCode: 'artifact-versions-unavailable',
      validatesReadValue: isArtifactVersionList,
      ports: {
        ...createLocalSystemBasePorts(options),
        read: async () => {
          const versions = options.artifactVersions?.(request)
          if (versions === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: versions }
        },
      },
    })
    return localSystemReply(result)
  }
}

/** R13: the two-version diff. It compares only versions the store really holds; a version it does
 *  not hold is named, so a diff can never be invented from a single retained version. */
export function createArtifactDiffRunner(options: LocalSystemRunnerOptions): (request: {
  readonly artifactId: string
  readonly fromVersion: string
  readonly toVersion: string
}) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<ArtifactDiff>({
      correlation,
      unavailableCode: 'artifact-versions-unavailable',
      validatesReadValue: isArtifactDiff,
      ports: {
        ...createLocalSystemBasePorts(options),
        read: async () => {
          const diff = options.artifactDiff?.(request)
          if (diff === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: diff }
        },
      },
    })
    return localSystemReply(result)
  }
}

/** Figma workspace-rules domain (帧 17): the read answers every rule row in one
 *  snapshot — the renderer scopes by workspaceRef. The write keeps the store's own
 *  verdict so a domain refusal keeps its code. */
export function createWorkspaceRulesReadRunner(options: LocalSystemRunnerOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<WorkspaceRulesReadValue>({
      correlation,
      unavailableCode: 'workspace-rules-unavailable',
      validatesReadValue: isWorkspaceRulesReadValue,
      ports: {
        ...createLocalSystemBasePorts(options),
        read: async () => {
          const store = options.workspaceRulesStoreRead?.()
          if (store === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: { state: 'read' as const, capturedAt: store.capturedAt, rules: store.rules } }
        },
      },
    })
    return localSystemReply(result)
  }
}

type WorkspaceRulesReadValue =
  | { readonly state: 'read', readonly capturedAt: string, readonly rules: readonly WorkspaceRuleRecord[] }

function isWorkspaceRulesReadValue(value: unknown): value is WorkspaceRulesReadValue {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return record.state === 'read'
    && typeof record.capturedAt === 'string' && isCanonicalIsoTimestamp(record.capturedAt)
    && Array.isArray(record.rules)
}

function isWorkspaceRuleWriteOutcome(value: unknown): value is WorkspaceRuleWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'unavailable') return true
  if (record.state === 'rejected') {
    return typeof record.code === 'string' && record.code !== '' && typeof record.message === 'string'
  }
  return record.state === 'saved'
    && record.entity === 'rule'
    && typeof record.id === 'string' && record.id !== ''
    && typeof record.savedAt === 'string' && isCanonicalIsoTimestamp(record.savedAt)
}

export function createWorkspaceRulesWriteRunner(options: LocalSystemRunnerOptions): (request: WorkspaceRuleWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<WorkspaceRuleWriteOutcome>({
      correlation,
      unavailableCode: 'workspace-rules-unavailable',
      validatesWriteValue: isWorkspaceRuleWriteOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const written = options.workspaceRulesStoreWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
      },
    })
    return localSystemReply(result)
  }
}

function isStorefrontGateView(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (value.status !== 'PASS' && value.status !== 'BLOCKED_VETO') return false
  if (typeof value.publishLocked !== 'boolean' || typeof value.continuityPassed !== 'boolean' || typeof value.compliancePassed !== 'boolean') return false
  if (!Array.isArray(value.violations)) return false
  return value.violations.every((item) => isRecord(item)
    && typeof item.gateId === 'string' && item.gateId !== ''
    && (item.gateGroup === 'ad_hook_continuity' || item.gateGroup === 'p0_compliance')
    && typeof item.categoryZh === 'string' && typeof item.field === 'string'
    && typeof item.offendingSegment === 'string' && typeof item.guidanceZh === 'string')
}

function isStorefrontDraftOutcome(value: unknown): value is StorefrontDraftOutcome {
  if (!isRecord(value)) return false
  if (value.state === 'preview') {
    return typeof value.workspaceId === 'string' && value.workspaceId !== ''
      && typeof value.skuLabel === 'string' && typeof value.marketLabel === 'string'
      && typeof value.priceSummary === 'string' && typeof value.buildSha256 === 'string'
      && typeof value.srcDoc === 'string' && typeof value.publishable === 'boolean'
      && isStorefrontGateView(value.gate)
  }
  if (value.state === 'published') {
    return typeof value.workspaceId === 'string' && value.workspaceId !== ''
      && (value.channel === 'shopify-draft-theme' || value.channel === 'static-preview-webhook')
      && typeof value.previewUrl === 'string' && typeof value.buildSha256 === 'string'
      && typeof value.auditEventId === 'string' && isStorefrontGateView(value.gate)
  }
  if (value.state === 'refused') {
    return typeof value.code === 'string' && value.code !== ''
      && (value.gate === undefined || isStorefrontGateView(value.gate))
      && (value.observedRole === undefined || typeof value.observedRole === 'string')
      && (value.messageZh === undefined || typeof value.messageZh === 'string')
  }
  return false
}

/** T6-5 (W3): workspace storefront draft preview + publish behind local-system write admission. */
export function createStorefrontDraftRunner(options: LocalSystemRunnerOptions): (request: StorefrontDraftRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<StorefrontDraftOutcome>({
      correlation,
      unavailableCode: 'storefront-draft-unavailable',
      validatesWriteValue: isStorefrontDraftOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const written = await options.storefrontDraftWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
      },
    })
    return localSystemReply(result)
  }
}


/** T6 (dsh-mcp-client 挂载): the MCP runner pair — the catalog read folds the local-patch rows
 *  with the live `mcp/tools` registry fact, the write edits exactly one row in that same file.
 *  Same device-local admission family as the extensions read; a missing port answers the named
 *  `mcp-store-unavailable` denial, never an empty server list. */

function isMcpEditableConfigView(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (value.transport === 'stdio') {
    return hasExactKeys(value, ['additionalWritableRoots', 'args', 'command', 'cwd', 'envKeys', 'transport'])
      && typeof value.command === 'string' && typeof value.cwd === 'string'
      && Array.isArray(value.args) && value.args.every((item) => typeof item === 'string')
      && Array.isArray(value.envKeys) && value.envKeys.every((item) => typeof item === 'string')
      && Array.isArray(value.additionalWritableRoots) && value.additionalWritableRoots.every((item) => typeof item === 'string')
  }
  if (value.transport === 'streamable-http') {
    if (!hasExactKeys(value, ['headerEntries', 'transport', 'url']) || typeof value.url !== 'string' || !Array.isArray(value.headerEntries)) {
      return false
    }
    return value.headerEntries.every((entry) => {
      if (!isRecord(entry) || typeof entry.name !== 'string' || entry.name === '') return false
      if (!Object.keys(entry).every((k) => ['name', 'value', 'credentialRef', 'configured'].includes(k))) return false
      if (isSensitiveHeaderName(entry.name) && entry.value !== undefined) return false
      if (entry.value !== undefined && (typeof entry.value !== 'string' || isCredentialRefHeaderValue(entry.value))) return false
      if (entry.credentialRef !== undefined && typeof entry.credentialRef !== 'string') return false
      if (entry.configured !== undefined && typeof entry.configured !== 'boolean') return false
      return true
    })
  }
  return false
}

function isMcpServerView(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (!hasOnlyAllowedKeys(
    record,
    ['id', 'serverName', 'state', 'tools', 'transport'],
    ['displayName', 'expandTemplates', 'credentialRefs', 'boundKnowledgeBaseId', 'editableConfig', 'allowFeedbackWithReadonly', 'updatedAt',
      'connectionId', 'connectorType', 'accountId', 'verifiedAccountSummary', 'systemCategory', 'configState', 'runtimeState', 'authState', 'permissionTier',
      'boundKnowledgeBaseIds', 'affectedExpertIds', 'affectedWorkflowSlugs'],
  )) {
    return false
  }
  return typeof record.id === 'string' && record.id !== ''
    && typeof record.serverName === 'string' && record.serverName !== ''
    && (record.transport === 'stdio' || record.transport === 'streamable-http')
    && (record.state === 'saved' || record.state === 'mounted' || record.state === 'saved-no-tools')
    && Array.isArray(record.tools) && record.tools.every((tool) => typeof tool === 'string')
    && (record.displayName === undefined || typeof record.displayName === 'string')
    && (record.expandTemplates === undefined || typeof record.expandTemplates === 'boolean')
    && (record.credentialRefs === undefined || (Array.isArray(record.credentialRefs) && record.credentialRefs.every((r) => typeof r === 'string')))
    && (record.boundKnowledgeBaseId === undefined || record.boundKnowledgeBaseId === null || typeof record.boundKnowledgeBaseId === 'string')
    && (record.editableConfig === undefined || isMcpEditableConfigView(record.editableConfig))
    && (record.allowFeedbackWithReadonly === undefined || typeof record.allowFeedbackWithReadonly === 'boolean')
    && (record.updatedAt === undefined || typeof record.updatedAt === 'string')
    && (record.connectionId === undefined || (typeof record.connectionId === 'string' && record.connectionId !== ''))
    && (record.connectorType === undefined || (typeof record.connectorType === 'string' && record.connectorType !== ''))
    && (record.accountId === undefined || (typeof record.accountId === 'string' && record.accountId !== ''))
    && (record.verifiedAccountSummary === undefined || record.verifiedAccountSummary === null || typeof record.verifiedAccountSummary === 'string')
    && (record.systemCategory === undefined || record.systemCategory === 'ecommerce' || record.systemCategory === 'ads_marketing'
      || record.systemCategory === 'data_search' || record.systemCategory === 'social_im'
      || record.systemCategory === 'docs_collab' || record.systemCategory === 'erp_logistics')
    && (record.configState === undefined || record.configState === 'saved' || record.configState === 'pending_restart')
    && (record.runtimeState === undefined || record.runtimeState === 'verified_active' || record.runtimeState === 'running_legacy_config' || record.runtimeState === 'unavailable')
    && (record.authState === undefined || record.authState === 'authorized' || record.authState === 'reauth_required' || record.authState === 'unauthorized' || record.authState === 'revoked')
    && (record.permissionTier === undefined || record.permissionTier === 'read_only' || record.permissionTier === 'draft_write' || record.permissionTier === 'execute')
    && (record.boundKnowledgeBaseIds === undefined || (Array.isArray(record.boundKnowledgeBaseIds) && record.boundKnowledgeBaseIds.every((id) => typeof id === 'string')))
    && (record.affectedExpertIds === undefined || (Array.isArray(record.affectedExpertIds) && record.affectedExpertIds.every((id) => typeof id === 'string')))
    && (record.affectedWorkflowSlugs === undefined || (Array.isArray(record.affectedWorkflowSlugs) && record.affectedWorkflowSlugs.every((slug) => typeof slug === 'string')))
}

function isMcpReadValue(value: unknown): value is { readonly state: 'read', readonly servers: readonly unknown[], readonly mountNote: string } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return hasExactKeys(record, ['mountNote', 'servers', 'state'])
    && record.state === 'read'
    && typeof record.mountNote === 'string'
    && Array.isArray(record.servers) && record.servers.every(isMcpServerView)
}

function isOperationStepReceipts(value: unknown): boolean {
  if (!Array.isArray(value)) return false
  return value.every((item) => isRecord(item)
    && typeof item.operationId === 'string' && item.operationId !== ''
    && typeof item.stepKey === 'string'
    && typeof item.state === 'string'
    && typeof item.retryableSingleStep === 'boolean')
}

function isMcpWriteOutcome(value: unknown): value is McpWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'saved') {
    return hasOnlyAllowedKeys(record, ['server', 'state'], ['restartRequired', 'createdBaseId', 'operationSteps'])
      && isMcpServerView(record.server)
      && (record.restartRequired === undefined || typeof record.restartRequired === 'boolean')
      && (record.createdBaseId === undefined || (typeof record.createdBaseId === 'string' && record.createdBaseId !== ''))
      && (record.operationSteps === undefined || isOperationStepReceipts(record.operationSteps))
  }
  if (record.state === 'deleted') {
    return hasOnlyAllowedKeys(record, ['id', 'state'], ['operationSteps'])
      && typeof record.id === 'string' && record.id !== ''
      && (record.operationSteps === undefined || isOperationStepReceipts(record.operationSteps))
  }
  if (record.state === 'probed') {
    return hasExactKeys(record, ['result', 'state']) && isMcpProbeResultView(record.result)
  }
  if (record.state === 'smoke-checked') {
    return hasExactKeys(record, ['report', 'state'])
      && isRecord(record.report)
      && typeof record.report.ok === 'boolean'
      && typeof record.report.toolCount === 'number'
      && typeof record.report.handshakeMs === 'number'
  }
  if (record.state === 'restarting') {
    return hasExactKeys(record, ['state'])
  }
  if (record.state === 'oauth-authorized') {
    return hasExactKeys(record, ['credentialRef', 'expiresAt', 'resource', 'serverName', 'state'])
      && typeof record.serverName === 'string' && record.serverName !== ''
      && typeof record.credentialRef === 'string' && record.credentialRef !== ''
      && typeof record.resource === 'string' && record.resource !== ''
      && (record.expiresAt === null || typeof record.expiresAt === 'string')
  }
  if (record.state === 'revoked') {
    return hasOnlyAllowedKeys(record, ['local', 'remote', 'serverName', 'state'], ['code', 'operationSteps'])
      && typeof record.serverName === 'string' && record.serverName !== ''
      && (record.remote === 'revoked' || record.remote === 'unavailable' || record.remote === 'failed')
      && (record.local === 'cleared' || record.local === 'vault-only')
      && (record.operationSteps === undefined || isOperationStepReceipts(record.operationSteps))
      && (record.code === undefined || (typeof record.code === 'string' && record.code !== ''))
  }
  if (record.state === 'refused' || record.state === 'unavailable') {
    return hasExactKeys(record, ['code', 'state']) && typeof record.code === 'string' && record.code !== ''
  }
  if (record.state === 'connector-registry') {
    return hasExactKeys(record, ['operation', 'payload', 'state'])
      && (record.operation === 'export' || record.operation === 'discover' || record.operation === 'revoke')
      && isRecord(record.payload)
  }
  return false
}

export function createMcpReadRunner(options: LocalSystemRunnerOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<{ readonly state: 'read', readonly servers: readonly unknown[], readonly mountNote: string }>({
      correlation,
      unavailableCode: 'mcp-store-unavailable',
      validatesReadValue: isMcpReadValue,
      ports: {
        ...createLocalSystemBasePorts(options),
        read: async () => {
          const beforeStatus = options.vault?.status()
          const catalog = options.mcpCatalog === undefined ? undefined : await options.mcpCatalog()
          if (catalog === undefined || catalog.state !== 'read'
            || (beforeStatus !== undefined && options.vault?.status() !== beforeStatus)) {
            return { state: 'unavailable' as const }
          }
          return { state: 'allowed' as const, value: catalog }
        },
      },
    })
    return localSystemReply(result)
  }
}

export function createMcpWriteRunner(options: LocalSystemRunnerOptions): (request: McpRouteWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<McpWriteOutcome>({
      correlation,
      unavailableCode: 'mcp-store-unavailable',
      validatesWriteValue: isMcpWriteOutcome,
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const beforeStatus = options.vault?.status()
          const written = request.action === 'save'
            ? options.mcpSave === undefined ? undefined : await options.mcpSave(request)
            : request.action === 'delete'
              ? options.mcpDelete === undefined ? undefined : await options.mcpDelete(request.id, request.clearCredentials === undefined ? undefined : { clearCredentials: request.clearCredentials })
              : request.action === 'probe'
                ? options.mcpProbe === undefined ? undefined : await options.mcpProbe(request)
                : request.action === 'restart-host'
                  ? options.mcpRestartHost === undefined ? undefined : await options.mcpRestartHost({ force: request.force === true })
                  : request.action === 'smoke-check'
                    ? options.mcpSmokeCheck === undefined ? undefined : await options.mcpSmokeCheck(request)
                    : request.action === 'connector-export' || request.action === 'connector-discover' || request.action === 'connector-revoke'
                      ? options.mcpConnectorRegistry === undefined ? undefined : await options.mcpConnectorRegistry(request)
                      : options.mcpOAuth === undefined ? undefined : await options.mcpOAuth(request)
          if (written === undefined
            || (beforeStatus !== undefined && options.vault?.status() !== beforeStatus)) {
            return { state: 'unavailable' as const }
          }
          if (written.state === 'refused' || written.state === 'unavailable') {
            // Domain refusals carry their own code on the 200 transport — same discipline as
            // the knowledge/automation family, not a transport error.
            return { state: 'allowed' as const, value: written }
          }
          return { state: 'allowed' as const, value: written }
        },
      },
    })
    return localSystemReply(result)
  }
}

/** T17 (ADR-0486): the job view's closed wire shape — the card renders phase plus the
 *  pipeline stage's own code; nothing else crosses. */
function isPluginInstallJobView(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!hasExactKeys(value, ['artifactSetDigest', 'code', 'detail', 'finishedAt', 'generation', 'id', 'mountId', 'name', 'pairDrift', 'phase', 'spec', 'startedAt'])) return false
  return typeof value.id === 'string' && typeof value.name === 'string' && typeof value.spec === 'string'
    && typeof value.mountId === 'string' && typeof value.startedAt === 'string'
    && (value.phase === 'running' || value.phase === 'installed' || value.phase === 'failed')
    && (value.finishedAt === null || typeof value.finishedAt === 'string')
    && (value.generation === null || typeof value.generation === 'string')
    && (value.code === null || typeof value.code === 'string')
    && (value.detail === null || typeof value.detail === 'string')
    && (value.artifactSetDigest === null || typeof value.artifactSetDigest === 'string')
    && (value.pairDrift === null || typeof value.pairDrift === 'boolean')
}

function isPluginInstallReadValue(value: unknown): value is PluginInstallStatus {
  if (!isRecord(value)) return false
  if (!hasExactKeys(value, ['installs', 'job', 'state']) || value.state !== 'read') return false
  if (value.job !== null && !isPluginInstallJobView(value.job)) return false
  if (!Array.isArray(value.installs)) return false
  return value.installs.every((entry) => isRecord(entry)
    && hasExactKeys(entry, ['mountDeclared', 'mountId', 'name', 'requestedAt', 'spec', 'state'])
    && typeof entry.name === 'string' && typeof entry.spec === 'string'
    && typeof entry.mountId === 'string' && typeof entry.requestedAt === 'string'
    && (entry.state === 'installed' || entry.state === 'staged')
    && typeof entry.mountDeclared === 'boolean')
}

function isPluginInstallWriteValue(value: unknown): value is PluginInstallWriteOutcome {
  if (!isRecord(value)) return false
  if (hasOnlyAllowedKeys(value, ['job', 'state'], ['operationSteps']) && value.state === 'accepted') {
    return isPluginInstallJobView(value.job)
      && (value.operationSteps === undefined || isOperationStepReceipts(value.operationSteps))
  }
  if (hasExactKeys(value, ['code', 'state']) && (value.state === 'refused' || value.state === 'unavailable')) {
    return typeof value.code === 'string' && value.code !== ''
  }
  return false
}

export function createPluginInstallReadRunner(options: LocalSystemRunnerOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<PluginInstallStatus>({
      correlation,
      unavailableCode: 'plugin-install-unavailable',
      validatesReadValue: isPluginInstallReadValue,
      ports: {
        ...createLocalSystemBasePorts(options),
        read: async () => {
          const status = options.pluginInstallStatus === undefined ? undefined : await options.pluginInstallStatus()
          return status === undefined
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: status }
        },
      },
    })
    return localSystemReply(result)
  }
}

export function createPluginInstallWriteRunner(options: LocalSystemRunnerOptions): (request: PluginInstallRouteRequest) => Promise<Response> {
  const marketWriteRunner = createMarketPluginInstallWriteRunner(options)
  return async (request) => {
    if ('action' in request) return marketWriteRunner(request)
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<PluginInstallWriteOutcome>({
      correlation,
      unavailableCode: 'plugin-install-unavailable',
      validatesWriteValue: isPluginInstallWriteValue,
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const written = options.pluginInstall === undefined ? undefined : await options.pluginInstall(request)
          // Domain refusals (busy / incompatible / already-installed / packaged) carry their
          // own code on the 200 transport — same discipline as the mcp write family.
          return written === undefined
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: written }
        },
      },
    })
    return localSystemReply(result)
  }
}

/** Wave M3 (ADR-0533): the market half of `/.sage/extensions/install` — preview/confirm and
 *  source management ride the same admitted write kernel with the same freshness re-check;
 *  the legacy runner above keeps its exact PluginInstallWriteOutcome pins untouched. */
function createMarketPluginInstallWriteRunner(options: LocalSystemRunnerOptions): (request: import('../appservice/contracts.js').MarketV2InstallActionRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<Record<string, unknown>>({
      correlation,
      unavailableCode: 'plugin-install-unavailable',
      validatesWriteValue: (v): v is Record<string, unknown> => isRecord(v),
      ports: {
        ...createLocalSystemBasePorts(options),
        write: async () => {
          const mc = options.marketController
          if (mc === undefined) return { state: 'unavailable' as const }
          let answer: unknown
          if (request.action === 'preview') answer = await mc.previewInstall({ sourceId: request.sourceId, itemId: request.itemId })
          else if (request.action === 'confirm') answer = await mc.confirmInstall(request.previewId)
          else if (request.action === 'sources-select') answer = mc.selectSource(request.kind, request.sourceId)
          else if (request.action === 'sources-add') answer = mc.addSource(request)
          else if (request.action === 'sources-remove') answer = mc.removeSource(request.kind, request.sourceId)
          else if (request.action === 'sources-reorder') answer = mc.reorderSource(request.kind, request.sourceId, request.direction)
          // PM11 (ADR-0534): lifecycle actions ride the same admitted write kernel.
          else if (request.action === 'toggle') answer = await mc.togglePlugin({ name: request.name })
          else if (request.action === 'check-update') answer = await mc.checkPluginUpdate({ name: request.name })
          else if (request.action === 'update') answer = await mc.updatePlugin({ name: request.name })
          else answer = await mc.uninstallPlugin({ name: request.name })
          return { state: 'allowed' as const, value: answer as Record<string, unknown> }
        },
      },
    })
    return localSystemReply(result)
  }
}
