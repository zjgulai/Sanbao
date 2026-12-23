---
title: Wave H2-Desktop 27 项审计收口与 D2 门禁/文档治理记录
doc_type: note
module: sage-shell
topic: wave-h2-desktop-audit-closure
status: stable
created: 2026-12-23
updated: 2026-12-23
owner: self
source: human+ai
---

# Wave H2-Desktop 27 项审计收口与 D2 门禁/文档治理记录

- 决策：[ADR-0709](../../../adr/ADR-0709.md)
- 分支审查归档：[2026-12-23-branch-review-store-workflows-e9f9e686.md](../architecture/2026-12-23-branch-review-store-workflows-e9f9e686.md)
- 权限白名单：[macos-entitlements-allowlist.md](../../../security/macos-entitlements-allowlist.md)
- 产品事实源：[packaging-sage/product.json](../../../../packaging-sage/product.json)
- 参考前波：ADR-0708（Wave H1-Desktop 审计收口）

## Problem

Wave H2-Desktop 审计登记 27 项 SANBAO 问题（SANBAO-10..22、33..46）与专项/跨仓项 XREPO-07/08/09/12/18、RT-028、SB-Q2（GATE-ADM-7D）及 SB-Q3（旧分支审查归档）。基线 `17c61c7` 仅含前序切片的局部草稿（`ADR-0709.md` 仅 33 行、`macos-entitlements-allowlist.md` 误存 plist XML、分支归档仅 16 行统计片段），尚缺完整的四切片决策边界、可执行门禁加固与机器可读决策账本。

具体待收口问题包括：

1. **切片 A（AccessPlan、深链与计费账户，SANBAO-10/11/12/13/14/16/41 + XREPO-08/09/12/18）**：`retainSafe=false` 无法撤回全部新增资源且可能误伤内置 53 席；失败态仍写 `automationStore`；抽屉对 `failed_terminal` 展示假重试与裸 slug/虚构版本；深链冷启动 LIFO 且双消费竞态、`workflow-detail-drawer` 伪造 `sage://workflows/<slug>`；Credits 缓存不即时失效、企业/商业计费主体被 `account.kind === 'personal'` 硬锁；生产代码残留 `simulateFailureCode` 后门与占位 SKILL.md 合成、幽灵 `operating_scope.account_label`、MCP OAuth 端点校验过宽与 AP/AR 原因码未覆盖 27/27。
2. **切片 B（运行时、安全与静态准入，SANBAO-17/33/34/39/40b/42/43/44/45 + SB-Q2）**：企微回调无时间窗；巡检 1000ms `setInterval` 轮询 SQLite；诊断计数恒 `unknown` 且路径脱敏不全；`--expose_gc` 常驻；JWK 未验 `use`/`key_ops`、导航 URL 解析异常未 fail-closed、重放门禁空事件流可能放过；公式保持补丁无收敛上限；静态供给准入 `GATE-ADM-7D` 缺少独立可测实现与 `bridge-endpoints.ts` Wave 2 拆分登记。
3. **切片 C（卖家体验与持久化，SANBAO-15/18/35/36/46 + RT-028）**：启动弹窗与渠道/自动化/扩展设置页暴露工程黑话；工作流页存在 `content-review` 硬注入与「准备中」冲突、Onboarding 切模型提前写 `completed`；收件分拣仅存内存 state 重启丢失；知识中心单人模式未折叠组织/公司层，且 `observed-pages.tsx` 仅余 10 行空间。
4. **切片 D（发布治理、门禁与分支归档，SANBAO-19/20/21/22/37/38 + XREPO-07 + SB-Q3）**：更新清单缺 `--dmg` 元数据；归属矩阵未显式区分 `mockKeychain` 与 `releaseVerified`；版本/legacy/项目号/证据 YAML 元数据漂移；live-check 写白名单过宽；`gate-zero-telemetry` 缺国内遥测词库与 `packaging-sage/` 扫描；`gate-ipc-security` 未检测 `fs/promises` 异步写原语；`entitlements.plist` 缺最小权限白名单文档与门禁锁定；旧 `origin/feat/store-workflows @ e9f9e6865` 分支需实测审查归档而非盲合。

## Decision

实施 [ADR-0709](../../../adr/ADR-0709.md) D1–D5，按文件正交四切片并行收口；D2（`worker-gates-docs`）负责门禁加固（SANBAO-38 遥测/IPC/entitlements）、SB-Q3 分支归档与 ADR-0709/过程记录全套落盘：

### 切片 A（D1 · AccessPlan、深链与计费账户）

