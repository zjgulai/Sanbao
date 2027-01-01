---
title: Sage v0.4.2（3d21e1ad9）Tri-Repo Contract Epoch 1.6（51/51）与认证/体验精抛正式双公证 GA 发布记录
doc_type: note
module: packaging-sage
topic: sage-0-4-2-epoch16-notarized-ga-release
status: stable
created: 2027-01-01
updated: 2027-01-01
owner: self
source: human+ai
---

# Sage v0.4.2（`3d21e1ad9`）Tri-Repo Contract Epoch 1.6（`51/51`）与认证/体验精抛正式双公证 GA 发布记录

- 日期：2027-01-01
- 构建源提交：`3d21e1ad99f4e31d0e335a9e16e771d35f01bae4`（Commit 1，干净工作树构建锚点）
- 分支：`main`（基于 `143a6a58ad07afbf90b68515705bae70dbe794c9`）
- 版本标签：`v0.4.2`
- 关联决策：[ADR-0738](../../../adr/ADR-0738.md)、[ADR-0737](../../../adr/ADR-0737.md)、[ADR-0736](../../../adr/ADR-0736.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0538](../../../adr/ADR-0538.md)、[ADR-0015](../../../adr/ADR-0015.md)
- 前置变更：[Wave v0.4.2-Prep 记录](../surface/2027-01-01-wave-v042-prep-epoch16-and-7-polish.md)
- 产品配置：[product.json](../../../../packaging-sage/product.json)
- 证据清单：[current-release-manifest.json](evidence/current-release-manifest.json)
- 前序公证记录：[0.4.1 公证发布记录](2026-12-29-sage-0-4-1-atelier3-notarized-ga-release.md)

## Problem

Wave v0.4.2-Desktop（[ADR-0738](../../../adr/ADR-0738.md)）需要将已完成 `Wave v0.4.2-Prep`（[ADR-0737](../../../adr/ADR-0737.md)：三仓 Contract Epoch `1.6` `51/51` 锁步对齐、`401 desktop-token-revoked` 透传、OIDC 商务中文回调、直达登录/重登 CTA、`1500ms` 焦点冷却节流与 4 项 P3 精抛）的 `main` 基线签发为 `Sage v0.4.2` 正式双公证 GA：

1. 将唯一版本真源 `packaging-sage/product.json` 升至 `0.4.2`，在干净 Commit 1（严格只改 4 个文件、零 `**/src/**` 变更）上完成 Developer ID 签名、Apple 官方双公证装订与装订后双制品 `latest-mac.json`。
2. 在已装订公证成品上严格串行跑通五大公证真包终验（`SAGE_BROWSER_BIN` 指向 Ego Lite、零新启 `Google Chrome.app`），晋级 17 份验收证据，归档 `--lock-offline` 离线众测包与 14 行交接清单。
3. 独立提交 Commit 2（不改写 Commit 1），在 Commit 2 后实跑唯一一次低负载严格门禁 `gate:strict`，全绿后再快进同步分支、签发 `v0.4.2` 标签与 GitHub Release。

## Decision

1. **Commit 1（`3d21e1ad99f4e31d0e335a9e16e771d35f01bae4`：纯升版 `0.4.2`）**：
   - 仅修改 `packaging-sage/product.json`（`version: "0.4.2"`、`dmg.volumeName: "Sage 0.4.2"`、`dmg.fileName: "Sage-0.4.2-arm64.dmg"`，SHA-256 `3369bb503f64c45a751189de2555ae7f9cb59030c9414a9092b9461c0e87eec0`）、`apps/sage-shell/package.json`、`README.md`（保持 `215` 行、不提前写入尚未创建的 `0.4.2` Note 链接）与 `CHANGELOG.md` 4 个文件。
   - 保持 `**/src/**` 与全部冻结文件（`contracts-pin.json` `51/51`、`apps/sage-shell/config/shell.cordis.patch.yml`、`apps/sage-shell/DESIGN.md`、`assets/sage/manifest.json`、两份 `docs/specs/2026-11-26-billing-accounts-*.json`、`.github/workflows/gate.yml`）`0 B` diff；跨仓 `../Sage-Native-soul` 与 `../Sage-2.0` 保持 `0 B` 写入。
   - 前置校验 `verify-pin.mjs --consumer-role desktop` `PASS — 51/51 files (commit-reproducible 028c592d + disk hashes)`，`typecheck` 与 `build` exit `0`，`desktop-bundle.js = 3,613,748 B <= 3,635,000 B`。
