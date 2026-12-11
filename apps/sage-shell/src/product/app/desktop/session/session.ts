import { parseSessionEditRecord, type DesktopSessionEditRecord } from './session-edits.js'
import type { DesktopMatterList } from '../client/client.js'
import { generation, parseReplyError, reference } from './session-parse.js'
import { isRecord } from '../../../../base/record.js'
import { parseApprovals } from './session-approvals.js'
import type { DesktopApprovals } from './session-approvals.js'
import { parseContextUsage, type DesktopContextUsage } from './session-compaction.js'
import { parseDesktopTurns, type DesktopTurnStream } from './session-turns.js'

export { generation, reference } from './session-parse.js'
export type {
  DesktopApprovalCard,
  DesktopApprovalGrant,
  DesktopApprovalGrantScope,
  DesktopApprovalLapsed,
  DesktopApprovalReceipt,
  DesktopApprovals,
} from './session-approvals.js'

export interface DesktopSessionContext {
  readonly matterRef: string
  readonly revisionRef: string
  readonly workspaceRef: string
  readonly workspaceRoot: string
  readonly contextGeneration: number
  readonly frameGeneration: number
  readonly sessionId: string | null
}

/** The renderer-local submit gate: the named reason `canSubmit` is false. These are the facts the
 *  renderer itself can observe (never an admission verdict — every operation still requires fresh
 *  main-owned admission); each reason has exactly one sentence (the controller's notice) and one
 *  short label (the send button's `data-send-readiness`). */
export type DesktopSubmitGate =
  | 'stream-broken'
  | 'capability-unverified'
  | 'runtime-not-ready'
  | 'matter-not-ready'

export const SUBMIT_GATE_SENTENCE: Readonly<Record<DesktopSubmitGate, string>> = {
  'stream-broken': '连接刚断开，本次没发出去，草稿已保留；点「重试」后再发。',
  'capability-unverified': '服务还在准备中，本次没发出去，草稿已保留。',
  'runtime-not-ready': '服务还在连接中，本次没发出去，草稿已保留。',
  'matter-not-ready': '当前任务还没准备好，本次没发出去，草稿已保留。',
}

export const SUBMIT_GATE_LABEL: Readonly<Record<DesktopSubmitGate, string>> = {
  'stream-broken': '连接断开',
  'capability-unverified': '服务准备中',
  'runtime-not-ready': '服务未连接',
  'matter-not-ready': '任务未就绪',
}

export interface DesktopSession {
  readonly context: DesktopSessionContext
  readonly title: string
  readonly messages: readonly { readonly role: 'user' | 'assistant'; readonly text: string, readonly at?: string | null }[]
  readonly messageEditableRefs?: readonly (string | null)[]
  /** W8-A: bounded per-turn part streams; empty = degraded view, flat transcript stays complete. */
  readonly turns: readonly DesktopTurnStream[]
  readonly execution: 'idle' | 'executing'
  readonly lastTurnEnd: string | null
  /** ADR-0301: the last turn's process facts (display-only; tolerant parse below). */
  readonly turnProcess: DesktopTurnProcess
  /** ADR-0303: the host's context-pressure projection, or null when absent. A07 rides its
   *  newest compaction on the same slot — one composer prop already carries both. */
  readonly contextUsage: DesktopContextUsage | null
  /** ADR-0313 (S03): the external-authorization waits (Ticket 041), read-only display facts. */
  readonly approvals: DesktopApprovals | null
  /** WP-3c: the clarification waits and receipts (Ticket 034), bound to real state. */
  readonly clarifications: DesktopClarifications | null
  /** ADR-0313 (S05): the model-queue verdict (Ticket 042) — the service's own facts. */
  readonly modelQueue: DesktopModelQueue | null
  /** ADR-0313 (S06): the plans roster (read-only; carries no prepare/execute entry). */
  readonly plans: DesktopPlans | null
  /** ADR-0313 (S07): the paused-input list (Ticket 006) — edit/remove ride existing routes. */
  readonly pending: readonly DesktopPendingItem[]
  /** ADR-0313 (S07): the live queue snapshot (Ticket 008) — occurrences plus their readability. */
  readonly queue: DesktopQueue
  /** ADR-0314 (M03): the read-only terminal roster (Ticket 043 machine); no write face exists. */
  readonly terminal: DesktopTerminal | null
  /** Ticket T3: the read-only background-job roster (owner-fenced); no write face exists. */
  readonly jobs: DesktopJobs | null
  /** ADR-0314 (M05): the typed tool results (Ticket 033 kernel; session-log half of the source). */
  readonly toolResults: DesktopToolResults | null
  /** ADR-0316 (R16/P15): the side-chat roster (Ticket 024 machine) — read rows only. */
  readonly sideChats: DesktopSideChats | null
  readonly sessionEdits?: readonly DesktopSessionEditRecord[]
  /** A2-5: the matter's flagged message keys (`u:{requestId}` / `a:{turn}`); absent = store unread. */
  readonly messageFlags?: readonly string[]
  readonly paused: boolean
  readonly streamBroken: boolean
  /** Batch C / T12: the live agent's slash-command catalog (empty when none live). */
  readonly commands: readonly { readonly name: string, readonly description: string, readonly hint?: string }[]
  /** Batch C / T12: the session's durable goal (null = none current). */
  readonly goal: { readonly objective: string, readonly phase: string, readonly roundsStarted: number | null, readonly maxGoalRounds: number | null, readonly activation: string | null } | null
  /** Batch C / T12: the last slash command's settled outcome, for the composer result line. */
  readonly lastCommand: { readonly kind: string, readonly text: string | null } | null
  /** QDR.S12: the last turn's own failure scalars, when the log carried a structured error.
   *  Absent means the log said nothing — it does NOT mean "no failure". */
  readonly replyError?: { readonly code: string, readonly message: string }
  /** The renderer has a send candidate; each operation still requires fresh main-owned admission. */
  readonly canSubmit: boolean
  /** The named reason `canSubmit` is false, for the surfaces that have to say why. Optional:
   *  session objects built by hand outside the projection carry no gate claim. */
  readonly submitBlocked?: DesktopSubmitGate | null
  /** NA-11: persisted session preset for rendering MGT advisory indicator cleanly across reloads. */
  readonly agentPreset?: string | null
}

