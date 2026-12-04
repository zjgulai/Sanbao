---
title: E2E-11/13 手机审批桥局域网与真 QR、通知去重与门控显隐、Bucket E 清理及四项快捷键实装
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-02
updated: 2026-12-02
---

# E2E-11/13 手机审批桥局域网与真 QR、通知去重与门控显隐、Bucket E 清理及四项快捷键实装

- 对应决策：[ADR-0604](../../../adr/ADR-0604.md)（承接 [ADR-0603](../../../adr/ADR-0603.md) 与 [ADR-0590](../../../adr/ADR-0590.md) `E2E-11`/`E2E-13`）
- 对应票据：[全页面断链闭环票据](../../../plans/2026-12-01-unwired-features-e2e-closure-tickets.md)、[统一交付路线图](../../../plans/2026-12-01-sage-unified-delivery-orchestration.md)

## Problem

1. **`E2E-11`（A11 手机审批桥与孤儿页面）**：[mobile-approval-bridge.ts](../../../../apps/sage-shell/src/main/session/mobile-approval-bridge.ts) 仅绑定 `127.0.0.1` 且未向外投影真实配对 `url`/`expiresAt`/LAN 状态；[settings-sandbox-companions-pane.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-sandbox-companions-pane.tsx) 仍绘制 5×5 不可扫码伪图，孤儿 `mobile-page.tsx` 与 dead `.mobile-*` 样式亦滞留仓内。
2. **`E2E-11`（A12 通知去重读 + D04 门控收敛）**：[notification-center-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/inbox/notification-center-page.tsx) 挂载与写回后仍独立重复拉取 `/.sage/state`；[settings-notifications-pane.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-notifications-pane.tsx)、[enterprise-pane.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/enterprise-pane.tsx)、[usage-compact-status.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/usage-compact-status.tsx) 与 [settings-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx) 的未接通开关/卡片仍散落手写 `即将推出` 文案而未接入统一 [feature-gate.ts](../../../../apps/sage-shell/src/product/feature-gate.ts)。
3. **`E2E-11`（Bucket E `E01`–`E05` 精准清理）**：[main/index.ts](../../../../apps/sage-shell/src/main/index.ts) 每轮同步读取无消费的 `settingsLeaves`（`settings-leaves.ts`）；[settings-observed.ts](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-observed.ts) 安全页 2 行状态仍标注过时「即将推出」；[experts.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx) 遗留 `<li className="expert-create-card" hidden>`，[monitor-and-search-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx) 保留僵尸 `智能体` Tab 与文稿残留；[edit-drafts.ts](../../../../apps/sage-shell/src/main/session/edit-drafts.ts) 与 [matter-admin.ts](../../../../apps/sage-shell/src/main/matter/matter-admin.ts) 保留过时注释。
4. **`E2E-13`（A13 四项快捷键对齐）**：[settings-observed.ts](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-observed.ts) 已声明输入框 `@`/`#` 与收件行 `E`/`#`，但 [desktop-composer.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx)、[inbox-messages-section.tsx](../../../../apps/sage-shell/src/product/app/desktop/inbox/inbox-messages-section.tsx) 与 [matter-partition-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx) 尚未实装键盘与 IME/焦点护栏。

## Decision

