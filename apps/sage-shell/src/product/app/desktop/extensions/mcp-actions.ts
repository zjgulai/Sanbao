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
import { isRecord } from '../../../../base/record.js'
import { SAGE_REQUEST_TIMEOUT_MS } from '../../../contracts.js'
import type { McpFormV2Draft, McpHeaderRowDraft } from './mcp-preset-templates.js'
import { nextDraftRowId } from './mcp-preset-templates.js'

export interface DesktopMcpServer {
  readonly id: string
  readonly serverName: string
  readonly transport: 'stdio' | 'streamable-http'
  readonly state: 'saved' | 'mounted' | 'saved-no-tools'
  readonly tools: readonly string[]
  readonly displayName?: string
  readonly expandTemplates?: boolean
  readonly credentialRefs?: readonly string[]
  readonly boundKnowledgeBaseId?: string | null
  readonly allowFeedbackWithReadonly?: boolean
  readonly editableConfig?: McpEditableConfig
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
  return {
    id: input.id,
    serverName: input.serverName,
    transport: input.transport,
    state: input.state,
    tools: input.tools as readonly string[],
    ...(displayName === undefined ? {} : { displayName }),
    ...(expandTemplates === undefined ? {} : { expandTemplates }),
    ...(credentialRefs === undefined ? {} : { credentialRefs }),
    ...(boundKnowledgeBaseId === undefined ? {} : { boundKnowledgeBaseId }),
    ...(allowFeedbackWithReadonly === undefined ? {} : { allowFeedbackWithReadonly }),
    ...(editableConfig === undefined ? {} : { editableConfig }),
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
  | { readonly kind: 'saved'; readonly server: DesktopMcpServer; readonly restartRequired?: boolean; readonly createdBaseId?: string }
  | { readonly kind: 'deleted'; readonly id: string }
  | { readonly kind: 'probed'; readonly result: McpProbeResultView }
  | { readonly kind: 'restarting' }
  | { readonly kind: 'refused'; readonly code: string }
  | { readonly kind: 'unavailable'; readonly code: string }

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

export async function writeDesktopMcp(request: DesktopMcpWriteRequest): Promise<DesktopMcpWriteOutcome> {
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
      return {
        kind: 'saved',
        server,
        ...(typeof result.restartRequired === 'boolean' ? { restartRequired: result.restartRequired } : {}),
        ...(typeof result.createdBaseId === 'string' ? { createdBaseId: result.createdBaseId } : {}),
      }
    }
    if (result.state === 'deleted' && typeof result.id === 'string') return { kind: 'deleted', id: result.id }
    if (result.state === 'probed') {
      const probe = parseProbeResult(result.result)
      return probe === null ? { kind: 'unavailable', code: 'mcp-probe-unreadable' } : { kind: 'probed', result: probe }
    }
    if (result.state === 'restarting') return { kind: 'restarting' }
    const code = typeof result.code === 'string' && result.code !== '' ? result.code : 'mcp-store-unavailable'
    if (result.state === 'refused' || result.state === 'unavailable') return { kind: result.state, code }
    return { kind: 'unavailable', code }
  } catch {
    return { kind: 'unavailable', code: 'mcp-store-unavailable' }
  }
}

export async function restartDesktopMcpHost(force = false): Promise<{ readonly ok: boolean; readonly code?: string }> {
  const outcome = await writeDesktopMcp({ action: 'restart-host', force })
  if (outcome.kind === 'restarting') return { ok: true }
  return { ok: false, code: outcome.kind === 'refused' || outcome.kind === 'unavailable' ? outcome.code : 'mcp-store-unavailable' }
}

export async function probeDesktopMcpServer(server: DesktopMcpServer): Promise<McpProbeResultView | { readonly ok: false; readonly message: string; readonly durationMs: number }> {
  const draft = mcpServerToFormV2Draft(server)
  const outcome = await writeDesktopMcp(mcpFormV2DraftToWriteRequest('probe', draft))
  if (outcome.kind === 'probed') return outcome.result
  return { ok: false, message: outcome.kind === 'refused' || outcome.kind === 'unavailable' ? outcome.code : 'mcp-probe-unavailable', durationMs: 0 }
}

export function resolveKnownMcpPresetRef(serverName: string): 'kb-agent-qa' | 'kb-nativo' | undefined {
  const key = serverName.trim().toLowerCase().replaceAll('-', '_')
  if (key === 'kb_agent_qa') return 'kb-agent-qa'
  if (key === 'kb_nativo') return 'kb-nativo'
  return undefined
}

export function mcpServerToFormV2Draft(server: DesktopMcpServer): McpFormV2Draft {
  const cfg = server.editableConfig
  if (cfg?.transport === 'stdio') {
    return {
      serverName: server.serverName,
      displayName: server.displayName ?? server.serverName,
      transport: 'stdio',
      command: cfg.command,
      args: [...cfg.args],
      cwd: cfg.cwd,
      env: cfg.envKeys.map((name) => ({ id: nextDraftRowId(), name, value: '', configured: true })),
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
      transport: 'streamable-http',
      command: '',
      args: [],
      cwd: '',
      env: [],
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
    transport: server.transport,
    command: '',
    args: [],
    cwd: '',
    env: [],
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

  if (draft.transport === 'stdio') {
    const env: Record<string, string> = {}
    for (const row of draft.env) {
      const key = row.name.trim()
      if (key === '') continue
      const val = row.value.trim()
      if (row.credentialRef != null && row.credentialRef !== '') {
        env[key] = `\${credential:${row.credentialRef}}`
        if (val !== '') credentialWrites[row.credentialRef] = val
      } else if (val !== '') {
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
      ...(Object.keys(env).length === 0 ? {} : { env }),
      ...(draft.additionalWritableRoots.length === 0 ? {} : { additionalWritableRoots: draft.additionalWritableRoots }),
      ...(displayName === '' ? {} : { displayName }),
      ...(Object.keys(credentialWrites).length === 0 ? {} : { credentialWrites }),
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
