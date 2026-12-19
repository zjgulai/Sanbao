---
title: Wave M1：Stitch V2（158 节点 / 148 App 屏）权威切换、构建期 CSS 无损瘦身、7 大巨石预拆解与 Web Harness 原型叠图找茬器
doc_type: architecture
module: sage-shell
topic: stitch-v2-148-migration-and-onionskin-foundation
status: accepted
created: 2026-12-19
updated: 2026-12-19
owner: self
source: human+ai
---

# Wave M1：Stitch V2（`158` 节点 / `148` App 屏）权威切换、构建期 CSS 无损瘦身、7 大巨石预拆解与 Web Harness 原型叠图找茬器

- 关联 ADR：[ADR-0692](../../../adr/ADR-0692.md)
- 六波次主计划：[主计划](../../../plans/2026-12-19-sageos-app-v2-mece-6wave-master-plan.md)
- 权威契约：[基线索引](../../../specs/stitch-27-baseline-index.json)、[视口清单](../../../specs/stitch-27-viewport-manifest.json)、[148 屏覆盖表](../../../specs/stitch-27-app125-coverage-map.json)
- 日期：2026-12-19

## Problem

1. **视觉权威基线需切换至 V2 精修画布**：新原型项目 `SageOS_APP_V2.0`（`projects/11167952065278097692`）扩展至 `158` 个画布节点（其中 `App端` `148` 屏、`网站端` `5` 屏、规范板 `3` 屏、`Prototype` `2` 屏），不仅新增 `23` 张 `DS1-*` 云计费/Store 韧性态与扩展四态失败反馈屏、换绑 `A08f` 与 `A20c` 节点 ID，还在同 `node_*` ID 节点上完成了 210px 统一设置栏与 `03c` 标准稳重对照命名等原位精修；旧 `9802098687329149060`（`135` 屏）索引与 `1280×884` 视口清单已过时。
2. **包体积预算与 `<800` 行巨石天花板紧绷**：`lib/main/desktop-bundle.js` 达 `3,159,509` B（距 `3,600,000` B 硬上限仅剩 `440.5 KB`），其中含插值 `${...}` 的桌面 CSS 字符串未在构建期压缩且 `JSON.stringify` 转义占约 `104 KB`；同时 `desktop-composer.tsx`（`798` 行）、`client.ts`（`795` 行）、`client-readout-parsers.ts`（`780` 行）、`settings-models-pane.tsx`（`777` 行）、`styles.ts`（`771` 行）、`settings-view.tsx`（`765` 行）、`observed-pages.tsx`（`677` 行）已贴近 `<800` 行红线，无法直接承接 Wave M2–M6 的 1:1 DOM 重塑。
3. **缺少浏览器内肉眼级像素对齐找茬工具**：既有单测能保证选择器与状态机正确，但在日常迭代中缺少将 V2 原型基准 PNG 直接半透明叠在实时 `.sage-desktop` 视口上方进行 `4px` 级间距/密度核对的工具。

## Decision

1. **D1（受控限流全量重拉 `158` 节点并原子切换权威至 `11167952065278097692`）**：
   - 以 `concurrency <= 2` 全量拉取 `11167952065278097692` 全部 `158` 份最新 HTML（绝不跳过相同 `node_*` ID），更新 `assets/stitch-design-system/baseline/2.7/` 并清理 2 份已退役旧节点 HTML。
   - 重渲染全部 `158` 张基准 PNG，原子同步 `stitch-27-baseline-index.json`、`stitch-27-viewport-manifest.json`、`baseline-render-summary.json`、`pilot-summary.json`、`app-pages-13-summary.json`、`2026-12-12-stitch-27-surface-contract.json`、`sync-baseline.mjs`、`stitch-suites.mjs` 与 `stitch-baseline-integrity.mjs`（`PIN.screenCount = 158`, `PIN.appScreenCount = 148`）。
   - 升级 `stitch-27-app125-coverage-map.json` 至 **`148 / 148`** 全覆盖，并严格锁死 **`fashion-editorial`（时尚 · 编辑，`10px` 卡片圆角）为唯一默认主题**（`03c` 为 `sage` 标准稳重对照主题）。
