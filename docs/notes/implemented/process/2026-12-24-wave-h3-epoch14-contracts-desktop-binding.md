---
title: Wave H3-Desktop Epoch 1.4 契约升级、8 份跨界契约焊入与 D-88.4 状态折叠记录
doc_type: note
module: sage-shell
topic: wave-h3-epoch14-contracts-desktop-binding
status: stable
created: 2026-12-24
updated: 2026-12-24
owner: self
source: human+ai
---

# Wave H3-Desktop Epoch 1.4 契约升级、8 份跨界契约焊入与 D-88.4 状态折叠记录

- 决策：[ADR-0710](../../../adr/ADR-0710.md)
- 契约 pin：[contracts-pin.json](../../../../contracts-pin.json)
- 协议头：[desktop-protocol.ts](../../../../apps/sage-shell/src/main/commerce/desktop-protocol.ts)
- 参考前波：ADR-0709（Wave H2-Desktop 审计收口）、ADR-0704（Epoch 1.3 对齐）

## Problem

Wave F7（ADR-0704）将桌面端契约基线锁定在 Contract Epoch 1.3（36/36）。Soul 契约仓已推进到 Epoch 1.4：锁定 44 份契约，`soul_commit` 为 `c2233e45eb30f9ef6b41bb80fa38682ffac521c7`，pin 文件 SHA-256 为 `ea160fd2f01018bff0dd93427e8aecd073d62dc0d8270598b2524e65d5ed9f4c`。桌面端存在以下待收口缺口：

1. **契约 pin、协议头与完整性门禁**：`contracts-pin.json` 仍停留在 Epoch 1.3（36/36）；`desktop-protocol.ts` 的 `X-Sage-Contract-Epoch` 仍为 `1.3`；`contracts-pin-integrity.spec.ts` 在缺失 Soul 契约时存在静默跳过路径，违背 XREPO-01。
2. **StoreExecutionScope 与 AccessPlan 绑定**：桌面端缺少 StoreExecutionScope 强校验（六维执行范围、ISO 市场代码与别名归一、≤732 天公历区间、拒绝未知字段与 `account_label`）；`wire_payload_sha256` 仅做正则检查而非 canonical 重算（XREPO-08 / XREPO-16 / D-88.1）；access-plan / access-receipt fixtures 未覆盖 `automation_slot` 第 5 桶、5 态 `overallState`、`host_key_id` / `host_signature`。
3. **错误码与卖家脱敏注册表**：需锁定 `sage-error-codes-v1.json` 131 项错误码、27/27 AP/AR 卖家文案覆盖、4 项 `calculator_outcome_codes`（`OK` / `NEED_INPUT` / `MOQ_NOT_MET` / `COMPLIANCE_RULE_BREACHED`）与 `OFFICIAL_REVIEW_PUBLISH_REQUIRED` → `409` / `governance_gate_block`（XREPO-12/13、SOUL-17/19/22/30）；`sage-d04-05-seller-sanitization-v1.json` 24 条规则的 severity（#1..#23 `hard_block`、#24 `ui_warning`）与 24/24 `blocked_samples` 拦截、15/15 `clean_samples` 零误报需形成可复验闭环。
4. **四份跨界 schema 与 D-88.4 状态折叠**：缺少 update feed（XREPO-07，`dmg_url` / `dmg_sha256` / `dmg_size_mb`）、artifact bundle（XREPO-04，`kid` / 禁自签 / 禁响应体 `pinnedPublicKeyPem`）、mcp tools（XREPO-17，`stub !== true` 子集 / 永不调用 `sage_provide_input`）、deeplink URI（XREPO-11，唯一合法 `sage://store/access-plan?code=<plan_code>`）与 D-88.4 / RT-029 绑定：`canonical_matter_lifecycle_states` 前 9 态（排除历史 `legacy_delivery_completed`）本体只覆盖 `BusinessMatterStage` 4 个基础态，联合 `case_exception_state` 才满射全部 6 态；历史 `legacy_delivery_completed` 仅只读投影；8 阶段 `STG-01..08` 确定性满射折叠到 `DomainTicketState`（4 态）。
5. **留痕与红线校验**：需要登记 ADR-0710、本过程 Note、更新 ADR 索引并生成派生 `docs/adr/decisions.json`，同时守住冻结文件零字节改动、`106/106` 路由、四临界文件行数上限与 bundle 体积预算。

## Decision

实施 [ADR-0710](../../../adr/ADR-0710.md) D1–D5，完成 Epoch 1.4 pin 升级与 8 份跨界契约 / 状态折叠绑定：

### D1（Epoch 1.4 pin、协议头 1.4 与 XREPO-01 零静默跳过）

