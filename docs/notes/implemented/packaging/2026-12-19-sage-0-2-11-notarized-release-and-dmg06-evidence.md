---
title: Sage v0.2.11（5f747f130）正式双公证产物与 DMG-06 真包验收证据归档
doc_type: note
module: packaging-sage
topic: sage-0-2-11-notarized-release-and-dmg06-evidence
status: stable
created: 2026-12-19
updated: 2026-12-19
owner: self
source: human+ai
---

# Sage v0.2.11（`5f747f130`）正式双公证产物与 DMG-06 真包验收证据归档

- 日期：2026-12-19
- 冻结源提交与版本标签：`5f747f1301e481d0e627da794bd239786ac696ed`（`v0.2.11`）
- 关联决策：[ADR-0687](../../../adr/ADR-0687.md)、[ADR-0688](../../../adr/ADR-0688.md)、[ADR-0689](../../../adr/ADR-0689.md)、[ADR-0690](../../../adr/ADR-0690.md)、[ADR-0691](../../../adr/ADR-0691.md)、[ADR-0539](../../../adr/ADR-0539.md)
- 前序批次记录：[0.2.11 Store 可选权限早期批次记录](2026-12-16-sage-0-2-11-store-optional-scope-release.md)

## Problem

Wave H1/H2（[ADR-0687](../../../adr/ADR-0687.md) 至 [ADR-0691](../../../adr/ADR-0691.md)，涵盖原生 `sage://` Store AccessPlan 配对、四大跨境确定性核算器、5 套三元主题、Stitch 2.7 `125/125` 屏对齐）及 `packaging-sage` macOS `/tmp -> /private/tmp` 软链根路径 `realpathSync` 归一化修复合入后，需在不改动 [product.json](../../../../packaging-sage/product.json) 版本号（`0.2.11/1`）的前提下，于冻结源提交 `5f747f1301e481d0e627da794bd239786ac696ed` 完成 `81/81` `gate:strict` 终核、正式 Developer ID 签名、Apple 双公证与 `DMG-06` 真包验收，并在 `v0.2.11` 标签之后独立归档公证回执与产物摘要。

## Decision

1. **冻结源与原位打标**：以 `5f747f1301e481d0e627da794bd239786ac696ed`（`relevantTrackedWorktreeClean: true`）作为唯一构建锚点，实跑 `pnpm run gate:strict` `81/81` 全绿后原位创建附注标签 `v0.2.11`，不执行 `rebase` 或 `commit --amend`。
2. **隔离目录正式双公证构建**：在仓外隔离目录 `/private/tmp/sage-release-0.2.11/` 注入生产公开 Logto OIDC 与 Cloud Commerce / Store MCP 构建元数据，完成 `produce-inputs.sh` → `assemble.sh` → `sign.sh --execute` → `notarize.sh --app --execute` → `release-update-feed.sh --execute` → `dmg.sh --execute` → `notarize.sh --dmg --execute` 全链路构建与票据装订（staple）。
3. **后置纯文档留痕**：本归档记录作为 `v0.2.11` 标签之后的独立文档提交落入 `main`，保持 `v0.2.11` 标签精确指向已公证二进制内嵌的 `source.commit`（`5f747f1301e481d0e627da794bd239786ac696ed`）。

## Alternatives considered

- **在 `5f747f130` 上 `commit --amend` 塞入公证后置文档**：否决。会改变 Git 提交 SHA，导致已公证 `Sage-0.2.11-arm64.dmg` 内嵌 `sage-build.json` 的 `source.commit` 与仓库历史失配。
- **改写仓内 `packaging-sage/release/` 既有归档产物**：否决。仓外 `/private/tmp/sage-release-0.2.11/release/` 隔离保留可供官网发布泳道直接读取上传，同时保持工作树零未跟踪产物。

## Consequences

- `v0.2.11` 标签精确绑定 `5f747f1301e481d0e627da794bd239786ac696ed`，与已公证 `Sage-0.2.11-arm64.dmg` 及 `Sage-0.2.11-mac.zip` 内嵌构建印章一致。
- 隔离产物保留于 `/private/tmp/sage-release-0.2.11/release/` 供生产发布源同步；本机 `/Applications/Sage.app` 与用户日常数据根未受触碰。

## Verification

