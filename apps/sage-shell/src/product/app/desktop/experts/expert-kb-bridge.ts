/**
 * MKB-09 (ADR-0588): Joins expert KB bindings with configured bases & live MCP mount status,
 * and keeps `ExpertsPage` + `KnowledgePage` wiring helpers out of `page.tsx` (800-line ceiling).
 */
import type { ResolvedExpertKnowledgeBinding } from '../../../../appservice/contracts.js'
import type { ExpertRecord } from '../../../expert-registry.generated.js'
import { EXPERT_PRESET_BUNDLES } from '../../../experts/expert-skill-bundles.js'
import type { DesktopReadoutKnowledge } from '../client/client.js'
import type { DesktopMcpServer } from '../extensions/mcp-actions.js'
import { selectDesktopInput } from '../session/session-family.js'
import type { AvailableKnowledgeBaseOption, ExpertKnowledgeBindingItem } from './expert-knowledge-panel.js'
import { explainRefusal } from '../ui/reason-copy.js'

export function normalizeServerKey(name: string): string {
  return name.trim().toLowerCase().replaceAll('-', '_')
}

export function buildExpertKnowledgePanelModel(
  expertId: string,
  readoutKnowledge: DesktopReadoutKnowledge | undefined,
  mcpServers: readonly DesktopMcpServer[],
): {
  readonly bindings: readonly ExpertKnowledgeBindingItem[]
  readonly availableBases: readonly AvailableKnowledgeBaseOption[]
} {
  if (readoutKnowledge?.state !== 'read') {
    return { bindings: [], availableBases: [] }
  }
  const serverByKey = new Map<string, DesktopMcpServer>(
    mcpServers.map((srv) => [normalizeServerKey(srv.serverName), srv]),
  )
  const rawBindings: readonly ResolvedExpertKnowledgeBinding[] =
    (readoutKnowledge.expertKnowledgeBindings ?? []).filter((b) => b.expertId === expertId)

  const bindings: ExpertKnowledgeBindingItem[] = rawBindings.map((item) => {
    const matchedBase = item.baseId === null
      ? undefined
      : readoutKnowledge.bases.find((b) => b.baseId === item.baseId)
    const kind: 'local' | 'mcp' = matchedBase?.kind ?? (item.serverName !== null ? 'mcp' : 'local')
    const srv = item.serverName !== null ? serverByKey.get(normalizeServerKey(item.serverName)) : undefined
    return {
      baseId: item.baseId ?? `unconfigured:${item.serverName ?? item.displayName}`,
      name: item.displayName,
      kind,
      role: item.role,
      origin: item.origin,
      enabled: item.enabled,
      configured: item.configured,
      ...(kind === 'mcp'
        ? {
          mountState: item.configured ? (srv?.state ?? 'unavailable') : 'unavailable',
          ...(srv === undefined ? {} : { toolCount: srv.tools.length }),
        }
        : {}),
    }
  })

  const availableBases: AvailableKnowledgeBaseOption[] = readoutKnowledge.bases
    .filter((b) => b.mcpBinding?.connectorRemoved !== true)
    .map((b) => ({ baseId: b.baseId, name: b.name, kind: b.kind ?? 'local' }))

  return { bindings, availableBases }
}

export function resolveActiveExpertKnowledgeBaseIds(
  expertId: string,
  readoutKnowledge: DesktopReadoutKnowledge | undefined,
): readonly string[] {
  if (readoutKnowledge?.state !== 'read') return []
  return (readoutKnowledge.expertKnowledgeBindings ?? [])
    .filter((b) => b.expertId === expertId && b.enabled && b.configured && b.baseId !== null)
    .map((b) => b.baseId!)
}

export function syncExpertSessionSelections(input: {
  readonly hasSession: boolean
  readonly expert: ExpertRecord
  readonly promptText: string
  readonly boundBaseIds?: readonly string[]
  readonly setPendingKbIds: (ids: readonly string[]) => void
  readonly refreshNow: () => void
  readonly setNotice?: (text: string) => void
}): void {
  const explicitSkill = /^\[\/skill:([^\]]+)\]/u.exec(input.promptText)?.[1]
  const bundle = EXPERT_PRESET_BUNDLES[input.expert.id]
  const targetSkill = explicitSkill ?? bundle?.coreSkills[0]
  if (input.hasSession && targetSkill !== undefined) {
    // T-W2-04: a selected skill is not a loaded skill, and a refusal is visible. The draft is
    // never rewritten here, so a refused selection cannot take the assignment text with it.
    void selectDesktopInput({ kind: 'skill', ref: targetSkill }).then((outcome) => {
      if (outcome.kind === 'refused') {
        input.setNotice?.(explainRefusal('专家专属技能未加入本次请求', outcome.code, '草稿已保留，可继续发送。'))
      } else if (outcome.kind === 'unknown') {
        input.setNotice?.('没确认专家专属技能是否已选择；草稿已保留，可稍后重试。')
      }
      input.refreshNow()
    })
  }
  const baseIds = input.boundBaseIds ?? []
  if (input.hasSession && baseIds.length > 0) {
    void Promise.all(baseIds.map(async (ref) => ({ ref, outcome: await selectDesktopInput({ kind: 'knowledge', ref }) })))
      .then((results) => {
        const failed = results.filter((entry) => entry.outcome.kind !== 'selected')
        if (failed.length > 0) {
          input.setNotice?.(`已选择 ${String(baseIds.length - failed.length)} 个知识库；${String(failed.length)} 个未生效（${failed.map((entry) => entry.ref).join('、')}）。草稿已保留。`)
        }
        input.refreshNow()
      })
  } else if (!input.hasSession && baseIds.length > 0) {
    input.setPendingKbIds(baseIds)
  }
}

export function applyKnowledgeBasePick(input: {
  readonly base: { readonly baseId?: string; readonly kind?: 'local' | 'mcp'; readonly name: string; readonly path: string; readonly notes?: readonly string[] }
  readonly hasSession: boolean
  readonly draft: string
  readonly changeDraft: (next: string) => void
  readonly setNotice: (msg: string) => void
  readonly setPendingKbIds: (updater: (prev: readonly string[]) => readonly string[]) => void
  readonly refreshNow: () => void
}): void {
  if (input.base.kind === 'mcp' && input.base.baseId !== undefined) {
    const baseId = input.base.baseId
    if (input.hasSession) {
      void selectDesktopInput({ kind: 'knowledge', ref: baseId }).then(() => input.refreshNow())
    } else {
      input.setPendingKbIds((prev) => (prev.includes(baseId) ? prev : [...prev, baseId]))
    }
    input.setNotice(`已将外部知识库「${input.base.name}」绑定到任务上下文。`)
    return
  }
  const injectedCount = input.base.notes?.length ?? 0
  const noteSuffix = injectedCount > 0 ? `\n知识条目：${input.base.notes!.join('；')}` : ''
  const tag = `【关联知识库：${input.base.name}（路径：${input.base.path}）】${noteSuffix}`
  input.changeDraft(input.draft.trim() === '' ? tag : `${tag}\n${input.draft}`)
  input.setNotice(`已将知识库「${input.base.name}」带入会话草稿（已注入 ${String(injectedCount)} 张（共 ${String(injectedCount)} 张））。`)
}
