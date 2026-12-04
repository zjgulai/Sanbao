#!/usr/bin/env node

/**
 * RD-1: reconcile the three grant collections that ADR-0352 D2 describes.
 *
 * The ADR says the provisioning sample is a SUPER SET of `ACTION_AUTHORITY_TABLE`. That
 * claim has three parts, and each has drifted at least once:
 *
 *   1. every in-table operation has a matching grant (set equality on the table side);
 *   2. the remaining grants are named out-of-table operations (not silently absorbed);
 *   3. read grants (`effectClass: 'local-read'`) are a separate group evaluated by
 *      `projection-read-policy.evaluateGrant`, not by the authority table.
 *
 * Counting alone cannot catch a drift that keeps every total the same — `session.resume`
 * and `session.stop` moving from out-of-table to in-table changed the split (29+10 → 31+8)
 * while leaving 58 untouched. So this prints the three SETS and their differences, and
 * fails on a non-empty difference rather than on a mismatched count.
 *
 * Reads only. No file is written.
 */

import { readFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const TABLE_REL_PATH = 'apps/sage-shell/src/main/authority/action-authority-table.ts'
export const NOTE_REL_PATH = 'docs/notes/implemented/security/2026-10-15-fresh-root-provisioning-p0-5-t3.md'
export const READ_OPERATIONS_REL_PATH = 'apps/sage-shell/src/appservice/projection-read-admission.ts'
export const TRIAL_TEMPLATE_REL_PATH = 'apps/sage-shell/config/trial-organization-policy.template.json'
export const RECONCILE_MODULE_REL_PATH = 'apps/sage-shell/src/main/authority/organization-policy-reconcile.ts'
export const TRIAL_WITHHELD_OPERATIONS = Object.freeze(['start-attempt'])

const selfPath = fileURLToPath(import.meta.url)
const repoRoot = resolve(join(selfPath, '..', '..', '..'))

/**
 * The read grant set has a real source of truth: `PROJECTION_READ_OPERATIONS` in
 * `projection-read-admission.ts`, plus `matter.read` (selection-time). Parsing it means a
 * read grant that the runtime would never evaluate (wrong name, wrong class) is caught,
 * instead of being accepted because "read" happened to be a plausible label.
 */
export function readOperations(text) {
  const block = /export const PROJECTION_READ_OPERATIONS = \[([\s\S]*?)\] as const/.exec(text)
  if (block === null) return null
  const names = []
  for (const match of block[1].matchAll(/'([^']+)'/g)) names.push(match[1])
  return names.length === 0 ? null : new Set(names)
}

/** Top-level keys of the frozen table: two spaces, quoted name, Object.freeze. */
export function tableOperations(text) {
  const found = new Set()
  for (const line of text.split('\n')) {
    const match = /^ {2}'([^']+)': Object\.freeze\(\{/.exec(line)
    if (match !== null) found.add(match[1])
  }
  return found
}

/** The provisioning sample's grants, from the first fenced json block that carries them. */
export function noteGrants(text) {
  const block = /```json\s*(\{[\s\S]*?\})\s*```/.exec(text)
  if (block === null) return null
  let parsed
  try {
    parsed = JSON.parse(block[1])
  } catch {
    return null
  }
  const grants = Array.isArray(parsed?.grants) ? parsed.grants : null
  if (grants === null) return null
  const shaped = grants.filter((grant) => grant !== null && typeof grant === 'object'
    && typeof grant.operation === 'string' && grant.operation !== '')
  if (shaped.length !== grants.length) return null
  return shaped
}


/** The inert grant shapes the boot reconcile (ADR-0540) appends for out-of-table operations.
 *  Parses the const block in `organization-policy-reconcile.ts`; the operation names are the
 *  contract — dimensions are never evaluated, so only names are extracted. */
export function inertGrantOperations(text) {
  const block = /ORGANIZATION_POLICY_INERT_GRANT_SHAPES[^=]*=\s*Object\.freeze\(\[([\s\S]*?)\]\)/.exec(text)
  if (block === null) return null
  const names = []
  for (const match of block[1].matchAll(/operation:\s*'([^']+)'/g)) names.push(match[1])
  return names.length === 0 ? null : new Set(names)
}

export function trialGrants(text) {
  if (typeof text !== 'string' || text.trim() === '') return null
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  const grants = Array.isArray(parsed?.grants) ? parsed.grants : null
  if (grants === null) return null
  const shaped = grants.filter((grant) => grant !== null && typeof grant === 'object'
    && typeof grant.operation === 'string' && grant.operation !== '')
  if (shaped.length !== grants.length) return null
  return shaped
}

const sorted = (values) => [...values].sort()

