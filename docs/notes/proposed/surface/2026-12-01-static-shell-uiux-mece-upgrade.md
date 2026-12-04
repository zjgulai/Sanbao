---
title: ADR-0589 Sage.app 静态页面 UI/UX 全域 MECE 优化架构记录
doc_type: note
lifecycle: proposed
class: surface
status: proposed
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
adr: ADR-0589
---

# ADR-0589 Sage.app 静态页面 UI/UX 全域 MECE 优化架构记录

- 日期：2026-12-01
- 对应决策：[ADR-0589](../../../adr/ADR-0589.md)
- 优化方案：[Sage.app 静态页面 UI/UX 全域 MECE 优化方案](../../../plans/2026-12-01-static-shell-uiux-mece-upgrade-plan.md)
- 规范文档：[Sage.app 静态页面 UI/UX 优化规格](../../../specs/2026-12-01-static-shell-uiux-mece-upgrade-spec.md)
- 执行票据：[Sage.app 静态页面 UI/UX 优化票据](../../../plans/2026-12-01-static-shell-uiux-mece-upgrade-tickets.md)

## Problem

在完成桌面端工作区重构规划（[ADR-0587](../../../adr/ADR-0587.md)）、外部 MCP 知识库接入（[ADR-0588](../../../adr/ADR-0588.md)）与动态对话界面升级（[ADR-0585](../../../adr/ADR-0585.md)）后，对 Sage.app 全部静态页面与跨页外壳（19 个 Page、15 个设置 Pane、首启 2 页及 6 份样式表）按 MECE 口径实施审查，暴露六类系统性体验与视觉架构问题：

