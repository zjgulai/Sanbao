---
title: Native Agent 缺口处置票据（NA-01–NA-11，已对齐 ADR-0586）
doc_type: workflow
module: sage-shell
topic: native-agent-gap-tickets
status: stable
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# Native Agent 缺口处置票据

- 状态：stable（架构与产品裁决已由 [ADR-0586](../adr/ADR-0586.md) 签认；当前仍按「先不开工」规则保持未实施状态）。
- 决策：[ADR-0586](../adr/ADR-0586.md)，[决策记录](../notes/proposed/architecture/2026-11-30-native-agent-gap-governance.md)。
- 方案：[Native Agent 缺口审计复核与处置方案](2026-11-30-native-agent-gap-plan.md)。
- 规格：[Native Agent 缺口处置规格](../specs/2026-11-30-native-agent-gap-spec.md)。
- 协同参考：[Chat-UI/UX 规格](../specs/2026-11-30-chat-ui-ux-dynamic-surface-spec.md)（已预留输入区本机 token 告警条与 MGT 顾问标槽位）；[架构降熵方案](2026-11-29-architecture-entropy-governance-plan.md) §5c（`G-12`）。

---

## 0. 已闭合前置项与每票通用合同

### 0.1 已闭合前置项（2026-11-30）

| 原前置编号 | 闭合方式 | 结果 |
| --- | --- | --- |
| `NA-00`（上游运行时实码台账） | 本轮已通读 `0.2.2-rc.5` 源码核清全部 6 项问题 + `G12` 实证，完整证据落盘规格 §2 与决策 Note | **已闭合**，解除 `NA-01`/`03`/`09` 阻塞 |
| `NA-D1`（MGT 运行形态裁决） | 经用户 `/grill-me` 确认并登记 [ADR-0586](../adr/ADR-0586.md) D2，正式修订 [ADR-0432](../adr/ADR-0432.md) D3 放行 MGT 顾问会话并禁入无人值守 | **已闭合**，解除 `NA-11` 裁决阻塞 |

### 0.2 每票通用合同与基座锁点

1. 状态语义：`pending`（就绪待排期开工）；`blocked`（存在具名技术前置或产品签认前置）；`completed`（验收全绿关闭）。
2. 每张实施票开工前必须重读规格 §3 对应源码与行号（行号随提交漂移）。
3. 每张实施票同一次提交必须附独立实施 ADR 与 Note（[ADR-0015](../adr/ADR-0015.md)），并留存 Red 与 Green 真实命令输出。
4. 门禁要求：`pnpm --dir apps/sage-shell typecheck && pnpm --dir apps/sage-shell build`、受影响定向 spec、`pnpm run gate`（推送前 `pnpm run gate:full`）；**严禁改动任何 `@deepseek-ai/*` 上游包与 `vendor/dsh-desktop.pin`**。
5. 单一事实与模块纪律（[ADR-0560](../adr/ADR-0560.md)、[ADR-0575](../adr/ADR-0575.md)、[ADR-0579](../adr/ADR-0579.md)、[ADR-0580](../adr/ADR-0580.md)）：
   - 新文件仅落入 `MODULE_ROSTERS` 已登记模块子目录（如 `main/observability/`）；`main/index.ts` 不得超 `1680` 行（现 1616）；
   - 新数据文件路径必须写入 [data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts)，新 JSON 状态写入走 [atomic-json-store.ts](../../apps/sage-shell/src/persistence/atomic-json-store.ts)；
   - 新增桌面界面文案归入 [copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts) 或 [session-copy.ts](../../apps/sage-shell/src/product/app/desktop/session/session-copy.ts)。
6. **串行锁点**：**L1** = `src/protocol.ts` + `src/host/bridge-endpoints.ts`；**L2** = `appservice/route-authority-matrix.json` + `main/authority/action-authority-table.ts` + `appservice/route-skeleton.ts`。触碰同一锁点的票据严格串行并避让并行波次。

