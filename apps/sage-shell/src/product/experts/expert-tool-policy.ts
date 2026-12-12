/**
 * A21 / MKB-07 + T-W4-05 (WP11.7): role-scoped tool surface from **explicit declarations**.
 *
 * The old implementation matched words in an expert title (`FINANCE`, `合规`, …). A renamed
 * title silently changed a permission, and a custom expert could borrow any profile by naming
 * itself well. This file no longer guesses:
 *   - a built-in expert is resolved through the shipped registry's `group` and an explicit
 *     group → profile table; a manager id has its own explicit table;
 *   - a custom expert carries the categories it declared (`tools` mapped through a fixed table);
 *   - anything undeclared receives the `undeclared` profile with **zero** allowed categories.
 *
 * `summarizeApprovalRisk` stays a display aid; the real decision lives in
 * `domain/tool-authorization.ts` and writes the C07 ledger.
 */
import { classifyMcpToolClass } from '../../base/mcp-tool-classifier.js'
import { EXPERT_PRESET_BUNDLES } from './expert-skill-bundles.js'
import { EXPERT_REGISTRY } from '../expert-registry.generated.js'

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

const PROFILES: Readonly<Record<ExpertToolProfileId, ExpertToolPolicy>> = {
  'read-only-advisory': {
    profileId: 'read-only-advisory',
    label: '只读顾问与合规审查',
    allowedCategories: ['read', 'grep', 'glob', 'web_fetch', 'commerce_compliance_check', 'mcp'],
    promptDirective: '工具最小权限约束：仅允许使用只读检索、合规核查与已授权外部知识库检索工具，禁止直接执行写文件或终端破坏性命令',
  },
  'data-and-commerce-calc': {
    profileId: 'data-and-commerce-calc',
    label: '跨境核算与数据分析',
    allowedCategories: ['read', 'grep', 'glob', 'commerce_margin_calc', 'commerce_freight_calc', 'commerce_compliance_check', 'mcp'],
    promptDirective: '工具最小权限约束：涉及毛利、头程、汇率与关税计算必须优先调用确定性核算算子，禁止心算金额；允许受控调用已授权外部知识库',
  },
  'workspace-authoring': {
    profileId: 'workspace-authoring',
    label: '内容撰写与文档生成',
    allowedCategories: ['read', 'grep', 'glob', 'write', 'edit', 'web_fetch', 'mcp'],
    promptDirective: '工具最小权限约束：允许读取资料、检索已授权外部知识库与生成/修订工作区文档，禁止执行系统级终端管理命令',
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

/** Explicit manager declarations; the registry carries `group: null` for managers. */
const MANAGER_PROFILES: Readonly<Record<string, ExpertToolProfileId>> = Object.freeze({
  'MGT-001': 'read-only-advisory',
  'MGT-002': 'read-only-advisory',
  'MGT-003': 'read-only-advisory',
})

/** The registry has exactly these eight groups (`domain/evo-registry.ts` owns the list). */
const GROUP_PROFILES: Readonly<Record<string, ExpertToolProfileId>> = Object.freeze({
  经营与组织: 'workspace-authoring',
  产品与创新: 'workspace-authoring',
  供应与履约: 'data-and-commerce-calc',
  渠道经营: 'data-and-commerce-calc',
  品牌与增长: 'workspace-authoring',
  服务与体验: 'workspace-authoring',
  财务与合规: 'read-only-advisory',
  数据与AI运行: 'full-engineering',
})

/** Tool name → declared category. Unknown names map to null and are dropped. */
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
  mcp: 'mcp',
})

export function toolCategoryOf(toolName: string): string | null {
  return TOOL_CATEGORIES[toolName.trim()] ?? null
}

export interface ExpertToolDeclaration {
  readonly expertId?: string
  readonly presetId?: string
  readonly group?: string
  /** Categories the custom expert itself declared. Wins over registry resolution. */
  readonly declaredCategories?: readonly string[]
}

const presetToExpertId = (): ReadonlyMap<string, string> => new Map(
  Object.entries(EXPERT_PRESET_BUNDLES).map(([expertId, bundle]) => [bundle.presetId.toLowerCase(), expertId]),
)

function profileOf(id: string | undefined): ExpertToolPolicy {
  if (id === undefined || id === '') return PROFILES.undeclared
  const manager = MANAGER_PROFILES[id]
  if (manager !== undefined) return PROFILES[manager]
  // `MGT-` is the reserved manager namespace (custom experts are `USR-`); manager seats are
  // advisory by declaration, so a future compliance seat keeps the same tier without a rename.
  if (id.startsWith('MGT-')) return PROFILES['read-only-advisory']
  const expert = EXPERT_REGISTRY.experts.find((entry) => entry.id === id)
  if (expert === undefined) return PROFILES.undeclared
  const groupProfile = expert.group === null ? undefined : GROUP_PROFILES[expert.group]
  return groupProfile === undefined ? PROFILES.undeclared : PROFILES[groupProfile]
}

/**
 * Accepts the legacy string form for call sites that still pass `"AGT-049 岗位名"`; only the
 * first token is read as an exact id. No word matching, no substring search.
 */
export function resolveExpertToolPolicy(input: string | ExpertToolDeclaration): ExpertToolPolicy {
  if (typeof input === 'string') {
    const id = input.trim().split(/\s+/u)[0] ?? ''
    return profileOf(id)
  }
  if (input.declaredCategories !== undefined) {
    const allowed = [...new Set(input.declaredCategories.filter((category) => category !== ''))]
    return {
      profileId: allowed.length === 0 ? 'undeclared' : 'workspace-authoring',
      label: allowed.length === 0 ? PROFILES.undeclared.label : '按角色显式声明',
      allowedCategories: allowed,
      promptDirective: allowed.length === 0
        ? PROFILES.undeclared.promptDirective
        : `工具最小权限约束：仅允许角色声明的 ${allowed.join(' / ')} 类工具；未声明的能力默认不可用`,
    }
  }
  if (input.group !== undefined) {
    const profile = GROUP_PROFILES[input.group]
    return profile === undefined ? PROFILES.undeclared : PROFILES[profile]
  }
  if (input.expertId !== undefined) return profileOf(input.expertId)
  if (input.presetId !== undefined) {
    const expertId = presetToExpertId().get(input.presetId.toLowerCase())
    return profileOf(expertId)
  }
  return PROFILES.undeclared
}

export interface ApprovalRiskSummary {
  readonly riskLevel: 'high' | 'medium' | 'low'
  readonly badgeLabel: string
  readonly targetSummary: string
}

const HIGH_RISK_TOOL = /^(?:bash|sh|exec|terminal|rm|delete|drop|sudo)(?:\b|_)/iu
const WRITE_RISK_TOOL = /^(?:write|edit|apply_patch|create|mv|rename|chmod)(?:\b|_)/iu

/** Classify a pending tool approval into a clear blast-radius tier and sanitized target preview. */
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