2. **Developer ID 签名、Apple 官方双公证装订与装订后双制品 `latest-mac.json`**：
   - 在干净 Commit 1（`relevantTrackedWorktreeClean=true`）注入 9 项公开生产变量，串行执行 `produce-inputs.sh --replace`、`validate-inputs.mjs`、`assemble.sh --replace` 与 `sign.sh --execute --identity-sha256`（`KUCMBTLGS8`）。
   - 第一段 `Sage.app` 公证装订获 Apple `Accepted`（`768641be-14f0-43e2-9020-7e67afe4ecda`）；第二段 `dmg.sh` 与 `notarize.sh --dmg` 获 Apple `Accepted`（`f7f7e362-086a-4d75-a11f-4cc0d90f10cf`）；两段均通过 `xcrun stapler validate`。
   - `.dmg` 装订定格字节后执行 `release-update-feed.sh --execute --replace`，生成 `Sage-0.4.2-mac.zip` 与双制品 `latest-mac.json`，`sage-desktop-update-feed-v1.schema.json`（`Draft202012Validator` + `FormatChecker`）校验 `0 errors`。
3. **五大公证真包串行终验**：
   - 从已装订 `Sage-0.4.2-arm64.dmg` 只读挂载并 `ditto` 提取 `/private/tmp/sage-042-app/Sage.app`，严格串行跑通全部 5 项终验（全程零修改仓库文件、每项前后 `pgrep` 确认零残留 `Sage.app` 进程，全部 exit `0`）。
   - 同步验证主进程中文商务 OIDC 回调模块 `Contents/Resources/app/lib/main/authority/oidc-runtime.js`（SHA-256 `2e67a4ad3ab42aa63f0c5fe79768b051d212e108280cc7bee20bb68709990b88`）的环回响应头、零外链与 XSS 实体转义。
4. **证据晋级、锚点同步、离线众测包与独立 Commit 2 收口**：
   - 运行 `promote-evidence.mjs --replace` 将 17 份真实验收证据晋级至 `docs/notes/implemented/packaging/evidence/current-release-manifest.json`（`source.commit: "3d21e1ad99f4e31d0e335a9e16e771d35f01bae4"`）。
   - 同步 `apps/sage-shell/test/wave-m5-workbenches-extensions-experts-kb.spec.ts` 第 21 行 `packaging-sage/product.json` SHA-256 锚点为 `3369bb503f64c45a751189de2555ae7f9cb59030c9414a9092b9461c0e87eec0`，更新 `packaging-sage/README.md`、`README.md`、`docs/adr/ADR-0738.md`、`docs/adr/README.md` 与 `docs/adr/decisions.json`。
   - 构建 `--lock-offline` 离线众测包 `sanbao-v2-crowdtest-0.4.2.tar.gz`，连同 DMG、ZIP、`latest-mac.json` 与 14 行 `ga-handoff-manifest.json` 归档至 `/private/tmp/sage-ga-0.4.2-handoff/`；清理临时目录并保留 `/private/tmp/sage-ga-0.4.2-handoff/` 与 `packaging-sage/release/`。
   - 独立提交 Commit 2（不 `--amend` Commit 1），在 Commit 2 后实跑唯一一次低负载 `SAGE_BROWSER_BIN="/Applications/ego lite.app/Contents/MacOS/ego lite" CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`，全绿后再执行快进推送、`v0.4.2` 标签与 GitHub Release。

