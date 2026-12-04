---
title: Sage 桌面端「工作区」页面双视图重构执行票据（WSX-01–WSX-09）
doc_type: workflow
module: sage-shell
topic: workspace-page-ux-redesign-tickets
status: stable
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# Sage 桌面端「工作区」页面双视图重构执行票据

- 日期：2026-11-30
- 状态：stable（架构与交互裁决已由 [ADR-0587](../adr/ADR-0587.md) 签认；当前按「先不动手」原则保持未开工状态）。
- 决策：[ADR-0587](../adr/ADR-0587.md)，[决策记录](../notes/proposed/surface/2026-11-30-workspace-page-ux-redesign.md)。
- 方案面：[优化方案](2026-11-30-workspace-page-ux-redesign-plan.md)。
- 规范面：[规格文档](../specs/2026-11-30-workspace-page-ux-redesign-spec.md)（下文简称「规格 §x」）。
- 路径缩写：`W/` = `apps/sage-shell/src/product/app/desktop/workspace/`；`P/` = `apps/sage-shell/src/product/app/desktop/`；`M/` = `apps/sage-shell/src/main/`；`AS/` = `apps/sage-shell/src/appservice/`；`T/` = `apps/sage-shell/test/`。

---

## 0. 执行总纲、承接映射与并行锁点

### 0.1 与既有票据的承接关系

| 原票据（[桌面复用票据](2026-11-26-billing-accounts-desktop-reuse-tickets.md)） | 本执行包承接方式 | 对应票据 |
| --- | --- | --- |
| `BR-11` · 本机工作区详情与创建（audit 06 8 帧 + 09 1 帧） | 整合升版为双视图总览/详情工作台 + 先选目录预览后确认弹层 + 侧栏直达 + 首启探针适配 | `WSX-01`–`WSX-03`、`WSX-05`–`WSX-09` |
| `BR-12` · 工作区规则编辑与版本（audit 07 1 帧） | 整合升版为单工作区独立「规则」双栏工作台（保留 16,384 字长文与 50 版 append-only 回滚） | `WSX-04`、`WSX-07`、`WSX-09` |
| audit 08 `/workspaces/:workspaceId/members` | 按 `BR-01` 维持 `deferred` 隐藏，不暴露团队权限开关 | `WSX-03`（验收确认隐藏） |

### 0.2 依赖图（DAG）

```text
Phase A（立即可做 · 零并行冲突，不动 page.tsx / sidebar / main / appservice）：
  WSX-01 (styles-workspace.ts + copy-catalog workspace 词域)
     ├──> WSX-02 (总览矩阵 WorkspaceOverview + 三段式 WorkspaceCard + 编辑/移除弹窗)
     ├──> WSX-03 (单工作区详情壳 WorkspaceDetailView + 任务 Tab + 文件与草稿 Tab)
     └──> WSX-04 (独立规则 Tab 工作台 WorkspaceRulesSection v2 + 16384字/50版回滚)

                     ┌── 等待 BR-03 数据根守卫解锁 ──┐
Phase B（Seam、主壳切换与 10 帧总验）：
  (WSX-01 + L2窗口) ──> WSX-06 (Main 只读 /.sage/workspace/pick + candidateToken 确认链)
  (WSX-02 + WSX-06) ──> WSX-05 (统一 WorkspaceAdoptDialog 先选后确认弹层)
  (WSX-02..05 + BR-03) ──> WSX-07 (workspace-and-matter-pages 切换 + page.tsx 去 Composer + 侧栏直达)
  WSX-07 ──> WSX-08 (单测重构与 desktop-first-run-probe 探针演进校验)
  (WSX-07 + WSX-08) ──> WSX-09 (包体预算核验 + 10帧×6风格×亮暗×800/1024/1440px 终验)
```

### 0.3 通用验收口径

1. 每张实施票开工前须复查最新行号，并随同次提交附实施 Note 与 ADR（[ADR-0015](../adr/ADR-0015.md)）。
2. 每张票均须提供先 Red 后 Green 实测输出、定向 `cd apps/sage-shell && node scripts/test.mjs run <spec>` 全绿、`typecheck` + `build` 退出码 `0` 与 `pnpm run gate` 退出码 `0`。
3. 严禁更改 `vendor/dsh-desktop.pin`、`theme-tokens.ts` token 键与 Host `workspace/*` 桥协议（L1）。

---

## 1. Phase A · 独立预制波（立即可做，零并行冲突）

### WSX-01 · 独立样式表 `styles-workspace.ts` 与单一词源 `DESKTOP_COPY.workspace`（`done`）

