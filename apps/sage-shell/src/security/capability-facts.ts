/**
 * WP-D08-10 / SB-Q2: `CapabilityFactRecord` and the static supply admission gate `GATE-ADM-7D`.
 *
 * Scope boundary (never conflate with runtime readiness):
 * - `GATE-ADM-7D` evaluates seven **static/governance** admission facts before a capability asset
 *   may enter the organisation supply catalog or mint a static `approved` credential (cloud supply
 *   ceiling `M2`). Its dimensions are `SevenDimCapabilityFacts` (aligned with the Store V2 desktop
 *   pairing spec §2.2): provenanceAndLicenseVerified, officialSourcePinnedAndSigned,
 *   contractAndBoundaryVerified, independentAcceptanceSigned, actorAndAccountAuthorized,
 *   runtimeDependenciesReady, versionAndValidityActive.
 * - `GATE-RUN-7D` (`capability-registry.ts` `evaluateCapabilitySevenDimGate`) remains the runtime
 *   seven-boolean host vector `[mounted, observed, enabled, approved, compatible, authorized,
 *   available]`. This module never reads or emits that vector, never collapses its own seven facts
 *   into a single `isAdmitted` / `isReady` boolean, and never derives `mounted` / `authorized` /
 *   `available` from a static admission result.
 */
import { canonicalJson } from '../base/canonical-json.js'
import { exactString } from '../base/exact-string.js'
import { exactTimestamp, parseExactTimestamp } from '../base/exact-timestamp.js'
import { freezeDeep } from '../base/freeze.js'
import { hashUrn } from './hash-urn.js'
import { inspectPlainRecord } from './inspect-plain-record.js'

export const CAPABILITY_ADMISSION_GATE_ID = 'GATE-ADM-7D' as const
export const CAPABILITY_RUNTIME_GATE_ID = 'GATE-RUN-7D' as const
export const CAPABILITY_FACT_RECORD_SCHEMA = 'sage.capability-fact-record.v1' as const
export const CAPABILITY_ADMISSION_HASH_NAMESPACE = 'capability-fact-record' as const
export const CAPABILITY_SUPPLY_CEILING = 'M2' as const

export const CAPABILITY_ADMISSION_DIMENSIONS = Object.freeze([
  'provenanceAndLicenseVerified',
  'officialSourcePinnedAndSigned',
  'contractAndBoundaryVerified',
  'independentAcceptanceSigned',
  'actorAndAccountAuthorized',
  'runtimeDependenciesReady',
  'versionAndValidityActive',
] as const)

export type CapabilityAdmissionDimension = (typeof CAPABILITY_ADMISSION_DIMENSIONS)[number]

/** The seven independent static admission facts. Never collapsed into one boolean. */
export interface SevenDimCapabilityFacts {
  readonly provenanceAndLicenseVerified: boolean
  readonly officialSourcePinnedAndSigned: boolean
  readonly contractAndBoundaryVerified: boolean
  readonly independentAcceptanceSigned: boolean
  readonly actorAndAccountAuthorized: boolean
  readonly runtimeDependenciesReady: boolean
  readonly versionAndValidityActive: boolean
}

export type SevenDimFactKey = keyof SevenDimCapabilityFacts

/** Alias for callers that prefer an admission-specific name. */
export type CapabilityAdmissionFacts = SevenDimCapabilityFacts

export type CapabilitySourceKind = 'official' | 'first-party' | 'community' | 'untrusted'
export type CapabilityPermissionTier = 'read_only' | 'draft_write' | 'execute'

export interface CapabilityFactInput {
  readonly capabilityId: string
  readonly capabilityVersion: string
  readonly source: {
    readonly sourceId: string
    readonly sourceKind: CapabilitySourceKind
    readonly license: string
    readonly licenseVerified: boolean
    readonly artifactSha256: string
    readonly signatureVerified: boolean
    readonly versionPinned: boolean
  }
  readonly contract: {
    readonly contractDigest: string
    readonly boundaryVerified: boolean
    readonly permissionTier: CapabilityPermissionTier
  }
  readonly acceptance: {
    readonly signed: boolean
    readonly signedBy: string
    readonly signedAt: string
    readonly makerRef?: string
  }
  readonly authorization: {
    readonly granted: boolean
    readonly principalRef: string
    readonly tenantRef: string
  }
  readonly runtimeDependencies: {
    readonly dependenciesReady: boolean
    readonly refs?: readonly string[]
  }
  readonly validity: {
    readonly active: boolean
    readonly activeFrom: string
    readonly activeUntil: string
  }
  /** Optional reference instant for the active-window check; defaults to Date.now(). */
  readonly nowMs?: number
}

