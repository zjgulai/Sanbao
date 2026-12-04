---
title: X-C04–X-C06 文案、会话装配层与卡片注册表使渲染包预算调整记录
doc_type: architecture
module: sage-shell
topic: desktop-bundle-budget-xc04
status: stable
created: 2026-11-28
updated: 2026-11-29
owner: self
source: human+ai
---

# X-C04–X-C06 文案、会话装配层与卡片注册表使渲染包预算调整记录

- 决策：[ADR-0547](../../../adr/ADR-0547.md)
- 前序：[ADR-0545](../../../adr/ADR-0545.md) 与[BR-40 预算记录](2026-11-27-desktop-bundle-budget-br40.md)
- 规范：[DESIGN.md](../../../../apps/sage-shell/DESIGN.md)
- 产品决策：[ADR-0546](../../../adr/ADR-0546.md)

## Problem

X-C04（`ffffa7b7`）把失败、空态与回复操作文案改为业务用语；X-C05（`47f69df9`）新增会话装配层 `session-assembly.ts`；X-C06（`54a0133d`）新增卡片注册表 `session-card-registry.tsx`。三批改动都是 ADR-0546 的已批准切片，且都进入 renderer bundle。

门禁失败时 `pnpm run build` 报 `5,420,809` 字节，超 ADR-0545 的 `5,420,000` 字节预算 `809` 字节。当前 HEAD 含 X-C06，构建读数为 `5,422,276` 字节。`sage-shell-quality` 因此红；`test:electron` 的 `buildProductionLibrary` 因同一构建失败连带红。`paper-tiger-census` 已通过。

## Decision

用户选择“预算 ADR 上调”。预算由 `5,420,000` 上调至 `5,430,000` 字节；`build-renderer.mjs` 的硬校验保留。后续上调必须新增 ADR。

## Alternatives considered

- **机械砍出 809 字节**：把重复 class 字符串与生成文件中的重复警告抽成常量。需要改 5–6 个共享 UI/生成文件，余量接近 0，下一批切片会再次超限。
- **删除未使用 CSS**：缺少覆盖证据，ADR-0544/0545 已列为暂缓。
- **拆分 CSS 或改变计量口径**：实际字节不变，只改变读数。
- **回退 X-C04–X-C06**：损失 ADR-0546 已批准的产品语义。

## Consequences

- 新预算 `5,430,000` 字节；实际 `5,422,276` 字节；余量 `7,724` 字节。
- X-C04–X-C06 按当前实现保留；后续切片必须先核对余量或新增 ADR。
- 不改渲染内容、路由、权限或运行时行为。

## Verification

- 构建失败读数：`build-renderer: shipped bundle 5420809 bytes exceeds the 5420000-byte budget (over by 809)`。
- 预算上调后执行 `pnpm run build`：通过，`build-renderer: wrote .../desktop-bundle.js (bundle 1893461 bytes, file 5422276 bytes)`。
- 预算上调后执行 `pnpm run gate`（quick）：63/63 项通过，objects 1276/1276，退出码 0。