## Alternatives considered

- **将证据晋级或发布文档并入 Commit 1 重签双公证**：否决。文档与晋级证据不进入 `Sage.app`，独立 Commit 2 保持构建源 Commit 1 与公证产物字节锚点严格一致。
- **在 `.dmg` 装订前生成 `latest-mac.json`**：否决。装订会改变 `.dmg` 最终字节与 SHA-256。
- **因 `agent-desktop` 首次 `CGEventPostToPid` 偶发丢事件而放宽断言**：否决。零代码改动下重试一次即干净通过 `48/48 PASS`。

## Consequences

- `Sage v0.4.2` 正式双公证产物、`current-release-manifest.json` 与 `v0.4.2` 标签统一锚定构建源 Commit 1 `3d21e1ad99f4e31d0e335a9e16e771d35f01bae4`；Commit 2 独立承载 17 份晋级证据、`wave-m5` 锚点同步与发布治理文档。
- `**/src/**` 与全部冻结锚点（除 `packaging-sage/product.json` 升版外）保持 `0 B` diff；`desktop-bundle.js = 3,613,748 B <= 3,635,000 B`；四大热点行数保持 `1432 / 1054 / 223 / 780`。
- 证据边界保持诚实：
  - `root-ownership-matrix` 如实记录 `mockKeychain=false`、`keychainMode="system"`、`artifactValid=true`、`summary={verified:5, partial:17, gap:0}`、`allCriteriaVerified=false`、`releaseVerified=false`、`passed=false` 与 `findings.preLockZeroWriteGap.observed=true`（`staleLockRefusal`: `createdEntries=0, changedEntries=1`）。
  - Drill 1 独立 `baseline` 与 Drill 3 使用 `--use-mock-keychain` 做无人值守启动；Drill 2 使用真实系统钥匙串。
  - Drill 1 额外商务探针 JSON 原始字段 `sageBusinessProbe.initialMode` 为 `null`（`light.effectiveTheme="light"`、`dark.effectiveTheme="dark"`），如实记录，不擅自改写。
  - Drill 1 OIDC 回调：`desktop-bundle.js` 为渲染进程包，主进程 OIDC 回调模块位于 `Contents/Resources/app/lib/main/authority/oidc-runtime.js`（与仓内源码 SHA-256 一致）。
  - Drill 3 早期队列 FIFO 诚实标注 `earlyQueueFifoDirectObservability="unobservable"`；首次临时脚本漏写 `.sqlite3` 后缀，修正脚本后重跑干净通过。
  - Drill 4 明确为组件级当前编译代码 `0.4.1 -> 0.4.2` 环回 `302` 流式 SHA-256 演练（`scope="component-unit-current-code-not-old-0.4.1-binary"`），且 `installActionInvoked=false`。
  - Drill 5 首次运行遇 `B-slash-menu` 瞬态 `CGEventPostToPid` 丢事件（`47/48`），零代码改动重试后干净通过 `48/48`。
  - 宿主机原本存在桌面 `Google Chrome.app`（主 PID `3424`，前后进程计数均为 `36`），验收全程未触碰且未新启 Chrome。
  - Commit 2 后的最终严格门禁（`CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`）在本记录提交后实跑，不在此预填尚未执行的结果。

## Verification

