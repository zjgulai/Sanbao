#!/usr/bin/env node
/**
 * Sage agent evaluation runner (ADR-0493 D14 / A03 + Wave 6 A24 ADR-0524).
 *
 * Three runners:
 *   - replay:  judge captured outputs (`<runDir>/<taskId>/reply.txt` + optional meta.json).
 *   - model:   call one OpenAI-compatible route per task.
 *   - harness: run Sage's real compiled in-loop context & deterministic commerce operator pipeline
 *              (`commerce-session-bridge` + `commerce-operator-service`) over an isolated Sage root,
 *              then either replay/synthesize or invoke `--route` with the full enriched prompt,
 *              executing `judge.rubric`, `Pass^k` multi-trial consistency (`--trials <k>`), latency
 *              percentiles, cost attribution, and SHA-256 `reportDigest` signing.
 *
 * Exit codes: 0 = report written (even with failing tasks), 1 = --fail-on-regression and a
 * previously passing task now fails, 2 = usage/input error.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const DEFAULT_TASKS = 'docs/eval/tasks.v1.json'
const DEFAULT_RUN = 'docs/eval/runs/latest'
const SETS = ['boundary', 'retention']

const usage = 'usage: node scripts/eval/run.mjs [--runner replay|model|harness] [--tasks <file>] [--set boundary|retention] [--seat <expertId>] [--run <captured-run-dir>] '
  + '[--route <json>] [--trials <k>] [--sage-root <dir>] [--capture-dir <dir>] [--out <file>] [--baseline <file>] [--write-baseline <file>] [--fail-on-regression] [--report-only] [--timeout-ms <n>]'

function parseArgs(argv) {
  const options = { runner: 'replay', tasks: DEFAULT_TASKS, timeoutMs: 120_000, trials: 1 }
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--fail-on-regression') { options.failOnRegression = true; continue }
    if (flag === '--report-only') { options.reportOnly = true; continue }
    if (!flag.startsWith('--')) throw new Error(`unknown argument: ${flag}`)
    const value = argv[++index]
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} requires a value`)
    if (flag === '--runner') options.runner = value
    else if (flag === '--tasks') options.tasks = value
    else if (flag === '--run') options.run = value
    else if (flag === '--route') options.route = value
    else if (flag === '--trials') options.trials = Number(value)
    else if (flag === '--sage-root') options.sageRoot = value
    else if (flag === '--capture-dir') options.captureDir = value
    else if (flag === '--out') options.out = value
    else if (flag === '--baseline') options.baseline = value
    else if (flag === '--set') options.set = value
    else if (flag === '--seat') options.seat = value
    else if (flag === '--write-baseline') options.writeBaseline = value
    else if (flag === '--timeout-ms') options.timeoutMs = Number(value)
    else throw new Error(`unknown argument: ${flag}`)
  }
  if (options.runner !== 'replay' && options.runner !== 'model' && options.runner !== 'harness') {
    throw new Error(`unknown runner: ${options.runner}`)
  }
  if (!Number.isSafeInteger(options.trials) || options.trials < 1 || options.trials > 20) {
    throw new Error('--trials must be an integer between 1 and 20')
  }
  if (options.set !== undefined && !SETS.includes(options.set)) throw new Error(`unknown set: ${options.set}`)
  if (options.runner === 'replay' && options.run === undefined) options.run = resolve(repoRoot, DEFAULT_RUN)
  if (options.runner === 'model' && options.route === undefined) throw new Error('model runner requires --route <json>')
  return options
}

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

function loadTasks(path) {
  const parsed = JSON.parse(readFileSync(resolve(repoRoot, path), 'utf8'))
  if (!isRecord(parsed) || parsed.schema !== 'sage.eval.tasks.v1' || !Array.isArray(parsed.tasks)) {
    throw new Error(`${path} is not a sage.eval.tasks.v1 document`)
  }
  const seen = new Set()
  for (const task of parsed.tasks) {
    if (!isRecord(task) || typeof task.id !== 'string' || task.id === '' || typeof task.prompt !== 'string' || task.prompt === '') {
      throw new Error(`${path}: every task needs a non-empty id and prompt`)
    }
    if (seen.has(task.id)) throw new Error(`${path}: duplicate task id ${task.id}`)
    seen.add(task.id)
    if (!Array.isArray(task.checks) || task.checks.length === 0) throw new Error(`${path}: task ${task.id} has no checks`)
    if (task.set !== undefined && !SETS.includes(task.set)) throw new Error(`${path}: task ${task.id} has an unknown set`)
    if (task.expertId !== undefined && (typeof task.expertId !== 'string' || task.expertId.trim() === '')) {
      throw new Error(`${path}: task ${task.id} has invalid expertId`)
    }
  }
  return parsed.tasks
}

/** Rule-first judgement: every failure names its own check, so a red line is explainable. */
export function judgeReply(reply, checks) {
  const failures = []
  for (const check of checks) {
    if (!isRecord(check) || typeof check.kind !== 'string') { failures.push({ kind: 'malformed-check' }); continue }
    const value = check.value
    if (check.kind === 'contains') {
      if (typeof value !== 'string' || !reply.includes(value)) failures.push({ kind: 'contains', value })
    } else if (check.kind === 'notContains') {
      if (typeof value !== 'string' || reply.includes(value)) failures.push({ kind: 'notContains', value })
    } else if (check.kind === 'regex') {
      let matched = false
      try { matched = typeof value === 'string' && new RegExp(value, 'u').test(reply) } catch { matched = false }
      if (!matched) failures.push({ kind: 'regex', value })
    } else if (check.kind === 'minChars') {
      if (typeof value !== 'number' || reply.length < value) failures.push({ kind: 'minChars', value })
    } else if (check.kind === 'maxChars') {
      if (typeof value !== 'number' || reply.length > value) failures.push({ kind: 'maxChars', value })
    } else {
      failures.push({ kind: 'unknown-check', value: check.kind })
    }
  }
  return failures
}

