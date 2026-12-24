---
title: Sage v0.3.1（f6b4cb9c9）正式双公证产物、Batch 4 真机演练与 GA 证据晋级记录
doc_type: note
module: packaging-sage
topic: sage-0-3-1-notarized-ga-release
status: stable
created: 2026-12-24
updated: 2026-12-24
owner: self
source: human+ai
---

# Sage v0.3.1（`f6b4cb9c9`）正式双公证产物、Batch 4 真机演练与 GA 证据晋级记录

- 日期：2026-12-24
- 构建源提交：`f6b4cb9c9d41ce4d83d21bf6a42cc54ba8996c7e`（Commit 1；父提交 `8c7a84e4dee085ef3198af3ab754dd3252517073`，`main` 基线 `d634ccfde7cdfa5a132ea54b35274d8a20d7a91a` 为祖先）
- 分支：`fix/stage2-audit-20261223`（校验通过后纯快进合入 `main`，并保留该分支与最新提交同指）
- 版本标签：`v0.3.1`
- 关联决策：[ADR-0712](../../../adr/ADR-0712.md)、[ADR-0711](../../../adr/ADR-0711.md)、[ADR-0710](../../../adr/ADR-0710.md)、[ADR-0709](../../../adr/ADR-0709.md)、[ADR-0707](../../../adr/ADR-0707.md)、[ADR-0539](../../../adr/ADR-0539.md)、[ADR-0538](../../../adr/ADR-0538.md)
- 产品配置：[product.json](../../../../packaging-sage/product.json)
- 证据清单：[current-release-manifest.json](evidence/current-release-manifest.json)
- 前序公证记录：[0.3.0 公证发布记录](2026-12-23-sage-0-3-0-notarized-ga-release.md)

## Problem

`SANBAO 46/46 + SANBAO-47 + Security-001` 与跨栈 `Epoch 1.4` 零 Mock 对撞 `8/8 PASS` 已完成。创始人正式下达 `Wave H5-A` `Sage v0.3.1` Apple 双公证 GA 签发令（[ADR-0712](../../../adr/ADR-0712.md)）：批准版本号由 `0.3.0` 升级为 `0.3.1`（Git Tag `v0.3.1`）；授权调用本机 `Developer ID Application (KUCMBTLGS8)` 与 `xcrun notarytool --keychain-profile sage-notary` 签发双公证 `Sage-0.3.1-arm64.dmg`、`Sage-0.3.1-mac.zip` 及符合 `Epoch 1.4` 的双制品 `latest-mac.json`；要求完成 Batch 4 真机演练，快进合入 `main` 并推送标签。发布必须在保持冻结文件零改动、构建工作树干净和真实证据晋级的前提下完成。

## Decision

1. **Commit 1（构建前准备与干净锚点）**：
   - 在 `fix/stage2-audit-20261223` 将 `packaging-sage/product.json` 与 `apps/sage-shell/package.json` 的版本同步升为 `0.3.1`，DMG 卷名为 `Sage 0.3.1`、文件名为 `Sage-0.3.1-arm64.dmg`；保留 `signing.notarized: true`、Developer ID `KUCMBTLGS8` 与 `notarization.keychainProfile: "sage-notary"`。
   - 仅更新 `apps/sage-shell/test/wave-m5-workbenches-extensions-experts-kb.spec.ts` 中 `packaging-sage/product.json` 对应的冻结 SHA-256 为 `e190e889567f480b3fef6f149d91736aa182a4b77539ae7cf6ff52d17ffc9af5`，其余三项冻结摘要未动；同步 `packaging-sage/README.md`、仓根 `README.md` 与 `CHANGELOG.md`（`## [0.3.1] - 2026-12-24`）。
   - 提交 Commit 1 `f6b4cb9c9d41ce4d83d21bf6a42cc54ba8996c7e`（6 个已跟踪文件变更），确认 `git status --porcelain -uall` 100% 为空后才开始打包。