1. **Commit 1（`3d21e1ad99f4e31d0e335a9e16e771d35f01bae4`）构建与红线校验**：
   - 变更范围：仅 `packaging-sage/product.json`、`apps/sage-shell/package.json`、`README.md`、`CHANGELOG.md`（`README.md` = `215` 行）。
   - `packaging-sage/product.json` SHA-256：`3369bb503f64c45a751189de2555ae7f9cb59030c9414a9092b9461c0e87eec0`。
   - `apps/sage-shell/lib/main/desktop-bundle.js`：`3,613,748` bytes（`<= 3,635,000` bytes）。
   - 四大热点行数：`main/index.ts=1432`、`main/session/session-channel.ts=1054`、`product/app/desktop/session/styles-session.ts=223`、`product/app/desktop/session/session-view.tsx=780`。
   - `verify-pin.mjs --consumer-role desktop`：`PASS — 51/51 files (commit-reproducible 028c592d + disk hashes)`；`typecheck` 与 `build` exit `0`。
2. **输入构建、签名与 Apple 双公证装订（Keychain Profile `sage-notary`）**：
   - `input-build-stamp.json`：`schemaVersion="sage.input-build-stamp.v1"`、`headCommit="3d21e1ad99f4e31d0e335a9e16e771d35f01bae4"`、`desktopBundleSha256="315bfdee3b20f85cb5364bfef249e6dde5b6d400af4e68cb519e66c2bc3c359d"`、`producedAt="2027-01-01T08:51:04.348Z"`。
   - `sage-build.json`：`schemaVersion=4`、`product.version="0.4.2"`、`product.build="1"`、`product.architecture="arm64"`、`product.distribution="release"`、`product.trialBuild=false`、`runtime.electronVersion="43.3.0"`、`runtime.profileGeneration="sage-0-4-2-build-1-arm64"`、`runtime.profileManifestSha256="9ed1e01495f491a59de3ee4a59e7467bd02da6d5a42b691d80d6cc4ba8c7af69"`、`runtime.artifactAttestationDigest="sha256:2115fd8fbc71eb53b66bee8fb94454c7236ee9be4273e0d287cec5bba04413b5"`、`signing.notarized=true`、`source.commit="3d21e1ad99f4e31d0e335a9e16e771d35f01bae4"`、`source.relevantTrackedWorktreeClean=true`。
   - 签名证书：`Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`，SHA-256 `9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`。
   - `Sage.app`：Submission ID `768641be-14f0-43e2-9020-7e67afe4ecda`，`status="Accepted"`，`stapledAt="2027-01-01T09:05:43.419Z"`，`targetSha256="ac4733d62f3655d021ebe95db38b48e14f45e9d69dd3fb7f0b0a16b27cf04b1f"`；`xcrun stapler validate` exit `0`（`The validate action worked!`）；`spctl -a -vv -t exec` 返回 `accepted / source=Notarized Developer ID`。
   - `Sage-0.4.2-arm64.dmg`：Submission ID `f7f7e362-086a-4d75-a11f-4cc0d90f10cf`，`status="Accepted"`，`stapledAt="2027-01-01T09:18:20.733Z"`，`targetSha256="615a77008349b2744d806f03f78e6b29e36bd2bf144c97653a26b7dcfd358630"`；`xcrun stapler validate` exit `0`（`The validate action worked!`）；外层 UDZO 容器 `spctl -a -vv -t open --context context:primary-signature` 返回 `rejected / source=no usable signature`（exit `3`，外层容器无代码签名，属 macOS 预期）。
3. **正式产物精确字节数、SHA-256 与 Schema 校验（DMG 装订后生成）**：
   - `Sage-0.4.2-arm64.dmg`：`458,444,770` bytes（`dmg_size_mb=437.2070026397705`），SHA-256 `615a77008349b2744d806f03f78e6b29e36bd2bf144c97653a26b7dcfd358630`。
   - `Sage-0.4.2-mac.zip`：`324,868,294` bytes，SHA-256 `5c309102d52021bcda3304dff1944539c83d10563990b8ad40c1a65050238076`。
   - `latest-mac.json`：`1,007` bytes，SHA-256 `7f1532162d3695f3fcb648cf3b11bc25ec34b8e2b97cab8ac0bb1a7ca6f655cc`（`pub_date="2027-01-01T09:19:21.339Z"`、`url="https://sagegogo.com/releases/Sage-0.4.2-mac.zip"`、`dmg_url="https://sagegogo.com/releases/Sage-0.4.2-arm64.dmg"`）；Draft 2020-12 Schema `0` errors（`currentRelease="0.4.2"`）。
