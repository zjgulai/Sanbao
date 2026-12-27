---
title: Wave D5 · Atelier 3.0 底座九层 Z-Index/Portal、DSH 原生五闭环与 Layer 3/5 发现面去噪收口
doc_type: note
module: sage-shell
topic: wave-d5-foundation-dsh-and-discovery
status: implemented
created: 2026-12-27
updated: 2026-12-27
owner: self
source: human+ai
---

# Wave D5 · Atelier 3.0 底座九层 Z-Index/Portal、DSH 原生五闭环与 Layer 3/5 发现面去噪收口

对应决策：[ADR-0725](../../../adr/ADR-0725.md)。前置基线：Wave D4（[ADR-0724](../../../adr/ADR-0724.md)）、Wave D3（[ADR-0723](../../../adr/ADR-0723.md)）、Wave D2（[ADR-0722](../../../adr/ADR-0722.md)）与 Wave D1（[ADR-0721](../../../adr/ADR-0721.md)）。设计规范：[DESIGN-3.0-ATELIER.md](../../../design/DESIGN-3.0-ATELIER.md)。

## Problem

Wave D4 收口五大工作台、多模态原语与输入岛后，仍遗留三组系统级体验与无障碍缺口：

1. **底座层叠、几何头像与财务口径**：全站缺乏 9 层 `--z-*`（`0..80`）统一层级、视口边缘 `< 12px` 自动翻转的 `PortalFloatingLayer`、三态几何头像圆角规则与图标按钮 `title`/`aria-label` 全量清零；`A08g` 瀑布图与 `excel` 公式需做到零误差且可直接粘贴 Excel（无 `//` 注释）。
2. **DSH 原生运行态可感知度**：长对话缺乏自动压缩细线与保留规则展开、后台任务缺乏 Flighty 级 `3/5 步骤 · 已耗时 01:14` 与 `关闭窗口仍会在后台运行` 微遥测、活跃会话输入框缺乏 `主责 · 模型` 与权限预设微标以及图片遇纯文本模型软提示、执行中缺少排队追问 `[立即插队]` / `[撤回]` 槽，且侧聊抽屉缺少 `A10a` `[转为独立任务 ↗]`。
3. **Layer 3/5 发现面噪音与术语泄漏**：`A01` / `A01b` 顶部冗重，`A20c` 存在多胶囊及 `ADR-0687`/`partial_blocked`/`sha256` 泄漏，`A21` 暴露 `browser_snapshot`，`A18` 撤销缺少独立的 `460px` `z-50` 危险确认弹窗，`A15/45` 缺少精简 `L3 已验证` 微点与 `24px` 归属专家印章。

## Decision

1. **底座与预算（`foundation`）**：
   - 将 `MAX_DESKTOP_BUNDLE_BYTES` 在 `scripts/gates/gate-bundle-footprint.mjs`、`apps/sage-shell/scripts/build-renderer.mjs`、`verify-atelier3-craft.mjs` 与相关测试中放宽至 `3,650,000 B`（零新增运行时依赖）。
   - 采用 Option B 在 `src/product/motion-tokens.ts` 集中发射 `--z-canvas: 0` 至 `--z-lockscreen: 80` 及 `--atelier-accent: var(--sage-brand)`（`SAGE_DESKTOP_CSS` 保持零 hex/rgb/hsl/gradient/custom-prop-decl/var-fallback），同步加入 `desktop-page.spec.tsx` allowlist。
   - 新增 `ui/portal-layer.tsx`（`createPortal` 至 `.sage-desktop`、`< 12px` X/Y 自动翻转、脱离 DOM 的测试环境内联回退）并接入 `InfoPopover`、`MenuSurface` 与脚注浮标；统一三态头像圆角（`999px / 8px / 6px`）与单字 `translateY(-0.5px)` 居中；补全纯图标按钮中文 `aria-label` 与 `title`。
   - 闭合 `harness-d4-scenarios.ts` 中 `A08g` 德国站 19% VAT 瀑布图（`41.50 - 6.63 - 6.23 - 5.80 - 3.18 - 4.80 - 5.20 = 9.66`，全店 `€36,480`、主推款 `€17,794 / 1,842 台`）与零 `//` 注释 `=LET(...)` 公式。
2. **DSH 原生运行态 5 闭环（`dsh-runtime`）**：
   - 新增 `session/context-compaction-divider.tsx`、`composer/composer-runtime-bar.tsx`（Option C：仅在 `sessionColumn && (expertLocked || executing || paused)` 渲染，避免破坏 Home 预会话契约；含 `ComposerMultimodalSoftHint` 保留附件切回多模态）。
   - 更新 `session-batch-progress-card.tsx`、`harness-scenario-presets-m61.ts`（`m61-a07-session-running` 5 步 2 产物，`3/5 步骤 · 已耗时 01:14`）、`session-main-column.tsx`（执行期排队追问 `[立即插队]` / `[撤回]`）、`session-side-chat-drawer.tsx` 与 `session-view.tsx`（`A10a` `[转为独立任务 ↗]` 调用真实 `forkDesktopDraft` 并离线回退）。
   - 根治真机抽检与无头验收发现的两处 `styles-atelier-stage.ts` 缺陷：`.composer-atelier-island .send-button.composer-stop-pill{width:auto;min-width:max-content;padding:0 12px}` 消除 `■ 停止` 挤压裁切；`.sage-batch-progress .sage-batch-chip[data-batch-state="running"]{color:var(--sage-tag-text)}` 修复 `3.90:1` 对比度缺口。
