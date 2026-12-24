import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { canonicalJson } from '../src/base/canonical-json.js'
import {
  ACCESS_PLAN_ENVELOPE_FORMAT,
  ACCESS_PLAN_SCHEMA_VERSION,
  ACCESS_PLAN_SIGNATURE_ALG,
  type AccessPlanItemWire,
  type AccessReceiptReportRequestWire,
} from '../src/domain/access-plan-contracts.js'
import type { AccessPlanItemMounterContext } from '../src/main/commerce/access-plan-item-mounters.js'
import { hydrateVerifiedArtifactsForConfirm } from '../src/main/commerce/access-plan-session-handlers.js'
import {
  ACCESS_PLAN_ARTIFACT_SAGEPACK_BUNDLE_REQUIRED,
  ACCESS_PLAN_ARTIFACT_TRUST_FIELD_FORBIDDEN,
  computeFrozenPlanDigest,
  computeWirePayloadSha256,
  containsForbiddenArtifactTrustField,
  parseDesktopAccessPlanArtifactResponse,
  parseDesktopAccessReceiptReportResponse,
  validateAccessReceiptReportRequest,
  validateStoreExecutionScope,
  verifyAndParsePulledAccessPlan,
  verifyDownloadedAccessPlanArtifact,
} from '../src/main/commerce/desktop-store-access-plan.js'
import { parseAccessPlanArtifactResponse } from '../src/main/commerce/store-files-and-deliverables.js'
import { sha256Hex } from '../src/profile/digest.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const ACCOUNT_ID = '12345678-1234-4234-8234-123456789abc'
const PLAN_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const NOW_MS = Date.parse('2026-12-18T08:30:00Z')
const PLAN_CODE = 'AP-20261218-H314'

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function validOperatingScope(overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    schema_version: '1.0',
    brand: ['acme'],
    market: ['US', 'GB'],
    channel: ['shopify', 'amazon'],
    product: ['sku-core-001'],
    period: { mode: 'date_range', start_date: '2024-01-01', end_date: '2026-01-02' },
    campaign: ['cmp-001'],
    ...overrides,
  }
}

function makeItem(overrides: Partial<AccessPlanItemWire> = {}): AccessPlanItemWire {
  return {
    slug: 'content-review',
    asset_kind: 'workflow',
    pinned_version: '1.3.0',
    capability_standard_version: '1.2.0',
    engine_interface_version: 'mcp-review-v1',
    dependency_tier: 'all',
    required: true,
    permission_tier: 'read_only',
    sanbao_bucket: '工作流',
    required_connectors: [],
    seat_id: 'AGT-030',
    automation_slot: true,
    ...overrides,
  }
}

function buildPullWire(options: {
  readonly planCode?: string
  readonly operatingScope?: unknown
  readonly items?: readonly AccessPlanItemWire[]
  readonly includeWireDigest?: boolean
  readonly payloadExtras?: Readonly<Record<string, unknown>>
  readonly envelopeExtras?: Readonly<Record<string, unknown>>
  readonly hintExtras?: Readonly<Record<string, unknown>>
} = {}): {
  readonly record: Record<string, any>
  readonly payload: Record<string, any>
  readonly digest: string
} {
  const planCode = options.planCode ?? PLAN_CODE
  const payload: Record<string, any> = {
    schema_version: ACCESS_PLAN_SCHEMA_VERSION,
    plan_id: PLAN_ID,
    plan_code: planCode,
    plan_kind: 'initial',
    account_id: ACCOUNT_ID,
    created_by_user_id: 'usr_wave_h3',
    issued_at: '2026-12-18T08:00:00Z',
    expires_at: '2026-12-19T08:00:00Z',
    max_permission_tier: 'read_only',
    operating_scope: options.operatingScope ?? validOperatingScope(),
    operating_scope_sha256: 'a'.repeat(64),
    sanbao_resource_mapping: {
      工作流: ['content-review'],
      专家: [],
      知识中心: [],
      扩展: [],
      自动化: ['content-review'],
    },
    items: [...(options.items ?? [makeItem()])],
    ...(options.payloadExtras ?? {}),
  }
  const digest = computeWirePayloadSha256(payload)!
  const includeWireDigest = options.includeWireDigest !== false
  const envelope: Record<string, any> = {
    format: ACCESS_PLAN_ENVELOPE_FORMAT,
    payload,
    payload_sha256: digest,
    signing_key_id: 'sage-store-ap-k1',
    signature_alg: ACCESS_PLAN_SIGNATURE_ALG,
    signature: 'b'.repeat(64),
    ...(includeWireDigest ? { wire_payload_sha256: digest } : {}),
    ...(options.envelopeExtras ?? {}),
  }
  const verificationHint: Record<string, any> = {
    expected_account_id: ACCOUNT_ID,
    expected_payload_sha256: digest,
    max_permission_tier: 'read_only',
    ...(includeWireDigest ? { expected_wire_payload_sha256: digest } : {}),
    ...(options.hintExtras ?? {}),
  }
  return {
    record: {
      plan_id: PLAN_ID,
      plan_code: planCode,
      account_id: ACCOUNT_ID,
      plan_state: 'claimed_pending',
      receipt_overall_state: 'pending',
      envelope,
      verification_hint: verificationHint,
    },
    payload,
    digest,
  }
}

