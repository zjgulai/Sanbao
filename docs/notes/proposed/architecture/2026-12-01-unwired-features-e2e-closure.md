---
title: ADR-0590 全页面待接线与未闭环功能 MECE 审计与端到端闭环架构记录
doc_type: note
lifecycle: proposed
class: architecture
status: proposed
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
adr: ADR-0590
---

# ADR-0590 全页面待接线与未闭环功能 MECE 审计与端到端闭环架构记录

- 日期：2026-12-01
- 对应决策：[ADR-0590](../../../adr/ADR-0590.md)
- 优化方案：[全页面待接线与未闭环功能方案](../../../plans/2026-12-01-unwired-features-e2e-closure-plan.md)
- 工程规格：[端到端闭环规格](../../../specs/2026-12-01-unwired-features-e2e-closure-spec.md)
- 执行票据：[端到端闭环执行票据](../../../plans/2026-12-01-unwired-features-e2e-closure-tickets.md)

## Problem

在完成会话动态面（[ADR-0585](../../../adr/ADR-0585.md)）、Native Agent 缺口（[ADR-0586](../../../adr/ADR-0586.md)）、工作区双视图（[ADR-0587](../../../adr/ADR-0587.md)）、外部 MCP 知识库（[ADR-0588](../../../adr/ADR-0588.md)）与静态页面 UI/UX（[ADR-0589](../../../adr/ADR-0589.md)）五项专项设计后，针对 Sage.app 全应用 19 页、15 设置子页、227 个 [app-service-options.ts](../../../../apps/sage-shell/src/main/app-service-options.ts) 端口及 106 条 [route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json) 路由执行 MECE 实码盘点，发现 34 项跨前后端断链、半接线与假入口：

