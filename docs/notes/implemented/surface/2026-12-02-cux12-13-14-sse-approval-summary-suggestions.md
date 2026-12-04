---
title: CUX-12/13/14 SSE 工具与关注提示帧、后端审批摘要投影及模型后续建议
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-02
updated: 2026-12-02
---

# CUX-12/13/14 SSE 工具与关注提示帧、后端审批摘要投影及模型后续建议

- 对应决策：[ADR-0601](../../../adr/ADR-0601.md)（承接 [ADR-0600](../../../adr/ADR-0600.md) 与 [ADR-0585](../../../adr/ADR-0585.md) `CUX-12`/`CUX-13`/`CUX-14`）
- 对应票据：[Chat UI/UX 票据](../../../plans/2026-11-30-chat-ui-ux-dynamic-surface-tickets.md)、[统一交付路线图](../../../plans/2026-12-01-sage-unified-delivery-orchestration.md)

## Problem

1. **`CUX-12`（`B1`）**：桌面端 live 会话流在回合执行期只推送助手正文增量与思考块，工具调用开始/结束及审批/澄清到达仍依赖每 `2000ms` 的后台状态轮询感知，平均感知延迟达 1–2 秒。
2. **`CUX-13`（`B2`）**：待审批卡片的 `{ action, target, scope }` 全由前端从原始 `toolName` 与 `reason` 文本推算，`main` 侧未从 `tool/call` 耐久参数中提取安全目标名与作用域并脱敏，存在路径或参数摘要缺失与脱敏口径不统一风险。
3. **`CUX-14`（`B4`）**：`SessionSuggestions` 组件虽已预制在主列，但缺少后端按回合生成的真实业务追问建议服务与 `L2` 投影只读路由 `POST /.sage/session/suggestions`，设置面板也未提供开启/关闭开关及额外用量说明（[ADR-0600](../../../adr/ADR-0600.md) 中的原型帧 `2273:2` 因本项延迟）。

## Decision

1. **`CUX-12` · `sessionStream` 轻量 SSE 工具/关注提示帧与 250ms 节流刷新**：
   - 将主进程 SSE 与建议编排收口至新建的 [session-ux-wiring.ts](../../../../apps/sage-shell/src/main/session/session-ux-wiring.ts)，替代 [main/index.ts](../../../../apps/sage-shell/src/main/index.ts) 原内联 `sessionStream`（使 `main/index.ts` 降至 `1,625 < 1,680` 行并严守 `MODULE_ROSTERS`）。
   - 将 `SessionStreamHint` 类型与纯事件推导 `collectStreamHints` 抽入 Wave 145 既有纯折叠模块 [session-channel-fold.ts](../../../../apps/sage-shell/src/main/session/session-channel-fold.ts)（使 [session-channel.ts](../../../../apps/sage-shell/src/main/session/session-channel.ts) 保持 `1,038 < 1,060` 行并向外再导出 `SessionStreamHint`）；`followLive` 收到 `tool/call`、`tool/result`、`approval/asked|ask`、`clarification/asked|ask` 或 `ask_user_question` 时发射 `{ event: 'tool', callId, name, state: 'running'|'done'|'failed' }` 或 `{ event: 'attention', kind: 'approval'|'clarification', requestId }`；旧客户端不识别的 `event` 字段由 [session-transport.ts](../../../../apps/sage-shell/src/product/app/desktop/session/session-transport.ts) `parseStreamHint` 静默忽略。
   - [session-controller.ts](../../../../apps/sage-shell/src/product/app/desktop/session/session-controller.ts) 对提示帧执行 `250ms` 节流触发 `refresh('background')`，卸载/中止时清理定时器；遵循 `C2` 原则，持久状态轮询权威结果始终覆盖临时提示，断开 SSE 时自动回退 `2000ms` 轮询。
2. **`CUX-13` · 后端 `approval-summary.ts` 摘要投影与零泄漏脱敏（`L2` 串行第 1 位）**：
   - 新建 [approval-summary.ts](../../../../apps/sage-shell/src/main/session/approval-summary.ts)，提供 `deriveApprovalSummary`、`hasSensitivePattern`、`scrubSensitiveText`：优先从 `tool/call` 耐久参数及受控工作区提取仅含 basename（剔除 `?query` / `#hash` 之后校验证照与 shell 操作符）或 URL host 的 `target`、动作动词与中文作用域，每字段严格截断至 `<= 120` 字符，彻底剥离绝对路径、shell 链操作符（`&&`/`||`/`$(`/`;`）及凭据模式（`Bearer`/`sk-`/`token=`/`password=` 等）。
   - 扩展 [approvals.ts](../../../../apps/sage-shell/src/main/session/approvals.ts)、[contracts.ts](../../../../apps/sage-shell/src/appservice/contracts.ts)（`ApprovalSummaryView` / `ApprovalCardView.summary?`）与 [session-approvals.ts](../../../../apps/sage-shell/src/product/app/desktop/session/session-approvals.ts)；[session-action-dock.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-action-dock.tsx) 优先渲染后端 `card.summary`，缺省时退回本地 `formatApprovalSummary`。
