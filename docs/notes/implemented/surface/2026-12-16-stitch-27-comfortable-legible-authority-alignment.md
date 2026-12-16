---
title: Stitch 2.7 主题权威对齐第 2 批：comfortable-legible 55 格归零
doc_type: architecture
module: sage-shell
topic: stitch-27-comfortable-legible-authority-alignment
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
---

# Stitch 2.7 主题权威对齐第 2 批：comfortable-legible 55 格归零

- 决策依据：[ADR-0653](../../../adr/ADR-0653.md)；2026-12-16 用户裁定：第 1 批后按
  `comfortable-legible → sharp-electric → sage` 顺序，且「同意补」暗面 `action-pressed` 缺槽位。
- 前置批次：`docs/notes/implemented/surface/2026-12-16-stitch-27-minimal-focus-authority-alignment.md`（第 1 批，52 格）。
- 门禁：`apps/sage-shell/test/product-app/stitch-theme-authority.spec.ts`。

## Problem

`comfortable-legible` 明暗两面共 **55 格**漂移（light 27 + dark 28），分布在三处家：

- `theme-tokens.ts` `COMFORTABLE_LEGIBLE` overlay（20 格，含原先回落到 BASE 的 `danger` / `disabled` / `disabled-text`）；
- `theme-tokens.ts` `DARK_STYLE_OVERRIDES['comfortable-legible']`（19 格 + 暗面 `accent`）；
- `theme-paints.ts` `SAGE_APPROVED_PAINTS['comfortable-legible']`（明暗 15 格）。

暗面对齐后 `action-text` 变为 `on-primary`（`#0c1416`），压在旧值 `action-pressed` `#164951` 上
对比度只有 **1.87:1**（< 4.5），必须同批补暗面 `action-pressed`。权威主题块没有声明这个槽位
（只从 `:root` 继承 #d2cbbe）；用户裁定「同意补」。

## Decision

1. **明面 overlay（20 格）**：`raised` `#e9f0f1`、`overlay` `#dfeaec`、`bubble` `#f2f6f6`、
   `highlight` `#0c1416`、`faint` `#516367`、`divider`/`border` `#cde0e2`、`border-tertiary` `#e1ecee`、
   `brand-border`/`brand`/`accent` `#0f5e6b`、`focus`/`action-text`/`brand-action` `#0c1416`、
   `action` `#dfeaec`、`action-hover` `#cde0e2`、`brand-action-hover` `#0b4a54`；补 `danger` `#a83e3e`、
   `disabled` `#e9f0f1`、`disabled-text` `#516367`。
2. **暗面 override（19 格 + accent）**：`surface` `#172428`、`raised` `#1f3035`、`overlay` `#283d43`、
   `bubble` `#121c1f`、`highlight`/`focus` `#eef4f5`、`faint` `#9ab0b4`、`divider`/`border` `#2e444a`、
   `border-tertiary` `#223338`、`brand-border`/`brand`/`action`/`brand-action`/`accent` `#58b4c4`、
   `action-hover`/`brand-action-hover` `#72c5d3`、`action-text` `#0c1416`、`disabled` `#1f3035`、
   `disabled-text` `#9ab0b4`。
3. **paints（15 格）**：明面 `muted` `#3a4a4e`、`canvas-tertiary` `#516367`、`success` `#1f6f50`、
   `warning` `#8d520e`、`attachment` `#dfeaec`、`link`/`field-border` `#0c1416`；暗面 `sidebar` `#121c1f`、
   `ink` `#eef4f5`、`muted` `#b5c6c9`、`canvas-tertiary` `#9ab0b4`、`attachment` `#283d43`、
   `link`/`field-border` `#eef4f5`、`unread-text` `#0c1416`。
4. **补暗面 `action-pressed = #48909d`**：派生公式 `color-mix(in oklab, primary 80%, primary-text)`
   （与 `styles-craft.ts:31` active 同源）；`on-primary` 对其对比度 **5.10:1**（≥ 4.5）。该公式在
   `minimal-focus` 上正好复现既有 `#bfbfbf`。
5. 同步 `test/fixtures/theme-a2-paints.json` 的 `comfortable-legible` 两行、`style-matrix.spec.ts`
   的 overlay 断言 `brand: '#07717e'` → `'#0f5e6b'`。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 只对齐 54 格、保留旧 `action-pressed` | 否决。`action-text on action-pressed` = 1.87:1，现有 AA 断言必红。 |
| 把 `action-pressed` 设成权威继承值 `#d2cbbe` | 否决。暖米色会破坏该主题冷色相；按 `styles-craft.ts` active 公式派生更同源。 |
| 跳过 `accent`（留给后续主题） | 否决。`accent → brand` 是 DESIGN.md 别名表口径，`accent` 与 `brand` 同批对齐。 |

## Consequences

- `comfortable-legible` 两面 55 格归零；`stitch-theme-authority.spec.ts` 由 6 red 变 4 red
  （`sage` / `sharp-electric` 四个表面仍红），分母仍 376。
- 剩余 drift：162 → **107**（`sage` 51 + `sharp-electric` 56）。
- 暗面 `action-pressed` 复用派生公式，后续 `sharp-electric`（`#7f72ca`）与 `sage`（`#6283af`）同法。
