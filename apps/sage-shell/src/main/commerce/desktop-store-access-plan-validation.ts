/**
 * Pure Store V2 AccessPlan validation, canonical digest, and AccessReceipt wire codec helpers.
 * Extracted from `desktop-store-access-plan.ts` to keep each source file under the 1000-line limit.
 * Public API remains re-exported from `desktop-store-access-plan.ts`.
 */
import { timingSafeEqual } from 'node:crypto'

import { canonicalJson } from '../../base/canonical-json.js'
import { isRecord } from '../../base/record.js'
import {
  ACCESS_PLAN_CODE_RE,
  ACCESS_PLAN_SCHEMA_VERSION,
  ACCESS_PLAN_SEAT_ID_RE,
  EXPLICIT_GAP_ENGINE_INTERFACE_RE,
  type AccessPlanArtifactDeliveryWire,
  type AccessPlanArtifactSignatureAlg,
  type AccessPlanAssetKind,
  type AccessPlanDeliveryMode,
  type AccessPlanItemWire,
  type AccessPlanKind,
  type AccessPlanLogicalPlanBridgeWire,
  type AccessPlanPayloadWire,
  type AccessPlanSanbaoBucketLabel,
  type AccessPlanSanbaoResourceMappingWire,
  type AccessPlanWireState,
  type AccessReceiptItemReportWire,
  type AccessReceiptItemState,
  type AccessReceiptOverallState,
  type AccessReceiptReportRequestWire,
  type AccessReceiptSerializedWire,
  type DesktopStoreAccessReceiptReportResponse,
  type HostSignatureVerificationState,
} from '../../domain/access-plan-contracts.js'
import { sha256Hex } from '../../profile/digest.js'

export const HEX_64_RE = /^[0-9a-f]{64}$/u
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u

const PLAN_KINDS: readonly AccessPlanKind[] = ['initial', 'upgrade', 'scope_change']
export const PLAN_STATES: readonly AccessPlanWireState[] = [
  'issued',
  'claimed_pending',
  'succeeded',
  'partial_blocked',
  'failed',
  'superseded',
  'expired',
]
const RECEIPT_ITEM_STATES: readonly AccessReceiptItemState[] = ['succeeded', 'failed', 'pending', 'unknown']
export const RECEIPT_OVERALL_STATES: readonly AccessReceiptOverallState[] = [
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
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u
const MOUNTABLE_ENGINE_INTERFACE_RE = /^[a-z][a-z0-9-]*-v[0-9]+(?:\.[0-9]+)*$/u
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
  'automation_slot',
])
const ALLOWED_PLAN_ITEM_REQUIRED = [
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
] as const
const ALLOWED_ARTIFACT_DELIVERY_KEYS = new Set([
  'delivery_mode',
  'artifact_sha256',
  'signature_alg',
  'target_mount_subpath',
  'requires_host_restart',
])
export const ALLOWED_PLAN_ROOT_KEYS = new Set([
  'plan_id',
  'plan_code',
  'account_id',
  'plan_state',
  'receipt_overall_state',
  'envelope',
  'verification_hint',
])
export const ALLOWED_PLAN_ROOT_REQUIRED = [
  'plan_id',
  'plan_code',
  'account_id',
  'plan_state',
  'receipt_overall_state',
  'envelope',
  'verification_hint',
] as const
export const ALLOWED_ENVELOPE_KEYS = new Set([
  'format',
  'payload',
  'payload_sha256',
  'signing_key_id',
  'signature_alg',
  'signature',
  'wire_payload_sha256',
])
export const ALLOWED_ENVELOPE_REQUIRED = [
  'format',
  'payload',
  'payload_sha256',
  'signing_key_id',
  'signature_alg',
  'signature',
] as const
export const ALLOWED_VERIFICATION_HINT_KEYS = new Set([
  'expected_account_id',
  'expected_payload_sha256',
  'max_permission_tier',
  'expected_wire_payload_sha256',
])
export const ALLOWED_VERIFICATION_HINT_REQUIRED = [
  'expected_account_id',
  'expected_payload_sha256',
  'max_permission_tier',
] as const
const ALLOWED_PAYLOAD_KEYS = new Set([
  'schema_version',
  'plan_id',
  'plan_code',
  'plan_kind',
  'account_id',
  'created_by_user_id',
  'issued_at',
  'expires_at',
  'max_permission_tier',
  'operating_scope',
  'operating_scope_sha256',
  'sanbao_resource_mapping',
  'items',
  'logical_plan_bridge',
])
const ALLOWED_PAYLOAD_REQUIRED = [
  'schema_version',
  'plan_id',
  'plan_code',
  'plan_kind',
  'account_id',
  'created_by_user_id',
  'issued_at',
  'expires_at',
  'max_permission_tier',
  'operating_scope',
  'operating_scope_sha256',
  'sanbao_resource_mapping',
  'items',
] as const
const ALLOWED_LOGICAL_PLAN_BRIDGE_KEYS = new Set(['authority_ref', 'plan_object_id', 'release_object_id'])
const ALLOWED_RECEIPT_REQUEST_KEYS = new Set([
  'idempotency_key',
  'host_instance_id',
  'host_version',
  'plan_sha256',
  'retain_safe_components',
  'retained_safe_components',
  'reported_at',
  'host_signature',
  'host_key_id',
  'items',
])
const ALLOWED_RECEIPT_RESPONSE_KEYS = new Set(['plan_code', 'plan_state', 'receipt', 'idempotent_replay'])
const ALLOWED_SERIALIZED_RECEIPT_KEYS = new Set([
  'receipt_id',
  'overall_state',
  'retained_safe_components',
  'host_instance_id',
  'host_version',
  'plan_sha256',
  'items',
  'reported_at',
  'created_at',
  'host_key_id',
  'host_signature_verification_state',
])
const SERIALIZED_RECEIPT_REQUIRED = [
  'receipt_id',
  'overall_state',
  'retained_safe_components',
  'host_instance_id',
  'host_version',
  'plan_sha256',
  'items',
  'reported_at',
  'created_at',
] as const
const ALLOWED_RECEIPT_ITEM_KEYS = new Set([
  'slug',
  'asset_kind',
  'required',
  'state',
  'retained_safe',
  'reason_code',
  'message',
])
const HOST_SIGNATURE_VERIFICATION_STATES: readonly HostSignatureVerificationState[] = [
  'verified',
  'unverified',
  'invalid',
  'missing',
]

