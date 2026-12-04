/**
 * ADR-0447: the usage alert decision — a pure function over the two facts that already exist.
 *
 * Before this file the usage page could store a threshold but nothing ever compared it to a
 * reading, so the page's own copy ("剩余比例低于阈值时 Sage 会提示") was a promise with no
 * mechanism behind it. This is that mechanism, and it is deliberately a pure function:
 *
 *  - It reads no clock, no store, no DOM. The caller passes the reading and the threshold, so the
 *    decision is reproducible and testable without a renderer.
 *  - It never invents a reading. `state: 'unavailable'` on either side yields no alert, because
 *    "the quota is below your threshold" is exactly the claim a missing reading cannot support
 *    (ADR-0439: a missing reading is not zero).
 *  - It returns the *reason* it fired, not just a boolean, so the surface can name which quota
 *    crossed which line instead of showing a bare badge.
 *
 * The threshold semantics are the ones ADR-0446 fixed: `null` means "no alert set" and is NOT the
 * same as `0` ("warn only at zero remaining"). A `null` threshold therefore produces no alert at
 * all, while a `0` threshold fires on a genuinely empty quota.
 */

/** The two alertable quotas, named once so the decision and the copy cannot drift apart. */
export const USAGE_ALERT_QUOTAS = ['plan', 'resources'] as const
export type UsageAlertQuota = (typeof USAGE_ALERT_QUOTAS)[number]

export interface UsageAlert {
  readonly quota: UsageAlertQuota
  /** Rounded remaining share, 0-100. Recomputed here so the caller cannot pass a stale percent. */
  readonly remainingPercent: number
  readonly thresholdPercent: number
}

export type UsageAlertDecision =
  | { readonly state: 'clear' }
  | { readonly state: 'alerting'; readonly alerts: readonly UsageAlert[] }
  /**
   * At least one side could not answer. `plan`/`resources` name the thresholds that are set but
   * could not be checked — the surface must say so rather than imply the quota is fine.
   */
  | { readonly state: 'unknown'; readonly reasons: readonly string[] }

/** A quota's remaining share, or null when the total is not a positive number. */
function remainingPercentOf(quota: { readonly remaining: number, readonly total: number }): number | null {
  if (!Number.isFinite(quota.total) || !Number.isFinite(quota.remaining)) return null
  if (quota.total <= 0) return null
  const percent = (quota.remaining / quota.total) * 100
  if (!Number.isFinite(percent)) return null
  // Clamp to the range a percentage can mean: a negative remaining balance is "0% left", and a
  // remaining above its total is "100% left". Neither is a reason to withhold the alert.
  return Math.min(100, Math.max(0, Math.round(percent)))
}

export interface UsageAlertInput {
  readonly usage:
    | { readonly state: 'read', readonly plan: { readonly remaining: number, readonly total: number }, readonly resources: { readonly remaining: number, readonly total: number } }
    | { readonly state: 'unavailable', readonly reason: string }
  /**
   * `undefined` = the settings read has not answered yet; `null` per key = no alert set. The two
   * are kept apart for the same reason the threshold field keeps them apart.
   */
  readonly thresholds:
    | { readonly state: 'read', readonly planRemainingPercent: number | null, readonly resourcesRemainingPercent: number | null }
    | { readonly state: 'unavailable', readonly reason: string }
}

export function decideUsageAlert(input: UsageAlertInput): UsageAlertDecision {
  const { usage, thresholds } = input

  // No alert is set at all: nothing to check, so this is a clear, not an unknown. Ordered first
  // because it is the common case and must not be reported as a missing reading.
  if (thresholds.state === 'read'
    && thresholds.planRemainingPercent === null
    && thresholds.resourcesRemainingPercent === null) {
    return { state: 'clear' }
  }

  if (usage.state === 'unavailable' || thresholds.state === 'unavailable') {
    const reasons: string[] = []
    if (usage.state === 'unavailable') reasons.push(usage.reason)
    if (thresholds.state === 'unavailable') reasons.push(thresholds.reason)
    return { state: 'unknown', reasons }
  }

  const alerts: UsageAlert[] = []
  const pairs: ReadonlyArray<readonly [UsageAlertQuota, number | null, { readonly remaining: number, readonly total: number }]> = [
    ['plan', thresholds.planRemainingPercent, usage.plan],
    ['resources', thresholds.resourcesRemainingPercent, usage.resources],
  ]
  for (const [quota, thresholdPercent, reading] of pairs) {
    // A null threshold is "no alert set" — never "alert at zero", which is the 0 case below.
    if (thresholdPercent === null) continue
    const remainingPercent = remainingPercentOf(reading)
    // A quota whose total is unknown cannot be compared. It is not a clear reading, so it is
    // reported by name instead of being folded into silence.
    if (remainingPercent === null) return { state: 'unknown', reasons: [`usage-quota-unknown:${quota}`] }
    // "At or below" — a threshold of 25 must fire at exactly 25, not only at 24.
    if (remainingPercent <= thresholdPercent) alerts.push({ quota, remainingPercent, thresholdPercent })
  }
  return alerts.length === 0 ? { state: 'clear' } : { state: 'alerting', alerts }
}

/** The surface's own words for one alert. One home for the sentence, so both the page and the
 *  sidebar badge read the same fact the same way. */
export function usageAlertSentence(alert: UsageAlert): string {
  const name = alert.quota === 'plan' ? '套餐额度' : '资源包'
  return `${name}剩余 ${String(alert.remainingPercent)}%，已达到你设置的 ${String(alert.thresholdPercent)}% 告警线。`
}
