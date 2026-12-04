---
title: BR-69/70 实现切片：canonical 根排他锁与 owner 原子记录
doc_type: architecture
module: security
topic: root-lock-and-owner
status: implemented
created: 2026-12-03
updated: 2026-12-03
owner: self
source: human+ai
---

# BR-69/70 实现切片：canonical 根排他锁与 owner 原子记录

- 对应决策：[ADR-0543](../../../adr/ADR-0543.md)
- 票据：[根归属票据](../../../plans/2026-11-26-sage-root-ownership-tickets.md) BR-69、BR-70
- 授权：用户 2026-12-03 授权 BR-67–78 实施

## Problem

BR-59 合同已签认锁与停止语义，但无实现：根独占只用 app 级单实例锁不满足；owner 记录缺失时无法区分「没有 owner」与「读不了」。BR-69/70 要求把两者落成可测单元，且不得凭 PID 缺失或超时判空闲。

## Decision

1. `apps/sage-shell/src/main/shell/root-lock.ts`（BR-69）：
   - 载体 `<canonicalRoot>/root-lock.json`，`O_EXCL` + `0600`；记录 `{ token, pid, acquiredAt }` 供第二进程报「谁持有」。
   - 无超时接管。既有记录只有在调用方同时给出 `isProcessAlive(pid) === false` 与 `oldWritersStopped(holder) === true` 时才被精确 token unlink 后重试独占；任一缺失返回 `busy`。`isProcessAlive` 缺省视为存活。
   - 畸形/不可读记录返回 `recovery-required`，文件原地保留。
   - `release()` 只删除 token 匹配的记录；drain 前置由 BR-75 负责。
2. `apps/sage-shell/src/main/authority/root-owner.ts`（BR-70）：
   - 记录 `root-owner.json`（`sage.root-owner.v1`），字段仅 `mode`、`sealedIdentity`（OS 加密端口产物）、`createdAt`，无明文身份。
   - 写入前拒绝：mixed 状态、与既有记录模式冲突、trial marker 非法、formal 记录落入 trial 根。
   - seal 失败或原子写失败返回具名 code，不落半成品；损坏记录由 `quarantineInvalidRootOwner` 移到 `.corrupt-*`，不重写。
3. `root-owner.json` 登记到 `persistence/data-files.ts` 的 `DATA_FILES` / `DATA_FILE_WRITERS`。`root-lock.json` 是运行期协调状态而非业务数据文件：它用 `O_EXCL` 独占创建，语义不能被原子替换覆盖，因此不进入该枚举（`sage-architecture-rules` 的写信号只识别原子写 API）；这一点在门禁首轮暴露后按上述语义裁决。

## Alternatives considered

- **用临时文件 + rename 做锁的 compare-and-swap**：否决。rename 没有原子比较语义，两个竞争者可能都以为自己赢了。
- **PID 文件缺失或锁文件超时即判空闲**：否决。BR-59 任务③明确禁止；陈旧 PID 可能被复用。
- **owner 记录保存明文身份或 basic_text 降级**：否决。BR-58 证据要求 availability 与实际解密分开，明文不得落盘。

## Consequences

- 正面：锁与 owner 有单元级正反例（含残留守恒、模式冲突、seal 失败零残留）；两文件已入数据文件枚举。
- 代价：`rootLock`/`rootOwner` 成为根层新文件；`gate:full` 需在集成前复跑。
- 未覆盖：启动接线与四分支 drain（BR-73–75）、真实跨进程竞争与崩溃注入（BR-73–75 集成证据）、真实 Keychain 签名身份验收（BR-58 专项）。票仍为 blocked。
- 验证：`root-lock` 5/5、`root-owner` 5/5；`tsc --noEmit` 与 `sage-architecture-rules` 通过；全量门禁待复跑。

## 追加：跨进程与崩溃注入（2026-12-03，用户授权后）

- 新增 `test/root-lock-cross-process.spec.ts`：两个真实子进程同时抢同一根，恰一个 `held`、一个 `busy`；子进程持锁后退出（崩溃形态），无证明一律 `busy`，带旧 token 证明才可接管。
- 修一处真实竞态：赢家 `O_EXCL` 成功后、写记录前的窗口内，竞争者读到空文件会误报 `recovery-required`；`readHolderSoon` 在 100ms 内重读，超时才按残留处理。
- 未覆盖：崩溃注入后的真实 drain 证明（属 BR-73–75 集成）、签名 App。

## 追加：路径拼写与冷重启残骸（2026-12-03，用户授权后）

`root-lock.spec.ts` 增两例：同一根经符号链接拼写只能得到一个持有者（`canonicalRoot` 必须由调用方 realpath，模块不猜拼写）；冷重启后旧记录保持 `busy`，只有带旧 token 的停止证明才可接管。

- 定向 9/9；`tsc` 通过。
- 未覆盖：路径替换与绑定中途崩溃的故障注入、签名 App。

