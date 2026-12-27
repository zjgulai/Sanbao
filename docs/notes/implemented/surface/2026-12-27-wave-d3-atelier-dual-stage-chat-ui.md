---
title: Wave D3 · Atelier 3.0 杂志级对话流、三方弹簧双舞台架构、悬浮 ActionDock 与执行期 10 屏 3.0 精修
doc_type: note
module: sage-shell
topic: wave-d3-atelier-dual-stage-chat-ui
status: implemented
created: 2026-12-27
updated: 2026-12-27
owner: self
source: human+ai
---

# Wave D3 · Atelier 3.0 杂志级对话流、三方弹簧双舞台架构、悬浮 ActionDock 与执行期 10 屏 3.0 精修

对应决策：[ADR-0723](../../../adr/ADR-0723.md)。前置基线：Wave D2 Layer 1 与 ⌘K（[ADR-0722](../../../adr/ADR-0722.md)，`4b9ccdf71`）、Wave D1 Atelier 3.0 底座（[ADR-0721](../../../adr/ADR-0721.md)）与 `main @ 1d6447655`。设计规范：[DESIGN-3.0-ATELIER.md](../../../design/DESIGN-3.0-ATELIER.md)。

## Problem

Wave D1/D2 完成后，最高频的会话执行与交付面仍存在四类视觉与交互断层：

1. **对话流噪点过重**：用户与 AI 消息仍包裹在传统边框气泡内，思考轨迹缺少可折叠呼吸微栏，流式输出期用户上滚缺乏防抖即时让锁。
2. **缺少三方弹簧联动宽幅舞台**：伴随浏览器（`A11`）、并行子任务（`A07d`）与交付物预览受限于固定 `300px` 右栏，挤压对话主列且缺少 `1440 / 1024 / 800` 三断点自适应与 `Esc` 精准还原焦点。
3. **高危审批与执行期 10 屏未统一 3.0 工艺**：`A07c ActionDock` 高危审批仍采用旧两击文字切换而非显式勾选风险确认解锁；`A06`、`A06b`、`A07/A07b`、`A07d`、`A07e`、`A10a`、`A11`、`A12` 仍残留旧边框嵌套、廉价旋转加载态与不一致的离线禁用表现。
4. **包体与临界行数红线极紧**：新增双舞台组件与样式表后首次构建 `desktop-bundle.js` 达到 `3,382,263 B`（超出 `3,360,000 B` 预算与 `3,365,000 B` 硬帽），同时必须严守 `src/main/index.ts === 1431L`、`session/styles-session.ts === 223L`、`page.tsx <= 750L`、`session-view.tsx < 800L`、`styles-overhaul.ts < 800L` 与全部冻结文件 `0 B` diff。

## Decision

1. **杂志级对话流、可折叠呼吸思考轨迹与流式防抖滚锁（`editorial-thread`）**：
   - 更新 `session-message-items.tsx`、`session-main-column.tsx`、`session-reply-actions.tsx` 与 `use-session-scroll-lock.ts`：用户消息采用无边框 `S3` `.msg-user-pillow`（`12px` 圆角）并强化 `stripInjectedUserContext` 零泄漏剥离 `<sage_*>` 系统标签；AI 回复使用无边框 `.msg-assistant-editorial`（`max-width: 720px`、`line-height: 1.65`）直印 `S1` 宣纸画布，标题栏渲染 `24×24px` 6 域矿物印章（`ExpertPortrait`）、专家别名、始终包含 `'Sage'` 的 `.assistant-role-meta` 与 `tabular-nums` `.assistant-time-meta`；操作栏全部实色（`opacity === 1`）。
   - 新增 `apps/sage-shell/src/product/app/desktop/session/thinking-trace-rail.tsx`（`110L`）并接入 `session-turn-status.tsx`：执行中渲染 `6px` 陶土色呼吸 `ThinkingDot` + 单行进度；完成后折叠为 `<details class="session-turn-steps thinking-trace-rail">` 保留 `node.headline` 并在 `.thinking-trace-body` 内展开 `.session-step-row`。
   - `use-session-scroll-lock.ts` 增加 `32ms` 流式防抖跟随与上滚即时让锁，底部展示 `position: static` 且 `aria-label="回到底部"` 的 `.scroll-to-latest-btn`。
