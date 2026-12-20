/**
 * 3-Lane Isolated-Context Parallel Expert DAG Coordinator (`SAGE-W2-03`, `ADR-0667`).
 *
 * Caps compound matter fan-out to `MAX_EXPERT_DAG_LANES = 3`, runs ready lanes concurrently
 * via `Promise.all` with deep-frozen context snapshots, per-seat connector isolation, and
 * per-lane `AbortSignal`, strips 100% of intermediate tool chatter, verifies signed artifact
 * receipts, and merges typed `ExpertLaneDeliverable[]` through `mergeExpertLaneDeliverables`.
 */
import {
  resolveActiveConnectorsForExpert,
  type ExpertMatterStage,
  type RegisteredConnectorCandidate,
  type ResolvedExpertConnectorPlan,
} from '../../base/expert-connector-bundles.js'
import {
  MAX_EXPERT_DAG_LANES,
  mergeExpertLaneDeliverables,
  type DeterministicMergeResult,
  type DeterministicMergeThresholds,
  type ExpertLaneDeliverable,
  type ExpertLaneDomain,
  type ExpertLaneRecommendation,
} from '../../domain/deterministic-merger.js'
import {
  issueSignedArtifactReceipt,
  verifySignedArtifactReceipt,
  type SignedArtifactReceipt,
} from '../security/artifact-receipt.js'

export type ExpertDagErrorCode =
  | 'ERR_EXPERT_DAG_LANE_LIMIT_EXCEEDED'
  | 'ERR_EXPERT_DAG_CYCLE_OR_MISSING_DEP'
  | 'ERR_EXPERT_DAG_ABORTED'

export class ExpertDagError extends Error {
  readonly code: ExpertDagErrorCode

  constructor(code: ExpertDagErrorCode, message: string) {
    super(`${code}: ${message}`)
    this.name = 'ExpertDagError'
    this.code = code
  }
}

export interface IsolatedLaneExecutionContext<TShared = Readonly<Record<string, unknown>>> {
  readonly laneId: string
  readonly seatId: string
  readonly domain: ExpertLaneDomain
  readonly objective: string
  readonly sharedSnapshot: TShared
  readonly connectorPlan: ResolvedExpertConnectorPlan
  readonly dependencyDeliverables: readonly ExpertLaneDeliverable[]
  readonly signal: AbortSignal
}

export interface RawExpertLaneOutput {
  readonly summary: string
  readonly recommendation: ExpertLaneRecommendation
  readonly proposedBudgetDeltaPct?: number
  readonly inventoryCoveragePct?: number
  readonly dosDays?: number
  readonly minSafeDosDays?: number
  readonly p0ComplianceVeto?: boolean
  readonly complianceReasons?: readonly string[]
  readonly netMarginPct?: number
  readonly marginFloorPct?: number
  readonly metrics?: Readonly<Record<string, number>>
  readonly artifactPaths?: readonly string[]
  readonly artifactReceipts?: readonly SignedArtifactReceipt[]
  /** Noisy intermediate logs/scratchpad intentionally stripped before returning to coordinator. */
  readonly intermediateToolChatter?: readonly string[]
  readonly rawScratchpad?: string
}

export interface ExpertFanOutLane<TShared = Readonly<Record<string, unknown>>> {
  readonly laneId: string
  readonly seatId: string
  readonly domain: ExpertLaneDomain
  readonly objective: string
  readonly dependsOnLaneIds?: readonly string[]
  readonly timeoutMs?: number
  readonly execute: (ctx: IsolatedLaneExecutionContext<TShared>) => Promise<RawExpertLaneOutput>
}

export interface ExpertDagRunReport {
  readonly mergeResult: DeterministicMergeResult
  readonly laneConnectorPlans: Readonly<Record<string, ResolvedExpertConnectorPlan>>
  readonly laneDurationsMs: Readonly<Record<string, number>>
  readonly failedLanes?: Readonly<Record<string, string>>
  readonly wallClockMs: number
  readonly serialSumMs: number
  readonly strippedToolChatterCount: number
}

function deepFreezeSnapshot<T>(value: T): T {
  const cloned = structuredClone(value)
  const freezeRec = (node: unknown): void => {
    if (node !== null && typeof node === 'object' && !Object.isFrozen(node)) {
      Object.freeze(node)
      for (const child of Object.values(node as Record<string, unknown>)) {
        freezeRec(child)
      }
    }
  }
  freezeRec(cloned)
  return cloned
}

