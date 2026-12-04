/** ADR-0493 D13 (A02): the per-matter run telemetry ledger.
 *
 *  One append-only JSONL line per completed turn, under `$SAGE_ROOT/telemetry/runs.jsonl` (dir
 *  0700, file 0600). It records what the host projection actually carried: token counts and the
 *  heuristic context composition. No reading is synthesized; a missing projection is written as
 *  null, never as zero.
 *
 *  Dedupe is by turn-end edge: the state poll may call `factsFor` many times for one turn, but a
 *  turn writes exactly one row.
 *
 *  shortcut: one file, no rotation index. At 8 MiB it is renamed aside (`runs-<epoch>.jsonl`) and
 *  a fresh file starts; when history search needs more than the newest file, upgrade to paged files.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

import type { SessionChannelStatus } from '../../appservice/contracts.js'
import type { RunTelemetryFacts } from './run-monitor.js'

import {
  aggregateAgentPresetMetrics,
  aggregateRouteMetrics,
  type AgentPresetMetricsReport,
  type RouteMetricsReport,
} from './route-metrics.js'
import { isRecord } from '../../base/record.js'

const SCHEMA = 'sage.run-telemetry.v1'
const MAX_BYTES = 8 * 1024 * 1024

export interface RunTelemetryRecord {
  readonly schema: typeof SCHEMA
  readonly at: string
  readonly matterRef: string
  readonly sessionId: string | null
  /** A17: the default model route when this turn ended; null when it was not observable. */
  readonly route: string | null
  /** NA-01: agentPreset from persisted session header (or caller fallback); null when unattributed. */
  readonly agentPreset: string | null
  readonly turnEndEdge: string
  readonly endKind: string | null
  /** ADR-0504: the failed turn's raw `LlmFailure.code` when the log carried a structured error.
   *  Null for every other ending (and for a failed turn whose reason had no structured error).
   *  This is NOT the channel read code (`SessionChannelStatus.code`). */
  readonly errorCode: string | null
  readonly tokens: NonNullable<SessionChannelStatus['tokenUsage']> | null
  readonly context: NonNullable<SessionChannelStatus['contextBreakdown']> | null
}

export interface RunTelemetry {
  /** NA-01: records one row per new turn end across UI, Playbook, Domain & Automation; idempotent per turnEndEdge. */
  readonly recordTurnEnd: (
    matterRef: string,
    status: SessionChannelStatus,
    meta?: { readonly agentPreset?: string | null },
  ) => RunTelemetryRecord | undefined
  /** Appends once per new turn end, then returns the facts run-monitor displays. */
  readonly factsFor: (matterRef: string, status: SessionChannelStatus) => RunTelemetryFacts | undefined
  readonly filePath: string
}

