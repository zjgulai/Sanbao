/**
 * Auto-scrubber (`SecretScrubber`) for MCP-HOST-01 & SAGE-W1-02 (`ADR-0666`):
 * - Strips or rejects URL query secrets (`?token=`, `access_token`, `api_key`, `secret`, etc.)
 *   before anything is persisted to disk or sent over the wire.
 * - Rejects `stdio` `args` carrying secret flags/literals (`ERR_ARGV_SECRET_FORBIDDEN`),
 *   dangerous runtime hijack `env` keys (`ERR_DANGEROUS_ENV_FORBIDDEN`), and sensitive `cwd`
 *   directories (`ERR_SENSITIVE_CWD_FORBIDDEN`).
 * - Detects plaintext secrets in `headers` and `env`, moves them into main-owned `safeStorage`,
 *   and rewrites config fields in-place to `{{secret:mcp_<productSlug>_<key>}}`.
 * - Drops `undefined` / `null` env keys cleanly so they never become `"undefined"` strings.
 * - Produces zero-plaintext, zero-last-4-char-mask sanitized views for renderer IPC.
 */
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'

import {
  SECRET_PLACEHOLDER_EXACT_RE,
  SECRET_REF_ID_RE,
  extractSecretPlaceholders,
  normalizeProductSlug,
  type SanitizedConnectorView,
  type SanitizedSecretEntry,
  type UniversalConnectorRecord,
} from '../../base/mcp-universal-contract.js'
import { createRedactingRingLogger } from '../../base/redacting-ring-logger.js'
import { isUnderRoot } from '../../profile/root-identity.js'
import type { ConnectorSecretVault } from './connector-secret-vault.js'

const QUERY_SECRET_KEYS = new Set([
  'token',
  'access_token',
  'api_key',
  'apikey',
  'secret',
  'client_secret',
  'auth',
  'auth_token',
  'password',
  'sig',
  'signature',
  'key',
])

const SENSITIVE_HEADER_KEY_RE = /^(?:authorization|x-mcp-token|x-api-key|api[-_]?key|cookie|proxy-authorization)$/iu
const SENSITIVE_ENV_KEY_RE = /(?:^|_)(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)$/iu
const BEARER_PREFIX_RE = /^Bearer\s+(\S+)$/iu
const KNOWN_SECRET_PREFIX_RE =
  /^(?:sge_|sk-[A-Za-z0-9_-]{6,}|mn_(?:live|test)_[A-Za-z0-9_-]{4,}|ghp_[A-Za-z0-9]{8,}|xox[baprs]-[A-Za-z0-9-]{8,}|enc:v1:[A-Za-z0-9+/=_.:-]+)/u

const DANGEROUS_USER_ENV_KEY_RE =
  /^(?:NODE_OPTIONS|ELECTRON_RUN_AS_NODE|PYTHONPATH|LD_PRELOAD|LD_LIBRARY_PATH|DYLD_[A-Z0-9_]*)$/iu

const ARGV_SECRET_FLAG_INLINE_RE =
  /^--?(?:token|access[-_]?token|api[-_]?key|apikey|secret|client[-_]?secret|password|passwd|auth[-_]?token)=/iu
const ARGV_SECRET_FLAG_STANDALONE_RE =
  /^--?(?:token|access[-_]?token|api[-_]?key|apikey|secret|client[-_]?secret|password|passwd|auth[-_]?token)$/iu
const ARGV_SECRET_LITERAL_RE =
  /(?:\bBearer\s+\S+|\bsk-[A-Za-z0-9_-]{6,}|\bsge_[A-Za-z0-9_-]{3,}|\bmn_(?:live|test)_[A-Za-z0-9_-]{3,}|\bghp_[A-Za-z0-9]{8,}|\benc:v1:[A-Za-z0-9+/=_.:-]+|[?&](?:token|access_token|api_key|apikey|secret|password)=)/iu

export type UrlQuerySecretMode = 'strip-to-header' | 'reject'

