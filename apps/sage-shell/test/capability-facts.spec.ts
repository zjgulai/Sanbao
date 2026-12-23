/**
 * WP-D08-10 / SB-Q2: `GATE-ADM-7D` static supply admission gate & `CapabilityFactRecord`.
 *
 * Gate references: this spec is the dedicated test reference for the static admission gate
 * (`apps/sage-shell/src/security/capability-facts.ts`), paired with the runtime readiness gate
 * (`GATE-RUN-7D`) tests in `capability-registry.spec.ts` / `store-v2-access-plan-t02.spec.ts`.
 * The two gates must stay distinct: `GATE-ADM-7D` grants a static `approved` admission credential
 * (cloud supply ceiling `M2`), while `GATE-RUN-7D` observes seven runtime booleans.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  CAPABILITY_ADMISSION_DIMENSIONS,
  CAPABILITY_ADMISSION_GATE_ID,
  CAPABILITY_FACT_RECORD_SCHEMA,
  CAPABILITY_RUNTIME_GATE_ID,
  CAPABILITY_SUPPLY_CEILING,
  computeCapabilityFactRecordDigest,
  deriveCapabilityAdmissionFacts,
  evaluateCapabilityAdmissionFacts,
  inspectCapabilityFacts,
  sealCapabilityFactRecord,
  validateCapabilityFactRecord,
  type CapabilityFactInput,
  type CapabilityFactRecord,
  type SevenDimCapabilityFacts,
} from '../src/security/capability-facts.js'
import {
  CAPABILITY_SEVEN_DIMENSIONS,
  computeCapabilitySevenDimVector,
  evaluateCapabilitySevenDimGate,
} from '../src/security/capability-registry.js'

const NOW = Date.parse('2026-12-23T12:00:00.000Z')
const SHA256 = 'a'.repeat(64)

function baseInput(): CapabilityFactInput {
  return {
    capabilityId: 'capability:official:invoice-ocr',
    capabilityVersion: '1.2.3',
    source: {
      sourceId: 'source:official:sage-market',
      sourceKind: 'official',
      license: 'Apache-2.0',
      licenseVerified: true,
      artifactSha256: SHA256,
      signatureVerified: true,
      versionPinned: true,
    },
    contract: {
      contractDigest: `sha256:${'b'.repeat(64)}`,
      boundaryVerified: true,
      permissionTier: 'read_only',
    },
    acceptance: {
      signed: true,
      signedBy: 'reviewer:li-liang',
      signedAt: '2026-12-20T00:00:00.000Z',
      makerRef: 'maker:zhou-jian',
    },
    authorization: {
      granted: true,
      principalRef: 'principal:org-01',
      tenantRef: 'tenant:org-01',
    },
    runtimeDependencies: {
      dependenciesReady: true,
      refs: ['runtime:sage-shell@2.5.0'],
    },
    validity: {
      active: true,
      activeFrom: '2026-12-01T00:00:00.000Z',
      activeUntil: '2027-01-01T00:00:00.000Z',
    },
    nowMs: NOW,
  }
}

function sealedBase(): Extract<ReturnType<typeof sealCapabilityFactRecord>, { readonly ok: true }> {
  const sealed = sealCapabilityFactRecord(baseInput())
  if (!sealed.ok) throw new Error(`base input must seal: ${sealed.reason}`)
  return sealed
}

describe('WP-D08-10 / SB-Q2 GATE-ADM-7D static supply admission', () => {
  it('keeps the seven static admission dimensions and gate identity separate from GATE-RUN-7D', () => {
    expect(CAPABILITY_ADMISSION_GATE_ID).toBe('GATE-ADM-7D')
    expect(CAPABILITY_RUNTIME_GATE_ID).toBe('GATE-RUN-7D')
    expect(CAPABILITY_ADMISSION_GATE_ID).not.toBe(CAPABILITY_RUNTIME_GATE_ID)
    expect(CAPABILITY_SUPPLY_CEILING).toBe('M2')
    expect(CAPABILITY_FACT_RECORD_SCHEMA).toBe('sage.capability-fact-record.v1')
    expect(CAPABILITY_ADMISSION_DIMENSIONS).toEqual([
      'provenanceAndLicenseVerified',
      'officialSourcePinnedAndSigned',
      'contractAndBoundaryVerified',
      'independentAcceptanceSigned',
      'actorAndAccountAuthorized',
      'runtimeDependenciesReady',
      'versionAndValidityActive',
    ])
    expect(CAPABILITY_SEVEN_DIMENSIONS).toEqual([
      'mounted', 'observed', 'enabled', 'approved', 'compatible', 'authorized', 'available',
    ])
    // Zero overlap between static admission dimensions and runtime readiness dimensions.
    for (const runtimeDim of CAPABILITY_SEVEN_DIMENSIONS) {
      expect(CAPABILITY_ADMISSION_DIMENSIONS as readonly string[]).not.toContain(runtimeDim)
    }
  })

  it('seals a valid seven-dimension fact record into a frozen, digest-bound approved admission', () => {
    const sealed = sealedBase()
    expect(sealed.ok).toBe(true)
    expect(sealed.gateId).toBe('GATE-ADM-7D')
    expect(sealed.admissionState).toBe('approved')
    expect(sealed.cloudSupplyCeiling).toBe('M2')
    expect(sealed.staticAdmissionOnly).toBe(true)
    expect(sealed.unmetDimensions).toEqual([])
    expect(sealed.facts).toEqual({
      provenanceAndLicenseVerified: true,
      officialSourcePinnedAndSigned: true,
      contractAndBoundaryVerified: true,
      independentAcceptanceSigned: true,
      actorAndAccountAuthorized: true,
      runtimeDependenciesReady: true,
      versionAndValidityActive: true,
    })
    expect(sealed.record.gateId).toBe('GATE-ADM-7D')
    expect(sealed.record.schemaVersion).toBe(CAPABILITY_FACT_RECORD_SCHEMA)
    expect(sealed.record.sealedDigest).toMatch(/^urn:sage:capability-fact-record:sha256:[0-9a-f]{64}$/u)
    expect(Object.isFrozen(sealed)).toBe(true)
    expect(Object.isFrozen(sealed.record)).toBe(true)
    expect(Object.isFrozen(sealed.facts)).toBe(true)
    // No merged single-boolean shortcut or runtime readiness vector leaks out of sealing.
    for (const forbidden of ['isAdmitted', 'isReady', 'mounted', 'observed', 'enabled', 'compatible', 'available']) {
      expect(Object.hasOwn(sealed, forbidden)).toBe(false)
      expect(Object.hasOwn(sealed.record, forbidden)).toBe(false)
    }
    // The seal is deterministic for the same evidence and inspection passes with matching context.
    const { sealedDigest: _seal, ...sealedBody } = sealed.record
    expect(computeCapabilityFactRecordDigest(sealedBody)).toBe(sealed.record.sealedDigest)
    const inspected = inspectCapabilityFacts(sealed.record, { nowMs: NOW })
    expect(inspected.ok).toBe(true)
    if (inspected.ok) {
      expect(inspected.gateId).toBe('GATE-ADM-7D')
      expect(inspected.admissionState).toBe('approved')
      expect(inspected.staticAdmissionOnly).toBe(true)
      expect(inspected.record).toEqual(sealed.record)
    }
    expect(validateCapabilityFactRecord(sealed.record, { nowMs: NOW })).toEqual(inspected)
  })

  it('pure derivation and facts evaluation surface exact unmet dimensions without collapsing them', () => {
    const facts = deriveCapabilityAdmissionFacts(baseInput())
    expect(Object.values(facts).every(Boolean)).toBe(true)

    const evaluated = evaluateCapabilityAdmissionFacts(facts)
    expect(evaluated.ok).toBe(true)
    if (evaluated.ok) {
      expect(evaluated.allPassed).toBe(true)
      expect(evaluated.unmetDimensions).toEqual([])
    }

    const partial = evaluateCapabilityAdmissionFacts({
      ...facts,
      independentAcceptanceSigned: false,
      versionAndValidityActive: false,
    })
    expect(partial.ok).toBe(true)
    if (partial.ok) {
      expect(partial.allPassed).toBe(false)
      expect(partial.unmetDimensions).toEqual(['independentAcceptanceSigned', 'versionAndValidityActive'])
    }

    const expired = deriveCapabilityAdmissionFacts({ ...baseInput(), nowMs: Date.parse('2027-01-02T00:00:00.000Z') })
    expect(expired.versionAndValidityActive).toBe(false)
  })

  it('rejects conflated runtime GATE-RUN-7D vectors, merged booleans, missing or non-boolean evidence', () => {
    expect(evaluateCapabilityAdmissionFacts({ isAdmitted: true })).toMatchObject({
      ok: false,
      code: 'capability-facts-conflation-forbidden',
    })
    expect(evaluateCapabilityAdmissionFacts({ isReady: true })).toMatchObject({
      ok: false,
      code: 'capability-facts-conflation-forbidden',
    })
    expect(evaluateCapabilityAdmissionFacts({
      mounted: true, observed: true, enabled: true, approved: true,
      compatible: true, authorized: true, available: true,
    })).toMatchObject({ ok: false, code: 'capability-facts-conflation-forbidden' })

    const facts = deriveCapabilityAdmissionFacts(baseInput())
    for (const invalid of [
      { ...facts, isAdmitted: true },
      { ...facts, mounted: true },
      { ...facts, contractAndBoundaryVerified: 'true' },
      Object.fromEntries(Object.entries(facts).slice(0, 6)),
      { ...facts, extra: true },
      null,
    ]) {
      expect(evaluateCapabilityAdmissionFacts(invalid)).toMatchObject({ ok: false })
    }

    expect(sealCapabilityFactRecord({ ...baseInput(), isAdmitted: true } as never)).toMatchObject({
      ok: false,
      code: 'capability-facts-conflation-forbidden',
    })
    expect(sealCapabilityFactRecord({
      ...baseInput(),
      source: { ...baseInput().source, mounted: true } as never,
    })).toMatchObject({ ok: false, code: 'capability-facts-conflation-forbidden' })
    expect(sealCapabilityFactRecord(baseInput().source as never)).toMatchObject({
      ok: false,
      code: 'capability-fact-record-invalid',
    })
  })

  it('refuses non-official or unpinned sources with capability-official-source-unpinned', () => {
    const cases: readonly Partial<CapabilityFactInput['source']>[] = [
      { sourceKind: 'community' },
      { sourceKind: 'untrusted' },
      { artifactSha256: 'not-a-sha256-pin' },
      { artifactSha256: 'A'.repeat(64) },
      { versionPinned: false },
      { signatureVerified: false },
    ]
    for (const override of cases) {
      const input = baseInput()
      const result = sealCapabilityFactRecord({
        ...input,
        source: { ...input.source, ...override },
      })
      expect(result.ok, JSON.stringify(override)).toBe(false)
      if (!result.ok) {
        expect(result.code).toBe('capability-official-source-unpinned')
        expect(result.unmetDimensions).toContain('officialSourcePinnedAndSigned')
      }
    }
    // first-party official sources are admissible; community is not.
    const firstParty = sealCapabilityFactRecord({
      ...baseInput(),
      source: { ...baseInput().source, sourceKind: 'first-party' },
    })
    expect(firstParty.ok).toBe(true)
  })

  it('refuses records with unmet independent facts and names every unmet dimension', () => {
    const cases: ReadonlyArray<{
      readonly label: string
      readonly override: Partial<CapabilityFactInput>
      readonly expected: readonly string[]
    }> = [
      {
        label: 'license unverified',
        override: { source: { ...baseInput().source, licenseVerified: false } },
        expected: ['provenanceAndLicenseVerified'],
      },
      {
        label: 'contract boundary unverified',
        override: { contract: { ...baseInput().contract, boundaryVerified: false } },
        expected: ['contractAndBoundaryVerified'],
      },
      {
        label: 'permission tier exceeds read_only ceiling',
        override: { contract: { ...baseInput().contract, permissionTier: 'execute' } },
        expected: ['contractAndBoundaryVerified'],
      },
      {
        label: 'acceptance unsigned',
        override: { acceptance: { ...baseInput().acceptance, signed: false } },
        expected: ['independentAcceptanceSigned'],
      },
      {
        label: 'maker self-signed acceptance is not independent',
        override: { acceptance: { ...baseInput().acceptance, makerRef: baseInput().acceptance.signedBy } },
        expected: ['independentAcceptanceSigned'],
      },
      {
        label: 'actor unauthorized',
        override: { authorization: { ...baseInput().authorization, granted: false } },
        expected: ['actorAndAccountAuthorized'],
      },
      {
        label: 'runtime dependency not ready',
        override: { runtimeDependencies: { ...baseInput().runtimeDependencies, dependenciesReady: false } },
        expected: ['runtimeDependenciesReady'],
      },
      {
        label: 'validity flag off',
        override: { validity: { ...baseInput().validity, active: false } },
        expected: ['versionAndValidityActive'],
      },
      {
        label: 'validity window expired',
        override: { nowMs: Date.parse('2027-01-02T00:00:00.000Z') },
        expected: ['versionAndValidityActive'],
      },
      {
        label: 'multiple unmet facts preserved in dimension order',
        override: {
          acceptance: { ...baseInput().acceptance, signed: false },
          authorization: { ...baseInput().authorization, granted: false },
          runtimeDependencies: { ...baseInput().runtimeDependencies, dependenciesReady: false },
        },
        expected: ['independentAcceptanceSigned', 'actorAndAccountAuthorized', 'runtimeDependenciesReady'],
      },
    ]
    for (const testCase of cases) {
      const result = sealCapabilityFactRecord({ ...baseInput(), ...testCase.override })
      expect(result.ok, testCase.label).toBe(false)
      if (!result.ok) {
        expect(result.code, testCase.label).toBe('capability-independent-fact-unmet')
        expect(result.unmetDimensions, testCase.label).toEqual(testCase.expected)
        expect(result.reason).toContain(testCase.expected[0]!)
      }
    }
  })

  it('detects tampering, schema corruption and conflated sealed records fail-closed', () => {
    const sealed = sealedBase()
    const record = sealed.record

    const tamperedSource: CapabilityFactRecord = {
      ...record,
      source: { ...record.source, licenseVerified: false },
    }
    expect(inspectCapabilityFacts(tamperedSource, { nowMs: NOW })).toMatchObject({
      ok: false,
      code: 'capability-fact-record-tampered',
    })
    const tamperedFacts: CapabilityFactRecord = {
      ...record,
      facts: { ...record.facts, independentAcceptanceSigned: false },
    }
    expect(inspectCapabilityFacts(tamperedFacts, { nowMs: NOW })).toMatchObject({
      ok: false,
      code: 'capability-fact-record-tampered',
    })
    // Recomputing the digest over forged evidence is still refused: facts must not be promoted.
    const { sealedDigest: _oldSeal, ...recordBody } = record
    const forgedBody: Omit<CapabilityFactRecord, 'sealedDigest'> = {
      ...recordBody,
      acceptance: { ...record.acceptance, signed: false },
      facts: { ...record.facts, independentAcceptanceSigned: false },
    }
    const forgedRecord: CapabilityFactRecord = {
      ...forgedBody,
      sealedDigest: computeCapabilityFactRecordDigest(forgedBody),
    }
    const forgedInspection = inspectCapabilityFacts(forgedRecord, {
      nowMs: NOW,
      actorAuthorized: true,
      dependenciesReady: true,
    })
    expect(forgedInspection.ok).toBe(false)
    if (!forgedInspection.ok) {
      expect(forgedInspection.code).toBe('capability-independent-fact-unmet')
      expect(forgedInspection.unmetDimensions).toEqual(['independentAcceptanceSigned'])
    }

    expect(inspectCapabilityFacts({ ...record, isAdmitted: true }, { nowMs: NOW })).toMatchObject({
      ok: false,
      code: 'capability-facts-conflation-forbidden',
    })
    expect(inspectCapabilityFacts({ ...record, schemaVersion: 'sage.capability-fact-record.v0' }, { nowMs: NOW })).toMatchObject({
      ok: false,
      code: 'capability-fact-record-invalid',
    })
    expect(inspectCapabilityFacts({ ...record, gateId: 'GATE-RUN-7D' }, { nowMs: NOW })).toMatchObject({
      ok: false,
      code: 'capability-fact-record-invalid',
    })
    expect(inspectCapabilityFacts('not-a-record', { nowMs: NOW })).toMatchObject({
      ok: false,
      code: 'capability-fact-record-invalid',
    })
  })

  it('inspection context may only narrow facts — never promote a false fact or merge runtime vectors', () => {
    const sealed = sealedBase()
    const record = sealed.record

    expect(inspectCapabilityFacts(record, { nowMs: NOW, actorAuthorized: false })).toMatchObject({
      ok: false,
      code: 'capability-independent-fact-unmet',
      unmetDimensions: ['actorAndAccountAuthorized'],
    })
    expect(inspectCapabilityFacts(record, { nowMs: NOW, principalRef: 'principal:someone-else' })).toMatchObject({
      ok: false,
      code: 'capability-independent-fact-unmet',
      unmetDimensions: ['actorAndAccountAuthorized'],
    })
    expect(inspectCapabilityFacts(record, { nowMs: NOW, tenantRef: 'tenant:other' })).toMatchObject({
      ok: false,
      code: 'capability-independent-fact-unmet',
      unmetDimensions: ['actorAndAccountAuthorized'],
    })
    expect(inspectCapabilityFacts(record, { nowMs: NOW, dependenciesReady: false })).toMatchObject({
      ok: false,
      code: 'capability-independent-fact-unmet',
      unmetDimensions: ['runtimeDependenciesReady'],
    })
    expect(inspectCapabilityFacts(record, { nowMs: Date.parse('2027-02-01T00:00:00.000Z') })).toMatchObject({
      ok: false,
      code: 'capability-independent-fact-unmet',
      unmetDimensions: ['versionAndValidityActive'],
    })
    expect(inspectCapabilityFacts(record, { nowMs: NOW, principalRef: record.authorization.principalRef, tenantRef: record.authorization.tenantRef })).toMatchObject({
      ok: true,
    })
    expect(inspectCapabilityFacts(record, { nowMs: NOW, mounted: true } as never)).toMatchObject({
      ok: false,
      code: 'capability-facts-conflation-forbidden',
    })
    expect(inspectCapabilityFacts(record, { nowMs: NOW, isReady: true } as never)).toMatchObject({
      ok: false,
      code: 'capability-facts-conflation-forbidden',
    })
    expect(inspectCapabilityFacts(record, { nowMs: NOW, unknownKey: 'x' } as never)).toMatchObject({
      ok: false,
      code: 'capability-fact-record-invalid',
    })
  })

  it('static GATE-ADM-7D approval never implies GATE-RUN-7D runtime readiness', () => {
    const sealed = sealedBase()
    expect(sealed.ok).toBe(true)

    // Runtime gate requires all seven live booleans; an approved static admission does not supply them.
    expect(evaluateCapabilitySevenDimGate({ isAdmitted: true })).toMatchObject({
      ok: false,
      code: 'capability-facts-conflation-forbidden',
    })
    const runtimeVector = computeCapabilitySevenDimVector({
      mounted: false,
      observed: false,
      enabled: false,
      approved: true,
      compatible: false,
      authorized: false,
      available: false,
    })
    const runtimeGate = evaluateCapabilitySevenDimGate(runtimeVector)
    expect(runtimeGate.ok).toBe(true)
    if (runtimeGate.ok) {
      expect(runtimeGate.value.allPassed).toBe(false)
      expect(runtimeGate.value.unmetDimensions).toEqual([
        'mounted', 'observed', 'enabled', 'compatible', 'authorized', 'available',
      ])
    }
    // Conversely, an all-true runtime vector cannot replace the static fact record input.
    expect(sealCapabilityFactRecord({
      mounted: true, observed: true, enabled: true, approved: true,
      compatible: true, authorized: true, available: true,
    } as never)).toMatchObject({ ok: false, code: 'capability-facts-conflation-forbidden' })
  })

  it('keeps the static admission kernel free of runtime I/O imports', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../src/security/capability-facts.ts'), 'utf8')
    expect(source).not.toMatch(/node:(?:fs|net|http|https|child_process|worker_threads)/u)
    expect(source).not.toMatch(/from ['"]electron['"]/u)
    expect(source).not.toMatch(/\b(?:fetch|globalThis)\b/u)
    expect(source).toContain("export const CAPABILITY_ADMISSION_GATE_ID = 'GATE-ADM-7D'")
    expect(source).toContain('export function sealCapabilityFactRecord')
    expect(source).toContain('export function inspectCapabilityFacts')
  })
})

// Compile-time guard that the exported fact shape stays the exact seven-dimension object.
const _dimensionTypeCheck: Record<keyof SevenDimCapabilityFacts, boolean> = {
  provenanceAndLicenseVerified: true,
  officialSourcePinnedAndSigned: true,
  contractAndBoundaryVerified: true,
  independentAcceptanceSigned: true,
  actorAndAccountAuthorized: true,
  runtimeDependenciesReady: true,
  versionAndValidityActive: true,
}
void _dimensionTypeCheck
