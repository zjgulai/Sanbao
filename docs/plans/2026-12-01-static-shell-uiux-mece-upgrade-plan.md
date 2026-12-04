---
title: Sage.app 静态页面 UI/UX 全域 MECE 审计与架构兼容优化方案
doc_type: plan
module: sage-shell
topic: static-shell-uiux-mece-upgrade
status: accepted
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
---

# Sage.app 静态页面 UI/UX 全域 MECE 审计与架构兼容优化方案

- 日期：2026-12-01
- 决策：[ADR-0589](../adr/ADR-0589.md)，[决策记录](../notes/proposed/surface/2026-12-01-static-shell-uiux-mece-upgrade.md)
- 规范面（to-spec）：[静态页面 UI/UX 优化规格](../specs/2026-12-01-static-shell-uiux-mece-upgrade-spec.md)
- 执行票据（to-ticket）：[静态页面 UI/UX 优化执行票据](2026-12-01-static-shell-uiux-mece-upgrade-tickets.md)
- 协同与 MECE 分工：
  - 本方案只管辖 **Sage.app 全局壳层、左侧导航栏与全量静态业务页面**；
  - 动态执行与流式对话面归 [ADR-0585](../adr/ADR-0585.md)（[Chat-UI/UX 方案](2026-11-30-chat-ui-ux-dynamic-surface-plan.md)）；
  - Native Agent 运行治理由 [ADR-0586](../adr/ADR-0586.md) 管辖；
  - 「工作区」双视图页面由 [ADR-0587](../adr/ADR-0587.md)（[工作区优化方案](2026-11-30-workspace-page-ux-redesign-plan.md)）专责；
  - 外部 MCP 知识库接入与专家绑定由 [ADR-0588](../adr/ADR-0588.md)（[MCP 知识库方案](2026-12-01-mcp-external-kb-expert-binding-plan.md)）专责；
  - 严格遵守 [DESIGN.md](../../apps/sage-shell/DESIGN.md)、[ADR-0491](../adr/ADR-0491.md)、[ADR-0542](../adr/ADR-0542.md)、[ADR-0560](../adr/ADR-0560.md)、[ADR-0575](../adr/ADR-0575.md)。
- 边界声明：本方案仅产出规划、规格、票据、决策 Note 与 ADR 文档，**不改动任何源码、测试、`figma-final-surface-contract.json`、门禁脚本与 `$SAGE_ROOT`，不干扰并行后台会话**。

---

## 1. 全域 MECE 清单：19 Page + 15 设置 Pane + 首启 + 全局壳层（不重、不漏）

从用户首次双击打开 Sage.app 到日常任务调度、能力检索与设备设置，静态界面完整划分为 6 个 **互斥且穷尽（MECE）** 的空间域：

