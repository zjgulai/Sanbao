import { describe, expect, it } from 'vitest'

import { resolveExpertToolPolicy, toolCategoryOf } from '../src/product/experts/expert-tool-policy.js'
import { COLD_START_CLEANROOM_SKILL_BODIES } from '../src/product/experts/preset-skill-bodies.js'
import { resolveBuiltinSeatPolicy, resolveSeatRuntimeToolCategories } from '../src/base/expert-tool-policy-core.js'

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

  it('allows every clean-room skill requiredCalculators for every seat without opening write/edit/bash to read-only seats', () => {
    const skills = Object.entries(COLD_START_CLEANROOM_SKILL_BODIES)
    expect(skills).toHaveLength(71)
    for (const [skillId, descriptor] of skills) {
      for (const seat of descriptor.seats) {
        const policy = resolveBuiltinSeatPolicy(seat)
        expect(policy.profileId, `${skillId}/${seat}`).not.toBe('undeclared')
        for (const calculator of descriptor.requiredCalculators) {
          expect(
            policy.allowedCategories,
            `${skillId}/${seat} requires ${calculator}`,
          ).toContain(calculator)
        }
      }
    }

    // AGT-006/007/009 (workspace-authoring) and AGT-044 (read-only-advisory) must receive the calculators.
    for (const seat of ['AGT-006', 'AGT-007', 'AGT-009', 'AGT-044']) {
      const categories = resolveSeatRuntimeToolCategories(seat)
      expect(categories, seat).toEqual(expect.arrayContaining([
        'gross_margin_breakeven_roas',
        'first_leg_dimensional_freight',
        'listing_compliance_threshold',
        'tiered_1688_procurement_quote',
      ]))
    }

    // High-risk categories stay denied for read-only advisory seats even after calculator expansion.
    const advisory = resolveExpertToolPolicy({ expertId: 'AGT-044' })
    expect(advisory.profileId).toBe('read-only-advisory')
    for (const denied of ['write', 'edit', 'bash']) {
      expect(advisory.allowedCategories).not.toContain(denied)
    }
    expect(resolveBuiltinSeatPolicy('MGT-001').allowedCategories).not.toContain('write')
    expect(resolveBuiltinSeatPolicy('MGT-001').allowedCategories).not.toContain('edit')
    expect(resolveBuiltinSeatPolicy('MGT-001').allowedCategories).not.toContain('bash')
    // Authoring seats gain calculators but still refuse terminal execution.
    expect(resolveBuiltinSeatPolicy('AGT-006').allowedCategories).toContain('write')
    expect(resolveBuiltinSeatPolicy('AGT-006').allowedCategories).not.toContain('bash')
    expect(toolCategoryOf('write')).toBe('write')
    expect(toolCategoryOf('bash')).toBe('bash')
  })
})
