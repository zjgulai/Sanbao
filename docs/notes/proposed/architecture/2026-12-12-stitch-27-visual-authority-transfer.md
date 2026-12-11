---
title: Stitch SageOS 2.7 接管桌面视觉权威的契约转移施工
doc_type: note
module: architecture
topic: stitch-27-visual-authority-transfer
status: stable
created: 2026-12-12
updated: 2026-12-12
owner: self
source: human+ai
---

# Stitch SageOS 2.7 接管桌面视觉权威的契约转移施工

- 决策：[ADR-0653](../../../adr/ADR-0653.md)
- 取代：[ADR-0631](../../../adr/ADR-0631.md) D2（唯一桌面设计权威与侧栏定序）
- 承接：[ADR-0448](../../../adr/ADR-0448.md)（壳层期望值只有一个家）、[ADR-0589](../../../adr/ADR-0589.md) D1（侧栏两分类 IA 与 `group` 校验）、[ADR-0594](../../../adr/ADR-0594.md)（`belowDivider` 去重与 `SidebarNavGroups` 校验）、[ADR-0652](../../../adr/ADR-0652.md) D2（SageOS 2.7 导航拓扑）

## Problem

`ADR-0631` D2（2026-12-07）把 Figma `dnmr3E1NLP19pX3X3ZSRxo` 定为唯一桌面设计权威，并锁定侧栏定序为「`工作`：`进行中 / 收件 / 成果`」。

2026-12-12 用户裁定：契约真源改为本地 Stitch SageOS 2.7 原型 `sage_evo_v5/stitch_sageos/`，项目 `DESIGN.md` 采用 `sage_desktop_2.7_design.md`。

只读核查实测到三处与既有契约不符的事实：

1. **侧栏定序不同**。6 个画板（`app_03`、`app_a01`、`app_15`、`app_27`、`app_a15`、`app_48`）侧栏逐项相同，均为「`工作`：`工作流 → 进行中 → 收件 → 成果`」；现行契约的 `sidebar.navigation` 只有 8 项、不含「工作流」。「工作流」在 125 个画板中命中 106 个、文本命中 180 次。
2. **契约自洽判据与新真源冲突**。门禁要求每条 `forbidden` 的命中数为 0，但 `通用`（13 次）与 `站点`（19 次）在 Stitch 原型里是合法业务文案（`平台通用`、`受影响站点`、`目标站点 URL`）。
3. **命中数单位不同**。旧契约 `figmaHits` 单位是 Figma 帧命中数（分母 104 帧）；原型只能数画板命中（分母 125 个 `code.html`）。

## Decision

1. 视觉真源转移为 `sage_evo_v5/stitch_sageos/`；`apps/sage-shell/DESIGN.md` 全文采用 `sage_desktop_2.7_design.md`。
2. 新建 `docs/specs/2026-12-12-stitch-27-surface-contract.json` 为唯一期望值家；旧契约降级为历史档案，文件保留以维持 17 处链接可达。
3. 门禁 `figma-surface-alignment` 更名 `stitch-surface-alignment` 并指向新契约；自测与注册名同步。
4. `forbidden` 增 `kind` 字段：`shell` 词的 `stitchHits` 必须为 0；`page-union` 词只禁 `Page` 联合成员，其 `stitchHits` 如实记录、不参与自洽判红。两条保护都保留。
5. 命中数字段改为 `stitchHits`，契约内 `stitchHitsNote` 写明分母与两种单位不可比较。
6. 历史 ADR 不改写正文：`ADR-0631` 状态转 `superseded`（沿用 `ADR-0629` → `ADR-0644` 成例），`ADR-0448`/`0589`/`0594` 只在「相关」行补指针。
7. `AGENTS.md` 三处与 `docs/architecture.md` 一处的「唯一桌面权威」表述同步。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 保留 Figma 为权威、Stitch 只作参考 | 否决。用户明确裁定真源转移；双权威正是 `ADR-0631` 当初要消除的形态。 |
| 直接改写旧契约文件 | 否决。旧契约被 17 处文档与 ADR 引用，改写会让历史决策指向一份被改过的文件；`ADR-0009` 要求一份事实只有一个家。 |
| 删除旧契约 | 否决。`docs-link-integrity` 会因 17 处链接失效判红。 |
| 改写 4 篇历史 ADR 正文 | 否决。历史 ADR 记录当时的决策与依据，改写会抹掉决策时间线。 |
| 把 `通用`/`站点` 的命中数写成 0 | 否决。对新真源撒谎；自洽判据的意义正是让数字如实。 |
| 删除 `通用`/`站点` 两条保护 | 否决。它们防的是 `Page` 联合值复辟，与原型业务文案无关。 |

## Consequences

- `DESIGN.md` 由 406 行增至 580 行，新增 `Extracted Patterns & Surface Contracts (2.7)` 与 `Craft & De-Noising Addendum (v2.7)` 两节及 5 个子节；frontmatter 由 86 个 key 增至 100 个（新增 `quaternary`、三个 `-soft` 色、五个 `dark-*-soft` 色与三枚 `tag-*` 组件）。
- 侧栏导航由 8 项增至 9 项，「工作流」置顶于「工作」组；`sweepPages` 由 12 页增至 13 页。`T-W1-01` 据此新建 `WorkflowsPane`。
- 门禁自洽判据由「全部 forbidden 命中数为 0」改为按 `kind` 适用；`page-union` 类词的命中数不再判红。
- `ADR-0631` 状态转 `superseded`，其 D1 的 `runtimeDecoupling` 守卫由新契约原样承接。
- `design:lint`（`npx --yes @google/design.md@0.4.0 lint apps/sage-shell/DESIGN.md`）需联网，本轮未跑。