- **状态**：`done`（2026-12-01 Wave 2B 第五批落地：新建 `workspace/styles-workspace.ts` 并在 `copy-catalog.ts` 新增 `DESKTOP_COPY.workspace`，同步纳入 `theme-tokens.spec.ts` 与 `desktop-design-scale.spec.ts`；遵守热文件锁，`styles.ts` 保持未改至 Phase B `WSX-07` 接入）。
- **依赖**：无。
- **对应**：规格 §4、§6；[ADR-0575](../adr/ADR-0575.md) 与 [ADR-0560](../adr/ADR-0560.md)。
- **允许文件**：`W/styles-workspace.ts`（新）、`P/styles.ts`（Phase B 接入，净增 `<= 0` 行）、`P/ui/copy-catalog.ts`、`T/theme-tokens.spec.ts`、`T/product-app/desktop-design-scale.spec.ts`、`T/product-app/styles-workspace.spec.ts`（新）。
- **实施方案**：
  1. 在 `W/styles-workspace.ts` 定义总览网格 `.ws-grid`、三段卡片 `.ws-card`（零阴影）、单工作区详情壳 `.ws-detail`、Tab 栏 `.ws-tabs`、规则双栏 `.ws-rules-workbench`、文件浏览 `.ws-files-panel`、外观选择器 `.ws-appearance-picker` 与 800px 窄窗单列响应。
  2. 在 `copy-catalog.ts` 集中定义 `DESKTOP_COPY.workspace` 文案表（标题、说明、弹层提示、移除保留磁盘提示、规则注入声明、只读文件提示）。
  3. 将 `styles-workspace.ts` 纳入 `theme-tokens.spec.ts` 与 `desktop-design-scale.spec.ts` 的样式扫描白名单。
- **Red → Green**：插字面 hex 或非 4px 间距必红；清零后全绿且 `styles.ts < 800` 行。
- **锁点**：Phase A 零触碰 `styles.ts`（Phase B 合并接入）。

### WSX-02 · 工作区总览矩阵、三段式卡片与编辑/移出弹窗预制（`done`）

- **状态**：`done`（2026-12-01 Wave 2B 第六批落地：新建 `workspace-appearance-picker.tsx`、`workspace-card.tsx`、`workspace-edit-dialog.tsx`、`workspace-overview.tsx` 与 `desktop-workspace-overview.spec.tsx`，4/4 用例通过）。
- **依赖**：WSX-01。
- **对应**：规格 §2（W4–W6）、§4.1–§4.2。
- **允许文件**：`W/workspace-overview.tsx`（新）、`W/workspace-card.tsx`（新）、`W/workspace-edit-dialog.tsx`（新）、`W/workspace-appearance-picker.tsx`（新）、`T/product-app/desktop-workspace-overview.spec.tsx`（新）。
- **实施方案**：
  1. 新建 `WorkspaceCard`（非 `<li role="button">`：外层静态 `<article className="ws-card">`）：左侧真实 `<Icon>` + `--sage-<tone>` 轻底徽章；中部标题 + 截断单行描述（`title={entry.path}`）+ 计数胶囊；底部独立 `进入工作区` 按钮 + `⋯` 菜单钮（编辑名称与外观 / 管理规则 / 上移 / 下移 / 移除工作区）。
  2. 新建 `WorkspaceAppearancePicker`（消费 [workspace-appearance.ts](../../apps/sage-shell/src/product/app/desktop/workspace/workspace-appearance.ts) 绘制真实图标 + 语义色点 + 100% 宽度描述输入框）。
  3. 新建 `WorkspaceEditDialog`（复用 `ui/dialog.tsx`，一次提交可同时调用 `rename` 与 `meta`，无变更不发空请求）及基于 `ui/dialog.tsx` 的移除确认弹窗（明示「仅取消登记，磁盘文件夹和文件保留」）。
- **Red → Green**：卡片无 nested interactive 违规、编辑支持混合修改 `rename + meta`、移除取消零调用、卡片零 `box-shadow` 全绿。
- **锁点**：无（暂未接进 `workspace-and-matter-pages.tsx`）。

### WSX-03 · 单工作区详情工作台壳与「任务 / 文件与草稿」Tab 预制（`done`）

