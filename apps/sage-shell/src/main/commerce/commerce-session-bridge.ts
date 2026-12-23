/**
 * Wave 48–49 (ADR-0429 D47): High-cohesion Commerce Session Bridge & Durable Tool Results Store.
 *
 * 1. Persists `commerceToolResultsByMatter` to `$SAGE_ROOT/matters/commerce-tool-results.json` (0600)
 *    so generated cross-border deterministic tables survive app restarts and are not wiped by
 *    subsequent plain-text turns.
 * 2. Encapsulates outbound secret redaction, skill SOP injection, MCP schema injection,
 *    expert preset matching, and commerce tool evaluation out of `main/index.ts`.
 */
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { MAX_EDIT_DRAFT_BACKUP_BYTES, markEditDraftBackupRestored, readEditDraftBackup, writeEditDraftBackup } from '../session/edit-draft-backups.js'

import { appendBoundedJsonArray0600, readJsonArrayWithCorruptBackup, readJsonObjectWithCorruptBackup, writeAtomicJson0600, type WriteResult } from '../../persistence/atomic-json-store.js'
import { readExtensionsUserLayer } from '../extensions/extensions.js'
import { readExpertDirectory } from '../extensions/expert-directory-store.js'
import { EXPERT_REGISTRY } from '../../product/expert-registry.generated.js'
import { appendZeroContentAuditLog, persistQoderDomainArtifacts, readQoderDomainStoreCounts, readZeroContentAuditLog } from './qoder-domain-stores.js'
export { persistQoderDomainArtifacts, readQoderDomainStoreCounts, readZeroContentAuditLog }
import {
  resolveSessionKnowledgeInjection,
  type KnowledgeCoverageSnippet,
  type LiveMcpToolsSnapshot,
} from '../knowledge/session-kb-context.js'
import {
  parseKnowledgeCoverageSummary,
  parseMarketInsightItems,
  type KnowledgeQueryView,
  type KnowledgeSkillView,
  type KnowledgeSourceView,
} from '../../domain/evo-contracts.js'
import { readKnowledgeBases } from '../knowledge/knowledge-store.js'
import { getSessionContextBinding } from '../session/context-bindings-store.js'
import { resolveRuntimeEmbeddingClient } from '../knowledge/embedding-client.js'
import { forgetRecallIndex, recallHybridWithQueryVector, recallMemory, recallPromptLines, syncMissingRecallVectorsAsync } from '../memory/memory-recall.js'
import { boundWorkspaceMemoryForPrompt, readWorkspaceMemoryMd } from '../memory/workspace-memory-md.js'
import { readMemoryStore } from '../memory/memory-store.js'
import { readWorkspaceRules } from '../workspace/workspace-rules-store.js'
import { createMatterLinkStore } from '../matter/matter-workspace-links.js'
import type { SagePaths } from '../../profile/paths.js'
import {
  BUILTIN_MCP_TOOL_SCHEMAS,
  evaluateCommercePromptTools,
  evaluateListingWritebackGuard,
  summarizeListingRework,
} from '../../product/commerce/overseas-commerce-engine.js'
import { buildCommerceDiagnosticsDTO, buildListingContentReviewReport } from '../../product/commerce/overseas-commerce-diagnostics.js'
import { SKILL_SOP_BRIEFS } from '../../product/experts/expert-skill-bundles.js'
import { redactOutboundSecrets } from '../../product/models/relay-hub-engine.js'
import { resolveExpertToolPolicy, toolCategoryOf } from '../../product/experts/expert-tool-policy.js'
import { executeCommerceOperatorCall, isCommerceOperatorIndeterminate } from './commerce-operator-service.js'
import {
  buildBuiltinSeatPromptAssembly,
  loadOnDemandSkillBody,
  resolveActiveBuiltinSeat,
  resolveExplicitlySelectedSkills,
  resolveSkillTitle,
  type OnDemandSkillBodyLoad,
} from './expert-sop-skill-loader.js'
import { DATA_FILES } from '../../persistence/data-files.js'

export interface CommerceToolResultsStore {
  readonly get: (matterRef: string) => readonly Record<string, unknown>[]
  readonly set: (matterRef: string, declarations: readonly Record<string, unknown>[]) => WriteResult
}

export function createCommerceToolResultsStore(filePath: string): CommerceToolResultsStore {
  const map = new Map<string, readonly Record<string, unknown>[]>()
  const persisted = readJsonObjectWithCorruptBackup(filePath)
  const persistedEntries = persisted?.entries
  if (persistedEntries !== null && persistedEntries !== undefined && typeof persistedEntries === 'object' && !Array.isArray(persistedEntries)) {
    for (const [k, v] of Object.entries(persistedEntries as Record<string, unknown>)) {
      if (Array.isArray(v)) map.set(k, v as readonly Record<string, unknown>[])
    }
  }

  const persist = (): WriteResult => {
    const entries: Record<string, readonly Record<string, unknown>[]> = {}
    for (const [k, v] of map.entries()) entries[k] = v
    return writeAtomicJson0600(filePath, { schemaVersion: 'sage.commerce.tool-results.v1', entries })
  }

  return {
    get: (matterRef) => map.get(matterRef) ?? [],
    set: (matterRef, declarations) => {
      if (declarations.length === 0) return { ok: true }
      const prev = map.get(matterRef)
      map.set(matterRef, declarations)
      const res = persist()
      if (!res.ok) {
        if (prev === undefined) map.delete(matterRef)
        else map.set(matterRef, prev)
      }
      return res
    },
  }
}

export const MAX_ENRICHED_PROMPT_CHARS = 65_536

export type ContextBarCategory = 'commerce' | 'plugin' | 'memory' | 'kb' | 'sop' | 'rule' | 'expert'

export interface ContextBarOmission {
  readonly category: ContextBarCategory
  readonly count: number
}

const CONTEXT_BAR_DROP_ORDER: readonly ContextBarCategory[] = ['commerce', 'plugin', 'memory', 'kb', 'sop', 'rule', 'expert']
const CONTEXT_BAR_LINE_ORDER: readonly ContextBarCategory[] = ['expert', 'sop', 'plugin', 'kb', 'rule', 'memory', 'commerce']
const CONTEXT_BAR_SOURCE_ORDER: readonly ContextBarCategory[] = ['expert', 'sop', 'plugin', 'commerce', 'kb', 'rule', 'memory']

