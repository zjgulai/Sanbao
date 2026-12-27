import type { Page } from '../product/app/desktop/desktop-home-content.js'
import type { HarnessScenarioWireOverrides } from './harness-scenario-presets.js'

export type M61ScenarioId =
  | 'm61-01-login'
  | 'm61-02-onboarding'
  | 'm61-83-state-panel-matrix'
  | 'm61-03-home-new-task'
  | 'm61-04-home-templates'
  | 'm61-a04b-slash-and-advanced'
  | 'm61-26-global-search'
  | 'm61-82-confirm-and-toast'
  | 'm61-a05-quote-pending'
  | 'm61-a05b-quote-low-balance'
  | 'm61-14-quota-exhausted'
  | 'm61-a06b-workflow-intake'
  | 'm61-a07-session-running'
  | 'm61-a07b-session-cancelled'
  | 'm61-a09-appeal-modal'
  | 'm61-a10b-appealing'
  | 'm61-98-dark-session'
  | 'm61-98-s5-dark-intake-1024'
  | 'm61-101-narrow-1024-session'
  | 'm61-104-narrow-800-session'
  | 'm61-a01-workflows-home'
  | 'm61-a01b-workflows-market'
  | 'm61-a01c-wf-drawer-live'
  | 'm61-a02-wf-drawer-audit'
  | 'm61-a02b-wf-drawer-expanded'
  | 'm61-a02c-wf-drawer-copied'
  | 'm61-a03-wf-drawer-storyboard'
  | 'm61-a04-wf-drawer-1024'
  | 'm61-98-e1-dark-wf-drawer'
  | 'm61-15-in-progress'
  | 'm61-15b-all-tasks'
  | 'm61-a22-workflow-tasks'
  | 'm61-16-workspaces-home'
  | 'm61-16b-workspace-detail'
  | 'm61-61-notifications'
  | 'm61-27-experts-directory'
  | 'm61-28-expert-teams'
  | 'm61-32-new-expert-wizard'
  | 'm61-39-kb-home'
  | 'm61-56-automation-save-modal'
  | 'm61-57-automation-rules'
  | 'm61-58-automation-history'
  | 'm61-a14-ext-plugins'
  | 'm61-a15-ext-skills'
  | 'm61-a16-ext-plugin-drawer'
  | 'm61-a17-ext-connectors'
  | 'm61-a18-ext-connector-drawer'
  | 'm61-a18b-ext-connector-config'
  | 'm61-a20-ext-market-plugins'
  | 'm61-a21-ext-market-drawer'
  | 'm61-45-ext-skill-drawer'
  | 'm61-98-e2-dark-plugin-drawer'
  | 'm61-98-e3-dark-connector-drawer'
  | 'm61-98-e4-dark-skill-drawer'
  | 'm61-68-settings-appearance'
  | 'm61-t01-theme-sage'
  | 'm61-t02-theme-sharp-electric'
  | 'm61-t03-theme-comfortable'
  | 'm61-t04-theme-minimal'
  | 'm61-t05-scale-xlarge'
  | 'm61-t06-theme-sage-dark'
  | 'm61-t07-theme-sharp-electric-dark'
  | 'm61-t08-theme-comfortable-dark'
  | 'm61-t09-theme-minimal-dark'

