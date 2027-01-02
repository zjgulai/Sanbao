---
title: Sage v0.4.4（fb0065980）原生工作流 UI、交付视图舞台与中文斜杠技能池正式双公证 GA 发布记录
doc_type: note
module: packaging-sage
topic: sage-0-4-4-native-workflow-ui-notarized-ga-release
status: stable
created: 2027-01-02
updated: 2027-01-02
owner: self
source: human+ai
---

# Sage v0.4.4（`fb0065980`）原生工作流 UI、交付视图舞台与中文斜杠技能池正式双公证 GA 发布记录

- 日期：2027-01-02
- 构建源提交：`fb006598041561ff0397e168f939827048d00fbe`（Commit 1，干净工作树构建锚点）
- 分支：`main`（由 `1c79ff42f5d2d61f92ebb5f07205adba66222c02` 快进合入 `e4f6f49b8a1c2e97dc24b1bef1c85b5fe6a2179c`）
- 版本标签：`v0.4.4`
- 关联决策：[ADR-0742](../../../adr/ADR-0742.md)、[ADR-0741](../../../adr/ADR-0741.md)、[ADR-0740](../../../adr/ADR-0740.md)、[ADR-0739](../../../adr/ADR-0739.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0538](../../../adr/ADR-0538.md)、[ADR-0015](../../../adr/ADR-0015.md)
- 前置变更：[Wave WF-8B v0.4.4 原生工作流 UI 记录](../surface/2027-01-02-wave-wf8b-v044-native-workflow-ui.md)
- 产品配置：[product.json](../../../../packaging-sage/product.json)
- 证据清单：[current-release-manifest.json](evidence/current-release-manifest.json)
- 前序公证记录：[0.4.3 公证发布记录](2027-01-01-sage-0-4-3-d72-revocation-notarized-ga-release.md)

## Problem

Wave WF-9B / Wave v0.4.4-Desktop（[ADR-0742](../../../adr/ADR-0742.md)）需要将已完成 `Wave WF-8B`（`e4f6f49b8a1c2e97dc24b1bef1c85b5fe6a2179c`，[ADR-0741](../../../adr/ADR-0741.md)：动态工作流 Draft 2020-12 Schema `$ref` 归一化表单、`wf_table` `.csv`/`.xlsx` 上传与 `tool_service` Ed25519 `.sagepack` 连接器水合、`Cmd+K` 工作流按需检索、128 KiB 交付视图无损折叠与 8 积木右侧舞台，以及 500/1200 技能池扩容与中文斜杠分级检索）快进合入 `main` 并签发为 `Sage v0.4.4` 正式双公证 GA：

1. 快进合入 `e4f6f49b8a1c2e97dc24b1bef1c85b5fe6a2179c` 并清理临时工作树 `../Sage-v044`，在零新增 `apps/sage-shell/src/**` 改动前提下将唯一版本真源 `packaging-sage/product.json` 升至 `0.4.4`（Commit 1 `fb006598041561ff0397e168f939827048d00fbe`），完成 Developer ID（`KUCMBTLGS8`）签名、Apple 官方双公证装订与装订后双制品 `latest-mac.json`。
2. 在已装订公证成品上严格串行跑通五大公证真包终验（`SAGE_BROWSER_BIN` 指向 Ego Lite、零新启 `Google Chrome.app`），晋级 17 份验收证据，归档 `--lock-offline` 离线众测包与 14 行交接清单。
3. 独立提交 Commit 2（不改写 Commit 1）并打标 `v0.4.4`，实跑唯一一次严格门禁 `gate:strict`，经独立只读审计 Gate A 放行后推送 `origin/main` 与 `v0.4.4` 标签及 GitHub Release，最终完成 Gate B 核验。

## Decision

