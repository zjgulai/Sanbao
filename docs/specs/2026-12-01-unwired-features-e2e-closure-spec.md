---
title: Sage.app 全页面待接线与未闭环功能端到端闭环规格
doc_type: spec
status: proposed
created: 2026-12-01
updated: 2026-12-01
adr: ADR-0590
---

# Sage.app 全页面待接线与未闭环功能端到端闭环规格

- 关联方案：[全页面待接线与未闭环功能方案](../plans/2026-12-01-unwired-features-e2e-closure-plan.md)
- 关联票据：[端到端闭环执行票据](../plans/2026-12-01-unwired-features-e2e-closure-tickets.md)
- 关联决策：[ADR-0590](../adr/ADR-0590.md) · [决策记录 Note](../notes/proposed/architecture/2026-12-01-unwired-features-e2e-closure.md)

## 1. 范围与基座约束红线

1. **基座只读 pin（[ADR-0008](../adr/ADR-0008.md)）**：严禁修改 `vendor/dsh-desktop` 与 `deepseek-harness` 内部源码；`schedule/create` 仅使用既有 `after_seconds | at | every_seconds | daily | weekly | cron` 契约；MCP 客户端维持 `stdio | streamable-http`。
2. **数据路径、唯一写者与原子写红线（[ADR-0579](../adr/ADR-0579.md)、[ADR-0580](../adr/ADR-0580.md)、[ADR-0581](../adr/ADR-0581.md)、[ADR-0582](../adr/ADR-0582.md)）**：所有新增本机持久化文件一律同步登记 `apps/sage-shell/src/persistence/data-files.ts` 的 `DATA_FILES` 与 `DATA_FILE_WRITERS`，写入一律使用 `writeAtomicJson0600`（或显式封缄原子写），读取使用 `lstatSync` + `O_NOFOLLOW`。注意：`domainWebhookSources` 在 `ADR-0581` D3 暂记为 `'read-only'`，领域监听源写盘启用后须显式切换为 `'main/domain/webhook-source.ts'`。
3. **分层与模块花名册红线（[ADR-0549](../adr/ADR-0549.md)、[ADR-0556](../adr/ADR-0556.md)、[ADR-0560](../adr/ADR-0560.md)）**：
   - `product/` 共享逻辑不得反向依赖 `product/app/`，严禁 `main/` 导入 `product/app/`。
   - 新增模块必须置于 `MODULE_ROSTERS` 已登记子目录（`main/{automation|domain|extensions|inbox|knowledge|matter|session|settings|shell}/`、`desktop/{automation|composer|experts|extensions|inbox|knowledge|matter|session|settings|ui}/`），单文件不超过 800 行。
4. **视觉 Token 与文案归口（[ADR-0575](../adr/ADR-0575.md)、[ADR-0589](../adr/ADR-0589.md)）**：零新增 `theme-tokens.ts` 视觉 Token；所有全局文案与拒答/未开通提示收口于 [copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts) 及 `FeatureGate`。

## 2. 单一 `FeatureGate` 真相表（Bucket B / D / E）

### 2.1 类型与存储结构
新建共享声明模块 `apps/sage-shell/src/product/feature-gate.ts` 与前端展示原语 `apps/sage-shell/src/product/app/desktop/ui/feature-gate-banner.tsx`：

```ts
export type FeatureGateState = 'wired' | 'cloud-pending' | 'deferred' | 'retired'

export type FeatureGateId =
  | 'auth.oidc-cloud'           // B01 -> ADR-0541 + ADR-0543
  | 'billing.cloud-quota'       // B02 -> ADR-0542 BR-19..22
  | 'billing.invoices-topup'    // B03 -> ADR-0542 BR-23..25
  | 'billing.cloud-task-ledger' // B04 -> ADR-0542 + ADR-0586 NA-01
  | 'app.auto-updater'          // B05 -> ADR-0538/0539 后续
  | 'notifications.email'       // B06 -> 云端邮箱外发
  | 'enterprise.admin-panes'    // D01 -> ADR-0542 Q8
  | 'workspace.member-sharing'  // D02 -> ADR-0542 Q8
  | 'automation.computer-use'   // D03 -> 高敏桌面自动化锁定
  | 'i18n.english-pack'         // D04 -> 全仓英文词典

export interface FeatureGateSpec {
  readonly id: FeatureGateId
  readonly state: FeatureGateState
  readonly ownerAdr: string
  readonly title: string
  readonly honestSummary: string
  readonly fallbackGuidance: string
}
```

