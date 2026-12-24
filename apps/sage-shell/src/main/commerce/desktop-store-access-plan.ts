/**
 * AP-T01 (ADR-0687 D1/D3): Store V2 `AccessPlan` wire verifier, zero-secret canonical-JSON
 * `frozenPlanDigest` integrity/TOCTOU guard, and closed `AccessReceipt` wire codec.
 * Pure StoreExecutionScope / digest / receipt validation helpers live in
 * `desktop-store-access-plan-validation.ts` and are re-exported here for API compatibility.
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
import { isRecord } from '../../base/record.js'
import {
  ACCESS_PLAN_CODE_RE,
  ACCESS_PLAN_ENVELOPE_FORMAT,
  ACCESS_PLAN_SIGNATURE_ALG,
  EXPLICIT_GAP_ENGINE_INTERFACE_RE,
  type AccessPlanArtifactDeliveryWire,
  type AccessPlanItemWire,
  type DesktopStoreAccessPlanArtifactResponse,
  type DesktopStoreAccessPlanPullResponse,
} from '../../domain/access-plan-contracts.js'
import { validateMarketHttpsUrl } from '../market/safe-fetch.js'
import type { TokenVault } from '../authority/token-vault.js'
import {
  ALLOWED_ENVELOPE_KEYS,
  ALLOWED_ENVELOPE_REQUIRED,
  ALLOWED_PLAN_ROOT_KEYS,
  ALLOWED_PLAN_ROOT_REQUIRED,
  ALLOWED_VERIFICATION_HINT_KEYS,
  ALLOWED_VERIFICATION_HINT_REQUIRED,
  HEX_64_RE,
  PLAN_STATES,
  RECEIPT_OVERALL_STATES,
  UUID_RE,
  boundedText,
  computeCanonicalTreeSha256,
  computeFrozenPlanDigest,
  computeWirePayloadSha256,
  constantTimeHex64Equal,
  decodeBase64Sha256,
  hasAllowedKeys,
  hasRequiredKeys,
  oneOf,
  parseArtifactDelivery,
  parseDesktopAccessReceiptReportResponse,
  parsePlanPayload,
  resolveHostSignatureVerificationState,
  validateAccessReceiptReportRequest,
  validateStoreExecutionScope,
  verifyFrozenPlanSnapshot,
  type AccessReceiptValidationContext,
  type StoreExecutionScopePeriod,
  type StoreExecutionScopeWire,
} from './desktop-store-access-plan-validation.js'

export {
  computeFrozenPlanDigest,
  computeWirePayloadSha256,
  parseDesktopAccessReceiptReportResponse,
  resolveHostSignatureVerificationState,
  validateAccessReceiptReportRequest,
  validateStoreExecutionScope,
  verifyFrozenPlanSnapshot,
}
export type {
  AccessReceiptValidationContext,
  StoreExecutionScopePeriod,
  StoreExecutionScopeWire,
}

const RESOURCE_INDICATOR_HOST_RE = /^api\.[^.]+\.sagegogo\.com$/iu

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
  if (!hasAllowedKeys(body, ALLOWED_PLAN_ROOT_KEYS) || !hasRequiredKeys(body, ALLOWED_PLAN_ROOT_REQUIRED)) {
    return { state: 'refused', code: 'cloud-response-invalid' }
  }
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
    !hasAllowedKeys(envelope, ALLOWED_ENVELOPE_KEYS)
    || !hasRequiredKeys(envelope, ALLOWED_ENVELOPE_REQUIRED)
    || !hasAllowedKeys(hint, ALLOWED_VERIFICATION_HINT_KEYS)
    || !hasRequiredKeys(hint, ALLOWED_VERIFICATION_HINT_REQUIRED)
  ) {
    return { state: 'refused', code: 'cloud-response-invalid' }
  }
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
    !boundedText(hint.expected_account_id, 64)
    || !UUID_RE.test(hint.expected_account_id)
    || typeof hint.expected_payload_sha256 !== 'string'
    || !HEX_64_RE.test(hint.expected_payload_sha256)
    || hint.max_permission_tier !== 'read_only'
  ) {
    return { state: 'refused', code: 'cloud-response-invalid' }
  }
  let wirePayloadSha256: string | undefined
  if (envelope.wire_payload_sha256 !== undefined) {
    if (typeof envelope.wire_payload_sha256 !== 'string' || !HEX_64_RE.test(envelope.wire_payload_sha256)) {
      return { state: 'refused', code: 'cloud-response-invalid' }
    }
    wirePayloadSha256 = envelope.wire_payload_sha256
  }
  let expectedWirePayloadSha256: string | undefined
  if (hint.expected_wire_payload_sha256 !== undefined) {
    if (
      typeof hint.expected_wire_payload_sha256 !== 'string'
      || !HEX_64_RE.test(hint.expected_wire_payload_sha256)
    ) {
      return { state: 'refused', code: 'cloud-response-invalid' }
    }
    expectedWirePayloadSha256 = hint.expected_wire_payload_sha256
  }

  const frozenPlanDigest = computeWirePayloadSha256(envelope.payload)
  if (
    frozenPlanDigest === null
    || !constantTimeHex64Equal(frozenPlanDigest, envelope.payload_sha256)
    || !constantTimeHex64Equal(frozenPlanDigest, hint.expected_payload_sha256)
    || (wirePayloadSha256 !== undefined && !constantTimeHex64Equal(frozenPlanDigest, wirePayloadSha256))
    || (
      expectedWirePayloadSha256 !== undefined
      && !constantTimeHex64Equal(frozenPlanDigest, expectedWirePayloadSha256)
    )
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
        ...(wirePayloadSha256 === undefined ? {} : { wire_payload_sha256: wirePayloadSha256 }),
      },
      verification_hint: {
        expected_account_id: hint.expected_account_id,
        expected_payload_sha256: hint.expected_payload_sha256,
        max_permission_tier: 'read_only',
        ...(expectedWirePayloadSha256 === undefined
          ? {}
          : { expected_wire_payload_sha256: expectedWirePayloadSha256 }),
      },
      frozenPlanDigest,
    },
  }
}

export const ACCESS_PLAN_ARTIFACT_TRUST_FIELDS = [
  'pinnedPublicKeyPem',
  'publicKeyPem',
  'trustSelfSigned',
] as const
export type AccessPlanArtifactTrustField = (typeof ACCESS_PLAN_ARTIFACT_TRUST_FIELDS)[number]
export const ACCESS_PLAN_ARTIFACT_TRUST_FIELD_FORBIDDEN = 'artifact-trust-field-forbidden' as const
export const ACCESS_PLAN_ARTIFACT_SAGEPACK_BUNDLE_REQUIRED = 'artifact-sagepack-bundle-required' as const

const ACCESS_PLAN_ARTIFACT_TRUST_FIELD_SET: ReadonlySet<string> = new Set(ACCESS_PLAN_ARTIFACT_TRUST_FIELDS)

/**
 * XREPO-04: Trust-root fields are forbidden at every nesting level of downloaded artifact
 * responses and bundles, even when an inner `sagepackBundle` looks valid. Fails closed.
 */
