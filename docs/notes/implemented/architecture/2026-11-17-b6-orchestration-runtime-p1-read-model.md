---
title: B6 阶段 P1——多专家编排步级状态与运行协作边读模型契约
doc_type: architecture
module: sage-shell
topic: orchestration-runtime-p1
status: stable
created: 2026-11-17
updated: 2026-11-17
owner: self
source: human+ai
---

# B6 阶段 P1：多专家编排步级状态与运行协作边读模型契约（ADR-0493 D6）

- 日期：2026-11-17
- 状态：implemented（P1 读模型合同完成）
- 决策记录：[ADR-0493](../../../adr/ADR-0493.md)
- 立项合同：[B6 立项 Note](../../proposed/architecture/2026-11-17-b6-orchestration-runtime-charter.md)

## Problem

`ADR-0493` 将多专家编排运行时与协作图谱读模型划分为四个独立阶段（P1 读模型合同 → P2 顺序执行 → P3 多专家并行 → P4 画布重估）。在进入 P2 执行引擎前，需要解决两个契约缺口：

1. `PlaybookRunRecord` 仅包含 `{ runRef, playbookRef, playbookName, stepCount, startedAt }`，无步骤级状态（`unrun / running / succeeded / failed / skipped`）、产出引用或原因码字段，编排视图也无法渲染运行记录中的每步状态。
2. `graph-store.ts` 的 `collaborationEdges` 仅包含 `collaborates` 与 `handoff` 两种声明级关系（来自 `matters/flow-runs.json` 与 `matters/review-reports.json`），缺少承载 Playbook 步骤真实执行事实的独立边类型，且必须防止未执行步骤（`unrun`）被误算为运行时协作边。

## Decision

1. **步级运行记录契约（`PlaybookRunStepRecord`）**：
   - 在 [contracts.ts](../../../../apps/sage-shell/src/appservice/contracts.ts) 新增 `PlaybookRunStepStatus = 'unrun' | 'running' | 'succeeded' | 'failed' | 'skipped'` 与 `PlaybookRunStepRecord`（`ordinal, instruction, expertRef, status, outputRef, reason, startedAt, endedAt`），并在 `PlaybookRunRecord` 上扩展可选 `steps?: readonly PlaybookRunStepRecord[]`（保持向后兼容）。
   - 在 [playbook-store.ts](../../../../apps/sage-shell/src/main/knowledge/playbook-store.ts) 中，`run()` 创建运行记录时将 Playbook 各步骤初始化为 `status: 'unrun'`，`outputRef/reason/startedAt/endedAt` 均为 `null`；读取既有无 `steps` 字段的历史运行记录时，按所属 Playbook 步骤回填 `status: 'unrun'`，诚实反映「仅发起记录、尚未经执行引擎运行」。
   - 在 [client.ts](../../../../apps/sage-shell/src/product/app/desktop/client/client.ts) 与 [client-readout-parsers.ts](../../../../apps/sage-shell/src/product/app/desktop/client/client-readout-parsers.ts) 新增 `DesktopPlaybookRun` / `DesktopPlaybookRunStep` 与严格解析器 `parsePlaybookRuns`。
2. **运行时执行协作边分离命名（`executed-collaborates` / `executed-handoff`）**：
   - 在 `GraphComputedEdgeKind` 中新增 `'executed-collaborates' | 'executed-handoff'`，与声明语义的 `'collaborates' | 'handoff'` 严格区分（符合 ADR-0493 D4）。
   - 在 [graph-store.ts](../../../../apps/sage-shell/src/main/knowledge/graph-store.ts) 的 `readKnowledgeGraphProjection` 中读取 `playbooks/runs.json`（90 天窗口内），仅筛选 `status === 'succeeded'` 且绑定了有效 `expertRef` 的步骤生成 `executed-collaborates`（同次运行共步成功）与 `executed-handoff`（相邻成功步骤跨专家交接），`sources` 记为 `['playbook-run']`。`status === 'unrun'` 的步骤不产生任何图谱协作边。
   - 在 [graph-directory.ts](../../../../apps/sage-shell/src/product/app/desktop/knowledge/graph-directory.ts) 与 [knowledge-graph-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/knowledge-graph-view.tsx) 支持解析与展示「运行协作」「运行交接」标签。
3. **编排视图诚实投影**：
   - 在 [orchestration-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx) 与 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 传入 `playbookRuns`，渲染「最近运行记录（步级状态）」，将每步的状态映射为用户可读标签（`未执行 / 运行中 / 已完成 / 失败 / 已跳过`）。

## Alternatives considered

- **直接复用 `collaborates` / `handoff` 边类型并靠 `sources: ['playbook-run']` 区分**：否决。违反 ADR-0493 D4 约束，且下游视图按 `edge.kind` 汇总时会把声明关系与运行实绩混为一谈。
- **在 `playbook.run` 触发时直接把所有步骤标为 `succeeded`**：否决。P1 尚未接入多专家顺序执行引擎（P2），将未执行的步骤标为完成属于伪造运行时事实（违反 P-07 与 ADR-0493 D3）。

## Consequences

- `PlaybookRunRecord` 与 `DesktopPlaybookRun` 具备完整的步级状态契约，P2 顺序执行引擎只需按步更新 `status / outputRef / reason / startedAt / endedAt` 并落盘。
- `test/playbook-store.spec.ts`、`test/graph-store.spec.ts` 与 `test/product-app/desktop-orchestration-breakpoints.spec.tsx` 覆盖了步级 `unrun` 初始化、已执行/未执行步骤的图谱边分离投影与编排视图渲染。