const M61_DEFS: ReadonlyArray<readonly [M61ScenarioId, string, Page, string]> = [
  ['m61-01-login', 'M61 · 01 登录页（无侧栏）', '新任务', '独立居中 420px/14px 登录卡片'],
  ['m61-02-onboarding', 'M61 · 02 首次引导（业务范围）', '新任务', '无侧栏 680px/14px 引导卡片与经营范围标签'],
  ['m61-83-state-panel-matrix', 'M61 · 83 四类通用异常态', '新任务', '无侧栏 2×2 四态 StatePanel 矩阵'],
  ['m61-03-home-new-task', 'M61 · 03 新建任务首页', '新任务', '新建任务空会话引导与快捷模板入口'],
  ['m61-04-home-templates', 'M61 · 04 新任务模板库弹窗', '新任务', '自动打开任务模板库弹窗'],
  ['m61-a04b-slash-and-advanced', 'M61 · A04b 斜杠命令与高阶浮层', '新任务', '输入框斜杠候选项与高级参数浮层同时展开'],
  ['m61-26-global-search', 'M61 · 26 全局搜索弹窗', '新任务', '⌘K 全局搜索弹窗 680px/14px'],
  ['m61-82-confirm-and-toast', 'M61 · 82 确认弹窗与撤销提示条', '新任务', '460px/14px 确认弹窗与右下浮动撤销条'],
  ['m61-a05-quote-pending', 'M61 · A05 会话报价卡（待确认）', '新任务', '余额充足态标准工作流报价确认卡'],
  ['m61-a05b-quote-low-balance', 'M61 · A05b 会话报价卡（个人低余额）', '新任务', '个人可用额度不足提示与充值引导'],
  ['m61-14-quota-exhausted', 'M61 · 14 本月额度已用完', '用量与账单', '用量与账单页零可用额度状态'],
  ['m61-a06b-workflow-intake', 'M61 · A06b 会话工作流上传与补充输入', '新任务', '会话内结构化资料补充与图片上传卡片'],
  ['m61-a07-session-running', 'M61 · A07 会话运行中', '新任务', '进行中分项处理进度条与取消运行按钮'],
  ['m61-a07b-session-cancelled', 'M61 · A07b 会话运行中取消后', '新任务', '运行中断后的已交付与未完成摘要卡'],
  ['m61-a09-appeal-modal', 'M61 · A09 会话申诉弹窗', '新任务', '自动展开 460px/14px 交付申诉弹窗'],
  ['m61-a10b-appealing', 'M61 · A10b 会话申诉中', '新任务', '交付验收卡片申诉受理进度条'],
  ['m61-98-dark-session', 'M61 · 98 深色模式任务详情', '新任务', '深色外观会话详情视图'],
  ['m61-98-s5-dark-intake-1024', 'M61 · 98-S5 深色上传补充（1024）', '新任务', '深色 1024×900 会话内上传与补充输入'],
  ['m61-101-narrow-1024-session', 'M61 · 101 窄窗口 1024 任务详情', '新任务', '1024×900 断点会话详情视图'],
  ['m61-104-narrow-800-session', 'M61 · 104 极窄窗口 800 任务详情', '新任务', '800×900 折叠侧栏会话详情视图'],
  ['m61-a01-workflows-home', 'M61 · A01 工作流目录', '工作流', '工作流总览列表与场景筛选'],
  ['m61-a01b-workflows-market', 'M61 · A01b 工作流市场页签', '扩展', '切换至市场页签查看官方扩展与工作流入口'],
  ['m61-a01c-wf-drawer-live', 'M61 · A01c 市场工作流详情抽屉', '工作流', '400×900 直角抽屉（可试跑工作流）'],
  ['m61-a02-wf-drawer-audit', 'M61 · A02 内容合规预审抽屉', '工作流', '400×900 直角抽屉（商品内容合规预审）'],
  ['m61-a02b-wf-drawer-expanded', 'M61 · A02b 详情抽屉（展开全部）', '工作流', '1024×900 展开全部规则区块详情抽屉'],
  ['m61-a02c-wf-drawer-copied', 'M61 · A02c 抽屉接入提示（已复制）', '工作流', '自动点击接入其他 AI 工具展示已复制态'],
  ['m61-a03-wf-drawer-storyboard', 'M61 · A03 筹备中工作流抽屉', '工作流', '400×900 商品视觉分镜筹备中禁用态'],
  ['m61-a04-wf-drawer-1024', 'M61 · A04 详情抽屉浮层（1024）', '工作流', '1024×900 窄屏 400px 浮层抽屉'],
  ['m61-98-e1-dark-wf-drawer', 'M61 · 98-E1 深色工作流抽屉', '工作流', '深色 400×900 展开全部区块详情抽屉'],
  ['m61-15-in-progress', 'M61 · 15 进行中总览', '进行中', '进行中任务分区卡片列表'],
  ['m61-15b-all-tasks', 'M61 · 15b 全部任务列表', '全部任务', '全部任务视图且侧栏高亮全部任务'],
  ['m61-a22-workflow-tasks', 'M61 · A22/A22b 工作流任务与交付状态', '进行中', '进行中工作流实例与待验收状态混合视图'],
  ['m61-16-workspaces-home', 'M61 · 16 工作区总览', '工作区', '工作区卡片总览列表'],
  ['m61-16b-workspace-detail', 'M61 · 16b 工作区详情与规则编辑', '工作区', '进入工作区详情页规则与概况面板'],
  ['m61-61-notifications', 'M61 · 61 通知中心', '通知中心', '未读与历史通知列表视图'],
  ['m61-27-experts-directory', 'M61 · 27 专家目录', '专家', '数字专家目录网格'],
  ['m61-28-expert-teams', 'M61 · 28 专家团队', '专家', '自动切换至专家团队管理视图'],
  ['m61-32-new-expert-wizard', 'M61 · 32 新建专家向导（第 1 步）', '专家', '自动进入新建专家向导第 1 步'],
  ['m61-39-kb-home', 'M61 · 39 知识中心', '知识中心', '六层归属本地与外部知识库首页'],
  ['m61-56-automation-save-modal', 'M61 · 56 成果沉淀为自动化弹窗', '成果', '自动打开 580px/14px 沉淀自动化弹窗'],
  ['m61-57-automation-rules', 'M61 · 57 自动化规则列表', '自动化', '自动化规则页签与运行概览'],
  ['m61-58-automation-history', 'M61 · 58 自动化运行历史', '自动化', '自动切换至运行记录页签'],
  ['m61-a14-ext-plugins', 'M61 · A14 扩展管理 › 扩展包', '扩展', '已安装扩展包列表（无接入计划抽屉）'],
  ['m61-a15-ext-skills', 'M61 · A15 扩展管理 › 技能', '扩展', '自动切换至预置技能分类视图'],
  ['m61-a16-ext-plugin-drawer', 'M61 · A16 扩展包详情抽屉（已安装）', '扩展', '400×900 已安装扩展包直角详情抽屉'],
  ['m61-a17-ext-connectors', 'M61 · A17 扩展管理 › 连接器', '扩展', '自动切换至连接器分类视图'],
  ['m61-a18-ext-connector-drawer', 'M61 · A18 连接器详情抽屉', '扩展', '400×900 连接器详情直角抽屉'],
  ['m61-a18b-ext-connector-config', 'M61 · A18b 连接配置与分步反馈', '扩展', '自动打开连接器编辑表单与分步反馈'],
  ['m61-a20-ext-market-plugins', 'M61 · A20 市场 › 5 官方扩展包', '扩展', '市场页签展示 5 项官方扩展包'],
  ['m61-a21-ext-market-drawer', 'M61 · A21 市场扩展包抽屉（未安装）', '扩展', '400×900 未安装官方扩展包直角抽屉'],
  ['m61-45-ext-skill-drawer', 'M61 · 45 技能详情抽屉', '扩展', '400×900 预置技能详情直角抽屉'],
  ['m61-98-e2-dark-plugin-drawer', 'M61 · 98-E2 深色扩展包抽屉', '扩展', '深色 400×900 已安装扩展包抽屉'],
  ['m61-98-e3-dark-connector-drawer', 'M61 · 98-E3 深色连接器抽屉', '扩展', '深色 400×900 连接器详情抽屉'],
  ['m61-98-e4-dark-skill-drawer', 'M61 · 98-E4 深色技能抽屉', '扩展', '深色 400×900 技能详情抽屉'],
  ['m61-68-settings-appearance', 'M61 · 68 设置与外观', '账号与设置', '设置双栏外观与语言默认页'],
  ['m61-t01-theme-sage', 'M61 · T01 主题对照 › 标准稳重', '新任务', 'sage 浅色 14px 圆角对照'],
  ['m61-t02-theme-sharp-electric', 'M61 · T02 主题对照 › 新锐电光', '新任务', 'sharp-electric 浅色 18px 圆角对照'],
  ['m61-t03-theme-comfortable', 'M61 · T03 主题对照 › 舒适易读', '新任务', 'comfortable-legible 浅色 12px 圆角对照'],
  ['m61-t04-theme-minimal', 'M61 · T04 主题对照 › 极简专注', '新任务', 'minimal-focus 浅色 7px 圆角对照'],
  ['m61-t05-scale-xlarge', 'M61 · T05 动态字号 › 超大号', '新任务', 'x-large 缩放与 >=36px 按钮高度对照'],
  ['m61-t06-theme-sage-dark', 'M61 · T06 深色 › 标准稳重', '新任务', 'sage 深色 14px 圆角对照'],
  ['m61-t07-theme-sharp-electric-dark', 'M61 · T07 深色 › 新锐电光', '新任务', 'sharp-electric 深色 18px 圆角对照'],
  ['m61-t08-theme-comfortable-dark', 'M61 · T08 深色 › 舒适易读', '新任务', 'comfortable-legible 深色 12px 圆角对照'],
  ['m61-t09-theme-minimal-dark', 'M61 · T09 深色 › 极简专注', '新任务', 'minimal-focus 深色 7px 圆角对照'],
]