4. **五大公证真包终验（严格串行、全部 exit `0`）**：
   - **Step 0**：只读挂载 DMG → `ditto` 提取至 `/private/tmp/sage-042-app/Sage.app` → 卸载 `disk4`；`codesign --verify --deep --strict`、`xcrun stapler validate`、`spctl -a -vv -t exec` 全过。
   - **Drill 1（`accept-dmg.mjs` + 独立 `baseline` + 商务 `sage`/`14px`/零串色 + 中文商务 OIDC 回调）**：`accept-dmg.mjs` `exit 0`、`passed=true`、`expectedSourceCommit=sourceCommit="3d21e1ad99f4e31d0e335a9e16e771d35f01bae4"`、`mountedTreeSha256=installedTreeSha256="ac4733d62f3655d021ebe95db38b48e14f45e9d69dd3fb7f0b0a16b27cf04b1f"`、`gatekeeper.launchedVia="open"`、`gatekeeper.quit={termSent:true, sigkillSent:false, processesGone:true, cdpPortClosed:true}`、7 项 `cleanup` 全 `true`。独立空 `0700` 根 `baseline` `exit 0`、`passed=true`、`version={documentVersion:"0.4.2", productVersion:"0.4.2"}`、`S001` 落款 `Sage v0.4.2 · 数据只保存在这台电脑上，不会上传。`、`exceptions=[]`、`consoleErrors=[]`。商务探针：`dataSageStyle="sage"`、`sageRadius="14px"`、`initialMode=null`（`light`: `effectiveTheme="light"`、`#eff3f7`/`#f8fafc`/`#396397`、`bleedCount=0`；`dark`: `effectiveTheme="dark"`、`#0b1017`/`#111822`/`#7aa5dc`、`bleedCount=0`；`A01`: `ariaCurrent="page"`、`cardCount=8`、`firstWfCardRadius="14px"`、`uniqueRadii=["14px"]`、`allRadii14px=true`、浅深 `bleedCount=0`）。OIDC 回调：`Contents/Resources/app/lib/main/authority/oidc-runtime.js` SHA-256 `2e67a4ad3ab42aa63f0c5fe79768b051d212e108280cc7bee20bb68709990b88`，含 `Sage 登录已回传` 与 `escapeOidcCallbackHtml`；环回成功与 XSS 请求均 `200 text/html; charset=utf-8`、`no-store`、`nosniff`、`externalUrls=0`、`xssEscaped=true`、`xssRawPresent=false`。
   - **Drill 2（`root-ownership-matrix.mjs`，无 `--use-mock-keychain`）**：`exit 0`、`mockKeychain=false`、`keychainMode="system"`、`artifactValid=true`、`codesignStrictVerified=true`、`staplerValidated=true`、`sourceCommitMatches=true`、`worktreeClean=true`、`spctl="accepted / Notarized Developer ID"`、`summary={verified:5, partial:17, gap:0}`、`allCriteriaVerified=false`、`releaseVerified=false`、`passed=false`、`signedOutBusinessDenied=true`、`preLockZeroWriteGap.observed=true`（`staleLockRefusal`: `createdEntries=0, changedEntries=1`）。
   - **Drill 3（`sage://` 冷热深链与负路径拒止）**：`exit 0`、`CFBundleURLTypes={role:"Viewer", urlName:"com.lute.sage.url", schemes:["sage"]}`、`protocolHandlerBefore=protocolHandlerAfter="com.lute.sage"`（`unchanged=true`）、`primaryPid=77672`、`sameProcessRemained=true`、`sequentialObservedCodes=["AP-20270101-COLD01","AP-20270101-COLD02"]`、`earlyQueueFifoDirectObservability="unobservable"`、非法 `sage://workflows/legacy-slug` → `invalidCodeAcceptedByUi=false`、`businessEffects.filesUnchanged=true`、`ledgerRowFound=true`（`ledger-v1.sqlite3`：`matter_id="store-access-plan:deeplink-guard"`、`checkpoint="TERMINAL"`、`actor="system:deeplink-firewall"`、`tool_or_action="store.deeplink.rejected"`、`recorded_at="2027-01-01T09:27:06.988Z"`）；`cleanup={sigtermSent:true, sigkillSent:false, processGroupGone:true}`。
   - **Drill 4（`0.4.1 -> 0.4.2` 环回 `302` + `324,868,294 B` 流式 SHA-256 + SSR）**：`exit 0`、`scope="component-unit-current-code-not-old-0.4.1-binary"`、`manifestRedirectHits=1`、`manifestHits=1`、`zipHits=1`、`bytesZipServed=324,868,294`、`stagedMode="0600"`、`shaMatchesZip=true`、`bytesMatchZip=true`、`lastEvent="archive-integrity-verified"`、`statusState="downloaded"`、`availableVersion="0.4.2"`、`installActionInvoked=false`、`observedOutbound=3`、`nonLoopbackRequests=0`；SSR：`downloadedOk=true`、`idleOk=true`、`idlePillNodes=0`。
   - **Drill 5（`agent-desktop 1.4.1 --packaged-app` 全量巡检）**：零代码改动重试后 `exit 0`、`passed=48/48`（`Matrix-A=26/26`、`Matrix-B=5/5`、`Matrix-C=17/17`、`failed=0`、`zeroFail=true`、`electronPid=82239`、`lockedWindowId="w-8899"`、`orphanProcessClean=true`、`fatalError=null`、`TIMEOUT=0`）。
