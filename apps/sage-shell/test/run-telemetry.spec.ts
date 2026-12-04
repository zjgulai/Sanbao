/** ADR-0493 D13 (A02): run metrics from the host projections, recorded once per turn.
 *
 *  The projection parse is closed-world (a malformed block is null, never zero), the JSONL ledger
 *  writes exactly one row per turn-end edge, and the run monitor only turns `read` when a record
 *  actually carried tokens or a context breakdown.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import type { SessionChannelStatus } from '../src/appservice/contracts.js'
import { contextBreakdownOf, tokenUsageOf } from '../src/main/session/session-channel-fold.js'
import { shapeRunMonitor } from '../src/main/observability/run-monitor.js'
import { createRunTelemetry, readRouteMetrics } from '../src/main/observability/run-telemetry.js'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sage-telemetry-'))
  roots.push(root)
  return root
}

const writeRows = (filePath: string, rows: readonly string[]): void => writeFileSync(filePath, `${rows.join('\n')}\n`, 'utf8')

const projections = (values: Record<string, unknown>): unknown => ({ asOfSeq: 9, values })

function status(overrides: Partial<SessionChannelStatus>): SessionChannelStatus {
  return {
    state: 'read', sessionId: 'session:one', execution: 'idle', lastTurnEnd: 'completed',
    lastTurnEndEdge: '7:completed', transcript: [], reconciled: false, streamBroken: false,
    code: null, records: 4, unapplied: 0, paused: false, pending: [],
    contextUsage: { pressureTokens: 900, contextWindow: 64000 },
    tokenUsage: { uncachedInputTokens: 1200, outputTokens: 340, cacheReadTokens: 8000, cacheWriteTokens: 500 },
    contextBreakdown: { systemTokens: 300, toolsTokens: 200, messageTokens: 700 },
    ...overrides,
  } as unknown as SessionChannelStatus
}

describe('token and context projections (ADR-0493 D13)', () => {
  it('reads the tokenUsage and contextBreakdown projections from the nested snapshot block', () => {
    const block = projections({
      tokenUsage: { uncachedInputTokens: 1200, outputTokens: 340, cacheReadTokens: 8000, cacheWriteTokens: 500 },
      contextBreakdown: { systemTokens: 300, toolsTokens: 200, messageTokens: 700 },
    })
    expect(tokenUsageOf(block)).toEqual({ uncachedInputTokens: 1200, outputTokens: 340, cacheReadTokens: 8000, cacheWriteTokens: 500 })
    expect(contextBreakdownOf(block)).toEqual({ systemTokens: 300, toolsTokens: 200, messageTokens: 700 })
  })

  it('returns null for a missing or malformed projection — never zero', () => {
    expect(tokenUsageOf(undefined)).toBeNull()
    expect(tokenUsageOf(projections({}))).toBeNull()
    expect(tokenUsageOf(projections({ tokenUsage: { uncachedInputTokens: -1, outputTokens: 2 } }))).toBeNull()
    expect(contextBreakdownOf(projections({ contextBreakdown: { systemTokens: 1, toolsTokens: 2 } }))).toBeNull()
    expect(contextBreakdownOf(projections({ contextBreakdown: 'nope' }))).toBeNull()
  })
})

describe('run telemetry ledger (ADR-0493 D13)', () => {
  it('appends one row per new turn end and returns its facts', () => {
    const root = tempRoot()
    const telemetry = createRunTelemetry(root, { now: () => '2026-11-17T08:00:00.000Z' })
    const first = telemetry.factsFor('matter:one', status({}))
    expect(first).toEqual({
      tokens: { uncachedInputTokens: 1200, outputTokens: 340, cacheReadTokens: 8000, cacheWriteTokens: 500 },
      context: { systemTokens: 300, toolsTokens: 200, messageTokens: 700 },
      at: '2026-11-17T08:00:00.000Z',
    })
    // A repeated poll for the same turn writes nothing.
    expect(telemetry.factsFor('matter:one', status({}))).toEqual(first)
    // A new edge is a new row.
    telemetry.factsFor('matter:one', status({ lastTurnEndEdge: '8:error', lastTurnEnd: 'error' }))
    const lines = readFileSync(telemetry.filePath, 'utf8').trim().split('\n')
    expect(lines).toHaveLength(2)
    const rows = lines.map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(rows.map((row) => row.turnEndEdge)).toEqual(['7:completed', '8:error'])
    expect(rows[0]?.schema).toBe('sage.run-telemetry.v1')
    expect(rows[1]?.endKind).toBe('error')
  })

  it('records the failed turn\'s structured code and leaves a completed turn null (ADR-0504)', () => {
    const root = tempRoot()
    const telemetry = createRunTelemetry(root, { now: () => 'T' })
    telemetry.factsFor('matter:one', status({}))
    const failed = status({
      lastTurnEndEdge: '8:error', lastTurnEnd: 'error',
      modelSelection: { provider: 'deepseek', model: 'deepseek-chat' },
      reply: { text: null, endKind: 'error', failed: true, actions: [], error: { code: 'rate_limit', message: 'slow down' } },
    })
    telemetry.factsFor('matter:one', failed)
    const rows = readFileSync(telemetry.filePath, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(rows.map((row) => row.errorCode)).toEqual([null, 'rate_limit'])
    // The ledger row is the fact on re-read too: the consumer that parses the file keeps the code.
    const again = createRunTelemetry(root, { now: () => 'T2' })
    expect(again.factsFor('matter:one', failed)).toMatchObject({ tokens: { uncachedInputTokens: 1200 } })
    expect(readFileSync(again.filePath, 'utf8').trim().split('\n')).toHaveLength(2)
    const read = readRouteMetrics(root)
    expect(read.state).toBe('read')
    if (read.state === 'read') expect(read.report.routes[0]?.failuresByCode).toEqual([{ code: 'rate_limit', turns: 1 }])
  })

  it('leaves a failed turn without a structured error null, never the channel read code', () => {
    const root = tempRoot()
    const telemetry = createRunTelemetry(root, { now: () => 'T' })
    telemetry.factsFor('matter:one', status({
      lastTurnEndEdge: '9:error', lastTurnEnd: 'error', code: 'session-log-unreadable',
      reply: { text: null, endKind: 'error', failed: true, actions: [] },
    }))
    const rows = readFileSync(telemetry.filePath, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(rows[0]?.errorCode).toBeNull()
  })

  it('skips a ledger row whose code is not a non-empty string, keeping the other rows', () => {
    const root = tempRoot()
    const telemetry = createRunTelemetry(root, { now: () => 'T' })
    telemetry.factsFor('matter:one', status({
      lastTurnEndEdge: '1:error', lastTurnEnd: 'error',
      modelSelection: { provider: 'deepseek', model: 'deepseek-chat' },
    }))
    const good = readFileSync(telemetry.filePath, 'utf8').trim()
    // A malformed row on its own route: if it were kept, a second route would appear.
    const bad = (errorCode: unknown) => JSON.stringify({
      schema: 'sage.run-telemetry.v1', at: 'T2', matterRef: 'matter:two', sessionId: 's-2', route: 'evil/route',
      turnEndEdge: '2:error', endKind: 'error', errorCode, tokens: null, context: null,
    })
    writeRows(telemetry.filePath, [good, bad(42), bad('')])
    const read = readRouteMetrics(root)
    expect(read.state).toBe('read')
    if (read.state !== 'read') return
    // The malformed rows are gone; only the valid turn is counted, on its own route.
    expect(read.report.routes.map((bucket) => bucket.route)).toEqual(['deepseek/deepseek-chat'])
    expect(read.report.routes[0]?.turns).toBe(1)
  })

  it('writes no row and returns no facts when the projection carried nothing', () => {
    const root = tempRoot()
    const telemetry = createRunTelemetry(root)
    expect(telemetry.factsFor('matter:one', status({ tokenUsage: null, contextBreakdown: null }))).toBeUndefined()
    expect(telemetry.factsFor('matter:one', status({ state: 'unavailable' }))).toBeUndefined()
    // A turn with no numbers is still a durable turn fact.
    expect(readFileSync(telemetry.filePath, 'utf8').trim().split('\n')).toHaveLength(1)
  })
})

describe('run monitor reads the recorded facts (ADR-0493 D13)', () => {
  it('turns consumed/context to read only when facts exist', () => {
    const facts = {
      tokens: { uncachedInputTokens: 1200, outputTokens: 340, cacheReadTokens: 8000, cacheWriteTokens: 500 },
      context: { systemTokens: 300, toolsTokens: 200, messageTokens: 700 },
      at: '2026-11-17T08:00:00.000Z',
    }
    const monitor = shapeRunMonitor('matter:one', status({}), facts)
    expect(monitor.budget.consumed).toMatchObject({ state: 'read', at: facts.at, tokens: facts.tokens })
    expect(monitor.context).toMatchObject({
      state: 'read',
      breakdown: facts.context,
      pressure: { pressureTokens: 900, contextWindow: 64000 },
      compaction: 'unknown',
    })
    // Reserved and billed stay unknown: an estimate is not a bill.
    expect(monitor.budget.reserved.state).toBe('unknown')
    expect(monitor.budget.billed.state).toBe('unknown')
  })

  it('keeps both axes unknown when no facts were recorded', () => {
    const monitor = shapeRunMonitor('matter:one', status({}))
    expect(monitor.budget.consumed).toEqual({ state: 'unknown', reason: 'usage-provider-unavailable' })
    expect(monitor.context).toEqual({ state: 'unknown', reason: 'context-usage-unavailable', compaction: 'unknown' })
  })
})
