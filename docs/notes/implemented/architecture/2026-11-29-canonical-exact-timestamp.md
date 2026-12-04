---
title: exactTimestamp 与 URN 铸造归一记录
doc_type: architecture
module: sage-shell
topic: canonical-exact-timestamp-and-hashurn-completion
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# exactTimestamp 与 URN 铸造归一记录

- 决策：[ADR-0567](../../../adr/ADR-0567.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)（G-04）

## Problem

`exactTimestamp` 两族实现（round-trip vs 结构化）是否为同一函数无证据；URN 铸造公式以四个不同名字散落 6 处，命名防回退抓不到异名副本。

## Decision

1. 先做等价性属性测试：3,569 条输入零分歧，再合并。
2. 新建 `base/exact-timestamp.ts`（`parseExactTimestamp` + `exactTimestamp`），结构化校验为 canonical。
3. 6 份 `exactTimestamp`、3 份 `parseTimestamp`、3 处闰年逻辑、6 份异名 URN minter 删除；死引用同步清理。

## Alternatives considered

- round-trip 作 canonical：依赖平台行为，拒绝。
- 与 `isCanonicalIsoTimestamp` 合并：接受集不同，保留两个。
- 修 `Date.UTC` year 0–99 怪癖：行为变更，独立决策。

## Consequences

- 时间戳校验不再依赖平台 Date 解析。URN 铸造单一实现覆盖异名副本。

## Verification

- 属性测试：v0 与 v1–v3 在 3,569 条输入上接受集零分歧（含 year 0000/0042、闰年边界、hour 24、leap second、毫秒位数、空白大小写）。
- `tsc --noEmit` 首轮 5 个错误：3 处未使用的类型导入、`OBSERVATION_DIGEST_NAMESPACE` 死引用、observation-contract 调用点少传命名空间参数；修正后干净。
- 15 个内核 spec 154 项中 3 项防火墙失败（import 列表钉住）；同步后 57 项通过，其余 12 个 spec 全绿。
- 迁移脚本先在 scratch 副本全量演练，再上树。
