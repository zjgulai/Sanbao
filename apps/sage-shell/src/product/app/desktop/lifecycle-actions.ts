/** R5 / R7 / R8 client halves, kept out of `client.ts` and `client-readout-parsers.ts` so both
 *  stay under the desktop 800-line contract.
 *
 *  Three families, one reason to live together: each is a single call the surface makes outside
 *  the state read — take an acceptance decision, open one knowledge base, fork a draft from a
 *  message. Types and parsers stay next to their calls so a wire change cannot update one half. */
import { SAGE_REQUEST_TIMEOUT_MS } from '../../contracts.js'
import { parseKnowledgeBase, type DesktopKnowledgeBase } from './client/client-readout-parsers.js'
import type { AutomationMisfirePolicy, AutomationSchedule } from '../../../appservice/contracts.js'
import { isAutomationWorkflowRef, type AutomationContentKind, type AutomationWorkflowRef } from '../../../domain/automation-workflow.js'
import { isValidAutomationSchedule } from '../../../base/automation-schedule.js'
import { isRecord } from '../../../base/record.js'

/** R5: one stored acceptance decision. `reason` is the user's own words (empty only on an
 *  acceptance), and `artifactVersion` is null when the decision named no version. */
export interface DesktopAcceptanceDecision {
  readonly decisionId: string
  readonly matterRef: string
  readonly outcome: 'accepted' | 'returned'
  readonly reason: string
  readonly artifactVersion: string | null
  readonly decidedAt: string
}

export interface DesktopAcceptanceLock {
  readonly matterRef: string
  readonly artifactVersion: string
  readonly lockedAt: string
}

/** R5: the acceptance slot. `unavailable` names the store; it never renders as "no decisions". */
export type DesktopAcceptance =
  | {
    readonly state: 'read'
    readonly decisions: readonly DesktopAcceptanceDecision[]
    readonly locks: readonly DesktopAcceptanceLock[]
  }
  | { readonly state: 'unavailable'; readonly reason: string }

export function parseAcceptance(input: unknown): DesktopAcceptance | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (input.state === 'unavailable') {
    return typeof input.reason === 'string' && input.reason !== ''
      ? { state: 'unavailable', reason: input.reason }
      : null
  }
  if (!Array.isArray(input.decisions) || !Array.isArray(input.locks)) return null
  const decisions: DesktopAcceptanceDecision[] = []
  for (const entry of input.decisions) {
    if (!isRecord(entry)
      || typeof entry.decisionId !== 'string' || entry.decisionId === ''
      || typeof entry.matterRef !== 'string' || entry.matterRef === ''
      || (entry.outcome !== 'accepted' && entry.outcome !== 'returned')
      || typeof entry.reason !== 'string'
      || (entry.artifactVersion !== null && typeof entry.artifactVersion !== 'string')
      || typeof entry.decidedAt !== 'string' || entry.decidedAt === '') return null
    decisions.push({
      decisionId: entry.decisionId,
      matterRef: entry.matterRef,
      outcome: entry.outcome,
      reason: entry.reason,
      artifactVersion: entry.artifactVersion,
      decidedAt: entry.decidedAt,
    })
  }
  const locks: DesktopAcceptanceLock[] = []
  for (const entry of input.locks) {
    if (!isRecord(entry)
      || typeof entry.matterRef !== 'string' || entry.matterRef === ''
      || typeof entry.artifactVersion !== 'string' || entry.artifactVersion === ''
      || typeof entry.lockedAt !== 'string' || entry.lockedAt === '') return null
    locks.push({ matterRef: entry.matterRef, artifactVersion: entry.artifactVersion, lockedAt: entry.lockedAt })
  }
  return { state: 'read', decisions, locks }
}

/** R8: one knowledge entry on the detail read. */
export interface DesktopKnowledgeEntry {
  readonly entryId: string
  readonly baseId: string
  readonly title: string
  readonly content: string
  readonly createdAt: string
  readonly sourceRef: string | null
  readonly citationEnabled?: boolean
  readonly citationCount?: number
}