1. **`E2E-11`（A11）· 手机审批桥局域网 opt-in 与 ISO/IEC 18004 QR 实装**：
   - 新增零依赖共享模块 [qr-encoder.ts](../../../../apps/sage-shell/src/product/qr-encoder.ts)（`462` 行，含 `encodeQrMatrix`/`encodeQrPathData`/`encodeQrSvg`），并将 [qr-svg.ts](../../../../apps/sage-shell/src/main/session/qr-svg.ts) 改为 re-export，避免主/渲染层重复实现且遵守 `product/app/` 无 `dangerouslySetInnerHTML` 纯 React `<svg>` 渲染。
   - 扩展 [runtime-capabilities-store.ts](../../../../apps/sage-shell/src/main/runtime/runtime-capabilities-store.ts)、[mobile-approval-bridge.ts](../../../../apps/sage-shell/src/main/session/mobile-approval-bridge.ts)、[contracts.ts](../../../../apps/sage-shell/src/appservice/contracts.ts)、[route-skeleton.ts](../../../../apps/sage-shell/src/appservice/route-skeleton.ts)、[knowledge-store.ts](../../../../apps/sage-shell/src/main/knowledge/knowledge-store.ts)、[app-service-options.ts](../../../../apps/sage-shell/src/main/app-service-options.ts)、[app-service-verdicts.ts](../../../../apps/sage-shell/src/main/app-service-verdicts.ts)、[app-service.ts](../../../../apps/sage-shell/src/main/app-service.ts)、[main-collaboration-knowledge-wiring.ts](../../../../apps/sage-shell/src/main/main-collaboration-knowledge-wiring.ts) 与 [main/index.ts](../../../../apps/sage-shell/src/main/index.ts)：支持 `mobilePairingAllowLan` 动态绑定网卡并回传 `{ pairing: { url, expiresAt, lanEnabled } }`；在 `runtimeCapabilities()` 解构调用 `readMobileBridgeStatus()` 投影 `pairingAllowLan`/`pairingUrl`/`pairingLanEnabled`/`pairingQrSvg`；同步拆出 [client-runtime-parser.ts](../../../../apps/sage-shell/src/product/app/desktop/client/client-runtime-parser.ts)（`52` 行）使 [client.ts](../../../../apps/sage-shell/src/product/app/desktop/client/client.ts) 保持 `766 < 800` 行。
   - 在 [settings-sandbox-companions-pane.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-sandbox-companions-pane.tsx) 接入真实 `<svg>` QR 矩阵、局域网 `允许局域网手机访问` 复选框及 `pairingUrl`/`pairingExpiresAt`/LAN 可达状态展示；彻底删除 `mobile-page.tsx` 及 [styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts) 中 `.mobile-page`/`.mobile-header`/`.mobile-card`/`.mobile-switch-row` 死选择器（`744 < 800` 行）。
2. **`E2E-11`（A12 + D04）· 通知中心去重读与集中门控收敛**：
   - 修改 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx)（保持 `780 < 800` 行）向 `<NotificationCenterPage>` 透传 `notifications` 与 `onRefresh`；[notification-center-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/inbox/notification-center-page.tsx) 在收到注入 `notifications` 时零发起 `/.sage/state` 请求（写操作后回调 `onRefresh?.()`），仅当 `notifications === undefined` 时保留 `load()` 回退以兼容独立组件单测。
   - 统一在 [settings-notifications-pane.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-notifications-pane.tsx)（`notifications.email` 且禁用未接通复选框）、[enterprise-pane.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/enterprise-pane.tsx)（`enterprise.admin-panes`）、[usage-compact-status.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/usage-compact-status.tsx)（`billing.cloud-quota`）与 [settings-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx)（`660 < 800` 行，`billing.cloud-quota`/`app.auto-updater` 与 `<p role="status">` 之后的 `i18n.english-pack`）接入 `<FeatureGateNotice>`。
3. **`E2E-11`（Bucket E `E01`–`E05`）· 五项精准清理**：
   - 验证 [mcp-form.tsx](../../../../apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx) 零 `SSE` 传输选项；移除 [main/index.ts](../../../../apps/sage-shell/src/main/index.ts) 的 `listSettingsLeaves` 导入与 `settingsLeaves` 槽轮询并删除 `settings-leaves.ts` 与 `settings-leaves.spec.ts`（[main/index.ts](../../../../apps/sage-shell/src/main/index.ts) 降至 `1,643 < 1,680` 行）；在 [settings-observed.ts](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-observed.ts) 与 [settings-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx) 增设 `stateLabel` 将「敏感信息检查」「写操作确认」诚实标为 `已默认开启`；移除 [experts.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx) `<li className="expert-create-card" hidden>` 与 [monitor-and-search-pages.tsx](../../../../apps/sage-shell/src/product/app/desktop/knowledge/monitor-and-search-pages.tsx)（`769 < 800` 行）中僵尸 `智能体` Tab；更新 [edit-drafts.ts](../../../../apps/sage-shell/src/main/session/edit-drafts.ts) 与 [matter-admin.ts](../../../../apps/sage-shell/src/main/matter/matter-admin.ts) 过时注释。
