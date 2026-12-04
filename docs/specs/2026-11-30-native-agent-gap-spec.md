---
title: Native Agent 缺口处置规格：基座实证、基座兼容合同与验收标准
doc_type: architecture
module: sage-shell
topic: native-agent-gap
status: stable
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# Native Agent 缺口处置规格

- 状态：stable（核心架构裁决已于 2026-11-30 签认，见 [ADR-0586](../adr/ADR-0586.md)；产品代码未改）。
- 决策：[ADR-0586](../adr/ADR-0586.md)，[决策记录](../notes/proposed/architecture/2026-11-30-native-agent-gap-governance.md)。
- 方案：[Native Agent 缺口审计复核与处置方案](../plans/2026-11-30-native-agent-gap-plan.md)。
- 票据：[Native Agent 缺口处置票据](../plans/2026-11-30-native-agent-gap-tickets.md)。
- 协同基线：HEAD `18dabe8b7`（含 [ADR-0579](../adr/ADR-0579.md)、[ADR-0580](../adr/ADR-0580.md)、[ADR-0585](../adr/ADR-0585.md)）；`@deepseek-ai/dsh-*@0.2.2-rc.5`；协同 [Chat-UI/UX 规格](2026-11-30-chat-ui-ux-dynamic-surface-spec.md)（引用本规格 `§5.3` 与 `§5.10`）。

## 1. 术语

| 术语 | 含义 |
| --- | --- |
| 审计项 | 仓外审计底稿中的 G01–G22 |
| 活动票据 | 本规格的 NA-01–NA-11（原 NA-00 已归档于 §2，原 NA-D1 已由 ADR-0586 D2 闭合） |
| 运行时包 | 本机 `apps/sage-shell/seed/node_modules/@deepseek-ai/*` 中已安装的上游包（`0.2.2-rc.5`） |
| 尾部上下文条 | 发送前追加到用户消息尾部的 `<sage_context_bar>`（[ADR-0520](../adr/ADR-0520.md)） |
| 试点席位 | `AGT-001`、`AGT-008`、`AGT-005`、`AGT-045`（[ADR-0432](../adr/ADR-0432.md) 的四席试点） |
| 本机 token 上限 | 用户为本机设置的 token 消耗上限。它不是 Credits 额度 |
| 顾问会话 | 只提供分析与建议的 `MGT-001`–`MGT-003` 会话。不得作为 Playbook 执行者、Verifier、自动化或 Domain 派发目标 |
| 角色契约 | 写入 `persona.suffix` 的、受字符上限与模板防误伤约束的岗位交付物与边界文本 |
| 无人值守入口 | 不由用户当场发送触发的回合：Automation 调度执行、Playbook 步骤发送、`domainEngine.dispatch` |
| 归因 | 一条遥测记录能指出它属于哪个 `agentPreset` |
| unavailable | 读数无法取得。不等于 0，不等于空 |

---

## 2. 已核实的上游运行时实码证据台账（`0.2.2-rc.5`，取代原 `NA-00`）

读取位置：本机 `apps/sage-shell/seed/node_modules/@deepseek-ai/`（`0.2.2-rc.5` 源码 `src/*.ts` 与构建 `lib/*`；该目录不入库，路径仅以行内代码标注）。

