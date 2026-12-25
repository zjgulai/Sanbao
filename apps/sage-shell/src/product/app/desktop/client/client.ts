export * from './client-readout-parsers.js'
export * from './commerce-closure-parsers.js'
export * from './client-source-picks.js'
export * from '../lifecycle-actions.js'
export * from './client-bootstrap.js'
export * from './client-drafts-parser.js'
export * from './client-runtime-parser.js'
export * from './client-workspace-and-inputs.js'
import { parseRuntimeCapabilities, type DesktopRuntimeCapabilities } from './client-runtime-parser.js'
import { parseAcceptance, parseAutomation, parseDomain, parseNotifications, parseScheduleCatalog, type DesktopAcceptance, type DesktopAutomation, type DesktopDomain, type DesktopNotifications, type DesktopScheduleCatalog } from '../lifecycle-actions.js'
import { parseModelConfigAgentPresetMetrics, parseModelConfigRouteMetrics, parseRoutingPolicy } from '../settings/route-metrics-parsers.js'
import { parseToolsCatalog, type DesktopToolsCatalog } from '../settings/tools-catalog-parser.js'
import { parseArtifacts, parseDesktopBillingAccountsSlot, parseDesktopCloudBillingSlot, parseLocalTokenLimits, parseMatterAdmin, parseMatterList, parseMonitor, parseOnboarding, parsePlaybookRuns, parsePlaybooks, parseReadoutDomainStores, parseReviews, parseUsage, parseUsageTokens, parseReadoutCollaboration, parseReadoutDiagnostics, parseReadoutKnowledge, parseSettingsLeaves, type DesktopCloudBillingSnapshot, type DesktopLocalTokenLimits, type DesktopReadoutCollaboration, type DesktopReadoutDiagnostics, type DesktopReadoutDomainStores, type DesktopReadoutKnowledge } from './client-readout-parsers.js'
import { parseActiveContext, parseExpertRoster, parseInputSelections, parseMatterLinks, parseSessionPlanMode, parseWorkspaces, type DesktopActiveContext, type DesktopInputSelections, type DesktopMatterLinks, type DesktopSessionPlanMode, type DesktopWorkspaceList } from './client-workspace-and-inputs.js'
import { SAGE_REQUEST_TIMEOUT_MS, SAGE_STATE_PATH, type SageViewState } from '../../../contracts.js'
import type { InboxChannelType } from '../../../../appservice/contracts.js'
import { parseDesktopSession, type DesktopSession } from '../session/session.js'
import type { DesktopExpertRoster } from '../experts/expert-runtime-state.js'
import { parseEditDraftSlot, type DesktopEditDraftSlot } from '../composer/edit-drafts.js'
import { parseDesktopAttachmentStatus, type DesktopAttachmentStatus } from '../composer/attachments.js'
import { parseStoreResilience, type BillingAccountProjection, type StoreResilienceState } from '../../../../domain/billing-account-state.js'
import { isRecord } from '../../../../base/record.js'
import { beginStateRead, commitStateRead, failStateRead, finishStateReadNotModified, isCurrentStateRead } from './read-guard.js'

export type DesktopRead =
  | { readonly kind: 'blocked'; readonly code: string }
  | { readonly kind: 'unavailable' }
  | {
      readonly kind: 'read'
      readonly runtime: SageViewState
      readonly session?: DesktopSession
      readonly workspaces?: DesktopWorkspaceList
      readonly matterLinks?: DesktopMatterLinks
      readonly activeContext?: DesktopActiveContext
      readonly modelConfig?: {
        readonly routeMetrics?: import('../settings/route-metrics-parsers.js').DesktopRouteMetrics
        readonly agentPresetMetrics?: import('../settings/route-metrics-parsers.js').DesktopAgentPresetMetrics
        readonly routing?: import('../settings/route-metrics-parsers.js').DesktopRoutingPolicy
      }
      readonly readoutDomainStores?: DesktopReadoutDomainStores
      readonly toolsCatalog?: DesktopToolsCatalog
      readonly artifacts?: DesktopArtifacts
      readonly monitor?: DesktopRunMonitor
      readonly readoutKnowledge?: DesktopReadoutKnowledge
      readonly readoutCollaboration?: DesktopReadoutCollaboration
      readonly readoutDiagnostics?: DesktopReadoutDiagnostics
      readonly settingsLeaves?: readonly DesktopSettingsLeaf[]
      readonly matterList?: DesktopMatterList
      readonly reviews?: DesktopReviews
      readonly onboarding?: DesktopOnboarding
      readonly usage?: DesktopUsage
      readonly usageTokens?: DesktopUsageTokens
      readonly billingAccounts?: BillingAccountProjection
      readonly cloudBilling?: DesktopCloudBillingSnapshot
      readonly storeResilience?: StoreResilienceState
      readonly localTokenLimits?: DesktopLocalTokenLimits
      readonly acceptance?: DesktopAcceptance
      readonly notifications?: DesktopNotifications
      readonly automation?: DesktopAutomation
      readonly domain?: DesktopDomain
      readonly scheduleCatalog?: DesktopScheduleCatalog
      readonly runtimeCapabilities?: DesktopRuntimeCapabilities
      readonly playbooks?: DesktopPlaybooks
      readonly playbookRuns?: readonly DesktopPlaybookRun[]
      readonly matterAdmin?: DesktopMatterAdmin
      readonly editDrafts?: DesktopEditDraftSlot
      readonly inputSelections?: DesktopInputSelections
      readonly sessionPlanMode?: DesktopSessionPlanMode
      readonly attachments?: DesktopAttachmentStatus
      readonly expertRoster?: DesktopExpertRoster
    }

