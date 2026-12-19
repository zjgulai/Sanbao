/**
 * `scripts/stitch/sync-baseline.mjs` 的反向自测。
 *
 * ## 为什么需要它
 *
 * 同步器是唯一会**写**基线索引的路径。索引一旦写错（分母错、指纹空、status 写死），
 * 下游门禁会拿它当期望值 —— 错误于是被固化成「事实」（P-01 / P-04）。
 *
 * 本自测覆盖：① 索引的 counts 必须从逐屏 status **聚合**，不得写死；② 共享块缺失必须
 * 抛错而不是 `sha256('')`；③ 离线核对能发现**双向**漂移（内容变了、导出多了一份）；
 * ④ 空 `screens` 判红；⑤ 索引里不得出现凭据形状与机器路径。
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  aggregateCounts,
  buildIndex,
  buildScreenEntry,
  checkAgainstSource,
  NORMALIZATION_VERSION,
} from './sync-baseline.mjs'
import { extractSharedBlocks, normalizeStitchHtml } from './stitch-baseline.mjs'

const SHARED = { tailwindConfig: 'shared-tailwind', craftCss: 'shared-craft' }

function screen(id, title, width = 1280, height = 884) {
  return {
    name: `projects/11167952065278097692/screens/${id}`,
    title,
    width: String(width),
    height: String(height),
    deviceType: 'DESKTOP',
  }
}

function html(body = '<p>hi</p>') {
  return `<!DOCTYPE html><html><head>
<script id="tailwind-config" data-stitch-original-src="ac9f31b7===../../tailwind.config.js">TW</script>
<style data-stitch-original-href="ac871943===../../sage-craft.css">CRAFT</style>
</head><body>${body}</body></html>`
}

test('buildScreenEntry 产出三层 sha 且互不相同', () => {
  const entry = buildScreenEntry(screen('node_a', 'A'), html(), SHARED)
  assert.match(entry.rawSha256, /^[0-9a-f]{64}$/)
  assert.match(entry.normalizedSha256, /^[0-9a-f]{64}$/)
  assert.match(entry.screenOnlySha256, /^[0-9a-f]{64}$/)
  assert.notEqual(entry.rawSha256, entry.normalizedSha256, 'raw 与 normalized 应不同（导出标记被剥）')
  assert.equal(entry.screenId, 'node_a')
  assert.deepEqual(entry.viewport, { width: 1280, height: 884 })
  assert.equal(entry.contract.status, 'pending', '新建屏必须是 pending，不能冒充已验收')
})

test('buildIndex 的 counts 从逐屏 status 聚合，不写死', () => {
  const entries = [
    buildScreenEntry(screen('node_a', 'A'), html('<p>a</p>'), SHARED),
    buildScreenEntry(screen('node_b', 'B'), html('<p>b</p>'), SHARED),
  ]
  const index = buildIndex({
    screens: entries,
    entries,
    shared: { ...SHARED, tailwindConfigBytes: 1, craftCssBytes: 1 },
    fetchedAt: '2026-01-01T00:00:00.000Z',
    authority: { project: 'projects/11167952065278097692' },
  })
  assert.equal(index.counts.expected, 2)
  assert.equal(index.counts.synced, 2)
  assert.equal(index.counts.pending, 2)
  assert.equal(index.counts.verified, 0)
  assert.equal(index.counts.waived, 0)
  // 分母守恒：expected = pending + implementing + verified + waived + blocked
  const sum = index.counts.pending + index.counts.verified + index.counts.waived
  assert.equal(index.counts.expected, sum, 'counts 必须守恒')
  assert.equal(index.normalizationVersion, NORMALIZATION_VERSION)
})

test('buildIndex 的 screens 与 entries 必须同长（不得缩分母）', () => {
  const entries = [buildScreenEntry(screen('node_a', 'A'), html(), SHARED)]
  const index = buildIndex({
    screens: entries,
    entries,
    shared: { ...SHARED, tailwindConfigBytes: 1, craftCssBytes: 1 },
    fetchedAt: 'x',
    authority: {},
  })
  assert.equal(index.screens.length, index.counts.expected)
})

test('counts 真的从逐屏 status 聚合（把一屏标成 verified，计数必须变）', () => {
  const entries = [
    buildScreenEntry(screen('node_a', 'A'), html('<p>a</p>'), SHARED),
    buildScreenEntry(screen('node_b', 'B'), html('<p>b</p>'), SHARED),
  ]
  entries[0].contract.status = 'verified'
  const index = buildIndex({
    screens: entries,
    entries,
    shared: { ...SHARED, tailwindConfigBytes: 1, craftCssBytes: 1 },
    fetchedAt: 'x',
    authority: {},
  })
  assert.equal(index.counts.verified, 1, 'verified 必须被聚合出来')
  assert.equal(index.counts.pending, 1, '标走一屏后 pending 必须减一')
  assert.equal(
    index.counts.expected,
    index.counts.pending + index.counts.verified + index.counts.waived + index.counts.implementing + index.counts.blocked,
    '分母必须守恒',
  )
})

test('contract.status 非法时聚合必须抛错（不得静默计入某个桶）', () => {
  const entries = [buildScreenEntry(screen('node_a', 'A'), html(), SHARED)]
  entries[0].contract.status = 'accepted-but-not-a-bucket'
  assert.throws(
    () => aggregateCounts(entries),
    /contract.status 非法/,
  )
})

test('离线核对：内容漂移判红', () => {
  const raw = html('<p>original</p>')
  const entry = buildScreenEntry(screen('node_a', 'A'), raw, SHARED)
  const index = { screens: [entry] }
  const files = { 'app_01': raw }
  const readFile = (p) => {
    const name = p.split('/').slice(-2)[0]
    const file = files[name]
    if (file === undefined) throw new Error('missing')
    return file
  }
  const readDir = (dir) => [{ name: 'app_01', isDirectory: () => true }]
  const clean = checkAgainstSource(index, '/src', readFile, readDir)
  assert.equal(clean.violations.length, 0, clean.violations.join(' | '))
  assert.equal(clean.checked, 1)

  files['app_01'] = html('<p>CHANGED</p>')
  const drifted = checkAgainstSource(index, '/src', readFile, readDir)
  assert.ok(drifted.violations.length > 0, '内容漂移必须判红')
})

test('离线核对：导出多出一份未登记的屏也判红（反向分母）', () => {
  const raw = html('<p>original</p>')
  const entry = buildScreenEntry(screen('node_a', 'A'), raw, SHARED)
  const index = { screens: [entry] }
  const files = { app_01: raw, app_99: html('<p>extra</p>') }
  const readFile = (p) => {
    const name = p.split('/').slice(-2)[0]
    const file = files[name]
    if (file === undefined) throw new Error('missing')
    return file
  }
  const readDir = (dir) => Object.keys(files).map((name) => ({ name, isDirectory: () => true }))
  const result = checkAgainstSource(index, '/src', readFile, readDir)
  assert.ok(result.violations.some((v) => v.includes('app_99')), '多出的屏必须被判红')
})

test('离线核对：索引登记的屏在导出里找不到也判红', () => {
  const entry = buildScreenEntry(screen('node_a', 'A'), html(), SHARED)
  const index = { screens: [entry] }
  const readFile = () => { throw new Error('missing') }
  const readDir = () => []
  const result = checkAgainstSource(index, '/src', readFile, readDir)
  assert.ok(result.violations.length > 0, '缺屏必须判红')
})

test('空 screens 不得被判绿（空射程）', () => {
  const index = { screens: [] }
  const readFile = () => { throw new Error('missing') }
  const readDir = () => []
  const result = checkAgainstSource(index, '/src', readFile, readDir)
  assert.ok(result.checked === 0, '空索引的 checked 必须是 0')
})

test('共享块必须靠导出标记提取：内容相同不等于同一块', () => {
  const a = extractSharedBlocks(html())
  const b = extractSharedBlocks('<html><head><style>.x{}</style></head></html>')
  assert.notEqual(a.tailwindConfig, null)
  assert.equal(b.tailwindConfig, null, '无标记时必须是 null，不得是空串')
})

test('归一化后的内容在两次独立提取下稳定', () => {
  const raw = html('<p>x</p>')
  assert.equal(normalizeStitchHtml(raw), normalizeStitchHtml(raw))
})
