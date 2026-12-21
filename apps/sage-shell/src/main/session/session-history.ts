/** Ticket 009 (US-024/097~100): cold history — the runs of a matter, read through the pure
 *  history seam and never through anything that could wake an Agent.
 *
 * The rules the ticket names:
 *
 * - **Only `session/page` reads history.** No `follow` (its cold-activation difference is exactly
 *   what US-024 warns about), no `prompt`, no attachment verb: opening a historic matter must not
 *   activate anything, must not re-send and must not re-upload — asserted as the exact call table.
 * - **Newest first, and paginated.** Each page is bounded (`maxMessages`), `hasMore` is carried back
 *   with the cursor to walk further; the list itself is data from the durable log only.
 * - **The actual model of each run is its own `request/header` snapshot** (`header.config.model`),
 *   kept separate from the matter's current selection; a run without that snapshot records null
 *   rather than borrowing today's model (US-099).
 * - **Details are read per run, on demand** (US-098), bounded, and an unreadable run stays
 *   missing — never a blank success (US-100). In-flight runs (open `turn/start` without `turn/end`)
 *   are listed honestly with `endSeq: null`.
 */
import type { RunClarificationView, RunToolAuditEntry, SessionHistoryRunView, SessionHistoryStatus, SessionRunDetailOutcome, SessionRunListOutcome } from '../../appservice/contracts.js'
import { turnEndError, turnEndKind } from './session-channel.js'
import { readRunList, readTargetRun } from './session-run-window.js'
import { readSessionBindings } from './session-bindings.js'
import { isRecord } from '../../base/record.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'
import { sanitizeSellerOutputText } from '../domain/seller-output-guard.js'

const PAGE_MESSAGES = 400
const MAX_OUTPUT_CHARS = 2000
const MAX_USER_CHARS = 300
const MAX_USER_LINES = 4
// Ticket 034/US-180: the read-only clarification walk over a run's durable log.
const MAX_CLARIFY_CALLS = 8
const MAX_CLARIFY_QUESTIONS = 8
const MAX_CLARIFY_TEXT = 1000
const MAX_CLARIFY_TOTAL = 24
const MAX_CLARIFY_SELECTED = 16
// A12: the tool-audit fold is bounded so one huge run cannot flood the detail answer.
const MAX_AUDIT_ROWS = 200
const MAX_AUDIT_FAILURE = 400
const MAX_AUDIT_REASON = 200
const MAX_AUDIT_NAME = 128
const DECIDED_OUTCOMES = ['allowed-once', 'rejected', 'cancelled', 'unavailable'] as const
type DecidedOutcome = typeof DECIDED_OUTCOMES[number]

export interface SessionHistoryDeps {
  readonly callBridge: BridgeCaller
  readonly bindingsFile: string
  readonly now: () => string
}

interface RunAccumulator {
  runSeq: number
  turn: number | null
  provider: string | null
  model: string | null
  endSeq: number | null
  endReason: string | null
  /** ADR-0377: the failed run's two readable scalars from `reason.error` (present only on error). */
  errorCode: string | null
  errorMessage: string | null
  messages: number
  /** Ticket 035: the run's first user text (unbounded here; the anchors seam caps its preview). */
  firstUserText: string | null
  /** ADR-0378: the run's `llm/retry` count — the same per-turn figure the live fold carries,
   *  so a reopened run and a live turn answer "did this one retry a lot" the same way. */
  retries: number
}

function eventOf(record: unknown): Record<string, unknown> | undefined {
  if (!isRecord(record) || record.type !== 'event' || !isRecord(record.event)) return undefined
  return record.event
}

/** The pinned host writes `user/message` with the UserMessage ITSELF as `data`
 *  (`{id, role, content, source}`) — unlike assistant/system/tool events, which nest the
 *  message under `data.message`. Vendor's own human-message criterion is
 *  `source.kind === 'user'`; a turn also carries injected user/message records
 *  (agent-instructions, runtime-context, skill-catalog) that must never be shown as the
 *  person's input. */
function humanUserMessageOf(data: unknown): { readonly content: unknown } | null {
  if (!isRecord(data)) return null
  const source = isRecord(data.source) ? data.source : null
  if (source === null || source.kind !== 'user') return null
  return { content: data.content }
}

function textOf(content: unknown): string | null {
  if (!Array.isArray(content)) return null
  const parts: string[] = []
  for (const part of content) {
    if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') parts.push(part.text)
  }
  return parts.length === 0 ? null : parts.join('\n')
}

