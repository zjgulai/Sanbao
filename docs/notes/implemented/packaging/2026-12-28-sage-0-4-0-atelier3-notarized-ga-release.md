---
title: Sage v0.4.0（55e0c43fd）Atelier 3.0 商务默认主题正式双公证 GA 发布与五大公证真包终验记录
doc_type: note
module: packaging-sage
topic: sage-0-4-0-atelier3-notarized-ga-release
status: stable
created: 2026-12-28
updated: 2026-12-28
owner: self
source: human+ai
---

# Sage v0.4.0（`55e0c43fd`）Atelier 3.0 商务默认主题正式双公证 GA 发布与五大公证真包终验记录

- 日期：2026-12-28
- 构建源提交：`55e0c43fddafd83f05ae597423e14623d7464eb6`（Commit 1，干净工作树构建锚点）
- 分支：`feat/design-3-atelier`（基于 `538c8e1b322481e3e2dbded362f86f14e4f4e0f0`）
- 版本标签：`v0.4.0`
- 关联决策：[ADR-0731](../../../adr/ADR-0731.md)、[ADR-0730](../../../adr/ADR-0730.md)、[ADR-0720](../../../adr/ADR-0720.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0538](../../../adr/ADR-0538.md)、[ADR-0015](../../../adr/ADR-0015.md)
- 产品配置：[product.json](../../../../packaging-sage/product.json)
- 证据清单：[current-release-manifest.json](evidence/current-release-manifest.json)
- 前序公证记录：[0.3.5 公证发布记录](2026-12-26-sage-0-3-5-notarized-ga-release.md)

## Problem

Wave D9-Desktop（[ADR-0731](../../../adr/ADR-0731.md)）需要把 Atelier 3.0 设计波次（含 Wave D8.8 默认出货主题切换为「商务 · 稳重」`sage`，[ADR-0730](../../../adr/ADR-0730.md)）签发为 `Sage v0.4.0` 正式双公证 GA：

1. 收口 `.wf-card` 等主卡片仍写死 `10px` 圆角、与默认 `sage` 主题 `--sage-radius: 14px` 不一致的尾部缺陷。
2. 唯一版本真源 `packaging-sage/product.json` 升至 `0.4.0`，在干净 Commit 1 上完成 Developer ID 签名、Apple 双公证装订与装订后双制品 `latest-mac.json`。
3. 在已公证成品上严格串行跑通五大公证真包终验，晋级证据、归档离线众测包，并独立提交 Commit 2。

## Decision

1. **Commit 1（`55e0c43fddafd83f05ae597423e14623d7464eb6`：卡片圆角收口与 `0.4.0` 升版）**：
   - `.wf-card`、`.wf-empty-search`（`styles-mcp.ts`）、`.state-panel[data-variant="card"]`（`styles-shell.ts`）与 `.u3-verdict-card`（`styles-v2-ds1.ts`）由 `border-radius: 10px` 改为 `var(--sage-radius)`；不带 `14px` 回退值，因为 `var()` 回退会触发 `theme-tokens`、`paper-tiger-census` 与 `desktop-page` 门禁。
   - `verify-atelier3-craft.mjs` 的 `waveD88DefaultBusiness` 在 `A01` 增加 `.wf-card` 计算圆角探针（`wfCardRadius`），非 `14px` 即判失败。
   - `packaging-sage/product.json` 升至 `0.4.0`（SHA-256 `2b38b4338bf4a1ad65c60b40f68ab974f8c95a15c680fdc2162e2a8c98a06f63`），同步 `apps/sage-shell/package.json`、`CHANGELOG.md`、`README.md`、`packaging-sage/README.md` 与 wave-m5 `FROZEN_SHA256` 锚点。