// Epoch 1.4 `sage-operating-scope-v1.schema.json`: StoreExecutionScope 6 dimensions.
const ACCESS_PLAN_MAX_DATE_SPAN_DAYS = 732
const ACCESS_PLAN_MAX_ROLLING_DAYS = 366
const STORE_SCOPE_CHANNELS = [
  'amazon',
  'shopify',
  'tiktok_shop',
  'meta_ads',
  'tiktok_ads',
  'google_ads',
  'youtube',
  'instagram',
  'reddit',
] as const
const STORE_SCOPE_KEYS = new Set([
  'schema_version',
  'brand',
  'market',
  'channel',
  'product',
  'period',
  'campaign',
])
const STORE_SCOPE_REQUIRED = [
  'schema_version',
  'brand',
  'market',
  'channel',
  'product',
  'period',
  'campaign',
] as const
const UNBOUNDED_PERIOD_KEYS = new Set(['mode'])
const ROLLING_DAYS_PERIOD_KEYS = new Set(['mode', 'days'])
const DATE_RANGE_PERIOD_KEYS = new Set(['mode', 'start_date', 'end_date'])
const BRAND_ITEM_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/u
const PRODUCT_ITEM_RE = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_./:-]{1,119}$/u
const PRODUCT_ASIN_RE = /\bB0[A-Z0-9]{8}\b/u
const CAMPAIGN_ITEM_RE = /^(?!\*$|none$)[A-Za-z0-9][A-Za-z0-9_.:-]{1,79}$/u
const SECRET_LITERAL_RE = /(?:^|[^a-z0-9])sk-[a-z0-9_-]{6,}|\bakia[0-9a-z]{12,}\b|\bghp_[a-z0-9]{10,}\b|\bbearer\s+[a-z0-9._-]+/iu
const SANBAO_BUCKET_KEYS: ReadonlySet<string> = new Set(ITEM_BUCKETS)

// ISO 3166-1 alpha-2 officially assigned codes (249). Raw UK/EU/GLOBAL aliases are forbidden.
const ISO_3166_ALPHA2_CODES: ReadonlySet<string> = new Set(
  `AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ
   BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ
   CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ
   DE DJ DK DM DO DZ EC EE EG EH ER ES ET
   FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY
   HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT
   JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ
   LA LB LC LI LK LR LS LT LU LV LY
   MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ
   NA NC NE NF NG NI NL NO NP NR NU NZ OM
   PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA
   RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ
   TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ
   UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW`.trim().split(/\s+/u),
)

