import { SAGE_DSH_PEER_VERSION } from '../base/dsh-peer-version.js'
import { resolveSageDisplayVersion } from '../product/shipped-version.js'
import type { Page } from '../product/app/desktop/desktop-home-content.js'
import type { SettingsPane } from '../product/app/desktop/settings/settings-view.js'
import type { HarnessScenarioWireOverrides } from './harness-scenario-presets.js'

export type M4ScenarioId =
  | 'm4-69-security'
  | 'm4-70-models'
  | 'm4-71-memory'
  | 'm4-72-shortcuts'
  | 'm4-73-diagnostics'
  | 'm4-74-profile'
  | 'm4-75-notifications'
  | 'm4-76-tools'
  | 'm4-77-enterprise-policy'
  | 'm4-78-about'
  | 'm4-79-enterprise-members'
  | 'm4-80-enterprise-quota'
  | 'm4-81-enterprise-offboarding'
  | 'm4-99-dark-profile'
  | 'm4-a06-memory-plan'
  | 'm4-a08-memory-receipt'

export const M4_SCENARIO_IDS: readonly M4ScenarioId[] = [
  'm4-69-security',
  'm4-70-models',
  'm4-71-memory',
  'm4-72-shortcuts',
  'm4-73-diagnostics',
  'm4-74-profile',
  'm4-75-notifications',
  'm4-76-tools',
  'm4-77-enterprise-policy',
  'm4-78-about',
  'm4-79-enterprise-members',
  'm4-80-enterprise-quota',
  'm4-81-enterprise-offboarding',
  'm4-99-dark-profile',
  'm4-a06-memory-plan',
  'm4-a08-memory-receipt',
]

export const M4_SCENARIO_DEFAULT_PAGE: Readonly<Record<M4ScenarioId, Page>> = {
  'm4-69-security': '账号与设置',
  'm4-70-models': '账号与设置',
  'm4-71-memory': '账号与设置',
  'm4-72-shortcuts': '账号与设置',
  'm4-73-diagnostics': '账号与设置',
  'm4-74-profile': '账号与设置',
  'm4-75-notifications': '账号与设置',
  'm4-76-tools': '账号与设置',
  'm4-77-enterprise-policy': '账号与设置',
  'm4-78-about': '账号与设置',
  'm4-79-enterprise-members': '账号与设置',
  'm4-80-enterprise-quota': '账号与设置',
  'm4-81-enterprise-offboarding': '账号与设置',
  'm4-99-dark-profile': '账号与设置',
  'm4-a06-memory-plan': '新任务',
  'm4-a08-memory-receipt': '新任务',
}

export const M4_SETTINGS_INITIAL_PANE: Readonly<Partial<Record<M4ScenarioId, SettingsPane>>> = {
  'm4-69-security': 'security',
  'm4-70-models': 'models',
  'm4-71-memory': 'memory',
  'm4-72-shortcuts': 'shortcuts',
  'm4-73-diagnostics': 'diagnostics',
  'm4-74-profile': 'profile',
  'm4-75-notifications': 'notifications',
  'm4-76-tools': 'tools',
  'm4-77-enterprise-policy': 'enterprise-policy',
  'm4-78-about': 'about',
  'm4-79-enterprise-members': 'enterprise-members',
  'm4-80-enterprise-quota': 'enterprise-quota',
  'm4-81-enterprise-offboarding': 'enterprise-offboarding',
  'm4-99-dark-profile': 'profile',
}