1. **快进合入、工作树清理与 Commit 1（`fb006598041561ff0397e168f939827048d00fbe`：纯升版 `0.4.4`）**：
   - 将 `main` 由 `1c79ff42f5d2d61f92ebb5f07205adba66222c02` 快进合并至 `e4f6f49b8a1c2e97dc24b1bef1c85b5fe6a2179c` 并移除 `../Sage-v044`（不影响其余 3 个存量 worktree）。
   - 修改 `packaging-sage/product.json`（`version: "0.4.4"`、`dmg.volumeName: "Sage 0.4.4"`、`dmg.fileName: "Sage-0.4.4-arm64.dmg"`，SHA-256 `09c1b8c5e442442184b7282ae734b22a496eb763daf9a6b5fd0cd11e7e599d99`）、`apps/sage-shell/package.json`、`apps/sage-shell/test/wave-m5-workbenches-extensions-experts-kb.spec.ts` 第 21 行哈希锚点、`packaging-sage/README.md`、`README.md`（保持 `215` 行、不预添未创建 Note 链接）、`CHANGELOG.md`、`docs/adr/ADR-0742.md`、`docs/adr/README.md` 与 `docs/adr/decisions.json`。
   - 保持 `apps/sage-shell/src/**` 相对 `e4f6f49b8a1c2e97dc24b1bef1c85b5fe6a2179c` 零改动，保持 `contracts-pin.json`（Epoch `1.6`、`51/51`）、`docs/governance/*`、`apps/sage-shell/test/web-harness.spec.ts` 与四大热点（`1432 / 1054 / 223 / 780`）相对 `1c79ff42f5d2d61f92ebb5f07205adba66222c02` `0 B` diff；跨仓 `../Sage-Native-soul` 与 `../Sage-2.0` 保持 `0 B` 写入。
   - 前置校验 `verify-pin.mjs --consumer-role desktop` `PASS — 51/51 files (commit-reproducible 028c592d + disk hashes)`，`typecheck` 与 `build` exit `0`，`desktop-bundle.js = 3,634,024 B <= 3,635,000 B`。
2. **Developer ID 签名、Apple 官方双公证装订与装订后双制品 `latest-mac.json`**：
   - 在干净 Commit 1（`relevantTrackedWorktreeClean=true`）注入 9 项公开生产变量，串行执行 `produce-inputs.sh --replace`、`producer-contract-test.mjs`、`assemble.sh --replace` 与 `sign.sh --execute --identity-sha256`（`KUCMBTLGS8`）。
   - 第一段 `Sage.app` 公证装订获 Apple `Accepted`（`f1b9a82f-9842-4c6a-97f4-cbb407d1f02c`）；第二段 `dmg.sh` 与 `notarize.sh --dmg` 获 Apple `Accepted`（`66af8276-4e3f-4509-8e8a-9aff01d92341`）；两段均通过 `xcrun stapler validate`。
   - `.dmg` 装订定格字节后执行 `release-update-feed.sh --execute --replace`，生成 `Sage-0.4.4-mac.zip` 与双制品 `latest-mac.json`，`schemas/sage-desktop-update-feed-v1.schema.json`（`Draft202012Validator` + `FormatChecker`）校验 `0 errors`。
3. **五大公证真包串行终验**：
   - 从已装订 `Sage-0.4.4-arm64.dmg` 只读挂载并 `ditto` 提取 `/private/tmp/sage-044-app/Sage.app`，严格串行跑通全部 5 项终验（零重试、零修改仓库文件、每项前后 `pgrep` 确认零残留 `Sage.app` 进程，全部 exit `0`）。
   - 同步验证打包内 `Contents/Resources/app/lib/main/authority/oidc-runtime.js`（SHA-256 `2e67a4ad3ab42aa63f0c5fe79768b051d212e108280cc7bee20bb68709990b88`）的环回响应头、零外链与 XSS 实体转义。