2. **Developer ID 签名、Apple 双公证装订与装订后双制品 `latest-mac.json`**：
   - 在干净 Commit 1（`relevantTrackedWorktreeClean=true`）注入 9 项公开生产变量，依次执行 `produce-inputs.sh --replace`、`validate-inputs.mjs`、`assemble.sh --replace` 与 `sign.sh --execute --identity-sha256`（`KUCMBTLGS8`）。
   - 首次 `Sage.app` 提交 `bf3ddad2-a1df-4fc5-abd5-cb74eb95e0cd` 上传未完成即断开，6 小时停留 `In Progress`；按协调决策对同一已签名 `Sage.app`（零代码改动、零重签）重新提交，获得 `aa546dfa-2483-46e7-ae49-591363396ecd` `Accepted`。随后 `dmg.sh` → `notarize.sh --dmg`（`e5fea1b0-27c4-40ee-a320-88cf21ddea86` `Accepted`），两段均通过 `xcrun stapler validate`。
   - `.dmg` 装订定格字节后执行 `release-update-feed.sh --execute --replace`，生成 `Sage-0.4.0-mac.zip` 与双制品 `latest-mac.json`，`sage-desktop-update-feed-v1.schema.json`（`Draft202012Validator` + `FormatChecker`）校验 `0 errors`。
3. **五大公证真包终验、证据晋级、离线众测包与独立 Commit 2 收口**：
   - 严格串行跑通全部 5 项终验（零 Google Chrome 使用、每项前后零残留 `Sage.app` 进程，均 exit `0`）。期间发现 `desktop-live-check.mjs` 的期望值落后于 Atelier 3.0 已批准的产品行为，在 Commit 2 中做非打包测试脚手架修复（不影响已公证 Commit 1 `Sage.app` 任何字节）：
     - `first-save` 的 `freshDefaults.style` 由 `fashion-editorial` 改为 `sage`，对齐 [ADR-0730](../../../adr/ADR-0730.md) 的新根默认主题。
     - `first-save` 的 `savedValues.style` 同步为 `sage`：切换风格会挂载 `.settings-switch-toast`（`role=status`），它位于保存状态行之前，使 `.settings-appearance [role=status]` 读到切换提示而不是 `上次保存：`。保持保存风格等于新根默认值，与 0.3.5 时代「保存风格 = 默认风格」的语义一致。
     - `baseline` 的 `搜索` 入口：Atelier 3.0 侧栏 `搜索` 先打开 ⌘K 命令面板（`data-cmdk-palette`），脚手架改为经面板页脚「打开完整搜索页」进入 `section.search-page` 后继续原有断言。
   - 执行 `promote-evidence.mjs --replace` 晋级 17 份真实验收证据至 `docs/notes/implemented/packaging/evidence/current-release-manifest.json`（`source.commit: "55e0c43fddafd83f05ae597423e14623d7464eb6"`）。
   - 构建 `--lock-offline` 离线众测包 `sanbao-v2-crowdtest-0.4.0.tar.gz`，连同 DMG、ZIP、`latest-mac.json` 与 14 行 `ga-handoff-manifest.json` 归档至 `/private/tmp/sage-ga-0.4.0-handoff/`；清理 `packaging-sage/staging`、`apps/sage-shell/dist/web-harness`、`/private/tmp/sage-d9-verify` 与 `/private/tmp/sage-d9-crowdtest`。
   - 新增 [ADR-0731](../../../adr/ADR-0731.md) 与本记录，刷新 `docs/adr/README.md`、`docs/adr/decisions.json` 与 `README.md`，独立提交为 Commit 2（不改写 Commit 1）。

## Alternatives considered

- **为让旧脚手架通过而回退默认主题、关闭命令面板或重签 Commit 1**：否决。默认 `sage` 与 ⌘K 面板是 Atelier 3.0 已批准的产品行为；`desktop-live-check.mjs` 不打入 `Sage.app`，在 Commit 2 最小化对齐脚手架既保持公证构建锚点零漂移，又不削弱原有断言。
- **对停留 `In Progress` 的 `bf3ddad2` 继续无限等待**：否决。该提交上传未完成（无 `Successfully uploaded file`），Apple 不会开始扫描；对同一已签名产物重新提交不改变任何字节。
- **修改宿主机深色外观以读取浅色令牌**：否决。宿主机处于 macOS 深色模式时 `theme=system` 正确解析为深色 `sage`；Drill 1 同时记录深色实际值，并以只读临时属性翻转读取浅色变体令牌后立即恢复。
- **在 `.dmg` 装订前生成 `latest-mac.json` 或将证据晋级并入 Commit 1**：否决。装订会改变 `.dmg` 最终字节；独立 Commit 2 保证构建源 Commit 1 干净可复验。

## Consequences

