---
title: Wave D4 · Atelier 3.0 实时舞台五大工作台、多模态原语、输入岛十态与 WCAG AA 工艺收口
doc_type: note
module: sage-shell
topic: wave-d4-live-stage-multimodal-and-craft
status: implemented
created: 2026-12-27
updated: 2026-12-27
owner: self
source: human+ai
---

# Wave D4 · Atelier 3.0 实时舞台五大工作台、多模态原语、输入岛十态与 WCAG AA 工艺收口

对应决策：[ADR-0724](../../../adr/ADR-0724.md)。前置基线：Wave D3 双舞台与杂志对话流（[ADR-0723](../../../adr/ADR-0723.md)）、Wave D2 入口与 ⌘K（[ADR-0722](../../../adr/ADR-0722.md)）及 Wave D1 底座（[ADR-0721](../../../adr/ADR-0721.md)）。设计规范：[DESIGN-3.0-ATELIER.md](../../../design/DESIGN-3.0-ATELIER.md)。

## Problem

Wave D3 搭建双舞台框架后，仍存在四类体验与门禁缺口：

1. **五大交付工作台未接入 `840px` 右侧舞台**：`A08f`（核算）、`A08e`（情绪与律衡门禁）、`A08c`（诊断）、`A08d`（市场洞察四级证据）与 `23`（内容审核）挤在窄对话列，`A08f` 缺参占位符与 `verify-appui-closure.mjs` `P0-03` 仍用 ASCII `-` 而非中文 `—`，商务与申诉卡片存在机器腔残余。
2. **缺少电商与运营多模态原语**：折线/瀑布图、可排序宽表、带行号代码块、行内脚注浮标、工具胶囊、视觉审图瑕疵标注与前后滑杆对比、主动澄清卡、原地可编辑草稿与专家交接细线尚未组件化；且首次合入后 `desktop-bundle.js` 达到 `3,370,880 B`（超出 `3,362,000 B` 目标与 `3,365,000 B` 硬帽）。
3. **输入岛缺少长粘贴保护与拖拽反馈**：超过 `1,500` 字的长文本粘贴会撑爆输入框，拖拽文件缺少 `.composer-drop-overlay` 反馈，运行态需保证 `停止` 胶囊可用且输入框仍可编辑。
4. **验收脚本漏检 `oklab(...)` 对比度与剪贴板失焦**：`verify-atelier3-craft.mjs` 原 `parseRgba()` 无法解析 `color-mix(in oklab, ...)` 计算色，导致 4 处真实 WCAG 2.2 AA `< 4.5:1` 缺陷未能及时暴露；同时真实 Electron 截图复核发现代码块行号横排与 `①` 徽标压字两处视觉瑕疵。

## Decision

1. **五大工作台舞台适配器与凭证去机器腔**：
   - 新增 `apps/sage-shell/src/product/app/desktop/session/stage/artifact-stage-adapters.tsx`（单向 `import type` 依赖 `artifact-stage-pane.tsx`，`WorkbenchThreadEntry` 归位于 `artifact-stage-pane.tsx` 以消除 `sage-architecture-rules` 值导入环），统一注册 `workbench-a08f`、`workbench-a08e`、`workbench-a08c`、`workbench-a08d`、`workbench-s23` 与 `multimodal-stage` 六类舞台视图。
   - 更新 `DeterministicCalculatorCard.tsx`（`A08f`）缺参占位为字面量 `—` 并精简 4 字段原位补参重算表单；同步更新 `scripts/acceptance/verify-appui-closure.mjs` `P0-03` 校验字面量（`—` 与 `det-calc-value-missing">—<`）。
   - 精简 `extensions/store-run-lifecycle-cards.tsx`（并修复 `StoreCancelSettlementCard` 标题前导空格回归）；升级 `session-sentiment-workflow-card.tsx`、`CommerceDiagnosticsCard.tsx`、`MarketInsightsCard.tsx`、`content-review-card.tsx` 与 4 份凭证/申诉卡（全小写 `credits`、`tabular-nums`、`src/product/` 零机器腔）。
2. **六大多模态原语与 `highlight.js` 语法裁剪**：
   - 新增 `apps/sage-shell/src/product/app/desktop/session/multimodal/`（`multimodal-charts.tsx`、`multimodal-table.tsx`、`multimodal-code-block.tsx`、`multimodal-inline-rich.tsx`、`multimodal-visual-stage.tsx`、`multimodal-interactive-cards.tsx`、`index.ts`），全程零 `<linearGradient>`/`<radialGradient>`。
   - 在 `apps/sage-shell/src/product/app/markdown.tsx` 移除 `c`、`cpp`、`csharp`、`go`、`java`、`php`、`rust`、`css` 共 8 个低频/非电商语法，保留 14 个语法并新增 `liquid: 'xml'`、`excel: 'ini'`、`formula: 'ini'` 别名。
   - `multimodal-charts.tsx` 如实记录磁盘实测字节：`src=6,326 B`，`esbuild.transformSync` `min_utf8=3,779 B`，`esbuild.build(bundle:false)` `min_utf8=3,792 B`（保留双图、`[图表 | 底层数据表]` 切换、键盘/悬停浮标与 6 域实色）。
