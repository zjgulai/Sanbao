/** Run boundaries over merged page-chain events (A1b).
 *
 *  A run is `[turn/start seq, next turn/start seq)`; `turn/end` is evidence, never the boundary.
 *  A leading prefix that has no `turn/start` is an incomplete older run and is dropped — it must
 *  never be folded as if it began at the fetched edge. `runSeq` is the start event's seq;
 *  `data.turn` is metadata, not a cursor.
 */

import { readSessionPages, type SessionPageChainEvent, type SessionPageChainOutcome, type SessionPageChainDeps } from './session-page-chain.js'

export interface RunWindow {
  readonly runSeq: number
  readonly events: readonly SessionPageChainEvent[]
}

export interface DisplayedRuns {
  readonly windows: readonly RunWindow[]
  readonly nextBeforeSeq: number | null
  readonly hasMore: boolean
}

export interface RunListOutcome {
  readonly ok: true
  readonly windows: readonly RunWindow[]
  readonly nextBeforeSeq: number | null
  readonly hasMore: boolean
  readonly resolvedThroughSeq: number
  readonly sourceRef: string
  /** The complete merged events for a private target read; never rendered. */
  readonly events: readonly SessionPageChainEvent[]
}

export type RunListResult = RunListOutcome | Extract<SessionPageChainOutcome, { ok: false }>

function chronological<T extends { readonly seq: number }>(events: readonly T[]): readonly T[] {
  return [...events].sort((left, right) => left.seq - right.seq)
}

export function runWindows(events: readonly SessionPageChainEvent[]): readonly RunWindow[] {
  const ordered = chronological(events)
  const windows: RunWindow[] = []
  let current: { runSeq: number, events: SessionPageChainEvent[] } | null = null
  for (const event of ordered) {
    if (event.type === 'turn/start') {
      if (current !== null) windows.push({ runSeq: current.runSeq, events: current.events })
      current = { runSeq: event.seq, events: [event] }
      continue
    }
    // Anything before the first observed turn/start belongs to an incomplete older run.
    if (current !== null) current.events.push(event)
  }
  if (current !== null) windows.push({ runSeq: current.runSeq, events: current.events })
  return windows
}

export function displayRunWindows(windows: readonly RunWindow[], maxRuns: number): DisplayedRuns {
  const displayed = windows.slice(Math.max(0, windows.length - maxRuns)).reverse()
  return {
    windows: displayed,
    nextBeforeSeq: displayed.length === 0 ? null : displayed[displayed.length - 1]!.runSeq,
    hasMore: windows.length > maxRuns,
  }
}

export interface TargetRunOutcome {
  readonly ok: true
  readonly runSeq: number
  readonly events: readonly SessionPageChainEvent[]
}

export type TargetRunResult = TargetRunOutcome | { readonly ok: false; readonly code: string }

export interface TargetRunOptions {
  readonly sessionId: string
  readonly maxMessages: number
  /** The cached run start; `upperBound` is the next newer run start (or cut + 1). */
  readonly targetRunSeq: number
  readonly upperBound: number
  readonly source: { readonly throughSeq: number, readonly sourceRef: string }
}

/** Read exactly `[targetRunSeq, upperBound)` at one fixed source.
 *
 *  The chain starts at the cached upper bound and walks older pages until the target's
 *  `turn/start` is present. Anything newer than the target is retained during the walk, then the
 *  window is sliced exactly — a target split across pages is reconstructed, never truncated. */
export async function readTargetRun(
  deps: SessionPageChainDeps,
  options: TargetRunOptions,
): Promise<TargetRunResult> {
  if (!Number.isSafeInteger(options.targetRunSeq) || options.targetRunSeq < 0
    || !Number.isSafeInteger(options.upperBound) || options.upperBound <= options.targetRunSeq) {
    return { ok: false, code: 'run-window-target-invalid' }
  }
  const chain = await readSessionPages(deps, {
    sessionId: options.sessionId,
    maxMessages: options.maxMessages,
    source: options.source,
    beforeSeq: options.upperBound,
    satisfied: (events) => events.some((event) => event.type === 'turn/start' && event.seq === options.targetRunSeq),
  })
  if (!chain.ok) return chain
  const starts = chain.events.filter((event) => event.type === 'turn/start'
    && event.seq >= options.targetRunSeq && event.seq < options.upperBound)
  if (starts.length === 0) return { ok: false, code: 'run-window-target-missing' }
  if (starts.length > 1) return { ok: false, code: 'run-window-target-ambiguous' }
  if (starts[0]!.seq !== options.targetRunSeq) return { ok: false, code: 'run-window-target-ambiguous' }
  return {
    ok: true,
    runSeq: options.targetRunSeq,
    events: chain.events.filter((event) => event.seq >= options.targetRunSeq && event.seq < options.upperBound),
  }
}

export async function readRunList(
  deps: SessionPageChainDeps,
  options: {
    readonly sessionId: string
    readonly maxMessages: number
    readonly maxRuns?: number
    /** Continue an existing list at its own cut/ref; omitted means a new latest read. */
    readonly source?: { readonly throughSeq: number, readonly sourceRef: string }
    readonly beforeSeq?: number
  },
): Promise<RunListResult> {
  const maxRuns = options.maxRuns ?? 50
  const chain = await readSessionPages(deps, {
    sessionId: options.sessionId,
    maxMessages: options.maxMessages,
    ...(options.source === undefined ? {} : { source: options.source }),
    ...(options.beforeSeq === undefined ? {} : { beforeSeq: options.beforeSeq }),
    // One more start than displayed proves the oldest displayed run is bounded and an older run
    // exists; the chain stops as soon as that is known.
    satisfied: (events) => events.filter((event) => event.type === 'turn/start').length > maxRuns,
  })
  if (!chain.ok) return chain
  const displayed = displayRunWindows(runWindows(chain.events), maxRuns)
  return {
    ok: true,
    windows: displayed.windows,
    nextBeforeSeq: displayed.nextBeforeSeq,
    hasMore: displayed.hasMore || chain.hasMore,
    resolvedThroughSeq: chain.resolvedThroughSeq,
    sourceRef: chain.sourceRef,
    events: chain.events,
  }
}
