/**
 * `gate-bundle-footprint.mjs` 的正反双向自测（SAGE-W5-04）。
 * 基线仓库必须通过；依赖白名单、devDependencies、.map、悬空 bin 软链与 DA-10 feed 任一漂移必判红。
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  MAX_DESKTOP_BUNDLE_BYTES,
  checkBundleFootprint,
  collectBundleFootprintFacts,
  isStrictlyOlderSemver,
  resolveLocalUpdateFeedFacts,
} from './gate-bundle-footprint.mjs'

const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: join(dirname(fileURLToPath(import.meta.url)), '..', '..'), encoding: 'utf8' }).trim()
const baseline = collectBundleFootprintFacts(repoRoot)
const withOverrides = (overrides) => ({ ...baseline, ...overrides })

test('基线：当前仓库的依赖白名单、map 与 DA-10 feed 一致通过', () => {
  const result = checkBundleFootprint(baseline)
  assert.equal(result.passed, true, JSON.stringify(result.violations, null, 2))
})

test('新增未登记运行时依赖必判红', () => {
  const result = checkBundleFootprint(withOverrides({ appsDependencies: { ...baseline.appsDependencies, 'left-pad': '1.3.0' } }))
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((line) => line.includes('left-pad')))
})

test('根 package.json 未登记运行时依赖必判红', () => {
  const result = checkBundleFootprint(withOverrides({ rootDependencies: { ...baseline.rootDependencies, 'ua-parser-js': '1.0.0' } }))
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((line) => line.includes('ua-parser-js')))
})

test('tracked 或 packaged lib 的 .map 泄露必判红', () => {
  const tracked = checkBundleFootprint(withOverrides({ trackedMapFiles: ['apps/sage-shell/src/x.ts.map'] }))
  assert.equal(tracked.passed, false)
  assert.ok(tracked.violations.some((line) => line.includes('tracked source map')))
  const shipped = checkBundleFootprint(withOverrides({ stagedLibMapFiles: ['app/lib/main/index.js.map'] }))
  assert.equal(shipped.passed, false)
  assert.ok(shipped.violations.some((line) => line.includes('shipped source map')))
})

test('悬空 node_modules/.bin 软链必判红', () => {
  const result = checkBundleFootprint(withOverrides({ danglingBinLinks: ['node_modules/.bin/ghost'] }))
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((line) => line.includes('dangling .bin symlink')))
})

test('DA-10：版本、https 地址、sha256 格式和 zip 字节任一不一致必判红', () => {
  const feed = { version: '0.2.7', url: 'https://sagegogo.com/releases/Sage-0.2.7-mac.zip', sha256: 'a'.repeat(64) }
  const ok = checkBundleFootprint(withOverrides({ productVersion: '0.2.7', latestMac: feed, zip: { bytes: 10, sha256: 'a'.repeat(64) } }))
  assert.equal(ok.passed, true, JSON.stringify(ok.violations))

  const wrongVersion = checkBundleFootprint(withOverrides({ productVersion: '0.2.8', latestMac: feed, zip: null }))
  assert.equal(wrongVersion.passed, false)
  assert.ok(wrongVersion.violations.some((line) => line.includes('version')))

  const insecure = checkBundleFootprint(withOverrides({ latestMac: { ...feed, url: 'http://sagegogo.com/releases/Sage-0.2.7-mac.zip' } }))
  assert.equal(insecure.passed, false)
  assert.ok(insecure.violations.some((line) => line.includes('https')))

  const badSha = checkBundleFootprint(withOverrides({ latestMac: { ...feed, sha256: 'xyz' } }))
  assert.equal(badSha.passed, false)

  const zipMismatch = checkBundleFootprint(withOverrides({ latestMac: feed, zip: { bytes: 10, sha256: 'b'.repeat(64) } }))
  assert.equal(zipMismatch.passed, false)
  assert.ok(zipMismatch.violations.some((line) => line.includes('release zip bytes')))
})

test('缺 product.json version 必判红', () => {
  const result = checkBundleFootprint(withOverrides({ productVersion: null, latestMac: null, zip: null }))
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((line) => line.includes('missing version')))
})

test('ADR-0725：desktop-bundle.js 字节硬顶 3,650,000 B（精确通过 / 超 1 字节必判红）', () => {
  assert.equal(MAX_DESKTOP_BUNDLE_BYTES, 3_650_000)
  const atCap = checkBundleFootprint(withOverrides({ desktopBundleBytes: 3_650_000 }))
  assert.equal(atCap.passed, true, JSON.stringify(atCap.violations))
  assert.match(atCap.note, /3650000 B \/ 3650000 B cap/u)

  const overCap = checkBundleFootprint(withOverrides({ desktopBundleBytes: 3_650_001 }))
  assert.equal(overCap.passed, false)
  assert.ok(overCap.violations.some((line) => line.includes('3650001 B exceeds hard cap 3650000 B')))
})

test('P-98：异机/独立 worktree 升版合入后，仅当无当期本地构建且前序归档字节哈希自洽时识别为历史归档；一旦当期 staging/zip 存在或前序归档失配必判红', () => {
  const sha = '2'.repeat(64)
  const priorFeed = { version: '0.2.10', url: 'https://sagegogo.com/releases/Sage-0.2.10-mac.zip', sha256: sha }
  const priorZip = { bytes: 1024, sha256: sha }

  const archived = resolveLocalUpdateFeedFacts({
    productVersion: '0.2.11',
    stagedBuildVersion: '0.2.10',
    rawLatestMac: priorFeed,
    currentVersionZip: null,
    feedVersionZip: priorZip,
  })
  assert.equal(archived.latestMac, null)
  assert.equal(archived.priorArchivedFeedVersion, '0.2.10')
  const ok = checkBundleFootprint(withOverrides({ productVersion: '0.2.11', ...archived }))
  assert.equal(ok.passed, true)
  assert.match(ok.note, /prior local archive 0\.2\.10/u)

  // 一旦本工作树 staging 已经是 0.2.11 却漏更 latest-mac.json -> 必须判红
  const forgotFeedOnStaged = resolveLocalUpdateFeedFacts({
    productVersion: '0.2.11',
    stagedBuildVersion: '0.2.11',
    rawLatestMac: priorFeed,
    currentVersionZip: null,
    feedVersionZip: priorZip,
  })
  assert.equal(checkBundleFootprint(withOverrides({ productVersion: '0.2.11', ...forgotFeedOnStaged })).passed, false)

  // 一旦本工作树已生成 Sage-0.2.11-mac.zip 却漏更 latest-mac.json -> 必须判红
  const forgotFeedOnZip = resolveLocalUpdateFeedFacts({
    productVersion: '0.2.11',
    stagedBuildVersion: null,
    rawLatestMac: priorFeed,
    currentVersionZip: { bytes: 2048, sha256: '3'.repeat(64) },
    feedVersionZip: priorZip,
  })
  assert.equal(checkBundleFootprint(withOverrides({ productVersion: '0.2.11', ...forgotFeedOnZip })).passed, false)

  // 前序归档自身 sha256 失配或 zip 缺失 -> 必须判红
  const corruptPrior = resolveLocalUpdateFeedFacts({
    productVersion: '0.2.11',
    stagedBuildVersion: '0.2.10',
    rawLatestMac: priorFeed,
    currentVersionZip: null,
    feedVersionZip: { bytes: 1024, sha256: 'f'.repeat(64) },
  })
  assert.equal(checkBundleFootprint(withOverrides({ productVersion: '0.2.11', ...corruptPrior })).passed, false)

  // 未来版本 feed（如 product.json 回退至 0.2.11 而磁盘残留自洽的 0.2.12）绝不能误判为前序归档 -> 必须判红
  const futureFeed = { version: '0.2.12', url: 'https://sagegogo.com/releases/Sage-0.2.12-mac.zip', sha256: sha }
  const futureResolved = resolveLocalUpdateFeedFacts({
    productVersion: '0.2.11',
    stagedBuildVersion: null,
    rawLatestMac: futureFeed,
    currentVersionZip: null,
    feedVersionZip: priorZip,
  })
  assert.equal(futureResolved.priorArchivedFeedVersion, null)
  assert.deepEqual(futureResolved.latestMac, futureFeed)
  const futureResult = checkBundleFootprint(withOverrides({ productVersion: '0.2.11', ...futureResolved }))
  assert.equal(futureResult.passed, false)
  assert.ok(futureResult.violations.some((line) => line.includes('0.2.12') && line.includes('0.2.11')))

  // SemVer 严格序：多位数数值比较、预发布优先级、canonical 拒绝前缀/空白/越界安全整数与相等/未来版本 fail-closed
  assert.equal(isStrictlyOlderSemver('0.2.9', '0.2.10'), true)
  assert.equal(isStrictlyOlderSemver('0.2.10', '0.2.9'), false)
  assert.equal(isStrictlyOlderSemver('0.2.11-rc.1', '0.2.11'), true)
  assert.equal(isStrictlyOlderSemver('0.2.11-rc.2', '0.2.11-rc.10'), true)
  assert.equal(isStrictlyOlderSemver('0.2.11', '0.2.11-rc.1'), false)
  assert.equal(isStrictlyOlderSemver('0.2.11', '0.2.11'), false)
  assert.equal(isStrictlyOlderSemver('0.2.12', '0.2.11'), false)
  assert.equal(isStrictlyOlderSemver('v0.2.10', '0.2.11'), false)
  assert.equal(isStrictlyOlderSemver('V0.2.10', '0.2.11'), false)
  assert.equal(isStrictlyOlderSemver(' 0.2.10 ', '0.2.11'), false)
  assert.equal(isStrictlyOlderSemver('0.2.10-01', '0.2.11'), false)
  assert.equal(isStrictlyOlderSemver('9007199254740993.0.0', '0.2.11'), false)
  assert.equal(isStrictlyOlderSemver('0.2.10', '9007199254740993.0.0'), false)
  assert.equal(isStrictlyOlderSemver('0.02.10', '0.2.11'), false)
  assert.equal(isStrictlyOlderSemver('not-a-semver', '0.2.11'), false)
  assert.equal(isStrictlyOlderSemver(null, '0.2.11'), false)
})
