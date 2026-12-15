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

- 冻结源提交与双公证流水线待执行后回填：冻结提交 SHA、Apple `.app`/`.dmg` 公证 `submissionId`、`Sage-0.2.8-arm64.dmg` 与 `Sage-0.2.8-mac.zip` SHA-256、`latest-mac.json`、四阶段 `DMG-06` 验收结果、`promote-evidence` 目录与最终门禁读数。
