---
title: plain JSON boolean-failure 原子写族归一（G-09 AW-02A）
doc_type: note
lifecycle: implemented
class: architecture
status: stable
created: 2026-11-30
owner: self
source: human+ai
---

# plain JSON boolean-failure 原子写族归一（G-09 AW-02A）

## Problem

ADR-0572 后的 28 个债务文件不是同一语义族。AW-01 台账确认其中 9 个文件可以整文件迁移：它们写 JSON value、pretty print、uuid tmp、0600、排他创建、rename，并在写失败时返回 boolean `false`。它们与 canonical 只剩一个有意差异：手写写点无末尾换行。

如果不决策末尾换行，迁移会停在「字面值近似但不相同」状态。`main/extensions/mcp.ts` 还把序列化字节用于 no-op 判断和 generation remint 输入；该接缝要求序列化字节与真实落盘字节完全一致。

## Decision

按 [ADR-0573](../../../adr/ADR-0573.md)：

1. canonical 的两格缩进 JSON 加末尾换行是本族唯一字节形状。
2. 迁移 9 个文件、10 个写点：`extensions.ts`（2）、`mcp.ts`、`matter-admin.ts`、`feedback.ts`、`input-selections.ts`、`message-flags.ts`、`plans.ts`、`session-edits.ts`、`side-chats.ts`。
3. 写失败公开形状保持 boolean `false`。
4. `mcp.ts` 的 `serialized` 包含末尾换行，使 no-op 比较和 remint `patchBytes` 对齐真实文件字节。
5. `session-channel.ts`、`artifacts.ts`、`plugin-install.ts`、`schedule-source.ts` 不在本批。前者是 throw 错误形状；后三者是混合文件。

## Alternatives considered

- 保留无尾换行：拒绝。它没有独立语义，会固化漂移。
- canonical 增加 newline 开关：拒绝。该开关把临时差异变成永久 API 面。
- 一并迁移 `session-channel.ts`：拒绝。throw 错误对象语义未证明。
- 部分迁移混合文件：拒绝。file-level detector 仍会命中，债务毕业会失真。

## Consequences

- `ATOMIC_WRITE_DEBT`：28 → 19。
- 粗特征手写原子写文件：28 → 19。
- 名单外同形副本：0。
- 9 个毕业文件在下一次写入时获得 canonical 末尾换行。
- JSON.parse 语义不变。
- corrupt-file quarantine rename 保留。
- AW-02B、AW-03、AW-04、AW-05、AW-06 未完成。

验证证据：

- Red：新增 `store-write-failure` byte-shape 用例在迁移前失败，断言 `text.endsWith('\n')` 为 true，实际为 false。
- 迁移后首次 `mcp.spec.ts` 暴露 2 个失败：`patchBytes` 与写后文件差一个末尾换行，identical save 被误判为非 no-op。修正 `serialized` 后复跑通过。
- `node scripts/test.mjs run test/store-write-failure.spec.ts test/extensions-routes.spec.ts test/feedback.spec.ts test/input-selections.spec.ts test/matter-admin.spec.ts test/message-flags.spec.ts test/plans.spec.ts test/session-edits.spec.ts test/side-chats.spec.ts`：9 个文件、90 个测试通过。
- `node scripts/test.mjs run test/mcp.spec.ts test/store-write-failure.spec.ts`：2 个文件、21 个测试通过。
- `pnpm exec tsc --noEmit`：退出码 0。
- `node scripts/build-renderer.mjs`：退出码 0。
- `node --test scripts/gates/sage-architecture-rules.test.mjs`：25/25 通过。
- 精确粗特征扫描：19 个文件，全部仍在 `ATOMIC_WRITE_DEBT`。
- `pnpm run gate`：66/66，objects 1301/1301，退出码 0。输出尾部为 `ok 66/66 项通过（mode=quick；objects: expected=1301, discovered=1301, checked=1301, skipped=0, failed=0）`。
- `pnpm run gate:full`：未运行。推送前仍必须运行。