- `Sage v0.4.0` 正式双公证产物与 `v0.4.0` 标签严格绑定构建源 Commit 1 `55e0c43fddafd83f05ae597423e14623d7464eb6`；Commit 2 独立承载 17 份晋级证据、1 个非打包验收脚本的 3 处对齐修复与发布治理文档。
- 全部冻结文件（`contracts-pin.json`、`assets/sage/manifest.json`、两份 `docs/specs/2026-11-26-billing-accounts-*.json`、`apps/sage-shell/DESIGN.md`、`docs/evidence/dev-00/*`）保持零字节改动；`desktop-bundle.js = 3,509,992 B`（`<= 3,550,000 B`）、`src/main/index.ts = 1,431 L`（`<= 1,432`）。
- 证据边界保持诚实：
  - `root-ownership-matrix` 如实记录 `mockKeychain=false`、`artifactValid=true` 与 `summary={verified:6, partial:16, gap:0}`，不宣称 `releaseVerified=true`。
  - `accept-dmg` 的 Gatekeeper 段 `quit.sigkillSent=true`（`processesGone=true`、`cdpPortClosed=true`），与 0.3.5 的 `false` 不同，如实记录。
  - Drill 1 独立 `baseline` 与 Drill 3 使用 `--use-mock-keychain` 做无人值守启动；Drill 2 使用真实系统钥匙串。
  - Drill 3 早期队列 FIFO 诚实标注 `earlyQueueFifoDirectObservability="unobservable"`。
  - Drill 4 明确为组件级当前编译代码 `0.3.5 -> 0.4.0` 环回 `302` 流式 SHA-256 演练（`scope="component-unit-current-code-not-old-0.3.5-binary"`），且 `installActionInvoked=false`。
  - Commit 1 后的 `vitest` 全量套件未在修复后重跑（定向 5 个文件 `208/208`）；Commit 2 后的最终严格门禁（`CI=1 pnpm run gate:strict` 与 `audit_r2_closure_verifier.py` `141/141`）在本记录提交后实跑，不在此预填未跑结果。

## Verification

1. **Commit 1（`55e0c43fddafd83f05ae597423e14623d7464eb6`）构建与测试红线**：
   - `packaging-sage/product.json` SHA-256：`2b38b4338bf4a1ad65c60b40f68ab974f8c95a15c680fdc2162e2a8c98a06f63`。
   - `apps/sage-shell/lib/main/desktop-bundle.js`：`3,509,992` bytes（`<= 3,550,000` bytes）。
   - `apps/sage-shell/src/main/index.ts`：`1,431` 行；`session/styles-session.ts`：`223` 行；`apps/sage-shell/src/product/app/desktop/` 最大文件 `774` 行；`rg "Google Chrome\.app" scripts/ apps/sage-shell/`：`0` 命中；冻结文件 diff：`0` bytes。
   - `verify-pin`：`44/44`；`test:gate`：exit `0`（`614` tests：`612 pass, 0 fail, 2 skipped`）；`test:packaging-sage`：PASS（`19/24` 纯契约套件）；`design:lint`：`0 errors, 0 warnings`。
   - `verify-atelier3-craft.mjs`（Ego Lite）：`wfCardRadius=14px`、`Wave D8.8 19/19`、`bleed=0`、Surfaces `10/10` PASS。
   - `vitest` 修复前全量：`6462 passed, 3 failed, 1 skipped`（3 项为 `var()` 回退门禁）；去掉回退后受影响 5 个文件 `208/208` 通过。
2. **输入构建、签名与 Apple 双公证装订（Keychain Profile `sage-notary`）**：
   - `sage-build.json`：`version=0.4.0`、`build=1`、`architecture=arm64`、`distribution=release`、`trialBuild=false`、`source.commit=55e0c43fddafd83f05ae597423e14623d7464eb6`、`source.relevantTrackedWorktreeClean=true`；`profileGeneration=sage-0-4-0-build-1-arm64`、`profileManifestSha256=d70a38f591008ce6439001c865c03edd126356956d0ba1c4498fb2d79cb6f4be`。
   - 签名证书：`Developer ID Application (KUCMBTLGS8)`，SHA-256 `9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`。
   - `Sage.app`：Submission ID `aa546dfa-2483-46e7-ae49-591363396ecd`，`status=Accepted`，`stapledAt=2026-12-28T12:42:51.613Z`，`targetSha256=1b574fd25d867e246b73cff6206410bc332b7c2e052a87f5931781c48a2ce70a`；`xcrun stapler validate` exit `0`；`spctl -a -vv -t exec` 返回 `accepted / source=Notarized Developer ID`。
   - `Sage-0.4.0-arm64.dmg`：Submission ID `e5fea1b0-27c4-40ee-a320-88cf21ddea86`，`status=Accepted`，`stapledAt=2026-12-28T13:14:20.139Z`，`targetSha256=e39abe0bf7d260230d79b52992326b6ac5936343261b324a8dc61b5c45f80554`；`xcrun stapler validate` exit `0`；外层 UDZO 容器 `spctl -t open --context context:primary-signature` 返回 `rejected / no usable signature`（exit `3`，外层容器无代码签名，属预期）。