3. **`CUX-14` · `POST /.sage/session/suggestions`、工具会话隔离与设置偏好开关（`L2` 串行第 2 位）**：
   - 新建 [session-suggestions.ts](../../../../apps/sage-shell/src/main/session/session-suggestions.ts)：校验 `promptSuggestions !== false`、回合处于 `execution === 'idle' && endKind === 'completed'` 且 `request.runSeq` 匹配；按 `(matterRef, runSeq, turn)` 做 64 项内存缓存与并发去重；通过 `scratchDir` 独立工具会话执行 `session/create` + `session/prompt` + `readSessionPages`（`10s` 超时触发 `session/cancel`），通过工程禁词门禁过滤 `<= 24` 字的 `2–3` 条卖家建议；结束时读取 `session/projections`（要求 `kind === 'sequenced'`）提取 `tokenUsage` 与 `modelSelection` 并经 `recordUsage` 记入本机统计。
   - 在 [projection-read-admission.ts](../../../../apps/sage-shell/src/appservice/projection-read-admission.ts) 新增 `'session.suggestions.generate'`（总计 `21` 项读操作），在 [route-skeleton.ts](../../../../apps/sage-shell/src/appservice/route-skeleton.ts) 注册 `POST /.sage/session/suggestions` 经 `runProjectionRead` 准入，并同步更新 [route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json)（`97` 路径 / `109` 方法记录 / `17` `read-only`）、[trial-organization-policy.template.json](../../../../apps/sage-shell/config/trial-organization-policy.template.json)（`85` 授权）、[2026-10-15-fresh-root-provisioning-p0-5-t3.md](../security/2026-10-15-fresh-root-provisioning-p0-5-t3.md)（`88` 授权 / `22` 只读）及门禁自测。
   - 前端新建 [use-session-suggestions.ts](../../../../apps/sage-shell/src/product/app/desktop/session/use-session-suggestions.ts) 在 [session-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/session/session-view.tsx) 与 [page.tsx](../../../../apps/sage-shell/src/product/app/desktop/page.tsx) 接线；在 [settings-controller.ts](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-controller.ts) 补回受控 `saveGeneral` 写入并在 [settings-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx) `AppearancePane` 新增「回复后生成下一步建议」开关与「额外使用少量模型额度」透明说明。

## Alternatives considered

- **直接在 `main/index.ts` 与 `client-readout-parsers.ts`（791 行）追加实现**：会直接冲击 `1,680` / `800` 行上限与 `MODULE_ROSTERS` 花名册约束；拆入 registered 子目录模块 [session-ux-wiring.ts](../../../../apps/sage-shell/src/main/session/session-ux-wiring.ts)、[approval-summary.ts](../../../../apps/sage-shell/src/main/session/approval-summary.ts)、[session-suggestions.ts](../../../../apps/sage-shell/src/main/session/session-suggestions.ts) 及前端 [session-approvals.ts](../../../../apps/sage-shell/src/product/app/desktop/session/session-approvals.ts) / [use-session-suggestions.ts](../../../../apps/sage-shell/src/product/app/desktop/session/use-session-suggestions.ts)，热点行余量完整保留。
- **在 [session-suggestions.ts](../../../../apps/sage-shell/src/main/session/session-suggestions.ts) 仅依赖 `readSessionPages` 读取 token 用量**：测试中实证 `session/page` 仅含耐久事件而无 `snapshot.projections`，会导致 `recordUsage` 在真实运行时永远拿不到 `tokenUsage`；改以结束时补读一次 `session/projections`（`sequenced`）并保持容错降级，确保本机统计真实记账。

## Consequences

- **正交性与边界**：
  - `CUX-12` SSE hint 帧仅作节流刷新加速器，不改写耐久 fold，断线退回既有 `2000ms` 轮询。
  - `CUX-13` `approvals.read()` 的 DTO 新增 `summary`，严禁透传 `rawArgs`；`useSessionSuggestions` 关闭或未完成回合零请求，单回合最多请求一次，设置页明确告知额外消耗模型额度。
  - 诚实延迟项：`POST /.sage/session/suggestions` 已完成服务端与前端单测及构建闭环，原型帧 `2273:2` 建议气泡与真实大模型连通的实窗截图留待后续 UI/E2E 总验补充。
- **构建与单测实证**：
  - `pnpm --dir apps/sage-shell run typecheck` 与 `pnpm --dir apps/sage-shell run build`：exit 0，`desktop-bundle.js` 实测 `5,548,250` 字节（`bundle 2,017,174` B + `avatars 697,545` B + `fonts 2,756,836` B）。
  - `node --test scripts/gates/sage-route-authority.test.mjs scripts/gates/sage-policy-grant-reconcile.test.mjs scripts/gates/sage-architecture-rules.test.mjs`：全部通过（含 `sage-policy-grant-reconcile` `64 + 2 + 22` 对账）。
  - 全量 Vitest（含 [cux-phase-c-stream-approval-suggestions.spec.ts](../../../../apps/sage-shell/test/cux-phase-c-stream-approval-suggestions.spec.ts) 8 项与 [cux-phase-c-suggestions-ui.spec.tsx](../../../../apps/sage-shell/test/product-app/cux-phase-c-suggestions-ui.spec.tsx) 5 项）：`422/422` 文件、`4318 passed | 1 skipped`（`0` 失败）。
  - 全仓快速门禁 `pnpm run gate`：提交前实跑全部通过。