| 分区 | 纳管实体（全部已核对实码入口） | 本轮归属 (`ADR-0589`) vs 外部协作边界 |
| --- | --- | --- |
| **Zone 0 · 入口与全局壳层** | `S001` [login-page.tsx](../../apps/sage-shell/src/product/app/desktop/login-page.tsx)、`S002` [first-run-frame.tsx](../../apps/sage-shell/src/product/app/desktop/first-run-frame.tsx) + [onboarding-page.tsx](../../apps/sage-shell/src/product/app/desktop/settings/onboarding-page.tsx)；左侧导航栏 [desktop-sidebar-shell.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx)（含 `UsageEntry`、`AccountEntry`、工作区树）；顶栏 `.shell-topline`（`.shell-status` + 铃铛 + `<ReadStatus>`）；全局路由 `搜索`（`SearchOverlay`）与 `通知中心`（[notification-center-page.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/notification-center-page.tsx)） | **由本轮负责**：重塑「工作 / 资源」两分类侧栏 IA、去除顶栏重复状态条、收敛全局搜索与通知头尾。 |
| **Zone 1 · 首页任务启动静息态** | `Page = '新任务'` 未发起会话时的静息首屏：[desktop-home-content.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx)（问候语、API Key 引导卡、开工确认卡、试试这些、待处理/进行中与恢复芯片）与静息态 `Composer` 外框 | **由本轮负责静息首屏**：居中聚焦、合并重复事项入口、降噪开工卡；点发送后进入动态会话层（交还 [ADR-0585](../adr/ADR-0585.md)）。 |
| **Zone 2 · 工作流静态清单页** | `Page = '收件' \| '进行中' \| '成果'`（[matter-partition-page.tsx](../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx)）、`Page = '全部任务'`（[all-tasks-page.tsx](../../apps/sage-shell/src/product/app/desktop/session/all-tasks-page.tsx)）、`Page = '协作'`（[collaboration-page.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/collaboration-page.tsx)）｜注：`Page = '工作区'` 归 [ADR-0587](../adr/ADR-0587.md) | **由本轮负责 5 个工作清单入口**（零碰工作区页）：收件前置待办决策并收起渠道接入抽屉、成果拆双 Tab、全部任务与孤儿「协作」融合、统一 `TaskRow`。 |
| **Zone 3 · 能力与资源目录页** | `Page = '专家' \| '专家团队' \| '专家协作网络' \| '新建专家' \| '编排视图'`（[experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx) 等）、`Page = '知识中心'`（[observed-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx)）、`Page = '自动化'`、`Page = '扩展'`（[monitor-and-search-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx) 与市场页） | **由本轮统一目录页壳层与交互流**：统一 `PageHeader` 与筛选栏、删专家死卡与二次弹窗；MCP 表单与个人知识库组件内容由 [ADR-0588](../adr/ADR-0588.md) 注入插槽。 |
| **Zone 4 · 设置中心与用量账单** | `Page = '账号与设置'` 全部 15 个 Pane（[settings-view.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx)）与 `Page = '用量与账单'`（[usage-billing-page.tsx](../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx)） | **由本轮精简信息架构**：设置导航从 5 组（含仅 1 项「编码」）收口为 3 组 + 折叠企业组；用量页突出真实本地花费与上下文、收敛未开放空表。 |
| **Zone 5 · 跨页静态视觉基座** | [DESIGN.md](../../apps/sage-shell/DESIGN.md)、[theme-tokens.ts](../../apps/sage-shell/src/product/theme-tokens.ts) 及 [styles.ts](../../apps/sage-shell/src/product/app/desktop/styles.ts)、[styles-overhaul.ts](../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts)、[styles-shell.ts](../../apps/sage-shell/src/product/app/desktop/styles-shell.ts)、[styles-lifecycle.ts](../../apps/sage-shell/src/product/app/desktop/styles-lifecycle.ts)、[styles-ui.ts](../../apps/sage-shell/src/product/app/desktop/styles-ui.ts) | **由本轮统一美学基准**：清除普通静态卡片 `box-shadow` 叠层、统一 `H1 = 20px`（首页/首启留 `28px`）、对齐内容列宽、收敛弹窗动效。 |

---

## 2. 顶级用户思维与专业审美审计：六大实码问题

