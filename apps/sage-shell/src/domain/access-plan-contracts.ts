/**
 * ADR-0687: Cross-layer contracts for Store V2 `AccessPlan` desktop pairing,
 * Dry-Run reuse diff, 7-dimension capability gate, and 4-state `AccessReceipt` sync.
 *
 * Byte-aligned with `Sage-2.0/backend/store_v2_access.py` and `backend/desktop_store.py`.
 * Lives in `domain/` (`LAYER_RULES`: depends only on `base/` and `domain/`).
 */
import type { KnowledgeOwnershipScope } from './evo-contracts.js'

/** Exact `Sage-2.0` `_PLAN_CODE_RE` (`^AP-\d{8}-[A-Z0-9]{4,8}$`). */
export const ACCESS_PLAN_CODE_RE = /^AP-\d{8}-[A-Z0-9]{4,8}$/u

/** Immutable canonical seat ID (`MGT-001..003` / `AGT-001..050`, D-73/D-86). */
export const ACCESS_PLAN_SEAT_ID_RE = /^(?:MGT-00[1-3]|AGT-0(?:0[1-9]|[1-4][0-9]|50))$/u

/** Explicit supply-gap placeholder interface (`gap-*-v*`) forbidden from mounting (`EXPLICIT_GAP_NOT_MOUNTABLE`). */
export const EXPLICIT_GAP_ENGINE_INTERFACE_RE = /^gap-[a-z0-9-]+-v[0-9]+(?:\.[0-9]+)*$/iu

export const ACCESS_PLAN_ENVELOPE_FORMAT = 'sage.store.access_plan_envelope.v1' as const
export const ACCESS_PLAN_SCHEMA_VERSION = 'sage.store.access_plan.v1' as const
export const ACCESS_PLAN_SIGNATURE_ALG = 'hmac-sha256' as const

export function isValidAccessPlanCode(value: unknown): value is string {
  return typeof value === 'string' && ACCESS_PLAN_CODE_RE.test(value)
}

export type AccessPlanKind = 'initial' | 'upgrade' | 'scope_change'

export type AccessPlanWireState =
  | 'issued'
  | 'claimed_pending'
  | 'succeeded'
  | 'partial_blocked'
  | 'failed'
  | 'superseded'
  | 'expired'

/** Four-state item receipt enum shared with `Sage-2.0` `ALLOWED_ITEM_RECEIPT_STATES`. */
export type AccessReceiptItemState = 'succeeded' | 'failed' | 'pending' | 'unknown'

/** Overall receipt & coordinator aggregate state. */
export type AccessReceiptOverallState =
  | 'succeeded'
  | 'partial_blocked'
  | 'failed'
  | 'pending'
  | 'unknown'

/** Upstream Store V2 asset kinds (`Sage-2.0` `_BUCKET_MAP`). */
export type AccessPlanAssetKind =
  | 'workflow'
  | 'workbench'
  | 'knowledge_base'
  | 'extension_package'
  | 'tool_service'
  | 'skill'

/** Sanbao 5-category resource buckets. */
export type AccessPlanResourceCategory =
  | 'workflow'
  | 'expert'
  | 'knowledge'
  | 'extension'
  | 'automation'

export type AccessPlanSanbaoBucketLabel = '工作流' | '专家' | '知识中心' | '扩展' | '自动化'

/**
 * Six-layer knowledge ownership scope plus Store V2 shorthand aliases
 * (`my -> personal`, `domain -> business_domain`, `scenario -> business_scenario`).
 */
export type AccessPlanOwnershipScopeInput =
  | KnowledgeOwnershipScope
  | 'my'
  | 'domain'
  | 'scenario'

const CANONICAL_OWNERSHIP_SCOPES: readonly KnowledgeOwnershipScope[] = [
  'personal',
  'org',
  'business_domain',
  'business_scenario',
  'company',
  'sage_pack',
]

export function normalizeKnowledgeOwnershipScope(value: unknown): KnowledgeOwnershipScope | null {
  if (typeof value !== 'string') return null
  if (value === 'my') return 'personal'
  if (value === 'domain') return 'business_domain'
  if (value === 'scenario') return 'business_scenario'
  return (CANONICAL_OWNERSHIP_SCOPES as readonly string[]).includes(value)
    ? (value as KnowledgeOwnershipScope)
    : null
}

export function normalizeAccessReceiptItemState(
  rawState: AccessReceiptItemState | 'unknown_timeout' | 'pending_restart' | 'success',
): AccessReceiptItemState {
  if (rawState === 'unknown_timeout') return 'unknown'
  if (rawState === 'pending_restart') return 'pending'
  if (rawState === 'success') return 'succeeded'
  return rawState
}

export type AccessPlanDeliveryMode =
  | 'remote_managed_run'
  | 'claim_check_workbench'
  | 'atomic_skill_bundle'
  | 'signed_sagepack_archive'
  | 'host_extension_bundle'
  | 'connector_descriptor'

export type AccessPlanArtifactSignatureAlg = 'ed25519' | 'hmac-sha256' | 'none_remote_ref'