export function reconcile({ tableText, noteText, readOperationsText, trialTemplateText, reconcileModuleText }) {
  const violations = []
  const table = tableOperations(tableText)
  if (table.size === 0) violations.push(`no operations parsed from ${TABLE_REL_PATH}`)

  const declaredReads = readOperations(readOperationsText)
  if (declaredReads === null) {
    violations.push(`no PROJECTION_READ_OPERATIONS parsed from ${READ_OPERATIONS_REL_PATH}`)
  }

  const grants = noteGrants(noteText)
  if (grants === null) {
    return {
      passed: false,
      counts: { table: table.size, grants: null, read: null, inert: null, inTable: null },
      differences: { missingGrant: [], unknownOutOfTable: [], readOverlap: [], duplicateGrant: [] },
      violations: [...violations, `no parsable grants block in ${NOTE_REL_PATH}`],
    }
  }

  const operations = grants.map((grant) => grant.operation)
  const seen = new Set()
  const duplicateGrant = new Set()
  for (const operation of operations) {
    if (seen.has(operation)) duplicateGrant.add(operation)
    seen.add(operation)
  }

  const read = new Set(grants.filter((grant) => grant.effectClass === 'local-read').map((grant) => grant.operation))
  const nonRead = new Set(grants.filter((grant) => grant.effectClass !== 'local-read').map((grant) => grant.operation))
  const inTable = new Set([...nonRead].filter((operation) => table.has(operation)))
  const outOfTable = new Set([...nonRead].filter((operation) => !table.has(operation)))

  // (1) every table operation must be covered by exactly one in-table grant.
  const missingGrant = [...table].filter((operation) => !inTable.has(operation))
  // (2) the read group is evaluated elsewhere; a read grant that ALSO sits in the table
  //     would be counted twice and hide which evaluator actually decides it.
  const readOverlap = [...read].filter((operation) => table.has(operation))
  // (3) the read group must match the runtime's own read-operation list plus the one
  //     selection-time read. A read grant the runtime never evaluates is a dead grant; a
  //     runtime read operation with no grant is a denial waiting to happen.
  const expectedReads = declaredReads === null ? null : new Set([...declaredReads, 'matter.read'])
  const readMissing = expectedReads === null ? [] : [...expectedReads].filter((operation) => !read.has(operation))
  const readExtra = expectedReads === null ? [] : [...read].filter((operation) => !expectedReads.has(operation))

  if (missingGrant.length > 0) {
    violations.push(`${missingGrant.length} table operation(s) have no grant: ${sorted(missingGrant).join(', ')}`)
  }
  if (readOverlap.length > 0) {
    violations.push(`${readOverlap.length} read grant(s) also appear in the authority table: ${sorted(readOverlap).join(', ')}`)
  }
  if (readMissing.length > 0) {
    violations.push(`${readMissing.length} runtime read operation(s) have no read grant: ${sorted(readMissing).join(', ')}`)
  }
  if (readExtra.length > 0) {
    violations.push(`${readExtra.length} read grant(s) are not runtime read operations: ${sorted(readExtra).join(', ')}`)
  }
  if (duplicateGrant.size > 0) {
    violations.push(`${duplicateGrant.size} operation(s) carry more than one grant: ${sorted(duplicateGrant).join(', ')}`)
  }
  if (inTable.size + outOfTable.size + read.size !== grants.length) {
    violations.push(`grant total ${grants.length} != in-table ${inTable.size} + out-of-table ${outOfTable.size} + read ${read.size}`)
  }

  // (4) ADR-0540: the boot reconcile's inert grant list must equal the sample's out-of-table
  //     set exactly. Before this assertion the out-of-table names lived only in the note —
  //     a fact with no code home — so a rename on either side drifted silently.
  if (reconcileModuleText !== undefined) {
    const inert = inertGrantOperations(reconcileModuleText)
    if (inert === null) {
      violations.push(`no ORGANIZATION_POLICY_INERT_GRANT_SHAPES parsed from ${RECONCILE_MODULE_REL_PATH}`)
    } else {
      const inertMissing = [...outOfTable].filter((operation) => !inert.has(operation))
      const inertExtra = [...inert].filter((operation) => !outOfTable.has(operation))
      if (inertMissing.length > 0) {
        violations.push(`reconcile inert grants missing out-of-table operation(s): ${sorted(inertMissing).join(', ')}`)
      }
      if (inertExtra.length > 0) {
        violations.push(`reconcile inert grants name operation(s) not out-of-table in the sample: ${sorted(inertExtra).join(', ')}`)
      }
    }
  }

  if (trialTemplateText !== undefined) {
    const tGrants = trialGrants(trialTemplateText)
    if (tGrants === null) {
      violations.push(`no parsable grants block in ${TRIAL_TEMPLATE_REL_PATH}`)
    } else {
      const tOps = tGrants.map((g) => g.operation)
      const tSeen = new Set()
      const tDup = new Set()
      for (const op of tOps) {
        if (tSeen.has(op)) tDup.add(op)
        tSeen.add(op)
      }
      if (tDup.size > 0) {
        violations.push(`trial template carries duplicate grant(s): ${sorted(tDup).join(', ')}`)
      }
      const tReads = new Set(tGrants.filter((g) => g.effectClass === 'local-read').map((g) => g.operation))
      const tNonReads = new Set(tGrants.filter((g) => g.effectClass !== 'local-read').map((g) => g.operation))
      const withheld = new Set(TRIAL_WITHHELD_OPERATIONS)
      const expectedTrialTable = new Set([...table].filter((op) => !withheld.has(op)))
      const tMissingTable = [...expectedTrialTable].filter((op) => !tNonReads.has(op))
      const tExtraNonRead = [...tNonReads].filter((op) => !expectedTrialTable.has(op))
      if (tMissingTable.length > 0) {
        violations.push(`trial template is missing ${tMissingTable.length} table operation(s): ${sorted(tMissingTable).join(', ')}`)
      }
      if (tExtraNonRead.length > 0) {
        violations.push(`trial template carries unexpected non-read grant(s): ${sorted(tExtraNonRead).join(', ')}`)
      }
      if (expectedReads !== null) {
        const tMissingReads = [...expectedReads].filter((op) => !tReads.has(op))
        const tExtraReads = [...tReads].filter((op) => !expectedReads.has(op))
        if (tMissingReads.length > 0) {
          violations.push(`trial template is missing ${tMissingReads.length} read grant(s): ${sorted(tMissingReads).join(', ')}`)
        }
        if (tExtraReads.length > 0) {
          violations.push(`trial template carries unexpected read grant(s): ${sorted(tExtraReads).join(', ')}`)
        }
      }
    }
  }

  return {
    passed: violations.length === 0,
    counts: {
      table: table.size,
      grants: grants.length,
      read: read.size,
      inert: outOfTable.size,
      inTable: inTable.size,
    },
    // `outOfTable` is reported as a fact, not asserted: "which operations are legitimately
    // outside the table" is a governance decision recorded in ADR-0352 D2, not something a
    // script can derive. Asserting it here would be a tautology — an out-of-table grant is
    // out-of-table by definition, so the check could never fail.
    differences: {
      missingGrant: sorted(missingGrant),
      readOverlap: sorted(readOverlap),
      readMissing: sorted(readMissing),
      readExtra: sorted(readExtra),
      duplicateGrant: sorted(duplicateGrant),
    },
    outOfTable: sorted(outOfTable),
    violations,
  }
}

