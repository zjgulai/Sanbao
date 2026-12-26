---
title: Sage v0.3.4（1cf9eb784）正式双公证 GA 发布与五大公证真包终验记录
doc_type: note
module: packaging-sage
topic: sage-0-3-4-notarized-ga-release
status: stable
created: 2026-12-26
updated: 2026-12-26
owner: self
source: human+ai
---

# Sage v0.3.4（`1cf9eb784`）正式双公证 GA 发布与五大公证真包终验记录

- 日期：2026-12-26
- 构建源提交：`1cf9eb784b837ffd1b3e6060cd5fbf3b2ef756e7`（Commit 1，干净工作树构建锚点）
- 分支：`release/v0.3.4-ga`（基于 `80584a45d9d2231006ef609a394a7e5a5cc4b4c2`）
- 版本标签：`v0.3.4`
- 关联决策：[ADR-0719](../../../adr/ADR-0719.md)、[ADR-0718](../../../adr/ADR-0718.md)、[ADR-0717](../../../adr/ADR-0717.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0538](../../../adr/ADR-0538.md)、[ADR-0015](../../../adr/ADR-0015.md)
- 产品配置：[product.json](../../../../packaging-sage/product.json)
- 证据清单：[current-release-manifest.json](evidence/current-release-manifest.json)
- 前序公证记录：[0.3.2 公证发布记录](2026-12-25-sage-0-3-2-notarized-ga-and-appui-closure.md)

## Problem

Wave V1-Desktop（[ADR-0718](../../../adr/ADR-0718.md)）已完成商业闭环 7 屏真后端直连、Stitch `v0.3.4` 基线重封与 macOS CI 修复。Wave V2-A（[ADR-0719](../../../adr/ADR-0719.md)）需签发 `Sage v0.3.4` 正式双公证 GA：

1. 在升版前使用真实 Django 后端（`../Sage-2.0 @ 950084c68525680db840d70ad9dd3fd052075682`）与临时 PostgreSQL 16（`:55433`）重跑 7 屏零 mock E2E，确认 `7 / 7 REAL-BACKEND-WIRED PASS`。
2. 仅编辑 6 个非 `src/` 文件将唯一版本真源升至 `0.3.4`，提交干净 Commit 1 构建锚点，保持 `apps/sage-shell/src/**` 与全部冻结文件零字节改动。
3. 在干净 Commit 1 上完成 `Developer ID Application (KUCMBTLGS8)` 签名、Apple 双公证装订与装订后双制品 `latest-mac.json` 生成（Draft 2020-12 Schema `0 errors`）。
4. 串行跑通全部 5 项公证二进制终验，晋级 17 份真实验收证据，构建 `--lock-offline` 离线众测包并归档交接目录，独立提交 Commit 2 后执行最终 5 项严检。

## Decision

1. **Commit 1（`1cf9eb784b837ffd1b3e6060cd5fbf3b2ef756e7`：7 屏真后端前置核验与纯版本升版）**：
   - 在 `release/v0.3.4-ga`（起点 `80584a45d9d2231006ef609a394a7e5a5cc4b4c2`）执行 `u3-seven-screens-live-backend-e2e.mjs`（`80584a45d × 950084c6`），达成 `7 / 7 REAL-BACKEND-WIRED PASS` 并确认 `:55433` 释放。
   - 仅修改 `packaging-sage/product.json`、`apps/sage-shell/package.json`、`apps/sage-shell/test/wave-m5-workbenches-extensions-experts-kb.spec.ts`、`packaging-sage/README.md`、`README.md` 与 `CHANGELOG.md`（零黑话 `0.3.4` 条目），`apps/sage-shell/src/**` diff 为空，全部冻结文件零字节改动。
2. **Developer ID 签名、Apple 双公证装订与装订后双制品 `latest-mac.json`**：
   - 在干净 Commit 1 `1cf9eb784b837ffd1b3e6060cd5fbf3b2ef756e7`（`relevantTrackedWorktreeClean=true`）注入 9 项公开生产 URL（OIDC / Cloud Commerce / Store MCP / Update Feed），依次执行 `produce-inputs.sh --replace`、`validate-inputs.mjs`、`assemble.sh --replace` 与 `sign.sh --execute --identity-sha256`（`KUCMBTLGS8`）。
   - 完成 `notarize.sh --app` -> `dmg.sh` -> `notarize.sh --dmg`，两段均获 Apple `Accepted` 并通过 `xcrun stapler validate`。`Sage.app` 的 `spctl -a -vv -t exec` 返回 `accepted / source=Notarized Developer ID`。外层 DMG 容器未做单独 `codesign`（与 `0.3.1`/`0.3.2` 一致），DMG 内 `Sage.app` 的 Gatekeeper 放行由 `accept-dmg.mjs` 实测确认。
   - 在 `.dmg` 完成 `stapler staple` 定格最终字节后执行 `release-update-feed.sh --execute --replace`，生成 `Sage-0.3.4-mac.zip` 与双制品 `latest-mac.json`，通过 Draft 2020-12 Schema 校验（`0 errors`）。
