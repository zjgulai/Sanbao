---
title: Sage v0.3.2（ac5c13de7）正式双公证 GA 发布、五大公证真包终验与 sage-appui 22/22 封账记录
doc_type: note
module: packaging-sage
topic: sage-0-3-2-notarized-ga-and-appui-closure
status: stable
created: 2026-12-25
updated: 2026-12-25
owner: self
source: human+ai
---

# Sage v0.3.2（`ac5c13de7`）正式双公证 GA 发布、五大公证真包终验与 `sage-appui` 22/22 封账记录

- 日期：2026-12-25
- 构建源提交：`ac5c13de788e74df8e043c57bdb5119a0baca712`（Commit 1，干净工作树构建锚点）
- 分支：`release/v0.3.2-ga`
- 版本标签：`v0.3.2`
- 关联决策：[ADR-0717](../../../adr/ADR-0717.md)、[ADR-0716](../../../adr/ADR-0716.md)、[ADR-0715](../../../adr/ADR-0715.md)、[ADR-0714](../../../adr/ADR-0714.md)、[ADR-0713](../../../adr/ADR-0713.md)、[ADR-0712](../../../adr/ADR-0712.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0538](../../../adr/ADR-0538.md)
- 产品配置：[product.json](../../../../packaging-sage/product.json)
- 证据清单：[current-release-manifest.json](evidence/current-release-manifest.json)
- 前序公证记录：[0.3.1 公证发布记录](2026-12-24-sage-0-3-1-notarized-ga-release.md)

## Problem

Wave U1–U3.5（[ADR-0713](../../../adr/ADR-0713.md)–[ADR-0716](../../../adr/ADR-0716.md)）已完成桌面端 155 屏线上 Stitch PRD2 重封、商业闭环 7 屏、壳层工艺收敛与包体瘦身；跨仓 `sage-audit` R2 闭环保持 `141/141 VERIFIED, 0 OPEN`（`xstack 8/8`）。创始人正式下达 `Sage v0.3.2` Apple 官方双公证 GA 签发与 `sage-appui` 22 项问题封账任务（[ADR-0717](../../../adr/ADR-0717.md)）：

1. 将唯一版本真源由 `0.3.1` 升级为 `0.3.2`（`Sage-0.3.2-arm64.dmg`、`Sage-0.3.2-mac.zip`、Epoch 1.4 双制品 `latest-mac.json`），完成 `sage-appui` 22 项（P0 7 项 + P1 7 项 + P2 4 项 + 4 项跨项验证）机器可读封账校验器，并扩展 `agent-desktop 1.4.1` 实机巡检覆盖正式打包二进制（`--packaged-app`）。
2. 在 100% 干净工作树锚点上以 `Developer ID Application (KUCMBTLGS8)` 签名、以 `xcrun notarytool --keychain-profile sage-notary` 完成 `.app` 与 `.dmg` 双公证装订，并在装订后生成双制品 `latest-mac.json`（Draft 2020-12 Schema `0 errors`）。
3. 在公证装订成品上串行通过全部五大真实产物终验（含 `accept-dmg` + 独立 `baseline`、真系统钥匙串 25s 看门狗 + `root-ownership-matrix`、`sage://` 退出态冷启动、`0.3.1 → 0.3.2` 320MB+ 流式 SHA-256 与 `03` 首页更新胶囊、`agent-desktop 1.4.1` 48/48 零失败巡检），晋级 17 份真实验收证据并归档交付。

## Decision