/** ADR-0312: one settings leaf as the desktop renders it — title + honest state + where the fact
 *  comes from. No write entry exists (the machine offers none). */
export interface DesktopSettingsLeaf {
  readonly leafId: string
  readonly title: string
  readonly state: 'read' | 'unavailable'
  readonly source: string
  readonly note: string
}

/** ADR-0304: the run monitor as the desktop displays it — the steps axis plus honest
 *  state/reason rows (an unknown axis keeps its named reason; it is never a zero). */
export interface DesktopRunMonitor {
  readonly state: 'read' | 'unavailable'
  readonly steps: {
    readonly state: 'running' | 'idle' | 'unavailable'
    readonly lastTurnEnd: string | null
    readonly observedRecords: number
    readonly reason: string | null
  }
  readonly axes: readonly {
    readonly name: string
    readonly state: string
    readonly reason: string
  }[]
  readonly usage?: {
    readonly uncachedInputTokens: number
    readonly outputTokens: number
    readonly cacheReadTokens: number | null
    readonly cacheWriteTokens: number | null
    readonly at: string
  } | null
  readonly contextUsage?: {
    readonly systemTokens: number
    readonly toolsTokens: number
    readonly messageTokens: number
    readonly at: string
  } | null
}

/** ADR-0300: one artifact card as the observed feed reports it (display facts only). */
export interface DesktopArtifactCard {
  readonly artifactId: string
  readonly name: string
  readonly kind: string
  readonly bytes: number | null
  readonly state: 'ready' | 'absent' | 'unconfirmed'
  readonly preflight?: { readonly status: 'passed' | 'warning' | 'failed'; readonly summary: string; readonly checks?: readonly string[] }
}

/** ADR-0300: the side-preview state; the panel itself is the main-owned WebContentsView. */
export type DesktopArtifactPreview =
  | { readonly state: 'closed' }
  | { readonly state: 'opening'; readonly artifactId: string; readonly name: string }
  | { readonly state: 'ready'; readonly artifactId: string; readonly name: string; readonly expanded: boolean; readonly window: boolean; readonly missingFonts?: readonly string[] }
  | { readonly state: 'failed'; readonly artifactId: string; readonly name: string; readonly code: string; readonly retryable: boolean }

export interface DesktopArtifacts {
  readonly state: 'read' | 'unavailable'
  readonly cards: readonly DesktopArtifactCard[]
  readonly preview: DesktopArtifactPreview
}

/** ADR-0316 (R16): the matter roster (Ticket 032's list projection) — display facts only. */
export interface DesktopMatterTrigger {
  readonly kind: 'attempt-unknown' | 'attempt-failed' | 'pending-inputs'
  readonly ref: string
  readonly count: number | null
}
export interface DesktopMatterListItem {
  readonly itemId: string
  readonly matterRef: string | null
  readonly title: string
  readonly workspaceRef: string | null
  readonly workspaceTitle: string | null
  readonly partition: 'action' | 'in-progress' | 'acceptance'
  readonly triggers: readonly DesktopMatterTrigger[]
  readonly acceptanceCandidateCount: number
  readonly lifecycle: 'active' | 'archived'
  readonly terminal?: 'completed' | 'cancelled' | null
  readonly expertIds?: readonly string[]
  readonly scenarioSubId?: string | null
  readonly updatedAt: string
  readonly pinned: boolean
  readonly unread: boolean
  readonly inbox?: {
    readonly source: { readonly channelType: InboxChannelType, readonly channelId: string, readonly senderName: string }
    readonly assignee: string | null
    readonly delegate: string | null
    readonly handoverNote: string | null
  }
}