4. **`E2E-13`（A13）· 快捷键 `@` / `#` / `E` / `#` 实装与 IME 护栏**：
   - 新增 [keyboard-guards.ts](../../../../apps/sage-shell/src/product/app/desktop/ui/keyboard-guards.ts)（`21` 行，提供 `isEditableKeyTarget` 与 `shouldIgnoreRowShortcut`）。
   - 修改 [desktop-composer.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx)（`769 < 800` 行）：严格校验 `isComposing`、`keyCode === 229` 及修饰键后，于词首边界按 `@` 打开专家卡、`#` 打开资料卡。
   - 修改 [inbox-messages-section.tsx](../../../../apps/sage-shell/src/product/app/desktop/inbox/inbox-messages-section.tsx) 与 [matter-partition-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx)：为消息卡与行动项行补充 `tabIndex={0}`、`E` 交给专家/打开详情与 `#` 标已读/可撤销临时忽略，严格避开可编辑目标与组合输入。

## Alternatives considered

- **在 `knowledgeCreate` 对所有请求类型统一改为返回 `Promise`**：会导致既有同步测试 [skill-install.spec.ts](../../../../apps/sage-shell/test/skill-install.spec.ts) 调用契约断裂；改为仅在 `request.kind === 'runtime-capabilities-update'` 分支返回 `Promise` 并由 [app-service.ts](../../../../apps/sage-shell/src/main/app-service.ts) `await` 消费，兼顾异步桥重启与旧契约兼容。
- **在 `NotificationCenterPage` 删除独立 `fetch('/.sage/state')` 兜底**：会破坏单独渲染 `<NotificationCenterPage>` 的既有测试；改为以 `notifications === undefined` 区分容器注入模式与独立测试模式，在真机壳内实现零重复拉取。
- **直接删改 `route-authority-matrix.json` 调整权限或放宽 `800` 行测试断言**：通过同步抽离 [client-runtime-parser.ts](../../../../apps/sage-shell/src/product/app/desktop/client/client-runtime-parser.ts) 并复用既有 `knowledge/bases` 更新端点，零改动 `L2` 路由矩阵即可闭环。

## Consequences

- **热点与架构边界**：零修改 [route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json)（维持 `98` 路径 / `110` 记录 / `45` `local-system`）；文件行数全部严格达标：`main/index.ts` `1,643 < 1,680`、`page.tsx` `780 < 800`、`desktop-composer.tsx` `769 < 800`、`monitor-and-search-pages.tsx` `769 < 800`、`settings-view.tsx` `660 < 800`、`styles.ts` `744 < 800`、`client.ts` `766 < 800`、`qr-encoder.ts` `462 < 800`、`client-runtime-parser.ts` `52 < 800`、`keyboard-guards.ts` `21 < 800`。
- **实测验证结果**：
  - `pnpm --dir apps/sage-shell run typecheck && pnpm --dir apps/sage-shell run build`：exit `0`；`desktop-bundle.js` 实测 `5,584,900` 字节（`bundle 2,052,746` + `avatars 697,545` + `fonts 2,756,836`）。
  - 全量 Vitest（含新增 [e2e11-13-cleanup-shortcuts.spec.ts](../../../../apps/sage-shell/test/e2e11-13-cleanup-shortcuts.spec.ts) `3/3` 与 [e2e11-13-ui.spec.tsx](../../../../apps/sage-shell/test/product-app/e2e11-13-ui.spec.tsx) `6/6`）：`427/427` 文件、`4,342 passed | 1 skipped`（`4,343` 总用例，耗时 `66.35s`，`0` 失败）。
- **后续排期**：下一批进入 Wave 2E Batch 7（`E2E-12`），后续完成 Wave 2F（`NA-08`–`10` + `E2E-14`）后执行包体头像与字体瘦身 Option C。
