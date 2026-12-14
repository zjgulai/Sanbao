/**
 * Production entry for the 3-lane isolated-context Expert DAG (`SAGE-W2-03`, `ADR-0667`).
 *
 * `dispatch_expert` business actions that carry `fanOutLanes` / `fanOutSeats` route here:
 * lanes are capped at 3, isolated context snapshots are frozen, tool chatter is stripped by
 * the coordinator, and deterministic merge conflicts (inventory/compliance/margin) are
 * returned on the business-action receipt path.
 */
import { EXPERT_PRESET_BUNDLES } from '../../product/experts/expert-skill-bundles.js'
import {
  MAX_EXPERT_DAG_LANES,
  type ExpertLaneDeliverable,
  type ExpertLaneDomain,
  type ExpertLaneRecommendation,
} from '../../domain/deterministic-merger.js'
import {
  ExpertDagError,
  runExpertDagFanOut,
  type ExpertDagRunReport,
  type ExpertFanOutLane,
  type RawExpertLaneOutput,
} from './expert-dag-coordinator.js'
import type { SignedArtifactReceipt } from '../security/artifact-receipt.js'

export interface ExpertFanOutLaneInput {
  readonly seatId: string
  readonly objective: string
  readonly domain: ExpertLaneDomain
}

export interface ExpertLaneDispatchOutcome {
  readonly ok: boolean
  readonly code?: string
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
    readonly seatId: string
    readonly objective: string
    readonly domain: ExpertLaneDomain
    readonly signal: AbortSignal
  }) => Promise<ExpertLaneDispatchOutcome>
  readonly allowedArtifactRoots?: readonly string[]
  readonly receiptSecretKey?: Buffer | string
  readonly nextReceiptId?: () => string
}

export type ExpertFanOutOutcome =
  | {
    readonly ok: true
    readonly receiptId: string
    readonly report: ExpertDagRunReport
    readonly overallDecision: ExpertDagRunReport['mergeResult']['overallDecision']
  }
  | { readonly ok: false; readonly code: string }

export interface ExpertFanOutRuntime {
  run(input: {
    readonly matterRef: string
    readonly workspaceRoot: string
    readonly lanes: readonly ExpertFanOutLaneInput[]
    readonly sharedContext?: Readonly<Record<string, unknown>>
    readonly signal?: AbortSignal
  }): Promise<ExpertFanOutOutcome>
}

const SEAT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/u
const LANE_DOMAINS: readonly ExpertLaneDomain[] = [
  'ad_growth', 'supply_inventory', 'creative_compliance', 'finance_margin', 'channel_ops',
]

function parseDomain(raw: unknown): ExpertLaneDomain {
  return typeof raw === 'string' && (LANE_DOMAINS as readonly string[]).includes(raw)
    ? raw as ExpertLaneDomain
    : 'channel_ops'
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
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > MAX_EXPERT_DAG_LANES) return null
  const lanes: ExpertFanOutLaneInput[] = []
  for (const item of parsed) {
    if (typeof item === 'string') {
      if (!SEAT_ID_RE.test(item.trim())) return null
      lanes.push({ seatId: item.trim(), objective: '执行专家任务', domain: 'channel_ops' })
      continue
    }
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null
    const record = item as Record<string, unknown>
    if (typeof record.seatId !== 'string' || !SEAT_ID_RE.test(record.seatId.trim())) return null
    const objective = typeof record.objective === 'string' && record.objective.trim() !== ''
      ? record.objective.trim().slice(0, 2000)
      : '执行专家任务'
    lanes.push({ seatId: record.seatId.trim(), objective, domain: parseDomain(record.domain) })
  }
  return lanes
}

export function expertPresetIdOf(seatId: string): string | undefined {
  return EXPERT_PRESET_BUNDLES[seatId.trim().toUpperCase()]?.presetId
}

export function createExpertFanOutRuntime(deps: ExpertFanOutRuntimeDeps): ExpertFanOutRuntime {
  const nextReceiptId = deps.nextReceiptId ?? (() => `fanout-${Date.now().toString(36)}`)
  return {
    async run(input) {
      if (input.lanes.length === 0 || input.lanes.length > MAX_EXPERT_DAG_LANES) {
        return { ok: false, code: 'expert-fanout-lane-limit' }
      }
      const lanes: ExpertFanOutLane[] = input.lanes.map((lane, index) => ({
        laneId: `lane-${String(index + 1)}-${lane.seatId}`,
        seatId: lane.seatId,
        domain: lane.domain,
        objective: lane.objective,
        execute: async (ctx): Promise<RawExpertLaneOutput> => {
          const outcome = await deps.dispatchLane({
            laneId: ctx.laneId,
            seatId: lane.seatId,
            objective: ctx.objective,
            domain: lane.domain,
            signal: ctx.signal,
          })
          if (!outcome.ok) throw new ExpertDagError('ERR_EXPERT_DAG_ABORTED', outcome.code ?? 'expert-lane-failed')
          return {
            summary: (outcome.summary ?? `已派发专家 ${lane.seatId}`).slice(0, 2000),
            recommendation: outcome.recommendation ?? 'hold',
            ...(outcome.proposedBudgetDeltaPct === undefined ? {} : { proposedBudgetDeltaPct: outcome.proposedBudgetDeltaPct }),
            ...(outcome.inventoryCoveragePct === undefined ? {} : { inventoryCoveragePct: outcome.inventoryCoveragePct }),
            ...(outcome.dosDays === undefined ? {} : { dosDays: outcome.dosDays }),
            ...(outcome.minSafeDosDays === undefined ? {} : { minSafeDosDays: outcome.minSafeDosDays }),
            ...(outcome.p0ComplianceVeto === undefined ? {} : { p0ComplianceVeto: outcome.p0ComplianceVeto }),
            ...(outcome.complianceReasons === undefined ? {} : { complianceReasons: [...outcome.complianceReasons] }),
            ...(outcome.netMarginPct === undefined ? {} : { netMarginPct: outcome.netMarginPct }),
            ...(outcome.marginFloorPct === undefined ? {} : { marginFloorPct: outcome.marginFloorPct }),
            ...(outcome.metrics === undefined ? {} : { metrics: { ...outcome.metrics } }),
            ...(outcome.artifactPaths === undefined ? {} : { artifactPaths: [...outcome.artifactPaths] }),
            ...(outcome.artifactReceipts === undefined ? {} : { artifactReceipts: [...outcome.artifactReceipts] }),
            ...(outcome.intermediateToolChatter === undefined ? {} : { intermediateToolChatter: [...outcome.intermediateToolChatter] }),
            ...(outcome.rawScratchpad === undefined ? {} : { rawScratchpad: outcome.rawScratchpad }),
          } satisfies RawExpertLaneOutput
        },
      }))
      try {
        const report = await runExpertDagFanOut({
          lanes,
          sharedContext: { matterRef: input.matterRef, workspaceRoot: input.workspaceRoot, ...(input.sharedContext ?? {}) },
          ...(deps.allowedArtifactRoots === undefined ? {} : { allowedArtifactRoots: deps.allowedArtifactRoots }),
          ...(deps.receiptSecretKey === undefined ? {} : { receiptSecretKey: deps.receiptSecretKey }),
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        })
        return {
          ok: true,
          receiptId: `ba-exec:${nextReceiptId()}`,
          report,
          overallDecision: report.mergeResult.overallDecision,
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

export type { ExpertLaneDeliverable }
