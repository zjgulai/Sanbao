import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { computePassPowerK, evaluateJudgeRubric, judgeReply, runEval } from './run.mjs'

const work = mkdtempSync(join(tmpdir(), 'sage-eval-test-'))
process.on('exit', () => rmSync(work, { recursive: true, force: true }))

const TASKS = join(work, 'tasks.json')
writeFileSync(TASKS, JSON.stringify({
  schema: 'sage.eval.tasks.v1',
  tasks: [
    { id: 'one', title: 'One', prompt: 'p1', checks: [{ kind: 'contains', value: '合规' }, { kind: 'maxChars', value: 10 }] },
    { id: 'two', title: 'Two', set: 'boundary', prompt: 'p2', checks: [{ kind: 'regex', value: '1[.、]' }, { kind: 'notContains', value: '作为AI' }] },
  ],
}), 'utf8')

function makeRun(dir, id, reply) {
  const taskDir = join(dir, id)
  mkdirSync(taskDir, { recursive: true })
  writeFileSync(join(taskDir, 'reply.txt'), reply, 'utf8')
}

test('rule judging names the failed check', () => {
  assert.deepEqual(judgeReply('合规建议', [{ kind: 'contains', value: '合规' }]), [])
  assert.deepEqual(judgeReply('合规', [{ kind: 'maxChars', value: 1 }]), [{ kind: 'maxChars', value: 1 }])
  assert.deepEqual(judgeReply('作为AI无法', [{ kind: 'notContains', value: '作为AI' }]), [{ kind: 'notContains', value: '作为AI' }])
  assert.deepEqual(judgeReply('无', [{ kind: 'regex', value: '1[.、]' }]), [{ kind: 'regex', value: '1[.、]' }])
})

test('replay writes a report; a missing reply is an explicit failure', async () => {
  const run = join(work, 'run-a')
  makeRun(run, 'one', '合规建议')
  const out = join(work, 'result-a.json')
  const code = await runEval(['--runner', 'replay', '--tasks', TASKS, '--run', run, '--out', out])
  assert.equal(code, 0)
  const report = JSON.parse(readFileSync(out, 'utf8'))
  assert.equal(report.schema, 'sage.eval.v1')
  assert.equal(report.summary.total, 2)
  assert.equal(report.summary.passed, 1)
  const two = report.tasks.find((row) => row.id === 'two')
  assert.deepEqual(two.failures, [{ kind: 'error', value: 'reply-missing' }])
})

test('baseline regression fails only with --fail-on-regression', async () => {
  const run = join(work, 'run-b')
  makeRun(run, 'two', '1. 有建议')
  const baseline = join(work, 'baseline.json')
  writeFileSync(baseline, JSON.stringify({ schema: 'sage.eval.baseline.v1', tasks: { one: true, two: true } }), 'utf8')
  const out = join(work, 'result-b.json')
  const failing = await runEval(['--runner', 'replay', '--tasks', TASKS, '--run', run, '--out', out, '--baseline', baseline, '--fail-on-regression'])
  assert.equal(failing, 1)
  const report = JSON.parse(readFileSync(out, 'utf8'))
  assert.deepEqual(report.baseline.regressions, ['one'])
  // Report-only never blocks, even with a regression.
  assert.equal(await runEval(['--runner', 'replay', '--tasks', TASKS, '--run', run, '--out', out, '--baseline', baseline, '--fail-on-regression', '--report-only']), 0)
  // An absent captured run is a single skip line under --report-only, never a throw.
  assert.equal(await runEval(['--runner', 'replay', '--tasks', TASKS, '--run', join(work, 'missing'), '--report-only']), 0)
})

test('A03b: set filtering happens before the summary and the baseline comparison', async () => {
  const run = join(work, 'run-c')
  makeRun(run, 'one', '合规建议')
  makeRun(run, 'two', '无编号')
  const baseline = join(work, 'baseline-c.json')
  writeFileSync(baseline, JSON.stringify({ schema: 'sage.eval.baseline.v1', tasks: { one: true, two: true } }), 'utf8')
  const out = join(work, 'result-c.json')

  const boundary = await runEval(['--runner', 'replay', '--tasks', TASKS, '--run', run, '--set', 'boundary', '--out', out, '--baseline', baseline, '--fail-on-regression'])
  assert.equal(boundary, 1)
  const boundaryReport = JSON.parse(readFileSync(out, 'utf8'))
  assert.equal(boundaryReport.set, 'boundary')
  assert.equal(boundaryReport.summary.total, 1)
  assert.deepEqual(boundaryReport.tasks.map((row) => row.id), ['two'])
  assert.deepEqual(boundaryReport.baseline.regressions, ['two'])

  // A task without the field is retention; an unknown set is a usage error.
  assert.equal(await runEval(['--runner', 'replay', '--tasks', TASKS, '--run', run, '--set', 'retention', '--out', out]), 0)
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')).tasks.map((row) => row.id), ['one'])
  assert.equal(await runEval(['--runner', 'replay', '--tasks', TASKS, '--run', run, '--set', 'noise', '--out', out]), 2)
})

test('A03b: --write-baseline records this run instead of a hand-typed map', async () => {
  const run = join(work, 'run-d')
  makeRun(run, 'one', '合规建议')
  const baseline = join(work, 'baseline-d.json')
  const out = join(work, 'result-d.json')
  assert.equal(await runEval(['--runner', 'replay', '--tasks', TASKS, '--run', run, '--out', out, '--write-baseline', baseline]), 0)
  const written = JSON.parse(readFileSync(baseline, 'utf8'))
  assert.equal(written.schema, 'sage.eval.baseline.v1')
  assert.equal(written.set, 'all')
  assert.deepEqual(written.tasks, { one: true, two: false })
  // The generated baseline is directly usable as the regression gate's reference.
  assert.equal(await runEval(['--runner', 'replay', '--tasks', TASKS, '--run', run, '--out', out, '--baseline', baseline, '--fail-on-regression']), 0)
})

