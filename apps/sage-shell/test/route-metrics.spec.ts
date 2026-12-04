import { describe, expect, it } from 'vitest'

import { aggregateRouteMetrics } from '../src/main/observability/route-metrics.js'
import type { RunTelemetryRecord } from '../src/main/observability/run-telemetry.js'

/** A17 step 2: buckets are per observed route; an unattributed row is counted as its own fact. */

const record = (over: Partial<RunTelemetryRecord> = {}): RunTelemetryRecord => ({
  schema: 'sage.run-telemetry.v1', at: '2026-11-18T00:00:00.000Z', matterRef: 'matter:1',
  sessionId: 's-1', route: 'deepseek/deepseek-chat', turnEndEdge: 'c1:completed', endKind: 'completed',
  errorCode: null,
  tokens: { uncachedInputTokens: 10, outputTokens: 5, cacheReadTokens: 3, cacheWriteTokens: 1 },
  context: null, ...over,
})

describe('route metrics aggregation (A17)', () => {
  it('sums one route and counts its failures', () => {
    const report = aggregateRouteMetrics([record(), record({ turnEndEdge: 'c2:error', endKind: 'error' })])
    expect(report.routes[0]).toMatchObject({ route: 'deepseek/deepseek-chat', turns: 2, failedTurns: 1, inputTokens: 20, outputTokens: 10, cacheReadTokens: 6, cacheWriteTokens: 2 })
  })

  it('keeps an unattributed row out of every bucket and reports it', () => {
    const report = aggregateRouteMetrics([record(), record({ route: null, turnEndEdge: 'c9:completed' })])
    expect(report.unattributedTurns).toBe(1)
    expect(report.routes.reduce((sum, bucket) => sum + bucket.turns, 0)).toBe(1)
  })

  it('counts a turn with no token projection as a turn, never as zero tokens', () => {
    const report = aggregateRouteMetrics([record({ tokens: null })])
    expect(report.routes[0]).toMatchObject({ turns: 1, turnsWithoutTokens: 1, inputTokens: 0 })
  })

  it('counts failure codes on failed turns and keeps them out of an all-completed route (ADR-0504)', () => {
    const report = aggregateRouteMetrics([
      record({ turnEndEdge: 'c1:error', endKind: 'error', errorCode: 'rate_limit' }),
      record({ turnEndEdge: 'c2:error', endKind: 'error', errorCode: 'rate_limit' }),
      record({ turnEndEdge: 'c3:error', endKind: 'error', errorCode: 'overloaded' }),
      record({ turnEndEdge: 'c4:completed' }),
    ])
    expect(report.routes[0]).toMatchObject({ failedTurns: 3, failuresByCode: [{ code: 'rate_limit', turns: 2 }, { code: 'overloaded', turns: 1 }], failureCodesOmitted: 0 })
  })

  it('caps the code list at five and names the omitted count instead of dropping it silently', () => {
    // One code repeats so the omitted count cannot pass by counting turns (9) instead of kinds (7).
    const codes = ['a', 'a', 'a', 'b', 'c', 'd', 'e', 'f', 'g']
    const report = aggregateRouteMetrics(codes.map((code, index) => record({ turnEndEdge: `c${String(index)}:error`, endKind: 'error', errorCode: `code-${code}` })))
    expect(report.routes[0]?.failuresByCode).toHaveLength(5)
    expect(report.routes[0]?.failureCodesOmitted).toBe(2)
    expect(report.routes[0]?.failureCodesOmitted).not.toBe(report.routes[0]?.turns - 5)
    // Equal counts order by code, so the same ledger always renders the same five.
    expect(report.routes[0]?.failuresByCode.map((entry) => entry.code)).toEqual(['code-a', 'code-b', 'code-c', 'code-d', 'code-e'])
  })

  it('breaks count ties by code even when the ledger first saw them in reverse order', () => {
    // Insertion order g..a: without the code tie-break the stable sort would keep g..c.
    const codes = ['g', 'f', 'e', 'd', 'c', 'b', 'a']
    const report = aggregateRouteMetrics(codes.map((code, index) => record({ turnEndEdge: `c${String(index)}:error`, endKind: 'error', errorCode: `code-${code}` })))
    expect(report.routes[0]?.failuresByCode.map((entry) => entry.code)).toEqual(['code-a', 'code-b', 'code-c', 'code-d', 'code-e'])
  })

  it('orders by turn count, then route id', () => {
    const report = aggregateRouteMetrics([
      record({ route: 'b/one' }),
      record({ route: 'a/two' }), record({ route: 'a/two', turnEndEdge: 'c2:completed' }),
    ])
    expect(report.routes.map((bucket) => bucket.route)).toEqual(['a/two', 'b/one'])
  })
})

describe('reading the ledger (A17)', () => {
  it('aggregates the file and counts pre-A17 rows as unattributed', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { readRouteMetrics } = await import('../src/main/observability/run-telemetry.js')
    const dir = mkdtempSync(join(tmpdir(), 'sage-route-read-'))
    try {
      mkdirSync(join(dir, 'telemetry'), { recursive: true })
      const legacy = { schema: 'sage.run-telemetry.v1', at: '2026-11-01T00:00:00.000Z', matterRef: 'm', sessionId: 's',
        turnEndEdge: 'c1:completed', endKind: 'completed', tokens: null, context: null }
      writeFileSync(join(dir, 'telemetry', 'runs.jsonl'), [
        JSON.stringify({ ...legacy, route: 'deepseek/deepseek-chat' }),
        JSON.stringify(legacy),
        '{"broken":',
      ].join('\n') + '\n', 'utf8')
      const read = readRouteMetrics(dir)
      expect(read.state).toBe('read')
      if (read.state !== 'read') return
      expect(read.report.routes.map((bucket) => bucket.route)).toEqual(['deepseek/deepseek-chat'])
      expect(read.report.unattributedTurns).toBe(1)
      // A row written before ADR-0504 carries no code; it reads as "none recorded", never rejected.
      expect(read.report.routes[0]).toMatchObject({ failuresByCode: [], failureCodesOmitted: 0 })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('answers an honest empty report when the ledger does not exist yet', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { readRouteMetrics } = await import('../src/main/observability/run-telemetry.js')
    const dir = mkdtempSync(join(tmpdir(), 'sage-route-read-'))
    try {
      expect(readRouteMetrics(dir)).toEqual({ state: 'read', report: { routes: [], unattributedTurns: 0 } })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