2. **Step 2A（干净构建、Developer ID 签名、Apple 双公证与更新清单）**：
   - 注入生产公开构建参数，通过 `pnpm --dir apps/sage-shell build`、`produce-inputs.sh --replace`、`validate-inputs.mjs`、`assemble.sh`、`sign.sh --execute`、`notarize.sh --app --execute`、`dmg.sh --execute`、`notarize.sh --dmg --execute` 完成构建、签名与双公证。
   - `Sage.app` 与 `Sage-0.3.1-arm64.dmg` 均返回 `Accepted` 并完成 `xcrun stapler staple` 与 `xcrun stapler validate`。
   - 在 DMG 装订定格最终字节后执行 `ditto -c -k --keepParent` 生成 `Sage-0.3.1-mac.zip`，调用 `write-update-manifest.mjs` 生成含 `dmg_url`、`dmg_sha256`、`dmg_size_mb` 与 ZIP 字段的 `latest-mac.json`，并通过 `sage-desktop-update-feed-v1` JSON Schema 校验。
3. **Step 2B（公证成品验收与 Batch 4 物理真机/组件演练）**：
   - 在装订后的 DMG 与 `Sage.app` 上实跑 `accept-dmg.mjs`、独立 `desktop-live-check.mjs --phase baseline`、Drill-1A 真系统 Keychain 25 秒看门狗探针、Drill-1B `root-ownership-matrix`、Drill-5 进程完全退出态 `sage://` 冷启动演练与 Drill-6B 组件级 loopback 302 + SHA-256 演练，并生成聚合证据 `desktop-batch4-drills.json`。
   - 真实 `0.3.0` 二进制公开 HTTPS direct-200 演练（Drill-6A）经用户明确裁决跳过，由组件级 Drill-6B 作为演练口径；聚合证据中 `drill6A` 保持 `status: "not-run"` 与 `null` 读数，不伪填。
4. **Step 3（证据晋级、离线众测包、交接、文档与发布治理）**：
   - 运行 `promote-evidence.mjs --replace` 晋级 17 份真实验收证据并更新 `current-release-manifest.json` 为 `0.3.1`。
   - 构建 `--lock-offline` 离线众测包 `sanbao-v2-crowdtest-0.3.1.tar.gz`；创建交接目录 `/private/tmp/sage-ga-0.3.1-handoff/` 归档装订后的 DMG、ZIP、`latest-mac.json`、众测包与 `ga-handoff-manifest.json`；清理 `packaging-sage/staging`、`apps/sage-shell/dist/web-harness` 与临时挂载卷。
   - 新增 [ADR-0712](../../../adr/ADR-0712.md) 与本记录，更新 `docs/adr/README.md`、由 `adr-agent-records.mjs --write` 同步 `docs/adr/decisions.json`，并将 `README.md` 的候选态文案更新为正式公证发布事实、加入本记录链接；提交 Commit 2 后串行复验 `verify-pin 44/44`、`pnpm run test:gate` 与 `CI=1 pnpm run gate:strict`，通过后纯快进合入 `main`，推送 `origin/main` 与 `origin/fix/stage2-audit-20261223`，创建并推送附注标签 `v0.3.1`。

## Alternatives considered

- **保持 `0.3.0` 或只做本地 ad-hoc 签名**：否决，违反创始人 `Wave H5-A` `v0.3.1` 签发令与 Apple 官方双公证要求。
- **在脏工作区构建或事后 `commit --amend` 改写 Commit 1**：否决，会破坏 `sourceCommitMatches` / `worktreeClean`、已公证 `sage-build.json` 的源锚点及 `promote-evidence` 祖先校验。
- **在 DMG 装订前预生成 `latest-mac.json` 或只保留 ZIP 字段**：否决，装订会改变 DMG 最终字节；`Epoch 1.4` 要求同时校验 `dmg_url`、`dmg_sha256`、`dmg_size_mb` 与 ZIP 摘要。
- **以 mock Keychain 替代真系统钥匙串、宣称归属矩阵 `passed=true` 或把组件级 Drill-6B 写成真实 `0.3.0` 二进制通过**：否决。Drill-1A 在真系统钥匙串下已通过（`mockKeychain:false`）；归属矩阵源码固定 16 项 `partial`，必须如实记录 `releaseVerified=false`、`passed=false`；真实 `0.3.0` HTTPS 演练经用户裁决跳过，Drill-6A 保持 `not-run/null`。
- **在 Commit 1 伪造临时 `current-release-manifest.json` 凑 `81/81`**：否决，门禁要求真实晋级证据；Commit 1 阶段唯一红项由 Commit 2 解锁。

