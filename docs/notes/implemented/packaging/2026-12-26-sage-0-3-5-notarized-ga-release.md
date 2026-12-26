---
title: Sage v0.3.5（ea0c3406a）正式双公证 GA 发布与五大公证真包终验记录
doc_type: note
module: packaging-sage
topic: sage-0-3-5-notarized-ga-release
status: stable
created: 2026-12-26
updated: 2026-12-26
owner: self
source: human+ai
---

# Sage v0.3.5（`ea0c3406a`）正式双公证 GA 发布与五大公证真包终验记录

- 日期：2026-12-26
- 构建源提交：`ea0c3406a15a8a5451b986eef413a703eca44771`（Commit 1，干净工作树构建锚点）
- 分支：`release/v0.3.5-ga`（基于 `3962d729aac5da18c40d8df0b4cf74d89f3f172a`）
- 版本标签：`v0.3.5`
- 关联决策：[ADR-0720](../../../adr/ADR-0720.md)、[ADR-0719](../../../adr/ADR-0719.md)、[ADR-0718](../../../adr/ADR-0718.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0538](../../../adr/ADR-0538.md)、[ADR-0015](../../../adr/ADR-0015.md)
- 产品配置：[product.json](../../../../packaging-sage/product.json)
- 证据清单：[current-release-manifest.json](evidence/current-release-manifest.json)
- 前序公证记录：[0.3.4 公证发布记录](2026-12-26-sage-0-3-4-notarized-ga-release.md)

## Problem

Wave L3-Desktop（[ADR-0720](../../../adr/ADR-0720.md)）需要在 `Sage v0.3.4`（[ADR-0719](../../../adr/ADR-0719.md)）基线上签发 `Sage v0.3.5` 正式双公证 GA，闭合生产 7 项能力全量实弹演练暴露的三项 P0 缺陷，同时完成本机浏览器脚本零 Google Chrome 迁移与 Stitch `v0.3.5` 基线同步：

1. 修复三项实网 P0 缺陷：
   - **L2-DEFECT-01**：`StoreExecutionScopeWire.brand` 支持通配符 `'*'` 与精确品牌集合并保持 `wire_payload_sha256` / `frozen_plan_digest` 零漂移。
   - **L2-DEFECT-02**：Cloud OIDC 新机首次登录及冷启已水合非 BYOK/非试用会话幂等物化默认 `0600` 组织策略（`org:sage-cloud-personal`），符号链接/写失败严格 fail-closed 并回滚登出。
   - **L2-DEFECT-03**：OIDC 默认与打包 scopes 补齐 `email phone`，`/api/desktop/account` 精确附带 `X-Sage-Oidc-Id-Token`，新增官网首次账号激活引导（`account-activate`）及窗口焦点自动刷新状态；同步抽离渲染层传输拒止与商业客户端 HTTP 拒止分类公共函数以守住 `desktop-bundle.js <= 3,364,000 B`。
2. 消除 `scripts/` 与 `apps/sage-shell/` 下全部 10 处硬编码 `Google Chrome.app` 调用，统一经 `scripts/lib/browser-executable.mjs`（默认解析 macOS Ego Lite，CI 回退 Playwright Chromium）并修复 `LICENSE` 拼写。
3. 同步线上 Stitch SageOS `v0.3.5` 7 个客户端版本节点至 `assets/stitch-design-system/baseline/2.7/`、`stitch-27-baseline-index.json` 与渲染证据，并收紧 `stitch-baseline-integrity.mjs` 陈旧版本守卫。
4. 在干净 Commit 1 上完成 `Developer ID Application (KUCMBTLGS8)` 签名、Apple 双公证装订、装订后双制品 `latest-mac.json`（Draft 2020-12 Schema `0 errors`）、五大公证二进制串行终验、17 份证据晋级与 `--lock-offline` 离线众测包归档，随后独立提交 Commit 2 并实跑最终严格门禁。

## Decision

