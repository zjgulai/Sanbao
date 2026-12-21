/**
 * Wave F5 (TKT-F5-01b): 6-layer Knowledge Center runtime 3-way true intersection guard
 * (`组织授权 ∩ 专家/工作流声明 ∩ 本次选库边界 KnowledgeSelectionIntent`).
 *
 * Enforces:
 * 1. Six single-select ownership layers (`mine/personal | org | domain/business_domain |
 *    scenario/business_scenario | company | sage_pack`) — permissions NEVER bubble upward.
 * 2. True 3-way set intersection at task/turn retrieval entry.
 * 3. Fail-closed `coverageGap` when `explicit_select` / `explicit_selected` targets an
 *    `inaccessible | expired | stale` external dynamic container (`39b`) — ZERO silent fallback
 *    to broadening search across the whole workspace.
 * 4. Physical stripping of unauthorized partition titles/snippets/content, returning ONLY the
 *    honest count formatted `有 N 条你无权查看的依据` for `A07` and `42`, and appending the
 *    complete 3-way intersection verdict to `c07-ledger.ts`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { KnowledgeBaseSummary } from '../../appservice/contracts.js'
import type { KnowledgeOwnershipScope, KnowledgeSelectionIntent } from '../../domain/evo-contracts.js'
import {
  canAccessKnowledge,
  deniedEvidenceSentence,
  type KnowledgeActorGrants,
} from '../../domain/knowledge-access.js'
import {
  buildC07Record,
  decideToolPermission,
  type C07AuthorizationRecord,
  type DimensionState,
} from '../../domain/tool-authorization.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { loadOrganizationPolicy } from '../authority/organization-policy.js'
import { tokenizeRecallQuery } from '../memory/memory-recall.js'
import { c07LedgerPath, createC07Ledger } from '../security/c07-ledger.js'
import { readExpertKnowledgeBindings, resolveExpertKnowledgeBases } from './expert-kb-bindings.js'
import { readKnowledgeBases, readKnowledgeEntries } from './knowledge-store.js'

export type SixLayerOwnershipAlias =
  | KnowledgeOwnershipScope
  | 'mine'
  | 'my'
  | 'domain'
  | 'scenario'

export type ShortSixLayerName = 'mine' | 'org' | 'domain' | 'scenario' | 'company' | 'sage_pack'

export function normalizeSixLayerOwnership(raw: unknown): KnowledgeOwnershipScope | null {
  if (typeof raw !== 'string') return null
  switch (raw.trim()) {
    case 'personal':
    case 'mine':
    case 'my':
      return 'personal'
    case 'org':
      return 'org'
    case 'business_domain':
    case 'domain':
      return 'business_domain'
    case 'business_scenario':
    case 'scenario':
      return 'business_scenario'
    case 'company':
      return 'company'
    case 'sage_pack':
      return 'sage_pack'
    default:
      return null
  }
}

export function toShortSixLayerName(scope: KnowledgeOwnershipScope): ShortSixLayerName {
  switch (scope) {
    case 'personal':
      return 'mine'
    case 'business_domain':
      return 'domain'
    case 'business_scenario':
      return 'scenario'
    default:
      return scope
  }
}

export type KnowledgeSelectionIntentCompat =
  | KnowledgeSelectionIntent
  | { readonly mode: 'explicit_select'; readonly selectedKbIds: readonly string[]; readonly strictFailClosed?: boolean }

export type ExternalDynamicContainerState =
  | 'verified'
  | 'inaccessible'
  | 'expired'
  | 'stale'
  | 'pending'
  | 'unsupported'

export interface KnowledgePartitionDescriptor {
  readonly layer?: SixLayerOwnershipAlias
  readonly ownerId?: string
}

export interface KnowledgeOrganizationAuthorization {
  readonly denied?: boolean
  readonly userId?: string
  readonly orgIds?: readonly string[]
  readonly businessDomainIds?: readonly string[]
  readonly domainIds?: readonly string[]
  readonly businessScenarioIds?: readonly string[]
  readonly scenarioIds?: readonly string[]
  readonly companyIds?: readonly string[]
  /** Exact single-layer allowlist; never bubbles upward to higher or sibling layers. */
  readonly allowedLayers?: readonly SixLayerOwnershipAlias[]
  readonly deniedLayers?: readonly SixLayerOwnershipAlias[]
  readonly allowedBaseIds?: readonly string[]
  readonly deniedBaseIds?: readonly string[]
  readonly partitionsByBaseId?: Readonly<Record<string, KnowledgePartitionDescriptor>>
}

