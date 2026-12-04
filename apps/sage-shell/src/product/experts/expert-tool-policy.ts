/**
 * A21 / MKB-07: Role-scoped minimal tool allowlist per expert preset & human-readable approval risk summary.
 *
 * Implements any2skill Ch4 R2 (least-privilege tool surface per agent role) and Ch1/Ch4
 * structured approval parameter & blast-radius summary so users never approve an opaque toolName.
 */
import { classifyMcpToolClass } from './mcp-tool-classifier.js'

export type ExpertToolProfileId =
  | 'read-only-advisory'
  | 'data-and-commerce-calc'
  | 'workspace-authoring'
  | 'full-engineering'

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
}

export function resolveExpertToolPolicy(expertIdOrPreset: string): ExpertToolPolicy {
  const norm = expertIdOrPreset.toUpperCase()
  if (norm.startsWith('MGT-') || /COMPLIANCE|LEGAL|AUDIT|RISK|税务|法务|合规|风控/iu.test(expertIdOrPreset)) {
    return PROFILES['read-only-advisory']
  }
  if (/FINANCE|MARGIN|SUPPLY|LOGISTICS|PRICING|ADS|DATA|财务|选品|物流|广告|数据|精算/iu.test(expertIdOrPreset)) {
    return PROFILES['data-and-commerce-calc']
  }
  if (/ENGINEER|DEV|CODE|AUTOMATION|研发|工程|技术/iu.test(expertIdOrPreset)) {
    return PROFILES['full-engineering']
  }
  return PROFILES['workspace-authoring']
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
