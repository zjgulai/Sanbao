import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import type { DesktopArtifactCard, DesktopArtifactPreview, DesktopArtifacts, DesktopMatterAdmin, DesktopMatterList, DesktopMatterListItem, DesktopMatterTrigger, DesktopOnboarding, DesktopPlaybookRun, DesktopPlaybookRunStep, DesktopPlaybooks, DesktopReviewFinding, DesktopReviewReport, DesktopReviews, DesktopRunMonitor, DesktopSettingsLeaf, DesktopUsage, DesktopUsageTokens } from './client.js'
import { isNonEmptyString, isRecord, isSafeCount, isValidDateString, parseArrayStrict } from '../../../../base/record.js'
import { parseKnowledgeBase, parseReadoutKnowledge, type DesktopKnowledgeBase, type DesktopReadoutKnowledge, type DesktopRepoWikiProject } from './client-knowledge-parser.js'

export { parseKnowledgeBase, parseReadoutKnowledge }
export type { DesktopKnowledgeBase, DesktopReadoutKnowledge, DesktopRepoWikiProject }

const nonEmptyOrNull = (value: unknown): string | null => (isNonEmptyString(value) ? value : null)
const parseUnavailableReason = (input: Record<string, unknown>): { readonly state: 'unavailable'; readonly reason: string } | null =>
  isNonEmptyString(input.reason) ? { state: 'unavailable', reason: input.reason } : null

import type { AppUpdaterState, AppUpdaterStatus } from '../../../../appservice/contracts.js'

export interface DesktopReadoutBuildStamp {
  readonly distribution: string
  readonly trialBuild: boolean
  readonly signingMode: string
  readonly notarized: boolean
  readonly updateFeedUrl?: string
}

export type DesktopAppUpdaterStatus = AppUpdaterStatus

export interface DesktopReadoutDiagnostics {
  readonly appVersion: string | null
  readonly build: DesktopReadoutBuildStamp | null
  readonly dataRoot: string | null
  readonly harnessVersion: string | null
  readonly protocolVersion: string | null
  readonly profileGeneration: string | null
  readonly manifestSha256Short: string | null
  readonly manifestVerified: boolean
  readonly updater?: DesktopAppUpdaterStatus
}

const VALID_UPDATER_STATES = new Set<AppUpdaterState>([
  'idle',
  'checking',
  'available',
  'downloading',
  'downloaded',
  'up-to-date',
  'error',
  'unconfigured',
  'disabled-unnotarized',
  'unsupported',
])

function parseUpdaterStatus(value: unknown): DesktopAppUpdaterStatus | undefined {
  if (!isRecord(value) || typeof value.state !== 'string' || !VALID_UPDATER_STATES.has(value.state as AppUpdaterState)) {
    return undefined
  }
  if (!isNonEmptyString(value.currentVersion)) return undefined
  return {
    state: value.state as AppUpdaterState,
    currentVersion: value.currentVersion,
    availableVersion: nonEmptyOrNull(value.availableVersion),
    releaseNotes: typeof value.releaseNotes === 'string' && value.releaseNotes.trim() !== '' ? value.releaseNotes : null,
    feedUrl: nonEmptyOrNull(value.feedUrl),
    checkedAt: nonEmptyOrNull(value.checkedAt),
    reason: nonEmptyOrNull(value.reason),
  }
}

export function parseReadoutDiagnostics(value: unknown): DesktopReadoutDiagnostics | null {
  if (!isRecord(value)) return null
  const appVersion = nonEmptyOrNull(value.appVersion)
  const dataRoot = nonEmptyOrNull(value.dataRoot)
  const b = value.build
  const build = isRecord(b) && isNonEmptyString(b.distribution) && typeof b.trialBuild === 'boolean'
    && isNonEmptyString(b.signingMode) && typeof b.notarized === 'boolean'
    ? {
        distribution: b.distribution,
        trialBuild: b.trialBuild,
        signingMode: b.signingMode,
        notarized: b.notarized,
        ...(isNonEmptyString(b.updateFeedUrl) ? { updateFeedUrl: b.updateFeedUrl } : {}),
      }
    : null
  const harnessVersion = nonEmptyOrNull(value.harnessVersion)
  const protocolVersion = nonEmptyOrNull(value.protocolVersion)
  const profileGeneration = nonEmptyOrNull(value.profileGeneration)
  const manifestSha256Short = nonEmptyOrNull(value.manifestSha256Short)
  const manifestVerified = value.manifestVerified === true
  const updater = parseUpdaterStatus(value.updater)
  if (appVersion === null && build === null && dataRoot === null
    && harnessVersion === null && protocolVersion === null && profileGeneration === null && manifestSha256Short === null && !manifestVerified && updater === undefined) {
    return null
  }
  return {
    appVersion,
    build,
    dataRoot,
    harnessVersion,
    protocolVersion,
    profileGeneration,
    manifestSha256Short,
    manifestVerified,
    ...(updater === undefined ? {} : { updater }),
  }
}

/** QDR.P07: one collaboration record as the desktop displays it. Mirrors the domain shape exactly;
 *  the renderer never invents a field the store did not commit. */
export interface DesktopCollaborationProject {
  readonly projectId: string
  readonly title: string
  readonly summary: string
  readonly status: 'backlog' | 'active' | 'review' | 'done'
  readonly createdAt: string
  readonly updatedAt: string
}

