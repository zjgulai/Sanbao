/**
 * Compatibility resolver V2 的对抗测试。
 *
 * 与 compatibility.spec.ts（V1 冻结证据）分开：V2 仍在演进，改 V2 不该动一个 1231 行的
 * 冻结文件，也避免「V1 半区被顺手修改」这类无法解释的漂移。V1 形状的合法输入由
 * support/compatibility-fixtures.ts 提供——V2 用它证明自己不跨版本回退。
 */
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  canonicalizeCompatibilityMatrixV2,
  computeCompatibilityMatrixIdV2,
  computeInventoryEvidenceDigestV2,
  computeRuntimeDescriptorDigestV2,
  computeTargetEvidenceDigestV2,
  computeTargetSemanticDigestV2,
  createCompatibilityResolver,
  createCompatibilityResolverV2,
  resolveCompatibilityV2,
  type CompatibilityMatrixRuleV2,
  type CompatibilityMatrixV2,
  type CompatibilityMatrixV2Available,
  type CompatibilityResolveInputV2,
  type CompatibilityResolutionV2,
  type CompatibilityTargetEvidenceBodyV2,
  type CompatibilityTargetEvidenceV2,
  type CompatibilityTargetSemanticBodyV2,
  type CompatibilityTargetSemanticV2,
  type CompatibilityUnknownCodeV2,
  type RuntimeDescriptorBodyV2,
  type RuntimeDescriptorV2,
  type RuntimeInventoryEvidenceBodyV2,
  type RuntimeInventoryEvidenceV2,
} from '../src/security/compatibility.js'
import { fixture } from './support/compatibility-fixtures.js'

const V2_NOW = '2026-09-28T12:00:00Z'
const GOLDEN_V2_TARGET_SEMANTIC_DIGEST = 'urn:sage:target-semantic:sha256:ea9bc227ce516654d0a149092db55a34cd32131351419662715a7d61cbac188d'
const GOLDEN_V2_CHANGED_TARGET_SEMANTIC_DIGEST = 'urn:sage:target-semantic:sha256:48711397170e0895cb43c95c6fb74210c636eda7282276ee60fbb24b5b3108b8'
const GOLDEN_V2_TARGET_EVIDENCE_DIGEST = 'urn:sage:target-evidence:sha256:fc1bd3d121af4f373d6a28276aafd374f438382879bffa6764f09f8b07b24a9a'
const GOLDEN_V2_CHANGED_TARGET_EVIDENCE_DIGEST = 'urn:sage:target-evidence:sha256:6ec6040d72023b8a14926589b13ccd038fc05f79bd02c33f158b9227b90e5d86'
const GOLDEN_V2_RUNTIME_DESCRIPTOR_DIGEST = 'urn:sage:runtime-descriptor:sha256:82fcb655664963cb1f78c0e0ec11b0dae167cf7e24d9d48fff5bc6b4407485e2'
const GOLDEN_V2_CHANGED_RUNTIME_DESCRIPTOR_DIGEST = 'urn:sage:runtime-descriptor:sha256:74e170f649c44e394a7a839d4488d2b0d4ecf91248c6f0aa2359f6cfe439f5e8'
const GOLDEN_V2_INVENTORY_EVIDENCE_DIGEST = 'urn:sage:inventory-evidence:sha256:bd5caa8055926f78cad8a2657591069f0ba5565271698dbffbd1ceda26a2fb9f'
const GOLDEN_V2_CHANGED_INVENTORY_EVIDENCE_DIGEST = 'urn:sage:inventory-evidence:sha256:6fc1b7264b32f7e3adc9963d93f170c0f3ce4ac649f6deda9c3a6a46d9958d46'
const GOLDEN_V2_CANONICAL_MATRIX = '{"schemaVersion":"sage.compatibility-matrix.v2","canonicalizationVersion":"sage.compatibility-canonical-json.v2","semanticVersion":"2.0.0","targetContractVersion":"sage.compatibility-target-semantic.v2","runtimeContractVersion":"sage.runtime-descriptor.v2","issuer":{"identity":"authority:sage-compatibility","version":"2.0.0","digest":"sha256:1111111111111111111111111111111111111111111111111111111111111111"},"validFrom":"2026-09-28T00:00:00Z","expiresAt":"2026-09-29T00:00:00Z","rules":[{"ruleId":"rule:fixture-equivalent-v2","targetSemanticDigest":"urn:sage:target-semantic:sha256:ea9bc227ce516654d0a149092db55a34cd32131351419662715a7d61cbac188d","runtimeDescriptorDigest":"urn:sage:runtime-descriptor:sha256:82fcb655664963cb1f78c0e0ec11b0dae167cf7e24d9d48fff5bc6b4407485e2","outcome":"equivalent","reasonCode":"fixture-exact-stable-pair","reason":"The reviewed stable target and runtime descriptor are an approved exact pair."}]}'
const GOLDEN_V2_MATRIX_ID = 'urn:sage:compatibility-matrix:sha256:e7e5b7239018b535574e78461ffc94146a0654959428485154edb64459347e52'

function innerDigestV2(hexDigit: string): string {
  return `sha256:${hexDigit.repeat(64)}`
}

function differentDigestV2(digest: string): string {
  return `${digest.slice(0, -1)}${digest.endsWith('0') ? '1' : '0'}`
}

const TARGET_SEMANTIC_BODY_V2: CompatibilityTargetSemanticBodyV2 = {
  schemaVersion: 'sage.compatibility-target-semantic.v2',
  canonicalizationVersion: 'sage.compatibility-canonical-json.v2',
  actionPolicies: [
    {
      actionScope: 'catalog.publish',
      effectClass: 'external-write',
      requiresDecision: true,
    },
    {
      actionScope: 'catalog.prepare-draft',
      effectClass: 'local-write',
      requiresDecision: false,
    },
  ],
  permissionPolicyDigest: innerDigestV2('1'),
  dataDestinationPolicyDigest: innerDigestV2('2'),
  provider: {
    identity: 'provider:sage-fixture',
    version: '1.0.0',
    artifactDigest: innerDigestV2('3'),
    contractDigest: innerDigestV2('4'),
    behaviorConfigurationDigest: innerDigestV2('5'),
  },
  model: {
    identity: 'model:sage-fixture',
    version: '2026-09-01',
    artifactDigest: innerDigestV2('6'),
    contractDigest: innerDigestV2('7'),
    behaviorConfigurationDigest: innerDigestV2('8'),
  },
  agent: {
    identity: 'agent:sage-catalog',
    version: '1.2.0',
    artifactDigest: innerDigestV2('9'),
    contractDigest: innerDigestV2('a'),
    behaviorConfigurationDigest: innerDigestV2('b'),
  },
  preset: {
    identity: 'preset:sage-catalog',
    version: '3.0.0',
    artifactDigest: innerDigestV2('c'),
    contractDigest: innerDigestV2('d'),
    behaviorConfigurationDigest: innerDigestV2('e'),
  },
  capabilities: [
    {
      identity: 'capability:shopify-write',
      version: '2.0.0',
      artifactDigest: innerDigestV2('f'),
      contractDigest: innerDigestV2('0'),
      behaviorConfigurationDigest: innerDigestV2('1'),
      registryDescriptorDigest: innerDigestV2('2'),
      adapterMappingDigest: innerDigestV2('3'),
    },
    {
      identity: 'capability:catalog-read',
      version: '1.0.0',
      artifactDigest: innerDigestV2('4'),
      contractDigest: innerDigestV2('5'),
      behaviorConfigurationDigest: innerDigestV2('6'),
      registryDescriptorDigest: innerDigestV2('7'),
      adapterMappingDigest: innerDigestV2('8'),
    },
  ],
  protocolContractDigest: innerDigestV2('9'),
  launchPolicyDigest: innerDigestV2('a'),
  overlayPolicyDigest: innerDigestV2('b'),
}

