import { describe, expect, it } from 'vitest'

import {
  canAccessKnowledge,
  deniedEvidenceSentence,
  effectiveAccessTiers,
  OWNERSHIP_LAYER_LABELS,
  redactKnowledgeHits,
} from '../src/domain/knowledge-access.js'

const ACTOR = {
  userId: 'u-1',
  orgIds: ['org-a'],
  businessDomainIds: ['domain-1'],
  businessScenarioIds: ['scenario-1'],
  companyIds: ['company-1'],
} as const

function base(scope: 'personal' | 'org' | 'business_domain' | 'business_scenario' | 'company' | 'sage_pack', ownerId: string) {
  return { scope, ownerId, accessTiers: ['retrieve', 'cite_external', 'write'] as const }
}

describe('T-W4-05 six ownership layers (WP11 / A9)', () => {
  it('orders the six layers and labels them in seller language', () => {
    expect(Object.values(OWNERSHIP_LAYER_LABELS)).toEqual(['我的', '组织', '业务域', '业务场景', '公司', 'Sage 知识包'])
  })

  it('never bubbles a personal base into an org or a domain', () => {
    expect(canAccessKnowledge(ACTOR, base('personal', 'u-1'))).toBe(true)
    expect(canAccessKnowledge(ACTOR, base('personal', 'u-2'))).toBe(false)
    expect(canAccessKnowledge(ACTOR, base('org', 'org-a'))).toBe(true)
    expect(canAccessKnowledge(ACTOR, base('org', 'org-b'))).toBe(false)
  })

  it('keeps business domains and scenarios isolated from each other and from the org', () => {
    expect(canAccessKnowledge(ACTOR, base('business_domain', 'domain-1'))).toBe(true)
    expect(canAccessKnowledge(ACTOR, base('business_domain', 'domain-2'))).toBe(false)
    expect(canAccessKnowledge(ACTOR, base('business_scenario', 'scenario-1'))).toBe(true)
    expect(canAccessKnowledge(ACTOR, base('business_scenario', 'scenario-2'))).toBe(false)
    // An org grant is not a domain grant.
    expect(canAccessKnowledge({ ...ACTOR, businessDomainIds: [] }, base('business_domain', 'domain-1'))).toBe(false)
    expect(canAccessKnowledge({ ...ACTOR, businessScenarioIds: [] }, base('business_scenario', 'scenario-1'))).toBe(false)
  })

  it('treats the official Sage package as readable and never writable', () => {
    expect(canAccessKnowledge(ACTOR, base('sage_pack', 'sage_pack'))).toBe(true)
    expect(effectiveAccessTiers(base('sage_pack', 'sage_pack'))).toEqual(['retrieve', 'cite_external'])
    expect(effectiveAccessTiers(base('personal', 'u-1'))).toEqual(['retrieve', 'cite_external', 'write'])
  })

  it('reports denied evidence as a count with zero excerpt leakage', () => {
    const hits = [
      { docId: 'd1', docTitle: '有权文档', excerpt: '可见原文一', allowed: true },
      { docId: 'd2', docTitle: '无权文档', excerpt: '绝密原文二', allowed: false },
      { docId: 'd3', docTitle: '另一份无权文档', excerpt: '绝密原文三', allowed: false },
    ]
    const redacted = redactKnowledgeHits(hits)
    expect(redacted.deniedCount).toBe(2)
    expect(redacted.deniedSentence).toBe('有 2 条你无权查看的依据')
    expect(redacted.visible.map((hit) => hit.docId)).toEqual(['d1'])
    const serialized = JSON.stringify(redacted)
    expect(serialized).not.toContain('绝密原文二')
    expect(serialized).not.toContain('绝密原文三')
    expect(deniedEvidenceSentence(0)).toBeNull()
  })
})
