---
title: NA-11 MGT 顾问会话全栈对齐与 NA-03 本机 token 上限实施记录
doc_type: note
lifecycle: implemented
class: architecture
created: 2026-12-01
updated: 2026-12-01
---

# NA-11 MGT 顾问会话全栈对齐与 NA-03 本机 token 上限实施记录

- 对应决策：[ADR-0593](../../../adr/ADR-0593.md)（落实 [ADR-0586](../../../adr/ADR-0586.md) D1/D2；延续修订 [ADR-0432](../../../adr/ADR-0432.md) D3）
- 对应票据：[Native Agent 缺口处置票据](../../../plans/2026-11-30-native-agent-gap-tickets.md)（`NA-11`、`NA-03`）

## Problem

1. **`NA-11`（`X3` / `G19`）**：Host [bridge-endpoints.ts](../../../../apps/sage-shell/src/host/bridge-endpoints.ts) 在 `session/create` 阶段仍按旧裁决拒绝 `mgt-001`–`003`（`bridge-agent-preset-not-session-allowed`），而无人值守执行入口（Playbook、Automation、`domainEngine.dispatch`）尚未全面拒绝 `mgt-*`，桌面会话头与专家芯片也未渲染顾问说明徽标。
2. **`NA-03`（`X5` / `G02`）**：缺少本机日/会话 token 上限存储与执行拦截；Playbook 每步生成独立 `matterRef`（`playbook:<pb>:<run>:step-<n>`）导致步骤间消费无法按轮次累计，且回合内 `tokenUsage` 增量超限时无法中止长工具循环；同时需保证用户手发永不拦截、`unavailable` 绝不拦截、不读云端 Credits 且遵守文案门禁。

## Decision

1. **`NA-11` 全栈对齐**：
   - 新建 [mgt-advisory.ts](../../../../apps/sage-shell/src/product/experts/mgt-advisory.ts) 统一识别 `mgt-*` 与别名 `天時`/`地利`/`人和` 并定义拒绝码 `mgt-advisory-only-unattended-forbidden`。
   - Host `session/create` 放行 `mgt-001`–`mgt-003` 并更新 [host-bridge-endpoints.spec.ts](../../../../apps/sage-shell/test/host-bridge-endpoints.spec.ts)。
   - [main-playbook-wiring.ts](../../../../apps/sage-shell/src/main/main-playbook-wiring.ts)、[automation-store.ts](../../../../apps/sage-shell/src/main/domain/automation-store.ts) / [automation-scheduler.ts](../../../../apps/sage-shell/src/main/domain/automation-scheduler.ts)、[main-domain-wiring.ts](../../../../apps/sage-shell/src/main/main-domain-wiring.ts) 全部拦截 MGT 无人值守执行。
   - 在 [copy-catalog.ts](../../../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts)、[reason-copy.ts](../../../../apps/sage-shell/src/product/app/desktop/ui/reason-copy.ts)、[session.ts](../../../../apps/sage-shell/src/product/app/desktop/session/session.ts)、[session-header-actions.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-header-actions.tsx)、[session-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-view.tsx)、[composer-context-extras.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/composer-context-extras.tsx)、[experts.tsx](../../../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx) 与 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 接入 `顾问 · 决策由您本人作出`（`data-mgt-advisory="true"`）。
