---
title: Sage v0.4.1（c8e80f105）Atelier 3.0 二十闭环加固正式双公证 GA 发布与五大公证真包终验记录
doc_type: note
module: packaging-sage
topic: sage-0-4-1-atelier3-notarized-ga-release
status: stable
created: 2026-12-29
updated: 2026-12-29
owner: self
source: human+ai
---

# Sage v0.4.1（`c8e80f105`）Atelier 3.0 二十闭环加固正式双公证 GA 发布与五大公证真包终验记录

- 日期：2026-12-29
- 构建源提交：`c8e80f105fedbc632ee4ffdb74608142d9da9e3c`（Commit 1，干净工作树构建锚点）
- 分支：`main`（基于 `4e0831a4941d28c0f017745616af43f38a08ec55`）
- 版本标签：`v0.4.1`
- 关联决策：[ADR-0736](../../../adr/ADR-0736.md)、[ADR-0735](../../../adr/ADR-0735.md)、[ADR-0732](../../../adr/ADR-0732.md)、[ADR-0731](../../../adr/ADR-0731.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0538](../../../adr/ADR-0538.md)、[ADR-0015](../../../adr/ADR-0015.md)
- 产品配置：[product.json](../../../../packaging-sage/product.json)
- 证据清单：[current-release-manifest.json](evidence/current-release-manifest.json)
- 前序公证记录：[0.4.0 公证发布记录](2026-12-28-sage-0-4-0-atelier3-notarized-ga-release.md)

## Problem

Wave D10-Desktop（[ADR-0736](../../../adr/ADR-0736.md)）需要将已完成 `Wave D9.5`（[ADR-0732](../../../adr/ADR-0732.md)）、`Wave D9.6`、`Wave D9.7` 与 `Wave D9.8`（[ADR-0735](../../../adr/ADR-0735.md)，`96/100` 上市放行计分卡）的 `main` 基线签发为 `Sage v0.4.1` 正式双公证 GA：

1. 将唯一版本真源 `packaging-sage/product.json` 升至 `0.4.1`，在干净 Commit 1（严格只改 4 个文件、零 `**/src/**` 变更）上完成 Developer ID 签名、Apple 官方双公证装订与装订后双制品 `latest-mac.json`。
2. 在已装订公证成品上严格串行跑通五大公证真包终验（零 `Google Chrome.app`），晋级 17 份验收证据，归档 `--lock-offline` 离线众测包与 14 行交接清单。
3. 独立提交 Commit 2（不改写 Commit 1），在 Commit 2 后实跑唯一一次低负载严格门禁 `gate:strict` 全绿，再快进同步分支、签发标签与 GitHub Release `v0.4.1`。

## Decision

1. **Commit 1（`c8e80f105fedbc632ee4ffdb74608142d9da9e3c`：纯升版 `0.4.1`）**：
   - 仅修改 `packaging-sage/product.json`（`version: "0.4.1"`、`dmg.volumeName: "Sage 0.4.1"`、`dmg.fileName: "Sage-0.4.1-arm64.dmg"`，SHA-256 `5af208567363c50527c838c1b702f258b0cf0222130cf9077db4c48734ed44e5`）、`apps/sage-shell/package.json`、`README.md` 与 `CHANGELOG.md` 4 个文件。
   - 保持 `**/src/**` 与其余全部 19+ 永久冻结文件（`contracts-pin.json` `44/44`、`assets/sage/manifest.json`、两份 `docs/specs/2026-11-26-billing-accounts-*.json`、`apps/sage-shell/DESIGN.md`、`docs/evidence/dev-00/*`、`apps/sage-shell/config/shell.cordis.patch.yml`）`0 B` diff。
   - 前置校验 `verify-pin.mjs` `44/44`（只读 Epoch 1.4 契约 `/private/tmp/sage-soul-c2233e45/docs/contracts`）、`typecheck`、`build` 通过，`desktop-bundle.js = 3,609,337 B`（`<= 3,635,000 B`）。
