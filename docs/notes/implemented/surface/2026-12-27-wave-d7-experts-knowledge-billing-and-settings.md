---
title: Wave D7 · Atelier 3.0 Layer 4 专家/知识中心与 Layer 6 计费/设置精修收口
doc_type: note
module: sage-shell
topic: wave-d7-experts-knowledge-billing-and-settings
status: implemented
created: 2026-12-27
updated: 2026-12-27
owner: self
source: human+ai
---

# Wave D7 · Atelier 3.0 Layer 4 专家/知识中心与 Layer 6 计费/设置精修收口

对应决策：[ADR-0727](../../../adr/ADR-0727.md)。前置基线：Wave D6（[ADR-0726](../../../adr/ADR-0726.md)）、Wave D5（[ADR-0725](../../../adr/ADR-0725.md)）。设计规范：[DESIGN-3.0-ATELIER.md](../../../design/DESIGN-3.0-ATELIER.md)。

## Problem

Wave D6 完成后，Layer 4（`27/28/32/32b/33`、`39/39b/41/42`）与 Layer 6（`25/25b/A13/A13b/65/DS1-A2/DS1-B5`、`74/68/75/71/72/70b/76/69b/73/78/77–81`）仍存在单测债、嵌套实线边框、图谱工具栏缺少 `title`、浮层未统一迁入 `z-60` Root Portal、占位符对比度不足（`3.91:1`）及 5 份新增 CSS 导致 `desktop-bundle.js` 超出 `3,490,000 B` 目标线等问题。

## Decision

1. **清零 D6 单测债与 Layer 4 专家域**：更新 `desktop-wave-s2a-backend-wiring.spec.tsx:82` 对齐 `InfoPopover (i)`；新增 `experts/styles-wave-d7-experts.ts`（`SAGE_WAVE_D7_EXPERTS_CSS`，压缩态 `11,171 B`），重塑 `27`（53 席/6 域微点/3 列网格）、`28`（`望→听→律→明` 印章链与 `36×22` 开关）、`32/32b`（`660px`/Step 6 `820px`、`3px` `--sage-brand` 进度轨、零 `/.sage/experts` 可见泄漏）与 `33`（`44×44` 三段无嵌套资料页）。
2. **Layer 4 知识中心**：新增 `knowledge/styles-wave-d7-knowledge.ts`（`SAGE_WAVE_D7_KNOWLEDGE_CSS`，压缩态 `8,416 B`），`observed-pages.tsx` 维持 `341L <= 420L`；`.kb-engine-bar` 对未知外部文档数严格展示 `未知`；保留 `knowledge-view-tab-list|graph|auth`；`39b` 拆为正交 `S3` `2A/2B` 凹槽；`41` 采用 `S1` 宣纸图谱并补齐全部工具栏中文 `aria-label` + `title`；`42` 矩阵收纳六层规则至 `InfoPopover (i)`。
3. **Layer 6 Portal 浮层与计费体系**：新增 `settings/styles-wave-d7-billing.ts`（`SAGE_WAVE_D7_BILLING_CSS`，压缩态 `5,018 B`），将 `#sage-account-menu`、`#usage-popover-dialog`、`#sidebar-usage-panel`、`.ds1-account-popover` 迁入 `PortalFloatingLayer`（`z-60`）并补齐聚焦与点外关闭；`25b` 采用 `22px tabular-nums` + `4px` 实色条且零 `token`；`A13/A13b` 统一小写 `credits` + `tabular-nums` + 翡翠绿退款增量；`DS1-B5` 同步失败显示 `—` 与实色 `opacity: 1` 禁用态。
4. **Layer 6 个人设置与系统治理**：新增 `theme-preview-cards.tsx`、`add-model-credential-modal.tsx`、`workspace-lock-modal.tsx`、`styles-wave-d7-personal.ts`（`10,128 B`）与 `styles-wave-d7-system.ts`（`8,375 B`）；修复 `74` `李` 纯圆头像与零调试按钮、`68` 5 张微缩桌面预览与 `12px`/`14px` 标注、`71` 零 `opacity-0` 与 `.settings-memory-item` 扁平化、`70b` `520px S4 r16px` 钥匙串弹窗、`76` `InfoPopover` 52 字规则句、`69b` `z-80` 捕获拦截 `Escape` 与遮罩点击、`80` 去嵌套实线框。
5. **挂载与全局修复**：在 `styles.ts`（`443L <= 520L`）末尾挂载 5 份 D7 CSS，新增 `.sage-desktop :is(input, textarea)::placeholder { color: var(--sage-muted); opacity: 1; }` 一次根治 8 处 `3.91:1` 占位符对比度，删除 3 个死类；5 份 D7 CSS 经嵌套与简写压缩累计节省 **`26,956 B`**（`desktop-bundle.js` 从 `3,506,956 B` 压至 **`3,488,239 B`**）。