/** R8: the detail of one named base, or the reason it could not be read. */
export type DesktopKnowledgeBaseDetail =
  | {
    readonly state: 'read'
    readonly base: DesktopKnowledgeBase
    readonly entries: readonly DesktopKnowledgeEntry[]
  }
  | { readonly state: 'unavailable'; readonly reason: string }

export function parseKnowledgeBaseDetail(input: unknown): DesktopKnowledgeBaseDetail | null {
  if (!isRecord(input)) return null
  if (input.state === 'unavailable') {
    return typeof input.reason === 'string' && input.reason !== ''
      ? { state: 'unavailable', reason: input.reason }
      : null
  }
  if (input.state !== 'read' || !Array.isArray(input.entries)) return null
  const base = parseKnowledgeBase(input.base)
  if (base === null) return null
  const entries: DesktopKnowledgeEntry[] = []
  for (const entry of input.entries) {
    if (!isRecord(entry)
      || typeof entry.entryId !== 'string' || entry.entryId === ''
      || typeof entry.baseId !== 'string' || entry.baseId === ''
      || typeof entry.title !== 'string'
      || typeof entry.content !== 'string'
      || typeof entry.createdAt !== 'string'
      || (entry.sourceRef !== null && typeof entry.sourceRef !== 'string')) return null
    const citationEnabled = typeof entry.citationEnabled === 'boolean' ? entry.citationEnabled : undefined
    const citationCount = typeof entry.citationCount === 'number' && Number.isSafeInteger(entry.citationCount) && entry.citationCount >= 0
      ? entry.citationCount
      : undefined
    entries.push({
      entryId: entry.entryId,
      baseId: entry.baseId,
      title: entry.title,
      content: entry.content,
      createdAt: entry.createdAt,
      sourceRef: entry.sourceRef,
      ...(citationEnabled === undefined ? {} : { citationEnabled }),
      ...(citationCount === undefined ? {} : { citationCount }),
    })
  }
  return { state: 'read', base, entries }
}

/** R8: open one knowledge base. A detail read is not a list read: `unavailable` with
 *  `knowledge-base-not-found` means the named base is gone, not that the store is unreadable. */
