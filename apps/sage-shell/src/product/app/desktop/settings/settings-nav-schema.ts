/**
 * SUI-04 (ADR-0589): Seller-semantic 3+1 settings navigation schema covering all 15
 * SettingsPane keys cleanly while avoiding duplicate exported type names with settings-view.tsx.
 */

export type SettingsNavGroupId = '个人与外观' | '能力与安全' | '系统与支持' | '企业管理'

export type SettingsNavPaneId =
  | 'profile'
  | 'appearance'
  | 'shortcuts'
  | 'notifications'
  | 'models'
  | 'memory'
  | 'extensions'
  | 'tools'
  | 'security'
  | 'diagnostics'
  | 'about'
  | 'enterprise-members'
  | 'enterprise-quota'
  | 'enterprise-policy'
  | 'enterprise-offboarding'

export interface SettingsNavPaneSpec {
  readonly pane: SettingsNavPaneId
  readonly label: string
  readonly group: SettingsNavGroupId
}

export const SETTINGS_NAV_GROUPS: readonly SettingsNavGroupId[] = [
  '个人与外观',
  '能力与安全',
  '系统与支持',
  '企业管理',
]

export const SETTINGS_FOLDED_GROUPS: ReadonlySet<SettingsNavGroupId> = new Set(['企业管理'])

export const SETTINGS_PANES: readonly SettingsNavPaneSpec[] = [
  { pane: 'profile', label: '个人资料', group: '个人与外观' },
  { pane: 'appearance', label: '外观与显示', group: '个人与外观' },
  { pane: 'shortcuts', label: '快捷键', group: '个人与外观' },
  { pane: 'notifications', label: '通知', group: '个人与外观' },
  { pane: 'models', label: '模型', group: '能力与安全' },
  { pane: 'memory', label: '记忆', group: '能力与安全' },
  { pane: 'extensions', label: '扩展管理', group: '能力与安全' },
  { pane: 'tools', label: '工具目录', group: '能力与安全' },
  { pane: 'security', label: '安全', group: '能力与安全' },
  { pane: 'diagnostics', label: '帮助与诊断', group: '系统与支持' },
  { pane: 'about', label: '关于 Sage', group: '系统与支持' },
  { pane: 'enterprise-members', label: '成员与部门', group: '企业管理' },
  { pane: 'enterprise-quota', label: '企业额度', group: '企业管理' },
  { pane: 'enterprise-policy', label: '策略与审计', group: '企业管理' },
  { pane: 'enterprise-offboarding', label: '办理离职', group: '企业管理' },
]

export const SETTINGS_PANE_KEYWORDS: Readonly<Record<SettingsNavPaneId, string>> = {
  profile: '个人资料 账号 登录 经营范围 市场 类目 profile account',
  appearance: '主题 深色 浅色 密度 紧凑 字体 宽度 语言 外观 显示 theme appearance font',
  shortcuts: '快捷键 发送 enter 键盘 热键 shortcut',
  notifications: '通知 提醒 推送 邮件 勿扰 角标 弹窗 notification',
  models: 'api key 中转站 magpie deepseek 路由 endpoint 模型 提供商 model route',
  memory: '记忆 自动记住 提炼 关于我 经验教训 忘掉 检索 memory',
  extensions: '扩展 插件 连接器 mcp 技能 服务 extension plugin connector',
  tools: '工具 工具目录 参数 mcp 审批 授权 模型没调用 catalog tool',
  security: '权限 策略 审计 账本 沙箱 文件夹 浏览器 安全 security',
  diagnostics: '诊断 帮助 崩溃 转储 日志 导出 报错 diagnostics log support',
  about: '关于 版本 构建 签名 数据目录 数据位置 about version',
  'enterprise-members': '企业 成员 部门 组织 团队 账号 enterprise member',
  'enterprise-quota': '企业 额度 配额 预算 enterprise quota',
  'enterprise-policy': '企业 策略 审计 规则 合规 enterprise policy audit',
  'enterprise-offboarding': '企业 办理离职 移交 停用 交接 enterprise offboarding',
}