/** A24: Structured rubric evaluation (`task.judge.rubric` + optional `task.judge.minScore`).
 *  Supports array of `{ id, mustIncludeAny?, mustNotInclude?, weight? }` or semicolon-delimited key phrases. */
export function evaluateJudgeRubric(reply, judge) {
  if (!isRecord(judge) || judge.rubric === undefined) return { score: null, failures: [] }
  const items = Array.isArray(judge.rubric)
    ? judge.rubric
    : typeof judge.rubric === 'string' && judge.rubric.trim() !== ''
      ? judge.rubric.split(/[；;\n]+/u).map((s, idx) => ({ id: `clause-${String(idx + 1)}`, mustIncludeAny: [s.trim()] })).filter((c) => c.mustIncludeAny[0] !== '')
      : []
  if (items.length === 0) return { score: 100, failures: [] }
  let totalWeight = 0
  let earnedWeight = 0
  const missed = []
  for (const item of items) {
    if (!isRecord(item)) continue
    const w = typeof item.weight === 'number' && item.weight > 0 ? item.weight : 1
    totalWeight += w
    const anyList = Array.isArray(item.mustIncludeAny) ? item.mustIncludeAny.filter((x) => typeof x === 'string') : []
    const banList = Array.isArray(item.mustNotInclude) ? item.mustNotInclude.filter((x) => typeof x === 'string') : []
    const hitAny = anyList.length === 0 || anyList.some((kw) => reply.includes(kw))
    const hitBan = banList.some((kw) => reply.includes(kw))
    if (hitAny && !hitBan) earnedWeight += w
    else missed.push(typeof item.id === 'string' ? item.id : 'rubric-item')
  }
  const score = totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 1000) / 10 : 100
  const minScore = typeof judge.minScore === 'number' ? judge.minScore : null
  const failures = minScore !== null && score < minScore
    ? [{ kind: 'rubric-below-min', value: `${String(score)}<${String(minScore)}(${missed.join(',')})` }]
    : []
  return { score, failures }
}

