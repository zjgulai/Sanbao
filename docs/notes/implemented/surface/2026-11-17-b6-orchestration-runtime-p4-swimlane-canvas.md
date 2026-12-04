---
title: B6 阶段 P4——画布依赖重评与零依赖确定性 SVG 专家泳道拓扑视图
doc_type: architecture
module: sage-shell
topic: orchestration-runtime-p4
status: stable
created: 2026-11-17
updated: 2026-11-17
owner: self
source: human+ai
---

# B6 阶段 P4：画布依赖重评与零依赖确定性 SVG 专家泳道拓扑视图（ADR-0493 D9）

- 日期：2026-11-17
- 状态：implemented（P4 画布重估与泳道视图完成，B6 全四阶段收官）
- 决策记录：[ADR-0493](../../../adr/ADR-0493.md)
- 前置阶段：[P1 读模型实现 Note](../architecture/2026-11-17-b6-orchestration-runtime-p1-read-model.md)、[P2 顺序执行实现 Note](../architecture/2026-11-17-b6-orchestration-runtime-p2-sequential-execution.md)、[P3 多专家并行实现 Note](../architecture/2026-11-17-b6-orchestration-runtime-p3-parallel-dag.md)、[B6 画布准入评估](../../proposed/surface/2026-11-16-b6-canvas-admission.md)

## Problem

在 `P1–P3`（`ADR-0493 D6–D8`）交付了步级状态契约、顺序执行引擎、步骤依赖 `dependsOn` 声明与拓扑波次并发调度后，需要按 `ADR-0493 D3` 阶段门完成 `P4 画布重估`：

1. 重新评估是否需要准入第三方库 `@xyflow/react`（约 3 MB 解压依赖）；
2. 将已保存 Playbook 的步骤依赖 DAG 与真实运行记录（`PlaybookRunRecord.steps`）可视化为按专家分行的泳道拓扑视图，同时在无运行时与定义数据时保持诚实空态。

## Decision

1. **`@xyflow/react` 依赖准入重评结论——不引入第三方依赖，采用零依赖确定性 SVG 渲染**：
   - 编排泳道拓扑具有二维确定性网格结构：纵轴（Y）为各负责专家泳道（或默认通道），横轴（X）为按 `dependsOn` 拓扑深度计算的执行波次列（`waveIndex = 0 .. maxWave`）。
   - 与 `KnowledgeGraphView` 保持同一工程原则：使用原生确定性手写 SVG（`buildSwimlaneLayout` + 三次贝塞尔依赖连线 `M x1 y1 C cx y1, cx y2, x2 y2`），仅约 95 行代码即可完整呈现专家泳道、波次列、步骤状态卡片、产出回执与 DAG 依赖边，零第三方依赖膨胀、零供应链新增审计面，`package.json` 保持不变。
2. **真实数据驱动的专家泳道与 DAG 拓扑画布（`orchestration-page.tsx`）**：
   - 在 [orchestration-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx) 新增 `buildSwimlaneLayout(steps)` 与 `[aria-label="编排泳道画布"]` 区域：
     - 当既无已保存 `playbooks` 也无 `playbookRuns` 时，不渲染空白伪画布（守住诚实空态契约）；
     - 当存在 `playbookRuns` 或 `playbooks` 时，渲染专家泳道行、按拓扑波次排列的步骤卡片（含 `#序号`、指令摘要、状态文本、`outputRef` 或失败 `reason`）以及跨波次/跨专家的三次贝塞尔依赖连线，并提供下拉切换查看不同运行记录或 Playbook 定义。

## Alternatives considered

- **准入 `@xyflow/react` 绘制泳道**：否决。泳道行列完全由（专家通道 × 拓扑波次深度）唯一确定，无需自由拖拽物理引擎或小地图控件；引入 3 MB 第三方依赖违反最小完整实现原则。
- **在无 Playbook 且无运行记录时渲染示例假泳道**：否决。违反 `ADR-0448` 与 `ADR-0493 D3` 诚实空态硬约束。

## Consequences

- `ADR-0493`（B6 多专家编排运行时与协作图谱读模型）的 `P1 → P2 → P3 → P4` 全四阶段全部完成并闭环验收。
- `test/product-app/desktop-orchestration-breakpoints.spec.tsx` 验证了空态不画假泳道与有数据时的 SVG 专家泳道拓扑渲染。