3. **五大公证真包终验、17 份证据晋级与离线众测归档**：
   - 串行跑通全部 5 项公证二进制终验（均 exit `0`）。第 5 项 `agent-desktop 1.4.1` 巡检初试遇本仓孤儿 `electron@43.3.0/default_app.asar` 进程组（`PID 88768, PPID=1, PGID=88768`）触发全局 `list-windows` 抖动；仅清理该孤儿进程组后零文件改动一次通过 `48/48 PASS`（未启用脚本修改）。
   - 执行 `promote-evidence.mjs --replace` 将 17 份真实证据晋级至 `docs/notes/implemented/packaging/evidence/current-release-manifest.json`（`version: "0.3.4"`，`source.commit: "1cf9eb784b837ffd1b3e6060cd5fbf3b2ef756e7"`）。
   - 构建 `--lock-offline` 离线众测包 `sanbao-v2-crowdtest-0.3.4.tar.gz`，与 DMG、ZIP、`latest-mac.json` 归档至 `/private/tmp/sage-ga-0.3.4-handoff/`；清理 `packaging-sage/staging`、`apps/sage-shell/dist/web-harness` 与 `/private/tmp/sage-v034-drills`。
   - 新增 [ADR-0719](../../../adr/ADR-0719.md) 与本记录，更新 `docs/adr/README.md`、`docs/adr/decisions.json` 与 `README.md`，独立提交为 Commit 2（不改写已公证 Commit 1）。

## Alternatives considered

- **绕过 `u3-seven-screens-live-backend-e2e.mjs` 或沿用 `0.3.2` 旧证据直接发版**：否决。升版前必须以真实 `Sage-2.0 @ 950084c6` 后端复验 7 屏真账本闭环。
- **遇到 `global_window_inventory_unstable` 后修改 `agent-desktop-full-ui-ux-audit.mjs` 或跳过 `Drill 5`**：否决。先定位并清理自有孤儿 `PID 88768` 进程组后原地零改动复验通过，无需放宽判据或增加额外脚本改动。
- **在 `.dmg` 装订前预生成 `latest-mac.json` 或将证据晋级并入 Commit 1**：否决。装订会改写 `.dmg` 字节并破坏 `dmg_sha256`；证据晋级必须独立提交为 Commit 2 以保留构建源锚点。

## Consequences

- `Sage v0.3.4` 正式双公证产物与后续 `v0.3.4` 附注标签严格绑定构建源 Commit 1 `1cf9eb784b837ffd1b3e6060cd5fbf3b2ef756e7`，Commit 2 独立承载 17 份晋级证据与发布治理文档。
- 全部冻结文件（`contracts-pin.json`、`assets/sage/manifest.json`、两份 `docs/specs/2026-11-26-billing-accounts-*.json`、`apps/sage-shell/DESIGN.md`、`docs/evidence/dev-00/*`、`baseline/2.7/**`、`stitch-27-baseline-index.json`）保持零字节改动；`apps/sage-shell/src/**` 保持零改动。
- 临界行数与包体保持守恒：`desktop-bundle.js = 3,360,397 B`（`<= 3,365,000 B`）、`page.tsx = 734L`（`< 800`）、`src/main/index.ts = 1432L`（`<= 1460`）、`client-readout-parsers.ts = 613L`、`extensions-page.tsx = 310L`（`<= 395`）、`desktop-composer.tsx = 548L`、`store-run-contract.ts = 774L`（`< 800`）。
- 证据边界保持诚实：
  - `root-ownership-matrix` 如实记录 `artifactValid=true` 与 `summary={verified:6, partial:16, gap:0}`，源码固定 16 项 `partial`，不宣称 `releaseVerified=true`。
  - `drill5` 早期队列 FIFO 如实标注 `earlyQueueFifoDirectObservability=unobservable`（主进程无持久化已接纳深链日志，仅可观测顺序 UI 通知）；summary JSON 通过 `ledgerRowFound=true`、`errorCode="deeplink-parameter-rejected"`、`reason="path-traversal-or-unknown-target"` 记录拒止账本行（未直接出现字面量 `store.deeplink.rejected`）。
  - `drill6b` 明确为组件级当前编译代码 `0.3.2 -> 0.3.4` 环回 `302` 流式演练（`scope="component-unit-current-code-not-old-0.3.0-binary"`），且 `installActionInvoked=false`。
  - `accept-dmg.mjs` `firstLaunch.cleanup.after` 观测到 1 条已退出 `<defunct>` 僵尸行（`pid=14799, state=Z`），`firstProcessGroupEmpty=true` 及全部 7 项 `cleanup` 布尔值均为 `true`。
  - Commit 2 后的最终 5 项严检（含 `CI=1 pnpm run gate:strict` 与 `audit_r2_closure_verifier.py`）在本记录提交后实跑，不在此预填未跑结果。