export interface ExpertWorkflowKnowledgeDeclaration {
  readonly expertId?: string | null
  readonly workflowSlug?: string | null
  readonly allowedBaseIds?: readonly string[]
  readonly allowedLayers?: readonly SixLayerOwnershipAlias[]
  /** When true, restricts the expert to its enabled bindings in `expert-kb-bindings.ts`. */
  readonly enforceRegisteredBindings?: boolean
}

export interface KnowledgeCoverageGap {
  readonly baseId: string
  readonly baseName: string
  readonly containerIds: readonly string[]
  readonly reason: 'inaccessible' | 'expired' | 'stale' | 'connector_removed' | 'unverified_range'
  readonly broadenedToWorkspace: false
  readonly detail: string
}

export interface KnowledgeCandidatePartitionItem {
  readonly itemId: string
  readonly baseId: string
  readonly title: string
  readonly content: string
  readonly sourceRef?: string
  readonly layer?: SixLayerOwnershipAlias
  readonly ownerId?: string
}

export interface GuardedVisibleKnowledgeHit {
  readonly itemId: string
  readonly baseId: string
  readonly baseName: string
  readonly layer: ShortSixLayerName
  readonly title: string
  readonly snippet: string
  readonly sourceRef?: string
}

export interface KnowledgeThreeWayIntersectionVerdict {
  readonly status: 'ok' | 'coverage_gap' | 'explicit_none' | 'denied'
  readonly coverageGap: boolean
  readonly coverageGaps: readonly KnowledgeCoverageGap[]
  readonly orgAuthorizedBaseIds: readonly string[]
  readonly expertDeclaredBaseIds: readonly string[]
  readonly selectionIntentBaseIds: readonly string[]
  readonly effectiveBaseIds: readonly string[]
  readonly deniedBaseIds: readonly string[]
  readonly c07Record: C07AuthorizationRecord
  readonly c07Appended: boolean
}

export interface GuardedKnowledgeRetrievalOutcome {
  readonly verdict: KnowledgeThreeWayIntersectionVerdict
  readonly visibleHits: readonly GuardedVisibleKnowledgeHit[]
  readonly redactedCount: number
  readonly deniedCount: number
  /** Exact `有 N 条你无权查看的依据` when `redactedCount > 0`, otherwise `null`. */
  readonly deniedNotice: string | null
}

function resolveBaseLayerAndOwner(
  base: KnowledgeBaseSummary,
  orgAuth?: KnowledgeOrganizationAuthorization,
): { readonly scope: KnowledgeOwnershipScope; readonly ownerId: string; readonly hasExplicitOwner: boolean } {
  const partition = orgAuth?.partitionsByBaseId?.[base.baseId]
  const rawScope = partition?.layer ?? base.ownershipScope ?? base.mcpBinding?.ownershipScope ?? 'personal'
  const scope = normalizeSixLayerOwnership(rawScope) ?? 'personal'
  if (scope === 'sage_pack') {
    return { scope: 'sage_pack', ownerId: 'sage_pack', hasExplicitOwner: true }
  }
  if (typeof partition?.ownerId === 'string' && partition.ownerId.trim() !== '') {
    return { scope, ownerId: partition.ownerId.trim(), hasExplicitOwner: true }
  }
  return { scope, ownerId: base.baseId, hasExplicitOwner: false }
}