export interface DesktopCollaborationIssue {
  readonly issueId: string
  readonly projectId: string
  readonly title: string
  readonly summary: string
  readonly status: 'backlog' | 'active' | 'review' | 'done'
  readonly createdAt: string
  readonly updatedAt: string
}

/** The read half. `unavailable` carries no arrays: "no store" must never render as "no projects". */
export interface DesktopCollaborationDiscussion {
  readonly discussionId: string
  readonly title: string
  readonly summary: string
  readonly status: 'open' | 'waiting' | 'resolved'
  readonly participantCount: number
  readonly messageCount: number
  readonly createdAt: string
  readonly updatedAt: string
}

/** QDR.P09 我的工作：种类即筛选键。没有 status 字段——源工作台的处置动作只产生日志式
 *  反馈，不改状态；给它一个 status 就等于发明一个源产品没有的迁移。 */
export interface DesktopCollaborationWorkItem {
  readonly workItemId: string
  readonly title: string
  readonly summary: string
  readonly kind: 'needs' | 'clarification' | 'updates'
  readonly meta: string
  readonly createdAt: string
  readonly updatedAt: string
}

export type DesktopReadoutCollaboration =
  | {
    readonly state: 'read'
    readonly projects: readonly DesktopCollaborationProject[]
    readonly issues: readonly DesktopCollaborationIssue[]
    readonly discussions: readonly DesktopCollaborationDiscussion[]
    readonly workItems: readonly DesktopCollaborationWorkItem[]
  }
  | { readonly state: 'unavailable'; readonly reason: string }

const COLLAB_STATUSES = ['backlog', 'active', 'review', 'done'] as const
type CollaborationStatus = (typeof COLLAB_STATUSES)[number]

const isCollaborationStatus = (value: unknown): value is CollaborationStatus =>
  typeof value === 'string' && (COLLAB_STATUSES as readonly string[]).includes(value)

const parseCollaborationProject = (input: unknown): DesktopCollaborationProject | null => {
  if (!isRecord(input)) return null
  const { projectId, title, summary, status, createdAt, updatedAt } = input
  if (!isNonEmptyString(projectId) || !isNonEmptyString(title) || typeof summary !== 'string'
    || !isCollaborationStatus(status) || !isValidDateString(createdAt) || !isValidDateString(updatedAt)) return null
  return { projectId, title, summary, status, createdAt, updatedAt }
}

const DISCUSSION_STATUSES = ['open', 'waiting', 'resolved'] as const
type DiscussionStatus = (typeof DISCUSSION_STATUSES)[number]
const isDiscussionStatus = (value: unknown): value is DiscussionStatus =>
  typeof value === 'string' && (DISCUSSION_STATUSES as readonly string[]).includes(value)

const parseCollaborationDiscussion = (input: unknown): DesktopCollaborationDiscussion | null => {
  if (!isRecord(input)) return null
  const { discussionId, title, summary, status, participantCount, messageCount, createdAt, updatedAt } = input
  if (!isNonEmptyString(discussionId) || !isNonEmptyString(title) || typeof summary !== 'string'
    || !isDiscussionStatus(status) || !isSafeCount(participantCount) || !isSafeCount(messageCount)
    || !isValidDateString(createdAt) || !isValidDateString(updatedAt)) return null
  return { discussionId, title, summary, status, participantCount, messageCount, createdAt, updatedAt }
}

const WORK_ITEM_KINDS = ['needs', 'clarification', 'updates'] as const
type WorkItemKind = (typeof WORK_ITEM_KINDS)[number]
const isWorkItemKind = (value: unknown): value is WorkItemKind =>
  typeof value === 'string' && (WORK_ITEM_KINDS as readonly string[]).includes(value)

const parseCollaborationWorkItem = (input: unknown): DesktopCollaborationWorkItem | null => {
  if (!isRecord(input)) return null
  const { workItemId, title, summary, kind, meta, createdAt, updatedAt } = input
  if (!isNonEmptyString(workItemId) || !isNonEmptyString(title) || typeof summary !== 'string'
    || !isWorkItemKind(kind) || typeof meta !== 'string'
    || !isValidDateString(createdAt) || !isValidDateString(updatedAt)) return null
  return { workItemId, title, summary, kind, meta, createdAt, updatedAt }
}

const parseCollaborationIssue = (input: unknown): DesktopCollaborationIssue | null => {
  if (!isRecord(input)) return null
  const { issueId, projectId, title, summary, status, createdAt, updatedAt } = input
  if (!isNonEmptyString(issueId) || !isNonEmptyString(projectId) || !isNonEmptyString(title) || typeof summary !== 'string'
    || !isCollaborationStatus(status) || !isValidDateString(createdAt) || !isValidDateString(updatedAt)) return null
  return { issueId, projectId, title, summary, status, createdAt, updatedAt }
}

export function parseReadoutCollaboration(input: unknown): DesktopReadoutCollaboration | null {
  if (!isRecord(input)) return null
  if (input.state === 'unavailable') return parseUnavailableReason(input)
  if (input.state !== 'read') return null
  const projects = parseArrayStrict(input.projects, parseCollaborationProject)
  const issues = projects === null ? null : parseArrayStrict(input.issues, parseCollaborationIssue)
  if (projects === null || issues === null) return null
  // Pre-P08/P09 payloads may omit discussions/workItems; present-but-malformed still fails closed.
  const discussions = input.discussions === undefined ? [] : parseArrayStrict(input.discussions, parseCollaborationDiscussion)
  const workItems = input.workItems === undefined ? [] : parseArrayStrict(input.workItems, parseCollaborationWorkItem)
  if (discussions === null || workItems === null) return null
  return { state: 'read', projects, issues, discussions, workItems }
}

