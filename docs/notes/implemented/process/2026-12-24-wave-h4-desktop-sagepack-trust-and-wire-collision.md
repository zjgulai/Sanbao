---
title: Wave H4-Desktop .sagepack 官方公钥钉扎、Security-001 强绑定收口与跨栈 Epoch 1.4 实测记录
doc_type: note
module: sage-shell
topic: wave-h4-desktop-sagepack-trust-and-wire-collision
status: stable
created: 2026-12-24
updated: 2026-12-24
owner: self
source: human+ai
---

# Wave H4-Desktop .sagepack 官方公钥钉扎、Security-001 强绑定收口与跨栈 Epoch 1.4 实测记录

- 决策：[ADR-0711](../../../adr/ADR-0711.md)
- 前置波：[ADR-0710](../../../adr/ADR-0710.md)、[Wave H3 记录](2026-12-24-wave-h3-epoch14-contracts-desktop-binding.md)
- 核心实现：[sagepack-trust-ring.ts](../../../../apps/sage-shell/src/main/knowledge/sagepack-trust-ring.ts)、[sagepack-bundle.ts](../../../../apps/sage-shell/src/main/knowledge/sagepack-bundle.ts)、[desktop-store-access-plan.ts](../../../../apps/sage-shell/src/main/commerce/desktop-store-access-plan.ts)、[access-plan-session-handlers.ts](../../../../apps/sage-shell/src/main/commerce/access-plan-session-handlers.ts)、[access-plan-item-mount-executor.ts](../../../../apps/sage-shell/src/main/commerce/access-plan-item-mount-executor.ts)、[access-plan-item-mounters.ts](../../../../apps/sage-shell/src/main/commerce/access-plan-item-mounters.ts)、[main-access-plan-wiring.ts](../../../../apps/sage-shell/src/main/commerce/main-access-plan-wiring.ts)、[reason-copy.ts](../../../../apps/sage-shell/src/product/app/desktop/ui/reason-copy.ts)
- 跨栈脚本：[epoch14-cross-stack-wire-collision.mjs](../../../../scripts/acceptance/epoch14-cross-stack-wire-collision.mjs)（主入口）、[epoch14-xstack-harness.mjs](../../../../scripts/acceptance/epoch14-xstack-harness.mjs)、[epoch14-xstack-support.mjs](../../../../scripts/acceptance/epoch14-xstack-support.mjs)、[epoch14-wire-http.mjs](../../../../scripts/acceptance/epoch14-wire-http.mjs)、[epoch14-wire-fixtures.mjs](../../../../scripts/acceptance/epoch14-wire-fixtures.mjs)、[epoch14-wire-client-harness.mjs](../../../../scripts/acceptance/epoch14-wire-client-harness.mjs)
- 测试：[wave-h3-epoch14-contracts-conformance.spec.ts](../../../../apps/sage-shell/test/wave-h3-epoch14-contracts-conformance.spec.ts)、[wave5-sagepack-and-platform.spec.ts](../../../../apps/sage-shell/test/wave5-sagepack-and-platform.spec.ts)、[sagepack-trust.ts](../../../../apps/sage-shell/test/helpers/sagepack-trust.ts)

## Problem

Wave H4-Desktop 需在不放宽 XREPO-04 与 Ed25519 信任锚的前提下解决三项问题：

1. 生产 `.sagepack` 官方 Ed25519 公钥尚未钉扎到编译期官方环，且测试密钥必须严格隔离在测试注入边界内。
2. Security-001 要求在导入、下载校验、水合与本地/远程挂载全链路强绑定摘要、槽位 `artifact_kind` 与 `bundle_id`/slug，禁止 signed `sagepackBundle` 与未签名 `files`/`contributes`/`manifest` 混合写入，强制官方签名 KB `ownershipScope:'sage_pack'`，并确保 `spec`/`bundle` 的 `expected*` 不能覆盖 item 锁定身份与摘要。
3. 跨栈 Epoch 1.4 八场景需要在真实 PG16:55433 + Django + Sage-2.0 归档副本 + 桌面校验器上实测；初测时 Sage-2.0 旧 manifest 携带 `pinnedPublicKeyPem` 触发 C3 fail-closed 阻断（7/8）；Sage-2.0 H4.5-Cloud 修复 Epoch 1.4 `SagepackManifest` 格式并彻底剥离 `pinnedPublicKeyPem`/`publicKeyPem` 后，需复验追平至 8/8 PASS。

## Decision

