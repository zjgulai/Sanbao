---
title: Native Agent 缺口审计复核、基座兼容修正与处置方案
doc_type: plan
module: sage-shell
topic: native-agent-gap-plan
status: accepted
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# Native Agent 缺口审计复核、基座兼容修正与处置方案

- 状态：accepted（六项核心裁决已于 2026-11-30 签认，见 [ADR-0586](../adr/ADR-0586.md) 与 [决策记录](../notes/proposed/architecture/2026-11-30-native-agent-gap-governance.md)；本方案文档落盘阶段**不改动任何产品源码、测试或门禁脚本**）。
- 决策：[ADR-0586](../adr/ADR-0586.md)（并修订 [ADR-0432](../adr/ADR-0432.md) D3 中的 MGT 拒绝条款）。
- 规格（to-spec）：[Native Agent 缺口处置规格](../specs/2026-11-30-native-agent-gap-spec.md)。
- 票据（to-ticket）：[Native Agent 缺口处置票据](2026-11-30-native-agent-gap-tickets.md)。
- 关联基线：分支 `docs/billing-accounts-reuse-tickets-20261126`，已对齐治理基线 HEAD `1103135e4`（含 [ADR-0579](../adr/ADR-0579.md)–[ADR-0584](../adr/ADR-0584.md)）；协同 [架构降熵方案](2026-11-29-architecture-entropy-governance-plan.md) §5c（`G-12A` [ADR-0583](../adr/ADR-0583.md) + `G-12B` [ADR-0584](../adr/ADR-0584.md) 已完成）与 [Chat-UI/UX 规格](../specs/2026-11-30-chat-ui-ux-dynamic-surface-spec.md)（[ADR-0585](../adr/ADR-0585.md)）。
- 输入来源：仓外文件 `pr-opt/Sage-Native-Agent-Gap-Analysis.html`（22 项缺口 `G01`–`G22`；未入库，不作本仓权威）。

---

## 1. 审计与复核结论

1. 仓外审计底稿的 22 项中，10 项成立并值得实施，但全部需要按本仓产品事实缩小范围并修正基座边界。
2. 7 项的事实陈述部分错误或已过期（`G05`、`G07`、`G08`、`G12`、`G17`、`G19`、`G21`）。
3. 12 项不立项（含拒绝 `G13` 自动晋级、避免重复 `G18`/`G20`、隔离仓外方法论映射）。
4. 原复核已检出 `X1`–`X3`，本轮源码级审计进一步补检出 `X4`–`X6` 共 3 项关键架构与安全缺口（后台遥测盲区、Playbook 每步独立 `matterRef` 与 `domainEngine.dispatch` 漏口、`evolution-verifier.ts` 漏保护 `docs/eval/`）。
5. 原 `NA-00` 所需的 6 项上游实码事实与 `G12` 试点技能状态已在本轮通读 `@deepseek-ai/dsh-*@0.2.2-rc.5` 源码核清并回填至规格 §2；原 `NA-D1` 已有 `ADR-0586` D2 明确裁决。两者正式闭合，不再阻塞后续波次。

---

## 2. 本轮架构审计补齐的 7 项基座兼容修正

