/** Ticket 042 (US-200~202): the model-queue verdict — queued / retrying / ready, from service facts.
 *
 * The rules the ticket names:
 *
 * - **The three states come from service facts and never mix with the error three-state**
 *   (US-200): the facts are the durable retry records the base itself writes — `llm/retry`
 *   (a provider-routed retry scheduled after a failed attempt: attempt/maxRetries, `delayMs`,
 *   provider, failure code) and `llm/retry-started` (the wait succeeded and the next attempt is
 *   about to start). This store folds exactly those records; it never invents a queue.
 * - **Readiness is never a UI timer** (US-201): no countdown, no server-surrogate clock — `delayMs`
 *   is displayed as the SERVICE's scheduled delay, and the verdict flips only when the log shows
 *   the transition (`llm/retry-started`, then progress in the turn).
 * - **A timeout is 结果未知, verify-only** (US-201): when an unmatched retry sits in a turn that
 *   already closed (or the facts stop being readable), the verdict is `unknown` with its reason —
 *   the surface offers only the re-read entry, never a retry, never a failure claim.
 * - **排队与重试不重复提交** (US-202): this store is a pure read — its only bridge call is the
 *   bounded page read; retries belong to the base's own policy and are never re-submitted here.
 */

import type { ModelQueueRetryView, ModelQueueStatus } from '../../appservice/contracts.js'
import { readSessionPages, type SessionPageChainEvent } from './session-page-chain.js'
import { runWindows } from './session-run-window.js'
import { readSessionBindings } from './session-bindings.js'
import { isRecord } from '../../base/record.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'

const PAGE_MESSAGES = 200
const MAX_RETRIES = 8
const MAX_PROVIDER = 64
const MAX_CODE = 64
const MAX_ID = 128

export interface ModelQueueDeps {
  readonly callBridge: BridgeCaller
  readonly bindingsFile: string
  readonly now: () => string
}

export interface ModelQueueStore {
  readonly read: (input: { readonly matterRef: string }) => Promise<ModelQueueStatus>
}

function bounded(value: unknown, max: number): string | null {
  return typeof value === 'string' && value !== '' && value === value.trim() && value.length <= max
    ? value
    : null
}

function intOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

/** `dsh-llm-retry` multiplies exponential backoff by symmetric float jitter (`1 - r + 2*r*random()`),
 *  so durable `llm/retry.data.delayMs` is a non-negative finite float on local backoff, not an integer. */
function delayMsOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null
}

interface RetryFact {
  retryId: string
  turn: number
  attempt: number
  maxAttempts: number | null
  delayMs: number
  provider: string
  failureCode: string
  started: boolean
}

/** Fold the window's durable records into retry facts + the open-turn boundary.
 *
 *  A1b: recovery is evidence from the retry's OWN run `[turn/start, next turn/start)`. A message
 *  in a later run proves nothing about an earlier retry, and `data.turn`, when both sides carry
 *  it, must agree. */