/** ADR-0301: the last turn's process facts — durations from the log's own stamps when present,
 *  basenames only. A malformed piece degrades to null/absent; it never invents a value. */
export interface DesktopTurnProcess {
  /** A2: the session turn this process window belongs to (null before the first turn). */
  readonly turn: number | null
  readonly durationMs: number | null
  readonly endedAt: number | null
  readonly iterations: number | null
  /** ADR-0378: per-turn `llm/retry` count; absent on older producers reads as null, never 0. */
  readonly retries: number | null
  readonly fileWrites: readonly {
    readonly name: string
    readonly file: string | null
    readonly state: 'running' | 'done' | 'failed'
    readonly durationMs: number | null
    readonly added: number | null
    readonly removed: number | null
    readonly hunks: readonly { readonly old: string | null, readonly new: string | null }[]
  }[]
}

export interface DesktopClarificationQuestion {
  readonly questionId: string
  readonly question: string
  readonly header: string | null
  readonly detail: string | null
  readonly options: readonly { readonly label: string; readonly description: string | null }[]
  readonly multiSelect: boolean
  readonly intentKind: string | null
  readonly approveLabel: string | null
}
export interface DesktopClarificationCard {
  readonly requestId: string
  readonly questions: readonly DesktopClarificationQuestion[]
  readonly run: { readonly runSeq: number; readonly turn: number | null } | null
  readonly raisedAt: string
}
export interface DesktopClarificationDeferred extends DesktopClarificationCard {
  readonly reason: 'stopped' | 'gone'
}
export interface DesktopClarificationReceipt {
  readonly requestId: string
  readonly state: 'accepted' | 'effective' | 'aborted' | 'unknown'
  readonly submittedAt: string
  readonly code: string | null
  readonly verifyOnly: boolean
}
export interface DesktopClarifications {
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly pending: readonly DesktopClarificationCard[]
  readonly deferred: readonly DesktopClarificationDeferred[]
  readonly receipts: readonly DesktopClarificationReceipt[]
  readonly code: string | null
}
export interface DesktopClarificationAnswer {
  readonly questionId: string
  readonly selected: readonly string[]
  readonly custom?: string
}
export interface DesktopModelQueueRetry {
  readonly retryId: string
  readonly provider: string
  readonly failureCode: string
  readonly attempt: number
  readonly maxAttempts: number | null
  readonly delayMs: number
  readonly started: boolean
}
export interface DesktopModelQueue {
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly verdict: 'idle' | 'waiting' | 'retrying' | 'ready' | 'unknown'
  readonly retries: readonly DesktopModelQueueRetry[]
  readonly verifyOnly: boolean
  readonly reason: string | null
}
export interface DesktopPlanStep {
  readonly stepNo: number
  readonly title: string
  readonly readiness: 'ready' | 'not-ready' | 'unknown'
  readonly readinessNote: string
}
export interface DesktopPlan {
  readonly planId: string
  readonly title: string
  readonly state: 'draft' | 'accepted'
  readonly steps: readonly DesktopPlanStep[]
}
export interface DesktopPlanLastStepRun {
  readonly planId: string
  readonly stepNo: number
  readonly state: string
  readonly code: string | null
  readonly at: string
}
export interface DesktopPlans {
  readonly state: 'read' | 'unavailable'
  readonly plans: readonly DesktopPlan[]
  readonly lastStepRun?: DesktopPlanLastStepRun | null
}
export interface DesktopPendingItem {
  readonly itemId: string
  readonly text: string
  readonly state: 'pending' | 'dispatching' | 'submitted' | 'consumed'
  readonly editable: boolean
}
export interface DesktopQueueOccurrence {
  readonly queueItemId: string
  readonly position: 'queued' | 'steering' | 'context'
  readonly preview: string
  /** The producer's truncation fact. `null` means the payload predates the field: integrity is
   *  UNKNOWN, which must disable editing rather than be read as "complete". */
  readonly truncated: boolean | null
}
/** The queue slot keeps its own readability fact: an unavailable snapshot never renders as
 *  "no queued items" (ADR-0313 review). */
