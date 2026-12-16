---
title: Stitch 2.7 主题权威对齐第 3 批：sharp-electric 56 格归零
doc_type: architecture
module: sage-shell
topic: stitch-27-sharp-electric-authority-alignment
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
---

# Stitch 2.7 主题权威对齐第 3 批：sharp-electric 56 格归零

- 决策依据：[ADR-0653](../../../adr/ADR-0653.md)；2026-12-16 用户裁定：
  `sharp-electric` 的 `accent` 改映射到 `accent-lime`；「同意补」暗面 `action-pressed`；
  下一批执行顺序确认。
- 前置批次：`minimal-focus`（第 1 批，52 格）、`comfortable-legible`（第 2 批，55 格）。
- 门禁：`apps/sage-shell/test/product-app/stitch-theme-authority.spec.ts`。

## Problem

`sharp-electric` 明暗两面共 **56 格**漂移（light 28 + dark 28），分布在三处家：

- `theme-tokens.ts` `SHARP_ELECTRIC` overlay（20 格，含原先回落到 BASE 的 `danger` / `disabled` / `disabled-text`）；
- `theme-tokens.ts` `DARK_STYLE_OVERRIDES['sharp-electric']`（19 格 + 暗面 `accent`）；
- `theme-paints.ts` `SAGE_APPROVED_PAINTS['sharp-electric']`（明暗 16 格：light 8 + dark 8）。

两处需要同批处理的语义点（已由用户裁定）：

1. **`accent` → `accent-lime`**：实现 `accent` 是酸橙 `#cff240`，不是 `brand` 紫；门禁映射已按裁定
   走 `accent-lime`，期望值 `#c6f432`。
2. **暗面 `action-pressed`**：权威主题块未声明（只从 `:root` 继承）；对齐后 `action-text` 变为
   `on-primary` `#0b0a14`，压在旧 `action-pressed` `#4128bd` 上只有 **2.12:1**（< 4.5）。

## Decision

1. **明面 overlay（20 格）**：`raised` `#eceaf7`、`overlay` `#e2dff3`、`bubble` `#f4f3fa`、
   `highlight` `#0b0a14`、`faint` `#5c5870`、`divider`/`border` `#d5d1ea`、`border-tertiary` `#e7e4f4`、
   `brand-border`/`brand` `#5b3df5`、`focus` `#0b0a14`、`action` `#e2dff3`、`action-hover` `#d5d1ea`、
   `action-text` `#0b0a14`、`brand-action` `#0b0a14`、`brand-action-hover` `#482cd6`、`accent` `#c6f432`；
   补 `danger` `#a83e3e`、`disabled` `#eceaf7`、`disabled-text` `#5c5870`。
2. **暗面 override（19 格 + accent）**：`surface` `#171429`、`raised` `#201c38`、`overlay` `#2a2548`、
   `bubble` `#121021`、`highlight` `#f2f0ff`、`faint` `#9c96be`、`divider`/`border` `#322c52`、
   `border-tertiary` `#252040`、`brand-border`/`brand`/`action`/`brand-action`/`accent` `#a190ff`、
   `action-hover`/`brand-action-hover` `#b7a9ff`、`action-text` `#0b0a14`、`focus` `#f2f0ff`、
   `disabled` `#201c38`、`disabled-text` `#9c96be`。
3. **paints（16 格）**：明面 `sidebar` `#f4f3fa`、`muted` `#423f54`、`canvas-tertiary` `#5c5870`、
   `success` `#1f6f50`、`warning` `#8d520e`、`attachment` `#e2dff3`、`link`/`field-border` `#0b0a14`；
   暗面 `sidebar` `#121021`、`ink` `#f2f0ff`、`muted` `#bdb8db`、`canvas-tertiary` `#9c96be`、
   `attachment` `#2a2548`、`link`/`field-border` `#f2f0ff`、`unread-text` `#0b0a14`。
4. **补暗面 `action-pressed = #7f72ca`**：同第 2 批公式
   `color-mix(in oklab, primary 80%, primary-text)`；`on-primary #0b0a14` 对其对比度 **4.83:1**（≥ 4.5）。
5. 同步 `test/fixtures/theme-a2-paints.json` 的 `sharp-electric` 两行；`style-matrix.spec.ts` 的
   overlay 断言 `brand: '#6f5bf7'` → `'#5b3df5'`、`accent: '#cff240'` → `'#c6f432'`。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 保留 `accent → brand` 统一映射 | 否决。会把酸橙 `#cff240` 的 accent 变成紫色 `#5b3df5`；用户裁定改映射到 `accent-lime`。 |
| 只对齐 55 格、保留旧 `action-pressed` | 否决。`action-text on action-pressed` = 2.12:1，现有 AA 断言必红。 |
| 跳过暗面 `accent` 留待后续 | 否决。`accent` 与 `brand` 同批对齐，避免半改状态。 |
| 在 `sage` 之前先修 BASE | 否决。`sage` 无 overlay、撞共享 BASE 与旧 Figma 锚，按既定顺序放最后。 |

## Consequences

- `sharp-electric` 两面 56 格归零；`stitch-theme-authority.spec.ts` 由 4 red 变 2 red
  （仅 `sage/light`、`sage/dark` 仍红），分母仍 376。
- 剩余 drift：107 → **51**（全部是 `sage`）。
- 派生值 `action-pressed #7f72ca` 仅用于暗面 active 态；权威未声明该槽位，属于显式实现扩展。
