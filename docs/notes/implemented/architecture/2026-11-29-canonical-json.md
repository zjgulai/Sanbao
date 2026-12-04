---
title: canonicalJson 规范实现归一记录
doc_type: architecture
module: sage-shell
topic: canonical-json
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# canonicalJson 规范实现归一记录

- 决策：[ADR-0563](../../../adr/ADR-0563.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)（G-04）

## Problem

`canonicalJson` 有 8 份定义。它的输出进摘要；两份实现一旦出现差异，同一个值会有两个摘要。

## Decision

1. 逐份比对 8 份定义：6 份等价；1 份只在类型不允许的输入上不同；1 份是带输入检查的另一个函数。
2. 新建 `src/base/canonical-json.ts`；7 份改为 import；另一个函数改名 `canonicalPlainJson`。
3. `base/` 层规则收窄为「只可 import `base/` 层」；门禁自测加两条：层内 import 判绿，向外 import 判红。
4. 门禁登记规范原语；一条内核 import 允许列表加一项。

## Alternatives considered

- **内联比较器**：`base/` 里出现第二份码元序比较。
- **并进 `ordering.ts`**：两个职责一个文件。
- **并入 `canonicalPlainJson`**：改变拒绝行为。

## Consequences

- 定义数 8 → 1。
- 被封存的摘要不变。

## Verification

- `node --test scripts/gates/sage-architecture-rules.test.mjs`：20/20 通过。
- `sage-architecture-rules`：`passed: true`，`scanned 487 Sage source files`。
- `apps/sage-shell` 执行 `pnpm run typecheck` 与 `pnpm run build`：通过。
- `apps/sage-shell` 执行 `pnpm run test`：第一次 1 项失败（`external-capability.spec.ts` 的 import 允许列表缺 `../base/canonical-json.js`）；补上后通过。封存摘要相关的用例（publication 三件套、Capability Registry、外部能力证据）全部通过。
- `pnpm run gate`（quick）：65/65 项通过，objects 1288/1288，退出码 0。
