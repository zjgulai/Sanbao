---
title: G-09 原子写债务规格：逐写点台账、语义族与迁移验收
doc_type: architecture
module: sage-shell
topic: atomic-write-debt
status: review
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# G-09 原子写债务规格

- 状态：review。用户已批准批次顺序；除 AW-01 台账扫描外，后续迁移票仍须按各自 ADR 生效。
- 方案：[原子写债务治理方案](../plans/2026-11-30-atomic-write-debt-plan.md)
- 票据：[原子写债务票据](../plans/2026-11-30-atomic-write-debt-tickets.md)
- 现行决策：[ADR-0572](../adr/ADR-0572.md)

## 1. 术语

| 术语 | 含义 |
| --- | --- |
| 写点 | 一次具体的临时文件写入、fsync、关闭与 rename 组合；一个文件可有多个写点 |
| canonical JSON 字节形状 | `JSON.stringify(value, null, 2) + '\n'`、utf8、0600、排他创建、uuid tmp、rename 就位 |
| 非 fsync 变体 | `writeAtomicJson0600`；不 fsync |
| fsync 变体 | `writeAtomicJson0600Fsync`；临时文件写入后 fsync，关闭后 rename；父目录不 fsync |
| 粗特征匹配 | 文件同时含 `randomUUID()`、`.tmp`、0600、`wx` 或 `O_EXCL`、`renameSync` 的 detector 命中 |
| 债务文件 | 命中粗特征并登记在 `ATOMIC_WRITE_DEBT` 的文件 |
| 混合文件 | 同时含可迁移 JSON 写点与 raw、Buffer、轮转、backup、固定 tmp 或其他语义写点的文件 |
| detector 残留 | 迁移部分写点后，文件仍因剩余写点或文件级特征命中 detector |
| 错误形状 | 写失败后调用方观察到 false、结果对象、抛出或领域错误的哪一种 |
| 耐久形状 | 不 fsync、文件 fsync、父目录 fsync 或其他崩溃耐久承诺 |
| 硬化形状 | 临时文件或目标路径是否使用 `O_EXCL`、`O_NOFOLLOW`、lstat 等防护 |

## 2. Problem Statement

G-09 第一子批只迁移了已经逐文件证明同形的 7 个文件、8 个写点。

剩余 28 个债务文件仍然混在一起。

它们至少跨五类语义：pretty JSON 无尾换行、sealer 预序列化、`O_NOFOLLOW` 硬化、raw/Buffer、固定 tmp 或轮转。

detector 是文件级粗特征扫描。

混合文件即使迁移其中一个 JSON 写点，也可能因为其他写点继续命中。

如果没有逐写点台账，后续批次会出现三类错误：把不同语义合并、只迁移半个文件、或为了毕业放宽 detector。

## 3. Solution

先建立逐写点台账。

台账把每个写点放进唯一语义族。

后续迁移按族执行。

每个迁移批只允许使用以下两种处置之一：

1. 已证明语义相同的写点并入现有 canonical 变体。
2. 语义不同但需要收敛的写点，由该批 ADR 显式声明字节、错误、耐久或硬化变化。

不允许出现第三种隐式变化。

## 4. 不变量

1. `writeAtomicJson0600` 保持非 fsync。
2. `writeAtomicJson0600Fsync` 保持 fsync-before-rename。
3. 父目录 fsync 不是任何现行 canonical 变体的承诺。
4. canonical JSON 字节形状以 ADR-0572 为准。
5. 是否把无尾换行的 pretty JSON 写点收敛到 canonical 字节形状，必须由 AW-02 的 ADR 显式决定。
6. `sealer.seal(...)` 输出不得被 `writeAtomicJson0600` 二次序列化。
7. `O_NOFOLLOW` 不得在无替代防护时被删除。
8. `profile/trial-root-marker.ts` 不得绕过 `profile` 层 import 规则。
9. raw text、Buffer、append、轮转、corrupt backup 与协议帧不属于 JSON primitive 的自动射程。
10. detector 可以变得更精确，不得变得更宽松。
11. 文件从 `ATOMIC_WRITE_DEBT` 毕业的条件是文件内不再有未登记或未处置的手写原子写特征。

## 5. AW-01 台账字段

AW-01 对 28 个债务文件逐写点登记：

| 字段 | 取值要求 |
| --- | --- |
| 文件 | 仓库相对路径 |
| 写点 | 文件内写点数量与用途 |
| payload | JSON value、预序列化文本、raw text、Buffer 或混合 |
| 字节形状 | pretty/compact、是否尾换行、是否 utf8 |
| 错误形状 | false、结果对象、抛出、领域错误或混合 |
| 耐久形状 | 不 fsync、文件 fsync、其他 |
| 硬化形状 | `wx`、`O_EXCL`、`O_NOFOLLOW`、lstat 或无额外硬化 |
| 额外 rename | 无、corrupt backup、轮转、其他 |
| detector 残留 | 迁移 JSON 写点后是否仍可能命中 |
| 处置 | AW-02、AW-03、AW-04、AW-05、out-of-scope 或分层决策 |

台账写在治理计划 §5b。

台账不复制源码全文。

台账只保留改变处置的信息。

## 6. 批次验收口径

### AW-01

- 28 个债务文件全部出现。
- 每个写点只有一个处置。
- 混合文件明确标出 detector 残留。
- 不修改生产代码。
- 不写 ADR。
- 运行 `git diff --check` 与 docs-link 聚焦校验。

### AW-02

- AW-02A 只迁移台账确认的 9 个完整文件候选：`extensions.ts`、`mcp.ts`、`matter-admin.ts`、`feedback.ts`、`input-selections.ts`、`message-flags.ts`、`plans.ts`、`session-edits.ts`、`side-chats.ts`。
- AW-02A 的 ADR 显式决定是否把末尾换行收敛为 canonical 字节形状。
- `session-channel.ts` 是唯一的 plain JSON throw 写点，进入 AW-02B；没有错误对象保持或不可观察证明前不得迁移。
- 每文件至少验证：JSON.parse 等价、canonical 字节形状、0600、无 tmp 残留、错误形状。
- 混合文件只有在全部手写原子写特征都有处置后才能从债务名单毕业。

### AW-03

- 先决定预序列化文本或 Buffer 是否需要独立 canonical primitive。
- 不得把 `sealer.seal(...)` 输出作为 JSON value 二次序列化。
- 若改变 sealer 输出字节形状，必须说明兼容与迁移策略。

### AW-04

- 先决定 `O_NOFOLLOW` 是 canonical 硬化变体、独立 primitive 还是文件级例外。
- `profile/trial-root-marker.ts` 的分层冲突单独决策。
- 不以删除硬化换取归一。

### AW-05

- fixed-tmp、raw、append、轮转、backup 逐处处置。
- 能证明不属于 JSON atomic write 射程的写点登记为 out-of-scope。
- 需要保留的写点必须有归属模块或明确例外。

### AW-06

- 扫描共享数据文件路径。
- 一个数据文件只有一个写者。
- 路径模块、写者登记与债务收口在同一批验收。

## 7. 非目标

1. 不改变 `readEnvelope` / `writeEnvelope` 信封格式。
2. 不改变 `mintId` 格式。
3. 不迁移 G-12 环境变量或日志。
4. 不处理外部资料接入冻结项。
5. 不把 scripts 的 CLI stdout 当产品日志。
6. 不做全员 fsync 升级。
7. 不做父目录 fsync 承诺。