function buildTopologicalWaves<TShared>(lanes: readonly ExpertFanOutLane<TShared>[]): ExpertFanOutLane<TShared>[][] {
  const byId = new Map<string, ExpertFanOutLane<TShared>>()
  for (const lane of lanes) {
    if (byId.has(lane.laneId)) {
      throw new ExpertDagError('ERR_EXPERT_DAG_CYCLE_OR_MISSING_DEP', `duplicate laneId: ${lane.laneId}`)
    }
    byId.set(lane.laneId, lane)
  }
  for (const lane of lanes) {
    for (const dep of lane.dependsOnLaneIds ?? []) {
      if (!byId.has(dep)) {
        throw new ExpertDagError('ERR_EXPERT_DAG_CYCLE_OR_MISSING_DEP', `lane ${lane.laneId} depends on unknown ${dep}`)
      }
    }
  }

  const completed = new Set<string>()
  const remaining = new Map(byId)
  const waves: ExpertFanOutLane<TShared>[][] = []

  while (remaining.size > 0) {
    const ready: ExpertFanOutLane<TShared>[] = []
    for (const lane of remaining.values()) {
      if ((lane.dependsOnLaneIds ?? []).every((dep) => completed.has(dep))) {
        ready.push(lane)
      }
    }
    if (ready.length === 0) {
      throw new ExpertDagError('ERR_EXPERT_DAG_CYCLE_OR_MISSING_DEP', 'dependency cycle in expert DAG lanes')
    }
    waves.push(ready)
    for (const lane of ready) {
      remaining.delete(lane.laneId)
      completed.add(lane.laneId)
    }
  }
  return waves
}

function buildLaneSignal(parentSignal: AbortSignal | undefined, timeoutMs: number | undefined): {
  readonly signal: AbortSignal
  readonly cleanup: () => void
} {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const onParentAbort = (): void => controller.abort(parentSignal?.reason ?? new Error('parent aborted'))

  if (parentSignal !== undefined) {
    if (parentSignal.aborted) controller.abort(parentSignal.reason)
    else parentSignal.addEventListener('abort', onParentAbort, { once: true })
  }
  if (typeof timeoutMs === 'number' && timeoutMs > 0) {
    timer = setTimeout(() => controller.abort(new Error(`lane timeout after ${String(timeoutMs)}ms`)), timeoutMs)
  }

  return {
    signal: controller.signal,
    cleanup() {
      if (timer !== undefined) clearTimeout(timer)
      if (parentSignal !== undefined) parentSignal.removeEventListener('abort', onParentAbort)
    },
  }
}

