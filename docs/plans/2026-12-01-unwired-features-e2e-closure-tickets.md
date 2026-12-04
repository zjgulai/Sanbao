---
title: Sage.app 全页面待接线与未闭环功能端到端闭环执行票据（E2E-01–E2E-14）
doc_type: plan
status: proposed
created: 2026-12-01
updated: 2026-12-01
adr: ADR-0590
---

# Sage.app 全页面待接线与未闭环功能端到端闭环执行票据（E2E-01–E2E-14）

- 日期：2026-12-01
- 关联方案：[全页面待接线与未闭环功能方案](../plans/2026-12-01-unwired-features-e2e-closure-plan.md)
- 工程规格：[端到端闭环规格](../specs/2026-12-01-unwired-features-e2e-closure-spec.md)
- 关联决策：[ADR-0590](../adr/ADR-0590.md) · [决策记录 Note](../notes/proposed/architecture/2026-12-01-unwired-features-e2e-closure.md)

## 执行总览与锁位声明

- **严禁重复制造**：本票据集仅覆盖 [ADR-0590](../adr/ADR-0590.md) 认领的 Bucket A（14 项）、Bucket B/D 集中 `FeatureGate` 与 Bucket E（5 项清理）；绝不触碰 `ADR-0585`–`0585` 已认领区间。
- **阶段边界**：
  - **Phase A（`E2E-01`–`E2E-05`）**：零共享桌面壳冲突的纯引擎、注册表与 Store 扩充，可与静态/动态改版收尾并发预制。
  - **Phase B-1（`E2E-06`–`E2E-11`）**：P0 断链修复 + Bucket E 精准清理，须在并行会话收口且 `ADR-0587` / `ADR-0588` / `ADR-0589` 让出热文件锁窗后按模块推进。
  - **Phase B-2（`E2E-12`–`E2E-14`）**：P1 全量能力补齐、6 条 `violation` 路由清零与门禁总验。

---

## Phase A · 零冲突基础引擎与真相表预制

### E2E-01 · 集中 `FeatureGate` 真相表与诚实状态组件（`done` · Wave 2A 已落地）
- **状态**：`done`（2026-12-01 Wave 2A 落地实现并通过组件单测、`desktop-design-scale` 与 `sage-architecture-rules`）
- **映射条目**：Bucket B（B01–B06）· Bucket D（D01–D04）
- **前置依赖**：无（Phase A）
- **涉及文件**：
  - 新建：[feature-gate.ts](../../apps/sage-shell/src/product/feature-gate.ts)
  - 新建：[feature-gate-banner.tsx](../../apps/sage-shell/src/product/app/desktop/ui/feature-gate-banner.tsx)
  - 修改：[styles-ui.ts](../../apps/sage-shell/src/product/app/desktop/styles-ui.ts)
  - 新增单测：[feature-gate.spec.tsx](../../apps/sage-shell/test/product-app/feature-gate.spec.tsx)
- **改动范围**：
  1. 定义 10 项 `FeatureGateId` 唯一注册表、状态（`wired | cloud-pending | deferred | retired`）、`ownerAdr`（已对齐 `ADR-0586`/`0587`/`0590`）与诚实降级引导文案。
  2. 提供 `<FeatureGateNotice>` 与 `getFeatureGate`/`isFeatureWired`/`listFeatureGatesByState` 辅助函数，严禁反向依赖 `product/app/`。
- **验收判据**：10 项门控全部覆盖且枚举完备；单测验证所有 `ownerAdr` 合法、`honestSummary` 非空、零新增视觉 Token。

### E2E-02 · `repoWiki` 按需扫描引擎与持久化存储（`done` · Wave 2B Part 3 已落地）
- **状态**：`done`（2026-12-01 Wave 2B Part 3 落地：在 `data-files.ts` 登记 `repoWikiIndex` 与写者 `main/knowledge/repo-wiki-store.ts`，新建 `repo-wiki-store.ts` 实现受控扫描、`<= 256` 文件/`<= 64 KiB` 限额、`O_NOFOLLOW` 符号链接拒止与损坏索引备份恢复）
- **映射条目**：A07
- **前置依赖**：无（Phase A；`DATA_FILES.repoWikiIndex` 与 `DATA_FILE_WRITERS.repoWikiIndex` 已同步登记）
- **涉及文件**：
  - 新建：`apps/sage-shell/src/main/knowledge/repo-wiki-store.ts`
  - 新增单测：`apps/sage-shell/src/main/knowledge/repo-wiki-store.test.ts`