export type StoreExecutionScopePeriod =
  | { readonly mode: 'unbounded' }
  | { readonly mode: 'rolling_days'; readonly days: number }
  | { readonly mode: 'date_range'; readonly start_date: string; readonly end_date: string }

export type StoreExecutionScopeWire = {
  readonly schema_version: '1.0'
  readonly brand: '*' | readonly string[]
  readonly market: '*' | readonly string[]
  readonly channel: '*' | readonly string[]
  readonly product: '*' | readonly string[]
  readonly period: StoreExecutionScopePeriod
  readonly campaign: '*' | 'none' | readonly string[]
}

export const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): value is T =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value)

export const boundedText = (value: unknown, maxLen = 512): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= maxLen

export function hasAllowedKeys(record: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  return Object.keys(record).every((key) => allowed.has(key))
}

export function hasRequiredKeys(record: Record<string, unknown>, required: readonly string[]): boolean {
  return required.every((key) => Object.prototype.hasOwnProperty.call(record, key))
}

function hasExactKeys(record: Record<string, unknown>, keys: ReadonlySet<string>): boolean {
  const actual = Object.keys(record)
  return actual.length === keys.size && actual.every((key) => keys.has(key))
}

function isIsoDateTime(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATETIME_RE.test(value) && !Number.isNaN(Date.parse(value))
}

function parseGregorianDateUtcDays(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value)
  if (match === null) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1) return null
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (day > monthDays[month - 1]!) return null
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(0, 0, 0, 0)
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    return null
  }
  return Math.floor(date.getTime() / 86_400_000)
}

function parseUniqueStringSet(
  value: unknown,
  minItems: number,
  maxItems: number,
  isValidItem: (item: string) => boolean,
): readonly string[] | null {
  if (!Array.isArray(value) || value.length < minItems || value.length > maxItems) return null
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !isValidItem(item) || seen.has(item)) return null
    seen.add(item)
    out.push(item)
  }
  return out
}

function parseWildcardOrSet(
  value: unknown,
  maxItems: number,
  isValidItem: (item: string) => boolean,
): '*' | readonly string[] | null {
  if (value === '*') return '*'
  return parseUniqueStringSet(value, 1, maxItems, isValidItem)
}

function parseStoreExecutionPeriod(raw: unknown): StoreExecutionScopePeriod | null {
  if (!isRecord(raw)) return null
  if (raw.mode === 'unbounded') {
    return hasExactKeys(raw, UNBOUNDED_PERIOD_KEYS) ? { mode: 'unbounded' } : null
  }
  if (raw.mode === 'rolling_days') {
    if (!hasExactKeys(raw, ROLLING_DAYS_PERIOD_KEYS)) return null
    const days = raw.days
    if (
      typeof days !== 'number'
      || !Number.isInteger(days)
      || days < 1
      || days > ACCESS_PLAN_MAX_ROLLING_DAYS
    ) {
      return null
    }
    return { mode: 'rolling_days', days }
  }
  if (raw.mode === 'date_range') {
    if (!hasExactKeys(raw, DATE_RANGE_PERIOD_KEYS)) return null
    if (typeof raw.start_date !== 'string' || typeof raw.end_date !== 'string') return null
    const startDays = parseGregorianDateUtcDays(raw.start_date)
    const endDays = parseGregorianDateUtcDays(raw.end_date)
    if (startDays === null || endDays === null || startDays > endDays) return null
    if (endDays - startDays > ACCESS_PLAN_MAX_DATE_SPAN_DAYS) return null
    return { mode: 'date_range', start_date: raw.start_date, end_date: raw.end_date }
  }
  return null
}

/**
 * Strict Epoch 1.4 `StoreExecutionScope` validator (D-88.1 / XREPO-08):
 * 6 dimensions + schema_version `1.0`, ISO-3166-1 alpha-2 market codes (raw UK/EU/GLOBAL rejected),
 * 9-channel universe, Gregorian date ranges <= 732 days, and no unknown/ghost fields (`account_label`).
 */