function recomputePlanDigests(record: Record<string, any>): void {
  const digest = computeWirePayloadSha256(record.envelope.payload)
  if (digest === null) return
  record.envelope.payload_sha256 = digest
  if (typeof record.envelope.wire_payload_sha256 === 'string') {
    record.envelope.wire_payload_sha256 = digest
  }
  record.verification_hint.expected_payload_sha256 = digest
  if (typeof record.verification_hint.expected_wire_payload_sha256 === 'string') {
    record.verification_hint.expected_wire_payload_sha256 = digest
  }
}

function parsePull(record: Record<string, any>) {
  return verifyAndParsePulledAccessPlan(record, {
    requestedPlanCode: String(record.plan_code),
    expectedAccountId: String(record.account_id),
    nowMs: NOW_MS,
  })
}

function makeReceiptRequest(planSha256: string, overrides: Readonly<Record<string, unknown>> = {}): AccessReceiptReportRequestWire {
  return {
    idempotency_key: 'receipt-h3-0001',
    host_instance_id: 'host-h3-01',
    host_version: '0.3.0',
    plan_sha256: planSha256,
    retain_safe_components: true,
    retained_safe_components: true,
    reported_at: '2026-12-18T09:00:00Z',
    host_key_id: 'host-key-001',
    items: [
      {
        slug: 'content-review',
        asset_kind: 'workflow',
        required: true,
        state: 'succeeded',
        retained_safe: true,
        reason_code: '',
        message: '',
      },
    ],
    ...overrides,
  } as AccessReceiptReportRequestWire
}

function makeReceiptResponse(
  planSha256: string,
  receiptOverrides: Readonly<Record<string, unknown>> = {},
): Record<string, any> {
  return {
    plan_code: PLAN_CODE,
    plan_state: 'succeeded',
    idempotent_replay: false,
    receipt: {
      receipt_id: '33333333-3333-4333-8333-333333333333',
      overall_state: 'succeeded',
      retained_safe_components: true,
      host_instance_id: 'host-h3-01',
      host_version: '0.3.0',
      plan_sha256: planSha256,
      items: [
        {
          slug: 'content-review',
          asset_kind: 'workflow',
          required: true,
          state: 'succeeded',
          retained_safe: true,
          reason_code: '',
          message: '',
        },
      ],
      reported_at: '2026-12-18T09:00:00Z',
      created_at: '2026-12-18T09:00:01Z',
      ...receiptOverrides,
    },
  }
}

