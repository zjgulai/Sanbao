---
title: Wave V1-Desktop（ADR-0718）：商业闭环 7 屏真后端直连、Stitch v0.3.4 基线重封与 macOS CI 全绿
doc_type: note
module: apps/sage-shell
topic: wave-v1-desktop-commercial-closure-and-ci-green
status: stable
created: 2026-12-26
updated: 2026-12-26
owner: self
source: human+ai
---

# Wave V1-Desktop（[ADR-0718](../../../adr/ADR-0718.md)）：商业闭环 7 屏真后端直连、Stitch `v0.3.4` 基线重封与 macOS CI 全绿

- 日期：2026-12-26
- 分支：`fix/v1-closure-v034`
- 基线锚点：`36b60a2889b9b4c5d28890c7dd4c86cfb3c78867`
- 关联决策：[ADR-0718](../../../adr/ADR-0718.md)、[ADR-0717](../../../adr/ADR-0717.md)
- 验收脚本：[u3-seven-screens-live-backend-e2e.mjs](../../../../scripts/acceptance/u3-seven-screens-live-backend-e2e.mjs)

## Problem

在 `Sage v0.3.2` 双公证发布（[ADR-0717](../../../adr/ADR-0717.md)）后，端到端复核发现仍需闭合四类缺口：

1. **商业闭环 7 屏存在未直连/假成功路径**：`A13b` 账单投影缺少 `next_offset` 自动翻页、`not_offered` 枚举与申诉退费归类；`DS2-A10d`、`DS3-A07f`、`DS3-A08f`、`DS3-A10c`、`DS3-A05d`、`DS3-A05e` 仍含硬编码单价、错误状态过滤、吞错关闭弹窗、未分片上传或无条件成功广播。
2. **`A01` 商品目录单价口径不一致**：部分目录与报价视图未严格消费服务端 `pricing.display_text` / `unit_label` / `price_placeholder`，`preparing` 态仍可能残留旧免扣费角标。
3. **Stitch 基线停留在旧客户端版本**：7 份线上已升级至 `v0.3.4` 的基线页面（`01`、`01b`、`25`、`73`、`78`、`99`、`PROTO-CORE`）尚未重封，且缺少防止旧客户端版本号回退的门禁断言。
4. **macOS GitHub Actions CI 配置与分支卫生**：`.github/workflows/gate.yml` 未触发 `fix/**` 与 `release/**` 分支，缺少无 `|| true` 的 Spotlight 关闭步骤，`scripts/gate.mjs` 在 CI 下 `test` 超时偏紧；部分已合入 `main` 的陈旧远端分支尚待清理。

## Decision

1. **路由注册与商业主链修复（`commerce-main`）**：
   - 在保持 `106` 唯一路径 / `119` `method×path` 记录与 `cloud-commerce-session-service.ts` 4 处 `rootEligibility.admit` / `sameLease` 守卫不变的前提下，注册 `GET usage-ledger`、`POST store-appeal-supplement` 与 `POST store-retry` 到 `/.sage/cloud-commerce` `operations`。
   - 完成 `A13b` 6 项修复（接纳 `not_offered`、`next_offset` 翻页与 `syncComplete`、`appeal_refund` / `store-appeal:*` 归类为 `kind: 'refund'` 并与 `release`/`unfreeze` 分离、`summary.refundedCredits` 对账、`ledger.refresh()` 返回真实错误）与 `A01` 定价单位/占位价/`preparing` 徽标及公开只读目录同步。
2. **6 屏 UI 真实后端接线（`closure-ui`）**：
   - `DS2-A10d` 限制 `PNG/JPG/WEBP <= 5 MB` 并走 `CHUNK_RAW_BYTES = 1800` 分片上传获取真实 UUID 后调用 `store-appeal-supplement`，失败保留弹窗与输入。
   - `DS3-A07f` 通过 `store-retry` + `parseQuote` 解析 `201 { quote }` 复用锁定文件、对齐 `UNIT_STATES`（`reviewed`/`no_content`）、对 `failed` 运行禁止调用 `/cancel` 并接入真实诊断导出。
   - `DS3-A08f`、`DS3-A10c`、`DS3-A05d`、`DS3-A05e` 全量移除硬编码与假成功广播，挂载 `<StoreAppealVerdictDualCard>` 与 `sage:open-usage-ledger` 跳转，并接通过期重报与充值后 `startStoreRun` 续跑。
3. **Stitch `v0.3.4` 基线重封与 CI 修复（`ci-stitch`）**：
   - 原子替换 7 份基线 HTML 并重建 `docs/specs/stitch-27-baseline-index.json`（`165` 项，`7` 项重哈希）与 `baseline-render-summary.json`（保留 `158` 项未变 PNG 字节不变，合并 `7` 项新渲染读数），增加防旧客户端版本回退门禁。
   - 165 份 HTML 版本扫描实测：`0.2.11=0`、`0.3.0=0`、客户端 `0.3.1=0`（仅余 2 处 `内容审核规则库 v0.3.1`）、`0.3.2=0`、`0.3.3=1`（`25` 升级提示）、`0.3.4=17`。
   - 更新 `.github/workflows/gate.yml`（增加 `fix/**`、`release/**` 触发、无 `|| true` 的 Spotlight 关闭步骤，并在双任务门禁前新增 `Render Stitch baseline PNGs` 输出至 gitignored `tmp/stitch-baseline-27` 与 `tmp/stitch-baseline-27/baseline-render-summary.json`）与 `scripts/gate.mjs`（CI `test` 超时 `900_000 ms`）；`ci-workflow` 检查通过（`quickSteps=12`、`fullSteps=12`、`32/32 pass`）。
   - 远端陈旧分支清理：删除 4 条已确认为 `main` 祖先的分支（`feat/sage-ui-admission-batches-20261206`、`feat/store-cross-repo-alignment`、`feat/wave0-foundation`、`fix/store-p0`）；保留非祖先分支 `origin/feat/store-workflows`。
