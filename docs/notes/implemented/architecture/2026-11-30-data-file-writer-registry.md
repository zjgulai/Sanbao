# 2026-11-30 数据文件唯一写者登记（AW-06b）

## Problem

AW-06a 把 56 个数据文件路径收敛进 DATA_FILES 注册表后，「谁写这些文件」仍无显式事实。初步扫描曾提示五个疑似多写者冲突，未逐一核查前无法登记真相。

## Decision

按 [ADR-0581](../../../adr/ADR-0581.md)：

1. 写者 = 写实现所在模块。装配点、deps 接收方、读者都不是写者。
2. DATA_FILE_WRITERS 逐键登记 56 个文件的写者；两个文件为 read-only 哨兵。
3. 写者集封闭：注册写者与 UNENUMERATED_DATA_FILE_WRITERS 之外不得使用 canonical 写 helper。
4. 未枚举族（根级文件与 helper 计算路径，10 个模块）如实登记为 AW-06c 遗留。

## Alternatives considered

1. 静态证明逐文件排他性：放弃。deps 注入路径下写目标在运行时才确定，静态分析追不到；谎称静态证明是仪器假绿。
2. 把 session/schedule.ts 登记为第二写者：放弃。它调用 schedule-source.ts 导出的写函数，写实现不在它里面。
3. 等 AW-06c 枚举完未枚举族再封闭写者集：放弃。封闭集先有牙齿，枚举是清单收缩，顺序反过来会让新静默写者钻窗。

## Consequences

### 疑似冲突的核查结论

1. sessions/bindings.json：jobs.ts/schedule.ts 只读，写者唯一 session-channel.ts。
2. knowledge/graph-entities.json：memory-recall.ts 只 stat/读，写者唯一 graph-store.ts。
3. matters/flow-runs.json：graph-store.ts 的 readFlowRuns 只读，写者唯一 qoder-domain-stores.ts。
4. playbooks/runs.json：graph-store.ts 的 readPlaybookRuns 只读，写者唯一 playbook-store.ts。
5. domain/schedule-*.json：executor 经 saveDomainScheduleBinding/deleteDomainScheduleBinding 调用，写实现唯一 schedule-source.ts——两条调用路径同一写者模块。

### 写实现形状的完整集

canonical 写 helper 不只有 writeAtomicJson0600/writeAtomicBytes0600。writeEnvelope 与 savePersistedArray 是 atomic-json-store.ts 里通向同一 primitive 的封装，写信号扫描必须覆盖四个名字。初版扫描漏掉它们，导致 8 个写者模块（graph-store、review-store 等）假阳性「无写信号」。

### 能力边界（诚实声明）

门禁机械校验三条：键覆盖、写者腐烂、封闭集。它不证明逐文件排他性——deps 注入使写目标成为运行时属性。该边界写进 ADR-0581 D1，不在门禁输出里夸口。

## 验证

1. 架构自测：31/31 通过（新增 5 个用例：缺登记判红、stale 键判红、写者不存在/无写信号判红、封闭集外使用判红+登记写者判绿、UNENUMERATED 腐烂判红+使用中判绿）。
2. 真实源树：500 文件、0 violations。
3. `pnpm exec tsc --noEmit`：退出码 0。
4. 登记一致性：37 个写者模块逐一含写信号（writeAtomicJson0600/writeAtomicBytes0600/writeEnvelope/savePersistedArray 四族），机械校验非手工核对。
