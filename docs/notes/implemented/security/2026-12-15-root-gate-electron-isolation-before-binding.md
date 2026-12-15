---
title: 启动根门禁前 Electron 隔离与延后真实根绑定实施记录
doc_type: note
module: security
topic: root-gate-electron-isolation-before-real-binding
status: stable
created: 2026-12-15
updated: 2026-12-15
owner: self
source: human+ai
---

# 启动根门禁前 Electron 隔离与延后真实根绑定实施记录

- 日期：2026-12-15
- 决策：[ADR-0677](../../../adr/ADR-0677.md)
- 关联：[ADR-0675](../../../adr/ADR-0675.md)、[ADR-0676](../../../adr/ADR-0676.md)、[ADR-0678](../../../adr/ADR-0678.md)、[0.2.9 矩阵](../../../evidence/2026-12-15-signed-0-2-9-root-ownership-matrix.json)

## Problem

[ADR-0675](../../../adr/ADR-0675.md) 修复后，陈旧/畸形锁拒绝不再创建 Sage 目录或写入 `Singleton*`，但 `bootstrap()` 在 `acquireStartupLock` 之后、`enforceElectronStartupRootGate` 之前仍调用 `ensureSageDirectoriesSync(paths)` 与 `configureElectronPaths(paths)`。因此篡改 owner（`root-owner-invalid`）与旧未绑定根（`root-migration-required`）在启动根门禁弹窗出现前仍会向旧根写入 `drafts/`、`electron/`、`harness/` 等目录与 Electron 文件；0.2.9 矩阵实测这两条腿各新建 15 个条目（含 `root-lock.json`）。尝试在 ready 前用 `safeStorage` 解封 owner 的同步预检方案被本机 Electron 43 探针反驳：`safeStorage.isEncryptionAvailable()` 在 ready 前为 `false`、ready 后为 `true`。

## Decision

按 [ADR-0677](../../../adr/ADR-0677.md) 调整启动顺序：

1. `bootstrap()` 在 `configurePreLockElectronPaths(paths)`、`requestSingleInstanceLock`、`prepareSageRootForLockSync`、`acquireStartupLock` 后立即安装启动退出守卫并调用 `await enforceElectronStartupRootGate(paths, trialMode)`；门禁内部 `app.whenReady()`、拒绝弹窗与旧根迁移确认弹窗继续使用按根哈希隔离的 OS 临时 Electron 路径。
2. 仅当门禁返回 `proceed` 后，才调用 `ensureSageDirectoriesSync(paths)` 与 `configureElectronPaths(paths)` 绑定真实根，再执行启动 schema 迁移、`recordBootAttempt`、`initMainObservability`、profile 协调与 Host/主窗口启动。
3. `scripts/gates/sage-data-isolation.mjs` 改为要求 `configurePreLockElectronPaths` 在首个 `await` 前、`prepare < lock < await enforceElectronStartupRootGate < ensure < configureElectronPaths < 最终 await app.whenReady()`；反向自测更新并新增「真实路径绑定早于根门禁」判红用例。`apps/sage-shell/test/desktop-entry.spec.ts` 同步断言 preLock < rootGate < configure。

## Alternatives considered

- **README/ADR 以外直接同步调用 `safeStorage` 预检**：被本机 Electron 43 探针反驳（ready 前 `isEncryptionAvailable()` 为 `false`），会把合法已绑定根误判为 `owner-seal-unavailable`。
- **拒绝路径不取根锁**：否决；违反规格 §3.2.3 根独占先于激活语义。
- **继续在门禁前创建目录并登记已知限制**：否决；篡改 owner 与旧未绑定根在每次弹窗/崩溃恢复时都会写旧根。

## Consequences

- 陈旧/畸形锁拒绝保持严格零 delta；篡改 owner 与旧未绑定根在门禁弹窗期间旧根仅新增持有的 `root-lock.json`（0600），无 Sage 目录/Electron 会话文件创建，既有字节不变；取消/退出调用 `releaseLock` 删除锁。
- 全新根由根门禁在 ready 后写入 `root-owner.json`，随后创建完整目录树并绑定真实 Electron 路径；已绑定根在门禁验证后重绑真实路径，随后 Chromium 会话写入跟随真实根。
- ready 后 `app.setPath` 的 Chromium 写入行为由本机探针验证，并将由 0.2.10 签名矩阵与 DMG-06 继续验证。

## Verification

- 本机 Electron 43 `safeStorage` 就绪探针：`PRE_READY {"available":false}`，`POST_READY {"available":true}`。
- 本机 Electron 43 ready 后路径重绑探针：`whenReady` 后 `app.setPath('userData'/'sessionData', dirB)` 并创建隐藏窗口写入 localStorage，旧目录 `dirA` 文件列表为空，`dirB` 出现 `Cache/`、`Local Storage/`、`Code Cache/` 等 Chromium 写入。
- `cd apps/sage-shell && PATH="$PWD/node_modules/.bin:$PATH" node scripts/test.mjs run test/root-startup-gate.spec.ts test/desktop-entry.spec.ts test/main-boot-resilience.spec.ts test/profile-paths.spec.ts`：4 files / 39 tests 通过（含新增「仅持有 root-lock.json 的全新根先经门禁再建目录」用例）。
- `node --test scripts/gates/sage-data-isolation.test.mjs`：10/10 通过（含新增「真实路径绑定早于根门禁」反例）。
- `cd apps/sage-shell && ./node_modules/.bin/tsc --noEmit`：退出码 0；`wc -l apps/sage-shell/src/main/index.ts` 为 1678（`split('\n').length=1679 < 1680`）。
- 0.2.10 签名 App 矩阵复验记录见 [0.2.10 发布记录](../../../notes/implemented/packaging/2026-12-15-sage-0-2-10-root-gate-o-criteria-packaging.md)。
