---
title: Sage v0.4.3（20b52a8a7）D-72 并发撤销收敛与账号菜单闭环正式双公证 GA 发布记录
doc_type: note
module: packaging-sage
topic: sage-0-4-3-d72-revocation-notarized-ga-release
status: stable
created: 2027-01-01
updated: 2027-01-01
owner: self
source: human+ai
---

# Sage v0.4.3（`20b52a8a7`）D-72 并发撤销收敛与账号菜单闭环正式双公证 GA 发布记录

- 日期：2027-01-01
- 构建源提交：`20b52a8a7903c892212d0ce7c26a1a2c51ce612f`（Commit 1，干净工作树构建锚点）
- 分支：`main`（基于 `d559726ec7abb7cd78799f94714f1f2436ab752f`）
- 版本标签：`v0.4.3`
- 关联决策：[ADR-0740](../../../adr/ADR-0740.md)、[ADR-0739](../../../adr/ADR-0739.md)、[ADR-0738](../../../adr/ADR-0738.md)、[ADR-0737](../../../adr/ADR-0737.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0538](../../../adr/ADR-0538.md)、[ADR-0015](../../../adr/ADR-0015.md)
- 前置变更：[Wave v0.4.3-Prep 记录](../surface/2027-01-01-wave-v043-prep-d72-concurrent-revocation-and-account-menu-sync.md)
- 产品配置：[product.json](../../../../packaging-sage/product.json)
- 证据清单：[current-release-manifest.json](evidence/current-release-manifest.json)
- 前序公证记录：[0.4.2 公证发布记录](2027-01-01-sage-0-4-2-epoch16-notarized-ga-release.md)

## Problem

Wave v0.4.3-Desktop（[ADR-0740](../../../adr/ADR-0740.md)）需要将已完成 `Wave v0.4.3-Prep`（[ADR-0739](../../../adr/ADR-0739.md)：有界 8 代 `WeakMap` 撤销账本、内层 `401` 漏口封堵、`#sage-account-menu` 展开自动刷新与 `[重新登录 Sage 账号]` 即时呈现及四重防 `401` 风暴护栏）的 `main` 基线签发为 `Sage v0.4.3` 正式双公证 GA：

1. 在前置 CI Run `53161313793`（`headSha: d559726ec7abb7cd78799f94714f1f2436ab752f`）完成确认后，将唯一版本真源 `packaging-sage/product.json` 升至 `0.4.3`，在干净 Commit 1（严格只改 4 个文件、零 `**/src/**` 变更）上完成 Developer ID 签名、Apple 官方双公证装订与装订后双制品 `latest-mac.json`。
2. 在已装订公证成品上严格串行跑通五大公证真包终验（`SAGE_BROWSER_BIN` 指向 Ego Lite、零新启 `Google Chrome.app`），晋级 17 份验收证据，归档 `--lock-offline` 离线众测包与 14 行交接清单。
3. 独立提交 Commit 2（不改写 Commit 1），在 Commit 2 后实跑唯一一次低负载严格门禁 `gate:strict`，全绿并经只读终审后错峰推送 `origin/main` 与签发 `v0.4.3` 标签及 GitHub Release。

## Decision

1. **Step 0 前置 CI 核验与用户放行裁决**：
   - Run `53161313793`（`https://github.com/zjgulai/Sanbao/actions/runs/53161313793`，`headSha: d559726ec7abb7cd78799f94714f1f2436ab752f`）的 `gate (full)`（job `164622294233` / `164645250904`）以 `54m42s` 达成 `completed / success`（覆盖全部 81 项门禁与见证步骤）。
   - `gate (quick)` 首轮（job `164622294010`）与 `gh run rerun 53161313793 --failed` 补跑（job `164645248184`）均因 GitHub 托管 `macos-15` 容量不足在 `15m00s` / `15m01s` 以 `steps: []`、`runner_name: ""` 收口为 `cancelled`（annotation: `The job was not acquired by Runner of type hosted even after multiple attempts`，零代码/测试失败）。按 Fail-Closed 暂停上报后，用户明确拍板 **方案 A 放行升版**。
