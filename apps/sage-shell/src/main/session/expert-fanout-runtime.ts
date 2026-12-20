/**
 * Production entry for the isolated-context Multi-Expert Parallel Fan-out (`SAGE-W2-03`, `ADR-0667`, `TKT-F2-02`).
 *
 * `dispatch_expert` business actions and multi-expert sub-runs route here:
 * branches are grouped into parallel topological stages, executed concurrently with bounded
 * concurrency (`concurrency = 3` default), `Promise.allSettled`, and an independent
 * `AbortController` per branch so single-branch failures or `[暂停此分支]` pause/cancel
 * operations never abort or fail sibling branches.
 */
import {
  resolveActiveConnectorsForExpert,
  type ExpertMatterStage,
  type RegisteredConnectorCandidate,
  type ResolvedExpertConnectorPlan,
} from '../../base/expert-connector-bundles.js'
import { isRecord } from '../../base/record.js'
import {
  mergeExpertLaneDeliverables,
  type DeterministicMergeThresholds,
  type ExpertLaneDeliverable,
  type ExpertLaneDomain,
  type ExpertLaneRecommendation,
} from '../../domain/deterministic-merger.js'
import { EXPERT_PRESET_BUNDLES } from '../../product/experts/expert-skill-bundles.js'
import {
  issueSignedArtifactReceipt,
  verifySignedArtifactReceipt,
  type SignedArtifactReceipt,
} from '../security/artifact-receipt.js'
import {
  ExpertDagError,
  type ExpertDagRunReport,
} from './expert-dag-coordinator.js'
import {
  DEFAULT_EXPERT_FANOUT_CONCURRENCY,
  createExpertFanOutScheduleController,
  formatTabularDurationMs,
  type ExpertFanOutBranchResult,
  type ExpertFanOutBranchTask,
  type ExpertFanOutLiveBranchView,
  type ExpertFanOutStageSummary,
} from './expert-fanout-scheduler.js'

export const MAX_EXPERT_FANOUT_BRANCHES = 12

export interface ExpertFanOutLaneInput {
  readonly seatId: string
  readonly objective: string
  readonly domain: ExpertLaneDomain
  readonly branchId?: string
  readonly stageIndex?: number
  readonly dependsOnBranchIds?: readonly string[]
  readonly timeoutMs?: number
}

export interface ExpertLaneDispatchOutcome {
  readonly ok: boolean
  readonly code?: string
  readonly subSessionId?: string
  readonly summary?: string
  readonly recommendation?: ExpertLaneRecommendation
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
  readonly intermediateToolChatter?: readonly string[]
  readonly rawScratchpad?: string
}

export interface ExpertFanOutRuntimeDeps {
  readonly dispatchLane: (input: {
    readonly laneId: string
    readonly branchId: string
    readonly seatId: string
    readonly objective: string
    readonly domain: ExpertLaneDomain
    readonly stageIndex: number
    readonly dependencyDeliverables: readonly ExpertLaneDeliverable[]
    readonly sharedSnapshot: Readonly<Record<string, unknown>>
    readonly bindSubSession: (subSessionId: string) => void
    readonly signal: AbortSignal
  }) => Promise<ExpertLaneDispatchOutcome>
  readonly onBranchAborted?: (input: {
    readonly branchId: string
    readonly action: 'paused' | 'cancelled'
    readonly subSessionId: string | null
  }) => void
  readonly concurrency?: number
  readonly maxBranches?: number
  readonly stage?: ExpertMatterStage
  readonly registeredConnectors?: readonly RegisteredConnectorCandidate[]
  readonly allowedArtifactRoots?: readonly string[]
  readonly receiptSecretKey?: Buffer | string
  readonly mergeThresholds?: DeterministicMergeThresholds
  readonly nextReceiptId?: () => string
}

export type ExpertFanOutOutcome =
  | {
    readonly ok: true
    readonly receiptId: string
    readonly report: ExpertDagRunReport
    readonly overallDecision: ExpertDagRunReport['mergeResult']['overallDecision']
    readonly branches: readonly ExpertFanOutBranchResult<ExpertLaneDeliverable>[]
    readonly stages: readonly ExpertFanOutStageSummary<ExpertLaneDeliverable>[]
    readonly wallClockMs: number
    readonly durationTabular: string
  }
  | {
    readonly ok: false
    readonly code: string
    readonly branches?: readonly ExpertFanOutBranchResult<ExpertLaneDeliverable>[]
    readonly stages?: readonly ExpertFanOutStageSummary<ExpertLaneDeliverable>[]
    readonly wallClockMs?: number
    readonly durationTabular?: string
  }