export type UrlScrubOutcome =
  | {
    readonly ok: true
    readonly cleanedUrl: string
    readonly strippedParams: readonly string[]
    readonly migratedAuthHeader?: string
    readonly migratedRefs: readonly string[]
  }
  | {
    readonly ok: false
    readonly code: 'mcp-url-invalid' | 'mcp-url-query-secret-forbidden' | 'safe-storage-unavailable' | 'persistence-unavailable'
    readonly params?: readonly string[]
  }

export type ConnectorScrubErrorCode =
  | 'mcp-url-invalid'
  | 'mcp-url-query-secret-forbidden'
  | 'safe-storage-unavailable'
  | 'invalid-secret-ref'
  | 'invalid-secret-value'
  | 'persistence-unavailable'
  | 'ERR_ARGV_SECRET_FORBIDDEN'
  | 'ERR_DANGEROUS_ENV_FORBIDDEN'
  | 'ERR_SENSITIVE_CWD_FORBIDDEN'

export type ConnectorScrubOutcome =
  | {
    readonly ok: true
    readonly url?: string
    readonly headers: Readonly<Record<string, string>>
    readonly env: Readonly<Record<string, string>>
    readonly scrubbedRefs: readonly string[]
    readonly strippedQueryParams: readonly string[]
  }
  | {
    readonly ok: false
    readonly code: ConnectorScrubErrorCode
  }

function normalizeRefSegment(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '')
    .replace(/_+/gu, '_')
  return cleaned === '' ? 'key' : cleaned
}

export function buildConnectorSecretRefId(productSlug: string, keyName: string): string {
  const safeSlug = normalizeProductSlug(productSlug)
  const safeKey = normalizeRefSegment(keyName)
  const combined = `mcp_${safeSlug}_${safeKey}`.slice(0, 80).replace(/_+$/gu, '')
  return SECRET_REF_ID_RE.test(combined) ? combined : `mcp_${safeSlug}_secret`
}

function shannonEntropy(value: string): number {
  if (value.length === 0) return 0
  const counts = new Map<string, number>()
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1)
  }
  let entropy = 0
  for (const count of counts.values()) {
    const p = count / value.length
    entropy -= p * Math.log2(p)
  }
  return entropy
}

export function looksLikeHighEntropySecret(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed === '' || SECRET_PLACEHOLDER_EXACT_RE.test(trimmed)) return false
  if (BEARER_PREFIX_RE.test(trimmed) || KNOWN_SECRET_PREFIX_RE.test(trimmed)) return true
  if (trimmed.length >= 24 && !/\s/u.test(trimmed) && !trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return shannonEntropy(trimmed) >= 3.6
  }
  return false
}

export function isSensitiveHeaderKeyName(name: string): boolean {
  const lower = name.trim().toLowerCase()
  return SENSITIVE_HEADER_KEY_RE.test(lower) || lower.includes('token') || lower.includes('secret') || lower.includes('api-key') || lower.includes('apikey')
}

export function isSensitiveEnvKeyName(name: string): boolean {
  return SENSITIVE_ENV_KEY_RE.test(name.trim())
}

export function isDangerousUserEnvKeyName(name: string): boolean {
  return DANGEROUS_USER_ENV_KEY_RE.test(name.trim())
}

export function hasSecretInArgv(args: readonly string[]): boolean {
  for (const rawArg of args) {
    if (typeof rawArg !== 'string') continue
    const trimmed = rawArg.trim()
    if (trimmed === '') continue
    if (
      ARGV_SECRET_FLAG_INLINE_RE.test(trimmed)
      || ARGV_SECRET_FLAG_STANDALONE_RE.test(trimmed)
      || ARGV_SECRET_LITERAL_RE.test(trimmed)
    ) {
      return true
    }
  }
  return false
}

function canonicalWithAncestors(target: string): string {
  const pending: string[] = []
  let current = resolve(target)
  for (;;) {
    try {
      const canonical = realpathSync.native(current)
      return pending.length === 0 ? canonical : resolve(canonical, ...[...pending].reverse())
    } catch {
      const parent = dirname(current)
      if (parent === current) return resolve(target)
      pending.push(current.slice(parent.length + sep.length))
      current = parent
    }
  }
}

