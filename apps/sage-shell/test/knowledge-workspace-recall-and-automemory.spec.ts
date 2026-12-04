import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { mutateGraphStore } from '../src/main/knowledge/graph-store.js'
import { appendKnowledgeEntry, createKnowledgeBase, importKnowledgeDocument, readKnowledgeEntries, setKnowledgeCitationEnabled } from '../src/main/knowledge/knowledge-store.js'
import { createKnowledgeAndCollaborationWiring } from '../src/main/main-collaboration-knowledge-wiring.js'
import { distillTurnMemoryCandidates, readMemoryCandidates } from '../src/main/memory/memory-candidates.js'
import { recallMemory } from '../src/main/memory/memory-recall.js'
import { mutateMemoryStore, readMemoryStore } from '../src/main/memory/memory-store.js'
import { ensureSageDirectoriesSync, resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('A20 + A19: permission-filtered workspace KB recall, citation switches, CSV import & auto-memory 4-check candidate flow', () => {
  it('recalls workspace-scoped KB strictly for matching activeWorkspaceRef, increments citationCount, and honors citationEnabled switches', () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-a20-'))
    tempDirs.push(base)
    const root = join(base, 'root')

    const kbA = createKnowledgeBase(root, { kind: 'base-create', name: '德国店铺专有库', scope: 'workspace', workspaceRefs: ['ws-de'] })
    const kbB = createKnowledgeBase(root, { kind: 'base-create', name: '日本店铺专有库', scope: 'workspace', workspaceRefs: ['ws-jp'] })
    if (kbA.state !== 'saved' || kbB.state !== 'saved') throw new Error('kb create failed')

    appendKnowledgeEntry(root, { baseId: kbA.baseId, title: 'EPR注册号', content: '德国站 LUCID 包装法注册号已归档在合规夹' })
    appendKnowledgeEntry(root, { baseId: kbB.baseId, title: 'PSE认证', content: '日本站小家电 PSE 菱形认证要求' })

    // 1. Fail-closed when no workspace is supplied
    expect(recallMemory(root, '德国站 LUCID 包装法')).toEqual({ state: 'ok', hits: [] })
    // 2. Zero cross-workspace leak: ws-jp never sees ws-de
    expect(recallMemory(root, '德国站 LUCID 包装法', 5, { activeWorkspaceRef: 'ws-jp' })).toEqual({ state: 'ok', hits: [] })
    // 3. Matching workspace recalls hit & increments citationCount
    const hitA = recallMemory(root, '德国站 LUCID 包装法', 5, { activeWorkspaceRef: 'ws-de' })
    expect(hitA.state).toBe('ok')
    if (hitA.state !== 'ok') return
    expect(hitA.hits).toHaveLength(1)
    expect(hitA.hits[0]?.label).toBe('德国店铺专有库')

    const entriesAfterHit = readKnowledgeEntries(root, kbA.baseId)
    expect(entriesAfterHit?.[0]?.citationCount).toBe(1)

    // 4. Turning off citationEnabled on the entry suppresses recall immediately (Figma 帧 41 引用关闭态)
    setKnowledgeCitationEnabled(root, { baseId: kbA.baseId, entryId: entriesAfterHit![0]!.entryId, citationEnabled: false })
    expect(recallMemory(root, '德国站 LUCID 包装法', 5, { activeWorkspaceRef: 'ws-de' })).toEqual({ state: 'ok', hits: [] })

    // 5. Re-enable entry, disable base-level citationEnabled (Figma 帧 39/40 引用关闭态)
    setKnowledgeCitationEnabled(root, { baseId: kbA.baseId, entryId: entriesAfterHit![0]!.entryId, citationEnabled: true })
    setKnowledgeCitationEnabled(root, { baseId: kbA.baseId, citationEnabled: false })
    expect(recallMemory(root, '德国站 LUCID 包装法', 5, { activeWorkspaceRef: 'ws-de' })).toEqual({ state: 'ok', hits: [] })
  })

  it('chunks CSV documents with header preservation and recalls current knowledge-graph entities', () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-a20-csv-'))
    tempDirs.push(base)
    const root = join(base, 'root')

    const kb = createKnowledgeBase(root, { kind: 'base-create', name: '报价表库', scope: 'user', workspaceRefs: [] })
    if (kb.state !== 'saved') throw new Error('kb create failed')
    const csv = ['SKU,阶梯数量,FOB单价USD', 'SKU-AIR-01,500,18.50', 'SKU-AIR-01,2000,16.20'].join('\n')
    expect(importKnowledgeDocument(root, { baseId: kb.baseId, fileName: '报价单.csv', text: csv }).state).toBe('saved')

    const csvRecall = recallMemory(root, 'SKU-AIR-01 FOB单价')
    expect(csvRecall.state).toBe('ok')
    if (csvRecall.state === 'ok') {
      expect(csvRecall.hits[0]?.body).toContain('【表格：报价单.csv｜表头：SKU,阶梯数量,FOB单价USD】')
    }

    mutateGraphStore(root, {
      kind: 'entity-create',
      type: 'regulation',
      title: '欧盟电池法',
      summary: '2026年起便携式电池须附CE与碳足迹声明',
      facts: [{ text: '必须在德国耳基金会登记电池回收码', source: 'EU-2023/1542', at: '2026-11-01' }],
    })
    const graphRecall = recallMemory(root, '欧盟电池法 回收码')
    expect(graphRecall.state).toBe('ok')
    if (graphRecall.state === 'ok') {
      expect(graphRecall.hits.some((h) => h.label === '图谱·欧盟电池法')).toBe(true)
    }
  })

  it('stages 4-checked auto-memory candidates without polluting recall until human candidate-accept over /.sage/memory', async () => {
    const base = mkdtempSync(join(tmpdir(), 'sage-a19-'))
    tempDirs.push(base)
    const paths = resolveSagePaths({ home: join(base, 'home'), platform: 'darwin', root: join(base, 'root') })
    ensureSageDirectoriesSync(paths)

    // Seed an active item to verify conflict detection, and a secret snippet to verify rejection
    const existing = mutateMemoryStore(paths.root, {
      kind: 'item-create',
      category: 'lessons',
      content: '以后德国站文案默认按正式商务敬语（Sie）撰写，不用口语',
    })
    if (existing.state !== 'saved') throw new Error('seed failed')

    const distilled = distillTurnMemoryCandidates(paths.root, {
      matterRef: 'MAT-DE-001',
      goalText: '密码是 sk-abcdef1234567890abcdef1234567890',
      assistantReply: [
        '- 以后德国站文案默认按正式商务敬语（Sie）撰写，并附带合规免责声明',
        '- 以后补货测算统一用 45 天海运安全库存缓冲',
      ].join('\n'),
    })
    expect(distilled.state).toBe('staged')
    if (distilled.state !== 'staged') return
    // Secret goal was rejected by Check 4; the 2 valid lessons were staged, 1 flagged conflictMemoryId!
    expect(distilled.added).toHaveLength(2)
    expect(distilled.added.some((c) => c.content.includes('sk-'))).toBe(false)
    const conflictCand = distilled.added.find((c) => c.conflictMemoryId === existing.id)
    const freshCand = distilled.added.find((c) => c.conflictMemoryId === null)
    expect(conflictCand).toBeDefined()
    expect(freshCand).toBeDefined()

    // Unconfirmed candidate MUST NOT be recalled yet!
    expect(recallMemory(paths.root, '45 天海运安全库存缓冲')).toEqual({ state: 'ok', hits: [] })

    // Drive GET + POST /.sage/memory candidate-accept & candidate-discard
    const { memoryWiring } = createKnowledgeAndCollaborationWiring(paths)
    const providers = createSageAppServiceProviders({
      memoryStoreRead: memoryWiring.memoryStoreRead,
      memoryStoreWrite: memoryWiring.memoryStoreWrite,
      viewState: { status: 'ready', message: 'ok', retryable: false },
      vault: {
        status: () => 'signed-in',
        snapshot: () => ({ status: 'signed-in' as const, displayName: 'Tester' }),
        identitySession: () => null,
        signOut: () => undefined,
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding: { correlation: 'test:a19' },
      framePolicySnapshot: () => ({ ready: true, contaminated: false, generation: 1 }) as never,
    })

    const getRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/memory'),
      { callerBinding: { correlation: 'test:a19' }, providers },
    )
    const getBody = await getRes.json() as { candidates: unknown[] }
    expect(getBody.candidates).toHaveLength(2)

    // Accept fresh candidate -> now enters active items & recall!
    const acceptRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/memory', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'candidate-accept', candidateId: freshCand!.candidateId }),
      }),
      { callerBinding: { correlation: 'test:a19' }, providers },
    )
    expect((await acceptRes.json()).state).toBe('saved')
    const afterAcceptRecall = recallMemory(paths.root, '45 天海运安全库存缓冲')
    expect(afterAcceptRecall.state).toBe('ok')
    if (afterAcceptRecall.state === 'ok') expect(afterAcceptRecall.hits).toHaveLength(1)

    // Accept conflict candidate -> merges in place on existing.id without growing item count!
    const beforeCount = (readMemoryStore(paths.root) as { items: unknown[] }).items.length
    const mergeRes = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/memory', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'candidate-accept', candidateId: conflictCand!.candidateId }),
      }),
      { callerBinding: { correlation: 'test:a19' }, providers },
    )
    expect(await mergeRes.json()).toMatchObject({ state: 'saved', id: existing.id })
    expect((readMemoryStore(paths.root) as { items: unknown[] }).items).toHaveLength(beforeCount)
    expect(readMemoryCandidates(paths.root)).toEqual({ state: 'read', candidates: [] })
  })
})
