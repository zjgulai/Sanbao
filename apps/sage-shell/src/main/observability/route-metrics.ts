/**
 * A17 (ADR-0493 D23): per-route aggregation over the run telemetry ledger.
 *
 * The route is the default model selection observed at send time (A17 step 1), not a model's
 * self-report. A record without a route is left out of every bucket — an unattributed turn must
 * not be counted under a guessed route, and the number of such turns is reported as its own fact.
 */
import type { RunTelemetryRecord } from './run-telemetry.js'

const MAX_FAILURE_CODES = 5

/** ADR-0504: one raw failure code and how many turns carried it. */
export interface RouteFailureCodeCount {
  readonly code: string
  readonly turns: number
}

export interface RouteMetrics {
  readonly route: string
  readonly turns: number
  /** Turns whose token projection was absent; they count as turns, never as zero tokens. */
  readonly turnsWithoutTokens: number
  readonly failedTurns: number
  readonly inputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number
  readonly cacheWriteTokens: number
  readonly firstAt: string
  readonly lastAt: string
  /** Raw `LlmFailure.code` counts, most frequent first, at most MAX_FAILURE_CODES entries.
   *  Only turns that ended `error` WITH a structured code appear here; `failedTurns` stays the
   *  broader fact and the two are never summed. */
  readonly failuresByCode: readonly RouteFailureCodeCount[]
  /** Distinct codes beyond the display cap — named, never silently dropped. */
  readonly failureCodesOmitted: number
}

export interface RouteMetricsReport {
  readonly routes: readonly RouteMetrics[]
  /** Rows the ledger holds without a route — reported, never folded into a route. */
  readonly unattributedTurns: number
}

export interface AgentPresetMetrics {
  readonly agentPreset: string
  readonly turns: number
  readonly turnsWithoutTokens: number
  readonly failedTurns: number
  readonly inputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number
  readonly cacheWriteTokens: number
  readonly firstAt: string
  readonly lastAt: string
  readonly failuresByCode: readonly RouteFailureCodeCount[]
  readonly failureCodesOmitted: number
}

export interface AgentPresetMetricsReport {
  readonly presets: readonly AgentPresetMetrics[]
  /** Rows the ledger holds without an agentPreset — reported, never guessed. */
  readonly unattributedTurns: number
}

interface TelemetryMetricsBucket {
  turns: number
  turnsWithoutTokens: number
  failedTurns: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  firstAt: string
  lastAt: string
  codes: Map<string, number>
}

function aggregateByKey(
  records: readonly RunTelemetryRecord[],
  keyOf: (record: RunTelemetryRecord) => string | null,
): {
  readonly entries: readonly (readonly [string, Omit<TelemetryMetricsBucket, 'codes'> & {
    readonly failuresByCode: readonly RouteFailureCodeCount[]
    readonly failureCodesOmitted: number
  }])[]
  readonly unattributedTurns: number
} {
  const buckets = new Map<string, TelemetryMetricsBucket>()
  let unattributedTurns = 0
  for (const record of records) {
    const key = keyOf(record)
    if (key === null) { unattributedTurns += 1; continue }
    const bucket = buckets.get(key) ?? {
      turns: 0, turnsWithoutTokens: 0, failedTurns: 0,
      inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0,
      firstAt: record.at, lastAt: record.at, codes: new Map<string, number>(),
    }
    bucket.turns += 1
    if (record.endKind !== 'completed') bucket.failedTurns += 1
    if (record.errorCode !== null) bucket.codes.set(record.errorCode, (bucket.codes.get(record.errorCode) ?? 0) + 1)
    const tokens = record.tokens
    if (tokens === null) bucket.turnsWithoutTokens += 1
    else {
      bucket.inputTokens += tokens.uncachedInputTokens
      bucket.outputTokens += tokens.outputTokens
      // Cache counters are nullable per turn; an absent one adds nothing to the sum.
      bucket.cacheReadTokens += tokens.cacheReadTokens ?? 0
      bucket.cacheWriteTokens += tokens.cacheWriteTokens ?? 0
    }
    if (record.at < bucket.firstAt) bucket.firstAt = record.at
    if (record.at > bucket.lastAt) bucket.lastAt = record.at
    buckets.set(key, bucket)
  }
  const entries = [...buckets.entries()]
    .map(([key, bucket]) => {
      const codes = [...bucket.codes.entries()]
        .map(([code, turns]) => ({ code, turns }))
        .sort((left, right) => right.turns - left.turns || left.code.localeCompare(right.code))
      const { codes: _codes, ...rest } = bucket
      return [key, {
        ...rest,
        failuresByCode: codes.slice(0, MAX_FAILURE_CODES),
        failureCodesOmitted: Math.max(0, codes.length - MAX_FAILURE_CODES),
      }] as const
    })
    .sort((left, right) => right[1].turns - left[1].turns || left[0].localeCompare(right[0]))
  return { entries, unattributedTurns }
}

export function aggregateRouteMetrics(records: readonly RunTelemetryRecord[]): RouteMetricsReport {
  const { entries, unattributedTurns } = aggregateByKey(records, (record) => record.route)
  return {
    routes: entries.map(([route, metrics]) => ({ route, ...metrics })),
    unattributedTurns,
  }
}

/** NA-01: per-preset aggregation over the same v1 ledger; null preset stays unattributed. */
export function aggregateAgentPresetMetrics(records: readonly RunTelemetryRecord[]): AgentPresetMetricsReport {
  const { entries, unattributedTurns } = aggregateByKey(records, (record) => record.agentPreset ?? null)
  return {
    presets: entries.map(([agentPreset, metrics]) => ({ agentPreset, ...metrics })),
    unattributedTurns,
  }
}
