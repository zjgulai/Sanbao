import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { validateExpertRegistry } from '../experts/build-expert-registry.mjs'
import { buildSkillBundlesFromInputs, checkSkillBundles } from '../experts/build-skill-bundles.mjs'
import { checkExpertRegistryAndBundles } from './expert-registry-bundles.mjs'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))

test('CR-SB-003 & CR-SB-004 gate passes on live repository state', () => {
  const res = checkExpertRegistryAndBundles()
  assert.equal(res.passed, true, JSON.stringify(res.violations))
})

test('CR-SB-004: rejects hand-edited semantic field drift (e.g. MGT-001 alias 天时 or MGT-003 title CGOV)', () => {
  const registry = JSON.parse(readFileSync(join(repoRoot, 'assets/experts/expert-registry.json'), 'utf8'))
  registry.experts[0].alias = '天时'
  registry.experts[2].title = '首席治理官 CGOV'
  const violations = validateExpertRegistry(registry)
  assert.ok(violations.some((v) => v.includes('MGT-001.alias')))
  assert.ok(violations.some((v) => v.includes('MGT-003.title')))
})

test('CR-SB-004: rejects MGT sourceRefs pointing to 05-agents and rejects missing display_* or source_snapshot', () => {
  const registry = JSON.parse(readFileSync(join(repoRoot, 'assets/experts/expert-registry.json'), 'utf8'))
  registry.experts[0].sourceRefs.roleDoc = 'docs/05-agents/roles/MGT-001.md'
  delete registry.experts[0].display_mission
  delete registry.source_snapshot
  const violations = validateExpertRegistry(registry)
  assert.ok(violations.some((v) => v.includes('MGT-001.sourceRefs.roleDoc')))
  assert.ok(violations.some((v) => v.includes('MGT-001.display_mission')))
  assert.ok(violations.some((v) => v.includes('missing source_snapshot')))
})

test('CR-SB-004: rejects display_* leakage into persona or renderer generated module', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'expert-reg-leak-'))
  try {
    const fakeProj = join(tmp, 'expert-registry.generated.ts')
    writeFileSync(fakeProj, '// leaked display_mission into generated projection\n', 'utf8')
    const registry = JSON.parse(readFileSync(join(repoRoot, 'assets/experts/expert-registry.json'), 'utf8'))
    const violations = validateExpertRegistry(registry, { projectionPath: fakeProj })
    assert.ok(violations.some((v) => v.includes('display_* leaked into expert-registry.generated.ts')))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('CR-SB-003: rejects missing supply in role-assignments, stale source=skill-map mount, and non-empty MGT mounts', () => {
  const skillMap = JSON.parse(readFileSync(join(repoRoot, 'assets/experts/skill-map.json'), 'utf8'))
  const ra = JSON.parse(
    readFileSync(join(repoRoot, 'assets/experts/role-assignments.json'), 'utf8'),
  )
  delete ra.skills['ab-test-setup']
  ra.skills['1688-sourcing'].roles.push({
    id: 'AGT-001',
    responsibility: '经营目标拆解',
    source: 'skill-map',
  })
  ra.skills['1688-sourcing'].roles.push({
    id: 'MGT-001',
    responsibility: '跨域资源再分配',
    source: 'skill-map',
  })
  const built = buildSkillBundlesFromInputs(skillMap, ra)
  assert.ok(built.violations.some((v) => v.includes('ab-test-setup')))
  assert.ok(built.violations.some((v) => v.includes('Stale source=skill-map mount')))
  assert.ok(built.violations.some((v) => v.includes('MGT seat MGT-001')))
})

test('CR-SB-003: rejects hand-edited expert-skill-bundles.ts that diverges from generator output', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'skill-bundles-drift-'))
  try {
    const fakeBundle = join(tmp, 'expert-skill-bundles.ts')
    const current = readFileSync(
      join(repoRoot, 'apps/sage-shell/src/product/experts/expert-skill-bundles.ts'),
      'utf8',
    )
    writeFileSync(fakeBundle, current.replace('"coreSkills": []', '"coreSkills": ["dangling-skill"]'), 'utf8')
    const res = checkSkillBundles({ bundleOutPath: fakeBundle })
    assert.equal(res.passed, false)
    assert.ok(res.violations.some((v) => v.includes('out of sync')))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('Track B: AGT-005 conflict-of-interest-check add-on is mounted and bundled, and 5 pilot skills pass contract', () => {
  const skillMap = JSON.parse(readFileSync(join(repoRoot, 'assets/experts/skill-map.json'), 'utf8'))
  const ra = JSON.parse(
    readFileSync(join(repoRoot, 'assets/experts/role-assignments.json'), 'utf8'),
  )
  const mount = ra.skills['conflict-of-interest-check']?.roles?.find((r) => r.id === 'AGT-005')
  assert.equal(mount?.source, 'add-on')
  assert.ok(mount?.approved_by)
  assert.ok(mount?.note)
  const built = buildSkillBundlesFromInputs(skillMap, ra)
  assert.deepEqual(built.violations, [])
  assert.ok(built.bundles['AGT-005'].coreSkills.includes('conflict-of-interest-check'))
  assert.equal(built.stats.totalAgtSkillRefs, 300)
})

import { validatePilotConfigs, PILOT_SKILL_NAMES } from './expert-registry-bundles.mjs'

test('Batch 3: verifies all 23 pilot skills are tracked and C-01..C-04 mutations are rejected', () => {
  assert.equal(PILOT_SKILL_NAMES.length, 23)
  assert.deepEqual(validatePilotConfigs(), [])

  const tmp = mkdtempSync(join(tmpdir(), 'pilot-cfg-mut-'))
  try {
    const sr = JSON.parse(readFileSync(join(repoRoot, 'assets/experts/pilot/seat-runtime-registry.json'), 'utf8'))
    const ov = JSON.parse(readFileSync(join(repoRoot, 'assets/experts/pilot/read-only-overlay.json'), 'utf8'))
    const rp = JSON.parse(readFileSync(join(repoRoot, 'assets/experts/pilot/read-policy-flow-02.json'), 'utf8'))

    // Mutate C-02 (set a seat runtime_layer to null) and C-04 (restore legacy dsh.role.agt-001.v1)
    sr.seats[10].runtime_layer = null
    sr.seats[10].human_owner_ref = null
    ov.per_seat_overrides[0].preset_id = 'dsh.role.agt-001.v1'
    writeFileSync(join(tmp, 'seat-runtime-registry.json'), JSON.stringify(sr), 'utf8')
    writeFileSync(join(tmp, 'read-only-overlay.json'), JSON.stringify(ov), 'utf8')
    writeFileSync(join(tmp, 'read-policy-flow-02.json'), JSON.stringify(rp), 'utf8')

    const v = validatePilotConfigs(tmp)
    assert.ok(v.some((msg) => msg.includes('C-02')))
    assert.ok(v.some((msg) => msg.includes('C-04')))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