export function isSensitiveConnectorCwd(
  rawCwd: string,
  options: { readonly homeDir?: string; readonly protectedRoots?: readonly string[] } = {},
): boolean {
  const trimmed = rawCwd.trim()
  if (trimmed === '') return false
  if (trimmed.includes('\u0000')) return true

  const home = options.homeDir ?? homedir()
  const expanded = trimmed === '~'
    ? home
    : trimmed.startsWith('~/') || trimmed.startsWith('~\\')
      ? join(home, trimmed.slice(2))
      : trimmed
  if (!isAbsolute(expanded)) return false

  const canonicalCwd = canonicalWithAncestors(expanded)
  const canonicalHome = canonicalWithAncestors(home)

  const forbiddenCandidates = [
    join(canonicalHome, '.ssh'),
    join(canonicalHome, 'Library', 'Keychains'),
    join(canonicalHome, '.gnupg'),
    join(canonicalHome, '.aws'),
    join(canonicalHome, '.kube'),
    '/etc',
    '/private/etc',
    '/System',
    '/private/var/db',
    ...(options.protectedRoots ?? []),
  ]

  for (const forbidden of forbiddenCandidates) {
    if (typeof forbidden !== 'string' || forbidden.trim() === '') continue
    const canonicalForbidden = canonicalWithAncestors(forbidden)
    if (isUnderRoot(canonicalCwd, canonicalForbidden)) {
      return true
    }
  }
  return false
}

export function validateConnectorProcessInput(input: {
  readonly args?: readonly string[]
  readonly env?: Readonly<Record<string, string | undefined | null>>
  readonly cwd?: string
  readonly homeDir?: string
  readonly protectedRoots?: readonly string[]
}): ConnectorScrubErrorCode | null {
  if (input.args !== undefined && hasSecretInArgv(input.args)) return 'ERR_ARGV_SECRET_FORBIDDEN'
  if (input.cwd !== undefined && isSensitiveConnectorCwd(input.cwd, {
    ...(input.homeDir === undefined ? {} : { homeDir: input.homeDir }),
    ...(input.protectedRoots === undefined ? {} : { protectedRoots: input.protectedRoots }),
  })) return 'ERR_SENSITIVE_CWD_FORBIDDEN'
  if (Object.entries(input.env ?? {}).some(([key, value]) => value != null && isDangerousUserEnvKeyName(key))) {
    return 'ERR_DANGEROUS_ENV_FORBIDDEN'
  }
  return null
}

/** Persisted legacy URLs must not carry credentials; callers use header credential references. */
export function validateConnectorUrl(rawUrl: string): ConnectorScrubErrorCode | null {
  try {
    const url = new URL(rawUrl)
    if (!['http:', 'https:'].includes(url.protocol) || url.username !== '' || url.password !== '') return 'mcp-url-invalid'
    if ([...url.searchParams.keys()].some(key => QUERY_SECRET_KEYS.has(key.toLowerCase()))) return 'mcp-url-query-secret-forbidden'
    return null
  } catch {
    return 'mcp-url-invalid'
  }
}

