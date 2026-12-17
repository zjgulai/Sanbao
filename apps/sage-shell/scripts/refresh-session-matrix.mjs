/** ADR-0326 refresh for the schedule generation (v3): a cross-generation re-observation.
 *
 *  When the runtime component set moves (overlay patch bytes, artifact set) without any
 *  publication face moving, the requirement and registry snapshots stay byte-identical and
 *  only the MATRIX pairings + the recorded re-observation fixture move. This runner takes a
 *  fresh inventory-probe recording (--fixture, default test/support/reobs-runtime-inventory.json),
 *  re-pairs the four shipped rules onto the recomputed semantics, and — only with --write —
 *  replaces the matrix bundle and the fixture.
 *
 *  Self-checks (every path, write or dry): generation shape, fixture face freshness,
 *  declared==derived capability face, re-parse + round-trip, and the 9-operation
 *  target/registry admission dry-runs over the real ports against the NEW observation.
 *
 *  Usage (from apps/sage-shell):
 *    ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron scripts/refresh-session-matrix.mjs [--fixture path] [--write]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const shellRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const lib = (relative) => import(`file://${join(shellRoot, 'lib', relative)}`)

// The face derivation is the production one the inventory provider observes with (the former
// capabilityFaceOf in session-controls-publication was removed in ef6c332ab; same formula).
const { buildCapabilityDescriptors } = await lib('main/runtime/runtime-inventory-provider.js')
const {
  loadSessionPromptRequirementBundle,
  loadSessionPromptCapabilityRegistry,
  loadSessionPromptCompatibilityPublication,
  SESSION_PROMPT_MATRIX_BUNDLE_REL_PATH,
} = await lib('main/runtime/publication-bundle.js')
const { computeTargetSemanticFromRequirement } = await lib('main/runtime/target-requirement-candidate.js')
const { createSessionPromptTargetPort } = await lib('main/session/session-prompt-target.js')
const { createSessionPromptRegistryPort } = await lib('main/session/session-prompt-registry.js')
const { contentDigestOf } = await lib('main/runtime/capability-entry-derivation.js')
const { parseCapabilityRegistrySnapshot } = await lib('security/capability-registry.js')
const {
  canonicalizeCompatibilityMatrixV2,
  computeCompatibilityMatrixIdV2,
} = await lib('security/compatibility.js')
const {
  sealCompatibilityMatrixBundleV2,
  parseCompatibilityMatrixBundleV2,
} = await lib('security/compatibility-matrix-provider.js')

const write = process.argv.includes('--write')
const fixtureArgIndex = process.argv.indexOf('--fixture')
const fixtureOverride = fixtureArgIndex >= 0 ? process.argv[fixtureArgIndex + 1] : undefined
const fail = (message) => { console.error(`[refresh-session-matrix] ABORT: ${message}`); process.exit(1) }
const note = (message) => { console.log(`[refresh-session-matrix] ${message}`) }

// ---------------------------------------------------------------------------------------------
// 1) Inputs: the shipped v3 publications + the fresh re-observation.
const requirementLoad = loadSessionPromptRequirementBundle()
if (!requirementLoad.ok) fail(`requirement bundle unreadable: ${requirementLoad.reason}`)
const registryLoad = loadSessionPromptCapabilityRegistry()
if (!registryLoad.ok) fail(`registry publication unreadable: ${registryLoad.reason}`)
const matrixLoad = loadSessionPromptCompatibilityPublication()
if (!matrixLoad.ok) fail(`matrix publication unreadable: ${matrixLoad.reason}`)

const reobsPath = join(shellRoot, 'test', 'support', 'reobs-runtime-inventory.json')
const reobsReadPath = fixtureOverride === undefined ? reobsPath : resolve(fixtureOverride)
const reobs = JSON.parse(readFileSync(reobsReadPath, 'utf8'))
const descriptor = reobs.descriptor
const evidence = reobs.evidence
if (reobs.kind !== 'available' || descriptor === undefined || evidence === undefined) {
  fail('the fixture is not an available observation')
}

// Generation guard: this refresh pairs the SHIPPED schedule generation (v3): one entry, nine
// operations, four requirement entries, four rules.
const registrySealed = parseCapabilityRegistrySnapshot({
  ...registryLoad.snapshotBody,
  snapshotId: registryLoad.snapshotId,
})
if (!registrySealed.ok) fail('shipped registry snapshot does not re-parse')
const registry = registrySealed.value
const operationIds = registry.entries.flatMap((entry) => entry.operations.map((operation) => operation.operationId))
if (registry.entries.length !== 1 || operationIds.length !== 9) {
  fail(`expected the v3 registry generation (9 operations), carries ${operationIds.length}`)
}
if (requirementLoad.snapshot.entries.length !== 4) fail('expected four requirement entries')
const baseMatrix = JSON.parse(matrixLoad.bundle.artifacts[0].canonicalMatrix)
if (baseMatrix.rules.length !== 4) fail('expected four matrix rules')

// Freshness binding: the observation must carry the derived face of the shipped registry and
// must have observed THIS registry generation — anything else is a stale or foreign recording.
const derivedFace = buildCapabilityDescriptors(registry, evidence.observedAt)[0]
if (derivedFace === undefined) fail('the shipped registry yields no effective capability at the observation instant')
const observedFace = descriptor.capabilities?.[0]
if (observedFace === undefined) fail('the observation carries no capability face')
for (const key of ['version', 'artifactDigest', 'contractDigest', 'behaviorConfigurationDigest', 'registryDescriptorDigest', 'adapterMappingDigest']) {
  if (observedFace[key] !== derivedFace[key]) fail(`observed capability.${key} does not pair the shipped v3 face`)
}
if (evidence.registrySnapshotDigest !== contentDigestOf(registryLoad.snapshotId)) {
  fail('the observation bound a different registry generation')
}
if (evidence.runtimeDescriptorDigest !== descriptor.runtimeDescriptorDigest) {
  fail('the evidence does not bind its own descriptor digest')
}
note(`fresh observation OK (descriptor ${descriptor.runtimeDescriptorDigest}, observedAt ${evidence.observedAt})`)

// ---------------------------------------------------------------------------------------------
// 2) Re-pair the four rules onto the recomputed semantics. Rule identity (id/outcome/reason)
//    stays verbatim from the shipped matrix; the two digest halves move.
const requirementByRule = new Map(
  requirementLoad.snapshot.entries.map((entry) => [`rule:${entry.requirementId.slice('requirement:'.length)}-v1`, entry]),
)
const nextRules = baseMatrix.rules.map((rule) => {
  const entry = requirementByRule.get(rule.ruleId)
  if (entry === undefined) fail(`no requirement entry pairs ${rule.ruleId}`)
  const semantic = computeTargetSemanticFromRequirement(entry, descriptor)
  return {
    ruleId: rule.ruleId,
    targetSemanticDigest: semantic.targetSemanticDigest,
    runtimeDescriptorDigest: descriptor.runtimeDescriptorDigest,
    outcome: rule.outcome,
    reasonCode: rule.reasonCode,
    reason: rule.reason,
  }
})
const sealed = sealCompatibilityMatrixBundleV2({
  schemaVersion: matrixLoad.bundle.schemaVersion,
  canonicalizationVersion: matrixLoad.bundle.canonicalizationVersion,
  providerProvenanceDigest: matrixLoad.bundle.providerProvenanceDigest,
  artifacts: [{ matrixId: computeCompatibilityMatrixIdV2(canonicalizeCompatibilityMatrixV2({ ...baseMatrix, rules: nextRules })), canonicalMatrix: canonicalizeCompatibilityMatrixV2({ ...baseMatrix, rules: nextRules }) }],
})
if (!sealed.ok) fail(`matrix re-seal refused: ${sealed.code}: ${sealed.reason}`)
const nextBundle = sealed.value
note(`matrix refreshed: ${nextBundle.bundleId} (matrixId ${nextBundle.artifacts[0].matrixId})`)
for (const rule of nextRules) {
  note(`  ${rule.ruleId} -> ${rule.targetSemanticDigest}`)
}

// ---------------------------------------------------------------------------------------------
// 3) Self-checks: re-parse + the admission dry-runs over the real ports for all nine operations.
const reparsed = parseCompatibilityMatrixBundleV2({ ...nextBundle })
if (!reparsed.ok) fail(`refreshed matrix does not re-parse: ${reparsed.code}`)
const observation = { descriptor, evidence }
const targetPort = createSessionPromptTargetPort({
  bundle: { ok: true, snapshotId: requirementLoad.snapshotId, snapshot: requirementLoad.snapshot },
  now: () => evidence.observedAt,
})
const registryPort = createSessionPromptRegistryPort({
  requirementBundle: { ok: true, snapshotId: requirementLoad.snapshotId, snapshot: requirementLoad.snapshot },
  registryProvider: { read: () => JSON.parse(JSON.stringify(registry)) },
  runtimeObservation: () => observation,
})
const operations = [
  'session.send',
  'session.approval.answer', 'session.approval.withdraw',
  'session.pending.edit', 'session.pending.remove',
  'session.queue.edit', 'session.queue.remove',
  'schedule.create', 'schedule.delete',
]
for (const operation of operations) {
  const intent = { requestId: `probe:${operation}`, operation, candidate: { kind: 'active-session' }, payload: {} }
  const target = await targetPort({ intent })
  if (target.state !== 'allowed') fail(`target dry-run refused ${operation}: ${target.state}`)
  const registryResult = await registryPort({ intent })
  if (registryResult.state !== 'allowed') fail(`registry dry-run refused ${operation}: ${registryResult.state}`)
}
note('re-parse + target/registry admission dry-runs OK (9 operations)')

// ---------------------------------------------------------------------------------------------
// 4) Outputs (dry run into /tmp unless --write). Only the matrix bundle and the fixture move —
//    the requirement and registry publications stay byte-identical (their declared faces still
//    pair this observation; anything else aborts above).
const rootDir = write ? shellRoot : join('/tmp', `matrix-refresh-dry-${String(process.pid)}`)
mkdirSync(join(rootDir, 'publications'), { recursive: true })
writeFileSync(join(rootDir, SESSION_PROMPT_MATRIX_BUNDLE_REL_PATH), JSON.stringify(nextBundle, null, 2) + '\n')
if (!write) {
  // The loader wants all three artifacts beside each other in the dry tree.
  const { SESSION_PROMPT_REQUIREMENT_BUNDLE_REL_PATH, SESSION_PROMPT_CAPABILITY_REGISTRY_REL_PATH } = await lib('main/runtime/publication-bundle.js')
  writeFileSync(join(rootDir, SESSION_PROMPT_REQUIREMENT_BUNDLE_REL_PATH), readFileSync(join(shellRoot, SESSION_PROMPT_REQUIREMENT_BUNDLE_REL_PATH)))
  writeFileSync(join(rootDir, SESSION_PROMPT_CAPABILITY_REGISTRY_REL_PATH), readFileSync(join(shellRoot, SESSION_PROMPT_CAPABILITY_REGISTRY_REL_PATH)))
  writeFileSync(join(rootDir, 'publications', 'session-prompt.matrix-revocation-source.json'), readFileSync(join(shellRoot, 'publications', 'session-prompt.matrix-revocation-source.json')))
}
const writtenMatrix = loadSessionPromptCompatibilityPublication({ baseDir: rootDir })
if (!writtenMatrix.ok) fail(`written matrix does not round-trip: ${writtenMatrix.reason}`)
if (writtenMatrix.matrixId !== nextBundle.artifacts[0].matrixId) fail('round-trip moved the matrix id')
note(`round-trip OK; outputs in ${join(rootDir, 'publications')}`)

if (write) {
  // The probe output IS the fixture: write the recorded observation verbatim.
  writeFileSync(reobsPath, JSON.stringify(reobs, null, 2) + '\n')
  note(`fixture refreshed at ${reobsReadPath === reobsPath ? 'in place' : `from ${reobsReadPath}`}`)
}
note(write ? 'WRITE complete' : 'dry run complete (pass --write to land)')
