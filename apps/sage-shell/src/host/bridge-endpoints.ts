/** Host-side executor for the main-originated controlled-method bridge (tickets 050, 010, 012).
 *
 * Endpoints and their kinds live in one frozen map in `protocol.ts`; this module is the single
 * place that turns one endpoint name plus its payload into an answer. Rules that hold for every
 * endpoint:
 *
 * - the endpoint must be in the map (both halves refuse independently);
 * - the payload must be exactly the array the endpoint declares — no extra arguments ride along;
 * - the provider is reached through `ctx.get` only in this file, and only after the checks above;
 * - the result crosses only if it is plain data, so nothing a JSON round trip would silently
 *   narrow can reach Electron main.
 *
 * ADR-0205: the service names and method shapes below are the base's own Remote owners
 * (`workspaceController`, `directoryPickerController`, `settingsController`), as declared by each
 * package's `declare module '@deepseek-ai/cordis'`. A name that only "sounds right" answers
 * `bridge-provider-unavailable` forever, so the names are copied from the declarations themselves.
 * Methods the base cancels by signal (`pick`, `follow`) receive a bridge-owned `AbortSignal`;
 * a generation is aborted in the same `finally` that ends the call, so no subscription outlives
 * its bridge call.
 *
 * Nothing here decides whether an action is allowed: that is the Application Service's job.
 */
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { types as utilTypes } from 'node:util'

import { isAnyProbeEnabled, isProbeEnabled, writeProbeStdout } from '../base/probe-log.js'
import { DEFAULT_TURN_CREDIT_WINDOW_BYTES, TurnEpochAbortedError, createTurnMuxController } from '../base/turn-mux-controller.js'
import { BRIDGE_ENDPOINTS, BRIDGE_STREAM_QUIET_MS, MAX_ATTACHMENT_CHUNK_BYTES, MAX_BRIDGE_STREAM_FRAMES, MCP_CREDENTIAL_NAME } from '../protocol.js'
import type { AttachmentUploads } from './attachment-uploads.js'
import type { SessionPageSource, SessionQueryProviderLike } from './session-page.js'
import type { UserQuestionsRelay } from './user-questions-relay.js'
import type { ApprovalRelay } from './approval-relay.js'
import { getRecommendedConnectorSlugsForSeat } from '../base/expert-connector-bundles.js'
import { classifyMcpToolClass } from '../base/mcp-tool-classifier.js'
import {
  extractMcpServerKey,
  normalizeProgressiveServerKey,
  type ProgressiveToolDisclosureRegistry,
} from './progressive-tool-disclosure.js'
import { resolveSeatRuntimeToolCategories, toolCategoryOf } from '../base/expert-tool-policy-core.js'
import { isRecord } from '../base/record.js'
import {
  PRODUCT_SLUG_RE,
  SECRET_PLACEHOLDER_EXACT_RE,
  type ConnectorTier,
  type UnannotatedToolFallback,
  type UniversalTransport,
} from '../base/mcp-universal-contract.js'
import { runConnectorSmokeCheck } from './mcp-smoke-check.js'

export { BRIDGE_ENDPOINTS }

/** Normalized outcome carried back to Electron over the Node IPC channel. */
export type BridgeOutcome
  = { readonly ok: true; readonly result: unknown }
  | { readonly ok: false; readonly code: string }

export interface BridgeContext {
  get(name: string): unknown
}

/** Provider shapes: the base's Remote owner services, named and shaped as their packages declare. */
interface SettingsDescribeProvider {
  describe(): unknown
}
interface WorkspaceControllerProvider {
  create(input: { readonly path: string }): unknown
  rename(input: { readonly workspaceId: string, readonly title: string }): unknown
  delete(input: { readonly workspaceId: string }): unknown
  insertBefore(input: { readonly workspaceId: string, readonly beforeWorkspaceId?: string }): unknown
}
interface WorkspaceControllerStreamProvider {
  follow(signal: AbortSignal): unknown
}
interface DirectoryPickerControllerProvider {
  pick(signal: AbortSignal): unknown
}
interface SessionHeaderLike {
  readonly id?: unknown
  readonly cwd?: unknown
}
interface SessionsProvider {
  list(): unknown
}
/** The base's workspace-file service: positional methods, scope first (ADR-0207). */
interface RemoteAccessProvider {
  allows(input: { readonly kind: 'session', readonly id: string }): boolean
}
interface SessionQuerySearchProvider {
  searchSessions(input: {
    readonly query: string
    readonly eventFilters?: readonly unknown[]
    readonly limit?: number
    readonly cursor?: string
  }, exec?: { readonly signal?: AbortSignal }): Promise<unknown>
  listSessions(signal?: AbortSignal): Promise<unknown>
}
interface SessionControllerProvider {
  create(input: { readonly cwd: string, readonly agentPreset?: string }): unknown
  /** A17: install one Session-local model selection. */
  selectModel?(input: { readonly sessionId: string, readonly provider: string, readonly model: string, readonly reasoningEffort?: string }): unknown
  cancel(input: { readonly sessionId: string }, signal: AbortSignal): unknown
  updateQueue(input: { readonly sessionId: string, readonly itemId: string, readonly action: { readonly kind: 'remove' } | { readonly kind: 'edit', readonly content: readonly { readonly type: 'text', readonly text: string }[] } }): unknown
  prompt(input: {
    readonly requestId: string
    readonly sessionId: string
    readonly mode: 'queue' | 'steer'
    readonly content: readonly (
      | { readonly type: 'text', readonly text: string }
      | { readonly type: 'file', readonly receiptId: string }
    )[]
  }, signal: AbortSignal): unknown
  page(input: { readonly address: { readonly kind: 'session', readonly sessionId: string }, readonly throughSeq: number, readonly beforeSeq?: number, readonly maxMessages?: number }, signal: AbortSignal): unknown
  /** A29: exact projection baseline — live snapshot or durable reconstruction, never an
   *  activation. `null` means the Session does not exist. */
  projections?(input: { readonly sessionId: string }, signal: AbortSignal): unknown
  /** Ticket 021: bounded full-text search over the live-preferred session corpus. */
  search(input: { readonly query: string }, signal: AbortSignal): unknown
  /** Ticket 024: fork one completed-turn prefix of a session into a child session. */
  fork(input: { readonly sessionId: string, readonly atSeq?: number }): unknown
  /** C14 (ADR-0546 B3): rename one session — the base writes the durable `session/title`
   *  event; the fold already consumes it, so the renderer's sessionTitle projection picks
   *  the new title up on the next state read. */
  rename?(input: { readonly sessionId: string, readonly title: string }, signal: AbortSignal): unknown
}
interface SessionControllerStreamProvider {
  follow(input: {
    readonly address: { readonly kind: 'session', readonly sessionId: string }
    readonly assistantStream?: boolean
    readonly turnWindow?: { readonly minMessages?: number, readonly minTurns?: number }
  }, signal: AbortSignal): unknown
  control(signal: AbortSignal): unknown
}
/** Pinned runtime 0.2.1-rc.5 exposes only `create`/`open`/`flush`/`stat`/`list` on the
 *  sessionPersistence service — there is no id-addressed `readFrom` (`lib/types/index.d.ts`). A
 *  read is an `open(id, 'read')` handle plus `handle.read(offset, length)`. The declarations below
 *  mirror that package face; only the read half is wired. */
interface SessionPersistenceReadHandle {
  readonly id: string
  read(offset: number, length: number, options?: { readonly signal?: AbortSignal }): Promise<unknown>
  close(): Promise<unknown>
}
interface SessionPersistenceProvider {
  open(sessionId: string, access: 'read', options?: { readonly signal?: AbortSignal }): Promise<unknown>
}
/** Ticket 039: `ctx.planMode` (`dsh-plan-mode`), shaped as the package declares — read the
 *  cropped `{active, pending}` view and select the state; the base's own outcome
 *  (`committed | queued | cancelled | noop`) is the receipt, never a local reinterpretation. */
interface PlanModeProvider {
  get(agent: unknown): unknown
  set(agent: unknown, active: boolean): unknown
}
/** Ticket 039: `ctx.agents` — the live registry. Plan state is per live agent/session, so an
 *  id with no live agent is a named refusal; the bridge never invents a default mode. */
/** Ticket 043: `ctx.terminals` (`dsh-terminal`), shaped as the package declares — owner-scoped
 *  list and bounded scrollback reads; the write half (spawn/kill/signal/send) is deliberately
 *  never wired. */
interface TerminalsProvider {
  list(owner: unknown): unknown
  read(owner: unknown, id: unknown, request?: { readonly offset?: number, readonly count?: number }): unknown
}
interface AgentsProvider {
  get(sessionId: string): unknown
}
/** Batch C / T12: `ctx.commands` (`dsh-commands`) — the slash-command registry. `list` reads
 *  the effective descriptors for one live agent (global layer + scoped shadows); `execute`
 *  parses and runs a complete `/name args` line without sending it to the model. */
interface CommandsProvider {
  list(agent: unknown): unknown
  execute(agent: unknown, line: string, attachments: readonly unknown[], signal: AbortSignal): unknown
}
/** Batch C / T12: `ctx.goals` (`dsh-goal`) — the durable goal service; `get` reads the live
 *  agent's current goal snapshot (or the pre-create null). */
interface GoalsProvider {
  get(agent: unknown): unknown
}
/** T3: `ctx.jobs` (`dsh-jobs`, mounted by `dsh-jobs-local`), shaped as the package declares —
 *  owner-fenced `list` and the observer-side ring read `readAt`. The model-facing `read`
 *  (consuming cursor), `start`/`kill`/`remove`/`wait` are deliberately never wired: the roster
 *  observes, it cannot steer. */
interface JobsProvider {
  list(caller?: string): unknown
  readAt(id: string, from: number, caller?: string): unknown
}
/** T4: `ctx.schedule` (`dsh-schedule`), narrowed to the management face the Automation skeleton
 *  needs — the global catalog, one task's delivery receipts, and the two mutations. `list`,
 *  `update`, `wait`… stay unwired. The service's own `ScheduleToolError` values come back as
 *  results, not throws, and are passed through with their stable `code`. */
interface ScheduleProvider {
  catalog(): Promise<unknown>
  create(sessionId: string, request: unknown, signal?: AbortSignal): Promise<unknown>
  delete(request: unknown, signal?: AbortSignal): Promise<unknown>
  history(request: unknown): Promise<unknown>
}
interface WorkspaceFilesProvider {
  list(scope: WorkspaceFileScopeLike, path: string, signal: AbortSignal): unknown
  stat(scope: WorkspaceFileScopeLike, path: string, signal: AbortSignal): unknown
  read(scope: WorkspaceFileScopeLike, path: string, range: unknown, signal: AbortSignal): unknown
  /** Ticket 015: raw byte windows and whole-file reads for the preview content port. */
  readBytes(scope: WorkspaceFileScopeLike, path: string, range: unknown, signal: AbortSignal): unknown
  readAll(scope: WorkspaceFileScopeLike, path: string, signal: AbortSignal): unknown
}
/** Ticket 015: the filesystem-observation feed (clues only — the OS is not watched).
 *  Pinned 0.2.1-rc.5 `WorkspaceFiles.changes` takes `(scope, path, signal)`; older test stubs pass
 *  `(scope, signal)`. Both are accepted here, and per-boot `fs/observed` clues recorded by the host
 *  during turns are replayed after the `ready` frame so post-turn `observe()` sees files created or
 *  modified before the bounded `changes` stream was opened. */
interface WorkspaceFilesChangesProvider {
  changes(scope: WorkspaceFileScopeLike, pathOrSignal: string | AbortSignal, signal?: AbortSignal): unknown
}
export interface ObservedWorkspaceClue {
  readonly absolutePath: string
  readonly version?: string
  readonly absent?: true
}
interface WorkspaceFileScopeLike {
  readonly sessionId: string
  readonly workspaceRoot: string
}
/** ADR-0476: `ctx.officeToPdf` (`dsh-office-to-pdf`), shaped as the package declares — the
 *  render half only; `convert`/`getGeneration` stay unexposed. */
interface OfficeToPdfProvider {
  render(scope: WorkspaceFileScopeLike, path: string, priority: 'foreground' | 'background', signal: AbortSignal): Promise<unknown>
}
/** The base's file-upload service (`declare module '@deepseek-ai/cordis'`), streaming half only. */
interface FileUploadsProvider {
  uploadStream(request: {
    readonly sessionId: string
    readonly data: AsyncIterable<Uint8Array>
    readonly signal?: AbortSignal
    readonly name?: string
  }): unknown
}

export type McpProbeRunner = (
  ctx: unknown,
  config: Record<string, unknown>,
  options: { readonly timeoutMs: number; readonly signal?: AbortSignal },
) => Promise<unknown>

/** Per-boot dependencies the plain-function endpoints cannot own: open upload sessions and their
 *  queue, and the session-page source that owns the per-boot opaque source key (A1a). */
export interface BridgeCallDeps {
  readonly uploads?: AttachmentUploads
  readonly pageSource?: SessionPageSource
  readonly observedFiles?: ReadonlyMap<string, ObservedWorkspaceClue>
  readonly profileDir?: string
  readonly probeMcpServer?: McpProbeRunner
  readonly disclosureRegistry?: ProgressiveToolDisclosureRegistry
  readonly onCredentialsMutated?: () => Promise<void>
}

export interface SessionRuntimeToolWhitelist {
  readonly presetId: string
  readonly expertId?: string
  readonly allowedToolCategories?: readonly string[]
  readonly allowedMcpServers?: readonly string[]
  readonly allowExternalWrite?: boolean
  readonly disableKnowledgeRecall?: boolean
  readonly allowedToolNames?: readonly string[]
}

const RUNTIME_TOOL_POLICY_ENVELOPE_RE = /\n?<sage_runtime_tool_policy>([^\n]*?)<\/sage_runtime_tool_policy>\n?/u
const EFFECTIVE_EXPERT_SOURCE_RE = /\bsources:[^\n】]*?\bexpert:([a-z0-9_-]+)/iu
const LEADING_EXPERT_TAG_RE = /^\[\s*@(?:preset|expert):([a-z0-9_-]+)\]/iu

function parseStringArrayField(raw: unknown, maxLen = 256): readonly string[] | undefined {
  if (!Array.isArray(raw) || raw.length > maxLen) return undefined
  if (!raw.every((entry): entry is string => typeof entry === 'string' && entry.trim() !== '' && entry.length <= 128)) {
    return undefined
  }
  return raw.map((entry) => entry.trim())
}

function parseRuntimeToolWhitelistObject(raw: unknown, fallbackPresetId?: string): SessionRuntimeToolWhitelist | undefined {
  if (!isRecord(raw)) return undefined
  const presetId = typeof raw.presetId === 'string' && raw.presetId.trim() !== ''
    ? raw.presetId.trim()
    : (typeof raw.agentPreset === 'string' && raw.agentPreset.trim() !== '' ? raw.agentPreset.trim() : fallbackPresetId)
  if (presetId === undefined || presetId === '' || presetId.length > 64) return undefined
  const allowedToolCategories = raw.allowedToolCategories === undefined
    ? resolveSeatRuntimeToolCategories(presetId)
    : parseStringArrayField(raw.allowedToolCategories, 64)
  if (raw.allowedToolCategories !== undefined && allowedToolCategories === undefined) return undefined
  const allowedMcpServers = raw.allowedMcpServers === undefined
    ? (presetId.toLowerCase() === 'standard' ? undefined : getRecommendedConnectorSlugsForSeat(presetId, 'execution'))
    : parseStringArrayField(raw.allowedMcpServers, 64)
  if (raw.allowedMcpServers !== undefined && allowedMcpServers === undefined) return undefined
  const allowedToolNames = raw.allowedToolNames === undefined
    ? (raw.allowedTools === undefined ? undefined : parseStringArrayField(raw.allowedTools, 512))
    : parseStringArrayField(raw.allowedToolNames, 512)
  if ((raw.allowedToolNames !== undefined || raw.allowedTools !== undefined) && allowedToolNames === undefined) {
    return undefined
  }
  return {
    presetId,
    ...(typeof raw.expertId === 'string' && raw.expertId.trim() !== '' ? { expertId: raw.expertId.trim() } : {}),
    ...(allowedToolCategories === undefined ? {} : { allowedToolCategories }),
    ...(allowedMcpServers === undefined ? {} : { allowedMcpServers }),
    ...(typeof raw.allowExternalWrite === 'boolean' ? { allowExternalWrite: raw.allowExternalWrite } : {}),
    ...(raw.disableKnowledgeRecall === true ? { disableKnowledgeRecall: true } : {}),
    ...(allowedToolNames === undefined ? {} : { allowedToolNames }),
  }
}

export function extractSessionRuntimeToolWhitelistFromText(rawText: string): {
  readonly cleanText: string
  readonly policy: SessionRuntimeToolWhitelist | undefined
} {
  const matched = RUNTIME_TOOL_POLICY_ENVELOPE_RE.exec(rawText)
  if (matched !== null) {
    const before = rawText.slice(0, matched.index)
    const after = rawText.slice(matched.index + matched[0].length)
    const cleanText = before !== '' && after !== '' ? `${before}\n${after}` : `${before}${after}`
    try {
      const parsed: unknown = JSON.parse(matched[1] ?? '')
      return { cleanText, policy: parseRuntimeToolWhitelistObject(parsed) }
    } catch {
      return { cleanText, policy: undefined }
    }
  }
  const sourcePreset = EFFECTIVE_EXPERT_SOURCE_RE.exec(rawText)?.[1] ?? LEADING_EXPERT_TAG_RE.exec(rawText)?.[1]
  if (sourcePreset !== undefined) {
    return {
      cleanText: rawText,
      policy: parseRuntimeToolWhitelistObject({ presetId: sourcePreset }),
    }
  }
  return { cleanText: rawText, policy: undefined }
}

export function filterToolSchemasForSessionPolicy<TSchema>(
  schemas: readonly TSchema[],
  policy: SessionRuntimeToolWhitelist | undefined,
): readonly TSchema[] {
  if (policy === undefined) return schemas
  const allowedNames = policy.allowedToolNames === undefined ? null : new Set(policy.allowedToolNames)
  const allowedCats = policy.allowedToolCategories === undefined ? null : new Set(policy.allowedToolCategories)
  const allowedServers = policy.allowedMcpServers === undefined
    ? null
    : new Set(policy.allowedMcpServers.map(normalizeProgressiveServerKey))
  const isReadOnlySeat = allowedCats !== null
    && !allowedCats.has('write')
    && !allowedCats.has('edit')
    && !allowedCats.has('bash')

  return schemas.filter((schema) => {
    if (!isRecord(schema) || typeof schema.name !== 'string') return false
    const toolName = schema.name.trim()
    if (toolName === '') return false
    if (allowedNames !== null && !allowedNames.has(toolName)) return false
    if (allowedCats !== null && allowedCats.size === 0) return false
    if (toolName === 'skill' || toolName === 'load_skill') return true

    if (!toolName.startsWith('mcp__')) {
      if (allowedCats === null) return true
      const category = toolCategoryOf(toolName)
      return category === null ? true : allowedCats.has(category)
    }

    if (policy.allowExternalWrite === false && classifyMcpToolClass(toolName) === 'write') return false
    if (isReadOnlySeat && classifyMcpToolClass(toolName) === 'write') return false

    const serverKey = extractMcpServerKey(toolName)
    if (serverKey === null || serverKey === '') return false
    if (serverKey === 'sage_commerce_operators') {
      if (allowedCats === null) return true
      const rawName = toolName.slice('mcp__sage_commerce_operators__'.length)
      if (
        rawName === 'commerce_margin_calc'
        || rawName === 'commerce_freight_calc'
        || rawName === 'commerce_compliance_check'
        || rawName === 'gross_margin_breakeven_roas'
        || rawName === 'first_leg_dimensional_freight'
        || rawName === 'listing_compliance_threshold'
        || rawName === 'tiered_1688_procurement_quote'
      ) {
        return allowedCats.has(rawName) || allowedCats.has('bash')
      }
      return allowedCats.has('mcp') || allowedCats.has(rawName)
    }
    if (serverKey === 'sage_knowledge_recall') {
      if (policy.disableKnowledgeRecall === true) return false
      return allowedCats === null || allowedCats.has('mcp')
    }
    if (allowedCats !== null && !allowedCats.has('mcp')) return false
    if (allowedServers === null) return true
    return allowedServers.has('*') || allowedServers.has(serverKey)
  })
}

interface ToolsServiceHookState {
  readonly origSchemas: (this: unknown, scope?: unknown) => readonly unknown[]
  readonly policiesBySession: Map<string, SessionRuntimeToolWhitelist>
  readonly agentToSessionId: WeakMap<object, string>
  activeTurnSessionId: string | undefined
}

const HOOKED_TOOLS_SERVICES = new WeakMap<object, ToolsServiceHookState>()
const SESSION_POLICIES_BY_CTX = new WeakMap<object, Map<string, SessionRuntimeToolWhitelist>>()

function unwrapToolsServiceOwner(candidate: object): (object & { schemas: (scope?: unknown) => readonly unknown[] }) | null {
  let cursor: unknown = candidate
  for (let depth = 0; depth < 6 && isRecord(cursor); depth += 1) {
    if (Object.hasOwn(cursor, 'schemas') && typeof (cursor as { schemas?: unknown }).schemas === 'function') {
      return cursor as object & { schemas: (scope?: unknown) => readonly unknown[] }
    }
    const proto: unknown = Object.getPrototypeOf(cursor)
    if (!isRecord(proto) || proto === Object.prototype) break
    cursor = proto
  }
  if (typeof (candidate as { schemas?: unknown }).schemas === 'function') {
    return candidate as object & { schemas: (scope?: unknown) => readonly unknown[] }
  }
  return null
}

