---
title: Sage.app 全页面待接线与未闭环功能 MECE 审计、优化设计与端到端闭环方案
doc_type: plan
status: proposed
created: 2026-12-01
updated: 2026-12-01
adr: ADR-0590
---

# Sage.app 全页面待接线与未闭环功能 MECE 审计、优化设计与端到端闭环方案

- 日期：2026-12-01
- 关联决策：[ADR-0590](../adr/ADR-0590.md) · [决策记录 Note](../notes/proposed/architecture/2026-12-01-unwired-features-e2e-closure.md)
- 工程规格：[端到端闭环规格](../specs/2026-12-01-unwired-features-e2e-closure-spec.md)
- 执行票据：[端到端闭环票据](../plans/2026-12-01-unwired-features-e2e-closure-tickets.md)
- 基座与平行边界：
  - `@deepseek-ai/dsh-*@0.2.2-rc.5`（只读 pin，[ADR-0008](../adr/ADR-0008.md)）
  - 历史复用基线：[billing-accounts 复用规格](../specs/2026-11-26-billing-accounts-desktop-reuse-spec.md)（[ADR-0542](../adr/ADR-0542.md)）、[Account Identity 契约](../specs/2026-11-25-account-identity-contract.md)（[ADR-0541](../adr/ADR-0541.md)）、[Sage Root 归属规格](../specs/2026-11-26-sage-root-ownership-spec.md)（[ADR-0543](../adr/ADR-0543.md)）
  - 2026-11-30 / 12-01 已规划专项：[ADR-0585](../adr/ADR-0585.md)（动态 Chat-UI/UX）、[ADR-0586](../adr/ADR-0586.md)（Native Agent 缺口）、[ADR-0587](../adr/ADR-0587.md)（工作区重构）、[ADR-0588](../adr/ADR-0588.md)（外部 MCP 知识库与 53 专家绑定）、[ADR-0589](../adr/ADR-0589.md)（静态页面 UI/UX）

## 1. 审计范围与实码取证方法

本次在**零源码修改、零并行会话干扰**前提下，对 Sage.app 桌面端与服务层进行全量静态实码普查：

