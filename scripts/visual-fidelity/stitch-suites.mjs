/**
 * T-09 视觉对比 suites 静态配置（无 IO，可被 gate 与 runner 直接 import）。
 *
 * appPageMatch 口径：
 * - 'page'        只表示导航页匹配（用于定位点击的页面），不是 UI 状态验收。
 * - 'approximate' 只验证链路，不构成验收结论。
 */
export const COMPARE_GRID = 12
export const COMPARE_THRESHOLD = 0.9
export const BASELINE_RENDER_SUMMARY_REL_PATH =
  'docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-baseline-render/baseline-render-summary.json'

const NEW_TASK_SCREEN_ID = 'node_7122358522196340610'
const WORKFLOW_SCREEN_ID = 'node_8551278938256812716'
const EXPERTS_SCREEN_ID = 'node_16841272954448933559'
const SETTINGS_APPEARANCE_SCREEN_ID = 'node_5121386754694372002'

export const PILOT_SCREENS = [
  {
    id: 'new-task-1440x1024',
    screenId: NEW_TASK_SCREEN_ID,
    title: 'App端 · 03 新建任务',
    viewport: { width: 1440, height: 1024 },
    appPage: '新任务',
    appPageMatch: 'page',
    controlScreenId: WORKFLOW_SCREEN_ID,
  },
  {
    id: 'workflow-1440x1024',
    screenId: WORKFLOW_SCREEN_ID,
    title: 'App端 · A01 工作流',
    viewport: { width: 1440, height: 1024 },
    appPage: '工作流',
    appPageMatch: 'page',
    controlScreenId: NEW_TASK_SCREEN_ID,
  },
  {
    id: 'conversation-canvas-1280x1024',
    screenId: 'node_15036800567861827009',
    title: 'Sage 2.7 圆角会话画布与输入区',
    viewport: { width: 1280, height: 1024 },
    appPage: '新任务',
    appPageMatch: 'approximate',
    controlScreenId: 'node_4377864920773457872',
  },
  {
    id: 'settings-narrow-800x900',
    screenId: 'node_1116639642667508246',
    title: 'App端 · 106 极窄窗口 800 设置与企业管理',
    viewport: { width: 800, height: 900 },
    appPage: '账号与设置',
    appPageMatch: 'approximate',
    controlCandidateId: 'control-app-newtask-800x900',
  },
  {
    id: 'settings-billing-1440x1063',
    screenId: SETTINGS_APPEARANCE_SCREEN_ID,
    title: 'App端 · 68 设置与外观',
    viewport: { width: 1440, height: 1063 },
    appPage: '账号与设置',
    appPageMatch: 'page',
    controlCandidateId: 'control-app-newtask-1440x1063',
  },
]

export const PILOT_CONTROL_PROBES = [
  { id: 'control-app-newtask-800x900', screenId: null, viewport: { width: 800, height: 900 }, appPage: '新任务' },
  { id: 'control-app-newtask-1440x1063', screenId: null, viewport: { width: 1440, height: 1063 }, appPage: '新任务' },
]

export const APP13_CONTROL_PROBES = [
  { id: 'control-app-newtask-1440x1063', screenId: null, viewport: { width: 1440, height: 1063 }, appPage: '新任务' },
]

