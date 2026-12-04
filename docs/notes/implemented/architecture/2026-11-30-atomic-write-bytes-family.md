---
title: 原子写 bytes 族归一实施记录（AW-03）
doc_type: architecture
status: stable
created: 2026-11-30
updated: 2026-11-30
---

# 原子写 bytes 族归一实施记录（AW-03）

## Problem

13 个债务文件手写同一套 uuid-tmp/0600/wx/rename 原子写机械，payload 是已序列化字节（sealed envelope 或预序列化文本），不能进 JSON canonical。

## Decision

见 [ADR-0577](../../../adr/ADR-0577.md)。新增 `writeAtomicBytes0600`（逐字节、不重序列化、不加换行）；13 个文件迁移；封缄求值保留在写失败折叠边界内；schedule bindings 收敛到 canonical JSON 字节形状。

## Alternatives considered

见 ADR-0577。

## Consequences

- 验证：Red（迁移前字节形状测试失败）→ Green；受影响 8 个 spec 文件首轮暴露两类真实问题（seal 求值位置回归 + 测试断言笔误），修正后 106 项测试全绿；`tsc` 退出码 0；架构自测 25/25。
- 关键回归点：preferences.spec 的 blocker-file 用例证明封缄求值位置是可观察行为——`sealer.seal(...)` 的 device key 惰性落盘在求值时发生 IO，求值位置移出折叠边界会改变写失败语义。该折叠约束已写入 ADR-0577 D3。