export interface DesktopQueue {
  /** `no-session` is the real "nothing was ever sent for this matter" fact; it is not a failed
   *  read and must not be rendered as one. */
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly occurrences: readonly DesktopQueueOccurrence[]
  /** Named cause for a non-read slot. `null` when the payload did not carry one. */
  readonly reason: string | null
}
export interface DesktopTerminalSession {
  readonly terminalId: string
  readonly name: string | null
  readonly type: string
  readonly status: { readonly kind: 'running' } | { readonly kind: 'exited', readonly exitCode: number | null, readonly signal: string | null }
}
export interface DesktopTerminal {
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly reason: string | null
  readonly terminals: readonly DesktopTerminalSession[]
}
export interface DesktopJob {
  readonly id: string
  readonly kind: string
  readonly label: string
  readonly owner: string | null
  readonly status: 'running' | 'stopping' | 'completed' | 'killed' | 'failed'
  readonly progress: string | null
  readonly detail: string | null
  readonly startedAt: number | null
  readonly finishedAt: number | null
  readonly outputTotal: number
}
export interface DesktopJobs {
  readonly state: 'read' | 'no-session' | 'unavailable'
  readonly reason: string | null
  readonly jobs: readonly DesktopJob[]
}
export type DesktopToolResultField =
  | { readonly kind: 'text', readonly text: string }
  | { readonly kind: 'key-values', readonly entries: readonly { readonly name: string, readonly value: string }[] }
  | { readonly kind: 'table', readonly columns: readonly string[], readonly rows: readonly (readonly string[])[] }
  | { readonly kind: 'link', readonly label: string, readonly host: string, readonly url: string }
  | { readonly kind: 'image', readonly name: string, readonly artifactId: string, readonly version: string }
  | { readonly kind: 'refused', readonly code: string }
export type DesktopToolResult =
  | { readonly resultId: string, readonly tool: string, readonly title: string, readonly at: string, readonly turn: number | null, readonly state: 'read', readonly fields: readonly DesktopToolResultField[] }
  | { readonly resultId: string, readonly tool: string, readonly title: string, readonly at: string, readonly turn: number | null, readonly state: 'unsupported', readonly declaredType: string }
export type DesktopToolResults =
  | { readonly state: 'read', readonly results: readonly DesktopToolResult[] }
  | { readonly state: 'unavailable', readonly reason: string }
export interface DesktopSideChat {
  readonly sideChatId: string
  readonly sessionId: string
  readonly atSeq: number | null
  readonly createdAt: string
  readonly execution: 'idle' | 'executing' | 'not-read'
  readonly lastTurnEnd: string | null
}
export interface DesktopSideChats {
  readonly state: 'read' | 'unavailable'
  readonly code: string | null
  readonly items: readonly DesktopSideChat[]
}

import type { KnowledgeSelectionIntent } from '../../../../domain/evo-contracts.js'

export type DesktopSessionAction =
  | { readonly kind: 'send'; readonly text: string; readonly mode?: 'queue' | 'steer'; readonly agentPreset?: string; readonly clientRequestId?: string; readonly knowledgeSelection?: KnowledgeSelectionIntent }
  | { readonly kind: 'stop' | 'resume' }
export type DesktopSessionOutcome =
  | { readonly kind: 'accepted'; readonly sessionId: string; readonly requestId: string }
  | { readonly kind: 'deferred'; readonly itemId: string }
  | { readonly kind: 'settled'; readonly action: 'stop' | 'resume'; readonly interrupted: boolean }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unknown' }

/** ADR-0297: the reconciliation answer for an outcome-unknown send. `read` carries the facts the
 *  uncertainty gate may settle on; anything else keeps the conservative block. */
export type DesktopAttemptStatus =
  | {
      readonly kind: 'read'
      readonly matterRef: string
      readonly active: {
        readonly attemptId: string
        readonly requestId: string
        readonly dispatchUnknown: boolean
        readonly evidence: 'turn-running' | 'turn-ended' | 'awaiting-evidence'
      } | null
      readonly last: { readonly attemptId: string; readonly status: 'succeeded' | 'failed' | 'blocked' } | null
    }
  | { readonly kind: 'unavailable' }

/** ADR-0301: tolerant display-only parse — each invalid piece degrades, never fails the session. */
function parseTurnProcess(input: unknown): DesktopTurnProcess {
  const record = isRecord(input) ? input : {}
  const duration = record.durationMs
  const iterations = record.iterations
  const fileWrites = Array.isArray(record.fileWrites)
    ? (record.fileWrites as unknown[]).flatMap((item) => {
      if (!isRecord(item) || typeof item.name !== 'string' || item.name === '') return []
      if (item.file !== null && typeof item.file !== 'string') return []
      if (item.state !== 'running' && item.state !== 'done' && item.state !== 'failed') return []
      const itemDuration = item.durationMs
      const countOf = (value: unknown): number | null =>
        typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
      const hunks = Array.isArray(item.hunks)
        ? (item.hunks as unknown[]).flatMap((hunk) => {
          if (!isRecord(hunk)) return []
          const oldText = hunk.old
          const newText = hunk.new
          if ((oldText !== null && typeof oldText !== 'string') || (newText !== null && typeof newText !== 'string')) return []
          if (oldText === null && newText === null) return []
          return [{ old: oldText as string | null, new: newText as string | null }]
        })
        : []
      return [{
        name: item.name,
        file: item.file as string | null,
        state: item.state as 'running' | 'done' | 'failed',
        durationMs: typeof itemDuration === 'number' && Number.isSafeInteger(itemDuration) && itemDuration >= 0 ? itemDuration : null,
        added: countOf(item.added),
        removed: countOf(item.removed),
        hunks,
      }]
    })
    : []
  const endedAt = record.endedAt
  const retries = record.retries
  const turn = record.turn
  return {
    turn: typeof turn === 'number' && Number.isSafeInteger(turn) ? turn : null,
    durationMs: typeof duration === 'number' && Number.isSafeInteger(duration) && duration >= 0 ? duration : null,
    endedAt: typeof endedAt === 'number' && Number.isSafeInteger(endedAt) && endedAt >= 0 ? endedAt : null,
    iterations: typeof iterations === 'number' && Number.isSafeInteger(iterations) && iterations >= 0 ? iterations : null,
    retries: typeof retries === 'number' && Number.isSafeInteger(retries) && retries >= 0 ? retries : null,
    fileWrites,
  }
}