export type DesktopPlaybooks =
  | { readonly state: 'read', readonly playbooks: readonly DesktopPlaybook[] }
  | { readonly state: 'unavailable', readonly reason: string }

export interface DesktopPlaybook {
  readonly playbookRef: string
  readonly name: string
  readonly steps: readonly { readonly ordinal: number, readonly instruction: string, readonly expertRef: string | null, readonly dependsOn?: readonly number[] }[]
  readonly savedFrom: 'delivery' | 'orchestration'
  readonly createdAt: string
}

export interface DesktopPlaybookRunStep {
  readonly ordinal: number
  readonly instruction: string
  readonly expertRef: string | null
  readonly status: 'unrun' | 'running' | 'succeeded' | 'failed' | 'skipped'
  readonly outputRef: string | null
  readonly ackRef?: string | null
  readonly reason: string | null
  readonly startedAt: string | null
  readonly endedAt: string | null
  readonly dependsOn?: readonly number[]
}

export interface DesktopPlaybookRun {
  readonly runRef: string
  readonly playbookRef: string
  readonly playbookName: string
  readonly stepCount: number
  readonly startedAt: string
  readonly steps?: readonly DesktopPlaybookRunStep[]
}

export type DesktopUsageTokens =
  | { readonly state: 'read', readonly pressureTokens: number | null, readonly contextWindow: number | null, readonly readAt: string }
  | { readonly state: 'unavailable', readonly reason: string }

export type DesktopUsage =
  | { readonly state: 'read', readonly plan: { readonly remaining: number, readonly total: number }, readonly resources: { readonly remaining: number, readonly total: number }, readonly readAt: string }
  | { readonly state: 'unavailable', readonly reason: string }

export interface DesktopMatterList {
  readonly state: 'read' | 'unavailable'
  readonly code: string | null
  readonly items: readonly DesktopMatterListItem[]
  readonly counts: {
    readonly action: number
    readonly inProgress: number
    readonly acceptance: number
    readonly all?: number
    readonly completed?: number
    readonly cancelled?: number
  }
}

export interface DesktopReviewReport {
  readonly reportId: string
  readonly matterId: string
  readonly artifactId: string | null
  readonly verdict: string
  readonly expertIds: readonly string[]
  readonly createdAt: string
  readonly updatedAt: string
  readonly rewrittenText?: string | null
  readonly rewrittenAt?: string | null
}
export interface DesktopReviewFinding {
  readonly findingId: string
  readonly reportId: string
  readonly category: string
  readonly severity: 'high' | 'medium' | 'low'
  readonly quote: string
  readonly suggestion: string
  readonly basis: string | null
  readonly status: 'pending' | 'applied' | 'dismissed'
  readonly appliedAt: string | null
  readonly dismissedAt: string | null
  readonly createdAt: string
  readonly updatedAt: string
}
export type DesktopReviews =
  | { readonly state: 'read'; readonly capturedAt: string; readonly reports: readonly DesktopReviewReport[]; readonly findings: readonly DesktopReviewFinding[] }
  | { readonly state: 'unavailable'; readonly code: string | null }

export type DesktopOnboarding =
  | { readonly state: 'read'; readonly completed: boolean }
  | { readonly state: 'unavailable'; readonly code: string | null }

export interface DesktopMatterAdmin {
  readonly state: 'read' | 'unavailable'
  readonly entries: readonly { readonly matterRef: string, readonly archivedAt: string, readonly ground: 'completed' | 'stopped' }[]
  readonly trail: readonly { readonly at: string, readonly action: 'archive' | 'restore', readonly matterRef: string, readonly ground: 'completed' | 'stopped' | null }[]
  readonly rename: { readonly matterRef: string, readonly requested: string, readonly effective: string, readonly at: string } | null
  readonly batch: {
    readonly operation: 'archive' | 'restore'
    readonly rows: readonly { readonly matterRef: string, readonly outcome: 'ok' | 'refused', readonly code: string | null }[]
    readonly okCount: number
    readonly refusedCount: number
  } | null
}