2. **`NA-03` 本机 token 上限闭环**：
   - 注册 `observabilityTokenLimits` 与 `observabilityTokenLimitAlerts` 至 [data-files.ts](../../../../apps/sage-shell/src/persistence/data-files.ts)（`DATA_FILES` + `DATA_FILE_WRITERS`），导出 `readTelemetryRecords` 与 `totalTokensOf` 于 [run-telemetry.ts](../../../../apps/sage-shell/src/main/observability/run-telemetry.ts)，并在 [token-limit-store.ts](../../../../apps/sage-shell/src/main/observability/token-limit-store.ts) 实现零默认值读取、`playbook:<pb>:<run>:` 前缀合并、fail-open `unavailable` 与 `0600` 原子写入。
   - 接入边界拒绝与回合内 step 级 `sessionChannel.stop({ matterRef })` 于 [main-playbook-wiring.ts](../../../../apps/sage-shell/src/main/main-playbook-wiring.ts)、[automation-store.ts](../../../../apps/sage-shell/src/main/domain/automation-store.ts)、[automation-scheduler.ts](../../../../apps/sage-shell/src/main/domain/automation-scheduler.ts)、[main-domain-wiring.ts](../../../../apps/sage-shell/src/main/main-domain-wiring.ts)，以及非阻塞告警记录于 [main-session-satellites.ts](../../../../apps/sage-shell/src/main/main-session-satellites.ts) 与 [main/index.ts](../../../../apps/sage-shell/src/main/index.ts)。
   - 扩展 [contracts.ts](../../../../apps/sage-shell/src/appservice/contracts.ts)、[route-skeleton.ts](../../../../apps/sage-shell/src/appservice/route-skeleton.ts)、[app-service-verdicts.ts](../../../../apps/sage-shell/src/main/app-service-verdicts.ts)、[app-service.ts](../../../../apps/sage-shell/src/main/app-service.ts)、[app-service-options.ts](../../../../apps/sage-shell/src/main/app-service-options.ts)、[composition.ts](../../../../apps/sage-shell/src/appservice/composition.ts) 与 [sage-route-authority.mjs](../../../../scripts/gates/sage-route-authority.mjs) 支持 `POST /.sage/settings` `{ family: 'tokenLimits', patch }` 与 `GET /.sage/state` `localTokenLimits` 只读槽。
   - 桌面 UI 扩展 [client-readout-parsers.ts](../../../../apps/sage-shell/src/product/app/desktop/client/client-readout-parsers.ts)、[client.ts](../../../../apps/sage-shell/src/product/app/desktop/client/client.ts)、[settings-controller.ts](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-controller.ts)、[composer-hints.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/composer-hints.tsx)、[desktop-composer.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx) 与 [usage-billing-page.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx)，严格使用全小写 `token` 与「本机 token 上限」。

## Alternatives considered

- 新增顶层 HTTP 路由 `/ .sage/token-limits` 而非复用 `/.sage/settings` 封闭族：会引入额外 L2 路由维护成本并分散设置持久化路径，已否决。
- 在 `DesktopSessionView` 中直接展示 token 警告条：与 `session-copy-voice-gate.spec.tsx` 默认视图禁用 `token` 字样冲突，已改由 `ComposerHints` 与 `UsageBillingPage` 承载。

## Consequences

- `MGT-001`–`003` 可在交互会话正常启动并带清晰顾问边界提示，自动化/后台调度全面禁止误派发 MGT。
- Playbook/Automation/Domain 三入口具备单日/单轮本机 token 上限边界拦停与回合内 `stop` 止损，用户输入永不被本地上限拦截。
- 新增单测套件 [na11-mgt-advisory.spec.tsx](../../../../apps/sage-shell/test/na11-mgt-advisory.spec.tsx)、[na03-local-token-limits.spec.ts](../../../../apps/sage-shell/test/na03-local-token-limits.spec.ts) 与 [na03-local-token-limits-ui.spec.tsx](../../../../apps/sage-shell/test/product-app/na03-local-token-limits-ui.spec.tsx)。

## Verification

- **Red 基线**：`node apps/sage-shell/scripts/test.mjs run test/host-bridge-endpoints.spec.ts -t "CR-SB-002"` 复现 `mgt-001` 曾返回 `bridge-agent-preset-not-session-allowed`（修改后对齐 `ADR-0586` D2）。
- **Green 定向验证（收口前分批实测）**：
  - `node apps/sage-shell/scripts/test.mjs run test/na11-mgt-advisory.spec.tsx test/na03-local-token-limits.spec.ts test/product-app/na03-local-token-limits-ui.spec.tsx test/settings-routes.spec.ts test/host-bridge-endpoints.spec.ts test/product-app/desktop-copy-voice.spec.ts test/product-app/session-copy-voice-gate.spec.tsx test/product-app/desktop-notifications-usage.spec.tsx test/desktop-client.spec.ts`：9 文件 239 项全部通过。
- **全量最终验证**：见提交前终验结果记录（全量单测、构建产物 `lib/main/desktop-bundle.js <= 5,495,000` 字节、`typecheck` 与仓级门禁；真机 Electron 窗口打开 `MGT-001` 实机截图验收标注未运行）。
