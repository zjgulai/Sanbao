import { describe, expect, it } from 'vitest'

import { isValidAutomationSchedule } from '../src/base/automation-schedule.js'
import { computeNextScheduleRunAt } from '../src/main/domain/automation-cron.js'
import {
  isAutomationWorkflowRef,
  monthlySampleHint,
  routeAutomationOutcome,
} from '../src/domain/automation-workflow.js'

const REF = {
  workflowSlug: 'user-sentiment-analysis',
  inputs: { productRef: 'B08C1W5N87', reviewWindowDays: 90 },
} as const

const THRESHOLD = { metric: 'negative_ratio_pct', atLeast: 30 } as const

describe('T-W4-04 workflow_ref grammar (E11/E13)', () => {
  it('accepts a reference with inputs and an optional threshold, never a copied definition', () => {
    expect(isAutomationWorkflowRef(REF)).toBe(true)
    expect(isAutomationWorkflowRef({ ...REF, threshold: THRESHOLD })).toBe(true)
    expect(isAutomationWorkflowRef({ ...REF, steps: [] })).toBe(false)
    expect(isAutomationWorkflowRef({ ...REF, workflowSlug: '' })).toBe(false)
    expect(isAutomationWorkflowRef({ ...REF, workflowSlug: 'User Sentiment' })).toBe(false)
    expect(isAutomationWorkflowRef({ ...REF, inputs: { x: null } })).toBe(false)
    expect(isAutomationWorkflowRef({ ...REF, threshold: { metric: 'negative_ratio_pct', atLeast: 0 } })).toBe(false)
    expect(isAutomationWorkflowRef({ ...REF, threshold: { metric: 'negative_ratio_pct', atLeast: 101 } })).toBe(false)
    expect(isAutomationWorkflowRef({ ...REF, threshold: { metric: 'roas', atLeast: 2 } })).toBe(false)
    expect(isAutomationWorkflowRef({ ...REF, threshold: { metric: 'negative_ratio_pct', atLeast: 30, cap: 200 } })).toBe(false)
  })
})

describe('T-W4-04 result routing (A7)', () => {
  it('sends two threshold-less deliveries to 成果 and never to 收件', () => {
    for (let index = 0; index < 2; index += 1) {
      expect(routeAutomationOutcome({ kind: 'delivered', negativeRatioPct: 99 }, undefined)).toEqual({
        deliverable: '成果', inbox: false, runRecord: true, notify: false, charge: true, reason: 'delivered-no-threshold',
      })
    }
  })

  it('creates exactly one 收件 item when a filled threshold is met', () => {
    const routed = routeAutomationOutcome({ kind: 'delivered', negativeRatioPct: 42 }, THRESHOLD)
    expect(routed.deliverable).toBe('成果')
    expect(routed.inbox).toBe(true)
    expect(routed.reason).toBe('threshold-met')
    expect(routeAutomationOutcome({ kind: 'delivered', negativeRatioPct: 10 }, THRESHOLD).inbox).toBe(false)
  })

  it('keeps an unmeasured threshold out of 收件 instead of guessing', () => {
    const routed = routeAutomationOutcome({ kind: 'delivered' }, THRESHOLD)
    expect(routed.inbox).toBe(false)
    expect(routed.notify).toBe(true)
    expect(routed.reason).toBe('threshold-unmeasured')
  })

  it('records but never charges or files a 收件 item for an insufficient sample', () => {
    expect(routeAutomationOutcome({ kind: 'sample_insufficient' }, THRESHOLD)).toEqual({
      deliverable: null, inbox: false, runRecord: true, notify: true, charge: false, reason: 'sample-insufficient',
    })
  })

  it('records a failure and notifies without a deliverable', () => {
    const routed = routeAutomationOutcome({ kind: 'failed', failureCode: 'upstream-timeout' }, THRESHOLD)
    expect(routed.deliverable).toBeNull()
    expect(routed.inbox).toBe(false)
    expect(routed.notify).toBe(true)
    expect(routed.reason).toBe('upstream-timeout')
  })
})

describe('T-W4-04 monthly default hint (E11)', () => {
  it('never hints for monthly or manual', () => {
    expect(monthlySampleHint('monthly', 12)).toBeNull()
    expect(monthlySampleHint('manual', 12)).toBeNull()
  })

  it('hints only for a faster cadence with a real sub-30 last sample', () => {
    expect(monthlySampleHint('weekly', 12)).toContain('样本不足')
    expect(monthlySampleHint('daily', 29)).toContain('上次只有 29 条')
    expect(monthlySampleHint('weekly', 30)).toBeNull()
    expect(monthlySampleHint('weekly', null)).toBeNull()
    expect(monthlySampleHint('weekly', undefined)).toBeNull()
  })

describe('T-W4-04 monthly cadence', () => {
  it('accepts a monthly schedule only for days 1–28 and computes the next tick', () => {
    expect(isValidAutomationSchedule({ kind: 'monthly', day: 1, time: '09:00' })).toBe(true)
    expect(isValidAutomationSchedule({ kind: 'monthly', day: 29, time: '09:00' })).toBe(false)
    expect(isValidAutomationSchedule({ kind: 'monthly', day: 1, time: '9:00' })).toBe(false)
    expect(computeNextScheduleRunAt({ kind: 'monthly', day: 1, time: '09:00', timeZone: 'UTC' }, '2026-12-12T00:00:00.000Z'))
      .toBe('2027-01-01T09:00:00.000Z')
  })
})

})