## Verification

1. **前置 7 屏真后端 E2E 与 Commit 1（`1cf9eb784b837ffd1b3e6060cd5fbf3b2ef756e7`）校验**：
   - `node scripts/acceptance/u3-seven-screens-live-backend-e2e.mjs`（`80584a45d × 950084c6`）：exit `0`，`7 / 7 REAL-BACKEND-WIRED PASS`：
     - `A13b`：`offsets=[0,50]`、`renewalSetup=not_offered`、`refunds=1`、`releases=1`、`refundedCredits=15`。
     - `DS2-A10d`：`appealFileId=5238fb67-50f2-4e6f-ac85-8c39f880eda5`、`materials=200`、`invalidPdf=422`、`emptyMat=422`。
     - `DS3-A07f`：`retry=201`、`quote=Q4JEC7`、`reusedFile=27d03850-f25a-403b-9356-74dcb4f21d88`、`failedCancelCheck=409`。
     - `DS3-A08f`：`unitPrice=15`、`charged=15`、`maxCredits=30`、`states=reviewed+failed`、`csv=200`、`deliverable=200`。
     - `DS3-A10c`：`approved=AU3APPR01(+15)`、`rejected=AU3REJT01(0)`、`event=sage:open-usage-ledger`。
     - `DS3-A05d`：`expired=QQCVSB(409)`、`requoted=QG8VM7`、`retainedFile=82366bb2-d97e-43db-9ab5-b175bab7bc22`。
     - `DS3-A05e`：`blocked=409`、`topup=+250`、`available=339`、`startedRun=RTDGTV6JV4`。
     - `:55433`：`NO_LISTENER`；`Sage` 与 `../Sage-2.0` 工作树干净。
   - `packaging-sage/product.json` SHA-256：`fe026b4b4c578093ffb8d7dfc3e959981420a7be2b6dbc9e4dd4098742e55042`。
   - `apps/sage-shell/lib/main/desktop-bundle.js`：`3,360,397` B（`<= 3,365,000` B），SHA-256 `f32604a40f06a1d06f5e9538cb2b2dd2fa57a036a9ffb2a7b0ea24aade44ac05`。
   - Commit 1 预检：`verify-pin` exit `0`（`44/44 files`）；`typecheck` exit `0`；`test:gate` exit `0`（`613` tests：`611 pass`、`0 fail`、`2 skipped`）。