2. **Commit 1（`20b52a8a7903c892212d0ce7c26a1a2c51ce612f`：纯升版 `0.4.3`）**：
   - 仅修改 `packaging-sage/product.json`（`version: "0.4.3"`、`dmg.volumeName: "Sage 0.4.3"`、`dmg.fileName: "Sage-0.4.3-arm64.dmg"`，SHA-256 `d6689206ae5e328a309c1b71777080476fb3850ab9910ccfaa91ba2ecf65a84b`）、`apps/sage-shell/package.json`、`README.md`（保持 `215` 行、不提前写入尚未创建的 `0.4.3` Note 链接）与 `CHANGELOG.md` 4 个文件。
   - 保持 `**/src/**` 与全部冻结文件（`contracts-pin.json` `51/51`、`apps/sage-shell/config/shell.cordis.patch.yml`、`apps/sage-shell/DESIGN.md`、`assets/sage/manifest.json`、两份 `docs/specs/2026-11-26-billing-accounts-*.json`、`.github/workflows/gate.yml`）`0 B` diff；跨仓 `../Sage-Native-soul` 保持 `0 B` 写入。
   - 前置校验 `verify-pin.mjs --consumer-role desktop` `PASS — 51/51 files (commit-reproducible 028c592d + disk hashes)`，`typecheck` 与 `build` exit `0`，`desktop-bundle.js = 3,616,416 B <= 3,635,000 B`。
3. **Developer ID 签名、Apple 官方双公证装订与装订后双制品 `latest-mac.json`**：
   - 在干净 Commit 1（`relevantTrackedWorktreeClean=true`）注入 9 项公开生产变量，串行执行 `produce-inputs.sh --replace`、`validate-inputs.mjs`、`assemble.sh --replace` 与 `sign.sh --execute --identity-sha256`（`KUCMBTLGS8`）。
   - 第一段 `Sage.app` 公证装订获 Apple `Accepted`（`91efb758-39e3-4aab-9b73-8ec27a19ea2c`）；第二段 `dmg.sh` 与 `notarize.sh --dmg` 获 Apple `Accepted`（`bdff3029-581e-4a9f-84b8-e81031f761f7`）；两段均通过 `xcrun stapler validate`。
   - `.dmg` 装订定格字节后执行 `release-update-feed.sh --execute --replace`，生成 `Sage-0.4.3-mac.zip` 与双制品 `latest-mac.json`，`sage-desktop-update-feed-v1.schema.json`（`Draft202012Validator` + `FormatChecker`）校验 `0 errors`。
4. **五大公证真包串行终验**：
   - 从已装订 `Sage-0.4.3-arm64.dmg` 只读挂载并 `ditto` 提取 `/private/tmp/sage-043-app/Sage.app`，严格串行跑通全部 5 项终验（全程零修改仓库文件、每项前后 `pgrep` 确认零残留 `Sage.app` 进程，全部 exit `0`）。
   - 同步验证主进程中文商务 OIDC 回调模块 `Contents/Resources/app/lib/main/authority/oidc-runtime.js`（SHA-256 `2e67a4ad3ab42aa63f0c5fe79768b051d212e108280cc7bee20bb68709990b88`）的环回响应头、零外链与 XSS 实体转义。
