/**
 * AP-T01 (ADR-0687 D1/D3): Store V2 `AccessPlan` wire verifier, zero-secret canonical-JSON
 * `frozenPlanDigest` integrity/TOCTOU guard, and closed `AccessReceipt` wire codec.
 *
 * Security invariants:
 * - ZERO client-hardcoded symmetric HMAC secrets.
 * - Controlled HTTPS origin check (`validateMarketHttpsUrl` + origin-only + rejects Logto
 *   resource indicator hosts `api.*.sagegogo.com`).
 * - Computes local SHA-256 `frozenPlanDigest` over `canonicalJson(envelope.rawPayload)`,
 *   verifying exact match with `envelope.payload_sha256` and `verification_hint.expected_payload_sha256`.
 * - TOCTOU tamper check (`verifyFrozenPlanSnapshot`): any `planCode` or `frozenPlanDigest`
 *   mismatch immediately blocks and returns `PLAN_SNAPSHOT_MISMATCH`.
 */
import { timingSafeEqual } from 'node:crypto'

import { canonicalJson } from '../../base/canonical-json.js'
import { isRecord } from '../../base/record.js'
import {
  ACCESS_PLAN_CODE_RE,
  ACCESS_PLAN_ENVELOPE_FORMAT,
  ACCESS_PLAN_SCHEMA_VERSION,
  ACCESS_PLAN_SEAT_ID_RE,
  ACCESS_PLAN_SIGNATURE_ALG,
  EXPLICIT_GAP_ENGINE_INTERFACE_RE,
  type AccessPlanArtifactDeliveryWire,
  type AccessPlanArtifactSignatureAlg,
  type AccessPlanAssetKind,
  type AccessPlanDeliveryMode,
  type AccessPlanItemWire,
  type AccessPlanKind,
  type AccessPlanPayloadWire,
  type AccessPlanSanbaoBucketLabel,
  type AccessPlanSanbaoResourceMappingWire,
  type AccessPlanWireState,
  type AccessReceiptItemReportWire,
  type AccessReceiptItemState,
  type AccessReceiptOverallState,
  type AccessReceiptReportRequestWire,
  type AccessReceiptSerializedWire,
  type DesktopStoreAccessPlanArtifactResponse,
  type DesktopStoreAccessPlanPullResponse,
  type DesktopStoreAccessReceiptReportResponse,
} from '../../domain/access-plan-contracts.js'
import { sha256Hex } from '../../profile/digest.js'
import { validateMarketHttpsUrl } from '../market/safe-fetch.js'
import type { TokenVault } from '../authority/token-vault.js'

const HEX_64_RE = /^[0-9a-f]{64}$/u
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu
const RESOURCE_INDICATOR_HOST_RE = /^api\.[^.]+\.sagegogo\.com$/iu
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u

const PLAN_KINDS: readonly AccessPlanKind[] = ['initial', 'upgrade', 'scope_change']
const PLAN_STATES: readonly AccessPlanWireState[] = [
  'issued',
  'claimed_pending',
  'succeeded',
  'partial_blocked',
  'failed',
  'superseded',
  'expired',
]
const RECEIPT_ITEM_STATES: readonly AccessReceiptItemState[] = ['succeeded', 'failed', 'pending', 'unknown']
const RECEIPT_OVERALL_STATES: readonly AccessReceiptOverallState[] = [
  'succeeded',
  'partial_blocked',
  'failed',
  'pending',
  'unknown',
]
const ASSET_KINDS: readonly AccessPlanAssetKind[] = [
  'workflow',
  'workbench',
  'knowledge_base',
  'extension_package',
  'tool_service',
  'skill',
]
const ITEM_BUCKETS: readonly AccessPlanSanbaoBucketLabel[] = ['工作流', '专家', '知识中心', '扩展', '自动化']
const DELIVERY_MODES: readonly AccessPlanDeliveryMode[] = [
  'remote_managed_run',
  'claim_check_workbench',
  'atomic_skill_bundle',
  'signed_sagepack_archive',
  'host_extension_bundle',
  'connector_descriptor',
]
const ARTIFACT_SIGNATURE_ALGS: readonly AccessPlanArtifactSignatureAlg[] = [
  'ed25519',
  'hmac-sha256',
  'none_remote_ref',
]
const SAFE_MOUNT_SUBPATH_RE = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._/-]{1,160}$/u
const ALLOWED_PLAN_ITEM_KEYS = new Set([
  'slug',
  'asset_kind',
  'pinned_version',
  'capability_standard_version',
  'engine_interface_version',
  'dependency_tier',
  'required',
  'permission_tier',
  'sanbao_bucket',
  'required_connectors',
  'seat_id',
  'artifact_delivery',
])
const ALLOWED_ARTIFACT_DELIVERY_KEYS = new Set([
  'delivery_mode',
  'artifact_sha256',
  'signature_alg',
  'target_mount_subpath',
  'requires_host_restart',
])
const ALLOWED_RECEIPT_REQUEST_KEYS = new Set([
  'idempotency_key',
  'host_instance_id',
  'host_version',
  'plan_sha256',
  'retain_safe_components',
  'retained_safe_components',
  'reported_at',
  'host_signature',
  'items',
])