- **改动范围**：
  1. 实现受控单仓目录扫描器：忽略 `node_modules`/`.git`/`dist`/`.venv`，硬限单仓 `<= 256` 文件与单文件 `<= 64 KB`，全程 `lstatSync` + `O_NOFOLLOW` 拒绝对外符号链接。
  2. 生成结构化概览页与关键模块卡并按 `writeAtomicJson0600` 写入索引，失败写入 `status: 'failed'` + 具名原因码。
- **验收判据**：测试覆盖正常仓库、含符号链接逃逸、超大规模仓库截断与损毁索引恢复。

### E2E-03 · 自动化 / Playbook / 知识库 Store CRUD 扩展（`done` · Wave 2B Part 3 已落地）
- **状态**：`done`（2026-12-01 Wave 2B Part 3 落地：`automation-store.ts` 新增 `delete` 保留运行审计标 `definitionDeleted` 与 `run-now` 异步执行接线、`playbook-store.ts` 新增 `update`/`delete` 运行态互斥与写入回滚、`knowledge-store.ts` 新增 `base-rename`/`base-delete`/`entry-update`/`entry-remove` 与计数重算）
- **映射条目**：A01（存储半区）· A06 · A08
- **前置依赖**：无（Phase A）
- **涉及文件**：
  - 修改：[automation-store.ts](../../apps/sage-shell/src/main/domain/automation-store.ts)、[playbook-store.ts](../../apps/sage-shell/src/main/knowledge/playbook-store.ts)、[knowledge-store.ts](../../apps/sage-shell/src/main/knowledge/knowledge-store.ts)
- **改动范围**：
  1. `automation-store` 新增 `delete` 动作与 `run-now` 执行器回调钩子（不再写死 `executor-not-wired`）。
  2. `playbook-store` 新增 `update` 与 `delete` 原子操作，校验既有 `runs` 引用一致性。
  3. `knowledge-store` 新增 `base-rename`、`base-delete`、`entry-update`、`entry-remove` 并同步重算 `documentCount`。
- **验收判据**：3 个 Store 的 Red/Green 单测覆盖边界非法输入、损坏文件拒写与原子回滚。

### E2E-04 · 领域监听源 CRUD 存储与企业微信 Webhook 适配器（`done` · Wave 2B Part 4 已落地）
- **状态**：`done`（2026-12-01 Wave 2B Part 4 落地：在 `data-files.ts` 将 `domainWebhookSources` 唯一写者由 `read-only` 切换为 `main/domain/webhook-source.ts`；在 `watch-source.ts`、`schedule-source.ts`、`webhook-source.ts` 补齐 `upsert`/`toggle`/`remove` 原子写与 `reload()`；新建 `inbox-provider-wecom-webhook.ts` 实现企业微信 SHA-1/HMAC 验签、XML/JSON 解析、禁实体扩展与去重回环）
- **映射条目**：A03（存储半区）· A04(c)
- **前置依赖**：无（Phase A；同步在 `data-files.ts` 把 `DATA_FILE_WRITERS.domainWebhookSources` 从 `ADR-0581` D3 的 `'read-only'` 切换为 `'main/domain/webhook-source.ts'`，并在新增企微存储模块时同步登记 `DATA_FILE_WRITERS`）
- **涉及文件**：
  - 修改：[watch-source.ts](../../apps/sage-shell/src/main/domain/watch-source.ts)、[schedule-source.ts](../../apps/sage-shell/src/main/domain/schedule-source.ts)、[webhook-source.ts](../../apps/sage-shell/src/main/domain/webhook-source.ts)
  - 新建：`apps/sage-shell/src/main/inbox/inbox-provider-wecom-webhook.ts`
- **改动范围**：
  1. 为三类监听源补充 `upsertSource` / `toggleSource` / `removeSource` 原子写与运行期热重载方法。
  2. 实现企业微信本地 Webhook 回调验签与 XML/JSON 消息解析适配器，对齐 `InboxPollMessage` 入账形状。
