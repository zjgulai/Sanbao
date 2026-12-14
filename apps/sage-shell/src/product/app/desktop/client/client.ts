export * from './client-readout-parsers.js'
export * from './client-source-picks.js'
export * from '../lifecycle-actions.js'
export * from './client-bootstrap.js'
export * from './client-drafts-parser.js'
export * from './client-runtime-parser.js'
import { parseRuntimeCapabilities, type DesktopRuntimeCapabilities } from './client-runtime-parser.js'
import { parseAcceptance, parseAutomation, parseDomain, parseNotifications, parseScheduleCatalog, type DesktopAcceptance, type DesktopAutomation, type DesktopDomain, type DesktopNotifications, type DesktopScheduleCatalog } from '../lifecycle-actions.js'
import { parseModelConfigAgentPresetMetrics, parseModelConfigRouteMetrics, parseRoutingPolicy } from '../settings/route-metrics-parsers.js'
import { parseToolsCatalog, type DesktopToolsCatalog } from '../settings/tools-catalog-parser.js'
import { parseArtifacts, parseLocalTokenLimits, parseMatterAdmin, parseMatterList, parseMonitor, parseOnboarding, parsePlaybookRuns, parsePlaybooks, parseReadoutDomainStores, parseReviews, parseUsage, parseUsageTokens, parseReadoutCollaboration, parseReadoutDiagnostics, parseReadoutKnowledge, parseSettingsLeaves, type DesktopLocalTokenLimits, type DesktopReadoutCollaboration, type DesktopReadoutDiagnostics, type DesktopReadoutDomainStores, type DesktopReadoutKnowledge } from './client-readout-parsers.js'
import { SAGE_REQUEST_TIMEOUT_MS, SAGE_STATE_PATH, type SageViewState } from '../../../contracts.js'
import type { InboxChannelType } from '../../../../appservice/contracts.js'
import { parseDesktopSession, type DesktopSession } from '../session/session.js'
import type { DesktopExpertRoster } from '../experts/expert-runtime-state.js'
import { parseEditDraftSlot, type DesktopEditDraftSlot } from '../composer/edit-drafts.js'
import { parseDesktopAttachmentStatus, type DesktopAttachmentStatus } from '../composer/attachments.js'
import { isNonEmptyString, isRecord, isSafeCount, parseArrayStrict } from '../../../../base/record.js'
import type { OperationStepReceipt } from '../../../../domain/evo-contracts.js'
import { parseOperationStepReceipts } from '../knowledge/operation-receipts.js'
import { beginStateRead, commitStateRead, failStateRead, finishStateReadNotModified, isCurrentStateRead } from './read-guard.js'

