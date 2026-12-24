/**
 * MKB-09 (ADR-0588): Full MCP connector wire client (`/.sage/extensions/mcp`),
 * extracted out of `lifecycle-actions.ts` to respect the 800-line desktop ceiling.
 */
import type {
  McpEditableConfig,
  McpEditableHeaderEntry,
  McpProbeResultView,
  McpRouteWriteRequest,
} from '../../../../appservice/contracts.js'
import {
  inferConnectorSystemCategory,
  isConnectorSystemCategory,
  type ConnectorInstanceDTO,
  type ConnectorSystemCategory,
  type OperationStepReceipt,
} from '../../../../domain/evo-contracts.js'
import { parseOperationStepReceipts } from '../knowledge/operation-receipts.js'
import { isRecord } from '../../../../base/record.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import type { McpFormV2Draft, McpHeaderRowDraft } from './mcp-preset-templates.js'
import { nextDraftRowId } from './mcp-preset-templates.js'

export interface DesktopMcpServer {
  readonly id: string
  readonly serverName: string
  readonly connectionId?: string
  readonly connectorType?: string
  readonly accountId?: string
  readonly verifiedAccountSummary?: string | null
  readonly systemCategory?: ConnectorSystemCategory
  readonly configState?: 'saved' | 'pending_restart'
  readonly runtimeState?: 'verified_active' | 'running_legacy_config' | 'unavailable'
  readonly authState?: 'authorized' | 'reauth_required' | 'unauthorized' | 'revoked'
  readonly permissionTier?: 'read_only' | 'draft_write' | 'execute'
  readonly boundKnowledgeBaseIds?: readonly string[]
  readonly affectedExpertIds?: readonly string[]
  readonly affectedWorkflowSlugs?: readonly string[]
  readonly transport: 'stdio' | 'streamable-http'
  readonly state: 'saved' | 'mounted' | 'saved-no-tools'
  readonly tools: readonly string[]
  readonly displayName?: string
  readonly expandTemplates?: boolean
  readonly credentialRefs?: readonly string[]
  readonly boundKnowledgeBaseId?: string | null
  readonly allowFeedbackWithReadonly?: boolean
  readonly editableConfig?: McpEditableConfig
  readonly updatedAt?: string
}

export function toConnectorInstanceDTO(server: DesktopMcpServer): ConnectorInstanceDTO {
  const boundKnowledgeBaseIds = server.boundKnowledgeBaseIds
    ?? (server.boundKnowledgeBaseId != null && server.boundKnowledgeBaseId !== '' ? [server.boundKnowledgeBaseId] : [])
  return {
    connectionId: server.connectionId ?? server.id,
    connectorType: server.connectorType ?? server.serverName,
    systemCategory: server.systemCategory ?? inferConnectorSystemCategory(server),
    displayName: server.displayName ?? server.serverName,
    verifiedAccountSummary: server.verifiedAccountSummary ?? null,
    configState: server.configState ?? (server.state === 'saved' ? 'pending_restart' : 'saved'),
    authState: server.authState ?? 'unauthorized',
    runtimeState: server.runtimeState ?? (server.state === 'mounted' ? 'verified_active' : 'unavailable'),
    permissionTier: server.permissionTier ?? 'read_only',
    boundKnowledgeBaseIds,
    affectedExpertIds: server.affectedExpertIds ?? [],
    affectedWorkflowSlugs: server.affectedWorkflowSlugs ?? [],
  }
}

export type DesktopMcpCatalog =
  | { readonly state: 'read'; readonly servers: readonly DesktopMcpServer[]; readonly mountNote: string }
  | { readonly state: 'unavailable'; readonly code: string }

function parseEditableHeaderEntry(input: unknown): McpEditableHeaderEntry | null {
  if (!isRecord(input) || typeof input.name !== 'string' || input.name === '') return null
  if (input.value !== undefined && typeof input.value !== 'string') return null
  if (input.credentialRef !== undefined && typeof input.credentialRef !== 'string') return null
  if (input.configured !== undefined && typeof input.configured !== 'boolean') return null
  return {
    name: input.name,
    ...(input.value === undefined ? {} : { value: input.value }),
    ...(input.credentialRef === undefined ? {} : { credentialRef: input.credentialRef }),
    ...(input.configured === undefined ? {} : { configured: input.configured }),
  }
}