export interface CapabilityFactRecord {
  readonly schemaVersion: typeof CAPABILITY_FACT_RECORD_SCHEMA
  readonly gateId: typeof CAPABILITY_ADMISSION_GATE_ID
  readonly capabilityId: string
  readonly capabilityVersion: string
  readonly source: {
    readonly sourceId: string
    readonly sourceKind: CapabilitySourceKind
    readonly license: string
    readonly licenseVerified: boolean
    readonly artifactSha256: string
    readonly signatureVerified: boolean
    readonly versionPinned: boolean
  }
  readonly contract: {
    readonly contractDigest: string
    readonly boundaryVerified: boolean
    readonly permissionTier: CapabilityPermissionTier
  }
  readonly acceptance: {
    readonly signed: boolean
    readonly signedBy: string
    readonly signedAt: string
    readonly makerRef?: string
  }
  readonly authorization: {
    readonly granted: boolean
    readonly principalRef: string
    readonly tenantRef: string
  }
  readonly runtimeDependencies: {
    readonly dependenciesReady: boolean
    readonly refs: readonly string[]
  }
  readonly validity: {
    readonly active: boolean
    readonly activeFrom: string
    readonly activeUntil: string
  }
  readonly facts: SevenDimCapabilityFacts
  readonly sealedDigest: string
}

export interface CapabilityFactsInspectionContext {
  readonly nowMs?: number
  readonly principalRef?: string
  readonly tenantRef?: string
  readonly actorAuthorized?: boolean
  readonly dependenciesReady?: boolean
}

export type CapabilityFactFailureCode =
  | 'capability-facts-conflation-forbidden'
  | 'capability-seven-dim-invalid'
  | 'capability-official-source-unpinned'
  | 'capability-independent-fact-unmet'
  | 'capability-fact-record-invalid'
  | 'capability-fact-record-tampered'

export type CapabilityFactGateResult =
  | Readonly<{
      readonly ok: true
      readonly gateId: typeof CAPABILITY_ADMISSION_GATE_ID
      readonly admissionState: 'approved'
      readonly cloudSupplyCeiling: typeof CAPABILITY_SUPPLY_CEILING
      readonly staticAdmissionOnly: true
      readonly facts: SevenDimCapabilityFacts
      readonly unmetDimensions: readonly []
      readonly record: CapabilityFactRecord
    }>
  | Readonly<{
      readonly ok: false
      readonly gateId: typeof CAPABILITY_ADMISSION_GATE_ID
      readonly code: CapabilityFactFailureCode
      readonly reason: string
      readonly facts?: SevenDimCapabilityFacts
      readonly unmetDimensions: readonly CapabilityAdmissionDimension[]
    }>

export type CapabilityAdmissionFactsResult =
  | Readonly<{
      readonly ok: true
      readonly facts: SevenDimCapabilityFacts
      readonly unmetDimensions: readonly CapabilityAdmissionDimension[]
      readonly allPassed: boolean
    }>
  | Readonly<{
      readonly ok: false
      readonly code: 'capability-facts-conflation-forbidden' | 'capability-seven-dim-invalid'
      readonly reason: string
    }>