1. **Commit 1（`ac5c13de788e74df8e043c57bdb5119a0baca712`：升版、封账校验器与三项真包实测缺陷根治）**：
   - 将 `packaging-sage/product.json`（SHA-256 `111e170f369d39fc47f636cf3a5bd2fbb2c3b326af25cc7d9afabc5fbbb8ee23`）、`apps/sage-shell/package.json`、`apps/sage-shell/test/wave-m5-workbenches-extensions-experts-kb.spec.ts`、`packaging-sage/README.md`、`README.md` 与 `CHANGELOG.md` 同步至 `0.3.2`。
   - 新增 `scripts/acceptance/verify-appui-closure.mjs` 核验 `sage-appui` `22/22 VERIFIED, 0 OPEN`；对齐 `apps/sage-shell/test/support/desktop-live-check.mjs` 的 `local-byok` 页脚与语言锁门禁；为 `scripts/acceptance/agent-desktop-full-ui-ux-audit.mjs` 新增两阶段空根自举的 `--packaged-app` 真包巡检模式与滚动祖先可见裁剪 `I4` 检查。
   - 在公证前及首轮真包实测中当场检出并根治三项真实产品缺陷，全部合入干净 Commit 1 锚点 `ac5c13de788e74df8e043c57bdb5119a0baca712`：
     1. **A13b `usage-ledger` 实机 `400 Bad Request`**：在 `cloud-commerce-contracts.ts`、`main/commerce/usage-ledger-projection.ts` 与 `cloud-commerce-session-service.ts` 接入 `GET /.sage/cloud-commerce?resource=usage-ledger` 真实投影（保持 4 处 `rootEligibility` / `sameLease` 守卫与 `106/106` 路由不变）。
     2. **侧栏待处理与工作区树按钮 `min-height` 与窄屏换行**：在 `styles-sidebar.ts` 补齐 `.sidebar-attention-header` `min-height: 30px`、`large/x-large` 态 `:is(.sidebar-attention-header, .sidebar-tree-workspace, .sidebar-tree-matter, .sidebar-tree-more)` `min-height: 36px` 及 `@media (max-width: 860px)` 窄轨隐藏 `.sidebar-attention`。
     3. **`sage://` 冷启动 bootstrap 竞态**：在 `use-access-plan-deeplink.ts` 与 `page.tsx` 引入 `authLoading` 暂存与延迟通知，消除 `accountRead.kind === 'loading'` 期间冷启动 `COLD01` 被误当已登录消费的竞态。
2. **Developer ID 签名、Apple 双公证装订与装订后双制品更新清单**：
   - 在 `ac5c13de788e74df8e043c57bdb5119a0baca712` 干净工作树执行 `produce-inputs.sh --replace`、`validate-inputs.mjs`、`assemble.sh --replace`（注入 9 项生产公开 OIDC / Cloud / Update URL）与 `sign.sh --execute --identity-sha256`（`KUCMBTLGS8`）。
   - 执行 `notarize.sh --app --execute --replace` -> `dmg.sh --execute --replace` -> `notarize.sh --dmg --execute --replace`，两段均获 Apple `Accepted` 并完成 `xcrun stapler staple`、`xcrun stapler validate` 与 `spctl -a -vv`（`accepted / Notarized Developer ID`）。
   - 在 `.dmg` 完成 `stapler staple` 定格最终字节后执行 `release-update-feed.sh --execute --replace`，生成 `Sage-0.3.2-mac.zip` 与双制品 `latest-mac.json`，通过 `jsonschema 4.26.0`（Draft 2020-12）对 `sage-desktop-update-feed-v1.schema.json` 校验（`0 errors`）。
3. **五大公证真包终验、17 份证据晋级与离线众测交付**：
   - 在装订后的 `0.3.2` 正式成品上串行一次跑通全部 5 项真包终验（均 exit `0`、零重试）。
   - 执行 `promote-evidence.mjs --replace` 将 17 份真实证据晋级至 `docs/notes/implemented/packaging/evidence/current-release-manifest.json`（`version: "0.3.2"`、`source.commit: "ac5c13de788e74df8e043c57bdb5119a0baca712"`）；构建 `--lock-offline` 众测包 `sanbao-v2-crowdtest-0.3.2.tar.gz` 并同 DMG/ZIP/`latest-mac.json` 归档至交接目录 `/private/tmp/sage-ga-0.3.2-handoff/`；清理 `packaging-sage/staging`、`apps/sage-shell/dist/web-harness` 与临时目录。
   - 新增 [ADR-0717](../../../adr/ADR-0717.md)、本记录并更新 `docs/adr/README.md`、`docs/adr/decisions.json`、`README.md` 与 `CHANGELOG.md`，独立提交为 Commit 2（不改写已公证构建锚点 Commit 1）。

