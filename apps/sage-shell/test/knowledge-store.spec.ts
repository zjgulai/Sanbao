import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createKnowledgeBase, importKnowledgeDocument, knowledgeBasesIndexPath, readKnowledgeBases, readKnowledgeEntries, writeKnowledgeBases } from '../src/main/knowledge/knowledge-store.js'

const roots: string[] = []
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-knowledge-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const BASE = {
  baseId: 'kb-1',
  name: '工程手册',
  scope: 'workspace' as const,
  workspaceRefs: ['w1'],
  documentCount: 2,
  updatedAt: '2026-10-21T00:00:00.000Z',
}

describe('knowledge bases index', () => {
  it('reads an absent index as an honest empty list', () => {
    expect(readKnowledgeBases(root())).toEqual({ state: 'read', bases: [] })
  })

  it('writes 0600 atomically and reads the same bases back', () => {
    const dir = root()
    writeKnowledgeBases(dir, [BASE])
    const file = knowledgeBasesIndexPath(dir)
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(statSync(dirname(file)).mode & 0o777).toBe(0o700)
    expect(readKnowledgeBases(dir)).toEqual({ state: 'read', bases: [{ ...BASE, path: join(dir, 'knowledge', 'bases', 'kb-1') }] })
    expect(readdirSync(dirname(file)).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  it('leaves the previous index intact when a write is rejected', () => {
    const dir = root()
    writeKnowledgeBases(dir, [BASE])
    expect(() => writeKnowledgeBases(dir, [{ ...BASE, documentCount: -1 }])).toThrow()
    expect(readKnowledgeBases(dir)).toEqual({ state: 'read', bases: [{ ...BASE, path: join(dir, 'knowledge', 'bases', 'kb-1') }] })
  })

  it('rejects an unsafe baseId instead of deriving a path outside the bases directory', () => {
    const dir = root()
    expect(() => writeKnowledgeBases(dir, [{ ...BASE, baseId: '../escape' }])).toThrow()
    // The id names the on-disk directory (readKnowledgeBases derives `path` from it), so two
    // entries sharing an id would claim the same directory. Per-record validation cannot see that:
    // measured before the fix, [kb-1 "A", kb-1 "B"] wrote successfully and both came back.
    expect(() => writeKnowledgeBases(dir, [BASE, { ...BASE, name: '另一个' }])).toThrow(/duplicate/u)
    expect(readKnowledgeBases(dir)).toEqual({ state: 'read', bases: [] })
  })

  it('treats a malformed index as unavailable, not empty', () => {
    const dir = root()
    const file = knowledgeBasesIndexPath(dir)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(file, '{not json', { mode: 0o600 })
    expect(readKnowledgeBases(dir)).toEqual({ state: 'unavailable', reason: 'knowledge-store-unavailable' })
  })

  it('treats a symlinked index as unavailable', () => {
    const dir = root()
    const file = knowledgeBasesIndexPath(dir)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    const target = join(dir, 'target.json')
    writeFileSync(target, '{}')
    symlinkSync(target, file)
    expect(readKnowledgeBases(dir)).toEqual({ state: 'unavailable', reason: 'knowledge-store-unavailable' })
  })

  it('accepts an explicitly empty index', () => {
    const dir = root()
    writeKnowledgeBases(dir, [])
    expect(readKnowledgeBases(dir)).toEqual({ state: 'read', bases: [] })
  })
})

describe('createKnowledgeBase', () => {
  it('appends one base and mints its id, and the next read sees both', () => {
    const dir = root()
    writeKnowledgeBases(dir, [BASE])
    const created = createKnowledgeBase(dir, { name: '事实库', scope: 'user', workspaceRefs: [] })
    expect(created.state).toBe('saved')
    if (created.state !== 'saved') throw new Error('unreachable')
    expect(created.baseId).toMatch(/^kb-[0-9a-f-]{36}$/u)
    const read = readKnowledgeBases(dir)
    expect(read.state).toBe('read')
    if (read.state !== 'read') throw new Error('unreachable')
    expect(read.bases.map(base => base.baseId).sort()).toEqual([BASE.baseId, created.baseId].sort())
    expect(read.bases.find(base => base.baseId === created.baseId)).toMatchObject({
      name: '事实库', scope: 'user', workspaceRefs: [], documentCount: 0,
    })
  })

  it('creates into an absent index without inventing a previous entry', () => {
    const dir = root()
    const created = createKnowledgeBase(dir, { name: '第一本', scope: 'user', workspaceRefs: [] })
    expect(created.state).toBe('saved')
    const read = readKnowledgeBases(dir)
    if (read.state !== 'read') throw new Error('unreachable')
    expect(read.bases).toHaveLength(1)
    expect(read.bases[0]?.name).toBe('第一本')
  })

  it('refuses to write over an unreadable index instead of replacing it', () => {
    const dir = root()
    writeKnowledgeBases(dir, [BASE])
    // Corrupt the index in place: a read-modify-write that treated this as "empty" would delete
    // every base the user already had.
    const file = knowledgeBasesIndexPath(dir)
    writeFileSync(file, '{"schemaVersion":"sage.knowledge.bases.v1","entries":[{"baseId":')
    expect(createKnowledgeBase(dir, { name: '不该覆盖', scope: 'user', workspaceRefs: [] }))
      .toEqual({ state: 'unavailable', reason: 'knowledge-store-unavailable' })
    // Still corrupt, and still the same bytes — nothing was written.
    expect(readKnowledgeBases(dir).state).toBe('unavailable')
  })

  it('refuses a symlinked index the same way', () => {
    const dir = root()
    const real = join(dir, 'real.json')
    writeFileSync(real, '{}')
    mkdirSync(join(dir, 'knowledge', 'bases'), { recursive: true, mode: 0o700 })
    symlinkSync(real, knowledgeBasesIndexPath(dir))
    expect(createKnowledgeBase(dir, { name: '不该跟随', scope: 'user', workspaceRefs: [] }))
      .toEqual({ state: 'unavailable', reason: 'knowledge-store-unavailable' })
  })

  it('ADR-0392 D1: treats invalid UTF-8 in knowledge/bases/index.json as unavailable and refuses to overwrite it', () => {
    const dir = root()
    const file = knowledgeBasesIndexPath(dir)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    const raw = Buffer.concat([
      Buffer.from('{"schemaVersion":"sage.knowledge.bases.v1","entries":[{"baseId":"kb-1","name":"手册-'),
      Buffer.from([0xff]),
      Buffer.from('","scope":"user","workspaceRefs":[],"documentCount":0,"updatedAt":"2026-10-21T00:00:00.000Z"}]}'),
    ])
    writeFileSync(file, raw, { mode: 0o600 })
    expect(readKnowledgeBases(dir)).toEqual({ state: 'unavailable', reason: 'knowledge-store-unavailable' })
    expect(createKnowledgeBase(dir, { name: '不该覆盖', scope: 'user', workspaceRefs: [] }))
      .toEqual({ state: 'unavailable', reason: 'knowledge-store-unavailable' })
  })
})

describe('document import (A06)', () => {
  it('writes one entry per chunk and keeps documentCount equal to the stored entries', () => {
    const dir = root()
    writeKnowledgeBases(dir, [BASE])
    const text = Array.from({ length: 6 }, (_, i) => `第 ${String(i + 1)} 段：${'内容'.repeat(120)}`).join('\n\n')
    const result = importKnowledgeDocument(dir, { baseId: 'kb-1', fileName: '运营手册.md', text })
    expect(result).toEqual({
      state: 'saved',
      baseId: 'kb-1',
      savedAt: expect.any(String),
      chapterCount: 3,
      scannedPdfSuspected: false,
    })

    const entries = readKnowledgeEntries(dir, 'kb-1') ?? []
    expect(entries.length).toBeGreaterThan(1)
    const bases = readKnowledgeBases(dir)
    if (bases.state !== 'read') throw new Error('expected read')
    expect(bases.bases[0]?.documentCount).toBe(entries.length)
    expect(entries.every((entry) => entry.sourceRef?.startsWith('file:') === true)).toBe(true)
    expect(entries.every((entry) => entry.title.startsWith('运营手册.md · '))).toBe(true)
  })

  it('refuses an unknown base without writing anything', () => {
    const dir = root()
    writeKnowledgeBases(dir, [BASE])
    expect(importKnowledgeDocument(dir, { baseId: 'kb-missing', fileName: 'x.md', text: '一段足够长的正文内容，用来说明拒绝路径。' }))
      .toEqual({ state: 'unavailable', reason: 'knowledge-store-unavailable' })
    expect(readKnowledgeEntries(dir, 'kb-1')).toEqual([])
  })
})