export function scrubUrlQuerySecrets(
  rawUrl: string,
  productSlug: string,
  vault: ConnectorSecretVault,
  options?: { readonly mode?: UrlQuerySecretMode },
): UrlScrubOutcome {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    return { ok: false, code: 'mcp-url-invalid' }
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, code: 'mcp-url-invalid' }
  }

  const secretKeysToStrip: { readonly key: string; readonly value: string }[] = []
  for (const [key, value] of parsed.searchParams.entries()) {
    if (QUERY_SECRET_KEYS.has(key.trim().toLowerCase())) {
      secretKeysToStrip.push({ key, value })
    }
  }

  if (secretKeysToStrip.length === 0) {
    return {
      ok: true,
      cleanedUrl: parsed.toString(),
      strippedParams: [],
      migratedRefs: [],
    }
  }

  if (options?.mode === 'reject') {
    return {
      ok: false,
      code: 'mcp-url-query-secret-forbidden',
      params: secretKeysToStrip.map((entry) => entry.key),
    }
  }

  const strippedParams: string[] = []
  const migratedRefs: string[] = []
  let firstRefId: string | undefined

  for (const entry of secretKeysToStrip) {
    parsed.searchParams.delete(entry.key)
    strippedParams.push(entry.key)
    const trimmedVal = entry.value.trim()
    if (trimmedVal === '') continue
    const refId = buildConnectorSecretRefId(productSlug, `query_${entry.key}`)
    const stored = vault.setSecret(refId, trimmedVal)
    if (!stored.ok) {
      return { ok: false, code: stored.code === 'invalid-secret-ref' || stored.code === 'invalid-secret-value' ? 'persistence-unavailable' : stored.code }
    }
    migratedRefs.push(refId)
    firstRefId ??= refId
  }

  return {
    ok: true,
    cleanedUrl: parsed.toString(),
    strippedParams,
    ...(firstRefId === undefined ? {} : { migratedAuthHeader: `Bearer {{secret:${firstRefId}}}` }),
    migratedRefs,
  }
}

export function scrubConnectorSecrets(
  input: {
    readonly productSlug: string
    readonly url?: string
    readonly headers?: Readonly<Record<string, string | undefined | null>>
    readonly env?: Readonly<Record<string, string | undefined | null>>
    readonly args?: readonly string[]
    readonly cwd?: string
    readonly homeDir?: string
    readonly protectedRoots?: readonly string[]
    readonly querySecretMode?: UrlQuerySecretMode
  },
  vault: ConnectorSecretVault,
): ConnectorScrubOutcome {
  const inputFailure = validateConnectorProcessInput(input)
  if (inputFailure !== null) return { ok: false, code: inputFailure }

  const scrubbedRefs = new Set<string>()
  let cleanedUrl: string | undefined = input.url
  let strippedQueryParams: readonly string[] = []
  let migratedAuthHeader: string | undefined

  if (input.url !== undefined && input.url.trim() !== '') {
    const urlOutcome = scrubUrlQuerySecrets(input.url, input.productSlug, vault, {
      ...(input.querySecretMode === undefined ? {} : { mode: input.querySecretMode }),
    })
    if (!urlOutcome.ok) return urlOutcome
    cleanedUrl = urlOutcome.cleanedUrl
    strippedQueryParams = urlOutcome.strippedParams
    migratedAuthHeader = urlOutcome.migratedAuthHeader
    for (const refId of urlOutcome.migratedRefs) scrubbedRefs.add(refId)
  }

  const sanitizedHeaders: Record<string, string> = {}
  if (input.headers !== undefined) {
    for (const [rawKey, rawVal] of Object.entries(input.headers)) {
      if (rawVal === undefined || rawVal === null) continue
      const key = rawKey.trim()
      if (key === '') continue
      const val = String(rawVal).trim()
      if (val === '') continue

      const existingPlaceholder = SECRET_PLACEHOLDER_EXACT_RE.exec(val)
      if (existingPlaceholder !== null && existingPlaceholder[2] !== undefined) {
        const prefix = existingPlaceholder[1] ?? ''
        const refId = existingPlaceholder[2]
        sanitizedHeaders[key] = `${prefix}{{secret:${refId}}}`
        scrubbedRefs.add(refId)
        continue
      }

      if (isSensitiveHeaderKeyName(key) || looksLikeHighEntropySecret(val)) {
        const bearerMatch = BEARER_PREFIX_RE.exec(val)
        const refId = buildConnectorSecretRefId(input.productSlug, key)
        const secretPlain = bearerMatch !== null && bearerMatch[1] !== undefined ? bearerMatch[1] : val
        const stored = vault.setSecret(refId, secretPlain)
        if (!stored.ok) return stored
        scrubbedRefs.add(refId)
        sanitizedHeaders[key] = bearerMatch !== null
          ? `Bearer {{secret:${refId}}}`
          : `{{secret:${refId}}}`
        continue
      }

      sanitizedHeaders[key] = val
    }
  }

  if (migratedAuthHeader !== undefined && !Object.keys(sanitizedHeaders).some((k) => k.toLowerCase() === 'authorization')) {
    sanitizedHeaders.Authorization = migratedAuthHeader
  }

  const sanitizedEnv: Record<string, string> = {}
  if (input.env !== undefined) {
    for (const [rawKey, rawVal] of Object.entries(input.env)) {
      if (rawVal === undefined || rawVal === null) continue
      const key = rawKey.trim()
      if (key === '') continue
      const val = String(rawVal)

      const existingPlaceholder = SECRET_PLACEHOLDER_EXACT_RE.exec(val.trim())
      if (existingPlaceholder !== null && existingPlaceholder[2] !== undefined) {
        const refId = existingPlaceholder[2]
        sanitizedEnv[key] = `{{secret:${refId}}}`
        scrubbedRefs.add(refId)
        continue
      }

      if (isSensitiveEnvKeyName(key) || looksLikeHighEntropySecret(val)) {
        if (val.trim() === '') continue
        const refId = buildConnectorSecretRefId(input.productSlug, `env_${key}`)
        const stored = vault.setSecret(refId, val)
        if (!stored.ok) return stored
        scrubbedRefs.add(refId)
        sanitizedEnv[key] = `{{secret:${refId}}}`
        continue
      }

      sanitizedEnv[key] = val
    }
  }

  return {
    ok: true,
    ...(cleanedUrl === undefined ? {} : { url: cleanedUrl }),
    headers: sanitizedHeaders,
    env: sanitizedEnv,
    scrubbedRefs: [...scrubbedRefs].sort((a, b) => a.localeCompare(b, 'en')),
    strippedQueryParams,
  }
}