export const M61_SCENARIO_IDS: readonly M61ScenarioId[] = M61_DEFS.map((row) => row[0])

export const M61_SCENARIO_DEFAULT_PAGE: Readonly<Record<M61ScenarioId, Page>> = Object.fromEntries(
  M61_DEFS.map(([id, , page]) => [id, page]),
) as Record<M61ScenarioId, Page>

export const M61_SCENARIO_META: ReadonlyArray<{
  readonly id: M61ScenarioId
  readonly label: string
  readonly defaultPage: Page
  readonly summary: string
}> = M61_DEFS.map(([id, label, defaultPage, summary]) => ({ id, label, defaultPage, summary }))

export const M61_STREAM_FRAMES: Readonly<Record<M61ScenarioId, readonly Record<string, unknown>[]>> = Object.fromEntries(
  M61_SCENARIO_IDS.map((id) => [id, [{ text: `已加载剧本 ${id}。` }]]),
) as unknown as Record<M61ScenarioId, readonly Record<string, unknown>[]>

const AT_1 = '2026-12-20T12:00:00.000Z'
const AT_2 = '2026-12-20T12:00:08.000Z'
const EMPTY_APPROVALS = { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null }

export const M61_HOME_INACTIVE_SCENARIOS: ReadonlySet<string> = new Set([
  'm61-03-home-new-task',
  'm61-04-home-templates',
  'm61-a04b-slash-and-advanced',
  'm61-26-global-search',
  'm61-82-confirm-and-toast',
])