const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): value is T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)

const boundedText = (value: unknown, maxLen = 512): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= maxLen

export function assertControlledStoreOrigin(
  baseUrl: string,
): { readonly ok: true; readonly origin: string } | { readonly ok: false; readonly code: 'store-origin-untrusted' } {
  const verdict = validateMarketHttpsUrl(baseUrl)
  if (!verdict.ok) return { ok: false, code: 'store-origin-untrusted' }
  try {
    const parsed = new URL(baseUrl)
    if (parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') {
      return { ok: false, code: 'store-origin-untrusted' }
    }
    if (RESOURCE_INDICATOR_HOST_RE.test(parsed.hostname)) {
      return { ok: false, code: 'store-origin-untrusted' }
    }
    return { ok: true, origin: parsed.origin }
  } catch {
    return { ok: false, code: 'store-origin-untrusted' }
  }
}

/**
 * Inspects a JWS access token without logging or mutating it.
 * If the token is a 3-part JWS carrying a `scope` string claim, verifies `desktop.store` is granted.
 * Opaque test tokens (non-JWS) pass through to server-side Bearer verification.
 */
export function bearerTokenAllowsDesktopStoreScope(token: string): boolean {
  const parts = token.split('.')
  if (parts.length !== 3) return true
  const middle = parts[1]
  if (middle === undefined || middle === '') return false
  try {
    const decoded = Buffer.from(middle, 'base64url').toString('utf8')
    const claims: unknown = JSON.parse(decoded)
    if (!isRecord(claims)) return false
    if (claims.scope === undefined) return true
    if (typeof claims.scope !== 'string') return false
    return claims.scope.trim().split(/\s+/u).includes('desktop.store')
  } catch {
    return false
  }
}

export interface SafeStorageDecryptPort {
  readonly isEncryptionAvailable: () => boolean
  readonly decryptString: (encrypted: Buffer) => string
}

/**
 * Unseals a Logto OIDC Bearer token from `TokenVault` or a `safeStorage`-encrypted blob in `main`.
 */
export function createSafeStorageBearerTokenReader(input: {
  readonly vault?: Pick<TokenVault, 'refreshMaterial' | 'identitySession'>
  readonly sealedAccessToken?: () => Buffer | null
  readonly cipher?: SafeStorageDecryptPort | null
}): () => string | null {
  return () => {
    if (input.vault !== undefined) {
      const session = input.vault.identitySession()
      if (session === null || session.issuer === 'urn:sage:local-byok') return null
      const token = input.vault.refreshMaterial()?.accessToken ?? null
      return token !== null && token !== '' ? token : null
    }
    if (input.sealedAccessToken !== undefined && input.cipher != null) {
      if (!input.cipher.isEncryptionAvailable()) return null
      const buf = input.sealedAccessToken()
      if (buf === null || buf.byteLength === 0) return null
      try {
        const plain = input.cipher.decryptString(buf)
        return plain !== '' ? plain : null
      } catch {
        return null
      }
    }
    return null
  }
}

function isPlainJsonTree(value: unknown, depth = 0): boolean {
  if (depth > 24) return false
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every((item) => isPlainJsonTree(item, depth + 1))
  if (typeof value !== 'object') return false
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return false
  if (Object.prototype.hasOwnProperty.call(value, '__proto__')) return false
  return Object.values(value as Record<string, unknown>).every((item) => isPlainJsonTree(item, depth + 1))
}

