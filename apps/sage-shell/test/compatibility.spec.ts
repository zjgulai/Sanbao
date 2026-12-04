import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  canonicalizeCompatibilityMatrix,
  computeCompatibilityMatrixId,
  computeCompatibilityTargetDigest,
  computeRuntimeInventoryDigest,
  createCompatibilityResolver,
  type CompatibilityMatrix,
  type CompatibilityMatrixAvailable,
  type CompatibilityMatrixRule,
  type CompatibilityResolveInput,
  type CompatibilityResolution,
  type CompatibilityTarget,
  type CompatibilityTargetBody,
  type CompatibilityUnknownCode,
  type RuntimeInventory,
  type RuntimeInventoryBody,
} from '../src/security/compatibility.js'
import {
  fixture,
  rule,
  matrix,
  available,
  sealTarget,
  sealInventory,
  TARGET_BODY,
  INVENTORY_BODY,
  NOW,
} from './support/compatibility-fixtures.js'

const GOLDEN_TARGET_DIGEST = 'urn:sage:compatibility-target:sha256:c258f0c049124e408eba9e9e54bf3eabd0fb71c6187e129f83d2b64d12ce09a5'
const GOLDEN_INVENTORY_DIGEST = 'urn:sage:runtime-inventory:sha256:b25eedb4a58167986b8f21649a10a53a163dc7450f56335ab46b2d2a916cb831'
const GOLDEN_CANONICAL_MATRIX = '{"schemaVersion":"sage.compatibility-matrix.v1","canonicalizationVersion":"sage.compatibility-canonical-json.v1","semanticVersion":"1.0.0","targetContractVersion":"sage.compatibility-target.v1","inventoryContractVersion":"sage.runtime-inventory.v1","issuer":{"identity":"authority:sage-compatibility","version":"1.0.0","digest":"sha256:sage-compatibility-authority-1"},"validFrom":"2026-09-28T00:00:00Z","expiresAt":"2026-09-29T00:00:00Z","rules":[{"ruleId":"rule:fixture-equivalent","targetDigest":"urn:sage:compatibility-target:sha256:c258f0c049124e408eba9e9e54bf3eabd0fb71c6187e129f83d2b64d12ce09a5","inventoryDigest":"urn:sage:runtime-inventory:sha256:b25eedb4a58167986b8f21649a10a53a163dc7450f56335ab46b2d2a916cb831","outcome":"equivalent","reasonCode":"fixture-exact-match","reason":"The fixed fixture target and inventory are an approved exact pair."}]}'
const GOLDEN_MATRIX_ID = 'urn:sage:compatibility-matrix:sha256:d2bc282cd8d88815887627a8b82f4e5a5dbe6658216f98c4b58917853c292268'
function expectUnknown(
  resolution: CompatibilityResolution,
  code: CompatibilityUnknownCode,
): void {
  expect(resolution.outcome).toBe('unknown')
  if (resolution.outcome !== 'unknown') throw new Error(`Expected ${code}.`)
  expect(resolution.code).toBe(code)
  expect(resolution.reason.length).toBeGreaterThan(0)
  expect(Object.isFrozen(resolution)).toBe(true)
}

function withRawMatrix(
  input: CompatibilityResolveInput,
  mutate: (artifact: Record<string, unknown>) => void,
): CompatibilityResolveInput {
  if (input.matrix.kind !== 'available') throw new Error('Expected available matrix.')
  const parsed = JSON.parse(input.matrix.canonicalMatrix) as Record<string, unknown>
  mutate(parsed)
  const canonicalMatrix = JSON.stringify(parsed)
  return {
    ...input,
    matrix: {
      kind: 'available',
      matrixId: computeCompatibilityMatrixId(canonicalMatrix),
      canonicalMatrix,
      revocations: [],
    },
  }
}