1. **Commit 1（`ea0c3406a15a8a5451b986eef413a703eca44771`：L2 P0 缺陷修复、Ego Lite 迁移与 Stitch `v0.3.5` 同步）**：
   - 修复 L2-DEFECT-01（`desktop-store-access-plan-validation.ts`）、L2-DEFECT-02（`organization-policy-reconcile.ts`、`boot-host-hydration.ts`、`app-service-options.ts`、`app-service.ts`、`index.ts`）与 L2-DEFECT-03（`oidc-config.ts`、`env-registry.ts`、`write-oidc-config.mjs`、`desktop-protocol.ts`、`cloud-commerce-client.ts`、`cloud-commerce-session-service.ts`、`cloud-commerce-contracts.ts`、`cloud-account-section.tsx`、`desktop-shell-overlays.tsx`、`billing-account-modals.tsx`），抽离 `session/transport-refusals.ts` 与 `classifyDesktopHttpRefusalCode`，补充 `test/wave-l3-defect01-02.spec.ts` 与 `test/wave-l3-defect03.spec.tsx`。
   - 新增 `scripts/lib/browser-executable.mjs`（`resolveSageBrowserExecutable` 与 `waitForBrowserPageTargetWsUrl`），替换 `stitch-pilot.mjs`、`stitch-baseline-render.mjs` 及 8 份 CDP 测试中的硬编码浏览器路径；`.github/workflows/gate.yml` 的 `quick` 与 `full` job 增补 Playwright Chromium 安装；修复 `LICENSE` 第 3 行拼写；唯一版本真源 `packaging-sage/product.json` 升至 `0.3.5`（SHA-256 `3965d2f16b8f076086c7639bdc80e10259d6ac73f139407915e9ebf26986df4f`）。
   - 同步 7 个变动的 Stitch `v0.3.5` 客户端节点并用 Ego Lite 重渲染证据；更新 `stitch-baseline-integrity.mjs` 全局拦截 `0.3.2`/`0.3.3` 并仅豁免 `node_5737321475447876505`（25 升级菜单）中的 `0.3.4`。
   - 守住全部红线：`desktop-bundle.js = 3,362,417 B`（`<= 3,364,000 B`）、`src/main/index.ts = 1,431 L`（`<= 1,432`）、`rg "Google Chrome\.app" scripts/ apps/sage-shell/` 命中 `0`、全部冻结文件零字节改动；`verify-pin` `44/44`、`typecheck`、`stitch-baseline-render` `165/165`、`SAGE_REQUIRE_CONTRACTS=1 test`（`692/692` 文件、`6407 passed | 1 skipped`）、`test:gate`（`611 pass, 0 fail, 2 skipped`）与 `test:packaging-sage`（`19/24` 纯契约套件）全绿后提交 Commit 1。
2. **Developer ID 签名、Apple 双公证装订与装订后双制品 `latest-mac.json`**：
   - 在干净 Commit 1 `ea0c3406a15a8a5451b986eef413a703eca44771`（`relevantTrackedWorktreeClean=true`）注入 9 项公开生产变量（`SAGE_OIDC_SCOPES` 含 `email phone`），依次执行 `produce-inputs.sh --replace`、`validate-inputs.mjs`、`assemble.sh --replace`（验证 `Contents/Resources/oidc-config.json` 与 `sage-build.json`）及 `sign.sh --execute --identity-sha256`（`KUCMBTLGS8`）。
   - 完成 `notarize.sh --app` -> `dmg.sh --execute --replace` -> `notarize.sh --dmg`，两段均获 Apple `Accepted` 并通过 `xcrun stapler validate`；`Sage.app` `spctl -a -vv -t exec` 返回 `accepted / source=Notarized Developer ID`。
   - 在 `.dmg` 装订定格字节后执行 `release-update-feed.sh --execute --replace`，生成 `Sage-0.3.5-mac.zip` 与双制品 `latest-mac.json`，通过 `sage-desktop-update-feed-v1.schema.json`（`Draft202012Validator` + `FormatChecker`）`0 errors` 校验。