/** GATE-RUN-7D runtime keys and merged single-boolean shortcuts are always refused here. */
const RUNTIME_GATE_DIMENSIONS = Object.freeze([
  'mounted',
  'observed',
  'enabled',
  'approved',
  'compatible',
  'authorized',
  'available',
] as const)
const MERGED_SHORTCUT_KEYS = Object.freeze([
  'isAdmitted',
  'isReady',
  'admitted',
  'ready',
  'allPassed',
] as const)
const FORBIDDEN_CONFLATION_KEYS = new Set<string>([
  ...RUNTIME_GATE_DIMENSIONS,
  ...MERGED_SHORTCUT_KEYS,
])
const SOURCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/u
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/u
const DIGEST_FIELD_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/u
const REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/u
const OFFICIAL_SOURCE_KINDS = new Set<CapabilitySourceKind>(['official', 'first-party'])
const SOURCE_KINDS = new Set<CapabilitySourceKind>(['official', 'first-party', 'community', 'untrusted'])
const PERMISSION_TIERS = new Set<CapabilityPermissionTier>(['read_only', 'draft_write', 'execute'])
const RECORD_KEYS = [
  'schemaVersion',
  'gateId',
  'capabilityId',
  'capabilityVersion',
  'source',
  'contract',
  'acceptance',
  'authorization',
  'runtimeDependencies',
  'validity',
  'facts',
  'sealedDigest',
] as const
const MAX_INSPECTION_REFS = 64

function hasForbiddenConflationKey(record: Readonly<Record<string, unknown>>): boolean {
  return Object.keys(record).some((key) => FORBIDDEN_CONFLATION_KEYS.has(key))
}

function exactKeysOf(record: Readonly<Record<string, unknown>>, required: readonly string[]): boolean {
  const keys = Object.keys(record)
  return keys.length === required.length && required.every((key) => Object.hasOwn(record, key))
}

function invalidFacts(reason: string, code: 'capability-facts-conflation-forbidden' | 'capability-seven-dim-invalid' = 'capability-seven-dim-invalid'): CapabilityAdmissionFactsResult {
  return freezeDeep({ ok: false as const, code, reason })
}

/**
 * Validates the seven independent static admission booleans. Rejects runtime GATE-RUN-7D keys
 * and merged single-boolean shortcuts with `capability-facts-conflation-forbidden`.
 */
export function evaluateCapabilityAdmissionFacts(rawFacts: unknown): CapabilityAdmissionFactsResult {
  const snapshot = inspectPlainRecord(rawFacts)
  if (snapshot === undefined) {
    return invalidFacts('Admission facts must be a plain record of seven independent booleans.', 'capability-seven-dim-invalid')
  }
  if (hasForbiddenConflationKey(snapshot.values)) {
    return invalidFacts(
      'GATE-ADM-7D forbids runtime GATE-RUN-7D dimensions and merged isAdmitted/isReady shortcuts.',
      'capability-facts-conflation-forbidden',
    )
  }
  if (!exactKeysOf(snapshot.values, CAPABILITY_ADMISSION_DIMENSIONS)) {
    return invalidFacts(
      `Admission facts must carry exactly the seven GATE-ADM-7D dimensions [${CAPABILITY_ADMISSION_DIMENSIONS.join(', ')}].`,
      'capability-seven-dim-invalid',
    )
  }
  for (const key of CAPABILITY_ADMISSION_DIMENSIONS) {
    if (typeof snapshot.values[key] !== 'boolean') {
      return invalidFacts(`Dimension ${key} must be a strict boolean.`, 'capability-seven-dim-invalid')
    }
  }
  const facts: SevenDimCapabilityFacts = freezeDeep({
    provenanceAndLicenseVerified: snapshot.values.provenanceAndLicenseVerified as boolean,
    officialSourcePinnedAndSigned: snapshot.values.officialSourcePinnedAndSigned as boolean,
    contractAndBoundaryVerified: snapshot.values.contractAndBoundaryVerified as boolean,
    independentAcceptanceSigned: snapshot.values.independentAcceptanceSigned as boolean,
    actorAndAccountAuthorized: snapshot.values.actorAndAccountAuthorized as boolean,
    runtimeDependenciesReady: snapshot.values.runtimeDependenciesReady as boolean,
    versionAndValidityActive: snapshot.values.versionAndValidityActive as boolean,
  })
  const unmetDimensions = CAPABILITY_ADMISSION_DIMENSIONS.filter((dimension) => !facts[dimension])
  return freezeDeep({
    ok: true as const,
    facts,
    unmetDimensions,
    allPassed: unmetDimensions.length === 0,
  })
}

