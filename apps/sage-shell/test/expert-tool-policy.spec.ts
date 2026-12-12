import { describe, expect, it } from 'vitest'

import { resolveExpertToolPolicy, toolCategoryOf } from '../src/product/experts/expert-tool-policy.js'

describe('T-W4-05 explicit expert tool declarations', () => {
  it('resolves a built-in expert through its registry group, not its title text', () => {
    expect(resolveExpertToolPolicy({ expertId: 'AGT-030' }).profileId).toBe('workspace-authoring')
    expect(resolveExpertToolPolicy({ expertId: 'AGT-049' }).profileId).toBe('full-engineering')
    expect(resolveExpertToolPolicy({ expertId: 'AGT-008' }).profileId).toBe('workspace-authoring')
    expect(resolveExpertToolPolicy({ expertId: 'MGT-001' }).profileId).toBe('read-only-advisory')
  })

  it('does not grant a profile because a title sounds like finance or compliance', () => {
    expect(resolveExpertToolPolicy('AGT-030 跨境财务合规精算').profileId).toBe('workspace-authoring')
    expect(resolveExpertToolPolicy('UNKNOWN-999 财务合规').profileId).toBe('undeclared')
    expect(resolveExpertToolPolicy({ expertId: 'NOPE-1' }).allowedCategories).toEqual([])
  })

  it('uses declared categories exactly and drops unnamed tools', () => {
    const declared = resolveExpertToolPolicy({ declaredCategories: ['read', 'write'] })
    expect(declared.allowedCategories).toEqual(['read', 'write'])
    expect(resolveExpertToolPolicy({ declaredCategories: [] }).profileId).toBe('undeclared')
    expect(toolCategoryOf('read_file')).toBe('read')
    expect(toolCategoryOf('run_command')).toBe('bash')
    expect(toolCategoryOf('mystery_tool')).toBeNull()
  })

  it('resolves a preset id through the shipped bundle table', () => {
    const preset = resolveExpertToolPolicy({ presetId: 'agt-030' })
    expect(preset.profileId).toBe(resolveExpertToolPolicy({ expertId: 'AGT-030' }).profileId)
  })
})
