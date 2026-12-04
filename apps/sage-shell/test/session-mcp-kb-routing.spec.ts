import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { resolveEffectiveContext } from '../src/main/commerce/commerce-session-bridge.js'
import { setExpertKnowledgeBinding } from '../src/main/knowledge/expert-kb-bindings.js'
import {
  appendKnowledgeEntry,
  createKnowledgeBase,
  createMcpKnowledgeBase,
} from '../src/main/knowledge/knowledge-store.js'
import { readLiveMcpToolsSnapshot } from '../src/main/knowledge/session-kb-context.js'
import {
  createSessionContextBindingsStore,
  getSessionContextBinding,
  readSessionContextBindings,
  sessionContextBindingsPath,
} from '../src/main/session/context-bindings-store.js'
import { createInputSelections } from '../src/main/session/input-selections.js'
import { createSessionChannel } from '../src/main/session/session-channel.js'
import { DATA_FILES } from '../src/persistence/data-files.js'
import { stripInjectedUserContext } from '../src/product/app/desktop/session/session-message-items.js'
import { UNBOUND_MCP_ISOLATION_LINE } from '../src/product/experts/expert-kb-protocol.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function makePaths() {
  const root = mkdtempSync(join(tmpdir(), 'sage-mkb08-root-'))
  chmodSync(root, 0o700)
  const home = join(dirname(root), `home-${basename(root)}`)
  const ws = join(dirname(root), `ws-${basename(root)}`)
  dirs.push(root, home, ws)
  const paths = resolveSagePaths({ home, platform: 'darwin', root })
  ensureSageDirectoriesSync(paths)
  return { paths, root, ws }
}