4. **证据晋级、离线众测包、独立 Commit 2、`81/81 gate:strict` 与双门禁签发**：
   - 运行 `promote-evidence.mjs --replace` 将 17 份真实验收证据晋级至 `docs/notes/implemented/packaging/evidence/current-release-manifest.json`（`source.commit: "fb006598041561ff0397e168f939827048d00fbe"`）。
   - 构建 `--lock-offline` 离线众测包 `sanbao-v2-crowdtest-0.4.4.tar.gz`，连同 DMG、ZIP、`latest-mac.json` 与 14 行 `ga-handoff-manifest.json` 归档至 `/private/tmp/sage-ga-0.4.4-handoff/`；清理临时目录并保留 `/private/tmp/sage-ga-0.4.4-handoff/` 与 `packaging-sage/release/`。
   - 落盘本记录并更新 `docs/adr/ADR-0742.md`、`docs/adr/README.md`、`docs/adr/decisions.json` 与 `README.md` 第 184 行（保持 `215` 行），独立提交 Commit 2（不 `--amend` Commit 1）并打标 `v0.4.4`。
   - Commit 2 后实跑唯一一次 `SAGE_BROWSER_BIN="/Applications/ego lite.app/Contents/MacOS/ego lite" CI=1 SAGE_CONTRACTS_DIR=/Users/pray/project/Sage_hub/Sage-Native-soul/docs/contracts SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`，全绿并经 `@evidence-auditor` Gate A 批准后推送 `origin/main` 与 `v0.4.4` 及创建 GitHub Release（不推 `fix/stage2-audit-20261223`），最终完成 Gate B 终签。

## Alternatives considered

- **将证据晋级或发布记录并入 Commit 1 重签双公证**：否决。文档与晋级证据不进入 `Sage.app`，独立 Commit 2 保持构建源 Commit 1 与公证产物字节锚点严格一致。
- **在 `.dmg` 装订前生成 `latest-mac.json`**：否决。装订会改变 `.dmg` 最终字节与 SHA-256。
- **对 Drill 2 启用 `--use-mock-keychain`**：否决。保持真实系统钥匙串实测（`mockKeychain=false, keychainMode="system"`），如实记录 `summary={verified:5, partial:17, gap:0}` 与 `releaseVerified=false` 边界。

## Consequences

- `Sage v0.4.4` 正式双公证产物、`current-release-manifest.json` 统一锚定构建源 Commit 1 `fb006598041561ff0397e168f939827048d00fbe`；Commit 2 与 `v0.4.4` 标签独立承载 17 份晋级证据与发布治理记录。
- `apps/sage-shell/src/**` 相对 `e4f6f49b8a1c2e97dc24b1bef1c85b5fe6a2179c` 为 `0 B` diff；`contracts-pin.json`、`docs/governance/*`、`apps/sage-shell/test/web-harness.spec.ts` 与四大热点（`1432 / 1054 / 223 / 780`）相对 `1c79ff42f5d2d61f92ebb5f07205adba66222c02` 为 `0 B` diff；`desktop-bundle.js = 3,634,024 B <= 3,635,000 B`。
- 证据边界保持诚实：
  - Drill 1a 首跑一次通过（`retries=0`、`passed=true`、`sigkillSent=false`、7 项 `cleanup` 全 `true`）。
  - Drill 1b 独立空根 `baseline` 与 Drill 3 使用 `--use-mock-keychain` 做无人值守启动；Drill 2 使用真实系统钥匙串（无 `--use-mock-keychain`）。
  - Drill 2 `root-ownership-matrix` 如实记录 `mockKeychain=false`、`keychainMode="system"`、`artifactValid=true`、`summary={verified:5, partial:17, gap:0}`、`allCriteriaVerified=false`、`releaseVerified=false`、`passed=false`、`signedOutBusinessDenied=true` 与 `findings.preLockZeroWriteGap.observed=true`（`staleLockRefusal`: `createdEntries=0, changedEntries=1`）。
  - Drill 3 早期队列 FIFO 诚实标注 `earlyQueueFifoDirectObservability="unobservable"`。
  - Drill 4 明确为组件级当前编译代码 `0.4.3 -> 0.4.4` 环回 `302` 流式 SHA-256 演练（`scope="component-unit-current-code-not-old-0.4.3-binary"`），且 `installActionInvoked=false`。
  - Commit 2 后的最终严格门禁（`CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`）在本记录提交后实跑，不在此预填尚未执行的结果。

