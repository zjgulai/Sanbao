---
title: BR-69/70/73/75 复核与 0.2.8 签名 App 根归属证据盘点
doc_type: note
module: security
topic: br69-70-73-75-review-and-o-matrix-status
status: stable
created: 2026-12-15
updated: 2026-12-15
owner: self
source: human+ai
---

# BR-69/70/73/75 复核与 0.2.8 签名 App 根归属证据盘点

- 日期：2026-12-15
- 关联：[ADR-0543](../../../adr/ADR-0543.md)、[ADR-0645](../../../adr/ADR-0645.md)、[ADR-0671](../../../adr/ADR-0671.md)、[ADR-0672](../../../adr/ADR-0672.md)
- 票据：[BR-69/70/73/75](../../../plans/2026-11-26-sage-root-ownership-tickets.md)
- 既有签名证据：[0.2.5 根归属验证](../../../evidence/2026-12-08-signed-0-2-5-root-ownership-verification.json)、[BR-76/78 启动迁移与根封印验证](../../../evidence/2026-12-08-br76-br78-startup-migration-seal-verification.json)

## Problem

用户于 2026-12-15 授权按推荐路径先复核 `BR-69/70/73/75` 与签名 App `O01–O22` 逐项取证，以形成解除 `BR-03 / BC-18` 的最短路径；同时 `BR-47/48/49` 按推荐维持 `decision-blocked`（`BC-19` 云端计费未上线）。

## Decision

1. **BR-69/70/73/75 复核**：在最终发布提交 `736d8227b3e84916a29f481ea17737ce762d14d8` 上复跑 16 个根归属/生命周期/权限定向 spec，**103/103 通过**：`root-lock`、`root-lock-cross-process`、`root-owner`、`root-owner-bootstrap`、`root-drain`、`quit-drain`、`host-stop`、`bc18-root-ownership-wiring`、`root-startup-gate`、`root-migration`、`root-eligibility`、`root-identity`、`device-auth-facade`、`bootstrap-routes`、`quit-guard`、`fresh-root-policy-absent`。
2. **最终严格门禁**：`CI=1 node scripts/gate.mjs --scope sage --mode full --require-no-skip` 在 `736d8227b` 通过 **74/74**（`skipped=0`、`failed=0`、objects `1195/1195`）；`sage-release-worktree-clean`、`sage-release-evidence`、`sage-shell-quality`、`sage-idle-render`（`productFrames=0`）、`bundle-footprint`、`zero-telemetry` 全部 pass。
3. **0.2.8 签名 App 验收证据**：0.2.8 双公证 `Sage.app` / `Sage-0.2.8-arm64.dmg`（source commit `b66ad7413`）的 `DMG-06` 四阶段验收 `passed=true`（`firstLaunch` / `restart` / `knowledge` / `gatekeeper`）；验收隔离根 `root-owner.json` 为 `0600`、`schemaVersion=sage.root-owner.v1`、`mode=formal`、`sealedIdentity` 长度 68 且无明文主体；退出后 `root-lock.json` 已清理。该证据已晋级至 [current-release-manifest.json](../packaging/evidence/current-release-manifest.json)。
4. **历史签名矩阵与剩余项**：既有 0.2.5 签名 App 证据（`docs/evidence/2026-12-08-signed-0-2-5-root-ownership-verification.json`）记录了 `O02–O22` 的多数场景；`O01/O14/O20` 由当前单元/集成测试覆盖（如 `root-startup-gate.spec.ts`、`device-auth-facade.spec.ts`、根归属身份/策略测试）。**尚未完成**：与 0.2.8 同版本的 `O01–O22` 全矩阵逐项签名 App 取证记录。`BR-54–60` 前置票据仍按 [billing 准入门禁](../../../../scripts/gates/billing-desktop-reuse-admission.mjs) 保持 `blocked`，因此 `BR-69/70/73/75` 与 `BR-03` 状态继续诚实保持 `blocked`，不提前翻绿。
5. **BR-47 推荐落实**：`BR-47/48/49` 维持 `decision-blocked`，待 `BC-19` 云端计费服务上线并具备真实服务合同后再裁决。

## Alternatives considered

- 直接把 BR-69/70/73/75 或 BR-03 标为 `completed`：否决；同版本 0.2.8 的 O01–O22 全矩阵签名取证未齐，且准入门禁禁止早于依赖完成。
- 为无代码改动的复核提交升版发布 0.2.9：否决；0.2.8 已是包含 Stage 1–3、Wave 1–5、T1–T6 与修复的最终双公证发布基线，复核仅补证据与记录。

## Consequences

- 0.2.8 作为当前新版本完成最终 `gate:strict` 收口并保持发布基线。
- BR-69/70/73/75 的测试与 0.2.8 签名验收事实已留档；下一步解除 BR-03 需补齐同版本 O01–O22 全矩阵签名取证并处理 BR-54–60 前置票据状态。
- 2026-12-15 后续执行：0.2.9 同版本 O01–O22 矩阵与 BR-54–60 复核已落地，见 [新记录](2026-12-15-br03-o-matrix-0-2-9-and-br54-60-review.md)；因 O01/O10 判据冲突、17 项 partial 与 BR-54–60 仍 blocked，BR-03/BR-69–75 保持 blocked。
