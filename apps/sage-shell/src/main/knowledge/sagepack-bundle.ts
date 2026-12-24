/**
 * SAGE-W5-03 / XREPO-04: `.sagepack` — Ed25519/SHA-256 signed artifact bundle.
 *
 * The signed manifest is strictly conformant with `sage-artifact-bundle-v1.schema.json`
 * (`SagepackManifest`): no in-band public key or trust pin is ever emitted. Sanitized expert
 * profile, SOP lines, MCP toolsets, approval policy and file bytes travel in a sibling
 * base64-encoded canonical JSON payload whose SHA-256 is sealed in `manifest.bundle_sha256`.
 *
 * Trust is anchored only in the host-compiled official Ed25519 key ring (or explicit test
 * injection), resolved by `manifest.signature.key_id`; response/bundle supplied
 * `pinnedPublicKeyPem` / `publicKeyPem` / `trustSelfSigned` fields are rejected recursively.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { canonicalJson } from '../../base/canonical-json.js'
import { isRecord } from '../../base/record.js'
import { sha256Hex } from '../../profile/digest.js'
import {
  getActiveSagepackTrustRing,
  resolveSagepackTrustKey,
  type OfficialKeyRingEntry,
  type OfficialPublicKeyRing,
} from './sagepack-trust-ring.js'

export const SAGEPACK_SCHEMA = 'sage.sagepack.v1'
export const SAGEPACK_MAX_FILES = 64
const MAX_FILE_BYTES = 5 * 1024 * 1024

export const SAGEPACK_ARTIFACT_KINDS = [
  'knowledge_base',
  'extension_package',
  'skill',
  'workbench',
  'workflow',
  'tool_service',
] as const
export type SagepackArtifactKind = (typeof SAGEPACK_ARTIFACT_KINDS)[number]

export const SAGEPACK_FORBIDDEN_TRUST_FIELDS = [
  'pinnedPublicKeyPem',
  'publicKeyPem',
  'trustSelfSigned',
] as const

const ARTIFACT_KIND_SET: ReadonlySet<string> = new Set(SAGEPACK_ARTIFACT_KINDS)
const FORBIDDEN_TRUST_FIELD_SET: ReadonlySet<string> = new Set(SAGEPACK_FORBIDDEN_TRUST_FIELDS)

const SHA256_HEX_RE = /^[0-9a-f]{64}$/u
const KEY_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/u
const BUNDLE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$/u
const BUNDLE_VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u
const FILE_PATH_RE = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._/-]{1,240}$/u
const SIGNATURE_HEX_RE = /^[0-9a-f]{128}$/u
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/u

const MANIFEST_ALLOWED_KEYS: ReadonlySet<string> = new Set([
  'format',
  'bundle_id',
  'bundle_version',
  'artifact_kind',
  'bundle_sha256',
  'canonical_json_sha256',
  'files',
  'signature',
  'created_at',
  'issued_by',
  'payload_encoding',
])

const MANIFEST_REQUIRED_KEYS = [
  'format',
  'bundle_id',
  'bundle_version',
  'artifact_kind',
  'bundle_sha256',
  'files',
  'signature',
  'created_at',
] as const

export interface SagepackExpert {
  readonly id: string
  readonly name: string
  readonly role: string
}

export interface SagepackApprovalPolicy {
  readonly mode: 'ask-every-write' | 'scoped'
  readonly scopes: readonly string[]
}

export interface SagepackSignature {
  readonly signature_alg: 'ed25519'
  readonly key_id: string
  readonly signature_hex: string
}

/** Manifest file entry (`$defs/SagepackFile`). */
export interface SagepackFile {
  readonly path: string
  readonly sha256: string
  readonly size_bytes: number
}

/** Schema-conformant `$defs/SagepackManifest`. */
export interface SagepackManifest {
  readonly format: typeof SAGEPACK_SCHEMA
  readonly bundle_id: string
  readonly bundle_version: string
  readonly artifact_kind: SagepackArtifactKind
  readonly bundle_sha256: string
  readonly canonical_json_sha256?: string
  readonly files: readonly SagepackFile[]
  readonly signature: SagepackSignature
  readonly created_at: string
  readonly issued_by?: string
  readonly payload_encoding?: 'base64' | 'binary_sagepack'
}

/** Physical archive wrapper: schema-conformant manifest plus sibling canonical payload. */
export interface SagepackBundle {
  readonly manifest: SagepackManifest
  readonly payload: string
}