/** Ticket 034/US-180: fold one run window into read-only clarification views. `tool/call`
 *  names the ask (plus its question ids), the matching `tool/result` carries the recorded
 *  answers; an ask without a result stays `answered: false` — never a guessed answer. */
function clarificationsOf(records: readonly unknown[]): RunClarificationView[] {
  const asks = new Map<string, Array<{ id: string, question: string }>>()
  const answers = new Map<string, Map<string, { selected: string[], custom: string | null }>>()
  for (const record of records) {
    const event = eventOf(record)
    if (event === undefined) continue
    const data = event.data
    if (event.type === 'tool/call' && isRecord(data) && data.name === 'ask_user_question' && typeof data.callId === 'string') {
      const args = isRecord(data.arguments) ? data.arguments : null
      const questions = args !== null && Array.isArray(args.questions) ? args.questions : []
      const parsed: Array<{ id: string, question: string }> = []
      for (const question of questions.slice(0, MAX_CLARIFY_QUESTIONS)) {
        if (!isRecord(question) || typeof question.id !== 'string' || question.id === '' || typeof question.question !== 'string' || question.question === '') continue
        parsed.push({ id: question.id.slice(0, 128), question: sanitizeSellerOutputText(question.question).slice(0, MAX_CLARIFY_TEXT) })
      }
      if (parsed.length > 0) asks.set(data.callId, parsed)
    }
    if (event.type === 'tool/result' && isRecord(data) && isRecord(data.message) && typeof data.message.callId === 'string') {
      const content = Array.isArray(data.message.content) ? data.message.content : []
      const text = content
        .filter((part): part is Record<string, unknown> => isRecord(part) && part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text as string)
        .join('\n')
      if (text.trim() === '') continue
      try {
        const value: unknown = JSON.parse(text)
        if (!isRecord(value) || !Array.isArray(value.answers)) continue
        const map = new Map<string, { selected: string[], custom: string | null }>()
        for (const answer of value.answers) {
          if (!isRecord(answer) || typeof answer.id !== 'string') continue
          const selected = Array.isArray(answer.selected)
            ? answer.selected.filter((label): label is string => typeof label === 'string' && label !== '').slice(0, MAX_CLARIFY_SELECTED).map((label) => label.slice(0, 512))
            : []
          const custom = typeof answer.custom === 'string' && answer.custom !== '' ? answer.custom.slice(0, 2000) : null
          map.set(answer.id, { selected, custom })
        }
        answers.set(data.message.callId, map)
      } catch {
        // An unparsable result is a missing answer, not an invented one.
      }
    }
  }
  const views: RunClarificationView[] = []
  let emitted = 0
  for (const [callId, questions] of asks) {
    if (emitted >= MAX_CLARIFY_CALLS) break
    emitted += 1
    const recorded = answers.get(callId)
    for (const question of questions) {
      if (views.length >= MAX_CLARIFY_TOTAL) break
      const answer = recorded?.get(question.id)
      views.push({
        question: question.question,
        selected: answer?.selected ?? [],
        custom: answer?.custom ?? null,
        answered: answer !== undefined,
      })
    }
  }
  return views
}

/** A12: fold one run window into read-only tool-audit rows.
 *
 * Facts and their limits:
 * - `tool/call` is the only record of the invocation; its `arguments` are NOT projected (write
 *   family carries whole file contents and main has no general redaction).
 * - `tool/result` proves the outcome: `isError === true` means failed. An approval rejection
 *   carries no error code — the denial sentence lives only in the result text.
 * - `approval/asked`/`approval/decided` are the durable pair; they join each other by the base's
 *   ask id and join a call by `asked.callId`. The relay's requestId is a different id domain and
 *   never appears in the log. A callId with more than one ask claims no outcome (same rule the
 *   approval receipt reconciler uses).
 * - `approval/asked.reason` is why the asker asked, never why the answer was no.
 */