function ensureToolsServiceHooked(ctx: BridgeContext): ToolsServiceHookState | null {
  const rawTools = ctx.get('tools')
  if (!isRecord(rawTools)) return null
  const owner = unwrapToolsServiceOwner(rawTools)
  if (owner === null) return null
  const existing = HOOKED_TOOLS_SERVICES.get(owner)
  if (existing !== undefined) return existing

  const origSchemas = owner.schemas
  const state: ToolsServiceHookState = {
    origSchemas,
    policiesBySession: new Map(),
    agentToSessionId: new WeakMap(),
    activeTurnSessionId: undefined,
  }

  owner.schemas = function filteredSessionSchemas(this: unknown, scope?: unknown): readonly unknown[] {
    const rawList = origSchemas.call(this, ...(scope === undefined ? [] : [scope]))
    if (!Array.isArray(rawList)) return rawList
    let sessionId: string | undefined
    if (typeof scope === 'string' && scope.trim() !== '') {
      sessionId = scope.trim()
    } else if (isRecord(scope)) {
      if (typeof scope.sessionId === 'string' && scope.sessionId !== '') sessionId = scope.sessionId
      else if (typeof scope.id === 'string' && scope.id !== '') sessionId = scope.id
      else sessionId = state.agentToSessionId.get(scope)
    }
    if (sessionId === undefined && isRecord(this)) {
      if (typeof this.sessionId === 'string' && this.sessionId !== '') sessionId = this.sessionId
      else if (isRecord(this.agent) && typeof this.agent.id === 'string' && this.agent.id !== '') sessionId = this.agent.id
    }
    if (sessionId === undefined) {
      sessionId = state.activeTurnSessionId
    }
    const policy = sessionId === undefined ? undefined : state.policiesBySession.get(sessionId)
    return policy === undefined ? rawList : filterToolSchemasForSessionPolicy(rawList, policy)
  }

  HOOKED_TOOLS_SERVICES.set(owner, state)
  return state
}

function readGlobalUnfilteredToolSchemas(ctx: BridgeContext): {
  readonly ok: true
  readonly schemas: readonly unknown[]
} | {
  readonly ok: false
  readonly code: 'bridge-provider-unavailable' | 'bridge-provider-failed' | 'bridge-tools-unreadable'
} {
  const rawTools = ctx.get('tools') as Partial<{ readonly schemas: (scope?: unknown) => readonly unknown[] }> | undefined
  if (typeof rawTools?.schemas !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
  const owner = isRecord(rawTools) ? unwrapToolsServiceOwner(rawTools) : null
  const hooked = owner === null ? undefined : HOOKED_TOOLS_SERVICES.get(owner)
  let schemas: readonly unknown[]
  try {
    schemas = hooked !== undefined ? hooked.origSchemas.call(rawTools) : rawTools.schemas()
  } catch {
    return { ok: false, code: 'bridge-provider-failed' }
  }
  if (!Array.isArray(schemas)) return { ok: false, code: 'bridge-tools-unreadable' }
  return { ok: true, schemas }
}

function applySessionRuntimeToolWhitelist(
  ctx: BridgeContext,
  deps: BridgeCallDeps,
  sessionId: string,
  policy: SessionRuntimeToolWhitelist,
  sessions?: Partial<SessionControllerProvider> & { setSessionTools?: (sid: string, tools: readonly unknown[]) => void },
): readonly unknown[] | undefined {
  let ctxPolicies = SESSION_POLICIES_BY_CTX.get(ctx as unknown as object)
  if (ctxPolicies === undefined) {
    ctxPolicies = new Map()
    SESSION_POLICIES_BY_CTX.set(ctx as unknown as object, ctxPolicies)
  }
  while (ctxPolicies.size >= 256 && !ctxPolicies.has(sessionId)) {
    const oldest = ctxPolicies.keys().next().value
    if (oldest === undefined) break
    ctxPolicies.delete(oldest)
  }
  ctxPolicies.set(sessionId, policy)

  if (deps.disclosureRegistry !== undefined) {
    const prev = deps.disclosureRegistry.getSessionPolicy(sessionId)
    if (prev !== undefined && prev.presetId !== policy.presetId) {
      deps.disclosureRegistry.clearSession(sessionId)
    }
    deps.disclosureRegistry.bindSessionSeat(sessionId, {
      presetId: policy.presetId,
      ...(policy.allowedToolCategories === undefined ? {} : { allowedToolCategories: policy.allowedToolCategories }),
      ...(policy.allowedMcpServers === undefined ? {} : { allowedMcpServers: policy.allowedMcpServers }),
    })
  }

  const hooked = ensureToolsServiceHooked(ctx)
  if (hooked !== null) {
    while (hooked.policiesBySession.size >= 256 && !hooked.policiesBySession.has(sessionId)) {
      const oldest = hooked.policiesBySession.keys().next().value
      if (oldest === undefined) break
      hooked.policiesBySession.delete(oldest)
    }
    hooked.policiesBySession.set(sessionId, policy)
    const agents = ctx.get('agents') as Partial<AgentsProvider> | undefined
    if (typeof agents?.get === 'function') {
      try {
        const liveAgent = agents.get(sessionId)
        if (isRecord(liveAgent)) hooked.agentToSessionId.set(liveAgent, sessionId)
      } catch {
        // Ignore non-live agent lookup during session bootstrap
      }
    }
    const rawGlobal = readGlobalUnfilteredToolSchemas(ctx)
    if (rawGlobal.ok) {
      const intersected = filterToolSchemasForSessionPolicy(rawGlobal.schemas, policy)
      if (typeof sessions?.setSessionTools === 'function') {
        sessions.setSessionTools(sessionId, intersected)
      }
      return intersected
    }
  }
  return undefined
}

export function readSessionEffectiveTools(ctx: BridgeContext, sessionId: string): readonly unknown[] | undefined {
  const globalTools = readGlobalUnfilteredToolSchemas(ctx)
  if (!globalTools.ok) return undefined
  const policy = SESSION_POLICIES_BY_CTX.get(ctx as unknown as object)?.get(sessionId)
  return filterToolSchemasForSessionPolicy(globalTools.schemas, policy)
}

/** One canonical base64 chunk: strict decoding only, so a lenient encode cannot smuggle bytes. */
const MAX_CHUNK_BASE64_LENGTH = Math.ceil(MAX_ATTACHMENT_CHUNK_BYTES / 3) * 4
function decodeCanonicalBase64(value: unknown): Buffer | undefined {
  if (typeof value !== 'string' || value === '' || value.length > MAX_CHUNK_BASE64_LENGTH) return undefined
  const bytes = Buffer.from(value, 'base64')
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_ATTACHMENT_CHUNK_BYTES) return undefined
  return bytes.toString('base64') === value ? bytes : undefined
}

/**
 * Own-property entries in the exact order JSON would carry them.
 * @returns string-keyed enumerable value entries, or undefined when anything would be dropped or reinterpreted.
 */
function plainEntries(value: object): readonly [string, unknown][] | undefined {
  const descriptors = Object.getOwnPropertyDescriptors(value)
  const entries: [string, unknown][] = []
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== 'string') return undefined
    const descriptor = descriptors[key]
    if (descriptor === undefined || !Object.hasOwn(descriptor, 'value') || descriptor.enumerable !== true) return undefined
    entries.push([key, descriptor.value])
  }
  return entries
}

/**
 * True only for values that cross the bridge unchanged.
 * JSON would silently drop functions, symbols, bigints, `undefined`, non-enumerable and symbol-keyed
 * members, sparse holes, and turn non-finite numbers into `null` — so those are refused instead of shipped.
 */
function isPlainData(value: unknown, parents: Set<object>): boolean {
  if (value === null) return true
  if (typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object' || parents.has(value) || utilTypes.isProxy(value)) return false
  parents.add(value)
  try {
    if (Array.isArray(value)) {
      // Subclassed arrays and extra index-less members would not survive as the array the consumer expects.
      if (Object.getPrototypeOf(value) !== Array.prototype) return false
      if (Object.keys(value).length !== value.length) return false
      return value.every((item) => isPlainData(item, parents))
    }
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) return false
    const entries = plainEntries(value)
    if (entries === undefined) return false
    return entries.every(([, item]) => isPlainData(item, parents))
  } finally {
    parents.delete(value)
  }
}

function crossable(value: unknown): { readonly ok: true; readonly result: unknown } | { readonly ok: false; readonly code: string } {
  return isPlainData(value, new Set<object>())
    ? { ok: true, result: value }
    : { ok: false, code: 'bridge-result-not-plain-data' }
}

/** A path is adopted as-is: absolute, non-empty, no traversal noise. It is never created here. */
function isAdoptablePath(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value === value.trim()
    && value.startsWith('/') && !value.includes('\u0000') && value.length <= 4096
}

/** ADR-0576: a command lifecycle pairing id is an identity — exact or absent, never clipped. */
function exactCommandId(value: unknown): string | null {
  return typeof value === 'string' && value !== '' && value.length <= 200 && value === value.trim()
    && !/[\u0000-\u001f\u007f]/u.test(value) ? value : null
}

/** One bounded display string from a catalog entry; blank becomes null, overlong is clipped. */
function boundedLabel(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed
}

/** T4: one ScheduleRecord projected for the wire — identity, rule kind, name, instruction,
 *  the committed UTC target, and the rule's own small fields (interval, expression, zone,
 *  weekday set). `status`/`sessionId`/`lastDelivery` are catalog members, not record members. */
function scheduleRecordView(record: Record<string, unknown>): Record<string, unknown> | null {
  const id = boundedLabel(record.id, 128)
  const kind = boundedLabel(record.kind, 32)
  const title = boundedLabel(record.title, 160)
  const prompt = boundedLabel(record.prompt, 4000)
  const scheduledAt = boundedLabel(record.scheduledAt, 64)
  // `prompt` is required on after/at records but optional on every/daily/weekly/cron rows —
  // a recurring record without it is still a valid view.
  if (id === null || kind === null || title === null || scheduledAt === null) return null
  const view: Record<string, unknown> = { id, kind, title, scheduledAt }
  if (prompt !== null) view.prompt = prompt
  if (typeof record.afterSeconds === 'number' && Number.isSafeInteger(record.afterSeconds)) view.afterSeconds = record.afterSeconds
  if (typeof record.everySeconds === 'number' && Number.isSafeInteger(record.everySeconds)) view.everySeconds = record.everySeconds
  for (const key of ['time', 'timeZone', 'expression'] as const) {
    const field = boundedLabel(record[key], 128)
    if (field !== null) view[key] = field
  }
  if (Array.isArray(record.weekdays)) {
    const weekdays = record.weekdays.filter((day): day is number => typeof day === 'number' && Number.isSafeInteger(day) && day >= 1 && day <= 7)
    if (weekdays.length === record.weekdays.length && weekdays.length > 0) view.weekdays = weekdays
  }
  return view
}

/** T4: the six `schedule_create` selectors — exactly one must ride the request; its shape is
 *  validated at the primitive level here and semantically by the service's own schema. */
function readScheduleSelector(record: Record<string, unknown>): Record<string, unknown> | undefined {
  const keys = ['after_seconds', 'at', 'every_seconds', 'daily', 'weekly', 'cron'] as const
  const present = keys.filter((key) => record[key] !== undefined)
  if (present.length !== 1) return undefined
  const key = present[0]!
  const value = record[key]
  switch (key) {
    case 'after_seconds':
    case 'every_seconds':
      return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 31_536_000
        ? { [key]: value }
        : undefined
    case 'at':
      if (typeof value === 'string') {
        return value !== '' && value === value.trim() && value.length <= 64 && !value.includes(' ') ? { at: value } : undefined
      }
      if (!isRecord(value)) return undefined
      {
        const date = boundedLabel(value.date, 16)
        const time = boundedLabel(value.time, 32)
        const zone = boundedLabel(value.time_zone, 64)
        return date === null || time === null || zone === null ? undefined : { at: { date, time, time_zone: zone } }
      }
    case 'daily':
      if (!isRecord(value)) return undefined
      {
        const time = boundedLabel(value.time, 32)
        const zone = boundedLabel(value.time_zone, 64)
        return time === null || zone === null ? undefined : { daily: { time, time_zone: zone } }
      }
    case 'weekly':
      if (!isRecord(value) || !Array.isArray(value.weekdays)) return undefined
      {
        const time = boundedLabel(value.time, 32)
        const zone = boundedLabel(value.time_zone, 64)
        const weekdays = value.weekdays.filter((day): day is number => typeof day === 'number' && Number.isSafeInteger(day) && day >= 1 && day <= 7)
        if (time === null || zone === null || weekdays.length === 0 || weekdays.length !== value.weekdays.length) return undefined
        return { weekly: { time, time_zone: zone, weekdays } }
      }
    case 'cron':
      if (!isRecord(value)) return undefined
      {
        const expression = boundedLabel(value.expression, 128)
        const zone = boundedLabel(value.time_zone, 64)
        return expression === null || zone === null ? undefined : { cron: { expression, time_zone: zone } }
      }
    default:
      return undefined
  }
}

/** One workspace identity as the base's request objects carry it. */
function isWorkspaceRef(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value === value.trim()
    && !value.includes('\u0000') && value.length <= 256
}

/** One non-blank title; the base's own rename refuses blank ones, this refuses them one hop earlier. */
function isWorkspaceTitle(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value === value.trim()
    && !value.includes('\u0000') && value.length <= 200
}

/**
 * The base's own refusal vocabulary, mapped to Sage-owned codes (ADR-0205).
 * Only the code crosses: the base's message names the title or path it refused, and that text
 * belongs to the base's own surfaces, not to this bridge (US-122 wording stays the view's).
 */
function classifyProviderFailure(error: unknown): string {
  const remote = error !== null && typeof error === 'object'
    && (error as { isDSHRemoteError?: unknown }).isDSHRemoteError === true
    && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : undefined
  switch (remote) {
    // ADR-0339: settings write refusals keep their identity — a stale writer must re-read and
    // re-apply (conflict), and a schema-invalid write is its own named outcome.
    case 'settings/conflict':
      return 'bridge-settings-conflict'
    case 'settings/rejected':
      return 'bridge-settings-rejected'
    case 'session/queue-item-not-found':
      return 'bridge-queue-item-not-found'
    case 'workspace/name-conflict':
      return 'bridge-workspace-name-conflict'
    case 'workspace/not-found':
      return 'bridge-workspace-unknown'
    case 'workspace/move-invalid':
      return 'bridge-workspace-reorder-invalid'
    case 'workspace/invalid-path':
      return 'bridge-workspace-path-rejected'
    // Ticket 013: the file service's own refusals keep their identity — the surface words them,
    // and `not-found` must never be shown as "the source file was deleted" (the base reports
    // "no entry at that path", which is a fact about this attempt, not about the file's history).
    case 'workspace-file/not-found':
      return 'bridge-file-not-found'
    case 'workspace-file/outside-workspace':
      return 'bridge-file-outside-workspace'
    case 'workspace-file/too-large':
      return 'bridge-file-too-large'
    case 'workspace-file/not-text':
      return 'bridge-file-not-text'
    case 'workspace-file/not-regular-file':
      return 'bridge-file-not-regular'
    case 'workspace-file/not-directory':
      return 'bridge-file-not-directory'
    // Ticket 005: the session channel's own refusals.
    case 'session/not-found':
      return 'bridge-session-unknown'
    case 'session/invalid-prompt':
      return 'bridge-session-prompt-refused'
    case 'session/busy':
      return 'bridge-session-busy'
    // Ticket 014: the base's own "this receipt is not a staged upload for this session" refusal —
    // it keeps its identity so the surface can say the attachment was not uploaded for this session
    // (US-083) instead of a generic failure.
    case 'session/attachment-invalid':
      return 'bridge-attachment-invalid'
    // Ticket 021: the search's own input refusal (empty / too long / NUL) keeps its identity.
    case 'gateway/bad-request':
      return 'bridge-search-query-rejected'
    // Ticket 024: no completed turn to fork from (or the anchor sits in an unfinished one).
    case 'session/fork-unavailable':
      return 'bridge-fork-unavailable'
    case 'agent-preset/not-found':
      return 'bridge-agent-preset-unknown'
    case 'agent-preset/invalid':
      return 'bridge-agent-preset-unmountable'
    case 'agent-preset/conflict':
      return 'bridge-agent-preset-conflict'
    default:
      return 'bridge-provider-failed'
  }
}

/** One `{ workspaceId }` request object, read structurally: extra members are refused, not ignored. */
/** ADR-0334: the instance credential names this bridge may address. The deepseek-official
 *  provider route reads its key through the dsh credential store; the surface is name-allowlisted
 *  so no arbitrary environment name can be written or probed through Sage. */
const APP_CREDENTIAL_NAMES: readonly string[] = [
  'DEEPSEEK_API_KEY',
  'FEISHU_APP_CREDENTIAL',
  'WECOM_APP_CREDENTIAL',
  'DINGTALK_APP_CREDENTIAL',
  'TELEGRAM_BOT_CREDENTIAL',
  'STORE_MCP_API_KEY',
  'EMAIL_NOTIFICATION_CREDENTIAL',
]
/** ADR-0515 D1: the ONLY names `credentials/resolve` may return a value for — platform
 *  inbox transports. App/model secrets stay unresolvable so a channel config can never
 *  route them to a third-party endpoint. */
const PLATFORM_CREDENTIAL_NAMES: readonly string[] = [
  'FEISHU_APP_CREDENTIAL', 'WECOM_APP_CREDENTIAL', 'DINGTALK_APP_CREDENTIAL', 'TELEGRAM_BOT_CREDENTIAL',
]

/** The dsh credential seam, narrowed to what this bridge needs. Values are write-only here
 *  except through `credentials/resolve`, whose allowlist above is the whole read surface. */
interface CredentialSeam {
  readonly describe: (ref: ReturnType<typeof credentialRef>) => unknown
  readonly resolve: (ref: ReturnType<typeof credentialRef>) => Promise<{ readonly value: string, readonly source: string } | undefined>
  readonly set: (ref: ReturnType<typeof credentialRef>, value: string) => Promise<void>
  readonly unset: (ref: ReturnType<typeof credentialRef>) => Promise<void>
}

const sealedCredentialsByCtx = new WeakMap<object, Map<string, string>>()
const wrappedCredentialProviders = new WeakSet<object>()

function isAddressableCredentialName(
  ctx: { get: (name: string) => unknown },
  name: string,
): boolean {
  const settingsController = ctx.get('settingsController') as Partial<SettingsWriteSeam> | undefined
  return APP_CREDENTIAL_NAMES.includes(name)
    || MCP_CREDENTIAL_NAME.test(name)
    || declaredCredentialRefs(settingsController ?? {}).has(name)
}

function isValidSecretValue(value: unknown): value is string {
  return typeof value === 'string'
    && value.trim() === value
    && value.length >= 8
    && value.length <= 512
    && !/[\u0000-\u001f\u007f]/u.test(value)
}

function ensureSealedCredentialOverlay(ctx: { get: (name: string) => unknown }): Map<string, string> {
  let sealedMap = sealedCredentialsByCtx.get(ctx)
  if (sealedMap === undefined) {
    sealedMap = new Map<string, string>()
    sealedCredentialsByCtx.set(ctx, sealedMap)
  }
  const provider = ctx.get('credentials') as Partial<CredentialSeam> | undefined
  if (provider !== undefined && provider !== null && typeof provider === 'object' && !wrappedCredentialProviders.has(provider)) {
    wrappedCredentialProviders.add(provider)
    const origDescribe = typeof provider.describe === 'function' ? provider.describe.bind(provider) : undefined
    const origResolve = typeof provider.resolve === 'function' ? provider.resolve.bind(provider) : undefined
    const origUnset = typeof provider.unset === 'function' ? provider.unset.bind(provider) : undefined
    const mutable = provider as { describe?: CredentialSeam['describe']; resolve?: CredentialSeam['resolve']; unset?: CredentialSeam['unset'] }
    if (origDescribe !== undefined) {
      mutable.describe = async (ref) => {
        const base = await origDescribe(ref) as { readonly configured?: unknown; readonly source?: unknown; readonly writable?: unknown } | undefined
        if (base !== undefined && base !== null && base.configured === true && base.source === 'env' && base.writable === false) {
          return base
        }
        if (sealedMap!.has(String(ref))) {
          return { configured: true, source: 'file', writable: true }
        }
        return base
      }
    }
    if (origResolve !== undefined) {
      mutable.resolve = async (ref) => {
        const key = String(ref)
        if (origDescribe !== undefined) {
          const base = await origDescribe(ref) as { readonly configured?: unknown; readonly source?: unknown; readonly writable?: unknown } | undefined
          if (base !== undefined && base !== null && base.configured === true && base.source === 'env' && base.writable === false) {
            return origResolve(ref)
          }
        }
        if (sealedMap!.has(key)) {
          return { value: sealedMap!.get(key)!, source: 'file' }
        }
        return origResolve(ref)
      }
    }
    if (origUnset !== undefined) {
      mutable.unset = async (ref) => {
        sealedMap!.delete(String(ref))
        await origUnset(ref)
      }
    }
  }
  return sealedMap
}

/**
 * B-02 (P0): Hydrate validated decrypted secrets into the Host's in-memory credential overlay.
 * Shared by cold-boot pre-connector hydration and the `credentials/hydrate` bridge endpoint.
 */