function parseValidityWindow(input: CapabilityFactInput['validity']): { readonly activeFromMs: number; readonly activeUntilMs: number } | null {
  const activeFrom = parseExactTimestamp(input.activeFrom)
  const activeUntil = parseExactTimestamp(input.activeUntil)
  if (activeFrom === undefined || activeUntil === undefined) return null
  if (activeUntil.milliseconds <= activeFrom.milliseconds) return null
  return { activeFromMs: activeFrom.milliseconds, activeUntilMs: activeUntil.milliseconds }
}

function deriveFactsFromInput(input: CapabilityFactInput, nowMs: number): SevenDimCapabilityFacts {
  const officialKind = OFFICIAL_SOURCE_KINDS.has(input.source.sourceKind)
  const pinnedSha = SHA256_HEX_PATTERN.test(input.source.artifactSha256)
  const validityWindow = parseValidityWindow(input.validity)
  const activeAtNow = validityWindow !== null && nowMs >= validityWindow.activeFromMs && nowMs < validityWindow.activeUntilMs
  const independentReviewer = input.acceptance.makerRef === undefined
    || (input.acceptance.makerRef !== '' && input.acceptance.makerRef !== input.acceptance.signedBy)
  return freezeDeep({
    provenanceAndLicenseVerified:
      SOURCE_ID_PATTERN.test(input.source.sourceId)
      && exactString(input.source.license, undefined, 128) !== undefined
      && input.source.licenseVerified === true,
    officialSourcePinnedAndSigned:
      officialKind && pinnedSha && input.source.signatureVerified === true && input.source.versionPinned === true,
    contractAndBoundaryVerified:
      exactString(input.contract.contractDigest, DIGEST_FIELD_PATTERN, 256) !== undefined
      && input.contract.boundaryVerified === true
      && input.contract.permissionTier === 'read_only',
    independentAcceptanceSigned:
      input.acceptance.signed === true
      && exactString(input.acceptance.signedBy, undefined, 128) !== undefined
      && exactTimestamp(input.acceptance.signedAt) !== undefined
      && independentReviewer,
    actorAndAccountAuthorized:
      input.authorization.granted === true
      && exactString(input.authorization.principalRef, REF_PATTERN, 128) !== undefined
      && exactString(input.authorization.tenantRef, REF_PATTERN, 128) !== undefined,
    runtimeDependenciesReady: input.runtimeDependencies.dependenciesReady === true,
    versionAndValidityActive:
      input.validity.active === true && validityWindow !== null && activeAtNow,
  })
}

