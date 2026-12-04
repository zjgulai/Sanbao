---
title: 干净检出的构建输入与草稿链接处置记录
doc_type: workflow
module: repository
topic: clean-checkout-build-inputs
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# 干净检出的构建输入与草稿链接处置记录

- 决策：[ADR-0554](../../../adr/ADR-0554.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)

## Problem

全新 worktree 的第一次 `pnpm run gate` 里，构建因缺 `assets/fonts/` 失败，`docs-link-integrity` 因一篇 Note 链接到未入库草稿失败。两项都依赖主检出里恰好存在的未跟踪文件。

## Decision

1. `assets/fonts/` 的 4 个文件入库，白名单加一行。
2. Note 的草稿链接改为行内代码路径加「本机草稿，未入库」。

## Alternatives considered

- **构建前下载字体**：依赖网络与构建机状态。
- **草稿入库**：把探索产物抬成正式输入。
- **删除草稿引用**：丢失来源信息。

## Consequences

- 对象库增加约 2.0 MB。
- 两项干净检出失败消除。`vendor/` 嵌套仓库、依赖安装与 Electron 二进制仍是本机步骤。

## Verification

- 入库文件的 SHA-256：`manrope-var.woff2` 为 `a30ddcd349703aff7464c34bef3fffdff405ee50c113440d7c8693c02d210972`；`noto-sans-sc-var.woff2` 为 `5649d7b40c6723719cc9493828933aea0c58b7d036d700c01b242029a6164e07`。
- 删除 worktree 里的草稿副本后执行 `pnpm run gate`（quick）：`docs-link-integrity` 与 `gitignore-whitelist` 通过；总计 64/65，唯一失败项 `adr-note-links` 来自已合入的 `1a3c6bb1`，不属于本批改动。
