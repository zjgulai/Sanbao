---
title: JSON 原子写唯一实现迁移与首批同形写归一（G-09 第一子批）
doc_type: note
lifecycle: implemented
class: architecture
status: stable
created: 2026-11-30
owner: self
source: human+ai
---

# JSON 原子写唯一实现迁移与首批同形写归一（G-09 第一子批）

## Problem

G-09 移交扫描说「约 28 个」文件与 canonical 同形。用本批 detector 在基线 `HEAD` 上复核后，准确读数是 35 个文件。它们都含 `randomUUID()` 临时名、`.tmp`、0600、`wx` 或 `O_EXCL`、`renameSync`，但没有一个调用当时的 canonical `main/atomic-json-store.ts`。

其中只有一部分能证明字节形状与错误形状相同。`persistence/collaboration-store.ts` 另有 fsync-before-rename 的耐久语义。它位于 `persistence/` 层，按层规则不能 import `main/` 的 canonical。若不先决定耐久分层就合并，会要么削弱 collaboration 的耐久承诺，要么无证据改变全部 store 的写成本。

## Decision

按 [ADR-0572](../../../adr/ADR-0572.md)：

1. canonical 迁到 `apps/sage-shell/src/persistence/atomic-json-store.ts`。
2. `writeAtomicJson0600` 保持原非 fsync 语义。
3. 新增 `writeAtomicJson0600Fsync`：同一 JSON 字节形状，写临时文件后 fsync，关闭后 rename；临时文件 open 使用 `O_EXCL | O_NOFOLLOW`；父目录不 fsync。
4. 第一批迁移 7 个文件、8 个写点：
   - `main/commerce/billing-store.ts`
   - `main/market/market-sources-store.ts`
   - `main/memory/memory-store.ts`
   - `main/runtime/runtime-capabilities-store.ts`（2 个写点）
   - `main/settings/model-routing.ts`
   - `main/shell/safe-mode.ts`
   - `persistence/collaboration-store.ts`（fsync 族）
5. 其余 28 个粗特征匹配文件进入 `ATOMIC_WRITE_DEBT`。名单只减不增。名单外新增同形手写写点判红。迁移后留下过期条目也判红。

## Alternatives considered

- 全员升级 fsync：拒绝。只有 collaboration 索引声明了 QDR.P07–P09 的耐久需求。
- collaboration 降级到非 fsync：拒绝。该动作削弱已声明耐久等级。
- canonical 留在 `main/`：拒绝。`persistence/` 层按规则不可达。
- canonical 放进 `base/`：拒绝。它是文件系统持久化原语，不是语言级纯原语。
- 本批迁完全部债务文件：拒绝。剩余文件跨 raw 写、预序列化写、固定临时名、尾换行差异、错误形状差异与符号链接特化多个家族。

## Consequences

- 基线粗特征匹配文件：35。
- 当前粗特征匹配文件：28。
- 当前 28 个全部登记在 `ATOMIC_WRITE_DEBT`。
- 当前未登记同形副本：0。
- `renameSync` 文件总数：40 → 34。
- 余下 5 个非债务 rename 文件不由该 detector 覆盖；它们包含固定临时名、追加/轮转、raw 写或 backup rename。
- `collaboration-store.ts` 的公开失败语义不变：写失败仍折叠为 `collaboration-store-unavailable`。私有适配器的内部 throw 变为通用错误；原文件系统错误对象此前也不进入公开结果。
- `profile/trial-root-marker.ts` 仍在债务名单内。它在现行层规则下不能 import `persistence/`。最终处置需要单独决策，不能静默削弱 `O_NOFOLLOW`。
- G-09 未完成。剩余工作是 28 个债务文件逐族处置、5 个非债务 rename 变体处置、路径模块收敛与唯一写者登记。

验证证据：

- `node --test scripts/gates/sage-architecture-rules.test.mjs`：25/25 通过。
- 受影响 spec 聚焦运行：10 个文件、164 个测试通过。
- `pnpm run build`：通过，并生成 `lib/persistence/atomic-json-store.js`；旧 `lib/main/atomic-json-store.js` 不存在。
- 默认 shell 测试全量运行：382 个文件、4127 个测试通过、1 个跳过。
- 第一次 `pnpm run gate`：65/66。失败项是 `sage-shell-quality` 内 `business-matter-event-store-process.spec.ts` 的 readiness 断言；当时 load 29.28/12.75/8.61。该失败与本次改动的因果关系未证实。
- 第二次 `pnpm run gate`：66/66，objects 1301/1301，退出码 0。输出尾部为 `ok 66/66 项通过（mode=quick；objects: expected=1301, discovered=1301, checked=1301, skipped=0, failed=0）`。
- `pnpm run gate:full`：未运行。推送前仍必须运行。