3. **悬浮输入岛十态与 Web Harness `a08g`/`a08h` 场景**：
   - 新增 `apps/sage-shell/src/product/app/desktop/composer/composer-paste-and-drop.tsx` 并接入 `desktop-composer.tsx`，覆盖 `+ 资料`/`@ 专家`/`/ 技能`、占位符 `描述你的目标，敲 / 调能力，@ 呼叫专家…`、IME `isComposing` 守卫、`>1,500` 字粘贴自动折叠芯片（展开预览/移除，短文本直通）、`.composer-drop-overlay` 与运行态 `停止` 胶囊。
   - 新增 `apps/sage-shell/src/web-harness/harness-d4-scenarios.ts` 提供 `a08g`/`a08h` 演示数据（零字节进入 Electron `desktop-bundle.js`；`url-state.ts` 改用 `import type { HarnessD4Scene }` 消除 `sage-product-boundary` 重复导出）。
4. **CSS 无损瘦身、WCAG 2.2 AA 与视觉排版修复**：
   - 经多表安全嵌套与无冲突归并（并恢复全量 vitest 检出的 5 处 jsdom CSSOM/字面量契约规则），`compileMinifiedDesktopCss()` 由峰值 `414,050 B` 净减至 **`404,921 B`**（较 pre-Wave-D4 基线 `405,772 B` 净省 `-851 B`）。
   - 修复 4 处真实 WCAG 2.2 AA 对比度问题（`styles-atelier-stage.ts`：`.mm-footnote-sup` 与 `.mm-code-s3` 内 `.hljs-keyword` 改 `var(--sage-tag-text)` `5.25:1`，`.mm-table-filter::placeholder` 改 `var(--sage-muted)`；`styles-static-surface.ts`：`.sg-badge-brand` 改 `var(--sage-tag-text)` `5.45:1`）。
   - 修复 2 处真实 Electron 截图检出的排版瑕疵：`.mm-code-gutter` 加 `display:flex;flex-flow:column`（竖排 `1/2/3`）、`.mm-code-body pre{margin:0}`、`.mm-code-lang` 加 `text-transform:none`（保留 `Excel 公式`），并将 `multimodal-visual-stage.tsx` 编号徽标 `①`/`②` 移至框体左上角（`cx: b.x, cy: b.y`）消除压字。
   - 扩展 `scripts/acceptance/verify-atelier3-craft.mjs`：`DEFAULT_MAX_BUNDLE_BYTES = 3_362_000`、`session-view.tsx <= 790`、新增 `oklab(...)` 色彩解析、SVG 渐变元素扫描、CDP `Browser.grantPermissions` + `Emulation.setFocusEmulationEnabled` 真实剪贴板聚焦校验与完整 `report.waveD4` 断言。

## Alternatives considered

- 放宽 `desktop-bundle.js` 预算上限至 `3,375,000 B`（否决：经无损 CSS 归并与 `highlight.js` 低频语法裁剪压降至 `3,353,324 B`，稳守预算并预留余量）。
- 保留 `verify-atelier3-craft.mjs` 旧 `parseRgba` 而忽略 `oklab(...)` 报错（否决：准确解码 `oklab(...)` 后不仅证明 `hljs-title` `14.82:1` / `hljs-number` `7.25:1` 达标，还顺带捕获并修复了首页 `.sg-badge-brand` 真实 `4.05:1` 缺口）。
- 忽视 `d4-02` / `d4-03` 像素审查中的行号横排与 `①` 压字（否决：两处均在 15 行内根治并重新构建、复跑 `verify-atelier3-craft.mjs` 与复拍 Electron 真机图验证）。

## Consequences

### 包体、热点行数与工艺读数

| 指标 | Wave D3 终值 | Wave D4 实测 | 门槛 |
| --- | --- | --- | --- |
| `apps/sage-shell/lib/main/desktop-bundle.js` | `3,354,584 B` | **`3,353,324 B`**（raw `3,341,094 B`，余量 `8,676 B` / 硬帽余量 `11,676 B`） | `<= 3,362,000 B`（硬帽 `3,365,000 B`） |
| `compileMinifiedDesktopCss()` | `405,772 B` | **`404,921 B`**（净省 `-851 B`） | 零渐变 / 零告警 |
| `src/main/index.ts` / `session/styles-session.ts` | `1431` / `223` 行 | **`1431`** / **`223`** 行（`0` 改动） | `=== 1431` / `=== 223` |
| `page.tsx` / `session-view.tsx` / `styles-overhaul.ts` | `742` / `780` / `452` 行 | **`742`** / **`758`** / **`452`** 行 | `<= 750` / `<= 790` / `> 450 && < 800` |
| `multimodal-charts.tsx` 单文件体积 | — | **`src=6,326 B`** / `transformSync=3,779 B` / `build=3,792 B` | 零 SVG 渐变 |
| 冻结文件 diff 相对 `main` / 静态路由守恒 | `0 B` / `106/106` | **`0 B`** / **`106/106`** | `0 B` / `106/106` |