export interface AccessPlanArtifactDeliveryWire {
  readonly delivery_mode: AccessPlanDeliveryMode
  readonly artifact_sha256?: string
  readonly signature_alg: AccessPlanArtifactSignatureAlg
  readonly target_mount_subpath?: string
  readonly requires_host_restart?: boolean
}

export interface AccessPlanLogicalPlanBridgeWire {
  readonly authority_ref: string
  readonly plan_object_id: string
  readonly release_object_id?: string
}

export interface AccessPlanItemWire {
  readonly slug: string
  readonly asset_kind: AccessPlanAssetKind
  readonly pinned_version: string
  readonly capability_standard_version: string
  readonly engine_interface_version: string
  readonly dependency_tier: 'all' | 'optional'
  readonly required: boolean
  readonly permission_tier: 'read_only'
  readonly sanbao_bucket: AccessPlanSanbaoBucketLabel
  readonly required_connectors: readonly string[]
  readonly seat_id?: string
  readonly seatId?: string
  readonly _internal_seat_id?: string
  readonly artifact_delivery?: AccessPlanArtifactDeliveryWire
  readonly automation_slot?: boolean
}

export function resolveAccessPlanItemSeatId(
  item: Pick<AccessPlanItemWire, 'seat_id' | 'seatId' | '_internal_seat_id'>,
): string | undefined {
  for (const candidate of [item.seat_id, item.seatId, item._internal_seat_id]) {
    if (typeof candidate === 'string' && ACCESS_PLAN_SEAT_ID_RE.test(candidate.trim())) {
      return candidate.trim()
    }
  }
  return undefined
}

export interface DesktopStoreAccessPlanArtifactResponse {
  readonly plan_code: string
  readonly artifact_delivery: Readonly<Record<string, unknown>> | null
  readonly bundle: Readonly<Record<string, unknown>>
}

export interface AccessPlanSanbaoResourceMappingWire {
  readonly 工作流: readonly string[]
  readonly 专家: readonly string[]
  readonly 知识中心: readonly string[]
  readonly 扩展: readonly string[]
  readonly 自动化: readonly string[]
}

export interface AccessPlanPayloadWire {
  readonly schema_version: typeof ACCESS_PLAN_SCHEMA_VERSION
  readonly plan_id: string
  readonly plan_code: string
  readonly plan_kind: AccessPlanKind
  readonly account_id: string
  readonly created_by_user_id: string
  readonly issued_at: string
  readonly expires_at: string
  readonly max_permission_tier: 'read_only'
  readonly operating_scope: Readonly<Record<string, unknown>>
  readonly operating_scope_sha256: string
  readonly sanbao_resource_mapping: AccessPlanSanbaoResourceMappingWire
  readonly items: readonly AccessPlanItemWire[]
  readonly logical_plan_bridge?: AccessPlanLogicalPlanBridgeWire
}

export interface AccessPlanEnvelopeWire {
  readonly format: typeof ACCESS_PLAN_ENVELOPE_FORMAT
  readonly payload: AccessPlanPayloadWire
  /** Raw JSON object preserved verbatim for deterministic canonical-JSON SHA-256 verification. */
  readonly rawPayload: Readonly<Record<string, unknown>>
  readonly payload_sha256: string
  readonly signing_key_id: string
  readonly signature_alg: typeof ACCESS_PLAN_SIGNATURE_ALG
  readonly signature: string
  readonly wire_payload_sha256?: string
}

export interface AccessPlanVerificationHintWire {
  readonly expected_account_id: string
  readonly expected_payload_sha256: string
  readonly max_permission_tier: 'read_only'
  readonly expected_wire_payload_sha256?: string
}

export interface DesktopStoreAccessPlanPullResponse {
  readonly plan_id: string
  readonly plan_code: string
  readonly account_id: string
  readonly plan_state: AccessPlanWireState
  readonly receipt_overall_state: AccessReceiptOverallState
  readonly envelope: AccessPlanEnvelopeWire
  readonly verification_hint: AccessPlanVerificationHintWire
  /** Local SHA-256 over `canonicalJson(envelope.rawPayload)`, locked for TOCTOU verification. */
  readonly frozenPlanDigest: string
}

export interface AccessReceiptItemReportWire {
  readonly slug: string
  readonly asset_kind: string
  readonly required: boolean
  readonly state: AccessReceiptItemState
  readonly retained_safe: boolean
  readonly reason_code: string
  readonly message: string
}

export type HostSignatureVerificationState = 'verified' | 'unverified' | 'invalid' | 'missing'

/**
 * Exact closed request body accepted by `Sage-2.0` `POST /api/desktop/store/access-plans/<plan_code>/receipt`
 * (`parse_json_object` rejects any unknown key with HTTP 422).
 */
export interface AccessReceiptReportRequestWire {
  readonly idempotency_key: string
  readonly host_instance_id: string
  readonly host_version: string
  readonly plan_sha256: string
  readonly retain_safe_components: boolean
  readonly retained_safe_components: boolean
  readonly reported_at: string
  readonly host_signature?: string
  readonly host_key_id?: string
  readonly items: readonly AccessReceiptItemReportWire[]
}