- `contracts-pin.json` 升级至 `contract_epoch: "1.4"`，锁定 44/44 契约与逐行四项字段（`file` / `kind` / `contract_version` / `sha256`），锁定 `soul_commit c2233e45eb30f9ef6b41bb80fa38682ffac521c7` 与 `soul_pin_sha256 ea160fd2f01018bff0dd93427e8aecd073d62dc0d8270598b2524e65d5ed9f4c`。
- `desktop-protocol.ts` 将 `X-Sage-Contract-Epoch` / `CURRENT_SAGE_CONTRACT_EPOCH` 升为 `1.4`。
- `contracts-pin-integrity.spec.ts` 落实 XREPO-01：默认 fail-fast；仅当 `SAGE_ALLOW_MISSING_SOUL_CONTRACTS=1 && !CI && SAGE_REQUIRE_CONTRACTS!==1` 同时满足时才允许缺失 Soul 契约跳过。

### D2（StoreExecutionScope 强校验、canonical 摘要重算与 1.4 fixtures）

- StoreExecutionScope 强校验六维执行范围（brand×market×channel×product×period×campaign）：市场代码仅允许大写 ISO-3166-1 alpha-2，`UK → GB`，`EU` / `GLOBAL` 在写入边界展开为成员国且禁止裸值；日期区间 ≤732 天；拒绝未知字段与幽灵字段 `account_label`。
- `wire_payload_sha256` 执行 canonical 重算比对（XREPO-08 / XREPO-16 / D-88.1），禁止仅做正则格式检查。
- access-plan / access-receipt 升级至 1.4 fixtures，覆盖 `automation_slot` 第 5 桶、5 态 `overallState` 与 `host_key_id` / `host_signature`。

### D3（错误码与卖家脱敏）

- `sage-error-codes-v1.json`：131 项错误码、27/27 AP/AR 卖家文案覆盖、4 项 `calculator_outcome_codes`（`OK` / `NEED_INPUT` / `MOQ_NOT_MET` / `COMPLIANCE_RULE_BREACHED`）、`OFFICIAL_REVIEW_PUBLISH_REQUIRED` → `409` / `governance_gate_block`（XREPO-12/13、SOUL-17/19/22/30）。
- `sage-d04-05-seller-sanitization-v1.json`：24 条规则，规则 #1..#23 `hard_block`、#24 `ui_warning`；24/24 `blocked_samples` 拦截且 15/15 `clean_samples` 零误报。

### D4（跨界 schema 与 D-88.4 状态折叠）

- `sage-desktop-update-feed-v1.schema.json`（XREPO-07）：`write-update-manifest.mjs` 输出并校验 `dmg_url` / `dmg_sha256` / `dmg_size_mb`。
- `sage-artifact-bundle-v1.schema.json`（XREPO-04）：`sagepack-trust-ring.ts` + `sagepack-bundle.ts` 校验签名包与 `kid`，禁止自签退化与响应体 `pinnedPublicKeyPem` 信任根。
- `sage-mcp-tools-v1.json`（XREPO-17）：`headless-workflow-executor.ts` 仅执行 `stub !== true` 的工具严格子集，永不调用 `sage_provide_input`。
- `sage-deeplink-uri-v1.schema.json`（XREPO-11）：`store-deeplink-intake.ts` 按接受/拒绝矩阵仅放行 `sage://store/access-plan?code=<plan_code>`，拒绝 `sage://workflows/*` 与未知路由，解析失败无副作用。
- D-88.4 / RT-029：以 `canonical_matter_lifecycle_states` 前 9 态（排除历史 `legacy_delivery_completed`）为新写入主入口，本体确定性折叠覆盖 `BusinessMatterStage` 4 个基础态（`created` / `evidence` / `running` / `artifact-receipt`）；联合 `case_exception_state`（`waiting` → `clarification`、`rework_required` → `failed-retry`、`frozen` 保持基础态并置 `blocked: true`）满射全部 6 个 `BusinessMatterStage`，且不将 `outcome_reviewed_missed` / `closed_with_obligations` / `fully_settled` 误折叠为 `failed-retry`。历史 `legacy_delivery_completed` 仅允许固定只读投影（`artifact-receipt` / `legacy-delivery-accepted`），主 9 态入口 fail-closed 拒绝；`STG-01..08` 确定性满射折叠到 `DomainTicketState` 4 态（`pending` / `confirmed` / `running` / `ended`）。

### D5（留痕与红线守恒）

- 新增 `docs/adr/ADR-0710.md` 与本过程 Note，更新 `docs/adr/README.md` 索引，并运行 `node scripts/gates/adr-agent-records.mjs --write` 生成 `docs/adr/decisions.json`（不手改派生账本）。
- 冻结文件（`packaging-sage/product.json`、`assets/sage/manifest.json`、`docs/specs/2026-11-26-billing-accounts-*.json`、`apps/sage-shell/DESIGN.md`）零字节改动；路由 `106/106` 零新增；四临界文件与 bundle 预算保持 `index.ts <= 1,460L`、`observed-pages.tsx <= 420L`、`client-readout-parsers.ts <= 620L`、`extensions-page.tsx <= 400L`、`desktop-bundle.js <= 3,360,000 B`。