export type DesktopRead =
  | { readonly kind: 'blocked'; readonly code: string }
  | { readonly kind: 'unavailable' }
  | {
      readonly kind: 'read'
      readonly runtime: SageViewState
      readonly session?: DesktopSession
      /** T03: the three optional workspace-projection slots. Each is carried only when the slot
       *  survived its own strict per-field validation; a malformed slot is omitted, never fatal. */
      readonly workspaces?: DesktopWorkspaceList
      readonly matterLinks?: DesktopMatterLinks
      readonly activeContext?: DesktopActiveContext
      /** A17: the per-route telemetry aggregate; absent when the producer predates it. */
      readonly modelConfig?: {
        readonly routeMetrics?: import('../settings/route-metrics-parsers.js').DesktopRouteMetrics
        readonly agentPresetMetrics?: import('../settings/route-metrics-parsers.js').DesktopAgentPresetMetrics
        readonly routing?: import('../settings/route-metrics-parsers.js').DesktopRoutingPolicy
      }
      /** Domain stores count pulse from main readout.domainStores. */
      readonly readoutDomainStores?: DesktopReadoutDomainStores
      /** A11: the global tool catalog; absent when the producer predates it. */
      readonly toolsCatalog?: DesktopToolsCatalog
      /** ADR-0300: the artifact slot (cards + the one side-preview state). */
      readonly artifacts?: DesktopArtifacts
      /** ADR-0304: the run-monitor slot (steps + the honest unknown axes). */
      readonly monitor?: DesktopRunMonitor
      /** Loop-Q R9: the knowledge readout slot ({state, reason} only). */
      readonly readoutKnowledge?: DesktopReadoutKnowledge
      /** QDR.P07: the collaboration readout slot — real projects/issues, or the named unavailable. */
      readonly readoutCollaboration?: DesktopReadoutCollaboration
      /** Wave 113 (ADR-0429 D62): Runtime diagnostics readout. */
      readonly readoutDiagnostics?: DesktopReadoutDiagnostics
      /** ADR-0312: the eleven settings leaves (Ticket 046 machine, read-only rows). */
      readonly settingsLeaves?: readonly DesktopSettingsLeaf[]
      /** ADR-0316 (R16 shell batch): the matter roster and the O04 administration reads. */
      readonly matterList?: DesktopMatterList
      /** Figma review domain (S023): the active matter's review reports + findings. */
      readonly reviews?: DesktopReviews
      /** S002: the first-run guide gate fact; absent means the composition did not provide it. */
      readonly onboarding?: DesktopOnboarding
      /** ADR-0438 / B2: the plan quota read; main answers `unavailable` with a reason when unwired. */
      readonly usage?: DesktopUsage
      /** ADR-0439: tokens this device's turns consumed, from `contextPressure`. */
      readonly usageTokens?: DesktopUsageTokens
      readonly localTokenLimits?: DesktopLocalTokenLimits
      /** R5: the acceptance decisions + locked versions, or the named store unavailable. */
      readonly acceptance?: DesktopAcceptance
      /** R10: notification records and the unread count derived from them. */
      readonly notifications?: DesktopNotifications
      /** R11: saved automations, their run ledger and main's live scheduler state. */
      readonly automation?: DesktopAutomation
      /** T9: the event-driven domain — Tickets plus the armed Source roster. */
      readonly domain?: DesktopDomain
      /** T4: the Host schedule catalog (dsh-schedule); `unavailable` names the missing mount. */
      readonly scheduleCatalog?: DesktopScheduleCatalog
      /** B03 (ADR-0526): sandbox mode, native toggles and the live pairing code — the read
       *  half of `runtime-capabilities-update`; absent means the composition did not wire it. */
      readonly runtimeCapabilities?: DesktopRuntimeCapabilities
      /** ADR-0441 / B6: the saved Playbooks. */
      readonly playbooks?: DesktopPlaybooks
      readonly playbookRuns?: readonly DesktopPlaybookRun[]
      readonly matterAdmin?: DesktopMatterAdmin
      /** Ticket 027: the matter edit-draft shelf. Main already scopes it to the active matter. */
      readonly editDrafts?: DesktopEditDraftSlot
      /** Ticket 038 (W5 O02): the input-area skill/plugin projection behind the 技能/插件 submenus. */
      readonly inputSelections?: DesktopInputSelections
      /** Ticket 039 (W5 O02): the plan/goal collaboration mode's cropped projection. */
      readonly sessionPlanMode?: DesktopSessionPlanMode
      readonly attachments?: DesktopAttachmentStatus
      /** A09 D21: the runtime-effective preset roster behind the expert 可运行/仅目录 marker.
       *  Absent means the composition did not carry the capability slot — surfaces read it as 未核验. */
      readonly expertRoster?: DesktopExpertRoster
    }

/** Ticket 038: one mounted skill as the desktop renders it — display facts only; selection is a
 *  per-request reference, never an enablement write. */
export interface DesktopInputSkill {
  readonly name: string
  readonly description: string | null
  readonly source: string | null
  readonly provider: string | null
  readonly userInvocable: boolean
  readonly modelInvocable: boolean
}

/** Ticket 038: one mounted plugin row (identity + optional version/digest). */
export interface DesktopInputPlugin {
  readonly identity: string
  readonly version: string | null
  readonly digestShort: string | null
}

export interface DesktopInputSelected {
  readonly kind: 'skill' | 'plugin'
  readonly ref: string
}

