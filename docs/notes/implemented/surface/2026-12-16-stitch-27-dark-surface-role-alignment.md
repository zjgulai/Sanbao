---
title: 默认主题暗面 8 个角色按 Stitch 2.7 真源对齐并把同步判据收紧为全量严格断言
doc_type: architecture
module: sage-shell
topic: stitch-27-dark-surface-role-alignment
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
source: human+ai
---

# 默认主题暗面 8 个角色按 Stitch 2.7 真源对齐并把同步判据收紧为全量严格断言

- 决策依据：[ADR-0653](../../../adr/ADR-0653.md)（Stitch SageOS 2.7 为唯一视觉权威）D7 的常驻规则
- 承接：[T-06 同步判据扩展记录](2026-12-16-stitch-27-disabled-state-single-source.md)、[R-01 回归排查记录](../process/2026-12-16-r01-regression-triage-official-entrypoint.md)
- 同族前科：[复发故障总账](../../../pitfalls-playbook.md) P-02（仪器假绿）、P-03（知道没有变成拦住）、P-92（设计红线只在文档里）
- 用户裁定：2026-12-16——「前 5 个采纳」「后三个改实现对齐 `dark-brand`」

## Problem

T-06 把 DESIGN.md 与线上 Stitch design system 对齐后，实测默认主题的**明面 42 个颜色角色全部可追溯（缺口 0）**，但**暗面有 8 个角色与权威值不等**。它们被逐条钉在 `desktop-design-md-sync.spec.ts` 的 `DARK_ALIGNMENT_PENDING` 里作为「待对齐债」。

债的形式是**静默的**：这些角色没有出现在 `DESIGN.md` 的任何键里，判据只能靠一份手写清单兜住；清单一旦漏写，角色就既不受约束、也不报红。

同时实测出**权威本身的结构缺口**：DESIGN.md 的暗面键集（22 个）比明面（28 个）少 6 个——`dark-border` / `dark-border-tertiary` / `dark-faint` / `dark-on-brand` / `dark-primary-hover` / `dark-unread`——而这 6 个值在画板暗色块 `[data-sage-style="fashion-editorial"].dark` 里**本来就有**。缺收录的直接后果是暗面实现回落到明面键（例如 `dark.faint` 拿明面 `faint` #656058 比对）。

## Decision

1. **D1（用户裁定的 8 项全部对齐）**：

   | 角色 | 旧值 | 新值 | 权威键 | 类别 |
   | --- | --- | --- | --- | --- |
   | `bubble` | #25211d | **#161412** | `dark-sidebar` | 同义键不同值 |
   | `action-hover` | #ded8ce | **#dcd7ce** | `dark-primary-hover` | 同义键不同值 |
   | `brand-action-hover` | #a80d26 | **#dcd7ce** | `dark-primary-hover` | 同义键不同值 |
   | `attachment` | #211e1b | **#2b2722** | `dark-overlay` | 同义键不同值 |
   | `canvas-tertiary` | #8f8a82 | **#9c9589** | `dark-faint` | 同义键不同值 |
   | `brand-border` | #c8102e | **#f25f71** | `dark-brand` | 品牌色语义分歧 |
   | `brand-action` | #c8102e | **#f25f71** | `dark-brand` | 品牌色语义分歧 |
   | `accent` | #c81e34 | **#f25f71** | `dark-brand` | 品牌色语义分歧 |

2. **D2（`action-hover` 的权威目标由 `dark-border` 更正为 `dark-primary-hover`）**：这是本轮唯一偏离用户字面裁定的映射，理由是实测证据。

   画板暗面块的实心按钮三元组是 `primary` #f3f0ea / `primary-hover` #dcd7ce / `on-primary` #111111，而实现的 `action` #f3f0ea **已经等于** `primary`。所以 `action-hover` 应对应 `primary-hover`，不是 `border`。若取 `dark-border` #342f29：
   - `action-text` #111111 对它只有 **1.42:1**（FAIL，AA 要求 4.5:1），而现状 #ded8ce 是 13.33:1；
   - 9 个 `var(--sage-action-hover)` 消费者里，4 处是**实心按钮的 hover 底色**（基态 `primary` 或 `action`，均为浅底深字），改成深棕底会让 hover 变成「深底深字」；
   - `theme-a2.spec.ts:83-87` 是 **token 级**断言（`action-text` 对 `action` / `action-hover` / `action-pressed` 均需 ≥4.5:1），改 CSS 救不了它。

   改用 `dark-primary-hover` 后：`action-text` 对它 **13.18:1**（PASS），且方向正确——比基态 #f3f0ea 略深，hover 反馈层级不变。

