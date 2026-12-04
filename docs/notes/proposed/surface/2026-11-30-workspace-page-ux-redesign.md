---
title: ADR-0587 桌面端「工作区」页面双视图架构重构与基座兼容决策记录
doc_type: note
lifecycle: proposed
class: surface
status: proposed
created: 2026-11-30
owner: self
source: human+ai
---

# ADR-0587 桌面端「工作区」页面双视图架构重构与基座兼容决策记录

- 日期：2026-11-30
- 对应决策：[ADR-0587](../../../adr/ADR-0587.md)
- 优化方案：[「工作区」页面全维度优化方案](../../../plans/2026-11-30-workspace-page-ux-redesign-plan.md)
- 规范文档：[「工作区」页面优化规格](../../../specs/2026-11-30-workspace-page-ux-redesign-spec.md)
- 执行票据：[「工作区」页面执行票据](../../../plans/2026-11-30-workspace-page-ux-redesign-tickets.md)

## Problem

对 Sage.app 桌面产品壳「工作区」页面进行全栈实码审计后，发现四类结构性问题：

1. **单页信息架构失控**：[workspace-and-matter-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/workspace/workspace-and-matter-pages.tsx#L627-L711) 将顶栏、无关会话失败条、工作区列表+行内规则、常驻「图标、颜色与描述」大表单、全局 `MatterSection`（含关联管理与归档批处理）、全局 [EditDraftsSection](../../../../apps/sage-shell/src/product/app/desktop/composer/edit-drafts-view.tsx) 硬塞进同一长页，且 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx#L470) 在工作区页底部永久挂载聊天输入舱 `Composer`。
2. **接入配置重复且交互分裂**：顶栏 `接入工作区` 与底部大表单 `选择文件夹` 双入口重复调用 `adoptDesktopWorkspace`；选取文件夹瞬间即写入 Host 注册表，图标/颜色/描述却需二次点击保存，未选目录时还允许点击纯文本外观钮构成假交互，且违背 [桌面复用执行票据](../../../plans/2026-11-26-billing-accounts-desktop-reuse-tickets.md) `BR-11`（先确认再登记）。
3. **组件排列散乱与嵌套缺陷**：[styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts#L131-L137) `.workspace-entry` 裸排 8 个无分组子元素；`<li role="button">` 嵌套子按钮与输入框且「重命名」「移除工作区」缺冒泡阻断；5 处卡片叠加 `border + box-shadow` 且展开规则形成 4 层嵌套（违背 [ADR-0575](../../../adr/ADR-0575.md)）；外露外观缺真实图标与色点预览。
4. **侧栏直达断点与行数上限**：[desktop-sidebar-shell.tsx](../../../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx#L608) 点击侧栏工作区无法直达对应详情；同时 `styles.ts`（793/800）、`page.tsx`（795/800）、`workspace-and-matter-pages.tsx`（713/800）紧贴行数门禁。

## Decision

经 2026-11-30 六项 `/grill-me` 决策确认并落盘 [ADR-0587](../../../adr/ADR-0587.md)（D1–D6）：

1. **D1 · 列表 / 单工作区详情双视图**：总览只展示工作区卡片矩阵与单一主按钮「接入工作区」；点击卡片或侧栏具体工作区直达单工作区工作台（含「任务」「规则」「文件与草稿」三 Tab），成员共享按 `BR-01` 隐藏。
2. **D2 · 先选目录预览 → 确认再登记统一弹层**：删除底部常驻外观大表单；轻扩 Main 只读 `POST /.sage/workspace/pick` 铸造短生命期内存 `candidateToken`，用户确认前零 `workspace/create` 写入，确认时一次性落盘登记与名称/外观/描述（保留无参与 `mode: 'unassigned'` 原兼容路径）；既有工作区由编辑弹窗一次保存名称与外观。
3. **D3 · 三段式规范卡片与视觉收敛**：消除 `<li role="button">` 嵌套交互与 4 层嵌套阴影；卡片采用左图标徽章 + 中标题/描述/计数 + 右操作/「⋯」菜单；移除通过 `ui/dialog.tsx` 确认并声明保留磁盘文件；样式落位独立 `workspace/styles-workspace.ts`，文案归 [copy-catalog.ts](../../../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts)，零新增 `theme-tokens.ts` token。
4. **D4 · 重模块按语义归位与探针保活**：总览移除底部 `Composer`、无关会话错误条、全局归档管理与全局 `EditDraftsSection`；单工作区「任务」Tab 保留本区任务与 `.matter-roster` / `新建事项` 兼容 [desktop-first-run-probe.mjs](../../../../apps/sage-shell/test/support/desktop-first-run-probe.mjs)；文件与草稿收敛至「文件与草稿」Tab。
5. **D5 · 独立「规则」Tab 工作台（`BR-12`）**：在单工作区「规则」Tab 实现左规则清单 + 右编辑与版本时间线，完整支持 `16,384` 字正文与 `50` 份 append-only 非破坏回滚，并说明任务自动注入与 [ADR-0586](../../../adr/ADR-0586.md) `NA-04` 降级序。
6. **D6 · 两阶段解耦推进与测试迁移**：将 `BR-11`/`BR-12` 细化整合为 Phase A（`WSX-01`–`WSX-04` 零冲突预制）→ Phase B（`WSX-05`–`WSX-09` 待 `BR-03` 解锁后接线 `pick` seam、侧栏直达、适配测试/探针与 10 帧验收）。

## Alternatives considered

- **保留单页仅加折叠或主从固定分栏**：前者未闭合 `BR-11` 单工作区详情与规则专页，后者在 `800px` 窄窗挤占工作区编辑器空间，均未采纳。
- **前端直接两步弹窗复用一步 `adopt`（选完即登记再补写外观）**：未采纳。用户取消弹层仍会在 Host 留下一条半成品工作区，违背 `BR-11` 先确认再登记原则。
- **保留行右全按钮平铺或保留底栏 `Composer`**：未采纳。导致 `800px` 窄窗拥挤且职责继续混杂。

## Consequences

- **正面**：工作区页面从 6 层杂货铺收敛为聚焦目录与规则的清晰双视图；修复嵌套交互、冒泡误触与双入口冲突；完全对齐 [ADR-0575](../../../adr/ADR-0575.md) 视觉语言，并闭合 `BR-11`、`BR-12` 规划缺口；Phase A 4 张票据可立即独立预制。
- **边界与约束**：`WSX-05`–`WSX-09` 须待 `BR-03` 解锁与 `WSX-06` L2 串行窗口落地；届时须同步迁移 [desktop-workspace-form.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-workspace-form.spec.tsx) 等既有 DOM 选择器断言。
- **本次产出**：仅落盘方案、规格、票据、本 Note 与 `ADR-0587`，零源码与门禁改动。