- `access-plan-coordinator.ts`：mounter 返回 ownership receipt，`retainSafe=false` 完整回滚本次新增未复用资源（skill/playbook/KB `.sagepack`/extension/seatBinding/预注册 connector），保护内置 53 席；`partial_blocked`/`failed` 不写 `automationStore`；补齐 `overallState` 的 `pending` 映射并删除不可达 `unknown`。
- `access-plan-pairing-drawer.tsx` / `access-plan-item-mounters.ts`：`failed_terminal` 禁用假重试；展示 preview DTO 真实 `displayName`/`version`（缺失显示「版本信息未提供」）；移除硬编码 `mcp.sagegogo.com` 与伪造每日 `09:00` 自动化。
- `store-deeplink-intake.ts` / `use-access-plan-deeplink.ts` / `workflow-detail-drawer.tsx`：冷启动队列改 FIFO `shift()` 逐条排空；消费 `readPendingStoreAccessPlan()` 返回值消除双消费；无 `connectUri` 不拼接假 `sage://workflows/<slug>`。
- `cloud-commerce-session-service.ts` / `desktop-governance-client.ts` / `desktop-store-client.ts` / `billing-account-store.ts`：store-start/cancel/accept/appeal 成功后失效并重刷 Credits 缓存；解除 `personal` 硬锁，优先 `activeBillingAccountId` 支持 personal/enterprise/business，多账户未选返回 `store-account-selection-required`。
- `access-plan-item-mounters.ts` / `main-access-plan-wiring.ts` / `mcp-oauth.ts` / `reason-copy.ts` / `billing-account-modals.tsx`：删除 `simulateFailureCode` 后门与占位 `SKILL.md` 合成（缺包返 `skill-artifact-missing`）、移除幽灵 `operating_scope?.account_label`、`isAllowedEndpointUrl` 经 `checkSsrfUrl` 拦截私网并限定同源/受信任官方域名、补齐 14 个 AP/AR 错误码映射至 27/27、426 `upgrade_required` 主按钮触发更新检查。

### 切片 B（D2 · 运行时安全、诊断与 GATE-ADM-7D）

- `inbox-provider-wecom-webhook.ts`：`verifyWecomSignature` 增加 ±1h 时间窗（过期 401）并复用持久去重。
- `cybernetic-patrol-engine.ts` + `patrol-sqlite-store.ts`：废除 1000ms `setInterval` SQLite 轮询，改为按 `nextPendingRecheckDueAtMs()` 动态 `setTimeout`（含抖动）与 30s `reconcileOrphans` 周期，保持 `unref`/`stop`/防重入。
- `diagnostics-bundle.ts` / `boot-host-hydration.ts` / `model-config.ts` / `main/index.ts`：诊断注入真实 3 项计数，`scrubMachinePath` 补 `/g`、Windows 路径与 `e.name` 脱敏并导出脱敏 `detail`（不导出原始日志正文）；记录水合失败诊断码；`--expose_gc` 降为显式诊断环境变量开关；`model-config` 有界并发并 `0600` 持久化测通摘要（随配置 revision 失效）。
- `refresh-continuity.ts` / `jws.ts` / `window.ts` / `login-page.tsx` / `matter-replay-gate.ts` / `formula-preserving-patcher.ts` / `watch-source.ts`：双向 Set 等价；JWK `use==='sig'` 与 `key_ops` 含 `verify`（兼容未声明合法密钥）；`will-navigate` `new URL` 异常 fail-closed `preventDefault()` 并保留 `stage:'identity'` HTTP 200；试用按钮 `disabled={busy}` 与官方条款/隐私外链；重放空流/缺 `required_core_events` fail-closed `passed:false`；公式补丁收敛检测上限 16 轮；`watch-source` 注释修正与热更新单测。
- SB-Q2（Option A）：独立实装 `CapabilityFactRecord` 与 `GATE-ADM-7D` 静态供给准入七维校验器，与 `GATE-RUN-7D` 清晰分离；`docs/notes/implemented/architecture/2026-12-23-bridge-endpoints-wave2-split-plan.md` 登记 Wave 2 拆分计划。

### 切片 C（D3 · 卖家零黑话、工作流筛选、RT-028 与体验整合）

