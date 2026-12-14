/**
 * T-W4-04 (E11–E15 / A7): the local `workflow_ref` contract and the run-routing state machine.
 *
 * A `workflow_ref` stores a reference, its inputs and an **optional** threshold. It never copies
 * the workflow definition, never carries a per-run cost cap, and has no default threshold:
 * "not filled" means "do not monitor", not "use 0".
 *
 * Result routing (E12):
 *   normal delivery          -> 成果 + run record, no 收件
 *   threshold filled + hit   -> 成果 + run record + one 收件 item
 *   sample insufficient      -> run record + notification only, no charge, no 收件
 *   failed                   -> run record + notification only
 *
 * Pure module: no node/electron/react imports, safe for main, appservice and the renderer.
 */

export type AutomationContentKind = 'playbook_ref' | 'workflow_ref'

/** The one metric this cycle can watch. A new metric is a new explicit member, not a free string. */
export type AutomationThresholdMetric = 'negative_ratio_pct'

export interface AutomationWorkflowThreshold {
  readonly metric: AutomationThresholdMetric
  /** Percentage points, 0 < atLeast <= 100. */
  readonly atLeast: number
}

export interface AutomationWorkflowRef {
  /** Stable catalogue slug, e.g. `user-sentiment-analysis`. */
  readonly workflowSlug: string
  /** The inputs the workflow needs; bounded scalars only. */
  readonly inputs: Readonly<Record<string, string | number | boolean>>
  /** Absent means "not filled" and therefore "do not monitor". */
  readonly threshold?: AutomationWorkflowThreshold
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/u
const MAX_INPUT_KEYS = 20
const MAX_INPUT_TEXT = 512

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isAutomationWorkflowThreshold(value: unknown): value is AutomationWorkflowThreshold {
  if (!isPlainRecord(value)) return false
  const keys = Object.keys(value)
  if (keys.length !== 2 || !keys.includes('metric') || !keys.includes('atLeast')) return false
  if (value.metric !== 'negative_ratio_pct') return false
  return typeof value.atLeast === 'number' && Number.isFinite(value.atLeast)
    && value.atLeast > 0 && value.atLeast <= 100
}

export function isAutomationWorkflowRef(value: unknown): value is AutomationWorkflowRef {
  if (!isPlainRecord(value)) return false
  const keys = Object.keys(value)
  if (!keys.every((key) => key === 'workflowSlug' || key === 'inputs' || key === 'threshold')) return false
  if (typeof value.workflowSlug !== 'string' || !SLUG_RE.test(value.workflowSlug)) return false
  if (!isPlainRecord(value.inputs)) return false
  const inputKeys = Object.keys(value.inputs)
  if (inputKeys.length > MAX_INPUT_KEYS) return false
  for (const key of inputKeys) {
    if (key === '' || key.length > 64) return false
    const entry = value.inputs[key]
    if (typeof entry === 'string') {
      if (entry.length > MAX_INPUT_TEXT) return false
    } else if (typeof entry === 'number') {
      if (!Number.isFinite(entry)) return false
    } else if (typeof entry !== 'boolean') {
      return false
    }
  }
  if (value.threshold !== undefined && !isAutomationWorkflowThreshold(value.threshold)) return false
  return true
}

/** Copy the accepted shape so a caller's later mutation cannot change what was validated. */
export function freezeAutomationWorkflowRef(value: AutomationWorkflowRef): AutomationWorkflowRef {
  return {
    workflowSlug: value.workflowSlug,
    inputs: { ...value.inputs },
    ...(value.threshold === undefined ? {} : { threshold: { ...value.threshold } }),
  }
}

export type AutomationRunResultKind = 'delivered' | 'sample_insufficient' | 'failed'

export interface AutomationRunResult {
  readonly kind: AutomationRunResultKind
  /** Present only for a delivered run that measured the metric. */
  readonly negativeRatioPct?: number
  /** A failed run keeps its code for the run record. */
  readonly failureCode?: string
}

export type AutomationDeliverableRoute = '成果' | null

export interface AutomationRouting {
  /** The delivered artifact goes to 成果; a non-delivery has no 成果 entry. */
  readonly deliverable: AutomationDeliverableRoute
  /** True only when a filled threshold was actually met. */
  readonly inbox: boolean
  /** Every firing writes one run row, including a failure. */
  readonly runRecord: true
  /** Insufficient sample / failure notify the user; a normal delivery does not. */
  readonly notify: boolean
  /** Insufficient sample is never charged (A4 / A7). */
  readonly charge: boolean
  readonly reason: string
}

/**
 * E12 three-way routing. A threshold that was not filled can never produce an 收件 item, even
 * when the measured ratio is high: no threshold means "do not monitor".
 */
export function routeAutomationOutcome(
  result: AutomationRunResult,
  threshold: AutomationWorkflowThreshold | undefined,
): AutomationRouting {
  if (result.kind === 'sample_insufficient') {
    return { deliverable: null, inbox: false, runRecord: true, notify: true, charge: false, reason: 'sample-insufficient' }
  }
  if (result.kind === 'failed') {
    return { deliverable: null, inbox: false, runRecord: true, notify: true, charge: false, reason: result.failureCode ?? 'run-failed' }
  }
  if (threshold === undefined) {
    return { deliverable: '成果', inbox: false, runRecord: true, notify: false, charge: true, reason: 'delivered-no-threshold' }
  }
  const ratio = result.negativeRatioPct
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) {
    // A threshold was filled but the run reported no measurable ratio: this is a comparison
    // that could not be made, so it must not pretend the threshold was reached.
    return { deliverable: '成果', inbox: false, runRecord: true, notify: true, charge: true, reason: 'threshold-unmeasured' }
  }
  return ratio >= threshold.atLeast
    ? { deliverable: '成果', inbox: true, runRecord: true, notify: true, charge: true, reason: 'threshold-met' }
    : { deliverable: '成果', inbox: false, runRecord: true, notify: false, charge: true, reason: 'threshold-not-met' }
}

/**
 * E11 frequency hint. Only a cadence **more frequent than monthly** can run short of 30 reviews,
 * and only when the last real run said so. A null sample is unknown, never "0".
 */
export function monthlySampleHint(scheduleKind: string, lastSampleSize: number | null | undefined): string | null {
  if (lastSampleSize === null || lastSampleSize === undefined) return null
  if (!Number.isSafeInteger(lastSampleSize) || lastSampleSize < 0) return null
  if (scheduleKind === 'monthly' || scheduleKind === 'manual') return null
  if (lastSampleSize >= 30) return null
  return `上次只有 ${String(lastSampleSize)} 条有效评论；比每月更频繁可能样本不足，建议保持每月一次。`
}
