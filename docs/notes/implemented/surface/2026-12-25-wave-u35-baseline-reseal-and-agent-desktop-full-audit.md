---
title: Wave U3.5 · 包体瘦身、165 屏线上 Stitch PRD2 真源重封与 agent-desktop 1.4.1 全覆盖真机零失败验收
doc_type: note
module: sage-shell
topic: wave-u35-baseline-reseal-and-agent-desktop-full-audit
status: implemented
created: 2026-12-25
updated: 2026-12-25
owner: self
source: human+ai
---

# Wave U3.5 · 包体瘦身、165 屏线上 Stitch PRD2 真源重封与 agent-desktop 1.4.1 全覆盖真机零失败验收

对应决策：[ADR-0716](../../../adr/ADR-0716.md)。前置基线：Wave U3（[ADR-0715](../../../adr/ADR-0715.md)，`8242439f2e3be5b904a4e931362562282bcc912e`）与 `v0.3.1`（`5b0dd8b076a2eeec73a0ed3aedac631ce57e1674`）。

## Problem

Wave U3 完成后公证前仍存在四项待封板缺口：

1. `desktop-bundle.js` 达到 `3,387,073 B`，距 `3,390,000 B` 上限余量不足 `3 KB`，需要零行为变更瘦身至 `<= 3,365,000 B`。
2. `ProductSidebar` 中 `.sg-brand-row` 位于 `.sidebar-top` 下方产生 `76px` 垂直位移；`A16b / A02b / 55b / 32 / 32b` 为 Top-5 像素差高点（峰值 `pixelmatch = 43.017%`）。
3. 仓内 `assets/stitch-design-system/baseline/2.7/` 仍为旧 `158` 屏（`148` App 屏）且 `app13` 未在新壳层重录至 `13/13 passed`。
4. 尚无覆盖全部静态视图（45+）、动态 Chat-UI（22+）与 10 主题/`x-large`/3 物理断点的 `vercel-labs/agent-desktop 1.4.1` 真实 Electron AXTree 零失败验收套件。

## Decision

1. **步骤 1（`worker-bundle-top5`，`b6141844`）**：
   - 在 17 份桌面样式表应用 Chromium 136 原生 CSS 嵌套 `.sage-desktop { ... }`（保留全部单测钉死子串），将 `desktop-bundle.js` 从 `3,387,073 B` 压缩至 `3,354,353 B`（加入步骤 3 的 6 项实机修复后终值 `3,355,250 B`，净减 `-31,823 B`），收紧 `wave-m1` 上限至 `3,365,000 B`。
   - 将 `.sg-brand-row`（`78×24`）内联至 `42px` `.sidebar-top` 内 `.window-dots`（`60px`）右侧（`x = 80px > 76px`，零遮挡 macOS 红绿灯，折叠/`800×900` 避让限定 `[data-macos-traffic-lights="true"]`），消除 `76px` 侧栏偏移（`03`/`03b` 侧栏差 `13.69% → 7.76%`）。
   - 修复 Top-5 差异屏：`A16b`（`43.017% → 7.468%`，`400px` 抽屉 + `25%` 遮罩 + `480px` 弹窗 + 双态胶囊）、`A02b`（`40.781% → 7.191%`，视口 `1024×900 → 1440×900`）、`55b`（`33.072% → 8.694%`，`--sage-surface` 表体）、`32b`（`21.246% → 9.573%`，`820px` 宽）、`32`（`19.526% → 10.866%`，紧凑 `660px`）。
2. **步骤 2（`Live Stitch Puller Shards 1+2` + `worker-baseline-reseal`，`75c74d8b`）**：
   - 以 `concurrency <= 2` 零失败拉取线上 Stitch `11167952065278097692` 全部 **`165/165`（`155/155` App 端）`live_mcp` 原始 HTML**（165/165 保留 `data-stitch-original-src/href`）与最新 `designMd`（`58,422 B`，`sha256 = 849a6f17aa298f4518e1e9c9a516f8c99f93b6dfa711227224155ceb97aa97bb`）。
   - 原子更新 `assets/stitch-design-system/baseline/2.7/*.html`（165 文件）、`docs/specs/stitch-27-{baseline-index,viewport-manifest,app125-coverage-map}.json`、`apps/sage-shell/DESIGN.md`（同步线上 47 色与表 A 规则并保留 ADR-0653 6 项暗面键）与 `scripts/gates/stitch-baseline-integrity.mjs` `PIN`（`165/155/849a6f17...`）。
   - 重渲 `165/165` 规范基准并重录实机 `pilot`（`5/5 passed`）与 `app13`（**`13/13 passed`，`0 failed, 0 invalid`**），`stitch-baseline-integrity` 与 `stitch-visual-parity` 均 0 违规通过。