export function containsForbiddenArtifactTrustField(value: unknown): boolean {
  const stack: Array<{ readonly value: unknown; readonly depth: number }> = [{ value, depth: 0 }]
  const seen = new Set<object>()
  while (stack.length > 0) {
    const current = stack.pop()!
    if (current.depth > 64) return true
    if (typeof current.value !== 'object' || current.value === null) continue
    if (seen.has(current.value)) continue
    seen.add(current.value)
    if (Array.isArray(current.value)) {
      for (const item of current.value) {
        stack.push({ value: item, depth: current.depth + 1 })
      }
      continue
    }
    for (const [key, child] of Object.entries(current.value as Record<string, unknown>)) {
      if (ACCESS_PLAN_ARTIFACT_TRUST_FIELD_SET.has(key)) return true
      if (typeof child === 'object' && child !== null) {
        stack.push({ value: child, depth: current.depth + 1 })
      }
    }
  }
  return false
}

function hasPresentSagepackBundle(value: unknown): boolean {
  return value !== undefined && value !== null
}

function requiresSignedSagepackArchive(
  item: AccessPlanItemWire,
  responseDelivery: AccessPlanArtifactDeliveryWire | null,
): boolean {
  return item.artifact_delivery?.delivery_mode === 'signed_sagepack_archive'
    || responseDelivery?.delivery_mode === 'signed_sagepack_archive'
}

