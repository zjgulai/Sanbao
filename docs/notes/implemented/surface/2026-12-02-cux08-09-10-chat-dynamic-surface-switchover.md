---
title: CUX-08/09/10 Chat 动态执行面主列切换与包体预算门禁暂缓记录
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-02
updated: 2026-12-02
---

# CUX-08/09/10 Chat 动态执行面主列切换与包体预算门禁暂缓记录

- 对应决策：[ADR-0599](../../../adr/ADR-0599.md)（落实 [ADR-0585](../../../adr/ADR-0585.md) Phase B：`CUX-08`、`CUX-09`、`CUX-10`）
- 对应票据：[Chat UI/UX 票据](../../../plans/2026-11-30-chat-ui-ux-dynamic-surface-tickets.md)、[统一交付路线图](../../../plans/2026-12-01-sage-unified-delivery-orchestration.md)

## Problem

1. Wave 2B 第七、八批虽已完成 [ADR-0585](../../../adr/ADR-0585.md) Phase A 组件与状态模块预制（`CUX-01`–`07`），但 [session-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-view.tsx) 主列仍挂载 Phase A 过程输出（`SessionStageRail`、顶部 `.session-pending`、`SessionTurnStream`、`LiveProcessRow`、`TurnProcessFooter`、`ProcessResults`、`ProcessTurnDetails`、`ProcessTrajectory`），存在多处过程冗余、审批/澄清未接入输入舱、`ArtifactRail` 未自动预览首个可用成果、长会话未按 12 轮折叠与滚顶自动分页，以及旧空态提示仍停留在主界面。
2. 构建 `apps/sage-shell/lib/main/desktop-bundle.js` 实测文件体积达到 `5,538,451` 字节（其中纯前端 JS `2,007,579` 字节、内联头像 `697,545` 字节、内联字体 `2,756,836` 字节，头像与字体合计占全包 `62.4%`），继续沿用 [ADR-0592](../../../adr/ADR-0592.md) 的 `5,495,000` 字节硬阻断上限会阻塞 Phase B 交付，且真因应通过后续头像与字体资源瘦身解决。

## Decision

1. **`CUX-08` 主列统合与输入舱 / Action Dock 原位互换**：
   - 新增 [session-main-column.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-main-column.tsx)（`491` 行）与 [session-composer-slot.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-composer-slot.tsx)（`115` 行），将 [session-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-view.tsx)（收敛至 `632 < 800` 行）主列切换为 `SessionMainColumn`，通过 `assembleConversation` + `renderConversationNodes` 统一渲染 13 类对话节点，删除 `SessionStageRail`、顶部 `.session-pending` 与重复过程条块，并接线 `fetchSessionSubRuns` 与 Settling Bridge / `BR-08` 终态规范。
   - 在 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx)（`783 < 800` 行）与 [desktop-composer.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx)（`797 < 800` 行）以 `<SessionComposerSlot>` 替代静态 `<Composer>`：有待审批或待澄清时卸载 `<Composer>` 挂载 `<SessionActionDock>`（[session-action-dock.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-action-dock.tsx) 只读态禁 render 可交互选项与文本框），并在处理完成重新挂载 `<Composer>` 时同步还原草稿内容、光标选区与焦点；在 [styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts)（`747 < 800` 行）移除退场规则并合入 [styles-session.ts](../../../../apps/sage-shell/src/product/app/desktop/session/styles-session.ts)（`83 < 240` 行）。
