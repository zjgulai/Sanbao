---
title: SageOS 2.7 × 单期全量规划 v1.3 Wave S7 分波次原子执行票据矩阵（to-ticket）
doc_type: architecture
module: sage-shell
topic: sageos-27-v13-wave-s7-tickets
status: proposed
created: 2026-12-14
updated: 2026-12-14
owner: self
source: human+ai
---

# SageOS 2.7 × 单期全量规划 v1.3 Wave S7 分波次原子执行票据矩阵（to-ticket）

- **受控决策**：[ADR-0659](../adr/ADR-0659.md)（[Note](../notes/proposed/architecture/2026-12-14-sageos-27-v13-mece-reconciliation-and-wave-s7.md)）
- **总控方案**：[Master Plan](2026-12-14-sageos-27-v13-mece-master-plan.md)
- **技术规格**：[to-spec](../specs/2026-12-14-sageos-27-v13-full-alignment-spec.md)
- **前置基线**：分支 `feat/wave0-foundation` 提交 `cabde9709`（`Wave S1–S6` 完成，`68/68` `gate:strict` 全绿）
- **执行准则**：每张 Ticket 必须完成 **先契约单测（Red）→ 最小清晰实现（Green）→ `cd apps/sage-shell && pnpm typecheck && pnpm test` → `pnpm run gate` → 单提交沉淀**；严禁触碰 `vendor/dsh-desktop/` 与 `packaging-sage/product.json`；任何提交前严禁 `--no-verify`。

---

## 波次总览表（`Wave S7A → S7E`，共 12 张原子票据）

| 波次 | 票据范围 | 核心聚焦 | 覆盖 `GAP / WP / V` | 准出里程碑 |
| :--- | :--- | :--- | :--- | :--- |
| **Wave S7A** | `SAGE-S7-T01` ~ `T03` | 领域单一真源、四类接入守卫与 A3 场景词门禁 | `GAP-01/06/07` · `WP11.10/13.5/20/29.7` · `A3/A18/A19` | `domain/` 零依赖单测 + `test:gate` 全绿 |
| **Wave S7B** | `SAGE-S7-T04` ~ `T06` | 工作流 10 类/VOC 目录 + App 5 处经营场景入口 | `GAP-02/03` · `WP1.4/19/29.5` · `V21/V24/V25` | 首页/空态/工作流/知识/任务全链单测全绿 |
| **Wave S7C** | `SAGE-S7-T07` ~ `T08` | 市场官方源单步直装 + 专家场景/工作台联动 | `GAP-04/05` · `WP6.2–6.8/8.4–8.5/23/24.5` · `V2/V26/V29` | 扩展市场与专家详情回归 + `gate` 全绿 |
| **Wave S7D** | `SAGE-S7-T09` ~ `T10` | 象限四残余原语收口 + 全仓英文包 `i18n` 解锁 | `GAP-08` · `BC-21 / WP29.4 / X20` | 33 静态文件清零 + `bundle <= 3.6MB` + `i18n` `wired` |
| **Wave S7E** | `SAGE-S7-T11` ~ `T12` | `A17–19` 对账、双语 10×3 CDP 与 `68/68` 严格收官 | 全部 `A1–A20 / V1–V30`（除延后项） | `test:gate` + `gate:strict 68/68` + `0.2.6` 打包准入 |

---

## Wave S7A：领域真源、四类对象接入守卫与 A3 扩展术语门禁

### `SAGE-S7-T01`：唯一《经营场景对应表》数据真源落盘与领域常量对齐
- **前置依赖**：[ADR-0659](../adr/ADR-0659.md) 与本规格确认
- **对应范围**：`GAP-01`、`WP29.1–29.4, 29.6–29.8`、`X15`、`X16`、`X17`
- **允许修改路径**：
  - `[新增] apps/sage-shell/src/domain/business-scenarios-catalog.ts`
  - `[修改] apps/sage-shell/src/domain/evo-registry.ts`
  - `[修改] apps/sage-shell/src/domain/knowledge-access.ts`
  - `[修改] apps/sage-shell/test/evo-contracts.spec.ts`
  - `[修改] apps/sage-shell/test/knowledge-access.spec.ts`