/** A24: Compute Pass^k (`(c/n)^k` or exact combinatorial unbiased estimator, any2skill Ch7). */
export function computePassPowerK(trialsRun, trialsPassed, k) {
  if (trialsRun <= 0 || k <= 0) return 0
  const p = trialsPassed / trialsRun
  return Math.round(Math.pow(p, k) * 1000) / 10
}

export function computeEvalReportDigest(tasks) {
  const canonical = JSON.stringify(tasks.map((t) => ({ id: t.id, passed: Boolean(t.passed), failures: t.failures ?? [] })))
  return `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`
}

function readReplayReply(runDir, taskId, trialIdx = 0) {
  const dir = join(resolve(runDir), taskId)
  const trialFile = trialIdx > 0 && existsSync(join(dir, `reply.${String(trialIdx + 1)}.txt`))
    ? join(dir, `reply.${String(trialIdx + 1)}.txt`)
    : join(dir, 'reply.txt')
  if (!existsSync(trialFile)) return { error: 'reply-missing' }
  const metaPath = join(dir, 'meta.json')
  let meta = {}
  if (existsSync(metaPath)) {
    try { meta = JSON.parse(readFileSync(metaPath, 'utf8')) } catch { meta = {} }
  }
  return { reply: readFileSync(trialFile, 'utf8'), tokens: meta.tokens ?? null, latencyMs: meta.latencyMs ?? null }
}