/** Ticket 038 / MKB-08: the read-only skill/plugin/knowledge projection. `unavailable` keeps
 *  the named code — an absent provider is never shown as an empty catalog. */
export interface DesktopInputSelections {
  readonly state: 'read' | 'unavailable'
  readonly skills: readonly DesktopInputSkill[]
  /** Set when skill discovery was incomplete — explicitly NOT a claim that any skill is gone. */
  readonly skillsNote: string | null
  readonly plugins: readonly DesktopInputPlugin[]
  readonly pluginsNote: string | null
  readonly selected: readonly DesktopInputSelected[]
  readonly selectedKnowledgeBaseIds?: readonly string[]
  readonly excludedKnowledgeBaseIds?: readonly string[]
  readonly activePresetId?: string | null
  readonly code: string | null
  readonly at: string | null
}

/** Ticket 039: the plan/goal mode as the service projects it. `active === null` when not read —
 *  never a manufactured default. */
export type DesktopSessionPlanMode =
  | { readonly state: 'read'; readonly reason: null; readonly active: boolean; readonly pending: boolean }
  | { readonly state: 'no-session'; readonly reason: null; readonly active: null; readonly pending: false }
  | { readonly state: 'unavailable'; readonly reason: string; readonly active: null; readonly pending: false }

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
  /** ADR-0493 D13 (A02): the last turn's real token counts, when the host projection carried them. */
  readonly usage?: {
    readonly uncachedInputTokens: number
    readonly outputTokens: number
    readonly cacheReadTokens: number | null
    readonly cacheWriteTokens: number | null
    readonly at: string
  } | null
  /** ADR-0493 D13 (A02): heuristic context composition (an estimate, not a billed total). */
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
  | { readonly state: 'ready'; readonly artifactId: string; readonly name: string; readonly expanded: boolean; readonly window: boolean; /** ADR-0476: Office renders only — font families the engine reported missing. */ readonly missingFonts?: readonly string[] }
  | { readonly state: 'failed'; readonly artifactId: string; readonly name: string; readonly code: string; readonly retryable: boolean }

export interface DesktopArtifacts {
  readonly state: 'read' | 'unavailable'
  readonly cards: readonly DesktopArtifactCard[]
  readonly preview: DesktopArtifactPreview
}

/** T03: one workspace row as folded from the base's `workspace/follow` stream. R3 adds the three
 *  saved display facts; they are carried only when the main-owned meta store holds them. */
export interface DesktopWorkspaceEntry {
  readonly workspaceId: string
  readonly path: string
  readonly title: string
  readonly sessionCount: number
  readonly createdAt: string
  readonly updatedAt: string
  readonly icon?: string
  readonly color?: string
  readonly description?: string
  /** T-W1-03-DATA B3: main resolved the directory at read time. Absent means it did not
   *  check — the renderer must not read that as "verified". */
  readonly pathVerification?: 'verified' | 'missing'
}

export interface DesktopWorkspaceList {
  readonly state: 'read' | 'unavailable'
  readonly reason: string | null
  readonly entries: readonly DesktopWorkspaceEntry[]
  readonly order: readonly string[]
  readonly archivedSessions: number
  readonly frames: number
  readonly unapplied: number
}

/** T03: one matter ↔ workspace association (controlled view; no root, no absolute machine path). */
export interface DesktopMatterLink {
  readonly matterRef: string
  readonly workspaceRef: string
  readonly workspacePath: string
  readonly linkedAt: string
  readonly isDefault: boolean
}

export interface DesktopMatterLinks {
  readonly state: 'read' | 'unavailable'
  readonly code?: string | null
  readonly links: readonly DesktopMatterLink[]
}