3. **五大公证真包终验、17 份证据晋级、离线众测包与独立 Commit 2 收口**：
   - 严格串行跑通全部 5 项公证二进制终验（零 Google Chrome 使用，均 exit `0`）。期间发现并经批准在 Commit 2 中落地 2 处非打包测试脚手架修复（不影响已公证 Commit 1 `Sage.app` 任何字节）：
     - `apps/sage-shell/test/support/desktop-live-check.mjs`：在读取 `systemDark` 前清除此前 `S001` 截图残留的 CDP `Emulation.setEmulatedMedia`，修复宿主处于 macOS 深色模式时 `systemDark` 误读为 `false` 的测试假红。
     - `scripts/acceptance/agent-desktop-full-ui-ux-audit.mjs`：当宿主机无关第三方后台进程触发全局 `list-windows` 超时时，在 `lockWindowForPid` 回退按 `--app Sage`/`--app Electron` 扫描并在 `focus-window` / `resize-window` / `press` / `screenshot` 携带已锁窗口的 `--app`，同时严格保留 `Number(w.pid) === Number(targetPid)` PID 绑定。
   - 执行 `promote-evidence.mjs --replace` 晋级 17 份真实验收证据至 `docs/notes/implemented/packaging/evidence/current-release-manifest.json`（`version: "0.3.5"`，`source.commit: "ea0c3406a15a8a5451b986eef413a703eca44771"`）。
   - 构建 `--lock-offline` 离线众测包 `sanbao-v2-crowdtest-0.3.5.tar.gz`，连同 DMG、ZIP、`latest-mac.json` 与 14 行 `ga-handoff-manifest.json` 归档至 `/private/tmp/sage-ga-0.3.5-handoff/`；清理 `packaging-sage/staging`、`apps/sage-shell/dist/web-harness` 与 `/private/tmp/sage-l3-stitch-v035`。
   - 新增 [ADR-0720](../../../adr/ADR-0720.md) 与本记录，刷新 `docs/adr/README.md`、`docs/adr/decisions.json` 与 `README.md`，独立提交为 Commit 2（不改写 Commit 1）。

## Alternatives considered

- **为了躲避测试脚手架在深色模式或第三方无响应窗口下的假红而修改系统外观、强杀用户浏览器或重签 Commit 1**：否决。`apps/sage-shell/test/support/desktop-live-check.mjs` 与 `scripts/acceptance/agent-desktop-full-ui-ux-audit.mjs` 均不打入 `Sage.app`，且问题根因确认为测试脚手架自身缺陷；在 Commit 2 最小化修复并如实记录，既保持公证构建锚点 `ea0c3406a15a8a5451b986eef413a703eca44771` 零漂移，又彻底根治同类宿主环境误报。
- **保留硬编码 `Google Chrome.app` 仅在环境变量覆盖**：否决。仓库内脚本与测试零硬编码 `Google Chrome.app` 是本波硬红线，统一走 `scripts/lib/browser-executable.mjs` 并由 `rg` 零命中验证。
- **在 `.dmg` 装订前生成 `latest-mac.json` 或将证据晋级并入 Commit 1**：否决。装订会改变 `.dmg` 最终字节；独立 Commit 2 保证构建源 Commit 1 干净可复验。

## Consequences