- **验收判据**：单测验证非法路径拒收（复用 `adoptablePath`）、企微验签失败 401 拒绝与有效回调入账去重。

### E2E-05 · 局域网手机审批桥 LAN opt-in 与标准 QR SVG 编码器（`done` · Wave 2B Part 2 已落地）
- **状态**：`done`（2026-12-01 Wave 2B Part 2 落地：新增 `qr-svg.ts` 零依赖 V1–10 编码器，更新 `mobile-approval-bridge.ts` 支持 `allowLan`、RFC1918 私网检测、安全回退 loopback 与 `lanEnabled`/`qrSvg` 输出；真机扫描待实机验收）。
- **映射条目**：A11
- **前置依赖**：无（Phase A）
- **涉及文件**：
  - 修改：[mobile-approval-bridge.ts](../../apps/sage-shell/src/main/session/mobile-approval-bridge.ts)
  - 新建：`apps/sage-shell/src/main/session/qr-svg.ts`
- **改动范围**：
  1. 新增显式 `allowLan?: boolean` 选项：默认仍绑 `127.0.0.1`，开启后绑 `0.0.0.0` 并提取可达非 loopback IPv4 构造配对 `url`。
  2. 实现零依赖纯 TS ISO/IEC 18004 QR 码 SVG 生成函数（输出只含标准黑白模块矩形路径）。
- **验收判据**：单测验证默认严禁监听外网、开启 `allowLan` 生成可访问局域网 URL、QR SVG 模块矩阵编码精确可解码。

---

## Phase B-1 · P0 断链修复与 Bucket E 精准清理

### E2E-06 · 自动化 `run-now` 真实执行与面板单按钮收敛（`done` · Wave 2E 第五批 / [ADR-0603](../adr/ADR-0603.md)）
- **状态**：`done`（2026-12-02 完成 [automation-runs-panel.tsx](../../apps/sage-shell/src/product/app/desktop/automation/automation-runs-panel.tsx) 单一「立即运行」主按钮收敛与提示文案更新，并经 [e2e06-08-09-10-closure.spec.ts](../../apps/sage-shell/test/e2e06-08-09-10-closure.spec.ts) 与 [desktop-automation-runs.spec.tsx](../../apps/sage-shell/test/product-app/desktop-automation-runs.spec.tsx) 验证）
- **映射条目**：A01（运行态接线）
- **前置依赖**：`E2E-03`
- **涉及文件**：
  - 修改：[automation-scheduler.ts](../../apps/sage-shell/src/main/domain/automation-scheduler.ts)、[main-domain-wiring.ts](../../apps/sage-shell/src/main/main-domain-wiring.ts)、[automation-runs-panel.tsx](../../apps/sage-shell/src/product/app/desktop/automation/automation-runs-panel.tsx)
- **改动范围**：
  1. 接通 `run-now` → `createAutomationPlaybookExecutor` 真实异步执行并实时闭合 `running → succeeded/failed` 行。
  2. 面板合并「立即运行」与「执行流程模板」为单一「立即运行」主按钮，彻底消除 `到点已触发，但自动执行尚未开放`。
- **验收判据**：自动化「立即运行」集成测试不再出现 `executor-not-wired`，步骤失败正确回传原因码。

### E2E-07 · 收件漏斗传参、消息一键转待办与企微 Webhook 接线（`done` · Wave 2D Part 5 / [ADR-0598](../adr/ADR-0598.md)）
- **状态**：`done`（2026-12-02 落地 `contracts.ts` / `route-skeleton.ts` / `inbox-channel-store.ts` / `inbox-message-store.ts`（`linkedDraftId`）/ `inbox-provider-wecom-webhook.ts` / `main-inbox-wiring.ts` / `main/index.ts` 与渲染层漏斗传参、企微验签/端点展示及一键转新任务，经 [e2e07-inbox-wecom-funnel.spec.ts](../../apps/sage-shell/test/e2e07-inbox-wecom-funnel.spec.ts) 等验证）
- **映射条目**：A04
- **前置依赖**：`E2E-04`、协同 [ADR-0589](../adr/ADR-0589.md) `SUI-07` / `SUI-08`（先完成收件抽屉与 `matter-partition-page.tsx` 布局重整后再接入漏斗与企微回调；遵守 `page.tsx` `< 800` 先拆后加红线）
- **涉及文件**：
  - 修改：[main-inbox-wiring.ts](../../apps/sage-shell/src/main/main-inbox-wiring.ts)、[inbox-messages-section.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/inbox-messages-section.tsx)、[inbox-channels-section.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/inbox-channels-section.tsx)、[matter-partition-page.tsx](../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx)