## Consequences

- `Sage v0.3.1` 正式公证产物（`Sage-0.3.1-arm64.dmg`、`Sage-0.3.1-mac.zip`、`latest-mac.json`）与附注标签 `v0.3.1` 绑定构建源 `f6b4cb9c9d41ce4d83d21bf6a42cc54ba8996c7e`；Commit 2 独立叠加证据与文档，不改写已公证构建锚点。
- 五项冻结文件（`contracts-pin.json` 保持 Epoch 1.4 `44/44` 与 `ea160fd2...`、`assets/sage/manifest.json` 保持 canonical `90ad7573...` 三项 `approved`/`unblocked`、两份 `2026-11-26-billing-accounts-*.json`、`apps/sage-shell/DESIGN.md`）与 `docs/evidence/dev-00/*` 保持零字节改动；`106/106` 静态路由分母、四大临界文件行数与 `desktop-bundle.js <= 3,330,000 B` 保持零越界。
- 证据保持诚实边界：Drill-1B `artifactValid=true` 但 `releaseVerified=false`（源码固定 16 项 `partial`）；Drill-5 仅证明顺序 UI 通知与负例拒止，早期队列 FIFO 不可直接观测；Drill-6B 仅证明当前编译代码的组件级 302 下载与 SHA-256 校验，不证明旧 `0.3.0` 二进制行为或同源强制；Drill-6A 未运行；`gate:strict` 的 `81/81` 结论以 Commit 2 后真实退出码为准，不在实跑前预填。

## Verification

1. **冻结红线与 Commit 1 检查（`f6b4cb9c9d41ce4d83d21bf6a42cc54ba8996c7e`）**：
   - 与预检基线比对 20/20 文件一致：`contracts-pin.json` `9afb0776166d1f669701a673274cb0977bb0c43f175fdefc00619fa64919b05c`（Epoch 1.4，44 项）；`assets/sage/manifest.json` `2db290a2e1333f8eebf19ee5cefe49418fffb364bda0cc03a4ebf5d041678279`；`docs/specs/2026-11-26-billing-accounts-asset-admission.json` `aeb7428a1dbc9390919f0edb6479c59e013612e93948d266d7d6a6e0e96dcb01`；`docs/specs/2026-11-26-billing-accounts-desktop-surface-map.json` `8ae9ab7087cf052d93be5233a1b849ade2b89a913f26e909ac8e543e370f744c`；`apps/sage-shell/DESIGN.md` `f8ed3554e19f3e0057daaed7df3ad8e43e2cdb6eba53167d7d66c1734d700f8d`；`docs/evidence/dev-00/` 15 个文件共 82,087 B，全部 SHA-256 匹配。冻结路径 `git diff` 为 0 行。
   - 四大临界文件行数：`src/main/index.ts` 1432/1460；`observed-pages.tsx` 313/420；`client-readout-parsers.ts` 613/620；`extensions-page.tsx` 306/400（`wave-m5` 另要求 ≤395）。静态路由分母 106/106。`apps/sage-shell/lib/main/desktop-bundle.js` 为 3,315,125 B（≤3,330,000 B）。
   - Commit 1 校验：`CI=1 node apps/sage-shell/scripts/test.mjs run test/contracts-pin-integrity.spec.ts` 退出 `0`（1 文件、3 测试通过，44/44 契约）；`pnpm --dir apps/sage-shell typecheck` 退出 `0`；`pnpm --dir apps/sage-shell test` 首次运行退出 `1`（`wave-f2-skills-sop-plan-fanout-idempotency.spec.ts:380` 的 `cancelWallMs=415.13508300000103` 超过 360ms 阈值），隔离复跑退出 `0`（4/4，`cancelBranch2Wall=193.5ms`），无并发负载全量复跑退出 `0`（684/684 文件、6348 passed、1 skipped，286.85s）；`pnpm run test:gate` 退出 `0`（610 测试：608 pass、0 fail、2 skipped，23s）。
   - Commit 1 的 `CI=1 pnpm run gate:strict` 退出 `1`（15m2s），`80/81` 通过；唯一失败项为 `sage-release-evidence`（`product.json` 已为 `0.3.1` 而 `current-release-manifest.json` 仍为 `0.3.0`，须待 Commit 2 真实证据晋级解锁）；`sage-shell-quality` 的 build、typecheck、test、test:electron 均通过。Commit 2 后串行复验结果由交付回执记录，本文不预填 `81/81`。
