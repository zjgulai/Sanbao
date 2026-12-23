import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { withMutationFixture } from './lib/mutation-fixture.mjs'
import test from 'node:test'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { nodeCommand } from './lib/real-node.mjs'
import { checksForScope } from './gate.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const gate = join(repoRoot, 'scripts', 'gate.mjs')
const { command: NODE, env: NODE_ENV } = nodeCommand()

const REQUIRED_SAGE_CHECKS = [
  'gate-result-selftest',
  'sage-gate-scope-selftest',
  'node-interpreter',
  'pin-consistency',
  'sage-release-worktree-clean',
  'sage-release-worktree-clean-selftest',
  'sage-release-evidence',
  'sage-release-evidence-selftest',
  'sage-shell-quality',
  'sage-idle-render',
  'sage-shell-pin',
  'sage-shell-pin-selftest',
  'sage-product-boundary',
  'sage-product-boundary-selftest',
  'sage-data-isolation',
  'sage-data-isolation-selftest',
  'sage-base-path-hygiene',
  'sage-base-path-hygiene-selftest',
  'test-probe-scope',
  'test-probe-scope-selftest',
  'probe-observer-reachability',
  'probe-observer-reachability-selftest',
  'sage-profile-normalization',
  'sage-profile-normalization-selftest',
  'sage-assets-generated',
  'gitignore-whitelist',
  'adr-index',
  'adr-note-links',
  'sage-service-consumption',
  'sage-service-consumption-selftest',
  'sage-appservice-import-firewall',
  'sage-appservice-import-firewall-selftest',
  'sage-architecture-rules',
  'sage-architecture-rules-selftest',
  'sage-route-authority',
  'sage-route-authority-selftest',
  'sage-hook-order',
  'sage-hook-order-selftest',
  'sage-policy-grant-reconcile',
  'sage-policy-grant-reconcile-selftest',
  'collaboration-wiring',
  'feishu-progress-scripts-selftest',
  'sage-packaging-contract-manifest',
  'sage-packaging-contracts',
  'sage-packaging-contracts-selftest',
  'adr-agent-records',
  'adr-agent-records-selftest',
  'docs-link-integrity',
  'docs-link-integrity-selftest',
  'loop-command-paths',
  'loop-command-paths-selftest',
  'verify-ticket-selftest',
  'pitfalls-playbook',
  'pitfalls-playbook-selftest',
  'sage-manual-storage-claims',
  'expert-registry-bundles',
  'expert-registry-bundles-selftest',
  'base-version-single-source',
  'plugin-market-registry',
  'plugin-market-registry-selftest',
  'billing-desktop-reuse-admission',
  'billing-desktop-reuse-admission-selftest',
  'stitch-surface-alignment',
  'stitch-surface-alignment-selftest',
  'stitch-baseline-integrity',
  'stitch-baseline-integrity-selftest',
  'stitch-visual-parity',
  'stitch-visual-parity-selftest',
  'visual-fidelity-selftest',
  'ui-terminology',
  'craft-27',
  'ipc-security',
  'wave0-gates-selftest',
  'skill-and-mcp-security',
  'skill-and-mcp-security-selftest',
  'bundle-footprint',
  'bundle-footprint-selftest',
  'zero-telemetry',
  'zero-telemetry-selftest',
  'deps-reproducible',
  'deps-reproducible-selftest',
]

const FORBIDDEN_IN_SAGE = [
  'repo-attest-selftest',
  'gate-concurrency-selftest',
  'profile-bundle-sync',
  'live-presets',
  'release-published',
  'dmg-layout-doc',
  'jev-egress-boundary',
  'agent-fullstack',
  'object-store-hygiene',
]

function runGate(args) {
  return spawnSync(NODE, [gate, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: NODE_ENV,
  })
}

test('Sage scope 是固定 BASE allowlist，且不含 legacy / release / live 检查', () => {
  const result = runGate(['--scope', 'sage', '--list', '--json'])
  assert.equal(result.status, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.scope, 'sage')
  assert.deepEqual(report.checks.map((check) => check.name), REQUIRED_SAGE_CHECKS)
  for (const name of FORBIDDEN_IN_SAGE) {
    assert.equal(report.checks.some((check) => check.name === name), false, name)
  }
})

