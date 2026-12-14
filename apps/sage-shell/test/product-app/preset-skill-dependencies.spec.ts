import { describe, expect, it } from 'vitest'

import { presetSkillCatalog } from '../../src/product/app/desktop/extensions/preset-skills.js'
import { buildPresetSkillDependencies } from '../../src/product/app/desktop/extensions/preset-skill-dependencies.js'
import type { PresetSkill } from '../../src/product/app/desktop/extensions/preset-skills.js'

const skill: PresetSkill = {
  id: 'ecommerce-quarterly-strategy',
  title: '电商季度战略',
  summary: '季度复盘',
  hasSop: true,
  source: 'builtin',
  purpose: '跨境岗位技能',
  hasBody: true,
  experts: [{ id: 'AGT-001', alias: '衡远', title: '经营目标与资源统筹', group: '经营与组织' }],
}

const readout = (bindings: readonly unknown[]) => ({
  state: 'read' as const,
  bases: [],
  expertKnowledgeBindings: bindings,
} as never)

describe('T-W2-04 skill dependency declarations (EVO-R050)', () => {
  it('keeps a recommended but unconfigured connector as a blocking declaration', () => {
    const model = buildPresetSkillDependencies(skill, {
      readoutKnowledge: readout([{
        expertId: 'AGT-001', baseId: null, serverName: 'amazon-seller', displayName: 'Amazon Seller Central',
        role: 'primary', enabled: true, origin: 'recommended', configured: false,
      }]),
      mcpServers: [],
      mcpCatalogRead: true,
    })
    expect(model.blocked).toBe(true)
    expect(model.declared).toBe(true)
    expect(model.items).toContainEqual(expect.objectContaining({
      kind: 'connector', label: 'Amazon Seller Central', state: 'missing', connectorRef: 'amazon-seller',
    }))
  })

  it('marks a mounted connector ready and an unread catalog unverified — never ready by assumption', () => {
    const binding = {
      expertId: 'AGT-001', baseId: null, serverName: 'amazon-seller', displayName: 'Amazon Seller Central',
      role: 'primary' as const, enabled: true, origin: 'recommended' as const, configured: true,
    }
    const ready = buildPresetSkillDependencies(skill, {
      readoutKnowledge: readout([binding]),
      mcpServers: [{ id: 'srv-1', serverName: 'amazon-seller', transport: 'streamable-http', state: 'mounted', tools: ['search_orders'] } as never],
      mcpCatalogRead: true,
    })
    expect(ready.blocked).toBe(false)
    expect(ready.items).toContainEqual(expect.objectContaining({ state: 'ready', detail: '已就绪 · 1 个工具可用' }))

    const unread = buildPresetSkillDependencies(skill, {
      readoutKnowledge: readout([binding]),
      mcpCatalogRead: false,
    })
    expect(unread.blocked).toBe(false)
    expect(unread.items).toContainEqual(expect.objectContaining({ state: 'unverified' }))
  })

  it('declares only the built-in tool classes when no expert declares a knowledge or connector', () => {
    const model = buildPresetSkillDependencies(skill, { readoutKnowledge: readout([]), mcpCatalogRead: true })
    expect(model.declared).toBe(false)
    expect(model.blocked).toBe(false)
    expect(model.items.some((item) => item.kind === 'tool' && item.id === 'tool:builtin')).toBe(true)
    expect(model.items.some((item) => item.kind === 'connector' || item.kind === 'knowledge')).toBe(false)
  })

  it('separates source, purpose and body availability in the preset catalogue', () => {
    const catalog = presetSkillCatalog()
    const withBody = catalog.byId.get('ecommerce-quarterly-strategy')
    const declaration = catalog.byId.get('p2s-agentrouter-kg-guided')
    expect(withBody).toMatchObject({ source: 'builtin', purpose: '跨境岗位技能', hasBody: true })
    expect(declaration).toMatchObject({ source: 'builtin', purpose: '跨境岗位技能', hasBody: false })
  })
})