/** The write half. A receipt is not a projection: the caller re-reads `/.sage/state` for the list. */
export type DesktopCollaborationWrite =
  | { readonly kind: 'discussion-create', readonly discussionId: string, readonly title: string, readonly summary?: string }
  | { readonly kind: 'discussion-move', readonly discussionId: string, readonly status: 'open' | 'waiting' | 'resolved' }
  | { readonly kind: 'project-create', readonly projectId: string, readonly title: string, readonly summary?: string }
  | { readonly kind: 'project-move', readonly projectId: string, readonly status: CollaborationStatus }
  | { readonly kind: 'issue-create', readonly issueId: string, readonly projectId: string, readonly title: string, readonly summary?: string }
  | { readonly kind: 'issue-move', readonly issueId: string, readonly status: CollaborationStatus }
  | { readonly kind: 'work-item-create', readonly workItemId: string, readonly title: string, readonly summary?: string, readonly workItemKind: WorkItemKind, readonly meta?: string }

export async function postDesktopCollaboration(
  request: DesktopCollaborationWrite,
): Promise<{ readonly ok: boolean, readonly code: string | null }> {
  try {
    const response = await fetch('/.sage/collaboration', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json()
    if (response.ok && isRecord(result) && result.state === 'saved') return { ok: true, code: null }
    return {
      ok: false,
      code: isRecord(result) && typeof result.code === 'string' && result.code !== ''
        ? result.code : 'collaboration-store-unavailable',
    }
  } catch {
    return { ok: false, code: 'collaboration-store-unavailable' }
  }
}

/** ADR-0312: closed-world parse; a malformed list or row omits the whole slot (the page then
 *  shows no leaf region instead of half-read rows). */
export function parseSettingsLeaves(input: unknown): readonly DesktopSettingsLeaf[] | null {
  return parseArrayStrict(input, (leaf) => {
    if (!isRecord(leaf) || !isNonEmptyString(leaf.leafId) || !isNonEmptyString(leaf.title)
      || (leaf.state !== 'read' && leaf.state !== 'unavailable')
      || !isNonEmptyString(leaf.source) || typeof leaf.note !== 'string') return null
    return { leafId: leaf.leafId, title: leaf.title, state: leaf.state, source: leaf.source, note: leaf.note }
  })
}

/** ADR-0304: tolerant parse — the steps axis is validated; each remaining axis degrades to an
 *  honest unknown row with its named fallback reason. A fully malformed monitor is omitted. */
export function parseMonitor(input: unknown): DesktopRunMonitor | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  const stepsInput = isRecord(input.steps) ? input.steps : {}
  const stepState: 'running' | 'idle' | 'unavailable' = stepsInput.state === 'running' || stepsInput.state === 'idle' || stepsInput.state === 'unavailable'
    ? stepsInput.state : 'unavailable'
  const steps = {
    state: stepState,
    lastTurnEnd: stepsInput.lastTurnEnd === null || stepsInput.lastTurnEnd === undefined
      ? null : typeof stepsInput.lastTurnEnd === 'string' ? stepsInput.lastTurnEnd : null,
    observedRecords: typeof stepsInput.observedRecords === 'number' && Number.isSafeInteger(stepsInput.observedRecords) && stepsInput.observedRecords >= 0
      ? stepsInput.observedRecords : 0,
    reason: typeof stepsInput.reason === 'string' ? stepsInput.reason : null,
  }
  const axisOf = (value: unknown, fallbackReason: string): { state: string, reason: string } =>
    isRecord(value) && typeof value.state === 'string' && value.state !== '' && typeof value.reason === 'string'
      ? { state: value.state, reason: value.reason }
      : { state: 'unknown', reason: fallbackReason }
  // ADR-0493 D13 (A02): only a `read` axis with a well-formed payload becomes a number; anything
  // else stays out of the UI (the axis row still says unknown with its reason).
  const countOf = (value: unknown): number | null =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
  const consumed = isRecord(input.budget) && isRecord(input.budget.consumed) ? input.budget.consumed : null
  const tokens = consumed !== null && consumed.state === 'read' && isRecord(consumed.tokens) && typeof consumed.at === 'string'
    ? (() => {
        const uncached = countOf(consumed.tokens.uncachedInputTokens)
        const output = countOf(consumed.tokens.outputTokens)
        if (uncached === null || output === null) return null
        return { uncachedInputTokens: uncached, outputTokens: output, cacheReadTokens: countOf(consumed.tokens.cacheReadTokens), cacheWriteTokens: countOf(consumed.tokens.cacheWriteTokens), at: consumed.at }
      })()
    : null
  const contextInput = isRecord(input.context) && isRecord(input.context.breakdown) && typeof input.context.at === 'string'
    ? input.context
    : null
  const contextUsage = contextInput === null
    ? null
    : (() => {
        const system = countOf((contextInput.breakdown as Record<string, unknown>).systemTokens)
        const tools = countOf((contextInput.breakdown as Record<string, unknown>).toolsTokens)
        const messages = countOf((contextInput.breakdown as Record<string, unknown>).messageTokens)
        return system === null || tools === null || messages === null
          ? null
          : { systemTokens: system, toolsTokens: tools, messageTokens: messages, at: contextInput.at as string }
      })()
  return {
    state: input.state,
    steps,
    axes: [
      { name: '预算／用量', ...axisOf(input.budget, 'usage-provider-unavailable') },
      { name: '设备', ...axisOf(input.device, 'device-binding-unavailable') },
      { name: '后台', ...axisOf(input.background, 'background-host-unavailable') },
      { name: '上下文', ...axisOf(input.context, 'context-usage-unavailable') },
    ],
    ...(tokens === null ? {} : { usage: tokens }),
    ...(contextUsage === null ? {} : { contextUsage }),
  }
}

