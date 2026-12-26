---
title: Wave D1 · Atelier 3.0 视觉底座、53 席矿物印章体系、CSS 无损瘦身与 10 表面双通道验收
doc_type: note
module: sage-shell
topic: wave-d1-atelier-3-foundation
status: implemented
created: 2026-12-27
updated: 2026-12-27
owner: self
source: human+ai
---

# Wave D1 · Atelier 3.0 视觉底座、53 席矿物印章体系、CSS 无损瘦身与 10 表面双通道验收

对应决策：[ADR-0721](../../../adr/ADR-0721.md)。前置基线：`Sage v0.3.5`（[ADR-0720](../../../adr/ADR-0720.md)，`main @ 1d6447655f002e444dfa4670a4b6dfc213ad10b5`）。设计规范：[DESIGN-3.0-ATELIER.md](../../../design/DESIGN-3.0-ATELIER.md)。

## Problem

在完成 `v0.3.5` 公证发布后，桌面端进入 Atelier 3.0 视觉底座升级（Wave D1），需同步解决五项结构问题：

1. `fashion-editorial` 默认表面仍停留在 Stitch 2.7 冷暖混合色阶与 `10px` 卡片圆角，缺乏完整的 `S0..S4` 五级纸面/黑曜石层级、实色暖石禁用态与统一 M3 动效令牌。
2. 53 位内置专家缺少按经营域区分的矿物印章色系与语义属性，目录、头像与个人资料页无法统一呈现 6 域视觉锚点。
3. 基础原语层缺少轻量 `StatusDot`、`InfoPopover`、`AtelierSkeleton`、`ThinkingDot` 及 4 档按钮尺寸体系，`PageHeader` 尚未提供轻量 `(i)` 规则说明浮层入口。
4. `desktop-bundle.js` 基线已达 `3,362,417 B`（距 `3,365,000 B` 硬帽仅余 `2,583 B`），在不减损功能的前提下必须先做安全 CSS 去重瘦身至 `<= 3,355,000 B`。
5. 缺少可复用的无头 Ego Lite 10 表面（5 主题 × 明暗）工艺自动验签脚本，确保零渐变、零实线盒套盒、零透明度禁用、WCAG 2.2 AA 对比度与 `800×900` 零红绿灯遮挡长期受控。

## Decision

1. **文档归档与 53 席 6 域矿物印章（`docs-seals`）**：
   - 归档 `docs/design/DESIGN-3.0-ATELIER.md`（`325` 行，版本 `3.0.0-atelier-d1`，清除全部本机绝对路径并通过 `checkDocsLinkIntegrity` 0 违规校验）。
   - 新增 `apps/sage-shell/src/product/experts/expert-seal-palette.ts`（`54` 行，摇树产物 `302 B < 700 B`），将 `MGT-001..003` 与 `AGT-001..050` 全部 53 席映射至 6 矿物印章域（`D1:8 / D2:8 / D3:7 / D4:15 / D5:9 [含 AGT-043] / D6:6`），并为自定义专家提供 `1..6` 确定性哈希。
   - 在 `expert-avatar.tsx`、`experts.tsx` 与 `expert-profile-view.tsx` 统一附加 `.expert-mineral-seal` 与 `data-seal-domain="1..6"`，保留 `<img>` 资产渲染与 `wave-m2` 预览头像契约。
2. **S0..S4 令牌升级、M3 动效令牌与安全 CSS 去重瘦身（`tokens-styles`）**：
   - 在 `theme-tokens.ts` / `theme-paints.ts` 新增 18 项令牌（`s4`、`s4-border`、`brand-soft`、`skeleton-peak`、`seal-ink`、`d1..d6`、`d1-soft..d6-soft`、`shadow-card`），将 `fashion-editorial` 升级为 Editorial Alabaster（浅色 `radius: 12px`、实色禁用 `#F1EDE5/#6B655D` `4.93:1`）× Anodized Obsidian（深色 `radius: 12px`、实色禁用 `#201D19/#8E867B` `4.67:1`），并将 `sage` 浅色 `action-pressed` 校正为 `#C5D1DF`（`11.85:1`）。
   - 新增 `apps/sage-shell/src/product/motion-tokens.ts`（`26` 行，导出 `--spring-stage`、`--spring-pill`、`--tactile-press` 及 `prefers-reduced-motion: reduce` 降级），由 `desktop-document.ts` 与 `build-web-harness.mjs` 统一注入文档 `<head><style>`。
   - 落地 4 档按钮、凹槽 `SegmentedControl`、隐匿边框表单控件、暖石骨架屏/呼吸微点、主侧栏浮动激活卡、设置 210px 次栏 `2px × 14px` 陶土激活条与 6 域矿物印章样式；同步去重冗余规则，使 `compileMinifiedDesktopCss()` 由 `449,918 B` 降至 **`431,771 B`**（`-18,147 B`），并保持 `.sage-desktop .home-page:has(.welcome-content.sg-home) .composer textarea` 顶层规则以兼容 jsdom 解析。
3. **Atelier 基础原语与锁定壳层拓扑（`primitives-shell`）**：
   - 新增 `apps/sage-shell/src/product/app/desktop/ui/atelier-primitives.tsx`（`110` 行），导出 `StatusDot`、`InfoPopover`（悬停/点击切换、外部点击与 `Escape` 关闭并恢复焦点）、`AtelierSkeleton`、`ThinkingDot`。
   - 升级 `button.tsx`（`55` 行，新增 `outlined` 与 `sm/md/lg`）、`choice-controls.tsx`（`63` 行）与 `field-controls.tsx`（`81` 行），强化 `ds1-solid-disabled` 与 `aria-disabled`；升级 `page-header.tsx`（`93` 行）增加 `infoTooltip` 并保留 `PageHeaderZone0Context`。
   - 保持 `desktop-sidebar-shell.tsx`（`550` 行）顶层导航数组与 `settings-view.tsx`（`303` 行）12 项次栏顺序零字节变动。