export function isPartitionAuthorizedAcrossSixLayers(input: {
  readonly scope: KnowledgeOwnershipScope
  readonly ownerId: string
  readonly hasExplicitOwner: boolean
  readonly baseId?: string
  readonly orgAuth?: KnowledgeOrganizationAuthorization
}): boolean {
  const org = input.orgAuth
  if (org === undefined) return true
  if (org.denied === true) return false
  if (input.baseId !== undefined && org.deniedBaseIds?.includes(input.baseId) === true) return false
  if (input.baseId !== undefined && org.allowedBaseIds !== undefined && !org.allowedBaseIds.includes(input.baseId)) {
    return false
  }
  if (org.deniedLayers !== undefined) {
    const deniedSet = new Set(org.deniedLayers.map(normalizeSixLayerOwnership).filter((x): x is KnowledgeOwnershipScope => x !== null))
    if (deniedSet.has(input.scope)) return false
  }
  if (org.allowedLayers !== undefined) {
    const allowedSet = new Set(org.allowedLayers.map(normalizeSixLayerOwnership).filter((x): x is KnowledgeOwnershipScope => x !== null))
    if (!allowedSet.has(input.scope)) return false
  }

  const hasActorIdentityGrants = org.userId !== undefined
    || org.orgIds !== undefined
    || org.businessDomainIds !== undefined
    || org.domainIds !== undefined
    || org.businessScenarioIds !== undefined
    || org.scenarioIds !== undefined
    || org.companyIds !== undefined

  if (!hasActorIdentityGrants) return true

  const actor: KnowledgeActorGrants = {
    userId: org.userId ?? '',
    orgIds: org.orgIds ?? [],
    businessDomainIds: [...(org.businessDomainIds ?? []), ...(org.domainIds ?? [])],
    businessScenarioIds: [...(org.businessScenarioIds ?? []), ...(org.scenarioIds ?? [])],
    companyIds: org.companyIds ?? [],
  }

  if (input.hasExplicitOwner) {
    return canAccessKnowledge(actor, {
      scope: input.scope,
      ownerId: input.ownerId,
      accessTiers: ['retrieve', 'cite_external'],
    })
  }

  // Without an explicit partition ownerId on the record, check exact single-layer grant presence
  // without ever bubbling another layer's grant upward or downward.
  switch (input.scope) {
    case 'personal':
      return actor.userId.trim() !== ''
    case 'org':
      return actor.orgIds.length > 0 && (input.baseId === undefined || actor.orgIds.includes('*') || actor.orgIds.includes(input.baseId) || org.allowedLayers !== undefined || org.allowedBaseIds !== undefined || !actor.orgIds.some((id) => id.startsWith('kb-')))
        ? actor.orgIds.length > 0
        : false
    case 'business_domain':
      return actor.businessDomainIds.length > 0
    case 'business_scenario':
      return actor.businessScenarioIds.length > 0
    case 'company':
      return actor.companyIds.length > 0
    case 'sage_pack':
      return true
    default:
      return false
  }
}

function inspectOrgPolicyFile(root: string, nowIso: string): {
  readonly fileDenyAll: boolean
  readonly allowLocalRead: boolean
  readonly allowExternalRead: boolean
} {
  const loaded = loadOrganizationPolicy({
    policyPath: join(root, DATA_FILES.organizationPolicy),
    readFileBytes: (p) => readFileSync(p),
  })
  if (loaded.kind === 'unavailable') {
    return { fileDenyAll: false, allowLocalRead: true, allowExternalRead: true }
  }
  if (loaded.kind !== 'loaded') {
    return { fileDenyAll: true, allowLocalRead: false, allowExternalRead: false }
  }
  const nowMs = Date.parse(nowIso)
  const fromMs = Date.parse(loaded.policy.validFrom)
  const expMs = Date.parse(loaded.policy.expiresAt)
  if (Number.isFinite(nowMs) && (nowMs < fromMs || nowMs > expMs)) {
    return { fileDenyAll: true, allowLocalRead: false, allowExternalRead: false }
  }
  const effects = new Set(loaded.policy.grants.map((g) => g.effectClass))
  return {
    fileDenyAll: false,
    allowLocalRead: effects.has('local-read'),
    allowExternalRead: effects.has('external-read') || effects.has('external-write'),
  }
}

