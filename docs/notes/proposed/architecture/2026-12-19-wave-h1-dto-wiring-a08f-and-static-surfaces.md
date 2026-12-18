---
title: Wave H1：五大主进程 DTO 接线闭合、A08f 确定性核算卡、01b 门控挂载与静态治理表面对齐
doc_type: architecture
module: sage-shell
topic: wave-h1-dto-wiring-a08f-and-static-surfaces
status: accepted
created: 2026-12-19
updated: 2026-12-19
owner: self
source: human+ai
---

# Wave H1：五大主进程 DTO 接线闭合、`A08f` 确定性核算卡、`01b` 门控挂载与静态治理表面对齐

- 关联 ADR：[ADR-0690](../../../adr/ADR-0690.md)
- 日期：2026-12-19

## Problem

1. **后端真值到渲染层尚存 5 处断口**：
   - `A08f` 确定性核算算子尚无专属会话业务卡与完整十进制直出链路；
   - `mcp.ts` 硬编码 `verifiedAccountSummary: null`，`running_legacy_config`、`execute` 权限档、六大系统分类及撤销影响面未全链路打通；
   - `DiagnosticAction` 四项本地受控写缺少通用 `0600` 持久化草稿执行器，且远端写动作在未获 `revisionId` 前缺少 `pending_verification` 状态隔离；
   - `review-store.ts` 与 `review-directory.ts` 对 `occurrenceRef` 局部行号 patch 与 `newPackageRevisionId` 判别尚不严格，`A08e` 缺少明确的「律衡」合规锁定与一键安全替换入口；
   - `MarketInsightsCard` 与 `session-main-column.tsx` 对跨文档 `lineRange` 跳转仅传 `docId` 且未完整纳管打开中的预览文档。
2. **安全门控与治理静态表面未完全拉齐**：`01b` 启动目录归属门控模态框尚未挂载入 `DesktopPage` 且缺少 `non-empty-unbound-dir` / `keychain_unseal_failed` 分支；`page.tsx`（763 行）与 `settings-view.tsx`（758 行）贴近 `<800` 行上限；Sidebar「全部任务」缺少高亮态；扩展、知识六层标签/外部未知计数/无权依据提示、自动化三路分流文案与工作流详情双向跳转、以及企业 `79/80/81` 治理明细仍待收口。

## Decision

1. **D1（五大 DTO 接线与 `A08f` 确定性核算卡）**：
   - 新增 `DeterministicCalculatorCardDTO`、`parseDeterministicCalculatorCard`、`tool-results.ts` 投影及 Craft 2.7 `DeterministicCalculatorCard.tsx`，原样渲染十进制结果与 `INDETERMINATE_MISSING_INPUT` 琥珀色弃权提示。
   - 打通 `ConnectorInstanceDTO` 验证摘要、六分类、`running_legacy_config` 与撤销影响面。
   - 新增 `matters/business-action-drafts.json`（`DATA_FILES` / `DATA_FILE_WRITERS` 单家登记）与 `createDefaultLocalBusinessActionExecutor`，并新增 `'pending_verification'` 回执状态，遵守 No Silent Success。
   - 抽取共用 `domain/content-review-patch.ts`（零 `.replace()`），在 `review-store.ts` 铸造真实 `pkg-rev-*` 版本并校验基线版本，在 `review-directory.ts` 拒绝以 `RPT-*` 冒充修订号，补强 `UI-T18` 防误报与 `A08e`「律衡」门禁及 `UI-T17` 跨文档 `lineRange` 回调。
2. **D2（安全门控、`Zone 0` 与静态表面收敛）**：
   - 将全局快捷键提取至 `use-desktop-global-shortcuts.ts`，使 `page.tsx` 回落至 `<730` 行后再挂载 `StartupSecurityGateModal`（补齐 `non-empty-unbound-dir` 三选一与 `keychain_unseal_failed` 硬拒绝），为 11 页顶栏状态舱标记 `data-zone0-status="true"`，并高亮侧栏「全部任务」。
   - 统一扩展 `partial_success` 单步重试、知识六层「Sage 知识包（官方只读）」、外部未知 `'未知'`、无权计数文案、专家向导连接器水合与扁平分隔、自动化中文三路分流与 `initialWorkflowSlug` 双向跳抽屉，以及 `enterprise-governance-views.tsx` 成员/额度/离职交接清单与审计留痕；新增 CSS 集中收口在 `styles-wave-h1.ts`。
3. **D3（8 套 H1 Web Harness 剧本与门禁验证）**：在 `src/web-harness/` 新增 8 套可一键复现的 H1 离线剧本并在 Chrome E2E 与 `wave-h1-dto-and-surfaces.spec.ts` 全量实测。

## Alternatives considered

- **直接向 `page.tsx` / `session-assembly.ts` / `settings-view.tsx` 追加大段逻辑**：否决，会突破 `<800` 行红线触发 `paper-tiger-census` 门禁阻断。
- **在 `review-directory.ts` 继续复用 `reportId` 充当 `newPackageRevisionId`**：否决，违背「无真实版本回执不标绿」铁律。

## Consequences

- 正面：五大后端 DTO 缺口、`A08f`、`01b`/`03b`、11 页 `Zone 0` 与企业 `79–81` 全部闭合；热点文件保持 `<800` 行且 `desktop-bundle.js` 零膨胀。
- 边界：企业成员目录与离职交接本机列表在无云端企业目录时采用受控本机工作区/示例集合与本机审计留痕，不发起未授权远端变更。