2. **Developer ID 签名、Apple 官方双公证装订与装订后双制品 `latest-mac.json`**：
   - 在干净 Commit 1（`relevantTrackedWorktreeClean=true`）注入 9 项公开生产变量，依次执行 `produce-inputs.sh --replace`、`validate-inputs.mjs`、`assemble.sh --replace` 与 `sign.sh --execute --identity-sha256`（`KUCMBTLGS8`）。
   - 第一段 `Sage.app` 公证装订获 Apple `Accepted`（`295a84b8-df4b-44b2-9c5e-633c9a2dd9c0`）；第二段 `dmg.sh` 与 `notarize.sh --dmg` 获 Apple `Accepted`（`4b9d5e5b-a38c-4c57-8c45-99db10499baa`）；两段均通过 `xcrun stapler validate`。
   - `.dmg` 装订定格字节后执行 `release-update-feed.sh --execute --replace`，生成 `Sage-0.4.1-mac.zip` 与双制品 `latest-mac.json`，`sage-desktop-update-feed-v1.schema.json`（`Draft202012Validator` + `FormatChecker`）校验 `0 errors`。
3. **五大公证真包终验与两份非打包验收脚本最小对齐（纳入 Commit 2）**：
   - 严格串行跑通全部 5 项终验（零 `Google Chrome.app` 使用、每项前后 `pgrep` 确认零残留 `Sage.app` 进程，均 exit `0`）。期间定位 2 份非打包验收脚本的既有期望/沙盒偏差，经规划复核批准后在 Commit 2 做最小对齐修复（零 `**/src/**` 修改，不影响已公证 Commit 1 `Sage.app` 任何字节）：
     - `apps/sage-shell/test/support/desktop-live-check.mjs`（4 处最小改动）：
       1. `S001` 首屏检查前等待 `button.login-primary` 渲染就绪，消除冷启状态竞态。
       2. 账号菜单点击 `#sage-account-menu button[aria-label="账号与设置页"]` 前增加双 `requestAnimationFrame` 稳定化及最多 3 次有界重试（间隔 `250ms`），避免弹层未稳态导致点击落空。
       3. `first-save` 的 `freshDefaults.theme` 与 `beforeSave` 的 `expectedTheme` / `expectSystemEffective` 对齐 [ADR-0732](../../../adr/ADR-0732.md)（`DEFAULT_DISPLAY_PREFERENCE_VALUES.theme = 'light'`）。
       4. `knowledge` 阶段 `signedOutSendProbes` 改为按 `evidence.reads.signedOutGate` 是否实际执行签出态门控断言（签出启动仍严格要求 `=== 1`；因 [ADR-0732](../../../adr/ADR-0732.md) 持久化 `local-byok` 会话而跳过 `S001` 的重启启动严格要求 `=== 0`）。
     - `scripts/acceptance/agent-desktop-full-ui-ux-audit.mjs`（1 处最小改动）：`AXCancel` 分支保留 `osascript`（`System Events` `key code 53`）首选；当沙盒拦截 AppleEvents（`-600`）致 `osaRes.status !== 0` 时，回退 CDP `Input.dispatchKeyEvent` 发送 `Escape`（`windowsVirtualKeyCode: 27`, `nativeVirtualKeyCode: 53`）。
