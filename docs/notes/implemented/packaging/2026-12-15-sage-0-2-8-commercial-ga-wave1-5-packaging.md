---
title: Sage 0.2.8 发布批次升版、Stage 1–3 商业 GA、Wave 1–5 与 T1–T6 生产接线双公证打包及 DMG-06 验收记录
doc_type: note
module: packaging-sage
topic: sage-0-2-8-commercial-ga-wave1-5-release-packaging
status: stable
created: 2026-12-15
updated: 2026-12-15
owner: self
source: human+ai
---

# Sage 0.2.8 发布批次升版、Stage 1–3 商业 GA、Wave 1–5 与 T1–T6 生产接线双公证打包及 DMG-06 验收记录

- 日期：2026-12-15
- 决策：[ADR-0671](../../../adr/ADR-0671.md)
- 关联：[ADR-0670](../../../adr/ADR-0670.md)、[ADR-0666](../../../adr/ADR-0666.md)、[ADR-0664](../../../adr/ADR-0664.md)、[ADR-0663](../../../adr/ADR-0663.md)、[ADR-0662](../../../adr/ADR-0662.md)、[ADR-0665](../../../adr/ADR-0665.md)、[ADR-0660](../../../adr/ADR-0660.md)、[ADR-0646](../../../adr/ADR-0646.md)、[ADR-0539](../../../adr/ADR-0539.md)

## Problem

`0.2.7` 发布批次对应的冻结源提交 `03677a5413d65d5f73ea4b3cc0c699b46538a0b8` 早于 Stage 1–3 商业 GA（[ADR-0662](../../../adr/ADR-0662.md)–[ADR-0665](../../../adr/ADR-0665.md)）、Universal MCP Host Wave 1（[ADR-0661](../../../adr/ADR-0661.md)）、Wave 1–5 生产底座（[ADR-0666](../../../adr/ADR-0666.md)–[ADR-0670](../../../adr/ADR-0670.md)）与 post-Wave 5 收口 T1–T6（`e24fd3d67`..`701e756eb`）。这些改动已完成 `gate:full`（73/73）与 `gate:strict`（74/74 零跳过）验证。现按发布契约单调升版至 `0.2.8`（build `1`），执行双公证与 `DMG-06` 真机验收。

## Decision

1. **升版至 `0.2.8`（build `1`）**：同步更新 [product.json](../../../../packaging-sage/product.json)、[lib.mjs](../../../../packaging-sage/scripts/lib.mjs) 与 [README.md](../../../../packaging-sage/README.md)，维持 `com.lute.sage`、`arm64`、`distribution: "release"`、`developer-id` 与 `notarized: true`，原样保留 `0.2.7` 历史产物。
2. **两段式干净源冻结与双公证晋级**：先提交冻结源 `HEAD`，随后执行 `produce-inputs.sh --replace`、`assemble.sh --replace`（注入非机密生产 Logto OIDC 配置与 ADR-0663/0665 云端 URL 构建印章）、`sign.sh --execute`、`notarize.sh --app --execute`、`release-update-feed.sh --execute`、`dmg.sh --execute --replace`、`notarize.sh --dmg --execute`、`accept-dmg.mjs`（四阶段）与 `promote-evidence.mjs --replace`。
3. **本机安装隔离**：按 A2 边界，仅产出与验收 `Sage-0.2.8-arm64.dmg`、`Sage-0.2.8-mac.zip` 与 `latest-mac.json`，不覆盖 `/Applications/Sage.app`，亦不读取或改写用户日常数据根 `~/Library/Application Support/Sage`。

## Alternatives considered

- **原地覆写 `0.2.7` 工件**：否决。破坏既有 `0.2.7` 入库清单与 Apple 公证摘要唯一性。
- **跳过 `notarize.sh` 或不运行 `DMG-06` 实机验收**：否决。无法建立真实签章与 Gatekeeper `open` 启动证据链，且会触发 `sage-release-evidence` 门禁阻塞。

## Consequences