- **交付动作**：
  1. 对照 `assets/experts/expert-registry.json` 核验全部 17 位牵头/协作专家 ID，落盘 `business-scenarios-catalog.ts`（`10 类 × 52 细分 × 15 平台专属标签` + 纯查找/按类过滤/按专家聚合纯函数），保证零 `node/electron/react` 导入。
  2. 修订 `evo-registry.ts` 中 `STORE_BUSINESS_SCENARIOS.hideEmptyCategories` 为 `false`，并绑定 `BUSINESS_SCENARIO_CATEGORIES`。
  3. 修订 `knowledge-access.ts` `OWNERSHIP_LAYER_LABELS.business_scenario` 为 `'经营场景'`，同步更新 `evo-contracts.spec.ts` 与 `knowledge-access.spec.ts` 正负控单测（校验 `10` 类、`52` 细分、`sum(taskCount) === 117`、全专家 ID 存在性）。
- **验收门禁**：`cd apps/sage-shell && pnpm typecheck && pnpm test -- evo-contracts.spec.ts knowledge-access.spec.ts` && `pnpm run gate`
- **回退方式**：`git revert` 本提交即可无损恢复原 `evo-registry.ts` 与 `knowledge-access.ts`。

### `SAGE-S7-T02`：四类对象接入标准（`WP20`）、步骤知识库声明（`WP11.10`）与 Store 放行守卫
- **前置依赖**：`SAGE-S7-T01`
- **对应范围**：`GAP-06`、`WP20.1–20.6, 20.10`、`WP11.10`、`A18`、`A19`、`V27`
- **允许修改路径**：
  - `[新增] apps/sage-shell/src/domain/evo-admission.ts`
  - `[新增] apps/sage-shell/test/evo-admission.spec.ts`
- **交付动作**：
  1. 定义 `WorkflowAdmissionSpec`、`ExpertAdmissionSpec`、`AutomationAdmissionSpec`、`ExtensionAdmissionSpec` 与 `StoreReleaseDeclaration`。
  2. 实现 `validateObjectAdmission()`（校验必填项、`subScenarioId` 必须存在于 52 细分、`workflow_ref` 禁用单次费用上限、`stepKnowledgeBaseIds` 声明）、`resolveObjectPlacement()`（自动分配安装目标位置）与 `isObjectVisibleToSeller()`（未放行或非内测账号隔离）。
  3. 编写完备正负控单测 `evo-admission.spec.ts`（缺字段拒绝、孤儿 `subScenarioId` 拒绝、`withheld` 与 `internal_only` 隐藏）。
- **验收门禁**：`cd apps/sage-shell && pnpm typecheck && pnpm test -- evo-admission.spec.ts` && `pnpm run gate`
- **回退方式**：新增独立纯函数模块，单提交回退零副作用。

### `SAGE-S7-T03`：卖家主 UI 残留旧词清零与 `gate-ui-terminology.mjs` 场景词拦截扩展
- **前置依赖**：`SAGE-S7-T01`
- **对应范围**：`GAP-07`、`WP7.2`、`WP13.5`、`X18`、`A3`
- **允许修改路径**：
  - `[修改] scripts/gates/gate-ui-terminology.mjs`
  - `[修改] scripts/gates/gate-wave0-selftest.test.mjs`
  - `[修改] apps/sage-shell/src/product/app/desktop/extensions/workflows-pane.tsx`（先清理 `'业务场景'` UI 文案）
  - `[修改] apps/sage-shell/src/product/app/desktop/knowledge/` 相关 5 份视图文案（`'业务场景'` → `'经营场景'`）
  - `[修改] apps/sage-shell/src/product/app/desktop/experts/expert-profile-view.tsx`（`'员工资料'` → `'专家资料'`）
  - `[修改] apps/sage-shell/src/product/app/desktop/extensions/unified-market-board.tsx`（`'扩展 › 插件'` → `'扩展 › 扩展包'`）