export interface SagepackPayloadFile {
  readonly path: string
  readonly bytes: number
  readonly sha256: string
  readonly contentBase64: string
}

export interface SagepackPayload {
  readonly schema: typeof SAGEPACK_SCHEMA
  readonly exportedAt: string
  readonly expert: SagepackExpert
  readonly sop: readonly string[]
  readonly toolsets: readonly string[]
  readonly approvalPolicy: SagepackApprovalPolicy
  readonly files: readonly SagepackPayloadFile[]
}

export interface SagepackMetadata {
  readonly schema: typeof SAGEPACK_SCHEMA
  readonly exportedAt: string
  readonly expert: SagepackExpert
  readonly toolsets: readonly string[]
}

/** Schema-conformant `$defs/BundleVerificationResult`. */
export interface BundleVerificationResult {
  readonly bundle_id: string
  readonly verified: true
  readonly key_id: string
  readonly key_ring_source: 'host_compiled_official_public_key_ring'
}

export interface SagepackExportInput {
  readonly exportedAt: string
  readonly expert: SagepackExpert
  readonly sop: readonly string[]
  readonly toolsets: readonly string[]
  readonly approvalPolicy: SagepackApprovalPolicy
  readonly files: readonly { readonly path: string; readonly content: string | Uint8Array }[]
  readonly bundleId?: string
  readonly bundleVersion?: string
  readonly artifactKind?: SagepackArtifactKind
  readonly issuedBy?: string
  readonly bundle_id?: string
  readonly bundle_version?: string
  readonly artifact_kind?: SagepackArtifactKind
  readonly issued_by?: string
}

export interface SagepackExportOptions {
  readonly privateKeyPem?: string
  readonly kid?: string
  readonly keyId?: string
}

export type SagepackExportOutcome =
  | {
    readonly ok: true
    readonly bundle: SagepackBundle
    readonly manifest: SagepackManifest
    readonly payload: string
    readonly stripped: readonly string[]
  }
  | { readonly ok: false; readonly code: string }

export interface SagepackImportOptions {
  readonly trustRing?: readonly OfficialKeyRingEntry[] | OfficialPublicKeyRing
  readonly now?: number | string | Date
  readonly expectedArtifactKind?: SagepackArtifactKind
  readonly expectedSlug?: string
  readonly expectedArtifactSha256?: string
}

export type SagepackImportOutcome =
  | {
    readonly ok: true
    readonly manifest: SagepackManifest
    readonly signatureValid: boolean
    readonly files: readonly { readonly path: string; readonly bytes: Uint8Array }[]
    readonly verification: BundleVerificationResult
    readonly metadata: SagepackMetadata
  }
  | { readonly ok: false; readonly code: string }

const PRIVATE_KEY_RE = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/gu
const HOME_PATH_RE = /(?:\/Users\/[^/\s"']+|\/home\/[^/\s"']+|[A-Za-z]:\\Users\\[^\\\s"']+)/gu
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gu
const API_TOKEN_RE = /\b(?:sk|pk|ghp|gho|ghs|xox[abp])[-_][A-Za-z0-9_-]{10,}\b/gu
const COOKIE_LINE_RE = /\b(?:cookie|set-cookie)\s*[:=]\s*[^\n;]+/giu
const PASSWORD_LINE_RE = /\b(?:password|passwd|api[_-]?key|secret)\s*[:=]\s*[^\s,;]+/giu

function isIsoDateTime(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATETIME_RE.test(value) && Number.isFinite(Date.parse(value))
}

function safeRelativePath(path: string): boolean {
  if (!FILE_PATH_RE.test(path)) return false
  return path.split('/').every((segment) => segment !== '' && segment !== '.')
}

function decodeStrictBase64(value: string): Buffer | null {
  if (value === '') return Buffer.alloc(0)
  if (value.length % 4 !== 0 || !BASE64_RE.test(value)) return null
  const bytes = Buffer.from(value, 'base64')
  if (bytes.toString('base64') !== value) return null
  return bytes
}

