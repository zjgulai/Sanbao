---
title: CUX-15/16/17 跨任务「等你处理」聚合、首轮专家固化与运行中插话
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-02
updated: 2026-12-02
---

# CUX-15/16/17 跨任务「等你处理」聚合、首轮专家固化与运行中插话

- 对应决策：[ADR-0602](../../../adr/ADR-0602.md)（承接 [ADR-0601](../../../adr/ADR-0601.md) 与 [ADR-0585](../../../adr/ADR-0585.md) `CUX-15`/`CUX-16`/`CUX-17`）
- 对应票据：[Chat UI/UX 票据](../../../plans/2026-11-30-chat-ui-ux-dynamic-surface-tickets.md)、[统一交付路线图](../../../plans/2026-12-01-sage-unified-delivery-orchestration.md)

## Problem

1. **`CUX-15`（`B5` + `A12`）**：多任务并行时，待审批、待澄清与中断/失败信号分散在单个会话内，侧栏缺少跨 matter 的统一待办计数与任务行语义徽标；OS 通知点击只唤起主窗，未携带 `matterRef + requestId` 深链直达对应任务的 `.sage-action-dock`。同时需验证未接通 MCP 知识库不向提示词泄漏工具名、未落地页面诚实标注「即将推出」。
2. **`CUX-16`（`B6` + `C14`）**：首轮选中专家依赖前端在发送文本前拼接 `[@preset:xxx]` 前缀，第二轮继续切换会在 `session-channel.ts` 中覆盖持久化绑定，而主列顶栏 `POST /.sage/session/title` 与侧栏 `matterAdmin.rename` 的双端同步及边界单测仍缺收口。
3. **`CUX-17`（`B7`）**：[desktop-composer.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx) 行数接近 `800` 行红线，且运行态输入非空草稿时仅有「追加到队列」，缺少并行副按钮「插话」（`mode: 'steer'`）直达下一推理步插入执行。

## Decision

1. **`CUX-15` · `GET /.sage/attention` 聚合器、侧栏「等你处理」、OS 深链与 A12 回归（`L2` 串行第 3 位）**：
   - 新增 [session-attention.ts](../../../../apps/sage-shell/src/main/session/session-attention.ts)：跨已绑定 active matter（上限 8 条、活动任务优先）实时汇聚待审批（`待确认`）、待澄清（`待回答`）与 `turn/end` 失败/中断（`没有完成`）三类真实信号，按 `approval -> clarification -> failed` 排序，在已解答或新回合发送/completed 后即时清零；并在 [local-system-runners.ts](../../../../apps/sage-shell/src/main/local-system-runners.ts) 修复实测发现的 `isAttentionSummaryView` `hasExactKeys` 键序未按字典序排列导致恒退化为 `attention-unavailable` 的缺陷。
   - 在 [contracts.ts](../../../../apps/sage-shell/src/appservice/contracts.ts)、[local-system-admission.ts](../../../../apps/sage-shell/src/appservice/local-system-admission.ts)、[composition.ts](../../../../apps/sage-shell/src/appservice/composition.ts)、[route-skeleton.ts](../../../../apps/sage-shell/src/appservice/route-skeleton.ts) 注册 `GET /.sage/attention` 走 `local-system` 准入，同步更新 [route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json)（`98` 路径 / `110` 方法记录 / `45` `local-system`）与 [sage-route-authority.mjs](../../../../scripts/gates/sage-route-authority.mjs)。
   - 扩展 [notification-delivery.ts](../../../../apps/sage-shell/src/main/notification/notification-delivery.ts)、[notification-runtime.ts](../../../../apps/sage-shell/src/main/notification/notification-runtime.ts) 与 [approval-grants.ts](../../../../apps/sage-shell/src/main/authority/approval-grants.ts) 透传 `NotificationDeepLink`（`matterRef + requestId`），在 [session-ux-wiring.ts](../../../../apps/sage-shell/src/main/session/session-ux-wiring.ts) 实现 `dispatchAttentionDeepLink` 还原并聚焦主窗与派发 `sage:attention-deeplink` 事件。
   - 前端新建 [sidebar-attention.tsx](../../../../apps/sage-shell/src/product/app/desktop/ui/sidebar-attention.tsx) 与 [use-attention-deeplink.ts](../../../../apps/sage-shell/src/product/app/desktop/session/use-attention-deeplink.ts)，接入 [desktop-sidebar-shell.tsx](../../../../apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx)（保留 `navigation` 8 项合同）、[styles-sidebar.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-sidebar.ts)（采用 `10px` / `6px` 合规尺规圆角）、[session-action-dock.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-action-dock.tsx)（`data-request-id`）与 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx)（仅在 `accountRead.auth === 'signed-in' && onboardingGate !== 'show'` 时订阅刷新，且侧栏点击与通知事件共用 `useAttentionDeepLink` post-commit 跨页/跨任务聚焦）。
   - `A12` 捎带回归实证：MCP 未连接或空工具列表时 [session-kb-context.ts](../../../../apps/sage-shell/src/main/knowledge/session-kb-context.ts) 与 [commerce-session-bridge.ts](../../../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts) 零工具名泄漏；未落地视图显示 `DESKTOP_COPY.common.comingSoon`（`即将推出`）。
