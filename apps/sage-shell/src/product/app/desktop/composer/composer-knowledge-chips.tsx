/**
 * MKB-09 (ADR-0588): Stateful Composer knowledge-base resolver & Pill Chips bar.
 * Never mutates the composer textarea `draft`; synchronizes in-session via
 * `POST /.sage/session/selections` (`kind: 'knowledge'`) and buffers pre-session picks cleanly.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { EXPERT_PRESET_BUNDLES } from '../../../experts/expert-skill-bundles.js'
import type { ExpertRecord } from '../../../expert-registry.generated.js'
import type { DesktopInputSelections, DesktopReadoutKnowledge } from '../client/client.js'
import { readDesktopMcpServers, type DesktopMcpServer } from '../extensions/mcp-actions.js'
import { clearDesktopInput, selectDesktopInput } from '../session/session-family.js'
import { Icon } from '../ui/icons.js'
import type { ComposerKnowledgeItem } from './composer-knowledge-submenu.js'

function normalizeServerKey(name: string): string {
  return name.trim().toLowerCase().replaceAll('-', '_')
}

function resolveExpertIdFromPreset(presetId: string | null | undefined): string | null {
  if (presetId === undefined || presetId === null || presetId === '') return null
  for (const [expertId, bundle] of Object.entries(EXPERT_PRESET_BUNDLES)) {
    if (bundle.presetId === presetId) return expertId
  }
  return null
}

export type ComposerKnowledgeSelectionMode = 'use_default' | 'explicit_selected' | 'explicit_none'

export function resolveComposerExpertDefaultIds(input: {
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly inputSelections?: DesktopInputSelections
  readonly activeExpert?: ExpertRecord | null
  readonly hasSession: boolean
}): readonly string[] {
  if (input.readoutKnowledge?.state !== 'read') return []
  const effectiveExpertId = input.activeExpert?.id
    ?? (input.hasSession && input.inputSelections?.state === 'read'
      ? resolveExpertIdFromPreset(input.inputSelections.activePresetId)
      : null)
  if (effectiveExpertId === null) return []
  return (input.readoutKnowledge.expertKnowledgeBindings ?? [])
    .filter((b) => b.expertId === effectiveExpertId && b.enabled && b.configured && b.baseId !== null)
    .map((b) => b.baseId!)
}

/** EVO-R051 strict range: a local base is path-scoped. An external MCP base needs a declared
 *  source range; a scoped container range must be verified. Missing capability fails closed. */
export function composerKnowledgeBaseHasStrictScope(base: {
  readonly kind?: string
  readonly mcpBinding?: { readonly sourceRange?: { readonly rangeMode?: string; readonly validationState?: string } }
}): boolean {
  if (base.kind !== 'mcp') return true
  const range = base.mcpBinding?.sourceRange
  if (range === undefined) return false
  if (range.rangeMode === 'entire_connection') return true
  return range.rangeMode === 'scoped_containers' && range.validationState === 'verified'
}