function parseEditableConfig(input: unknown): McpEditableConfig | null {
  if (!isRecord(input)) return null
  if (input.transport === 'stdio') {
    if (typeof input.command !== 'string'
      || !Array.isArray(input.args) || !input.args.every((a) => typeof a === 'string')
      || typeof input.cwd !== 'string'
      || !Array.isArray(input.envKeys) || !input.envKeys.every((k) => typeof k === 'string')
      || !Array.isArray(input.additionalWritableRoots)
      || !input.additionalWritableRoots.every((r) => typeof r === 'string')) {
      return null
    }
    return {
      transport: 'stdio',
      command: input.command,
      args: input.args as readonly string[],
      cwd: input.cwd,
      envKeys: input.envKeys as readonly string[],
      additionalWritableRoots: input.additionalWritableRoots as readonly string[],
    }
  }
  if (input.transport === 'streamable-http') {
    if (typeof input.url !== 'string' || !Array.isArray(input.headerEntries)) return null
    const headerEntries: McpEditableHeaderEntry[] = []
    for (const raw of input.headerEntries) {
      const parsed = parseEditableHeaderEntry(raw)
      if (parsed === null) return null
      headerEntries.push(parsed)
    }
    return { transport: 'streamable-http', url: input.url, headerEntries }
  }
  return null
}

function parseMcpServer(input: unknown): DesktopMcpServer | null {
  if (!isRecord(input)
    || typeof input.id !== 'string' || input.id === ''
    || typeof input.serverName !== 'string' || input.serverName === ''
    || (input.transport !== 'stdio' && input.transport !== 'streamable-http')
    || (input.state !== 'saved' && input.state !== 'mounted' && input.state !== 'saved-no-tools')
    || !Array.isArray(input.tools) || !input.tools.every((tool) => typeof tool === 'string')) return null
  const displayName = typeof input.displayName === 'string' && input.displayName !== '' ? input.displayName : undefined
  const expandTemplates = typeof input.expandTemplates === 'boolean' ? input.expandTemplates : undefined
  const credentialRefs = Array.isArray(input.credentialRefs) && input.credentialRefs.every((r) => typeof r === 'string')
    ? (input.credentialRefs as readonly string[])
    : undefined
  const boundKnowledgeBaseId = input.boundKnowledgeBaseId === null || typeof input.boundKnowledgeBaseId === 'string'
    ? input.boundKnowledgeBaseId
    : undefined
  const allowFeedbackWithReadonly = typeof input.allowFeedbackWithReadonly === 'boolean'
    ? input.allowFeedbackWithReadonly
    : undefined
  const editableConfig = input.editableConfig === undefined ? undefined : (parseEditableConfig(input.editableConfig) ?? undefined)
  const updatedAt = typeof input.updatedAt === 'string' && input.updatedAt !== '' ? input.updatedAt : undefined
  const connectionId = typeof input.connectionId === 'string' && input.connectionId !== '' ? input.connectionId : undefined
  const connectorType = typeof input.connectorType === 'string' && input.connectorType !== '' ? input.connectorType : undefined
  const accountId = typeof input.accountId === 'string' && input.accountId !== '' ? input.accountId : undefined
  const verifiedAccountSummary = input.verifiedAccountSummary === null || typeof input.verifiedAccountSummary === 'string'
    ? input.verifiedAccountSummary : undefined
  const systemCategory = isConnectorSystemCategory(input.systemCategory) ? input.systemCategory : undefined
  const configState = input.configState === 'saved' || input.configState === 'pending_restart' ? input.configState : undefined
  const runtimeState = input.runtimeState === 'verified_active' || input.runtimeState === 'running_legacy_config' || input.runtimeState === 'unavailable'
    ? input.runtimeState : undefined
  const authState = input.authState === 'authorized' || input.authState === 'reauth_required'
    || input.authState === 'unauthorized' || input.authState === 'revoked' ? input.authState : undefined
  const permissionTier = input.permissionTier === 'read_only' || input.permissionTier === 'draft_write' || input.permissionTier === 'execute'
    ? input.permissionTier : undefined
  const stringArray = (value: unknown): readonly string[] | undefined =>
    Array.isArray(value) && value.every((item) => typeof item === 'string') ? value as readonly string[] : undefined
  const boundKnowledgeBaseIds = input.boundKnowledgeBaseIds === undefined ? undefined : stringArray(input.boundKnowledgeBaseIds)
  if (input.boundKnowledgeBaseIds !== undefined && boundKnowledgeBaseIds === undefined) return null
  const affectedExpertIds = input.affectedExpertIds === undefined ? undefined : stringArray(input.affectedExpertIds)
  if (input.affectedExpertIds !== undefined && affectedExpertIds === undefined) return null
  const affectedWorkflowSlugs = input.affectedWorkflowSlugs === undefined ? undefined : stringArray(input.affectedWorkflowSlugs)
  if (input.affectedWorkflowSlugs !== undefined && affectedWorkflowSlugs === undefined) return null
  return {
    id: input.id,
    serverName: input.serverName,
    ...(connectionId === undefined ? {} : { connectionId }),
    ...(connectorType === undefined ? {} : { connectorType }),
    ...(accountId === undefined ? {} : { accountId }),
    ...(verifiedAccountSummary === undefined ? {} : { verifiedAccountSummary }),
    ...(systemCategory === undefined ? {} : { systemCategory }),
    ...(configState === undefined ? {} : { configState }),
    ...(runtimeState === undefined ? {} : { runtimeState }),
    ...(authState === undefined ? {} : { authState }),
    ...(permissionTier === undefined ? {} : { permissionTier }),
    ...(boundKnowledgeBaseIds === undefined ? {} : { boundKnowledgeBaseIds }),
    ...(affectedExpertIds === undefined ? {} : { affectedExpertIds }),
    ...(affectedWorkflowSlugs === undefined ? {} : { affectedWorkflowSlugs }),
    transport: input.transport,
    state: input.state,
    tools: input.tools as readonly string[],
    ...(displayName === undefined ? {} : { displayName }),
    ...(expandTemplates === undefined ? {} : { expandTemplates }),
    ...(credentialRefs === undefined ? {} : { credentialRefs }),
    ...(boundKnowledgeBaseId === undefined ? {} : { boundKnowledgeBaseId }),
    ...(allowFeedbackWithReadonly === undefined ? {} : { allowFeedbackWithReadonly }),
    ...(editableConfig === undefined ? {} : { editableConfig }),
    ...(updatedAt === undefined ? {} : { updatedAt }),
  }
}

