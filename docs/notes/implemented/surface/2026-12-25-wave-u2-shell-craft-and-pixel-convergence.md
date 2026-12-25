---
title: Wave U2 · 壳层精修、Zone 0 内联收口、遮罩/透明度/嵌套框收敛与 70 自动滚动修复
doc_type: note
module: sage-shell
topic: wave-u2-shell-craft-and-pixel-convergence
status: implemented
created: 2026-12-25
updated: 2026-12-25
owner: self
source: human+ai
---

# Wave U2 · 壳层精修、Zone 0 内联收口、遮罩/透明度/嵌套框收敛与 70 自动滚动修复

对应决策：[ADR-0714](../../../adr/ADR-0714.md)。前置基线：Wave U1（[ADR-0713](../../../adr/ADR-0713.md)）与 `v0.3.1`（`5b0dd8b076a2eeec73a0ed3aedac631ce57e1674`）。

## Problem

基于 Wave U0 `u0-step1-pixel-geometry.json` 与实机审计，壳层仍存在以下问题：

1. 全局 `.shell-topline` 顶栏在 93 屏占位，`zone0InlineHeaderCount=0`。
2. `squashedButtons=105`（`<= 23px`），`border-top` 对称率仅 `14/1133 (1.24%)`。
3. 全站计算态 `opacity < 1` 命中 107 处，实线框套框命中 122 处（58 屏）。
4. 侧栏 `AccountEntry` 头像误显 `账` 且 `aria-haspopup="dialog"`；底部冗余 `<UsageEntry />` 按钮；设置导航含 `返回应用`、`搜索设置` 与分组标题。
5. 多个抽屉沿用 `<aside>` 且遮罩策略不一致（`A21`/`A21b` 缺遮罩、`A10a` 误加全屏深色遮罩）。
6. 实机检查 `70` 设置 › 模型页发现 `INPUT#models-instance-key` 的 `autoFocus` 导致 `.settings-shell > .settings-pane` 自动滚至 `scrollTop=457`，将 `添加模型` 顶出视口（`y=-433`）。

## Decision

1. **四路正交合入与连线**：依次合并 `topline-home`（`1053be4af`）、`drawers-modals`（`9bfce3e5f`）、`sidebar-settings`（`89bbb4df3`）、`craft-tableb`（`8ef001328`），无冲突。`page.tsx` 向 `<Sidebar>` 传递 `hasActiveMatter={sessionActiveView}`；`A03` 抽屉未补 `TikTok 新品脚本`（核实 PRD2 `node_2883908842700134618.json` 已无该文案）。
2. **Zone 0 内联与极窄净空**：移除 `.shell-topline`；通过 `PageHeaderZone0Context` 与 `styles-v2-shell.ts` 门控（含 `:has(.deliverable-preview-panel)` 与 `:root:has(.sage-excel-diff-backdrop)`）将内联 Zone 0 精确收敛至 11 屏（`15, 15b, 27, 39, 48, 54, 57, A01, A14, A15, A17`）；`extensions-page.tsx` 市场分支传 `showZone0={false}`；`matter-partition-page.tsx` 的 `成果` 页在预览关闭时保持内联 Zone 0（修复 `54`）；`03` 首页改 `safe center` 并保证 `800×900` macOS 红绿灯净空。
3. **抽屉与模态语义统一**：`unified-market-board.tsx` 等全部抽屉统一为 `<section role="dialog" aria-modal="true">`；详情抽屉与 `A21`/`A21b` 统一 `.sage-drawer-scrim`；`A10a` 侧聊抽屉移除 `.sage-drawer-scrim`；`styles-plugin-drawer.ts` 全部遮罩改用 `color-mix(in oklab, ...)`（清零 `color-mix(in srgb)` 与裸 `rgba`）。
4. **侧栏、设置与 `70` 自动滚动**：`AccountEntry` 改为 `aria-haspopup="menu"`、`#sage-account-menu[role="menu"]`、头像 `李`/`本`（`账=0`），并补齐点击外部 `click` 收起 `#usage-popover-dialog`；设置导航纯化为 12 项扁平按钮；企业管理 `policy/members/quota` 共享 `EnterprisePoolSummary`；将 `settings-models-controls.tsx` 中 `INPUT#models-instance-key` 的裸 `autoFocus` 改为 `focus({ preventScroll: true })`（保留焦点契约并消除自动滚动）。
5. **工艺、令牌与死类清理**：`styles-craft.ts` 锁定三档按钮高度、豁免多行选择卡、固定 `select:disabled, .sg-select:disabled { opacity: 1 }`，并拆解 7 类高频嵌套实线框；`styles-static-surface.ts` 移除 `var(--sage-primary-hover, ...)` fallback；`styles-overhaul.ts` 与 `styles-v2-foundation.ts` 恢复 `.settings-modal`/`.mcp-form` `padding: 24px`（底对称由 `styles-craft.ts` 保持）；清理 7 个死 CSS 类并补充 `.diagnostics-export-host`。
6. **测试收敛与证据保护**：更新全部受 `ADR-0714` 契约影响的既有测试，新增 `apps/sage-shell/test/wave-u2-shell-craft.spec.tsx`；还原 `docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-app-pages-13/` 以保持冻结的 `baseline-render-summary.json` 与 `stitch-visual-parity` 通过（基线重封留归 `Wave U3.5`）。

