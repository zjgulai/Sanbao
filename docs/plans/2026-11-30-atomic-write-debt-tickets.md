---
title: G-09 原子写债务执行票据（AW-01–AW-06）
doc_type: workflow
module: sage-shell
topic: atomic-write-debt-tickets
status: review
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# G-09 原子写债务执行票据

- 状态：completed（AW-01–AW-06c 全部完成；`ATOMIC_WRITE_DEBT` 与 `UNENUMERATED_DATA_FILE_WRITERS` 均已清零）。
- 方案：[原子写债务治理方案](2026-11-30-atomic-write-debt-plan.md)
- 规格：[原子写债务规格](../specs/2026-11-30-atomic-write-debt-spec.md)
- 上游：[架构降熵治理计划](2026-11-29-architecture-entropy-governance-plan.md) §5b；[ADR-0572](../adr/ADR-0572.md)

## 0. 每票通用合同

1. `pending` 表示未实施。
2. `blocked` 表示缺少具名前置。
3. `completed` 只表示该票验收完成，不表示整个 G-09 完成。
4. 迁移批必须附独立 ADR 与 Note。
5. 迁移批必须先保留 Red 证据，再保留 Green 证据。
6. 迁移批必须运行 `tsc`、受影响 spec、架构规则自测与 `pnpm run gate`。
7. 推送前必须运行 `pnpm run gate:full`。
8. 禁止用放宽 detector、删除测试或改写期望换取绿灯。
9. 禁止迁移一半写点后宣称混合文件完成。
10. 禁止触碰外部资料接入冻结项。

## 1. 阶段表

| 票据 | 名称 | 类型 | 前置 | 状态 |
| --- | --- | --- | --- | --- |
| AW-01 | 28 文件逐写点台账 | 扫描/文档 | 无 | completed |
| AW-02 | pretty JSON / boolean-failure 族迁移 | 迁移 | AW-01 | completed |
| AW-02B | plain JSON throw 错误形状决策 | 决策+迁移/例外 | AW-01 | completed |
| AW-03 | sealer / 预序列化族处置 | 决策+迁移 | AW-01 | completed |
| AW-04 | `O_NOFOLLOW` 硬化族与 `profile/` 层规则 | 决策+迁移 | AW-01 | completed |
| AW-05 | fixed-tmp、raw、append、轮转、backup 处置 | 决策+迁移 | AW-01 | completed |
| AW-06 | 路径收敛、唯一写者与债务收口（a/b/c） | 扫描+迁移 | AW-02–AW-05 | completed |

```text
AW-01 ─┬─> AW-02 ─┐
       ├─> AW-02B ┤
       ├─> AW-03 ─┤
       ├─> AW-04 ─┼─> AW-06
       └─> AW-05 ─┘
```

---

## AW-01 — 28 文件逐写点台账

**类型：** 扫描/文档。

**状态：** completed。

**做什么：** 对 `ATOMIC_WRITE_DEBT` 的 28 个文件逐写点分类，写回治理计划 §5b。

**不做什么：** 不改生产代码；不写 ADR；不迁移任何写点。

- [x] 28 个债务文件全部出现。
- [x] 每个写点登记 payload、字节形状、错误形状、耐久形状、硬化形状、额外 rename、detector 残留与处置。
- [x] 每个写点只有一个处置。
- [x] 混合文件明确标出 detector 残留。
- [x] 给出 AW-02 候选文件清单。
- [x] 给出 AW-03、AW-04、AW-05 与 out-of-scope 清单。
- [x] `git diff --check` 通过。
- [x] docs-link 聚焦校验通过。

## AW-02 — pretty JSON / boolean-failure 族迁移

**类型：** 迁移。

**状态：** completed。

**做什么：** 迁移台账确认的 pretty JSON、无尾换行、boolean-failure 族写点。