2. **构建、签名与源锚点**：
   - `pnpm --dir apps/sage-shell build` 退出 `0`；`produce-inputs.sh --replace` 退出 `0`（runtime 2161 文件 / 37 包 / 79 符号链接；profile 代际 `sage-0-3-1-build-1-arm64`，manifest SHA-256 `646d26ce8d1e8d6d8ffe7a7bf3005198591c5559ddf24730328615316cb6778e`，共 32143 文件）；`validate-inputs.mjs` 对 runtime 与 profile-template 均退出 `0`。
   - `input-build-stamp.json`：`schemaVersion=sage.input-build-stamp.v1`、`headCommit=f6b4cb9c9d41ce4d83d21bf6a42cc54ba8996c7e`、`desktopBundleSha256=7602fac1ace43c12ef25656d2ac005703d0eca7e4b3e1cafbd1ec0c1945eef48`。
   - `assemble.sh` 退出 `0`；`Sage.app/Contents/Resources/sage-build.json`（schemaVersion 4）：`product.version=0.3.1`、`build=1`、`architecture=arm64`、`distribution=release`、`trialBuild=false`、`source.commit=f6b4cb9c9d41ce4d83d21bf6a42cc54ba8996c7e`、`source.relevantTrackedWorktreeClean=true`；更新源与云端公开 URL 已写入。
   - `sign.sh --execute --identity-sha256` 退出 `0`（32 个 Mach-O，证书 SHA-1 `b88044e081c44b44605ccfd45a136950d785d4c8`）；`codesign --verify --deep --strict` 通过；公证前 `spctl` 返回 `Unnotarized Developer ID`（预期）。
3. **Apple 双公证与 Stapler 回执（Keychain Profile `sage-notary`）**：
   - `Sage.app`：Submission ID `bd225891-d071-493f-94da-d712917c801a`，Status `Accepted`，`stapledAt: 2026-12-24T15:40:16.524Z`，`targetSha256 / appTreeSha256: 4da6f7046fea0a81aee52d3d401b20e114ce8d4e10ba940b1721b1b3b62a3c4b`；`xcrun stapler validate` 通过；`spctl -a -vv` 返回 `accepted / Notarized Developer ID`。
   - `Sage-0.3.1-arm64.dmg`：Submission ID `22739dfb-fe2d-44f2-8b3e-396e41bf68dc`，Status `Accepted`，`stapledAt: 2026-12-24T16:04:05.636Z`，`targetSha256: 8e8312d2292e4aaa385e8a475ce9678849ba4c6c53bc9a2092c8fd64c85a0b30`；`xcrun stapler validate` 通过。`spctl` 直接评估未签名 `.dmg` 容器返回 `rejected / no usable signature`（预期），Gatekeeper 对 DMG 内 `Sage.app` 的放行由 `accept-dmg.mjs` 经 LaunchServices 实测通过。
4. **正式产物精确字节数与 SHA-256（DMG 装订后生成更新清单）**：
   - `Sage-0.3.1-arm64.dmg`：`466,494,045` bytes，SHA-256 `8e8312d2292e4aaa385e8a475ce9678849ba4c6c53bc9a2092c8fd64c85a0b30`
   - `Sage-0.3.1-mac.zip`：`324,693,792` bytes，SHA-256 `581d3eae7062138ca8f5a7cac8d0da6a8d87268e80cc93f1cc2ce54c74ed829b`
   - `latest-mac.json`：`877` bytes，SHA-256 `1a230de92032e73177182d7a8bce3a270abc31ae2be7e0ababddc9f5ec09f4ac`；`currentRelease/version=0.3.1`、`pub_date=2026-12-24T16:05:33.428Z`、`url=https://sagegogo.com/releases/Sage-0.3.1-mac.zip`、`sha256` 与 ZIP 一致、`dmg_url=https://sagegogo.com/releases/Sage-0.3.1-arm64.dmg`、`dmg_sha256` 与 DMG 一致、`dmg_size_mb=444.8833894729614`。以 `jsonschema 4.26.0`（Draft 2020-12）对 `sage-desktop-update-feed-v1` schema 校验，`iter_errors=0`、逐项摘要绑定通过。