/**
 * Computes deterministic SHA-256 `frozenPlanDigest` over canonical JSON UTF-8 bytes of `envelope.payload`
 * (byte-identical to `Sage-2.0` `json.dumps(payload, sort_keys=True, separators=(',', ':'), ensure_ascii=False)`).
 */
export function computeFrozenPlanDigest(envelopePayload: unknown): string | null {
  if (!isRecord(envelopePayload) || !isPlainJsonTree(envelopePayload)) return null
  try {
    const canonical = canonicalJson(envelopePayload)
    return sha256Hex(Buffer.from(canonical, 'utf8'))
  } catch {
    return null
  }
}

function constantTimeHex64Equal(left: string, right: string): boolean {
  if (!HEX_64_RE.test(left) || !HEX_64_RE.test(right)) return false
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'))
}

/**
 * TOCTOU pre-confirmation snapshot check: blocks immediately with `PLAN_SNAPSHOT_MISMATCH`
 * if `planCode` or `frozenPlanDigest` drifted between preview and user confirmation.
 */
export function verifyFrozenPlanSnapshot(input: {
  readonly expectedPlanCode: string
  readonly expectedFrozenPlanDigest: string
  readonly actualPlanCode: string
  readonly actualFrozenPlanDigest: string
}): { readonly ok: true } | { readonly ok: false; readonly code: 'PLAN_SNAPSHOT_MISMATCH' } {
  if (
    !ACCESS_PLAN_CODE_RE.test(input.expectedPlanCode)
    || input.expectedPlanCode !== input.actualPlanCode
    || !constantTimeHex64Equal(input.expectedFrozenPlanDigest, input.actualFrozenPlanDigest)
  ) {
    return { ok: false, code: 'PLAN_SNAPSHOT_MISMATCH' }
  }
  return { ok: true }
}

function parseStringList(value: unknown, maxItems = 64): readonly string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) return null
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || item.trim() === '' || item.length > 128) return null
    out.push(item)
  }
  return out
}

function parseSanbaoMapping(value: unknown): AccessPlanSanbaoResourceMappingWire | null {
  if (!isRecord(value)) return null
  const workflows = parseStringList(value['工作流'] ?? [])
  const experts = parseStringList(value['专家'] ?? [])
  const knowledge = parseStringList(value['知识中心'] ?? [])
  const extensions = parseStringList(value['扩展'] ?? [])
  const automations = parseStringList(value['自动化'] ?? [])
  if (
    workflows === null
    || experts === null
    || knowledge === null
    || extensions === null
    || automations === null
  ) {
    return null
  }
  return {
    工作流: workflows,
    专家: experts,
    知识中心: knowledge,
    扩展: extensions,
    自动化: automations,
  }
}

function parseArtifactDelivery(value: unknown): AccessPlanArtifactDeliveryWire | null {
  if (!isRecord(value)) return null
  if (!Object.keys(value).every((key) => ALLOWED_ARTIFACT_DELIVERY_KEYS.has(key))) return null
  if (!oneOf(value.delivery_mode, DELIVERY_MODES)) return null
  if (!oneOf(value.signature_alg, ARTIFACT_SIGNATURE_ALGS)) return null
  if (
    value.artifact_sha256 !== undefined
    && (typeof value.artifact_sha256 !== 'string' || !HEX_64_RE.test(value.artifact_sha256))
  ) {
    return null
  }
  if (
    value.target_mount_subpath !== undefined
    && (typeof value.target_mount_subpath !== 'string' || !SAFE_MOUNT_SUBPATH_RE.test(value.target_mount_subpath))
  ) {
    return null
  }
  if (value.requires_host_restart !== undefined && typeof value.requires_host_restart !== 'boolean') {
    return null
  }
  return {
    delivery_mode: value.delivery_mode,
    signature_alg: value.signature_alg,
    ...(value.artifact_sha256 === undefined ? {} : { artifact_sha256: value.artifact_sha256 }),
    ...(value.target_mount_subpath === undefined ? {} : { target_mount_subpath: value.target_mount_subpath }),
    ...(value.requires_host_restart === undefined ? {} : { requires_host_restart: value.requires_host_restart }),
  }
}

