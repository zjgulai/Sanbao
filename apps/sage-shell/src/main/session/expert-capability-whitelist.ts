/**
 * TKT-F2-02: Dynamic Runtime Tool & Knowledge Whitelist Resolver (`组织授权 ∩ 专家声明能力 ∩ 本次选库边界`).
 *
 * Recomputes the active turn or sub-branch expert's intersected tool categories, concrete tool
 * names, external MCP connectors, and knowledge base IDs whenever a session binds or switches
 * its lead expert or delegates a sub-branch to a seat expert, serializes the Host runtime
 * policy envelope for `bridge-endpoints.ts`, and appends a typed audit row to `c07-ledger.ts`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  getRecommendedConnectorSlugsForSeat,
  type ExpertMatterStage,
} from '../../base/expert-connector-bundles.js'
import { classifyMcpToolClass } from '../../base/mcp-tool-classifier.js'
import type { KnowledgeSelectionIntent } from '../../domain/evo-contracts.js'
import type { DimensionState } from '../../domain/tool-authorization.js'
import { DATA_FILES } from '../../persistence/data-files.js'
import { EXPERT_PRESET_BUNDLES } from '../../product/experts/expert-skill-bundles.js'
import {
  resolveExpertToolPolicy,
  toolCategoryOf,
  type ExpertToolProfileId,
} from '../../product/experts/expert-tool-policy.js'
import type { SagePaths } from '../../profile/paths.js'
import { loadOrganizationPolicy } from '../authority/organization-policy.js'
import { readExpertDirectory } from '../extensions/expert-directory-store.js'
import {
  loadStaticExpertKbRecommendations,
  resolveExpertKnowledgeBases,
} from '../knowledge/expert-kb-bindings.js'
import { readKnowledgeBases } from '../knowledge/knowledge-store.js'
import {
  normalizeMcpServerKey,
  type LiveMcpToolsSnapshot,
} from '../knowledge/session-kb-context.js'
import {
  c07LedgerPath,
  createC07Ledger,
  type C07ExpertWhitelistTrigger,
} from '../security/c07-ledger.js'
import type { SessionContextBindingEntry } from './context-bindings-store.js'

export const SAGE_RUNTIME_TOOL_POLICY_OPEN = '<sage_runtime_tool_policy>'
export const SAGE_RUNTIME_TOOL_POLICY_CLOSE = '</sage_runtime_tool_policy>'

const CANONICAL_HOST_TOOLS: readonly string[] = Object.freeze([
  'read',
  'read_file',
  'view_file',
  'list_dir',
  'grep',
  'grep_search',
  'glob',
  'find_by_name',
  'write',
  'write_file',
  'write_to_file',
  'edit',
  'edit_file',
  'apply_patch',
  'bash',
  'run_command',
  'terminal',
  'web_fetch',
  'web_search',
  'skill',
  'load_skill',
  'mcp__sage_commerce_operators__commerce_margin_calc',
  'mcp__sage_commerce_operators__commerce_freight_calc',
  'mcp__sage_commerce_operators__commerce_compliance_check',
  'mcp__sage_commerce_operators__gross_margin_breakeven_roas',
  'mcp__sage_commerce_operators__first_leg_dimensional_freight',
  'mcp__sage_commerce_operators__listing_compliance_threshold',
  'mcp__sage_commerce_operators__tiered_1688_procurement_quote',
  'mcp__sage_commerce_operators__workspace_memory_read',
  'mcp__sage_commerce_operators__workspace_memory_write',
  'mcp__sage_knowledge_recall__sage_knowledge_recall',
])

const LOCAL_READ_CATEGORIES: readonly string[] = Object.freeze([
  'read',
  'grep',
  'glob',
  'commerce_margin_calc',
  'commerce_freight_calc',
  'commerce_compliance_check',
  'gross_margin_breakeven_roas',
  'first_leg_dimensional_freight',
  'listing_compliance_threshold',
  'tiered_1688_procurement_quote',
])
const LOCAL_WRITE_CATEGORIES: readonly string[] = Object.freeze(['write', 'edit', 'bash'])
const EXTERNAL_READ_CATEGORIES: readonly string[] = Object.freeze(['web_fetch', 'mcp'])

export interface OrganizationCapabilityBoundary {
  readonly denied?: boolean
  readonly allowedCategories?: readonly string[]
  readonly deniedCategories?: readonly string[]
  readonly allowedTools?: readonly string[]
  readonly deniedTools?: readonly string[]
  readonly allowedMcpServers?: readonly string[]
  readonly allowedKnowledgeBaseIds?: readonly string[]
  readonly allowExternalWrite?: boolean
}

export interface HostRuntimeToolPolicyEnvelope {
  readonly presetId: string
  readonly expertId: string
  readonly allowedToolCategories: readonly string[]
  readonly allowedMcpServers: readonly string[]
  readonly allowExternalWrite: boolean
  readonly disableKnowledgeRecall?: boolean
  readonly allowedToolNames?: readonly string[]
}

export interface ExpertCapabilityWhitelistResolution {
  readonly expertId: string
  readonly presetId: string
  readonly profileId: ExpertToolProfileId
  readonly orgPolicyState: DimensionState
  readonly knowledgeScopeState: DimensionState
  readonly allowExternalWrite: boolean
  readonly disableKnowledgeRecall: boolean
  readonly allowedCategories: readonly string[]
  readonly allowedMcpServers: readonly string[]
  readonly allowedKnowledgeBaseIds: readonly string[]
  readonly allowedTools: readonly string[]
  readonly hostEnvelope: HostRuntimeToolPolicyEnvelope
}

const PRESET_TO_EXPERT_ID = new Map<string, string>(
  Object.entries(EXPERT_PRESET_BUNDLES).map(([expertId, bundle]) => [bundle.presetId.toLowerCase(), expertId]),
)

export function resolveCanonicalSeatIdentity(input: {
  readonly paths: SagePaths
  readonly explicitPresetOrExpert?: string | null
  readonly boundPresetId?: string | null
  readonly planLeadExpertId?: string | null
  readonly rawText?: string
}): { readonly expertId: string; readonly presetId: string; readonly customTools?: readonly string[] } | null {
  const customDir = readExpertDirectory(input.paths.root)
  const customExperts = customDir.state === 'read' ? customDir.experts : []

  const matchSingleToken = (raw: string | null | undefined) => {
    if (typeof raw !== 'string' || raw.trim() === '') return null
    const clean = raw.trim().replace(/^sage-expert-/iu, '')
    const upper = clean.toUpperCase()
    const lower = clean.toLowerCase()
    const customById = customExperts.find((u) => u.expertId.toUpperCase() === upper || u.name === clean)
    if (customById !== undefined) {
      return {
        expertId: customById.expertId,
        presetId: customById.expertId.toLowerCase(),
        customTools: customById.tools,
      }
    }
    const fromPreset = PRESET_TO_EXPERT_ID.get(lower)
    if (fromPreset !== undefined) {
      return { expertId: fromPreset, presetId: lower }
    }
    const bundle = EXPERT_PRESET_BUNDLES[upper]
    if (bundle !== undefined) {
      return { expertId: upper, presetId: bundle.presetId }
    }
    if (/^(?:AGT-(?:00[1-9]|0[1-4][0-9]|050)|MGT-00[1-3])$/u.test(upper)) {
      return { expertId: upper, presetId: lower }
    }
    return null
  }

  const text = input.rawText ?? ''
  const inlineMatch = text.match(/(?:推荐挂载专属技能包 \[|\[\s*@(?:preset|expert):)([^\]]+)\]/iu)?.[1]

  const fromInline = matchSingleToken(inlineMatch)
  if (fromInline !== null) return fromInline

  const fromExplicit = matchSingleToken(input.explicitPresetOrExpert)
  if (fromExplicit !== null) return fromExplicit

  if (text !== '') {
    const lowerText = text.toLowerCase()
    for (const usr of customExperts) {
      if (lowerText.includes(usr.expertId.toLowerCase()) || text.includes(`[@expert:${usr.name}]`)) {
        return { expertId: usr.expertId, presetId: usr.expertId.toLowerCase(), customTools: usr.tools }
      }
    }
    for (const [expertId, bundle] of Object.entries(EXPERT_PRESET_BUNDLES)) {
      if (lowerText.includes(expertId.toLowerCase()) || lowerText.includes(bundle.presetId.toLowerCase())) {
        return { expertId, presetId: bundle.presetId }
      }
    }
  }

  const fromBound = matchSingleToken(input.boundPresetId)
  if (fromBound !== null) return fromBound

  const fromPlan = matchSingleToken(input.planLeadExpertId)
  if (fromPlan !== null) return fromPlan

  return null
}

function readOrganizationBoundary(
  paths: SagePaths,
  nowIso: string,
  override?: OrganizationCapabilityBoundary,
): {
  readonly state: DimensionState
  readonly allowedCategories: ReadonlySet<string> | null
  readonly allowExternalWrite: boolean
  readonly allowedTools: ReadonlySet<string> | null
  readonly deniedTools: ReadonlySet<string>
  readonly allowedMcpServers: ReadonlySet<string> | null
  readonly allowedKnowledgeBaseIds: ReadonlySet<string> | null
} {
  const deniedTools = new Set((override?.deniedTools ?? []).map((t) => t.trim()).filter((t) => t !== ''))
  if (override?.denied === true) {
    return {
      state: 'denied',
      allowedCategories: new Set(),
      allowExternalWrite: false,
      allowedTools: new Set(),
      deniedTools,
      allowedMcpServers: new Set(),
      allowedKnowledgeBaseIds: new Set(),
    }
  }

  const loaded = loadOrganizationPolicy({
    policyPath: join(paths.root, DATA_FILES.organizationPolicy),
    readFileBytes: (p) => readFileSync(p),
  })

  if (loaded.kind === 'invalid') {
    return {
      state: 'denied',
      allowedCategories: new Set(),
      allowExternalWrite: false,
      allowedTools: new Set(),
      deniedTools,
      allowedMcpServers: new Set(),
      allowedKnowledgeBaseIds: new Set(),
    }
  }

  let fileCategories: Set<string> | null = null
  let fileAllowExternalWrite = true
  let state: DimensionState = 'unknown'

  if (loaded.kind === 'loaded') {
    const nowMs = Date.parse(nowIso)
    const fromMs = Date.parse(loaded.policy.validFrom)
    const expMs = Date.parse(loaded.policy.expiresAt)
    if (Number.isFinite(nowMs) && (nowMs < fromMs || nowMs > expMs)) {
      return {
        state: 'denied',
        allowedCategories: new Set(),
        allowExternalWrite: false,
        allowedTools: new Set(),
        deniedTools,
        allowedMcpServers: new Set(),
        allowedKnowledgeBaseIds: new Set(),
      }
    }
    state = 'granted'
    fileCategories = new Set<string>()
    const effectClasses = new Set(loaded.policy.grants.map((g) => g.effectClass))
    if (effectClasses.has('local-read')) {
      for (const cat of LOCAL_READ_CATEGORIES) fileCategories.add(cat)
    }
    if (effectClasses.has('local-write') || effectClasses.has('privileged')) {
      for (const cat of LOCAL_WRITE_CATEGORIES) fileCategories.add(cat)
    }
    if (effectClasses.has('external-read') || effectClasses.has('external-write')) {
      for (const cat of EXTERNAL_READ_CATEGORIES) fileCategories.add(cat)
    }
    fileAllowExternalWrite = effectClasses.has('external-write')
  }

  if (override !== undefined) {
    state = 'granted'
  }

  let allowedCategories: Set<string> | null = fileCategories
  if (override?.allowedCategories !== undefined) {
    const overrideSet = new Set(override.allowedCategories)
    allowedCategories = allowedCategories === null
      ? overrideSet
      : new Set([...allowedCategories].filter((cat) => overrideSet.has(cat)))
  }
  if (override?.deniedCategories !== undefined && override.deniedCategories.length > 0) {
    const base = allowedCategories ?? new Set([
      ...LOCAL_READ_CATEGORIES,
      ...LOCAL_WRITE_CATEGORIES,
      ...EXTERNAL_READ_CATEGORIES,
    ])
    for (const cat of override.deniedCategories) base.delete(cat)
    allowedCategories = base
  }

  const allowExternalWrite = fileAllowExternalWrite && (override?.allowExternalWrite ?? true)
  const allowedTools = override?.allowedTools === undefined ? null : new Set(override.allowedTools)
  const allowedMcpServers = override?.allowedMcpServers === undefined
    ? null
    : new Set(override.allowedMcpServers.map(normalizeMcpServerKey))
  const allowedKnowledgeBaseIds = override?.allowedKnowledgeBaseIds === undefined
    ? null
    : new Set(override.allowedKnowledgeBaseIds)

  return {
    state,
    allowedCategories,
    allowExternalWrite,
    allowedTools,
    deniedTools,
    allowedMcpServers,
    allowedKnowledgeBaseIds,
  }
}

function isCandidateToolPermitted(
  toolName: string,
  allowedCategories: ReadonlySet<string>,
  allowedMcpServers: ReadonlySet<string>,
  allowExternalWrite: boolean,
  disableKnowledgeRecall: boolean,
  orgAllowedTools: ReadonlySet<string> | null,
  orgDeniedTools: ReadonlySet<string>,
): boolean {
  const clean = toolName.trim()
  if (clean === '' || orgDeniedTools.has(clean)) return false
  if (orgAllowedTools !== null && !orgAllowedTools.has(clean)) return false
  if (allowedCategories.size === 0) return false
  if (clean === 'skill' || clean === 'load_skill') return true

  const isReadOnlySeat = !allowedCategories.has('write') && !allowedCategories.has('edit') && !allowedCategories.has('bash')

  if (!clean.startsWith('mcp__')) {
    const category = toolCategoryOf(clean)
    return category === null ? true : allowedCategories.has(category)
  }

  if (!allowExternalWrite && classifyMcpToolClass(clean) === 'write') return false
  if (isReadOnlySeat && classifyMcpToolClass(clean) === 'write') return false

  const rest = clean.slice('mcp__'.length)
  const sepIdx = rest.indexOf('__')
  if (sepIdx <= 0) return false
  const serverKey = normalizeMcpServerKey(rest.slice(0, sepIdx))
  const rawTool = rest.slice(sepIdx + 2)

  if (serverKey === 'sage_commerce_operators') {
    if (
      rawTool === 'commerce_margin_calc'
      || rawTool === 'commerce_freight_calc'
      || rawTool === 'commerce_compliance_check'
      || rawTool === 'gross_margin_breakeven_roas'
      || rawTool === 'first_leg_dimensional_freight'
      || rawTool === 'listing_compliance_threshold'
      || rawTool === 'tiered_1688_procurement_quote'
    ) {
      return allowedCategories.has(rawTool) || allowedCategories.has('bash')
    }
    return allowedCategories.has('mcp') || allowedCategories.has(rawTool)
  }
  if (serverKey === 'sage_knowledge_recall') {
    return !disableKnowledgeRecall && allowedCategories.has('mcp')
  }
  if (!allowedCategories.has('mcp')) return false
  return allowedMcpServers.has('*') || allowedMcpServers.has(serverKey)
}

export function resolveDynamicExpertCapabilityWhitelist(input: {
  readonly paths: SagePaths
  readonly expertId: string
  readonly presetId: string
  readonly customDeclaredTools?: readonly string[]
  readonly stage?: ExpertMatterStage
  readonly persistedBinding?: SessionContextBindingEntry | null
  readonly knowledgeSelection?: KnowledgeSelectionIntent
  readonly liveMcpTools?: LiveMcpToolsSnapshot
  readonly catalogToolNames?: readonly string[]
  readonly organizationPolicy?: OrganizationCapabilityBoundary
  readonly nowIso?: string
}): ExpertCapabilityWhitelistResolution {
  const nowIso = input.nowIso ?? new Date().toISOString()
  const org = readOrganizationBoundary(input.paths, nowIso, input.organizationPolicy)

  const expertPolicy = input.customDeclaredTools !== undefined
    ? resolveExpertToolPolicy({
      declaredCategories: input.customDeclaredTools
        .map((t) => toolCategoryOf(t.trim()))
        .filter((cat): cat is string => cat !== null),
    })
    : resolveExpertToolPolicy({ expertId: input.expertId })

  const intersectedCategories = expertPolicy.allowedCategories.filter(
    (cat) => org.allowedCategories === null || org.allowedCategories.has(cat),
  )
  const allowedCategorySet = new Set(intersectedCategories)

  const kbRead = readKnowledgeBases(input.paths.root)
  const allBases = kbRead.state === 'read' ? kbRead.bases.filter((b) => b.citationEnabled !== false) : []
  const baseById = new Map(allBases.map((b) => [b.baseId, b]))
  const knownKbServerKeys = new Set<string>()
  for (const base of allBases) {
    if (base.kind === 'mcp' && base.mcpBinding !== undefined) {
      knownKbServerKeys.add(normalizeMcpServerKey(base.mcpBinding.mcpServerName))
    }
  }
  for (const rec of loadStaticExpertKbRecommendations()) {
    knownKbServerKeys.add(normalizeMcpServerKey(rec.serverName))
  }

  const expertBindings = resolveExpertKnowledgeBases(input.paths.root, input.expertId, { bases: allBases })
  const expertEnabledBindings = expertBindings.filter(
    (b): b is typeof b & { readonly baseId: string } => b.baseId !== null && b.enabled === true,
  )
  const expertDeclaredKbIds = expertEnabledBindings.map((b) => b.baseId)
  const hasExpertKbDeclarations = expertBindings.length > 0

  const excludedIds = new Set(input.persistedBinding?.excludedBaseIds ?? [])
  let knowledgeScopeState: DimensionState = 'unknown'
  let disableKnowledgeRecall = false
  let candidateKbIds: string[] = []

  if (input.knowledgeSelection?.mode === 'explicit_none') {
    knowledgeScopeState = 'denied'
    disableKnowledgeRecall = true
    candidateKbIds = []
  } else if (input.knowledgeSelection?.mode === 'explicit_selected') {
    knowledgeScopeState = 'granted'
    const selectedSet = new Set(input.knowledgeSelection.selectedKbIds)
    candidateKbIds = hasExpertKbDeclarations
      ? expertDeclaredKbIds.filter((id) => selectedSet.has(id) && !excludedIds.has(id))
      : [...selectedSet].filter((id) => baseById.has(id) && !excludedIds.has(id))
  } else if (input.knowledgeSelection?.mode === 'use_default') {
    knowledgeScopeState = 'granted'
    const defaultSet = new Set(input.knowledgeSelection.resolvedDefaultKbIds)
    const unionDefaults = new Set([...expertDeclaredKbIds, ...defaultSet])
    candidateKbIds = [...unionDefaults].filter(
      (id) => !excludedIds.has(id) && (!hasExpertKbDeclarations || expertDeclaredKbIds.includes(id) || defaultSet.has(id)),
    )
  } else if ((input.persistedBinding?.selectedBaseIds.length ?? 0) > 0) {
    knowledgeScopeState = 'granted'
    const persistedSet = new Set(input.persistedBinding!.selectedBaseIds)
    candidateKbIds = hasExpertKbDeclarations
      ? expertDeclaredKbIds.filter((id) => persistedSet.has(id) && !excludedIds.has(id))
      : [...persistedSet].filter((id) => baseById.has(id) && !excludedIds.has(id))
  } else {
    knowledgeScopeState = expertDeclaredKbIds.length > 0 ? 'granted' : 'unknown'
    candidateKbIds = expertDeclaredKbIds.filter((id) => !excludedIds.has(id))
  }

  const allowedKnowledgeBaseIds = org.state === 'denied'
    ? []
    : candidateKbIds.filter(
      (id) => baseById.has(id) && (org.allowedKnowledgeBaseIds === null || org.allowedKnowledgeBaseIds.has(id)),
    )

  const allowedKbServerKeys = new Set<string>()
  for (const kbId of allowedKnowledgeBaseIds) {
    const base = baseById.get(kbId)
    if (base?.kind === 'mcp' && base.mcpBinding !== undefined && base.mcpBinding.connectorRemoved !== true) {
      allowedKbServerKeys.add(normalizeMcpServerKey(base.mcpBinding.mcpServerName))
    }
  }

  const recommendedConnectors = input.customDeclaredTools !== undefined
    ? input.customDeclaredTools
      .filter((t) => t.trim().startsWith('mcp__'))
      .map((t) => {
        const rest = t.trim().slice('mcp__'.length)
        const idx = rest.indexOf('__')
        return idx > 0 ? normalizeMcpServerKey(rest.slice(0, idx)) : ''
      })
      .filter((s) => s !== '')
    : getRecommendedConnectorSlugsForSeat(input.expertId, input.stage ?? 'execution').map(normalizeMcpServerKey)

  const nonKbOperationalServers = recommendedConnectors.filter((slug) => !knownKbServerKeys.has(slug))
  const combinedMcpServers = [...new Set([...nonKbOperationalServers, ...allowedKbServerKeys])]
  const allowedMcpServers = org.state === 'denied' || !allowedCategorySet.has('mcp')
    ? []
    : combinedMcpServers.filter((srv) => org.allowedMcpServers === null || org.allowedMcpServers.has(srv))
  const allowedMcpServerSet = new Set(allowedMcpServers)

  const candidateToolPool = new Set<string>(input.catalogToolNames ?? CANONICAL_HOST_TOOLS)
  if (input.liveMcpTools?.state === 'read') {
    for (const tools of Object.values(input.liveMcpTools.toolsByServer)) {
      for (const toolName of tools) candidateToolPool.add(toolName)
    }
  }
  if (input.customDeclaredTools !== undefined) {
    for (const t of input.customDeclaredTools) {
      if (t.trim() !== '') candidateToolPool.add(t.trim())
    }
  }

  const customExplicitSet = input.customDeclaredTools !== undefined && input.customDeclaredTools.length > 0
    ? new Set(input.customDeclaredTools.map((t) => t.trim()).filter((t) => t !== ''))
    : null

  const allowedTools = [...candidateToolPool]
    .filter((toolName) => {
      if (customExplicitSet !== null && !customExplicitSet.has(toolName) && toolName !== 'skill' && toolName !== 'load_skill') {
        const cat = toolCategoryOf(toolName)
        if (cat === null || !allowedCategorySet.has(cat)) return false
      }
      return isCandidateToolPermitted(
        toolName,
        allowedCategorySet,
        allowedMcpServerSet,
        org.allowExternalWrite,
        disableKnowledgeRecall,
        org.allowedTools,
        org.deniedTools,
      )
    })
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

  const hostEnvelope: HostRuntimeToolPolicyEnvelope = {
    presetId: input.presetId,
    expertId: input.expertId,
    allowedToolCategories: intersectedCategories,
    allowedMcpServers,
    allowExternalWrite: org.allowExternalWrite,
    ...(disableKnowledgeRecall ? { disableKnowledgeRecall: true } : {}),
    ...(org.allowedTools !== null ? { allowedToolNames: allowedTools } : {}),
  }

  return {
    expertId: input.expertId,
    presetId: input.presetId,
    profileId: expertPolicy.profileId,
    orgPolicyState: org.state,
    knowledgeScopeState,
    allowExternalWrite: org.allowExternalWrite,
    disableKnowledgeRecall,
    allowedCategories: intersectedCategories,
    allowedMcpServers,
    allowedKnowledgeBaseIds,
    allowedTools,
    hostEnvelope,
  }
}

export function attachHostRuntimeToolPolicyEnvelope(
  promptText: string,
  envelope: HostRuntimeToolPolicyEnvelope,
): string {
  return `${promptText}\n${SAGE_RUNTIME_TOOL_POLICY_OPEN}${JSON.stringify(envelope)}${SAGE_RUNTIME_TOOL_POLICY_CLOSE}`
}

export function recordExpertWhitelistAuditIfNeeded(input: {
  readonly paths: SagePaths
  readonly matterRef: string
  readonly fromExpertId: string | null
  readonly trigger: C07ExpertWhitelistTrigger
  readonly resolution: ExpertCapabilityWhitelistResolution
  readonly nowIso?: string
}): boolean {
  const ledger = createC07Ledger(c07LedgerPath(input.paths.root))
  return ledger.appendExpertWhitelistRefresh({
    at: input.nowIso ?? new Date().toISOString(),
    matterRef: input.matterRef,
    fromExpertId: input.fromExpertId,
    toExpertId: input.resolution.expertId,
    presetId: input.resolution.presetId,
    profileId: input.resolution.profileId,
    trigger: input.trigger,
    orgPolicyState: input.resolution.orgPolicyState,
    knowledgeScopeState: input.resolution.knowledgeScopeState,
    allowExternalWrite: input.resolution.allowExternalWrite,
    allowedCategories: input.resolution.allowedCategories,
    allowedTools: input.resolution.allowedTools,
    allowedKnowledgeBaseIds: input.resolution.allowedKnowledgeBaseIds,
    allowedMcpServers: input.resolution.allowedMcpServers,
  })
}
