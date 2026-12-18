/** Ticket T6 (dsh-mcp-client 挂载): MCP server persistence + live mount observation.
 *
 * One saved server is exactly one `mcp-client` plugin row in the instance-local patch layer
 * (`cordis.local.patch.yml`, ADR-0162 D3) — the SAME file the host merges after the overlay at
 * boot, so a saved server is a mounted server on the next launch with no second home for the
 * fact. The writer preserves every row it does not own (plugin declarations from other
 * surfaces stay untouched), and removal deletes only the matching `mcp-client-<name>` row.
 *
 * Status is reported, never invented:
 * - `saved`          — the row is durable; it mounts at the next host launch (HMR is disabled
 *                      in this composition, so nothing connects mid-session);
 * - `mounted`        — the live host registers tools under `mcp__<serverName>__*` (proved by
 *                      the `mcp/tools` bridge read of `ctx.tools.schemas()` — the same list the
 *                      model sees, so "registered" and "model-visible" cannot disagree);
 * - `saved-no-tools` — the row is mounted but the live registry shows no tools for the
 *                      namespace (server down or listing failed — the service unregisters
 *                      tools when a connection dies);
 * - `unavailable`    — the patch file or the bridge could not be read, with the code.
 *
 * Execution authorization is NOT this store's fact: every `mcp__*` tool is an ordinary
 * registered tool. The host's `tools/pre-execute` policy asks before MCP write tools
 * (classification is fail-closed), and the existing approval relay answers; read/feedback
 * tools follow the normal pipeline. The catalog says so verbatim rather than implying a
 * separate MCP grant exists.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import type {
  McpAutoCreateKnowledgeBaseInput,
  McpEditableConfig,
  McpProbeResultView,
  McpRouteWriteRequest,
} from '../../appservice/contracts.js'
import type { McpSmokeCheckReport } from '../../base/mcp-universal-contract.js'
import { resolveMacArm64Runtimes } from './mac-arm64-runtime-resolver.js'
import { validateConnectorProcessInput, validateConnectorUrl } from './secret-scrubber.js'
import { getActiveSealedCredentialStore } from '../authority/sealed-credential-store.js'
import type { OperationStepReceipt, ConnectorSystemCategory } from '../../domain/evo-contracts.js'
import { inferConnectorSystemCategory, isConnectorSystemCategory } from '../../domain/evo-contracts.js'
import type { OperationReceiptStore } from './operation-receipt-store.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'
import { DATA_FILES } from '../../persistence/data-files.js'

import { LOCAL_PATCH_FILE, type SagePaths } from '../../profile/paths.js'
import { applyLocalPatchRemint, withLocalPatchMutex, type LocalPatchWriteOutcome } from '../runtime/generation-remint.js'
import { buildSageSeatbeltProfile, canonicalSandboxPath, seatbeltConfinedArgv } from '../../profile/sage-seatbelt.js'
import { isRecord } from '../../base/record.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'
import {
  buildMcpEditableConfig,
  buildMcpTransportConfig,
  collectMcpCredentialWrites,
  extractCredentialRefs,
  isMcpProbeResultView,
  normalizeHttpHeadersToRefs,
  normalizeStdioEnvToRefs,
  validateAdditionalWritableRoots,
} from './mcp-config-codec.js'
import {
  ensureMcpConnectionIdentities,
  LEGACY_CONNECTOR_TYPE,
  removeMcpMetadata,
  setMcpMetadataAccountSummary,
  upsertMcpMetadata,
  type McpConnectorMetadataEntry,
} from './mcp-metadata-store.js'
import {
  normalizeLogtoPassthroughDeclaration,
  type LogtoPassthroughDeclaration,
  type LogtoPassthroughResult,
} from './logto-mcp-passthrough.js'

export const MCP_CLIENT_PACKAGE = '@deepseek-ai/dsh-mcp-client'
const MAX_SERVERS = 16

/** Persist one connector credential. When OS sealing is available both the live Host overlay and
 * the main-owned sealed vault must agree; otherwise the save is refused before the patch is written. */
async function persistConnectorCredential(
  deps: McpStoreDeps,
  name: string,
  value: string,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly code: string }> {
  const sealed = getActiveSealedCredentialStore()
  if (sealed !== null) {
    if (sealed.filePath !== join(deps.sageRoot, DATA_FILES.authorityInstanceSecretsVault)) {
      return { ok: false, code: 'mcp-secret-vault-scope-mismatch' }
    }
    if (!sealed.isAvailable()) return { ok: false, code: 'safe-storage-unavailable' }
  }
  const endpoint = sealed === null ? 'credentials/set' : 'credentials/setSealed'
  let answer: unknown
  try {
    answer = await deps.callBridge(endpoint, [{ name, value }])
  } catch {
    return { ok: false, code: 'bridge-unreachable' }
  }
  if (!isRecord(answer) || answer.ok !== true) {
    return { ok: false, code: isRecord(answer) && typeof answer.code === 'string' && answer.code !== '' ? answer.code : 'mcp-credential-write-failed' }
  }
  if (sealed?.isAvailable() !== true) return { ok: true }
  const stored = sealed.setSecret(name, value)
  if (stored.ok) return { ok: true }
  try { await deps.callBridge('credentials/unsetSealed', [{ name }]) } catch { /* rollback is best-effort; the save stays refused */ }
  return { ok: false, code: stored.code }
}

async function removeConnectorCredential(deps: McpStoreDeps, name: string): Promise<void> {
  const sealed = getActiveSealedCredentialStore()
  try {
    await deps.callBridge(sealed?.isAvailable() === true ? 'credentials/unsetSealed' : 'credentials/unset', [{ name }])
  } catch {
    // The connector row is already durable; a failed cleanup must be reported by the later catalog state.
  }
  sealed?.deleteSecret(name)
}