### 2.1 导航认知断裂：用户熟悉的「两分类」被拍平与割裂
- **实码事实**：[ADR-0491](../adr/ADR-0491.md#L32) D4 已验证过用户心智最清晰的三段两类结构（全局搜索；**工作**：`进行中 / 收件 / 成果`；**资源**：`专家 / 知识中心 / 扩展 / 自动化`）。后续为迁就 [figma-final-surface-contract.json](../../docs/specs/2026-11-09-figma-final-surface-contract.json#L25-L29) 改为 `['搜索', '专家', '知识中心', '扩展', '收件', '成果', '自动化']` 平铺，`进行中` 被单独打散至分隔线下方。
- **用户体验损害**：主操作区把「找资源（专家/知识/扩展）」插在「工作生命周期（收件/成果）」之前，且同属任务态的 `进行中` 孤悬于底部，甚至出现 [desktop-sidebar-shell.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx#L15-L27) 注释仍写着「工作 / 资源分组」而实际未分组的自相矛盾状态。

### 2.2 全站静态视觉体系三重漂移：阴影过重、标题尺度不一致、切页宽度跳动
- **56 处阴影滥用**：跨 6 份样式表实测存在 `56` 处 `box-shadow: var(--sage-shadow)`；普通静态卡（`.workspace-create`、`.matter-section`、`.settings-appearance fieldset`、`.settings-models-list`、`.search-hit`）普遍叠加 `1px border + box-shadow`，违背 [DESIGN.md](../../apps/sage-shell/DESIGN.md#L77) 克制原则，让页面显得「纸壳堆叠」。
- **10+ 页 H1 字号违背 `DESIGN.md`**：[DESIGN.md](../../apps/sage-shell/DESIGN.md#L34-L41) 明确页面标题为 `20px`、仅首页问候与首启标题为 `28px`；实码中 `partition-header h1`、`workspace-page h1`、`experts-header h1`、`extensions-page h1`、`knowledge-page h1` 等全部写死 `28px`，导致页面主标题压迫副标题与内容主体，而 [styles-ui.ts](../../apps/sage-shell/src/product/app/desktop/styles-ui.ts#L56-L61) 预制的标准 `.sg-page-header`（`20px`）闲置未用。
- **切页列宽跳动与过激入场**：[styles-overhaul.ts](../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts#L125-L126) 的 `[data-content-width="standard|wide"]` 漏写 `.experts-page` 与 `.extensions-page`，导致用户在导航栏点击「知识中心 → 专家」时整屏突然缩放变宽；[styles-shell.ts](../../apps/sage-shell/src/product/app/desktop/styles-shell.ts#L74) `sageDialogEnter` 从 `scale(0.8)` 弹出，视觉突兀。

### 2.3 顶栏与首页首屏：状态重复与注意分散
- **双份服务状态条**：[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx#L513-L533) 同时渲染右上角 `.shell-status`（`已连接`）与整宽 `<ReadStatus>`（`服务状态：已连接` + `重试`），正常就绪态白白吃掉首屏顶部 `56px` 垂直空间。
- **首页信息重复堆叠**：[desktop-home-content.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx#L130-L223) 最多堆 7 层区块，且 `.workspace-chips` 里的「继续：xxx」芯片与紧邻的「需要你处理」「进行中」列表重复同一批活跃任务；大屏 `>= 1120px` 下被拉宽至 `960px`，削弱聚焦感。
- **一级页冗余导航按钮**：`收件`、`进行中`、`成果`、`通知中心`、`用量与账单` 5 个页面均在右上角重复放了一枚「返回任务输入」，和常驻侧栏顶部的「新任务 `⌘N`」完全重功能。

### 2.4 工作流清单主次倒置与「协作」页孤岛
- [matter-partition-page.tsx](../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx#L178-L180) 在 `收件` 页顶部先塞入 `InboxMessagesSection` 与 `InboxChannelsSection`（飞书/企微渠道参数与凭据），把真正需要老板拍板的「需要我决定」待办队列推到首屏下方，违背 [ADR-0542](../adr/ADR-0542.md) Q9。
- `成果` 页把待验收列表与 5 类资产库垂直拼成一张长页。
- 709 行的 [collaboration-page.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/collaboration-page.tsx) 无任何侧栏直达入口，仅在 [all-tasks-page.tsx](../../apps/sage-shell/src/product/app/desktop/session/all-tasks-page.tsx#L323) 底部保留按钮，存在感接近零。

### 2.5 能力目录页「死卡」、二次弹窗与 4 套并行页头
- [experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx#L394-L448) 顶部浪费约 `190px` 放了一张不可点击的 `.usage-card`（`不确定找谁？先找 Sage 助手`）、目录说明条和数量统计行；且点「新建专家」必须先开一个仅含「前往向导」的小气泡再点一次，体验阻滞。
- 专家、知识中心、扩展、自动化 4 个相邻能力页各自写了 4 套不同样式类与间距的页头工具区。

### 2.6 设置分组研发味重、用量页大面积空占位与 800 行架构临界
- [settings-view.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx#L490-L517) 出现仅有「安全」1 个菜单的「编码」组；底部 `UsageEntry` 与 `AccountEntry` 浮层重复呈现相同未开放的「套餐额度（暂未开通）」文案。
- [usage-billing-page.tsx](../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx#L148-L206) 渲染 2 张未开放占位卡与一张毫无数据的「按任务明细（即将推出）」4 列表格，反而淹没了真实可用的本地消费预估与上下文压力读数。
- [styles.ts](../../apps/sage-shell/src/product/app/desktop/styles.ts)（`793/800`）、[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx)（`795/800`）、[desktop-sidebar-shell.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx)（`767/800`）已触及 `ADR-0560` 800 行上线临界。

---

## 3. 目标设计蓝图（MECE 架构图与逐域方案）

```mermaid
flowchart TB
  subgraph SB["左侧导航栏 256px / 52px（Zone 0）"]
    T0["新任务 (⌘N) + 全局搜索 (⌘K)"]
    G1["类别 1 · 工作：进行中 · 收件 · 成果"]
    G2["类别 2 · 资源：专家 · 知识中心 · 扩展 · 自动化"]
    WST["工作区树（ADR-0587）+ 全部任务（含项目与工单 Tab）"]
    BOT["底部：用量 · 账号与设置"]
    T0 --> G1 --> G2 --> WST --> BOT
  end

  subgraph MAIN["主画布标准化静态美学（Zone 5: H1=20px · 静态卡零阴影）"]
    Z1["Zone 1 首页：760–800px 聚焦任务舱（ready态隐ReadStatus）"]
    Z2["Zone 2 工作流清单：收件(抽屉收渠道) / 成果(双Tab) / 全部任务(收编协作)"]
    Z3["Zone 3 能力目录：统一 PageHeader · 删死卡与二次确认（含 ADR-0588 插槽）"]
    Z4["Zone 4 治理与设置：3 组卖家语义分组 + 折叠企业 · 用量聚焦本地数据"]
  end
```

### 3.1 Zone 0：恢复两分类左侧导航栏与全球壳层收敛
1. **两分类精确结构**：
   - 顶部主动作与快检：`新任务（⌘N）`、`搜索（⌘K）`。
   - **类别 1 · 工作**（对应用户每日跟进节奏）：`进行中`（含活跃数量角标）、`收件`（含待决定角标）、`成果`。
   - **类别 2 · 资源**（对应完成任务所需的生产要素）：`专家`、`知识中心`、`扩展`、`自动化`。
   - 分隔线下方：**工作区**（按工作区分组的任务树 + 行内编辑/新建入口，与 `ADR-0587` 协同直达对应工作台）与 **全部任务**。
   - 底部：移除 `UsageEntry` 浮层内的未开放套餐空占位，仅呈现真实上下文/Token 运行监控 +「查看用量与账单」；`AccountEntry` 专注身份/快捷外观/检查更新/关于与设置。
2. **契约与门禁同步原则**：[figma-final-surface-contract.json](../../docs/specs/2026-11-09-figma-final-surface-contract.json) 与 [figma-surface-alignment.mjs](../../scripts/gates/figma-surface-alignment.mjs) 必须在 Phase B `SUI-05` **与侧栏 TSX 改造同一次提交更新**，严禁预先改契约。
3. **顶栏与 `<ReadStatus>`**：仅保留右上角 `.shell-status` 轻胶囊与「通知中心」铃铛；`<ReadStatus>` 仅在 `state.kind` 为 `loading` / `blocked` / `unavailable` 时展开整行错误恢复条，`ready` 态完全收起，净省首屏 `56px`。

### 3.2 Zone 1：首页聚焦任务舱
- 静息态居中聚焦宽度收口至 `760–800px`（对齐 `Chat` 首屏视觉焦点）。
- 消除与下方清单重复的「继续：xxx」气泡条，把 `需要你处理` 与 `进行中` 合并为统一紧凑的 **「待关注事项」** 分区卡片（优先显示待决定项，右侧提供直达各分区的筛选链）。
- 开工确认卡默认首屏仅展示目标、交付物、责任方与开始按钮，7 段 AI 草稿计划默认折叠为「查看 AI 执行计划草案（7 项）」按需展开。

### 3.3 Zone 2：工作流清单与孤儿页归位
- **`收件` 页**：首屏主列 100% 让位给「需要我决定」待办队列；飞书/企微 `InboxChannelsSection` 与渠道消息绑定台账收敛进顶栏右上角 `渠道接入` 次按钮滑出抽屉/子视图（对齐 `ADR-0542` Q9）。
- **`成果` 页**：用分段标签页拆为 `待验收事项`（默认）与 `产物资产库`，消除长页混排。
- **`全部任务` + 孤儿 `协作` 页融合**：保留「事项」全生命周期表与「项目与工单」双 Tab（复用 [collaboration-page.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/collaboration-page.tsx) 原有全部读写路由与诚实降级契约，同时保留 `⌘K` 搜索直达 `协作` 的向后兼容别名）。
- 删除 `收件 / 进行中 / 成果 / 通知中心 / 用量与账单` 页头多余的「返回任务输入」按钮。

### 3.4 Zone 3：能力目录规范化（专家 / 知识 / 扩展 / 自动化）
- 四页共用新抽离的 `ui/page-header.tsx`：统一 `20px` 标题 + 计数胶囊 + 单行副标题 + 右侧单一实心主动作 + 次动作（搜索框与筛选统一归于二级工具行）。
- `专家` 页清理：删除无任何交互的 `Sage 助手` 卡片，改为副标题旁「不确定找谁？去问 Sage 助手」轻链接（点击跳转首页/新任务草稿）；长段说明收编入单行副标题或信息弹窗；点「新建专家」直达 7 步向导，取消二次 `.sg-popover`。
- 在详情页与扩展/知识列表为 [ADR-0588](../adr/ADR-0588.md) 预留干净挂载插槽，互不耦合样式。

### 3.5 Zone 4：设置中心（3 组卖家语义）与用量聚焦
- `设置` 导航重整（保留全部 15 个 Pane 与搜索关键词、`initialPane` 深链零回归）：
  1. `个人与外观`：个人资料、外观与显示、快捷键、通知；
  2. `能力与安全`：模型、记忆、扩展管理、工具目录、安全；
  3. `系统与支持`：关于 Sage、帮助与诊断；
  4. `企业管理`（默认折叠，附 `即将支持` 标）：成员与部门、企业额度、策略与审计、办理离职。
- `用量与账单` 页：上方 3 列对齐卡片展示真实可算能力（本轮上下文窗口占比、额度告警阈值、本地花费预估矩阵），底部用 1 条紧凑状态横幅概括「在线套餐、账单发票与按任务消耗明细即将推出」，撤掉 4 列全空占位表。

### 3.6 Zone 5：全站视觉海拔、字号尺与 CSS 模块化
- **三级海拔体系**：
  - Level 0：页面主画布（`var(--sage-canvas)`，全平）。
  - Level 1：静态内容卡片/表单/表格容器（`1px solid var(--sage-border)` 或微差 `var(--sage-raised)`，**零 `box-shadow`**）。
  - Level 2：仅浮出层（Dropdown/Menu/Modal/Popover/Tooltip/Toast/Hovercard/聚焦 Composer/浮动回底胶囊）使用 `var(--sage-shadow)`。
- **标题字号收敛**：所有功能页 `h1` 统一为 `20px`（`line-height: 28px; font-weight: 600`），仅首页问候与首启保持 `28px`。
- **内容宽度对齐**：所有一级内容页（包含此前遗漏的 `.experts-page`、`.extensions-page` 与 `.collaboration-page`）统一受 `[data-content-width="standard|wide"]` 约束，切换页面零宽度跳动。
- **动效收敛**：`sageDialogEnter` 改为 `0.97→1` 配合 `4px` 上浮，保留 `prefers-reduced-motion` 归零与 60 秒零空闲帧。

---

## 4. 两阶段排期与并行避让

为避免与并行后台会话、`ADR-0587`（工作区）与 `ADR-0588`（MCP 知识库）发生文件锁点冲突，所有改动切成互不踩踏的两阶段：

- **Phase A（`SUI-01`–`SUI-04` · 零冲突预制，随时并行）**：全部新增组件与纯模块落位于 `MODULE_ROSTERS` 已登记子目录（`desktop/ui/`、`desktop/inbox/`、`desktop/matter/`、`desktop/settings/`），**零触碰** `desktop-sidebar-shell.tsx`、`page.tsx`、`styles.ts`、`styles-overhaul.ts`、`figma-final-surface-contract.json`。
- **Phase B（`SUI-05`–`SUI-10` · 并行收口后顺序推进）**：
  - **第一切片（最高优）`SUI-05`**：落地左侧导航栏两分类 + 同步更新 `figma-final-surface-contract.json` 与 `figma-surface-alignment.mjs` + 隐藏就绪态 `<ReadStatus>` + 去重恢复卡片与浮层文案；
  - 随后顺序交付 `SUI-06`（Zone 5 静态样式全站收敛）、`SUI-07`（Zone 1 首页聚焦与确认卡折叠）、`SUI-08`（Zone 2 清单重构与孤儿协作融合）、`SUI-09`（Zone 3/4 目录、设置 3 组与用量聚焦）、`SUI-10`（全量 `6` 风格 × 亮暗 × `800/1024/1440px` × `comfortable/compact` 回归探针验收）。