export async function readDesktopMcpServers(): Promise<DesktopMcpCatalog> {
  try {
    const response = await fetch('/.sage/extensions/mcp', {
      method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json().catch(() => undefined)
    if (!isRecord(result)) return { state: 'unavailable', code: 'mcp-read-malformed' }
    if (result.state === 'read' && Array.isArray(result.servers) && typeof result.mountNote === 'string') {
      const servers: DesktopMcpServer[] = []
      for (const entry of result.servers) {
        const parsed = parseMcpServer(entry)
        if (parsed === null) return { state: 'unavailable', code: 'mcp-read-malformed' }
        servers.push(parsed)
      }
      return { state: 'read', servers, mountNote: result.mountNote }
    }
    return { state: 'unavailable', code: typeof result.code === 'string' && result.code !== '' ? result.code : 'mcp-store-unavailable' }
  } catch {
    return { state: 'unavailable', code: 'mcp-store-unavailable' }
  }
}

export type DesktopMcpWriteRequest = McpRouteWriteRequest

export type DesktopMcpWriteOutcome =
  | { readonly kind: 'saved'; readonly server: DesktopMcpServer; readonly restartRequired?: boolean; readonly createdBaseId?: string; readonly recoveredAfterTimeout?: boolean; readonly operationSteps?: readonly OperationStepReceipt[] }
  | { readonly kind: 'deleted'; readonly id: string }
  | { readonly kind: 'probed'; readonly result: McpProbeResultView }
  | { readonly kind: 'restarting' }
  | { readonly kind: 'oauth-authorized'; readonly serverName: string; readonly credentialRef: string; readonly resource: string; readonly expiresAt: string | null }
  | { readonly kind: 'revoked'; readonly serverName: string; readonly remote: 'revoked' | 'unavailable' | 'failed'; readonly local: 'cleared' | 'vault-only'; readonly code?: string; readonly operationSteps?: readonly OperationStepReceipt[] }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unavailable'; readonly code: string }

export interface WriteDesktopMcpOptions {
  readonly previousUpdatedAt?: string
  readonly reconcileAttempts?: number
  readonly reconcileIntervalMs?: number
  readonly now?: () => number
  readonly sleep?: (ms: number) => Promise<void>
}

function parseProbeResult(input: unknown): McpProbeResultView | null {
  if (!isRecord(input) || typeof input.ok !== 'boolean' || typeof input.durationMs !== 'number' || !Number.isFinite(input.durationMs)) {
    return null
  }
  const stage = input.stage === 'connect' || input.stage === 'list' ? input.stage : undefined
  const message = typeof input.message === 'string' ? input.message : undefined
  const toolNames = Array.isArray(input.toolNames) && input.toolNames.every((n) => typeof n === 'string')
    ? (input.toolNames as readonly string[])
    : undefined
  const truncated = typeof input.truncated === 'boolean' ? input.truncated : undefined
  return {
    ok: input.ok,
    durationMs: input.durationMs,
    ...(stage === undefined ? {} : { stage }),
    ...(message === undefined ? {} : { message }),
    ...(toolNames === undefined ? {} : { toolNames }),
    ...(truncated === undefined ? {} : { truncated }),
  }
}

function isTimeoutError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const name = (error as { readonly name?: unknown }).name
  return name === 'TimeoutError' || name === 'AbortError'
}

type DesktopMcpSaveRequest = Extract<DesktopMcpWriteRequest, { readonly action: 'save' }>

function matchesSavedMcpServer(
  candidate: DesktopMcpServer,
  request: DesktopMcpSaveRequest,
  startedAtMs: number,
  previousUpdatedAt: string | undefined,
): boolean {
  if (candidate.serverName !== request.serverName || candidate.transport !== request.transport) return false
  if (request.transport === 'streamable-http' && candidate.editableConfig?.transport === 'streamable-http') {
    if (candidate.editableConfig.url !== request.url) return false
  }
  if (request.transport === 'stdio' && candidate.editableConfig?.transport === 'stdio') {
    if (candidate.editableConfig.command !== request.command) return false
  }
  if (candidate.updatedAt === undefined) return false
  if (previousUpdatedAt !== undefined) return candidate.updatedAt !== previousUpdatedAt
  const parsedMs = Date.parse(candidate.updatedAt)
  return Number.isFinite(parsedMs) && parsedMs >= startedAtMs - 1_000
}

async function reconcileTimedOutMcpSave(
  request: DesktopMcpSaveRequest,
  startedAtMs: number,
  options?: WriteDesktopMcpOptions,
): Promise<DesktopMcpWriteOutcome> {
  const attempts = Math.max(1, options?.reconcileAttempts ?? 4)
  const intervalMs = Math.max(0, options?.reconcileIntervalMs ?? 1_500)
  const sleep = options?.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) }))
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0 && intervalMs > 0) await sleep(intervalMs)
    const catalog = await readDesktopMcpServers()
    if (catalog.state !== 'read') continue
    const matched = catalog.servers.find((candidate) =>
      matchesSavedMcpServer(candidate, request, startedAtMs, options?.previousUpdatedAt))
    if (matched !== undefined) {
      return {
        kind: 'saved',
        server: matched,
        restartRequired: true,
        recoveredAfterTimeout: true,
      }
    }
  }
  return { kind: 'unavailable', code: 'mcp-save-timeout' }
}

