---
title: Sage 0.2.9 发布批次升版、根锁残留分类与 relaunch 退出守卫修复双公证打包及 DMG-06 验收记录
doc_type: note
module: packaging-sage
topic: sage-0-2-9-root-lock-recovery-release-packaging
status: stable
created: 2026-12-15
updated: 2026-12-15
owner: self
source: human+ai
---

# Sage 0.2.9 发布批次升版、根锁残留分类与 relaunch 退出守卫修复双公证打包及 DMG-06 验收记录

- 日期：2026-12-15
- 决策：[ADR-0674](../../../adr/ADR-0674.md)
- 关联：[ADR-0673](../../../adr/ADR-0673.md)、[ADR-0671](../../../adr/ADR-0671.md)、[ADR-0670](../../../adr/ADR-0670.md)、[ADR-0665](../../../adr/ADR-0665.md)、[ADR-0660](../../../adr/ADR-0660.md)、[ADR-0646](../../../adr/ADR-0646.md)、[ADR-0539](../../../adr/ADR-0539.md)

## Problem

`0.2.8` 官方 DMG 的冻结源 `b66ad7413` 早于 [ADR-0673](../../../adr/ADR-0673.md)（提交 `ffd9cf494`）：死 PID 残留 `root-lock.json` 会误报 `busy（pid X）`，且启动期/恢复/更新/安全模式等 `relaunch` 路径缺少根锁释放确认。需要按发布契约单调升版至 `0.2.9`（build `1`），将修复打入双公证 DMG 并完成 `DMG-06` 验收。

## Decision

1. **升版至 `0.2.9`（build `1`）**：同步更新 [product.json](../../../../packaging-sage/product.json)、[lib.mjs](../../../../packaging-sage/scripts/lib.mjs) 与 [README.md](../../../../packaging-sage/README.md)，维持 `com.lute.sage`、`arm64`、`distribution: "release"`、`developer-id` 与 `notarized: true`，原样保留 `0.2.8` 历史产物。
2. **两段式干净源冻结与双公证晋级**：先提交冻结源 `HEAD`（包含 ADR-0673 与 `ffd9cf494` 根锁修复），随后执行 `produce-inputs.sh --replace`、`assemble.sh --replace`（注入非机密生产 Logto OIDC 配置与 ADR-0663/0665 云端 URL 构建印章）、`sign.sh --execute`、`notarize.sh --app --execute --replace`、`release-update-feed.sh --execute --replace`、`dmg.sh --execute --replace`、`notarize.sh --dmg --execute --replace`、`accept-dmg.mjs`（四阶段）与 `promote-evidence.mjs --replace`。
3. **本机安装隔离**：按 A2 边界，仅产出与验收 `Sage-0.2.9-arm64.dmg`、`Sage-0.2.9-mac.zip` 与 `latest-mac.json`，不覆盖 `/Applications/Sage.app`，亦不读取或改写用户日常数据根 `~/Library/Application Support/Sage`。

## Alternatives considered

- **原地覆写 `0.2.8` 工件**：否决。破坏既有 `0.2.8` 入库清单与 Apple 公证摘要唯一性。
- **只推源码不重新打包**：否决。安装用户仍运行旧根锁逻辑。
- **跳过 `notarize.sh` 或不运行 `DMG-06` 真机验收**：否决。无法建立真实签章与 Gatekeeper `open` 启动证据链，且会触发 `sage-release-evidence` 门禁阻塞。

## Consequences

- `0.2.9` 双公证 DMG、Squirrel 更新源及实机验收证据替换 `0.2.8` 成为 [current-release-manifest.json](evidence/current-release-manifest.json) 最新权威发布基线。
- `/Applications/Sage.app`、`~/Library/Application Support/Sage` 与 `packaging-sage/release/Sage-0.2.8-*` 保持不变。

## Verification

