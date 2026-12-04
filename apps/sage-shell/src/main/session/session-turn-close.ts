/** Main-owned closure of a session attempt (ADR-0293/0296/0347).
 *  A bounded page binds the turn end to the attempt's request and assistant text.
 *  A separate persisted-prefix check proves the end event is durable before closure. */
import { failAttempt, projectBusinessMatter, succeedAttempt } from '../../domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../../domain/business-matter-codec.js'
import type { SessionPromptAttemptStorePort } from './session-prompt-attempt-store.js'
import { sessionRequestIdForAttempt } from './session-prompt-dispatch.js'
import { isProbeEnabled, writeProbeStderr } from '../../base/probe-log.js'
import { isRecord } from '../../base/record.js'

/** The existing session/page bridge response for a bound matter's session. */
export interface SessionTurnPage {
  readonly sessionId: string
  readonly records: readonly unknown[]
  readonly hasMore: boolean
}

/** Only a proven append returns true. A false result leaves the observer cursor retryable. */
export type SessionTurnClose = (request: {
  readonly matterRef: string
  readonly endKind: string
  readonly edge: string
}) => Promise<boolean>

export interface SessionTurnCloseOptions {
  readonly attempts: SessionPromptAttemptStorePort
  readonly now: () => string
  /** Current-pin session/page over the main-owned matter → session binding; absence fails closed. */
  readonly readDurablePage?: (request: {
    readonly matterRef: string
    readonly throughSeq: number
    readonly beforeSeq?: number
    readonly maxMessages: number
  }) => Promise<SessionTurnPage | undefined>
  /** Physical session storage must contain this exact turn end before the domain event is appended. */
  readonly readPersistedTurnEnd?: (request: {
    readonly matterRef: string
    readonly sessionId: string
    readonly endSeq: number
    readonly endKind: string
  }) => Promise<boolean>
  /** Fires once per adjudicated close, only after the domain append is proven (`appended`,
   *  never `replayed`). Read-path observers (notification delivery) consume this; a throwing
   *  observer is swallowed so delivery can never break a proven close. */
  readonly onAdjudicated?: (event: {
    readonly matterRef: string
    readonly endKind: string
    readonly goal: string
    readonly attemptId: string
  }) => void
}

const MAX_PAGES = 8
const MAX_MESSAGES = 200
const SUCCESS_KINDS = new Set(['completed'])
const FAILURE_KINDS = new Set(['error', 'max-tokens', 'aborted', 'interrupted'])

function turnOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function eventOf(record: unknown): Readonly<Record<string, unknown>> | undefined {
  return isRecord(record) && record.type === 'event' && isRecord(record.event) ? record.event : undefined
}

/** The pin packs consecutive assistant deltas into one page record. They count for cursor
 * ordering, but never serve as a durable assistant/message or a request identity. */
function recordRange(record: unknown): {
  readonly firstSeq: number
  readonly lastSeq: number
  readonly event?: Readonly<Record<string, unknown>>
  readonly chunkTurn?: number
} | undefined {
  const event = eventOf(record)
  if (event !== undefined) {
    const seq = turnOf(event.seq)
    return seq === undefined ? undefined : { firstSeq: seq, lastSeq: seq, event }
  }
  if (!isRecord(record) || record.type !== 'chunks' || !isRecord(record.event)) return undefined
  const chunk = record.event
  if (chunk.type !== 'chunkrow/text-chunks' && chunk.type !== 'chunkrow/reasoning-chunks'
    && chunk.type !== 'chunkrow/tool-call-chunks') return undefined
  const firstSeq = turnOf(chunk.seq)
  const data = isRecord(chunk.data) ? chunk.data : undefined
  const chunkTurn = turnOf(data?.turn)
  const parts = chunk.type === 'chunkrow/tool-call-chunks' ? data?.args : data?.texts
  const gaps = data?.dt
  if (firstSeq === undefined || chunkTurn === undefined || !Array.isArray(parts)
    || parts.length === 0 || parts.length > 4096 || !parts.every((part) => typeof part === 'string')
    || !Array.isArray(gaps) || gaps.length !== parts.length - 1
    || !gaps.every((gap) => typeof gap === 'number' && Number.isSafeInteger(gap))) return undefined
  const lastSeq = firstSeq + parts.length - 1
  return Number.isSafeInteger(lastSeq) ? { firstSeq, lastSeq, chunkTurn } : undefined
}

function reasonOf(data: Readonly<Record<string, unknown>>): string | undefined {
  const reason = data.reason
  if (isRecord(reason) && typeof reason.kind === 'string') return reason.kind
  return typeof reason === 'string' ? reason : undefined
}