function checkExternalContainerGap(
  base: KnowledgeBaseSummary,
  externalContainerStates?: Readonly<Record<string, ExternalDynamicContainerState>>,
): KnowledgeCoverageGap | null {
  if (base.kind !== 'mcp') return null
  const binding = base.mcpBinding
  if (binding === undefined || binding.connectorRemoved === true) {
    return {
      baseId: base.baseId,
      baseName: base.name,
      containerIds: [],
      reason: 'connector_removed',
      broadenedToWorkspace: false,
      detail: `外部知识库「${base.name}」连接器已移除（coverage_gap），未回退扩大至全工作区检索`,
    }
  }
  const range = binding.sourceRange
  const containerIds = range?.containerRefs.map((c) => c.externalId) ?? []
  const overrideByBase = externalContainerStates?.[base.baseId]
  const overrideByContainer = containerIds
    .map((cid) => externalContainerStates?.[cid])
    .find((st): st is ExternalDynamicContainerState => st !== undefined && st !== 'verified')
  const effectiveState: ExternalDynamicContainerState | undefined = overrideByBase
    ?? overrideByContainer
    ?? range?.validationState

  if (effectiveState === 'inaccessible' || effectiveState === 'expired' || effectiveState === 'stale') {
    const reasonLabel = effectiveState === 'expired' ? '授权已过期' : effectiveState === 'inaccessible' ? '容器不可访问' : '范围校验已失效'
    return {
      baseId: base.baseId,
      baseName: base.name,
      containerIds,
      reason: effectiveState,
      broadenedToWorkspace: false,
      detail: `外部动态容器「${base.name}」${reasonLabel}（coverage_gap），禁止静默扩大到全工作区检索`,
    }
  }
  if (range !== undefined && range.rangeMode === 'scoped_containers' && effectiveState !== 'verified') {
    return {
      baseId: base.baseId,
      baseName: base.name,
      containerIds,
      reason: 'unverified_range',
      broadenedToWorkspace: false,
      detail: `外部受控容器「${base.name}」范围未通过验证（coverage_gap），禁止扩大到全工作区检索`,
    }
  }
  return null
}