## Alternatives considered

- **绕过或豁免真包 `agent-desktop` 中的 `A13b` 400、侧栏按钮高度或 `sage://` 冷启动竞态**：否决。真包验收发现的均为真实产品行为缺陷，必须根治进干净 Commit 1 并重新双公证，不以放宽判据换取绿灯。
- **在 Commit 1 提交前直接塞入未公证占位证据**：否决。必须由 Commit 1 产出真实公证成品并通过 `accept-dmg.mjs` 后，再经 `promote-evidence.mjs --replace` 在 Commit 2 晋级 17 份真实验收证据。
- **在 `.dmg` 装订前生成 `latest-mac.json`**：否决。`stapler staple` 会改写 `.dmg` 字节并破坏 `dmg_sha256` 绑定。

## Consequences

- `Sage v0.3.2` 正式双公证产物与 `v0.3.2` 附注标签绑定构建源 `ac5c13de788e74df8e043c57bdb5119a0baca712`，Commit 2 独立承载 17 份晋级证据与发布治理文档。
- 全部冻结文件（`contracts-pin.json`、`assets/sage/manifest.json`、两份 `docs/specs/2026-11-26-billing-accounts-*.json`、`apps/sage-shell/DESIGN.md`、`docs/evidence/dev-00/*`）保持零字节改动；`106/106` 静态路由、四大临界文件行数、`page.tsx < 800` 与 `desktop-bundle.js <= 3,365,000 B` 保持零越界。
- 证据边界保持诚实：`root-ownership-matrix` 如实记录 `artifactValid=true` 与 `summary={verified:6, partial:16, gap:0}`（源码固定 16 项 `partial`，不宣称矩阵 `releaseVerified=true`）；`drill5` 早期队列 FIFO 如实标注 `unobservable`；`drill6b` 明确为组件级当前编译代码 `0.3.1 → 0.3.2` 流式 302 演练且 `installActionInvoked=false`；Commit 2 后最终 `gate:strict` 以实跑退出码为准，不在实跑前预填。

## Verification

1. **Commit 1（`ac5c13de788e74df8e043c57bdb5119a0baca712`）构建、门禁与跨仓闭环**：
   - `pnpm --dir apps/sage-shell build`：exit `0`；`apps/sage-shell/lib/main/desktop-bundle.js` = `3,355,935` B（`<= 3,365,000` B）；`page.tsx` = `726`（`< 800`）、`src/main/index.ts` = `1432`（`<= 1460`）、`client-readout-parsers.ts` = `613`（`551..620`）、`extensions-page.tsx` = `310`（`<= 395`）、`desktop-composer.tsx` = `548`（`501..580`）。
   - `check-trace-chain.mjs --verify-live-anchors`：exit `0`（`44/44` contracts、`27/27` files、`92/92` symbols、`24/24` D04-05）；`audit_r2_closure_verifier.py`：exit `0`（`136/136 + 5/5 = 141/141 VERIFIED`，`xstack 8/8`，`0 OPEN`）。
   - `CI=1 pnpm --dir apps/sage-shell exec vitest run test/contracts-pin-integrity.spec.ts`：exit `0`（`1/1` file，`3/3` tests）。
   - `pnpm --dir apps/sage-shell run typecheck`：exit `0`；`SAGE_REQUIRE_CONTRACTS=1 pnpm --dir apps/sage-shell test`：exit `0`（`689/689` files，`6382 passed | 1 skipped`）；`pnpm run test:gate`：exit `0`（`608 pass`, `0 fail`, `2 skipped`）。
   - `node scripts/acceptance/verify-appui-closure.mjs`：exit `0`（`22/22 VERIFIED, 0 OPEN`：P0 `7/7`、P1 `7/7`、P2 `4/4`、U3 `7/7` / `155` App 屏 / `DEAD_NOOP=0`、Stitch 基线 `165/165` + `155/155 live_mcp`、T-09 `13/13` & `5/5`、`agent-desktop` `121/121`）。
