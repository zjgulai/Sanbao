---
title: SUI-05 左侧栏两分类重构与门禁原子升级及 SUI-06 静态视觉收敛实施记录
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-01
updated: 2026-12-01
---

# SUI-05 左侧栏两分类重构与门禁原子升级及 SUI-06 静态视觉收敛实施记录

- 对应决策：[ADR-0594](../../../adr/ADR-0594.md)（落实 [ADR-0589](../../../adr/ADR-0589.md) D1–D3；延续 [ADR-0491](../../../adr/ADR-0491.md) D4 与 [ADR-0542](../../../adr/ADR-0542.md)）
- 对应票据：[静态页面 UI/UX 优化票据](../../../plans/2026-12-01-static-shell-uiux-mece-upgrade-tickets.md)（`SUI-05`、`SUI-06`）

## Problem

1. **Zone 0 侧栏与状态条冗余（`SUI-05`）**：左侧栏仍平铺 7 项导航并在分隔线下方重复渲染孤立 `进行中`；`<ReadStatus>` 在 `ready` 态仍绘制整行 `已连接` 与 `.shell-topline` 重复；`UsageEntry` 与 `AccountEntry` 各自渲染未开通套餐占位区；[desktop-sidebar-shell.tsx](../../../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx) 已达 `767 / 800` 行。
2. **Zone 5 静态样式未合流与构建体积超预算（`SUI-06`）**：已预制的 `SAGE_DESKTOP_STATIC_SURFACE_CSS` 尚未挂接生效，`@keyframes sageDialogEnter` 仍为 `scale(0.8)`，4 个列表/目录页缺 `[data-content-width]` 收束，静态卡片残留 `30+` 处 Level 1 `box-shadow: var(--sage-shadow)`；直接引入时模板字面量缩进导致渲染包超出 `5,495,000` 字节预算 `1,058` 字节。

## Decision

1. **Zone 0 两分类导航与契约/门禁同批升级**：
   - 在 [copy-catalog.ts](../../../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts) 收录 `sidebarGroupWork`、`sidebarGroupResources`、`usagePopoverEmpty` 与 `accountPlanHint`。
   - 扩展 [sidebar-nav-groups.tsx](../../../../apps/sage-shell/src/product/app/desktop/ui/sidebar-nav-groups.tsx) 支持 `buttonRef`、`title`、`kbd.sidebar-kbd` 与徽标无障碍计数；从 [desktop-sidebar-shell.tsx](../../../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx) 抽离 `UsageEntry` 至 [sidebar-usage-entry.tsx](../../../../apps/sage-shell/src/product/app/desktop/ui/sidebar-usage-entry.tsx)（保持再导出兼容），`navigation` 更新为无分组 `搜索` + 「工作」（`进行中 / 收件 / 成果`）+ 「资源」（`专家 / 知识中心 / 扩展 / 自动化`），删除分隔线下孤立 `进行中`，去重 `UsageEntry` 与 `AccountEntry` 套餐占位。
   - `ReadStatus` 在 `state.kind === 'read' && state.runtime.status === 'ready'` 返回 `null`，同时在 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 根容器 `.sage-desktop` 挂接 `data-desktop-read={state.kind}` 保留只读状态可观测性。
   - 同提交更新 [figma-final-surface-contract.json](../../../../docs/specs/2026-11-09-figma-final-surface-contract.json)、[figma-surface-alignment.mjs](../../../../scripts/gates/figma-surface-alignment.mjs)（新增 `extractNavigationEntries` 与 `group` 归属双向校验）及 [figma-surface-alignment.test.mjs](../../../../scripts/gates/figma-surface-alignment.test.mjs)。
2. **Zone 5 样式合流与构建期 CSS 压缩**：
   - 在 [styles-shell.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-shell.ts) 末尾引入 `SAGE_DESKTOP_STATIC_SURFACE_CSS` 并将 `@keyframes sageDialogEnter` 收敛为 `translateY(4px) scale(0.97)`；在 [styles-overhaul.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts) 扩展 `[data-content-width="standard|wide"]` 覆盖 `.experts-page`、`.extensions-page`、`.collaboration-page`、`.notifications-page`。
   - 从 [styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts)、[styles-overhaul.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts) 与 [styles-lifecycle.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-lifecycle.ts) 移除 Level 1 静态卡片 `box-shadow: var(--sage-shadow)` 与死规则 `.sg-plan`，保留全部 Level 2 浮层与 Composer 阴影。
   - 保持 [build-renderer.mjs](../../../../apps/sage-shell/scripts/build-renderer.mjs) `5,495,000` 字节硬预算不变，在 [css-comment-strip.mjs](../../../../apps/sage-shell/scripts/css-comment-strip.mjs) 增设 `minifyCssTemplates` 利用 `esbuild` CSS 压缩器剥除静态模板格式空白（含 `${...}` 或 `\` 的模板保持原样）。
3. **测试对齐与扩展**：更新 [desktop-page.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-page.spec.tsx)、[desktop-static-primitives.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-static-primitives.spec.tsx)、[desktop-static-surface-scale.spec.ts](../../../../apps/sage-shell/test/product-app/desktop-static-surface-scale.spec.ts) 与 [css-comment-strip.spec.ts](../../../../apps/sage-shell/test/css-comment-strip.spec.ts)。

## Alternatives considered

- 上调 `BUNDLE_BUDGET_BYTES` 至 `5,498,000`：逼近 `paper-tiger` `5,500,000` 硬天花板，会挤压后续 `SUI-07/08` 与 `WSX-05..09` 空间；改为构建期压缩静态 CSS 模板字面量更可持续。
- 单行手工拼接压缩全站样式表：仅节省不足 800 字节且损害可读性；故交由构建期 `esbuild` 确定性压缩。

## Consequences

- `desktop-sidebar-shell.tsx` 降至 `702` 行，所有 `desktop/**/*.ts(x)` 文件严格低于 `800` 行；`desktop-bundle.js` 体积稳定在 `5,482,637` 字节（低于 `5,495,000` 预算 `12,363` 字节）。
- 主包已通过静态尺度校验、侧栏分组校验、`figma-surface-alignment` 与 `typecheck`；真机 Electron 多主题多视口截图验收标注为 `未运行`，留待 `SUI-10` 统一复核。
