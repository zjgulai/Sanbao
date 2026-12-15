---
title: 取锁前只读根预检与恢复隔离 Electron 路径实施记录
doc_type: note
module: security
topic: root-lock-preflight-zero-write-and-recovery-isolation
status: stable
created: 2026-12-15
updated: 2026-12-15
owner: self
source: human+ai
---

# 取锁前只读根预检与恢复隔离 Electron 路径实施记录

- 日期：2026-12-15
- 决策：[ADR-0675](../../../adr/ADR-0675.md)
- 关联：[ADR-0543](../../../adr/ADR-0543.md)、[ADR-0643](../../../adr/ADR-0643.md)、[ADR-0645](../../../adr/ADR-0645.md)、[ADR-0673](../../../adr/ADR-0673.md)
- 证据：[0.2.9 签名 App 根归属矩阵](../../../evidence/2026-12-15-signed-0-2-9-root-ownership-matrix.json)

## Problem

0.2.9 签名 App 根归属矩阵在隔离临时根上发现：陈旧锁、畸形锁、篡改 owner 与旧未绑定根在弹窗出现前就会向原根写入目录与 Electron 会话文件（实测创建 11–15 个条目，包括 `drafts/`、`electron/`、`harness/`、`electron/session-data/DevToolsActivePort`）。原实现存在三处提前写入：

1. `bootstrap()` 在 `acquireStartupLock(paths.root)` 前执行 `ensureSageDirectoriesSync(paths)`（`mkdir`/`chmod` 既有根）与 `configureElectronPaths(paths)`（把 Chromium 存储指向目标根）。
2. `app.requestSingleInstanceLock()` 在 `userData` 下立即创建 `SingletonCookie` / `SingletonLock` / `SingletonSocket`；此时 `userData` 已指向目标根。
3. 拒绝/恢复弹窗等待 `app.whenReady()`，Chromium 随后写入已配置的目标根。

这违反 ADR-0673 D2 / BR-76 承诺的「原目录与残留锁保持零改动」。独立审查亦指出该既有启动顺序缺口。

## Decision

按 [ADR-0675](../../../adr/ADR-0675.md) 落地三项改动：

1. `profile/paths.ts` 新增 `prepareSageRootForLockSync(paths)`：取锁前只读校验根类型/符号链接/legacy 隔离/已有子目录 containment；仅在根目录完全不存在时创建根目录 `0700` 作为 `root-lock.json` 载体，不对既有根或子目录执行 `mkdir`/`chmod`。
2. `main-boot-resilience.ts` 新增 `configurePreLockElectronPaths(paths)`：在 `requestSingleInstanceLock()` 前把 `userData`/`sessionData`/`crashDumps`/`logs` 指向 OS 临时目录下按 roots 哈希隔离的 `0700` 路径；取锁成功后再调用 `ensureSageDirectoriesSync(paths)` 与 `configureElectronPaths(paths)` 绑定真实根，保留「首个 await / `app.whenReady()` 前完成真实路径绑定」约束。
3. `main/index.ts` 调整 `bootstrap()` 顺序：`configurePreLockElectronPaths` → `requestSingleInstanceLock` → `prepareSageRootForLockSync` → `acquireStartupLock`（拒绝则直接恢复弹窗）→ `ensureSageDirectoriesSync` + `configureElectronPaths` → 启动根门禁与后续启动。
4. `scripts/gates/sage-data-isolation.mjs` 与反向自测新增顺序判据与「ensure 早于 lock」反例。

## Alternatives considered

- 保留旧顺序并在拒绝时回滚目录：否决；`Singleton*` 与 Chromium 写入已经发生，且回滚无法证明零改动。
- 仅移动 `configureElectronPaths` 到取锁后：否决；单实例锁会在未配置时使用默认 `userData`（可能正是正式 Sage 根），仍写入旧根。
- 拒绝弹窗不等待 `app.whenReady()`：否决；违反启动失败弹窗可访问性契约（ADR-0322 历史教训）。
- 仅登记已知限制：否决；问题在每次崩溃/残留恢复时复发，必须有机制与门禁拦住。

## Consequences

- 陈旧锁/畸形锁拒绝路径不再向旧根创建目录、写入 `Singleton*` 或 Chromium 文件；已有业务文件与残留锁字节保持不变。
- 全新根仍可能先创建根目录（仅根目录本身）以便获取锁；完整目录树与真实 Electron 路径只在取锁成功后建立。
- 单实例锁临时目录按 roots 哈希隔离，同根实例共享、不同根互不干扰；OS 临时目录由系统清理。
- 0.2.9 已发布签名产物仍携带旧顺序；该修复进入下一次发布构建与签名矩阵复验。

## Verification

- `cd apps/sage-shell && ./node_modules/.bin/tsc --noEmit`：退出码 0。
- 定向 6 套件 49 项通过（`node scripts/test.mjs run test/profile-paths.spec.ts test/main-boot-resilience.spec.ts test/root-lock.spec.ts test/root-lock-recovery.spec.ts test/root-startup-gate.spec.ts test/root-lock-cross-process.spec.ts`）：`6 passed (6)` / `49 passed (49)`；含既有根零修改、仅新根创建根目录、符号链接拒绝、pre-lock Electron 路径隔离与 `sage-data-isolation` 顺序检查。
- `node --test scripts/gates/sage-data-isolation.test.mjs`：10/10 passed，含新增「directory writes before root lock」反例。
- `wc -l apps/sage-shell/src/main/index.ts`：`1678`（`split('\n').length=1679 < 1680` 行预算契约）。
- 修复后本地 Electron 陈旧锁拒绝冒烟（dev build，隔离临时根，陈旧死 PID 锁 + 哨兵）：观察到 `startup root lock refused (holder-stale: stale（pid 999999，进程已不存在）)`，原根 `created=[] / changed=[] / removed=[]`，`unchanged=true`。
- 0.2.9 签名 App 复测证据：[2026-12-15-signed-0-2-9-root-ownership-matrix.json](../../../evidence/2026-12-15-signed-0-2-9-root-ownership-matrix.json) 记录修复前拒绝路径 `preLockZeroWriteGap.observed=true`（stale/malformed/tampered/legacy 各创建 11–15 个条目、changedEntries=0），该证据是本次修复的直接输入。
- 后续补强：[ADR-0677](../../../adr/ADR-0677.md) 将真实 Electron 根绑定延后到启动根门禁通过之后，覆盖篡改 owner 与旧未绑定根在弹窗前的目录/会话写入，见 [根门禁隔离记录](2026-12-15-root-gate-electron-isolation-before-binding.md)。