4. **证据晋级、离线众测包、测试锚点同步与独立 Commit 2 收口**：
   - 运行 `promote-evidence.mjs --replace` 将 17 份真实验收证据晋级至 `docs/notes/implemented/packaging/evidence/current-release-manifest.json`（`source.commit: "c8e80f105fedbc632ee4ffdb74608142d9da9e3c"`）。
   - 同步 `apps/sage-shell/test/wave-m5-workbenches-extensions-experts-kb.spec.ts` 第 21 行 `packaging-sage/product.json` SHA-256 锚点为 `5af208567363c50527c838c1b702f258b0cf0222130cf9077db4c48734ed44e5`，更新 `packaging-sage/README.md`、`README.md`、`docs/adr/ADR-0736.md`、`docs/adr/README.md` 与 `docs/adr/decisions.json`。
   - 构建 `--lock-offline` 离线众测包 `sanbao-v2-crowdtest-0.4.1.tar.gz`，连同 DMG、ZIP、`latest-mac.json` 与 14 行 `ga-handoff-manifest.json` 归档至 `/private/tmp/sage-ga-0.4.1-handoff/`；清理 `packaging-sage/staging`、`apps/sage-shell/dist/web-harness`、`/private/tmp/sage-d10-app`、`/private/tmp/sage-d10-drills` 与 `/private/tmp/sage-d10-crowdtest`。
   - 独立提交 Commit 2（不改写 Commit 1）；Commit 2 后实跑唯一一次低负载 `CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`（`81/81`）验证，全绿后再清理 `/private/tmp/sage-soul-c2233e45`、快进同步分支、推送远端并签发 `v0.4.1` 标签与 GitHub Release。

## Alternatives considered

- **回退 `ADR-0732` 默认 `light` 主题或 `local-byok` 会话持久化来迎合旧验收脚本**：否决。二者是 `Wave D9.5` 已批准的产品行为且已打入公证成品；非打包脚本最小对齐既不削弱断言，又保证 Commit 1 字节锚点零漂移。
- **在沙盒 `osascript` 返回 `-600` 时放弃 Drill 5 的 `role="menu"` 覆盖率或强改宿主机权限**：否决。保留 `osascript` 为首选并在非零退出时回退 CDP `Escape`，可在不放宽安全边界前提下完整跑通 `48/48` 项真包巡检。
- **将证据晋级或脚本修复并入 Commit 1 重签双公证**：否决。`desktop-live-check.mjs` 与 `agent-desktop-full-ui-ux-audit.mjs` 不进入 `Sage.app`；独立 Commit 2 保持构建源 Commit 1 干净可复验。
- **在 `.dmg` 装订前生成 `latest-mac.json`**：否决。装订会改变 `.dmg` 最终 SHA-256。

## Consequences

- `Sage v0.4.1` 正式双公证产物与 `v0.4.1` 标签严格锚定构建源 Commit 1 `c8e80f105fedbc632ee4ffdb74608142d9da9e3c`；Commit 2 独立承载 17 份晋级证据、2 份非打包验收脚本的最小对齐修改、`wave-m5` `product.json` SHA-256 锚点同步与发布治理文档。
- 全部冻结文件（除 `packaging-sage/product.json` 升版外）与 `**/src/**` 保持 `0 B` diff；`desktop-bundle.js = 3,609,337 B`（`<= 3,635,000 B`）、`src/main/index.ts = 1,432 L`、`styles-session.ts = 223 L`。
- 证据边界保持诚实：
  - `root-ownership-matrix` 如实记录 `mockKeychain=false`、`artifactValid=true` 与 `summary={verified:5, partial:17, gap:0}`，以及 `allCriteriaVerified=false`、`releaseVerified=false`、`passed=false`（不沿用 `0.4.0` 的 `6/16/0`）。
  - Drill 1 独立 `baseline` 与 Drill 3 使用 `--use-mock-keychain` 做无人值守启动；Drill 2 使用真实系统钥匙串。
  - Drill 3 早期队列 FIFO 诚实标注 `earlyQueueFifoDirectObservability="unobservable"`。
  - Drill 4 明确为组件级当前编译代码 `0.4.0 -> 0.4.1` 环回 `302` 流式 SHA-256 演练（`scope="component-unit-current-code-not-old-0.4.0-binary"`），且 `installActionInvoked=false`。
  - `accept-dmg` 的 Gatekeeper 段 `quit.sigkillSent=false`（`termSent=true`、`processesGone=true`、`cdpPortClosed=true`）。
  - Commit 2 后的最终严格门禁（`CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`）在本记录提交后实跑，不在此预填尚未执行的结果。

