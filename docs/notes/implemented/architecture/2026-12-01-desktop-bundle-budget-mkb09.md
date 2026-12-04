---
title: MKB-09 四面 UI 接线使渲染包预算上调至 5,495,000 字节决策记录
doc_type: architecture
module: sage-shell
topic: desktop-bundle-budget-mkb09
status: stable
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
---

# MKB-09 四面 UI 接线使渲染包预算上调至 5,495,000 字节决策记录

- 决策：[ADR-0592](../../../adr/ADR-0592.md)
- 前序：[ADR-0591](../../../adr/ADR-0591.md)
- 产品决策：[ADR-0588](../../../adr/ADR-0588.md)
- 构建入口：[build-renderer.mjs](../../../../apps/sage-shell/scripts/build-renderer.mjs)

## Problem

在完成 `MKB-09`（连接器 `McpFormV2` 接通、`local`/`mcp` 双形态知识中心与创建弹窗、专家详情页 `ExpertKnowledgePanel`、Composer 「资料 › 知识库」子菜单与持久化 Chips、`session-control-sections.tsx` / `session-action-dock.tsx` MCP 工具分级审批卡、`styles-shell.ts` 引入 `styles-mcp.ts`）后，执行 `pnpm --dir apps/sage-shell run build` 报错：

`build-renderer: shipped bundle 5480100 bytes exceeds the 5460000-byte budget (over by 20100); reduce output or record a budget ADR`

新增四面 UI 与交互模块将 `MKB-03`/`MKB-04` 预制组件正式并入 `page.tsx` 主构建依赖图，使 `desktop-bundle.js` 增至 `5,480,100` 字节，仍低于 `paper-tiger` 的 `5,500,000` 字节天花板。

## Decision

依据 [ADR-0591](../../../adr/ADR-0591.md) 先例，立 [ADR-0592](../../../adr/ADR-0592.md) 将 [build-renderer.mjs](../../../../apps/sage-shell/scripts/build-renderer.mjs) 的 `BUNDLE_BUDGET_BYTES` 由 `5,460,000` 上调至 `5,495,000` 字节（严格低于 `5,500,000`），并保留构建期硬校验不变。

## Alternatives considered

- **删减 `MKB-09` 交互组件或写分级提示文案以缩回 `5,460,000` 以下**：违反 [ADR-0588](../../../adr/ADR-0588.md) 功能与安全展示契约，收益不足 `20,100` 字节。拒绝。
- **把预算直接跳到 `5,500,000` 以上或关闭检查**：违背 `paper-tiger` 单测天花板与受控体积门禁原则。拒绝。

## Consequences

- `BUNDLE_BUDGET_BYTES` 调整为 `5,495,000` 字节（+0.64%），实测 `5,480,100` 字节保留 `14,900` 字节余量，仍低于 `5,500,000` 字节硬天花板 `19,900` 字节。
- 不改变权限、路由、数据存储或运行时行为。

## Verification

- 触发读数：`build-renderer: shipped bundle 5480100 bytes exceeds the 5460000-byte budget (over by 20100)`。
- 更新预算为 `5,495,000` 字节后执行 `pnpm --dir apps/sage-shell run build` 通过：`build-renderer: wrote .../desktop-bundle.js (bundle 1949414 bytes, file 5480100 bytes)`（保留 `14,900` 字节余量）。
