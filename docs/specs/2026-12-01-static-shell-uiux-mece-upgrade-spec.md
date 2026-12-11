---
title: Sage.app 静态页面 UI/UX 全域 MECE 优化工程与视觉规格（to-spec）
doc_type: architecture
module: sage-shell
topic: static-shell-uiux-mece-upgrade
status: accepted
created: 2026-12-01
updated: 2026-12-05
owner: self
source: human+ai
---

# Sage.app 静态页面 UI/UX 全域 MECE 优化工程与视觉规格

- 日期：2026-12-01
- 状态：accepted（架构与 UX 裁决已由用户 2026-12-01 六项 `/grill-me` 逐项签认，见 [ADR-0589](../adr/ADR-0589.md)；产品代码与门禁契约均未改）。
- 决策：[ADR-0589](../adr/ADR-0589.md)，[决策记录](../notes/proposed/surface/2026-12-01-static-shell-uiux-mece-upgrade.md)。
- 方案面：`优化方案`（已归档）。
- 执行票据：`执行票据`（已归档）。
- 并行权威约束：
  - 工作区双视图详规见 [ADR-0587](../adr/ADR-0587.md)；外部 MCP 知识库与专家绑定见 [ADR-0588](../adr/ADR-0588.md)；会话流式执行态见 [ADR-0585](../adr/ADR-0585.md)；运行时预算与治理见 [ADR-0586](../adr/ADR-0586.md)。
  - 设计标尺见 [DESIGN.md](../../apps/sage-shell/DESIGN.md)、[ADR-0491](../adr/ADR-0491.md)、[ADR-0560](../adr/ADR-0560.md)、[ADR-0575](../adr/ADR-0575.md)。

---

## 1. Zone 0 · 左侧导航栏两分类 IA 与壳层门禁协同

### 1.1 左侧导航栏精确顺序与分组渲染契约