function validateEvidenceShape(input: unknown): { readonly ok: true; readonly input: CapabilityFactInput } | { readonly ok: false; readonly result: CapabilityFactGateResult } {
  const fail = (code: CapabilityFactFailureCode, reason: string): { readonly ok: false; readonly result: CapabilityFactGateResult } => ({
    ok: false,
    result: freezeDeep({
      ok: false as const,
      gateId: CAPABILITY_ADMISSION_GATE_ID,
      code,
      reason,
      unmetDimensions: [] as readonly CapabilityAdmissionDimension[],
    }),
  })
  const snapshot = inspectPlainRecord(input)
  if (snapshot === undefined) return fail('capability-fact-record-invalid', 'Capability fact input must be a plain record.')
  if (hasForbiddenConflationKey(snapshot.values)) {
    return fail(
      'capability-facts-conflation-forbidden',
      'GATE-ADM-7D input must never carry runtime GATE-RUN-7D dimensions or merged isAdmitted/isReady booleans.',
    )
  }
  const requiredTopLevel = ['capabilityId', 'capabilityVersion', 'source', 'contract', 'acceptance', 'authorization', 'runtimeDependencies', 'validity']
  const allowedTopLevel = [...requiredTopLevel, 'nowMs']
  const keys = Object.keys(snapshot.values)
  const exactTop = keys.length >= requiredTopLevel.length
    && keys.length <= allowedTopLevel.length
    && requiredTopLevel.every((key) => Object.hasOwn(snapshot.values, key))
    && keys.every((key) => allowedTopLevel.includes(key))
  if (!exactTop) return fail('capability-fact-record-invalid', 'Capability fact input is missing required evidence fields or carries unknown fields.')
  const capabilityId = exactString(snapshot.values.capabilityId, SOURCE_ID_PATTERN, 128)
  const capabilityVersion = exactString(snapshot.values.capabilityVersion, /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/u, 64)
  if (capabilityId === undefined || capabilityVersion === undefined) {
    return fail('capability-fact-record-invalid', 'capabilityId and capabilityVersion must be bounded non-empty strings.')
  }
  const source = inspectPlainRecord(snapshot.values.source)
  if (source === undefined || hasForbiddenConflationKey(source.values)) {
    return fail('capability-facts-conflation-forbidden', 'Capability source evidence must be a plain record without conflated runtime keys.')
  }
  const { sourceId, sourceKind, license, licenseVerified, artifactSha256, signatureVerified, versionPinned } = source.values
  if (typeof sourceId !== 'string' || typeof sourceKind !== 'string' || !SOURCE_KINDS.has(sourceKind as CapabilitySourceKind)
    || typeof license !== 'string' || typeof licenseVerified !== 'boolean'
    || typeof artifactSha256 !== 'string' || typeof signatureVerified !== 'boolean' || typeof versionPinned !== 'boolean') {
    return fail('capability-fact-record-invalid', 'Capability source evidence fields are malformed.')
  }
  const contract = inspectPlainRecord(snapshot.values.contract)
  if (contract === undefined || hasForbiddenConflationKey(contract.values)) {
    return fail('capability-facts-conflation-forbidden', 'Capability contract evidence must be a plain record without conflated runtime keys.')
  }
  const { contractDigest, boundaryVerified, permissionTier } = contract.values
  if (typeof contractDigest !== 'string' || typeof boundaryVerified !== 'boolean'
    || typeof permissionTier !== 'string' || !PERMISSION_TIERS.has(permissionTier as CapabilityPermissionTier)) {
    return fail('capability-fact-record-invalid', 'Capability contract evidence fields are malformed.')
  }
  const acceptance = inspectPlainRecord(snapshot.values.acceptance)
  if (acceptance === undefined || hasForbiddenConflationKey(acceptance.values)) {
    return fail('capability-facts-conflation-forbidden', 'Capability acceptance evidence must be a plain record without conflated runtime keys.')
  }
  const { signed, signedBy, signedAt, makerRef } = acceptance.values
  if (typeof signed !== 'boolean' || typeof signedBy !== 'string' || typeof signedAt !== 'string'
    || (makerRef !== undefined && typeof makerRef !== 'string')) {
    return fail('capability-fact-record-invalid', 'Capability acceptance evidence fields are malformed.')
  }
  const authorization = inspectPlainRecord(snapshot.values.authorization)
  if (authorization === undefined || hasForbiddenConflationKey(authorization.values)) {
    return fail('capability-facts-conflation-forbidden', 'Capability authorization evidence must be a plain record without conflated runtime keys.')
  }
  const { granted, principalRef, tenantRef } = authorization.values
  if (typeof granted !== 'boolean' || typeof principalRef !== 'string' || typeof tenantRef !== 'string') {
    return fail('capability-fact-record-invalid', 'Capability authorization evidence fields are malformed.')
  }
  const runtimeDependencies = inspectPlainRecord(snapshot.values.runtimeDependencies)
  if (runtimeDependencies === undefined || hasForbiddenConflationKey(runtimeDependencies.values)) {
    return fail('capability-facts-conflation-forbidden', 'Capability dependency evidence must be a plain record without conflated runtime keys.')
  }
  const { dependenciesReady, refs } = runtimeDependencies.values
  if (typeof dependenciesReady !== 'boolean' || (refs !== undefined && (!Array.isArray(refs) || refs.length > MAX_INSPECTION_REFS || refs.some((ref) => typeof ref !== 'string')))) {
    return fail('capability-fact-record-invalid', 'Capability runtime dependency evidence fields are malformed.')
  }
  const validity = inspectPlainRecord(snapshot.values.validity)
  if (validity === undefined || hasForbiddenConflationKey(validity.values)) {
    return fail('capability-facts-conflation-forbidden', 'Capability validity evidence must be a plain record without conflated runtime keys.')
  }
  const { active, activeFrom, activeUntil } = validity.values
  if (typeof active !== 'boolean' || typeof activeFrom !== 'string' || typeof activeUntil !== 'string') {
    return fail('capability-fact-record-invalid', 'Capability validity evidence fields are malformed.')
  }
  const nowMs = snapshot.values.nowMs
  if (nowMs !== undefined && (typeof nowMs !== 'number' || !Number.isFinite(nowMs))) {
    return fail('capability-fact-record-invalid', 'nowMs must be a finite number.')
  }
  return {
    ok: true,
    input: {
      capabilityId,
      capabilityVersion,
      source: {
        sourceId, sourceKind: sourceKind as CapabilitySourceKind, license, licenseVerified,
        artifactSha256, signatureVerified, versionPinned,
      },
      contract: {
        contractDigest, boundaryVerified, permissionTier: permissionTier as CapabilityPermissionTier,
      },
      acceptance: {
        signed, signedBy, signedAt,
        ...(typeof makerRef === 'string' ? { makerRef } : {}),
      },
      authorization: { granted, principalRef, tenantRef },
      runtimeDependencies: {
        dependenciesReady,
        refs: Array.isArray(refs) ? refs.filter((ref): ref is string => typeof ref === 'string') : [],
      },
      validity: { active, activeFrom, activeUntil },
      ...(typeof nowMs === 'number' ? { nowMs } : {}),
    },
  }
}

