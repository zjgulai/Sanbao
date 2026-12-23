# Bridge Endpoints Wave 2 拆分计划（`bridge-endpoints.ts`）

- 日期：2026-12-23
- 状态：implemented-plan（Wave H2 审计闭合，供 `ADR-0709` 交叉引用）
- 适用文件：`apps/sage-shell/src/host/bridge-endpoints.ts`（当前 3,717 行）

## Problem

`apps/sage-shell/src/host/bridge-endpoints.ts` 目前是 host 进程唯一受控桥接执行器，单文件同时承担：

1. **共享契约与服务接口定义（L1–L268）**：`BridgeOutcome`、`BridgeContext`、`BridgeCallDeps`、session/workspace/file/skills/plan/agents/terminals/commands/goals/jobs/schedule/officeToPdf/MCP probe 等外部服务形状。
2. **会话工具白名单与工具服务 hook（L269–L548）**：`extractSessionRuntimeToolWhitelistFromText`、`filterToolSchemasForSessionPolicy`、`ensureToolsServiceHooked`、`applySessionRuntimeToolWhitelist`、`readSessionEffectiveTools`。
3. **解析/校验/错误分类纯函数（L550–L793、L1266–L1434）**：base64、plain-data、path/workspace/request 校验、provider 错误分类、`parseMcpProbeConfig` 与 `redactEphemeralText`。
4. **sealed credential overlay 与凭据端点（L794–L910、L3025–L3169）**：`credentials/resolve` 名称白名单、`hydrateSealedCredentialOverlay`、`credentials/setSealed` / `unsetSealed` / `describe` / `set` / `unset`。
5. **model-config seam 与端点（L911–L1310、L3170–L3477）**：模型路由 profile 解析、目录/目录模型读取、revision/credential 绑定、`modelConfig/save|remove|test|catalog|providers|models|provider-models|default`。
6. **单函数巨量端点分发（L1443–L3477，`resolveBridgeCall` 约 2,035 行）**：settings/workspace/session/attachments/skills/questions/commands/goals/plan-mode/approvals/terminals/jobs/schedule/mcp/tools/extensions/session search/page/projections/workspaceFiles/officeToPdf/credentials/modelConfig 全部分支耦合在一个函数体内。
7. **流式端点（L3478–L3717，`resolveBridgeStreamCall`）**：`workspace/follow`、`session/control`、`session/follow`、`workspaceFiles/changes` 与帧推送/静默窗口工具。

单文件导致的治理风险：

- 任一改动必须触碰 3,700 行热文件；多分支并行修改冲突率高，且审核者难以区分配置夹具、凭据、文件、模型路由与流式端点各自的边界。
- 现有安全测试依赖源码文本扫描与全文件服务消费登记：
  - `apps/sage-shell/test/host-bridge-endpoints.spec.ts:565` 直接读取 `bridge-endpoints.ts` 源码并匹配 `endpoint === '…'`，用于证明每个已处理端点都在 `BRIDGE_ENDPOINTS` 白名单中。
  - `scripts/gates/sage-service-consumption.json` 以 `apps/sage-shell/src/host/bridge-endpoints.ts` 为单位登记 26 项 `ctx.get` 服务消费。
  - `apps/sage-shell/src/profile/layout.ts:33` 显式列出构建进 host bundle 的 `host/*.js` 文件；新增 host 模块必须同步登记。
  - `apps/sage-shell/src/base/env-registry.ts` 将部分环境变量 owner 指向 `host/bridge-endpoints.ts`。
- Wave 2 审计中 `bridge-endpoints.ts` 仍需接收多处修复（凭据 overlay、MCP probe、model-config 边界），继续在单文件堆叠会扩大冲突与回归面。

## Decision

采用“**先按职责抽取纯/域子模块，再用薄门面保持公开入口不变**”的策略推进 Wave 2 拆分，分阶段迁移、每阶段保持行为零变化：

### 目标模块边界（全部位于 `apps/sage-shell/src/host/bridge/`）