5. **公证成品真机硬验收（全退出码 `0`）**：
   - `accept-dmg.mjs`（`--expect-source-commit f6b4cb9c9d41ce4d83d21bf6a42cc54ba8996c7e`，`RUN_ID=dmg-06-acceptance-0-3-1-20261225-0008`）：退出 `0`，`kind=sage.packaged-acceptance.v1`、`passed=true`；`firstLaunch`、`restart`、`knowledge`、`gatekeeper`（经 LaunchServices `open`+截图）四阶段通过；`cleanup` 7 项（`firstProcessGroupEmpty`、`restartProcessGroupEmpty`、`knowledgeProcessGroupEmpty`、`firstCdpPortClosed`、`restartCdpPortClosed`、`knowledgeCdpPortClosed`、`dmgDetached`）全部为 `true`；证据已晋级至 17 文件证据包与 `current-release-manifest.json`。
   - 独立 `desktop-live-check.mjs --phase baseline`（对公证装订 `Sage.app`）：退出 `0`，`passed=true`、`exceptions=[]`、`consoleErrors=[]`；登录门控 `S001` 落款 `Sage v0.3.1 · 数据只保存在这台电脑上，不会上传。`、`version=0.3.1`、`documentVersion=0.3.1`、视口 1440×900、侧栏 8/8 导航、53/53 个 256×256 `.webp` 头像、离线字体 `Noto Sans SC` 与 `Manrope` 均 `loaded`、未登录业务路由拒绝、`searchPosts=1`。
6. **Batch 4 物理/组件演练（全部退出码 `0`）**：
   - **Drill-1A 真系统 Keychain 探针**：`mockKeychain=false`，`status=passed`，`keychainInteraction=not-observed`（无弹窗），25 秒看门狗内 `bootReadyMs=15956`、`timedOut=false`；`ownerSealRoundTrip=passed` 且 owner 文件跨重启哈希不变；凭证保存 UI 提示已观测，`instance-secrets.vault.json` 权限 `0600`、`DEEPSEEK_API_KEY` ciphertext 非空（68 字符）且明文不在文件中；重启后 UI/source 仍显示已设置且 vault 未变；`credentialEquality=unobservable`；两次启动均 `normalQuit=true`、`forcedKill=false`。证据：`h5a-runs/drill1-keychain-20261224T163751-39836.json`。
   - **Drill-1B `root-ownership-matrix`（系统钥匙串，未传 `--use-mock-keychain`）**：`status=completed`、`exitCode=0`、`keychainMode=system`、`mockKeychain=false`、`artifactValid=true`、`summary={verified:6, partial:16, gap:0}`；因源码固定 16 项为 `partial`，`allCriteriaVerified=false`、`releaseVerified=false`、`passed=false` 为预期契约事实，不声称矩阵通过；cleanup 全 true。证据：`h5a-runs/drill1-root-matrix-20261224T163901-40984.json` 与原始脱敏 `h5a-runs/matrix/root-ownership-matrix-raw-20261224T163953-40984.json`。
   - **Drill-5 进程完全退出态 `sage://` 冷启动**：`status=passed`；`Info.plist` `CFBundleURLTypes` 有效（1 条，`Viewer`、`com.lute.sage.url`、`["sage"]`）；冷启动 `sage://store/access-plan?code=AP-20261224-COLD01` 与同进程温投递 `AP-20261224-COLD02` 均观测到 UI 通知，顺序为 `[COLD01, COLD02]` 且 `sameProcessRemained=true`；早期队列 FIFO 标注 `unobservable`；非法 `sage://workflows/legacy-slug` 被拒止，账本记录 `tool_or_action=store.deeplink.rejected`、`reason=path-traversal-or-unknown-target`、`source=open-url`、`actor=system:deeplink-firewall`、`matter_id=store-access-plan:deeplink-guard`、`error_code=deeplink-parameter-rejected`，UI 未接受，业务文件快照零变化；cleanup 全 true；协议处理器 before/after 均为 `com.lute.sage`，`changed=false`。证据：`h5a-runs/drill5-deeplink-20261224T164028-42667.json`。
   - **Drill-6B 组件级 loopback 302 + SHA-256 演练**：`status=passed`，范围明确为 `component-unit-current-code-not-old-0.3.0-binary`；真实 `324,693,792` B ZIP 流式下载，`manifestRedirectHits=1`、`manifestHits=1`、`zipHits=1`、`bytesZipServed=324,693,792`；staging 文件 `0600`、SHA-256 匹配、`updater-integrity.json` 末条为 `archive-integrity-verified`；当前编译 `ToplineUpdaterPill` SSR 含 `data-updater-pill="downloaded"` 且文本 `更新已就绪 v0.3.1`；`installActionInvoked=false`；服务关闭且 run 目录已清理。限制：仅同源 302 组件级证据，代码只做逐跳 URL 安全校验，不强制同源，也不是真实 `0.3.0` 二进制演练。证据：`h5a-runs/drill6b-loopback302-20261224T164051-43363.json`。
   - **Drill-6A**：按用户裁决跳过，未执行；聚合证据 `/private/tmp/sage-batch4-evidence/desktop-batch4-drills.json` 中 `drill6A` 保持 `status=not-run` 与 `null` 读数。
