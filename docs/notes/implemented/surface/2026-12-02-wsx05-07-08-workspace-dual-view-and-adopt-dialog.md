---
title: WSX-05/07/08 桌面端工作区双视图切换与统一接入弹层实施记录
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-02
updated: 2026-12-02
---

# WSX-05/07/08 桌面端工作区双视图切换与统一接入弹层实施记录

- 对应决策：[ADR-0597](../../../adr/ADR-0597.md)（落实 [ADR-0587](../../../adr/ADR-0587.md) `WSX-05`、`WSX-07`、`WSX-08`）
- 对应票据：[工作区双视图执行票据](../../../plans/2026-11-30-workspace-page-ux-redesign-tickets.md)

## Problem

1. `WSX-01`–`04` 组件与 `WSX-06`（`/.sage/workspace/pick`）均已就位，但桌面壳入口 [workspace-and-matter-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/workspace/workspace-and-matter-pages.tsx)（原 `713` 行）仍渲染旧版 `<li role="button">` 列表、底部常驻「图标、颜色与描述」表单、全局 `MatterSection`（含归档批处理）、全局 `EditDraftsSection`、无关会话失败条与 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 底部 `Composer`。
2. 缺乏遵循 `BR-11` 先选后确认契约的 `WorkspaceAdoptDialog`（`WSX-05`），[desktop-sidebar-shell.tsx](../../../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx) 点击具体工作区未直达对应工作台，且 [styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts) 未并入 `SAGE_DESKTOP_WORKSPACE_CSS`。

## Decision

1. **`WSX-05` 统一接入弹层**：在 registered `desktop/workspace/` 新增 [workspace-adopt-dialog.tsx](../../../../apps/sage-shell/src/product/app/desktop/workspace/workspace-adopt-dialog.tsx)，选目录仅走只读 `pickDesktopWorkspace()`，取消/关闭零 `adopt` 写请求，仅「确认接入」时提交 `{ candidateToken }` 并按需调用 `rename` / `meta`。
2. **`WSX-07` 主壳切换与模块拆分**：
   - 将 `MatterSection` 拆至 [matter-section.tsx](../../../../apps/sage-shell/src/product/app/desktop/matter/matter-section.tsx)（保持兼容再导出），把 [workspace-and-matter-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/workspace/workspace-and-matter-pages.tsx) 精简至 `289` 行双视图协调器（`overview` ↔ `detail` + 3 弹窗）。
   - 在 [styles-workspace.ts](../../../../apps/sage-shell/src/product/app/desktop/workspace/styles-workspace.ts) 补强详情标题与接入卡片样式，并在 [styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts)（`773` 行）清理废弃 `.workspace-entry*`/`.workspace-create-dir-row*` 后拼接 `SAGE_DESKTOP_WORKSPACE_CSS`。
   - 补强 [workspace-overview.tsx](../../../../apps/sage-shell/src/product/app/desktop/workspace/workspace-overview.tsx)、[workspace-detail-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/workspace/workspace-detail-view.tsx) 与 [workspace-tasks-tab.tsx](../../../../apps/sage-shell/src/product/app/desktop/workspace/workspace-tasks-tab.tsx)；在 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx)（`781` 行）移除工作区底部 `Composer` 并接入 [desktop-sidebar-shell.tsx](../../../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx) 具体工作区直达 `onOpenWorkspace`。
3. **`WSX-08` 单测与实窗探针迁移**：
   - 新增 [desktop-workspace-adopt-dialog.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-workspace-adopt-dialog.spec.tsx)，更新 [desktop-workspace-form.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-workspace-form.spec.tsx)、[desktop-page.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-page.spec.tsx)、[desktop-session.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-session.spec.tsx)、[desktop-sidebar-tree.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-sidebar-tree.spec.tsx)、[desktop-knowledge-sites.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-knowledge-sites.spec.tsx)、[desktop-matter-admin.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-matter-admin.spec.tsx)、[desktop-stage4-loops.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-stage4-loops.spec.tsx) 与 [plan-lifecycle.spec.tsx](../../../../apps/sage-shell/test/product-app/plan-lifecycle.spec.tsx)。
   - 升级 [desktop-first-run-probe.mjs](../../../../apps/sage-shell/test/support/desktop-first-run-probe.mjs)（`RECORDED_PATHS` 纳入 `/.sage/workspace/pick`、经弹窗选目录后确认并走「进入当前事项会话」跳转发送）及 [desktop-send-probe.mjs](../../../../apps/sage-shell/test/support/desktop-send-probe.mjs)。

## Alternatives considered

- 直接删除 `MatterSection` 或保留 `workspace-and-matter-pages.tsx` 混写：前者会破坏多工作区关联测试兼容，后者无法满足 `< 300` 行与职责解耦约束。

## Consequences

- `desktop/` 顶层白名单零新增且所有源文件 `< 800` 行，`workspace-and-matter-pages.tsx` 降至 `289` 行（`< 300`）；`desktop-bundle.js` 保持在 `5,495,000` 字节上限内；`WSX-09` 仍需在 `BR-03` 解封与视觉总验轮补齐 10 帧 × 6 风格 × 亮暗 × `800/1024/1440px` 截图后再更新复用映射表。