export type SettingsV2NavItemId =
  | 'profile'
  | 'usage'
  | 'appearance'
  | 'notifications'
  | 'memory'
  | 'shortcuts'
  | 'models'
  | 'tools'
  | 'security'
  | 'enterprise'
  | 'diagnostics'
  | 'about'

export interface SettingsV2NavItemSpec {
  readonly id: SettingsV2NavItemId
  readonly label: string
  readonly group: '个人与外观' | '能力与安全' | '系统与支持'
  readonly keywords: string
}

/** Wave M2 (ADR-0693 / Stitch 68): strictly 12 visible settings nav items in V2 order.
 *  Legacy `SETTINGS_PANES` (15 keys) stays intact above for deep-link and unit-test compatibility. */
export const SETTINGS_V2_VISIBLE_NAV: readonly SettingsV2NavItemSpec[] = [
  { id: 'profile', label: '个人资料', group: '个人与外观', keywords: '个人资料 账号 登录 profile account' },
  { id: 'usage', label: '用量与账单', group: '个人与外观', keywords: '用量 账单 额度 加购 credits usage billing' },
  { id: 'appearance', label: '外观与语言', group: '个人与外观', keywords: '主题 深色 浅色 密度 字体 语言 外观 appearance language theme' },
  { id: 'notifications', label: '通知', group: '个人与外观', keywords: '通知 提醒 推送 勿扰 notification' },
  { id: 'memory', label: '记忆', group: '能力与安全', keywords: '记忆 提炼 忘掉 memory' },
  { id: 'shortcuts', label: '快捷键', group: '能力与安全', keywords: '快捷键 发送 键盘 热键 shortcut' },
  { id: 'models', label: '模型', group: '能力与安全', keywords: 'api key deepseek 路由 endpoint 模型 model route' },
  { id: 'tools', label: '工具目录', group: '能力与安全', keywords: '工具 工具目录 参数 授权 catalog tool' },
  { id: 'security', label: '安全', group: '能力与安全', keywords: '权限 策略 审计 沙箱 安全 security' },
  { id: 'enterprise', label: '企业管理', group: '系统与支持', keywords: '企业 成员 角色 额度 策略 审计 离职交接 enterprise admin' },
  { id: 'diagnostics', label: '帮助与诊断', group: '系统与支持', keywords: '诊断 帮助 崩溃 日志 导出 diagnostics log' },
  { id: 'about', label: '关于 Sage', group: '系统与支持', keywords: '关于 版本 更新 数据目录 about version' },
]

export type EnterpriseTabId = 'policy' | 'members' | 'quota' | 'offboarding'

export function resolveV2NavId(pane: SettingsNavPaneId | SettingsV2NavItemId): SettingsV2NavItemId {
  if (pane === 'extensions') return 'tools'
  if (pane === 'enterprise-members' || pane === 'enterprise-quota' || pane === 'enterprise-policy' || pane === 'enterprise-offboarding') {
    return 'enterprise'
  }
  return pane
}

export function resolveEnterpriseTab(pane: SettingsNavPaneId | SettingsV2NavItemId): EnterpriseTabId {
  switch (pane) {
    case 'enterprise-members': return 'members'
    case 'enterprise-quota': return 'quota'
    case 'enterprise-offboarding': return 'offboarding'
    default: return 'policy'
  }
}

export function filterSettingsV2Nav(query: string): readonly SettingsV2NavItemSpec[] {
  const normalized = query.trim().toLowerCase()
  if (normalized === '') return SETTINGS_V2_VISIBLE_NAV
  return SETTINGS_V2_VISIBLE_NAV.filter((entry) => (
    entry.label.toLowerCase().includes(normalized)
    || entry.keywords.toLowerCase().includes(normalized)
  ))
}

export function filterSettingsPanes(query: string): readonly SettingsNavPaneSpec[] {
  const normalized = query.trim().toLowerCase()
  if (normalized === '') return SETTINGS_PANES
  return SETTINGS_PANES.filter((entry) => (
    entry.label.toLowerCase().includes(normalized)
    || SETTINGS_PANE_KEYWORDS[entry.pane].toLowerCase().includes(normalized)
  ))
}