- **改动范围**：
  1. 传入真实 `channels` 列表给 `<InboxWakeFunnelCard>`。
  2. 消息卡补齐「转为新任务」一键调用 `POST /.sage/draft/create` 并记录 `linkedDraftId`。
  3. 企业微信选择「平台接入」自动切为 Webhook 回调配置模式并接通 [main-inbox-wiring.ts](../../apps/sage-shell/src/main/main-inbox-wiring.ts)。
- **验收判据**：漏斗第 1 段显示真实渠道数；点击转为新任务不绕过确认栅栏且可跳转开工；企微回调入账不再报 `inbox-provider-not-wired`。

### E2E-08 · 知识图谱 4 写动词 UI 闭环与摘除「只读 · 首期」标（`done` · Wave 2E 第五批 / [ADR-0603](../adr/ADR-0603.md)）
- **状态**：`done`（2026-12-02 新增 [knowledge-graph-detail.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/knowledge-graph-detail.tsx) 并扩展 [knowledge-graph-view.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/knowledge-graph-view.tsx) 与 [graph-directory.ts](../../apps/sage-shell/src/product/app/desktop/knowledge/graph-directory.ts)，摘除「只读 · 首期」并经 [desktop-knowledge-graph.spec.tsx](../../apps/sage-shell/test/product-app/desktop-knowledge-graph.spec.tsx) 等验证）
- **映射条目**：A05
- **前置依赖**：无
- **涉及文件**：
  - 修改：[knowledge-graph-view.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/knowledge-graph-view.tsx)、[graph-directory.ts](../../apps/sage-shell/src/product/app/desktop/knowledge/graph-directory.ts)
  - 新建：[knowledge-graph-detail.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/knowledge-graph-detail.tsx)
- **改动范围**：
  1. 为右侧选中面板与工具栏补齐 `entity-update`、`entity-remove`、`edge-create`、`edge-remove` 交互控件与二次确认。
  2. 删除 `.knowledge-graph-readonly`（`只读 · 首期`），补齐增删改后的图谱刷新与错误反馈。
- **验收判据**：图谱 5 类写动作端到端测试全绿，`只读 · 首期` 不再出现在 DOM 中。

### E2E-09 · 自建专家 `USR-*` 与团队 `TEAM-*` 运行态闭环（`done` · Wave 2E 第五批 / [ADR-0603](../adr/ADR-0603.md)）
- **状态**：`done`（2026-12-02 落地 [commerce-session-bridge.ts](../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts) `USR-*` 全字段注入、[expert-profile-view.tsx](../../apps/sage-shell/src/product/app/desktop/experts/expert-profile-view.tsx) 运行态提示、[playbook-actions.ts](../../apps/sage-shell/src/product/app/desktop/experts/playbook-actions.ts)、[experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx)、[expert-teams-page.tsx](../../apps/sage-shell/src/product/app/desktop/experts/expert-teams-page.tsx)、[orchestration-page.tsx](../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx) 与 [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx) 接线，经 [e2e06-08-09-10-closure.spec.ts](../../apps/sage-shell/test/e2e06-08-09-10-closure.spec.ts) 与 [e2e06-08-09-10-ui.spec.tsx](../../apps/sage-shell/test/product-app/e2e06-08-09-10-ui.spec.tsx) 等验证）
- **映射条目**：A08（下拉部分）· A09
- **前置依赖**：无（锁位协同 [ADR-0588](../adr/ADR-0588.md) `MKB-09` & [ADR-0589](../adr/ADR-0589.md) `SUI-09`）
- **涉及文件**：
  - 修改：[commerce-session-bridge.ts](../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts)、[expert-profile-view.tsx](../../apps/sage-shell/src/product/app/desktop/experts/expert-profile-view.tsx)、[experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx)、[expert-teams-page.tsx](../../apps/sage-shell/src/product/app/desktop/experts/expert-teams-page.tsx)、[orchestration-page.tsx](../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx)、[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx)
  - 新建：[playbook-actions.ts](../../apps/sage-shell/src/product/app/desktop/experts/playbook-actions.ts)