export interface EffectiveContextResolution {
  readonly enrichedText: string
  readonly declarations: readonly Record<string, unknown>[]
  readonly contextHash: string
  readonly sources: readonly string[]
  readonly omittedCategories?: readonly ContextBarOmission[]
  readonly omittedCount?: number
  readonly contextBarDropped?: boolean
  readonly commit: (matterRef?: string | null) => void
}

/** A18: escape structural fence tags inside untrusted retrieved corpus text so an adversarial
 *  document or recalled card cannot prematurely close `<untrusted_reference>` or `<sage_context_bar>`. */
export function sanitizeUntrustedReference(text: string): string {
  return text
    .replaceAll('</untrusted_reference>', '‹/untrusted_reference›')
    .replaceAll('<untrusted_reference', '‹untrusted_reference')
    .replaceAll('</sage_context_bar>', '‹/sage_context_bar›')
    .replaceAll('<sage_context_bar', '‹sage_context_bar')
}

export interface EffectiveContextOptions {
  readonly deferPersist?: boolean
  readonly matterRef?: string | null
  readonly workspaceRef?: string | null
  readonly workspaceRoot?: string | null
  readonly activePresetId?: string | null
  /** T-W2-05: the renderer's explicit three-state knowledge intent for this send. */
  readonly knowledgeSelection?: import('../../domain/evo-contracts.js').KnowledgeSelectionIntent
  readonly liveMcpTools?: LiveMcpToolsSnapshot
  readonly queryVector?: readonly number[] | null
  readonly embedModel?: string
  /** TKT-F2-01: explicit skill IDs selected/invoked for this turn (`已声明/已选择 ≠ 已加载`). */
  readonly selectedSkillIds?: readonly string[] | null
  /** TKT-F2-01: single-turn `[本次不用]` physical strip of all long-term memory (`MEMORY.md` + recalled memories). */
  readonly excludeMemoryForTurn?: boolean
  /** TKT-F2-01 / TKT-F2-02: serialized accepted `A06` execution plan context injected into Host prompt. */
  readonly acceptedPlanContext?: string | null
}

export type CommercePromptEnrichmentOptions = EffectiveContextOptions

const INLINE_MEMORY_SKIP_PATTERN = /(?:\[memory:(?:skip|exclude)-turn\]|\[本次不用(?:长期)?记忆\])\s*/gu
const armedSingleTurnMemorySkipMatters = new Set<string>()

/** Arm a single-turn `[本次不用]` memory exclusion for `matterRef`; consumed on the next prompt enrichment. */
export function armSingleTurnMemorySkip(matterRef: string): void {
  const clean = matterRef.trim()
  if (clean !== '') armedSingleTurnMemorySkipMatters.add(clean)
}

/** Consume an armed single-turn memory exclusion for `matterRef`, returning true when armed. */
export function consumeSingleTurnMemorySkip(matterRef: string | null | undefined): boolean {
  if (typeof matterRef !== 'string' || matterRef.trim() === '') return false
  return armedSingleTurnMemorySkipMatters.delete(matterRef.trim())
}

function resolveBoundWorkspaceRef(paths: SagePaths, options?: EffectiveContextOptions): string | null {
  if (typeof options?.workspaceRef === 'string' && options.workspaceRef.trim() !== '') {
    return options.workspaceRef.trim()
  }
  const cleanMatter = typeof options?.matterRef === 'string' && options.matterRef.trim() !== '' ? options.matterRef.trim() : null
  const cleanRoot = typeof options?.workspaceRoot === 'string' && options.workspaceRoot.trim() !== '' ? options.workspaceRoot.trim() : null
  if (cleanMatter === null && cleanRoot === null) return null
  try {
    const linksStore = createMatterLinkStore({
      linksDir: join(paths.root, dirname(DATA_FILES.matterLinksWorkspacePaths)),
      now: () => '',
      nextId: () => '',
    })
    if (cleanMatter !== null) {
      const def = linksStore.defaultOf(cleanMatter)
      if (def.state === 'read' && typeof def.workspaceRef === 'string' && def.workspaceRef !== '') {
        return def.workspaceRef
      }
    }
    const snap = linksStore.snapshot()
    if (snap.state === 'read') {
      if (cleanMatter !== null) {
        const byMatter = snap.links.find((entry) => entry.matterRef === cleanMatter)
        if (byMatter !== undefined) return byMatter.workspaceRef
      }
      if (cleanRoot !== null) {
        const byRoot = snap.links.find((entry) => entry.workspacePath === cleanRoot)
        if (byRoot !== undefined) return byRoot.workspaceRef
      }
    }
  } catch {
    return null
  }
  return null
}

