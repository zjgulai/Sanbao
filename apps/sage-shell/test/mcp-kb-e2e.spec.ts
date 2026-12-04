import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { handleSageServiceRequest, parseApprovalGrantScopes } from '../src/appservice/route-skeleton.js'
import { resolveBridgeCall } from '../src/host/bridge-endpoints.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createApprovalGrantHooks, createApprovalGrantStore } from '../src/main/authority/approval-grants.js'
import { resolveEffectiveContext } from '../src/main/commerce/commerce-session-bridge.js'
import { createMcpStore } from '../src/main/extensions/mcp.js'
import { parseMcpServersJson } from '../src/main/extensions/mcp-config-codec.js'
import { mcpMetadataPath } from '../src/main/extensions/mcp-metadata-store.js'
import {
  expertKbBindingsPath,
  loadStaticExpertKbRecommendations,
  resolveAllExpertKnowledgeBindings,
  resolveExpertKnowledgeBases,
  setExpertKnowledgeBinding,
} from '../src/main/knowledge/expert-kb-bindings.js'
import {
  createKnowledgeBase,
  createMcpKnowledgeBase,
  deleteKnowledgeBaseBinding,
  readKnowledgeBases,
} from '../src/main/knowledge/knowledge-store.js'
import { readLiveMcpToolsSnapshot } from '../src/main/knowledge/session-kb-context.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { createKnowledgeReadWiring } from '../src/main/matter/acceptance-wiring.js'
import { createSessionContextBindingsStore, getSessionContextBinding } from '../src/main/session/context-bindings-store.js'
import { createInputSelections } from '../src/main/session/input-selections.js'
import { createSessionChannel } from '../src/main/session/session-channel.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { classifyDesktopState } from '../src/product/app/desktop/client/client.js'
import { mcpFormV2DraftToWriteRequest } from '../src/product/app/desktop/extensions/mcp-actions.js'
import { parseMcpDraftJson } from '../src/product/app/desktop/extensions/mcp-preset-templates.js'
import { stripInjectedUserContext } from '../src/product/app/desktop/session/session-message-items.js'
import { UNBOUND_MCP_ISOLATION_LINE } from '../src/product/experts/expert-kb-protocol.js'
import { ensureSageDirectoriesSync, LOCAL_PATCH_FILE, resolveSagePaths } from '../src/profile/paths.js'
import { withProjectionReadTestAdmission } from './support/projection-read-test-runner.js'

const CALLER = { correlation: 'mkb-10-e2e' } as const
const SEED_PROFILE_DIR = join(import.meta.dirname, '..', 'seed')
const KB_AGENT_QA_TOOLS = [
  'kb_search',
  'kb_get_card',
  'kb_get_cards',
  'kb_read_section',
  'kb_stats',
  'kb_list_cards',
  'kb_conflicts',
  'kb_graph_search',
  'kb_graph_neighbors',
  'kb_graph_path',
  'kb_ingest_propose',
] as const
const KB_NATIVO_TOOLS = [
  'kb_search',
  'kb_read',
  'kb_list',
  'kb_meta',
  'kb_feedback',
] as const
const FAKE_NATIVO_TOKEN = 'Bearer e2e-mock-nativo-token-0001'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function makeRealTempDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}

function writeMockStdioServerScript(dir: string): string {
  const scriptPath = join(dir, 'mock_kb_agent_qa.py')
  writeFileSync(
    scriptPath,
    [
      'import json, sys',
      `TOOLS = [{"name": n, "description": f"mock {n}", "inputSchema": {"type": "object", "properties": {}}} for n in ${JSON.stringify(KB_AGENT_QA_TOOLS)}]`,
      'for raw in sys.stdin:',
      '    line = raw.strip()',
      '    if not line:',
      '        continue',
      '    msg = json.loads(line)',
      '    if "id" not in msg or msg["id"] is None:',
      '        continue',
      '    method = msg.get("method", "")',
      '    if method == "initialize":',
      '        result = {"protocolVersion": "2024-11-05", "capabilities": {"tools": {}}, "serverInfo": {"name": "kb-agent-qa", "version": "1.0.0"}}',
      '    elif method == "tools/list":',
      '        result = {"tools": TOOLS}',
      '    else:',
      '        result = {}',
      '    sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": msg["id"], "result": result}) + "\\n")',
      '    sys.stdout.flush()',
      '',
    ].join('\n'),
    'utf8',
  )
  return scriptPath
}