- `Sage v0.3.5` 正式双公证产物与 `v0.3.5` 标签严格绑定构建源 Commit 1 `ea0c3406a15a8a5451b986eef413a703eca44771`，Commit 2 独立承载 17 份晋级证据、2 处非打包验收脚本修复与发布治理文档。
- 全部冻结文件（`contracts-pin.json`、`assets/sage/manifest.json`、两份 `docs/specs/2026-11-26-billing-accounts-*.json`、`apps/sage-shell/DESIGN.md`、`docs/evidence/dev-00/*`）保持零字节改动；`desktop-bundle.js = 3,362,417 B`（`<= 3,364,000 B`）、`src/main/index.ts = 1,431 L`（`<= 1,432`）。
- 证据边界保持诚实：
  - `root-ownership-matrix` 如实记录 `mockKeychain=false`、`artifactValid=true` 与 `summary={verified:6, partial:16, gap:0}`，不宣称 `releaseVerified=true`。
  - Drill 3 早期队列 FIFO 诚实标注 `earlyQueueFifoDirectObservability="unobservable"`；负例 `sage://workflows/legacy-slug` 在 SQLite 账本实测写入 `tool_or_action="store.deeplink.rejected"` 与 `payload_json={"code":"deeplink-parameter-rejected","reason":"path-traversal-or-unknown-target","source":"second-instance"}`。
  - Drill 4 明确为组件级当前编译代码 `0.3.4 -> 0.3.5` 环回 `302` 流式 SHA-256 演练（`scope="component-unit-current-code-not-old-0.3.4-binary"`），且 `installActionInvoked=false`。
  - Commit 2 后的最终严格门禁（`CI=1 pnpm run gate:strict` 与 `audit_r2_closure_verifier.py`）在本记录提交后实跑，不在此预填未跑结果。

## Verification

1. **Commit 1（`ea0c3406a15a8a5451b986eef413a703eca44771`）构建与测试红线**：
   - `packaging-sage/product.json` SHA-256：`3965d2f16b8f076086c7639bdc80e10259d6ac73f139407915e9ebf26986df4f`。
   - `apps/sage-shell/lib/main/desktop-bundle.js`：`3,362,417` bytes（`<= 3,364,000` bytes），SHA-256 `4cea04fe770122d1988de999ae726d89284d685560179b02428ff3b608fe52cb`。
   - `apps/sage-shell/src/main/index.ts`：`1,431` 行（`<= 1,432`）；`rg "Google Chrome\.app" scripts/ apps/sage-shell/`：`0` 命中（exit `1`）；冻结文件 diff：`0` bytes。
   - `verify-pin.mjs`：exit `0`（`44/44 files`，`c2233e45`）；`pnpm --dir apps/sage-shell typecheck`：exit `0`。
   - `stitch-baseline-render.mjs`（Ego Lite）：exit `0`（`expected=165, rendered=165, reused=158, failed=0`）。
   - `SAGE_REQUIRE_CONTRACTS=1 pnpm --dir apps/sage-shell test`：exit `0`（`692/692` files，`6407 passed | 1 skipped / 6408`）。
   - `pnpm run test:gate`：exit `0`（`613` tests：`611 pass, 0 fail, 2 skipped`）；`pnpm run test:packaging-sage`：exit `0`（`19/24` pure contract suite PASS）。