// 13 个实机导航页 × V2 权威视口基准屏（screenId 取自 baseline index；顺序与
// docs/specs/2026-12-12-stitch-27-surface-contract.json 的 sweepPages 一致，账号与设置放最后）。
export const APP13_SCREENS = [
  { id: 'app13-new-task-1440x1024', screenId: NEW_TASK_SCREEN_ID, title: 'App端 · 03 新建任务', viewport: { width: 1440, height: 1024 }, appPage: '新任务', appPageMatch: 'page', controlScreenId: WORKFLOW_SCREEN_ID },
  { id: 'app13-search-1440x1024', screenId: 'node_14737326481006823184', title: 'App端 · 26 全局搜索', viewport: { width: 1440, height: 1024 }, appPage: '搜索', appPageMatch: 'page', controlScreenId: NEW_TASK_SCREEN_ID },
  { id: 'app13-workflow-1440x1024', screenId: WORKFLOW_SCREEN_ID, title: 'App端 · A01 工作流', viewport: { width: 1440, height: 1024 }, appPage: '工作流', appPageMatch: 'page', controlScreenId: NEW_TASK_SCREEN_ID },
  { id: 'app13-experts-1440x1024', screenId: EXPERTS_SCREEN_ID, title: 'App端 · 27 专家目录', viewport: { width: 1440, height: 1024 }, appPage: '专家', appPageMatch: 'page', controlScreenId: NEW_TASK_SCREEN_ID },
  { id: 'app13-knowledge-1440x1024', screenId: 'node_11378458243446537301', title: 'App端 · 39 知识中心', viewport: { width: 1440, height: 1024 }, appPage: '知识中心', appPageMatch: 'page', controlScreenId: NEW_TASK_SCREEN_ID },
  { id: 'app13-extensions-1440x1024', screenId: 'node_10803004661731719531', title: 'App端 · A14 扩展管理 › 扩展包', viewport: { width: 1440, height: 1024 }, appPage: '扩展', appPageMatch: 'page', controlScreenId: NEW_TASK_SCREEN_ID },
  { id: 'app13-inbox-1440x1024', screenId: 'node_10240129445266952018', title: 'App端 · 48 收件（待我决定）', viewport: { width: 1440, height: 1024 }, appPage: '收件', appPageMatch: 'page', controlScreenId: NEW_TASK_SCREEN_ID },
  { id: 'app13-artifacts-1440x1024', screenId: 'node_9455389801435077729', title: 'App端 · 54 成果', viewport: { width: 1440, height: 1024 }, appPage: '成果', appPageMatch: 'page', controlScreenId: NEW_TASK_SCREEN_ID },
  { id: 'app13-automations-1440x1024', screenId: 'node_15732003075981349621', title: 'App端 · 57 自动化', viewport: { width: 1440, height: 1024 }, appPage: '自动化', appPageMatch: 'page', controlScreenId: NEW_TASK_SCREEN_ID },
  { id: 'app13-in-progress-1440x1024', screenId: 'node_8555411049583612665', title: 'App端 · 15 进行中总览', viewport: { width: 1440, height: 1024 }, appPage: '进行中', appPageMatch: 'page', controlScreenId: NEW_TASK_SCREEN_ID },
  { id: 'app13-workspace-1440x1024', screenId: 'node_18230488464774649683', title: 'App端 · 16 工作区总览', viewport: { width: 1440, height: 1024 }, appPage: '工作区', appPageMatch: 'page', controlScreenId: NEW_TASK_SCREEN_ID },
  { id: 'app13-all-tasks-1440x1024', screenId: 'node_7307877746428915611', title: 'App端 · 15b 全部任务列表', viewport: { width: 1440, height: 1024 }, appPage: '全部任务', appPageMatch: 'page', controlScreenId: EXPERTS_SCREEN_ID },
  { id: 'app13-settings-billing-1440x1063', screenId: SETTINGS_APPEARANCE_SCREEN_ID, title: 'App端 · 68 设置与外观', viewport: { width: 1440, height: 1063 }, appPage: '账号与设置', appPageMatch: 'page', controlCandidateId: 'control-app-newtask-1440x1063' },
]

const CANONICAL_BASELINE_REUSE_DIR = 'tmp/stitch-baseline-27'

export const SUITES = {
  pilot: {
    defaultOut: 'docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-pilot',
    summaryName: 'pilot-summary.json',
    schema: 'sage.stitch-t09-pilot.v1',
    description: 'T-09 5屏试点（SageOS_APP_V2.0 权威视口）：baseline（Chrome headless 渲染 baseline/2.7 HTML，优先校验并复用 canonical 全量基准缓存）+ candidate（Sage 实机 Electron 截图）+ compare v2（含同尺寸阳性对照）；appPageMatch=page 仅表示导航页匹配，不构成状态验收',
    screens: PILOT_SCREENS,
    controlProbes: PILOT_CONTROL_PROBES,
    baselineReuseDir: CANONICAL_BASELINE_REUSE_DIR,
  },
  app13: {
    defaultOut: 'docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-app-pages-13',
    summaryName: 'app-pages-13-summary.json',
    schema: 'sage.stitch-t09-app-pages.v1',
    description: 'T-09 对比扩展：13 个实机导航页 × V2 权威视口，baseline 校验并复用 tmp/stitch-baseline-27 全量基准缓存（缺失时现渲）+ candidate（Sage 实机 Electron 截图）+ compare v2（阳性对照 = 同尺寸另一页基准或探针）；appPageMatch=page 仅表示导航页匹配，不构成状态验收',
    screens: APP13_SCREENS,
    controlProbes: APP13_CONTROL_PROBES,
    baselineReuseDir: CANONICAL_BASELINE_REUSE_DIR,
  },
}