export const M61_MARKET_V2_5_OFFICIAL_SOURCES = {
  state: 'read',
  config: {
    activePluginSourceId: 'sage-official',
    activeSkillSourceId: 'sage-official-skills',
    sources: [
      { id: 'sage-official', kind: 'plugin', name: 'Sage 官方源', adapter: 'registry', url: null, builtin: true, description: 'Sage 官方审核扩展源' },
      { id: 'sage-official-skills', kind: 'skill', name: 'Sage 官方技能源', adapter: 'registry', url: null, builtin: true, description: 'Sage 官方审核技能源' },
    ],
  },
} as const

export const M61_MARKET_V2_5_OFFICIAL_PLUGIN_PAGE = {
  state: 'read',
  kind: 'plugin',
  source: M61_MARKET_V2_5_OFFICIAL_SOURCES.config.sources[0],
  categories: ['全部', '效率工具', '内容创作', '自动化'],
  total: 5,
  nextOffset: null,
  items: [
    {
      id: 'browser-skill', kind: 'plugin', sourceId: 'sage-official', name: '@wxg-prc-cpg/browser-skill-dsh-plugin',
      displayName: 'BrowserSkill', summary: '受控只读网页取证与截图辅助套件', category: '自动化', author: 'Sage 官方',
      version: '1.2.0', trust: 'official', peerStatus: 'ok', installable: true, nonInstallableReason: null,
      blacklistedReason: null, exclusiveOwnerWarning: null, permissions: '仅只读当前受控标签页', homepage: null, manualHint: null,
    },
    {
      id: 'modlens', kind: 'plugin', sourceId: 'sage-official', name: '@sage/plugin-modlens',
      displayName: 'ModLens 图片结构化', summary: '商品主图、质检图 OCR 与版面语义解析', category: '内容创作', author: 'Sage 官方',
      version: '1.1.0', trust: 'official', peerStatus: 'ok', installable: true, nonInstallableReason: null,
      blacklistedReason: null, exclusiveOwnerWarning: null, permissions: '仅读取本次上传的图片附件', homepage: null, manualHint: null,
    },
    {
      id: 'translator', kind: 'plugin', sourceId: 'sage-official', name: 'dsh-experimental-translator',
      displayName: 'Translator 智能翻译', summary: '跨语种商品标题、详情与客服话术本地化翻译', category: '内容创作', author: 'Sage 官方',
      version: '1.0.3', trust: 'official', peerStatus: 'ok', installable: true, nonInstallableReason: null,
      blacklistedReason: null, exclusiveOwnerWarning: null, permissions: '仅处理会话传入文本', homepage: null, manualHint: null,
    },
    {
      id: 'sheet-processor', kind: 'plugin', sourceId: 'sage-official', name: '@sage/plugin-sheet-processor',
      displayName: '表格处理', summary: '定价模型与广告报表重算及单元格级 Diff 核验', category: '效率工具', author: 'Sage 官方',
      version: '1.2.0', trust: 'official', peerStatus: 'ok', installable: true, nonInstallableReason: null,
      blacklistedReason: null, exclusiveOwnerWarning: null, permissions: '仅读写已绑定工作区表格副本', homepage: null, manualHint: null,
    },
    {
      id: 'ppt-generator', kind: 'plugin', sourceId: 'sage-official', name: '@sage/plugin-ppt-generator',
      displayName: 'PPT 生成', summary: '经营复盘演示文稿结构编排与导出套件', category: '内容创作', author: 'Sage 官方',
      version: '1.4.0', trust: 'official', peerStatus: 'ok', installable: true, nonInstallableReason: null,
      blacklistedReason: null, exclusiveOwnerWarning: null, permissions: '仅写入当前任务交付目录', homepage: null, manualHint: null,
    },
  ],
} as const