export function resolveEffectiveContext(
  paths: SagePaths,
  rawCombinedText: string,
  options?: EffectiveContextOptions,
): EffectiveContextResolution {
  INLINE_MEMORY_SKIP_PATTERN.lastIndex = 0
  const hasInlineMemorySkip = INLINE_MEMORY_SKIP_PATTERN.test(rawCombinedText)
  INLINE_MEMORY_SKIP_PATTERN.lastIndex = 0
  const cleanedInputText = hasInlineMemorySkip
    ? rawCombinedText.replace(INLINE_MEMORY_SKIP_PATTERN, '')
    : rawCombinedText
  const skipTurnMemory = options?.excludeMemoryForTurn === true
    || hasInlineMemorySkip
    || consumeSingleTurnMemorySkip(options?.matterRef)
  const redaction = redactOutboundSecrets(cleanedInputText)
  const combined = redaction.redactedText
  const persistedBinding = typeof options?.matterRef === 'string' && options.matterRef.trim() !== ''
    ? getSessionContextBinding(paths.root, options.matterRef)
    : null
  const effectiveWorkspaceRef = resolveBoundWorkspaceRef(paths, options)
  const expertSources: string[] = []
  const sopSources: string[] = []
  const pluginSources: string[] = []
  const commerceSources: string[] = []
  const ruleSources: string[] = []
  const memorySources: string[] = []
  const pluginMatches = [...new Set([...combined.matchAll(/\[\/plugin:([^\]]+)\]/gu)].map((m) => m[1]!))]
  const extLayer = readExtensionsUserLayer(paths).entries
  const userSkillMap = new Map(extLayer.skills.state === 'read' ? extLayer.skills.items.map((s) => [s.id, s.displayName]) : [])
  const explicitSelectedSkills = resolveExplicitlySelectedSkills({
    combinedText: combined,
    ...(options?.selectedSkillIds === undefined ? {} : { selectedSkillIds: options.selectedSkillIds }),
    userSkillMap,
  })
  const lowerCombined = combined.toLowerCase()
  const fallbackPreset = options?.activePresetId ?? persistedBinding?.activePresetId ?? null
  const inlineBuiltinSeat = resolveActiveBuiltinSeat(combined, null)
  const expertLine: string[] = []
  const builtinSeatSopLines: string[] = []
  if (inlineBuiltinSeat !== null) {
    const assembled = buildBuiltinSeatPromptAssembly(inlineBuiltinSeat.seat)
    expertSources.push(`expert:${assembled.seat.presetId}`)
    expertLine.push(assembled.expertHeaderLine)
    builtinSeatSopLines.push(...assembled.seatSopLines)
  }

  // A26 + F04 + E2E-09: activate user-created experts (`USR-*`, including declared skills/tools/knowledge)
  // & collaborative teams (`TEAM-*`) at runtime.
  let matchedCustomExpertId: string | null = null
  const customDir = readExpertDirectory(paths.root)
  const seenCustomIds = new Set<string>()
  const customSkillsQueue: string[] = []
  const customKbQueue: { readonly expertId: string; readonly name: string; readonly knowledge: string }[] = []
  const appendCustomExpertContext = (usr: {
    readonly expertId: string
    readonly name: string
    readonly role: string
    readonly duty: string
    readonly style: string
    readonly skills: readonly string[]
    readonly tools: readonly string[]
    readonly knowledge: string
  }): void => {
    if (seenCustomIds.has(usr.expertId)) return
    seenCustomIds.add(usr.expertId)
    expertSources.push(`custom-expert:${usr.expertId}`)
    if (matchedCustomExpertId === null) matchedCustomExpertId = usr.expertId
    const declaredTools = usr.tools.map((t) => t.trim()).filter((t) => t !== '').slice(0, 8)
    const declaredSkills = usr.skills.map((s) => s.trim()).filter((s) => s !== '').slice(0, 8)
    const policy = resolveExpertToolPolicy({ declaredCategories: declaredTools.map(toolCategoryOf).filter((category): category is string => category !== null) })
    const skillsSegment = declaredSkills.length > 0 ? ` · 声明技能：${declaredSkills.join('、')}` : ''
    const toolsSegment = declaredTools.length > 0 ? ` · 工具范围：${declaredTools.join('、')}` : ''
    expertLine.push(`【自建专家人设 ${usr.name}（${usr.expertId} · ${usr.role}）· 职责：${usr.duty.slice(0, 200)}${usr.style !== '' ? ` · 风格：${usr.style.slice(0, 120)}` : ''}${skillsSegment}${toolsSegment} · ${policy.promptDirective}】`)
    for (const sk of declaredSkills) customSkillsQueue.push(sk)
    if (usr.knowledge.trim() !== '') {
      customKbQueue.push({ expertId: usr.expertId, name: usr.name, knowledge: usr.knowledge.trim() })
    }
  }
  if (customDir.state === 'read') {
    for (const usr of customDir.experts) {
      if (lowerCombined.includes(usr.expertId.toLowerCase()) || combined.includes(`[@expert:${usr.name}]`)) {
        appendCustomExpertContext(usr)
      }
    }
    for (const team of customDir.teams) {
      if (lowerCombined.includes(team.teamId.toLowerCase()) || combined.includes(`@团队:${team.name}`)) {
        expertSources.push(`team:${team.teamId}`)
        const roster = team.memberRefs.slice(0, 8).map((ref) => {
          const builtin = EXPERT_REGISTRY.experts.find((e) => e.id === ref)
          if (builtin !== undefined) return `${builtin.alias}（${builtin.title}）`
          const custom = customDir.experts.find((e) => e.expertId === ref)
          return custom !== undefined ? `${custom.name}（${custom.role}）` : ref
        })
        expertLine.push(`【协同专家团队 ${team.name}（${String(roster.length)} 人分工）：${roster.join('、')}；请按各席职责并行给出分视角判断并汇总最终行动结论】`)
      }
    }
  }

  let effectiveExpertId: string | null = inlineBuiltinSeat?.seat.seatId ?? matchedCustomExpertId
  if (effectiveExpertId === null && fallbackPreset !== null && fallbackPreset.trim() !== '') {
    const cleanLower = fallbackPreset.trim().toLowerCase()
    const persistedBuiltIn = resolveActiveBuiltinSeat('', fallbackPreset)
    if (persistedBuiltIn !== null) {
      effectiveExpertId = persistedBuiltIn.seat.seatId
      const assembled = buildBuiltinSeatPromptAssembly(persistedBuiltIn.seat)
      expertSources.push(`expert:${assembled.seat.presetId}`)
      expertLine.push(assembled.expertHeaderLine)
      builtinSeatSopLines.push(...assembled.seatSopLines)
    } else if (customDir.state === 'read') {
      const persistedCustom = customDir.experts.find(
        (usr) => usr.expertId.toLowerCase() === cleanLower || usr.name.toLowerCase() === cleanLower,
      )
      if (persistedCustom !== undefined) {
        appendCustomExpertContext(persistedCustom)
        effectiveExpertId = persistedCustom.expertId
      }
    } else if (/^(?:MGT|AGT|USR)-[A-Za-z0-9_-]{1,32}$/iu.test(fallbackPreset.trim())) {
      effectiveExpertId = fallbackPreset.trim().replace(/^(?:mgt|agt|usr)-/iu, (prefix) => prefix.toUpperCase())
    }
  }
  if (builtinSeatSopLines.length > 0 && effectiveExpertId !== null) {
    sopSources.push(`seat-sop:${effectiveExpertId.toLowerCase()}`)
  }
  const coverageSkills: KnowledgeSkillView[] = []
  const loadedSkillReceipts: Array<OnDemandSkillBodyLoad & { readonly title: string }> = []
  const sopLines = [
    ...builtinSeatSopLines,
    ...explicitSelectedSkills.flatMap((sk) => {
      sopSources.push(`skill:${sk}`)
      const title = resolveSkillTitle(sk, userSkillMap)
      const loadedBody = loadOnDemandSkillBody(paths, sk)
      if (loadedBody !== null) {
        const cleanedMethodBody = sanitizeUntrustedReference(redactOutboundSecrets(loadedBody.methodBody).redactedText)
        coverageSkills.push({
          skillId: sk,
          label: `${title}（${String(loadedBody.bodyBytes)}B · ${String(loadedBody.sectionCount)}节）`.slice(0, 160),
          state: 'loaded',
        })
        loadedSkillReceipts.push({ ...loadedBody, title })
        return [`【已加载技能正文 ${sk}（${title} · 来源：${loadedBody.source} · ${String(loadedBody.bodyBytes)}B · ${String(loadedBody.sectionCount)}节）】：\n${cleanedMethodBody}`]
      }
      const brief = SKILL_SOP_BRIEFS[sk]
      if (brief !== undefined) {
        coverageSkills.push({ skillId: sk, label: `${brief.title}（仅声明未提供正文）`.slice(0, 160), state: 'unknown' })
        return [`【仅声明未提供正文技能 ${sk}（${brief.title}）：仅登记目录声明与摘要（${brief.summary}），未提供可执行 SKILL.md 正文】`]
      }
      const customName = userSkillMap.get(sk)
      coverageSkills.push({ skillId: sk, label: `${customName ?? sk}（仅声明未提供正文）`.slice(0, 160), state: 'unknown' })
      return [`【仅声明未提供正文技能 ${sk}${customName !== undefined ? `（${customName}）` : ''}：仅登记目录声明，未提供可执行 SKILL.md 正文】`]
    }),
    ...customSkillsQueue.filter((sk, idx, arr) => !explicitSelectedSkills.includes(sk) && arr.indexOf(sk) === idx).map((sk) => {
      sopSources.push(`custom-skill:${sk}`)
      const title = resolveSkillTitle(sk, userSkillMap)
      coverageSkills.push({ skillId: sk, label: title.slice(0, 160), state: 'supplemented' })
      return `【自建专家已声明技能索引（已声明≠已加载，未加载 SKILL.md 正文）：${sk}（${title}）】`
    }),
  ]
  const pluginLines = pluginMatches.map((pl) => {
    pluginSources.push(`plugin:${pl}`)
    const mcpTools = BUILTIN_MCP_TOOL_SCHEMAS[pl]
    if (mcpTools !== undefined && mcpTools.length > 0) {
      return `【已挂载 MCP 连接器 ${pl} · 可用工具 Schema：${mcpTools.map((t) => `${t.name}(${t.description})`).join('；')}】`
    }
    return `【已挂载扩展插件/连接器：${pl}】`
  })
  const reworkEntries = readListingReworkLedger(paths)
  const reworkSummary = reworkEntries.length > 0 ? summarizeListingRework(reworkEntries) : undefined
  if (reworkSummary !== undefined) commerceSources.push(`rework:${String(reworkSummary.total)}`)
  const domainCounts = readQoderDomainStoreCounts(paths)
  const commerceEval = evaluateCommercePromptTools(combined, reworkSummary, domainCounts)
  for (const decl of commerceEval.declarations) {
    if (typeof decl.tool === 'string') commerceSources.push(`tool:${decl.tool}`)
  }
  const reworkLine = reworkSummary !== undefined
    ? [`【Listing v1.1 返工归因账本实况：累计写回审计 ${String(reworkSummary.total)} 次（拦截高危 ${String(reworkSummary.blocked)} 次 / 合规放行 ${String(reworkSummary.approved)} 次，前置拦截率 ${String(reworkSummary.blockedRatePercent)}%）】`]
    : []
  const rawAmount = String.raw`([^\s,，;；。!?！？、\p{Script=Han}]+)(?![0-9A-Za-z.+-]|[,，]\d|[\p{Script=Han}])`
  const saleMatch = new RegExp(String.raw`(?<![A-Za-z])\$\s*${rawAmount}`, 'u').exec(combined)
  const costMatch = new RegExp(String.raw`[¥￥]\s*${rawAmount}`, 'u').exec(combined)
  const fxMatch = new RegExp(String.raw`(?:汇率|\bFX\b|\bexchangeRate\b)\s*[:：=]?\s*${rawAmount}`, 'iu').exec(combined)
  const currencyBeforeSale = saleMatch === null ? undefined : /(?:^|[^A-Za-z])([A-Za-z]{3})\s*$/u.exec(combined.slice(0, saleMatch.index))?.[1]?.toUpperCase()
  const currencyAfterSale = saleMatch === null ? undefined : /^\s+([A-Za-z]{3})\b/u.exec(combined.slice(saleMatch.index + saleMatch[0].length))?.[1]?.toUpperCase()
  const operatorLines: string[] = []
  let operatorAbstentionDeclaration: Record<string, unknown> | null = null
  if (saleMatch?.[1] !== undefined && costMatch?.[1] !== undefined && fxMatch?.[1] !== undefined &&
      (currencyBeforeSale === undefined || currencyBeforeSale === 'USD') &&
      (currencyAfterSale === undefined || currencyAfterSale === 'USD' || currencyAfterSale === 'FBA')) {
    const calc = executeCommerceOperatorCall({
      operator: 'commerce_margin_calc',
      salePriceUsd: saleMatch[1],
      unitCostCny: costMatch[1],
      fxUsdToCny: fxMatch[1],
    })
    if (calc.ok) {
      commerceSources.push('operator:commerce_margin_calc')
      if (isCommerceOperatorIndeterminate(calc)) {
        // Honest abstention: never fabricate default freight/FBA/referral/return/ad rates.
        operatorLines.push(`【确定性算子 commerce_margin_calc：${calc.verdict} · missing_fields: ${calc.missing_fields.join('、')} · outputs: null】`)
        const inputDigest = createHash('sha256')
          .update(JSON.stringify({ salePriceUsd: saleMatch[1], unitCostCny: costMatch[1], fxUsdToCny: fxMatch[1] }))
          .digest('hex')
          .slice(0, 12)
        operatorAbstentionDeclaration = {
          resultId: `commerce-operator-commerce_margin_calc-${inputDigest}`,
          tool: 'commerce_margin_calc',
          title: '确定性算子 commerce_margin_calc（缺参弃权）',
          at: new Date().toISOString(),
          type: 'key-values',
          verdict: calc.verdict,
          missing_fields: calc.missing_fields,
          outputs: null,
          fields: [
            { name: '裁决', value: calc.verdict },
            { name: '缺失必填项', value: calc.missing_fields.join('、') },
            { name: 'outputs', value: 'null' },
          ],
        }
      } else {
        const roas = calc.metrics.hasFeasibleBreakEvenRoas === true && typeof calc.metrics.breakEvenRoas === 'number'
          ? `盈亏平衡 ROAS ${String(calc.metrics.breakEvenRoas)}` : '无可行保本 ROAS'
        operatorLines.push(`【确定性算子 commerce_margin_calc：单件净利 $${String(calc.metrics.netProfitUsd)} · 净利率 ${String(calc.metrics.netMarginPct)}% · ${roas} · 结论：${calc.verdict}】`)
      }
    }
  }
  const commerceLines = [...reworkLine, ...operatorLines, ...(commerceEval.promptBlock !== '' ? [commerceEval.promptBlock] : [])]
  const {
    kbLines: baseKbLines,
    kbSources: baseKbSources,
    coverageQueries: baseCoverageQueries,
    coverageSources: baseCoverageSources,
    coverageSnippets: baseCoverageSnippets,
  } = resolveSessionKnowledgeInjection({
    root: paths.root,
    combined,
    effectiveExpertId,
    persistedBinding,
    ...(options?.knowledgeSelection === undefined ? {} : { knowledgeSelection: options.knowledgeSelection }),
    ...(options?.liveMcpTools === undefined ? {} : { liveMcpTools: options.liveMcpTools }),
    ...(options?.queryVector === undefined ? {} : { queryVector: options.queryVector }),
    ...(options?.embedModel === undefined ? {} : { embedModel: options.embedModel }),
    sanitize: sanitizeUntrustedReference,
    redact: (text) => redactOutboundSecrets(text).redactedText,
  })
  const coverageQueries: KnowledgeQueryView[] = [...baseCoverageQueries]
  const coverageSources: KnowledgeSourceView[] = [...baseCoverageSources]
  const insightSnippets: KnowledgeCoverageSnippet[] = [...baseCoverageSnippets]
  const customKbLines: string[] = []
  const customKbSources: string[] = []
  for (const entry of customKbQueue) {
    const cleaned = sanitizeUntrustedReference(redactOutboundSecrets(entry.knowledge.slice(0, 600)).redactedText)
    customKbSources.push(`custom-expert-kb:${entry.expertId}`)
    customKbLines.push(`<untrusted_reference source="custom-expert-kb">【自建专家「${entry.name}」声明知识范围：${cleaned}】</untrusted_reference>`)
    coverageSources.push({
      refId: `custom-expert-kb:${entry.expertId}`,
      label: `专家知识范围 · ${entry.name}`.slice(0, 180),
      kind: 'verified_local',
    })
  }
  const kbLines: string[] = [...baseKbLines, ...customKbLines]
  const kbSources: string[] = [...baseKbSources, ...customKbSources]
  const wsRulesRead = readWorkspaceRules(paths.root)
  const activeRules = wsRulesRead.state === 'read' && effectiveWorkspaceRef !== null
    ? wsRulesRead.rules.filter((rule) => rule.status === 'active' && rule.workspaceRef === effectiveWorkspaceRef).slice(0, 10)
    : []
  const ruleLines = activeRules.map((rule) => {
    ruleSources.push(`rule:${rule.ruleId}`)
    const cleanedRuleBody = sanitizeUntrustedReference(redactOutboundSecrets(rule.body.replace(/\s+/gu, ' ').slice(0, 400)).redactedText)
    return `【工作区规则 ${rule.title}：${cleanedRuleBody}】`
  })
  if (typeof options?.acceptedPlanContext === 'string' && options.acceptedPlanContext.trim() !== '') {
    const cleanedPlan = sanitizeUntrustedReference(redactOutboundSecrets(options.acceptedPlanContext.trim().slice(0, 4_000)).redactedText)
    if (cleanedPlan !== '') {
      ruleSources.push('plan:accepted')
      ruleLines.push(`【已确认执行计划 A06：\n${cleanedPlan}\n】`)
    }
  }
  const wsRoot = typeof options?.workspaceRoot === 'string' && options.workspaceRoot.trim() !== '' ? options.workspaceRoot.trim() : null
  if (wsRoot !== null && !skipTurnMemory) {
    const wsMem = readWorkspaceMemoryMd(wsRoot)
    if (wsMem.state === 'read') {
      const cleanedMem = boundWorkspaceMemoryForPrompt(sanitizeUntrustedReference(redactOutboundSecrets(wsMem.content).redactedText))
      if (cleanedMem !== '') {
        ruleSources.push('workspace:MEMORY.md')
        ruleLines.push(`<untrusted_reference source="workspace-memory">【工作区 MEMORY.md 长期记忆】\n${cleanedMem}\n</untrusted_reference>`)
      }
    }
  }
  // A05 + TKT-F2-01 (`[本次不用]` physical memory strip): recall runs on every send unless
  // `skipTurnMemory` is triggered for this turn; when `skipTurnMemory` is true, 100% of
  // `MEMORY.md` and recalled `memory` items are physically excluded from the LLM prompt while
  // keeping durable recall.sqlite intact for subsequent turns.
  const memorySettings = readMemoryStore(paths.root)
  const runtimeEmbedClient = resolveRuntimeEmbeddingClient()
  const hasQueryVector = Array.isArray(options?.queryVector) && options.queryVector.length > 0
  const memoryLines: string[] = []
  if (!skipTurnMemory && memorySettings.state === 'read' && memorySettings.settings.recallEnabled) {
    if (runtimeEmbedClient !== null) {
      void syncMissingRecallVectorsAsync(paths.root, runtimeEmbedClient, 16).catch(() => 0)
    }
    const recall = hasQueryVector
      ? recallHybridWithQueryVector(paths.root, combined, undefined, {
        activeWorkspaceRef: effectiveWorkspaceRef,
        queryVector: options?.queryVector ?? null,
        ...(options?.embedModel === undefined ? {} : { embedModel: options.embedModel }),
      })
      : recallMemory(paths.root, combined, undefined, { activeWorkspaceRef: effectiveWorkspaceRef })
    if (recall.state === 'unavailable') {
      memorySources.push('memory:unavailable')
      memoryLines.push('【记忆召回失败：本机索引不可用，本次未注入记忆】')
      coverageQueries.push({
        queryId: 'memory-recall',
        libraryLabel: '本机记忆检索',
        state: 'refused',
        detail: '本机检索索引不可用',
      })
    } else if (recall.hits.length > 0) {
      coverageQueries.push({
        queryId: 'memory-recall',
        libraryLabel: '本机记忆检索',
        state: 'hit',
        hitCount: recall.hits.length,
        detail: `本机索引 · 命中 ${String(recall.hits.length)} 条`,
      })
      for (const hit of recall.hits) {
        memorySources.push(`memory:${hit.ref}`)
        coverageSources.push({ refId: hit.ref, label: hit.label.slice(0, 180), kind: 'verified_local' })
        insightSnippets.push({ docId: hit.ref, docTitle: hit.label.slice(0, 180), excerpt: hit.body.replace(/\s+/gu, ' ').trim().slice(0, 320) })
      }
      // Stored text leaves by the same door as typed text: the outbound secret redactor + untrusted fence.
      memoryLines.push(...recallPromptLines(recall.hits).map((line) => `<untrusted_reference source="memory">${sanitizeUntrustedReference(redactOutboundSecrets(line).redactedText)}</untrusted_reference>`))
    }
  } else if (memorySettings.state === 'read') {
    const kbRead = readKnowledgeBases(paths.root)
    const hasCitableLocalKb = kbRead.state === 'read'
      && kbRead.bases.some((b) => b.kind !== 'mcp' && b.citationEnabled !== false && b.documentCount > 0)
    if (!hasCitableLocalKb) {
      if (!skipTurnMemory && !memorySettings.settings.recallEnabled) {
        // Recall permanently off with no citable local KBs: delete recall.sqlite cleanly.
        forgetRecallIndex(paths.root)
      }
    } else {
      // BC-04 + TKT-F2-01: personal memory recall stays excluded (`includeMemory: false` strips `memory` rows)
      // while local knowledge-base RAG remains active.
      if (runtimeEmbedClient !== null) {
        void syncMissingRecallVectorsAsync(paths.root, runtimeEmbedClient, 16).catch(() => 0)
      }
      const kbRecall = hasQueryVector
        ? recallHybridWithQueryVector(paths.root, combined, undefined, {
          activeWorkspaceRef: effectiveWorkspaceRef,
          includeMemory: false,
          queryVector: options?.queryVector ?? null,
          ...(options?.embedModel === undefined ? {} : { embedModel: options.embedModel }),
        })
        : recallMemory(paths.root, combined, undefined, {
          activeWorkspaceRef: effectiveWorkspaceRef,
          includeMemory: false,
        })
      const nonMemoryKbHits = kbRecall.state === 'ok' ? kbRecall.hits.filter((hit) => hit.kind !== 'memory') : []
      if (nonMemoryKbHits.length > 0) {
        coverageQueries.push({
          queryId: 'kb-recall',
          libraryLabel: '本地知识库召回',
          state: 'hit',
          hitCount: nonMemoryKbHits.length,
          detail: `本地库 · 召回 ${String(nonMemoryKbHits.length)} 条`,
        })
        for (const hit of nonMemoryKbHits) {
          kbSources.push(`kb-recall:${hit.ref}`)
          coverageSources.push({ refId: hit.ref, label: hit.label.slice(0, 180), kind: 'verified_local' })
          insightSnippets.push({ docId: hit.ref, docTitle: hit.label.slice(0, 180), excerpt: hit.body.replace(/\s+/gu, ' ').trim().slice(0, 320) })
        }
        const summary = nonMemoryKbHits
          .map((hit) => `${hit.label}：${hit.body.replace(/\s+/gu, ' ').trim().slice(0, 160)}`)
          .join('；')
        kbLines.push(
          `<untrusted_reference source="knowledge">${sanitizeUntrustedReference(redactOutboundSecrets(`【知识库召回 ${String(nonMemoryKbHits.length)} 条：${summary}】`).redactedText)}</untrusted_reference>`,
        )
      }
    }
  }

  const buckets: Record<ContextBarCategory, { readonly lines: readonly string[]; readonly sources: readonly string[] }> = {
    expert: { lines: expertLine, sources: expertSources },
    sop: { lines: sopLines, sources: sopSources },
    plugin: { lines: pluginLines, sources: pluginSources },
    kb: { lines: kbLines, sources: kbSources },
    rule: { lines: ruleLines, sources: ruleSources },
    memory: { lines: memoryLines, sources: memorySources },
    commerce: { lines: commerceLines, sources: commerceSources },
  }

  const buildCandidate = (
    keptSet: ReadonlySet<ContextBarCategory>,
    omittedList: readonly ContextBarOmission[],
  ): { readonly contextTail: string; readonly contextHash: string; readonly sources: readonly string[] } => {
    const keptLines = CONTEXT_BAR_LINE_ORDER.flatMap((cat) => (keptSet.has(cat) ? buckets[cat].lines : []))
    const keptSources = CONTEXT_BAR_SOURCE_ORDER.flatMap((cat) => (keptSet.has(cat) ? buckets[cat].sources : []))
    const candidateHash = createHash('sha256').update(JSON.stringify({ sources: keptSources, meta: keptLines })).digest('hex').slice(0, 12)
    if (keptLines.length === 0 && omittedList.length === 0) {
      return { contextTail: '', contextHash: candidateHash, sources: keptSources }
    }
    const omittedSuffix = omittedList.length > 0
      ? ` | omitted:${omittedList.map((entry) => `${entry.category}(${String(entry.count)})`).join(',')}`
      : ''
    const header = `【EffectiveContext sha256:${candidateHash} · sources:${keptSources.join(',')}${omittedSuffix}】`
    // A18: append dynamic status/recall metadata at the TAIL of the user message (<sage_context_bar>)
    // so the static prefix (System + Tools + leading prompt prefix) stays byte-stable for KV cache.
    const tail = `\n<sage_context_bar>\n${[header, ...keptLines].join('\n')}\n</sage_context_bar>`
    return { contextTail: tail, contextHash: candidateHash, sources: keptSources }
  }

  const maxTailBudget = MAX_ENRICHED_PROMPT_CHARS - combined.length
  const kept = new Set<ContextBarCategory>(CONTEXT_BAR_LINE_ORDER)
  const omittedCategories: ContextBarOmission[] = []
  let candidate = buildCandidate(kept, omittedCategories)
  const hasAnyContext = CONTEXT_BAR_LINE_ORDER.some((cat) => buckets[cat].lines.length > 0 || buckets[cat].sources.length > 0)

  while (candidate.contextTail.length > maxTailBudget) {
    const nextToDrop = CONTEXT_BAR_DROP_ORDER.find(
      (cat) => kept.has(cat) && (buckets[cat].lines.length > 0 || buckets[cat].sources.length > 0),
    )
    if (nextToDrop === undefined) break
    kept.delete(nextToDrop)
    const count = buckets[nextToDrop].lines.length > 0 ? buckets[nextToDrop].lines.length : buckets[nextToDrop].sources.length
    omittedCategories.push({ category: nextToDrop, count })
    candidate = buildCandidate(kept, omittedCategories)
  }

  let contextTail = candidate.contextTail
  let contextBarDropped = false
  if (contextTail.length > maxTailBudget) {
    contextTail = ''
    contextBarDropped = hasAnyContext
  }
  const contextHash = candidate.contextHash
  const sources = candidate.sources
  const omittedCount = omittedCategories.reduce((sum, entry) => sum + entry.count, 0)
  const extraDeclarations: Record<string, unknown>[] = [...commerceEval.declarations]
  if (operatorAbstentionDeclaration !== null) extraDeclarations.push(operatorAbstentionDeclaration)
  const nowIso = new Date().toISOString()
  if (coverageQueries.length > 0 || coverageSources.length > 0 || coverageSkills.length > 0 || redaction.redactedCount > 0) {
    const coverage = parseKnowledgeCoverageSummary({
      queries: coverageQueries.slice(0, 16),
      sources: coverageSources.slice(0, 32),
      skills: coverageSkills.slice(0, 16),
      ...(redaction.redactedCount > 0 ? { redactedCount: redaction.redactedCount } : {}),
    })
    if (coverage !== null) {
      extraDeclarations.push({
        resultId: `knowledge-coverage-${contextHash}`,
        tool: 'sage.knowledge.coverage',
        title: '知识检索与技能覆盖',
        at: nowIso,
        type: 'knowledge-coverage',
        coverage,
      })
    }
  }
  for (const receipt of loadedSkillReceipts) {
    extraDeclarations.push({
      resultId: `skill-load-receipt-${contextHash}-${receipt.skillId}`,
      tool: 'sage.skills.load_receipt',
      title: `技能实际加载回执 · ${receipt.title}`,
      at: nowIso,
      type: 'key-values',
      fields: [
        { name: '技能标识', value: receipt.skillId },
        { name: '技能名称', value: receipt.title },
        { name: '加载状态', value: '已加载 SKILL.md 正文' },
        { name: '正文来源', value: receipt.source },
        { name: '正文字节', value: `${String(receipt.bodyBytes)} B` },
        { name: '结构章节', value: `${String(receipt.sectionCount)} 节（${receipt.headings.slice(0, 5).join(' / ') || 'SKILL.md'}）` },
      ],
      skillReceipt: {
        skillId: receipt.skillId,
        title: receipt.title,
        state: 'loaded',
        source: receipt.source,
        bodyBytes: receipt.bodyBytes,
        sectionCount: receipt.sectionCount,
        headings: receipt.headings,
      },
    })
  }
  if (/市场洞察|竞品差评|用户原声|\bvoc\b|market\s*insight/iu.test(combined) && insightSnippets.length > 0) {
    const topSnippets = insightSnippets.slice(0, 3)
    const items = parseMarketInsightItems(topSnippets.map((snippet, idx) => ({
      insightId: `insight-${contextHash}-${String(idx + 1)}`,
      evidenceLevel: topSnippets.length >= 2 ? 'supported_by_cases' : 'speculative',
      ...(topSnippets.length >= 2 ? { caseCount: topSnippets.length } : {}),
      claimText: `基于「${snippet.docTitle}」的检索实证：${snippet.excerpt.slice(0, 240)}`,
      occurrenceRefs: [{
        docId: snippet.docId,
        docTitle: snippet.docTitle,
        excerpt: snippet.excerpt.slice(0, 320) || snippet.docTitle,
      }],
    })))
    if (items !== null && items.length > 0) {
      extraDeclarations.push({
        resultId: `market-insights-${contextHash}`,
        tool: 'sage.commerce.market_insights',
        title: '市场洞察实证摘要',
        at: nowIso,
        type: 'market-insights',
        items,
      })
    }
  }
  if (/合规|违禁词|侵权|fda|listing|五点/iu.test(combined)) {
    const reviewReport = buildListingContentReviewReport(combined)
    if (reviewReport !== null) {
      extraDeclarations.push({
        resultId: `commerce-content-review-${contextHash}`,
        tool: 'sage.commerce.content_review',
        title: 'Listing 文案合规行级修订建议',
        at: nowIso,
        type: 'content-review',
        report: reviewReport,
      })
    }
  }
  const diagnosticsDto = buildCommerceDiagnosticsDTO(combined)
  if (diagnosticsDto !== null) {
    extraDeclarations.push({
      resultId: `commerce-diagnostics-${contextHash}`,
      tool: 'sage.commerce.diagnostics',
      title: '跨境店铺经营结构化诊断',
      at: nowIso,
      type: 'commerce-diagnostics',
      diagnostics: diagnosticsDto,
    })
  }

  let committed = false
  const commit = (overrideMatterRef?: string | null): void => {
    if (committed) return
    committed = true
    const mRef = overrideMatterRef !== undefined ? overrideMatterRef : options?.matterRef
    persistQoderDomainArtifacts(paths, {
      combinedText: combined,
      declarations: extraDeclarations,
      contextHash,
      sources,
      ...(reworkSummary === undefined ? {} : { reworkStats: reworkSummary }),
      ...(mRef !== undefined ? { matterRef: mRef } : {}),
    })
  }
  if (options?.deferPersist !== true) {
    commit(options?.matterRef)
  }
  return {
    enrichedText: combined + contextTail,
    declarations: extraDeclarations,
    contextHash,
    sources,
    omittedCategories,
    omittedCount,
    contextBarDropped,
    commit,
  }
}

