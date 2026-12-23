/**
 * Pure 53-seat Expert Tool Policy core table & category resolver.
 *
 * Lives in `base/` (importing only `./mcp-tool-classifier.js`) so both `host/` (runtime
 * progressive tool disclosure) and `product/` (UI risk hints & prompt directives) share the
 * exact same policy table without violating layer boundaries.
 */
import { classifyMcpToolClass } from './mcp-tool-classifier.js'

export type ExpertToolProfileId =
  | 'read-only-advisory'
  | 'data-and-commerce-calc'
  | 'workspace-authoring'
  | 'full-engineering'
  | 'undeclared'

export interface ExpertToolPolicy {
  readonly profileId: ExpertToolProfileId
  readonly label: string
  readonly allowedCategories: readonly string[]
  readonly promptDirective: string
}

export const EXPERT_TOOL_PROFILES: Readonly<Record<ExpertToolProfileId, ExpertToolPolicy>> = {
  'read-only-advisory': {
    profileId: 'read-only-advisory',
    label: '只读顾问与合规审查',
    allowedCategories: [
      'read',
      'grep',
      'glob',
      'web_fetch',
      'commerce_compliance_check',
      'gross_margin_breakeven_roas',
      'first_leg_dimensional_freight',
      'listing_compliance_threshold',
      'tiered_1688_procurement_quote',
      'mcp',
    ],
    promptDirective: '工具最小权限约束：仅允许使用只读检索、只读确定性核算器、合规核查与已授权外部知识库检索工具，禁止直接执行写文件或终端破坏性命令',
  },
  'data-and-commerce-calc': {
    profileId: 'data-and-commerce-calc',
    label: '跨境核算与数据分析',
    allowedCategories: [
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
      'mcp',
    ],
    promptDirective: '工具最小权限约束：涉及毛利、头程、汇率与关税计算必须优先调用确定性核算算子，禁止心算金额；允许受控调用已授权外部知识库',
  },
  'workspace-authoring': {
    profileId: 'workspace-authoring',
    label: '内容撰写与文档生成',
    allowedCategories: [
      'read',
      'grep',
      'glob',
      'write',
      'edit',
      'web_fetch',
      'gross_margin_breakeven_roas',
      'first_leg_dimensional_freight',
      'listing_compliance_threshold',
      'tiered_1688_procurement_quote',
      'mcp',
    ],
    promptDirective: '工具最小权限约束：允许读取资料、检索已授权外部知识库、调用只读确定性核算器与生成/修订工作区文档，禁止执行系统级终端管理命令',
  },
  'full-engineering': {
    profileId: 'full-engineering',
    label: '全栈工程与自动化执行',
    allowedCategories: ['read', 'grep', 'glob', 'write', 'edit', 'bash', 'mcp'],
    promptDirective: '工具最小权限约束：允许受控代码读写与命令执行；外部连接器与高风险命令须经用户显式授权',
  },
  undeclared: {
    profileId: 'undeclared',
    label: '未声明工具范围',
    allowedCategories: [],
    promptDirective: '工具最小权限约束：该角色尚未声明工具范围，默认不授予任何工具权限；请先在角色或工作流声明中写明所需能力',
  },
}

/** Explicit manager declarations (`MGT-001`..`MGT-003` -> advisory read-only). */
export const MANAGER_TOOL_PROFILES: Readonly<Record<string, ExpertToolProfileId>> = Object.freeze({
  'MGT-001': 'read-only-advisory',
  'MGT-002': 'read-only-advisory',
  'MGT-003': 'read-only-advisory',
})

/** Eight canonical specialist groups matching `EXPERT_REGISTRY`. */
export const GROUP_TOOL_PROFILES: Readonly<Record<string, ExpertToolProfileId>> = Object.freeze({
  经营与组织: 'workspace-authoring',
  产品与创新: 'workspace-authoring',
  供应与履约: 'data-and-commerce-calc',
  渠道经营: 'data-and-commerce-calc',
  品牌与增长: 'workspace-authoring',
  服务与体验: 'workspace-authoring',
  财务与合规: 'read-only-advisory',
  数据与AI运行: 'full-engineering',
})

export function builtinGroupForExpertId(rawId: string): string | null {
  const upper = rawId.trim().toUpperCase()
  const match = /^AGT-(\d{3})$/u.exec(upper)
  if (match === null) return null
  const num = Number.parseInt(match[1]!, 10)
  if (num >= 1 && num <= 5) return '经营与组织'
  if (num >= 6 && num <= 13) return '产品与创新'
  if (num >= 14 && num <= 20) return '供应与履约'
  if (num >= 21 && num <= 28) return '渠道经营'
  if (num >= 29 && num <= 35) return '品牌与增长'
  if (num >= 36 && num <= 39) return '服务与体验'
  if (num >= 40 && num <= 44) return '财务与合规'
  if (num >= 45 && num <= 50) return '数据与AI运行'
  return null
}