4. **Stage B 提交前实测读数**：
   - `u3-seven-screens-live-backend-e2e.mjs`（`../Sage-2.0` `fix/v1-closure-v034 @ c48dd10aa48e` + 临时 PG16 `:55433`）：**`7 / 7 REAL-BACKEND-WIRED PASS`**（`A13b` `offsets=[0,50]` `renewalSetup=not_offered` `refunds=1` `releases=1` `refundedCredits=15`；`DS2-A10d` `materials=200` `invalidPdf=422` `emptyMat=422`；`DS3-A07f` `retry=201` `parseQuote` 复用原 `file_id` `failedCancelCheck=409`；`DS3-A08f` `unitPrice=15` `charged=15` `maxCredits=30` `states=reviewed+failed` `csv=200` `deliverable=200`；`DS3-A10c` `approved(+15)/rejected(0)` `event=sage:open-usage-ledger`；`DS3-A05d` `expired(409)` 复用 `file_id` 重报；`DS3-A05e` `blocked=409` 充值 `+250` `available=339` `start=201`；结束确认 `:55433` 释放且临时目录清除）。
   - `desktop-bundle.js` 精确字节：首建 `3,373,607 B` 超限 `8,607 B`，经 `commerce-main`（`-5,003 B`）与 `closure-ui`（`-9,014 B`）无损瘦身 `-14,017 B` 后为 `3,360,363 B`；修复 `.sage-node-slot:has(.streaming-message, .sg-dialog-backdrop, [role="dialog"])`（`+34 B`）后重build 实测 **`3,360,397 B`**（bundle `3,347,964 B`，上限 `3,365,000 B`，余量 `4,603 B`）。
   - 临界文件行数与 `106/119` 路由分母：`src/main/index.ts=1432L`、`client-readout-parsers.ts=613L`（零改动）、`desktop-composer.tsx=548L`、`extensions-page.tsx=310L`、`observed-pages.tsx=315L`、`store-run-contract.ts=774L`（`< 800L`）；路由 `106` 唯一路径 / `119` `method×path` 记录；`admit=4`、`sameLease=4`；冻结文件零字节改动。
   - 提交前门禁：`verify-pin` `44/44 PASS`（`c2233e45`）；`typecheck` exit `0`；`test:gate` `613` 测试（`611 pass` / `0 fail` / `2 skipped`）；`stitch-baseline-render.mjs` `165/165 (failed=0)`；`paper-tiger-census.spec.ts` `94/94`、`wave-u3-commercial-closure.spec.tsx` `10/10`、`wave-m6-v2-148-grand-slam-matrix.spec.ts` `4/4`（`coverage=155/155 pngRoutes=155/155 matrix=120/120 presets=155/155`、`M61 total=155/155`）、`stitch-visual-parity.mjs` exit `0`（前次全量 690 文件跑中 `688 passed / 2 failed`，仅因 `store-run-contract.ts` 超 800L 与 `tmp/stitch-baseline-27` 缺失，两项均已根治并重测全绿）。
   - 提交后验收项（不在提交前预填）：全量 `gate:strict`（`81/81`，含 `sage-release-worktree-clean`）、`audit_r2_closure_verifier.py`（`141/141`）与远端 GitHub Actions `gate (quick)` / `gate (full)` 以提交后实跑输出与退出码为准。

## Alternatives considered

- **允许新建独立本地路由承载 `usage-ledger` / `store-retry` / `store-appeal-supplement`**：否决。会破坏 `106/119` 路由分母冻结契约与租约/根代数集中校验边界。
- **保留前端兜底假成功提示并跳过真实 Django 联调**：否决。无法发现真实 HTTP 409/413/422、账本 `grant` 归类错位及 `renewal_setup` 枚举不兼容问题。
- **在 CI 工作流用 `|| true` 忽略 Spotlight 命令退出码**：否决。直接触犯 `scripts/gates/ci-workflow.mjs` 禁止静默吞错门禁。

## Consequences

- 7 个商业闭环界面与 `A01` 定价展示均以真实 `Sage-2.0` DTO 为准，不再依赖本地假成功提示或硬编码单价。
- `assets/stitch-design-system/baseline/2.7/` 与 `baseline-render-summary.json` 保持 `sourceSha256`/`rawSha256` 严格对齐，防回退断言常驻门禁。
- 所有最终实跑读数仅在 Stage B 执行完成后填入本记录并提交；本分支保持独立，合入 `main` 须经显式授权。