## Alternatives considered

- **仅升级 `contracts-pin.json` 版本号与哈希，不做运行时校验与契约绑定**：否决。Epoch 1.4 的 StoreExecutionScope、canonical 摘要、四份新 schema、错误码/脱敏注册表与 D-88.4 状态折叠都是跨界硬契约；只换版本号会造成桌面解析、更新清单、无头执行器与状态投影漂移。
- **保留 `contracts-pin-integrity.spec.ts` 缺失 Soul 契约时静默 skip**：否决（XREPO-01）。静默跳过会让 CI 或缺少 Soul 仓的环境假绿；只允许显式 `SAGE_ALLOW_MISSING_SOUL_CONTRACTS=1 && !CI && SAGE_REQUIRE_CONTRACTS!==1` 的本地离线豁免。
- **`wire_payload_sha256` 仅做正则检查或放松 StoreExecutionScope 校验**：否决（XREPO-08 / XREPO-16 / D-88.1）。必须重算 canonical 摘要，并拒绝未知字段、`account_label`、裸 `UK` / `EU` / `GLOBAL` 与超 732 天区间。
- **接受响应体 `pinnedPublicKeyPem` / 自签，放行 stub 工具或 `sage_provide_input`，或保留 `sage://workflows/*` 深链**：否决。分别违背 XREPO-04、XREPO-17、XREPO-11，会把远程响应或受限工具变成可执行信任面。
- **将 D-88.4 映射设计为多对多、非确定或把复核未达标/关闭直接折叠为执行失败**：否决。`canonical_matter_lifecycle_states` 前 9 态本体只覆盖 4 个基础 `BusinessMatterStage`，联合 `case_exception_state` 才满射 6 态；`outcome_reviewed_missed` / `closed_with_obligations` / `fully_settled` 必须保留 canonical outcome 而非塌缩为 `failed-retry`；`legacy_delivery_completed` 只能只读投影且主写入入口 fail-closed 拒绝；`STG-01..08` 必须确定性满射到 `DomainTicketState` 4 态。
- **修改冻结文件、新增路由、放宽行数/体积护栏或手改 `decisions.json`**：否决。冻结文件零字节改动、`106/106` 路由零新增、临界行数与 bundle 预算保持；派生账本仅由 `adr-agent-records.mjs --write` 生成。

## Consequences

- Epoch 1.4 契约基线生效：`contracts-pin.json` 锁定 44/44 契约并绑定 `soul_commit c2233e45eb30f9ef6b41bb80fa38682ffac521c7` 与 `soul_pin_sha256 ea160fd2f01018bff0dd93427e8aecd073d62dc0d8270598b2524e65d5ed9f4c`；`X-Sage-Contract-Epoch` 为 `1.4`。
- XREPO-01 零静默跳过生效：默认 fail-fast，仅显式本地离线条件允许跳过。
- 8 份跨界契约与状态折叠落地；桌面端校验面与 Soul 契约 1.4 对齐；D-88.4 / RT-029 的 canonical 9 态本体覆盖 4 个基础 `BusinessMatterStage`，联合 `case_exception_state` 满射全部 6 态且不把复核未达标/关闭误写为执行失败，`legacy_delivery_completed` 仅只读投影并拒绝新写入，`STG-01..08` 确定性满射折叠到 `DomainTicketState` 4 态可复验。
- 红线守恒：冻结文件零字节改动、路由 `106/106` 零新增、四临界文件与 `desktop-bundle.js <= 3,360,000 B` 保持。
- 遗留风险：D-88.4 折叠表须随宪法状态/阶段扩展同步更新；本地离线豁免环境变量不得进入 CI 或发布环境。
- 验证口径：代码单测、类型检查、门禁与构建终审读数由 coordinator / verifier 统一复验，本文不预填未实测数字。

## Verification

本切片在文档落盘后实际运行以下命令并记录原始输出（不预填代码侧单测或合龙终审数字）：

- `node scripts/gates/adr-agent-records.mjs --write`：
  `已写入 docs/adr/decisions.json：710 篇 ADR，589 篇有决策块，121 篇豁免`
- `node scripts/gates/adr-agent-records.mjs`：
  `PASS  扫描 710 篇 ADR；有决策块 589 篇；豁免 121 篇；共 2797 条 machine-readable decision；基线（HEAD）豁免 121 篇，本项核对「只减不增」`
- `node --test scripts/gates/adr-agent-records.test.mjs scripts/gates/docs-links.test.mjs scripts/check-note-facts.test.mjs`：
  `tests 37`、`pass 37`、`fail 0`
- 直接调用仓库门禁校验函数复核本次拥有的三份文档：
  `adr-index: {"passed":true,"violations":[]}`；`adr-note-links: {"passed":true,"violations":[]}`；`docs-links(owned): {"passed":true,"violations":[]}`
- 代码侧单测、类型检查、路由/行数/体积护栏与构建终审读数由 coordinator / verifier 在合龙阶段统一复验。
