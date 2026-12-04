---
title: BR-74/75 实现切片：Host 停止三态与四分支停止协调者
doc_type: architecture
module: security
topic: host-stop-and-coordinator
status: implemented
created: 2026-12-03
updated: 2026-12-03
owner: self
source: human+ai
---

# BR-74/75 实现切片：Host 停止三态与四分支停止协调者

- 对应决策：[ADR-0543](../../../adr/ADR-0543.md)
- 票据：[根归属票据](../../../plans/2026-11-26-sage-root-ownership-tickets.md) BR-74、BR-75
- 授权：用户 2026-12-03 授权 BR-67–78 实施

## Problem

根锁只在「Host、受管理子任务、后台源全部停止」后可释放。此前没有把 Host 退出事实翻译成三态的实现，也没有把正常退出、登出、身份失效、启动失败四个分支收敛到同一停止路径的协调者。信号终止或超时可能被读成「已停止」，从而错误释放根锁。

## Decision

1. 新增 `apps/sage-shell/src/main/shell/host-stop.ts`：
   - `classifyHostStop` 只在「已退出、无信号、退出码 0」时答 `stopped`；信号/非零退出答 `failed`；超时或未退出答 `unknown`。
   - `decideLockRelease` 仅在全部三态为 `stopped` 时答 `release`。
2. 新增 `apps/sage-shell/src/main/shell/root-stop-coordinator.ts`：
   - `stop(branch)` 接受 `quit | logout | identity-lost | boot-failure` 四分支，调用一次 `drain()`（BR-73 聚合 + Host 三态）。
   - 仅当 drain `drained` 且 Host `stopped` 才调用 `releaseLock()`；否则返回 `lock-kept` 并列出每个失败。
   - 第二次调用返回首次结果：后到的分支不能把先前的失败改写成干净关闭（P-29）。

## Alternatives considered

- **把退出码非零当成「已停止」**：否决。失败退出说明停止过程异常，锁必须保留。
- **每个分支各写一套 stop 逻辑**：否决。四份会漂移；BR-59 任务⑤要求同一合同。
- **允许重试覆盖首次结果**：否决。重复终态会让守恒式自骗（P-29）。

## Consequences

- 正面：停止结果三态与锁释放决策有单一实现；四分支同路；重复调用幂等。
- 代价：尚未接入 `main/index.ts` 的真实退出分支、真实 owner 顺序与 Host 进程事实。
- 未覆盖：真实退出/登出/启动失败接线（下一批）、崩溃注入与跨进程验收、`gate:full`（本批只跑快速门禁）。
- 验证：`host-stop` 6/6（含四分支与二次调用）。

## 追加：退出路径接线（2026-12-03，用户授权后）

- `shell/quit-drain.ts` 抽出组合逻辑（`createQuitDrain`），`main/index.ts` 三条 quit 路径统一调用 `stop('quit')`：先排空 inbox 轮询、领域自动化、移动审批桥，再在 5 秒预算内停止 Host。
- Host 停止只有「正常 resolve」算 `stopped`；reject 记 `failed`，超预算记 `unknown`。任一非 `stopped` 时结果为 `lock-kept`，不声明干净关闭。
- `releaseLock` 目前为空操作：启动期取锁属 BR-78 boot 接线切片，尚未接入。
- 未覆盖：logout/identity-lost/boot-failure 三分支接线、真实崩溃注入、组合 E2E。
- 定向 `test/quit-drain.spec.ts` `2/2`：干净退出释放；Host 拒绝或超预算保持锁定。
- logout / identity-lost 未接：当前没有「登出后重新取锁、重新打开业务根」的路径；此时 drain 会让已登出会话无法再次登录。该分支随 BR-78 的启动/重开生命周期一起实现。

## 追加：会话结束端口（2026-12-03，用户授权后）

- `SageAppServiceOptions.onSessionEnded` 是登出/身份失效的唯一出口；登出路由在 `signOut()` 后调用。
- `main/index.ts` 用它驱动 `device-auth-facade.endSession`；身份刷新失败走同一入口。
- 仍未接：logout/identity-lost 的 drain 与登出后重开根。原因不变——没有重开生命周期时 drain 会让会话无法恢复。
- 定向 `bootstrap-routes` `11/11`（新增登出路由经单一端口一例）。

## 追加：重新登录后恢复业务可用性（2026-12-03，用户授权后）

`DeviceAuthFacade` 新增 `beginSession()`，清空登出/身份失效的结束闩锁。`SageAppServiceOptions.onSessionStarted` 在登录成功（`adapter.startLogin` 返回 `ok`）后调用，`main/index.ts` 用它驱动 `deviceAuth.beginSession()`。

- 语义：根仍处于激活态时，重新登录恢复业务可用性；不重新取锁、不重开 Host。真正 drain 后重开仍需独立生命周期。
- 定向：`device-auth-facade` 4/4、`bootstrap-routes` 12/12；`tsc` 通过。
- 未覆盖：登出后 drain/释放锁、重启后重新取锁、签名 App。


## 追加：会话闸门的消费接线（2026-12-03，用户授权后）

此前 `DeviceAuthFacade.businessGate()` 只有状态、没有消费者：登出或身份失效后业务路由仍可达。本切片把闸门接进唯一请求入口：

- `ServiceDeps.businessAvailability?`（`src/appservice/contracts.ts`）：可选判定，缺省不设闸。
- `handleSageServiceRequest`（`src/appservice/route-skeleton.ts`）在 caller 绑定之后、路由分派之前判定；不可用时返回 `503 { code, stage: 'admission', retryable: false }`。
- 豁免集合固定五条：`/.sage/state`、`/.sage/bootstrap`、`/.sage/device-preferences`、`/.sage/login`、`/.sage/logout`。没有这五条，登出后无法重新登录。
- `src/main/index.ts` 传入 `businessAvailability: () => deviceAuth.businessGate()` 的映射：`available` → 放行；`unavailable` → 原样带 `root-not-activated` 拒绝码。

证据：`bootstrap-routes` 13/13（新增用例覆盖登出后业务路由 503、`/.sage/state` 与 `/.sage/login` 仍 200/202）；`tsc` 通过；`main/index.ts` 1678 行（守卫 < 1680）。仍未做：登出后 drain 与重开业务根、`root-eligibility` 的根代次接入、签名 App。