| 新模块 | 承接内容（当前行段） | 说明 |
| --- | --- | --- |
| `bridge/contracts.ts` | 共享类型、`BridgeContext`/`BridgeCallDeps`、外部服务窄接口（L1–L268） | 只放类型与纯协议形状；无 I/O、无 `ctx.get` |
| `bridge/request-parsers.ts` | base64/plain-data/request/workspace/path 校验、错误分类、MCP probe 配置解析（L550–L793、L1266–L1310、L1350–L1434） | 纯函数，最容易先迁并补独立单测 |
| `bridge/session-tool-policy.ts` | 会话白名单解析、schema 过滤、tools service hook、有效工具读取（L269–L548） | 仅暴露白名单/挂钩接口；无端点分发 |
| `bridge/credentials.ts` | 凭据名称白名单、sealed overlay、`credentials/*` 端点（L794–L910、L3025–L3169） | 保持 `hydrateSealedCredentialOverlay` 公开导出语义（`bridge-endpoints.ts` re-export） |
| `bridge/model-config.ts` | model-config seam、目录/路由读取、`modelConfig/*` 端点（L911–L1310、L3170–L3477） | 保持 ADR-0339/0343/0344 输入输出严格一致 |
| `bridge/workspace-files.ts` | `resolveFileScope`、`workspaceFiles/*` 端点、`workspace/follow` 与 `workspaceFiles/changes` 流式端点（L1288–L1349、L2949–L3024、L3533–L3557、L3666–L3717） | 文件范围与二进制/范围读取边界独立 |
| `bridge/session-endpoints.ts` | session 生命周期、prompt、附件、questions、commands、goals、plan-mode、approvals、terminals、jobs、schedule、skills、session search/page/projections/fork/rename/durable、以及 `session/control`、`session/follow` 流式端点（L1443–L2948、L3558–L3665 中移除 workspace-files 后的部分） | 按子域再分内部小函数，但对外仍通过统一 `resolveBridgeCall` / `resolveBridgeStreamCall` 进入 |
| `bridge/domain-endpoints.ts` | `settings/*`、`directory/pick`、workspace CRUD、`mcp/*`、`tools/catalog`、`extensions/plugin-inventory`、`officeToPdf/render`（L1447–L1520、L1544–L1600、L2238–L2672、L2996–L3024） | 与 session 无关的工作区/扩展/MCP 端点 |
| `bridge/stream.ts` | 帧发射器、静默窗口 `nextFrameOrQuiet`、`resolveBridgeStreamCall` 编排（L3478–L3717） | 保持 `BridgeStreamEmitter` 与帧上限语义 |
| `bridge/dispatch.ts` | 端点分发表（`endpoint -> handler`）与统一 `resolveBridgeCall` 入口 | 仅做 allowlist 前置检查、参数解包与委派 |
| `bridge-endpoints.ts`（保留门面） | re-export 既有公开 API 与 `BRIDGE_ENDPOINTS`；内部分派调用 `bridge/dispatch.ts` | 现有 import 方零改动 |

### 迁移顺序（每步独立提交、全量回归）