### 2.2 一致性契约
- `apps/sage-shell/src/product/app/desktop/` 严禁在 `FeatureGate` 之外散落未登记的硬编码 `'即将推出'` / `'comingSoon'` / `'暂未开放'`。
- 所有 Bucket B/D 入口组件统一消费 `<FeatureGateNotice gateId="..." variant="inline | banner" />`，并按 `ownerAdr` 明确声明当前本地替代路径（如 `billing.invoices-topup` 指向「本地用量预估」，`billing.cloud-task-ledger` 本地 token 统计优先读取 `ADR-0586` `NA-01` `runs.jsonl`）。
- 为 `notifications.email` 复选框列增加 `disabled` + `title` 说明，防止用户勾选后误以为邮件已开通投递。

## 3. 自动化与领域监听源闭环规格（A01 / A02 / A03）

### 3.1 `run-now` 与自动化全量 CRUD（A01）
1. **`AutomationWriteRequest` 扩展**（[contracts.ts](../../apps/sage-shell/src/appservice/contracts.ts)）：
   - `operation` 新增 `'delete'`：`{ readonly operation: 'delete'; readonly definitionId: string }`。
   - `save` 保留既有创建/编辑双语义（携带 `definitionId` 即更新），删除时清理对应调度条目但保留既有审计 `runs`（附 `definitionDeleted?: true` 只读标注，不销毁历史事实）。