1. **大量前端能力空转或有后端无前端**：
   - [automation-store.ts](../../../../apps/sage-shell/src/main/domain/automation-store.ts#L283) 的 `run-now` 仍写死 `skipped / executor-not-wired`，即使 [main/index.ts](../../../../apps/sage-shell/src/main/index.ts#L425) 已接通真实 `createAutomationPlaybookExecutor`。
   - [inbox-messages-section.tsx](../../../../apps/sage-shell/src/product/app/desktop/inbox/inbox-messages-section.tsx#L228) 硬编码 `channels={[]}` 且不能一键建新任务，企业微信仍硬编码不可轮询；[main-domain-wiring.ts](../../../../apps/sage-shell/src/main/main-domain-wiring.ts#L145-L172) 监听源、知识图谱 4 写动词（`entity-update/remove`、`edge-create/remove`）、`SchedulePanel` 6 种周期调度虽有后端协议却缺 UI。
   - [main/index.ts](../../../../apps/sage-shell/src/main/index.ts#L1398) 硬编码 `repoWiki: { projects: [] }`，前端仍渲染所有工作区恒为 `未生成 · 0 页`；[commerce-session-bridge.ts](../../../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts#L122-L127) 丢失 `USR-*` 的 `skills`/`tools`/`knowledge`，[page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx#L688-L690) 漏传团队/网络回调。
   - [mobile-approval-bridge.ts](../../../../apps/sage-shell/src/main/session/mobile-approval-bridge.ts#L100) 仅监听 `127.0.0.1` 且 [settings-sandbox-companions-pane.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-sandbox-companions-pane.tsx#L35-L46) 绘制不可扫描的假 5×5 SVG；[monitor-and-search-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx#L219,L420-L482) 的插件上传流写进易失 `window.name`；[extensions-market.tsx](../../../../apps/sage-shell/src/product/app/desktop/extensions/extensions-market.tsx#L317-L347) 连接器未接市场 v2。
2. **伪入口、无消费轮询与安全债共存**：
   - [main/index.ts](../../../../apps/sage-shell/src/main/index.ts#L1311-L1325) 无消费者 `settingsLeaves` 每轮同步读盘、孤儿 `mobile-page.tsx`、安全页 2 条过时「即将推出」行、[mcp-form.tsx](../../../../apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx#L277) `SSE`、扩展 `智能体` Tab 与无词典 `language: 'zh' | 'en'` 制造虚假或自相矛盾状态。
   - 云端依赖项（6 项）与暂缓项（4 项）无集中真相表，硬编码 `即将推出` 散落多文件；[route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json) 遗留 6 条 `violation` 路由与 4 项 `CB1` 缺失。

## Decision

经用户 2026-12-01 六项 `/grill-me` 决策逐条确认推荐方案，确立六条架构裁决（D1–D6）：

1. **D1 · 完整本机闭环 14 项（Bucket A）并分 P0 / P1 推进**：所有本机可闭环功能全部纳入（8 项 P0 断链修复在 Phase B-1 优先合入，6 项 P1 能力补齐在 Phase B-2 完成），同步扩展自动化、知识库、Playbook 与领域监听源全量 CRUD。
2. **D2 · 仓库 Wiki (`repoWiki`) 按需扫描闭环**：废除硬编码空数组，在 Phase A/B-2 落地 `POST /.sage/knowledge/wiki/generate` 与 `repo-wiki-store`（仅显式触发、遵守 `O_NOFOLLOW` 与单仓体积/数量上限，严禁读路径全扫）。
3. **D3 · 企业微信 Webhook 回调 + 局域网手机审批桥双闭环**：企微放弃不存在的轮询 API，改为复用 [webhook-source.ts](../../../../apps/sage-shell/src/main/domain/webhook-source.ts)（[ADR-0485](../../../adr/ADR-0485.md)）本地回调接入；手机审批桥新增显式 opt-in LAN 绑定、回传可达 `url`/`expiresAt`、生成标准 ISO/IEC 18004 QR SVG 并统一设置入口。
4. **D4 · `USR-*` 与 `TEAM-*` 完整运行态打通**：[commerce-session-bridge.ts](../../../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts) 全量注入 `USR-*` 的 `skills`/`tools`/`knowledge`（含策略校验与 `<untrusted_reference>` 护栏），编排步骤专家下拉纳入 `USR-*`，`TEAM-*` 打通跳转对话与一键生成多步 Playbook。
5. **D5 · Bucket E 全面精准清理**：退役无消费 `settingsLeaves` 轮询与孤儿 `mobile-page.tsx`，修正安全页 2 行过时状态与 2 处过时源码注释，移除 MCP `SSE`、扩展 `智能体` Tab 与专家 `hidden` 死节点，并将无词典英文开关收敛入集中门控。
6. **D6 · 单一 `FeatureGate` 真相表 + 6 条 `violation` 路由清零**：建立 `FeatureGate` 注册表统一治理 Bucket B（锚定 [ADR-0541](../../../adr/ADR-0541.md)/[ADR-0542](../../../adr/ADR-0542.md)/[ADR-0543](../../../adr/ADR-0543.md)）与 Bucket D，并将 [route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json) 6 条 `violation` 及 `CB1` 4 项绑定缺失一并排期清零。

## Alternatives considered

1. **只修 P0 断链、放弃 `repoWiki` 与监听源/CRUD 补齐**：未采纳。留存的半成品 CRUD（有建无改删）和全员 0 页 `repoWiki` 仍让用户陷入功能半残体感，且用户 `/grill-me` Q1/Q2 明确选择完整本机闭环。
2. **将企业微信与局域网手机审批放入 Bucket D 延后**：未采纳。两者核心运行底座（[webhook-source.ts](../../../../apps/sage-shell/src/main/domain/webhook-source.ts) 与 [mobile-approval-bridge.ts](../../../../apps/sage-shell/src/main/session/mobile-approval-bridge.ts)）已在仓内就绪，仅缺最后 10% 传输与 UI 接线，补齐投入产出比极高。
3. **继续保留 `settingsLeaves` 同步读盘轮询与 `mobile-page.tsx`**：未采纳。两者形成无效 I/O 与产品语义冲突，精准下线可简化运行时快照并消除维护误导。

## Consequences

- **正面**：实现 Sage.app 全部 19 页与 15 设置子页的 100% MECE 清单收敛（34 项无遗漏、与 `ADR-0585`–`0585` 无重叠）；消除了有后端无前端、有开关无生效、假 QR、无效轮询与遗留 `violation` 路由；Phase A 五张基础票据可无冲突预制。
- **约束**：Phase B-1/B-2 须在并行会话完成并协调 `DATA_FILES`（[ADR-0580](../../../adr/ADR-0580.md)）与 [route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json) 锁窗后按顺序推进；严禁触碰 `@deepseek-ai/dsh-*@0.2.2-rc.5` 只读 pin；所有新文件必须入 `MODULE_ROSTERS` 已登记目录且严格小于 800 行。
- **本次执行边界**：本轮仅创建方案、规格、票据、本 Note 与 [ADR-0590](../../../adr/ADR-0590.md) 及重建 ADR 索引，零代码与零出货契约 JSON 改动。
