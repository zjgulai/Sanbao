---
title: 根锁残留分类、启动期退出守卫与 lock-kept 禁止自砖重启实施记录
doc_type: note
module: security
topic: root-lock-stale-classification-and-relaunch-guard
status: stable
created: 2026-12-15
updated: 2026-12-15
owner: self
source: human+ai
---

# 根锁残留分类、启动期退出守卫与 lock-kept 禁止自砖重启实施记录

- 日期：2026-12-15
- 决策：[ADR-0673](../../../adr/ADR-0673.md)
- 关联：[ADR-0543](../../../adr/ADR-0543.md)、[ADR-0628](../../../adr/ADR-0628.md)、[ADR-0643](../../../adr/ADR-0643.md)、[ADR-0645](../../../adr/ADR-0645.md)

## Problem

用户从官网下载 Sage `0.2.8` 安装包后弹出 `Sage 无法启动，busy（pid 11156） 锁文件：/Users/ll/Library/Application Support/Sage/root-lock.json`。核查源码发现：

- `apps/sage-shell/src/main/shell/root-lock-startup.ts` 的 `acquireStartupLock` 调用 `acquireRootLock({ canonicalRoot })` 时未传 `isProcessAlive`，`root-lock.ts` 默认把缺失的存活探测当作 `true`，因此死 PID 残留也永远返回 `busy`，与 `docs/formal/tla/RootLockAndLifecycle.tla` 的 `BUG-1.6a` 与 `Inv_NoRestartSelfBrick` 不一致。
- `before-quit` 仅在 `main()` 末尾注册，启动根门禁弹窗、Host 启动与首窗加载期间退出不释放锁；窗口恢复耗尽、`finishQuit(relaunch)`、自动更新与安全模式重启未检查 `lock-kept` 即调用 `app.relaunch()`。
- 拒绝弹窗使用 `dialog.showErrorBox`，无操作按钮，无法区分活体与残留，也没有恢复路径。

## Decision

按 [ADR-0673](../../../adr/ADR-0673.md) 落地四项改动：

1. `root-lock.ts` 新增 `isRootLockHolderAlive`（`process.kill(pid, 0)` + `ps -p <pid> -o lstart=` 启动时间核验防 PID 复用）；`root-lock-startup.ts` 将拒绝结果拆为 `holder-alive` / `holder-stale` / `record-invalid`，保持残留锁不自动删除、不自动接管。
2. 新增 `root-lock-recovery.ts`，将启动拒绝弹窗改为 `showMessageBox`：活体只提供「打开数据目录 / 退出」；残留提供「打开数据目录 / 选择独立新空目录启动 / 退出」，空目录重启复用 `prepareCleanRootRestart` 与 `--sage-root`。
3. 新增 `startup-quit-guard.ts`，在 `acquireStartupLock` 成功后立即安装启动期 `before-quit` 与 `process` `exit` 守卫；`main()` 将 `bindMainQuitLifecycle` 提前到窗口加载前并在接管后解除守卫。
4. `finishQuit(relaunch)` 仅在 `stopCoordinator.stop('quit')` 返回 `released` 时调用 `app.relaunch()`，`lock-kept` 时提示「Sage 无法安全重启」而不重启；窗口恢复耗尽走同一生命周期；自动更新经 `requireUpdateDrainReleased` 在 `lock-kept` 时中止；安全模式仅在 `bootStop.state === 'released'` 时可提供；`mcpRestartHost` 缺少 `scheduleHostRestart` 时返回 `host-restart-unavailable`。

## Alternatives considered

- **死 PID 残留直接删除或自动接管**：否决；违反 BR-59/O21「崩溃不凭陈旧锁文件直接认领」，且旧 Host/派生写入者可能仍在运行。
- **保留 `showErrorBox` 仅改文案**：否决；无恢复入口且不可访问。
- **`lock-kept` 时释放锁后再重启**：否决；会允许两个进程并发写入同一数据根。

## Consequences

- 死 PID 残留不再被误报成 `busy`；操作者可选择打开数据目录手动移锁，或通过全新空数据目录启动（原目录零改动）。
- 启动期退出与所有 `relaunch` 路径不会在根锁仍保留时再次启动进程，消除 self-brick 路径。
- 正常退出释放锁、活体 `busy` 拒绝、`root-lock.json` 精确三字段格式与 BR-69/ADR-0643 D5 兼容性保持不变。

## Verification

- `cd apps/sage-shell && ./node_modules/.bin/tsc --noEmit`：退出码 0。
- 定向 9 套件 56 项全部通过（`node scripts/test.mjs run test/root-lock.spec.ts test/root-lock-recovery.spec.ts test/main-boot-resilience.spec.ts test/root-lock-cross-process.spec.ts test/quit-drain.spec.ts test/root-startup-gate.spec.ts test/bundled-profile.spec.ts test/startup-failure.spec.ts test/wave-d-updater-and-i18n.spec.ts`）：`9 passed (9)` / `56 passed (56)`，含死 PID `stale（pid 999999，进程已不存在）` 分类、PID 复用时间校验、只读恢复弹窗、启动期退出守卫与 `lock-kept` 拒绝重启用例。
- `node scripts/test.mjs run --config vitest.electron.config.ts test/session-control-real.spec.ts`：`1 passed (1)`（54.9s，probe 输出 `booted: true`、`fatal: null`）。首次 `pnpm run gate` 中该 Electron 用例因并行另一条全量门禁叠加至 load 17.91 出现超时抖动失败；独立复跑通过。
- `CI=1 pnpm run gate`（仅将 Electron 用例串行化以减少机器争抢）：退出码 0，`72/72 项通过`（`objects: expected=1195, discovered=1195, checked=1195, skipped=0, failed=0`），耗时 6m23s；仅 `sage-release-worktree-clean`、`sage-idle-render` 属 full/strict 未覆盖项。
- `node scripts/gates/adr-agent-records.mjs`：`PASS 扫描 673 篇 ADR；有决策块 552 篇；豁免 121 篇；共 2641 条 machine-readable decision`。
