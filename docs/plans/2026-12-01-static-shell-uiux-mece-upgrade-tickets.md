---
title: Sage.app 静态页面 UI/UX 全域 MECE 优化执行票据（SUI-01–SUI-10）
doc_type: workflow
module: sage-shell
topic: static-shell-uiux-mece-upgrade-tickets
status: stable
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
---

# Sage.app 静态页面 UI/UX 全域 MECE 优化执行票据

- 日期：2026-12-01
- 状态：stable（架构裁决见 [ADR-0589](../adr/ADR-0589.md)；按「先不改动源码、等待并行后台会话结束」原则保持待开工状态）。
- 决策：[ADR-0589](../adr/ADR-0589.md)，[决策记录](../notes/proposed/surface/2026-12-01-static-shell-uiux-mece-upgrade.md)。
- 方案面：[优化方案](2026-12-01-static-shell-uiux-mece-upgrade-plan.md)。
- 规范面：[规格文档](../specs/2026-12-01-static-shell-uiux-mece-upgrade-spec.md)（下文简称「规格 §x」）。
- 路径缩写：`D/` = `apps/sage-shell/src/product/app/desktop/`；`T/` = `apps/sage-shell/test/`；`G/` = `scripts/gates/`。

---

## 0. 执行总纲、并行锁点与 `MODULE_ROSTERS` 合规边界

> `ADR-0560` 锁死了 `desktop/` 顶层文件名白名单，因此**所有 Phase A 新建组件一律置于 `MODULE_ROSTERS` 已登记子目录**（`D/ui/`、`D/inbox/`、`D/matter/`、`D/settings/`），禁止新增顶层文件。同时 `page.tsx`（795/800）与 `main/index.ts`（1617/1680）余量逼近上限，凡 Phase B（如 `SUI-05`、`SUI-07`、`SUI-08`）需扩展编排或路由接线时，必须先把新增辅助回调与子路由状态拆入独立子模块（`D/ui/`、`D/matter/` 或 `main/main-*-wiring.ts`），确保单文件始终 `< 800` / `< 1680` 行。