export const M61_NOTIFICATIONS_FIXTURE = {
  state: 'read',
  unread: 2,
  items: [
    { notificationId: 'n-m61-1', kind: 'task', title: '德国站调价草案待审批', body: 'SYN0000101 售价调整建议已提交收件箱。', readAt: null, createdAt: AT_2 },
    { notificationId: 'n-m61-2', kind: 'task', title: '北美站利润分析报告已就绪', body: '可前往成果页审阅并沉淀为每月自动化。', readAt: null, createdAt: AT_1 },
    { notificationId: 'n-m61-3', kind: 'system', title: '官方合规规则包已核验', body: '欧盟站 EPR 与医疗宣称禁词库校验完成。', readAt: AT_1, createdAt: AT_1 },
  ],
} as const

const BASE_PLANS = {
  state: 'read',
  lastStepRun: null,
  plans: [{
    planId: 'plan-m61-batch',
    title: '德国站新品 5 图合规核验',
    state: 'accepted',
    steps: [
      { stepNo: 1, title: '主图尺寸与白底规范校验', readiness: 'ready', readinessNote: '已完成' },
      { stepNo: 2, title: '德语医疗禁词与认证标识扫描', readiness: 'ready', readinessNote: '核验中' },
      { stepNo: 3, title: '生成整改清单与交付报告', readiness: 'ready', readinessNote: '排队中' },
    ],
  }],
} as const

const BASE_ARTIFACTS = {
  state: 'read',
  cards: [{
    artifactId: 'art-m61-de-report',
    name: '德国站新品合规分析报告.md',
    kind: 'markdown',
    bytes: 4920,
    state: 'ready',
    preflight: { status: 'passed', summary: 'UTF-8 编码完好，结构校验通过', checks: ['utf8-clean:passed'] },
  }],
  preview: { state: 'closed' },
} as const

const A07_RUNNING_PLANS = {
  state: 'read',
  lastStepRun: null,
  plans: [{
    planId: 'plan-m61-a07-running',
    title: '德国站新品 5 项核验与利润复算',
    state: 'accepted',
    steps: [
      { stepNo: 1, title: '读取德国站 19% VAT 含税定价基线', readiness: 'ready', readinessNote: '已完成' },
      { stepNo: 2, title: '主图尺寸与白底规范校验', readiness: 'ready', readinessNote: '已完成' },
      { stepNo: 3, title: '德语医疗禁词与认证标识扫描', readiness: 'ready', readinessNote: '核验中' },
      { stepNo: 4, title: 'FBA 履约与头程关税成本复算', readiness: 'ready', readinessNote: '排队中' },
      { stepNo: 5, title: '生成整改清单与本地交付草稿', readiness: 'ready', readinessNote: '排队中' },
    ],
  }],
} as const

const A07_RUNNING_ARTIFACTS = {
  state: 'read',
  cards: [
    {
      artifactId: 'art-m61-a07-vat',
      name: '德国站 19% VAT 定价基线.md',
      kind: 'markdown',
      bytes: 2180,
      state: 'ready',
      preflight: { status: 'passed', summary: 'UTF-8 编码完好，结构校验通过', checks: ['utf8-clean:passed'] },
    },
    {
      artifactId: 'art-m61-a07-image',
      name: '主图白底规范校验单.md',
      kind: 'markdown',
      bytes: 1840,
      state: 'ready',
      preflight: { status: 'passed', summary: 'UTF-8 编码完好，结构校验通过', checks: ['utf8-clean:passed'] },
    },
  ],
  preview: { state: 'closed' },
} as const

