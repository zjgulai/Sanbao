/**
 * MKB-01 / §2.2: Unwrapped MCP connector metadata store (`extensions/mcp-metadata.json`).
 *
 * Stores original `cwd`, `env`, `additionalWritableRoots`, HTTP `url`, and redacted `${credential:MCP_*}`
 * header templates for lossless UI editing, decoupled from `cordis.local.patch.yml` Seatbelt wrapping.
 * Never persists plaintext sensitive headers.
 */
import { randomUUID } from 'node:crypto'
import { closeSync, constants, copyFileSync, lstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { isRecord } from '../../base/record.js'
import { isConnectorSystemCategory, type ConnectorSystemCategory } from '../../domain/evo-contracts.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { MCP_CREDENTIAL_NAME, isCredentialRefHeaderValue, isSensitiveHeaderName } from './mcp-config-codec.js'
import { normalizeLogtoPassthroughDeclaration, type LogtoPassthroughDeclaration } from './logto-mcp-passthrough.js'

const { O_NOFOLLOW, O_RDONLY } = constants

export const MCP_METADATA_SCHEMA = 'sage.mcp.metadata.v1'

const SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/u
/** T-W2-02: stable connection identity. Generated once and persisted; never derived from a name. */
const CONNECTION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const CONNECTOR_TYPE_RE = /^[a-z][a-z0-9-]{1,31}$/u
const AUTH_STATES = ['authorized', 'reauth_required', 'unauthorized', 'revoked'] as const
const PERMISSION_TIERS = ['read_only', 'draft_write', 'execute'] as const

/** Legacy records get this generic connector type until the user names a real one. */
export const LEGACY_CONNECTOR_TYPE = 'mcp-server'

export interface McpConnectorMetadataEntry {
  readonly serverName: string
  /** T-W2-02: stable UUID for `(connectorType, accountId)` instances. Absent only in v1 legacy records. */
  readonly connectionId?: string
  readonly connectorType?: string
  readonly accountId?: string
  readonly verifiedAccountSummary?: string | null
  readonly systemCategory?: ConnectorSystemCategory
  readonly configPendingRestart?: boolean
  readonly authState?: (typeof AUTH_STATES)[number]
  readonly permissionTier?: (typeof PERMISSION_TIERS)[number]
  readonly displayName: string
  readonly transport: 'stdio' | 'streamable-http'
  readonly stdio?: {
    readonly command: string
    readonly args: readonly string[]
    readonly cwd: string
    readonly env: Readonly<Record<string, string>>
    readonly additionalWritableRoots: readonly string[]
  }
  readonly http?: {
    readonly url: string
    readonly headers: Readonly<Record<string, string>>
  }
  readonly credentialRefs: readonly string[]
  readonly allowFeedbackWithReadonly?: boolean
  /** ADR-0670 T2: non-secret Logto passthrough scope declaration; the raw token is never stored. */
  readonly logtoPassthrough?: LogtoPassthroughDeclaration
  readonly updatedAt: string
}

export type McpMetadataRead =
  | { readonly state: 'read'; readonly entries: readonly McpConnectorMetadataEntry[] }
  | { readonly state: 'unavailable'; readonly reason: 'mcp-metadata-store-unavailable' }

export type McpMetadataWriteOutcome =
  | { readonly state: 'saved'; readonly entry: McpConnectorMetadataEntry }
  | { readonly state: 'deleted'; readonly serverName: string }
  | { readonly state: 'refused'; readonly code: string }
  | { readonly state: 'unavailable'; readonly reason: 'mcp-metadata-store-unavailable' }

export function mcpMetadataPath(root: string): string {
  return join(root, DATA_FILES.extensionsMcpMetadata)
}

function isStringRecord(value: unknown): value is Readonly<Record<string, string>> {
  if (!isRecord(value)) return false
  return Object.values(value).every((v) => typeof v === 'string')
}

function parseEntry(value: unknown): McpConnectorMetadataEntry | null {
  if (!isRecord(value)) return null
  const { serverName, displayName, transport, credentialRefs, updatedAt } = value
  if (typeof serverName !== 'string' || !SERVER_NAME_RE.test(serverName)) return null
  if (typeof displayName !== 'string' || displayName.trim().length < 1 || displayName.length > 64) return null
  if (transport !== 'stdio' && transport !== 'streamable-http') return null
  if (!Array.isArray(credentialRefs) || credentialRefs.some((r) => typeof r !== 'string' || !MCP_CREDENTIAL_NAME.test(r))) return null
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) return null
  if (value.allowFeedbackWithReadonly !== undefined && typeof value.allowFeedbackWithReadonly !== 'boolean') return null
  if (value.connectionId !== undefined && (typeof value.connectionId !== 'string' || !CONNECTION_ID_RE.test(value.connectionId))) return null
  if (value.connectorType !== undefined && (typeof value.connectorType !== 'string' || !CONNECTOR_TYPE_RE.test(value.connectorType))) return null
  if (value.accountId !== undefined && (typeof value.accountId !== 'string' || value.accountId.trim() === '' || value.accountId.length > 64)) return null
  if (value.verifiedAccountSummary !== undefined && value.verifiedAccountSummary !== null
    && (typeof value.verifiedAccountSummary !== 'string' || value.verifiedAccountSummary.length > 160)) return null
  if (value.systemCategory !== undefined && !isConnectorSystemCategory(value.systemCategory)) return null
  if (value.configPendingRestart !== undefined && typeof value.configPendingRestart !== 'boolean') return null
  if (value.authState !== undefined && !(AUTH_STATES as readonly unknown[]).includes(value.authState)) return null
  if (value.permissionTier !== undefined && !(PERMISSION_TIERS as readonly unknown[]).includes(value.permissionTier)) return null
  let logtoPassthrough: LogtoPassthroughDeclaration | undefined
  if (value.logtoPassthrough !== undefined) {
    const parsed = normalizeLogtoPassthroughDeclaration(value.logtoPassthrough)
    if (parsed === null) return null
    logtoPassthrough = parsed
  }

  let stdio: McpConnectorMetadataEntry['stdio']
  if (value.stdio !== undefined) {
    if (!isRecord(value.stdio)) return null
    const { command, args, cwd, env: rawEnv, additionalWritableRoots } = value.stdio
    if (typeof command !== 'string' || command === '') return null
    if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) return null
    if (typeof cwd !== 'string') return null
    if (!isStringRecord(rawEnv)) return null
    if (!Array.isArray(additionalWritableRoots) || additionalWritableRoots.some((r) => typeof r !== 'string')) return null
    stdio = {
      command,
      args: [...(args as string[])],
      cwd,
      env: { ...rawEnv },
      additionalWritableRoots: [...(additionalWritableRoots as string[])],
    }
  }

  let http: McpConnectorMetadataEntry['http']
  if (value.http !== undefined) {
    if (!isRecord(value.http)) return null
    const { url, headers } = value.http
    if (typeof url !== 'string' || !/^https?:\/\//u.test(url)) return null
    if (!isStringRecord(headers)) return null
    for (const [hKey, hVal] of Object.entries(headers)) {
      if (isSensitiveHeaderName(hKey) && !isCredentialRefHeaderValue(hVal)) {
        return null
      }
    }
    http = { url, headers: { ...headers } }
  }

  if (transport === 'stdio' && stdio === undefined) return null
  if (transport === 'streamable-http' && http === undefined) return null

  return {
    serverName,
    ...(typeof value.connectionId === 'string' ? { connectionId: value.connectionId } : {}),
    ...(typeof value.connectorType === 'string' ? { connectorType: value.connectorType } : {}),
    ...(typeof value.accountId === 'string' ? { accountId: value.accountId.trim() } : {}),
    ...(value.verifiedAccountSummary === undefined ? {} : { verifiedAccountSummary: value.verifiedAccountSummary as string | null }),
    ...(isConnectorSystemCategory(value.systemCategory) ? { systemCategory: value.systemCategory } : {}),
    ...(typeof value.configPendingRestart === 'boolean' ? { configPendingRestart: value.configPendingRestart } : {}),
    ...(typeof value.authState === 'string' ? { authState: value.authState as NonNullable<McpConnectorMetadataEntry['authState']> } : {}),
    ...(typeof value.permissionTier === 'string' ? { permissionTier: value.permissionTier as NonNullable<McpConnectorMetadataEntry['permissionTier']> } : {}),
    displayName: displayName.trim(),
    transport,
    ...(stdio === undefined ? {} : { stdio }),
    ...(http === undefined ? {} : { http }),
    credentialRefs: [...(credentialRefs as string[])],
    ...(value.allowFeedbackWithReadonly === undefined ? {} : { allowFeedbackWithReadonly: value.allowFeedbackWithReadonly }),
    ...(logtoPassthrough === undefined ? {} : { logtoPassthrough }),
    updatedAt,
  }
}