2. **输入构建、签名与 Apple 双公证装订（Keychain Profile `sage-notary`）**：
   - `input-build-stamp.json`：`headCommit=ea0c3406a15a8a5451b986eef413a703eca44771`、`desktopBundleSha256=4cea04fe770122d1988de999ae726d89284d685560179b02428ff3b608fe52cb`。
   - `oidc-config.json`：`SAGE_OIDC_SCOPES="openid profile email phone offline_access urn:logto:scope:organizations desktop.commerce.read desktop.store"`。
   - Runtime：`files=2162`、`graphFiles=485`、`dependencyPackages=37`、`directPackages=4`、`symlinks=79`；Profile：`generation=sage-0-3-5-build-1-arm64`、`manifestSha256=059b1bdecf21c586520ed2a6e1c2dc80d78a29ab0985c0aaabd20118be29cda7`、`files=32143`、`symlinks=0`。
   - `sage-build.json`：`version=0.3.5`、`build=1`、`architecture=arm64`、`distribution=release`、`trialBuild=false`、`source.commit=ea0c3406a15a8a5451b986eef413a703eca44771`、`source.relevantTrackedWorktreeClean=true`、`signing.notarized=true`。
   - 签名证书：`Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`，SHA-256 `9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`，SHA-1 `b88044e081c44b44605ccfd45a136950d785d4c8`。
   - `Sage.app`：Submission ID `4f1f1791-2480-425f-a861-b69b18908ffd`，`status=Accepted`，`stapledAt=2026-12-26T14:56:04.972Z`，`targetSha256=appTreeSha256=1fe889443719d8723e116e3e7b74d60ddfb45f391c91af1084086505d5da003e`；`xcrun stapler validate` exit `0`；`spctl -a -vv -t exec` 返回 `accepted / source=Notarized Developer ID`。
   - `Sage-0.3.5-arm64.dmg`：Submission ID `f2925888-4e7c-4e94-90e2-f4a1239e12bc`，`status=Accepted`，`stapledAt=2026-12-26T15:16:25.718Z`，`targetSha256=fdbebb751ee30e7e9e01cea9273a5f70051f5d56643c653f9e71113f9efa836f`，`volume.treeSha256=278971d379b90e0a1fc8e280792199a8ea2212353c5124b6c5df4f25fac30fdf`；`xcrun stapler validate` exit `0`。
3. **正式产物精确字节数、SHA-256 与 Schema 校验（DMG 装订后生成）**：
   - `Sage-0.3.5-arm64.dmg`：`456,747,447` bytes（`dmg_size_mb=435.5883092880249`），SHA-256 `fdbebb751ee30e7e9e01cea9273a5f70051f5d56643c653f9e71113f9efa836f`。
   - `Sage-0.3.5-mac.zip`：`324,724,366` bytes，SHA-256 `1699798201aacb3eedd269041e097bb49a442b780f5edc730167122501bd8eb1`。
   - `latest-mac.json`：`829` bytes，SHA-256 `49f149266d1234044d58d9108ee3070a0735dafb8803421a01dfb20895d8a4d3`（`pub_date=2026-12-26T15:17:27.451Z`、`url=https://sagegogo.com/releases/Sage-0.3.5-mac.zip`、`dmg_url=https://sagegogo.com/releases/Sage-0.3.5-arm64.dmg`）；`Draft202012Validator` + `FormatChecker` 校验 `sage-desktop-update-feed-v1.schema.json` 返回 `0` errors。