| 检查项 | 实码证据与精确位置 | 架构结论 |
| --- | --- | --- |
| **1. Agent loop 步数/预算上限与中止机制** | 通读 `dsh-agent-loop/src/agent.ts`（L1–L751）：`ReactLoopAgent.step` 仅在 `prepareRequest` / `llm.stream` / `tools.execute` 循环推进（L350–L407, L441–L616），**无** `maxSteps`、`maxIterations` 或预算检查；config 仅含 `maxParallelToolCalls` 与 `maxTokens`。关键拦截点：每步前触发 waterfall 事件 `'agent/pre-step'`（L302–L317），返回 `{ kind: 'reject' }` 即收口 `turn/end` 为 `blocked`（L354–L356）；`cancel(cause)`（L192–L202）支持 `{ kind: 'hook', reason }`（L103–L104）并以 `turn/end` `aborted` 收口 | 上游 loop 无预算机制，但 Host 侧已有完整可合法中止回合的 `'agent/pre-step'` 与 `cancel({ kind: 'hook' })` 原生钩子，**禁止改动上游包** |
| **2. `token-meter` step 级更新时机与投影读取** | `dsh-token-meter/src/usage-projection.ts`（L111–L144）：`tokenUsageProjectionDefinition` 在每个 `assistant/message` 与 `assistant/attempt` 事件时立即更新 `totals`（`uncachedInputTokens` / `outputTokens` / `cacheReadTokens` / `cacheWriteTokens`，`llm/retry-started` 重开替换槽防止重复计入）。`dsh-token-meter/src/turn-usage.ts`（L13–L27）与 `src/index.ts`（L57–L62）证实上述 4 桶互斥且不含 `reasoningTokens`。[bridge-endpoints.ts](../../apps/sage-shell/src/host/bridge-endpoints.ts#L2053) 已暴露 `session/projections`，[session-channel-fold.ts](../../apps/sage-shell/src/main/session/session-channel-fold.ts#L588) 已读取 `frame.projections.tokenUsage`。另 `dsh-token-meter/src/route-pricing.ts` 仅负责图片/文件 token 估算，无美元/人民币价率 | `tokenUsage` 在每次 step 结算（即每个工具调用前后、模型回复结束后）实时推进；无人值守 `NA-03` 可在每次 `agent/pre-step` 或 `session/follow` 状态读数时按 `tokenUsage` 判定超限并中止，无须打上游补丁 |
| **3. Hook 协议能力与宿主拦截边界** | `dsh-hook-protocol/src/types.ts`（L44–L48, L82–L120）与 `src/events.ts`：`dsh-hook-protocol` 是针对 `claude-code` / `codex` 外部命令钩子的桥接协议（支持 `continue: false` 映射为 `'stop'`），显式声明原生插件在拦截点（Cordis `agent/pre-step`、`tools/execute`）直接挂监听而不经过命令桥 | 回合内检查点通过 Host 注册原生监听器或 Main 侧读取 `session/follow` / `session/projections` + 中止控制实现，无需套壳外部 command hook |
| **4. `persona.suffix` 长度与严格模板插值陷阱** | `dsh-persona/src/index.ts`（L30–L75）与 `vendor/dsh-desktop/deepseek-harness/packages/bundle/web-app/presets/standard.patch.yml`（L11–L14）：`prefix` 必填，`suffix` 默认 `''`，两者无字数硬上限，standard preset 未设全局 `suffix`；**关键约束**：`suffix` 会经过 `@deepseek-ai/dsh-system-prompt` 的严格 `{{…}}` 变量插值，若契约原文包含未注册的 `{{variable}}` 将导致 prompt 组装失败。实测 [role-records.json](../../assets/experts/role-records.json) 试点四席当前 `suffix` 长度：`AGT-001` 59 字、`AGT-008` 56 字、`AGT-005` 34 字、`AGT-045` 48 字，均无 `{{}}` | 写入 `persona.suffix` 可行且不影响 `DEPLOYMENT_PERSONA_PREFIX`（order `0`）KV 前缀缓存；`NA-09` 生成器须设 `400` 字符上限**并**校验禁止出现 `{{` / `}}` |
| **5. `system-prompt` 完整段序全集** | `dsh-system-prompt/src/index.ts`（L136–L173）：`HARNESS_IDENTITY: -1000`、`DEPLOYMENT_PERSONA_PREFIX: 0`、`PLAN_POLICY: 500` … `MCP_SERVERS: 3100`、`TOOLS_SDK: 5000`、`DELIVERABLE_FILE_REFERENCES: 9000`、`STRUCTURED_OUTPUT: 9900`、`HARNESS_SOURCE: 10000`、`WEB_SURFACE: 10100`、`DEPLOYMENT_PERSONA_SUFFIX: 10200` | `DEPLOYMENT_PERSONA_SUFFIX` 位于尾部安全段位（`10200`），确不破坏前置静态提示缓存 |
| **6. 超时、重试与压缩参数面** | `dsh-timeout/src/index.ts` 与 `dsh-tool-call-timeout-policy/src/index.ts`（L55–L80）：通过 `AbortSignal` 与 tool 自身 `timeoutMs` 产生 `TOOL_TIMEOUT`；`dsh-llm-retry/src/index.ts`（L24–L37）：插件无全局 config，由每个 provider 各自声明 `retryPolicy`（含 `maxRetries`/`retryableCodes`/退避延迟）；`dsh-compaction-basic/lib/index.js`：暴露 `thresholdRatio`、`headroomTokens`、`retainRatio`、`retainTokens`、`maxTokens` | 均以现有机制运行，无需为本批修改 |
| **7. `G12` 试点技能运行时物化实证** | 遍历源码：`assets/experts/pilot-skills/` 下 23 个 `SKILL.md`（均设 `disable-model-invocation: true`）仅被 [build-skill-bundles.mjs](../../scripts/experts/build-skill-bundles.mjs) 与 [expert-registry-bundles.mjs](../../scripts/gates/expert-registry-bundles.mjs) 读取；[skill-install.ts](../../apps/sage-shell/src/main/extensions/skill-install.ts#L7) 只将扩展安装的技能物化到 `$DSH_HOME/skills` | `pilot-skills` 确未物化至 `$DSH_HOME/skills`，当前完全经由 `<sage_context_bar>` 的 SOP 行摘要注入；维持暂缓，待 `NA-04` 降级频率数据决策 |

> 注：[dsh-desktop.pin](../../vendor/dsh-desktop.pin) 记录参照检出 `0.2.1-rc.5`，运行时精确依赖为 `0.2.2-rc.5`（见 [architecture.md](../architecture.md)）。

---

## 3. 逐项复核（`G01`–`G22`）

### G01 契约编译 (`NA-09`)
- **事实**：[build-expert-presets.mjs](../../scripts/experts/build-expert-presets.mjs#L44-L54) 仅拼接 `display_mission` 与 `principle` 生成单行 `prefix`；`sourceRefs` 指向仓外。本仓 [role-records.json](../../assets/experts/role-records.json) 已有 50 席的 `mission`/`artifact`/`boundary`。
- **处置**：缩为四席试点，保持 `prefix` 逐字节不变，从 `role-records.json` 编译 `artifact` + `boundary` 写入 `persona.suffix`（≤400 字且禁止 `{{`/`}}`），后置于 `NA-08`。须在 `NA-09` ADR 中增列对 [ADR-0493](../adr/ADR-0493.md) D20「只替换 persona 前缀」的试点 `suffix` 修订。

### G02 成本治理 (`NA-01` / `NA-02` / `NA-03`)
- **事实与更正**：`run-monitor.ts` `reserved`/`billed` 恒为 `unknown`；`dsh-cost-guard-local` 已删除，仅 [历史 Note](../notes/implemented/capability/2026-09-12-llm-cost-guard.md) 保留口径。**本轮新增发现（`X4`/`X5`）**：[main/index.ts](../../apps/sage-shell/src/main/index.ts#L1024) 原是唯一调用 `telemetry.factsFor` 的位置，Playbook / Automation / `domainEngine.dispatch` 从未落盘 `runs.jsonl`；且 Playbook 每步构造独立 `matterRef`。
- **处置**：`NA-01` 补全全部执行入口的 `runs.jsonl` 落盘与 `agentPreset` 归因；`NA-03` 落地「无人值守边界强拦截 + step 级 `stop`、用户当场发送仅告警、Playbook 按运行级聚合、零默认值」；`NA-02` 可选排最后。

### G03 专家行为评测 (`NA-08`)
- **处置**：缩为试点四席每席 5 题（共 20 题），沿用 [scripts/eval/run.mjs](../../scripts/eval/run.mjs) 确定性 rubric；LLM judge 即使启用也仅输出参考分，不进退出码。

### G04 上下文预算 (`NA-04`)
- **事实**：[commerce-session-bridge.ts](../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts#L232-L258) 拼接 `combined + contextTail`，[session-channel.ts](../../apps/sage-shell/src/main/session/session-channel.ts#L411) 超 `16384` 直接拒发 `session-text-invalid`。
- **处置**：对 `<sage_context_bar>` 按已确认 7 级顺序降级，预算计算包含头行与围栏标签字符，不截断用户原文。

### G05 知识检索工具 (`NA-10`) & G06 召回质量 (`NA-07`)
- **事实与安全发现**：[memory-recall.ts](../../apps/sage-shell/src/main/memory/memory-recall.ts) 已有 FTS5 `recall.sqlite` 混合索引；但静态全局 stdio [commerce-mcp-server.ts](../../apps/sage-shell/src/main/commerce-mcp-server.ts) 进程无 Main 会话权鉴上下文，直接暴露 `workspace` 参数将破坏 `ws:<id>` 工作区隔离边界。
- **处置**：`NA-07` 先建 `20–30` 条召回评测集与基线并将 `docs/eval/` 补入 [evolution-verifier.ts](../../apps/sage-shell/src/main/knowledge/evolution-verifier.ts#L13-L20) 不可变保护；语义向量通道不立项；`NA-10` 复用只读 stdio MCP 模式但**强制锁定 `activeWorkspaceRef: null`（仅查 `global`）**。

### G07–G09、G12–G22（归属与边界摘要）
- `G07` 不立项（已有 4 个确定性电商算子 MCP 工具，平台连接器走市场）；`G08`/`G09`/`G15` 不立项（属仓外方法论或已在既有权威文档）；`G10` 并入 `NA-01`；`G11` 改为独立行正则 fail-closed（`NA-05`）；`G12` 暂缓待 `NA-04` 数据；`G13` 拒绝（冲突 [ADR-0520](../adr/ADR-0520.md)、[ADR-0501](../adr/ADR-0501.md)）；`G14` 提级为 `NA-06`；`G16` 暂缓；`G17` 本轮已核清入 §2；`G18` 归 [ADR-0542](../adr/ADR-0542.md)；`G19` 由 [ADR-0586](../adr/ADR-0586.md) D2 闭合并由 `NA-11` 对齐三入口 + Host；`G20` 归 [ADR-0541](../adr/ADR-0541.md)/[ADR-0543](../adr/ADR-0543.md)；`G21` 已有公证链（[ADR-0538](../adr/ADR-0538.md)、[ADR-0539](../adr/ADR-0539.md)）且自动更新不在当前范围；`G22` 为 [ADR-0493](../adr/ADR-0493.md) D15 有意决策。

---

## 4. 审计补入的关键缺陷（`X1`–`X6`）

| 编号 | 缺陷事实 | 证据位置 | 对应票据 |
| --- | --- | --- | --- |
| **X1** | Verifier 步仅判 `.includes('[VERIFIER_REJECT]')`，缺标记/跑题仍 fail-open 通过，且注入前缀未要求 `[VERIFIER_PASS]` | [main-playbook-wiring.ts](../../apps/sage-shell/src/main/main-playbook-wiring.ts#L92-L115) | `NA-05` |
| **X2** | MGT 运行形态在 [seat-runtime-registry.json](../../assets/experts/pilot/seat-runtime-registry.json#L12)（禁作会话）与 [runtime-authorization.json](../../assets/experts/runtime-authorization.json#L9-L11)/[ADR-0537](../adr/ADR-0537.md)（授权同权）间矛盾 | 见上 | 已由 [ADR-0586](../adr/ADR-0586.md) D2 闭合 |
| **X3** | Host 桥拒绝 `mgt-*`，与较新授权矛盾；且 `domainEngine.dispatch` 也缺乏 MGT 禁入校验 | [bridge-endpoints.ts](../../apps/sage-shell/src/host/bridge-endpoints.ts#L997)；[main-domain-wiring.ts](../../apps/sage-shell/src/main/main-domain-wiring.ts#L121) | `NA-11` |
| **X4** | 全仓仅 UI 轮询 `runMonitor` 调用 `telemetry.factsFor`；Playbook 与 Automation 回合从不写入 `runs.jsonl` | [main/index.ts](../../apps/sage-shell/src/main/index.ts#L1024)；`main-playbook-wiring.ts` | `NA-01` / `NA-03` |
| **X5** | Playbook 每步铸造独立 `matterRef`（`playbook:<pb>:<run>:step-<n>`），按单 `matterRef` 统计会话累计会步步归零；`domainEngine.dispatch` 未纳入无人值守拦截 | `main-playbook-wiring.ts:96`；`main-domain-wiring.ts:112` | `NA-03` |
| **X6** | 防作弊守卫未将评测集路径 `docs/eval/` 纳入不可变保护规则 | [evolution-verifier.ts](../../apps/sage-shell/src/main/knowledge/evolution-verifier.ts#L13-L20) | `NA-07` |

---

## 5. 采纳项规格细则（保留 `§5.3` / `§5.10` 锚点供 `ADR-0585` 对接）

### 5.1 遥测记录归因字段与全入口落盘（`NA-01`）
1. schema 标识维持 `sage.run-telemetry.v1`（不升 `v2`），追加可选字段 `agentPreset: string | null`（旧行读作 `null`，向后与回退安全）。
2. **归因解析优先级**：优先从持久化会话投影 / [session-page.ts](../../apps/sage-shell/src/host/session-page.ts#L33) `header.agentPreset` 获取，确保应用重启后仍不丢失；内存发送记录仅作补充；不可观察时写 `null`。
3. **后台补写机制（解决 `X4`）**：将 `telemetry.recordTurnEnd(matterRef, status, meta?)` 从 `runMonitor` 唯一下沉，并接入 `main-playbook-wiring.ts` `observeTurnEnd` 及 Automation/Domain 回合结束监听，按 `turnEndEdge` 幂等去重。
4. 在 [route-metrics.ts](../../apps/sage-shell/src/main/observability/route-metrics.ts) 增加按 `agentPreset` 的分组聚合统计（缺失仍独立计入未归因，不猜值）。
5. 严禁记录 prompt、回复正文与凭据。`telemetry/runs.jsonl` 遵守现有只读/追加边界并按需纳入路径治理口径。

### 5.2 金额估算（`NA-02`，可选，后置）
1. 价率文件登记入 [data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts)（走 `writeAtomicJson0600`），由用户按 `provider/model` 选填（输入 / 缓存命中输入 / 输出每百万 token 单价与币种），禁止硬编码内置单价。
2. 折算严格区分未缓存输入、缓存读取与输出，`totalTokens` 含输出；未填路由返回 `null`。
3. 所有展示位与遥测（`v1` 可选 `costAmount`/`costCurrency`）必须显式标注「估算」，绝不参与 `NA-03` 拦截，也不修改 [billing-store.ts](../../apps/sage-shell/src/main/commerce/billing-store.ts)。

### 5.3 本机 token 上限（`NA-03`，对接 `ADR-0585` 输入区告警槽）
1. **数据落盘（[ADR-0580](../adr/ADR-0580.md)/[ADR-0581](../adr/ADR-0581.md)/[ADR-0582](../adr/ADR-0582.md)/[ADR-0579](../adr/ADR-0579.md)）**：上限配置与告警记录路径必须同时注册于 [data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts) 的 `DATA_FILES` 与 `DATA_FILE_WRITERS`，使用 [atomic-json-store.ts](../../apps/sage-shell/src/persistence/atomic-json-store.ts) `writeAtomicJson0600`；`null` 代表未设置，**禁止内置默认上限数值**。
2. **双维度与 Playbook 运行级聚合（解决 `X5`）**：
   - `dailyTokenLimit`（单日累计）：统计 `telemetry/runs.jsonl` 当日本机全部回合；
   - `sessionTokenLimit`（单会话累计）：普通任务按精确 `matterRef` 统计；Playbook 执行（`playbook:<playbookRef>:<runRef>:step-<n>`）**必须按 `playbook:<playbookRef>:<runRef>:` 前缀合并累计整轮运行消耗**。
3. **分入口策略**：

| 入口 | 发送/触发边界 | 回合内 step 级控制（依托 §2 `tokenUsage`） |
| --- | --- | --- |
| Automation 到期触发 | 超过单日上限具名拒绝 `token-limit-exceeded` 并写 Run failed 原因 | — |
| `domainEngine.dispatch` | 超过上限具名拒绝 `token-limit-exceeded` | 关联会话启动后纳入回合内监控 |
| Playbook 步骤发送 | 该 run 累计或单日累计超限则该步失败并具名，终止后续步骤 | 轮询 `readStatus` 期间读到 `tokenUsage` 新增导致超过运行/单日上限时，调用既有 `stop` 路径中止本步并按超限失败收口 |
| 用户当场发送 | **永不拦截发送**；超限时写入本机告警记录并在只读状态吐出只读告警字段，对接 [Chat-UI/UX 规格](2026-11-30-chat-ui-ux-dynamic-surface-spec.md) §6 `#13` 输入区条件提示条 | 仅告警不强停 |

4. **诚实与语义隔离**：读数 `unavailable` 时绝不拦截且标「读数不可用」；界面与代码文案严格归入 [copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts) / [session-copy.ts](../../apps/sage-shell/src/product/app/desktop/session/session-copy.ts)，一律使用「本机 token 上限」，禁用「额度」或「Credits」；与服务端 Credits 完全物理隔离。

### 5.4 尾部上下文条有序降级（`NA-04`）
1. 用户正文与 carry 前缀原样保留（用户原文自身 `> 16384` 仍返回 `session-text-invalid`）。
2. `<sage_context_bar>` 预算：`MAX_CONTEXT_TAIL = 16384 - combined.length`。预算必须显式扣除 `\n<sage_context_bar>\n`、`\n</sage_context_bar>` 与动态计算的 `【EffectiveContext sha256:... · sources:... | omitted:...】` 头行长度。
3. **已确认 7 级先丢→后丢顺序**：`1. 电商评估/算子/返工行` → `2. 插件/MCP Schema 行` → `3. 记忆召回行` → `4. 知识卡行` → `5. SOP 技能行` → `6. 工作区规则行` → `7. 专家 preset/团队行`。
4. 若连头行也超出剩余预算，整条上下文条降级为空串并记录省略事件计数（供 `G12` 判断）。
5. 丢弃发生时，头行写明被省略分类与条数，`sources` 与 `contextHash` 仅基于实际留存行计算；未触发降级时输出与现状逐字节相同。不触碰 [commerce-session-bridge.ts](../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts#L292-L346) 的用户文件写回例外（[ADR-0579](../adr/ADR-0579.md)）。

### 5.5 Verifier 判定严格 fail-closed（`NA-05`）
1. [main-playbook-wiring.ts](../../apps/sage-shell/src/main/main-playbook-wiring.ts#L92-L115) 对 `step.role === 'verifier'` 的注入前缀必须显式指令模型：**最终单独一行输出 `[VERIFIER_PASS]`（全部通过）或 `[VERIFIER_REJECT]`（存在缺陷）**。
2. 判定正则：`const PASS_LINE = /^\s*\[VERIFIER_PASS\]\s*$/mu`、`const REJECT_LINE = /^\s*\[VERIFIER_REJECT\]\s*$/mu`（忽略围栏代码块内的引用讨论文本，或强制取独立标记行匹配），防止回复正文提及标记名时误触发。
3. 判决真值表：仅命中独立 `[VERIFIER_PASS]` → `succeeded`；命中 `[VERIFIER_REJECT]` 或同时命中两者 → `failed` (`verifier-rejected`)；两者皆无 → `failed` (`verifier-verdict-missing`)；`verifier-verdict-missing` 纳入既有失败聚类统计。非 verifier 步骤不变。

### 5.6 主进程本机日志、崩溃转储与诊断导出（`NA-06`，承接 [ADR-0583](../adr/ADR-0583.md) / [ADR-0584](../adr/ADR-0584.md) `G-12`）
1. **日志写盘与 `G-12` 分层边界**：[ADR-0583](../adr/ADR-0583.md)（37 键 `SAGE_ENV_REGISTRY`）与 [ADR-0584](../adr/ADR-0584.md)（`base/probe-log.ts` 与 8 模块探针日志归一）已完成运行面环境变量与探针调试层收口；`NA-06` 在此基础上专注于新建 `main/observability/main-logger.ts` 写入 `paths.logsDir`（权限 `0600`、按体积/份数轮转、复用脱敏函数过滤凭据与对话正文），接管 [main-boot-resilience.ts](../../apps/sage-shell/src/main/main-boot-resilience.ts#L50) 等处的 `writeLog` 接缝；**严禁**修改 `base/probe-log.ts`、将 [commerce-mcp-server.ts](../../apps/sage-shell/src/main/commerce-mcp-server.ts) JSON-RPC stdout 帧或 `main/runtime/runtime.ts` env scrub 边界并入持久化日志工具。
2. **本机崩溃转储**：在 Electron ready 前按现有 `app.setPath('crashDumps', electron.crashDumps)` 约束（守住 [sage-data-isolation.mjs](../../scripts/gates/sage-data-isolation.mjs#L201) 正则）之后调用 `crashReporter.start({ uploadToServer: false })`；转储目录只保留最新 **10 份**（按 `mtime` 删除更旧文件）。
3. **保持 4 键封闭诊断导出**：不修改 [diagnostics-bundle.ts](../../apps/sage-shell/src/main/settings/diagnostics-bundle.ts#L83) 的 `isDiagnosticBundle()` 4 键外层封闭契约（`generatedAt`/`appVersion`/`platform`/`checks`）；通过 `checks` 新增 `main-log-files` 与 `crash-dump-inventory` 条目，只在 `detail` 字符串输出脫敏路径前缀（`scrubMachinePath`）+ 文件名/时间戳/字节数摘要清单，**绝不包含任何转储内容**。设置页提供打开转储目录入口，UI 文案归 [copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts)。

### 5.7 召回评测基线与防作弊护栏（`NA-07`）
1. 新增 `20–30` 条人工编写小样本评测集，覆盖中文同义、跨 `ws:` scope 隔离拒绝与噪声条目；输出 `precision@5`、`recall@5`、`MRR` 与局限声明。
2. 将 `docs/eval/` 补入 [evolution-verifier.ts](../../apps/sage-shell/src/main/knowledge/evolution-verifier.ts#L13-L20) 的 `IMMUTABLE_RULER_PATTERNS`（解决 `X6`），并用单测证明提案触碰 `docs/eval/` 或 `scripts/eval/` 时返回 `verifier-immutable-target`。

### 5.8 试点评测与角色契约编译（`NA-08` & `NA-09`）
1. `NA-08`：围绕 `AGT-001`、`AGT-008`、`AGT-005`（至少 2 题含应拒负向核验）、`AGT-045` 建设 20 题测试与基线捕获。
2. `NA-09`：待四席来自 [role-records.json](../../assets/experts/role-records.json) 的文本条目获签认后，修订 [build-expert-presets.mjs](../../scripts/experts/build-expert-presets.mjs) 只为试点四席输出两行 `persona.suffix`（`产物：…\n边界：…`）；强校 `<= 400` 字符且**不含 `{{` 或 `}}`**（防范 `dsh-persona` 严格插值报错）；`prefix` 与非试点 49 席生成物逐字节不变；合入前置要求 `NA-08` 评测不低于基线并登记每回合 token 增量及对 [ADR-0493](../adr/ADR-0493.md) D20 的修订。

### 5.9 只读知识检索工具（`NA-10`）
1. 复用只读 stdio MCP 模式（不新建第二套 SQLite 索引，直接复用 `recallMemory`）。
2. **强制全局安全锁**：工具调用侧与服务端参数契约强制锁定 `options.activeWorkspaceRef = null`（只查询 `'global'` 作用域条目；任何来自模型入参的 `workspace`/`scope` 均拒绝或忽略），防止静态全局子进程越权读取工作区知识库。
3. `recallEnabled === false` 返回具名不可用；命中条目经 `sanitizeUntrustedReference` 与 `redactOutboundSecrets` 包裹后返回，并写入工具审计。

### 5.10 MGT 顾问会话对齐（`NA-11`，对接 `ADR-0585` 顾问标）
1. [ADR-0586](../adr/ADR-0586.md) D2 已正式修订 [ADR-0432](../adr/ADR-0432.md) D3 中的 MGT 拒绝条款，保留 `MGT-001`–`MGT-003` 会话能力并限定为顾问会话。
2. Host 桥（**L1 锁点** [bridge-endpoints.ts](../../apps/sage-shell/src/host/bridge-endpoints.ts#L997)）在 `session/create` 放行 `mgt-001`–`mgt-003`；未知 `mgt-*` 或未知预设仍返回 `bridge-agent-preset-unknown`；显式更新 `host-bridge-endpoints.spec.ts` 原断言。
3. 无人值守三入口全部具名拒绝 `mgt-*`：`main-playbook-wiring.ts`（Executor/Verifier 步骤拒绝）、`automation-store.ts` / `automation-scheduler.ts`（调度与 Executor 绑定拒绝）、[main-domain-wiring.ts](../../apps/sage-shell/src/main/main-domain-wiring.ts#L121)（`domainEngine.dispatch` 拒绝）。
4. MGT 技能包维持空数组，preset 工具清单保持现状；桌面 UI 对接 [Chat-UI/UX 规格](2026-11-30-chat-ui-ux-dynamic-surface-spec.md) §6 `#1` / `#14` 标注「顾问 · 决策由您本人作出」。

---

## 6. 架构红线、锁点与不变量

1. **目录与行数上限（[ADR-0560](../adr/ADR-0560.md)）**：新建 Main 模块文件只进已登记子目录（`main/observability/`、`main/commerce/` 等），严禁在 `main/` 顶层新增未登记文件；`main/index.ts`（现 1616/1680 行）须控制在上限内。
2. **单一数据源（[ADR-0580](../adr/ADR-0580.md)/[ADR-0579](../adr/ADR-0579.md)/[ADR-0575](../adr/ADR-0575.md)）**：所有新增数据文件路径进 [data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts)，新 JSON 写盘走 `writeAtomicJson0600`；界面文案进 `ui/copy-catalog.ts` / `session-copy.ts`。
3. **并行与串行锁点**：
   - **L1 锁点**：`src/protocol.ts` + `src/host/bridge-endpoints.ts`（仅 `NA-11` 触碰；**不碰** `vendor/dsh-desktop.pin`）。
   - **L2 锁点**：`appservice/route-authority-matrix.json` + `main/authority/action-authority-table.ts` + `appservice/route-skeleton.ts`（仅当 `NA-01`/`03`/`06` 新增或改 HTTP 路由时串行登记；不碰同波次 `CUX-13`–`16`）。
   - **并行避让**：不改动 `BR-54–78`、`AW-06b`、`CUX-01`–`07` 文档/在途模块边界。
4. **核心不变量**：不改 `@deepseek-ai/*` 上游包；`UploadToServer: false` 零外部遥测与零外部网络出站；`unavailable` 永不显示为 `0`；日志/遥测不含正文/凭据；保持人工记忆晋级闸门；`docs/eval/` 与 `scripts/eval/` 受 `evolution-verifier.ts` 保护。

---

## 7. 核实与验证状态

| 项 | 状态 |
| --- | --- |
| §2 上游 `0.2.2-rc.5` 6 项实码（agent-loop / token-meter / hook-protocol / persona / system-prompt / timeout-retry） | **已通读相关文件核实**（2026-11-30） |
| `G12` 23 项 `pilot-skills` 未物化 `$DSH_HOME/skills` | **已源码搜索核实**（2026-11-30） |
| §3 / §4 全部代码指针、行号及 `X1`–`X6` 缺陷 | **已实码核实**（2026-11-30） |
| MGT 从界面发起会话被 Host 桥拒绝的端到端运行态复现 | **未运行**（静态实码确认，留待 `NA-11` 步骤 1 运行复现） |
| 全仓代码门禁（`pnpm run gate` / `gate:full` / 单测 / 构建） | **未运行**（本轮仅文档审计优化，不改代码、不扰并行会话） |
