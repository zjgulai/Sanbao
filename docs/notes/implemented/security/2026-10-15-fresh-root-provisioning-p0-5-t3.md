---
title: P0-5-T3 Fresh-Root Provisioning 记录——organization-policy.json 供给模型与样例
doc_type: architecture
module: security
topic: organization-policy-provisioning
status: stable
created: 2026-10-15
updated: 2026-10-31
owner: self
source: human+ai
---

## Problem

[ADR-0188](../../../adr/ADR-0188.md) 确立 `$SAGE_ROOT/organization-policy.json` 为实例级权威，但未给出完整供给样例和操作序列。P0 内测需要真实 policy 文件才能跑通 draft/link/adopt/send 等受保护路径，且必须明确供给时序——先于首启预放会触发白屏（bundled profile 拒装）。

## Decision

ADR-0352 确立四项决定：

- D1：供给时序——新根首启落 pristine → 再写 `organization-policy.json` → 记录 sha256。
- D2：grant 样例是 `ACTION_AUTHORITY_TABLE` 的超集：59 条 grant 的 operation 在表内，roleRef / actionScope / effectClass / requiresDecision 维度逐项匹配；2 条表外 grant 不被当前表求值。**2026-10-16 修订**：原样例遗漏全部读取 grant（`effectClass: "local-read"` 0 条），已补 19 条；见 [ADR-0358](../../../adr/ADR-0358.md)。**2026-10-19 修订（RD-1）**：`session.resume` 与 `session.stop` 已随 [ADR-0370](../../../adr/ADR-0370.md) 由表外进入表内，表内 29→31、表外 10→8。**2026-10-31 修订（ADR-0428 D5）**：`session.clarification.answer`、`session.plan-mode.switch`、`session.side-chat.{create,send,read,return}`、`session.attachment.{upload,cancel}`、`session.correction.submit`、`session.edits.{save,resend,verify}` 共 12 条进入表内，表内 31→59、表外 8→2，样例总数 58→80。**2026-11-11 修订（G1 删除批）**：`matter.groups.*`、`action-item.*`、`project.*`、`draft.cancel`、`session.correction.submit` 共 13 条 operation 随 Figma 最终版删除，表内 70→57、样例 91→78。**2026-11-12 修订（附件 adopt 路由）**：`attachment.adopt` 随 composer 拖拽/粘贴上传进入表内，表内 57→58、样例 78→79。**2026-11-13 修订（A2-5 标为重要）**：`session.message-flags.{flag,unflag}` 随消息级重要标记进入表内，表内 58→60、样例 79→81。**2026-11-14 修订（T3 dsh-jobs 只读桥）**：`session.job.read` 随 `/.sage/session/job-read` 保留输出读进入读取 grant，样例 82→83、读取 grant 19→20。**2026-11-15 修订（T18 schedule 管理写）**：`schedule.create` 与 `schedule.delete` 随 [ADR-0489](../../../adr/ADR-0489.md) 进入表内并复用 `session.queue` scope，表内 61→63、样例 83→85。**2026-11-25 修订（ADR-0540）**：grant 漂移防护落地——非 trial 启动时对 `organization-policy.json` 执行一次 add-only reconcile，按当前二进制注册目录补齐缺失 grant；本供给模型其余部分（D1 时序、样例即真相、无撤销流）不变，reconcile 不做删除与改维度。见 [ADR-0540](../../../adr/ADR-0540.md) 与 [reconcile 记录](2026-11-25-organization-policy-grant-reconcile.md)。
- D3：测试边界——本 P0 的供给验证限于四入口（context/select、matter/link、draft.create、session/send）；缺 policy 时具名拒绝 + 零写；不覆盖 offline 时失效（offline=拒绝）或撤销流程（未实现）。
- D4：文档留痕——样例与 sha256 入 Note；来源/有效期/撤销/测试边界入 ADR。

## 关键约束（D1 来源）

policy **必须在首启之后**写入新根。首启前预放会导致 bundled profile 拒装 → 白屏。操作序列：
1. 新 `SAGE_ROOT` 首启，等待 pristine 落盘完成
2. 之后写入 `organization-policy.json`
3. 记录文件 sha256（`shasum -a 256 organization-policy.json`）

不是产品缺陷——是既有 profile materialization 的输入契约：root 已有 policy 会改变 provision 路径。

## Grant 样例全量（85 条）