export type McpServerState = 'saved' | 'mounted' | 'saved-no-tools'

export interface McpServerView {
  /** The patch row id (`mcp-client-<serverName>`), also the delete handle. */
  readonly id: string
  readonly serverName: string
  /** T-W2-02: stable UUID, only ever surfaced inside the folded diagnostic area. */
  readonly connectionId?: string
  readonly connectorType?: string
  readonly accountId?: string
  /** Null until a real remote identity read succeeds; the UI then says 未知. */
  readonly verifiedAccountSummary?: string | null
  readonly systemCategory?: ConnectorSystemCategory
  readonly configState?: 'saved' | 'pending_restart'
  readonly runtimeState?: 'verified_active' | 'running_legacy_config' | 'unavailable'
  readonly authState?: 'authorized' | 'reauth_required' | 'unauthorized' | 'revoked'
  readonly permissionTier?: 'read_only' | 'draft_write' | 'execute'
  readonly transport: 'stdio' | 'streamable-http'
  readonly state: McpServerState
  /** Live model-visible tool names under this server's namespace; empty until mounted. */
  readonly tools: readonly string[]
  readonly displayName?: string
  readonly expandTemplates?: boolean
  readonly credentialRefs?: readonly string[]
  readonly boundKnowledgeBaseId?: string | null
  /** WP7.7: the full bound list, never truncated to one base. */
  readonly boundKnowledgeBaseIds?: readonly string[]
  /** Revocation impact surface; absent means the main process could not verify it. */
  readonly affectedExpertIds?: readonly string[]
  readonly affectedWorkflowSlugs?: readonly string[]
  readonly editableConfig?: McpEditableConfig
  readonly allowFeedbackWithReadonly?: boolean
  /** ADR-0670 T2: declared Logto passthrough scopes / identity binding (never the token). */
  readonly logtoPassthrough?: LogtoPassthroughDeclaration
  readonly updatedAt?: string
}

export type McpServersStatus =
  | { readonly state: 'read', readonly servers: readonly McpServerView[], readonly mountNote: string }
  | { readonly state: 'unavailable', readonly code: string }

export type McpWriteOutcome =
  | { readonly state: 'saved', readonly server: McpServerView, readonly restartRequired?: boolean, readonly createdBaseId?: string, readonly operationSteps?: readonly OperationStepReceipt[] }
  | { readonly state: 'deleted', readonly id: string, readonly operationSteps?: readonly OperationStepReceipt[] }
  | { readonly state: 'probed', readonly result: McpProbeResultView }
  | { readonly state: 'smoke-checked', readonly report: McpSmokeCheckReport }
  | { readonly state: 'restarting' }
  | { readonly state: 'oauth-authorized', readonly serverName: string, readonly credentialRef: string, readonly resource: string, readonly expiresAt: string | null }
  | { readonly state: 'revoked', readonly serverName: string, readonly remote: 'revoked' | 'unavailable' | 'failed', readonly local: 'cleared' | 'vault-only', readonly code?: string, readonly operationSteps?: readonly OperationStepReceipt[] }
  | { readonly state: 'refused' | 'unavailable', readonly code: string }
  | {
    readonly state: 'connector-registry'
    readonly operation: 'export' | 'discover' | 'revoke'
    readonly payload: Readonly<Record<string, unknown>>
  }

export interface McpStoreDeps {
  readonly sageRoot: string
  readonly paths: SagePaths
  readonly callBridge: BridgeCaller
  readonly homeDir?: string
  readonly findBoundKnowledgeBaseId?: (serverName: string) => string | null
  readonly findBoundKnowledgeBaseIds?: (serverName: string) => readonly string[] | undefined
  readonly findConnectorImpact?: (serverName: string) => {
    readonly expertIds: readonly string[]
    readonly workflowSlugs: readonly string[]
  } | undefined
  readonly onAutoCreateKnowledgeBase?: (serverName: string, input: McpAutoCreateKnowledgeBaseInput) => string | undefined
  readonly onServerDeleted?: (serverName: string) => void
  readonly operationReceipts?: OperationReceiptStore
  /** ADR-0670 T2: resolve a clipped Logto bearer header at request time (never persisted). */
  readonly resolveLogtoAuthorization?: (input: {
    readonly serverName: string
    readonly declaration: LogtoPassthroughDeclaration
    readonly forceRefresh?: boolean
  }) => Promise<LogtoPassthroughResult>
  /** ADR-0518: the patch file is a sealed-generation input, so every mutation must leave the
   *  active generation able to pair the post-write runtime descriptor. Production wires
   *  `applyLocalPatchRemint`; specs may inject a passthrough. */
  readonly remintLocalPatch?: (input: {
    readonly patchBytes: Buffer | undefined
    readonly writePatch: () => boolean
  }) => Promise<LocalPatchWriteOutcome>
}

export interface McpSaveRequest {
  readonly serverName: string
  readonly transport: 'stdio' | 'streamable-http'
  readonly command?: string
  readonly args?: readonly string[]
  readonly env?: Record<string, string>
  readonly cwd?: string
  readonly url?: string
  readonly headers?: Record<string, string>
  readonly displayName?: string
  readonly additionalWritableRoots?: readonly string[]
  readonly credentialWrites?: Readonly<Record<string, string>>
  readonly allowFeedbackWithReadonly?: boolean
  readonly autoCreateKnowledgeBase?: McpAutoCreateKnowledgeBaseInput
  /** T-W2-02: optional labelled instance identity; main defaults legacy names safely. */
  readonly connectorType?: string
  readonly accountId?: string
  readonly systemCategory?: ConnectorSystemCategory
  readonly permissionTier?: 'read_only' | 'draft_write'
  /** ADR-0670 T2: non-secret Logto passthrough scope declaration. */
  readonly logtoPassthrough?: {
    readonly scopes: readonly string[]
    readonly organizationId?: string
    readonly subject?: string
  }
}

