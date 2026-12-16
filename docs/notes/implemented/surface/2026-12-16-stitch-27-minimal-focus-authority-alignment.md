---
title: Stitch 2.7 主题权威对齐第 1 批：minimal-focus 52 格归零
doc_type: architecture
module: sage-shell
topic: stitch-27-minimal-focus-authority-alignment
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
---

# Stitch 2.7 主题权威对齐第 1 批：minimal-focus 52 格归零

- 决策依据：[ADR-0653](../../../adr/ADR-0653.md)（Stitch SageOS 2.7 为唯一视觉权威）；2026-12-16 用户两条裁定：
  1) `sharp-electric` 的 `accent` 改映射到权威 `accent-lime`；`minimal-focus` 的 `brand` 对齐橙红。
  2) 同意补 `action-pressed` 的暗面缺槽位。
- 门禁：`apps/sage-shell/test/product-app/stitch-theme-authority.spec.ts`（2026-12-16 先接门禁、故意红，214 处漂移）。

## Problem

`stitch-theme-authority.spec.ts` 接入后暴露 214 处漂移（4 个非默认主题）。本批处理其中漂移最集中、
且不依赖共享 BASE 的 `minimal-focus`：明暗两面共 **52 格**（light 26 + dark 26）。

另外两条仅在 `minimal-focus` 暴露的语义问题在实施前经用户裁定：

1. `minimal-focus` 的 `brand` 实现是黑色（`#111111` / `#ededed`，`theme-tokens.ts:45` 旧注释称
   「极简 keeps brand black for controls」），权威 `brand` 是橙红 `#b53508` / `#ff8a5c`。裁定：**对齐橙红**。
2. `sharp-electric` 的 `accent` 实现是酸橙 `#cff240`，权威侧同名角色是 `accent-lime: #c6f432`；
   按 DESIGN.md 通用别名（`accent → brand`）会错误地变成紫色 `#5b3df5`。裁定：**sharp 的 accent 改映射到 `accent-lime`**。

## Decision

1. **门禁映射**：`stitch-theme-authority.spec.ts` 的 `auditSurface` 对 `style === 'sharp-electric'` 且
   `role === 'accent'` 走 `accent-lime`；其余沿用明/暗两张别名表。分母不变（376 格）。
2. **值来源改动（全部落在 `minimal-focus` 三处家）**：
   - `theme-tokens.ts` `MINIMAL_FOCUS` overlay：改 15 个明面键（`raised` `#efefef`、`overlay` `#e5e5e5`、
     `bubble` `#f6f6f6`、`faint` `#616161`、`divider`/`border`/`action-hover` `#d8d8d8`、`border-tertiary`
     `#eaeaea`、`brand`/`brand-border`/`accent` `#b53508`、`focus` `#0a0a0a`、`action` `#e5e5e5`、
     `brand-action` `#0a0a0a`、`brand-action-hover` `#2b2b2b`），并补 `danger` `#a83e3e`、`disabled`
     `#efefef`、`disabled-text` `#616161` 三个原先回落到 BASE 的键。
   - `theme-tokens.ts` `DARK_STYLE_OVERRIDES['minimal-focus']`：改 18 个暗面键并新增 `accent` `#ff8a5c`。
   - `theme-paints.ts` `SAGE_APPROVED_PAINTS['minimal-focus']` 明暗两面共 9 个角色（paints 优先级最高）。
3. **同步钉死旧值的夹具**：`test/fixtures/theme-a2-paints.json` 的 `minimal-focus` 两行；`style-matrix.spec.ts`
   的 `minimal-focus` overlay 断言 `accent: '#ff7227'` → `'#b53508'`。
4. **`action-pressed` 暗面缺槽位（用户「同意补」）**：本批不改；在第 2–4 批（sharp / comfy / sage）与该主题的
   `action-text → on-primary` 同批派生。派生公式复用 `styles-craft.ts:31` 的 active 公式
   `color-mix(in oklab, primary 80%, primary-text)`：sage `#6283af`、sharp `#7f72ca`、comfy `#48909d`
   （在 minimal-focus 上该公式正好复现值 `#bfbfbf`，证明口径与既有实现同源）。单独先改会打破现有白字断言
   （white on #7f72ca = 4.07、white on #48909d = 3.65），故必须同批。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 先做 `sage`（51 格，最少） | 否决。sage 无 overlay、必须动 BASE；撞 `theme-tokens.spec.ts` Figma 锚（42×2 + 26/29 计数）与 `theme-a2-compatibility.json`（sage 25 角色）——结构面最大，放最后。 |
| 先做 `sharp-electric` 或 `comfortable-legible` | 否决作为第 1 批。二者暗面对齐后 `action-text on action-pressed` 会掉到 2.12 / 1.87（< 4.5），需先补 action-pressed 槽位，牵动额外决定。 |
| 保留 `accent → brand` 统一映射给 sharp | 否决。会把酸橙 `#cff240` 的 accent 改成紫色；用户裁定改映射到 `accent-lime`。 |
| 让 `minimal-focus` 的 `brand` 保持黑色 | 否决。用户裁定对齐橙红；该例外按权威统一处理。 |
| 本批顺手派生 3 个主题暗面 `action-pressed` | 否决。会先打破现有 `action-text`（白字）对比度断言；留到各主题同批。 |

## Consequences

- `minimal-focus` 明暗两面 52 格漂移全部归零；`stitch-theme-authority.spec.ts` 由 8 red 变 6 red
  （`sage` / `sharp-electric` / `comfortable-legible` 六个表面仍红），分母仍 376。
- `sharp-electric` 的 `accent` 期望值从 `#5b3df5` 改为 `#c6f432`（`accent-lime`）；仍为漂移（现 `#cff240`），
  待第 3 批对齐。
- `action-pressed` 的派生值（sage/sharp/comfy）已定，随对应主题批次落地。
- 剩余 drift：214 → 162（`sage` 51 + `sharp-electric` 56 + `comfortable-legible` 55）。