export const M4_SCENARIO_META: ReadonlyArray<{
  readonly id: M4ScenarioId
  readonly label: string
  readonly defaultPage: Page
  readonly summary: string
}> = [
  { id: 'm4-69-security', label: '51 · 69 权限安全与锁屏', defaultPage: '账号与设置', summary: '归属回执、生物识别降级提示与立即锁定工作台' },
  { id: 'm4-70-models', label: '52 · 70 模型与推理偏好', defaultPage: '账号与设置', summary: '三策略路由、三阶段模型与零留存锁定开关' },
  { id: 'm4-71-memory', label: '53 · 71 长期记忆管理', defaultPage: '账号与设置', summary: '跨任务记忆开关、新增提示、清单与底部快添' },
  { id: 'm4-72-shortcuts', label: '54 · 72 快捷键配置', defaultPage: '账号与设置', summary: '动态全局唤起录制、⌘2/⇧Tab 与 Enter/⌘Enter' },
  { id: 'm4-73-diagnostics', label: '55 · 73 帮助与诊断', defaultPage: '账号与设置', summary: '四项环境健康自检与脱敏诊断包导出' },
  { id: 'm4-74-profile', label: '56 · 74 个人资料与账户', defaultPage: '账号与设置', summary: '可增删市场/品类标签、计费主体摘要与 0600 封印' },
  { id: 'm4-75-notifications', label: '57 · 75 通知与勿扰', defaultPage: '账号与设置', summary: 'role=switch 矩阵开关、飞书同步与夜间勿扰时段' },
  { id: 'm4-76-tools', label: '58 · 76 工具目录', defaultPage: '账号与设置', summary: '系统内置与外部连接器分组及授权交集声明' },
  { id: 'm4-77-enterprise-policy', label: '59 · 77 企业策略与审计', defaultPage: '账号与设置', summary: '只读合规策略、90 天本地审计筛选与 CSV 导出' },
  { id: 'm4-78-about', label: '60 · 78 关于 Sage 与更新', defaultPage: '账号与设置', summary: '公证信息、Stable/Beta 通道与脱敏隐私说明' },
  { id: 'm4-79-enterprise-members', label: '61 · 79 企业成员与角色', defaultPage: '账号与设置', summary: '诚实云端治理边界与当前同步身份只读卡' },
  { id: 'm4-80-enterprise-quota', label: '62 · 80 企业额度分配', defaultPage: '账号与设置', summary: '企业共享池 4 KPI 与 3 组织域只读额度表' },
  { id: 'm4-81-enterprise-offboarding', label: '63 · 81 离职交接六步核对', defaultPage: '账号与设置', summary: '六步资产安全交接核对清单与官网入口' },
  { id: 'm4-99-dark-profile', label: '64 · 99 深色个人资料与用量', defaultPage: '账号与设置', summary: '深色模式 1440×900 个人资料与 0600 封印卡' },
  { id: 'm4-a06-memory-plan', label: '65 · A06 记忆沿用计划卡', defaultPage: '新任务', summary: '开工前记忆沿用单行条与本次不用开关' },
  { id: 'm4-a08-memory-receipt', label: '66 · A08 交付新记忆撤回条', defaultPage: '新任务', summary: '交付后新增长期记忆单行回执与撤回按钮' },
]

export const M4_STREAM_FRAMES: Readonly<Record<M4ScenarioId, readonly Record<string, unknown>[]>> = Object.fromEntries(
  M4_SCENARIO_IDS.map((id) => [id, [{ text: `已加载剧本 ${id}。` }]]),
) as unknown as Record<M4ScenarioId, readonly Record<string, unknown>[]>

const AT_1 = '2026-12-20T09:10:00.000Z'
const AT_2 = '2026-12-20T09:10:08.000Z'
const EMPTY_APPROVALS = { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null }

export const M4_ENTERPRISE_ACCOUNTS = {
  accounts: [
    {
      accountId: '11111111-1111-4111-8111-000000000001',
      kind: 'personal',
      displayName: '李琳 · 个人',
      planLabel: 'Pro+',
      role: 'owner',
      availableCredits: 4820,
      cycleQuotaCredits: 6000,
      status: 'active',
    },
    {
      accountId: '22222222-2222-4222-8222-000000000002',
      kind: 'enterprise',
      displayName: '众妙之门 · 企业',
      planLabel: 'Teams',
      role: 'admin',
      availableCredits: 6820,
      cycleQuotaCredits: 8000,
      status: 'active',
    },
  ],
  activeBillingAccountId: '22222222-2222-4222-8222-000000000002',
  initialAccountConfirmed: true,
  needsInitialSelection: false,
  accountState: 'ready',
} as const

export const M4_DIAGNOSTICS_FIXTURE = {
  appVersion: resolveSageDisplayVersion(),
  build: {
    distribution: 'release',
    trialBuild: false,
    signingMode: 'developer-id',
    notarized: true,
  },
  dataRoot: '~/Library/Application Support/Sage/data-root',
  harnessVersion: SAGE_DSH_PEER_VERSION,
  protocolVersion: '2.0',
  profileGeneration: 'gen-20261220-01',
  manifestSha256Short: '9f8e7d6c5b4a',
  manifestVerified: true,
  biometricSupported: false,
  rootSealSummary: {
    state: 'sealed',
    modeLabel: '0600 已封印',
    keychainStatus: '已绑定本机系统钥匙串',
    displayRootPath: '~/Library/Application Support/Sage/data-root',
    manifestSha256Short: '9f8e7d6c5b4a',
    lastVerifiedAt: AT_1,
  },
  orgPolicySummary: {
    state: 'loaded',
    organizationId: 'org-zmzm-eu',
    policyVersion: 'v2026.12',
    grantsCount: 14,
    zeroRetentionLocked: true,
  },
  c07AuditRows: [
    { at: AT_1, toolName: 'profit_margin_calc', matterRef: 'm-de-fba-01', effect: 'read_only', decision: 'allow', reason: '组织与工作区只读策略匹配（~/Library/Application Support/Sage/data-root）' },
    { at: AT_2, toolName: 'connector_listing_publish', matterRef: 'm-us-ads-02', effect: 'destructive', decision: 'ask', reason: '外部写操作需人工审批确认' },
  ],
} as const

