---
title: slash 命令 attempt 闭合与 context 通知首发放行（Sanbao#1 第二表现）
doc_type: note
lifecycle: implemented
class: architecture
status: stable
created: 2026-11-30
owner: self
source: human+ai
---

# slash 命令 attempt 闭合与 context 通知首发放行（Sanbao#1 第二表现）

## Problem

`/permission <preset>` 经输入框发送时，`session.send` 先开 attempt，再走 `commands/execute`。命令不产生模型回合，attempt 永远停在 running。ADR-0555 之后，它不再阻塞控制操作，但仍阻塞下一次 `session.send`，直到重启后的孤儿裁决。同一次切换还入队一条 context 位通知，`isIdleFirstSend` 因队列非空继续拒绝发送。Host 的 `commands/execute` 应答没有回传 `commandId`，main 无法把 `command/done` 与 attempt 配对。

## Decision

按 [ADR-0576](../../../adr/ADR-0576.md)，采用用户选择的方案 b：

1. slash 命令发送继续开 attempt。
2. Host `commands/execute` 回传精确的 `commandId`；会话通道按派生请求 id 在进程内保存它。
3. 新增只读 Host 端点 `session/durable-command`，证明存储中某个 `seq` 处存在同一 `commandId` 的 `command/done`。
4. 新增 `main/session/session-command-close.ts`：页面与存储两次核对后，按 `kind` 写 `attempt-succeeded` 或 runtime 来源的 `attempt-failed`。
5. send reconcile 在回合执行检查之后调用该闭合器。
6. `isIdleFirstSend` 不再把 `context` 占位当作阻塞。

## Alternatives considered

- slash 命令不开 attempt：用户未选；权限变更会离开审计链。
- 用 `commands/execute` 应答直接闭合：`command/done` 可能尚未落盘，违背 ADR-0347 的持久化证明规则。
- 按「最新的 command/done」配对：无法排除其他入口执行的命令。
- 把 `commandId` 写进领域事件：需要扩事件词表与 codec；本次不需要。

## Consequences

- slash 命令之后的下一次发送，在 reconcile 中先闭合该 attempt，再走正常准入。
- `command/done` 未落盘时 attempt 保持打开，本次发送得到 `active-attempt` 拒绝；落盘后的下一次发送通过。
- 重启丢失配对后，既有 `orphan-process-restart` 裁决把它记为失败。
- Host 桥白名单增加 `session/durable-command`（只读）。

验证证据：

- Red：新增用例在实现前失败。`host-bridge-endpoints.spec.ts` 4 项、`session-channel.spec.ts` 1 项失败；`session-command-close.spec.ts` 在模块缺失时无法导入，加入模块后 reconcile 与 context 通知 2 项仍失败。
- Green：`session-command-close`、`host-bridge-endpoints`、`session-channel`、`session-send-reconcile`、`app-service-wiring`、`session-turn-close`、`paper-tiger-census` 7 个文件 295 项通过；涉及首发判定、dispatch 与 persistence 的 6 个文件 201 项通过。
- `pnpm exec tsc --noEmit`：退出码 0。
- `sage-route-authority` 自测 69/69；`sage-architecture-rules` 自测 25/25。
- `pnpm run gate`：66/66，objects 1303/1303，退出码 0。
- 真机复验：未运行。