const RUNTIME_DESCRIPTOR_BODY_V2: RuntimeDescriptorBodyV2 = {
  schemaVersion: 'sage.runtime-descriptor.v2',
  canonicalizationVersion: 'sage.compatibility-canonical-json.v2',
  host: {
    identity: 'host:sage-desktop',
    version: '0.1.0',
    artifactDigest: innerDigestV2('c'),
    contractDigest: innerDigestV2('d'),
    behaviorConfigurationDigest: innerDigestV2('e'),
  },
  harness: {
    identity: 'harness:sage-runtime',
    version: '0.1.5-rc.2',
    artifactDigest: innerDigestV2('f'),
    contractDigest: innerDigestV2('0'),
    behaviorConfigurationDigest: innerDigestV2('1'),
  },
  provider: TARGET_SEMANTIC_BODY_V2.provider,
  model: TARGET_SEMANTIC_BODY_V2.model,
  agent: TARGET_SEMANTIC_BODY_V2.agent,
  preset: TARGET_SEMANTIC_BODY_V2.preset,
  capabilities: TARGET_SEMANTIC_BODY_V2.capabilities,
  protocolContractDigest: TARGET_SEMANTIC_BODY_V2.protocolContractDigest,
  launchPolicyDigest: TARGET_SEMANTIC_BODY_V2.launchPolicyDigest,
  overlayPolicyDigest: TARGET_SEMANTIC_BODY_V2.overlayPolicyDigest,
}

function sealTargetSemanticV2(
  body: CompatibilityTargetSemanticBodyV2,
): CompatibilityTargetSemanticV2 {
  return {
    ...body,
    targetSemanticDigest: computeTargetSemanticDigestV2(body),
  }
}

function targetEvidenceBodyV2(
  targetSemantic: CompatibilityTargetSemanticV2,
): CompatibilityTargetEvidenceBodyV2 {
  return {
    schemaVersion: 'sage.compatibility-target-evidence.v2',
    canonicalizationVersion: 'sage.compatibility-canonical-json.v2',
    targetSemanticDigest: targetSemantic.targetSemanticDigest,
    matterId: 'matter:catalog-001',
    revisionId: 'revision:catalog-002',
    revisionDigest: innerDigestV2('2'),
    actionScope: 'catalog.publish',
    actionIntentDigest: innerDigestV2('3'),
    organizationBoundaryDigest: innerDigestV2('4'),
    accountBoundaryDigest: innerDigestV2('5'),
    resourceBoundaryDigest: innerDigestV2('6'),
    decisionDigest: innerDigestV2('7'),
    attemptId: 'attempt:catalog-001',
    issuedAt: '2026-09-28T11:58:00Z',
    targetProviderProvenanceDigest: innerDigestV2('8'),
  }
}

function sealTargetEvidenceV2(
  body: CompatibilityTargetEvidenceBodyV2,
): CompatibilityTargetEvidenceV2 {
  return {
    ...body,
    targetEvidenceDigest: computeTargetEvidenceDigestV2(body),
  }
}

function sealRuntimeDescriptorV2(body: RuntimeDescriptorBodyV2): RuntimeDescriptorV2 {
  return {
    ...body,
    runtimeDescriptorDigest: computeRuntimeDescriptorDigestV2(body),
  }
}

function inventoryEvidenceBodyV2(
  runtimeDescriptor: RuntimeDescriptorV2,
): RuntimeInventoryEvidenceBodyV2 {
  return {
    schemaVersion: 'sage.runtime-inventory-evidence.v2',
    canonicalizationVersion: 'sage.compatibility-canonical-json.v2',
    runtimeDescriptorDigest: runtimeDescriptor.runtimeDescriptorDigest,
    activeGeneration: 'fixture-generation-17',
    receiptDigest: innerDigestV2('9'),
    materializationInstanceDigest: innerDigestV2('a'),
    artifactAttestationDigest: innerDigestV2('b'),
    registrySnapshotDigest: innerDigestV2('c'),
    bootId: 'boot:sage-fixture-001',
    runtimeGeneration: 23,
    observedAt: '2026-09-28T11:59:00Z',
    expiresAt: '2026-09-28T12:05:00Z',
    healthObservationDigest: innerDigestV2('d'),
    livenessObservationDigest: innerDigestV2('e'),
    instanceAuthorityDigest: innerDigestV2('f'),
    mainObservationProvenanceDigest: innerDigestV2('0'),
  }
}

function sealInventoryEvidenceV2(
  body: RuntimeInventoryEvidenceBodyV2,
): RuntimeInventoryEvidenceV2 {
  return {
    ...body,
    inventoryEvidenceDigest: computeInventoryEvidenceDigestV2(body),
  }
}

function ruleV2(
  targetSemantic: CompatibilityTargetSemanticV2,
  runtimeDescriptor: RuntimeDescriptorV2,
  overrides: Partial<CompatibilityMatrixRuleV2> = {},
): CompatibilityMatrixRuleV2 {
  return {
    ruleId: 'rule:fixture-equivalent-v2',
    targetSemanticDigest: targetSemantic.targetSemanticDigest,
    runtimeDescriptorDigest: runtimeDescriptor.runtimeDescriptorDigest,
    outcome: 'equivalent',
    reasonCode: 'fixture-exact-stable-pair',
    reason: 'The reviewed stable target and runtime descriptor are an approved exact pair.',
    ...overrides,
  }
}

function matrixV2(rules: readonly CompatibilityMatrixRuleV2[]): CompatibilityMatrixV2 {
  return {
    schemaVersion: 'sage.compatibility-matrix.v2',
    canonicalizationVersion: 'sage.compatibility-canonical-json.v2',
    semanticVersion: '2.0.0',
    targetContractVersion: 'sage.compatibility-target-semantic.v2',
    runtimeContractVersion: 'sage.runtime-descriptor.v2',
    issuer: {
      identity: 'authority:sage-compatibility',
      version: '2.0.0',
      digest: innerDigestV2('1'),
    },
    validFrom: '2026-09-28T00:00:00Z',
    expiresAt: '2026-09-29T00:00:00Z',
    rules,
  }
}

function availableV2(
  artifact: CompatibilityMatrixV2,
  revocations: CompatibilityMatrixV2Available['revocations'] = [],
): CompatibilityMatrixV2Available {
  const canonicalMatrix = canonicalizeCompatibilityMatrixV2(artifact)
  return {
    kind: 'available',
    matrixId: computeCompatibilityMatrixIdV2(canonicalMatrix),
    canonicalMatrix,
    providerProvenanceDigest: innerDigestV2('2'),
    revocations,
  }
}

