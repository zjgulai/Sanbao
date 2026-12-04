/** T05-mid step 9 (ADR-0288): the persistence step — pre-write re-verification, the domain
 *  attempt event, and the atomic evaluation-evidence append over the Sage-owned store.
 *
 *  The happy path is a REAL end-to-end run: a domain-built matter history (create → revision
 *  entered with the session.prompt policy) is seeded into a temporary sqlite store; the evidence
 *  is built through the real codec from the real re-observation fixture and a test-local matrix
 *  publication; the port then re-verifies, authors the attempt through the domain kernel, and
 *  appends event + evidence in one transaction that is reopened and replayed afterwards. */
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createActiveMatterContext } from '../src/main/matter/active-matter-context.js'
import { createSessionPromptPersistencePort } from '../src/main/session/session-prompt-persistence.js'
import { ACTION_AUTHORITY_TABLE } from '../src/main/authority/action-authority-table.js'
import { createSessionPromptAttemptStore } from '../src/main/session/session-prompt-attempt-store.js'
import { buildSessionPromptEvaluationEvidence } from '../src/main/session/session-prompt-evaluation-evidence.js'
import { loadSessionPromptRequirementBundle } from '../src/main/runtime/publication-bundle.js'
import {
  createBusinessMatter,
  enterEvidence,
  projectBusinessMatter,
} from '../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import {
  openBusinessMatterEventStore,
  type BusinessMatterEventStore,
} from '../src/persistence/business-matter-event-store.js'
import {
  createBundledCompatibilityMatrixProviderV2,
  sealCompatibilityMatrixBundleV2,
  sealCompatibilityMatrixRevocationSourceV2,
} from '../src/security/compatibility-matrix-provider.js'
import {
  canonicalizeCompatibilityMatrixV2,
  computeCompatibilityMatrixIdV2,
  type CompatibilityMatrixV2,
  type RuntimeDescriptorV2,
  type RuntimeInventoryEvidenceV2,
} from '../src/security/compatibility.js'
import { resolveSagePaths } from '../src/profile/paths.js'
import type { RuntimeEffectiveObservation } from '../src/protocol.js'

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url))
const MATTER_ID = 'matter:sage.persist-1'
const REVISION_ID = 'revision:sage.persist-1'
const ATTEMPT_ID = 'attempt:sage.persist-fixture-1'
const EVALUATION_ID = 'evaluation:sage.persist-fixture-1'
const RULE_ID = 'rule:sage-session-prompt-v1'
const TARGET_SEMANTIC_DIGEST = 'urn:sage:target-semantic:sha256:1a14024e1ad4fdbb094438f53602d5fe32093bad61717ddcf922f7d5b41e8b0e'

const reobs = JSON.parse(readFileSync(join(APP_ROOT, 'test/support/reobs-runtime-inventory.json'), 'utf8')) as {
  kind: string
  descriptor: RuntimeDescriptorV2
  evidence: RuntimeInventoryEvidenceV2
}

const OBSERVED: RuntimeEffectiveObservation = {
  kind: 'observed',
  defaultPresetId: 'preset:sage-default',
  presets: [{ id: 'preset:sage-default', isDefault: true }],
}

const cleanups: Array<() => void | Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

/** A deterministic 64-hex placeholder for fields whose FORM the codec checks and whose truth
 *  lives in other suites (provenance/intent digests); real values here come from the fixtures. */
function hexPlaceholder(seed: string): string {
  let hash = 0xcbf29ce4
  for (const char of seed) hash = ((hash ^ char.charCodeAt(0)) * 0x01000193) >>> 0
  return hash.toString(16).padStart(8, '0').repeat(8)
}

/** A test-local matrix publication: the REAL stable pair, with a window covering the observed
 *  evidence instant (the shipped publication window starts 2026-10-11 by owner decision). */
function testPublication() {
  const matrix: CompatibilityMatrixV2 = {
    schemaVersion: 'sage.compatibility-matrix.v2',
    canonicalizationVersion: 'sage.compatibility-canonical-json.v2',
    semanticVersion: '2.0.0',
    targetContractVersion: 'sage.compatibility-target-semantic.v2',
    runtimeContractVersion: 'sage.runtime-descriptor.v2',
    issuer: { identity: 'authority:sage-compatibility', version: '2.0.0', digest: `sha256:${'a'.repeat(64)}` },
    // ADR-0326: mirrors the shipped window and always covers the recorded evidence instant.
    validFrom: '2026-10-11T00:00:00.000Z',
    expiresAt: '2027-10-11T00:00:00.000Z',
    rules: [{
      ruleId: RULE_ID,
      targetSemanticDigest: TARGET_SEMANTIC_DIGEST,
      runtimeDescriptorDigest: reobs.descriptor.runtimeDescriptorDigest,
      outcome: 'equivalent',
      reasonCode: 'owner-approved-exact-pair',
      reason: 'test window covering the observed evidence instant',
    }],
  }
  const canonicalMatrix = canonicalizeCompatibilityMatrixV2(matrix)
  const sealed = sealCompatibilityMatrixBundleV2({
    schemaVersion: 'sage.compatibility-matrix-bundle.v2',
    canonicalizationVersion: 'sage.compatibility-matrix-bundle-canonical-json.v2',
    providerProvenanceDigest: `sha256:${'b'.repeat(64)}`,
    artifacts: [{ matrixId: computeCompatibilityMatrixIdV2(canonicalMatrix), canonicalMatrix }],
  })
  if (!sealed.ok) throw new Error(sealed.reason)
  const revocation = sealCompatibilityMatrixRevocationSourceV2({
    schemaVersion: 'sage.compatibility-matrix-revocation-source.v2',
    canonicalizationVersion: 'sage.compatibility-matrix-revocation-canonical-json.v2',
    createdAt: '2026-10-10T00:00:00.000Z',
    sourceProvenanceDigest: `sha256:${'c'.repeat(64)}`,
    entries: [],
  })
  if (!revocation.ok) throw new Error(revocation.reason)
  const publication = {
    ok: true as const,
    provider: createBundledCompatibilityMatrixProviderV2(sealed.value, revocation.value),
    bundleId: sealed.value.bundleId,
    matrixId: sealed.value.artifacts[0]!.matrixId,
    revocationSourceId: revocation.value.sourceId,
    bundle: sealed.value,
    revocationSource: revocation.value,
  }
  return { publication, revocation: revocation.value }
}