export interface McpProbeRequest {
  readonly serverName: string
  readonly transport: 'stdio' | 'streamable-http'
  readonly command?: string
  readonly args?: readonly string[]
  readonly env?: Record<string, string>
  readonly cwd?: string
  readonly url?: string
  readonly headers?: Record<string, string>
  readonly displayName?: string
  readonly additionalWritableRoots?: readonly string[]
  readonly credentialWrites?: Readonly<Record<string, string>>
  readonly connectorType?: string
  readonly accountId?: string
  readonly systemCategory?: ConnectorSystemCategory
  readonly permissionTier?: 'read_only' | 'draft_write'
  /** ADR-0670 T2: non-secret Logto passthrough scope declaration. */
  readonly logtoPassthrough?: {
    readonly scopes: readonly string[]
    readonly organizationId?: string
    readonly subject?: string
  }
}

const NUL = String.fromCharCode(0)

function bounded(value: unknown, max: number): string | null {
  return typeof value === 'string' && value !== '' && value === value.trim()
    && value.length <= max && !value.includes(NUL)
    ? value : null
}

/** One patch row → (id, config) when it declares an mcp-client mount; undefined otherwise. */
function mcpRow(element: unknown): { readonly id: string, readonly config: Record<string, unknown> } | undefined {
  const candidates = isRecord(element) && Object.hasOwn(element, 'insert') && Array.isArray(element.insert)
    ? element.insert : [element]
  const found: { readonly id: string, readonly config: Record<string, unknown> }[] = []
  for (const candidate of candidates) {
    if (!isRecord(candidate) || typeof candidate.id !== 'string' || candidate.name !== MCP_CLIENT_PACKAGE) continue
    found.push({ id: candidate.id, config: isRecord(candidate.config) ? candidate.config : {} })
  }
  return found.length === 0 ? undefined : found[0]
}

interface LayerRead {
  readonly state: 'absent' | 'read' | 'unreadable'
  readonly rows: readonly unknown[]
}

function readLayer(file: string): LayerRead {
  if (!existsSync(file)) return { state: 'absent', rows: [] }
  try {
    const bytes = readFileSync(file)
    const content = bytes.toString('utf8')
    if (!Buffer.from(content, 'utf8').equals(bytes)) return { state: 'unreadable', rows: [] }
    const stripped = content.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#')).join('')
    if (stripped === '' || stripped === '[]') return { state: 'read', rows: [] }
    const parsed: unknown = JSON.parse(stripped)
    return Array.isArray(parsed) ? { state: 'read', rows: parsed } : { state: 'unreadable', rows: [] }
  } catch {
    return { state: 'unreadable', rows: [] }
  }
}

