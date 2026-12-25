/**
 * `stitch-baseline-integrity.mjs` 的反向自测。
 *
 * ## 为什么需要它
 *
 * 本门禁守的是「期望值没被换掉」。一条只会判绿的判据等于没有判据（P-02）。所以每条判据
 * 都要有**能判红的反例**，而且反例要红得**精准**：改一处只能红一处，不能一片红——
 * 一片红说明判据分不清「哪一条被破坏了」。
 *
 * 反例全部在内存里造（`createIndex` / `createAsset`），不碰真实 checkout，也不启动产品。
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  BASELINE_DIR_REL_PATH,
  INDEX_REL_PATH,
  PIN,
  checkStitchBaselineIntegrity,
} from './stitch-baseline-integrity.mjs'
import { normalizeStitchHtml } from '../stitch/stitch-baseline.mjs'

const SCREEN_IDS = ['node_a', 'node_b']

function rawHtml(body) {
  return `<!DOCTYPE html><html><head>
<script id="tailwind-config" data-stitch-original-src="ac9f31b7===../../tailwind.config.js">TW</script>
<style data-stitch-original-href="ac871943===../../sage-craft.css">CRAFT</style>
</head><body>${body}</body></html>`
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

/** 造一份「完全合规」的索引与资产。 */
function createFixture(overrides = {}) {
  const screens = SCREEN_IDS.map((id, i) => {
    const raw = rawHtml(`<p>${id}</p>`)
    return {
      screenId: id,
      title: `屏 ${id}`,
      viewport: { width: 1280, height: 884 },
      deviceType: 'DESKTOP',
      rawSha256: sha256(raw),
      normalizedSha256: sha256(normalizeStitchHtml(raw)),
      screenOnlySha256: sha256(normalizeStitchHtml(raw)),
      shared: { tailwindConfig: 'x', craftCss: 'y' },
      contract: { status: 'pending', verdict: null },
      sourcePath: `${BASELINE_DIR_REL_PATH}/${id}.html`,
      ...(overrides.screens?.[i] ?? {}),
    }
  })
  const index = {
    schema: 'sage.stitch-baseline.v1',
    status: 'active',
    authority: {
      project: `projects/${PIN.projectId}`,
      projectId: PIN.projectId,
      projectName: PIN.projectName,
      mcpEndpoint: PIN.mcpEndpoint,
      designSystemAsset: PIN.designSystemAsset,
      designMdSha256: PIN.designMdSha256,
    },
    normalizationVersion: PIN.normalizationVersion,
    sharedAssets: { tailwindConfig: { sha256: 'x', bytes: 1 }, craftCss: { sha256: 'y', bytes: 1 } },
    counts: { expected: screens.length, synced: screens.length, pending: screens.length, implementing: 0, verified: 0, waived: 0, blocked: 0 },
    screens,
    ...(overrides.index ?? {}),
  }
  const files = new Map()
  for (const screen of screens) {
    files.set(screen.sourcePath, overrides.files?.get(screen.sourcePath) ?? rawHtml(`<p>${screen.screenId}</p>`))
  }
  return { index, files }
}

function run(fixture) {
  const fileMap = fixture.files ?? new Map()
  return checkStitchBaselineIntegrity({
    repoRoot: '/x',
    // 自测用小样本：把屏数 PIN 降到 fixture 的屏数，其余 PIN 项不变。
    pin: { ...PIN, screenCount: fixture.index.screens.length, appScreenCount: undefined },
    readFile: (path) => {
      const rel = path.replace(/^\/x\//, '')
      if (rel === INDEX_REL_PATH) return JSON.stringify(fixture.index)
      if (fileMap.has(rel)) return fileMap.get(rel)
      throw new Error(`missing ${rel}`)
    },
    listDir: (path) => {
      const rel = path.replace(/^\/x\//, '')
      if (rel !== BASELINE_DIR_REL_PATH) return []
      return [...fileMap.keys()]
        .filter((key) => key.startsWith(`${BASELINE_DIR_REL_PATH}/`))
        .map((key) => key.slice(BASELINE_DIR_REL_PATH.length + 1))
    },
  })
}

test('完全合规的基线判绿', () => {
  const result = run(createFixture())
  assert.equal(result.passed, true, result.violations.join(' | '))
  assert.match(result.note, /^HISTORICAL-DIGEST-ONLY/u)
})

test('索引读不到必须判红', () => {
  const result = checkStitchBaselineIntegrity({
    repoRoot: '/x',
    readFile: () => { throw new Error('missing') },
    listDir: () => [],
  })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes(INDEX_REL_PATH)))
})

