import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createAutomationStore } from '../src/main/domain/automation-store.js'
import { createPlaybookStore } from '../src/main/knowledge/playbook-store.js'
import {
  appendKnowledgeEntry,
  createKnowledgeBase,
  deleteKnowledgeBase,
  knowledgeBasesIndexPath,
  knowledgeNotebookPath,
  readKnowledgeBases,
  readKnowledgeEntries,
  removeKnowledgeEntry,
  renameKnowledgeBase,
  updateKnowledgeEntry,
} from '../src/main/knowledge/knowledge-store.js'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('automation-store CRUD & run-now executor (E2E-03)', () => {
  function setupAutomation(depsOverride?: {
    readonly execute?: (playbookRef: string) => Promise<{ readonly ok: true; readonly runRef: string } | { readonly ok: false; readonly reason: string; readonly runRef?: string }>
  }) {
    const dir = makeTempDir('sage-auto-crud-')
    let seq = 0
    let clock = 0
    const store = createAutomationStore({
      definitionsFile: join(dir, 'definitions.v1'),
      runsFile: join(dir, 'runs.v1'),
      now: () => {
        clock += 1
        return `2026-12-01T10:00:${String(clock).padStart(2, '0')}.000Z`
      },
      nextId: () => {
        seq += 1
        return String(seq)
      },
      randomKey: () => randomBytes(32),
      ...(depsOverride?.execute === undefined ? {} : { execute: depsOverride.execute }),
    })
    return { dir, store }
  }

  it('keeps executor-not-wired fallback when no executor is wired, and handles delete + run-now lifecycle when executor is wired', async () => {
    // 1) Without executor: preserves R11 honest boundary
    const unexecuted = setupAutomation()
    const saved0 = unexecuted.store.writeRequest({
      operation: 'save',
      definition: { name: '无执行器任务', schedule: { kind: 'manual' }, playbookRef: 'pb-1', enabled: false },
    })
    expect(saved0.state).toBe('saved')
    if (saved0.state !== 'saved') return
    const ran0 = unexecuted.store.writeRequest({ operation: 'run-now', definitionId: saved0.definition.definitionId })
    expect(ran0.state).toBe('ran')
    if (ran0.state === 'ran') {
      expect(ran0.run.outcome).toBe('skipped')
      expect(ran0.run.reason).toBe('executor-not-wired')
    }

    // 2) With async executor: running -> succeeded / failed / in-flight guard / delete preserves runs
    let resolveExec!: (res: { readonly ok: true; readonly runRef: string } | { readonly ok: false; readonly reason: string }) => void
    const execCalls: string[] = []
    const wired = setupAutomation({
      execute: (playbookRef) => {
        execCalls.push(playbookRef)
        return new Promise((resolve) => {
          resolveExec = resolve
        })
      },
    })

    const noPb = wired.store.writeRequest({
      operation: 'save',
      definition: { name: '缺模板', schedule: { kind: 'manual' }, playbookRef: null, enabled: false },
    })
    expect(noPb.state).toBe('saved')
    if (noPb.state === 'saved') {
      expect(wired.store.writeRequest({ operation: 'run-now', definitionId: noPb.definition.definitionId }))
        .toEqual({ state: 'refused', code: 'automation-no-playbook' })
    }

    const saved = wired.store.writeRequest({
      operation: 'save',
      definition: { name: '每日巡检', schedule: { kind: 'manual' }, playbookRef: 'pb-daily', enabled: false },
    })
    expect(saved.state).toBe('saved')
    if (saved.state !== 'saved') return

    const firstRun = wired.store.writeRequest({ operation: 'run-now', definitionId: saved.definition.definitionId })
    expect(firstRun.state).toBe('ran')
    if (firstRun.state !== 'ran') return
    expect(firstRun.run.outcome).toBe('running')
    expect(firstRun.run.endedAt).toBeNull()
    expect(execCalls).toEqual(['pb-daily'])

    // Second run-now while still running skips safely
    const secondRun = wired.store.writeRequest({ operation: 'run-now', definitionId: saved.definition.definitionId })
    expect(secondRun.state).toBe('ran')
    if (secondRun.state === 'ran') {
      expect(secondRun.run.outcome).toBe('skipped')
      expect(secondRun.run.reason).toBe('previous-run-in-flight')
    }

    // Complete first run asynchronously
    resolveExec({ ok: true, runRef: 'pb-run-99' })
    await new Promise((r) => setTimeout(r, 20))
    const afterSuccess = wired.store.read()
    const finished = afterSuccess?.runs.find((r) => r.runId === firstRun.run.runId)
    expect(finished?.outcome).toBe('succeeded')
    expect(finished?.playbookRunRef).toBe('pb-run-99')
    expect(finished?.endedAt).not.toBeNull()

    // Trigger another run that fails AND delete the definition while in flight
    const thirdRun = wired.store.writeRequest({ operation: 'run-now', definitionId: saved.definition.definitionId })
    expect(thirdRun.state).toBe('ran')
    const deleted = wired.store.writeRequest({ operation: 'delete', definitionId: saved.definition.definitionId })
    expect(deleted).toEqual({ state: 'deleted', definitionId: saved.definition.definitionId })
    expect(wired.store.writeRequest({ operation: 'delete', definitionId: saved.definition.definitionId }))
      .toEqual({ state: 'refused', code: 'automation-not-found' })

    resolveExec({ ok: false, reason: 'step-timeout' })
    await new Promise((r) => setTimeout(r, 20))

    const finalLedger = wired.store.read()
    expect(finalLedger?.definitions.some((d) => d.definitionId === saved.definition.definitionId)).toBe(false)
    const deletedRuns = finalLedger?.runs.filter((r) => r.definitionId === saved.definition.definitionId) ?? []
    expect(deletedRuns.length).toBeGreaterThanOrEqual(3)
    expect(deletedRuns.every((r) => r.definitionDeleted === true)).toBe(true)
    const thirdFinished = deletedRuns.find((r) => thirdRun.state === 'ran' && r.runId === thirdRun.run.runId)
    expect(thirdFinished?.outcome).toBe('failed')
    expect(thirdFinished?.reason).toBe('step-timeout')
  })
})