// ADR-0313: display-only tolerant parses. Malformed pieces degrade to null/[]. These are facts
// the panels render verbatim; no panel turns absence into a claim.

function parseClarificationCard(card: unknown): DesktopClarificationCard | null {
  if (!isRecord(card) || !reference(card.requestId) || typeof card.raisedAt !== 'string' || !Array.isArray(card.questions) || card.questions.length === 0) return null
  const questions: DesktopClarificationQuestion[] = []
  for (const item of card.questions) {
    if (!isRecord(item) || !reference(item.questionId) || typeof item.question !== 'string' || item.question.trim() === ''
      || (item.header !== null && item.header !== undefined && typeof item.header !== 'string')
      || (item.detail !== null && item.detail !== undefined && typeof item.detail !== 'string')
      || typeof item.multiSelect !== 'boolean'
      || (item.intentKind !== null && item.intentKind !== undefined && typeof item.intentKind !== 'string')
      || (item.approveLabel !== null && item.approveLabel !== undefined && typeof item.approveLabel !== 'string')
      || !Array.isArray(item.options)) return null
    const options: Array<{ label: string; description: string | null }> = []
    for (const option of item.options) {
      if (!isRecord(option) || typeof option.label !== 'string' || option.label.trim() === ''
        || (option.description !== null && option.description !== undefined && typeof option.description !== 'string')) return null
      options.push({ label: option.label, description: typeof option.description === 'string' ? option.description : null })
    }
    questions.push({
      questionId: item.questionId,
      question: item.question,
      header: typeof item.header === 'string' ? item.header : null,
      detail: typeof item.detail === 'string' ? item.detail : null,
      options,
      multiSelect: item.multiSelect,
      intentKind: typeof item.intentKind === 'string' ? item.intentKind : null,
      approveLabel: typeof item.approveLabel === 'string' ? item.approveLabel : null,
    })
  }
  let run: DesktopClarificationCard['run'] = null
  if (card.run !== null && card.run !== undefined) {
    if (!isRecord(card.run) || typeof card.run.runSeq !== 'number'
      || (card.run.turn !== null && card.run.turn !== undefined && typeof card.run.turn !== 'number')) return null
    run = { runSeq: card.run.runSeq, turn: typeof card.run.turn === 'number' ? card.run.turn : null }
  }
  return { requestId: card.requestId, questions, run, raisedAt: card.raisedAt }
}

function parseClarifications(input: unknown): DesktopClarifications | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'no-session' && input.state !== 'unavailable')) return null
  if (!Array.isArray(input.pending) || !Array.isArray(input.deferred) || !Array.isArray(input.receipts)) return null
  const pending: DesktopClarificationCard[] = []
  for (const item of input.pending) {
    const parsed = parseClarificationCard(item)
    if (parsed === null) return null
    pending.push(parsed)
  }
  const deferred: DesktopClarificationDeferred[] = []
  for (const item of input.deferred) {
    if (!isRecord(item) || (item.reason !== 'stopped' && item.reason !== 'gone')) return null
    const parsed = parseClarificationCard(item)
    if (parsed === null) return null
    deferred.push({ ...parsed, reason: item.reason })
  }
  const receipts: DesktopClarificationReceipt[] = []
  for (const item of input.receipts) {
    if (!isRecord(item) || !reference(item.requestId) || typeof item.submittedAt !== 'string'
      || (item.state !== 'accepted' && item.state !== 'effective' && item.state !== 'aborted' && item.state !== 'unknown')
      || (item.code !== null && item.code !== undefined && typeof item.code !== 'string')
      || typeof item.verifyOnly !== 'boolean') return null
    receipts.push({
      requestId: item.requestId,
      state: item.state,
      submittedAt: item.submittedAt,
      code: typeof item.code === 'string' ? item.code : null,
      verifyOnly: item.verifyOnly,
    })
  }
  return { state: input.state, pending, deferred, receipts, code: typeof input.code === 'string' ? input.code : null }
}

