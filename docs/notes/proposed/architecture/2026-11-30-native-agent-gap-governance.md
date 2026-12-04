---
title: ADR-0586 Native Agent 缺口治理与基座兼容架构裁决记录
doc_type: note
lifecycle: proposed
class: architecture
status: proposed
created: 2026-11-30
owner: self
source: human+ai
---

# ADR-0586 Native Agent 缺口治理与基座兼容架构裁决记录

- 日期：2026-11-30
- 对应决策：[ADR-0586](../../../adr/ADR-0586.md)
- 优化方案：[Native Agent 缺口审计复核与处置方案](../../../plans/2026-11-30-native-agent-gap-plan.md)
- 规范文档：[Native Agent 缺口处置规格](../../../specs/2026-11-30-native-agent-gap-spec.md)
- 执行票据：[Native Agent 缺口处置票据](../../../plans/2026-11-30-native-agent-gap-tickets.md)

## Problem

原 `native-agent-gap` 提案文档（`plan` / `spec` / `tickets`）存在五类阻塞与基座不兼容风险：

1. **前置虚设阻塞**：原 `NA-00` 将本机可读的 `@deepseek-ai/dsh-*@0.2.2-rc.5` 上游运行时包列为未核实阻塞项，导致 `NA-01`、`NA-03`、`NA-09` 无法定界。本轮已通读相关包源码核实以下 6+1 项事实：
   - `dsh-agent-loop/src/agent.ts` 无内置步数/预算限制，但每步前提供 waterfall `'agent/pre-step'`（支持 `{ kind: 'reject' }`）及 `cancel({ kind: 'hook', reason })`，无须补丁上游；
   - `dsh-token-meter/src/usage-projection.ts` 在每次 `assistant/message` 与 `assistant/attempt` 实时更新 4 个互斥计数桶，[bridge-endpoints.ts](../../../../apps/sage-shell/src/host/bridge-endpoints.ts#L2053) 已暴露 `session/projections`，[session-channel-fold.ts](../../../../apps/sage-shell/src/main/session/session-channel-fold.ts#L588) 已读 `tokenUsage`；
   - `dsh-hook-protocol` 面向外部 shell 钩子，宿主回合内检查点应走原生 Cordis 拦截点或投影+取消；
   - `dsh-persona/src/index.ts` 允许在 `DEPLOYMENT_PERSONA_SUFFIX`（order `10200`）写 `suffix` 且不破坏 `prefix` 缓存，但经过严格 `{{…}}` 插值——含未注册 `{{variable}}` 会抛错；实测 [role-records.json](../../../../assets/experts/role-records.json) 试点四席当前 `suffix` 为 `34–59` 字且无 `{{}}`；
   - `dsh-system-prompt`、`dsh-timeout`/`dsh-tool-call-timeout-policy`、`dsh-llm-retry`、`dsh-compaction-basic` 参数面清晰；
   - `assets/experts/pilot-skills/` 23 项 `SKILL.md` 目前仅由构建脚本与门禁校验读取，未物化至 `$DSH_HOME/skills`（`G12` 维持暂缓）。
2. **后台遥测盲区与维度错配（`X4`/`X5`）**：全仓仅 [main/index.ts](../../../../apps/sage-shell/src/main/index.ts#L1024) 的 UI `runMonitor` 调用 `telemetry.factsFor`；[main-playbook-wiring.ts](../../../../apps/sage-shell/src/main/main-playbook-wiring.ts) 每步使用独立 `matterRef`（`playbook:<pb>:<run>:step-<n>`）且从不写 `runs.jsonl`，同时 [main-domain-wiring.ts](../../../../apps/sage-shell/src/main/main-domain-wiring.ts#L112-L140) 的 `domainEngine.dispatch` 也未覆盖。
3. **MGT 运行形态三方冲突（`X2`/`X3`）**：[seat-runtime-registry.json](../../../../assets/experts/pilot/seat-runtime-registry.json#L12) 声明 `MGT` 不可作会话，而 [runtime-authorization.json](../../../../assets/experts/runtime-authorization.json) 与 [ADR-0537](../../../adr/ADR-0537.md) 授权同权会话，[bridge-endpoints.ts](../../../../apps/sage-shell/src/host/bridge-endpoints.ts#L997) 仍按 [ADR-0432](../../../adr/ADR-0432.md) D3 拒绝 `mgt-*`，且 `domainEngine.dispatch` 也缺少阻断。
4. **静态 MCP 跨工作区越权隐患**：[runtime-capabilities-store.ts](../../../../apps/sage-shell/src/main/runtime/runtime-capabilities-store.ts#L142-L158) 启动的全局 stdio MCP 不具备 Main 会话权鉴上下文，若直接开放 `workspace` 入参会突破 [memory-recall.ts](../../../../apps/sage-shell/src/main/memory/memory-recall.ts#L6-L8) 的 `ws:<id>` 隔离策略。
5. **新近基座约束与门禁漂移**：原三文档早于或未对齐 [ADR-0579](../../../adr/ADR-0579.md)（原子写债务清空）、[ADR-0580](../../../adr/ADR-0580.md)（`DATA_FILES` 唯一字面量注册表）、[ADR-0585](../../../adr/ADR-0585.md)（已预留本机 token 告警槽与 MGT 顾问标）、`G-12` 日志规划（[架构降熵方案](../../../plans/2026-11-29-architecture-entropy-governance-plan.md) §5c）、[diagnostics-bundle.ts](../../../../apps/sage-shell/src/main/settings/diagnostics-bundle.ts#L83) 4 键封闭校验及 [evolution-verifier.ts](../../../../apps/sage-shell/src/main/knowledge/evolution-verifier.ts#L13-L20) 漏保 `docs/eval/`（`X6`）。

## Decision

经 2026-11-30 六项 `/grill-me` 决策确认并落盘 [ADR-0586](../../../adr/ADR-0586.md)（D1–D6）：

1. **D1 · 分层本机 token 上限与后台遥测补盲**：无人值守入口（Automation / Playbook / `domainEngine.dispatch`）达单日或会话/Playbook 运行前缀 `playbook:<pb>:<run>:` 上限强制拦截并启用 step 级 `tokenUsage` 调 `stop`；用户当场发送只告警并接入 `ADR-0585` 输入区告警槽；不设默认值、不读云端 Credits；`runs.jsonl` 维持 `v1` 优先读持久化 `header.agentPreset` 并补齐后台落盘；`NA-02` 估算金额可选排最后。
2. **D2 · `MGT-001`–`MGT-003` 顾问会话定性与三入口禁入（修订 `ADR-0432` D3）**：放行 Host 桥 `mgt-001..003` 会话创建；Playbook、Automation 与 `domainEngine.dispatch` 全部具名拒绝 `mgt-*`；UI 对接 `ADR-0585` 顾问标注；技能包保持为空、工具清单不变。
3. **D3 · Verifier 严格判定与 7 级降级序**：`NA-05` 改为独立行正则 `^\s*\[VERIFIER_(PASS|REJECT)\]\s*$` 并补齐前缀指令；`NA-04` 确认 7 级先丢序（电商评估→插件→记忆→知识卡→SOP→工作区规则→专家），预算含头行与标签字符，极限整条归空。
4. **D4 · 复用 `writeLog` 的本机日志、转储与 4 键导出**：`main/observability/main-logger.ts` 对齐 `G-12`（不并入 MCP stdout 与 `runtime.ts` env scrub）；启用 `crashReporter`（`uploadToServer: false`，上限 10 份）；保持 `isDiagnosticBundle()` 4 键封闭，在 `checks` 输出日志/转储清单（不含内容）。
5. **D5 · 试点评测、`suffix` 防插值保护与 MCP `global` 强锁**：沿用四席试点；`NA-07` 将 `docs/eval/` 补入 `evolution-verifier.ts` 保护；`NA-09` 由 `role-records.json` 生成 `suffix`（≤400 字且禁 `{{`/`}}`）；`NA-10` 只读 stdio MCP 强锁 `activeWorkspaceRef: null` 仅查 `global` 作用域。
6. **D6 · 闭合前置与顶层 ADR 登记**：将上游 6 项实码核实入规格 §2、取消 `NA-00` 并以 D2 闭合 `NA-D1`；登记顶层 `ADR-0586` 解除规划阻塞；各实施票开工仍按 [ADR-0015](../../../adr/ADR-0015.md) 附独立实施 ADR 与 Note。

## Alternatives considered

- **仅在回合边界拦截本机 token、不做 step 级停机**：否决。多步工具循环仍可能在单回合内耗尽 BYOK 账户。
- **扩展 `DiagnosticBundle` 顶层新字段或收窄 MGT 写工具面**：否决。前者破坏现行 4 键封闭测试与导出校验，后者超范围且需为 `ADR-0493 D20` 新增例外维护成本。
- **保留 `NA-00` 阻塞票或放任 `NA-10` 接受模型传入 `workspace` 参数**：否决。前者制造无意义阻塞，后者引入静态全局进程跨工作区数据越权风险。

## Consequences

- **正面**：消除背景遥测盲区、Playbook 计费断层、评测集防篡改盲点、MGT 三方矛盾与 MCP 越权风险；完整对齐 `ADR-0579`–`ADR-0585` 与 `G-12`；第一批四张票据（`NA-05`/`NA-06`/`NA-04`/`NA-07`）与 `NA-01`/`NA-11`/`NA-08` 解除阻塞可按排期推进。
- **边界与约束**：`NA-03` 依赖 `NA-01`、`NA-09` 依赖 `NA-08` 与四席来源条目签认、`NA-10` 依赖 `NA-04`/`NA-07`、`NA-02` 依赖托管计价裁决；触碰 `L1`/`L2`/`DATA_FILES` 的票据仍须严格串行；MGT 运行态错误码留待 `NA-11` 步骤 1 实机复现。
- **本次产出**：仅更新 `native-agent-gap` 三文档并落盘本 Note 与 `ADR-0586`，未改产品代码、未跑代码/构建/全量门禁。
