---
title: Sage 全仓方案盘点、冲突消解与统一交付统筹路线图
doc_type: workflow
module: sage-shell
topic: sage-unified-delivery-orchestration
status: active
created: 2026-12-01
updated: 2026-12-03
owner: self
source: human+ai
---

# Sage 全仓方案盘点、冲突消解与统一交付统筹路线图

本文是 Sage 桌面端在完成架构降熵治理收官（`AW-06c` + `N8`）之后，统筹全仓现行方案、规格、执行票据与 ADR 冲突消解后的单一执行总览（Wave 2A–2F）。各领域细节仍在各自 ADR、规格与执行票据维护，本文只保留状态索引、依赖 DAG、热文件串行锁与波次编排。

---

## 1. 全仓方案 / 规格 / 票据 / ADR 盘点分类（MECE）

### 1.1 已收官治理与安全基座（Completed Foundation · `ADR-0549`–`ADR-0584`）

| 范围 | 权威 ADR / 计划 | 状态 | 核心约束与产出 |
| --- | --- | --- | --- |
| 分层方向、原语归一、目录花名册 | [ADR-0549](../adr/ADR-0549.md)–[ADR-0571](../adr/ADR-0571.md) · [治理总纲](2026-11-29-architecture-entropy-governance-plan.md) | **已完成** | 11 层有向无环图、`base/` 零外部依赖、`HOST_LIB_FILES` 闭包、`MODULE_ROSTERS`、`dsh-peer-version` 唯一源（`0.2.2-rc.5`） |
| 桌面端静态卖家语文案与九轮视觉改造 | [ADR-0575](../adr/ADR-0575.md) | **已完成** | `ui/copy-catalog.ts`、`theme-tokens.ts` 语义变量、`4px` 栅格与 `DESIGN.md` 尺度门禁 |
| slash 命令 attempt 闭合与 `G-16` 余量 | [ADR-0576](../adr/ADR-0576.md) | **已完成** | `session/durable-command`、`main/index.ts` 收敛至 `1,616 / 1,680` 行 |
| 原子写债务清空（`AW-01`–`AW-05`） | [ADR-0572](../adr/ADR-0572.md)–[ADR-0579](../adr/ADR-0579.md) · [原子写票据](2026-11-30-atomic-write-debt-tickets.md) | **已完成** | 统一 `persistence/atomic-json-store.ts`（`writeAtomicJson0600`/`Fsync`/`writeAtomicBytes0600`），`ATOMIC_WRITE_DEBT` 清零 |
| 数据文件路径与唯一写者封闭集（`AW-06a/b/c`） | [ADR-0580](../adr/ADR-0580.md)–[ADR-0582](../adr/ADR-0582.md) | **已完成** | `64` 键 `DATA_FILES`、`DATA_FILE_WRITERS`、`SHARED_ROOT_FILE_WRITERS`、`DYNAMIC_OR_NON_DATA_ROOT_WRITERS`；`UNENUMERATED_DATA_FILE_WRITERS` 清零 |
| 环境变量账本与探针日志归一（`N8`：`G-12A` + `G-12B`） | [ADR-0583](../adr/ADR-0583.md) · [ADR-0584](../adr/ADR-0584.md) | **已完成** | 零依赖 `base/env-registry.ts`（37 键 + 门禁）、零值导入 `base/probe-log.ts`（入 `HOST_LIB_FILES` + 8 模块归一）；`gate:full` 67/67 通过 |

### 1.2 现行 6 套产品交付套组（Active Product Delivery Suites · `ADR-0585`–`ADR-0590`）

| 顺位 | 套组主题 | ADR | 规格（Spec） | 执行票据（Tickets） | 票数概览 | 当前阶段 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Chat-UI/UX 动态执行面 | [ADR-0585](../adr/ADR-0585.md) | [chat-ui-ux-spec](../specs/2026-11-30-chat-ui-ux-dynamic-surface-spec.md) | [chat-ui-ux-tickets](2026-11-30-chat-ui-ux-dynamic-surface-tickets.md)（`CUX-01`–`CUX-17`） | 17 票 | **Wave 2B 第七/八批完成 `CUX-01`–`07`；Wave 2E 完成 `CUX-08`–`10`（[ADR-0599](../adr/ADR-0599.md)）、`CUX-11`（`partial` · [ADR-0600](../adr/ADR-0600.md)）、`CUX-12`–`14`（[ADR-0601](../adr/ADR-0601.md)）与 `CUX-15`–`17`（[ADR-0602](../adr/ADR-0602.md)）；`CUX-01`–`17` 全量代码落地（仅 `CUX-11` 视觉补验待续）** |
| 2 | Native Agent 缺口治理 | [ADR-0586](../adr/ADR-0586.md) | [native-agent-spec](../specs/2026-11-30-native-agent-gap-spec.md) | [native-agent-tickets](2026-11-30-native-agent-gap-tickets.md)（`NA-01`–`NA-11`） | 10 实施/评测（`NA-00`/`D1` 已闭合） | **Wave 2A–2F 完成 `NA-01`/`03`–`11`（[ADR-0606](../adr/ADR-0606.md) 闭合 `NA-08`/`09`/`10`；仅余可选 `NA-02` 保留 `blocked`）** |
| 3 | 桌面端「工作区」双视图重构 | [ADR-0587](../adr/ADR-0587.md) | [workspace-ux-spec](../specs/2026-11-30-workspace-page-ux-redesign-spec.md) | [workspace-ux-tickets](2026-11-30-workspace-page-ux-redesign-tickets.md)（`WSX-01`–`WSX-09`） | 9 票 | **Wave 2B–2D 完成 `WSX-01`–`08`＋`WSX-09` 20 帧实窗视觉核验（仅 `surface-map.json` 依 `BR-03` 待翻绿）** |
| 4 | 外部 MCP 知识库与专家绑定 | [ADR-0588](../adr/ADR-0588.md) | [mcp-kb-spec](../specs/2026-12-01-mcp-external-kb-expert-binding-spec.md) | [mcp-kb-tickets](2026-12-01-mcp-external-kb-expert-binding-tickets.md)（`MKB-01`–`MKB-10`） | 10 票 | **Wave 2B/2C 完成 `MKB-01`–`09`（自动化 E2E `MKB-10` 已就绪，真机实操待用户验收）** |
| 5 | 静态页面 UI/UX 全域 MECE 优化 | [ADR-0589](../adr/ADR-0589.md) | [static-shell-spec](../specs/2026-12-01-static-shell-uiux-mece-upgrade-spec.md) | [static-shell-tickets](2026-12-01-static-shell-uiux-mece-upgrade-tickets.md)（`SUI-01`–`SUI-10`） | 10 票 | **全部完成（Wave 2B `SUI-01`–`04` + Wave 2D `SUI-05`–`10` / `ADR-0598`）** |
| 6 | 全页面待接线与未闭环功能收口 | [ADR-0590](../adr/ADR-0590.md) | [unwired-e2e-spec](../specs/2026-12-01-unwired-features-e2e-closure-spec.md) | [unwired-e2e-tickets](2026-12-01-unwired-features-e2e-closure-tickets.md)（`E2E-01`–`E2E-14`） | 14 票 | **全部完成（Wave 2A–2E 完成 `E2E-01`–`13`；Wave 2F 第二批 [ADR-0607](../adr/ADR-0607.md) 完成 `E2E-14`，`14/14` 全数清零）** |

