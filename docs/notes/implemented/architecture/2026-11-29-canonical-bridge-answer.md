---
title: Host 桥应答归一记录
doc_type: architecture
module: sage-shell
topic: canonical-bridge-answer
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# Host 桥应答归一记录

- 决策：[ADR-0562](../../../adr/ADR-0562.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)（G-07）

## Problem

桥应答的解析 `asAnswer` 有 12 份相同的定义。桥的两个类型住在「工作区采纳」模块里，27 处 import 因此依赖一个无关的业务模块。

## Decision

1. 新建 `src/main/runtime/bridge-answer.ts`：两个类型加 `asBridgeAnswer`。
2. 删除 12 份本地定义、2 处类型再导出、2 份本地 `Answer` 类型；27 处类型 import 改指新模块。
3. `callBridgeAnswer` 的三份定义保留：兜底拒绝码不同。
4. 门禁登记规范原语与退役同义名。

## Alternatives considered

- **导出自 `workspace-adoption.ts`**：类型仍住在业务模块。
- **合并 `callBridgeAnswer`**：差异只是搬进参数。
- **统一兜底码**：行为变更。

## Consequences

- 30 个源文件改动；解析定义 12 → 1。
- 迁移脚本给 `host-process.ts` 加了一个用不到的 import：该文件只在注释里提到旧名字。类型检查判红后删除。

## Verification

- `apps/sage-shell` 执行 `pnpm run typecheck`：第一次 1 个错误（`host-process.ts` 的未使用 import）；删除后通过。
- `sage-architecture-rules`：`passed: true`，`scanned 486 Sage source files`。
- `apps/sage-shell` 执行 `pnpm run build`：通过，bundle 字节数不变。
- `apps/sage-shell` 执行 `pnpm run test`：382 个文件、4126 项通过，1 项跳过。
- `pnpm run test:gate`：460 通过，0 失败。
- `pnpm run gate`（quick）：65/65 项通过，objects 1287/1287，退出码 0。
