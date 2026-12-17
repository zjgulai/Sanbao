---
title: 事项交付验收与经营结果复核分离（ADR-0682 决策记录）
doc_type: architecture
module: sage-shell
topic: matter-delivery-acceptance-vs-outcome-review
status: proposed
created: 2026-12-17
updated: 2026-12-17
owner: self
source: human+ai
---

# 决策记录：事项交付验收与经营结果复核分离

- 决策：[ADR-0682](../../../adr/ADR-0682.md)
- 关联：[ADR-0681](../../../adr/ADR-0681.md)、[to-spec §2](../../../specs/2026-12-17-sage-first-batch-wave1-kernel-and-scope-spec.md)、[to-ticket W51-T08 / T09](../../../plans/2026-12-17-sage-week-51-execution-tickets.md)

## Problem

`apps/sage-shell/src/domain/business-matter.ts:1011-1013` 在交付物验收为 `accepted` 时把 `conclusion` 置为 `'completed'`。PRD D-01 / D-29 / D-51 与附件 CON-06、GAP-01 把它列为 P0 架构缺陷：两张工单都验收通过、利润率仍未达标时，系统无法记录「事项未达标」。

进一步核对发现，`conclusion` 实际承担修订级交付闭锁（`assertNoConclusion`、`enterEvidence`、`revision-entered` 清空）。真正的问题是值名与缺失的事项级结果层，而不是闭锁逻辑本身。

## Decision

见 [ADR-0682](../../../adr/ADR-0682.md) D1–D5：

- 闭锁值更名为 `'delivery-accepted'`，守卫语义不变。
- 新增事项级 `outcome` 与 `matter-outcome-reviewed` 事件；只有经营主责的复核能产生达标或未达标。
- codec 引入 v2；旧 accepted 投影为只读 `legacy-delivery-accepted`；旧版本读 v2 失败关闭；不改 SQL、不改写事件。
- 本期只做最小子集与回放门禁 1。
- 删除零调用的 `conclusionOfMatterTerminal`：经全仓 `rg` 核实，`apps/sage-shell/src` 无任何生产调用方，仅 `test/business-matter-conclusion.spec.ts` 单文件测试该函数（已确认无兼容需求，符合 AGENTS AI 编程规则 1，随函数一并删除；手动归档词 `ground` 在 `main/matter/matter-admin.ts` 保留用户声明语义并更新 JSDoc）。

## Alternatives considered

| 方案 | 结论 |
| --- | --- |
| 保留 `'completed'` 并新增 `outcome` | 否决：投影仍表达「完成」。 |
| 一次实现 9 态 | 否决：缺 WP-D03-03 判据。 |
| 改写旧事件 | 否决：违反只追加与哈希链。 |
| 旧 accepted 视为达标 | 否决：PRD 明令禁止。 |
| 新事件沿用 v1 | 否决：无法区分新旧 accepted。 |

## Consequences

- 影响面已盘点：`view-state.ts` 3 处；6 个测试文件 22 处；tsx 零处直接渲染 `conclusion`。
- 回滚风险：含 v2 事件的事项在 ≤ 0.2.11 上不可读（失败关闭）。本期只在隔离根与合成 fixture 验证。
- 已验证（2026-12-17 本机实测）：
  - 缺陷行号、守卫行号、codec 版本判断（`business-matter-codec.ts:870`）、SQL 列约束（`business-matter-event-store.ts:319-320`）与消费面计数均经 `rg` 与 `read_file` 复核。
  - W51-T08 / W51-T09 红→绿→变异实跑：`test/business-matter-outcome-review.spec.ts`（8/8，覆盖 GAP01-R1～R7 与字符串原样保存校验）实现前 8/8 判红、实现后 8/8 转绿；把 v2 `accepted` 分支临时改为 `'outcome-reviewed-met'` 时 GAP01-R1 等 6 项判红，恢复后转绿；`pnpm typecheck` EXIT=0；`node scripts/test.mjs run` 定向回归 7 文件 147/147 通过，`test/business-matter-event-store.spec.ts` 18/18 通过；`rg -n "conclusion = 'completed'" apps/sage-shell/src` 为 0 匹配。
- 未验证：全仓 `pnpm run gate`（待同批并发票据收口后统一实跑）。
