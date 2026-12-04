---
title: BR-73 实现切片：后台源可等待排空
doc_type: architecture
module: security
topic: root-drain
status: implemented
created: 2026-12-03
updated: 2026-12-03
owner: self
source: human+ai
---

# BR-73 实现切片：后台源可等待排空

- 对应决策：[ADR-0543](../../../adr/ADR-0543.md)
- 票据：[根归属票据](../../../plans/2026-11-26-sage-root-ownership-tickets.md) BR-73
- 授权：用户 2026-12-03 授权 BR-67–78 实施

## Problem

后台源只有 `stop()` 动词，没有可等待结果。调用方无法区分「已停止」「失败」「未知」，于是「停止后释放根锁」可能建立在从未发生的停止上（P-04 / P-17）。

## Decision

新增 `apps/sage-shell/src/main/shell/root-drain.ts`：

1. 每个 owner 必须以 `Promise<OwnerStop>` 回答 `stopped` 或 `failed|unknown`（带具名 reason）。
2. `drainRoot` 按调用方给定顺序逐个等待；任一非 `stopped` 即聚合为 `{ state: 'locked', failures }`，不释放根锁。
3. 每个 owner 有独立预算；超时答 `unknown`，绝不答 `stopped`。
4. 模块不排序、不猜先后——「先停派发源、再取消在途」由调用方在 owner 顺序里表达。

## Alternatives considered

- **接受同步 `stop()` 布尔返回**：否决。布尔无法表达「未知」；超时与失败会被压成同一态。
- **并行等待全部 owner**：否决。顺序是契约的一部分（先停派发源），并行会让在途取消先于派发停止。
- **超时视为已停止**：否决。BR-59 §5 要求停止超时保持锁定。

## Consequences

- 正面：停止结果三态可聚合；超时/失败具名；锁释放只可能在 `drained` 后发生。
- 代价：真实 owner 接入（inbox pump、automation 四源、mobile bridge、OIDC 回环）与退出协调未接线。
- 未覆盖：`main/index.ts` 退出分支、Host/子任务停止结果（BR-74）、四分支协调（BR-75）、组合 E2E；票保持 blocked。
- 验证：`root-drain` 3/3；类型检查与全量门禁随批复验。
