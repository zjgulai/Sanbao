---
title: isIso 与 mintId 规范实现归一记录
doc_type: architecture
module: sage-shell
topic: canonical-store-primitives
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# isIso 与 mintId 规范实现归一记录

- 决策：[ADR-0552](../../../adr/ADR-0552.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)

## Problem

`isIso` 有 7 份语义相同的定义（`main/` 6 份、`appservice/route-skeleton.ts` 1 份）。`mintId` 有 5 份函数体相同的定义，只差前缀的来源。每个新 store 都再复制一份。

## Decision

1. `isIso` 放进 `base/time.ts`，因为 `appservice/` 也要用，而它不得依赖 `main/`。
2. `mintId(prefix, taken)` 放进 `main/atomic-json-store.ts`；`memory-store` 与 `workspace-rules-store` 在调用点传前缀。
3. 删除 12 处本地定义；门禁登记两个名字。

## Alternatives considered

- **`isIso` 放 `main/dto-validation.ts`**：`appservice/` 迁不走。
- **给 `isIso` 改名**：只改名字不改行为，调用点改动面大。
- **`mintId` 保持各自一份**：没有判据保证副本继续一致。

## Consequences

- `isIso` 7 → 1，`mintId` 5 → 1。
- `memory-store` 生成的 id 仍是 `MEM-<8 位>`，`workspace-rules-store` 仍是 `WR-<8 位>`。
- `isCanonicalIsoTimestamp`（要求等于 `toISOString()` 输出）不受影响。

## Verification

- `apps/sage-shell` 执行 `pnpm run typecheck`：通过。
- `apps/sage-shell` 执行 `pnpm run test`：381 个文件、4111 项通过，1 项跳过。
- `node --test scripts/gates/sage-architecture-rules.test.mjs`：17/17 通过。
- `pnpm run gate`（quick）：第一次 64/65，单测段 `bundled-profile.spec.ts` 1 项失败，负载读数 24.68/12.84/11.12；该 spec 单独运行 11/11 通过，失败原因未确认。重跑 65/65，objects 1283/1283，退出码 0。
