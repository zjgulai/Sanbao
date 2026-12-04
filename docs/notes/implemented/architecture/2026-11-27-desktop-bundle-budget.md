---
title: 桌面渲染包体预算调整记录
doc_type: architecture
module: sage-shell
topic: desktop-bundle-budget
status: stable
created: 2026-11-27
updated: 2026-11-27
owner: self
source: human+ai
---

# 桌面渲染包体预算调整记录

- 决策：[ADR-0544](../../../adr/ADR-0544.md)
- 规范：[DESIGN.md](../../../../apps/sage-shell/DESIGN.md)
- 验收：[BR-04](../../../plans/2026-11-26-billing-accounts-desktop-reuse-tickets.md)

## Problem

BR-04 迁入 17 个共享组件后，渲染包体为 5,404,302 字节，超 DESIGN.md 的 5,400,000 字节预算 4,302 字节。原预算只是文档数字，没有构建期或门禁校验，因此超限只能靠人工发现。视觉、键盘与双主题样本均已通过；问题只在包体约束。

## Decision

用户回复“放宽预算”。预算改为 5,410,000 字节，并在 `build-renderer.mjs` 写产物前硬校验。超限构建立即失败，错误信息给出实际值、预算和超出量。后续上调必须新增 ADR。

## Alternatives considered

- **缩减组件**：把输入与展示原语推迟到后续票，重复迁移成本更高。
- **拆 CSS 规避计数**：实际字节没有减少，只是让读数好看。
- **删除现有未使用 CSS**：可能有效，但缺少覆盖证据，超出本票范围。
- **继续无校验**：同类超限会再次静默发生。

## Consequences

- 预算增加 10,000 字节；当前剩余 5,698 字节。
- `pnpm run gate` 的构建步骤会先于其他检查失败，超限不再依赖人工比对。
- BR-04 可按新预算完成；未迁入组件仍需逐批核对余量。
- 不改渲染内容、路由、权限或运行时行为。

## Verification

- 完整样式构建产物：5,404,302 字节。
- 去掉新样式表的同批基线：5,395,864 字节；新增净增 8,438 字节。
- 新预算 5,410,000 字节，余量 5,698 字节。
- 构建期校验由 `scripts/build-renderer.mjs` 对最终写入文件执行。反向自检：临时把预算改为 5,000,000 字节，构建退出 1 并报告“shipped bundle 5404302 bytes exceeds the 5000000-byte budget (over by 404302)”；恢复后退出 0。
- 本轮更新后重跑构建与完整 quick 门禁确认。
