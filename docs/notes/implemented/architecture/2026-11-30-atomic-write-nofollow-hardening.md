---
title: 原子写 O_NOFOLLOW 硬化归一与永久例外实施记录（AW-04）
doc_type: architecture
status: stable
created: 2026-11-30
updated: 2026-11-30
---

# 原子写 O_NOFOLLOW 硬化归一与永久例外实施记录（AW-04）

## Problem

2 个债务文件用 O_NOFOLLOW 硬化手写原子写。knowledge-store 字节形状与 canonical 逐字节相同但 canonical 非 fsync 路径无 O_NOFOLLOW；trial-root-marker 因层规则不可达 canonical。

## Decision

见 [ADR-0578](../../../adr/ADR-0578.md)。canonical 统一 O_NOFOLLOW 硬化；knowledge-store 3 写点字节不变迁移；trial-root-marker 登记永久例外；门禁新增 ATOMIC_WRITE_EXCEPTIONS。

## Alternatives considered

见 ADR-0578。

## Consequences

- 验证：tsc 退出码 0；knowledge 相关 5 个 spec 文件 53 项测试通过；store-write-failure spec 通过；架构自测 25/25（含新增的例外机制 mutation 用例：登记判绿、过期判红、双重登记判红）；真实源树扫描 0 违规。
- `ATOMIC_WRITE_DEBT` 5 → 3；remainder 全部归 AW-05。
