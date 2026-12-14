/**
 * T-W2-04 / EVO-R050 (Stitch 45): the flat 「运行声明需要的能力（依赖）」 model of one preset skill.
 *
 * A dependency here is a DECLARATION carried by the experts that use the skill — never an
 * authorization. The model reads only live projections (`readoutKnowledge` + the MCP catalog) and
 * reports one of four honest states. A missing connector blocks the skill's use action; an
 * unread catalog stays `unverified` rather than pretending to be ready or missing.
 */
import type { DesktopReadoutKnowledge } from '../client/client.js'
import type { DesktopMcpServer } from '../extensions/mcp-actions.js'
import { resolveExpertToolPolicy } from '../../../experts/expert-tool-policy.js'
import { normalizeServerKey } from '../experts/expert-kb-bridge.js'
import type { PresetSkill } from './preset-skills.js'

export type SkillDependencyKind = 'knowledge' | 'connector' | 'tool'
export type SkillDependencyState = 'ready' | 'missing' | 'pending' | 'unverified'

export interface SkillDependencyItem {
  readonly id: string
  readonly kind: SkillDependencyKind
  readonly label: string
  readonly state: SkillDependencyState
  readonly detail: string
  /** Present on a connector row so the blocked action can open 扩展 › 连接器. */
  readonly connectorRef?: string
}

export interface PresetSkillDependencyModel {
  readonly items: readonly SkillDependencyItem[]
  /** A missing required declaration blocks 「使用技能」; pending/unverified do not. */
  readonly blocked: boolean
  /** False when no expert using this skill declares a knowledge/connector dependency. */
  readonly declared: boolean
}

const TOOL_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  read: '读取文件',
  grep: '内容检索',
  glob: '文件查找',
  write: '写入文档',
  edit: '修订文档',
  web_fetch: '网页检索',
  bash: '本机命令',
  commerce_margin_calc: '毛利核算',
  commerce_freight_calc: '头程核算',
  commerce_compliance_check: '合规核查',
}

function connectorState(
  binding: { readonly configured: boolean; readonly displayName: string; readonly origin: 'recommended' | 'user'; readonly serverName: string | null },
  server: DesktopMcpServer | undefined,
  catalogRead: boolean,
): SkillDependencyItem {
  const label = binding.displayName
  if (!binding.configured) {
    return {
      id: `connector:${normalizeServerKey(binding.serverName ?? binding.displayName)}`,
      kind: 'connector',
      label,
      state: 'missing',
      detail: binding.origin === 'recommended' ? '推荐连接尚未接入' : '已选连接尚未接入',
      ...(binding.serverName === null ? {} : { connectorRef: binding.serverName }),
    }
  }
  if (!catalogRead) {
    return {
      id: `connector:${normalizeServerKey(binding.serverName ?? binding.displayName)}`,
      kind: 'connector',
      label,
      state: 'unverified',
      detail: '连接清单尚未读取，无法核对挂载状态',
      ...(binding.serverName === null ? {} : { connectorRef: binding.serverName }),
    }
  }
  if (server === undefined) {
    return {
      id: `connector:${normalizeServerKey(binding.serverName ?? binding.displayName)}`,
      kind: 'connector',
      label,
      state: 'missing',
      detail: '连接不可用或已被移除',
      ...(binding.serverName === null ? {} : { connectorRef: binding.serverName }),
    }
  }
  if (server.state !== 'mounted') {
    return {
      id: `connector:${normalizeServerKey(binding.serverName ?? binding.displayName)}`,
      kind: 'connector',
      label,
      state: 'pending',
      detail: '已保存，待重启后生效',
      ...(binding.serverName === null ? {} : { connectorRef: binding.serverName }),
    }
  }
  return {
    id: `connector:${normalizeServerKey(binding.serverName ?? binding.displayName)}`,
    kind: 'connector',
    label,
    state: 'ready',
    detail: `已就绪 · ${String(server.tools.length)} 个工具可用`,
    ...(binding.serverName === null ? {} : { connectorRef: binding.serverName }),
  }
}

function toolRows(skill: PresetSkill): readonly SkillDependencyItem[] {
  const categories = new Set<string>()
  for (const expert of skill.experts) {
    for (const category of resolveExpertToolPolicy({ expertId: expert.id }).allowedCategories) {
      if (category !== 'mcp') categories.add(category)
    }
  }
  if (categories.size === 0) return []
  const labels = [...categories].map((category) => TOOL_CATEGORY_LABELS[category] ?? category)
  return [{
    id: 'tool:builtin',
    kind: 'tool',
    label: `内置工具 · ${labels.join(' / ')}`,
    state: 'ready',
    detail: '默认允许；实际执行仍按当前任务范围与审批',
  }]
}

export function buildPresetSkillDependencies(
  skill: PresetSkill,
  input: {
    readonly readoutKnowledge?: DesktopReadoutKnowledge | undefined
    readonly mcpServers?: readonly DesktopMcpServer[] | undefined
    readonly mcpCatalogRead?: boolean
  },
): PresetSkillDependencyModel {
  const expertIds = new Set(skill.experts.map((expert) => expert.id))
  const readout = input.readoutKnowledge?.state === 'read' ? input.readoutKnowledge : undefined
  const bindings = (readout?.expertKnowledgeBindings ?? []).filter((binding) => expertIds.has(binding.expertId))
  const serverByKey = new Map<string, DesktopMcpServer>(
    (input.mcpServers ?? []).map((server) => [normalizeServerKey(server.serverName), server]),
  )
  const catalogRead = input.mcpCatalogRead === true || input.mcpServers !== undefined

  const items: SkillDependencyItem[] = []
  const seen = new Set<string>()
  for (const binding of bindings) {
    if (binding.serverName !== null) {
      const row = connectorState(binding, serverByKey.get(normalizeServerKey(binding.serverName)), catalogRead)
      if (!seen.has(row.id)) { seen.add(row.id); items.push(row) }
      continue
    }
    if (binding.baseId !== null) {
      const base = readout?.bases.find((entry) => entry.baseId === binding.baseId)
      if (base?.kind === 'mcp') {
        const row: SkillDependencyItem = {
          id: `knowledge:${binding.baseId}`,
          kind: 'knowledge',
          label: binding.displayName,
          state: binding.configured ? 'ready' : 'missing',
          detail: binding.configured ? '外部知识库已登记（按需查询）' : '外部知识库尚未接入',
        }
        if (!seen.has(row.id)) { seen.add(row.id); items.push(row) }
      } else {
        const row: SkillDependencyItem = {
          id: `knowledge:${binding.baseId}`,
          kind: 'knowledge',
          label: binding.displayName,
          state: binding.configured ? 'ready' : 'missing',
          detail: binding.configured ? '本地知识库' : '本地知识库不可读',
        }
        if (!seen.has(row.id)) { seen.add(row.id); items.push(row) }
      }
    }
  }

  const tools = toolRows(skill)
  for (const row of tools) if (!seen.has(row.id)) { seen.add(row.id); items.push(row) }

  if (items.length === 0) {
    items.push({
      id: 'none',
      kind: 'tool',
      label: '未登记依赖',
      state: 'unverified',
      detail: '该技能没有登记知识库或连接器依赖；运行前按当前任务范围核对',
    })
  }

  return {
    items,
    blocked: items.some((item) => item.state === 'missing'),
    declared: bindings.length > 0,
  }
}
