---
title: Sage v0.3.0（90dcf0716）正式双公证产物与 GA 证据晋级记录
doc_type: note
module: packaging-sage
topic: sage-0-3-0-notarized-ga-release
status: stable
created: 2026-12-23
updated: 2026-12-23
owner: self
source: human+ai
---

# Sage v0.3.0（`90dcf0716`）正式双公证产物与 GA 证据晋级记录

- 日期：2026-12-23
- 构建源提交：`90dcf07167e4d2ea9d2aec7b94df8fce7fdf46c0`（Commit 1）
- 版本标签：`v0.3.0`（发布分支 `release/v0.3.0-ga-notarized`）
- 关联决策：[ADR-0707](../../../adr/ADR-0707.md)、[ADR-0706](../../../adr/ADR-0706.md)、[ADR-0703](../../../adr/ADR-0703.md)、[ADR-0697](../../../adr/ADR-0697.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0538](../../../adr/ADR-0538.md)
- 产品配置：[product.json](../../../../packaging-sage/product.json)
- 证据清单：[current-release-manifest.json](evidence/current-release-manifest.json)
- 根归属矩阵：[2026-12-23-signed-0-3-0-root-ownership-matrix.json](../../../evidence/2026-12-23-signed-0-3-0-root-ownership-matrix.json)
- 前序公证记录：[0.2.11 公证发布记录](2026-12-19-sage-0-2-11-notarized-release-and-dmg06-evidence.md)

## Problem

Wave S3（[ADR-0706](../../../adr/ADR-0706.md)）已将桌面出货版本收敛到 `packaging-sage/product.json` 单一真源，但在创始人下达正式签发令前，`product.json` 仍为 `0.2.11`、`assets/sage/manifest.json` 的权属/商标/视觉批准均为 `unapproved` 且 `releaseGate` 为 `blocked`，也未执行 Apple 官方公证与 `0.3.0` 真机验收。创始人（Jian Zhou / 深圳市众妙之门科技有限公司）现正式下达 `Wave S4-A` GA 发版签发令（[ADR-0707](../../../adr/ADR-0707.md)）：批准出货版本由 `0.2.11` 升级为 `0.3.0`（Git Tag `v0.3.0`），书面授权翻转 `assets/sage/manifest.json` 三项批准态并解封 `releaseGate`，授权调用 Developer ID（`KUCMBTLGS8`）与 `notarytool`（`sage-notary`）公证签发 `Sage-0.3.0-arm64.dmg` 与 `Sage-0.3.0-mac.zip`。

## Decision

1. **Commit 1（构建前准备，干净构建锚点）**：
   - 在 `release/v0.3.0-ga-notarized` 分支按 `scripts/generate-sage-assets.mjs` 的 Canonical JSON 算法翻转 `assets/sage/manifest.json` 的 `approval.rights`、`approval.trademark`、`approval.visual` 为 `approved`（`approvedBy: "Jian Zhou"`，`approvedAt: "2026-12-23T10:01:16.772Z"`），将 `releaseGate.status` 设为 `unblocked`，重算 `manifestCanonicalSha256 = 90ad757330efd75436447dd8d768cfe060029c6e659dac3a754e46e532118695`，同步 `scripts/generate-sage-assets.mjs` 与 `scripts/generate-sage-assets.test.mjs` 的批准态断言及未批准负向篡改断言。
   - 将 [product.json](../../../../packaging-sage/product.json) 升级为 `version: "0.3.0"`、`dmg.volumeName: "Sage 0.3.0"`、`dmg.fileName: "Sage-0.3.0-arm64.dmg"`，保留 `signing.notarized: true`、`KUCMBTLGS8` 与 `sage-notary` 配置；同步 `wave-m5` 冻结清单中 `packaging-sage/product.json` 的新 SHA-256 `0096f257794fddf97230292811261504ad7da673ad96d4c53e630b6edf09b1fb`。
   - 将 `apps/sage-shell/test/support/desktop-live-check.mjs` 的 `baseline` 从已退役 V1 选择器/占位文案升级为 Stitch 2.7 V2 真实界面不变量，并按 V2 实际门控对齐 `first-save`（`i18n.english-pack` 为 `deferred`，语言固定 `zh` 且 `en` 禁用）与 `baseline`/`knowledge` 写请求白名单；将 `apps/sage-shell/test/wave-f5-inbox-watch-and-b03.spec.ts` 的两处 15s 紧凑定时器超时放宽至 `30_000` ms（轮询窗口 20s）。
   - 刷新 `README.md`（升级至 `0.3.0`，官方下载页 `https://sagegogo.com/pages/download.html` 与自动更新源 `https://sagegogo.com/releases/latest-mac.json`）与 `CHANGELOG.md`（顶部新增 `## [0.3.0] - 2026-12-23（正式版发布）`）。
   - 提交 Commit 1：`90dcf07167e4d2ea9d2aec7b94df8fce7fdf46c0`，确认 `git status --porcelain -uall` 100% 为空。
