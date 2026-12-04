/** A fixed-source, bounded page chain over the Sage-owned `session/page` seam (A1b).
 *
 *  The first request omits `throughSeq` (latest cut). Every continuation pins that cut and the
 *  opaque per-boot `sourceRef` while walking strictly older `beforeSeq` values. The chain refuses
 *  to draw a negative conclusion from an incomplete walk: budget exhaustion, no progress, source
 *  drift and conflicting duplicates are named refusals, never a partial result.
 */
import { isRecord } from '../../base/record.js'

const DEFAULT_MAX_PAGES = 8
const MAX_PAGE_RECORDS = 4096
const SOURCE_REF = /^[A-Za-z0-9_-]{43}$/u

export interface SessionPageChainEvent extends Record<string, unknown> {
  readonly seq: number
  readonly type: string
}

export type CallSessionPage = (endpoint: string, payload?: readonly unknown[]) => Promise<unknown>

export interface SessionPageChainDeps {
  readonly callBridge: CallSessionPage
}

export interface SessionPageChainOptions {
  readonly sessionId: string
  readonly maxMessages: number
  readonly maxPages?: number
  /** Open at a cut/ref the caller already holds (a target window); omitted means latest. */
  readonly source?: { readonly throughSeq: number; readonly sourceRef: string }
  /** Exclusive upper bound for the first page (a target window); omitted means the cut. */
  readonly beforeSeq?: number
  /** Stop once the merged events satisfy the caller's own need; the answer keeps `hasMore=true`. */
  readonly satisfied?: (events: readonly SessionPageChainEvent[]) => boolean
}

export type SessionPageChainOutcome =
  | {
      readonly ok: true
      readonly events: readonly SessionPageChainEvent[]
      readonly resolvedThroughSeq: number
      readonly sourceRef: string
      readonly hasMore: boolean
    }
  | { readonly ok: false; readonly code: string }

function isSeq(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0)
}

interface PageFacts {
  readonly events: readonly SessionPageChainEvent[]
  readonly hasMore: boolean
  readonly resolvedThroughSeq: number
  readonly sourceRef: string
}

function readPage(answer: unknown): PageFacts | string {
  const record = isRecord(answer) ? answer : null
  if (record === null || record.ok !== true) {
    const code = record !== null && record.ok === false && typeof record.code === 'string'
      ? record.code : 'session-page-chain-unrecognised'
    return code
  }
  const result = record.result
  if (!isRecord(result) || !Array.isArray(result.records) || typeof result.hasMore !== 'boolean'
    || typeof result.resolvedThroughSeq !== 'number' || !Number.isSafeInteger(result.resolvedThroughSeq)
    || result.resolvedThroughSeq < -1
    || typeof result.sourceRef !== 'string' || !SOURCE_REF.test(result.sourceRef)) {
    return 'session-page-chain-unrecognised'
  }
  if (result.records.length > MAX_PAGE_RECORDS) return 'session-page-chain-page-too-large'
  const events: SessionPageChainEvent[] = []
  let previous = -1
  for (const entry of result.records) {
    if (!isRecord(entry) || entry.type !== 'event' || !isRecord(entry.event)) return 'session-page-chain-unrecognised'
    const event = entry.event
    if (!isSeq(event.seq) || typeof event.type !== 'string' || event.type === '' || !isRecord(event.data)) {
      return 'session-page-chain-unrecognised'
    }
    if (event.seq <= previous) return 'session-page-chain-not-ascending'
    previous = event.seq
    events.push(event as SessionPageChainEvent)
  }
  return {
    events,
    hasMore: result.hasMore,
    resolvedThroughSeq: result.resolvedThroughSeq,
    sourceRef: result.sourceRef,
  }
}

export async function readSessionPages(
  deps: SessionPageChainDeps,
  options: SessionPageChainOptions,
): Promise<SessionPageChainOutcome> {
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES
  const merged = new Map<number, SessionPageChainEvent>()
  let sourceRef: string | null = options.source?.sourceRef ?? null
  let resolvedThroughSeq = options.source?.throughSeq ?? -1
  let beforeSeq: number | undefined = options.beforeSeq

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const payload: Record<string, unknown> = pageIndex === 0 && options.source === undefined
      ? { sessionId: options.sessionId, maxMessages: options.maxMessages }
      : {
          sessionId: options.sessionId,
          throughSeq: resolvedThroughSeq,
          expectedSourceRef: sourceRef,
          beforeSeq,
          maxMessages: options.maxMessages,
        }
    // A fixed-source first page without an upper bound would repeat the open page; refuse here
    // instead of issuing a request that cannot progress.
    if (payload.beforeSeq === undefined && pageIndex === 0 && options.source !== undefined) {
      return { ok: false, code: 'session-page-chain-no-progress' }
    }
    let answer: unknown
    try {
      answer = await deps.callBridge('session/page', [payload])
    } catch (error) {
      return { ok: false, code: isRecord(error) && typeof error.code === 'string' ? error.code : 'bridge-host-not-ready' }
    }
    const facts = readPage(answer)
    if (typeof facts === 'string') return { ok: false, code: facts }
    if (pageIndex === 0) {
      if (options.source !== undefined
        && (facts.sourceRef !== options.source.sourceRef || facts.resolvedThroughSeq !== options.source.throughSeq)) {
        return { ok: false, code: 'session-page-chain-source-drift' }
      }
      sourceRef = facts.sourceRef
      resolvedThroughSeq = facts.resolvedThroughSeq
    } else if (facts.sourceRef !== sourceRef || facts.resolvedThroughSeq !== resolvedThroughSeq) {
      return { ok: false, code: 'session-page-chain-source-drift' }
    }
    for (const event of facts.events) {
      const seen = merged.get(event.seq)
      if (seen !== undefined) {
        if (JSON.stringify(seen) !== JSON.stringify(event)) return { ok: false, code: 'session-page-chain-duplicate-conflict' }
      } else merged.set(event.seq, event)
    }
    const ordered = [...merged.values()].sort((left, right) => left.seq - right.seq)
    if (!facts.hasMore) {
      return { ok: true, events: ordered, resolvedThroughSeq, sourceRef: sourceRef!, hasMore: false }
    }
    if (options.satisfied?.(ordered) === true) {
      return { ok: true, events: ordered, resolvedThroughSeq, sourceRef: sourceRef!, hasMore: true }
    }
    const firstSeq = facts.events[0]?.seq
    // A page that cannot move the cursor older would loop forever on the same window.
    if (firstSeq === undefined) return { ok: false, code: 'session-page-chain-no-progress' }
    if (firstSeq === 0) return { ok: false, code: 'session-page-chain-start-reached' }
    if (beforeSeq !== undefined && firstSeq >= beforeSeq) return { ok: false, code: 'session-page-chain-no-progress' }
    beforeSeq = firstSeq
    if (pageIndex === maxPages - 1) return { ok: false, code: 'session-page-chain-budget' }
  }
  return { ok: false, code: 'session-page-chain-budget' }
}