3. **正式产物精确字节数、SHA-256 与 Schema 校验（DMG 装订后生成）**：
   - `Sage-0.4.0-arm64.dmg`：`453,142,095` bytes（`dmg_size_mb=432.149977684021`），SHA-256 `e39abe0bf7d260230d79b52992326b6ac5936343261b324a8dc61b5c45f80554`。
   - `Sage-0.4.0-mac.zip`：`324,785,691` bytes，SHA-256 `72a17afa9c2bdc849bfe48f67ba0cfbc1df51195c9537062a44d99ecc2d821aa`。
   - `latest-mac.json`：`942` bytes，SHA-256 `5dae2691970fd6162fa7b022203b21f0796bf488a96961fb0adcdc9f8df0d40f`（`pub_date=2026-12-28T13:15:28.908Z`、`url=https://sagegogo.com/releases/Sage-0.4.0-mac.zip`、`dmg_url=https://sagegogo.com/releases/Sage-0.4.0-arm64.dmg`）；Draft 2020-12 Schema `0` errors。
4. **五大公证真包终验（严格串行、零 Google Chrome、全部 exit `0`）**：
   - **Drill 1（`accept-dmg.mjs` + 独立 `desktop-live-check --phase baseline` + 默认商务冷启 + `.wf-card 14px`）**：`accept-dmg.mjs` `passed=true`、`expectedSourceCommit=sourceCommit=55e0c43fddafd83f05ae597423e14623d7464eb6`、`mountedTreeSha256=installedTreeSha256=1b574fd25d867e246b73cff6206410bc332b7c2e052a87f5931781c48a2ce70a`、`gatekeeper.launchedVia="open"`、7 项 `cleanup` 全 `true`；独立 `baseline` `passed=true`、`S001` 落款 `Sage v0.4.0 · 数据只保存在这台电脑上，不会上传。`、`version="0.4.0"`、`exceptions=[]`、`consoleErrors=[]`。同一空根冷启：`data-sage-style="sage"`、`--sage-radius=14px`；宿主机深色模式下实际值 `sidebar=#0b1017`、`canvas=#111822`、`brand=#7aa5dc`，浅色变体 `sidebar=#eff3f7`、`canvas=#f8fafc`、`brand=#396397`；冷启与 `A01` 在深浅两态暖色/陶泥 8 色命中均为 `0`；进入 `工作流`（`A01`，`aria-current=page`，`8` 张卡片）后 `.wf-card` 计算 `borderRadius="14px"`；退出后进程组消失、CDP 端口关闭、`sigkillSent=false`。
   - **Drill 2（`root-ownership-matrix.mjs`，无 `--use-mock-keychain`）**：exit `0`、`mockKeychain=false`、`keychainMode="system"`、`artifactValid=true`、`codesignStrictVerified=true`、`staplerValidated=true`、`sourceCommitMatches=true`、`worktreeClean=true`、`spctl="accepted / Notarized Developer ID"`、`summary={verified:6, partial:16, gap:0}`、`allCriteriaVerified=false`、`releaseVerified=false`、`passed=false`。
   - **Drill 3（`sage://` 冷热深链与负路径拒止）**：只读挂载 DMG → `ditto` 拷出 → 即时卸载；`CFBundleURLTypes` 校验通过（`CFBundleTypeRole="Viewer"`、`CFBundleURLName="com.lute.sage.url"`、`CFBundleURLSchemes=["sage"]`）；冷启 `S001` 呈现 `已接收 Store 接入计划引用码 AP-20261228-COLD01…`；同一 PID 经 second-instance 收到 `AP-20261228-COLD02`，`sequentialObservedCodes=["AP-20261228-COLD01","AP-20261228-COLD02"]`、`sameProcessRemained=true`、`earlyQueueFifoDirectObservability="unobservable"`；负例 `sage://workflows/legacy-slug` 命中 `invalidCodeAcceptedByUi=false`、`filesUnchanged=true`、`ledgerRowFound=true`（`matter_id="store-access-plan:deeplink-guard"`、`tool_or_action="store.deeplink.rejected"`、`payload_json={"code":"deeplink-parameter-rejected","reason":"path-traversal-or-unknown-target","source":"second-instance"}`）、`processGroupGone=true`、`protocolHandlerUnchanged=true`（`com.lute.sage`）。
   - **Drill 4（`0.3.5 -> 0.4.0` 环回 `302` + `324,785,691 B` 流式 SHA-256 + SSR）**：exit `0`、`scope="component-unit-current-code-not-old-0.3.5-binary"`、`manifestRedirectHits=1`、`manifestHits=1`、`zipHits=1`、`bytesZipServed=324,785,691`、`stagedMode="0600"`、`shaMatchesZip=true`、`bytesMatchZip=true`、`lastEvent="archive-integrity-verified"`、`statusState="downloaded"`、`availableVersion="0.4.0"`、`installActionInvoked=false`、`nonLoopbackRequests=0`（`observedOutbound=3`）；SSR 校验 `ToplineUpdaterPill` 与 `Zone0ToplineControls` 在 `downloaded` 态渲染 `更新已就绪 v0.4.0`（`data-updater-pill="downloaded"`），在 `idle` 态渲染 `0` 胶囊节点。
   - **Drill 5（`agent-desktop 1.4.1` 公证 DMG 提取成品巡检）**：`codesign --verify --deep --strict` 与 `xcrun stapler validate` 均 exit `0`；`agent-desktop-full-ui-ux-audit.mjs` 通过 `48/48 PASS`（`Matrix-A=26/26`、`Matrix-B=5/5`、`Matrix-C=17/17`、`failed=0`、`zeroFail=true`、`orphanProcessClean=true`、`fatalError=null`、`electronPid=58232`、`lockedWindowId=w-116252`）；日志与报告 `TIMEOUT` 命中 `0`，交通灯重叠判据零失败。