| 票据 | 阶段 | 覆盖 MECE 域 | 前置依赖 | 并行锁点 / 规避边界 | 改动范围（链接 = 既有文件；反引号 = 新建文件） | 核心验收 |
| --- | --- | --- | --- | --- | --- | --- |
| `SUI-01` | Phase A（`done`） | Zone 0/3/5 | 无 | **无锁冲突**（不碰 `desktop-sidebar-shell.tsx`、`page.tsx`、`styles.ts`、`figma-final-surface-contract.json`） | `D/ui/page-header.tsx`、`D/ui/task-row.tsx`、`D/ui/sidebar-nav-groups.tsx`、`T/product-app/desktop-static-primitives.spec.tsx` | 组件单测覆盖 `PageHeader` `20px` 标题/计数/动作与两分类导航结构键盘可达性 |
| `SUI-02` | Phase A（`done`） | Zone 5 | 无 | **无锁冲突**（独立 CSS 分片与单测） | `D/ui/styles-static-surface.ts`、`T/product-app/desktop-static-surface-scale.spec.ts` | 静态扫描断定仅包含 4px 栅格、零新颜色字面量、Level 1 无 `box-shadow`、`20px` 尺度 |
| `SUI-03` | Phase A（`done`） | Zone 1/2 | 无 | **无锁冲突**（独立业务组装子组件） | `D/matter/home-attention-card.tsx`、`D/inbox/inbox-channels-drawer.tsx`、`T/product-app/desktop-home-inbox-components.spec.tsx` | 单测覆盖「待关注事项」优先级排序、抽屉收起/展开焦点返回 |
| `SUI-04` | Phase A（`done`） | Zone 4 | 无 | **无锁冲突**（只抽配置与状态子模块，不改 `settings-view.tsx` 主文件） | `D/settings/settings-nav-schema.ts`、`D/settings/usage-compact-status.tsx`、`T/product-app/desktop-settings-nav-schema.spec.ts` | 单测断言新 3+1 分组完整涵盖全部 15 个 `SettingsPane` 无遗漏、关键词与 `initialPane` 兼容 |
| `SUI-05` | Phase B（`done`） | **Zone 0（首切片）** | `SUI-01` + 并行收口 | **占 `desktop-sidebar-shell.tsx` 与门禁契约原子窗口** | [desktop-sidebar-shell.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx)、[sidebar-usage-entry.tsx](../../apps/sage-shell/src/product/app/desktop/ui/sidebar-usage-entry.tsx)、[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx)、[figma-final-surface-contract.json](../specs/2026-11-09-figma-final-surface-contract.json)、[figma-surface-alignment.mjs](../../scripts/gates/figma-surface-alignment.mjs)、[figma-surface-alignment.test.mjs](../../scripts/gates/figma-surface-alignment.test.mjs)、[copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts) | `figma-surface-alignment` + `figma-surface-alignment.test` + `860px` 窄轨与 `ReadStatus` `ready` 隐身实测 PASS（[ADR-0594](../adr/ADR-0594.md)） |
| `SUI-06` | Phase B（`done`） | Zone 5 | `SUI-02`, `SUI-05` | 避让工作区 `styles-workspace.ts` 与 MCP `styles-mcp.ts` | [styles.ts](../../apps/sage-shell/src/product/app/desktop/styles.ts)、[styles-overhaul.ts](../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts)、[styles-shell.ts](../../apps/sage-shell/src/product/app/desktop/styles-shell.ts)、[styles-lifecycle.ts](../../apps/sage-shell/src/product/app/desktop/styles-lifecycle.ts)、[css-comment-strip.mjs](../../apps/sage-shell/scripts/css-comment-strip.mjs) | [desktop-design-scale.spec.ts](../../apps/sage-shell/test/product-app/desktop-design-scale.spec.ts) 全零违例；所有样式文件 `< 800` 行；普通卡片零 `box-shadow`；构建产物 `<= 5,495,000` 字节（[ADR-0594](../adr/ADR-0594.md)） |
| `SUI-07` | Phase B（`done`） | Zone 1 | `SUI-03`, `SUI-05`, `SUI-06` | 与 [ADR-0588](2026-12-01-mcp-external-kb-expert-binding-tickets.md) `MKB-09` Composer 错峰串行 | [desktop-home-content.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx)、[home-matter-sections.ts](../../apps/sage-shell/src/product/app/desktop/matter/home-matter-sections.ts)、[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx) | 首页列宽 `780px`、无重复恢复芯片、`HomeAttentionCard` 融合待关注项、7 段计划折叠后首屏主行动完全可见、`requiredHomeTokens` 全保活（[ADR-0595](../adr/ADR-0595.md)） |
| `SUI-08` | Phase B（`done`） | Zone 2 | `SUI-01`, `SUI-03`, `SUI-06` | 不碰 [workspace-and-matter-pages.tsx](../../apps/sage-shell/src/product/app/desktop/workspace/workspace-and-matter-pages.tsx)（归 `ADR-0587`） | [matter-partition-page.tsx](../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx)、[all-tasks-page.tsx](../../apps/sage-shell/src/product/app/desktop/session/all-tasks-page.tsx)、[all-tasks-entry.tsx](../../apps/sage-shell/src/product/app/desktop/session/all-tasks-entry.tsx)、[notification-center-page.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/notification-center-page.tsx)、[usage-billing-page.tsx](../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx)、[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx) | 收件首屏直出待办＋抽屉化渠道配置、成果双 Tab、全部任务含「项目与工单」且 `'协作'` 跳转兼容、5 页无冗余返回钮（[ADR-0595](../adr/ADR-0595.md)） |
| `SUI-09` | Phase B（`done`） | Zone 3/4 | `SUI-01`, `SUI-04`, `SUI-06` | 与 `MKB-09` 协调 `experts.tsx` / `observed-pages.tsx` 修改顺序 | [experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx)、[expert-profile-view.tsx](../../apps/sage-shell/src/product/app/desktop/experts/expert-profile-view.tsx)、[observed-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx)、[monitor-and-search-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx)、[settings-view.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx)、[usage-billing-page.tsx](../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx) | 专家页无助手死卡与二次弹窗（`experts.tsx` 降至 `314` 行 `< 520`）；4 页统一 `PageHeader` + `.sg-toolbar`；设置 3+1 分组全达；用量页零空 4 列表格（[ADR-0596](../adr/ADR-0596.md)） |
| `SUI-10` | Phase B（`done`） | **全应用总验** | `SUI-05`–`SUI-09` | 全门禁与多风格全视口最终收口 | [DESIGN.md](../../apps/sage-shell/DESIGN.md)、[capture-sui10-wsx09-visual.mjs](../../apps/sage-shell/scripts/capture-sui10-wsx09-visual.mjs)、[desktop-copy-voice.spec.ts](../../apps/sage-shell/test/product-app/desktop-copy-voice.spec.ts) 等回归探针 | `pnpm run gate:full`（`67/67`）＋ [capture-sui10-wsx09-visual.mjs](../../apps/sage-shell/scripts/capture-sui10-wsx09-visual.mjs) `72` 单元 / `864` 页次 / `90` 设置面板检查 / `6` 二级页实跑 PASS（[ADR-0598](../adr/ADR-0598.md)） |