function parsePlanItem(value: unknown): AccessPlanItemWire | null {
  if (!isRecord(value)) return null
  if (!Object.keys(value).every((key) => ALLOWED_PLAN_ITEM_KEYS.has(key))) return null
  if (!boundedText(value.slug, 128) || !SLUG_RE.test(value.slug)) return null
  if (!oneOf(value.asset_kind, ASSET_KINDS)) return null
  if (!boundedText(value.pinned_version, 64)) return null
  if (!boundedText(value.capability_standard_version, 64)) return null
  if (!boundedText(value.engine_interface_version, 64) || EXPLICIT_GAP_ENGINE_INTERFACE_RE.test(value.engine_interface_version)) {
    return null
  }
  const dependencyTier = value.dependency_tier === 'optional' ? 'optional' : value.dependency_tier === 'all' ? 'all' : null
  if (dependencyTier === null) return null
  if (typeof value.required !== 'boolean') return null
  if (value.permission_tier !== 'read_only') return null
  if (!oneOf(value.sanbao_bucket, ITEM_BUCKETS)) return null
  const requiredConnectors = parseStringList(value.required_connectors ?? [], 32)
  if (requiredConnectors === null) return null
  if (value.seat_id !== undefined && (typeof value.seat_id !== 'string' || !ACCESS_PLAN_SEAT_ID_RE.test(value.seat_id))) {
    return null
  }
  let artifactDelivery: AccessPlanArtifactDeliveryWire | undefined
  if (value.artifact_delivery !== undefined) {
    const parsedDelivery = parseArtifactDelivery(value.artifact_delivery)
    if (parsedDelivery === null) return null
    artifactDelivery = parsedDelivery
  }
  return {
    slug: value.slug,
    asset_kind: value.asset_kind,
    pinned_version: value.pinned_version,
    capability_standard_version: value.capability_standard_version,
    engine_interface_version: value.engine_interface_version,
    dependency_tier: dependencyTier,
    required: value.required,
    permission_tier: 'read_only',
    sanbao_bucket: value.sanbao_bucket,
    required_connectors: requiredConnectors,
    ...(value.seat_id === undefined ? {} : { seat_id: value.seat_id }),
    ...(artifactDelivery === undefined ? {} : { artifact_delivery: artifactDelivery }),
  }
}

function parsePlanPayload(raw: unknown): AccessPlanPayloadWire | null {
  if (!isRecord(raw)) return null
  if (raw.schema_version !== ACCESS_PLAN_SCHEMA_VERSION) return null
  if (!boundedText(raw.plan_id, 64) || !UUID_RE.test(raw.plan_id)) return null
  if (!boundedText(raw.plan_code, 32) || !ACCESS_PLAN_CODE_RE.test(raw.plan_code)) return null
  if (!oneOf(raw.plan_kind, PLAN_KINDS)) return null
  if (!boundedText(raw.account_id, 64) || !UUID_RE.test(raw.account_id)) return null
  if (!boundedText(raw.created_by_user_id, 128)) return null
  if (!boundedText(raw.issued_at, 64) || Number.isNaN(Date.parse(raw.issued_at))) return null
  if (!boundedText(raw.expires_at, 64) || Number.isNaN(Date.parse(raw.expires_at))) return null
  if (raw.max_permission_tier !== 'read_only') return null
  if (!isRecord(raw.operating_scope)) return null
  if (typeof raw.operating_scope_sha256 !== 'string' || !HEX_64_RE.test(raw.operating_scope_sha256)) return null
  const mapping = parseSanbaoMapping(raw.sanbao_resource_mapping)
  if (mapping === null) return null
  if (!Array.isArray(raw.items) || raw.items.length === 0 || raw.items.length > 64) return null
  const items: AccessPlanItemWire[] = []
  const seenSlugs = new Set<string>()
  for (const rawItem of raw.items) {
    const parsedItem = parsePlanItem(rawItem)
    if (parsedItem === null || seenSlugs.has(parsedItem.slug)) return null
    seenSlugs.add(parsedItem.slug)
    items.push(parsedItem)
  }
  return {
    schema_version: ACCESS_PLAN_SCHEMA_VERSION,
    plan_id: raw.plan_id,
    plan_code: raw.plan_code,
    plan_kind: raw.plan_kind,
    account_id: raw.account_id,
    created_by_user_id: raw.created_by_user_id,
    issued_at: raw.issued_at,
    expires_at: raw.expires_at,
    max_permission_tier: 'read_only',
    operating_scope: raw.operating_scope,
    operating_scope_sha256: raw.operating_scope_sha256,
    sanbao_resource_mapping: mapping,
    items,
  }
}