describe('playbook-store update & delete CRUD (E2E-03)', () => {
  it('updates and deletes playbooks while guarding active running steps and write failures', async () => {
    const dir = makeTempDir('sage-pb-crud-')
    const filePath = join(dir, 'playbooks.json')
    const runsFilePath = join(dir, 'runs.json')
    let seq = 0
    const store = createPlaybookStore({
      filePath,
      runsFilePath,
      now: () => '2026-12-01T10:10:00.000Z',
      nextId: () => {
        seq += 1
        return `pb-${String(seq)}`
      },
    })

    const saved = store.save({
      name: '初始流程',
      savedFrom: 'orchestration',
      steps: [{ instruction: '步骤1', expertRef: 'AGT-002' }],
    })
    expect(saved.state).toBe('saved')
    if (saved.state !== 'saved') return

    // Refuses invalid updates cleanly
    expect(store.update({ playbookRef: 'missing', name: '改名', steps: [{ instruction: 'a' }] }))
      .toEqual({ state: 'refused', code: 'playbook-not-found' })
    expect(store.update({ playbookRef: saved.playbook.playbookRef, name: '   ', steps: [{ instruction: 'a' }] }))
      .toEqual({ state: 'refused', code: 'invalid-playbook-name' })
    expect(store.update({ playbookRef: saved.playbook.playbookRef, name: '新名', steps: [] }))
      .toEqual({ state: 'refused', code: 'invalid-playbook-steps' })

    const updated = store.update({
      playbookRef: saved.playbook.playbookRef,
      name: '修订流程',
      steps: [
        { instruction: '新步骤1', expertRef: 'AGT-032' },
        { instruction: '独立复核', expertRef: 'AGT-005', role: 'verifier', dependsOn: [1] },
      ],
    })
    expect(updated.state).toBe('saved')
    if (updated.state === 'saved') {
      expect(updated.playbook.playbookRef).toBe(saved.playbook.playbookRef)
      expect(updated.playbook.createdAt).toBe(saved.playbook.createdAt)
      expect(updated.playbook.name).toBe('修订流程')
      expect(updated.playbook.steps).toHaveLength(2)
    }

    // Complete run does not block delete; active running step DOES block delete
    await store.run({ playbookRef: saved.playbook.playbookRef })
    expect(store.runs()).toHaveLength(1)

    let releaseRunning!: () => void
    const activeStore = createPlaybookStore({
      filePath,
      runsFilePath,
      now: () => '2026-12-01T10:11:00.000Z',
      nextId: () => 'run-active',
      executeStep: (step) => {
        if (step.ordinal === 1) {
          return new Promise((resolve) => {
            releaseRunning = () => resolve({ status: 'succeeded', outputRef: 'out-1' })
          })
        }
        return { status: 'succeeded', outputRef: 'out-2' }
      },
    })
    const activeRunPromise = activeStore.run({ playbookRef: saved.playbook.playbookRef })
    expect(activeStore.delete({ playbookRef: saved.playbook.playbookRef }))
      .toEqual({ state: 'refused', code: 'playbook-run-in-progress' })
    releaseRunning()
    await activeRunPromise

    // Write failure rollback check: replace playbooks.json with a directory so atomic rename fails deterministically
    rmSync(filePath)
    mkdirSync(filePath)
    expect(activeStore.update({
      playbookRef: saved.playbook.playbookRef,
      name: '不应持久化',
      steps: [{ instruction: 'a' }],
    })).toEqual({ state: 'refused', code: 'playbook-write-failed' })
    expect(activeStore.list().playbooks[0]?.name).toBe('修订流程')
    expect(activeStore.delete({ playbookRef: saved.playbook.playbookRef }))
      .toEqual({ state: 'refused', code: 'playbook-write-failed' })
    expect(activeStore.list().playbooks).toHaveLength(1)
    rmSync(filePath, { recursive: true, force: true })

    const deleted = activeStore.delete({ playbookRef: saved.playbook.playbookRef })
    expect(deleted).toEqual({ state: 'deleted', playbookRef: saved.playbook.playbookRef })
    expect(activeStore.list().playbooks).toEqual([])
    expect(activeStore.runs().length).toBeGreaterThanOrEqual(2)
    expect(activeStore.delete({ playbookRef: saved.playbook.playbookRef }))
      .toEqual({ state: 'refused', code: 'playbook-not-found' })

    // Corrupt store refuses update/delete
    writeFileSync(filePath, 'not-json')
    const corruptStore = createPlaybookStore({ filePath, runsFilePath, now: () => '2026-12-01T10:12:00.000Z' })
    expect(corruptStore.update({ playbookRef: 'pb-1', name: 'x', steps: [{ instruction: 'a' }] }))
      .toEqual({ state: 'refused', code: 'playbook-store-corrupt' })
    expect(corruptStore.delete({ playbookRef: 'pb-1' }))
      .toEqual({ state: 'refused', code: 'playbook-store-corrupt' })
  })
})