export function evaluateKnowledgeThreeWayIntersection(input: {
  readonly root: string
  readonly bases: readonly KnowledgeBaseSummary[]
  readonly knowledgeSelection?: KnowledgeSelectionIntentCompat
  readonly persistedSelectedBaseIds?: readonly string[]
  readonly persistedExcludedBaseIds?: readonly string[]
  readonly effectiveExpertId?: string | null
  readonly organizationAuthorization?: KnowledgeOrganizationAuthorization
  readonly expertWorkflowDeclaration?: ExpertWorkflowKnowledgeDeclaration
  readonly externalContainerStates?: Readonly<Record<string, ExternalDynamicContainerState>>
  readonly matterRef?: string | null
  readonly nowIso?: string
  readonly recordC07Ledger?: boolean
  readonly additionalDeniedCount?: number
}): KnowledgeThreeWayIntersectionVerdict {
  const nowIso = input.nowIso ?? new Date().toISOString()
  const citableBases = input.bases.filter((b) => b.citationEnabled !== false)
  const byId = new Map(citableBases.map((b) => [b.baseId, b]))
  const policyFile = inspectOrgPolicyFile(input.root, nowIso)

  // 1. Dimension A: 组织授权 (6 layers, single-select, zero upward bubbling)
  const orgAuthorizedBaseIds: string[] = []
  for (const base of citableBases) {
    if (policyFile.fileDenyAll) continue
    if (base.kind === 'mcp' && !policyFile.allowExternalRead) continue
    if (base.kind !== 'mcp' && !policyFile.allowLocalRead) continue
    const desc = resolveBaseLayerAndOwner(base, input.organizationAuthorization)
    if (isPartitionAuthorizedAcrossSixLayers({
      scope: desc.scope,
      ownerId: desc.ownerId,
      hasExplicitOwner: desc.hasExplicitOwner,
      baseId: base.baseId,
      ...(input.organizationAuthorization === undefined ? {} : { orgAuth: input.organizationAuthorization }),
    })) {
      orgAuthorizedBaseIds.push(base.baseId)
    }
  }
  const orgSet = new Set(orgAuthorizedBaseIds)

  // 2. Dimension B: 专家/工作流声明
  const decl = input.expertWorkflowDeclaration
  const expertId = decl?.expertId ?? input.effectiveExpertId ?? null
  const overridesRead = readExpertKnowledgeBindings(input.root)
  const explicitDisabledByExpert = new Set(
    overridesRead.state === 'read' && expertId !== null
      ? overridesRead.entries.filter((e) => e.expertId === expertId && !e.enabled).map((e) => e.baseId)
      : [],
  )
  let declAllowedIds: Set<string>
  if (decl !== undefined) {
    let candidates = citableBases.map((b) => b.baseId)
    if (decl.allowedBaseIds !== undefined) {
      const allowedSet = new Set(decl.allowedBaseIds)
      candidates = candidates.filter((id) => allowedSet.has(id))
    }
    if (decl.allowedLayers !== undefined) {
      const allowedLayers = new Set(
        decl.allowedLayers.map(normalizeSixLayerOwnership).filter((x): x is KnowledgeOwnershipScope => x !== null),
      )
      candidates = candidates.filter((id) => {
        const b = byId.get(id)
        if (b === undefined) return false
        const layer = resolveBaseLayerAndOwner(b, input.organizationAuthorization).scope
        return allowedLayers.has(layer)
      })
    }
    if (decl.enforceRegisteredBindings === true && expertId !== null) {
      const boundIds = new Set(
        resolveExpertKnowledgeBases(input.root, expertId, { bases: citableBases })
          .filter((b): b is typeof b & { readonly baseId: string } => b.baseId !== null && b.enabled)
          .map((b) => b.baseId),
      )
      candidates = candidates.filter((id) => boundIds.has(id))
    }
    declAllowedIds = new Set(candidates.filter((id) => !explicitDisabledByExpert.has(id)))
  } else {
    declAllowedIds = new Set(citableBases.map((b) => b.baseId).filter((id) => !explicitDisabledByExpert.has(id)))
  }
  const expertDeclaredBaseIds = [...declAllowedIds]

  // 3. Dimension C: 本次选库边界 (KnowledgeSelectionIntent)
  const excludedSet = new Set(input.persistedExcludedBaseIds ?? [])
  const sel = input.knowledgeSelection
  const isExplicitSelect = sel?.mode === 'explicit_selected' || sel?.mode === 'explicit_select'
  let selectionIntentBaseIds: string[] = []
  if (sel?.mode === 'explicit_none') {
    selectionIntentBaseIds = []
  } else if (isExplicitSelect) {
    // Explicit selection NEVER merges expert defaults or broadens to other workspace bases.
    selectionIntentBaseIds = [...new Set(sel.selectedKbIds)].filter((id) => !excludedSet.has(id))
  } else if (sel?.mode === 'use_default') {
    const merged = new Set<string>(sel.resolvedDefaultKbIds)
    for (const id of input.persistedSelectedBaseIds ?? []) merged.add(id)
    if (expertId !== null) {
      for (const b of resolveExpertKnowledgeBases(input.root, expertId, { bases: citableBases })) {
        if (b.baseId !== null && b.enabled) merged.add(b.baseId)
      }
    }
    selectionIntentBaseIds = [...merged].filter((id) => !excludedSet.has(id))
  } else {
    const merged = new Set<string>(input.persistedSelectedBaseIds ?? [])
    if (expertId !== null) {
      for (const b of resolveExpertKnowledgeBases(input.root, expertId, { bases: citableBases })) {
        if (b.baseId !== null && b.enabled) merged.add(b.baseId)
      }
    }
    selectionIntentBaseIds = [...merged].filter((id) => !excludedSet.has(id))
  }

  // True 3-way intersection: OrgAuth ∩ ExpertWorkflowDecl ∩ SelectionIntent
  const rawIntersected = selectionIntentBaseIds.filter((id) => orgSet.has(id) && declAllowedIds.has(id))
  const deniedBaseIds = selectionIntentBaseIds.filter((id) => !orgSet.has(id) || !declAllowedIds.has(id))

  // Check 39b external dynamic containers (`inaccessible | expired | stale`)
  const coverageGaps: KnowledgeCoverageGap[] = []
  const effectiveBaseIds: string[] = []
  for (const baseId of rawIntersected) {
    const base = byId.get(baseId)
    if (base === undefined) continue
    const gap = checkExternalContainerGap(base, input.externalContainerStates)
    if (gap !== null && (isExplicitSelect || gap.reason === 'inaccessible' || gap.reason === 'expired' || gap.reason === 'stale')) {
      coverageGaps.push(gap)
      continue
    }
    effectiveBaseIds.push(baseId)
  }

  const coverageGap = coverageGaps.length > 0
  const deniedByOrg = selectionIntentBaseIds.some((id) => byId.has(id) && !orgSet.has(id))
    || policyFile.fileDenyAll
    || input.organizationAuthorization?.denied === true
  const deniedByDecl = selectionIntentBaseIds.some((id) => byId.has(id) && !declAllowedIds.has(id))
  const extraDenied = (input.additionalDeniedCount ?? 0) > 0

  const orgState: DimensionState = deniedByOrg || extraDenied
    ? 'denied'
    : (input.organizationAuthorization !== undefined || !policyFile.fileDenyAll ? 'granted' : 'unknown')
  const declState: DimensionState = deniedByDecl
    ? 'denied'
    : (decl !== undefined || expertId !== null ? 'granted' : 'unknown')
  const connectorState: DimensionState = coverageGap
    ? 'denied'
    : effectiveBaseIds.some((id) => byId.get(id)?.kind === 'mcp')
      ? 'granted'
      : 'unknown'
  const selectionState: DimensionState = sel?.mode === 'explicit_none'
    ? 'denied'
    : sel !== undefined || selectionIntentBaseIds.length > 0
      ? 'granted'
      : 'unknown'
  const initiatorState: DimensionState = deniedByOrg
    && selectionIntentBaseIds.some((id) => {
      const b = byId.get(id)
      return b !== undefined && resolveBaseLayerAndOwner(b, input.organizationAuthorization).scope === 'personal'
    })
    ? 'denied'
    : 'granted'
  const companyState: DimensionState = policyFile.fileDenyAll || input.organizationAuthorization?.denied === true
    ? 'denied'
    : 'granted'

  const permission = decideToolPermission({
    effect: 'read_only',
    dimensions: {
      company_open: companyState,
      org_domain_scenario_grant: orgState,
      expert_workflow_declaration: declState,
      initiator_access: initiatorState,
      connector_account_tier: connectorState,
      task_frozen_knowledge_selection: selectionState,
    },
  })

  const modeLabel = sel?.mode ?? 'implicit'
  const c07Record = buildC07Record({
    at: nowIso,
    toolName: 'knowledge_center_3way_intersection',
    matterRef: input.matterRef ?? null,
    effect: 'read_only',
    decision: {
      ...permission,
      reason: `kb-3way-guard(mode=${modeLabel}): org=[${orgAuthorizedBaseIds.join(',')}] decl=[${expertDeclaredBaseIds.join(',')}] sel=[${selectionIntentBaseIds.join(',')}] effective=[${effectiveBaseIds.join(',')}] deniedBases=[${deniedBaseIds.join(',')}] coverageGap=${String(coverageGap)} redacted=${String(input.additionalDeniedCount ?? 0)}`,
    },
  })

  let c07Appended = false
  if (input.recordC07Ledger === true) {
    c07Appended = createC07Ledger(c07LedgerPath(input.root)).append(c07Record)
  }

  const status: KnowledgeThreeWayIntersectionVerdict['status'] = sel?.mode === 'explicit_none'
    ? 'explicit_none'
    : coverageGap
      ? 'coverage_gap'
      : (deniedBaseIds.length > 0 && effectiveBaseIds.length === 0)
        ? 'denied'
        : 'ok'

  return {
    status,
    coverageGap,
    coverageGaps,
    orgAuthorizedBaseIds,
    expertDeclaredBaseIds,
    selectionIntentBaseIds,
    effectiveBaseIds,
    deniedBaseIds,
    c07Record,
    c07Appended,
  }
}

