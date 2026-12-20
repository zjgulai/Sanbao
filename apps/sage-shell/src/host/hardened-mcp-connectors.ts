/**
 * Hardened Host MCP connector installer (`SAGE-W1-03`, `ADR-0666`).
 *
 * Replaces upstream `@deepseek-ai/dsh-mcp-client` rows at boot with Sage's hardened
 * transport behind `mcp-governance-bridge`, preserving `mcp-client-*` rows, the Host
 * approval pre-execute hook, `mcp__<server>__<tool>` names, and the SQLite audit ledger.
 */
import { isRecord } from '../base/record.js'
import { normalizeProductSlug } from '../base/mcp-universal-contract.js'
import { openMcpAuditLedger, type McpAuditLedger } from './mcp-audit-ledger.js'
import {
  MCP_CLIENT_PLUGIN,
  extractHardenedMcpRows,
  publicToolName,
  resolveHardenedTransport,
  type CredentialProviderLike,
  type HardenedMcpConfig,
  type HardenedMcpRow,
} from './hardened-mcp-config.js'
import {
  connectHardenedMcp,
  loadToolDefinitionFactory,
  type ConnectedMcp,
  type ToolDefinitionFactory,
} from './hardened-mcp-clients.js'
import { createMcpGovernanceBridge, type McpGovernanceBridge } from './mcp-governance-bridge.js'

export { MCP_CLIENT_PLUGIN, extractHardenedMcpRows, publicToolName, resolveHardenedTransport }
export type { HardenedMcpConfig, HardenedMcpRow, ToolDefinitionFactory }

export interface HardenedMcpInstallSummary {
  readonly id: string
  readonly serverName: string
  readonly toolCount: number
  readonly tools: readonly string[]
}

export interface HardenedMcpFailure {
  readonly id: string
  readonly serverName?: string
  readonly code: string
  readonly message: string
}

export interface HardenedMcpInstaller {
  readonly installed: readonly HardenedMcpInstallSummary[]
  readonly failures: readonly HardenedMcpFailure[]
  reconcile(): Promise<void>
  dispose(): Promise<void>
}

export interface HardenedMcpHostContext {
  get(name: string): unknown
  provide?(name: string, value: unknown): unknown
  readonly tools?: unknown
  readonly logger?: { warn?(message: string): void }
}

export interface InstallHardenedMcpOptions {
  readonly sageRoot: string
  readonly rows: readonly HardenedMcpRow[]
  readonly profileDir?: string
  readonly allowPrivateNetwork?: boolean
  readonly authorizedWorkspaceRoots?: readonly string[]
  readonly activeWorkspaceRoot?: string
  readonly resolvedPath?: string
  readonly homeDir?: string
  readonly tmpDir?: string
  readonly connectTimeoutMs?: number
  readonly signal?: AbortSignal
  readonly toolDefinitionFactory?: ToolDefinitionFactory
}

function resolveToolRegistry(ctx: HardenedMcpHostContext): { register(definition: unknown): () => void } | null {
  const candidate = ctx.tools ?? ctx.get('tools')
  if (candidate === null || typeof candidate !== 'object') return null
  const register = (candidate as { readonly register?: unknown }).register
  if (typeof register !== 'function') return null
  return {
    register(definition) {
      const dispose = (register as (def: unknown) => unknown).call(candidate, definition)
      return typeof dispose === 'function' ? dispose as () => void : () => undefined
    },
  }
}

function connectSignal(options: InstallHardenedMcpOptions): AbortSignal {
  if (options.signal !== undefined) return options.signal
  const timeout = options.connectTimeoutMs ?? 12_000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('mcp-connect-timeout')), Math.max(1, timeout))
  timer.unref?.()
  return controller.signal
}

function errorCodeOf(error: unknown): string {
  if (isRecord(error) && typeof error.code === 'string' && error.code !== '') return error.code
  const message = error instanceof Error ? error.message : String(error)
  const match = /^(?:ERR_[A-Z0-9_]+|mcp-[a-z0-9-]+)/u.exec(message)
  return match?.[0] ?? 'mcp-connector-failed'
}

