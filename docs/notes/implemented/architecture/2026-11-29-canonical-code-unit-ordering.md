---
title: 码元序比较原语归一与 security 内核 import 防火墙放开记录
doc_type: architecture
module: sage-shell
topic: canonical-code-unit-ordering
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# 码元序比较原语归一与 security 内核 import 防火墙放开记录

- 决策：[ADR-0553](../../../adr/ADR-0553.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)

## Problem

码元序比较函数有 15 份逐字相同的定义，名字有 `compareCodeUnits` 与 `compareStrings` 两个。它决定密封摘要与清单的键序，任何一份被改成 locale 比较都会让摘要在不同机器上不一致，而现有判据读不出这种改动。

归一需要 security 内核 import 一个共享模块。3 个 spec 把内核文件的 import 列表钉成逐项相等，第一次迁移因此判红并回退。

## Decision

用户选择允许内核 import `../base/*.js`。据此：

1. 新建 `src/base/ordering.ts`，放唯一定义。
2. 删除 15 处本地定义，`compareStrings` 的调用点改名。
3. 三个 spec 的允许列表各加 `../base/ordering.js`，仍是逐项相等。
4. 门禁登记规范原语与已退役同义名。

## Alternatives considered

- **内核保持自包含**：重复定义保留。用户未选。
- **spec 改成模式匹配**：降低判据精度。
- **只归一非 security 的 6 处**：同名函数两处定义，门禁无法登记。

## Consequences

- 定义数 15 → 1。
- 内核 import 列表的每次变化仍然需要同步改 spec。
- G-04 可以沿用同一路径。

## Verification

- `apps/sage-shell` 执行 `pnpm run typecheck`：通过。
- `node --test scripts/gates/sage-architecture-rules.test.mjs`：17/17 通过。
- `apps/sage-shell` 执行 `pnpm run test`：381 个文件、4111 项通过，1 项跳过；含改过允许列表的 3 个内核 spec。
- `pnpm run gate`（quick）：64/65。唯一失败项 `adr-note-links` 来自已合入的活跃分支提交 `1a3c6bb1`（其 ADR-0548 指向的 Note 未回引编号），不属于本批改动。
