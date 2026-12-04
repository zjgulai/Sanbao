---
title: session bindings 原子写归一（G-09 AW-02B）
doc_type: note
lifecycle: implemented
class: architecture
status: stable
created: 2026-11-30
owner: self
source: human+ai
---

# session bindings 原子写归一（G-09 AW-02B）

## Problem

`main/session/session-channel.ts` 是 AW-01 台账中唯一的 plain JSON throw 写点。它的写失败以异常离开本地 `writeBinding`，看起来与 AW-02A 的 boolean-failure 族不同。

逐调用点核对后，`writeBinding` 不是导出函数。它只在 `ensureSessionOnce` 的两个分支被调用。两个分支都用 `try/catch` 把任意写异常折叠为 `session-binding-outcome-unknown`。原文件系统错误对象不进入公开 send/read/stop/resume/queue 结果。保留一个手写 atomic write 只是在为一个不可观察实现细节维护第二实现。

## Decision

按 [ADR-0574](../../../adr/ADR-0574.md)：

1. session bindings 写点迁移到 `writeAtomicJson0600`。
2. `sessions/bindings.json` 收敛为 canonical 字节形状：两格缩进 JSON 加末尾换行。
3. 不新增 throwing canonical 变体。
4. canonical 写失败只作为内部 `persistence-unavailable` 结果存在；公开结果仍折叠为 `session-binding-outcome-unknown`。
5. `ATOMIC_WRITE_DEBT` 删除 `main/session/session-channel.ts`。

## Alternatives considered

- 保留手写并登记例外：拒绝。差异已证明不可观察。
- 新增 throwing canonical 变体：拒绝。没有调用方消费原错误对象。
- 公开改报 `persistence-unavailable`：拒绝。它会掩盖「Host session 已创建而本地绑定不确定」这个领域事实。

## Consequences

- `ATOMIC_WRITE_DEBT`：19 → 18。
- 粗特征手写原子写文件：19 → 18。
- 名单外同形副本：0。
- `sessions/bindings.json` 在下一次写入时获得 canonical 末尾换行。
- JSON.parse 语义不变。
- 公开错误形状不变。
- corrupt archive 机制不变。
- AW-02 系列完成。
- AW-03–AW-06 未完成。

验证证据：

- Red：新增 canonical byte-shape 用例在迁移前失败，断言 `text.endsWith('\n')` 为 true，实际为 false。
- `node scripts/test.mjs run test/session-channel-bindings.spec.ts test/session-channel.spec.ts test/pending-inputs.spec.ts`：3 个文件、108 个测试通过。
- `pnpm exec tsc --noEmit`：退出码 0。
- `node scripts/build-renderer.mjs`：退出码 0。
- `node --test scripts/gates/sage-architecture-rules.test.mjs`：25/25 通过。
- 精确粗特征扫描：18 个文件，全部仍在 `ATOMIC_WRITE_DEBT`。
- `pnpm run gate`：第一次 65/66（load 19.35/10.54/9.63 下 `business-matter-event-store-process` readiness 断言失败，因果未证实；该 spec 单独复跑 20/20 通过）；第二次 66/66，objects 1301/1301，退出码 0。
- `pnpm run gate:full`：未运行。推送前仍必须运行。
