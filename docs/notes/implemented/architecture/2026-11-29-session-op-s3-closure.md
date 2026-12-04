---
title: ADR-0548 S3 关闭记录：前提核实
doc_type: architecture
module: sage-shell
topic: session-op-s3-closure
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# ADR-0548 S3 关闭记录：前提核实

- 决策：[ADR-0559](../../../adr/ADR-0559.md)
- 上游：[ADR-0548](../../../adr/ADR-0548.md)、[执行票据](../../../plans/2026-11-29-session-op-recorded-tickets.md)

## Problem

S3 要求扩充 publication requirement 快照，理由是非 session 家族的操作卡在 requirement 声明。票据把这条理由标为「未核实」。扩充快照是封存治理数据的变更，执行前必须先核实理由。

## Decision

逐项核实后不执行 S3，并把真正的不变量写成用例。核实方法：

1. 读 `prepareDispatch` 的全部 `case`，得到 dispatch 步能执行的操作清单（9 个）。
2. 读出货快照里声明的 actionScope（4 个），与 `ACTION_AUTHORITY_TABLE` 对照：9 个操作全部已声明。
3. 列出 `composition.ts` 里调用全链准入的 40 个方法，逐个看它是否读取 `dispatched` 结果、是否先走「前置准入 + runner」：
   - 读取 `dispatched` 结果的 6 个方法：`sendSessionPrompt`、`updatePendingInput`、`scheduleWrite`、`sessionApprovalAnswer`、`sessionApprovalWithdraw`、`updateQueueItem`。
   - 其余 34 个方法只把全链准入的结果用作拒绝码。

## Alternatives considered

- **按票面执行**：产出没有消费者的封存数据，并需要代拟 owner decision。
- **留着不关**：前提不成立的票会被再次执行。

## Consequences

- 没有 publication 变更。
- 新增一条用例：dispatch 步的操作清单与快照声明逐项对账。
- 根因 Note 的爆炸半径更正为 9 个操作。

## Verification

- `node scripts/test.mjs run test/session-prompt-persistence.spec.ts`：15 项通过（含新增的声明对账用例）。
- 同一文件里的既有用例证明声明门对未声明的作用域仍然拒绝：`preferences.save`、`feedback.submit`、`plan.create` 在 persist 步返回 `{ state: 'unavailable' }`。