2. **输入构建、签名与 Apple 双公证装订（Keychain Profile `sage-notary`）**：
   - `input-build-stamp.json`：`headCommit=ac5c13de788e74df8e043c57bdb5119a0baca712`、`desktopBundleSha256=e157426f4d5dc8079398ff9af971c13e84e7102732561031eb6ac23f88be0db0`；runtime `2162` 文件 / `37` 包；profile `sage-0-3-2-build-1-arm64`（`32143` 文件，`manifestSha256=9a4e04bd296a60b4084361e7b8660710f5ffefb7c7bafd9ef0ac83785c31be85`）；`sage-build.json` `source.relevantTrackedWorktreeClean=true`。
   - `sign.sh --execute --identity-sha256`（`KUCMBTLGS8`，SHA-256 `9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`，SHA-1 `b88044e081c44b44605ccfd45a136950d785d4c8`）与 `codesign --verify --deep --strict` 均 exit `0`。
   - `Sage.app`：Submission ID `1a7cf294-1d77-4085-8ce8-1fe6b1eca13d`，`status=Accepted`，`stapledAt=2026-12-25T13:44:22.324Z`，`targetSha256=f7ebf37f7c7e39e4e5f21efb5c7b129d42fb8257017b9d48346163f37791f2f8`；`xcrun stapler validate` 通过；`spctl -a -vv` 返回 `accepted / source=Notarized Developer ID`。
   - `Sage-0.3.2-arm64.dmg`：Submission ID `24a15f28-f893-4798-8984-569f136fc650`，`status=Accepted`，`stapledAt=2026-12-25T14:12:30.537Z`，`targetSha256=733bf5a46fa264e6e954f53f4c2f38a279dcba0f0e855f9b06eb76548044e468`；`xcrun stapler validate` 通过。
3. **正式产物精确字节数、SHA-256 与 Schema 校验（DMG 装订后生成）**：
   - `Sage-0.3.2-arm64.dmg`：`456,586,481` bytes（`dmg_size_mb=435.43480014801025`），SHA-256 `733bf5a46fa264e6e954f53f4c2f38a279dcba0f0e855f9b06eb76548044e468`。
   - `Sage-0.3.2-mac.zip`：`324,715,172` bytes，SHA-256 `94fd23e69c81d3b78907e286d49878543cfc9a220c0e84fa4466c2dc9366815e`。
   - `latest-mac.json`：`884` bytes，SHA-256 `b7f7707f1419d4cd2355afce032c18dbca400f74307fdeed7c8f4c949a36546f`（`pub_date=2026-12-25T14:13:25.082Z`、`url=https://sagegogo.com/releases/Sage-0.3.2-mac.zip`、`dmg_url=https://sagegogo.com/releases/Sage-0.3.2-arm64.dmg`）；以 `jsonschema 4.26.0`（Draft 2020-12 + `FORMAT_CHECKER`）校验 `sage-desktop-update-feed-v1.schema.json`，`iter_errors=0`。
