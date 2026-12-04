# Sanbao#1：session approval-answer 恒 `protected-effect-unavailable` —— 根因与修复选项

- 状态：根因已证实（SAGE_DISPATCH_PROBE 实证）；修复方案已裁决为 R1，见 [ADR-0548](../../../adr/ADR-0548.md)；第一段（S1–S2）的实施见 [ADR-0555](../../../adr/ADR-0555.md) 与[实施记录](../../implemented/architecture/2026-11-29-session-op-recorded-implementation.md)；第二段（S3）经核实不执行，「爆炸半径」一节里的 `preferences.save`、`feedback.*`、`artifact.*`、`plan.*` 不受影响，见 [ADR-0559](../../../adr/ADR-0559.md)
- 第二表现（slash 命令 attempt 不闭合、context 通知阻塞首发）的处置见 [ADR-0576](../../../adr/ADR-0576.md)。
- 上游缺陷票：https://github.com/zjgulai/Sanbao/issues/1
- 发现日期：2026-11-28（组合应用 E2E，SAGE_ROOT=/private/tmp/sage-e2e-root，trial 身份）

## Problem

`/.sage/session/approval-answer` 与 `/.sage/session/approval-withdraw` 在审批 pending 期间恒返回 `protected-effect-unavailable`，审批瀑布整体不可用（API 与 UI 同路由）。自 2026-10-03 链路接线（172306ae）起从未真正可用。

### 实证链（SAGE_DISPATCH_PROBE=1）

1. `session.send` → persist 写 `attempt-started:attempt:sage.409aca20`（scope `session.prompt`）→ turn 运行 → bash 提权 → 审批 `d3258d31` pending，父 attempt 保持 active。
2. `session.approval.answer` → caller→context→candidate→identity→target→compat→registry→preflight 全过 → persist → 域内核 `startAttempt` 拒绝：

   `PERSISTENCE-PROBE {"branch":"domain-refusal","code":"active-attempt","error":"Attempt attempt:sage.409aca20-… must end before another attempt starts."}`

3. `session.approval.withdraw` 同路径同败。
4. 对照：无 pending 审批时同请求体返回 dispatch 级具名拒绝 `approval-not-pending`（链路本身健康）。

### 根因

`createSessionPromptPersistencePort`（`src/main/session-prompt-persistence.ts`）对所有 session-core 操作无条件调用域内核 `startAttempt`（business-matter.ts:1255），后者以 `activeAttemptId` 单例串行化全部保护效应。审批应答是「对在途 attempt 的决定」而非「新 attempt」；审批 pending ⟺ 父 attempt 必然 active → 结构性 100% 冲突。

### 爆炸半径

同一 persist 被全部 session-core 操作共享：`session.pending.*`、`session.queue.*`、`preferences.save`、`feedback.*`、`artifact.*`、`plan.*` 等——active attempt 期间一切保护效应均失败（队列 mid-turn 管理同样中招，待逐项实证）。

### 次生发现

- 审批 ops 的 persist 会写 `actionScopes:["session.approval"]` 的 attempt-started（matter store 实证 `attempt:sage.c73c9448`）——伪 attempt 审计标记。
- revision actionPolicies 将 `session.approval` 声明为 `requiresDecision:false`，与 ACTION_AUTHORITY_TABLE 的 answer=`requiresDecision:true` 不一致（独立问题）。

## Decision（待裁决）

persist 需按操作分流：attempt 创建类保留 `startAttempt`；决定/控制类改走不铸 attempt 的持久化。候选：

- **R1（推荐）**：新增域事件（如 `session-decision-recorded`）——决定/控制类 ops 追加该事件＋兼容证据，不铸 attempt。保留全准入链与证据封印，matter 流审计语义正确。代价：domain kernel＋codec＋projector＋persist＋测试，ADR 级改动。
- **R2**：persist 对非 attempt ops 写 attempt-started＋立即闭合（同事务）。改动最小但向 attempt 流写入语义虚假的出生即闭合记录。
- **R3**：审批 ops 降级为 precheck 准入（同 session.stop/resume）。丢失 target/compat/registry/persist 与 ADR-0288 证据封印，不建议。
- **R4**：域内核放宽 activeAttemptId 为按 scope 并发。动核心不变量，风险最大。

待裁决：选定方案＋是否覆盖全部非 attempt ops（pending/queue/preferences/feedback/artifact/plan）还是仅 approval 两 op 先修。

## Alternatives considered

见 Decision 各候选。

## Consequences

- 修复前：组合应用内审批流不可用；BR-56 MCP 逐次审批腿被本缺陷外部阻塞。
- 修复后：审批瀑布恢复；同类 ops（队列/pending 编辑）若一并修复，mid-turn 管理面恢复。

## 2026-11-28 追加：第二表现（slash-command 路径）

同一域机制的第二触发面，确定性复现两次（attempt `sage.cf86a207`、`sage.497191f9`）：

- `/permission <preset>` 经 composer→`session/send` 提交被 dsh 解析为 slash command，命令执行成功（`sessionChannel.lastCommand`＝preset success、durable `permission/preset`/`sandbox/mode`/`approval/policy` 事件）但**不产生模型 turn**，attempt 永远停在 `awaiting-evidence`。
- 其后所有 protected-effect 持久化追加被域层 `active-attempt` 拒 → `protected-effect-unavailable`（stage=persistence，PERSISTENCE-PROBE 分支 `send-not-idle`/`queue`）。
- 每次 preset 切换还入队一条 context 位 queue notice（「approval policy changed」），`occurrences.length=1` 使 `isIdleFirstSend` 拒 send。
- `session/stop`＋`session/resume` 均不清；**应用重启后 reconcile 将孤儿 attempt 标 `failed`、queue 排空、preset 保持**。
- 证据：`docs/evidence/2026-11-28-br55-danger-full-access-escape.json` 的 `sanbao1SecondManifestation` 段。

含义：R1 修复若只覆盖 approval ops，slash-command attempt 泄漏仍在；**非 attempt ops 全集修复（pending/queue/preferences/feedback/artifact/plan＋command 类）是更稳的射程**，与 Decision 末「待裁决：覆盖范围」直接相关。