const READ_DENIALS = new Set([
  'projection-read-unavailable',
  'projection-read-denied',
  'projection-read-stale',
  'identity-refresh-unavailable',
  'identity-refresh-rejected',
  'identity-refresh-superseded',
])

const RUNTIME_MESSAGES = {
  ready: '运行时已连接；不代表任务执行已获授权。',
  recovering: '运行时正在恢复。',
  unavailable: '运行时不可用。',
} as const

export function classifyDesktopState(input: unknown): DesktopRead {
  if (!isRecord(input)) return { kind: 'unavailable' }
  if (typeof input.code === 'string' && READ_DENIALS.has(input.code)
    && typeof input.stage === 'string' && input.stage.length > 0
    && typeof input.retryable === 'boolean'
    && typeof input.correlation === 'string' && input.correlation.length > 0) {
    return { kind: 'blocked', code: input.code }
  }
  const { service, runtime, matter } = input
  if (!isRecord(service) || service.status !== 'unavailable'
    || (service.reason !== 'identity-unavailable' && service.reason !== 'authenticated')
    || typeof service.correlation !== 'string' || service.correlation.length === 0
    || (matter !== null && (!isRecord(matter) || matter.projectionSource !== 'live'))
    || !isRecord(runtime) || typeof runtime.message !== 'string' || typeof runtime.retryable !== 'boolean'
    || (runtime.status !== 'ready' && runtime.status !== 'unavailable' && runtime.status !== 'recovering')) {
    return { kind: 'unavailable' }
  }
  const matterList = parseMatterList(input.matterList)
  const reviews = parseReviews(input.reviews)
  const onboarding = parseOnboarding(input.onboarding)
  const usage = parseUsage(input.usage)
  const usageTokens = parseUsageTokens(input.usageTokens)
  const billingAccounts = parseDesktopBillingAccountsSlot(input)
  const cloudBilling = parseDesktopCloudBillingSlot(input)
  const storeResilience = parseStoreResilience(input.storeResilience)
  const acceptance = parseAcceptance(input.acceptance)
  const notifications = parseNotifications(input.notifications)
  const automation = parseAutomation(input.automation)
  const domain = parseDomain(input.domain)
  const scheduleCatalog = parseScheduleCatalog(input.scheduleCatalog)
  const playbooks = parsePlaybooks(input.playbooks)
  const session = parseDesktopSession(input, matterList)
  const workspaces = parseWorkspaces(input.workspaces)
  const matterLinks = parseMatterLinks(input.matterLinks)
  const activeContext = parseActiveContext(input.activeContext)
  const artifacts = parseArtifacts(input.artifacts)
  const monitor = parseMonitor(input.runMonitor)
  const settingsLeaves = parseSettingsLeaves(input.settingsLeaves)
  const matterAdmin = parseMatterAdmin(input.matterAdmin)
  const editDrafts = parseEditDraftSlot(input.editDrafts)
  const inputSelections = parseInputSelections(input.inputSelections)
  const sessionPlanMode = parseSessionPlanMode(input.sessionPlanMode)
  const attachments = parseDesktopAttachmentStatus(input.attachments)
  const runtimeCapabilities = parseRuntimeCapabilities(input.runtimeCapabilities)
  const expertRoster = parseExpertRoster(input.capability)
  const readout = isRecord(input.readout) ? input.readout : null
  const readoutKnowledge = parseReadoutKnowledge(readout === null ? null : readout.knowledge)
  const readoutCollaboration = parseReadoutCollaboration(readout === null ? null : readout.collaboration)
  const readoutDiagnostics = parseReadoutDiagnostics(readout === null ? null : readout.diagnostics)
  const readoutDomainStores = parseReadoutDomainStores(readout === null ? null : readout.domainStores)
  const modelConfigSlot = input.modelConfig ?? (readout === null ? undefined : readout.modelConfig)
  const modelConfigRouting = parseRoutingPolicy(isRecord(modelConfigSlot) ? modelConfigSlot.routing : undefined)
  const modelConfigMetrics = parseModelConfigRouteMetrics(modelConfigSlot)
  const modelConfigPresetMetrics = parseModelConfigAgentPresetMetrics(modelConfigSlot)
  const toolsCatalog = parseToolsCatalog(input.toolsCatalog)
  return {
    kind: 'read',
    runtime: { status: runtime.status, message: RUNTIME_MESSAGES[runtime.status], retryable: runtime.retryable },
    ...(session === null ? {} : { session }),
    ...(workspaces === null ? {} : { workspaces }),
    ...(matterLinks === null ? {} : { matterLinks }),
    ...(activeContext === null ? {} : { activeContext }),
    ...(artifacts === null ? {} : { artifacts }),
    ...(monitor === null ? {} : { monitor }),
    ...(readoutKnowledge === null ? {} : { readoutKnowledge }),
    ...(readoutCollaboration === null ? {} : { readoutCollaboration }),
    ...(readoutDiagnostics === null ? {} : { readoutDiagnostics }),
    ...(readoutDomainStores === null ? {} : { readoutDomainStores }),
    ...(modelConfigMetrics === undefined && modelConfigPresetMetrics === undefined && modelConfigRouting === undefined
      ? {}
      : {
          modelConfig: {
            ...(modelConfigMetrics === undefined ? {} : { routeMetrics: modelConfigMetrics }),
            ...(modelConfigPresetMetrics === undefined ? {} : { agentPresetMetrics: modelConfigPresetMetrics }),
            ...(modelConfigRouting === undefined ? {} : { routing: modelConfigRouting }),
          },
        }),
    ...(toolsCatalog === undefined ? {} : { toolsCatalog }),
    ...(settingsLeaves === null ? {} : { settingsLeaves }),
    ...(matterList === null ? {} : { matterList }),
    ...(reviews === null ? {} : { reviews }),
    ...(onboarding === null ? {} : { onboarding }),
    ...(usage === null ? {} : { usage }),
    ...(usageTokens === null ? {} : { usageTokens }),
    ...(billingAccounts === null ? {} : { billingAccounts }),
    ...(cloudBilling === null ? {} : { cloudBilling }),
    ...(storeResilience === null ? {} : { storeResilience }),
    ...(() => { const v = parseLocalTokenLimits(input.localTokenLimits); return v === null ? {} : { localTokenLimits: v } })(),
    ...(acceptance === null ? {} : { acceptance }),
    ...(notifications === null ? {} : { notifications }),
    ...(automation === null ? {} : { automation }),
    ...(domain === null ? {} : { domain }),
    ...(scheduleCatalog === null ? {} : { scheduleCatalog }),
    ...(playbooks === null ? {} : { playbooks, playbookRuns: parsePlaybookRuns(input.playbookRuns) }),
    ...(matterAdmin === null ? {} : { matterAdmin }),
    ...(editDrafts === null ? {} : { editDrafts }),
    ...(inputSelections === null ? {} : { inputSelections }),
    ...(sessionPlanMode === null ? {} : { sessionPlanMode }),
    ...(attachments === null ? {} : { attachments }),
    ...(runtimeCapabilities === null ? {} : { runtimeCapabilities }),
    ...(expertRoster === null ? {} : { expertRoster }),
  }
}

