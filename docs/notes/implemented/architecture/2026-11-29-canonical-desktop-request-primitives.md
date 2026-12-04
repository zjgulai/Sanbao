---
title: 桌面请求原语归一记录
doc_type: architecture
module: sage-shell
topic: canonical-desktop-request-primitives
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# 桌面请求原语归一记录

- 决策：[ADR-0564](../../../adr/ADR-0564.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)（G-06）

## Problem

`timeoutSignal` 有 3 份逐字相同的定义；`identityRefusal` 有 7 份定义、3 种写法，语义相同。

## Decision

1. 新建 `client/client-request.ts`，导出两个原语。
2. 删除 10 份本地定义；10 个文件改为 import。
3. 删除只喂给旧定义的常量 `IDENTITY_UNAVAILABLE`。
4. 门禁登记两个规范原语。
5. `post` 与内联 `fetch(` 不归一。

## Alternatives considered

- **一并归一 `post`**：9 种写法对应不同的应答契约。
- **一并归一 `nonEmpty`**：另一个原语家族。

## Consequences

- 定义数：`timeoutSignal` 3 → 1；`identityRefusal` 7 → 1。
- renderer bundle 降 770 字节。

## Verification

- `apps/sage-shell` 执行 `pnpm run typecheck`：第一次 3 个错误（三个文件里 `SAGE_REQUEST_TIMEOUT_MS` 变成未使用的 import）；清理后通过。
- `sage-architecture-rules`：`passed: true`，`scanned 488 Sage source files`。
- `apps/sage-shell` 执行 `pnpm run build`：通过。
- `apps/sage-shell` 执行 `pnpm run test`：1 项失败（`plugin-install.spec.ts` 的 `release is not a function`，负载 9.35；该 spec 与本批改动无交集——它测 main 侧 store）。单独重跑同一 spec：8/8 通过。未确认根因，与既有偶发失败同形。
- `pnpm run gate`（quick）：65/65 项通过，objects 1289/1289，退出码 0。
