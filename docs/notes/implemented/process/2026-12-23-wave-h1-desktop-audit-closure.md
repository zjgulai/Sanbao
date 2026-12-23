---
title: Wave H1-Desktop 22 项审计收口与仓库门面清理记录
doc_type: note
module: sage-shell
topic: wave-h1-desktop-audit-closure
status: stable
created: 2026-12-23
updated: 2026-12-23
owner: self
source: human+ai
---

# Wave H1-Desktop 22 项审计收口与仓库门面清理记录

- 决策：[ADR-0708](../../../adr/ADR-0708.md)
- 产品事实源：[packaging-sage/product.json](../../../../packaging-sage/product.json)
- 相关门面与总账：[README.md](../../../../README.md)、[docs/pitfalls-playbook.md](../../../pitfalls-playbook.md)

## Problem

Wave H1-Desktop 审计登记 22 项待收口问题，按文件正交分为四切片：

1. **切片 A（保险箱与安全加固，SANBAO-01/02/08/23/24/25/29/31/32/40a）**：`safeStorage` 瞬态失败或 JSON 瞬态读取错误会误隔离/删除合法凭证；离线切换与 `refreshToken === null` 存在旁路；多账号账本与商店目录无 owner 隔离，登出/切换/401 吊销未清理 session 残留；OIDC `expiresAt` 误用长寿命 `id_token.exp`；`.sagepack` 仍从远程响应读取 `pinnedPublicKeyPem` 并退化为自签自验；SSRF 守卫未拦截 IPv6/NAT64 映射、模型探针与 `sage-fs` 缺少边界校验；局域网审批桥可绑 `0.0.0.0` 且 `/pair` 无限流；子进程默认未全量 Seatbelt 且轻信既有 `sandbox-exec -p` 前缀。
2. **切片 B（策略与运行时，SANBAO-03/04/05/06/28/30）**：只读工具策略未放行只读确定性核算器；商务核算保留 5 项默认成本率与 999 哨兵，缺参仍给伪读数；运行时能力读写存在撕裂且 remint 失败会留下半写状态；Host 意外退出不自动拉起，bridgeStream 缺少帧级与绝对超时。
3. **切片 C（Excel 与更新器，SANBAO-07/09/26/27）**：`.xlsx` 写回台账损坏时可能重置为空并覆写历史；`confirm()` 缺少 `~$` 占用检测、排他锁、`O_NOFOLLOW` 复核与两阶段事务，提交台账失败后仍可能返回 `written`；更新器请求不处理安全重定向、清单顶层与嵌套 `url/version/sha256` 不一致，`stageVerifiedArchive` 监听器不清理且 `update-not-available` 会挂起。
4. **切片 D（仓库门面与 `.scratch`，SANBAO-47，4 处瑕疵）**：`README.md` L180 裸 URL 被全角分号吞入形成死链，快速开始两行裸 URL 同形紧邻全角冒号；身份行仍写「自托管 Logto，OIDC Authorization Code + PKCE」；发布证据漏掉 `0.3.0` 公证发布记录且 `当前重点` 表保留早已退役的「站点」行；仓根跟踪 `.scratch/sidebar-research/scanrow.swift`、`.gitignore` 保留 `.scratch` 白名单例外与旧忽略规则、本地 `.scratch/` 有未跟踪残留，且 `docs/pitfalls-playbook.md` P-51 将已删需清退的临时脚本写为「已落地机制」（一旦移除脚本会导致 `pitfalls-playbook` 门禁判红）。

## Decision

实施 [ADR-0708](../../../adr/ADR-0708.md) D1–D5，按四切片并行收口：

### 切片 A（D1 · SANBAO-01/02/08/23/24/25/29/31/32/40a）

