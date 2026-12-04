---
title: Sage 桌面端「工作区」页面全维度审计与优化方案
doc_type: plan
module: sage-shell
topic: workspace-page-ux-redesign
status: accepted
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# Sage 桌面端「工作区」页面全维度审计与优化方案

- 日期：2026-11-30
- 决策：[ADR-0587](../adr/ADR-0587.md)，[决策记录](../notes/proposed/surface/2026-11-30-workspace-page-ux-redesign.md)
- 规范面（to-spec）：[「工作区」页面优化规格](../specs/2026-11-30-workspace-page-ux-redesign-spec.md)
- 执行票据（to-ticket）：[「工作区」页面优化执行票据](2026-11-30-workspace-page-ux-redesign-tickets.md)
- 承接与协同基线：[ADR-0542](../adr/ADR-0542.md)（[桌面复用执行票据](2026-11-26-billing-accounts-desktop-reuse-tickets.md) `BR-11` / `BR-12` 共 10 帧，08 成员共享按 `BR-01` 暂缓）、[ADR-0575](../adr/ADR-0575.md)（桌面端静态壳九轮视觉语言与 `ui/copy-catalog.ts`）、[ADR-0585](../adr/ADR-0585.md)（Chat-UI/UX 会话动态面）、[ADR-0586](../adr/ADR-0586.md)（`NA-04` 规则降级序与 `NA-10` 全局约束）。
- 边界声明：本方案只产出设计文档与 ADR 登记，**不改动任何产品源码、测试或门禁脚本**。

---

## 1. 产品定位、受众与当前实码根因剖析

### 1.1 页面使命与用户心智

在 Sage 桌面产品壳中，「工作区」页承接**本机经营文件夹的接入、展示管理、工作区规则约定与单工作区工作台**：

1. **跨境电商 sellers / 运营负责人（主用户）**：来「工作区」只关心四件事——我接入了哪些本机目录（亚马逊北美/欧洲库、选品资料库等）、接入新目录或修改外观名字、为某个目录制定长期 AI 遵守的工作区规则、以及直接从该目录发起或查看关联任务与文件夹只读文件。
2. **内部排障与高级运营（次用户）**：需要在单工作区下核对规则长文版本历史与非破坏回滚，以及复核某文件夹下的 `EditDraftsSection` 修改草稿差异并执行受控写回。

### 1.2 现行实码四大根因剖析（源码证据）

