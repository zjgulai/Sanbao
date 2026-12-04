---
title: 会话层改版协调执行票据（三段推进）
doc_type: workflow
module: sage-shell
topic: chat-ux-coordination-tickets
status: stable
created: 2026-11-28
updated: 2026-11-28
owner: self
source: ai
---

# 会话层改版协调执行票据（三段推进）

- 日期：2026-11-28
- 决策：[ADR-0546](../adr/ADR-0546.md)（会话层改版）+ [二次分析记录](../notes/proposed/process/2026-11-28-two-iteration-second-analysis.md)（D-a…D-i 九条裁决）
- 底稿：[C01–C18 原始票据](2026-11-26-chat-ui-business-ux-tickets.md)（本票只做协调与修订，不重写票面）
- 并行程序：[BR-01–53](2026-11-26-billing-accounts-desktop-reuse-tickets.md)、[BR-54–65](2026-11-26-sage-root-ownership-tickets.md)
- loop 纪律：一轮只推一张票；每票动手前只读核对 `git status` 与对端在途文件；被收口立即停手复核。

## 0. 基线修订（覆盖底稿 §0 与各票面中的失效陈述）

1. **行数门禁实态**：`session-view.tsx < 970`（Wave 127）、`page.tsx < 800`（Wave 137）、`main/index.ts < 1680`（Wave 146）、`desktop-composer.tsx > 500` 伴生（Wave 137）、`client.ts < 800`（Wave 138）——断言在 `test/paper-tiger-census.spec.ts`，非独立 gate 检查名。当前实测：session-view 783、composer 798、page 796、main/index 1678、`styles.ts` **793**（高危，底稿未列）。包体预算 5,420,000（ADR-0545）。
2. **审批渲染实态**：已有 `session-pending` 顶栏 + 锚定内联卡双路径（`session-view.tsx:466-480`、`:572-583`、`:622`；`ApprovalPendingCard` 在 `session-control-sections.tsx:46`）。C08 处理卡 = 重排该 pending 面，不是从零新建。
3. **Sanbao#1 停止条件**：审批应答链存在组合级缺陷（API 与 UI 均楔死 `protected-effect-unavailable`；并行会话 2026-11-28 定位根因 `activeAttemptId` 单例，修复属 ADR 级决策，缺陷票 [Sanbao#1](https://github.com/zjgulai/Sanbao/issues/1)）。C08 及一切涉审批应答的真机验收路径在该缺陷修复前**不可验**——单测 mock 绿不等于验收，票据必须写明「真机路径待 Sanbao#1 修复后补验」。
4. **C03 chips 让位**：composer chips 结构归属合并段（BR-07 原型输入舱），立即段 C03 只做文案降噪与弹层迁移准备，不动 chips 结构。
5. **门禁命令**：仓根 `pnpm run gate`（quick，提交前）/ `pnpm run gate:full`（推送前）；定向测试 `cd apps/sage-shell && node scripts/test.mjs run test/<spec>.spec.ts`。
6. **迭代二捎带项**：A12「未接通连接器不进入提示词 + 未落地入口隐藏或标注即将开放」的 desktop 侧增量随合并段票验收；A05「能力市场往返」留 BR-34/35 票面增量，不在本协调票射程。

## 1. 立即段（现在开工；文件集与 BR-54–65 零交集已核实）

| 票 | 底稿 | 修订要点 | 验收出口 |
| --- | --- | --- | --- |
| X-C01 | C01 用语表 | 无修订。`styles-*.ts` 新增类时盯 793 行红线 | session-copy.spec 全绿；`session-process.tsx` 行数不增 |
| X-C02 | C02 工具行去工程词 | 无修订 | 默认 DOM 无原始名/+N/tokens；data-* 保留 |
| X-C03 | C03 输入框降噪 | **chips 结构不动**（修订 4）；弹层与人话提示条可做 | desktop-composer <790；快照比对弹层内容一一对应 |
| X-C04 | C04 失败/空态/回复文案 | 无修订；`desktop-copy-voice.spec` 扩禁词 | 会话 5 状态快照全绿；session-view 净减 |
| X-C05 | C05 会话装配层 | 纯新文件，无修订 | 装配单测覆盖 C1/C2/C3/C4/C9/C10/C12；每文件 <800 |
| X-C06 | C06 卡片注册表 | 纯新文件，无修订 | 每种 kind 组件测试；未知 kind 不渲染原始 JSON |

依赖：X-C01 → X-C02/C03/C04（并行）；X-C05 → X-C06。全部独立于 BR 线。
G-Design 关口（合并段前置）与立即段并行推进：向用户并排出示冻结原型 05 帧 + 交接包原型 5 状态，一次拍板（D-d）。

## 2. 合并段（等 BR-03 解锁；与 BR-08 合并为一张合并票 M1）

**G-Design 拍板已签认（2026-11-29）**：四条裁决与 Figma 不回写按建议通过，决议记录见[拍板材料](../design-loop/2026-11-28-g-design-session-merge/README.md) §5。以下票面按该决议落定。