- 干净冻结源提交：`56b36d2df1048cae625a65adbe503000ab6761ed`（包含 `ffd9cf494` ADR-0673 根锁修复、审查加固提交与 `1ff26db76` 升版）；`sage-build.json` 记录 `version=0.2.9`、`build=1`、`source.relevantTrackedWorktreeClean=true`、`cloudCommerceBaseUrl=https://sagegogo.com`、`cloudCommerceWebsiteUrl=https://sagegogo.com`、`cloudStoreMcpUrl=https://store.sagegogo.com/mcp/v1`、`updateFeedUrl=https://sagegogo.com/releases/latest-mac.json`。
- 构建与装配：`(cd apps/sage-shell && pnpm run build)` 退出码 0；`CI=1 bash packaging-sage/produce-inputs.sh --replace` 退出码 0；`bash packaging-sage/assemble.sh --app-runtime packaging-sage/staging/input/app-runtime --profile-template packaging-sage/staging/input/profile-template --output packaging-sage/staging/Sage.app --replace` 退出码 0。
- Developer ID 签名：`bash packaging-sage/sign.sh --app packaging-sage/staging/Sage.app --execute --identity-sha256 9DE5A8E61BF417997A5FD4A62CF3417A4E92492C39B699390156B624545D62E9` 退出码 0，signer 为 `Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`（sha256 `9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`）。
- 双目标公证与 staple：
  - `.app`：submission `714a8543-33ed-4ea0-a07a-663a15031658`，Status `Accepted`，stapledAt `2026-12-15T12:01:13.558Z`，targetSha256 `20e52f60f8feeb80e3c855e6860aa99c0be880c6f0d2854096e0d9a599f97a30`（`packaging-sage/staging/Sage.app.notarization-receipt.json`）。
  - `.dmg`：submission `0d8eaea7-bb37-4341-882d-8942b6f028ae`，Status `Accepted`，stapledAt `2026-12-15T12:19:33.694Z`，targetSha256 `5fc278b3eff2684b3fb65b0b8290ed52e91d48e29cd466709d0d52c9787e2652`（`packaging-sage/release/Sage-0.2.9-arm64.dmg.notarization-receipt.json`）。
- 产物摘要：
  - `packaging-sage/release/Sage-0.2.9-arm64.dmg`：657464541 bytes，sha256 `5fc278b3eff2684b3fb65b0b8290ed52e91d48e29cd466709d0d52c9787e2652`。
  - `packaging-sage/release/Sage-0.2.9-mac.zip`：471928545 bytes，sha256 `53f07e80ce3014818f821817f20b881c607c9657361e9596717242f8b510fd0a`。
  - `packaging-sage/release/latest-mac.json`：642 bytes，sha256 `c48cdcddd29f9645608e2a29e27a2e7da80964e1dc4d783ba103487c2b429b10`，`version=0.2.9`，url `https://sagegogo.com/releases/Sage-0.2.9-mac.zip`，zip sha256 一致。
- DMG-06 验收：`node packaging-sage/scripts/accept-dmg.mjs --dmg packaging-sage/release/Sage-0.2.9-arm64.dmg --evidence packaging-sage/staging/dmg-06-acceptance-0-2-9-20261215-2019 --expect-source-commit 56b36d2df1048cae625a65adbe503000ab6761ed` 退出码 0，`passed=true`，firstLaunch/restart/knowledge/gatekeeper 四阶段 ready，`spctl` 为 `accepted / source=Notarized Developer ID`，`stapledTargets=["app","dmg"]`，`cleanup.*` 全部为 `true`。
- 证据晋级：`node packaging-sage/scripts/promote-evidence.mjs --dmg packaging-sage/release/Sage-0.2.9-arm64.dmg --acceptance packaging-sage/staging/dmg-06-acceptance-0-2-9-20261215-2019/acceptance-result.json --replace` 退出码 0，写入 `docs/notes/implemented/packaging/evidence/5fc278b3eff2684b3fb65b0b8290ed52e91d48e29cd466709d0d52c9787e2652-4ae947a72f31aa7a/` 并更新 `current-release-manifest.json`（source commit `56b36d2df1048cae625a65adbe503000ab6761ed`、appTreeSha256 `20e52f60f8feeb80e3c855e6860aa99c0be880c6f0d2854096e0d9a599f97a30`）。
- 本机隔离：按 A2 边界仅写入 `packaging-sage/staging/` 与 `packaging-sage/release/`；未覆盖 `/Applications/Sage.app`，未读写用户日常数据根 `~/Library/Application Support/Sage`，`packaging-sage/release/Sage-0.2.8-*` 历史产物保留。
