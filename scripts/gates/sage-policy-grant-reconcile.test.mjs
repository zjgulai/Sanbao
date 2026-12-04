import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { NOTE_REL_PATH, READ_OPERATIONS_REL_PATH, RECONCILE_MODULE_REL_PATH, TABLE_REL_PATH, TRIAL_TEMPLATE_REL_PATH, reconcile } from './sage-policy-grant-reconcile.mjs'

const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const tableText = readFileSync(join(repoRoot, TABLE_REL_PATH), 'utf8')
const noteText = readFileSync(join(repoRoot, NOTE_REL_PATH), 'utf8')
const readOperationsText = readFileSync(join(repoRoot, READ_OPERATIONS_REL_PATH), 'utf8')
const trialTemplateText = readFileSync(join(repoRoot, TRIAL_TEMPLATE_REL_PATH), 'utf8')
const reconcileModuleText = readFileSync(join(repoRoot, RECONCILE_MODULE_REL_PATH), 'utf8')

/**
 * Negatives mutate the SAMPLE STRUCTURALLY, not by string surgery.
 *
 * An earlier version replaced substrings inside the fenced block. Two of those
 * substitutions produced invalid JSON (a duplicated grant lost its separator; a removed
 * grant left a trailing comma). The parser then returned null, reconcile failed closed,
 * and the test passed for the wrong reason — it proved "unparsable input fails", not
 * "this drift is caught". Re-serialising a mutated object keeps every negative honest.
 */
const sampleOf = (text) => {
  const block = /```json\s*(\{[\s\S]*?\})\s*```/.exec(text)
  assert.ok(block !== null, 'the note must carry the provisioning sample')
  return JSON.parse(block[1])
}

const noteWith = (sample) => `# synthetic\n\n\`\`\`json\n${JSON.stringify(sample, null, 2)}\n\`\`\`\n`

const mutate = (change) => {
  const sample = structuredClone(sampleOf(noteText))
  change(sample.grants)
  return noteWith(sample)
}

/** The baseline must pass, otherwise every negative below proves nothing. */
test('the tracked table and provisioning sample reconcile at 64 + 2 + 22', () => {
  const result = reconcile({ tableText, noteText, readOperationsText })
  assert.equal(result.passed, true, JSON.stringify(result.violations))
  assert.equal(result.counts.table, 64)
  assert.equal(result.counts.grants, 88)
  assert.equal(result.counts.inTable, 64)
  assert.equal(result.counts.inert, 2)
  assert.equal(result.counts.read, 22)
  for (const [name, values] of Object.entries(result.differences)) {
    assert.deepEqual(values, [], `${name} must be empty`)
  }
})

/** (1) A table operation with no grant is a coverage hole the counts alone would hide. */
test('a table operation without a grant is named', () => {
  const mutated = mutate((grants) => {
    const entry = grants.find((grant) => grant.operation === 'start-attempt')
    assert.ok(entry !== undefined)
    entry.operation = 'start-attempt-renamed'
  })
  const result = reconcile({ tableText, noteText: mutated, readOperationsText })
  assert.equal(result.passed, false)
  assert.ok(result.differences.missingGrant.includes('start-attempt'), JSON.stringify(result.differences))
  assert.ok(result.violations.some((line) => line.includes('have no grant')))
})

/** (2) Two grants for one operation must not silently inflate the total. */
test('a duplicated operation is named and fails', () => {
  const mutated = mutate((grants) => {
    const entry = grants.find((grant) => grant.operation === 'generic-action')
    assert.ok(entry !== undefined)
    grants.push(structuredClone(entry))
  })
  const result = reconcile({ tableText, noteText: mutated, readOperationsText })
  assert.equal(result.passed, false)
  assert.ok(result.differences.duplicateGrant.includes('generic-action'), JSON.stringify(result.differences))
})

/** (3) A read grant graded as a write grant leaves the read group short. */
test('flipping a read grant to a write grant breaks the split', () => {
  const mutated = mutate((grants) => {
    const entry = grants.find((grant) => grant.operation === 'matter.read')
    assert.ok(entry !== undefined)
    entry.effectClass = 'external-read'
  })
  const result = reconcile({ tableText, noteText: mutated, readOperationsText })
  assert.equal(result.passed, false)
  assert.equal(result.counts.read, 21)
  assert.ok(result.differences.readMissing.includes('matter.read'), JSON.stringify(result.differences))
})

