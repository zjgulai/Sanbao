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
  ArtifactDiff,
  ArtifactVersionList,
  AttachmentThumbnail,
  AttentionSummaryView,
  AutomationWriteOutcome,
  AutomationWriteRequest,
  DiagnosticBundle,
  DiagnosticsOpenCrashDumpsOutcome,
  DomainTicketWriteOutcome,
  DomainTicketWriteRequest,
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
} from '../appservice/contracts.js'
import { isArtifactDiff, isArtifactVersionList } from './matter/artifact-versions.js'
import { isDiagnosticBundle } from './settings/diagnostics-bundle.js'
import type { FramePolicyState } from './shell/frame-policy.js'
import type { McpRouteWriteRequest, PluginInstallRouteRequest } from '../appservice/contracts.js'
import type { McpProbeRequest, McpSaveRequest, McpServersStatus, McpWriteOutcome } from './extensions/mcp.js'
import { isCredentialRefHeaderValue, isMcpProbeResultView, isSensitiveHeaderName } from './extensions/mcp-config-codec.js'
import type { PluginInstallStatus, PluginInstallWriteOutcome } from './extensions/plugin-install.js'
import { hasExactKeys, isCanonicalIsoTimestamp } from './dto-validation.js'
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
  readonly automationWrite?: (request: AutomationWriteRequest) => AutomationWriteOutcome
  /** T9: the domain Ticket decide port; async because confirm runs the Assignment dispatch. */
  readonly domainDecide?: (request: DomainTicketWriteRequest) => Promise<DomainTicketWriteOutcome>
  readonly diagnosticsExport?: () => DiagnosticBundle | undefined
  readonly diagnosticsOpenCrashDumps?: () => Promise<DiagnosticsOpenCrashDumpsOutcome>
  /** CUX-15: cross-matter attention summary read behind device-local admission. */
  readonly attentionRead?: () => Promise<AttentionSummaryView | undefined> | AttentionSummaryView | undefined
  readonly pickWorkspace?: () => Promise<WorkspacePickOutcome>
  readonly artifactVersions?: (request: { readonly artifactId: string }) => ArtifactVersionList | undefined
  readonly artifactDiff?: (request: {
    readonly artifactId: string
    readonly fromVersion: string
    readonly toVersion: string
  }) => ArtifactDiff | undefined
  /** T7: one run-local attachment's thumbnail read (sealed image bytes or the named refusal). */
  readonly attachmentsThumbnail?: (request: { readonly itemId: string }) => Promise<AttachmentThumbnail | undefined> | AttachmentThumbnail | undefined
  /** Figma workspace-rules domain (帧 17): device-local ledger keyed by workspaceRef. */
  readonly workspaceRulesStoreRead?: () => {
    readonly rules: readonly WorkspaceRuleRecord[]
    readonly capturedAt: string
  } | undefined
  readonly workspaceRulesStoreWrite?: (request: WorkspaceRuleWriteRequest) => WorkspaceRuleWriteOutcome | undefined
  /** Ticket T6 + MKB-05/06: the MCP server layer — patch rows + live registry fold, save/delete/probe/restart writes. */
  readonly mcpCatalog?: () => Promise<McpServersStatus>
  readonly mcpSave?: (request: McpSaveRequest) => Promise<McpWriteOutcome>
  readonly mcpDelete?: (id: string, options?: { readonly clearCredentials?: boolean }) => Promise<McpWriteOutcome>
  readonly mcpProbe?: (request: McpProbeRequest) => Promise<McpWriteOutcome>
  readonly mcpRestartHost?: (request: { readonly force: boolean }) => Promise<McpWriteOutcome>
  /** T17 (ADR-0486): the generational plugin-install store — status read + install write. */
  readonly pluginInstallStatus?: () => Promise<PluginInstallStatus>
  readonly pluginInstall?: (request: import('../appservice/contracts.js').PluginInstallLegacyRequest) => Promise<PluginInstallWriteOutcome>
  readonly marketController?: ReturnType<typeof import('./market/market-controller.js').createMarketController>
  /** The vault freshness port the write half samples before/after — optional because the
   *  callers that never write never needed to provide it. */
  readonly vault?: { readonly status: () => unknown }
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
        read: async () => {
          const detail = options.knowledgeRead?.(request)
          if (detail === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: detail }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        write: async () => {
          const written = options.acceptanceDecide?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

function hasOnlyAllowedKeys(record: Record<string, unknown>, required: readonly string[], optional: readonly string[]): boolean {
  const keys = Object.keys(record)
  return required.every((k) => keys.includes(k)) && keys.every((k) => required.includes(k) || optional.includes(k))
}

function isValidMcpBindingView(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!hasOnlyAllowedKeys(value, ['mcpServerName', 'usageProtocol', 'unavailableFallbackText'], ['recommendedPresetRef', 'connectorRemoved'])) return false
  return typeof value.mcpServerName === 'string' && value.mcpServerName !== ''
    && typeof value.usageProtocol === 'string'
    && typeof value.unavailableFallbackText === 'string'
    && (value.recommendedPresetRef === undefined || typeof value.recommendedPresetRef === 'string')
    && (value.connectorRemoved === undefined || typeof value.connectorRemoved === 'boolean')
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
        write: async () => {
          const written = options.notificationWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        write: async () => {
          const written = options.approvalGrantRevoke?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        write: async () => {
          const written = options.automationWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.kind === 'manual') return hasExactKeys(record, ['kind'])
  return record.kind === 'minutes'
    && hasExactKeys(record, ['everyMinutes', 'kind'])
    && Number.isSafeInteger(record.everyMinutes)
    && (record.everyMinutes as number) >= 1 && (record.everyMinutes as number) <= 10080
}

function isAutomationDefinition(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  // T9: `executor` is the definition's optional declared binding — strip it before the
  // exact-keys check, then validate its own closed shape when present.
  const { executor, ...rest } = record
  const executorOk = executor === undefined || executor === null
    || (isRecord(executor)
      && typeof executor.workspaceRoot === 'string' && executor.workspaceRoot !== ''
      && typeof executor.expertRef === 'string' && executor.expertRef !== ''
      && (executor.matterRef === undefined || executor.matterRef === null || typeof executor.matterRef === 'string')
      && Object.keys(executor).every((key) => ['workspaceRoot', 'expertRef', 'matterRef'].includes(key)))
  return hasExactKeys(rest, ['definitionId', 'enabled', 'name', 'nextRunAt', 'playbookRef', 'schedule'])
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
      && (record.code === 'automation-not-found' || record.code === 'automation-no-playbook' || record.code === 'automation-invalid' || record.code === 'mgt-advisory-only-unattended-forbidden')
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
        write: async () => {
          const written = await options.repoWikiGenerate?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        write: async () => {
          const written = await options.domainDecide?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        read: async () => {
          const bundle = options.diagnosticsExport?.()
          if (bundle === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: bundle }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        read: async () => {
          const summary = await options.attentionRead?.()
          if (summary === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: summary }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        read: async () => {
          const open = options.diagnosticsOpenCrashDumps
          if (open === undefined) return { state: 'unavailable' as const }
          const outcome = await open().catch(() => undefined)
          return outcome === undefined
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: outcome }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        read: async () => {
          const pick = options.pickWorkspace
          if (pick === undefined) return { state: 'unavailable' as const }
          const outcome = await pick().catch(() => undefined)
          return outcome === undefined
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: outcome }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        read: async () => {
          const thumbnail = await options.attachmentsThumbnail?.(request)
          if (thumbnail === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: thumbnail }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

/** R13: the artifact version list. Read-only over the artifact store's own record; an unknown
 *  artifact answers the named unavailable, never an empty history. */
export function createArtifactVersionsRunner(options: LocalSystemRunnerOptions): (request: { readonly artifactId: string }) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<ArtifactVersionList>({
      correlation,
      unavailableCode: 'artifact-versions-unavailable',
      validatesReadValue: isArtifactVersionList,
      ports: {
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
        read: async () => {
          const versions = options.artifactVersions?.(request)
          if (versions === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: versions }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        read: async () => {
          const diff = options.artifactDiff?.(request)
          if (diff === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: diff }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        read: async () => {
          const store = options.workspaceRulesStoreRead?.()
          if (store === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: { state: 'read' as const, capturedAt: store.capturedAt, rules: store.rules } }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        write: async () => {
          const written = options.workspaceRulesStoreWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
    ['displayName', 'expandTemplates', 'credentialRefs', 'boundKnowledgeBaseId', 'editableConfig', 'allowFeedbackWithReadonly'],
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
}

function isMcpReadValue(value: unknown): value is { readonly state: 'read', readonly servers: readonly unknown[], readonly mountNote: string } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return hasExactKeys(record, ['mountNote', 'servers', 'state'])
    && record.state === 'read'
    && typeof record.mountNote === 'string'
    && Array.isArray(record.servers) && record.servers.every(isMcpServerView)
}

function isMcpWriteOutcome(value: unknown): value is McpWriteOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'saved') {
    return hasOnlyAllowedKeys(record, ['server', 'state'], ['restartRequired', 'createdBaseId'])
      && isMcpServerView(record.server)
      && (record.restartRequired === undefined || typeof record.restartRequired === 'boolean')
      && (record.createdBaseId === undefined || (typeof record.createdBaseId === 'string' && record.createdBaseId !== ''))
  }
  if (record.state === 'deleted') {
    return hasExactKeys(record, ['id', 'state']) && typeof record.id === 'string' && record.id !== ''
  }
  if (record.state === 'probed') {
    return hasExactKeys(record, ['result', 'state']) && isMcpProbeResultView(record.result)
  }
  if (record.state === 'restarting') {
    return hasExactKeys(record, ['state'])
  }
  if (record.state === 'refused' || record.state === 'unavailable') {
    return hasExactKeys(record, ['code', 'state']) && typeof record.code === 'string' && record.code !== ''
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
        read: async () => {
          const beforeStatus = options.vault?.status()
          const catalog = options.mcpCatalog === undefined ? undefined : await options.mcpCatalog()
          if (catalog === undefined || catalog.state !== 'read'
            || (beforeStatus !== undefined && options.vault?.status() !== beforeStatus)) {
            return { state: 'unavailable' as const }
          }
          return { state: 'allowed' as const, value: catalog }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        write: async () => {
          const beforeStatus = options.vault?.status()
          const written = request.action === 'save'
            ? options.mcpSave === undefined ? undefined : await options.mcpSave(request)
            : request.action === 'delete'
              ? options.mcpDelete === undefined ? undefined : await options.mcpDelete(request.id, request.clearCredentials === undefined ? undefined : { clearCredentials: request.clearCredentials })
              : request.action === 'probe'
                ? options.mcpProbe === undefined ? undefined : await options.mcpProbe(request)
                : options.mcpRestartHost === undefined ? undefined : await options.mcpRestartHost({ force: request.force === true })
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
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
  if (hasExactKeys(value, ['job', 'state']) && value.state === 'accepted') {
    return isPluginInstallJobView(value.job)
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
        read: async () => {
          const status = options.pluginInstallStatus === undefined ? undefined : await options.pluginInstallStatus()
          return status === undefined
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: status }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        write: async () => {
          const written = options.pluginInstall === undefined ? undefined : await options.pluginInstall(request)
          // Domain refusals (busy / incompatible / already-installed / packaged) carry their
          // own code on the 200 transport — same discipline as the mcp write family.
          return written === undefined
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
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
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}