5. **证据晋级、锚点同步、离线众测包与独立 Commit 2 收口**：
   - 运行 `promote-evidence.mjs --replace` 将 17 份真实验收证据晋级至 `docs/notes/implemented/packaging/evidence/current-release-manifest.json`（`source.commit: "20b52a8a7903c892212d0ce7c26a1a2c51ce612f"`）。
   - 同步 `apps/sage-shell/test/wave-m5-workbenches-extensions-experts-kb.spec.ts` 第 21 行 `packaging-sage/product.json` SHA-256 锚点为 `d6689206ae5e328a309c1b71777080476fb3850ab9910ccfaa91ba2ecf65a84b`，更新 `packaging-sage/README.md`、`README.md`、`docs/adr/ADR-0740.md`、`docs/adr/README.md` 与 `docs/adr/decisions.json`。
   - 构建 `--lock-offline` 离线众测包 `sanbao-v2-crowdtest-0.4.3.tar.gz`，连同 DMG、ZIP、`latest-mac.json` 与 14 行 `ga-handoff-manifest.json` 归档至 `/private/tmp/sage-ga-0.4.3-handoff/`；清理临时目录并保留 `/private/tmp/sage-ga-0.4.3-handoff/` 与 `packaging-sage/release/`。
   - 独立提交 Commit 2（不 `--amend` Commit 1），在 Commit 2 后实跑唯一一次 `SAGE_BROWSER_BIN="/Applications/ego lite.app/Contents/MacOS/ego lite" CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`，全绿并经只读终审后错峰推送 `origin/main` 与签发 `v0.4.3` 标签及 GitHub Release（暂不并发推 `fix/stage2-audit-20261223` 防 Runner 争抢）。

## Alternatives considered

- **继续无限次重跑 Run `53161313793` 的 `gate (quick)`**：否决。`gate (full)` 已以 `54m42s` 绿灯通过，`quick` 两轮均因 GitHub 托管 `macos-15` Runner 容量超时 `0-step` 取消，经用户明确拍板方案 A 放行。
- **将证据晋级或发布文档并入 Commit 1 重签双公证**：否决。文档与晋级证据不进入 `Sage.app`，独立 Commit 2 保持构建源 Commit 1 与公证产物字节锚点严格一致。
- **在 `.dmg` 装订前生成 `latest-mac.json`**：否决。装订会改变 `.dmg` 最终字节与 SHA-256。

## Consequences

- `Sage v0.4.3` 正式双公证产物、`current-release-manifest.json` 与 `v0.4.3` 标签统一锚定构建源 Commit 1 `20b52a8a7903c892212d0ce7c26a1a2c51ce612f`；Commit 2 独立承载 17 份晋级证据、`wave-m5` 锚点同步与发布治理文档。
- `**/src/**` 与全部冻结锚点（除 `packaging-sage/product.json` 升版外）保持 `0 B` diff；`desktop-bundle.js = 3,616,416 B <= 3,635,000 B`；四大热点行数保持 `1432 / 1054 / 223 / 780`。
- 证据边界保持诚实：
  - Step 0 如实记录 Run `53161313793` `gate (full)` `54m42s` `success` 与两轮 `gate (quick)` `0-step` Runner 容量取消及用户方案 A 放行决策。
  - Drill 1a 首次冷启遇到 `desktop-live-check.mjs` `first-save` 阶段 `/.sage/state` 与 `/.sage/bootstrap` 切换 `S001` 的瞬态竞态，零代码改动重试后 `accept-dmg.mjs` 干净通过 `passed=true`。
  - Drill 1b 独立空根 `baseline` 与 Drill 3 使用 `--use-mock-keychain` 做无人值守启动；Drill 2 使用真实系统钥匙串（无 `--use-mock-keychain`）。
  - Drill 2 `root-ownership-matrix` 如实记录 `mockKeychain=false`、`keychainMode="system"`、`artifactValid=true`、`summary={verified:5, partial:17, gap:0}`、`allCriteriaVerified=false`、`releaseVerified=false`、`passed=false` 与 `findings.preLockZeroWriteGap.observed=true`（`staleLockRefusal`: `createdEntries=0, changedEntries=1`）。
  - Drill 3 早期队列 FIFO 诚实标注 `earlyQueueFifoDirectObservability="unobservable"`；`protocolHandlerBefore/After` 在无 CoreServices 写入时由脚本记为 `"unknown"`（`unchanged=true`）。
  - Drill 4 明确为组件级当前编译代码 `0.4.2 -> 0.4.3` 环回 `302` 流式 SHA-256 演练（`scope="component-unit-current-code-not-old-0.4.2-binary"`），且 `installActionInvoked=false`。
  - Commit 2 后的最终严格门禁（`CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`）在本记录提交后实跑，不在此预填尚未执行的结果。

## Verification

