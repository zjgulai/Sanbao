---
title: ADR-0548 执行票据 · session-op-recorded persist 分流
doc_type: plan
module: sage-shell
topic: session-op-recorded-tickets
status: draft
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# ADR-0548 执行票据

上游：[ADR-0548 草稿](../adr/ADR-0548.md)、[根因 Note](../notes/implemented/architecture/2026-11-28-sanbao1-approval-persist-design-gap.md)。
执行纪律：S1 与 S2 触及单 writer 锁点文件，串行执行，一次一个 writer；S3/S4 可并行。每票独立 Red/Green，红灯须按 mtime 归因后再修。

## 执行状态（2026-11-29）

实施裁决与验证读数的唯一记录是 [ADR-0555](../adr/ADR-0555.md) 及其[实施记录](../notes/implemented/architecture/2026-11-29-session-op-recorded-implementation.md)。下方票面保留原文；与 ADR-0555 不一致处以 ADR-0555 为准。

| 票 | 状态 | 说明 |
| --- | --- | --- |
| S1 | 已完成 | 域函数名为 `recordSessionDecision`；载荷为扁平形状，身份字段是 `requestId`（票面写 `decisionId`）；投影进 `sessionOps[]`。 |
| S2 | 已完成 | requirement 声明门对所有操作保留（票面 S2-2 写「包进 `if (createsAttempt)`」，与 ADR-0548 D6 冲突）；另删除 dispatch 内的控制操作同步闭合（票面未列）。 |
| S3 | 关闭，不执行 | 用户已签认。执行前逐项核实：票面点名的操作不经 persist 步，扩充快照不解锁任何操作。见 [ADR-0559](../adr/ADR-0559.md)。 |
| S4 | 已完成 | S4-1 词表 pin 已为 14 型。S4-2 实机验证已通过（读数见实施记录）。S4-3 `gate:full` 于 2026-11-30 在 `51c1a9f2e` 运行：67/67，objects 1303/1303，退出码 0。S4-4 根因 Note 已移入 `implemented/`；第二表现由 [ADR-0576](../adr/ADR-0576.md) 处置。 |

## S1 · 域内核事件 + codec + projector（一票，fits-one-run）

- 触及文件（均为 domain 单 writer 锁点，S1 期间独占）：
  - `apps/sage-shell/src/domain/business-matter.ts`
  - `apps/sage-shell/src/domain/business-matter-codec.ts`
- 任务：
  1. business-matter.ts：`SessionDecisionRecordedEvent` interface（插 `DecisionRecordedEvent` 后，~:230）+ 加入 `BusinessMatterEvent` union（:315-328）+ `RecordSessionDecisionInput` interface（插 `RecordDecisionInput` 后，~:397）+ projector switch 新 case（:861 后，纯追加投影）+ 导出函数 `recordSessionDecision`（插 `recordDecision` 后，:1222 后，守卫按 ADR-0548 D3 子集）。
  2. business-matter-codec.ts：`EVENT_TYPES` 加 `'session-op-recorded'`（74-88）；`assertEventRuntimeShape` 第一个 switch 加 case（561-602，required 信封 + op/requestId/outcome/revisionId，optional parentAttemptId/actor）；第二个 switch 加 case（609-665，仿 `assertDecision` 写 `assertSessionDecision`）；`replayEvent` switch 加 case（974-1087，调 `recordSessionDecision`）。
  3. 测试（同票交付）：`test/business-matter.spec.ts`、`test/business-matter-rehydration.spec.ts` 各加 round-trip + 字节全等（equalEvents + non-canonical-payload 双检）+ projector 零状态断言（stage/activeAttemptId/pendingClarification 不变）用例。
- Red/Green：先写 S1-3 用例跑 Red（unsupported-event-type / 函数不存在），实现后全绿。
- 任务数：3（域 + codec + 测试）。

## S2 · persist 分流（一票，依赖 S1 合入）

- 触及文件：`apps/sage-shell/src/main/session-prompt-persistence.ts`（persist port，非域锁点，但与 S1 串行）。
- 任务：
  1. 在 authority-entry 检查后、requirement 声明前插 `createsAttempt = intent.operation === 'session.send'`。
  2. requirement 声明块（:128-134）与 observedTurnEndEdge（:177-178）包进 `if (createsAttempt)`。
  3. startAttempt 块（:194-243）换 `createsAttempt ? startAttempt(...) : recordSessionDecision(...)`，字段映射按 ADR-0548 D2（eventId=`session-op:${evidence.attemptId}`、decisionId=evidence.evaluationId、operation/actionScope 取 intent/table、outcome 由 intent.operation 派生、actor=role:owner、reason=evidence.reason、parentAttemptId 按 approval 类填充）。
  4. 决定分支 appendId 前缀换 `session-op:`；encode/appendAttempt/结果映射三段不动。
  5. 测试：`test/session-prompt-persistence.spec.ts` 加对照用例——「active attempt 存在时 approval.answer / pending.edit / queue.edit 走 decision 分支成功」「session.send 仍被 active-attempt 拒」「决定分支跳过 observedTurnEndEdge」「appendId 前缀分家」。
- Red/Green：S1 合入后 persist 旧实现下对照用例 Red（approval 仍走 startAttempt），S2 落地后全绿。
- 任务数：2（分流实现 + 对照用例）。

## S3 · 第二段射程治理票（独立，不阻塞 S1/S2）

- 触及文件：publication requirement 快照（`apps/sage-shell/publications/`，封印流程治理数据变更）+ 射程内 op 的 dispatch 面核对。
- 任务：为 preferences/feedback/artifact/plan/edits/attachments/selections 等非 session 家族 op 扩 requirement 快照 actionScope 声明，按 publication 封印流程另行走票签认；扩后这些 op 经 S2 分流自动恢复，无需再改 persist 代码。
- 前置：用户签认 S3 票面（governance 数据变更不经 ADR-0548 默认授权）。
- 任务数：1。

## S4 · 验收与回归汇总（一票，依赖 S1+S2）

- 任务：
  1. pin 更新：ADR-0293 D5 事件类型完备性 pin 12→14 型计数（gate fixture）。
  2. 实机 Red/Green：SAGE_DISPATCH_PROBE=1 复跑 note 实证链——approval-answer 在 pending 期间从 `active-attempt` 拒绝变为 `allowed`；slash-command 泄漏 attempt 后 pending/queue 持久化恢复。
  3. `pnpm run gate`（提交前）+ `pnpm run gate:full`（推送前），退出码即契约。
  4. Note 转 implemented + ADR-0548 转 accepted 登记。
- 任务数：4。

## 锁点标注

- S1：`business-matter.ts`、`business-matter-codec.ts` 为单 writer 锁点——S1 独占期间其它会话不得写入 domain。
- S2：persist port 非域锁点，但与 S1 有编译依赖，串行。
- S3：publication 治理面，独立封印流程，不进 S1/S2 writer 射程。
- S4：只读验证 + gate，无锁点。
```

未核实项：OPS JSON 在 `edit-drafts.update` 处被截断，`scopeRecommendation` 原文不可见——D6/S3 射程裁决按 note 2026-11-28 追加段（全集修复）+ DOMAIN.r1InsertionPoints 的治理约束拼合，签认前请对照 note 原文确认。行号均引自我方事实集与 note，未逐行回读源码复核。