function toolAuditOf(records: readonly unknown[]): { readonly rows: RunToolAuditEntry[], readonly dropped: number } {
  const calls = new Map<string, { name: string, seq: number, at: number | null, order: number }>()
  const results = new Map<string, { failed: boolean, text: string | null, at: number | null }>()
  const asks = new Map<string, { callId: string | null, reason: string | null }>()
  const decisions = new Map<string, { outcome: DecidedOutcome }>()
  let order = 0
  for (const record of records) {
    const event = eventOf(record)
    if (event === undefined) continue
    const data = event.data
    if (event.type === 'tool/call' && isRecord(data)
      && typeof data.callId === 'string' && data.callId !== ''
      && typeof data.name === 'string' && data.name !== '') {
      calls.set(data.callId, {
        name: data.name.slice(0, MAX_AUDIT_NAME),
        seq: typeof event.seq === 'number' && Number.isSafeInteger(event.seq) ? event.seq : 0,
        at: typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : null,
        order: order++,
      })
      continue
    }
    if (event.type === 'tool/result' && isRecord(data) && isRecord(data.message)) {
      const message = data.message
      const callId = typeof message.callId === 'string' ? message.callId
        : typeof message.toolCallId === 'string' ? message.toolCallId
          : isRecord(message.source) && typeof message.source.callId === 'string' ? message.source.callId : null
      if (callId === null || callId === '') continue
      const text = textOf(message.content)
      results.set(callId, {
        failed: message.isError === true,
        text: text === null ? null : sanitizeSellerOutputText(text).slice(0, MAX_AUDIT_FAILURE),
        at: typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : null,
      })
      continue
    }
    if (event.type === 'approval/asked' && isRecord(data) && typeof data.id === 'string' && data.id !== '') {
      asks.set(data.id, {
        callId: typeof data.callId === 'string' && data.callId !== '' ? data.callId : null,
        reason: typeof data.reason === 'string' && data.reason !== '' ? sanitizeSellerOutputText(data.reason).slice(0, MAX_AUDIT_REASON) : null,
      })
      continue
    }
    if (event.type === 'approval/decided' && isRecord(data) && typeof data.id === 'string') {
      const outcome = DECIDED_OUTCOMES.find((value) => value === data.outcome)
      if (outcome !== undefined) decisions.set(data.id, { outcome })
    }
  }
  const asksByCall = new Map<string, Array<{ id: string, reason: string | null }>>()
  for (const [id, ask] of asks) {
    if (ask.callId === null) continue
    const listed = asksByCall.get(ask.callId) ?? []
    listed.push({ id, reason: ask.reason })
    asksByCall.set(ask.callId, listed)
  }
  const ordered = [...calls.entries()].sort((left, right) =>
    left[1].seq !== right[1].seq ? left[1].seq - right[1].seq : left[1].order - right[1].order)
  const kept = ordered.slice(-MAX_AUDIT_ROWS)
  const rows = kept.map(([callId, call]): RunToolAuditEntry => {
    const result = results.get(callId)
    const matched = asksByCall.get(callId) ?? []
    const ambiguous = matched.length > 1
    const ask = matched.length === 1 ? matched[0]! : null
    const decided = ask === null ? undefined : decisions.get(ask.id)
    return {
      callId,
      name: call.name,
      seq: call.seq,
      at: call.at,
      state: result === undefined ? 'pending' : result.failed ? 'failed' : 'ok',
      resultAt: result?.at ?? null,
      failureText: result !== undefined && result.failed ? result.text : null,
      approvalAskedReason: ambiguous ? null : ask?.reason ?? null,
      approvalOutcome: ambiguous ? null : ask === null ? null : decided?.outcome ?? 'pending',
      approvalAmbiguous: ambiguous,
    }
  })
  return { rows, dropped: ordered.length - kept.length }
}

