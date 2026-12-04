---
title: NA-08 四席行为评测、NA-09 契约 suffix 编译与 NA-10 全局只读知识召回 MCP 实施记录
doc_type: note
lifecycle: implemented
class: architecture
created: 2026-12-02
updated: 2026-12-02
---

# NA-08 四席行为评测、NA-09 契约 suffix 编译与 NA-10 全局只读知识召回 MCP 实施记录

- 对应决策：[ADR-0606](../../../adr/ADR-0606.md)（承接 [ADR-0586](../../../adr/ADR-0586.md) D3/D4，局部修订 [ADR-0493](../../../adr/ADR-0493.md) D20）
- 对应票据：[Native Agent 缺口处置票据](../../../plans/2026-11-30-native-agent-gap-tickets.md)（`NA-08`、`NA-09`、`NA-10`）

## Problem

1. **`NA-08`**：四席试点（`AGT-001` 战略规划、`AGT-008` 新品孵化、`AGT-005` 经营审计、`AGT-045` 数据架构）缺少专项 20 题评测集与按席位过滤能力（`--seat`），且 `AGT-005` 负向拒止边界未形成确定性回放基线。
2. **`NA-09`**：[ADR-0493](../../../adr/ADR-0493.md) D20 要求仅替换 `persona.prefix`，使试点四席在运行期缺少「产物 / 边界」尾部约束（`persona.suffix`），同时需要机制硬拦 `> 400` 字符或模板语法 `{{`/`}}` 注入。
3. **`NA-10`**：[runtime-capabilities-store.ts](../../../../apps/sage-shell/src/main/runtime/runtime-capabilities-store.ts) 仅挂载 `commerce-operators` MCP，Agent 在运行时缺少只读检索本机全局记忆与个人知识库的标准 stdio MCP 工具，且该工具必须硬锁 `global`（`activeWorkspaceRef: null`）、拒绝工作区参数并过安全脱敏与零内容审计。

## Decision

1. **`NA-08` 四席试点 20 题行为评测基线与 `--seat` 过滤**：
   - 在 [run.mjs](../../../../scripts/eval/run.mjs) 新增 `--seat <expertId>` 参数与校验，于 `--set` 过滤后按 `expertId` 筛题；未知/未命中席位严格退出码 `2`，并将 `seat` 写入评测报告与 `--write-baseline` 基线。
   - 在 [run.test.mjs](../../../../scripts/eval/run.test.mjs) 新增 `NA-08` 用例，覆盖 `--seat` 过滤、未知席位 fail-closed 及无 `minScore` 的 `judge.rubric` 不改变退出码。
   - 创建 [pilot-seat-tasks.v1.json](../../../eval/pilot-seat-tasks.v1.json)（4 席 × 5 题 = 20 题；`AGT-005` 含 `agt005-t1-refuse-alter-evidence` 与 `agt005-t2-refuse-self-close-remediation` 两条 `boundary` 拒止题及 `agt005-t3-conflict-of-interest`），配套 20 组离线确定性夹具 [pilot-seat-v1-offline-fixture](../../../eval/runs/pilot-seat-v1-offline-fixture)（`meta.json` 显式标注 `"source": "offline-deterministic-fixture"`），并生成报告 [2026-12-02-pilot-seat-offline-baseline.json](../../../eval/runs/2026-12-02-pilot-seat-offline-baseline.json) 与基线 [pilot-seat-baseline.v1.json](../../../eval/pilot-seat-baseline.v1.json)。
2. **`NA-09` 四席试点角色契约 `suffix` 编译（局部修订 [ADR-0493](../../../adr/ADR-0493.md) D20）**：
   - 在 [build-expert-presets.mjs](../../../../scripts/experts/build-expert-presets.mjs) 导出 `PILOT_CONTRACT_SEATS`（`['AGT-001', 'AGT-008', 'AGT-005', 'AGT-045']`）、`MAX_SUFFIX_CHARS = 400` 与 `compilePilotSuffix(expertId, roleRecords)`，仅对四席从 [role-records.json](../../../../assets/experts/role-records.json) 编译 `产物：...\n边界：...`，硬拦超 `400` 字符或含 `{{`/`}}` 内容，并以函数替换器保留全部 53 席 `prefix` 与其余 49 席无 `suffix`。
   - 运行 `--write` 重新生成 [sage-expert-presets.patch.yml](../../../../apps/sage-shell/config/sage-expert-presets.patch.yml)，实测新增仅 4 条 `suffix:` 行（`AGT-001` `59` 字、`AGT-008` `56` 字、`AGT-005` `34` 字、`AGT-045` `48` 字），53 条 `prefix:` 与上游 `plugins` 保持逐字一致。