export async function writeDesktopMcp(
  request: DesktopMcpWriteRequest,
  options?: WriteDesktopMcpOptions,
): Promise<DesktopMcpWriteOutcome> {
  const startedAtMs = (options?.now ?? Date.now)()
  try {
    const response = await fetch('/.sage/extensions/mcp', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store', signal: AbortSignal.timeout(SAGE_REQUEST_TIMEOUT_MS),
    })
    const result: unknown = await response.json().catch(() => undefined)
    if (!isRecord(result)) return { kind: 'unavailable', code: 'mcp-store-unavailable' }
    if (result.state === 'saved') {
      const server = parseMcpServer(result.server)
      if (server === null) return { kind: 'unavailable', code: 'mcp-read-malformed' }
      const operationSteps = result.operationSteps === undefined ? undefined : parseOperationStepReceipts(result.operationSteps)
      if (result.operationSteps !== undefined && operationSteps === null) return { kind: 'unavailable', code: 'mcp-receipt-malformed' }
      return {
        kind: 'saved',
        server,
        ...(typeof result.restartRequired === 'boolean' ? { restartRequired: result.restartRequired } : {}),
        ...(typeof result.createdBaseId === 'string' ? { createdBaseId: result.createdBaseId } : {}),
        ...(operationSteps === undefined || operationSteps === null ? {} : { operationSteps }),
      }
    }
    if (result.state === 'deleted' && typeof result.id === 'string') return { kind: 'deleted', id: result.id }
    if (result.state === 'probed') {
      const probe = parseProbeResult(result.result)
      return probe === null ? { kind: 'unavailable', code: 'mcp-probe-unreadable' } : { kind: 'probed', result: probe }
    }
    if (result.state === 'restarting') return { kind: 'restarting' }
    if (result.state === 'oauth-authorized'
      && typeof result.serverName === 'string'
      && typeof result.credentialRef === 'string'
      && typeof result.resource === 'string') {
      return {
        kind: 'oauth-authorized',
        serverName: result.serverName,
        credentialRef: result.credentialRef,
        resource: result.resource,
        expiresAt: typeof result.expiresAt === 'string' ? result.expiresAt : null,
      }
    }
    if (result.state === 'revoked'
      && typeof result.serverName === 'string'
      && (result.remote === 'revoked' || result.remote === 'unavailable' || result.remote === 'failed')
      && (result.local === 'cleared' || result.local === 'vault-only')) {
      const operationSteps = result.operationSteps === undefined ? undefined : parseOperationStepReceipts(result.operationSteps)
      if (result.operationSteps !== undefined && operationSteps === null) return { kind: 'unavailable', code: 'mcp-receipt-malformed' }
      return {
        kind: 'revoked',
        serverName: result.serverName,
        remote: result.remote,
        local: result.local,
        ...(typeof result.code === 'string' && result.code !== '' ? { code: result.code } : {}),
        ...(operationSteps === undefined || operationSteps === null ? {} : { operationSteps }),
      }
    }
    const code = typeof result.code === 'string' && result.code !== '' ? result.code : 'mcp-store-unavailable'
    if (result.state === 'refused' || result.state === 'unavailable') return { kind: result.state, code }
    return { kind: 'unavailable', code }
  } catch (error) {
    if (request.action === 'save' && isTimeoutError(error)) {
      return reconcileTimedOutMcpSave(request, startedAtMs, options)
    }
    if (isTimeoutError(error)) {
      if (request.action === 'oauth-revoke') return { kind: 'unavailable', code: 'mcp-revoke-timeout' }
      if (request.action === 'delete') return { kind: 'unavailable', code: 'mcp-delete-timeout' }
    }
    return { kind: 'unavailable', code: 'mcp-store-unavailable' }
  }
}