实施 [ADR-0711](../../../adr/ADR-0711.md) D1–D4；稳定决策与约束以 ADR 为准，本 Note 作为唯一实测读数来源：

- D1：钉扎官方 kid `sage-official-ed25519-2026-12` 与 Ed25519 SPKI 公钥；生产默认环与 `getActiveSagepackKeyRing({ includeTestKey: false })` 只含官方公钥，测试密钥 `sage-trust-test-v1` 仅 `NODE_ENV=test`/`VITEST` 或显式测试注入；递归拒绝外部信任字段。
- D2：Security-001 正式 **CLOSED（0 residual medium risks）**：三重强绑定、三层混合未签名字段 fail-closed、官方 KB `ownershipScope` 全链路强制 `sage_pack`、item 锁定值优先于 `spec`/`bundle` `expected*`，负例测试去遮蔽并补全；低风险元数据加固项不阻塞 CLOSED，legacy unsigned 路径明确 out-of-scope。
- D3：跨栈 Epoch 1.4 已实测 **8/8 PASS**（脚本退出码 0，`allPassed:true`，`cleanupPassed:true`）；Sage-2.0 `fix/stage2-audit-20261223` 归档 commit `5c0911a6d0cb74596f9c44c4111cf28c6c7a4c28` 已对齐 Epoch 1.4 `SagepackManifest` 并彻底剥离 `pinnedPublicKeyPem`/`publicKeyPem`；复验修平仅在测试夹具侧补齐 `SAGE_STORE_SAGEPACK_KID` 传递与如实回执上报，未修改 `../Sage-2.0`、未放宽 XREPO-04 或 Security-001 的任何校验；C1 路径差异与 C2 wire item 未输出可选 `automation_slot` 字段均如实记录，不改判、不伪造。
- D4：ADR 保留稳定决策；实测读数统一记录在本 Note；派生账本由生成器维护，禁止手改。

## Alternatives considered

- 合并测试环与官方环、信任 `pinnedPublicKeyPem`、修改 `../Sage-2.0` 放宽 XREPO-04、单点校验、允许 signed `sagepackBundle` 与未签名 `contributes`/`manifest`/`files` 并存、把 C3 fail-closed 计为 8/8 或把预检写成最终门禁：均否决；取舍理由见 [ADR-0711](../../../adr/ADR-0711.md) Alternatives considered。

## Consequences

- 官方公钥钉扎、测试密钥隔离与 Security-001 全链路强绑定/混合未签名字段收口落地，Security-001 正式 CLOSED（0 residual medium risks）。
- 跨栈 Epoch 1.4 实测 **8/8 PASS**（退出码 0），回执 `/private/tmp/sage-batch4-evidence/xstack-epoch14-wire-8of8.json` SHA-256 = `26f0976bc8e2313ff4d6c69e812938f3e35863f186767a592b21992d0679b445`；Sage-2.0 H4.5-Cloud 已修复旧 manifest 并剥离外部公钥字段，C3 真实完成 `.sagepack` 下载、`OfficialPublicKeyRing` Ed25519 验签、`importSagepack`、Security-001 三重身份绑定与负例拦截、真实落盘挂载及 `AccessReceipt` 200 回传；桌面端未放宽任何安全约束。
- 低风险后续加固项：signed extension 的 `packageName`/`requiresHostRestart` 响应元数据可进一步钉死（不阻塞 CLOSED）；无 `sagepackBundle` 的 legacy unsigned extension 路径保留且不在 signed Security-001 范围。
- 最终 5 道发布门禁在干净提交后由 CI/终审命令实测，结果以交付回执与原始日志为准；派生账本由 `adr-agent-records.mjs --write` 维护，不预填未实跑数字。

## Verification

### 1. 官方公钥与测试密钥隔离（只读指纹复核）

- 官方公钥 `OFFICIAL_PUBLIC_KEY_PEM` 为合法 Ed25519 SPKI：SPKI PEM SHA-256 = `a1fc730074271143b16fb0cf42957659dcac8018abd72af1b51779ab6538df40`；SPKI DER SHA-256 = `b4f1126456521855296f3d7df1d0eb03709964f6baf43099601bf2258bc73670`；kid = `sage-official-ed25519-2026-12`。
- 与 H4-Cloud 证据记录 `cloud-batch4-drills.json` 的 `official_ed25519_key.kid` 及 `spki_sha256` 一致；`verify-key.mjs` 只读校验输出 `matches: true`（官方 PEM 与嵌入公钥的 SPKI DER SHA-256 相同）。
- 独立安全审查（board #8）复核：官方公钥 PEM 与 H4-Cloud 公钥文件逐字节一致（113 bytes）、DER 44 bytes、SPKI 前缀 `302a300506032b6570032100`；全仓 `src/` 无 `setSagepackTrustRingForTests()` 调用，测试密钥仅在 `NODE_ENV === 'test' || Boolean(process.env.VITEST)` 或显式测试注入时进入信任环；生产默认环与 `getActiveSagepackKeyRing({ includeTestKey: false })` 不含测试密钥（#10/#28 断言）。已知小项：`Boolean(process.env.VITEST)` 对 `'0'`/`'false'` 仍为真（符合当前要求字面），生产构建不得设置 `VITEST`。

