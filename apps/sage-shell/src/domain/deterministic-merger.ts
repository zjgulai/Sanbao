/**
 * Deterministic Cross-Domain Expert Deliverable Merger (`SAGE-W2-03`, `ADR-0667`).
 *
 * Pure `domain/` module (`domain -> ['base']`). Evaluates typed `ExpertLaneDeliverable[]`
 * across parallel specialist lanes and deterministically detects cross-domain business
 * contradictions (e.g., ad scale-up vs `< 90%` inventory coverage, launch vs P0 compliance veto,
 * pricing vs margin floor) without non-deterministic LLM guesswork.
 */

export const MAX_EXPERT_DAG_LANES = 3

export type ExpertLaneDomain =
  | 'ad_growth'
  | 'supply_inventory'
  | 'creative_compliance'
  | 'finance_margin'
  | 'channel_ops'

export type ExpertLaneRecommendation =
  | 'scale_up'
  | 'hold'
  | 'throttle_down'
  | 'rework_creative'
  | 'reprice'

export interface ExpertArtifactReceiptSummary {
  readonly canonicalPath: string
  readonly sha256: string
  readonly signature: string
  readonly byteLength: number
}

export interface ExpertLaneDeliverable {
  readonly laneId: string
  readonly seatId: string
  readonly domain: ExpertLaneDomain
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
  readonly artifactReceipts: readonly ExpertArtifactReceiptSummary[]
}

export type CrossDomainConflictCode =
  | 'CONFLICT_SCALE_VS_LOW_INVENTORY'
  | 'CONFLICT_LAUNCH_VS_COMPLIANCE_VETO'
  | 'CONFLICT_PRICE_BELOW_MARGIN_FLOOR'

export interface CrossDomainConflict {
  readonly code: CrossDomainConflictCode
  readonly severity: 'P0_BLOCKER' | 'P1_GUARDRAIL'
  readonly involvedLaneIds: readonly string[]
  readonly involvedSeats: readonly string[]
  readonly messageZh: string
  readonly resolutionDirectiveZh: string
}

export interface DeterministicMergeThresholds {
  readonly minInventoryCoveragePct?: number
  readonly minSafeDosDays?: number
  readonly defaultMarginFloorPct?: number
}

export interface DeterministicMergeResult {
  readonly overallDecision: 'READY_FOR_EXECUTION' | 'BLOCKED_BY_CONFLICT'
  readonly deliverables: readonly ExpertLaneDeliverable[]
  readonly conflicts: readonly CrossDomainConflict[]
  readonly allArtifactReceipts: readonly ExpertArtifactReceiptSummary[]
}

function uniqueStrings(items: readonly string[]): readonly string[] {
  return [...new Set(items)]
}

