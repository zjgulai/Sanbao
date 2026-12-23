/**
 * SAGE-W5-03: `.sagepack` — Ed25519/SHA-256 signed expert workbench bundle.
 *
 * The bundle carries an expert profile, its bound SOP lines, MCP toolsets, approval policy and
 * formula-preserving sheet templates. Two physical invariants are enforced at export time:
 *   - no secret material (PEM private keys, cookies, bearer/api tokens) and no absolute/home
 *     paths survive into the manifest or any text field — they are stripped, never shipped;
 *   - every file is content-addressed (sha256 + byte length) and its relative path is validated on
 *     both export and import, so a tampered archive or a `../` path is refused.
 *
 * Signing uses Ed25519 over a canonical (key-sorted) JSON serialisation of the manifest. The
 * bundle names no private key; import verifies the signature against the compiled-in official
 * Ed25519 trust ring (or an explicit test-injected ring), never against a key supplied by the
 * bundle or remote payload.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto'
import { sha256Hex } from '../../profile/digest.js'
import {
  getActiveSagepackTrustRing,
  resolveSagepackTrustKey,
  type SagepackTrustKey,
} from './sagepack-trust-ring.js'

export const SAGEPACK_SCHEMA = 'sage.sagepack.v1'
const MAX_FILES = 64
const MAX_FILE_BYTES = 5 * 1024 * 1024

export interface SagepackFile {
  readonly path: string
  readonly bytes: number
  readonly sha256: string
  readonly contentBase64: string
}

export interface SagepackManifest {
  readonly schema: typeof SAGEPACK_SCHEMA
  readonly exportedAt: string
  readonly expert: { readonly id: string; readonly name: string; readonly role: string }
  readonly sop: readonly string[]
  readonly toolsets: readonly string[]
  readonly approvalPolicy: { readonly mode: 'ask-every-write' | 'scoped'; readonly scopes: readonly string[] }
  readonly files: readonly SagepackFile[]
}

export interface SagepackBundle {
  readonly manifest: SagepackManifest
  readonly kid?: string
  readonly publicKeyPem: string
  readonly signature: string
}

export interface SagepackExportInput {
  readonly exportedAt: string
  readonly expert: { readonly id: string; readonly name: string; readonly role: string }
  readonly sop: readonly string[]
  readonly toolsets: readonly string[]
  readonly approvalPolicy: { readonly mode: 'ask-every-write' | 'scoped'; readonly scopes: readonly string[] }
  readonly files: readonly { readonly path: string; readonly content: string | Uint8Array }[]
}

export type SagepackExportOutcome =
  | { readonly ok: true; readonly bundle: SagepackBundle; readonly stripped: readonly string[] }
  | { readonly ok: false; readonly code: string }

export type SagepackImportOutcome =
  | { readonly ok: true; readonly manifest: SagepackManifest; readonly signatureValid: boolean; readonly files: readonly { readonly path: string; readonly bytes: Uint8Array }[] }
  | { readonly ok: false; readonly code: string }

const ABSOLUTE_PATH_RE = /^(?:\/|[A-Za-z]:[\\/]|\\\\)/u
const PRIVATE_KEY_RE = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/gu
const HOME_PATH_RE = /(?:\/Users\/[^/\s"']+|\/home\/[^/\s"']+|[A-Za-z]:\\Users\\[^\\\s"']+)/gu
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gu
const API_TOKEN_RE = /\b(?:sk|pk|ghp|gho|ghs|xox[abp])[-_][A-Za-z0-9_-]{10,}\b/gu
const COOKIE_LINE_RE = /\b(?:cookie|set-cookie)\s*[:=]\s*[^\n;]+/giu
const PASSWORD_LINE_RE = /\b(?:password|passwd|api[_-]?key|secret)\s*[:=]\s*[^\s,;]+/giu

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  const row = value as Record<string, unknown>
  return `{${Object.keys(row).sort().map((key) => `${JSON.stringify(key)}:${canonical(row[key])}`).join(',')}}`
}

function safeRelativePath(path: string): boolean {
  if (path === '' || path.length > 256 || ABSOLUTE_PATH_RE.test(path)) return false
  if (path.includes('\\') || path.includes('\u0000')) return false
  const segments = path.split('/')
  return segments.every((segment) => segment !== '' && segment !== '.' && segment !== '..' && segment.length <= 80)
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

export function exportSagepack(input: SagepackExportInput, options?: { readonly privateKeyPem?: string; readonly kid?: string }): SagepackExportOutcome {
  if (input.files.length > MAX_FILES) return { ok: false, code: 'sagepack-too-many-files' }
  const stripped: string[] = []
  const expert = {
    id: stripSagepackSensitiveText(input.expert.id, stripped),
    name: stripSagepackSensitiveText(input.expert.name, stripped),
    role: stripSagepackSensitiveText(input.expert.role, stripped),
  }
  const files: SagepackFile[] = []
  const seen = new Set<string>()
  for (const file of input.files) {
    if (!safeRelativePath(file.path)) return { ok: false, code: 'sagepack-path-invalid' }
    if (seen.has(file.path)) return { ok: false, code: 'sagepack-path-duplicate' }
    seen.add(file.path)
    const rawBytes = typeof file.content === 'string' ? Buffer.from(file.content, 'utf8') : Buffer.from(file.content)
    if (rawBytes.byteLength > MAX_FILE_BYTES) return { ok: false, code: 'sagepack-file-too-large' }
    // Sheet templates and text payloads leave the device scrubbed: secrets are dropped before
    // they are hashed, so the digest protects the stripped bytes that actually ship.
    const bytes = typeof file.content === 'string'
      ? Buffer.from(stripSagepackSensitiveText(file.content, stripped), 'utf8')
      : rawBytes
    files.push({ path: file.path, bytes: bytes.byteLength, sha256: sha256Hex(bytes), contentBase64: bytes.toString('base64') })
  }
  const manifest: SagepackManifest = {
    schema: SAGEPACK_SCHEMA,
    exportedAt: input.exportedAt,
    expert,
    sop: input.sop.map((line) => stripSagepackSensitiveText(line, stripped)),
    toolsets: input.toolsets.map((line) => stripSagepackSensitiveText(line, stripped)),
    approvalPolicy: {
      mode: input.approvalPolicy.mode,
      scopes: input.approvalPolicy.scopes.map((line) => stripSagepackSensitiveText(line, stripped)),
    },
    files,
  }
  let key
  try {
    key = options?.privateKeyPem === undefined ? generateKeyPairSync('ed25519').privateKey : createPrivateKey(options.privateKeyPem)
  } catch {
    return { ok: false, code: 'sagepack-signing-key-invalid' }
  }
  if (key.asymmetricKeyType !== 'ed25519') return { ok: false, code: 'sagepack-signing-key-invalid' }
  const kid = options?.kid === undefined ? undefined : options.kid.trim()
  if (options?.kid !== undefined && (kid === '' || kid === undefined)) {
    return { ok: false, code: 'sagepack-signing-key-invalid' }
  }
  const publicKeyPem = createPublicKey(key).export({ type: 'spki', format: 'pem' }).toString()
  const signature = sign(null, Buffer.from(canonical(manifest), 'utf8'), key).toString('base64')
  return {
    ok: true,
    bundle: { manifest, ...(kid === undefined ? {} : { kid }), publicKeyPem, signature },
    stripped,
  }
}

function isFile(value: unknown): value is SagepackFile {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  return typeof row.path === 'string' && typeof row.bytes === 'number'
    && typeof row.sha256 === 'string' && /^[a-f0-9]{64}$/u.test(row.sha256)
    && typeof row.contentBase64 === 'string'
}

export function importSagepack(
  raw: unknown,
  options?: { readonly trustRing?: readonly SagepackTrustKey[] },
): SagepackImportOutcome {
  if (typeof raw !== 'object' || raw === null) return { ok: false, code: 'sagepack-bundle-invalid' }
  const bundle = raw as Record<string, unknown>
  if (typeof bundle.publicKeyPem !== 'string' || typeof bundle.signature !== 'string' || typeof bundle.manifest !== 'object' || bundle.manifest === null) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  if (bundle.kid !== undefined && (typeof bundle.kid !== 'string' || bundle.kid.trim() === '')) {
    return { ok: false, code: 'sagepack-bundle-invalid' }
  }
  const manifest = bundle.manifest as Record<string, unknown>
  if (manifest.schema !== SAGEPACK_SCHEMA) return { ok: false, code: 'sagepack-schema-unsupported' }
  if (!Array.isArray(manifest.files) || manifest.files.length > MAX_FILES) return { ok: false, code: 'sagepack-bundle-invalid' }
  if (!manifest.files.every(isFile)) return { ok: false, code: 'sagepack-bundle-invalid' }
  // Trust anchor is ALWAYS the compiled-in ring (or an explicit test injection); a bundle's
  // own publicKeyPem / remote pinnedPublicKeyPem can never self-authorize.
  const trust = resolveSagepackTrustKey({
    kid: bundle.kid,
    publicKeyPem: bundle.publicKeyPem,
    ring: options?.trustRing ?? getActiveSagepackTrustRing(),
  })
  if (!trust.ok) return { ok: false, code: trust.code }
  let signatureValid = false
  try {
    const key = createPublicKey(trust.key.publicKeyPem)
    if (key.asymmetricKeyType !== 'ed25519') return { ok: false, code: 'sagepack-public-key-invalid' }
    signatureValid = verify(null, Buffer.from(canonical(manifest), 'utf8'), key, Buffer.from(bundle.signature, 'base64'))
  } catch {
    return { ok: false, code: 'sagepack-public-key-invalid' }
  }
  if (!signatureValid) return { ok: false, code: 'sagepack-signature-invalid' }

  const seen = new Set<string>()
  const files: { readonly path: string; readonly bytes: Uint8Array }[] = []
  for (const file of manifest.files as SagepackFile[]) {
    if (!safeRelativePath(file.path)) return { ok: false, code: 'sagepack-path-invalid' }
    if (seen.has(file.path)) return { ok: false, code: 'sagepack-path-duplicate' }
    seen.add(file.path)
    if (!/^[A-Za-z0-9+/]*={0,2}$/u.test(file.contentBase64)) return { ok: false, code: 'sagepack-content-invalid' }
    const bytes = Buffer.from(file.contentBase64, 'base64')
    if (bytes.byteLength !== file.bytes || bytes.byteLength > MAX_FILE_BYTES) return { ok: false, code: 'sagepack-content-invalid' }
    if (sha256Hex(bytes) !== file.sha256) return { ok: false, code: 'sagepack-digest-mismatch' }
    files.push({ path: file.path, bytes })
  }
  return { ok: true, manifest: manifest as unknown as SagepackManifest, signatureValid: true, files }
}
