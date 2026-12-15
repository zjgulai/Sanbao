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

- 干净冻结源提交：`d76a83cc2e3a2acbc4dcb0e790ab0f8f5a06913a`（包含 ADR-0675/0676/0677、0.2.10 升版、O01/O10 两层判据修订、BR-54–60 收口与隔离 gate 修复）；`sage-build.json` 记录 `version=0.2.10`、`build=1`、`source.relevantTrackedWorktreeClean=true`、`cloudCommerceBaseUrl=https://sagegogo.com`、`cloudCommerceWebsiteUrl=https://sagegogo.com`、`cloudStoreMcpUrl=https://store.sagegogo.com/mcp/v1`、`updateFeedUrl=https://sagegogo.com/releases/latest-mac.json`。
- 构建与装配：`pnpm --dir apps/sage-shell run build` 退出码 0；`CI=1 bash packaging-sage/produce-inputs.sh --replace` 退出码 0；`bash packaging-sage/assemble.sh --app-runtime packaging-sage/staging/input/app-runtime --profile-template packaging-sage/staging/input/profile-template --output packaging-sage/staging/Sage.app --replace` 退出码 0。
- Developer ID 签名：`bash packaging-sage/sign.sh --app packaging-sage/staging/Sage.app --execute --identity-sha256 9DE5A8E61BF417997A5FD4A62CF3417A4E92492C39B699390156B624545D62E9` 退出码 0，signer 为 `Developer ID Application: Shenzhen Zhongmiao Zhimen Technology Co., Ltd. (KUCMBTLGS8)`（sha256 `9de5a8e61bf417997a5fd4a62cf3417a4e92492c39b699390156b624545d62e9`）。
- 双目标公证与 staple：
  - `.app`：submission `dfd5aa48-039a-47bb-928a-3c478d7c2499`，Status `Accepted`，stapledAt `2026-12-15T14:54:34.815Z`，targetSha256 `f36039d8fcc6206a1a20e891aae51ababa8be70f2e7c1297f9f222e591f5cf2d`（`packaging-sage/staging/Sage.app.notarization-receipt.json`）。
  - `.dmg`：submission `7b3e440f-bc01-41c9-9bb7-8add342fdb94`，Status `Accepted`，stapledAt `2026-12-15T15:14:29.068Z`，targetSha256 `8959ee153f0b69529dc0faf7d32d2eebf3aa34ff6cbc090ea7a9e151a4b6617e`（`packaging-sage/release/Sage-0.2.10-arm64.dmg.notarization-receipt.json`）。
- 产物摘要：
  - `packaging-sage/release/Sage-0.2.10-arm64.dmg`：652496808 bytes，sha256 `8959ee153f0b69529dc0faf7d32d2eebf3aa34ff6cbc090ea7a9e151a4b6617e`。
  - `packaging-sage/release/Sage-0.2.10-mac.zip`：471929588 bytes，sha256 `2cb47ce2a41eaaa3e960671f2715c70ec10d3f7cb4af81c6a9723b2ef007610c`。
  - `packaging-sage/release/latest-mac.json`：650 bytes，sha256 `20e505bae6c6a99124c781eba5031d827c4bec4183d75c5f8e5815ac9db62211`，`version=0.2.10`，url `https://sagegogo.com/releases/Sage-0.2.10-mac.zip`，zip sha256 一致。
- DMG-06 验收：`node packaging-sage/scripts/accept-dmg.mjs --dmg packaging-sage/release/Sage-0.2.10-arm64.dmg --evidence packaging-sage/staging/dmg-06-acceptance-0-2-10-20261215-2314 --expect-source-commit d76a83cc2e3a2acbc4dcb0e790ab0f8f5a06913a` 退出码 0，`passed=true`，firstLaunch/restart/knowledge/gatekeeper 四阶段 ready，`spctl` 为 `accepted / source=Notarized Developer ID`，`stapledTargets=["app","dmg"]`，`cleanup.*` 全部为 `true`。
- 证据晋级：`node packaging-sage/scripts/promote-evidence.mjs --dmg packaging-sage/release/Sage-0.2.10-arm64.dmg --acceptance packaging-sage/staging/dmg-06-acceptance-0-2-10-20261215-2314/acceptance-result.json --replace` 退出码 0，写入 `docs/notes/implemented/packaging/evidence/8959ee153f0b69529dc0faf7d32d2eebf3aa34ff6cbc090ea7a9e151a4b6617e-176cb812411e497f/` 并更新 `current-release-manifest.json`（source commit `d76a83cc2e3a2acbc4dcb0e790ab0f8f5a06913a`、appTreeSha256 `f36039d8fcc6206a1a20e891aae51ababa8be70f2e7c1297f9f222e591f5cf2d`）。
- 签名 App 矩阵复验：`node scripts/acceptance/root-ownership-matrix.mjs --app packaging-sage/staging/Sage.app --out docs/evidence/2026-12-15-signed-0-2-10-root-ownership-matrix.json --expect-source-commit d76a83cc2e3a2acbc4dcb0e790ab0f8f5a06913a` 退出码 0；`summary={verified:6, partial:16, gap:0}`；`preLockZeroWriteGap.observed=false`（stale/malformed 0 delta；tampered/legacy 弹窗期间仅持有 `root-lock.json`，零目录/会话写入）；`signedOutBusinessGate.businessDenied=true`（bootstrap signed-out，state/send 返回 identity-refresh-unavailable，无 session-vault/业务配置落盘）；`O01`、`O02`、`O04`、`O07`、`O09`、`O15` verified。
- 本机隔离：按 A2 边界仅写入 `packaging-sage/staging/` 与 `packaging-sage/release/`；未覆盖 `/Applications/Sage.app`，未读写用户日常数据根 `~/Library/Application Support/Sage`，未改动 Keychain 项；`packaging-sage/release/Sage-0.2.9-*` 历史产物保留。