function foldWindow(records: readonly SessionPageChainEvent[]): { retries: RetryFact[]; turnOpen: boolean; recovered: boolean; superseded: boolean } {
  const byId = new Map<string, RetryFact>()
  const order: string[] = []
  const windows = runWindows(records)
  let lastRetrySeq = -1
  let lastRetryTurn: number | null = null
  // The newest turn anywhere in the window. A retry resolved in an EARLIER turn stops describing
  // the current state once this moves past it.
  let latestTurn: number | null = null
  for (const window of windows) {
    for (const event of window.events) {
      if (event.type !== 'llm/retry') continue
      const data = isRecord(event.data) ? event.data : null
      if (data === null) continue
      const retryId = bounded(data.retryId, MAX_ID)
      const turn = intOf(data.turn)
      const attempt = intOf(data.retry)
      const delayMs = delayMsOf(data.delayMs)
      const provider = bounded(data.provider, MAX_PROVIDER)
      const failure = isRecord(data.failure) ? data.failure : null
      const failureCode = failure !== null ? bounded(failure.code, MAX_CODE) : null
      if (retryId !== null && turn !== null && attempt !== null && delayMs !== null && provider !== null && failureCode !== null) {
        if (!byId.has(retryId)) order.push(retryId)
        byId.set(retryId, {
          retryId, turn, attempt,
          maxAttempts: intOf(data.maxRetries),
          delayMs, provider, failureCode,
          started: false,
        })
        lastRetrySeq = event.seq
        lastRetryTurn = turn
      }
    }
    for (const event of window.events) {
      if (event.type === 'turn/start') {
        const data = isRecord(event.data) ? event.data : null
        const turn = data === null ? null : intOf(data.turn)
        if (turn !== null && (latestTurn === null || turn > latestTurn)) latestTurn = turn
      }
      if (event.type !== 'llm/retry-started') continue
      const data = isRecord(event.data) ? event.data : null
      const retryId = data === null ? null : bounded(data.retryId, MAX_ID)
      const existing = retryId === null ? undefined : byId.get(retryId)
      if (existing !== undefined) existing.started = true
    }
  }
  const retries = order.slice(-MAX_RETRIES).map((id) => byId.get(id)!)
  const own = windows.find((window) => lastRetrySeq >= window.runSeq
    && window.events.some((event) => event.seq === lastRetrySeq))
  if (own === undefined) return { retries, turnOpen: false, recovered: false, superseded: false }
  const startSeq = own.events.find((event) => event.type === 'turn/start')?.seq ?? own.runSeq
  const turnOpen = !own.events.some((event) => event.type === 'turn/end' && event.seq > startSeq)
  const recovered = own.events.some((event) => {
    if (event.type !== 'assistant/message' || event.seq <= lastRetrySeq) return false
    const data = isRecord(event.data) ? event.data : null
    const turn = data === null ? null : intOf(data.turn)
    return turn === null || lastRetryTurn === null || turn === lastRetryTurn
  })
  const superseded = latestTurn !== null && lastRetryTurn !== null && latestTurn > lastRetryTurn
  return { retries, turnOpen, recovered, superseded }
}

export function createModelQueue(deps: ModelQueueDeps): ModelQueueStore {

  return {
    async read(input) {
      const bindings = readSessionBindings({ bindingsFile: deps.bindingsFile })
      if (bindings.state === 'unreadable') return { state: 'unavailable', verdict: 'idle', retries: [], verifyOnly: false, reason: 'session-bindings-unreadable', at: null }
      const sessionId = bindings.state === 'read' ? bindings.bindings[input.matterRef] : undefined
      const idle = (): ModelQueueStatus => ({ state: 'read', verdict: 'idle', retries: [], verifyOnly: false, reason: null, at: null })
      if (sessionId === undefined) return { state: 'no-session', verdict: 'idle', retries: [], verifyOnly: false, reason: null, at: null }
      // A1b: one fixed-source walk; a partial or drifting read never yields a verdict.
      const chain = await readSessionPages({ callBridge: deps.callBridge }, {
        sessionId, maxMessages: PAGE_MESSAGES,
      })
      if (!chain.ok) {
        const reason = chain.code === 'session-page-chain-unrecognised' ? 'model-queue-unrecognised' : chain.code
        return { state: 'unavailable', verdict: 'idle', retries: [], verifyOnly: false, reason, at: null }
      }
      const folded = foldWindow(chain.events)
      const retries: ModelQueueRetryView[] = folded.retries.map((retry) => ({
        retryId: retry.retryId,
        turn: retry.turn,
        attempt: retry.attempt,
        maxAttempts: retry.maxAttempts,
        delayMs: retry.delayMs,
        provider: retry.provider,
        failureCode: retry.failureCode,
        started: retry.started,
      }))
      if (retries.length === 0) return idle()
      const last = retries[retries.length - 1]!
      if (last.started && folded.recovered) {
        // The retry resolved inside its OWN turn. Once a later turn has begun, that resolution is
        // history, not the current state: reporting `ready` there left a stale "模型已就绪" card
        // sitting above a turn that never retried. The rows stay readable as history.
        if (folded.superseded) {
          return { state: 'read', verdict: 'idle', retries, verifyOnly: false, reason: null, at: null }
        }
        return { state: 'read', verdict: 'ready', retries, verifyOnly: false, reason: null, at: null }
      }
      if (last.started && folded.turnOpen) {
        return { state: 'read', verdict: 'retrying', retries, verifyOnly: false, reason: null, at: null }
      }
      if (!last.started && folded.turnOpen) {
        return { state: 'read', verdict: 'waiting', retries, verifyOnly: false, reason: null, at: null }
      }
      // Unresolved: the retry sat in a turn that closed (or restarted) without the log ever showing
      // recovery — 结果未知, verify only, never a failure claim and never a retry affordance.
      return { state: 'read', verdict: 'unknown', retries, verifyOnly: true, reason: 'model-queue-unresolved', at: null }
    },
  }
}