export function parseDesktopAccessPlanArtifactResponse(
  body: unknown,
  expectedPlanCode: string,
): DesktopStoreAccessPlanArtifactResponse | null {
  if (!isRecord(body) || containsForbiddenArtifactTrustField(body)) return null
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
  if (containsForbiddenArtifactTrustField(input.pulled)) {
    return {
      ok: false,
      code: ACCESS_PLAN_ARTIFACT_TRUST_FIELD_FORBIDDEN,
      message: 'Downloaded artifact response contained a forbidden in-band trust field (pinnedPublicKeyPem/publicKeyPem/trustSelfSigned).',
    }
  }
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
  if (
    requiresSignedSagepackArchive(input.item, responseDelivery)
    && !hasPresentSagepackBundle(bundle.sagepackBundle)
  ) {
    return {
      ok: false,
      code: ACCESS_PLAN_ARTIFACT_SAGEPACK_BUNDLE_REQUIRED,
      message: 'Signed knowledge archive delivery requires bundle.sagepackBundle; unsigned entries fallback is forbidden.',
    }
  }

  const hasSagepackBundle = hasPresentSagepackBundle(bundle.sagepackBundle)
  // Security-001: signed sagepack bundles must not coexist with unsigned sidecar payloads or non-official scopes.
  if (hasSagepackBundle) {
    if (bundle.files !== undefined) {
      return {
        ok: false,
        code: 'artifact-mixed-unsigned-files-forbidden',
        message: 'Signed sagepack bundle must not coexist with unsigned bundle.files.',
      }
    }
    if (bundle.contributes !== undefined || bundle.manifest !== undefined) {
      return {
        ok: false,
        code: 'artifact-mixed-unsigned-sidecar-forbidden',
        message: 'Signed sagepack bundle must not coexist with unsigned contributes or outer manifest sidecar.',
      }
    }
    if (bundle.ownershipScope !== undefined && bundle.ownershipScope !== 'sage_pack') {
      return {
        ok: false,
        code: 'artifact-ownership-scope-mismatch',
        message: 'Signed sagepack bundle ownershipScope must be sage_pack.',
      }
    }
  }

  // Security-001: signed manifest must match the requested slot kind and slug before any mount.
  if (isRecord(bundle.sagepackBundle) && isRecord(bundle.sagepackBundle.manifest)) {
    const manifest = bundle.sagepackBundle.manifest
    if (
      manifest.artifact_kind !== undefined
      && manifest.artifact_kind !== input.item.asset_kind
    ) {
      return {
        ok: false,
        code: 'artifact-kind-mismatch',
        message: 'Signed sagepack manifest artifact_kind did not match requested AccessPlan item slot.',
      }
    }
    if (
      manifest.bundle_id !== undefined
      && manifest.bundle_id !== input.item.slug
    ) {
      return {
        ok: false,
        code: 'artifact-slug-mismatch',
        message: 'Signed sagepack manifest bundle_id did not match requested AccessPlan item slug.',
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
  if (deliveryMode === 'signed_sagepack_archive' && expectedSha === null) {
    return {
      ok: false,
      code: 'artifact-sha256-required',
      message: 'Signed sagepack archive delivery requires artifact_sha256 (remote Store V2 fail-closed).',
    }
  }

  const candidateDigests: string[] = []
  const pushDigest = (d: string | null): void => {
    if (d !== null && !candidateDigests.includes(d)) candidateDigests.push(d)
  }

  if (hasSagepackBundle) {
    pushDigest(computeCanonicalTreeSha256(bundle.sagepackBundle))
    if (isRecord(bundle.sagepackBundle) && isRecord(bundle.sagepackBundle.manifest)) {
      const manifestSha = bundle.sagepackBundle.manifest.bundle_sha256
      if (typeof manifestSha === 'string' && HEX_64_RE.test(manifestSha)) pushDigest(manifestSha)
    }
  } else if (input.item.asset_kind === 'knowledge_base' || deliveryMode === 'signed_sagepack_archive') {
    pushDigest(decodeBase64Sha256(bundle.archiveBase64))
    pushDigest(computeCanonicalTreeSha256(bundle))
  } else if (input.item.asset_kind === 'skill' || deliveryMode === 'atomic_skill_bundle') {
    pushDigest(computeCanonicalTreeSha256(bundle.files))
    pushDigest(computeCanonicalTreeSha256(bundle))
  } else {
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
