---
title: SUI-07 首页静息聚焦与 SUI-08 Zone 2 工作流分区重构及协作收编实施记录
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-02
updated: 2026-12-02
---

# SUI-07 首页静息聚焦与 SUI-08 Zone 2 工作流分区重构及协作收编实施记录

- 对应决策：[ADR-0595](../../../adr/ADR-0595.md)（落实 [ADR-0589](../../../adr/ADR-0589.md) Zone 1/2；延续 [ADR-0594](../../../adr/ADR-0594.md)）
- 对应票据：[静态页面 UI/UX 优化票据](../../../plans/2026-12-01-static-shell-uiux-mece-upgrade-tickets.md)（`SUI-07`、`SUI-08`）

## Problem

1. **首页纵向堆栈与确认卡噪声（`SUI-07`）**：[desktop-home-content.tsx](../../../../apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx) 渲染 `resumableMatters` 胶囊条并拆开展示「需要你处理」与「进行中」两张列表；开工确认卡将 7 段 `KickoffPlanSections` 默认全展开，拉长确认卡片并挤压操作按钮首屏可见度。
2. **Zone 2 页面结构、层级与返回冗余（`SUI-08`）**：
   - [matter-partition-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx) 仍用旧 `partition-header` 与「返回任务输入」，`收件` 顶部直铺入站消息/渠道表单、`成果` 混排资产库与待验收事项、列表行尚未使用统一的 `TaskRow`；
   - [all-tasks-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/all-tasks-page.tsx) 仅靠页脚文字按钮进入 [collaboration-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/collaboration-page.tsx)，使「协作」脱离主工作台孤立存在；
   - [notification-center-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/inbox/notification-center-page.tsx) 与 [usage-billing-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx) 仍保留冗余返回按钮与旧 `partition-header`。

## Decision

1. **Zone 1 首页静息聚焦槽位（`SUI-07`）**：
   - 改造 [home-matter-sections.ts](../../../../apps/sage-shell/src/product/app/desktop/matter/home-matter-sections.ts) 向 `HomeAttentionCard` 透传完整活跃 `action` / `in-progress` 事项，去掉 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 内联 `resumableMatters` 筛选。
   - 改造 [desktop-home-content.tsx](../../../../apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx) 用 `<HomeAttentionCard />` 取代旧恢复条和双列表卡片，并将 `KickoffPlanSections` 放入默认折叠的 `<details className="sg-kickoff-plan-fold">`。
   - 在 [styles-shell.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-shell.ts) 设置 `.welcome-content.sg-home > .home-attention-card { order: 7; margin-top: 8px; }` 确保 flex 序位于示例卡之后，并清理 `styles.ts` / `styles-shell.ts` / `styles-lifecycle.ts` 废弃 `.workspace-chips` / `.home-needs-action` / `.home-in-progress` 样式规则。
2. **Zone 2 工作流重构与 5 页 `PageHeader` 对齐（`SUI-08`）**：
   - [matter-partition-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx) 迁移至 `PageHeader` + `.sg-toolbar` + `TaskRow`（路由与候选成果信息外溢至 `trailing`，在 [styles-static-surface.ts](../../../../apps/sage-shell/src/product/app/desktop/ui/styles-static-surface.ts) 以 `.partition-list .partition-row:has(> .sg-task-row)` 去重框线）；`收件` 抽屉化为 `InboxChannelsDrawer`（右上角「渠道接入」触发）；`成果` 拆出「待验收事项 / 产物资产库」双 Tab（空状态提供返跳动作）。
   - [all-tasks-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/all-tasks-page.tsx) 与 [all-tasks-entry.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/all-tasks-entry.tsx) 接入 `PageHeader` 与「事项 / 项目与工单（`aria-label="查看项目与工单"`）」双 Tab 嵌入 `CollaborationPage`，移除 `.all-tasks-footer`；[page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 合流 `page === '全部任务' || page === '协作'` 为单分支。
   - [notification-center-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/inbox/notification-center-page.tsx)（补充 `.notifications-page` 类名）与 [usage-billing-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx) 统一迁移至 `PageHeader` 并移除「返回任务输入 / 返回首页」。
3. **测试更新与覆盖**：扩展 [desktop-page.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-page.spec.tsx)、[desktop-lifecycle-pages.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-lifecycle-pages.spec.tsx)、[desktop-all-tasks.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-all-tasks.spec.tsx) 与 [desktop-notifications-usage.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-notifications-usage.spec.tsx)。

## Alternatives considered

- 在 `page.tsx` 通过隐藏 CSS 控制旧恢复条或页脚显示：会在 DOM 与打包体积内残留无用逻辑，且无助于 `page.tsx` 行数降压；直接拆迁重构更彻底且将 `page.tsx` 降至 `782` 行。
- 用自定义 JS 状态切换取代 `<details>` 折叠开工计划：需额外编写 aria 展开状态与无障碍键盘逻辑，而原生 `<details>` 零 JS 状态成本且自然保持全文可读。

## Consequences

- `page.tsx` 净减至 `782` 行（`< 800`），Zone 1 与 Zone 2 全页遵循 `20px` `PageHeader` 与无阴影静态规则，零触碰 `workspace-and-matter-pages.tsx`。
- 多风格/多视口实机视觉巡检尚未在无头环境中执行，留待 `SUI-10` 完成。