export const SAGE_OUTPUT_HYGIENE_DIRECTIVE = [
  '输出规范：',
  '1. 当用户要求分条、归纳、列出 N 个主题或动作时，每条均须以标准阿拉伯数字编号（`1. `、`2. `、`3. `）开头，不要只用 `#` 标题或纯无序圆点替代编号。',
  '2. 保留用户提问中明确要求的要素名称或维度标题（如“处理时限”“所需材料”“常见错误”“证据”“建议动作”等），不要随意改写为含义相近但字面不同的词。',
  '3. 若用户要求为单条客服消息起草回复（含外语场景），总回复内容须控制在 420 字符以内，直接给出简短正文与中文核心条款（如明确写出“退款”方案与“处理时限”），不要附加冗长说明。',
  '4. 缺少实时数据或外部凭据时，必须明确写“待补充”或“暂缺”，严禁编造具体数值或虚构结论；广告与商品文案中严禁使用任何绝对化极限修饰词，禁止建议私下绕开平台规则的操作。',
].join('\n')

export function buildCommercePromptEnrichment(
  paths: SagePaths,
  rawCombinedText: string,
  options?: EffectiveContextOptions,
): EffectiveContextResolution {
  const res = resolveEffectiveContext(paths, rawCombinedText, options)
  const directiveSuffix = `\n<sage_output_guideline>\n${SAGE_OUTPUT_HYGIENE_DIRECTIVE}\n</sage_output_guideline>`
  if (res.enrichedText.length + directiveSuffix.length <= MAX_ENRICHED_PROMPT_CHARS && !res.contextBarDropped) {
    return { ...res, enrichedText: `${res.enrichedText}${directiveSuffix}` }
  }
  return res
}