- **状态**：`done`（2026-12-01 Wave 2B 第六批落地：新建 `workspace-detail-view.tsx`、`workspace-tasks-tab.tsx`、`workspace-files-tab.tsx` 与 `desktop-workspace-detail.spec.tsx`，直接复用 `composer/files.ts` 的 `listDesktopFileCandidates`，3/3 用例通过）。
- **依赖**：WSX-01。
- **对应**：规格 §2（W2, W8, W9）、§4.3。
- **允许文件**：`W/workspace-detail-view.tsx`（新）、`W/workspace-tasks-tab.tsx`（新）、`W/workspace-files-tab.tsx`（新）、`T/product-app/desktop-workspace-detail.spec.tsx`（新）。
- **实施方案**：
  1. 新建 `WorkspaceDetailView`：顶部 `← 返回工作区`、徽章、标题、路径复制钮、主按钮 `在此工作区新建任务`、`⋯`（编辑/移除）、三 Tab 切换（`tasks` / `rules` / `files`，严禁渲染任何成员共享 Tab）。
  2. 新建 `WorkspaceTasksTab`：保留 `.matter-roster` 与 `button[aria-label="新建事项"]`（兼容首启探针）；过滤展示属于当前 `workspaceId` 的活跃任务（并提供快速绑定未关联任务入口与进入会话动作）；不包含全局归档批量管理。
  3. 新建 `WorkspaceFilesTab`：上区调用只读 `listDesktopFileCandidates`（经 `/.sage/workspace/files/candidates` → `workspaceFiles/list`）遍历本工作区目录与文件（面包屑返回根目录、禁止 `..` 越界与写操作）；下区渲染归属当前选中事项的 `EditDraftsSection`（复用既有 [edit-drafts-view.tsx](../../apps/sage-shell/src/product/app/desktop/composer/edit-drafts-view.tsx)）。
- **Red → Green**：三 Tab 切换、任务按 `workspaceId` 过滤与 `.matter-roster` 存在性、目录只读下钻与 `EditDraftsSection` 挂载全绿；无成员共享入口。
- **锁点**：无。

### WSX-04 · 独立「规则」Tab 双栏工作台升级（`BR-12` · `done`）

- **状态**：`done`（2026-12-01 Wave 2B 第六批落地：新建 `workspace-rule-editor.tsx` 并升级 `workspace-rules-section.tsx`，扩展 `desktop-workspace-rules.spec.tsx` 至 7/7 用例通过）。
- **依赖**：WSX-01。
- **对应**：规格 §2（W7）、§4.3（规则 Tab）。
- **允许文件**：`W/workspace-rules-section.tsx`、`W/workspace-rule-editor.tsx`（新）、`T/product-app/desktop-workspace-rules.spec.tsx`。
- **实施方案**：
  1. 将 `WorkspaceRulesSection` 升级为双栏（`< 840px` 自动上下折叠）独立工作台：左栏清单（规则名、版本号、相对更新时间、`＋ 新建规则`）；右栏独立编辑器与版本时间线。
  2. 严格保留 `MAX_RULE_BODY = 16,384` 长正文编辑（带实时字数 `len / 16384` 与长文显示不截断）及最多 `50` 份 append-only 历史版本展开与非破坏追加回滚；新增「自动注入与高保留优先级（`NA-04`）」说明条与删除前轻量确认。
  3. 保持并扩展 [desktop-workspace-rules.spec.tsx](../../apps/sage-shell/test/product-app/desktop-workspace-rules.spec.tsx)，新增 ≥600 字长正文不截断测试、50 版提示、自动附带说明与删除二次确认测试。
- **Red → Green**：200 字截断或回滚覆写旧版必红；升级后全部单测绿。
- **锁点**：无。

---

## 2. Phase B · Seam 接线、主壳切换与 10 帧验收波（待 `BR-03` 解锁）

> **停票门禁**：开工前须确认 `BR-03` 数据根守卫已解锁，并核对当时分支 `git status`。

### WSX-05 · 「接入工作区」先选预览后确认统一弹层（`done`）

- **状态**：`done`（2026-12-02 Wave 2D 第四批落地，[ADR-0597](../adr/ADR-0597.md)）。
- **依赖**：`WSX-02`、`WSX-06`。
- **对应**：规格 §2（W3）、§4.2；`BR-11`（09 `/workspaces/new` 帧）。
- **允许文件**：`W/workspace-adopt-dialog.tsx`（新）、`T/product-app/desktop-workspace-adopt-dialog.spec.tsx`（新）。
- **实施方案**：实现基于 `ui/dialog.tsx` 的统一弹层：调用 `/.sage/workspace/pick` 预览目录路径与重复检测提示 → 同屏编辑显示名、真实图标/色点与描述 → `确认接入` 时才调 `/.sage/workspace/adopt` + 可选 `mutate(rename/meta)`，取消/关闭零写入。
- **Red → Green**：取消选文件夹或关闭弹层 `adopt` 请求次数必须为 0；重名目录显式提示并支持更新外观；拒绝码不透传原始内部栈。