1. **阶段 0（无行为变化基线）**：补充 `bridge-endpoints.ts` 行为特征测试（`host-bridge-endpoints.spec.ts`、`instance-credential.spec.ts`、`mcp-kernel/tools`、`workspace-list.spec.ts`、`t4-production-wiring-turnmux-power.spec.ts` 已覆盖主路径）；记录当前 3,717 行分段索引与本计划。
2. **阶段 1：纯函数与类型**：抽出 `bridge/contracts.ts`、`bridge/request-parsers.ts`；`bridge-endpoints.ts` 仅保留 re-export 与 import。验证源码文本扫描测试（白名单/服务消费）仍能通过或同步更新扫描目标列表。
3. **阶段 2：低耦合域**：迁出 `bridge/session-tool-policy.ts`、`bridge/credentials.ts`、`bridge/model-config.ts`；保持 `hydrateSealedCredentialOverlay`、`extractSessionRuntimeToolWhitelistFromText`、`filterToolSchemasForSessionPolicy`、`readSessionEffectiveTools` 的门面导出。
4. **阶段 3：端点分发瘦身**：将 `resolveBridgeCall` 的 `if (endpoint === ...)` 分支按 domain 迁入 `session-endpoints.ts` / `domain-endpoints.ts` / `workspace-files.ts`，`bridge/dispatch.ts` 建立静态端点表（`readonly Map` 或显式 switch），保留 `endpoint === '…'` 文本/静态校验可核对性。
5. **阶段 4：流式端点**：抽出 `bridge/stream.ts`，`resolveBridgeStreamCall` 保留原签名委托；回归 `workspace-list.spec.ts`、`t4-production-wiring-turnmux-power.spec.ts`。
6. **阶段 5：门面收口与门禁联动**：
   - 更新 `apps/sage-shell/src/profile/layout.ts`，将每个新 `host/bridge/*.js` 加入 host materialization 清单（`test/layout.spec.ts` 必须同步）。
   - 更新 `scripts/gates/sage-service-consumption.json`：把 26 个服务消费按新模块拆分登记，保证未登记/多登记都判红（由切片 D 在合龙时统一执行）。
   - 更新 `src/base/env-registry.ts` 中 `host/bridge-endpoints.ts` owner（迁至实际读取模块或在门面保留）。
   - 更新 `host-bridge-endpoints.spec.ts` 白名单源码扫描：递归扫描 `host/bridge/*.ts` 与门面，确保“每个 handler 都有 `BRIDGE_ENDPOINTS` 条目”守卫不因拆文件失效。

### 兼容与安全不变量

- `BRIDGE_ENDPOINTS` 集合与现有协议帧类型/字段名完全不变。
- `resolveBridgeCall(ctx, endpoint, payload, deps)`、`resolveBridgeStreamCall(...)`、`hydrateSealedCredentialOverlay(...)` 导出路径与签名不变（从 `bridge-endpoints.ts` re-export）。
- 权限拒绝、凭据写入只写不读、MCP probe/smoke-check、model-config 脱敏与 SSRF 守卫行为逐分支保持不变。
- 每阶段跑 `pnpm --dir apps/sage-shell run typecheck` 与受影响 vitest 套件；阶段 5 跑全量 host/bridge 相关测试与 `node scripts/gate.mjs --scope sage`。

## Alternatives considered

- **继续保持单文件，只做局部补丁**：改动成本最低，但无法解决 3,700 行热文件的合并冲突、审核半径与安全边界混杂问题，Wave 2 之后仍会复发；拒绝。
- **一次性重写整个 bridge 协议与端点**：虽然能得到理想模块结构，但会改变大量稳定协议与 host/main 调用方契约，回归风险极高；拒绝。
- **只拆 `resolveBridgeCall` 为多个文件、不抽纯函数**：仍保留各服务耦合与 `ctx.get` 分散登记难题，收益有限；拒绝。
- **把 bridge 端点搬回 main 进程或合并进单路由文件**：违反 ADR-0198 host/main 边界与 `sage-service-consumption` 门禁口径；拒绝。

## Consequences

- `bridge-endpoints.ts` 从 3,717 行收缩为薄门面（预计 < 250 行），职责按 `bridge/*` 子模块隔离（SRP），便于后续安全修复与单元测试。
- 新增 9 个 host 文件必须同步进入 `profile/layout.ts` 构建清单，并更新 `sage-service-consumption.json` 与 `env-registry.ts` owner；这是切片 D/合龙期的显式前置检查。
- `host-bridge-endpoints.spec.ts` 的源码扫描必须升级为跨文件扫描，否则拆分后可能产生“空集通过”的假绿（P-17 风险）；阶段 5 必须加入负向自测（故意漏登记一个 handler，扫描必须判红）。
- 对公开行为零影响：main、renderer、host `index.ts`、既有测试 import 路径保持原样。
- 本 Note 作为 `ADR-0709` 的交叉引用输入；ADR 编号与状态由切片 D/协调者登记。