1. **左侧导航栏两分类 IA 退化并出现注释-代码分裂**：[desktop-sidebar-shell.tsx](../../../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx#L15-L27) 为迁就 [figma-final-surface-contract.json](../../../specs/2026-11-09-figma-final-surface-contract.json#L25-L29) 而把 [ADR-0491](../../../adr/ADR-0491.md#L32) D4 清晰的「工作 / 资源」两分类拍平成 7 项线性混合数组（`搜索 / 专家 / 知识中心 / 扩展 / 收件 / 成果 / 自动化`），又将同属任务状态的 `进行中` 拆到分隔线下方紧挨工作区，破坏任务生命周期直觉；源码注释甚至仍声称按工作/资源分组。
2. **全站静态视觉系统三重漂移**：实测 6 份样式表累计 `56` 处 `box-shadow: var(--sage-shadow)`，其中 `30+` 处属于普通静态卡片与表单同时叠加 `border + box-shadow`，违反 [DESIGN.md](../../../../apps/sage-shell/DESIGN.md#L77)；[DESIGN.md](../../../../apps/sage-shell/DESIGN.md#L34-L41) 约定普通功能页 H1 为 `20px`，但实码 `10+` 个页面均写成 `28px`，预制的 `.sg-page-header` 未被统一消费；[styles-overhaul.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-overhaul.ts#L125-L126) 漏掉了 `.experts-page` 与 `.extensions-page`，致左右切页时内容列宽突跳；[styles-shell.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-shell.ts#L74) 弹窗从 `scale(0.8)` 过猛缩放。
3. **顶栏与首页首屏冗余**：[page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx#L513-L533) 在正常 `ready` 态双份呈现右上角 `.shell-status` 与整宽 `<ReadStatus>`；[desktop-home-content.tsx](../../../../apps/sage-shell/src/product/app/desktop/desktop-home-content.tsx#L130-L223) 最多堆 7 层区块且 `继续：xxx` 芯片与下方清单重复同一批活跃任务；5 个一级页右上角均有冗余「返回任务输入」按钮。
4. **工作流清单主次倒置与孤儿页**：[matter-partition-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx#L178-L180) 在 `收件` 首屏前置飞书/企微渠道配置遮挡待办列表、`成果` 长页混排待验收与资产库；`709` 行的 [collaboration-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/collaboration-page.tsx) 无侧栏归属，只深藏于 [all-tasks-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/all-tasks-page.tsx#L323) 底部按钮。
5. **能力目录页交互阻力与死卡**：[experts.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx#L394-L448) 顶部堆叠不可点击的「先找 Sage 助手」死卡片等三段占用约 `190px`，且点「新建专家」多出一层二次确认气泡；4 个目录页各自维护 4 套页头结构。
6. **设置分组研发腔、用量空表占位与行数逼近红线**：[settings-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx#L490-L517) 设仅含 1 项「安全」的「编码」组，违反 [ADR-0575](../../../adr/ADR-0575.md) 卖家语境；`UsageEntry` 与 `AccountEntry` 浮层及 [usage-billing-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx#L148-L206) 大篇幅重复占位未开通套餐与空 4 列表格；[styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts)（793/800）、[page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx)（795/800）紧贴 [ADR-0560](../../../adr/ADR-0560.md) 800 行限制。

## Decision

经用户 2026-12-01 六项 `/grill-me` 决策确认（全部采用推荐方案），确立六项核心决策（D1–D6）：

1. **D1 · 恢复左侧导航栏「工作 / 资源」两分类并同批升级契约与门禁**：顶部留「新任务 `⌘N`」与「搜索 `⌘K`」，类别 1 **工作** 收纳 `进行中 / 收件 / 成果`，类别 2 **资源** 收纳 `专家 / 知识中心 / 扩展 / 自动化`，分隔线下仅留「工作区」树与「全部任务」；`SUI-05` 同批原子升级 [figma-final-surface-contract.json](../../../specs/2026-11-09-figma-final-surface-contract.json) 与 [figma-surface-alignment.mjs](../../../../scripts/gates/figma-surface-alignment.mjs) 增加分组校验，覆盖 [ADR-0542](../../../adr/ADR-0542.md) `BR-05` 的平铺顺序；并去重 `UsageEntry`/`AccountEntry` 套餐占位。
2. **D2 · 三级海拔、统一 `20px` 页头与列宽动效收敛**：建立 Level 0（纯平画布）/ Level 1（静态卡片 1px 描边且零 `box-shadow`）/ Level 2（浮层与聚焦 Composer 独享 `--sage-shadow`）；除首页问候与首启保持 `28px` 外，全站功能页通过 `desktop/ui/page-header.tsx` 收敛 `H1 = 20px`；补齐 `.experts-page`/`.extensions-page`/`.collaboration-page`/`.notifications-page` 入 `[data-content-width]`；`sageDialogEnter` 收敛至 `scale(0.97)`；严守 35 主题 token 零新增及 [ADR-0560](../../../adr/ADR-0560.md) 子目录与 800 行上限。
3. **D3 · 顶栏与首页任务舱去噪**：正常 `ready` 态隐藏整宽 `<ReadStatus>`（保留 `.shell-status` 轻胶囊），仅异常/阻塞态展开恢复条；首页聚焦宽度收敛至 `780px` 居中，删去重复的 `继续：xxx` 恢复芯片并合入 `HomeAttentionCard`（「待关注事项」）；开工卡保留核心 3 字段并默认折叠 7 段草稿；删除 5 个一级页冗余「返回任务输入」。
4. **D4 · 工作流清单结构梳理与孤儿页归位**：`收件` 首屏直出「需要我决定」待办队列，渠道配置与消息接入移入右上角「渠道接入」抽屉（对齐 `ADR-0542` Q9）；`成果` 拆为「待验收事项 / 产物资产库」双 Tab；`全部任务` 增加「项目与工单」Tab 收编 709 行孤儿「协作」页（保留 `⌘K` 与 `'协作'` 跳转兼容）；统一 `desktop/ui/task-row.tsx`。
5. **D5 · 能力目录、设置与用量精简**：`专家` 页移除不可点击死卡片、将长说明并入 `PageHeader` 副标题、「新建专家」直达向导；`设置` 导航重整为 3 组卖家语义分组（`个人与外观` / `能力与安全` / `系统与支持`）+ 折叠「企业管理」，保留全部 15 个 Pane 与深链；`用量与账单` 聚焦真实上下文占用、阈值与本地花费预估，未开放项目合并为单行紧凑状态条。
6. **D6 · 严格 MECE 边界与两阶段 `SUI-01`–`SUI-10`**：静态壳与跨页体验归本 ADR，`工作区` 归 `ADR-0587`，外部 MCP 绑定归 `ADR-0588`，动态流式对话归 `ADR-0585`，运行治理归 `ADR-0586`；Phase A（`SUI-01`–`04` 零冲突预制于已登记子目录）→ Phase B（并行收口后首切片先交 `SUI-05` 侧栏两分类与门禁同步，随后交付 `SUI-06`–`10`）。

## Alternatives considered

1. **只保留当前 7 项平铺侧栏顺序，仅在视觉上插两条隔断线**：未采纳。由于 `进行中` 已被拆至分隔线下，仅加视觉隔断线无法把「进行中 / 收件 / 成果」合为一致的工作生命周期心智，且与用户明确的「分两类」使用预期背离。
2. **先改 `figma-final-surface-contract.json` 或放宽 `figma-surface-alignment` 校验**：未采纳。先改契约会让门禁直接判红阻断并行分支或形成假绿；本方案明确要求在 `SUI-05` 与源码同提交升级契约和反向规则（守总账 P-02）。
3. **把「协作」页重新放回侧栏或直接删除**：未采纳。团队/协同项目能力尚非高频一级导航主路径，直接放回侧栏会打破清爽两分类，直接删除则会丢失已接通真实 store 的项目工单管理能力；将其收编为「全部任务」二级 Tab 既保全能力又彻底消除孤儿入口。
4. **直接在 `desktop/` 顶层新增 `sidebar-nav-groups.tsx` 或继续往 `styles.ts` 加规则**：未采纳。前者触犯 `MODULE_ROSTERS` 顶层白名单，后者会突破 800 行红线，因此统一放入 `desktop/ui/` 与 `desktop/settings/` 等已登记模块子目录。

## Consequences

- **正面**：静态全应用 6 大区域职责彻底 MECE、零遗漏、零重叠；左侧导航栏回归高辨识度的「工作 / 资源」两分类；清零 30+ 处冗余阴影并统一 `20px` 标题与对齐列宽，显著提升桌面高级质感；Phase A 4 张票据不碰主壳可立即并行展开。
- **约束与门禁**：`SUI-05` 必须原子提交侧栏源码、契约 JSON 与 `figma-surface-alignment` 门禁/单测；`SUI-07`/`09` 须在并行会话以及 `ADR-0588` 涉及 `page.tsx`/`experts.tsx`/`observed-pages.tsx` 的修改之间保持串行错峰；修改静态选择器时需同步升级 `all-pages-sweep`、`desktop-experts-window-probe.mjs` 与受影响单测。
- **本次产出**：仅落盘方案、规格、票据、本 Note 与 [ADR-0589](../../../adr/ADR-0589.md)，零源码、契约 JSON、测试与 `$SAGE_ROOT` 修改。
