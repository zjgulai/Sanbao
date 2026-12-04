---
title: E2E-07 收件/企微闭环、MKB 回归与 SUI-10/WSX-09 实窗视觉总验记录
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-02
updated: 2026-12-02
---

# E2E-07 收件/企微闭环、MKB 回归与 SUI-10/WSX-09 实窗视觉总验记录

- 对应决策：[ADR-0598](../../../adr/ADR-0598.md)（落实 [ADR-0587](../../../adr/ADR-0587.md)、[ADR-0588](../../../adr/ADR-0588.md)、[ADR-0589](../../../adr/ADR-0589.md)、[ADR-0590](../../../adr/ADR-0590.md)）
- 对应票据：[未闭环执行票据](../../../plans/2026-12-01-unwired-features-e2e-closure-tickets.md)、[静态页 UI/UX 票据](../../../plans/2026-12-01-static-shell-uiux-mece-upgrade-tickets.md)、[工作区双视图票据](../../../plans/2026-11-30-workspace-page-ux-redesign-tickets.md)

## Problem

1. `InboxMessagesSection` 尚未把真实渠道数组传入 `InboxWakeFunnelCard`，消息也缺一键「转为新任务」与 `linkedDraftId` 持久化；企业微信「平台接入」缺少本机 Webhook 回调接线与 `webhookEndpoint` 展示。
2. `styles.ts` 内建 3 处模板插值导致 [css-comment-strip.mjs](../../../../apps/sage-shell/scripts/css-comment-strip.mjs) 跳过大段静态 CSS 压缩，使 `desktop-bundle.js` 超出 `5,495,000` 字节红线。
3. 实窗渲染截图检出两处单测未拦截的视觉缺陷：`styles-lifecycle.ts` 在 `max-width: 860px` 窄侧栏断点下被后文基础 `.sidebar-row` 层叠覆盖导致文字竖排折行，以及 `WorkspaceAdoptDialog` / `WorkspaceEditDialog` 使用的 `.sg-dialog` 缺少默认内边距与 `.sg-field` 输入框样式。

## Decision

1. **`E2E-07` 全链贯通**：扩展 [contracts.ts](../../../../apps/sage-shell/src/appservice/contracts.ts)、[route-skeleton.ts](../../../../apps/sage-shell/src/appservice/route-skeleton.ts)、[route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json)、[inbox-channel-store.ts](../../../../apps/sage-shell/src/main/inbox/inbox-channel-store.ts)、[inbox-message-store.ts](../../../../apps/sage-shell/src/main/inbox/inbox-message-store.ts)、[inbox-provider-wecom-webhook.ts](../../../../apps/sage-shell/src/main/inbox/inbox-provider-wecom-webhook.ts)、[main-inbox-wiring.ts](../../../../apps/sage-shell/src/main/main-inbox-wiring.ts)、[main-collaboration-knowledge-wiring.ts](../../../../apps/sage-shell/src/main/main-collaboration-knowledge-wiring.ts) 与 [index.ts](../../../../apps/sage-shell/src/main/index.ts)，仅向 `wecom` 开放 `webhook` 模式并用 `WECOM_APP_CREDENTIAL` 验签 loopback 回调入账；更新 [inbox-channels-section.tsx](../../../../apps/sage-shell/src/product/app/desktop/inbox/inbox-channels-section.tsx)、[inbox-messages-section.tsx](../../../../apps/sage-shell/src/product/app/desktop/inbox/inbox-messages-section.tsx)、[inbox-channels-drawer.tsx](../../../../apps/sage-shell/src/product/app/desktop/inbox/inbox-channels-drawer.tsx) 与 [matter-partition-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx)，补齐 [e2e07-inbox-wecom-funnel.spec.ts](../../../../apps/sage-shell/test/e2e07-inbox-wecom-funnel.spec.ts) 等单测。
2. **静态压缩恢复与视觉缺陷修复**：按插值边界拆段 [styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts)（`774` 行）令压缩生效（`desktop-bundle.js = 5,489,978 <= 5,495,000`）；重构 [styles-lifecycle.ts](../../../../apps/sage-shell/src/product/app/desktop/styles-lifecycle.ts) `@media (max-width: 860px)` 顺序与置顶/头像收敛，补充 [styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts) `.sg-dialog` 内边距与 [workspace-adopt-dialog.tsx](../../../../apps/sage-shell/src/product/app/desktop/workspace/workspace-adopt-dialog.tsx) / [workspace-edit-dialog.tsx](../../../../apps/sage-shell/src/product/app/desktop/workspace/workspace-edit-dialog.tsx) `.sg-field` 接线。
3. **实窗总验与文档同步**：运行 [capture-sui10-wsx09-visual.mjs](../../../../apps/sage-shell/scripts/capture-sui10-wsx09-visual.mjs)（`WSX-09` `20/20` 帧＋`SUI-10` `72` 矩阵单元/`864` 页次/`90` 设置面板检查/`6` 二级页）与 4 项 `test:electron` 全栈探针，并更新 [DESIGN.md](../../../../apps/sage-shell/DESIGN.md)、票据状态及总编排表。

## Alternatives considered

- 上调 `BUNDLE_BUDGET_BYTES` 或直接跳过窄窗口实窗截图校验：会掩盖窄屏侧栏折行与弹窗无边距问题，违背实证验收红线。

## Consequences

- `E2E-07` 与 `SUI-10` 收口完成；`WSX-09` 完成 20 帧实窗双主题像素与视觉核验（按 `BR-03` 门控约定暂不动 `surface-map.json`）；全量门禁与全部桌面测试成为提交基线。