export async function readDesktopState(): Promise<DesktopRead> {
  const ticket = beginStateRead(SAGE_REQUEST_TIMEOUT_MS)
  try {
    const response = await fetch(SAGE_STATE_PATH, {
      method: 'GET',
      cache: 'no-store',
      ...(ticket.etag !== null && ticket.cachedParsed !== null ? { headers: { 'if-none-match': ticket.etag } } : {}),
      signal: ticket.signal,
    })
    if (response.status === 304) return finishStateReadNotModified(ticket.seq, ticket.cachedParsed)
    if (!response.ok) return failStateRead(ticket.seq)
    const nextEtag = response.headers?.get?.('etag') ?? null
    if (typeof response.text === 'function') {
      const raw = await response.text()
      if (!isCurrentStateRead(ticket.seq)) return finishStateReadNotModified(ticket.seq, ticket.cachedParsed)
      if (raw === ticket.cachedRaw && ticket.cachedParsed !== null) {
        return commitStateRead(ticket.seq, { raw, etag: nextEtag ?? ticket.etag, parsed: ticket.cachedParsed })
      }
      return commitStateRead(ticket.seq, { raw, etag: nextEtag, parsed: classifyDesktopState(JSON.parse(raw)) })
    }
    const parsed = classifyDesktopState(await response.json())
    return commitStateRead(ticket.seq, { raw: null, etag: nextEtag, parsed })
  } catch {
    return failStateRead(ticket.seq)
  }
}
