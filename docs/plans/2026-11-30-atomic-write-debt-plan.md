---
title: G-09 原子写债务治理方案
doc_type: plan
module: sage-shell
topic: atomic-write-debt-plan
status: review
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# G-09 原子写债务治理方案

- 状态：review。用户已于 2026-11-30 同意本方案的批次顺序，并授权先执行 AW-01 台账扫描。
- 规格：[原子写债务规格](../specs/2026-11-30-atomic-write-debt-spec.md)
- 票据：[原子写债务票据](2026-11-30-atomic-write-debt-tickets.md)
- 上游：[架构降熵治理计划](2026-11-29-architecture-entropy-governance-plan.md) §5b；[ADR-0572](../adr/ADR-0572.md)

## 1. 目标

把 `ATOMIC_WRITE_DEBT` 中的 28 个文件从「粗特征匹配」变成逐写点可执行的处置清单。

后续迁移只在语义族边界内发生。

每个迁移批独立 ADR。

最终目标是每个 JSON 原子写点只有一个 canonical 实现，raw、轮转、backup 与固定 tmp 写点各有明确归属。

## 2. 已确认的顺序

1. **G-09B-0 / AW-01**：28 个文件逐写点台账。
2. **G-09B / AW-02**：pretty JSON、无尾换行、boolean-failure 族迁移。
3. **G-09C / AW-03**：sealer 与预序列化族决策和迁移。
4. **G-09D / AW-04**：`O_NOFOLLOW` 硬化族与 `profile/` 层规则决策。
5. **G-09E / AW-05**：fixed-tmp、raw、append、轮转、backup 逐处处置。
6. **G-09F / AW-06**：数据文件路径收敛、唯一写者登记与债务收口。

G-12 在 G-09 收口后开始。

## 3. 控制原则

1. 粗特征相同不等于语义相同。
2. 字面值相同不等于事实相同。
3. 不以放宽 detector 换取债务下降。
4. 不静默改变 fsync 耐久等级。
5. 不静默削弱 `O_NOFOLLOW`。
6. 不把 raw 或非 JSON 写塞进 `writeAtomicJson0600`。
7. 不把会向外抛出的写失败改成静默失败。
8. 不为了文件级毕业而迁移一半写点后宣称完成。
9. 每个迁移批先证明错误形状、字节形状、耐久形状与硬化形状。

## 4. 当前批次边界

AW-01 是文档与扫描批。

AW-01 不改生产代码。

AW-01 不写 ADR。

AW-01 只把事实台账写回治理计划。

AW-02 及以后是迁移批。

AW-02 及以后每张票都必须有独立 ADR 与 Note。

## 5. 事实分工

- 批次顺序与边界只在本文件维护。
- 语义不变量与验收口径只在规格维护。
- 执行状态只在票据维护。
- 任务池进度只在[架构降熵治理计划](2026-11-29-architecture-entropy-governance-plan.md)维护。
- 已生效的迁移决策只在对应 ADR 维护。