/** The page is bounded and complete before any reply is credited to the attempt. */
async function hasMatchingTurn(
  readPage: NonNullable<SessionTurnCloseOptions['readDurablePage']>,
  matterRef: string,
  endSeq: number,
  endKind: string,
  attemptId: string,
): Promise<string | undefined> {
  let turnOpen = false
  let sessionId: string | undefined
  let beforeSeq: number | undefined
  let upperSeq = endSeq + 1
  let turn: number | undefined
  let assistantSeq: number | undefined
  let requestSeq: number | undefined
  for (let index = 0; index < MAX_PAGES; index++) {
    const page = await readPage({ matterRef, throughSeq: endSeq, ...(beforeSeq === undefined ? {} : { beforeSeq }), maxMessages: MAX_MESSAGES })
    if (page === undefined || typeof page.sessionId !== 'string' || page.sessionId === ''
      || (sessionId !== undefined && sessionId !== page.sessionId)
      || !Array.isArray(page.records) || page.records.length > 4096 || typeof page.hasMore !== 'boolean') return undefined
    sessionId = page.sessionId
    const earliest = recordRange(page.records[0])
    if (page.hasMore && (earliest === undefined || (beforeSeq !== undefined && earliest.firstSeq >= beforeSeq)
      || earliest.firstSeq === 0)) return undefined
    for (let recordIndex = page.records.length - 1; recordIndex >= 0; recordIndex--) {
      const range = recordRange(page.records[recordIndex])
      if (range === undefined || range.lastSeq >= upperSeq || range.lastSeq > endSeq) return undefined
      upperSeq = range.firstSeq
      const event = range.event
      if (event === undefined) {
        if (turn === undefined || (!turnOpen && range.chunkTurn !== turn)) return undefined
        if (!turnOpen && assistantSeq === undefined) assistantSeq = range.lastSeq
        continue
      }
      const seq = range.firstSeq
      const data = isRecord(event.data) ? event.data : undefined
      if (turn === undefined) {
        if (seq !== endSeq || event.type !== 'turn/end' || data === undefined || reasonOf(data) !== endKind) return undefined
        turn = turnOf(data.turn)
        if (turn === undefined) return undefined
        continue
      }
      if (event.type === 'turn/start') {
        const sameTurn = data !== undefined && turnOf(data.turn) === turn
        if (!turnOpen && !sameTurn) return undefined
        if (turnOpen) continue
        turnOpen = true
        // ADR-0401 exposed a false premise here: this used to return as soon as the turn opened,
        // which assumed the turn's own user/message was always the one that created the attempt.
        // A mid-turn followup puts a DIFFERENT user/message inside the turn, so the attempt's real
        // request can sit before `turn/start` (observed: 83 events earlier on 2026-10-28). The end
        // edge, the turn identity, the durable assistant and the persisted end proof still all have
        // to match; only the search window widens to the whole durable log.
        if (requestSeq !== undefined && (endKind !== 'completed' || (assistantSeq !== undefined && assistantSeq > requestSeq))) {
          return sessionId
        }
        // Not settled by this turn's own records: keep scanning earlier pages for the attempt's
        // request. The scan is bounded by MAX_PAGES, and every page must still be contiguous.
        continue
      }
      if (event.type === 'assistant/message' && data !== undefined && turnOf(data.turn) === turn && data.interrupted !== true) {
        const message = isRecord(data.message) ? data.message : undefined
        if (message !== undefined && Array.isArray(message.content) && message.content.some((part: unknown) =>
          isRecord(part) && ((part.type === 'text' && typeof part.text === 'string' && part.text.trim() !== '') || part.type === 'tool_use' || part.type === 'tool-call'))) assistantSeq = seq
      }
      if (event.type === 'user/message' && data !== undefined) {
        const source = isRecord(data.source) ? data.source : undefined
        if (source?.kind === 'user' && source.rpcId === sessionRequestIdForAttempt(attemptId)) {
          requestSeq = seq
          // Reaching the attempt's own request is what settles the match once the turn already
          // opened (the mid-turn followup case): every other proof was established on the way in.
          if (turnOpen || FAILURE_KINDS.has(endKind)) {
            const duration = assistantSeq !== undefined && assistantSeq > requestSeq
            if (endKind !== 'completed' || duration) return sessionId
            return undefined
          }
        }
      }
    }
    if (!page.hasMore) return undefined
    beforeSeq = earliest!.firstSeq
  }
  return undefined
}

