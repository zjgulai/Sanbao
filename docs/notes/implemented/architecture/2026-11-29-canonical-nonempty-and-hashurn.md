---
title: nonEmpty 与 hashUrn 归一记录
doc_type: architecture
module: sage-shell
topic: canonical-nonempty-and-hashurn
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# nonEmpty 与 hashUrn 归一记录

- 决策：[ADR-0565](../../../adr/ADR-0565.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)（G-04、G-06）

## Problem

`nonEmpty` 在 desktop 有 9 份逐字相同的定义。`hashUrn` 在 security 有 3 份语义相同的定义，输出进封存标识。

## Decision

1. 新建 `base/non-empty.ts` 与 `security/hash-urn.ts`；删除 12 份本地定义。
2. 两处内核 import 防火墙同步：`node:crypto` 移出、`./hash-urn.js` 进入。
3. 门禁登记两个规范原语。

## Alternatives considered

- `hashUrn` 进 `base/` 或复用 `profile/digest.ts`：层规则禁止。
- 转换全部内联同形检查：收益低、噪音大。

## Consequences

- `nonEmpty` 9 → 1；`hashUrn` 3 → 1。URN 输出不变。

## Verification

- `apps/sage-shell` 执行 `pnpm run typecheck`：第一次 2 个错误（迁移脚本写错相对路径与导入名）；修正后通过。
- `compatibility.ts` 的 `createHash` import 变为未使用，删除后防火墙断言同步更新。
- `compatibility.spec.ts`、`compatibility-v2.spec.ts`、`compatibility-evaluation-evidence.spec.ts`：45 项通过。
- `sage-architecture-rules`：`passed: true`，`scanned 490 Sage source files`。
