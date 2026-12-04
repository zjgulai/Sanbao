---
title: exactRecord 两族分置归一记录
doc_type: architecture
module: sage-shell
topic: canonical-exact-record-and-exact-key-record
status: stable
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# exactRecord 两族分置归一记录

- 决策：[ADR-0570](../../../adr/ADR-0570.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)（G-04 收官）

## Problem

`exactRecord` 一名下 12 份定义实为两个函数。按名归一会把不同接受集压进一个实现。

## Decision

1. 族 A（8 份）逐语义相同，机械归一到 `security/exact-record.ts`。
2. 族 B/C（4 份）改名 `exactKeyRecord` 后归一到 `security/exact-key-record.ts`；attestation 副本登记例外。
3. 差异仅为变量名与排版的判断经逐份 diff 证实（`snapshot`/`inspected` 命名、箭头参数括号、空白）。
4. 新增语义同形扫描防异名副本回流。

## Alternatives considered

- 合并或参数化两族：接受集与键序不同，拒绝。
- 同名共存：门禁无法区分，拒绝。

## Consequences

- G-04 全部收口。`compatibility.ts` 不再 import `node:util`。

## Verification

- 族 A 8 份归一化 diff：全部差异为变量命名与排版。
- 族 B/C 4 份归一化 diff：identity-policy 与 compatibility 逐字节相同；另两份差异为排版。
- `tsc --noEmit` 干净；11 个内核 spec 109 项中 1 项防火墙失败（import 列表），同步后全绿；compatiblity 两 spec 与 identity-policy、runtime-inventory-pmap、runtime-artifact-attestation 共 80 项通过。
- `sage-architecture-rules` 真实树退出码 0；机制自测 23/23。
- 迁移脚本先在 scratch 副本全量演练，再上树。
- 排程偏差如实记录：族 B/C 改名归一原列批次 2，因门禁按名登记迫使提前到本批执行。