/** T03: the active-context facts; reading them never activates or replaces a context. */
export type DesktopActiveContext =
  | { readonly state: 'unavailable'; readonly contextGeneration: null }
  | { readonly state: 'inactive'; readonly contextGeneration: number }
  | {
      readonly state: 'active'
      readonly contextGeneration: number
      readonly matterId: string
      readonly revisionId: string
      readonly workspaceRef: string
      readonly frameGeneration: number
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
  /** R4: the linked workspace and its display title; null when the projection has none. */
  readonly workspaceRef: string | null
  readonly workspaceTitle: string | null
  readonly partition: 'action' | 'in-progress' | 'acceptance'
  readonly triggers: readonly DesktopMatterTrigger[]
  readonly acceptanceCandidateCount: number
  readonly lifecycle: 'active' | 'archived'
  /** The persisted terminal declaration; absent on payloads written before the field existed and
   *  on matters without a terminal record (both read as null). */
  readonly terminal?: 'completed' | 'cancelled' | null
  /** Persisted expert association (active preset + review participants); absent on older payloads
   *  and empty when no binding was ever recorded. */
  readonly expertIds?: readonly string[]
  /** WP29.5: optional internal Focus Area identifier derived into a seller scenario badge. */
  readonly scenarioSubId?: string | null
  readonly updatedAt: string
  /** S2-7/S2-8: the admin pin fact; S2-6: derived unread (`updatedAt` past the last read
   *  mark). Absent on payloads written before the fields existed — parsed as false. */
  readonly pinned: boolean
  readonly unread: boolean
  /** S047–S053 (DB-7): channel-origin facts for the 收件 filters; absent on payloads
   *  written before the field existed and on matters that never came through a channel. */
  readonly inbox?: {
    readonly source: { readonly channelType: InboxChannelType, readonly channelId: string, readonly senderName: string }
    readonly assignee: string | null
    readonly delegate: string | null
    readonly handoverNote: string | null
  }
}
/** ADR-0438 / B2: mirror of `UsageStatus`. `unavailable` carries why; there is no zero default. */
export type DesktopPlaybooks =
  | { readonly state: 'read', readonly playbooks: readonly DesktopPlaybook[] }
  | { readonly state: 'unavailable', readonly reason: string }

/** ADR-0441 / B6: one saved Playbook as the renderer reads it.
 *
 *  Named differently from the service contract's `PlaybookRecord` on purpose: the boundary gate
 *  forbids two exported types sharing a name across files, because that is how one fact grows two
 *  definitions and drifts silently.
 */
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
  /** ADR-0493 D12: the send receipt, kept apart from the completion evidence above. */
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

/** ADR-0439: the tokens local turns consumed. Kept apart from `DesktopUsage.plan` — a token count
 *  is not a quota. */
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
    /** B2: absent on payloads written before the five-state counts existed. */
    readonly all?: number
    readonly completed?: number
    readonly cancelled?: number
  }
}
/** Figma review domain (S023): reports + findings riding the state poll. */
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
/** S002: the gate fact only — completed flag or named unavailable. */
export type DesktopOnboarding =
  | { readonly state: 'read'; readonly completed: boolean }
  | { readonly state: 'unavailable'; readonly code: string | null }
/** ADR-0316 (R16): the O04 administration reads (archive entries, trail, rename/batch read-backs). */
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
  // A3: an expired session that could not be renewed is a named, non-retryable refusal.
  'identity-refresh-unavailable',
  'identity-refresh-rejected',
  'identity-refresh-superseded',
])

const RUNTIME_MESSAGES = {
  ready: '运行时已连接；不代表任务执行已获授权。',
  recovering: '运行时正在恢复。',
  unavailable: '运行时不可用。',
} as const

// T03 slot parsers: each validates the full contracts shape field by field and returns null for
// any deviation — the slot is then omitted from the read instead of failing the whole projection.
const WORKSPACE_REASONS = new Set([
  'not-read', 'bridge-host-not-ready', 'bridge-provider-unavailable', 'bridge-provider-failed',
  'bridge-result-not-plain-data', 'bridge-stream-overflow', 'bridge-stream-closed', 'bridge-answer-unrecognised',
])