export function buildComposerKnowledgeItems(input: {
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly inputSelections?: DesktopInputSelections
  readonly activeExpert?: ExpertRecord | null
  readonly hasSession: boolean
  readonly localSelectedIds: readonly string[]
  readonly localExcludedIds: readonly string[]
  readonly pendingBaseIds?: readonly string[]
  readonly sessionAddedIds: readonly string[]
  readonly sessionRemovedIds: readonly string[]
  readonly mcpServers: readonly DesktopMcpServer[] | null
  readonly selectionMode?: ComposerKnowledgeSelectionMode | null
  readonly explicitSelectedIds?: readonly string[]
}): readonly ComposerKnowledgeItem[] {
  const rk = input.readoutKnowledge
  if (rk === undefined || rk.state !== 'read') return []
  const activeBases = rk.bases.filter((b) => b.citationEnabled !== false && b.mcpBinding?.connectorRemoved !== true)
  if (activeBases.length === 0) return []

  const expertDefaultIds = new Set(resolveComposerExpertDefaultIds(input))
  const effectiveMode: ComposerKnowledgeSelectionMode = input.selectionMode
    ?? ((input.explicitSelectedIds !== undefined && input.explicitSelectedIds.length > 0)
      ? 'explicit_selected'
      : expertDefaultIds.size > 0 ? 'use_default' : 'explicit_none')
  const selState = input.hasSession && input.inputSelections?.state === 'read' ? input.inputSelections : undefined
  const selectedSet = new Set<string>()
  if (effectiveMode === 'explicit_selected') {
    for (const id of input.explicitSelectedIds ?? []) selectedSet.add(id)
  } else if (effectiveMode === 'use_default') {
    for (const id of expertDefaultIds) selectedSet.add(id)
    const persisted = selState !== undefined
      ? [...(selState.selectedKnowledgeBaseIds ?? []), ...input.sessionAddedIds]
      : [...(input.pendingBaseIds ?? []), ...input.localSelectedIds]
    for (const id of persisted) selectedSet.add(id)
    const excluded = new Set<string>(
      selState !== undefined
        ? [...(selState.excludedKnowledgeBaseIds ?? []), ...input.sessionRemovedIds]
        : input.localExcludedIds,
    )
    for (const id of excluded) selectedSet.delete(id)
  }

  const serverMap = input.mcpServers === null
    ? null
    : new Map<string, DesktopMcpServer>(input.mcpServers.map((s) => [normalizeServerKey(s.serverName), s]))

  const mapped = activeBases.map((base): ComposerKnowledgeItem => {
    const isMcp = base.kind === 'mcp'
    const srv = isMcp && base.mcpBinding !== undefined && serverMap !== null
      ? serverMap.get(normalizeServerKey(base.mcpBinding.mcpServerName))
      : undefined
    return {
      baseId: base.baseId,
      name: base.name,
      kind: isMcp ? 'mcp' : 'local',
      isExpertRecommended: expertDefaultIds.has(base.baseId),
      selected: selectedSet.has(base.baseId),
      ...(isMcp
        ? {
          mountState: serverMap === null ? 'saved' : (srv?.state ?? 'unavailable'),
          ...(srv === undefined ? {} : { toolCount: srv.tools.length }),
        }
        : {}),
    }
  })

  return [...mapped.filter((x) => x.isExpertRecommended), ...mapped.filter((x) => !x.isExpertRecommended)]
}

export function ComposerKnowledgeChips({ items, onToggleBase }: {
  readonly items: readonly ComposerKnowledgeItem[]
  readonly onToggleBase: (baseId: string, nextSelected: boolean) => void
}): ReactNode {
  if (items.length === 0) return null
  return <>
    {items.map((item) => (
      <span key={`kb:${item.baseId}`} className="composer-mode-chip sg-kb-chip"
        data-kb-chip={item.baseId} data-kb-kind={item.kind}
        aria-label={`已选知识库 ${item.name}`}>
        <Icon name={item.kind === 'mcp' ? 'grid' : 'file'} size={16} />
        {item.name}
        <small className="composer-site-tag">
          {item.kind === 'mcp'
            ? (item.mountState === 'mounted' ? `${String(item.toolCount ?? 0)}工具` : '待挂载')
            : '本地'}
        </small>
        <button type="button" aria-label={`移除知识库 ${item.name}`}
          onClick={() => onToggleBase(item.baseId, false)}><Icon name="close" size={12} /></button>
      </span>
    ))}
  </>
}

