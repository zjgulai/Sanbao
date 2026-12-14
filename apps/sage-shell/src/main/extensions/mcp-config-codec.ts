/**
 * MKB-01: Lossless MCP JSON import/export codec, `${credential:MCP_*}` secret redaction,
 * and fail-closed `additionalWritableRoots` Seatbelt directory validator.
 */
import type { McpEditableConfig, McpEditableHeaderEntry, McpProbeResultView } from '../../appservice/contracts.js'
import { isRecord } from '../../base/record.js'
import { safeJsonParse } from '../../base/safe-json.js'
import { isSensitiveEnvKeyName, looksLikeHighEntropySecret } from './secret-scrubber.js'
import { validateSeatbeltExtraRoot } from '../../profile/sage-seatbelt.js'
import { MCP_CREDENTIAL_NAME } from '../../protocol.js'
import type { McpConnectorMetadataEntry } from './mcp-metadata-store.js'

export { MCP_CREDENTIAL_NAME }
export const MCP_MAX_WRITABLE_ROOTS = 4

const SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/u
const SENSITIVE_HEADER_RE = /authorization|api[-_]?key|token|secret|cookie/iu
const CREDENTIAL_REF_TOKEN_RE = /\$\{credential:(MCP_[A-Z0-9_]{2,60})\}/gu
const CREDENTIAL_REF_EXACT_RE = /^((?:Bearer\s+)?)\$\{credential:(MCP_[A-Z0-9_]{2,60})\}$/u
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/u
const HEADER_NAME_RE = /^[A-Za-z0-9-]{1,64}$/u
const MAX_FIELD_LEN = 512

export interface McpHeaderDraft {
  readonly headerName: string
  readonly suggestedCredentialRef: string | null
  readonly hasPlaintextValue: boolean
  readonly isSensitive: boolean
}

export interface McpParsedServerDraft {
  readonly serverName: string
  readonly transport: 'stdio' | 'streamable-http'
  readonly command?: string
  readonly args?: readonly string[]
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string>>
  readonly url?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly headerDrafts: readonly McpHeaderDraft[]
  readonly credentialRefs: readonly string[]
}

export type McpJsonParseResult =
  | { readonly ok: true; readonly servers: readonly McpParsedServerDraft[] }
  | { readonly ok: false; readonly code: string; readonly serverName?: string }

export interface NormalizedHttpHeaders {
  readonly sanitizedHeaders: Readonly<Record<string, string>>
  readonly credentialWrites: Readonly<Record<string, string>>
  readonly credentialRefs: readonly string[]
}

export type WritableRootsValidationResult =
  | { readonly ok: true; readonly roots: readonly string[] }
  | {
    readonly ok: false
    readonly code:
      | 'mcp-writable-roots-limit-exceeded'
      | 'mcp-writable-root-forbidden'
      | 'mcp-writable-root-invalid'
      | 'mcp-writable-root-symlink'
    readonly path?: string
  }

function normalizeServerToken(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/gu, '_')
    .replace(/^_+|_+$/gu, '') || 'SERVER'
}

function suggestCredentialRef(serverName: string, headerName: string): string {
  const srv = normalizeServerToken(serverName)
  const cleanHeader = headerName.trim().toLowerCase()
  const suffix = cleanHeader === 'authorization'
    ? 'AUTH'
    : cleanHeader === 'x-api-key' || cleanHeader === 'api-key'
      ? 'API_KEY'
      : normalizeServerToken(headerName)
  const combined = `MCP_${srv}_${suffix}`.slice(0, 64)
  return MCP_CREDENTIAL_NAME.test(combined) ? combined : `MCP_${srv.slice(0, 48)}_KEY`
}

export function isSensitiveHeaderName(headerName: string): boolean {
  return SENSITIVE_HEADER_RE.test(headerName.trim())
}

export function isCredentialRefHeaderValue(value: string): boolean {
  return CREDENTIAL_REF_EXACT_RE.test(value.trim())
}

export function extractCredentialRefs(config: {
  readonly headers?: Readonly<Record<string, string>>
  readonly env?: Readonly<Record<string, string>>
}): readonly string[] {
  const found = new Set<string>()
  const scanMap = (record: Readonly<Record<string, string>> | undefined): void => {
    if (record === undefined) return
    for (const val of Object.values(record)) {
      if (typeof val !== 'string') continue
      for (const match of val.matchAll(CREDENTIAL_REF_TOKEN_RE)) {
        if (typeof match[1] === 'string' && MCP_CREDENTIAL_NAME.test(match[1])) {
          found.add(match[1])
        }
      }
    }
  }
  scanMap(config.headers)
  scanMap(config.env)
  return [...found].sort((a, b) => a.localeCompare(b, 'en'))
}