### 2. Security-001 收口与测试读数（board #8/#10/#23/#28/#33）

- 第一轮（#8/#10）：修复本地挂载未回退 `item.slug`/`input.slug` 与远程负例被外层检查遮蔽，补本地挂载/混合 `files` 负例；#10 读数 typecheck 0、7 个目标文件 42/42 通过、相邻回归 23/23 通过。
- 第二轮触发（#23）：独立复审发现远程 signed extension 未签名 `contributes.skills[].files` 可写盘/注册能力，外层 `bundle.manifest` sidecar 与 KB `bundle.ownershipScope` 未绑定，`spec.expected*` 可覆盖 item 锁定身份/摘要；当时不能标 Security-001 CLOSED。
- 第二轮修复（#28）：
  - `desktop-store-access-plan.ts`：`hasSagepackBundle` 时 `bundle.files` → `artifact-mixed-unsigned-files-forbidden`；`bundle.contributes`/`bundle.manifest` 任一存在 → `artifact-mixed-unsigned-sidecar-forbidden`；`bundle.ownershipScope !== 'sage_pack'` → `artifact-ownership-scope-mismatch`。
  - `access-plan-session-handlers.ts`：signedArchive/signed KB 强制 `ownershipScope:'sage_pack'`；远程 signed extension 同时带 `files` 或 `contributes`/`manifest` 写入 `artifactFailures[slug]`（`artifact-mixed-unsigned-files-forbidden` / `artifact-mixed-unsigned-sidecar-forbidden`）并跳过，无落盘。
  - `access-plan-item-mounters.ts`：`unpackAndMountHostExtensionPackage` 在写盘前拒绝 signed `sagepackBundle` + `files`/`contributes`/`manifest`（`extension-mixed-unsigned-files-forbidden` / `extension-mixed-unsigned-sidecar-forbidden`），不写盘、不注册能力；`importSagepack` 固定 `expectedSlug: input.slug`、`expectedArtifactKind:'extension_package'`、sha `input.expectedArtifactSha256 ?? bundle.expectedArtifactSha256`；`inspectExistingAccessPlanComponent` 对 official KB 强制 `sage_pack`。
  - `access-plan-item-mount-executor.ts`：KB 固定 `expectedSlug: item.slug`、`expectedArtifactKind:'knowledge_base'`、sha `item.artifact_delivery?.artifact_sha256 ?? kbSpec?.expectedArtifactSha256`；official KB `ownershipScope` 强制 `sage_pack`；extension adapter 以 item 锁定值优先（slug/kind/locked sha），`spec`/`bundle` `expected*` 仅本地无锁定值回退。
  - `main-access-plan-wiring.ts`：`expectedSlug: extInput.item?.slug ?? extInput.slug`、kind 固定 `'extension_package'`、sha `extInput.item?.artifact_delivery?.artifact_sha256 ?? extInput.bundle?.expectedArtifactSha256`。
  - 负例与 fixtures：`wave-h3-epoch14-contracts-conformance.spec.ts` 覆盖远程 kind-confusion（`artifact-kind-mismatch`）、slug 重放（`artifact-slug-mismatch`）、摘要篡改（`artifact-sha256-mismatch`）、缺摘要（`artifact-sha256-required`）、signed extension + `contributes`/`manifest`/`files` 三层拒绝（skills/extensions 未创建）、KB `ownershipScope` 篡改拒绝与 mount 强制 `sage_pack`、`spec.expected*` 覆盖 item slug/kind/sha 失败（`sagepack-slug-mismatch` / `sagepack-artifact-kind-mismatch` / `sagepack-artifact-sha256-mismatch`）；signed fixtures 清理未签名 `contributes`（`wave-f4-access-plan-real-mount` 改为断言 `creative-compliance-workbench` 在列、`locale-glossary-helper` 未注册）；`wave-h2` 的 unsigned `files`+`contributes` 路径保留。