### 1.3 既有长线基线与受控挂起项（Baselines & Deliberately Blocked）

| 范围 | 文档入口 | 状态 | 边界说明 |
| --- | --- | --- | --- |
| 桌面复用总表（`BR-01`–`53`） | [ADR-0542](../adr/ADR-0542.md) · [复用票据](2026-11-26-billing-accounts-desktop-reuse-tickets.md) | **部分完成 / 权威基线** | `BR-01`/`02`/`04`/`05`/`18`/`19`/`20`/`40`/`41`/`52` 已完成；`BR-11`/`12` 由 `ADR-0587` 承接，`BR-08` 45 帧由 `ADR-0585` `CUX-08`/`11` 承接，Bucket B/D 商务项由 `ADR-0590` `FeatureGate` 诚实纳管 |
| 账号统一与云端 OIDC | [ADR-0541](../adr/ADR-0541.md) · [account-unification](2026-11-25-account-unification-logto-tickets.md) | **云端前置待接入** | 对应 `FeatureGate` `'auth.oidc-cloud'` |
| 数据根身份守卫（`BR-03` / `BR-54`–`78`） | [ADR-0543](../adr/ADR-0543.md) · [root-ownership](2026-11-26-sage-root-ownership-tickets.md) | **`BR-66` 阻塞 / `BR-61` 待签认** | `BR-66`（RG04）因 `test:electron` 探针超时保留 deliberate blocked；`BR-67`–`78` 处于 `awaiting-signoff`，不在 Wave 2A–2F 范围内 |
| 签名与公证、外资产与历史合同 | [ADR-0538](../adr/ADR-0538.md)/[0539](../adr/ADR-0539.md)、[Sanbao 集成](2026-10-05-sanbao-in-sage-integration-tickets.md)、[外部资产](2026-11-29-external-assets-integration-plan.md) | **独立历史/打包轨** | 默认隔离，不与桌面/运行时波次混改 |

---

## 2. 跨文档冲突消解台账（2026-12-01 已落盘修复）

1. **`ADR-0581` 编号冲突**：远程与治理链已占用 `ADR-0581`（`AW-06b`）、`ADR-0582`（`AW-06c`）、`ADR-0583`（`G-12A`）、`ADR-0584`（`G-12B`）；6 套产品设计套组统一顺延定号为 `ADR-0585`–`ADR-0590`，全仓 `decisions.json` 590 篇连续无断号。
2. **`DATA_FILE_WRITERS` 封闭写者集（[ADR-0581](../adr/ADR-0581.md)/[ADR-0582](../adr/ADR-0582.md)）**：`ADR-0586`（`NA-02`/`03`）、`ADR-0588`（`extensionsMcpMetadata`/`knowledgeExpertBindings`/`sessionsContextBindings`）、`ADR-0590`（`E2E-04`/`E2E-12`）新增任何 `DATA_FILES` 键时必须同步登记 `DATA_FILE_WRITERS`；`E2E-04` 启用 webhook CRUD 写盘时必须把 `DATA_FILE_WRITERS.domainWebhookSources` 由 `'read-only'` 改写为 `'main/domain/webhook-source.ts'`。
3. **`G-12`（[ADR-0583](../adr/ADR-0583.md)/[ADR-0584](../adr/ADR-0584.md)）与 `NA-06`（[ADR-0586](../adr/ADR-0586.md)）分层边界**：`base/env-registry.ts`（37 键 env）与 `base/probe-log.ts`（8 模块探针控制台日志）已收口；`NA-06` 仅负责 `main/observability/main-logger.ts` 持久化 `0600` 轮转日志与 `crashReporter`，禁止触碰 `probe-log.ts`、JSON-RPC stdout 与 `runtime.ts` scrub。
4. **MCP `SSE` 退役单一负责人**：`MKB-07`（[ADR-0588](../adr/ADR-0588.md)）独占 `mcp-form.tsx` `SSE` 移除改动；`E2E-11` E01 仅保留回归验证。
5. **收件箱布局与热点文件串行约束**：`E2E-07` 须协同 `SUI-07` / `SUI-08` 先完成 `inbox-channels-drawer.tsx` 与 `matter-partition-page.tsx` 布局重整后再接入漏斗与企微回调。

---

## 3. 热文件串行锁与行数红线