以下是 policy 样例的 93 条 grant（2026-12-14 随 [ADR-0669](../../../adr/ADR-0669.md) 新增 `matter.intake.clip-archive`/`matter.intake.downloads-import` 两条写入 grant 与 `matter.intake.scan`/`matter.intake.prepare` 两条读取 grant），按 actionScope 分组：69 条非读取 grant（67 条在 `ACTION_AUTHORITY_TABLE` 内、2 条表外）+ 24 条读取 grant。`ACTION_AUTHORITY_TABLE` 含 69 条非读取 grant 中的 67 条 operation；另外 2 条是 `generic-action`、`session.clarification.withdraw`（`session.resume` 与 `session.stop` 已随 [ADR-0370](../../../adr/ADR-0370.md) 进入表内，其余 12 条会话内写操作随 [ADR-0428](../../../adr/ADR-0428.md) 进入表内）。这些表外 grant 是惰性的：`session-core-identity.ts` 在读取 policy 前对未注册 operation 返回 `unavailable`，因此不会求值表外 grant；见 [ADR-0352 D2](../../../adr/ADR-0352.md)。

### 1. matter.create（1 条）
- `create-matter`：external-write，不需 decision

### 2. session 家族（12 条）
- `session.send`：session.prompt，external-write，不需 decision
- `session.prepare`：session.prepare，local-write，不需 decision
- `session.approval.answer`：session.approval，external-write，**需 decision**
- `session.approval.withdraw`：session.approval，external-write，不需 decision
- `session.pending.edit`：session.pending，local-write，不需 decision
- `session.pending.remove`：session.pending，local-write，不需 decision
- `session.queue.edit`：session.queue，external-write，不需 decision
- `session.queue.remove`：session.queue，external-write，不需 decision
- `schedule.create`：session.queue（ADR-0489 复用），external-write，不需 decision
- `schedule.delete`：session.queue（ADR-0489 复用），external-write，不需 decision
- `session.stop`：session.stop，external-write，不需 decision
- `session.plan-mode.switch`：session.plan-mode，local-write，不需 decision

### 3. matter.admin（4 条）
- `matter.admin.{archive,restore,batch,rename}`：matter.admin，local-write，全不需 decision

### 4. draft 家族（6 条，L1-C + B2 + ADR-0475）
- `draft.{create,update,reconcile}`：draft.custody，local-write，全不需 decision
- `draft.prepare-confirm`：draft.confirm，local-write，不需 decision
- `draft.convert`：draft.convert，local-write，不需 decision（**D2b 分层**：convert 额外要求 `create-matter` grant）
- `draft.kickoff-plan`：draft.kickoff，**external-write**（目标文本出域给模型），不需 decision；与 convert 的 create-matter grant 是两笔独立授权

### 5. workspace.adopt（1 条）
- `workspace.adopt`：workspace.adopt，local-write，不需 decision

### 6. matter.link 家族（4 条）
- `matter.link.{add,remove}`：matter.link，local-write，全不需 decision
- `matter.link.default.{set,clear}`：matter.link，local-write，全不需 decision

### 7. attachment 家族（2 条）
- `session.attachment.upload`：attachment.upload，local-write，不需 decision
- `session.attachment.cancel`：attachment.cancel，local-write，不需 decision

### 8. session clarification（2 条）
- `session.clarification.answer`：session.clarification，local-write，不需 decision
- `session.clarification.withdraw`：session.clarification，external-write，不需 decision

### 9. session resume（1 条）
- `session.resume`：session.resume，local-write，不需 decision

### 10. session.side-chat 家族（4 条）
- `session.side-chat.{create,send,read,return}`：session.side-chat，local-write，全不需 decision

### 11. session.edits 家族（3 条）
- `session.edits.{save,resend,verify}`：session.edits，local-write，全不需 decision

### 12. 历史 shopify probe（1 条）
- `start-attempt`：shopify.orders.read，external-read，**需 decision**

### 13. actions prepare（1 条）
- `actions.prepare`：actions.prepare，local-write，不需 decision

### 14. generic action（1 条）
- `generic-action`：generic-action，external-write，不需 decision

### 15. session.message-flags 家族（2 条）
- `session.message-flags.{flag,unflag}`：session.message-flags，local-write，全不需 decision

## 供给样例（2026-10-15 内测用，sha256 待实际写入后记录）