- 独立安全复审（#33）：确认三层均 fail-closed 且不写盘/不注册能力；官方签名 KB `ownershipScope` 全链路强制 `sage_pack`；`spec.expected*` 不再覆盖 item 锁定值；无真实可达注入；**正式可标 Security-001 CLOSED（0 residual medium risks）**。
- 保留边界：signed extension 的 `packageName`/`requiresHostRestart` 响应元数据可进一步钉死（低风险加固项，不阻塞 CLOSED）；无 `sagepackBundle` 的 legacy unsigned extension（`files`+`contributes`）为 out-of-scope 既有路径。兼容保留项（非安全）：`reason-copy.ts` 在 27 项权威 AP/AR 拒绝码之外保留 `REQUIRED_DEPENDENCY_UNAVAILABLE`（C4 真实 422 兼容码），注释已明确标为 27 项权威 + 1 项 Epoch 1.4 兼容码，不改变 27/27 映射口径。
- 真实测试读数（board #28）：
  - `pnpm --dir apps/sage-shell run typecheck`：退出码 0。
  - `SAGE_CONTRACTS_DIR=... SAGE_REQUIRE_CONTRACTS=1 pnpm --dir apps/sage-shell test`：退出码 0，耗时 188.23s；`Test Files 684 passed (684)`、`Tests 6348 passed | 1 skipped (6349)`、`0 failed`；唯一 skip 为既有 `runtime-inventory-consumption.spec.ts` 的 `SAGE_REAL_GENERATION` 条件跳过，无新增 skip。
  - 关键专项：wave-h3-epoch14 12/12、wave5-sagepack-and-platform 9/9、wave-f4-access-plan-real-mount 2/2、wave-f4-workflows-files-accessplan-rollback 4/4、wave-h2-access-plan-ownership-rollback 3/3、wave-h3-error-codes-sanitization 9/9、store-v2-access-plan-t02 3/3、wave-h3-access-plan-scope 15/15、wave-f5-full-product-8scenarios-e2e 8/8。

### 3. 门禁预检与最终口径（board #14）

- board #14 为未提交工作区只读预检，不是最终门禁：verify-pin 退出码 0、`44/44 files`（commit-reproducible `c2233e45` + disk hashes）；typecheck 退出码 0；整包 vitest 退出码 0、684/684 文件、6348 passed / 1 skipped；`pnpm run test:gate` 退出码 0、610 tests / 608 pass / 0 fail / 2 skipped（缺 `SAGE_TEST_SOURCE`，Sage 资产 verifier 的 `SKIP UNVERIFIABLE`）。
- 最终 5 道发布门禁在干净提交后由 CI/终审命令实测，结果以交付回执与原始日志为准；本文不填未跑数字。

### 4. 跨栈 Epoch 1.4 八场景实测（Wave H4.5-Desktop 复验）