### WSX-06 · Main 只读选目录 Seam `/.sage/workspace/pick` 与 `candidateToken`（`done` · 2026-12-01）

- **状态**：`done`（2026-12-01 Wave 2C 第一批落地：在 `workspace-adoption.ts` 实现 `createWorkspaceAdoptionController` 只读选目录、查重与 5m TTL / 上限 32 / 一次性 `candidateToken` 核销重验，新增 `POST /.sage/workspace/pick` 本地准入 runner 与 `pickDesktopWorkspace()`，`POST /.sage/workspace/adopt` 扩展 `{ candidateToken }` 同时 100% 兼容 `{}` 与 `{ mode: 'unassigned' }`；L2 两表升至 96 路径 / 108 记录 / 44 local-system）。
- **依赖**：`WSX-01`（及 L2 串行窗口）。
- **对应**：规格 §5。
- **允许文件**：`M/workspace/workspace-adoption.ts`、`M/index.ts`（净增 `<= 2` 行）或 `M/main-domain-wiring.ts`、`AS/contracts.ts`、`AS/route-skeleton.ts`、`AS/route-authority-matrix.json`、`M/authority/action-authority-table.ts`、`AS/local-system-admission.ts`、`P/client/client.ts`、`T/workspace-adoption.spec.ts`。
- **实施方案**：
  1. 在 `workspace-adoption.ts` 拆分 `pickCandidate()`（只读挑选 + `realpath` + `stat/access` + `overlapsDataRoot` + 查重 + 写入 5 分钟 TTL 内存 `candidateToken` 映射）与 `commitCandidate(token)`（一次性核销 + 授权比对 + 重查重叠 + `workspace/create`）。
  2. 新增 `POST /.sage/workspace/pick` 并扩展 `POST /.sage/workspace/adopt` 接受 `{ candidateToken }`，同时**100% 兼容空参 `{}` 与 `{ mode: 'unassigned' }` 原路径**；在 L2 两表与 `local-system-admission.ts` 登记 `pick` 动作。
- **Red → Green**：传伪造/过期 `candidateToken`、symlink 重指入 `SAGE_ROOT`、`pick` 阶段调用 `workspace/create` 均必红；通过后全部正反用例绿。
- **锁点**：**L2**（严格串行）、**L3**（`main/index.ts < 1680`）。

### WSX-07 · 工作区主入口切换、移除页底 `Composer` 与侧栏直达接线（`done`）

- **状态**：`done`（2026-12-02 Wave 2D 第四批落地，[ADR-0597](../adr/ADR-0597.md)）。
- **依赖**：`WSX-02`、`WSX-03`、`WSX-04`、`WSX-05`、`BR-03`。
- **对应**：规格 §2（W1, W2, W8, W10）、§3。
- **允许文件**：`M/matter-section.tsx`（或 `P/matter/matter-section.tsx` 抽出原 `MatterSection`）、`W/workspace-and-matter-pages.tsx`（重构精简至 `< 300` 行，实测 `289` 行，保留向后兼容导出）、`P/styles.ts`（并入 `SAGE_DESKTOP_WORKSPACE_CSS` 并清理旧规则至 `773` 行）、`P/page.tsx`（`781` 行：移除工作区 `composerSurface` 并传递 `selectedWorkspaceId` 路由状态）、`P/desktop-sidebar-shell.tsx`（点击具体工作区回调传 `workspaceId`）。
- **实施方案**：
  1. `workspace-and-matter-pages.tsx` 切换为双视图协调器：管理 `overview` ↔ `detail(workspaceId, tab)` 与三弹层（`adopt` / `edit` / `remove`）；清除原常驻大表单、顶部无关会话失败条、`EditDraftsSection` 全页挂件与全局批处理。
  2. `page.tsx` 将工作区页从 `composerSurface` 剔除；详情页顶栏「在此工作区新建任务」触发已有 `onNewInWorkspace`。
  3. 接入 `desktop-sidebar-shell.tsx` 单击具体工作区直达对应 `detail(workspaceId, 'tasks')`；首页 `adopt` 确认后也直达该工作区「任务」Tab。
- **Red → Green**：总览页无外观表单/无 `Composer`/无全局草稿；侧栏点工作区 X 直接打开 X 的工作台；`page.tsx < 800`、`workspace-and-matter-pages.tsx < 300`。
- **锁点**：**L3**（`page.tsx` 现 781/800，只删或平替，禁止新增行数）。