export interface ExpertFanOutRuntime {
  run(input: {
    readonly matterRef: string
    readonly workspaceRoot: string
    readonly lanes: readonly ExpertFanOutLaneInput[]
    readonly sharedContext?: Readonly<Record<string, unknown>>
    readonly concurrency?: number
    readonly signal?: AbortSignal
  }): Promise<ExpertFanOutOutcome>
  pauseBranch(branchId: string): boolean
  cancelBranch(branchId: string): boolean
  getBranchResult(branchId: string): ExpertFanOutBranchResult<ExpertLaneDeliverable> | undefined
  listBranches(): readonly ExpertFanOutLiveBranchView[]
}

const SEAT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/u
const BRANCH_ID_RE = /^[A-Za-z0-9_:-]{1,96}$/u
const LANE_DOMAINS: readonly ExpertLaneDomain[] = [
  'ad_growth', 'supply_inventory', 'creative_compliance', 'finance_margin', 'channel_ops',
]
const RECOMMENDATIONS: readonly ExpertLaneRecommendation[] = [
  'scale_up', 'hold', 'throttle_down', 'rework_creative', 'reprice',
]

function parseDomain(raw: unknown): ExpertLaneDomain {
  return typeof raw === 'string' && (LANE_DOMAINS as readonly string[]).includes(raw)
    ? raw as ExpertLaneDomain
    : 'channel_ops'
}

function deepFreezeRecord<T>(value: T): T {
  const cloned = structuredClone(value)
  const freezeNode = (node: unknown): void => {
    if (node !== null && typeof node === 'object' && !Object.isFrozen(node)) {
      Object.freeze(node)
      for (const child of Object.values(node as Record<string, unknown>)) {
        freezeNode(child)
      }
    }
  }
  freezeNode(cloned)
  return cloned
}

/**
 * Parse real LLM / sub-run assistant output into typed `ExpertLaneDispatchOutcome` fields
 * so fan-out deliverables reflect real expert analysis rather than a hardcoded `'hold'` stub.
 */
export function parseExpertSubRunCompletionOutput(
  assistantText: string,
  domain: ExpertLaneDomain,
  seatId: string,
): Omit<ExpertLaneDispatchOutcome, 'ok'> {
  const trimmed = assistantText.trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/u.exec(trimmed)
  let parsedJson: Record<string, unknown> | null = null
  const jsonCandidate = fenced?.[1] ?? (() => {
    const first = trimmed.indexOf('{')
    const last = trimmed.lastIndexOf('}')
    return first >= 0 && last > first ? trimmed.slice(first, last + 1) : undefined
  })()
  if (jsonCandidate !== undefined) {
    try {
      const candidate: unknown = JSON.parse(jsonCandidate)
      if (isRecord(candidate)) parsedJson = candidate
    } catch {
      parsedJson = null
    }
  }

  let recommendation: ExpertLaneRecommendation | undefined
  if (parsedJson !== null && typeof parsedJson.recommendation === 'string' && (RECOMMENDATIONS as readonly string[]).includes(parsedJson.recommendation)) {
    recommendation = parsedJson.recommendation as ExpertLaneRecommendation
  } else if (/扩量|增加预算|\bscale[_\s-]*up\b/iu.test(trimmed)) {
    recommendation = 'scale_up'
  } else if (/缩量|降预算|控量|补货预警|库存不足|\bthrottle[_\s-]*down\b/iu.test(trimmed)) {
    recommendation = 'throttle_down'
  } else if (/重做素材|修改文案|违规|禁用词|\brework[_\s-]*creative\b/iu.test(trimmed)) {
    recommendation = 'rework_creative'
  } else if (/调价|重新定价|毛利跌破|\breprice\b/iu.test(trimmed)) {
    recommendation = 'reprice'
  } else {
    recommendation = 'hold'
  }

  const summary = (
    (parsedJson !== null && typeof parsedJson.summary === 'string' && parsedJson.summary.trim() !== '')
      ? parsedJson.summary.trim()
      : (trimmed !== '' ? trimmed.replace(/\s+/gu, ' ') : `专家 ${seatId}（${domain}）已完成子任务`)
  ).slice(0, 2000)

  const readFiniteNumber = (key: string): number | undefined =>
    parsedJson !== null && typeof parsedJson[key] === 'number' && Number.isFinite(parsedJson[key])
      ? parsedJson[key]
      : undefined

  const proposedBudgetDeltaPct = readFiniteNumber('proposedBudgetDeltaPct')
  const inventoryCoveragePct = readFiniteNumber('inventoryCoveragePct')
  const dosDays = readFiniteNumber('dosDays')
  const minSafeDosDays = readFiniteNumber('minSafeDosDays')
  const netMarginPct = readFiniteNumber('netMarginPct')
  const marginFloorPct = readFiniteNumber('marginFloorPct')
  const p0ComplianceVeto = parsedJson !== null && typeof parsedJson.p0ComplianceVeto === 'boolean'
    ? parsedJson.p0ComplianceVeto
    : undefined
  const complianceReasons = parsedJson !== null && Array.isArray(parsedJson.complianceReasons)
    ? parsedJson.complianceReasons.filter((r): r is string => typeof r === 'string' && r.trim() !== '')
    : undefined

  return {
    summary,
    recommendation,
    ...(proposedBudgetDeltaPct === undefined ? {} : { proposedBudgetDeltaPct }),
    ...(inventoryCoveragePct === undefined ? {} : { inventoryCoveragePct }),
    ...(dosDays === undefined ? {} : { dosDays }),
    ...(minSafeDosDays === undefined ? {} : { minSafeDosDays }),
    ...(p0ComplianceVeto === undefined ? {} : { p0ComplianceVeto }),
    ...(complianceReasons === undefined ? {} : { complianceReasons }),
    ...(netMarginPct === undefined ? {} : { netMarginPct }),
    ...(marginFloorPct === undefined ? {} : { marginFloorPct }),
  }
}

