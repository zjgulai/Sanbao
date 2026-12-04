---
title: E2E-12 Repo Wiki 按需扫描阅读、知识/自动化/流程增删改、领域监听源管理与六周期提醒 UI
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-02
updated: 2026-12-02
---

# E2E-12 Repo Wiki 按需扫描阅读、知识/自动化/流程增删改、领域监听源管理与六周期提醒 UI

- 对应决策：[ADR-0605](../../../adr/ADR-0605.md)（承接 [ADR-0604](../../../adr/ADR-0604.md) 与 [ADR-0590](../../../adr/ADR-0590.md) `E2E-12`）
- 对应票据：[全页面断链闭环票据](../../../plans/2026-12-01-unwired-features-e2e-closure-tickets.md)、[统一交付路线图](../../../plans/2026-12-01-sage-unified-delivery-orchestration.md)

## Problem

1. **`repoWiki` 仍硬编码为空且缺按需生成通路**：[main/index.ts](../../../../apps/sage-shell/src/main/index.ts) 状态组装仍写死 `repoWiki: { projects: [] }`，前端 [observed-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx) 仅有只读状态徽标而无触发按钮与文档阅读面板，且须严格遵守「读路径禁止自动扫盘」。
2. **知识库、条目、自动化与协作流程 CRUD 缺少端到端界面**：底层存储已在 `E2E-02`/`03`/`06`/`09` 就位，但桌面端缺少知识库重命名/删除、资料正文编辑/删除、自动化编辑/删除（及已删定义的孤儿运行标注）以及协作流程更新/删除路由与页面控件。
3. **本机提醒周期与领域监听源仍停留在单周期与只读展示**：[schedule-panel.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/schedule-panel.tsx) 仅暴露 `after_seconds` 单一延后分钟表单；[domain-tickets-panel.tsx](../../../../apps/sage-shell/src/product/app/desktop/matter/domain-tickets-panel.tsx) 仅展示 `domain.sources`，缺少 `fs-watch` / `schedule` / `webhook` 三类监听源的新增、启停与移除操作，且须严守 `P1-T31` 禁止渲染层新增 `workspaceRoot` 请求参数。

## Decision

1. **按需受控 `repoWiki` 生成与阅读闭合（新增 `L2` 路由）**：
   - 新增 `POST /.sage/knowledge/wiki/generate`（归入 `local-system` 准入，[contracts.ts](../../../../apps/sage-shell/src/appservice/contracts.ts)、[route-skeleton.ts](../../../../apps/sage-shell/src/appservice/route-skeleton.ts)、[composition.ts](../../../../apps/sage-shell/src/appservice/composition.ts)、[local-system-admission.ts](../../../../apps/sage-shell/src/appservice/local-system-admission.ts)、[local-system-runners.ts](../../../../apps/sage-shell/src/main/local-system-runners.ts)、[app-service-options.ts](../../../../apps/sage-shell/src/main/app-service-options.ts)、[app-service.ts](../../../../apps/sage-shell/src/main/app-service.ts)）与 `L2` [route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json) 门禁配对检验（[sage-route-authority.mjs](../../../../scripts/gates/sage-route-authority.mjs)、[sage-route-authority.test.mjs](../../../../scripts/gates/sage-route-authority.test.mjs)）。
   - [main-collaboration-knowledge-wiring.ts](../../../../apps/sage-shell/src/main/main-collaboration-knowledge-wiring.ts) 接入 `repoWikiStore` 并导出 `readRepoWikiProjects()` 与 `createRepoWikiGenerate()`；[repo-wiki-store.ts](../../../../apps/sage-shell/src/main/knowledge/repo-wiki-store.ts) 改为从 [contracts.ts](../../../../apps/sage-shell/src/appservice/contracts.ts) 导入 `RepoWikiPageKind` 并将自身存储返回联合重命名为 `RepoWikiStoreGenerateOutcome`（消除 `sage-product-boundary` 重复导出类型违例）；[main/index.ts](../../../../apps/sage-shell/src/main/index.ts) 将 `repoWiki` 替换为主进程实时投影（仍严禁在 `read()` 扫盘）。
   - 扩展 [client-knowledge-parser.ts](../../../../apps/sage-shell/src/product/app/desktop/client/client-knowledge-parser.ts) 解析 `pages`/`cards` 并新增 `generateDesktopRepoWiki()`；新增 [repo-wiki-section.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/repo-wiki-section.tsx) 提供「生成 Wiki / 重新生成」及多页签文档与模块摘要卡阅读区，并在 `B3` 护栏下通过 `describeReasonFamily` + `data-reason` 展示失败归因。
2. **知识、自动化与协作流程 CRUD 全面接线**：
   - 新增 [knowledge-base-actions.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/knowledge-base-actions.tsx) 并在 [observed-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx) 卡片与 `KnowledgeBaseDetail` 工具栏接入 `base-rename` / `base-delete`（删除已打开详情页时直接 `closeBase()` + `onKnowledgeChanged?.()` 避免对已删 ID 再次拉取）；[knowledge-document-detail.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/knowledge-document-detail.tsx) 接入 `entry-update` / `entry-remove`。
   - 自动化路由与前端（[lifecycle-actions.ts](../../../../apps/sage-shell/src/product/app/desktop/lifecycle-actions.ts)、[automation-form.tsx](../../../../apps/sage-shell/src/product/app/desktop/automation/automation-form.tsx)、[automation-runs-panel.tsx](../../../../apps/sage-shell/src/product/app/desktop/automation/automation-runs-panel.tsx)）接入 `operation: 'delete'`、编辑预填与孤儿历史运行 `（定义已删除）` 徽标（`definitionDeleted: true`）。
   - 协作流程扩展 `action: 'update' | 'delete'`（[main-playbook-wiring.ts](../../../../apps/sage-shell/src/main/main-playbook-wiring.ts)、[playbook-actions.ts](../../../../apps/sage-shell/src/product/app/desktop/experts/playbook-actions.ts)、[orchestration-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx)、[page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx)）与 `playbookUpdate` / `playbookDelete` 会话核心前置检查。