## Verification

1. **Commit 1（`fb006598041561ff0397e168f939827048d00fbe`）构建与红线校验**：
   - `packaging-sage/product.json` SHA-256：`09c1b8c5e442442184b7282ae734b22a496eb763daf9a6b5fd0cd11e7e599d99`。
   - `apps/sage-shell/lib/main/desktop-bundle.js`：`3,634,024` bytes（`<= 3,635,000` bytes）。
   - 四大热点行数：`main/index.ts=1432`、`main/session/session-channel.ts=1054`、`product/app/desktop/session/styles-session.ts=223`、`product/app/desktop/session/session-view.tsx=780`；`README.md = 215` 行。
   - `verify-pin.mjs --consumer-role desktop`：`PASS — 51/51 files (commit-reproducible 028c592d + disk hashes)`；`typecheck` 与 `build` exit `0`；`../Sage-Native-soul` 与 `../Sage-2.0` `0 B` 写入。
2. **输入构建、签名与 Apple 双公证装订（Keychain Profile `sage-notary`）**：
   - `input-build-stamp.json`：`schemaVersion="sage.input-build-stamp.v1"`、`headCommit="fb006598041561ff0397e168f939827048d00fbe"`、`desktopBundleSha256="b5d2c386935541046cc0eb347e2f506860fc0d889910d33594a01de41734b205"`、`producedAt="2027-01-02T06:43:55.521Z"`。
   - `sage-build.json`：`schemaVersion=4`、`product.version="0.4.4"`、`product.build="1"`、`product.architecture="arm64"`、`product.distribution="release"`、`product.trialBuild=false`、`runtime.electronVersion="43.3.0"`、`runtime.profileGeneration="sage-0-4-4-build-1-arm64"`、`runtime.profileManifestSha256="7ca3503d65776902fb1c8c8bb2f47ab8798cf502c55e0f9a5bee6698bb4fe0c1"`、`runtime.artifactAttestationDigest="sha256:b77da295d13a3954e4e323c5e95ef39e679d57cb2e0d793b991a37ffd857a84b"`、`signing.notarized=true`、`source.commit="fb006598041561ff0397e168f939827048d00fbe"`、`source.relevantTrackedWorktreeClean=true`。
   - 签名证书：`Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`，SHA-256 `9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`。
   - `Sage.app`：Submission ID `f1b9a82f-9842-4c6a-97f4-cbb407d1f02c`，`status="Accepted"`，`stapledAt="2027-01-02T07:04:27.424Z"`，`targetSha256="9acc7ccad3568753b5be5b39f8fde8bed4c11006dbbf8690f07e4c00a2017da6"`；`xcrun stapler validate` exit `0`（`The validate action worked!`）；`spctl -a -vv -t exec` 返回 `accepted / source=Notarized Developer ID`。
   - `Sage-0.4.4-arm64.dmg`：Submission ID `66af8276-4e3f-4509-8e8a-9aff01d92341`，`status="Accepted"`，`stapledAt="2027-01-02T07:18:41.128Z"`，`targetSha256="ea4aef11ade253c8153dff7ea9f1f972f3c0ef69ef65208a77d752725710ecaa"`；`xcrun stapler validate` exit `0`（`The validate action worked!`）。