describe('Wave H3 Epoch 1.4: StoreExecutionScope strong validation', () => {
  it('accepts valid 6-dimension scopes: wildcards, rolling days, and Gregorian date ranges within 732 days', () => {
    const validScopes: Record<string, unknown>[] = [
      validOperatingScope(),
      validOperatingScope({ period: { mode: 'date_range', start_date: '2024-01-01', end_date: '2026-01-01' } }),
      validOperatingScope({ period: { mode: 'date_range', start_date: '2024-02-29', end_date: '2024-02-29' } }),
      validOperatingScope({ period: { mode: 'rolling_days', days: 1 } }),
      validOperatingScope({ period: { mode: 'rolling_days', days: 366 } }),
      validOperatingScope({ period: { mode: 'unbounded' } }),
      validOperatingScope({ market: '*', channel: '*', product: '*', campaign: '*' }),
      validOperatingScope({ campaign: 'none' }),
      validOperatingScope({ brand: ['a1', 'acme_shop-2'], campaign: ['cmp-1', 'cmp_2'] }),
    ]
    for (const scope of validScopes) {
      expect(validateStoreExecutionScope(scope), JSON.stringify(scope)).not.toBeNull()
    }

    const allChannels = [
      'amazon', 'shopify', 'tiktok_shop', 'meta_ads', 'tiktok_ads',
      'google_ads', 'youtube', 'instagram', 'reddit',
    ]
    expect(validateStoreExecutionScope(validOperatingScope({ channel: allChannels }))).not.toBeNull()
    expect(validateStoreExecutionScope(validOperatingScope({ market: ['US', 'GB', 'DE', 'JP', 'FR', 'CA', 'AU'] }))).not.toBeNull()
  })

  it('rejects invalid ISO-3166 alpha-2 market codes and raw UK/EU/GLOBAL aliases', () => {
    for (const badMarkets of [
      ['ZZ'],
      ['UK'],
      ['EU'],
      ['GLOBAL'],
      ['USA'],
      ['us'],
      ['Q1'],
      ['GB', 'UK'],
      ['US', 'US'],
      [],
      Array.from({ length: 61 }, (_, idx) => idx % 2 === 0 ? 'US' : 'GB'),
    ]) {
      expect(validateStoreExecutionScope(validOperatingScope({ market: badMarkets })), JSON.stringify(badMarkets)).toBeNull()
    }
  })

  it('rejects Gregorian date ranges > 732 days and invalid calendar dates', () => {
    const badPeriods: Record<string, unknown>[] = [
      { mode: 'date_range', start_date: '2024-01-01', end_date: '2026-01-03' },
      { mode: 'date_range', start_date: '2026-01-02', end_date: '2026-01-01' },
      { mode: 'date_range', start_date: '2025-02-29', end_date: '2025-03-01' },
      { mode: 'date_range', start_date: '2024-02-30', end_date: '2024-03-01' },
      { mode: 'date_range', start_date: '2026-13-01', end_date: '2026-13-02' },
      { mode: 'date_range', start_date: '2026-00-10', end_date: '2026-01-10' },
      { mode: 'date_range', start_date: '2026-04-31', end_date: '2026-05-01' },
      { mode: 'date_range', start_date: '2026-1-1', end_date: '2026-01-02' },
      { mode: 'date_range', start_date: '0000-01-01', end_date: '2026-01-01' },
      { mode: 'date_range', start_date: '2026-01-01', end_date: '2026-01-02', extra: true },
      { mode: 'rolling_days', days: 0 },
      { mode: 'rolling_days', days: 367 },
      { mode: 'rolling_days', days: 1.5 },
      { mode: 'rolling_days', days: 30, extra: true },
      { mode: 'unbounded', days: 1 },
      { mode: 'forever' },
    ]
    for (const period of badPeriods) {
      expect(validateStoreExecutionScope(validOperatingScope({ period })), JSON.stringify(period)).toBeNull()
    }
  })

  it('rejects ghost/illegal fields, unknown dimensions, missing dimensions, and malformed dimension sets', () => {
    const badScopes: Record<string, unknown>[] = [
      validOperatingScope({ account_label: 'ghost-account' }),
      validOperatingScope({ reserved_credits: 120 }),
      validOperatingScope({ platform: 'amazon' }),
      validOperatingScope({ schema_version: '1.1' }),
      validOperatingScope({ brand: [] }),
      validOperatingScope({ brand: ['acme', 'acme'] }),
      validOperatingScope({ brand: ['Acme'] }),
      validOperatingScope({ brand: ['a'] }),
      validOperatingScope({ brand: ['a'.repeat(65)] }),
      validOperatingScope({ channel: ['ebay'] }),
      validOperatingScope({ channel: ['shopify', 'shopify'] }),
      validOperatingScope({ channel: ['amazon', 'shopify', 'tiktok_shop', 'meta_ads', 'tiktok_ads', 'google_ads', 'youtube', 'instagram', 'reddit', 'amazon'] }),
      validOperatingScope({ product: ['a'] }),
      validOperatingScope({ product: ['a..b'] }),
      validOperatingScope({ product: ['B012345678'] }),
      validOperatingScope({ product: ['sk-abcdef123'] }),
      validOperatingScope({ product: ['akia1234567890ab'] }),
      validOperatingScope({ product: ['ghp_abcdef12345'] }),
      validOperatingScope({ product: ['bearer abc123'] }),
      validOperatingScope({ campaign: ['*'] }),
      validOperatingScope({ campaign: ['none'] }),
      validOperatingScope({ campaign: ['cmp-1', 'cmp-1'] }),
      validOperatingScope({ campaign: ['sk-abcdef123'] }),
      validOperatingScope({ campaign: 'other' }),
    ]
    for (const missing of ['schema_version', 'brand', 'market', 'channel', 'product', 'period', 'campaign']) {
      const scope = validOperatingScope()
      delete scope[missing]
      badScopes.push(scope)
    }
    for (const scope of badScopes) {
      expect(validateStoreExecutionScope(scope), JSON.stringify(scope)).toBeNull()
    }
    expect(validateStoreExecutionScope(null)).toBeNull()
    expect(validateStoreExecutionScope('US')).toBeNull()
  })
})

