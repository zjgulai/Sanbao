/**
 * `stitch-visual-parity.mjs` 的反向自测。
 *
 * 每条判据都要能说「不」：缺 manifest / 少一屏 / 多一屏 / viewport 不符 / 汇总桶不守恒 /
 * contract.status 非法或桶不一致 / 全量基准渲染缺屏或尺寸/sha 非法 / 试点或十三页尺寸不符 /
 * verdict 与退出码错配 / 阳性对照没区分力 / compare 输出缺失或与 summary 不一致 /
 * T-10 验收口径（verified 缺 passed 读数、approximate 不构成验收、passed 却仍 pending、
 * waived 缺 owner 签字、contract.verdict 与读数不一致）——都必须判红。
 * 反例全部在内存里造，不碰真实 checkout。
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { deflateSync } from 'node:zlib'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  APP_PAGES_SCHEMA,
  APP_PAGES_SUMMARY_REL_PATH,
  BASELINE_INDEX_REL_PATH,
  BASELINE_RENDER_SCHEMA,
  BASELINE_RENDER_SUMMARY_REL_PATH,
  COMPARE_SCHEMA,
  MANIFEST_SCHEMA,
  PILOT_SCHEMA,
  PILOT_SUMMARY_REL_PATH,
  VIEWPORT_MANIFEST_REL_PATH,
  SURFACE_CONTRACT_REL_PATH,
  checkStitchVisualParity,
} from './stitch-visual-parity.mjs'

const PILOT_DIR = PILOT_SUMMARY_REL_PATH.slice(0, PILOT_SUMMARY_REL_PATH.lastIndexOf('/'))
const APP_DIR = APP_PAGES_SUMMARY_REL_PATH.slice(0, APP_PAGES_SUMMARY_REL_PATH.lastIndexOf('/'))
const COMPARE_REL = `${PILOT_DIR}/compare-p1.json`
const APP_COMPARE_REL = `${APP_DIR}/compare-a1.json`
const SOURCE_SHA = 'a'.repeat(64)
const VP = { width: 800, height: 1024 }
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const FIXTURE_SUITES = {
  pilot: { schema: PILOT_SCHEMA, screens: [{ id: 'p1', screenId: 'node_a', viewport: VP, appPage: '新任务', appPageMatch: 'exact', controlScreenId: 'node_b' }] },
  app13: { schema: APP_PAGES_SCHEMA, screens: [{ id: 'a1', screenId: 'node_b', viewport: VP, appPage: '搜索', appPageMatch: 'exact', controlScreenId: 'node_a' }] },
}

// Valid tiny-compressed PNG data at the fixture viewport; no network or GUI dependency.
function pngBytes() {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(type, 4)
    const body = Buffer.concat([Buffer.from(type), data])
    let crc = 0xffffffff
    for (const byte of body) {
      crc ^= byte
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
    }
    const tail = Buffer.alloc(4); tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0)
    return Buffer.concat([head, data, tail])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(VP.width); ihdr.writeUInt32BE(VP.height, 4); ihdr[8] = 8; ihdr[9] = 6
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.alloc((VP.width * 4 + 1) * VP.height))), chunk('IEND', Buffer.alloc(0))])
}
const PNG = pngBytes()
const image = (file) => ({ file, ...VP, bytes: PNG.length, sha256: sha(PNG) })
function makeIndex() {
  return { schema: 'sage.stitch-baseline.v1',
    counts: { expected: 2, pending: 1, implementing: 0, verified: 1, waived: 0, blocked: 0 },
    screens: [
      { screenId: 'node_a', viewport: VP, rawSha256: SOURCE_SHA, contract: { status: 'verified', verdict: 'passed' } },
      { screenId: 'node_b', viewport: VP, rawSha256: SOURCE_SHA, contract: { status: 'pending', verdict: 'failed' } },
    ] }
}
function makeManifest() {
  return { schema: MANIFEST_SCHEMA, counts: { expected: 2, distinctViewports: 1 },
    viewports: [{ ...VP, count: 2 }], screens: { node_a: VP, node_b: VP } }
}
function pair(id, screenId, appPage, directory, verdict) {
  const passed = verdict === 'passed'
  return { id, screenId, viewport: VP, appPage, appPageMatch: 'exact',
    baseline: { ...image(`${directory}/baseline-${id}.png`), sourceSha256: SOURCE_SHA },
    candidate: image(`${directory}/candidate-${id}.png`),
    control: { ...image(`${directory}/control-${screenId === 'node_a' ? 'node_b' : 'node_a'}.png`), screenId: screenId === 'node_a' ? 'node_b' : 'node_a', candidateId: null },
    compareExitCode: passed ? 0 : 1, verdict, alignmentRatio: passed ? 0.95 : 0.8,
    regionsTotal: 144, regionsScored: 100, regionsMatched: passed ? 95 : 80, regionsFlat: 44,
    controlAlignmentRatio: passed ? 0.8 : 0.7, controlRegionsScored: 100,
    compareFile: `${directory}/compare-${id}.json` }
}
function makeCompare(p = pair('p1', 'node_a', '新任务', PILOT_DIR, 'passed')) {
  const result = { schema: COMPARE_SCHEMA, grid: 12, threshold: 0.9,
    verdict: p.verdict, alignmentRatio: p.alignmentRatio,
    regionsTotal: 144, regionsScored: 100, regionsMatched: p.regionsMatched, regionsFlat: 44,
    baseline: { path: p.baseline.file, ...VP }, candidate: { path: p.candidate.file, ...VP },
    control: { path: p.control.file, alignmentRatio: p.controlAlignmentRatio, regionsScored: 100 },
    perRegion: Array.from({ length: 144 }, (_, n) => ({ region: `${n % 12},${Math.floor(n / 12)}`, flatRegion: n >= 100, match: n < p.regionsMatched })) }
  return result
}
function makePilot() { return { schema: PILOT_SCHEMA, createdAt: '2026-12-16T05:00:00.000Z', screens: [pair('p1','node_a','新任务',PILOT_DIR,'passed')] } }
function makeAppPages() { return { schema: APP_PAGES_SCHEMA, createdAt: '2026-12-16T06:00:00.000Z', screens: [pair('a1','node_b','搜索',APP_DIR,'failed')] } }
function makeBaselineRender() {
  return { schema: BASELINE_RENDER_SCHEMA, createdAt: '2026-12-16T04:00:00.000Z',
    counts: { expected: 2, rendered: 2, reused: 0, failed: 0 },
    screens: ['node_a','node_b'].map((screenId) => ({screenId, ...VP, pngBytes: PNG.length, sha256: sha(PNG), sourceSha256: SOURCE_SHA, reused:false})) }
}
function makeFiles() {
  const files = new Map([[BASELINE_INDEX_REL_PATH, JSON.stringify(makeIndex())],
    [VIEWPORT_MANIFEST_REL_PATH, JSON.stringify(makeManifest())],
    [SURFACE_CONTRACT_REL_PATH, JSON.stringify({sweepPages:['搜索']})],
    [PILOT_SUMMARY_REL_PATH, JSON.stringify(makePilot())],
    [APP_PAGES_SUMMARY_REL_PATH, JSON.stringify(makeAppPages())],
    [BASELINE_RENDER_SUMMARY_REL_PATH, JSON.stringify(makeBaselineRender())]])
  for (const summary of [makePilot(),makeAppPages()]) {
    for (const p of summary.screens) {
      files.set(p.compareFile, JSON.stringify(makeCompare(p)))
      for (const side of ['baseline','candidate','control']) files.set(p[side].file, PNG)
    }
  }
  return files
}
function run(files, suites = FIXTURE_SUITES) {
  return checkStitchVisualParity({ repoRoot: '/x', readFile: (rel) => files.get(rel), readBinary: (rel) => files.get(rel), suites })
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
  assert.match(result.note, /^HISTORICAL-DIGEST-ONLY/u)
  assert.match(result.note, /viewport manifest 覆盖 2 屏/)
  assert.match(result.note, /全量基准渲染 2 屏/)
  assert.match(result.note, /试点证据 1 屏/)
  assert.match(result.note, /十三页证据 1 屏/)
  assert.match(result.note, /verified 1 \/ waived 0/)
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
  const badCount = mutate(makeFiles(), VIEWPORT_MANIFEST_REL_PATH, (m) => { m.viewports[0].count = 3 })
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
  const files = mutate(makeFiles(), BASELINE_INDEX_REL_PATH, (idx) => { idx.counts.verified = 0 })
  const result = run(files)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('counts.verified')))
})

test('全量基准渲染读数缺失 / 少一屏 / 尺寸不符 / sha 非法 / failed 非 0 必须判红', () => {
  const missingFile = makeFiles()
  missingFile.delete(BASELINE_RENDER_SUMMARY_REL_PATH)
  assert.equal(run(missingFile).passed, false)

  const missingScreen = mutate(makeFiles(), BASELINE_RENDER_SUMMARY_REL_PATH, (b) => {
    b.screens.pop()
    b.counts.rendered = 1
  })
  const missingScreenResult = run(missingScreen)
  assert.equal(missingScreenResult.passed, false)
  assert.ok(missingScreenResult.violations.some((v) => v.includes('全量基准渲染读数缺少基线索引屏：node_b')))

  const badDim = mutate(makeFiles(), BASELINE_RENDER_SUMMARY_REL_PATH, (b) => { b.screens[0].height = 1025 })
  const badDimResult = run(badDim)
  assert.equal(badDimResult.passed, false)
  assert.ok(badDimResult.violations.some((v) => v.includes('全量基准渲染屏 node_a 尺寸')))

  const badSha = mutate(makeFiles(), BASELINE_RENDER_SUMMARY_REL_PATH, (b) => { b.screens[0].sha256 = 'not-a-sha' })
  const badShaResult = run(badSha)
  assert.equal(badShaResult.passed, false)
  assert.ok(badShaResult.violations.some((v) => v.includes('sha256 非法')))

  const failed = mutate(makeFiles(), BASELINE_RENDER_SUMMARY_REL_PATH, (b) => { b.counts.failed = 1 })
  const failedResult = run(failed)
  assert.equal(failedResult.passed, false)
  assert.ok(failedResult.violations.some((v) => v.includes('counts.failed=1 必须为 0')))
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
  let files = mutate(makeFiles(), PILOT_SUMMARY_REL_PATH, (p) => {
    p.screens[0].alignmentRatio = 0.9
    p.screens[0].controlAlignmentRatio = 0.9
    p.screens[0].regionsMatched = 90
  })
  files = mutate(files, COMPARE_REL, (c) => {
    c.alignmentRatio = 0.9
    c.control.alignmentRatio = 0.9
    c.regionsMatched = 90
    for (let n = 0; n < 144; n += 1) c.perRegion[n].match = n < 90
  })
  const result = run(files)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('阳性对照规则')), result.violations.join(' | '))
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

test('十三页实机读数 schema / 退出码 / compare 一致性必须判红', () => {
  const badSchema = mutate(makeFiles(), APP_PAGES_SUMMARY_REL_PATH, (a) => { a.schema = 'sage.other' })
  const badSchemaResult = run(badSchema)
  assert.equal(badSchemaResult.passed, false)
  assert.ok(badSchemaResult.violations.some((v) => v.includes('十三页读数 schema')))

  const badExit = mutate(makeFiles(), APP_PAGES_SUMMARY_REL_PATH, (a) => { a.screens[0].compareExitCode = 0 })
  const badExitResult = run(badExit)
  assert.equal(badExitResult.passed, false)
  assert.ok(badExitResult.violations.some((v) => v.includes('compareExitCode')))

  const lie = mutate(makeFiles(), APP_COMPARE_REL, (c) => { c.alignmentRatio = 0.99 })
  const lieResult = run(lie)
  assert.equal(lieResult.passed, false)
  assert.ok(lieResult.violations.some((v) => v.includes('compare.alignmentRatio')))
})

test('T-10：仅 exact passed 可支持 verified；page 与 approximate 均不构成验收', () => {
  for (const kind of ['page', 'approximate']) {
    const suites = structuredClone(FIXTURE_SUITES); suites.pilot.screens[0].appPageMatch = kind
    const files = mutate(makeFiles(), PILOT_SUMMARY_REL_PATH, (p) => { p.screens[0].appPageMatch = kind })
    const red = run(files, suites)
    assert.equal(red.passed, false)
    assert.ok(red.violations.some((v) => v.includes('contract.status=verified')))
    const pending = mutate(files, BASELINE_INDEX_REL_PATH, (idx) => {
      idx.screens[0].contract = {status:'pending', verdict:null}; idx.counts.pending=2; idx.counts.verified=0
    })
    const green = run(pending, suites)
    assert.equal(green.passed, true, green.violations.join(' | '))
  }
})

test('T-10：exact passed 也不强制自动晋级；保留 pending 不需造 waiver', () => {
  const files = mutate(makeFiles(), BASELINE_INDEX_REL_PATH, (idx) => {
    idx.screens[0].contract.status = 'pending'; idx.counts.verified = 0; idx.counts.pending = 2
  })
  const result = run(files)
  assert.equal(result.passed, true, result.violations.join(' | '))
})

test('T-10：contract.verdict 与最近 exact 读数不一致必须判红', () => {
  const files = mutate(makeFiles(), BASELINE_INDEX_REL_PATH, (idx) => { idx.screens[0].contract.verdict = null })
  assert.equal(run(files).passed, false)
})

test('T-10：waived 必须记录 owner/reason 与已有签认记录，不得自造例外', () => {
  const files = mutate(makeFiles(), BASELINE_INDEX_REL_PATH, (idx) => {
    idx.screens[0].contract = { status: 'waived', verdict: 'passed' }; idx.counts.verified=0; idx.counts.waived=1
  })
  assert.equal(run(files).passed, false)
  const signed = mutate(files, BASELINE_INDEX_REL_PATH, (idx) => {
    idx.screens[0].contract.waiver = { owner: 'owner', reason: 'fixture exception', decisionRef:'docs/owner-decision.md' }
  })
  assert.equal(run(signed).passed, false, '记录文件缺失不得签认')
  signed.set('docs/owner-decision.md', 'Fixture owner approval. Not a real waiver.')
  assert.equal(run(signed).passed, true)
})

test('suite 固定分母：少页、多页、重复与改 page 映射均判红', () => {
  for (const change of [
    (s) => {s.screens=[]}, (s) => {s.screens.push(s.screens[0])},
    (s) => {s.screens[0].appPage='不在契约里'}, (s) => {s.screens[0].appPageMatch='page'},
  ]) assert.equal(run(mutate(makeFiles(), APP_PAGES_SUMMARY_REL_PATH, change)).passed,false)
})

test('参数与区域分母：降 threshold、改 grid、伪造 passed、改 scored 均判红', () => {
  for (const change of [(c)=>{c.threshold=0.01},(c)=>{c.grid=4},(c)=>{c.regionsScored=0},(c)=>{c.regionsMatched=1},(c)=>{c.perRegion.pop()}]) {
    assert.equal(run(mutate(makeFiles(),COMPARE_REL,change)).passed,false)
  }
  let files=mutate(makeFiles(),PILOT_SUMMARY_REL_PATH,p=>{p.screens[0].alignmentRatio=.2;p.screens[0].controlAlignmentRatio=.1})
  files=mutate(files,COMPARE_REL,c=>{c.alignmentRatio=.2;c.control.alignmentRatio=.1;c.threshold=.01})
  assert.equal(run(files).passed,false)
})

test('图片必须存在且 hash/bytes/尺寸与引用一致，不能两份 JSON 自证', () => {
  const missing=makeFiles(); missing.delete(`${PILOT_DIR}/candidate-p1.png`); assert.equal(run(missing).passed,false)
  const corrupt=makeFiles(); corrupt.set(`${PILOT_DIR}/candidate-p1.png`,Buffer.from('not png')); assert.equal(run(corrupt).passed,false)
  for (const change of [(p)=>{p.screens[0].candidate.sha256='f'.repeat(64)}, (p)=>{p.screens[0].candidate.bytes=1}, (p)=>{p.screens[0].candidate.file='../escape.png'}]) {
    assert.equal(run(mutate(makeFiles(),PILOT_SUMMARY_REL_PATH,change)).passed,false)
  }
  assert.equal(run(mutate(makeFiles(),COMPARE_REL,c=>{c.candidate.path='wrong.png'})).passed,false)
})

test('证据必须与本次基准源摘要和全量渲染摘要一致', () => {
  assert.equal(run(mutate(makeFiles(),BASELINE_INDEX_REL_PATH,i=>{i.screens[0].rawSha256='f'.repeat(64)})).passed,false)
  assert.equal(run(mutate(makeFiles(),BASELINE_RENDER_SUMMARY_REL_PATH,r=>{r.screens[0].sha256='e'.repeat(64)})).passed,false)
})

test('createdAt 缺失/非法/未来不得让旧通过读数继续验收', () => {
  for(const value of [null,'','invalid','2999-01-01T00:00:00.000Z']) {
    assert.equal(run(mutate(makeFiles(),APP_PAGES_SUMMARY_REL_PATH,s=>{s.createdAt=value})).passed,false)
  }
})

test('最新 page 读数使较早 exact 验收失效；时间使用实际时区值', () => {
  const suites = structuredClone(FIXTURE_SUITES)
  suites.app13.screens[0] = { id:'a1', screenId:'node_a', appPage:'新任务', appPageMatch:'page', viewport:VP, controlScreenId:'node_b' }
  let files = makeFiles()
  files.set(SURFACE_CONTRACT_REL_PATH,JSON.stringify({sweepPages:['新任务']}))
  const p = pair('a1','node_a','新任务',APP_DIR,'failed'); p.appPageMatch='page'
  files.set(APP_PAGES_SUMMARY_REL_PATH, JSON.stringify({schema:APP_PAGES_SCHEMA,createdAt:'2026-12-16T15:00:00+08:00',screens:[p]}))
  files.set(p.compareFile, JSON.stringify(makeCompare(p)))
  for (const side of ['baseline','candidate','control']) files.set(p[side].file,PNG)
  assert.equal(run(files,suites).passed,false, 'latest page must revoke older exact verified')
  files=mutate(files,BASELINE_INDEX_REL_PATH,i=>{
    for(const s of i.screens) s.contract={status:'pending',verdict:null}
    i.counts.pending=2;i.counts.verified=0
  })
  const r=run(files,suites)
  assert.equal(r.passed,true,r.violations.join(' | '))
})

test('门禁能接受真实仓的形状（防止自测 fixture 与真实产物脱节）', () => {
  const indexRel = join(process.cwd(), BASELINE_INDEX_REL_PATH)
  const manifestRel = join(process.cwd(), VIEWPORT_MANIFEST_REL_PATH)
  if (!existsSync(indexRel) || !existsSync(manifestRel)) return
  const result = checkStitchVisualParity({ repoRoot: process.cwd() })
  assert.equal(result.passed, true, `真实仓未通过门禁：\n${result.violations.join('\n')}`)
})