**候选范围：** AW-01 台账确认的 9 个完整文件候选：`main/extensions/extensions.ts`、`main/extensions/mcp.ts`、`main/matter/matter-admin.ts`、`main/session/feedback.ts`、`main/session/input-selections.ts`、`main/session/message-flags.ts`、`main/session/plans.ts`、`main/session/session-edits.ts`、`main/session/side-chats.ts`。`main/session/session-channel.ts` 不在本票；它是 AW-02B 的 throw 错误形状决策对象。

- [x] ADR 显式决定无尾换行写点是否收敛到 canonical 末尾换行字节形状。
- [x] 每文件验证 JSON.parse 等价。
- [x] 每文件验证 canonical 字节形状、0600、排他创建与无 tmp 残留。
- [x] 每文件验证错误形状。
- [x] 混合文件标出不能毕业的原因。
- [x] `ATOMIC_WRITE_DEBT` 只减少真实完成文件。
- [x] `pnpm run gate` 退出码 0。

## AW-02B — plain JSON throw 错误形状决策

**类型：** 决策+迁移/例外。

**状态：** completed。

**做什么：** 单独处置 `main/session/session-channel.ts` 的 plain JSON 原子写。该写点与 AW-02A 的序列化族相近，但写失败向外抛出原错误对象。

**不做什么：** 不把它并入 AW-02A 的 boolean-failure 适配；不在没有证据时把 throw 改成 `false` 或 `persistence-unavailable`。

- [x] ADR-0574 明确原错误对象只在内部控制流出现；公开结果不可观察。
- [x] 未新增 throwing canonical 变体；写点已迁移到 `writeAtomicJson0600`。
- [x] 单测覆盖 canonical 字节形状、0600 与无 tmp 残留；既有测试覆盖写失败折叠为 `session-binding-outcome-unknown`。
- [x] 第一次 `pnpm run gate` 65/66；高负载 readiness 抖动，因果未证实。
- [x] 第二次 `pnpm run gate` 66/66，objects 1301/1301，退出码 0。

## AW-03 — sealer / 预序列化族处置

**类型：** 决策+迁移。

**状态：** completed（ADR-0577）。

**做什么：** 决定预序列化文本与 Buffer 写点的 canonical 归属，并迁移已证明同族的写点。

- [x] ADR 明确是否新增 text/bytes 原子写 primitive。
- [x] 不得把 `sealer.seal(...)` 输出二次序列化。
- [x] 若改变密封字节形状，写明兼容与迁移策略。
- [x] 单测覆盖正常写、失败清理、权限与字节形状。
- [x] `pnpm run gate` 退出码 0。

## AW-04 — `O_NOFOLLOW` 硬化族与 `profile/` 层规则

**类型：** 决策+迁移。

**状态：** completed（ADR-0578）。

**做什么：** 决定硬化写点的归属，并处理 `profile/trial-root-marker.ts` 的层规则冲突。

- [x] ADR 明确 `O_NOFOLLOW` 是 canonical 硬化变体、独立 primitive 还是登记例外。
- [x] 不得删除现有符号链接防护而无替代机制。
- [x] `profile/trial-root-marker.ts` 的 import 方向有显式决策。
- [x] 单测覆盖 symlink 拒绝路径。
- [x] `pnpm run gate` 退出码 0。

## AW-05 — fixed-tmp、raw、append、轮转、backup 处置

**类型：** 决策+迁移。

**状态：** implemented（ADR-0579；artifacts/plugin-install 全写点迁 canonical，commerce-session-bridge 登记永久例外，债务名单清空）。

**做什么：** 逐处处理不属于 JSON primitive 自动射程的写点。

- [x] 固定 tmp 写点逐个决定保留、改 uuid tmp 或登记例外。（结论：全仓无生产固定 tmp；Date.now 半可预测 tmp 转 AW-06）
- [x] raw text 与 Buffer 写点逐个决定归属或 out-of-scope。（artifacts 产物写/日志轮转迁 bytes primitive；用户文件写回登记例外）
- [x] append、轮转与 corrupt backup rename 不并入 `writeAtomicJson0600`。（appendFile 与 backup rename 保持原样；轮转迁 writeAtomicBytes0600）
- [x] 每个保留变体写明原因。（ADR-0579 D3 例外理由 + D4 盲点转入 AW-06）
- [x] `pnpm run gate` 退出码 0。

