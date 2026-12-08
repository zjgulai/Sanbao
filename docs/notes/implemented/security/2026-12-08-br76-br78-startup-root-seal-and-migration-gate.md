---
title: 生产启动根封印激活与旧未绑定数据根 Host 前交互式归属迁移记录（BR-76 / BR-78）
doc_type: note
module: security
topic: startup-root-seal-and-legacy-migration
status: stable
created: 2026-12-08
updated: 2026-12-08
owner: self
source: human+ai
---

# 生产启动根封印激活与旧未绑定数据根 Host 前交互式归属迁移记录（BR-76 / BR-78）

- 日期：2026-12-08
- 决策：[ADR-0645](../../../adr/ADR-0645.md)
- 关联：[ADR-0543](../../../adr/ADR-0543.md)、[ADR-0643](../../../adr/ADR-0643.md)、[数据根归属规范](../../../specs/2026-11-26-sage-root-ownership-spec.md)、[根归属票据](../../../plans/2026-11-26-sage-root-ownership-tickets.md)、[后端闭环票据](../../../plans/2026-12-07-backend-closure-knowledge-rag-tickets.md)、[五腿签名运行时实证](../../../evidence/2026-12-08-br76-br78-startup-migration-seal-verification.json)

## Problem

在完成 `0.2.5` 公证包隔离根 7 腿实测后，`BC-18` 在 macOS 本机代码面仅剩两项未闭合门槛：

1. **非空旧未绑定根缺少启动重分类与保管人批准 UX（`BR-76` / `O07` / `O08`）**：`evaluateStartupRootActivation` 默认把当前正式根路径作为 `formalRoot` 传入 `classifyDataRoot`，命中 `canonical === formal` 短路返回 `formal`。若直接打开 `enforcePackagedSeal=true`，要么会把升级用户的既有未绑定数据根当作全新根静默自动认领（违反 `O07`），要么直接阻断升级用户且无官方交互恢复入口。
2. **生产封印未接入真实 `safeStorage` 往返核验与首启模板准入（`BR-78` / `O02` / `O04` / `O15`）**：`main/index.ts` 未开启 `enforcePackagedSeal: true`，`readRootOwner` 仅校验 JSON 语法而未校验本机钥匙串能否真正解密 `sealedIdentity`（`BR-58` 已实测空密文不抛异常、跨身份密文下 `isEncryptionAvailable()` 仍为 `true`）；同时打包首启若先写 `root-owner.json`，紧随其后的 `assertBundledProfileAdmissibleSync` 会因未登记该文件而误判 `not pristine`。

## Decision

1. **单一空根扫描器与首启 `root-owner.json` 准入（[ADR-0645](../../../adr/ADR-0645.md) D1）**：
   - 在 `apps/sage-shell/src/profile/bundled-profile.ts` 抽出 `scanPristineSageDataRootSync` 并导出 `isPristineSageDataRootSync`；
   - owner 绑定前以 `admitRootOwner=false` 精确区分全新首启空根（仅含空骨架目录、`electron/**`、容忍遗留名与当前进程 `root-lock.json`）与含任何历史状态的旧未绑定根；
   - `assertBundledProfileAdmissibleSync` 以 `O_RDONLY | O_NOFOLLOW` + `0600` 权限位 + 四键 `sage.root-owner.v1` 模式校验放行同次首启刚写入的 `root-owner.json`，保障 `accept-dmg.mjs` 首启物化零回归。
2. **`safeStorage` 往返密封与启动解封核验（[ADR-0645](../../../adr/ADR-0645.md) D2）**：
   - 在 `root-boot-controller.ts` 新增 `createSafeStorageOwnerCipher`，`sealIdentity` 执行 `encryptString` 后立即调用 `decryptString` 比对原文一致才落盘 base64；
   - 在 `root-owner.ts` 新增 `verifyRootOwnerSeal`，启动时对既有 `root-owner.json` 强制解封并验证主体明文非空、无控制字符/替换符且匹配合法主体语法，防御空 buffer 与跨钥匙串密文，失败返回 `root-owner-invalid` 且不触碰原文件；
   - 未签名开发运行（`!app.isPackaged`）维持 `deferred`，避免未签名 Electron 触发 macOS 钥匙串授权阻塞。
3. **Host 前交互式旧根迁移确认与 `--sage-root` 独立空根重启（[ADR-0645](../../../adr/ADR-0645.md) D3）**：
   - 在 `persistence/data-files.ts` 登记 `rootMigrationBackup: 'root-migration-backup.json'`（唯一写者 `main/shell/root-migration.ts`）；
   - 在 `root-migration.ts` 实现只读元数据巡检 `inspectLegacyRootForMigration`（跳过 `electron`/`node_modules`，不读任何业务文件正文）与带 TOCTOU 摘要复核的 `recordLegacyRootBackupReceipt`；
   - 新增无 Electron 依赖的 `main/shell/root-startup-gate.ts` 并通过 `main-boot-resilience.ts` 接入 `main/index.ts`（保持 `index.ts` `1674` 行不变）：持锁拦截 `legacy-unbound-root` 时在 profile 物化与 Host 启动前弹出原生三选一维护对话框（确认绑定 / 选择独立新空目录并以 `--sage-root=<absPath>` 重启 / 零字节改动取消退出）；`root-owner-lock.json` 映射删除锁根直接硬拒绝。

## Alternatives considered

- **在 `classifyDataRoot` 内部移除 `canonical === formal` 分支**：否决。`classifyDataRoot` 同时服务于工作区领养与文件来源保护根识别（`root-identity.spec.ts` 钉死配置的正式根无论内部目录如何均属受保护 `formal` 根）；在 `evaluateStartupRootActivation` 对 `owner=absent` 的正式启动叠加 `isPristineSageDataRootSync` 判定，既保持受保护根集合不缩小，又精确拦截未绑定旧根。
- **在渲染层登录页增加「认领旧目录」复选框**：否决。`BR-60` 与 [数据根归属规范](../../../specs/2026-11-26-sage-root-ownership-spec.md) §6.1 明令禁止以首次登录普通勾选代替保管人维护签认，且渲染层加载前已完成 profile 对账与 Host 启动。

## Consequences

- 定向单测 `root-startup-gate.spec.ts`、`bundled-profile.spec.ts`、`bc18-root-ownership-wiring.spec.ts` 等 9 套件 64 项测试全绿，并在 Developer ID 签名且双公证的 `0.2.5` `Sage` 二进制上跑通五腿隔离实证（[2026-12-08-br76-br78-startup-migration-seal-verification.json](../../../evidence/2026-12-08-br76-br78-startup-migration-seal-verification.json)）。
- 按 `billing-desktop-reuse-admission.mjs` 依赖闭包约束，在 `BR-54`–`BR-60` 跨平台/前置实验未全量标 `completed` 前，`BR-76`、`BR-78` 与汇总票 `BR-03` / `BC-18` 票头状态继续诚实保持 `blocked`。
