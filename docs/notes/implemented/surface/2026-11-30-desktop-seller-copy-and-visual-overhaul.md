---
title: 桌面端全应用卖家语文案统一与九轮视觉改造
doc_type: note
lifecycle: implemented
class: surface
status: stable
created: 2026-11-30
owner: self
source: human+ai
---

# 桌面端全应用卖家语文案统一与九轮视觉改造

## Problem

Sage 桌面端（12 个功能域）原有界面文本与视觉细节存在三类结构性问题：

1. 界面文案混杂大量内部工程术语（「运行时」「Harness」「工作区待接入」「未接线」「硬闸门」「Token」「DAG」等）与系统辩白语，跨境电商卖家无法直接看懂「这是什么、点击后会发生什么」。
2. 多处样式存在非 4px 栅格间距（707 处）、文本字符图标（12 处 `✓`/`✕`）、双层卡片套卡片（`settings-memory-item` 嵌套 `settings-observed-card`）、重影边框与不统一的按压/弹窗动效，以及正文与控件沿用品牌字体而非系统原生字体栈。
3. 会话层业务化改版（`ADR-0546` Phase-1 `X-C01–X-C06`）已合入基线，但 Phase-2（`M1 = C07 + BR-08`）仍在等待 `BR-03` 解锁；本批改造不得抢跑 `session-view.tsx` 主列装配接线或触碰单 writer 锁点。

## Decision

按 [ADR-0575](../../../adr/ADR-0575.md) 执行全应用文案与九轮视觉收口：

1. **建立集中文案表并全量迁移 12 域卖家语**：在 `MODULE_ROSTERS` 许可的 `desktop/ui/` 下新增 [copy-catalog.ts](../../../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts)（`DESKTOP_COPY`），重构通用拒绝、首启/登录、首页、侧栏、会话、输入框、专家/协作流程、知识中心、扩展、收件、自动化、工作区与设置全量文案；同步更新 `all-pages-sweep-probe.mjs` 锚点并保持「帮助与诊断」等二级技术详情可读。
2. **字号与 4px 栅格统一**：不破坏 [theme-tokens.ts](../../../../apps/sage-shell/src/product/theme-tokens.ts) 既定 35 个 token 名称锁定，在 6 个样式表中将全部 707 处非 4px 间距收敛至 `4/8/12/16/24/32 px`，保持字号阶梯 `11/12/13/14/16/20/28 px` 与 `styles.ts < 800` 行上限。
3. **字体、色彩与去噪**：[fonts.ts](../../../../apps/sage-shell/src/product/fonts.ts) 将正文/控件/表单切换为系统字体优先栈，保留 `Manrope + Noto Sans SC` `@font-face` 与品牌位字体；移除 [session-companion-browser.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-companion-browser.tsx) 内联色值，移除 [settings-memory-pane.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-memory-pane.tsx) 3 处嵌套卡片，合并 [enterprise-pane.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/enterprise-pane.tsx) 未开放骨架为「即将推出」，规范统计卡为「标签 + 大数字 + 当前周期说明」。
4. **图标与动效收口**：[icons.tsx](../../../../apps/sage-shell/src/product/app/desktop/ui/icons.tsx) 统一 `strokeWidth="1.5"` 与 `16/18 px` 尺寸，替换全应用 12 处 `✓`/`✕` 为线性 `<Icon>`；全应用统一 `var(--sage-motion)`、按钮按下 `scale(0.96)`、弹窗 `sageDialogEnter (0.8 → 1)` 与圆角控件 `box-shadow: 0 0 0 2px var(--sage-focus)` 焦环（同步更新 `desktop-experts-window-probe.mjs` 焦环探针）。
5. **并行避让边界**：不触碰 `session-assembly.ts`、`session-card-registry.tsx`、`session-view.tsx` 主列重构接线（留给 `M1`），不触碰 `main/index.ts` 与 `route-authority-matrix.json` / `action-authority-table.ts`。

## Alternatives considered

- **扩展 `theme-tokens.ts` 新增 `--sage-space-*` 令牌**：拒绝。`theme-tokens.spec.ts` 锁定了 35 个 token 白名单，直接收敛字面 4px 栅格值既保持契约兼容又不破坏现有主题矩阵。
- **在当前批次直接把 `session-assembly.ts` 接入 `session-view.tsx`**：拒绝。会与 `ADR-0546` Phase-2 `M1` 票面冲突且违反 `BR-03` 前置依赖。
- **保留未开放企业管理空白表格骨架**：拒绝。无后端数据时展示空白表头与工程自辩违背卖家可读性原则。

## Consequences

- 桌面源码可见中文字符净减少 3,278 字（`39,290 → 36,012`）；6 个样式表非 4px 间距与 `outline` 焦环均为 0；文本字符图标为 0；`desktop-bundle.js` 体积 `5,418,406 bytes`（低于 `5,430,000 bytes` 上限）。
- 已通过验证：`node scripts/fonts/font-assets.mjs --check` 通过；`pnpm --dir apps/sage-shell typecheck && build` 通过；`pnpm --dir apps/sage-shell test:electron` 11/11 文件通过（47 passed, 1 skipped）；`pnpm run gate:full` 67/67 项通过（objects 1303/1303，含 `sage-idle-render` `productFrames=0`，退出码 0）。
- 真机走查截图（`tmp/screenshots/2026-11-30-seller-ui-walkthrough/`）：亮色 `1440×900` 与深色 `880×600` 覆盖首页、专家、扩展、外观设置，全部零横向溢出（`scrollWidth === innerWidth`），并同步修复了首页输入框内层多余焦环与设置页 `本设备设置` `<legend>` 压线问题。
- 非会话域剩余散落普通提示句向 `ui/copy-catalog.ts` 的二期抽离与 `/harness`/`/outcome` 斜杠指令输出改造留待独立后续小票；后续并行批次从 `ADR-0576` 起编号。
