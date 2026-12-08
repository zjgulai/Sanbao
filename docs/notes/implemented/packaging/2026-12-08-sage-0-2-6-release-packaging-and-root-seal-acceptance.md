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
