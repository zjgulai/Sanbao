import { mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createMcpStore } from '../src/main/extensions/mcp.js'
import {
  expertKbBindingsPath,
  loadStaticExpertKbRecommendations,
  resolveAllExpertKnowledgeBindings,
  resolveExpertKnowledgeBases,
  setExpertKnowledgeBinding,
} from '../src/main/knowledge/expert-kb-bindings.js'
import {
  appendKnowledgeEntry,
  createKnowledgeBase,
  createMcpKnowledgeBase,
  deleteKnowledgeBaseBinding,
  readKnowledgeBases,
  writeKnowledgeBases,
} from '../src/main/knowledge/knowledge-store.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { createKnowledgeReadWiring } from '../src/main/matter/acceptance-wiring.js'
import { classifyDesktopState } from '../src/product/app/desktop/client/client.js'
import { resolveSagePaths } from '../src/profile/paths.js'
import { withProjectionReadTestAdmission } from './support/projection-read-test-runner.js'

const caller = { correlation: 'kb-mcp-bindings:one' } as const
const tempDirs: string[] = []

function freshRoot(): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'sage-mkb06-')))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function buildService(root: string, options: {
  readonly busyTurn?: () => boolean
  readonly onRestart?: () => void
} = {}) {
  const paths = resolveSagePaths({ home: join(dirname(root), `home-${basename(root)}`), platform: 'darwin', root })
  const kbCollab = createKnowledgeAndCollaborationWiring(paths)
  const kbRead = createKnowledgeReadWiring(paths)
  const normalizeKey = (s: string) => s.trim().toLowerCase().replace(/-/g, '_')
  const mcpStore = createMcpStore({
    sageRoot: root,
    homeDir: paths.home,
    paths,
    callBridge: async (endpoint, payload) => {
      if (endpoint === 'mcp/tools') return { ok: true, result: { servers: [] } }
      if (endpoint === 'credentials/set') return { ok: true, result: { saved: true } }
      if (endpoint === 'credentials/unset') return { ok: true, result: { removed: true } }
      if (endpoint === 'mcp/probe') {
        const arg = payload[0] as { config?: { serverName?: string } }
        return {
          ok: true,
          result: {
            ok: true,
            serverInfo: { name: arg?.config?.serverName ?? 'mock', version: '1.0.0' },
            toolNames: ['kb_search', 'kb_stats'],
            truncated: false,
            durationMs: 12,
          },
        }
      }
      return { ok: false, code: 'bridge-endpoint-unsupported' }
    },
    remintLocalPatch: async (input) => (input.writePatch() ? { kind: 'applied', generation: null } : { kind: 'refused', code: 'write-fail' }),
    findBoundKnowledgeBaseId: (serverName) => {
      const read = readKnowledgeBases(root)
      if (read.state !== 'read') return null
      const wanted = normalizeKey(serverName)
      return read.bases.find((b) =>
        b.kind === 'mcp' && b.mcpBinding?.connectorRemoved !== true && normalizeKey(b.mcpBinding!.mcpServerName) === wanted)?.baseId ?? null
    },
    onAutoCreateKnowledgeBase: (serverName, autoKb) => {
      const created = createMcpKnowledgeBase(root, {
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
          setExpertKnowledgeBinding(root, {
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
    onServerDeleted: (serverName) => {
      deleteKnowledgeBaseBinding(root, serverName)
    },
  })

  return withProjectionReadTestAdmission(createSageAppServiceProviders({
    viewState: { status: 'ready', message: 'ready', retryable: false },
    vault: {
      status: () => 'signed-in',
      snapshot: () => ({ status: 'signed-in' as const, displayName: 'test' }),
      identitySession: () => ({ sessionRef: 'session:test' }),
      signOut: () => undefined,
    } as never,
    adapter: { startLogin: async () => ({ ok: false as const, code: 'unused' }) } as never,
    callerBinding: caller,
    framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 } as never),
    knowledgeCreate: kbCollab.knowledgeWiring.knowledgeCreate,
    knowledgeRead: kbRead.knowledgeRead,
    mcpCatalog: () => mcpStore.catalog(),
    mcpSave: (req) => mcpStore.save(req),
    mcpDelete: (id, opts) => mcpStore.remove(id, opts),
    mcpProbe: (req) => mcpStore.probe(req),
    mcpRestartHost: async ({ force }) => {
      if (!force && options.busyTurn?.() === true) {
        return { state: 'refused', code: 'session-busy-confirm-required' }
      }
      options.onRestart?.()
      return { state: 'restarting' }
    },
    readout: () => {
      const kb = readKnowledgeBases(root)
      return {
        visibility: { organizationRef: null, organizationNote: 'policy-unreadable', responsiblePartyRoleRef: null, matterNote: 'projection-absent' },
        plugins: { state: 'unavailable', code: 'inventory-not-read', components: [], observation: { loaderPhase: null, runtimeGeneration: null, bootIdShort: null } },
        knowledge: kb.state === 'read'
          ? {
            state: 'read',
            bases: kb.bases,
            repoWiki: { projects: [] },
            expertKnowledgeBindings: resolveAllExpertKnowledgeBindings(root, kb.bases),
          }
          : kb,
        diagnostics: { appVersion: null, build: null, harnessVersion: null, protocolVersion: null, profileGeneration: null, manifestSha256Short: null, manifestVerified: false, dataRoot: '', lastError: null },
      }
    },
  }) as ReturnType<typeof createUnavailableFirstService>)
}

async function postJson(providers: ReturnType<typeof createUnavailableFirstService>, path: string, body: unknown) {
  return handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { callerBinding: caller, providers },
  )
}

describe('MKB-06: Dual-kind knowledge-store, expert-kb-bindings & L2 routes', () => {
  it('preserves legacy local bases untouched while refusing notebook writes to mcp bases', async () => {
    const root = freshRoot()
    writeKnowledgeBases(root, [{
      baseId: 'kb-legacy',
      name: '旧本地手册',
      scope: 'user',
      workspaceRefs: [],
      documentCount: 0,
      updatedAt: '2026-10-24T00:00:00.000Z',
    }])
    expect(appendKnowledgeEntry(root, { baseId: 'kb-legacy', title: '条1', content: '本地正文' }).state).toBe('saved')

    const providers = buildService(root)
    const createResp = await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'mcp-base-create',
      name: '广告投放知识库',
      mcpServerName: 'kb_agent_qa',
      recommendedPresetRef: 'kb-agent-qa',
    })
    expect(createResp.status).toBe(200)
    const created = await createResp.json() as { state: string; baseId: string }
    expect(created.state).toBe('saved')

    // Local notebook entries cannot be appended to external MCP bases
    expect(appendKnowledgeEntry(root, { baseId: created.baseId, title: 'x', content: 'y' }))
      .toEqual({ state: 'unavailable', reason: 'knowledge-store-unavailable' })

    const readAfter = readKnowledgeBases(root)
    expect(readAfter.state).toBe('read')
    if (readAfter.state !== 'read') return
    expect(readAfter.bases.find((b) => b.baseId === 'kb-legacy')?.documentCount).toBe(1)
    expect(readAfter.bases.find((b) => b.baseId === created.baseId)).toMatchObject({
      kind: 'mcp',
      name: '广告投放知识库',
      mcpBinding: { mcpServerName: 'kb_agent_qa', recommendedPresetRef: 'kb-agent-qa' },
    })

    const detailResp = await handleSageServiceRequest(
      new Request(`dsh-app://app/.sage/knowledge/detail?baseId=${encodeURIComponent(created.baseId)}`, { method: 'GET' }),
      { callerBinding: caller, providers },
    )
    expect(detailResp.status).toBe(200)
    expect(await detailResp.json()).toMatchObject({
      state: 'read',
      base: { baseId: created.baseId, kind: 'mcp', mcpBinding: { mcpServerName: 'kb_agent_qa' } },
      entries: [],
    })

    const updateResp = await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'mcp-base-update',
      baseId: created.baseId,
      name: '广告投放知识库 v2',
    })
    expect((await updateResp.json() as { state: string }).state).toBe('saved')
  })

  it('merges static recommendations with local 0600 expert-bindings.json overrides and state readout', async () => {
    const root = freshRoot()
    const providers = buildService(root)

    // Before kb_agent_qa exists, AGT-032 sees unconfigured recommendation
    const initial = resolveExpertKnowledgeBases(root, 'AGT-032')
    expect(initial).toEqual([expect.objectContaining({
      expertId: 'AGT-032',
      baseId: null,
      serverName: 'kb-agent-qa',
      configured: false,
      enabled: false,
      origin: 'recommended',
    })])

    // Create MCP base + local base
    const mcpCreated = createMcpKnowledgeBase(root, {
      name: '广告投放知识库',
      mcpServerName: 'kb_agent_qa',
      recommendedPresetRef: 'kb-agent-qa',
    })
    expect(mcpCreated.state).toBe('saved')
    const mcpBaseId = (mcpCreated as { baseId: string }).baseId
    const localCreated = createKnowledgeBase(root, { name: '私人资料', scope: 'user', workspaceRefs: [] })
    const localBaseId = (localCreated as { baseId: string }).baseId

    const afterCreate = resolveExpertKnowledgeBases(root, 'AGT-032')
    expect(afterCreate).toEqual([expect.objectContaining({
      expertId: 'AGT-032',
      baseId: mcpBaseId,
      serverName: 'kb_agent_qa',
      configured: true,
      enabled: true,
      origin: 'recommended',
    })])

    // Disable recommendation and add user binding via POST /.sage/knowledge/bases
    await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'expert-binding-set',
      expertId: 'AGT-032',
      baseId: mcpBaseId,
      role: 'primary',
      enabled: false,
      origin: 'recommended',
    })
    await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'expert-binding-set',
      expertId: 'AGT-032',
      baseId: localBaseId,
      role: 'secondary',
      enabled: true,
      origin: 'user',
    })

    expect(statSync(expertKbBindingsPath(root)).mode & 0o777).toBe(0o600)
    const overridden = resolveExpertKnowledgeBases(root, 'AGT-032')
    expect(overridden.find((item) => item.baseId === mcpBaseId)?.enabled).toBe(false)
    expect(overridden.find((item) => item.baseId === localBaseId)).toMatchObject({
      baseId: localBaseId,
      serverName: null,
      origin: 'user',
      configured: true,
      enabled: true,
    })

    // Verify GET /.sage/state + classifyDesktopState retains kind === 'mcp' & expertKnowledgeBindings
    const stateResp = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/state', { method: 'GET' }),
      { callerBinding: caller, providers },
    )
    const classified = classifyDesktopState(await stateResp.json())
    expect(classified.kind).toBe('read')
    if (classified.kind !== 'read') return
    expect(classified.readoutKnowledge?.state).toBe('read')
    if (classified.readoutKnowledge?.state !== 'read') return
    expect(classified.readoutKnowledge.bases.find((b) => b.baseId === mcpBaseId)?.kind).toBe('mcp')
    expect(classified.readoutKnowledge.expertKnowledgeBindings?.some((b) => b.expertId === 'AGT-032' && b.baseId === localBaseId)).toBe(true)

    // Remove user binding cleanly
    await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'expert-binding-remove',
      expertId: 'AGT-032',
      baseId: localBaseId,
    })
    expect(resolveExpertKnowledgeBases(root, 'AGT-032').some((item) => item.baseId === localBaseId)).toBe(false)
  })

  it('serves POST /.sage/extensions/mcp save/probe/restart-host/delete end-to-end with auto KB linking & busy guard', async () => {
    const root = freshRoot()
    let busy = true
    const onRestart = vi.fn()
    const providers = buildService(root, { busyTurn: () => busy, onRestart })

    // 1. probe without saving
    const probeResp = await postJson(providers, '/.sage/extensions/mcp', {
      action: 'probe',
      serverName: 'kb-nativo',
      transport: 'streamable-http',
      url: 'https://agent.sagegogo.com/kb/mcp/',
      headers: { Authorization: 'Bearer sk-route-probe-123456' },
    })
    expect(probeResp.status).toBe(200)
    expect(await probeResp.json()).toMatchObject({
      state: 'probed',
      result: { ok: true, toolNames: ['kb_search', 'kb_stats'] },
    })

    // 2. save + autoCreateKnowledgeBase + bindRecommendedExperts
    const saveResp = await postJson(providers, '/.sage/extensions/mcp', {
      action: 'save',
      serverName: 'kb-nativo',
      displayName: 'NativeAgent知识库',
      transport: 'streamable-http',
      url: 'https://agent.sagegogo.com/kb/mcp/',
      headers: { Authorization: 'Bearer sk-route-save-123456' },
      autoCreateKnowledgeBase: {
        name: 'NativeAgent知识库',
        recommendedPresetRef: 'kb-nativo',
        bindRecommendedExperts: true,
      },
    })
    const saveJson = await saveResp.json() as { state: string; restartRequired: boolean; createdBaseId: string; server: { boundKnowledgeBaseId: string | null } }
    expect(saveJson).toMatchObject({
      state: 'saved',
      restartRequired: true,
      server: {
        serverName: 'kb-nativo',
        displayName: 'NativeAgent知识库',
        boundKnowledgeBaseId: saveJson.createdBaseId,
      },
    })
    expect(saveJson.createdBaseId).toMatch(/^kb-/u)
    expect(resolveExpertKnowledgeBases(root, 'AGT-048')).toEqual([expect.objectContaining({
      baseId: saveJson.createdBaseId,
      configured: true,
      enabled: true,
    })])

    // 3. restart-host blocked while session busy unless forced
    const busyResp = await postJson(providers, '/.sage/extensions/mcp', { action: 'restart-host', force: false })
    expect(await busyResp.json()).toEqual({ state: 'refused', code: 'session-busy-confirm-required' })
    expect(onRestart).not.toHaveBeenCalled()

    const forcedResp = await postJson(providers, '/.sage/extensions/mcp', { action: 'restart-host', force: true })
    expect(await forcedResp.json()).toEqual({ state: 'restarting' })
    expect(onRestart).toHaveBeenCalledTimes(1)

    busy = false
    const idleResp = await postJson(providers, '/.sage/extensions/mcp', { action: 'restart-host' })
    expect(await idleResp.json()).toEqual({ state: 'restarting' })
    expect(onRestart).toHaveBeenCalledTimes(2)

    // 4. delete marks bound MCP knowledge base connectorRemoved: true
    const delResp = await postJson(providers, '/.sage/extensions/mcp', {
      action: 'delete',
      id: 'mcp-client-kb-nativo',
      clearCredentials: true,
    })
    expect(await delResp.json()).toEqual({ state: 'deleted', id: 'mcp-client-kb-nativo' })
    const basesAfter = readKnowledgeBases(root)
    expect(basesAfter.state).toBe('read')
    if (basesAfter.state === 'read') {
      expect(basesAfter.bases.find((b) => b.baseId === saveJson.createdBaseId)?.mcpBinding?.connectorRemoved).toBe(true)
    }
  })

  it('routes ownershipScope and ExternalSourceRange through the closed knowledge write grammar', async () => {
    const root = freshRoot()
    const providers = buildService(root)
    const connectionId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const createResp = await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'mcp-base-create',
      name: '范围正交库',
      mcpServerName: 'amazon-seller-a',
      ownershipScope: 'business_scenario',
      sourceRange: {
        connectionId,
        rangeMode: 'scoped_containers',
        containerRefs: [{ externalId: 'doc-1', label: '政策文档', isDynamicContainer: true }],
        validationState: 'verified',
      },
    })
    expect(createResp.status).toBe(200)
    const created = await createResp.json() as { state: string; baseId: string }
    expect(created.state).toBe('saved')

    const afterCreate = readKnowledgeBases(root)
    expect(afterCreate.state).toBe('read')
    if (afterCreate.state !== 'read') return
    expect(afterCreate.bases.find((b) => b.baseId === created.baseId)?.mcpBinding).toMatchObject({
      ownershipScope: 'business_scenario',
      sourceRange: { connectionId, rangeMode: 'scoped_containers', validationState: 'verified' },
    })

    const updateResp = await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'mcp-base-update',
      baseId: created.baseId,
      ownershipScope: 'company',
    })
    expect((await updateResp.json() as { state: string }).state).toBe('saved')
    const afterUpdate = readKnowledgeBases(root)
    expect(afterUpdate.state).toBe('read')
    if (afterUpdate.state !== 'read') return
    expect(afterUpdate.bases.find((b) => b.baseId === created.baseId)?.mcpBinding).toMatchObject({
      ownershipScope: 'company',
      sourceRange: { connectionId, rangeMode: 'scoped_containers' },
    })

    const badResp = await postJson(providers, '/.sage/knowledge/bases', {
      kind: 'mcp-base-update',
      baseId: created.baseId,
      sourceRange: {
        connectionId: 'not-a-uuid',
        rangeMode: 'entire_connection',
        containerRefs: [],
        validationState: 'verified',
      },
    })
    expect(badResp.status).toBe(400)
  })
})
