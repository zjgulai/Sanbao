import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { resolveEffectiveContext } from '../src/main/commerce/commerce-session-bridge.js'
import {
  appendKnowledgeEntry,
  createKnowledgeBase,
  setKnowledgeCitationEnabled,
} from '../src/main/knowledge/knowledge-store.js'
import { resolveSessionKnowledgeInjection } from '../src/main/knowledge/session-kb-context.js'
import { recallIndexPath, recallMemory } from '../src/main/memory/memory-recall.js'
import { mutateMemoryStore } from '../src/main/memory/memory-store.js'
import { buildCapabilityPatchRows, DEFAULT_RUNTIME_CAPABILITIES } from '../src/main/runtime/runtime-capabilities-store.js'
import { createKickoffPlanner } from '../src/main/session/kickoff-planner.js'
import { createFileCandidates } from '../src/main/workspace/workspace-files.js'
import { parseDomain } from '../src/product/app/desktop/matter/domain-actions.js'
import type { SagePaths } from '../src/profile/paths.js'
import { draftCustodyTestPorts } from './support/draft-custody-ports.js'
import { withProjectionReadTestAdmission } from './support/projection-read-test-runner.js'

const roots: string[] = []
function tempRoot(prefix = 'sage-wave-a-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('Wave A P0 Closure (BC-01..BC-06)', () => {
  it('BC-01: /.sage/draft/create rejects legacy {goal,deliverable,responsibleParty} and accepts {rawInput} -> /.sage/draft/update', async () => {
    const post = (path: string, body: unknown, providers: ReturnType<typeof createUnavailableFirstService>) => handleSageServiceRequest(
      new Request(`dsh-app://app${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { callerBinding: { correlation: 'c-bc01' }, providers } as never,
    )

    const seen: string[] = []
    const providers = createUnavailableFirstService(null, {
      draftCustodyPorts: draftCustodyTestPorts({
        create: (req) => {
          seen.push(`create:${req.rawInput}`)
          return {
            state: 'unlocked',
            drafts: [{
              draftId: 'draft-bc01',
              rawInput: req.rawInput,
              fields: { goal: '', deliverable: '', responsibility: '' },
              clarifications: [],
              selectedEntryIds: [],
              createdAt: '2026-12-07T00:00:00.000Z',
              updatedAt: '2026-12-07T00:00:00.000Z',
              convertedMatterRef: null,
            }],
          }
        },
        update: (req) => {
          seen.push(`update:${req.draftId}:${req.fields?.deliverable ?? ''}`)
          return { state: 'unlocked', drafts: [] }
        },
      }),
    })

    const bad = await post('/.sage/draft/create', {
      goal: '处理异常',
      deliverable: '方案',
      responsibleParty: '安界',
    }, providers)
    expect(bad.status).toBe(400)

    const created = await post('/.sage/draft/create', { rawInput: '处理异常' }, providers)
    expect(created.status).toBe(200)
    const updated = await post('/.sage/draft/update', {
      draftId: 'draft-bc01',
      fields: { goal: '处理异常', deliverable: '分诊处置方案与回复草稿', responsibility: '安界（合规与风险）' },
    }, providers)
    expect(updated.status).toBe(200)
    expect(seen).toEqual(['create:处理异常', 'update:draft-bc01:分诊处置方案与回复草稿'])
  })

  it('BC-02: createFileCandidates & /.sage/workspace/files/candidates support includeDirectories opt-in without breaking default callers', async () => {
    const bridge = async () => ({
      ok: true,
      result: {
        path: '',
        truncated: false,
        entries: [
          { name: 'campaigns', type: 'directory' },
          { name: 'notes.md', type: 'file', size: 12 },
        ],
      },
    })
    const listCandidates = createFileCandidates(bridge)
    const filesOnly = await listCandidates({ workspaceRoot: '/ws', path: '' })
    expect(filesOnly).toMatchObject({
      state: 'read',
      entries: [{ name: 'notes.md', path: 'notes.md', bytes: 12 }],
    })
    const withDirs = await listCandidates({ workspaceRoot: '/ws', path: '', includeDirectories: true })
    expect(withDirs).toMatchObject({
      state: 'read',
      entries: [
        { name: 'campaigns/', path: 'campaigns/' },
        { name: 'notes.md', path: 'notes.md', bytes: 12 },
      ],
    })

    const seenReqs: unknown[] = []
    const providers = withProjectionReadTestAdmission(createUnavailableFirstService(null, {
      listFileCandidates: async (req) => {
        seenReqs.push(req)
        return { state: 'read', code: null, entries: [], truncated: false, path: req.path }
      },
    }))

    const post = (path: string, body: unknown) => handleSageServiceRequest(
      new Request(`dsh-app://app${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { callerBinding: { correlation: 'c-bc02' }, providers } as never,
    )

    expect((await post('/.sage/workspace/files/candidates', { workspaceRoot: '/ws', path: '', includeDirectories: true })).status).toBe(200)
    expect((await post('/.sage/workspace/files/candidates', { workspaceRoot: '/ws', path: '', extra: 1 })).status).toBe(400)
    expect((await post('/.sage/workspace/files/reference', { workspaceRoot: '/ws', path: 'notes.md', includeDirectories: true })).status).toBe(400)
    expect(seenReqs[0]).toEqual({ workspaceRoot: '/ws', path: '', includeDirectories: true })
  })

  it('BC-03: parseDomain accepts optional webhook endpointUrl and rejects non-string endpointUrl', () => {
    const valid = parseDomain({
      state: 'read',
      tickets: [],
      sources: [{
        kind: 'webhook',
        sourceId: 'gh-main',
        armed: true,
        reason: null,
        endpointUrl: 'http://127.0.0.1:48123/gh-main',
      }],
    })
    expect(valid?.state).toBe('read')
    if (valid?.state === 'read') {
      expect(valid.sources[0]).toMatchObject({ endpointUrl: 'http://127.0.0.1:48123/gh-main' })
    }

    const invalid = parseDomain({
      state: 'read',
      tickets: [],
      sources: [{
        kind: 'webhook',
        sourceId: 'gh-main',
        armed: true,
        reason: null,
        endpointUrl: 48123,
      }],
    })
    expect(invalid).toBeNull()
  })

  it('BC-04: runtime-graph ships knowledge-recall-mcp.js, capability switch decouples from commerce MCP, and KB RAG works when memory recall is off', async () => {
    const runtimeGraph = await import('../../../packaging-sage/scripts/runtime-graph.mjs') as {
      readonly RUNTIME_ASSETS: readonly string[]
    }
    expect(runtimeGraph.RUNTIME_ASSETS).toContain('lib/main/knowledge/knowledge-recall-mcp.js')

    const rowsDefault = buildCapabilityPatchRows(
      { ...DEFAULT_RUNTIME_CAPABILITIES, updatedAt: '2026-12-07T00:00:00.000Z' },
      '/tmp/sage-root',
    ) as Array<{ insert?: Array<{ id?: string }> }>
    expect(rowsDefault.some((r) => r.insert?.some((i) => i.id === 'mcp-client-sage-knowledge-recall'))).toBe(true)
    expect(rowsDefault.some((r) => r.insert?.some((i) => i.id === 'mcp-client-sage-commerce-operators'))).toBe(true)

    const rowsOff = buildCapabilityPatchRows(
      { ...DEFAULT_RUNTIME_CAPABILITIES, knowledgeRecallMcpEnabled: false, commerceOperatorsMcpEnabled: false, updatedAt: '2026-12-07T00:00:00.000Z' },
      '/tmp/sage-root',
    ) as Array<{ insert?: Array<{ id?: string }> }>
    expect(rowsOff.some((r) => r.insert?.some((i) => i.id === 'mcp-client-sage-knowledge-recall'))).toBe(false)
    expect(rowsOff.some((r) => r.insert?.some((i) => i.id === 'mcp-client-sage-commerce-operators'))).toBe(false)

    const dir = tempRoot('sage-bc04-')
    mkdirSync(join(dir, 'extensions'), { recursive: true })
    mutateMemoryStore(dir, { kind: 'item-create', category: 'about-me', content: '退货记忆秘密偏好' })
    const kb = createKnowledgeBase(dir, { kind: 'base-create', name: '退货SOP', scope: 'user', workspaceRefs: [] })
    if (kb.state !== 'saved') throw new Error('kb create failed')
    appendKnowledgeEntry(dir, {
      kind: 'note-append',
      baseId: kb.baseId,
      title: '退货质检流程',
      content: '德国站退货包裹需先完成外观质检再退款。',
    })
    // Turn off memory recall via memory-store toggle
    mutateMemoryStore(dir, { kind: 'settings-update', recallEnabled: false })

    // Direct module call with includeMemory: false returns only KB hit
    const kbOnly = recallMemory(dir, '退货质检', 5, { includeMemory: false })
    expect(kbOnly.state).toBe('ok')
    if (kbOnly.state === 'ok') {
      expect(kbOnly.hits.some((h) => h.kind === 'knowledge')).toBe(true)
      expect(kbOnly.hits.some((h) => h.kind === 'memory')).toBe(false)
    }

    // Bridge resolveEffectiveContext: memory remains off while local KB recall still injects
    const paths = { root: dir, extensionsDir: join(dir, 'extensions') } as SagePaths
    const resolved = resolveEffectiveContext(paths, '德国站退货质检怎么处理？')
    expect(resolved.sources.some((s) => s.startsWith('kb-recall:'))).toBe(true)
    expect(resolved.sources.some((s) => s.startsWith('memory:'))).toBe(false)
    expect(resolved.enrichedText).toContain('退货包裹')
    expect(resolved.enrichedText).not.toContain('退货记忆秘密偏好')
    expect(existsSync(recallIndexPath(dir))).toBe(true)
  })

  it('BC-05: session-kb-context skips citationEnabled=false bases and ranks entries by query relevance instead of .slice(-5)', () => {
    const dir = tempRoot('sage-bc05-')
    const disabledBase = createKnowledgeBase(dir, { kind: 'base-create', name: '禁用库', scope: 'user', workspaceRefs: [] })
    if (disabledBase.state !== 'saved') throw new Error('base create failed')
    appendKnowledgeEntry(dir, { kind: 'note-append', baseId: disabledBase.baseId, title: '机密卡片', content: '禁用库不应被注入' })
    setKnowledgeCitationEnabled(dir, { kind: 'citation-toggle', baseId: disabledBase.baseId, citationEnabled: false })

    const activeBase = createKnowledgeBase(dir, { kind: 'base-create', name: '跨境合规库', scope: 'user', workspaceRefs: [] })
    if (activeBase.state !== 'saved') throw new Error('base create failed')
    appendKnowledgeEntry(dir, {
      kind: 'note-append',
      baseId: activeBase.baseId,
      title: '欧盟 CE 认证清单',
      content: '电器类目必须提供欧盟授权代表与 CE 符合性声明。',
    })
    for (let i = 0; i < 6; i += 1) {
      appendKnowledgeEntry(dir, {
        kind: 'note-append',
        baseId: activeBase.baseId,
        title: `日常物流周报 #${String(i)}`,
        content: `常规海运与空运时效跟踪记录 ${String(i)}。`,
      })
    }

    const res = resolveSessionKnowledgeInjection({
      root: dir,
      combined: '请帮我核查欧盟 CE 符合性声明要求 【关联知识库：禁用库、跨境合规库】',
      effectiveExpertId: null,
      persistedBinding: null,
      sanitize: (s) => s,
      redact: (s) => s,
    })

    expect(res.kbSources).toContain(`kb:${activeBase.baseId}(5/7)`)
    expect(res.kbSources.some((s) => s.startsWith(`kb:${disabledBase.baseId}`))).toBe(false)
    const joined = res.kbLines.join('\n')
    expect(joined).toContain('欧盟 CE 认证清单')
    expect(joined).not.toContain('禁用库不应被注入')
  })

  it('BC-06: createKickoffPlanner calls session/cancel in finally on prompt error and read failure abort', async () => {
    const dir = tempRoot('sage-bc06-')
    writeFileSync(join(dir, 'placeholder'), '', 'utf8')

    // Case 1: session/prompt refused -> session/cancel must still run
    const callsPromptFail: string[] = []
    const plannerPromptFail = createKickoffPlanner({
      callBridge: async (endpoint) => {
        callsPromptFail.push(endpoint)
        if (endpoint === 'session/create') return { ok: true, result: { sessionId: 'sess-1' } }
        if (endpoint === 'session/prompt') return { ok: false, code: 'prompt-rejected' }
        if (endpoint === 'session/cancel') return { ok: true, result: {} }
        return { ok: false, code: 'unexpected' }
      },
      scratchDir: dir,
      nextId: () => '1',
      sleep: async () => {},
    })
    const out1 = await plannerPromptFail.plan('整理季度复盘')
    expect(out1).toEqual({ state: 'unavailable', code: 'prompt-rejected' })
    expect(callsPromptFail).toEqual(['session/create', 'session/prompt', 'session/cancel'])

    // Case 2: MAX_PAGE_FAILURES -> session/cancel runs in finally
    const callsReadFail: string[] = []
    const plannerReadFail = createKickoffPlanner({
      callBridge: async (endpoint) => {
        callsReadFail.push(endpoint)
        if (endpoint === 'session/create') return { ok: true, result: { sessionId: 'sess-2' } }
        if (endpoint === 'session/prompt') return { ok: true, result: { accepted: true } }
        if (endpoint === 'session/page') return { ok: false, code: 'pages-down' }
        if (endpoint === 'session/cancel') return { ok: true, result: {} }
        return { ok: false, code: 'unexpected' }
      },
      scratchDir: dir,
      nextId: () => '2',
      sleep: async () => {},
    })
    const out2 = await plannerReadFail.plan('整理季度复盘')
    expect(out2).toEqual({ state: 'unavailable', code: 'pages-down' })
    expect(callsReadFail.at(-1)).toBe('session/cancel')
  })
})