export function mergeExpertLaneDeliverables(
  deliverables: readonly ExpertLaneDeliverable[],
  thresholds?: DeterministicMergeThresholds,
): DeterministicMergeResult {
  const minCoveragePct = thresholds?.minInventoryCoveragePct ?? 90
  const defaultMinDos = thresholds?.minSafeDosDays ?? 14
  const defaultMarginFloor = thresholds?.defaultMarginFloorPct ?? 15

  const ordered = [...deliverables].sort((a, b) => (a.laneId < b.laneId ? -1 : a.laneId > b.laneId ? 1 : 0))
  const conflicts: CrossDomainConflict[] = []

  const scalingLanes = ordered.filter(
    (d) => d.recommendation === 'scale_up' || (typeof d.proposedBudgetDeltaPct === 'number' && d.proposedBudgetDeltaPct > 0),
  )
  const lowInventoryLanes = ordered.filter((d) => {
    const covLow = typeof d.inventoryCoveragePct === 'number' && d.inventoryCoveragePct < minCoveragePct
    const minDos = d.minSafeDosDays ?? defaultMinDos
    const dosLow = typeof d.dosDays === 'number' && d.dosDays < minDos
    return covLow || dosLow
  })

  if (scalingLanes.length > 0 && lowInventoryLanes.length > 0) {
    const involved = [...scalingLanes, ...lowInventoryLanes]
    const worstCoverage = lowInventoryLanes
      .map((l) => l.inventoryCoveragePct)
      .filter((v): v is number => typeof v === 'number')
      .sort((a, b) => a - b)[0]
    const worstDos = lowInventoryLanes
      .map((l) => l.dosDays)
      .filter((v): v is number => typeof v === 'number')
      .sort((a, b) => a - b)[0]
    const detailParts: string[] = []
    if (worstCoverage !== undefined) detailParts.push(`库存覆盖率 ${String(worstCoverage)}% < ${String(minCoveragePct)}%`)
    if (worstDos !== undefined) detailParts.push(`可售天数 DOS ${String(worstDos)} 天不足安全线`)

    conflicts.push({
      code: 'CONFLICT_SCALE_VS_LOW_INVENTORY',
      severity: 'P0_BLOCKER',
      involvedLaneIds: uniqueStrings(involved.map((l) => l.laneId)),
      involvedSeats: uniqueStrings(involved.map((l) => l.seatId)),
      messageZh: `广告扩量建议与供应链库存红线冲突（${detailParts.join('，')}）。`,
      resolutionDirectiveZh: '冻结预算上调动作，优先锁仓补货或切换高库存赠品组合后再复核扩量。',
    })
  }

  const complianceVetoLanes = ordered.filter((d) => d.p0ComplianceVeto === true)
  if (complianceVetoLanes.length > 0) {
    const involved = uniqueStrings([
      ...complianceVetoLanes.map((l) => l.laneId),
      ...scalingLanes.map((l) => l.laneId),
    ])
    const involvedSeats = uniqueStrings([
      ...complianceVetoLanes.map((l) => l.seatId),
      ...scalingLanes.map((l) => l.seatId),
    ])
    const reasons = complianceVetoLanes.flatMap((l) => l.complianceReasons ?? [])
    conflicts.push({
      code: 'CONFLICT_LAUNCH_VS_COMPLIANCE_VETO',
      severity: 'P0_BLOCKER',
      involvedLaneIds: involved,
      involvedSeats,
      messageZh: `素材/商品合规专家触发 P0 一票否决${reasons.length > 0 ? `（${reasons.join('；')}）` : ''}。`,
      resolutionDirectiveZh: '立即拦截上线与扩量操作，按合规审校意见修订禁用词或补充资质凭证。',
    })
  }

  const belowMarginLanes = ordered.filter((d) => {
    if (typeof d.netMarginPct !== 'number') return false
    const floor = d.marginFloorPct ?? defaultMarginFloor
    return d.netMarginPct < floor
  })
  if (belowMarginLanes.length > 0) {
    const lowest = belowMarginLanes[0]!
    const floor = lowest.marginFloorPct ?? defaultMarginFloor
    const involved = uniqueStrings([...belowMarginLanes.map((l) => l.laneId), ...scalingLanes.map((l) => l.laneId)])
    const involvedSeats = uniqueStrings([...belowMarginLanes.map((l) => l.seatId), ...scalingLanes.map((l) => l.seatId)])
    conflicts.push({
      code: 'CONFLICT_PRICE_BELOW_MARGIN_FLOOR',
      severity: 'P1_GUARDRAIL',
      involvedLaneIds: involved,
      involvedSeats,
      messageZh: `预计净利率 ${String(lowest.netMarginPct)}% 跌破经营安全底线 ${String(floor)}%。`,
      resolutionDirectiveZh: '请下调促销折扣力度、收紧目标 CPA 上限或经财务负责人显式豁免后再执行。',
    })
  }

  const allArtifactReceipts = ordered.flatMap((d) => d.artifactReceipts)
  return {
    overallDecision: conflicts.length > 0 ? 'BLOCKED_BY_CONFLICT' : 'READY_FOR_EXECUTION',
    deliverables: ordered,
    conflicts,
    allArtifactReceipts,
  }
}