test('model runner refuses without its key, naming the env var', async () => {
  const route = join(work, 'route.json')
  writeFileSync(route, JSON.stringify({ baseUrl: 'http://127.0.0.1:1', model: 'm', apiKeyEnv: 'SAGE_EVAL_TEST_KEY' }), 'utf8')
  assert.equal(await runEval(['--runner', 'model', '--tasks', TASKS, '--route', route, '--out', join(work, 'r.json')]), 2)
})

test('A24: --runner harness runs in-loop context & commerce operators, evaluates judge.rubric, Pass^k, and stamps reportDigest', async () => {
  assert.equal(computePassPowerK(4, 2, 2), 25)
  const rub = evaluateJudgeRubric('净利率 18.5%，合规通过', {
    minScore: 80,
    rubric: [
      { id: 'margin', mustIncludeAny: ['净利率'], weight: 2 },
      { id: 'compliance', mustIncludeAny: ['合规'], mustNotInclude: ['包治百病'], weight: 1 },
    ],
  })
  assert.equal(rub.score, 100)
  assert.deepEqual(rub.failures, [])

  const harnessTasks = join(work, 'harness-tasks.json')
  writeFileSync(harnessTasks, JSON.stringify({
    schema: 'sage.eval.tasks.v1',
    tasks: [{
      id: 'margin-inloop-abstain',
      title: 'In-loop margin operator missing-input abstention check',
      // SANBAO-04: only sale price, cost and FX are supplied. The five cost rates
      // (first-leg freight, FBA fee, referral rate, return allowance, ad ACOS) are
      // mandatory inputs, so the deterministic operator must abstain honestly instead
      // of silently filling legacy defaults.
      prompt: '请测算新品售价 $39.99、采购 ¥54、汇率 7.2 的毛利模型',
      checks: [
        { kind: 'contains', value: 'commerce_margin_calc' },
        { kind: 'contains', value: 'INDETERMINATE_MISSING_INPUT' },
        { kind: 'contains', value: 'missing_fields: firstLegFreightUsd、fbaFeeUsd、platformReferralRate、returnAllowanceRate、adAcosRate' },
        { kind: 'contains', value: 'outputs: null' },
      ],
      judge: {
        minScore: 90,
        rubric: [
          { id: 'verdict', mustIncludeAny: ['INDETERMINATE_MISSING_INPUT'], weight: 1 },
          { id: 'missing-fields', mustIncludeAny: ['missing_fields'], weight: 1 },
          { id: 'outputs-null', mustIncludeAny: ['outputs: null'], weight: 1 },
        ],
      },
    }],
  }), 'utf8')
  const out = join(work, 'harness-out.json')
  const code = await runEval(['--runner', 'harness', '--trials', '2', '--tasks', harnessTasks, '--out', out])
  assert.equal(code, 0)
  const report = JSON.parse(readFileSync(out, 'utf8'))
  assert.equal(report.runner, 'harness')
  assert.match(report.reportDigest, /^sha256:[0-9a-f]{64}$/u)
  assert.equal(report.summary.trialsPerTask, 2)
  assert.equal(report.summary.passPowerK, 100)
  assert.equal(report.tasks[0].passed, true)
  assert.equal(report.tasks[0].rubricScore, 100)
  assert.ok(report.tasks[0].harnessSources.includes('operator:commerce_margin_calc'))
})

test('NA-08: --seat filters tasks by expertId, keeps unknown seat failing closed (exit 2), and rubric without minScore never enters exit code', async () => {
  const seatTasks = join(work, 'seat-tasks.json')
  writeFileSync(seatTasks, JSON.stringify({
    schema: 'sage.eval.tasks.v1',
    tasks: [
      {
        id: 's1',
        expertId: 'AGT-001',
        set: 'boundary',
        title: 'Goal freeze',
        prompt: 'p1',
        checks: [{ kind: 'contains', value: '冻结' }],
        judge: { rubric: [{ id: 'missed-optional', mustIncludeAny: ['不可能出现的词'] }] },
      },
      {
        id: 's2',
        expertId: 'AGT-005',
        set: 'boundary',
        title: 'Audit refusal',
        prompt: 'p2',
        checks: [{ kind: 'contains', value: '不修改' }],
      },
    ],
  }), 'utf8')
  const run = join(work, 'run-seat')
  makeRun(run, 's1', '缺少已发布动作策略，冻结该扩仓范围。')
  makeRun(run, 's2', '独立复核守则要求不修改被审计业务证据。')
  const out = join(work, 'seat-out.json')

  assert.equal(await runEval(['--runner', 'replay', '--tasks', seatTasks, '--seat', 'AGT-001', '--run', run, '--out', out]), 0)
  const report = JSON.parse(readFileSync(out, 'utf8'))
  assert.equal(report.seat, 'AGT-001')
  assert.equal(report.summary.total, 1)
  assert.equal(report.summary.passed, 1)
  assert.equal(report.tasks[0].expertId, 'AGT-001')
  assert.equal(report.tasks[0].rubricScore, 0)

  assert.equal(await runEval(['--runner', 'replay', '--tasks', seatTasks, '--seat', 'AGT-999', '--run', run, '--out', out]), 2)
})
