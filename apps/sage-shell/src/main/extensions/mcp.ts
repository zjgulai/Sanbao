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
 * registered tool, so a call runs the composition's standard `tools/execute` approval
 * waterfall (policy `ask`) — the catalog says so verbatim rather than implying a separate
 * MCP grant exists.
 */
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import type {
  McpAutoCreateKnowledgeBaseInput,
  McpEditableConfig,
  McpProbeResultView,
} from '../../appservice/contracts.js'
import { writeAtomicJson0600 } from '../../persistence/atomic-json-store.js'

import { LOCAL_PATCH_FILE, type SagePaths } from '../../profile/paths.js'
import { applyLocalPatchRemint, type LocalPatchWriteOutcome } from '../runtime/generation-remint.js'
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
  validateAdditionalWritableRoots,
} from './mcp-config-codec.js'
import {
  readMcpMetadata,
  removeMcpMetadata,
  upsertMcpMetadata,
  type McpConnectorMetadataEntry,
} from './mcp-metadata-store.js'

export const MCP_CLIENT_PACKAGE = '@deepseek-ai/dsh-mcp-client'
const MAX_SERVERS = 16

export type McpServerState = 'saved' | 'mounted' | 'saved-no-tools'

export interface McpServerView {
  /** The patch row id (`mcp-client-<serverName>`), also the delete handle. */
  readonly id: string
  readonly serverName: string
  readonly transport: 'stdio' | 'streamable-http'
  readonly state: McpServerState
  /** Live model-visible tool names under this server's namespace; empty until mounted. */
  readonly tools: readonly string[]
  readonly displayName?: string
  readonly expandTemplates?: boolean
  readonly credentialRefs?: readonly string[]
  readonly boundKnowledgeBaseId?: string | null
  readonly editableConfig?: McpEditableConfig
  readonly allowFeedbackWithReadonly?: boolean
}

export type McpServersStatus =
  | { readonly state: 'read', readonly servers: readonly McpServerView[], readonly mountNote: string }
  | { readonly state: 'unavailable', readonly code: string }

export type McpWriteOutcome =
  | { readonly state: 'saved', readonly server: McpServerView, readonly restartRequired?: boolean, readonly createdBaseId?: string }
  | { readonly state: 'deleted', readonly id: string }
  | { readonly state: 'probed', readonly result: McpProbeResultView }
  | { readonly state: 'restarting' }
  | { readonly state: 'refused' | 'unavailable', readonly code: string }

