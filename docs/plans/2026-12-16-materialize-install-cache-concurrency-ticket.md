---
title: P-94 并行测试共用安装缓存导致 materialize 被信号杀：单独立票
doc_type: workflow
module: sage-shell
topic: materialize-install-cache-concurrency
status: implemented
created: 2026-12-16
updated: 2026-12-18
owner: self
source: human+ai
---

# P-94 并行测试共用安装缓存导致 materialize 被信号杀：单独立票

关联：[复发故障总账 P-94](../pitfalls-playbook.md)、[R-01 排查记录](../notes/implemented/process/2026-12-16-r01-regression-triage-official-entrypoint.md)、[ADR-0631](../adr/ADR-0631.md)（缓存被 macOS `dirhelper` 清理与 12h TTL 校验）、[P-93](../pitfalls-playbook.md)（仪器用错入口）。

背景：R-01 排查中，官方入口 `pnpm run test:electron` 并行跑 13 个 spec 时，4 个（`desktop-first-run`、`excel-diff-real`、`session-control-real`、`zero-telemetry-cold-start`）报同一个错 `Error: materialize failed (status=null):`。`status=null` 表示子进程**被信号杀**，不是非零退出。单独跑同一个 spec 则通过。复跑同样 4 个并行，其中 3 个转为通过、1 个失败但错误签名换成另一类（`the Sage window did not appear`）。两个被怀疑的 spec 单跑均绿（`excel-diff-real` 46.7s、`session-control-real` 80.3s，均 EXIT=0）。

**结论：非稳定复现的并发偶发，且与 T-07 无因果关系**（13 个 electron spec 零处引用色值或禁用态）。本票只处理 (a) 类 `materialize failed (status=null)`；(b) 类窗口未出现的根因未定位，不在本票射程。

> [!IMPORTANT]
> 本票**不改产品行为语义**，只修共享缓存目录的并发安全。安装缓存是性能优化（`defaultInstall` 的 `cacheRoot` 为 `null` 时退化为每次 `pnpm install`），所以**任何修复都必须保持「缓存不可用时功能仍正确」**——不得把缓存变成正确性前提。

## 1. 缺陷定位

入口文件：`apps/sage-shell/lib/profile/materialize.js`（现 564 行）。`defaultInstall()` 的缓存路径：

| 行 | 现状 | 并发风险 |
| --- | --- | --- |
| 421–422 | `cacheRoot = $(tmpdir)/sage-default-install-cache-v1`，`cacheEntry = cacheRoot/<cacheKey>` | **全局共享**；`cacheKey` 由 manifest + lockfile 内容算出，多个 spec 的 profile 内容相同 → 命中同一 `cacheEntry` |
| 424–432 | 缓存健康则 `rm(targetNodeModules)` + `cp -cRpP` 复制到目标 | 读者可能在复制途中被下面 433 行删除源目录 |
| **433** | 健康检查失败时 `rm(cacheEntry, { recursive: true, force: true })` | **删掉了另一个并发进程正在 `cp -cRpP` 读取的目录** —— 首要嫌疑 |
| 437–451 | 填充：`existsSync(cacheEntry/.ready)` → `mkdir(.stage-<key>-<uuid>)` → 复制 → 写 `.ready` → `rename(stageEntry, cacheEntry)` | `stageEntry` 带 UUID 所以自身不冲突；但 `rename` 与 433 行的 `rm` 组合后会读到半成品。`catch` 已注明「best-effort；另一个并发 worker 可能赢得竞态」，说明**作者知道竞态存在但只兜住了填充侧，没兜住删除侧** |

`isDefaultInstallCacheHealthy()`（394 行起）检查 `.ready` 与 `node_modules`，TTL 12 小时（393 行 `DEFAULT_INSTALL_CACHE_MAX_AGE_MS`）。

## 2. 验收判据（2026-12-18 已随 W51-T03 收口，证据见 [第 51 周执行回顾](../notes/implemented/process/2026-12-18-week-51-retrospective.md)）

- [x] **Red**：新增并发回归用例，**同一 `cacheKey` 的两个 `defaultInstall()` 并发**时必红。当前无此用例，**必须先造出红**再修。
- [x] **Green**：修复后该用例转绿；且**同一用例的阳性对照**（单进程复用缓存）仍绿（采用候选修法 1 `evictDefaultInstallCacheEntry` 原子 `rename` 至 `.tombstone-<uuid>`，提交 `a3b915bb3`）。
- [x] **变异自测**：把修复点改回旧行为（恢复直接递归删除），该用例实测**判红**（`exit=1`），还原后转绿。
- [x] **不回归**：官方入口 `pnpm run gate` 与 `CI=1 pnpm run gate:full` 全量通过（EXIT=0）；`pnpm run test:electron` 在 `maxWorkers=4` 下连续复跑两次均 13/13 EXIT=0。
- [x] **缓存仍是优化而非前提**：构造「缓存不可用」场景（`cacheRoot` `0o500` 不可写）时驱逐静默降级不抛错、安装仍正确。
- [x] **行预算**：编译后 `lib/profile/materialize.js` 为 580 行（较 564 行仅增 16 行）。

## 3. 候选修法（实施时择一，并记录理由）

1. **墓碑式删除**（最小改动）：把 433 行的 `rm(cacheEntry)` 换成「先 `rename` 到 `.tombstone-<uuid>`，再 `rm` 墓碑」。`rename` 是原子的，其他进程要么看到旧目录、要么看到新名字，不会读到已删内容。
2. **同 key 进程级互斥**：用 `Atomics.wait` 或文件锁把同一 `cacheKey` 的「检查→填充」串行化（仓库已有 `Atomics.wait` 的用法先例，见 `build-production-library.ts` 的说明）。
3. **只读快照复制**：读者先 `rename` 出自己的私有副本再复制，源目录不再被共享引用。

> 不接受「把 electron 段 `fileParallelism` 关掉」作为修法：它掩盖竞态而非修它，且显著拉长门禁时长。

## 4. 射程

- **包含**：`apps/sage-shell/lib/profile/materialize.js` 的 `defaultInstall()` 缓存并发安全；`apps/sage-shell/test/materialize.spec.ts` 新增并发回归用例（该文件现 675 行）。
- **不包含**：(b) 类 `the Sage window did not appear`（真实应用启动后窗口未出现的根因未定位，需另票）；`pnpm store` 自身的行为；`packaging-sage` 的打包链安装路径（那是另一条链，已有独立契约）；其余 4 套主题的 Stitch 对齐与旧 Figma 锚退役。
- **不改**：`.gitignore`（用户 2026-12-16 明确「不加 ignore」）；`worktrees/`；测试入口与 `ELECTRON_SPECS` 清单。

## 5. 观测要求

- 报红时必须带**当时的机器读数**：并发度、CPU 负载、机器内存。`status=null` 必须被读数层**显式区分于**「非零退出码」——前者是被信号杀（并发或超时），后者是进程自己报错；两者混在一起会让排查方向完全跑偏（R-01 中就差点判成超时）。
- 「重跑就绿」**不构成**「问题不存在」的证据；本票的判据必须能在受控并发下稳定复现。