export async function reconcileMcpSaveOutcome(
  request: DesktopMcpSaveRequest,
  previousUpdatedAt?: string,
): Promise<{ readonly settled: boolean; readonly message: string; readonly restartRequired?: boolean }> {
  const catalog = await readDesktopMcpServers()
  if (catalog.state !== 'read') {
    return { settled: false, message: '暂无法读取连接列表以核对落盘状态，请稍后再试。' }
  }
  const matched = catalog.servers.find((candidate) =>
    matchesSavedMcpServer(candidate, request, Date.now(), previousUpdatedAt))
  if (matched !== undefined) {
    return {
      settled: true,
      restartRequired: matched.state !== 'mounted',
      message: `已核对连接列表：${matched.displayName ?? matched.serverName} 已落盘。`,
    }
  }
  return {
    settled: false,
    message: '核对连接列表未发现该配置变更；请确认参数后使用「仅重试保存」。',
  }
}

export async function restartDesktopMcpHost(force = false): Promise<{ readonly ok: boolean; readonly code?: string }> {
  const outcome = await writeDesktopMcp({ action: 'restart-host', force })
  if (outcome.kind === 'restarting') return { ok: true }
  return { ok: false, code: outcome.kind === 'refused' || outcome.kind === 'unavailable' ? outcome.code : 'mcp-store-unavailable' }
}