3. **Layer 3/5 发现面去噪（`discovery`）**：
   - `A01` / `A01b` 收敛为 2 层顶栏（`data-wf-topbar-layers="2"`，`data-zone0-inline="false"`，`95px / 900px = 10.56% <= 22%`），保留 `unavailableReason !== undefined` 旧契约分支与双列 `.wf-card-grid`；官方源说明收入 `InfoPopover`，去重重复重启提示，`DS1-B4` 改为纯色 `<AtelierSkeleton />`。
   - `A20c` 彻底清除 `ADR-0687`/`partial_blocked`/`sha256` 可见与 DOM 泄漏（`data-overall-state="partial-locked"`、`校验指纹`），以进度条 + 2 列细线 `<StatusDot>` 表替换胶囊堆叠（胶囊数 `0 <= 2`）。
   - `A21` 通过 `sanitizeCapabilityTerm` 将 `browser_snapshot` 映射为 `页面结构快照`；`A18` 收敛为 4 段抽屉 + `断开并撤销授权` 弹出 `460px` `z-50` `var(--sage-danger)` `ConfirmDialog`（默认聚焦 `取消`）；`A15/45` 精简 `L3 已验证` 微点、展示最多 3 枚 `24px` 专家矿物印章并保持无正文技能实色禁用。
   - 在 `extensions/styles-mcp.ts` 修复 `.wf-search-s3 input::placeholder`（`3.91:1 → >= 5:1`）与 `.market-kind`（`4.45:1 → >= 5.4:1`）。

## Alternatives considered

- 在 `SAGE_DESKTOP_CSS` 内声明自定义属性 `--z-*` 与 `var(--z-portal, 60)` 回退（否决：会触发 `desktop-page.spec.tsx:546-550` 既有令牌守卫失败，改由 `motion-tokens.ts` `:root` 发射并白名单放行）。
- 修改 `ui/styles-v2-shell.ts` 与 `styles-ui.ts` 全局选择器（否决：在各工作组已归属的 `styles-atelier-stage.ts` 与 `styles-mcp.ts` 以更高特异性局部覆盖，零触碰无关文件）。

## Consequences

| 指标 | Wave D5 实测 | 门槛 |
| --- | --- | --- |
| `apps/sage-shell/lib/main/desktop-bundle.js` | **`3,387,255 B`**（bundle `3,374,950 B`） | `<= 3,650,000 B` |
| `compileMinifiedDesktopCss()` | **`420,395 B`** | 零渐变 / 零告警 |
| `src/main/index.ts` / `session/styles-session.ts` | **`1431`** / **`223`** 行 | `=== 1431` / `=== 223` |
| `page.tsx` / `session-view.tsx` / `desktop-composer.tsx` | **`742`** / **`769`** / **`561`** 行 | `<= 750` / `<= 790` / `501..561` |
| `styles-overhaul.ts` / `ui/styles-craft.ts` / `extensions/styles-mcp.ts` | **`474`** / **`137`** / **`166`** 行 | `451..799` / `< 220` / `<= 220` |
| `A01` 顶栏高度占比 / `A20c` 胶囊数 / 未命名图标按钮 | **`10.56%`**（`95px`） / **`0`** / **`0`** | `<= 22%` / `<= 2` / `=== 0` |
| 冻结文件相对 `main` diff / 静态路由守恒 | **`0 B`** / **`106/106`** | `0 B` / `106/106` |

## Verification

- **Tier 1 Fast 5-Piece Gate**（严格串行，不跑 17 分钟 `gate:strict`）：
  1. `contracts-pin-integrity` + `sage-shell-pin`
  2. `pnpm --dir apps/sage-shell typecheck`
  3. 12 份专项 `vitest`（含 `wave-d5-atelier-discovery-and-dsh.spec.tsx`）+ `gate-bundle-footprint.test.mjs`
  4. 核心静态快门禁（`craft-27`、`bundle-footprint`、`sage-route-authority` `106/106`、`adr-agent-records`、`adr-index`、`adr-note-links`、`docs-link-integrity`、热点行数与冻结文件 diff）
  5. `node scripts/acceptance/verify-atelier3-craft.mjs --report /private/tmp/sage-design-3-d5/verify-atelier3-craft-report.json`
- **真实 Electron 验收（`agent-desktop 1.4.1` 纯无头 CLI，零 `Google Chrome.app`，零 `--headed`，`pageErrors=[]`，`trafficLightOverlaps=[]`）**：
  - `/private/tmp/sage-design-3-d5/d5-01-a01-workflows-2layer.png`
  - `/private/tmp/sage-design-3-d5/d5-02-a20c-a18-drawers.png`
  - `/private/tmp/sage-design-3-d5/d5-03-a07-dsh-closures.png`
- **已知非本波归属测试**：`apps/sage-shell/test/product-app/extensions-m5-failures-and-cards.spec.tsx:239`（不在本波 Tier 1 清单）仍断言已移入 `InfoPopover` 的旧内联文案 `'仅展示 Sage 官方源的未安装扩展包'`，本波未改动该非归属测试。