- 历史基线（git 历史可查）：H4 初测时 Sage-2.0 尚在 `3638b3c4`，因旧 manifest 含 `pinnedPublicKeyPem` 被桌面端 XREPO-04 fail-closed 阻断，真实读数为 7/8（C3 阻断、未挂载）。
- 本轮复验：脚本 `scripts/acceptance/epoch14-cross-stack-wire-collision.mjs`（依赖底座 `scripts/acceptance/epoch14-xstack-harness.mjs`）；真实命令 `node scripts/acceptance/epoch14-cross-stack-wire-collision.mjs` 退出码 `0`；脱敏回执 `/private/tmp/sage-batch4-evidence/xstack-epoch14-wire-8of8.json` 文件 SHA-256 = `26f0976bc8e2313ff4d6c69e812938f3e35863f186767a592b21992d0679b445`；summary：`passed:8, total:8, allPassed:true, perCheck:{C1:true,C2:true,C3:true,C4:true,C5:true,C6:true,C7:true,C8:true}, cleanupPassed:true`。
- 环境与来源：Sage-2.0 `fix/stage2-audit-20261223` 归档 commit `5c0911a6d0cb74596f9c44c4111cf28c6c7a4c28`（H4.5-Cloud Epoch 1.4 `SagepackManifest` + 零 in-band 信任字段）；PG16 `postgres (PostgreSQL) 16.11 (Homebrew)` 监听 `127.0.0.1:55433`；真实 Django 端口 `62514`、本地 RS256 JWKS 端口 `62513`；Node `v22.22.0`。
- **H4.5-Desktop 复验修平（不改 `../Sage-2.0`、不放宽 XREPO-04/Security-001）**：① `epoch14-cross-stack-wire-collision.mjs` 的 Django 启动环境补传 `SAGE_STORE_SAGEPACK_KID: resources.key.kid`，使服务端用临时 Ed25519 私钥签名时 manifest `signature.key_id` 与桌面端显式测试信任环的临时 `kid` 一致（此前 Django 回落 `SAGEPACK_OFFICIAL_KID`，导致 `importSagepack` 报 `sagepack-kid-unknown`）；② `AccessReceipt` 分项状态按真实宿主结果上报（挂载成功的 KB 项 `succeeded`、未在 artifact 演练中执行的 workflow 项 `pending`/`not-exercised-in-artifact-harness`），并在 `receiptAssertion` 断言 KB 分项状态与真实挂载结果一致，消除旧版统一上报 `failed` + `artifact-trust-field-forbidden` 的失实记录。
- **C1（通过，含路径差异观测）**：真实路由 `/api/desktop/billing`、`/api/desktop/connectors/impact` 均 200 `state:read`，携带协议头 `0.3.0` / `1.4` / `X-Billing-Account`；任务文案路径 `/api/desktop/billing/summary`、`/api/desktop/governance/overview` 实测 401 `AUTH_REQUIRED`（非 200），记录 `spec_path_mismatch:true`。
- **C2（通过）**：seller `POST /api/store/v1/access-plans` 201（`AP-20261224-JRT8`）、desktop 拉取 200；6 维 StoreExecutionScope 校验通过；5 桶映射含 `自动化:['storyboard']`；`wire_payload_sha256` 重算 `26b700ff25320e5a651736c1e405e6b5fda5b89e063910b0ee16ffe42d8e2a7e` 与 envelope/hint/frozenPlanDigest 全等；如实记录 Sage-2.0 wire item 未输出可选 `automation_slot` 字段（仅映射第 5 桶），未伪造成 true。
- **C3（通过，真实落盘挂载 + 回执 200）**：真实 Django `/artifacts/platform-general-compliance-pack` HTTP 200，响应零信任字段（`hasPinnedPublicKeyPem:false`、`hasPublicKeyPem:false`、`hasSagepackPublicKeyPem:false`、`containsForbiddenArtifactTrustField:false`）；`parseDesktopAccessPlanArtifactResponse` 通过；`verifyDownloadedAccessPlanArtifact` `ok:true`（`verifiedSha256:45c1e97b90938ed3931453a8d9636fcea76c59823355b2e46d5c8722a683a75f`）；`importSagepack` `ok:true`；真实落盘挂载 `mount:{attempted:true, success:true, rawState:'succeeded', physicalMounted:true, entryCount:1}`；负例全部拦截（slug-A 喂 slug-B → `sagepack-slug-mismatch`；错 kind → `sagepack-artifact-kind-mismatch`；远程 manifest 绑定 → `artifact-slug-mismatch`；同响应换 slug-B → `artifact-slug-mismatch`）；`AccessReceipt` POST 200（`receipt_id:d1eab557-2a33-4eb7-af6c-29178bdc73d3`，`plan_state/overall_state:partial_blocked`：KB 项 `succeeded`、workflow 项 `pending`，`resolvedHostSignatureVerificationState:'unverified'`，`receiptPass:true`）。
- **C4–C8（均通过）**：C4 `voc-nps-estimation` 真实 422 `REQUIRED_DEPENDENCY_UNAVAILABLE`，`reason-copy.ts` 卖家文案命中；C5 `safety-distance-measure` 真实 409 `OFFICIAL_REVIEW_PUBLISH_REQUIRED` → `governance_gate_block`；C6 `POST /mcp/v1` `tools/list` 200，10 工具含 `sage_quote/sage_run/sage_get_run` 且无 `sage_provide_input`；C7 仅 `phone_number_verified:true` 无已验邮箱 → 403 `desktop-account-not-linked`；C8 真实 `_erase_account()` 后新 `iat` JWT → 401 `desktop-token-revoked` reason `account_deleted`，触发 `purgeSessionResidue` complete，survivor ownerKey 账本/收件文件字节哈希未变且两个 owner slot 均保留。
- **清理确认**：`cleanupAll` `{cleaned:true, stopped:4, removedFiles:1, removedDirs:2}`；`lsof -nP -iTCP:55433 -sTCP:LISTEN` 无输出（退出码 1）；临时 PG16、源码副本与临时 Ed25519 密钥目录均已删除，Django/JWKS 端口关闭；仅保留脱敏 JSON 回执（无明文凭据/私钥）。