function parseModelQueue(input: unknown): DesktopModelQueue | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'no-session' && input.state !== 'unavailable')) return null
  const verdict = input.verdict
  if (verdict !== 'idle' && verdict !== 'waiting' && verdict !== 'retrying' && verdict !== 'ready' && verdict !== 'unknown') return null
  if (!Array.isArray(input.retries)) return null
  const retries: DesktopModelQueueRetry[] = []
  for (const retry of input.retries) {
    if (!isRecord(retry) || !reference(retry.retryId) || typeof retry.provider !== 'string' || typeof retry.failureCode !== 'string'
      || typeof retry.attempt !== 'number' || typeof retry.delayMs !== 'number' || typeof retry.started !== 'boolean'
      || (retry.maxAttempts !== null && retry.maxAttempts !== undefined && typeof retry.maxAttempts !== 'number')) return null
    retries.push({
      retryId: retry.retryId, provider: retry.provider, failureCode: retry.failureCode,
      attempt: retry.attempt, maxAttempts: typeof retry.maxAttempts === 'number' ? retry.maxAttempts : null,
      delayMs: retry.delayMs, started: retry.started,
    })
  }
  return {
    state: input.state, verdict, retries,
    verifyOnly: input.verifyOnly === true,
    reason: typeof input.reason === 'string' ? input.reason : null,
  }
}

function parsePlans(input: unknown): DesktopPlans | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable') || !Array.isArray(input.plans)) return null
  const plans: DesktopPlan[] = []
  for (const plan of input.plans) {
    if (!isRecord(plan) || !reference(plan.planId) || typeof plan.title !== 'string' || !Array.isArray(plan.steps)
      || (plan.state !== 'draft' && plan.state !== 'accepted')) return null
    const steps: DesktopPlanStep[] = []
    for (const step of plan.steps) {
      if (!isRecord(step) || typeof step.stepNo !== 'number' || typeof step.title !== 'string'
        || (step.readiness !== 'ready' && step.readiness !== 'not-ready' && step.readiness !== 'unknown')
        || typeof step.readinessNote !== 'string') return null
      steps.push({ stepNo: step.stepNo, title: step.title, readiness: step.readiness, readinessNote: step.readinessNote })
    }
    plans.push({ planId: plan.planId, title: plan.title, state: plan.state, steps })
  }
  const rawRun = input.lastStepRun
  const lastStepRun: DesktopPlanLastStepRun | null = isRecord(rawRun)
    && typeof rawRun.planId === 'string'
    && typeof rawRun.stepNo === 'number'
    && typeof rawRun.state === 'string'
    && (rawRun.code === null || typeof rawRun.code === 'string')
    && typeof rawRun.at === 'string'
    ? { planId: rawRun.planId, stepNo: rawRun.stepNo, state: rawRun.state, code: rawRun.code, at: rawRun.at }
    : null
  return { state: input.state, plans, ...(rawRun === undefined ? {} : { lastStepRun }) }
}

function parsePending(input: unknown): readonly DesktopPendingItem[] {
  if (!Array.isArray(input)) return []
  const items: DesktopPendingItem[] = []
  for (const item of input) {
    if (!isRecord(item) || !reference(item.itemId) || typeof item.text !== 'string'
      || (item.state !== 'pending' && item.state !== 'dispatching' && item.state !== 'submitted' && item.state !== 'consumed')
      || typeof item.editable !== 'boolean') continue
    items.push({ itemId: item.itemId, text: item.text, state: item.state, editable: item.editable })
  }
  return items
}

function parseQueue(input: unknown): DesktopQueue | null {
  if (!isRecord(input)
    || (input.state !== 'read' && input.state !== 'no-session' && input.state !== 'unavailable')) return null
  if (!Array.isArray(input.occurrences)) return null
  if (input.reason !== null && input.reason !== undefined && typeof input.reason !== 'string') return null
  const occurrences: DesktopQueueOccurrence[] = []
  for (const occurrence of input.occurrences) {
    if (!isRecord(occurrence) || !reference(occurrence.queueItemId)
      || (occurrence.position !== 'queued' && occurrence.position !== 'steering' && occurrence.position !== 'context')
      || typeof occurrence.preview !== 'string') continue
    // Compat: an older payload has no `truncated`. A malformed value is not "complete" either —
    // both degrade to null (unknown integrity), which disables editing but never drops the row
    // and never blocks removal.
    const truncated = typeof occurrence.truncated === 'boolean' ? occurrence.truncated : null
    occurrences.push({
      queueItemId: occurrence.queueItemId,
      position: occurrence.position,
      preview: occurrence.preview,
      truncated,
    })
  }
  return {
    state: input.state,
    occurrences,
    reason: typeof input.reason === 'string' ? input.reason : null,
  }
}

function parseTerminal(input: unknown): DesktopTerminal | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'no-session' && input.state !== 'unavailable')) return null
  if (!Array.isArray(input.terminals)) return null
  if (input.reason !== null && input.reason !== undefined && typeof input.reason !== 'string') return null
  const terminals: DesktopTerminalSession[] = []
  for (const row of input.terminals) {
    if (!isRecord(row) || !reference(row.terminalId) || typeof row.type !== 'string'
      || (row.name !== null && row.name !== undefined && typeof row.name !== 'string')
      || !isRecord(row.status)) return null
    let status: DesktopTerminalSession['status']
    if (row.status.kind === 'running') status = { kind: 'running' }
    else if (row.status.kind === 'exited'
      && (row.status.exitCode === null || typeof row.status.exitCode === 'number')
      && (row.status.signal === null || typeof row.status.signal === 'string')) {
      status = { kind: 'exited', exitCode: row.status.exitCode, signal: row.status.signal }
    } else return null
    terminals.push({ terminalId: row.terminalId, name: typeof row.name === 'string' ? row.name : null, type: row.type, status })
  }
  return { state: input.state, reason: typeof input.reason === 'string' ? input.reason : null, terminals }
}