2. **三方弹簧联动 `Live Artifact Stage` 双舞台与 `A11` 伴随浏览器舞台化（`stage-architecture`）**：
   - 新增 `apps/sage-shell/src/product/app/desktop/session/artifact-stage-pane.tsx`（`514L`），导出 `ArtifactTriggerCard`、`ArtifactStagePane`、`useArtifactStageController`、`SessionStageInlineTrigger` 与 `SessionArtifactStageHost`；常规会话默认严格关闭（保持 `256+884+300` 与 `155/155` 基线零回归），通过 `sage:open-artifact-stage` 或 `?stageMode=companion-browser|parallel-subruns|artifact` 打开。
   - 在 `session-view.tsx`（`780L < 800L`）与 `desktop-sidebar-shell.tsx`（`578L`）通过 `sage:stage-open-change` 联动 `52px` 侧栏图标条（保留左下角印章与 `.stage-rail-expand-btn` 手动展开），实现三断点像素收敛：`1440×900`（`52+548+840=1440`）、`1024×900`（`52+412+560=1024`）、`800×900`（`52+748=800` + `.artifact-stage-back-btn` + `36px` macOS 红绿灯避让）；触发卡在舞台打开期间保持挂载，按 `Esc` 关闭舞台并精确恢复 `256px` 侧栏与触发按钮焦点。
   - 升级 `session-artifact-card.tsx` 与 `session-companion-browser.tsx`（`A11`）：新增 `.companion-browser-stage-bar`（`StatusDot` + `.companion-browser-url` + `.companion-browser-takeover-cta`「人工接管控制」），同时完整保留精确「人工接管」按钮契约。
3. **悬浮输入岛、`A07c Levitating ActionDock` 高危勾选解锁与执行期 10 屏精修（`execution-cards`）**：
   - 在 `composer/desktop-composer.tsx`（`548L <= 570L`）落地 `.composer-atelier-island` 与 `32×32px` 圆形 `.composer-send-circle`（实色禁用 `opacity === 1`）。
   - 在 `session-action-dock.tsx` 与 `session-action-dock-helpers.tsx` 落地 `.action-dock-levitating`（`S4` `16px` 圆角、`3px` 左侧色条、无边框 `S3` `.action-dock-impact-well`）：高危审批（`risk.riskLevel === 'high'`）由 `.action-dock-risk-confirm` 复选框解锁实色禁用按钮至深暖墨「批准并执行」（切换 `requestId` 时重置勾选）；非高危维持「允许这一次」即时可用。
   - 同步完成 `A06`（`session-plan-card.tsx`，保留 `aria-label="签收方案 ..."`）、`A06b`（`session-workflow-intake-card.tsx`）、`A07/A07b`（`session-batch-progress-card.tsx` `ThinkingDot` + `KnowledgeCoverageSection.tsx` `.coverage-permission-bar` + `InfoPopover`）、`A07d`（`session-parallel-subruns.tsx` 3 泳道 + 矿物印章 + 打开舞台）、`A07e`（`first-connect-guide.tsx` + `extensions-page.tsx`）、`A10a`（`session-side-chat-drawer.tsx`）与 `A12`（`session-offline-banner.tsx` + `page.tsx` `742L <= 750L` 离线禁用发送门控）的 3.0 去噪精修。
4. **样式表与无损 CSS 瘦身（`atelier-styles`）**：
   - 新增 `apps/sage-shell/src/product/app/desktop/session/styles-atelier-stage.ts`（`100L`）并挂载于 `styles.ts` 末尾，实现全部 51 项共享契约类 1:1 覆盖（零孤儿类、零裸 px 字号、零渐变、零 `solidBoxInBox`、零 `opacity < 1` 禁用、`100% prefers-reduced-motion`）。
   - 通过安全 CSS 嵌套与跨表无冲突 `:is(...)` 归并将 `compileMinifiedDesktopCss()` 从 `434,120 B` 净减 `-28,348 B` 至 **`405,772 B`**，将 `desktop-bundle.js` 压降至 **`3,354,584 B`**（`<= 3,360,000 B` 目标，`<= 3,365,000 B` 硬帽），全程零触碰 `session/styles-session.ts`（`223L`）。

## Alternatives considered

- 在 `session-view.tsx` 内联实现双舞台状态与渲染面板（否决：会突破 `800L` 临界行数红线；抽离至 `session/artifact-stage-pane.tsx` 后 `session-view.tsx` 稳守 `780L`）。
- 卸载触发卡后再在关闭回调中调用 `trigger.focus()`（否决：首次代码审查即发现卸载导致 `trigger.isConnected === false` 使焦点退回 `<body>`；改为线程内常驻触发卡并辅以 post-commit 兜底，实测 `Esc` 精准回归 `BUTTON.artifact-trigger-cta`）。
- 放宽 `desktop-bundle.js` 预算上限以容纳双舞台新增代码（否决：经无损 CSS 嵌套与跨表去重净减 `-28,348 B`，在不删减任何功能或断言的前提下稳定守在 `3,354,584 B`）。

## Consequences

### 包体、热点行数与工艺指标