export function checkPolicyGrantReconcile(root = repoRoot) {
  return reconcile({
    tableText: readFileSync(join(root, TABLE_REL_PATH), 'utf8'),
    noteText: readFileSync(join(root, NOTE_REL_PATH), 'utf8'),
    readOperationsText: readFileSync(join(root, READ_OPERATIONS_REL_PATH), 'utf8'),
    trialTemplateText: readFileSync(join(root, TRIAL_TEMPLATE_REL_PATH), 'utf8'),
    reconcileModuleText: readFileSync(join(root, RECONCILE_MODULE_REL_PATH), 'utf8'),
  })
}

function main() {
  const args = process.argv.slice(2)
  const tableArg = args.indexOf('--table')
  const noteArg = args.indexOf('--note')
  const readOpsArg = args.indexOf('--read-ops')
  const root = isAbsolute(repoRoot) ? repoRoot : resolve('.')
  const tablePath = tableArg >= 0 ? resolve(args[tableArg + 1]) : join(root, TABLE_REL_PATH)
  const notePath = noteArg >= 0 ? resolve(args[noteArg + 1]) : join(root, NOTE_REL_PATH)
  const readOpsPath = readOpsArg >= 0 ? resolve(args[readOpsArg + 1]) : join(root, READ_OPERATIONS_REL_PATH)
  const reconcileModuleArg = args.indexOf('--reconcile-module')
  const reconcileModulePath = reconcileModuleArg >= 0 ? resolve(args[reconcileModuleArg + 1]) : join(root, RECONCILE_MODULE_REL_PATH)

  // Every input the gate passes must also be passed here. An earlier version omitted the
  // read-operation list from this path only, so `node <script>` failed while the gate was
  // green — the CLI and the gate disagreed about what "reconcile" means.
  const trialPath = join(root, TRIAL_TEMPLATE_REL_PATH)
  const result = reconcile({
    tableText: readFileSync(tablePath, 'utf8'),
    noteText: readFileSync(notePath, 'utf8'),
    readOperationsText: readFileSync(readOpsPath, 'utf8'),
    trialTemplateText: readFileSync(trialPath, 'utf8'),
    reconcileModuleText: readFileSync(reconcileModulePath, 'utf8'),
  })

  process.stdout.write(`table operations:    ${result.counts.table}\n`)
  process.stdout.write(`grants total:        ${result.counts.grants}\n`)
  process.stdout.write(`  in-table:          ${result.counts.inTable}\n`)
  process.stdout.write(`  out-of-table:      ${result.counts.inert}\n`)
  process.stdout.write(`  read (local-read): ${result.counts.read}\n`)
  for (const [name, values] of Object.entries(result.differences)) {
    process.stdout.write(`${name}: ${values.length === 0 ? '(empty)' : values.join(', ')}\n`)
  }
  for (const violation of result.violations) process.stdout.write(`VIOLATION: ${violation}\n`)
  process.stdout.write(result.passed ? 'PASS\n' : 'FAIL\n')
  process.exit(result.passed ? 0 : 1)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(selfPath)) {
  main()
}