function loadEntries(file: string): { readonly state: 'absent' | 'ok'; readonly entries: readonly McpConnectorMetadataEntry[] } | { readonly state: 'corrupt' } {
  let stat
  try {
    stat = lstatSync(file)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
      ? { state: 'absent', entries: [] }
      : { state: 'corrupt' }
  }
  if (stat.isSymbolicLink() || !stat.isFile()) return { state: 'corrupt' }
  try {
    const fd = openSync(file, O_RDONLY | O_NOFOLLOW)
    let raw = ''
    try {
      const bytes = readFileSync(fd)
      const decoded = bytes.toString('utf8')
      if (!Buffer.from(decoded, 'utf8').equals(bytes)) return { state: 'corrupt' }
      raw = decoded
    } finally {
      closeSync(fd)
    }
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.schemaVersion !== MCP_METADATA_SCHEMA || !Array.isArray(parsed.entries)) {
      return { state: 'corrupt' }
    }
    const entries: McpConnectorMetadataEntry[] = []
    for (const rawEntry of parsed.entries) {
      const entry = parseEntry(rawEntry)
      if (entry === null) return { state: 'corrupt' }
      entries.push(entry)
    }
    return { state: 'ok', entries }
  } catch {
    return { state: 'corrupt' }
  }
}

export function readMcpMetadata(root: string): McpMetadataRead {
  const loaded = loadEntries(mcpMetadataPath(root))
  if (loaded.state === 'corrupt') {
    return { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
  }
  return { state: 'read', entries: loaded.entries }
}

/**
 * T-W2-02: fill the stable connection identity on legacy `serverName`-only records.
 *
 * The UUID is generated once and persisted, never derived from a name. A failed write returns
 * `unavailable` so a caller can never expose an ephemeral id as if it were stable. Existing v1
 * records keep parsing unchanged; this is a lazy one-time migration, not a schema break.
 */
export function ensureMcpConnectionIdentities(
  root: string,
  options?: { readonly generateId?: () => string; readonly now?: () => string },
): McpMetadataRead {
  const file = mcpMetadataPath(root)
  const loaded = loadEntries(file)
  if (loaded.state === 'corrupt') {
    return { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
  }
  if (loaded.state === 'absent') return { state: 'read', entries: [] }
  const generateId = options?.generateId ?? randomUUID
  let changed = false
  const entries = loaded.entries.map((entry): McpConnectorMetadataEntry => {
    const connectionId = entry.connectionId ?? generateId()
    const connectorType = entry.connectorType ?? LEGACY_CONNECTOR_TYPE
    const accountId = entry.accountId ?? entry.serverName
    const authState = entry.authState ?? (entry.credentialRefs.length > 0 ? 'authorized' : 'unauthorized')
    if (entry.connectionId === connectionId && entry.connectorType === connectorType
      && entry.accountId === accountId && entry.authState === authState) {
      return entry
    }
    changed = true
    return { ...entry, connectionId, connectorType, accountId, authState }
  })
  if (!changed) return { state: 'read', entries }
  const written = writeAtomicJson0600(file, {
    schemaVersion: MCP_METADATA_SCHEMA,
    updatedAt: (options?.now ?? (() => new Date().toISOString()))(),
    entries,
  })
  return written.ok
    ? { state: 'read', entries }
    : { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
}

/** T-W2-02: persist the authorization axis without touching the config `updatedAt`. */
export function setMcpMetadataAuthState(
  root: string,
  serverName: string,
  authState: (typeof AUTH_STATES)[number],
): McpMetadataWriteOutcome {
  if (!SERVER_NAME_RE.test(serverName)) return { state: 'refused', code: 'mcp-metadata-invalid' }
  const file = mcpMetadataPath(root)
  const loaded = loadEntries(file)
  if (loaded.state === 'corrupt') return { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
  const found = loaded.entries.find((entry) => entry.serverName === serverName)
  if (found === undefined) return { state: 'refused', code: 'mcp-metadata-not-found' }
  const updated: McpConnectorMetadataEntry = { ...found, authState }
  const nextEntries = loaded.entries.map((entry) => entry.serverName === serverName ? updated : entry)
  const written = writeAtomicJson0600(file, {
    schemaVersion: MCP_METADATA_SCHEMA,
    updatedAt: new Date().toISOString(),
    entries: nextEntries,
  })
  return written.ok
    ? { state: 'saved', entry: updated }
    : { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
}

export function setMcpMetadataAccountSummary(
  root: string,
  serverName: string,
  verifiedAccountSummary: string | null,
  authState?: (typeof AUTH_STATES)[number],
): McpMetadataWriteOutcome {
  if (!SERVER_NAME_RE.test(serverName)) return { state: 'refused', code: 'mcp-metadata-invalid' }
  const file = mcpMetadataPath(root)
  const loaded = loadEntries(file)
  if (loaded.state === 'corrupt') return { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
  const found = loaded.entries.find((entry) => entry.serverName === serverName)
  if (found === undefined) return { state: 'refused', code: 'mcp-metadata-not-found' }
  const updated: McpConnectorMetadataEntry = {
    ...found,
    verifiedAccountSummary: verifiedAccountSummary === null ? null : verifiedAccountSummary.trim().slice(0, 160),
    ...(authState === undefined ? {} : { authState }),
  }
  const nextEntries = loaded.entries.map((entry) => entry.serverName === serverName ? updated : entry)
  const written = writeAtomicJson0600(file, {
    schemaVersion: MCP_METADATA_SCHEMA,
    updatedAt: new Date().toISOString(),
    entries: nextEntries,
  })
  return written.ok
    ? { state: 'saved', entry: updated }
    : { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
}

export function clearAllMcpPendingRestart(root: string): McpMetadataRead {
  const file = mcpMetadataPath(root)
  const loaded = loadEntries(file)
  if (loaded.state === 'corrupt') return { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
  if (loaded.state === 'absent') return { state: 'read', entries: [] }
  let changed = false
  const entries = loaded.entries.map((entry) => {
    if (entry.configPendingRestart !== true) return entry
    changed = true
    return { ...entry, configPendingRestart: false }
  })
  if (!changed) return { state: 'read', entries }
  const written = writeAtomicJson0600(file, {
    schemaVersion: MCP_METADATA_SCHEMA,
    updatedAt: new Date().toISOString(),
    entries,
  })
  return written.ok ? { state: 'read', entries } : { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
}

function hasPlaintextSensitiveHeader(entry: McpConnectorMetadataEntry): boolean {
  if (entry.http === undefined) return false
  return Object.entries(entry.http.headers).some(
    ([headerName, value]) => isSensitiveHeaderName(headerName) && !isCredentialRefHeaderValue(value),
  )
}

export function upsertMcpMetadata(
  root: string,
  entry: McpConnectorMetadataEntry,
  options?: { readonly recoverCorrupt?: boolean },
): McpMetadataWriteOutcome {
  if (hasPlaintextSensitiveHeader(entry)) {
    return { state: 'refused', code: 'mcp-metadata-plaintext-secret-forbidden' }
  }
  const validated = parseEntry(entry)
  if (validated === null) {
    return { state: 'refused', code: 'mcp-metadata-invalid' }
  }
  const file = mcpMetadataPath(root)
  const loaded = loadEntries(file)
  if (loaded.state === 'corrupt') {
    if (options?.recoverCorrupt !== true) {
      return { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
    }
    try {
      copyFileSync(file, `${file}.corrupt.${String(Date.now())}`)
    } catch {
      // Best-effort backup before explicit recovery overwrite
    }
  }
  const base = loaded.state === 'corrupt' ? [] : loaded.entries
  const nextEntries = [...base.filter((item) => item.serverName !== validated.serverName), validated]
  const written = writeAtomicJson0600(file, {
    schemaVersion: MCP_METADATA_SCHEMA,
    updatedAt: validated.updatedAt,
    entries: nextEntries,
  })
  return written.ok
    ? { state: 'saved', entry: validated }
    : { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
}

export function removeMcpMetadata(root: string, serverName: string): McpMetadataWriteOutcome {
  if (!SERVER_NAME_RE.test(serverName)) {
    return { state: 'refused', code: 'mcp-metadata-invalid' }
  }
  const file = mcpMetadataPath(root)
  const loaded = loadEntries(file)
  if (loaded.state === 'corrupt') {
    return { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
  }
  const nextEntries = loaded.entries.filter((item) => item.serverName !== serverName)
  if (nextEntries.length === loaded.entries.length) {
    return { state: 'deleted', serverName }
  }
  const written = writeAtomicJson0600(file, {
    schemaVersion: MCP_METADATA_SCHEMA,
    updatedAt: new Date().toISOString(),
    entries: nextEntries,
  })
  return written.ok
    ? { state: 'deleted', serverName }
    : { state: 'unavailable', reason: 'mcp-metadata-store-unavailable' }
}

export function createMcpMetadataStore(root: string) {
  return {
    read: () => readMcpMetadata(root),
    ensureIdentities: (options?: { readonly generateId?: () => string; readonly now?: () => string }) =>
      ensureMcpConnectionIdentities(root, options),
    setAuthState: (serverName: string, authState: (typeof AUTH_STATES)[number]) =>
      setMcpMetadataAuthState(root, serverName, authState),
    upsert: (entry: McpConnectorMetadataEntry, options?: { readonly recoverCorrupt?: boolean }) =>
      upsertMcpMetadata(root, entry, options),
    remove: (serverName: string) => removeMcpMetadata(root, serverName),
  }
}
