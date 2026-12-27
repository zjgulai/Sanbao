---
title: Wave D8 · Atelier 3.0 Layer 7 31 屏响应式收口、M3 无障碍与 Tier 2 全门禁闭环
doc_type: note
module: sage-shell
topic: wave-d8-layer7-a11y-and-tier2-closure
status: implemented
created: 2026-12-27
updated: 2026-12-27
owner: self
source: human+ai
---

# Wave D8 · Atelier 3.0 Layer 7 31 屏响应式收口、M3 无障碍与 Tier 2 全门禁闭环

对应决策：[ADR-0728](../../../adr/ADR-0728.md)。前置基线：Wave D7（[ADR-0727](../../../adr/ADR-0727.md)）、Wave D6（[ADR-0726](../../../adr/ADR-0726.md)）。设计规范：[DESIGN-3.0-ATELIER.md](../../../design/DESIGN-3.0-ATELIER.md)。

## Problem

Wave D7 完成后仍存在以下闭环缺口：10 套主题表面的语义色/暗色遮罩/圆角与边线 luminance 秩序尚未统一；`desktop-orphan-classes.spec.ts` 残留 3 处缺失类与 37 处死类；`styles-wave-d6.ts`（979L）与 `session-main-column.tsx`（832L）超过单文件 800 行预算；Layer 7 `T05 x-large` 与 `1024×900`/`800×900` 断点及 M3 焦点陷阱/漫游键/拖拽区/热区未完成系统化收口；`vitest` jsdom 环境下 `node:sqlite` 解析失败导致既有单测与 6 份无头矩阵规格存在漂移。

## Decision

1. **主题语义色、CSS 瘦身与 Layer 7 样式**：统一浅色 `#1f7a54/#b46914/#b53d24`、深色 `#3fb884/#e29a3b/#e86f54`、暗色 `--sage-scrim` `0.48` 与 `--sage-scrim-drawer` `0.36`、`sharp-electric` 圆角 `16px`、`comfortable-legible` `line-height: 1.7` 及暗色三层边线递增 luminance，在 `styles-wave-d8-layer7.ts` 用 `color-mix` 守住警告正文 WCAG AA 对比度；清理 37 处死类并补齐 3 处缺失类，拆分 `styles-wave-d6.ts` 为两份 `< 550L` 模块，挂载 `T05`/`1024`/`800`/热区/拖拽区/滚动容器/德语长词规则。
2. **M3 无障碍与窄屏壳层**：新增 `ui/atelier-a11y-hooks.ts`（`useAtelierFocusTrap` 与 `handleRovingKeyDown`）接入全部 `z-40`/`z-50`/`z-80` 浮层（`69b` 严格禁用 `Escape`）；扩展 `SegmentedControl` 与 `ChoiceChips` 方向键与 `Home`/`End` 漫游；升级 `SettingsNavDrawer` 紧凑触发器 `${currentLabel} ▾` 与选后自动收起；在 `artifact-stage-pane.tsx` 提供 `[最大化舞台]` 与 `[← 返回对话]`；拆分 `session-main-column.tsx` 为 `<= 760L` 并新增 `session-queued-followup-slot.tsx`。
3. **`node:sqlite` 与 15 份单测对齐**：在 `apps/sage-shell/vitest.config.ts` 中 externalize `node:sqlite`（不修改 `src/appservice/session-send-idempotency.ts`）；完成源修复与 ADR-0725..0727 单测对齐（18/18 文件、124/124 测试通过）。
4. **6 份矩阵规格、`verify-atelier3-craft.mjs` `waveD8` 与新增单测**：
   - `wave-h1-dto-and-surfaces.spec.ts`：区分 `showZone0={false}` / `data-zone0-inline="false"` 的 4 页（`工作流`/`专家`/`知识中心`/`扩展`），对齐 `AutomationRuleDetail` 摘要文案（`≥15% 推收件`、`样本不足免扣费`）。
   - `wave-h2-full-matrix-parity.spec.ts`：`HARNESS_SCENARIO_IDS` 更新为 `156`（含 `83b-first-day-empty`，`STITCH_V2_APP_SCREENS` 保持 `155`）；`55b` 对齐 `文件校验指纹` 且可见文本零 `SHA-256`。
   - `wave-m2-shell-geometry-and-appearance.spec.ts`：`68` 对齐 5 列微缩桌面卡片，`25` 校验 Portal `z-60`，`106` 对齐紧凑触发器与 2 列网格。
   - `wave-m3-ds1-billing-and-store-resilience.spec.ts`：`DS1-A3` 对齐 `480px`，完整保留 `FROZEN_SHAS` 与 `opacity === 1`。
   - `wave-m5-workbenches-extensions-experts-kb.spec.ts`：`48` 对齐 `.inbox-queue-title`（`340px` 队列），完整保留 `FROZEN_SHA256`。
   - `wave-m6-v2-148-grand-slam-matrix.spec.ts`：`sharp-electric` `16px`，`65`/`DS1-A3` `480px`，`39b` 圆角 `16px`。
   - `scripts/acceptance/verify-atelier3-craft.mjs`：默认上限 `3,520,000 B`、报告 `/private/tmp/sage-design-3-d8/verify-atelier3-craft-report.json`，新增 `report.waveD8`（`semanticAndBorders`、`xLargeT05`、`narrowBreakpoints`、`a11yAndCraft`）。
   - 新增 `apps/sage-shell/test/product-app/wave-d8-atelier-layer7-and-a11y.spec.tsx`。

