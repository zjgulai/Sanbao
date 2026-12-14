import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAutoGoldenEvalHarvester, GOLDEN_CANDIDATE_SCHEMA, redactGoldenCandidateText } from '../src/main/domain/auto-golden-eval-harvester.js'
import { DATA_FILES } from '../src/persistence/data-files.js'

const roots: string[] = []
function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sage-w5-eval-'))
  roots.push(root)
  return root
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('Wave 5 SAGE-W5-04 AutoGoldenEvalHarvester', () => {
  it('scrubs emails, phones, home paths and tokens before a rejection reason becomes a candidate', () => {
    const root = tempRoot()
    const now = () => '2026-12-14T12:00:00.000Z'
    const harvester = createAutoGoldenEvalHarvester({ root, now })
    const outcome = harvester.harvest({
      source: 'approval-rejected',
      matterRef: 'matter:pricing',
      requestId: 'req-1',
      toolName: 'store.price.update',
      reason: '不要按 buyer@example.com 的报价改价；电话 13800138000；日志在 /Users/pray/project/secret/orders.csv，Bearer abcdefghijklmnop',
      inputSummary: 'customer 12345678901 asked for discount',
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    const text = JSON.stringify(outcome.candidate)
    expect(text).not.toContain('buyer@example.com')
    expect(text).not.toContain('13800138000')
    expect(text).not.toContain('/Users/pray')
    expect(text).not.toContain('abcdefghijklmnop')
    expect(text).not.toContain('12345678901')
    expect(outcome.candidate.redacted).toBe(true)
    expect(outcome.candidate.humanTruth).toContain('[email]')
    expect(outcome.candidate.humanTruth).toContain('[digits]')
    expect(outcome.candidate.humanTruth).toContain('[home]')
    const stored = harvester.list()
    expect(Array.isArray(stored)).toBe(true)
    if (Array.isArray(stored)) expect(stored).toHaveLength(1)
  })

  it('refuses a rejection with no human reason and deduplicates repeated harvests', () => {
    const root = tempRoot()
    const harvester = createAutoGoldenEvalHarvester({ root })
    expect(harvester.harvest({ source: 'approval-rejected', matterRef: 'm:1', reason: '   ' }))
      .toEqual({ ok: false, code: 'human-truth-required' })
    const seed = {
      source: 'approval-rejected' as const, matterRef: 'm:1', requestId: 'r-1',
      toolName: 'store.price.update', reason: '价格错了，应按 39.90',
    }
    const first = harvester.harvest(seed)
    const second = harvester.harvest(seed)
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    if (!first.ok || !second.ok) return
    expect(second.deduplicated).toBe(true)
    expect(second.candidate.candidateId).toBe(first.candidate.candidateId)
    const stored = harvester.list()
    expect(Array.isArray(stored) && stored.length).toBe(1)
  })

  it('harvests a rollback-required recheck only with a positive baseline metric and finite drift', () => {
    const root = tempRoot()
    const harvester = createAutoGoldenEvalHarvester({ root, now: () => '2026-12-14T12:00:00.000Z' })
    expect(harvester.harvest({ source: 'rollback-required', matterRef: 'm:2', baselineMetric: null, driftPct: -25 }))
      .toEqual({ ok: false, code: 'baseline-metric-invalid' })
    expect(harvester.harvest({ source: 'rollback-required', matterRef: 'm:2', baselineMetric: { key: 'roas', value: 2.4 }, driftPct: Number.NaN }))
      .toEqual({ ok: false, code: 'drift-pct-invalid' })
    const ok = harvester.harvest({
      source: 'rollback-required', matterRef: 'm:2', requestId: 'plan-1', toolName: 'cybernetic-patrol',
      reason: '复核指标恶化达到20%；禁止自动回滚，需人工审批。',
      inputSummary: 'recheck:plan-1:action-1:14400000',
      baselineMetric: { key: 'roas', value: 2.4 }, driftPct: -25,
    })
    expect(ok.ok).toBe(true)
    if (!ok.ok) return
    expect(ok.candidate).toMatchObject({ source: 'rollback-required', baselineMetric: { key: 'roas', value: 2.4 }, driftPct: -25 })
  })

  it('reports an unreadable candidate file as unavailable instead of an empty list', () => {
    const root = tempRoot()
    const file = join(root, DATA_FILES.evalsGoldenCandidates)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, '{ this is not json')
    const harvester = createAutoGoldenEvalHarvester({ root })
    expect(harvester.list()).toBe('unavailable')
    expect(harvester.harvest({
      source: 'approval-rejected', matterRef: 'm:3', reason: '正确做法是先暂停广告',
    })).toEqual({ ok: false, code: 'candidate-store-unavailable' })
    expect(GOLDEN_CANDIDATE_SCHEMA).toBe('sage.eval.golden-candidates.v1')
    expect(redactGoldenCandidateText('a\u0007b')).toBe('a b')
  })
})