/** Pure derivation of the seven admission facts from validated evidence (no sealing). */
export function deriveCapabilityAdmissionFacts(input: CapabilityFactInput): SevenDimCapabilityFacts {
  return deriveFactsFromInput(input, input.nowMs ?? Date.now())
}

export function computeCapabilityFactRecordDigest(record: Omit<CapabilityFactRecord, 'sealedDigest'>): string {
  return hashUrn(CAPABILITY_ADMISSION_HASH_NAMESPACE, canonicalJson(record))
}

/**
 * Seals a static `GATE-ADM-7D` capability fact record. Passing mints only a static `approved`
 * admission credential (cloud supply ceiling `M2`); it never creates runtime readiness state.
 */
export function sealCapabilityFactRecord(input: CapabilityFactInput): CapabilityFactGateResult {
  const shaped = validateEvidenceShape(input)
  if (!shaped.ok) return shaped.result
  const evidence = shaped.input
  const nowMs = evidence.nowMs ?? Date.now()
  const facts = deriveFactsFromInput(evidence, nowMs)
  const evaluated = evaluateCapabilityAdmissionFacts(facts)
  if (!evaluated.ok) {
    return freezeDeep({
      ok: false as const,
      gateId: CAPABILITY_ADMISSION_GATE_ID,
      code: evaluated.code,
      reason: evaluated.reason,
      unmetDimensions: [] as readonly CapabilityAdmissionDimension[],
    })
  }
  const unmetDimensions = evaluated.unmetDimensions
  if (!facts.officialSourcePinnedAndSigned) {
    return freezeDeep({
      ok: false as const,
      gateId: CAPABILITY_ADMISSION_GATE_ID,
      code: 'capability-official-source-unpinned' as const,
      reason: 'Official source must be official/first-party, pinned by a 64-hex artifact SHA-256, version-pinned and signature-verified.',
      facts,
      unmetDimensions,
    })
  }
  if (unmetDimensions.length > 0) {
    return freezeDeep({
      ok: false as const,
      gateId: CAPABILITY_ADMISSION_GATE_ID,
      code: 'capability-independent-fact-unmet' as const,
      reason: `GATE-ADM-7D admission facts unmet: ${unmetDimensions.join(', ')}.`,
      facts,
      unmetDimensions,
    })
  }
  const body: Omit<CapabilityFactRecord, 'sealedDigest'> = {
    schemaVersion: CAPABILITY_FACT_RECORD_SCHEMA,
    gateId: CAPABILITY_ADMISSION_GATE_ID,
    capabilityId: evidence.capabilityId,
    capabilityVersion: evidence.capabilityVersion,
    source: evidence.source,
    contract: evidence.contract,
    acceptance: evidence.acceptance,
    authorization: {
      granted: evidence.authorization.granted,
      principalRef: evidence.authorization.principalRef,
      tenantRef: evidence.authorization.tenantRef,
    },
    runtimeDependencies: {
      dependenciesReady: evidence.runtimeDependencies.dependenciesReady,
      refs: [...(evidence.runtimeDependencies.refs ?? [])],
    },
    validity: evidence.validity,
    facts,
  }
  const record = freezeDeep({ ...body, sealedDigest: computeCapabilityFactRecordDigest(body) })
  return freezeDeep({
    ok: true as const,
    gateId: CAPABILITY_ADMISSION_GATE_ID,
    admissionState: 'approved' as const,
    cloudSupplyCeiling: CAPABILITY_SUPPLY_CEILING,
    staticAdmissionOnly: true as const,
    facts,
    unmetDimensions: [] as readonly [],
    record,
  })
}

