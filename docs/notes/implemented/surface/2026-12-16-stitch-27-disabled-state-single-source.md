---
title: 默认主题禁用态按 Stitch 2.7 回归实色 raised/faint 并补齐对比度判据
doc_type: architecture
module: sage-shell
topic: stitch-27-disabled-state-single-source
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
source: human+ai
---

# 默认主题禁用态按 Stitch 2.7 回归实色 raised/faint 并补齐对比度判据

- 决策依据：[ADR-0653](../../../adr/ADR-0653.md)（Stitch SageOS 2.7 为唯一视觉权威）与 [ADR-0653](../../../adr/ADR-0653.md) D7 的常驻规则；本文不新增 ADR——它是既有权威的落实，不是新架构决策。
- 同族前科：[复发故障总账](../../../pitfalls-playbook.md) P-02（仪器假绿）、P-03（知道没有变成拦住）、P-92（本次新增）
## Problem

`apps/sage-shell/DESIGN.md`（与线上 Stitch design system 的 `designMd` 逐字节一致）在 Craft Addendum 第 540 行与 Quick Audit Gate 第 549 行写了两条硬约束：

> 禁用态禁止用透明度降级，必须用实色 `var(--sage-raised)` 底 + `var(--sage-faint)` 字；文本对比度 `>= 4.5:1`，交互边界 `>= 3.0:1`。

默认主题 `fashion-editorial` 的实现没有遵守它：

| 表面 | `disabled` 现值 | `disabled-text` 现值 | 对比度 | 来源 |
| --- | --- | --- | --- | --- |
| light | `#edf2f8` | `#b9c5d1` | **1.56:1** | 回落到已退役的 2026-11-06 Figma 冷蓝 base |
| dark | `#25211d` | `#6b655c` | **2.77:1** | `disabled` 回落成 `bubble`；`disabled-text` 是未在任何设计源定义的私造值 |

两值均违反设计自己的 AA 红线。影响面实测 36 处（`grep -rn "sage-disabled"`），覆盖 `button:disabled`、`.sg-field:disabled`、`.sg-select:disabled`、`.sg-switch:disabled`、`.sg-checkbox`、`.sg-segmented-item:disabled`、`.send-button:disabled`、`.login-primary:disabled`、`.wf-disabled-cta`、`.ws-undo-state-pill`、`.excel-diff-confirm:disabled` 等几乎所有禁用态控件。

**为什么 74 条门禁一条都没红**（这是本次要记录的根因，而不只是改两个色值）：

1. `gate:craft-27` 只判 4 条静态禁令（`opacity: 0.4/0.5`、`@layer`、`#c6f432` 作细线色、中性灰 `color-mix(in oklch)`）。它的文件头自述「本项**不**检查对比度实测值（需渲染）」。所以「没有写 opacity」被满足，而「用实色达到 AA」没人量。
2. `test/theme-a2.spec.ts` 第 47 行起**确实存在** WCAG AA 对比度断言，但它只对 `style === 'dark'`（legacy 别名）运行；其兼容等值循环也只跑 `sage` 与 `dark`。默认主题 `fashion-editorial` 不在其射程内。
3. `test/theme-tokens.spec.ts:127` 的用例标题原文是 `anchors the Figma final palette (locked 2026-11-06) — every token equals the pinned design value`——它把已退役的 Figma 调色板（含 `disabled: '#edf2f8'`、`disabled-text: '#b9c5d1'`）钉成「pinned design value」。ADR-0653 转移了视觉权威，却没有解除这条 Figma 锚。

这是「设计红线写在文档里、而量它的仪器只覆盖 legacy 别名」的形态：知道（文档明文）、也拦了一部分（craft-27 拦 opacity），但真正该拦的那一半（对比度）对默认主题是空的。

## Decision