test('索引 JSON 坏掉必须判红（不得抛未捕获）', () => {
  const result = checkStitchBaselineIntegrity({
    repoRoot: '/x',
    readFile: (path) => (path.includes('baseline-index') ? '{ not json' : ''),
    listDir: () => [],
  })
  assert.equal(result.passed, false)
})

test('空 screens 必须判红（空射程不能像全绿）', () => {
  const fixture = createFixture()
  fixture.index.screens = []
  fixture.index.counts = { expected: 0, synced: 0, pending: 0, implementing: 0, verified: 0, waived: 0, blocked: 0 }
  const result = run(fixture)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('空射程')))
})

test('屏数与真 PIN（165）不符必须判红（生产口径，不注入 pin）', () => {
  const fixture = createFixture()
  const result = checkStitchBaselineIntegrity({
    repoRoot: '/x',
    readFile: (path) => {
      const rel = path.replace(/^\/x\//, '')
      if (rel === INDEX_REL_PATH) return JSON.stringify(fixture.index)
      if (fixture.files.has(rel)) return fixture.files.get(rel)
      throw new Error(`missing ${rel}`)
    },
    listDir: () => ['node_a.html', 'node_b.html'],
  })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('PIN（165）')))
})

test('屏数被改（缩分母）必须判红', () => {
  const fixture = createFixture()
  fixture.index.screens.pop()
  fixture.index.counts.expected = fixture.index.screens.length
  fixture.index.counts.pending = fixture.index.screens.length
  const result = run(fixture)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('分母被改动') || v.includes('屏数')))
})

test('归一化口径版本被改必须判红', () => {
  const fixture = createFixture()
  fixture.index.normalizationVersion = PIN.normalizationVersion + 1
  const result = run(fixture)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('normalizationVersion')))
})

test('designMd 指纹被改必须判红', () => {
  const fixture = createFixture()
  fixture.index.authority.designMdSha256 = 'f'.repeat(64)
  const result = run(fixture)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('designMdSha256')))
})

test('单个资产被改 1 字节只有该屏判红', () => {
  const fixture = createFixture()
  const key = `${BASELINE_DIR_REL_PATH}/node_a.html`
  fixture.files.set(key, rawHtml('<p>node_a</p>').replace('node_a', 'node_A'))
  const result = run(fixture)
  assert.equal(result.passed, false)
  const mentionsA = result.violations.filter((v) => v.includes('node_a'))
  const mentionsB = result.violations.filter((v) => v.includes('node_b'))
  assert.ok(mentionsA.length > 0, '被改的屏必须被判红')
  assert.equal(mentionsB.length, 0, '未被改的屏不应被牵连')
})

test('资产缺失必须判红', () => {
  const fixture = createFixture()
  fixture.files.delete(`${BASELINE_DIR_REL_PATH}/node_b.html`)
  const result = run(fixture)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('node_b')))
})

test('目录多出一个未登记的 HTML 必须判红（幽灵文件反向）', () => {
  const fixture = createFixture()
  fixture.files.set(`${BASELINE_DIR_REL_PATH}/node_ghost.html`, rawHtml('<p>ghost</p>'))
  const result = run(fixture)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('node_ghost')))
})

test('counts 状态桶与屏数不守恒必须判红', () => {
  const fixture = createFixture()
  fixture.index.counts.verified = 1
  const result = run(fixture)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('不守恒')))
})

test('索引里出现 API key 形状必须判红', () => {
  const fixture = createFixture()
  fixture.index.leak = 'AIzaSyA1234567890abcdefg'
  const result = run(fixture)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('被禁内容')))
})