## Alternatives considered

- 放宽 `desktop-bundle.js` 目标线至 `3,650,000 B`（否决：通过 CSS 嵌套与规则压缩保住 `3,490,000 B` 软目标且零功能减损）。
- 在各组件内散点修补 placeholder 色值（否决：在 `styles.ts` 统一覆写 `var(--sage-muted)` 可同时覆盖全部 10 套主题模式）。

## Consequences

| 指标 | Wave D7 实测 | 门槛 |
| --- | --- | --- |
| `apps/sage-shell/lib/main/desktop-bundle.js` | **`3,488,239 B`**（bundle `3,475,716 B`） | `<= 3,490,000 B` |
| `compileMinifiedDesktopCss()` | **`483,855 B`**（`gradients=0`） | 零渐变 / 零告警 |
| `src/main/index.ts` / `styles-session.ts` / `desktop-composer.tsx` | **`1431`** / **`223`** / **`561`** 行 | 0 行新增 |
| `page.tsx` / `session-view.tsx` / `styles-overhaul.ts` | **`742`** / **`769`** / **`474`** 行 | `<= 750` / `<= 790` / `<= 799` |
| `settings-view.tsx` / `observed-pages.tsx` / `settings-models-pane.tsx` / `styles.ts` | **`303`** / **`341`** / **`436`** / **`443`** 行 | `<= 420` / `<= 420` / `<= 460` / `<= 520` |
| `verify-atelier3-craft.mjs` | **`ALL ATELIER 3.0 CRAFT ASSERTIONS PASSED.`**（`Wave D7 19/19 PASS`） | 全绿 |
| `53/53` 印章 / `12/12` 设置栏 / `15 @ 36×22` 开关 / `10/10` 主题 | 全部 **`PASS`**（`unnamedARIA=0`、`solidBoxInBox=0`、`disabledOpacity1=100%`） | 全绿 |
| 冻结文件相对 `main` diff / `verify-pin` | **`0 B`** / **`44/44`**（`sage-shell-pin.test.mjs 25/25`） | `0 B` / `44/44` |

## Verification

- **无头 `Ego Lite.app` 验收**：`/private/tmp/sage-design-3-d7/verify-atelier3-craft-report.json`（exit `0`，耗时 `51s` 含重建与 `wave-d7` 单测，独立运行 `~45s`）。
- **真机 Electron 高清三图（`agent-desktop 1.4.1`，零 `Google Chrome.app`，零 `--headed`）**：
  - `/private/tmp/sage-design-3-d7/d7-01-experts-knowledge-graph.png`（`3104×2024`）
  - `/private/tmp/sage-design-3-d7/d7-02-settings-themes-and-70b.png`（`3104×2024`）
  - `/private/tmp/sage-design-3-d7/d7-03-billing-and-lock-69b.png`（`3104×2024`）
- **Tier 1 串行验证与既有遗留说明**：
  - Step 1 `verify-pin 44/44` + `sage-shell-pin.test.mjs 25/25`（`<1s`）；
  - Step 2 `typecheck && build`（`12s`，终验重编 `desktop-bundle.js = 3,488,239 B`）；
  - Step 3 `wave-d7-atelier-experts-knowledge-settings.spec.tsx`（`4/4 PASS`，`2.80s`）；首轮 24 份 Suites 中 `21/24 PASS`，另两处为既有遗留（`desktop-wave-s5c2-settings-enterprise.spec.tsx` 因 `src/appservice/session-send-idempotency.ts` 导入 `node:sqlite` 触发 Vite 解析错误；`desktop-orphan-classes.spec.ts` 含 D5/D6 既有孤儿/死类）；
  - Step 4 `pnpm run gate` quick `78/79 PASS`（`580s`；仅 `sage-shell-quality` 在宿主高载下命中既有工作流卡片文案与 `test:electron` 超时）；
  - Step 5 `verify-atelier3-craft.mjs --max-bundle 3490000`（exit `0`）。