const DESKTOP_JOB_STATUSES = new Set(['running', 'stopping', 'completed', 'killed', 'failed'])

function parseJobs(input: unknown): DesktopJobs | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'no-session' && input.state !== 'unavailable')) return null
  if (!Array.isArray(input.jobs)) return null
  if (input.reason !== null && input.reason !== undefined && typeof input.reason !== 'string') return null
  const jobs: DesktopJob[] = []
  for (const row of input.jobs) {
    if (!isRecord(row) || typeof row.id !== 'string' || row.id === '' || typeof row.kind !== 'string'
      || typeof row.label !== 'string' || typeof row.status !== 'string' || !DESKTOP_JOB_STATUSES.has(row.status)) return null
    jobs.push({
      id: row.id,
      kind: row.kind,
      label: row.label,
      owner: typeof row.owner === 'string' ? row.owner : null,
      status: row.status as DesktopJob['status'],
      progress: typeof row.progress === 'string' ? row.progress : null,
      detail: typeof row.detail === 'string' ? row.detail : null,
      startedAt: typeof row.startedAt === 'number' ? row.startedAt : null,
      finishedAt: typeof row.finishedAt === 'number' ? row.finishedAt : null,
      outputTotal: typeof row.outputTotal === 'number' && Number.isSafeInteger(row.outputTotal) && row.outputTotal >= 0 ? row.outputTotal : 0,
    })
  }
  return { state: input.state, reason: typeof input.reason === 'string' ? input.reason : null, jobs }
}

function parseToolResultField(input: unknown): DesktopToolResultField | null {
  if (!isRecord(input) || typeof input.kind !== 'string') return null
  if (input.kind === 'text') return typeof input.text === 'string' ? { kind: 'text', text: input.text } : null
  if (input.kind === 'key-values') {
    if (!Array.isArray(input.entries)) return null
    const entries: { name: string, value: string }[] = []
    for (const entry of input.entries) {
      if (!isRecord(entry) || typeof entry.name !== 'string' || typeof entry.value !== 'string') return null
      entries.push({ name: entry.name, value: entry.value })
    }
    return { kind: 'key-values', entries }
  }
  if (input.kind === 'table') {
    if (!Array.isArray(input.columns) || !input.columns.every((column) => typeof column === 'string') || !Array.isArray(input.rows)) return null
    const rows: string[][] = []
    for (const row of input.rows) {
      if (!Array.isArray(row) || !row.every((cell) => typeof cell === 'string')) return null
      rows.push(row as string[])
    }
    return { kind: 'table', columns: input.columns as string[], rows }
  }
  if (input.kind === 'link') {
    return typeof input.label === 'string' && typeof input.host === 'string' && typeof input.url === 'string'
      ? { kind: 'link', label: input.label, host: input.host, url: input.url } : null
  }
  if (input.kind === 'image') {
    return reference(input.name) && reference(input.artifactId) && typeof input.version === 'string'
      ? { kind: 'image', name: input.name, artifactId: input.artifactId, version: input.version } : null
  }
  if (input.kind === 'refused') return typeof input.code === 'string' ? { kind: 'refused', code: input.code } : null
  return null
}

function parseToolResults(input: unknown): DesktopToolResults | null {
  if (!isRecord(input)) return null
  if (input.state === 'unavailable') return typeof input.reason === 'string' ? { state: 'unavailable', reason: input.reason } : null
  if (input.state !== 'read' || !Array.isArray(input.results)) return null
  const results: DesktopToolResult[] = []
  for (const row of input.results) {
    if (!isRecord(row) || !reference(row.resultId) || typeof row.tool !== 'string' || typeof row.title !== 'string'
      || typeof row.at !== 'string') return null
    // A2: turn is additive — producers that predate it (commerce declarations) read as null.
    const rowTurn = row.turn
    if (rowTurn !== null && rowTurn !== undefined && (typeof rowTurn !== 'number' || !Number.isSafeInteger(rowTurn))) return null
    const turn = typeof rowTurn === 'number' ? rowTurn : null
    if (row.state === 'unsupported') {
      if (typeof row.declaredType !== 'string') return null
      results.push({ resultId: row.resultId, tool: row.tool, title: row.title, at: row.at, turn, state: 'unsupported', declaredType: row.declaredType })
      continue
    }
    if (row.state !== 'read' || !Array.isArray(row.fields)) return null
    const fields: DesktopToolResultField[] = []
    for (const field of row.fields) {
      const parsed = parseToolResultField(field)
      if (parsed === null) return null
      fields.push(parsed)
    }
    results.push({ resultId: row.resultId, tool: row.tool, title: row.title, at: row.at, turn, state: 'read', fields })
  }
  return { state: 'read', results }
}

