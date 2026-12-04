---
title: ADR-0546 会话层业务化改版的决策记录
doc_type: architecture
module: sage-shell
topic: chat-ui-business-ux
status: proposed
created: 2026-11-26
updated: 2026-11-26
owner: self
source: human+ai
---

# ADR-0546 会话层业务化改版的决策记录

- 日期：2026-11-26
- 状态：proposed（决策已接受，实施未开始）
- 决策记录：[ADR-0546](../../../adr/ADR-0546.md)
- 规格：[会话层业务化改版规格](../../../specs/2026-11-26-chat-ui-business-ux-spec.md)
- 方案：[改版方案](../../../plans/2026-11-26-chat-ui-business-ux-plan.md)
- 票据：[执行票据](../../../plans/2026-11-26-chat-ui-business-ux-tickets.md)

## Problem

会话层的主用户是跨境电商业务人员，但界面按工程视角呈现：

- 主列约 15 类块混排。过程事实在工具行、过程折叠、ProcessResults、回合尾栏、右栏轨迹重复出现。
- `desktop/session-turn-stream.tsx:33` 直接显示工具原名；已有的中文映射 `session-process.tsx:83-94` 未被使用。
- 审批卡标题是工具名，并显示 tokens 估算；处理后主列没有回执。
- 输入框底部显示模型、缓存命中率、上下文环等读数。
- 成果只在默认关闭的右栏，并与终端、档案、编排混放。
- 每轮底部显示 `endError.message` 原文；回复操作只有图标，"提炼知识卡片"实为 `/dream`。
- 跨任务没有集中的"等你处理"。

需要决定：设计依据、技术路线、后端改动边界、过程呈现、输入框、人在回路、成果、建议、右栏、跨会话待办、分波。

## Decision

见 [ADR-0546](../../../adr/ADR-0546.md) D1–D12。要点：

- 会话层以新规格与原型为依据；用户确认后再定是否回写 Figma。
- 自研装配层与卡片注册表，借 assistant-ui 契约与 Orca 交互，不引依赖。
- 允许 main 层小幅扩展，不动 pin。
- 过程一句话 + 点开看步骤；输入框四入口；处理卡替换输入框并留回执；主列成果卡 + 右栏自动预览；模型生成后续建议默认开启；右栏 4 标签；侧栏等你处理。
- W1 降噪 → W2 重构 → W3 增强。

## Alternatives considered

- 引入 assistant-ui：栈冲突（Tailwind、Radix、包体、行数门禁），语义适配绕。否决。
- 只改文案：解决不了重复与成果埋没。降级为 W1。
- 审批留在工具行：易被错过。否决。
- 规则模板建议：与内容脱节。否决。
- 独立"等你处理"页面：离开上下文。否决。

## Consequences

- 默认视图只讲业务语言，过程只说一次，拍板点不会错过，成果可见。
- W2 必须先拆大文件；W3 新 main 代码进独立 wiring 文件。
- 后续建议增加少量模型用量，设置页说明。
- 兼容契约 C1–C12 写入规格 §8，每张票据验收复核。
