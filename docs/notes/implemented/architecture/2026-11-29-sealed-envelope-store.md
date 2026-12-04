---
title: 密封账本信封读写归一记录
doc_type: architecture
module: sage-shell
topic: sealed-envelope-store
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# 密封账本信封读写归一记录

- 决策：[ADR-0551](../../../adr/ADR-0551.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)

## Problem

8 个 `main/` store 用同一种 `{ schemaVersion, entries }` 信封落盘。读写逻辑有 8 份：3 份是逐字相同的 `readEnvelope` / `writeEnvelope`，5 份内联在各自的读写函数里。`writeEnvelope` 的函数体又与 `atomic-json-store.ts` 的 `writeAtomicJson0600` 重复。修改信封的任何一条规则（权限位、全有或全无、临时文件名）需要同步改 8 处。

## Decision

1. `atomic-json-store.ts` 新增 `readEnvelope` 与 `writeEnvelope`；后者委托 `writeAtomicJson0600`。
2. 8 个 store 改用这一对函数，并删除不再使用的 `node:fs`、`node:crypto`、`node:path` import。
3. `workspace-rules-store` 的 `readRules` / `writeRules` 删除，调用点改名。
4. 门禁登记两个名字为规范原语。

## Alternatives considered

- **只合并 3 份同名副本**：留下 5 份平行实现。
- **`SealedLedger` 类**：需要为 8 个 store 不同的上限与合并规则发明配置项。
- **一并迁移其余 39 个手写原子写**：语义没有逐个比对。
- **移到 `persistence/`**：改动面超出本批目标。

## Consequences

- 迁移前后的等价点逐条核对：`existsSync` 为假返回 `absent`；`JSON.parse` 抛错、根不是记录、`schemaVersion` 不等、`entries` 不是数组、任一条目解析为 `null` 都返回 `invalid`；写入用 `wx` 创建随机名临时文件、`0o600`、目录 `0o700`、`rename` 后返回真，任何异常清理临时文件并返回假。
- 5 个内联 store 的对外返回值不变：`absent` 映射到各自原有的「空读数」，`invalid` 映射到各自原有的 `unavailable`。
- 读路径返回 `readonly T[]`。原内联实现的局部数组是可变的，但对外类型本来就是只读数组，类型检查无新增错误。

## Verification

- `apps/sage-shell` 执行 `pnpm run typecheck`：通过。
- `apps/sage-shell` 执行 `pnpm run test`：381 个文件、4111 项通过，1 项跳过。其中 `store-write-failure.spec.ts` 与 8 个 store 各自的 spec 覆盖写失败、损坏文件与 schema 不符。
- `node --test scripts/gates/sage-architecture-rules.test.mjs`：16/16 通过。
- `pnpm run gate`（quick）：65/65 项通过，objects 1282/1282，退出码 0。
