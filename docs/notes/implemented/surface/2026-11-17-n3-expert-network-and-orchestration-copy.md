---
title: N3——专家协作网络真图谱协作边接入与编排视图文案收口
doc_type: architecture
module: sage-shell
topic: expert-network-and-orchestration-copy
status: stable
created: 2026-11-17
updated: 2026-11-17
owner: self
source: human+ai
---

# N3：专家协作网络真图谱协作边接入与编排视图文案收口（ADR-0493 D10）

- 日期：2026-11-17
- 状态：implemented
- 决策记录：[ADR-0493](../../../adr/ADR-0493.md)
- 前置阶段：[P4 泳道画布实现 Note](2026-11-17-b6-orchestration-runtime-p4-swimlane-canvas.md)

## Problem

在 `ADR-0493 P1–P4`（`D6–D9`）完成后，存在两处界面与读模型事实未对齐的尾巴：

1. [expert-teams-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/expert-teams-page.tsx) 的 `ExpertNetworkPage`（帧 29）仍只渲染注册表静态分组，未消费 `/.sage/knowledge/graph` 已经产出的运行时协作边（`executed-collaborates` / `executed-handoff`）与事项声明协作边（`collaborates` / `handoff`）。
2. [orchestration-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx) 的顶部提示与底部「现在可以做什么 / 还需要什么」仍保留 `P1` 之前的旧话术（「Playbook 运行目前只产生运行记录，不逐步执行步骤」），未反映已落地的步骤依赖 DAG、波次并发执行与专家泳道拓扑图。

## Decision

1. **专家协作网络接入真图谱协作边（`expert-teams-page.tsx`）**：
   - 在 `ExpertNetworkPage` 中调用 `fetchKnowledgeGraph()` 读取 `/.sage/knowledge/graph`，新增「运行时与事项协作记录」区块（`[aria-label="运行时与事项协作记录"]`）。
   - 严格区分四类协作边标签：`运行交接`（`executed-handoff`）、`运行协作`（`executed-collaborates`）、`声明交接`（`handoff`）、`声明协作`（`collaborates`），展示起点与终点专家、累计次数与数据来源（`playbook-run` / `flow-run` / `review-report`）；无协作边时显示诚实空态说明，同时保留下方注册表经营域组织关系的边界说明。
2. **编排视图状态与能力说明对齐（`orchestration-page.tsx`）**：
   - 当存在 `playbookRuns` 时，顶部状态栏直接报告已读取的运行记录条数与下方泳道拓扑展示；无运行记录时，保留诚实说明并告知下方支持配置步骤依赖（DAG）与运行。
   - 更新底部「现在可以做什么」与「还需要什么」，如实列出已支持的按步绑定专家、配置前置依赖（顺承 / 并行启动 / 汇聚前序）、波次执行与 SVG 专家泳道拓扑图，并将待办项收敛为画布拖拽编辑、单步原地重试与定时无人值守触发。

## Alternatives considered

- **把运行时协作边直接混入下方「经营域」静态列表**：否决。组织归属（注册表静态字段）与运行时交接/共步（90 天窗口内的动态执行与评审事实）是不同维度的事实，混排会破坏 `ADR-0493 D4` 的语义分离。

## Consequences

- `B6` 画布与协作相关的三个界面（编排视图、知识图谱、专家协作网络）全部完成真实读模型消费与诚实文案对齐。
- `test/product-app/desktop-expert-teams.spec.tsx` 新增 `ExpertNetworkPage` 读取 `/.sage/knowledge/graph` 渲染 `executed-handoff` 边的测试，57 个测试文件共 679 项测试全绿。