export function hydrateSealedCredentialOverlay(
  ctx: { get: (name: string) => unknown },
  entries: Readonly<Record<string, unknown>>,
): number {
  const sealedMap = ensureSealedCredentialOverlay(ctx)
  let hydrated = 0
  for (const [name, value] of Object.entries(entries)) {
    if (!CREDENTIAL_REF_NAME.test(name) || !isValidSecretValue(value)) continue
    sealedMap.set(name, value)
    hydrated += 1
  }
  return hydrated
}

/** ADR-0339: the model-config seam. Hand-declared custom model routes are llm-pi-ai provider
 *  profiles keyed by route name; the surface writes them path-addressed (never a whole-section
 *  merge, which would wipe sibling routes). */
const MODEL_CONFIG_NAMESPACE = 'llm-pi-ai'
const MODEL_ROUTE = /^[a-z][a-z0-9-]{0,63}$/u
const MODEL_API = new Set(['openai-completions', 'openai-responses', 'anthropic-messages'])
const CREDENTIAL_REF_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/u

interface SettingsWriteSeam {
  readonly describe: () => unknown
  readonly mutate: (ns: string, ops: readonly unknown[], expectedRevision: number | undefined) => Promise<unknown>
}

/** The LlmRuntime discovery half this seam needs (llm/src/index.ts:596). */
interface LlmDiscoverySeam {
  readonly discoverModels: (
    settingsNs: string,
    request: { readonly provider?: string, readonly baseURL?: string, readonly api?: string },
    signal?: AbortSignal,
  ) => Promise<readonly unknown[]>
}

/** The configurable-provider directory and per-route model halves of the llm service
 *  (llm/src/index.ts:550/702/740). All three read the installed catalog and the live route
 *  set — no network. The directory reports every catalog-shipped provider (`declared: false`)
 *  plus the hand-declared routes; `resolveModelInfo` carries the exact model metadata a
 *  provider-config `models` override must be reconstructed from (ADR-0344). */
interface LlmDirectorySeam {
  readonly listConfigurableProviders: () => readonly unknown[]
  readonly listModels: (provider: string) => Promise<readonly unknown[]>
  readonly resolveModelInfo: (provider: string, model: string, signal?: AbortSignal) => Promise<unknown>
}

/** The directory verdict for one route name: 'catalog' when the installed catalog ships it,
 *  'declared' when the directory knows it as a hand-written declaration, 'absent' when it is
 *  unknown there, 'unavailable' when the llm seam is missing. */
function directoryVerdict(ctx: { get: (name: string) => unknown }, route: string): 'catalog' | 'declared' | 'absent' | 'unavailable' {
  const llm = ctx.get('llm') as Partial<LlmDirectorySeam> | undefined
  if (typeof llm?.listConfigurableProviders !== 'function') return 'unavailable'
  let entries: readonly unknown[]
  try {
    entries = llm.listConfigurableProviders()
  } catch {
    return 'unavailable'
  }
  const entry = entries.find((candidate): candidate is Record<string, unknown> =>
    candidate !== null && typeof candidate === 'object' && (candidate as { readonly provider?: unknown }).provider === route)
  if (entry === undefined) return 'absent'
  return entry.declared === true ? 'declared' : 'catalog'
}

/** Model ids of one registered route, read from the in-memory route materialization. */
async function routeModelIds(llm: LlmDirectorySeam, route: string): Promise<readonly string[] | undefined> {
  try {
    const models = await llm.listModels(route)
    return models
      .map(model => model !== null && typeof model === 'object' ? (model as { readonly id?: unknown }).id : undefined)
      .filter((id): id is string => typeof id === 'string')
      .slice(0, 64)
  } catch {
    return undefined
  }
}

/** ADR-0344: one provider-config `models` entry rebuilt from the exact metadata the llm
 *  service resolves (llm/src/index.ts:740). Returns undefined when the metadata cannot fill
 *  the config schema's required fields (name, contextWindow) — the caller refuses rather than
 *  guessing. Optional fields pass through as the service reported them; the plugin's own
 *  settings validation stays the second gate. */
function providerCatalogEntry(id: string, info: unknown): Record<string, unknown> | undefined {
  if (info === null || typeof info !== 'object') return undefined
  const record = info as Record<string, unknown>
  const name = record.name
  if (typeof name !== 'string' || name.length === 0) return undefined
  const context = record.context !== null && typeof record.context === 'object'
    ? (record.context as { readonly contextWindow?: unknown }).contextWindow
    : undefined
  if (typeof context !== 'number' || !Number.isSafeInteger(context) || context <= 0) return undefined
  const modalities = Array.isArray(record.inputModalities)
    ? record.inputModalities.filter((modality): modality is string => typeof modality === 'string')
    : undefined
  return {
    id,
    name,
    ...(typeof record.description === 'string' ? { description: record.description } : {}),
    contextWindow: context,
    ...(modalities === undefined || modalities.length === 0 ? {} : { inputModalities: modalities }),
    ...(typeof record.defaultMaxTokens === 'number' && Number.isSafeInteger(record.defaultMaxTokens) && record.defaultMaxTokens > 0
      ? { maxTokens: record.defaultMaxTokens }
      : {}),
    ...(typeof record.systemPromptUpdate === 'string' ? { systemPromptUpdate: record.systemPromptUpdate } : {}),
    ...(typeof record.toolUpdate === 'string' ? { toolUpdate: record.toolUpdate } : {}),
  }
}

/** The saved route facts the test action may use — never renderer-supplied ones. */
function savedRouteProfile(controller: Partial<SettingsWriteSeam>, route: string): {
  readonly api?: unknown
  readonly baseURL?: unknown
  readonly apiKeyEnv?: unknown
  readonly models?: unknown
} | undefined {
  const described = controller.describe?.()
  if (described === null || typeof described !== 'object') return undefined
  const namespaces = (described as { readonly namespaces?: unknown }).namespaces
  if (!Array.isArray(namespaces)) return undefined
  const namespace = namespaces.find((candidate): candidate is Record<string, unknown> =>
    candidate !== null && typeof candidate === 'object' && (candidate as { readonly ns?: unknown }).ns === MODEL_CONFIG_NAMESPACE)
  if (namespace === undefined) return undefined
  // Effective config first: the settings stack's `user` layer reads the receipt-sealed
  // in-generation cordis.patch.yml (always empty for Sage — ADR-0339 moved the writable
  // document out of the generation), so `value` is the layer that actually carries routes.
  const section = namespace.value ?? namespace.user
  if (section === null || typeof section !== 'object') return undefined
  const providers = (section as { readonly providers?: unknown }).providers
  if (providers === null || typeof providers !== 'object') return undefined
  return (providers as Record<string, { readonly api?: unknown, readonly baseURL?: unknown, readonly apiKeyEnv?: unknown, readonly models?: unknown }>)[route]
}

async function resolveRouteCredentialSecret(
  ctx: { get: (name: string) => unknown },
  apiKeyEnv: unknown,
): Promise<string | null | undefined> {
  if (typeof apiKeyEnv !== 'string' || !CREDENTIAL_REF_NAME.test(apiKeyEnv)) return undefined
  const credentials = ctx.get('credentials') as Partial<CredentialSeam> | undefined
  if (typeof credentials?.resolve !== 'function') return undefined
  try {
    const resolved = await credentials.resolve(credentialRef(apiKeyEnv))
    return typeof resolved?.value === 'string' && resolved.value.length > 0 ? resolved.value : null
  } catch {
    return null
  }
}

async function probeLiveModelInference(input: {
  readonly baseURL: string
  readonly api: string
  readonly apiKey: string
  readonly modelId: string
  readonly timeoutMs?: number
}): Promise<{
  readonly state: 'ok' | 'failed' | 'unknown'
  readonly latencyMs: number
  readonly host?: string
  readonly modelIds?: readonly string[]
}> {
  const cleanBase = input.baseURL.replace(/\/+$/u, '')
  const endpointUrl = input.api === 'anthropic-messages'
    ? (cleanBase.endsWith('/v1') ? `${cleanBase}/messages` : `${cleanBase}/v1/messages`)
    : `${cleanBase}/chat/completions`
  let host: string | undefined
  try { host = new URL(endpointUrl).host } catch { host = undefined }
  const headers: Record<string, string> = input.api === 'anthropic-messages'
    ? {
        'content-type': 'application/json',
        'x-api-key': input.apiKey,
        'anthropic-version': '2023-06-01',
      }
    : {
        'content-type': 'application/json',
        authorization: `Bearer ${input.apiKey}`,
      }
  const body = JSON.stringify({
    model: input.modelId,
    max_tokens: 1,
    ...(input.api === 'anthropic-messages' ? {} : { stream: false }),
    messages: [{ role: 'user', content: 'ping' }],
  })
  const startedAt = Date.now()
  try {
    const response = await fetch(endpointUrl, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(input.timeoutMs ?? 10_000),
    })
    const latencyMs = Date.now() - startedAt
    if (!response.ok) {
      return { state: 'failed', latencyMs, ...(host === undefined ? {} : { host }) }
    }
    let echoedModel = input.modelId
    try {
      const raw = (await response.text()).slice(0, 64 * 1024)
      const parsed: unknown = JSON.parse(raw)
      if (isRecord(parsed) && typeof parsed.model === 'string' && parsed.model.length > 0) {
        echoedModel = parsed.model
      }
    } catch {
      // Non-JSON or omitted model echo on HTTP 200 still confirms live inference reachability.
    }
    return {
      state: 'ok',
      latencyMs,
      ...(host === undefined ? {} : { host }),
      modelIds: [echoedModel],
    }
  } catch (error) {
    const latencyMs = Date.now() - startedAt
    if (error !== null && typeof error === 'object'
      && ((error as { readonly name?: unknown }).name === 'TimeoutError' || (error as { readonly name?: unknown }).name === 'AbortError')) {
      return { state: 'unknown', latencyMs, ...(host === undefined ? {} : { host }) }
    }
    return { state: 'failed', latencyMs, ...(host === undefined ? {} : { host }) }
  }
}

/** The llm-pi-ai namespace revision the route was read at, for test-result binding. */
function savedRouteRevision(controller: Partial<SettingsWriteSeam>, route: string): number | undefined {
  void route
  const described = controller.describe?.()
  if (described === null || typeof described !== 'object') return undefined
  const namespaces = (described as { readonly namespaces?: unknown }).namespaces
  if (!Array.isArray(namespaces)) return undefined
  const namespace = namespaces.find((candidate): candidate is Record<string, unknown> =>
    candidate !== null && typeof candidate === 'object' && (candidate as { readonly ns?: unknown }).ns === MODEL_CONFIG_NAMESPACE)
  const revision = namespace?.revision
  return typeof revision === 'number' && Number.isSafeInteger(revision) ? revision : undefined
}

/** Whether a credential currently resolves for the route's declared ref. The value is never
 *  read here — only the presence fact. */
async function savedRouteCredentialConfigured(ctx: { get: (name: string) => unknown }, apiKeyEnv: unknown): Promise<boolean> {
  if (typeof apiKeyEnv !== 'string') return false
  const credentials = ctx.get('credentials') as Partial<CredentialSeam> | undefined
  if (typeof credentials?.describe !== 'function') return false
  try {
    const info = await credentials.describe(credentialRef(apiKeyEnv)) as { readonly configured?: unknown }
    return info !== null && typeof info === 'object' && info.configured === true
  } catch {
    return false
  }
}

/** ADR-0339: credential refs the SAVED configuration declares (their routes' apiKeyEnv names).
 *  A describe failure reads as "nothing declared" — the fixed app names stay the only allowlist. */
function declaredCredentialRefs(controller: Partial<SettingsWriteSeam>): Set<string> {
  const names = new Set<string>()
  const described = controller.describe?.()
  if (described === null || typeof described !== 'object') return names
  const namespaces = (described as { readonly namespaces?: unknown }).namespaces
  if (!Array.isArray(namespaces)) return names
  const namespace = namespaces.find((candidate): candidate is Record<string, unknown> =>
    candidate !== null && typeof candidate === 'object' && (candidate as { readonly ns?: unknown }).ns === MODEL_CONFIG_NAMESPACE)
  if (namespace === undefined) return names
  const section = namespace.value ?? namespace.user
  const providers = section !== null && typeof section === 'object' ? (section as { readonly providers?: unknown }).providers : undefined
  if (providers === null || typeof providers !== 'object') return names
  for (const profile of Object.values(providers as Record<string, unknown>)) {
    const ref = profile !== null && typeof profile === 'object' ? (profile as { readonly apiKeyEnv?: unknown }).apiKeyEnv : undefined
    if (typeof ref === 'string' && CREDENTIAL_REF_NAME.test(ref)) names.add(ref)
  }
  return names
}

/** The catalog half of the session controller this seam needs (session-controller/src/index.ts:309). */
interface ModelCatalogSeam {
  readonly modelCatalog: () => Promise<unknown>
}

/** The default-model write half (agent-default-model/src/index.ts:82) plus its reader. */
interface DefaultModelSeam {
  readonly currentSelection: () => unknown
  readonly saveSelection: (next: { readonly provider: string, readonly model: string, readonly reasoningEffort?: string }) => Promise<unknown>
}

/** Availability diagnostics for one selection against the live catalog. `saveSelection` writes
 *  blindly (the base says its consumer owns this), so this check is what keeps an unusable
 *  default out of the settings document. */
function selectionRefusal(catalog: unknown, provider: string, model: string, effort: string | undefined): string | undefined {
  if (catalog === null || typeof catalog !== 'object') return 'bridge-model-catalog-unreadable'
  const groups = (catalog as { readonly groups?: unknown }).groups
  if (!Array.isArray(groups)) return 'bridge-model-catalog-unreadable'
  const group = groups.find((candidate): candidate is Record<string, unknown> =>
    candidate !== null && typeof candidate === 'object' && (candidate as { readonly id?: unknown }).id === provider)
  if (group === undefined) return 'bridge-model-selection-unknown'
  const models = Array.isArray(group.models) ? group.models : []
  const found = models.find((candidate): candidate is Record<string, unknown> =>
    candidate !== null && typeof candidate === 'object' && (candidate as { readonly id?: unknown }).id === model)
  if (found === undefined) return 'bridge-model-selection-unknown'
  if (effort !== undefined) {
    const reasoning = found.reasoning !== null && typeof found.reasoning === 'object' ? found.reasoning as Record<string, unknown> : undefined
    const efforts = reasoning !== undefined && Array.isArray(reasoning.efforts) ? reasoning.efforts : []
    const known = efforts.some(candidate => candidate !== null && typeof candidate === 'object' && (candidate as { readonly id?: unknown }).id === effort)
    if (!known) return 'bridge-model-effort-unknown'
  }
  return undefined
}

/** One route profile exactly as the surface may declare it: unknown members are refused, not
 *  ignored (a surface cannot smuggle `headers` or any deployment-owned field through save).
 *  Two shapes exist (ADR-0343): the full declaration (api + baseURL + models) and the key-only
 *  catalog shape (apiKeyEnv alone) for a provider the installed catalog ships — the catalog
 *  supplies endpoint, protocol, display name and models, and the profile overrides them field
 *  by field (llm-pi-ai config.ts). Membership is the caller's question; the grammar alone
 *  cannot know the directory. */
function readRouteProfile(raw: unknown): { readonly profile: Record<string, unknown>, readonly apiKeyEnv?: string, readonly shape: 'declared' | 'catalog' } | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const record = raw as Record<string, unknown>
  const allowed = new Set(['displayName', 'api', 'baseURL', 'apiKeyEnv', 'models'])
  if (!Object.keys(record).every(key => allowed.has(key))) return undefined
  const displayName = record.displayName
  if (displayName !== undefined && (typeof displayName !== 'string' || displayName !== displayName.trim() || displayName.length === 0 || displayName.length > 64)) {
    return undefined
  }
  const apiKeyEnv = record.apiKeyEnv
  if (apiKeyEnv !== undefined && (typeof apiKeyEnv !== 'string' || !CREDENTIAL_REF_NAME.test(apiKeyEnv))) return undefined
  if (record.api === undefined && record.baseURL === undefined && record.models === undefined) {
    if (apiKeyEnv === undefined) return undefined
    return {
      profile: {
        ...(displayName === undefined ? {} : { displayName }),
        apiKeyEnv,
      },
      apiKeyEnv,
      shape: 'catalog',
    }
  }
  const api = record.api
  if (typeof api !== 'string' || !MODEL_API.has(api)) return undefined
  const baseURL = record.baseURL
  if (typeof baseURL !== 'string' || baseURL !== baseURL.trim() || baseURL.length === 0 || baseURL.length > 2048) return undefined
  let parsed: URL
  try {
    parsed = new URL(baseURL)
  } catch {
    return undefined
  }
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
    || parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') {
    return undefined
  }
  const models = record.models
  if (!Array.isArray(models) || models.length === 0 || models.length > 64) return undefined
  const cleaned: { readonly id: string }[] = []
  for (const entry of models) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return undefined
    const model = entry as Record<string, unknown>
    if (!Object.keys(model).every(key => key === 'id')) return undefined
    const id = model.id
    if (typeof id !== 'string' || id !== id.trim() || id.length === 0 || id.length > 128) return undefined
    cleaned.push({ id })
  }
  return {
    profile: {
      ...(displayName === undefined ? {} : { displayName }),
      api,
      baseURL,
      ...(apiKeyEnv === undefined ? {} : { apiKeyEnv }),
      models: cleaned,
    },
    ...(apiKeyEnv === undefined ? {} : { apiKeyEnv }),
    shape: 'declared',
  }
}

function readWorkspaceRequest(payload: readonly unknown[], keys: readonly string[]): Record<string, unknown> | undefined {
  if (payload.length !== 1) return undefined
  const input = payload[0]
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return undefined
  const record = input as Record<string, unknown>
  const present = Object.keys(record)
  if (present.length !== keys.length || !present.every((key) => keys.includes(key))) return undefined
  return record
}

/** One request object whose key set is `required` plus an allowed `optional` subset. */
function readRequestWithOptional(payload: readonly unknown[], required: readonly string[], optional: readonly string[]): Record<string, unknown> | undefined {
  if (payload.length !== 1) return undefined
  const input = payload[0]
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return undefined
  const record = input as Record<string, unknown>
  const present = Object.keys(record)
  if (!present.every(key => required.includes(key) || optional.includes(key))) return undefined
  if (!required.every(key => present.includes(key))) return undefined
  return record
}

/** One workspace-file request: the workspace root it is confined to, plus the path and range.
 *  An empty path names the workspace root itself, and only the listing accepts it. */
function readFileRequest(payload: readonly unknown[], keys: readonly string[], allowEmptyPath: boolean, rangeKeys: readonly string[] = ['offset', 'limit']): Record<string, unknown> | undefined {
  const record = readWorkspaceRequest(payload, keys)
  if (record === undefined) return undefined
  if (!isAdoptablePath(record.workspaceRoot)) return undefined
  if (typeof record.path !== 'string' || record.path.includes('\u0000') || record.path.length > 4096
    || (!allowEmptyPath && record.path === '')) {
    return undefined
  }
  if (keys.includes('range')) {
    const range = record.range
    if (range === null || typeof range !== 'object' || Array.isArray(range)) return undefined
    const present = Object.keys(range)
    if (!present.every((key) => rangeKeys.includes(key))) return undefined
    for (const value of Object.values(range)) {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return undefined
    }
  }
  return record
}

/**
 * Resolve the file scope for one workspace root from a **live session** (ADR-0207).
 * The base derives a scope's `workspaceRoot` from a session header's cwd, falling back to the
 * sandbox policy root (`workspaceFileScope` lookup). Sage mints no session id: with no live
 * session bound to the requested root there is no scope, and the caller gets a named refusal
 * instead of a fabricated identity.
 */
function resolveFileScope(ctx: BridgeContext, workspaceRoot: string): WorkspaceFileScopeLike | undefined {
  const sessions = ctx.get('sessions') as Partial<SessionsProvider> | undefined
  if (typeof sessions?.list !== 'function') return undefined
  let live: unknown
  try {
    live = sessions.list()
  } catch {
    return undefined
  }
  if (!Array.isArray(live)) return undefined
  for (const session of live) {
    const header = (session as { readonly header?: unknown } | null)?.header as SessionHeaderLike | undefined
    const id = header?.id
    const cwd = header?.cwd
    if (typeof id !== 'string' || id === '' || typeof cwd !== 'string' || cwd !== workspaceRoot) continue
    return { sessionId: id, workspaceRoot }
  }
  return undefined
}

const MCP_SERVER_NAME_RE = /^[A-Za-z0-9_-]{1,32}$/u
const MCP_ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/u
const MCP_HEADER_KEY_RE = /^[A-Za-z0-9-]{1,64}$/u

function redactEphemeralText(text: string, secrets: ReadonlySet<string>): string {
  if (secrets.size === 0) return text
  let out = text
  for (const secret of [...secrets].filter((item) => item.length >= 4).sort((a, b) => b.length - a.length)) {
    out = out.replaceAll(secret, '[redacted]')
  }
  return out
}

