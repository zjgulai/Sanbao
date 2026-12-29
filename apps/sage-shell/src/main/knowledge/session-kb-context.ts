/**
 * MKB-08 (ADR-0588 D5): Resolves `ActiveBases` (manual U expert-bound - excluded, max 4) and
 * formats `<mcp_knowledge_protocol>` / `<untrusted_reference source="knowledge">` lines for
 * `<sage_context_bar>` (NA-04 tier 4 `kb` bucket) with live `mcp/tools` proof and honest fallback.
 */
import type { KnowledgeBaseSummary } from '../../appservice/contracts.js'
import type {
  KnowledgeQueryView,
  KnowledgeSelectionIntent,
  KnowledgeSourceView,
} from '../../domain/evo-contracts.js'
import { isRecord } from '../../base/record.js'
import {
  formatProtocolBundle,
  getDefaultKbProtocolTemplate,
  type KbProtocolBlockInput,
} from '../../product/experts/expert-kb-protocol.js'
import type { BridgeCaller } from '../runtime/bridge-answer.js'
import type { SessionContextBindingEntry } from '../session/context-bindings-store.js'
import {
  canonicalMcpRecommendationKey,
  loadStaticExpertKbRecommendations,
  resolveExpertKnowledgeBases,
} from './expert-kb-bindings.js'
import { readKnowledgeBases, readKnowledgeEntries } from './knowledge-store.js'
import { recallHybridWithQueryVector, tokenizeRecallQuery } from '../memory/memory-recall.js'
import { deniedEvidenceSentence } from '../../domain/knowledge-access.js'
import { c07LedgerPath, createC07Ledger } from '../security/c07-ledger.js'
import {
  evaluateKnowledgeThreeWayIntersection,
  type ExpertWorkflowKnowledgeDeclaration,
  type ExternalDynamicContainerState,
  type KnowledgeCoverageGap,
  type KnowledgeOrganizationAuthorization,
  type KnowledgeSelectionIntentCompat,
  type KnowledgeThreeWayIntersectionVerdict,
} from './knowledge-intersection-guard.js'

export {
  evaluateKnowledgeThreeWayIntersection,
  executeGuardedKnowledgeRetrieval,
  isPartitionAuthorizedAcrossSixLayers,
  normalizeSixLayerOwnership,
  toShortSixLayerName,
  type ExpertWorkflowKnowledgeDeclaration,
  type ExternalDynamicContainerState,
  type GuardedKnowledgeRetrievalOutcome,
  type GuardedVisibleKnowledgeHit,
  type KnowledgeCandidatePartitionItem,
  type KnowledgeCoverageGap,
  type KnowledgeOrganizationAuthorization,
  type KnowledgePartitionDescriptor,
  type KnowledgeSelectionIntentCompat,
  type KnowledgeThreeWayIntersectionVerdict,
  type ShortSixLayerName,
  type SixLayerOwnershipAlias,
} from './knowledge-intersection-guard.js'

const MAX_ACTIVE_BASES = 4

export interface LiveMcpToolsSnapshot {
  readonly state: 'read' | 'unavailable'
  readonly toolsByServer: Readonly<Record<string, readonly string[]>>
  readonly code?: string
}

export function normalizeMcpServerKey(name: string): string {
  return name.trim().toLowerCase().replace(/-/gu, '_')
}

export async function readLiveMcpToolsSnapshot(callBridge: BridgeCaller): Promise<LiveMcpToolsSnapshot> {
  try {
    const answer = await callBridge('mcp/tools', [{}])
    if (!isRecord(answer) || answer.ok !== true || !isRecord(answer.result) || !Array.isArray(answer.result.servers)) {
      const code = isRecord(answer) && typeof answer.code === 'string' && answer.code !== ''
        ? answer.code
        : 'mcp-tools-unavailable'
      return { state: 'unavailable', toolsByServer: {}, code }
    }
    const toolsByServer: Record<string, string[]> = {}
    for (const server of answer.result.servers) {
      if (!isRecord(server) || typeof server.serverName !== 'string' || !Array.isArray(server.tools)) continue
      const key = normalizeMcpServerKey(server.serverName)
      if (key === '') continue
      const names = server.tools.filter((t): t is string => typeof t === 'string' && t.trim() !== '')
      const prev = toolsByServer[key] ?? []
      toolsByServer[key] = [...new Set([...prev, ...names])]
    }
    return { state: 'read', toolsByServer }
  } catch (error) {
    const code = isRecord(error) && typeof error.code === 'string' && error.code !== ''
      ? error.code
      : 'bridge-host-not-ready'
    return { state: 'unavailable', toolsByServer: {}, code }
  }
}