1. **渲染层全覆盖**：19 个顶级 `Page`（`新任务` / `进行中` / `收件` / `成果` / `全部任务` / `工作区` / `专家` / `专家团队` / `专家协作网络` / `新建专家` / `编排视图` / `知识中心` / `扩展` / `自动化` / `通知中心` / `用量与账单` / `协作` / `账号与设置` / 全局搜索与首启 `LoginPage`/`OnboardingPage`）、15 个 `SettingsPane`、侧栏全局入口与会话动态流。
2. **协议与选项差分**：核验 [app-service-options.ts](../../apps/sage-shell/src/main/app-service-options.ts) 的 227 个 `SageAppServiceOptions` 端口、[composition.ts](../../apps/sage-shell/src/appservice/composition.ts) 的 200 个 `ServiceOptions` 端口，以及 [main/index.ts](../../apps/sage-shell/src/main/index.ts) 和 5 个主进程装配模块的实际接线。
3. **路由权威矩阵核验**：盘点 [route-authority-matrix.json](../../apps/sage-shell/src/appservice/route-authority-matrix.json) 全部 106 条路由及其 `currentAuthority` / `callerBindings.CB1` 状态。
4. **已接线澄清（排除误判）**：核实四处注释陈旧或曾被疑为未接线的能力**均已真实接通**，不误列为缺口：
   - `editDrafts.executeWriteback` 已于 [main/index.ts](../../apps/sage-shell/src/main/index.ts#L966) 接入 `executeGovernedEditDraftWriteback`（仅 [edit-drafts.ts](../../apps/sage-shell/src/main/session/edit-drafts.ts#L71) 注释过时）。
   - `matterAdmin.renameMatter` 已于 [main/index.ts](../../apps/sage-shell/src/main/index.ts#L545) 接入 `drafts.renameConvertedMatter`（仅 [matter-admin.ts](../../apps/sage-shell/src/main/matter/matter-admin.ts#L15) 注释过时）。
   - `incrementKnowledgeCitationCounts` 已于 [memory-recall.ts](../../apps/sage-shell/src/main/memory/memory-recall.ts#L326) 在每次召回后真实递增。
   - Office 文档预览已于 [artifact-preview.ts](../../apps/sage-shell/src/main/matter/artifact-preview.ts#L196) 接入 `officeToPdf/render`，且 `artifact-format-deferred` 已无任何后端发射点。

## 2. MECE 34 项全量实码台账

严格按 **MECE（Mutually Exclusive, Collectively Exhaustive）** 原则，将全应用全部待接线、半接线、云端依赖、暂缓与伪入口收敛至 **5 个互斥且穷尽的处置桶（共 34 项）**，每项只属于唯一归属桶，且与 `ADR-0585`–`0585` 无重叠。

### Bucket A · 本机立即可闭环（14 项：8 项 P0 断链修复 + 6 项 P1 能力补齐）

| 编号 | 级别 | 页面 / 域 | 实码断链证据 | 优化与闭环方案 |
| --- | --- | --- | --- | --- |
| A01 | P0 | 自动化 `run-now` 与 CRUD | [main/index.ts](../../apps/sage-shell/src/main/index.ts#L425) 已给 30s tick 接入 `createAutomationPlaybookExecutor`，但 [automation-store.ts](../../apps/sage-shell/src/main/domain/automation-store.ts#L283) `run-now` 仍写死 `skipped`/`executor-not-wired`；[automation-runs-panel.tsx](../../apps/sage-shell/src/product/app/desktop/automation/automation-runs-panel.tsx#L198-L214) 被迫并列双按钮；`POST /.sage/automation` 缺 `delete` 且 UI 缺编辑/删除。 | `run-now` 复用 `finishFiring` 触发真实 Playbook 执行并闭合 `running → succeeded/failed`；UI 合一「立即运行」按钮；扩展 `save` 编辑回填与 `delete` 写动词。 |
| A02 | P1 | 自动化 · 本机提醒周期 | [session-controls-publication.ts](../../apps/sage-shell/src/main/session/session-controls-publication.ts#L464) 已声明 `after_seconds \| at \| every_seconds \| daily \| weekly \| cron`，但 [schedule-panel.tsx](../../apps/sage-shell/src/product/app/desktop/session/schedule-panel.tsx#L120-L141) 只暴露 `after_seconds`。 | 补齐 6 种调度selector UI 控件与参数校验，复用现有 `schedule/create` 通道。 |
| A03 | P1 | 自动化 · 领域监听源管理 | [main-domain-wiring.ts](../../apps/sage-shell/src/main/main-domain-wiring.ts#L145-L172) 已运行 `watchSource`/`scheduleSource`/`webhookSource`，但 `POST /.sage/domain` 只有 `decide`，[domain-tickets-panel.tsx](../../apps/sage-shell/src/product/app/desktop/matter/domain-tickets-panel.tsx) 只读展示。 | 为 `POST /.sage/domain` 新增 `source-save`/`source-remove`/`source-toggle`，在面板补齐监听源增删启停表单，经 `DATA_FILES` 原子落盘。 |
| A04 | P0 | 收件箱 · 漏斗、一键转待办与企微 | [inbox-messages-section.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/inbox-messages-section.tsx#L228) 传 `channels={[]}`；仅支持关联已有 `matterRef` 无法一键建新任务；企微在 [main-inbox-wiring.ts](../../apps/sage-shell/src/main/main-inbox-wiring.ts#L7) 固定报 `inbox-provider-not-wired`。 | 传入真实 `channels` 修通漏斗；新增「转为新任务（新建事项/草稿）」一键链路；企微改为复用 `webhook-source.ts`（`ADR-0485`）本地 Webhook 回调接入。 |
| A05 | P0 | 知识图谱 · 4 写动词 UI 与状态标 | 后端已实现 `entity-create/update/remove` 与 `edge-create/remove` 5 动作，但 [knowledge-graph-view.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/knowledge-graph-view.tsx#L230-L276) 仅接 `entity-create` 且仍挂 `只读 · 首期`。 | 在详情与工具栏补齐实体编辑/删除、关系连线创建/删除 UI；摘除过时 `只读 · 首期` 徽标。 |
| A06 | P1 | 知识库 · 库/条目的编辑与删除 | [knowledge-store.ts](../../apps/sage-shell/src/main/knowledge/knowledge-store.ts) 缺库重命名/删除与条目编辑/删除。 | 新增 `base-rename`/`base-delete`/`entry-update`/`entry-remove` 写动作（含对应 UI 操作与二次确认），遵守 `ADR-0579` 原子写。 |
| A07 | P1 | 知识中心 · `repoWiki` 按需生成 | [main/index.ts](../../apps/sage-shell/src/main/index.ts#L1398) 硬编码 `repoWiki: { projects: [] }`，[composition.ts](../../apps/sage-shell/src/appservice/composition.ts#L747-L757) 填出全员 `未生成 · 0 页`。 | 按 用户 D2 裁决：新增 `POST /.sage/knowledge/wiki/generate` 显式扫描已登记工作区、通过 `repo-wiki-store` 持久化摘要页与卡片并更新只读投影。 |
| A08 | P1 | 编排 · Playbook 删改与 `USR-*` 下拉 | [playbook-store.ts](../../apps/sage-shell/src/main/knowledge/playbook-store.ts) 无 `update`/`delete`；[orchestration-page.tsx](../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx#L190) 下拉漏掉后端 [main-playbook-wiring.ts](../../apps/sage-shell/src/main/main-playbook-wiring.ts#L68) 已放行的 `USR-*`。 | 补齐 `update`/`delete`；步骤专家下拉合并显示自建专家（`USR-*`）并同步支持已保存流程编辑回填。 |
| A09 | P0 | 自建专家 `USR-*` 与团队 `TEAM-*` 运行态 | [commerce-session-bridge.ts](../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts#L122-L127) 丢弃 `USR-*` 的 `skills`/`tools`/`knowledge`（[experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx#L327) 被迫免责）；[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx#L688-L690) 未传 `onStartChat`/`onOpenExpert` 给团队与网络页。 | 按用户 D4 裁决：`USR-*` 全部声明字段经 `resolveExpertToolPolicy` 与 `<untrusted_reference>` 注入上下文并摘除免责文案；`page.tsx` 透传跳转并支持团队一键转多步 Playbook。 |
| A10 | P0 | 扩展管理 · 插件伪表单与连接器市场 | [monitor-and-search-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx#L219,L420-L482)「上传 Plugin」写进易失 `window.name`；[extensions-market.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/extensions-market.tsx#L317-L347)「连接器」未接 `UnifiedMarketBoard` v2 且 8/10 分类恒空。 | 移除无写盘功能的插件假上传表单并统一导流至 `UnifiedMarketBoard`（`/.sage/extensions/install`）；连接器市场接入 `MarketCatalog` v2 发现流并清洗空分类。 |
| A11 | P0 | 局域网手机审批桥闭环 | [mobile-approval-bridge.ts](../../apps/sage-shell/src/main/session/mobile-approval-bridge.ts#L100) 默认绑 `127.0.0.1` 致手机无法连接；[main-collaboration-knowledge-wiring.ts](../../apps/sage-shell/src/main/main-collaboration-knowledge-wiring.ts#L112-L120) 丢弃 `url`/`port`；[settings-sandbox-companions-pane.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-sandbox-companions-pane.tsx#L35-L46) 画假 5×5 SVG 矩阵。 | 按用户 D3 裁决：新增显式 opt-in LAN 绑定开关、回传可达 `url`/`expiresAt`、替换为纯 TS 标准 QR SVG 编码器并收口唯一入口。 |
| A12 | P0 | 通知中心重读与邮件复选框诚实态 | [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx#L725) 未传 `state.notifications` 致 [notification-center-page.tsx](../../apps/sage-shell/src/product/app/desktop/inbox/notification-center-page.tsx#L72-L87) 重复发请求；[settings-notifications-pane.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-notifications-pane.tsx#L109) 邮件列可改无投递。 | `page.tsx` 透传 `notifications` 消除重读；邮件列改为受 `FeatureGate('notifications.email')` 禁用锁控显。 |
| A13 | P1 | 快捷键声明与实装对齐 | [settings-observed.ts](../../apps/sage-shell/src/product/app/desktop/settings/settings-observed.ts#L58-L76) 声明了 `@` 选专家、`#` 引用资料、`E` 交给专家、`#` 忽略，但 UI 无按键监听。 | 补齐输入框 `@`/`#` 键盘唤起弹层，与收件列表聚焦态 `E` 交给专家 / `#` 忽略快捷键监听。 |
| A14 | P1 | 6 条 `violation` 路由与 `CB1` 收口 | [route-authority-matrix.json](../../apps/sage-shell/src/appservice/route-authority-matrix.json) 存在 6 条 `violation`（`login`/`logout`/`prepare-confirm`/`kickoff-plan`/`playbook`/`edit-drafts/create`）及 `CB1` 4 项缺失。 | 按用户 D6 裁决：6 条路由接入显式权威分类与 `callerBinding`；补全 `origin-required`/`frame-ready`/`active-session`/`read-policy`，矩阵归 0 违规。 |

### Bucket B · 依赖云端基础设施（6 项 — 纳入 `FeatureGate` 并锚定既有 ADR）

| 编号 | 能力项 | 实码依据 | 锚定 ADR / Ticket |
| --- | --- | --- | --- |
| B01 | 云身份 OIDC 登录与跨主体数据根防串户 | `LoginPage` / `AccountEntry` / `ProfilePane` | [ADR-0541](../adr/ADR-0541.md)（`BR-52`/`53`）与 [ADR-0543](../adr/ADR-0543.md)（`BR-02`/`03`） |
| B02 | 云端套餐额度与资源包用量统计 | [composition.ts](../../apps/sage-shell/src/appservice/composition.ts#L1164) `usage-provider-unavailable` | [ADR-0542](../adr/ADR-0542.md)（`BR-19`–`BR-22`） |
| B03 | 在线账单、发票申请、充值与购买入口 | [usage-billing-page.tsx](../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx#L181-L186) | [ADR-0542](../adr/ADR-0542.md)（`BR-23`–`BR-25`） |
| B04 | 按单条任务用量明细（云计费 vs 本机 Token） | [usage-billing-page.tsx](../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx#L189-L206) | 本机 Token 归 [ADR-0586](../adr/ADR-0586.md) `NA-01`；云账单归 [ADR-0542](../adr/ADR-0542.md) |
| B05 | 应用内自动检查更新与发行源 | [desktop-sidebar-shell.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx#L314-L316) | 接续 [ADR-0538](../adr/ADR-0538.md)/[ADR-0539](../adr/ADR-0539.md) 公开发行链 |
| B06 | 邮件通知网关投递 | [settings-notifications-pane.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-notifications-pane.tsx#L109) | `FeatureGate('notifications.email')` + 云端邮箱服务 |

### Bucket C · 已由近期专项 ADR 完整认领（5 项 — 严格 MECE 去重）

| 编号 | 专项主题 | 权威 ADR | 说明 |
| --- | --- | --- | --- |
| C01 | 会话动态流式输出、Settling Bridge、Action Dock 与工具可视化 | [ADR-0585](../adr/ADR-0585.md) | 零重叠；本计划不触碰会话动态渲染区 |
| C02 | Native Agent 运行时缺口（token 限额、MGT、Verifier、4 键诊断、`runs.jsonl`） | [ADR-0586](../adr/ADR-0586.md) | 零重叠；本计划 B04 按任务本地明细依赖其 `NA-01` |
| C03 | 工作区双视图、`/.sage/workspace/pick` 与表单整理 | [ADR-0587](../adr/ADR-0587.md) | 零重叠；本计划不改工作区主体页面 |
| C04 | 外部 MCP 知识库（`kb-agent-qa`/`kb-nativo`）、JSON 导入、`mcp/probe` 与专家 KB 绑定 | [ADR-0588](../adr/ADR-0588.md) | 零重叠；E01 移除 MCP SSE 与 `ADR-0588` 协同 |
| C05 | 静态页面 UI/UX、两分类侧栏、收件抽屉、协作并入全部任务、设置 3+1 组 | [ADR-0589](../adr/ADR-0589.md) | 零重叠；A04/A10/E02–E04 严守其结构契约 |

### Bucket D · 有意暂缓 / 不进首批（4 项 — 统一 `FeatureGate` 控显）

| 编号 | 能力项 | 实码位置 | 暂缓理由与收敛方式 |
| --- | --- | --- | --- |
| D01 | 企业管理 4 子页（成员/额度/策略/离职） | [enterprise-pane.tsx](../../apps/sage-shell/src/product/app/desktop/settings/enterprise-pane.tsx) | 对齐 `ADR-0542` Q8；经 `FeatureGate` 统一折叠诚实态 |
| D02 | 工作区成员权限与共享协作 | `audit 08` / [ADR-0587](../adr/ADR-0587.md) | 对齐 `ADR-0542` Q8；不暴露成员共享假按钮 |
| D03 | 桌面自动点击控制 / Computer Use | [settings-sandbox-companions-pane.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-sandbox-companions-pane.tsx#L177-L183) | 涉及系统辅助功能与录屏高权限；保持默认锁定 |
| D04 | 全应用英文切换字典（`language: 'zh' \| 'en'`） | [settings-view.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx#L210,L250) | 按用户 D5 裁决：当前无 i18n 词典，纳入 `FeatureGate` 收敛诚实状态 |

### Bucket E · 清理与退役项（5 项 — 全面精准清理）

| 编号 | 清理目标 | 实码位置 | 动作 |
| --- | --- | --- | --- |
| E01 | MCP `SSE（暂不保存）` 废选项 | [mcp-form.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx#L277) | 从 `<select>` 删除；协同 `ADR-0588` |
| E02 | 无消费 `settingsLeaves` 轮询与孤儿 `mobile-page` | [main/index.ts](../../apps/sage-shell/src/main/index.ts#L1311-L1325)、`settings-leaves.ts`、`mobile-page.tsx` | 停止 `/.sage/state` 中生成无消费者字段并移除孤儿文件；手机审批收口至安全设置 |
| E03 | 安全页 2 条过时「即将推出」行 | [settings-observed.ts](../../apps/sage-shell/src/product/app/desktop/settings/settings-observed.ts#L153-L154) | 修正为「已开启（出站密钥脱敏 / 工具调用运行前审批）」 |
| E04 | 扩展「智能体」僵尸 Tab 与专家页 `hidden` 死卡 | [monitor-and-search-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx#L501-L502)、[experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx#L462-L468) | 下线无运行时契约的僵尸 Tab；删除 `hidden` DOM 死节点 |
| E05 | 过时「Production leaves it unwired」注释 | [edit-drafts.ts](../../apps/sage-shell/src/main/session/edit-drafts.ts#L71)、[matter-admin.ts](../../apps/sage-shell/src/main/matter/matter-admin.ts#L15) | 更新注释与当前 `main/index.ts` 实装对齐 |

## 3. 分阶段实施路线与热文件锁位

```
Phase A（零共享壳冲突 · 纯引擎与表定义，可与收尾阶段平行预制）
  ├── E2E-01 FeatureGate 注册表与诚实状态组件 (`product/feature-gate.ts`)
  ├── E2E-02 repoWiki 静态扫描与索引引擎 (`main/knowledge/repo-wiki-store.ts`)
  ├── E2E-03 自动化 / Playbook / 知识库 Store CRUD 扩展
  ├── E2E-04 领域监听源 CRUD Store + 企微 Webhook 适配器 (`main/inbox/inbox-provider-wecom-webhook.ts`)
  └── E2E-05 手机审批桥 LAN opt-in + 标准 QR SVG 编码器 (`main/session/qr-svg.ts`)
        │
        ▼ （等待并行会话完成 & ADR-0586/0583/0584/0585 锁窗让出）
Phase B-1（P0 断链修复 + Bucket E 全面清理，按热文件串行合入）
  ├── E2E-06 自动化 run-now 真实执行与去双按钮
  ├── E2E-07 收件漏斗传参 + 一键转待办 + 企微 Webhook 接线
  ├── E2E-08 知识图谱 4 写动词 UI 与摘除只读标
  ├── E2E-09 USR-* / TEAM-* 运行态注入与编排/团队联动闭环
  ├── E2E-10 扩展插件伪上传清理与连接器市场 v2 接线
  └── E2E-11 Bucket E 清理 + 手机审批桥统一入口 + 通知去重读与邮件门控
        │
        ▼
Phase B-2（P1 能力补齐 + 6 条 violation 路由清零 + 全壳验收）
  ├── E2E-12 repoWiki UI + 知识库/Playbook/自动化删改 + 6 周期提醒 + 监听源面板
  ├── E2E-13 快捷键 `@` / `#` / `E` / `#` 真实键盘监听对齐
  └── E2E-14 6 条 violation 路由 + CB1 4 项收口 + feature-gate 门禁 + gate:full 验收
```

### 热文件互斥锁约定
- **`route-skeleton.ts` / `route-authority-matrix.json`**：Phase B-2 `E2E-14` 须避开 `ADR-0588` (`MKB-05/06`) 窗口后独占修改。
- **`DATA_FILES` ([data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts))**：统一登记 `repoWikiIndex` 与监听源扩展路径，禁止内联路径字面量（[ADR-0580](../adr/ADR-0580.md)）。
- **`page.tsx` 与 `desktop/` 模块 Roster**：所有新组件只入 `MODULE_ROSTERS` 已登记子目录（[ADR-0560](../adr/ADR-0560.md)），单文件严格控制在 800 行以内。