- **交付动作**：
  1. 先清零卖家可见 JSX / 文案中的 `'业务场景'`、`'员工资料'`、`'扩展 › 插件'` 残留。
  2. 在 `gate-ui-terminology.mjs` 扩展 `SCENARIO_INTERNAL_TERMS`（`经营流`、`价值流`、`CVS`、`FLOW-`、`SCN-`、`九场景`、`业务场景`），严格保留代码键名 `business_scenario` 与默认折叠诊断区/测试文件白名单。
  3. 在 `gate-wave0-selftest.test.mjs` 增加场景内部词拦截正反例测试。
- **验收门禁**：`pnpm run test:gate && pnpm run gate`
- **回退方式**：`git revert` 本提交。

---

## Wave S7B：工作流 10 类标准目录（含 VOC 双形态）与 App 五处经营场景入口

### `SAGE-S7-T04`：`workflows-pane.tsx` 全 10 类筛选、空类即将开放引导与 8 项 Store 工作流接入
- **前置依赖**：`SAGE-S7-T02`、`SAGE-S7-T03`
- **对应范围**：`GAP-02`、`WP1.4–1.7`、`WP19.4–19.5`、`X6`、`X17`、`V21`、`V25`
- **允许修改路径**：
  - `[修改] apps/sage-shell/src/product/app/desktop/extensions/workflows-pane.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/extensions/workflow-detail-drawer.tsx`
  - `[修改/新增] apps/sage-shell/src/product/app/desktop/extensions/store-workflow-catalog.ts`
  - `[修改] apps/sage-shell/test/workflows-pane.spec.tsx` 与 `desktop-wave-s5b-surfaces.spec.tsx`
- **交付动作**：
  1. 将硬编码 5 项列表替换为经 `evo-admission.ts` 校验过滤后的 **Store 8 项标准工作流目录**（含 VOC 两套形态 `voc-opportunity-insight` 与 `voc-nps-estimation`；未部署远端执行器显示 `'准备中'` 实色禁用，内测白名单可预演）。
  2. 顶部分类渲染 **全部 10 类经营场景**（定稿名无编号），新增二级细分筛选胶囊与 5 平台标签筛选；选中空类时渲染「即将开放 · 可先和牵头专家聊聊」虚线引导卡并支持点击跳转对应牵头专家。
  3. 对齐 `WP1.6` 详情抽屉区块与 `A18` 零孤儿校验单测。
- **验收门禁**：`cd apps/sage-shell && pnpm typecheck && pnpm test -- workflows-pane.spec.tsx desktop-wave-s5b-surfaces.spec.tsx` && `pnpm run gate`
- **回退方式**：`git revert` 本提交。

### `SAGE-S7-T05`：首页「从一个经营场景开始」与选专家空态「常用工作」入口
- **前置依赖**：`SAGE-S7-T01`
- **对应范围**：`GAP-03`（①②）、`WP29.5`、`X19`、`V24`
- **允许修改路径**：
  - `[新增] apps/sage-shell/src/product/app/desktop/composer/scenario-quick-entry.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/session/session-empty-state.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/ui/styles-static-surface.ts`（或既有首页样式文件，遵守 LOC `<260/800` 上限）
  - `[新增] apps/sage-shell/test/product-app/desktop-wave-s7-scenarios.spec.tsx`
- **交付动作**：
  1. 在 `desktop-home-content.tsx` 保留 `试试这些` 卡片（守住 `stitch-surface-alignment` `requiredHomeTokens`），紧接渲染 `<ScenarioQuickEntry />`（未选专家时展示 10 类经营场景 → 二级细分与平台筛选 → 推荐工作与「交给牵头专家」起盘，可选保存一次性成长阶段用于排序且仅走现有 `settings.v1`）。
  2. 在 `session-empty-state.tsx` 将「常用场景示例」改名为「常用工作」。
  3. 编写覆盖首页场景下钻、牵头专家预填与空态标题变更的单测。