async function temporaryRoot(name: string): Promise<{ root: string, home: string }> {
  const container = await mkdtemp(join(await realpath(tmpdir()), `sage-persist-${name}-`))
  const root = join(container, 'Sage')
  const home = join(container, 'home')
  await mkdir(home, { mode: 0o700 })
  await mkdir(join(root, 'data', 'business-matter'), { mode: 0o700, recursive: true })
  cleanups.push(() => rm(container, { recursive: true, force: true }))
  return { root, home }
}

function openRawStore(root: string, home: string): BusinessMatterEventStore {
  const store = openBusinessMatterEventStore({
    sagePaths: resolveSagePaths({ home, root, platform: process.platform }),
    maxStreamEvents: 32,
    maxPayloadBytes: 64 * 1024,
    busyTimeoutMs: 75,
    clock: () => '2026-10-10T15:00:00.000Z',
  })
  cleanups.push(() => store.close())
  return store
}

/** create → revision entered (the session.prompt policy declared) — the state the chain's
 *  compatibility step already requires (a store-validated revision digest). */
function matterHistory() {
  const created = createBusinessMatter({
    matterId: MATTER_ID,
    eventId: `${MATTER_ID}:created`,
    occurredAt: '2026-10-10T10:00:00Z',
    goal: 'Run the session prompt under an admitted attempt.',
    responsibleParty: { kind: 'human', roleRef: 'role:owner' },
  })
  return enterEvidence(created, {
    eventId: `${MATTER_ID}:revision-1`,
    occurredAt: '2026-10-10T10:01:00Z',
    revisionId: REVISION_ID,
    changeReason: 'Declare the bounded session.prompt action.',
    scope: 'One prompt send under the admitted chain.',
    permissionBoundary: 'No external mutation beyond the session channel.',
    dataDestination: 'Sage session channel.',
    evidence: [{
      evidenceId: 'evidence:persist-1',
      source: 'fixture:persist',
      observedAt: '2026-10-10T10:00:30Z',
      status: 'supported',
    }],
    unknowns: [],
    options: [],
    dependencies: [],
    experienceRefs: [],
    actionPolicies: [{
      actionScope: 'session.prompt',
      effectClass: 'external-write',
      requiresDecision: false,
    }],
  })
}

function seed(store: BusinessMatterEventStore): void {
  const events = encodeBusinessMatterEvents(matterHistory()).map((event) => ({
    matterId: event.matterId,
    eventId: event.eventId,
    eventType: event.eventType,
    eventSchemaVersion: event.eventSchemaVersion,
    occurredAt: event.occurredAt,
    payloadBytes: event.payloadBytes.slice(),
  }))
  const result = store.append({
    matterId: MATTER_ID,
    expectedVersion: { kind: 'not-exists' },
    appendId: 'seed:persist-1',
    events,
  })
  if (result.kind !== 'appended') throw new Error(`seed failed: ${result.kind}`)
}

/** The evidence the compatibility step would have admitted, built through the real codec. */
function buildEvidence(
  publication: ReturnType<typeof testPublication>,
  revisionDigest: string,
  identity: { readonly requestId: string, readonly actionScope: string } = { requestId: 'persist-fixture-1', actionScope: 'session.prompt' },
) {
  const matrixResult = publication.publication.provider.resolve({
    schemaVersion: 'sage.compatibility-matrix-provider-request.v2',
    targetSemanticDigest: TARGET_SEMANTIC_DIGEST,
    runtimeDescriptorDigest: reobs.descriptor.runtimeDescriptorDigest,
    evaluatedAt: reobs.evidence.observedAt,
    matrixId: publication.publication.matrixId,
  })
  if (matrixResult.kind !== 'available') throw new Error('test publication must resolve')

  const built = buildSessionPromptEvaluationEvidence({
    evaluationId: `evaluation:sage.${identity.requestId}`,
    attemptId: `attempt:sage.${identity.requestId}`,
    matterId: MATTER_ID,
    revisionId: REVISION_ID,
    revisionDigest,
    actionScope: identity.actionScope,
    actionIntentDigest: `sha256:${hexPlaceholder('intent')}`,
    targetSemanticDigest: TARGET_SEMANTIC_DIGEST,
    targetEvidenceDigest: `urn:sage:target-evidence:sha256:${hexPlaceholder('target-evidence')}`,
    runtimeDescriptorDigest: reobs.descriptor.runtimeDescriptorDigest,
    inventoryEvidenceDigest: reobs.evidence.inventoryEvidenceDigest,
    inventoryProviderProvenanceDigest: reobs.evidence.mainObservationProvenanceDigest,
    targetProviderProvenanceDigest: `sha256:${hexPlaceholder('target-provenance')}`,
    matrixResult,
    matchedRuleId: RULE_ID,
    matrixProviderProvenanceDigest: matrixResult.providerProvenanceDigest,
    evaluatedAt: reobs.evidence.observedAt,
    revocationSource: publication.revocation,
  })
  if (!built.ok) throw new Error(built.reason)
  return { matrixResult, evidence: built.evidence }
}

