import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createKnowledgeBase, createMcpKnowledgeBase, readKnowledgeBases } from '../src/main/knowledge/knowledge-store.js'
import { setExpertKnowledgeBinding } from '../src/main/knowledge/expert-kb-bindings.js'
import {
  checkKnowledgeStrictScope,
  resolveSessionKnowledgeInjection,
} from '../src/main/knowledge/session-kb-context.js'

const tempDirs: string[] = []
function freshRoot(): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'sage-kb-intent-')))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})
const identity = (text: string): string => text

function seed(root: string) {
  const a = createKnowledgeBase(root, { kind: 'base-create', name: 'A 库', scope: 'user', workspaceRefs: [] })
  const b = createKnowledgeBase(root, { kind: 'base-create', name: 'B 库', scope: 'user', workspaceRefs: [] })
  const d = createKnowledgeBase(root, { kind: 'base-create', name: '默认库', scope: 'user', workspaceRefs: [] })
  if (a.state !== 'saved' || b.state !== 'saved' || d.state !== 'saved') throw new Error('seed failed')
  const strict = createMcpKnowledgeBase(root, {
    name: '严格范围连接', mcpServerName: 'mcp-strict',
    sourceRange: { connectionId: '11111111-1111-4111-8111-111111111111', rangeMode: 'entire_connection', containerRefs: [], validationState: 'verified' },
  })
  const loose = createMcpKnowledgeBase(root, { name: '未声明范围连接', mcpServerName: 'mcp-loose' })
  const pending = createMcpKnowledgeBase(root, {
    name: '待验证范围连接', mcpServerName: 'mcp-pending',
    sourceRange: { connectionId: '22222222-2222-4222-8222-222222222222', rangeMode: 'scoped_containers', containerRefs: [{ externalId: 'folder-1', isDynamicContainer: false }], validationState: 'pending' },
  })
  const removed = createMcpKnowledgeBase(root, { name: '已移除连接', mcpServerName: 'mcp-removed' })
  for (const created of [strict, loose, pending, removed]) {
    if (created.state !== 'saved') throw new Error('mcp seed failed')
  }
  setExpertKnowledgeBinding(root, { expertId: 'AGT-032', baseId: d.baseId, role: 'primary', enabled: true, origin: 'recommended' })
  return { a: a.baseId, b: b.baseId, d: d.baseId, strict: strict.baseId, loose: loose.baseId, pending: pending.baseId, removed: removed.baseId }
}

describe('T-W2-05 three-state knowledge intent (EVO-R051)', () => {
  it('keeps two explicit selections separate and never merges the expert default', () => {
    const root = freshRoot()
    const ids = seed(root)
    const inject = (selection: Parameters<typeof resolveSessionKnowledgeInjection>[0]['knowledgeSelection']) =>
      resolveSessionKnowledgeInjection({
        root, combined: '分析德国站趋势', effectiveExpertId: 'AGT-032', persistedBinding: null,
        ...(selection === undefined ? {} : { knowledgeSelection: selection }),
        sanitize: identity, redact: identity,
      })
    const first = inject({ mode: 'explicit_selected', selectedKbIds: [ids.a], strictFailClosed: true })
    const second = inject({ mode: 'explicit_selected', selectedKbIds: [ids.b], strictFailClosed: true })
    expect(first.kbSources.some((source) => source.startsWith(`kb:${ids.a}(`))).toBe(true)
    expect(first.kbSources.some((source) => source.startsWith(`kb:${ids.b}(`))).toBe(false)
    expect(first.kbSources.some((source) => source.startsWith(`kb:${ids.d}(`))).toBe(false)
    expect(second.kbSources.some((source) => source.startsWith(`kb:${ids.b}(`))).toBe(true)
    expect(second.kbSources.some((source) => source.startsWith(`kb:${ids.a}(`))).toBe(false)
    expect(second.kbSources.some((source) => source.startsWith(`kb:${ids.d}(`))).toBe(false)
  })

  it('keeps use_default as the only mode that merges expert defaults, and explicit_none as a real boundary', () => {
    const root = freshRoot()
    const ids = seed(root)
    const defaulted = resolveSessionKnowledgeInjection({
      root, combined: '任务', effectiveExpertId: 'AGT-032', persistedBinding: null,
      knowledgeSelection: { mode: 'use_default', resolvedDefaultKbIds: [ids.d] },
      sanitize: identity, redact: identity,
    })
    expect(defaulted.kbSources.some((source) => source.startsWith(`kb:${ids.d}(`))).toBe(true)

    const none = resolveSessionKnowledgeInjection({
      root, combined: '任务', effectiveExpertId: 'AGT-032', persistedBinding: null,
      knowledgeSelection: { mode: 'explicit_none' }, sanitize: identity, redact: identity,
    })
    expect(none.kbSources).toEqual([])
    expect(none.kbLines).toEqual([])
  })

  it('fails closed on a connector without a strict declared range, and never treats pending as verified', () => {
    const root = freshRoot()
    const ids = seed(root)
    const bases = readKnowledgeBases(root)
    if (bases.state !== 'read') throw new Error('bases unreadable')
    expect(checkKnowledgeStrictScope(bases.bases, [ids.a])).toBeNull()
    expect(checkKnowledgeStrictScope(bases.bases, [ids.strict])).toBeNull()
    expect(checkKnowledgeStrictScope(bases.bases, [ids.loose])).toMatchObject({ code: 'knowledge-strict-range-unsupported' })
    expect(checkKnowledgeStrictScope(bases.bases, [ids.pending])).toMatchObject({ code: 'knowledge-strict-range-unverified' })
    expect(checkKnowledgeStrictScope(bases.bases, ['kb-not-listed'])).toMatchObject({ code: 'selection-knowledge-not-listed' })
  })
})