| 指标 | Wave D2 终值 | Wave D3 实测 | 门槛 |
| --- | --- | --- | --- |
| `apps/sage-shell/lib/main/desktop-bundle.js` | `3,351,493 B` | **`3,354,584 B`**（余量 `5,416 B` / 硬帽余量 `10,416 B`） | `<= 3,360,000 B`（硬帽 `3,365,000 B`） |
| `compileMinifiedDesktopCss()` | `420,353 B` | **`405,772 B`**（较 Wave D2 再省 `-14,581 B`） | `<= 434,500 B` |
| `src/main/index.ts` / `session/styles-session.ts` | `1431` / `223` 行 | **`1431`** / **`223`** 行（相对 Wave D2 `0` 改动） | `=== 1431` / `=== 223` |
| `page.tsx` / `composer/desktop-composer.tsx` | `742` / `548` 行 | **`742`** / **`548`** 行 | `<= 750` / `<= 570` |
| `session/session-view.tsx` / `styles-overhaul.ts` | — / `479` 行 | **`780`** / **`452`** 行 | `< 800` / `< 800` |
| 冻结文件 diff 相对 `main` / 静态路由守恒 | `0 B` / `106/106` | **`0 B`** / **`106/106`** | `0 B` / `106/106` |

### 双舞台三断点与核心交互实测（无头 Ego Lite + 真实 Electron）

| 验证项 | 无头 Ego Lite (`verify-atelier3-craft.mjs`) | 真实 Electron (`agent-desktop 1.4.1` 无头 CLI) |
| --- | --- | --- |
| `1440×900` 双舞台展开 | `sidebar=52px` + `thread=548px` + `stage=840px`（`sum=1440`, `overflowX=false`） | `sidebar=52px` + `thread=548px` + `stage=840px`（`sum=1440`, `overflowX=false`） |
| `Esc` / 关闭恢复 | `restoredSidebar=256px`，`focusRestored=true`（`BUTTON.artifact-trigger-cta`） | `restoredSidebar=256px` |
| `1024×900` 双舞台展开 | `sidebar=52px` + `thread=412px` + `stage=560px`（`sum=1024`, `overflowX=false`） | —（由无头 Ego Lite 覆盖） |
| `800×900` 窄屏舞台 | `sidebar=52px` + `stage=748px`（`backBtnVisible=true`, `headerPadLeft=36px`, `tlOverlaps=0`） | `sidebar=52px` + `stage=748px`（`backVisible=true`, `headerPadLeft=36px`, `tlOverlaps=0`） |
| 杂志对话流 & 思考轨迹 | `assistantBorder=0`, `bg=transparent`, `userPillow=S3/12px`, `seal=24×24`, `Sage` 标题, `0` `<sage_*>` 泄漏, `details` 折叠切换通过 | —（同引擎 `SAGE_DESKTOP_CSS`） |
| `Levitating ActionDock` 高危解锁 | `borderLeft=3px`, 勾选前 `disabled=true && opacity="1"` -> 勾选后解锁 `批准并执行` | AX 勾选前 `disabled=true && opacity="1"` -> AX `click` 勾选后解锁 `批准并执行` |

## Verification

- 新增 `apps/sage-shell/test/product-app/wave-d3-atelier-dual-stage.spec.tsx`（`5/5` PASS），更新 `desktop-design-scale.spec.ts`（纳入 `session/styles-atelier-stage.ts`）与 4 份原 ADR-0639 高危审批单测（`desktop-wave4-trust-composer-and-facets`、`desktop-wave1-ux-craft`、`desktop-mcp-kb-surfaces`、`desktop-wave-s2b-ui-wiring`）全部 PASS。
- `wave-m2-shell-geometry-and-appearance.spec.ts`（`1/1` PASS）与 `wave-m6-v2-148-grand-slam-matrix.spec.ts`（`4/4` PASS，`155/155` 屏覆盖 + `120/120` 矩阵 + `155/155` 预设 + `155/155` 地标零回归）。
- `node scripts/acceptance/verify-atelier3-craft.mjs --report /private/tmp/sage-design-3-d3/verify-atelier3-craft-report.json`（无头 Ego Lite，零 `Google Chrome.app`）：exit **`0`** — `desktop-bundle.js = 3,354,584 B`、`CSS = 405,772 B`（`gradients=0`、`solidBoxInBox=0`、`disabledOpacity1Pct=100%`、`contrastFailures=0`）、Wave D2 + Wave D3 全绿、`53/53` 矿物印章、`12/12` 设置次栏、`10/10` 表面 PASS。
- `agent-desktop 1.4.1` 真实 Electron 验收（纯无头 CLI、零 `--headed`、零 `Google Chrome.app`、隔离临时 `SAGE_ROOT`、`pageErrors=[]`、零残留进程）：生成 3 份真机截图（`/private/tmp/sage-design-3-d3/d3-01-dual-stage-1440x900.png` `950,256 B`、`/private/tmp/sage-design-3-d3/d3-02-levitating-actiondock-1440x900.png` `1,092,648 B`、`/private/tmp/sage-design-3-d3/d3-03-stage-narrow-800x900.png` `635,255 B`）。
- 5 项终检门禁（契约 pin、typecheck、全量 vitest、`pnpm run test:gate`、`CI=1 pnpm run gate:strict` `81/81`）见最终提交验签记录。