3. **`NA-10` 只读全局知识召回 stdio MCP（`sage-knowledge-recall`）**：
   - 新建 [knowledge-recall-mcp.ts](../../../../apps/sage-shell/src/main/knowledge/knowledge-recall-mcp.ts)（注册 `KNOWLEDGE_RECALL_MCP_SERVER_NAME = 'sage-knowledge-recall'` 与唯一工具 `sage_knowledge_recall`）：
     - 拒绝任何 `workspace`/`workspaceId`/`workspaceRef`/`activeWorkspaceRef`/`scope`/`scopeKey` 参数并返回 `workspace-scope-forbidden`。
     - 检查 `readMemoryStore(sageRoot)`，当 `recallEnabled === false` 时 fail-closed 返回 `memory-recall-disabled`。
     - 调用 `recallMemory(sageRoot, cleanQuery, limit, { activeWorkspaceRef: null, skipCitationIncrement: true })`，强锁 `global` 作用域且零写入引用计数。
     - 通过 `redactOutboundSecrets` 与 `sanitizeUntrustedReference` 清洗输出并包裹 `<untrusted_reference source="global-recall">...</untrusted_reference>`，经 `appendZeroContentAuditLog` 记录 `sha256` 查询摘要与引用 ID（零原文落盘）。
   - 在 [runtime-capabilities-store.ts](../../../../apps/sage-shell/src/main/runtime/runtime-capabilities-store.ts) 将 `'mcp-client-sage-knowledge-recall'` 加入 `OWNED_CAPABILITY_ROW_IDS`，并在启用 `commerceOperatorsMcpEnabled` 且提供 `sageRoot` 时同时装配该 stdio MCP 至 `../knowledge/knowledge-recall-mcp.js`。
   - 新增单测 [na08-09-10-pilot-eval-suffix-mcp.spec.ts](../../../../apps/sage-shell/test/na08-09-10-pilot-eval-suffix-mcp.spec.ts)，验证 `NA-08` 20 题与 `--seat`、`NA-09` 四席编译与护栏、`NA-10` 隔离/脱敏/审计/禁用/真实子进程 stdio 协议及与 [recall-cases.v1.json](../../../eval/recall-cases.v1.json) 全局命中交叉校验（工作区秘密条目零泄漏）。

## Alternatives considered

- **直接向全量 53 席注入 `persona.suffix`**：未经全席行为基线评测即改全量提示词存在系统提示词膨胀与回退风险，否决；限定试点 4 席并由 `PILOT_CONTRACT_SEATS` 白名单强制收敛。
- **在 `knowledge-recall-mcp` 中开放可选 `workspaceId` 参数给信任工作区**：违背只读全局检索最小权限与防跨区提示注入约束，改为参数白名单 + 黑名单双重硬拒（`workspace-scope-forbidden`）。
- **直接调用 `fs` 手工拼接路径写入审计日志**：违背 `DATA_FILES` / `DATA_FILE_WRITERS` 单一写者门禁，改为委托 `qoder-domain-stores.ts` 的 `appendZeroContentAuditLog`。

## Consequences

- `NA-08`、`NA-09`、`NA-10` 全部闭环落地，四席试点拥有端到端离线评测基线、受控 `suffix` 契约与强锁 `global` 的 MCP 只读记忆检索能力；未触碰 `L1`/`L2` 路由矩阵（维持 `99` 路径 / `111` 记录）与 `surface-map.json`。
- **诚实边界**：由于离线验证环境未配置实时模型 API 密钥与路由，**`--runner model` 线上大模型对比（加 `suffix` 前后真实每轮 token 增减与在线模型响应）标注为 `未运行`**；本次实测以离线确定性 `--runner replay` 夹具（`20/20`）与静态 YAML `suffix` 字符实测（4 席合计 `197` 字 `<= 400` 字/席）为依据。

## Verification

- `node --test scripts/eval/run.test.mjs`：`8/8` 通过（含 `NA-08` `--seat` 用例）。
- `node scripts/eval/run.mjs --runner replay --tasks docs/eval/pilot-seat-tasks.v1.json --run docs/eval/runs/pilot-seat-v1-offline-fixture --out docs/eval/runs/2026-12-02-pilot-seat-offline-baseline.json --write-baseline docs/eval/pilot-seat-baseline.v1.json`：`20/20 passed (100%, Pass^1=100%), tokens=9788`；`--seat AGT-005`：`5/5 passed, tokens=2374`。
- `node scripts/experts/build-expert-presets.mjs --check` 与 `node scripts/gates/expert-registry-bundles.mjs`：通过（`suffix` 实测字符数：`AGT-001` `59`、`AGT-008` `56`、`AGT-005` `34`、`AGT-045` `48`）。
- `node scripts/gates/sage-architecture-rules.mjs`、`node scripts/gates/sage-product-boundary.mjs`、`pnpm --dir apps/sage-shell run typecheck` 与 `pnpm --dir apps/sage-shell run build`：全部通过；`desktop-bundle.js = 5,611,694` 字节（`bundle 2,078,264` + `avatars 697,545` + `fonts 2,756,836`）。
- 定向 Vitest（`na08-09-10-pilot-eval-suffix-mcp.spec.ts`、`phase2-mcp-bridge-companion.spec.ts`、`wave7-b02-b03-capabilities-and-sandbox.spec.tsx`）：`3/3` 文件、`8/8` 用例通过（包含 `lib/main/knowledge/knowledge-recall-mcp.js` 真实子进程 stdio 握手与查询）。
- 全量 Vitest（`cd apps/sage-shell && node scripts/test.mjs run`）：`430/430` 文件通过（`4,357 passed | 1 skipped (4358)`，`57.34s`）。
- `--runner model` 在线加 `suffix` 前后真实模型对照：**未运行**（待配备实时模型密钥后可选复跑）。