export function normalizeHttpHeadersToRefs(
  serverName: string,
  headers: Readonly<Record<string, string>>,
): NormalizedHttpHeaders {
  const sanitizedHeaders: Record<string, string> = {}
  const credentialWrites: Record<string, string> = {}
  const refs = new Set<string>()

  for (const [rawKey, rawVal] of Object.entries(headers)) {
    const key = rawKey.trim()
    const val = rawVal.trim()
    if (key === '' || val === '') continue

    const exactMatch = CREDENTIAL_REF_EXACT_RE.exec(val)
    if (exactMatch !== null && exactMatch[2] !== undefined) {
      // BUG-5.4a: preserve 'Bearer ' prefix when re-saving a credential-referenced Authorization header.
      const prefix = exactMatch[1] !== undefined && exactMatch[1].length > 0 ? 'Bearer ' : ''
      sanitizedHeaders[key] = `${prefix}\${credential:${exactMatch[2]}}`
      refs.add(exactMatch[2])
      continue
    }

    if (isSensitiveHeaderName(key)) {
      const refName = suggestCredentialRef(serverName, key)
      sanitizedHeaders[key] = `\${credential:${refName}}`
      credentialWrites[refName] = val
      refs.add(refName)
      continue
    }

    sanitizedHeaders[key] = val
  }

  return {
    sanitizedHeaders,
    credentialWrites,
    credentialRefs: [...refs].sort((a, b) => a.localeCompare(b, 'en')),
  }
}

export function parseMcpServersJson(raw: string): McpJsonParseResult {
  const decoded = safeJsonParse(raw)
  if (!decoded.ok) return { ok: false, code: 'mcp-json-invalid' }
  const parsed = decoded.value
  if (!isRecord(parsed)) return { ok: false, code: 'mcp-json-invalid' }

  const serverMap = isRecord(parsed.mcpServers) ? parsed.mcpServers : parsed
  const entries = Object.entries(serverMap)
  if (entries.length === 0) return { ok: false, code: 'mcp-json-empty' }

  const servers: McpParsedServerDraft[] = []
  for (const [rawName, spec] of entries) {
    const serverName = rawName.trim()
    if (!SERVER_NAME_RE.test(serverName) || !isRecord(spec)) {
      return { ok: false, code: 'mcp-json-invalid-server', serverName }
    }
    const rawTransport = typeof spec.type === 'string'
      ? spec.type.trim().toLowerCase()
      : typeof spec.transport === 'string'
        ? spec.transport.trim().toLowerCase()
        : (typeof spec.command === 'string' ? 'stdio' : typeof spec.url === 'string' ? 'streamable-http' : '')

    if (rawTransport === 'sse') {
      return { ok: false, code: 'mcp-transport-sse-retired', serverName }
    }

    if (rawTransport === 'stdio') {
      const command = typeof spec.command === 'string' ? spec.command.trim() : ''
      if (command === '' || command.length > MAX_FIELD_LEN || command.includes('\u0000')) {
        return { ok: false, code: 'mcp-json-invalid-stdio', serverName }
      }
      const rawArgs = spec.args === undefined ? [] : spec.args
      if (!Array.isArray(rawArgs) || rawArgs.some((a) => typeof a !== 'string' || a.length > MAX_FIELD_LEN)) {
        return { ok: false, code: 'mcp-json-invalid-stdio', serverName }
      }
      const cwd = spec.cwd === undefined ? '' : typeof spec.cwd === 'string' ? spec.cwd.trim() : null
      if (cwd === null || (cwd !== '' && (!cwd.startsWith('/') || cwd.length > MAX_FIELD_LEN || cwd.includes('\u0000')))) {
        return { ok: false, code: 'mcp-json-invalid-cwd', serverName }
      }
      const rawEnv = spec.env === undefined ? {} : spec.env
      if (!isRecord(rawEnv)) return { ok: false, code: 'mcp-json-invalid-env', serverName }
      const envMap: Record<string, string> = {}
      for (const [k, v] of Object.entries(rawEnv)) {
        if (!ENV_KEY_RE.test(k) || typeof v !== 'string' || v.length > MAX_FIELD_LEN || v.includes('\u0000')) {
          return { ok: false, code: 'mcp-json-invalid-env', serverName }
        }
        envMap[k] = v
      }
      servers.push({
        serverName,
        transport: 'stdio',
        command,
        args: [...(rawArgs as string[])],
        cwd,
        env: envMap,
        headerDrafts: [],
        credentialRefs: extractCredentialRefs({ env: envMap }),
      })
      continue
    }

    if (rawTransport === 'streamable-http' || rawTransport === 'http') {
      const url = typeof spec.url === 'string' ? spec.url.trim() : ''
      if (!/^https?:\/\//u.test(url) || url.length > MAX_FIELD_LEN || url.includes('\u0000')) {
        return { ok: false, code: 'mcp-json-invalid-url', serverName }
      }
      const rawHeaders = spec.headers === undefined ? {} : spec.headers
      if (!isRecord(rawHeaders)) return { ok: false, code: 'mcp-json-invalid-headers', serverName }
      const headerMap: Record<string, string> = {}
      const headerDrafts: McpHeaderDraft[] = []
      for (const [k, v] of Object.entries(rawHeaders)) {
        const cleanKey = k.trim()
        if (!HEADER_NAME_RE.test(cleanKey) || typeof v !== 'string' || v.length > MAX_FIELD_LEN || v.includes('\u0000')) {
          return { ok: false, code: 'mcp-json-invalid-headers', serverName }
        }
        const trimmedVal = v.trim()
        headerMap[cleanKey] = trimmedVal
        const sensitive = isSensitiveHeaderName(cleanKey)
        const refAlready = isCredentialRefHeaderValue(trimmedVal)
        headerDrafts.push({
          headerName: cleanKey,
          suggestedCredentialRef: sensitive ? suggestCredentialRef(serverName, cleanKey) : null,
          hasPlaintextValue: sensitive && !refAlready && trimmedVal !== '',
          isSensitive: sensitive,
        })
      }
      servers.push({
        serverName,
        transport: 'streamable-http',
        url,
        headers: headerMap,
        headerDrafts,
        credentialRefs: extractCredentialRefs({ headers: headerMap }),
      })
      continue
    }

    return { ok: false, code: 'mcp-json-unsupported-transport', serverName }
  }

  return { ok: true, servers }
}

