---
title: Wave S3-Desktop 动态版本单一真源、README 法医守卫与本机 DMG 彩排
doc_type: note
module: sage-shell
topic: wave-s3-readme-restore-dynamic-version-and-dmg-rehearsal
status: implemented
created: 2026-12-23
updated: 2026-12-23
owner: Sage
source: docs/adr/ADR-0706.md
---

# Wave S3-Desktop 动态版本单一真源、README 法医守卫与本机 DMG 彩排

## Problem

1. Wave S2 前置口径称根 `README.md` 被误截断 117 行。全 git 历史核查显示根 `README.md` 自 `69806403d` 起所有版本均为 212 行（最长版本），`81dd073b5` 与 `6193a99` 仅 4 行措辞差异，尾部完整；329 行文件实为 `packaging-sage/README.md`，未被截断。
2. `apps/sage-shell/src/` 的 `login-page.tsx`、`settings-profile-pane.tsx`、`desktop-protocol.ts` 回退字符串以及 `packaging-sage/scripts/lib.mjs`、`scripts/acceptance/root-ownership-matrix.mjs`、web-harness 夹具与 `wave-f8` 测试仍硬编码 `0.2.11`，下一波 `Wave S4` 升版（如 `0.3.0`/`0.2.12`）会出现旧版号残留或脚本炸雷。
3. 本波尚未实装构建并跑穿 `.dmg`、`-mac.zip` 与全尺寸更新包 SHA-256 热更新彩排。

## Decision

采用 [ADR-0706](../../../adr/ADR-0706.md)。

- 不虚构 117 行 README 章节；保留经验证的 212 行根 `README.md`，以持久化单测锁死关键章节、`>=200` 行基线、可达相对链接与内部代码 ID 卫生。
- 新增 `apps/sage-shell/src/product/shipped-version.ts` 作为桌面 UI 版本解析单一入口；构建脚本从 `packaging-sage/product.json` 注入 `__SAGE_PRODUCT_VERSION__`，主进程通过 `setDesktopDocumentAppVersion(app.getVersion())` 注入 `<meta name="sage-app-version">`；`login-page.tsx`、`settings-profile-pane.tsx` 与 web-harness 夹具移除 `0.2.11` 硬编码回退。
- `desktop-protocol.ts` 回退值由协议下限元组派生并导出 `resolveDefaultDesktopVersionFrom`；`packaging-sage/scripts/version-policy.mjs` 提供 `^\d+\.\d+\.\d+$` SemVer 校验，`lib.mjs` 改为校验 SemVer 而非写死 `0.2.11/1`；`scripts/acceptance/product-release.mjs` 让 `root-ownership-matrix.mjs` 从 `product.json.version` 派生 DMG 文件名。
- 本波在 `/private/tmp/sage-s3-dmg-rehearsal/` 组装真实 `.dmg` 与 `-mac.zip` 并跑本机验收与全尺寸更新包演练；**不调用 `xcrun notarytool submit`**，五项发版冻结文件保持零字节改动。

## Alternatives considered

- 凭空补写 117 行 README 或把守卫写成 `>=300` 行：与 git 事实矛盾并制造幻觉文档，拒绝。
- 为彩排修改冻结的 `packaging-sage/product.json` 关闭公证：违反发版冻结红线，拒绝。
- 仅改 UI 字符串而保留脚本硬编码：下一波升版仍会在打包/验收链炸雷，拒绝。

## Consequences

- 修改 `packaging-sage/product.json` 的 `version` 后，构建常量、运行时 meta、`01/25/78` UI 文本、协议头、打包配置校验与根归属矩阵 DMG 路径自动联动。
- 当前 `0.2.11` 渲染输出逐字不变；模拟 `0.3.0` 与 `0.2.12` 由 `wave-s3-dynamic-version-and-readme-guard.spec.ts` 锁死。
- 真实公证与正式发版证据仍留待下一波 `Wave S4` 创始人签批锁定。