- **SANBAO-01/31/32**：保险箱、身份会话与密封凭证仓库统一区分 `absent / read / corrupt` 与钥匙串瞬态错误。 `safeStorage` 不可用或解密抛错时保留原 `session-vault.sealed.v1` 并返回 `cipher-unavailable` / `cipher-decrypt-failed`；仅物理 JSON/结构/认证头损坏时隔离 `.corrupt-*`。 `identity-refresh-unavailable` 仅切内存离线只读态，磁盘密封会话保留；封堵 `refreshToken === null` 旁路；仅 `identity-refresh-rejected` / fail-closed 与显式 logout 清盘。 `sealed-credential-store` 损坏时隔离并锁存， `setSecret` 返回 `vault-corrupt`，`deleteSecret`/迁移不动原字节。
- **SANBAO-02**：新增 `owner-envelope.ts` 与 `session-residue.ts`。owner 信封 `ownerKey = sha256(issuer + '|' + subject)`，优先使用已验签 `verifiedClaims`，trial/local-byok 回退 `issuer|identityHandle`；仅读写并 flush 当前账号，历史无主文件归入 `legacy-unowned`，旧 schema 仅无名模式回退读且禁自动 flush。 `purgeCommerceSessionResidue` 接线到 logout、local-byok→OIDC 切换与 `401 desktop-token-revoked`，失败经 `failedPaths`/`complete:false`/logout `residuePurge` 可见。
- **SANBAO-08**：`oidc-adapter.ts` 取已验签 `access_token.exp` 与合法正数 `expires_in` 的最小正值计算 `expiresAt`，忽略 `id_token.exp`，缺失/畸形 fail-closed。
- **SANBAO-23**：新增 `sagepack-trust-ring.ts` 编译期官方 Ed25519 公钥环与 `kid` 轮换（`kid=sage-official-ed25519-2026-12`）；删除远程 `bundle.pinnedPublicKeyPem` 读取与自签退化，仅信任编译期公钥环或显式测试注入，测试公钥 `SAGEPACK_TEST_KEY_V1` 与 `../Sage-2.0` 确定性种子对齐。
- **SANBAO-24/25/29/40a**：`ssrf-guard.ts` 完整解析 IPv6 八段与 `::` 压缩，拦截 `::ffff:0:0/96`、NAT64、6to4、ULA、link-local、site-local、multicast、loopback；`model-http-probe.ts` 初始与逐跳 manual redirect SSRF 校验（最多 3 跳，跨源剥离凭证）；`sage-fs.ts` 补齐 `lstat`/`readByteRange`/`writeText`/`editText` 边界校验；`mobile-approval-bridge.ts` LAN 仅绑具体 RFC1918 IPv4（显式 `0.0.0.0`/`::` 归一回环，无私网 IPv4 回退 `127.0.0.1`），`/pair` 每 IP 10 次/60 秒限流 429、连续 5 次错误焚毁 OTP，设置页明示明文 HTTP 风险；`sage-subprocess.ts` 默认 fail-closed 全量 Seatbelt 包裹，既有 `sandbox-exec -p` profile 必须解析且保护根存在有效 `file-read*` deny 且无后续 allow 重开，否则抛 `SageSubprocessSandboxError`。

### 切片 B（D2 · SANBAO-03/04/05/06/28/30）

- **SANBAO-03**：`expert-tool-policy-core.ts` 为 `read-only-advisory` 与 `workspace-authoring` 放行 4 个只读确定性核算器，`write/edit/bash` 仍拒绝；测试覆盖 71 个技能 `requiredCalculators ⊆ allowedCategories` 与高风险拒绝。
- **SANBAO-04**：`commerce-operator-service.ts` 删除 5 项默认成本率与 999 哨兵；缺必填项返回 `INDETERMINATE_MISSING_INPUT` + `missing_fields` + `outputs:null`/`metrics:null`，无可行 ROAS 返回 `null` + `hasFeasibleBreakEvenRoas:false`；bridge 输出诚实弃权 declaration，MCP schema 改 8 项必填并保护弃权判空。
- **SANBAO-05/28/30/06**：`runtime-capabilities-store.ts` 增加三态读取与 add-only 幂等补齐（尊重显式 `false`、保留用户行、损坏文件明确诊断）；`updateRuntimeCapabilities` 使用 `withLocalPatchMutex` 并在写前快照 patch+capabilities，remint 失败双文件回滚并返回明确错误码；新增 `host-supervisor.ts`（readyTimeout、意外退出指数退避上限 30s、主动 stop 不重启、重启前复验 root-lock pid 与 generation/pointer、fetch deadline+AbortController、旧 host 清理）；`host-process.ts` 增加 `onUnavailable`、bridgeStream 帧间 10s idle + 30min 绝对上限；`host/index.ts` 的 `dispatchBridgeAnswer` 对 reject/同步 throw 返回结构化 `bridge-internal-error`；`main/index.ts` 改用 `createHostSupervisor`。

