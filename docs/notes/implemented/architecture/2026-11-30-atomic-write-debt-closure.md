---
title: 原子写债务清空实施记录（AW-05，ADR-0579）
doc_type: architecture
module: persistence
topic: atomic-write-debt-closure
status: stable
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# 原子写债务清空实施记录（AW-05）

决策见 [ADR-0579](../../../adr/ADR-0579.md)。本记录只留实施事实与验证证据。

## Problem

AW-04 之后 `ATOMIC_WRITE_DEBT` 余三个文件，写点形态超出 JSON primitive 射程：raw Buffer 产物写、双 seam patch 写（异步 fsync / 同步非 fsync）、诊断日志轮转、以及写回用户自有文件的 mode 保留写。AW-05 票据要求逐处处置。

## Decision

按 ADR-0579 D1–D6 执行：artifacts 与 plugin-install 全部写点迁入 canonical；commerce-session-bridge 登记永久例外；债务名单清空；两个 detector 盲点文件转入 AW-06 输入。

## 实施事实

1. `artifacts.ts`：`persist()` 与 `restoreVersion` 产物写迁移；`lstat` 符号链接拒绝在写之前原样保留；手写 tmp 机械全部删除（含死掉的 catch 清理）。
2. `plugin-install.ts`：异步/同步 patch 写均迁 `writeAtomicJson0600Fsync`；日志轮转迁 `writeAtomicBytes0600`，skip-append 语义保留；`appendFile` 本体不动。
3. `commerce-session-bridge.ts`：未改一行代码，登记 `ATOMIC_WRITE_EXCEPTIONS`，理由写入条目（模式保留 + 不建父目录）。
4. `scripts/gates/sage-architecture-rules.mjs`：`ATOMIC_WRITE_DEBT` 清空。
5. 新增回归测试：`test/artifacts.spec.ts` 补 `artifact-symlink-refused` 用例——此前该安全行为**零测试覆盖**；测试验证拒绝结果与符号链接本体不被写字节。

## 验证证据

1. `pnpm exec tsc --noEmit`：退出码 0。
2. `artifacts.spec.ts` 9/9 通过（含新 symlink 用例）；`artifact-preview`/`artifact-set-recording`/`matter-workspace-links` 合计 38 项通过；`plugin-install.spec.ts` + `plugin-generation-inputs.spec.ts` 20/20 通过；`wave3-operators` 4/4 通过（含 F07 非破坏恢复）。
3. 架构规则自测 25/25 通过。
4. 真实源树校验：499 文件，`passed: true`，0 违规。
5. 手写残留扫描：artifacts/plugin-install 写侧 `writeFileSync`/`.tmp` 残留为 0；commerce-session-bridge 2 处手写保持原样（例外登记一致）。
6. `pnpm run gate`：结果记录于票据。

## Alternatives considered

见 ADR-0579。

## Consequences

见 ADR-0579。AW-06 输入已具名：`plugin-generation-inputs.ts`（Date.now tmp + 层规则冲突）、`matter-workspace-links.ts`（detector 盲点）、路径收敛与唯一写者登记。