4. **五大公证真包终验（严格串行、零 Google Chrome、全部 exit `0`）**：
   - **Drill 1（`accept-dmg.mjs` + 独立 `desktop-live-check --phase baseline`）**：`accept-dmg.mjs` `passed=true`、`expectedSourceCommit=sourceCommit=ea0c3406a15a8a5451b986eef413a703eca44771`、`gatekeeper.launchedVia="open"`、`sigkillSent=false`、`processesGone=true`、`cdpPortClosed=true`、7 项 `cleanup` 全 `true`；独立 `baseline` `passed=true`、`S001` 落款 `Sage v0.3.5 · 数据只保存在这台电脑上，不会上传。`、`version="0.3.5"`、`exceptions=[]`、`consoleErrors=[]`。
   - **Drill 2（`root-ownership-matrix.mjs`，无 `--use-mock-keychain`）**：exit `0`、`mockKeychain=false`、`keychainMode="system"`、`artifactValid=true`、`codesignStrictVerified=true`、`staplerValidated=true`、`sourceCommitMatches=true`、`worktreeClean=true`、`spctl="accepted / Notarized Developer ID"`、`summary={verified:6, partial:16, gap:0}`、`allCriteriaVerified=false`、`releaseVerified=false`、`passed=false`。
   - **Drill 3（`sage://` 冷热深链与负路径拒止）**：exit `0`、`CFBundleURLTypes` 校验通过（`CFBundleTypeRole="Viewer"`、`CFBundleURLName="com.lute.sage.url"`、`CFBundleURLSchemes=["sage"]`）、`sequentialObservedCodes=["AP-20261224-COLD01","AP-20261224-COLD02"]`、`sameProcessRemained=true`、`earlyQueueFifoDirectObservability="unobservable"`；负例 `sage://workflows/legacy-slug` 命中 `invalidCodeAcceptedByUi=false`、`filesUnchanged=true`、`ledgerRowFound=true`（`tool_or_action="store.deeplink.rejected"`、`payload_json={"code":"deeplink-parameter-rejected","reason":"path-traversal-or-unknown-target","source":"second-instance"}`）、`processGroupGone=true`、`protocolHandlerUnchanged=true`。
   - **Drill 4（`0.3.4 -> 0.3.5` 环回 `302` + `324,724,366 B` 流式 SHA-256 + SSR）**：exit `0`、`scope="component-unit-current-code-not-old-0.3.4-binary"`、`manifestRedirectHits=1`、`manifestHits=1`、`zipHits=1`、`bytesZipServed=324,724,366`、`stagedMode="0600"`、`shaMatchesZip=true`、`bytesMatchZip=true`、`lastEvent="archive-integrity-verified"`、`statusState="downloaded"`、`availableVersion="0.3.5"`、`installActionInvoked=false`、`nonLoopbackRequests=0`；SSR 校验 `ToplineUpdaterPill` 与 `Zone0ToplineControls` 在 `downloaded` 态渲染 `更新已就绪 v0.3.5`，在 `idle` 态渲染 `0` 胶囊节点。
   - **Drill 5（`agent-desktop 1.4.1` 公证 DMG 提取成品巡检）**：只读挂载 `Sage-0.3.5-arm64.dmg` -> `ditto` 拷出 `Sage.app` -> 即时卸载 DMG -> `codesign --verify --deep --strict` 与 `xcrun stapler validate` 均 exit `0`；执行 `agent-desktop-full-ui-ux-audit.mjs` 通过 `48/48 PASS`（`Matrix-A=26/26`、`Matrix-B=5/5`、`Matrix-C=17/17`、`failed=0`、`zeroFail=true`、`orphanProcessClean=true`、`electronPid=57672`、`lockedWindowId=w-97562`）。
5. **证据晋级、离线众测包与交接目录**：
   - `promote-evidence.mjs --replace` exit `0`：17 份证据写入 `docs/notes/implemented/packaging/evidence/fdbebb751ee30e7e9e01cea9273a5f70051f5d56643c653f9e71113f9efa836f-34c8562697253063/`；`current-release-manifest.json` 指向 `version="0.3.5"`、`source.commit="ea0c3406a15a8a5451b986eef413a703eca44771"`、`artifact.name="Sage-0.3.5-arm64.dmg"`、`artifact.bytes=456747447`。
   - `sanbao-v2-crowdtest-0.3.5.tar.gz`：`3,880,773` bytes，SHA-256 `6eb18280801ae212e322c50d3da5393250e56d9a294b90078eafcd48046a54e1`（`lockOffline=true`、`withBaselines=false`、`baselinePngCount=0`、`bundleBytes=3,570,904`、`htmlBytes=49,719`、`fontCount=7`、`themedAvatarCount=265`、`fallbackAvatarCount=53`、`tarEntries=444`、`regularFiles=327`；`.map` / `__stitch_v2_png` / `._*` / 本机用户绝对路径均为 `0` 项；`index.html` 含 `sage-app-version="0.3.5"` 与 `noindex, nofollow`，外链 `https?://` 为 `0` 项）。
   - `/private/tmp/sage-ga-0.3.5-handoff/` 已归档 DMG、ZIP、`latest-mac.json`、`sanbao-v2-crowdtest-0.3.5.tar.gz` 及 14 行 `ga-handoff-manifest.json`。
6. **Commit 2 后的最终严格门禁**：待本记录与 Commit 2 提交后实跑（`CI=1 pnpm run gate:strict` 与 `audit_r2_closure_verifier.py`），以终端真实退出码与输出为准。
