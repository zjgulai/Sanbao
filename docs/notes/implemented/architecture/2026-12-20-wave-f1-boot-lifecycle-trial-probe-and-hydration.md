---
title: Wave F1：冷启动先注水后启动、调度器 TDZ 根除与唤醒补跑、试用对等能力与 8s 真 HTTP 探活
doc_type: architecture
module: sage-shell
topic: wave-f1-boot-lifecycle-trial-probe-and-hydration
status: accepted
created: 2026-12-20
updated: 2026-12-20
owner: self
source: human+ai
---

## Problem

Wave F0 脱离 `web-harness` 夹具的真机源码审计暴露了四类阻断冷启动闭环的 P0/P1 缺陷：

1. **`src/main/index.ts` 行数触顶**：文件达到 `1,674L`，距 `1,680L` 门禁硬顶仅剩 5 行，无法直接承载 Wave F1–F5 修复。
2. **`B-02`（P0）带 Token MCP 连接器冷启动死锁**：`main/index.ts` 中 `host.start()` 先于 `hydrateHostOnBoot()` 执行，而 `src/host/index.ts` 在发出 `ready` 前即执行 `installHardenedMcpConnectors`，导致连接器冷启动拿不到 `safeStorage` 解密后的 Token。
3. **`B-05`（P0）调度器冷启动补跑 TDZ 崩溃与缺少休眠唤醒监听**：`createDomainAutomationWiring` 在兄弟依赖初始化前同步调用 `scheduler.tick()`，逾期 `run-once` 规则会触发 TDZ `ReferenceError`；且未绑定 macOS `powerMonitor.on('resume')` 事件驱动补跑。
4. **`TKT-F1-02 + TKT-F1-03` 黄金 3 分钟断点**：`01` 登录页 `onTrial` 仅写前端 `useState` 未持久化试用态；Trial 模式跳过了 `ensureRuntimeCapabilitiesPatchInitializedSync` 且置空 `connectorSecretCipher`；`instance-credential.ts` 在钥匙串不可用时回退明文 `credentials/set`；`02` 引导未在完成时初始化默认工作区且未透传 `roleTitle` 与 `74` 双向同步；`03b` `CredentialGuideCard` 将 `state: 'builtin'` 零网络读目录误标为 `verified`。

## Decision

1. **无损泄压 `src/main/index.ts`（`1,674L -> 1,425L`）**：按 `MODULE_ROSTERS` 将启动鉴权与注水编排、偏好设置与默认工作区初始化、事项与收件投影、会话 UX 与通知投递、产物预览与外链/更新器、诊断与运行能力读数分别抽离至既有准入子目录（`main/runtime/boot-host-hydration.ts`、`main/settings/onboarding-workspace-init.ts`、`main/matter/matter-projection-wiring.ts`、`main/main-session-satellites.ts`、`main/shell/preview-window.ts`、`main/settings/sage-readout.ts`），完整保留全部门禁钉死的字面量与 `106/106` 路由分母。
2. **根除 `B-02`（`01b` 门控 → `hydrateHostOnBoot` → `host.start()`）**：
   - 在 `main()` 中将 `prepareBootAuthorityAndCredentials` 与 `hydrateHostOnBoot` 提前到 `host.start()` 之前，通过 `runGatedBootHydrationAndHostStart` 串行执行。
   - 在 `ShellHostProcess` 增加内存态 `stageBootCredentials`（不落盘、不进子进程 `env`），于 `spawn` 后立即经私有 `FD 5` Node IPC 发送 `credentials/hydrate` 帧并清空缓存；`src/host/index.ts` 在 `onEarlyMessage` 暂存并经 `setImmediate` 排空后，于 `installHardenedMcpConnectors` 执行前完成 `hydrateSealedCredentialOverlay`；`HardenedMcpInstaller.reconcile()` 在运行期凭据更新后幂等重试未挂载行。
3. **根除 `B-05`（TDZ 归零 + `powerMonitor.on('resume')` 事件驱动补跑）**：
   - `automation-store.ts` 兼容归一化 `catchUpPolicy: 'run_once_on_wake'` → `misfirePolicy: 'run-once'`。
   - `createAutomationWiring` 与 `createDomainAutomationWiring` 新增 `deferInitialCatchUp` 与带 512 键上限的幂等周期键集合（`${definitionId}::${nextRunAt}`），暴露 `runWakeCatchUp()`；`main/index.ts` 在全部依赖就绪后再调用 `runWakeCatchUp()` 并绑定 `powerMonitor.on('resume')`，零新增常驻轮询定时器。
4. **焊通 `01 → 02 → 03b` 真实闭环**：
   - 复用 `GET /.sage/login?mode=trial`（零新增路由）持久化试用根与策略；解除 Trial 限制，统一初始化 `ensureRuntimeCapabilitiesPatchInitializedSync`（含 `A08f` 四大确定性核算器 MCP 行）与 `mainSafeStorageCipher`。
   - `createCredentials` 在挂载 `sealedStore` 时强制 fail-closed 返回 `safe-storage-unavailable`，严禁回退明文 `credentials/set`。
   - `02` 引导支持可选 `roleTitle` 并与 `74` 共用 `sage.settings.v1` `families.onboarding` 单一真源；完成引导时若无工作区，自动创建并采用默认业务工作区（拒绝与受保护数据根重叠）。
   - 新增 `main/settings/model-http-probe.ts` 执行 `8s` `AbortSignal.timeout` 轻量 `GET /v1/models` 鉴权探活（支持测试注入 loopback override）；`03b` `CredentialGuideCard` 移除 `builtin` 假绿，仅 `200 OK` 进入 `verified`，`401/403` 进入 `auth_failed`，超时/断网进入 `network_unreachable` 并提供「重新探测」。

## Alternatives considered

- **新增 `src/main/boot/` 目录**：需同步改写 `scripts/gates/sage-architecture-rules.mjs` 的 `MODULE_ROSTERS` 白名单，扩大门禁变更面；改用既有准入子目录实现零白名单改动。
- **通过子进程 `env` 传入解密密钥**：会导致凭据暴露给子进程树或违反 `runtime.ts` 环境变量擦洗契约；改为私有 `FD 5` Node IPC 帧在 `spawn` 时内存投递并立即清零。
- **在 `03b` 保持 `builtin` 视作 `verified`**：会导致用户填入错误 Key 仍误亮绿灯；改为真实轻量 HTTP 探活并将 `401/403` 与网络不可达分开呈现。

## Consequences

- 正面：`src/main/index.ts` 净减 `249L`（`1,425L`）；`B-02`、`B-05` 两个 P0 启动缺陷在真机路径上清零；Trial 模式获得完整四大确定性核算器与钥匙串 fail-closed 保护；`02` 引导自动建工作区；`03b` 仅在真实 HTTP `200` 时解锁。
- 负面：`settingsSave` 接口返回类型放宽为支持异步 Promise（已同步更新 `app-service.ts` 与 `app-service-options.ts`）。
- 后续动作：按 [ADR-0698](../../../adr/ADR-0698.md) 跑通 `wave-f1-boot-trial-probe-hydration.spec.ts` 与四道终审门禁，本地 `--ff-only` 合入 `main`（本波不推送远端）。
