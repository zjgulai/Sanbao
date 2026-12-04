import { describe, expect, it } from 'vitest'
import { classifyPlanOutcome } from '../src/product/app/desktop/session/plans.js'

describe('classifyPlanOutcome (B5-B4a)', () => {
  it('classifies state=ok with planId as ok without requiring a redundant plans status payload', () => {
    expect(classifyPlanOutcome({ state: 'ok', planId: 'plan-1' })).toEqual({
      kind: 'ok',
      planId: 'plan-1',
    })
  })

  it('classifies missing planId or non-ok state as unknown and preserves determinate refusals', () => {
    expect(classifyPlanOutcome({ state: 'ok' })).toEqual({ kind: 'unknown' })
    expect(classifyPlanOutcome({ state: 'refused', code: 'plan-title-invalid' })).toEqual({
      kind: 'refused',
      code: 'plan-title-invalid',
    })
  })
})