3. **D3（补齐 6 个暗面键，值取自画板，非自造）**：把 `dark-border` #342f29 / `dark-border-tertiary` #25221d / `dark-faint` #9c9589 / `dark-on-brand` #111111 / `dark-primary-hover` #dcd7ce / `dark-unread` #f25f71 写进 `apps/sage-shell/DESIGN.md` 的 `colors:` 块。这 6 个值在画板暗色块里本已存在，文档此前只是漏收录。

4. **D4（判据收紧为全量严格断言）**：清空 `DARK_ALIGNMENT_PENDING` 与 `DARK_KEY_PENDING`。此后暗面**不再有兜底口**——每个角色都必须等于它指向的权威键，偏离即判红。

5. **D5（三个不同的家，各自都被判据覆盖）**：
   - `apps/sage-shell/src/product/theme-tokens.ts` 的 `DARK_STYLE_OVERRIDES['fashion-editorial']`：`bubble` / `brand-border` / `action-hover` / `brand-action` / `brand-action-hover` 改值，`accent` **新增键**（暗面 overlay 此前无 `accent`，现值是从明面 overlay 落下来的）；
   - `apps/sage-shell/src/product/theme-paints.ts` 的 `fashion-editorial.dark` 行：`attachment` / `canvas-tertiary` 改值——**这两个角色的家不在 theme-tokens.ts**（overlay 里没有这两个键），只改 theme-tokens 是静默空操作；
   - `apps/sage-shell/DESIGN.md`：补 6 个暗面键。

   解析顺序（`theme-tokens.ts:618-629`）决定了优先级：overlay → dark overlay → `SAGE_APPROVED_PAINTS`，**paints 最后执行、优先级最高**。

6. **D6（fixture 同步）**：`apps/sage-shell/test/fixtures/theme-a2-paints.json` 的 `fashion-editorial/dark` 行里 `tertiary` #8f8a82→#9c9589、`raised` #211e1b→#2b2722。它是独立钉住的源，钉的是旧实现值；实现已对齐真源后必须同步，否则该用例判红。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| `action-hover` 取 `dark-border` #342f29 | 否决。`action-text` 对它 1.42:1，违反 DESIGN.md 自己的 AA 红线；且把实心按钮 hover 变成深底深字。 |
| `action-hover` 取 `dark-border` 并把 `action-text` 暗面改成浅色 | 否决。`action-text` 是全仓 40+ 处配对前景（`primary-text` 同值亦被 `brand-action` 复用），改它会波及明面与其它主题，远超本票射程。 |
| 改 4 处裸奔 CSS 让 `action-hover` 只当描边 | 否决作为本票主体。DESIGN.md:481 确实把它注为「secondary control hover」、:368 的 Primary Hover Discipline 也禁止主按钮回落它——**越界的是那 4 处旧 CSS，不是 token**；但改 CSS 解决不了 `theme-a2.spec.ts:83-87` 的 token 级断言。 |
| 扩展 `styles-craft.ts` 的 `:is()` 列表覆盖那 4 个选择器 | 否决。会改变全部 5 套主题的 hover 外观，超出「只改暗面 8 角色」的射程。 |
| 只改 token、DESIGN.md 的 6 个键留待下一批 | 否决。缺收录会让暗面实现静默回落到明面键，`dark.faint` 这类角色会拿错值比对。 |
| 把 `bubble` 留在 #25211d（保留暗面 hover 位移反馈） | 否决。用户已裁定采纳「暗面沿用明面语义」。且明面 `sidebar` 与 `bubble` 本就同为 #f3f0ea，这正是把暗面对齐到明面既有行为。 |

## Consequences