function escapeProtocolFences(text: string): string {
  return text
    .replaceAll('</mcp_knowledge_protocol>', '‹/mcp_knowledge_protocol›')
    .replaceAll('<mcp_knowledge_protocol', '‹mcp_knowledge_protocol')
}

const GENERIC_UNAVAILABLE_FALLBACK = '外部知识库暂不可用，请仅基于当前可验证上下文作答。'

function resolveDefaultFallbackText(base: KnowledgeBaseSummary): string {
  const custom = base.mcpBinding?.unavailableFallbackText?.trim() ?? ''
  if (custom !== '' && custom !== GENERIC_UNAVAILABLE_FALLBACK) return custom
  const targetKey = canonicalMcpRecommendationKey(base.mcpBinding?.recommendedPresetRef ?? base.mcpBinding?.mcpServerName ?? '')
  if (targetKey !== '') {
    const rec = loadStaticExpertKbRecommendations().find((item) => normalizeMcpServerKey(item.serverName) === targetKey)
    if (rec !== undefined && rec.unavailableFallbackText.trim() !== '') {
      return rec.unavailableFallbackText.trim()
    }
  }
  return custom !== '' ? custom : '项目知识库暂不可用，请仅基于当前可验证上下文作答，禁止凭常识编造项目事实。'
}

function resolveActiveBases(
  root: string,
  bases: readonly KnowledgeBaseSummary[],
  combined: string,
  effectiveExpertId: string | null,
  persistedBinding: SessionContextBindingEntry | null,
  knowledgeSelection?: KnowledgeSelectionIntent | undefined,
): readonly KnowledgeBaseSummary[] {
  const byId = new Map(bases.map((base) => [base.baseId, base]))
  const selectedIds: string[] = []
  const seen = new Set<string>()
  const pushBase = (base: KnowledgeBaseSummary | undefined): void => {
    if (base === undefined || base.citationEnabled === false || seen.has(base.baseId) || selectedIds.length >= MAX_ACTIVE_BASES) return
    seen.add(base.baseId)
    selectedIds.push(base.baseId)
  }

  // EVO-R051: an explicit "no knowledge" intent is a real boundary, not an empty default. An
  // explicit selection is exactly the user's list; expert defaults are never silently merged.
  if (knowledgeSelection?.mode === 'explicit_none') return []
  if (knowledgeSelection?.mode === 'use_default') {
    for (const baseId of knowledgeSelection.resolvedDefaultKbIds) pushBase(byId.get(baseId))
  } else if (knowledgeSelection?.mode === 'explicit_selected') {
    for (const baseId of knowledgeSelection.selectedKbIds) pushBase(byId.get(baseId))
  }

  for (const baseId of persistedBinding?.selectedBaseIds ?? []) {
    pushBase(byId.get(baseId))
  }
  if (combined.includes('【关联知识库：')) {
    for (const base of bases) {
      if (combined.includes(base.name)) pushBase(base)
    }
  }

  if (effectiveExpertId !== null && (knowledgeSelection === undefined || knowledgeSelection.mode === 'use_default')) {
    const excluded = new Set(persistedBinding?.excludedBaseIds ?? [])
    const expertBindings = resolveExpertKnowledgeBases(root, effectiveExpertId, { bases })
      .filter((binding): binding is typeof binding & { readonly baseId: string } => (
        binding.baseId !== null && binding.enabled === true && !excluded.has(binding.baseId)
      ))
    const ordered = [
      ...expertBindings.filter((binding) => binding.role === 'primary'),
      ...expertBindings.filter((binding) => binding.role !== 'primary'),
    ]
    for (const binding of ordered) {
      pushBase(byId.get(binding.baseId))
    }
  }

  return selectedIds
    .map((baseId) => byId.get(baseId))
    .filter((base): base is KnowledgeBaseSummary => base !== undefined)
}