export function executeGuardedKnowledgeRetrieval(input: {
  readonly root: string
  readonly query: string
  readonly knowledgeSelection: KnowledgeSelectionIntentCompat
  readonly organizationAuthorization?: KnowledgeOrganizationAuthorization
  readonly expertWorkflowDeclaration?: ExpertWorkflowKnowledgeDeclaration
  readonly externalContainerStates?: Readonly<Record<string, ExternalDynamicContainerState>>
  readonly candidatePartitionItems?: readonly KnowledgeCandidatePartitionItem[]
  readonly effectiveExpertId?: string | null
  readonly matterRef?: string | null
  readonly limit?: number
  readonly nowIso?: string
  readonly recordC07Ledger?: boolean
}): GuardedKnowledgeRetrievalOutcome {
  const kbRead = readKnowledgeBases(input.root)
  const bases = kbRead.state === 'read' ? kbRead.bases : []
  const byId = new Map(bases.map((b) => [b.baseId, b]))
  const limit = input.limit ?? 10
  const nowIso = input.nowIso ?? new Date().toISOString()

  const preVerdict = evaluateKnowledgeThreeWayIntersection({
    root: input.root,
    bases,
    knowledgeSelection: input.knowledgeSelection,
    ...(input.effectiveExpertId === undefined ? {} : { effectiveExpertId: input.effectiveExpertId }),
    ...(input.organizationAuthorization === undefined ? {} : { organizationAuthorization: input.organizationAuthorization }),
    ...(input.expertWorkflowDeclaration === undefined ? {} : { expertWorkflowDeclaration: input.expertWorkflowDeclaration }),
    ...(input.externalContainerStates === undefined ? {} : { externalContainerStates: input.externalContainerStates }),
    ...(input.matterRef === undefined ? {} : { matterRef: input.matterRef }),
    nowIso,
    recordC07Ledger: false,
  })

  const effectiveSet = new Set(preVerdict.effectiveBaseIds)
  const orgSet = new Set(preVerdict.orgAuthorizedBaseIds)
  const declSet = new Set(preVerdict.expertDeclaredBaseIds)
  const queryTerms = tokenizeRecallQuery(input.query)

  const matchesQuery = (title: string, content: string): boolean => {
    if (queryTerms.length === 0) return true
    const docTerms = new Set([...tokenizeRecallQuery(title), ...tokenizeRecallQuery(content)])
    return queryTerms.some((term) => docTerms.has(term))
      || title.toLowerCase().includes(input.query.trim().toLowerCase())
      || content.toLowerCase().includes(input.query.trim().toLowerCase())
  }

  // Collect candidate items ONLY inside the requested selection scope (never broadening to
  // unrelated workspace bases when explicit_select hits an inaccessible/expired 39b container),
  // plus any explicitly provided multi-partition candidate hits from an upstream index scan.
  const rawPool: KnowledgeCandidatePartitionItem[] = []
  if (input.candidatePartitionItems !== undefined) {
    rawPool.push(...input.candidatePartitionItems)
  } else if (input.knowledgeSelection.mode !== 'explicit_none' && !preVerdict.coverageGap) {
    const scanBaseIds = input.knowledgeSelection.mode === 'explicit_selected' || input.knowledgeSelection.mode === 'explicit_select'
      ? input.knowledgeSelection.selectedKbIds
      : bases.filter((b) => b.citationEnabled !== false && b.kind !== 'mcp').map((b) => b.baseId)
    for (const baseId of new Set(scanBaseIds)) {
      const base = byId.get(baseId)
      if (base === undefined || base.citationEnabled === false || base.kind === 'mcp') continue
      const entries = readKnowledgeEntries(input.root, baseId)
      if (entries === null) continue
      for (const entry of entries) {
        if (entry.citationEnabled === false) continue
        rawPool.push({
          itemId: entry.entryId,
          baseId,
          title: entry.title,
          content: entry.content,
          ...(entry.sourceRef === undefined ? {} : { sourceRef: entry.sourceRef }),
        })
      }
    }
  } else if (preVerdict.coverageGap && effectiveSet.size > 0) {
    // Only scan surviving verified bases in the explicit selection, NEVER broadening outside it.
    for (const baseId of effectiveSet) {
      const base = byId.get(baseId)
      if (base === undefined || base.citationEnabled === false || base.kind === 'mcp') continue
      const entries = readKnowledgeEntries(input.root, baseId)
      if (entries === null) continue
      for (const entry of entries) {
        if (entry.citationEnabled === false) continue
        rawPool.push({
          itemId: entry.entryId,
          baseId,
          title: entry.title,
          content: entry.content,
          ...(entry.sourceRef === undefined ? {} : { sourceRef: entry.sourceRef }),
        })
      }
    }
  }

  const visibleHits: GuardedVisibleKnowledgeHit[] = []
  let deniedCount = 0

  for (const item of rawPool) {
    if (!matchesQuery(item.title, item.content)) continue
    const base = byId.get(item.baseId)
    const itemLayer = item.layer !== undefined
      ? (normalizeSixLayerOwnership(item.layer) ?? 'personal')
      : (base !== undefined ? resolveBaseLayerAndOwner(base, input.organizationAuthorization).scope : 'personal')
    const itemHasExplicitOwner = typeof item.ownerId === 'string' && item.ownerId.trim() !== ''
    const itemOwner = itemHasExplicitOwner
      ? item.ownerId!.trim()
      : (base !== undefined ? resolveBaseLayerAndOwner(base, input.organizationAuthorization).ownerId : item.baseId)

    const itemOrgAllowed = isPartitionAuthorizedAcrossSixLayers({
      scope: itemLayer,
      ownerId: itemOwner,
      hasExplicitOwner: itemHasExplicitOwner || (base !== undefined && resolveBaseLayerAndOwner(base, input.organizationAuthorization).hasExplicitOwner),
      baseId: item.baseId,
      ...(input.organizationAuthorization === undefined ? {} : { orgAuth: input.organizationAuthorization }),
    }) && (base === undefined || orgSet.has(item.baseId))

    const declLayersAllowed = input.expertWorkflowDeclaration?.allowedLayers === undefined
      ? true
      : input.expertWorkflowDeclaration.allowedLayers
          .map(normalizeSixLayerOwnership)
          .some((l) => l === itemLayer)
    const itemDeclAllowed = declLayersAllowed && (
      base !== undefined
        ? declSet.has(item.baseId)
        : (input.expertWorkflowDeclaration?.allowedBaseIds === undefined
          || input.expertWorkflowDeclaration.allowedBaseIds.includes(item.baseId))
    )
    const itemSelectionAllowed = input.knowledgeSelection.mode === 'explicit_none'
      ? false
      : (input.knowledgeSelection.mode === 'explicit_selected' || input.knowledgeSelection.mode === 'explicit_select')
        ? input.knowledgeSelection.selectedKbIds.includes(item.baseId)
        : (effectiveSet.has(item.baseId) || (base === undefined && preVerdict.selectionIntentBaseIds.includes(item.baseId)))

    if (!itemOrgAllowed || !itemDeclAllowed || !itemSelectionAllowed || (base !== undefined && !effectiveSet.has(item.baseId))) {
      // Physically strip title, content, snippet, and sourceRef — count ONLY!
      deniedCount += 1
      continue
    }

    if (visibleHits.length < limit) {
      visibleHits.push({
        itemId: item.itemId,
        baseId: item.baseId,
        baseName: base?.name ?? item.baseId,
        layer: toShortSixLayerName(itemLayer),
        title: item.title,
        snippet: item.content.replace(/\s+/gu, ' ').trim().slice(0, 320),
        ...(item.sourceRef === undefined ? {} : { sourceRef: item.sourceRef }),
      })
    }
  }

  const finalVerdict = evaluateKnowledgeThreeWayIntersection({
    root: input.root,
    bases,
    knowledgeSelection: input.knowledgeSelection,
    ...(input.effectiveExpertId === undefined ? {} : { effectiveExpertId: input.effectiveExpertId }),
    ...(input.organizationAuthorization === undefined ? {} : { organizationAuthorization: input.organizationAuthorization }),
    ...(input.expertWorkflowDeclaration === undefined ? {} : { expertWorkflowDeclaration: input.expertWorkflowDeclaration }),
    ...(input.externalContainerStates === undefined ? {} : { externalContainerStates: input.externalContainerStates }),
    ...(input.matterRef === undefined ? {} : { matterRef: input.matterRef }),
    nowIso,
    recordC07Ledger: input.recordC07Ledger !== false,
    additionalDeniedCount: deniedCount,
  })

  return {
    verdict: finalVerdict,
    visibleHits,
    redactedCount: deniedCount,
    deniedCount,
    deniedNotice: deniedEvidenceSentence(deniedCount),
  }
}