async function startMockHttpMcpServer(expectedAuth: string) {
  const server = createServer((req, res) => {
    if (req.method === 'DELETE') {
      res.writeHead(204)
      res.end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405)
      res.end()
      return
    }
    const authHeader = String(req.headers.authorization ?? '')
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      const rpc = raw === '' ? null : JSON.parse(raw) as { id?: number; method?: string }
      if (rpc === null || rpc.id === undefined || rpc.method === 'notifications/initialized') {
        res.writeHead(202)
        res.end()
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      if (authHeader !== expectedAuth) {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, error: { code: -32001, message: `unauthorized ${authHeader}` } }))
        return
      }
      if (rpc.method === 'initialize') {
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'kb-nativo', version: '1.0.0' },
          },
        }))
        return
      }
      if (rpc.method === 'tools/list') {
        res.end(JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            tools: KB_NATIVO_TOOLS.map((name) => ({ name, description: `mock ${name}`, inputSchema: { type: 'object' } })),
          },
        }))
        return
      }
      res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: {} }))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${String(port)}/mcp`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

async function postJson(providers: ReturnType<typeof createSageAppServiceProviders>, path: string, body: unknown) {
  return handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { callerBinding: CALLER, providers },
  )
}

async function getJson(providers: ReturnType<typeof createSageAppServiceProviders>, path: string) {
  return handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, { method: 'GET' }),
    { callerBinding: CALLER, providers },
  )
}

describe('MKB-10 (ADR-0588): Full-chain MCP external KB, expert binding, multi-turn routing & tiered approvals E2E', () => {
  it('completes JSON import -> Seatbelt/HTTP probe -> vault save & expert auto-bind -> restart mount -> 3-turn routing -> tiered approval grants', async () => {
    const httpServer = await startMockHttpMcpServer(FAKE_NATIVO_TOKEN)
    const sageRoot = makeRealTempDir('sage-e2e-root-')
    chmodSync(sageRoot, 0o700)
    const homeDir = makeRealTempDir('sage-e2e-home-')
    const workspaceRoot = makeRealTempDir('sage-e2e-ws-')
    const mockAdDir = makeRealTempDir('sage-e2e-ad-')
    const mockStagingDir = join(mockAdDir, 'staging')
    mkdirSync(mockStagingDir, { recursive: true })
    const mockScriptPath = writeMockStdioServerScript(mockAdDir)
    const paths = resolveSagePaths({ home: homeDir, platform: 'darwin', root: sageRoot })
    ensureSageDirectoriesSync(paths)

    const vault = new Map<string, string>()
    let liveToolsServers: Array<{ serverName: string; tools: string[] }> = []

    const hostCtx = {
      get: (name: string) => {
        if (name === 'credentials') {
          return {
            describe: async (ref: unknown) => ({
              configured: vault.has(String(ref)),
              source: vault.has(String(ref)) ? 'file' : null,
              writable: true,
            }),
            set: async (ref: unknown, value: string) => { vault.set(String(ref), value) },
            unset: async (ref: unknown) => { vault.delete(String(ref)) },
            resolve: async (ref: unknown) => {
              const v = vault.get(String(ref))
              return v === undefined ? undefined : { value: v, source: 'file' }
            },
          }
        }
        return undefined
      },
    }

    const callBridge = async (endpoint: string, payload: readonly unknown[] = []) => {
      if (endpoint === 'mcp/tools') {
        return { ok: true as const, result: { servers: liveToolsServers } }
      }
      if (endpoint === 'session/create') return { ok: true as const, result: { sessionId: 'sess-e2e-1' } }
      if (endpoint === 'session/prompt') return { ok: true as const, result: { accepted: true } }
      if (endpoint === 'session/projections') return { ok: false as const, code: 'queue-snapshot-absent' }
      if (endpoint === 'skills/list') {
        return {
          ok: true as const,
          result: {
            skills: [{ name: 'ad-audit', description: 'audit', source: 'user', provider: 'fs', userInvocable: true, modelInvocable: true }],
            complete: true,
          },
        }
      }
      return resolveBridgeCall(hostCtx, endpoint, payload, { profileDir: SEED_PROFILE_DIR })
    }

    try {
      const normalizeKey = (s: string) => s.trim().toLowerCase().replaceAll('-', '_')
      const kbCollab = createKnowledgeAndCollaborationWiring(paths)
      const kbRead = createKnowledgeReadWiring(paths)
      const contextBindings = createSessionContextBindingsStore({ root: sageRoot, now: () => '2026-12-01T14:00:00.000Z' })
      const selections = createInputSelections({
        callBridge,
        now: () => '2026-12-01T14:00:00.000Z',
        plugins: () => ({ state: 'read', rows: [] }),
        contextBindings,
        knowledgeBases: () => {
          const read = readKnowledgeBases(sageRoot)
          return read.state === 'read' ? { state: 'read', baseIds: read.bases.map((b) => b.baseId) } : { state: 'unavailable' }
        },
        isExpertDefaultKnowledgeBase: (matterRef, baseId) => {
          const preset = contextBindings.get(matterRef)?.activePresetId
          if (!preset) return false
          return resolveExpertKnowledgeBases(sageRoot, preset.toUpperCase())
            .some((b) => b.baseId === baseId && b.enabled)
        },
      })

      const mcpStore = createMcpStore({
        sageRoot,
        homeDir,
        paths,
        callBridge,
        remintLocalPatch: async (input) => (input.writePatch() ? { kind: 'applied', generation: null } : { kind: 'refused', code: 'write-fail' }),
        findBoundKnowledgeBaseId: (serverName) => {
          const read = readKnowledgeBases(sageRoot)
          if (read.state !== 'read') return null
          const wanted = normalizeKey(serverName)
          return read.bases.find((b) =>
            b.kind === 'mcp' && b.mcpBinding?.connectorRemoved !== true && normalizeKey(b.mcpBinding!.mcpServerName) === wanted)?.baseId ?? null
        },
        onAutoCreateKnowledgeBase: (serverName, autoKb) => {
          const created = createMcpKnowledgeBase(sageRoot, {
            name: autoKb.name,
            mcpServerName: serverName,
            ...(autoKb.usageProtocol === undefined ? {} : { usageProtocol: autoKb.usageProtocol }),
            ...(autoKb.unavailableFallbackText === undefined ? {} : { unavailableFallbackText: autoKb.unavailableFallbackText }),
            ...(autoKb.recommendedPresetRef === undefined ? {} : { recommendedPresetRef: autoKb.recommendedPresetRef }),
          })
          if (created.state !== 'saved') return undefined
          if (autoKb.bindRecommendedExperts) {
            const matchedRec = loadStaticExpertKbRecommendations().find(
              (r) => normalizeKey(r.serverName) === normalizeKey(autoKb.recommendedPresetRef ?? serverName),
            )
            for (const seat of matchedRec?.seats ?? []) {
              setExpertKnowledgeBinding(sageRoot, {
                expertId: seat.expertId,
                baseId: created.baseId,
                role: seat.role,
                enabled: true,
                origin: 'recommended',
              })
            }
          }
          return created.baseId
        },
        onServerDeleted: (serverName) => { deleteKnowledgeBaseBinding(sageRoot, serverName) },
      })

      let restarted = 0
      const providers = withProjectionReadTestAdmission(createSageAppServiceProviders({
        viewState: { status: 'ready', message: 'ready', retryable: false },
        vault: {
          status: () => 'signed-in',
          snapshot: () => ({ status: 'signed-in' as const, displayName: 'e2e-user' }),
          identitySession: () => ({ sessionRef: 'session:e2e' }),
          signOut: () => undefined,
        } as never,
        adapter: { startLogin: async () => ({ ok: false as const, code: 'unused' }) } as never,
        callerBinding: CALLER,
        framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 } as never),
        knowledgeCreate: kbCollab.knowledgeWiring.knowledgeCreate,
        knowledgeRead: kbRead.knowledgeRead,
        mcpCatalog: () => mcpStore.catalog(),
        mcpSave: (req) => mcpStore.save(req),
        mcpDelete: (id, opts) => mcpStore.remove(id, opts),
        mcpProbe: (req) => mcpStore.probe(req),
        mcpRestartHost: async () => {
          restarted += 1
          return { state: 'restarting' }
        },
        inputSelections: () => selections.read({ matterRef: 'matter-e2e-1' }),
        inputSelectionsSelect: (req) => selections.select({ matterRef: 'matter-e2e-1', kind: req.kind, ref: req.ref }),
        inputSelectionsClear: (req) => selections.clear({ matterRef: 'matter-e2e-1', kind: req.kind, ref: req.ref }),
        readout: () => {
          const kb = readKnowledgeBases(sageRoot)
          return {
            visibility: { organizationRef: null, organizationNote: 'policy-unreadable', responsiblePartyRoleRef: null, matterNote: 'projection-absent' },
            plugins: { state: 'unavailable', code: 'inventory-not-read', components: [], observation: { loaderPhase: null, runtimeGeneration: null, bootIdShort: null } },
            knowledge: kb.state === 'read'
              ? {
                state: 'read',
                bases: kb.bases,
                repoWiki: { projects: [] },
                expertKnowledgeBindings: resolveAllExpertKnowledgeBindings(sageRoot, kb.bases),
              }
              : kb,
            diagnostics: { appVersion: null, build: null, harnessVersion: null, protocolVersion: null, profileGeneration: null, manifestSha256Short: null, manifestVerified: false, dataRoot: '', lastError: null },
          }
        },
      }))

      // 1. JSON import for kb-agent-qa (stdio + cwd) & kb-nativo (streamable-http + Bearer) + SSE rejection
      const adRawJson = JSON.stringify({
        mcpServers: {
          'kb-agent-qa': {
            type: 'stdio',
            command: 'python3',
            args: [mockScriptPath],
            cwd: mockAdDir,
          },
        },
      })
      const nativoRawJson = JSON.stringify({
        mcpServers: {
          'kb-nativo': {
            type: 'streamable-http',
            url: httpServer.url,
            headers: {
              Authorization: FAKE_NATIVO_TOKEN,
            },
          },
        },
      })

      const adCodec = parseMcpServersJson(adRawJson)
      expect(adCodec).toMatchObject({ ok: true, servers: [{ serverName: 'kb-agent-qa', transport: 'stdio', cwd: mockAdDir }] })
      const nativoCodec = parseMcpServersJson(nativoRawJson)
      expect(nativoCodec).toMatchObject({ ok: true, servers: [{ serverName: 'kb-nativo', transport: 'streamable-http', url: httpServer.url }] })

      const adDraftRes = parseMcpDraftJson(adRawJson)
      expect(adDraftRes.ok).toBe(true)
      const nativoDraftRes = parseMcpDraftJson(nativoRawJson)
      expect(nativoDraftRes.ok).toBe(true)
      if (!adDraftRes.ok || !nativoDraftRes.ok) return

      expect(parseMcpDraftJson(JSON.stringify({ mcpServers: { bad: { type: 'sse', url: httpServer.url } } })))
        .toEqual({ ok: false, reason: 'mcp-transport-sse-retired' })
      expect(parseMcpServersJson(JSON.stringify({ mcpServers: { bad: { type: 'sse', url: httpServer.url } } })))
        .toEqual({ ok: false, code: 'mcp-transport-sse-retired', serverName: 'bad' })

      const adDraft = {
        ...adDraftRes.draft,
        displayName: '广告投放知识库',
        additionalWritableRoots: [mockStagingDir],
        autoCreateKnowledgeBase: true,
      }
      const nativoDraft = {
        ...nativoDraftRes.draft,
        displayName: 'NativeAgent知识库',
        autoCreateKnowledgeBase: true,
      }

      // 2. Real POST /.sage/extensions/mcp { action: 'probe' } via resolveBridgeCall -> stdio Seatbelt + local HTTP
      const adProbeReq = mcpFormV2DraftToWriteRequest('probe', adDraft)
      const adProbeRes = await postJson(providers, '/.sage/extensions/mcp', adProbeReq)
      expect(adProbeRes.status).toBe(200)
      const adProbeBody = await adProbeRes.json() as { state: string; result?: { ok: boolean; toolNames?: string[] } }
      expect(adProbeBody).toMatchObject({ state: 'probed', result: { ok: true } })
      expect(adProbeBody.result?.toolNames).toEqual([...KB_AGENT_QA_TOOLS])

      const nativoProbeReq = mcpFormV2DraftToWriteRequest('probe', nativoDraft)
      const nativoProbeRes = await postJson(providers, '/.sage/extensions/mcp', nativoProbeReq)
      expect(nativoProbeRes.status).toBe(200)
      const nativoProbeBody = await nativoProbeRes.json() as { state: string; result?: { ok: boolean; toolNames?: string[] } }
      expect(nativoProbeBody).toMatchObject({ state: 'probed', result: { ok: true } })
      expect(nativoProbeBody.result?.toolNames).toEqual([...KB_NATIVO_TOOLS])

      // Zero disk or vault side effects during probe
      expect(existsSync(join(sageRoot, LOCAL_PATCH_FILE))).toBe(false)
      expect(existsSync(mcpMetadataPath(sageRoot))).toBe(false)
      expect(existsSync(join(sageRoot, DATA_FILES.knowledgeBasesIndex))).toBe(false)
      expect(vault.size).toBe(0)

      // 3. Save both connectors with auto KB + recommended expert bindings + vault isolation
      const adSaveRes = await postJson(providers, '/.sage/extensions/mcp', mcpFormV2DraftToWriteRequest('save', adDraft))
      expect(adSaveRes.status).toBe(200)
      const adSaveJson = await adSaveRes.json() as { state: string; restartRequired: boolean; createdBaseId: string; server: { boundKnowledgeBaseId: string | null } }
      expect(adSaveJson).toMatchObject({ state: 'saved', restartRequired: true, server: { serverName: 'kb-agent-qa' } })
      expect(adSaveJson.createdBaseId).toMatch(/^kb-/u)

      const nativoSaveRes = await postJson(providers, '/.sage/extensions/mcp', mcpFormV2DraftToWriteRequest('save', nativoDraft))
      expect(nativoSaveRes.status).toBe(200)
      const nativoSaveJson = await nativoSaveRes.json() as { state: string; restartRequired: boolean; createdBaseId: string; server: { boundKnowledgeBaseId: string | null } }
      expect(nativoSaveJson).toMatchObject({ state: 'saved', restartRequired: true, server: { serverName: 'kb-nativo' } })
      expect(nativoSaveJson.createdBaseId).toMatch(/^kb-/u)

      expect(vault.get('MCP_KB_NATIVO_AUTH')).toBe(FAKE_NATIVO_TOKEN)
      const rawPatch = readFileSync(join(sageRoot, LOCAL_PATCH_FILE), 'utf8')
      const rawMeta = readFileSync(mcpMetadataPath(sageRoot), 'utf8')
      const rawBases = readFileSync(join(sageRoot, DATA_FILES.knowledgeBasesIndex), 'utf8')
      const rawBindings = readFileSync(expertKbBindingsPath(sageRoot), 'utf8')
      for (const diskText of [rawPatch, rawMeta, rawBases, rawBindings]) {
        expect(diskText).not.toContain('e2e-mock-nativo-token-0001')
      }
      expect(rawPatch).toContain('${credential:MCP_KB_NATIVO_AUTH}')
      expect(rawPatch).toContain('"expandTemplates": true')
      expect(rawPatch).toContain('/usr/bin/sandbox-exec')
      expect(rawPatch).toContain(mockStagingDir)

      // GET /.sage/extensions/mcp shows unwrapped editableConfig + boundKnowledgeBaseId while pre-restart
      const preRestartCatalog = await (await getJson(providers, '/.sage/extensions/mcp')).json() as {
        state: string
        servers: Array<{ serverName: string; state: string; boundKnowledgeBaseId: string | null; editableConfig?: Record<string, unknown> }>
      }
      expect(preRestartCatalog.state).toBe('read')
      const adPre = preRestartCatalog.servers.find((s) => s.serverName === 'kb-agent-qa')
      const nativoPre = preRestartCatalog.servers.find((s) => s.serverName === 'kb-nativo')
      expect(adPre).toMatchObject({
        state: 'saved',
        boundKnowledgeBaseId: adSaveJson.createdBaseId,
        editableConfig: {
          transport: 'stdio',
          command: 'python3',
          args: [mockScriptPath],
          cwd: mockAdDir,
          additionalWritableRoots: [mockStagingDir],
        },
      })
      expect(nativoPre).toMatchObject({
        state: 'saved',
        boundKnowledgeBaseId: nativoSaveJson.createdBaseId,
        editableConfig: {
          transport: 'streamable-http',
          url: httpServer.url,
          headerEntries: [{ name: 'Authorization', credentialRef: 'MCP_KB_NATIVO_AUTH', configured: true }],
        },
      })

      // Recommended expert bindings + GET /.sage/state projection
      expect(resolveExpertKnowledgeBases(sageRoot, 'AGT-032')).toEqual([
        expect.objectContaining({ baseId: adSaveJson.createdBaseId, configured: true, enabled: true, origin: 'recommended' }),
      ])
      expect(resolveExpertKnowledgeBases(sageRoot, 'AGT-048')).toEqual([
        expect.objectContaining({ baseId: nativoSaveJson.createdBaseId, configured: true, enabled: true, origin: 'recommended' }),
      ])
      const classifiedState = classifyDesktopState(await (await getJson(providers, '/.sage/state')).json())
      expect(classifiedState.kind).toBe('read')
      if (classifiedState.kind === 'read' && classifiedState.readoutKnowledge?.state === 'read') {
        expect(classifiedState.readoutKnowledge.bases.some((b) => b.baseId === adSaveJson.createdBaseId && b.kind === 'mcp')).toBe(true)
        expect(classifiedState.readoutKnowledge.expertKnowledgeBindings?.some((b) => b.expertId === 'AGT-032' && b.baseId === adSaveJson.createdBaseId)).toBe(true)
      }

      // 4. Restart host -> live tools flip to mounted
      const restartRes = await postJson(providers, '/.sage/extensions/mcp', { action: 'restart-host' })
      expect(restartRes.status).toBe(200)
      expect(await restartRes.json()).toEqual({ state: 'restarting' })
      expect(restarted).toBe(1)

      liveToolsServers = [
        { serverName: 'kb-agent-qa', tools: KB_AGENT_QA_TOOLS.map((t) => `mcp__kb-agent-qa__${t}`) },
        { serverName: 'kb-nativo', tools: KB_NATIVO_TOOLS.map((t) => `mcp__kb-nativo__${t}`) },
      ]

      const postRestartCatalog = await (await getJson(providers, '/.sage/extensions/mcp')).json() as {
        state: string
        servers: Array<{ serverName: string; state: string; tools: string[] }>
      }
      expect(postRestartCatalog.servers.find((s) => s.serverName === 'kb-agent-qa')).toMatchObject({
        state: 'mounted',
        tools: KB_AGENT_QA_TOOLS.map((t) => `mcp__kb-agent-qa__${t}`),
      })
      expect(postRestartCatalog.servers.find((s) => s.serverName === 'kb-nativo')).toMatchObject({
        state: 'mounted',
        tools: KB_NATIVO_TOOLS.map((t) => `mcp__kb-nativo__${t}`),
      })

      // 5. Multi-turn routing + persistent knowledge selections + unavailable fallback + isolation line
      const extraLocalKb = createKnowledgeBase(sageRoot, { name: '团队投放补充手册', scope: 'user', workspaceRefs: [] })
      expect(extraLocalKb.state).toBe('saved')
      if (extraLocalKb.state !== 'saved') return
      const selRouteRes = await postJson(providers, '/.sage/session/selections', {
        action: 'select',
        kind: 'knowledge',
        ref: extraLocalKb.baseId,
      })
      expect(selRouteRes.status).toBe(200)
      expect(await selRouteRes.json()).toMatchObject({
        state: 'selected',
        selectedKnowledgeBaseIds: [extraLocalKb.baseId],
      })

      const channel = createSessionChannel(callBridge, {
        bindingsFile: join(sageRoot, DATA_FILES.sessionsBindings),
        now: () => '2026-12-01T14:05:00.000Z',
        nextId: () => 'id-e2e',
        contextBindings,
      })
      const liveMcpTools = await readLiveMcpToolsSnapshot(callBridge)
      expect(liveMcpTools.state).toBe('read')

      const t1 = resolveEffectiveContext(paths, '[@preset:agt-032] 排查 ACoS 异常', {
        deferPersist: true,
        matterRef: 'matter-e2e-1',
        liveMcpTools,
      })
      await channel.send({ matterRef: 'matter-e2e-1', workspaceRoot, text: t1.enrichedText })
      selections.consume('matter-e2e-1')
      expect(selections.selectedKnowledgeBasesOf('matter-e2e-1')).toEqual([extraLocalKb.baseId])

      const t2 = resolveEffectiveContext(paths, '继续核对主词历史卡片', {
        deferPersist: true,
        matterRef: 'matter-e2e-1',
        liveMcpTools,
      })
      await channel.send({ matterRef: 'matter-e2e-1', workspaceRoot, text: t2.enrichedText })

      const t3 = resolveEffectiveContext(paths, '给出最终优化动作', {
        deferPersist: true,
        matterRef: 'matter-e2e-1',
        liveMcpTools,
      })
      await channel.send({ matterRef: 'matter-e2e-1', workspaceRoot, text: t3.enrichedText })

      expect(getSessionContextBinding(sageRoot, 'matter-e2e-1')?.activePresetId).toBe('agt-032')
      for (const turn of [t1, t2, t3]) {
        expect(turn.sources).toContain(`mcp-kb:${adSaveJson.createdBaseId}(mounted)`)
        expect(turn.enrichedText).toContain('<mcp_knowledge_protocol base="广告投放知识库" server="mcp__kb_agent_qa__" state="mounted">')
        expect(turn.enrichedText).toContain(UNBOUND_MCP_ISOLATION_LINE)
      }
      expect(stripInjectedUserContext(t2.enrichedText).displayUserText).toBe('继续核对主词历史卡片')
      expect(stripInjectedUserContext(t3.enrichedText).displayUserText).toBe('给出最终优化动作')

      // AGT-048 mounted -> injects kb_search & kb_feedback; unmounted -> unavailable fallback
      const nativoMounted = resolveEffectiveContext(paths, '[@preset:agt-048] 查询协作规范', {
        deferPersist: true,
        matterRef: 'matter-e2e-nativo',
        liveMcpTools,
      })
      await channel.send({ matterRef: 'matter-e2e-nativo', workspaceRoot, text: nativoMounted.enrichedText })
      expect(nativoMounted.sources).toContain(`mcp-kb:${nativoSaveJson.createdBaseId}(mounted)`)
      expect(nativoMounted.enrichedText).toContain('kb_search')
      expect(nativoMounted.enrichedText).toContain('kb_feedback')

      liveToolsServers = liveToolsServers.filter((s) => s.serverName !== 'kb-nativo')
      const liveAfterNativoDrop = await readLiveMcpToolsSnapshot(callBridge)
      const nativoUnavailable = resolveEffectiveContext(paths, '继续查项目规范', {
        deferPersist: true,
        matterRef: 'matter-e2e-nativo',
        liveMcpTools: liveAfterNativoDrop,
      })
      expect(nativoUnavailable.sources).toContain(`mcp-kb:${nativoSaveJson.createdBaseId}(unavailable)`)
      expect(nativoUnavailable.enrichedText).toContain('state="unavailable"')
      expect(nativoUnavailable.enrichedText).toContain('项目知识库暂不可用')
      expect(nativoUnavailable.enrichedText).toContain(UNBOUND_MCP_ISOLATION_LINE)

      // 6. Tiered MCP approval grants + hard refusal of persistent write grants
      let allowFeedbackSetting = false
      let tick = 0
      const grantsFile = join(sageRoot, 'approvals', 'grants.e2e.v1')
      const grants = createApprovalGrantStore({
        file: grantsFile,
        now: () => `2026-12-01T14:10:${String(tick++).padStart(2, '0')}.000Z`,
        nextId: () => `e2e-${tick}`,
        randomKey: () => randomBytes(32),
        allowFeedbackWithReadonly: () => allowFeedbackSetting,
      })
      const answerMock = vi.fn(async () => ({ state: 'recorded' }))
      const deliverMock = vi.fn()
      const hooks = createApprovalGrantHooks({
        grants,
        workspaceRootOf: () => workspaceRoot,
        answer: answerMock,
        deliver: deliverMock,
      })

      const roGrant = grants.register({
        scope: 'connector',
        ref: 'kb-agent-qa',
        toolClass: 'readonly',
        allowedOnce: false,
        expiresAt: null,
        sourceRequestId: 'appr-e2e-ro',
      })
      expect(roGrant).not.toBeNull()

      hooks.onApprovalPending({ matterRef: 'matter-e2e-1', requestId: 'req-ro-1', toolName: 'mcp__kb-agent-qa__kb_search', reason: null })
      hooks.onApprovalPending({ matterRef: 'matter-e2e-1', requestId: 'req-ro-2', toolName: 'mcp__kb-agent-qa__kb_stats', reason: null })
      expect(answerMock).toHaveBeenCalledTimes(2)
      expect(deliverMock).not.toHaveBeenCalled()

      hooks.onApprovalPending({
        matterRef: 'matter-e2e-1',
        requestId: 'req-write-1',
        toolName: 'mcp__kb-agent-qa__kb_ingest_propose',
        reason: 'write staging',
      })
      expect(answerMock).toHaveBeenCalledTimes(2)
      expect(deliverMock).toHaveBeenCalledTimes(1)

      // kb-nativo readonly grant excludes kb_feedback until toggle or explicit feedback grant
      grants.register({
        scope: 'connector',
        ref: 'kb-nativo',
        toolClass: 'readonly',
        allowedOnce: false,
        expiresAt: null,
        sourceRequestId: 'appr-e2e-nat-ro',
      })
      expect(grants.covers({ matterRef: 'm-nat', workspaceRoot, toolName: 'mcp__kb-nativo__kb_search' })).not.toBeNull()
      expect(grants.covers({ matterRef: 'm-nat', workspaceRoot, toolName: 'mcp__kb-nativo__kb_feedback' })).toBeNull()

      allowFeedbackSetting = true
      expect(grants.covers({ matterRef: 'm-nat', workspaceRoot, toolName: 'mcp__kb-nativo__kb_feedback' })).not.toBeNull()

      allowFeedbackSetting = false
      const fbGrant = grants.register({
        scope: 'connector',
        ref: 'kb-nativo',
        toolClass: 'feedback',
        allowedOnce: false,
        expiresAt: null,
        sourceRequestId: 'appr-e2e-nat-fb',
      })
      expect(fbGrant).not.toBeNull()
      expect(grants.covers({ matterRef: 'm-nat', workspaceRoot, toolName: 'mcp__kb-nativo__kb_feedback' })?.grantId).toBe(fbGrant?.grantId)

      // Hard refusal of standing connector write grant across store, hooks & route validation
      expect(grants.register({
        scope: 'connector',
        ref: 'kb-agent-qa',
        toolClass: 'write',
        allowedOnce: false,
        expiresAt: null,
        sourceRequestId: 'appr-e2e-write-deny',
      })).toBeNull()
      const beforeHookCount = grants.list()?.length ?? 0
      hooks.onApprovalGrantScopes({
        scopes: [{ scope: 'connector', ref: 'kb-agent-qa', toolClass: 'write', allowedOnce: false, expiresAt: null }],
        matterRef: 'matter-e2e-1',
        requestId: 'req-forged-write',
        toolName: 'mcp__kb-agent-qa__kb_ingest_propose',
      })
      expect(grants.list()?.length).toBe(beforeHookCount)
      expect(parseApprovalGrantScopes([{ scope: 'workspace', ref: workspaceRoot, toolClass: 'readonly', allowedOnce: false, expiresAt: null }])).toBeUndefined()
    } finally {
      await httpServer.close()
    }
  }, 20_000)
})
