---
title: inspectPlainRecord 归一记录
doc_type: architecture
module: sage-shell
topic: canonical-inspect-plain-record
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# inspectPlainRecord 归一记录

- 决策：[ADR-0568](../../../adr/ADR-0568.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)（G-04）

## Problem

`inspectPlainRecord` 有 9 份定义。归一前必须先回答它们是否同一函数。

## Decision

1. 特征位比对先行：返回值形状、isProxy、原型、symbol、enumerable、descriptor、try、键序八位全同。
2. 新建 `security/inspect-plain-record.ts`；9 份函数与 9 份接口删除。
3. `artifact-observer` 的异名同形接口 `PlainRecord` 改名为 `PlainRecordSnapshot`。

## Alternatives considered

- canonical 进 `base/`：`isProxy` 依赖 `node:util`，拒绝。

## Consequences

- 定义数 9 → 1。

## Verification

- 特征位提取脚本逐份比对，9 份全同；`artifact-observer` 差异仅为接口名。
- 迁移脚本先在 scratch 副本全量演练，再上树。
