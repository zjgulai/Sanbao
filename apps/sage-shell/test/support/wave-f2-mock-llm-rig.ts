/**
 * Reusable Real `node:http` Streaming OpenAI-SSE Mock LLM Server & Full Host/AppService Protocol-Stack Rig
 * for Wave F2 (`ADR-0699`) end-to-end integration verification.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createUnavailableFirstService } from '../../src/appservice/composition.js'
import { handleSageServiceRequest } from '../../src/appservice/route-skeleton.js'
import { createSessionSendIdempotencyLedger } from '../../src/appservice/session-send-idempotency.js'
import {
  createBusinessMatter,
  enterEvidence,
  recordDecision,
  requestClarification,
  startAttempt,
  type ActionPolicy,
} from '../../src/domain/business-matter.js'
import { resolveBridgeCall, type BridgeContext } from '../../src/host/bridge-endpoints.js'
import { materializeBuiltinPilotSkills } from '../../src/host/builtin-skills-materializer.js'
import { parseLazyExpertPresetsCatalog } from '../../src/host/lazy-expert-presets.js'
import {
  createProgressiveToolDisclosureRegistry,
  installProgressiveToolDisclosure,
} from '../../src/host/progressive-tool-disclosure.js'
import { createSessionPageSource } from '../../src/host/session-page.js'
import { createCommerceToolResultsStore } from '../../src/main/commerce/commerce-session-bridge.js'
import { createSessionSatellitesWiring } from '../../src/main/main-session-satellites.js'
import { createSessionContextBindingsStore } from '../../src/main/session/context-bindings-store.js'
import { createPendingInputs } from '../../src/main/session/pending-inputs.js'
import { createSessionChannel } from '../../src/main/session/session-channel.js'
import { createSessionPromptDispatchPort } from '../../src/main/session/session-prompt-dispatch.js'
import { DATA_FILES } from '../../src/persistence/data-files.js'
import { ensureSageDirectoriesSync, resolveSagePaths, type SagePaths } from '../../src/profile/paths.js'
import { OBSERVED } from './session-prompt-dispatch-fixtures.js'

const HERE = dirname(fileURLToPath(import.meta.url))
export const F2_SHELL_ROOT = resolve(HERE, '../..')
export const F2_REPO_ROOT = resolve(F2_SHELL_ROOT, '../..')
export const F2_PILOT_SKILLS_DIR = join(F2_REPO_ROOT, 'assets', 'experts', 'pilot-skills')
const EXPERT_PRESETS_PATCH_PATH = join(F2_SHELL_ROOT, 'config', 'sage-expert-presets.patch.yml')

export interface CapturedLlmRequest {
  readonly seq: number
  readonly url: string
  readonly authorization: string | undefined
  readonly model: string
  readonly stream: boolean
  readonly system: string
  readonly messages: ReadonlyArray<{ readonly role: string; readonly content: string }>
  readonly tools: ReadonlyArray<{ readonly name: string; readonly description?: string }>
  readonly rawBody: string
  aborted: boolean
}

export interface MockStreamingLlmServer {
  readonly server: Server
  readonly baseUrl: string
  readonly requests: CapturedLlmRequest[]
  readonly requestCount: () => number
  setStreamDelayMs(ms: number): void
  setReplyResolver(fn: (req: CapturedLlmRequest) => string): void
}

export async function startRealStreamingMockLlmServer(
  registerCleanup: (fn: () => void | Promise<void>) => void,
): Promise<MockStreamingLlmServer> {
  const requests: CapturedLlmRequest[] = []
  let seq = 0
  let streamDelayMs = 10
  let replyResolver: (req: CapturedLlmRequest) => string = (req) =>
    `已按席位规程完成 SYN0000101 核算回执（#${String(req.seq)}）`

  const handleHttp = (httpReq: IncomingMessage, httpRes: ServerResponse): void => {
    const chunks: Buffer[] = []
    httpReq.on('data', (c: Buffer) => { chunks.push(c) })
    httpReq.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8')
      let parsed: Record<string, unknown> = {}
      try {
        parsed = JSON.parse(rawBody) as Record<string, unknown>
      } catch {
        httpRes.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"bad-json"}')
        return
      }
      const messages = Array.isArray(parsed.messages)
        ? (parsed.messages as ReadonlyArray<{ readonly role: string; readonly content: string }>)
        : []
      const sysFromMsgs = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n')
      const system = [typeof parsed.system === 'string' ? parsed.system : '', sysFromMsgs].filter(Boolean).join('\n')
      const tools = Array.isArray(parsed.tools)
        ? (parsed.tools as ReadonlyArray<Record<string, unknown>>).map((t) => {
            const fn = typeof t.function === 'object' && t.function !== null ? (t.function as Record<string, unknown>) : t
            return { name: String(fn.name ?? ''), ...(typeof fn.description === 'string' ? { description: fn.description } : {}) }
          })
        : []
      const captured: CapturedLlmRequest = {
        seq: ++seq,
        url: httpReq.url ?? '/',
        authorization: httpReq.headers.authorization,
        model: typeof parsed.model === 'string' ? parsed.model : 'deepseek-chat',
        stream: parsed.stream === true,
        system,
        messages,
        tools,
        rawBody,
        aborted: false,
      }
      requests.push(captured)

      httpRes.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
      })
      const replyText = replyResolver(captured)
      const mid = Math.max(1, Math.floor(replyText.length / 2))
      const sseChunk = (delta: string | null, finishReason: string | null) =>
        `data: ${JSON.stringify({
          id: `chatcmpl-f2-${String(captured.seq)}`,
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta: delta === null ? {} : { role: 'assistant', content: delta }, finish_reason: finishReason }],
        })}\n\n`

      httpRes.write(sseChunk(replyText.slice(0, mid), null))
      let settled = false
      const timer = setTimeout(() => {
        if (settled || httpRes.writableEnded || httpRes.destroyed) return
        settled = true
        httpRes.write(sseChunk(replyText.slice(mid), null))
        httpRes.write(sseChunk(null, 'stop'))
        httpRes.write('data: [DONE]\n\n')
        httpRes.end()
      }, streamDelayMs)

      const onAbortClose = (): void => {
        if (!settled) {
          settled = true
          captured.aborted = true
          clearTimeout(timer)
        }
      }
      httpReq.on('aborted', onAbortClose)
      httpRes.on('close', onAbortClose)
    })
  }

  const server = createServer(handleHttp)
  await new Promise<void>((res, rej) => { server.once('error', rej); server.listen(0, '127.0.0.1', () => res()) })
  registerCleanup(() => new Promise<void>((res) => { server.close(() => res()) }))
  return {
    server,
    baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`,
    requests,
    requestCount: () => requests.length,
    setStreamDelayMs: (ms) => { streamDelayMs = ms },
    setReplyResolver: (fn) => { replyResolver = fn },
  }
}

export function makeIsolatedSageEnv(
  prefix: string,
  registerCleanup: (fn: () => void | Promise<void>) => void,
): { readonly root: string; readonly workspaceRoot: string; readonly paths: SagePaths } {
  const baseDir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  registerCleanup(() => rmSync(baseDir, { recursive: true, force: true }))
  const home = join(baseDir, 'home')
  const root = join(baseDir, 'sage-root')
  const workspaceRoot = join(baseDir, 'workspace-syn')
  for (const dir of [home, root, workspaceRoot, join(root, 'sessions'), join(root, 'data', 'business-matter')]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
  }
  const paths = resolveSagePaths({ home, platform: 'darwin', root })
  ensureSageDirectoriesSync(paths)
  return { root, workspaceRoot, paths }
}

const DEFAULT_REGISTERED_TOOLS = Object.freeze([
  'read_file', 'grep_search', 'write_file', 'edit_file', 'bash', 'web_fetch', 'skill',
  'mcp__sage_commerce_operators__commerce_margin_calc',
  'mcp__sage_commerce_operators__workspace_memory_write',
  'mcp__sage_knowledge_recall__sage_knowledge_recall',
  'mcp__kb_market_research__kb_search',
  'mcp__kb_legal_audit__kb_search',
  'mcp__kb_legal_audit__create_audit_ticket',
  'mcp__kb_ungranted_org__kb_search',
  'mcp__unrelated_erp__delete_order',
].map((name) => ({ name, description: `Tool ${name}`, parameters: { type: 'object', properties: {} } })))

async function consumeOpenAiSseStream(response: Response): Promise<string> {
  if (!response.ok || response.body === null) throw new Error(`mock-llm-http-${String(response.status)}`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let nl = buffer.indexOf('\n')
    while (nl !== -1) {
      const line = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      if (line.startsWith('data: ') && line !== 'data: [DONE]') {
        const parsed = JSON.parse(line.slice(6)) as { choices?: Array<{ delta?: { content?: string } }> }
        const delta = parsed.choices?.[0]?.delta?.content
        if (typeof delta === 'string') content += delta
      }
      nl = buffer.indexOf('\n')
    }
  }
  return content
}

export function buildRunningMatterState(cfg: {
  readonly matterId: string
  readonly attemptId: string
  readonly startedAt: string
  readonly actionPolicies: readonly ActionPolicy[]
  readonly actionScopes: readonly string[]
  readonly observedTurnEndEdge?: string | null
}) {
  let matter = enterEvidence(
    createBusinessMatter({
      matterId: cfg.matterId,
      eventId: `${cfg.matterId}:created`,
      occurredAt: '2026-12-20T15:50:00.000Z',
      goal: `Verification for ${cfg.matterId}`,
      responsibleParty: { kind: 'human', roleRef: 'role:owner' },
    }),
    {
      eventId: `${cfg.matterId}:rev-1`,
      occurredAt: '2026-12-20T15:51:00.000Z',
      revisionId: 'revision:1',
      changeReason: 'initial',
      scope: 'governed',
      permissionBoundary: 'local',
      dataDestination: 'model',
      evidence: [{ evidenceId: 'ev:1', source: 'user-input', observedAt: '2026-12-20T15:50:30.000Z', status: 'supported' }],
      unknowns: [],
      options: [],
      dependencies: [],
      experienceRefs: [],
      actionPolicies: [...cfg.actionPolicies],
    },
  )
  const decisionIds: string[] = []
  for (const [idx, scope] of cfg.actionScopes.entries()) {
    if (cfg.actionPolicies.find((p) => p.actionScope === scope)?.requiresDecision === true) {
      const decisionId = `dec:${cfg.matterId}:${String(idx)}`
      decisionIds.push(decisionId)
      matter = requestClarification(matter, {
        eventId: `${cfg.matterId}:clarify-${String(idx)}`,
        occurredAt: '2026-12-20T15:51:10.000Z',
        revisionId: 'revision:1',
        actionScope: scope,
        reason: 'external approval',
      })
      matter = recordDecision(matter, {
        eventId: `${cfg.matterId}:dec-${String(idx)}`,
        occurredAt: '2026-12-20T15:51:20.000Z',
        decisionId,
        revisionId: 'revision:1',
        actionScope: scope,
        outcome: 'approved',
        actor: { kind: 'human', roleRef: 'role:owner' },
        reason: 'approved',
      })
    }
  }
  return startAttempt(matter, {
    eventId: `${cfg.matterId}:start-${cfg.attemptId}`,
    occurredAt: cfg.startedAt,
    attemptId: cfg.attemptId,
    revisionId: 'revision:1',
    actionScopes: [...cfg.actionScopes],
    decisionIds,
    executionSnapshot: {
      provider: { identity: 'provider:local', version: '0.2.1', digest: 'sha256:a' },
      model: { identity: 'model:local', version: '0.2.1', digest: 'sha256:b' },
      agent: { identity: 'agent:local', version: '0.2.1', digest: 'sha256:c' },
      preset: { identity: 'preset:local', version: '0.2.1', digest: 'sha256:d' },
      capabilities: [],
    },
    compatibility: { outcome: 'equivalent', matrixId: 'urn:sage:compatibility-matrix:sha256:e', reason: 'pinned' },
    observedTurnEndEdge: cfg.observedTurnEndEdge ?? null,
  })
}

export function createProtocolStackRig(input: {
  readonly env: ReturnType<typeof makeIsolatedSageEnv>
  readonly llm: MockStreamingLlmServer
  readonly matterRefs: readonly string[]
  readonly registerCleanup: (fn: () => void | Promise<void>) => void
  readonly organizationCapabilityPolicy?: { readonly allowedKnowledgeBaseIds?: readonly string[]; readonly allowExternalWrite?: boolean }
}) {
  const { env, llm } = input
  const materializeOutcome = materializeBuiltinPilotSkills({ harnessHome: env.paths.harnessHome })
  const lazyCatalog = parseLazyExpertPresetsCatalog(readFileSync(EXPERT_PRESETS_PATCH_PATH, 'utf8'))
  if (lazyCatalog === null) throw new Error('expected 53-seat lazy expert presets catalog')
  const seatPersonas = new Map(lazyCatalog.seats.map((s) => [s.id.toLowerCase(), s]))

  const disclosureRegistry = createProgressiveToolDisclosureRegistry()
  installProgressiveToolDisclosure({ on() {} }, disclosureRegistry)
  const pageSource = createSessionPageSource(randomBytes(32))

  interface HostSessionState {
    readonly id: string
    readonly cwd: string
    readonly createdAt: number
    agentPreset: string | undefined
    turn: number
    events: Array<{ readonly seq: number; readonly type: string; readonly data: Record<string, unknown> }>
    activeAbort: AbortController | null
    inFlightTurns: Set<Promise<void>>
  }
  const pushSessionEvent = (row: HostSessionState, type: string, data: Record<string, unknown>): void => {
    row.events.push({ seq: row.events.length, type, data })
  }
  const sessions = new Map<string, HostSessionState>()
  let sessionSeq = 0
  const toolsService = { schemas: (_scope?: unknown) => [...DEFAULT_REGISTERED_TOOLS] }
  const skillsService = {
    snapshot: () => {
      const skillsDir = join(env.paths.harnessHome, 'skills')
      const names = existsSync(skillsDir)
        ? readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
        : []
      return {
        complete: true,
        skills: names.map((name) => ({
          name,
          description: `Materialized skill ${name}`,
          source: 'user',
          provider: 'local',
          invocation: { userInvocable: true, modelInvocable: true },
        })),
      }
    },
  }

  const hostCtx: BridgeContext = {
    get(serviceName: string) {
      if (serviceName === 'tools') return toolsService
      if (serviceName === 'skills') return skillsService
      if (serviceName === 'sessionQuery') {
        return {
          observeSession: async (sessionId: string) => {
            const row = sessions.get(sessionId)
            if (row === undefined) return null
            return {
              source: 'live' as const,
              header: {
                version: 4,
                id: row.id,
                createdAt: row.createdAt,
                cwd: row.cwd,
                isSeeded: false,
                ...(row.agentPreset === undefined ? {} : { agentPreset: row.agentPreset }),
              },
              inheritedEventCount: 0,
              events: [...row.events],
              cursor: row.events.length > 0 ? row.events[row.events.length - 1]!.seq : -1,
              retain: () => undefined,
              [Symbol.dispose]: () => undefined,
            }
          },
        }
      }
      if (serviceName !== 'sessionController') return undefined
      return {
        create: async (req: { readonly cwd: string; readonly agentPreset?: string }) => {
          const id = `host-sess-${String(++sessionSeq)}`
          sessions.set(id, {
            id,
            cwd: req.cwd,
            createdAt: 1_766_230_000_000 + sessionSeq,
            agentPreset: req.agentPreset,
            turn: 0,
            events: [],
            activeAbort: null,
            inFlightTurns: new Set(),
          })
          return { sessionId: id, ...(req.agentPreset === undefined ? {} : { agentPreset: req.agentPreset }) }
        },
        projections: async (req: { readonly sessionId: string }) =>
          sessions.has(req.sessionId) ? { kind: 'sequenced', values: { inbox: { 'next-turn': [], 'next-step': [] } } } : null,
        page: async (req: { readonly address: { readonly sessionId: string }; readonly throughSeq: number }) => {
          const row = sessions.get(req.address.sessionId)
          if (row === undefined) throw Object.assign(new Error('not-found'), { code: 'session/not-found' })
          const sliced = req.throughSeq < 0 ? [] : row.events.filter((ev) => ev.seq <= req.throughSeq)
          return { hasMore: false, records: sliced.map((event) => ({ type: 'event', event })) }
        },
        cancel: async (req: { readonly sessionId: string }) => {
          sessions.get(req.sessionId)?.activeAbort?.abort()
          return { cancelled: true }
        },
        prompt: async (req: {
          readonly requestId: string
          readonly sessionId: string
          readonly content: ReadonlyArray<{ readonly type: string; readonly text?: string }>
        }) => {
          const row = sessions.get(req.sessionId)
          if (row === undefined) throw Object.assign(new Error('not-found'), { code: 'session/not-found' })
          const activePolicy = disclosureRegistry.getSessionPolicy(req.sessionId)
          if (activePolicy?.presetId !== undefined) row.agentPreset = activePolicy.presetId
          const persona = row.agentPreset === undefined ? undefined : seatPersonas.get(row.agentPreset.toLowerCase())
          const systemPrompt = persona === undefined
            ? '你是 Sanbao 跨境经营数字员工。'
            : [persona.prefix, persona.suffix ?? ''].filter(Boolean).join('\n')
          const effectiveSchemas = (
            (hostCtx.get('tools') as { schemas: (s: unknown) => ReadonlyArray<{ name: string; description?: string; parameters?: unknown }> })
              .schemas({ id: req.sessionId })
          )
          const userText = req.content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n')
          const turnNo = ++row.turn
          pushSessionEvent(row, 'turn/start', { turn: turnNo })
          pushSessionEvent(row, 'user/message', {
            turn: turnNo,
            source: { rpcId: req.requestId },
            message: { role: 'user', content: [{ type: 'text', text: userText }] },
          })

          const turnAbort = new AbortController()
          row.activeAbort = turnAbort
          const turnTask = (async () => {
            try {
              const response = await fetch(`${llm.baseUrl}/chat/completions`, {
                method: 'POST',
                headers: { 'content-type': 'application/json', authorization: 'Bearer sk-local-f2-e2e' },
                body: JSON.stringify({
                  model: 'deepseek-chat',
                  stream: true,
                  system: systemPrompt,
                  messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: userText }],
                  tools: effectiveSchemas.map((t) => ({
                    type: 'function',
                    function: { name: t.name, description: t.description ?? '', parameters: t.parameters ?? {} },
                  })),
                }),
                signal: turnAbort.signal,
              })
              const assistantText = await consumeOpenAiSseStream(response)
              if (turnAbort.signal.aborted) {
                pushSessionEvent(row, 'turn/end', { turn: turnNo, reason: { kind: 'aborted' } })
                return
              }
              pushSessionEvent(row, 'assistant/message', {
                turn: turnNo,
                message: { role: 'assistant', content: [{ type: 'text', text: assistantText }] },
              })
              pushSessionEvent(row, 'turn/end', { turn: turnNo, reason: { kind: 'completed' } })
            } catch {
              pushSessionEvent(row, 'turn/end', {
                turn: turnNo,
                reason: { kind: turnAbort.signal.aborted ? 'aborted' : 'failed' },
              })
            } finally {
              if (row.activeAbort === turnAbort) row.activeAbort = null
            }
          })()
          row.inFlightTurns.add(turnTask)
          void turnTask.finally(() => { row.inFlightTurns.delete(turnTask) })
          return { accepted: true }
        },
      }
    },
  }

  const callBridge = (endpoint: string, payload: readonly unknown[] = []) =>
    resolveBridgeCall(hostCtx, endpoint, payload, { disclosureRegistry, pageSource })
  const streamBridge = async (endpoint: string, payload: readonly unknown[], onFrame: (frame: unknown) => boolean) => {
    if (endpoint === 'session/follow') {
      const sid = ((payload[0] ?? {}) as { readonly sessionId?: string }).sessionId
      const row = sid === undefined ? undefined : sessions.get(sid)
      if (row !== undefined) {
        for (const event of row.events) {
          if (!onFrame({ type: 'event', event })) break
        }
      }
    }
    return { ok: true as const, result: { frames: 0 } }
  }

  let idSeq = 0
  const contextBindings = createSessionContextBindingsStore({ root: env.root, now: () => '2026-12-20T16:30:00.000Z' })
  const pendingInputs = createPendingInputs({
    pendingDir: join(env.root, 'pending-e2e'),
    randomKey: () => randomBytes(32),
    now: () => '2026-12-20T16:30:00.000Z',
    nextId: () => `pi-${String(++idSeq)}`,
  })
  const sessionChannel = createSessionChannel(callBridge, {
    bindingsFile: join(env.root, DATA_FILES.sessionsBindings),
    now: () => '2026-12-20T16:30:00.000Z',
    nextId: () => String(++idSeq),
    streamCall: streamBridge,
    pending: pendingInputs,
    contextBindings,
  })
  const commerceToolResultsByMatter = createCommerceToolResultsStore(join(env.root, DATA_FILES.mattersCommerceToolResults))

  let currentScopedMatter = input.matterRefs[0] ?? 'matter:f2-e2e-1'
  const satellites = createSessionSatellitesWiring({
    paths: env.paths,
    host: {
      bridgeCall: callBridge,
      bridgeStream: streamBridge,
      readSnapshot: () => ({ kind: 'unavailable' }),
      readRuntimeEffective: () => OBSERVED,
    } as never,
    runtimeInventoryReadiness: { snapshot: () => ({ state: 'pending' }) } as never,
    pendingInputs,
    sessionChannel,
    trustedDefaultWorkspaceRoot: () => env.workspaceRoot,
    drafts: { create: () => undefined, list: () => ({ state: 'locked' }) } as never,
    signedIn: () => true,
    scopedMatterRef: () => currentScopedMatter,
    commerceToolResultsByMatter,
    sessionContextBindings: contextBindings,
    subRunPollMs: 4,
    ...(input.organizationCapabilityPolicy === undefined ? {} : { organizationCapabilityPolicy: input.organizationCapabilityPolicy }),
  })

  const idempotency = createSessionSendIdempotencyLedger({
    storageDir: join(env.root, 'sessions'),
    now: () => '2026-12-20T16:30:00.000Z',
  })
  input.registerCleanup(() => idempotency.close())

  let attemptSeq = 0
  const revisionDigest = `sha256:${'f'.repeat(64)}`
  const makeProvidersForRequest = (correlation: string) => {
    let reqMatter = currentScopedMatter
    let reqAttemptId = `attempt:f2-turn-${String(++attemptSeq)}`
    let reqObservedEdge: string | null = null
    const runningMatter = () => buildRunningMatterState({
      matterId: reqMatter,
      attemptId: reqAttemptId,
      startedAt: '2026-12-20T16:02:00.000Z',
      actionPolicies: [{ actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false }],
      actionScopes: ['session.prompt'],
      observedTurnEndEdge: reqObservedEdge,
    })
    const dispatchPort = createSessionPromptDispatchPort({
      sessionSend: (req) => satellites.sendWithSelections(req),
      recordDispatchUnknown: async () => undefined,
      now: () => '2026-12-20T16:30:00.000Z',
      resolveTarget: async () => ({ state: 'allowed' as const, value: { targetRef: 'target:1' } }),
      resolveRegistry: async () => ({ state: 'allowed' as const, value: { mappingRef: 'mapping:1' } }),
      preflight: async () => ({ state: 'allowed' as const, value: { preflightRef: 'preflight:1' } }),
      readWorkspaceRoot: () => env.workspaceRoot,
      readSendState: async (mRef) => {
        const st = await sessionChannel.read({ matterRef: mRef })
        return { state: st.state, execution: st.execution, paused: st.paused, pending: st.pending, queue: st.queue, code: st.code }
      },
      readContext: (() => ({
        sessionRef: 'identity-session:f2',
        matterRef: reqMatter,
        revisionRef: 'revision:1',
        contextGeneration: 1,
        frameGeneration: 1,
      })) as never,
      readIdentitySession: (() => ({ sessionRef: 'identity-session:f2' })) as never,
      readFrame: (() => ({ generation: 1, ready: true, contaminated: false })) as never,
      runtimeEffective: (() => OBSERVED) as never,
      attempts: {
        strictRehydrate: () => ({ matter: runningMatter(), current: true, version: 3 }),
        revisionDigest: () => revisionDigest,
        readMatter: () => ({ matter: runningMatter(), version: 3 }),
        appendRevision: () => ({ kind: 'appended' as const }),
      } as never,
    })

    return createUnavailableFirstService(null, {
      protectedEffectCorrelation: () => correlation,
      protectedEffectPorts: {
        verifyCaller: async () => ({ state: 'allowed' as const, value: { bindingRef: correlation } }),
        resolveActiveContext: async ({ intent, caller }) => {
          if (intent.candidate.kind === 'matter' && input.matterRefs.includes(intent.candidate.matterRef)) {
            reqMatter = intent.candidate.matterRef
            currentScopedMatter = reqMatter
          }
          return {
            state: 'allowed' as const,
            value: {
              scope: 'request' as const,
              callerBindingRef: caller.bindingRef,
              sessionRef: 'identity-session:f2',
              matterRef: reqMatter,
              revisionRef: 'revision:1',
              generation: '1',
            },
          }
        },
        matchCandidate: async ({ intent }) =>
          intent.candidate.kind === 'matter' && input.matterRefs.includes(intent.candidate.matterRef)
            ? { state: 'allowed' as const, value: { candidateRef: intent.candidate.matterRef } }
            : { state: 'denied' as const },
        resolveIdentityPolicy: async () => ({ state: 'allowed' as const, value: { decisionRef: 'decision:1', actorScopeRef: 'actor:owner' } }),
        resolveTarget: async () => ({ state: 'allowed' as const, value: { targetRef: 'target:1' } }),
        resolveCompatibility: async () => {
          reqAttemptId = `attempt:f2-turn-${String(++attemptSeq)}`
          const latestStatus = await sessionChannel.read({ matterRef: reqMatter })
          reqObservedEdge = latestStatus.lastTurnEndEdge
          return {
            state: 'allowed' as const,
            value: { evaluationRef: 'eval:1', outcome: 'equivalent' as const, evidence: { revisionDigest, attemptId: reqAttemptId } },
          }
        },
        resolveRegistry: async () => ({ state: 'allowed' as const, value: { mappingRef: 'mapping:1' } }),
        preflight: async () => ({ state: 'allowed' as const, value: { preflightRef: 'preflight:1' } }),
        persist: async () => ({ state: 'allowed' as const, value: { operationRef: `op:${reqAttemptId}`, dispatchRef: `disp:${reqAttemptId}` } }),
        dispatch: dispatchPort,
      },
    })
  }

  let corrSeq = 0
  const postSessionSendHttp = async (payload: {
    readonly matterRef: string
    readonly text: string
    readonly clientRequestId: string
    readonly agentPreset?: string
    readonly excludeMemoryForTurn?: boolean
    readonly knowledgeSelection?: unknown
    readonly idempotencyLedger?: ReturnType<typeof createSessionSendIdempotencyLedger>
  }) => {
    const correlation = `caller:f2-${String(++corrSeq)}`
    const response = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-sage-client-request-id': payload.clientRequestId },
        body: JSON.stringify({
          matterRef: payload.matterRef,
          workspaceRoot: env.workspaceRoot,
          text: payload.text,
          mode: 'queue',
          ...(payload.agentPreset === undefined ? {} : { agentPreset: payload.agentPreset }),
          ...(payload.excludeMemoryForTurn === undefined ? {} : { excludeMemoryForTurn: payload.excludeMemoryForTurn }),
          ...(payload.knowledgeSelection === undefined ? {} : { knowledgeSelection: payload.knowledgeSelection }),
        }),
      }),
      {
        callerBinding: { correlation },
        providers: makeProvidersForRequest(correlation),
        sessionSendIdempotency: payload.idempotencyLedger ?? idempotency,
      },
    )
    return { status: response.status, body: (await response.json()) as Record<string, unknown> }
  }

  const waitForAllHostTurns = async (): Promise<void> => {
    for (const row of sessions.values()) {
      while (row.inFlightTurns.size > 0) await Promise.allSettled([...row.inFlightTurns])
    }
  }

  return { materializeOutcome, sessionChannel, satellites, commerceToolResultsByMatter, postSessionSendHttp, waitForAllHostTurns }
}