export function projectConnectorForRenderer(
  record: UniversalConnectorRecord,
  vault: Pick<ConnectorSecretVault, 'hasSecret'>,
): SanitizedConnectorView {
  const nonSecretHeaders: Record<string, string> = {}
  const nonSecretEnvKeys: string[] = []
  const secretEntries: SanitizedSecretEntry[] = []

  if (record.headers !== undefined) {
    for (const [key, val] of Object.entries(record.headers)) {
      const refs = extractSecretPlaceholders(val)
      if (refs.length > 0) {
        for (const refId of refs) {
          secretEntries.push({
            key,
            location: 'header',
            secretRef: refId,
            configured: vault.hasSecret(refId),
          })
        }
      } else if (isSensitiveHeaderKeyName(key)) {
        secretEntries.push({
          key,
          location: 'header',
          secretRef: buildConnectorSecretRefId(record.sage.productSlug, key),
          configured: false,
        })
      } else {
        nonSecretHeaders[key] = val
      }
    }
  }

  if (record.env !== undefined) {
    for (const [key, val] of Object.entries(record.env)) {
      const refs = extractSecretPlaceholders(val)
      if (refs.length > 0) {
        for (const refId of refs) {
          secretEntries.push({
            key,
            location: 'env',
            secretRef: refId,
            configured: vault.hasSecret(refId),
          })
        }
      } else {
        nonSecretEnvKeys.push(key)
      }
    }
  }

  return {
    id: record.id,
    displayName: record.displayName,
    transport: record.transport,
    ...(record.url === undefined ? {} : { url: record.url }),
    ...(record.command === undefined ? {} : { command: record.command }),
    ...(record.args === undefined ? {} : { args: [...record.args] }),
    ...(record.cwd === undefined ? {} : { cwd: record.cwd }),
    nonSecretHeaders,
    nonSecretEnvKeys: nonSecretEnvKeys.sort((a, b) => a.localeCompare(b, 'en')),
    secretEntries,
    sage: record.sage,
    updatedAt: record.updatedAt,
  }
}

export function scrubSecretsFromText(text: string, knownSecrets: readonly string[] = []): string {
  return createRedactingRingLogger({ capacity: 1, knownSecrets }).append(text)
}