/** Parse optional multi-expert fan-out payload from a `dispatch_expert` business action. */
export function parseExpertFanOutLanes(
  payload: Readonly<Record<string, unknown>>,
): readonly ExpertFanOutLaneInput[] | null {
  const raw = payload.fanOutLanes ?? payload.expertLanes ?? payload.fanOutSeats
  if (raw === undefined) return null
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (trimmed === '') return null
    if (trimmed.startsWith('[')) {
      try { parsed = JSON.parse(trimmed) } catch { return null }
    } else {
      parsed = trimmed.split(',').map((seat) => ({ seatId: seat.trim() }))
    }
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > MAX_EXPERT_FANOUT_BRANCHES) return null
  const lanes: ExpertFanOutLaneInput[] = []
  for (const item of parsed) {
    if (typeof item === 'string') {
      if (!SEAT_ID_RE.test(item.trim())) return null
      lanes.push({ seatId: item.trim(), objective: '执行专家任务', domain: 'channel_ops' })
      continue
    }
    if (!isRecord(item)) return null
    if (typeof item.seatId !== 'string' || !SEAT_ID_RE.test(item.seatId.trim())) return null
    const objective = typeof item.objective === 'string' && item.objective.trim() !== ''
      ? item.objective.trim().slice(0, 2000)
      : '执行专家任务'
    const rawBranchId = typeof item.branchId === 'string'
      ? item.branchId.trim()
      : (typeof item.laneId === 'string' ? item.laneId.trim() : undefined)
    if (rawBranchId !== undefined && !BRANCH_ID_RE.test(rawBranchId)) return null
    const rawDeps = Array.isArray(item.dependsOnBranchIds)
      ? item.dependsOnBranchIds
      : (Array.isArray(item.dependsOnLaneIds) ? item.dependsOnLaneIds : undefined)
    let dependsOnBranchIds: readonly string[] | undefined
    if (rawDeps !== undefined) {
      if (!rawDeps.every((dep): dep is string => typeof dep === 'string' && BRANCH_ID_RE.test(dep.trim()))) return null
      dependsOnBranchIds = rawDeps.map((dep) => dep.trim())
    }
    const stageIndex = typeof item.stageIndex === 'number' && Number.isSafeInteger(item.stageIndex) && item.stageIndex >= 0
      ? item.stageIndex
      : undefined
    const timeoutMs = typeof item.timeoutMs === 'number' && Number.isSafeInteger(item.timeoutMs) && item.timeoutMs > 0
      ? item.timeoutMs
      : undefined
    lanes.push({
      seatId: item.seatId.trim(),
      objective,
      domain: parseDomain(item.domain),
      ...(rawBranchId === undefined ? {} : { branchId: rawBranchId }),
      ...(stageIndex === undefined ? {} : { stageIndex }),
      ...(dependsOnBranchIds === undefined ? {} : { dependsOnBranchIds }),
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    })
  }
  return lanes
}