3. **正式产物精确字节数、SHA-256 与 Schema 校验（DMG 装订后生成）**：
   - `Sage-0.4.4-arm64.dmg`：`451,094,590` bytes（`dmg_size_mb=430.1973247528076`），SHA-256 `ea4aef11ade253c8153dff7ea9f1f972f3c0ef69ef65208a77d752725710ecaa`。
   - `Sage-0.4.4-mac.zip`：`324,894,517` bytes，SHA-256 `8fda80d70b806ec1e7ad5d66360c5629d0c8c697e2170c4664a504ec22537ade`。
   - `latest-mac.json`：`1,007` bytes，SHA-256 `1f9b55f849859970bb18ffc4e90dc21764884999b3cfe787561f40bf55f18cc1`（`pub_date="2027-01-02T07:19:34.331Z"`、`url="https://sagegogo.com/releases/Sage-0.4.4-mac.zip"`、`dmg_url="https://sagegogo.com/releases/Sage-0.4.4-arm64.dmg"`）；Draft 2020-12 Schema（`schemas/sage-desktop-update-feed-v1.schema.json`）`0` errors（`currentRelease="0.4.4"`）。
4. **五大公证真包终验（严格串行、全部首跑 exit `0`）**：
   - **Step 0**：只读挂载 DMG → `ditto` 提取至 `/private/tmp/sage-044-app/Sage.app` → 卸载 `disk4`；`codesign --verify --deep --strict`、`xcrun stapler validate`、`spctl -a -vv -t exec` 全过。
   - **Drill 1（`accept-dmg.mjs` + 独立 `baseline` + 商务 `sage`/`14px`/零串色 + 中文商务 OIDC 回调）**：`accept-dmg.mjs` 首跑 `exit 0`（`retries=0`）、`passed=true`、`expectedSourceCommit=sourceCommit="fb006598041561ff0397e168f939827048d00fbe"`、`mountedTreeSha256=installedTreeSha256="9acc7ccad3568753b5be5b39f8fde8bed4c11006dbbf8690f07e4c00a2017da6"`、`gatekeeper.launchedVia="open"`、`gatekeeper.quit={termSent:true, sigkillSent:false, processesGone:true, cdpPortClosed:true}`、7 项 `cleanup` 全 `true`。独立空 `0700` 根 `baseline` `exit 0`、`passed=true`、`version={documentVersion:"0.4.4", productVersion:"0.4.4"}`、`S001` 落款 `Sage v0.4.4 · 数据只保存在这台电脑上，不会上传。`、`exceptions=[]`、`consoleErrors=[]`。商务探针：`dataSageStyle="sage"`、`accent="#396397"`、`bleedCount=0`、`A01`：`ariaCurrent="page"`、`cardCount=41`、`firstWfCardRadius="14px"`、`uniqueRadii=["14px"]`、`allRadii14px=true`、`lightBleed=0`、`darkBleed=0`、`sigkillSent=false`。OIDC 回调：`Contents/Resources/app/lib/main/authority/oidc-runtime.js` SHA-256 `2e67a4ad3ab42aa63f0c5fe79768b051d212e108280cc7bee20bb68709990b88`（与仓内一致）；环回成功与 XSS 请求均 `200 text/html; charset=utf-8`、`no-store`、`nosniff`、`externalUrls=0`、`hasSuccessTitle=true`、`hasAccent396397=true`、`xssEscaped=true`、`xssRawPresent=false`。
   - **Drill 2（`root-ownership-matrix.mjs`，无 `--use-mock-keychain`）**：`exit 0`、`mockKeychain=false`、`keychainMode="system"`、`artifactValid=true`、`codesignStrictVerified=true`、`staplerValidated=true`、`sourceCommitMatches=true`、`worktreeClean=true`、`spctl="accepted / Notarized Developer ID"`、`summary={verified:5, partial:17, gap:0}`、`allCriteriaVerified=false`、`releaseVerified=false`、`passed=false`、`signedOutBusinessDenied=true`、`preLockZeroWriteGap.observed=true`（`staleLockRefusal`: `createdEntries=0, changedEntries=1`）。
   - **Drill 3（`sage://` 冷热深链与负路径拒止）**：`exit 0`、`CFBundleURLTypes={role:"Viewer", urlName:"com.lute.sage.url", schemes:["sage"]}`、`primaryPid=41092`、`sameProcessRemained=true`、`sequentialObservedCodes=["AP-20270102-COLD01","AP-20270102-COLD02"]`、`earlyQueueFifoDirectObservability="unobservable"`、非法 `sage://workflows/legacy-slug` → `invalidCodeAcceptedByUi=false`、`businessEffects.filesUnchanged=true`、`ledgerRowFound=true`（`ledger-v1.sqlite3`：`matter_id="store-access-plan:deeplink-guard"`、`checkpoint="TERMINAL"`、`actor="system:deeplink-firewall"`、`tool_or_action="store.deeplink.rejected"`、`recorded_at="2027-01-02T07:27:29.148Z"`）；`cleanup={sigtermSent:true, sigkillSent:false, processGroupGone:true}`。
   - **Drill 4（`0.4.3 -> 0.4.4` 环回 `302` + `324,894,517 B` 流式 SHA-256 + SSR）**：`exit 0`、`scope="component-unit-current-code-not-old-0.4.3-binary"`、`manifestRedirectHits=1`、`manifestHits=1`、`zipHits=1`、`bytesZipServed=324,894,517`、`stagedMode="0600"`、`shaMatchesZip=true`、`bytesMatchZip=true`、`lastEvent="archive-integrity-verified"`、`statusState="downloaded"`、`availableVersion="0.4.4"`、`installActionInvoked=false`、`observedOutbound=3`、`nonLoopbackRequests=0`；SSR：`downloadedOk=true`（`更新已就绪 v0.4.4`）、`idleOk=true`、`idlePillNodes=0`。
   - **Drill 5（`agent-desktop 1.4.1 --packaged-app` 全量巡检）**：首跑 `exit 0`、`passed=48/48`（`Matrix-A=26/26`、`Matrix-B=5/5`、`Matrix-C=17/17`、`failed=0`、`zeroFail=true`、`electronPid=41913`、`lockedWindowId="w-15932"`、`orphanProcessClean=true`、`fatalError=null`、`TIMEOUT=0`）。