1. **D1（取值单一来源）**：`fashion-editorial` 的 `disabled` 必须等于同表面的 `raised`，`disabled-text` 必须等于同表面的 `faint`。明面为 `#f4f0e8` / `#656058`，暗面为 `#221f1b` / `#9c9589`。取值不引入新颜色，调色板变更时自动跟随。
2. **D2（判据落点）**：新增 `apps/sage-shell/test/product-app/stitch-27-disabled-contrast.spec.ts`，断言三件事：`disabled === raised` 且 `disabled-text === faint`；明面 `raised` / `faint` 等于 `DESIGN.md` frontmatter 对应色值；明暗两面的禁用态文本对比度 `>= 4.5:1`。该测试经 `gate:sage-shell-quality`（`pnpm run test`）进入门禁。
3. **D3（口径收口）**：代码继续使用 `--sage-disabled` / `--sage-disabled-text` 两个变量名（36 处消费点不动），但它们的值必须等于 `raised` / `faint`。`gate:craft-27` 的 remediation 文字补一句说明这对变量名与 `raised` / `faint` 的等值关系，使门禁表述与代码用词一致。
4. **D4（不在本票射程）**：其余 4 套主题（`sage` / `sharp-electric` / `comfortable-legible` / `minimal-focus`）的禁用态仍来自 Figma 矩阵，尚未按真源对齐；`theme-tokens.spec.ts:127` 的 Figma 锚与 `theme-a2-compatibility.json` 冻结快照的退役另票处理（按 ADR-0015「确认不需兼容才移除旧路径」）。本票只钉默认主题，不把未完成的范围伪装成已完成。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 把 36 处 CSS 从 `--sage-disabled*` 改为直接写 `--sage-raised` / `--sage-faint` | 否决。改动面从 2 个键扩大到 36 处消费点，而语义上 `disabled` 是独立角色（将来可能需要与 `raised` 不同的值）；保留变量名、只对齐取值，改动最小且不丢失语义。 |
| 扩展 `theme-a2.spec.ts` 的 AA 断言到全部主题 | 否决作为本票载体。那张表的等值循环与 legacy `dark` 别名耦合，改动它会同时牵动旧快照退役；新开一条 spec 可以独立发、独立红绿，旧快照退役时不受牵连。 |
| 只改明面（用户最常见） | 否决。暗面 2.77:1 同样违反红线；且只修一半会让「禁用态已达标」这句话在暗面说谎。 |
| 用 `opacity` 或 `color-mix` 调淡 | 否决。Craft Addendum 明文禁止用透明度做禁用态；且 `gate:craft-27` 会拦 `opacity: 0.4/0.5`。 |
| 在 `theme-a2-compatibility.json` 里同步改值以保持一致 | 否决。该快照是待退役的旧 Figma 兼容契约（另票按 ADR-0015 退役）；往一份将被删除的文件里写新值等于制造第二个家。 |

## Consequences

- 默认主题的禁用态对比度从 1.56:1 / 2.77:1 提升到 **5.49:1 / 5.53:1**，明暗两面均满足 WCAG AA。
- 36 处禁用态控件在默认主题下不再出现 Figma 冷蓝色块；`sage` 等其余主题不受影响（它们的禁用态仍待另票对齐）。
- 新增一条带区分度的判据：变异自测实测，把明面改回冷蓝只红 light、把暗面改回 `bubble` 只红 dark，还原后文件逐字节一致。
- `gate:craft-27` 的 remediation 文字与代码用词收口，但它仍不检查对比度（需渲染）；对比度由新 spec 守。
- 其余 4 主题、Figma 锚退役与旧快照退役**仍然欠账**，未在本票伪装成完成；它们的对齐顺序与退役判据另票处理。

### 本票验证只用官方入口

官方入口是 `pnpm run test`（经 `apps/sage-shell/scripts/test.mjs`，用 Electron 43.3.0 可执行文件以 `ELECTRON_RUN_AS_NODE=1` 拉起 vitest）。本票的读数：

- 新 spec 单独（经 vitest 直跑，仅用于快速红绿循环）：3 passed。
- 官方入口 `pnpm run test`：**600/600 文件通过，5493 passed / 1 skipped，0 失败**，耗时 113.93s。
- **变更到达渲染层的证据**：实测 `renderSageStyleTokenCss()` 产出的 `html[data-sage-theme-effective="light"][data-sage-style="fashion-editorial"]` 块含 `--sage-disabled: #f4f0e8` 与 `--sage-disabled-text: #656058`，且**不含**旧冷蓝 `#edf2f8`；`src/main/shell/desktop-document.ts` 的 CSS 拼接顺序是 `renderSageThemeTokenCss()`（base）在前、`renderSageStyleTokenCss()`（overlay）在后，故 overlay 覆盖 base 生效。

> ⚠️ 调查过程中的一次真实教训：最初用 `./node_modules/.bin/vitest` 直跑，得到 `25 failed | 575 passed` 文件、`168 failed` 测试，错误签名指向 `The BusinessMatter store requires Electron 43.3.0 / Node 24.18.1.`。那是**测量假象**——裸 vitest 跑在宿主 Node 上，`process.versions.electron` 为 `undefined`，于是 `openBusinessMatterEventStore` 的 `assertPinnedRuntime()` 守卫必然抛错。官方入口下 Electron 43.3.0 内置 Node 24.18.1，守卫正常放行。结论：仓库无回归，**是我的仪器用错了入口**。已记入 [复发故障总账](../../../pitfalls-playbook.md) P-93（仪器用错入口 → 168 个测试假红）。