test('索引里出现本机绝对路径必须判红', () => {
  const fixture = createFixture()
  fixture.index.leak = '/Users/someone/scratch'
  const result = run(fixture)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('被禁内容')))
})

test('资产里的示例路径不判红（画板原文含设计侧示例路径，不是本机路径泄漏）', () => {
  // 判据只扫**索引**，不扫画板原文：实测有 7 屏含 `/Users/lillian/Workspaces/...` 这类设计稿
  // 示例文案。扫原文会把「设计稿写了示例路径」误判成「本机路径泄漏」——那是仪器假红。
  // 资产字节变了，所以索引里的 sha 必须同步重算，否则「raw 偏离索引」会先判红（那是另一条判据）。
  const fixture = createFixture()
  const key = `${BASELINE_DIR_REL_PATH}/node_a.html`
  const withExample = `${rawHtml('<p>node_a</p>')}\n<!-- /Users/someone/scratch -->`
  fixture.files.set(key, withExample)
  fixture.index.screens[0].rawSha256 = sha256(withExample)
  fixture.index.screens[0].normalizedSha256 = sha256(normalizeStitchHtml(withExample))
  const result = run(fixture)
  assert.equal(result.passed, true, result.violations.join(' | '))
})

test('normalizedSha256 被改成 raw 的哈希必须判红（归一化没做也要红）', () => {
  const fixture = createFixture()
  fixture.index.screens[0].normalizedSha256 = fixture.index.screens[0].rawSha256
  const result = run(fixture)
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((v) => v.includes('归一化')))
})

test('画板出现已退役客户端版本号 0.2.11 / 0.3.0 / 客户端 0.3.1 必须判红', () => {
  for (const [label, snippet] of [
    ['0.2.11', '<p>Sage v0.2.11</p>'],
    ['0.3.0', '<p>Sage v0.3.0</p>'],
    ['0.3.1', '<p>Sage v0.3.1</p>'],
  ]) {
    const fixture = createFixture()
    const key = `${BASELINE_DIR_REL_PATH}/node_a.html`
    const html = rawHtml(snippet)
    fixture.files.set(key, html)
    fixture.index.screens[0].rawSha256 = sha256(html)
    fixture.index.screens[0].normalizedSha256 = sha256(normalizeStitchHtml(html))
    const result = run(fixture)
    assert.equal(result.passed, false, `${label} 必须判红`)
    assert.ok(result.violations.some((v) => v.includes('node_a') && v.includes(label)), result.violations.join(' | '))
    assert.ok(result.violations.every((v) => !v.includes('node_b')), '不应牵连未改动屏')
  }
})

test('画板保留内容审核规则库 v0.3.1 不判红（业务规则库版本豁免）', () => {
  const fixture = createFixture()
  const key = `${BASELINE_DIR_REL_PATH}/node_a.html`
  const html = rawHtml('<p>内容审核规则库 v0.3.1（含热词更新）</p>')
  fixture.files.set(key, html)
  fixture.index.screens[0].rawSha256 = sha256(html)
  fixture.index.screens[0].normalizedSha256 = sha256(normalizeStitchHtml(html))
  const result = run(fixture)
  assert.equal(result.passed, true, result.violations.join(' | '))
})

test('门禁能接受真实索引的形状（防止自测 fixture 与真实产物脱节）', () => {
  // 本条的存在理由：初版自测用**理想 fixture**（带 schema、authority 齐全），而真实索引
  // 缺 schema 与 authority.mcpEndpoint，于是门禁在真实仓里判红、自测却全绿——自测测的是
  // 「我想象的形状」而不是「真实产物」。这里改为**直接读仓内真实索引**跑一遍门禁：
  // 真实产物若形状不对，本条必须红，而不是等 CI 才发现。
  const realIndex = join(process.cwd(), 'docs/specs/stitch-27-baseline-index.json')
  if (!existsSync(realIndex)) return
  const result = checkStitchBaselineIntegrity({ repoRoot: process.cwd() })
  assert.equal(result.passed, true, `真实索引未通过门禁：\n${result.violations.join('\n')}`)
})