export async function runExpertDagFanOut<TShared = Readonly<Record<string, unknown>>>(input: {
  readonly lanes: readonly ExpertFanOutLane<TShared>[]
  readonly sharedContext: TShared
  readonly concurrency?: number
  readonly maxLanes?: number
  readonly stage?: ExpertMatterStage
  readonly registeredConnectors?: readonly RegisteredConnectorCandidate[]
  readonly allowedArtifactRoots?: readonly string[]
  readonly receiptSecretKey?: Buffer | string
  readonly mergeThresholds?: DeterministicMergeThresholds
  readonly signal?: AbortSignal
}): Promise<ExpertDagRunReport> {
  const maxLanes = input.maxLanes ?? MAX_EXPERT_DAG_LANES
  if (input.lanes.length === 0 || input.lanes.length > maxLanes) {
    throw new ExpertDagError(
      'ERR_EXPERT_DAG_LANE_LIMIT_EXCEEDED',
      `expected 1..${String(maxLanes)} lanes, received ${String(input.lanes.length)}`,
    )
  }
  if (input.signal?.aborted) {
    throw new ExpertDagError('ERR_EXPERT_DAG_ABORTED', 'expert DAG aborted before start')
  }

  const waves = buildTopologicalWaves(input.lanes)
  const completedById = new Map<string, ExpertLaneDeliverable>()
  const laneConnectorPlans: Record<string, ResolvedExpertConnectorPlan> = {}
  const laneDurationsMs: Record<string, number> = {}
  const failedLanes: Record<string, string> = {}
  let strippedToolChatterCount = 0
  const concurrency = Math.max(1, Math.floor(input.concurrency ?? MAX_EXPERT_DAG_LANES))

  const dagStart = performance.now()

  for (const wave of waves) {
    const settledResults: Array<PromiseSettledResult<ExpertLaneDeliverable>> = new Array(wave.length)
    let nextIdx = 0
    const workerCount = Math.min(concurrency, wave.length)
    const runSingleLane = async (lane: ExpertFanOutLane<TShared>): Promise<ExpertLaneDeliverable> => {
      const missingDep = (lane.dependsOnLaneIds ?? []).find((id) => !completedById.has(id))
      if (missingDep !== undefined) {
        throw new ExpertDagError('ERR_EXPERT_DAG_ABORTED', `lane ${lane.laneId} blocked by failed predecessor ${missingDep}`)
      }
      const connectorPlan = resolveActiveConnectorsForExpert({
        seatId: lane.seatId,
        stage: input.stage ?? 'execution',
        registeredConnectors: input.registeredConnectors ?? [],
      })
      laneConnectorPlans[lane.laneId] = connectorPlan

      const { signal, cleanup } = buildLaneSignal(input.signal, lane.timeoutMs)
      const laneStart = performance.now()
      try {
        if (signal.aborted) {
          throw new ExpertDagError('ERR_EXPERT_DAG_ABORTED', `lane ${lane.laneId} aborted`)
        }
        const depDeliverables = (lane.dependsOnLaneIds ?? []).map((id) => completedById.get(id)!)
        const rawOut = await lane.execute({
          laneId: lane.laneId,
          seatId: lane.seatId,
          domain: lane.domain,
          objective: lane.objective,
          sharedSnapshot: deepFreezeSnapshot(input.sharedContext),
          connectorPlan,
          dependencyDeliverables: depDeliverables,
          signal,
        })

        strippedToolChatterCount += (rawOut.intermediateToolChatter?.length ?? 0) + (rawOut.rawScratchpad ? 1 : 0)

        const receipts: SignedArtifactReceipt[] = []
        for (const existingReceipt of rawOut.artifactReceipts ?? []) {
          if (input.allowedArtifactRoots !== undefined && input.allowedArtifactRoots.length > 0) {
            verifySignedArtifactReceipt({
              filePath: existingReceipt.canonicalPath,
              expectedSha256: existingReceipt.sha256,
              ...(input.receiptSecretKey === undefined
                ? {}
                : { signature: existingReceipt.signature, secretKey: input.receiptSecretKey }),
              allowedRoots: input.allowedArtifactRoots,
            })
          }
          receipts.push(existingReceipt)
        }
        if (
          rawOut.artifactPaths !== undefined
          && rawOut.artifactPaths.length > 0
          && input.allowedArtifactRoots !== undefined
          && input.receiptSecretKey !== undefined
        ) {
          for (const filePath of rawOut.artifactPaths) {
            receipts.push(
              issueSignedArtifactReceipt({
                filePath,
                allowedRoots: input.allowedArtifactRoots,
                secretKey: input.receiptSecretKey,
              }),
            )
          }
        }

        return {
          laneId: lane.laneId,
          seatId: lane.seatId,
          domain: lane.domain,
          summary: rawOut.summary,
          recommendation: rawOut.recommendation,
          ...(rawOut.proposedBudgetDeltaPct === undefined ? {} : { proposedBudgetDeltaPct: rawOut.proposedBudgetDeltaPct }),
          ...(rawOut.inventoryCoveragePct === undefined ? {} : { inventoryCoveragePct: rawOut.inventoryCoveragePct }),
          ...(rawOut.dosDays === undefined ? {} : { dosDays: rawOut.dosDays }),
          ...(rawOut.minSafeDosDays === undefined ? {} : { minSafeDosDays: rawOut.minSafeDosDays }),
          ...(rawOut.p0ComplianceVeto === undefined ? {} : { p0ComplianceVeto: rawOut.p0ComplianceVeto }),
          ...(rawOut.complianceReasons === undefined ? {} : { complianceReasons: [...rawOut.complianceReasons] }),
          ...(rawOut.netMarginPct === undefined ? {} : { netMarginPct: rawOut.netMarginPct }),
          ...(rawOut.marginFloorPct === undefined ? {} : { marginFloorPct: rawOut.marginFloorPct }),
          ...(rawOut.metrics === undefined ? {} : { metrics: { ...rawOut.metrics } }),
          artifactReceipts: receipts,
        }
      } finally {
        laneDurationsMs[lane.laneId] = Number((performance.now() - laneStart).toFixed(2))
        cleanup()
      }
    }

    await Promise.allSettled(
      Array.from({ length: workerCount }, async () => {
        for (;;) {
          const idx = nextIdx
          nextIdx += 1
          if (idx >= wave.length) return
          const settled = await Promise.allSettled([runSingleLane(wave[idx]!)])
          settledResults[idx] = settled[0]!
        }
      }),
    )

    for (let idx = 0; idx < wave.length; idx += 1) {
      const res = settledResults[idx]!
      const lane = wave[idx]!
      if (res.status === 'fulfilled') {
        completedById.set(res.value.laneId, res.value)
      } else {
        failedLanes[lane.laneId] = res.reason instanceof Error ? res.reason.message : String(res.reason)
      }
    }

    if (input.signal?.aborted) {
      throw new ExpertDagError('ERR_EXPERT_DAG_ABORTED', 'expert DAG aborted by parent signal')
    }
  }

  if (completedById.size === 0) {
    const firstErr = Object.values(failedLanes)[0] ?? 'all lanes failed'
    throw new ExpertDagError('ERR_EXPERT_DAG_ABORTED', firstErr)
  }

  const wallClockMs = Number((performance.now() - dagStart).toFixed(2))
  const serialSumMs = Number(
    Object.values(laneDurationsMs).reduce((acc, ms) => acc + ms, 0).toFixed(2),
  )

  return {
    mergeResult: mergeExpertLaneDeliverables([...completedById.values()], input.mergeThresholds),
    laneConnectorPlans,
    laneDurationsMs,
    ...(Object.keys(failedLanes).length === 0 ? {} : { failedLanes }),
    wallClockMs,
    serialSumMs,
    strippedToolChatterCount,
  }
}