---

## 1. Phase A 票据详单（已全部完成 · Wave 2B 第五批落地）

### `SUI-01` · 统一静态页原语：`PageHeader`、`TaskRow` 与 `SidebarNavGroups`（`done`）

- **状态**：`done`（2026-12-01 Wave 2B 第五批落地：新建 `ui/page-header.tsx`、`ui/task-row.tsx`、`ui/sidebar-nav-groups.tsx` 与单测，4/4 用例通过）。
- **目标**：预制跨页统一页头组件（消除 4 套并行页头与 `28px` 尺度漂移）、工作流统一任务行组件与侧栏两分类分组列表组件。
- **文件范围**：
  - 新增 `apps/sage-shell/src/product/app/desktop/ui/page-header.tsx`（导出的 props 接口命名为 `DesktopPageHeaderProps`，避免与 `settings/display.tsx` `PageHeaderProps` 跨文件重名）
  - 新增 `apps/sage-shell/src/product/app/desktop/ui/task-row.tsx`
  - 新增 `apps/sage-shell/src/product/app/desktop/ui/sidebar-nav-groups.tsx`
  - 新增 `apps/sage-shell/test/product-app/desktop-static-primitives.spec.tsx`
- **具体改动**：
  1. `page-header.tsx`：实现规格 §4 的 `DesktopPageHeaderProps`，内置 `20px` `h1`、可选计数标签、单行卖家化副标题、可选左上返回面包屑、右侧唯一实心主动作 + 次动作容器。
  2. `task-row.tsx`：抽离统一任务列表行渲染（单行加粗标题 + 最多 3 枚精简胶囊 + 次行工作区与 `formatRelativeTime` + `flex-shrink: 0` 右侧操作按钮，完整保留 `button` 全行激活与 `disabled` 不可进入态）。
  3. `sidebar-nav-groups.tsx`：接收只读 `items`（含 `group: null | 'work' | 'resources'`）并严格按 `搜索` → `.sidebar-group-label` 「工作」（3 项）→ `.sidebar-group-label` 「资源」（4 项）输出语义分组与 `aria-current="page"`。
- **Red/Green 与验收**：`desktop-static-primitives.spec.tsx` 验证分组标题渲染、徽标数字、`PageHeader` 单一实心按钮语义及 `TaskRow` 键盘/点击激活。
- **回滚边界**：未挂主壳前可整体回删，不影响现网。

---

### `SUI-02` · 静态表面视觉规范分片样式 `styles-static-surface.ts`（`done`）

- **状态**：`done`（2026-12-01 Wave 2B 第五批落地：新建 `ui/styles-static-surface.ts` 并纳入 `theme-tokens.spec.ts` 与 `desktop-design-scale.spec.ts` 校验）。
- **目标**：在不改动 `styles.ts`（`793/800` 行）的前提下预制全站 Level 0/1/2 海拔收敛、统一 `20px` 页头、全集 `[data-content-width]` 与微幅 `sageDialogEnter` CSS 覆写层。
- **文件范围**：
  - 新增 `apps/sage-shell/src/product/app/desktop/ui/styles-static-surface.ts`
  - 新增 `apps/sage-shell/test/product-app/desktop-static-surface-scale.spec.ts`