function fixtureV2(): CompatibilityResolveInputV2 {
  const targetSemantic = sealTargetSemanticV2(structuredClone(TARGET_SEMANTIC_BODY_V2))
  const targetEvidence = sealTargetEvidenceV2(targetEvidenceBodyV2(targetSemantic))
  const runtimeDescriptor = sealRuntimeDescriptorV2(structuredClone(RUNTIME_DESCRIPTOR_BODY_V2))
  const inventoryEvidence = sealInventoryEvidenceV2(
    inventoryEvidenceBodyV2(runtimeDescriptor),
  )
  return {
    evaluatedAt: V2_NOW,
    currentRevision: {
      matterId: targetEvidence.matterId,
      revisionId: targetEvidence.revisionId,
      digest: targetEvidence.revisionDigest,
    },
    targetSemantic,
    targetEvidence,
    runtimeDescriptor,
    inventoryEvidence,
    matrix: availableV2(matrixV2([ruleV2(targetSemantic, runtimeDescriptor)])),
  }
}

function expectUnknownV2(
  resolution: CompatibilityResolutionV2,
  code: CompatibilityUnknownCodeV2,
): void {
  expect(resolution.outcome).toBe('unknown')
  if (resolution.outcome !== 'unknown') throw new Error('Expected an unknown V2 resolution.')
  expect(resolution.code).toBe(code)
  expect(Object.isFrozen(resolution)).toBe(true)
}

function withRawMatrixV2(
  input: CompatibilityResolveInputV2,
  artifact: CompatibilityMatrixV2,
  revocations: CompatibilityMatrixV2Available['revocations'] = [],
): CompatibilityResolveInputV2 {
  return {
    ...input,
    matrix: availableV2(artifact, revocations),
  }
}

