---
title: BR-71 实现切片：设备认证门面与业务可用性分离
doc_type: architecture
module: security
topic: device-auth-facade
status: implemented
created: 2026-12-03
updated: 2026-12-03
owner: self
source: human+ai
---

# BR-71 实现切片：设备认证门面与业务可用性分离

- 对应决策：[ADR-0543](../../../adr/ADR-0543.md)
- 票据：[根归属票据](../../../plans/2026-11-26-sage-root-ownership-tickets.md) BR-71
- 授权：用户 2026-12-03 授权 BR-67–78 实施

## Problem

登录门面、根激活与业务可用性没有单一判定：路由无法用一个问题判断「当前能不能做业务」。登出与身份失效若各自实现，可能一条路撤销、另一条漏撤销。

## Decision

新增 `apps/sage-shell/src/main/authority/device-auth-facade.ts`：

1. 设备级状态（是否已登录）只来自注入的 `isSignedIn`，不读取业务根。
2. 业务可用性由 `businessGate()` 单点回答：根未激活或会话已结束 → `{ state: 'unavailable', code: 'root-not-activated' }`，否则 `available`。
3. `endSession('sign-out' | 'identity-lost')` 是唯一结束路径，两种理由都撤销业务可用性并记录最后理由。
4. 本模块不打开根、不写盘、不做 drain；根激活与 drain 归 BR-69/73–75。

## Alternatives considered

- **在登录成功时直接打开业务根**：否决。登录是设备级事实，根激活需要独占与 owner 记录（BR-69/70/78），两者不能合并。
- **登出与身份失效各自实现撤销**：否决。两条路径会漂移；P-07 的形态。
- **让路由直接判断 `signedIn`**：否决。业务可用性还取决于根激活与会话终止；分散判断会产生不一致答案。

## Consequences

- 正面：业务可用性有单一具名答案与单一结束路径；可用合成端口单测，不依赖 Electron。
- 代价：门面尚未接入任何路由；`main/index.ts` 的装配归 BR-72（每个业务入口追加 root 资格判定）。
- 未覆盖：真实登录/登出链路、路由级反向用例、drain 协作；票保持 blocked。
- 验证：`device-auth-facade` 3/3；`tsc --noEmit` 待随批复验；全量门禁待复跑。