### WSX-08 · 既有单测迁移与首启探针适配校验（`done`）

- **状态**：`done`（2026-12-02 Wave 2D 第四批落地，[ADR-0597](../adr/ADR-0597.md)）。
- **依赖**：`WSX-07`。
- **对应**：规格 §2（W8）、§6。
- **允许文件**：`T/product-app/desktop-workspace-form.spec.tsx`、`T/product-app/desktop-page.spec.tsx`、`T/product-app/desktop-session.spec.tsx`、`T/product-app/desktop-sidebar-tree.spec.tsx`、`T/product-app/desktop-knowledge-sites.spec.tsx`、`T/product-app/desktop-matter-admin.spec.tsx`、`T/product-app/desktop-stage4-loops.spec.tsx`、`T/product-app/plan-lifecycle.spec.tsx`、`T/support/desktop-first-run-probe.mjs`、`T/support/desktop-send-probe.mjs`。
- **实施方案**：
  1. 迁移 `desktop-workspace-form.spec.tsx`、`desktop-knowledge-sites.spec.tsx` 等中针对旧底栏常驻表单的旧选择器断言至新 `WorkspaceAdoptDialog`、`WorkspaceEditDialog` 与 `WorkspaceCard`（保留并强化所有磁盘文件安全、取消零写入、拒绝码不泄漏原文断言）。
  2. 更新 `desktop-page.spec.tsx` / `desktop-session.spec.tsx` / `desktop-sidebar-tree.spec.tsx`，并更新 `desktop-first-run-probe.mjs` 与 `desktop-send-probe.mjs` 验证 `pick` → `确认接入` 直达单工作区任务 Tab（`.matter-roster` + `新建事项`）及「进入当前事项会话」衔接。
- **Red → Green**：全工作区相关单测与实窗探针套件 100% 绿。

### WSX-09 · 包体预算核验与 `BR-11`/`BR-12` 10 帧全量视觉验收（`partial / visual-verified-awaiting-br03-unlock`）

- **状态**：`partial / visual-verified-awaiting-br03-unlock`（2026-12-02 经 [ADR-0598](../adr/ADR-0598.md) 完成 `desktop-bundle.js` 压至 `5,489,978 <= 5,495,000` 字节、通过 [capture-sui10-wsx09-visual.mjs](../../apps/sage-shell/scripts/capture-sui10-wsx09-visual.mjs) 在实窗 `1440×900` 实跑完成 `06` 8 帧 + `07` 1 帧 + `09` 1 帧共 **10 帧 × 亮暗 = 20 张 PNG** 与 `png-content-probe` 验证（零 `<li role="button">`、零 `成员共享`、零横向溢出，同步修净 `.sg-dialog` 弹窗内边距与 `.sg-field` 样式）及 `4` 项 `test:electron` 与 `pnpm run gate:full` 总验；遵 `BR-03` 约定仍保持 [2026-11-26-billing-accounts-desktop-surface-map.json](../specs/2026-11-26-billing-accounts-desktop-surface-map.json) 中对应 10 帧为 `pending`，待 `BR-03` 解锁后统一翻绿）。
- **依赖**：`WSX-07`、`WSX-08`。
- **对应**：规格 §2（W5, W10）、§7。
- **允许文件**：`docs/specs/2026-11-26-billing-accounts-desktop-surface-map.json`（仅在视觉截图验证与 `BR-03` 解锁后更新 audit `06` 8 帧、`07` 1 帧、`09` 1 帧状态）、`docs/notes/implemented/surface/`（实施留痕 Note）。
- **实施方案**：
  1. 实跑 `pnpm --dir apps/sage-shell build` 验证删掉旧常驻表单后的 `desktop-bundle.js` 体积保持在 `<= 5,495,000`（`ADR-0592` 现行预算）字节内（已达 `5,493,737`）。
  2. 在隔离 Electron 实例对 `06`（8 帧：标准 / 5 风格 / 800 / 1024）、`07`（1 帧规则工作台）、`09`（1 帧先选后确认弹层）共 **10 帧 × 亮暗双模式** 逐帧截图与 DOM 核验（`scrollWidth === innerWidth`、零重阴影嵌套、零 nested interactive、08 成员共享严格隐藏）。
  3. 跑通 `pnpm run gate:full` 退出码 `0`。
- **Red → Green**：全单测 + `gate:full` + 10 帧截图核验零阻塞通过。