function errorMessageOf(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 512)
}

async function invokeHardenedTool(
  bridge: McpGovernanceBridge,
  namespacedName: string,
  args: unknown,
  execution: unknown,
): Promise<unknown> {
  const exec = isRecord(execution) ? execution : {}
  const agent = isRecord(exec.agent) ? exec.agent : undefined
  const sessionId = typeof agent?.id === 'string' && agent.id !== '' ? agent.id : 'session-unbound'
  const turnId = typeof exec.rootCallId === 'string' && exec.rootCallId !== ''
    ? exec.rootCallId
    : typeof exec.callId === 'string' && exec.callId !== ''
      ? exec.callId
      : 'turn-unbound'
  const callId = typeof exec.callId === 'string' && exec.callId !== '' ? exec.callId : undefined
  const signal = isRecord(exec.signal) && typeof exec.signal.aborted === 'boolean'
    ? exec.signal as unknown as AbortSignal
    : undefined
  const invocation = await bridge.invokeTool({
    namespacedName,
    args: isRecord(args) ? args as Record<string, unknown> : {},
    matterId: sessionId,
    sessionId,
    turnId,
    ...(callId === undefined ? {} : { callId }),
    ...(signal === undefined ? {} : { signal }),
  })
  if (invocation.ok) {
    const structuredContent = isRecord(invocation.rawResult) && invocation.rawResult.structuredContent !== undefined
      ? invocation.rawResult.structuredContent
      : undefined
    return {
      content: [{ type: 'text', text: invocation.modelText }],
      ...(structuredContent === undefined ? {} : { structuredContent }),
    }
  }
  return {
    isError: true,
    content: [{ type: 'text', text: `${invocation.code ?? 'mcp-tool-failed'}: ${invocation.modelText}` }],
  }
}