- **具体改动**：
  1. 显式清零规格 §6.1 列举的全部 Level 1 静态卡片/表单/表格容器 `box-shadow: none`（仅 Level 2 浮层与聚焦 Composer 保留 `var(--sage-shadow)`）。
  2. 将统一页头 `.sg-page-header h1`、`.partition-header h1` 等收敛至 `font-size: 20px; line-height: 28px; font-weight: 600`（首页 `.home-hero-title` 与首启 `.first-run-panel h1` 不覆盖，保持 `28px`）。
  3. 覆盖 `[data-content-width="standard|wide"]` 统一包含 `.experts-page`、`.extensions-page`、`.collaboration-page`、`.notifications-page`。
  4. 收敛首页静息态居中聚焦槽宽度为 `min(780px, calc(100% - 56px))` 与轻量 `@keyframes sageDialogEnter`（`translateY(4px) scale(0.97) → translateY(0) scale(1)`）。
- **Red/Green 与验收**：静态测试断言 `styles-static-surface.ts` 零字面十六进制/RGB 颜色、零 `box-shadow` 应用于普通静态卡片类、全部间距为 `4px` 倍数、仅使用 `DESIGN.md` 字号与圆角阶梯、文件行数 `< 260`。

---

### `SUI-03` · 「待关注事项」首页整合卡与「收件渠道接入」抽屉组件（`done`）

- **状态**：`done`（2026-12-01 Wave 2B 第五批落地：新建 `matter/home-attention-card.tsx` 与 `inbox/inbox-channels-drawer.tsx`，3/3 用例通过）。
- **目标**：预先封装好替代首页重复芯片+双清单的 `HomeAttentionCard`，以及把飞书/企微配置从 `收件` 首屏解耦出来的 `InboxChannelsDrawer`。
- **文件范围**：
  - 新增 `apps/sage-shell/src/product/app/desktop/matter/home-attention-card.tsx`
  - 新增 `apps/sage-shell/src/product/app/desktop/inbox/inbox-channels-drawer.tsx`
  - 新增 `apps/sage-shell/test/product-app/desktop-home-inbox-components.spec.tsx`
- **具体改动**：
  1. `home-attention-card.tsx`：合并 `needsAction`（琥珀优先，附触发原因）与 `inProgress`（蓝点），按优先级取 Top 4；当两部分总数均为 `0` 时返回 `null`；头部给出真实计数与直达 `查看待处理` / `查看进行中`。
  2. `inbox-channels-drawer.tsx`：封装模态/侧滑抽屉，内置 [Modal](../../apps/sage-shell/src/product/app/desktop/ui/dialog.tsx) 焦点闭环与 `Esc` 归还焦点，内部无缝承载 [InboxMessagesSection](../../apps/sage-shell/src/product/app/desktop/inbox/inbox-messages-section.tsx) 与 [InboxChannelsSection](../../apps/sage-shell/src/product/app/desktop/inbox/inbox-channels-section.tsx)。
- **Red/Green 与验收**：单测验证零事项隐藏、排序置顶与抽屉打开/ESC 关闭后焦点回到「渠道接入」按钮。

---

### `SUI-04` · 设置中心 `3+1` 分组配置与用量页面紧凑状态条（`done`）

- **状态**：`done`（2026-12-01 Wave 2B 第五批落地：新建 `settings/settings-nav-schema.ts` 与 `settings/usage-compact-status.tsx`，3/3 用例通过）。
- **目标**：把偏研发且碎片化的 5 组设置菜单重构为 `3+1` 卖家语义配置表，并用紧凑状态横幅替代用量页空占 4 列表格。
- **文件范围**：
  - 新增 `apps/sage-shell/src/product/app/desktop/settings/settings-nav-schema.ts`（导出 `SettingsNavPaneId`，避免与 `settings-view.tsx` `SettingsPane` 跨文件重名）
  - 新增 `apps/sage-shell/src/product/app/desktop/settings/usage-compact-status.tsx`
  - 新增 `apps/sage-shell/test/product-app/desktop-settings-nav-schema.spec.ts`