/** (4) The old split (29 + 10) must not reconcile, even though the grant total stays 86. */
test('the pre-RD-1 split cannot pass, even with the same total', () => {
  const mutated = mutate((grants) => {
    for (const operation of ['session.stop', 'session.resume']) {
      const entry = grants.find((grant) => grant.operation === operation)
      assert.ok(entry !== undefined, `${operation} must be present in the baseline sample`)
      entry.operation = `${operation}.legacy`
    }
  })
  const result = reconcile({ tableText, noteText: mutated, readOperationsText })
  assert.equal(result.passed, false)
  assert.equal(result.counts.grants, 88)
  assert.ok(result.differences.missingGrant.includes('session.stop'), JSON.stringify(result.differences))
  assert.ok(result.differences.missingGrant.includes('session.resume'), JSON.stringify(result.differences))
})

/** (5) Dropping a grant entirely must be caught as a missing table operation. */
test('a removed grant is caught', () => {
  const mutated = mutate((grants) => {
    const index = grants.findIndex((grant) => grant.operation === 'create-matter')
    assert.ok(index >= 0)
    grants.splice(index, 1)
  })
  const result = reconcile({ tableText, noteText: mutated, readOperationsText })
  assert.equal(result.passed, false)
  assert.equal(result.counts.grants, 87)
  assert.ok(result.differences.missingGrant.includes('create-matter'))
})

/** (6) A read grant the runtime never evaluates is a dead grant. */
test('an invented read grant is named', () => {
  const mutated = mutate((grants) => {
    grants.push({ roleRef: 'role:owner', operation: 'session.made-up.read', actionScope: 'projection.read', effectClass: 'local-read', requiresDecision: false })
  })
  const result = reconcile({ tableText, noteText: mutated, readOperationsText })
  assert.equal(result.passed, false)
  assert.ok(result.differences.readExtra.includes('session.made-up.read'), JSON.stringify(result.differences))
})

/** (7) An unparsable sample must fail closed rather than report zero grants as success. */
test('a missing grants block fails closed', () => {
  const result = reconcile({ tableText, noteText: '# no sample here', readOperationsText })
  assert.equal(result.passed, false)
  assert.equal(result.counts.grants, null)
})

/** (8) An empty table must fail closed rather than reconcile trivially. */
test('an empty authority table fails closed', () => {
  const result = reconcile({ tableText: '// no table', noteText, readOperationsText })
  assert.equal(result.passed, false)
  assert.equal(result.counts.table, 0)
})

/** (9) The shipped trial template reconciles with the table (64 in-table non-read + 2 withheld + 22 read; 2 of the 64 in-table ops stay out) and catches drift. */
test('the shipped trial template reconciles and catches missing or forbidden grants', () => {
  const pass = reconcile({ tableText, noteText, readOperationsText, trialTemplateText })
  assert.equal(pass.passed, true, JSON.stringify(pass.violations))

  const parsed = JSON.parse(trialTemplateText)
  assert.equal(parsed.grants.length, 85)

  const dropped = structuredClone(parsed)
  dropped.grants = dropped.grants.filter((g) => g.operation !== 'session.stop')
  const failDropped = reconcile({ tableText, noteText, readOperationsText, trialTemplateText: JSON.stringify(dropped) })
  assert.equal(failDropped.passed, false)
  assert.ok(failDropped.violations.some((v) => v.includes('session.stop')))

  const withWithheld = structuredClone(parsed)
  withWithheld.grants.push({ roleRef: 'role:owner', operation: 'start-attempt', actionScope: 'shopify.orders.read', effectClass: 'external-read', requiresDecision: true })
  const failWithheld = reconcile({ tableText, noteText, readOperationsText, trialTemplateText: JSON.stringify(withWithheld) })
  assert.equal(failWithheld.passed, false)
  assert.ok(failWithheld.violations.some((v) => v.includes('start-attempt')))
})

/** (10) ADR-0540: the reconcile module's inert grant list must equal the sample's
 *  out-of-table set — a rename on either side must fail, not drift silently. */
test('the boot reconcile inert grants match the sample out-of-table set', () => {
  const pass = reconcile({ tableText, noteText, readOperationsText, reconcileModuleText })
  assert.equal(pass.passed, true, JSON.stringify(pass.violations))

  const missing = reconcileModuleText.replace(/operation: 'generic-action',/, "operation: 'generic-action-renamed',")
  assert.notEqual(missing, reconcileModuleText)
  const failMissing = reconcile({ tableText, noteText, readOperationsText, reconcileModuleText: missing })
  assert.equal(failMissing.passed, false)
  assert.ok(failMissing.violations.some((v) => v.includes('generic-action')), JSON.stringify(failMissing.violations))

  const unparsable = reconcile({ tableText, noteText, readOperationsText, reconcileModuleText: '// empty' })
  assert.equal(unparsable.passed, false)
  assert.ok(unparsable.violations.some((v) => v.includes('INERT_GRANT_SHAPES')))
})
