---
title: B6 阶段 P2——Playbook 步骤顺序执行引擎与结果落库
doc_type: architecture
module: sage-shell
topic: orchestration-runtime-p2
status: stable
created: 2026-11-17
updated: 2026-11-17
owner: self
source: human+ai
---

# B6 阶段 P2：Playbook 步骤顺序执行引擎与结果落库（ADR-0493 D7）

- 日期：2026-11-17
- 状态：implemented（P2 顺序执行完成）
- 决策记录：[ADR-0493](../../../adr/ADR-0493.md)
- 前置阶段：[P1 读模型实现 Note](2026-11-17-b6-orchestration-runtime-p1-read-model.md)、[B6 立项 Note](../../proposed/architecture/2026-11-17-b6-orchestration-runtime-charter.md)

## Problem

`P1`（`ADR-0493 D6`）建立了 `PlaybookRunStepRecord` 步级状态契约与 `executed-collaborates / executed-handoff` 图谱执行边投影，但在发起 `playbook.run` 时，由于尚未接入步骤执行引擎，所有步骤仍保持诚实的 `unrun` 状态。`P2` 阶段需要实现 Playbook 步骤顺序执行引擎：按步校验专家引用（`expertRef`），经对应专家或默认会话通道顺序执行指令，并将每步状态（`running` → `succeeded` / `failed` / `skipped`）、产出引用（`outputRef`）、失败原因码（`reason`）与起止时间（`startedAt / endedAt`）持久化写入 `playbooks/runs.json`。

## Decision

1. **存储层顺序执行机（`playbook-store.ts`）**：
   - 在 [playbook-store.ts](../../../../apps/sage-shell/src/main/knowledge/playbook-store.ts) 的 `PlaybookStoreDeps` 中扩展可选 `validateExpertRef` 与 `executeStep` 端口，`PlaybookStore.run` 支持同步或异步（`PlaybookOutcome | Promise<PlaybookOutcome>`）返回。
   - 未注入执行器时（如纯存储测试），保持 `P1` 行为，各步骤初始化为 `unrun` 并同步返回。
   - 注入 `validateExpertRef` / `executeStep` 时，`run()` 顺序遍历 `playbook.steps`：
     - 先将当前步骤置为 `status: 'running'`、记录 `startedAt` 并原子落盘；
     - 若步骤绑定了 `expertRef`，先调用 `validateExpertRef(expertRef)`；若校验失败（如 `'expert-not-found'`），当前步骤立即落成 `status: 'failed', reason: check.reason, endedAt: now`，后续步骤全部落成 `status: 'skipped', reason: 'previous-step-failed', endedAt: now`，终止后续执行；
     - 校验通过（或 `expertRef === null` 走默认通道）后调用 `executeStep`：成功则记录 `status: 'succeeded', outputRef, endedAt: now` 并进入下一步；失败或抛错则记录 `status: 'failed', reason` 并将剩余步骤标为 `skipped`（`reason: 'previous-step-failed'`），绝不静默跳过。
2. **主进程真实通道接线（`main-playbook-wiring.ts` & `main/index.ts`）**：
   - 在 [main-playbook-wiring.ts](../../../../apps/sage-shell/src/main/main-playbook-wiring.ts) 中接入 `EXPERT_REGISTRY` 与 `readExpertDirectory(paths.root)` 联合校验 `expertRef`（同时支持内置 `AGT-*` 与自建 `USR-*` 专家），并通过 `sessionChannel.send` 顺序派发每步指令（绑定专家时注入 `[@preset:...]` 前缀，未绑定时走默认通道），将 `requestId / sessionId / itemId` 记录为 `outputRef`。
   - 在 [app-service-options.ts](../../../../apps/sage-shell/src/main/app-service-options.ts) 与 [composition.ts](../../../../apps/sage-shell/src/appservice/composition.ts) 支持异步 `playbookRun` 等待顺序执行落盘后返回。
3. **编排视图立即运行与产出展示（`orchestration-page.tsx` & `page.tsx`）**：
   - 在 [orchestration-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/orchestration-page.tsx) 与 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 为已保存 Playbook 列表行增加「立即运行」按钮，并在「最近运行记录（步级状态）」中展示已完成步骤的 `产出 <outputRef>` 与失败/跳过原因码。

## Alternatives considered

- **触发 `playbook.run` 后在后台异步跑步骤、接口立即返回全 `unrun`**：否决。`P2` 规模为顺序单次运行，等待顺序派发完成并返回完整步骤状态让调用方与自动化记录一次拿到确定性结果，且无需额外轮询器。
- **某步专家不存在时自动回退到默认通道继续执行**：否决。违反 `ADR-0493 D2` 硬约束（「`expertRef` 解析失败、专家不可用、步骤失败必须落成带原因码的步骤结果，不得静默跳过」）。

## Consequences

- 一次 Playbook 运行现在真实产出完整的步级状态记录（`succeeded` 含 `outputRef`，或 `failed` + 后续 `skipped` 含原因码），且成功步骤自动被 `graph-store.ts` 投影为 `executed-collaborates` 与 `executed-handoff` 图谱协作边。
- `test/playbook-store.spec.ts` 与 `test/product-app/desktop-orchestration-breakpoints.spec.tsx` 新增 `P2` 顺序执行、持久化回读、未知专家中断跳过与 UI 立即运行测试。