| # | 发现的实码与架构风险 | 本版修正方案 |
| --- | --- | --- |
| 1 | **后台遥测写入盲区（`X4`）**：全仓仅 [main/index.ts](../../apps/sage-shell/src/main/index.ts#L1024) 的 `runMonitor` 在 UI 选中轮询时调用 `telemetry.factsFor`；[main-playbook-wiring.ts](../../apps/sage-shell/src/main/main-playbook-wiring.ts#L34-L58) 与自动化从不写入 `runs.jsonl` | `NA-01` 将回合结束落盘下沉至共享 `recordTurnEnd` 并接入 UI `runMonitor`、Playbook `observeTurnEnd` 与 Domain/Automation 执行回调 |
| 2 | **Playbook 维度错配与入口遗漏（`X5`）**：`main-playbook-wiring.ts:96` 每步构造独立 `matterRef`（`playbook:<pb>:<run>:step-<n>`）；[main-domain-wiring.ts](../../apps/sage-shell/src/main/main-domain-wiring.ts#L112-L140) 的 `domainEngine.dispatch` 也负责无人值守派发但未纳入原方案 | `NA-03` 明确按 `playbook:<pb>:<run>:` 运行级前缀累计单次运行 token，并覆盖 `domainEngine.dispatch` 与 Automation/Playbook 全部无人值守入口 |
| 3 | **静态 MCP 跨工作区越权风险**：[commerce-mcp-server.ts](../../apps/sage-shell/src/main/commerce-mcp-server.ts) 是静态全局 stdio 进程（由 [runtime-capabilities-store.ts](../../apps/sage-shell/src/main/runtime/runtime-capabilities-store.ts#L142-L158) 启动），不具备 Main 会话鉴权上下文；[memory-recall.ts](../../apps/sage-shell/src/main/memory/memory-recall.ts#L6-L8) 要求 `ws:<id>` 须经 Main 核验 `activeWorkspaceRef` | `NA-10` 在复用只读 stdio MCP 载体时强锁 `activeWorkspaceRef: null`，仅查 `global` 作用域；拒绝或忽略模型入参携带的工作区字段 |
| 4 | **门禁与 UI 预留槽漂移**：[ADR-0580](../adr/ADR-0580.md) 禁代码内联数据路径、[ADR-0579](../adr/ADR-0579.md) 已清空原子写债务、[ADR-0560](../adr/ADR-0560.md) `MODULE_ROSTERS` 限制新文件落位、`main/index.ts` 已达 `1616/1680` 行；[ADR-0585](../adr/ADR-0585.md) 已为本包预留输入区告警槽与 MGT 顾问标 | 所有新数据文件入 [data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts) 与 `atomic-json-store.ts`；新增模块严守 `MODULE_ROSTERS` 与 `L1`/`L2` 串行锁点；文案与 UI 槽位直接对接 `ui/copy-catalog.ts`、`session-copy.ts` 与 `ADR-0585` 预留锚点 |
| 5 | **`NA-06` 封闭 Schema 冲突与 `G-12` 日志对齐**：[diagnostics-bundle.ts](../../apps/sage-shell/src/main/settings/diagnostics-bundle.ts#L83) 的 `isDiagnosticBundle()` 强校 4 键封闭；[main-boot-resilience.ts](../../apps/sage-shell/src/main/main-boot-resilience.ts#L50) 已有 `writeLog` 接缝且 `G-12` 禁止将 MCP stdout 与 `runtime.ts` env scrub 并入普通日志 | 诊断导出保留 4 键封闭契约，通过 `checks` 数组输出日志/转储清单（不含内容）；`main/observability/main-logger.ts` 复用 `writeLog` 接缝并与 `G-12` 对齐，保留 `uploadToServer: false`、转储上限 `10` 份 |
| 6 | **边界实现漏洞（`X6` / `NA-04` / `NA-05` / `NA-01` / `NA-09`）**：`evolution-verifier.ts` 未保护 `docs/eval/`；`NA-04` 预算未扣头行与标签；`NA-05` 无 `[VERIFIER_PASS]` 指令且 `.includes` 易误判；`NA-09` 未防 `dsh-persona` 严格 `{{}}` 插值报错 | `NA-07` 将 `docs/eval/` 补入 [evolution-verifier.ts](../../apps/sage-shell/src/main/knowledge/evolution-verifier.ts#L13-L20)；`NA-04` 扣除标签与头行且极限允许整条归空；`NA-05` 改独立行正则并补指令；`NA-01` 优先读 [session-page.ts](../../apps/sage-shell/src/host/session-page.ts#L33) `header.agentPreset`；`NA-09` 增防 `{{`/`}}` 校验 |
| 7 | **MGT 入口遗漏与 `NA-00`/`NA-D1` 闭合**：`domainEngine.dispatch`（`main-domain-wiring.ts:121`）也会派发 `expertRef`，原文档漏控；`NA-00` 6 项实码已核实，无须保留阻塞票 | `NA-11` 全覆盖 Playbook、Automation 与 `domainEngine.dispatch` 三处拒绝 `mgt-*`；`NA-00` 证据并入规格 §2 与 Note，`NA-D1` 由 [ADR-0586](../adr/ADR-0586.md) 闭合 |

---

## 3. 审计底稿的系统性偏差（保留校验口径）

| 偏差 | 实码事实 | 处置影响 |
| --- | --- | --- |
| 把上游运行时当黑盒 | `@deepseek-ai/dsh-*@0.2.2-rc.5`（346 包，含 `src/` 与 `lib/`）已在本机 `apps/sage-shell/seed/node_modules` 可读且本轮已核清 | 取消独立 `NA-00` 阻塞票，实证直接入库规格 §2 |
| 以仓外方法论为验收尺 | `D-020`、`D-053`、`D-084`、kb-nativo 案例卡不在本仓；本仓权威是 ADR | `G08`、`G09`、`G15` 不立项 |
| 以「53 岗上线」为前提 | 53 位在注册表均标 `designStatus: design_only`，试点集中在 `ADR-0432` 四席 | `G01`/`G03` 收缩为试点四席 |
| 忽略人工闸门理由 | [ADR-0520](../adr/ADR-0520.md) 与 [ADR-0501](../adr/ADR-0501.md) 明确要求人工晋级防记忆污染 | 拒绝 `G13` 自动晋级 |
| 预设实现级 Prompt | 未核对 `DATA_FILES`、`MODULE_ROSTERS`、`L1`/`L2` 与兼容边界 | 严禁直接交执行 Agent 使用 |

---

## 4. 处置总表（`G01`–`G22`）

| 审计项 | 审计优先级 | 事实复核 | 处置结论 | 对应票据 / 归属 |
| --- | --- | --- | --- | --- |
| G01 契约编译 | P0 | 成立 | 采纳，缩为试点四席，写 `suffix`（防 `{{}}`），后置于评测 | `NA-09` |
| G02 成本治理 | P0 | 成立 | 采纳，拆三票，补后台遥测 + step 级停机，不改上游 | `NA-01`、`NA-02`（可选）、`NA-03` |
| G03 专家行为评测 | P0 | 成立 | 采纳，缩为试点四席 20 题，judge 只作参考分 | `NA-08` |
| G04 上下文预算 | P1 | 成立 | 采纳，确认 7 级尾部降级（预算含头行/标签，极限可归空） | `NA-04` |
| G05 知识检索工具 | P1 | 部分成立 | 采纳，后置，复用只读 stdio MCP 但强锁 `global` 作用域 | `NA-10` |
| G06 召回质量 | P1 | 成立 | 只采纳评测基线（含 `evolution-verifier` 保 `docs/eval/`）；语义通道不立项 | `NA-07` |
| G07 业务域工具 | P1 | 部分错误 | 不立项（已有 [commerce-mcp-server.ts](../../apps/sage-shell/src/main/commerce-mcp-server.ts) 4 算子，外部平台走 MCP 市场） | — |
| G08 授权粒度 | P1 | 部分错误 | 不立项（`file` scope 有意不注册，权威见 `AGENTS.md`） | — |
| G09 版本语义 | P1 | 仓外对齐 | 不立项 | — |
| G10 专家归因观测 | P1 | 成立 | 采纳，并入 `NA-01`（优先读持久化头 + 全入口落盘） | `NA-01` |
| G11 产物质量评审 | P1 | 成立且漏判 fail-open | 采纳，独立行严格 fail-closed + 补指令 | `NA-05` |
| G12 技能双轨 | P1 | 部分错误（23 `SKILL.md` 未物化 `$DSH_HOME/skills`） | 暂缓，等 `NA-04` 降级频率数据 | — |
| G13 自动晋级 | P2 | 成立 | 拒绝（冲突 [ADR-0520](../adr/ADR-0520.md)、[ADR-0501](../adr/ADR-0501.md)） | — |
| G14 应用运维观测 | P2 | 成立 | 采纳提级：轮转日志（复用 `writeLog`）+ 崩溃转储 + 4 键清单导出 | `NA-06` |
| G15 生命周期语义 | P2 | 仓外对齐 | 不立项 | — |
| G16 自建专家身份 | P2 | 成立 | 暂缓（无需求证据） | — |
| G17 上游可验证性 | P2 | 前提错误（源码本机可读） | 本轮已核清入规格 §2，原 `NA-00` 取消 | 已闭合 |
| G18 计费商业化 | P2 | 重复 | 不立项，归 [ADR-0542](../adr/ADR-0542.md) | — |
| G19 席位映射 | P2 | 成立且发现三方矛盾 | `NA-D1` 已由 `ADR-0586` 闭合，推进全入口对齐 | `NA-11` |
| G20 多租户 | P2 | 重复 | 不立项，归 [ADR-0541](../adr/ADR-0541.md)、[ADR-0543](../adr/ADR-0543.md) | — |
| G21 分发与更新 | P2 | 部分过期（已有 [ADR-0538](../adr/ADR-0538.md)/[ADR-0539](../adr/ADR-0539.md) 公证链） | 不立项 | — |
| G22 外部遥测 | P2 | 成立 | 不立项（本机遥测为 [ADR-0493](../adr/ADR-0493.md) D15 有意决策） | — |

---

## 5. 四批推进路线（已解除 `NA-00`/`NA-D1` 阻塞）

```text
第一批（立即可做 · 最高减损 · 互不冲突）：
  NA-05 (Verifier 严格 fail-closed)      [独立]
  NA-06 (本机日志 + 崩溃转储 + 4 键导出)   [独立，对齐 G-12 与 ui/copy-catalog]
  NA-04 (尾部上下文 7 级降级)             [独立]
  NA-07 (召回基线 + docs/eval/ 防篡改)    [独立]

第二批（归因、上限与 MGT 对齐）：
  NA-01 (遥测 v1 归因 + 后台全入口补写) ──> NA-03 (本机 token 上限 · step停机 + ADR-0585 告警槽)
  NA-11 (MGT 顾问会话对齐：Host 放行 L1 + 三入口禁入 + ADR-0585 顾问标) [立即可做，L1/L3 串行]

第三批（试点评测与契约）：
  NA-08 (四席试点 20 题评测基线) ──> NA-09 (role-records suffix 编译器，防 {{}})

第四批（后置与可选）：
  (NA-04 + NA-07) ──> NA-10 (只读 stdio MCP · 强锁 global)
  NA-01 (+ 托管计价裁决) ──> NA-02 (可选 · 估算金额展示)
```

---

## 6. 已确认的六项架构决策（[ADR-0586](../adr/ADR-0586.md) D1–D6，2026-11-30 签认）

| 决策 | 主题 | 已签认结论 |
| --- | --- | --- |
| **D1** | 成本治理与本机 token 上限（`NA-01`/`02`/`03`） | 分层拦截：无人值守入口（Automation / Playbook / `domainEngine.dispatch`）超单日或单会话/Playbook 运行级上限强制拒发并启用回合内 step 级 `stop`；用户当场发送仅告警并写入告警记录，接入 [ADR-0585](../adr/ADR-0585.md) 输入区条件提示条；不设默认值；`runs.jsonl` 沿用 `v1` 追加 `agentPreset`（优先读持久化头）并补齐后台落盘；`NA-02` 估算金额可选排最后。 |
| **D2** | `MGT-001`–`MGT-003` 运行形态（闭合 `NA-D1`） | 保留为「顾问会话」并禁入全部无人值守执行：修订 [ADR-0432](../adr/ADR-0432.md) D3，在 [bridge-endpoints.ts](../../apps/sage-shell/src/host/bridge-endpoints.ts#L997) 放行 `mgt-001`–`mgt-003`；UI 按 [ADR-0585](../adr/ADR-0585.md) 标注「顾问 · 决策由您本人作出」；Playbook、Automation 与 `domainEngine.dispatch` 三处具名拒绝 `mgt-*`；技能包保持为空。 |
| **D3** | Verifier 口径与上下文降级序（`NA-05`/`NA-04`） | `NA-05` 采用独立行正则 `^\s*\[VERIFIER_(PASS\|REJECT)\]\s*$` 严格 fail-closed 并补齐注入前缀指令；`NA-04` 确认 7 级降级序（先丢：电商评估 → 插件 → 记忆 → 知识卡 → SOP → 工作区规则 → 专家），预算扣除包装标签与头行字符，极限时可整条归空。 |
| **D4** | 本机日志、崩溃转储与诊断导出（`NA-06`） | 新建 `main/observability/main-logger.ts` 写 `paths.logsDir`（0600 轮转脱敏，复用 `writeLog` 缝并与 `G-12` 对齐，不碰 MCP stdout 与 `runtime.ts` scrub）；启用 `crashReporter`（`uploadToServer: false`，上限 10 份）；保持 `isDiagnosticBundle()` 4 键封闭兼容，经 `checks` 数组输出日志/转储清单（不含内容）。 |
| **D5** | 试点评测、契约与检索安全边界（`NA-07`–`NA-10`） | 沿用四席试点（`AGT-001/008/005/045`）；`NA-07` 将 `docs/eval/` 补入 `evolution-verifier.ts` 保护；`NA-09` 由 `role-records.json` 编译 `suffix` 并校禁 `{{`/`}}`；`NA-10` 复用只读 stdio MCP 但强锁 `activeWorkspaceRef: null`（仅查 `global`）杜绝工作区越权。 |
| **D6** | 前置收敛与顶层 ADR 口径 | 6 项上游 `0.2.2-rc.5` 实码证据并入规格 §2 与 Note，取消 `NA-00` 并闭合 `NA-D1`；登记顶层 [ADR-0586](../adr/ADR-0586.md) 解除前置阻塞；后续每张实施票开工仍按 [ADR-0015](../adr/ADR-0015.md) 附独立实施 Note 与 ADR。 |

---

## 7. 不在本方案范围与留痕要求

- **不在范围**：外部遥测上传；自动更新与公开分发；多租户组织模型；服务端计费与 Credits（归 [ADR-0542](../adr/ADR-0542.md)）；语义向量召回；任何 `@deepseek-ai/*` 上游包补丁；回写仓外审计底稿。
- **留痕要求**：顶层架构与产品裁决已登记为 [ADR-0586](../adr/ADR-0586.md) 与 [决策记录](../notes/proposed/architecture/2026-11-30-native-agent-gap-governance.md)；各实施票开工提交仍须附独立实施 Note 与 ADR，保留 Red 与 Green 真实命令输出。