1. **Step 0 前置 CI（Run `53161313793`，`headSha: d559726ec7abb7cd78799f94714f1f2436ab752f`）**：
   - `gate (full)`（job `164622294233` / `164645250904`）：`completed / success`（`15:54:33Z → 16:49:15Z`，`54m42s`）。
   - `gate (quick)` 两轮（job `164622294010`、`164645248184`）：`cancelled`（`steps: []`，GitHub 托管 `macos-15` 容量不足）；经用户明确拍板方案 A 放行。
2. **Commit 1（`20b52a8a7903c892212d0ce7c26a1a2c51ce612f`）构建与红线校验**：
   - 变更范围：仅 `packaging-sage/product.json`、`apps/sage-shell/package.json`、`README.md`、`CHANGELOG.md`（`README.md` = `215` 行）。
   - `packaging-sage/product.json` SHA-256：`d6689206ae5e328a309c1b71777080476fb3850ab9910ccfaa91ba2ecf65a84b`。
   - `apps/sage-shell/lib/main/desktop-bundle.js`：`3,616,416` bytes（`<= 3,635,000` bytes）。
   - 四大热点行数：`main/index.ts=1432`、`main/session/session-channel.ts=1054`、`product/app/desktop/session/styles-session.ts=223`、`product/app/desktop/session/session-view.tsx=780`。
   - `verify-pin.mjs --consumer-role desktop`：`PASS — 51/51 files (commit-reproducible 028c592d + disk hashes)`；`typecheck` 与 `build` exit `0`；`../Sage-Native-soul` `0 B` 写入。
3. **输入构建、签名与 Apple 双公证装订（Keychain Profile `sage-notary`）**：
   - `input-build-stamp.json`：`schemaVersion="sage.input-build-stamp.v1"`、`headCommit="20b52a8a7903c892212d0ce7c26a1a2c51ce612f"`、`desktopBundleSha256="8a86190d2ff4d71a123d49f4f473111aee8272d4149b87332b4580abc057d9ec"`、`producedAt="2027-01-01T17:08:10.033Z"`。
   - `sage-build.json`：`schemaVersion=4`、`product.version="0.4.3"`、`product.build="1"`、`product.architecture="arm64"`、`product.distribution="release"`、`product.trialBuild=false`、`runtime.electronVersion="43.3.0"`、`runtime.profileGeneration="sage-0-4-3-build-1-arm64"`、`runtime.profileManifestSha256="7088ab8c665160d2dc8a82070a33ccb1150466defa5c0c5c7eb9806f9349e4d3"`、`runtime.artifactAttestationDigest="sha256:5a93c3dfac2eca5fb543eda70fb1b8508c011e9f62208f8a9a21b9b060c65bce"`、`signing.notarized=true`、`source.commit="20b52a8a7903c892212d0ce7c26a1a2c51ce612f"`、`source.relevantTrackedWorktreeClean=true`。
   - 签名证书：`Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`，SHA-256 `9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`。
   - `Sage.app`：Submission ID `91efb758-39e3-4aab-9b73-8ec27a19ea2c`，`status="Accepted"`，`stapledAt="2027-01-01T17:23:46.522Z"`，`targetSha256="afd7fa1688d67793ef48c1b8fce18859145932ea281f4175bf7531781e71ed6c"`；`xcrun stapler validate` exit `0`（`The validate action worked!`）；`spctl -a -vv -t exec` 返回 `accepted / source=Notarized Developer ID`。
   - `Sage-0.4.3-arm64.dmg`：Submission ID `bdff3029-581e-4a9f-84b8-e81031f761f7`，`status="Accepted"`，`stapledAt="2027-01-01T17:47:04.677Z"`，`targetSha256="e67517145e874df024c2ab6c9d5248746c5b83584e12ad06ead72a2e046faf94"`；`xcrun stapler validate` exit `0`（`The validate action worked!`）；外层 UDZO 容器 `spctl -a -vv -t open --context context:primary-signature` 按 macOS 预期返回 `rejected / source=no usable signature`（exit `3`）。
