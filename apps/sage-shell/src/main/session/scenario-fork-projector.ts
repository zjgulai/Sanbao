/**
 * DAG Message Tree Scenario Forking & Financial Comparison (`SAGE-W2-02`, `ADR-0667`).
 *
 * Allows branching parallel business simulations from any message node via `parentMessageId`
 * (e.g., Branch A `"大促冲量预设"` vs Branch B `"切储奶袋 GWP 守毛利预设"`) with isolated ancestor
 * histories and deterministic side-by-side unit-economics / inventory-DOS comparison.
 */

export interface ScenarioTurnNode {
  readonly messageId: string
  readonly parentMessageId: string | null
  readonly branchId: string
  readonly role: 'user' | 'assistant' | 'system'
  readonly content: string
  readonly createdAt: string
}

export interface ScenarioSimulationParams {
  readonly aovUsd: number
  readonly cogsUsd: number
  readonly fulfillmentFeeUsd: number
  readonly gwpCostUsd?: number
  readonly vatRatePct: number
  readonly platformFeePct: number
  readonly returnRatePct: number
  readonly targetDailyUnits: number
  readonly adSpendDailyUsd: number
  readonly availableInventoryUnits: number
}

export interface ScenarioFinancialProjection {
  readonly netExVatPriceUsd: number
  readonly unitContributionBeforeAdsUsd: number
  readonly estimatedNetProfitUsd: number
  readonly netMarginPct: number
  readonly breakEvenRoas: number
  readonly inventoryDosDays: number
}

export interface ScenarioBranchDescriptor {
  readonly branchId: string
  readonly branchLabel: string
  readonly forkFromMessageId: string
  readonly headMessageId: string
  readonly params: ScenarioSimulationParams
  readonly financials: ScenarioFinancialProjection
}

export interface ScenarioForkComparison {
  readonly forkPointMessageId: string | null
  readonly left: ScenarioBranchDescriptor
  readonly right: ScenarioBranchDescriptor
  readonly deltas: {
    readonly estimatedNetProfitUsd: number
    readonly netMarginPct: number
    readonly breakEvenRoas: number
    readonly inventoryDosDays: number
  }
  readonly recommendedBranchId: string
}

export interface ScenarioForkTree {
  appendMessage(input: {
    readonly messageId?: string
    readonly parentMessageId: string | null
    readonly branchId?: string
    readonly role: 'user' | 'assistant' | 'system'
    readonly content: string
    readonly createdAt?: string
  }): ScenarioTurnNode
  forkScenarioBranch(input: {
    readonly branchId?: string
    readonly branchLabel: string
    readonly fromMessageId: string
    readonly params: ScenarioSimulationParams
    readonly openingNote?: string
  }): ScenarioBranchDescriptor
  getBranchMessages(branchId: string): readonly ScenarioTurnNode[]
  getLineageFromLeaf(leafMessageId: string): readonly ScenarioTurnNode[]
  getBranch(branchId: string): ScenarioBranchDescriptor | null
  compareScenarioForks(leftBranchId: string, rightBranchId: string): ScenarioForkComparison
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000
}

export function evaluateScenarioFinancials(params: ScenarioSimulationParams): ScenarioFinancialProjection {
  if (params.aovUsd <= 0 || params.targetDailyUnits < 0 || params.vatRatePct < 0) {
    throw new RangeError('scenario-fork: invalid negative or zero pricing parameters')
  }
  const netExVatPriceUsd = params.aovUsd / (1 + params.vatRatePct / 100)
  const platformFeeUsd = params.aovUsd * (params.platformFeePct / 100)
  const returnLossUsd = netExVatPriceUsd * (params.returnRatePct / 100)
  const gwpUsd = params.gwpCostUsd ?? 0
  const unitContribution =
    netExVatPriceUsd - params.cogsUsd - params.fulfillmentFeeUsd - gwpUsd - platformFeeUsd - returnLossUsd
  const contributionRatio = unitContribution / params.aovUsd
  const breakEvenRoas = contributionRatio > 0 ? round4(1 / contributionRatio) : Number.POSITIVE_INFINITY
  const dailyNetRevenue = netExVatPriceUsd * params.targetDailyUnits
  const rawNetProfit = unitContribution * params.targetDailyUnits - params.adSpendDailyUsd
  const estimatedNetProfitUsd = round2(rawNetProfit)
  const netMarginPct = dailyNetRevenue > 0 ? round2((rawNetProfit / dailyNetRevenue) * 100) : 0
  const inventoryDosDays =
    params.targetDailyUnits > 0 ? round2(params.availableInventoryUnits / params.targetDailyUnits) : Number.POSITIVE_INFINITY

  return {
    netExVatPriceUsd: round4(netExVatPriceUsd),
    unitContributionBeforeAdsUsd: round4(unitContribution),
    estimatedNetProfitUsd,
    netMarginPct,
    breakEvenRoas,
    inventoryDosDays,
  }
}