2. **Step 2（Apple 官方双公证与真机硬验收）**：
   - 在干净 Commit 1 上注入生产公开构建参数，执行 `pnpm --dir apps/sage-shell build` → `produce-inputs.sh --replace` → `validate-inputs.mjs` → `assemble.sh` → `sign.sh --execute --identity-sha256` → `notarize.sh --app --execute` → `release-update-feed.sh --execute` → `dmg.sh --execute` → `notarize.sh --dmg --execute`。
   - 对公证装订后的 `Sage-0.3.0-arm64.dmg` 实跑 `accept-dmg.mjs` 与 `desktop-live-check.mjs --phase baseline`；对已签名 `Sage.app` 实跑 `root-ownership-matrix.mjs --use-mock-keychain`；以真实 `Sage-0.3.0-mac.zip` 与 `latest-mac.json` 在本地 `127.0.0.1` HTTP 更新源执行 `0.2.11 → 0.3.0` 全尺寸更新演练。
3. **Step 3（证据晋级、众测包与签发）**：
   - 运行 `promote-evidence.mjs --replace` 将 17 份真实验收证据晋级至 [current-release-manifest.json](evidence/current-release-manifest.json) 与 `docs/notes/implemented/packaging/evidence/f00df9298fe3dc03383038cb6356771b53327a5f5a6a5d84f633888a754e9e98-3e7bf5cc260affb8/`。
   - 构建离线锁死众测包 `sanbao-v2-crowdtest-0.3.0.tar.gz`，将公证成品与更新清单复制到跨仓交接目录 `sage-ga-0.3.0-handoff/`，清理 `apps/sage-shell/dist/web-harness`、`packaging-sage/staging` 与挂载卷。
   - 新增 [ADR-0707](../../../adr/ADR-0707.md) 与本记录，同步 `docs/adr/README.md` 与 `docs/adr/decisions.json`，提交 Commit 2 后复验 `pnpm run test:gate` 与 `pnpm run gate:strict` `81/81` 全绿，快进合并至 `main` 并推送 `origin/main` 与附注标签 `v0.3.0`。

## Alternatives considered

- **保留 `0.2.11` 或只做本地 ad-hoc 签名**：否决，违反创始人 `Wave S4-A` 正式签发令与 Apple 官方公证要求。
- **在脏工作区或提交前运行 `produce-inputs`**：否决，会导致 `input-build-stamp.json` / `sage-build.json` 的 `sourceCommitMatches` 或 `worktreeClean` 失配，破坏公证源锚点。
- **在 Commit 1 上手工伪造临时 `current-release-manifest.json` 以凑够 `81/81`**：否决，门禁 `sage-release-evidence` 明确要求真实 `accept-dmg` 证据与 `promote-evidence` 晋级；Commit 1 阶段唯一红项由 Commit 2 真实证据解锁。
- **跳过 `desktop-live-check.mjs --phase baseline` 仅以 `accept-dmg.mjs` 代替**：否决，V2 `baseline` 断言必须在公证装订后的真机 `Sage.app` 上独立实跑退出 `0`。

## Consequences

- `Sage v0.3.0` 正式公证 GA 产物（`Sage-0.3.0-arm64.dmg`、`Sage-0.3.0-mac.zip`、`latest-mac.json`）与 `v0.3.0` 附注标签精确绑定到构建源 `90dcf07167e4d2ea9d2aec7b94df8fce7fdf46c0`。
- 跨仓交接目录包含公证装订成品、更新清单、离线众测包与机器可读 `ga-handoff-manifest.json`，可供官网下载页与自动更新源直接读取。
- 五项发版冻结文件（`contracts-pin.json` 保持 `049ea001` `36/36`、两份 `2026-11-26-billing-accounts-*.json`、`apps/sage-shell/DESIGN.md`、`docs/evidence/dev-00/*`）保持零字节改动，`106/106` 路由零新增，临界文件行数与 `desktop-bundle.js <= 3,330,000 B` 零越界。

## Verification

