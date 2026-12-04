---
title: Sage 桌面端「工作区」页面双视图重构与基座兼容规格（to-spec）
doc_type: architecture
module: sage-shell
topic: workspace-page-ux-redesign
status: stable
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# Sage 桌面端「工作区」页面双视图重构与基座兼容规格

- 日期：2026-11-30
- 状态：stable（架构与交互裁决已于 2026-11-30 签认，见 [ADR-0587](../adr/ADR-0587.md)；产品代码未改）。
- 决策：[ADR-0587](../adr/ADR-0587.md)，[决策记录](../notes/proposed/surface/2026-11-30-workspace-page-ux-redesign.md)。
- 方案面：[优化方案](../plans/2026-11-30-workspace-page-ux-redesign-plan.md)。
- 执行票据：[执行票据](../plans/2026-11-30-workspace-page-ux-redesign-tickets.md)。
- 承接与协同边界：
  - 本规格整合升级并细化 [桌面复用规格](2026-11-26-billing-accounts-desktop-reuse-spec.md)（[ADR-0542](../adr/ADR-0542.md)）中的 **`BR-11`（06 `/workspaces/:workspaceId` 8 帧、09 `/workspaces/new` 1 帧）与 `BR-12`（07 `/workspaces/:workspaceId/rules` 1 帧）**；audit `08` 成员共享按 `BR-01` 保持 `deferred` 隐藏。
  - 视觉与文案规范严格对齐 [ADR-0575](../adr/ADR-0575.md)（[设计尺度](../../apps/sage-shell/DESIGN.md)、[copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts)）；规则降级行为对齐 [ADR-0586](../adr/ADR-0586.md)（`NA-04`）；任务交互对齐 [ADR-0585](../adr/ADR-0585.md)。

---

## 1. 受众、术语与权威界线

1. **受众**：跨境电商卖家与经营负责人（需要清晰的本机目录清单、无歧义的目录接入预览、可独立编辑长文与历史版本的规则区，以及直接关联的任务与文件入口）。
2. **数据真相唯一家（P-07）**：
   - 目录列表、路径、创建/更新时间与会话计数唯一源自 `state.workspaces`（Main [workspace-list.ts](../../apps/sage-shell/src/main/workspace/workspace-list.ts) 折叠 `workspace/follow` + [workspace-mutations.ts](../../apps/sage-shell/src/main/workspace/workspace-mutations.ts) 合并 `workspace-meta.v1`）。
   - 规则全文与版本唯一源自 `/.sage/workspace-rules`（[workspace-rules-store.ts](../../apps/sage-shell/src/main/workspace/workspace-rules-store.ts)）。
   - 文件候选唯一源自 `workspaceFiles/list` 只读通道（[workspace-files.ts](../../apps/sage-shell/src/main/workspace/workspace-files.ts)），不得从渲染层直读磁盘。

---

## 2. 可验收成功标准（W1–W10）

