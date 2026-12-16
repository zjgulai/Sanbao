---
title: 接入 Stitch 2.7 主题权威矩阵门禁（暴露 4 个非默认主题 214 处漂移）
doc_type: architecture
module: sage-shell
topic: stitch-27-theme-authority-gate
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
---

# 接入 Stitch 2.7 主题权威矩阵门禁（暴露 4 个非默认主题 214 处漂移）

- 决策依据：[ADR-0653](../../../adr/ADR-0653.md)（Stitch SageOS 2.7 为唯一视觉权威）与 2026-12-16 用户裁定：
  先只接门禁、不改色值（选项 A）；口径沿用 1A + 2A 与 A2（只比主题块自身声明的键）。
- 同族前科：[复发故障总账](../../../pitfalls-playbook.md) P-02（仪器假绿）、P-04（写了但从没跑到）、P-07（一条事实多个家）

## Problem

`apps/sage-shell/test/fixtures/stitch-27-theme-authority.json` 是本仓唯一一份「5 主题 × 明暗 = 10 表面」的
Stitch 2.7 权威色值表（2026-12-16 从线上 `projects/9802098687329149060` 实拉）。但实测**没有任何测试或门禁读它**：

- `grep -rn "stitch-27-theme-authority"` 在 `test/`、`src/`、`scripts/`、`docs/`、两份 `package.json` 中 0 命中
  （唯一命中是 fixture 自己内部的 `schema` 字符串）。
- `desktop-design-md-sync.spec.ts` 的 20 条通过只覆盖默认主题 `fashion-editorial`（DESIGN.md 的 36 个
  frontmatter 键 + 默认主题全角色别名表），其余 4 套主题完全在判据外。
- 所以「20 passed / 0 failed、零漂移」是假绿：绿的测试没有断言过这份权威矩阵（P-02/P-04）。

用当前 resolver（`resolveSageStyleTokens`）的实算值按 A2 口径逐表面比对，4 个非默认主题合计 **214 处漂移**
（默认主题明暗两面 0 漂移）：

| 表面 | 核对格数 | 漂移 |
| --- | ---: | ---: |
| fashion-editorial/light | 42 | 0 |
| fashion-editorial/dark | 42 | 0 |
| sage/light | 35 | 23 |
| sage/dark | 38 | 28 |
| sharp-electric/light | 35 | 28 |
| sharp-electric/dark | 38 | 28 |
| comfortable-legible/light | 35 | 27 |
| comfortable-legible/dark | 38 | 28 |
| minimal-focus/light | 35 | 26 |
| minimal-focus/dark | 38 | 26 |
| **合计** | **376** | **214** |

其中同名键 140 格 / 78 漂移，别名角色 152 格 / 136 漂移（与 2026-12-16 审计表 A/B 一致）。
（早先一轮临时按权威角色名方向数的「87 处」未计入按实现 42 个颜色角色逐个检查的别名角色，以本门禁的 214 为准。）

## Decision

1. **新增门禁 spec**：`apps/sage-shell/test/product-app/stitch-theme-authority.spec.ts`，读取
   `test/fixtures/stitch-27-theme-authority.json`，对 10 个表面逐一核对：
   - 明文分母：`EXPECTED_CHECKED_BY_SURFACE`（每表面格数）与 `EXPECTED_TOTAL_CHECKED = 376`，
     缩分母（漏表面、漏角色、改别名表）必须判红（P-02）。
   - 别名表按模式取：`light` 取 `DESIGN.md`「Implementation Role Aliases」表 + disabled 的
     `raised`/`faint` 规则；`dark` 取 `desktop-design-md-sync.spec.ts` 的 `DARK_ROLE_TO_DESIGN_KEY`
     （去掉 `dark-` 前缀）+ 同样的 disabled 规则。
   - A2 射程：只比对 `declaredKeys` 声明的键（`fashion-editorial/light` 即 `:root`，按整张表算）；
     从 `:root` 继承、主题块未声明的键（`quaternary`/`divider-hairline`/`tag-text`/`action-pressed`/`*-soft`）不纳入该表面射程。
   - 只读 fixture 与 `resolveSageStyleTokens`，不读任何机器绝对路径。
2. **自动进 `pnpm run gate`**：spec 位于 `apps/sage-shell/test/**`，被 `vitest.config.ts` 的
   `include: ['test/**/*.spec.ts']` 自动收集；`gate:sage-shell-quality` 依次执行 `pnpm run build`、
   `pnpm run test`、`pnpm run test:electron`，因此本 spec 无需新增 gate.mjs 项即可进门禁
   （与 `stitch-27-disabled-contrast.spec.ts` 同一进入方式，单次运行、不重复登记）。
3. **本提交不改色值**：按用户裁定只接门禁、把 214 处漂移一次性暴露为失败；后续按主题分批
   （sage / sharp-electric / comfortable-legible / minimal-focus）改 `theme-tokens.ts` / `theme-paints.ts`
   的色值，每闭合一个表面让对应用例转绿。默认两面已 0 漂移，作为映射与 fixture 的阳性对照。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 只查同名键（78 处） | 否决。会漏掉 136 处别名角色漂移，实心按钮三元组（`action` / `brand-action`）仍是错值。 |
| 门禁扫描后一次性改完 214 处色值 | 否决（本轮）。用户明确选先暴露、值先不改；色值改动会牵动 `theme-paints.ts`、`theme-a2-*.json`、DESIGN.md 等互锁面，单笔大 diff 难以归因。 |
| 写入 `DARK_ALIGNMENT_PENDING` 式豁免清单以保绿 | 否决。那是把存量债隐形；用户要的是「一次性暴露成失败」。 |
| 在 `scripts/gate.mjs` 新增一条专用 check | 否决。spec 已被 `sage-shell-quality` 的 `pnpm run test` 收集，新增项会重复报同一根因（P-07 两个家）。 |
| 用 `resolved10.json` 静态快照当输入 | 否决。快照会过时；spec 现场调用 `resolveSageStyleTokens` 才证明当前解析值。 |

## Consequences

- `pnpm run test` 与 `pnpm run gate` 当前**故意为红**：新 spec 12 条中 8 条失败（8 个非默认表面）、4 条通过
  （fixture 结构校验、分母 376 守恒、默认主题两面 0 漂移）。
- 失效信号从「读数为好」变成「明确失败并逐条点名 214 处漂移」；之后每批色值对齐都会让对应表面转绿，直至全绿。
- 本提交未修任何色值；上述 214 处仍是欠账，按用户选的 A 方案留待后续批次。
