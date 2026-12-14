import { describe, expect, it } from 'vitest'

import type { DesktopReadoutKnowledge } from '../../src/product/app/desktop/client/client.js'
import {
  buildComposerKnowledgeItems,
  composerKnowledgeBaseHasStrictScope,
  resolveComposerExpertDefaultIds,
} from '../../src/product/app/desktop/composer/composer-knowledge-chips.js'

const READOUT: DesktopReadoutKnowledge = {
  state: 'read',
  repoWiki: { projects: [] },
  bases: [
    { baseId: 'kb-default', name: '默认库', kind: 'local', scope: 'user', workspaceRefs: [], documentCount: 1, updatedAt: '2026-12-01T00:00:00.000Z', path: '/kb/default' },
    { baseId: 'kb-a', name: 'A 库', kind: 'local', scope: 'user', workspaceRefs: [], documentCount: 1, updatedAt: '2026-12-01T00:00:00.000Z', path: '/kb/a' },
    { baseId: 'kb-b', name: 'B 库', kind: 'local', scope: 'user', workspaceRefs: [], documentCount: 1, updatedAt: '2026-12-01T00:00:00.000Z', path: '/kb/b' },
  ],
  expertKnowledgeBindings: [{
    expertId: 'AGT-032', baseId: 'kb-default', serverName: null, displayName: '默认库',
    role: 'primary', enabled: true, origin: 'recommended', configured: true,
  }],
}

const selections = {
  state: 'read' as const, skills: [], skillsNote: null, plugins: [], pluginsNote: null,
  selected: [], selectedKnowledgeBaseIds: [], code: null, at: '2026-12-01T00:00:00.000Z',
}

const items = (mode: 'use_default' | 'explicit_selected' | 'explicit_none', explicit: readonly string[]) =>
  buildComposerKnowledgeItems({
    readoutKnowledge: READOUT,
    hasSession: true,
    activeExpert: { id: 'AGT-032', alias: '觅位', title: 'Amazon商品与搜索运营' } as never,
    inputSelections: { ...selections, activePresetId: 'agt-032' },
    localSelectedIds: [],
    localExcludedIds: [],
    sessionAddedIds: [],
    sessionRemovedIds: [],
    mcpServers: [],
    selectionMode: mode,
    explicitSelectedIds: explicit,
  })

describe('T-W2-05 composer three-state selection', () => {
  it('merges the expert default only in use_default mode', () => {
    const defaults = resolveComposerExpertDefaultIds({
      readoutKnowledge: READOUT, hasSession: true,
      activeExpert: { id: 'AGT-032' } as never, inputSelections: { ...selections, activePresetId: 'agt-032' },
    })
    expect(defaults).toEqual(['kb-default'])
    expect(items('use_default', []).filter((item) => item.selected).map((item) => item.baseId)).toEqual(['kb-default'])
  })

  it('keeps an explicit selection exact and treats explicit_none as empty', () => {
    expect(items('explicit_selected', ['kb-a']).filter((item) => item.selected).map((item) => item.baseId)).toEqual(['kb-a'])
    expect(items('explicit_selected', ['kb-b']).filter((item) => item.selected).map((item) => item.baseId)).toEqual(['kb-b'])
    expect(items('explicit_none', []).filter((item) => item.selected)).toEqual([])
  })

  it('requires a declared strict range for external bases', () => {
    expect(composerKnowledgeBaseHasStrictScope({ kind: 'local' })).toBe(true)
    expect(composerKnowledgeBaseHasStrictScope({ kind: 'mcp', mcpBinding: {} })).toBe(false)
    expect(composerKnowledgeBaseHasStrictScope({
      kind: 'mcp', mcpBinding: { sourceRange: { rangeMode: 'entire_connection', validationState: 'verified' } },
    })).toBe(true)
    expect(composerKnowledgeBaseHasStrictScope({
      kind: 'mcp', mcpBinding: { sourceRange: { rangeMode: 'scoped_containers', validationState: 'pending' } },
    })).toBe(false)
    expect(composerKnowledgeBaseHasStrictScope({
      kind: 'mcp', mcpBinding: { sourceRange: { rangeMode: 'scoped_containers', validationState: 'verified' } },
    })).toBe(true)
  })
})