const CONTEXT = {
  scope: 'request' as const,
  callerBindingRef: 'caller:session-core',
  sessionRef: 'session:active',
  matterRef: MATTER_ID,
  revisionRef: REVISION_ID,
  generation: '7',
}

function requestWith(
  evidence: unknown,
  intent: { readonly requestId?: string, readonly operation?: string, readonly payload?: Readonly<Record<string, unknown>> } = {},
) {
  return {
    intent: {
      family: 'session-core',
      requestId: intent.requestId ?? 'persist-fixture-1',
      operation: intent.operation ?? 'session.send',
      candidate: { kind: 'matter', matterRef: MATTER_ID },
      payload: intent.payload ?? { text: 'run' },
    },
    correlation: 'caller:session-core',
    caller: { bindingRef: 'caller:session-core' },
    context: CONTEXT,
    candidateMatch: { candidateRef: 'matter:active' },
    identityPolicy: { decisionRef: 'decision:fixture', actorScopeRef: 'actor:local' },
    target: { targetRef: 'target:fixture' },
    compatibility: {
      evaluationRef: `urn:sage:compatibility-evaluation:v1:${hexPlaceholder('evaluation')}`,
      outcome: 'equivalent',
      evidence,
    },
    registry: {
      mappingRef: 'mapping:urn:sage:capability-registry:sha256:f2df5963780c0868769343cf94147a02e49527e83f8ef49e32a277830aacb411'
        + ':sha256:0b6e398d0a88bf9a82dcfd00c2753cee99b5fd5e6dca64b950f917add7087c25',
    },
    preflight: { preflightRef: 'urn:sage:preflight:v1:fixture' },
  } as never
}

function assemblePort(options: {
  readonly root: string
  readonly home: string
  readonly publication?: ReturnType<typeof testPublication>['publication']
  readonly readContext?: () => unknown
  readonly readIdentitySession?: () => unknown
  readonly readFrame?: () => unknown
  readonly runtimeEffective?: () => unknown
  readonly readSendState?: (() => unknown) | null
  readonly readObservedTurnEndEdge?: () => Promise<string | null | undefined>
  readonly attempts?: ReturnType<typeof createSessionPromptAttemptStore>
}) {
  const paths = resolveSagePaths({ home: options.home, root: options.root, platform: process.platform })
  const attempts = options.attempts ?? createSessionPromptAttemptStore({ sagePaths: paths })
  cleanups.push(() => attempts.close())
  const publication = options.publication ?? testPublication().publication
  const requirementBundle = loadSessionPromptRequirementBundle()
  if (!requirementBundle.ok) throw new Error(requirementBundle.reason)
  return createSessionPromptPersistencePort({
    requirementBundle,
    publication,
    attempts,
    readContext: (options.readContext ?? (() => ({
      sessionRef: 'session:active',
      matterRef: MATTER_ID,
      revisionRef: REVISION_ID,
      contextGeneration: 7,
      frameGeneration: 7,
    }))) as never,
    readIdentitySession: (options.readIdentitySession ?? (() => ({ sessionRef: 'session:active' }))) as never,
    readFrame: (options.readFrame ?? (() => ({ generation: 7, ready: true, contaminated: false }))) as never,
    runtimeEffective: (options.runtimeEffective ?? (() => OBSERVED)) as never,
    ...(options.readSendState === null ? {} : { readSendState: (options.readSendState ?? (() => ({ state: 'no-session', execution: 'idle', paused: false, pending: [] }))) as never }),
    readObservedTurnEndEdge: options.readObservedTurnEndEdge ?? (async () => '4:completed'),
    now: () => '2026-10-10T15:00:00.000Z',
  })
}

async function seededHarness(name: string) {
  const { root, home } = await temporaryRoot(name)
  const raw = openRawStore(root, home)
  seed(raw)
  const revisionDigest = raw.readRevisionDigest(MATTER_ID, REVISION_ID)
  if (revisionDigest === undefined) throw new Error('seeded revision must have a digest')
  const publication = testPublication()
  const { evidence } = buildEvidence(publication, revisionDigest)
  /** A request of another operation, with evidence minted for that same request identity. */
  const requestFor = (
    requestId: string,
    operation: string,
    actionScope: string,
    payload: Readonly<Record<string, unknown>> = {},
  ) => requestWith(
    buildEvidence(publication, revisionDigest, { requestId, actionScope }).evidence,
    { requestId, operation, payload },
  )
  return { root, home, raw, publication, evidence, revisionDigest, requestFor }
}

