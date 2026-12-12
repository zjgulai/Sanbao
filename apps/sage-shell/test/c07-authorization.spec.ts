import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  buildC07Record,
  decideToolPermission,
  toolEffect,
} from '../src/domain/tool-authorization.js'
import { C07_LEDGER_SCHEMA, c07LedgerPathFromBindings, createC07Ledger } from '../src/main/security/c07-ledger.js'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function record(at = '2026-12-12T10:00:00.000Z') {
  const effect = toolEffect('write_file')
  const decision = decideToolPermission({ effect })
  return buildC07Record({ at, toolName: 'write_file', matterRef: 'matter:1', effect, decision })
}

describe('T-W4-05 six-dimension intersection (WP11.7)', () => {
  it('allows a read-only effect unless a dimension is explicitly denied', () => {
    expect(decideToolPermission({ effect: 'read_only' }).decision).toBe('allow')
    expect(decideToolPermission({ effect: 'read_only', dimensions: { company_open: 'granted' } }).decision).toBe('allow')
    expect(decideToolPermission({ effect: 'read_only', dimensions: { connector_account_tier: 'denied' } }).decision)
      .toBe('deny')
  })

  it('always asks for a destructive or unannotated effect', () => {
    expect(decideToolPermission({ effect: 'destructive' })).toMatchObject({ decision: 'ask', reason: 'destructive-effect' })
    expect(decideToolPermission({ effect: 'unknown' })).toMatchObject({ decision: 'ask', reason: 'unannotated-effect' })
  })

  it('names all six dimensions in a fixed order and never invents granted', () => {
    const decision = decideToolPermission({ effect: 'read_only' })
    expect(decision.dimensions.map((item) => item.dimension)).toEqual([
      'company_open', 'org_domain_scenario_grant', 'expert_workflow_declaration',
      'initiator_access', 'connector_account_tier', 'task_frozen_knowledge_selection',
    ])
    expect(decision.dimensions.every((item) => item.state === 'unknown')).toBe(true)
  })

  it('reads explicit annotations before the shipped table and fails closed on a contradiction', () => {
    expect(toolEffect('bash')).toBe('destructive')
    expect(toolEffect('read_file')).toBe('read_only')
    expect(toolEffect('mcp__kb__kb_search')).toBe('unknown')
    expect(toolEffect('mcp__kb__kb_search', { readOnlyHint: true })).toBe('read_only')
    expect(toolEffect('mcp__kb__kb_write', { destructiveHint: true })).toBe('destructive')
    expect(toolEffect('mcp__kb__kb_write', { readOnlyHint: true, destructiveHint: true })).toBe('destructive')
    expect(toolEffect('something_new', {})).toBe('unknown')
  })
})

describe('T-W4-05 C07 ledger atomic file', () => {
  it('writes 0600 into a 0700 directory and reads the rows back', () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-c07-'))
    dirs.push(root)
    const ledger = createC07Ledger(c07LedgerPathFromBindings(join(root, 'session', 'bindings.v1')))
    expect(ledger.file).toBe(join(root, 'authority', 'c07-authorization.v1.json'))
    expect(ledger.append(record('2026-12-12T10:00:00.000Z'))).toBe(true)
    expect(ledger.append(record('2026-12-12T10:00:01.000Z'))).toBe(true)
    expect(ledger.read()).toHaveLength(2)
    expect(statSync(join(root, 'authority')).mode & 0o777).toBe(0o700)
    expect(statSync(ledger.file).mode & 0o777).toBe(0o600)
    const raw = JSON.parse(readFileSync(ledger.file, 'utf8')) as { schemaVersion: string }
    expect(raw.schemaVersion).toBe(C07_LEDGER_SCHEMA)
  })

  it('rejects a malformed record instead of writing a partial decision', () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-c07-bad-'))
    dirs.push(root)
    const ledger = createC07Ledger(join(root, 'authority', 'ledger.json'))
    expect(ledger.append({ ...record(), dimensions: [] } as never)).toBe(false)
    expect(ledger.read()).toEqual([])
  })

  it('keeps the newest rows only', () => {
    const root = mkdtempSync(join(tmpdir(), 'sage-c07-cap-'))
    dirs.push(root)
    const ledger = createC07Ledger(join(root, 'authority', 'ledger.json'))
    for (let index = 0; index < 3; index += 1) ledger.append(record(`2026-12-12T10:00:0${String(index)}.000Z`))
    expect(ledger.read().map((row) => row.at)).toEqual([
      '2026-12-12T10:00:00.000Z', '2026-12-12T10:00:01.000Z', '2026-12-12T10:00:02.000Z',
    ])
  })
})
