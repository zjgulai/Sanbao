/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import {
  accessTierText,
  accessTiersOf,
  KnowledgeOwnershipGroups,
  ownershipOf,
  readableOnly,
} from '../../src/product/app/desktop/knowledge/knowledge-ownership-view.js'
import type { DesktopKnowledgeBase } from '../../src/product/app/desktop/client/client.js'

const mounted: Array<() => void> = []
afterEach(() => {
  mounted.splice(0).forEach((dispose) => { dispose() })
})

function base(overrides: Partial<DesktopKnowledgeBase>): DesktopKnowledgeBase {
  return {
    baseId: 'kb', name: '知识库', scope: 'user', workspaceRefs: [], documentCount: 0,
    updatedAt: '2026-12-12T00:00:00Z', path: '/knowledge/base', ...overrides,
  }
}

describe('T-W4-05 knowledge centre six layers', () => {
  it('maps the local user/workspace scopes to 我的/组织 and prefers a declared scope', () => {
    expect(ownershipOf(base({ scope: 'user' }))).toBe('personal')
    expect(ownershipOf(base({ scope: 'workspace' }))).toBe('org')
    expect(ownershipOf(base({ ownershipScope: 'business_domain' }))).toBe('business_domain')
    expect(ownershipOf(base({ mcpBinding: { ownershipScope: 'company' } as never }))).toBe('company')
  })

  it('keeps the official package read-only and the personal base writable', () => {
    const pack = base({ ownershipScope: 'sage_pack' })
    expect(readableOnly(pack)).toBe(true)
    expect(accessTiersOf(pack)).toEqual(['retrieve', 'cite_external'])
    expect(accessTierText(pack)).toBe('可检索 · 可引用')
    expect(accessTiersOf(base({ scope: 'user' }))).toEqual(['retrieve', 'cite_external', 'write'])
  })

  it('renders all six layers in the fixed order with only real bases inside', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(createElement(KnowledgeOwnershipGroups, {
        bases: [
          base({ baseId: 'p', name: '我的库', scope: 'user' }),
          base({ baseId: 'o', name: '组织库', scope: 'workspace' }),
          base({ baseId: 's', name: 'Sage 知识包', ownershipScope: 'sage_pack' }),
        ],
        renderBase: (item) => createElement('div', { key: item.baseId, 'data-kb': item.baseId }, item.name),
      }))
    })
    mounted.push(() => { act(() => { root.unmount() }); container.remove() })
    const layers = [...container.querySelectorAll('[data-ownership-layer]')].map((node) => node.getAttribute('data-ownership-layer'))
    expect(layers).toEqual(['personal', 'org', 'business_domain', 'business_scenario', 'company', 'sage_pack'])
    expect(container.querySelector('[data-ownership-layer="personal"] [data-kb="p"]')).not.toBeNull()
    expect(container.querySelector('[data-ownership-layer="org"] [data-kb="o"]')).not.toBeNull()
    expect(container.querySelector('[data-ownership-layer="business_domain"]')?.textContent).toContain('暂无')
    expect(container.querySelector('[data-ownership-layer="sage_pack"]')?.textContent).toContain('官方只读')
    expect(container.querySelector('[data-ownership-layer="sage_pack"] [data-kb="s"]')).not.toBeNull()
  })
})
