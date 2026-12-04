/**
 * ADR-0447: the usage alert decision.
 *
 * Owner: the pure decision. Every case below names a distinct way the decision could be wrong,
 * and each one is a failure mode the surface would otherwise show as a confident sentence:
 *  - `null` threshold treated as `0` -> fires "warn at zero" for a user who set nothing;
 *  - "below" instead of "at or below" -> a 25% threshold misses the reading of exactly 25%;
 *  - unavailable reading folded into "clear" -> claims the quota is fine when nothing was read;
 *  - percent recomputed from a caller-supplied number -> a stale percent can fire or hide an alert.
 */
import { describe, expect, it } from 'vitest'

import { decideUsageAlert, usageAlertSentence } from '../src/product/app/desktop/settings/usage-alert.js'

const QUOTA = { remaining: 10, total: 100 }

const readUsage = (plan = QUOTA, resources = QUOTA) =>
  ({ state: 'read' as const, plan, resources })

const readThresholds = (planRemainingPercent: number | null, resourcesRemainingPercent: number | null = null) =>
  ({ state: 'read' as const, planRemainingPercent, resourcesRemainingPercent })

describe('decideUsageAlert', () => {
  it('fires when the remaining share is at the threshold, not only below it', () => {
    // 10 of 100 is exactly 10%. Both sides of the boundary are asserted so "below" cannot pass.
    const at = decideUsageAlert({ usage: readUsage(), thresholds: readThresholds(10) })
    expect(at).toEqual({ state: 'alerting', alerts: [{ quota: 'plan', remainingPercent: 10, thresholdPercent: 10 }] })

    const below = decideUsageAlert({ usage: readUsage(), thresholds: readThresholds(11) })
    expect(below).toEqual({ state: 'alerting', alerts: [{ quota: 'plan', remainingPercent: 10, thresholdPercent: 11 }] })

    const above = decideUsageAlert({ usage: readUsage(), thresholds: readThresholds(9) })
    expect(above).toEqual({ state: 'clear' })
  })

  it('treats a null threshold as "no alert set", which is not the same as 0', () => {
    // An empty quota would fire a 0 threshold. A null threshold must not.
    const empty = { remaining: 0, total: 100 }
    expect(decideUsageAlert({ usage: readUsage(empty), thresholds: readThresholds(0) }))
      .toEqual({ state: 'alerting', alerts: [{ quota: 'plan', remainingPercent: 0, thresholdPercent: 0 }] })
    expect(decideUsageAlert({ usage: readUsage(empty), thresholds: readThresholds(null) }))
      .toEqual({ state: 'clear' })
  })

  it('reports an unavailable reading as unknown rather than clear', () => {
    // The worst possible regression: a missing reading presented as "you are fine".
    const decision = decideUsageAlert({
      usage: { state: 'unavailable', reason: 'usage-provider-unavailable' },
      thresholds: readThresholds(25),
    })
    expect(decision).toEqual({ state: 'unknown', reasons: ['usage-provider-unavailable'] })
  })

  it('reports a clear decision when no threshold is set even if the reading is unavailable', () => {
    // Nothing was asked for, so nothing is unverified. Ordered before the unknown branch.
    expect(decideUsageAlert({
      usage: { state: 'unavailable', reason: 'usage-provider-unavailable' },
      thresholds: readThresholds(null, null),
    })).toEqual({ state: 'clear' })
  })

  it('reports unavailable thresholds as unknown when a quota line was set', () => {
    expect(decideUsageAlert({
      usage: readUsage(),
      thresholds: { state: 'unavailable', reason: 'settings-unavailable' },
    })).toEqual({ state: 'unknown', reasons: ['settings-unavailable'] })
  })

  it('computes the percent from the reading, so a zero total is unknown rather than 0%', () => {
    // total 0 has no percentage. Reporting 0% would fire every threshold and read as "exhausted".
    expect(decideUsageAlert({
      usage: readUsage({ remaining: 0, total: 0 }),
      thresholds: readThresholds(25),
    })).toEqual({ state: 'unknown', reasons: ['usage-quota-unknown:plan'] })
  })

  it('alerts on both quotas independently', () => {
    const decision = decideUsageAlert({
      usage: readUsage({ remaining: 50, total: 100 }, { remaining: 1, total: 100 }),
      thresholds: readThresholds(10, 5),
    })
    expect(decision).toEqual({ state: 'alerting', alerts: [{ quota: 'resources', remainingPercent: 1, thresholdPercent: 5 }] })
  })

  it('clamps a negative balance to 0% and an over-total balance to 100%', () => {
    expect(decideUsageAlert({ usage: readUsage({ remaining: -5, total: 100 }), thresholds: readThresholds(0) }))
      .toEqual({ state: 'alerting', alerts: [{ quota: 'plan', remainingPercent: 0, thresholdPercent: 0 }] })
    expect(decideUsageAlert({ usage: readUsage({ remaining: 150, total: 100 }), thresholds: readThresholds(99) }))
      .toEqual({ state: 'clear' })
  })
})

describe('usageAlertSentence', () => {
  it('names the quota, the reading and the line so the sentence cannot be read as a different quota', () => {
    expect(usageAlertSentence({ quota: 'plan', remainingPercent: 10, thresholdPercent: 25 }))
      .toBe('套餐额度剩余 10%，已达到你设置的 25% 告警线。')
    expect(usageAlertSentence({ quota: 'resources', remainingPercent: 1, thresholdPercent: 5 }))
      .toBe('资源包剩余 1%，已达到你设置的 5% 告警线。')
  })
})
