---
title: Wave D8.8 · 默认出货主题切换为「商务 · 稳重」sage 并清零陶泥暖色泄漏
doc_type: note
module: sage-shell
topic: wave-d88-default-business-theme
status: implemented
created: 2026-12-28
updated: 2026-12-28
owner: self
source: human+ai
---

# Wave D8.8 · 默认出货主题切换为「商务 · 稳重」sage 并清零陶泥暖色泄漏

对应决策：[ADR-0730](../../../adr/ADR-0730.md)。前置基线：Wave D8.5（[ADR-0729](../../../adr/ADR-0729.md)）。设计规范：[DESIGN-3.0-ATELIER.md](../../../design/DESIGN-3.0-ATELIER.md)。

## Problem

Wave D8.5 完成后，默认冷启动外观（空 `display.prefs`）与各类兜底回退仍指向暖石/陶泥朱砂主题 `fashion-editorial`（`时尚 · 编辑`，`12px`），且 `src/product/` 与 `src/main/matter/artifact-preview.ts` 残留 `34` 处暖色/陶泥 hex。产品要求将默认出货外观切换为冷调商务体系 `sage`（`商务 · 稳重`，`14px`），同时保持 5 套三元主题完整可用、老用户显式保存的 `'fashion-editorial'` 偏好零覆盖、并维持 Stitch 162 屏参考基准不回退。

## Decision

1. **默认出货外观与 59 角色冷调商务色板**：切换 `DEFAULT_DISPLAY_PREFERENCE_VALUES.style`、`desktop-document.ts`、`device-preferences.ts`、`expert-avatar.tsx`、`onboarding-page.tsx`、`build-web-harness.mjs`、`url-state.ts` 至 `'sage'`；更新 `theme-tokens.ts`（浅/深 59 角色与 `DARK_MODE_STYLE`）、`theme-paints.ts`（`sage`）、`expert-seal-palette.ts`（域 1 `石板青黛`）、`motion-tokens.ts`（`--atelier-s0..s4/ink/border/hairline`）和 `artifact-preview.ts` 暗色令牌；保留 `FASHION_EDITORIAL`、`DARK_STYLE_OVERRIDES['fashion-editorial']`、其余 3 套主题、`stitch-v2-screen-states.ts` 及 `preferences.ts` 反序列化逻辑不动。
2. **外观选择顺序与默认徽章**：`APPEARANCE_STYLE_CARDS` 与 `HARNESS_THEMES` 将 `sage`（`商务 · 稳重`）排第 1 位，`fashion-editorial`（`时尚 · 编辑`）排第 2 位；仅 `sage` 渲染 `.style-card-default-badge`（`默认`）。
3. **规范与双轨校验同步**：更新 `apps/sage-shell/DESIGN.md`（SHA-256 `d8e365695b791dc9fa8f4a2069b386978fe075279d53326ae0ab74b6638265c3`，`67,007 B`），同步 `stitch-27-baseline-index.json`、`stitch-27-app125-coverage-map.json`、`stitch-baseline-integrity.mjs` 与 `wave-m5-workbenches-extensions-experts-kb.spec.ts:22`；在 `DESIGN-3.0-ATELIER.md` 追加第 8 节并保留 `fashion-editorial` 全表；升级 `verify-atelier3-craft.mjs`（新增 `waveD88DefaultBusiness` 19 屏默认 `sage` 零泄漏与 `68` 徽章断言）与 `audit-stitch-vs-sanbao-parity.mjs`（新增 `SAGE_BUSINESS_COLORS` 与 `defaultBusinessProbe`）。同时修复两脚本 `Fetch.requestPaused` 的 `.catch(() => {})` 防 `Invalid InterceptionId` 竞态，并将 `verify-atelier3-craft.mjs:2182` 的 `flightyOk` 正则对齐 Wave D8.5 `turnProcess.durationMs: 820` 实时遥测。
4. **测试与真机验收**：新增 `wave-d88-default-business-theme.spec.tsx`（3/3 PASS）并更新 13 份存量测试/夹具；在空 `display.prefs` 隔离 `$SAGE_ROOT` 下实跑真实 Electron 并留存 4 张 `1440×900`（`2880×1800` Retina）PNG。

## Alternatives considered

- 删除 `fashion-editorial` 暖色定义以实现全仓零暖色（否决：破坏老用户历史显式偏好与 Stitch 162 屏对照基准；改为默认 `sage` 零泄漏 + 静态扫描严格限定仅 `fashion-editorial` 自身定义允许出现）。
- 顺带修改 `styles-mcp.ts:55` `.wf-card` 字面量圆角 `10px`（否决：保持 Wave D8.8 作用域收敛，仅记录现状与根 `--sage-radius: 14px` 差异）。

