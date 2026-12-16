/**
 * `stitch-visual-parity.mjs` 的反向自测。
 *
 * 每条判据都要能说「不」：缺 manifest / 少一屏 / 多一屏 / viewport 不符 / 汇总桶不守恒 /
 * contract.status 非法或桶不一致 / 试点尺寸不符 / verdict 与退出码错配 / 阳性对照没区分力 /
 * compare 输出缺失或与 summary 不一致——都必须判红。反例全部在内存里造，不碰真实 checkout。
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  BASELINE_INDEX_REL_PATH,
  COMPARE_SCHEMA,
  MANIFEST_SCHEMA,
  PILOT_SCHEMA,
  PILOT_SUMMARY_REL_PATH,
  VIEWPORT_MANIFEST_REL_PATH,
  checkStitchVisualParity,
} from './stitch-visual-parity.mjs'

const COMPARE_REL = 'docs/notes/implemented/surface/evidence/pilot/compare-p1.json'

function makeIndex() {
  return {
    schema: 'sage.stitch-baseline.v1',
    counts: { expected: 2, pending: 2, implementing: 0, verified: 0, waived: 0, blocked: 0 },
    screens: [
      { screenId: 'node_a', viewport: { width: 800, height: 1024 }, contract: { status: 'pending', verdict: null } },
      { screenId: 'node_b', viewport: { width: 1280, height: 884 }, contract: { status: 'pending', verdict: null } },
    ],
  }
}

function makeManifest() {
  return {
    schema: MANIFEST_SCHEMA,
    counts: { expected: 2, distinctViewports: 2 },
    viewports: [
      { width: 1280, height: 884, count: 1 },
      { width: 800, height: 1024, count: 1 },
    ],
    screens: {
      node_a: { width: 800, height: 1024 },
      node_b: { width: 1280, height: 884 },
    },
  }
}

function makeCompare() {
  return {
    schema: COMPARE_SCHEMA,
    verdict: 'passed',
    alignmentRatio: 0.95,
    control: { alignmentRatio: 0.8 },
  }
}

function makePilot() {
  return {
    schema: PILOT_SCHEMA,
    screens: [
      {
        id: 'p1',
        screenId: 'node_a',
        viewport: { width: 800, height: 1024 },
        baseline: { width: 800, height: 1024 },
        candidate: { width: 800, height: 1024 },
        control: { screenId: 'node_b' },
        compareExitCode: 0,
        verdict: 'passed',
        alignmentRatio: 0.95,
        controlAlignmentRatio: 0.8,
        compareFile: COMPARE_REL,
      },
    ],
  }
}

function makeFiles() {
  return new Map([
    [BASELINE_INDEX_REL_PATH, JSON.stringify(makeIndex())],
    [VIEWPORT_MANIFEST_REL_PATH, JSON.stringify(makeManifest())],
    [PILOT_SUMMARY_REL_PATH, JSON.stringify(makePilot())],
    [COMPARE_REL, JSON.stringify(makeCompare())],
  ])
}

function run(files) {
  return checkStitchVisualParity({ repoRoot: '/x', readFile: (rel) => files.get(rel) })
}

function mutate(files, rel, change) {
  const copy = new Map(files)
  const obj = JSON.parse(copy.get(rel))
  change(obj)
  copy.set(rel, JSON.stringify(obj))
  return copy
}

test('完全合规的 fixture 判绿', () => {
  const result = run(makeFiles())
  assert.equal(result.passed, true, result.violations.join(' | '))
  assert.match(result.note, /viewport manifest 覆盖 2 屏/)
  assert.match(result.note, /试点证据 1 屏/)
})

test('viewport manifest 缺失必须判红', () => {
  const files = makeFiles()
  files.delete(VIEWPORT_MANIFEST_REL_PATH)
  const result = run(files)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('viewport manifest')))
})

test('viewport manifest 少一屏必须判红', () => {
  const files = mutate(makeFiles(), VIEWPORT_MANIFEST_REL_PATH, (m) => { delete m.screens.node_b })
  const result = run(files)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('缺少基线索引屏：node_b')))
})

test('viewport manifest 多一屏必须判红', () => {
  const files = mutate(makeFiles(), VIEWPORT_MANIFEST_REL_PATH, (m) => {
    m.screens.node_ghost = { width: 1280, height: 884 }
  })
  const result = run(files)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('多出基线索引外的屏：node_ghost')))
})

test('viewport manifest 视口与索引不符必须判红', () => {
  const files = mutate(makeFiles(), VIEWPORT_MANIFEST_REL_PATH, (m) => { m.screens.node_a.width = 800; m.screens.node_a.height = 1120 })
  const result = run(files)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('manifest viewport')))
})

test('viewport manifest 汇总桶计数不符 / 重复 / 缺桶必须判红', () => {
  const badCount = mutate(makeFiles(), VIEWPORT_MANIFEST_REL_PATH, (m) => { m.viewports[0].count = 2 })
  assert.equal(run(badCount).passed, false)
  const dup = mutate(makeFiles(), VIEWPORT_MANIFEST_REL_PATH, (m) => {
    m.viewports.push({ width: 1280, height: 884, count: 0 })
  })
  assert.equal(run(dup).passed, false)
  const missing = mutate(makeFiles(), VIEWPORT_MANIFEST_REL_PATH, (m) => { m.viewports.pop() })
  assert.equal(run(missing).passed, false)
})

test('contract.status 非法值必须判红', () => {
  const files = mutate(makeFiles(), BASELINE_INDEX_REL_PATH, (idx) => { idx.screens[0].contract.status = 'done' })
  const result = run(files)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('contract.status 非法')))
})

test('counts 状态桶与现场统计不符必须判红', () => {
  const files = mutate(makeFiles(), BASELINE_INDEX_REL_PATH, (idx) => { idx.counts.pending = 1 })
  const result = run(files)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('counts.pending')))
})

test('试点读数缺 / 空 screens 必须判红', () => {
  const files = makeFiles()
  files.delete(PILOT_SUMMARY_REL_PATH)
  assert.equal(run(files).passed, false)
  const empty = mutate(makeFiles(), PILOT_SUMMARY_REL_PATH, (p) => { p.screens = [] })
  assert.equal(run(empty).passed, false)
})

test('试点 baseline / candidate 尺寸与 viewport 不符必须判红', () => {
  const badBase = mutate(makeFiles(), PILOT_SUMMARY_REL_PATH, (p) => { p.screens[0].baseline.height = 1024 + 1 })
  assert.equal(run(badBase).passed, false)
  const badCand = mutate(makeFiles(), PILOT_SUMMARY_REL_PATH, (p) => { p.screens[0].candidate.width = 799 })
  assert.equal(run(badCand).passed, false)
})

test('试点 verdict 与 compareExitCode 错配必须判红', () => {
  const files = mutate(makeFiles(), PILOT_SUMMARY_REL_PATH, (p) => { p.screens[0].compareExitCode = 1 })
  const result = run(files)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('compareExitCode')))
})

test('passed/failed 但阳性对照无区分力（control >= ratio）必须判红', () => {
  const files = mutate(makeFiles(), PILOT_SUMMARY_REL_PATH, (p) => {
    p.screens[0].alignmentRatio = 0.9
    p.screens[0].controlAlignmentRatio = 0.9
  })
  // 同步 compare 输出，确保只命中对照规则
  const copy = mutate(files, COMPARE_REL, (c) => { c.alignmentRatio = 0.9; c.control.alignmentRatio = 0.9 })
  const result = run(copy)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('阳性对照规则')))
})

test('compare 输出缺失或与 summary 不一致必须判红', () => {
  const files = makeFiles()
  files.delete(COMPARE_REL)
  assert.equal(run(files).passed, false)

  const lie = mutate(makeFiles(), COMPARE_REL, (c) => { c.alignmentRatio = 0.99 })
  const result = run(lie)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('compare.alignmentRatio')))
})

test('门禁能接受真实仓的形状（防止自测 fixture 与真实产物脱节）', () => {
  const indexRel = join(process.cwd(), BASELINE_INDEX_REL_PATH)
  const manifestRel = join(process.cwd(), VIEWPORT_MANIFEST_REL_PATH)
  if (!existsSync(indexRel) || !existsSync(manifestRel)) return
  const result = checkStitchVisualParity({ repoRoot: process.cwd() })
  assert.equal(result.passed, true, `真实仓未通过门禁：\n${result.violations.join('\n')}`)
})