| 关键资源 | 当前状态 / 约束 | 串行持有顺序 |
| --- | --- | --- |
| `apps/sage-shell/src/product/app/desktop/page.tsx` | **782 / 800 行**（余量 18 行） | 严禁直接增量追加！任何接入前必须先拆出子视图/路由装配辅助模块：`SUI-07`–`09` + `WSX-07` + `CUX-08/09` + `CUX-11` + `CUX-14` + `CUX-15/16` + `E2E-09`（抽离 [playbook-actions.ts](../../apps/sage-shell/src/product/app/desktop/experts/playbook-actions.ts)）+ `E2E-11`（透传 `notifications`）+ `E2E-12`（透传 `onUpdated`/`onDeleted`）已收口 |
| `apps/sage-shell/src/main/index.ts` | **1,654 / 1,680 行**（余量 26 行） | `NA-06`/`NA-01`/`MKB-05`、`CUX-12`–`16`（[session-ux-wiring.ts](../../apps/sage-shell/src/main/session/session-ux-wiring.ts)）、`E2E-11`–`12` 与 `E2E-14`（接入 [caller-gate.ts](../../apps/sage-shell/src/main/shell/caller-gate.ts) + `CB1` `readVerifiedOrigin`/`readActiveSession`/`hasReadPolicy`）已落盘；后续新增路由装配一律继续拆出 `main/session/` 或 `main/main-*-wiring.ts` |
| `apps/sage-shell/src/product/app/desktop/styles.ts` | **744 / 800 行**（余量 56 行） | 已合入 `SAGE_SESSION_CSS`（[styles-session.ts](../../apps/sage-shell/src/product/app/desktop/session/styles-session.ts) `99` 行）并清理 `.mobile-*` 死样式；已按用户裁决完成 [ADR-0608](../adr/ADR-0608.md) Option C 包体瘦身专项（`desktop-bundle.js` 由 `5,611,505` B 压降至 `3,265,249` B，`-41.8%`）并在 `build-renderer.mjs` 与 `paper-tiger-waves-01-to-68.ts` 恢复 **`3,600,000` 字节**硬预算门禁 |
| `apps/sage-shell/src/product/app/desktop/session/session-view.tsx` | **652 / 800 行**（余量 148 行） | `CUX-08/09/10/14` 已收口（`SessionMainColumn` + `SessionComposerSlot` + `useSessionSuggestions` 已接入） |
| `apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx` | **769 / 800 行**（余量 31 行） | `CUX-17` 抽离 [composer-chip-strip.tsx](../../apps/sage-shell/src/product/app/desktop/composer/composer-chip-strip.tsx) ＋ `E2E-13` 词首 `@`/`#` 与 IME 护栏已落盘；后续增改须先拆子模块 |
| `apps/sage-shell/src/appservice/route-authority-matrix.json` + `route-skeleton.ts`（`L2`） | `route-authority` + `policy-grant-reconcile` 强门禁 | 严格串行：`WSX-06` → `MKB-05/06` → `CUX-13/14`（[ADR-0601](../adr/ADR-0601.md)）→ `CUX-15/16`（[ADR-0602](../adr/ADR-0602.md)）→ `E2E-12`（[ADR-0605](../adr/ADR-0605.md)）→ `E2E-14`（[ADR-0607](../adr/ADR-0607.md) 已落盘：`99` 路径 / `111` 记录 / `CB1` `complete` / `0` `violation`） |
| `apps/sage-shell/src/host/bridge-endpoints.ts` + `protocol.ts`（`L1`） | Host 运行时闭包 + `HOST_LIB_FILES` 校验 | 严格串行：`NA-11` → `MKB-04/05` → `CUX-15` |

---

## 4. 统一交付依赖 DAG 与分波执行路线（Wave 2A–2F）

```text
Wave 2A（立即开工 · 零锁冲突基础件）
  ├── E2E-01（ADR-0590 · FeatureGate 单一真相表 + FeatureGateNotice）  [本轮启动]
  ├── NA-05 （ADR-0586 · Playbook Verifier 严格 fail-closed）        [本轮启动]
  └── 并行无冲突队列（Wave 2B 前续预制）：NA-04, NA-07, CUX-01..07, WSX-01..04, MKB-01..03, SUI-01..04

Wave 2B（主进程运维/可观测/存储底座 · 不碰 L1/L2）
  └── NA-06（日志+崩溃转储）→ NA-01（遥测 v1）→ E2E-02/03/04/05（CRUD 存储与 QR）→ MKB-04（MCP 写透传）

Wave 2C（L1 / L2 路由与 Host 桥串行窗口）
  └── WSX-06（目录预检+候选令牌）→ MKB-05/06（KB/上下文绑定路由）→ NA-11（MGT 顾问桥）→ NA-03（本机 token 上限）

Wave 2D（桌面壳静态页与双视图重整 · 先拆后合）
  └── SUI-05/06/07/08（左侧栏两分类+首页 780px+收件抽屉）→ WSX-05..09（工作区双视图）→ MKB-07..10 → E2E-07

Wave 2E（Chat 动态面切换 + 全页面业务闭环）
  └── CUX-08..17（执行流+Action Dock+rAF/Settling）→ SUI-09 → E2E-06/08/09/10/11/12/13

Wave 2F（全量安全准入与多维回归封口）
  └── NA-08/09/10（试点评测+suffix+global 召回）→ E2E-14（6 violation 清零 + 30 未建词清零）→ SUI-10 & `pnpm run gate:full`
```

---

## 5. 执行进度追踪表