export function validateAdditionalWritableRoots(
  paths: readonly string[],
  sageRoot: string,
  homeDir: string,
): WritableRootsValidationResult {
  if (paths.length > MCP_MAX_WRITABLE_ROOTS) {
    return { ok: false, code: 'mcp-writable-roots-limit-exceeded' }
  }
  const deduped: string[] = []
  const seen = new Set<string>()
  for (const rawPath of paths) {
    const validated = validateSeatbeltExtraRoot(rawPath, { sageRoot, homeDir })
    if (!validated.ok) {
      return validated
    }
    if (!seen.has(validated.physical)) {
      seen.add(validated.physical)
      deduped.push(validated.physical)
    }
  }
  return { ok: true, roots: deduped }
}

export function redactHttpHeaderEntries(headers: Readonly<Record<string, string>>): readonly McpEditableHeaderEntry[] {
  return Object.entries(headers).map(([name, val]) => {
    const trimmed = val.trim()
    const match = /^\$\{credential:(MCP_[A-Z0-9_]{2,60})\}$/u.exec(trimmed)
    if (match !== null && match[1] !== undefined) {
      return { name, credentialRef: match[1], configured: true }
    }
    if (isSensitiveHeaderName(name) || isCredentialRefHeaderValue(trimmed)) {
      return { name, configured: trimmed !== '' }
    }
    return { name, value: val }
  })
}

export function buildMcpEditableConfig(
  config: Record<string, unknown>,
  meta: McpConnectorMetadataEntry | undefined,
): McpEditableConfig | undefined {
  if (meta?.stdio !== undefined) {
    return {
      transport: 'stdio',
      command: meta.stdio.command,
      args: [...meta.stdio.args],
      cwd: meta.stdio.cwd,
      envKeys: Object.keys(meta.stdio.env),
      additionalWritableRoots: [...meta.stdio.additionalWritableRoots],
    }
  }
  if (meta?.http !== undefined) {
    return {
      transport: 'streamable-http',
      url: meta.http.url,
      headerEntries: redactHttpHeaderEntries(meta.http.headers),
    }
  }
  if (config.transport === 'streamable-http' && typeof config.url === 'string') {
    const headers = isRecord(config.headers)
      ? Object.fromEntries(Object.entries(config.headers).filter(([, v]) => typeof v === 'string') as [string, string][])
      : {}
    return {
      transport: 'streamable-http',
      url: config.url,
      headerEntries: redactHttpHeaderEntries(headers),
    }
  }
  return undefined
}