- **改动范围**：
  1. `commerce-session-bridge` 注入 `USR-*` 全量 `skills`、`tools` 与 `<untrusted_reference>` 隔离的 `knowledge`。
  2. 移除 [expert-profile-view.tsx](../../apps/sage-shell/src/product/app/desktop/experts/expert-profile-view.tsx)「不代表已授予的运行时能力」免责文案；`page.tsx` 向 `ExpertTeamsPage` 传递 `onStartTeamChat` / `onOpenExpert` / `onConvertTeamToPlaybook`、向 `ExpertNetworkPage` 传递 `onOpenExpert`。
  3. `orchestration-page.tsx` 步骤专家下拉与泳道并入 `USR-*` 列表。
- **验收判据**：`USR-*` 发送首轮 `EffectiveContext` 实含其 `skills`/`tools`/`knowledge`；从自建团队可一键发起会话并一键预填多步 Playbook。

### E2E-10 · 扩展管理插件伪上传清理与连接器市场 v2 接线（`done` · Wave 2E 第五批 / [ADR-0603](../adr/ADR-0603.md)）
- **状态**：`done`（2026-12-02 落地 [monitor-and-search-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx) 插件添加直达统一市场与停写 `sageLocalExtensions.插件`、删除 [market-catalog.ts](../../apps/sage-shell/src/product/app/desktop/market/market-catalog.ts) 连接器占位条目及重构 [extensions-market.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/extensions-market.tsx) 连接器真实目录，经 [desktop-extensions.spec.tsx](../../apps/sage-shell/test/product-app/desktop-extensions.spec.tsx)、[market-catalog.spec.ts](../../apps/sage-shell/test/market-catalog.spec.ts) 与 [e2e06-08-09-10-ui.spec.tsx](../../apps/sage-shell/test/product-app/e2e06-08-09-10-ui.spec.tsx) 验证）
- **映射条目**：A10
- **前置依赖**：协同 [ADR-0588](../adr/ADR-0588.md) `MKB-07`
- **涉及文件**：
  - 修改：[monitor-and-search-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx)、[market-catalog.ts](../../apps/sage-shell/src/product/app/desktop/market/market-catalog.ts)、[extensions-market.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/extensions-market.tsx)
- **改动范围**：
  1. 删除「添加插件 → 上传 Plugin」无文件选择器伪表单与易失 `window.name` 写入路径，改为导流 `UnifiedMarketBoard`。
  2. 连接器市场直接渲染 `GitHub` / `Context7` + `/.sage/extensions/mcp` 安装流，下线 `extension-market-pending` 假提示与占位条目并精简为空零的 5 个分类。
- **验收判据**：市场切到「连接器」不再显示 `扩展市场即将开放`；插件安装全部导流统一市场而非写入易失 `window.name`。

### E2E-11 · Bucket E 精准清理、手机审批桥统一与通知去重读 · **done**（`Wave 2E 第六批 / ADR-0604`）
- **映射条目**：A11（接线）· A12 · E01–E05 · D04（控显）
- **前置依赖**：`E2E-01`、`E2E-05`、`ADR-0588` `MKB-07`（MCP `SSE` 清理唯一实施者；若触及 `main/index.ts` 须先外提辅助 wiring 保持 `< 1680` 行）
- **涉及文件**：
  - 修改：[main/index.ts](../../apps/sage-shell/src/main/index.ts)、[main-collaboration-knowledge-wiring.ts](../../apps/sage-shell/src/main/main-collaboration-knowledge-wiring.ts)、[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx)、[settings-sandbox-companions-pane.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-sandbox-companions-pane.tsx)、[settings-observed.ts](../../apps/sage-shell/src/product/app/desktop/settings/settings-observed.ts)、[settings-notifications-pane.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-notifications-pane.tsx)、[notification-center-page.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/notification-center-page.tsx)、[edit-drafts.ts](../../apps/sage-shell/src/main/session/edit-drafts.ts)、[matter-admin.ts](../../apps/sage-shell/src/main/matter/matter-admin.ts)、[settings-view.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx)（[mcp-form.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx) 仅回归校验 `SSE` 缺席）
  - 清理/移除：`mobile-page.tsx`（原 `settings/mobile-page.tsx`）、`settings-leaves.ts`（原 `main/settings/settings-leaves.ts`）
