---
title: BR-72 实现切片：根资格与访问代次核心
doc_type: architecture
module: security
topic: root-eligibility-gate
status: implemented
created: 2026-12-03
updated: 2026-12-03
owner: self
source: human+ai
---

# BR-72 实现切片：根资格与访问代次核心

- 对应决策：[ADR-0543](../../../adr/ADR-0543.md)
- 票据：[根归属票据](../../../plans/2026-11-26-sage-root-ownership-tickets.md) BR-72
- 授权：用户 2026-12-03 授权 BR-67–78 实施

## Problem

BR-72 要求每个业务入口在原有 policy 之外核对根资格与访问代次；代次提升后旧投影、SSE 与缓存必须失效，且拒绝要具名，不能回旧数据。此前没有可复用的纯判定原语。

## Decision

新增 `apps/sage-shell/src/base/root-eligibility.ts`（零依赖纯状态）：

1. `activate(rootRef)` 激活根并递增 `generation`；同一根重复激活同样递增。
2. `invalidate()` 使当前根不再可用（登出、身份失效、切换）。
3. `admit(observed?)`：无活动根 → `root-not-eligible`；`observed` 不等于当前代次 → `root-generation-stale`；否则返回 `admitted` 与当前快照。
4. 模块不做 I/O，也不缓存投影；调用方持有代次并在失效后丢弃旧结果。

## Alternatives considered

- **在每个路由内联判断**：否决。分散判断会产生不一致答案，且每个入口都要复制失效逻辑（P-07）。
- **把门面与代次合并进 `device-auth-facade`**：否决。设备认证与根资格是两件事；合并后 BR-71 的单一结束路径会承担它不拥有的语义。
- **允许调用方省略 `observed`**：允许。启动期入口尚无快照；此时只核对根资格，代次核对由持有快照的读路径负责。

## Consequences

- 正面：资格/代次判定有单一实现与正反例（未激活、失效后代次陈旧、重复激活递增）。
- 代价：路由与投影接线未做；`appservice` 各入口、SSE 与缓存失效仍待接入。
- 未覆盖：`appservice` 接线、路由矩阵同步、反向用例、组合 E2E；票保持 blocked。
- 验证：`root-eligibility` 4/4；类型检查与全量门禁待随批复验。
