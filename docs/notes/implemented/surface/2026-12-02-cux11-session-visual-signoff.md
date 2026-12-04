---
title: CUX-11 Chat 动态执行面实窗视觉总验与 6 项缺陷修复记录
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-02
updated: 2026-12-02
---

# CUX-11 Chat 动态执行面实窗视觉总验与 6 项缺陷修复记录

- 对应决策：[ADR-0600](../../../adr/ADR-0600.md)（承接 [ADR-0599](../../../adr/ADR-0599.md) 与 [ADR-0585](../../../adr/ADR-0585.md) `CUX-11`）
- 对应票据：[Chat UI/UX 票据](../../../plans/2026-11-30-chat-ui-ux-dynamic-surface-tickets.md)、[统一交付路线图](../../../plans/2026-12-01-sage-unified-delivery-orchestration.md)

## Problem

1. [ADR-0599](../../../adr/ADR-0599.md) 完成 `CUX-08`/`09`/`10` 逻辑切换与单测后，尚缺在隔离 Electron 实例对会话动态面执行覆盖真实布局、多主题与多视口的视觉验收，也尚未清理输入舱 Chip 中残留的字面 `×` 与接线 Frame `761:2` 额度耗尽 Dock 态。
2. 首次运行独立视觉脚本 [capture-cux11-visual.mjs](../../../../apps/sage-shell/scripts/capture-cux11-visual.mjs) 并审阅全套 12 张截图后，暴露出 **6 项真实 UI/CSS 视觉缺陷**（另有 1 项验证脚本的 `requestId`/`messageRef` 与时间戳对齐问题）：
   - 窄视口（`800×900`、`880×600`）同时开启预览时，[styles-overhaul.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts) 未限定桌面断点的 `calc(100% - 544px)` 规则将输入舱缩窄且 `.composer-bindings` 未换行导致「高级」按钮溢出边框。
   - 用户消息下的「编辑 / 标为重要」按钮受父级竖排布局影响呈两行堆叠。
   - 右栏 `ArtifactRail` `6-Tab` 强制单行挤出裁切，且桌面端大屏输入舱与右栏及侧聊抽屉发生重叠。
   - Frame `761:2` 额度耗尽态 `.sage-action-dock` 内套 `.sage-quota-card` 呈现橙色外框 + 红色内框双层叠加。
   - `.approval-scope-panel` 与 `.sage-tech-detail.rail-thread-tool` 在 `<Icon>` 箭头旁同时渲染原生 `<details>` 三角形成双箭头。
   - `SessionSideChatDrawer` 在 `300px` 窄右栏中行内控件横向拥挤、输入框被截短。

## Decision

1. **`S8` 字符图标清理与 Frame `761:2` 额度 Dock 接线**：
   - 将 [composer-context-extras.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/composer-context-extras.tsx) 4 处与 [composer-knowledge-chips.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/composer-knowledge-chips.tsx) 1 处删除按钮字面 `×` 替换为 `<Icon name="close" size={12} />`。
   - 将 `usage` 接入 [session-composer-slot.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-composer-slot.tsx) 与 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx)（保持 `783 < 800` 行）：存在活跃会话且主套餐或资源配额 `total > 0 && remaining <= 0` 时在输入舱位挂载 Frame `761:2` 额度耗尽 Dock（`total === 0` 保持未知态判据），并在 [cux-phase-b-main-column.spec.tsx](../../../../apps/sage-shell/test/product-app/cux-phase-b-main-column.spec.tsx) 增加单元测试与 `session/`、`composer/` `<button>` 字面符号静态门禁测试。
2. **根治 6 项实窗视觉缺陷并严守行数与 pin 约束**：
   - 在 [session-message-items.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-message-items.tsx) 将用户消息操作按钮与重要标识收进横向 `.user-message-actions`。
   - 不删除被兼容性测试套件钉住的 [styles-overhaul.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts) 选择器，而在末尾拼接的 [styles-session.ts](../../../../apps/sage-shell/src/product/app/desktop/session/styles-session.ts)（最终 `99 <= 240` 行，全量遵守 `4px` 栅格与语义色 token）统一覆写收口：
     - `.home-composer.home-composer--session` 基础对齐与 `@media (min-width: 1101px)` 下按 `[data-rail="open"]` / `.preview-open` 左侧净宽居中 + `.composer-bindings { flex-wrap: wrap }`；
     - `.user-message-actions` 横向对齐；
     - `.artifact-rail-tabs` 换行与 `[role="tab"]` `max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap`；
     - `.sage-action-dock[data-tone="danger"]` 与 `[data-dock-kind="quota"] .sage-quota-card` 单框化；
     - 隐藏 `.approval-scope-panel > summary` 与 `.sage-tech-detail.rail-thread-tool > summary` 原生三角；
     - `.sage-side-chat-drawer` `300px` 窄栏竖排重整。
   - 在 [capture-cux11-visual.mjs](../../../../apps/sage-shell/scripts/capture-cux11-visual.mjs) 对齐 `BASE_MS`（`2026-12-02`）与 `req-u-*` / `messageRef` 匹配，确认真实会话流按用户消息→阶段→正文顺序渲染。
