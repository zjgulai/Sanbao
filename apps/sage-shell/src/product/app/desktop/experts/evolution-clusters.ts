/** A16 (ADR-0501): pure failure clustering over the Playbook run ledger.
 *
 *  Only the device-local run records already on `state.playbookRuns` are read — no route, no
 *  store. Coverage is therefore explicit: the ledger keeps the newest 512 runs, so a cluster
 *  count is "within the retained window", never "all time". Failed steps without a recorded
 *  reason still cluster (under one honest key) instead of disappearing.
 */
import type { DesktopPlaybookRun } from '../client/client.js'

export interface EvolutionClusterSample {
  readonly runRef: string
  readonly playbookName: string
  readonly ordinal: number
  readonly expertRef: string | null
  readonly endedAt: string | null
}

export interface EvolutionCluster {
  /** The step's recorded failure reason (or the honest placeholder for a missing one). */
  readonly reason: string
  readonly count: number
  readonly latestAt: string | null
  /** Newest-first, bounded — enough to inspect the failure, not a full listing. */
  readonly samples: readonly EvolutionClusterSample[]
}

export interface EvolutionClusterReport {
  readonly clusters: readonly EvolutionCluster[]
  readonly runsScanned: number
  readonly failedSteps: number
  /** Clusters beyond the display cap; named so the list never implies completeness. */
  readonly omittedClusters: number
}

const MAX_CLUSTERS = 20
const MAX_SAMPLES = 5
const UNRECORDED_REASON = '原因未记录'

export function clusterPlaybookFailures(runs: readonly DesktopPlaybookRun[]): EvolutionClusterReport {
  const buckets = new Map<string, { count: number, latestAt: string | null, samples: EvolutionClusterSample[] }>()
  let failedSteps = 0
  for (const run of runs) {
    for (const step of run.steps ?? []) {
      if (step.status !== 'failed') continue
      failedSteps += 1
      const reason = step.reason === null || step.reason.trim() === '' ? UNRECORDED_REASON : step.reason.trim().slice(0, 200)
      const at = step.endedAt ?? run.startedAt
      const bucket = buckets.get(reason) ?? { count: 0, latestAt: null, samples: [] }
      bucket.count += 1
      if (at !== null && (bucket.latestAt === null || at > bucket.latestAt)) bucket.latestAt = at
      bucket.samples.push({
        runRef: run.runRef,
        playbookName: run.playbookName,
        ordinal: step.ordinal,
        expertRef: step.expertRef,
        endedAt: step.endedAt,
      })
      buckets.set(reason, bucket)
    }
  }
  const all = [...buckets.entries()]
    .map(([reason, bucket]): EvolutionCluster => ({
      reason,
      count: bucket.count,
      latestAt: bucket.latestAt,
      samples: bucket.samples
        .sort((left, right) => (right.endedAt ?? '') < (left.endedAt ?? '') ? -1 : (right.endedAt ?? '') > (left.endedAt ?? '') ? 1 : 0)
        .slice(0, MAX_SAMPLES),
    }))
    .sort((left, right) => right.count - left.count
      || (right.latestAt ?? '').localeCompare(left.latestAt ?? ''))
  return {
    clusters: all.slice(0, MAX_CLUSTERS),
    runsScanned: runs.length,
    failedSteps,
    omittedClusters: Math.max(0, all.length - MAX_CLUSTERS),
  }
}

export type EvolutionSignalKind =
  | 'playbook-step'
  | 'turn-error'
  | 'tool-rejected'
  | 'feedback-negative'
  | 'user-reedit'

export type RecommendedCarrier = 'memory' | 'workspace-rule' | 'skill-md' | 'model-routing'

export interface MultiSourceSignalEvent {
  readonly kind: EvolutionSignalKey
  readonly reason: string
  readonly refId: string
  readonly at: string | null
}
type EvolutionSignalKey = EvolutionSignalKind

export interface EnrichedEvolutionCluster {
  readonly clusterKey: string
  readonly signalKind: EvolutionSignalKind
  readonly recommendedCarrier: RecommendedCarrier
  readonly count: number
  readonly latestAt: string | null
  readonly sampleRefs: readonly string[]
}

function recommendCarrierFor(kind: EvolutionSignalKind, reason: string): RecommendedCarrier {
  if (kind === 'turn-error' && /timeout|rate[-_]?limit|429|503|quota|vision|modality/iu.test(reason)) {
    return 'model-routing'
  }
  if (kind === 'tool-rejected') return 'workspace-rule'
  if (kind === 'playbook-step') return 'skill-md'
  return 'memory'
}

/** A25: Aggregate multi-source failure/friction signals beyond Playbook steps alone. */
export function clusterMultiSourceEvolutionSignals(input: {
  readonly playbookRuns?: readonly DesktopPlaybookRun[]
  readonly extraSignals?: readonly MultiSourceSignalEvent[]
}): readonly EnrichedEvolutionCluster[] {
  const buckets = new Map<string, { kind: EvolutionSignalKind; reason: string; count: number; latestAt: string | null; refs: string[] }>()
  const push = (kind: EvolutionSignalKind, rawReason: string, refId: string, at: string | null) => {
    const reason = rawReason.trim() === '' ? UNRECORDED_REASON : rawReason.trim().slice(0, 160)
    const key = `${kind}:${reason}`
    const b = buckets.get(key) ?? { kind, reason, count: 0, latestAt: null, refs: [] }
    b.count += 1
    if (at !== null && (b.latestAt === null || at > b.latestAt)) b.latestAt = at
    if (b.refs.length < MAX_SAMPLES && !b.refs.includes(refId)) b.refs.push(refId)
    buckets.set(key, b)
  }

  for (const run of input.playbookRuns ?? []) {
    for (const step of run.steps ?? []) {
      if (step.status !== 'failed') continue
      push('playbook-step', step.reason ?? '', `${run.runRef}#${String(step.ordinal)}`, step.endedAt ?? run.startedAt)
    }
  }
  for (const sig of input.extraSignals ?? []) {
    push(sig.kind, sig.reason, sig.refId, sig.at)
  }

  return [...buckets.entries()]
    .map(([clusterKey, b]): EnrichedEvolutionCluster => ({
      clusterKey,
      signalKind: b.kind,
      recommendedCarrier: recommendCarrierFor(b.kind, b.reason),
      count: b.count,
      latestAt: b.latestAt,
      sampleRefs: b.refs,
    }))
    .sort((a, b) => b.count - a.count || (b.latestAt ?? '').localeCompare(a.latestAt ?? ''))
    .slice(0, MAX_CLUSTERS)
}