**M1 · 会话页主列重构（C07+BR-08 同批文件单程序）**
- 允许文件：`P/session-view.tsx`、session 子组件、`session-transport.ts`、`session-main-column.tsx`(新)、`session-card-registry.tsx`(来自 X-C06)、`session-turn-status.tsx`(来自 X-C06)、`session-failure-card.tsx`(来自 X-C06)、inbox 来源卡、`styles-*.ts`(新增类)。
- 结构目标（G-Design 签认稿）：
  1. **壳** = 冻结原型 05 帧：主列/右栏两层、右栏 6 tabs 上限（进度/成果/资料+3）、侧聊 panel 形态、验收 8 态/估算 9 态/Playbook/审核卡走原型帧。
  2. **里** = ADR-0546 装配层：主列只经 `renderNode` 注册表渲染（X-C06）；轮次状态条替换原型过程摘要卡（裁决 2）；处理卡替换输入框，作用域选项内嵌处理卡展开区（裁决 1）；失败卡为原型缺口面的 Sage 增量（不回写 Figma）。
  3. **右栏行为叠加**（裁决 4）：原型 6 tabs 上限为壳，首个可用成果每会话一次自动打开预览（D7，用户关闭后不再自动）。
  4. **chips 让位**（裁决 3 + 修订 4）：composer 落原型输入舱形态（输入框+chips 收进弹层与人话提示条，BR-07 既有 draft→prepare-confirm→convert→context→send 控制器承载；C03 弹层成果合并进来）。
- 验收：
  - BR-08 Red/Green 全套：failed→waiting、skipped→done、10s 轮询替代 SSE 为 Red；长会话逐页可读；来源与任务入口同对象；终态/队列/控制回执正确。
  - ADR-0546 S1（默认视图 ≤5 类块）/S2（禁词门禁五状态）/S3（过程事实单处）/S5（成果自动预览每会话一次）。
  - 45 帧归属帧的逐帧验收沿 surface-map 分母登记（audit 04），验收 8 态与估算 9 态不得删帧降分母。
  - 五状态深浅色截图对照拍板稿；审批应答真机路径按修订 3 登记 Sanbao#1 补验条款。
- 停止条件：BR-03 未解锁；对端会话在途同文件；Sanbao#1 修复 ADR 未立且补验条款未登记。

M1 之后按底稿依赖展开 C08–C11（C08 处理卡、C09 成果卡、C10 右栏、C11 空态长会话），每张票叠加本票 §0 修订与 G-Design 签认稿对应裁决。

## 3. main 段（等 BR-54–65 收口 + 路由矩阵协调）

C12–C18 按底稿执行，叠加：新路由（C14 title、C15 suggestions、C16 attention）登记 `route-authority-matrix.json` + `action-authority-table.ts` 时，先与并行会话核对 BR-65 对两表的最新约束（`sourcePickAdmissionViolations` 持续加约束中）；main 侧新代码全部进 `main-session-ux-wiring.ts`，`main/index.ts` 只加挂载行（余 2 行额度）。
捎带验收：A12 desktop 侧增量（未落地入口隐藏/标注）在 C16「等你处理」侧栏票面内验收。

## 4. 每票通用验收（叠加底稿 §0.5）

- 定向 spec + `pnpm run gate`（提交前）；推送前 `pnpm run gate:full`。
- UI 票隔离实例五状态深浅色截图对照 D-d 拍板稿。
- 行数红线以 §0.1 实态为准；`styles.ts` 793 行列入每票检查。
- 没跑的验证写「未运行」及原因；mock 绿不冒充真机验收（修订 3）。

## 5. 阶段目标（带验收条件，供 loop 推进）

| 阶段 | 范围 | 出口验收 | 前置 |
| --- | --- | --- | --- |
| Phase-1 立即段 | X-C01→C02/C03/C04 并行 + X-C05→X-C06 | 6 票验收全绿 + 会话既有 spec 全绿 + gate quick 退出 0 | 无（已就绪） |
| G-Design 关口 | 设计拍板（D-d） | **已签认（2026-11-29）**：四条裁决通过、不回写 Figma；记录见[拍板材料 §5](../design-loop/2026-11-28-g-design-session-merge/README.md) | 已完成 |
| Phase-2 合并段 | M1 + C08–C11 | BR-08 + ADR-0546 S1–S5 验收；五状态截图 | BR-03 解锁 + G-Design 拍板 |
| Phase-3 main 段 | C12–C18 + A12 捎带 | 底稿各票验收 + L2 登记 + 五状态截图 | BR-54–65 收口 + 路由矩阵协调 |
| 迭代二登记 | 飞书 A01/A10 更新 + 后续波次登记 | 飞书表与 [二次分析记录](../notes/proposed/process/2026-11-28-two-iteration-second-analysis.md) D-f/D-g 一致 | 用户执行或授权代更新 |

## 6. 并行协调告知（2026-11-30 · ADR-0575）

1. **已完成独立收口（不与 M1 撞车）**：[ADR-0575](../adr/ADR-0575.md) 已完成 12 域卖家文案统一（新增 `desktop/ui/copy-catalog.ts`）与九轮视觉改造（4px 栅格、`box-shadow` 焦环、`scale(0.96)` 按压、`sageDialogEnter`、`1.5px` 图标、系统字体优先栈）。
2. **明确保留的未触碰面**：本批未修改 `session-assembly.ts`、`session-card-registry.tsx`、`session-view.tsx` 主列装配结构，也未触碰 `main/index.ts`、`route-authority-matrix.json` 与 `action-authority-table.ts`。
3. **后续 M1 与 Phase-3 协同约定**：`M1`（`C07 + BR-08`）与 `C08–C18` 实施时，新增会话 UI 文案复用 `ui/copy-catalog.ts` 与 `session-copy.ts`，新增样式遵守 4px 栅格、`box-shadow` 焦环与 `styles.ts < 800` 红线；`ADR-0575` 已占用，后续 ADR 从 `ADR-0576` 起编号。