export function verifyAndParsePulledAccessPlan(
  body: unknown,
  context: {
    readonly requestedPlanCode: string
    readonly expectedAccountId: string
    readonly nowMs?: number
  },
):
  | { readonly state: 'read'; readonly data: DesktopStoreAccessPlanPullResponse }
  | { readonly state: 'refused'; readonly code: string } {
  if (!isRecord(body)) return { state: 'refused', code: 'cloud-response-invalid' }
  if (!boundedText(body.plan_id, 64) || !UUID_RE.test(body.plan_id)) {
    return { state: 'refused', code: 'cloud-response-invalid' }
  }
  if (body.plan_code !== context.requestedPlanCode || !ACCESS_PLAN_CODE_RE.test(String(body.plan_code))) {
    return { state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' }
  }
  if (!boundedText(body.account_id, 64) || !UUID_RE.test(body.account_id)) {
    return { state: 'refused', code: 'cloud-response-invalid' }
  }
  if (!oneOf(body.plan_state, PLAN_STATES) || !oneOf(body.receipt_overall_state, RECEIPT_OVERALL_STATES)) {
    return { state: 'refused', code: 'cloud-response-invalid' }
  }
  if (!isRecord(body.envelope) || !isRecord(body.verification_hint)) {
    return { state: 'refused', code: 'cloud-response-invalid' }
  }
  const envelope = body.envelope
  const hint = body.verification_hint
  if (
    envelope.format !== ACCESS_PLAN_ENVELOPE_FORMAT
    || envelope.signature_alg !== ACCESS_PLAN_SIGNATURE_ALG
    || !boundedText(envelope.signing_key_id, 64)
    || typeof envelope.signature !== 'string'
    || !HEX_64_RE.test(envelope.signature)
    || typeof envelope.payload_sha256 !== 'string'
    || !HEX_64_RE.test(envelope.payload_sha256)
  ) {
    return { state: 'refused', code: 'cloud-response-invalid' }
  }
  if (
    typeof hint.expected_account_id !== 'string'
    || typeof hint.expected_payload_sha256 !== 'string'
    || !HEX_64_RE.test(hint.expected_payload_sha256)
    || hint.max_permission_tier !== 'read_only'
  ) {
    return { state: 'refused', code: 'cloud-response-invalid' }
  }

  const frozenPlanDigest = computeFrozenPlanDigest(envelope.payload)
  if (
    frozenPlanDigest === null
    || !constantTimeHex64Equal(frozenPlanDigest, envelope.payload_sha256)
    || !constantTimeHex64Equal(frozenPlanDigest, hint.expected_payload_sha256)
  ) {
    return { state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' }
  }

  if (isRecord(envelope.payload) && Array.isArray(envelope.payload.items)) {
    for (const rawItem of envelope.payload.items) {
      if (
        isRecord(rawItem)
        && typeof rawItem.engine_interface_version === 'string'
        && EXPLICIT_GAP_ENGINE_INTERFACE_RE.test(rawItem.engine_interface_version)
      ) {
        return { state: 'refused', code: 'EXPLICIT_GAP_NOT_MOUNTABLE' }
      }
    }
  }

  const parsedPayload = parsePlanPayload(envelope.payload)
  if (parsedPayload === null) return { state: 'refused', code: 'cloud-response-invalid' }
  if (parsedPayload.plan_code !== context.requestedPlanCode || parsedPayload.plan_id !== body.plan_id) {
    return { state: 'refused', code: 'PLAN_SNAPSHOT_MISMATCH' }
  }
  const normalizedExpectedAccount = context.expectedAccountId.toLowerCase()
  if (
    body.account_id.toLowerCase() !== normalizedExpectedAccount
    || parsedPayload.account_id.toLowerCase() !== normalizedExpectedAccount
    || hint.expected_account_id.toLowerCase() !== normalizedExpectedAccount
  ) {
    return { state: 'refused', code: 'ACCOUNT_MISMATCH' }
  }
  const now = context.nowMs ?? Date.now()
  if (Date.parse(parsedPayload.expires_at) <= now || body.plan_state === 'superseded' || body.plan_state === 'expired') {
    return { state: 'refused', code: 'ACCESS_PLAN_EXPIRED_OR_SUPERSEDED' }
  }

  return {
    state: 'read',
    data: {
      plan_id: body.plan_id,
      plan_code: body.plan_code,
      account_id: body.account_id,
      plan_state: body.plan_state,
      receipt_overall_state: body.receipt_overall_state,
      envelope: {
        format: ACCESS_PLAN_ENVELOPE_FORMAT,
        payload: parsedPayload,
        rawPayload: envelope.payload as Readonly<Record<string, unknown>>,
        payload_sha256: envelope.payload_sha256,
        signing_key_id: envelope.signing_key_id,
        signature_alg: ACCESS_PLAN_SIGNATURE_ALG,
        signature: envelope.signature,
      },
      verification_hint: {
        expected_account_id: hint.expected_account_id,
        expected_payload_sha256: hint.expected_payload_sha256,
        max_permission_tier: 'read_only',
      },
      frozenPlanDigest,
    },
  }
}

export function validateAccessReceiptReportRequest(
  request: AccessReceiptReportRequestWire,
): AccessReceiptReportRequestWire | null {
  if (!isRecord(request)) return null
  if (!Object.keys(request).every((key) => ALLOWED_RECEIPT_REQUEST_KEYS.has(key))) return null
  if (!boundedText(request.idempotency_key, 128)) return null
  if (!boundedText(request.host_instance_id, 120)) return null
  if (!boundedText(request.host_version, 32)) return null
  if (typeof request.plan_sha256 !== 'string' || !HEX_64_RE.test(request.plan_sha256)) return null
  if (typeof request.retain_safe_components !== 'boolean') return null
  if (typeof request.retained_safe_components !== 'boolean') return null
  if (!boundedText(request.reported_at, 64) || Number.isNaN(Date.parse(request.reported_at))) return null
  if (
    request.host_signature !== undefined
    && (typeof request.host_signature !== 'string' || request.host_signature.length > 256)
  ) {
    return null
  }
  if (!Array.isArray(request.items) || request.items.length === 0 || request.items.length > 64) return null
  const seen = new Set<string>()
  const items: AccessReceiptItemReportWire[] = []
  for (const item of request.items) {
    if (!isRecord(item)) return null
    if (!boundedText(item.slug, 128) || !SLUG_RE.test(item.slug) || seen.has(item.slug)) return null
    if (!boundedText(item.asset_kind, 64)) return null
    if (typeof item.required !== 'boolean') return null
    if (!oneOf(item.state, RECEIPT_ITEM_STATES)) return null
    if (typeof item.retained_safe !== 'boolean') return null
    if (typeof item.reason_code !== 'string' || item.reason_code.length > 80) return null
    if (typeof item.message !== 'string' || item.message.length > 300) return null
    seen.add(item.slug)
    items.push({
      slug: item.slug,
      asset_kind: item.asset_kind,
      required: item.required,
      state: item.state,
      retained_safe: item.retained_safe,
      reason_code: item.reason_code,
      message: item.message,
    })
  }
  return {
    idempotency_key: request.idempotency_key,
    host_instance_id: request.host_instance_id,
    host_version: request.host_version,
    plan_sha256: request.plan_sha256,
    retain_safe_components: request.retain_safe_components,
    retained_safe_components: request.retained_safe_components,
    reported_at: request.reported_at,
    ...(request.host_signature === undefined ? {} : { host_signature: request.host_signature }),
    items,
  }
}

function parseSerializedReceipt(value: unknown): AccessReceiptSerializedWire | null {
  if (!isRecord(value)) return null
  if (!boundedText(value.receipt_id, 64)) return null
  if (!oneOf(value.overall_state, RECEIPT_OVERALL_STATES)) return null
  if (typeof value.retained_safe_components !== 'boolean') return null
  if (!boundedText(value.host_instance_id, 120) || !boundedText(value.host_version, 32)) return null
  if (typeof value.plan_sha256 !== 'string' || !HEX_64_RE.test(value.plan_sha256)) return null
  if (!boundedText(value.reported_at, 64) || !boundedText(value.created_at, 64)) return null
  if (!Array.isArray(value.items)) return null
  const items: AccessReceiptItemReportWire[] = []
  for (const rawItem of value.items) {
    if (!isRecord(rawItem)) return null
    if (!boundedText(rawItem.slug, 128) || !boundedText(rawItem.asset_kind, 64)) return null
    if (typeof rawItem.required !== 'boolean' || !oneOf(rawItem.state, RECEIPT_ITEM_STATES)) return null
    if (typeof rawItem.retained_safe !== 'boolean') return null
    if (typeof rawItem.reason_code !== 'string' || typeof rawItem.message !== 'string') return null
    items.push({
      slug: rawItem.slug,
      asset_kind: rawItem.asset_kind,
      required: rawItem.required,
      state: rawItem.state,
      retained_safe: rawItem.retained_safe,
      reason_code: rawItem.reason_code,
      message: rawItem.message,
    })
  }
  return {
    receipt_id: value.receipt_id,
    overall_state: value.overall_state,
    retained_safe_components: value.retained_safe_components,
    host_instance_id: value.host_instance_id,
    host_version: value.host_version,
    plan_sha256: value.plan_sha256,
    items,
    reported_at: value.reported_at,
    created_at: value.created_at,
  }
}

export function parseDesktopAccessReceiptReportResponse(
  body: unknown,
): DesktopStoreAccessReceiptReportResponse | null {
  if (!isRecord(body)) return null
  if (typeof body.plan_code !== 'string' || !ACCESS_PLAN_CODE_RE.test(body.plan_code)) return null
  if (!oneOf(body.plan_state, PLAN_STATES)) return null
  if (typeof body.idempotent_replay !== 'boolean') return null
  const receipt = parseSerializedReceipt(body.receipt)
  if (receipt === null) return null
  return {
    plan_code: body.plan_code,
    plan_state: body.plan_state,
    receipt,
    idempotent_replay: body.idempotent_replay,
  }
}

export function parseDesktopAccessPlanArtifactResponse(
  body: unknown,
  expectedPlanCode: string,
): DesktopStoreAccessPlanArtifactResponse | null {
  if (!isRecord(body)) return null
  if (typeof body.plan_code !== 'string' || body.plan_code !== expectedPlanCode || !ACCESS_PLAN_CODE_RE.test(body.plan_code)) {
    return null
  }
  if (body.artifact_delivery !== null && body.artifact_delivery !== undefined && !isRecord(body.artifact_delivery)) {
    return null
  }
  if (!isRecord(body.bundle)) return null
  return {
    plan_code: body.plan_code,
    artifact_delivery: isRecord(body.artifact_delivery) ? body.artifact_delivery : null,
    bundle: body.bundle,
  }
}

function computeCanonicalTreeSha256(value: unknown): string | null {
  if (value === undefined || !isPlainJsonTree(value)) return null
  try {
    return sha256Hex(Buffer.from(canonicalJson(value), 'utf8'))
  } catch {
    return null
  }
}

function decodeBase64Sha256(rawBase64: unknown): string | null {
  if (typeof rawBase64 !== 'string' || rawBase64.trim() === '') return null
  const trimmed = rawBase64.trim()
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(trimmed) || trimmed.length % 4 !== 0) return null
  try {
    return sha256Hex(Buffer.from(trimmed, 'base64'))
  } catch {
    return null
  }
}

export type AccessPlanArtifactVerifyOutcome =
  | {
    readonly ok: true
    readonly verifiedSha256: string | null
    readonly delivery: AccessPlanArtifactDeliveryWire | null
    readonly bundle: Readonly<Record<string, unknown>>
  }
  | {
    readonly ok: false
    readonly code: string
    readonly message: string
  }

/**
 * Wave F4 (`TKT-F4-03` / `B-04`): Verifies a downloaded `/artifacts/<slug>` payload against
 * the frozen `AccessPlan` item's `artifact_delivery` (`store_v2_wave2_bundles.py:481,497`):
 * - `knowledge_base` (`signed_sagepack_archive`): SHA-256 of canonical JSON of `bundle.sagepackBundle`
 *   (or canonical `bundle` / raw archive base64 bytes).
 * - `skill` (`atomic_skill_bundle`): SHA-256 of canonical JSON of `bundle.files`
 *   (or canonical `bundle`).
 * - `extension_package` (`host_extension_bundle`) & other bundles: SHA-256 of canonical
 *   `bundle.sagepackBundle` / `bundle.files` / `bundle` or raw `archiveBase64` bytes.
 */
export function verifyDownloadedAccessPlanArtifact(input: {
  readonly expectedPlanCode: string
  readonly item: AccessPlanItemWire
  readonly pulled: DesktopStoreAccessPlanArtifactResponse
}): AccessPlanArtifactVerifyOutcome {
  if (input.pulled.plan_code !== input.expectedPlanCode) {
    return {
      ok: false,
      code: 'artifact-plan-code-mismatch',
      message: 'Downloaded artifact plan_code did not match confirmed AccessPlan.',
    }
  }
  const bundle = input.pulled.bundle
  if (!isRecord(bundle)) {
    return {
      ok: false,
      code: 'artifact-bundle-invalid',
      message: 'Downloaded artifact bundle must be a JSON object.',
    }
  }
  if (bundle.slug !== undefined && bundle.slug !== input.item.slug) {
    return {
      ok: false,
      code: 'artifact-slug-mismatch',
      message: 'Downloaded artifact slug did not match requested AccessPlan item.',
    }
  }
  if (bundle.asset_kind !== undefined && bundle.asset_kind !== input.item.asset_kind) {
    return {
      ok: false,
      code: 'artifact-kind-mismatch',
      message: 'Downloaded artifact asset_kind did not match requested AccessPlan item.',
    }
  }

  let responseDelivery: AccessPlanArtifactDeliveryWire | null = null
  if (input.pulled.artifact_delivery !== null) {
    responseDelivery = parseArtifactDelivery(input.pulled.artifact_delivery)
    if (responseDelivery === null) {
      return {
        ok: false,
        code: 'artifact-delivery-invalid',
        message: 'Downloaded artifact_delivery descriptor failed schema check.',
      }
    }
  }

  const lockedSha = input.item.artifact_delivery?.artifact_sha256
  const wireSha = responseDelivery?.artifact_sha256
  if (lockedSha !== undefined && wireSha !== undefined && !constantTimeHex64Equal(lockedSha, wireSha)) {
    return {
      ok: false,
      code: 'artifact-sha256-mismatch',
      message: 'Server artifact_delivery SHA-256 diverged from frozen AccessPlan digest.',
    }
  }
  const expectedSha = lockedSha ?? wireSha ?? null
  const deliveryMode = input.item.artifact_delivery?.delivery_mode ?? responseDelivery?.delivery_mode

  const candidateDigests: string[] = []
  const pushDigest = (d: string | null): void => {
    if (d !== null && !candidateDigests.includes(d)) candidateDigests.push(d)
  }

  if (input.item.asset_kind === 'knowledge_base' || deliveryMode === 'signed_sagepack_archive') {
    pushDigest(computeCanonicalTreeSha256(bundle.sagepackBundle))
    pushDigest(decodeBase64Sha256(bundle.archiveBase64))
    pushDigest(computeCanonicalTreeSha256(bundle))
  } else if (input.item.asset_kind === 'skill' || deliveryMode === 'atomic_skill_bundle') {
    pushDigest(computeCanonicalTreeSha256(bundle.files))
    pushDigest(computeCanonicalTreeSha256(bundle))
  } else {
    pushDigest(computeCanonicalTreeSha256(bundle.sagepackBundle))
    pushDigest(computeCanonicalTreeSha256(bundle.files))
    pushDigest(decodeBase64Sha256(bundle.archiveBase64))
    pushDigest(computeCanonicalTreeSha256(bundle))
  }

  if (expectedSha !== null) {
    const matched = candidateDigests.find((digest) => constantTimeHex64Equal(digest, expectedSha))
    if (matched === undefined) {
      return {
        ok: false,
        code: 'artifact-sha256-mismatch',
        message: `Downloaded artifact content SHA-256 did not match expected ${expectedSha.slice(0, 12)}…`,
      }
    }
    return {
      ok: true,
      verifiedSha256: matched,
      delivery: input.item.artifact_delivery ?? responseDelivery,
      bundle,
    }
  }

  return {
    ok: true,
    verifiedSha256: candidateDigests[0] ?? null,
    delivery: input.item.artifact_delivery ?? responseDelivery,
    bundle,
  }
}