test('Sage 发布干净检查在清单中声明 strict-only，普通 gate 不执行它', () => {
  const result = runGate(['--scope', 'sage', '--list', '--json'])
  assert.equal(result.status, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  const check = report.checks.find((entry) => entry.name === 'sage-release-worktree-clean')
  assert.equal(check.strictOnly, true)
})

test('strict 见证把 require-no-skip 传入真实子进程', async () => {
  await withMutationFixture({ prefix: 'sage-strict-attest' }, ({ tmp }) => {
    const target = join(tmp, 'strict-args.mjs')
    writeFileSync(target, "process.exitCode = process.argv.includes('--require-no-skip') ? 0 : 7\n")
    const result = runGate(['--scope', 'sage', '--mode', 'full', '--require-no-skip', '--attest', target, '--json'])
    assert.equal(result.status, 0, result.stderr)
    const report = JSON.parse(result.stdout)
    assert.equal(report.exitCode, 0)
    assert.equal(report.identical, true)
  })
})

test('裸 gate CLI 默认进入 Sage，不得静默回落 legacy', () => {
  const result = runGate(['--list', '--json'])
  assert.equal(result.status, 0, result.stderr)
  const report = JSON.parse(result.stdout)
  assert.equal(report.scope, 'sage')
  assert.deepEqual(report.checks.map((check) => check.name), REQUIRED_SAGE_CHECKS)
})

test('legacy scope 已随 Tier E 退役，显式调用必须被拒绝', () => {
  const result = runGate(['--scope', 'legacy', '--list'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /未知 scope/u)
})

test('未知 scope 被拒绝，不得静默回落到 legacy', () => {
  const result = runGate(['--scope', 'unknown', '--list'])
  assert.equal(result.status, 2)
  assert.match(result.stderr, /未知 scope/u)
})

test('根命令默认走 Sage，legacy scope 与 gate:legacy* 脚本均已移除', () => {
  const manifest = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
  assert.match(manifest.scripts.gate, /--scope sage --mode quick/u)
  assert.match(manifest.scripts['gate:full'], /--scope sage --mode full/u)
  for (const name of ['gate:legacy', 'gate:legacy:full', 'gate:legacy:strict', 'gate:legacy:list']) {
    assert.equal(manifest.scripts[name], undefined, name)
  }

  const workflow = readFileSync(join(repoRoot, '.github', 'workflows', 'gate.yml'), 'utf8')
  const workflowGateLines = workflow.split('\n').filter((line) => line.includes('node scripts/gate.mjs'))
  assert.equal(workflowGateLines.length, 4)
  for (const line of workflowGateLines) assert.match(line, /--scope sage/u)
})

// Run the actual registry callbacks, not a second imitation registration.
test('BR-01 Sage 注册真实执行准入与 selftest', () => {
  const checks = checksForScope('sage')
  for (const name of ['billing-desktop-reuse-admission', 'billing-desktop-reuse-admission-selftest']) {
    const check = checks.find((entry) => entry.name === name)
    assert.ok(check, name)
    const result = check.run()
    assert.equal(result.passed, true, result.violations.join('\n'))
  }
})

test('仓库不跟踪任何 .scratch 文件，.gitignore 不保留 .scratch 白名单例外', () => {
  const tracked = spawnSync('git', ['ls-files', '.scratch/**'], { cwd: repoRoot, encoding: 'utf8' })
  assert.equal(tracked.status, 0, tracked.stderr)
  assert.equal(tracked.stdout.trim(), '')

  const gitignore = readFileSync(join(repoRoot, '.gitignore'), 'utf8')
  const whitelistExceptions = gitignore
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^!\.scratch(?:\/|$)/u.test(line))
  assert.deepEqual(whitelistExceptions, [])
})

const DENIED_ENTITLEMENTS = new Set([
  'com.apple.security.get-task-allow',
  'com.apple.security.app-sandbox',
  'com.apple.security.cs.allow-dyld-environment-variables',
])

function parseEntitlementsPlistRows(plistText) {
  const rows = new Map()
  const pattern = /<key>([^<]+)<\/key>\s*<(true|false)\s*\/>/gu
  for (const match of plistText.matchAll(pattern)) {
    const key = match[1].trim()
    if (rows.has(key)) return { rows, duplicate: key }
    rows.set(key, match[2])
  }
  return { rows, duplicate: null }
}

function parseEntitlementsAllowlistRows(docText) {
  const rows = []
  for (const line of docText.split('\n')) {
    if (!line.startsWith('|')) continue
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim())
    if (cells.length < 3) continue
    const keyMatch = /^`(com\.apple\.security\.[A-Za-z0-9.-]+)`$/u.exec(cells[0])
    const valueMatch = /^`(true|false)`$/u.exec(cells[1])
    if (keyMatch !== null && valueMatch !== null) {
      rows.push({ key: keyMatch[1], value: valueMatch[1], rationale: cells[2] })
    }
  }
  return rows
}