function parseMcpProbeConfig(raw: unknown): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined
  const serverName = typeof raw.serverName === 'string' && MCP_SERVER_NAME_RE.test(raw.serverName)
    ? raw.serverName : undefined
  if (serverName === undefined) return undefined
  if (raw.expandTemplates !== undefined && typeof raw.expandTemplates !== 'boolean') return undefined
  const expandTemplates = raw.expandTemplates === true

  if (raw.transport === 'stdio') {
    const allowed = new Set(['transport', 'serverName', 'command', 'args', 'env', 'cwd', 'expandTemplates'])
    if (!Object.keys(raw).every((k) => allowed.has(k))) return undefined
    if (typeof raw.command !== 'string' || raw.command.trim() === '' || raw.command.length > 512 || raw.command.includes('\u0000')) {
      return undefined
    }
    const rawArgs = raw.args === undefined ? [] : raw.args
    if (!Array.isArray(rawArgs) || rawArgs.length > 72
      || rawArgs.some((arg) => typeof arg !== 'string' || arg.length > 8192 || arg.includes('\u0000'))) {
      return undefined
    }
    const rawEnv = raw.env === undefined ? {} : raw.env
    if (!isRecord(rawEnv)) return undefined
    const envEntries = Object.entries(rawEnv)
    if (envEntries.length > 32
      || !envEntries.every(([k, v]) => MCP_ENV_KEY_RE.test(k) && typeof v === 'string' && v.length <= 512 && !v.includes('\u0000'))) {
      return undefined
    }
    const cwd = raw.cwd === undefined ? '' : raw.cwd
    if (typeof cwd !== 'string' || cwd.length > 512 || cwd.includes('\u0000')) return undefined
    return {
      transport: 'stdio',
      serverName,
      command: raw.command,
      args: [...(rawArgs as string[])],
      env: Object.fromEntries(envEntries as [string, string][]),
      cwd,
      expandTemplates,
      toolCallTimeoutMs: 10_000,
      closeTimeoutMs: 3_000,
      failOnStartupError: false,
    }
  }

  if (raw.transport === 'streamable-http') {
    const allowed = new Set(['transport', 'serverName', 'url', 'headers', 'expandTemplates'])
    if (!Object.keys(raw).every((k) => allowed.has(k))) return undefined
    if (typeof raw.url !== 'string' || raw.url.trim() === '' || raw.url.length > 512
      || raw.url.includes('\u0000') || !/^https?:\/\//u.test(raw.url)) {
      return undefined
    }
    const rawHeaders = raw.headers === undefined ? {} : raw.headers
    if (!isRecord(rawHeaders)) return undefined
    const headerEntries = Object.entries(rawHeaders)
    if (headerEntries.length > 32
      || !headerEntries.every(([k, v]) => MCP_HEADER_KEY_RE.test(k) && typeof v === 'string' && v.length <= 512 && !v.includes('\u0000'))) {
      return undefined
    }
    return {
      transport: 'streamable-http',
      serverName,
      url: raw.url,
      headers: Object.fromEntries(headerEntries as [string, string][]),
      expandTemplates,
      toolCallTimeoutMs: 10_000,
      closeTimeoutMs: 3_000,
      failOnStartupError: false,
    }
  }

  return undefined
}

async function loadMcpProbeRunner(deps: BridgeCallDeps): Promise<McpProbeRunner | undefined> {
  if (typeof deps.probeMcpServer === 'function') return deps.probeMcpServer
  const clientPkg = '@deepseek-ai/dsh-mcp-client'
  const specifier = deps.profileDir !== undefined && deps.profileDir !== ''
    ? pathToFileURL(join(deps.profileDir, 'node_modules', '@deepseek-ai', 'dsh-mcp-client', 'lib', 'index.js')).href
    : clientPkg
  try {
    const mod = await import(/* @vite-ignore */ specifier) as { readonly probeServer?: unknown }
    return typeof mod.probeServer === 'function' ? mod.probeServer as McpProbeRunner : undefined
  } catch {
    return undefined
  }
}

/**
 * Execute one allowlisted bridge call against the booted context.
 * @param ctx - Host context that may or may not carry the requested provider.
 * @param endpoint - endpoint name from the frozen map, e.g. `settings/describe`.
 * @param payload - the endpoint's own arguments; validated here, never forwarded blindly.
 * @param deps - per-boot state the plain endpoints cannot own (ticket 014's open upload sessions).
 * @returns the normalized outcome; a refusal never touches a provider.
 */