/** Fold one bounded page of durable events into run rows (chronological in, rows are reversed by callers). */export function runsOfRecords(records: readonly unknown[]): { readonly runs: RunAccumulator[], readonly earliestSeq: number | null } {
  const runs: RunAccumulator[] = []
  let open: RunAccumulator | null = null
  let earliestSeq: number | null = null
  for (const record of records) {
    const event = eventOf(record)
    if (event === undefined) continue
    const seq = typeof event.seq === 'number' && Number.isSafeInteger(event.seq) ? event.seq : null
    if (seq !== null && (earliestSeq === null || seq < earliestSeq)) earliestSeq = seq
    if (event.type === 'turn/start') {
      if (open !== null) runs.push(open)
      const data = event.data
      open = {
        runSeq: seq ?? -1,
        turn: isRecord(data) && typeof data.turn === 'number' ? data.turn : null,
        provider: null,
        model: null,
        endSeq: null,
        endReason: null,
        errorCode: null,
        errorMessage: null,
        messages: 0,
        firstUserText: null,
        retries: 0,
      }
      continue
    }
    if (open === null) continue
    if (event.type === 'request/header') {
      const data = event.data
      const header = isRecord(data) ? data.header : undefined
      const config = isRecord(header) ? header.config : undefined
      if (isRecord(config) && typeof config.provider === 'string' && typeof config.model === 'string') {
        open.provider = config.provider
        open.model = config.model
      }
      continue
    }
    if (event.type === 'turn/end') {
      const data = event.data
      open.endSeq = seq
      open.endReason = turnEndKind(data)
      // ADR-0377: the failed run carries its two readable scalars alongside the kind.
      const error = turnEndError(data)
      open.errorCode = error?.code ?? null
      open.errorMessage = error?.message ?? null
      runs.push(open)
      open = null
      continue
    }
    if (event.type === 'user/message' || event.type === 'assistant/message') open.messages += 1
    // ADR-0378: `llm/retry-started` is the same retry's second record — counting it too would
    // double the figure, so only `llm/retry` is folded (mirrors the live fold).
    if (event.type === 'llm/retry') open.retries += 1
    if (event.type === 'user/message' && open.firstUserText === null) {
      const message = humanUserMessageOf(event.data)
      const text = message === null ? null : textOf(message.content)
      if (text !== null) open.firstUserText = text
    }
  }
  if (open !== null) runs.push(open)
  return { runs, earliestSeq }
}

export interface SessionHistoryStore {
  readonly list: (input: { readonly matterRef: string, readonly beforeSeq?: number }) => Promise<SessionRunListOutcome>
  readonly detail: (input: { readonly matterRef: string, readonly runSeq: number }) => Promise<SessionRunDetailOutcome>
  readonly status: (matterRef: string) => SessionHistoryStatus
}