/** Strip secrets and machine paths from a text field; returns what was removed for the caller. */
export function stripSagepackSensitiveText(raw: string, removed: string[]): string {
  let text = raw
  const rules: ReadonlyArray<readonly [string, RegExp]> = [
    ['private-key', PRIVATE_KEY_RE],
    ['bearer', BEARER_RE],
    ['api-token', API_TOKEN_RE],
    ['cookie', COOKIE_LINE_RE],
    ['password-or-secret', PASSWORD_LINE_RE],
    ['home-path', HOME_PATH_RE],
  ]
  for (const [label, pattern] of rules) {
    text = text.replace(pattern, () => {
      if (!removed.includes(label)) removed.push(label)
      return `[redacted:${label}]`
    })
  }
  return text
}

function defaultBundleId(expertId: string): string {
  const slug = expertId
    .replace(/[^A-Za-z0-9._-]+/gu, '-')
    .replace(/^[^A-Za-z0-9]+/u, '')
    .slice(0, 128)
  return slug.length >= 3 ? slug : `sagepack.${slug || 'bundle'}`
}

function findForbiddenTrustField(value: unknown, seen: Set<unknown> = new Set()): string | null {
  if (value === null || typeof value !== 'object') return null
  if (seen.has(value)) return null
  seen.add(value)
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findForbiddenTrustField(item, seen)
      if (found !== null) return found
    }
    return null
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_TRUST_FIELD_SET.has(key)) return key
    const found = findForbiddenTrustField(child, seen)
    if (found !== null) return found
  }
  return null
}