export async function authorizeDesktopMcpOAuth(input: {
  readonly serverName: string
  readonly url: string
  readonly clientId?: string
  readonly scope?: string
}): Promise<DesktopMcpWriteOutcome> {
  return writeDesktopMcp({
    action: 'oauth-start',
    serverName: input.serverName.trim(),
    url: input.url.trim(),
    ...(input.clientId !== undefined && input.clientId.trim() !== '' ? { clientId: input.clientId.trim() } : {}),
    ...(input.scope !== undefined && input.scope.trim() !== '' ? { scope: input.scope.trim() } : {}),
  })
}

/** T-W2-02: revoke local credentials first; the remote axis returns its own honest state. */
export async function revokeDesktopMcpOAuth(serverName: string): Promise<DesktopMcpWriteOutcome> {
  return writeDesktopMcp({ action: 'oauth-revoke', serverName: serverName.trim() })
}

export async function probeDesktopMcpServer(server: DesktopMcpServer): Promise<McpProbeResultView | { readonly ok: false; readonly message: string; readonly durationMs: number }> {
  const draft = mcpServerToFormV2Draft(server)
  const outcome = await writeDesktopMcp(mcpFormV2DraftToWriteRequest('probe', draft))
  if (outcome.kind === 'probed') return outcome.result
  return { ok: false, message: outcome.kind === 'refused' || outcome.kind === 'unavailable' ? outcome.code : 'mcp-probe-unavailable', durationMs: 0 }
}

export function resolveKnownMcpPresetRef(serverName: string): 'kb-agent-qa' | 'kb-nativo' | 'content-audit' | undefined {
  const key = serverName.trim().toLowerCase().replaceAll('-', '_')
  if (key === 'kb_agent_qa' || key.startsWith('kb_agent_qa_')) return 'kb-agent-qa'
  if (key === 'kb_nativo' || key.startsWith('kb_nativo_')) return 'kb-nativo'
  if (key === 'content_audit' || key.startsWith('content_audit_') || key === 'audit_brand_content') return 'content-audit'
  return undefined
}

export function mcpServerToFormV2Draft(server: DesktopMcpServer): McpFormV2Draft {
  const cfg = server.editableConfig
  const identity = {
    ...(server.connectorType === undefined ? {} : { connectorType: server.connectorType }),
    ...(server.accountId === undefined ? {} : { accountId: server.accountId }),
    ...(server.permissionTier === 'read_only' || server.permissionTier === 'draft_write'
      ? { permissionTier: server.permissionTier }
      : {}),
  }
  if (cfg?.transport === 'stdio') {
    return {
      serverName: server.serverName,
      displayName: server.displayName ?? server.serverName,
      ...identity,
      transport: 'stdio',
      command: cfg.command,
      args: [...cfg.args],
      cwd: cfg.cwd,
      env: cfg.envKeys.map((name) => ({ id: nextDraftRowId(), name, value: '', configured: true })),
      envMode: 'preserve',
      additionalWritableRoots: [...cfg.additionalWritableRoots],
      url: '',
      headers: [],
      autoCreateKnowledgeBase: server.boundKnowledgeBaseId == null,
    }
  }
  if (cfg?.transport === 'streamable-http') {
    return {
      serverName: server.serverName,
      displayName: server.displayName ?? server.serverName,
      ...identity,
      transport: 'streamable-http',
      command: '',
      args: [],
      cwd: '',
      env: [],
      envMode: 'preserve',
      additionalWritableRoots: [],
      url: cfg.url,
      headers: cfg.headerEntries.map((entry): McpHeaderRowDraft => ({
        id: nextDraftRowId(),
        name: entry.name,
        value: entry.value ?? '',
        credentialRef: entry.credentialRef ?? null,
        configured: entry.configured === true,
      })),
      autoCreateKnowledgeBase: server.boundKnowledgeBaseId == null,
    }
  }
  return {
    serverName: server.serverName,
    displayName: server.displayName ?? server.serverName,
    ...identity,
    transport: server.transport,
    command: '',
    args: [],
    cwd: '',
    env: [],
    envMode: 'preserve',
    additionalWritableRoots: [],
    url: '',
    headers: [],
    autoCreateKnowledgeBase: server.boundKnowledgeBaseId == null,
  }
}

