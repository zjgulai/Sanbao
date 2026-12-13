---
title: Sage 0.2.7 发布批次升版、Stitch 2.7 与 v1.3 全壳换代双公证打包及 DMG-06 验收记录
doc_type: note
module: packaging-sage
topic: sage-0-2-7-stitch-27-v13-release-packaging
status: stable
created: 2026-12-14
updated: 2026-12-14
owner: self
source: human+ai
---

# Sage 0.2.7 发布批次升版、Stitch 2.7 与 v1.3 全壳换代双公证打包及 DMG-06 验收记录

- 日期：2026-12-14
- 决策：[ADR-0660](../../../adr/ADR-0660.md)
- 关联：[ADR-0659](../../../adr/ADR-0659.md)、[ADR-0658](../../../adr/ADR-0658.md)、[ADR-0653](../../../adr/ADR-0653.md)、[ADR-0652](../../../adr/ADR-0652.md)、[ADR-0646](../../../adr/ADR-0646.md)、[ADR-0539](../../../adr/ADR-0539.md)

## Problem

`0.2.6` 出货产物滞后于 `feat/wave0-foundation` 主线已完成并通过严格门禁的 Stitch SageOS 2.7 全壳换代与 `v1.3` 单期全量功能对齐（Wave S1–S7E）。同时，在升级发布前需修正知识中心三页签与窄视口兼容：`desktop-live-check.mjs` 中知识中心页签断言仍停留在两页签旧值、`.sg-segmented` 与 `.knowledge-topbar-tools input` 在 `320px` 视口存在横向溢出风险、以及 Electron 窗口后台失焦（`relatedTarget === null`）会误关 `#sage-account-menu`。现按 [ADR-0626](../../../adr/ADR-0626.md) 与 [ADR-0646](../../../adr/ADR-0646.md) 发布契约单调升版至 `0.2.7`，执行双公证与 `DMG-06` 真机验收。

## Decision

1. **升版至 `0.2.7`（build `1`）**：同步更新 [product.json](../../../../packaging-sage/product.json)、[lib.mjs](../../../../packaging-sage/scripts/lib.mjs) 与 [README.md](../../../../packaging-sage/README.md)，维持 `com.lute.sage`、`arm64`、`distribution: "release"`、`developer-id` 与 `notarized: true`，原样保留 `0.2.6` 历史产物。
2. **两段式干净源冻结与双公证晋级**：先提交冻结源 `HEAD`（含知识中心三页签实时验收基线、`320px` 分段器换行、`.knowledge-topbar-tools input` 约束与 `#sage-account-menu` 失焦守卫），随后执行 `produce-inputs.sh --replace`、`assemble.sh --replace`（注入非机密生产 Logto OIDC 配置）、`sign.sh --execute`、`notarize.sh --app --execute`、`release-update-feed.sh --execute`、`dmg.sh --execute --replace`、`notarize.sh --dmg --execute`、`accept-dmg.mjs`（四阶段）与 `promote-evidence.mjs --replace`。
3. **本机安装隔离**：按用户确认的 A2 边界，仅产出与验收 `Sage-0.2.7-arm64.dmg`、`Sage-0.2.7-mac.zip` 与 `latest-mac.json`，不覆盖 `/Applications/Sage.app`，亦不读取或改写用户日常数据根 `~/Library/Application Support/Sage`。

## Alternatives considered

- **原地覆写 `0.2.6` 工件**：否决。破坏既有 `0.2.6` 入库清单与 Apple 公证摘要唯一性。
- **跳过 `notarize.sh` 或不运行 `DMG-06` 实机验收**：否决。无法建立真实签章与 Gatekeeper `open` 启动证据链，且会触发 `sage-release-evidence` 门禁阻塞。

## Consequences

- `0.2.7` 双公证 DMG、Squirrel 更新源及实机验收证据替换 `0.2.6` 成为 [current-release-manifest.json](evidence/current-release-manifest.json) 最新权威发布基线。
- `/Applications/Sage.app`、`~/Library/Application Support/Sage` 与 `packaging-sage/release/Sage-0.2.6-*` 保持不变。

## Verification

1. **冻结源提交**：`03677a5413d65d5f73ea4b3cc0c699b46538a0b8`（`relevantTrackedWorktreeClean: true`）。
2. **双公证**：`Sage.app` 提交 `9a2edef9-2326-49c5-80cf-81f429f0a279`（`Accepted`、`stapledAt: 2026-12-13T20:43:23.538Z`、`app.treeSha256: ac5534eee1b441010467b4e6ae4295eea5c2ed6459edcd4955716d85d7c0ca99`）；`Sage-0.2.7-arm64.dmg` 提交 `4789bccf-1335-4409-aa89-a870cc2626c5`（`Accepted`、`stapledAt: 2026-12-13T21:00:33.751Z`）；`spctl` 返回 `accepted`、`source=Notarized Developer ID`（`Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`）。
3. **产物摘要**：DMG `645,922,383` bytes，`sha256: 8d94eecd0a51d501b7a90c19e5cf31d92f3e99c2c1623a7f1b8122f86d034c09`；`Sage-0.2.7-mac.zip` `471,562,982` bytes，`sha256: 78078ef449299be2ae06c4511d2ad3d8146f70b2c81aee3015fcb353cbaa9390`；`latest-mac.json`（`url: https://sagegogo.com/releases/Sage-0.2.7-mac.zip`、`version: 0.2.7`、`sha256: 8eb95c2ec4be31d54108b9d77adc9c9d33e2e18d0b391e051d35411b447efa01`）。
4. **`DMG-06` 验收**：`accept-dmg.mjs` `passed: true`（`firstLaunch` 全新空根首启、`restart` 同根冷重启、`knowledge` 知识中心与窄视口、`gatekeeper` 通过 LaunchServices `open` 启动均通过，12 张视口截图与清理断言全部达标）。
5. **证据晋级**：`promote-evidence.mjs --replace` 晋级至 [current-release-manifest.json](evidence/current-release-manifest.json) 与目录 `evidence/8d94eecd0a51d501b7a90c19e5cf31d92f3e99c2c1623a7f1b8122f86d034c09-e32743470518816c/`；`packaging-sage/release/` 下 `0.2.6` 历史产物未改动。
6. **未变更项（按 A2 边界）**：未替换 `/Applications/Sage.app`，亦未触发或改写 `~/Library/Application Support/Sage` 日常数据根。