2. **输入构建、签名与 Apple 双公证装订（Keychain Profile `sage-notary`）**：
   - `input-build-stamp.json`：`headCommit=1cf9eb784b837ffd1b3e6060cd5fbf3b2ef756e7`、`desktopBundleSha256=f32604a40f06a1d06f5e9538cb2b2dd2fa57a036a9ffb2a7b0ea24aade44ac05`。
   - Runtime：`files=2162`、`graphFiles=485`、`dependencyPackages=37`、`directPackages=4`、`symlinks=79`。
   - Profile：`generation=sage-0-3-4-build-1-arm64`、`manifestSha256=6cecd36e1ef3c1847af961d181de05fd6e16e9f307477df2afcf5c72149bfb0e`、`files=32143`、`symlinks=0`。
   - `sage-build.json`：`version=0.3.4`、`build=1`、`architecture=arm64`、`distribution=release`、`trialBuild=false`、`source.commit=1cf9eb784b837ffd1b3e6060cd5fbf3b2ef756e7`、`source.relevantTrackedWorktreeClean=true`、`signing.notarized=true`。
   - 签名证书：`Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`，SHA-256 `9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`，SHA-1 `b88044e081c44b44605ccfd45a136950d785d4c8`。
   - `Sage.app`：Submission ID `adb7ddf5-489f-44e5-ab40-25638da3416e`，`status=Accepted`，`stapledAt=2026-12-26T04:29:45.068Z`，`targetSha256=appTreeSha256=4333f147c69422293da66f386e7d22b8fcfa91151666e24dcbcadbed0bab0eef`；`xcrun stapler validate` exit `0`；`spctl -a -vv -t exec` 返回 `accepted / source=Notarized Developer ID`。
   - `Sage-0.3.4-arm64.dmg`：Submission ID `06fc5d91-ed75-411e-a12f-8c890fb4bce9`，`status=Accepted`，`stapledAt=2026-12-26T04:42:49.721Z`，`targetSha256=57caa54aad7efafc55aaac9dc5f41788404833e3a974f254813f72056e4cc48c`，`volume.treeSha256=bb3384ba2fd905ab797d75d3a7cfda65a83336c8edbe725f825bfa4d38ad1683`；`xcrun stapler validate` exit `0`。
3. **正式产物精确字节数、SHA-256 与 Schema 校验（DMG 装订后生成）**：
   - `Sage-0.3.4-arm64.dmg`：`454,188,063` bytes（`dmg_size_mb=433.1474905014038`），SHA-256 `57caa54aad7efafc55aaac9dc5f41788404833e3a974f254813f72056e4cc48c`。
   - `Sage-0.3.4-mac.zip`：`324,722,068` bytes，SHA-256 `a57267ffb4512fec7216571118ad0fde7c1267f4f23ba9af01df15b8b9aace63`。
   - `latest-mac.json`：`883` bytes，SHA-256 `705ef1bee33c83f1540ba28f5782a79d184e2cee029879191689f188e5544454`（`pub_date=2026-12-26T04:43:53.750Z`、`url=https://sagegogo.com/releases/Sage-0.3.4-mac.zip`、`dmg_url=https://sagegogo.com/releases/Sage-0.3.4-arm64.dmg`）；`Draft202012Validator` + `FormatChecker` 校验 `sage-desktop-update-feed-v1.schema.json` 返回 `0` errors。
