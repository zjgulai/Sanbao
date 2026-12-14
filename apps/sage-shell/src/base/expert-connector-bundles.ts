/**
 * Declarative 53-Seat Expert Connector Mounting Registry (`SAGE-W2-03`, `ADR-0667`).
 *
 * Lives in pure `base/` (zero external or `node:*` imports) so `assets/experts/expert-registry.json`
 * preserves its locked 12-field schema while `host/` and `main/` share lazy per-seat connector
 * toolset bindings. Non-bound connectors remain dormant at `0` context token occupancy.
 */

export type ExpertMatterStage = 'discovery' | 'planning' | 'execution' | 'review' | 'archive'

export type ExpertConnectorArchetype =
  | 'meta-paid-ads'
  | 'creative-listing-compliance'
  | 'amazon-creator-omnichannel'
  | 'data-bi-analytics'
  | 'finance-supply-general'

export interface RecommendedConnectorSpec {
  readonly productSlug: string
  readonly toolsets?: readonly string[]
  readonly activeStages?: readonly ExpertMatterStage[]
}

export interface ExpertConnectorBundle {
  readonly seatId: string
  readonly archetype: ExpertConnectorArchetype
  readonly recommendedConnectors: readonly RecommendedConnectorSpec[]
}

export interface RegisteredConnectorCandidate {
  readonly productSlug: string
  readonly availableToolsets?: readonly string[]
  readonly tools?: ReadonlyArray<{
    readonly name: string
    readonly toolset?: string
    readonly estimatedTokens?: number
  }>
}

export interface ResolvedActiveConnectorMount {
  readonly productSlug: string
  readonly mountedToolsets: readonly string[]
  readonly exposedToolNames: readonly string[]
  readonly estimatedSchemaTokens: number
}

export interface ResolvedExpertConnectorPlan {
  readonly seatId: string
  readonly archetype: ExpertConnectorArchetype
  readonly stage: ExpertMatterStage
  readonly activeConnectors: readonly ResolvedActiveConnectorMount[]
  readonly dormantConnectorSlugs: readonly string[]
  readonly dormantContextTokenOccupancy: 0
  readonly allowedMcpServers: readonly string[]
}

const META_PAID_ADS_CONNECTORS: readonly RecommendedConnectorSpec[] = Object.freeze([
  Object.freeze({ productSlug: 'ad_growth', toolsets: Object.freeze(['core', 'meta_ops', 'causal_defense']) }),
  Object.freeze({ productSlug: 'ad_kb' }),
])

const CREATIVE_COMPLIANCE_CONNECTORS: readonly RecommendedConnectorSpec[] = Object.freeze([
  Object.freeze({ productSlug: 'ad_growth', toolsets: Object.freeze(['core', 'creative_compliance']) }),
])

const OMNICHANNEL_CONNECTORS: readonly RecommendedConnectorSpec[] = Object.freeze([
  Object.freeze({ productSlug: 'ad_growth', toolsets: Object.freeze(['core', 'omnichannel']) }),
])

const DATA_BI_CONNECTORS: readonly RecommendedConnectorSpec[] = Object.freeze([
  Object.freeze({ productSlug: 'ad_growth', toolsets: Object.freeze(['core', 'data_hub_admin']) }),
])

const STAGE_GATED_CORE_CONNECTORS: readonly RecommendedConnectorSpec[] = Object.freeze([
  Object.freeze({
    productSlug: 'ad_growth',
    toolsets: Object.freeze(['core']),
    activeStages: Object.freeze(['execution', 'review'] as const),
  }),
])

const ZERO_EXTERNAL_CONNECTORS: readonly RecommendedConnectorSpec[] = Object.freeze([])

const META_PAID_ADS_SEATS = new Set(['AGT-032', 'AGT-035'])
const CREATIVE_COMPLIANCE_SEATS = new Set(['AGT-022', 'AGT-027', 'AGT-028', 'AGT-030', 'AGT-031', 'AGT-043', 'AGT-044'])
const OMNICHANNEL_SEATS = new Set(['MGT-002', 'AGT-021', 'AGT-023', 'AGT-024', 'AGT-033', 'AGT-034'])
const DATA_BI_SEATS = new Set(['AGT-003', 'AGT-006', 'AGT-007', 'AGT-045', 'AGT-046', 'AGT-047', 'AGT-048'])
const STAGE_GATED_SUPPLY_FINANCE_SEATS = new Set(['AGT-016', 'AGT-017', 'AGT-019', 'AGT-020', 'AGT-026', 'AGT-040', 'AGT-041'])

const ROLE_ALIAS_TO_SEAT: Readonly<Record<string, string>> = Object.freeze({
  'META-MEDIA-BUYER': 'AGT-032',
  'PAID-ADS': 'AGT-032',
  'GROWTH-EXPERIMENT': 'AGT-035',
  'SHORT-VIDEO-CREATIVE': 'AGT-031',
  'AMAZON-LISTING': 'AGT-022',
  'COMPLIANCE-AUDITOR': 'AGT-044',
  'AMAZON-OPERATOR': 'AGT-021',
  'CREATOR-AFFILIATE': 'AGT-033',
  'BI-ANALYST': 'AGT-045',
  'SUPPLY-PLANNER': 'AGT-016',
  'FINANCE-CONTROLLER': 'AGT-041',
})