/** ADR-0300: closed-world parse; a malformed slot is omitted (never displayed half-read). */
export function parseArtifacts(input: unknown): DesktopArtifacts | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (!Array.isArray(input.cards)) return null
  const cards: DesktopArtifactCard[] = []
  for (const card of input.cards) {
    if (!isRecord(card)
      || typeof card.artifactId !== 'string' || card.artifactId === ''
      || typeof card.name !== 'string' || card.name === ''
      || typeof card.kind !== 'string' || card.kind === ''
      || (card.bytes !== null && (typeof card.bytes !== 'number' || !Number.isSafeInteger(card.bytes) || card.bytes < 0))
      || (card.state !== 'ready' && card.state !== 'absent' && card.state !== 'unconfirmed')) return null
    const pfChecks = isRecord(card.preflight) && Array.isArray(card.preflight.checks)
      ? card.preflight.checks.filter((c): c is string => typeof c === 'string' && c !== '')
      : undefined
    const pf = isRecord(card.preflight)
      && (card.preflight.status === 'passed' || card.preflight.status === 'warning' || card.preflight.status === 'failed')
      && typeof card.preflight.summary === 'string'
      ? {
          status: card.preflight.status as 'passed' | 'warning' | 'failed',
          summary: card.preflight.summary,
          ...(pfChecks !== undefined && pfChecks.length > 0 ? { checks: pfChecks } : {}),
        }
      : undefined
    cards.push({
      artifactId: card.artifactId,
      name: card.name,
      kind: card.kind,
      bytes: card.bytes,
      state: card.state,
      ...(pf === undefined ? {} : { preflight: pf }),
    })
  }
  const preview = input.preview
  if (!isRecord(preview) || typeof preview.state !== 'string') return null
  let parsedPreview: DesktopArtifactPreview
  if (preview.state === 'closed') {
    parsedPreview = { state: 'closed' }
  } else if (preview.state === 'opening'
    && typeof preview.artifactId === 'string' && preview.artifactId !== ''
    && typeof preview.name === 'string' && preview.name !== '') {
    parsedPreview = { state: 'opening', artifactId: preview.artifactId, name: preview.name }
  } else if (preview.state === 'ready'
    && typeof preview.artifactId === 'string' && preview.artifactId !== ''
    && typeof preview.name === 'string' && preview.name !== ''
    && typeof preview.expanded === 'boolean' && typeof preview.window === 'boolean') {
    const missingFonts = Array.isArray(preview.missingFonts)
      ? preview.missingFonts.filter((family): family is string => typeof family === 'string')
      : undefined
    parsedPreview = { state: 'ready', artifactId: preview.artifactId, name: preview.name, expanded: preview.expanded, window: preview.window, ...(missingFonts !== undefined && missingFonts.length > 0 ? { missingFonts } : {}) }
  } else if (preview.state === 'failed'
    && typeof preview.artifactId === 'string' && preview.artifactId !== ''
    && typeof preview.name === 'string' && preview.name !== ''
    && typeof preview.code === 'string' && preview.code !== ''
    && typeof preview.retryable === 'boolean') {
    parsedPreview = { state: 'failed', artifactId: preview.artifactId, name: preview.name, code: preview.code, retryable: preview.retryable }
  } else {
    return null
  }
  return { state: input.state, cards, preview: parsedPreview }
}

/** ADR-0316 (R16): closed-world parsers — each validates the contract shape field by field and
 *  a malformed slot is omitted, never displayed half-read (the parseSettingsLeaves discipline). */

function quotaOf(input: unknown): { readonly remaining: number, readonly total: number } | null {
  if (!isRecord(input)) return null
  const { remaining, total } = input
  if (typeof remaining !== 'number' || typeof total !== 'number') return null
  if (!Number.isFinite(remaining) || !Number.isFinite(total)) return null
  if (remaining < 0 || total < 0 || remaining > total) return null
  return { remaining, total }
}

/** ADR-0441 / B6: the saved Playbooks. A malformed list is null (unknown), never an empty list —
 *  "the store could not be read" and "you have none" draw different screens. */