| 编号 | 可量化标准 | 验证方式 |
| --- | --- | --- |
| **W1** | **总览页职责纯化**：工作区总览态 DOM 中不含常驻 `图标、颜色与描述` 表单、不含全局归档与批量管理区、不含全局 `EditDraftsSection`、不渲染底部 `Composer` | 组件单测断言 `.workspace-page[data-view="overview"]` 下相关选择器数量为 0 |
| **W2** | **双视图与侧栏直达**：点击总览工作区卡片「进入工作区」或点击侧栏具体工作区，直接切入单工作区工作台（含「任务」「规则」「文件与草稿」三 Tab），且不出现团队成员共享/权限假入口 | 集成单测覆盖卡片进入与 `Sidebar` 点击具体工作区直达对应 `workspaceId` |
| **W3** | **先选目录预览 → 确认再登记（`BR-11` 09 帧）**：在「接入工作区」弹层点击选文件夹仅调只读 `POST /.sage/workspace/pick`；取消或关闭弹层期间 `workspace/create` 调用次数为 `0`；仅点击 `确认接入` 才调 `POST /.sage/workspace/adopt` 消费 `candidateToken` 完成登记与外观保存；传伪造或过期 `candidateToken` 必被 Main 具名拒绝；无参与 `mode: 'unassigned'` 调用 100% 保持兼容 | Main 协议单测 + 前端弹层单测 |
| **W4** | **零嵌套交互与三段式排版**：工作区卡片容器为非交互语义容器（零 `<li role="button">` 嵌套子按钮）；卡片明确分区为「左侧标识 + 中部信息 + 右侧主次动作与 `⋯` 菜单」；`编辑`/`移除` 等次级操作点击绝不触发误选或重置状态 | DOM 与键盘可访问性单测验证无 nested interactive 与冒泡副作用 |
| **W5** | **零新 Token 与单层阴影对齐**：零新增 [theme-tokens.ts](../../apps/sage-shell/src/product/theme-tokens.ts) token；工作区总览卡片、规则列表、文件行零 `box-shadow`（仅弹窗/浮层允许 `var(--sage-shadow)`）；外观选择器展示真实 `<Icon>`（来自 [workspace-appearance.ts](../../apps/sage-shell/src/product/app/desktop/workspace/workspace-appearance.ts)）与语义色点；全 6 套风格亮暗模式通过设计尺度校验 | [theme-tokens.spec.ts](../../apps/sage-shell/test/theme-tokens.spec.ts) + [desktop-design-scale.spec.ts](../../apps/sage-shell/test/product-app/desktop-design-scale.spec.ts) + 截图 |
| **W6** | **安全移出登记**：卡片 `⋯ → 移除工作区` 弹出 `ui/dialog.tsx` 二次确认对话框，明文告知「只取消登记，本机文件夹和磁盘文件保留」；取消零请求；确认调 `delete` 后保留磁盘原目录（[ADR-0453](../adr/ADR-0453.md)） | 单测验证取消零调用、确认措辞与 `delete` 语义 |
| **W7** | **独立规则 Tab（`BR-12` 07 帧）**：单工作区「规则」Tab 采用清单 + 编辑与版本历史双栏布局；完整保留 `16,384` 字正文（绝不按原型 200 字截断）、`50` 份 append-only 历史与非破坏追加回滚（生成新版本而不覆写旧版本）；明确显示任务自动注入与 `NA-04` 降级说明；`unavailable` 诚实报错 | 重构后 `desktop-workspace-rules.spec.tsx` 全绿（新增长正文与回滚不覆盖断言） |
| **W8** | **首启探针与单工作区任务承接**：单工作区「任务」Tab（及 `adopt` 确认后自动落地该工作区「任务」Tab）保留 `.matter-roster` 与 `button[aria-label="新建事项"]`（支持本区任务过滤与「在此工作区新任务」）；全局归档批量管理移出工作区页并承接至 `BR-10` | 同步更新并验证 [desktop-first-run-probe.mjs](../../apps/sage-shell/test/support/desktop-first-run-probe.mjs) 契约及单测 |
| **W9** | **文件与草稿整合**：单工作区「文件与草稿」Tab 经既有 `workspaceFiles/list` 只读列举本目录文件，并在右侧/下方收敛呈现归属当前活动事项的 `EditDraftsSection`（含源变更警示、diff 与受控写回确认） | 组件与桥接只读列举单测 |
| **W10** | **行数、名册与包体红线**：[styles.ts](../../apps/sage-shell/src/product/app/desktop/styles.ts) `< 800`、[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx) `< 800`、[workspace-and-matter-pages.tsx](../../apps/sage-shell/src/product/app/desktop/workspace/workspace-and-matter-pages.tsx) `< 300`；新建组件/样式只入 `desktop/workspace/`（`MODULE_ROSTERS` [ADR-0560](../adr/ADR-0560.md)）；渲染包体严守 `5,430,000` 字节上限 | `sage-architecture-rules` + `paper-tiger-census.spec.ts` + `build-renderer.mjs` |

---

## 3. 视图状态机与导航合约

```ts
export type WorkspaceDetailTab = 'tasks' | 'rules' | 'files'

export type WorkspacePageView =
  | { readonly kind: 'overview' }
  | { readonly kind: 'detail'; readonly workspaceId: string; readonly tab: WorkspaceDetailTab }

export type WorkspaceModalState =
  | { readonly kind: 'closed' }
  | { readonly kind: 'adopt' }
  | { readonly kind: 'edit'; readonly workspaceId: string }
  | { readonly kind: 'remove'; readonly workspaceId: string; readonly title: string }
```