```json
{
  "schemaVersion": "sage.organization-policy.v1",
  "organizationId": "org:sage-p0-internal-testing",
  "policy": {
    "identity": "urn:sage:issuer-identity:sha256:482be97ee2926f4c6eaee74c2b0f81d",
    "version": "2026-10-15-p0-internal-grant-full"
  },
  "validFrom": "2026-10-15T00:00:00.000Z",
  "expiresAt": "2026-12-31T23:59:59.999Z",
  "membership": {
    "mode": "instance-operator",
    "roleRefs": [
      "role:owner"
    ]
  },
  "grants": [
    {
      "roleRef": "role:owner",
      "operation": "create-matter",
      "actionScope": "matter.create",
      "effectClass": "external-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.send",
      "actionScope": "session.prompt",
      "effectClass": "external-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.prepare",
      "actionScope": "session.prepare",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.approval.answer",
      "actionScope": "session.approval",
      "effectClass": "external-write",
      "requiresDecision": true
    },
    {
      "roleRef": "role:owner",
      "operation": "session.approval.withdraw",
      "actionScope": "session.approval",
      "effectClass": "external-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.pending.edit",
      "actionScope": "session.pending",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.pending.remove",
      "actionScope": "session.pending",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.queue.edit",
      "actionScope": "session.queue",
      "effectClass": "external-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.queue.remove",
      "actionScope": "session.queue",
      "effectClass": "external-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.title.rename",
      "actionScope": "session.title",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "schedule.create",
      "actionScope": "session.queue",
      "effectClass": "external-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "schedule.delete",
      "actionScope": "session.queue",
      "effectClass": "external-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.stop",
      "actionScope": "session.stop",
      "effectClass": "external-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.plan-mode.switch",
      "actionScope": "session.plan-mode",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.admin.archive",
      "actionScope": "matter.admin",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.admin.restore",
      "actionScope": "matter.admin",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.admin.batch",
      "actionScope": "matter.admin",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.admin.rename",
      "actionScope": "matter.admin",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "draft.create",
      "actionScope": "draft.custody",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "draft.update",
      "actionScope": "draft.custody",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "draft.reconcile",
      "actionScope": "draft.custody",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "draft.prepare-confirm",
      "actionScope": "draft.confirm",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "draft.convert",
      "actionScope": "draft.convert",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "draft.kickoff-plan",
      "actionScope": "draft.kickoff",
      "effectClass": "external-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "workspace.adopt",
      "actionScope": "workspace.adopt",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.link.add",
      "actionScope": "matter.link",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.link.remove",
      "actionScope": "matter.link",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.link.default.set",
      "actionScope": "matter.link",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.link.default.clear",
      "actionScope": "matter.link",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.attachment.upload",
      "actionScope": "attachment.upload",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.attachment.cancel",
      "actionScope": "attachment.cancel",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.clarification.answer",
      "actionScope": "session.clarification",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.clarification.withdraw",
      "actionScope": "session.clarification",
      "effectClass": "external-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.resume",
      "actionScope": "session.resume",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "start-attempt",
      "actionScope": "shopify.orders.read",
      "effectClass": "external-read",
      "requiresDecision": true
    },
    {
      "roleRef": "role:owner",
      "operation": "actions.prepare",
      "actionScope": "actions.prepare",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "generic-action",
      "actionScope": "generic-action",
      "effectClass": "external-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.edits.verify",
      "actionScope": "session.edits",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.edits.resend",
      "actionScope": "session.edits",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.edits.save",
      "actionScope": "session.edits",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.message-flags.flag",
      "actionScope": "session.message-flags",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.message-flags.unflag",
      "actionScope": "session.message-flags",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.side-chat.return",
      "actionScope": "session.side-chat",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.side-chat.read",
      "actionScope": "session.side-chat",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.side-chat.send",
      "actionScope": "session.side-chat",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.side-chat.create",
      "actionScope": "session.side-chat",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "edit-drafts.update",
      "actionScope": "edit-drafts",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "external-link.open",
      "actionScope": "external-link",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "plan.prepare-step",
      "actionScope": "plan",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "plan.accept",
      "actionScope": "plan",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "plan.create",
      "actionScope": "plan",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "attachment.pick",
      "actionScope": "attachment.pick",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "attachment.adopt",
      "actionScope": "attachment.adopt",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "workspace.mutate",
      "actionScope": "workspace.mutate",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "edit-drafts.prepare-writeback",
      "actionScope": "edit-drafts",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "artifact.window.close",
      "actionScope": "artifact.window",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "artifact.window.open",
      "actionScope": "artifact.window",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "artifact.fullscreen",
      "actionScope": "artifact.preview",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "artifact.close",
      "actionScope": "artifact.preview",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.selections.clear",
      "actionScope": "session.selections",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.selections.select",
      "actionScope": "session.selections",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "feedback.verify",
      "actionScope": "feedback",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "feedback.submit",
      "actionScope": "feedback",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "preferences.save",
      "actionScope": "preferences",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "edit-drafts.writeback",
      "actionScope": "edit-drafts",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "excel-diff.confirm",
      "actionScope": "excel-diff",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "plan.execute-step",
      "actionScope": "plan",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.read",
      "actionScope": "matter.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "state.read",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "workspace.files.list-candidates",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "workspace.files.create-reference",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "workspace.files.use-reference",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.history.list",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.history.detail",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.history.sub-runs",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.anchors.read",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.anchors.locate",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.terminal.read",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.attempt.status",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.stream.follow",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.suggestions.generate",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "session.job.read",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "search.query",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "artifacts.observe",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "artifacts.open",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "artifacts.retry",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "edit-drafts.create",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "edit-drafts.diff",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "run-log.read",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.intake.clip-archive",
      "actionScope": "matter.intake",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.intake.downloads-import",
      "actionScope": "matter.intake",
      "effectClass": "local-write",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.intake.scan",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    },
    {
      "roleRef": "role:owner",
      "operation": "matter.intake.prepare",
      "actionScope": "projection.read",
      "effectClass": "local-read",
      "requiresDecision": false
    }
  ]
}
```