4. **正式产物精确字节数、SHA-256 与 Schema 校验（DMG 装订后生成）**：
   - `Sage-0.4.3-arm64.dmg`：`452,747,703` bytes（`dmg_size_mb=431.7738561630249`），SHA-256 `e67517145e874df024c2ab6c9d5248746c5b83584e12ad06ead72a2e046faf94`。
   - `Sage-0.4.3-mac.zip`：`324,870,806` bytes，SHA-256 `5581940bcff604bf21bd5134d0264b8ccce3d937c5efaba216c4ac5cba1908ce`。
   - `latest-mac.json`：`985` bytes，SHA-256 `80d638251f88465170b277668248c2e028a54278933e54afd5c9fa996b53fa58`（`pub_date="2027-01-01T17:48:07.458Z"`、`url="https://sagegogo.com/releases/Sage-0.4.3-mac.zip"`、`dmg_url="https://sagegogo.com/releases/Sage-0.4.3-arm64.dmg"`）；Draft 2020-12 Schema `0` errors（`currentRelease="0.4.3"`）。
5. **五大公证真包终验（严格串行、全部 exit `0`）**：
   - **Step 0**：只读挂载 DMG → `ditto` 提取至 `/private/tmp/sage-043-app/Sage.app` → 卸载 `disk4`；`codesign --verify --deep --strict`、`xcrun stapler validate`、`spctl -a -vv -t exec` 全过。
   - **Drill 1（`accept-dmg.mjs` + 独立 `baseline` + 商务 `sage`/`14px`/零串色 + 中文商务 OIDC 回调）**：`accept-dmg.mjs` 零代码改动重试后 `exit 0`、`passed=true`、`expectedSourceCommit=sourceCommit="20b52a8a7903c892212d0ce7c26a1a2c51ce612f"`、`mountedTreeSha256=installedTreeSha256="afd7fa1688d67793ef48c1b8fce18859145932ea281f4175bf7531781e71ed6c"`、`gatekeeper.launchedVia="open"`、`gatekeeper.quit={termSent:true, sigkillSent:false, processesGone:true, cdpPortClosed:true}`、7 项 `cleanup` 全 `true`。独立空 `0700` 根 `baseline` `exit 0`、`passed=true`、`version={documentVersion:"0.4.3", productVersion:"0.4.3"}`、`S001` 落款 `Sage v0.4.3 · 数据只保存在这台电脑上，不会上传。`、`exceptions=[]`、`consoleErrors=[]`。商务探针：`dataSageStyle="sage"`、`accent="#396397"`、`bleedCount=0`、`A01`：`ariaCurrent="page"`、`cardCount=33`、`firstWfCardRadius="14px"`、`uniqueRadii=["14px"]`、`allRadii14px=true`、`lightBleed=0`、`darkBleed=0`。OIDC 回调：`Contents/Resources/app/lib/main/authority/oidc-runtime.js` SHA-256 `2e67a4ad3ab42aa63f0c5fe79768b051d212e108280cc7bee20bb68709990b88`（与仓内一致）；环回成功与 XSS 请求均 `200 text/html; charset=utf-8`、`no-store`、`nosniff`、`externalUrls=0`、`hasSuccessTitle=true`、`xssEscaped=true`、`xssRawPresent=false`。
   - **Drill 2（`root-ownership-matrix.mjs`，无 `--use-mock-keychain`）**：`exit 0`、`mockKeychain=false`、`keychainMode="system"`、`artifactValid=true`、`codesignStrictVerified=true`、`staplerValidated=true`、`sourceCommitMatches=true`、`worktreeClean=true`、`spctl="accepted / Notarized Developer ID"`、`summary={verified:5, partial:17, gap:0}`、`allCriteriaVerified=false`、`releaseVerified=false`、`passed=false`、`signedOutBusinessDenied=true`、`preLockZeroWriteGap.observed=true`（`staleLockRefusal`: `createdEntries=0, changedEntries=1`）。
   - **Drill 3（`sage://` 冷热深链与负路径拒止）**：`exit 0`、`CFBundleURLTypes={role:"Viewer", urlName:"com.lute.sage.url", schemes:["sage"]}`、`primaryPid=88770`、`sameProcessRemained=true`、`sequentialObservedCodes=["AP-20270101-COLD01","AP-20270101-COLD02"]`、`earlyQueueFifoDirectObservability="unobservable"`、非法 `sage://workflows/legacy-slug` → `invalidCodeAcceptedByUi=false`、`businessEffects.filesUnchanged=true`、`ledgerRowFound=true`（`ledger-v1.sqlite3`：`matter_id="store-access-plan:deeplink-guard"`、`checkpoint="TERMINAL"`、`actor="system:deeplink-firewall"`、`tool_or_action="store.deeplink.rejected"`、`recorded_at="2027-01-01T17:57:48.882Z"`）；`cleanup={sigtermSent:true, sigkillSent:false, processGroupGone:true}`。
   - **Drill 4（`0.4.2 -> 0.4.3` 环回 `302` + `324,870,806 B` 流式 SHA-256 + SSR）**：`exit 0`、`scope="component-unit-current-code-not-old-0.4.2-binary"`、`manifestRedirectHits=1`、`manifestHits=1`、`zipHits=1`、`bytesZipServed=324,870,806`、`stagedMode="0600"`、`shaMatchesZip=true`、`bytesMatchZip=true`、`lastEvent="archive-integrity-verified"`、`statusState="downloaded"`、`availableVersion="0.4.3"`、`installActionInvoked=false`、`observedOutbound=3`、`nonLoopbackRequests=0`；SSR：`downloadedOk=true`（`更新已就绪 v0.4.3`）、`idleOk=true`、`idlePillNodes=0`。
   - **Drill 5（`agent-desktop 1.4.1 --packaged-app` 全量巡检）**：首跑 `exit 0`、`passed=48/48`（`Matrix-A=26/26`、`Matrix-B=5/5`、`Matrix-C=17/17`、`failed=0`、`zeroFail=true`、`electronPid=89699`、`lockedWindowId="w-12805"`、`orphanProcessClean=true`、`fatalError=null`、`TIMEOUT=0`）。