describe('knowledge-store base & entry CRUD (E2E-03)', () => {
  it('supports base-rename, entry-update, entry-remove with accurate documentCount, and base-delete cleanup', () => {
    const root = makeTempDir('sage-kb-crud-')
    const created = createKnowledgeBase(root, {
      kind: 'base-create',
      name: '初始知识库',
      scope: 'user',
      workspaceRefs: [],
    })
    expect(created.state).toBe('saved')
    if (created.state !== 'saved') return
    const { baseId } = created

    const e1 = appendKnowledgeEntry(root, { baseId, title: '条目一', content: '正文一', sourceRef: 'doc-1' })
    const e2 = appendKnowledgeEntry(root, { baseId, title: '条目二', content: '正文二' })
    expect(e1.state).toBe('saved')
    expect(e2.state).toBe('saved')
    if (e1.state !== 'saved' || e2.state !== 'saved') return

    // Rename base (via exported helper & discriminated dispatch)
    expect(renameKnowledgeBase(root, { baseId, name: '  ' }).state).toBe('unavailable')
    const renamed = createKnowledgeBase(root, { kind: 'base-rename', baseId, name: '投放复盘库' })
    expect(renamed.state).toBe('saved')
    const list1 = readKnowledgeBases(root)
    expect(list1.state === 'read' && list1.bases[0]?.name).toBe('投放复盘库')
    expect(list1.state === 'read' && list1.bases[0]?.documentCount).toBe(2)

    // Update entry
    const updated = updateKnowledgeEntry(root, {
      baseId,
      entryId: e1.entry.entryId,
      title: '条目一（修订）',
      content: '更新后的正文一',
    })
    expect(updated.state).toBe('saved')
    const entries1 = readKnowledgeEntries(root, baseId)
    expect(entries1?.find((e) => e.entryId === e1.entry.entryId)?.content).toBe('更新后的正文一')

    // Remove one entry -> documentCount becomes 1
    const removedEntry = createKnowledgeBase(root, { kind: 'entry-remove', baseId, entryId: e1.entry.entryId })
    expect(removedEntry.state).toBe('saved')
    expect(removeKnowledgeEntry(root, { baseId, entryId: 'missing-entry' }).state).toBe('unavailable')
    const list2 = readKnowledgeBases(root)
    expect(list2.state === 'read' && list2.bases[0]?.documentCount).toBe(1)
    expect(readKnowledgeEntries(root, baseId)).toHaveLength(1)

    // Delete base removes index row AND on-disk base directory
    expect(existsSync(knowledgeNotebookPath(root, baseId))).toBe(true)
    const deleted = deleteKnowledgeBase(root, { baseId })
    expect(deleted.state).toBe('saved')
    expect(existsSync(join(root, 'knowledge', 'bases', baseId))).toBe(false)
    const list3 = readKnowledgeBases(root)
    expect(list3).toEqual({ state: 'read', bases: [] })

    // Corrupt index refuses CRUD
    mkdirSync(join(knowledgeBasesIndexPath(root), '..'), { recursive: true })
    writeFileSync(knowledgeBasesIndexPath(root), '{bad')
    expect(renameKnowledgeBase(root, { baseId, name: 'X' }).state).toBe('unavailable')
    expect(deleteKnowledgeBase(root, { baseId }).state).toBe('unavailable')
  })
})