**读取授权（2026-10-16 补）**：上表末 19 条为读取 grant。缺了它们，供给后首用读取全部被拒。

- `matter.read` / `matter.read`：选择时读授权（`projection-read-policy.ts:25` 的 `SELECTION_READ`）。
- 其余 18 条：`PROJECTION_READ_OPERATIONS`（`projection-read-admission.ts:11-28`）全表，`actionScope` 统一为 `projection.read`（`projection-read-policy.ts:27` 的 `PROJECTION_ACTION_SCOPE`）。

`evaluateGrant`（`projection-read-policy.ts:126-128`）要求 `effectClass === 'local-read'` 且 `requiresDecision === false`。原样例 39 条中 `effectClass: "local-read"` 出现 **0 次**——整个读取维度缺席。

**sha256**（实际写入后更新）：待 P0-6 回合时记录。

## 测试边界（P0-5-T4，needs-real-machine）

本 P0 的 fresh-root 验证覆盖四个入口：
- `/.sage/context/select`（选择 Matter）
- `/.sage/matter/link`（添加 workspace link）
- `/.sage/draft/create`（创建草稿）
- `/.sage/session/send`（发送消息）

缺 policy 时：具名拒绝（`policy-provider-unavailable` 或 `policy-snapshot-invalid`）+ 零写（数据根无新文件）。
供给后：同一进程下一次请求即重新求值并通过（不需重启）。

**不覆盖**：offline 时策略失效（offline=全拒绝，待 WT-02D 另行设计）；撤销/过期流程（未实现）。

## Alternatives considered

取舍的完整理由见 [ADR-0352](../../../adr/ADR-0352.md)，此处只记结论：

- **预生成 policy 进 bundled profile**：否决。会在实例间共享同一 organizationId/digest，无法区分组织。
- **首启弹窗引导配置**：否决。P0 内测文档化手动配置即可，产品化表单待后续。
- **自动生成 policy**：否决。organizationId / 有效期 / identity 是治理属性，不应程序臆断。

## Consequences

- P0 内测可通过手动配置 `organization-policy.json` 跑通 draft/link/adopt/send 链路。
- 供给时序（首启落 pristine 后写）成为文档化约束，违反会白屏。
- 81 条 grant 样例可直接复制（仅需改 organizationId / validFrom / expiresAt）；其中 2 条表外 grant 不会被当前授权表求值（`session-core-identity.ts` 在 policy 读取前对未注册 operation 返回 `unavailable`），19 条读取 grant 由 `projection-read-policy.ts` 的 `evaluateGrant` 求值。
- 测试只覆盖四入口的 provider 接线，**不代表**对 60 条表内 operation 逐项验证。
- **已闭合（2026-10-16）**：四入口的 fresh-root 行为验证见 [ADR-0353](../../../adr/ADR-0353.md) 与 [ADR-0357](../../../adr/ADR-0357.md)；env-gate 已撤除，spec 进默认 suite。offline 策略与撤销流程仍留待 WT-02D。

## Remaining

- P0-5-T4 真机腿（needs-real-machine）待 Phase 4 回合执行。
- 实际 sha256 待写入后记录入本 Note。
- Offline 策略与撤销流程待后续票。