### 切片 C（D3 · SANBAO-07/09/26/27）

- **SANBAO-07/26/27**：`excel-diff-lifecycle.ts` 的 `readLedgerRecords` 升级为 `absent / read / corrupt` 三态；损坏时复制隔离 `.corrupt-<uuid>`（`0600`、同内容去重）且保留原损坏文件，写入遇损坏返回 `ledger-corrupt`，`retryLifecycle` 返回 `blocked`。 `excel-diff-engine.ts` 的 `confirm()` 预检 `~$<basename>`（`excel-file-open-in-excel`），获取 `<basename>.sage-writeback.lock`（`O_CREAT|O_EXCL|O_NOFOLLOW`、`0600`、`finally` 释放，冲突 `excel-writeback-lock-conflict`），单 fd `O_NOFOLLOW` 复核 `ino/mtime/sha256`（外部替换 `excel-original-changed`）；两阶段事务先写 `pending: true` 台账并 `fsync`，替换 `.xlsx` 后台账失败即用 `backupBytes` 原子恢复原 `.xlsx`、清理 pending 台账并返回 `refused`（`excel-ledger-write-failed`），绝不无台账返回 `written`；`listSnapshotDiff`/`rollbackWritebackSnapshot` 遇 `ledger-corrupt` 拒绝，pending 不进入快照列表。
- **SANBAO-09**：`auto-updater.ts` 的 `openValidatedRequest` 支持最多 3 跳 `301/302/307/308` 安全重定向，每跳重跑 `validateUpdateFeedUrl`（HTTPS/SSRF/private-host/credential）；`parseSquirrelManifest` 校验顶层与 `releases[].updateTo` 的 `url`/`version`/`sha256` 及顶层 `version` 与 `currentRelease` 一致性；`stageVerifiedArchive` 委托 `stageLocalFeedWithNativeUpdater`，以 `once` 注册 `update-downloaded`/`error`/`update-not-available` 并在 `finally` 移除全部监听器，`update-not-available` 以错误结算防挂起。

### 切片 D（D4 · SANBAO-47，保留门面与 `.scratch` 细节）

1. **README 修复**：将「公开发布」行及快速开始两行（原裸 URL 紧邻全角标点）改为显式 Markdown 链接；身份行改为 `统一云端账号（OIDC Authorization Code + PKCE / Desktop Bearer）与本地离线主权只读会话`；发布证据补齐 `[0.3.0 公证发布记录](docs/notes/implemented/packaging/2026-12-23-sage-0-3-0-notarized-ga-release.md)`；重写 `当前重点` 表为端云深度协同、多岗位技能扩充、企业工作区治理、知识与检索、发布与更新，彻底删除退役「站点」行。 `README.md` 保持 215 行（>= 210）且全部章节结构完整。
2. **`.scratch` 清理**：执行 `git rm .scratch/sidebar-research/scanrow.swift`；从 `.gitignore` 移除 `.scratch` 白名单例外及旧 `.scratch` 编译产物/`desktop-audit/backup/` 忽略规则，仅保留默认忽略策略注释；清理本地未跟踪 `.scratch/` 残留（`desktop-audit`、`.DS_Store` 等），`.scratch` 目录已不存在。
3. **门禁与常驻断言**：`docs/pitfalls-playbook.md` P-51 的「已落地机制」改引真实存在的 `gate:stitch-visual-parity` 与 `script:scripts/visual-fidelity/compare.mjs`，并如实保留「侧栏宽度无独立门禁」缺口；`apps/sage-shell/test/wave-s3-dynamic-version-and-readme-guard.spec.ts` 新增 README 裸 URL 不得紧邻全角标点断言（附旧 L180 缺陷反例）；`scripts/gate-scope.test.mjs` 新增门禁单测断言 `git ls-files '.scratch/**'` 恒为空且 `.gitignore` 不含 `!.scratch` 白名单例外。
4. **留痕与索引（D5）**：新增 ADR-0708 与本 Note，更新 `docs/adr/README.md` 索引行，并运行 `node scripts/gates/adr-agent-records.mjs --write` 重新生成 `docs/adr/decisions.json`。

## Alternatives considered