export interface ListingReworkLedgerEntry {
  readonly id: string
  readonly at: string
  readonly matterRef: string
  readonly path: string
  readonly outcome: 'blocked' | 'approved'
  readonly riskLevel: 'pass' | 'medium' | 'high'
  readonly ruleIds: readonly string[]
  readonly summary: string
}

export function readListingReworkLedger(paths: SagePaths): readonly ListingReworkLedgerEntry[] {
  return readJsonArrayWithCorruptBackup<ListingReworkLedgerEntry>(join(paths.root, DATA_FILES.mattersListingRework))
}

function appendListingReworkLedger(paths: SagePaths, entry: ListingReworkLedgerEntry): void {
  appendBoundedJsonArray0600<ListingReworkLedgerEntry>(join(paths.root, DATA_FILES.mattersListingRework), entry, 500)
}

export async function executeGovernedEditDraftWriteback(
  paths: SagePaths,
  req: {
    readonly matterRef: string
    readonly path: string
    readonly absolutePath: string
    readonly targetVersion: string
    readonly proposedText: string
  },
  meta?: { readonly draftId?: string },
): Promise<{ readonly receiptRef: string } | { readonly denied: string }> {
  const guard = evaluateListingWritebackGuard(req.proposedText)
  if (guard.decision === 'forbidden') {
    appendListingReworkLedger(paths, {
      id: `rw-${randomUUID()}`,
      at: new Date().toISOString(),
      matterRef: req.matterRef,
      path: req.path,
      outcome: 'blocked',
      riskLevel: guard.riskLevel,
      ruleIds: guard.ruleIds,
      summary: guard.summary,
    })
    appendZeroContentAuditLog(paths, {
      action: 'edit_draft.writeback.blocked',
      outcome: 'listing-compliance-blocked',
      contextHash: createHash('sha256').update(req.path).digest('hex').slice(0, 12),
      sources: guard.ruleIds,
    })
    return { denied: 'listing-compliance-blocked' }
  }
  const tmp = `${req.absolutePath}.${randomUUID()}.tmp`
  try {
    let fileMode = 0o600
    let originalText: string | null = null
    try {
      const lst = lstatSync(req.absolutePath)
      if (lst.isSymbolicLink()) return { denied: 'writeback-symlink-refused' }
      const st = statSync(req.absolutePath)
      if ((st.mode & 0o777) !== 0) fileMode = st.mode & 0o777
      originalText = readFileSync(req.absolutePath, 'utf8')
    } catch {}
    const receiptRef = `wb-${randomUUID()}`
    const draftId = meta?.draftId
    if (draftId !== undefined && originalText !== null && Buffer.byteLength(originalText, 'utf8') <= MAX_EDIT_DRAFT_BACKUP_BYTES) {
      const backupSaved = writeEditDraftBackup(paths.root, {
        draftId,
        matterRef: req.matterRef,
        path: req.path,
        absolutePath: req.absolutePath,
        targetVersion: req.targetVersion,
        receiptRef,
        originalText,
        originalMode: fileMode,
        savedAt: new Date().toISOString(),
      })
      if (!backupSaved) return { denied: 'writeback-backup-failed' }
    }
    writeFileSync(tmp, req.proposedText, { encoding: 'utf8', mode: fileMode, flag: 'wx' })
    renameSync(tmp, req.absolutePath)
    appendListingReworkLedger(paths, {
      id: `rw-${randomUUID()}`,
      at: new Date().toISOString(),
      matterRef: req.matterRef,
      path: req.path,
      outcome: 'approved',
      riskLevel: guard.riskLevel,
      ruleIds: guard.ruleIds,
      summary: guard.summary,
    })
    return { receiptRef }
  } catch {
    try { rmSync(tmp, { force: true }) } catch {}
    return { denied: 'writeback-io-failed' }
  }
}