function parseSideChats(input: unknown): DesktopSideChats | null {
  if (!isRecord(input) || (input.state !== 'read' && input.state !== 'unavailable')) return null
  if (input.code !== null && input.code !== undefined && typeof input.code !== 'string') return null
  if (!Array.isArray(input.items)) return null
  const items: DesktopSideChat[] = []
  for (const item of input.items) {
    if (!isRecord(item) || !reference(item.sideChatId) || !reference(item.sessionId)
      || (item.atSeq !== null && item.atSeq !== undefined && (typeof item.atSeq !== 'number' || !Number.isSafeInteger(item.atSeq)))
      || typeof item.createdAt !== 'string'
      || (item.execution !== 'idle' && item.execution !== 'executing' && item.execution !== 'not-read')
      || (item.lastTurnEnd !== null && item.lastTurnEnd !== undefined && typeof item.lastTurnEnd !== 'string')) return null
    items.push({
      sideChatId: item.sideChatId, sessionId: item.sessionId,
      atSeq: typeof item.atSeq === 'number' ? item.atSeq : null,
      createdAt: item.createdAt, execution: item.execution,
      lastTurnEnd: typeof item.lastTurnEnd === 'string' ? item.lastTurnEnd : null,
    })
  }
  return { state: input.state, code: typeof input.code === 'string' ? input.code : null, items }
}

/** Batch C / T12: the channel's command catalog — shape-checked, never assumed. */
function parseCommands(raw: unknown): readonly { readonly name: string, readonly description: string, readonly hint?: string }[] {
  if (!Array.isArray(raw)) return []
  const out: { readonly name: string, readonly description: string, readonly hint?: string }[] = []
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || typeof entry.description !== 'string') continue
    out.push({ name: entry.name, description: entry.description, ...(typeof entry.hint === 'string' ? { hint: entry.hint } : {}) })
  }
  return out
}

/** Batch C / T12: the channel's goal view — only a fully-shaped record parses. */
function parseGoal(raw: unknown): DesktopSession['goal'] {
  if (!isRecord(raw) || typeof raw.objective !== 'string' || typeof raw.phase !== 'string') return null
  return {
    objective: raw.objective,
    phase: raw.phase,
    roundsStarted: typeof raw.roundsStarted === 'number' ? raw.roundsStarted : null,
    maxGoalRounds: typeof raw.maxGoalRounds === 'number' ? raw.maxGoalRounds : null,
    activation: typeof raw.activation === 'string' ? raw.activation : null,
  }
}

/** Batch C / T12: the channel's last command outcome. */
function parseLastCommand(raw: unknown): DesktopSession['lastCommand'] {
  if (!isRecord(raw) || typeof raw.kind !== 'string') return null
  return { kind: raw.kind, text: typeof raw.text === 'string' ? raw.text : null }
}