export async function readDesktopKnowledgeBase(baseId: string): Promise<DesktopKnowledgeBaseDetail> {
  try {
    const response = await fetch(`/.sage/knowledge/detail?baseId=${encodeURIComponent(baseId)}`, {
      method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json().catch(() => undefined)
    return parseKnowledgeBaseDetail(result)
      ?? { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  } catch {
    return { state: 'unavailable', reason: 'knowledge-store-unavailable' }
  }
}

/** R5: take one acceptance decision. A receipt is not a projection — the caller re-reads state
 *  for the new decision list and lock, exactly like the knowledge create. */
export type DesktopAcceptanceDecideOutcome =
  | { readonly kind: 'saved'; readonly outcome: 'accepted' | 'returned'; readonly locked: boolean }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unavailable' }

export async function decideDesktopAcceptance(request: {
  readonly matterRef: string
  readonly outcome: 'accepted' | 'returned'
  readonly reason: string
  readonly artifactVersion: string | null
  readonly lock?: boolean
}): Promise<DesktopAcceptanceDecideOutcome> {
  try {
    const response = await fetch('/.sage/acceptance/decide', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json().catch(() => undefined)
    if (!isRecord(result)) return { kind: 'unavailable' }
    if (result.state === 'saved' && isRecord(result.decision)
      && (result.decision.outcome === 'accepted' || result.decision.outcome === 'returned')) {
      return { kind: 'saved', outcome: result.decision.outcome, locked: result.lock !== null }
    }
    if (result.state === 'refused' && typeof result.code === 'string' && result.code !== '') {
      return { kind: 'refused', code: result.code }
    }
    return { kind: 'unavailable' }
  } catch {
    return { kind: 'unavailable' }
  }
}

/** R7: start a draft from one message. The source rides the create itself, so the reply menu
 *  needs no second route; the created matter names the origin through the conversion payload. */
export async function forkDesktopDraft(rawInput: string, source: { readonly sessionId: string, readonly turn: number }): Promise<{ readonly ok: boolean, readonly draftId: string | null, readonly code: string | null }> {
  try {
    const response = await fetch('/.sage/draft/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rawInput, forkSource: source }),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json().catch(() => undefined)
    if (response.ok && isRecord(result) && result.state === 'unlocked' && Array.isArray(result.drafts)) {
      const latest = result.drafts.at(-1)
      if (isRecord(latest) && typeof latest.draftId === 'string' && latest.draftId !== '') {
        return { ok: true, draftId: latest.draftId, code: null }
      }
    }
    return { ok: false, draftId: null, code: isRecord(result) && typeof result.code === 'string' ? result.code : 'draft-unavailable' }
  } catch {
    return { ok: false, draftId: null, code: 'draft-unavailable' }
  }
}

export async function createDesktopDraftWithFields(input: {
  readonly goal: string
  readonly deliverable?: string
  readonly responsibility?: string
}): Promise<{ readonly ok: boolean, readonly draftId: string | null, readonly code: string | null }> {
  const goal = input.goal.trim()
  if (goal === '') return { ok: false, draftId: null, code: 'invalid-draft-request' }
  try {
    const createRes = await fetch('/.sage/draft/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rawInput: goal.slice(0, 16_384) }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const createResult: unknown = await createRes.json().catch(() => undefined)
    if (!createRes.ok || !isRecord(createResult) || createResult.state !== 'unlocked' || !Array.isArray(createResult.drafts)) {
      return { ok: false, draftId: null, code: isRecord(createResult) && typeof createResult.code === 'string' ? createResult.code : 'draft-unavailable' }
    }
    const latest = createResult.drafts.at(-1)
    if (!isRecord(latest) || typeof latest.draftId !== 'string' || latest.draftId === '') {
      return { ok: false, draftId: null, code: 'draft-unavailable' }
    }
    const draftId = latest.draftId
    const deliverable = input.deliverable?.trim()
    const responsibility = input.responsibility?.trim()
    const fields = {
      goal: goal.slice(0, 4_096),
      ...(deliverable === undefined || deliverable === '' ? {} : { deliverable: deliverable.slice(0, 4_096) }),
      ...(responsibility === undefined || responsibility === '' ? {} : { responsibility: responsibility.slice(0, 4_096) }),
    }
    await fetch('/.sage/draft/update', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ draftId, fields }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    }).catch(() => undefined)
    return { ok: true, draftId, code: null }
  } catch {
    return { ok: false, draftId: null, code: 'draft-unavailable' }
  }
}


/** R10: one notification as the desktop renders it. `readAt` is null until the user marks it. */
export interface DesktopNotification {
  readonly notificationId: string
  readonly kind: 'task' | 'service' | 'system'
  readonly title: string
  readonly body: string
  readonly readAt: string | null
  readonly createdAt: string
  /** T9: main-minted Panel linkage — present only on the domain 待办工单 card. */
  readonly action?: { readonly kind: 'domain-ticket'; readonly ticketId: string }
}

/** R10: the state slot. `unread` is recomputed here from `items` for the same reason main refuses
 *  a stored counter: one list, one count, no drift. `unavailable` names the store. */
export type DesktopNotifications =
  | { readonly state: 'read'; readonly items: readonly DesktopNotification[]; readonly unread: number }
  | { readonly state: 'unavailable'; readonly reason: string }

function parseNotificationRecord(input: unknown): DesktopNotification | null {
  if (!isRecord(input)
    || typeof input.notificationId !== 'string' || input.notificationId === ''
    || (input.kind !== 'task' && input.kind !== 'service' && input.kind !== 'system')
    || typeof input.title !== 'string'
    || typeof input.body !== 'string'
    || (input.readAt !== null && (typeof input.readAt !== 'string' || input.readAt === ''))
    || typeof input.createdAt !== 'string' || input.createdAt === '') return null
  if (input.action !== undefined && input.action !== null) {
    if (!isRecord(input.action) || input.action.kind !== 'domain-ticket'
      || typeof input.action.ticketId !== 'string' || input.action.ticketId === '') return null
  }
  return {
    notificationId: input.notificationId,
    kind: input.kind,
    title: input.title,
    body: input.body,
    readAt: input.readAt,
    createdAt: input.createdAt,
    ...(input.action === undefined || input.action === null
      ? {}
      : { action: { kind: 'domain-ticket' as const, ticketId: (input.action as { ticketId: string }).ticketId } }),
  }
}

export function parseNotifications(input: unknown): DesktopNotifications | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (input.state === 'unavailable') {
    return typeof input.reason === 'string' && input.reason !== ''
      ? { state: 'unavailable', reason: input.reason }
      : null
  }
  if (!Array.isArray(input.items)) return null
  const items: DesktopNotification[] = []
  for (const entry of input.items) {
    const record = parseNotificationRecord(entry)
    if (record === null) return null
    items.push(record)
  }
  return { state: 'read', items, unread: items.reduce((count, item) => count + (item.readAt === null ? 1 : 0), 0) }
}

/** R11: one saved automation, mirrored from the wire. */
export interface DesktopAutomationDefinition {
  readonly definitionId: string
  readonly name: string
  readonly schedule: AutomationSchedule
  readonly playbookRef: string | null
  readonly contentKind?: AutomationContentKind
  readonly workflow?: AutomationWorkflowRef
  readonly enabled: boolean
  readonly nextRunAt: string | null
  readonly misfirePolicy?: AutomationMisfirePolicy
  readonly wakeWhenClosed?: boolean
  /** T9: the Executor binding — absent means Tickets from this definition end
   *  `executor-unbound` on confirm, by name. */
  readonly executor?: {
    readonly workspaceRoot: string
    readonly expertRef: string
    readonly matterRef?: string | null
  } | null
}

/** R11: one run row. `skipped` with `executor-not-wired` is the honest boundary of a build
 *  without an executor; A08 rows carry the Playbook run they started. */
export interface DesktopAutomationRun {
  readonly runId: string
  readonly definitionId: string
  readonly startedAt: string
  readonly endedAt: string | null
  readonly outcome: 'running' | 'succeeded' | 'failed' | 'skipped'
  readonly reason: string | null
  readonly playbookRunRef?: string | null
  readonly definitionDeleted?: boolean
}

/** R11: the state slot. `schedulerState` is main's live timer fact. */
export type DesktopAutomation =
  | {
    readonly state: 'read'
    readonly definitions: readonly DesktopAutomationDefinition[]
    readonly runs: readonly DesktopAutomationRun[]
    readonly schedulerState: 'running' | 'stopped'
  }
  | { readonly state: 'unavailable'; readonly reason: string }

function parseAutomationSchedule(input: unknown): AutomationSchedule | null {
  return isValidAutomationSchedule(input) ? input : null
}

function parseAutomationDefinition(input: unknown): DesktopAutomationDefinition | null {
  if (!isRecord(input)
    || typeof input.definitionId !== 'string' || input.definitionId === ''
    || typeof input.name !== 'string' || input.name === ''
    || (input.playbookRef !== null && (typeof input.playbookRef !== 'string' || input.playbookRef === ''))
    || typeof input.enabled !== 'boolean'
    || (input.nextRunAt !== null && (typeof input.nextRunAt !== 'string' || input.nextRunAt === ''))) return null
  const schedule = parseAutomationSchedule(input.schedule)
  if (schedule === null) return null
  const misfirePolicy = input.misfirePolicy
  if (misfirePolicy !== undefined && misfirePolicy !== 'skip' && misfirePolicy !== 'run-once') return null
  const wakeWhenClosed = input.wakeWhenClosed
  if (wakeWhenClosed !== undefined && typeof wakeWhenClosed !== 'boolean') return null
  const executor = parseAutomationExecutor(input.executor)
  if (executor === 'invalid') return null
  if (input.contentKind !== undefined && input.contentKind !== 'playbook_ref' && input.contentKind !== 'workflow_ref') return null
  const contentKind = input.contentKind as AutomationContentKind | undefined
  const workflow = input.workflow === undefined ? undefined : isAutomationWorkflowRef(input.workflow) ? input.workflow : null
  if (workflow === null) return null
  if (contentKind === 'workflow_ref' ? (workflow === undefined || input.playbookRef !== null) : workflow !== undefined) return null
  return {
    definitionId: input.definitionId,
    name: input.name,
    schedule,
    playbookRef: input.playbookRef,
    enabled: input.enabled,
    nextRunAt: input.nextRunAt,
    ...(contentKind === undefined ? {} : { contentKind }),
    ...(workflow === undefined ? {} : { workflow }),
    ...(misfirePolicy === undefined ? {} : { misfirePolicy }),
    ...(wakeWhenClosed === undefined ? {} : { wakeWhenClosed }),
    ...(executor === null ? {} : { executor }),
  }
}

type DesktopAutomationExecutor = NonNullable<DesktopAutomationDefinition['executor']>

/** T9: the optional Executor binding mirrors main's parser — a malformed binding
 *  drops the whole definition row, it never renders as "unbound" by accident. */
function parseAutomationExecutor(input: unknown): DesktopAutomationExecutor | null | 'invalid' {
  if (input === undefined || input === null) return null
  if (!isRecord(input)
    || typeof input.workspaceRoot !== 'string' || input.workspaceRoot === ''
    || typeof input.expertRef !== 'string' || input.expertRef === '') return 'invalid'
  if (input.matterRef !== undefined && input.matterRef !== null
    && (typeof input.matterRef !== 'string' || input.matterRef === '')) return 'invalid'
  return {
    workspaceRoot: input.workspaceRoot,
    expertRef: input.expertRef,
    ...(input.matterRef === undefined ? {} : { matterRef: input.matterRef as string | null }),
  }
}

function parseAutomationRun(input: unknown): DesktopAutomationRun | null {
  if (!isRecord(input)
    || typeof input.runId !== 'string' || input.runId === ''
    || typeof input.definitionId !== 'string' || input.definitionId === ''
    || typeof input.startedAt !== 'string' || input.startedAt === ''
    || (input.endedAt !== null && (typeof input.endedAt !== 'string' || input.endedAt === ''))
    || (input.outcome !== 'running' && input.outcome !== 'succeeded' && input.outcome !== 'failed' && input.outcome !== 'skipped')
    || (input.reason !== null && typeof input.reason !== 'string')
    || (input.playbookRunRef !== undefined && input.playbookRunRef !== null && typeof input.playbookRunRef !== 'string')
    || (input.definitionDeleted !== undefined && typeof input.definitionDeleted !== 'boolean')) return null
  return {
    runId: input.runId,
    definitionId: input.definitionId,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    outcome: input.outcome,
    reason: input.reason,
    ...(input.playbookRunRef === undefined ? {} : { playbookRunRef: input.playbookRunRef }),
    ...(input.definitionDeleted === undefined ? {} : { definitionDeleted: input.definitionDeleted }),
  }
}

export function parseAutomation(input: unknown): DesktopAutomation | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (input.state === 'unavailable') {
    return typeof input.reason === 'string' && input.reason !== ''
      ? { state: 'unavailable', reason: input.reason }
      : null
  }
  if (!Array.isArray(input.definitions) || !Array.isArray(input.runs)) return null
  if (input.schedulerState !== 'running' && input.schedulerState !== 'stopped') return null
  const definitions: DesktopAutomationDefinition[] = []
  for (const entry of input.definitions) {
    const definition = parseAutomationDefinition(entry)
    if (definition === null) return null
    definitions.push(definition)
  }
  const runs: DesktopAutomationRun[] = []
  for (const entry of input.runs) {
    const run = parseAutomationRun(entry)
    if (run === null) return null
    runs.push(run)
  }
  return { state: 'read', definitions, runs, schedulerState: input.schedulerState }
}

/** R10: the three notification writes share one route. A receipt is not a projection — the
 *  caller re-reads state for the new list and count. */
export type DesktopNotificationWriteRequest =
  | { readonly operation: 'mark-read'; readonly notificationId: string }
  | { readonly operation: 'mark-all-read' }
  | { readonly operation: 'record'; readonly kind: 'task' | 'service' | 'system'; readonly title: string; readonly body: string }

export type DesktopNotificationWriteOutcome =
  | { readonly kind: 'saved'; readonly record: DesktopNotification | null; readonly changed: number }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unavailable' }

export async function writeDesktopNotification(request: DesktopNotificationWriteRequest): Promise<DesktopNotificationWriteOutcome> {
  try {
    const response = await fetch('/.sage/notifications', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json().catch(() => undefined)
    if (!isRecord(result)) return { kind: 'unavailable' }
    if (result.state === 'saved' && Number.isSafeInteger(result.changed) && (result.changed as number) >= 0) {
      const record = result.record === null ? null : parseNotificationRecord(result.record)
      if (result.record !== null && record === null) return { kind: 'unavailable' }
      return { kind: 'saved', record, changed: result.changed as number }
    }
    if (result.state === 'refused' && typeof result.code === 'string' && result.code !== '') {
      return { kind: 'refused', code: result.code }
    }
    return { kind: 'unavailable' }
  } catch {
    return { kind: 'unavailable' }
  }
}

/** R11: the four automation writes share one route. */
export type DesktopAutomationWriteRequest =
  | {
    readonly operation: 'save'
    readonly definition: {
      readonly definitionId?: string
      readonly name: string
      readonly schedule: DesktopAutomationDefinition['schedule']
      readonly playbookRef: string | null
      readonly contentKind?: AutomationContentKind
      readonly workflow?: AutomationWorkflowRef
      readonly enabled: boolean
      readonly misfirePolicy?: AutomationMisfirePolicy
      readonly wakeWhenClosed?: boolean
      readonly executor?: DesktopAutomationDefinition['executor']
    }
  }
  | { readonly operation: 'enable'; readonly definitionId: string }
  | { readonly operation: 'disable'; readonly definitionId: string }
  | { readonly operation: 'run-now'; readonly definitionId: string }
  | { readonly operation: 'delete'; readonly definitionId: string }

export type DesktopAutomationWriteOutcome =
  | { readonly kind: 'saved'; readonly definition: DesktopAutomationDefinition }
  | { readonly kind: 'ran'; readonly run: DesktopAutomationRun }
  | { readonly kind: 'deleted'; readonly definitionId: string }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unavailable' }

export async function writeDesktopAutomation(request: DesktopAutomationWriteRequest): Promise<DesktopAutomationWriteOutcome> {
  try {
    const response = await fetch('/.sage/automation', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json().catch(() => undefined)
    if (!isRecord(result)) return { kind: 'unavailable' }
    if (result.state === 'saved') {
      const definition = parseAutomationDefinition(result.definition)
      return definition === null ? { kind: 'unavailable' } : { kind: 'saved', definition }
    }
    if (result.state === 'ran') {
      const run = parseAutomationRun(result.run)
      return run === null ? { kind: 'unavailable' } : { kind: 'ran', run }
    }
    if (result.state === 'deleted' && typeof result.definitionId === 'string' && result.definitionId !== '') {
      return { kind: 'deleted', definitionId: result.definitionId }
    }
    if (result.state === 'refused' && typeof result.code === 'string' && result.code !== '') {
      return { kind: 'refused', code: result.code }
    }
    return { kind: 'unavailable' }
  } catch {
    return { kind: 'unavailable' }
  }
}

/** T4: one Host schedule entry, mirrored from the wire. `sessionId` is the ORIGINAL Session
 *  binding — the catalog crosses matter scope deliberately so the user sees where a reminder
 *  will land before it fires. */
export interface DesktopScheduleEntry {
  readonly id: string
  readonly sessionId: string
  readonly kind: string
  readonly title: string
  readonly prompt: string | null
  readonly status: 'active' | 'inactive'
  readonly scheduledAt: string
  readonly lastDeliveryAt: string | null
}

/** T4: the state slot. `unavailable` names the missing capability; it never renders as an
 *  empty schedule. */
export type DesktopScheduleCatalog =
  | { readonly state: 'read'; readonly entries: readonly DesktopScheduleEntry[] }
  | { readonly state: 'unavailable'; readonly reason: string }

function parseScheduleEntry(input: unknown): DesktopScheduleEntry | null {
  if (!isRecord(input)
    || typeof input.id !== 'string' || input.id === ''
    || typeof input.sessionId !== 'string' || input.sessionId === ''
    || typeof input.kind !== 'string' || input.kind === ''
    || typeof input.title !== 'string' || input.title === ''
    || (input.prompt !== null && typeof input.prompt !== 'string')
    || (input.status !== 'active' && input.status !== 'inactive')
    || typeof input.scheduledAt !== 'string' || input.scheduledAt === ''
    || (input.lastDeliveryAt !== null && typeof input.lastDeliveryAt !== 'string')) return null
  return {
    id: input.id,
    sessionId: input.sessionId,
    kind: input.kind,
    title: input.title,
    prompt: input.prompt,
    status: input.status,
    scheduledAt: input.scheduledAt,
    lastDeliveryAt: input.lastDeliveryAt,
  }
}

export function parseScheduleCatalog(input: unknown): DesktopScheduleCatalog | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (input.state === 'unavailable') {
    return typeof input.reason === 'string' && input.reason !== ''
      ? { state: 'unavailable', reason: input.reason }
      : null
  }
  if (!Array.isArray(input.entries)) return null
  const entries: DesktopScheduleEntry[] = []
  for (const entry of input.entries) {
    const parsed = parseScheduleEntry(entry)
    if (parsed === null) return null
    entries.push(parsed)
  }
  return { state: 'read', entries }
}

/** T4 + E2E-12 (A02): all six declared schedule selectors (`after_seconds`, `at`, `every_seconds`, `daily`, `weekly`, `cron`) plus `delete`. */
export type DesktopScheduleWriteRequest =
  | {
    readonly action: 'create'
    readonly matterRef: string
    readonly title: string
    readonly prompt: string
    readonly executorRef?: string
    readonly after_seconds?: number
    readonly at?: string | { readonly date: string; readonly time: string; readonly time_zone: string }
    readonly every_seconds?: number
    readonly daily?: { readonly time: string; readonly time_zone: string }
    readonly weekly?: { readonly time: string; readonly time_zone: string; readonly weekdays: readonly number[] }
    readonly cron?: { readonly expression: string; readonly time_zone: string }
  }
  | { readonly action: 'delete'; readonly matterRef: string; readonly sessionId: string; readonly id: string }

export type DesktopScheduleWriteOutcome =
  | { readonly kind: 'created'; readonly id: string; readonly scheduledAt: string }
  | { readonly kind: 'deleted'; readonly id: string }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unavailable'; readonly code: string | null }

export async function writeDesktopSchedule(request: DesktopScheduleWriteRequest): Promise<DesktopScheduleWriteOutcome> {
  try {
    const response = await fetch('/.sage/session/schedule', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json().catch(() => undefined)
    if (!isRecord(result)) return { kind: 'unavailable', code: null }
    if (result.state === 'created' && isRecord(result.record)
      && typeof result.record.id === 'string' && typeof result.record.scheduledAt === 'string') {
      return { kind: 'created', id: result.record.id, scheduledAt: result.record.scheduledAt }
    }
    if (result.state === 'deleted' && typeof result.id === 'string') {
      return { kind: 'deleted', id: result.id }
    }
    if (result.state === 'refused' && typeof result.code === 'string' && result.code !== '') {
      return { kind: 'refused', code: result.code }
    }
    if (result.state === 'unavailable') {
      return { kind: 'unavailable', code: typeof result.code === 'string' && result.code !== '' ? result.code : null }
    }
    return { kind: 'unavailable', code: null }
  } catch {
    return { kind: 'unavailable', code: null }
  }
}

// T6 (dsh-mcp-client + MKB-09) lives in extensions/mcp-actions.ts (800-line ceiling);
// re-exported here so existing callers via lifecycle-actions.js / client.js stay intact.
export * from './extensions/mcp-actions.js'

// T9 domain Ticket family lives in domain-actions.ts (800-line contract);
// re-exported here so client.ts's star export keeps one import surface.
export * from './matter/domain-actions.js'

/** A10: the active session's subagent children. Reads `/.sage/session/history`'s third action —
 *  the active matter is bound by that route's admission, so nothing is passed besides the action. */
export interface DesktopSubRun {
  readonly sessionId: string
  readonly toolCallId: string
  readonly state: 'queued' | 'running' | 'completed' | 'failed' | 'unreadable'
  readonly excerpt: string | null
  readonly expertAlias?: string | null
  readonly stageLabel?: string | null
  readonly durationMs?: number | null
}

export type DesktopSubRuns =
  | { readonly state: 'read'; readonly parentSessionId: string; readonly subRuns: readonly DesktopSubRun[] }
  | { readonly state: 'unavailable'; readonly code: string }

const SUB_RUN_STATES = ['queued', 'running', 'completed', 'done', 'failed', 'unreadable'] as const

function parseSubRun(input: unknown): DesktopSubRun | null {
  if (!isRecord(input) || typeof input.sessionId !== 'string' || input.sessionId === '') return null
  if (typeof input.toolCallId !== 'string') return null
  if (typeof input.state !== 'string' || !(SUB_RUN_STATES as readonly string[]).includes(input.state)) return null
  if (input.excerpt !== null && typeof input.excerpt !== 'string') return null
  const normalizedState: DesktopSubRun['state'] = input.state === 'done'
    ? 'completed'
    : (input.state as DesktopSubRun['state'])
  return {
    sessionId: input.sessionId,
    toolCallId: input.toolCallId,
    state: normalizedState,
    excerpt: input.excerpt,
    ...(typeof input.expertAlias === 'string' && input.expertAlias.trim() !== '' ? { expertAlias: input.expertAlias.trim() } : {}),
    ...(typeof input.stageLabel === 'string' && input.stageLabel.trim() !== '' ? { stageLabel: input.stageLabel.trim() } : {}),
    ...(typeof input.durationMs === 'number' && Number.isFinite(input.durationMs) && input.durationMs >= 0 ? { durationMs: input.durationMs } : {}),
  }
}

export async function fetchSessionSubRuns(): Promise<DesktopSubRuns> {
  try {
    const response = await fetch('/.sage/session/history', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'sub-runs' }),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json()
    if (isRecord(body) && body.state === 'read' && typeof body.parentSessionId === 'string' && Array.isArray(body.subRuns)) {
      const subRuns: DesktopSubRun[] = []
      for (const entry of body.subRuns) {
        const parsed = parseSubRun(entry)
        if (parsed === null) return { state: 'unavailable', code: 'session-sub-runs-unreadable' }
        subRuns.push(parsed)
      }
      return { state: 'read', parentSessionId: body.parentSessionId, subRuns }
    }
    return { state: 'unavailable', code: isRecord(body) && typeof body.code === 'string' ? body.code : 'session-sub-runs-unavailable' }
  } catch {
    return { state: 'unavailable', code: 'session-sub-runs-unavailable' }
  }
}

export async function stopSessionSubRun(
  matterRef: string,
  subSessionId: string,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly code: string | null }> {
  try {
    const response = await fetch('/.sage/session/stop', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef, subSessionId }),
      cache: 'no-store',
      signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const body: unknown = await response.json().catch(() => null)
    if (isRecord(body) && body.state === 'stopped') return { ok: true }
    const code = isRecord(body) && typeof body.code === 'string' ? body.code : null
    return { ok: false, code }
  } catch {
    return { ok: false, code: 'session-stop-unavailable' }
  }
}