5. **证据晋级、离线众测包与交接目录**：
   - `promote-evidence.mjs --replace` exit `0`：17 份证据写入 `docs/notes/implemented/packaging/evidence/ea4aef11ade253c8153dff7ea9f1f972f3c0ef69ef65208a77d752725710ecaa-26c72a8d3ec8471e/`；`current-release-manifest.json` 指向 `source.commit="fb006598041561ff0397e168f939827048d00fbe"`、`artifact.name="Sage-0.4.4-arm64.dmg"`、`artifact.bytes=451094590`。
   - `sanbao-v2-crowdtest-0.4.4.tar.gz`：`3,978,422` bytes，SHA-256 `14fdd8370c1f50613f001e906097b5db7d407ab5d4542950b38d691202b4b5e4`（`TAR_ENTRIES=444`、`BAD_DOTUNDER=0`、`BAD_MAP=0`、`BAD_STITCH=0`、`USERS_HITS=0`；`totalFiles=327`、`bundleBytes=3,860,225`、`htmlBytes=66,370`、`fontCount=7`、`themedAvatarCount=265`、`fallbackAvatarCount=53`、`HAS_044=True`、`HAS_NOINDEX=True`、`EXT_URL_COUNT=0`）。
   - `/private/tmp/sage-ga-0.4.4-handoff/` 已归档 DMG、ZIP、`latest-mac.json`、`sanbao-v2-crowdtest-0.4.4.tar.gz` 及 14 行 `ga-handoff-manifest.json`（`createdAt="2027-01-02T07:32:15.721Z"`）。
6. **Commit 2 后的最终严格门禁**：待本记录与 Commit 2 提交并打标 `v0.4.4` 后实跑唯一一次 `SAGE_BROWSER_BIN="/Applications/ego lite.app/Contents/MacOS/ego lite" CI=1 SAGE_CONTRACTS_DIR=/Users/pray/project/Sage_hub/Sage-Native-soul/docs/contracts SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`（目标 `81/81 PASS, skipped=0, failed=0`），以终端真实退出码与输出为准。
