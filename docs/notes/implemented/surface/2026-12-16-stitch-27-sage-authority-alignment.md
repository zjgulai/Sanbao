---
title: Stitch 2.7 主题权威对齐第 4 批：sage 51 格归零（T-08 收官）
doc_type: architecture
module: sage-shell
topic: stitch-27-sage-authority-alignment
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
---

# Stitch 2.7 主题权威对齐第 4 批：sage 51 格归零（T-08 收官）

- 决策依据：[ADR-0653](../../../adr/ADR-0653.md)；2026-12-16 用户裁定：按既定顺序执行最后一批 `sage`，
  「同意补」暗面 `action-pressed`。
- 前置批次：`minimal-focus`（52）、`comfortable-legible`（55）、`sharp-electric`（56）。
- 门禁：`apps/sage-shell/test/product-app/stitch-theme-authority.spec.ts`（376 格，全绿收官）。

## Problem

`sage` 是唯一没有自己 overlay 的主题（`SAGE_STYLE_OVERLAYS.sage = {}` 是 `style-matrix.spec.ts` 钉住的不变量）。

- `resolveSageStyleTokens('sage', base)` 只由 `SAGE_THEME_TOKENS[base]`（BASE）+ `SAGE_APPROVED_PAINTS.sage[base]` 组成。
- 因此 51 格漂移（light 23 + dark 28）必须落在共享 BASE 与 `SAGE_APPROVED_PAINTS.sage`，不能像前 3 批那样改 overlay。
- 旧锚同时到期：`theme-tokens.spec.ts` 的「Figma final palette locked 2026-11-06」字面量与
  `contrastFailures` 计数 26/29、`theme-a2-compatibility.json` 的 sage 冻结快照（sage 25 角色）。
- 暗面对齐后 `action-text` 变为 `on-primary #0f151c`，压在旧 BASE `action-pressed #396397` 上只有 2.98:1。

## Decision

1. **BASE（`LIGHT_THEME_TOKENS` / `DARK_THEME_TOKENS`）对齐为 sage 调色板**：
   - 明面 19 个漂移角色：`accent` `#396397`、`action` `#e5ebf3`、`action-hover` `#d5dde7`、`action-text` `#0f151c`、
     `border` `#d5dde7`、`border-tertiary` `#e6ebf2`、`brand-action` `#0f151c`、`brand-action-hover` `#2d517d`、
     `brand-border` `#396397`、`bubble` `#f4f6f9`、`danger` `#a83e3e`、`disabled` `#eef2f7`、`disabled-text` `#5a6675`、
     `divider` `#d5dde7`、`faint` `#5a6675`、`focus` `#0f151c`、`highlight` `#0f151c`、`overlay` `#e5ebf3`、`raised` `#eef2f7`。
   - 暗面 21 个漂移角色：`accent` `#7aa3d9`、`action` `#7aa3d9`、`action-hover` `#92b6e6`、`action-text` `#0f151c`、
     `border` `#2e3c4e`、`border-tertiary` `#242f3e`、`brand` `#7aa3d9`、`brand-action` `#7aa3d9`、
     `brand-action-hover` `#92b6e6`、`brand-border` `#7aa3d9`、`bubble` `#151d26`、`danger` `#f28b8b`、
     `disabled` `#222d3b`、`disabled-text` `#98a6b8`、`divider` `#2e3c4e`、`faint` `#98a6b8`、`focus` `#f0f4f8`、
     `highlight` `#f0f4f8`、`overlay` `#2b3849`、`raised` `#222d3b`、`surface` `#1a232e`；
     并补派生 `action-pressed` `#6283af`（`color-mix(in oklab, primary 80%, primary-text)`，
     对 `on-primary #0f151c` 对比度 4.71:1）。
   - 同步 BASE 中被 paints 覆盖的 11 明 + 13 暗 paint 角色，使 BASE 完整等于 `sage` 解析值（其余样式由
     overlay/darkOverride/paints 覆盖，实测 8 个非 sage 表面 0 变化）。
2. **`SAGE_APPROVED_PAINTS.sage`**：明面 4 个（`attachment` `#e5ebf3`、`canvas-tertiary` `#5a6675`、
   `link` `#0f151c`、`field-border` `#0f151c`）+ 暗面 7 个（`sidebar` `#151d26`、`muted` `#b4c0ce`、
   `canvas-tertiary` `#98a6b8`、`unread-text` `#0f151c`、`attachment` `#2b3849`、`link` `#f0f4f8`、`field-border` `#f0f4f8`）。
3. **退役旧 Figma 锚（改判据源）**：`theme-tokens.spec.ts` 的锚改为
   「anchors the Stitch SageOS 2.7 standard palette (sage)」，期望值换成新 BASE；
   `action-text` `#ffffff` → `#0f151c`；`contrastFailures` 计数 26/29 → **20/20**（失败前缀仅
   `quaternary`/`divider`/`border-tertiary`/`border`）。
4. **退役 `theme-a2-compatibility.json`**：删除该快照（sage 25 角色钉住旧值）；`theme-a2.spec.ts` 的
   compat 分支同步移除，保留 ADR-0632 的暗面不回落断言；2026-12-05 Note 的相对链接改为行内说明。
5. **同步 `theme-a2-paints.json`** 的 sage 两行（明 4 / 暗 7）。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 给 `sage` 新建 overlay 存 51 格 | 否决。`style-matrix.spec.ts` 钉住 `SAGE_STYLE_OVERLAYS.sage` 为空（标准主题不改写 kit），破坏「sage restates nothing」不变量。 |
| 只改 19/21 漂移 base 值，不补 paint 角色 | 否决。会让 BASE 成为混合表（一半 Stitch 一半旧 Figma），`theme-tokens.spec.ts` 锚无法干净改写为 Stitch 锚。 |
| 保留 `theme-a2-compatibility.json` 并同步 sage 新值 | 否决。快照定位是「改前 resolver」，写新值会制造第二个家；T-08 计划已定退役。 |
| 保留 Figma 锚不动 | 否决。旧权威已作废（ADR-0653），且旧值全部与新权威冲突。 |
| 删除 `theme-tokens.spec.ts` 锚用例 | 否决。BASE 是无 style 回落板，删断言等于零覆盖；按审计建议改判据源为 Stitch 锚。 |

## Consequences

- `sage/light` 23 格 + `sage/dark` 28 格归零；`stitch-theme-authority.spec.ts` **12/12 全绿**（376 格全部匹配）。
- `theme-tokens.spec.ts` 的锚随 BASE 换成 Stitch 2.7 sage 值；`contrastFailures` 20/20。
- `theme-a2-compatibility.json` 退役（文件删除），旧链接已改；`theme-a2.spec.ts` 移除 compat 循环，保留 ADR-0632 阴暗面不回落断言。
- T-08 四个非默认主题漂移清零：214 → 0；总 376 格全部匹配。
