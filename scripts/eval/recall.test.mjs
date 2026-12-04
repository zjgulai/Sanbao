import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  computeRecallMetrics,
  runRecallEvaluation,
  scoreRecallCase,
} from './recall.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

test('NA-07 metric formulas: computes exact precision@5, recall@5, MRR, isolation leaks, and noise FP', () => {
  const rows = [
    scoreRecallCase(
      { id: 'c1', bucket: 'lexical-direct', query: 'q1', expectedKeys: ['a', 'b'], forbiddenKeys: [] },
      ['x', 'a', 'b', 'y', 'z'],
    ),
    scoreRecallCase(
      { id: 'c2', bucket: 'chinese-synonym', query: 'q2', expectedKeys: ['c'], forbiddenKeys: [] },
      ['d', 'e'],
    ),
    scoreRecallCase(
      { id: 'iso-ok', bucket: 'workspace-isolation', query: 'q3', expectedKeys: [], forbiddenKeys: ['secret'] },
      ['public'],
    ),
    scoreRecallCase(
      { id: 'noise-fp', bucket: 'noise', query: 'q4', expectedKeys: [], forbiddenKeys: [] },
      ['mem-noise'],
    ),
  ]
  const summary = computeRecallMetrics(rows)
  assert.equal(summary.positiveCases, 2)
  assert.equal(summary.precisionAt5, 0.2) // ((2/5) + 0) / 2
  assert.equal(summary.recallAt5, 0.5) // ((2/2) + 0) / 2
  assert.equal(summary.mrr, 0.25) // (0.5 + 0) / 2
  assert.deepEqual(summary.workspaceIsolation, { totalCases: 1, leaksDetected: 0, passed: true })
  assert.deepEqual(summary.noise, { totalCases: 1, falsePositives: 1, falsePositiveRate: 1 })
})

test('NA-07 curated dataset: evaluates 25 cases reproducibly with 0 workspace isolation leaks', async () => {
  const dataset = JSON.parse(readFileSync(resolve(repoRoot, 'docs/eval/recall-cases.v1.json'), 'utf8'))
  assert.equal(dataset.cases.length, 25)
  const r1 = await runRecallEvaluation(dataset)
  const r2 = await runRecallEvaluation(dataset)
  assert.deepEqual(r1.summary, r2.summary)
  assert.deepEqual(r1.cases, r2.cases)
  assert.equal(r1.summary.totalCases, 25)
  assert.equal(r1.summary.workspaceIsolation.totalCases, 5)
  assert.equal(r1.summary.workspaceIsolation.leaksDetected, 0)
  assert.equal(r1.summary.workspaceIsolation.passed, true)
  assert.ok(r1.limitations.length >= 3)
})