export function useComposerKnowledgeState(input: {
  readonly hasSession: boolean
  readonly matterRef?: string
  readonly activeExpert?: ExpertRecord | null
  readonly readoutKnowledge?: DesktopReadoutKnowledge
  readonly inputSelections?: DesktopInputSelections
  readonly pendingBaseIds?: readonly string[]
  readonly pendingExcludedBaseIds?: readonly string[]
  readonly onTogglePendingBase?: (baseId: string, nextSelected: boolean) => void
  readonly onClearPendingBaseIds?: () => void
  readonly onRefreshState?: () => void
  readonly setNotice: (text: string) => void
  /** T-W2-05: while a turn is executing, supplements may only add instruction text. */
  readonly selectionLocked?: boolean
}) {
  const [localSelectedIds, setLocalSelectedIds] = useState<readonly string[]>([])
  const [localExcludedIds, setLocalExcludedIds] = useState<readonly string[]>([])
  const [sessionAddedIds, setSessionAddedIds] = useState<readonly string[]>([])
  const [sessionRemovedIds, setSessionRemovedIds] = useState<readonly string[]>([])
  const [selectionMode, setSelectionMode] = useState<ComposerKnowledgeSelectionMode | null>(null)
  const [explicitSelectedIds, setExplicitSelectedIds] = useState<readonly string[]>([])
  const [mcpServers, setMcpServers] = useState<readonly DesktopMcpServer[] | null>(null)
  const flushedPendingRef = useRef<string>('')

  const hasMcpBases = input.readoutKnowledge?.state === 'read'
    && input.readoutKnowledge.bases.some((b) => b.kind === 'mcp')

  useEffect(() => {
    if (!hasMcpBases) { setMcpServers(null); return }
    let active = true
    void readDesktopMcpServers().then((cat) => {
      if (!active) return
      setMcpServers(cat.state === 'read' ? cat.servers : [])
    })
    return () => { active = false }
  }, [hasMcpBases])

  useEffect(() => {
    setSessionAddedIds((prev) => (prev.length === 0 ? prev : []))
    setSessionRemovedIds((prev) => (prev.length === 0 ? prev : []))
  }, [input.matterRef, input.inputSelections])

  // A different matter is a different selection; never carry an explicit set across tasks.
  useEffect(() => {
    setSelectionMode(null)
    setExplicitSelectedIds([])
  }, [input.matterRef])

  useEffect(() => {
    if (!input.hasSession) { flushedPendingRef.current = ''; return }
    const toSelect = [...new Set([...(input.pendingBaseIds ?? []), ...localSelectedIds])]
    const toExclude = [...new Set([...(input.pendingExcludedBaseIds ?? []), ...localExcludedIds])]
    if (toSelect.length === 0 && toExclude.length === 0) return
    const key = `${input.matterRef ?? ''}|${toSelect.join(',')}|${toExclude.join(',')}`
    if (flushedPendingRef.current === key) return
    flushedPendingRef.current = key
    void Promise.all([
      ...toSelect.map((ref) => selectDesktopInput({ kind: 'knowledge', ref })),
      ...toExclude.map((ref) => clearDesktopInput('knowledge', ref)),
    ]).then(() => {
      setLocalSelectedIds([])
      setLocalExcludedIds([])
      input.onClearPendingBaseIds?.()
      input.onRefreshState?.()
    })
  }, [input.hasSession, input.matterRef, input.pendingBaseIds, input.pendingExcludedBaseIds, localSelectedIds, localExcludedIds])

  const effectiveLocalExcludedIds = input.pendingExcludedBaseIds === undefined
    ? localExcludedIds
    : [...new Set([...input.pendingExcludedBaseIds, ...localExcludedIds])]

  const items = buildComposerKnowledgeItems({
    ...(input.readoutKnowledge === undefined ? {} : { readoutKnowledge: input.readoutKnowledge }),
    ...(input.inputSelections === undefined ? {} : { inputSelections: input.inputSelections }),
    ...(input.activeExpert === undefined ? {} : { activeExpert: input.activeExpert }),
    hasSession: input.hasSession,
    localSelectedIds,
    localExcludedIds: effectiveLocalExcludedIds,
    ...(input.pendingBaseIds === undefined ? {} : { pendingBaseIds: input.pendingBaseIds }),
    sessionAddedIds,
    sessionRemovedIds,
    mcpServers,
    selectionMode,
    explicitSelectedIds,
  })

  const toggleBase = (baseId: string, nextSelected: boolean): void => {
    if (input.selectionLocked === true) {
      input.setNotice('执行中补充只追加指令文字；需要改知识范围请发为下一任务。')
      return
    }
    const defaults = resolveComposerExpertDefaultIds(input)
    const activeMode = selectionMode ?? (defaults.length > 0 ? 'use_default' : 'explicit_none')
    const currentSelected = activeMode === 'explicit_selected'
      ? explicitSelectedIds
      : items.filter((item) => item.selected).map((item) => item.baseId)
    const next = nextSelected
      ? (currentSelected.includes(baseId) ? currentSelected : [...currentSelected, baseId])
      : currentSelected.filter((id) => id !== baseId)
    setSelectionMode(next.length > 0 ? 'explicit_selected' : 'explicit_none')
    setExplicitSelectedIds(next)

    const previous = new Set(items.filter((item) => item.selected).map((item) => item.baseId))
    const toSelect = next.filter((id) => !previous.has(id))
    const toRemove = [...previous].filter((id) => !next.includes(id))

    if (!input.hasSession) {
      if (input.onTogglePendingBase !== undefined) {
        for (const id of toSelect) input.onTogglePendingBase(id, true)
        for (const id of toRemove) input.onTogglePendingBase(id, false)
        return
      }
      setLocalSelectedIds((prev) => [...new Set([...prev.filter((id) => !toRemove.includes(id)), ...toSelect])])
      setLocalExcludedIds((prev) => [...new Set([...prev.filter((id) => !toSelect.includes(id)), ...toRemove])])
      return
    }

    const persisted = new Set(input.inputSelections?.state === 'read'
      ? (input.inputSelections.selectedKnowledgeBaseIds ?? [])
      : [])
    const selectRefs = toSelect.filter((id) => !persisted.has(id))
    const clearRefs = toRemove
    if (selectRefs.length === 0 && clearRefs.length === 0) return
    void Promise.all([
      ...selectRefs.map(async (ref) => ({ ref, outcome: await selectDesktopInput({ kind: 'knowledge', ref }) })),
      ...clearRefs.map(async (ref) => ({ ref, outcome: await clearDesktopInput('knowledge', ref) })),
    ]).then((results) => {
      const failed = results.filter((entry) => entry.outcome.kind !== 'selected' && entry.outcome.kind !== 'cleared')
      if (failed.length > 0) {
        input.setNotice(`知识库绑定有 ${String(failed.length)} 个未生效（${failed.map((entry) => entry.ref).join('、')}）；发送时会按所选范围重新核对。`)
      }
      if (toSelect.length > 0) setSessionAddedIds((prev) => [...new Set([...prev, ...toSelect])])
      if (toRemove.length > 0) {
        setSessionAddedIds((prev) => prev.filter((id) => !toRemove.includes(id)))
        setSessionRemovedIds((prev) => [...new Set([...prev, ...toRemove])])
      }
      input.onRefreshState?.()
    })
  }

  const defaults = resolveComposerExpertDefaultIds(input)
  const activeMode = selectionMode ?? (defaults.length > 0 ? 'use_default' : 'explicit_none')
  const selectedItems = items.filter((item) => item.selected)
  const readoutRead = input.readoutKnowledge?.state === 'read'
  const knowledgeSelection = !readoutRead
    ? undefined
    : activeMode === 'explicit_selected' && selectedItems.length > 0
      ? { mode: 'explicit_selected' as const, selectedKbIds: selectedItems.map((item) => item.baseId), strictFailClosed: true as const }
      : activeMode === 'use_default' && defaults.length > 0
        ? { mode: 'use_default' as const, resolvedDefaultKbIds: defaults }
        : { mode: 'explicit_none' as const }
  const selectedNames = selectedItems.map((item) => item.name)
  const knowledgeSummary = knowledgeSelection === undefined
    ? '知识范围未核验（按上一次已保存范围发送）'
    : knowledgeSelection.mode === 'explicit_none'
      ? '不使用知识库'
      : knowledgeSelection.mode === 'use_default'
        ? `按专家默认库（${String(selectedNames.length)} 个：${selectedNames.join('、')}）`
        : `已选知识库 ${String(selectedNames.length)} 个：${selectedNames.join('、')}`
  const unsupported = readoutRead && knowledgeSelection?.mode !== 'explicit_none'
    ? selectedItems
      .filter((item) => item.kind === 'mcp')
      .map((item) => input.readoutKnowledge?.state === 'read'
        ? input.readoutKnowledge.bases.find((base) => base.baseId === item.baseId)
        : undefined)
      .filter((base): base is NonNullable<typeof base> => base !== undefined && !composerKnowledgeBaseHasStrictScope(base))
    : []

  return {
    items,
    selectedItems,
    toggleBase,
    knowledgeSelection,
    knowledgeSummary,
    strictBlocked: unsupported.length > 0,
    strictBlockReason: unsupported.length > 0
      ? `连接器「${unsupported.map((base) => base.name).join('、')}」尚未提供严格范围能力`
      : null,
  }
}
