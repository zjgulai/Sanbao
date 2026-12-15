---
title: Sage 0.2.10 发布批次升版、根门禁隔离与 O01/O10 判据修订双公证打包及矩阵复验记录
doc_type: note
module: packaging-sage
topic: sage-0-2-10-root-gate-o-criteria-release-packaging
status: stable
created: 2026-12-15
updated: 2026-12-15
owner: self
source: human+ai
---

# Sage 0.2.10 发布批次升版、根门禁隔离与 O01/O10 判据修订双公证打包及矩阵复验记录

- 日期：2026-12-15
- 决策：[ADR-0678](../../../adr/ADR-0678.md)
- 关联：[ADR-0675](../../../adr/ADR-0675.md)、[ADR-0676](../../../adr/ADR-0676.md)、[ADR-0677](../../../adr/ADR-0677.md)、[ADR-0674](../../../adr/ADR-0674.md)、[ADR-0539](../../../adr/ADR-0539.md)
- 判据收口记录：[O01/O10 与 BR-54–60 收口](../../../notes/implemented/security/2026-12-15-o01-o10-layered-criteria-and-br54-60-closure.md)

## Problem

`0.2.9` 发布产物早于 [ADR-0675](../../../adr/ADR-0675.md) 与 [ADR-0677](../../../adr/ADR-0677.md) 的启动根门禁前 Electron 隔离修复，且早于 [ADR-0676](../../../adr/ADR-0676.md) 修订的 `O01`/`O10` 两层判据。用户授权安排下一签名构建复验根归属矩阵与旧根零写入边界；按发布契约需单调升版至 `0.2.10`（build `1`），完成双公证与 `DMG-06` 真机验收，同时保留 `0.2.9` 历史产物。

## Decision

1. **升版至 `0.2.10`（build `1`）**：同步更新 [product.json](../../../../packaging-sage/product.json)、[lib.mjs](../../../../packaging-sage/scripts/lib.mjs) 与 [README.md](../../../../packaging-sage/README.md)，维持 `com.lute.sage`、`arm64`、`distribution: "release"`、`developer-id` 与 `notarized: true`，保留 `packaging-sage/release/` 下 `0.2.9` 及更早产物。
2. **两段式干净源冻结与双公证晋级**：先提交冻结源 `HEAD`（包含 ADR-0675/0676/0677、0.2.10 升版与矩阵脚本更新），随后执行 `produce-inputs.sh --replace`、`assemble.sh --replace`（注入非机密生产 Logto OIDC 配置与云端 URL 构建印章）、`sign.sh --execute`、`notarize.sh --app --execute --replace`、`release-update-feed.sh --execute --replace`、`dmg.sh --execute --replace`、`notarize.sh --dmg --execute --replace`、`accept-dmg.mjs`（四阶段）与 `promote-evidence.mjs --replace`。
3. **签名 App 矩阵复验**：在 0.2.10 `Sage.app` 上运行 `scripts/acceptance/root-ownership-matrix.mjs --expect-source-commit <冻结提交>`，记录陈旧/畸形锁零 delta、篡改 owner/旧未绑定根仅持有 `root-lock.json`、未登录业务拒绝 CDP 探针（bootstrap/state/send/vault/configs）以及 O01–O22 状态。
4. **本机安装隔离**：按 A2 边界仅写入 `packaging-sage/staging/` 与 `packaging-sage/release/`，仅产出与验收 `Sage-0.2.10-arm64.dmg`、`Sage-0.2.10-mac.zip` 与 `latest-mac.json`，不覆盖 `/Applications/Sage.app`，不读写用户日常数据根 `~/Library/Application Support/Sage`，不修改或删除 Keychain item。

## Alternatives considered

- **原地覆写 `0.2.9` 工件**：否决；破坏既有 `0.2.9` 入库清单与 Apple 公证摘要唯一性。
- **只推源码不重新打包**：否决；安装用户仍运行缺少根门禁隔离修复的旧产物。
- **跳过矩阵复验只用 `DMG-06`**：否决；`DMG-06` 不覆盖陈旧/畸形锁、篡改 owner、旧未绑定根与未登录业务拒绝证据。

## Consequences

- `0.2.10` 双公证 DMG、Squirrel 更新源及实机验收证据替换 `0.2.9` 成为 [current-release-manifest.json](evidence/current-release-manifest.json) 最新权威发布基线。
- `/Applications/Sage.app`、`~/Library/Application Support/Sage` 与 `packaging-sage/release/Sage-0.2.9-*` 保持不变。
- 待构建/公证/验收完成后回填实际提交哈希、公证 submission、产物哈希与矩阵结果。

## Verification

- 待 0.2.10 冻结提交、构建、双公证、`DMG-06` 验收、证据晋级与签名矩阵完成后回填真实输出。