const TOOL_CATEGORIES: Readonly<Record<string, string>> = Object.freeze({
  read: 'read',
  read_file: 'read',
  view_file: 'read',
  list_dir: 'read',
  grep: 'grep',
  grep_search: 'grep',
  glob: 'glob',
  find_by_name: 'glob',
  write: 'write',
  write_file: 'write',
  write_to_file: 'write',
  edit: 'edit',
  edit_file: 'edit',
  apply_patch: 'edit',
  replace_file_content: 'edit',
  multi_replace_file_content: 'edit',
  bash: 'bash',
  run_command: 'bash',
  shell: 'bash',
  exec: 'bash',
  terminal: 'bash',
  web_fetch: 'web_fetch',
  fetch_url: 'web_fetch',
  web_search: 'web_fetch',
  mcp: 'mcp',
  commerce_margin_calc: 'commerce_margin_calc',
  commerce_freight_calc: 'commerce_freight_calc',
  commerce_compliance_check: 'commerce_compliance_check',
  gross_margin_breakeven_roas: 'gross_margin_breakeven_roas',
  first_leg_dimensional_freight: 'first_leg_dimensional_freight',
  listing_compliance_threshold: 'listing_compliance_threshold',
  tiered_1688_procurement_quote: 'tiered_1688_procurement_quote',
})

export function toolCategoryOf(toolName: string): string | null {
  const clean = toolName.trim()
  if (clean.startsWith('mcp__')) return 'mcp'
  return TOOL_CATEGORIES[clean] ?? TOOL_CATEGORIES[clean.toLowerCase()] ?? null
}

export interface ExpertToolDeclaration {
  readonly expertId?: string
  readonly presetId?: string
  readonly group?: string
  readonly declaredCategories?: readonly string[]
}

export function resolveBuiltinSeatPolicy(rawId: string | undefined): ExpertToolPolicy {
  if (rawId === undefined || rawId.trim() === '') return EXPERT_TOOL_PROFILES.undeclared
  const normalized = rawId.trim().replace(/^sage-expert-/iu, '').toUpperCase()
  const manager = MANAGER_TOOL_PROFILES[normalized]
  if (manager !== undefined) return EXPERT_TOOL_PROFILES[manager]
  if (normalized.startsWith('MGT-')) return EXPERT_TOOL_PROFILES['read-only-advisory']
  const group = builtinGroupForExpertId(normalized)
  if (group === null) return EXPERT_TOOL_PROFILES.undeclared
  const groupProfile = GROUP_TOOL_PROFILES[group]
  return groupProfile === undefined ? EXPERT_TOOL_PROFILES.undeclared : EXPERT_TOOL_PROFILES[groupProfile]
}

export function resolveSeatRuntimeToolCategories(presetId: string | undefined): readonly string[] | undefined {
  if (presetId === undefined || presetId.trim() === '' || presetId.trim().toLowerCase() === 'standard') {
    return undefined
  }
  const policy = resolveBuiltinSeatPolicy(presetId)
  return policy.profileId === 'undeclared' ? undefined : policy.allowedCategories
}

export interface ApprovalRiskSummary {
  readonly riskLevel: 'high' | 'medium' | 'low'
  readonly badgeLabel: string
  readonly targetSummary: string
}

const HIGH_RISK_TOOL = /^(?:bash|sh|exec|terminal|rm|delete|drop|sudo)(?:\b|_)/iu
const WRITE_RISK_TOOL = /^(?:write|edit|apply_patch|create|mv|rename|chmod)(?:\b|_)/iu

export function summarizeApprovalRisk(toolName: string, reason: string | null): ApprovalRiskSummary {
  const cleanTool = toolName.trim()
  const snippet = reason === null ? '' : reason.replace(/\s+/gu, ' ').trim().slice(0, 140)
  if (cleanTool.startsWith('mcp__')) {
    const parts = cleanTool.split('__')
    const server = parts[1] ?? '外部服务'
    const action = parts.slice(2).join('__') || cleanTool
    const toolClass = classifyMcpToolClass(cleanTool)
    const riskLevel = toolClass === 'readonly' ? 'low' : toolClass === 'feedback' ? 'medium' : 'high'
    const badgeLabel = toolClass === 'readonly'
      ? `低风险 · 外部知识库只读检索（${server}）`
      : toolClass === 'feedback'
        ? `中风险 · 提交质量回执（${server}）`
        : `高风险 · 外部连接器写操作（${server}）`
    return {
      riskLevel,
      badgeLabel,
      targetSummary: snippet !== '' ? `动作 ${action} · ${snippet}` : `动作 ${action}`,
    }
  }
  if (HIGH_RISK_TOOL.test(cleanTool)) {
    return {
      riskLevel: 'high',
      badgeLabel: '高风险 · 本机命令执行',
      targetSummary: snippet !== '' ? `待执行详情：${snippet}` : `工具 ${cleanTool} 请求在工作区运行本机命令`,
    }
  }
  if (WRITE_RISK_TOOL.test(cleanTool)) {
    return {
      riskLevel: 'medium',
      badgeLabel: '中风险 · 修改工作区文件',
      targetSummary: snippet !== '' ? `变更目标：${snippet}` : `工具 ${cleanTool} 请求写入工作区文件`,
    }
  }
  return {
    riskLevel: 'low',
    badgeLabel: '低风险 · 受控读取或检索',
    targetSummary: snippet !== '' ? `访问范围：${snippet}` : `工具 ${cleanTool}`,
  }
}