4. **五大公证真包终验（均一次通过，全部 exit `0`）**：
   - **终验 1（`accept-dmg.mjs` + 独立 `desktop-live-check --phase baseline`）**：`accept-dmg.mjs` `passed=true`、`sourceCommit=ac5c13de...`、`firstLaunch / restart / knowledge / gatekeeper` 与 7 项 `cleanup` 全 `true`；独立 `baseline` `passed=true`、`exceptions=[]`、`consoleErrors=[]`、`S001` 落款 `Sage v0.3.2 · 数据只保存在这台电脑上，不会上传。`、`version=0.3.2`。
   - **终验 2（25s 无 mock 真钥匙串探针 + `root-ownership-matrix`）**：`drill1-keychain` `status=passed`、`mockKeychain=false`、`keychainInteraction=not-observed`、`bootReadyMs=14951`、`ownerSealRoundTrip=passed`、`credentialProbe.status=passed`（`0600` 保险箱 68 字符密文）；`root-ownership-matrix` `artifactValid=true`、`mockKeychain=false`、`codesignStrictVerified=true`、`staplerValidated=true`、`sourceCommitMatches=true`、`worktreeClean=true`，诚实记录 `summary={verified:6, partial:16, gap:0}`、`releaseVerified=false`。
   - **终验 3（`sage://` 退出态冷启动唤起与负例拒止）**：`drill5` `status=passed`、`plistValid=true`（`sage`）、`coldStart=true`（`AP-20261224-COLD01`）、`warmSecond=true`（`AP-20261224-COLD02`）、`sequentialOrder=["AP-20261224-COLD01","AP-20261224-COLD02"]`、`sameProcessRemained=true`、`sage://workflows/legacy-slug` 写入 `store.deeplink.rejected`（`path-traversal-or-unknown-target`）且业务文件零变更、7 项 `cleanup` 全 `true`、`protocolHandlerChanged=false`。
   - **终验 4（`0.3.1 → 0.3.2` 320MB+ 流式 SHA-256 热更新 + `03` 首页更新胶囊）**：`drill6b` `status=passed`、`manifestRedirectHits=1`、`manifestHits=1`、`zipHits=1`、`bytesZipServed=324,715,172`、暂存包 `0600` 且 SHA-256 与正式 ZIP 一致、`updater-integrity.json` 记录 `archive-integrity-verified`、`state=downloaded`、`availableVersion=0.3.2`、`installActionInvoked=false`；`Zone0ToplineControls` 与 `03` 首页 `.home-updater-float` 在 `downloaded` 态均渲染 `更新已就绪 v0.3.2`、`idle` 态均为 `0` 节点。
   - **终验 5（`agent-desktop 1.4.1` 公证装订 DMG 拷出成品真包巡检）**：只读挂载 `Sage-0.3.2-arm64.dmg` -> `ditto` 拷出 `Sage.app` -> 卸载 DMG -> `codesign --verify --deep --strict` 与 `xcrun stapler validate` 通过；`agent-desktop-full-ui-ux-audit.mjs --packaged-app` 实跑达成 **`48/48 PASS`**（`Matrix-A=26/26`、`Matrix-B=5/5`、`Matrix-C=17/17`、`failed=0`、`orphanProcessClean=true`、`PID -> WINDOW_ID` 严格绑定）。
5. **证据晋级、离线众测包与交接目录**：
   - `promote-evidence.mjs --replace` 退出 `0`：17 份证据写入 `docs/notes/implemented/packaging/evidence/733bf5a46fa264e6e954f53f4c2f38a279dcba0f0e855f9b06eb76548044e468-ad48b83c54892a45/`，`current-release-manifest.json` 指向 `version=0.3.2`、`Sage-0.3.2-arm64.dmg` 与 `ac5c13de788e74df8e043c57bdb5119a0baca712`。
   - `sanbao-v2-crowdtest-0.3.2.tar.gz`：`3,876,245` bytes，SHA-256 `d9daeed7583a88ad19dc264987871315c40b0e00aafadaa7091c7b20d4c11af0`（`lockOffline=true`、`withBaselines=false`、`baselinePngCount=0`、`bundleBytes=3568581`、`htmlBytes=49719`、`fontCount=7`、`themedAvatarCount=265`、`fallbackAvatarCount=53`、`444` tar 项 / `327` 普通文件；0 个 `.map` / `__stitch_v2_png` / `._*` / 本机绝对用户路径；`index.html` 含 `sage-app-version=0.3.2` 与 `noindex, nofollow` 且外链 `https?://` 为 `0`）。
   - 交接目录 `/private/tmp/sage-ga-0.3.2-handoff/` 已归档 `Sage-0.3.2-arm64.dmg`、`Sage-0.3.2-mac.zip`、`latest-mac.json`、`sanbao-v2-crowdtest-0.3.2.tar.gz` 与 `ga-handoff-manifest.json`；`packaging-sage/staging`、`apps/sage-shell/dist/web-harness` 与临时挂载卷已清理。