describe('the real persistence step (ADR-0288)', () => {
  it('re-verifies, authors the domain attempt, and appends event plus evidence in one transaction', async () => {
    const harness = await seededHarness('happy')
    const port = assemblePort({ root: harness.root, home: harness.home, publication: harness.publication.publication })
    expect(await port(requestWith(harness.evidence))).toEqual({
      state: 'allowed',
      value: {
        operationRef: 'operation:sage.persist-fixture-1',
        dispatchRef: 'dispatch:sage.persist-fixture-1',
      },
    })

    // Reopen: the attempt is in the domain stream with the requirement's execution face, and the
    // evidence is loadable and replays against its historical matrix.
    const reopened = openRawStore(harness.root, harness.home)
    const loaded = reopened.load(MATTER_ID)
    expect(loaded.kind).toBe('loaded')
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    const projection = projectBusinessMatter(loaded.matter)
    expect(projection.attempts.map((attempt) => attempt.attemptId)).toEqual([ATTEMPT_ID])
    // ADR-0296: the closure baseline read at persist time rides the attempt record itself.
    expect(projection.attempts[0]?.observedTurnEndEdge).toBe('4:completed')
    const requirement = loadSessionPromptRequirementBundle()
    if (!requirement.ok) throw new Error(requirement.reason)
    const declared = requirement.snapshot.entries[0]!
    expect(projection.attempts[0]?.executionSnapshot.provider.identity).toBe(declared.provider.identity)
    expect(projection.attempts[0]?.executionSnapshot.capabilities[0]?.identity).toBe('capability:sage.session-prompt')
    const evidenceRecord = reopened.compatibilityEvaluationEvidence.load(EVALUATION_ID)
    expect(evidenceRecord.kind).toBe('loaded')
    if (evidenceRecord.kind === 'loaded') {
      expect(evidenceRecord.record.strictReplay?.outcome).toBe('equivalent')
    }
  })

  it('writes the fact-carried historical matrix when the admitted artifact is generation-local (T19)', async () => {
    const harness = await seededHarness('local-matrix')
    // A second artifact that pairs the SAME pair under a different ruleId — the shape of a
    // generation-local overlay revision the shipped bundle does not contain.
    const LOCAL_RULE_ID = 'rule:generation-materialized:requirement:sage-session-prompt'
    const matrix: CompatibilityMatrixV2 = {
      schemaVersion: 'sage.compatibility-matrix.v2',
      canonicalizationVersion: 'sage.compatibility-canonical-json.v2',
      semanticVersion: '2.0.0',
      targetContractVersion: 'sage.compatibility-target-semantic.v2',
      runtimeContractVersion: 'sage.runtime-descriptor.v2',
      issuer: { identity: 'authority:sage-compatibility', version: '2.0.0', digest: `sha256:${'a'.repeat(64)}` },
      validFrom: '2026-10-11T00:00:00.000Z',
      expiresAt: '2027-10-11T00:00:00.000Z',
      rules: [{
        ruleId: LOCAL_RULE_ID,
        targetSemanticDigest: TARGET_SEMANTIC_DIGEST,
        runtimeDescriptorDigest: reobs.descriptor.runtimeDescriptorDigest,
        outcome: 'equivalent',
        reasonCode: 'generation-materialized-pair',
        reason: 'generation published this pair at materialize time',
      }],
    }
    const canonicalMatrix = canonicalizeCompatibilityMatrixV2(matrix)
    const localMatrixId = computeCompatibilityMatrixIdV2(canonicalMatrix)
    const sealed = sealCompatibilityMatrixBundleV2({
      schemaVersion: 'sage.compatibility-matrix-bundle.v2',
      canonicalizationVersion: 'sage.compatibility-matrix-bundle-canonical-json.v2',
      providerProvenanceDigest: `sha256:${'8'.repeat(64)}`,
      artifacts: [{ matrixId: localMatrixId, canonicalMatrix }],
    })
    if (!sealed.ok) throw new Error(sealed.reason)
    const provider = createBundledCompatibilityMatrixProviderV2(sealed.value, harness.publication.publication.revocationSource)
    const matrixResult = provider.resolve({
      schemaVersion: 'sage.compatibility-matrix-provider-request.v2',
      targetSemanticDigest: TARGET_SEMANTIC_DIGEST,
      runtimeDescriptorDigest: reobs.descriptor.runtimeDescriptorDigest,
      evaluatedAt: reobs.evidence.observedAt,
      matrixId: localMatrixId,
    })
    if (matrixResult.kind !== 'available') throw new Error('local artifact must resolve')
    const revisionDigest = harness.raw.readRevisionDigest(MATTER_ID, REVISION_ID)
    if (revisionDigest === undefined) throw new Error('seeded revision must have a digest')
    const built = buildSessionPromptEvaluationEvidence({
      evaluationId: EVALUATION_ID,
      attemptId: ATTEMPT_ID,
      matterId: MATTER_ID,
      revisionId: REVISION_ID,
      revisionDigest,
      actionScope: 'session.prompt',
      actionIntentDigest: `sha256:${hexPlaceholder('intent')}`,
      targetSemanticDigest: TARGET_SEMANTIC_DIGEST,
      targetEvidenceDigest: `urn:sage:target-evidence:sha256:${hexPlaceholder('target-evidence')}`,
      runtimeDescriptorDigest: reobs.descriptor.runtimeDescriptorDigest,
      inventoryEvidenceDigest: reobs.evidence.inventoryEvidenceDigest,
      inventoryProviderProvenanceDigest: reobs.evidence.mainObservationProvenanceDigest,
      targetProviderProvenanceDigest: `sha256:${hexPlaceholder('target-provenance')}`,
      matrixResult,
      matchedRuleId: LOCAL_RULE_ID,
      matrixProviderProvenanceDigest: matrixResult.providerProvenanceDigest,
      evaluatedAt: reobs.evidence.observedAt,
      revocationSource: harness.publication.publication.revocationSource,
    })
    if (!built.ok) throw new Error(built.reason)

    const request = requestWith(built.evidence)
    request.compatibility.historicalMatrix = built.historicalMatrix
    const port = assemblePort({ root: harness.root, home: harness.home, publication: harness.publication.publication })
    expect(await port(request)).toEqual({
      state: 'allowed',
      value: {
        operationRef: 'operation:sage.persist-fixture-1',
        dispatchRef: 'dispatch:sage.persist-fixture-1',
      },
    })

    // The stored evidence must replay against the LOCAL artifact bytes — the fact carried
    // them; the shipped bundle never contained this matrixId.
    const reopened = openRawStore(harness.root, harness.home)
    const evidenceRecord = reopened.compatibilityEvaluationEvidence.load(EVALUATION_ID)
    expect(evidenceRecord.kind).toBe('loaded')
    if (evidenceRecord.kind !== 'loaded') throw new Error('expected loaded')
    expect(evidenceRecord.record.historicalMatrix.matrixId).toBe(localMatrixId)
    expect(evidenceRecord.record.historicalMatrix.canonicalBytes).toBe(canonicalMatrix)
    expect(evidenceRecord.record.strictReplay?.outcome).toBe('equivalent')
  })

  it('refuses a fact-carried historical matrix whose matrixId does not name the sealed artifact', async () => {
    const harness = await seededHarness('fact-matrix-mismatch')
    const request = requestWith(harness.evidence)
    // The fact claims a matrixId that is not the artifact the evidence names — the port must
    // not let an unsealed row substitute for the admitted artifact.
    request.compatibility.historicalMatrix = {
      matrixId: `urn:sage:compatibility-matrix:sha256:${'f'.repeat(64)}`,
      canonicalBytesDigest: `sha256:${'f'.repeat(64)}`,
      artifactReference: 'ref:untrusted',
      canonicalBytes: '{}',
      revocationSource: harness.publication.publication.revocationSource,
    }
    // The fallback then looks up the evidence's own matrixId in the shipped bundle — which
    // resolves — so this MUST still append, proving the untrusted row was ignored.
    const port = assemblePort({ root: harness.root, home: harness.home, publication: harness.publication.publication })
    expect(await port(request)).toEqual({
      state: 'allowed',
      value: {
        operationRef: 'operation:sage.persist-fixture-1',
        dispatchRef: 'dispatch:sage.persist-fixture-1',
      },
    })
    const reopened = openRawStore(harness.root, harness.home)
    const evidenceRecord = reopened.compatibilityEvaluationEvidence.load(EVALUATION_ID)
    if (evidenceRecord.kind !== 'loaded') throw new Error('expected loaded')
    expect(evidenceRecord.record.historicalMatrix.matrixId).toBe(harness.publication.publication.matrixId)
  })

  it('refuses executing, steer, unreadable, and deferred sends without creating an active Attempt', async () => {
    const harness = await seededHarness('idle-only')
    const base = { root: harness.root, home: harness.home, publication: harness.publication.publication }
    for (const [name, status] of [
      ['executing', { state: 'read', execution: 'executing', paused: false, pending: [], queue: { state: 'read', occurrences: [] } }],
      ['paused', { state: 'read', execution: 'idle', paused: true, pending: [], queue: { state: 'read', occurrences: [] } }],
      ['queued', { state: 'read', execution: 'idle', paused: false, pending: [], queue: { state: 'read', occurrences: [{ queueItemId: 'another' }] } }],
      ['unavailable', { state: 'unavailable' }],
    ] as const) {
      expect(await assemblePort({ ...base, readSendState: () => status })(requestWith(harness.evidence)), name)
        .toEqual({ state: 'unavailable' })
    }
    expect(await assemblePort({ ...base, readSendState: null })(requestWith(harness.evidence)))
      .toEqual({ state: 'unavailable' })
    // ADR-0392 D5: a channel that failed with a name must not answer a bare `unavailable` — the
    // route turns that into `retryable: true`, and a corrupt bindings table never becomes
    // retryable. This is the exact cause session-channel's read now produces.
    expect(await assemblePort({
      ...base,
      readSendState: () => ({ state: 'unavailable', code: 'session-bindings-unreadable' }),
    })(requestWith(harness.evidence)))
      .toEqual({ state: 'unavailable', code: 'session-bindings-unreadable' })
    expect(await assemblePort({
      ...base,
      readSendState: () => ({ state: 'no-session', execution: 'idle', paused: false, pending: [], code: 'pending-store-auth-failed' }),
    })(requestWith(harness.evidence)))
      .toEqual({ state: 'unavailable', code: 'pending-store-auth-failed' })
    expect(await assemblePort({
      ...base,
      readSendState: () => ({ state: 'read', execution: 'idle', paused: false, pending: [], queue: { state: 'read', occurrences: [] }, code: 'pending-store-schema-invalid' }),
    })(requestWith(harness.evidence)))
      .toEqual({ state: 'unavailable', code: 'pending-store-schema-invalid' })
    // A29: the queue slot's named reason survives when the top-level read succeeded — the
    // cold-session queue miss must not collapse into the generic protected-effect-unavailable.
    expect(await assemblePort({
      ...base,
      readSendState: () => ({ state: 'read', execution: 'idle', paused: false, pending: [], queue: { state: 'unavailable', occurrences: [], reason: 'queue-snapshot-absent' } }),
    })(requestWith(harness.evidence)))
      .toEqual({ state: 'unavailable', code: 'queue-snapshot-absent' })
    const steer = requestWith(harness.evidence)
    steer.intent.payload = { text: 'run', mode: 'steer' }
    expect(await assemblePort(base)(steer)).toEqual({ state: 'unavailable' })
    const loaded = harness.raw.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(loaded.matter).activeAttemptId).toBeUndefined()
  })

  it('rechecks idle before appending after the asynchronous baseline read', async () => {
    const harness = await seededHarness('moved-to-executing')
    let reads = 0
    const port = assemblePort({
      root: harness.root, home: harness.home, publication: harness.publication.publication,
      readSendState: () => ++reads === 1
        ? { state: 'no-session', execution: 'idle', paused: false, pending: [] }
        : { state: 'read', execution: 'executing', paused: false, pending: [], queue: { state: 'read', occurrences: [] } },
    })
    expect(await port(requestWith(harness.evidence))).toEqual({ state: 'unavailable' })
    expect(reads).toBe(2)
    const loaded = harness.raw.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(loaded.matter).activeAttemptId).toBeUndefined()
  })

  it('fails closed on moved facts, missing providers and fabricated evidence without writing anything', async () => {
    const harness = await seededHarness('drift')
    const request = requestWith(harness.evidence)
    const base = { root: harness.root, home: harness.home, publication: harness.publication.publication }

    expect(await assemblePort({ ...base, readContext: () => null })(request)).toEqual({ state: 'unavailable' })
    expect(await assemblePort({ ...base, readContext: () => ({ sessionRef: 'session:active', matterRef: MATTER_ID, revisionRef: REVISION_ID, contextGeneration: 8, frameGeneration: 7 }) })(request)).toEqual({ state: 'stale' })
    expect(await assemblePort({ ...base, readContext: () => ({ sessionRef: 'session:other', matterRef: MATTER_ID, revisionRef: REVISION_ID, contextGeneration: 7, frameGeneration: 7 }) })(request)).toEqual({ state: 'stale' })
    expect(await assemblePort({ ...base, readIdentitySession: () => null })(request)).toEqual({ state: 'unavailable' })
    expect(await assemblePort({ ...base, readIdentitySession: () => ({ sessionRef: 'session:other' }) })(request)).toEqual({ state: 'stale' })
    expect(await assemblePort({ ...base, readFrame: () => ({ generation: 7, ready: false, contaminated: false }) })(request)).toEqual({ state: 'unavailable' })
    expect(await assemblePort({ ...base, readFrame: () => ({ generation: 6, ready: true, contaminated: false }) })(request)).toEqual({ state: 'stale' })
    expect(await assemblePort({ ...base, runtimeEffective: () => undefined })(request)).toEqual({ state: 'unavailable' })
    // ADR-0296: an unreadable fold cannot yield a closure baseline — the attempt stays unwritten.
    expect(await assemblePort({ ...base, readObservedTurnEndEdge: async () => undefined })(request)).toEqual({ state: 'unavailable' })
    expect(await assemblePort({ ...base, runtimeEffective: () => ({ kind: 'unavailable', reason: 'registry-service-absent' }) })(request)).toEqual({ state: 'unavailable' })
    expect(await assemblePort(base)(requestWith(undefined))).toEqual({ state: 'unavailable' })
    // A fabrication: the evidence admits a different revision digest than the store validates.
    const fabricated = { ...(harness.evidence as object), revisionDigest: `sha256:${'e'.repeat(64)}` }
    expect(await assemblePort(base)(requestWith(fabricated))).toEqual({ state: 'stale' })

    // Nothing was written by any of the refusals.
    const reopened = openRawStore(harness.root, harness.home)
    const loaded = reopened.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    expect(projectBusinessMatter(loaded.matter).attempts).toHaveLength(0)
    expect(reopened.compatibilityEvaluationEvidence.load(EVALUATION_ID).kind).toBe('not-found')
  })

  it('maps every append outcome except appended/replayed to unavailable', async () => {
    const harness = await seededHarness('outcomes')
    const realAttempts = createSessionPromptAttemptStore({
      sagePaths: resolveSagePaths({ home: harness.home, root: harness.root, platform: process.platform }),
    })
    cleanups.push(() => realAttempts.close())
    for (const kind of ['commit-unknown', 'version-conflict', 'idempotency-conflict', 'duplicate-event-id', 'storage-busy', 'blocked']) {
      const attempts = Object.freeze({
        ...realAttempts,
        appendAttempt: vi.fn(() => ({ kind })) as never,
      })
      const port = assemblePort({ root: harness.root, home: harness.home, publication: harness.publication.publication, attempts: attempts as never })
      expect(await port(requestWith(harness.evidence)), kind).toEqual({ state: 'unavailable' })
      expect(attempts.appendAttempt).toHaveBeenCalledTimes(1)
    }

    const withOpenFailure = Object.freeze({
      ...realAttempts,
      strictRehydrate: () => undefined,
      openFailure: () => 'storage-boundary-violation/non-canonical-root',
    })
    const rehydrateFailedPort = assemblePort({
      root: harness.root,
      home: harness.home,
      publication: harness.publication.publication,
      attempts: withOpenFailure as never,
    })
    expect(await rehydrateFailedPort(requestWith(harness.evidence))).toEqual({
      state: 'unavailable',
      code: 'storage-boundary-violation/non-canonical-root',
    })

    const withDigestBoundaryFailure = Object.freeze({
      ...realAttempts,
      revisionDigest: () => undefined,
      openFailure: () => 'storage-boundary-violation',
    })
    const digestFailedPort = assemblePort({
      root: harness.root,
      home: harness.home,
      publication: harness.publication.publication,
      attempts: withDigestBoundaryFailure as never,
    })
    expect(await digestFailedPort(requestWith(harness.evidence))).toEqual({
      state: 'unavailable',
      code: 'storage-boundary-violation',
    })
  })
})