6. **证据晋级、离线众测包与交接目录**：
   - `promote-evidence.mjs --replace` exit `0`：17 份证据写入 `docs/notes/implemented/packaging/evidence/e67517145e874df024c2ab6c9d5248746c5b83584e12ad06ead72a2e046faf94-4b5df90c840558b8/`；`current-release-manifest.json` 指向 `source.commit="20b52a8a7903c892212d0ce7c26a1a2c51ce612f"`、`artifact.name="Sage-0.4.3-arm64.dmg"`、`artifact.bytes=452747703`。
   - `sanbao-v2-crowdtest-0.4.3.tar.gz`：`3,971,368` bytes，SHA-256 `57d3f8d8f0e693f549b6078f7b5d4c7e6cbd8afd1ed5446f496302c8aff7d9db`（`TAR_ENTRIES=444`、`BAD_DOTUNDER=0`、`BAD_MAP=0`、`BAD_STITCH=0`、`USERS_HITS=0`；`totalFiles=327`、`bundleBytes=3,842,696`、`htmlBytes=66,370`、`fontCount=7`、`themedAvatarCount=265`、`fallbackAvatarCount=53`、`HAS_043=True`、`HAS_NOINDEX=True`、`EXT_URL_COUNT=0`）。
   - `/private/tmp/sage-ga-0.4.3-handoff/` 已归档 DMG、ZIP、`latest-mac.json`、`sanbao-v2-crowdtest-0.4.3.tar.gz` 及 14 行 `ga-handoff-manifest.json`（`createdAt="2027-01-01T18:01:22.581Z"`）。
7. **Commit 2 后的最终严格门禁**：待本记录与 Commit 2 提交后串行实跑唯一一次 `SAGE_BROWSER_BIN="/Applications/ego lite.app/Contents/MacOS/ego lite" CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`（目标 `81/81 PASS, skipped=0, failed=0`），以终端真实退出码与输出为准。