## Verification

1. **Commit 1（`c8e80f105fedbc632ee4ffdb74608142d9da9e3c`）构建与红线校验**：
   - 变更范围：仅 `packaging-sage/product.json`、`apps/sage-shell/package.json`、`README.md`、`CHANGELOG.md`（`4 files changed, 21 insertions(+), 9 deletions(-)`）。
   - `packaging-sage/product.json` SHA-256：`5af208567363c50527c838c1b702f258b0cf0222130cf9077db4c48734ed44e5`。
   - `apps/sage-shell/lib/main/desktop-bundle.js`：`3,609,337` bytes（`<= 3,635,000` bytes；原始包 `3,596,414` bytes）。
   - `apps/sage-shell/src/main/index.ts`：`1,432` 行；`styles-session.ts`：`223` 行；`git diff 4e0831a4941d28c0f017745616af43f38a08ec55 -- '**/src/**'`：`0` bytes。
   - `verify-pin.mjs`：`44/44` PASS（只读 Epoch 1.4 契约 `c2233e45`）；`typecheck` PASS；`build` PASS；`README.md` = `215` 行。
2. **输入构建、签名与 Apple 双公证装订（Keychain Profile `sage-notary`）**：
   - `input-build-stamp.json`：`schemaVersion="sage.input-build-stamp.v1"`、`headCommit="c8e80f105fedbc632ee4ffdb74608142d9da9e3c"`、`desktopBundleSha256="244ed79ae9ca7ced4607635781b0bfa11fff8f73c4fbd0261ad2f900693abf02"`、`producedAt="2026-12-29T15:02:00.818Z"`。
   - `sage-build.json`：`schemaVersion=4`、`product.version="0.4.1"`、`product.build="1"`、`product.architecture="arm64"`、`product.distribution="release"`、`product.trialBuild=false`、`runtime.electronVersion="43.3.0"`、`runtime.profileGeneration="sage-0-4-1-build-1-arm64"`、`runtime.profileManifestSha256="afbef12e1ff7ded2d16ea98a2003cf538234104bc63281286a28db85f012fd55"`、`runtime.artifactAttestationDigest="sha256:3927077f957e40f01e73e222e0564bb0874b58903d153d3a73835b9e836475b2"`、`signing.notarized=true`、`source.commit="c8e80f105fedbc632ee4ffdb74608142d9da9e3c"`、`source.relevantTrackedWorktreeClean=true`。
   - 签名证书：`Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`，SHA-256 `9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`。
   - `Sage.app`：Submission ID `295a84b8-df4b-44b2-9c5e-633c9a2dd9c0`，`status="Accepted"`，`stapledAt="2026-12-29T15:23:08.918Z"`，`targetSha256="5c465cc13c89224f1f73801df6aa9932fd6e31641a8c6db6b1299e2c9faad32f"`；`xcrun stapler validate` exit `0`（`The validate action worked!`）；`spctl -a -vv -t exec` 返回 `accepted / source=Notarized Developer ID`。
   - `Sage-0.4.1-arm64.dmg`：Submission ID `4b9d5e5b-a38c-4c57-8c45-99db10499baa`，`status="Accepted"`，`stapledAt="2026-12-29T15:49:20.657Z"`，`targetSha256="64febfe2072bc303e6fa8600206453b185ba45bd112fbfc8afec9f62d1dcbdbb"`；`xcrun stapler validate` exit `0`（`The validate action worked!`）；外层 UDZO 容器 `spctl -a -vv -t open --context context:primary-signature` 返回 `rejected / source=no usable signature`（exit `3`，外层容器无代码签名，属 macOS 预期）。