export function createSessionHistory(deps: SessionHistoryDeps): SessionHistoryStore {

  // Private chain state (A1b): the cut/ref are never rendered, and a continuation may only use the
  // exact cursor this store handed out last.
  let state: {
    matterRef: string
    sessionId: string
    runs: readonly SessionHistoryRunView[]
    hasMore: boolean
    nextBeforeSeq: number | null
    resolvedThroughSeq: number
    sourceRef: string
    detail: SessionRunDetailOutcome | null
    at: string
  } | null = null

  const viewOf = (run: RunAccumulator): SessionHistoryRunView => ({
    runSeq: run.runSeq,
    turn: run.turn,
    provider: run.provider,
    model: run.model,
    endSeq: run.endSeq,
    endReason: run.endReason,
    messages: run.messages,
  })

  return {
    async list(input) {
      const bindings = readSessionBindings({ bindingsFile: deps.bindingsFile })
      if (bindings.state === 'unreadable') return { state: 'refused', code: 'session-bindings-unreadable' }
      const sessionId = bindings.state === 'read' ? bindings.bindings[input.matterRef] : undefined
      if (sessionId === undefined) return { state: 'no-session' }
      // 纯历史接点：只有 session/page；绝不 follow/prompt/attachment（读历史不激活执行）。
      // A1b: a cursor is only honored when it is exactly the one this store handed out for the
      // same matter/session; anything else would silently skip runs.
      let source: { throughSeq: number, sourceRef: string } | undefined
      if (input.beforeSeq !== undefined) {
        if (state === null || state.matterRef !== input.matterRef || state.sessionId !== sessionId
          || state.nextBeforeSeq !== input.beforeSeq) {
          return { state: 'refused', code: 'history-cursor-stale' }
        }
        source = { throughSeq: state.resolvedThroughSeq, sourceRef: state.sourceRef }
      }
      const listed = await readRunList({ callBridge: deps.callBridge }, {
        sessionId,
        maxMessages: PAGE_MESSAGES,
        ...(source === undefined ? {} : { source }),
        ...(input.beforeSeq === undefined ? {} : { beforeSeq: input.beforeSeq }),
      })
      if (!listed.ok) return { state: 'refused', code: listed.code }
      const newestFirst: SessionHistoryRunView[] = []
      for (const window of listed.windows) {
        const run = runsOfRecords(window.events.map((event) => ({ type: 'event', event }))).runs[0]
        if (run !== undefined) newestFirst.push(viewOf(run))
      }
      state = {
        matterRef: input.matterRef,
        sessionId,
        runs: newestFirst,
        hasMore: listed.hasMore,
        nextBeforeSeq: listed.nextBeforeSeq,
        resolvedThroughSeq: listed.resolvedThroughSeq,
        sourceRef: listed.sourceRef,
        detail: state !== null && state.matterRef === input.matterRef ? state.detail : null,
        at: deps.now(),
      }
      return { state: 'read', runs: newestFirst, hasMore: state.hasMore, nextBeforeSeq: state.nextBeforeSeq }
    },

    async detail(input) {
      const bindings = readSessionBindings({ bindingsFile: deps.bindingsFile })
      if (bindings.state === 'unreadable') return { state: 'missing', runSeq: input.runSeq, code: 'session-bindings-unreadable' }
      const sessionId = bindings.state === 'read' ? bindings.bindings[input.matterRef] : undefined
      if (sessionId === undefined) return { state: 'no-session' }
      const missingOf = (code: string): SessionRunDetailOutcome => {
        const missing: SessionRunDetailOutcome = { state: 'missing', runSeq: input.runSeq, code }
        if (state !== null && state.matterRef === input.matterRef) state = { ...state, detail: missing }
        return missing
      }
      if (state === null || state.matterRef !== input.matterRef || state.sessionId !== sessionId) {
        return missingOf('history-run-not-in-page')
      }
      const index = state.runs.findIndex((run) => run.runSeq === input.runSeq)
      if (index < 0) return missingOf('history-run-not-in-page')
      // The next newer displayed run is the exclusive upper bound; the newest run ends at the cut+1.
      const upperBound = index > 0 ? state.runs[index - 1]!.runSeq : state.resolvedThroughSeq + 1
      const target = await readTargetRun({ callBridge: deps.callBridge }, {
        sessionId,
        maxMessages: PAGE_MESSAGES,
        targetRunSeq: input.runSeq,
        upperBound,
        source: { throughSeq: state.resolvedThroughSeq, sourceRef: state.sourceRef },
      })
      if (!target.ok) return missingOf(target.code)
      const inWindow = target.events.map((event) => ({ type: 'event', event }))
      const { runs } = runsOfRecords(inWindow)
      const run = runs.find((entry) => entry.runSeq === input.runSeq)
      if (run === undefined) return missingOf('history-run-not-in-page')
      let output: string | null = null
      const userTexts: string[] = []
      for (const record of inWindow) {
        const event = eventOf(record)
        if (event === undefined) continue
        const data = event.data
        const message = isRecord(data) ? data.message : undefined
        if (event.type === 'assistant/message') {
          const text = isRecord(message) ? textOf(message.content) : null
          if (text !== null) output = text
        }
        if (event.type === 'user/message' && userTexts.length < MAX_USER_LINES) {
          const userMessage = humanUserMessageOf(data)
          const text = userMessage === null ? null : textOf(userMessage.content)
          if (text !== null) userTexts.push(text.slice(0, MAX_USER_CHARS))
        }
      }
      const safeOutput = output === null ? null : sanitizeSellerOutputText(output)
      const audit = toolAuditOf(inWindow)
      const outcome: SessionRunDetailOutcome = {
        state: 'read',
        runSeq: run.runSeq,
        provider: run.provider,
        model: run.model,
        endSeq: run.endSeq,
        endReason: run.endReason,
        ...(run.errorCode === null || run.errorMessage === null
          ? {}
          : { error: { code: run.errorCode, message: sanitizeSellerOutputText(run.errorMessage) } }),
        ...(run.retries > 0 ? { retries: run.retries } : {}),
        outputPreview: safeOutput?.slice(0, MAX_OUTPUT_CHARS) ?? null,
        outputTruncated: safeOutput !== null && safeOutput.length > MAX_OUTPUT_CHARS,
        userTexts,
        clarifications: clarificationsOf(inWindow),
        toolAudit: audit.rows,
        toolAuditDropped: audit.dropped,
      }
      if (state !== null && state.matterRef === input.matterRef) state = { ...state, detail: outcome }
      return outcome
    },

    status(matterRef) {
      if (state === null || state.matterRef !== matterRef) {
        return { state: 'read', runs: [], hasMore: false, nextBeforeSeq: null, detail: null, at: null }
      }
      return { state: 'read', runs: state.runs, hasMore: state.hasMore, nextBeforeSeq: state.nextBeforeSeq, detail: state.detail, at: state.at }
    },
  }
}