4. **五大公证真包终验（全部 exit `0`）**：
   - **Drill 1（`accept-dmg.mjs` + 独立 `desktop-live-check --phase baseline`）**：`accept-dmg.mjs` `passed=true`、`expectedSourceCommit=sourceCommit=1cf9eb784b837ffd1b3e6060cd5fbf3b2ef756e7`、`firstLaunch / restart / knowledge / gatekeeper` 全通过（`exceptions=0`、`consoleErrors=0`、`restart.preferencesEqual=true`、`savedAtEqual=true`、`knowledge` `200`、`launchedVia=open`、`sigkillSent=false`），7 项 `cleanup` 全 `true`；独立 `baseline` `passed=true`、`exceptions=[]`、`consoleErrors=[]`、`S001` 落款 `Sage v0.3.4 · 数据只保存在这台电脑上，不会上传。`、`version=0.3.4`。
   - **Drill 2（25s 真系统钥匙串探针 + `root-ownership-matrix`，无 `--use-mock-keychain`）**：`drill1-keychain` `status=passed`、`mockKeychain=false`、`keychainInteraction=not-observed`、`bootReadyMs=19434`、`ownerSealRoundTrip=passed`（`0600`，`68` 字符密文，`secondBoot.elapsedMs=2223`）、`credentialProbe.status=passed`（`0600`，`68` 字符密文，`vaultUnchangedAcrossRestart=true`）；`drill1-root-matrix` `status=completed`、`exitCode=0`、`mockKeychain=false`、`artifactValid=true`、`codesignStrictVerified=true`、`staplerValidated=true`、`sourceCommitMatches=true`、`worktreeClean=true`、`spctl="accepted / Notarized Developer ID"`、`summary={verified:6, partial:16, gap:0}`、`allCriteriaVerified=false`、`releaseVerified=false`、`passed=false`。
   - **Drill 3（`sage://` 冷热深链与负路径拒止）**：`drill5` `status=passed`、`plist.valid=true`（`schemes=["sage"]`、`name="com.lute.sage.url"`）、`coldStart` 到达 `AP-20261224-COLD01`、`warmSecond` 到达 `AP-20261224-COLD02`、`sequentialObservedCodes=["AP-20261224-COLD01","AP-20261224-COLD02"]`、`sameProcessRemained=true`、`earlyQueueFifoDirectObservability=unobservable`；负例 `sage://workflows/legacy-slug` 命中 `ledgerRowFound=true`、`reason="path-traversal-or-unknown-target"`、`errorCode="deeplink-parameter-rejected"`、`invalidCodeAcceptedByUi=false`、`businessEffects.filesUnchanged=true`、`protocolHandler.changed=false`、7 项 `cleanup` 全 `true`。
   - **Drill 4（`0.3.2 -> 0.3.4` 320MB+ 流式 SHA-256 + 302 重定向 + SSR）**：`drill6b` `status=passed`、`scope="component-unit-current-code-not-old-0.3.0-binary"`、`manifestRedirectHits=1`、`manifestHits=1`、`zipHits=1`、`bytesZipServed=324,722,068`、`stagedMode="0600"`、`shaMatchesZip=true`、`bytesMatchZip=true`、`lastEvent="archive-integrity-verified"`、`statusState="downloaded"`、`availableVersion="0.3.4"`、`pillText="更新已就绪 v0.3.4"`、`installActionInvoked=false`、`nonLoopbackRequests=0`；SSR 校验 `ToplineUpdaterPill`、`Zone0ToplineControls` 与 `home-updater-float` 在 `downloaded` 态渲染 `更新已就绪 v0.3.4`，在 `idle` 态渲染 `0` 节点。
   - **Drill 5（`agent-desktop 1.4.1` 公证 DMG 提取成品巡检）**：只读挂载 `Sage-0.3.4-arm64.dmg` -> `ditto` 拷出 `Sage.app` -> 即时卸载 DMG -> `codesign --verify --deep --strict` 与 `xcrun stapler validate` 均 exit `0`；清理孤儿 `PID 88768` 后零重试通过 `48/48 PASS`（`Matrix-A=26/26`、`Matrix-B=5/5`、`Matrix-C=17/17`、`failed=0`、`zeroFail=true`、`orphanProcessClean=true`、`electronPid=22464`、`lockedWindowId=w-90775`）。
5. **证据晋级、离线众测包与交接目录**：
   - `promote-evidence.mjs --replace` exit `0`：17 份证据写入 `docs/notes/implemented/packaging/evidence/57caa54aad7efafc55aaac9dc5f41788404833e3a974f254813f72056e4cc48c-6947f0153ee95e7d/`；`current-release-manifest.json` 指向 `version="0.3.4"`、`source.commit="1cf9eb784b837ffd1b3e6060cd5fbf3b2ef756e7"`、`artifact.name="Sage-0.3.4-arm64.dmg"`、`artifact.bytes=454188063`。
   - `sanbao-v2-crowdtest-0.3.4.tar.gz`：`3,880,395` bytes，SHA-256 `d182b8e6880d830e5e5ea2835f07a3966e476cbd8e90b213e23284878d0ac0a3`（`lockOffline=true`、`withBaselines=false`、`baselinePngCount=0`、`bundleBytes=3,568,887`、`htmlBytes=49,719`、`fontCount=7`、`themedAvatarCount=265`、`fallbackAvatarCount=53`、`tarEntries=444`、`regularFiles=327`；`.map` / `__stitch_v2_png` / `._*` / `/Users/` 均为 `0` 项；`index.html` 含 `sage-app-version="0.3.4"` 与 `noindex, nofollow`，外链 `https?://` 为 `0` 项）。
   - `/private/tmp/sage-ga-0.3.4-handoff/` 已归档 DMG、ZIP、`latest-mac.json` 与 `sanbao-v2-crowdtest-0.3.4.tar.gz`；`packaging-sage/staging`、`apps/sage-shell/dist/web-harness` 与 `/private/tmp/sage-v034-drills` 将于 Commit 2 前清理。
6. **Commit 2 后的最终 5 项严检**：待本记录与 Commit 2 提交后串行实跑（`verify-pin`、`SAGE_REQUIRE_CONTRACTS=1 test`、`test:gate`、`CI=1 gate:strict`、`audit_r2_closure_verifier.py`），以终端实跑退出码与输出为准。