3. **正式产物精确字节数、SHA-256 与 Schema 校验（DMG 装订后生成）**：
   - `Sage-0.4.1-arm64.dmg`：`450,210,837` bytes（`dmg_size_mb=429.35451221466064`），SHA-256 `64febfe2072bc303e6fa8600206453b185ba45bd112fbfc8afec9f62d1dcbdbb`。
   - `Sage-0.4.1-mac.zip`：`324,864,963` bytes，SHA-256 `e68f918f5c200db4cc24ad7218f9a5d98babb1a3a435d692971011a0fa55c4d7`。
   - `latest-mac.json`：`1,018` bytes，SHA-256 `c2a2f36fbde12946c6125c926580550a6dd852f26ee19f693e73451b57f3f737`（`pub_date="2026-12-29T15:50:34.979Z"`、`url="https://sagegogo.com/releases/Sage-0.4.1-mac.zip"`、`dmg_url="https://sagegogo.com/releases/Sage-0.4.1-arm64.dmg"`）；Draft 2020-12 Schema `0` errors（`currentRelease="0.4.1"`）。
4. **五大公证真包终验（严格串行、零 Google Chrome、全部 exit `0`）**：
   - **Step 0**：只读挂载 DMG → `ditto` 提取至 `/private/tmp/sage-d10-app/Sage.app` → 卸载 `disk8`；`codesign --verify --deep --strict` exit `0`；`xcrun stapler validate` exit `0`。
   - **Drill 1（`accept-dmg.mjs` + 独立 `desktop-live-check --phase baseline` + 默认商务冷启 + `.wf-card 14px`）**：`accept-dmg.mjs` `exit 0`、`passed=true`、`expectedSourceCommit=sourceCommit="c8e80f105fedbc632ee4ffdb74608142d9da9e3c"`、`mountedTreeSha256=installedTreeSha256="5c465cc13c89224f1f73801df6aa9932fd6e31641a8c6db6b1299e2c9faad32f"`、`gatekeeper.launchedVia="open"`、`gatekeeper.quit={termSent:true, sigkillSent:false, processesGone:true, cdpPortClosed:true}`、7 项 `cleanup` 全 `true`。独立空 `0700` `SAGE_ROOT` `baseline` `exit 0`、`passed=true`、`S001` 落款 `Sage v0.4.1 · 数据只保存在这台电脑上，不会上传。`、`exceptions=[]`、`consoleErrors=[]`。同一空根冷启探针：`exit 0`、`passed=true`、`dataSageStyle="sage"`、`sageRadius="14px"`、`initialMode="light"`（浅色 `sidebar=#eff3f7`、`canvas=#f8fafc`、`brand=#396397`、`bleed=0`；深色翻转 `sidebar=#0b1017`、`canvas=#111822`、`brand=#7aa5dc`、`bleed=0`）；`A01` 工作流页（`ariaCurrent="page"`、`cardCount=8`、`firstWfCardRadius="14px"`、`allRadii14px=true`、`uniqueRadii=["14px"]`、浅深 `bleed=0`）。
   - **Drill 2（`root-ownership-matrix.mjs`，无 `--use-mock-keychain`）**：`exit 0`、`mockKeychain=false`、`keychainMode="system"`、`artifactValid=true`、`codesignStrictVerified=true`、`staplerValidated=true`、`sourceCommitMatches=true`、`worktreeClean=true`、`spctl="accepted / Notarized Developer ID"`、`summary={verified:5, partial:17, gap:0}`、`allCriteriaVerified=false`、`releaseVerified=false`、`passed=false`、`signedOutBusinessDenied=true`。
   - **Drill 3（`sage://` 冷热深链与负路径拒止）**：`exit 0`、`CFBundleURLTypes={role:"Viewer", urlName:"com.lute.sage.url", schemes:["sage"]}`、`primaryPid=18080`、`sameProcessRemained=true`、`sequentialObservedCodes=["AP-20261229-COLD01","AP-20261229-COLD02"]`、`invalidCodeAcceptedByUi=false`、`filesUnchanged=true`（排除 `data/ledger` 与 `electron/session-data` 后台缓存）、`earlyQueueFifoDirectObservability="unobservable"`；SQLite `ledgerRowFound=true`（`matter_id="store-access-plan:deeplink-guard"`、`checkpoint="TERMINAL"`、`actor="system:deeplink-firewall"`、`tool_or_action="store.deeplink.rejected"`、`payload_json={"code":"deeplink-parameter-rejected","reason":"path-traversal-or-unknown-target","source":"second-instance"}`）；`cleanup={sigtermSent:true, sigkillSent:false, processGroupGone:true}`、`protocolHandlerBefore=protocolHandlerAfter="com.lute.sage"`、`protocolHandlerUnchanged=true`。
   - **Drill 4（`0.4.0 -> 0.4.1` 环回 `302` + `324,864,963 B` 流式 SHA-256 + SSR）**：`exit 0`、`scope="component-unit-current-code-not-old-0.4.0-binary"`、`manifestRedirectHits=1`、`manifestHits=1`、`zipHits=1`、`bytesZipServed=324,864,963`、`stagedMode="0600"`、`shaMatchesZip=true`、`bytesMatchZip=true`、`lastEvent="archive-integrity-verified"`、`statusState="downloaded"`、`availableVersion="0.4.1"`、`installActionInvoked=false`、`observedOutbound=3`、`nonLoopbackRequests=0`；SSR：`downloadedOk=true`（`data-updater-pill="downloaded"`、`更新已就绪 v0.4.1`）、`idleOk=true`（`idlePillNodes=0`）。
   - **Drill 5（`agent-desktop 1.4.1 --packaged-app` 全量巡检）**：`exit 0`、`passed=48/48`（`Matrix-A=26/26`、`Matrix-B=5/5`、`Matrix-C=17/17`、`failed=0`、`zeroFail=true`、`orphanProcessClean=true`、`fatalError=null`、`electronPid=28892`、`lockedWindowId="w-127947"`）、`TIMEOUT=0`、交通灯重叠判据零失败。