1. **Commit 1 与门禁读数（`90dcf07167e4d2ea9d2aec7b94df8fce7fdf46c0`，`git status --porcelain -uall` 为空）**：
   - `assets/sage/manifest.json`：`approval.rights/trademark/visual = approved`、`releaseGate.status = unblocked`、`manifestCanonicalSha256 = 90ad757330efd75436447dd8d768cfe060029c6e659dac3a754e46e532118695`；`node scripts/generate-sage-assets.mjs --check` 通过，`SAGE_TEST_SOURCE=assets/figma-sage-mark/Sage_ribbon_mark.svg node --test scripts/generate-sage-assets.test.mjs` `2/2` 通过。
   - `verify-pin 36/36`（`CI=1 node scripts/test.mjs run test/contracts-pin-integrity.spec.ts`）：退出 `0`，`3/3` 通过，`contracts-pin.json` 保持 `049ea001141b409ede03a11242c32ca57ab09bc6`。
   - `pnpm --dir apps/sage-shell typecheck`：退出 `0`。
   - `pnpm --dir apps/sage-shell test`：退出 `0`，`661/661` 文件通过（`6091 passed, 1 skipped`）。
   - `pnpm run test:gate`：退出 `0`，`599 pass, 0 fail, 2 skipped`（`1..601`）。
   - `CI=1 pnpm run gate:strict`（Commit 1）：`80/81` 通过；唯一失败项为 `sage-release-evidence`（`product.json` 已为 `0.3.0` 而 `current-release-manifest.json` 仍为 `0.2.11`，按门禁规则须待 Commit 2 真实公证验收证据晋级解锁，未伪造）。
2. **Developer ID 代码签名**：
   - 签名身份：`Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`
   - 证书 SHA-256：`9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`
   - 证书 SHA-1：`b88044e081c44b44605ccfd45a136950d785d4c8`
   - `codesign --verify --deep --strict packaging-sage/staging/Sage.app` 通过，Hardened Runtime 与安全时间戳生效；`spctl -a -vv` 返回 `accepted`（`source=Notarized Developer ID`）。
3. **注入的生产公开构建参数**：
   - `SAGE_OIDC_ISSUER=https://auth.sagegogo.com/oidc`
   - `SAGE_OIDC_CLIENT_ID=4vbx77q3uad757gpcl9oj`
   - `SAGE_OIDC_REDIRECT_URI=http://127.0.0.1:3000/callback`
   - `SAGE_OIDC_RESOURCE=https://api.sagegogo.com`
   - `SAGE_OIDC_SCOPES="openid profile offline_access urn:logto:scope:organizations desktop.commerce.read desktop.store"`
   - `SAGE_BUILD_CLOUD_COMMERCE_BASE_URL=https://sagegogo.com`
   - `SAGE_BUILD_CLOUD_COMMERCE_WEBSITE_URL=https://sagegogo.com`
   - `SAGE_BUILD_CLOUD_STORE_MCP_URL=https://store.sagegogo.com/mcp/v1`
   - `SAGE_UPDATE_FEED_URL=https://sagegogo.com/releases/latest-mac.json`
4. **构建印章与源一致性**：
   - `packaging-sage/staging/input/input-build-stamp.json`：`headCommit = 90dcf07167e4d2ea9d2aec7b94df8fce7fdf46c0`，`desktopBundleSha256 = 505053e71ba2c921c8586ae5c3ca62780ef85627904097c67e2d54ad5e0471d3`，`producedAt = 2026-12-23T11:08:24.572Z`。
   - `Sage.app/Contents/Resources/sage-build.json`（schemaVersion 4）：`product.version = 0.3.0`、`build = 1`、`architecture = arm64`、`distribution = release`、`trialBuild = false`、`source.commit = 90dcf07167e4d2ea9d2aec7b94df8fce7fdf46c0`、`source.relevantTrackedWorktreeClean = true`。
5. **Apple 双公证与 Stapler 回执（Keychain Profile `sage-notary`）**：
   - `Sage.app`：Submission ID `ef7143d8-aae9-494c-aabd-e7f73055bfab`，Status `Accepted`，`stapledAt: 2026-12-23T11:23:07.661Z`，`targetSha256 / appTreeSha256: 93134f48f78f51ebde1bf9b457a80153d3489682c2f55dc7ebc85091341c4351`。
   - `Sage-0.3.0-arm64.dmg`：Submission ID `8600009c-cb3c-4a49-b938-37301538155b`，Status `Accepted`，`stapledAt: 2026-12-23T11:38:01.015Z`，`targetSha256: f00df9298fe3dc03383038cb6356771b53327a5f5a6a5d84f633888a754e9e98`。
   - `xcrun stapler validate` 对 `Sage.app` 与 `Sage-0.3.0-arm64.dmg` 均返回 `The validate action worked!`。
6. **正式产物精确字节数与 SHA-256**：
   - `Sage-0.3.0-arm64.dmg`：`445,186,776` bytes，SHA-256 `f00df9298fe3dc03383038cb6356771b53327a5f5a6a5d84f633888a754e9e98`
   - `Sage-0.3.0-mac.zip`：`324,631,914` bytes，SHA-256 `db4a25a011045ccda9ebf254fd150e6b481b96f172968f582f9e8e4683f29a5f`
   - `latest-mac.json`：`642` bytes，SHA-256 `f6ff7d5d13ade875868ef565bffeca018821c8a3b2e1f5cf8400842085d6332d`（`version: 0.3.0`，`url: https://sagegogo.com/releases/Sage-0.3.0-mac.zip`，`sha256` 与 zip 一致）