- 暗面 8 个角色与 Stitch 2.7 真源逐值一致；明面不受影响（改动只在 dark overlay 与 dark paints 行）。
- **对比度全面改善**，无一处下降：

  | 配对 | 旧 | 新 |
  | --- | --- | --- |
  | `action-text` on `action-hover` | 13.33:1 | 13.18:1 |
  | `action-text` on `brand-action-hover` | 2.47:1（FAIL） | 13.18:1 |
  | `primary-text` on `brand-action` | 3.21:1（低于 4.5） | 5.98:1 |
  | `brand-border` on `bubble` | 3.12:1 | 5.82:1 |
  | `canvas-tertiary` on `canvas` | 5.66:1 | 6.54:1 |
  | `ink` on `bubble` | — | 16.15:1 |
  | `ink` on `attachment` | — | 13.04:1 |

  token 级三档断言（`theme-a2.spec.ts:83-87`）实测 16.60 / 13.18 / 10.48，全部 PASS。

- **一条已知后果（记此，不当作缺陷）**：`bubble` 新值 = `sidebar` #161412，两者比值 1.0，侧栏行 hover 在暗面失去位移反馈（`styles.ts:53,239,307` 等）。但明面 `sidebar` 与 `bubble` 早就是同一个 #f3f0ea，且 DESIGN.md:475 明写 `bubble` → `sidebar`「row hover surface」——这是把暗面对齐到明面既有行为。
- 判据从「36 个 frontmatter 断言 + 一份手写待对齐清单」升级为**默认主题每个颜色角色 × 明暗两面全量严格断言**，并覆盖三个不同的家（theme-tokens / theme-paints / DESIGN.md）。
- 变异自测 4 项全部精准判红：改 `bubble`、改 `brand-action`、改 `theme-paints` 的 `attachment`、删 DESIGN.md 的 `dark-faint` 键。
- **未做**：其余 4 套主题（`sage` / `sharp-electric` / `comfortable-legible` / `minimal-focus`）的 78 处漂移仍待对齐（T-08）；旧 Figma 锚（`theme-tokens.spec.ts:127`、`theme-a2-compatibility.json`）退役亦待 T-08。本票只动默认主题暗面。

## Verification

- **官方入口** `pnpm run test`（`apps/sage-shell/scripts/test.mjs` 用 Electron 43.3.0 的可执行文件以 `ELECTRON_RUN_AS_NODE=1` 拉起 vitest，故 `process.versions.electron === '43.3.0'`、`node === '24.18.1'`）：**600/600 文件通过，5494 passed / 1 skipped，EXIT=0**，耗时 123.94s。
- 受影响的 7 个测试文件（`desktop-design-md-sync` / `stitch-27-disabled-contrast` / `theme-a2` / `theme-tokens` / `style-matrix` / `desktop-design-scale` / `desktop-static-surface-scale`）：**48/48 通过**。
- `gate:docs-link-integrity`、`gate:craft-27`、`gate:pitfalls-playbook`：PASS。`git diff --check`：clean。
- **变异自测 4 项全部精准判红**（改完还原后文件逐字节一致）：
  1. `theme-tokens.ts` 暗面 `bubble` 改回 #25211d → 红（`dark.bubble 必须等于 DESIGN.md.dark-sidebar`）；
  2. `theme-tokens.ts` 暗面 `brand-action` 改回 #c8102e → 红（`dark.brand-action 必须等于 DESIGN.md.dark-brand`）；
  3. `theme-paints.ts` 暗面 `attachment` 改回 #211e1b → 红（`dark.attachment 必须等于 DESIGN.md.dark-overlay`）；
  4. `DESIGN.md` 删掉 `dark-faint` 键 → 红（键不存在）。

  这四项分别命中三个不同的家（theme-tokens overlay / theme-paints approved paints / DESIGN.md frontmatter），证明判据没有漏掉任一条取值路径。
- **对比度实测**（仓库同一 WCAG 算法）：token 级三档 `action-text` 对 `action` / `action-hover` / `action-pressed` = 16.60 / 13.18 / 10.48，全部 PASS；其余配对（`primary-text` on `primary` 16.60、`unread-text` on `unread` 5.98、`canvas-tertiary` on `canvas` 6.54、`ink` on `bubble` 16.15、`ink` on `attachment` 13.04、`brand` on `bubble` 5.82、`brand-border` on `bubble` 5.82、`brand-action` on `surface` 5.61）全部 PASS。
- **未做实机视觉验收**：本票未启真实 Electron 窗口截图核对 hover 反馈（`bubble` 暗面与 `sidebar` 同值后侧栏行 hover 位移反馈消失）。该后果已在本篇 Consequences 记录，并已对照明面既有行为（明面 `sidebar` 与 `bubble` 同为 #f3f0ea），不作为缺陷；但**没有实机截图证据**这一点如实记下。