1. **入口规则**：
   - 从侧栏一级「工作区」标题进入 → `overview`（若之前正在浏览某个已失效/被删除的工作区，自动回落 `overview` 并提示已移出）。
   - 从侧栏具体工作区项点击（[desktop-sidebar-shell.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx) -> `onOpenWorkspace(workspaceId)`）或首页工作区胶囊点击（`initialPrefillWorkspaceId`）→ 直接进入 `detail(workspaceId, 'tasks')`。
   - 从「接入工作区」弹层确认接入成功 → 自动切至 `detail(adoptedWorkspaceId, 'tasks')`（既自然延续配置上下文，也保证首次运行流程落点即可使用 `.matter-roster` 与 `新建事项`）。
2. **页面内路由状态清理**：当底层 `state.workspaces` 更新且目标 `workspaceId` 已不存在时，自动退回 `overview` 并清掉对应弹层。
3. **移除工作区页底部 `Composer`**：[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx#L470) 改为 `const composerSurface = taskSurface`（工作区详情顶栏保留「在此工作区新任务」主按钮，直接复用 `onNewInWorkspace(workspaceId, title)` 切换到会话页）。

---

## 4. 组件布局与视觉配方（`desktop/workspace/styles-workspace.ts`）

### 4.1 总览页（`WorkspaceOverview` + `WorkspaceCard`）

- **页头**：左 `<h1>工作区</h1>` + 简短说明副标题（来自 `DESKTOP_COPY.workspace`）；右**单一主按钮** `<button className="primary-button">`「接入工作区」（配 `1.5px` `<Icon name="plus" />`）。
- **工具行**：仅当已接入工作区数量 `>= 2` 时显示轻量名称过滤框；`workspaces.state === 'unavailable'` 使用 [StatePanel](../../apps/sage-shell/src/product/app/desktop/ui/state-panel.tsx) 带重试按钮；空列表使用 [StatePanel](../../apps/sage-shell/src/product/app/desktop/ui/state-panel.tsx)（`tone="empty"` + `接入工作区` CTA）。
- **网格配方**：`.ws-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; }`（在 `800px` 窄窗下自动退为单列，零横向滚动溢出）。
- **三段式卡片解剖（`<article className="ws-card">`）**：
  1. **顶段（身份区）**：左侧 `36×36px`（9×4px）图标徽章（消费 `workspaceGlyph(entry.icon)` + `workspaceTone(entry.color)` 的 `color-mix(in srgb, var(--sage-<tone>) 12%, var(--sage-raised))` 轻底），右侧 `<strong>` 标题 + 单行溢出省略的磁盘路径副标（鼠标悬停 `title={entry.path}`，绝不暴露硬编码绝对前缀破坏布局）。
  2. **中段（简介与计数区）**：最多 2 行截断的工作区描述（缺省显示轻量 `暂无描述` 淡文字）；底部一行统计胶囊（`任务 N 个` · 按规则读取情况显示或引导）。
  3. **底段（操作栏）**：右对齐稳定操作区——唯一轻量按钮「进入工作区」+ 独立 `⋯` 菜单钮（展开浮层菜单：`编辑名称与外观`、`管理规则`、`上移`/`下移` 排序、`移出工作区` 危险项）；所有内部按钮均为独立 `<button>`，外层 `<article>` 不设 `role="button"` 与 `onClick`。
- **阴影规则**：`.ws-card` 使用 `background: var(--sage-surface); border: 1px solid var(--sage-border); border-radius: var(--sage-radius); box-shadow: none;`；仅在 `:hover` 时描边微亮为 `var(--sage-border-strong)`。

### 4.2 接入工作区弹层 & 编辑外观弹窗

1. **外观选择器通用组件**：复用 `workspace-appearance.ts` 中 `WORKSPACE_ICON`（`方格`→`grid`、`闪电`→`bolt`、`星标`→`star`）与 `WORKSPACE_TONE`（`绿`→`success`、`蓝`→`brand`、`橙`→`warning`）：
   - 图标按钮渲染 `<Icon name={glyph} size={16} /> + 标签`；
   - 颜色按钮渲染 `10×10px` 实心圆点（`background: var(--sage-<tone>)`）+ 标签；选中态 `aria-pressed="true"` + `--sage-brand` 边框；
   - 描述框 `<input>` / `<textarea>` 全宽（`width: 100%; max-width: none`），明确标注字数上限 `500`。
2. **`WorkspaceAdoptDialog`（`ui/dialog.tsx`）**：
   - 步骤明确且单屏完成：顶区「目标文件夹」卡片（未选时展示说明 + `选择本机文件夹` 按钮；已选时展示目录名、校验状态「已验证本机目录，不含应用数据根」、完整路径摘要与 `更换目录` 按钮）；
   - 若 `alreadyAdopted === true`：明确提示「该目录已接入工作区「X」，确认将直接保存外观更新并进入」；
   - 若为新目录：允许填选显示名称（默认取目录名）、图标、颜色与描述；
   - 底部动作：`取消`（直接关闭弹层，零写请求）+ `确认接入`（未选文件夹前 `disabled`；点确认才提交 `adopt` + 可选 `rename` + `meta`）。
3. **`WorkspaceEditDialog`（`ui/dialog.tsx`）**：点击卡片/详情「编辑名称与外观」弹出，同屏修改工作区名称、图标、颜色、描述后一次性提交 `rename`（若变更）+ `meta`（若变更）。
4. **`WorkspaceRemoveDialog`（`ui/dialog.tsx`）**：明确文案「将「`title`」从 Sage 工作区列表移出？磁盘文件夹及其中文件完整保留，未被关联的任务仍可重新关联」，主次按钮分别为 `取消` 与 `.danger-button` `确认移出`。

### 4.3 单工作区详情工作台（`WorkspaceDetailView`）

- **顶部导航头**：`← 返回工作区` 返回钮 + 图标徽章 + 工作区名称 + 路径徽标（带 `复制路径` 与已复制反馈）+ 右侧主按钮 `在此工作区新建任务`（触发 `onNewInWorkspace`）+ `⋯` 菜单（`编辑名称与外观`、`移出工作区`）。
- **三 Tab 切换栏（`role="tablist"`）**：
  1. **任务 Tab（`workspace-tasks-tab.tsx`）**：
     - 保留 `.matter-roster` 容器与 `button[aria-label="新建事项"]`（支持本区创建、选择当前事项、状态分区跳转）；
     - 默认按当前 `workspaceId`（或默认绑定）筛选显示归属本工作区的任务；若当前无归属任务但存在未关联任务，提供轻量提示跳转或单行快速绑定入口；
     - **移除**原全局归档批量管理面板（平滑交接给 `BR-10` 任务全集页），保持本页轻盈。
  2. **规则 Tab（`workspace-rules-section.tsx` + `workspace-rule-editor.tsx`，承接 `BR-12`）**：
     - 左栏 `280px`（窄窗 `< 840px` 自动退为上下堆叠）规则列表：规则标题、版本号 `vN`、相对更新时间、`＋ 新建规则`；
     - 右栏独立工作区规则编辑器与版本时间线：规则标题（`MAX_RULE_TITLE = 80`）、正文 `<textarea>`（完整允许至 `MAX_RULE_BODY = 16,384` 字符并显示实时字数 `len / 16384`）、`保存新版本`、`删除规则`（带确认）；下方折叠/展开 `版本历史（最多保留最近 50 版）` 列表，每版可展开全文对比并点 `回滚到此版本`（调用 `rule-rollback` 追加新版本 `vN+1`，绝不覆盖历史）；
     - 顶部展示一句话规则机制说明：「保存后的规则会在本工作区每次任务发送时自动附带给助手；若单次内容过长，将按优先级保留工作区规则（[ADR-0586](../adr/ADR-0586.md) `NA-04`）。」
  3. **文件与草稿 Tab（`workspace-files-tab.tsx`）**：
     - 上区：基于既有 `workspaceFiles/list` 只读通道列出工作区顶层及子目录文件（目录点击下钻 / 面包屑回退根、只读标注、不可读报错与重试，绝不提供删除/覆盖文件按钮）；
     - 下区：收敛接入 `EditDraftsSection`（当且仅当当前选中事项与本工作区关联或存在草稿时高亮展示修改稿列表、diff 查看与受控写回卡片，其余情况折叠为空提示）。

---

## 5. 后端最小只读选目录 Seam（`WSX-06`，L2 串行）

为满足 `BR-11`「先选目录预览 → 用户确认后再写入 Host 注册表」并守住「前端永不直传任意本地路径给 Host」的安全红线：

1. **新增只读/选型端点 `POST /.sage/workspace/pick`**（仅弹出系统选择器并校验路径合法性，**不写入 `workspace/create`、`preferences` 或任何文件**）：
   - 返回契约（[contracts.ts](../../apps/sage-shell/src/appservice/contracts.ts)）：
     - `{ state: 'cancelled' }`
     - `{ state: 'refused', code: string }`（含 `workspace-overlaps-sage-root`、`workspace-directory-invalid`、`workspace-directory-unavailable`、`workspace-follow-unavailable` 等既有错误码）
     - `{ state: 'picked', candidateToken: string, suggestedTitle: string, displayPath: string, alreadyAdopted: boolean, existingWorkspace?: { workspaceId: string, title: string, icon?: string, color?: string, description?: string } }`
2. **Main 内存候选令牌账本（`main/workspace/workspace-adoption.ts`）**：
   - `pick()` 成功校验 `authorize()` → `pickDirectory()` → `realpath()` → `stat/access` → `overlapsDataRoot()` → 读取 `readWorkspaces()` 查重后，生成 `candidateToken = randomUUID()` 存入进程内 `Map`（`TTL = 5 分钟`，容量上限 `32`），绑定 `{ canonical, authorityBinding, issuedAt }`。
   - **前端不提交 `path`**，仅将 `candidateToken` 提交给 `POST /.sage/workspace/adopt`。
3. **扩展 `POST /.sage/workspace/adopt`（保持完全向后兼容）**：
   - 当请求体带 `{ candidateToken }` 时：校验并**一次性消费**该 token（过期/未知返回 `workspace-pick-expired`；授权切换返回 `workspace-authority-stale`），重验 `overlapsDataRoot` 与存在性后，再执行 `workspace/create`（若已接入则幂等返回该工作区）；若同时传了可选初始元数据/自定义标题，可在同一路由内部或前端按顺序调用 `mutate` 收口。
   - 当请求体为空 `{}` 或 `{ mode: 'unassigned' }` 时：**100% 沿用既有直接挑选/创建未关联工作区路径**。
4. **L2 权威矩阵同步登记**：新增路由须在 `appservice/route-authority-matrix.json`、`main/authority/action-authority-table.ts`、`appservice/route-skeleton.ts` 与 `appservice/local-system-admission.ts` 串行登记（动作性质为只读本地目录挑选预览，`persistence: "none"`）。

---

## 6. 文案单一事实源与无障碍契约

- **单一词源（P-07 / [ADR-0575](../adr/ADR-0575.md)）**：全部工作区页面文案（标题、副标题、按钮、空态、接入弹层提示、移除确认磁盘保留声明、规则版本上限提示、文件只读提示）统一收入 [copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts) 的 `DESKTOP_COPY.workspace` 命名空间，组件禁止散落长提示字符串。
- **可访问性与键盘导航**：
  - 弹层打开时自动聚焦首个交互元素，支持 `Esc` 关闭且焦点精确归还触发按钮；
  - Tab 栏实现 `role="tablist"` / `role="tab"` / `aria-selected` / `role="tabpanel"`；
  - 所有输入控件与按钮具备唯一、语义稳定的 `aria-label` 与 `:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--sage-focus); }`。

---

## 7. 架构红线、并行锁点与验收矩阵

| 约束维度 | 必须遵守的硬线 |
| --- | --- |
| **L1（Host 桥）** | 零修改 `src/protocol.ts`、`src/host/bridge-endpoints.ts` 与 `vendor/dsh-desktop.pin` |
| **L2（路由权限矩阵）** | 仅 `WSX-06` 串行修改，须避让 `CUX-13`–`16` 与 `NA` 并行窗口 |
| **L3（行数与名册 [ADR-0560](../adr/ADR-0560.md)）** | `styles.ts < 800`（现 793）；`page.tsx < 800`（现 795）；`workspace-and-matter-pages.tsx < 300`（现 713）；新文件仅入 `desktop/workspace/` 或 `main/workspace/` |
| **L4（包体预算）** | 渲染包体上限 `5,430,000` 字节（今测 `5,418,406`），删去常驻表单与全局归档冗余后先实测体积，不预先扩预算 |
| **L5（并行避让）** | Phase A 零触碰 `page.tsx`、`desktop-sidebar-shell.tsx`、`main/`、`appservice/`，完全独立于 `BR-54–78` 与 `AW-06b` |
| **视觉与探针验收** | 隔离实例实测 `BR-11`/`BR-12` 10 帧 × 6 风格 × 亮暗 × `800/1024/1440px`（`scrollWidth === innerWidth`）+ `desktop-first-run-probe.mjs` 链路 + `pnpm run gate:full` |