- **验收门禁**：`cd apps/sage-shell && pnpm typecheck && pnpm test -- desktop-wave-s7-scenarios.spec.tsx desktop-home` && `pnpm run gate`
- **回退方式**：`git revert` 本提交。

### `SAGE-S7-T06`：知识中心第 4 层「经营场景」10 类筛选与进行中/全部任务「场景 · 细分」标签
- **前置依赖**：`SAGE-S7-T01`、`SAGE-S7-T03`
- **对应范围**：`GAP-03`（③④）、`WP11.4`、`WP29.5`、`V12`、`V24`
- **允许修改路径**：
  - `[修改] apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx` & `knowledge-ownership-view.tsx` & `knowledge-auth-scope-view.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/session/all-tasks-page.tsx` & `matter/matter-partition-page.tsx` & `appservice/contracts.ts`（可选只读字段 `scenarioSubId`）
  - `[修改] apps/sage-shell/test/product-app/desktop-wave-s7-scenarios.spec.tsx`
- **交付动作**：
  1. 知识中心第 4 层按 10 类经营场景支持筛选与新建库单选绑定，UI 文案统一显示「经营场景」。
  2. `15 / 15b` 进行中与全部任务列表支持展示任务的 `'经营场景 · 细分'` 元标签（模板发起自动附带，自由对话允许选择调整，无标签时诚实留空不编造）。
- **验收门禁**：`cd apps/sage-shell && pnpm typecheck && pnpm test` && `pnpm run gate`
- **回退方式**：`git revert` 本提交。

---

## Wave S7C：扩展市场官方源单步直装与专家工作台/场景联动

### `SAGE-S7-T07`：扩展市场官方源锁死（去 `来源` Tab/确认弹窗/裸包名）与三对象分类对齐
- **前置依赖**：`SAGE-S7-T03`
- **对应范围**：`GAP-04`、`WP6.2–6.8`、`M4`、`V2`
- **允许修改路径**：
  - `[修改] apps/sage-shell/src/product/app/desktop/extensions/unified-market-board.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/extensions/extensions-market.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/extensions/plugin-market.tsx`
  - `[修改] apps/sage-shell/test/product-app/desktop-extensions.spec.tsx` & `desktop-wave-s5b-surfaces.spec.tsx`
- **交付动作**：
  1. `UnifiedMarketBoard` 下线 `['sources', '来源']` 页签，隐藏 `MarketSourcesPanel`；去除 `<MarketInstallConfirmDialog>` 弹窗，点击「安装」改为内部串行 `preview → confirm` 单步直装 + 就地失败提示条。
  2. `extensions-market.tsx` 替换生硬英文标题与泛办公分类：扩展包按 **5 扩展点**（空类隐藏）、连接器按 **6 系统分类**并带「已连 N 个 · 去管理」跳转（`WP6.5`）、技能按 **10 类经营场景**分类（`WP6.8`）。
  3. `plugin-market.tsx` 卡片移除裸 `{entry.name}`（如 `dsh-*`）技术包名显示；保持 `main/market/` 与 `wave-m2-market-engine.spec.ts` 兼容。
- **验收门禁**：`cd apps/sage-shell && pnpm typecheck && pnpm test -- desktop-extensions.spec.tsx wave-m2-market-engine.spec.ts` && `pnpm run gate`
- **回退方式**：`git revert` 本提交。

