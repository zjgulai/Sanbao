---
title: freezeDeep 规范实现归一记录
doc_type: architecture
module: sage-shell
topic: canonical-deep-freeze
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# freezeDeep 规范实现归一记录

- 决策：[ADR-0558](../../../adr/ADR-0558.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)

## Problem

`freezeDeep` 有 14 处定义、7 种文本写法、2 种语义。10 处只沿数据属性递归；4 处用取值方式递归，会执行访问器。没有判据指出哪一种是规范写法。

## Decision

1. 新建 `src/base/freeze.ts`，采用不执行访问器的描述符版。
2. 删除 14 处本地定义并加 import。
3. 门禁登记规范原语；`external-capability.spec.ts` 的 import 允许列表加一项。

## Alternatives considered

- **采用取值版**：冻结会运行访问器代码。
- **保留两个名字**：没有调用方需要第二种语义。
- **同批归一 `exact*` 等原语**：变体多，报错文本不同，未逐个比对。

## Consequences

- 定义数 14 → 1。
- 4 个原取值版调用方改用描述符版；它们冻结的对象只有数据属性，结果不变。

## Verification

- `apps/sage-shell` 执行 `pnpm run typecheck`：通过。
- `apps/sage-shell` 执行 `pnpm run build`：通过，`file 5423193 bytes`。
- `apps/sage-shell` 执行 `pnpm run test`：第一次 1 项失败（`external-capability.spec.ts` 的 import 允许列表缺 `../base/freeze.js`）；补上后 381 个文件、4124 项通过，1 项跳过。
- `node --test scripts/gates/sage-architecture-rules.test.mjs`：17/17 通过。
- `pnpm run gate`（quick）：65/65 项通过，objects 1284/1284，退出码 0。
