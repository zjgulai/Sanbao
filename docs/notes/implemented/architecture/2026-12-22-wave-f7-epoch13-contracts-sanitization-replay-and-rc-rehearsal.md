---
title: Wave F7 Epoch 1.3 真接线与 RC 预演实施记录
doc_type: note
module: sage-shell
topic: epoch13-sanitization-replay-and-rc-rehearsal
status: implemented
created: 2026-12-22
updated: 2026-12-22
owner: Sage
source: docs/adr/ADR-0704.md
---

# Wave F7 Epoch 1.3 真接线与 RC 预演

## Problem

恢复补丁只证明若干模块存在。主进程仍可能使用旧核算 DTO、未经净化的文本出口或不完整的事项生命周期。Epoch `1.3` 的实际封版包含 36 项契约，早期工单的 26 项计数已经过期。

## Decision

采用 [ADR-0704](../../../adr/ADR-0704.md)。

- `contracts-pin.json` 锁定 soul commit `4c22a6a02e5e039a377bec34492d45c6e9a6ff1a`，并记录 36 项 SHA-256。
- `exact-commerce-math.ts` 与 `deterministic-calculators.ts` 由主进程 MCP 工具和核算服务调用。旧 DTO 通过显式 FX 适配层进入同一十进制定点实现。
- `main/domain/seller-output-guard.ts` 提供共享文本规则与流式状态机。`createSellerTurnSanitizer` 分别管理正文和逐块 reasoning 状态，避免跨块替换丢失。
- `matter-lifecycle-events.ts` 统一生命周期写入。事项服务与 Excel 写回、回滚（`files/excel-diff-lifecycle.ts`）使用该端口，SQLite 回放使用持久化事实。
- `preview-window.ts` 只调整首次默认尺寸。工作区钳制不覆盖已保存的用户窗口。
- `wave-f7-epoch13-sanitization-replay-and-window.spec.ts` 覆盖定点算术、真实 HTTP 文本净化、真 SQLite 回放、窗口钳制和打包输入清单。

## Alternatives considered

- 仅保留独立模块测试：没有主链证据，拒绝。
- 用文本快照代替 SQLite 回放：不能验证审计因果链，拒绝。
- 用多个正则散落处理流式输出：跨 chunk 与 reasoning 边界不可靠，拒绝。
- 在本波升迁版本或上传公证：违反 RC 冻结边界，拒绝。

## Consequences

- 运行时与契约消费测试共同承担回归责任。
- 既有 `0.2.11` 产品版本、`unapproved` 商标状态、账户规格与 `apps/sage-shell/DESIGN.md` 不属于本波改动。
- 打包预演与完整门禁必须分别给出真实退出码。任何未执行项目保持“未运行”。
- 本记录不证明 Apple 公证、自动更新或公开发布完成。