export function createScenarioForkTree(): ScenarioForkTree {
  const nodes = new Map<string, ScenarioTurnNode>()
  const branches = new Map<string, {
    branchId: string
    branchLabel: string
    forkFromMessageId: string
    headMessageId: string
    params: ScenarioSimulationParams
    financials: ScenarioFinancialProjection
  }>()
  let seq = 0

  const lineageOf = (leafMessageId: string): ScenarioTurnNode[] => {
    const chain: ScenarioTurnNode[] = []
    const visited = new Set<string>()
    let cursor: string | null = leafMessageId
    while (cursor !== null) {
      if (visited.has(cursor)) throw new Error(`scenario-fork: cycle detected at ${cursor}`)
      visited.add(cursor)
      const node = nodes.get(cursor)
      if (node === undefined) throw new Error(`scenario-fork: unknown messageId ${cursor}`)
      chain.push(node)
      cursor = node.parentMessageId
    }
    return chain.reverse()
  }

  const lowestCommonAncestor = (leafA: string, leafB: string): string | null => {
    const ancestorsA = new Set(lineageOf(leafA).map((n) => n.messageId))
    const chainB = lineageOf(leafB)
    let lca: string | null = null
    for (const node of chainB) {
      if (ancestorsA.has(node.messageId)) lca = node.messageId
    }
    return lca
  }

  return {
    appendMessage(input) {
      if (input.parentMessageId !== null && !nodes.has(input.parentMessageId)) {
        throw new Error(`scenario-fork: parentMessageId does not exist: ${input.parentMessageId}`)
      }
      seq += 1
      const messageId = input.messageId ?? `msg-${String(seq)}`
      if (nodes.has(messageId)) throw new Error(`scenario-fork: duplicate messageId ${messageId}`)
      const branchId = input.branchId ?? (input.parentMessageId !== null ? nodes.get(input.parentMessageId)!.branchId : 'main')
      const node: ScenarioTurnNode = {
        messageId,
        parentMessageId: input.parentMessageId,
        branchId,
        role: input.role,
        content: input.content,
        createdAt: input.createdAt ?? new Date().toISOString(),
      }
      nodes.set(messageId, node)
      const registered = branches.get(branchId)
      if (registered !== undefined) registered.headMessageId = messageId
      return node
    },

    forkScenarioBranch(input) {
      if (!nodes.has(input.fromMessageId)) {
        throw new Error(`scenario-fork: cannot fork from missing message ${input.fromMessageId}`)
      }
      seq += 1
      const branchId = input.branchId ?? `fork-${String(seq)}`
      if (branches.has(branchId)) throw new Error(`scenario-fork: duplicate branchId ${branchId}`)
      const financials = evaluateScenarioFinancials(input.params)
      const seedNode = this.appendMessage({
        parentMessageId: input.fromMessageId,
        branchId,
        role: 'system',
        content: input.openingNote ?? `[情景分叉] ${input.branchLabel}`,
      })
      const desc = {
        branchId,
        branchLabel: input.branchLabel,
        forkFromMessageId: input.fromMessageId,
        headMessageId: seedNode.messageId,
        params: input.params,
        financials,
      }
      branches.set(branchId, desc)
      return { ...desc }
    },

    getBranchMessages(branchId) {
      const b = branches.get(branchId)
      if (b === undefined) throw new Error(`scenario-fork: unknown branchId ${branchId}`)
      return lineageOf(b.headMessageId)
    },

    getLineageFromLeaf(leafMessageId) {
      return lineageOf(leafMessageId)
    },

    getBranch(branchId) {
      const b = branches.get(branchId)
      return b === undefined ? null : { ...b }
    },

    compareScenarioForks(leftBranchId, rightBranchId) {
      const left = branches.get(leftBranchId)
      const right = branches.get(rightBranchId)
      if (left === undefined || right === undefined) {
        throw new Error(`scenario-fork: both branches must exist (${leftBranchId}, ${rightBranchId})`)
      }
      const deltas = {
        estimatedNetProfitUsd: round2(right.financials.estimatedNetProfitUsd - left.financials.estimatedNetProfitUsd),
        netMarginPct: round2(right.financials.netMarginPct - left.financials.netMarginPct),
        breakEvenRoas: round4(right.financials.breakEvenRoas - left.financials.breakEvenRoas),
        inventoryDosDays: round2(right.financials.inventoryDosDays - left.financials.inventoryDosDays),
      }
      // Prefer profitable branch with safe inventory DOS (>= 14 days); break ties on higher net profit.
      const leftSafe = left.financials.inventoryDosDays >= 14
      const rightSafe = right.financials.inventoryDosDays >= 14
      const recommendedBranchId =
        rightSafe && !leftSafe
          ? right.branchId
          : leftSafe && !rightSafe
            ? left.branchId
            : right.financials.estimatedNetProfitUsd >= left.financials.estimatedNetProfitUsd
              ? right.branchId
              : left.branchId

      return {
        forkPointMessageId: lowestCommonAncestor(left.headMessageId, right.headMessageId),
        left: { ...left },
        right: { ...right },
        deltas,
        recommendedBranchId,
      }
    },
  }
}