describe('MKB-08: context-bindings-store, persistent selections & multi-turn NA-04 KB injection', () => {
  it('persists 0600 context bindings at DATA_FILES.sessionsContextBindings without touching sessions/bindings.json', () => {
    const { root } = makePaths()
    const legacyBindings = join(root, DATA_FILES.sessionsBindings)
    mkdirSync(dirname(legacyBindings), { recursive: true })
    writeFileSync(legacyBindings, JSON.stringify({ 'm-1': 'sess-keep' }), { mode: 0o600 })

    const store = createSessionContextBindingsStore({ root, now: () => '2026-12-01T12:00:00.000Z' })
    expect(sessionContextBindingsPath(root)).toBe(join(root, DATA_FILES.sessionsContextBindings))

    expect(store.setActivePreset('m-1', 'agt-032').state).toBe('saved')
    expect(store.selectKnowledgeBase('m-1', 'kb-1').state).toBe('saved')
    expect(store.selectKnowledgeBase('m-1', 'kb-2').state).toBe('saved')
    expect(store.selectKnowledgeBase('m-1', 'kb-3').state).toBe('saved')
    expect(store.selectKnowledgeBase('m-1', 'kb-4').state).toBe('saved')
    expect(store.selectKnowledgeBase('m-1', 'kb-5')).toEqual({ state: 'refused', code: 'selection-limit-reached' })
    expect(store.deselectKnowledgeBase('m-1', 'kb-2', { excludeDefault: true }).state).toBe('saved')

    const entry = getSessionContextBinding(root, 'm-1')
    expect(entry).toEqual({
      activePresetId: 'agt-032',
      selectedBaseIds: ['kb-1', 'kb-3', 'kb-4'],
      excludedBaseIds: ['kb-2'],
      updatedAt: '2026-12-01T12:00:00.000Z',
    })
    expect(statSync(sessionContextBindingsPath(root)).mode & 0o777).toBe(0o600)
    expect(readFileSync(legacyBindings, 'utf8')).toBe(JSON.stringify({ 'm-1': 'sess-keep' }))

    // Symlink/corrupt fails closed
    const badRoot = makePaths().root
    mkdirSync(dirname(sessionContextBindingsPath(badRoot)), { recursive: true })
    writeFileSync(join(badRoot, 'target.json'), '{}')
    symlinkSync(join(badRoot, 'target.json'), sessionContextBindingsPath(badRoot))
    expect(readSessionContextBindings(badRoot)).toEqual({ state: 'unavailable', code: 'session-context-bindings-unreadable' })
  })

  it('keeps knowledge selections persistent across consume() while consuming skill/plugin prefixes', async () => {
    const { root } = makePaths()
    const contextBindings = createSessionContextBindingsStore({ root, now: () => '2026-12-01T12:00:00.000Z' })
    contextBindings.setActivePreset('m-1', 'agt-032')

    const kbCreated = createMcpKnowledgeBase(root, {
      name: '广告投放知识库',
      mcpServerName: 'kb-agent-qa',
      scope: 'user',
      workspaceRefs: [],
      recommendedPresetRef: 'kb-agent-qa',
    })
    expect(kbCreated.state).toBe('saved')
    if (kbCreated.state !== 'saved') return
    const extraKb = createKnowledgeBase(root, { kind: 'base-create', name: '投放复盘笔记', scope: 'user', workspaceRefs: [] })
    expect(extraKb.state).toBe('saved')
    if (extraKb.state !== 'saved') return

    const selections = createInputSelections({
      callBridge: async () => ({
        ok: true,
        result: {
          skills: [{ name: 'ad-audit', description: 'audit', source: 'user', provider: 'fs', userInvocable: true, modelInvocable: true }],
          complete: true,
        },
      }),
      now: () => '2026-12-01T12:00:00.000Z',
      plugins: () => ({ state: 'read', rows: [] }),
      contextBindings,
      knowledgeBases: () => ({ state: 'read', baseIds: [kbCreated.baseId, extraKb.baseId] }),
      isExpertDefaultKnowledgeBase: (_mRef, baseId) => baseId === kbCreated.baseId,
    })

    await selections.read({ matterRef: 'm-1' })
    expect(selections.select({ matterRef: 'm-1', kind: 'skill', ref: 'ad-audit' }).state).toBe('selected')
    const kbSel = selections.select({ matterRef: 'm-1', kind: 'knowledge', ref: extraKb.baseId })
    expect(kbSel).toEqual({
      state: 'selected',
      selected: [{ kind: 'skill', ref: 'ad-audit' }],
      selectedKnowledgeBaseIds: [extraKb.baseId],
      excludedKnowledgeBaseIds: [],
    })
    expect(selections.carryPrefix('m-1')).toBe('[/skill:ad-audit] ')

    selections.consume('m-1')
    expect(selections.carryPrefix('m-1')).toBe('')
    expect(selections.selectedOf('m-1')).toEqual([])
    expect(selections.selectedKnowledgeBasesOf('m-1')).toEqual([extraKb.baseId])
    const afterConsume = await selections.read({ matterRef: 'm-1' })
    expect(afterConsume.selected).toEqual([])
    expect(afterConsume.selectedKnowledgeBaseIds).toEqual([extraKb.baseId])

    // Clearing an expert default base puts it in excludedBaseIds
    expect(selections.clear({ matterRef: 'm-1', kind: 'knowledge', ref: kbCreated.baseId }).state).toBe('cleared')
    expect(contextBindings.get('m-1')?.excludedBaseIds).toEqual([kbCreated.baseId])

    // Route skeleton accepts kind: 'knowledge'
    const providers = createUnavailableFirstService(null, {
      inputSelectionsSelect: (req) => ({ state: 'selected', selected: [], selectedKnowledgeBaseIds: [req.ref] }),
      inputSelectionsClear: () => ({ state: 'cleared', selected: [], selectedKnowledgeBaseIds: [] }),
    })
    const res = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/selections', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'select', kind: 'knowledge', ref: extraKb.baseId }),
      }),
      { callerBinding: { correlation: 'c-mkb08' }, providers } as never,
    )
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ state: 'selected', selected: [], selectedKnowledgeBaseIds: [extraKb.baseId] })
  })

  it('retains expert-bound KB protocol across 3 turns without repeating [@preset] and self-heals from snapshot header', async () => {
    const { paths, root, ws } = makePaths()
    const adKb = createMcpKnowledgeBase(root, {
      name: '广告投放知识库',
      mcpServerName: 'kb-agent-qa',
      scope: 'user',
      workspaceRefs: [],
      recommendedPresetRef: 'kb-agent-qa',
    })
    expect(adKb.state).toBe('saved')
    if (adKb.state !== 'saved') return
    setExpertKnowledgeBinding(root, {
      expertId: 'AGT-032',
      baseId: adKb.baseId,
      role: 'primary',
      enabled: true,
      origin: 'recommended',
    })

    const contextBindings = createSessionContextBindingsStore({ root, now: () => '2026-12-01T12:00:00.000Z' })
    const sentPrompts: string[] = []
    let snapshotPreset: string | null = null
    const callBridge = async (endpoint: string, payload: readonly unknown[] = []) => {
      if (endpoint === 'session/create') return { ok: true, result: { sessionId: 'sess-ad-1' } }
      if (endpoint === 'session/prompt') {
        const rec = payload[0] as { text?: string }
        sentPrompts.push(rec.text ?? '')
        return { ok: true, result: { accepted: true } }
      }
      if (endpoint === 'mcp/tools') {
        return {
          ok: true,
          result: {
            servers: [{
              serverName: 'kb_agent_qa',
              tools: ['mcp__kb_agent_qa__kb_search', 'mcp__kb_agent_qa__kb_get_card', 'mcp__kb_agent_qa__kb_conflicts', 'mcp__kb_agent_qa__kb_ingest_propose'],
            }],
          },
        }
      }
      if (endpoint === 'session/projections') return { ok: false, code: 'queue-snapshot-absent' }
      return { ok: true, result: {} }
    }

    const channel = createSessionChannel(callBridge, {
      bindingsFile: join(root, DATA_FILES.sessionsBindings),
      now: () => '2026-12-01T12:00:00.000Z',
      nextId: () => `id-${String(sentPrompts.length + 1)}`,
      streamCall: async (endpoint, _payload, onFrame) => {
        if (endpoint === 'session/follow' && snapshotPreset !== null) {
          onFrame({ type: 'snapshot', header: { agentPreset: snapshotPreset }, cursor: 1, records: [], hasMore: false, projections: {} })
        }
        return { ok: true, result: { frames: 1 } }
      },
      contextBindings,
    })

    const liveMcpTools = await readLiveMcpToolsSnapshot(callBridge)
    expect(liveMcpTools.state).toBe('read')

    // Turn 1: explicit [@preset:agt-032]
    const t1 = resolveEffectiveContext(paths, '[@preset:agt-032] 请帮我排查 Q4 转化归因', {
      deferPersist: true,
      matterRef: 'matter-ad',
      liveMcpTools,
    })
    await channel.send({ matterRef: 'matter-ad', workspaceRoot: ws, text: t1.enrichedText })

    // Turn 2 & Turn 3: plain user prompts with ZERO [@preset:...]
    const t2 = resolveEffectiveContext(paths, '继续拆解口径冲突项', {
      deferPersist: true,
      matterRef: 'matter-ad',
      liveMcpTools,
    })
    await channel.send({ matterRef: 'matter-ad', workspaceRoot: ws, text: t2.enrichedText })

    const t3 = resolveEffectiveContext(paths, '再给出最终执行结论', {
      deferPersist: true,
      matterRef: 'matter-ad',
      liveMcpTools,
    })
    await channel.send({ matterRef: 'matter-ad', workspaceRoot: ws, text: t3.enrichedText })

    for (const [idx, res] of [t1, t2, t3].entries()) {
      expect(res.sources, `turn ${idx + 1} expert`).toContain('expert:agt-032')
      expect(res.sources, `turn ${idx + 1} mcp-kb`).toContain(`mcp-kb:${adKb.baseId}(mounted)`)
      expect(res.enrichedText).toContain('<mcp_knowledge_protocol base="广告投放知识库" server="mcp__kb_agent_qa__" state="mounted">')
      expect(res.enrichedText).toContain('kb_conflicts')
      const blockMatch = res.enrichedText.match(/<mcp_knowledge_protocol[\s\S]*?<\/mcp_knowledge_protocol>/u)
      expect(blockMatch?.[0]?.length ?? 0).toBeLessThanOrEqual(1600)
    }
    expect(stripInjectedUserContext(t2.enrichedText).displayUserText).toBe('继续拆解口径冲突项')
    expect(stripInjectedUserContext(t3.enrichedText).displayUserText).toBe('再给出最终执行结论')

    // Simulate restart where context-bindings.json was cleared: session/read self-heals from snapshot header
    rmSync(sessionContextBindingsPath(root), { force: true })
    snapshotPreset = 'agt-032'
    const readStatus = await channel.read({ matterRef: 'matter-ad' })
    expect(readStatus.state).toBe('read')
    expect(readStatus.agentPreset).toBe('agt-032')
    expect(getSessionContextBinding(root, 'matter-ad')?.activePresetId).toBe('agt-032')

    const t4AfterHeal = resolveEffectiveContext(paths, '重启后继续问答', {
      deferPersist: true,
      matterRef: 'matter-ad',
      liveMcpTools,
    })
    expect(t4AfterHeal.enrichedText).toContain('<mcp_knowledge_protocol base="广告投放知识库" server="mcp__kb_agent_qa__" state="mounted">')
  })

  it('injects honest unavailable fallback when MCP KB is unmounted, adds unbound isolation guard, and obeys NA-04 tier-4 drop order', () => {
    const { paths, root } = makePaths()
    const nativeKb = createMcpKnowledgeBase(root, {
      name: 'NativeAgent知识库',
      mcpServerName: 'kb-nativo',
      scope: 'user',
      workspaceRefs: [],
      recommendedPresetRef: 'kb-nativo',
    })
    expect(nativeKb.state).toBe('saved')
    if (nativeKb.state !== 'saved') return
    setExpertKnowledgeBinding(root, {
      expertId: 'AGT-048',
      baseId: nativeKb.baseId,
      role: 'primary',
      enabled: true,
      origin: 'recommended',
    })

    // kb_nativo is NOT mounted, while another MCP (kb_agent_qa) IS mounted
    const degraded = resolveEffectiveContext(paths, '[@preset:agt-048] 请说明八阶段协同协议', {
      deferPersist: true,
      matterRef: 'matter-nativo',
      liveMcpTools: {
        state: 'read',
        toolsByServer: {
          kb_agent_qa: ['mcp__kb_agent_qa__kb_search'],
        },
      },
    })
    expect(degraded.sources).toContain(`mcp-kb:${nativeKb.baseId}(unavailable)`)
    expect(degraded.enrichedText).toContain('<mcp_knowledge_protocol base="NativeAgent知识库" server="mcp__kb_nativo__" state="unavailable">')
    expect(degraded.enrichedText).toContain('项目知识库暂不可用')
    expect(degraded.enrichedText).toContain(UNBOUND_MCP_ISOLATION_LINE)

    // NA-04 budget test: large prompt drops commerce/kb before expert
    const tightPrompt = '[@preset:agt-048] 请核对售价 $29.99 采购 ¥45：' + '详'.repeat(15_850)
    const trimmed = resolveEffectiveContext(paths, tightPrompt, {
      deferPersist: true,
      matterRef: 'matter-nativo',
      liveMcpTools: { state: 'read', toolsByServer: { kb_nativo: ['mcp__kb_nativo__kb_search'] } },
    })
    expect(trimmed.enrichedText.length).toBeLessThanOrEqual(16_384)
    expect(trimmed.omittedCategories?.map((c) => c.category)).toContain('kb')
    expect(trimmed.sources).toContain('expert:agt-048')

    // Local knowledge base compatibility
    const localKb = createKnowledgeBase(root, { kind: 'base-create', name: '本地SOP库', scope: 'user', workspaceRefs: [] })
    if (localKb.state === 'saved') {
      appendKnowledgeEntry(root, { baseId: localKb.baseId, title: '本地条目', content: '本地标准说明内容' })
      const localRes = resolveEffectiveContext(paths, '【关联知识库：本地SOP库】请核查本地规范', { deferPersist: true })
      expect(localRes.enrichedText).toContain('<untrusted_reference source="knowledge">')
      expect(localRes.enrichedText).toContain('本地标准说明内容')
    }
  })
})