export function parsePlaybooks(input: unknown): DesktopPlaybooks | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (input.state === 'unavailable') return parseUnavailableReason(input)
  const playbooks = parseArrayStrict(input.playbooks, (entry) => {
    if (!isRecord(entry) || !isNonEmptyString(entry.playbookRef) || !isNonEmptyString(entry.name)
      || (entry.savedFrom !== 'delivery' && entry.savedFrom !== 'orchestration')
      || typeof entry.createdAt !== 'string') return null
    const parsedSteps = parseArrayStrict(entry.steps, (step) => {
      if (!isRecord(step) || typeof step.ordinal !== 'number' || !Number.isSafeInteger(step.ordinal)
        || !isNonEmptyString(step.instruction) || (step.expertRef !== null && typeof step.expertRef !== 'string')) return null
      const dependsOn = Array.isArray(step.dependsOn) && step.dependsOn.every((d) => typeof d === 'number' && Number.isSafeInteger(d) && d >= 1)
        ? (step.dependsOn as number[])
        : undefined
      return { ordinal: step.ordinal, instruction: step.instruction, expertRef: step.expertRef, ...(dependsOn === undefined ? {} : { dependsOn }) }
    })
    return parsedSteps === null ? null : { playbookRef: entry.playbookRef, name: entry.name, savedFrom: entry.savedFrom as 'delivery' | 'orchestration', createdAt: entry.createdAt, steps: parsedSteps }
  })
  return playbooks === null ? null : { state: 'read', playbooks }
}

const DESKTOP_RUN_STEP_STATUSES = ['unrun', 'running', 'succeeded', 'failed', 'skipped'] as const

export function parsePlaybookRuns(input: unknown): readonly DesktopPlaybookRun[] {
  if (!Array.isArray(input)) return []
  const out: DesktopPlaybookRun[] = []
  for (const entry of input) {
    if (!isRecord(entry)) continue
    const { runRef, playbookRef, playbookName, stepCount, startedAt } = entry
    if (typeof runRef !== 'string' || runRef === '') continue
    if (typeof playbookRef !== 'string' || playbookRef === '') continue
    if (typeof playbookName !== 'string' || playbookName === '') continue
    if (typeof stepCount !== 'number' || !Number.isSafeInteger(stepCount) || stepCount < 0) continue
    if (typeof startedAt !== 'string' || startedAt === '') continue
    const steps: DesktopPlaybookRunStep[] = []
    if (Array.isArray(entry.steps)) {
      for (const st of entry.steps) {
        if (!isRecord(st)) continue
        if (typeof st.ordinal !== 'number' || !Number.isSafeInteger(st.ordinal)) continue
        if (typeof st.instruction !== 'string' || st.instruction === '') continue
        if (st.expertRef !== null && typeof st.expertRef !== 'string') continue
        if (typeof st.status !== 'string' || !(DESKTOP_RUN_STEP_STATUSES as readonly string[]).includes(st.status)) continue
        const dependsOn = Array.isArray(st.dependsOn) && st.dependsOn.every((d) => typeof d === 'number' && Number.isSafeInteger(d) && d >= 1)
          ? (st.dependsOn as number[])
          : undefined
        steps.push({
          ordinal: st.ordinal,
          instruction: st.instruction,
          expertRef: st.expertRef,
          status: st.status as DesktopPlaybookRunStep['status'],
          outputRef: typeof st.outputRef === 'string' ? st.outputRef : null,
          ...(st.ackRef === undefined ? {} : { ackRef: typeof st.ackRef === 'string' ? st.ackRef : null }),
          reason: typeof st.reason === 'string' ? st.reason : null,
          startedAt: typeof st.startedAt === 'string' ? st.startedAt : null,
          endedAt: typeof st.endedAt === 'string' ? st.endedAt : null,
          ...(dependsOn === undefined ? {} : { dependsOn }),
        })
      }
    }
    out.push({ runRef, playbookRef, playbookName, stepCount, startedAt, steps })
  }
  return out
}

/** ADR-0439: the tokens local turns consumed. Same discipline as the quota: a malformed payload is
 *  null (unknown), and a null field means "the host did not send that one", never zero. */
export function parseUsageTokens(input: unknown): DesktopUsageTokens | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (input.state === 'unavailable') return parseUnavailableReason(input)
  const tokenCount = (value: unknown): number | null | undefined =>
    value === null ? null : (isSafeCount(value) ? value : undefined)
  const pressureTokens = tokenCount(input.pressureTokens)
  const contextWindow = tokenCount(input.contextWindow)
  if (pressureTokens === undefined || contextWindow === undefined) return null
  if (pressureTokens === null && contextWindow === null) return null
  if (typeof input.readAt !== 'string') return null
  return { state: 'read', pressureTokens, contextWindow, readAt: input.readAt }
}

/** ADR-0438 / B2: the plan quota. A malformed payload returns null (unknown), never a zero
 *  budget — the same discipline the matter list follows: absence of a reading is not an empty
 *  reading. */
export function parseUsage(input: unknown): DesktopUsage | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (input.state === 'unavailable') return parseUnavailableReason(input)
  const plan = quotaOf(input.plan)
  const resources = quotaOf(input.resources)
  if (plan === null || resources === null || typeof input.readAt !== 'string') return null
  return { state: 'read', plan, resources, readAt: input.readAt }
}