function writeLayer(file: string, rows: readonly unknown[]): boolean {
  return writeAtomicJson0600(file, rows).ok
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * BR-64: wrap a validated stdio config's `command`/`args` in the single Seatbelt
 * layer (`sandbox-exec -p <profile> -- …`). The MCP stdio transport spawns the
 * command directly — it never passes through `ctx.sandbox.confine` — so the same
 * BR-63 profile is applied here at save time instead. The profile reuses the
 * shared generator and the same protected-root set (the canonical Sage data
 * root). Writable grants mirror `workspace-write` semantics with the server's
 * configured `cwd` as the workspace root; an absent or non-directory cwd, and any
 * grant landing inside a protected root, degrades to the temp dirs only.
 * Non-stdio transports are out of scope and pass through untouched.
 */
function wrapStdioConfig(
  config: Record<string, unknown>,
  sageRoot: string,
  additionalWritableRoots: readonly string[] = [],
): Record<string, unknown> {
  const command = config.command as string
  const args = config.args as readonly string[]
  const cwd = typeof config.cwd === 'string' ? config.cwd : ''
  const readDenyRoots = [canonicalSandboxPath(sageRoot)]
  const insideProtected = (path: string): boolean =>
    readDenyRoots.some((root) => path === root || path.startsWith(root + sep))
  const writableRoots = [...new Set([
    ...(cwd !== '' && isDirectory(cwd) ? [canonicalSandboxPath(cwd)] : []),
    ...additionalWritableRoots.map((root) => canonicalSandboxPath(root)),
    canonicalSandboxPath('/tmp'),
    canonicalSandboxPath(tmpdir()),
  ])].filter((root) => !insideProtected(root))
  const profile = buildSageSeatbeltProfile({ writableRoots, readDenyRoots })
  const wrapped = seatbeltConfinedArgv([command, ...args], profile)
  return { ...config, command: wrapped[0], args: wrapped.slice(1) }
}

export function createMcpStore(deps: McpStoreDeps) {
  const file = join(deps.sageRoot, LOCAL_PATCH_FILE)
  const homeDir = deps.homeDir ?? homedir()
  const remint = deps.remintLocalPatch
    ?? ((input: { readonly patchBytes: Buffer | undefined, readonly writePatch: () => boolean }) =>
      applyLocalPatchRemint({ paths: deps.paths, ...input }))

  const readRows = (): { readonly ok: true, readonly rows: readonly unknown[] } | { readonly ok: false, readonly code: string } => {
    const layer = readLayer(file)
    if (layer.state === 'unreadable') return { ok: false, code: 'mcp-layer-unreadable' }
    return { ok: true, rows: layer.rows }
  }

  const readMetadataMap = (): ReadonlyMap<string, McpConnectorMetadataEntry> => {
    const meta = ensureMcpConnectionIdentities(deps.sageRoot)
    if (meta.state !== 'read') return new Map()
    return new Map(meta.entries.map((entry) => [entry.serverName, entry]))
  }

  const liveTools = async (): Promise<{ readonly ok: true, readonly byServer: ReadonlyMap<string, readonly string[]> } | { readonly ok: false }> => {
    try {
      const answer = await deps.callBridge('mcp/tools', [{}])
      if (!isRecord(answer) || answer.ok !== true || !isRecord(answer.result) || !Array.isArray(answer.result.servers)) return { ok: false }
      const byServer = new Map<string, readonly string[]>()
      for (const entry of answer.result.servers) {
        if (!isRecord(entry) || typeof entry.serverName !== 'string' || !Array.isArray(entry.tools)) return { ok: false }
        byServer.set(entry.serverName, entry.tools.filter((tool): tool is string => typeof tool === 'string'))
      }
      return { ok: true, byServer }
    } catch {
      return { ok: false }
    }
  }

  const viewOf = (
    id: string,
    config: Record<string, unknown>,
    live: ReadonlyMap<string, readonly string[]> | null,
    metaByServer: ReadonlyMap<string, McpConnectorMetadataEntry>,
  ): McpServerView | null => {
    const serverName = bounded(config.serverName, 32)
    if (serverName === null) return null
    const transport = config.transport === 'stdio' || config.transport === 'streamable-http' ? config.transport : null
    if (transport === null) return null
    const meta = metaByServer.get(serverName)
    const editableConfig = buildMcpEditableConfig(config, meta)
    const rawHeaders = isRecord(config.headers)
      ? Object.fromEntries(Object.entries(config.headers).filter(([, v]) => typeof v === 'string') as [string, string][])
      : undefined
    const rawEnv = isRecord(config.env)
      ? Object.fromEntries(Object.entries(config.env).filter(([, v]) => typeof v === 'string') as [string, string][])
      : undefined
    const credentialRefs = meta?.credentialRefs ?? extractCredentialRefs({
      ...(rawHeaders === undefined ? {} : { headers: rawHeaders }),
      ...(rawEnv === undefined ? {} : { env: rawEnv }),
    })
    const singleBoundId = deps.findBoundKnowledgeBaseId?.(serverName) ?? null
    const boundKnowledgeBaseIds = deps.findBoundKnowledgeBaseIds?.(serverName)
      ?? (singleBoundId === null ? undefined : [singleBoundId])
    const boundKnowledgeBaseId = boundKnowledgeBaseIds === undefined ? singleBoundId : (boundKnowledgeBaseIds[0] ?? null)
    const impact = deps.findConnectorImpact?.(serverName)
    const tools = live === null || !live.has(serverName) ? [] : (live.get(serverName) ?? [])
    const state: McpServerState = live === null || !live.has(serverName)
      ? 'saved' : tools.length === 0 ? 'saved-no-tools' : 'mounted'
    const systemCategory = meta?.systemCategory ?? inferConnectorSystemCategory({
      ...(meta?.connectorType === undefined ? {} : { connectorType: meta.connectorType }),
      serverName,
      id,
    })
    const runningLegacy = meta?.configPendingRestart === true && live !== null && live.has(serverName)
    const configState: 'saved' | 'pending_restart' = state === 'saved' || runningLegacy ? 'pending_restart' : 'saved'
    const runtimeState: 'verified_active' | 'running_legacy_config' | 'unavailable' = runningLegacy
      ? 'running_legacy_config'
      : state === 'mounted'
        ? 'verified_active'
        : 'unavailable'
    return {
      id,
      serverName,
      ...(meta?.connectionId === undefined ? {} : { connectionId: meta.connectionId }),
      ...(meta?.connectorType === undefined ? {} : { connectorType: meta.connectorType }),
      ...(meta?.accountId === undefined ? {} : { accountId: meta.accountId }),
      verifiedAccountSummary: meta?.verifiedAccountSummary ?? null,
      systemCategory,
      configState,
      runtimeState,
      ...(meta?.authState === undefined ? {} : { authState: meta.authState }),
      permissionTier: meta?.permissionTier ?? 'read_only',
      transport,
      state,
      tools,
      displayName: meta?.displayName ?? serverName,
      expandTemplates: config.expandTemplates === true,
      credentialRefs,
      boundKnowledgeBaseId,
      ...(boundKnowledgeBaseIds === undefined ? {} : { boundKnowledgeBaseIds }),
      ...(impact === undefined ? {} : {
        affectedExpertIds: impact.expertIds,
        affectedWorkflowSlugs: impact.workflowSlugs,
      }),
      allowFeedbackWithReadonly: meta?.allowFeedbackWithReadonly ?? false,
      ...(meta?.logtoPassthrough === undefined ? {} : { logtoPassthrough: meta.logtoPassthrough }),
      ...(meta?.updatedAt === undefined ? {} : { updatedAt: meta.updatedAt }),
      ...(editableConfig === undefined ? {} : { editableConfig }),
    }
  }

  // BUG-5.3: serialize across both mcp.ts and plugin-install.ts via shared per-root local-patch mutex.
  const serialize = <T>(run: () => Promise<T>): Promise<T> => withLocalPatchMutex(deps.sageRoot, run)

  const prepareCandidate = (request: McpSaveRequest | McpProbeRequest, rows: readonly unknown[]) => {
    let candidate = request
    if (request.transport === 'stdio' && request.env === undefined) {
      const stored = rows.map((row) => mcpRow(row)).find((row) =>
        row?.id === `mcp-client-${request.serverName}`
        && row.config.serverName === request.serverName && row.config.transport === 'stdio')
      if (stored?.config.env !== undefined) {
        if (!isRecord(stored.config.env)) return { ok: false as const, code: 'mcp-input-invalid' }
        candidate = { ...request, env: stored.config.env as Record<string, string> }
      }
    }
    const built = buildMcpTransportConfig(candidate)
    if (built === undefined) return { ok: false as const, code: 'mcp-input-invalid' }
    const boundaryCode = candidate.transport === 'stdio'
      ? validateConnectorProcessInput({ ...candidate, homeDir, protectedRoots: [deps.sageRoot] })
      : validateConnectorUrl(candidate.url ?? '')
    if (boundaryCode !== null) return { ok: false as const, code: boundaryCode }
    let logtoPassthrough: LogtoPassthroughDeclaration | undefined
    if (request.logtoPassthrough !== undefined) {
      if (built.transport !== 'streamable-http') return { ok: false as const, code: 'mcp-logto-passthrough-unsupported' }
      const normalized = normalizeLogtoPassthroughDeclaration(request.logtoPassthrough)
      if (normalized === null) return { ok: false as const, code: 'mcp-logto-declaration-invalid' }
      logtoPassthrough = normalized
    }
    if (request.displayName !== undefined) {
      const validDisplay = bounded(request.displayName, 64)
      if (validDisplay === null) return { ok: false as const, code: 'mcp-input-invalid' }
    }
    const connectorType = request.connectorType === undefined ? undefined : bounded(request.connectorType, 32)
    if (request.connectorType !== undefined && (connectorType === null || connectorType === undefined || !/^[a-z][a-z0-9-]{1,31}$/u.test(connectorType))) {
      return { ok: false as const, code: 'mcp-input-invalid' }
    }
    const accountId = request.accountId === undefined ? undefined : bounded(request.accountId, 64)
    if (request.accountId !== undefined && accountId === null) {
      return { ok: false as const, code: 'mcp-input-invalid' }
    }
    if (request.permissionTier !== undefined && request.permissionTier !== 'read_only' && request.permissionTier !== 'draft_write') {
      return { ok: false as const, code: 'mcp-input-invalid' }
    }
    const systemCategory = request.systemCategory === undefined
      ? undefined
      : isConnectorSystemCategory(request.systemCategory) ? request.systemCategory : null
    if (systemCategory === null) {
      return { ok: false as const, code: 'mcp-input-invalid' }
    }
    const serverName = built.serverName as string
    const displayName = bounded(request.displayName, 64) ?? serverName

    let validatedRoots: readonly string[] = []
    if (built.transport === 'stdio' && request.additionalWritableRoots !== undefined) {
      const checkedRoots = validateAdditionalWritableRoots(request.additionalWritableRoots, deps.sageRoot, homeDir)
      if (!checkedRoots.ok) return { ok: false as const, code: checkedRoots.code }
      validatedRoots = checkedRoots.roots
    }

    let finalBuilt = built
    let normalizedWrites: Readonly<Record<string, string>> = {}
    if (built.transport === 'streamable-http') {
      const normalized = normalizeHttpHeadersToRefs(serverName, built.headers as Record<string, string>)
      normalizedWrites = normalized.credentialWrites
      finalBuilt = { ...built, headers: normalized.sanitizedHeaders }
    } else {
      const normalized = normalizeStdioEnvToRefs(serverName, built.env as Record<string, string>)
      normalizedWrites = normalized.credentialWrites
      finalBuilt = { ...built, env: normalized.sanitizedEnv }
    }

    const credMerge = collectMcpCredentialWrites(normalizedWrites, request.credentialWrites)
    if (!credMerge.ok) return { ok: false as const, code: credMerge.code }

    const credentialRefs = extractCredentialRefs(
      finalBuilt.transport === 'streamable-http'
        ? { headers: finalBuilt.headers as Record<string, string> }
        : { env: finalBuilt.env as Record<string, string> },
    )
    const hasTemplateCreds = credentialRefs.length > 0 || Object.keys(credMerge.writes).length > 0
    const withTemplates = hasTemplateCreds ? { ...finalBuilt, expandTemplates: true } : finalBuilt
    const wrappedConfig = withTemplates.transport === 'stdio'
      ? wrapStdioConfig(withTemplates, deps.sageRoot, validatedRoots)
      : withTemplates

    return {
      ok: true as const,
      serverName,
      displayName,
      rawBuilt: finalBuilt,
      wrappedConfig,
      validatedRoots,
      credentialWrites: credMerge.writes,
      credentialRefs,
      ...(connectorType === undefined || connectorType === null ? {} : { connectorType }),
      ...(accountId === undefined || accountId === null ? {} : { accountId }),
      ...(systemCategory === undefined ? {} : { systemCategory }),
      ...(request.permissionTier === undefined ? {} : { permissionTier: request.permissionTier }),
      ...(logtoPassthrough === undefined ? {} : { logtoPassthrough }),
    }
  }

  const saveImpl = async (request: McpSaveRequest): Promise<McpWriteOutcome> => {
    const rows = readRows()
    if (!rows.ok) return { state: 'unavailable', code: rows.code }
    const prepared = prepareCandidate(request, rows.rows)
    if (!prepared.ok) return { state: 'refused', code: prepared.code }
    const id = `mcp-client-${prepared.serverName}`
    const existing = rows.rows.filter((row) => mcpRow(row) !== undefined)
    const duplicate = existing.some((row) => {
      const found = mcpRow(row)
      return found !== undefined && found.id !== id && bounded(found.config.serverName, 32) === prepared.serverName
    })
    if (duplicate) return { state: 'refused', code: 'mcp-name-taken' }
    if (!existing.some((row) => mcpRow(row)?.id === id) && existing.length >= MAX_SERVERS) {
      return { state: 'refused', code: 'mcp-limit-reached' }
    }

    for (const [credName, credValue] of Object.entries(prepared.credentialWrites)) {
      const written = await persistConnectorCredential(deps, credName, credValue)
      if (!written.ok) return { state: 'refused', code: written.code }
    }

    const next = rows.rows.filter((row) => mcpRow(row)?.id !== id)
    next.push({ insert: [{ id, name: MCP_CLIENT_PACKAGE, config: prepared.wrappedConfig, ...(prepared.wrappedConfig.expandTemplates === true ? { inject: ['credentials'] } : {}) }] })
    const serialized = `${JSON.stringify(next, null, 2)}\n`
    const identicalPatch = existsSync(file) && readFileSync(file, 'utf8') === serialized
    if (!identicalPatch) {
      const outcome = await remint({
        patchBytes: Buffer.from(serialized, 'utf8'),
        writePatch: () => writeLayer(file, next),
      })
      if (outcome.kind === 'refused') return { state: 'refused', code: outcome.code }
    }

    const now = new Date().toISOString()
    const existingMeta = readMetadataMap().get(prepared.serverName)
    const connectionId = existingMeta?.connectionId ?? randomUUID()
    const connectorType = prepared.connectorType ?? existingMeta?.connectorType ?? LEGACY_CONNECTOR_TYPE
    const accountId = prepared.accountId ?? existingMeta?.accountId ?? prepared.serverName
    const systemCategory = prepared.systemCategory ?? existingMeta?.systemCategory ?? inferConnectorSystemCategory({
      connectorType,
      serverName: prepared.serverName,
      id,
    })
    const permissionTier = prepared.permissionTier ?? existingMeta?.permissionTier ?? 'read_only'
    const authState = prepared.credentialRefs.length > 0
      ? 'authorized' as const
      : (existingMeta?.authState ?? 'unauthorized' as const)
    const logtoPassthrough = prepared.logtoPassthrough ?? existingMeta?.logtoPassthrough
    const live = await liveTools()
    const configPendingRestart = (!identicalPatch && live.ok && live.byServer.has(prepared.serverName))
      || (identicalPatch && existingMeta?.configPendingRestart === true)
    const baseMeta = {
      serverName: prepared.serverName,
      connectionId,
      connectorType,
      accountId,
      ...(existingMeta?.verifiedAccountSummary === undefined ? {} : { verifiedAccountSummary: existingMeta.verifiedAccountSummary }),
      systemCategory,
      configPendingRestart,
      authState,
      permissionTier,
      displayName: prepared.displayName,
      credentialRefs: prepared.credentialRefs,
      ...(typeof request.allowFeedbackWithReadonly === 'boolean' ? { allowFeedbackWithReadonly: request.allowFeedbackWithReadonly } : {}),
      ...(logtoPassthrough === undefined ? {} : { logtoPassthrough }),
      updatedAt: now,
    }
    const metaEntry: McpConnectorMetadataEntry = prepared.rawBuilt.transport === 'stdio'
      ? {
        ...baseMeta,
        transport: 'stdio',
        stdio: {
          command: prepared.rawBuilt.command as string,
          args: [...(prepared.rawBuilt.args as readonly string[])],
          cwd: prepared.rawBuilt.cwd as string,
          env: { ...(prepared.rawBuilt.env as Record<string, string>) },
          additionalWritableRoots: [...prepared.validatedRoots],
        },
      }
      : {
        ...baseMeta,
        transport: 'streamable-http',
        http: { url: prepared.rawBuilt.url as string, headers: { ...(prepared.rawBuilt.headers as Record<string, string>) } },
      }
    const metaWrite = upsertMcpMetadata(deps.sageRoot, metaEntry, { recoverCorrupt: false })
    if (metaWrite.state === 'refused') return { state: 'refused', code: metaWrite.code }
    if (metaWrite.state === 'unavailable') return { state: 'unavailable', code: metaWrite.reason }

    const createdBaseId = request.autoCreateKnowledgeBase !== undefined && deps.onAutoCreateKnowledgeBase !== undefined
      ? deps.onAutoCreateKnowledgeBase(prepared.serverName, request.autoCreateKnowledgeBase)
      : undefined
    const metaMap = readMetadataMap()
    const fallback: McpServerView = {
      id, serverName: prepared.serverName, transport: prepared.wrappedConfig.transport as 'stdio' | 'streamable-http',
      state: 'saved', tools: [], displayName: prepared.displayName, updatedAt: now,
    }
    const savedServer = viewOf(id, prepared.wrappedConfig, live.ok ? live.byServer : null, metaMap) ?? fallback
    let operationSteps: readonly OperationStepReceipt[] | undefined
    if (deps.operationReceipts !== undefined) {
      const operationId = `mcp-save:${prepared.serverName}:${randomUUID().slice(0, 8)}`
      const steps: OperationStepReceipt[] = [
        {
          operationId,
          stepKey: 'save_connection',
          state: 'succeeded',
          retainedObjectSummary: `已保存连接器配置 ${prepared.displayName}`,
          retryableSingleStep: false,
        },
        ...(createdBaseId === undefined ? [] : [{
          operationId,
          stepKey: 'register_kb' as const,
          state: 'succeeded' as const,
          retainedObjectSummary: `已关联知识库 ${createdBaseId}`,
          retryableSingleStep: false,
        }]),
        {
          operationId,
          stepKey: 'verify_runtime',
          state: savedServer.state === 'mounted' ? 'succeeded' : 'pending',
          retainedObjectSummary: savedServer.state === 'mounted' ? `已注册 ${String(savedServer.tools.length)} 个运行时工具` : '等待应用重启后挂载工具',
          retryableSingleStep: false,
        },
      ]
      const recorded = deps.operationReceipts.record({ operationId, targetType: 'mcp', targetRef: prepared.serverName, steps })
      operationSteps = recorded?.steps ?? steps
    }
    return {
      state: 'saved',
      server: savedServer,
      restartRequired: !identicalPatch,
      ...(createdBaseId === undefined ? {} : { createdBaseId }),
      ...(operationSteps === undefined ? {} : { operationSteps }),
    }
  }

  const removeImpl = async (id: string, removeOptions?: { readonly clearCredentials?: boolean }): Promise<McpWriteOutcome> => {
    const wanted = bounded(id, 128)
    if (wanted === null || !wanted.startsWith('mcp-client-')) return { state: 'refused', code: 'mcp-input-invalid' }
    const rows = readRows()
    if (!rows.ok) return { state: 'unavailable', code: rows.code }
    const matchedRow = rows.rows.map((row) => mcpRow(row)).find((found) => found?.id === wanted)
    if (matchedRow === undefined) return { state: 'refused', code: 'mcp-not-listed' }
    const serverName = bounded(matchedRow.config.serverName, 32) ?? wanted.slice('mcp-client-'.length)
    const beforeMeta = readMetadataMap()
    const removedRefs = beforeMeta.get(serverName)?.credentialRefs ?? []
    const boundBaseIdsBefore = deps.findBoundKnowledgeBaseIds?.(serverName) ?? []
    const impactBefore = deps.findConnectorImpact?.(serverName)

    const next = rows.rows.filter((row) => mcpRow(row)?.id !== wanted)
    if (next.length === 0) {
      // Last row gone → the file must be ABSENT, not '[]': any bytes still hash into the
      // runtime descriptor, while absence returns it to the clean face the shipped matrix covers.
      try {
        rmSync(file, { force: true })
      } catch {
        return { state: 'unavailable', code: 'mcp-layer-write-failed' }
      }
    } else {
      const serialized = `${JSON.stringify(next, null, 2)}\n`
      const outcome = await remint({
        patchBytes: Buffer.from(serialized, 'utf8'),
        writePatch: () => writeLayer(file, next),
      })
      if (outcome.kind === 'refused') return { state: 'refused', code: outcome.code }
    }

    removeMcpMetadata(deps.sageRoot, serverName)
    deps.onServerDeleted?.(serverName)

    if (removeOptions?.clearCredentials === true && removedRefs.length > 0) {
      const remainingMeta = readMetadataMap()
      const stillReferenced = new Set<string>()
      for (const entry of remainingMeta.values()) {
        for (const ref of entry.credentialRefs) stillReferenced.add(ref)
      }
      for (const ref of removedRefs) {
        if (stillReferenced.has(ref)) continue
        await removeConnectorCredential(deps, ref)
      }
    }

    let deleteSteps: readonly OperationStepReceipt[] | undefined
    if (deps.operationReceipts !== undefined) {
      const operationId = `mcp-delete:${serverName}:${randomUUID().slice(0, 8)}`
      const expertCount = impactBefore?.expertIds.length ?? 0
      const workflowCount = impactBefore?.workflowSlugs.length ?? 0
      const impactSummary = boundBaseIdsBefore.length > 0 || expertCount > 0 || workflowCount > 0
        ? `卸载影响：${String(boundBaseIdsBefore.length)} 个关联知识库（已保留本地记录，仅断连）、${String(expertCount)} 位专家、${String(workflowCount)} 条定时规则`
        : '卸载前扫描：无关联知识库或下游自动化受影响'
      const steps: OperationStepReceipt[] = [
        {
          operationId,
          stepKey: 'register_kb',
          state: 'succeeded',
          retainedObjectSummary: impactSummary,
          retryableSingleStep: false,
        },
        {
          operationId,
          stepKey: 'save_connection',
          state: 'succeeded',
          retainedObjectSummary: `已移除连接器 ${serverName}`,
          retryableSingleStep: false,
        },
      ]
      const recorded = deps.operationReceipts.record({ operationId, targetType: 'mcp', targetRef: serverName, steps })
      deleteSteps = recorded?.steps ?? steps
    }

    return {
      state: 'deleted',
      id: wanted,
      ...(deleteSteps === undefined ? {} : { operationSteps: deleteSteps }),
    }
  }

  const probeImpl = async (request: McpProbeRequest): Promise<McpWriteOutcome> => {
    const rows = readRows()
    if (!rows.ok) return { state: 'unavailable', code: rows.code }
    const prepared = prepareCandidate(request, rows.rows)
    if (!prepared.ok) return { state: 'refused', code: prepared.code }
    const declaration = prepared.logtoPassthrough ?? readMetadataMap().get(request.serverName)?.logtoPassthrough
    const refName = `MCP_LOGTO_${request.serverName.toUpperCase().replace(/[^A-Z0-9_]/gu, '_').slice(0, 40)}_ACCESS`
    const baseHeaders = isRecord(prepared.wrappedConfig.headers)
      ? { ...(prepared.wrappedConfig.headers as Record<string, string>) }
      : {}
    const bearerOf = (grant: Extract<LogtoPassthroughResult, { readonly state: 'authorized' }>): string =>
      grant.authorizationHeader.replace(/^Bearer\s+/iu, '')
    const callProbe = async (config: Record<string, unknown>, ephemeral: Readonly<Record<string, string>>): Promise<unknown> => {
      try {
        return await deps.callBridge('mcp/probe', [{
          config,
          ...(Object.keys(ephemeral).length > 0 ? { ephemeralCredentials: ephemeral } : {}),
          timeoutMs: 10_000,
        }])
      } catch {
        return undefined
      }
    }
    let probeConfig: Record<string, unknown> = prepared.wrappedConfig
    let ephemeral: Readonly<Record<string, string>> = prepared.credentialWrites
    let grant: Extract<LogtoPassthroughResult, { readonly state: 'authorized' }> | undefined
    if (declaration !== undefined) {
      if (deps.resolveLogtoAuthorization === undefined) return { state: 'refused', code: 'mcp-logto-auth-unavailable' }
      const resolved = await deps.resolveLogtoAuthorization({ serverName: request.serverName, declaration })
      if (resolved.state !== 'authorized') return { state: 'refused', code: resolved.code }
      grant = resolved
      probeConfig = {
        ...prepared.wrappedConfig,
        headers: { ...baseHeaders, Authorization: `Bearer \${credential:${refName}}` },
        expandTemplates: true,
      }
      ephemeral = { ...prepared.credentialWrites, [refName]: bearerOf(grant) }
    }
    let answer = await callProbe(probeConfig, ephemeral)
    if (grant !== undefined && declaration !== undefined && deps.resolveLogtoAuthorization !== undefined
      && isRecord(answer) && answer.ok === true && isRecord(answer.result)
      && answer.result.ok === false && /\b401\b|unauthori[sz]ed/iu.test(String(answer.result.message ?? ''))) {
      const refreshed = await deps.resolveLogtoAuthorization({ serverName: request.serverName, declaration, forceRefresh: true })
      if (refreshed.state === 'authorized') {
        grant = refreshed
        probeConfig = {
          ...prepared.wrappedConfig,
          headers: { ...baseHeaders, Authorization: `Bearer \${credential:${refName}}` },
          expandTemplates: true,
        }
        ephemeral = { ...prepared.credentialWrites, [refName]: bearerOf(grant) }
        answer = await callProbe(probeConfig, ephemeral)
      }
    }
    if (answer === undefined) return { state: 'unavailable', code: 'bridge-unreachable' }
    if (!isRecord(answer)) return { state: 'unavailable', code: 'mcp-probe-unavailable' }
    if (answer.ok !== true) {
      return {
        state: 'unavailable',
        code: typeof answer.code === 'string' && answer.code !== '' ? answer.code : 'mcp-probe-unavailable',
      }
    }
    if (!isMcpProbeResultView(answer.result)) {
      return { state: 'unavailable', code: 'mcp-probe-unreadable' }
    }
    if (answer.result.ok) {
      let hostSummary: string | null = null
      if (typeof prepared.accountId === 'string' && prepared.accountId !== prepared.serverName) {
        hostSummary = prepared.accountId
      } else if (prepared.rawBuilt.transport === 'streamable-http' && typeof prepared.rawBuilt.url === 'string') {
        try {
          hostSummary = new URL(prepared.rawBuilt.url).host || null
        } catch {
          hostSummary = null
        }
      }
      if (hostSummary !== null) {
        setMcpMetadataAccountSummary(
          deps.sageRoot,
          request.serverName,
          hostSummary,
          grant !== undefined || prepared.credentialRefs.length > 0 ? 'authorized' : undefined,
        )
      }
    }
    return { state: 'probed', result: answer.result }
  }

  const smokeCheckImpl = async (
    request: Extract<McpRouteWriteRequest, { readonly action: 'smoke-check' }>,
  ): Promise<McpWriteOutcome> => {
    const runtimeRes = request.transport === 'stdio'
      ? resolveMacArm64Runtimes({ sageRoot: deps.sageRoot, homeDir })
      : undefined
    let answer: unknown
    try {
      answer = await deps.callBridge('mcp/smoke-check', [{
        ...(request.connectorId === undefined ? {} : { connectorId: request.connectorId }),
        productSlug: request.productSlug,
        ...(request.tier === undefined ? {} : { tier: request.tier }),
        transport: request.transport,
        ...(request.url === undefined ? {} : { url: request.url }),
        ...(request.headers === undefined ? {} : { headers: request.headers }),
        ...(request.toolsets === undefined ? {} : { toolsets: request.toolsets }),
        ...(request.waitBudgetSec === undefined ? {} : { waitBudgetSec: request.waitBudgetSec }),
        ...(request.command === undefined ? {} : { command: request.command }),
        ...(request.args === undefined ? {} : { args: request.args }),
        ...(request.cwd === undefined ? {} : { cwd: request.cwd }),
        ...(runtimeRes === undefined ? {} : { resolvedPath: runtimeRes.cleanPath }),
        ...(request.env === undefined ? {} : { env: request.env }),
        ...(request.unannotatedToolFallback === undefined ? {} : { unannotatedToolFallback: request.unannotatedToolFallback }),
        timeoutMs: 10_000,
      }])
    } catch {
      return { state: 'unavailable', code: 'bridge-unreachable' }
    }
    if (!isRecord(answer)) return { state: 'unavailable', code: 'mcp-smoke-check-unavailable' }
    if (answer.ok !== true) {
      return {
        state: 'unavailable',
        code: typeof answer.code === 'string' && answer.code !== '' ? answer.code : 'mcp-smoke-check-unavailable',
      }
    }
    if (!isRecord(answer.result) || typeof answer.result.ok !== 'boolean' || typeof answer.result.toolCount !== 'number') {
      return { state: 'unavailable', code: 'mcp-smoke-check-unreadable' }
    }
    return { state: 'smoke-checked', report: answer.result as unknown as McpSmokeCheckReport }
  }

  return {
    catalog: async (): Promise<McpServersStatus> => {
      const rows = readRows()
      if (!rows.ok) return { state: 'unavailable', code: rows.code }
      const live = await liveTools()
      const metaByServer = readMetadataMap()
      const servers = rows.rows
        .map((row) => {
          const found = mcpRow(row)
          return found === undefined ? null : viewOf(found.id, found.config, live.ok ? live.byServer : null, metaByServer)
        })
        .filter((server): server is McpServerView => server !== null)
      return {
        state: 'read',
        servers,
        mountNote: live.ok
          ? '已保存的服务器在下次启动时挂载；mounted 表示工具已注册并对模型可见；写入型 MCP 工具调用逐次询问。'
          : '已保存的服务器在下次启动时挂载；当前无法读取活动工具表，挂载状态未知。',
      }
    },
    save: (request: McpSaveRequest) => serialize(() => saveImpl(request)),
    remove: (id: string, removeOptions?: { readonly clearCredentials?: boolean }) =>
      serialize(() => removeImpl(id, removeOptions)),
    probe: (request: McpProbeRequest) => probeImpl(request),
    smokeCheck: (request: Extract<McpRouteWriteRequest, { readonly action: 'smoke-check' }>) => smokeCheckImpl(request),
  }
}
