import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  customExpertsPath,
  expertTeamsPath,
  mutateExpertDirectory,
  readExpertDirectory,
} from '../src/main/extensions/expert-directory-store.js'
import type { ExpertDirectoryWriteRequest } from '../src/appservice/contracts.js'

const roots: string[] = []
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-expert-dir-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const BUILTIN = new Set(['AGT-001', 'MGT-001'])
const isBuiltin = (ref: string) => BUILTIN.has(ref)

const createExpert = (over: Partial<Extract<ExpertDirectoryWriteRequest, { kind: 'expert-create' }>> = {}): ExpertDirectoryWriteRequest => ({
  kind: 'expert-create',
  name: '小满',
  role: '私域运营',
  duty: '负责社群与复购',
  style: '先给结论',
  skills: ['社群运营'],
  tools: ['工作区文件'],
  knowledge: '社群 SOP',
  ...over,
})

describe('expert directory store', () => {
  it('reads an absent directory as an honest empty read', () => {
    expect(readExpertDirectory(root())).toEqual({ state: 'read', experts: [], teams: [] })
  })

  it('creates a custom expert with a USR- id and persists it', () => {
    const dir = root()
    const outcome = mutateExpertDirectory(dir, createExpert(), isBuiltin)
    expect(outcome.state).toBe('saved')
    if (outcome.state !== 'saved') return
    expect(outcome.entity).toBe('expert')
    expect(outcome.id).toMatch(/^USR-[A-Z0-9]{8}$/u)
    const read = readExpertDirectory(dir)
    expect(read.state).toBe('read')
    if (read.state !== 'read') return
    expect(read.experts).toHaveLength(1)
    expect(read.experts[0]?.name).toBe('小满')
    expect(read.experts[0]?.expertId).toBe(outcome.id)
  })

  it('rejects a create with a missing required field', () => {
    const outcome = mutateExpertDirectory(root(), { kind: 'expert-create', name: '', role: 'r', duty: 'd' }, isBuiltin)
    expect(outcome).toMatchObject({ state: 'rejected', code: 'expert-field-invalid' })
  })

  it('updates and removes a custom expert', () => {
    const dir = root()
    const created = mutateExpertDirectory(dir, createExpert(), isBuiltin)
    if (created.state !== 'saved') throw new Error('create failed')
    const updated = mutateExpertDirectory(dir, { kind: 'expert-update', expertId: created.id, duty: '新职责' }, isBuiltin)
    expect(updated.state).toBe('saved')
    const read = readExpertDirectory(dir)
    if (read.state !== 'read') throw new Error('read failed')
    expect(read.experts[0]?.duty).toBe('新职责')
    const removed = mutateExpertDirectory(dir, { kind: 'expert-remove', expertId: created.id }, isBuiltin)
    expect(removed.state).toBe('saved')
    const after = readExpertDirectory(dir)
    if (after.state !== 'read') throw new Error('read failed')
    expect(after.experts).toHaveLength(0)
  })

  it('refuses to remove an expert still referenced by a team', () => {
    const dir = root()
    const created = mutateExpertDirectory(dir, createExpert(), isBuiltin)
    if (created.state !== 'saved') throw new Error('create failed')
    const team = mutateExpertDirectory(dir, { kind: 'team-create', name: '增长组', memberRefs: ['AGT-001', created.id] }, isBuiltin)
    expect(team.state).toBe('saved')
    const removed = mutateExpertDirectory(dir, { kind: 'expert-remove', expertId: created.id }, isBuiltin)
    expect(removed).toMatchObject({ state: 'rejected', code: 'expert-in-team' })
  })

  it('creates a team mixing built-in and custom members; rejects unknown refs', () => {
    const dir = root()
    const created = mutateExpertDirectory(dir, createExpert(), isBuiltin)
    if (created.state !== 'saved') throw new Error('create failed')
    const bad = mutateExpertDirectory(dir, { kind: 'team-create', name: 't', memberRefs: ['AGT-001', 'NOPE-1'] }, isBuiltin)
    expect(bad).toMatchObject({ state: 'rejected', code: 'team-member-unknown' })
    const good = mutateExpertDirectory(dir, { kind: 'team-create', name: '增长组', memberRefs: ['AGT-001', created.id] }, isBuiltin)
    expect(good.state).toBe('saved')
    if (good.state !== 'saved') return
    expect(good.id).toMatch(/^TEAM-[A-Z0-9]{8}$/u)
  })

  it('answers unavailable on a malformed store file, never an empty list', () => {
    const dir = root()
    mkdirSync(join(dir, 'experts'), { recursive: true })
    writeFileSync(customExpertsPath(dir), '{"schemaVersion":"wrong","entries":[]}', 'utf8')
    expect(readExpertDirectory(dir)).toEqual({ state: 'unavailable' })
    expect(mutateExpertDirectory(dir, createExpert(), isBuiltin)).toEqual({ state: 'unavailable' })
  })

  it('mints distinct ids across creates', () => {
    const dir = root()
    const a = mutateExpertDirectory(dir, createExpert(), isBuiltin)
    const b = mutateExpertDirectory(dir, createExpert({ name: '另一位' }), isBuiltin)
    expect(a.state).toBe('saved')
    expect(b.state).toBe('saved')
    if (a.state === 'saved' && b.state === 'saved') expect(a.id).not.toBe(b.id)
    const ta = mutateExpertDirectory(dir, { kind: 'team-create', name: 't1', memberRefs: ['AGT-001'] }, isBuiltin)
    const tb = mutateExpertDirectory(dir, { kind: 'team-create', name: 't2', memberRefs: ['AGT-001'] }, isBuiltin)
    if (ta.state === 'saved' && tb.state === 'saved') expect(ta.id).not.toBe(tb.id)
  })
})