export const M4_TOOLS_CATALOG_FIXTURE = {
  state: 'read',
  grantsState: 'read',
  entries: [
    { name: 'profit_margin_calc', source: 'shared', description: '四大跨境确定性毛利与回本 ROAS 核算器', parameterNames: ['price', 'cogs'], requiredParameters: ['price'], connectorId: null, connectorGrants: null },
    { name: 'workspace_file_read', source: 'shared', description: '读取已绑定工作区内的文档与表格文件', parameterNames: ['relPath'], requiredParameters: ['relPath'], connectorId: null, connectorGrants: null },
    { name: 'web_search', source: 'shared', description: '检索公开网页与站点规则说明', parameterNames: ['query'], requiredParameters: ['query'], connectorId: null, connectorGrants: null },
    { name: 'knowledge_base_query', source: 'shared', description: '按授权交集检索本机与组织知识库条款', parameterNames: ['query', 'scope'], requiredParameters: ['query'], connectorId: null, connectorGrants: null },
    { name: 'store_listing_sync', source: 'mcp', description: '批量同步 Amazon 站点 Listing 标题与五点字段', parameterNames: ['asin', 'locale'], requiredParameters: ['asin'], connectorId: 'amazon-sp', connectorGrants: 0 },
    { name: 'store_price_update', source: 'mcp', description: '更新 Amazon 站点商品售价与限时折扣（需人工审批）', parameterNames: ['sku', 'price'], requiredParameters: ['sku', 'price'], connectorId: 'amazon-sp', connectorGrants: 0 },
    { name: 'store_order_metrics', source: 'mcp', description: '读取 Amazon 店铺近 30 天订单量与退货汇总指标', parameterNames: ['marketplace', 'days'], requiredParameters: ['marketplace'], connectorId: 'amazon-sp', connectorGrants: 1 },
  ],
} as const

export function buildM4ScenarioWireState(scenarioId: M4ScenarioId): HarnessScenarioWireOverrides {
  if (scenarioId === 'm4-a06-memory-plan') {
    return {
      execution: 'idle',
      lastTurnEnd: 'completed',
      streamBroken: false,
      transcript: [
        { role: 'user', text: '帮我规划德国站新款吸奶器 listing 改版与合规检查步骤。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-m4-a06-u1' },
        { role: 'assistant', text: '已结合你的长期业务偏好生成三步执行计划，请确认后推进。', source: 'history', at: AT_2, attachments: [] },
      ],
      turns: [],
      toolResults: { state: 'read', results: [] },
      sessionApprovals: EMPTY_APPROVALS,
      suggestions: ['签收并开始第 1 步'],
      plans: {
        state: 'read',
        lastStepRun: null,
        plans: [{
          planId: 'plan-m4-a06',
          title: '德国站 Listing 改版与合规核验',
          state: 'draft',
          steps: [
            { stepNo: 1, title: '核对欧盟 CE / WEEE 标识与风险词清单', readiness: 'ready', readinessNote: '规则库就绪' },
            { stepNo: 2, title: '生成德语五点卖点与毛利测算表', readiness: 'ready', readinessNote: '核算器就绪' },
            { stepNo: 3, title: '由律衡完成出稿前合规复核', readiness: 'ready', readinessNote: '待人工签收' },
          ],
        }],
      },
      artifacts: { state: 'read', cards: [], preview: { state: 'idle' } },
      acceptance: { state: 'read', status: 'pending', records: [] },
    }
  }

  if (scenarioId === 'm4-a08-memory-receipt') {
    return {
      execution: 'idle',
      lastTurnEnd: 'completed',
      streamBroken: false,
      transcript: [
        { role: 'user', text: '导出本次北美站吸奶器利润测算报告。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-m4-a08-u1' },
        { role: 'assistant', text: '交付报告已生成，并按欧元/美元对照口径完成毛利与回本 ROAS 核对。', source: 'history', at: AT_2, attachments: [] },
      ],
      turns: [],
      toolResults: { state: 'read', results: [] },
      sessionApprovals: EMPTY_APPROVALS,
      suggestions: ['保存为复盘模板'],
      plans: { state: 'read', lastStepRun: null, plans: [] },
      artifacts: {
        state: 'read',
        cards: [{
          artifactId: 'art-m4-a08-1',
          name: '北美站利润测算交付报告.md',
          kind: 'markdown',
          path: 'deliverables/profit-report.md',
          sizeBytes: 4280,
          updatedAt: AT_2,
          mimeType: 'text/markdown',
          sourceRef: 'turn:1',
        }],
        preview: { state: 'idle' },
      },
      acceptance: { state: 'read', status: 'pending', records: [] },
    }
  }

  return {
    execution: 'idle',
    lastTurnEnd: 'completed',
    streamBroken: false,
    transcript: [],
    turns: [],
    toolResults: { state: 'read', results: [] },
    sessionApprovals: EMPTY_APPROVALS,
    suggestions: [],
    plans: { state: 'read', lastStepRun: null, plans: [] },
    artifacts: { state: 'read', cards: [], preview: { state: 'idle' } },
    acceptance: { state: 'read', status: 'pending', records: [] },
  }
}