## Verification

- 本机彩排基于提交 `9a7c38e4b7d774ae83f9f98c66682c0fa60843f5`，发版冻结文件相对 `6193a9939794da73eb613c97a9ee4b63d8d7b9da` 均为 0 字节改动。
- `Sage-0.2.11-arm64.dmg`：470,417,240 字节，SHA-256 `213c30543cccf6b0ef0c0d4058f0f838cc98c9ad9f14465a9d7d7538724bc5e7`；`Sage-0.2.11-mac.zip`：324,629,628 字节，SHA-256 `0d4e797c6ae59231eeb6da588f977299e30573283300ff354942dfd8138c57b8`。
- 本地签名：`codesign --verify --deep --strict` 输出 `valid on disk` 与 `satisfies its Designated Requirement`；`xcrun stapler validate` 退出 65（`does not have a ticket stapled to it`，本波禁止调用 `xcrun notarytool submit`，属预期边界）。
- 真机 UI 探针：S001 登录页 1440×900 落款为 `Sage v0.2.11 · 数据只保存在这台电脑上，不会上传。`；侧栏 8 导航（工作流、进行中、收件、成果、专家、知识中心、扩展、自动化）切换 `8/8`；离线字体加载 2 个族（Manrope、Noto Sans SC）；专家 `.webp` 头像 `53/53` 加载，样例 `naturalWidth=256`。
- `desktop-live-check.mjs --phase baseline` 在挂载 DMG 上退出 1：脚本先卡在已退役选择器 `.welcome-heading .tree-stamp`（注释自述已退役，与前置 `treeStamp=false` 断言冲突）；临时修正选择器后通过登录/设置/主页几何，再卡在旧发送按钮禁用断言（`false !== true`）。当前源码已无 `先接入工作区并创建事项`、`发送尚未接通`、`工作区文件尚未接通`、`搜索不可用` 等旧文案，属既有脚本漂移，本波未改写该验收脚本。
- `root-ownership-matrix.mjs --use-mock-keychain` 退出 0：`sourceCommitMatches=true`、`worktreeClean=true`、`codesignStrictVerified=true`、`staplerValidated=false`、`spctl=not-confirmed`；新根冷启动 `profileMarker=installed`、`hostReady=true`、`root-owner.json` 0600/`sage.root-owner.v1`/`formal`/`sealedIdentityLength=68`/无明文身份；干净退出移除 `root-lock.json`；二次热启动 `profileMarker=existing`、`ownerUnchanged=true`；重复实例拒绝且锁令牌保留；stale/malformed/mixed 拒绝对旧根零改动；tampered/legacy 仅创建 0600 `root-lock.json`（`heldLockOnly=true`）；signed-out 业务门控 `state`/`sessionSend` 均返回 `identity-refresh-unavailable` 且凭据库/业务配置缺失；O01–O22 计 6 verified / 16 partial / 0 gap，`preLockZeroWriteGapObserved=false`。`artifactValid=false` 与 `passed=false` 仅因本波未公证导致 `staplerValidated=false`（且 DMG 彩排产物位于 `/private/tmp`）。
- 全尺寸更新彩排：本地 `127.0.0.1` HTTP 托管 `Sage-0.2.11-mac.zip`（324,629,628 字节）并模拟 `0.2.99` 清单；`outcomeState=ok`、`statusState=downloaded`、`downloadPercent=100`、流式 SHA-256 与清单一致、`verifiedLocalFeedSha256` 一致、`auditEntries=1`、`elapsedMs=578`、RSS `96MB -> 100MB`。
- 未运行边界：未调用 `xcrun notarytool submit`；`dmg.sh`/`write-update-manifest.mjs`/`accept-dmg.mjs` 因公证回执门控未通过；彩排 DMG 以 `hdiutil create -srcfolder` 直出，不含自定义 Finder `.DS_Store`/背景图布局。