export interface AccessReceiptSerializedWire {
  readonly receipt_id: string
  readonly overall_state: AccessReceiptOverallState
  readonly retained_safe_components: boolean
  readonly host_instance_id: string
  readonly host_version: string
  readonly plan_sha256: string
  readonly items: readonly AccessReceiptItemReportWire[]
  readonly reported_at: string
  readonly created_at: string
  readonly host_key_id?: string
  readonly host_signature_verification_state?: HostSignatureVerificationState
}

export interface DesktopStoreAccessReceiptReportResponse {
  readonly plan_code: string
  readonly plan_state: AccessPlanWireState
  readonly receipt: AccessReceiptSerializedWire
  readonly idempotent_replay: boolean
}

export type PendingAccessPlanTriggerSource = 'open-url' | 'second-instance' | 'startup-argv'

export interface PendingAccessPlanTrigger {
  readonly planCode: string
  readonly receivedAt: string
  readonly source: PendingAccessPlanTriggerSource
}

export const ACCESS_PLAN_SEVEN_DIMENSIONS = [
  'mounted',
  'observed',
  'enabled',
  'approved',
  'compatible',
  'authorized',
  'available',
] as const

export type AccessPlanSevenDimensionKey = (typeof ACCESS_PLAN_SEVEN_DIMENSIONS)[number]

export interface AccessPlanSevenDimView {
  readonly mounted: boolean
  readonly observed: boolean
  readonly enabled: boolean
  readonly approved: boolean
  readonly compatible: boolean
  readonly authorized: boolean
  readonly available: boolean
}

export interface StoreAccessPlanPendingRead {
  readonly state: 'read'
  readonly pending: PendingAccessPlanTrigger | null
}

export interface StoreAccessPlanPreviewComponentDTO {
  readonly slug: string
  readonly displayName?: string
  readonly assetKind: AccessPlanAssetKind
  readonly category: AccessPlanResourceCategory
  readonly bucketLabel: AccessPlanSanbaoBucketLabel
  readonly pinnedVersion: string
  readonly required: boolean
  readonly disposition: 'reused' | 'added'
  readonly existingRef: string | null
  readonly requiredConnectors: readonly string[]
  readonly preflightSevenDim: AccessPlanSevenDimView
  readonly unmetDimensions: readonly AccessPlanSevenDimensionKey[]
}

export interface StoreAccessPlanPreviewRead {
  readonly state: 'read'
  readonly planId: string
  readonly planCode: string
  readonly planKind: AccessPlanKind
  readonly accountId: string
  readonly accountLabel: string
  readonly issuedAt: string
  readonly expiresAt: string
  readonly frozenPlanDigest: string
  readonly payloadSha256: string
  readonly maxPermissionTier: 'read_only'
  readonly reusedComponents: readonly StoreAccessPlanPreviewComponentDTO[]
  readonly addedComponents: readonly StoreAccessPlanPreviewComponentDTO[]
  readonly automationSlugs: readonly string[]
  readonly permissionSummary: {
    readonly maxPermissionTier: 'read_only'
    readonly requestedConnectors: readonly string[]
    readonly scopeNotes: readonly string[]
  }
  readonly quotaSummary: {
    readonly reservedCredits: number | null
    readonly addedCount: number
    readonly reusedCount: number
    readonly requiredCount: number
  }
  readonly preflightAllRequiredReady: boolean
}

export interface StoreAccessPlanReceiptSyncDTO {
  readonly planCode: string
  readonly overallState: AccessReceiptOverallState
  readonly syncState: 'pending' | 'synced' | 'failed_terminal'
  readonly attemptCount: number
  readonly lastErrorCode: string | null
  readonly remoteReceiptId: string | null
  readonly updatedAt: string
}

export interface StoreAccessPlanMountedItemDTO {
  readonly slug: string
  readonly displayName?: string
  readonly assetKind: AccessPlanAssetKind
  readonly category: AccessPlanResourceCategory
  readonly bucketLabel: AccessPlanSanbaoBucketLabel
  readonly required: boolean
  readonly disposition: 'reused' | 'added'
  readonly state: AccessReceiptItemState
  readonly retainedSafe: boolean
  readonly reasonCode: string
  readonly message: string
  readonly sevenDim: AccessPlanSevenDimView
  readonly sevenDimPassed: boolean
  readonly unmetDimensions: readonly AccessPlanSevenDimensionKey[]
}

export interface StoreAccessPlanConfirmRead {
  readonly state: 'mounted'
  readonly planCode: string
  readonly frozenPlanDigest: string
  readonly overallState: AccessReceiptOverallState
  readonly retainSafeComponents: boolean
  readonly retainedSafeComponents: boolean
  readonly items: readonly StoreAccessPlanMountedItemDTO[]
  readonly automations: readonly {
    readonly definitionId: string
    readonly workflowSlug: string
    readonly enabled: boolean
    readonly lockedByPartialBlock: boolean
  }[]
  readonly receiptSync: StoreAccessPlanReceiptSyncDTO
}

export interface StoreAccessPlanReceiptsRead {
  readonly state: 'read'
  readonly entries: readonly StoreAccessPlanReceiptSyncDTO[]
}