- 启动弹窗、渠道/自动化/扩展/设置页去除工程黑话，技术参数移日志或 `data-tech-detail`；首页 BYOK 卡改为「配置自有模型密钥（高级）」（保留 `试试这些`）；`gate-ui-terminology.mjs` 覆盖 `src/product/commerce/`、修复全局 `/g` 计数并扩充非契约警告词库（不动 24 条契约规则）。
- `workflows-pane.tsx` 去硬注入、单一目录真源 live 置顶 + 「仅看可试跑」筛选 + 可折叠筹备中路线图；`OnboardingPage` 目录单源且第 2 步切模型保持 `step===2`。
- RT-028：`ignoredIds`/`handledIds` 经既有设置/收件路由动作按 `ownerKey` 隔离落盘 `0600`（严禁新增第 107 条路由），重启不丢、换号隔离。
- SANBAO-46：收件页复用 `/.sage/attention` 聚合；专家页按经营画像置顶；知识中心单人模式默认折叠组织/公司层并抽独立子组件（`observed-pages.tsx <= 410L`）；设置 tools/models 增加直达「扩展」按钮。

### 切片 D（D4 · 发布治理、门禁加固与 SB-Q3 归档）

- D1 发布/证据面：`write-update-manifest.mjs` 支持 `--dmg`/自动探测输出 `dmg_url`/`dmg_sha256`/`dmg_size_mb`；`root-ownership-matrix.mjs` 输出 `mockKeychain`/`keychainMode`/`artifactValid`/`releaseVerified`；`package.json` 对齐 `0.3.0`、`release/2.5.0*` 标 legacy、`AGENTS.md`/stitch metadata 统一项目号 `11167952065278097692`、`ADR-0687.md` 补 36+ 演进注记、仅修 `WP-D01-06.md`/`WP-D08-10.md` 顶部 YAML；`desktop-live-check.mjs` 写白名单收紧至精确 `method+pathname+body.action`；`generate-sage-assets.mjs` 保留既有 `approval/releaseGate` 真值；stitch 门禁注释更新 158 屏并标 `HISTORICAL-DIGEST-ONLY`。
- D2 门禁与文档面（本切片实改）：
  - `scripts/gates/gate-zero-telemetry.mjs`：保留 P-02 全部空射程/空观察判红，扩充国内遥测与统计/APM 域名及 SDK 词库（百度统计、腾讯 MTA/Beacon、友盟、TalkingData、GrowingIO、神策、CNZZ、诸葛、ThinkingData、巨量/字节、个推、极光、Fundebug、OneAPM、听云），并把 `packaging-sage/`（跳过 `staging`/`release`）纳入扫描；更新 `gate-zero-telemetry.test.mjs`。
  - `scripts/gates/gate-ipc-security.mjs`：新增 import 绑定级 `fs/promises` 异步写/删原语检测（`writeFile`/`appendFile`/`unlink`/`rm`/`rename`/`copyFile`/`truncate`/`cp`，支持具名/别名/命名空间/`fs.promises` 形态），避免把 `options.rename`/`matterLinks.unlink` 误报为文件系统调用；新增 `scripts/gates/gate-ipc-security.test.mjs`。
  - `docs/security/macos-entitlements-allowlist.md`：重写为完整 Markdown 白名单，逐项登记 `packaging-sage/entitlements.plist` 三项最小权限理由与禁止项（`get-task-allow`、`app-sandbox`、`allow-dyld-environment-variables`）；在 `scripts/gate-scope.test.mjs` 增加双向一致性锁定测试与反向自测。
  - `docs/notes/implemented/architecture/2026-12-23-branch-review-store-workflows-e9f9e686.md`：按 SB-Q3 Option A 重写审查归档，含 `git log`/`git diff --stat`/merge-base/ blob 哈希实测证据与 47 文件逐项评估。
  - `docs/adr/ADR-0709.md`、本过程 Note、`docs/adr/README.md` 索引与 `docs/adr/decisions.json`（由 `adr-agent-records.mjs --write` 生成）。

## Alternatives considered

- 拆成四篇独立 ADR：否决。Wave H2 按统一审计编号验收，拆散会造成 27 项 SANBAO 与 XREPO/RT/SB-Q 引用及派生决策账本碎片化；延续 ADR-0708 单篇总决策（D1–D5）。
- 盲合 `origin/feat/store-workflows @ e9f9e6865` 或按文件 cherry-pick：否决。实测分支落后基线 353 提交、两点分叉 2126 文件、旧路由分母 `99→100`、会覆盖现行 649 行 `workflows-pane.tsx` 与 `main/commerce/*`；采用 Option A 只读归档。
- 仅做症状修补或保留旧默认值/后门：否决。各切片按根因收敛（ownership receipt 全回滚、移除 `simulateFailureCode`、动态巡检调度、静态 GATE-ADM-7D、import 绑定级 IPC 异步写检测、plist/allowlist 双向锁定）。
- 为 RT-028 新增第 107 条路由：否决。复用既有设置/收件路由动作即可按 `ownerKey` 隔离落盘 `0600`，保持 `106/106` 零新增。
- 新增门禁豁免、手改 `decisions.json` 或虚构其他切片测试数字：否决。豁免只减不增（ADR-0014/ADR-0578），派生账本由唯一脚本生成；其他切片与合龙终审数字由 coordinator 统一复验。

