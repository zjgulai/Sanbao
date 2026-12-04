---
title: exactArray 归一记录
doc_type: architecture
module: sage-shell
topic: canonical-exact-array
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# exactArray 归一记录

- 决策：[ADR-0569](../../../adr/ADR-0569.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)（G-04）

## Problem

`exactArray` 有 7 份定义；`profile` 层在层规则下无法 import 任何带 `node:util` 依赖的 canonical。

## Decision

1. 逐份语义比对：registry 的 symbol 拒绝与 matrix-provider 的数字键正则均被键数检查隐含覆盖，接受集相同；唯一真实差异是 `maxLength`。
2. 新建 `security/exact-array.ts`（`maxLength` 可选）；6 份 security 定义删除。
3. profile 副本保留为登记例外；门禁新增 `PRIMITIVE_EXCEPTIONS` 只减不增机制。

## Alternatives considered

- canonical 进 `base/` 或拆分无 proxy 检查版：均改变接受集，拒绝。
- 放宽层规则或迁移 attestation：属架构意图变更，不夹带。

## Consequences

- 定义数 7 → 2（1 为登记例外）。同类层约束僵局有了登记的归宿。

## Verification

- 特征位 + 逐行比对：多数派、registry、matrix-provider 的拒绝条件在键数检查与逐位检视下接受集相同。
- 迁移脚本先在 scratch 副本全量演练，再上树。