export async function installHardenedMcpConnectors(
  ctx: HardenedMcpHostContext,
  options: InstallHardenedMcpOptions,
): Promise<HardenedMcpInstaller> {
  const installed: HardenedMcpInstallSummary[] = []
  const failures: HardenedMcpFailure[] = []
  const toolDisposers: Array<() => void> = []
  const closers: Array<() => Promise<void>> = []
  const knownSecrets = new Set<string>()
  const registry = resolveToolRegistry(ctx)
  if (registry === null) {
    for (const row of options.rows) {
      failures.push({ id: row.id, serverName: row.config.serverName, code: 'mcp-tools-registry-unavailable', message: 'Host tools registry is unavailable' })
    }
    return { installed, failures, reconcile: async () => undefined, dispose: async () => undefined }
  }
  let ledger: McpAuditLedger
  try {
    ledger = openMcpAuditLedger({ sageRoot: options.sageRoot })
  } catch (error) {
    const code = errorCodeOf(error)
    const message = errorMessageOf(error)
    for (const row of options.rows) failures.push({ id: row.id, serverName: row.config.serverName, code, message })
    return { installed, failures, reconcile: async () => undefined, dispose: async () => undefined }
  }
  const factory = options.toolDefinitionFactory ?? await loadToolDefinitionFactory(options.profileDir)
  const credentials = ctx.get('credentials') as CredentialProviderLike | undefined
  const bridge = createMcpGovernanceBridge({
    sageRoot: options.sageRoot,
    authorizedWorkspaceRoots: options.authorizedWorkspaceRoots ?? [],
    ...(options.activeWorkspaceRoot === undefined ? {} : { activeWorkspaceRoot: options.activeWorkspaceRoot }),
    // Host `tools/pre-execute` approval runs before this bridge is reached; write/unannotated
    // mcp__ calls were already user-approved there, so the bridge only records the decision.
    requestApproval: async () => 'allow',
    onAuditRecord: (record) => { ledger.record(record, [...knownSecrets]) },
  })
  ctx.provide?.('sageMcpGovernanceBridge', {
    isTurnTainted: (sessionId: string, turnId: string) => bridge.isTurnTainted(sessionId, turnId),
  })
  const installedIds = new Set<string>()
  const mountedServerNames = new Set<string>()
  const duplicateIds = new Set<string>()
  const installRow = async (row: HardenedMcpRow, signal: AbortSignal): Promise<void> => {
    const serverName = row.config.serverName
    if (installedIds.has(row.id) || duplicateIds.has(row.id)) return
    if (mountedServerNames.has(serverName)) {
      duplicateIds.add(row.id)
      failures.push({ id: row.id, serverName, code: 'mcp-server-name-duplicate', message: `duplicate serverName ${serverName}` })
      return
    }
    let connected: ConnectedMcp | null = null
    const connectorDisposers: Array<() => void> = []
    try {
      const resolved = await resolveHardenedTransport(row.config, credentials, knownSecrets)
      connected = await connectHardenedMcp(resolved, {
        sageRoot: options.sageRoot,
        ...(options.allowPrivateNetwork === true ? { allowPrivateNetwork: true } : {}),
        ...(options.resolvedPath === undefined ? {} : { resolvedPath: options.resolvedPath }),
        ...(options.homeDir === undefined ? {} : { homeDir: options.homeDir }),
        ...(options.tmpDir === undefined ? {} : { tmpDir: options.tmpDir }),
        signal,
        knownSecrets,
      })
      const descriptors = await bridge.registerConnector({
        productSlug: normalizeProductSlug(serverName),
        tier: 'L0-UNIVERSAL',
        client: connected.port,
        unannotatedToolFallback: 'require-approval',
      })
      const publicNames: string[] = []
      try {
        for (const descriptor of descriptors) {
          const name = publicToolName(serverName, descriptor.rawName)
          const definition = factory(ctx, {
            name,
            rawName: descriptor.rawName,
            description: descriptor.description ?? '',
            inputSchema: descriptor.inputSchema,
            call: async (args, execution) => invokeHardenedTool(bridge, descriptor.namespacedName, args, execution),
          })
          connectorDisposers.push(registry.register(definition))
          publicNames.push(name)
        }
      } catch (error) {
        for (const dispose of connectorDisposers.splice(0)) {
          try { dispose() } catch { /* rollback */ }
        }
        throw error
      }
      toolDisposers.push(...connectorDisposers)
      closers.push(connected.close)
      connected = null
      installedIds.add(row.id)
      mountedServerNames.add(serverName)
      const prevFailureIdx = failures.findIndex((item) => item.id === row.id)
      if (prevFailureIdx >= 0) failures.splice(prevFailureIdx, 1)
      installed.push({ id: row.id, serverName, toolCount: publicNames.length, tools: publicNames })
    } catch (error) {
      if (connected !== null) await connected.close().catch(() => undefined)
      const failure: HardenedMcpFailure = { id: row.id, serverName, code: errorCodeOf(error), message: errorMessageOf(error) }
      const prevFailureIdx = failures.findIndex((item) => item.id === row.id)
      if (prevFailureIdx >= 0) failures[prevFailureIdx] = failure
      else failures.push(failure)
    }
  }
  const initialSignal = connectSignal(options)
  for (const row of options.rows) {
    await installRow(row, initialSignal)
  }
  let reconciling: Promise<void> | null = null
  let disposed = false
  return {
    installed,
    failures,
    reconcile: async () => {
      if (disposed) return
      if (reconciling !== null) return reconciling
      reconciling = (async () => {
        const { signal: _ignoredSignal, ...retryOptions } = options
        const retrySignal = connectSignal(retryOptions)
        for (const row of options.rows) {
          if (disposed) break
          await installRow(row, retrySignal)
        }
      })().finally(() => { reconciling = null })
      return reconciling
    },
    dispose: async () => {
      disposed = true
      for (const dispose of toolDisposers.splice(0).reverse()) {
        try { dispose() } catch { /* best-effort */ }
      }
      await Promise.allSettled(closers.splice(0).map((close) => close()))
      try { ledger.close() } catch { /* best-effort */ }
    },
  }
}