## Consequences

- Wave H2-Desktop 27 项 SANBAO、XREPO-07/08/09/12/18、RT-028、SB-Q2 GATE-ADM-7D 与 SB-Q3 全部纳入收口；四切片文件正交，源码主边界由 A/B/C/D1 提交，D2 独立提交门禁脚本、测试、entitlements 白名单文档、分支归档 Note、ADR-0709、过程 Note、ADR 索引与派生决策账本。
- 红线守恒：六个冻结文件（`contracts-pin.json` 保持 `049ea001` 36/36、`packaging-sage/product.json` 保持 `0.3.0`、`assets/sage/manifest.json`、两份 `docs/specs/2026-11-26-billing-accounts-*.json`、`apps/sage-shell/DESIGN.md`）0 字节改动；路由分母 `106/106` 零新增；base pin 不改、无新增豁免或 legacy 回流。
- 临界护栏说明：`apps/sage-shell/src/main/index.ts <= 1,460L`（基线 1,430L）、`apps/sage-shell/src/product/app/desktop/client/client-readout-parsers.ts <= 620L`（基线 613L）、`apps/sage-shell/src/product/app/desktop/extensions/extensions-page.tsx <= 400L`（基线 306L）、`apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx <= 420L`（基线 410L，切片 C 要求 `<= 410L`）；`apps/sage-shell/lib/main/desktop-bundle.js <= 3,360,000 B`。
- 遗留风险：SB-Q2 仅提供静态供给准入 `GATE-ADM-7D`，不冒称运行态 `GATE-RUN-7D` 已就绪；旧 `feat/store-workflows` 分支保持只读归档；四切片全量单测、`typecheck`、门禁与构建读数待 coordinator 终审合龙统一复验。

## Verification

### 本切片 D2 实跑记录

- `node --test scripts/gates/gate-zero-telemetry.test.mjs`：8/8 pass（含 P-02 空射程/空观察、国内遥测域名与 SDK 词库、`packaging-sage/` 扫描与 `staging`/`release` 排除）。
- `node --test scripts/gates/gate-ipc-security.test.mjs`：7/7 pass（含 8 个 `fs/promises` 原语、别名/命名空间/`fs.promises`、非文件系统 `.rename/.unlink` 防误报、只读/注释不误报）。
- `node --test scripts/gates/gate-wave0-selftest.test.mjs`：35/35 pass（原 Wave 0 门禁自测无回归）。
- `node --test --test-name-pattern="entitlements allowlist" scripts/gate-scope.test.mjs`：2/2 pass（plist 与 allowlist 双向一致 + 缺项/多项/值漂移/禁止权限反向自测）。
- `node --test scripts/gates/adr-agent-records.test.mjs`：20/20 pass。
- `node scripts/gates/adr-agent-records.mjs --write`：`已写入 docs/adr/decisions.json：709 篇 ADR，588 篇有决策块，121 篇豁免`；随后 `node scripts/gates/adr-agent-records.mjs` 自检：`PASS  扫描 709 篇 ADR；有决策块 588 篇；豁免 121 篇；共 2792 条 machine-readable decision；基线（HEAD）豁免 121 篇，本项核对「只减不增」`。
- `node --test scripts/gates/adr-agent-records.test.mjs scripts/gates/docs-links.test.mjs`：31/31 pass；并直接核验 `adr-index` 与 `adr-note-links` 均 `passed: true`（0 violations）、四份新增/重写文档相对链接 `docs-link-integrity` `passed: true`。
- 冻结文件核对：`git diff --name-only` 对 `contracts-pin.json`、`packaging-sage/product.json`、`assets/sage/manifest.json`、`docs/specs/2026-11-26-billing-accounts-*.json`、`apps/sage-shell/DESIGN.md` 输出为空（0 字节改动）。

### 整体四切片终审

- 切片 A/B/C/D1 的源码单测、`pnpm --dir apps/sage-shell run typecheck`、`pnpm run test:gate` 与合龙终审读数由 coordinator 在合龙分支统一复验，本文不预填未实测数字。
