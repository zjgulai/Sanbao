---
title: 技能检验工作台与 L3 单一徽标
doc_type: architecture
module: sage-shell
topic: skill-workbench-and-l3-badge
status: stable
created: 2026-12-12
updated: 2026-12-12
owner: self
source: human+ai
---

# T-W4-06 技能检验工作台与 L3 徽标

- 决策：[ADR-0654](../../../adr/ADR-0654.md)
- 票据：`T-W4-06`（`WP14` / `WP15`）
- 范围：`skills-library` 工作台与真实静态台账；`Sage` 桌面端技能页徽标

## Problem

票据要求 A–E 管线、静态台账与「仅 L3 显示已验证」。本机 `skills-library` 远端只有 `main`，
受跟踪 `SKILL.md` 2 篇；`Sage` pilot 技能 23 篇。766/168 候选池不在当前 clone。
直接把票面数量写进台账会把不存在的文件当作已扫描。

## Decision

1. 新增 `skill-lifecycle/workbench/{spec,checks,ledger,cli}.mjs`：依次执行 A、重复扫描、B、C、一致性、D、E，
   输出 L0–L3 的 `ledger.json` 与自包含 `ledger.html`。
2. 题源血缘与技能来源相同即抛 `PROVENANCE_OVERLAP`，在打分前拒绝；离线夹具覆盖 case 与 pair 两条入口。
3. 外部技能缺 `source` 或 `license` 标 `pending_provenance`，停在 L0。
4. 真实静态基线扫描 25 篇：library 2 + sage-pilot 23；结果 L0 3、L1 22、L2 0、L3 0、重复组 0。
5. 桌面端新增 `preset-skill-verification.ts`：默认映射为空，未知技能 L0；`verificationBadge` 只在 L3 返回「已验证」。
   `PresetSkillGroups` 与 `PresetSkillDetail` 共用该判据，可选注入 `verificationLevels` 供测试与未来导入台账。

## Alternatives considered

- 伪造 766/168 扫描清单：否决，文件不存在。
- L0–L2 显示灰色等级：否决，用户要求不显示任何等级字样。
- 桌面端运行期读取 `skills-library`：否决，违反 renderer 无 `node:fs` 与仓隔离。
- 题源重叠只扣分：否决，无法阻止同一原题继续污染成绩。

## Consequences

- `skills-library` 新增 16 项测试全绿；全量 543 pass / 14 项 `main` 同源环境失败。
- `Sage` 新增 4 项正负控测试全绿；既有 3 项 45 抽屉测试保持通过。
- 本轮不产生 L3；UI 不会显示「已验证」。
- 真实 B–D 成绩、首批 L3 试点与 S3 成绩单待真实模型 Key 后执行。

## Verification

- `node --test skill-lifecycle/tests/workbench-*.test.mjs`：16/16，退出码 0。
- `node skill-lifecycle/workbench/cli.mjs scan-a …`：25 篇，退出码 0。
- `node --test skill-lifecycle/tests/*.test.mjs`：543 pass / 14 fail；`main` 基线同为 14 fail。
- `node scripts/test.mjs run test/product-app/desktop-preset-skill-verification.spec.tsx test/product-app/desktop-preset-skills.spec.tsx`：7/7，退出码 0。