- **改动范围**：
  1. 手机审批桥接线回传 `url`/`expiresAt`/真 QR SVG，加 LAN 授权开关；删除孤儿 `mobile-page.tsx`。
  2. `page.tsx` 透传 `notifications` 消除重复 `/.sage/state` 请求；邮件列、英文开关、企业/账单/更新占位全部接入 `FeatureGateNotice`。
  3. 验证 E01（由 `MKB-07` 清理的 MCP `SSE` 不再出现）并执行 E02–E05（停 `settingsLeaves` 轮询、更正安全页 2 行真实状态、移除 `智能体` 僵尸 Tab 与专家 `hidden` 死节点、修正 2 处过时注释）。
- **验收判据**：无任何消费不到的 `settingsLeaves` 字段轮询；扫码 QR 可被标准扫描器解析；NotificationCenter 打开零重复 `/.sage/state` 请求。

---

## Phase B-2 · P1 能力补齐与路由权威矩阵清零

### E2E-12 · `repoWiki` / 知识库 / 自动化 / Playbook CRUD 与监听源 / 6 周期提醒 UI · **done**（`Wave 2E 第七批 / ADR-0605`）
- **映射条目**：A01（删改 UI）· A02 · A03 · A06 · A07 · A08（删改 UI）
- **前置依赖**：`E2E-02`、`E2E-03`、`E2E-04`、`E2E-06`、`E2E-09`、`ADR-0587` `WSX-02` / `ADR-0588` `MKB-05/06`（`route-authority-matrix.json` 串行锁序 `WSX-02 → MKB-05/06 → E2E-12 → E2E-14`；`main/index.ts` 与 `page.tsx` 遵守先拆子模块后接线）
- **涉及文件**：
  - 修改：[data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts)、[main/index.ts](../../apps/sage-shell/src/main/index.ts)、[main-domain-wiring.ts](../../apps/sage-shell/src/main/main-domain-wiring.ts)、[route-skeleton.ts](../../apps/sage-shell/src/appservice/route-skeleton.ts)、[route-authority-matrix.json](../../apps/sage-shell/src/appservice/route-authority-matrix.json)、[local-system-runners.ts](../../apps/sage-shell/src/main/local-system-runners.ts)、[observed-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx)、[knowledge-document-detail.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/knowledge-document-detail.tsx)、[automation-runs-panel.tsx](../../apps/sage-shell/src/product/app/desktop/automation/automation-runs-panel.tsx)、[schedule-panel.tsx](../../apps/sage-shell/src/product/app/desktop/session/schedule-panel.tsx)、[domain-tickets-panel.tsx](../../apps/sage-shell/src/product/app/desktop/matter/domain-tickets-panel.tsx)、[orchestration-page.tsx](../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx)
- **改动范围**：
  1. 注册 `POST /.sage/knowledge/wiki/generate`、`DATA_FILES.repoWikiIndex` 与对应 `DATA_FILE_WRITERS`，在知识中心补「生成/刷新 Wiki」按钮与文档阅读卡。
  2. 补齐知识库删改、Playbook 删改、自动化编辑/删除、6 种 `SchedulePanel` 周期选择器、领域监听源可视化增删启停表单。
- **验收判据**：全部 4 类本地核心资源具备端到端 Create/Read/Update/Delete 与持久化验证；`repoWiki` 生成非空结构卡且不跨工作区边界。

### E2E-13 · 快捷键 4 项声明与实装对齐 · **done**（`Wave 2E 第六批 / ADR-0604`）
- **映射条目**：A13
- **前置依赖**：无
- **涉及文件**：
  - 修改：[desktop-composer.tsx](../../apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx)、[matter-partition-page.tsx](../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx)、[inbox-messages-section.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/inbox-messages-section.tsx)、[settings-observed.ts](../../apps/sage-shell/src/product/app/desktop/settings/settings-observed.ts)