---

## 1. 活动票据总表

| 票据 | 名称 | 类型 | 批次 | 前置依赖 | 锁点 | 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| `NA-05` | Verifier 严格 fail-closed（独立行正则 + 指令补齐） | 实施 | 第一批 | 无（行为变更已由 ADR-0586 D3 签认） | — | `done` |
| `NA-06` | 主进程本机日志 + 崩溃转储 + 4 键诊断清单 | 实施 | 第一批 | 无（方案已由 ADR-0586 D4 签认） | `L2`、`G-12` | `done` |
| `NA-04` | 尾部上下文条 7 级有序降级 | 实施 | 第一批 | 无（降级序已由 ADR-0586 D3 签认） | — | `done` |
| `NA-07` | 召回评测集与基线 + `docs/eval/` 防篡改保护 | 评测+守卫 | 第一批 | 无 | — | `done` |
| `NA-01` | 遥测 v1 归因（持久化头优先）+ 全入口补写 | 实施 | 第二批 | 无（若增 UI 读取路由需等 L2 窗口） | `L2`（可选）、`L3` | `done` |
| `NA-11` | MGT 顾问会话全栈对齐（Host + 3 入口禁入 + 顾问标） | 实施 | 第二批 | 无（ADR-0586 D2 已落盘） | `L1`、`ADR-0585` 槽 | `done` |
| `NA-03` | 本机 token 上限（Playbook 运行累计 + step 停机 + 告警） | 实施 | 第二批 | `NA-01`（已满足） | `L2`、`DATA_FILES`、`ADR-0585` 槽 | `done` |
| `NA-08` | 四席试点 20 题行为评测基线 | 评测 | 第三批 | `run.mjs --seat`、20 题离线基线与单测已落地（线上 `--runner model` 待真机密钥复跑） | — | `done`（Wave 2F 第一批 · `ADR-0606`） |
| `NA-09` | 四席试点角色契约 `suffix` 编译（防 `{{}}`） | 实施 | 第三批 | `NA-08`、四席 `role-records.json` 产物/边界编译与 `--check` | `ADR-0493 D20` 修订 | `done`（Wave 2F 第一批 · `ADR-0606`） |
| `NA-10` | 只读知识检索工具（stdio MCP · 强锁 `global`） | 实施 | 第四批 | `NA-04`、`NA-07` | MCP `global` 安全锁 | `done`（Wave 2F 第一批 · `ADR-0606`） |
| `NA-02` | 金额估算展示（可选） | 实施 | 第四批 | `NA-01`、托管计价单位与价格版本裁决 | `DATA_FILES` | `blocked` |

---

## 2. 票据明细

### NA-05 — Verifier 严格 fail-closed（解决 `X1` / `G11`）

- **规格**：§5.5（ADR-0586 D3 已签认行为变更）。
- **允许文件**：`apps/sage-shell/src/main/main-playbook-wiring.ts`、对应 spec 与新 ADR/Note。
- **步骤**：
  1. Red：Verifier 回复未带标记、回复正文中仅讨论/引用 `[VERIFIER_PASS]`（非独立行）、或同时含两个独立行标记时，当前仍 `succeeded` 或误判（复现失败）。
  2. 在 `main-playbook-wiring.ts` `verifierPrefix` 明确要求模型最终单独一行输出 `[VERIFIER_PASS]` 或 `[VERIFIER_REJECT]`。
  3. 改为独立行正则校验：仅存在独立行 `[VERIFIER_PASS]` 且无独立行 `[VERIFIER_REJECT]` 方判 `succeeded`；其余缺失返回 `failed`（`verifier-verdict-missing`），存在 reject 返回 `failed`（`verifier-rejected`）。
  4. 确认 `verifier-verdict-missing` 进入既有失败聚类输入；非 `verifier` 步骤行为不变。
- **验收**：Red → Green 全绿；`pnpm run gate` 退出码 `0`。