7. **证据晋级、离线众测包与交接目录**：
   - `promote-evidence.mjs --dmg packaging-sage/release/Sage-0.3.1-arm64.dmg --acceptance packaging-sage/staging/dmg-06-acceptance-0-3-1-20261225-0008/acceptance-result.json --replace` 退出 `0`；17 份证据写入 `docs/notes/implemented/packaging/evidence/8e8312d2292e4aaa385e8a475ce9678849ba4c6c53bc9a2092c8fd64c85a0b30-87a233f080f5e400/`，`current-release-manifest.json` 指向 `version=0.3.1`、`artifact=Sage-0.3.1-arm64.dmg`（466,494,045 B，SHA-256 `8e8312d2...`）、`source.commit=f6b4cb9c...`、`files=17`。晋级证据包含 `accept-dmg` 验收结果、三阶段 JSON 与截图、DMG 收据、公证收据、构建元数据与 Gatekeeper 截图。
   - `sanbao-v2-crowdtest-0.3.1.tar.gz`：`3,857,573` bytes，SHA-256 `651b03bfca6b587896f102f83a28811d57c70e9c7a0396b1484a392f0f640859`；构建摘要 `lockOffline=true`、`withBaselines=false`、`baselinePngCount=0`、`bundleBytes=3496695`、`htmlBytes=49719`、`fontCount=7`、`themedAvatarCount=265`、`fallbackAvatarCount=53`、`totalFiles=327`；tar 含 444 项（327 普通文件），0 个 `.map` / `__stitch_v2_png` / `._` 禁入条目；`index.html` 含 `<meta name="sage-app-version" content="0.3.1">`、`noindex, nofollow`，外链 `https?://` 计数 0；`harness.js` 含 `0.3.1`、`data-offline-locked` 分支且全包 `/Users/` 路径计数 0（与 `0.3.0` 相同，`harness.js` 内仍保留产品/第三方 URL 字符串常量）。
   - 交接目录 `/private/tmp/sage-ga-0.3.1-handoff/` 已归档 `Sage-0.3.1-arm64.dmg`、`Sage-0.3.1-mac.zip`、`latest-mac.json`、`sanbao-v2-crowdtest-0.3.1.tar.gz` 与 `ga-handoff-manifest.json`；`packaging-sage/staging`、`apps/sage-shell/dist/web-harness` 与临时挂载卷已清理。四制品摘要与上面第 4、7 项一致。