## Alternatives considered

- 在 `styles-plugin-drawer.ts` 使用 `rgba(...)` / `color-mix(in srgb)`（否决：违反 `desktop-design-md-sync` 与 `theme-tokens` 门禁）。
- 修改冻结的 `baseline-render-summary.json` 接受现渲的 `baseline-app13-extensions-1440x900.png`（否决：冻结基线零改动，重封归 `Wave U3.5`）。
- 为 `A03` 硬编码 PRD1 遗留文案 `TikTok 新品脚本`（否决：PRD2 基线已不含该行）。

## Consequences

### 148 屏 `web-harness` 指标（对比 `3f072c2` / U0）

| 指标 | U0 / `3f072c2` | Wave U2 |
| --- | --- | --- |
| `readyOk` | `148/148` | `148/148`（0 console/page/overflow） |
| 主指标 `maxCh > 18`（全 148） | `mean=19.77%` / `19.842%`，`p90=74.666%`，`max=98.994%` | `mean=13.616%`，`median=12.064%`（偶数均值 `11.922%`），`min=3.782%`，`p90=17.386%`，`max=67.854%` |
| 同视口（`n=67`）`maxCh > 18` | — | `mean=13.94%`，`median=11.763%` |
| `pixelmatch (t=0.1)` | — | 全 148：`mean=6.187%`，`median=4.988%`；`n=67`：`mean=6.071%`，`median=4.773%` |
| `zone0ToplineBarCount` | `93` | `0` |
| `zone0InlineHeaderCount` | `0` | `11`（`15, 15b, 27, 39, 48, 54, 57, A01, A14, A15, A17`） |
| `squashedButtonsTotal` | `105` / `103` | `0` |
| `wrappedButtonsTotal` | `9` | `8`（`0` 单行按钮；`3` 张 `settings-strategy-card` + `5` 张 `sg-mcp-preset-card`） |
| `borderTSymmetry` | `14/1133 (1.24%)` | `1168/1251 (93.37%)` |
| `opacityFullCount` / `stylesTsCssRuleOnly` | `107` / — | `0` / `0`（仅 4 条 `@keyframes`） |
| `solidBoxInBoxHits` | `122` / `58` 屏 | `33` / `18` 屏 |
| `accountAvatars` / `accountHaspopup` | `账: 143` / `dialog: 143` | `李: 143, 陈: 1`（`账=0`）/ `menu: 144` |
| `switchSizes` | `36x22(b=1): 30` | `36x22(b=1): 30` |

### 中位屏 RGB 抽样与已知残差

- `01` 与 `57` 四点背景（侧栏、顶区、主区、右区）相对 PRD2 PNG `delta=[0,0,0]`；`03` 侧栏与顶区 `delta=[0,0,0]`（右区 `[4,5,8]`，主区采样点落于文字笔画）。
- 残差主要源于静态 PRD2 基线差异（待 `Wave U3.5` 刷新）、`A04`（`67.854%`，PRD2 基线无深色遮罩而 `workflow-detail-drawer.tsx` 含 `.sage-drawer-scrim`）及 `32/32b` 磨砂叠层。

### 实机 Electron `app13` 与坐标核验

- `stitch-pilot.mjs --suite app13`：`9 passed / 1 failed / 3 invalid`（`5b0dd8b0` 为 `6 passed / 1 failed / 6 invalid`）；`new-task`、`experts`、`knowledge` 转正为 `passed`，`automations` 升至 `1.000`。因 `baseline-app13-extensions-1440x900.png` 现渲摘要漂移，已还原 `evidence/2026-12-16-stitch-t09-app-pages-13/`，冻结 `baseline-render-summary.json` 与 `5b0dd8b0` 字节级零改动，`runStitchVisualParity` 通过。
- `agent-desktop 1.4.1`（无头模式）成功截取 `S002` 引导页；背景窗未聚焦时 AX 读取返回 `TIMEOUT / observation_root_incomplete`。实时坐标由独立隔离 Electron 进程的回环 CDP 读取：
  - `03` 首页（`1440×900`）：`上午好` `bounds={x:806.8, y:147.5, w:82.3, h:35.8}`（`y >= 48px`，零裁切）。
  - `70` 模型设置（`1440×900`）：改为 `focus({ preventScroll: true })` 后 `scrollTop=0`（修复前 `457`）、`activeElement=INPUT#models-instance-key`，`添加模型` `{x:1226, y:24, w:104, h:34.2}`、`hit=SELF`、`colliding=[]`，`默认路由策略` `y=157..341`。
  - `800×900` 极窄窗：折叠按钮 `{x:11.5, y:40, w:28, h:28}` 与设置导航首项 `{x:88, y:4, w:74, h:28}` 与左上红绿灯零重叠，无横向溢出。空试用根无会话，`.session-header` 未测。

### 预算与行数

- `apps/sage-shell/lib/main/desktop-bundle.js`：`3,348,423 B`（`<= 3,360,000 B`）。
- 临界文件行数：`src/main/index.ts=1432`（`<= 1460`）、`observed-pages.tsx=315`（`<= 420`）、`client-readout-parsers.ts=613`（`551..620`）、`desktop-composer.tsx=548`（`501..580`）、`extensions-page.tsx=310`（`<= 395`）。