- 拆成四篇独立 ADR（每切片一篇）：否决。审计按 Wave H1-Desktop 统一编号与验收，拆散会让 22 项跨篇引用与机器可读决策账本碎片化；以 ADR-0708 承载 D1–D5。
- 仅做症状层修补（只改单测断言或单点 try/catch）：否决。各切片按根因收敛（三态存储、owner 信封、两阶段事务、Host supervisor、编译期信任环、零跟踪门禁）。
- 为原子写或旧债务新增例外登记：否决。`ATOMIC_WRITE_DEBT` 只减不增（ADR-0572 / ADR-0578），冻结文件与 `106/106` 路由零改动。
- 保留 `.scratch/sidebar-research/scanrow.swift` 或把它迁入 `scripts/` 继续作为已落地机制：否决。该脚本是本机临时像素实验工具，不是产品源码或活跃门禁；总账只能点名真实存在的 `gate:` / `script:`。
- 手改 `docs/adr/decisions.json` 或批量改写历史 ADR/Note 的 `.scratch` provenance：否决。派生账本由唯一脚本生成；历史决策记录保持只读。
- 在 `.gitignore` 保留 `.scratch/desktop-audit/backup/` 等旧规则：否决。默认 `*` 已忽略 `.scratch/**`，旧规则指向不存在路径并暗示废弃的白名单边界（ADR-0013）。

## Consequences

- Wave H1-Desktop 四切片完成 22 项审计收口：切片 A 22 个 spec 193/193 与 `tsc --noEmit` exit 0；切片 B 16 文件 253/253、扩展回归 148/148 与 `tsc --noEmit` exit 0；切片 C `excel-diff-engine.spec.ts` 29/29、`wave-d-updater-and-i18n.spec.ts` 9/9、`wave-f6-updater-sha256-and-release-preflight.spec.ts` 5/5；切片 D `wave-s3-dynamic-version-and-readme-guard.spec.ts` 4/4、门禁单测 59/59 与 6 项门禁 check PASS。
- 安全与不丢盘基线提升：合法凭证/离线会话不再因钥匙串瞬态错误被删；多账号不与历史无主数据混账；Excel 台账损坏或写回失败可回滚且绝无无账写盘；更新器与 Host 具备边界校验与失败结算。
- 红线守恒：冻结文件零改动、路由 `106/106` 零新增、base pin 不改；无新增债务或 legacy 回流。
- 遗留风险：SANBAO-23 生产官方 Ed25519 公钥环需在 GA Store 供货前与离线签名公钥对齐；Excel 排他锁按单文件粒度，不含跨进程全局台账写锁；Host 重启退避上限 30s 且默认无最大次数上限；历史 ADR-0124/0125 与既有 Notes 的 `.scratch` provenance 引用保留只读。

## Verification

- 切片 A（recorded）：核心与修改 22 个 spec 193/193 pass，扩展回归 15 文件 134/134 pass，安全 helper 6 文件 55/55 pass，`tsc --noEmit` exit 0。
- 切片 B（recorded）：16 文件 253/253 pass，扩展回归 148/148 pass，`tsc --noEmit` exit 0。
- 切片 C（recorded）：`excel-diff-engine.spec.ts` 29/29、`wave-d-updater-and-i18n.spec.ts` 9/9、`wave-f6-updater-sha256-and-release-preflight.spec.ts` 5/5 等全部 pass。
- 切片 D（本切片实测）：
  - `node scripts/gates/adr-agent-records.mjs --write`：已生成 `docs/adr/decisions.json`（708 篇 ADR / 587 篇有决策块 / 121 篇豁免）。
  - `node scripts/gates/adr-agent-records.mjs`：PASS（708 / 587 / 121 / 2787 条 machine-readable decision）。
  - `node --test scripts/gates/adr-agent-records.test.mjs scripts/gates/docs-links.test.mjs scripts/gates/pitfalls-playbook.test.mjs scripts/gate-scope.test.mjs`：59/59 pass。
  - `cd apps/sage-shell && node scripts/test.mjs run test/wave-s3-dynamic-version-and-readme-guard.spec.ts`：4/4 pass。
  - 直接运行 6 项门禁 check：`gitignore-whitelist`、`adr-index`、`adr-note-links`、`adr-agent-records`、`pitfalls-playbook`、`docs-link-integrity` 全部 PASS。
  - `git diff --check`：exit 0；`git ls-files '.scratch/**'`：0 行；冻结文件改动：none；`README.md`：215 行。