export function createSessionTurnClose(options: SessionTurnCloseOptions): SessionTurnClose {
  const debug = isProbeEnabled('SAGE_TURN_CLOSE_DEBUG')
    ? (matterRef: string, gate: string, detail: string) => {
      writeProbeStderr(`[turn-close] ${gate} matter=${matterRef} ${detail}`)
    }
    : () => undefined
  return async ({ matterRef, endKind, edge }) => {
    if (!SUCCESS_KINDS.has(endKind) && !FAILURE_KINDS.has(endKind)) { debug(matterRef, 'kind', endKind); return false }
    if (options.readDurablePage === undefined || options.readPersistedTurnEnd === undefined) { debug(matterRef, 'ports', 'missing'); return false }
    const suffix = `:${endKind}`
    if (!edge.endsWith(suffix)) { debug(matterRef, 'edge-suffix', edge); return false }
    const endSeq = turnOf(Number(edge.slice(0, -suffix.length)))
    if (endSeq === undefined || String(endSeq) !== edge.slice(0, -suffix.length)) { debug(matterRef, 'edge-seq', edge); return false }

    const readMatter = options.attempts.readMatter(matterRef)
    if (readMatter === undefined || 'denied' in readMatter) { debug(matterRef, 'matter-read', String(readMatter === undefined ? 'undefined' : 'denied')); return false }
    let attemptId: string | undefined
    let adjudicatedGoal: string | undefined
    let reviewRequired = false
    let edgeIsNew = false
    let baselineEdge: string | null | undefined
    try {
      const projection = projectBusinessMatter(readMatter.matter)
      adjudicatedGoal = projection.goal
      attemptId = projection.activeAttemptId
      const attempt = projection.attempts.find((item) => item.attemptId === attemptId)
      const baseline = attempt?.observedTurnEndEdge
      baselineEdge = baseline
      const baselineSeq = baseline === null || baseline === undefined ? -1 : Number(baseline.split(':', 1)[0])
      edgeIsNew = attempt !== undefined
        && baseline !== undefined
        && (baseline === null || (/^(0|[1-9][0-9]*):[^:]+$/u.test(baseline) && Number.isSafeInteger(baselineSeq)))
        && endSeq > baselineSeq
      const revision = projection.revisions.find((item) => item.revisionId === projection.currentRevisionId)
      reviewRequired = revision !== undefined && (attempt?.actionScopes ?? []).some((scope) =>
        revision.actionPolicies.some((policy) => policy.actionScope === scope && policy.requiresDecision === true))
    } catch (error) {
      debug(matterRef, 'projection', error instanceof Error ? error.message : String(error))
      return false
    }
    if (attemptId === undefined || !edgeIsNew) {
      debug(matterRef, 'attempt-edge', `attempt=${String(attemptId)} edge=${edge} baseline=${String(baselineEdge)}`)
      return false
    }
    if (SUCCESS_KINDS.has(endKind) && reviewRequired) { debug(matterRef, 'review-required', endKind); return false }

    try {
      const sessionId = await hasMatchingTurn(options.readDurablePage, matterRef, endSeq, endKind, attemptId)
      if (sessionId === undefined) { debug(matterRef, 'matching-turn', `endSeq=${endSeq} kind=${endKind} attempt=${attemptId}`); return false }
      // Crash-interrupted turns synthesize turn/end in memory (cold-read.ts:16) and never write it to disk.
      if (endKind !== 'interrupted') {
        if (!await options.readPersistedTurnEnd({ matterRef, sessionId, endSeq, endKind })) { debug(matterRef, 'persisted-end', `seq=${endSeq} kind=${endKind}`); return false }
      }
    } catch (error) {
      debug(matterRef, 'evidence-read', error instanceof Error ? error.message : String(error))
      return false
    }

    const occurredAt = options.now()
    let next
    try {
      next = SUCCESS_KINDS.has(endKind)
        ? succeedAttempt(readMatter.matter, {
            eventId: `attempt-succeeded:${attemptId}`,
            occurredAt,
            attemptId,
          })
        : failAttempt(readMatter.matter, {
            eventId: `attempt-failed:${attemptId}`,
            occurredAt,
            attemptId,
            source: 'runtime',
            reason: `回合终态：${endKind}`,
            impact: '本次回合未完成；同一事项的再次发送需先重新确认修订。',
          })
    } catch (error) {
      debug(matterRef, 'domain-transition', error instanceof Error ? error.message : String(error))
      return false
    }

    const events = encodeBusinessMatterEvents(next).slice(readMatter.matter.events.length).map((event) => ({
      matterId: event.matterId,
      eventId: event.eventId,
      eventType: event.eventType,
      eventSchemaVersion: event.eventSchemaVersion,
      occurredAt: event.occurredAt,
      payloadBytes: event.payloadBytes.slice(),
    }))
    if (events.length === 0) { debug(matterRef, 'no-events', attemptId); return false }

    try {
      const appended = options.attempts.appendRevision({
        matterId: matterRef,
        expectedVersion: { kind: 'exact', value: readMatter.version },
        appendId: `turn-close:${attemptId}:${endKind}`,
        events,
      })
      if (appended.kind !== 'appended' && appended.kind !== 'replayed') debug(matterRef, 'append', appended.kind)
      if (appended.kind === 'appended') {
        try {
          options.onAdjudicated?.({ matterRef, endKind, goal: adjudicatedGoal ?? '', attemptId })
        } catch { /* notification observers never break a proven close */ }
      }
      return appended.kind === 'appended' || appended.kind === 'replayed'
    } catch (error) {
      debug(matterRef, 'append-throw', error instanceof Error ? error.message : String(error))
      return false
    }
  }
}