describe('Wave H3 Epoch 1.4: canonical wire_payload_sha256 and seat_id digest integrity', () => {
  it('recomputes canonical wire_payload_sha256 over sorted-key canonical JSON including seat_id and accepts automation_slot', () => {
    const { record, payload, digest } = buildPullWire()
    expect(digest).toBe(sha256Hex(Buffer.from(canonicalJson(payload), 'utf8')))
    expect(computeWirePayloadSha256(payload)).toBe(digest)
    expect(computeFrozenPlanDigest(payload)).toBe(digest)

    const parsed = parsePull(record)
    expect(parsed.state).toBe('read')
    if (parsed.state !== 'read') return
    expect(parsed.data.frozenPlanDigest).toBe(digest)
    expect(parsed.data.envelope.payload_sha256).toBe(digest)
    expect(parsed.data.envelope.wire_payload_sha256).toBe(digest)
    expect(parsed.data.verification_hint.expected_payload_sha256).toBe(digest)
    expect(parsed.data.verification_hint.expected_wire_payload_sha256).toBe(digest)
    expect(parsed.data.envelope.payload.items[0]?.seat_id).toBe('AGT-030')
    expect(parsed.data.envelope.payload.items[0]?.automation_slot).toBe(true)
  })

  it('accepts plans without optional wire_payload_sha256 / automation_slot but still verifies canonical payload digest', () => {
    const single = buildPullWire({
      includeWireDigest: false,
      items: [{ ...makeItem(), automation_slot: undefined }],
    })
    // Remove the undefined property to model an omitted optional field.
    delete (single.record.envelope.payload.items[0] as Record<string, unknown>).automation_slot
    recomputePlanDigests(single.record)
    const parsed = parsePull(single.record)
    expect(parsed.state).toBe('read')
    if (parsed.state !== 'read') return
    expect(parsed.data.envelope.wire_payload_sha256).toBeUndefined()
    expect(parsed.data.verification_hint.expected_wire_payload_sha256).toBeUndefined()
    expect(parsed.data.envelope.payload.items[0]?.automation_slot).toBeUndefined()
  })

  it('rejects tampered payload_sha256 / wire_payload_sha256 / expected_wire_payload_sha256 and malformed digests', () => {
    const base = buildPullWire()
    const tamperedPayloadSha = cloneJson(base.record)
    tamperedPayloadSha.envelope.payload_sha256 = 'f'.repeat(64)
    expect(parsePull(tamperedPayloadSha)).toEqual({ state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' })

    const tamperedWireSha = cloneJson(base.record)
    tamperedWireSha.envelope.wire_payload_sha256 = 'e'.repeat(64)
    expect(parsePull(tamperedWireSha)).toEqual({ state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' })

    const tamperedExpectedWire = cloneJson(base.record)
    tamperedExpectedWire.verification_hint.expected_wire_payload_sha256 = 'd'.repeat(64)
    expect(parsePull(tamperedExpectedWire)).toEqual({ state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' })

    const tamperedExpectedPayload = cloneJson(base.record)
    tamperedExpectedPayload.verification_hint.expected_payload_sha256 = 'c'.repeat(64)
    expect(parsePull(tamperedExpectedPayload)).toEqual({ state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' })

    const tamperedPayloadBody = cloneJson(base.record)
    tamperedPayloadBody.envelope.payload.operating_scope.brand = ['tampered']
    expect(parsePull(tamperedPayloadBody)).toEqual({ state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' })

    const malformedWire = buildPullWire({ envelopeExtras: { wire_payload_sha256: 'abc' } })
    expect(parsePull(malformedWire.record)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    const malformedExpectedWire = buildPullWire({ hintExtras: { expected_wire_payload_sha256: 'abc' } })
    expect(parsePull(malformedExpectedWire.record)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it('rejects seat_id-stripping double-hash attacks on pulled plans and receipt plan_sha256', () => {
    const { record, payload, digest } = buildPullWire()
    const strippedPayload = cloneJson(payload)
    delete strippedPayload.items[0].seat_id
    const strippedDigest = computeWirePayloadSha256(strippedPayload)!
    expect(strippedDigest).not.toBe(digest)

    // Full payload carries seat_id, but hashes were recomputed over seat_id-stripped projection.
    const doubleHashed = cloneJson(record)
    doubleHashed.envelope.payload_sha256 = strippedDigest
    doubleHashed.envelope.wire_payload_sha256 = strippedDigest
    doubleHashed.envelope.signature = 'c'.repeat(64)
    doubleHashed.verification_hint.expected_payload_sha256 = strippedDigest
    doubleHashed.verification_hint.expected_wire_payload_sha256 = strippedDigest
    expect(parsePull(doubleHashed)).toEqual({ state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' })

    // Only wire_payload_sha256 swapped to stripped projection while payload_sha256 stays canonical.
    const wireOnlyStripped = cloneJson(record)
    wireOnlyStripped.envelope.wire_payload_sha256 = strippedDigest
    wireOnlyStripped.verification_hint.expected_wire_payload_sha256 = strippedDigest
    expect(parsePull(wireOnlyStripped)).toEqual({ state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' })

    const request = makeReceiptRequest(digest)
    expect(validateAccessReceiptReportRequest(request)).not.toBeNull()
    expect(validateAccessReceiptReportRequest(request, { expectedPlanSha256: digest })).not.toBeNull()
    expect(
      validateAccessReceiptReportRequest({ ...request, plan_sha256: strippedDigest }, { expectedPlanSha256: digest }),
    ).toBeNull()
    expect(
      validateAccessReceiptReportRequest(request, { expectedPlanSha256: strippedDigest }),
    ).toBeNull()

    const response = makeReceiptResponse(digest)
    expect(parseDesktopAccessReceiptReportResponse(response, { expectedPlanSha256: digest })).not.toBeNull()
    expect(parseDesktopAccessReceiptReportResponse(response, { expectedPlanSha256: strippedDigest })).toBeNull()
    expect(
      parseDesktopAccessReceiptReportResponse(makeReceiptResponse(strippedDigest), { expectedPlanSha256: digest }),
    ).toBeNull()
  })

  it('rejects store execution scopes with ghost fields or invalid dimensions even after digest recompute', () => {
    const badScopes: Record<string, unknown>[] = [
      { account_label: 'ghost', market: 'US' },
      validOperatingScope({ account_label: 'ghost' }),
      validOperatingScope({ market: ['UK'] }),
      validOperatingScope({ market: ['ZZ'] }),
      validOperatingScope({ period: { mode: 'date_range', start_date: '2024-01-01', end_date: '2026-01-03' } }),
      validOperatingScope({ period: { mode: 'date_range', start_date: '2025-02-29', end_date: '2025-03-01' } }),
      validOperatingScope({ channel: ['ebay'] }),
      validOperatingScope({ campaign: ['*'] }),
      { schema_version: '1.0', brand: ['acme'], market: ['US'], channel: ['shopify'], product: ['sku-core-001'], period: { mode: 'unbounded' } },
    ]
    for (const scope of badScopes) {
      const wire = buildPullWire({ operatingScope: scope })
      expect(parsePull(wire.record), JSON.stringify(scope)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    }
  })

  it('rejects unknown/illegal payload, envelope, hint, and item fields plus non-boolean automation_slot', () => {
    const payloadGhost = buildPullWire({ payloadExtras: { ghost_field: true } })
    expect(parsePull(payloadGhost.record)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })

    const envelopeGhost = buildPullWire({ envelopeExtras: { ghost_envelope_field: true } })
    expect(parsePull(envelopeGhost.record)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })

    const hintGhost = buildPullWire({ hintExtras: { ghost_hint_field: true } })
    expect(parsePull(hintGhost.record)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })

    const itemGhost = buildPullWire({
      items: [{ ...makeItem(), name_zh: '用户情绪分析' } as AccessPlanItemWire],
    })
    expect(parsePull(itemGhost.record)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })

    const badSlot = buildPullWire({
      items: [{ ...makeItem(), automation_slot: 'yes' as unknown as boolean }],
    })
    expect(parsePull(badSlot.record)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })

    const badEngine = buildPullWire({
      items: [{ ...makeItem(), engine_interface_version: '1.0.0' }],
    })
    expect(parsePull(badEngine.record)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it('accepts all 5 receipt_overall_state values on pulls and rejects unknown states', () => {
    const base = buildPullWire()
    for (const state of ['succeeded', 'failed', 'pending', 'unknown', 'partial_blocked']) {
      const wire = cloneJson(base.record)
      wire.receipt_overall_state = state
      const parsed = parsePull(wire)
      expect(parsed.state, state).toBe('read')
      if (parsed.state === 'read') expect(parsed.data.receipt_overall_state).toBe(state)
    }
    const bad = cloneJson(base.record)
    bad.receipt_overall_state = 'degraded'
    expect(parsePull(bad)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })
})

describe('Wave H3 Epoch 1.4: XREPO-04 artifact trust fields and signed_sagepack_archive fail-closed', () => {
  const forbiddenFields = ['pinnedPublicKeyPem', 'publicKeyPem', 'trustSelfSigned'] as const

  it('recursively rejects forbidden in-band trust fields in parseAccessPlanArtifactResponse and parseDesktopAccessPlanArtifactResponse', () => {
    const validBody = {
      plan_code: PLAN_CODE,
      artifact_delivery: null,
      bundle: {
        slug: 'content-review',
        asset_kind: 'workflow',
        steps: [{ instruction: 'read-only review' }],
      },
    }
    expect(parseAccessPlanArtifactResponse(PLAN_CODE, validBody)).not.toBeNull()
    expect(parseDesktopAccessPlanArtifactResponse(validBody, PLAN_CODE)).not.toBeNull()
    expect(containsForbiddenArtifactTrustField(validBody)).toBe(false)

    for (const field of forbiddenFields) {
      const variants: Record<string, unknown>[] = [
        { ...validBody, [field]: 'evil' },
        { ...validBody, bundle: { ...validBody.bundle, [field]: 'evil' } },
        {
          ...validBody,
          bundle: {
            ...validBody.bundle,
            sagepackBundle: { manifest: { signature: { [field]: 'evil' } } },
          },
        },
        {
          ...validBody,
          bundle: {
            ...validBody.bundle,
            nested: [{ deep: { [field]: true } }],
          },
        },
      ]
      for (const body of variants) {
        expect(containsForbiddenArtifactTrustField(body), `${field} scan`).toBe(true)
        expect(parseAccessPlanArtifactResponse(PLAN_CODE, body), `${field} store parser`).toBeNull()
        expect(parseDesktopAccessPlanArtifactResponse(body, PLAN_CODE), `${field} direct parser`).toBeNull()
      }
    }
  })

  it('verifyDownloadedAccessPlanArtifact rejects nested trust fields even when the bundle digest matches', () => {
    const item = makeItem({
      slug: 'artifact-item',
      asset_kind: 'workflow',
      artifact_delivery: {
        delivery_mode: 'remote_managed_run',
        signature_alg: 'none_remote_ref',
      },
    })
    const cleanBundle = { slug: 'artifact-item', asset_kind: 'workflow', steps: [{ instruction: 'ok' }] }
    const clean = verifyDownloadedAccessPlanArtifact({
      expectedPlanCode: PLAN_CODE,
      item,
      pulled: { plan_code: PLAN_CODE, artifact_delivery: null, bundle: cleanBundle },
    })
    expect(clean.ok).toBe(true)

    for (const field of forbiddenFields) {
      const taintedBundle = {
        ...cleanBundle,
        sagepackBundle: { manifest: { [field]: 'evil' } },
      }
      const taintedItem: AccessPlanItemWire = {
        ...item,
        artifact_delivery: {
          delivery_mode: 'remote_managed_run',
          signature_alg: 'none_remote_ref',
          artifact_sha256: computeFrozenPlanDigest(taintedBundle)!,
        },
      }
      const outcome = verifyDownloadedAccessPlanArtifact({
        expectedPlanCode: PLAN_CODE,
        item: taintedItem,
        pulled: { plan_code: PLAN_CODE, artifact_delivery: null, bundle: taintedBundle },
      })
      expect(outcome).toMatchObject({ ok: false, code: ACCESS_PLAN_ARTIFACT_TRUST_FIELD_FORBIDDEN })
    }
  })

  it('verifyDownloadedAccessPlanArtifact refuses signed_sagepack_archive without sagepackBundle even when entries digest matches', () => {
    const delivery = {
      delivery_mode: 'signed_sagepack_archive' as const,
      signature_alg: 'ed25519' as const,
    }
    const entriesOnlyBundle = {
      slug: 'signed-kb',
      asset_kind: 'knowledge_base',
      entries: [{ title: 'Unsigned', content: 'MUST NOT MOUNT' }],
    }
    const item = makeItem({
      slug: 'signed-kb',
      asset_kind: 'knowledge_base',
      sanbao_bucket: '知识中心',
      artifact_delivery: {
        ...delivery,
        artifact_sha256: computeFrozenPlanDigest(entriesOnlyBundle)!,
      },
    })
    const outcome = verifyDownloadedAccessPlanArtifact({
      expectedPlanCode: PLAN_CODE,
      item,
      pulled: { plan_code: PLAN_CODE, artifact_delivery: delivery, bundle: entriesOnlyBundle },
    })
    expect(outcome).toMatchObject({ ok: false, code: ACCESS_PLAN_ARTIFACT_SAGEPACK_BUNDLE_REQUIRED })
  })

  it('hydrateVerifiedArtifactsForConfirm strips unsigned entries and refuses signed_sagepack_archive missing bundle while preserving non-signed KB entries', async () => {
    const tmpBase = mkdtempSync(join(tmpdir(), 'sage-h3-signed-archive-'))
    const paths = resolveSagePaths({ home: join(tmpBase, 'home'), platform: 'darwin', root: join(tmpBase, 'sage-root') })
    ensureSageDirectoriesSync(paths)
    const mounterContext = {
      paths,
      playbookStore: { list: () => ({ state: 'read', playbooks: [] }) },
    } as unknown as AccessPlanItemMounterContext
    const hydrationBase = {
      mounterContext,
      nowMs: () => NOW_MS,
      ledgerStore: null,
    }
    const signedDelivery = {
      delivery_mode: 'signed_sagepack_archive' as const,
      signature_alg: 'ed25519' as const,
    }
    const signedKbItem = makeItem({
      slug: 'signed-kb',
      asset_kind: 'knowledge_base',
      sanbao_bucket: '知识中心',
      artifact_delivery: signedDelivery,
    })
    const signedPlan = parsePull(buildPullWire({ items: [signedKbItem] }).record)
    expect(signedPlan.state).toBe('read')
    if (signedPlan.state !== 'read') return

    try {
      // 1) Signed item with only unsigned supplemental entries: entries must not survive; artifact pull is required.
      const noPull = await hydrateVerifiedArtifactsForConfirm({
        ...hydrationBase,
        pulled: signedPlan.data,
        baseSpecs: {
          knowledgeBases: {
            'signed-kb': {
              name: 'Unsigned Local KB',
              ownershipScope: 'org',
              entries: [{ title: 'Unsigned', content: 'MUST NOT PASS' }],
            },
          },
        },
        pullArtifact: undefined,
      })
      expect(noPull.knowledgeBases?.['signed-kb']).toBeUndefined()
      expect(noPull.artifactFailures?.['signed-kb']?.code).toBe('artifact-pull-unavailable')

      // 2) Signed item with a local signed bundle plus unsigned entries: keep only the signed bundle.
      const localSignedBundle = { manifest: { format: 'sage.sagepack.v1' }, payload: 'AA==' }
      const localSigned = await hydrateVerifiedArtifactsForConfirm({
        ...hydrationBase,
        pulled: signedPlan.data,
        baseSpecs: {
          knowledgeBases: {
            'signed-kb': {
              name: 'Signed Local KB',
              ownershipScope: 'sage_pack',
              sagepackBundle: localSignedBundle,
              entries: [{ title: 'Unsigned', content: 'MUST NOT PASS' }],
            },
          },
        },
        pullArtifact: undefined,
      })
      expect(localSigned.knowledgeBases?.['signed-kb']?.sagepackBundle).toEqual(localSignedBundle)
      expect(localSigned.knowledgeBases?.['signed-kb']?.entries).toBeUndefined()

      // 3) Downloaded signed archive with entries only (no sagepackBundle): fail-closed with explicit code.
      const entriesOnlyBundle = {
        name: 'Unsigned Remote KB',
        entries: [{ title: 'Unsigned', content: 'MUST NOT MOUNT' }],
      }
      const signedItemWithSha = {
        ...signedKbItem,
        artifact_delivery: {
          ...signedDelivery,
          artifact_sha256: computeFrozenPlanDigest(entriesOnlyBundle)!,
        },
      }
      const signedPlanWithSha = parsePull(buildPullWire({ items: [signedItemWithSha] }).record)
      expect(signedPlanWithSha.state).toBe('read')
      if (signedPlanWithSha.state !== 'read') return
      const entriesOnly = await hydrateVerifiedArtifactsForConfirm({
        ...hydrationBase,
        pulled: signedPlanWithSha.data,
        baseSpecs: undefined,
        pullArtifact: async () => ({
          state: 'read',
          data: {
            plan_code: PLAN_CODE,
            artifact_delivery: signedItemWithSha.artifact_delivery as unknown as Readonly<Record<string, unknown>>,
            bundle: entriesOnlyBundle,
          },
        }),
      })
      expect(entriesOnly.artifactFailures?.['signed-kb']?.code).toBe(ACCESS_PLAN_ARTIFACT_SAGEPACK_BUNDLE_REQUIRED)
      expect(entriesOnly.knowledgeBases?.['signed-kb']).toBeUndefined()

      // 4) Downloaded signed archive with sagepackBundle plus side-loaded unsigned entries: only signed bundle is kept.
      const signedBundle = { manifest: { format: 'sage.sagepack.v1' }, payload: 'BB==' }
      const mixedBundle = {
        name: 'Signed Remote KB',
        ownershipScope: 'sage_pack',
        sagepackBundle: signedBundle,
        entries: [{ title: 'Unsigned', content: 'MUST NOT PASS' }],
      }
      const signedItemWithMixedSha = {
        ...signedKbItem,
        artifact_delivery: {
          ...signedDelivery,
          artifact_sha256: computeFrozenPlanDigest(signedBundle)!,
        },
      }
      const mixedPlan = parsePull(buildPullWire({ items: [signedItemWithMixedSha] }).record)
      expect(mixedPlan.state).toBe('read')
      if (mixedPlan.state !== 'read') return
      const mixed = await hydrateVerifiedArtifactsForConfirm({
        ...hydrationBase,
        pulled: mixedPlan.data,
        baseSpecs: undefined,
        pullArtifact: async () => ({
          state: 'read',
          data: {
            plan_code: PLAN_CODE,
            artifact_delivery: signedItemWithMixedSha.artifact_delivery as unknown as Readonly<Record<string, unknown>>,
            bundle: mixedBundle,
          },
        }),
      })
      expect(mixed.artifactFailures?.['signed-kb']).toBeUndefined()
      expect(mixed.knowledgeBases?.['signed-kb']?.sagepackBundle).toEqual(signedBundle)
      expect(mixed.knowledgeBases?.['signed-kb']?.entries).toBeUndefined()

      // 5) Ordinary non-signed KB entries remain compatible.
      const plainKbItem = makeItem({
        slug: 'plain-kb',
        asset_kind: 'knowledge_base',
        sanbao_bucket: '知识中心',
      })
      const plainPlan = parsePull(buildPullWire({ items: [plainKbItem] }).record)
      expect(plainPlan.state).toBe('read')
      if (plainPlan.state !== 'read') return
      const plain = await hydrateVerifiedArtifactsForConfirm({
        ...hydrationBase,
        pulled: plainPlan.data,
        baseSpecs: {
          knowledgeBases: {
            'plain-kb': {
              name: 'Plain KB',
              ownershipScope: 'org',
              entries: [{ title: 'Allowed card', content: 'Non-signed entries stay usable.' }],
            },
          },
        },
        pullArtifact: undefined,
      })
      expect(plain.knowledgeBases?.['plain-kb']?.entries).toEqual([
        { title: 'Allowed card', content: 'Non-signed entries stay usable.' },
      ])
      expect(plain.artifactFailures?.['plain-kb']).toBeUndefined()
    } finally {
      rmSync(tmpBase, { recursive: true, force: true })
    }
  })
})