export function validateStoreExecutionScope(raw: unknown): StoreExecutionScopeWire | null {
  if (!isRecord(raw)) return null
  if (!hasAllowedKeys(raw, STORE_SCOPE_KEYS) || !hasRequiredKeys(raw, STORE_SCOPE_REQUIRED)) return null
  if (raw.schema_version !== '1.0') return null
  const brand = parseWildcardOrSet(
    raw.brand,
    50,
    (item) => BRAND_ITEM_RE.test(item) && !SECRET_LITERAL_RE.test(item),
  )
  if (brand === null) return null
  const market = parseWildcardOrSet(
    raw.market,
    60,
    (item) => item !== 'UK' && item !== 'EU' && item !== 'GLOBAL' && ISO_3166_ALPHA2_CODES.has(item),
  )
  if (market === null) return null
  const channel = parseWildcardOrSet(
    raw.channel,
    9,
    (item) => (STORE_SCOPE_CHANNELS as readonly string[]).includes(item),
  )
  if (channel === null) return null
  const product = parseWildcardOrSet(
    raw.product,
    200,
    (item) => PRODUCT_ITEM_RE.test(item) && !PRODUCT_ASIN_RE.test(item) && !SECRET_LITERAL_RE.test(item),
  )
  if (product === null) return null
  const period = parseStoreExecutionPeriod(raw.period)
  if (period === null) return null
  let campaign: '*' | 'none' | readonly string[] | null
  if (raw.campaign === '*') campaign = '*'
  else if (raw.campaign === 'none') campaign = 'none'
  else {
    campaign = parseUniqueStringSet(
      raw.campaign,
      1,
      100,
      (item) => CAMPAIGN_ITEM_RE.test(item) && !SECRET_LITERAL_RE.test(item),
    )
  }
  if (campaign === null) return null
  return {
    schema_version: '1.0',
    brand,
    market,
    channel,
    product,
    period,
    campaign,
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

/**
 * Canonical `wire_payload_sha256`: SHA-256 over canonical JSON of the full wire payload,
 * including every `item.seat_id`. Never strip `seat_id` to double-hash a display projection.
 */
export function computeWirePayloadSha256(envelopePayload: unknown): string | null {
  return computeFrozenPlanDigest(envelopePayload)
}

export function constantTimeHex64Equal(left: string, right: string): boolean {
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
  if (!isRecord(value) || !hasExactKeys(value, SANBAO_BUCKET_KEYS)) return null
  const workflows = parseStringList(value['工作流'], 64)
  const experts = parseStringList(value['专家'], 64)
  const knowledge = parseStringList(value['知识中心'], 64)
  const extensions = parseStringList(value['扩展'], 64)
  const automations = parseStringList(value['自动化'], 64)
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

export function parseArtifactDelivery(value: unknown): AccessPlanArtifactDeliveryWire | null {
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
  if (!hasAllowedKeys(value, ALLOWED_PLAN_ITEM_KEYS) || !hasRequiredKeys(value, ALLOWED_PLAN_ITEM_REQUIRED)) {
    return null
  }
  if (!boundedText(value.slug, 128) || !SLUG_RE.test(value.slug)) return null
  if (!oneOf(value.asset_kind, ASSET_KINDS)) return null
  if (!boundedText(value.pinned_version, 64)) return null
  if (!boundedText(value.capability_standard_version, 64)) return null
  if (
    !boundedText(value.engine_interface_version, 64)
    || !MOUNTABLE_ENGINE_INTERFACE_RE.test(value.engine_interface_version)
    || EXPLICIT_GAP_ENGINE_INTERFACE_RE.test(value.engine_interface_version)
  ) {
    return null
  }
  const dependencyTier = value.dependency_tier === 'optional' ? 'optional' : value.dependency_tier === 'all' ? 'all' : null
  if (dependencyTier === null) return null
  if (typeof value.required !== 'boolean') return null
  if (value.permission_tier !== 'read_only') return null
  if (!oneOf(value.sanbao_bucket, ITEM_BUCKETS)) return null
  if (!Array.isArray(value.required_connectors)) return null
  const requiredConnectors = parseStringList(value.required_connectors, 32)
  if (requiredConnectors === null) return null
  if (value.seat_id !== undefined && (typeof value.seat_id !== 'string' || !ACCESS_PLAN_SEAT_ID_RE.test(value.seat_id))) {
    return null
  }
  if (value.automation_slot !== undefined && typeof value.automation_slot !== 'boolean') return null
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
    ...(value.automation_slot === undefined ? {} : { automation_slot: value.automation_slot }),
  }
}

function parseLogicalPlanBridge(value: unknown): AccessPlanLogicalPlanBridgeWire | null {
  if (!isRecord(value)) return null
  if (!hasAllowedKeys(value, ALLOWED_LOGICAL_PLAN_BRIDGE_KEYS)) return null
  if (!hasRequiredKeys(value, ['authority_ref', 'plan_object_id'])) return null
  if (!boundedText(value.authority_ref, 128) || !boundedText(value.plan_object_id, 128)) return null
  if (value.release_object_id !== undefined && !boundedText(value.release_object_id, 128)) return null
  return {
    authority_ref: value.authority_ref,
    plan_object_id: value.plan_object_id,
    ...(value.release_object_id === undefined ? {} : { release_object_id: value.release_object_id }),
  }
}

export function parsePlanPayload(raw: unknown): AccessPlanPayloadWire | null {
  if (!isRecord(raw)) return null
  if (!hasAllowedKeys(raw, ALLOWED_PAYLOAD_KEYS) || !hasRequiredKeys(raw, ALLOWED_PAYLOAD_REQUIRED)) return null
  if (raw.schema_version !== ACCESS_PLAN_SCHEMA_VERSION) return null
  if (!boundedText(raw.plan_id, 64) || !UUID_RE.test(raw.plan_id)) return null
  if (!boundedText(raw.plan_code, 32) || !ACCESS_PLAN_CODE_RE.test(raw.plan_code)) return null
  if (!oneOf(raw.plan_kind, PLAN_KINDS)) return null
  if (!boundedText(raw.account_id, 64) || !UUID_RE.test(raw.account_id)) return null
  if (!boundedText(raw.created_by_user_id, 128)) return null
  if (!isIsoDateTime(raw.issued_at) || raw.issued_at.length > 64) return null
  if (!isIsoDateTime(raw.expires_at) || raw.expires_at.length > 64) return null
  if (raw.max_permission_tier !== 'read_only') return null
  const operatingScope = validateStoreExecutionScope(raw.operating_scope)
  if (operatingScope === null) return null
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
  let logicalPlanBridge: AccessPlanLogicalPlanBridgeWire | undefined
  if (raw.logical_plan_bridge !== undefined) {
    const parsedBridge = parseLogicalPlanBridge(raw.logical_plan_bridge)
    if (parsedBridge === null) return null
    logicalPlanBridge = parsedBridge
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
    operating_scope: operatingScope,
    operating_scope_sha256: raw.operating_scope_sha256,
    sanbao_resource_mapping: mapping,
    items,
    ...(logicalPlanBridge === undefined ? {} : { logical_plan_bridge: logicalPlanBridge }),
  }
}

export interface AccessReceiptValidationContext {
  /** Locked wire payload SHA-256 (including every `item.seat_id`); rejects stripped-projection digests. */
  readonly expectedPlanSha256?: string
}

export function validateAccessReceiptReportRequest(
  request: AccessReceiptReportRequestWire,
  context?: AccessReceiptValidationContext,
): AccessReceiptReportRequestWire | null {
  if (!isRecord(request)) return null
  if (!hasAllowedKeys(request, ALLOWED_RECEIPT_REQUEST_KEYS)) return null
  if (!boundedText(request.idempotency_key, 128)) return null
  if (!boundedText(request.host_instance_id, 120)) return null
  if (!boundedText(request.host_version, 32)) return null
  if (typeof request.plan_sha256 !== 'string' || !HEX_64_RE.test(request.plan_sha256)) return null
  if (context?.expectedPlanSha256 !== undefined) {
    if (
      !HEX_64_RE.test(context.expectedPlanSha256)
      || !constantTimeHex64Equal(request.plan_sha256, context.expectedPlanSha256)
    ) {
      return null
    }
  }
  if (typeof request.retain_safe_components !== 'boolean') return null
  if (typeof request.retained_safe_components !== 'boolean') return null
  if (!boundedText(request.reported_at, 64) || Number.isNaN(Date.parse(request.reported_at))) return null
  if (
    request.host_signature !== undefined
    && (typeof request.host_signature !== 'string' || request.host_signature.length > 256)
  ) {
    return null
  }
  if (request.host_key_id !== undefined && !boundedText(request.host_key_id, 64)) return null
  if (!Array.isArray(request.items) || request.items.length === 0 || request.items.length > 64) return null
  const seen = new Set<string>()
  const items: AccessReceiptItemReportWire[] = []
  for (const item of request.items) {
    if (!isRecord(item)) return null
    if (!hasAllowedKeys(item, ALLOWED_RECEIPT_ITEM_KEYS)) return null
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
    ...(request.host_key_id === undefined ? {} : { host_key_id: request.host_key_id }),
    items,
  }
}

function parseSerializedReceipt(
  value: unknown,
  context?: AccessReceiptValidationContext,
): AccessReceiptSerializedWire | null {
  if (!isRecord(value)) return null
  if (!hasAllowedKeys(value, ALLOWED_SERIALIZED_RECEIPT_KEYS)) return null
  if (!hasRequiredKeys(value, SERIALIZED_RECEIPT_REQUIRED)) return null
  if (!boundedText(value.receipt_id, 64)) return null
  if (!oneOf(value.overall_state, RECEIPT_OVERALL_STATES)) return null
  if (typeof value.retained_safe_components !== 'boolean') return null
  if (!boundedText(value.host_instance_id, 120) || !boundedText(value.host_version, 32)) return null
  if (typeof value.plan_sha256 !== 'string' || !HEX_64_RE.test(value.plan_sha256)) return null
  if (context?.expectedPlanSha256 !== undefined) {
    if (
      !HEX_64_RE.test(context.expectedPlanSha256)
      || !constantTimeHex64Equal(value.plan_sha256, context.expectedPlanSha256)
    ) {
      return null
    }
  }
  if (!boundedText(value.reported_at, 64) || !boundedText(value.created_at, 64)) return null
  let hostKeyId: string | undefined
  if (value.host_key_id !== undefined) {
    if (!boundedText(value.host_key_id, 64)) return null
    hostKeyId = value.host_key_id
  }
  let hostSignatureState: HostSignatureVerificationState | undefined
  if (value.host_signature_verification_state !== undefined) {
    if (!oneOf(value.host_signature_verification_state, HOST_SIGNATURE_VERIFICATION_STATES)) return null
    hostSignatureState = value.host_signature_verification_state
  }
  if (hostSignatureState === 'verified' && hostKeyId === undefined) return null
  if (!Array.isArray(value.items) || value.items.length === 0) return null
  const items: AccessReceiptItemReportWire[] = []
  for (const rawItem of value.items) {
    if (!isRecord(rawItem)) return null
    if (!hasAllowedKeys(rawItem, ALLOWED_RECEIPT_ITEM_KEYS)) return null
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
    ...(hostKeyId === undefined ? {} : { host_key_id: hostKeyId }),
    ...(hostSignatureState === undefined ? {} : { host_signature_verification_state: hostSignatureState }),
  }
}

/**
 * Policy `host_signature_policy.default_when_absent = unverified`:
 * absent verification state defaults to `unverified`; `verified` requires a non-empty `host_key_id`.
 */
export function resolveHostSignatureVerificationState(
  receipt: Pick<AccessReceiptSerializedWire, 'host_key_id' | 'host_signature_verification_state'>,
): HostSignatureVerificationState {
  const explicit = receipt.host_signature_verification_state
  if (explicit === undefined) return 'unverified'
  if (explicit === 'verified' && (typeof receipt.host_key_id !== 'string' || receipt.host_key_id.trim() === '')) {
    return 'unverified'
  }
  return explicit
}

export function parseDesktopAccessReceiptReportResponse(
  body: unknown,
  context?: AccessReceiptValidationContext,
): DesktopStoreAccessReceiptReportResponse | null {
  if (!isRecord(body)) return null
  if (!hasAllowedKeys(body, ALLOWED_RECEIPT_RESPONSE_KEYS)) return null
  if (!hasRequiredKeys(body, ['plan_code', 'plan_state', 'receipt', 'idempotent_replay'])) return null
  if (typeof body.plan_code !== 'string' || !ACCESS_PLAN_CODE_RE.test(body.plan_code)) return null
  if (!oneOf(body.plan_state, PLAN_STATES)) return null
  if (typeof body.idempotent_replay !== 'boolean') return null
  const receipt = parseSerializedReceipt(body.receipt, context)
  if (receipt === null) return null
  return {
    plan_code: body.plan_code,
    plan_state: body.plan_state,
    receipt,
    idempotent_replay: body.idempotent_replay,
  }
}

export function computeCanonicalTreeSha256(value: unknown): string | null {
  if (value === undefined || !isPlainJsonTree(value)) return null
  try {
    return sha256Hex(Buffer.from(canonicalJson(value), 'utf8'))
  } catch {
    return null
  }
}

export function decodeBase64Sha256(rawBase64: unknown): string | null {
  if (typeof rawBase64 !== 'string' || rawBase64.trim() === '') return null
  const trimmed = rawBase64.trim()
  if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(trimmed) || trimmed.length % 4 !== 0) return null
  try {
    return sha256Hex(Buffer.from(trimmed, 'base64'))
  } catch {
    return null
  }
}