### NA-06 — 主进程本机日志、崩溃转储与 4 键诊断清单（解决 `G14`）

- **规格**：§5.6（ADR-0586 D4；前置承接已完成的 `G-12A` [ADR-0583](../adr/ADR-0583.md) env 账本与 `G-12B` [ADR-0584](../adr/ADR-0584.md) `base/probe-log.ts`，不改动 `probe-log.ts`）。
- **允许文件**：`main/observability/main-logger.ts`（新）、`main/boot-resilience.ts` / `main/shell/window-recovery.ts` 调用点、`main/settings/diagnostics-bundle.ts`、`main/index.ts`（净增 ≤ 3 行保持 `< 1680`）、`ui/copy-catalog.ts`、设置页导出区、`AS/L2`（仅在新增打开转储目录路由时触碰）及 spec。
- **步骤**：
  1. 先核对现有 `writeLog` 接缝（[main-boot-resilience.ts](../../apps/sage-shell/src/main/main-boot-resilience.ts#L50)）与既有脱敏函数，不引入新 npm 依赖；**严禁**将 [commerce-mcp-server.ts](../../apps/sage-shell/src/main/commerce-mcp-server.ts) stdout 协议帧或 `runtime.ts` env scrub 并入。
  2. Red：日志超大小未轮转 / 凭据未脱敏落盘 / `isDiagnosticBundle()` 四键被破坏。
  3. 实现 `main-logger.ts`：写入 `paths.logsDir`（权限 `0600`、体积/份数轮转、凭据与正文脱敏），接管只写 `stderr` 的主进程诊断 log seam。
  4. 在遵循 [sage-data-isolation.mjs](../../scripts/gates/sage-data-isolation.mjs#L201) 的 `app.setPath('crashDumps', ...)` 之后调用 `crashReporter.start({ uploadToServer: false })`；转储保留上限 **10 份**（清理最旧）。
  5. 扩展 `createDiagnosticBundle()` 返回的 `checks` 数组，新增 `main-log-files` 与 `crash-dump-inventory` 条目（只填 `scrubMachinePath` 与文件名/时间/字节数清单，不改外层 4 键）。设置页提供打开转储目录入口（文案入 `ui/copy-catalog.ts`）。
- **验收**：Red → Green 全绿；日志无正文与令牌；导出无转储内容；`sage-data-isolation` 与 `pnpm run gate` 通过。打包态生成实证未执行则显式写「未运行」。

### NA-04 — 尾部上下文条 7 级有序降级（解决 `G04`）

- **规格**：§5.4（ADR-0586 D3 已签认 7 级顺序）。
- **允许文件**：`apps/sage-shell/src/main/commerce/commerce-session-bridge.ts` 及其 spec（不修改第 292–346 行用户文件写回例外）。
- **步骤**：
  1. Red：原文 15,000 字 + 上下文条 2,000 字时当前超出 `16384`；修改逻辑使降级预算扣除头行与 `<sage_context_bar>` 标签字符。
  2. 实现 7 级有序舍弃（先丢→后丢）：电商评估/算子/返工 → 插件/MCP → 记忆召回 → 知识卡 → SOP → 工作区规则 → 专家；极端连头行亦超限时整条上下文条置空。
  3. 记录省略分类与次数于头行与返回计量；重新基于保留行计算 `sources` 与 `contextHash`。
- **验收**：未超限时输出与改动前逐字节一致；原文自身 `> 16384` 仍被拒绝；Red → Green 全绿。

### NA-07 — 召回评测基线与 `docs/eval/` 不可变护栏（解决 `G06` / `X6`）

- **规格**：§5.7。
- **允许文件**：`docs/eval/recall-baseline.v1.json`（或同目录评测集与报告）、`scripts/eval/recall.mjs`（新）、`apps/sage-shell/src/main/knowledge/evolution-verifier.ts` 及其 spec。
- **步骤**：
  1. Red：进化提案将 `docs/eval/recall-baseline.v1.json` 或 `docs/eval/tasks.v1.json` 作为 `targetRef` 时，当前 `evolution-verifier.ts` 未拦截。
  2. 将 `/(?:^|\/)docs\/eval\//iu` 补入 `evolution-verifier.ts` `IMMUTABLE_RULER_PATTERNS`。
  3. 编写 20–30 条召回评测用例（中文同义、跨 `ws:` scope 拒绝、噪声）与确定性 runner，产出含 `precision@5`、`recall@5`、`MRR` 与小样本局限声明的基线报告。
- **验收**：`evolution-verifier` 守卫 Red → Green；召回基线可重复执行；不修改任何词法/向量生产代码。

### NA-01 — 遥测 v1 归因字段与全入口后台补写（解决 `G10` / `X4`）

- **状态**：`done`（2026-12-01 Wave 2B Part 2 落地：保留 `sage.run-telemetry.v1` 与 `RouteMetricsReport` 不变，新增持久化会话头优先 `agentPreset` 归因、全入口共享幂等 `recordTurnEnd` 及独立 `aggregateAgentPresetMetrics`/`readAgentPresetMetrics`）。
- **规格**：§5.1。
- **允许文件**：`main/observability/run-telemetry.ts`、`route-metrics.ts`、`main/main-playbook-wiring.ts`、`main/main-domain-wiring.ts`、`main/index.ts`（净增≤3行）、相关测试与 spec。
- **步骤**：
  1. Red：Playbook 步骤结束不写 `runs.jsonl`；有 `header.agentPreset` 或旧版无 `agentPreset` 的 `runs.jsonl` 行未按约定读取/聚合。
  2. 保持 `SCHEMA = 'sage.run-telemetry.v1'`，追加可选字段 `agentPreset: string | null`；优先从持久化会话头 / `session/page` 读取 `agentPreset`，缺失写 `null`。
  3. 将幂等落盘函数下沉至共享 `recordTurnEnd`，同时挂接 UI `runMonitor`、Playbook `observeTurnEnd`（[main-playbook-wiring.ts](../../apps/sage-shell/src/main/main-playbook-wiring.ts#L55)）及 Domain/Automation 后台执行（`runs.jsonl` 登记或遵路径规范）。
  4. 在 `route-metrics.ts` 增加按 `agentPreset` 分组指标汇总。
- **验收**：旧 v1 解析器能无异常读入新记录（保留测试输出）；后台 Playbook 与常规回合皆只记 1 行（无正文）；Red → Green 全绿。

### NA-11 — MGT 顾问会话全栈对齐（解决 `X3` / `G19`）

- **状态**：`done`（2026-12-01 Wave 2C Part 5 落地 [ADR-0593](../adr/ADR-0593.md) D1：Host 放行 `mgt-001`–`003`、三无人值守入口拒绝 `mgt-advisory-only-unattended-forbidden`、UI `顾问 · 决策由您本人作出`；真机实窗截图验收未运行）。
- **规格**：§5.10（前置 [ADR-0586](../adr/ADR-0586.md) D2 已就绪）。
- **锁点**：**L1**（`host/bridge-endpoints.ts`）、**L3**、`ADR-0585` 预留槽。
- **允许文件**：`host/bridge-endpoints.ts`、`main/main-playbook-wiring.ts`、`main/domain/automation-store.ts` / `automation-scheduler.ts`、`main/main-domain-wiring.ts`、`assets/experts/pilot/seat-runtime-registry.json`（仅标注协同 owner 更新，或待签认同步）、UI 顾问标注对接文件（若未等 `CUX` 可先在相关组件/copy 挂预留标）、`test/` 对应 spec。
- **步骤**：
  1. **运行态复现先行**：在本地电子环境实测从专家目录发起 `MGT-001` 会话并记录实际错误码；若与静态结论不符，立即停票回报并更新规格。
  2. Red：构造测试验证 `session/create` 接受 `mgt-001`、拒绝 `mgt-999`；Playbook 步骤、Automation 执行器与 `domainEngine.dispatch`（`main-domain-wiring.ts:121`）使用 `mgt-001` 时均被具名拒绝。
  3. 修改 `bridge-endpoints.ts:997` 放行 `mgt-001..003`（仅在明确列出三席下放行，`unknown` 维持原拒绝），显式改写 `host-bridge-endpoints.spec.ts` 原断言并在实施 ADR 说明对 [ADR-0432](../adr/ADR-0432.md) D3 的接续修订。
  4. 在 Playbook、Automation 与 `domainEngine.dispatch` 增加 `mgt-*` 具名拒绝（如 `mgt-advisory-only-unattended-forbidden`）。
  5. 确认 MGT 技能包保持为空、工具清单不变；UI 渲染或对接 `ADR-0585` 顾问徽标与「决策由您本人作出」。
- **验收**：三入口具名拒绝单测 + Host 放行单测 Red → Green；`expert-registry-bundles` 门禁通过；运行时/桌面验收截图确认 MGT 可对话且标顾问。

### NA-03 — 本机 token 上限（解决 `G02` / `X5`；依 `NA-01`）

- **状态**：`done`（2026-12-01 Wave 2C Part 5 落地 [ADR-0593](../adr/ADR-0593.md) D2：`DATA_FILES` 与 `0600` 原子存储、零默认上限、`playbook:<pb>:<run>:` 运行级聚合、回合内 `stop`、非阻塞用户发送告警与 `POST /.sage/settings` `tokenLimits` + UI 闭环）。
- **规格**：§5.3（ADR-0586 D1 已签认分层策略）。
- **允许文件**：`persistence/data-files.ts`、`main/observability/token-limit-store.ts`（新）、`main/observability/run-telemetry.ts`、`main/main-playbook-wiring.ts`、`main/main-domain-wiring.ts`、`main/session/session-channel.ts`、`appservice/contracts.ts` / `L2` 表、`ui/copy-catalog.ts`、`session/session-copy.ts`、对应 spec。
- **步骤**：
  1. 在 [data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts) 注册本机上限与告警记录路径，使用 `writeAtomicJson0600`。
  2. Red：
     - 未设上限（`null`）三入口全放行；
     - 单日上限超出：Automation 到期触发与 `domainEngine.dispatch` 具名拒发 `token-limit-exceeded`；
     - Playbook 运行前缀 `playbook:<pb>:<run>:` 跨步骤累计或 step 中读 `tokenUsage` 超限：触发 `stop` 并按超限失败收口且不发后续步；
     - 用户当场发送：超限不拦，发送成功且写告警记录；
     - `unavailable` 读数永不触发拦截。
  3. 实现单日 + 单会话/Playbook 运行前缀累计器（严格只读 `runs.jsonl` 与实时 `tokenUsage`，互不读取云端 Credits）。
  4. 对接 [Chat-UI/UX 规格](../specs/2026-11-30-chat-ui-ux-dynamic-surface-spec.md) §6 `#13` 输入区条件提示条（用词仅「本机 token 上限」）。
- **验收**：5 类 Red → Green 用例全绿；全文搜索确认无默认数值、无「额度/Credits」混用、不读云端余额；L2 与行数检查通过。

### NA-08 — 四席试点 20 题行为评测基线（解决 `G03`）

- **规格**：§5.8。
- **前置**：4 席（`AGT-001`、`AGT-008`、`AGT-005`、`AGT-045`）共 20 题测试文本获用户签认。
- **允许文件**：`docs/eval/pilot-seat-tasks.v1.json`（新）、`docs/eval/runs/` 捕获报告、`scripts/eval/`（按需要扩展过滤）。
- **步骤**：编制每席 5 题 + 确定性 rubric（`AGT-005` 含 ≥2 题负向拒答测试），跑现状一句话 `prefix` 捕获并签入带摘要基线报告。
- **验收**：20 题确定性可重跑；judge 分数不进门禁退出码。

### NA-09 — 四席试点角色契约 `suffix` 编译（解决 `G01`；依 `NA-08`）

- **规格**：§5.8（含 `{{}}` 防误伤校验与 `ADR-0493 D20` 修订）。
- **允许文件**：`scripts/experts/build-expert-presets.mjs`、`apps/sage-shell/config/sage-expert-presets.patch.yml`、对应测试与修订 `ADR-0493 D20` 的本票 ADR。
- **步骤**：
  1. 取得四席来源 `role-records.json` 文本条目签认。
  2. Red：为四席生成 `suffix`（两行 `产物：…\n边界：…`）超 `400` 字符判红、含 `{{` 或 `}}` 判红、`prefix` 或非试点 49 席任意字节变化判红。
  3. 扩展 `build-expert-presets.mjs` 只对四席渲染 `suffix`；重跑 `NA-08` 对比基线与每回合 token 增量。
- **验收**：门禁 `expert-registry-bundles` 通过；`NA-08` 评测不低于基线方可合入。

### NA-10 — 只读知识检索工具（解决 `G05`；依 `NA-04`、`NA-07`）

- **规格**：§5.9（强锁 `global` 作用域防静态全局 MCP 越权）。
- **允许文件**：`main/knowledge/` 或扩展 `main/commerce-mcp-server.ts` / 独立只读 stdio MCP、工具审计测试。
- **步骤**：
  1. Red：模型入参尝试传 `workspace`/`scope` 时必须被拒绝或强制覆写 `activeWorkspaceRef: null`（`ws:` 作用域条目绝不返回）；`recallEnabled: false` 返回具名不可用。
  2. 实现只读工具，复用 `recallMemory(paths.root, query, limit, { activeWorkspaceRef: null })`，包裹 `sanitizeUntrustedReference` 与 `redactOutboundSecrets`，入工具审计。
  3. 用 `NA-07` 评测集交叉核验返回命中一致。
- **验收**：工作区隔离负测 + 现有标记触发不变测全绿。

### NA-02 — 金额估算（可选；依 `NA-01` + 托管计价裁决）

- **规格**：§5.2（[ADR-0586](../adr/ADR-0586.md) D1 明确不阻塞任何票据）。
- **开工前置**：云端托管计价单位与价格版本已裁决，且用户确认仍需本机估算。
- **允许文件**：`persistence/data-files.ts`、`main/observability/`、只读面板与对应 spec。
- **步骤**：用户在 `DATA_FILES` 注册路由单价表填单价（绝不硬编码）；按未缓存/缓存/输出分别计价；遥测 `v1` 追加可选 `costAmount`/`costCurrency`；全显示位标「估算」，不参与拦截、不动 `billing-store.ts`。

---

## 3. 明确不立项清单（含 Trigger）

| 审计项 | 理由 | 重评估触发条件 |
| --- | --- | --- |
| `G06` 语义通道 | 无基线数据证明词法召回不足 | `NA-07` 基线显示词法 recall 显著不足 |
| `G07` 业务域工具 | 已有 4 确定性算子；外部系统走 MCP 市场 | 用户明确决策内置特定平台连接器 |
| `G08`/`G09`/`G15` | `file` scope 有意设计；其余属仓外方法论对齐 | 方法论方提出明确文档映射任务 |
| `G12` 技能双轨 | 23 项 `SKILL.md` 未物化，SOP 行运行正常 | `NA-04` 统计显示 SOP 行高频被降级 |
| `G13` 自动晋级 | 冲突 [ADR-0520](../adr/ADR-0520.md) 与 [ADR-0501](../adr/ADR-0501.md) 人工防污染闸门 | 证明人工审核成瓶颈且用户拍板修订 |
| `G16`/`G18`/`G20`/`G21`/`G22` | 分别归属无需求、`ADR-0542`、`ADR-0541`/`0543`、非公开发布范围、`ADR-0493 D15` | 对应主规划产生显式范围扩展 |
