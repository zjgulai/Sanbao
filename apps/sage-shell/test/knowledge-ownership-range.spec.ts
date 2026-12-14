import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  createMcpKnowledgeBase,
  deleteKnowledgeBaseBinding,
  readKnowledgeBases,
  updateMcpKnowledgeBase,
} from '../src/main/knowledge/knowledge-store.js'

const roots: string[] = []
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'sage-kb-range-'))
  roots.push(root)
  return root
}

const CONNECTION_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

describe('T-W2-03: ownershipScope × ExternalSourceRange are orthogonal', () => {
  it('persists six-layer ownership and a scoped container range with five-state validation', () => {
    const root = tempRoot()
    const created = createMcpKnowledgeBase(root, {
      name: '亚马逊运营资料',
      mcpServerName: 'amazon-seller-a',
      ownershipScope: 'business_domain',
      sourceRange: {
        connectionId: CONNECTION_ID,
        rangeMode: 'scoped_containers',
        containerRefs: [
          { externalId: 'folder-listings', label: 'Listing 资料', isDynamicContainer: true },
          { externalId: 'doc-policy', isDynamicContainer: false },
        ],
        validationState: 'verified',
      },
    })
    expect(created.state).toBe('saved')
    if (created.state !== 'saved') return

    const read = readKnowledgeBases(root)
    expect(read.state).toBe('read')
    if (read.state !== 'read') return
    expect(read.bases[0]?.mcpBinding).toMatchObject({
      mcpServerName: 'amazon-seller-a',
      ownershipScope: 'business_domain',
      sourceRange: {
        connectionId: CONNECTION_ID,
        rangeMode: 'scoped_containers',
        validationState: 'verified',
      },
    })
    expect(read.bases[0]?.mcpBinding?.sourceRange?.containerRefs).toHaveLength(2)
    expect(read.bases[0]?.mcpBinding?.sourceRange?.containerRefs[0]?.isDynamicContainer).toBe(true)
  })

  it('preserves the range on an unrelated rename and can switch back to the entire connection', () => {
    const root = tempRoot()
    const created = createMcpKnowledgeBase(root, {
      name: '外部库',
      mcpServerName: 'amazon-seller-a',
      ownershipScope: 'org',
      sourceRange: {
        connectionId: CONNECTION_ID,
        rangeMode: 'scoped_containers',
        containerRefs: [{ externalId: 'folder-1', isDynamicContainer: false }],
        validationState: 'pending',
      },
    })
    expect(created.state).toBe('saved')
    if (created.state !== 'saved') return

    expect(updateMcpKnowledgeBase(root, { baseId: created.baseId, name: '外部库 v2' }).state).toBe('saved')
    let read = readKnowledgeBases(root)
    expect(read.state).toBe('read')
    if (read.state !== 'read') return
    expect(read.bases[0]?.mcpBinding).toMatchObject({
      ownershipScope: 'org',
      sourceRange: { rangeMode: 'scoped_containers', containerRefs: [{ externalId: 'folder-1' }] },
    })

    expect(updateMcpKnowledgeBase(root, {
      baseId: created.baseId,
      sourceRange: {
        connectionId: CONNECTION_ID,
        rangeMode: 'entire_connection',
        containerRefs: [],
        validationState: 'verified',
      },
    }).state).toBe('saved')
    read = readKnowledgeBases(root)
    expect(read.state).toBe('read')
    if (read.state !== 'read') return
    expect(read.bases[0]?.mcpBinding?.sourceRange).toMatchObject({
      rangeMode: 'entire_connection',
      containerRefs: [],
    })
  })

  it('refuses an invalid ownership scope or a malformed source range', () => {
    const root = tempRoot()
    expect(createMcpKnowledgeBase(root, {
      name: '坏归属',
      mcpServerName: 'amazon-seller-a',
      ownershipScope: 'workspace' as never,
    })).toEqual({ state: 'unavailable', reason: 'knowledge-store-unavailable' })

    expect(createMcpKnowledgeBase(root, {
      name: '坏范围',
      mcpServerName: 'amazon-seller-a',
      sourceRange: {
        connectionId: 'not-a-uuid',
        rangeMode: 'entire_connection',
        containerRefs: [],
        validationState: 'verified',
      },
    })).toEqual({ state: 'unavailable', reason: 'knowledge-store-unavailable' })
  })

  it('keeps the removal reason and timestamp on a disconnected external library', () => {
    const root = tempRoot()
    const created = createMcpKnowledgeBase(root, {
      name: '待断连库',
      mcpServerName: 'amazon-seller-a',
      ownershipScope: 'personal',
      sourceRange: {
        connectionId: CONNECTION_ID,
        rangeMode: 'entire_connection',
        containerRefs: [],
        validationState: 'verified',
      },
    })
    expect(created.state).toBe('saved')
    const affected = deleteKnowledgeBaseBinding(root, 'amazon-seller-a')
    expect(affected).toHaveLength(1)

    const read = readKnowledgeBases(root)
    expect(read.state).toBe('read')
    if (read.state !== 'read') return
    expect(read.bases[0]?.mcpBinding).toMatchObject({
      connectorRemoved: true,
      connectorRemovedReason: 'connector-removed',
    })
    expect(read.bases[0]?.mcpBinding?.connectorRemovedAt).toBeDefined()
  })
})