export function mcpFormV2DraftToWriteRequest(
  action: 'save' | 'probe',
  draft: McpFormV2Draft,
): DesktopMcpWriteRequest {
  const displayName = draft.displayName.trim()
  const credentialWrites: Record<string, string> = {}
  const identity = action === 'save'
    ? {
      ...(draft.connectorType === undefined || draft.connectorType.trim() === '' ? {} : { connectorType: draft.connectorType.trim() }),
      ...(draft.accountId === undefined || draft.accountId.trim() === '' ? {} : { accountId: draft.accountId.trim() }),
      ...(draft.permissionTier === undefined ? {} : { permissionTier: draft.permissionTier }),
    }
    : {}

  if (draft.transport === 'stdio') {
    const env: Record<string, string> = {}
    for (const row of draft.envMode === 'replace' ? draft.env : []) {
      const key = row.name.trim()
      if (key === '') continue
      const val = row.value
      if (row.credentialRef != null && row.credentialRef !== '') {
        env[key] = `\${credential:${row.credentialRef}}`
        if (val !== '') credentialWrites[row.credentialRef] = val
      } else {
        env[key] = val
      }
    }
    const base = {
      action,
      serverName: draft.serverName.trim(),
      transport: 'stdio' as const,
      command: draft.command.trim(),
      args: draft.args,
      ...(draft.cwd.trim() === '' ? {} : { cwd: draft.cwd.trim() }),
      ...(draft.envMode === 'replace' ? { env } : {}),
      ...(draft.additionalWritableRoots.length === 0 ? {} : { additionalWritableRoots: draft.additionalWritableRoots }),
      ...(displayName === '' ? {} : { displayName }),
      ...(Object.keys(credentialWrites).length === 0 ? {} : { credentialWrites }),
      ...identity,
    }
    if (action === 'probe') return base
    const presetRef = resolveKnownMcpPresetRef(draft.serverName)
    return {
      ...base,
      action: 'save',
      ...(draft.autoCreateKnowledgeBase
        ? {
          autoCreateKnowledgeBase: {
            name: displayName || draft.serverName.trim(),
            ...(presetRef === undefined ? {} : { recommendedPresetRef: presetRef }),
            bindRecommendedExperts: true,
          },
        }
        : {}),
    }
  }

  const headers: Record<string, string> = {}
  for (const row of draft.headers) {
    const key = row.name.trim()
    if (key === '') continue
    const val = row.value.trim()
    if (row.credentialRef != null && row.credentialRef !== '') {
      headers[key] = `\${credential:${row.credentialRef}}`
      if (val !== '') credentialWrites[row.credentialRef] = val
    } else if (val !== '') {
      headers[key] = val
    }
  }
  const base = {
    action,
    serverName: draft.serverName.trim(),
    transport: 'streamable-http' as const,
    url: draft.url.trim(),
    ...(Object.keys(headers).length === 0 ? {} : { headers }),
    ...(displayName === '' ? {} : { displayName }),
    ...(Object.keys(credentialWrites).length === 0 ? {} : { credentialWrites }),
    ...identity,
  }
  if (action === 'probe') return base
  const presetRef = resolveKnownMcpPresetRef(draft.serverName)
  return {
    ...base,
    action: 'save',
    ...(draft.autoCreateKnowledgeBase
      ? {
        autoCreateKnowledgeBase: {
          name: displayName || draft.serverName.trim(),
          ...(presetRef === undefined ? {} : { recommendedPresetRef: presetRef }),
          bindRecommendedExperts: true,
        },
      }
      : {}),
  }
}