| 问题域 | 现行源码实况与证据 | 对产品体验与审美的伤害 |
| --- | --- | --- |
| **1. 单页杂货铺：6 层重模块混堆** | [workspace-and-matter-pages.tsx](../../apps/sage-shell/src/product/app/desktop/workspace/workspace-and-matter-pages.tsx#L627-L711) 在同一长页自上而下硬塞：`顶栏 + 无关会话失败告警`（L635–647）→ `已接入工作区列表 + 行内规则`（L568–613）→ `常驻「图标、颜色与描述」大表单`（L654–700）→ `全局 MatterSection + 关联下拉 + 归档与批量管理`（L42–392）→ `全局 EditDraftsSection`（L707–710）；且 [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx#L470) 在工作区页底部永久挂载聊天输入舱（`composerSurface = taskSurface \|\| page === '工作区'`） | 接入配置极其繁重且心智混乱：用户只想管理本机文件夹，页面却铺满全局事项批处理、文件写回草稿、上一轮回合错误与聊天输入框 |
| **2. 接入双入口冲突与交互分裂** | 顶栏右上角 `接入工作区`（L633 `startAdopt`）与底部大表单 `选择文件夹`（L660 `pickCreateFolder`）同时调用 `adoptDesktopWorkspace`；选中目录即**立即静默写入 Host 注册表**（[workspace-adoption.ts](../../apps/sage-shell/src/main/workspace/workspace-adoption.ts#L129)），而图标/颜色/描述却须点下方第二个 `保存工作区信息`（L694）才能保存；未选目录时底部面板仍亮起可点击的「方格/闪电/星标」「绿/蓝/橙」，构成假交互且违背 `BR-11`「先选目录预览 → 确认再登记」口径 | 用户分不清两个入口区别；取消外观编辑但目录已被接入；图标颜色先点后选文件夹容易丢失心智预期 |
| **3. 组件排列散乱、嵌套交互与四层套娃** | [styles.ts](../../apps/sage-shell/src/product/app/desktop/styles.ts#L131-L137) 对 `.workspace-entry` 使用 `display: flex; justify-content: space-between; flex-wrap: wrap` 直接裸排 8 个无容器分组的子元素；L569–612 `<li role="button">` 内嵌套多个 `<button>` 与 `WorkspaceRulesSection` 的 `<input>`/`<textarea>`，且「重命名」「移除工作区」未调用 `stopPropagation()`；`.workspace-entry`、`.workspace-create`、`.matter-section`、`.edit-drafts-section`、`.new-matter` 全叠加 `border + box-shadow`，展开规则形成 4 层套娃；外观选项无图标/色点预览，描述输入限制 `max-width: 240px`（`styles.ts:152`） | 宽屏元素左飘右散，窄窗操作按钮参差折行；点击子控件触发父行重置下面板且违背 WAI-ARIA `nested-interactive`；满屏重阴影与 [ADR-0575](../adr/ADR-0575.md) 静态壳视觉断层 |
| **4. 侧栏跳转断点与行数紧贴红线** | [desktop-sidebar-shell.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx#L608) 点击侧栏工作区树节点仅调 `navigate('工作区')` 且 [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx#L761) 未传目标 `workspaceId`；同时 [styles.ts](../../apps/sage-shell/src/product/app/desktop/styles.ts) 达 `793/800` 行、[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx) 达 `795/800` 行、`workspace-and-matter-pages.tsx` 达 `713/800` 行 | 侧栏点击具体工作区落回同一混杂总长页，无法直达该工作区上下文；任何原地堆代码均会直接触发文件行数门禁红灯 |

### 1.3 底层基座既有能力与不可突破红线

- **后端基座成熟可用**：
  - [workspace-adoption.ts](../../apps/sage-shell/src/main/workspace/workspace-adoption.ts)：提供 `realpath`、`isDirectory`、`overlapsDataRoot`（[ADR-0371](../adr/ADR-0371.md) D7 防覆盖 `SAGE_ROOT`）、授权双校验与 Host `workspace/create` 登记；支持 `mode: 'unassigned'`（[ADR-0449](../adr/ADR-0449.md)）。
  - [workspace-mutations.ts](../../apps/sage-shell/src/main/workspace/workspace-mutations.ts)：提供 `rename`、`delete`（仅移出登记，磁盘目录零删除）、`reorder`、`meta`（加密持久化到 `DATA_FILES.preferencesWorkspaceMeta`）。
  - [workspace-rules-store.ts](../../apps/sage-shell/src/main/workspace/workspace-rules-store.ts)：支持最多 200 条规则、单条 `16,384` 字正文、单条保留 `50` 份 append-only 历史版本与非破坏回滚（写入 `DATA_FILES.workspaceRulesRules`）。
  - [workspace-files.ts](../../apps/sage-shell/src/main/workspace/workspace-files.ts)：提供基于 `workspaceFiles/list` 的安全工作区相对路径枚举。
- **兼容性与门禁红线**：
  - 严禁修改 `@deepseek-ai/dsh-*@0.2.2-rc.5` 与 `vendor/dsh-desktop.pin`（**L1 桥协议零改动**）。
  - 守住首启探针 [desktop-first-run-probe.mjs](../../apps/sage-shell/test/support/desktop-first-run-probe.mjs#L370-L377)：`adopt` 后在工作区域可达 `.matter-roster` 与 `button[aria-label="新建事项"]`（新架构通过 `adopt` 后直达单工作区「任务」Tab 天然保活并随 `WSX-08` 同步校验）。
  - 遵守 `MODULE_ROSTERS`（[ADR-0560](../adr/ADR-0560.md)）与行数上限（`< 800`），遵循 [ADR-0575](../adr/ADR-0575.md)（`ui/copy-catalog.ts` + 零新增 `theme-tokens.ts` token）与 [ADR-0580](../adr/ADR-0580.md) `DATA_FILES`。

---

## 2. 五大优化支柱（全维度整合设计）

### 2.1 支柱一：列表 / 单工作区详情双视图架构（承接 `BR-11` / `BR-12`）

```text
┌─────────────────── 视图 A：工作区总览 (overview) ───────────────────┐
│ 页头：工作区 + 副标题（仅管理本机目录，移出不删磁盘）    [＋接入工作区] │
│ 工具行（≥2 个工作区显示）：关键词筛选 · 顺序调整/默认提示            │
│ ┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐       │
│ │ [图标] 北美亚马逊 │ │ [图标] 欧洲合规库 │ │ [图标] 选品研发  │       │
│ │ 单行描述        │ │ 单行描述        │ │ 单行描述        │       │
│ │ N 个任务·M 条规则│ │ N 个任务·M 条规则│ │ N 个任务·M 条规则│       │
│ │ [进入工作区] [⋯]│ │ [进入工作区] [⋯]│ │ [进入工作区] [⋯]│       │
│ └─────────────────┘ └─────────────────┘ └─────────────────┘       │
│ （无常驻外观大表单 · 无全局事项批处理 · 无全局草稿 · 无底部输入舱）   │
└─────────────────────────────────────────────────────────────────────┘
           │ 点工作区卡片 / 点侧栏具体工作区 / 接入确认后直达
           ▼
┌─────────────────── 视图 B：单工作区工作台 (detail) ─────────────────┐
│ 面包屑：[← 全部工作区] / [图标] 北美亚马逊   [目录路径·复制]           │
│ 右侧动作：[在此工作区新建任务 (主按钮)]  [接入新工作区]  [⋯ 编辑/移出] │
│ Tab 栏（3 项）： [ 任务 (N) ]  [ 规则 (M) ]  [ 文件与草稿 ]           │
│ （08 成员共享按 BR-01 隐藏，不渲染假共享权限）                        │
├─────────────────────────────────────────────────────────────────────┤
│ · 任务 Tab：本区任务清单 + [＋新建事项 (.matter-roster)] + 关联快捷跳转 │
│ · 规则 Tab（BR-12）：左规则清单 + 右 16,384字编辑器 + 50版历史时间线 │
│ · 文件与草稿 Tab：workspaceFiles/list 只读目录浏览 + 本区修改草稿区   │
└─────────────────────────────────────────────────────────────────────┘
```

- **总览与单工作区职责清澈**：总览只服务「管理有哪些本机目录与接入新目录」；一切属于某一个目录的重操作（该目录的任务、该目录的约定规则、该目录的文件与修改草稿）全部收口到对应单工作区的详情三 Tab。
- **侧栏直达闭环**：从 [desktop-sidebar-shell.tsx](../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx) 点击侧栏任意具体工作区，直接打开视图 B 对应 `workspaceId`；点击「工作区」一级入口打开视图 A 总览。

### 2.2 支柱二：「先选目录预览 → 确认再登记」统一弹层

- **彻底删除**底部常驻 `新建工作区 / 图标、颜色与描述` 大卡片，合并全部入口至右上角单一主按钮「接入工作区」（及空态 CTA）。
- **新增后端只读选目录 Seam（`POST /.sage/workspace/pick`）**：
  1. 用户点击 `选择本机文件夹` 后，Main 仅执行原生目录选择、`realpath`、`isDirectory`、`overlapsDataRoot`（防 `SAGE_ROOT` 重叠）与查重，在 Main 内存铸造一次性短生命期 `candidateToken`（绑定规范路径与授权指纹，前端无法伪造路径），**此时不调用 `workspace/create`**。
  2. 弹层内清晰预览目录名、磁盘路径（`title` + 缩写显示）、重名/已接入提示，并同屏选定真实**图标**（线性 `<Icon>`）、**颜色**（语义色点）、**名称**（可选改名）与**描述**。
  3. 用户点 `取消` 或 `Esc` 关闭弹层：zero Host 写入（严格满足 `BR-11` Red 判据「取消表单仍登记」）。
  4. 用户点 `确认接入`：`POST /.sage/workspace/adopt` 校验 `candidateToken`、执行 `workspace/create` 并同步落盘 `rename`（如有改名）与 `meta`（外观与描述），完成后直达该工作区详情页。
- **向后兼容**：空参或 `{ mode: 'unassigned' }` 调 `/.sage/workspace/adopt` 保留原同步挑选流程，不破坏首页快速开始及原有服务端单测。
- **既有工作区编辑合并弹窗**：点总览或详情 `⋯ → 编辑工作区`，在一个弹窗内同时编辑名称（`rename`）与图标/颜色/描述（`meta`），不再依赖底部跨区隐式回填表单。

### 2.3 支柱三：三段式卡片解剖、线性排版与视觉收敛（对齐 `ADR-0575`）

- **零 `<li role="button">` 嵌套交互**：卡片外壳为静态 `<article className="ws-card">`；进入详情通过主标题链接或明确 `进入工作区` 按钮触发；`⋯` 菜单（`ui/icons.tsx` `<Icon name="more" />`）独立承载 `编辑外观与名称`、`管理规则`、`前移/后移顺序`、`移除工作区`（触发 `ui/dialog.tsx` 二次确认：保留磁盘文件明确声明），彻底杜绝冒泡误触。
- **零重阴影堆叠与零新增 Token**：完全消费 `theme-tokens.ts` 既定 `--sage-*` 与 `--sage-density-*`（兼容 6 套视觉风格与亮暗模式）。总览卡片与规则列表使用 `1px solid var(--sage-border) + var(--sage-surface)`，**零 `box-shadow`**；仅模态弹窗使用 `var(--sage-shadow)`；间距、圆角（`6/10/14/999`）与焦环（`0 0 0 2px var(--sage-focus)`）严格对齐 `4px` 栅格与 `DESIGN.md`。
- **真实图标与色点预览**：外观选择器复用 [workspace-appearance.ts](../../apps/sage-shell/src/product/app/desktop/workspace/workspace-appearance.ts)，每个按钮显示真实 `<Icon>`（`grid` / `bolt` / `star` / `folder`）与主题语义色点（`--sage-success` / `--sage-brand` / `--sage-warning`），配可读标签；描述框放宽为 `width: 100%`（多行或宽单行）。
- **独立样式文件**：新建 `desktop/workspace/styles-workspace.ts` 汇总接入 `styles.ts`，绝不扩张 `styles.ts`（现 793/800）。

### 2.4 支柱四：无关重模块按语义清晰归位 + 首启探针保活

| 原工作区页内的重模块 | 审计处置与新落位 | 对兼容与探针的影响 |
| --- | --- | --- |
| 底部常驻聊天 `Composer`（`page.tsx:470`） | **从工作区页移除**；仅保留详情页顶栏「在此工作区新任务」一键切换至会话并定位工作区 | 消除配置页底部的巨大输入噪音，消除 2026-11-10 无意生成草稿隐患 |
| 顶部跨区会话失败告警条（L635–647） | **从工作区总览移除**（会话失败归会话页与通知中心） | 避免配置目录时被无关上一轮错误打断 |
| `MatterSection` 全局名册与归档批处理（L42–392） | 单工作区「任务」Tab **仅展示归属本工作区（含默认绑定）的任务**，保留 `.matter-roster` 与 `button[aria-label="新建事项"]`；全局跨任务归档批处理平滑交接 `BR-10` 任务总览域；关联改绑保留于任务行与侧栏树右键菜单 | `adopt` 后自动跳单工作区「任务」Tab，兼容 `desktop-first-run-probe.mjs` L370–377 |
| `EditDraftsSection`（L707–710） | **从总览移除**，移入单工作区「文件与草稿」Tab（在文件夹只读浏览器旁就近查看/比对/写回本区草稿） | 从「全页底部无关黑盒」变成「目录旁的自然文件操作区」 |

### 2.5 支柱五：独立「规则」Tab 工作台（承接 `BR-12`）

- **双栏编辑与版本时间线**：左栏为本工作区规则清单（标题、更新相对时间、当前版本徽标 `vN`、`＋新建规则`），右栏为独立编辑器与**折叠/分栏历史时间线**。
- **100% 保留完整能力与忠实度**：完整支持 `16,384` 字符长正文编辑（多行等高宽域输入框，禁止原型 200 字截断）、`50` 份 append-only 历史版本展开对照及非破坏追加回滚（回滚生成 `vN+1` 不覆盖旧历史），在顶部提供一句清晰说明：「工作区规则会在该工作区的每次任务发送时自动注入（超长上下文时按优先序排在高位保留）」，无缝衔接 [ADR-0586](../adr/ADR-0586.md) `NA-04`。

---

## 3. 改版前后 8 大高频场景对照

| 场景 | 改版前（现行实码） | 改版后（本方案终态） |
| --- | --- | --- |
| 1. 打开工作区管理页 | 混排工作区列表、常驻外观大表单、全部事项、修改草稿与聊天输入框 | 极简工作区卡片矩阵 + 单一「接入工作区」主按钮，一眼看清本机目录与任务/规则数 |
| 2. 接入新本机目录 | 顶栏和底部两个入口；选完文件夹即静默写入，还要在底栏再保存一次图标颜色 | 点击「接入工作区」弹层 → 先选文件夹预览路径与冲突校验 → 选真图标/色点/改名 → 点确认一次完成登记 |
| 3. 取消接入选目录 | 选了文件夹再改主意，工作区已经被写进 Host，只能再去点移除 | 点取消/Esc 零 Host 写入，盘与注册表零变化 |
| 4. 修改工作区名称/外观 | 行内点「重命名」弹出小框，图标颜色却要滑到最底下大表单先「使用已接入目录」再点保存 | 点卡片 `⋯ → 编辑工作区` 弹窗同屏完成改名、换图标/色点与描述保存 |
| 5. 从侧栏点击具体工作区 | 仍落在同一大杂烩页面，下面表单还是空的或显示上一个 | 直达该工作区独立工作台详情页（面包屑 + 任务/规则/文件草稿三 Tab） |
| 6. 编写与回滚长规则 | 在列表行内 4 层嵌套盒子里挤出一个窄 `textarea`，长正文与版本列表把其余工作区挤飞 | 进入工作区「规则」Tab 双栏工作台，宽阔长正文编辑与完整 50 版历史时间线互不干扰 |
| 7. 查看目录与文件草稿 | 页面根本看不到工作区里的文件；草稿区孤零零挂在最底部且提示「去输入区引用」 | 在工作区「文件与草稿」Tab 直接只读浏览目录文件，就近审核修改草稿与 diff 写回 |
| 8. 移除工作区登记 | `移除工作区` 按钮紧贴规则/重命名混在一起且曾缺冒泡保护 | 收口入 `⋯` 菜单底部危险区 + `ui/dialog.tsx` 清晰弹窗声明「磁盘文件完整保留」 |

---

## 4. 两阶段解耦执行路线（兼容并行在途任务）

1. **Phase A · 零冲突独立预制波（`WSX-01`–`WSX-04`，立即可做）**：
   - 新建独立样式表 `workspace/styles-workspace.ts` 与 `ui/copy-catalog.ts` `workspace` 文案区；
   - 预制总览卡片矩阵（`workspace-overview.tsx`、`workspace-card.tsx`）、单工作区详情壳与任务/文件两 Tab（`workspace-detail-view.tsx`、`workspace-tasks-tab.tsx`、`workspace-files-tab.tsx`），并将 `workspace-rules-section.tsx` 升级为独立双栏规则工作台（`BR-12`）；
   - **严禁触碰** `page.tsx`、`desktop-sidebar-shell.tsx`、`main/`、`appservice/` 与 `workspace-and-matter-pages.tsx` 现行导出接口，与 `BR-54–78`、`AW-06b`、`CUX-01`–`07`、`NA-05/06/04/07` 保持零文件冲突。
2. **Phase B · 选目录 Seam、主壳切换与 10 帧验收波（`WSX-05`–`WSX-09`，待 `BR-03` 解锁）**：
   - 落地 `WSX-06`（Main `POST /.sage/workspace/pick` 只读选目录 Seam + `candidateToken`，**L2 串行**）与 `WSX-05`（统一接入弹层）；
   - 落地 `WSX-07`（切换 `workspace-and-matter-pages.tsx`、精简 `page.tsx` 移除工作区底部 `Composer` 并传 `selectedWorkspaceId`、接通侧栏直达）；
   - 落地 `WSX-08`（同步更新 `desktop-workspace-form.spec.tsx` / `desktop-page.spec.tsx` 与 `desktop-first-run-probe.mjs`）与 `WSX-09`（包体核验 + `BR-11`/`BR-12` 10 帧 × 6 风格 × 深浅色 × `800/1024/1440px` 全量视觉验收）。

---

## 5. 不在范围

- 引入多文件夹容器云工作区、团队成员权限与共享（audit `08` `/workspaces/:workspaceId/members` 按 `BR-01` 保持 `deferred` 隐藏）。
- 在前端提供跳过 `candidateToken` 直接输入任意磁盘路径创建工作区的能力，或提供任何磁盘文件夹删除操作。
- 修改 `vendor/dsh-desktop.pin`、Host `workspace/*` 桥协议（L1）、或向 `theme-tokens.ts` 新增 CSS token。
