---
title: N4——自动化规则行内触发绑定 Playbook 与步级运行记录联动
doc_type: architecture
module: sage-shell
topic: automation-playbook-runtime-link
status: stable
created: 2026-11-17
updated: 2026-11-17
owner: self
source: human+ai
---

# N4：自动化规则行内触发绑定 Playbook 与步级运行记录联动（ADR-0493 D11）

- 日期：2026-11-17
- 状态：implemented
- 决策记录：[ADR-0493](../../../adr/ADR-0493.md)
- 前置阶段：[N3 协作网络与编排文案收口 Note](2026-11-17-n3-expert-network-and-orchestration-copy.md)

## Problem

在 `ADR-0493 P1–P4` 落地后，Playbook 已具备完整的步级波次执行引擎与运行记录（`PlaybookRunRecord.steps`），但在「自动化」页面（`observed-pages.tsx` / `automation-runs-panel.tsx`）中：

1. 自动化定义行只显示原始 `playbookRef` 标识符，且行内操作缺少直接调用所绑定 Playbook 执行引擎（`onRunPlaybook`）的入口，用户必须滚动到底部下拉框手动二次选择同一个 Playbook。
2. 自动化页面未展示 `playbookRuns` 的步级执行统计（已完成/失败/跳过步数）与跳回编排泳道的快捷入口。

## Decision

1. **自动化定义行内绑定名称解析与一键触发（`automation-runs-panel.tsx`）**：
   - 在 [automation-runs-panel.tsx](../../../../apps/sage-shell/src/product/app/desktop/automation/automation-runs-panel.tsx) 中接收 `playbooks` 与 `onRunPlaybook`。
   - 将定义行的 `运行内容` 解析为人类可读的 `${playbook.name}（${playbookRef}）`。
   - 当定义已绑定 `playbookRef` 且 `onRunPlaybook` 可用时，在行内操作区提供「执行流程模板」按钮（`aria-label="执行流程模板 <规则名>"`），点击直接触发 `POST /.sage/playbook` `run` 并刷新台账。
2. **自动化页步级运行记录联动与泳道跳转（`observed-pages.tsx` / `page.tsx`）**：
   - 在 [observed-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx) 与 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 向 `AutomationPage` 传入 `playbookRuns`。
   - 在「运行内容 › Playbook」区块渲染 `[aria-label="自动化 Playbook 步级运行记录"]`，展示每次运行的步数与 `已完成 / 失败 / 跳过` 计数，并提供「查看泳道」按钮一键跳转至「编排视图」查看专家泳道拓扑。

## Alternatives considered

- **把 `/.sage/automation` 的 `run-now` 直接改为隐式调用 `playbookStore.run`**：否决。`automation-store` 与 `playbook-store` 在主进程是两个独立账本（`ADR-0441` / `R11`），保持各自的写入路由清晰，而在 UI 层提供明确的「执行流程模板」行内动作与步级结果联动，不破坏既有 `R11` 账本契约。

## Consequences

- 打通了「编排视图保存 Playbook → 自动化规则绑定 → 规则行内一键执行流程模板 → 当场查看步级完成统计与跳转泳道拓扑」的完整端到端用户体验。
- `test/product-app/desktop-automation-runs.spec.tsx` 新增行内触发与步级统计联动测试，57 个测试文件共 680 项测试全部通过。