## Verification

- **单元测试**：`pnpm --dir apps/sage-shell test test/product-app/wave-d4-stage-multimodal-composer.spec.tsx` exit **`0`**（`6/6 PASS`）；涉及工作台/多模态/样式/Markdown 的专项单测均随 Phase 1 与终检全量 vitest 复验。
- **`verify-appui-closure.mjs` 说明**：因白名单外环境文件 `/private/tmp/sage-appui-u0/u35-resealed-155-report.json` 不存在，完整脚本按预期缺失输入退出 `1`；`P0-03` 两项源码断言已独立核验通过（`literalEmDash: true, footerBorder: true`）。
- **无头 `Ego Lite.app` 工艺与十表面终验**：`node scripts/acceptance/verify-atelier3-craft.mjs --report /private/tmp/sage-design-3-d4/verify-atelier3-craft-report.json` exit **`0`** — `ALL ATELIER 3.0 CRAFT ASSERTIONS PASSED.`：
  - `Browser`: `/Applications/ego lite.app/Contents/MacOS/ego lite`；`CSS`: `404,921 B`，`gradients=0`（含 SVG `<linearGradient>`/`<radialGradient>` `0`）。
  - `Wave D2`: `home=PASS`（`chrome=4.67%`, `capsules=4`），`cmdk=PASS`（`w=580px`, `pillErr=0px`），`toast/scrim=PASS`（`scrimA=0.48`）。
  - `Wave D3`: `editorial=PASS`, `stage1440=PASS`（`52+548+840`）, `stage1024=PASS`（`52+412+560`）, `stage800=PASS`（`52+748`）, `actionDock=PASS`。
  - `Wave D4`: `workbenches=[a08f=PASS, a08e=PASS, a08c=PASS, a08d=PASS, s23=PASS]`，`a08g=PASS`（`14px/1.72/680px`，排序、进度条 `4px`、真实复制 `✓ 已复制`、脚注浮标、工具详情全绿），`a08h=PASS`（交接细线、`①`/`②`、滑杆对比、澄清提交、草稿编辑与复制全绿），`composer=PASS`（三按钮、占位符、`>1,500` 字折叠、IME 回车守卫）。
  - `Seals`: `53/53` 模块与 DOM；`Settings`: `12/12` 次栏、`15 @ 36×22` 开关；`800×900`: `home=PASS, settings=PASS`；`Surfaces`: **`10/10 PASS`**。
- **真实 Electron 验收（`agent-desktop 1.4.1` 纯无头 CLI，零 `--headed`，零验证期 `Google Chrome.app`，`pageErrors=[]`，`trafficLightOverlaps=[]`，`52+548+840`，零残留 Electron 进程）**：
  - `/private/tmp/sage-design-3-d4/d4-01-a08f-calculators-stage.png`（`380,591 B`）：`A08f` `840px` 舞台展开、3 项 `—` 缺参占位与展开的原位头程补参表单。
  - `/private/tmp/sage-design-3-d4/d4-02-a08g-multimodal-charts-code.png`（`302,503 B`）：`A08g` `840px` 全宽 5 列盈利表、`Excel 公式` `✓ 已复制` 与 `Python` 竖排行号 `1/2/3`。
  - `/private/tmp/sage-design-3-d4/d4-03-a08h-visual-clarify-draft.png`（`334,472 B`）：`A08h` `840px` 视觉审图舞台、`①`/`②` 左上角无遮挡徽标、澄清卡与五点草稿卡。
- **补充备注**：终检 CSS 回归恢复 5 处 jsdom/字面量规则（`+85 B`）后已完整重跑 `build`（`3,353,324 B`）、`verify-atelier3-craft.mjs`（exit `0`）与 Gate 1–4；随后依 Gate 5 `gate:strict` 首轮检出项消除 `HarnessD4Scene` 重复导出与 `artifact-stage-pane ↔ artifact-stage-adapters` 值导入环（`-18 B`，`3,353,342 B → 3,353,324 B`），零视觉变化，并在 amend 后重跑 `CI=1 pnpm run gate:strict` 验签。
- **已知细节**：`d4-02` 代码块首行保留 Markdown AST 固有换行，不影响复制内容与功能；5 项串行终检门禁（`pin-consistency`、`typecheck`、`SAGE_REQUIRE_CONTRACTS=1 test`、`test:gate`、`CI=1 gate:strict` `81/81`）见最终提交验签记录。