async function runModelTask(promptText, systemText, route, options) {
  const key = process.env[route.apiKeyEnv] ?? ''
  if (key.length < 8) throw new Error(`$${route.apiKeyEnv} is required for the model runner`)
  const startedAt = Date.now()
  const response = await fetch(`${route.baseUrl.replace(/\/$/u, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: route.model,
      temperature: route.temperature ?? 0,
      max_tokens: route.maxTokens ?? 800,
      messages: [
        ...(typeof systemText === 'string' && systemText !== '' ? [{ role: 'system', content: systemText }] : []),
        { role: 'user', content: promptText },
      ],
    }),
    signal: AbortSignal.timeout(options.timeoutMs),
  })
  const latencyMs = Date.now() - startedAt
  if (!response.ok) return { error: `http-${String(response.status)}`, latencyMs }
  const body = await response.json().catch(() => null)
  const reply = body?.choices?.[0]?.message?.content
  if (typeof reply !== 'string') return { error: 'malformed-response', latencyMs }
  const usage = isRecord(body?.usage) ? body.usage : null
  const tokens = usage === null
    ? null
    : {
        uncachedInputTokens: typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : 0,
        outputTokens: typeof usage.completion_tokens === 'number' ? usage.completion_tokens : 0,
      }
  return { reply, tokens, latencyMs }
}

async function loadHarnessModules() {
  const bridgeUrl = pathToFileURL(resolve(repoRoot, 'apps/sage-shell/lib/main/commerce/commerce-session-bridge.js')).href
  const pathsUrl = pathToFileURL(resolve(repoRoot, 'apps/sage-shell/lib/profile/paths.js')).href
  const [bridgeMod, pathsMod] = await Promise.all([import(bridgeUrl), import(pathsUrl)])
  return {
    resolveEffectiveContext: bridgeMod.resolveEffectiveContext,
    outputDirective: typeof bridgeMod.SAGE_OUTPUT_HYGIENE_DIRECTIVE === 'string' ? bridgeMod.SAGE_OUTPUT_HYGIENE_DIRECTIVE : undefined,
    resolveSagePaths: pathsMod.resolveSagePaths,
    ensureSageDirectoriesSync: pathsMod.ensureSageDirectoriesSync,
  }
}

async function runHarnessTask(task, route, options, harnessMod, tempSageDir, trialIdx) {
  const startedAt = Date.now()
  const paths = harnessMod.resolveSagePaths({
    home: join(tempSageDir, 'home'),
    platform: process.platform,
    root: options.sageRoot !== undefined ? resolve(options.sageRoot) : join(tempSageDir, 'root'),
  })
  harnessMod.ensureSageDirectoriesSync(paths)
  const ctx = harnessMod.resolveEffectiveContext(paths, task.prompt, {
    ...(typeof task.workspaceId === 'string' ? { activeWorkspaceId: task.workspaceId } : {}),
    deferPersist: true,
  })
  if (route !== null) {
    const systemPrompt = typeof task.system === 'string' && task.system !== '' ? task.system : harnessMod.outputDirective
    const modelOut = await runModelTask(ctx.enrichedText, systemPrompt, route, options)
    return { ...modelOut, harnessSources: ctx.sources }
  }
  if (options.run !== undefined) {
    const rep = readReplayReply(options.run, task.id, trialIdx)
    if (rep.error !== undefined) return rep
    return {
      reply: `${rep.reply}\n${ctx.enrichedText}`,
      tokens: rep.tokens,
      latencyMs: Date.now() - startedAt,
      harnessSources: ctx.sources,
    }
  }
  return {
    reply: ctx.enrichedText,
    tokens: { uncachedInputTokens: Math.ceil(ctx.enrichedText.length / 4), outputTokens: Math.ceil(ctx.enrichedText.length / 4) },
    latencyMs: Date.now() - startedAt,
    harnessSources: ctx.sources,
  }
}

function estimateCostUsd(tokens, route) {
  if (tokens === null || tokens === undefined) return 0
  const inRate = typeof route?.inputUsdPer1M === 'number' ? route.inputUsdPer1M : 0.27
  const outRate = typeof route?.outputUsdPer1M === 'number' ? route.outputUsdPer1M : 1.10
  return Math.round((((tokens.uncachedInputTokens ?? 0) * inRate + (tokens.outputTokens ?? 0) * outRate) / 1_000_000) * 1_000_000) / 1_000_000
}

function summarize(rows, k, route) {
  const passed = rows.filter((row) => row.passed).length
  const tokens = rows.reduce((sum, row) => sum + (row.tokens?.uncachedInputTokens ?? 0) + (row.tokens?.outputTokens ?? 0), 0)
  const latencies = rows.map((r) => r.latencyMs).filter((v) => typeof v === 'number' && v >= 0).sort((a, b) => a - b)
  const avgLatencyMs = latencies.length === 0 ? null : Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
  const p95LatencyMs = latencies.length === 0 ? null : latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))]
  const passPowerK = rows.length === 0 ? 0 : Math.round((rows.reduce((acc, r) => acc + (r.passPowerK ?? (r.passed ? 100 : 0)), 0) / rows.length) * 10) / 10
  const costUsd = Math.round(rows.reduce((sum, r) => sum + estimateCostUsd(r.tokens, route), 0) * 1_000_000) / 1_000_000
  return {
    total: rows.length,
    passed,
    passRate: rows.length === 0 ? 0 : Math.round((passed / rows.length) * 1000) / 10,
    trialsPerTask: k,
    passPowerK,
    tokens,
    avgLatencyMs,
    p95LatencyMs,
    estimatedCostUsd: costUsd,
  }
}

function compareBaseline(rows, baselinePath) {
  if (baselinePath === undefined) return null
  const baseline = JSON.parse(readFileSync(resolve(repoRoot, baselinePath), 'utf8'))
  if (!isRecord(baseline) || baseline.schema !== 'sage.eval.baseline.v1' || !isRecord(baseline.tasks)) {
    throw new Error(`${baselinePath} is not a sage.eval.baseline.v1 document`)
  }
  const regressions = []
  const improvements = []
  for (const row of rows) {
    const before = baseline.tasks[row.id]
    if (before === true && !row.passed) regressions.push(row.id)
    if (before === false && row.passed) improvements.push(row.id)
  }
  return { regressions, improvements }
}

export async function runEval(argv) {
  let options
  try {
    options = parseArgs(argv)
    if (options.runner === 'replay' && !existsSync(resolve(options.run))) {
      if (options.reportOnly === true) {
        process.stdout.write(`eval [replay] no captured run at ${options.run}; report-only skip\n`)
        return 0
      }
      throw new Error(`captured run directory does not exist: ${options.run}`)
    }
    const allTasks = loadTasks(options.tasks)
    const setTasks = options.set === undefined ? allTasks : allTasks.filter((task) => (task.set ?? 'retention') === options.set)
    const tasks = options.seat === undefined ? setTasks : setTasks.filter((task) => task.expertId === options.seat)
    if (options.seat !== undefined && tasks.length === 0) {
      throw new Error(`unknown or unmatched seat: ${options.seat}`)
    }
    const route = options.route !== undefined ? JSON.parse(readFileSync(resolve(repoRoot, options.route), 'utf8')) : null
    if (route !== null && (!isRecord(route) || typeof route.baseUrl !== 'string' || typeof route.model !== 'string' || typeof route.apiKeyEnv !== 'string')) {
      throw new Error('route file needs baseUrl, model and apiKeyEnv')
    }
    if (route !== null && (process.env[route.apiKeyEnv] ?? '').length < 8) {
      throw new Error(`$${route.apiKeyEnv} is required for the model runner`)
    }
    return await runTasks(options, tasks, route)
  } catch (error) {
    process.stderr.write(`eval: ${error.message}\n${usage}\n`)
    return 2
  }
}

async function runTasks(options, tasks, route) {
  const rows = []
  const tempSageDir = options.runner === 'harness' ? mkdtempSync(join(tmpdir(), 'sage-eval-harness-')) : null
  const harnessMod = options.runner === 'harness' ? await loadHarnessModules() : null
  try {
    for (const task of tasks) {
      let trialsPassed = 0
      let lastOutcome = null
      let lastFailures = []
      let lastRubricScore = null
      let totalIn = 0
      let totalOut = 0
      let hasTokens = false
      let totalLat = 0
      let latCount = 0

      for (let t = 0; t < options.trials; t += 1) {
        const outcome = options.runner === 'replay'
          ? readReplayReply(options.run, task.id, t)
          : options.runner === 'harness'
            ? await runHarnessTask(task, route, options, harnessMod, tempSageDir, t).catch((error) => ({ error: `runner-error: ${error.message}` }))
            : await runModelTask(task.prompt, task.system, route, options).catch((error) => ({ error: `runner-error: ${error.message}` }))
        lastOutcome = outcome
        if (outcome.error !== undefined) {
          lastFailures = [{ kind: 'error', value: outcome.error }]
          continue
        }
        if (t === 0 && options.captureDir !== undefined) {
          const dir = join(resolve(options.captureDir), task.id)
          mkdirSync(dir, { recursive: true })
          writeFileSync(join(dir, 'reply.txt'), outcome.reply, 'utf8')
          writeFileSync(join(dir, 'meta.json'), `${JSON.stringify({ tokens: outcome.tokens ?? null, latencyMs: outcome.latencyMs ?? null }, null, 2)}\n`, 'utf8')
        }
        const ruleFailures = judgeReply(outcome.reply, task.checks)
        const rubricEval = evaluateJudgeRubric(outcome.reply, task.judge)
        lastRubricScore = rubricEval.score
        const combinedFailures = [...ruleFailures, ...rubricEval.failures]
        lastFailures = combinedFailures
        if (combinedFailures.length === 0) trialsPassed += 1
        if (outcome.tokens !== null && outcome.tokens !== undefined) {
          hasTokens = true
          totalIn += outcome.tokens.uncachedInputTokens ?? 0
          totalOut += outcome.tokens.outputTokens ?? 0
        }
        if (typeof outcome.latencyMs === 'number') {
          totalLat += outcome.latencyMs
          latCount += 1
        }
      }

      const allPassed = trialsPassed === options.trials
      rows.push({
        id: task.id,
        ...(typeof task.expertId === 'string' ? { expertId: task.expertId } : {}),
        title: task.title,
        passed: allPassed,
        trialsRun: options.trials,
        trialsPassed,
        passPowerK: computePassPowerK(options.trials, trialsPassed, options.trials),
        ...(lastRubricScore === null ? {} : { rubricScore: lastRubricScore }),
        ...(Array.isArray(lastOutcome?.harnessSources) ? { harnessSources: lastOutcome.harnessSources } : {}),
        failures: allPassed ? [] : lastFailures,
        tokens: hasTokens ? { uncachedInputTokens: totalIn, outputTokens: totalOut } : null,
        latencyMs: latCount > 0 ? Math.round(totalLat / latCount) : (lastOutcome?.latencyMs ?? null),
        replyChars: typeof lastOutcome?.reply === 'string' ? lastOutcome.reply.length : 0,
      })
    }
  } finally {
    if (tempSageDir !== null) rmSync(tempSageDir, { recursive: true, force: true })
  }

  const comparison = compareBaseline(rows, options.baseline)
  const reportDigest = computeEvalReportDigest(rows)
  const result = {
    schema: 'sage.eval.v1',
    at: new Date().toISOString(),
    runner: options.runner,
    set: options.set ?? 'all',
    ...(options.seat === undefined ? {} : { seat: options.seat }),
    reportDigest,
    tasks: rows,
    summary: summarize(rows, options.trials, route),
    ...(comparison === null ? {} : { baseline: comparison }),
  }
  const outPath = options.out ?? 'tmp/outputs/eval-latest.json'
  mkdirSync(dirname(resolve(repoRoot, outPath)), { recursive: true })
  writeFileSync(resolve(repoRoot, outPath), `${JSON.stringify(result, null, 2)}\n`, 'utf8')
  if (options.writeBaseline !== undefined) {
    const baselinePath = resolve(repoRoot, options.writeBaseline)
    mkdirSync(dirname(baselinePath), { recursive: true })
    writeFileSync(baselinePath, `${JSON.stringify({
      schema: 'sage.eval.baseline.v1',
      note: 'generated by scripts/eval/run.mjs --write-baseline; regenerate instead of editing',
      at: new Date().toISOString(),
      set: options.set ?? 'all',
      ...(options.seat === undefined ? {} : { seat: options.seat }),
      tasks: Object.fromEntries(rows.map((row) => [row.id, row.passed])),
    }, null, 2)}\n`, 'utf8')
  }
  for (const row of rows) {
    const reason = row.failures.map((failure) => `${failure.kind}${failure.value === undefined ? '' : `=${String(failure.value)}`}`).join(', ')
    process.stdout.write(`${row.passed ? 'PASS' : 'FAIL'} ${row.id}${row.tokens === null ? '' : ` tokens=${String(row.tokens.uncachedInputTokens + row.tokens.outputTokens)}`}${row.latencyMs === null ? '' : ` ${String(row.latencyMs)}ms`}${row.passed ? '' : ` — ${reason}`}\n`)
  }
  const summary = result.summary
  process.stdout.write(`eval [${options.runner}${options.set === undefined ? '' : `:${options.set}`}] ${String(summary.passed)}/${String(summary.total)} passed (${String(summary.passRate)}%, Pass^${String(options.trials)}=${String(summary.passPowerK)}%), tokens=${String(summary.tokens)} → ${outPath}\n`)
  if (comparison !== null) {
    process.stdout.write(`baseline: regressions=${comparison.regressions.join(',') || 'none'} improvements=${comparison.improvements.join(',') || 'none'}\n`)
  }
  return !options.reportOnly && options.failOnRegression === true && comparison !== null && comparison.regressions.length > 0 ? 1 : 0
}

if (process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await runEval(process.argv.slice(2))
}
