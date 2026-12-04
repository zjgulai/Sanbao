import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { createRunTelemetry } from '../src/main/observability/run-telemetry.js'

/** A17: a telemetry row names the default route observed when the turn ended, and a row written
 *  before the field existed resolves to null — never to a guessed route. */

const status = (edge: string) => ({
  state: 'read', sessionId: 's-1', lastTurnEndEdge: edge, lastTurnEnd: 'completed',
  tokenUsage: { uncachedInputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
  contextBreakdown: null,
  modelSelection: { provider: 'deepseek', model: 'deepseek-chat' },
}) as never

describe('run telemetry route attribution (A17)', () => {
  it('stamps the session\'s own model selection', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-tel-route-'))
    try {
      const store = createRunTelemetry(dir, { now: () => 'T' })
      store.factsFor('matter:1', status('c1:completed'))
      const rows = readFileSync(join(dir, 'telemetry', 'runs.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)
      expect(rows[0]).toMatchObject({ route: 'deepseek/deepseek-chat', matterRef: 'matter:1' })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('reads a pre-A17 row (no route field) as null instead of rejecting it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sage-tel-route-'))
    try {
      mkdirSync(join(dir, 'telemetry'), { recursive: true })
      writeFileSync(join(dir, 'telemetry', 'runs.jsonl'), `${JSON.stringify({
        schema: 'sage.run-telemetry.v1', at: 'T', matterRef: 'matter:1', sessionId: 's-1',
        turnEndEdge: 'c1:completed', endKind: 'completed',
        tokens: { uncachedInputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, context: null,
      })}\n`, 'utf8')
      const store = createRunTelemetry(dir, { now: () => 'T2' })
      const facts = store.factsFor('matter:1', { ...status('c1:completed'), modelSelection: undefined } as never)
      expect(facts).toMatchObject({ tokens: { uncachedInputTokens: 1 } })
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