export function parseDesktopSession(input: unknown, matterList: DesktopMatterList | null = null): DesktopSession | null {
  if (!isRecord(input)) return null
  const { service, activeContext: active, matter, workspaces, matterLinks, sessionChannel: channel, capability, runtime } = input
  if (!isRecord(service) || service.reason !== 'authenticated'
    || !isRecord(service.auth) || service.auth.status !== 'signed-in'
    || !isRecord(active) || active.state !== 'active'
    || !reference(active.matterId) || !reference(active.revisionId) || !reference(active.workspaceRef)
    || !generation(active.contextGeneration) || !generation(active.frameGeneration)
    || (matter !== null && (!isRecord(matter) || matter.schemaVersion !== 'sage.matter-view.v1'
      || matter.projectionSource !== 'live' || !isRecord(matter.matter)
      || matter.matter.matterId !== active.matterId || matter.matter.currentRevisionId !== active.revisionId
      || typeof matter.matter.goal !== 'string'))
    || !isRecord(workspaces) || workspaces.source !== 'workspace-follow' || workspaces.state !== 'read'
    || !Array.isArray(workspaces.entries) || !isRecord(matterLinks) || matterLinks.state !== 'read'
    || !Array.isArray(matterLinks.links) || !isRecord(channel)) return null

  const matches = workspaces.entries.filter((entry: unknown) => isRecord(entry) && entry.workspaceId === active.workspaceRef)
  const workspace: unknown = matches[0]
  const defaults = matterLinks.links.filter((entry: unknown) => isRecord(entry) && entry.matterRef === active.matterId && entry.isDefault === true)
  const link: unknown = defaults[0]
  if (matches.length !== 1 || !isRecord(workspace) || typeof workspace.path !== 'string'
    || workspace.path.trim().length === 0 || workspace.path.length > 4096
    || defaults.length !== 1 || !isRecord(link) || link.workspaceRef !== active.workspaceRef
    || link.workspacePath !== workspace.path
    || (channel.state !== 'read' && channel.state !== 'no-session')
    || (channel.execution !== 'idle' && channel.execution !== 'executing')
    || typeof channel.paused !== 'boolean' || typeof channel.streamBroken !== 'boolean'
    || (channel.lastTurnEnd !== null && typeof channel.lastTurnEnd !== 'string')
    || !Array.isArray(channel.transcript)) return null
  if (channel.state === 'read' ? !reference(channel.sessionId)
    : channel.sessionId !== null || channel.transcript.length !== 0 || channel.execution !== 'idle' || channel.lastTurnEnd !== null) return null

  const messages: Array<{ role: 'user' | 'assistant'; text: string, at?: string | null }> = []
  const messageEditableRefs: Array<string | null> = []
  for (const entry of channel.transcript as unknown[]) {
    if (!isRecord(entry) || (entry.role !== 'user' && entry.role !== 'assistant') || typeof entry.text !== 'string'
      || (entry.source !== 'echo' && entry.source !== 'history')
      || (entry.at !== null && typeof entry.at !== 'string') || !Array.isArray(entry.attachments)) return null
    messages.push({ role: entry.role, text: entry.text, at: entry.at })
    messageEditableRefs.push(entry.role === 'user' && reference(entry.messageRef) ? entry.messageRef : null)
  }
  const rosterItem = matter === null && matterList?.state === 'read'
    ? matterList.items.find(item => item.matterRef === active.matterId && item.lifecycle === 'active' && item.title.trim() !== '')
    : undefined
  if (matter === null && rosterItem === undefined) return null
  // Batch C / T11: the durable `session/title` projection (LLM-generated or user-renamed) wins
  // over the matter goal once the title service has written one — it is the session's own fact.
  const sessionTitle = typeof channel.sessionTitle === 'string' && channel.sessionTitle.trim() !== ''
    ? channel.sessionTitle
    : null
  const title = sessionTitle ?? (matter === null
    ? rosterItem?.title ?? ''
    : (matter.matter as { readonly goal: string }).goal)
  // The renderer-local submit gate. Each fact is read from an existing state slot, and absence is
  // deliberately NOT a "false" claim: a payload shape that predates a slot says nothing, so only
  // an explicit unverified/not-ready claim blocks (pinned by session-compatibility-refusal.spec).
  // A blocking gate is not authority — every operation still requires fresh main-owned admission;
  // it only stops the renderer from round-tripping a send it can already see cannot be prepared.
  const capabilityVerified = capability === undefined
    || (isRecord(capability) && capability.observed === true)
  const runtimeReady = runtime === undefined
    || (isRecord(runtime) && runtime.status === 'ready')
  const matterReady = matter === null || (matter.actionability === 'allowed'
    && matter.authorizationState === 'authorized' && matter.compatibilityOutcome === 'equivalent'
    && matter.availabilityState === 'available')
  const submitBlocked: DesktopSubmitGate | null =
    channel.streamBroken ? 'stream-broken'
    : !capabilityVerified ? 'capability-unverified'
    : !runtimeReady ? 'runtime-not-ready'
    : !matterReady ? 'matter-not-ready'
    : null
  return {
    context: {
      matterRef: active.matterId, revisionRef: active.revisionId, workspaceRef: active.workspaceRef,
      workspaceRoot: workspace.path, contextGeneration: active.contextGeneration, frameGeneration: active.frameGeneration,
      sessionId: channel.sessionId as string | null,
    },
    title, messages, ...(messageEditableRefs.some((r) => r !== null) ? { messageEditableRefs } : {}), execution: channel.execution, lastTurnEnd: channel.lastTurnEnd,
    turns: parseDesktopTurns(channel.turns),
    ...(parseReplyError(channel.reply) === null ? {} : { replyError: parseReplyError(channel.reply) as { readonly code: string, readonly message: string } }),
    commands: parseCommands(channel.commands),
    goal: parseGoal(channel.goal),
    lastCommand: parseLastCommand(channel.lastCommand),
    turnProcess: parseTurnProcess(channel.turnProcess),
    contextUsage: parseContextUsage(channel.contextUsage),
    approvals: parseApprovals(input.sessionApprovals),
    clarifications: parseClarifications(input.sessionClarifications),
    modelQueue: parseModelQueue(input.modelQueue),
    plans: parsePlans(input.plans),
    pending: parsePending(channel.pending),
    // A malformed queue slot degrades to unavailable — absence must not read as "empty queue".
    queue: parseQueue(channel.queue) ?? { state: 'unavailable', occurrences: [], reason: null },
    terminal: parseTerminal(input.terminal),
    jobs: parseJobs(input.jobs),
    toolResults: parseToolResults(input.toolResults),
    sideChats: parseSideChats(input.sideChats),
    ...(isRecord(input.sessionEdits) && input.sessionEdits.state === 'read' && Array.isArray(input.sessionEdits.records)
      ? { sessionEdits: input.sessionEdits.records.map(parseSessionEditRecord).filter((r): r is DesktopSessionEditRecord => r !== null) }
      : {}),
    ...(isRecord(input.sessionMessageFlags) && input.sessionMessageFlags.state === 'read' && Array.isArray(input.sessionMessageFlags.flags)
      ? { messageFlags: input.sessionMessageFlags.flags.filter((f): f is string => typeof f === 'string' && f.length <= 256) }
      : {}),
    paused: channel.paused, streamBroken: channel.streamBroken,
    ...(typeof (channel as { readonly agentPreset?: unknown }).agentPreset === 'string' && (channel as { readonly agentPreset?: string }).agentPreset !== ''
      ? { agentPreset: (channel as { readonly agentPreset: string }).agentPreset }
      : {}),
    canSubmit: submitBlocked === null,
    submitBlocked,
  }
}