describe('WT-02C.1 compatibility resolver kernel', () => {
  it('uses the frozen UTF-8 SHA-256 matrix ID contract and canonical set ordering', () => {
    expect(computeCompatibilityMatrixId('{"schemaVersion":"sage.compatibility-matrix.v1"}')).toBe(
      'urn:sage:compatibility-matrix:sha256:b6eab22e11d066142bcd61b793ceef8759fad182ec5c9e62443cab00048348e0',
    )

    const targetA = structuredClone(TARGET_BODY)
    const targetB: CompatibilityTargetBody = {
      ...structuredClone(TARGET_BODY),
      actionPolicies: [...structuredClone(TARGET_BODY.actionPolicies)].reverse(),
      capabilities: [...structuredClone(TARGET_BODY.capabilities)].reverse(),
    }
    expect(computeCompatibilityTargetDigest(targetA)).toBe(
      computeCompatibilityTargetDigest(targetB),
    )

    const inventoryA = structuredClone(INVENTORY_BODY)
    const inventoryB: RuntimeInventoryBody = {
      ...structuredClone(INVENTORY_BODY),
      capabilities: [...structuredClone(INVENTORY_BODY.capabilities)].reverse(),
    }
    expect(computeRuntimeInventoryDigest(inventoryA)).toBe(
      computeRuntimeInventoryDigest(inventoryB),
    )

    const target = sealTarget(targetA)
    const inventory = sealInventory(inventoryA)
    expect(target.targetDigest).toBe(GOLDEN_TARGET_DIGEST)
    expect(inventory.inventoryDigest).toBe(GOLDEN_INVENTORY_DIGEST)
    const goldenCanonicalMatrix = canonicalizeCompatibilityMatrix(
      matrix([rule(target, inventory)]),
    )
    expect(goldenCanonicalMatrix).toBe(GOLDEN_CANONICAL_MATRIX)
    expect(computeCompatibilityMatrixId(goldenCanonicalMatrix)).toBe(GOLDEN_MATRIX_ID)

    const first = rule(target, inventory, { ruleId: 'rule:a' })
    const second = rule(target, inventory, { ruleId: 'rule:b' })
    expect(canonicalizeCompatibilityMatrix(matrix([second, first]))).toBe(
      canonicalizeCompatibilityMatrix(matrix([first, second])),
    )

    const unicodeRuleIds = ['rule:\u{1f600}', 'rule:\u00e9', 'rule:e\u0301', 'rule:a']
    const unicodeRules = unicodeRuleIds.map((ruleId, index) => ({
      ...rule(target, inventory),
      ruleId,
      targetDigest: `urn:sage:compatibility-target:sha256:${String(index + 1).repeat(64).slice(0, 64)}`,
    }))
    const unicodeCanonical = JSON.parse(
      canonicalizeCompatibilityMatrix(matrix(unicodeRules)),
    ) as { rules: Array<{ ruleId: string }> }
    expect(unicodeCanonical.rules.map(({ ruleId }) => ruleId)).toEqual([
      'rule:a',
      'rule:e\u0301',
      'rule:\u00e9',
      'rule:\u{1f600}',
    ])
  })

  it('returns a frozen equivalent result only for one exact digest-pair rule', () => {
    const resolution = createCompatibilityResolver().resolve(fixture())

    expect(resolution).toMatchObject({
      outcome: 'equivalent',
      code: 'exact-match',
      reason: 'One exact compatibility rule authorizes this target and inventory pair.',
    })
    expect(resolution.matrixId).toMatch(
      /^urn:sage:compatibility-matrix:sha256:[0-9a-f]{64}$/u,
    )
    expect(Object.isFrozen(resolution)).toBe(true)
  })

  it('returns requires-new-revision only for one explicit semantic-change rule', () => {
    const input = fixture()
    const changedInventory = sealInventory({
      ...structuredClone(INVENTORY_BODY),
      model: {
        ...INVENTORY_BODY.model,
        version: '2026-09-02',
        digest: 'sha256:model-sage-fixture-2026-09-02',
      },
    })
    const semanticChange = rule(input.target, changedInventory, {
      ruleId: 'rule:semantic-change',
      outcome: 'requires-new-revision',
      reasonCode: 'model-behavior-changed',
      reason: 'The model change requires a new BusinessMatter revision.',
    })
    const resolution = createCompatibilityResolver().resolve({
      ...input,
      inventory: changedInventory,
      matrix: available(matrix([semanticChange])),
    })

    expect(resolution).toMatchObject({
      outcome: 'requires-new-revision',
      code: 'semantic-change',
      reason: 'One exact compatibility rule requires a new revision for this pair.',
    })
  })

  it('fails closed for zero matches and does not infer semantic change from version or capability drift', () => {
    const resolver = createCompatibilityResolver()
    const input = fixture()
    const originalMatrix = input.matrix

    const versionDrift = sealInventory({
      ...structuredClone(INVENTORY_BODY),
      provider: {
        ...INVENTORY_BODY.provider,
        version: '1.0.1',
      },
    })
    expectUnknown(
      resolver.resolve({ ...input, inventory: versionDrift, matrix: originalMatrix }),
      'no-matching-rule',
    )

    const missingCapabilityBody: RuntimeInventoryBody = {
      ...structuredClone(INVENTORY_BODY),
      capabilities: structuredClone(INVENTORY_BODY.capabilities).slice(0, -1),
    }
    expectUnknown(
      resolver.resolve({
        ...input,
        inventory: sealInventory(missingCapabilityBody),
        matrix: originalMatrix,
      }),
      'no-matching-rule',
    )

    const extraCapabilityBody: RuntimeInventoryBody = {
      ...structuredClone(INVENTORY_BODY),
      capabilities: [
        ...structuredClone(INVENTORY_BODY.capabilities),
        {
          identity: 'capability:unapproved-extra',
          version: '1.0.0',
          digest: 'sha256:unapproved-extra-1',
          configurationDigest: 'sha256:unapproved-extra-configuration-1',
          contractDigest: 'sha256:unapproved-extra-contract-1',
        },
      ],
    }
    expectUnknown(
      resolver.resolve({
        ...input,
        inventory: sealInventory(extraCapabilityBody),
        matrix: originalMatrix,
      }),
      'no-matching-rule',
    )

    const nextRevision = sealTarget({
      ...structuredClone(TARGET_BODY),
      revisionId: 'revision:catalog-003',
      revisionDigest: 'sha256:revision-catalog-003',
    })
    expectUnknown(
      resolver.resolve({
        ...input,
        currentRevision: {
          matterId: nextRevision.matterId,
          revisionId: nextRevision.revisionId,
          digest: nextRevision.revisionDigest,
        },
        target: nextRevision,
        matrix: originalMatrix,
      }),
      'no-matching-rule',
    )

    const nextBoot = sealInventory({
      ...structuredClone(INVENTORY_BODY),
      bootId: 'boot:sage-fixture-002',
      runtimeGeneration: 24,
    })
    expectUnknown(
      resolver.resolve({ ...input, inventory: nextBoot, matrix: originalMatrix }),
      'no-matching-rule',
    )
  })

  it('rejects duplicate, conflicting, and ambiguous matrix rules without first-match behavior', () => {
    const resolver = createCompatibilityResolver()
    const input = fixture()
    const exact = rule(input.target, input.inventory)

    expectUnknown(
      resolver.resolve({
        ...input,
        matrix: available(matrix([
          exact,
          { ...exact },
        ])),
      }),
      'matrix-rule-duplicate',
    )

    const conflict = {
      ...exact,
      ruleId: 'rule:conflict',
      outcome: 'requires-new-revision' as const,
    }
    expectUnknown(
      resolver.resolve({ ...input, matrix: available(matrix([exact, conflict])) }),
      'matrix-rule-conflict',
    )

    const ambiguity = { ...exact, ruleId: 'rule:ambiguous' }
    for (const rules of [[exact, ambiguity], [ambiguity, exact]]) {
      expectUnknown(
        resolver.resolve({ ...input, matrix: available(matrix(rules)) }),
        'matrix-rule-ambiguous',
      )
    }

    const offPath = {
      ...exact,
      ruleId: 'rule:off-path-a',
      targetDigest: `urn:sage:compatibility-target:sha256:${'a'.repeat(64)}`,
      inventoryDigest: `urn:sage:runtime-inventory:sha256:${'b'.repeat(64)}`,
    }
    const offPathConflict = {
      ...offPath,
      ruleId: 'rule:off-path-conflict',
      outcome: 'requires-new-revision' as const,
    }
    expectUnknown(
      resolver.resolve({
        ...input,
        matrix: available(matrix([exact, offPath, offPathConflict])),
      }),
      'matrix-rule-conflict',
    )
    const offPathAmbiguity = { ...offPath, ruleId: 'rule:off-path-ambiguous' }
    expectUnknown(
      resolver.resolve({
        ...input,
        matrix: available(matrix([offPathAmbiguity, exact, offPath])),
      }),
      'matrix-rule-ambiguous',
    )
  })

  it('rejects invalid target and inventory shapes, duplicate identities, and digest tampering', () => {
    const resolver = createCompatibilityResolver()
    const input = fixture()

    expectUnknown(
      resolver.resolve({
        ...input,
        currentRevision: { ...input.currentRevision, revisionId: 'revision:other' },
      }),
      'target-invalid',
    )
    expectUnknown(
      resolver.resolve({
        ...input,
        target: { ...input.target, targetDigest: 'sha256:tampered-target' },
      }),
      'target-digest-mismatch',
    )
    expectUnknown(
      resolver.resolve({
        ...input,
        inventory: { ...input.inventory, inventoryDigest: 'sha256:tampered-inventory' },
      }),
      'inventory-digest-mismatch',
    )

    const duplicateTarget = structuredClone(input.target) as unknown as {
      capabilities: CompatibilityTarget['capabilities'] extends readonly (infer T)[] ? T[] : never
    }
    duplicateTarget.capabilities.push(structuredClone(duplicateTarget.capabilities[0]!))
    expectUnknown(resolver.resolve({ ...input, target: duplicateTarget }), 'target-invalid')

    const duplicateInventory = structuredClone(input.inventory) as unknown as {
      capabilities: RuntimeInventory['capabilities'] extends readonly (infer T)[] ? T[] : never
    }
    duplicateInventory.capabilities.push(structuredClone(duplicateInventory.capabilities[0]!))
    expectUnknown(
      resolver.resolve({ ...input, inventory: duplicateInventory }),
      'inventory-invalid',
    )

    const duplicatePolicy = structuredClone(input.target) as unknown as {
      actionPolicies: CompatibilityTarget['actionPolicies'] extends readonly (infer T)[] ? T[] : never
    }
    duplicatePolicy.actionPolicies.push(structuredClone(duplicatePolicy.actionPolicies[0]!))
    expectUnknown(resolver.resolve({ ...input, target: duplicatePolicy }), 'target-invalid')
  })

  it('enforces the declared inventory observation window as a half-open interval', () => {
    const resolver = createCompatibilityResolver()
    const input = fixture()

    expectUnknown(
      resolver.resolve({ ...input, evaluatedAt: '2026-09-28T11:58:59Z' }),
      'inventory-not-active',
    )
    expect(resolver.resolve({
      ...input,
      evaluatedAt: '2026-09-28T11:59:00Z',
    }).outcome).toBe('equivalent')
    expectUnknown(
      resolver.resolve({ ...input, evaluatedAt: '2026-09-28T12:05:00Z' }),
      'inventory-not-active',
    )
  })

  it('validates canonical matrix bytes, identity, contract versions, lifecycle, and revocation', () => {
    const resolver = createCompatibilityResolver()
    const input = fixture()
    if (input.matrix.kind !== 'available') throw new Error('Expected available matrix.')

    expectUnknown(
      resolver.resolve({
        ...input,
        matrix: { ...input.matrix, matrixId: 'urn:sage:compatibility-matrix:sha256:deadbeef' },
      }),
      'matrix-id-mismatch',
    )

    const nonCanonical = ` ${input.matrix.canonicalMatrix}`
    expectUnknown(
      resolver.resolve({
        ...input,
        matrix: {
          ...input.matrix,
          canonicalMatrix: nonCanonical,
          matrixId: computeCompatibilityMatrixId(nonCanonical),
        },
      }),
      'matrix-artifact-invalid',
    )

    expectUnknown(
      resolver.resolve(withRawMatrix(input, (artifact) => {
        artifact.schemaVersion = 'sage.compatibility-matrix.v2'
      })),
      'matrix-artifact-invalid',
    )
    expectUnknown(
      resolver.resolve(withRawMatrix(input, (artifact) => {
        artifact.semanticVersion = '1.0.1'
      })),
      'matrix-artifact-invalid',
    )
    expectUnknown(
      resolver.resolve(withRawMatrix(input, (artifact) => {
        const issuer = artifact.issuer as Record<string, unknown>
        issuer.identity = 'authority:caller-controlled'
      })),
      'matrix-artifact-invalid',
    )
    expectUnknown(
      resolver.resolve(withRawMatrix(input, (artifact) => {
        artifact.targetContractVersion = 'sage.compatibility-target.v2'
      })),
      'matrix-artifact-invalid',
    )
    expectUnknown(
      resolver.resolve(withRawMatrix(input, (artifact) => {
        const rules = artifact.rules as Record<string, unknown>[]
        rules.push({
          ...rules[0],
          ruleId: 'rule:malformed-off-path',
          targetDigest: 'not-a-target-digest',
          inventoryDigest: 'not-an-inventory-digest',
        })
      })),
      'matrix-artifact-invalid',
    )

    expectUnknown(
      resolver.resolve(withRawMatrix(input, (artifact) => {
        artifact.validFrom = '2026-09-28T12:01:00Z'
      })),
      'matrix-not-active',
    )
    expectUnknown(
      resolver.resolve(withRawMatrix(input, (artifact) => {
        artifact.expiresAt = NOW
      })),
      'matrix-not-active',
    )
    expect(createCompatibilityResolver().resolve(
      withRawMatrix(input, (artifact) => {
        artifact.validFrom = NOW
      }),
    ).outcome).toBe('equivalent')

    expectUnknown(
      resolver.resolve({
        ...input,
        matrix: {
          ...input.matrix,
          revocations: [{
            matrixId: input.matrix.matrixId,
            revokedAt: '2026-09-28T11:00:00Z',
            reasonCode: 'publisher-revoked',
          }],
        },
      }),
      'matrix-revoked',
    )
    expectUnknown(
      resolver.resolve({
        ...input,
        matrix: {
          ...input.matrix,
          revocations: [{
            matrixId: input.matrix.matrixId,
            revokedAt: NOW,
            reasonCode: 'publisher-revoked-at-evaluation',
          }],
        },
      }),
      'matrix-revoked',
    )
    expect(resolver.resolve({
      ...input,
      matrix: {
        ...input.matrix,
        revocations: [{
          matrixId: input.matrix.matrixId,
          revokedAt: '2026-09-28T12:00:01Z',
          reasonCode: 'publisher-revoked-after-evaluation',
        }],
      },
    }).outcome).toBe('equivalent')
    expect(resolver.resolve({
      ...input,
      matrix: {
        ...input.matrix,
        revocations: [{
          matrixId: `urn:sage:compatibility-matrix:sha256:${'c'.repeat(64)}`,
          revokedAt: '2026-09-28T11:00:00Z',
          reasonCode: 'another-matrix-revoked',
        }],
      },
    }).outcome).toBe('equivalent')
  })

  it('maps materialized provider unavailability and malformed envelopes to stable safe unknown results', () => {
    const resolver = createCompatibilityResolver()
    const input = fixture()

    expectUnknown(
      resolver.resolve({ ...input, matrix: { kind: 'unavailable' } }),
      'matrix-provider-unavailable',
    )
    const malformed = {
      kind: 'unavailable',
      backendError: 'secret://credential@backend.internal',
    }
    const resolution = resolver.resolve({ ...input, matrix: malformed })
    expectUnknown(resolution, 'matrix-artifact-invalid')
    expect(JSON.stringify(resolution)).not.toContain('credential')

    expectUnknown(
      resolver.resolve({ ...input, matrix: Promise.resolve(input.matrix) }),
      'matrix-artifact-invalid',
    )

    if (input.matrix.kind !== 'available') throw new Error('Expected available matrix.')
    const invalidRevocation = resolver.resolve({
      ...input,
      matrix: {
        ...input.matrix,
        revocations: [{
          matrixId: 'secret://credential@revocation.internal',
          revokedAt: '2026-09-28T11:00:00Z',
          reasonCode: 'publisher-revoked',
        }],
      },
    })
    expectUnknown(invalidRevocation, 'matrix-artifact-invalid')
    expect(JSON.stringify(invalidRevocation)).not.toContain('credential')

    const untrustedId = resolver.resolve({
      ...input,
      matrix: {
        kind: 'available',
        matrixId: 'secret://credential@backend.internal',
        canonicalMatrix: 'not-json',
        revocations: [],
      },
    })
    expectUnknown(untrustedId, 'matrix-id-mismatch')
    expect(JSON.stringify(untrustedId)).not.toContain('credential')

    const invalidCanonical = resolver.resolve({
      ...input,
      matrix: {
        kind: 'available',
        matrixId: `urn:sage:compatibility-matrix:sha256:${'0'.repeat(64)}`,
        canonicalMatrix: 'not-json',
        revocations: [],
      },
    })
    expectUnknown(invalidCanonical, 'matrix-artifact-invalid')
    expect(invalidCanonical).not.toHaveProperty('matrixId')
  })

  it('rejects hostile records and arrays without invoking getters or Proxy traps', () => {
    const resolver = createCompatibilityResolver()
    const input = fixture()
    let getterCalls = 0
    const accessorRequest = { ...input } as Record<string, unknown>
    Object.defineProperty(accessorRequest, 'evaluatedAt', {
      enumerable: true,
      configurable: true,
      get() {
        getterCalls += 1
        return NOW
      },
    })
    expectUnknown(resolver.resolve(accessorRequest), 'invalid-request')
    expect(getterCalls).toBe(0)

    const accessorRevision = structuredClone(input.currentRevision) as Record<string, unknown>
    Object.defineProperty(accessorRevision, 'digest', {
      enumerable: true,
      configurable: true,
      get() {
        getterCalls += 1
        return input.currentRevision.digest
      },
    })
    expectUnknown(
      resolver.resolve({ ...input, currentRevision: accessorRevision }),
      'invalid-request',
    )
    expect(getterCalls).toBe(0)

    let trapCalls = 0
    const requestProxy = new Proxy({ ...input }, {
      get() {
        trapCalls += 1
        throw new Error('request proxy trap must not run')
      },
    })
    expectUnknown(resolver.resolve(requestProxy), 'invalid-request')
    expect(trapCalls).toBe(0)

    const policyArrayProxy = new Proxy([...input.target.actionPolicies], {
      get() {
        trapCalls += 1
        throw new Error('array proxy trap must not run')
      },
    })
    expectUnknown(
      resolver.resolve({
        ...input,
        target: { ...input.target, actionPolicies: policyArrayProxy },
      }),
      'target-invalid',
    )
    expect(trapCalls).toBe(0)

    const nestedProxy = new Proxy(structuredClone(input.target.provider), {
      ownKeys() {
        trapCalls += 1
        throw new Error('nested proxy trap must not run')
      },
    })
    expectUnknown(
      resolver.resolve({ ...input, target: { ...input.target, provider: nestedProxy } }),
      'target-invalid',
    )
    expect(trapCalls).toBe(0)

    const withSymbol = { ...input, [Symbol('hidden')]: true }
    expectUnknown(resolver.resolve(withSymbol), 'invalid-request')

    const withHidden = { ...input }
    Object.defineProperty(withHidden, 'hidden', { value: true, enumerable: false })
    expectUnknown(resolver.resolve(withHidden), 'invalid-request')

    const sparseTarget = structuredClone(input.target) as unknown as {
      actionPolicies: unknown[]
    }
    sparseTarget.actionPolicies = new Array(1)
    expectUnknown(resolver.resolve({ ...input, target: sparseTarget }), 'target-invalid')

    const indexAccessorTarget = structuredClone(input.target)
    const indexAccessorPolicies = [...indexAccessorTarget.actionPolicies]
    Object.defineProperty(indexAccessorPolicies, '0', {
      enumerable: true,
      configurable: true,
      get() {
        getterCalls += 1
        return input.target.actionPolicies[0]
      },
    })
    Reflect.set(indexAccessorTarget, 'actionPolicies', indexAccessorPolicies)
    expectUnknown(
      resolver.resolve({ ...input, target: indexAccessorTarget }),
      'target-invalid',
    )
    expect(getterCalls).toBe(0)

    if (input.matrix.kind !== 'available') throw new Error('Expected available matrix.')
    const matrixAccessor = structuredClone(input.matrix) as unknown as Record<string, unknown>
    Object.defineProperty(matrixAccessor, 'matrixId', {
      enumerable: true,
      configurable: true,
      get() {
        getterCalls += 1
        return input.matrix.kind === 'available' ? input.matrix.matrixId : ''
      },
    })
    expectUnknown(
      resolver.resolve({ ...input, matrix: matrixAccessor }),
      'matrix-artifact-invalid',
    )
    expect(getterCalls).toBe(0)

    const revocationAccessor = {
      matrixId: input.matrix.matrixId,
      revokedAt: '2026-09-28T11:00:00Z',
      reasonCode: 'publisher-revoked',
    }
    Object.defineProperty(revocationAccessor, 'reasonCode', {
      enumerable: true,
      configurable: true,
      get() {
        getterCalls += 1
        return 'publisher-revoked'
      },
    })
    expectUnknown(
      resolver.resolve({
        ...input,
        matrix: { ...input.matrix, revocations: [revocationAccessor] },
      }),
      'matrix-artifact-invalid',
    )
    expect(getterCalls).toBe(0)

    const revoked = Proxy.revocable(structuredClone(input.inventory), {})
    revoked.revoke()
    expectUnknown(resolver.resolve({ ...input, inventory: revoked.proxy }), 'inventory-invalid')
  })

  it('is deterministic, leaves inputs mutable, and detaches returned results from later mutation', () => {
    const resolver = createCompatibilityResolver()
    const input = structuredClone(fixture())
    const before = structuredClone(input)

    const first = resolver.resolve(input)
    const second = resolver.resolve(input)

    expect(first).toEqual(second)
    expect(input).toEqual(before)
    expect(Object.isFrozen(input)).toBe(false)
    expect(Object.isFrozen(input.target)).toBe(false)
    expect(Object.isFrozen(input.matrix)).toBe(false)

    if (input.matrix.kind !== 'available') throw new Error('Expected available matrix.')
    Reflect.set(input.target.provider, 'identity', 'provider:caller-mutated')
    Reflect.set(input.inventory.capabilities[0]!, 'version', 'caller-mutated')
    Reflect.set(input.matrix, 'matrixId', 'caller-mutated')

    expect(first).toEqual(second)
    expect(Object.isFrozen(first)).toBe(true)
  })

  it('keeps the kernel free from runtime, product, persistence, clock, and network imports', () => {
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
    expect(source).toMatch(/import type \{[\s\S]*?from '\.\.\/domain\/business-matter\.js'/u)
    expect(source).not.toMatch(/\bimport\s*\(|\brequire\s*\(|process\.env|Date\.now|\bfetch\s*\(/u)
  })
})