2. **`CUX-09` 自动预览、侧聊覆层与 `CUX-10` 12 轮折叠 / 滚顶分页 / 空态激活**：
   - 在 [session-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-view.tsx) 启用 `useArtifactAutopen`（仅当 `onArtifactOpen` 存在时传入回调，首次 `ready` 成果自动打开右栏并激活预览 Tab，手动关闭后锁定不再复弹）；打通 [session-reply-actions.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-reply-actions.tsx) 与 [session-artifact-rail.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-artifact-rail.tsx) 顶入口到 `SessionSideChatDrawer` 覆层（不占 `6` Tab 名额，「带回主会话」仍经显式发送）；将技术详情折叠进 `SessionRailTechDetail`（[session-rail-tech-detail.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-rail-tech-detail.tsx)）、移除 [session-header-actions.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-header-actions.tsx) 独立「协作流程」按钮并将活动会话内 `⌘⇧G` 路由至右栏技术详情。
   - 通过 [session-scroll.ts](../../../../apps/sage-shell/src/product/app/desktop/session/session-scroll.ts) 与 [session-history-banner.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-history-banner.tsx) 实现超过 `12` 轮默认折叠（`.sage-collapsed-turn` 原位展开）、滚顶 `< 40px` 自动分页（防重入锁 + `scrollHeight` 补偿 + 游标失效无游标重读兜底）及 `SessionEmptyState`（仅读取 `EXPERT_REGISTRY` 与 `EXPERT_PRESET_BUNDLES` 真实核心技能）。
   - 新增 [cux-phase-b-main-column.spec.tsx](../../../../apps/sage-shell/test/product-app/cux-phase-b-main-column.spec.tsx)，并同步升级 [desktop-p2-gaps.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-p2-gaps.spec.tsx)、[desktop-session-scroll-policy.spec.ts](../../../../apps/sage-shell/test/product-app/desktop-session-scroll-policy.spec.ts)、[desktop-session-stage-rail.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-session-stage-rail.spec.tsx)、[desktop-session-turn-stream.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-session-turn-stream.spec.tsx)、[desktop-session-view.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-session-view.spec.tsx)、[desktop-session.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-session.spec.tsx)、[desktop-side-chats.spec.tsx](../../../../apps/sage-shell/test/product-app/desktop-side-chats.spec.tsx)、[session-copy-voice-gate.spec.tsx](../../../../apps/sage-shell/test/product-app/session-copy-voice-gate.spec.tsx) 与 [paper-tiger-waves-01-to-68.ts](../../../../apps/sage-shell/test/support/paper-tiger-waves-01-to-68.ts)。
3. **包体预算门禁暂缓与后续瘦身专项（用户决策）**：
   - 在 [build-renderer.mjs](../../../../apps/sage-shell/scripts/build-renderer.mjs) 与 [paper-tiger-waves-01-to-68.ts](../../../../apps/sage-shell/test/support/paper-tiger-waves-01-to-68.ts) 中暂时移除 `5,495,000` / `5,500,000` 字节硬阻断上限，保留 `</script` 与 `<!--` 转义安全断言及 `bundle`/`avatars`/`fonts`/`file` 分项字节输出，并在 [DESIGN.md](../../../../apps/sage-shell/DESIGN.md) 与[统一交付路线图](../../../plans/2026-12-01-sage-unified-delivery-orchestration.md) 登记后续头像（`SAGE_EXPERT_AVATARS`）与字体（`SAGE_FONT_FILES`）体积优化专项。

## Alternatives considered

- 继续硬压 48 KB 代码/文案或提前重写字体/头像打包链路：前者会扭曲 Phase B 组件完整度，后者混改静态资源构建链不属于 `CUX-08`–`10` 范围且有破坏签名/离线字体风险；用户明确裁决先行暂缓 `5,495,000` 字节硬门禁并单列后续资源瘦身专项。

## Consequences

- **已跑验证实证**：
  - `pnpm --dir apps/sage-shell run typecheck`：exit 0。
  - `pnpm --dir apps/sage-shell run build`：exit 0；输出 `desktop-bundle.js (bundle 2007579 bytes, avatars 697545 bytes, fonts 2756836 bytes, file 5538451 bytes)`。
  - `cd apps/sage-shell && node scripts/test.mjs run`：`420 passed (420)` 文件、`4302 passed | 1 skipped (4303)` 用例。
  - `pnpm --dir apps/sage-shell run test:electron`：`11 passed (11)` 探针文件、`47 passed | 1 skipped (48)` 用例。
  - `pnpm run gate`（quick）：`66/66` 通过（`objects=1367/1367`）。
  - `pnpm run gate:full`（full）：`67/67` 通过（`objects=1368/1368`；`sage-idle-render`：`productFrames=0（60s 窗口）`、`style=25 layout=7 cpu=232ms`；`sage-architecture-rules`：`560` 文件、`843` 跨层引用检查通过）。
- **诚实边界**：
  - **`Sanbao#1` 真机审批续跑未验收**：Action Dock 与状态投影组件单测全绿，真机端到端审批应答续跑须待 `Sanbao#1` 合入后再于 `CUX-11` 或专项补验。
  - **`surface-map.json` 未修改**：严格遵守 `BR-03` 锁定，暂不改写 [billing-accounts-desktop-surface-map.json](../../../specs/2026-11-26-billing-accounts-desktop-surface-map.json)，`BR-08` 45 帧实窗截图总验与包体新预算基准均留待后续批次完成。