2. **D2（编译期 `chrome136` 安全 CSS 压缩 + 模板字面量序列化，零源码修改立省 `106.9 KB`）**：
   - 在 `apps/sage-shell/scripts/css-comment-strip.mjs` 新增 `precompiledDesktopStylesPlugin`：编译期求值完整 `SAGE_DESKTOP_CSS` 并执行 `esbuild.transform(..., { loader: 'css', target: 'chrome136', minifyWhitespace: true })`，仅剥离注释、换行与缩进，完整保留 `var(--sage-*)`、`color-mix(in oklab, ...)`、`@starting-style`、`text-box: trim-both cap alphabetic` 与 `linear()` 弹簧函数。
   - 在 `apps/sage-shell/scripts/build-renderer.mjs` 新增 `encodeJsStringAsTemplateLiteral`（带 `new Function` 运行时逐字符相等校验），消除双引号转义膨胀，将 `desktop-bundle.js` 从 `3,159,509` B 降至 **`3,052,632` B**（净省 `106,877` B，可用余量扩至 `547,368` B）。
3. **D3（7 大高危巨石文件无行为变更拆解至准入子目录）**：
   - 在不新增任何 `desktop/` 顶层文件且严守 `paper-tiger-census.spec.ts` 下界断言的前提下拆出 10 个内聚子文件：
     - `settings/settings-view.tsx`：`765 → 274` 行（拆出 `settings-appearance-pane.tsx`、`settings-observed-groups-pane.tsx`）；
     - `settings/settings-models-pane.tsx`：`777 → 432` 行（拆出 `settings-models-form-modal.tsx`、`settings-models-route-mutations.ts`）；
     - `composer/desktop-composer.tsx`：`798 → 553` 行（拆出 `use-composer-attachments.ts`，保持 `> 500`）；
     - `client/client.ts`：`795 → 401` 行（拆出 `client-workspace-and-inputs.ts`）与 `client/client-readout-parsers.ts`：`780 → 603` 行（拆出 `client-commerce-settings-parsers.ts`，保持 `> 550`）；
     - `styles.ts`：`771 → 475` 行（拆出 `ui/styles-v2-foundation.ts` 并登记进样式契约单测）；
     - `knowledge/observed-pages.tsx`：`677 → 410` 行（拆出 `observed-pages-sections.tsx`）；
     - `extensions/extensions-page.tsx`：`592 → 397` 行（拆出 `extensions-page-sections.tsx`）。
4. **D4（Web Harness 原型 PNG 叠图找茬器 `Onion-Skin Parity Overlay`）**：
   - 在 `dev-web-harness.mjs` 支持 `/__stitch_v2_png/<screenId_or_code>.png` 只读映射（同时解析 `node_*` 与 `03`/`03c`/`DS1-A2` 等短屏号）并修复默认根路径 `subpath: '/'` 的 `index.html` 归一化；`build-web-harness.mjs` 增加可选 `--with-baselines`（默认不附带大体积 PNG）。
   - 新增 `src/web-harness/stitch-v2-screens.ts` 与 `HarnessOnionSkinOverlay.tsx`，在 `url-state.ts` 与 `HarnessInspectorBar.tsx` 接入 `?overlay=off|onion|diff&opacity=25|50|75&refScreen=...`，支持 `148` 屏自动匹配与手动覆写、`25% / 50% / 75%` 半透明叠图、按住瞬切 `100%` 原型 vs `0%` 实时界面的闪烁对比、`mix-blend-mode: difference` 差值找茬，以及无基准图包零 `404` 优雅隐藏。

## Alternatives considered

- **按 `screenId` 相同跳过 V2 HTML 下载**：否决；Remix 项目沿用了 `98.5%` 的旧 `node_*` ID 但画布已做原位精修，跳过下载会导致本地基线与线上真源静默漂移。
- **在 `styles-*.ts` 源码内手工删注释压缩或降低 `paper-tiger-census` 下界锁**：否决；手工压源码损害可维护性且影响样式单测，而合理控制拆分粒度即可在不触碰下界锁的前提下同时腾出 `>170~490` 行净空。
- **在 `desktop/` 生产代码内植入原型叠图开关**：否决；既污染生产 `desktop-bundle.js` 体积，又违反生产壳层安全与术语纯净边界。

## Consequences

- 正面：`158` 节点 / `148` `App端` V2 基线三方视口一致闭环；`desktop-bundle.js` 净省 `106.9 KB` 至 `3.053 MB`；7 组热点模块全部压降至 `274~603` 行安全区间；`test/wave-m1-v2-baseline-and-onionskin.spec.ts` 在真实无头 Chrome 下验证叠图、闪烁、差值与离线零 `404` 全绿。
- 边界：Wave M1 完成权威基座、包体积扩容、巨石拆解与叠图仪器；Q1（`19` 屏）与 Q2（`31` 屏，已扣回 `03c/68b` 默认主题纠偏后的准确范围）的逐屏 DOM 精修与主进程真接线按六波次主计划在 Wave M2–M6 依次交付。