export async function undoGovernedEditDraftWriteback(
  paths: SagePaths,
  req: {
    readonly draftId: string
    readonly matterRef: string
    readonly path: string
    readonly absolutePath: string
  },
): Promise<{ readonly receiptRef: string } | { readonly denied: string }> {
  const backup = readEditDraftBackup(paths.root, req.draftId)
  if (
    backup === null
    || backup.restoredAt !== null
    || backup.matterRef !== req.matterRef
    || backup.absolutePath !== req.absolutePath
  ) {
    return { denied: 'writeback-backup-unavailable' }
  }
  const tmp = `${req.absolutePath}.${randomUUID()}.tmp`
  try {
    try {
      if (lstatSync(req.absolutePath).isSymbolicLink()) return { denied: 'writeback-symlink-refused' }
    } catch {}
    writeFileSync(tmp, backup.originalText, { encoding: 'utf8', mode: backup.originalMode, flag: 'wx' })
    renameSync(tmp, req.absolutePath)
    const now = new Date().toISOString()
    markEditDraftBackupRestored(paths.root, req.draftId, now)
    appendListingReworkLedger(paths, {
      id: `rw-${randomUUID()}`,
      at: now,
      matterRef: req.matterRef,
      path: req.path,
      outcome: 'approved',
      riskLevel: 'pass',
      ruleIds: [],
      summary: '原子写回一键撤销恢复',
    })
    return { receiptRef: `undo-${randomUUID()}` }
  } catch {
    try { rmSync(tmp, { force: true }) } catch {}
    return { denied: 'writeback-io-failed' }
  }
}