function evidenceFromRecord(record: Record<string, unknown>): unknown {
  return {
    capabilityId: record.capabilityId,
    capabilityVersion: record.capabilityVersion,
    source: record.source,
    contract: record.contract,
    acceptance: record.acceptance,
    authorization: record.authorization,
    runtimeDependencies: record.runtimeDependencies,
    validity: record.validity,
  }
}

function factsEqual(left: SevenDimCapabilityFacts, right: SevenDimCapabilityFacts): boolean {
  return CAPABILITY_ADMISSION_DIMENSIONS.every((dimension) => left[dimension] === right[dimension])
}

const INSPECTION_CONTEXT_KEYS = new Set<string>([
  'nowMs', 'principalRef', 'tenantRef', 'actorAuthorized', 'dependenciesReady',
])

/**
 * Inspects a sealed `GATE-ADM-7D` record against optional current facts. Context may only narrow
 * (clear) facts — it can never promote a false fact to true, and runtime GATE-RUN-7D evidence keys
 * are rejected with `capability-facts-conflation-forbidden`.
 */
export function inspectCapabilityFacts(
  rawRecord: unknown,
  context: CapabilityFactsInspectionContext = {},
): CapabilityFactGateResult {
  const fail = (
    code: CapabilityFactFailureCode,
    reason: string,
    extra: { readonly facts?: SevenDimCapabilityFacts; readonly unmetDimensions?: readonly CapabilityAdmissionDimension[] } = {},
  ): CapabilityFactGateResult => freezeDeep({
    ok: false as const,
    gateId: CAPABILITY_ADMISSION_GATE_ID,
    code,
    reason,
    ...(extra.facts === undefined ? {} : { facts: extra.facts }),
    unmetDimensions: extra.unmetDimensions ?? [],
  })
  const snapshot = inspectPlainRecord(rawRecord)
  if (snapshot === undefined) return fail('capability-fact-record-invalid', 'Capability fact record must be a plain record.')
  if (hasForbiddenConflationKey(snapshot.values)) {
    return fail('capability-facts-conflation-forbidden', 'Sealed GATE-ADM-7D record must not carry runtime GATE-RUN-7D dimensions or merged booleans.')
  }
  if (!exactKeysOf(snapshot.values, RECORD_KEYS)) {
    return fail('capability-fact-record-invalid', 'Capability fact record keys do not match the closed schema.')
  }
  if (snapshot.values.schemaVersion !== CAPABILITY_FACT_RECORD_SCHEMA || snapshot.values.gateId !== CAPABILITY_ADMISSION_GATE_ID || typeof snapshot.values.sealedDigest !== 'string') {
    return fail('capability-fact-record-invalid', 'Capability fact record schema or gate identity is invalid.')
  }
  const factsEvaluation = evaluateCapabilityAdmissionFacts(snapshot.values.facts)
  if (!factsEvaluation.ok) return fail(factsEvaluation.code, factsEvaluation.reason)
  const contextSnapshot = inspectPlainRecord(context)
  if (contextSnapshot === undefined) return fail('capability-fact-record-invalid', 'Inspection context must be a plain record.')
  if (hasForbiddenConflationKey(contextSnapshot.values)) {
    return fail('capability-facts-conflation-forbidden', 'Inspection context must not merge runtime GATE-RUN-7D facts into GATE-ADM-7D.')
  }
  if (!Object.keys(contextSnapshot.values).every((key) => INSPECTION_CONTEXT_KEYS.has(key))) {
    return fail('capability-fact-record-invalid', 'Inspection context carries unknown fields.')
  }
  const nowMs = contextSnapshot.values.nowMs
  if (nowMs !== undefined && (typeof nowMs !== 'number' || !Number.isFinite(nowMs))) {
    return fail('capability-fact-record-invalid', 'context.nowMs must be a finite number.', { facts: factsEvaluation.facts })
  }
  const evidenceShape = validateEvidenceShape(evidenceFromRecord(snapshot.values))
  if (!evidenceShape.ok) {
    if (!evidenceShape.result.ok && evidenceShape.result.code === 'capability-facts-conflation-forbidden') return evidenceShape.result
    return fail('capability-fact-record-invalid', 'Capability fact record evidence is malformed.', { facts: factsEvaluation.facts })
  }
  const evidence = evidenceShape.input
  const record = rawRecord as CapabilityFactRecord
  const withoutDigest: Record<string, unknown> = { ...snapshot.values }
  delete withoutDigest.sealedDigest
  let expectedDigest: string
  try {
    expectedDigest = computeCapabilityFactRecordDigest(withoutDigest as unknown as Omit<CapabilityFactRecord, 'sealedDigest'>)
  } catch {
    return fail('capability-fact-record-invalid', 'Capability fact record is not serialisable.', { facts: factsEvaluation.facts })
  }
  if (record.sealedDigest !== expectedDigest) {
    return fail('capability-fact-record-tampered', 'Capability fact record digest does not match its contents.', { facts: factsEvaluation.facts })
  }
  const validityWindow = parseValidityWindow(evidence.validity)
  const factsAtWindow = deriveFactsFromInput(evidence, validityWindow?.activeFromMs ?? 0)
  if (!factsEqual(record.facts, factsAtWindow)) {
    return fail('capability-fact-record-tampered', 'Capability fact record facts do not match its sealed evidence.', { facts: factsEvaluation.facts })
  }
  const windowActiveAtNow = nowMs === undefined
    || (validityWindow !== null && nowMs >= validityWindow.activeFromMs && nowMs < validityWindow.activeUntilMs)
  const effective: SevenDimCapabilityFacts = {
    ...record.facts,
    versionAndValidityActive: record.facts.versionAndValidityActive && windowActiveAtNow,
    actorAndAccountAuthorized:
      record.facts.actorAndAccountAuthorized
      && contextSnapshot.values.actorAuthorized !== false
      && (contextSnapshot.values.principalRef === undefined || contextSnapshot.values.principalRef === record.authorization.principalRef)
      && (contextSnapshot.values.tenantRef === undefined || contextSnapshot.values.tenantRef === record.authorization.tenantRef),
    runtimeDependenciesReady:
      record.facts.runtimeDependenciesReady
      && factsAtWindow.runtimeDependenciesReady
      && contextSnapshot.values.dependenciesReady !== false,
  }
  const evaluated = evaluateCapabilityAdmissionFacts(effective)
  if (!evaluated.ok) return fail(evaluated.code, evaluated.reason)
  if (!effective.officialSourcePinnedAndSigned) {
    return fail('capability-official-source-unpinned', 'Official source pin/signature is not valid for this capability fact record.', {
      facts: evaluated.facts,
      unmetDimensions: evaluated.unmetDimensions,
    })
  }
  if (evaluated.unmetDimensions.length > 0) {
    return fail('capability-independent-fact-unmet', `GATE-ADM-7D admission facts unmet: ${evaluated.unmetDimensions.join(', ')}.`, {
      facts: evaluated.facts,
      unmetDimensions: evaluated.unmetDimensions,
    })
  }
  return freezeDeep({
    ok: true as const,
    gateId: CAPABILITY_ADMISSION_GATE_ID,
    admissionState: 'approved' as const,
    cloudSupplyCeiling: CAPABILITY_SUPPLY_CEILING,
    staticAdmissionOnly: true as const,
    facts: evaluated.facts,
    unmetDimensions: [] as readonly [],
    record,
  })
}

/** Structural validator alias for a sealed record (same result contract as inspectCapabilityFacts). */
export function validateCapabilityFactRecord(rawRecord: unknown, context: CapabilityFactsInspectionContext = {}): CapabilityFactGateResult {
  return inspectCapabilityFacts(rawRecord, context)
}