export function parseMatterList(input: unknown): DesktopMatterList | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (input.code !== null && typeof input.code !== 'string') return null
  if (!Array.isArray(input.items)) return null
  const counts = input.counts
  if (!isRecord(counts) || !isSafeCount(counts.action) || !isSafeCount(counts.inProgress) || !isSafeCount(counts.acceptance)) return null
  const extraCount = (value: unknown): number | undefined => value === undefined ? 0 : (isSafeCount(value) ? value : undefined)
  const completed = extraCount(counts.completed)
  const cancelled = extraCount(counts.cancelled)
  const all = counts.all === undefined ? counts.action + counts.inProgress + counts.acceptance + (completed ?? 0) + (cancelled ?? 0) : extraCount(counts.all)
  if (completed === undefined || cancelled === undefined || all === undefined) return null
  const items: DesktopMatterListItem[] = []
  for (const item of input.items) {
    if (!isRecord(item) || !isNonEmptyString(item.itemId)
      || (item.matterRef !== null && typeof item.matterRef !== 'string')
      || typeof item.title !== 'string'
      || (item.partition !== 'action' && item.partition !== 'in-progress' && item.partition !== 'acceptance')
      || !Array.isArray(item.triggers) || !isSafeCount(item.acceptanceCandidateCount)
      || (item.lifecycle !== 'active' && item.lifecycle !== 'archived')
      || typeof item.updatedAt !== 'string') return null
    const triggers: DesktopMatterTrigger[] = []
    for (const trigger of item.triggers) {
      if (!isRecord(trigger)
        || (trigger.kind !== 'attempt-unknown' && trigger.kind !== 'attempt-failed' && trigger.kind !== 'pending-inputs')
        || typeof trigger.ref !== 'string' || trigger.ref === ''
        || (trigger.count !== undefined && trigger.count !== null && (typeof trigger.count !== 'number' || !Number.isSafeInteger(trigger.count)))) return null
      triggers.push({ kind: trigger.kind, ref: trigger.ref, count: typeof trigger.count === 'number' ? trigger.count : null })
    }
    // R4: absent on a payload written before the field existed; present values must be strings.
    const workspaceRef = item.workspaceRef === undefined ? null : item.workspaceRef
    const workspaceTitle = item.workspaceTitle === undefined ? null : item.workspaceTitle
    if (workspaceRef !== null && (typeof workspaceRef !== 'string' || workspaceRef === '')) return null
    if (workspaceTitle !== null && typeof workspaceTitle !== 'string') return null
    // S2-6/S2-7: absent on payloads written before the fields existed; a present value must be boolean.
    const pinned = item.pinned === undefined ? false : item.pinned
    const unread = item.unread === undefined ? false : item.unread
    if (typeof pinned !== 'boolean' || typeof unread !== 'boolean') return null
    // B1/B2: absent on payloads written before the fields existed. A present terminal value must be
    // one of the two persisted words; a present expert list must parse whole (a half-read stack
    // would claim a participation that was never recorded).
    const terminal = item.terminal === undefined ? null : item.terminal
    if (terminal !== null && terminal !== 'completed' && terminal !== 'cancelled') return null
    let expertIds: readonly string[] = []
    if (item.expertIds !== undefined) {
      if (!Array.isArray(item.expertIds) || item.expertIds.length > 8
        || !item.expertIds.every((id) => typeof id === 'string' && id !== '' && id.length <= 120)) return null
      expertIds = item.expertIds as string[]
    }
    // S047–S053 (DB-7): absent on older payloads; a present inbox link must parse whole —
    // a half-read link would let the filters claim a channel origin that was never verified.
    let inbox: DesktopMatterListItem['inbox']
    if (item.inbox !== undefined) {
      if (!isRecord(item.inbox)) return null
      const source = item.inbox.source
      if (!isRecord(source)
        || (source.channelType !== 'feishu' && source.channelType !== 'wecom' && source.channelType !== 'dingtalk' && source.channelType !== 'telegram')
        || typeof source.channelId !== 'string' || source.channelId === ''
        || typeof source.senderName !== 'string' || source.senderName === '') return null
      const nullable = (value: unknown): value is string | null => value === null || typeof value === 'string'
      if (!nullable(item.inbox.assignee) || !nullable(item.inbox.delegate) || !nullable(item.inbox.handoverNote)) return null
      inbox = {
        source: { channelType: source.channelType, channelId: source.channelId, senderName: source.senderName },
        assignee: item.inbox.assignee, delegate: item.inbox.delegate, handoverNote: item.inbox.handoverNote,
      }
    }
    if (item.scenarioSubId !== undefined && item.scenarioSubId !== null && typeof item.scenarioSubId !== 'string') return null
    const scenarioSubId = typeof item.scenarioSubId === 'string' && item.scenarioSubId.trim() !== ''
      ? item.scenarioSubId.trim()
      : undefined
    items.push({
      itemId: item.itemId, matterRef: item.matterRef, title: item.title,
      workspaceRef, workspaceTitle,
      partition: item.partition,
      triggers, acceptanceCandidateCount: item.acceptanceCandidateCount, lifecycle: item.lifecycle, updatedAt: item.updatedAt,
      terminal, expertIds,
      pinned, unread,
      ...(scenarioSubId === undefined ? {} : { scenarioSubId }),
      ...(inbox === undefined ? {} : { inbox }),
    })
  }
  return {
    state: input.state, code: typeof input.code === 'string' ? input.code : null, items,
    counts: { all, action: counts.action, inProgress: counts.inProgress, acceptance: counts.acceptance, completed, cancelled },
  }
}