| 波次 | 纳入票据 | 状态 | 实证提交与门禁读数 |
| --- | --- | --- | --- |
| **Phase 0** | `AW-06c`（[ADR-0582](../adr/ADR-0582.md)）、`N8 / G-12A`（[ADR-0583](../adr/ADR-0583.md)）、`N8 / G-12B`（[ADR-0584](../adr/ADR-0584.md)） | **已完成** | `d9b6ad20c`、`53b92073b`、`1103135e4`；`pnpm run gate:full` 67/67 通过（`sage-idle-render` `productFrames=0`） |
| **Phase 1** | 主检出合入 + `ADR-0585`–`0590` 改号 + 5 项跨文档修补 + 统一路线图 | **已完成** | 本文件；`adr-agent-records`（590 篇 ADR / 2310 决策）、`adr-index`、`adr-note-links` 与 `docs-link-integrity` 全部通过（全仓 `pnpm run gate` 随 Wave 2A 总验执行） |
| **Wave 2A** | `E2E-01`（[ADR-0590](../adr/ADR-0590.md)）、`NA-05`（[ADR-0586](../adr/ADR-0586.md)） | **已完成（已推远程）** | `66e7f5350`；`tsc`、5 套件单测（37/37）、架构规则自测（34/34）与主检出 `pnpm run gate` 66/66（objects=1308/1308）通过 |
| **Wave 2B（第一批）** | `NA-04`、`NA-07`、`NA-06`（[ADR-0586](../adr/ADR-0586.md)） | **已完成（已推远程）** | `fadaa57a3`；7 级上下文降级、`docs/eval/` 防作弊守卫、25 题召回基线（`precision@5=0.24`、`recall@5=0.9667`、`MRR=1`、工作区隔离泄漏 `0/5`、噪声误报 `1/5`）、`0600` 轮转主日志、`crashReporter({ uploadToServer: false })` 与 `POST /.sage/diagnostics/open-crash-dumps`（打包态实机崩溃转储未运行） |
| **Wave 2B（第二批）** | `NA-01`（[ADR-0586](../adr/ADR-0586.md)）、`E2E-05`（[ADR-0590](../adr/ADR-0590.md)）、`MKB-02`（[ADR-0588](../adr/ADR-0588.md)） | **已完成（已推远程）** | `235b880ab`；遥测 v1 `agentPreset` 持久化头优先归因与全入口补写（`aggregateAgentPresetMetrics` 独立出口兼容 `RouteMetricsReport`）、LAN 审批桥 `allowLan`/RFC1918 回退与 V1–10 `qr-svg.ts`、20 席专家知识库推荐表 + `classifyMcpToolClass` fail-closed + 有界 `<mcp_knowledge_protocol>`（真机手机扫码与 `sage-release-worktree-clean` 未运行） |
| **Wave 2B（第三批）** | `E2E-02`（[ADR-0590](../adr/ADR-0590.md)）、`E2E-03`（[ADR-0590](../adr/ADR-0590.md)）、`MKB-01`（[ADR-0588](../adr/ADR-0588.md)） | **已完成（已推远程）** | `b8cdc9b97`；新增 `DATA_FILES.repoWikiIndex` / `extensionsMcpMetadata` 登记、`repo-wiki-store.ts`、`automation-store.ts` `delete`/`run-now`、Playbook `update`/`delete`、Knowledge CRUD 与 `mcp-config-codec.ts` / `mcp-metadata-store.ts` |
| **Wave 2B（第四批）** | `E2E-04`（[ADR-0590](../adr/ADR-0590.md)）、`MKB-03`、`MKB-04`（[ADR-0588](../adr/ADR-0588.md)） | **已完成（已推远程）** | `6937dcc90`；`domainWebhookSources` 切换为 `main/domain/webhook-source.ts`、三类领域监听源 CRUD+`reload()`、企业微信 `inbox-provider-wecom-webhook.ts`、`McpFormV2`（含预设与 `styles-mcp.ts`）与专家个人 KB / Composer 子菜单独立组件；至此 `E2E-01`–`05` 与 `MKB-01`–`04` Phase A 全数清零 |
| **Wave 2B（第五批）** | `SUI-01`–`04`（[ADR-0589](../adr/ADR-0589.md)）、`WSX-01`（[ADR-0587](../adr/ADR-0587.md)） | **已完成（已推远程）** | `f9c1eaeb9`；`PageHeader`（导出 `DesktopPageHeaderProps`）、`TaskRow`、`SidebarNavGroups`、`styles-static-surface.ts`、`HomeAttentionCard`、`InboxChannelsDrawer`、`settings-nav-schema.ts`、`UsageCompactStatus`、`styles-workspace.ts` 与 `DESKTOP_COPY.workspace`；至此 `SUI-01`–`04` Phase A 全数清零 |
| **Wave 2B（第六批）** | `WSX-02`、`WSX-03`、`WSX-04`（[ADR-0587](../adr/ADR-0587.md)） | **已完成（已推远程）** | `d8bb24ff8`；`WorkspaceOverview`、`WorkspaceCard`、`WorkspaceEditDialog`、`WorkspaceRemoveDialog`、`WorkspaceAppearancePicker`、`WorkspaceDetailView`、`WorkspaceTasksTab`、`WorkspaceFilesTab` 与双栏 `WorkspaceRulesSection`/`WorkspaceRuleEditor`（7/7 单测保留兼容并覆盖 16384 字与删除确认）；至此 `ADR-0587` Phase A（`WSX-01`–`04`）全数清零 |
| **Wave 2B（第七批）** | `CUX-01`–`04`（[ADR-0585](../adr/ADR-0585.md)）、[ADR-0591](../adr/ADR-0591.md) | **已完成（已推远程）** | `82683aea5`；`styles-session.ts`、`session-stream-buffer.ts`（rAF 合并+Settling Bridge）、`markdown.tsx` 语言标签/引用图标、线性 `fork` 图标与卖家语分层（[data-tech-detail]）、13 类 `ConversationNode` 与 `SessionArtifactCard`/`Group`（>3 折叠）；`CUX-01`–`04` 触及 `5,430,000` 字节触发 `L4` 立 `ADR-0591` 上调预算至 `5,460,000` 字节 |
| **Wave 2B（第八批）** | `CUX-05`–`07`（[ADR-0585](../adr/ADR-0585.md)） | **已完成（已推远程）** | `684c2a731`；`SessionEstimatePanel`（10 态+帧 `761:2` 额度卡）、`SessionActionDock`、`DeliveryAcceptanceCard`/`ReviewReportsSection` Level 2、`SessionSuggestions`、`SessionEmptyState`、`useArtifactAutopen`、`SessionRailTechDetail`、`SessionSideChatDrawer` 与 `ArtifactRail` 进度/覆层升级；至此全部 6 套 Phase A 队列 100% 清零 |
| **Wave 2C（第一批）** | `WSX-06`（[ADR-0587](../adr/ADR-0587.md) D2 · L2 串行） | **已完成（已推远程）** | `5f2ce55ac`；`POST /.sage/workspace/pick`（local-system 准入 + 5m TTL / 上限 32 一次性 `candidateToken`）、`POST /.sage/workspace/adopt` 扩展 `{ candidateToken }` 并兼容 `{}` / `{ mode: 'unassigned' }`、`pickDesktopWorkspace()` 与 L2 权威矩阵更新（96 路径 / 108 记录 / 44 local-system） |
| **Wave 2C（第二批）** | `MKB-05`、`MKB-06`（[ADR-0588](../adr/ADR-0588.md) · L1+L2 串行） | **已完成（已推远程）** | `5e770c4c4`；`protocol.ts` 注册 `MCP_CREDENTIAL_NAME` 与 `mcp/probe`（write-only `MCP_*` 禁 `credentials/resolve`）；`sage-seatbelt.ts` 导出 `validateSeatbeltExtraRoot`；`mcp.ts` 解耦 `mcp-metadata.json` 与 `additionalWritableRoots` 并支持 HTTP `${credential:MCP_*}` 与无写 `probe`；双形态 `knowledge-store.ts`、`expert-kb-bindings.ts`（`DATA_FILES.knowledgeExpertBindings` 0600）与 `/.sage/extensions/mcp` / `/.sage/knowledge/bases` L2 扩展 |
| **Wave 2C（第三批）** | `MKB-07`、`MKB-08`（[ADR-0588](../adr/ADR-0588.md) · 审批分层+上下文路由） | **已完成（已推远程）** | `1e0a2f283`；`approval-grants.ts` 分层 `toolClass`（禁 `connector + write + allowedOnce: false`）与 `tool-catalog.ts` 分层计数、`expert-tool-policy.ts` 补 `'mcp'` 与 `classifyMcpToolClass` 风险判级；`DATA_FILES.sessionsContextBindings` / `DATA_FILE_WRITERS.sessionsContextBindings`、`context-bindings-store.ts`、`session-kb-context.ts`、`session-channel.ts` 多轮保留+自愈、持久 `'knowledge'` 选区与 `commerce-session-bridge.ts` `NA-04` 第 4 级 `<mcp_knowledge_protocol>` 注入 |
| **Wave 2C（第四批）** | `MKB-09`、`MKB-10` 自动化闭环（[ADR-0588](../adr/ADR-0588.md)）、[ADR-0592](../adr/ADR-0592.md) | **已完成（已推远程）** | `82e958c05`；`MKB-09` 四面 UI（连接器 `McpFormV2`、`local`/`mcp` 双形态知识中心、专家 `ExpertKnowledgePanel`、Composer 「资料 › 知识库」与持久化 Chips、Action Dock 与详情页分层审批卡片）、`desktop-mcp-kb-surfaces.spec.tsx` 与 `mcp-kb-e2e.spec.ts` 全链路自动化验证；`desktop-bundle.js` 实测 `5,480,100` 字节触发 [ADR-0592](../adr/ADR-0592.md) 将预算上调至 `5,495,000` 字节（真机人工实操待用户验收） |
| **Wave 2C（第五批）** | `NA-11`、`NA-03`（[ADR-0586](../adr/ADR-0586.md) D1/D2、[ADR-0593](../adr/ADR-0593.md)） | **已完成（已推远程）** | `452c8567c`；`NA-11` MGT-001..003 `session/create` 放行与三无人值守入口禁入及「顾问 · 决策由您本人作出」标注；`NA-03` `DATA_FILES.observabilityTokenLimits` / `Alerts`（0600 落盘、零默认值、`playbook:<pb>:<run>:` 运行级聚合、回合内 `stop`、非阻塞用户发送告警、`POST /.sage/settings` `tokenLimits`、`ComposerHints` 与 `UsageBillingPage` 本机上限卡；真机实窗 MGT 截图验收未运行） |
| **Wave 2D（第一批）** | `SUI-05`、`SUI-06`（[ADR-0589](../adr/ADR-0589.md) D1–D3、[ADR-0594](../adr/ADR-0594.md)） | **已完成（已推远程）** | `1bd1d2f27`；Zone 0 侧栏两分类（`工作 / 资源` 8 项、`SidebarNavGroups`、移除分隔线下 `进行中`）、[figma-final-surface-contract.json](../specs/2026-11-09-figma-final-surface-contract.json) + `figma-surface-alignment` 同提交原子升级、`ReadStatus` `ready` 隐身＋根 `[data-desktop-read]`、`UsageEntry` 抽至 `ui/sidebar-usage-entry.tsx` 并与 `AccountEntry` 去重、`desktop-sidebar-shell.tsx` 降至 `703` 行；Zone 5 接入 `SAGE_DESKTOP_STATIC_SURFACE_CSS`、清零 Level 1 静态卡片阴影、`sageDialogEnter` `translateY(4px) scale(0.97)`、补全 4 页 `[data-content-width]` 与构建期 `esbuild` 静态 CSS 压缩（`desktop-bundle.js = 5,482,637 <= 5,495,000` 字节；多风格多视口真机截图未运行） |
| **Wave 2D（第二批）** | `SUI-07`、`SUI-08`（[ADR-0589](../adr/ADR-0589.md) Zone 1/2、[ADR-0595](../adr/ADR-0595.md)） | **已完成（已推远程）** | `7f6f082c7`；Zone 1 首页删除 `.workspace-chips` 与双列表拆分、接入 `HomeAttentionCard`（flex `order: 7`）并将 `KickoffPlanSections` 折叠至原生 `<details className="sg-kickoff-plan-fold">`；Zone 2 五页接入 `PageHeader` 并移除「返回任务输入 / 返回首页」、`TaskRow` 替换分区行＋`:has(> .sg-task-row)` 防双框、`收件` 抽屉化为 `InboxChannelsDrawer`、`成果` 增设「待验收事项 / 产物资产库」双 Tab、`AllTasksPage` 以「事项 / 项目与工单」双 Tab 收编 `CollaborationPage` 并合并 `page.tsx` 双分支（`page.tsx` 降至 `782` 行；多风格多视口真机截图未运行） |
| **Wave 2D（第三批）** | `SUI-09`（[ADR-0589](../adr/ADR-0589.md) Zone 3/4、[ADR-0596](../adr/ADR-0596.md)） | **已完成（已推远程）** | `e3865c635`；扩展 `PageHeader.subtitleId?` 并抽离 `experts/expert-profile-view.tsx` 使 `experts.tsx` 降至 `314` 行（`< 520`）；`ExpertsPage` 移除顶部 `.usage-card`、页头增「去问 Sage 助手」、新建直达向导与静息隐藏计数；`KnowledgePage`、`AutomationPage`、`ExtensionsPage`、`SearchPage` 统一挂载 `PageHeader` 与 `.sg-toolbar`；`settings-view.tsx` 接入 `settings-nav-schema.ts` `3+1` 分组；`usage-billing-page.tsx` 接入 `UsageCompactStatus` 并移除空账单卡与 4 列空白明细表（`desktop-bundle.js = 5,484,172 <= 5,495,000` 字节；多风格多视口真机截图留待 `SUI-10`） |
| **Wave 2D（第四批）** | `WSX-05`、`WSX-07`、`WSX-08`（[ADR-0587](../adr/ADR-0587.md) D1–D6、[ADR-0597](../adr/ADR-0597.md)） | **已完成（已推远程）** | `6a92fc824`；迁出 `matter-section.tsx`、重构 `workspace-and-matter-pages.tsx`（289 行 `< 300`）双视图协调器、新增 `WorkspaceAdoptDialog` 先选预览后确认、移除工作区底部 `Composer` 并接通侧栏工作区直达，更新单测与 `first-run`/`send` 探针，全量 Vitest（148 文件 / 1383 用例）与 `gate:full`（67/67）全绿 |
| **Wave 2D（第五批）** | `E2E-07`、`SUI-10`、`WSX-09`、`MKB` 回归核验（[ADR-0598](../adr/ADR-0598.md)） | **已完成（已推远程）** | `8ee356304`；完成收件漏斗真实渠道、一键转草稿与企微本机 loopback Webhook 闭环；按插值分片 `styles.ts`（774 行）保住 `5,495,000` 预算（`5,489,978`）；通过 `capture-sui10-wsx09-visual.mjs` 实窗视觉总验（WSX-09 20 帧 + SUI-10 72 矩阵/864 页次/90 设置面板检查，并修净 `860px` 窄侧栏层叠覆盖与 `.sg-dialog` 内边距）、4 项 `test:electron` 探针与全门禁；`surface-map.json` 依 `BR-03` 保持待翻绿 |
| **Wave 2E（第一批）** | `CUX-08`、`CUX-09`、`CUX-10`（[ADR-0599](../adr/ADR-0599.md)） | **已完成（已推远程）** | `6277c0c60`；完成 `SessionMainColumn` 统合与退场重复过程条块、`SessionComposerSlot` 输入舱/Action Dock 原位互换与草稿/光标还原、`useArtifactAutopen` + 6-Tab + `SessionSideChatDrawer` 覆层（活动会话 `⌘⇧G` 展开技术详情、删除顶栏协作按钮）、超 12 轮折叠 + `scrollTop < 40` 自动分页 + 真实专家核心技能空态，以及依用户裁决暂缓 `5,495,000` 字节包体硬门禁；实测 `desktop-bundle.js = 5,538,451` B（`bundle 2,007,579` + `avatars 697,545` + `fonts 2,756,836`）、全量 Vitest `420/420`（`4302` passed/`1` skipped）、`test:electron` `11/11`（`47` passed/`1` skipped）、`gate` `66/66`、`gate:full` `67/67`（`sage-idle-render` `productFrames=0`）；诚实边界：`Sanbao#1` 真机审批续跑待合入后补验、`surface-map.json` 依 `BR-03` 保持待翻绿 |
| **Wave 2E（第二批）** | `CUX-11`（`partial` · [ADR-0600](../adr/ADR-0600.md)） | **已完成（本地待推）** | `5b155c0aa`；清理 S8 删除按钮字面 `×` 并接线 Frame `761:2` 额度耗尽 Dock；通过 `capture-cux11-visual.mjs` 在隔离 Electron 实证 `36` 场景（`34` 可达 audit-04 帧 + `CUX-10-fold`/`empty`）、`12` 截图与 `16` 风格/视口矩阵检查（零报错/零黑屏），根治窄屏与桌面输入舱对齐、用户操作横排、右栏 6-Tab 换行省略、Quota Dock 单框化、`<details>` 原生双箭头及 `SideChatDrawer` 窄栏排版等 6 项视觉缺陷（`styles-session.ts` `99` 行）；`desktop-bundle.js = 5,542,380` B（`bundle 2,011,466` + `avatars 697,545` + `fonts 2,756,836`）；诚实边界：`2273:2`（待 `CUX-14`）、10 态用量估算帧（`2736:*`/`2777:*`/`3311:4118` 待后端）、`Sanbao#1` 与 `surface-map.json`（`BR-03`）保持待补验 |
| **Wave 2E（第三批）** | `CUX-12`、`CUX-13`、`CUX-14`（[ADR-0601](../adr/ADR-0601.md)） | **已完成（本地待推）** | `f7dc457b8`；`CUX-12` 主进程 `sessionStream` 与 `sessionSuggestions` 抽入 `main/session/session-ux-wiring.ts`（`main/index.ts` `1,625` 行）、纯事件 hint 推导抽入 `session-channel-fold.ts`（`session-channel.ts` `1,038` 行 `< 1,060`）、`consumeSessionStream` 忽略未知帧与 `250ms` 节流刷新（C2 轮询权威）；`CUX-13` 新增 `approval-summary.ts`（剥离 query 后提 basename/hostname、`<= 120` 字、绝对路径/shell/凭据零泄漏）经 `approvals.ts` 接入 `SessionActionDock`；`CUX-14` 新增 `POST /.sage/session/suggestions`（`PROJECTION_READ_OPERATIONS` `21` 项、`route-authority-matrix` `97` 路径/`109` 记录/`17` 只读、`trial` 模板 `85` 条）、`scratch` 工具会话 10s 超时 cancel、禁词过滤、`session/projections` 用量记账与设置页开关/额度说明；`desktop-bundle.js = 5,548,250` B（`bundle 2,017,174` + `avatars 697,545` + `fonts 2,756,836`）、全量 Vitest `422/422`（`4318 passed | 1 skipped`）、三组结构门禁与 `pnpm run gate` 全部通过；诚实边界：`2273:2` 与真机大模型建议连通性待后续视觉总验 |
| **Wave 2E（第四批）** | `CUX-15`、`CUX-16`、`CUX-17`（[ADR-0602](../adr/ADR-0602.md)） | **已完成（本地待推）** | `788f2dc32`；`CUX-15` 新增 `session-attention.ts`、`GET /.sage/attention`（`98` 路径/`110` 记录/`45` `local-system`）、`sidebar-attention.tsx`（`10px`/`6px` 尺规对齐 `styles-sidebar.ts`）与 `use-attention-deeplink.ts` 统一聚焦 `.sage-action-dock`，修复 `isAttentionSummaryView` 键序缺陷并补齐 A12 零工具泄漏与「即将推出」回归；`CUX-16` 首轮结构化 `agentPreset` 持久化、`C11` 已建会话专家锁定与 `sessionTitle` <-> `matterAdminRename` 双端标题同步；`CUX-17` 抽离 `composer-chip-strip.tsx`（`desktop-composer.tsx` `755 < 800` 行）并上线运行非暂停有草稿时的并排「插话」（`mode: 'steer'`）；实测 `desktop-bundle.js = 5,559,442` B（`bundle 2,028,084` + `avatars 697,545` + `fonts 2,756,836`）、全量 Vitest `424/424`（`4332 passed | 1 skipped`）；诚实边界：真实大模型/通知点击视觉实窗待后续总验、`BR-03` 待解锁 |
| **Wave 2E（第五批）** | `E2E-06`、`E2E-08`、`E2E-09`、`E2E-10`（[ADR-0603](../adr/ADR-0603.md)） | **已完成（本地待推）** | `1db38c57f`；零修改 `L2` 路由矩阵（`98` 路径/`110` 记录/`45` `local-system`）；`E2E-06` 面板收敛单一「立即运行」主按钮并实证 `createDomainAutomationWiring` + `createAutomationPlaybookExecutor` 闭环；`E2E-08` 新增 `knowledge-graph-detail.tsx`（`197` 行）与四动词 CRUD 并摘除「只读 · 首期」；`E2E-09` `commerce-session-bridge.ts` 注入 `USR-*` 全量技能/工具策略/转义脱敏知识库，`playbook-actions.ts`（`58` 行）打通团队发起会话、转协作流程与 `USR-*` 下拉并将 `page.tsx` 降至 `780` 行（`< 800`）；`E2E-10` 清除「上传 Plugin」伪表单与 `sageLocalExtensions.插件`，清理 `企业网盘同步（即将开放）` 与 5 空分类，直出 `GitHub`/`Context7` `/.sage/extensions/mcp` 安装；实测 `typecheck`/`build`（`desktop-bundle.js = 5,570,573` B：`bundle 2,038,692` + `avatars 697,545` + `fonts 2,756,836`）与全量 Vitest `426/426`（`4338 passed | 1 skipped`）全绿 |
| **Wave 2E（第六批）** | `E2E-11`、`E2E-13`（[ADR-0604](../adr/ADR-0604.md)） | **已完成（本地待推）** | `bca038668`；零修改 `L2` 路由矩阵（`98` 路径/`110` 记录/`45` `local-system`）；`E2E-11` A11 共享 `qr-encoder.ts`（`462` 行）+ 手机审批桥 LAN opt-in 与纯 SVG QR 并删除孤儿 `mobile-page.tsx` 与 `.mobile-*` 死样式、`client-runtime-parser.ts`（`52` 行）使 `client.ts` 保持 `766 < 800` 行；A12/D04 `NotificationCenterPage` 透传 `notifications` 去重 `/.sage/state` 并接线 5 域 `<FeatureGateNotice>`；Bucket E（E01–E05）验证零 `SSE`、摘除 `settingsLeaves` 轮询与 `settings-leaves.ts`（`main/index.ts` `1,643 < 1,680` 行）、安全页 2 行诚实标 `已默认开启`、删除 `hidden` 死卡与 `智能体` 僵尸 Tab（`monitor-and-search-pages.tsx` `769` 行）及更新 2 处过时注释；`E2E-13` 新增 `keyboard-guards.ts`（`21` 行）并实装 `@`/`#`（IME 护栏，`desktop-composer.tsx` `769` 行）与 `E`/`#`（`Inbox` + `Action` 行）；实测 `typecheck`/`build`（`desktop-bundle.js = 5,584,900` B：`bundle 2,052,746` + `avatars 697,545` + `fonts 2,756,836`）与全量 Vitest `427/427`（`4,342 passed | 1 skipped`）全绿 |
| **Wave 2E（第七批）** | `E2E-12`（[ADR-0605](../adr/ADR-0605.md)） | **已完成（本地待推）** | `b8db85a68`；新增 `POST /.sage/knowledge/wiki/generate`（`L2` 扩展至 `99` 路径/`111` 记录/`46` `local-system`），替换 `main/index.ts`（`1,644` 行）硬编码 `repoWiki: { projects: [] }` 并新增 `RepoWikiSection`（`130` 行）；补齐知识库与资料条目 `CRUD`（`KnowledgeBaseActions` `73` 行 + `KnowledgeDocumentDetail` `173` 行 + 防已删复读）、自动化 `delete` 与 `definitionDeleted` 孤儿运行标注、协作流程 `update`/`delete`（`OrchestrationPage` `526` 行 + `page.tsx` `782` 行）、`SchedulePanel` 全 `6` 周期（`246` 行）及经 `workspaceId` 服务端解析且兼容无 `operation` `decide` 的领域监听源 `CRUD`（`domain-source-mutations.ts` `165` 行 + `DomainSourcesPanel` `268` 行）；实测 `typecheck`/`build`（`desktop-bundle.js = 5,611,694` B：`bundle 2,078,264` + `avatars 697,545` + `fonts 2,756,836`）与全量 Vitest `429/429`（`4,353 passed | 1 skipped`）全绿 |
| **Wave 2F（第一批）** | `NA-08`、`NA-09`、`NA-10`（[ADR-0606](../adr/ADR-0606.md)） | **已完成（本地待推）** | `99621f947`；零修改 `L1`/`L2` 路由矩阵（`99` 路径/`111` 记录/`46` `local-system`）；`NA-08` 扩展 `scripts/eval/run.mjs --seat` 并落地 `docs/eval/pilot-seat-tasks.v1.json`（4 席 × 5 题，含 `AGT-005` 2 条 `boundary` 拒止题）、离线确定性夹具与 `pilot-seat-baseline.v1.json`（`20/20 passed`, `tokens=9788`；`--runner model` 线上对比标注 `未运行`）；`NA-09` 局部修订 `ADR-0493 D20`，`build-expert-presets.mjs` 为四席生成 `<= 400` 字防 `{{}}` `persona.suffix`（`59`/`56`/`34`/`48` 字）并保留 53 `prefix` 与 49 非试点席位不变；`NA-10` 新增 `knowledge-recall-mcp.ts`（`sage_knowledge_recall` 硬锁 `global`、`recallEnabled` fail-closed、脱敏包裹 `<untrusted_reference>` 与零原文审计）并接入 `runtime-capabilities-store.ts`（`mcp-client-sage-knowledge-recall`）；实测 `run.test.mjs` `8/8`、三项架构门禁、`typecheck`/`build`（`desktop-bundle.js = 5,611,694` B）、定向 Vitest `3/3`（`8/8`）与全量 Vitest `430/430`（`4,357 passed | 1 skipped`，`57.34s`）全绿 |
| **Wave 2F（第二批）** | `E2E-14`（[ADR-0607](../adr/ADR-0607.md)） | **已完成（本地待推）** | `7fc070ac1`；新增主进程独占 `webRequest` 门禁 `caller-gate.ts` 与纯内核 `auth-lifecycle-admission.ts`，补全 `CB1` 六项校验与 `CallerBinding` 一致性核验，清零 `route-authority-matrix.json` 6 条 `violation`（`login`/`logout`/`prepare-confirm`/`kickoff-plan`/`playbook`/`edit-drafts/create`，维持 `99` 路径 / `111` 记录 / `0` `violation`），清除全部 `'即将推出'` 硬编码并合入 `sage-product-boundary` 阻塞门禁（同步修正 `sage-sanbao-state-matrix.test.mjs` 合成负例夹具）；实测门禁自测 `80/80` + `38/38`、结构/边界/防火墙门禁、`typecheck`/`build`（`desktop-bundle.js = 5,611,505` B）、全量 `test:electron` `11/11`（`47 passed | 1 skipped`，`410.23s`）、全量 Vitest `431/431`（`4,364 passed | 1 skipped`，`50.13s`）及 `pnpm run gate` `66/66`（`objects=1388/1388`）全绿 |
| **Wave 2F（第三批 · Option C）** | 包体资源瘦身与预算门禁恢复（[ADR-0608](../adr/ADR-0608.md)） | **已实现；接力补验通过，未提交** | 53 张 256×256 WebP、Noto Sans SC 静态 600 子集与 3,600,000 B 预算已落地。接手发现探针仍钉 512px、尺寸判据缺失、预算边界不一致与全门禁声明提前写绿。实际读数、修复及待复跑项只维护于 [Option C 验证记录](../notes/implemented/surface/2026-12-03-option-c-avatar-font-bundle-slimming.md#verification)。 |
| **后续收口** | 根安全、云账号与现有商务、同版本验收 | **分批执行；受控前置保持阻塞** | 用户于 2026-12-03 将下一次 DMG 目标扩为云账号与现有商务购买回流；购买仅做隔离测试，正式售卖关闭，不含 BR-47–49 或 NA-02。顺序与未完成分类见下节；不再将 Wave 2F 代码落地描述为全项目收口。 |

## 6. 2026-12-03 接力冲刺顺序

1. **当前执行：门禁 Red 与 Option C**。先定向定位失败，再补尺寸/预算负例和实窗验证；完整 gate 通过才结束本批。证据见上表链接。
2. **根安全：BR-61 / BR-54–78 → BR-03**。BR-63–65 已有实现不等于 verified；BR-66 先定位真实消费者回归，不削弱受保护集合。BR-61 展开签认与 BR-67–78 实施授权在进入该批前单独确认。
3. **本地核心：BR-06–17**。先核对 CUX/WSX/SUI/E2E 的承接，开发真实差额；补冷启动与带数据回退，不重做已有页面。
4. **商务：BR-21 → BR-22/23/53 → BR-24/25 → BR-26**。复用 Sage-2.0 已有 BR-19/20 接口；BR-26 同时依赖 BR-17。Native token 只在 main；首登建档与购买返回都按原 Native 主体重新读取。跨仓写入在该批确认。正式商品与支付渠道保持关闭。
5. **同版本总验：BR-46/50/51 + CUX-11/WSX-09/MKB-10/NA-11/E2E-05/11/14**。分别补建议帧、审批续跑、MGT、MCP、手机扫码、主题/密度和可访问性证据。BR-03 与逐帧证据不足时不翻绿 surface-map。
6. **发布冻结**。两仓各自验收；提交/推送及签名/公证另授权。干净候选跑 gate:strict；新批次重新 produce inputs，不复用旧 staging。G6 观察窗与 G7 清退保留原票约束。

范围外仍未完成：NA-02 及其 10 个估算帧、BR-47–49 托管扣费、X01–X11 外部资产（D1–D8 未批准）、A15/B03c Computer Use、G-05/G-06 去重及旧工作区小差异。旧 11-08 三批 38 条待办只完成代表性承接核对，未给出全量销项结论。不要把旧 checkbox 当新功能清单，也不要把抽样结论当全仓通过。