function checkEntitlementsAllowlist({ plistText, docText }) {
  const violations = []
  const { rows: plistRows, duplicate } = parseEntitlementsPlistRows(plistText)
  const docRows = parseEntitlementsAllowlistRows(docText)
  if (duplicate !== null) violations.push(`entitlements.plist 重复键：${duplicate}`)
  if (plistRows.size === 0) violations.push('entitlements.plist 射程为空，不得真空判绿（P-02）')
  if (docRows.length === 0) violations.push('allowlist 文档未解析到任何权限行，不得真空判绿（P-02）')
  const docMap = new Map(docRows.map((row) => [row.key, row]))
  for (const [key, value] of plistRows) {
    const docRow = docMap.get(key)
    if (docRow === undefined) {
      violations.push(`entitlements.plist 的权限 ${key} 未在 allowlist 文档登记`)
      continue
    }
    if (docRow.value !== value) {
      violations.push(`entitlements.plist 中 ${key}=${value} 与 allowlist 文档登记值 ${docRow.value} 不一致`)
    }
    if (docRow.rationale.length < 8) violations.push(`allowlist 文档中 ${key} 缺少最小权限理由`)
    if (DENIED_ENTITLEMENTS.has(key)) violations.push(`entitlements.plist 包含明确禁止的权限：${key}`)
  }
  for (const row of docRows) {
    if (!plistRows.has(row.key)) violations.push(`allowlist 文档登记的 ${row.key} 不在 packaging-sage/entitlements.plist 中`)
  }
  return { passed: violations.length === 0, violations }
}

test('macOS entitlements allowlist 与 packaging-sage/entitlements.plist 逐项一致', () => {
  const plistText = readFileSync(join(repoRoot, 'packaging-sage', 'entitlements.plist'), 'utf8')
  const docText = readFileSync(join(repoRoot, 'docs', 'security', 'macos-entitlements-allowlist.md'), 'utf8')
  const result = checkEntitlementsAllowlist({ plistText, docText })
  assert.equal(result.passed, true, result.violations.join('\n'))
  const { rows } = parseEntitlementsPlistRows(plistText)
  assert.deepEqual([...rows.entries()], [
    ['com.apple.security.cs.allow-jit', 'true'],
    ['com.apple.security.cs.allow-unsigned-executable-memory', 'true'],
    ['com.apple.security.cs.disable-library-validation', 'true'],
  ])
})

test('entitlements allowlist 反向自测：缺项、多项、值漂移与禁止权限必判红', () => {
  const plistText = readFileSync(join(repoRoot, 'packaging-sage', 'entitlements.plist'), 'utf8')
  const docText = readFileSync(join(repoRoot, 'docs', 'security', 'macos-entitlements-allowlist.md'), 'utf8')

  const missingDocKey = docText.replace(/^\| `com\.apple\.security\.cs\.allow-jit`.*$/mu, '')
  assert.equal(checkEntitlementsAllowlist({ plistText, docText: missingDocKey }).passed, false)

  const extraDocKey = `${docText}\n| \`com.apple.security.cs.allow-unsigned-executable-memory\` | \`true\` | x |\n| \`com.apple.security.cs.debugger\` | \`true\` | 未登记的额外权限 |\n`
  assert.equal(checkEntitlementsAllowlist({ plistText, docText: extraDocKey }).passed, false)

  const valueDrift = `${docText.replace(/`com\.apple\.security\.cs\.allow-jit` \| `true`/u, '`com.apple.security.cs.allow-jit` | `false`')}`
  assert.equal(checkEntitlementsAllowlist({ plistText, docText: valueDrift }).passed, false)

  const deniedPlist = plistText.replace('</dict>', '\t<key>com.apple.security.get-task-allow</key>\n\t<false/>\n</dict>')
  assert.equal(checkEntitlementsAllowlist({ plistText: deniedPlist, docText }).passed, false)

  assert.equal(checkEntitlementsAllowlist({ plistText: '', docText: '' }).passed, false)
})