/**
 * T-W2-05 / EVO-R051: the strict-range gate for one send intent. Local bases are path-scoped;
 * an external MCP base must declare a source range. A scoped-container range must be verified.
 * Missing capability is a named refusal — never a silent fall-back to a broad full-library query.
 */
export function checkKnowledgeStrictScope(
  bases: readonly KnowledgeBaseSummary[],
  selectedIds: readonly string[],
): { readonly code: string; readonly baseNames: readonly string[] } | null {
  const byId = new Map(bases.map((base) => [base.baseId, base]))
  const missing: string[] = []
  const removed: string[] = []
  const unsupported: string[] = []
  const unverified: string[] = []
  for (const baseId of selectedIds) {
    const base = byId.get(baseId)
    if (base === undefined || base.citationEnabled === false) { missing.push(baseId); continue }
    if (base.mcpBinding?.connectorRemoved === true) { removed.push(base.name); continue }
    if (base.kind !== 'mcp') continue
    const range = base.mcpBinding?.sourceRange
    if (range === undefined) { unsupported.push(base.name); continue }
    if (range.rangeMode === 'scoped_containers' && range.validationState !== 'verified') unverified.push(base.name)
  }
  if (missing.length > 0) return { code: 'selection-knowledge-not-listed', baseNames: missing }
  if (removed.length > 0) return { code: 'knowledge-connection-removed', baseNames: removed }
  if (unsupported.length > 0) return { code: 'knowledge-strict-range-unsupported', baseNames: unsupported }
  if (unverified.length > 0) return { code: 'knowledge-strict-range-unverified', baseNames: unverified }
  return null
}

export interface KnowledgeCoverageSnippet {
  readonly docId: string
  readonly docTitle: string
  readonly excerpt: string
}

export interface D97KbContextLoadedEntry {
  readonly id: string
  readonly title: string
  readonly sourceKind?: string
}

export interface D97KbContextSummary {
  readonly loadedItems: readonly D97KbContextLoadedEntry[]
  readonly skippedByIntersectionCount: number
}