- **具体改动**：
  1. `settings-nav-schema.ts` 导出 `SETTINGS_NAV_GROUPS`（`个人与外观` / `能力与安全` / `系统与支持` / `企业管理`）、`SETTINGS_PANES`（15 项完整对应）与优化的中文关键词检索字典。
  2. `usage-compact-status.tsx` 导出单一结构化只读横幅组件，接收 `usage` 状态真实渲染（`available` 时展示配额摘要，`unavailable` 或暂未开通时渲染 1 行紧凑诚实声明，替代两张占位卡+4 列空表格）。
- **Red/Green 与验收**：单测验证 15 个 `SettingsPane` key 100% 在新分组内且无重复、无遗漏、关键词搜索全命中。

---

## 2. Phase B 票据详单（并行会话收口后按序执行）

### `SUI-05` · 第一切片：左侧导航栏两分类 IA、契约与门禁同批升级、顶栏状态去重（`done`）

- **状态**：`done`（2026-12-01 Wave 2D 第一批落地，[ADR-0594](../adr/ADR-0594.md) D1；[UsageEntry](../../apps/sage-shell/src/product/app/desktop/ui/sidebar-usage-entry.tsx) 已抽入 `desktop/ui/` 使主文件降至 `702` 行）。

- **前置**：`SUI-01` 完成且并行会话收口。
- **锁点**：`desktop-sidebar-shell.tsx`（767 行，须用 `sidebar-nav-groups.tsx` 压降至 `< 720` 行）+ **契约门禁原子锁**（[figma-final-surface-contract.json](../../docs/specs/2026-11-09-figma-final-surface-contract.json) + [figma-surface-alignment.mjs](../../scripts/gates/figma-surface-alignment.mjs)）。
- **具体改动**：
  1. 更新 [desktop-sidebar-shell.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx)：`navigation` 重排为规格 §1.1 的 8 项两分类（`搜索`；**工作**：`进行中 / 收件 / 成果`；**资源**：`专家 / 知识中心 / 扩展 / 自动化`），接入 `sidebar-nav-groups.tsx`，删除分隔线下冗余 `进行中` 行；收敛 `UsageEntry` 与 `AccountEntry` 重复的未开通套餐提示。
  2. 更新 [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx#L533) 与 `ReadStatus`：`state.kind === 'read'`（服务正常 `ready`）时隐藏整宽 `<ReadStatus>`（保留 `.shell-topline` 唯一轻胶囊与铃铛），仅 `loading` / `blocked` / `unavailable` 展示恢复条。
  3. **同提交升级** [figma-final-surface-contract.json](../../docs/specs/2026-11-09-figma-final-surface-contract.json)（`sidebar.navigation`、`sidebar.groups`、`sidebar.belowDivider`、`authority`）与 [figma-surface-alignment.mjs](../../scripts/gates/figma-surface-alignment.mjs)（新增 `group` 归属双向断言）及 [figma-surface-alignment.test.mjs](../../scripts/gates/figma-surface-alignment.test.mjs)。
  4. 收录新增侧栏组标签至 [copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts)。
- **验收**：`node --test scripts/gates/figma-surface-alignment.test.mjs` 与 `figma-surface-alignment` 门禁 PASS；`desktop-sidebar-shell.tsx < 750` 行；`860px` 窄轨 `⌘\` 与 `ready` 隐身单测全绿。

---

### `SUI-06` · 全站静态视觉体系收敛（Zone 5 样式表落地，`done`）

- **状态**：`done`（2026-12-01 Wave 2D 第一批落地，[ADR-0594](../adr/ADR-0594.md) D2；同步启用 [css-comment-strip.mjs](../../apps/sage-shell/scripts/css-comment-strip.mjs) 静态 CSS 构建期压缩以维持 `<= 5,495,000` 字节渲染包预算）。

- **前置**：`SUI-02`、`SUI-05`。
- **具体改动**：
  1. 在 [styles-shell.ts](../../apps/sage-shell/src/product/app/desktop/styles-shell.ts) 或 [styles.ts](../../apps/sage-shell/src/product/app/desktop/styles.ts) 末尾引入 `SAGE_DESKTOP_STATIC_SURFACE_CSS`（来自 `ui/styles-static-surface.ts`，保持 `styles.ts < 800` 行，同步删除已由 `styles-static-surface.ts` 接管的 30+ 处静态卡片 `box-shadow: var(--sage-shadow)` 声明以减少体积）。
  2. 将 [styles-shell.ts](../../apps/sage-shell/src/product/app/desktop/styles-shell.ts#L74) `@keyframes sageDialogEnter` 收敛为 `translateY(4px) scale(0.97) → translateY(0) scale(1)`。
  3. 将 [styles-overhaul.ts](../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts#L125-L126) 的标准/宽屏内容宽规则补齐 `.experts-page`、`.extensions-page`、`.collaboration-page`、`notifications-page`。
- **验收**：[desktop-design-scale.spec.ts](../../apps/sage-shell/test/product-app/desktop-design-scale.spec.ts) 全零违例；所有 `styles*.ts < 800` 行；`build-renderer` 包体维持 `< 5,420,000` 字节限制。

---

### `SUI-07` · 首页静息聚焦任务舱与开工确认卡降噪（Zone 1，`done`）

- **状态**：`done`（2026-12-02 Wave 2D 第二批落地，[ADR-0595](../adr/ADR-0595.md) D1）。
- **前置**：`SUI-03`、`SUI-05`、`SUI-06`（与 `MKB-09` 协调 `page.tsx` 写入）。
- **具体改动**：
  1. 在 [desktop-home-content.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx) 与 [home-matter-sections.ts](../../apps/sage-shell/src/product/app/desktop/matter/home-matter-sections.ts) 去掉与下方列表重复的 `resumableMatters` 恢复芯片条，替换为 `HomeAttentionCard` 整合展示 `needsAction` + `inProgress`，并在 [styles-shell.ts](../../apps/sage-shell/src/product/app/desktop/styles-shell.ts) 设置 `.home-attention-card` flex `order: 7`。
  2. 将 `KickoffPlanSections` 7 段 AI 计划草案收进原生 `<details className="sg-kickoff-plan-fold">`（默认折叠，DOM 保留且键盘可展开），让 `目标 / 交付物 / 责任方 / 开始执行` 首屏聚焦。
  3. 验证并更新受影响的首页恢复芯片旧选择器测试。
- **验收**：`requiredHomeTokens`（「试试这些」）保活；`ready` 态首屏纵向块数由 7 项减至 4 项；开工卡未滚动状态下可直接点击「开始执行」。

---

### `SUI-08` · 工作流清单重构：收件抽屉、成果双 Tab 与孤儿「协作」收编（Zone 2，`done`）

- **状态**：`done`（2026-12-02 Wave 2D 第二批落地，[ADR-0595](../adr/ADR-0595.md) D2）。
- **前置**：`SUI-01`、`SUI-03`、`SUI-06`（零触碰工作区 `workspace-and-matter-pages.tsx`）。
- **具体改动**：
  1. 改造 [matter-partition-page.tsx](../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx)：
     - 删除页头冗余「返回任务输入」，统一接入 `PageHeader`；列表行切换为 `ui/task-row.tsx`（在 [styles-static-surface.ts](../../apps/sage-shell/src/product/app/desktop/ui/styles-static-surface.ts) 以 `:has(> .sg-task-row)` 防双重框线）；
     - `page === 'action'`（收件）：移除顶部阻塞首屏的 `InboxMessagesSection` 与 `InboxChannelsSection`，改为右上角「渠道接入」按钮打开 `InboxChannelsDrawer`；
     - `page === 'acceptance'`（成果）：加入「待验收事项 / 产物资产库」双 Tab。
  2. 改造 [all-tasks-page.tsx](../../apps/sage-shell/src/product/app/desktop/session/all-tasks-page.tsx)、[all-tasks-entry.tsx](../../apps/sage-shell/src/product/app/desktop/session/all-tasks-entry.tsx) 与 [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx)：增加 `事项 / 项目与工单` 二级 Tab 收编 [collaboration-page.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/collaboration-page.tsx)（同时保持 `navigate('协作')` 与 `⌘K` 打开该工作台并定位到 `项目与工单` Tab）。
  3. 同步去掉 [notification-center-page.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/notification-center-page.tsx) 与 [usage-billing-page.tsx](../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx) 页头的冗余「返回任务输入 / 返回首页」并接 `PageHeader`。
- **验收**：收件首屏第一屏直接露出待处理列表；`InboxChannelsDrawer` 内所有配置写入写回无损；全部任务页双 Tab 与原 `'协作'` 跳转兼容测试全绿。

---

### `SUI-09` · 能力目录统一、设置 `3+1` 分组与用量聚焦（Zone 3/4，`done`）

- **状态**：`done`（2026-12-02 Wave 2D 第三批落地，[ADR-0596](../adr/ADR-0596.md)）。
- **前置**：`SUI-01`、`SUI-04`、`SUI-06`（与 `MKB-09` 协调 `experts.tsx`/`observed-pages.tsx` 顺序，零重叠字段）。
- **具体改动**：
  1. 在 [page-header.tsx](../../apps/sage-shell/src/product/app/desktop/ui/page-header.tsx) 增加 `subtitleId?`，并在 `desktop/experts/` 抽离 [expert-profile-view.tsx](../../apps/sage-shell/src/product/app/desktop/experts/expert-profile-view.tsx)，将 [experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx) 压降至 `314` 行；同步在 [experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx)、[observed-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx) 与 [monitor-and-search-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx) 统一挂载 `PageHeader` 与 `.sg-toolbar`。
  2. `experts.tsx`：移除无动作 `.usage-card`（替换为页头轻操作「去问 Sage 助手」），把 `#expert-catalogue-note` 收敛入 `PageHeader.subtitle`、静息隐藏 `.experts-result-count`；「新建专家」主按钮在存在 `onCreateExpert` 时直达 7 步向导，取消中间二次 `.sg-popover`。
  3. [settings-view.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx) 引入 `settings-nav-schema.ts` 完成 `3+1` 分组改造，确保 `initialPane`、关键词检索与全部 15 个 Pane 路由完好。
  4. [usage-billing-page.tsx](../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx) 引入 `usage-compact-status.tsx`，移除空白 `按任务明细` 4 列表格与 `账单与发票` 占位卡，`本期额度` 仅在读到真实配额时显示。
- **验收**：[desktop-copy-voice.spec.ts](../../apps/sage-shell/test/product-app/desktop-copy-voice.spec.ts) 全绿（零研发术语漂移）；`experts.tsx` `314` 行（`< 520`）；`desktop-experts-window-probe.mjs` 全绿。

---

### `SUI-10` · 全量门禁与 `6` 风格 × 亮暗 × 三断点交互视觉总验（全应用总验，`done`）

- **状态**：`done`（2026-12-02 Wave 2D 第五批收口，[ADR-0598](../adr/ADR-0598.md)）。
- **前置**：`SUI-05`–`SUI-09` 完成。
- **验证清单**：
  1. 运行 `pnpm run gate:full` 全套静态架构门禁（`67/67`，含 `adr-index`、`adr-note-links`、`docs-link-integrity`、`figma-surface-alignment`、`sage-architecture-rules`、`sage-idle-render`、`build-renderer` `5,489,978 <= 5,495,000` 字节）。
  2. 运行全栈 Electron 探针（`all-pages-sweep`、`desktop-experts-window`、`desktop-first-run`、`desktop-send` 4/4 通过）及视觉总验脚本 [capture-sui10-wsx09-visual.mjs](../../apps/sage-shell/scripts/capture-sui10-wsx09-visual.mjs)：
     - 实测 `6` 种视觉风格（`sage` / `sharp-electric` / `fashion-editorial` / `comfortable-legible` / `minimal-focus` / `dark`）× `light/dark` × `comfortable/compact` × `800px` / `1024px` / `1440px` 共 `72` 个单元、`864` 次 12 主页检查 + `90` 次 15 设置面板检查 + `6` 个二级页面（通知中心 / 用量与账单 / 专家团队 / 专家协作网络 / 新建专家 / 编排视图）与 `27` 张代表性 PNG `png-content-probe` 验证；
     - 核验全部受检页面零控制台/加载错误、零横向溢出、Level 1 普通卡片 `box-shadow: none`、非首页与非首启页面可见 H1 全为 `20px`，并修复了 `800px` 窄侧栏层叠覆盖与 `.sg-dialog` 弹窗默认内边距问题。
  3. 已将变更记录同步追加至 [DESIGN.md](../../apps/sage-shell/DESIGN.md)。