export interface McpStoreDeps {
  readonly sageRoot: string
  readonly paths: SagePaths
  readonly callBridge: BridgeCaller
  readonly homeDir?: string
  readonly findBoundKnowledgeBaseId?: (serverName: string) => string | null
  readonly onAutoCreateKnowledgeBase?: (serverName: string, input: McpAutoCreateKnowledgeBaseInput) => string | undefined
  readonly onServerDeleted?: (serverName: string) => void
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
    const meta = readMcpMetadata(deps.sageRoot)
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
    const boundKnowledgeBaseId = deps.findBoundKnowledgeBaseId ? deps.findBoundKnowledgeBaseId(serverName) : null
    const tools = live === null || !live.has(serverName) ? [] : (live.get(serverName) ?? [])
    const state: McpServerState = live === null || !live.has(serverName)
      ? 'saved' : tools.length === 0 ? 'saved-no-tools' : 'mounted'
    return {
      id,
      serverName,
      transport,
      state,
      tools,
      displayName: meta?.displayName ?? serverName,
      expandTemplates: config.expandTemplates === true,
      credentialRefs,
      boundKnowledgeBaseId,
      allowFeedbackWithReadonly: meta?.allowFeedbackWithReadonly ?? false,
      ...(editableConfig === undefined ? {} : { editableConfig }),
    }
  }

  // Mutations serialize: read-rows → remint → write → commit must not interleave, or a
  // slower save could commit a generation pairing rows the file no longer carries.
  let mutationQueue: Promise<void> = Promise.resolve()
  const serialize = <T>(run: () => Promise<T>): Promise<T> => {
    const result = mutationQueue.then(run, run)
    mutationQueue = result.then(() => undefined, () => undefined)
    return result
  }

  const prepareCandidate = (request: McpSaveRequest | McpProbeRequest) => {
    const built = buildMcpTransportConfig(request)
    if (built === undefined) return { ok: false as const, code: 'mcp-input-invalid' }
    if (request.displayName !== undefined) {
      const validDisplay = bounded(request.displayName, 64)
      if (validDisplay === null) return { ok: false as const, code: 'mcp-input-invalid' }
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
    }
  }

  const saveImpl = async (request: McpSaveRequest): Promise<McpWriteOutcome> => {
    const prepared = prepareCandidate(request)
    if (!prepared.ok) return { state: 'refused', code: prepared.code }

    const rows = readRows()
    if (!rows.ok) return { state: 'unavailable', code: rows.code }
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
      let answer: unknown
      try {
        answer = await deps.callBridge('credentials/set', [{ name: credName, value: credValue }])
      } catch {
        return { state: 'refused', code: 'bridge-unreachable' }
      }
      if (!isRecord(answer) || answer.ok !== true) {
        const code = isRecord(answer) && typeof answer.code === 'string' && answer.code !== ''
          ? answer.code : 'mcp-credential-write-failed'
        return { state: 'refused', code }
      }
    }

    const next = rows.rows.filter((row) => mcpRow(row)?.id !== id)
    next.push({ insert: [{ id, name: MCP_CLIENT_PACKAGE, config: prepared.wrappedConfig }] })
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
    const baseMeta = {
      serverName: prepared.serverName,
      displayName: prepared.displayName,
      credentialRefs: prepared.credentialRefs,
      ...(typeof request.allowFeedbackWithReadonly === 'boolean' ? { allowFeedbackWithReadonly: request.allowFeedbackWithReadonly } : {}),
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
    const live = await liveTools()
    const metaMap = readMetadataMap()
    const fallback: McpServerView = {
      id, serverName: prepared.serverName, transport: prepared.wrappedConfig.transport as 'stdio' | 'streamable-http',
      state: 'saved', tools: [], displayName: prepared.displayName,
    }
    return {
      state: 'saved',
      server: viewOf(id, prepared.wrappedConfig, live.ok ? live.byServer : null, metaMap) ?? fallback,
      restartRequired: !identicalPatch,
      ...(createdBaseId === undefined ? {} : { createdBaseId }),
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
        try {
          await deps.callBridge('credentials/unset', [{ name: ref }])
        } catch {
          // Best-effort credential cleanup after durable removal
        }
      }
    }

    return { state: 'deleted', id: wanted }
  }

  const probeImpl = async (request: McpProbeRequest): Promise<McpWriteOutcome> => {
    const prepared = prepareCandidate(request)
    if (!prepared.ok) return { state: 'refused', code: prepared.code }
    const hasEphemeral = Object.keys(prepared.credentialWrites).length > 0
    let answer: unknown
    try {
      answer = await deps.callBridge('mcp/probe', [{
        config: prepared.wrappedConfig,
        ...(hasEphemeral ? { ephemeralCredentials: prepared.credentialWrites } : {}),
        timeoutMs: 10_000,
      }])
    } catch {
      return { state: 'unavailable', code: 'bridge-unreachable' }
    }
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
    return { state: 'probed', result: answer.result }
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
          ? '已保存的服务器在下次启动时挂载；mounted 表示工具已注册并对模型可见；调用走标准逐次批准。'
          : '已保存的服务器在下次启动时挂载；当前无法读取活动工具表，挂载状态未知。',
      }
    },
    save: (request: McpSaveRequest) => serialize(() => saveImpl(request)),
    remove: (id: string, removeOptions?: { readonly clearCredentials?: boolean }) =>
      serialize(() => removeImpl(id, removeOptions)),
    probe: (request: McpProbeRequest) => probeImpl(request),
  }
}