### `SAGE-S7-T08`：专家目录按场景筛选、专家详情「常参与的经营场景」与三大「可访问的工作台」入口
- **前置依赖**：`SAGE-S7-T01`、`SAGE-S7-T03`
- **对应范围**：`GAP-05`、`WP8.4–8.5`、`WP23`、`WP24.5`、`V26`、`V29`
- **允许修改路径**：
  - `[修改] apps/sage-shell/src/domain/evo-registry.ts`（新增 `EXPERT_WORKBENCH_BINDINGS`）
  - `[修改] apps/sage-shell/src/product/app/desktop/experts/experts.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/experts/expert-profile-view.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/settings/settings-profile-pane.tsx`（复核 `WP24.5` 用户头像规则）
  - `[新增/修改] apps/sage-shell/test/product-app/desktop-wave-s5b-surfaces.spec.tsx`
- **交付动作**：
  1. `experts.tsx` 目录增加按 10 类经营场景筛选能力（与既有的 8 个业务域筛选正交共存）。
  2. `expert-profile-view.tsx` 资料概览增加「**常参与的经营场景**」区与「**可访问的工作台**」区（分别绑定 `AD 广告工作台`、`VOC 洞察工作台`、`内容审核工作台`；无生产 URL 时诚实渲染「独立部署准备中」，已配受控 HTTPS URL 时支持安全外跳）。
  3. 复核 `WP24.5` 用户头像呈现：有上传头像渲染上传头像，否则渲染姓名首字头像。
- **验收门禁**：`cd apps/sage-shell && pnpm typecheck && pnpm test` && `pnpm run gate:full`
- **回退方式**：`git revert` 本提交。

---

## Wave S7D：象限四残余原语收口与全仓英文包 `i18n.english-pack` 解锁

### `SAGE-S7-T09`：象限四最后 7 处 Sage 独有面 2.7 原语收口
- **前置依赖**：`SAGE-S7-T07`、`SAGE-S7-T08`
- **对应范围**：`GAP-08`（前半）
- **允许修改路径**：
  - `[修改] apps/sage-shell/src/product/app/desktop/settings/settings-sandbox-companions-pane.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/session/schedule-panel.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/inbox/inbox-triage-and-funnel.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/session/session-history-banner.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/experts/expert-teams-page.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/knowledge/external-kb-scope-edit.tsx`
  - `[修改] apps/sage-shell/src/product/app/desktop/settings/appearance-live-preview.tsx`
- **交付动作**：
  1. 将 `settings-sandbox-companions-pane.tsx` 与 `schedule-panel.tsx` 开关全部转为 `<button type="button" role="switch" aria-checked={...}>`（保留必要测试选择器兼容）。
  2. 消除 `appearance-live-preview.tsx` 等处残余内联 `style={{}}` 与老式圆角硬编码，统一上述 5 个 Sage 独有面板的 `.usage-card` / `.sage-tone-badge` / `PageHeader` 与 `800/1024px` 断点响应式排布。
  3. 确认市场 `market-sources-panel.tsx` UI 不再挂在卖家主路由下（避免孤儿组件与 `C3` 冲突）。
- **验收门禁**：`cd apps/sage-shell && pnpm typecheck && pnpm test` && `pnpm run gate`
- **回退方式**：`git revert` 本提交。

### `SAGE-S7-T10`：全仓 `useDesktopCopy()` 迁移、7.2 英文词典注入与 `i18n.english-pack` 解锁
- **前置依赖**：`SAGE-S7-T09`、`SAGE-S7-T04`–`T08`
- **对应范围**：`GAP-08`（后半）、`BC-21`、`WP29.4`、`X20`
- **允许修改路径**：
  - `[修改] apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts` & `copy-catalog-en.ts` & `i18n.ts`
  - `[修改] apps/sage-shell/src/product/feature-gate.ts`
  - `[修改]` 剩余 `33` 个静态消费 `DESKTOP_COPY.` 文件 + 全部象限四未国际化文件（分两批次提交避免单次超大 Diff 触及单轮 token 限额）
  - `[修改] apps/sage-shell/test/gate0-pseudo-closures.spec.ts`、`feature-gate.spec.tsx`、`desktop-page.spec.tsx`、`e2e11-13-ui.spec.tsx`、`paper-tiger` 兼容校验