- `0.2.8` 双公证 DMG、Squirrel 更新源及实机验收证据替换 `0.2.7` 成为 [current-release-manifest.json](evidence/current-release-manifest.json) 最新权威发布基线。
- `/Applications/Sage.app`、`~/Library/Application Support/Sage` 与 `packaging-sage/release/Sage-0.2.7-*` 保持不变。

## Verification

1. **冻结源提交**：`b66ad7413fc0b58411cbf4a5a7307515a8e8db66`（在 `c5e155b46` 升版提交后补齐 ADR-0672 remint 就绪标记修复；`relevantTrackedWorktreeClean: true`）。
2. **验收期兼容修复**：
   - [ADR-0672](../../../adr/ADR-0672.md)（`b66ad7413`）：打包态 remint lineage 重启保留 `sage shell: bundled profile existing` 就绪标记，修复首次 `accept-dmg` restart 判据；新增 `generation-remint.spec.ts` 用例。
   - `10f3d2289`：`promote-evidence.mjs` 与 `sage-release-evidence.mjs` 接受 ADR-0663/0665 写入 `sage-build.json` 的可选 URL 字段（`updateFeedUrl`、`cloudCommerceBaseUrl`、`cloudCommerceWebsiteUrl`、`cloudStoreMcpUrl`）并在晋级证据 `sage-build.json` 中保留；未知字段仍拒绝。
3. **双公证**：`Sage.app` 提交 `eaa837a8-9aec-446c-8177-989c408019f9`（`Accepted`、`stapledAt: 2026-12-15T07:51:07.778Z`）；`Sage-0.2.8-arm64.dmg` 提交 `fce16059-68d9-4f93-ba40-d7bb71c75010`（`Accepted`、`stapledAt: 2026-12-15T08:06:15.342Z`）；`spctl` 返回 `accepted`、`source=Notarized Developer ID`（`Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`）。
4. **产物摘要**：DMG `639,994,794` bytes，`sha256: 9653f89154318b3ceb18b2e4ce662fb163c46608cf28ec3e201c07ac6d49e324`；`Sage-0.2.8-mac.zip` `471,921,434` bytes，`sha256: 6e16a4ef4e978af3f0fc4a786e4971b161b2d64271927ec0b9b7d8d61c022bca`；`latest-mac.json`（`url: https://sagegogo.com/releases/Sage-0.2.8-mac.zip`、`version: 0.2.8`、`sha256: 6e16a4ef4e978af3f0fc4a786e4971b161b2d64271927ec0b9b7d8d61c022bca`）。
5. **`DMG-06` 验收**：`accept-dmg.mjs` `passed: true`（`firstLaunch` fresh root 首启、`restart` 同根冷重启、`knowledge` 知识中心与窄视口、`gatekeeper` LaunchServices `open` 启动均通过；12 张视口截图与清理断言全部达标，证据目录 `packaging-sage/staging/dmg-06-acceptance-0-2-8-20261215-1606-v2`）。
6. **证据晋级**：`promote-evidence.mjs --replace` 晋级至 [current-release-manifest.json](evidence/current-release-manifest.json) 与目录 `docs/notes/implemented/packaging/evidence/9653f89154318b3ceb18b2e4ce662fb163c46608cf28ec3e201c07ac6d49e324-c8d3425f34112e18/`；`0.2.7` 历史产物未改动。
7. **未变更项**：未替换 `/Applications/Sage.app`，亦未触发或修改 `~/Library/Application Support/Sage` 日常数据根；变更仅限 `packaging-sage/release/`、`packaging-sage/staging/` 与被晋级证据目录。
8. **最终严格门禁**：在最终发布提交 `736d8227b3e84916a29f481ea17737ce762d14d8` 执行 `CI=1 node scripts/gate.mjs --scope sage --mode full --require-no-skip` 通过 **74/74**（`skipped=0`、`failed=0`、objects `1195/1195`；`sage-shell-quality`、`sage-idle-render` `productFrames=0`、`sage-release-evidence`、`bundle-footprint`、`zero-telemetry` 与 `sage-release-worktree-clean` 全绿）。