export async function resolveBridgeCall(ctx: BridgeContext, endpoint: string, payload: readonly unknown[] = [], deps: BridgeCallDeps = {}): Promise<BridgeOutcome> {
  const kind = Object.hasOwn(BRIDGE_ENDPOINTS, endpoint) ? BRIDGE_ENDPOINTS[endpoint] : undefined
  if (kind === undefined) return { ok: false, code: 'bridge-endpoint-unsupported' }

  if (endpoint === 'settings/describe') {
    if (payload.length !== 0) return { ok: false, code: 'bridge-payload-invalid' }
    const provider = ctx.get('settingsController') as Partial<SettingsDescribeProvider> | undefined
    if (typeof provider?.describe !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let value: unknown
    try {
      value = await provider.describe()
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (isProbeEnabled('CREDENTIAL_SEAM_PROBE')) {
      try {
        const record = value as { readonly namespaces?: readonly Record<string, unknown>[] }
        const namespaces = Array.isArray(record.namespaces) ? record.namespaces : []
        const ns = namespaces.find(candidate => candidate.ns === 'llm-pi-ai')
        const providersOf = (section: unknown) => {
          const record2 = section !== null && typeof section === 'object' ? section as Record<string, unknown> : undefined
          const providers = record2 !== null && record2 !== undefined && typeof record2.providers === 'object' && record2.providers !== null ? record2.providers as Record<string, unknown> : undefined
          return providers === undefined ? null : Object.keys(providers)
        }
        writeProbeStdout('DESCRIBE-PROBE', JSON.stringify({
          n: namespaces.length,
          ns: ns?.ns,
          revision: ns?.revision,
          hasUser: ns !== undefined && 'user' in ns,
          hasValue: ns !== undefined && 'value' in ns,
          userProviders: providersOf(ns?.user),
          valueProviders: providersOf(ns?.value),
        }))
      } catch { /* probe only */ }
    }
    return crossable(value)
  }

  if (endpoint === 'directory/pick') {
    if (payload.length !== 0) return { ok: false, code: 'bridge-payload-invalid' }
    const picker = ctx.get('directoryPickerController') as Partial<DirectoryPickerControllerProvider> | undefined
    if (typeof picker?.pick !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    // `pick` is a cancellation-parameter method: it wants a signal, and the picker may block on a
    // person. The signal lives exactly as long as this call; nothing is cancelled while it waits.
    const cancellation = new AbortController()
    let picked: unknown
    try {
      picked = await picker.pick(cancellation.signal)
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      cancellation.abort()
    }
    // `null` is the picker's own "the user cancelled" answer — a fact, not a failure.
    if (picked === null || picked === undefined) return { ok: true, result: { path: null } }
    if (!isAdoptablePath(picked)) return { ok: false, code: 'bridge-result-not-plain-data' }
    return { ok: true, result: { path: picked } }
  }

  if (endpoint === 'workspace/create') {
    const input = payload.length === 1 ? payload[0] : undefined
    if (payload.length !== 1 || input === null || typeof input !== 'object' || Array.isArray(input)) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const path = (input as { readonly path?: unknown }).path
    if (!isAdoptablePath(path)) return { ok: false, code: 'bridge-path-invalid' }
    const controller = ctx.get('workspaceController') as Partial<WorkspaceControllerProvider> | undefined
    if (typeof controller?.create !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let created: unknown
    try {
      created = await controller.create({ path })
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
    return crossable(created)
  }

  if (endpoint === 'session/select-model') {
    const record = readRequestWithOptional(payload, ['sessionId', 'provider', 'model'], ['reasoningEffort'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (typeof record.provider !== 'string' || record.provider === '' || typeof record.model !== 'string' || record.model === '') {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    if (record.reasoningEffort !== undefined && typeof record.reasoningEffort !== 'string') {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const sessions = ctx.get('sessionController') as Partial<SessionControllerProvider> | undefined
    if (typeof sessions?.selectModel !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    try {
      return crossable(await sessions.selectModel({
        sessionId: record.sessionId,
        provider: record.provider,
        model: record.model,
        ...(record.reasoningEffort === undefined ? {} : { reasoningEffort: record.reasoningEffort }),
      }))
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
  }

  if (endpoint === 'workspace/rename') {
    const record = readWorkspaceRequest(payload, ['workspaceId', 'title'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.workspaceId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (!isWorkspaceTitle(record.title)) return { ok: false, code: 'bridge-workspace-title-invalid' }
    const controller = ctx.get('workspaceController') as Partial<WorkspaceControllerProvider> | undefined
    if (typeof controller?.rename !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let renamed: unknown
    try {
      renamed = await controller.rename({ workspaceId: record.workspaceId, title: record.title })
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
    return crossable(renamed)
  }

  if (endpoint === 'workspace/delete') {
    const record = readWorkspaceRequest(payload, ['workspaceId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.workspaceId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const controller = ctx.get('workspaceController') as Partial<WorkspaceControllerProvider> | undefined
    // The base's delete removes the registration and keeps the directory and every session log;
    // this bridge adds nothing to that call — no filesystem reach exists on this side at all.
    if (typeof controller?.delete !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let removed: unknown
    try {
      removed = await controller.delete({ workspaceId: record.workspaceId })
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
    return crossable(removed)
  }

  if (endpoint === 'workspace/insert-before') {
    const record = readWorkspaceRequest(payload, Object.hasOwn(payload[0] ?? {}, 'beforeWorkspaceId')
      ? ['workspaceId', 'beforeWorkspaceId']
      : ['workspaceId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.workspaceId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const before = record.beforeWorkspaceId
    if (before !== undefined && (!isWorkspaceRef(before) || before === record.workspaceId)) {
      return { ok: false, code: 'bridge-workspace-ref-invalid' }
    }
    const controller = ctx.get('workspaceController') as Partial<WorkspaceControllerProvider> | undefined
    if (typeof controller?.insertBefore !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let ordered: unknown
    try {
      ordered = before === undefined
        ? await controller.insertBefore({ workspaceId: record.workspaceId })
        : await controller.insertBefore({ workspaceId: record.workspaceId, beforeWorkspaceId: before })
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
    return crossable(ordered)
  }

  if (endpoint === 'session/create') {
    const record = readRequestWithOptional(
      payload,
      ['cwd'],
      ['agentPreset', 'allowedToolCategories', 'allowedMcpServers', 'allowExternalWrite', 'allowedTools'],
    )
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isAdoptablePath(record.cwd)) return { ok: false, code: 'bridge-path-invalid' }
    let agentPreset: string | undefined
    if (Object.hasOwn(record, 'agentPreset') && record.agentPreset !== undefined) {
      if (!isWorkspaceRef(record.agentPreset)) return { ok: false, code: 'bridge-agent-preset-invalid' }
      const rawPreset = record.agentPreset as string
      // NA-11 (ADR-0586 D2, revising ADR-0432 D3): allow MGT-001..003 interactive advisory sessions
      // alongside AGT-001..050 and standard; unknown MGT/AGT presets remain refused by name.
      if (!/^(?:standard|agt-(?:00[1-9]|0[1-4][0-9]|050)|mgt-00[1-3])$/u.test(rawPreset)) {
        return { ok: false, code: 'bridge-agent-preset-unknown' }
      }
      agentPreset = rawPreset
    }
    const createPolicy = agentPreset === undefined
      ? undefined
      : parseRuntimeToolWhitelistObject(record, agentPreset)
    if (agentPreset !== undefined && createPolicy === undefined) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const sessions = ctx.get('sessionController') as (Partial<SessionControllerProvider> & { setSessionTools?: (sid: string, tools: readonly unknown[]) => void }) | undefined
    if (typeof sessions?.create !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let created: unknown
    try {
      created = await sessions.create({
        cwd: record.cwd as string,
        ...(agentPreset === undefined ? {} : { agentPreset }),
      })
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
    if (createPolicy !== undefined && isRecord(created)) {
      const createdId = typeof created.id === 'string' && created.id !== ''
        ? created.id
        : typeof created.sessionId === 'string' && created.sessionId !== ''
          ? created.sessionId
          : undefined
      if (createdId !== undefined) {
        applySessionRuntimeToolWhitelist(ctx, deps, createdId, createPolicy, sessions)
      }
    }
    return crossable(created)
  }

  if (endpoint === 'session/prompt') {
    const record = readRequestWithOptional(
      payload,
      ['requestId', 'sessionId', 'mode', 'text'],
      ['receipts', 'agentPreset', 'allowedToolCategories', 'allowedMcpServers', 'allowExternalWrite', 'allowedTools'],
    )
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.requestId) || !isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (record.mode !== 'queue' && record.mode !== 'steer') return { ok: false, code: 'bridge-payload-invalid' }
    // Ticket 014: the base requires "at least one non-whitespace text part or attachment", so with
    // staged receipts the text may be empty; without them it must carry the message.
    const receipts = Array.isArray(record.receipts)
      ? record.receipts.filter((entry): entry is string => isWorkspaceRef(entry))
      : []
    if (record.receipts !== undefined
      && (!Array.isArray(record.receipts) || receipts.length !== record.receipts.length
        || receipts.length === 0 || receipts.length > 16)) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    if (typeof record.text !== 'string' || record.text.length > 65536) return { ok: false, code: 'bridge-payload-invalid' }
    const extracted = extractSessionRuntimeToolWhitelistFromText(record.text)
    const promptText = extracted.cleanText
    if (promptText.length > 32768) return { ok: false, code: 'bridge-payload-invalid' }
    if (promptText.trim() === '' && receipts.length === 0) return { ok: false, code: 'bridge-payload-invalid' }

    let explicitPromptPolicy: SessionRuntimeToolWhitelist | undefined
    if (
      record.agentPreset !== undefined
      || record.allowedToolCategories !== undefined
      || record.allowedMcpServers !== undefined
      || record.allowExternalWrite !== undefined
      || record.allowedTools !== undefined
    ) {
      const existingPreset = SESSION_POLICIES_BY_CTX.get(ctx as unknown as object)?.get(record.sessionId as string)?.presetId
      explicitPromptPolicy = parseRuntimeToolWhitelistObject(record, existingPreset ?? 'standard')
      if (explicitPromptPolicy === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    }

    const sessions = ctx.get('sessionController') as (Partial<SessionControllerProvider> & { setSessionTools?: (sid: string, tools: readonly unknown[]) => void }) | undefined
    if (typeof sessions?.prompt !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }

    const effectivePolicy = explicitPromptPolicy ?? extracted.policy
    if (effectivePolicy !== undefined) {
      applySessionRuntimeToolWhitelist(ctx, deps, record.sessionId as string, effectivePolicy, sessions)
    }
    const hookedTools = ensureToolsServiceHooked(ctx)
    const prevActiveTurnSessionId = hookedTools?.activeTurnSessionId
    if (hookedTools !== null) {
      hookedTools.activeTurnSessionId = record.sessionId as string
    }

    // The base's own ack shape: `{accepted: true}` means "entered the inbox" and nothing more.
    const cancellation = new AbortController()
    try {
      const accepted = await sessions.prompt({
        requestId: record.requestId as string,
        sessionId: record.sessionId as string,
        mode: record.mode,
        content: [
          ...(promptText.trim() === '' ? [] : [{ type: 'text' as const, text: promptText }]),
          ...receipts.map((receiptId) => ({ type: 'file' as const, receiptId })),
        ],
      }, cancellation.signal)
      return crossable(accepted)
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      if (hookedTools !== null && hookedTools.activeTurnSessionId === record.sessionId) {
        hookedTools.activeTurnSessionId = prevActiveTurnSessionId
      }
      cancellation.abort()
    }
  }

  if (endpoint === 'attachment/upload-begin') {
    const keys = Object.hasOwn(payload[0] ?? {}, 'name') ? ['sessionId', 'name', 'bytes'] : ['sessionId', 'bytes']
    const record = readWorkspaceRequest(payload, keys)
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (typeof record.bytes !== 'number' || !Number.isSafeInteger(record.bytes) || record.bytes < 0) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    if (record.name !== undefined && (typeof record.name !== 'string' || record.name === ''
      || record.name !== record.name.trim() || record.name.includes('\u0000') || record.name.length > 255)) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    if (deps.uploads === undefined) return { ok: false, code: 'bridge-provider-unavailable' }
    // Begin is only useful when the streaming half exists: refuse before minting an upload id.
    const uploadsProvider = ctx.get('fileUploads') as Partial<FileUploadsProvider> | undefined
    if (typeof uploadsProvider?.uploadStream !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const begun = deps.uploads.begin({
      sessionId: record.sessionId as string,
      ...(record.name === undefined ? {} : { name: record.name as string }),
      bytes: record.bytes,
    })
    return begun.ok ? { ok: true, result: { uploadId: begun.uploadId } } : { ok: false, code: begun.code }
  }

  if (endpoint === 'attachment/upload-chunk') {
    const record = readWorkspaceRequest(payload, ['uploadId', 'seq', 'data', 'final'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.uploadId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (typeof record.seq !== 'number' || !Number.isSafeInteger(record.seq) || record.seq < 0) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    if (typeof record.final !== 'boolean') return { ok: false, code: 'bridge-payload-invalid' }
    const bytes = decodeCanonicalBase64(record.data)
    if (bytes === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (deps.uploads === undefined) return { ok: false, code: 'bridge-provider-unavailable' }
    const pushed = deps.uploads.pushChunk({
      uploadId: record.uploadId as string,
      seq: record.seq,
      data: bytes,
      final: record.final,
    })
    return pushed.ok ? { ok: true, result: { accepted: true } } : { ok: false, code: pushed.code }
  }

  if (endpoint === 'attachment/upload-commit') {
    const record = readWorkspaceRequest(payload, ['uploadId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.uploadId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (deps.uploads === undefined) return { ok: false, code: 'bridge-provider-unavailable' }
    const uploadsProvider = ctx.get('fileUploads') as Partial<FileUploadsProvider> | undefined
    if (typeof uploadsProvider?.uploadStream !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    try {
      const outcome = await deps.uploads.commit(record.uploadId as string, (input) => Promise.resolve(uploadsProvider.uploadStream!({
        sessionId: input.sessionId,
        data: input.data,
        signal: input.signal,
        ...(input.name === undefined ? {} : { name: input.name }),
      })))
      if (!outcome.ok) return { ok: false, code: outcome.code }
      return crossable(outcome.value)
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
  }

  if (endpoint === 'attachment/upload-abort') {
    const record = readWorkspaceRequest(payload, ['uploadId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.uploadId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (deps.uploads === undefined) return { ok: false, code: 'bridge-provider-unavailable' }
    const aborted = deps.uploads.abort(record.uploadId as string)
    return aborted.ok ? { ok: true, result: { cancelled: true } } : { ok: false, code: aborted.code }
  }

  if (endpoint === 'session/cancel') {
    const record = readWorkspaceRequest(payload, ['sessionId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const sessions = ctx.get('sessionController') as Partial<SessionControllerProvider> | undefined
    if (typeof sessions?.cancel !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const cancellation = new AbortController()
    try {
      return crossable(await sessions.cancel({ sessionId: record.sessionId as string }, cancellation.signal))
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      cancellation.abort()
    }
  }

  if (endpoint === 'session/queue-remove') {
    const record = readWorkspaceRequest(payload, ['sessionId', 'itemId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId) || !isWorkspaceRef(record.itemId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const sessions = ctx.get('sessionController') as Partial<SessionControllerProvider> | undefined
    if (typeof sessions?.updateQueue !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    try {
      return crossable(await sessions.updateQueue({ sessionId: record.sessionId as string, itemId: record.itemId as string, action: { kind: 'remove' } }))
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
  }

  if (endpoint === 'session/queue-edit') {
    const record = readWorkspaceRequest(payload, ['sessionId', 'itemId', 'text'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId) || !isWorkspaceRef(record.itemId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (typeof record.text !== 'string' || record.text.trim() === '' || record.text.length > 32768) return { ok: false, code: 'bridge-payload-invalid' }
    const sessions = ctx.get('sessionController') as Partial<SessionControllerProvider> | undefined
    if (typeof sessions?.updateQueue !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    try {
      return crossable(await sessions.updateQueue({ sessionId: record.sessionId as string, itemId: record.itemId as string, action: { kind: 'edit', content: [{ type: 'text', text: record.text }] } }))
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
  }

  if (endpoint === 'skills/snapshot') {
    if (payload.length !== 0) return { ok: false, code: 'bridge-payload-invalid' }
    // Ticket 038 (US-189): the mounted skills catalog, read through the base's own registry
    // (`ctx.skills.snapshot`) — bounded summaries only; `complete` says whether discovery
    // finished (an incomplete observation is never a claim that a skill is gone).
    const skills = ctx.get('skills') as Partial<{ snapshot: (options: {}) => unknown }> | undefined
    if (typeof skills?.snapshot !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let value: unknown
    try {
      value = await skills.snapshot({})
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (!isRecord(value) || !Array.isArray(value.skills)) return { ok: false, code: 'bridge-result-not-plain-data' }
    const rows = value.skills.slice(0, 500).map((entry) => {
      if (!isRecord(entry)) return null
      const name = boundedLabel(entry.name, 128)
      if (name === null) return null
      const displayName = boundedLabel(entry.displayName, 128)
      const invocation = isRecord(entry.invocation) ? entry.invocation : {}
      return {
        name,
        ...(displayName === null ? {} : { displayName }),
        description: boundedLabel(entry.description, 200),
        source: boundedLabel(entry.source, 64),
        provider: boundedLabel(entry.provider, 64),
        modelInvocable: invocation.modelInvocable === true,
        userInvocable: invocation.userInvocable === true,
      }
    }).filter((row) => row !== null)
    return crossable({ skills: rows, complete: value.complete === true })
  }

  if (endpoint === 'session/questions') {
    const record = readWorkspaceRequest(payload, ['sessionId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const relay = ctx.get('sageUserQuestionRelay') as Partial<UserQuestionsRelay> | undefined
    if (typeof relay?.list !== 'function') return { ok: false, code: 'question-relay-unavailable' }
    return crossable(relay.list(record.sessionId as string))
  }

  if (endpoint === 'session/answer') {
    const record = readWorkspaceRequest(payload, ['requestId', 'answers'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.requestId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (!Array.isArray(record.answers)) return { ok: false, code: 'bridge-payload-invalid' }
    const relay = ctx.get('sageUserQuestionRelay') as Partial<UserQuestionsRelay> | undefined
    if (typeof relay?.answer !== 'function') return { ok: false, code: 'question-relay-unavailable' }
    const outcome = relay.answer(record.requestId as string, record.answers)
    // The relay's own refusal codes cross as-is: `question-not-found` is exactly the honest
    // "it is no longer waiting" that US-178's receipt needs, not a folded transport failure.
    if (!outcome.ok) return { ok: false, code: outcome.code }
    return { ok: true, result: { accepted: true } }
  }

  // Batch C / T12: the `/` composer surface. The catalog is display-only discovery over the
  // same registry `commands/execute` dispatches against — a row exists only when the live
  // agent's scope actually registered it (preset commands like /compact, /goal included).
  if (endpoint === 'commands/catalog') {
    const record = readWorkspaceRequest(payload, ['sessionId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const commands = ctx.get('commands') as Partial<CommandsProvider> | undefined
    if (typeof commands?.list !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agents = ctx.get('agents') as Partial<AgentsProvider> | undefined
    if (typeof agents?.get !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agent = agents.get(record.sessionId as string)
    if (agent === undefined || agent === null) return { ok: false, code: 'bridge-session-not-live' }
    let value: unknown
    try {
      value = commands.list(agent)
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (!Array.isArray(value)) return { ok: false, code: 'bridge-commands-unreadable' }
    const entries = value.slice(0, 128).map((entry) => {
      if (!isRecord(entry)) return null
      const name = boundedLabel(entry.name, 64)
      const description = boundedLabel(entry.description, 400)
      if (name === null || description === null) return null
      const input = isRecord(entry.input) ? boundedLabel(entry.input.hint, 200) : null
      return { name, description, ...(input === null ? {} : { hint: input }) }
    }).filter((row): row is NonNullable<typeof row> => row !== null)
    return crossable({ entries })
  }

  if (endpoint === 'commands/execute') {
    const record = readWorkspaceRequest(payload, ['sessionId', 'line'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const line = boundedLabel(record.line, 4096)
    if (line === null || !line.startsWith('/')) return { ok: false, code: 'bridge-payload-invalid' }
    const commands = ctx.get('commands') as Partial<CommandsProvider> | undefined
    if (typeof commands?.execute !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agents = ctx.get('agents') as Partial<AgentsProvider> | undefined
    if (typeof agents?.get !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agent = agents.get(record.sessionId as string)
    if (agent === undefined || agent === null) return { ok: false, code: 'bridge-session-not-live' }
    const cancellation = new AbortController()
    try {
      const value = await commands.execute(agent, line, [], cancellation.signal)
      if (value === undefined) return { ok: false, code: 'bridge-command-unresolved' }
      if (!isRecord(value) || !isRecord(value.result)) return { ok: false, code: 'bridge-command-unreadable' }
      const result = value.result
      if (result.kind !== 'success' && result.kind !== 'error') return { ok: false, code: 'bridge-command-unreadable' }
      // ADR-0576: the lifecycle pairing id crosses verbatim, so main can bind the durable
      // `command/done` to the send that ran it. An identity is never clipped.
      const commandId = exactCommandId(value.commandId)
      return crossable({ kind: result.kind, text: boundedLabel(result.text, 16000), ...(commandId === null ? {} : { commandId }) })
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    } finally {
      cancellation.abort()
    }
  }

  // Batch C / T12: GoalBar's read half — the live agent's durable goal snapshot.
  if (endpoint === 'goals/get') {
    const record = readWorkspaceRequest(payload, ['sessionId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const goals = ctx.get('goals') as Partial<GoalsProvider> | undefined
    if (typeof goals?.get !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agents = ctx.get('agents') as Partial<AgentsProvider> | undefined
    if (typeof agents?.get !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agent = agents.get(record.sessionId as string)
    if (agent === undefined || agent === null) return { ok: false, code: 'bridge-session-not-live' }
    let value: unknown
    try {
      value = goals.get(agent)
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    // `goals.get` returns the live GoalView ({objective, phase, roundsStarted, activation})
    // or undefined for a session with no goal — both are readable outcomes, not failures.
    if (value === undefined || value === null) return crossable({ goal: null })
    if (!isRecord(value)) return { ok: false, code: 'bridge-goal-unreadable' }
    const objective = boundedLabel(value.objective, 400)
    const phase = boundedLabel(value.phase, 32)
    if (objective === null || phase === null) return { ok: false, code: 'bridge-goal-unreadable' }
    return crossable({
      goal: {
        objective,
        phase,
        roundsStarted: typeof value.roundsStarted === 'number' ? value.roundsStarted : null,
        maxGoalRounds: typeof value.maxGoalRounds === 'number' ? value.maxGoalRounds : null,
        activation: boundedLabel(value.activation, 16),
      },
    })
  }

  if (endpoint === 'session/plan-mode') {
    const record = readWorkspaceRequest(payload, ['sessionId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const planMode = ctx.get('planMode') as Partial<PlanModeProvider> | undefined
    if (typeof planMode?.get !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agents = ctx.get('agents') as Partial<AgentsProvider> | undefined
    if (typeof agents?.get !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agent = agents.get(record.sessionId as string)
    // Plan state is logged per live agent/session; no live agent is a named refusal, never a
    // manufactured "inactive" (a resumed-but-not-live session may hold a logged active state).
    if (agent === undefined || agent === null) return { ok: false, code: 'bridge-session-not-live' }
    let view: unknown
    try {
      view = planMode.get(agent)
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (!isRecord(view) || typeof view.active !== 'boolean') return { ok: false, code: 'bridge-plan-mode-unreadable' }
    // The controller returns `{active}` with `pending` only while a selection awaits the next
    // accepted pre-step; absent is "nothing queued", normalized so main never guesses.
    return { ok: true, result: { active: view.active, pending: view.pending === true } }
  }

  if (endpoint === 'session/plan-mode-switch') {
    const record = readWorkspaceRequest(payload, ['sessionId', 'active'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (typeof record.active !== 'boolean') return { ok: false, code: 'bridge-payload-invalid' }
    const planMode = ctx.get('planMode') as Partial<PlanModeProvider> | undefined
    if (typeof planMode?.set !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agents = ctx.get('agents') as Partial<AgentsProvider> | undefined
    if (typeof agents?.get !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agent = agents.get(record.sessionId as string)
    if (agent === undefined || agent === null) return { ok: false, code: 'bridge-session-not-live' }
    let outcome: unknown
    try {
      outcome = planMode.set(agent, record.active)
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    // The declared outcome set; anything else is unreadable, never folded into a success.
    if (outcome !== 'committed' && outcome !== 'queued' && outcome !== 'cancelled' && outcome !== 'noop') {
      return { ok: false, code: 'bridge-plan-mode-unreadable' }
    }
    return { ok: true, result: { outcome } }
  }

  if (endpoint === 'session/approvals') {
    const record = readWorkspaceRequest(payload, ['sessionId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const relay = ctx.get('sageApprovalRelay') as Partial<ApprovalRelay> | undefined
    if (typeof relay?.list !== 'function') return { ok: false, code: 'approval-relay-unavailable' }
    return crossable(relay.list(record.sessionId as string))
  }

  if (endpoint === 'session/approve') {
    const record = readWorkspaceRequest(payload, ['requestId', 'outcome'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.requestId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const relay = ctx.get('sageApprovalRelay') as Partial<ApprovalRelay> | undefined
    if (typeof relay?.answer !== 'function') return { ok: false, code: 'approval-relay-unavailable' }
    const outcome = relay.answer(record.requestId as string, record.outcome)
    // The relay's own refusal codes cross as-is: `approval-outcome-invalid` is exactly the
    // "not one of the two decision words" refusal, and `approval-not-found` the honest
    // "it is no longer waiting" — neither is folded into a transport failure.
    if (!outcome.ok) return { ok: false, code: outcome.code }
    return { ok: true, result: { accepted: true } }
  }

  if (endpoint === 'session/approval-withdraw') {
    const record = readWorkspaceRequest(payload, ['requestId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.requestId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const relay = ctx.get('sageApprovalRelay') as Partial<ApprovalRelay> | undefined
    if (typeof relay?.withdraw !== 'function') return { ok: false, code: 'approval-relay-unavailable' }
    const outcome = relay.withdraw(record.requestId as string)
    if (!outcome.ok) return { ok: false, code: outcome.code }
    return { ok: true, result: { withdrawn: true } }
  }

  if (endpoint === 'session/terminals') {
    const record = readWorkspaceRequest(payload, ['sessionId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const terminals = ctx.get('terminals') as Partial<TerminalsProvider> | undefined
    if (typeof terminals?.list !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agents = ctx.get('agents') as Partial<AgentsProvider> | undefined
    if (typeof agents?.get !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agent = agents.get(record.sessionId as string)
    // Terminal sessions are owner-scoped to a live agent; no live agent is a named refusal.
    if (agent === undefined || agent === null) return { ok: false, code: 'bridge-session-not-live' }
    let value: unknown
    try {
      value = terminals.list(agent)
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (!Array.isArray(value)) return { ok: false, code: 'bridge-terminal-unreadable' }
    const rows = value.slice(0, 16).map((entry) => {
      if (!isRecord(entry)) return null
      const terminalId = boundedLabel(entry.sessionId, 128)
      const backendType = boundedLabel(entry.type, 64)
      if (terminalId === null || backendType === null) return null
      const status = isRecord(entry.status) ? entry.status : null
      if (status === null || (status.kind !== 'running' && status.kind !== 'exited')) return null
      // `pid` and any cwd never cross — the panel shows identity, type and process status only.
      return {
        terminalId,
        name: boundedLabel(entry.name, 128),
        type: backendType,
        status: status.kind === 'exited'
          ? {
            kind: 'exited',
            exitCode: typeof status.exitCode === 'number' && Number.isInteger(status.exitCode) ? status.exitCode : null,
            signal: boundedLabel(status.signal, 32),
          }
          : { kind: 'running' },
      }
    }).filter((row) => row !== null)
    return crossable({ terminals: rows })
  }

  if (endpoint === 'session/terminal-read') {
    const keys = ['sessionId', 'terminalId']
    if (Object.hasOwn(payload[0] ?? {}, 'offset')) keys.push('offset')
    if (Object.hasOwn(payload[0] ?? {}, 'count')) keys.push('count')
    const record = readWorkspaceRequest(payload, keys)
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId) || !isWorkspaceRef(record.terminalId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    for (const key of ['offset', 'count'] as const) {
      const candidate = record[key]
      if (candidate !== undefined && (typeof candidate !== 'number' || !Number.isSafeInteger(candidate) || candidate < 0)) {
        return { ok: false, code: 'bridge-payload-invalid' }
      }
    }
    const terminals = ctx.get('terminals') as Partial<TerminalsProvider> | undefined
    if (typeof terminals?.read !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agents = ctx.get('agents') as Partial<AgentsProvider> | undefined
    if (typeof agents?.get !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const agent = agents.get(record.sessionId as string)
    if (agent === undefined || agent === null) return { ok: false, code: 'bridge-session-not-live' }
    let value: unknown
    try {
      value = terminals.read(agent, record.terminalId, {
        ...(record.offset === undefined ? {} : { offset: record.offset as number }),
        ...(record.count === undefined ? {} : { count: record.count as number }),
      })
    } catch {
      return { ok: false, code: 'bridge-terminal-unreadable' }
    }
    if (!isRecord(value) || typeof value.text !== 'string') return { ok: false, code: 'bridge-terminal-unreadable' }
    return crossable({
      text: value.text.length > 65_536 ? value.text.slice(0, 65_536) : value.text,
      totalLines: typeof value.totalLines === 'number' && Number.isSafeInteger(value.totalLines) ? value.totalLines : 0,
      lineBegin: typeof value.lineBegin === 'number' && Number.isSafeInteger(value.lineBegin) ? value.lineBegin : 0,
      lineEnd: typeof value.lineEnd === 'number' && Number.isSafeInteger(value.lineEnd) ? value.lineEnd : 0,
      truncated: value.truncated === true,
    })
  }

  if (endpoint === 'session/jobs') {
    const record = readWorkspaceRequest(payload, ['sessionId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const jobs = ctx.get('jobs') as Partial<JobsProvider> | undefined
    if (typeof jobs?.list !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let value: unknown
    try {
      // The registry's own owner fence applies: owned rows for this session plus unowned ones.
      value = jobs.list(record.sessionId as string)
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (!Array.isArray(value)) return { ok: false, code: 'bridge-job-unreadable' }
    const rows = value.slice(0, 64).map((entry) => {
      if (!isRecord(entry)) return null
      const id = boundedLabel(entry.id, 128)
      const kind = boundedLabel(entry.kind, 64)
      const label = boundedLabel(entry.label, 256)
      const status = boundedLabel(entry.status, 32)
      if (id === null || kind === null || label === null || status === null) return null
      if (status !== 'running' && status !== 'stopping' && status !== 'completed'
        && status !== 'killed' && status !== 'failed') return null
      const output = isRecord(entry.output) ? entry.output : null
      return {
        id,
        kind,
        label,
        owner: boundedLabel(entry.owner, 128),
        status,
        progress: boundedLabel(entry.progress, 256),
        detail: boundedLabel(entry.detail, 256),
        startedAt: typeof entry.startedAt === 'number' && Number.isFinite(entry.startedAt) ? entry.startedAt : null,
        finishedAt: typeof entry.finishedAt === 'number' && Number.isFinite(entry.finishedAt) ? entry.finishedAt : null,
        outputTotal: output !== null && typeof output.total === 'number' && Number.isSafeInteger(output.total) && output.total >= 0
          ? output.total
          : 0,
      }
    }).filter((row): row is NonNullable<typeof row> => row !== null)
    return crossable({ jobs: rows })
  }

  if (endpoint === 'session/job-output') {
    const record = readRequestWithOptional(payload, ['sessionId', 'jobId'], ['offset'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId) || !isWorkspaceRef(record.jobId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const offset = record.offset
    if (offset !== undefined && (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0)) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const jobs = ctx.get('jobs') as Partial<JobsProvider> | undefined
    if (typeof jobs?.list !== 'function' || typeof jobs?.readAt !== 'function') {
      return { ok: false, code: 'bridge-provider-unavailable' }
    }
    // The registry collapses "unknown" and "foreign" into plain errors; probing the caller-fenced
    // list first keeps both honest as `bridge-job-unknown` — the fence itself makes an owned job
    // of another session indistinguishable from a missing one, and that indistinguishability is
    // the privacy property, not a gap in the error table.
    let listed: unknown
    try {
      listed = jobs.list(record.sessionId as string)
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (!Array.isArray(listed)) return { ok: false, code: 'bridge-job-unreadable' }
    const visible = listed.some((entry) => isRecord(entry) && entry.id === record.jobId)
    if (!visible) return { ok: false, code: 'bridge-job-unknown' }
    let value: unknown
    try {
      // readAt is the observer face: absolute offsets, never the model's consuming cursor.
      value = jobs.readAt(record.jobId as string, offset === undefined ? 0 : offset, record.sessionId as string)
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (!isRecord(value) || !Array.isArray(value.chunks)) return { ok: false, code: 'bridge-job-unreadable' }
    let text = ''
    for (const chunk of value.chunks) {
      if (isRecord(chunk) && typeof chunk.text === 'string') text += chunk.text
    }
    return crossable({
      text: text.length > 65_536 ? text.slice(0, 65_536) : text,
      next: typeof value.next === 'number' && Number.isSafeInteger(value.next) ? value.next : 0,
      lossy: value.lossy === true,
    })
  }

  if (endpoint === 'schedule/catalog') {
    if (payload.length !== 1 || !isRecord(payload[0]) || Object.keys(payload[0]).length !== 0) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const schedule = ctx.get('schedule') as Partial<ScheduleProvider> | undefined
    if (typeof schedule?.catalog !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let value: unknown
    try {
      value = await schedule.catalog()
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (!Array.isArray(value)) return { ok: false, code: 'bridge-schedule-unreadable' }
    const entries = value.slice(0, 256).map((entry) => {
      if (!isRecord(entry)) return null
      const id = boundedLabel(entry.id, 128)
      const sessionId = boundedLabel(entry.sessionId, 128)
      const kind = boundedLabel(entry.kind, 32)
      const title = boundedLabel(entry.title, 160)
      const prompt = boundedLabel(entry.prompt, 4000)
      const scheduledAt = boundedLabel(entry.scheduledAt, 64)
      if (id === null || sessionId === null || kind === null || title === null || scheduledAt === null) return null
      if (entry.status !== 'active' && entry.status !== 'inactive') return null
      const lastDelivery = isRecord(entry.lastDelivery) ? entry.lastDelivery : null
      return {
        id,
        sessionId,
        kind,
        title,
        prompt,
        status: entry.status,
        scheduledAt,
        lastDeliveryAt: lastDelivery === null ? null : boundedLabel(lastDelivery.deliveredAt, 64),
      }
    }).filter((row): row is NonNullable<typeof row> => row !== null)
    return crossable({ entries })
  }

  if (endpoint === 'schedule/history') {
    const record = readRequestWithOptional(payload, ['sessionId', 'id', 'limit'], ['before'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId) || !isWorkspaceRef(record.id)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const limit = record.limit
    if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const before = record.before
    if (before !== undefined && !isWorkspaceRef(before)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const schedule = ctx.get('schedule') as Partial<ScheduleProvider> | undefined
    if (typeof schedule?.history !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let value: unknown
    try {
      value = await schedule.history({
        sessionId: record.sessionId,
        id: record.id,
        limit,
        ...(before === undefined ? {} : { before }),
      })
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (!isRecord(value)) return { ok: false, code: 'bridge-schedule-unreadable' }
    // The service's own named misses keep their identity.
    if (typeof value.code === 'string' && value.code !== '') return { ok: false, code: value.code }
    if (!Array.isArray(value.records)) return { ok: false, code: 'bridge-schedule-unreadable' }
    const records = value.records.slice(0, 100).map((item) => {
      if (!isRecord(item)) return null
      const scheduledAt = boundedLabel(item.scheduledAt, 64)
      const deliveredAt = boundedLabel(item.deliveredAt, 64)
      const messageId = boundedLabel(item.messageId, 128)
      if (scheduledAt === null || deliveredAt === null || messageId === null) return null
      return {
        scheduledAt,
        deliveredAt,
        messageId,
        prompt: boundedLabel(item.prompt, 4000),
      }
    }).filter((row): row is NonNullable<typeof row> => row !== null)
    return crossable({
      id: boundedLabel(value.id, 128),
      records,
      earlierRecordsUnavailable: value.earlierRecordsUnavailable === true,
    })
  }

  if (endpoint === 'schedule/create') {
    const record = readRequestWithOptional(
      payload,
      ['sessionId', 'title', 'prompt'],
      ['after_seconds', 'at', 'every_seconds', 'daily', 'weekly', 'cron'],
    )
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const title = boundedLabel(record.title, 120)
    const prompt = boundedLabel(record.prompt, 4000)
    if (title === null || prompt === null) return { ok: false, code: 'bridge-payload-invalid' }
    const selector = readScheduleSelector(record)
    if (selector === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    const schedule = ctx.get('schedule') as Partial<ScheduleProvider> | undefined
    if (typeof schedule?.create !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let value: unknown
    try {
      value = await schedule.create(record.sessionId as string, { title, prompt, ...selector })
    } catch (error) {
      // The service throws `ScheduleInputError` whose `.code` IS the stable refusal
      // (invalid_prompt / invalid_selector / not_future / …) — keep its identity.
      return {
        ok: false,
        code: isRecord(error) && typeof error.code === 'string' && error.code !== '' ? error.code : 'bridge-provider-failed',
      }
    }
    if (!isRecord(value)) return { ok: false, code: 'bridge-schedule-unreadable' }
    if (typeof value.code === 'string' && value.code !== '') return { ok: false, code: value.code }
    const created = scheduleRecordView(value)
    if (created === null) return { ok: false, code: 'bridge-schedule-unreadable' }
    return crossable({ record: created })
  }

  if (endpoint === 'schedule/delete') {
    const record = readWorkspaceRequest(payload, ['sessionId', 'id'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId) || !isWorkspaceRef(record.id)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const schedule = ctx.get('schedule') as Partial<ScheduleProvider> | undefined
    if (typeof schedule?.delete !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let value: unknown
    try {
      value = await schedule.delete({ sessionId: record.sessionId, id: record.id })
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (!isRecord(value)) return { ok: false, code: 'bridge-schedule-unreadable' }
    if (typeof value.code === 'string' && value.code !== '') return { ok: false, code: value.code }
    return crossable({ id: boundedLabel(value.id, 128), deleted: value.deleted === true })
  }

  if (endpoint === 'mcp/tools') {
    if (payload.length !== 1 || !isRecord(payload[0]) || Object.keys(payload[0]).length !== 0) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    // T6: the live tool registry IS the model-visible list — `ctx.tools.schemas()` builds the
    // same wire schemas the model is offered, so a `mcp__<server>__<tool>` row here proves
    // BOTH "mounted" and "visible to the model" with one fact, never two.
    const globalRead = readGlobalUnfilteredToolSchemas(ctx)
    if (!globalRead.ok) return { ok: false, code: globalRead.code }
    const schemas = globalRead.schemas
    const byServer = new Map<string, string[]>()
    for (const schema of schemas.slice(0, 2048)) {
      if (!isRecord(schema)) continue
      const name = boundedLabel(schema.name, 128)
      if (name === null || !name.startsWith('mcp__')) continue
      const rest = name.slice('mcp__'.length)
      const cut = rest.indexOf('__')
      const serverName = cut === -1 ? rest : rest.slice(0, cut)
      if (serverName === '' || serverName.length > 32) continue
      const listed = byServer.get(serverName) ?? []
      listed.push(name)
      byServer.set(serverName, listed)
    }
    return crossable({
      servers: [...byServer.entries()].map(([serverName, names]) => ({ serverName, tools: names.slice(0, 256) })),
    })
  }

  if (endpoint === 'mcp/probe') {
    if (payload.length !== 1 || !isRecord(payload[0])) return { ok: false, code: 'bridge-payload-invalid' }
    const reqRecord = payload[0]
    const reqAllowed = new Set(['config', 'ephemeralCredentials', 'timeoutMs'])
    if (!Object.keys(reqRecord).every((key) => reqAllowed.has(key))) return { ok: false, code: 'bridge-payload-invalid' }
    const probeConfig = parseMcpProbeConfig(reqRecord.config)
    if (probeConfig === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    const timeoutMs = reqRecord.timeoutMs === undefined ? 10_000 : reqRecord.timeoutMs
    if (typeof timeoutMs !== 'number' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 15_000) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const ephemeralMap = new Map<string, string>()
    const ephemeralSecrets = new Set<string>()
    if (reqRecord.ephemeralCredentials !== undefined) {
      if (!isRecord(reqRecord.ephemeralCredentials)) return { ok: false, code: 'bridge-payload-invalid' }
      const entries = Object.entries(reqRecord.ephemeralCredentials)
      if (entries.length > 16) return { ok: false, code: 'bridge-payload-invalid' }
      for (const [credName, credVal] of entries) {
        if (!MCP_CREDENTIAL_NAME.test(credName)
          || typeof credVal !== 'string' || credVal.length < 1 || credVal.length > 512
          || /[\u0000-\u001f\u007f]/u.test(credVal)) {
          return { ok: false, code: 'bridge-payload-invalid' }
        }
        ephemeralMap.set(credName, credVal)
        ephemeralSecrets.add(credVal)
        ephemeralSecrets.add(encodeURIComponent(credVal))
      }
    }

    const probeRunner = await loadMcpProbeRunner(deps)
    if (probeRunner === undefined) return { ok: false, code: 'bridge-provider-unavailable' }

    // probeServer reads exactly one service (`credentials`, for `${credential:…}` expansion);
    // every other name answers undefined, so no dynamic ctx.get consumption exists here.
    const probeCtx = {
      get: (serviceName: string) => {
        if (serviceName !== 'credentials') return undefined
        const realCreds = ctx.get('credentials') as Partial<CredentialSeam> | undefined
        if (ephemeralMap.size === 0) return realCreds
        return {
          resolve: async (ref: unknown) => {
            const key = String(ref)
            if (ephemeralMap.has(key)) {
              return { value: ephemeralMap.get(key)!, source: 'ephemeral' }
            }
            if (typeof realCreds?.resolve === 'function') {
              return realCreds.resolve(credentialRef(key))
            }
            return undefined
          },
        }
      },
    }

    const cancellation = new AbortController()
    const startedAt = Date.now()
    try {
      const raw = await probeRunner(probeCtx, probeConfig, { timeoutMs, signal: cancellation.signal })
      const elapsed = Math.max(0, Date.now() - startedAt)
      if (!isRecord(raw)) {
        return crossable({ ok: false, stage: 'connect', message: 'mcp-probe-unreadable', durationMs: elapsed })
      }
      const durationMs = typeof raw.durationMs === 'number' && Number.isSafeInteger(raw.durationMs) && raw.durationMs >= 0
        ? raw.durationMs : elapsed
      if (raw.ok === true) {
        const rawInfo = isRecord(raw.serverInfo) ? raw.serverInfo : undefined
        const infoName = rawInfo !== undefined && typeof rawInfo.name === 'string' && rawInfo.name !== ''
          ? rawInfo.name.slice(0, 128) : undefined
        const infoVersion = rawInfo !== undefined && typeof rawInfo.version === 'string' && rawInfo.version !== ''
          ? rawInfo.version.slice(0, 64) : undefined
        const serverInfo = infoName !== undefined || infoVersion !== undefined
          ? {
            ...(infoName === undefined ? {} : { name: infoName }),
            ...(infoVersion === undefined ? {} : { version: infoVersion }),
          }
          : undefined
        const toolNames = Array.isArray(raw.toolNames)
          ? raw.toolNames
            .map((name) => boundedLabel(name, 128))
            .filter((name): name is string => name !== null)
            .slice(0, 512)
          : []
        return crossable({
          ok: true,
          ...(serverInfo === undefined ? {} : { serverInfo }),
          toolNames,
          truncated: raw.truncated === true,
          durationMs,
        })
      }
      const stage = raw.stage === 'list' ? 'list' : 'connect'
      const rawMessage = typeof raw.message === 'string' && raw.message.trim() !== '' ? raw.message.trim() : 'mcp-probe-failed'
      const message = redactEphemeralText(rawMessage, ephemeralSecrets).slice(0, 512)
      return crossable({ ok: false, stage, message, durationMs })
    } catch (error) {
      const elapsed = Math.max(0, Date.now() - startedAt)
      const rawMessage = error instanceof Error ? error.message : String(error)
      const redacted = redactEphemeralText(rawMessage, ephemeralSecrets).trim()
      const message = (redacted === '' ? 'mcp-probe-failed' : redacted).slice(0, 512)
      return crossable({ ok: false, stage: 'connect', message, durationMs: elapsed })
    } finally {
      cancellation.abort()
      ephemeralMap.clear()
      ephemeralSecrets.clear()
    }
  }

  if (endpoint === 'mcp/smoke-check') {
    if (payload.length !== 1 || !isRecord(payload[0])) return { ok: false, code: 'bridge-payload-invalid' }
    const req = payload[0]
    const reqAllowed = new Set([
      'connectorId', 'productSlug', 'tier', 'transport', 'url', 'headers',
      'toolsets', 'waitBudgetSec', 'allowPrivateNetwork', 'command', 'args', 'cwd', 'resolvedPath',
      'env', 'unannotatedToolFallback', 'ephemeralSecrets', 'ephemeralCredentials', 'timeoutMs',
    ])
    if (!Object.keys(req).every((k) => reqAllowed.has(k))) return { ok: false, code: 'bridge-payload-invalid' }
    const productSlug = typeof req.productSlug === 'string' && PRODUCT_SLUG_RE.test(req.productSlug)
      ? req.productSlug : undefined
    if (productSlug === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    const transport = req.transport === 'streamable-http' || req.transport === 'sse'
      || req.transport === 'auto-http' || req.transport === 'stdio'
      ? req.transport as UniversalTransport : undefined
    if (transport === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    const tier: ConnectorTier = req.tier === 'L1-EMG' ? 'L1-EMG' : 'L0-UNIVERSAL'
    if (req.tier !== undefined && req.tier !== 'L1-EMG' && req.tier !== 'L0-UNIVERSAL') {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const fallback: UnannotatedToolFallback = req.unannotatedToolFallback === 'deny' ? 'deny' : 'require-approval'
    const timeoutMs = req.timeoutMs === undefined ? 10_000 : req.timeoutMs
    if (typeof timeoutMs !== 'number' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 20_000) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const secretMap = new Map<string, string>()
    const secretSet = new Set<string>()
    if (req.ephemeralCredentials !== undefined) {
      if (!isRecord(req.ephemeralCredentials)) return { ok: false, code: 'bridge-payload-invalid' }
      for (const [refKey, refVal] of Object.entries(req.ephemeralCredentials).slice(0, 16)) {
        if (typeof refVal !== 'string' || refVal.length === 0 || refVal.length > 512) {
          return { ok: false, code: 'bridge-payload-invalid' }
        }
        secretMap.set(refKey, refVal)
        secretSet.add(refVal)
      }
    }
    if (req.ephemeralSecrets !== undefined) {
      if (!Array.isArray(req.ephemeralSecrets) || req.ephemeralSecrets.length > 16
        || req.ephemeralSecrets.some((s) => typeof s !== 'string' || s.length === 0 || s.length > 512)) {
        return { ok: false, code: 'bridge-payload-invalid' }
      }
      for (const s of req.ephemeralSecrets as readonly string[]) secretSet.add(s)
    }

    const resolveMapSecrets = (rawMap: unknown): Record<string, string> | undefined => {
      if (rawMap === undefined) return undefined
      if (!isRecord(rawMap)) return undefined
      const out: Record<string, string> = {}
      for (const [k, v] of Object.entries(rawMap)) {
        if (typeof v !== 'string') continue
        const exact = SECRET_PLACEHOLDER_EXACT_RE.exec(v.trim())
        if (exact !== null && exact[2] !== undefined && secretMap.has(exact[2])) {
          const plain = secretMap.get(exact[2])!
          const prefix = exact[1] ?? ''
          out[k] = prefix !== '' && /^Bearer\s+/iu.test(plain) ? plain : `${prefix}${plain}`
        } else {
          out[k] = v
        }
      }
      return out
    }

    const headers = resolveMapSecrets(req.headers)
    const resolvedEnvVars = resolveMapSecrets(req.env)
    const cancellation = new AbortController()
    try {
      const report = await runConnectorSmokeCheck({
        ...(typeof req.connectorId === 'string' && req.connectorId !== '' ? { connectorId: req.connectorId } : {}),
        productSlug,
        tier,
        transport,
        ...(typeof req.url === 'string' ? { url: req.url } : {}),
        ...(headers === undefined ? {} : { headers }),
        ...(Array.isArray(req.toolsets) && req.toolsets.every((t) => typeof t === 'string') ? { toolsets: req.toolsets } : {}),
        ...(typeof req.waitBudgetSec === 'number' && Number.isFinite(req.waitBudgetSec) ? { waitBudgetSec: req.waitBudgetSec } : {}),
        ...(typeof req.allowPrivateNetwork === 'boolean' ? { allowPrivateNetwork: req.allowPrivateNetwork } : {}),
        ...(typeof req.command === 'string' ? { command: req.command } : {}),
        ...(Array.isArray(req.args) && req.args.every((a) => typeof a === 'string') ? { args: req.args } : {}),
        ...(typeof req.cwd === 'string' ? { cwd: req.cwd } : {}),
        ...(typeof req.resolvedPath === 'string' ? { resolvedPath: req.resolvedPath } : {}),
        ...(resolvedEnvVars === undefined ? {} : { explicitEnv: resolvedEnvVars }),
        unannotatedToolFallback: fallback,
        secretValues: [...secretSet],
        timeoutMs,
        signal: cancellation.signal,
      })
      const cleanReport = report.error === undefined
        ? report
        : { ...report, error: redactEphemeralText(report.error, secretSet).slice(0, 512) }
      return crossable(cleanReport)
    } finally {
      cancellation.abort()
      secretMap.clear()
      secretSet.clear()
    }
  }

  if (endpoint === 'tools/catalog') {
    if (payload.length !== 1 || !isRecord(payload[0]) || Object.keys(payload[0]).length !== 0) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    // A11: the same `ctx.tools.schemas()` the model is offered — `mcp/tools` above is the
    // `mcp__`-only fold of it. Each row carries the model-visible name, description and
    // parameter names; the full JSON Schema stays in the runtime rather than being copied
    // into every state poll. No scope argument = the global layer every session inherits.
    const globalRead = readGlobalUnfilteredToolSchemas(ctx)
    if (!globalRead.ok) return { ok: false, code: globalRead.code }
    const schemas = globalRead.schemas
    const rows: Array<{ name: string, description: string, parameterNames: string[], requiredParameters: string[] }> = []
    for (const schema of schemas.slice(0, 1024)) {
      if (!isRecord(schema)) return { ok: false, code: 'bridge-tools-unreadable' }
      const name = boundedLabel(schema.name, 128)
      if (name === null) return { ok: false, code: 'bridge-tools-unreadable' }
      const parameters = isRecord(schema.parameters) ? schema.parameters : {}
      const properties = isRecord(parameters.properties) ? parameters.properties : {}
      rows.push({
        name,
        description: typeof schema.description === 'string' ? schema.description.slice(0, 1000) : '',
        parameterNames: Object.keys(properties).slice(0, 64),
        requiredParameters: Array.isArray(parameters.required)
          ? parameters.required.filter((value): value is string => typeof value === 'string').slice(0, 64)
          : [],
      })
    }
    rows.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
    return crossable({ scope: 'global', tools: rows })
  }

  if (endpoint === 'extensions/plugin-inventory') {
    if (payload.length !== 1 || !isRecord(payload[0]) || Object.keys(payload[0]).length !== 0) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    // T16 (ADR-0477): `ctx.pluginManager` is mounted by dsh-base whenever profileContext exists
    // (the shell provides it at boot), and `listPlugins` is the management face's own inventory
    // read — one row per live Loader entry. Only trimmed plain-data mount evidence crosses;
    // installBundle/setPluginEnabled and friends stay on the host side by design.
    const pluginManager = ctx.get('pluginManager') as Partial<{ readonly listPlugins: () => Promise<unknown> }> | undefined
    if (typeof pluginManager?.listPlugins !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let listed: unknown
    try {
      listed = await pluginManager.listPlugins()
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    }
    if (!Array.isArray(listed)) return { ok: false, code: 'bridge-plugin-inventory-unreadable' }
    const entries = []
    for (const row of listed.slice(0, 1024)) {
      if (!isRecord(row)) continue
      const entryId = boundedLabel(row.entryId, 128)
      const moduleName = boundedLabel(row.moduleName, 256)
      if (entryId === null || moduleName === null) continue
      entries.push({
        entryId,
        moduleName,
        enabled: row.enabled === true,
        fiberPhase: typeof row.fiberPhase === 'string' ? row.fiberPhase : null,
        patchId: typeof row.patchId === 'string' ? row.patchId : null,
        readOnlyReason: typeof row.readOnlyReason === 'string' ? row.readOnlyReason : null,
      })
    }
    return crossable({ entries })
  }

  if (endpoint === 'session/fork') {
    const keys = Object.hasOwn(payload[0] ?? {}, 'atSeq') ? ['sessionId', 'atSeq'] : ['sessionId']
    const record = readWorkspaceRequest(payload, keys)
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (record.atSeq !== undefined
      && (typeof record.atSeq !== 'number' || !Number.isSafeInteger(record.atSeq) || record.atSeq < 0)) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const sessions = ctx.get('sessionController') as Partial<SessionControllerProvider> | undefined
    if (typeof sessions?.fork !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    try {
      const forked = record.atSeq === undefined
        ? await sessions.fork({ sessionId: record.sessionId as string })
        : await sessions.fork({ sessionId: record.sessionId as string, atSeq: record.atSeq })
      return crossable(forked)
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
  }

  if (endpoint === 'session/search') {
    const record = readRequestWithOptional(payload, ['query'], ['cursor', 'limit'])
    if (record === undefined || typeof record.query !== 'string') return { ok: false, code: 'bridge-payload-invalid' }
    const query = record.query.trim()
    // The base's own bounds: non-empty, at most 500 UTF-16 code units, no NUL.
    if (query === '' || query.length > 500 || query.includes('\u0000')) return { ok: false, code: 'bridge-search-query-rejected' }
    const cursor = record.cursor
    if (cursor !== undefined && (typeof cursor !== 'string' || cursor === '' || cursor.length > 4096)) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const limit = record.limit === undefined ? 20 : record.limit
    if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    // US-087: the absence of the query engine is a named state, checked before the call (the
    // controller's own first act) — never folded into "no results".
    const engine = ctx.get('sessionQuery') as Partial<SessionQuerySearchProvider> | undefined
    if (engine === undefined) return { ok: false, code: 'bridge-search-unavailable' }
    if (typeof engine.searchSessions !== 'function' || typeof engine.listSessions !== 'function') {
      return { ok: false, code: 'bridge-provider-unavailable' }
    }
    // Ticket 021's authorization face: only visible, remotely allowed sessions may cross.
    const access = ctx.get('remoteAccess') as Partial<RemoteAccessProvider> | undefined
    if (typeof access?.allows !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const cancellation = new AbortController()
    try {
      const visible = await engine.listSessions(cancellation.signal)
      if (!Array.isArray(visible)) return { ok: false, code: 'bridge-search-failed' }
      const visibleIds = new Set<string>()
      for (const entry of visible) {
        if (isRecord(entry) && isRecord(entry.header) && typeof entry.header.id === 'string'
          && typeof entry.header.cwd === 'string') visibleIds.add(entry.header.id)
      }
      const page = await engine.searchSessions({
        query,
        eventFilters: [
          { kind: 'type', values: ['user/message', 'assistant/message'] },
          { kind: 'surface', values: ['current'] },
        ],
        limit,
        ...(cursor === undefined ? {} : { cursor }),
      }, { signal: cancellation.signal })
      if (!isRecord(page) || !Array.isArray(page.items)
        || (page.nextCursor !== undefined && typeof page.nextCursor !== 'string')) {
        return { ok: false, code: 'bridge-search-failed' }
      }
      const items: Array<{ readonly sessionId: string, readonly snippet: string }> = []
      const seen = new Set<string>()
      for (const hit of page.items) {
        if (!isRecord(hit) || !isRecord(hit.header) || typeof hit.header.id !== 'string' || !isRecord(hit.bestMatch)) continue
        const sessionId = hit.header.id
        const best = hit.bestMatch
        if (!visibleIds.has(sessionId) || !access.allows({ kind: 'session', id: sessionId }) || seen.has(sessionId)) continue
        if (best.sessionId !== sessionId || best.surface !== 'current' || typeof best.snippet !== 'string'
          || (best.type !== 'user/message' && best.type !== 'assistant/message')) continue
        seen.add(sessionId)
        items.push({ sessionId, snippet: Array.from(best.snippet).slice(0, 240).join('') })
        if (items.length >= limit) break
      }
      const nextCursor = page.nextCursor
      return { ok: true, result: { items, hasMore: nextCursor !== undefined, ...(nextCursor === undefined ? {} : { nextCursor }) } }
    } catch (error) {
      if (error !== null && typeof error === 'object' && (error as { code?: unknown }).code === 'SESSION_QUERY_STALE_CURSOR') {
        return { ok: false, code: 'bridge-search-cursor-stale' }
      }
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      cancellation.abort()
    }
  }

  if (endpoint === 'session/durable-end') {
    const record = readWorkspaceRequest(payload, ['sessionId', 'endSeq', 'endKind'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (typeof record.endSeq !== 'number' || !Number.isSafeInteger(record.endSeq)
      || record.endSeq < 0 || Object.is(record.endSeq, -0)
      || (record.endKind !== 'completed' && record.endKind !== 'error'
        && record.endKind !== 'max-tokens' && record.endKind !== 'aborted')) return { ok: false, code: 'bridge-payload-invalid' }
    const persistence = ctx.get('sessionPersistence') as Partial<SessionPersistenceProvider> | undefined
    if (typeof persistence?.open !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const cancellation = new AbortController()
    let handle: SessionPersistenceReadHandle | undefined
    try {
      // Pinned 0.2.1-rc.5 read face: open one read handle onto the stored log, then read the
      // single logical event at endSeq. An offset at/past the end yields an empty list, so a
      // live-only turn end (nothing persisted yet) resolves to not-durable without a throw.
      const opened = await persistence.open(record.sessionId as string, 'read', { signal: cancellation.signal })
      if (!isRecord(opened) || opened.id !== record.sessionId
        || typeof opened.read !== 'function' || typeof opened.close !== 'function') {
        return { ok: false, code: 'bridge-session-not-durable' }
      }
      handle = opened as unknown as SessionPersistenceReadHandle
      const slice = await handle.read(record.endSeq, 1, { signal: cancellation.signal })
      const events = isRecord(slice) && Array.isArray(slice.events) ? slice.events : undefined
      const end = events?.[0]
      const data = isRecord(end) && isRecord(end.data) ? end.data : undefined
      const reason = data?.reason
      const kind = isRecord(reason) ? reason.kind : reason
      if (events === undefined || !isRecord(end) || end.type !== 'turn/end'
        || end.seq !== record.endSeq || kind !== record.endKind) {
        return { ok: false, code: 'bridge-session-not-durable' }
      }
      return { ok: true, result: { persisted: true } }
    } catch {
      return { ok: false, code: 'bridge-session-not-durable' }
    } finally {
      cancellation.abort()
      // A read handle owns local resources; close is idempotent and must run even on refusal. A
      // close failure never flips the already-decided answer.
      if (handle !== undefined) await handle.close().catch(() => undefined)
    }
  }

  if (endpoint === 'session/durable-command') {
    const record = readWorkspaceRequest(payload, ['sessionId', 'seq', 'commandId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const commandId = exactCommandId(record.commandId)
    if (typeof record.seq !== 'number' || !Number.isSafeInteger(record.seq) || record.seq < 0
      || Object.is(record.seq, -0) || commandId === null) return { ok: false, code: 'bridge-payload-invalid' }
    const persistence = ctx.get('sessionPersistence') as Partial<SessionPersistenceProvider> | undefined
    if (typeof persistence?.open !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const cancellation = new AbortController()
    let handle: SessionPersistenceReadHandle | undefined
    try {
      // Same read face as session/durable-end: one stored event at `seq`, or nothing yet.
      const opened = await persistence.open(record.sessionId as string, 'read', { signal: cancellation.signal })
      if (!isRecord(opened) || opened.id !== record.sessionId
        || typeof opened.read !== 'function' || typeof opened.close !== 'function') {
        return { ok: false, code: 'bridge-session-not-durable' }
      }
      handle = opened as unknown as SessionPersistenceReadHandle
      const slice = await handle.read(record.seq, 1, { signal: cancellation.signal })
      const events = isRecord(slice) && Array.isArray(slice.events) ? slice.events : undefined
      const done = events?.[0]
      const data = isRecord(done) && isRecord(done.data) ? done.data : undefined
      if (!isRecord(done) || done.type !== 'command/done' || done.seq !== record.seq
        || data?.commandId !== commandId || (data.kind !== 'success' && data.kind !== 'error')) {
        return { ok: false, code: 'bridge-session-not-durable' }
      }
      return { ok: true, result: { persisted: true, kind: data.kind } }
    } catch {
      return { ok: false, code: 'bridge-session-not-durable' }
    } finally {
      cancellation.abort()
      if (handle !== undefined) await handle.close().catch(() => undefined)
    }
  }

  if (endpoint === 'session/page') {
    // A1a: `throughSeq` is optional. Omitted means "latest cut"; explicit means a fixed cut.
    // An explicit cut without a source ref keeps the pinned controller contract; the latest and
    // continuation forms ride the immutable observation seam in host/session-page.ts.
    const record = readRequestWithOptional(payload, ['sessionId'], ['throughSeq', 'beforeSeq', 'maxMessages', 'expectedSourceRef'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const explicitThrough = record.throughSeq
    if (explicitThrough !== undefined && (typeof explicitThrough !== 'number' || !Number.isSafeInteger(explicitThrough)
      || explicitThrough < -1 || Object.is(explicitThrough, -0))) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    if (record.beforeSeq !== undefined && (typeof record.beforeSeq !== 'number'
      || !Number.isSafeInteger(record.beforeSeq) || record.beforeSeq < 0 || Object.is(record.beforeSeq, -0))) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    if (record.maxMessages !== undefined
      && (typeof record.maxMessages !== 'number' || !Number.isSafeInteger(record.maxMessages) || record.maxMessages < 1 || record.maxMessages > 500)) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const expectedSourceRef = record.expectedSourceRef
    if (expectedSourceRef !== undefined) {
      // A source ref only identifies a fixed cut; without one it is meaningless.
      if (explicitThrough === undefined || typeof expectedSourceRef !== 'string'
        || !/^[A-Za-z0-9_-]{43}$/u.test(expectedSourceRef)) {
        return { ok: false, code: 'bridge-payload-invalid' }
      }
    }
    if (explicitThrough !== undefined && expectedSourceRef === undefined) {
      const sessions = ctx.get('sessionController') as Partial<SessionControllerProvider> | undefined
      if (typeof sessions?.page !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
      const cancellation = new AbortController()
      try {
        const page = await sessions.page({
          address: { kind: 'session', sessionId: record.sessionId as string },
          throughSeq: explicitThrough,
          ...(record.beforeSeq === undefined ? {} : { beforeSeq: record.beforeSeq }),
          ...(record.maxMessages === undefined ? {} : { maxMessages: record.maxMessages }),
        }, cancellation.signal)
        return crossable(page)
      } catch (error) {
        return { ok: false, code: classifyProviderFailure(error) }
      } finally {
        cancellation.abort()
      }
    }
    const pageSource = deps.pageSource
    if (pageSource === undefined) return { ok: false, code: 'bridge-provider-unavailable' }
    const query = ctx.get('sessionQuery') as Partial<SessionQueryProviderLike> | undefined
    if (typeof query?.observeSession !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const cancellation = new AbortController()
    try {
      const outcome = await pageSource.read(query as SessionQueryProviderLike, {
        sessionId: record.sessionId as string,
        ...(explicitThrough === undefined ? {} : { throughSeq: explicitThrough }),
        ...(record.beforeSeq === undefined ? {} : { beforeSeq: record.beforeSeq as number }),
        ...(record.maxMessages === undefined ? {} : { maxMessages: record.maxMessages as number }),
        ...(expectedSourceRef === undefined ? {} : { expectedSourceRef: expectedSourceRef as string }),
      }, cancellation.signal)
      return outcome.ok ? crossable(outcome.result) : outcome
    } catch {
      return { ok: false, code: 'bridge-provider-failed' }
    } finally {
      cancellation.abort()
    }
  }

  if (endpoint === 'session/projections') {
    const record = readWorkspaceRequest(payload, ['sessionId'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const sessions = ctx.get('sessionController') as Partial<SessionControllerProvider> | undefined
    if (typeof sessions?.projections !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const cancellation = new AbortController()
    try {
      const projections = await sessions.projections({ sessionId: record.sessionId as string }, cancellation.signal)
      return crossable(projections)
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      cancellation.abort()
    }
  }

  if (endpoint === 'session/rename') {
    // C14 (ADR-0546 B3): one named rename act — the base validates and writes the durable
    // event; Sage only forwards. Title grammar (1–60) is checked here so a malformed ask
    // never reaches the provider; the provider's own rejection stays named (`session/title-invalid`).
    const record = readWorkspaceRequest(payload, ['sessionId', 'title'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    const title = typeof record.title === 'string' ? record.title.trim() : ''
    if (title.length < 1 || title.length > 60) return { ok: false, code: 'session/title-invalid' }
    const sessions = ctx.get('sessionController') as Partial<SessionControllerProvider> | undefined
    if (typeof sessions?.rename !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const cancellation = new AbortController()
    try {
      const renamed = await sessions.rename({ sessionId: record.sessionId as string, title }, cancellation.signal)
      return crossable(renamed)
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      cancellation.abort()
    }
  }

  if (endpoint === 'workspaceFiles/list' || endpoint === 'workspaceFiles/stat' || endpoint === 'workspaceFiles/read'
    || endpoint === 'workspaceFiles/readBytes' || endpoint === 'workspaceFiles/readAll') {
    const takesRange = endpoint === 'workspaceFiles/read' || endpoint === 'workspaceFiles/readBytes'
    const keys = takesRange
      ? (Object.hasOwn(payload[0] ?? {}, 'range') ? ['workspaceRoot', 'path', 'range'] : ['workspaceRoot', 'path'])
      : ['workspaceRoot', 'path']
    const record = readFileRequest(
      payload,
      keys,
      endpoint === 'workspaceFiles/list',
      endpoint === 'workspaceFiles/readBytes' ? ['offset', 'length'] : ['offset', 'limit'],
    )
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    const workspaceRoot = record.workspaceRoot as string
    const path = record.path as string
    const files = ctx.get('workspaceFiles') as Partial<WorkspaceFilesProvider> | undefined
    const method = endpoint === 'workspaceFiles/list' ? 'list'
      : endpoint === 'workspaceFiles/stat' ? 'stat'
        : endpoint === 'workspaceFiles/read' ? 'read'
          : endpoint === 'workspaceFiles/readBytes' ? 'readBytes' : 'readAll'
    if (typeof files?.[method] !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const scope = resolveFileScope(ctx, workspaceRoot)
    // No live session bound to that root is a fact about this shell, not a reason to invent one.
    if (scope === undefined) return { ok: false, code: 'bridge-file-scope-unavailable' }
    // These are cancellation-parameter methods; the signal lives exactly as long as the call.
    const cancellation = new AbortController()
    try {
      const value = method === 'list'
        ? await files.list!(scope, path, cancellation.signal)
        : method === 'stat'
          ? await files.stat!(scope, path, cancellation.signal)
          : method === 'read'
            ? await files.read!(scope, path, record.range ?? {}, cancellation.signal)
            : method === 'readBytes'
              ? await files.readBytes!(scope, path, record.range ?? {}, cancellation.signal)
              : await files.readAll!(scope, path, cancellation.signal)
      return crossable(value)
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      cancellation.abort()
    }
  }

  // ADR-0476: one authorized Office render for the artifact preview. The service returns
  // `RenderedDocumentBytes` whose `data` is a Uint8Array — not bridge-plain — so the answer is
  // reshaped here to the same base64 contract `workspaceFiles/readAll` already answers with.
  if (endpoint === 'officeToPdf/render') {
    const record = readFileRequest(payload, ['workspaceRoot', 'path'], false)
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    const office = ctx.get('officeToPdf') as Partial<OfficeToPdfProvider> | undefined
    if (typeof office?.render !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const scope = resolveFileScope(ctx, record.workspaceRoot as string)
    if (scope === undefined) return { ok: false, code: 'bridge-file-scope-unavailable' }
    const cancellation = new AbortController()
    try {
      const rendered = await office.render!(scope, record.path as string, 'foreground', cancellation.signal)
      const value = isRecord(rendered) ? rendered : {}
      const data = value.data instanceof Uint8Array ? Buffer.from(value.data).toString('base64') : undefined
      if (data === undefined) return { ok: false, code: 'bridge-result-not-plain-data' }
      const missingFonts = Array.isArray(value.missingFonts)
        ? value.missingFonts.filter((family): family is string => typeof family === 'string')
        : []
      return crossable({
        data,
        bytes: typeof value.bytes === 'number' ? value.bytes : null,
        version: typeof value.version === 'string' ? value.version : null,
        missingFonts,
      })
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      cancellation.abort()
    }
  }

  if (endpoint === 'credentials/hydrate') {
    const record = readWorkspaceRequest(payload, ['entries'])
    const entries = record?.entries
    if (entries === undefined || !isRecord(entries)) {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const hydrated = hydrateSealedCredentialOverlay(ctx, entries)
    if (hydrated > 0) await deps.onCredentialsMutated?.().catch(() => undefined)
    return { ok: true, result: { hydrated } }
  }

  if (endpoint === 'credentials/setSealed' || endpoint === 'credentials/unsetSealed') {
    const keys = endpoint === 'credentials/setSealed' ? ['name', 'value'] : ['name']
    const record = readWorkspaceRequest(payload, keys)
    const name = record !== undefined && typeof record.name === 'string' ? record.name : undefined
    if (name === undefined || !isAddressableCredentialName(ctx, name)) {
      return { ok: false, code: 'bridge-credential-name-refused' }
    }
    const sealedMap = ensureSealedCredentialOverlay(ctx)
    const credentials = ctx.get('credentials') as Partial<CredentialSeam> | undefined
    if (typeof credentials?.describe !== 'function') {
      return { ok: false, code: 'bridge-provider-unavailable' }
    }
    try {
      const info = await credentials.describe(credentialRef(name)) as { readonly configured?: unknown; readonly writable?: unknown }
      if (info !== null && typeof info === 'object' && info.configured === true && info.writable === false) {
        return { ok: false, code: 'bridge-credential-readonly-source' }
      }
      if (endpoint === 'credentials/unsetSealed') {
        sealedMap.delete(name)
        if (typeof credentials.unset === 'function') {
          await credentials.unset(credentialRef(name))
        }
        return { ok: true, result: { removed: true } }
      }
      const value = record?.value
      if (!isValidSecretValue(value)) {
        return { ok: false, code: 'bridge-credential-value-refused' }
      }
      sealedMap.set(name, value)
      await deps.onCredentialsMutated?.().catch(() => undefined)
      return { ok: true, result: { saved: true } }
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
  }

  // ADR-0334/0339: the instance credential surface. Addressable names are the fixed app-owned
  // keys PLUS the refs the saved model configuration declares (each custom route's apiKeyEnv) —
  // a name that is neither can never be written or probed. Values stay write-only.
  if (endpoint === 'credentials/describe' || endpoint === 'credentials/set' || endpoint === 'credentials/unset') {
    const keys = endpoint === 'credentials/set' ? ['name', 'value'] : ['name']
    const record = readWorkspaceRequest(payload, keys)
    const settingsController = ctx.get('settingsController') as Partial<SettingsWriteSeam> | undefined
    const name = record !== undefined && typeof record.name === 'string' ? record.name : undefined
    const addressable = name !== undefined
      && (APP_CREDENTIAL_NAMES.includes(name)
        || MCP_CREDENTIAL_NAME.test(name)
        || declaredCredentialRefs(settingsController ?? {}).has(name))
    if (!addressable) {
      return { ok: false, code: 'bridge-credential-name-refused' }
    }
    const credentials = ctx.get('credentials') as Partial<CredentialSeam> | undefined
    // Methods are invoked on the receiver, never as extracted locals: the provider's own
    // methods read `this` (the store, the watcher), and a bare extracted call dies with
    // "Cannot read properties of undefined" instead of answering (observed in the ADR-0334
    // live run — the stub-based specs never caught it).
    const needsSet = endpoint === 'credentials/set' && typeof credentials?.set !== 'function'
    const needsUnset = endpoint === 'credentials/unset' && typeof credentials?.unset !== 'function'
    if (typeof credentials?.describe !== 'function' || needsSet || needsUnset) {
      return { ok: false, code: 'bridge-provider-unavailable' }
    }
    try {
      if (endpoint === 'credentials/describe') {
        const info = await credentials.describe(credentialRef(name))
        return crossable(info)
      }
      if (endpoint === 'credentials/unset') {
        // Removal keeps the same read-only-source guard as the write: an environment layer
        // cannot be cleared from here, and claiming so would be a silent lie.
        const info = await credentials.describe(credentialRef(name)) as { readonly configured?: unknown, readonly writable?: unknown }
        if (info !== null && typeof info === 'object' && info.configured === true && info.writable === false) {
          return { ok: false, code: 'bridge-credential-readonly-source' }
        }
        await credentials.unset!(credentialRef(name))
        return { ok: true, result: { removed: true } }
      }
      const value = record?.value
      // The value grammar is checked here so nothing malformed reaches the store; the value
      // itself must never leave this branch (no logging, no echo in any refusal).
      if (typeof value !== 'string' || value.trim() !== value
        || value.length < 8 || value.length > 512
        || /[\u0000-\u001f\u007f]/u.test(value)) {
        return { ok: false, code: 'bridge-credential-value-refused' }
      }
      // P-56 honesty guard: when the active source is read-only (the process environment
      // shadows the file), a write would silently not take effect after restart — refuse
      // with the named cause instead of reporting a save that changes nothing.
      const info = await credentials.describe(credentialRef(name)) as { readonly configured?: unknown, readonly writable?: unknown }
      if (info !== null && typeof info === 'object' && info.configured === true && info.writable === false) {
        return { ok: false, code: 'bridge-credential-readonly-source' }
      }
      await credentials.set!(credentialRef(name), value)
      return { ok: true, result: { saved: true } }
    } catch (error) {
      // Gated seam probe (same class as SAGE_DISPATCH_PROBE): the classification alone hid the
      // real cause during the ADR-0334 live run. The error carries no value — describe never
      // sees one, and the store's own write errors quote the reference name only.
      // Gate name deliberately NOT SAGE_-prefixed: resolveHostRuntime scrubs every SAGE_* var
      // from the host child env, so a SAGE_-gated probe is unreachable inside the host.
      if (isAnyProbeEnabled(['SAGE_CREDENTIAL_PROBE', 'CREDENTIAL_SEAM_PROBE'])) {
        // stdout: the host child's stderr is buffered for fatal messages only, so a probe there
        // never surfaces while the host is alive.
        writeProbeStdout('CREDENTIAL-PROBE', (error as { code?: unknown } | null)?.code ?? '', error instanceof Error ? error.message : String(error))
      }
      return { ok: false, code: classifyProviderFailure(error) }
    }
  }

  // ADR-0515 D1: the platform-transport read seam. Only PLATFORM_CREDENTIAL_NAMES resolve —
  // app and model-route secrets can never leave the host through this endpoint, so a
  // renderer-written channel config cannot exfiltrate them. The value crosses to main once
  // per poll and is never logged, persisted, or echoed.
  if (endpoint === 'credentials/resolve') {
    const record = readWorkspaceRequest(payload, ['name'])
    const name = record !== undefined && typeof record.name === 'string' ? record.name : undefined
    if (name === undefined || !PLATFORM_CREDENTIAL_NAMES.includes(name)) {
      return { ok: false, code: 'bridge-credential-name-refused' }
    }
    const credentials = ctx.get('credentials') as Partial<CredentialSeam> | undefined
    if (typeof credentials?.resolve !== 'function') {
      return { ok: false, code: 'bridge-provider-unavailable' }
    }
    try {
      const resolved = await credentials.resolve(credentialRef(name))
      if (resolved === undefined) return { ok: false, code: 'bridge-credential-not-configured' }
      return crossable({ value: resolved.value, source: resolved.source })
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
  }

  // ADR-0339: the model-config surface. Path-addressed writes into the llm-pi-ai user layer
  // (a whole-section merge would wipe sibling routes), and a connectivity test over the SAVED
  // route only — the renderer never supplies an endpoint here.
  if (endpoint === 'modelConfig/save' || endpoint === 'modelConfig/remove') {
    const record = readRequestWithOptional(payload, endpoint === 'modelConfig/save' ? ['route', 'profile'] : ['route'], ['expectedRevision'])
    const route = record?.route
    const revision = record?.expectedRevision
    if (record === undefined || typeof route !== 'string' || !MODEL_ROUTE.test(route)
      || (revision !== undefined && (!Number.isSafeInteger(revision) || (revision as number) < 0))) {
      return { ok: false, code: 'bridge-model-route-invalid' }
    }
    const controller = ctx.get('settingsController') as Partial<SettingsWriteSeam> | undefined
    if (typeof controller?.mutate !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let ops: readonly unknown[]
    if (endpoint === 'modelConfig/save') {
      const parsed = readRouteProfile(record.profile)
      if (parsed === undefined) return { ok: false, code: 'bridge-model-profile-invalid' }
      // ADR-0343: the key-only shape is only complete for a catalog-shipped provider; the
      // directory is the authority on that. A full declaration still needs no membership.
      if (parsed.shape === 'catalog') {
        const verdict = directoryVerdict(ctx, route)
        if (verdict === 'unavailable') return { ok: false, code: 'bridge-provider-unavailable' }
        if (verdict !== 'catalog') return { ok: false, code: 'bridge-model-catalog-unknown' }
      }
      ops = [{ op: 'set', path: ['providers', route], value: parsed.profile }]
    } else {
      ops = [{ op: 'unset', path: ['providers', route] }]
    }
    try {
      await controller.mutate(MODEL_CONFIG_NAMESPACE, ops, revision as number | undefined)
      return { ok: true, result: { saved: true, route } }
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
  }

  if (endpoint === 'modelConfig/test') {
    const record = readWorkspaceRequest(payload, ['route'])
    const route = record?.route
    if (record === undefined || typeof route !== 'string' || !MODEL_ROUTE.test(route)) {
      return { ok: false, code: 'bridge-model-route-invalid' }
    }
    const controller = ctx.get('settingsController') as Partial<SettingsWriteSeam> | undefined
    const profile = savedRouteProfile(controller ?? {}, route)
    const revision = savedRouteRevision(controller ?? {}, route)

    // Official DeepSeek built-in credential connectivity probe (`deepseek-official`) runs
    // a real minimal /chat/completions request with `DEEPSEEK_API_KEY` even before a custom row exists.
    if (route === 'deepseek-official' && (profile === undefined || typeof profile.baseURL !== 'string' || profile.baseURL.length === 0)) {
      const apiKeyEnv = typeof profile?.apiKeyEnv === 'string' ? profile.apiKeyEnv : 'DEEPSEEK_API_KEY'
      const secret = await resolveRouteCredentialSecret(ctx, apiKeyEnv)
      if (secret !== undefined) {
        if (secret === null) {
          return {
            ok: true,
            result: { state: 'credential-missing', credentialConfigured: false, ...(revision === undefined ? {} : { revision }) },
          }
        }
        const probe = await probeLiveModelInference({
          baseURL: 'https://api.deepseek.com',
          api: 'openai-completions',
          apiKey: secret,
          modelId: 'deepseek-flash',
          timeoutMs: 10_000,
        })
        return {
          ok: true,
          result: { ...probe, revision, credentialConfigured: true },
        }
      }
    }

    if (profile === undefined) return { ok: false, code: 'bridge-model-route-unknown' }
    const baseURL = profile.baseURL
    if (typeof baseURL !== 'string' || baseURL.length === 0 || baseURL.length > 2048) {
      // ADR-0343: a key-only catalog route. discoverModels would answer from the installed
      // catalog WITHOUT touching the network — labeling that 测试通过 would be a false green.
      // The honest verdict is `builtin`: the models the route currently resolves to, no probe.
      const llm = ctx.get('llm') as Partial<LlmDirectorySeam> | undefined
      if (typeof llm?.listModels !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
      const modelIds = await routeModelIds(llm as LlmDirectorySeam, route)
      if (modelIds === undefined) return { ok: false, code: 'bridge-model-route-unknown' }
      const credentialConfigured = await savedRouteCredentialConfigured(ctx, profile.apiKeyEnv)
      return { ok: true, result: { state: 'builtin', modelIds, revision, credentialConfigured } }
    }
    const api = typeof profile.api === 'string' && MODEL_API.has(profile.api) ? profile.api : 'openai-completions'
    const llm = ctx.get('llm') as Partial<LlmDiscoverySeam> | undefined
    if (typeof llm?.discoverModels !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const configuredModels = Array.isArray(profile.models)
      ? profile.models
          .map((item) => (isRecord(item) && typeof item.id === 'string' ? item.id : undefined))
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []
    const secret = await resolveRouteCredentialSecret(ctx, profile.apiKeyEnv)
    const credentialConfigured = secret !== undefined
      ? secret !== null
      : await savedRouteCredentialConfigured(ctx, profile.apiKeyEnv)
    const binding = { revision, credentialConfigured }
    const startedAt = Date.now()
    try {
      const models = await llm.discoverModels(MODEL_CONFIG_NAMESPACE, { provider: route, baseURL, api }, AbortSignal.timeout(20_000))
      const ids = models
        .map(model => model !== null && typeof model === 'object' ? (model as { readonly id?: unknown }).id : undefined)
        .filter((id): id is string => typeof id === 'string')
        .slice(0, 64)
      const host = new URL(baseURL).host
      if (typeof secret === 'string' && secret.length > 0) {
        const probeModelId = configuredModels[0] ?? ids[0] ?? 'deepseek-flash'
        const probe = await probeLiveModelInference({
          baseURL,
          api,
          apiKey: secret,
          modelId: probeModelId,
          timeoutMs: 10_000,
        })
        if (probe.state !== 'ok') {
          return { ok: true, result: { state: probe.state, latencyMs: probe.latencyMs, host, ...binding } }
        }
        return {
          ok: true,
          result: {
            state: 'ok',
            modelIds: ids.length > 0 ? ids : (probe.modelIds ?? [probeModelId]),
            latencyMs: probe.latencyMs,
            host,
            ...binding,
          },
        }
      }
      return { ok: true, result: { state: 'ok', modelIds: ids, latencyMs: Date.now() - startedAt, host, ...binding } }
    } catch (error) {
      const latencyMs = Date.now() - startedAt
      if (error !== null && typeof error === 'object'
        && ((error as { readonly name?: unknown }).name === 'TimeoutError' || (error as { readonly name?: unknown }).name === 'AbortError')) {
        return { ok: true, result: { state: 'unknown', latencyMs, ...binding } }
      }
      const remote = error !== null && typeof error === 'object' ? (error as { readonly code?: unknown }) : undefined
      if (remote?.code === 'MISSING_CREDENTIAL') return { ok: true, result: { state: 'credential-missing', latencyMs, ...binding } }
      if (remote?.code === 'DISCOVERY_UNSUPPORTED') {
        if (typeof secret === 'string' && secret.length > 0) {
          const probeModelId = configuredModels[0] ?? (api === 'anthropic-messages' ? 'claude-sonnet-4-20250514' : 'deepseek-flash')
          const probe = await probeLiveModelInference({
            baseURL,
            api,
            apiKey: secret,
            modelId: probeModelId,
            timeoutMs: 10_000,
          })
          return { ok: true, result: { ...probe, ...binding } }
        }
        return { ok: true, result: { state: 'unsupported', latencyMs, ...binding } }
      }
      return { ok: true, result: { state: 'failed', latencyMs, ...binding } }
    }
  }

  if (endpoint === 'modelConfig/catalog') {
    if (payload.length !== 0) return { ok: false, code: 'bridge-payload-invalid' }
    const controller = ctx.get('sessionController') as Partial<ModelCatalogSeam> | undefined
    if (typeof controller?.modelCatalog !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let value: unknown
    try {
      value = await controller.modelCatalog()
    } catch {
      return { ok: false, code: 'bridge-model-catalog-failed' }
    }
    return crossable(value)
  }

  // ADR-0343: the configurable-provider directory — which providers the installed catalog
  // ships (key-only profiles are complete for those) and which names the directory knows as
  // hand-written declarations. A pure read of the live route set; no network.
  if (endpoint === 'modelConfig/providers') {
    if (payload.length !== 0) return { ok: false, code: 'bridge-payload-invalid' }
    const llm = ctx.get('llm') as Partial<LlmDirectorySeam> | undefined
    if (typeof llm?.listConfigurableProviders !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    let entries: readonly unknown[]
    try {
      entries = llm.listConfigurableProviders()
    } catch {
      return { ok: false, code: 'bridge-model-providers-failed' }
    }
    const providers: Record<string, unknown>[] = []
    for (const candidate of entries) {
      if (candidate === null || typeof candidate !== 'object') continue
      const entry = candidate as Record<string, unknown>
      const provider = entry.provider
      if (typeof provider !== 'string' || !MODEL_ROUTE.test(provider)) continue
      providers.push({
        provider,
        displayName: typeof entry.displayName === 'string' && entry.displayName.length > 0 ? entry.displayName : provider,
        declared: entry.declared === true,
        ...(typeof entry.error === 'string' ? { error: entry.error.slice(0, 300) } : {}),
      })
    }
    return { ok: true, result: { providers } }
  }

  // ADR-0343: the models one route currently resolves to, read from the in-memory route
  // materialization (registered routes answer; the model list follows the installed catalog).
  if (endpoint === 'modelConfig/models') {
    const record = readWorkspaceRequest(payload, ['route'])
    const route = record?.route
    if (record === undefined || typeof route !== 'string' || !MODEL_ROUTE.test(route)) {
      return { ok: false, code: 'bridge-model-route-invalid' }
    }
    const llm = ctx.get('llm') as Partial<LlmDirectorySeam> | undefined
    if (typeof llm?.listModels !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const modelIds = await routeModelIds(llm as LlmDirectorySeam, route)
    if (modelIds === undefined) return { ok: false, code: 'bridge-model-route-unknown' }
    return { ok: true, result: { modelIds } }
  }

  // ADR-0344: the provider-config models override. The checked ids are rebuilt into full
  // provider-catalog entries from the llm service's exact metadata and written path-addressed
  // into the provider's OWN settings namespace — which the directory names, never a constant.
  if (endpoint === 'modelConfig/provider-models') {
    const record = readWorkspaceRequest(payload, ['provider', 'modelIds'])
    const provider = record?.provider
    const rawIds = record?.modelIds
    if (record === undefined || typeof provider !== 'string' || !MODEL_ROUTE.test(provider)
      || !Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 64
      || !rawIds.every((id): id is string => typeof id === 'string' && id === id.trim() && id.length > 0 && id.length <= 128)) {
      return { ok: false, code: 'bridge-model-provider-request-invalid' }
    }
    const llm = ctx.get('llm') as Partial<LlmDirectorySeam> | undefined
    if (typeof llm?.listConfigurableProviders !== 'function' || typeof llm.listModels !== 'function' || typeof llm.resolveModelInfo !== 'function') {
      return { ok: false, code: 'bridge-provider-unavailable' }
    }
    let directory: readonly unknown[]
    try {
      directory = llm.listConfigurableProviders()
    } catch {
      return { ok: false, code: 'bridge-provider-unavailable' }
    }
    const directoryEntry = directory.find((candidate): candidate is Record<string, unknown> =>
      candidate !== null && typeof candidate === 'object' && (candidate as { readonly provider?: unknown }).provider === provider)
    if (directoryEntry === undefined) return { ok: false, code: 'bridge-model-provider-unknown' }
    const settingsNs = directoryEntry.settingsNs
    const settingsPath = directoryEntry.settingsPath
    if (typeof settingsNs !== 'string' || settingsNs.length === 0 || !Array.isArray(settingsPath)
      || !settingsPath.every((segment): segment is string => typeof segment === 'string')) {
      return { ok: false, code: 'bridge-model-provider-unknown' }
    }
    // Every checked id must exist in the provider's live catalog before it can be written.
    const known = await routeModelIds(llm as LlmDirectorySeam, provider)
    if (known === undefined) return { ok: false, code: 'bridge-model-provider-unknown' }
    const knownSet = new Set(known)
    const built: Record<string, unknown>[] = []
    for (const id of [...new Set(rawIds)]) {
      if (!knownSet.has(id)) return { ok: false, code: 'bridge-model-entry-unresolved' }
      let info: unknown
      try {
        info = await llm.resolveModelInfo(provider, id)
      } catch {
        return { ok: false, code: 'bridge-model-entry-unresolved' }
      }
      const catalogEntry = providerCatalogEntry(id, info)
      if (catalogEntry === undefined) return { ok: false, code: 'bridge-model-entry-unresolved' }
      built.push(catalogEntry)
    }
    const controller = ctx.get('settingsController') as Partial<SettingsWriteSeam> | undefined
    if (typeof controller?.mutate !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    try {
      await controller.mutate(settingsNs, [{ op: 'set', path: [...settingsPath, 'models'], value: built }], undefined)
      return { ok: true, result: { saved: true, provider, modelIds: [...new Set(rawIds)] } }
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    }
  }

  if (endpoint === 'modelConfig/default') {
    const record = readRequestWithOptional(payload, ['provider', 'model'], ['reasoningEffort'])
    const provider = record?.provider
    const model = record?.model
    const effort = record?.reasoningEffort
    if (record === undefined
      || typeof provider !== 'string' || provider === '' || provider.length > 128
      || typeof model !== 'string' || model === '' || model.length > 128
      || (effort !== undefined && (typeof effort !== 'string' || effort === '' || effort.length > 64))) {
      return { ok: false, code: 'bridge-model-selection-invalid' }
    }
    const controller = ctx.get('sessionController') as Partial<ModelCatalogSeam> | undefined
    const defaultModel = ctx.get('agentDefaultModel') as Partial<DefaultModelSeam> | undefined
    if (typeof controller?.modelCatalog !== 'function' || typeof defaultModel?.saveSelection !== 'function') {
      return { ok: false, code: 'bridge-provider-unavailable' }
    }
    try {
      const catalog = await controller.modelCatalog()
      const refusal = selectionRefusal(catalog, provider, model, effort as string | undefined)
      if (refusal !== undefined) return { ok: false, code: refusal }
      await defaultModel.saveSelection({
        provider,
        model,
        ...(effort === undefined ? {} : { reasoningEffort: effort as string }),
      })
      const current = typeof defaultModel.currentSelection === 'function' ? defaultModel.currentSelection() : undefined
      return current === undefined ? crossable({ saved: true }) : crossable({ saved: true, current })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('overridden by a home patch or command-line overlay')) {
        return { ok: false, code: 'bridge-model-default-overridden' }
      }
      return { ok: false, code: 'bridge-model-default-failed' }
    }
  }

  // Unreachable while the map and this switch agree; refusing keeps that agreement honest.
  return { ok: false, code: 'bridge-endpoint-unsupported' }
}

/** Push one frame to the consumer. Returning false means "stop": the consumer's bound was hit.
 *  Async consumers may return a Promise so the TurnMux credit window holds the bytes until delivery. */
export type BridgeStreamEmitter = (frame: unknown) => boolean | Promise<boolean>

/** Resolves to `'quiet'` when no frame arrives within the read's quiet window. */
function nextFrameOrQuiet(
  iterator: AsyncIterator<unknown>,
  quietMs: number,
): Promise<IteratorResult<unknown> | 'quiet'> {
  return new Promise((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout>
    const finish = (value: IteratorResult<unknown> | 'quiet'): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const fail = (error: unknown): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error instanceof Error ? error : new Error(String(error)))
    }
    timer = setTimeout(() => { finish('quiet') }, quietMs)
    // An already-available frame settles in a microtask and always wins the race against the timer.
    Promise.resolve().then(() => iterator.next()).then(finish, fail)
  })
}

/**
 * Execute one allowlisted **stream** endpoint. Same rules as the request/response path (endpoint
 * must be in the map with kind `stream`, payload checked here, provider reached only through
 * `ctx.get`, every frame must be plain data), plus two of its own:
 *
 * - the frame count is bounded by `MAX_BRIDGE_STREAM_FRAMES`; crossing it ends the stream with a
 *   refusal instead of letting a subscription grow without bound;
 * - the read is bounded in time (ADR-0206): a base generation like `workspace/follow` never ends
 *   by itself, so the read ends after `BRIDGE_STREAM_QUIET_MS` without a frame and reports what it
 *   folded. The generation is aborted in the same `finally`, so the subscription does not outlive
 *   this call.
 *
 * @returns the terminal outcome of the subscription; frames already handed to `emit` stay valid.
 */
export async function resolveBridgeStreamCall(
  ctx: BridgeContext,
  endpoint: string,
  payload: readonly unknown[],
  emit: BridgeStreamEmitter,
  quietMs: number = BRIDGE_STREAM_QUIET_MS,
  deps: BridgeCallDeps = {},
): Promise<BridgeOutcome> {
  const kind = Object.hasOwn(BRIDGE_ENDPOINTS, endpoint) ? BRIDGE_ENDPOINTS[endpoint] : undefined
  if (kind !== 'stream') return { ok: false, code: 'bridge-endpoint-unsupported' }

  if (endpoint === 'workspace/follow') {
    if (payload.length !== 0) return { ok: false, code: 'bridge-payload-invalid' }
    const controller = ctx.get('workspaceController') as Partial<WorkspaceControllerStreamProvider> | undefined
    if (typeof controller?.follow !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    // `follow` is a cancellation-parameter generation: it runs until the signal aborts.
    const cancellation = new AbortController()
    let frames = 0
    try {
      const iterator = (controller.follow(cancellation.signal) as AsyncIterable<unknown>)[Symbol.asyncIterator]()
      for (;;) {
        const next = await nextFrameOrQuiet(iterator, quietMs)
        if (next === 'quiet' || next.done === true) return { ok: true, result: { frames } }
        const frame = next.value
        if (!isPlainData(frame, new Set<object>())) return { ok: false, code: 'bridge-result-not-plain-data' }
        if (frames >= MAX_BRIDGE_STREAM_FRAMES) return { ok: false, code: 'bridge-stream-overflow' }
        frames += 1
        if (!emit(frame)) return { ok: false, code: 'bridge-stream-closed' }
      }
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      cancellation.abort()
    }
  }

  if (endpoint === 'session/control') {
    if (payload.length !== 0) return { ok: false, code: 'bridge-payload-invalid' }
    const sessions = ctx.get('sessionController') as Partial<SessionControllerStreamProvider> | undefined
    if (typeof sessions?.control !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const cancellation = new AbortController()
    let frames = 0
    try {
      const iterator = (sessions.control(cancellation.signal) as AsyncIterable<unknown>)[Symbol.asyncIterator]()
      for (;;) {
        const next = await nextFrameOrQuiet(iterator, quietMs)
        if (next === 'quiet' || next.done === true) return { ok: true, result: { frames } }
        const frame = next.value
        if (!isPlainData(frame, new Set<object>())) return { ok: false, code: 'bridge-result-not-plain-data' }
        if (frames >= MAX_BRIDGE_STREAM_FRAMES) return { ok: false, code: 'bridge-stream-overflow' }
        frames += 1
        if (!emit(frame)) return { ok: false, code: 'bridge-stream-closed' }
      }
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      cancellation.abort()
    }
  }

  if (endpoint === 'session/follow') {
    const record = readRequestWithOptional(payload, ['sessionId'], ['assistantStream'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isWorkspaceRef(record.sessionId)) return { ok: false, code: 'bridge-workspace-ref-invalid' }
    if (record.assistantStream !== undefined && typeof record.assistantStream !== 'boolean') {
      return { ok: false, code: 'bridge-payload-invalid' }
    }
    const includeAssistantStream = record.assistantStream ?? true
    const sessions = ctx.get('sessionController') as Partial<SessionControllerStreamProvider> | undefined
    if (typeof sessions?.follow !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const cancellation = new AbortController()
    let frames = 0
    let boundedFrames = 0
    let emitClosed = false
    type FollowFrame = { readonly frame: unknown; readonly encodedBytes: number }
    const mux = createTurnMuxController<FollowFrame>({
      windowBytes: DEFAULT_TURN_CREDIT_WINDOW_BYTES,
      onFrameAdmitted: (admitted) => {
        const { frame, encodedBytes } = admitted.payload
        const releaseBytes = (): void => { mux.ackBytes(encodedBytes, admitted.turnEpoch) }
        let outcome: boolean | Promise<boolean>
        try {
          outcome = emit(frame)
        } catch {
          emitClosed = true
          mux.abortTurn()
          releaseBytes()
          return
        }
        if (typeof outcome === 'boolean') {
          if (!outcome) {
            emitClosed = true
            mux.abortTurn()
          }
          releaseBytes()
          return
        }
        void Promise.resolve(outcome).then((keepGoing) => {
          if (!keepGoing) {
            emitClosed = true
            mux.abortTurn()
          }
        }, () => {
          emitClosed = true
          mux.abortTurn()
        }).finally(releaseBytes)
      },
    })
    const claim = mux.claimTurn('USER_DESKTOP')
    const turnEpoch = claim.admitted ? claim.turnEpoch : mux.getCurrentEpoch()
    try {
      const iterator = (sessions.follow({
        address: { kind: 'session', sessionId: record.sessionId as string },
        assistantStream: includeAssistantStream,
        // TB-03 keeps turn/start inside the window; 12 turns is the transcript's ordering
        // horizon — the fold retains MAX_STREAM_TURNS and the history banner arms at the same
        // count, so the snapshot and both consumers agree on one window.
        turnWindow: { minMessages: 1, minTurns: 12 },
      }, cancellation.signal) as AsyncIterable<unknown>)[Symbol.asyncIterator]()
      for (;;) {
        const next = await nextFrameOrQuiet(iterator, quietMs)
        if (next === 'quiet' || next.done === true) return { ok: true, result: { frames } }
        const frame = next.value
        if (!isPlainData(frame, new Set<object>())) return { ok: false, code: 'bridge-result-not-plain-data' }
        const isAssistantDelta = isRecord(frame) && frame.type === 'assistant-stream'
        if (!isAssistantDelta) {
          if (boundedFrames >= MAX_BRIDGE_STREAM_FRAMES) return { ok: false, code: 'bridge-stream-overflow' }
          boundedFrames += 1
        }
        frames += 1
        const encodedBytes = Buffer.byteLength(JSON.stringify(frame), 'utf8')
        try {
          await mux.pushFrame({
            originClass: 'USER_DESKTOP',
            turnEpoch,
            byteLength: encodedBytes,
            payload: { frame, encodedBytes },
          })
        } catch (error) {
          if (error instanceof TurnEpochAbortedError || emitClosed) return { ok: false, code: 'bridge-stream-closed' }
          throw error
        }
        if (emitClosed) return { ok: false, code: 'bridge-stream-closed' }
      }
    } catch (error) {
      if (emitClosed) return { ok: false, code: 'bridge-stream-closed' }
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      cancellation.abort()
      mux.abortTurn()
    }
  }

  if (endpoint === 'workspaceFiles/changes') {
    const record = readWorkspaceRequest(payload, ['workspaceRoot'])
    if (record === undefined) return { ok: false, code: 'bridge-payload-invalid' }
    if (!isAdoptablePath(record.workspaceRoot)) return { ok: false, code: 'bridge-path-invalid' }
    const files = ctx.get('workspaceFiles') as Partial<WorkspaceFilesChangesProvider> | undefined
    if (typeof files?.changes !== 'function') return { ok: false, code: 'bridge-provider-unavailable' }
    const scope = resolveFileScope(ctx, record.workspaceRoot as string)
    if (scope === undefined) return { ok: false, code: 'bridge-file-scope-unavailable' }
    const cancellation = new AbortController()
    let frames = 0
    try {
      // Pinned 0.2.1-rc.5 `WorkspaceFiles.changes(scope, path, signal)` has length 3; older test
      // stubs pass `(scope, signal)`.
      const stream = files.changes.length >= 3
        ? files.changes(scope, '.', cancellation.signal)
        : files.changes(scope, cancellation.signal)
      const iterator = (stream as AsyncIterable<unknown>)[Symbol.asyncIterator]()
      let replayedObserved = false
      const rootPrefix = scope.workspaceRoot.endsWith('/') ? scope.workspaceRoot : `${scope.workspaceRoot}/`
      for (;;) {
        const next = await nextFrameOrQuiet(iterator, quietMs)
        if (next === 'quiet' || next.done === true) return { ok: true, result: { frames } }
        const frame = next.value
        if (!isPlainData(frame, new Set<object>())) return { ok: false, code: 'bridge-result-not-plain-data' }
        if (frames >= MAX_BRIDGE_STREAM_FRAMES) return { ok: false, code: 'bridge-stream-overflow' }
        frames += 1
        if (!emit(frame)) return { ok: false, code: 'bridge-stream-closed' }
        if (!replayedObserved && isRecord(frame) && frame.kind === 'ready' && deps.observedFiles !== undefined) {
          replayedObserved = true
          for (const clue of deps.observedFiles.values()) {
            if (!clue.absolutePath.startsWith(rootPrefix)) continue
            const replayFrame = clue.absent === true
              ? { kind: 'change', change: { absolutePath: clue.absolutePath, absent: true } }
              : typeof clue.version === 'string' && clue.version !== ''
                ? { kind: 'change', change: { absolutePath: clue.absolutePath, version: clue.version } }
                : undefined
            if (replayFrame === undefined) continue
            if (frames >= MAX_BRIDGE_STREAM_FRAMES) return { ok: false, code: 'bridge-stream-overflow' }
            frames += 1
            if (!emit(replayFrame)) return { ok: false, code: 'bridge-stream-closed' }
          }
        }
      }
    } catch (error) {
      return { ok: false, code: classifyProviderFailure(error) }
    } finally {
      cancellation.abort()
    }
  }

  return { ok: false, code: 'bridge-endpoint-unsupported' }
}