- **交付动作**：
  1. 将全仓静态 `DESKTOP_COPY.` 直引与所有象限四/Wave S7 新增界面全部迁入 `useDesktopCopy()`，注意对 `edit-drafts-view.tsx` 保持 `draftReplaceActionLabel(copy = DESKTOP_COPY)` 以守住 `paper-tiger-waves-01-to-68.ts` 兼容契约。
  2. 将 `Business scenarios` 及 10 类 / 52 细分标准英文名从 `business-scenarios-catalog.ts` 映射或导入 `copy-catalog-en.ts`。
  3. 运行 `pnpm --dir apps/sage-shell build`，实测确认 `lib/main/desktop-bundle.js <= 3,600,000` 字节后，在 `feature-gate.ts` 將 `i18n.english-pack` `state` 升级为 `'wired'` 并更新对应门控单测（验证中/英文切换实时生效、设置页不在该项显示阻断条）。
- **验收门禁**：`pnpm --dir apps/sage-shell build` && `cd apps/sage-shell && pnpm typecheck && pnpm test` && `pnpm run gate`
- **回退方式**：`git revert` 本提交（将 `i18n.english-pack` 恢复 `'deferred'`）。

---

## Wave S7E：`A17–A19` 自动化对账、双语 `10×3` CDP 实壳终验与 `68/68` 严格门禁封板

### `SAGE-S7-T11`：`A17 / A18 / A19` 自动检查固定与中英双语 `10 主题 × 3 视口` CDP 实壳回归
- **前置依赖**：`SAGE-S7-T10`
- **对应范围**：`A3`、`A17`、`A18`、`A19`、`V1–V30`（桌面端部分）
- **允许修改路径**：
  - `[新增] apps/sage-shell/test/product-app/desktop-wave-s7-parity-and-a17-19.spec.tsx`
  - `[临时脚本] scratch/wave-s7-cdp-audit.mjs`（放 artifact scratch 目录，不落仓）
- **交付动作**：
  1. 编写 `A17`（App 10 类中英名与《经营场景对应表》一致）、`A18`（工作流/专家/任务模板 0 孤儿 `subScenarioId`）、`A19`（接入必填校验与 Store 未放行能力屏蔽）自动化测试。
  2. 运行中/英文 × 5 主题 × 深浅 `10` 表面 × `3` 视口（`1280×840` / `1024×768` / `800×640`）Electron CDP 实壳遍历，核验零 `overflowPx > 0`、零 console 错误、所有新界面正常渲染。
- **验收门禁**：`cd apps/sage-shell && pnpm typecheck && pnpm test` && `pnpm run gate:full`

### `SAGE-S7-T12`：孤儿代码/样式复检、`gate:strict 68/68` 封板与 `0.2.6` DMG 准入签认
- **前置依赖**：`SAGE-S7-T11`
- **允许修改路径**：
  - `[清理]` 若 `desktop-orphan-classes.spec.ts` / 依赖扫出 `market-sources-panel.tsx` 或已淘汰交互状态产生未引用导出/CSS，一并清理
  - `[修改] docs/adr/ADR-0652.md` & `docs/adr/ADR-0659.md` & `docs/adr/README.md` & `docs/adr/decisions.json`（全票准出后将状态由 `proposed` 正式签认为 `accepted`）
- **交付动作**：
  1. 复检零未引用源码文件与零孤儿 CSS 规则。
  2. 在干净 Git 工作树上依次执行 `pnpm run test:gate` 与 `pnpm run gate:strict`，确认 **68/68** 严格门禁零跳过全绿（含 `sage-release-worktree-clean` 与 60s `sage-idle-render` `productFrames=0`）。
  3. 输出最终《Wave S7 + 133 UI × v1.3 全量对齐验收总账》，经用户确认后进入 `packaging-sage` `0.2.6` DMG 装配与公证流水线。
- **验收门禁**：`pnpm run test:gate && pnpm run gate:strict`（68/68 `PASS`, `skipped=0, failed=0`）
