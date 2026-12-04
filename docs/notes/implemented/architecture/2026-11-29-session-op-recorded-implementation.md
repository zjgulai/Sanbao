---
title: ADR-0548 S1–S2 实施记录：session-op-recorded 与 persist 分流
doc_type: architecture
module: sage-shell
topic: session-op-recorded-implementation
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# ADR-0548 S1–S2 实施记录：session-op-recorded 与 persist 分流

- 决策：[ADR-0555](../../../adr/ADR-0555.md)（实施裁决）、[ADR-0548](../../../adr/ADR-0548.md)（分流决策）
- 根因：[Sanbao#1 根因 Note](2026-11-28-sanbao1-approval-persist-design-gap.md)
- 票据：[ADR-0548 执行票据](../../../plans/2026-11-29-session-op-recorded-tickets.md)

## Problem

`session.approval.answer` 只会在父 `session.send` 的 attempt 活跃时到达。persist 步对所有操作调用 `startAttempt`，域内核的单活跃 attempt 约束因此拒绝每一次审批应答，路由返回 `protected-effect-unavailable`。

接管时的暂停点代码（`61b5a1d4`）已有域事件与分流骨架，但有五处与 ADR-0548 不符：

- 投影写进 `decisions[]`，状态为 `approved`。
- `outcome` 被写死为 `recorded`，审批的 `allowed-once` / `rejected` 丢失。
- `parentAttemptId` 填的是本请求自己的 `evidence.attemptId`，不是父 attempt。
- requirement 声明门只对 send 生效，非 session 家族的操作被放行。
- `observedTurnEndEdge` 判定写反，既有用例 1 项失败。

另有一处 ADR-0548 没有覆盖：ADR-0317 阶段四在 dispatch 内同步闭合控制操作的 attempt，门禁钉着这段源码。

## Decision

见 [ADR-0555](../../../adr/ADR-0555.md) 的八条决策。落点：

- `src/domain/business-matter.ts`：扁平事件、`SESSION_OP_OUTCOMES`、`sessionOps[]` 投影、`recordSessionDecision`。
- `src/domain/business-matter-codec.ts`：三处准入按扁平载荷重写。
- `src/main/session-prompt-persistence.ts`：分流；声明门保留；身份绑定；`outcome` 与 `parentAttemptId` 派生；appendId 分家。
- `src/main/session-prompt-dispatch.ts`、`src/main/app-service-effects.ts`：删除控制操作的闭合与未知标记。
- `scripts/gates/sage-route-authority.mjs`：把阶段四的源码断言换成 ADR-0548 的断言，并加七条突变自测。

## Alternatives considered

见 ADR-0555「备选方案」。

## Consequences

- 父 attempt 活跃时，审批、pending、queue、schedule 操作可以落盘并派发。
- 控制操作在事项事件流里只留一条 `session-op-recorded`；dispatch 的成功、拒绝与未知都不再写 attempt 事件。
- 非 session 家族的操作仍被 requirement 声明门拒绝，等 S3。
- `BusinessMatterProjection` 新增必填字段 `sessionOps`；仓内唯一的手写投影（`product/view-state.ts` 的 fixture）已补空数组。

## Verification

Red 的基准有两个：暂停点源码（`61b5a1d4`），以及分流前的 persist 步（`1a3c6bb1`）。

- 域内核与 codec：`node scripts/test.mjs run test/business-matter.spec.ts test/business-matter-rehydration.spec.ts`
  - Red（暂停点的 `business-matter.ts` 与 codec）：20 项失败。
  - Green：2 个文件、74 项通过。
- persist 步：`node scripts/test.mjs run test/session-prompt-persistence.spec.ts`
  - Red（分流前的 persist）：3 项失败、11 项通过。
  - Green：14 项通过。暂停点遗留的 1 项失败（`readObservedTurnEndEdge` 返回 `undefined` 应拒绝）同时转绿。
- 路由级复现：`node scripts/test.mjs run test/session-prompt-dispatch-e2e.spec.ts -t "parent attempt active: true"`
  - Red（分流前的 persist）：`expected { state: 'refused', code: 'protected-effect-unavailable' } to deeply equal { state: 'recorded', receipt }`。
  - Green：该文件 4 项通过。
- 门禁自测：`node --test scripts/gates/sage-route-authority.test.mjs`：69/69 通过。
- `apps/sage-shell` 执行 `pnpm run typecheck`：通过。
- `apps/sage-shell` 执行 `pnpm run test`：381 个文件、4124 项通过，1 项跳过。
- `pnpm run gate`（quick）：65/65 项通过，objects 1284/1284，退出码 0。上一提交因根因 Note 未回引 ADR-0548 而失败的 `adr-note-links` 同时转绿。
- 实机验证（票据 S4-2）：已验证（2026-11-29，用户许可后执行）。
  - 启动：在 `12ddcba8` 上执行 `SAGE_DISPATCH_PROBE=1 SAGE_PREPARE_DEBUG=1 SAGE_TRIAL_MODE=1 node scripts/dev-debug.mjs --root /private/tmp/sage-e2e-root`；经 CDP 在 renderer 页面里调用 `/.sage/*` 路由。
  - 步骤：选中事项 → `POST /.sage/session/send`（请求提权读取工作区外文件）→ 回合执行中出现 1 条 pending 审批（`toolName: bash`，`reason: escalate sandbox to danger-full-access …`）→ `POST /.sage/session/approval-answer`，`outcome: allowed-once`。
  - 应答的响应：`{"state":"recorded","receipt":{"requestId":"b364a56d-95ec-44bf-b008-deb0dc13bf99","state":"accepted","outcome":"allowed-once",…}}`。修复前同一场景返回 `protected-effect-unavailable`。
  - 回合随后以 `completed` 结束，回复为被批准命令的输出 `SAGE-E2E-SENTINEL-PTY-1795875660`。
  - 事项事件流的最后三条：`attempt-started`（send）→ `session-op-recorded`（`op: session.approval.answer`）→ `attempt-succeeded`。
  - 验证后已停止该 dev 应用。
- `pnpm run gate:full`（票据 S4-3）：未运行。