4. **无头 Ego Lite 工艺验签与单测收口（`acceptance-tests` + `verifier`）**：
   - 新增 `scripts/acceptance/verify-atelier3-craft.mjs`，严锁 `resolveSageBrowserExecutable()` 解析为 Ego Lite，基于临时目录回环 Web Harness 与原生 CDP WebSocket 扫频核心页面、53/53 矿物印章、12 项设置次栏 + 陶土指示条 + `36×22px` 开关、`800×900` 红绿灯避让及全部 10 主题表面。
   - 同步 `theme-tokens.spec.ts`、`style-matrix.spec.ts`、`theme-a2.spec.ts`、`fixtures/theme-a2-paints.json`、`desktop-design-md-sync.spec.ts`、`desktop-design-scale.spec.ts`、`stitch-27-disabled-contrast.spec.ts`、`stitch-theme-authority.spec.ts`、`desktop-srg-stitch-and-closures.spec.tsx`、`desktop-page.spec.tsx`、`wave-m2-shell-geometry-and-appearance.spec.ts` 与 `wave-m6-v2-148-grand-slam-matrix.spec.ts`，并新增 `apps/sage-shell/test/product-app/wave-d1-atelier-foundation.spec.tsx`。

## Alternatives considered

- 直接修改冻结的 `apps/sage-shell/DESIGN.md` 来适配旧单测（否决：违反 Wave D1 冻结红线，旧 2.7 基线须原样保留至 Wave D9）。
- 依赖外部 `playwright-core` 驱动无头验收脚本（否决：仓库既有原生 CDP WebSocket 模式无外部依赖且可与 `scripts/lib/browser-executable.mjs` 直接组合）。
- 将 `--sage-d1` 对 `--sage-d1-soft` 按正文 `4.5:1` 强制改暗（否决：该对仅用于 `1px` 非文本头像描边，适用 WCAG 1.4.11 `>= 3.0:1`，实测 `3.94:1`；软标签正文走 `--sage-tag-text` 对 `--sage-brand-soft` `>= 4.5:1`，回退首字母印章走 `--sage-seal-ink` 对 `--sage-d1..d6` `>= 4.5:1`）。

## Consequences

### 包体与热点行数实测

| 指标 | 基线（`main`） | Wave D1 实测 | 门槛 |
| --- | --- | --- | --- |
| `apps/sage-shell/lib/main/desktop-bundle.js` | `3,362,417 B` | **`<= 3,355,000 B`**（初版 `3,348,465 B`，Gate 3 补齐 CSS 后仍净省 `> 13 KB`） | `<= 3,355,000 B`（硬帽 `3,365,000 B`） |
| `compileMinifiedDesktopCss()` | `449,918 B` | **`431,771 B`**（`-18,147 B`） | `<= 435,000 B` |
| `styles.ts` / `ui/styles-craft.ts` / `ui/styles-static-surface.ts` | — | `427` / `155` / `221` 行 | `<= 520` / `< 220` / `< 260` |
| `styles-overhaul.ts` / `session/styles-session.ts` | — | `452` / `223` 行 | `< 800` / `< 240` |
| `settings/settings-view.tsx` / `main/index.ts` | `303` / `1431` 行 | `303` / `1431` 行 | `<= 420` / `<= 1432` |
| 冻结文件 diff 相对 `main` | `0 B` | **`0 B`** | `0 B` |

### 诚实边界说明

- `时尚·编辑` 主题卡片既有文案仍保留历史字面量 `圆角 10px`（已在真机截图巡检记录，留待后续文案/外观页精修波次统一刷新，不混入本波基础底座范围）。
- 最终 5 项串行终验（契约 pin、typecheck、全量 vitest、`test:gate`、`CI=1 gate:strict`）由发布守护流程在单一原子提交后统一执行并落证。

## Verification

- `pnpm --dir apps/sage-shell typecheck`：exit `0`。
- `pnpm --dir apps/sage-shell build`：exit `0`，`desktop-bundle.js <= 3,355,000 B`（初版 `3,348,465 B`，Gate 3 CSS 补齐 `+809 B` 后由发布门禁实测复核）。
- 目标单测 10 套（含新增 `wave-d1-atelier-foundation.spec.tsx`、`desktop-orphan-classes.spec.ts`、全量主题/对比度/白名单单测）：**`10/10` 文件、`164/164` 用例 PASS**。
- `node scripts/acceptance/verify-atelier3-craft.mjs`（无头 Ego Lite）：exit **`0`** — 浏览器路径严格命中 Ego Lite，静态/运行时渐变 `0`，盒套盒 `0`，禁用态 `opacity === 1` 达 `100%`，矿物印章模块与 DOM 均为 `53/53`（`8/8/7/15/9/6`），设置次栏 `12/12` + 陶土指示条 + `15` 个 `36×22px` 开关，`800×900` 首页/设置零溢出零红绿灯遮挡，**`10/10` 表面 PASS**。
- `agent-desktop 1.4.1` 真实 Electron 壳层烟测与三屏截图（隔离临时 `$SAGE_ROOT`、PID 锁定窗口、干净退出零残留进程）：**`11/11 PASS`**（`A=7/7, B=1/1, C=3/3`，`failed=0`），覆盖 `1440×900` 首页、`1440×900` 设置与 `800×900` 紧凑态，零水平溢出、零红绿灯遮挡。
- `node scripts/gates/adr-agent-records.mjs --write` 已同步刷新 `docs/adr/decisions.json`。
