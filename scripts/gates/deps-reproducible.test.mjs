/**
 * `deps-reproducible.mjs` 的正反双向自测（ADR-0055 / D-80）。
 * 基线仓库必须通过；未跟踪/缺失锁文件、specifier 漂移、机器绝对路径、逃出仓库根、
 * 重复声明与畸形锁文件任一反例都必须判红。
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  checkDepsReproducible,
  collectDepsReproducibleFacts,
  escapesRepo,
  lockLinkTargets,
  parseImporterSpecifiers,
} from './deps-reproducible.mjs'

const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], {
  cwd: join(dirname(fileURLToPath(import.meta.url)), '..', '..'),
  encoding: 'utf8',
}).trim()
const baseline = collectDepsReproducibleFacts(repoRoot)

function lockfixture({ dependencies = {}, devDependencies = {}, optionalDependencies = {} } = {}) {
  const block = (entries) =>
    Object.entries(entries)
      .map(([name, specifier]) => `      '${name}':\n        specifier: ${specifier}\n        version: 0.0.0`)
      .join('\n')
  const sections = [
    ['dependencies', dependencies],
    ['devDependencies', devDependencies],
    ['optionalDependencies', optionalDependencies],
  ]
    .filter(([, entries]) => Object.keys(entries).length > 0)
    .map(([field, entries]) => `    ${field}:\n${block(entries)}`)
    .join('\n')
  return `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n${sections}\n\npackages:\n\n  ws@8.21.3:\n    resolution: {integrity: sha512-x}\n`
}

function manifestText(fields) {
  return JSON.stringify({ name: 'sage-test-root', private: true, ...fields })
}

function check(fields, lockfileText, overrides = {}) {
  return checkDepsReproducible({
    manifestText: manifestText(fields),
    lockfileText,
    lockfileTracked: true,
    ...overrides,
  })
}

test('基线：根 package.json 与已跟踪的 pnpm-lock.yaml 一致', () => {
  assert.equal(baseline.lockfileTracked, true, '根 pnpm-lock.yaml 必须已入库（D-80）')
  const result = checkDepsReproducible(baseline)
  assert.equal(result.passed, true, JSON.stringify(result.violations, null, 2))
})

test('解析 importer：读出 name → specifier，单引号包裹的 scope 名也认', () => {
  const text = lockfixture({ dependencies: { '@scope/pkg': '^1.2.3' }, devDependencies: { typescript: '5.6.3' } })
  const parsed = parseImporterSpecifiers(text)
  assert.equal(parsed.get('@scope/pkg').specifier, '^1.2.3')
  assert.equal(parsed.get('@scope/pkg').field, 'dependencies')
  assert.equal(parsed.get('typescript').specifier, '5.6.3')
  assert.equal(parsed.get('typescript').field, 'devDependencies')
})

test('解析 importer：只认根 importer `.`，别的工作区 importer 不进结果', () => {
  const text = `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      'ws':\n        specifier: ^8.21.0\n        version: 8.21.3\n\n  packages/other:\n    dependencies:\n      'left-pad':\n        specifier: ^1.0.0\n        version: 1.0.0\n\npackages:\n`
  const parsed = parseImporterSpecifiers(text)
  assert.equal(parsed.has('ws'), true)
  assert.equal(parsed.has('left-pad'), false)
})

test('解析 importer：顶层 packages 段里的同名条目不会被误读成 importer 声明', () => {
  const text = lockfixture({ dependencies: { '@types/node': '^22.20.2' } })
  const parsed = parseImporterSpecifiers(`${text}  '@types/node@22.20.2':\n    resolution: {integrity: sha512-y}\n`)
  assert.equal(parsed.get('@types/node').field, 'dependencies')
  assert.equal(parsed.size, 1)
})

test('解析 importer：没有 importers 块时返回 null（调用方按失败处理，不静默放过）', () => {
  assert.equal(parseImporterSpecifiers("lockfileVersion: '9.0'\npackages:\n"), null)
})

test('未跟踪锁文件 → 违规（本地存在也不算入库）', () => {
  const result = checkDepsReproducible({ ...baseline, lockfileTracked: false })
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((line) => line.includes('未被 git 跟踪')))
})

test('缺失锁文件 → 违规', () => {
  const result = check({ dependencies: { '@poyoapi/cli': '^0.1.11' } }, null)
  assert.equal(result.passed, false)
  assert.match(result.violations.join('\n'), /没有可复现的锁文件/u)
})

test('根 package.json 不可解析 → 违规', () => {
  const result = checkDepsReproducible({ manifestText: '{broken', lockfileText: lockfixture(), lockfileTracked: true })
  assert.equal(result.passed, false)
  assert.match(result.violations.join('\n'), /不是合法 JSON/u)
})

test('specifier 不一致 → 违规', () => {
  const result = check(
    { dependencies: { typescript: '5.6.3' } },
    lockfixture({ dependencies: { typescript: '^5.6.3' } }),
  )
  assert.equal(result.passed, false)
  assert.match(result.violations.join('\n'), /typescript 的 specifier 不一致（锁文件 \^5\.6\.3 \/ 清单 dependencies 写的是 5\.6\.3）/u)
})

test('锁文件漏记一条 → 违规', () => {
  const result = check(
    { dependencies: { ws: '^8.21.0' }, devDependencies: { typescript: '5.6.3' } },
    lockfixture({ dependencies: { ws: '^8.21.0' } }),
  )
  assert.equal(result.passed, false)
  assert.match(result.violations.join('\n'), /锁文件未记录 typescript/u)
})

test('机器绝对路径 spec → 违规', () => {
  const abs = '/Applications/Sage.app/Contents/Resources/node_modules/@poyoapi/cli'
  const result = check({ dependencies: { '@poyoapi/cli': abs } }, lockfixture({ dependencies: { '@poyoapi/cli': abs } }))
  assert.equal(result.passed, false)
  assert.ok(result.violations.some((line) => line.includes('指向机器绝对路径')))
})

test('escapesRepo：仓库内相对目标可移植，逃出仓库根或本身绝对不可移植', () => {
  assert.equal(escapesRepo('', 'vendor/x.tgz'), false)
  assert.equal(escapesRepo('', './vendor/x.tgz'), false)
  assert.equal(escapesRepo('', '../vendor/x.tgz'), true)
  assert.equal(escapesRepo('packages/a/b', '../../../vendor/x.tgz'), false)
  assert.equal(escapesRepo('packages/a/b', '../../../../Applications/x'), true)
  assert.equal(escapesRepo('', '/Applications/x'), true)
})

test('lockLinkTargets：剥掉 pnpm 附的 peer 指纹', () => {
  const text = `  a:\n        version: file:vendor/x.tgz(4813c357ced0eb6176c8101dfcb8977a)\n  b:\n        version: link:../sibling\n`
  assert.deepEqual(lockLinkTargets(text), ['vendor/x.tgz', '../sibling'])
})

test('锁文件 file: 目标在仓库内 → 不报；逃出仓库根 → 违规', () => {
  const inside = `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      'local-pkg':\n        specifier: file:vendor/local-pkg.tgz\n        version: file:vendor/local-pkg.tgz\n\npackages:\n`
  const ok = check({ dependencies: { 'local-pkg': 'file:vendor/local-pkg.tgz' } }, inside)
  assert.equal(ok.passed, true, JSON.stringify(ok.violations))

  const outside = `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      'local-pkg':\n        specifier: file:../outside.tgz\n        version: link:../outside.tgz\n\npackages:\n`
  const bad = check({ dependencies: { 'local-pkg': 'file:../outside.tgz' } }, outside)
  assert.equal(bad.passed, false)
  assert.match(bad.violations.join('\n'), /逃出仓库根/u)
})

test('同名双声明 → 违规', () => {
  const result = check(
    {
      dependencies: { '@poyoapi/cli': '^0.1.11' },
      devDependencies: { '@poyoapi/cli': '0.1.11' },
    },
    lockfixture({ dependencies: { '@poyoapi/cli': '^0.1.11' } }),
  )
  assert.equal(result.passed, false)
  assert.match(result.violations.join('\n'), /在多个字段里重复声明/u)
})

test('锁文件缺少 lockfileVersion 或 importers 块 → 判红', () => {
  const noVersion = "importers:\n\n  .:\n    dependencies:\n      'ws':\n        specifier: ^8.0.0\n        version: 8.0.0\n"
  const missingVersion = check({ dependencies: { ws: '^8.0.0' } }, noVersion)
  assert.equal(missingVersion.passed, false)
  assert.match(missingVersion.violations.join('\n'), /lockfileVersion/u)

  const noImporters = check({ dependencies: { ws: '^8.0.0' } }, "lockfileVersion: '9.0'\npackages:\n")
  assert.equal(noImporters.passed, false)
  assert.match(noImporters.violations.join('\n'), /缺少可解析的 importers 块/u)
})

test('peer 的同一个名字已在本地声明过 → 不报；未在锁文件记录 → 违规', () => {
  const locallyDeclared = check(
    {
      dependencies: { '@poyoapi/cli': '^0.1.11' },
      peerDependencies: { '@poyoapi/cli': '*' },
    },
    lockfixture({ dependencies: { '@poyoapi/cli': '^0.1.11' } }),
  )
  assert.equal(locallyDeclared.passed, true, JSON.stringify(locallyDeclared.violations))

  const missingPeer = check(
    {
      devDependencies: { typescript: '5.6.3' },
      peerDependencies: { '@poyoapi/core': '^0.1.11' },
    },
    lockfixture({ devDependencies: { typescript: '5.6.3' } }),
  )
  assert.equal(missingPeer.passed, false)
  assert.match(missingPeer.violations.join('\n'), /锁文件未记录 peerDependency @poyoapi\/core.*\^0\.1\.11/u)
  assert.match(missingPeer.violations.join('\n'), /^.*peerDependency/u)
})
