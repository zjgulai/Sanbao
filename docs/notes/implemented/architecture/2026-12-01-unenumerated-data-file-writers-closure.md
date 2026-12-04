---
title: 未枚举数据文件写者清零与归属实施记录（AW-06c）
doc_type: note
lifecycle: implemented
class: architecture
status: implemented
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
adr: ADR-0582
---

# 未枚举数据文件写者清零与归属实施记录（AW-06c）

- 对应决策：[ADR-0582](../../../adr/ADR-0582.md)
- 执行票据：[G-09 原子写债务执行票据](../../../plans/2026-11-30-atomic-write-debt-tickets.md)

## Problem

[ADR-0581](../../../adr/ADR-0581.md) 遗留的 10 个模块位于 `UNENUMERATED_DATA_FILE_WRITERS` 中，其写入目标混杂了静态根级/次级 JSON 文件（`preferences/display.prefs`、`matter-links/workspace-paths.json`、`knowledge/bases/index.json`、`extensions/*.json`、`logs/plugin-install.log`、`organization-policy.json`）、共享多分区根配置文件（`cordis.local.patch.yml`）以及动态 id 文件与日志健康标记（`drafts/*.draft`、`pending-inputs/*.pending`、`notebook.json`、`boot-health.json`）。

## Decision

依据 [ADR-0582](../../../adr/ADR-0582.md) D1–D4：
1. 将 8 项静态相对路径纳入 `DATA_FILES`（56 → 64 键）与 `DATA_FILE_WRITERS`，并迁移 `main/index.ts`、`main/extensions/extensions.ts`、`main/extensions/plugin-install.ts`、`main/knowledge/knowledge-store.ts` 与 `main/matter/matter-workspace-links.ts` 构造点。
2. 在 `apps/sage-shell/src/persistence/data-files.ts` 新增 `SHARED_ROOT_FILE_WRITERS`（4 项）与 `DYNAMIC_OR_NON_DATA_ROOT_WRITERS`（4 项），清空 `UNENUMERATED_DATA_FILE_WRITERS`（10 → 0）。
3. 升级 `scripts/gates/sage-architecture-rules.mjs` 与 `sage-architecture-rules.test.mjs`，把新两表纳入封闭写者集并校验存在性与写信号（自测 32/32 通过）。

## Alternatives considered

- **把 `drafts/*.draft` 等动态通配路径塞进 `DATA_FILES`**：未采纳。`DATA_FILES` 表示可直接拼在 `paths.root` 下的固定文件，塞入含通配或 `logsDir` 的路径会破坏路径登记语义，独立分表更清晰。

## Consequences

- `UNENUMERATED_DATA_FILE_WRITERS` 已清空，封闭写者集实现 100% 具名归属；G-09（AW-01–AW-06）全部收官。