## AW-06a — 路径收敛与 detector 盲点处置

**类型：** 扫描+迁移。

**状态：** implemented（ADR-0580；56 个数据文件路径收敛 persistence/data-files.ts，94 处内联构造点迁移，门禁禁内联字面量，两盲点文件处置）。

**做什么：** 扫描共享数据文件路径；收敛到一个路径模块。按 ADR-0579 D4 处置两个 detector 盲点文件。

- [x] 数据文件路径清单完整（56 个文件、94 处构造点）。
- [x] 路径收敛到 `persistence/data-files.ts` 唯一字面量家。
- [x] 残留内联字面量扫描为 0，门禁禁新增。
- [x] `matter-workspace-links` 迁 canonical；`plugin-generation-inputs` 修 randomUUID tmp。
- [x] `pnpm run gate` 退出码 0。

## AW-06b — 唯一写者登记、多写者冲突处置与债务收口

**类型：** 扫描+登记。

**状态：** completed（ADR-0581；实施 Note `docs/notes/implemented/architecture/2026-11-30-data-file-writer-registry.md`）。

**结果：**

- [x] 每个数据文件只有一个写者（或具名登记多写者理由）——56 键全部登记入 DATA_FILE_WRITERS；五个疑似多写者候选逐一核查后全部消解为单写者模块（写者=写实现所在模块，装配/注入/读取不计）。
- [x] 多写者冲突有显式处置——无真实冲突；两条调用路径同一写实现（schedule 族）记入 ADR-0581 D5。
- [x] 写者集封闭——注册写者与 UNENUMERATED_DATA_FILE_WRITERS 之外不得使用 canonical 写 helper，门禁机械校验。
- [x] 逐文件排他性的能力边界如实写入 ADR-0581 D1——deps 注入下为评审时属性，门禁不谎称静态证明。
- [x] 架构自测 31/31、真实树 500 文件 0 violations。

## AW-06c — 未枚举数据文件族收口

**类型：** 扫描+登记。

**状态：** completed（ADR-0582；实施 Note [2026-12-01-unenumerated-data-file-writers-closure.md](../notes/implemented/architecture/2026-12-01-unenumerated-data-file-writers-closure.md)）。

**做什么：** 枚举 UNENUMERATED_DATA_FILE_WRITERS 十个模块所写的数据文件（根级文件与 helper 计算路径），并完成具名归属；清空未枚举清单。

- [x] `UNENUMERATED_DATA_FILE_WRITERS` 清空（10 → 0）。
- [x] 每个原未枚举写点有显式归属：8 项入 `DATA_FILES`/`DATA_FILE_WRITERS`，其余入 `SHARED_ROOT_FILE_WRITERS` 与 `DYNAMIC_OR_NON_DATA_ROOT_WRITERS`。
- [x] `pnpm run gate` 退出码 0。

## AW-06b 原始定义（存档）

**类型：** 扫描+登记。

**状态：** superseded by AW-06b（已于 ADR-0581 完成，此处仅作历史存档）。

**做什么：** 枚举全部数据文件写者并登记唯一写者；复核 detector 签名盲点收口；完成 `ATOMIC_WRITE_DEBT` 收口验收。输入：ADR-0580 D5 多写者候选（`domain/schedule-bindings.json`、`domain/schedule-state.v1` 为 T15 有意共享；`sessions/bindings.json` 多 store 接收需逐个判定读写性质）、/tmp 扫描台账方法（56 文件归属）。

- [ ] 每个数据文件只有一个写者（或具名登记多写者理由）。
- [ ] 多写者冲突有显式处置。
- [ ] `ATOMIC_WRITE_DEBT` 为空或只剩显式例外。
- [ ] 例外不得是未分类手写写点。
- [ ] `pnpm run gate` 退出码 0。

