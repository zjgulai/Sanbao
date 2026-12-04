#!/usr/bin/env node
/**
 * NA-07: Deterministic local recall evaluation runner (ADR-0586 / ADR-0585 family).
 *
 * Evaluates `recallMemory` (SQLite FTS5 CJK-bigram + ASCII lexical baseline) against
 * curated datasets such as `docs/eval/recall-cases.v1.json`.
 *
 * Metrics reported over positive cases (`expectedKeys.length > 0`):
 *   - precisionAt5: mean(|hits[:5] ∩ expected| / 5)
 *   - recallAt5:    mean(|hits[:5] ∩ expected| / |expected|)
 *   - mrr:          mean(1 / firstRelevantRank), 0 when no expected key enters top 5
 * Plus workspace-isolation leak count (must be 0) and noise false-positive rate.
 *
 * Exit codes:
 *   0 = evaluation completed with 0 workspace isolation leaks
 *   1 = workspace isolation leak detected
 *   2 = invalid usage or missing build artifacts
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const DEFAULT_CASES = 'docs/eval/recall-cases.v1.json'
const TOP_K = 5

export const RECALL_EVAL_LIMITATIONS = [
  'Small hand-authored evaluation set (25 cases) over a synthetic cross-border e-commerce corpus.',
  'Measures the SQLite FTS5 CJK-bigram + ASCII lexical recall baseline without embedding vectors.',
  'High precision@5 / recall@5 on this corpus is a sanity baseline, not a substitute for production user query logs.',
  'Chinese synonyms that share few 2-character bigrams with stored memories/cards are expected to degrade until G06 is justified.',
]

function parseArgs(argv) {
  const options = {
    cases: resolve(repoRoot, DEFAULT_CASES),
    out: undefined,
    writeBaseline: undefined,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i]
    if (!flag.startsWith('--')) throw new Error(`unknown argument: ${flag}`)
    const val = argv[++i]
    if (val === undefined || val.startsWith('--')) throw new Error(`${flag} requires a value`)
    if (flag === '--cases') options.cases = resolve(repoRoot, val)
    else if (flag === '--out') options.out = resolve(repoRoot, val)
    else if (flag === '--write-baseline') options.writeBaseline = resolve(repoRoot, val)
    else throw new Error(`unknown argument: ${flag}`)
  }
  return options
}

function round4(value) {
  return Math.round(value * 10_000) / 10_000
}

export function scoreRecallCase(testCase, retrievedKeys, k = TOP_K) {
  const topK = retrievedKeys.slice(0, k)
  const expectedSet = new Set(testCase.expectedKeys ?? [])
  const forbiddenSet = new Set(testCase.forbiddenKeys ?? [])
  const matchedKeys = topK.filter((key) => expectedSet.has(key))
  const leakedKeys = topK.filter((key) => forbiddenSet.has(key))
  const firstHitIndex = topK.findIndex((key) => expectedSet.has(key))
  const reciprocalRank = firstHitIndex === -1 ? 0 : 1 / (firstHitIndex + 1)
  const precisionAt5 = expectedSet.size > 0 ? matchedKeys.length / k : null
  const recallAt5 = expectedSet.size > 0 ? matchedKeys.length / expectedSet.size : null
  return {
    id: testCase.id,
    bucket: testCase.bucket,
    query: testCase.query,
    activeWorkspaceRef: testCase.activeWorkspaceRef ?? null,
    expectedKeys: [...expectedSet],
    retrievedKeys: topK,
    matchedKeys,
    leakedKeys,
    precisionAt5: precisionAt5 === null ? null : round4(precisionAt5),
    recallAt5: recallAt5 === null ? null : round4(recallAt5),
    reciprocalRank: round4(reciprocalRank),
  }
}

export function computeRecallMetrics(caseResults) {
  const positives = caseResults.filter((row) => row.expectedKeys.length > 0)
  const isolation = caseResults.filter((row) => row.bucket === 'workspace-isolation')
  const noise = caseResults.filter((row) => row.bucket === 'noise')

  const mean = (nums) => (nums.length === 0 ? 0 : round4(nums.reduce((a, b) => a + b, 0) / nums.length))
  const byBucket = {}
  for (const row of caseResults) {
    byBucket[row.bucket] ??= []
    byBucket[row.bucket].push(row)
  }
  const bucketSummary = {}
  for (const [bucket, rows] of Object.entries(byBucket)) {
    const pos = rows.filter((r) => r.expectedKeys.length > 0)
    bucketSummary[bucket] = {
      count: rows.length,
      ...(pos.length > 0
        ? {
            precisionAt5: mean(pos.map((r) => r.precisionAt5)),
            recallAt5: mean(pos.map((r) => r.recallAt5)),
            mrr: mean(pos.map((r) => r.reciprocalRank)),
          }
        : {}),
      ...(bucket === 'workspace-isolation'
        ? { leaksDetected: rows.reduce((sum, r) => sum + r.leakedKeys.length, 0) }
        : {}),
      ...(bucket === 'noise'
        ? { falsePositives: rows.filter((r) => r.retrievedKeys.length > 0).length }
        : {}),
    }
  }

  const workspaceIsolationLeaks = isolation.reduce((sum, row) => sum + row.leakedKeys.length, 0)
  const noiseFalsePositives = noise.filter((row) => row.retrievedKeys.length > 0).length

  return {
    totalCases: caseResults.length,
    positiveCases: positives.length,
    topK: TOP_K,
    precisionAt5: mean(positives.map((r) => r.precisionAt5)),
    recallAt5: mean(positives.map((r) => r.recallAt5)),
    mrr: mean(positives.map((r) => r.reciprocalRank)),
    workspaceIsolation: {
      totalCases: isolation.length,
      leaksDetected: workspaceIsolationLeaks,
      passed: workspaceIsolationLeaks === 0,
    },
    noise: {
      totalCases: noise.length,
      falsePositives: noiseFalsePositives,
      falsePositiveRate: noise.length === 0 ? 0 : round4(noiseFalsePositives / noise.length),
    },
    buckets: bucketSummary,
  }
}

async function loadRecallModules() {
  const recallUrl = pathToFileURL(resolve(repoRoot, 'apps/sage-shell/lib/main/memory/memory-recall.js')).href
  const memStoreUrl = pathToFileURL(resolve(repoRoot, 'apps/sage-shell/lib/main/memory/memory-store.js')).href
  const kbStoreUrl = pathToFileURL(resolve(repoRoot, 'apps/sage-shell/lib/main/knowledge/knowledge-store.js')).href
  if (!existsSync(fileURLToPath(recallUrl))) {
    throw new Error('missing compiled apps/sage-shell/lib/main/memory/memory-recall.js — run `pnpm -C apps/sage-shell run build` first')
  }
  const [recallMod, memStoreMod, kbStoreMod] = await Promise.all([
    import(recallUrl),
    import(memStoreUrl),
    import(kbStoreUrl),
  ])
  return {
    recallMemory: recallMod.recallMemory,
    mutateMemoryStore: memStoreMod.mutateMemoryStore,
    createKnowledgeBase: kbStoreMod.createKnowledgeBase,
    appendKnowledgeEntry: kbStoreMod.appendKnowledgeEntry,
  }
}

export async function runRecallEvaluation(dataset) {
  const mods = await loadRecallModules()
  const workRoot = mkdtempSync(join(tmpdir(), 'sage-recall-eval-'))
  try {
    const refToKey = new Map()
    for (const item of dataset.corpus?.memories ?? []) {
      const saved = mods.mutateMemoryStore(workRoot, {
        kind: 'item-create',
        category: item.category,
        content: item.content,
      })
      if (saved.state !== 'saved') throw new Error(`failed to seed memory ${item.key}: ${saved.state}`)
      refToKey.set(saved.id, item.key)
    }
    for (const kb of dataset.corpus?.knowledgeBases ?? []) {
      const created = mods.createKnowledgeBase(workRoot, {
        kind: 'base-create',
        name: kb.name,
        scope: kb.scope,
        workspaceRefs: kb.workspaceRefs ?? [],
      })
      if (created.state !== 'saved') throw new Error(`failed to seed knowledge base ${kb.key}: ${created.state}`)
      for (const entry of kb.entries ?? []) {
        const added = mods.appendKnowledgeEntry(workRoot, {
          baseId: created.baseId,
          title: entry.title,
          content: entry.content,
        })
        if (added.state !== 'saved') throw new Error(`failed to seed knowledge entry ${entry.key}: ${added.state}`)
        refToKey.set(added.entry.entryId, entry.key)
      }
    }

    const caseResults = []
    for (const testCase of dataset.cases ?? []) {
      const read = mods.recallMemory(workRoot, testCase.query, TOP_K, {
        activeWorkspaceRef: testCase.activeWorkspaceRef ?? null,
        skipCitationIncrement: true,
      })
      if (read.state !== 'ok') throw new Error(`recall failed for case ${testCase.id}: ${read.state}`)
      const retrievedKeys = read.hits.map((hit) => refToKey.get(hit.ref) ?? hit.ref)
      caseResults.push(scoreRecallCase(testCase, retrievedKeys, TOP_K))
    }

    const summary = computeRecallMetrics(caseResults)
    return {
      schema: 'sage.recall.baseline.v1',
      generatedAt: new Date().toISOString(),
      datasetSchema: dataset.schema ?? 'unknown',
      note: 'Generated by scripts/eval/recall.mjs against the local FTS5 lexical baseline; do not edit manually.',
      metricDefinitions: {
        precisionAt5: 'mean over positive cases of |hits[:5] ∩ expectedKeys| / 5',
        recallAt5: 'mean over positive cases of |hits[:5] ∩ expectedKeys| / |expectedKeys|',
        mrr: 'mean over positive cases of 1 / firstRelevantRank (0 when absent from top 5)',
      },
      limitations: RECALL_EVAL_LIMITATIONS,
      summary,
      cases: caseResults,
    }
  } finally {
    rmSync(workRoot, { recursive: true, force: true })
  }
}

export async function runRecallCli(argv) {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 2
  }
  if (!existsSync(options.cases)) {
    console.error(`cases file not found: ${options.cases}`)
    return 2
  }
  let dataset
  try {
    dataset = JSON.parse(readFileSync(options.cases, 'utf8'))
  } catch (error) {
    console.error(`invalid cases JSON: ${error instanceof Error ? error.message : String(error)}`)
    return 2
  }
  let report
  try {
    report = await runRecallEvaluation(dataset)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 2
  }

  const serialized = `${JSON.stringify(report, null, 2)}\n`
  if (options.out !== undefined) {
    mkdirSync(dirname(options.out), { recursive: true })
    writeFileSync(options.out, serialized, 'utf8')
  }
  if (options.writeBaseline !== undefined) {
    mkdirSync(dirname(options.writeBaseline), { recursive: true })
    writeFileSync(options.writeBaseline, serialized, 'utf8')
  }

  const { summary } = report
  console.log(JSON.stringify({
    totalCases: summary.totalCases,
    positiveCases: summary.positiveCases,
    precisionAt5: summary.precisionAt5,
    recallAt5: summary.recallAt5,
    mrr: summary.mrr,
    workspaceIsolation: summary.workspaceIsolation,
    noise: summary.noise,
    buckets: summary.buckets,
  }, null, 2))
  return summary.workspaceIsolation.leaksDetected > 0 ? 1 : 0
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const code = await runRecallCli(process.argv.slice(2))
  process.exitCode = code
}