export function resolveSessionKnowledgeInjection(input: {
  readonly root: string
  readonly combined: string
  readonly effectiveExpertId: string | null
  readonly persistedBinding: SessionContextBindingEntry | null
  readonly knowledgeSelection?: KnowledgeSelectionIntentCompat | undefined
  readonly organizationAuthorization?: KnowledgeOrganizationAuthorization
  readonly expertWorkflowDeclaration?: ExpertWorkflowKnowledgeDeclaration
  readonly externalContainerStates?: Readonly<Record<string, ExternalDynamicContainerState>>
  readonly matterRef?: string | null
  readonly recordC07Ledger?: boolean
  readonly liveMcpTools?: LiveMcpToolsSnapshot
  readonly queryVector?: readonly number[] | null
  readonly embedModel?: string
  readonly sanitize: (text: string) => string
  readonly redact: (text: string) => string
}): {
  readonly kbLines: readonly string[]
  readonly kbSources: readonly string[]
  readonly coverageQueries: readonly KnowledgeQueryView[]
  readonly coverageSources: readonly KnowledgeSourceView[]
  readonly coverageSnippets: readonly KnowledgeCoverageSnippet[]
  readonly coverageGap?: boolean
  readonly coverageGaps?: readonly KnowledgeCoverageGap[]
  readonly deniedCount?: number
  readonly deniedNotice?: string | null
  readonly threeWayVerdict?: KnowledgeThreeWayIntersectionVerdict
  readonly loadedContextSummary?: D97KbContextSummary
} {
  const kbLines: string[] = []
  const kbSources: string[] = []
  const coverageQueries: KnowledgeQueryView[] = []
  const coverageSources: KnowledgeSourceView[] = []
  const coverageSnippets: KnowledgeCoverageSnippet[] = []
  const knowledgeSelection = input.knowledgeSelection
  const hasExplicitRequest = knowledgeSelection?.mode === 'explicit_none'
    ? false
    : input.combined.includes('【关联知识库：')
      || (input.persistedBinding?.selectedBaseIds.length ?? 0) > 0
      || input.knowledgeSelection?.mode === 'use_default'
      || input.knowledgeSelection?.mode === 'explicit_selected'
      || input.knowledgeSelection?.mode === 'explicit_select'
  const kbRead = readKnowledgeBases(input.root)
  if (kbRead.state !== 'read') {
    if (hasExplicitRequest) {
      kbSources.push('kb:unavailable')
      kbLines.push('【知识注入失败：知识库索引无法读取（knowledge-store-unavailable），本次未注入任何卡片】')
      coverageQueries.push({
        queryId: 'kb-index',
        libraryLabel: '本地知识库索引',
        state: 'refused',
        detail: '知识库索引无法读取',
      })
    }
    return { kbLines, kbSources, coverageQueries, coverageSources, coverageSnippets }
  }

  const normalizedSelection: KnowledgeSelectionIntent | undefined = input.knowledgeSelection === undefined
    ? undefined
    : input.knowledgeSelection.mode === 'explicit_select'
      ? { mode: 'explicit_selected', selectedKbIds: input.knowledgeSelection.selectedKbIds, strictFailClosed: true }
      : input.knowledgeSelection

  const candidateBases = resolveActiveBases(
    input.root,
    kbRead.bases,
    input.combined,
    input.effectiveExpertId,
    input.persistedBinding,
    normalizedSelection,
  )

  const explicitGuardInputs = input.organizationAuthorization !== undefined
    || input.expertWorkflowDeclaration !== undefined
    || input.externalContainerStates !== undefined
    || input.recordC07Ledger === true

  const threeWayVerdict = evaluateKnowledgeThreeWayIntersection({
    root: input.root,
    bases: kbRead.bases,
    ...(input.knowledgeSelection === undefined ? {} : { knowledgeSelection: input.knowledgeSelection }),
    persistedSelectedBaseIds: candidateBases.map((b) => b.baseId),
    persistedExcludedBaseIds: input.persistedBinding?.excludedBaseIds ?? [],
    effectiveExpertId: input.effectiveExpertId,
    ...(input.organizationAuthorization === undefined ? {} : { organizationAuthorization: input.organizationAuthorization }),
    ...(input.expertWorkflowDeclaration === undefined ? {} : { expertWorkflowDeclaration: input.expertWorkflowDeclaration }),
    ...(input.externalContainerStates === undefined ? {} : { externalContainerStates: input.externalContainerStates }),
    ...(input.matterRef === undefined ? {} : { matterRef: input.matterRef }),
    recordC07Ledger: input.recordC07Ledger === true
      || (input.recordC07Ledger !== false && (input.organizationAuthorization !== undefined || input.expertWorkflowDeclaration !== undefined)),
  })

  const enforceVerdict = explicitGuardInputs
    || threeWayVerdict.deniedBaseIds.length > 0
    || threeWayVerdict.coverageGap

  if (
    input.recordC07Ledger !== false
    && !threeWayVerdict.c07Appended
    && (threeWayVerdict.deniedBaseIds.length > 0 || threeWayVerdict.coverageGap)
  ) {
    try {
      createC07Ledger(c07LedgerPath(input.root)).append(threeWayVerdict.c07Record)
    } catch {
      // Best-effort C07 audit append on implicit disk-policy / coverage-gap enforcement.
    }
  }

  const permittedSet = new Set(threeWayVerdict.effectiveBaseIds)
  const gapByBaseId = new Map(threeWayVerdict.coverageGaps.map((g) => [g.baseId, g]))
  const activeBases = enforceVerdict
    ? candidateBases.filter((b) => permittedSet.has(b.baseId))
    : candidateBases

  let deniedEntryCount = 0
  if (enforceVerdict && threeWayVerdict.deniedBaseIds.length > 0) {
    const queryTermsForDenied = tokenizeRecallQuery(input.combined)
    for (const deniedBaseId of threeWayVerdict.deniedBaseIds) {
      const deniedEntries = readKnowledgeEntries(input.root, deniedBaseId)
      if (deniedEntries === null) {
        deniedEntryCount += 1
        continue
      }
      const citableDenied = deniedEntries.filter((e) => e.citationEnabled !== false)
      const matchedDenied = queryTermsForDenied.length === 0
        ? citableDenied.length
        : citableDenied.filter((e) => {
          const docTerms = new Set([...tokenizeRecallQuery(e.title), ...tokenizeRecallQuery(e.content)])
          return queryTermsForDenied.some((t) => docTerms.has(t))
        }).length
      deniedEntryCount += matchedDenied > 0 ? matchedDenied : (citableDenied.length > 0 ? 1 : 0)
    }
  }

  for (const gap of threeWayVerdict.coverageGaps) {
    kbSources.push(`mcp-kb:${gap.baseId}(coverage-gap:${gap.reason})`)
    coverageQueries.push({
      queryId: gap.baseId,
      libraryLabel: gap.baseName,
      state: 'refused',
      detail: gap.detail,
    })
    kbLines.push(`【知识范围缺口（coverage_gap）：${input.sanitize(input.redact(gap.detail))}】`)
  }

  const mcpBlocks: KbProtocolBlockInput[] = []
  const activeMcpServerKeys = new Set<string>()

  const queryTerms = tokenizeRecallQuery(input.combined)

  for (const base of activeBases) {
    if (base.citationEnabled === false) continue
    if (base.kind === 'mcp' && base.mcpBinding !== undefined) {
      if (gapByBaseId.has(base.baseId)) continue
      const serverKey = normalizeMcpServerKey(base.mcpBinding.mcpServerName)
      activeMcpServerKeys.add(serverKey)
      const mountedTools = input.liveMcpTools?.state === 'read'
        ? (input.liveMcpTools.toolsByServer[serverKey] ?? [])
        : []
      const isMounted = base.mcpBinding.connectorRemoved !== true
        && input.liveMcpTools?.state === 'read'
        && mountedTools.length > 0
      const rawProtocol = base.mcpBinding.usageProtocol.trim()
        || getDefaultKbProtocolTemplate(base.mcpBinding.mcpServerName)
        || getDefaultKbProtocolTemplate(base.mcpBinding.recommendedPresetRef ?? '')
        || ''
      const cleanProtocol = escapeProtocolFences(input.sanitize(input.redact(rawProtocol)))
      const cleanFallback = escapeProtocolFences(input.sanitize(input.redact(resolveDefaultFallbackText(base))))
      mcpBlocks.push({
        baseName: base.name,
        serverName: `mcp__${serverKey}__`,
        state: isMounted ? 'mounted' : 'unavailable',
        ...(mountedTools.length > 0 ? { mountedTools } : {}),
        protocolBody: cleanProtocol,
        unavailableFallbackText: cleanFallback,
      })
      kbSources.push(`mcp-kb:${base.baseId}(${isMounted ? 'mounted' : 'unavailable'})`)
      coverageQueries.push({
        queryId: base.baseId,
        libraryLabel: base.name,
        state: isMounted ? 'hit' : 'refused',
        ...(isMounted ? { hitCount: mountedTools.length, detail: `已连接工具 ${String(mountedTools.length)} 项` } : { detail: '外部连接器当前未挂载' }),
      })
      continue
    }

    const entries = readKnowledgeEntries(input.root, base.baseId)
    if (entries === null) {
      kbSources.push(`kb:${base.baseId}(unavailable)`)
      kbLines.push(`【知识注入失败：知识库「${base.name}」的 notebook.json 无法读取（knowledge-store-unavailable），本次未注入任何卡片】`)
      coverageQueries.push({
        queryId: base.baseId,
        libraryLabel: base.name,
        state: 'refused',
        detail: '知识库明细文件读取失败',
      })
    } else {
      const citable = entries.filter((entry) => entry.citationEnabled !== false)
      const wsScopeRef = base.scope === 'workspace' ? (base.workspaceRefs[0] ?? null) : null
      const hybridRank = new Map<string, number>()
      if (citable.length > 5 && queryTerms.length > 0) {
        const hybridRead = recallHybridWithQueryVector(input.root, input.combined, 12, {
          activeWorkspaceRef: wsScopeRef,
          includeMemory: false,
          includeKnowledge: true,
          skipCitationIncrement: true,
          ...(input.queryVector === undefined ? {} : { queryVector: input.queryVector }),
          ...(input.embedModel === undefined ? {} : { embedModel: input.embedModel }),
        })
        if (hybridRead.state === 'ok') {
          hybridRead.hits.forEach((hit, idx) => {
            if (!hybridRank.has(hit.ref)) hybridRank.set(hit.ref, idx)
          })
        }
      }
      const injected = queryTerms.length === 0 || citable.length <= 5
        ? citable.slice(-5)
        : citable
            .map((entry, idx) => {
              const rankIdx = hybridRank.get(entry.entryId)
              if (rankIdx !== undefined) {
                return { entry, idx, score: 1000 - rankIdx * 10 }
              }
              const titleTerms = new Set(tokenizeRecallQuery(entry.title))
              const bodyTerms = new Set(tokenizeRecallQuery(entry.content))
              let score = 0
              for (const term of queryTerms) {
                if (titleTerms.has(term)) score += 2
                else if (bodyTerms.has(term)) score += 1
              }
              return { entry, idx, score }
            })
            .sort((a, b) => (b.score - a.score) || (b.idx - a.idx))
            .slice(0, 5)
            .map((item) => item.entry)
      kbSources.push(`kb:${base.baseId}(${String(injected.length)}/${String(entries.length)})`)
      coverageQueries.push({
        queryId: base.baseId,
        libraryLabel: base.name,
        state: injected.length > 0 ? 'hit' : 'no_hit',
        hitCount: injected.length,
        detail: `本地库 · 命中 ${String(injected.length)} / ${String(entries.length)} 条`,
      })
      for (const entry of injected) {
        const refId = `kb:${base.baseId}:${entry.entryId}`
        const url = entry.sourceRef !== undefined && /^https?:\/\//iu.test(entry.sourceRef) ? entry.sourceRef : undefined
        coverageSources.push({
          refId,
          label: entry.title.slice(0, 180),
          kind: url !== undefined ? 'external' : 'verified_local',
          ...(url === undefined ? {} : { url }),
        })
        coverageSnippets.push({
          docId: refId,
          docTitle: entry.title.slice(0, 180),
          excerpt: input.sanitize(input.redact(entry.content.replace(/\s+/gu, ' ').trim().slice(0, 320))),
        })
      }
      const body = input.sanitize(
        injected.map((entry) => `${entry.title}: ${entry.content}${entry.sourceRef !== undefined ? ` [来源:${entry.sourceRef}]` : ''}`).join('；'),
      )
      kbLines.push(`<untrusted_reference source="knowledge">【知识库「${base.name}」已注入 ${String(injected.length)} 张（共 ${String(entries.length)} 张）已落盘知识卡片：${body}】</untrusted_reference>`)
    }
  }

  const hasUnboundMountedMcp = input.liveMcpTools?.state === 'read'
    && Object.entries(input.liveMcpTools.toolsByServer).some(
      ([serverKey, tools]) => tools.length > 0 && !activeMcpServerKeys.has(serverKey),
    )

  if (mcpBlocks.length > 0 || hasUnboundMountedMcp) {
    const bundle = formatProtocolBundle(mcpBlocks, { hasUnboundMountedMcp })
    if (bundle !== '') {
      kbLines.push(bundle)
      if (mcpBlocks.length === 0 && hasUnboundMountedMcp) {
        kbSources.push('mcp-kb:isolation')
      }
    }
  }

  const deniedNotice = deniedEvidenceSentence(deniedEntryCount)
  if (deniedNotice !== null) {
    kbSources.push(`kb:redacted(${String(deniedEntryCount)})`)
    kbLines.push(`【权限交集提示：${deniedNotice}】`)
  }

  const loadedContextSummary: D97KbContextSummary = {
    loadedItems: coverageSources.map((src) => ({
      id: src.refId,
      title: src.label,
      sourceKind: src.kind === 'external' ? '外部知识' : '本地知识',
    })),
    skippedByIntersectionCount: deniedEntryCount,
  }

  return {
    kbLines,
    kbSources,
    coverageQueries,
    coverageSources,
    coverageSnippets,
    coverageGap: threeWayVerdict.coverageGap,
    coverageGaps: threeWayVerdict.coverageGaps,
    deniedCount: deniedEntryCount,
    deniedNotice,
    threeWayVerdict,
    loadedContextSummary,
  }
}