describe('the persist fork (ADR-0548)', () => {
  function loadProjection(harness: { readonly root: string, readonly home: string }) {
    const reopened = openRawStore(harness.root, harness.home)
    const loaded = reopened.load(MATTER_ID)
    if (loaded.kind !== 'loaded') throw new Error('expected loaded')
    return { reopened, matter: loaded.matter, projection: projectBusinessMatter(loaded.matter) }
  }

  it('records approval, pending, queue and schedule operations while the parent attempt stays active', async () => {
    const harness = await seededHarness('fork-decisions')
    const port = assemblePort({ root: harness.root, home: harness.home, publication: harness.publication.publication })
    expect((await port(requestWith(harness.evidence))).state).toBe('allowed')

    const operations = [
      ['fork-answer', 'session.approval.answer', 'session.approval', { requestId: 'approval-1', outcome: 'allowed-once' }, 'allowed-once', ATTEMPT_ID],
      ['fork-reject', 'session.approval.answer', 'session.approval', { requestId: 'approval-2', outcome: 'rejected' }, 'rejected', ATTEMPT_ID],
      ['fork-withdraw', 'session.approval.withdraw', 'session.approval', { requestId: 'approval-3' }, 'withdrawn', ATTEMPT_ID],
      ['fork-pending', 'session.pending.edit', 'session.pending', {}, 'recorded', undefined],
      ['fork-queue', 'session.queue.edit', 'session.queue', {}, 'recorded', undefined],
      ['fork-schedule', 'schedule.create', 'session.queue', {}, 'recorded', undefined],
    ] as const
    for (const [requestId, operation, actionScope, payload] of operations) {
      expect(await port(harness.requestFor(requestId, operation, actionScope, payload)), operation).toEqual({
        state: 'allowed',
        value: { operationRef: `operation:sage.${requestId}`, dispatchRef: `dispatch:sage.${requestId}` },
      })
    }

    const { reopened, matter, projection } = loadProjection(harness)
    // No second attempt, no pseudo attempt-started: the one attempt is still the active one.
    expect(matter.events.map((event) => event.type).slice(2)).toEqual([
      'attempt-started', ...operations.map(() => 'session-op-recorded'),
    ])
    expect(projection.attempts.map((attempt) => attempt.attemptId)).toEqual([ATTEMPT_ID])
    expect(projection.activeAttemptId).toBe(ATTEMPT_ID)
    expect(projection.stage).toBe('running')
    expect(projection.decisions).toEqual([])
    expect(projection.sessionOps).toEqual(operations.map(([requestId, operation, , , outcome, parentAttemptId]) => ({
      requestId,
      revisionId: REVISION_ID,
      op: operation,
      outcome,
      parentAttemptId,
      actor: { kind: 'human', roleRef: 'role:owner' },
      recordedAt: '2026-10-10T15:00:00.000Z',
    })))
    // Each operation sealed its own evidence in the same transaction as its event.
    for (const [requestId] of operations) {
      expect(reopened.compatibilityEvaluationEvidence.load(`evaluation:sage.${requestId}`).kind, requestId).toBe('loaded')
    }
  })

  it('still refuses a second session.send while an attempt is active', async () => {
    const harness = await seededHarness('fork-send')
    const port = assemblePort({ root: harness.root, home: harness.home, publication: harness.publication.publication })
    expect((await port(requestWith(harness.evidence))).state).toBe('allowed')
    expect(await port(harness.requestFor('fork-send-2', 'session.send', 'session.prompt', { text: 'again' })))
      .toEqual({ state: 'unavailable' })

    const { reopened, projection } = loadProjection(harness)
    expect(projection.attempts.map((attempt) => attempt.attemptId)).toEqual([ATTEMPT_ID])
    expect(reopened.compatibilityEvaluationEvidence.load('evaluation:sage.fork-send-2').kind).toBe('not-found')
  })

  it('does not read the turn-end edge on the decision branch, and names no parent without an active attempt', async () => {
    const harness = await seededHarness('fork-edge')
    const readObservedTurnEndEdge = vi.fn(async () => undefined)
    const port = assemblePort({ root: harness.root, home: harness.home, publication: harness.publication.publication, readObservedTurnEndEdge })
    expect((await port(harness.requestFor('fork-edge-1', 'session.approval.withdraw', 'session.approval'))).state).toBe('allowed')
    expect(readObservedTurnEndEdge).not.toHaveBeenCalled()
    // The same unreadable fold still stops a send.
    expect(await port(requestWith(harness.evidence))).toEqual({ state: 'unavailable' })
    expect(readObservedTurnEndEdge).toHaveBeenCalledTimes(1)

    const { projection } = loadProjection(harness)
    expect(projection.attempts).toEqual([])
    expect(projection.sessionOps.map((op) => [op.op, op.outcome, op.parentAttemptId]))
      .toEqual([['session.approval.withdraw', 'withdrawn', undefined]])
  })

  it('keeps attempt and decision writes in separate appendId and eventId namespaces, and replays idempotently', async () => {
    const harness = await seededHarness('fork-namespace')
    const realAttempts = createSessionPromptAttemptStore({
      sagePaths: resolveSagePaths({ home: harness.home, root: harness.root, platform: process.platform }),
    })
    cleanups.push(() => realAttempts.close())
    const appendAttempt = vi.fn((request: Parameters<typeof realAttempts.appendAttempt>[0]) => realAttempts.appendAttempt(request))
    const attempts = Object.freeze({ ...realAttempts, appendAttempt })
    const port = assemblePort({ root: harness.root, home: harness.home, publication: harness.publication.publication, attempts: attempts as never })

    expect((await port(requestWith(harness.evidence))).state).toBe('allowed')
    const decision = harness.requestFor('fork-ns-1', 'session.queue.edit', 'session.queue')
    expect((await port(decision)).state).toBe('allowed')
    expect(appendAttempt.mock.calls.map(([request]) => [request.appendId, request.events.map((event) => event.eventId)])).toEqual([
      ['session-prompt-attempt:attempt:sage.persist-fixture-1', ['attempt-started:attempt:sage.persist-fixture-1']],
      ['session-op:fork-ns-1', ['session-op:fork-ns-1']],
    ])

    // A retry of the same request is refused by the kernel as a duplicate, never written twice.
    expect(await port(decision)).toEqual({ state: 'unavailable' })
    expect(loadProjection(harness).projection.sessionOps).toHaveLength(1)
  })

  it('keeps the requirement declaration gate for scopes the shipped snapshot does not declare (D6)', async () => {
    const harness = await seededHarness('fork-undeclared')
    const port = assemblePort({ root: harness.root, home: harness.home, publication: harness.publication.publication })
    for (const [requestId, operation, actionScope] of [
      ['fork-pref', 'preferences.save', 'preferences'],
      ['fork-feedback', 'feedback.submit', 'feedback'],
      ['fork-plan', 'plan.create', 'plan'],
    ] as const) {
      expect(await port(harness.requestFor(requestId, operation, actionScope)), operation).toEqual({ state: 'unavailable' })
    }
    const { reopened, projection } = loadProjection(harness)
    expect(projection.sessionOps).toEqual([])
    expect(reopened.compatibilityEvaluationEvidence.load('evaluation:sage.fork-pref').kind).toBe('not-found')
  })

  it('declares a requirement scope for every operation the dispatch step can execute (D6)', () => {
    // The declaration gate refuses an undeclared scope for every operation. That is only safe
    // while each operation with a real dispatch handler has its scope in the shipped snapshot:
    // a new handler without a declared scope would be dead on arrival. Operations that have no
    // dispatch handler never depend on this step — they run through the precheck and a
    // main-owned runner — so an undeclared scope costs them nothing.
    const dispatchSource = readFileSync(join(APP_ROOT, 'src/main/session/session-prompt-dispatch.ts'), 'utf8')
    const start = dispatchSource.indexOf('function prepareDispatch(')
    const prepare = dispatchSource.slice(start, dispatchSource.indexOf('\nexport function createSessionPromptDispatchPort('))
    const executable = [...new Set([...prepare.matchAll(/case '([a-z][a-z0-9.-]+)'/gu)].map((match) => match[1]!))].sort()
    expect(executable).toEqual([
      'schedule.create', 'schedule.delete',
      'session.approval.answer', 'session.approval.withdraw',
      'session.pending.edit', 'session.pending.remove',
      'session.queue.edit', 'session.queue.remove',
      'session.send',
    ])

    const bundle = loadSessionPromptRequirementBundle()
    if (!bundle.ok) throw new Error(bundle.reason)
    const declared = new Set(bundle.snapshot.entries.flatMap((entry) => entry.actionRequirements.map((action) => action.actionScope)))
    expect([...declared].sort()).toEqual(['session.approval', 'session.pending', 'session.prompt', 'session.queue'])
    expect(executable.filter((operation) => !declared.has(ACTION_AUTHORITY_TABLE[operation]?.actionScope ?? ''))).toEqual([])
  })

  it('fails closed on an answer outside the vocabulary and on evidence minted for another request', async () => {
    const harness = await seededHarness('fork-closed')
    const port = assemblePort({ root: harness.root, home: harness.home, publication: harness.publication.publication })
    expect(await port(harness.requestFor('fork-bad-answer', 'session.approval.answer', 'session.approval', { requestId: 'approval-1', outcome: 'approved' })))
      .toEqual({ state: 'unavailable' })
    expect(await port(harness.requestFor('fork-no-answer', 'session.approval.answer', 'session.approval', { requestId: 'approval-1' })))
      .toEqual({ state: 'unavailable' })
    // The evidence belongs to persist-fixture-1; the intent claims another request identity.
    expect(await port(requestWith(harness.evidence, { requestId: 'fork-other', operation: 'session.pending.edit', payload: {} })))
      .toEqual({ state: 'unavailable' })

    const { projection } = loadProjection(harness)
    expect(projection.sessionOps).toEqual([])
    expect(projection.attempts).toEqual([])
  })
})