1. **冻结源严苛门禁（`5f747f1301e481d0e627da794bd239786ac696ed`）**：
   - `CI=1 pnpm run gate:strict`：退出码 `0`，**`81/81` 项 100% 通过**（`expected=1401, discovered=1401, checked=1401, skipped=0, failed=0`），其中 `sage-release-worktree-clean` 通过、`sage-idle-render` 60 秒窗口 `productFrames=0`（`style=14, layout=3, cpu=97ms`）。
2. **Developer ID 代码签名**：
   - 签名身份：`Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`
   - 证书 SHA-256：`9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`
   - 证书 SHA-1：`b88044e081c44b44605ccfd45a136950d785d4c8`
   - 45,132 文件、32 个 `arm64` Mach-O 叶到根签名、安全时间戳与 Hardened Runtime 校验通过。
3. **注入的生产公开构建参数**：
   - `SAGE_OIDC_ISSUER=https://auth.sagegogo.com/oidc`
   - `SAGE_OIDC_CLIENT_ID=4vbx77q3uad757gpcl9oj`
   - `SAGE_OIDC_REDIRECT_URI=http://127.0.0.1:3000/callback`
   - `SAGE_OIDC_RESOURCE=https://api.sagegogo.com`
   - `SAGE_OIDC_SCOPES="openid profile offline_access urn:logto:scope:organizations desktop.commerce.read desktop.store"`
   - `SAGE_BUILD_CLOUD_COMMERCE_BASE_URL=https://sagegogo.com`、`SAGE_BUILD_CLOUD_COMMERCE_WEBSITE_URL=https://sagegogo.com`、`SAGE_BUILD_CLOUD_STORE_MCP_URL=https://store.sagegogo.com/mcp/v1`、`SAGE_UPDATE_FEED_URL=https://sagegogo.com/releases/latest-mac.json`
4. **Apple 双公证与 Stapler 回执（Keychain Profile `sage-notary`）**：
   - `Sage.app`：Submission ID `5581699e-848b-4124-af92-01f11cd7d72d`，Status `Accepted`，`stapledAt: 2026-12-19T09:05:02.229Z`，staple 后 `appTreeSha256: cd6df90e755e87cca512d741e1b787becd2eeb689400a6769c4c642ad57d6490`。
   - `Sage-0.2.11-arm64.dmg`：Submission ID `864021d4-42ef-4018-af90-956af2f71072`，Status `Accepted`，`stapledAt: 2026-12-19T09:20:10.391Z`，staple 后 `.manifest.json` 已重签并绑定最终字节摘要。
5. **正式产物精确字节数与 SHA-256（`/private/tmp/sage-release-0.2.11/release/`）**：
   - `Sage-0.2.11-arm64.dmg`：`532,221,845` bytes，SHA-256 `a930f3b46b5ca535ab53743560ed2a77b5d0012bea2d5e8bbf96f26199578cc0`
   - `Sage-0.2.11-mac.zip`：`359,322,277` bytes，SHA-256 `c038f7e1578cc1844d6f962d225f89f5c0edc1e72fa4c0040c8be42865517f4d`
   - `latest-mac.json`：`650` bytes，SHA-256 `fd173be43b19e545421c7f1fcde382e1449a82c2665dcc8c133bb37825760673`（`version: 0.2.11`，`url: https://sagegogo.com/releases/Sage-0.2.11-mac.zip`，`sha256` 与 zip 一致）
6. **真包验收（`DMG-06` 与根归属矩阵）**：
   - `accept-dmg.mjs`（`--expect-source-commit 5f747f1301e481d0e627da794bd239786ac696ed`）：`kind=sage.packaged-acceptance.v1`、`passed=true`；`spctl` 返回 `accepted`（`source=Notarized Developer ID`）；`firstLaunch`（空根首启安装 bundled profile）、`restart`（同根冷重启复用）、`knowledge`（知识中心三视口）、`gatekeeper`（经 LaunchServices `open` 启动）四阶段全部通过，7 项进程组/CDP 端口/镜像卸载 `cleanup.*` 全为 `true`。
   - `root-ownership-matrix.mjs`：退出码 `0`，`summary={verified:6, partial:16, gap:0}`，`signedOutBusinessDenied=true`、`preLockZeroWriteGapObserved=false`。
