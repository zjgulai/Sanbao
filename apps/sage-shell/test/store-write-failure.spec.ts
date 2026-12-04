import { describeControlRefusal } from '../src/product/app/desktop/session/session-controls.js'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import { createArtifacts } from '../src/main/matter/artifacts.js'
import {
  appendBoundedJsonArray0600,
  readJsonArrayWithCorruptBackup,
  savePersistedArray,
  writeAtomicJson0600,
  writeAtomicJson0600Fsync,
} from '../src/persistence/atomic-json-store.js'
import { createCommerceToolResultsStore } from '../src/main/commerce/commerce-session-bridge.js'
import { createEditDrafts } from '../src/main/session/edit-drafts.js'
import { createFeedback } from '../src/main/session/feedback.js'
import { createInputSelections } from '../src/main/session/input-selections.js'
import { createMatterAdmin } from '../src/main/matter/matter-admin.js'
import { createPlans } from '../src/main/session/plans.js'
import { persistQoderDomainArtifacts } from '../src/main/commerce/qoder-domain-stores.js'
import { createSessionEdits } from '../src/main/session/session-edits.js'
import { createFileReferences } from '../src/main/workspace/workspace-files.js'
import { writeExtensionsCategoryLayer } from '../src/main/extensions/extensions.js'
import { resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sage-b3-store-'))
  tempDirs.push(dir)
  return dir
}

function blockedStorePath(dir: string, name = 'store.json'): string {
  const blocker = join(dir, `blocker-${name}`)
  writeFileSync(blocker, 'file-blocking-mkdir', 'utf8')
  return join(blocker, name)
}

