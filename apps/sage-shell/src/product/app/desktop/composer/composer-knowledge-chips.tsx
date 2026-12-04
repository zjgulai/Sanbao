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
import { explainRefusal } from '../ui/reason-copy.js'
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
}): readonly ComposerKnowledgeItem[] {
  const rk = input.readoutKnowledge
  if (rk === undefined || rk.state !== 'read') return []
  const activeBases = rk.bases.filter((b) => b.citationEnabled !== false && b.mcpBinding?.connectorRemoved !== true)
  if (activeBases.length === 0) return []

  const effectiveExpertId = input.activeExpert?.id
    ?? (input.hasSession && input.inputSelections?.state === 'read'
      ? resolveExpertIdFromPreset(input.inputSelections.activePresetId)
      : null)

  const expertDefaultIds = new Set(
    effectiveExpertId === null
      ? []
      : (rk.expertKnowledgeBindings ?? [])
        .filter((b) => b.expertId === effectiveExpertId && b.enabled && b.configured && b.baseId !== null)
        .map((b) => b.baseId!),
  )

  const selState = input.hasSession && input.inputSelections?.state === 'read' ? input.inputSelections : undefined
  const selectedSet = new Set<string>(
    selState !== undefined
      ? [
        ...expertDefaultIds,
        ...(selState.selectedKnowledgeBaseIds ?? []),
        ...input.sessionAddedIds,
      ]
      : [
        ...expertDefaultIds,
        ...(input.pendingBaseIds ?? []),
        ...input.localSelectedIds,
      ],
  )
  const excluded = new Set<string>(
    selState !== undefined
      ? [...(selState.excludedKnowledgeBaseIds ?? []), ...input.sessionRemovedIds]
      : input.localExcludedIds,
  )
  for (const id of excluded) selectedSet.delete(id)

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
  readonly onClearPendingBaseIds?: () => void
  readonly onRefreshState?: () => void
  readonly setNotice: (text: string) => void
}) {
  const [localSelectedIds, setLocalSelectedIds] = useState<readonly string[]>([])
  const [localExcludedIds, setLocalExcludedIds] = useState<readonly string[]>([])
  const [sessionAddedIds, setSessionAddedIds] = useState<readonly string[]>([])
  const [sessionRemovedIds, setSessionRemovedIds] = useState<readonly string[]>([])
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
    setSessionAddedIds([])
    setSessionRemovedIds([])
  }, [input.matterRef, input.inputSelections])

  useEffect(() => {
    if (!input.hasSession) { flushedPendingRef.current = ''; return }
    const toSelect = [...new Set([...(input.pendingBaseIds ?? []), ...localSelectedIds])]
    const toExclude = [...localExcludedIds]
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
  }, [input.hasSession, input.matterRef, input.pendingBaseIds, localSelectedIds, localExcludedIds])

  const items = buildComposerKnowledgeItems({
    ...(input.readoutKnowledge === undefined ? {} : { readoutKnowledge: input.readoutKnowledge }),
    ...(input.inputSelections === undefined ? {} : { inputSelections: input.inputSelections }),
    ...(input.activeExpert === undefined ? {} : { activeExpert: input.activeExpert }),
    hasSession: input.hasSession,
    localSelectedIds,
    localExcludedIds,
    ...(input.pendingBaseIds === undefined ? {} : { pendingBaseIds: input.pendingBaseIds }),
    sessionAddedIds,
    sessionRemovedIds,
    mcpServers,
  })

  const toggleBase = (baseId: string, nextSelected: boolean): void => {
    if (!input.hasSession) {
      if (nextSelected) {
        setLocalExcludedIds((prev) => prev.filter((id) => id !== baseId))
        setLocalSelectedIds((prev) => (prev.includes(baseId) ? prev : [...prev, baseId]))
      } else {
        setLocalSelectedIds((prev) => prev.filter((id) => id !== baseId))
        setLocalExcludedIds((prev) => (prev.includes(baseId) ? prev : [...prev, baseId]))
      }
      return
    }
    const call = nextSelected
      ? selectDesktopInput({ kind: 'knowledge', ref: baseId })
      : clearDesktopInput('knowledge', baseId)
    void call.then((res) => {
      if (res.kind === 'selected' || res.kind === 'cleared') {
        if (nextSelected) {
          setSessionRemovedIds((prev) => prev.filter((id) => id !== baseId))
          setSessionAddedIds((prev) => (prev.includes(baseId) ? prev : [...prev, baseId]))
        } else {
          setSessionAddedIds((prev) => prev.filter((id) => id !== baseId))
          setSessionRemovedIds((prev) => (prev.includes(baseId) ? prev : [...prev, baseId]))
        }
        input.onRefreshState?.()
      } else if (res.kind === 'refused') {
        input.setNotice(explainRefusal('知识库绑定未生效', res.code))
      } else {
        input.setNotice('知识库绑定超时了，请重试。')
      }
    })
  }

  return {
    items,
    selectedItems: items.filter((item) => item.selected),
    toggleBase,
  }
}
