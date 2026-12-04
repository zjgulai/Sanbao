---
title: B6 阶段 P3——步骤依赖 DAG 声明与多专家并行波次调度
doc_type: architecture
module: sage-shell
topic: orchestration-runtime-p3
status: stable
created: 2026-11-17
updated: 2026-11-17
owner: self
source: human+ai
---

# B6 阶段 P3：步骤依赖 DAG 声明与多专家并行波次调度（ADR-0493 D8）

- 日期：2026-11-17
- 状态：implemented（P3 多专家并行完成）
- 决策记录：[ADR-0493](../../../adr/ADR-0493.md)
- 前置阶段：[P1 读模型实现 Note](2026-11-17-b6-orchestration-runtime-p1-read-model.md)、[P2 顺序执行实现 Note](2026-11-17-b6-orchestration-runtime-p2-sequential-execution.md)、[B6 立项 Note](../../proposed/architecture/2026-11-17-b6-orchestration-runtime-charter.md)

## Problem

`P2`（`ADR-0493 D7`）交付了 Playbook 步骤顺序执行引擎，但多位专家协作时往往存在独立无依赖的并行分支（如同时采集欧洲站价格与核查欧盟合规）以及等待多分支汇聚的下游步骤。若仅按数组下标顺序串行执行，既无法并发调用多位专家，也会导致知识图谱 `executed-handoff` 在本来并行的步骤之间产生虚假的顺序交接边。

## Decision

1. **步骤前置依赖声明（`dependsOn?: readonly number[]`）**：
   - 在 [contracts.ts](../../../../apps/sage-shell/src/appservice/contracts.ts) 的 `PlaybookStep` 与 `PlaybookRunStepRecord`、以及 [client.ts](../../../../apps/sage-shell/src/product/app/desktop/client/client.ts) / [client-readout-parsers.ts](../../../../apps/sage-shell/src/product/app/desktop/client/client-readout-parsers.ts) 中扩展可选字段 `dependsOn?: readonly number[]`。
   - 向后兼容语义：未声明 `dependsOn` 时默认依赖前一步 `[ordinal - 1]`（保持 `P2` 顺序语义）；声明 `dependsOn: []` 表示无前置依赖（从第 1 波次并行启动）；声明 `dependsOn: [1, 2]` 表示等待步骤 1 和步骤 2 均 `succeeded` 后启动。
   - 在 [playbook-store.ts](../../../../apps/sage-shell/src/main/knowledge/playbook-store.ts) 的 `parseSteps` 中执行严格 DAG 拓扑校验：每个依赖编号必须是严格小于当前 `ordinal` 的正整数（`1 <= dep < ordinal`），从保存入口根除自环、环路与越界引用（违者返回 `invalid-playbook-steps`）。
2. **多专家拓扑波次并行调度器（`runWave`）**：
   - 在 [playbook-store.ts](../../../../apps/sage-shell/src/main/knowledge/playbook-store.ts) 中实现统一波次调度器：每轮波次先将前置依赖已 `failed` 或 `skipped` 的未执行步骤级联标记为 `status: 'skipped'`（`reason: 'previous-step-failed'`），再收集所有前置依赖均已 `succeeded` 的就绪步骤，同步置为 `running` 并通过 `Promise.all` 并发调用 `executeStep`。
   - 在 [main-playbook-wiring.ts](../../../../apps/sage-shell/src/main/main-playbook-wiring.ts) 中将会话通道键细化为 `playbook:${playbookRef}:${runRef}:step-${ordinal}`，使同一波次的不同步骤拥有独立会话上下文，互不排队阻塞。
3. **图谱 DAG 交接边精确投影（`graph-store.ts`）**：
   - 在 [graph-store.ts](../../../../apps/sage-shell/src/main/knowledge/graph-store.ts) 的 `readKnowledgeGraphProjection` 中，按步骤的 `dependsOn`（未声明时回退为 `[ordinal - 1]`）计算 `executed-handoff`：并行无依赖步骤（`dependsOn: []`）之间只产生双向 `executed-collaborates` 而不伪造交接边，汇聚步骤则从其所有已成功的前置依赖专家生成有向 `executed-handoff`。
4. **编排视图依赖配置与展示（`orchestration-page.tsx`）**：
   - 在 [orchestration-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx) 为步骤 2+ 提供依赖关系选择器（顺承上一步 / 无前置依赖并行启动 / 汇聚全部前序 / 指定单步依赖），并在已保存列表与运行记录中展示 `[∥并行]` 与 `[依赖#...]` 标签。

## Alternatives considered

- **允许任意拓扑图（包括向后引用 `dep > ordinal`）并在运行时做环检测**：否决。Playbook 步骤天然按书写顺序排列，要求依赖前序步骤（`dep < ordinal`）在表达任意有向无环图（DAG）的同时，无需复杂的运行时 Tarjan/Kahn 环检测。
- **共享同一个 `matterRef` 并发调用 `sessionChannel.send`**：否决。同一 `matterRef` 下的并发发送会被会话通道转入队列串行化，按 `step-${ordinal}` 隔离后才能实现真正的多专家并发回合。

## Consequences

- `ADR-0493` 的 `P1`（读模型契约）、`P2`（顺序执行）与 `P3`（多专家并行与图谱执行边投影）全部闭环落地，为 `P4`（泳道画布重估）提供了完整的运行时与读模型事实。
- `test/playbook-store.spec.ts`、`test/graph-store.spec.ts` 与 `test/product-app/desktop-orchestration-breakpoints.spec.tsx` 新增并发度（`maxConcurrent === 2`）、非法依赖拒绝、DAG 图谱交接边投影与 UI 依赖选择测试。