export function parseMatterAdmin(input: unknown): DesktopMatterAdmin | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  const entries = parseArrayStrict<DesktopMatterAdmin['entries'][number]>(input.entries, (entry) => {
    if (!isRecord(entry) || !isNonEmptyString(entry.matterRef) || typeof entry.archivedAt !== 'string'
      || (entry.ground !== 'completed' && entry.ground !== 'stopped')) return null
    return { matterRef: entry.matterRef, archivedAt: entry.archivedAt, ground: entry.ground }
  })
  const trail = entries === null ? null : parseArrayStrict<DesktopMatterAdmin['trail'][number]>(input.trail, (record) => {
    if (!isRecord(record) || typeof record.at !== 'string'
      || (record.action !== 'archive' && record.action !== 'restore')
      || typeof record.matterRef !== 'string'
      || (record.ground !== null && record.ground !== 'completed' && record.ground !== 'stopped')) return null
    return { at: record.at, action: record.action, matterRef: record.matterRef, ground: record.ground }
  })
  if (entries === null || trail === null) return null
  let rename: DesktopMatterAdmin['rename'] = null
  if (input.rename !== null && input.rename !== undefined) {
    const c = input.rename
    if (!isRecord(c) || typeof c.matterRef !== 'string' || typeof c.requested !== 'string'
      || typeof c.effective !== 'string' || typeof c.at !== 'string') return null
    rename = { matterRef: c.matterRef, requested: c.requested, effective: c.effective, at: c.at }
  }
  let batch: DesktopMatterAdmin['batch'] = null
  if (input.batch !== null && input.batch !== undefined) {
    const c = input.batch
    if (!isRecord(c) || (c.operation !== 'archive' && c.operation !== 'restore')
      || !isSafeCount(c.okCount) || !isSafeCount(c.refusedCount)) return null
    const rows = parseArrayStrict<{ readonly matterRef: string; readonly outcome: 'ok' | 'refused'; readonly code: string | null }>(c.rows, (row) => {
      if (!isRecord(row) || typeof row.matterRef !== 'string'
        || (row.outcome !== 'ok' && row.outcome !== 'refused')
        || (row.code !== null && typeof row.code !== 'string')) return null
      return { matterRef: row.matterRef, outcome: row.outcome, code: row.code }
    })
    if (rows === null) return null
    batch = { operation: c.operation, rows, okCount: c.okCount, refusedCount: c.refusedCount }
  }
  return { state: input.state, entries, trail, rename, batch }
}

const REVIEW_SEVERITIES = new Set(['high', 'medium', 'low'])
const REVIEW_STATUSES = new Set(['pending', 'applied', 'dismissed'])

function parseReviewReport(input: unknown): DesktopReviewReport | null {
  if (!isRecord(input) || typeof input.reportId !== 'string' || input.reportId === ''
    || typeof input.matterId !== 'string' || input.matterId === ''
    || (input.artifactId !== null && typeof input.artifactId !== 'string')
    || typeof input.verdict !== 'string'
    || !Array.isArray(input.expertIds) || !input.expertIds.every((id) => typeof id === 'string')
    || typeof input.createdAt !== 'string' || typeof input.updatedAt !== 'string') return null
  if (input.rewrittenText !== undefined && input.rewrittenText !== null && typeof input.rewrittenText !== 'string') return null
  if (input.rewrittenAt !== undefined && input.rewrittenAt !== null && typeof input.rewrittenAt !== 'string') return null
  return {
    reportId: input.reportId, matterId: input.matterId,
    artifactId: input.artifactId as string | null, verdict: input.verdict,
    expertIds: input.expertIds as readonly string[],
    createdAt: input.createdAt, updatedAt: input.updatedAt,
    ...(input.rewrittenText === undefined ? {} : { rewrittenText: input.rewrittenText as string | null }),
    ...(input.rewrittenAt === undefined ? {} : { rewrittenAt: input.rewrittenAt as string | null }),
  }
}

function parseReviewFinding(input: unknown): DesktopReviewFinding | null {
  if (!isRecord(input) || typeof input.findingId !== 'string' || input.findingId === ''
    || typeof input.reportId !== 'string' || input.reportId === ''
    || typeof input.category !== 'string' || typeof input.quote !== 'string'
    || typeof input.suggestion !== 'string'
    || (input.basis !== null && typeof input.basis !== 'string')
    || typeof input.severity !== 'string' || !REVIEW_SEVERITIES.has(input.severity)
    || typeof input.status !== 'string' || !REVIEW_STATUSES.has(input.status)
    || (input.appliedAt !== null && typeof input.appliedAt !== 'string')
    || (input.dismissedAt !== null && typeof input.dismissedAt !== 'string')
    || typeof input.createdAt !== 'string' || typeof input.updatedAt !== 'string') return null
  return {
    findingId: input.findingId, reportId: input.reportId, category: input.category,
    severity: input.severity as DesktopReviewFinding['severity'],
    quote: input.quote, suggestion: input.suggestion,
    basis: input.basis as string | null,
    status: input.status as DesktopReviewFinding['status'],
    appliedAt: input.appliedAt as string | null, dismissedAt: input.dismissedAt as string | null,
    createdAt: input.createdAt, updatedAt: input.updatedAt,
  }
}

export function parseOnboarding(input: unknown): DesktopOnboarding | null {
  if (!isRecord(input)) return null
  if (input.state === 'unavailable') {
    return { state: 'unavailable', code: typeof input.code === 'string' ? input.code : null }
  }
  if (input.state !== 'read' || typeof input.completed !== 'boolean') return null
  return { state: 'read', completed: input.completed }
}