describe('WT-02C.1B compatibility resolver v2', () => {
  it('pins ten V2 canonical and digest golden observations without changing the V1 vectors', () => {
    const input = fixtureV2()
    const changedTargetSemanticBody: CompatibilityTargetSemanticBodyV2 = {
      ...TARGET_SEMANTIC_BODY_V2,
      permissionPolicyDigest: innerDigestV2('0'),
    }
    const changedTargetSemantic = sealTargetSemanticV2(changedTargetSemanticBody)
    const changedTargetEvidence = sealTargetEvidenceV2({
      ...targetEvidenceBodyV2(input.targetSemantic),
      matterId: 'matter:catalog-002',
      revisionId: 'revision:catalog-003',
      revisionDigest: innerDigestV2('1'),
    })
    const changedRuntimeDescriptor = sealRuntimeDescriptorV2({
      ...RUNTIME_DESCRIPTOR_BODY_V2,
      launchPolicyDigest: innerDigestV2('2'),
    })
    const changedInventoryEvidence = sealInventoryEvidenceV2({
      ...inventoryEvidenceBodyV2(input.runtimeDescriptor),
      bootId: 'boot:sage-fixture-002',
      runtimeGeneration: 24,
      observedAt: '2026-09-28T11:59:30Z',
    })
    if (input.matrix.kind !== 'available') throw new Error('Expected available V2 matrix.')

    expect(input.targetSemantic.targetSemanticDigest).toBe(GOLDEN_V2_TARGET_SEMANTIC_DIGEST)
    expect(changedTargetSemantic.targetSemanticDigest).toBe(
      GOLDEN_V2_CHANGED_TARGET_SEMANTIC_DIGEST,
    )
    expect(input.targetEvidence.targetEvidenceDigest).toBe(GOLDEN_V2_TARGET_EVIDENCE_DIGEST)
    expect(changedTargetEvidence.targetEvidenceDigest).toBe(
      GOLDEN_V2_CHANGED_TARGET_EVIDENCE_DIGEST,
    )
    expect(input.runtimeDescriptor.runtimeDescriptorDigest).toBe(
      GOLDEN_V2_RUNTIME_DESCRIPTOR_DIGEST,
    )
    expect(changedRuntimeDescriptor.runtimeDescriptorDigest).toBe(
      GOLDEN_V2_CHANGED_RUNTIME_DESCRIPTOR_DIGEST,
    )
    expect(input.inventoryEvidence.inventoryEvidenceDigest).toBe(
      GOLDEN_V2_INVENTORY_EVIDENCE_DIGEST,
    )
    expect(changedInventoryEvidence.inventoryEvidenceDigest).toBe(
      GOLDEN_V2_CHANGED_INVENTORY_EVIDENCE_DIGEST,
    )
    expect(input.matrix.canonicalMatrix).toBe(GOLDEN_V2_CANONICAL_MATRIX)
    expect(input.matrix.matrixId).toBe(GOLDEN_V2_MATRIX_ID)
  })

  it('accepts a profile-generation string in V2 inventory evidence', () => {
    const input = fixtureV2()
    const body = inventoryEvidenceBodyV2(input.runtimeDescriptor)
    Reflect.set(body, 'activeGeneration', 'fixture-generation-17')

    expect(() => computeInventoryEvidenceDigestV2(body)).not.toThrow()
  })

  it('rejects a numeric active generation in V2 inventory evidence', () => {
    const input = fixtureV2()
    const body = inventoryEvidenceBodyV2(input.runtimeDescriptor)
    Reflect.set(body, 'activeGeneration', 17)

    expect(() => computeInventoryEvidenceDigestV2(body)).toThrowError(TypeError)
  })

  it.each([
    '',
    '-fixture-generation-17',
    'Fixture-generation-17',
    'fixture_generation-17',
    'fixture/generation-17',
    `g${'a'.repeat(64)}`,
  ])('rejects unsafe V2 active generation %j', (activeGeneration) => {
    const input = fixtureV2()
    const body = inventoryEvidenceBodyV2(input.runtimeDescriptor)
    Reflect.set(body, 'activeGeneration', activeGeneration)

    expect(() => computeInventoryEvidenceDigestV2(body)).toThrowError(TypeError)
  })

  it('rejects runtimeGeneration zero in V2 inventory evidence', () => {
    const input = fixtureV2()
    const body = inventoryEvidenceBodyV2(input.runtimeDescriptor)
    Reflect.set(body, 'activeGeneration', 'fixture-generation-17')
    Reflect.set(body, 'runtimeGeneration', 0)

    expect(() => computeInventoryEvidenceDigestV2(body)).toThrowError(TypeError)
  })

  it('separates reusable stable descriptors from revision, action, boot, and observation evidence', () => {
    const input = fixtureV2()
    const movedTarget = sealTargetEvidenceV2({
      ...targetEvidenceBodyV2(input.targetSemantic),
      matterId: 'matter:catalog-099',
      revisionId: 'revision:catalog-100',
      revisionDigest: innerDigestV2('3'),
      actionIntentDigest: innerDigestV2('4'),
      attemptId: 'attempt:catalog-099',
      issuedAt: '2026-09-28T11:59:00Z',
    })
    const movedInventory = sealInventoryEvidenceV2({
      ...inventoryEvidenceBodyV2(input.runtimeDescriptor),
      activeGeneration: 'fixture-generation-18',
      receiptDigest: innerDigestV2('5'),
      materializationInstanceDigest: innerDigestV2('6'),
      bootId: 'boot:sage-fixture-099',
      runtimeGeneration: 99,
      observedAt: '2026-09-28T11:59:30Z',
      expiresAt: '2026-09-28T12:06:00Z',
    })

    expect(movedTarget.targetSemanticDigest).toBe(input.targetSemantic.targetSemanticDigest)
    expect(movedTarget.targetEvidenceDigest).not.toBe(input.targetEvidence.targetEvidenceDigest)
    expect(movedInventory.runtimeDescriptorDigest).toBe(
      input.runtimeDescriptor.runtimeDescriptorDigest,
    )
    expect(movedInventory.inventoryEvidenceDigest).not.toBe(
      input.inventoryEvidence.inventoryEvidenceDigest,
    )

    const movedResolution = createCompatibilityResolverV2().resolve({
      ...input,
      currentRevision: {
        matterId: movedTarget.matterId,
        revisionId: movedTarget.revisionId,
        digest: movedTarget.revisionDigest,
      },
      targetEvidence: movedTarget,
      inventoryEvidence: movedInventory,
    })
    expect(movedResolution.outcome).toBe('equivalent')
    if (movedResolution.outcome !== 'equivalent') {
      throw new Error('Expected the same reviewed stable pair to remain equivalent.')
    }
    expect(movedResolution.binding.targetEvidenceDigest).toBe(movedTarget.targetEvidenceDigest)
    expect(movedResolution.binding.inventoryEvidenceDigest).toBe(
      movedInventory.inventoryEvidenceDigest,
    )
  })

  it('changes stable digests for every security-relevant target and runtime semantic class', () => {
    const targetDigest = computeTargetSemanticDigestV2(TARGET_SEMANTIC_BODY_V2)
    const targetMutations: readonly CompatibilityTargetSemanticBodyV2[] = [
      {
        ...TARGET_SEMANTIC_BODY_V2,
        actionPolicies: TARGET_SEMANTIC_BODY_V2.actionPolicies.map((policy, index) =>
          index === 0 ? { ...policy, effectClass: 'privileged' } : policy,
        ),
      },
      {
        ...TARGET_SEMANTIC_BODY_V2,
        actionPolicies: TARGET_SEMANTIC_BODY_V2.actionPolicies.map((policy, index) =>
          index === 0 ? { ...policy, requiresDecision: false } : policy,
        ),
      },
      { ...TARGET_SEMANTIC_BODY_V2, permissionPolicyDigest: innerDigestV2('0') },
      { ...TARGET_SEMANTIC_BODY_V2, dataDestinationPolicyDigest: innerDigestV2('1') },
      {
        ...TARGET_SEMANTIC_BODY_V2,
        provider: { ...TARGET_SEMANTIC_BODY_V2.provider, version: '1.0.1' },
      },
      {
        ...TARGET_SEMANTIC_BODY_V2,
        model: { ...TARGET_SEMANTIC_BODY_V2.model, artifactDigest: innerDigestV2('2') },
      },
      {
        ...TARGET_SEMANTIC_BODY_V2,
        agent: { ...TARGET_SEMANTIC_BODY_V2.agent, contractDigest: innerDigestV2('3') },
      },
      {
        ...TARGET_SEMANTIC_BODY_V2,
        preset: {
          ...TARGET_SEMANTIC_BODY_V2.preset,
          behaviorConfigurationDigest: innerDigestV2('4'),
        },
      },
      {
        ...TARGET_SEMANTIC_BODY_V2,
        capabilities: TARGET_SEMANTIC_BODY_V2.capabilities.map((capability, index) =>
          index === 0
            ? { ...capability, registryDescriptorDigest: innerDigestV2('5') }
            : capability,
        ),
      },
      {
        ...TARGET_SEMANTIC_BODY_V2,
        capabilities: TARGET_SEMANTIC_BODY_V2.capabilities.map((capability, index) =>
          index === 0
            ? { ...capability, adapterMappingDigest: innerDigestV2('6') }
            : capability,
        ),
      },
      { ...TARGET_SEMANTIC_BODY_V2, protocolContractDigest: innerDigestV2('7') },
      { ...TARGET_SEMANTIC_BODY_V2, launchPolicyDigest: innerDigestV2('8') },
      { ...TARGET_SEMANTIC_BODY_V2, overlayPolicyDigest: innerDigestV2('9') },
    ]
    for (const mutation of targetMutations) {
      expect(computeTargetSemanticDigestV2(mutation)).not.toBe(targetDigest)
    }

    const runtimeDigest = computeRuntimeDescriptorDigestV2(RUNTIME_DESCRIPTOR_BODY_V2)
    const runtimeMutations: readonly RuntimeDescriptorBodyV2[] = [
      {
        ...RUNTIME_DESCRIPTOR_BODY_V2,
        host: { ...RUNTIME_DESCRIPTOR_BODY_V2.host, version: '0.1.1' },
      },
      {
        ...RUNTIME_DESCRIPTOR_BODY_V2,
        harness: {
          ...RUNTIME_DESCRIPTOR_BODY_V2.harness,
          artifactDigest: innerDigestV2('a'),
        },
      },
      {
        ...RUNTIME_DESCRIPTOR_BODY_V2,
        provider: {
          ...RUNTIME_DESCRIPTOR_BODY_V2.provider,
          behaviorConfigurationDigest: innerDigestV2('b'),
        },
      },
      {
        ...RUNTIME_DESCRIPTOR_BODY_V2,
        capabilities: RUNTIME_DESCRIPTOR_BODY_V2.capabilities.map((capability, index) =>
          index === 0
            ? { ...capability, registryDescriptorDigest: innerDigestV2('c') }
            : capability,
        ),
      },
      { ...RUNTIME_DESCRIPTOR_BODY_V2, protocolContractDigest: innerDigestV2('d') },
      { ...RUNTIME_DESCRIPTOR_BODY_V2, launchPolicyDigest: innerDigestV2('e') },
      { ...RUNTIME_DESCRIPTOR_BODY_V2, overlayPolicyDigest: innerDigestV2('f') },
    ]
    for (const mutation of runtimeMutations) {
      expect(computeRuntimeDescriptorDigestV2(mutation)).not.toBe(runtimeDigest)
    }

    const baseTarget = sealTargetSemanticV2(structuredClone(TARGET_SEMANTIC_BODY_V2))
    const changedTarget = sealTargetSemanticV2(targetMutations[0]!)
    expect(changedTarget.targetSemanticDigest).not.toBe(baseTarget.targetSemanticDigest)
    expect(
      sealTargetEvidenceV2(targetEvidenceBodyV2(changedTarget)).targetEvidenceDigest,
    ).not.toBe(
      sealTargetEvidenceV2(targetEvidenceBodyV2(baseTarget)).targetEvidenceDigest,
    )

    const baseRuntime = sealRuntimeDescriptorV2(structuredClone(RUNTIME_DESCRIPTOR_BODY_V2))
    const changedRuntime = sealRuntimeDescriptorV2(runtimeMutations[0]!)
    expect(changedRuntime.runtimeDescriptorDigest).not.toBe(
      baseRuntime.runtimeDescriptorDigest,
    )
    expect(
      sealInventoryEvidenceV2(inventoryEvidenceBodyV2(changedRuntime))
        .inventoryEvidenceDigest,
    ).not.toBe(
      sealInventoryEvidenceV2(inventoryEvidenceBodyV2(baseRuntime))
        .inventoryEvidenceDigest,
    )
  })

  it('canonicalizes set-like policy, capability, and rule arrays without mutating callers', () => {
    const target = structuredClone(TARGET_SEMANTIC_BODY_V2)
    const targetBefore = structuredClone(target)
    const targetReordered: CompatibilityTargetSemanticBodyV2 = {
      ...target,
      actionPolicies: [...target.actionPolicies].reverse(),
      capabilities: [...target.capabilities].reverse(),
    }
    expect(computeTargetSemanticDigestV2(targetReordered)).toBe(
      computeTargetSemanticDigestV2(target),
    )
    expect(target).toEqual(targetBefore)

    const runtime = structuredClone(RUNTIME_DESCRIPTOR_BODY_V2)
    const runtimeBefore = structuredClone(runtime)
    expect(computeRuntimeDescriptorDigestV2({
      ...runtime,
      capabilities: [...runtime.capabilities].reverse(),
    })).toBe(computeRuntimeDescriptorDigestV2(runtime))
    expect(runtime).toEqual(runtimeBefore)

    const input = fixtureV2()
    const secondRule = ruleV2(input.targetSemantic, input.runtimeDescriptor, {
      ruleId: 'rule:fixture-new-revision-v2',
      targetSemanticDigest: differentDigestV2(input.targetSemantic.targetSemanticDigest),
      outcome: 'requires-new-revision',
      reasonCode: 'reviewed-semantic-change',
      reason: 'The alternate stable target requires a new revision.',
    })
    const firstRule = ruleV2(input.targetSemantic, input.runtimeDescriptor)
    const forward = matrixV2([firstRule, secondRule])
    const reverse = matrixV2([secondRule, firstRule])
    expect(canonicalizeCompatibilityMatrixV2(forward)).toBe(
      canonicalizeCompatibilityMatrixV2(reverse),
    )
    expect(computeCompatibilityMatrixIdV2(canonicalizeCompatibilityMatrixV2(forward))).toBe(
      computeCompatibilityMatrixIdV2(canonicalizeCompatibilityMatrixV2(reverse)),
    )
  })

  it('returns a frozen equivalent result with the exact full and stable evaluation binding', () => {
    const input = fixtureV2()
    const resolution = createCompatibilityResolverV2().resolve(input)
    if (input.matrix.kind !== 'available') throw new Error('Expected available V2 matrix.')

    expect(resolution).toEqual({
      outcome: 'equivalent',
      code: 'exact-match',
      reasonCode: 'fixture-exact-stable-pair',
      reason: 'The reviewed stable target and runtime descriptor are an approved exact pair.',
      binding: {
        evaluatedAt: input.evaluatedAt,
        actionScope: input.targetEvidence.actionScope,
        matrixId: input.matrix.matrixId,
        matchedRuleId: 'rule:fixture-equivalent-v2',
        targetSemanticDigest: input.targetSemantic.targetSemanticDigest,
        targetEvidenceDigest: input.targetEvidence.targetEvidenceDigest,
        runtimeDescriptorDigest: input.runtimeDescriptor.runtimeDescriptorDigest,
        inventoryEvidenceDigest: input.inventoryEvidence.inventoryEvidenceDigest,
        matrixProviderProvenanceDigest: input.matrix.providerProvenanceDigest,
      },
    })
    expect(resolveCompatibilityV2(input)).toEqual(resolution)
    expect(Object.isFrozen(resolution)).toBe(true)
    if (resolution.outcome !== 'equivalent') throw new Error('Expected equivalent V2 result.')
    expect(Object.isFrozen(resolution.binding)).toBe(true)
  })

  it('returns requires-new-revision only for one explicit exact stable-pair rule', () => {
    const input = fixtureV2()
    const changedMatrix = matrixV2([
      ruleV2(input.targetSemantic, input.runtimeDescriptor, {
        ruleId: 'rule:fixture-revision-v2',
        outcome: 'requires-new-revision',
        reasonCode: 'reviewed-semantic-change',
        reason: 'The reviewed pair requires a new BusinessMatter revision.',
      }),
    ])
    const resolution = createCompatibilityResolverV2().resolve(withRawMatrixV2(input, changedMatrix))
    expect(resolution.outcome).toBe('requires-new-revision')
    if (resolution.outcome !== 'requires-new-revision') {
      throw new Error('Expected requires-new-revision V2 result.')
    }
    expect(resolution.code).toBe('semantic-change')
    expect(resolution.reasonCode).toBe('reviewed-semantic-change')
    expect(resolution.binding.matchedRuleId).toBe('rule:fixture-revision-v2')
  })

  it('fails closed on zero matches and never falls back across the V1/V2 boundary', () => {
    const resolverV2 = createCompatibilityResolverV2()
    const input = fixtureV2()
    const offPairMatrix = matrixV2([
      ruleV2(input.targetSemantic, input.runtimeDescriptor, {
        targetSemanticDigest: differentDigestV2(input.targetSemantic.targetSemanticDigest),
      }),
    ])
    expectUnknownV2(
      resolverV2.resolve(withRawMatrixV2(input, offPairMatrix)),
      'no-matching-rule',
    )

    const v1Resolution = createCompatibilityResolver().resolve(input)
    expect(v1Resolution.outcome).toBe('unknown')
    if (v1Resolution.outcome !== 'unknown') throw new Error('V1 must reject V2 input.')
    expect(v1Resolution.code).toBe('invalid-request')

    expectUnknownV2(resolverV2.resolve(fixture()), 'invalid-request')

    const mixed = structuredClone(input) as unknown as Record<string, unknown>
    Reflect.set(mixed, 'fallbackMatrix', fixture().matrix)
    expectUnknownV2(resolverV2.resolve(mixed), 'invalid-request')
  })

  it('detects independently forged stable and full digests before matrix lookup', () => {
    const resolver = createCompatibilityResolverV2()
    const input = fixtureV2()

    expectUnknownV2(
      resolver.resolve({
        ...input,
        targetSemantic: {
          ...input.targetSemantic,
          targetSemanticDigest: differentDigestV2(input.targetSemantic.targetSemanticDigest),
        },
      }),
      'target-semantic-digest-mismatch',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        targetEvidence: {
          ...input.targetEvidence,
          targetEvidenceDigest: differentDigestV2(input.targetEvidence.targetEvidenceDigest),
        },
      }),
      'target-evidence-digest-mismatch',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        runtimeDescriptor: {
          ...input.runtimeDescriptor,
          runtimeDescriptorDigest: differentDigestV2(
            input.runtimeDescriptor.runtimeDescriptorDigest,
          ),
        },
      }),
      'runtime-descriptor-digest-mismatch',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        inventoryEvidence: {
          ...input.inventoryEvidence,
          inventoryEvidenceDigest: differentDigestV2(
            input.inventoryEvidence.inventoryEvidenceDigest,
          ),
        },
      }),
      'inventory-evidence-digest-mismatch',
    )

    const forgedTargetLink = sealTargetEvidenceV2({
      ...targetEvidenceBodyV2(input.targetSemantic),
      targetSemanticDigest: differentDigestV2(input.targetSemantic.targetSemanticDigest),
    })
    expectUnknownV2(
      resolver.resolve({ ...input, targetEvidence: forgedTargetLink }),
      'target-stable-binding-mismatch',
    )

    const forgedRuntimeLink = sealInventoryEvidenceV2({
      ...inventoryEvidenceBodyV2(input.runtimeDescriptor),
      runtimeDescriptorDigest: differentDigestV2(input.runtimeDescriptor.runtimeDescriptorDigest),
    })
    expectUnknownV2(
      resolver.resolve({ ...input, inventoryEvidence: forgedRuntimeLink }),
      'runtime-stable-binding-mismatch',
    )

    expectUnknownV2(
      resolver.resolve({
        ...input,
        currentRevision: {
          ...input.currentRevision,
          revisionId: 'revision:stale',
        },
      }),
      'target-not-current',
    )
  })

  it('accepts only exact SemVer or valid calendar versions at every V2 version entry point', () => {
    const resolver = createCompatibilityResolverV2()
    const input = fixtureV2()
    const invalidVersions = [
      '1.x',
      '*',
      '^1.2.3',
      '~1.2.0',
      '>=1.2.0',
      '1 || 2',
      'latest',
      'main',
      'production',
      'release',
      '2026-02-30',
    ] as const

    for (const version of invalidVersions) {
      const target = structuredClone(input.targetSemantic)
      Reflect.set(target.provider, 'version', version)
      expectUnknownV2(
        resolver.resolve({ ...input, targetSemantic: target }),
        'target-semantic-invalid',
      )
      expect(() =>
        computeTargetSemanticDigestV2({
          ...TARGET_SEMANTIC_BODY_V2,
          provider: { ...TARGET_SEMANTIC_BODY_V2.provider, version },
        }),
      ).toThrow(TypeError)
    }

    const runtime = structuredClone(input.runtimeDescriptor)
    Reflect.set(runtime.host, 'version', '^0.1.0')
    expectUnknownV2(
      resolver.resolve({ ...input, runtimeDescriptor: runtime }),
      'runtime-descriptor-invalid',
    )

    if (input.matrix.kind !== 'available') throw new Error('Expected available V2 matrix.')
    const artifact = JSON.parse(input.matrix.canonicalMatrix) as CompatibilityMatrixV2
    const invalidIssuerArtifact = {
      ...artifact,
      issuer: { ...artifact.issuer, version: 'release' },
    }
    const canonicalMatrix = JSON.stringify(invalidIssuerArtifact)
    expectUnknownV2(
      resolver.resolve({
        ...input,
        matrix: {
          ...input.matrix,
          canonicalMatrix,
          matrixId: computeCompatibilityMatrixIdV2(canonicalMatrix),
        },
      }),
      'matrix-artifact-invalid',
    )
  })

  it('rejects unknown contract versions, wrong namespaces, undeclared actions, and extra fields', () => {
    const resolver = createCompatibilityResolverV2()
    const input = fixtureV2()

    expectUnknownV2(
      resolver.resolve({
        ...input,
        targetSemantic: {
          ...input.targetSemantic,
          schemaVersion: 'sage.compatibility-target-semantic.v3',
        },
      }),
      'target-semantic-invalid',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        runtimeDescriptor: {
          ...input.runtimeDescriptor,
          canonicalizationVersion: 'sage.compatibility-canonical-json.v3',
        },
      }),
      'runtime-descriptor-invalid',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        targetEvidence: {
          ...input.targetEvidence,
          schemaVersion: 'sage.compatibility-target-evidence.v3',
        },
      }),
      'target-evidence-invalid',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        inventoryEvidence: {
          ...input.inventoryEvidence,
          canonicalizationVersion: 'sage.compatibility-canonical-json.v3',
        },
      }),
      'inventory-evidence-invalid',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        targetSemantic: {
          ...input.targetSemantic,
          targetSemanticDigest: input.runtimeDescriptor.runtimeDescriptorDigest,
        },
      }),
      'target-semantic-invalid',
    )

    const undeclaredAction = sealTargetEvidenceV2({
      ...targetEvidenceBodyV2(input.targetSemantic),
      actionScope: 'catalog.delete-everything',
    })
    expectUnknownV2(
      resolver.resolve({ ...input, targetEvidence: undeclaredAction }),
      'target-action-not-declared',
    )

    const extraFieldTarget = structuredClone(input.targetSemantic) as unknown as Record<
      string,
      unknown
    >
    Reflect.set(extraFieldTarget, 'token', 'secret-must-not-be-classified')
    const extraFieldResult = resolver.resolve({ ...input, targetSemantic: extraFieldTarget })
    expectUnknownV2(extraFieldResult, 'target-semantic-invalid')
    expect(JSON.stringify(extraFieldResult)).not.toContain('secret-must-not-be-classified')

    if (input.matrix.kind !== 'available') throw new Error('Expected available V2 matrix.')
    const artifact = JSON.parse(input.matrix.canonicalMatrix) as CompatibilityMatrixV2
    for (const invalidArtifact of [
      { ...artifact, schemaVersion: 'sage.compatibility-matrix.v3' },
      { ...artifact, semanticVersion: '3.0.0' },
      { ...artifact, targetContractVersion: 'sage.compatibility-target-semantic.v3' },
      { ...artifact, runtimeContractVersion: 'sage.runtime-descriptor.v3' },
    ]) {
      const canonicalMatrix = JSON.stringify(invalidArtifact)
      expectUnknownV2(
        resolver.resolve({
          ...input,
          matrix: {
            ...input.matrix,
            canonicalMatrix,
            matrixId: computeCompatibilityMatrixIdV2(canonicalMatrix),
          },
        }),
        'matrix-artifact-invalid',
      )
    }

    const v1Input = fixture()
    if (v1Input.matrix.kind !== 'available') throw new Error('Expected available V1 matrix.')
    const v1MatrixEnvelope = {
      ...input.matrix,
      matrixId: v1Input.matrix.matrixId,
      canonicalMatrix: v1Input.matrix.canonicalMatrix,
    }
    expectUnknownV2(
      resolver.resolve({ ...input, matrix: v1MatrixEnvelope }),
      'matrix-artifact-invalid',
    )
  })

  it('keeps compound failures in parse, digest, cross-link, current, action, then provider order', () => {
    const resolver = createCompatibilityResolverV2()
    const input = fixtureV2()
    const staleCurrentRevision = { ...input.currentRevision, revisionId: 'revision:stale' }
    const forgedTargetDigest = {
      ...input.targetSemantic,
      targetSemanticDigest: differentDigestV2(input.targetSemantic.targetSemanticDigest),
    }
    const invalidTargetEvidence = structuredClone(input.targetEvidence) as unknown as Record<
      string,
      unknown
    >
    Reflect.set(invalidTargetEvidence, 'unexpected', true)
    const invalidRuntimeDescriptor = structuredClone(input.runtimeDescriptor)
    Reflect.set(invalidRuntimeDescriptor.host, 'version', 'release')
    const invalidInventoryEvidence = structuredClone(input.inventoryEvidence) as unknown as Record<
      string,
      unknown
    >
    Reflect.set(invalidInventoryEvidence, 'unexpected', true)
    const forgedTargetEvidenceDigest = {
      ...input.targetEvidence,
      targetEvidenceDigest: differentDigestV2(input.targetEvidence.targetEvidenceDigest),
    }
    const undeclaredAction = sealTargetEvidenceV2({
      ...targetEvidenceBodyV2(input.targetSemantic),
      actionScope: 'catalog.delete-everything',
    })
    const forgedRuntimeDigest = {
      ...input.runtimeDescriptor,
      runtimeDescriptorDigest: differentDigestV2(
        input.runtimeDescriptor.runtimeDescriptorDigest,
      ),
    }
    const forgedInventoryDigest = {
      ...input.inventoryEvidence,
      inventoryEvidenceDigest: differentDigestV2(
        input.inventoryEvidence.inventoryEvidenceDigest,
      ),
    }
    const forgedRuntimeLink = sealInventoryEvidenceV2({
      ...inventoryEvidenceBodyV2(input.runtimeDescriptor),
      runtimeDescriptorDigest: differentDigestV2(
        input.runtimeDescriptor.runtimeDescriptorDigest,
      ),
    })
    const forgedTargetLink = sealTargetEvidenceV2({
      ...targetEvidenceBodyV2(input.targetSemantic),
      targetSemanticDigest: differentDigestV2(input.targetSemantic.targetSemanticDigest),
    })

    expectUnknownV2(
      resolver.resolve({
        ...input,
        targetSemantic: forgedTargetDigest,
        targetEvidence: invalidTargetEvidence,
      }),
      'target-evidence-invalid',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        targetSemantic: forgedTargetDigest,
        runtimeDescriptor: invalidRuntimeDescriptor,
      }),
      'runtime-descriptor-invalid',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        targetEvidence: forgedTargetEvidenceDigest,
        inventoryEvidence: invalidInventoryEvidence,
      }),
      'inventory-evidence-invalid',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        targetSemantic: forgedTargetDigest,
        inventoryEvidence: invalidInventoryEvidence,
      }),
      'inventory-evidence-invalid',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        currentRevision: staleCurrentRevision,
        runtimeDescriptor: forgedRuntimeDigest,
      }),
      'runtime-descriptor-digest-mismatch',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        targetEvidence: undeclaredAction,
        inventoryEvidence: forgedInventoryDigest,
      }),
      'inventory-evidence-digest-mismatch',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        currentRevision: staleCurrentRevision,
        inventoryEvidence: forgedRuntimeLink,
      }),
      'runtime-stable-binding-mismatch',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        currentRevision: staleCurrentRevision,
        targetEvidence: forgedTargetLink,
      }),
      'target-stable-binding-mismatch',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        runtimeDescriptor: forgedRuntimeDigest,
        matrix: { kind: 'unavailable' },
      }),
      'runtime-descriptor-digest-mismatch',
    )
  })

  it('rejects duplicate identities and action scopes instead of canonicalizing them away', () => {
    const resolver = createCompatibilityResolverV2()
    const input = fixtureV2()
    const duplicateTarget = structuredClone(input.targetSemantic)
    Reflect.set(duplicateTarget, 'capabilities', [
      ...duplicateTarget.capabilities,
      structuredClone(duplicateTarget.capabilities[0]),
    ])
    expectUnknownV2(
      resolver.resolve({ ...input, targetSemantic: duplicateTarget }),
      'target-semantic-invalid',
    )

    const duplicateAction = structuredClone(input.targetSemantic)
    Reflect.set(duplicateAction, 'actionPolicies', [
      ...duplicateAction.actionPolicies,
      structuredClone(duplicateAction.actionPolicies[0]),
    ])
    expectUnknownV2(
      resolver.resolve({ ...input, targetSemantic: duplicateAction }),
      'target-semantic-invalid',
    )

    const duplicateRuntime = structuredClone(input.runtimeDescriptor)
    Reflect.set(duplicateRuntime, 'capabilities', [
      ...duplicateRuntime.capabilities,
      structuredClone(duplicateRuntime.capabilities[0]),
    ])
    expectUnknownV2(
      resolver.resolve({ ...input, runtimeDescriptor: duplicateRuntime }),
      'runtime-descriptor-invalid',
    )
  })

  it('rejects duplicate rule IDs, conflicts, and ambiguities globally without first-match behavior', () => {
    const resolver = createCompatibilityResolverV2()
    const input = fixtureV2()
    const current = ruleV2(input.targetSemantic, input.runtimeDescriptor)
    const offTarget = differentDigestV2(input.targetSemantic.targetSemanticDigest)
    const offRuntime = differentDigestV2(input.runtimeDescriptor.runtimeDescriptorDigest)

    const duplicateRuleId = matrixV2([
      current,
      {
        ...current,
        targetSemanticDigest: offTarget,
        runtimeDescriptorDigest: offRuntime,
      },
    ])
    expectUnknownV2(
      resolver.resolve(withRawMatrixV2(input, duplicateRuleId)),
      'matrix-rule-duplicate',
    )

    const offPathConflict = matrixV2([
      current,
      {
        ...current,
        ruleId: 'rule:off-path-equivalent-v2',
        targetSemanticDigest: offTarget,
        runtimeDescriptorDigest: offRuntime,
      },
      {
        ...current,
        ruleId: 'rule:off-path-new-revision-v2',
        targetSemanticDigest: offTarget,
        runtimeDescriptorDigest: offRuntime,
        outcome: 'requires-new-revision',
        reasonCode: 'off-path-conflict',
      },
    ])
    expectUnknownV2(
      resolver.resolve(withRawMatrixV2(input, offPathConflict)),
      'matrix-rule-conflict',
    )

    const offPathAmbiguity = matrixV2([
      current,
      {
        ...current,
        ruleId: 'rule:off-path-equivalent-a-v2',
        targetSemanticDigest: offTarget,
        runtimeDescriptorDigest: offRuntime,
      },
      {
        ...current,
        ruleId: 'rule:off-path-equivalent-b-v2',
        targetSemanticDigest: offTarget,
        runtimeDescriptorDigest: offRuntime,
      },
    ])
    expectUnknownV2(
      resolver.resolve(withRawMatrixV2(input, offPathAmbiguity)),
      'matrix-rule-ambiguous',
    )
  })

  it('enforces materialized provider, matrix, inventory lifecycle, and revocation evidence', () => {
    const resolver = createCompatibilityResolverV2()
    const input = fixtureV2()
    expectUnknownV2(
      resolver.resolve({ ...input, matrix: { kind: 'unavailable' } }),
      'matrix-provider-unavailable',
    )

    if (input.matrix.kind !== 'available') throw new Error('Expected available V2 matrix.')
    expectUnknownV2(
      resolver.resolve({
        ...input,
        matrix: { ...input.matrix, providerProvenanceDigest: `sha256:${'a'.repeat(63)}` },
      }),
      'matrix-artifact-invalid',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        matrix: { ...input.matrix, canonicalMatrix: `${input.matrix.canonicalMatrix} ` },
      }),
      'matrix-artifact-invalid',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        matrix: { ...input.matrix, matrixId: differentDigestV2(input.matrix.matrixId) },
      }),
      'matrix-id-mismatch',
    )

    const artifact = JSON.parse(input.matrix.canonicalMatrix) as CompatibilityMatrixV2
    expectUnknownV2(
      resolver.resolve(withRawMatrixV2(input, { ...artifact, validFrom: '2026-09-28T12:00:01Z' })),
      'matrix-not-active',
    )
    expectUnknownV2(
      resolver.resolve(withRawMatrixV2(input, { ...artifact, expiresAt: V2_NOW })),
      'matrix-not-active',
    )

    expectUnknownV2(
      resolver.resolve(withRawMatrixV2(input, artifact, [{
        matrixId: input.matrix.matrixId,
        revokedAt: V2_NOW,
        reasonCode: 'publisher-revoked',
        provenanceDigest: innerDigestV2('3'),
      }])),
      'matrix-revoked',
    )
    expect(resolver.resolve(withRawMatrixV2(input, artifact, [{
      matrixId: input.matrix.matrixId,
      revokedAt: '2026-09-28T12:00:01Z',
      reasonCode: 'future-revocation',
      provenanceDigest: innerDigestV2('4'),
    }])).outcome).toBe('equivalent')

    expectUnknownV2(
      resolver.resolve({
        ...input,
        inventoryEvidence: sealInventoryEvidenceV2({
          ...inventoryEvidenceBodyV2(input.runtimeDescriptor),
          observedAt: '2026-09-28T12:00:01Z',
        }),
      }),
      'inventory-not-active',
    )
    expectUnknownV2(
      resolver.resolve({
        ...input,
        inventoryEvidence: sealInventoryEvidenceV2({
          ...inventoryEvidenceBodyV2(input.runtimeDescriptor),
          expiresAt: V2_NOW,
        }),
      }),
      'inventory-not-active',
    )

    const secretRevocation = {
      matrixId: 'urn:sage:compatibility-matrix:sha256:not-a-digest-secret-987',
      revokedAt: V2_NOW,
      reasonCode: 'malformed-secret-revocation',
      provenanceDigest: innerDigestV2('5'),
    }
    const secretResult = resolver.resolve({
      ...input,
      matrix: { ...input.matrix, revocations: [secretRevocation] },
    })
    expectUnknownV2(secretResult, 'matrix-artifact-invalid')
    expect(JSON.stringify(secretResult)).not.toContain('not-a-digest-secret-987')

    expectUnknownV2(
      resolver.resolve({
        ...input,
        matrix: {
          ...input.matrix,
          revocations: [{
            matrixId: input.matrix.matrixId,
            revokedAt: V2_NOW,
            reasonCode: 'malformed-provenance',
            provenanceDigest: `sha256:${'a'.repeat(63)}`,
          }],
        },
      }),
      'matrix-artifact-invalid',
    )
  })

  it('rejects accessors and proxies without invoking hostile getters or traps', () => {
    const resolver = createCompatibilityResolverV2()
    const input = fixtureV2()
    let getterCalls = 0
    let trapCalls = 0

    const targetAccessor = structuredClone(input.targetSemantic) as unknown as Record<
      string,
      unknown
    >
    Object.defineProperty(targetAccessor, 'schemaVersion', {
      enumerable: true,
      configurable: true,
      get() {
        getterCalls += 1
        return 'sage.compatibility-target-semantic.v2'
      },
    })
    expectUnknownV2(
      resolver.resolve({ ...input, targetSemantic: targetAccessor }),
      'target-semantic-invalid',
    )
    expect(getterCalls).toBe(0)

    const policyAccessorTarget = structuredClone(input.targetSemantic)
    const policyArray = [...policyAccessorTarget.actionPolicies]
    Object.defineProperty(policyArray, '0', {
      enumerable: true,
      configurable: true,
      get() {
        getterCalls += 1
        return input.targetSemantic.actionPolicies[0]
      },
    })
    Reflect.set(policyAccessorTarget, 'actionPolicies', policyArray)
    expectUnknownV2(
      resolver.resolve({ ...input, targetSemantic: policyAccessorTarget }),
      'target-semantic-invalid',
    )
    expect(getterCalls).toBe(0)

    const descriptorProxy = new Proxy(structuredClone(input.runtimeDescriptor), {
      get(target, property, receiver) {
        trapCalls += 1
        return Reflect.get(target, property, receiver)
      },
      ownKeys(target) {
        trapCalls += 1
        return Reflect.ownKeys(target)
      },
    })
    expectUnknownV2(
      resolver.resolve({ ...input, runtimeDescriptor: descriptorProxy }),
      'runtime-descriptor-invalid',
    )
    expect(trapCalls).toBe(0)

    if (input.matrix.kind !== 'available') throw new Error('Expected available V2 matrix.')
    const matrixAccessor = structuredClone(input.matrix) as unknown as Record<string, unknown>
    Object.defineProperty(matrixAccessor, 'providerProvenanceDigest', {
      enumerable: true,
      configurable: true,
      get() {
        getterCalls += 1
        return input.matrix.kind === 'available'
          ? input.matrix.providerProvenanceDigest
          : innerDigestV2('0')
      },
    })
    expectUnknownV2(
      resolver.resolve({ ...input, matrix: matrixAccessor }),
      'matrix-artifact-invalid',
    )
    expect(getterCalls).toBe(0)

    const revoked = Proxy.revocable(structuredClone(input.inventoryEvidence), {})
    revoked.revoke()
    expectUnknownV2(
      resolver.resolve({ ...input, inventoryEvidence: revoked.proxy }),
      'inventory-evidence-invalid',
    )
  })

  it('is deterministic, preserves mutable caller inputs, and deeply freezes detached results', () => {
    const resolver = createCompatibilityResolverV2()
    const input = structuredClone(fixtureV2())
    const before = structuredClone(input)

    const first = resolver.resolve(input)
    const second = resolver.resolve(input)
    expect(first).toEqual(second)
    expect(input).toEqual(before)
    expect(Object.isFrozen(input)).toBe(false)
    expect(Object.isFrozen(input.targetSemantic)).toBe(false)
    expect(Object.isFrozen(input.inventoryEvidence)).toBe(false)
    expect(Object.isFrozen(input.matrix)).toBe(false)

    if (input.matrix.kind !== 'available') throw new Error('Expected available V2 matrix.')
    Reflect.set(input.targetSemantic.provider, 'identity', 'provider:caller-mutated')
    Reflect.set(input.inventoryEvidence, 'bootId', 'boot:caller-mutated')
    Reflect.set(input.matrix, 'matrixId', 'matrix:caller-mutated')

    expect(first).toEqual(second)
    expect(Object.isFrozen(first)).toBe(true)
    if (first.outcome === 'equivalent' || first.outcome === 'requires-new-revision') {
      expect(Object.isFrozen(first.binding)).toBe(true)
    }
  })

  it('keeps V2 synchronous, materialized-input-only, and behind the existing import firewall', () => {
    const source = readFileSync(
      new URL('../src/security/compatibility.ts', import.meta.url),
      'utf8',
    )
    const importSpecifiers = [...source.matchAll(
      /(?:from\s+|import\s*)['"]([^'"]+)['"]/gu,
    )].map((match) => match[1])
    expect(importSpecifiers).toEqual([
      '../domain/business-matter.js',
      '../base/ordering.js',
      '../base/exact-string.js',
      '../base/exact-timestamp.js',
      './exact-array.js',
      './exact-key-record.js',
      './hash-urn.js',
    ])
    expect(source).not.toMatch(
      /\bimport\s*\(|\brequire\s*\(|process\.env|Date\.now|\bfetch\s*\(/u,
    )

    const missingEvaluationTime = structuredClone(fixtureV2()) as unknown as Record<
      string,
      unknown
    >
    Reflect.deleteProperty(missingEvaluationTime, 'evaluatedAt')
    expectUnknownV2(
      createCompatibilityResolverV2().resolve(missingEvaluationTime),
      'invalid-request',
    )
  })
})
