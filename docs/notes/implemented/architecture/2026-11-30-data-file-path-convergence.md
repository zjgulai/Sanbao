---
title: 数据文件路径收敛实施记录（AW-06a，ADR-0580）
doc_type: architecture
module: persistence
topic: data-file-path-convergence
status: stable
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# 数据文件路径收敛实施记录（AW-06a）

决策见 [ADR-0580](../../../adr/ADR-0580.md)。本记录只留实施事实与验证证据。

## Problem

56 个数据文件的相对路径字面量散落在 94 处内联 `join(root, 'dir', 'file')` 构造点：同一文件最多 4 处重复（qoder-domain-stores 内部）、同一 bindings 文档在两个装配点各执一份字面量、写者与读侧 stat 各写各的。字面量漂移没有任何门禁会报警。

## Decision

按 ADR-0580 D1–D6 执行：新建 `persistence/data-files.ts` 唯一字面量家；94 处构造点机械迁移；门禁禁止内联字面量；两个 detector 盲点文件处置；AW-06 拆分为 a/b 两批。

## 实施事实

1. `persistence/data-files.ts`：56 个 frozen `DATA_FILES` 条目，机械 camelCase 键，零冲突，零 import（任意层可达）。
2. 迁移覆盖 `main/`、`persistence/` 全部内联构造点（含读侧 stat）；残留扫描为 0。
3. 门禁新增 `INLINE_DATA_FILE` 规则，自测新增「内联判红 / DATA_FILES 引用判绿」用例。
4. `main/matter/matter-workspace-links.ts`：`rememberPath` 迁 `writeAtomicJson0600`，`workspace-paths-write-failed` 形状不变；死导入 renameSync/rmSync 清除。
5. `profile/plugin-generation-inputs.ts`：`Date.now()` tmp 改 `randomUUID()`；不写 canonical（层规则冲突族，ADR-0578）。

## 验证证据

1. `pnpm exec tsc --noEmit`：退出码 0。
2. `matter-workspace-links` / `plugin-generation-inputs` / `plugin-install` 三套件 37/37 通过。
3. 架构规则自测 26/26（含新增用例）。
4. 真实源树校验：500 文件，`passed: true`，0 违规。
5. 内联字面量残留扫描：0。
5b. 验证仪器修复：`paper-tiger-census.spec.ts` 的 manual-storage-claims 取证原为三文件快照（qoder-domain-stores/main/index/commerce-session-bridge），与独立门禁的全树取证是同一事实的两个家；路径收敛后快照失效。已修为该 spec 与门禁共用 `collectSourceText` 全树取证——严格强于原子集，94/94 通过。
6. `pnpm run gate`：结果记录于票据。

## Alternatives considered

见 ADR-0580。

## Consequences

见 ADR-0580。AW-06b 输入：写者归属扫描台账（56 文件）、多写者候选（schedule-bindings/schedule-state/sessions-bindings）、detector 射程复核。
