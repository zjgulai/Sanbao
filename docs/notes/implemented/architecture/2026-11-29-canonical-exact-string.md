---
title: exactString 归一记录
doc_type: architecture
module: sage-shell
topic: canonical-exact-string
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# exactString 归一记录

- 决策：[ADR-0566](../../../adr/ADR-0566.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)（G-04）

## Problem

`exactString` 有 10 份定义、9 种签名变体，分「带默认上限」与「无上限」两族。

## Decision

1. 新建 `base/exact-string.ts`，无默认长度上限。
2. 14 处依赖默认上限 256 的调用补写显式上限；其余 90+ 处不变。
3. 10 份定义删除；防火墙与 `CANONICAL_PRIMITIVES` 同步。

## Alternatives considered

- canonical 保留默认 256：改变无上限家族的接受集，拒绝。

## Consequences

- 定义数 10 → 1。长度上限成为每处调用的显式决定。

## Verification

- 逐文件清点调用点：`identity-policy` 19、`compatibility` 63、`organization-policy` 8 处无上限调用零改动；仅 14 处补显式上限。
- `pnpm exec tsc --noEmit` 通过。
- `compatibility.spec.ts`、`compatibility-v2.spec.ts` 38 项通过；连同其余 9 个内核 spec 共 112 项通过。
- `sage-architecture-rules` 退出码 0。