/** Keep legacy credential template grammar while removing secret env values from the patch. */
export function normalizeStdioEnvToRefs(serverName: string, env: Readonly<Record<string, string>>) {
  const sanitizedEnv: Record<string, string> = {}
  const credentialWrites: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (value === '' || isCredentialRefHeaderValue(value) || (!isSensitiveEnvKeyName(key) && !looksLikeHighEntropySecret(value))) {
      sanitizedEnv[key] = value
      continue
    }
    const ref = suggestCredentialRef(serverName, `ENV_${key}`)
    sanitizedEnv[key] = `\${credential:${ref}}`
    credentialWrites[ref] = value
  }
  return { sanitizedEnv, credentialWrites }
}

export function collectMcpCredentialWrites(
  base: Readonly<Record<string, string>>,
  extra: Readonly<Record<string, string>> | undefined,
): { readonly ok: true; readonly writes: Record<string, string> } | { readonly ok: false; readonly code: string } {
  const merged: Record<string, string> = { ...base }
  if (extra === undefined) return { ok: true, writes: merged }
  const entries = Object.entries(extra)
  if (entries.length > 16) return { ok: false, code: 'mcp-credential-invalid' }
  for (const [key, val] of entries) {
    if (!MCP_CREDENTIAL_NAME.test(key)
      || typeof val !== 'string' || val.trim() !== val
      || val.length < 1 || val.length > 512
      || /[\u0000-\u001f\u007f]/u.test(val)) {
      return { ok: false, code: 'mcp-credential-invalid' }
    }
    merged[key] = val
  }
  return { ok: true, writes: merged }
}

export function buildMcpTransportConfig(request: {
  readonly serverName: string
  readonly transport: 'stdio' | 'streamable-http'
  readonly command?: string
  readonly args?: readonly string[]
  readonly env?: Record<string, string>
  readonly cwd?: string
  readonly url?: string
  readonly headers?: Record<string, string>
}): Record<string, unknown> | undefined {
  const cleanField = (val: unknown, max: number): string | null =>
    typeof val === 'string' && val !== '' && val === val.trim()
      && val.length <= max && !val.includes('\u0000')
      ? val : null
  const serverName = cleanField(request.serverName, 32)
  if (serverName === null || !SERVER_NAME_RE.test(serverName)) return undefined
  if (request.transport === 'stdio') {
    const command = cleanField(request.command, MAX_FIELD_LEN)
    if (command === null) return undefined
    const args = request.args === undefined ? [] : request.args
    if (!Array.isArray(args) || args.length > 64 || !args.every((arg) => typeof arg === 'string' && arg.length <= MAX_FIELD_LEN)) return undefined
    const env = request.env ?? {}
    if (Object.keys(env).length > 32 || !Object.entries(env).every(([k, v]) => ENV_KEY_RE.test(k) && typeof v === 'string' && v.length <= MAX_FIELD_LEN)) return undefined
    const cwd = request.cwd === undefined || request.cwd === '' ? '' : request.cwd
    if (cwd !== '' && (typeof cwd !== 'string' || !cwd.startsWith('/') || cwd.length > MAX_FIELD_LEN || cwd.includes('\u0000'))) return undefined
    return { transport: 'stdio', serverName, command, args, env, cwd }
  }
  if (request.transport === 'streamable-http') {
    const url = cleanField(request.url, MAX_FIELD_LEN)
    if (url === null || !/^https?:\/\//u.test(url)) return undefined
    const headers = request.headers ?? {}
    if (Object.keys(headers).length > 32 || !Object.entries(headers).every(([k, v]) => HEADER_NAME_RE.test(k) && typeof v === 'string' && v.length <= MAX_FIELD_LEN)) return undefined
    return { transport: 'streamable-http', serverName, url, headers }
  }
  return undefined
}

export function isMcpProbeResultView(value: unknown): value is McpProbeResultView {
  if (!isRecord(value)) return false
  if (typeof value.ok !== 'boolean') return false
  if (typeof value.durationMs !== 'number' || !Number.isFinite(value.durationMs)) return false
  if (value.ok) {
    return value.toolNames === undefined
      || (Array.isArray(value.toolNames) && value.toolNames.every((n) => typeof n === 'string'))
  }
  return (value.stage === undefined || value.stage === 'connect' || value.stage === 'list')
    && (value.message === undefined || typeof value.message === 'string')
}
