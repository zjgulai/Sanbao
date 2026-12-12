# `workflow_ref` 自动化不得直调 personal-cloud：CB1 边界记录

- 日期：2026-12-12
- 票：`T-W5-02`（Wave 5 跨仓联调）
- 状态：边界已核验，本轮不接通
- 关联：ADR-0652 D6（自动化 E11–E15）、ADR-0175 / E2E-14（CB1）、`docs/adr/ADR-0442.md`（Zones 0–6）

## Problem

`automation-store.ts` 的 `workflow_ref` 定义（`playbookRef: null` + `workflow`）在 `run-now` 时只记录 `workflow-executor-not-wired`。本轮需要判断：后台定时或手动 `run-now` 能否安全复用 `desktop-store-client`，直接创建云端 Store 报价与运行？

## Decision

**不接通。** `workflow_ref` 的 `run-now` 继续记录 `skipped / workflow-executor-not-wired`；后台定时与手动执行都不直接调用 personal-cloud。

理由是一手证据：

1. `apps/sage-shell/src/main/domain/automation-store.ts:374-381`：`workflow_ref` 分支当前明确写入 `workflow-executor-not-wired`；`execute` 只接受 `playbookRef`，没有工作流输入或 Store 运行编排。
2. `apps/sage-shell/src/main/main-domain-wiring.ts:332-337`：LaunchAgent 唤醒直接执行 `automationWrite({ operation: 'run-now' })`，没有 renderer 请求，也没有 `dsh-app://` frame。
3. `apps/sage-shell/src/main/shell/caller-gate.ts:1-8` 与 `apps/sage-shell/src/main/appservice-binding.ts:16-41`：CB1 需要已验证的 `dsh-app://` 主帧、origin 与一次性 nonce；后台进程无法提供。
4. `apps/sage-shell/src/appservice/route-authority-matrix.json:10`、`:34`：`CB1` 是帧证明绑定；`/.sage/cloud-commerce` 的分类是 `personal-cloud`，绑定 `CB1`。
5. `apps/sage-shell/src/main/commerce/cloud-commerce-session-service.ts:30-60`：personal-cloud 读取还要求 `vault.sessionLease()`、`identitySessions.ensureFresh()`、root admission 与前后 lease 同一性；后台任务没有这条交互式会话链。
6. 因此，从主进程直接 `createDesktopStoreClient` 会绕过第 4 条的 route authority matrix 与第 5 条的 session 边界；这不是复用，而是新增一条未登记的 authority 路径。

## Alternatives considered

1. **后台直接调用 `desktop-store-client`**：拒绝。绕过 CB1 与 `personal-cloud` 路由矩阵，违反 ADR-0652 D7 与 `docs/architecture.md` 的权限红线。
2. **让调度器调用 `/.sage/cloud-commerce`**：拒绝。CB1 会在 `caller-gate` / `appservice-binding` 拒绝无帧请求；为它放宽 CB1 就是削弱安全门禁。
3. **只允许手动 `run-now` 走一次性的交互式桥**：本轮不实现。需要把 CB1 证明从 renderer 传入 domain engine，并扩展 route authority matrix；这是独立架构决策，超出 Wave 5 发布收口。
4. **在 `automation-store` 内伪造一个本地 token/account**：拒绝。会制造第二份凭证与会话事实家。

## Consequences

- `workflow_ref` 自动化在 CB1 桥接落地前保持诚实跳过：运行台账有记录，不扣费，不产生云端运行。
- `automation-workflow-store.spec.ts` 新增回归：即使注入了 Playbook 执行器，`workflow_ref` 仍必须返回 `workflow-executor-not-wired`。
- 后续若要做后台 Store 自动化，必须先有独立的授权路径（明确的非交互凭证、route matrix 条目、审计与撤销），不得以“复用客户端”为名绕过 CB1。