describe('the production assembly wires the persistence step on its own switch', () => {
  const vault = {
    status: () => 'signed-out' as const,
    snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
    signOut: () => undefined,
    identitySession: () => null,
  }
  const adapter = { startLogin: async () => ({ ok: false as const, code: 'probe' }) }
  const callerBinding = { correlation: 'caller:session-core' }

  function assembleWith(omit?: 'runtimeEffective' | 'runtimeAttempts' | 'turnEndEdgeRead') {
    // After ADR-0289 hoisted the shared reads, bundle-`ok` is no longer exclusive to one port.
    // The publication `ok` read is: in this probe the compatibility port is gated off (no
    // revision digest), so only the persistence port construction reads it.
    let publicationOkReads = 0
    const options: Record<string, unknown> = {
      viewState: null,
      vault: vault as never,
      adapter: adapter as never,
      callerBinding,
      activeMatterContext: createActiveMatterContext(),
      framePolicySnapshot: () => ({ generation: 7, ready: true, contaminated: false, contaminationReasons: [] }),
      matterRehydrate: (() => ({ matter: {} as never, current: true })) as never,
      matterLinks: () => ({ state: 'read', links: [], trail: [] }),
      workspaceList: async () => ({
        source: 'workspace-follow', state: 'read', reason: null,
        entries: [], order: [], archivedSessions: 0, frames: 0, unapplied: 0,
      }),
      sessionSend: vi.fn(async () => ({ state: 'accepted' as const, sessionId: 's', requestId: 'r', mode: 'queue' as const })),
      authority: {
        policyPath: '/tmp/unused-policy.json',
        readFileBytes: () => Buffer.from('{}'),
        now: () => '2026-10-10T15:00:00.000Z',
      },
    }
    options.requirementBundle = { ok: false, reason: 'probe' }
    Object.defineProperty(options, 'compatibilityPublication', {
      enumerable: true,
      get() {
        return Object.defineProperty({ reason: 'probe' }, 'ok', {
          get() {
            publicationOkReads += 1
            return false
          },
        })
      },
    })
    if (omit !== 'runtimeEffective') options.runtimeEffective = () => OBSERVED
    if (omit !== 'runtimeAttempts') options.sessionPromptAttempts = { close: () => undefined }
    if (omit !== 'turnEndEdgeRead') options.readObservedTurnEndEdge = async () => null
    createSageAppServiceProviders(options as never)
    return publicationOkReads
  }

  it('constructs the persistence port only when its gate inputs exist', () => {
    expect(assembleWith()).toBe(1)
    expect(assembleWith('runtimeEffective')).toBe(0)
    expect(assembleWith('runtimeAttempts')).toBe(0)
    expect(assembleWith('turnEndEdgeRead')).toBe(0)
  })
})