export function exportSagepack(
  input: SagepackExportInput,
  options?: SagepackExportOptions,
): SagepackExportOutcome {
  if (!Array.isArray(input.files) || input.files.length < 1) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (input.files.length > SAGEPACK_MAX_FILES) return { ok: false, code: 'sagepack-too-many-files' }
  if (!isIsoDateTime(input.exportedAt)) return { ok: false, code: 'sagepack-bundle-invalid' }
  const rawExpert: unknown = input.expert
  if (!isRecord(rawExpert)) return { ok: false, code: 'sagepack-bundle-invalid' }
  const expertId = rawExpert.id
  const expertName = rawExpert.name
  const expertRole = rawExpert.role
  if (typeof expertId !== 'string' || typeof expertName !== 'string' || typeof expertRole !== 'string') {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (
    !Array.isArray(input.sop)
    || !input.sop.every((line): line is string => typeof line === 'string')
    || !Array.isArray(input.toolsets)
    || !input.toolsets.every((line): line is string => typeof line === 'string')
  ) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  const rawApprovalPolicy: unknown = input.approvalPolicy
  if (!isRecord(rawApprovalPolicy)) return { ok: false, code: 'sagepack-bundle-invalid' }
  const approvalMode = rawApprovalPolicy.mode
  const approvalScopes = rawApprovalPolicy.scopes
  if (
    (approvalMode !== 'ask-every-write' && approvalMode !== 'scoped')
    || !Array.isArray(approvalScopes)
    || !approvalScopes.every((scope): scope is string => typeof scope === 'string')
  ) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }

  const stripped: string[] = []
  const expert: SagepackExpert = {
    id: stripSagepackSensitiveText(expertId, stripped),
    name: stripSagepackSensitiveText(expertName, stripped),
    role: stripSagepackSensitiveText(expertRole, stripped),
  }

  const files: SagepackPayloadFile[] = []
  const manifestFiles: SagepackFile[] = []
  const seen = new Set<string>()
  for (const file of input.files) {
    if (!isRecord(file) || typeof file.path !== 'string' || !safeRelativePath(file.path)) {
      return { ok: false, code: 'sagepack-path-invalid' }
    }
    if (seen.has(file.path)) return { ok: false, code: 'sagepack-path-duplicate' }
    seen.add(file.path)
    const rawContent: unknown = file.content
    const contentTypeValid = typeof rawContent === 'string' || rawContent instanceof Uint8Array
    if (!contentTypeValid) {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
    const rawBytes = typeof rawContent === 'string'
      ? Buffer.from(rawContent, 'utf8')
      : Buffer.from(rawContent as Uint8Array)
    if (rawBytes.byteLength > MAX_FILE_BYTES) return { ok: false, code: 'sagepack-file-too-large' }
    // Sheet templates and text payloads leave the device scrubbed: secrets are dropped before
    // they are hashed, so the digest protects the stripped bytes that actually ship.
    const bytes = typeof rawContent === 'string'
      ? Buffer.from(stripSagepackSensitiveText(rawContent, stripped), 'utf8')
      : rawBytes
    if (bytes.byteLength > MAX_FILE_BYTES) return { ok: false, code: 'sagepack-file-too-large' }
    const fileSha256 = sha256Hex(bytes)
    manifestFiles.push({ path: file.path, sha256: fileSha256, size_bytes: bytes.byteLength })
    files.push({ path: file.path, bytes: bytes.byteLength, sha256: fileSha256, contentBase64: bytes.toString('base64') })
  }

  const rawBundleId = input.bundleId ?? input.bundle_id
  let bundleId: string
  if (rawBundleId !== undefined) {
    if (typeof rawBundleId !== 'string' || !BUNDLE_ID_RE.test(rawBundleId)) {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
    bundleId = rawBundleId
  } else {
    bundleId = defaultBundleId(expert.id !== '' ? expert.id : expert.name)
  }
  if (!BUNDLE_ID_RE.test(bundleId)) return { ok: false, code: 'sagepack-bundle-invalid' }

  const rawBundleVersion = input.bundleVersion ?? input.bundle_version
  let bundleVersion = '1.0.0'
  if (rawBundleVersion !== undefined) {
    if (typeof rawBundleVersion !== 'string' || !BUNDLE_VERSION_RE.test(rawBundleVersion)) {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
    bundleVersion = rawBundleVersion
  }

  const rawArtifactKind = input.artifactKind ?? input.artifact_kind
  let artifactKind: SagepackArtifactKind = 'knowledge_base'
  if (rawArtifactKind !== undefined) {
    if (typeof rawArtifactKind !== 'string' || !ARTIFACT_KIND_SET.has(rawArtifactKind)) {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
    artifactKind = rawArtifactKind as SagepackArtifactKind
  }

  const rawIssuedBy = input.issuedBy ?? input.issued_by
  let issuedBy: string
  if (rawIssuedBy !== undefined) {
    if (typeof rawIssuedBy !== 'string' || rawIssuedBy.length < 1 || rawIssuedBy.length > 128) {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
    issuedBy = rawIssuedBy
  } else {
    issuedBy = (expert.id.trim() !== '' ? expert.id : expert.name.trim() !== '' ? expert.name : 'sagepack').slice(0, 128)
  }

  const sop = input.sop.map((line) => stripSagepackSensitiveText(line, stripped))
  const toolsets = input.toolsets.map((line) => stripSagepackSensitiveText(line, stripped))
  const scopes = approvalScopes.map((scope) => stripSagepackSensitiveText(scope, stripped))

  const payloadObject: SagepackPayload = {
    schema: SAGEPACK_SCHEMA,
    exportedAt: input.exportedAt,
    expert,
    sop,
    toolsets,
    approvalPolicy: { mode: approvalMode, scopes },
    files,
  }
  const canonicalPayload = canonicalJson(payloadObject)
  const payloadBytes = Buffer.from(canonicalPayload, 'utf8')
  const payload = payloadBytes.toString('base64')
  const bundleSha256 = sha256Hex(payloadBytes)

  let key
  try {
    key = options?.privateKeyPem === undefined
      ? generateKeyPairSync('ed25519').privateKey
      : createPrivateKey(options.privateKeyPem)
  } catch {
    return { ok: false, code: 'sagepack-signing-key-invalid' }
  }
  if (key.asymmetricKeyType !== 'ed25519') return { ok: false, code: 'sagepack-signing-key-invalid' }
  const publicKeyPem = createPublicKey(key).export({ type: 'spki', format: 'pem' }).toString()

  const rawKid = options?.keyId ?? options?.kid
  let keyId: string
  if (rawKid !== undefined) {
    const trimmed = rawKid.trim()
    if (trimmed === '' || !KEY_ID_RE.test(trimmed)) {
      return { ok: false, code: 'sagepack-signing-key-invalid' }
    }
    keyId = trimmed
  } else {
    const matched = getActiveSagepackTrustRing().find(
      (entry) => entry.status === 'active' && entry.public_key_pem === publicKeyPem,
    )
    keyId = matched !== undefined
      ? matched.key_id
      : `sage-self-${sha256Hex(Buffer.from(publicKeyPem, 'utf8')).slice(0, 24)}`
    if (!KEY_ID_RE.test(keyId)) return { ok: false, code: 'sagepack-signing-key-invalid' }
  }

  const unsignedManifest: Omit<SagepackManifest, 'signature'> = {
    format: SAGEPACK_SCHEMA,
    bundle_id: bundleId,
    bundle_version: bundleVersion,
    artifact_kind: artifactKind,
    bundle_sha256: bundleSha256,
    files: manifestFiles,
    created_at: input.exportedAt,
    issued_by: issuedBy,
    payload_encoding: 'base64',
  }
  const signatureHex = sign(null, Buffer.from(canonicalJson(unsignedManifest), 'utf8'), key).toString('hex')
  const manifest: SagepackManifest = {
    ...unsignedManifest,
    signature: {
      signature_alg: 'ed25519',
      key_id: keyId,
      signature_hex: signatureHex,
    },
  }
  const bundle: SagepackBundle = { manifest, payload }
  return { ok: true, bundle, manifest, payload, stripped }
}

function validateManifest(
  raw: Record<string, unknown>,
): { readonly ok: true; readonly manifest: SagepackManifest } | { readonly ok: false; readonly code: string } {
  if (raw.format !== SAGEPACK_SCHEMA) return { ok: false, code: 'sagepack-schema-unsupported' }
  for (const key of Object.keys(raw)) {
    if (!MANIFEST_ALLOWED_KEYS.has(key)) return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  for (const key of MANIFEST_REQUIRED_KEYS) {
    if (!(key in raw)) return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (typeof raw.bundle_id !== 'string' || !BUNDLE_ID_RE.test(raw.bundle_id)) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (typeof raw.bundle_version !== 'string' || !BUNDLE_VERSION_RE.test(raw.bundle_version)) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (typeof raw.artifact_kind !== 'string' || !ARTIFACT_KIND_SET.has(raw.artifact_kind)) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (typeof raw.bundle_sha256 !== 'string' || !SHA256_HEX_RE.test(raw.bundle_sha256)) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (raw.canonical_json_sha256 !== undefined) {
    if (typeof raw.canonical_json_sha256 !== 'string' || !SHA256_HEX_RE.test(raw.canonical_json_sha256)) {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
  }
  if (!isIsoDateTime(raw.created_at)) return { ok: false, code: 'sagepack-bundle-invalid' }
  if (raw.issued_by !== undefined) {
    if (typeof raw.issued_by !== 'string' || raw.issued_by.length < 1 || raw.issued_by.length > 128) {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
  }
  if (raw.payload_encoding !== undefined) {
    if (raw.payload_encoding !== 'base64' && raw.payload_encoding !== 'binary_sagepack') {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
  }
  if (!Array.isArray(raw.files) || raw.files.length < 1 || raw.files.length > SAGEPACK_MAX_FILES) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  const seen = new Set<string>()
  for (const file of raw.files) {
    if (!isRecord(file)) return { ok: false, code: 'sagepack-bundle-invalid' }
    const keys = Object.keys(file)
    if (keys.length !== 3 || !keys.includes('path') || !keys.includes('sha256') || !keys.includes('size_bytes')) {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
    if (typeof file.path !== 'string' || typeof file.sha256 !== 'string' || !SHA256_HEX_RE.test(file.sha256)) {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
    if (typeof file.size_bytes !== 'number' || !Number.isInteger(file.size_bytes) || file.size_bytes < 0) {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
    if (!safeRelativePath(file.path)) return { ok: false, code: 'sagepack-path-invalid' }
    if (seen.has(file.path)) return { ok: false, code: 'sagepack-path-duplicate' }
    seen.add(file.path)
  }
  if (!isRecord(raw.signature)) return { ok: false, code: 'sagepack-bundle-invalid' }
  const signatureKeys = Object.keys(raw.signature)
  if (signatureKeys.length !== 3 || !signatureKeys.includes('signature_alg') || !signatureKeys.includes('key_id') || !signatureKeys.includes('signature_hex')) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  const signature = raw.signature
  if (signature.signature_alg !== 'ed25519') return { ok: false, code: 'sagepack-bundle-invalid' }
  if (typeof signature.key_id !== 'string' || !KEY_ID_RE.test(signature.key_id)) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (typeof signature.signature_hex !== 'string' || !SIGNATURE_HEX_RE.test(signature.signature_hex)) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  return { ok: true, manifest: raw as unknown as SagepackManifest }
}

function validatePayload(
  raw: Record<string, unknown>,
): { readonly ok: true; readonly payload: SagepackPayload } | { readonly ok: false; readonly code: string } {
  if (raw.schema !== SAGEPACK_SCHEMA) return { ok: false, code: 'sagepack-bundle-invalid' }
  if (!isIsoDateTime(raw.exportedAt)) return { ok: false, code: 'sagepack-bundle-invalid' }
  if (!isRecord(raw.expert)) return { ok: false, code: 'sagepack-bundle-invalid' }
  const expert = raw.expert
  if (typeof expert.id !== 'string' || typeof expert.name !== 'string' || typeof expert.role !== 'string') {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (!Array.isArray(raw.sop) || !raw.sop.every((line) => typeof line === 'string')) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (!Array.isArray(raw.toolsets) || !raw.toolsets.every((line) => typeof line === 'string')) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (!isRecord(raw.approvalPolicy)) return { ok: false, code: 'sagepack-bundle-invalid' }
  const approval = raw.approvalPolicy
  if (
    (approval.mode !== 'ask-every-write' && approval.mode !== 'scoped')
    || !Array.isArray(approval.scopes)
    || !approval.scopes.every((scope) => typeof scope === 'string')
  ) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (!Array.isArray(raw.files)) return { ok: false, code: 'sagepack-bundle-invalid' }
  for (const file of raw.files) {
    if (!isRecord(file)) return { ok: false, code: 'sagepack-bundle-invalid' }
    if (
      typeof file.path !== 'string'
      || typeof file.bytes !== 'number'
      || !Number.isInteger(file.bytes)
      || file.bytes < 0
      || typeof file.sha256 !== 'string'
      || !SHA256_HEX_RE.test(file.sha256)
      || typeof file.contentBase64 !== 'string'
    ) {
      return { ok: false, code: 'sagepack-bundle-invalid' }
    }
  }
  return { ok: true, payload: raw as unknown as SagepackPayload }
}

function manifestWithoutSignature(manifest: SagepackManifest): Record<string, unknown> {
  const unsigned: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(manifest)) {
    if (key !== 'signature') unsigned[key] = value
  }
  return unsigned
}

export function importSagepack(
  raw: unknown,
  options?: SagepackImportOptions,
): SagepackImportOutcome {
  if (!isRecord(raw)) return { ok: false, code: 'sagepack-bundle-invalid' }
  // Trust-root fields are forbidden at every nesting level, even under an injected test ring.
  if (findForbiddenTrustField(raw) !== null) {
    return { ok: false, code: 'sagepack-trust-field-forbidden' }
  }
  // A legacy top-level `signature` wrapper field is never a trust input; reject fail closed.
  if (Object.prototype.hasOwnProperty.call(raw, 'signature')) {
    return { ok: false, code: 'sagepack-signature-invalid' }
  }
  if (!isRecord(raw.manifest)) return { ok: false, code: 'sagepack-bundle-invalid' }
  const manifestValidation = validateManifest(raw.manifest)
  if (!manifestValidation.ok) return manifestValidation
  const manifest = manifestValidation.manifest
  if (typeof raw.payload !== 'string') return { ok: false, code: 'sagepack-bundle-invalid' }
  if (manifest.payload_encoding === 'binary_sagepack') {
    return { ok: false, code: 'sagepack-content-invalid' }
  }

  const trustInput = {
    keyId: manifest.signature.key_id,
    ...(options?.trustRing === undefined ? {} : { ring: options.trustRing }),
    ...(options?.now === undefined ? {} : { now: options.now }),
  }
  const trust = resolveSagepackTrustKey(trustInput)
  if (!trust.ok) return { ok: false, code: trust.code }

  let publicKey
  try {
    publicKey = createPublicKey(trust.key.public_key_pem)
  } catch {
    return { ok: false, code: 'sagepack-public-key-invalid' }
  }
  if (publicKey.asymmetricKeyType !== 'ed25519') {
    return { ok: false, code: 'sagepack-public-key-invalid' }
  }
  let signatureValid = false
  try {
    signatureValid = verify(
      null,
      Buffer.from(canonicalJson(manifestWithoutSignature(manifest)), 'utf8'),
      publicKey,
      Buffer.from(manifest.signature.signature_hex, 'hex'),
    )
  } catch {
    return { ok: false, code: 'sagepack-public-key-invalid' }
  }
  if (!signatureValid) return { ok: false, code: 'sagepack-signature-invalid' }
  // `canonical_json_sha256` is declared in the schema but its covered byte range is undefined
  // (manifest vs payload, with or without signature). Fail closed instead of guessing a digest scope.
  if (manifest.canonical_json_sha256 !== undefined) {
    return { ok: false, code: 'sagepack-canonical-digest-unverified' }
  }

  // Security-001: bind signed manifest identity to the requested slot, slug and canonical digest.
  if (options?.expectedArtifactKind !== undefined && manifest.artifact_kind !== options.expectedArtifactKind) {
    return { ok: false, code: 'sagepack-artifact-kind-mismatch' }
  }
  if (options?.expectedSlug !== undefined && manifest.bundle_id !== options.expectedSlug) {
    return { ok: false, code: 'sagepack-slug-mismatch' }
  }
  if (options?.expectedArtifactSha256 !== undefined) {
    const expectedSha = options.expectedArtifactSha256
    if (typeof expectedSha !== 'string' || !SHA256_HEX_RE.test(expectedSha)) {
      return { ok: false, code: 'sagepack-artifact-sha256-mismatch' }
    }
    let canonicalBundleSha: string | null = null
    try {
      canonicalBundleSha = sha256Hex(Buffer.from(canonicalJson(raw), 'utf8'))
    } catch {
      canonicalBundleSha = null
    }
    if (canonicalBundleSha !== expectedSha && manifest.bundle_sha256 !== expectedSha) {
      return { ok: false, code: 'sagepack-artifact-sha256-mismatch' }
    }
  }

  const payloadBytes = decodeStrictBase64(raw.payload)
  if (payloadBytes === null) return { ok: false, code: 'sagepack-content-invalid' }
  if (sha256Hex(payloadBytes) !== manifest.bundle_sha256) {
    return { ok: false, code: 'sagepack-bundle-digest-mismatch' }
  }
  let parsedPayload: unknown
  try {
    parsedPayload = JSON.parse(payloadBytes.toString('utf8'))
  } catch {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (!isRecord(parsedPayload)) return { ok: false, code: 'sagepack-bundle-invalid' }
  if (findForbiddenTrustField(parsedPayload) !== null) {
    return { ok: false, code: 'sagepack-trust-field-forbidden' }
  }
  const payloadValidation = validatePayload(parsedPayload)
  if (!payloadValidation.ok) return payloadValidation
  if (!payloadBytes.equals(Buffer.from(canonicalJson(parsedPayload), 'utf8'))) {
    return { ok: false, code: 'sagepack-payload-noncanonical' }
  }
  const payload = payloadValidation.payload

  const payloadFilesByPath = new Map<string, SagepackPayloadFile>()
  for (const payloadFile of payload.files) {
    if (!safeRelativePath(payloadFile.path)) return { ok: false, code: 'sagepack-path-invalid' }
    if (payloadFilesByPath.has(payloadFile.path)) return { ok: false, code: 'sagepack-path-duplicate' }
    payloadFilesByPath.set(payloadFile.path, payloadFile)
  }
  if (payloadFilesByPath.size !== manifest.files.length) {
    return { ok: false, code: 'sagepack-content-invalid' }
  }

  const files: { readonly path: string; readonly bytes: Uint8Array }[] = []
  for (const manifestFile of manifest.files) {
    const payloadFile = payloadFilesByPath.get(manifestFile.path)
    if (payloadFile === undefined) return { ok: false, code: 'sagepack-content-invalid' }
    const bytes = decodeStrictBase64(payloadFile.contentBase64)
    if (bytes === null) return { ok: false, code: 'sagepack-content-invalid' }
    if (
      bytes.byteLength !== manifestFile.size_bytes
      || payloadFile.bytes !== manifestFile.size_bytes
      || bytes.byteLength > MAX_FILE_BYTES
    ) {
      return { ok: false, code: 'sagepack-content-invalid' }
    }
    const digest = sha256Hex(bytes)
    if (digest !== manifestFile.sha256 || payloadFile.sha256 !== manifestFile.sha256) {
      return { ok: false, code: 'sagepack-digest-mismatch' }
    }
    files.push({ path: manifestFile.path, bytes })
  }

  const verification: BundleVerificationResult = {
    bundle_id: manifest.bundle_id,
    verified: true,
    key_id: manifest.signature.key_id,
    key_ring_source: 'host_compiled_official_public_key_ring',
  }
  const metadata: SagepackMetadata = {
    schema: SAGEPACK_SCHEMA,
    exportedAt: payload.exportedAt,
    expert: {
      id: payload.expert.id,
      name: payload.expert.name,
      role: payload.expert.role,
    },
    toolsets: [...payload.toolsets],
  }
  return { ok: true, manifest, signatureValid: true, files, verification, metadata }
}