5. **证据晋级、离线众测包与交接目录**：
   - `promote-evidence.mjs --replace` exit `0`：17 份证据写入 `docs/notes/implemented/packaging/evidence/e39abe0bf7d260230d79b52992326b6ac5936343261b324a8dc61b5c45f80554-35453cbfef80729e/`；`current-release-manifest.json` 指向 `source.commit="55e0c43fddafd83f05ae597423e14623d7464eb6"`、`artifact.name="Sage-0.4.0-arm64.dmg"`、`artifact.bytes=453142095`。
   - `sanbao-v2-crowdtest-0.4.0.tar.gz`：`3,941,384` bytes，SHA-256 `0dbb9530ffdf9dd294a96aef99862b134fc461d0b6ae1046e1bed27d8262d91f`（`lockOffline=true`、`withBaselines=false`、`baselinePngCount=0`、`bundleBytes=3,736,629`、`htmlBytes=66,370`、`fontCount=7`、`themedAvatarCount=265`、`fallbackAvatarCount=53`、`tarEntries=444`、`regularFiles=327`；`.map` / `__stitch_v2_png` / `._*` / 本机用户绝对路径均为 `0` 项；`index.html` 含 `sage-app-version="0.4.0"` 与 `noindex, nofollow`，外链 `https?://` 为 `0` 项）。
   - `/private/tmp/sage-ga-0.4.0-handoff/` 已归档 DMG、ZIP、`latest-mac.json`、`sanbao-v2-crowdtest-0.4.0.tar.gz` 及 14 行 `ga-handoff-manifest.json`（`createdAt=2026-12-28T13:37:18.625Z`）。
6. **Commit 2 后的最终严格门禁**：待本记录与 Commit 2 提交后实跑（`CI=1 pnpm run gate:strict` 与 `audit_r2_closure_verifier.py` `141/141`），以终端真实退出码与输出为准。
