---
title: 会话页 W1 重构——居中会话列、顶栏阶段导轨与 composer 状态呈现
doc_type: architecture
module: sage-shell
topic: session-page-w1-redesign
status: stable
created: 2026-11-20
updated: 2026-11-20
owner: self
source: human+ai
---

# 会话页 W1 重构（ADR-0505）

- 日期：2026-11-20
- 状态：implemented
- 决策记录：[ADR-0505](../../../adr/ADR-0505.md)
- 关联：[优化迭代计划](../../../plans/2026-11-20-sage-desktop-uiux-deep-optimization.md) W1、[页面×状态总账](../../../specs/2026-11-20-sage-page-state-ledger.md)、方向稿 `drafts/design/session-directions-2026-11-20.html`（本机草稿，未入库）

## Problem

会话页是产品主路径，但存在三类可用性问题：

1. **会话列不聚焦**：`.message-scroll` 与 `.conversation-tail` 占满 `.session-main` 全宽，长 markdown 回复在宽窗口下行宽过长；assistant 每条回复是一张带边框卡片，多回合后视觉噪声大。
2. **任务进度不可见**：用户无法一眼回答「这件事进行到哪、是否在等我」。状态标签只给当前时刻（待命/正在执行/已暂停），不表达阶段推进；待批准/待回答的事实埋在顶部待处理条里。
3. **composer 状态不可机读**：发送/排队/停止/继续四态已由 `data-composer-action` 表达，但整体状态（空闲/编辑中/提交中/运行中/受阻）没有统一呈现位，窄屏与会话列也不对齐（1360px 通栏 vs 会话内容）。

## Decision

1. **居中 780px 会话列（方向 A）**：`.message-scroll`、`.conversation-tail`、`.session-pending-scroll` 统一 `width: min(100%, 780px); margin-inline: auto`；assistant-message 去卡片化（去边框/底色/内边距），保留 `.assistant-heading` 与全部既有 class。滚动所有权、follow 逻辑、pending 条位置不变。
2. **顶栏阶段导轨（吸收方向 C）**：新组件 `session-stage-rail.tsx` 渲染六阶段「创建→证据→澄清→运行→产物→回执」。每阶段状态只由已交付投影推导：`done`=存在持久证据、`waiting`=真实 pending（批准+澄清计数入 hint）、`active`=正在执行、`error`=末轮失败或断流、`todo`=无事实。`lapsed` 是过期不是用户决定，不点亮澄清。`aria-current="step"` 优先标 waiting，其次第一个未完成阶段。
3. **composer 状态机呈现层**：`data-composer-state` 输出 `idle|editing|submitting|running|paused|blocked`（纯呈现推导，发送门禁仍是 `canSubmit`/`sendBlocked`）；推导独立为 `composer-state.ts`。`sessionColumn` 属性在会话在屏时把 composer 收窄到同一 780px 列。
4. **证据面沿用 ArtifactRail**：默认收起 + 注意力点的既有抽屉即方向 A 的「脉络抽屉」，不新建第二导航；方向 B 常驻双栏不实施。
5. **契约零破坏**：不改消息 parts、版本导航、reasoning 折叠、滚动锚定、pending/queue 尾部结构与任何既有 class/aria/data 属性。

## Alternatives considered

- **方向 B 常驻证据双栏**：信息零折叠但长会话吃宽度；证据面已由可折叠 rail 承担，常驻收益不抵成本。
- **方向 C 无右栏极简流**：丢失产物/资料/档案入口，违反 evidence-first。
- **消息 parts 穿插重排**（reasoning/工具/卡片按 turn 穿插进消息流）：投影按 turn 分组聚合而非逐消息穿插，重排会发明顺序事实；62 个既有 spec 断言当前 DOM 契约，代价远大于收益。

## Consequences

- 新增 `session-stage-rail.tsx` + `desktop-session-stage-rail.spec.tsx`（9 用例：推导纯函数 7 + 头部渲染/aria-current 2）。
- `pnpm run typecheck`、`pnpm run build` 通过；`pnpm test` 337 文件 3751 用例全绿；`pnpm run test:electron` 11 文件 47 用例全绿。paper-tiger-census 94/94（composer 状态推导独立为 `composer-state.ts` 以满足 desktop/ <800 行普查，ADR-0429 D69）。
- 预览实测（CDP 9463，重建 bundle 后重启）：试用入口→首页 composer `data-composer-state` 实测 `idle→editing` 迁移；未登录发送被门禁拒绝且草稿保留。会话视图真实回合需登录态凭证，本环境不可达——阶段导轨 DOM 契约由 jsdom spec 覆盖，视觉走查标记「待登录态复核」。