afterEach(() => {
  vi.useRealTimers()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('B3-2 / B3-3: corrupt file quarantine and same-ms collision avoidance', () => {
  it('quarantines non-array JSON shapes in readJsonArrayWithCorruptBackup (B3-2)', () => {
    const dir = makeTempDir()
    const target = join(dir, 'ledger.json')
    writeFileSync(target, JSON.stringify({ unexpected: 'object' }), 'utf8')

    const rows = readJsonArrayWithCorruptBackup(target)
    expect(rows).toEqual([])
    const files = readdirSync(dir)
    expect(files.some((f) => f.startsWith('ledger.json.corrupt-'))).toBe(true)
  })

  it('produces two distinct .corrupt-* backups when two corrupt reads occur in the same millisecond (B3-3)', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-05T08:00:00.000Z'))
    const dir = makeTempDir()
    const target = join(dir, 'same-ms.json')

    writeFileSync(target, '{bad-1', 'utf8')
    expect(readJsonArrayWithCorruptBackup(target)).toEqual([])
    writeFileSync(target, '{bad-2', 'utf8')
    expect(readJsonArrayWithCorruptBackup(target)).toEqual([])

    const backups = readdirSync(dir).filter((f) => f.startsWith('same-ms.json.corrupt-'))
    expect(backups).toHaveLength(2)
  })
})

describe('B3-4 / B3-5 / B3-6: structured write failure across all 10 stores and UI refusal copy', () => {
  it('surfaces user-visible refusal copy for persistence-unavailable (B3-5)', () => {
    expect(describeControlRefusal('persistence-unavailable')).not.toContain('persistence-unavailable') // B3: the code stays out of user copy
    expect(describeControlRefusal('persistence-unavailable')).toContain('未落盘')
  })

  it('returns persistence-unavailable from atomic-json-store helpers on read-only/blocked path', () => {
    const dir = makeTempDir()
    const target = blockedStorePath(dir, 'atomic.json')
    expect(writeAtomicJson0600(target, { a: 1 })).toEqual({ ok: false, code: 'persistence-unavailable' })
    expect(writeAtomicJson0600Fsync(target, { a: 1 })).toEqual({ ok: false, code: 'persistence-unavailable' })
    expect(appendBoundedJsonArray0600(target, { a: 1 })).toEqual({ ok: false, code: 'persistence-unavailable' })
    expect(savePersistedArray(target, 'rows', [{ a: 1 }])).toEqual({ ok: false, code: 'persistence-unavailable' })
  })

  it('writes identical canonical bytes at mode 0600 in both durability variants', () => {
    const dir = makeTempDir()
    for (const [name, write] of [
      ['plain', writeAtomicJson0600],
      ['fsync', writeAtomicJson0600Fsync],
    ] as const) {
      const target = join(dir, `${name}.json`)
      expect(write(target, { a: 1 })).toEqual({ ok: true })
      expect(readFileSync(target, 'utf8')).toBe('{\n  "a": 1\n}\n')
      expect(statSync(target).mode & 0o777).toBe(0o600)
    }
    expect(readdirSync(dir).filter((name) => name.includes('.tmp'))).toEqual([])
  })

  it('writes an extensions category layer in the canonical JSON byte shape', () => {
    const dir = makeTempDir()
    expect(writeExtensionsCategoryLayer({ root: dir } as never, 'skills', [{ id: 'skill-one', name: 'One' }])).toBe(true)
    const target = join(dir, 'extensions', 'skills.json')
    const text = readFileSync(target, 'utf8')
    expect(text.endsWith('\n')).toBe(true)
    expect(JSON.parse(text)).toEqual([{ insert: [{ id: 'skill-one', name: 'One' }] }])
    expect(statSync(target).mode & 0o777).toBe(0o600)
    expect(readdirSync(join(dir, 'extensions')).filter((name) => name.includes('.tmp'))).toEqual([])
  })

  it('returns persistence-unavailable and rolls back memory across all 10 stores when persistence fails', async () => {
    const dir = makeTempDir()
    const now = () => '2026-11-05T00:00:00.000Z'
    let idSeq = 0
    const nextId = () => `id-${String(++idSeq)}`

    // 1. artifacts.ts
    const artifacts = createArtifacts({
      filePath: blockedStorePath(dir, 'artifacts.json'),
      now,
      nextId,
      callBridge: async () => ({ ok: true, result: { version: 'v1', bytes: 12 } }),
      streamCall: async (_ep, _payload, onFrame) => {
        onFrame({ kind: 'ready' })
        onFrame({ kind: 'change', change: { absolutePath: '/ws/report.md', version: 'v1' } })
        return { ok: true, result: { complete: true } }
      },
    })
    expect(await artifacts.observe({ matterRef: 'm-1', workspaceRoot: '/ws' })).toEqual({
      state: 'refused',
      code: 'persistence-unavailable',
    })
    expect(artifacts.cardsFor('m-1')).toHaveLength(0)

    // 2. commerce-session-bridge.ts
    const commerceStore = createCommerceToolResultsStore(blockedStorePath(dir, 'commerce.json'))
    expect(commerceStore.set('m-1', [{ tool: 'sage.commerce.margin' }])).toEqual({
      ok: false,
      code: 'persistence-unavailable',
    })
    expect(commerceStore.get('m-1')).toEqual([])

    // 3. edit-drafts.ts
    const editDrafts = createEditDrafts(
      async () => ({ ok: true, result: { text: 'hello', version: 'v1', eof: true } }),
      {
        filePath: blockedStorePath(dir, 'edit-drafts.json'),
        now,
        nextId,
        references: () => [
          {
            referenceId: 'ref-1',
            matterRef: 'm-1',
            workspaceRoot: '/ws',
            path: 'a.txt',
            absolutePath: '/ws/a.txt',
            version: 'v1',
            createdAt: now(),
            lastUse: 'unused',
          },
        ],
        confirmations: {
          store: createActionConfirmationStore({ now: () => 1000, mintConfirmationId: nextId }),
          facts: () => ({
            actorRef: 'actor-1',
            sessionRef: 'sess-1',
            matterRef: 'm-1',
            authorityExpiresAt: 2000,
          }),
        },
      },
    )
    const prepared = await editDrafts.prepareCreate({ matterRef: 'm-1', referenceId: 'ref-1' })
    expect(prepared.state).toBe('prepared')
    if (prepared.state === 'prepared') {
      expect(prepared.commit()).toEqual({ state: 'refused', code: 'persistence-unavailable' })
    }
    expect(editDrafts.list('m-1').drafts).toHaveLength(0)

    // 4. feedback.ts
    const feedback = createFeedback({
      filePath: blockedStorePath(dir, 'feedback.json'),
      now,
      nextId,
    })
    expect(await feedback.submit({ text: 'Issue report' })).toMatchObject({
      state: 'refused',
      code: 'persistence-unavailable',
    })
    expect(feedback.status().receipts).toHaveLength(0)

    // 5. input-selections.ts
    const selections = createInputSelections({
      filePath: blockedStorePath(dir, 'selections.json'),
      callBridge: async () => ({ ok: true, result: { skills: [], complete: true } }),
      now,
      plugins: () => ({ state: 'read', rows: [{ identity: 'plg-1', state: 'mounted', note: null }] }),
      localSkills: () => [{ name: 'sk-1', source: 'user', userInvocable: true, summary: null }],
    })
    expect(selections.select({ matterRef: 'm-1', kind: 'skill', ref: 'sk-1' })).toEqual({
      state: 'refused',
      code: 'persistence-unavailable',
    })
    expect(selections.selectedOf('m-1')).toHaveLength(0)

    // 6. matter-admin.ts
    const matterAdmin = createMatterAdmin({
      filePath: blockedStorePath(dir, 'matter-admin.json'),
      now,
      knownMatter: () => true,
    })
    expect(matterAdmin.archive({ matterRef: 'm-1', ground: 'completed' })).toEqual({
      state: 'refused',
      code: 'persistence-unavailable',
    })
    expect(matterAdmin.isArchived('m-1')).toBe(false)

    // 7. plans.ts
    const plans = createPlans({
      filePath: blockedStorePath(dir, 'plans.json'),
      now,
      nextId,
      premises: () => ({ state: 'read', environmentRef: 'env-1', environmentPresent: true, reason: null }),
      confirmations: {
        store: createActionConfirmationStore({ now: () => 1000, mintConfirmationId: nextId }),
        facts: () => ({
          actorRef: 'actor-1',
          sessionRef: 'sess-1',
          matterRef: 'm-1',
          authorityExpiresAt: 2000,
        }),
      },
    })
    expect(plans.create({ matterRef: 'm-1', title: 'Plan 1', steps: ['Step 1'] })).toEqual({
      state: 'refused',
      code: 'persistence-unavailable',
    })
    expect(plans.list().plans).toHaveLength(0)

    // 8. session-edits.ts
    const sessionEdits = createSessionEdits({
      filePath: blockedStorePath(dir, 'session-edits.json'),
      now,
      nextId,
      transcriptOf: () => [{ role: 'user', text: 'orig', source: 'echo', messageRef: 'msg-1' }],
      send: async () => ({ state: 'accepted' }),
      callBridge: async () => ({ ok: true, result: {} }),
      bindingsFile: join(dir, 'bindings.json'),
    })
    expect(sessionEdits.save({ matterRef: 'm-1', messageRef: 'msg-1', text: 'edited' })).toEqual({
      state: 'refused',
      code: 'persistence-unavailable',
    })
    expect(sessionEdits.status('m-1').records).toHaveLength(0)

    // 9. workspace-files.ts
    const fileRefs = createFileReferences(
      async () => ({ ok: true, result: { absolutePath: '/ws/file.ts', version: 'v1', bytes: 10 } }),
      {
        filePath: blockedStorePath(dir, 'workspace-files.json'),
        now,
        nextId,
      },
    )
    expect(await fileRefs.create({ matterRef: 'm-1', workspaceRoot: '/ws', path: 'file.ts' })).toEqual({
      state: 'refused',
      code: 'persistence-unavailable',
      reference: null,
    })
    expect(fileRefs.list()).toHaveLength(0)

    // 10. qoder-domain-stores.ts
    const blockedRoot = join(dir, 'blocked-sage-root')
    writeFileSync(blockedRoot, 'not-a-directory', 'utf8')
    expect(
      persistQoderDomainArtifacts({ root: blockedRoot } as never, {
        combinedText: '请做验收 rubric 标准检查 /loop',
        declarations: [{ tool: 'sage.commerce.spec_contract', title: 'Spec 1' }],
        contextHash: 'h-1',
        sources: ['s-1'],
      }),
    ).toEqual({
      ok: false,
      code: 'persistence-unavailable',
    })
  })
})