3. **步骤 3（`worker-agent-desktop`，`8d938cc3` + `6c4d348c`）**：
   - 新增 `scripts/acceptance/agent-desktop-full-ui-ux-audit.mjs`（本地回环 Mock 服务 + 隔离脱敏 `$SAGE_ROOT` + 直接启动 Electron `--force-renderer-accessibility --use-mock-keychain` + 按 `PID` 锁定 `--window-id`、零 `--app Sage` + 物理 `resize-window` + 只读 DOM 几何交叉校验）。
   - 检出并当场修复 6 项实机产品缺陷（`U35-REAL-01..06`）：`x-large` 侧栏项与分组链接高度 `<36px`、`33` 页「资料」按钮拉伸至 `55px`、`32/32b` 可见文案泄露 `（/.sage/experts）`、三类浮层缺文档级 `Escape` 监听、以及点击账号菜单「实时用量与上下文」时卸载节点触发 outside-click 冒泡瞬关 `#usage-popover-dialog`。
   - 复跑全量真机审计达成 **`121/121 PASS`（`Matrix-A 68/68`、`Matrix-B 33/33`、`Matrix-C 20/20`，`failed = 0`，`orphanClean = true`）**，落盘 `/private/tmp/sage-appui-u0/agent-desktop-full-audit-report.json`。

## Alternatives considered

- 在 `web-harness` 中硬编码静态 Stitch 原型文案将 `pixelmatch` 中位数强压至 `<= 3.0%`（否决：违反 P-02 反仪器假绿原则；主列面色差已验证 `0.00%–0.03%` 且垂直偏移 `0px`）。
- 覆盖 `apps/sage-shell/DESIGN.md` 移除 6 项 ADR-0653 暗面键（否决：破坏 `desktop-design-md-sync.spec.ts` 全角色可追溯断言）。

## Consequences

### 包体与 155 屏 `live_mcp` 同引擎成绩单（`/private/tmp/sage-appui-u0/u35-resealed-155-report.json`）

| 指标 | Wave U3（155 屏） | Wave U3.5（155 屏 `100% live_mcp`） |
| --- | --- | --- |
| `desktop-bundle.js` | `3,387,073 B` | `3,355,250 B`（`-31,823 B`，`<= 3,365,000 B`） |
| `live_mcp` 覆盖 / `readyOk` | `48/155` / `155/155` | `155/155`（全库 `165/165`）/ `155/155`（`sizeMismatch=0`） |
| `pixelmatch (t=0.1)` mean / median / p90 / max | `5.869%` / `4.986%` / `6.955%` / `43.017%` | `5.106%` / `4.953%` / `6.869%` / `10.866%`（峰值 `-32.151 pp`） |
| `maxCh > 18` mean / median / p90 / max | `13.181%` / `12.250%` / `18.263%` / `48.350%` | `12.182%` / `12.181%` / `17.158%` / `31.047%`（峰值 `-17.303 pp`） |
| 工艺红线（盒套盒 / 压扁 / 单行折行 / 非动画 `opacity<1` / `border-t`） | `0 / 0 / 0 / 0 / 99.59%` | `0 / 0 / 0 / 0 / 99.5%` |
| 实机 `app13` / `pilot` | `9/1/3`（未重封） | **`13/13 passed`** / **`5/5 passed`**（`0 failed, 0 invalid`） |

### 真机 `agent-desktop 1.4.1` 审计与红线守恒

- 真机审计总计 **`121/121 PASS`（`failed = 0`）**：Matrix A `68/68`（含 12 设置页与 `A13→A13b`）、Matrix B `33/33`（含实时流式发送、4/4 核算卡、律衡门禁与全部商业闭环态）、Matrix C `20/20`（10 主题 + `x-large` + 物理 `resize-window` `1440→1024→800`）。
- 6 项实机发现缺陷（`U35-REAL-01..06`）已全部当场根治并复验归零。
- 临界行数守恒：`src/main/index.ts=1432`（`<= 1460`）、`observed-pages.tsx=315`（`<= 420`）、`client-readout-parsers.ts=613`（`551..620`）、`desktop-composer.tsx=548`（`501..580`）、`extensions-page.tsx=310`（`<= 395`）、`styles-overhaul.ts=508`（`451..799`）、`styles-craft.ts=151`（`< 220`）、`new-expert-wizard-page.tsx=791`（`< 800`）。
- `106/106` 静态路由零新增；所有未解冻商业/契约/品牌文件相对 `5b0dd8b0` 保持 `0` 字节改动。