function parseWorkspaceEntry(value: unknown): DesktopWorkspaceEntry | null {
  if (!isRecord(value)) return null
  const { workspaceId, path, title, sessionCount, createdAt, updatedAt } = value
  const optional = (candidate: unknown): string | undefined =>
    typeof candidate === 'string' && candidate !== '' ? candidate : undefined
  const icon = optional(value.icon)
  const color = optional(value.color)
  const description = optional(value.description)
  const verification = value.pathVerification === 'verified' || value.pathVerification === 'missing'
    ? value.pathVerification
    : undefined
  return isNonEmptyString(workspaceId) && typeof path === 'string'
    && typeof title === 'string' && typeof createdAt === 'string' && typeof updatedAt === 'string'
    && isSafeCount(sessionCount)
    ? {
      workspaceId, path, title, sessionCount, createdAt, updatedAt,
      ...(icon === undefined ? {} : { icon }),
      ...(color === undefined ? {} : { color }),
      ...(description === undefined ? {} : { description }),
      ...(verification === undefined ? {} : { pathVerification: verification }),
    }
    : null
}

function parseWorkspaces(value: unknown): DesktopWorkspaceList | null {
  if (!isRecord(value) || value.source !== 'workspace-follow') return null
  const { state, reason, entries, order, archivedSessions, frames, unapplied } = value
  if (state !== 'read' && state !== 'unavailable') return null
  if (reason !== null && (typeof reason !== 'string' || !WORKSPACE_REASONS.has(reason))) return null
  if (!Array.isArray(order) || !order.every(id => typeof id === 'string')) return null
  if (!isSafeCount(archivedSessions) || !isSafeCount(frames) || !isSafeCount(unapplied)) return null
  const parsed = parseArrayStrict(entries, parseWorkspaceEntry)
  return parsed === null ? null : { state, reason, entries: parsed, order: order as readonly string[], archivedSessions, frames, unapplied }
}

const LINK_ACTIONS = new Set(['linked', 'unlinked', 'default-set', 'default-cleared'])

function parseMatterLink(value: unknown): DesktopMatterLink | null {
  if (!isRecord(value)) return null
  const { matterRef, workspaceRef, workspacePath, linkedAt, isDefault } = value
  return typeof matterRef === 'string' && typeof workspaceRef === 'string' && typeof workspacePath === 'string'
    && typeof linkedAt === 'string' && typeof isDefault === 'boolean'
    ? { matterRef, workspaceRef, workspacePath, linkedAt, isDefault }
    : null
}

function isTrailRecord(value: unknown): boolean {
  if (!isRecord(value)) return false
  const { linkId, at, action, matterRef, actorRef, workspaceRef } = value
  if (typeof linkId !== 'string' || typeof at !== 'string' || typeof matterRef !== 'string'
    || typeof actorRef !== 'string' || typeof action !== 'string' || !LINK_ACTIONS.has(action)) return false
  return workspaceRef === undefined || typeof workspaceRef === 'string'
}

function parseMatterLinks(value: unknown): DesktopMatterLinks | null {
  if (!isRecord(value)) return null
  const { state, links, trail } = value
  if ((state !== 'read' && state !== 'unavailable') || !Array.isArray(trail) || !trail.every(isTrailRecord)) return null
  const parsed = parseArrayStrict(links, parseMatterLink)
  if (parsed === null) return null
  const code = isNonEmptyString(value.code) ? value.code : null
  return { state, ...(code === null ? {} : { code }), links: parsed }
}

/**
 * T12: create one knowledge base.
 *
 * A receipt is not a projection. The route answers what the store committed; the list the user
 * sees still comes from the next `/.sage/state` read, so this returns the outcome and lets the
 * caller trigger that read. Publishing the receipt as the new list would show a row the store had
 * not yet let anyone read back.
 */