在 [desktop-sidebar-shell.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx) 与新拆分的 `desktop/ui/sidebar-nav-groups.tsx`（置于 `MODULE_ROSTERS` 已登记子目录 `desktop/ui/`）中，导航恢复 [ADR-0491](../adr/ADR-0491.md#L32) D4 两分类：

```ts
export type SidebarGroupId = 'work' | 'resources'

export const SIDEBAR_GROUP_TITLES: Readonly<Record<SidebarGroupId, string>> = {
  work: '工作',
  resources: '资源',
}

// 必须保持顶层单一 `const navigation = [...] as const` 形式，供 figma-surface-alignment 提取顺序校验：
const navigation = [
  { label: '搜索', icon: 'search', group: null },
  { label: '进行中', icon: 'progress', group: 'work' },
  { label: '收件', icon: 'bell', group: 'work' },
  { label: '成果', icon: 'check', group: 'work' },
  { label: '专家', icon: 'expert', group: 'resources' },
  { label: '知识中心', icon: 'book', group: 'resources' },
  { label: '扩展', icon: 'puzzle', group: 'resources' },
  { label: '自动化', icon: 'clock', group: 'resources' },
] as const
```

渲染层级自上而下固定为 5 段：
1. **顶行（无分组标题）**：`新任务（⌘N）`、`搜索（⌘K）`。
2. **分类 1 · `工作`**（`<p className="sidebar-group-label" aria-hidden="true">工作</p>` + `role="group" aria-label="工作"`）：`进行中`（含活跃计数角标）、`收件`（含待处理角标）、`成果`。
3. **分类 2 · `资源`**（`<p className="sidebar-group-label" aria-hidden="true">资源</p>` + `role="group" aria-label="资源"`）：`专家`、`知识中心`、`扩展`、`自动化`。
4. **分隔线下方工作区树**：移除紧贴分隔线下重复出现的孤立 `进行中` 行；分隔线直接承接 `工作区`（标题链接进 [ADR-0587](../adr/ADR-0587.md) 工作区双视图，右侧配 `全部任务` 入口）与 `置顶 / 全部` 按工作区分组任务树。
5. **底栏 (`sidebar-bottom`)**：
   - `UsageEntry` Popover 删除与 `AccountEntry` 重复的 `套餐额度 · 暂未开通` 与 `资源包 · 暂未开通` 占位段落；若 `monitor?.usage` 或 `monitor?.contextUsage` 存在真实读数则展示之，无实时对话数据时诚实渲染 1 行 `暂无本轮实时用量 · 查看本地预估`，底部按钮直接「用量与账单」。
   - `AccountEntry` 菜单中「套餐状态」改为紧凑副文本行（`账户服务即将支持`），不再用独立高卡片重复占位。
   - 窄屏适配：`< 860px` 收为 `52px` 图标轨时复用 [styles-shell.ts](../../apps/sage-shell/src/product/app/desktop/styles-shell.ts#L25) 已有 `.product-sidebar:not(.mobile-expanded) .sidebar-group-label { display: none; }` 规则，`860px` 下 `⌘\` 临时展开至 `256px` 后恢复两分类标题；`comfortable` 行高 `34px`，`compact` `28px`。

### 1.2 出货契约与 `figma-surface-alignment` 同批升级规范（P-02 防假绿）

严禁在代码改造前单独改 [figma-final-surface-contract.json](../../docs/specs/2026-11-09-figma-final-surface-contract.json)。在 Phase B `SUI-05` 中与 `desktop-sidebar-shell.tsx` **同提交更新**：
1. `sidebar.navigation` 改为：`["搜索", "进行中", "收件", "成果", "专家", "知识中心", "扩展", "自动化"]`。
2. 新增 `sidebar.groups` 字段：`[ { "label": "工作", "items": ["进行中", "收件", "成果"] }, { "label": "资源", "items": ["专家", "知识中心", "扩展", "自动化"] } ]`。
3. `sidebar.belowDivider` 改为：`["工作区", "全部任务"]`（移除冗余的 `进行中`）。
4. `authority` 头部追加 `ADR-0589 D1`（明确本批以用户的两分类心智与 `ADR-0491 D4` 恢复决定为准，取代 `ADR-0542` `BR-05` 时的平铺排列）。
5. 同步升级 [stitch-surface-alignment.mjs](../../scripts/gates/stitch-surface-alignment.mjs) 与 [stitch-surface-alignment.test.mjs](../../scripts/gates/stitch-surface-alignment.test.mjs)：除断言 `navigation` 全序匹配外，增加对 `const navigation` 中每个元素 `group` 归属必须等于契约 `sidebar.groups` 的反向校验，确保不会出现注释说分组而源码乱序的漂移。

### 1.3 顶栏 `.shell-topline` 与 `<ReadStatus>` 条件显示规范

在 [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx#L513-L533) 中：
- 右上角 `.shell-topline` 永久保留轻状态胶囊 `.shell-status`（`ready` / `recovering` / `unavailable` 绿/琥/红点 + 标签，点按跳 `设置 › 帮助与诊断`）与「通知中心」铃铛图标（未读 `>0` 时才出徽标）。
- 正文顶部整宽 `<ReadStatus>` 组件重构渲染条件：`ready` 态彻底返回 `null`（消除 `已连接` 文本二次重复），仅当 `state.kind` 为 `loading`（冷启动首读超时 `>800ms` 后显）、`blocked`（含 `projection-read-stale`、`identity-*`）或 `unavailable` 时渲染整行高对比度可恢复提示条及「重试」按钮。

---

## 2. Zone 1 · 首页任务启动静息态规格

1. **列宽收敛与视觉中心**：在 `HomeContent` 静息态（[desktop-home-content.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx)）下，`.welcome-content.sg-home > *` 与 `.home-composer` 的最大内容宽统一锁在 **`min(780px, calc(100% - 56px))`**（取消 `>= 1120px` 下扩到 `960px` 的规则），与 `DESIGN.md` 阅读居中感一致。
2. **合并重复的事项区块**：
   - 删除与下方清单重叠的 `.workspace-chips`（`继续：xxx` 胶囊组）；
   - 通过新建模块 `desktop/matter/home-attention-card.tsx`，将原分开两块的 `需要你处理`（`.home-needs-action`）与 `进行中`（`.home-in-progress`）合为一个优雅的 **「待关注事项」** 分节卡片，按 `待我处理（琥珀点）` 置顶、最多展示前 4 条活跃项（展示标题 + 所属工作区 + 触发原因 + 相对时间），页头右侧分列 `查看待处理` / `查看进行中`（各带真实计数，均用文字链接而非实心按钮）；零事项时整区隐藏。
   - **测试与探针锚点保留**：保留 `requiredHomeTokens` 的 `"试试这些"` 标题，`suggestion-grid` 在 `>= 680px` 稳定维持 `2 × 2` 网格；问候 `<p className="home-hero-title">` 保留 `28px` 唯一品牌视觉锚点。
3. **开工确认卡（`.sg-kickoff-card`）信息降噪**：
   - 主视口仅平铺：`目标（只读摘要）`、`交付物（输入框）`、`责任方（输入框）`、`关联工作区` 与唯一主动作按钮 `开始执行`（次按钮 `取消`）；
   - `KickoffPlanSections` 7 段 AI 草稿包裹在原生 `<details className="sg-kickoff-plan-fold">` 中，默认折叠，摘要行显示 `查看 AI 执行计划草案（7 项 · 可折叠）`，`plan.state === 'loading'` / `'unavailable'` 时一行状态提示直接紧随其下，不挤出主行动按钮。

---

## 3. Zone 2 · 工作流清单静态页与孤儿页重构规格

### 3.1 删除 5 个一级页冗余「返回任务输入」按钮
在 `收件`、`进行中`、`成果`（[matter-partition-page.tsx](../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx#L175)）、`通知中心`（[notification-center-page.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/notification-center-page.tsx#L177)）与 `用量与账单`（[usage-billing-page.tsx](../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx#L146)）页头去掉冗余的「返回任务输入」按钮（保留「工作区」双视图内部面包屑及「设置」页面的「返回应用」因设置属于独立全屏/二级语义场景）。用户随时通过常驻侧栏「新任务 `⌘N`」返回启动页。

### 3.2 `收件` 页：待办优先 + 渠道接入抽屉
- **默认主视图（`needDecision` 首屏直出）**：对齐 [ADR-0542](../adr/ADR-0542.md) Q9，页头之下直接呈现「需要我决定 / 收件筛选」分段 Tabs（`全部 / 需要我决定 / @ 与指派 / 外部消息`）及 `ui/task-row.tsx` 任务队列，确保打开收件第一眼看到等待人工确认的事项。
- **渠道接入抽屉（`desktop/inbox/inbox-channels-drawer.tsx`）**：将原直接压在列表上方的 `InboxMessagesSection` 与 `InboxChannelsSection` 移入页头右上角「渠道接入（飞书 / 企微）」次按钮打开的侧滑抽屉（或二级 Tab `外部渠道与投递`），未配置渠道时按钮旁附轻量状态提示；抽屉内部 100% 复用原 `InboxChannelsSection` / `InboxMessagesSection` 逻辑与凭据桥校验。

### 3.3 `成果` 页：待验收事项 vs 产物资产库双 Tab
在 [matter-partition-page.tsx](../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx#L180) 中，`page === 'acceptance'` 引入二级主视图切换 Tab（独立于右侧 `列表 / 看板` 控件）：
- Tab 1（默认选中）：`待验收事项`（保留事项筛选、待验收候选数与一键直达验收）；
- Tab 2：`产物资产库`（承载原 `DeliverablesAssetLibrarySection` 5 类产物档案预览与还原）。

### 3.4 `全部任务` + 孤儿 `协作` 页收编
- 将 [collaboration-page.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/collaboration-page.tsx) 收编为 [all-tasks-page.tsx](../../apps/sage-shell/src/product/app/desktop/session/all-tasks-page.tsx) 顶部的分段 Tab：
  - Tab 1（默认）：`任务清单`（原有全部事项生命周期表与批量归档/恢复工具栏）；
  - Tab 2：`项目与工单`（直接挂载重构为 `20px` PageHeader 与 Level 1 无阴影卡片的 `CollaborationPage` 内容）。
- **向后兼容**：保留 `Page` 联合类型中的 `'协作'` 及 [command-score.ts](../../apps/sage-shell/src/product/app/desktop/composer/command-score.ts#L170) `⌘K` 搜索索引，路由进入 `'协作'` 时同样高亮该融合工作台的 `项目与工单` Tab（不再是无侧栏归属的孤岛）。
- 抽离共享 `desktop/ui/task-row.tsx`：统一 `收件 / 进行中 / 成果 / 首页待关注` 的行结构（主列单行加粗标题 + 最多 3 枚精简胶囊 + 次行工作区与相对时间，右侧对齐动作/进入图标，`flex-shrink: 0`）。

---

## 4. Zone 3 · 能力与资源目录静态页规范

1. **统一目录页头（`desktop/ui/page-header.tsx`）**：
   ```ts
   export interface PageHeaderProps {
     readonly title: string                  // 强制渲染为 20px H1
     readonly count?: string | number | null // 如 "53 位" / "3 个"
     readonly subtitle: string               // 单行卖家化任务叙述（超过 2 行时 ellipsis）
     readonly primaryAction?: { readonly label: string; readonly icon?: DesktopIconName; readonly onClick: () => void; readonly disabled?: boolean; readonly ariaLabel?: string }
     readonly secondaryActions?: ReactNode   // 次动作按钮组（如 团队 / 协作网络 / 市场 / 管理协作流程）
     readonly breadcrumb?: { readonly backLabel: string; readonly onBack: () => void }
   }
   ```
   应用于 `专家`、`知识中心`、`扩展管理`、`自动化`、`全部任务`、`通知中心`、`用量与账单` 与 `协作`。
2. **`专家` 目录页净化（[experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx)）**：
   - 删除顶部无交互 `.usage-card`（「不确定找谁？先找 Sage 助手」），改为页头 `secondaryActions` 或副标题末尾轻操作按钮 `直接向 Sage 助手提问 →`（触发切换至 `新任务` 并聚焦输入框）；
   - 将 `#expert-catalogue-note` 长提示合并入 `PageHeader.subtitle`，删去独立大字号计数行 `.experts-result-count`（保留在屏幕阅读器 `aria-live="polite"` 区域并仅于搜索筛选激活时显示一行筛选结果条）；
   - 「新建专家」主按钮：当 `onCreateExpert` 存在时点击直接打开 7 步向导，取消当前多出来的 `.sg-popover` 二次「前往向导」步骤；仅在隔离测试缺 `onCreateExpert` 时才维持禁用意图说明；
   - **与 [ADR-0588](../adr/ADR-0588.md) 边界**：本轮仅规范专家目录页、资料页头及卡片外观（Level 1 无阴影）；专家资料页「个人岗位知识库」面板内容由 `ADR-0588` `MKB-04/09` 插入。
3. **`扩展` / `知识中心` / `自动化` 统一双排工具栏**：第一排 `PageHeader`（标题/副标题 + 右主动作），第二排 `.sg-toolbar`（左侧分段 Tab / 类别筛，右侧搜索输入 + 域下拉），消除每页间距、输入框高度与圆角各异的问题（统一控件高 `32px`、`border-radius: 6px`）。

### 4.1 专家目录紧凑切片（2026-12-05，ADR-0610）

本节是本批已批准信息层级与几何的唯一规范。它只更新专家目录，不重开Zone 0导航改造，不取代Chat规格，也不晋升全局主题草案。

| 要素 | 本批契约 |
| --- | --- |
| 网格 | 单页连续滚动，按容器净宽自适应1–6列；常规最小列宽196px，窄于此值时收至容器宽；列间距12px；不固定六行 |
| 容器 | 保留standard/wide及现有上限；网格保留4px内边距供焦点环，不修改用户宽度偏好 |
| 卡片 | 内边距12px；取消最小高度；不固定比例，长岗位、状态和缩放可自然增高；现有14px圆角不变 |
| 头像 | 目录48 CSS px；资料页128 CSS px不变；现有256px源文件、路径与裁切方式不变 |
| 文字 | 岗位16px/21px，完整换行；职责14px/20px，两行摘要；姓名12px/18px；运行状态12px并可换行 |
| 操作 | 运行状态与对话入口位于底行；对话目标至少32px高、头像目标48px；维持可访问名称、焦点环及现有禁用语义 |
| 信息 | 保留岗位、姓名、运行状态、职责摘要、资料/对话入口；目录不重复分组标签及工作风格，资料页保留完整内容 |

- 保留全部53位内置专家、九个内置分组及独立自建专家分组。自建专家不受53或36上限限制；不借用内置形象。
- 保留搜索、类别/经营域筛选、新建入口、资料页、自建编辑删除、对话参数、知识绑定和运行状态来源。不得以布局任务扩大授权或增加模拟成功状态。
- `.experts-grid` 与 `.sg-employee-grid` 分离。旧1279/700断点仅保留给通用网格；专家目录按净宽计算列数。所有卡片尺寸调整限于 `.expert-card` 后代，不改详情、侧栏或Chat的共享类。
- 本批沿用字体族、主题色、圆角、用户密度及头像文件。五套头像、q72、新字体、follow-style与十套目标色盘仍不在本批。
- 原TEC-00/01的主题/素材缺证据不阻塞本切片，因为本切片不消费新增角色或资源；本切片完成不等于TEC/GUI整票验收。

**验收**：DOM测试保住数量、身份、筛选、回调和详情内容；Electron实测700/701、800、1279/1280、1440、1920与standard/wide；五可选风格×浅深×两密度回归；真实200%缩放及中英文长标题压力。无页面横向溢出、标题裁切、六列以上或状态/操作互相遮挡。既有静态与Chat探针作外围回归，不能提升为真实业务或安装包验收。命令和结果只在[实施记录](../notes/implemented/surface/2026-12-05-expert-directory-compact.md)维护。

---

## 5. Zone 4 · 设置中心与用量账单规范

### 5.1 设置中心 3+1 卖家语义导航（`desktop/settings/settings-nav-schema.ts`）

保留全部 `15` 个 `SettingsPane` key、`initialPane` 深链（如 `navigate('账号与设置', 'models' | 'notifications' | 'diagnostics')`）与 `PANE_KEYWORDS` 搜索词典，仅重构导航分组标签与顺序：

| 分组标题 | 包含 Pane（顺序） |
| --- | --- |
| **个人与外观** | `个人资料` (`profile`)、`外观与显示` (`appearance`)、`快捷键` (`shortcuts`)、`通知` (`notifications`) |
| **能力与安全** | `模型` (`models`)、`记忆` (`memory`)、`扩展管理` (`extensions`)、`工具目录` (`tools`)、`安全` (`security`) |
| **系统与支持** | `帮助与诊断` (`diagnostics`)、`关于 Sage` (`about`) |
| **企业管理（默认折叠）** | 保持 [ADR-0491](../adr/ADR-0491.md) B4 折叠 `<details>` + `即将支持` 标签：`成员与部门`、`企业额度`、`策略与审计`、`办理离职` |

### 5.2 用量与账单页面聚焦真实数据（`desktop/settings/usage-compact-status.tsx`）

在 [usage-billing-page.tsx](../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx) 中：
1. 顶部 `usage-cards` 只渲染 **实际有本地事实与控制的能力**：`本轮对话上下文占用`、`额度告警阈值` 与 `本地花费预估`（`BillingEstimateSection`）；
2. 将原 `本期额度`（若 `plan`/`resources` 真实读到有效配额则渲染；若无后端配额读数则返回状态说明而非空卡）、`账单与发票` 与原占据一整块页面的空 4 列 `按任务明细（即将推出）` 表格全部折叠收敛为页面底部单行状态卡片 `<UsageCompactStatus />`（`border: 1px dashed var(--sage-border); border-radius: var(--sage-radius); background: var(--sage-raised)`），诚实说明「线上套餐、账单发票与按任务消耗明细将在账号服务接入后开启」，把首屏焦距留给本地可算数据。

---

## 6. Zone 5 · 跨页静态视觉体系与文件合规规格（`ADR-0560` / `ADR-0575`）

### 6.1 三级海拔（Elevation）精确约束与样式清单

新建集中样式片段 `desktop/ui/styles-static-surface.ts`（`<= 250` 行，append 在 [styles.ts](../../apps/sage-shell/src/product/app/desktop/styles.ts) 风格链末或经 [styles-shell.ts](../../apps/sage-shell/src/product/app/desktop/styles-shell.ts) 汇总导出），并逐步清除旧表重复阴影：

| 海拔等级 | 视觉表现 | 严格适用组件白名单 / 禁止名单 |
| --- | --- | --- |
| **Level 0 · 画布层** | `background: var(--sage-canvas)`，无边框无阴影，仅用 `1px solid var(--sage-divider-hairline)` 分区 | 全局 `.product-surface`、`S001/S002` 主栏、页面背景 |
| **Level 1 · 静态内容容器** | `background: var(--sage-surface)` 或 `var(--sage-raised)`；`border: 1px solid var(--sage-border)`；**`box-shadow: none`** | `.workspace-create`、`.matter-section`、`.new-matter`、`.search-hit`、`.search-session`、`.search-form textarea`、`.settings-appearance fieldset`、`.settings-observed-card`、`.settings-observed-group ul`、`.settings-models-credential`、`.settings-models-list`、`.settings-notification-matrix`、`.usage-card`、`.suggestion-card`、`.activity-card`、`.sg-card`、`.plan-write`（仅 hover 时允许轻量背景/边框切换，如 `--sage-bubble` / `--sage-brand-border`，不再在 hover 叠阴影） |
| **Level 2 · 瞬态浮层与唯一聚焦舱** | `border: 1px solid var(--sage-border-tertiary)` + **`box-shadow: var(--sage-shadow)`** | 仅限 `.small-menu`、`.sg-dialog`、`.automation-dialog`、`.knowledge-dialog`、`.search-dialog`、`.sg-popover`、`.model-selector-menu`、`.sidebar-ws-hovercard`、`.scroll-bottom-pill`、`Composer`（仅在首页或输入聚焦态保留轻微景深） |

### 6.2 字号尺度与内容列宽全集对齐

1. **H1 尺度恢复**：新增并复用 `.sg-page-header h1 { font-size: 20px; line-height: 28px; font-weight: 600; color: var(--sage-ink); letter-spacing: -0.01em; }`；同步收敛 `.partition-header h1`、`.search-page h1`、`.experts-header h1`、`.sg-profile-hero h1`、`.extensions-page h1`、`.knowledge-page h1`、`.automation-page h1`、`.collaboration-page h1`、`.settings-pane h1` 至 `20px`；**仅保留** `.home-hero-title`（首页问候）与 `.first-run-panel h1`（登录/首次引导）为 `28px`。全部样式数值遵守 [DESIGN.md](../../apps/sage-shell/DESIGN.md)（7 级字号与 4 级圆角）及 [desktop-design-scale.spec.ts](../../apps/sage-shell/test/product-app/desktop-design-scale.spec.ts) 全零豁免。
2. **列宽全集对齐**：在 [styles-overhaul.ts](../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts#L125-L126) 的 `[data-content-width="standard"]` 与 `[data-content-width="wide"]` 补充 `.experts-page`、`.extensions-page`、`.collaboration-page` 与 `.notifications-page`，`standard` 统一定宽 `min(1040px, calc(100% - 56px))`（首页静息舱独立锁在 `780px`），`wide` 统一定宽 `min(1480px, calc(100% - 40px))`。
3. **弹窗入场动效收敛**：将 [styles-shell.ts](../../apps/sage-shell/src/product/app/desktop/styles-shell.ts#L74) `@keyframes sageDialogEnter` 从 `scale(0.8)` 改为 `from { opacity: 0; transform: translateY(4px) scale(0.97); } to { opacity: 1; transform: translateY(0) scale(1); }`，保留 `@media (prefers-reduced-motion: reduce)` 归 `0.01ms` 与 `sage-idle-render`（空闲 60 秒 `<= 2` 帧）。
4. **`ADR-0560` 目录与 800 行上线铁律**：
   - `desktop/` 顶层白名单禁止增文件，全部新建文件必须落位于 `MODULE_ROSTERS['product/app/desktop'].modules` 已登记子目录（`ui/`、`inbox/`、`matter/`、`settings/`、`experts/`、`knowledge/`）。
   - `desktop/ui/copy-catalog.ts` 收录本轮所有新增/修改文案常量；`styles.ts`、 `page.tsx`、`desktop-sidebar-shell.tsx` 等重构后文件行数严格低于 `800` 行（推荐目标 `< 720` 行）。
