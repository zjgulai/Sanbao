---
title: BR-40 外观页与渲染包预算调整记录
doc_type: architecture
module: sage-shell
topic: desktop-bundle-budget-br40
status: stable
created: 2026-11-27
updated: 2026-11-27
owner: self
source: human+ai
---

# BR-40 外观页与渲染包预算调整记录

- 决策：[ADR-0545](../../../adr/ADR-0545.md)
- 前序：[ADR-0544](../../../adr/ADR-0544.md) 与[预算记录](2026-11-27-desktop-bundle-budget.md)
- 规范：[DESIGN.md](../../../../apps/sage-shell/DESIGN.md)
- 验收：[BR-40](../../../plans/2026-11-26-billing-accounts-desktop-reuse-tickets.md)

## Problem

BR-40 把外观页迁移到冻结原型的五张风格卡、外观模式、密度分段与旧 `dark` 组合映射，并加入仅预览与取消还原。功能测试、类型检查与全量非 Electron 测试通过，但 BR-40 提交树的渲染包为 5,413,180 字节，超 ADR-0544 的 5,410,000 字节预算 3,180 字节。工作树还含有未提交的 BR-41 快捷键切片，合并读数为 5,415,444 字节。门禁的 `sage-shell-quality` 因此红，Electron 段也因同一构建失败。

## Decision

用户选择“上调到 5,420,000”。预算增加 10,000 字节；`build-renderer.mjs` 的硬校验保留。后续上调必须新增 ADR。

## Alternatives considered

- **压缩 BR-40 实现**：删除风格卡说明、旧组合提示或改用低层控件，会损失本票要求的原型语义。
- **拆分 CSS 规避计数**：实际字节不变，只改变读数。
- **删除未使用 CSS**：缺少覆盖证据，超出本票范围。

## Consequences

- 新预算 5,420,000 字节；BR-40 提交树 5,413,180 字节，余量 6,820 字节；含未提交 BR-41 的工作树 5,415,444 字节，余量 4,556 字节。
- BR-40 可按新预算完成；后续切片必须先核对余量或新增 ADR。
- 不改渲染内容、路由、权限或运行时行为。

## Verification

- 构建失败读数（初版）：`build-renderer: shipped bundle 5415345 bytes exceeds the 5410000-byte budget (over by 5345)`。
- BR-40 提交树（HEAD worktree）：typecheck 通过、构建 5,413,180 字节、143 项定向测试通过。
- 含未提交 BR-41 的工作树：quick gate 63/63、objects 1256/1256、全量 4030 通过/1 跳过；提交树未单独重跑完整门禁。