## Alternatives considered

- 在 `src/appservice/session-send-idempotency.ts` 中移除 `node:sqlite` 直接导入（否决：影响运行态持久化实现，应只在 `vitest.config.ts` 中隔离 jsdom 测试打包）。
- 放宽 `FROZEN_SHA*`、零渐变、零盒套盒或禁用态 `opacity === 1` 断言（否决：违背 Atelier 3.0 铁律）。

## Consequences

| 指标 | Wave D8 实测 | 门槛 |
| --- | --- | --- |
| `apps/sage-shell/lib/main/desktop-bundle.js` | `3,496,478 B`（payload `3,483,935 B`） | `<= 3,520,000 B`（硬顶 `3,650,000 B`） |
| `compileMinifiedDesktopCss()` | `488,847 B`（raw `521,670 B`） | 零渐变 / 零告警 |
| `src/main/index.ts` / `styles-session.ts` / `desktop-composer.tsx` | `1431` / `223` / `561` 行 | 0 行新增 |
| `page.tsx` / `session-view.tsx` / `styles-overhaul.ts` | `742` / `769` / `474` 行 | `<= 750` / `<= 790` / `<= 799` |
| `settings-view.tsx` / `observed-pages.tsx` / `settings-models-pane.tsx` / `styles.ts` | `303` / `341` / `436` / `447` 行 | `<= 420` / `<= 420` / `<= 460` / `<= 520` |
| `verify-atelier3-craft.mjs` | `exit 0`（`ALL ATELIER 3.0 CRAFT ASSERTIONS PASSED.`） | 全绿（含 `Wave D8`） |
| `CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm --dir apps/sage-shell test` | `701/701` 文件，`6,452 passed \| 1 skipped \| 0 failed` | `0 fail` |
| `pnpm run test:gate` | `exit 0`（`612 pass \| 2 skipped \| 0 fail`） | `0 fail` |
| `CI=1 pnpm run gate:strict` | 本提交后在干净工作树上执行终验 | `81/81 PASS` |
| 冻结文件 diff / `verify-pin` / 静态路由 | `27/28` 相对 `main` `0 B`（`stitch-v2-screen-states.ts` 相对 `HEAD` `0 B`） / `44/44` / `106/106` | `0 B` / `44/44` / `106/106` |

## Verification

- **Phase 1 本组自检**：
  - `node --check scripts/acceptance/verify-atelier3-craft.mjs` -> `exit 0`
  - `pnpm --dir apps/sage-shell exec vitest run test/wave-h1-dto-and-surfaces.spec.ts` -> `4/4 PASS`
  - `pnpm --dir apps/sage-shell exec vitest run test/product-app/wave-d8-atelier-layer7-and-a11y.spec.tsx` -> `5/5 PASS`
  - `node scripts/gates/adr-agent-records.mjs --write` -> `exit 0`（`728` 篇 ADR，`607` 篇有决策块，`121` 篇豁免）
- **Phase 2 串行全门禁与真机四图（`milestone-auditor` 实测）**：
  - `/private/tmp/sage-design-3-d8/verify-atelier3-craft-report.json`：`exit 0`（`ALL ATELIER 3.0 CRAFT ASSERTIONS PASSED.`，`10/10` 表面，`Wave D8` 4/4 `PASS`）
  - `/private/tmp/sage-design-3-d8/d8-01-dark-obsidian-dual-stage-1440x900.png`：`3104×2024`，`983,017 B`（`52+548+840`，`pageErrors=0`，`tl=0`）
  - `/private/tmp/sage-design-3-d8/d8-02-t05-xlarge-1440x900.png`：`3104×2024`，`1,203,505 B`（`x-large`，`overflowX=false`，`tl=0`）
  - `/private/tmp/sage-design-3-d8/d8-03-101b-narrow-dual-1024x900.png`：`2272×2024`，`876,758 B`（`52+412+560`，`hasMaxBtn=true`，`hasCloseBtn=true`，`tl=0`）
  - `/private/tmp/sage-design-3-d8/d8-04-800x900-settings-and-stage.png`：`1824×2024`，`764,857 B`（`52+748`，`企业管理 ▾` `x=88`，`stage800BackX=88`，`tl=0`）
  - `dsh-app://` 真实 Electron 启动自检：`/private/tmp/sage-design-3-d8/d8-electron-report.json`（`ok=true`，`pageErrors=0`，`consoleErrors=0`，`trafficLightOverlaps=0`）