2. **`CUX-16` · 结构化 `agentPreset` 首轮持久化、C11 锁定与 C14 双端标题同步（`L2` 串行第 4 位）**：
   - 扩展 `POST /.sage/session/send`（[route-skeleton.ts](../../../../apps/sage-shell/src/appservice/route-skeleton.ts) 与 [session-prompt-dispatch.ts](../../../../apps/sage-shell/src/main/session/session-prompt-dispatch.ts) 校验 `/^[a-zA-Z0-9_-]{1,128}$/` 与 `<= 4096` 字节请求体）：[session-channel.ts](../../../../apps/sage-shell/src/main/session/session-channel.ts) 新增 `ensureSessionTracked`，仅在首次创建 session 时持久化 `agentPreset`，第二轮传入不同 preset 或遗留 `[@preset:...]` 前缀时忽略切换、剥离前缀并返回既有持久化 preset（未使用 preset 时省略该字段保持兼容）。
   - 前端 [session-transport.ts](../../../../apps/sage-shell/src/product/app/desktop/session/session-transport.ts)、[session-controller.ts](../../../../apps/sage-shell/src/product/app/desktop/session/session-controller.ts)、[use-quick-start.ts](../../../../apps/sage-shell/src/product/app/desktop/composer/use-quick-start.ts) 与 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 在开篇直接发送 JSON `agentPreset` 而不再改写提示词；已建会话（`sessionId !== null`）在 [composer-expert-picker.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/composer-expert-picker.tsx)、[composer-bindings-row.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/composer-bindings-row.tsx) 与 [composer-context-extras.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/composer-context-extras.tsx) 锁定为只读并展示「专家在任务开始时确定」。
   - 在 [session-ux-wiring.ts](../../../../apps/sage-shell/src/main/session/session-ux-wiring.ts) 完成 `sessionTitle` <-> `matterAdminRename` 双端标题同步与 `*-rename-unavailable` 拒绝边界收敛。
3. **`CUX-17` · 预拆分输入舱芯片带与运行中「插话」模式切换**：
   - 将原草稿芯片栏抽离为 [composer-chip-strip.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/composer-chip-strip.tsx)（[desktop-composer.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx) 降至 `755 < 800` 行，保留 `aria-label="追加到队列"` 与 `expandSlashCommand` 锚点）。
   - 当 `executing && !paused && draft.trim() !== ''` 时，输入区在「追加到队列」左侧显示次按钮「插话」（`data-composer-action="steer"`），点击携带 `mode: 'steer'` 发送，经 [composition.ts](../../../../apps/sage-shell/src/appservice/composition.ts) `midTurnFollowup` 写入当前运行步，暂停态与空闲态不渲染；队列 `position: 'steering'` 行延续展示 `插队` 徽标与不可编辑锁。

## Alternatives considered

- **通过前端定时器轮询 `/.sage/attention`**：会在 60s 静息窗触发持续网络读取违背静息零渲染门禁；改以 `state` 结构化迁移指纹（`attentionTriggerKey`）与 `sage:attention-deeplink` 事件触发按需刷新，并在未登录/引导态关闭。
- **侧栏点击条目后在打开任务之前同步调用 `focusActionDock`**：跨任务切换时目标 Dock 尚未挂载会导致聚焦失败；改为由 `useAttentionDeepLink` 返回同一 `trigger` 函数，先切换事项或页签，待 post-commit 挂载完成后聚焦与滚动。

## Consequences

- **热文件与结构约束**：`main/index.ts` `1,655 < 1,680`、`session-channel.ts` `1,035 < 1,060`、`desktop-composer.tsx` `755 < 800`、`desktop-sidebar-shell.tsx` `709 < 800`、`page.tsx` `790 < 800`、`styles-session.ts` `104 <= 240`，全部满足门禁预算。
- **实测验证结果**：
  - `pnpm --dir apps/sage-shell run typecheck && pnpm --dir apps/sage-shell run build`：exit 0，`desktop-bundle.js` 实测 `5,559,442` 字节（`bundle 2,028,084` + `avatars 697,545` + `fonts 2,756,836`）。
  - 全量 Vitest（含新增 [cux-phase-c-attention-preset-steer.spec.ts](../../../../apps/sage-shell/test/cux-phase-c-attention-preset-steer.spec.ts) 9 项与 [cux-phase-c-attention-steer-ui.spec.tsx](../../../../apps/sage-shell/test/product-app/cux-phase-c-attention-steer-ui.spec.tsx) 5 项）：`424/424` 文件、`4332 passed | 1 skipped`（0 失败）。
  - 其余实窗真机验收（含 `2273:2` 建议气泡与通知中心实窗点击）留待后续 UI/E2E 闭环与包体瘦身 Option C 一并收口。