7. **公证成品真机硬验收（全退出码 `0`）**：
   - `accept-dmg.mjs`（`--expect-source-commit 90dcf07167e4d2ea9d2aec7b94df8fce7fdf46c0`，`RUN_ID=dmg-06-acceptance-0-3-0-20261223-194405`）：退出 `0`，`kind=sage.packaged-acceptance.v1`、`passed=true`；`firstLaunch`、`restart`、`knowledge`、`gatekeeper`（经 LaunchServices `open`）四阶段全部通过，`cleanup` 7 项（`firstProcessGroupEmpty`、`restartProcessGroupEmpty`、`knowledgeProcessGroupEmpty`、`firstCdpPortClosed`、`restartCdpPortClosed`、`knowledgeCdpPortClosed`、`dmgDetached`）全为 `true`；证据晋级至 `current-release-manifest.json` 与 17 文件证据包。
   - `desktop-live-check.mjs --phase baseline`（对公证装订 `Sage.app` 独立实跑）：退出 `0`；`01` 登录门控 `S001` 与 `Sage v0.3.0 · 数据只保存在这台电脑上，不会上传。`、`1440×900` 窗口几何、侧栏 `8/8` 导航、`53/53` `.webp` 256×256 头像、离线字体 `Noto Sans SC` 与 `Manrope` 均 `loaded`、未登录业务路由拒绝、`searchPosts=1` 全通过。
   - `root-ownership-matrix.mjs --use-mock-keychain`：退出 `0`，`kind=sage.root-ownership-matrix.v1`、`passed=true`、`artifactValid=true`、`sourceCommitMatches=true`、`worktreeClean=true`、`codesignStrictVerified=true`、`staplerValidated=true`、`spctl="accepted / Notarized Developer ID"`、`summary={verified:6, partial:16, gap:0}`、`signedOutBusinessDenied=true`、`preLockZeroWriteGapObserved=false`；脱敏读数已归档为 [2026-12-23-signed-0-3-0-root-ownership-matrix.json](../../../evidence/2026-12-23-signed-0-3-0-root-ownership-matrix.json)。
   - 本地 `127.0.0.1` HTTP 更新源 `0.2.11 → 0.3.0` 全尺寸真包演练：`manifestHits=1`、`zipHits=1`、`bytesServed=324,631,914`（与 `Sage-0.3.0-mac.zip` 字节一致）；流式 `createHash('sha256')` + `timingSafeEqual` 比对通过，审计末条为 `archive-integrity-verified`，落盘 `verified-local-feed.json`；真实 `ToplineUpdaterPill` 渲染 `更新已就绪 v0.3.0`；`install` 顺序 `['stage','drain','install']` 通过；`wave-f6-updater-sha256-and-release-preflight.spec.ts` `3/3` 通过。
8. **离线众测包与跨仓交接**：
   - `sanbao-v2-crowdtest-0.3.0.tar.gz`：`3,839,688` bytes，SHA-256 `50f67116773a891c319b213138d06aee09af415a552abce7bd507ee11384a89a`；构建摘要 `lockOffline: true`、`withBaselines: false`、`baselinePngCount: 0`、`totalFiles: 327`、`fontCount: 7`、`themedAvatarCount: 265`、`fallbackAvatarCount: 53`；tar 含 444 项，0 个 `.map` / `__stitch_v2_png` / `._` 禁入条目，`index.html` 含 `<meta name="sage-app-version" content="0.3.0">`、`content="noindex, nofollow"`、外链 `https?://` 计数 `0`，`harness.js` 含 `0.3.0` 且 `/Users/` 路径计数 `0`。
   - 跨仓交接目录 `sage-ga-0.3.0-handoff/` 归档 `Sage-0.3.0-arm64.dmg`、`Sage-0.3.0-mac.zip`、`latest-mac.json`、`sanbao-v2-crowdtest-0.3.0.tar.gz` 与 `ga-handoff-manifest.json`；`packaging-sage/staging`、`apps/sage-shell/dist/web-harness` 与临时挂载卷已清理。
9. **执行边界备注**：原计划参考的临时 runbook 文件在本次会话不存在；本次严格按仓内权威 [packaging-sage/README.md](../../../../packaging-sage/README.md) 与官方脚本链（`produce-inputs.sh`、`assemble.sh`、`sign.sh`、`notarize.sh`、`release-update-feed.sh`、`dmg.sh`、`promote-evidence.mjs`、`accept-dmg.mjs`）执行。