3. **隔离 Electron 全矩阵实窗验收与诚实边界声明**：
   - 使用 [capture-cux11-visual.mjs](../../../../apps/sage-shell/scripts/capture-cux11-visual.mjs)（`dsh-app://app` + `serveDesktopDocument` + 内存 `/.sage/*` 状态处理器）完成 **36 个场景**实窗核验：**34 个可到达的 audit-04 帧**（`633:2`, `680:2`, `681:2`, `2037:2`, `714:2`, `2038:2`, `2089:2468`, `2089:2924`, `2089:3380`, `2239:2`, `2239:548`, `687:2`, `2039:2`, `2089:4591`, `2089:5161`, `679:2`, `2294:757`, `2294:1361`, `2294:1965`, `2297:14`, `683:2`, `653:2`, `672:2`, `2687:43`, `2687:531`, `761:2`, `684:2`, `694:2`, `697:2`, `700:2`, `703:2`, `706:2`, `709:2`, `712:2`）+ `CUX-10-fold` + `CUX-10-empty`，产出 12 张完整 PNG 截图（全部 `nonBlackRatio = 1`），通过 **16 项多维矩阵检查**（6 视觉风格 × `light`/`dark` × 4 视口 `1440×900`/`1024×900`/`880×600`/`800×900` + `prefers-reduced-motion`），`consoleErrorCount = 0`、`failedLoadCount = 0`。
   - **11 个诚实延迟帧**：`2273:2`（待 `CUX-14`）与 10 态用量估算帧（`2736:*` / `2777:*` / `3311:4118`，待后端估算服务）。
   - **保持锁定边界**：`Sanbao#1` 真机端到端审批续跑仍待上游修复合入后补验；依 `BR-03` 锁定继续不修改 [surface-map.json](../../../specs/2026-11-26-billing-accounts-desktop-surface-map.json)；依用户确认将头像/字体包体瘦身延后至全部 Wave 2E 与 Wave 2F 票据完成后执行。

## Alternatives considered

- **直接删改 [styles-overhaul.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts) 第 119 行选择器**：旧回归校验集 `paper-tiger` 按子串锁定该选择器，删改会破坏兼容性检查；改在末位拼接的 [styles-session.ts](../../../../apps/sage-shell/src/product/app/desktop/session/styles-session.ts) 以同权后置与 `@media (min-width: 1101px)` 媒体查询精准覆盖，零回归且仅增 16 行。
- **使用伪造 Mock 为 11 个未接线帧截假图**：违背不造假红线，改在文档与验收结果中明确区分「34 帧实窗通过」与「11 帧待 `CUX-14`/后端服务」。

## Consequences

- **本次构建与实窗视觉实证**：
  - `pnpm --dir apps/sage-shell run typecheck` 与 `pnpm --dir apps/sage-shell run build`：exit 0；`desktop-bundle.js` 实测 `5,542,380` 字节（`bundle 2,011,466` + `avatars 697,545` + `fonts 2,756,836`）。
  - `pnpm --dir apps/sage-shell exec electron scripts/capture-cux11-visual.mjs`：exit 0，`scenariosVerified: 36`、`captures: 12`、`matrixChecks: 16`、`consoleErrorCount: 0`、`failedLoadCount: 0`，全部 12 张截图经人工视觉复审确认原 6 项缺陷全部消除。
  - [DESIGN.md](../../../../apps/sage-shell/DESIGN.md)、[Chat UI/UX 票据](../../../plans/2026-11-30-chat-ui-ux-dynamic-surface-tickets.md) 与[统一交付路线图](../../../plans/2026-12-01-sage-unified-delivery-orchestration.md)已同步更新（`CUX-11` 标为 `partial / visual-verified-awaiting-br03-sanbao1`）。