3. **本机提醒六周期扩展**：
   - 扩展 `DesktopScheduleWriteRequest`（[lifecycle-actions.ts](../../../../apps/sage-shell/src/product/app/desktop/lifecycle-actions.ts)）并在 [schedule-panel.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/schedule-panel.tsx) 保持默认 `after_seconds` 不变的前提下新增「提醒周期」切换，完整支持 `after_seconds`、`at`、`every_seconds`、`daily`、`weekly`（周一至周日复选）与 `cron`（5 段格式校验、预览及本机 IANA 时区）。
4. **领域监听源 CRUD 与 `P1-T31` / 向后兼容护栏**：
   - 新增 [domain-source-mutations.ts](../../../../apps/sage-shell/src/main/domain/domain-source-mutations.ts) 接入 [main-domain-wiring.ts](../../../../apps/sage-shell/src/main/main-domain-wiring.ts)：`source-save` 仅接收 `workspaceId`（严禁渲染层传 `workspaceRoot`），在服务端查 `listWorkspaces()`（`foldWorkspaces()`）解析已纳管目录并委托既有唯一写者存盘后 `.reload()`。
   - 保留 `DomainTicketWriteRequest` 中 `decide` 动作的可选 `operation?: 'decide'` 字段并在 `domainDecide` 仅对 `source-save`/`source-toggle`/`source-remove` 分流，确保不带 `operation` 的存量调用方与单测继续工作。
   - 扩展 [domain-actions.ts](../../../../apps/sage-shell/src/product/app/desktop/matter/domain-actions.ts)、新建 [domain-sources-panel.tsx](../../../../apps/sage-shell/src/product/app/desktop/matter/domain-sources-panel.tsx) 并挂载于 [domain-tickets-panel.tsx](../../../../apps/sage-shell/src/product/app/desktop/matter/domain-tickets-panel.tsx)，严格遵守 `B3` 文案零原因码内联规范。

## Alternatives considered

- **允许渲染层向 `/.sage/domain` 提交 `workspaceRoot` 原始路径**：会扩大 `P1-T31` 路径信任面并触发路由权限门禁拦截；改为在 `source-save` 传 `workspaceId` 并由主进程 `foldWorkspaces()` 服务端解析后写盘。
- **在 `domainDecide` 强制所有调用方必填 `operation: 'decide'`**：会导致存量内部调用方误落入监听源写分支；抽取 `DomainSourceWriteRequest` 联合并保持 `operation?: 'decide'` 向后兼容。

## Consequences

- **`L2` 路由矩阵与文件行数红线**：[route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json) 升级为 `99` 路径 / `111` 记录（含 `46` `local-system`、`17` `read-only`、`48` `protected-effect`），并在 [appservice-composition.spec.ts](../../../../apps/sage-shell/test/appservice-composition.spec.ts) 与 [route-authority-matrix.spec.ts](../../../../apps/sage-shell/test/route-authority-matrix.spec.ts) 同步锁定新增 `ServiceProviders` 端口。热文件均保持上限内：[main/index.ts](../../../../apps/sage-shell/src/main/index.ts) `1,644 < 1,680` 行、[page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) `782 < 800` 行、[observed-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx) `749 < 800` 行、[orchestration-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx) `526 < 800` 行、[schedule-panel.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/schedule-panel.tsx) `246 < 800` 行、[domain-sources-panel.tsx](../../../../apps/sage-shell/src/product/app/desktop/matter/domain-sources-panel.tsx) `268 < 800` 行。
- **实测验证结果**：
  - `pnpm --dir apps/sage-shell run typecheck && pnpm --dir apps/sage-shell run build`：exit `0`；`desktop-bundle.js = 5,611,694` 字节（`bundle 2,078,264` + `avatars 697,545` + `fonts 2,756,836`）。
  - 全量 Vitest（含新增 [e2e12-crud-wiki-sources.spec.ts](../../../../apps/sage-shell/test/e2e12-crud-wiki-sources.spec.ts) `5/5` 与 [e2e12-ui.spec.tsx](../../../../apps/sage-shell/test/product-app/e2e12-ui.spec.tsx) `6/6` 及更新 [desktop-knowledge-sites.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-knowledge-sites.spec.tsx) `20/20`）：`429/429` 文件、`4,353 passed | 1 skipped`（`4,354` 用例，耗时 `56.09s`，`0` 失败）；另在 [plugin-install.spec.ts](../../../../apps/sage-shell/test/plugin-install.spec.ts) 修复既有时序竞态（先 `await entered` 等待 `materialize` 进入再调用 `release(profile)`）。
  - `node --test scripts/gates/sage-route-authority.test.mjs`：`71/71` 通过；`node --test scripts/gates/sage-product-boundary.test.mjs`：`7/7` 通过。
- **后续排期**：Wave 2E 功能闭环已收官，下一批推进 Wave 2F（`NA-08`–`10` 与 `E2E-14`），全部票据完成后按用户裁决执行头像与字体包体瘦身 Option C。