- **改动范围**：
  1. 输入框支持 `@` 键弹专家列表、`#` 键弹资料/知识库列表（中文输入法 `isComposing` 期间不误触发）。
  2. 收件行获得键盘焦点时支持 `E` 交给专家、`#` 忽略（归档或标已读），严格避开输入框聚焦态。
- **验收判据**：键盘集成测试验证 IME 组合期零误触、`@`/`#`/`E`/`#` 100% 与快捷键说明一致。

### E2E-14 · 6 条 `violation` 路由 + `CB1` 收口与全域回归门禁 · **done**（`Wave 2F 第二批 / ADR-0607`）
- **状态**：`done`（2026-12-02 落地主进程独占 `webRequest` [caller-gate.ts](../../apps/sage-shell/src/main/shell/caller-gate.ts)、纯内核 [auth-lifecycle-admission.ts](../../apps/sage-shell/src/appservice/auth-lifecycle-admission.ts)、补全 [appservice-binding.ts](../../apps/sage-shell/src/main/appservice-binding.ts) `CB1` 六项校验与 [app-service.ts](../../apps/sage-shell/src/main/app-service.ts) 一致性核验，清空 [route-authority-matrix.json](../../apps/sage-shell/src/appservice/route-authority-matrix.json) 6 条 `violation` 路由，清除全部 `'即将推出'` 硬编码并合入 [sage-product-boundary.mjs](../../scripts/gates/sage-product-boundary.mjs) 阻塞门禁；全量 `test:electron` `11/11`、全量 Vitest `431/431` 与 `pnpm run gate` 通过；单独 6 主题截图/axe 巡检与 `pnpm run gate:full` 见后续包体瘦身 Option C，标注 `未运行`）
- **映射条目**：A14 + 全量验收（Bucket A/B/D/E）
- **前置依赖**：`E2E-06`–`E2E-13`、`ADR-0588` `MKB-05/06`、`ADR-0589` `SUI-10`
- **涉及文件**：
  - 新建：[caller-gate.ts](../../apps/sage-shell/src/main/shell/caller-gate.ts)、[auth-lifecycle-admission.ts](../../apps/sage-shell/src/appservice/auth-lifecycle-admission.ts)、[e2e14-route-authority-cb1-gate.spec.ts](../../apps/sage-shell/test/e2e14-route-authority-cb1-gate.spec.ts)
  - 修改：[contracts.ts](../../apps/sage-shell/src/appservice/contracts.ts)、[composition.ts](../../apps/sage-shell/src/appservice/composition.ts)、[route-authority-matrix.json](../../apps/sage-shell/src/appservice/route-authority-matrix.json)、[appservice-binding.ts](../../apps/sage-shell/src/main/appservice-binding.ts)、[app-service.ts](../../apps/sage-shell/src/main/app-service.ts)、[main/index.ts](../../apps/sage-shell/src/main/index.ts)、[sage-fixture-projection-probe.mjs](../../apps/sage-shell/test/support/sage-fixture-projection-probe.mjs)、[copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts)、[reason-copy.ts](../../apps/sage-shell/src/product/app/desktop/ui/reason-copy.ts) 等 UI 清理文件
  - 修改门禁：[sage-route-authority.mjs](../../scripts/gates/sage-route-authority.mjs)、[sage-route-authority.test.mjs](../../scripts/gates/sage-route-authority.test.mjs)、[sage-product-boundary.mjs](../../scripts/gates/sage-product-boundary.mjs)、[sage-product-boundary.test.mjs](../../scripts/gates/sage-product-boundary.test.mjs)、[gate.mjs](../../scripts/gate.mjs)
- **改动范围**：
  1. 将 `GET /.sage/login`、`POST /.sage/logout`、`POST /.sage/draft/prepare-confirm`、`POST /.sage/draft/kickoff-plan`、`POST /.sage/playbook`、`POST /.sage/edit-drafts/create` 纳入完整前置准入与权限矩阵，补齐 `CB1` 缺失的 4 项校验。
  2. 跑通全仓门禁、包体积校准、6 主题 × 亮暗双密度截图巡检与无障碍扫描。
- **验收判据**：
  - `route-authority-matrix.json` `violation === 0` 且 `CB1.status === 'complete'`。
  - `pnpm run gate:full` 退出码 `0`。
  - 零源码含未入 `FeatureGate` 的硬编码 `即将推出`。