5. **证据晋级、离线众测包与交接目录**：
   - `promote-evidence.mjs --replace` exit `0`：17 份证据写入 `docs/notes/implemented/packaging/evidence/615a77008349b2744d806f03f78e6b29e36bd2bf144c97653a26b7dcfd358630-ba0158176dab9a60/`；`current-release-manifest.json` 指向 `source.commit="3d21e1ad99f4e31d0e335a9e16e771d35f01bae4"`、`artifact.name="Sage-0.4.2-arm64.dmg"`、`artifact.bytes=458444770`。
   - `sanbao-v2-crowdtest-0.4.2.tar.gz`：`3,970,837` bytes，SHA-256 `b3f2e11b986dda5d9fc4b097c50bddc952bb0545b604d7b3e3bfde847cfb3a4c`（`TAR_ENTRIES=444`、`BAD_DOTUNDER_COUNT=0`、`BAD_MAP_COUNT=0`、`BAD_STITCH_COUNT=0`、`TAR_USERS_STRING_HITS=0`；`totalFiles=327`、`bundleBytes=3,840,028`、`htmlBytes=66,370`、`fontCount=7`、`themedAvatarCount=265`、`fallbackAvatarCount=53`、`HAS_042=True`、`HAS_NOINDEX=True`、`EXT_URL_COUNT=0`）。
   - `/private/tmp/sage-ga-0.4.2-handoff/` 已归档 DMG、ZIP、`latest-mac.json`、`sanbao-v2-crowdtest-0.4.2.tar.gz` 及 14 行 `ga-handoff-manifest.json`（`createdAt="2027-01-01T09:33:12.224Z"`）。
6. **Commit 2 后的最终严格门禁**：待本记录与 Commit 2 提交后串行实跑唯一一次 `SAGE_BROWSER_BIN="/Applications/ego lite.app/Contents/MacOS/ego lite" CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`（目标 `81/81 PASS, skipped=0, failed=0`），以终端真实退出码与输出为准。