function normalizeAgentPreset(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function parseRecord(value: unknown): RunTelemetryRecord | undefined {
  if (!isRecord(value) || value.schema !== SCHEMA) return undefined
  if (typeof value.at !== 'string' || typeof value.matterRef !== 'string' || value.matterRef === '') return undefined
  if (typeof value.turnEndEdge !== 'string' || value.turnEndEdge === '') return undefined
  if (!(value.sessionId === null || typeof value.sessionId === 'string')) return undefined
  if (!(value.endKind === null || typeof value.endKind === 'string')) return undefined
  // A17: records written before the route field existed resolve to null, never to a default.
  const route = value.route === undefined ? null : value.route
  if (!(route === null || typeof route === 'string')) return undefined
  // NA-01: records written before agentPreset existed resolve to null; non-empty strings only.
  const agentPresetRaw = value.agentPreset === undefined ? null : value.agentPreset
  if (!(agentPresetRaw === null || (typeof agentPresetRaw === 'string' && agentPresetRaw.trim() !== ''))) return undefined
  const agentPreset = agentPresetRaw === null ? null : agentPresetRaw.trim()
  // ADR-0504: an old row has no code, which is null. An empty string is not a code either —
  // the base's LlmError refuses empty codes, so "" means a corrupted row, and the renderer
  // rejects it too; a malformed line is skipped like any other, never shown as a code.
  const errorCode = value.errorCode === undefined ? null : value.errorCode
  if (!(errorCode === null || (typeof errorCode === 'string' && errorCode !== ''))) return undefined
  return {
    schema: SCHEMA,
    at: value.at,
    matterRef: value.matterRef,
    sessionId: value.sessionId,
    route,
    agentPreset,
    turnEndEdge: value.turnEndEdge,
    endKind: value.endKind,
    errorCode,
    tokens: isRecord(value.tokens) || value.tokens === null ? value.tokens as RunTelemetryRecord['tokens'] : null,
    context: isRecord(value.context) || value.context === null ? value.context as RunTelemetryRecord['context'] : null,
  }
}

export function createRunTelemetry(root: string, deps: { readonly now?: () => string } = {}): RunTelemetry {
  const now = deps.now ?? (() => new Date().toISOString())
  const filePath = join(root, 'telemetry', 'runs.jsonl')
  const latest = new Map<string, RunTelemetryRecord>()

  const append = (record: RunTelemetryRecord): void => {
    try {
      mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
      if (existsSync(filePath) && statSync(filePath).size > MAX_BYTES) {
        renameSync(filePath, join(root, 'telemetry', `runs-${String(Date.now())}.jsonl`))
      }
      appendFileSync(filePath, `${JSON.stringify(record)}\n`, { mode: 0o600 })
    } catch {
      // Telemetry is an observation, not a product fact: a write failure must not break the run.
    }
  }

  const readLatest = (matterRef: string): RunTelemetryRecord | undefined => {
    if (!existsSync(filePath)) return undefined
    let text: string
    try {
      text = readFileSync(filePath, 'utf8')
    } catch {
      return undefined
    }
    const lines = text.split('\n')
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index]!.trim()
      if (line === '') continue
      let parsed: unknown
      try {
        parsed = JSON.parse(line)
      } catch {
        continue
      }
      const record = parseRecord(parsed)
      if (record !== undefined && record.matterRef === matterRef) return record
    }
    return undefined
  }

  const recordTurnEnd = (
    matterRef: string,
    status: SessionChannelStatus,
    meta?: { readonly agentPreset?: string | null },
  ): RunTelemetryRecord | undefined => {
    if (status.state !== 'read' || status.lastTurnEndEdge === null) return undefined
    let record = latest.get(matterRef) ?? readLatest(matterRef)
    if (record?.turnEndEdge !== status.lastTurnEndEdge) {
      record = {
        schema: SCHEMA,
        at: now(),
        matterRef,
        sessionId: status.sessionId,
        // A17: the session's own selection — not the deployment default, which per-session
        // routing would misattribute.
        route: status.modelSelection === undefined || status.modelSelection === null
          ? null
          : `${status.modelSelection.provider}/${status.modelSelection.model}`,
        // NA-01: persisted session header wins; caller fallback is secondary; null when unattributed.
        agentPreset: normalizeAgentPreset(status.agentPreset) ?? normalizeAgentPreset(meta?.agentPreset),
        turnEndEdge: status.lastTurnEndEdge,
        endKind: status.lastTurnEnd,
        // The last turn's failure code is already in scope at facts time; a status without a
        // reply (older fixtures, no-session reads) has none.
        errorCode: status.reply?.error?.code ?? null,
        tokens: status.tokenUsage ?? null,
        context: status.contextBreakdown ?? null,
      }
      append(record)
    }
    latest.set(matterRef, record)
    return record
  }

  return {
    filePath,
    recordTurnEnd,
    factsFor(matterRef, status) {
      const record = recordTurnEnd(matterRef, status)
      if (record === undefined) return undefined
      if (record.tokens === null && record.context === null) return undefined
      return { tokens: record.tokens, context: record.context, at: record.at }
    },
  }
}

export function totalTokensOf(
  tokens: NonNullable<SessionChannelStatus['tokenUsage']> | null | undefined,
): number | null {
  if (tokens == null) return null
  return tokens.uncachedInputTokens + tokens.outputTokens + (tokens.cacheReadTokens ?? 0) + (tokens.cacheWriteTokens ?? 0)
}

export function readTelemetryRecords(root: string): readonly RunTelemetryRecord[] | 'unavailable' {
  const filePath = join(root, 'telemetry', 'runs.jsonl')
  if (!existsSync(filePath)) return []
  let text: string
  try {
    text = readFileSync(filePath, 'utf8')
  } catch {
    return 'unavailable'
  }
  const records: RunTelemetryRecord[] = []
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    try {
      const parsed = parseRecord(JSON.parse(line))
      if (parsed !== undefined) records.push(parsed)
    } catch {
      // A truncated tail (a crash mid-append) is not a reason to discard every other row.
    }
  }
  return records
}

/** A17: the ledger, aggregated per route. A malformed line is skipped — one bad row must not
 *  zero the report — but a ledger that cannot be read at all answers `unavailable`, because
 *  "unreadable" and "no runs yet" are different facts. */
export type RouteMetricsRead =
  | { readonly state: 'read'; readonly report: RouteMetricsReport }
  | { readonly state: 'unavailable' }

export function readRouteMetrics(root: string): RouteMetricsRead {
  const records = readTelemetryRecords(root)
  if (records === 'unavailable') return { state: 'unavailable' }
  return { state: 'read', report: aggregateRouteMetrics(records) }
}

/** NA-01: per-preset aggregation over the same ledger, keeping unattributed rows separate. */
export type AgentPresetMetricsRead =
  | { readonly state: 'read'; readonly report: AgentPresetMetricsReport }
  | { readonly state: 'unavailable' }

export function readAgentPresetMetrics(root: string): AgentPresetMetricsRead {
  const records = readTelemetryRecords(root)
  if (records === 'unavailable') return { state: 'unavailable' }
  return { state: 'read', report: aggregateAgentPresetMetrics(records) }
}