export function expertPresetIdOf(seatId: string): string | undefined {
  return EXPERT_PRESET_BUNDLES[seatId.trim().toUpperCase()]?.presetId
}

export function createExpertFanOutRuntime(deps: ExpertFanOutRuntimeDeps): ExpertFanOutRuntime {
  const nextReceiptId = deps.nextReceiptId ?? (() => `fanout-${Date.now().toString(36)}`)
  const maxBranches = deps.maxBranches ?? MAX_EXPERT_FANOUT_BRANCHES
  const defaultConcurrency = deps.concurrency ?? DEFAULT_EXPERT_FANOUT_CONCURRENCY
  let activeSchedule = createExpertFanOutScheduleController(
    deps.onBranchAborted === undefined ? undefined : { onBranchAborted: deps.onBranchAborted },
  )

  return {
    pauseBranch: (branchId) => activeSchedule.controller.pauseBranch(branchId),
    cancelBranch: (branchId) => activeSchedule.controller.cancelBranch(branchId),
    getBranchResult: (branchId) => activeSchedule.controller.getBranchResult(branchId),
    listBranches: () => activeSchedule.controller.listBranches(),

    async run(input) {
      if (input.lanes.length === 0 || input.lanes.length > maxBranches) {
        return { ok: false, code: 'expert-fanout-lane-limit' }
      }
      const schedule = createExpertFanOutScheduleController(
        deps.onBranchAborted === undefined ? undefined : { onBranchAborted: deps.onBranchAborted },
      )
      activeSchedule = schedule

      const frozenShared = deepFreezeRecord({
        matterRef: input.matterRef,
        workspaceRoot: input.workspaceRoot,
        ...(input.sharedContext ?? {}),
      })
      const laneConnectorPlans: Record<string, ResolvedExpertConnectorPlan> = {}
      const laneDurationsMs: Record<string, number> = {}
      let strippedToolChatterCount = 0

      interface ExecutedBranchPayload {
        readonly deliverable: ExpertLaneDeliverable
        readonly summary: string
        readonly subSessionId: string | null
      }

      const tasks: ExpertFanOutBranchTask<ExecutedBranchPayload>[] = input.lanes.map((lane, index) => {
        const branchId = lane.branchId ?? `lane-${String(index + 1)}-${lane.seatId}`
        return {
          branchId,
          seatId: lane.seatId,
          domain: lane.domain,
          objective: lane.objective,
          ...(lane.stageIndex === undefined ? {} : { stageHint: lane.stageIndex }),
          ...(lane.dependsOnBranchIds === undefined ? {} : { dependsOnBranchIds: lane.dependsOnBranchIds }),
          ...(lane.timeoutMs === undefined ? {} : { timeoutMs: lane.timeoutMs }),
          execute: async (ctx): Promise<ExecutedBranchPayload> => {
            const connectorPlan = resolveActiveConnectorsForExpert({
              seatId: lane.seatId,
              stage: deps.stage ?? 'execution',
              registeredConnectors: deps.registeredConnectors ?? [],
            })
            laneConnectorPlans[ctx.branchId] = connectorPlan

            const outcome = await deps.dispatchLane({
              laneId: ctx.branchId,
              branchId: ctx.branchId,
              seatId: lane.seatId,
              objective: ctx.objective,
              domain: lane.domain,
              stageIndex: ctx.stageIndex,
              dependencyDeliverables: ctx.dependencyDeliverables,
              sharedSnapshot: frozenShared,
              bindSubSession: (subSessionId) => schedule.controller.bindSubSession(ctx.branchId, subSessionId),
              signal: ctx.signal,
            })
            if (!outcome.ok) {
              throw new Error(outcome.code ?? 'expert-lane-failed')
            }

            strippedToolChatterCount += (outcome.intermediateToolChatter?.length ?? 0) + (outcome.rawScratchpad ? 1 : 0)

            const receipts: SignedArtifactReceipt[] = []
            for (const existingReceipt of outcome.artifactReceipts ?? []) {
              if (deps.allowedArtifactRoots !== undefined && deps.allowedArtifactRoots.length > 0) {
                verifySignedArtifactReceipt({
                  filePath: existingReceipt.canonicalPath,
                  expectedSha256: existingReceipt.sha256,
                  ...(deps.receiptSecretKey === undefined
                    ? {}
                    : { signature: existingReceipt.signature, secretKey: deps.receiptSecretKey }),
                  allowedRoots: deps.allowedArtifactRoots,
                })
              }
              receipts.push(existingReceipt)
            }
            if (
              outcome.artifactPaths !== undefined
              && outcome.artifactPaths.length > 0
              && deps.allowedArtifactRoots !== undefined
              && deps.receiptSecretKey !== undefined
            ) {
              for (const filePath of outcome.artifactPaths) {
                receipts.push(
                  issueSignedArtifactReceipt({
                    filePath,
                    allowedRoots: deps.allowedArtifactRoots,
                    secretKey: deps.receiptSecretKey,
                  }),
                )
              }
            }

            const summary = (outcome.summary ?? `专家 ${lane.seatId} 已完成分析`).slice(0, 2000)
            const inferred = outcome.recommendation === undefined
              ? parseExpertSubRunCompletionOutput(summary, lane.domain, lane.seatId)
              : undefined
            const deliverable: ExpertLaneDeliverable = {
              laneId: ctx.branchId,
              seatId: lane.seatId,
              domain: lane.domain,
              summary,
              recommendation: outcome.recommendation ?? inferred?.recommendation ?? 'hold',
              ...(outcome.proposedBudgetDeltaPct === undefined ? {} : { proposedBudgetDeltaPct: outcome.proposedBudgetDeltaPct }),
              ...(outcome.inventoryCoveragePct === undefined ? {} : { inventoryCoveragePct: outcome.inventoryCoveragePct }),
              ...(outcome.dosDays === undefined ? {} : { dosDays: outcome.dosDays }),
              ...(outcome.minSafeDosDays === undefined ? {} : { minSafeDosDays: outcome.minSafeDosDays }),
              ...(outcome.p0ComplianceVeto === undefined ? {} : { p0ComplianceVeto: outcome.p0ComplianceVeto }),
              ...(outcome.complianceReasons === undefined ? {} : { complianceReasons: [...outcome.complianceReasons] }),
              ...(outcome.netMarginPct === undefined ? {} : { netMarginPct: outcome.netMarginPct }),
              ...(outcome.marginFloorPct === undefined ? {} : { marginFloorPct: outcome.marginFloorPct }),
              ...(outcome.metrics === undefined ? {} : { metrics: { ...outcome.metrics } }),
              artifactReceipts: receipts,
            }

            return {
              deliverable,
              summary,
              subSessionId: outcome.subSessionId ?? null,
            }
          },
        }
      })

      try {
        const executed = await schedule.executeSchedule({
          tasks,
          concurrency: input.concurrency ?? defaultConcurrency,
          ...(input.signal === undefined ? {} : { parentSignal: input.signal }),
          extractDeliverable: (payload) => payload,
        })
        for (const branch of executed.branches) {
          laneDurationsMs[branch.branchId] = branch.durationMs
        }
        const durationTabular = formatTabularDurationMs(executed.wallClockMs)

        if (executed.deliverables.length === 0) {
          const firstErr = executed.branches.find((b) => b.errorCode !== null)?.errorCode ?? 'expert-fanout-all-branches-failed'
          return {
            ok: false,
            code: firstErr,
            branches: executed.branches,
            stages: executed.stages,
            wallClockMs: executed.wallClockMs,
            durationTabular,
          }
        }

        const mergeResult = mergeExpertLaneDeliverables(executed.deliverables, deps.mergeThresholds)
        const report: ExpertDagRunReport = {
          mergeResult,
          laneConnectorPlans,
          laneDurationsMs,
          wallClockMs: executed.wallClockMs,
          serialSumMs: executed.serialSumMs,
          strippedToolChatterCount,
        }
        return {
          ok: true,
          receiptId: `ba-exec:${nextReceiptId()}`,
          report,
          overallDecision: report.mergeResult.overallDecision,
          branches: executed.branches,
          stages: executed.stages,
          wallClockMs: executed.wallClockMs,
          durationTabular,
        }
      } catch (error) {
        return {
          ok: false,
          code: error instanceof ExpertDagError ? error.code : 'expert-fanout-failed',
        }
      }
    },
  }
}

export {
  DEFAULT_EXPERT_FANOUT_CONCURRENCY,
  formatTabularDurationMs,
  type ExpertFanOutBranchResult,
  type ExpertFanOutLiveBranchView,
  type ExpertFanOutStageSummary,
  type ExpertLaneDeliverable,
}
