---
title: sha256Hex 与 Source 声明字段谓词归一记录
doc_type: architecture
module: sage-shell
topic: canonical-digest-and-declaration-fields
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# sha256Hex 与 Source 声明字段谓词归一记录

- 决策：[ADR-0561](../../../adr/ADR-0561.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)（G-05、G-15）

## Problem

十六进制 SHA-256 有 11 份命名定义、2 个名字、3 种签名。两个 Source 声明字段谓词各有 3 份逐字相同的定义。

## Decision

1. 新建 `src/profile/digest.ts`，导出 `sha256Hex`；删除 11 份本地定义；`profile/` 里的 `sha256(` 调用改名。
2. 新建 `src/main/domain/declaration-fields.ts`，导出两个谓词；删除 6 份本地定义。
3. 门禁登记三个规范原语与一个退役同义名；`HOST_LIB_FILES` 加 `profile/digest.js`。

## Alternatives considered

- **放 `base/`**：破坏零 import 规则。
- **不归一**：留下两个名字与三种签名。
- **一并改内联调用**：`security/` 不能依赖 `profile`。

## Consequences

- 定义数：`sha256Hex` 11 → 1；两个谓词 6 → 2。
- 内联的十六进制 SHA-256 调用约 37 处保留。

## Verification

- `apps/sage-shell` 执行 `pnpm run typecheck`：通过。
- `sage-architecture-rules`：第一次返回 `passed: false`——`profile/digest.js 在 Host 入口的值导入闭包里，但不在 … HOST_LIB_FILES`。补清单后 `passed: true`，`scanned 485 Sage source files`。
- `apps/sage-shell` 执行 `pnpm run test`：第一次 1 项失败（`layout.spec.ts` 的 host 作用域对账缺 `profile/digest.js`）；补上后相关 3 个文件、39 项通过。
- `pnpm run gate`（quick）：65/65 项通过，objects 1286/1286，退出码 0。