const BASE_SESSION_TRANSCRIPT = [
  { role: 'user' as const, text: '核验 SKU-DEMO-01 德国站的毛利空间与主图合规风险。', source: 'history' as const, at: AT_1, attachments: [], messageRef: 'req-m61-u1' },
  { role: 'assistant' as const, text: '已完成基础参数读取：净毛利率 **26.40%**，保本 ROAS **3.79**，无明显包装尺寸超限风险。', source: 'history' as const, at: AT_2, attachments: [] },
]

export function buildM61ScenarioWireState(scenarioId: M61ScenarioId): HarnessScenarioWireOverrides {
  const base: HarnessScenarioWireOverrides = {
    execution: 'idle',
    lastTurnEnd: 'completed',
    streamBroken: false,
    transcript: BASE_SESSION_TRANSCRIPT,
    turns: [],
    toolResults: { state: 'read', results: [] },
    sessionApprovals: EMPTY_APPROVALS,
    suggestions: ['查看合规修订建议', '导出只读摘要'],
  }

  switch (scenarioId) {
    case 'm61-01-login':
    case 'm61-02-onboarding':
    case 'm61-83-state-panel-matrix':
    case 'm61-03-home-new-task':
    case 'm61-04-home-templates':
    case 'm61-a04b-slash-and-advanced':
    case 'm61-26-global-search':
    case 'm61-82-confirm-and-toast':
      return { ...base, transcript: [], lastTurnEnd: null, suggestions: [] }

    case 'm61-a05-quote-pending':
      return {
        ...base,
        transcript: [
          { role: 'user', text: '请先估算本次德国站竞品评论情绪分析额度并给出报价。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-m61-a05' },
          { role: 'assistant', text: '已生成本次任务估算报价，确认后开始执行；账户可用余额充足。', source: 'history', at: AT_2, attachments: [] },
        ],
        plans: {
          state: 'read',
          lastStepRun: null,
          plans: [{
            planId: 'plan-m61-quote',
            title: '用户情绪分析（近 90 天）',
            state: 'draft',
            steps: [
              { stepNo: 1, title: '读取有效评论样本（约 1,800 条）', readiness: 'ready', readinessNote: '预计 40 额度' },
              { stepNo: 2, title: '聚类痛点并生成三件交付', readiness: 'ready', readinessNote: '预计 40 额度' },
            ],
          }],
        },
        usage: { state: 'read', plan: { remaining: 820, total: 1000 }, resources: { remaining: 140, total: 200 }, readAt: AT_2 },
      }

    case 'm61-a05b-quote-low-balance':
      return {
        ...base,
        transcript: [
          { role: 'user', text: '启动近 90 天全站点评论情绪分析。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-m61-a05b' },
          { role: 'assistant', text: '当前个人账户可用额度不足，无法直接启动本次完整任务。', source: 'history', at: AT_2, attachments: [] },
        ],
        usage: { state: 'read', plan: { remaining: 35, total: 1000 }, resources: { remaining: 0, total: 200 }, readAt: AT_2 },
        billingAccounts: {
          accounts: [{
            accountId: '11111111-1111-4111-8111-000000000001',
            kind: 'personal',
            displayName: '陈晨 · 个人',
            planLabel: 'Pro 个人版',
            role: 'owner',
            availableCredits: 35,
            cycleQuotaCredits: 1000,
            status: 'active',
          }],
          activeBillingAccountId: '11111111-1111-4111-8111-000000000001',
          initialAccountConfirmed: true,
          activeQuoteBlock: {
            reason: 'member_enterprise_balance_insufficient',
            workflowTitle: '用户情绪分析 · 近 90 天全站点',
            requiredCredits: 120,
            availableCredits: 35,
            leadExpertAlias: '听澜',
            billingAccountName: '陈晨 · 个人',
            roleLabel: '个人账户',
            billingSource: '个人月度额度',
          },
        },
      }

    case 'm61-14-quota-exhausted':
      return {
        ...base,
        transcript: [],
        usage: { state: 'read', plan: { remaining: 0, total: 1000 }, resources: { remaining: 0, total: 200 }, readAt: AT_2 },
      }

    case 'm61-a06b-workflow-intake':
      return { ...base, plans: BASE_PLANS }

    case 'm61-a07-session-running':
      return {
        ...base,
        execution: 'executing',
        lastTurnEnd: null,
        plans: A07_RUNNING_PLANS,
        artifacts: A07_RUNNING_ARTIFACTS,
      }

    case 'm61-a07b-session-cancelled':
      return {
        ...base,
        execution: 'idle',
        lastTurnEnd: 'aborted',
        plans: BASE_PLANS,
        artifacts: BASE_ARTIFACTS,
      }

    case 'm61-a09-appeal-modal':
      return {
        ...base,
        artifacts: BASE_ARTIFACTS,
      }

    case 'm61-a10b-appealing':
      return {
        ...base,
        artifacts: BASE_ARTIFACTS,
        acceptance: {
          state: 'read',
          locks: [],
          decisions: [{
            decisionId: 'dec-m61-appeal-01',
            matterRef: 'matter:m61-a10b-appealing',
            outcome: 'returned',
            reason: '【申诉】对象：德国站新品合规分析报告.md｜原因分类：依据引用错误｜补充说明：第 3 条法规链接与当前站点版本不符。',
            artifactVersion: 'art-m61-de-report',
            decidedAt: AT_2,
          }],
        },
      }

    case 'm61-56-automation-save-modal':
      return { ...base, artifacts: BASE_ARTIFACTS }

    case 'm61-15-in-progress':
    case 'm61-15b-all-tasks':
      return {
        ...base,
        extraMatterListItems: [
          {
            itemId: 'matter:m61-wf-01', matterRef: 'matter:m61-wf-01', title: '德国站用户情绪分析 · 近 90 天',
            workspaceRef: 'workspace:demo', workspaceTitle: '德国站新品项目工作区', partition: 'in-progress',
            expertIds: ['AGT-008'],
            triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: AT_2, pinned: true, unread: false,
          },
          {
            itemId: 'matter:m61-wf-02', matterRef: 'matter:m61-wf-02', title: '欧盟站五点卖点合规预审交付',
            workspaceRef: 'workspace:demo', workspaceTitle: '德国站新品项目工作区', partition: 'acceptance',
            expertIds: ['AGT-043'],
            triggers: [], acceptanceCandidateCount: 1, lifecycle: 'active', updatedAt: AT_1, pinned: false, unread: true,
          },
        ],
      }

    case 'm61-a22-workflow-tasks':
      return {
        ...base,
        extraMatterListItems: [
          {
            itemId: 'matter:m61-a22-01', matterRef: 'matter:m61-a22-01', title: '法国站 EPR 申诉复核',
            workspaceRef: 'workspace:demo', workspaceTitle: '德国站新品项目工作区', partition: 'in-progress',
            expertIds: ['AGT-043'],
            triggers: [{ kind: 'pending-inputs', ref: 't-a22-1', count: 1 }], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: AT_2, pinned: true, unread: true,
          },
          {
            itemId: 'matter:m61-a22-02', matterRef: 'matter:m61-a22-02', title: '欧盟站五点卖点合规预审交付',
            workspaceRef: 'workspace:demo', workspaceTitle: '德国站新品项目工作区', partition: 'acceptance',
            expertIds: ['AGT-030'],
            triggers: [], acceptanceCandidateCount: 1, lifecycle: 'active', updatedAt: AT_2, pinned: false, unread: true,
          },
          {
            itemId: 'matter:m61-a22-03', matterRef: 'matter:m61-a22-03', title: '北美站 Listing 改版核验',
            workspaceRef: 'workspace:demo', workspaceTitle: '德国站新品项目工作区', partition: 'acceptance',
            expertIds: ['AGT-022'],
            triggers: [], acceptanceCandidateCount: 1, lifecycle: 'active', updatedAt: AT_1, pinned: false, unread: false,
          },
          {
            itemId: 'matter:m61-a22-04', matterRef: 'matter:m61-a22-04', title: '德国站主图合规批次审核',
            workspaceRef: 'workspace:demo', workspaceTitle: '德国站新品项目工作区', partition: 'in-progress',
            expertIds: ['AGT-016'],
            triggers: [], acceptanceCandidateCount: 0, lifecycle: 'active', updatedAt: AT_2, pinned: false, unread: false,
          },
        ],
      }

    default:
      return base
  }
}
