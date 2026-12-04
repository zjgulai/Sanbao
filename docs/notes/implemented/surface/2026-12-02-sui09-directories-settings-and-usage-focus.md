---
title: SUI-09 Zone 3 能力目录统一与 Zone 4 设置 3+1 及用量聚焦实施记录
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-02
updated: 2026-12-02
---

# SUI-09 Zone 3 能力目录统一与 Zone 4 设置 3+1 及用量聚焦实施记录

- 对应决策：[ADR-0596](../../../adr/ADR-0596.md)（落实 [ADR-0589](../../../adr/ADR-0589.md) Zone 3/4；延续 [ADR-0595](../../../adr/ADR-0595.md)）
- 对应票据：[静态页面 UI/UX 优化票据](../../../plans/2026-12-01-static-shell-uiux-mece-upgrade-tickets.md)（`SUI-09`）

## Problem

1. **Zone 3 能力目录页头/工具条离散且 `experts.tsx` 过重**：[experts.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx) 混写目录与详情达 `592` 行，顶部存在无动作 `.usage-card`（Sage 助手说明）、独立 `#expert-catalogue-note`、常显 `.experts-result-count` 及二次新建确认弹窗；[observed-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx) 与 [monitor-and-search-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx) 仍各自使用分立页头而非统一 `PageHeader` 与 `.sg-toolbar`。
2. **Zone 4 设置旧 5 组与用量空占位表**：[settings-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx) 尚未接入已预制的 [settings-nav-schema.ts](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-nav-schema.ts) `3+1` 分组；[usage-billing-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx) 仍展示无数据的 `账单与发票` 卡和 4 列 `按任务明细（即将推出）` 空表。

## Decision

1. **Zone 3 目录页收敛与详情抽离**：
   - 在 [page-header.tsx](../../../../apps/sage-shell/src/product/app/desktop/ui/page-header.tsx) 新增 `subtitleId?`，于 `desktop/experts/` 抽离 [expert-profile-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/expert-profile-view.tsx)，将 [experts.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx) 降至 `314` 行。
   - `ExpertsPage` 接入 `PageHeader`（挂载 `#expert-catalogue-note`）、移除顶部 `.usage-card` 并通过 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 传入 `onAskAssistant`（页头「去问 Sage 助手」）、静息态隐藏 `.experts-result-count`（`.sg-sr-only`），且有 `onCreateExpert` 时「新建专家」直接跳转 7 步向导；同步在 [styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts) 为 `.experts-header-actions` 补 `flex-wrap: wrap` 防止窄屏溢出。
   - `KnowledgePage`、`AutomationPage`、`ExtensionsPage` 与 `SearchPage` 全面切换至 `PageHeader` + `.sg-toolbar`，保留 `[aria-label="知识库工具"]`、自动化 `返回首页` 与搜索 `返回任务输入`。
2. **Zone 4 设置与用量聚焦**：
   - [settings-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx) 切换为 [settings-nav-schema.ts](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-nav-schema.ts) 唯一导航事实家（「个人与外观 / 能力与安全 / 系统与支持 / 企业管理（折叠）」15 项全覆盖）。
   - [usage-billing-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx) 接入 [usage-compact-status.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/usage-compact-status.tsx)，移除空 `账单与发票` 卡及 4 列空白 `按任务明细` 表格，`本期额度` 仅在真实读到配额时渲染。
3. **测试更新**：同步更新 [paper-tiger-census.spec.ts](../../../../apps/sage-shell/test/paper-tiger-census.spec.ts)、[desktop-expert-teams.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-expert-teams.spec.tsx)、[desktop-experts.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-experts.spec.tsx)、[desktop-settings-r17.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-settings-r17.spec.tsx)、[desktop-notifications-usage.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-notifications-usage.spec.tsx) 与 [desktop-knowledge-sites.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-knowledge-sites.spec.tsx)。

## Alternatives considered

- 将 `ExpertProfileView` 直接内联折叠或放到 `ui/` 下：放 `experts/` 已登记子目录（`ADR-0560`）最贴合模块职责且无需修改白名单，同时把 `experts.tsx` 稳定压在 `314` 行（远低于 `520`）。

## Consequences

- `SUI-01`–`SUI-09` 已全部完成，全部修改后源文件严格满足 `desktop/*.ts(x) < 800` 与 `experts.tsx < 520` 约束；下一步聚焦 `WSX-05` / `WSX-07`–`09` 或 `SUI-10` 多主题/多断点总验。