function buildAll53ExpertBundles(): Readonly<Record<string, ExpertConnectorBundle>> {
  const allSeatIds: string[] = ['MGT-001', 'MGT-002', 'MGT-003']
  for (let i = 1; i <= 50; i += 1) {
    allSeatIds.push(`AGT-${String(i).padStart(3, '0')}`)
  }
  const table: Record<string, ExpertConnectorBundle> = {}
  for (const seatId of allSeatIds) {
    if (META_PAID_ADS_SEATS.has(seatId)) {
      table[seatId] = Object.freeze({ seatId, archetype: 'meta-paid-ads', recommendedConnectors: META_PAID_ADS_CONNECTORS })
    } else if (CREATIVE_COMPLIANCE_SEATS.has(seatId)) {
      table[seatId] = Object.freeze({ seatId, archetype: 'creative-listing-compliance', recommendedConnectors: CREATIVE_COMPLIANCE_CONNECTORS })
    } else if (OMNICHANNEL_SEATS.has(seatId)) {
      table[seatId] = Object.freeze({ seatId, archetype: 'amazon-creator-omnichannel', recommendedConnectors: OMNICHANNEL_CONNECTORS })
    } else if (DATA_BI_SEATS.has(seatId)) {
      table[seatId] = Object.freeze({ seatId, archetype: 'data-bi-analytics', recommendedConnectors: DATA_BI_CONNECTORS })
    } else {
      table[seatId] = Object.freeze({
        seatId,
        archetype: 'finance-supply-general',
        recommendedConnectors: STAGE_GATED_SUPPLY_FINANCE_SEATS.has(seatId)
          ? STAGE_GATED_CORE_CONNECTORS
          : ZERO_EXTERNAL_CONNECTORS,
      })
    }
  }
  return Object.freeze(table)
}

export const EXPERT_CONNECTOR_BUNDLES: Readonly<Record<string, ExpertConnectorBundle>> = buildAll53ExpertBundles()

export function normalizeExpertSeatId(rawSeatId: string): string {
  const stripped = rawSeatId.trim().replace(/^sage-expert-/iu, '').toUpperCase()
  return Object.hasOwn(ROLE_ALIAS_TO_SEAT, stripped) ? ROLE_ALIAS_TO_SEAT[stripped]! : stripped
}

export function getExpertConnectorBundle(rawSeatId: string): ExpertConnectorBundle {
  const seatId = normalizeExpertSeatId(rawSeatId)
  if (Object.hasOwn(EXPERT_CONNECTOR_BUNDLES, seatId)) {
    return EXPERT_CONNECTOR_BUNDLES[seatId]!
  }
  return {
    seatId,
    archetype: 'finance-supply-general',
    recommendedConnectors: ZERO_EXTERNAL_CONNECTORS,
  }
}

export function getRecommendedConnectorSlugsForSeat(
  rawSeatId: string,
  stage: ExpertMatterStage = 'discovery',
): readonly string[] {
  const bundle = getExpertConnectorBundle(rawSeatId)
  const slugs: string[] = []
  for (const spec of bundle.recommendedConnectors) {
    if (spec.activeStages !== undefined && !spec.activeStages.includes(stage)) continue
    if (!slugs.includes(spec.productSlug)) slugs.push(spec.productSlug)
  }
  return slugs
}

export function resolveActiveConnectorsForExpert(input: {
  readonly seatId: string
  readonly stage?: ExpertMatterStage
  readonly registeredConnectors: readonly RegisteredConnectorCandidate[]
}): ResolvedExpertConnectorPlan {
  const stage: ExpertMatterStage = input.stage ?? 'discovery'
  const bundle = getExpertConnectorBundle(input.seatId)
  const specBySlug = new Map<string, RecommendedConnectorSpec>()

  for (const spec of bundle.recommendedConnectors) {
    if (spec.activeStages !== undefined && !spec.activeStages.includes(stage)) continue
    specBySlug.set(spec.productSlug.toLowerCase(), spec)
  }

  const activeConnectors: ResolvedActiveConnectorMount[] = []
  const dormantConnectorSlugs: string[] = []

  for (const candidate of input.registeredConnectors) {
    const slugKey = candidate.productSlug.trim().toLowerCase()
    const spec = specBySlug.get(slugKey)
    if (spec === undefined) {
      dormantConnectorSlugs.push(candidate.productSlug)
      continue
    }

    const wantedToolsets = spec.toolsets
    const mountedToolsets = wantedToolsets === undefined
      ? [...(candidate.availableToolsets ?? [])]
      : candidate.availableToolsets === undefined
        ? [...wantedToolsets]
        : wantedToolsets.filter((ts) => candidate.availableToolsets!.includes(ts))

    const mountedSet = wantedToolsets === undefined ? null : new Set(wantedToolsets)
    const exposedTools = (candidate.tools ?? []).filter(
      (tool) => mountedSet === null || (tool.toolset !== undefined && mountedSet.has(tool.toolset)),
    )
    const estimatedSchemaTokens = exposedTools.reduce((sum, t) => sum + Math.max(0, t.estimatedTokens ?? 80), 0)

    activeConnectors.push({
      productSlug: candidate.productSlug,
      mountedToolsets,
      exposedToolNames: exposedTools.map((t) => t.name),
      estimatedSchemaTokens,
    })
  }

  return {
    seatId: bundle.seatId,
    archetype: bundle.archetype,
    stage,
    activeConnectors,
    dormantConnectorSlugs,
    dormantContextTokenOccupancy: 0,
    allowedMcpServers: activeConnectors.map((c) => c.productSlug),
  }
}
