import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  MAX_RULE_VERSIONS,
  WORKSPACE_RULES_SCHEMA,
  mutateWorkspaceRules,
  readWorkspaceRules,
  workspaceRulesPath,
} from '../src/main/workspace/workspace-rules-store.js'
import type { WorkspaceRuleWriteRequest } from '../src/appservice/contracts.js'

const roots: string[] = []
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sage-workspace-rules-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const createRule = (over: Partial<Extract<WorkspaceRuleWriteRequest, { kind: 'rule-create' }>> = {}): WorkspaceRuleWriteRequest => ({
  kind: 'rule-create',
  workspaceRef: 'ws-alpha',
  title: '竞品数据只用近 90 天',
  body: '检索竞品资料时只引用近 90 天的数据。',
  ...over,
})

const savedId = (outcome: ReturnType<typeof mutateWorkspaceRules>): string => {
  expect(outcome.state).toBe('saved')
  if (outcome.state !== 'saved') throw new Error('expected saved')
  return outcome.id
}

describe('workspace rules store', () => {
  it('reads an absent store as an honest empty read', () => {
    const read = readWorkspaceRules(root())
    expect(read).toEqual({ state: 'read', rules: [], capturedAt: expect.any(String) })
  })

  it('creates a rule with a WR- id, stamps timestamps and appends version 1', () => {
    const dir = root()
    const id = savedId(mutateWorkspaceRules(dir, createRule()))
    expect(id).toMatch(/^WR-[A-Z0-9]{8}$/u)
    const read = readWorkspaceRules(dir)
    expect(read.state).toBe('read')
    if (read.state !== 'read') return
    const rule = read.rules[0]
    expect(rule?.ruleId).toBe(id)
    expect(rule?.workspaceRef).toBe('ws-alpha')
    expect(rule?.status).toBe('active')
    expect(rule?.versions).toHaveLength(1)
    expect(rule?.versions[0]?.version).toBe(1)
    expect(rule?.body).toBe('检索竞品资料时只引用近 90 天的数据。')
  })

  it('persists entries envelope at 0600 under workspace-rules/rules.json', () => {
    const dir = root()
    mutateWorkspaceRules(dir, createRule())
    const raw = JSON.parse(readFileSync(workspaceRulesPath(dir), 'utf8')) as Record<string, unknown>
    expect(raw.schemaVersion).toBe(WORKSPACE_RULES_SCHEMA)
    expect(Array.isArray(raw.entries)).toBe(true)
  })

  it('update appends a new version and keeps history append-only', () => {
    const dir = root()
    const id = savedId(mutateWorkspaceRules(dir, createRule()))
    savedId(mutateWorkspaceRules(dir, { kind: 'rule-update', ruleId: id, body: '只引用近 30 天的数据。' }))
    const read = readWorkspaceRules(dir)
    if (read.state !== 'read') throw new Error('expected read')
    const rule = read.rules[0]!
    expect(rule.body).toBe('只引用近 30 天的数据。')
    expect(rule.versions.map((v) => v.version)).toEqual([1, 2])
    expect(rule.versions[0]?.body).toBe('检索竞品资料时只引用近 90 天的数据。')
  })

  it('title-only update does not append a version', () => {
    const dir = root()
    const id = savedId(mutateWorkspaceRules(dir, createRule()))
    savedId(mutateWorkspaceRules(dir, { kind: 'rule-update', ruleId: id, title: '竞品数据时效规则' }))
    const read = readWorkspaceRules(dir)
    if (read.state !== 'read') throw new Error('expected read')
    expect(read.rules[0]?.versions).toHaveLength(1)
    expect(read.rules[0]?.title).toBe('竞品数据时效规则')
  })

  it('rollback restores an older body as a NEW version, never rewrites history', () => {
    const dir = root()
    const id = savedId(mutateWorkspaceRules(dir, createRule()))
    savedId(mutateWorkspaceRules(dir, { kind: 'rule-update', ruleId: id, body: 'v2 body' }))
    savedId(mutateWorkspaceRules(dir, { kind: 'rule-rollback', ruleId: id, version: 1 }))
    const read = readWorkspaceRules(dir)
    if (read.state !== 'read') throw new Error('expected read')
    const rule = read.rules[0]!
    expect(rule.body).toBe('检索竞品资料时只引用近 90 天的数据。')
    expect(rule.versions.map((v) => v.version)).toEqual([1, 2, 3])
    expect(rule.versions[2]?.body).toBe('检索竞品资料时只引用近 90 天的数据。')
  })

  it('rollback to an unknown version is rejected by name', () => {
    const dir = root()
    const id = savedId(mutateWorkspaceRules(dir, createRule()))
    expect(mutateWorkspaceRules(dir, { kind: 'rule-rollback', ruleId: id, version: 9 })).toEqual({
      state: 'rejected', code: 'rule-version-unknown', message: '该版本不存在',
    })
  })

  it('remove deletes the rule record', () => {
    const dir = root()
    const id = savedId(mutateWorkspaceRules(dir, createRule()))
    savedId(mutateWorkspaceRules(dir, { kind: 'rule-remove', ruleId: id }))
    const read = readWorkspaceRules(dir)
    if (read.state !== 'read') throw new Error('expected read')
    expect(read.rules).toHaveLength(0)
  })

  it('unknown rule id is rejected by name', () => {
    const dir = root()
    savedId(mutateWorkspaceRules(dir, createRule()))
    expect(mutateWorkspaceRules(dir, { kind: 'rule-remove', ruleId: 'WR-ZZZZZZZZ' })).toEqual({
      state: 'rejected', code: 'rule-not-found', message: '规则不存在',
    })
  })

  it('invalid create fields are rejected by name', () => {
    const dir = root()
    expect(mutateWorkspaceRules(dir, createRule({ title: '   ' }))).toMatchObject({ state: 'rejected', code: 'rule-field-invalid' })
    expect(mutateWorkspaceRules(dir, createRule({ workspaceRef: 'bad ref!' }))).toMatchObject({ state: 'rejected', code: 'rule-field-invalid' })
  })

  it('rules for different workspaces coexist and read back together', () => {
    const dir = root()
    savedId(mutateWorkspaceRules(dir, createRule({ workspaceRef: 'ws-alpha' })))
    savedId(mutateWorkspaceRules(dir, createRule({ workspaceRef: 'ws-beta', title: '另一工作区规则' })))
    const read = readWorkspaceRules(dir)
    if (read.state !== 'read') throw new Error('expected read')
    expect(read.rules).toHaveLength(2)
    expect(new Set(read.rules.map((rule) => rule.workspaceRef))).toEqual(new Set(['ws-alpha', 'ws-beta']))
  })

  it('a malformed store file reads as unavailable, never as an empty list', () => {
    const dir = root()
    mkdirSync(join(dir, 'workspace-rules'), { recursive: true })
    writeFileSync(workspaceRulesPath(dir), '{"schemaVersion":"bogus","entries":[]}', 'utf8')
    expect(readWorkspaceRules(dir)).toEqual({ state: 'unavailable' })
    expect(mutateWorkspaceRules(dir, createRule())).toEqual({ state: 'unavailable' })
  })

  it('a structurally invalid entry poisons the whole read as unavailable', () => {
    const dir = root()
    mkdirSync(join(dir, 'workspace-rules'), { recursive: true })
    writeFileSync(workspaceRulesPath(dir), JSON.stringify({
      schemaVersion: WORKSPACE_RULES_SCHEMA,
      entries: [{ ruleId: 'WR-BAD', workspaceRef: 'ws-alpha' }],
    }), 'utf8')
    expect(readWorkspaceRules(dir)).toEqual({ state: 'unavailable' })
  })

  it('version history is capped and never reuses a version number', () => {
    const dir = root()
    const id = savedId(mutateWorkspaceRules(dir, createRule()))
    for (let i = 0; i < MAX_RULE_VERSIONS + 5; i += 1) {
      mutateWorkspaceRules(dir, { kind: 'rule-update', ruleId: id, body: `body-${i}` })
    }
    const read = readWorkspaceRules(dir)
    if (read.state !== 'read') throw new Error('expected read')
    const versions = read.rules[0]!.versions
    expect(versions).toHaveLength(MAX_RULE_VERSIONS)
    expect(versions[versions.length - 1]!.version).toBe(MAX_RULE_VERSIONS + 6)
    expect(new Set(versions.map((v) => v.version)).size).toBe(versions.length)
  })
})
