---
title: Sage 0.2.6 发布批次升版、生产根封印真机验收与双公证证据晋级记录
doc_type: note
module: packaging-sage
topic: sage-0-2-6-release-packaging-and-root-seal-acceptance
status: stable
created: 2026-12-08
updated: 2026-12-08
owner: self
source: human+ai
---

# Sage 0.2.6 发布批次升版、生产根封印真机验收与双公证证据晋级记录

- 日期：2026-12-08
- 决策：[ADR-0646](../../../adr/ADR-0646.md)
- 关联：[ADR-0645](../../../adr/ADR-0645.md)、[ADR-0644](../../../adr/ADR-0644.md)、[ADR-0643](../../../adr/ADR-0643.md)、[ADR-0543](../../../adr/ADR-0543.md)、[ADR-0539](../../../adr/ADR-0539.md)

## Problem

`0.2.5` 发布批次的冻结源码提交早于 [ADR-0645](../../../adr/ADR-0645.md) 合入。为使生产出货的 `Sage.app` 与 DMG 真实搭载 `BR-78` `enforcePackagedSeal=true` 启动 `safeStorage` 往返密封/解封核验以及 `BR-76` 旧未绑定数据根 Host 前交互归属迁移确认流，并在真实 Developer ID + Apple Notarization + `DMG-06` 验收链上完成空根首启密封与同根重启解封的端到端实证，需按版本单调递增契约发布 `0.2.6`。

## Decision

1. **升版至 `0.2.6`（build `1`）**：同步更新 [product.json](../../../../packaging-sage/product.json)、[lib.mjs](../../../../packaging-sage/scripts/lib.mjs) 与 [README.md](../../../../packaging-sage/README.md)，保持 `com.lute.sage`、`arm64`、`distribution: "release"`、`developer-id` 与 `notarized: true`。
2. **两段式干净源冻结与双公证晋级**：先提交冻结源 `HEAD`（`relevantTrackedWorktreeClean: true`），再执行 `produce-inputs.sh --replace`、`assemble.sh --replace`、`sign.sh --execute`、`notarize.sh --app --execute`、`release-update-feed.sh --execute`、`dmg.sh --execute`、`notarize.sh --dmg --execute`、`accept-dmg.mjs` 与 `promote-evidence.mjs --replace`。
3. **装机边界**：将公证版 `0.2.6` 原子安装至 `/Applications/Sage.app` 并执行 `codesign` 与 `spctl` 校验；严格遵守 [ADR-0543](../../../adr/ADR-0543.md) D4，不在无人值守脚本中替用户点击确认迁移 `~/Library/Application Support/Sage` 日常数据根。

## Alternatives considered

- **不升版仅在开发构建验证 `ADR-0645`**：否决。未签名开发构建按设计返回 `deferred` 以避免未签名 Electron 钥匙串弹窗，只有 Developer ID 签名并公证的打包产物才能在 `DMG-06` 中走通真实 `Sage Safe Storage` 钥匙串密封与解封全链。
- **装机后自动启动 `/Applications/Sage.app` 并自动批准日常根迁移**：否决。违反 `BR-60`「真实旧根迁移逐次由保管人签认、不由自动化代签」约束。

## Consequences

- `0.2.6` 双公证 DMG、Squirrel 更新包及入库证据链替换 `0.2.5` 成为 [current-release-manifest.json](evidence/current-release-manifest.json) 最新权威发布基线。
- 装机 `/Applications/Sage.app` 升级至 `0.2.6`，首次由用户打开既有日常根时将呈现三选一归属维护确认框。

## Verification

1. **冻结源提交**：`bdc073b7bb8b7ebb1f3a1d836097cc04cde83477`（`relevantTrackedWorktreeClean: true`）。
2. **双公证**：`Sage.app` 提交 `bb5b9420-91ff-44c2-979c-685e915c81bc`、`Sage-0.2.6-arm64.dmg` 提交 `981264e8-81d0-483c-ae1b-7e808d797673`，均 `Accepted` 并装订；`spctl` 返回 `accepted`、`source=Notarized Developer ID`。
3. **产物摘要**：DMG `655,706,505` bytes，`sha256: 8fe2ff47d95c136af67c00f97ed340122eee3a615f6728d17ec9fbea154c80ea`；`Sage-0.2.6-mac.zip` 与 `latest-mac.json` 由 `release-update-feed.sh --execute` 写出（`latest-mac.json` `sha256=2aee509a80f6eaecd15cbdc2a6f66cefb0e8812942500530b942d58408e4a1a6`）。
4. **`DMG-06` 验收**：`accept-dmg.mjs` `passed: true`；全新 `SAGE_ROOT` 首启后实测 `root-owner.json` 以 `0600` 落盘（199 字节），同根重启与 Gatekeeper `open` 启动通过。
5. **证据晋级**：`promote-evidence.mjs --replace` 晋级至 [current-release-manifest.json](evidence/current-release-manifest.json) 与目录 `evidence/8fe2ff47d95c136af67c00f97ed340122eee3a615f6728d17ec9fbea154c80ea-3d5dd6d3b9640f58/`；`docs/specs/2026-09-27-sanbao-to-sage-ui-state-map.json` 27 处 `live-readings` 引用同步。
6. **未验证项**：`/Applications/Sage.app` 装机替换尚未执行；日常数据根的三选一迁移确认框须由用户前台操作。