## Consequences

| 指标 | Wave D8.8 实测 | 门槛 |
| --- | --- | --- |
| 默认主题 / 初始 HTML / FOUC 背景 | `sage`（`商务 · 稳重`）/ `data-theme="sage" data-sage-style="sage"` / 浅 `#f8fafc` 深 `#111822` | 一致 |
| 禁用态对比度（`disabled-text`/`disabled`） | 浅 `5.44:1`（`#556270`/`#ebf0f5`）、深 `5.92:1`（`#97a6ba`/`#1e293a`） | `>= 4.5:1` |
| 暖色/陶泥静态扫描（前 → 后） | `34`（`product` 32 + `main` 2）→ `27`（仅 `fashion-editorial` 定义，`main` 0） | 非 `fashion-editorial` 为 `0` |
| `apps/sage-shell/lib/main/desktop-bundle.js` | `3,509,936 B`（payload `3,497,374 B`） | `<= 3,550,000 B`（硬顶 `3,650,000 B`） |
| 热点行数（`index.ts` / `styles-session.ts` / `desktop/` 最大） | `1431` / `223` / `774` 行 | `<= 1432` / `<= 240` / `< 800` |
| `pnpm run design:lint` | `0 errors, 0 warnings, 1 info`（56 colors, 59 components） | `0 errors, 0 warnings` |
| 定向 Vitest（18 文件） | `18/18` 文件、`173/173` 用例通过（`16.30s`） | 全绿 |
| `verify-atelier3-craft.mjs`（Ego Lite，零 Chrome） | `exit 0`（`Wave D8.8: probe=PASS, screens=19/19, bleed=0`, `Surfaces: 10/10 PASS`） | `exit 0` |
| `audit-stitch-vs-sanbao-parity.mjs`（Ego Lite，零 Chrome） | `exit 0`（`defaultBusinessProbe=PASS`, `162/162 PASS`, `0 FAIL`, `T05-A13b=PASS`, `sheets=20/20`） | `exit 0` |
| 20 份永久冻结锚点 / `product.json` 版本 | `20/20 OK`（`0 B` diff）/ `"0.3.5"` | `20/20 OK` / `"0.3.5"` |
| Tier 2 完整 6 道串行终审门禁 | 提交后于干净工作树串行执行 | `exit 0` 全绿 |

## Verification

- **静态扫描与构建**：`rg` 确认 `apps/sage-shell/src/` 非 `fashion-editorial` 定义零暖色/陶泥命中；`pnpm run design:lint`、`typecheck`、`build` 全绿。
- **双轨无头 Ego Lite**：
  - `node scripts/acceptance/verify-atelier3-craft.mjs --report /private/tmp/sage-design-3-d88/verify-atelier3-craft-report.json`：`exit 0`（`ALL ATELIER 3.0 CRAFT ASSERTIONS PASSED.`）。
  - `node scripts/acceptance/audit-stitch-vs-sanbao-parity.mjs --sheets-dir /private/tmp/sage-design-3-d88/parity-sheets --report /private/tmp/sage-design-3-d88/audit-stitch-vs-sanbao-parity-report.json`：`exit 0`（`defaultBusinessProbe=PASS, 162/162 PASS, 0 FAIL, T05-A13b=PASS, sheets=20/20`）。
- **真实 Electron 空 `display.prefs` 四图验收**（`/private/tmp/sage-design-3-d88/d88-electron-report.json`，`ok: true`，`displayPrefsExistedAtColdStart: false`，零 Chrome，零 `--headed`，`warmBleedHits: []`，`pageErrors: []`，`consoleErrors: []`，`trafficLightOverlaps: []`）：
  - `d88-01-business-default-home-1440x900.png`：`344,977 B` / `2880×1800`
  - `d88-02-business-default-dual-stage-1440x900.png`：`685,308 B` / `2880×1800`
  - `d88-03-business-default-workflows-1440x900.png`：`415,017 B` / `2880×1800`
  - `d88-04-business-default-settings-68-1440x900.png`：`618,423 B` / `2880×1800`
  - 已知说明：宿主机既有孤儿 Electron 进程触发 `agent-desktop 1.4.1` `TIMEOUT (global_window_owner_churn)`，脚本回退至绑定子进程 `PID` 的 `CGWindowID`（`w-113937`）+ `AXSize` + `screencapture -x -o -l`；`A01` `.wf-card` 计算圆角为 `styles-mcp.ts:55` 字面量 `10px`（根 `--sage-radius` 为 `14px`）。