export function parseReviews(input: unknown): DesktopReviews | null {
  if (!isRecord(input)) return null
  if (input.state === 'unavailable') {
    return { state: 'unavailable', code: typeof input.code === 'string' ? input.code : null }
  }
  if (input.state !== 'read' || typeof input.capturedAt !== 'string') return null
  const reports = parseArrayStrict(input.reports, parseReviewReport)
  const findings = reports === null ? null : parseArrayStrict(input.findings, parseReviewFinding)
  return reports !== null && findings !== null ? { state: 'read', capturedAt: input.capturedAt, reports, findings } : null
}

export interface DesktopLocalTokenLimitAlert {
  readonly at: string
  readonly matterRef: string
  readonly exceededKinds: readonly ('daily' | 'session')[]
  readonly source: 'user-send' | 'playbook' | 'automation' | 'domain'
}

export type DesktopLocalTokenLimits =
  | {
    readonly state: 'read'
    readonly status: 'unset' | 'ok' | 'exceeded'
    readonly dailyTokenLimit: number | null
    readonly sessionTokenLimit: number | null
    readonly dailyTokens: number
    readonly sessionTokens: number | null
    readonly sessionScopeKey: string | null
    readonly exceededKinds: readonly ('daily' | 'session')[]
    readonly updatedAt: string | null
    readonly alerts: readonly DesktopLocalTokenLimitAlert[]
  }
  | {
    readonly state: 'unavailable'
    readonly status: 'unavailable'
    readonly reason: string
    readonly dailyTokenLimit: number | null
    readonly sessionTokenLimit: number | null
    readonly dailyTokens: null
    readonly sessionTokens: null
    readonly sessionScopeKey: string | null
    readonly exceededKinds: readonly []
    readonly updatedAt: string | null
    readonly alerts: readonly DesktopLocalTokenLimitAlert[]
  }

function limitOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= Number.MAX_SAFE_INTEGER)
}

function parseTokenLimitAlerts(value: unknown): readonly DesktopLocalTokenLimitAlert[] {
  if (!Array.isArray(value)) return []
  const alerts: DesktopLocalTokenLimitAlert[] = []
  for (const row of value) {
    if (!isRecord(row) || typeof row.at !== 'string' || typeof row.matterRef !== 'string') continue
    if (!Array.isArray(row.exceededKinds) || !row.exceededKinds.every((k) => k === 'daily' || k === 'session')) continue
    if (row.source !== 'user-send' && row.source !== 'playbook' && row.source !== 'automation' && row.source !== 'domain') continue
    alerts.push({ at: row.at, matterRef: row.matterRef, exceededKinds: [...row.exceededKinds], source: row.source })
  }
  return alerts
}

export function parseLocalTokenLimits(input: unknown): DesktopLocalTokenLimits | null {
  if (!isRecord(input)) return null
  if (!limitOrNull(input.dailyTokenLimit) || !limitOrNull(input.sessionTokenLimit)) return null
  const updatedAt = input.updatedAt === null || typeof input.updatedAt === 'string' ? input.updatedAt : null
  const sessionScopeKey = input.sessionScopeKey === null || typeof input.sessionScopeKey === 'string' ? input.sessionScopeKey : null
  const alerts = parseTokenLimitAlerts(input.alerts)
  if (input.state === 'unavailable' && input.status === 'unavailable' && typeof input.reason === 'string' && input.reason !== '') {
    return {
      state: 'unavailable', status: 'unavailable', reason: input.reason,
      dailyTokenLimit: input.dailyTokenLimit, sessionTokenLimit: input.sessionTokenLimit,
      dailyTokens: null, sessionTokens: null, sessionScopeKey, exceededKinds: [], updatedAt, alerts,
    }
  }
  if (input.state !== 'read' || (input.status !== 'unset' && input.status !== 'ok' && input.status !== 'exceeded')) return null
  if (!isSafeCount(input.dailyTokens) || (input.sessionTokens !== null && !isSafeCount(input.sessionTokens))) return null
  if (!Array.isArray(input.exceededKinds) || !input.exceededKinds.every((k) => k === 'daily' || k === 'session')) return null
  return {
    state: 'read', status: input.status,
    dailyTokenLimit: input.dailyTokenLimit, sessionTokenLimit: input.sessionTokenLimit,
    dailyTokens: input.dailyTokens, sessionTokens: input.sessionTokens, sessionScopeKey,
    exceededKinds: [...input.exceededKinds], updatedAt, alerts,
  }
}

export interface DesktopReadoutDomainStores {
  readonly briefs: number
  readonly specs: number
  readonly outcomes: number
  readonly goals: number
  readonly schedules: number
  readonly flowRuns: number
  readonly reviews: number
  readonly dreams: number
  readonly auditEvents: number
  readonly metricsIndicators: number
}

const DOMAIN_STORE_KEYS = [
  'briefs', 'specs', 'outcomes', 'goals', 'schedules',
  'flowRuns', 'reviews', 'dreams', 'auditEvents', 'metricsIndicators',
] as const

export function parseReadoutDomainStores(value: unknown): DesktopReadoutDomainStores | null {
  if (!isRecord(value)) return null
  const out: Record<string, number> = {}
  for (const key of DOMAIN_STORE_KEYS) {
    const raw = value[key]
    if (!isSafeCount(raw)) return null
    out[key] = raw
  }
  return out as unknown as DesktopReadoutDomainStores
}
