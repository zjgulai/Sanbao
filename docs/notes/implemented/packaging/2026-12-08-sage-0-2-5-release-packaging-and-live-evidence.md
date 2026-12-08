---
title: Sage 0.2.5 发布批次升版、双公证重打包与实机真链验收记录（SRG-07）
doc_type: note
module: packaging-sage
topic: sage-0-2-5-release-packaging-and-live-evidence
status: stable
created: 2026-12-08
updated: 2026-12-08
owner: self
source: human+ai
---

# Sage 0.2.5 发布批次升版、双公证重打包与实机真链验收记录（SRG-07）

- 日期：2026-12-08
- 决策：[ADR-0643](../../../adr/ADR-0643.md)
- 票据：[SRG 执行票据](../../../plans/2026-12-08-sage-full-closure-and-stitch-redesign-tickets.md)
- 关联：[ADR-0642](../../../adr/ADR-0642.md)、[ADR-0634](../../../adr/ADR-0634.md)、[ADR-0538](../../../adr/ADR-0538.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0626](../../../adr/ADR-0626.md)

## Problem

当前发布证据指针 [current-release-manifest.json](evidence/current-release-manifest.json) 仍指向 `0.2.4`（源提交 `fa82b7623`）。自 `0.2.4` 发布以来，`main` 已合入 `ADR-0634` 至 `ADR-0642` 共九个架构批次：

1. Gate 0 运行时收口、53 席专家预设按需懒挂载（Host RSS `-79.1 MB`）、`TokenVault` `safeStorage` 密封持久化与飞书 `pbbp2.Frame` WebSocket 长连接（[ADR-0634](../../../adr/ADR-0634.md)）；
2. UI/UX 工艺四波次（Dynamic Type 七级字号、CSS 弹簧动效、窗口几何与草稿恢复、AI 引用信任分级与高风险两段审批，[ADR-0635](../../../adr/ADR-0635.md)–[ADR-0641](../../../adr/ADR-0641.md)）；
3. Stitch 2.7 四层结构圆角（`6 / 10 / 14 / 999 px`）与模态对话框解剖统一、流式落盘原地 DOM 恒常性、`sage.settings.v1` `uiSession` 冷启动持久化、`release-update-feed.sh` 更新源流水线及 4 项跨境试点技能进市场（[ADR-0642](../../../adr/ADR-0642.md)）。

按 [ADR-0626](../../../adr/ADR-0626.md) D2「工作树绿不算构建绿」，未升版并重跑 `packaging-sage` 双公证与 `DMG-06` 验收前，安装态 `Sage.app` 仍停留在旧 `3px` 几何与旧运行时。

## Decision

1. **版本递增至 `0.2.5`（build `1`）**：同步更新 [product.json](../../../../packaging-sage/product.json)、[lib.mjs](../../../../packaging-sage/scripts/lib.mjs) 与 [README.md](../../../../packaging-sage/README.md)，维持 `arm64`、`distribution: "release"`、`trialBuild: false`、`signing.mode: "developer-id"` 与 `signing.notarized: true`。
2. **两段式干净溯源构建**：先将 `0.2.5` 升版与本记录提交冻结 `HEAD`（保证 `relevantTrackedWorktreeClean === true`），再依次运行 `pnpm --dir apps/sage-shell build`、`produce-inputs.sh`、`assemble.sh`（含非机密 OIDC 部署配置与 `verify-mcp-build-capability.mjs`）、`sign.sh`、`notarize.sh --app`、`release-update-feed.sh`、`dmg.sh`、`notarize.sh --dmg`、`accept-dmg.mjs` 与 `promote-evidence.mjs`。
3. **同批验证 Squirrel 更新产物与实机多轮真链**：对已公证并装订票据的 `0.2.5` `Sage.app` 实跑 [release-update-feed.sh](../../../../packaging-sage/release-update-feed.sh) 验证 `Sage-0.2.5-mac.zip` 与 `latest-mac.json` 闭环，并在隔离根完成 DeepSeek 多轮对话、冷重启 `uiSession` 恢复与飞书 `BoBo` WebSocket 长连接握手在环取证。
4. **修复 `produce-inputs.mjs` 运行时闭包安装参数**：Wave B（[ADR-0633](../../../adr/ADR-0633.md)）将文档解析依赖 `fflate` / `mammoth` / `unpdf` 声明在 `apps/sage-shell/package.json` 的 `dependencies`，而 [produce-inputs.mjs](../../../../packaging-sage/scripts/produce-inputs.mjs) 历史携带 `--dev` 导致 `pnpm install` 跳过 `dependencies`。移除 `--dev` 以离线安装完整锁文件依赖，再由既有 `pruneInstalledDependencyClosure` 精确裁剪至可达图（实测收敛为 `37` 个包）。
5. **修复打包首启空根 `root-lock.json` 准入冲突（D5）**：`0.2.4` 之后合入的启动互斥调整将 `acquireStartupLock(paths.root)` 前置到 `assertBundledProfileAdmissibleSync(paths)` 之前，导致打包态首次面对空 `SAGE_ROOT` 启动时在根目录产生当前进程 `root-lock.json` 并被误判为 `not pristine`。现将 `ROOT_LOCK_FILE` 与 `parseRootLockHolder` 单一真源收归 [bundled-profile.ts](../../../../apps/sage-shell/src/profile/bundled-profile.ts)（由 [root-lock.ts](../../../../apps/sage-shell/src/main/shell/root-lock.ts) 复用导入并重导出），`assertBundledProfileAdmissibleSync` 通过 `O_RDONLY | O_NOFOLLOW` + `fstatSync` 仅豁免精确 3 字段且 `pid === activeLockPid`（默认 `process.pid`）的当前进程锁记录；异进程 PID、畸形 JSON、附加字段与符号链接继续 fail-closed 拦截。

## Alternatives considered

- **维持 `0.2.4` 版本号原地重打包**：否决。违反 [ADR-0539](../../../adr/ADR-0539.md) 版本单调递增原则，且会导致新旧 `Sage-0.2.4-arm64.dmg` 字节摘要冲突。
- **回退 `local-self-signed` 仅打未公证内测包**：否决。本机已具备有效 Developer ID 证书与 `sage-notary` 凭据链，降级会破坏 `product.json` 的 `distribution: "release"` 门禁不变量且无法实测 `release-update-feed.sh` 公证校验。

## Consequences

- `Sage-0.2.5-arm64.dmg` 与 `Sage-0.2.5-mac.zip` / `latest-mac.json` 在 `packaging-sage/release/` 就位（二进制不入 Git），`current-release-manifest.json` 晋级指向 `0.2.5` 双公证验收证据包。
- 公证批次仍受 [ADR-0539](../../../adr/ADR-0539.md) 边界约束：代表本机 Developer ID + Apple Notarization + `DMG-06` 安装后验收通过，不等同于云端计费（`SRG-10`）与外部租户生产 MCP 签认（`SRG-09`）完成。