5. **证据晋级、离线众测包与交接目录**：
   - `promote-evidence.mjs --replace` exit `0`：17 份证据写入 `docs/notes/implemented/packaging/evidence/64febfe2072bc303e6fa8600206453b185ba45bd112fbfc8afec9f62d1dcbdbb-8d34b3cfc04a6361/`；`current-release-manifest.json` 指向 `source.commit="c8e80f105fedbc632ee4ffdb74608142d9da9e3c"`、`artifact.name="Sage-0.4.1-arm64.dmg"`、`artifact.bytes=450210837`。
   - `sanbao-v2-crowdtest-0.4.1.tar.gz`：`3,969,491` bytes，SHA-256 `6cd9fb0dd7836bdded29e6a89eb4d92264f6c99a16a0d94e6a37d0033392f42c`（`TAR_ENTRIES=444`、`BAD_MAP_COUNT=0`、`BAD_STITCH_COUNT=0`、`BAD_DOTUNDER_COUNT=0`、`TAR_USERS_STRING_HITS=0`；`index.html`：`CROWDTEST_HAS_041=True`、`CROWDTEST_HAS_NOINDEX=True`、`CROWDTEST_EXT_URL_COUNT=0`；`bundleBytes=3,835,616`、`htmlBytes=66,370`、`totalFiles=327`、`fontCount=7`、`themedAvatarCount=265`、`fallbackAvatarCount=53`）。
   - `/private/tmp/sage-ga-0.4.1-handoff/` 已归档 DMG、ZIP、`latest-mac.json`、`sanbao-v2-crowdtest-0.4.1.tar.gz` 及 14 行 `ga-handoff-manifest.json`（`createdAt="2026-12-29T16:42:25.715Z"`）。
6. **Commit 2 后的最终严格门禁**：待本记录与 Commit 2 提交后串行实跑唯一一次 `CI=1 SAGE_REQUIRE_CONTRACTS=1 pnpm run gate:strict`（目标 `81/81 PASS, skipped=0, failed=0`），以终端真实退出码与输出为准。