2. **`run-now` 执行接线**：
   - 将 [main/index.ts](../../apps/sage-shell/src/main/index.ts#L425) 的 `execute`（`createAutomationPlaybookExecutor`）注入 [automation-store.ts](../../apps/sage-shell/src/main/domain/automation-store.ts) 的 `run-now` 处理器（或上提为 `scheduler.runNow(definitionId)`）。
   - `run-now` 立即写入 `outcome: 'running'` 运行行、同步提交 `ingestRun`、异步调用 `execute(definition.playbookRef)` 并经 `finishFiring` 回填 `succeeded` 或具名 `failed`，严禁再写入 `executor-not-wired`。
   - 前端 [automation-runs-panel.tsx](../../apps/sage-shell/src/product/app/desktop/automation/automation-runs-panel.tsx) 合并「立即运行」与「执行流程模板」为单一「立即运行」主按钮，并新增「编辑」「删除（二次确认）」按钮。

### 3.2 本机提醒 6 种调度器扩展（A02）
- [schedule-panel.tsx](../../apps/sage-shell/src/product/app/desktop/session/schedule-panel.tsx) 支持 [session-controls-publication.ts](../../apps/sage-shell/src/main/session/session-controls-publication.ts#L464) 已声明的全部 6 种调度选择器：`after_seconds`（延后分钟数）、`at`（指定本地时刻 ISO 转换）、`every_seconds`（固定间隔）、`daily`（每日 `HH:MM`）、`weekly`（每周周几 + `HH:MM`）、`cron`（5 段标准表达式 + 前端格式预览）。

### 3.3 领域监听源 CRUD 契约（A03）
- 扩展 `POST /.sage/domain` 请求联合（`DomainTicketWriteRequest` 或新增 `DomainSourceWriteRequest`）：
  - `kind: 'decide'`（保持既有工单确认/驳回不变）。
  - `kind: 'source-save'`：`sourceType: 'fs-watch' | 'schedule' | 'webhook'` + 各类型声明字段（目录/ glob 过滤、scheduleId 绑定、webhook 路径/HMAC secret 引用），路径校验复 `adoptablePath`。
  - `kind: 'source-toggle'`：`{ sourceType, id, enabled: boolean }`。
  - `kind: 'source-remove'`：`{ sourceType, id }`。
- 写后即时更新 [main-domain-wiring.ts](../../apps/sage-shell/src/main/main-domain-wiring.ts) 运行态（启停 `watchSource` / `scheduleSource` / `webhookSource` 热重载规则），经 `DATA_FILES.domainWatchSources` / `domainScheduleBindings` / `domainWebhookSources` 原子写入。

## 4. 收件箱全链路与企业微信 Webhook 规格（A04）

1. **真实漏斗注入**：[matter-partition-page.tsx](../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx) 与 [inbox-messages-section.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/inbox-messages-section.tsx) 从 `fetchInboxChannels()` 读取真实 `channels` 传入 `<InboxWakeFunnelCard channels={channels} messages={messages} />`，禁止硬编码 `[]`。
2. **消息一键「转为新任务」**：
   - 在消息卡新增「转为新任务」按钮，点击后调用既有的受保护草稿流（`POST /.sage/draft/create`，携带渠道来源元数据 `[来自收件箱: <channelName>/<senderName>]` + 正文），随后调用 `postInboxMessage({ action: 'message-update', messageId, linkedDraftId })` 并支持一键跳转「新任务」查看/确认开工，不越权绕过开工确认栅栏。
3. **企业微信 Webhook 回调接入**：
   - 新建 `apps/sage-shell/src/main/inbox/inbox-provider-wecom-webhook.ts`：复用 [webhook-source.ts](../../apps/sage-shell/src/main/domain/webhook-source.ts)（[ADR-0485](../adr/ADR-0485.md)）的 loopback/opt-in HTTP 接收器与签名校验。
   - [inbox-channels-section.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/inbox-channels-section.tsx) 选择 `企业微信` 时，唤醒策略自动切换为 `Webhook 回调` 并展示只读回调端点与验签 token 引用配置（凭据仅存 `${credential:...}` / `token-vault`，绝不回显明文），收到合规推送后经 `mutateInboxMessages('message-record')` 入账并触发 `deliverArrival`。

## 5. 知识中心 CRUD、图谱全操作与 `repoWiki` 生成规格（A05 / A06 / A07）

### 5.1 知识图谱完整 5 动作（A05）
- [knowledge-graph-view.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/knowledge-graph-view.tsx) 删除 `.knowledge-graph-readonly`（`只读 · 首期`），补齐 4 个已存在的后端动作 UI：
  - `entity-update`：选中业务实体后右侧详情支持编辑名称、摘要、新增/标记失效事实。
  - `entity-remove`：右侧详情提供二次确认「删除实体」（联动清理悬空关系边）。
  - `edge-create`：工具栏与详情卡提供「+ 关联关系」表单（源实体 → `belongs-to | requires | plans-enter | channel | references` → 目标实体）。
  - `edge-remove`：详情页每条关联关系旁提供「解除关系」按钮。

### 5.2 知识库与条目删改 CRUD（A06）
- 扩展 [knowledge-store.ts](../../apps/sage-shell/src/main/knowledge/knowledge-store.ts) 与 `POST /.sage/knowledge/bases`：
  - `kind: 'base-rename'`：`{ baseId, name }`。
  - `kind: 'base-delete'`：`{ baseId }`（清理索引与对应 `notebook.json` 及目录，若为外部 MCP 知识库同步清理绑定提示）。
  - `kind: 'entry-update'`：`{ baseId, entryId, title?, content? }`。
  - `kind: 'entry-remove'`：`{ baseId, entryId }`（重算并同步索引 `documentCount`）。
  - 前端在库卡片菜单与条目详情页补齐对应重命名/编辑/删除按钮（带确认对话框）。

### 5.3 仓库 Wiki (`repoWiki`) 按需生成（A07）
- 新建 `apps/sage-shell/src/main/knowledge/repo-wiki-store.ts`：
  - 在 [data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts) 登记 `repoWikiIndex: 'knowledge/repo-wiki/index.json'` 与分仓产物目录。
  - 新增显式路由 `POST /.sage/knowledge/wiki/generate`（`{ workspaceId }`，归属 `local-system` 准入，主进程根据 `workspaceId` 查找已登记且经 `adoptablePath` 校验的根目录）。
  - **安全与性能护栏**：仅由用户点击触发、禁止读路径自动全盘扫描；扫描忽略 `node_modules` / `.git` / `dist` / `.venv`；每仓上限 `<= 256` 个文本文件、单文件读取上限 `<= 64 KB`、`lstatSync` + `O_NOFOLLOW` 拒绝符号链接；产出结构卡（项目概览、目录模块树、关键入口、技术栈清单），失败写入 `status: 'failed'` 与具名原因码。
  - [main/index.ts](../../apps/sage-shell/src/main/index.ts#L1398) 改为读取 `repoWikiStore.snapshot()`，结束硬编码空数组。
  - [observed-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx) 为每条 `repoWiki.projects` 渲染「生成 / 重新生成 Wiki」按钮与抽屉式文档阅读页。

## 6. 专家 (`USR-*` / `TEAM-*`) 与 Playbook 运行态规格（A08 / A09）

1. **自定义专家 `USR-*` 全字段运行态接入（A09）**：
   - [commerce-session-bridge.ts](../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts#L122-L127) 解析 `USR-*` 时，额外拼装：
     - `usr.skills`：匹配已安装技能 SOP 摘要或声明技能标识；
     - `usr.tools`：输入 `resolveExpertToolPolicy(`${usr.role} ${usr.duty} ${usr.tools.join(' ')}`)` 参与工具策略约束；
     - `usr.knowledge`：若引用已建知识库标题或文本范围，裹以 `<untrusted_reference source="custom-expert-kb">...</untrusted_reference>` 并经 `sanitizeUntrustedReference` + `redactOutboundSecrets` 注入；
     - 注意：个人 MCP 知识库绑定与跨轮持久化由 [ADR-0588](../adr/ADR-0588.md) `sessionsContextBindings` 统一承载，本规格只补齐 `USR-*` 原生字段，绝不重造双套绑定。
   - [experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx#L327) 移除「不代表已授予的运行时能力」免责提示，改为准确显示当前已绑定的技能与工具策略级别。
2. **团队页面与编排页面闭环（A08 / A09）**：
   - [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx#L688-L690) 向 `<ExpertTeamsPage>` 传递 `onOpenExpert`、`onStartTeamChat`（载入 `@团队:<name>` 至新任务草稿）与 `onConvertTeamToPlaybook`（按 `memberRefs` 自动预填多步步骤并跳转编排视图）；向 `<ExpertNetworkPage>` 传递 `onOpenExpert`。
   - [playbook-store.ts](../../apps/sage-shell/src/main/knowledge/playbook-store.ts) `POST /.sage/playbook` 扩展 `action: 'update' | 'delete'`，[orchestration-page.tsx](../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx) 补齐编辑回填、删除确认与 `customExperts`（`USR-*`）步骤专家下拉选项。

## 7. 扩展管理、手机审批桥、通知、快捷键与 Bucket E 收口（A10–A14 / Bucket E）

1. **扩展管理闭环（A10）**：
   - 移除 [monitor-and-search-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx#L219,L420-L482) 针对「插件」的无文件拾取伪表单；点击「添加插件」改为引导至「扩展市场（统一市场 `/.sage/extensions/install`）」或通过对话创建。
   - [extensions-market.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/extensions-market.tsx)「连接器」Tab 接入 `UnifiedMarketBoard`（`MarketCatalog` v2 + `/.sage/extensions/mcp` 一键安装），移除 `EXTENSIONS_EMPTY` 假提示并精简为真实有条目的分类。
2. **局域网手机审批桥闭环（A11）**：
   - [mobile-approval-bridge.ts](../../apps/sage-shell/src/main/session/mobile-approval-bridge.ts) 新增显式 `allowLan?: boolean` 参数；默认保持 `127.0.0.1` 不变，仅当用户在安全设置主动开启「允许局域网手机访问」后绑定 `0.0.0.0` 并选取非 loopback IPv4 地址拼装 `http://<lan-ip>:<port>`；`main-collaboration-knowledge-wiring.ts` 同步 `await mobileBridge.mintPairing(...)` 返回 `{ pairingCode, url, expiresAt, lanEnabled }`。
   - 新增零第三方依赖纯 TS QR 码 SVG 编码器 `apps/sage-shell/src/main/session/qr-svg.ts`（或于渲染层安全渲染 `qrPayload` 矩阵），替换 `PairingCodeVisual` 的假 5×5 指纹，确保主流手机扫码器直接识别配对页 URL；收口移除孤儿 `mobile-page.tsx`（原 `settings/mobile-page.tsx`）。
3. **通知中心去重读与邮箱门控（A12）**：
   - [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx#L725) 向 `<NotificationCenterPage>` 传入 `notifications={state.notifications}`；[notification-center-page.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/notification-center-page.tsx) 优先消费传入快照，仅当外部动作触发刷新时调 `onRefresh`。
4. **快捷键补齐（A13）**：
   - 输入框（[desktop-composer.tsx](../../apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx)）补充 `@` 键弹起专家选单与 `#` 键弹起资料/知识库引用选单。
   - 收件待决定与消息列表聚焦行补充 `E`（一键交给默认或自选专家）与 `#`（标记已读/忽略，避开输入框聚焦冲突）。
5. **Bucket E 全面清理（E01–E05）与 `route-authority-matrix` 清零（A14）**：
   - 执行 Bucket E 5 项清理（MCP `SSE`、无消费 `settingsLeaves` 轮询、`settings-observed.ts` 过时 2 行、扩展 `智能体` Tab 与专家 `hidden` 死卡、`edit-drafts.ts`/`matter-admin.ts` 过时注释）。
   - 收口 [route-authority-matrix.json](../../apps/sage-shell/src/appservice/route-authority-matrix.json) 6 条 `violation`（将 `/login`/`/logout` 纳入显式 `auth-boundary` 策略、`prepare-confirm`/`kickoff-plan`/`playbook`/`edit-drafts/create` 补全标准 `protected-effect` 前置准入链）并补齐 `CB1` 的 4 项绑定校验。