export async function createDesktopKnowledgeBase(
  request: import('../../../../appservice/contracts.js').KnowledgeBaseCreateRequest,
): Promise<{
  readonly ok: boolean
  readonly baseId: string | null
  readonly code: string | null
  readonly pairing?: { readonly url: string | null; readonly expiresAt: string | null; readonly lanEnabled: boolean }
  readonly operationSteps?: readonly OperationStepReceipt[]
}> {
  try {
    const response = await fetch('/.sage/knowledge/bases', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json()
    if (response.ok && isRecord(result) && result.state === 'saved' && typeof result.baseId === 'string') {
      const pairing = isRecord(result.pairing)
        && (result.pairing.url === null || typeof result.pairing.url === 'string')
        && (result.pairing.expiresAt === null || typeof result.pairing.expiresAt === 'string')
        && typeof result.pairing.lanEnabled === 'boolean'
        ? { url: result.pairing.url, expiresAt: result.pairing.expiresAt, lanEnabled: result.pairing.lanEnabled }
        : undefined
      const operationSteps = result.operationSteps === undefined ? undefined : parseOperationStepReceipts(result.operationSteps)
      if (result.operationSteps !== undefined && operationSteps === null) {
        return { ok: false, baseId: null, code: 'knowledge-receipt-malformed' }
      }
      return {
        ok: true,
        baseId: result.baseId === 'ext-declaration' ? null : result.baseId,
        code: null,
        ...(pairing === undefined ? {} : { pairing }),
        ...(operationSteps === undefined || operationSteps === null ? {} : { operationSteps }),
      }
    }
    return {
      ok: false,
      baseId: null,
      code: isRecord(result) && typeof result.code === 'string' && result.code !== ''
        ? result.code : 'knowledge-store-unavailable',
    }
  } catch {
    return { ok: false, baseId: null, code: 'knowledge-store-unavailable' }
  }
}

export async function postDesktopMatterLink(action: 'link' | 'unlink' | 'set-default', matterRef: string, workspaceRef: string | null): Promise<{ readonly ok: boolean; readonly code: string | null }> {
  try {
    const response = await fetch('/.sage/matter/link', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(workspaceRef === null ? { action, matterRef } : { action, matterRef, workspaceRef }),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json()
    const links = parseMatterLinks(result)
    const linked = workspaceRef !== null && links?.links.some((entry) => entry.matterRef === matterRef && entry.workspaceRef === workspaceRef)
    const defaults = links?.links.filter((entry) => entry.matterRef === matterRef && entry.isDefault)
    if (response.ok && links?.state === 'read' && (
      (action === 'link' && linked)
      || (action === 'unlink' && !linked)
      || (action === 'set-default' && (workspaceRef === null ? (defaults?.length ?? 0) === 0 : (defaults?.length === 1 && defaults[0]?.workspaceRef === workspaceRef)))
    )) {
      return { ok: true, code: null }
    }
    return { ok: false, code: isRecord(result) && typeof result.code === 'string' && result.code !== ''
      ? result.code : 'matter-link-unavailable' }
  } catch {
    return { ok: false, code: 'matter-link-unavailable' }
  }
}

function parseActiveContext(value: unknown): DesktopActiveContext | null {
  if (!isRecord(value)) return null
  const { state, contextGeneration, matterId, revisionId, workspaceRef, frameGeneration } = value
  if (state === 'unavailable') return contextGeneration === null ? { state, contextGeneration: null } : null
  if (!isSafeCount(contextGeneration)) return null
  if (state === 'inactive') return { state, contextGeneration }
  if (state !== 'active' || !isNonEmptyString(matterId) || !isNonEmptyString(revisionId)
    || !isNonEmptyString(workspaceRef) || !isSafeCount(frameGeneration)) return null
  return { state, contextGeneration, matterId, revisionId, workspaceRef, frameGeneration }
}

// W5 O02 slot parsers (Tickets 038/039/040): closed-world like the other slots — a malformed
// slot is omitted from the read instead of failing the whole projection.
function parseInputSkill(value: unknown): DesktopInputSkill | null {
  if (!isRecord(value)) return null
  const { name, description, source, provider, userInvocable, modelInvocable } = value
  return typeof name === 'string' && name !== ''
    && (description === null || typeof description === 'string')
    && (source === null || typeof source === 'string')
    && (provider === null || typeof provider === 'string')
    && typeof userInvocable === 'boolean' && typeof modelInvocable === 'boolean'
    ? { name, description, source, provider, userInvocable, modelInvocable }
    : null
}

function parseInputPlugin(value: unknown): DesktopInputPlugin | null {
  if (!isRecord(value)) return null
  const { identity, version, digestShort } = value
  return typeof identity === 'string' && identity !== ''
    && (version === null || typeof version === 'string')
    && (digestShort === null || typeof digestShort === 'string')
    ? { identity, version, digestShort }
    : null
}

function parseInputSelections(value: unknown): DesktopInputSelections | null {
  if (!isRecord(value) || (value.state !== 'read' && value.state !== 'unavailable')) return null
  if ((value.skillsNote !== null && typeof value.skillsNote !== 'string')
    || (value.pluginsNote !== null && typeof value.pluginsNote !== 'string')
    || (value.code !== null && typeof value.code !== 'string')
    || (value.at !== null && typeof value.at !== 'string')) return null
  const skills = parseArrayStrict(value.skills, parseInputSkill)
  const plugins = skills === null ? null : parseArrayStrict(value.plugins, parseInputPlugin)
  const selected = plugins === null ? null : parseArrayStrict<DesktopInputSelected>(value.selected, (c) =>
    isRecord(c) && (c.kind === 'skill' || c.kind === 'plugin') && isNonEmptyString(c.ref) ? { kind: c.kind, ref: c.ref } : null)
  if (skills === null || plugins === null || selected === null) return null
  const strList = (raw: unknown): readonly string[] | undefined => Array.isArray(raw) ? raw.filter((id): id is string => isNonEmptyString(id)) : undefined
  const selectedKb = strList(value.selectedKnowledgeBaseIds), excludedKb = strList(value.excludedKnowledgeBaseIds)
  const activePresetId = value.activePresetId === null || typeof value.activePresetId === 'string' ? value.activePresetId : undefined
  return {
    state: value.state, skills, skillsNote: value.skillsNote, plugins, pluginsNote: value.pluginsNote, selected,
    ...(selectedKb !== undefined && selectedKb.length > 0 ? { selectedKnowledgeBaseIds: selectedKb } : {}),
    ...(excludedKb !== undefined && excludedKb.length > 0 ? { excludedKnowledgeBaseIds: excludedKb } : {}),
    ...(activePresetId !== undefined ? { activePresetId } : {}),
    code: value.code, at: value.at,
  }
}

function parseSessionPlanMode(value: unknown): DesktopSessionPlanMode | null {
  if (!isRecord(value)) return null
  if (value.state === 'unavailable') {
    return typeof value.reason === 'string' && value.reason !== ''
      && value.active === null && value.pending === false
      ? { state: 'unavailable', reason: value.reason, active: null, pending: false }
      : null
  }
  if (value.state === 'no-session') {
    return value.reason === null && value.active === null && value.pending === false
      ? { state: 'no-session', reason: null, active: null, pending: false }
      : null
  }
  if (value.state !== 'read' || value.reason !== null
    || typeof value.active !== 'boolean' || typeof value.pending !== 'boolean') return null
  return { state: 'read', reason: null, active: value.active, pending: value.pending }
}

/** A09 D21: the capability slot's preset roster, strict per-field. `observed:false` is a valid
 *  answer (roster unreadable → surfaces say 未核验); a malformed row drops the whole slot. */
function parseExpertRoster(value: unknown): DesktopExpertRoster | null {
  if (!isRecord(value) || typeof value.observed !== 'boolean') return null
  if (value.observed !== true) return { observed: false, presets: [] }
  const presets = parseArrayStrict(value.agentPresets, (entry) => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !/^[a-z0-9-]{1,64}$/u.test(entry.id)) return null
    if (entry.state !== 'enabled' && entry.state !== 'configured-not-enabled') return null
    return { id: entry.id, enabled: entry.state === 'enabled' }
  })
  return presets === null ? null : { observed: true, presets }
}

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
  // The status carries `routing` as its own slot; parsing the whole model-config object would
  // read an unrelated `state` as a policy answer.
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
