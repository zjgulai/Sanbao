---
title: CUX-01–CUX-04 使渲染包预算上调至 5,460,000 字节决策记录
doc_type: architecture
module: sage-shell
topic: desktop-bundle-budget-cux04
status: stable
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
---

# CUX-01–CUX-04 使渲染包预算上调至 5,460,000 字节决策记录

- 决策：[ADR-0591](../../../adr/ADR-0591.md)
- 前序：[ADR-0547](../../../adr/ADR-0547.md)
- 产品决策：[ADR-0585](../../../adr/ADR-0585.md)
- 规范：[DESIGN.md](../../../../apps/sage-shell/DESIGN.md)、[build-renderer.mjs](../../../../apps/sage-shell/scripts/build-renderer.mjs)

## Problem

在完成 `CUX-01`–`CUX-04`（Settling Bridge + rAF 流式缓冲、Markdown 代码语言栏与引用图标、卖家语文案与技术详情折叠、卡片组件三级视觉升级与 13 类装配/注册表）后，执行 `pnpm -C apps/sage-shell run build` 报错：

`build-renderer: shipped bundle 5433197 bytes exceeds the 5430000-byte budget (over by 3197); reduce output or record a budget ADR`

前序 `d8bb24ff8` 提交时包体已达 `5,426,200` 字节，距 [ADR-0547](../../../adr/ADR-0547.md) 的 `5,430,000` 字节限额仅剩 `3,800` 字节余量；新增流式状态机与语义化渲染逻辑使产出自然增加 `6,997` 字节。

## Decision

依据 [ADR-0585](../../../adr/ADR-0585.md) `§8.2` 与执行票据 `L4` 预立规则及 [ADR-0547](../../../adr/ADR-0547.md) 先例，立 [ADR-0591](../../../adr/ADR-0591.md) 将 [build-renderer.mjs](../../../../apps/sage-shell/scripts/build-renderer.mjs) 的 `BUNDLE_BUDGET_BYTES` 由 `5,430,000` 上调至 `5,460,000` 字节；保留构建期硬校验不变。

## Alternatives considered

- **机械压榨或删减合法文本/交互以凑回 5,430,000 以下**：收益脆弱且会在后续波次立刻再次触顶，违背 `L4`「禁止靠裁剪正当功能/注释降体积」规则。拒绝。
- **提前修改 `session-view.tsx` 删旧过程块**：违背 Phase A 对 `session-view.tsx` 的热文件与隔离冻结边界，需留待 Phase B `CUX-08` 统一切换。拒绝。
- **取消预算校验常量**：失去渲染体积回归防线。拒绝。

## Consequences

- `BUNDLE_BUDGET_BYTES` 调整为 `5,460,000` 字节（+0.55%），实际包体 `5,433,197` 字节保留 `26,803` 字节余量，仍低于 `paper-tiger` `5,500,000` 字节上限。
- 后续 Phase B `CUX-08` 下线 4 处旧重复过程块后可自然回收部分包体体积。
- 本决策不改变权限、路由、数据存储或运行时行为。

## Verification

- 触发读数：`build-renderer: shipped bundle 5433197 bytes exceeds the 5430000-byte budget (over by 3197)`。
- 预算调整至 `5,460,000` 字节后执行 `pnpm -C apps/sage-shell exec tsc --noEmit && pnpm -C apps/sage-shell run build`：通过，`build-renderer: wrote .../desktop-bundle.js (bundle 1904114 bytes, file 5433210 bytes)`（含 `session-controller.ts` 空值兜底修复）。
- 定向 Vitest：16 个测试文件（260/260 用例）通过；补充防空用例后 `desktop-page.spec.tsx`（94/94）与 `session-stream-buffer.spec.tsx`（5/5）通过；3 项门禁自测（52/52）通过。
- `pnpm run gate`（mode=quick）：66/66 项通过（objects 1343/1343，退出码 0）。
