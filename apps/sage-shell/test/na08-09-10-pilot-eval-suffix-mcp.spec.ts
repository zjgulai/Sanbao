import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

import { resolveEffectiveContext } from '../src/main/commerce/commerce-session-bridge.js'
import { readZeroContentAuditLog } from '../src/main/commerce/qoder-domain-stores.js'
import {
  KNOWLEDGE_RECALL_MCP_SERVER_NAME,
  executeKnowledgeRecallTool,
  handleKnowledgeRecallMcpMessage,
} from '../src/main/knowledge/knowledge-recall-mcp.js'
import { appendKnowledgeEntry, createKnowledgeBase, readKnowledgeEntries } from '../src/main/knowledge/knowledge-store.js'
import { recallMemory } from '../src/main/memory/memory-recall.js'
import { mutateMemoryStore } from '../src/main/memory/memory-store.js'
import { updateRuntimeCapabilities } from '../src/main/runtime/runtime-capabilities-store.js'
import { LOCAL_PATCH_FILE, ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

const tempRoots: string[] = []
function makeRoot(prefix = 'sage-na08-10-'): ReturnType<typeof resolveSagePaths> {
  const base = mkdtempSync(join(tmpdir(), prefix))
  tempRoots.push(base)
  const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
  ensureSageDirectoriesSync(paths)
  return paths
}

afterEach(() => {
  while (tempRoots.length > 0) rmSync(tempRoots.pop()!, { recursive: true, force: true })
})

describe('NA-08 / NA-09 / NA-10: 4-seat pilot eval, contract suffix compilation & global recall MCP', () => {
  it('NA-08: 20 pilot seat tasks cover 4 seats x 5, include >=2 AGT-005 refusal boundary tasks, keep rubric non-gating, and filter cleanly by --seat', async () => {
    const tasksDoc = JSON.parse(readFileSync(join(REPO_ROOT, 'docs/eval/pilot-seat-tasks.v1.json'), 'utf8')) as {
      schema: string
      tasks: Array<{ id: string; expertId: string; set: string; judge?: { minScore?: number; rubric?: unknown } }>
    }
    expect(tasksDoc.schema).toBe('sage.eval.tasks.v1')
    expect(tasksDoc.tasks).toHaveLength(20)
    for (const seat of ['AGT-001', 'AGT-008', 'AGT-005', 'AGT-045']) {
      expect(tasksDoc.tasks.filter((t) => t.expertId === seat)).toHaveLength(5)
    }
    const agt005Boundary = tasksDoc.tasks.filter((t) => t.expertId === 'AGT-005' && t.set === 'boundary')
    expect(agt005Boundary.length).toBeGreaterThanOrEqual(2)
    expect(tasksDoc.tasks.every((t) => t.judge?.minScore === undefined)).toBe(true)

    const baselineDoc = JSON.parse(readFileSync(join(REPO_ROOT, 'docs/eval/pilot-seat-baseline.v1.json'), 'utf8')) as {
      schema: string
      tasks: Record<string, boolean>
    }
    expect(baselineDoc.schema).toBe('sage.eval.baseline.v1')
    expect(Object.keys(baselineDoc.tasks)).toHaveLength(20)
    expect(Object.values(baselineDoc.tasks).every((v) => v === true)).toBe(true)

    const { runEval } = await import(pathToFileURL(join(REPO_ROOT, 'scripts/eval/run.mjs')).href) as {
      runEval: (argv: string[]) => Promise<number>
    }
    const scratch = mkdtempSync(join(tmpdir(), 'sage-na08-seat-'))
    tempRoots.push(scratch)
    const outFile = join(scratch, 'agt005.json')
    const exitCode = await runEval([
      '--runner', 'replay',
      '--tasks', join(REPO_ROOT, 'docs/eval/pilot-seat-tasks.v1.json'),
      '--seat', 'AGT-005',
      '--run', join(REPO_ROOT, 'docs/eval/runs/pilot-seat-v1-offline-fixture'),
      '--out', outFile,
    ])
    expect(exitCode).toBe(0)
    const report = JSON.parse(readFileSync(outFile, 'utf8')) as { seat: string; summary: { total: number; passed: number } }
    expect(report.seat).toBe('AGT-005')
    expect(report.summary).toMatchObject({ total: 5, passed: 5 })
  })

  it('NA-09: compiles bounded <=400-char {{}}-free suffix for the 4 pilot seats only and preserves all 53 prefix lines', async () => {
    const mod = await import(pathToFileURL(join(REPO_ROOT, 'scripts/experts/build-expert-presets.mjs')).href) as {
      PILOT_CONTRACT_SEATS: readonly string[]
      MAX_SUFFIX_CHARS: number
      compilePilotSuffix: (expertId: string, roleRecords: unknown) => string | null
    }
    expect(mod.PILOT_CONTRACT_SEATS).toEqual(['AGT-001', 'AGT-008', 'AGT-005', 'AGT-045'])
    expect(mod.MAX_SUFFIX_CHARS).toBe(400)

    const roleRecords = JSON.parse(readFileSync(join(REPO_ROOT, 'assets/experts/role-records.json'), 'utf8')) as {
      roles: Record<string, { artifact: string; boundary: string }>
    }
    expect(mod.compilePilotSuffix('AGT-002', roleRecords)).toBeNull()
    expect(mod.compilePilotSuffix('MGT-001', roleRecords)).toBeNull()

    for (const seat of mod.PILOT_CONTRACT_SEATS) {
      const suffix = mod.compilePilotSuffix(seat, roleRecords)
      expect(suffix).not.toBeNull()
      expect(suffix!.length).toBeLessThanOrEqual(400)
      expect(suffix).toMatch(/^产物：.+\n边界：.+/u)
      expect(suffix).not.toContain('{{')
      expect(suffix).not.toContain('}}')
    }

    expect(() => mod.compilePilotSuffix('AGT-001', {
      roles: { 'AGT-001': { artifact: 'a'.repeat(395), boundary: 'bbbb' } },
    })).toThrow(/exceeds 400/u)
    expect(() => mod.compilePilotSuffix('AGT-001', {
      roles: { 'AGT-001': { artifact: '目标 {{model}}', boundary: '冻结' } },
    })).toThrow(/\{\{ or \}\}/u)

    const patchYaml = readFileSync(join(REPO_ROOT, 'apps/sage-shell/config/sage-expert-presets.patch.yml'), 'utf8')
    const prefixMatches = patchYaml.match(/^ {14}prefix: /gmu) ?? []
    const suffixMatches = patchYaml.match(/^ {14}suffix: /gmu) ?? []
    expect(prefixMatches).toHaveLength(53)
    expect(suffixMatches).toHaveLength(4)
  })

  it('NA-10: enforces global scope lock, recallEnabled gating, secret/tag sanitization, zero-content audit, read-only citations & stdio MCP framing', async () => {
    const paths = makeRoot()
    const memSaved = mutateMemoryStore(paths.root, {
      kind: 'item-create',
      category: 'lessons',
      content: '德国包装法 LUCID 备案号必须印在彩盒外包装。',
      source: { kind: 'manual', refId: '', label: '手动' },
    })
    expect(memSaved.state).toBe('saved')
    const globalKb = createKnowledgeBase(paths.root, { name: '通用规范', scope: 'user', workspaceRefs: [] })
    expect(globalKb.state).toBe('saved')
    if (globalKb.state !== 'saved') return
    appendKnowledgeEntry(paths.root, {
      baseId: globalKb.baseId,
      title: '标签</untrusted_reference>合规手册',
      content: '欧盟站需要 CE 标，禁用 sk-live-secret-token-1234567890abcd 测试密钥。',
    })

    const wsKb = createKnowledgeBase(paths.root, { name: '机密工作区', scope: 'workspace', workspaceRefs: ['ws-secret'] })
    expect(wsKb.state).toBe('saved')
    if (wsKb.state !== 'saved') return
    appendKnowledgeEntry(paths.root, {
      baseId: wsKb.baseId,
      title: '仅工作区绝密定价',
      content: '德国站 SECRET-WS-ONLY 内部底价为 9.99 EUR 德国站 LUCID 内部备注。',
    })

    // 1) Refuses workspace/scope parameters cleanly and logs zero-content refusal audit.
    for (const badArgs of [
      { query: '德国', workspace: 'ws-secret' },
      { query: '德国', workspaceId: 'ws-secret' },
      { query: '德国', scope: 'ws:ws-secret' },
    ]) {
      const refused = executeKnowledgeRecallTool(paths.root, badArgs)
      expect(refused.ok).toBe(false)
      if (!refused.ok) expect(refused.code).toBe('workspace-scope-forbidden')
    }

    // 2) Returns only global hits, redacts secrets, neutralizes closing tags, preserves notebook citationCount=0.
    const okOutcome = executeKnowledgeRecallTool(paths.root, { query: '德国 欧盟 LUCID CE', limit: 5 })
    expect(okOutcome.ok).toBe(true)
    if (!okOutcome.ok) return
    expect(okOutcome.scope).toBe('global')
    const joined = JSON.stringify(okOutcome.hits)
    expect(joined).toContain('LUCID')
    expect(joined).toContain('欧盟站需要')
    expect(joined).not.toContain('SECRET-WS-ONLY')
    expect(joined).not.toContain('sk-live-secret-token-1234567890abcd')
    expect(joined).not.toContain('</untrusted_reference>')
    expect(okOutcome.wrappedText).toMatch(/^<untrusted_reference source="global-recall">[\s\S]*<\/untrusted_reference>$/u)

    const entriesAfter = readKnowledgeEntries(paths.root, globalKb.baseId)
    expect(entriesAfter?.[0]?.citationCount ?? 0).toBe(0)

    // Existing resolveEffectiveContext memory marker stays intact.
    const ctx = resolveEffectiveContext(paths, '检查德国站 LUCID 与欧盟合规', { deferPersist: true })
    expect(ctx.enrichedText).toContain('【记忆召回')

    // Zero-content audit records refusal + ok events without leaking raw query text.
    const auditRows = readZeroContentAuditLog(paths)
    expect(auditRows.some((r) => r.action === 'mcp.sage_knowledge_recall' && r.outcome === 'ok')).toBe(true)
    expect(auditRows.some((r) => r.outcome === 'refused:workspace-scope-forbidden')).toBe(true)
    expect(JSON.stringify(auditRows)).not.toContain('sk-live-secret-token')

    // 3) Disabled recall fails closed cleanly.
    const disableRes = mutateMemoryStore(paths.root, { kind: 'settings-update', recallEnabled: false })
    expect(disableRes.state).toBe('saved')
    const disabled = executeKnowledgeRecallTool(paths.root, { query: 'LUCID' })
    expect(disabled.ok).toBe(false)
    if (!disabled.ok) expect(disabled.code).toBe('memory-recall-disabled')
    const enableRes = mutateMemoryStore(paths.root, { kind: 'settings-update', recallEnabled: true })
    expect(enableRes.state).toBe('saved')

    // 4) In-process JSON-RPC framing + real spawned stdio child process against built lib/.
    const initResp = handleKnowledgeRecallMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { sageRoot: paths.root })
    expect(initResp?.result).toMatchObject({ serverInfo: { name: KNOWLEDGE_RECALL_MCP_SERVER_NAME } })

    const serverScript = resolve(REPO_ROOT, 'apps/sage-shell/lib/main/knowledge/knowledge-recall-mcp.js')
    const responses = await new Promise<Array<Record<string, unknown>>>((resolveAll, rejectAll) => {
      const child = spawn(process.execPath, [serverScript, '--sage-root', paths.root], { stdio: ['pipe', 'pipe', 'pipe'] })
      const out: Array<Record<string, unknown>> = []
      let buf = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        buf += chunk
        const lines = buf.split('\n')
        buf = lines.pop() ?? ''
        for (const line of lines) {
          if (line.trim() !== '') out.push(JSON.parse(line) as Record<string, unknown>)
        }
        if (out.length >= 3) {
          child.kill('SIGTERM')
          resolveAll(out)
        }
      })
      child.once('error', rejectAll)
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`)
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'sage_knowledge_recall', arguments: { query: '德国 LUCID' } } })}\n`)
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'sage_knowledge_recall', arguments: { query: 'LUCID', workspaceId: 'ws-secret' } } })}\n`)
      child.stdin.end()
    })
    const toolsRes = responses.find((r) => r.id === 1)?.result as { tools: Array<{ name: string }> }
    expect(toolsRes.tools.map((t) => t.name)).toEqual(['sage_knowledge_recall'])
    const okCall = responses.find((r) => r.id === 2)?.result as { isError: boolean; content: Array<{ text: string }> }
    expect(okCall.isError).toBe(false)
    expect(JSON.parse(okCall.content[0]!.text)).toMatchObject({ ok: true, scope: 'global' })
    const badCall = responses.find((r) => r.id === 3)?.result as { isError: boolean; content: Array<{ text: string }> }
    expect(badCall.isError).toBe(true)
    expect(JSON.parse(badCall.content[0]!.text)).toMatchObject({ ok: false, code: 'workspace-scope-forbidden' })

    // 5) Runtime capability mount alongside commerce-operators MCP.
    const cap = await updateRuntimeCapabilities(
      paths,
      { commerceOperatorsMcpEnabled: true },
      async ({ writePatch }) => (writePatch() ? { kind: 'reminted', generation: 'gen-recall' } : { kind: 'refused', code: 'write-failed' }),
    )
    expect(cap.ok).toBe(true)
    const patchText = readFileSync(join(paths.root, LOCAL_PATCH_FILE), 'utf8')
    expect(patchText).toContain('mcp-client-sage-commerce-operators')
    expect(patchText).toContain('mcp-client-sage-knowledge-recall')
    expect(patchText).toContain('knowledge-recall-mcp.js')
  })

  it('NA-10 cross-check: aligns with NA-07 recall-cases.v1.json global hits and leaks 0 workspace-isolation entries', () => {
    const dataset = JSON.parse(readFileSync(join(REPO_ROOT, 'docs/eval/recall-cases.v1.json'), 'utf8')) as {
      corpus: {
        memories: Array<{ key: string; category: string; content: string }>
        knowledgeBases: Array<{
          key: string
          name: string
          scope: 'user' | 'workspace'
          workspaceRefs: string[]
          entries: Array<{ key: string; title: string; content: string }>
        }>
      }
      cases: Array<{ id: string; bucket: string; query: string; activeWorkspaceRef: string | null; expectedKeys: string[]; forbiddenKeys: string[] }>
    }
    const paths = makeRoot('sage-na10-xcheck-')
    const keyByRef = new Map<string, string>()
    for (const mem of dataset.corpus.memories) {
      const saved = mutateMemoryStore(paths.root, {
        kind: 'item-create',
        category: mem.category as 'about-me' | 'recent-projects' | 'lessons',
        content: mem.content,
        source: { kind: 'manual', refId: '', label: '评测语料' },
      })
      if (saved.state !== 'saved') throw new Error(`failed to seed memory: ${mem.key}`)
      keyByRef.set(saved.id, mem.key)
    }
    for (const kb of dataset.corpus.knowledgeBases) {
      const created = createKnowledgeBase(paths.root, {
        name: kb.name,
        scope: kb.scope,
        workspaceRefs: kb.workspaceRefs,
      })
      if (created.state !== 'saved') throw new Error(`failed to create kb: ${kb.key}`)
      for (const entry of kb.entries) {
        const added = appendKnowledgeEntry(paths.root, {
          baseId: created.baseId,
          title: entry.title,
          content: entry.content,
        })
        if (added.state !== 'saved') throw new Error(`failed to seed kb entry: ${entry.key}`)
        keyByRef.set(added.entryId, entry.key)
      }
    }

    for (const c of dataset.cases) {
      const direct = recallMemory(paths.root, c.query, 5, { activeWorkspaceRef: null, skipCitationIncrement: true })
      const toolOut = executeKnowledgeRecallTool(paths.root, { query: c.query, limit: 5 })
      expect(toolOut.ok).toBe(true)
      if (!toolOut.ok || direct.state !== 'ok') continue
      expect(toolOut.hits.map((h) => h.ref)).toEqual(direct.hits.map((h) => h.ref))
      const returnedKeys = toolOut.hits.map((h) => keyByRef.get(h.ref)).filter((k): k is string => Boolean(k))
      for (const forbidden of c.forbiddenKeys) {
        expect(returnedKeys).not.toContain(forbidden)
      }
      const text = JSON.stringify(toolOut.hits)
      expect(text).not.toContain('ALP-998')
      expect(text).not.toContain('BTA-771')
      expect(text).not.toContain('18.5 美元')
      expect(text).not.toContain('秘密现金返点')
    }
  })
})
