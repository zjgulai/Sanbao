---
title: Sage 桌面端外部 MCP 知识库接入、专家专属知识库绑定与分层审批规格（to-spec）
doc_type: architecture
module: sage-shell
topic: mcp-external-kb-expert-binding
status: accepted
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
---

# Sage 桌面端外部 MCP 知识库接入、专家专属知识库绑定与分层审批规格

- 日期：2026-12-01
- 状态：accepted（架构与交互裁决已于 2026-12-01 签认，见 [ADR-0588](../adr/ADR-0588.md)；产品代码未改）。
- 决策：[ADR-0588](../adr/ADR-0588.md)，[决策记录](../notes/proposed/architecture/2026-12-01-mcp-external-kb-expert-binding.md)。
- 方案面：[优化方案](../plans/2026-12-01-mcp-external-kb-expert-binding-plan.md)。
- 执行票据：[执行票据](../plans/2026-12-01-mcp-external-kb-expert-binding-tickets.md)。
- 遵循基线：[ADR-0518](../adr/ADR-0518.md)、[ADR-0560](../adr/ADR-0560.md)、[ADR-0575](../adr/ADR-0575.md)（[DESIGN.md](../../apps/sage-shell/DESIGN.md)、[copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts)）、[ADR-0579](../adr/ADR-0579.md)、[ADR-0580](../adr/ADR-0580.md)、[ADR-0585](../adr/ADR-0585.md)、[ADR-0586](../adr/ADR-0586.md)、[ADR-0587](../adr/ADR-0587.md)。

---

## 1. 权威边界与单一事实家（P-07）

| 事实域 | 唯一权威归属（禁止第二份复制品） |
| --- | --- |
| **MCP 传输/鉴权/沙箱挂载行** | `$SAGE_ROOT/cordis.local.patch.yml`（经 [mcp.ts](../../apps/sage-shell/src/main/extensions/mcp.ts) 写并调用 [generation-remint.ts](../../apps/sage-shell/src/main/runtime/generation-remint.ts) 封口）；人类可读未包装原配置与连接器扩展元数据存 `DATA_FILES.extensionsMcpMetadata`（仅作回显编辑与分类覆写，运行始终以 `cordis.local.patch.yml` + `mcp/tools` 为准）。 |
| **MCP 密钥原文** | Host `ctx.credentials` 凭据库（键名匹配 `/^MCP_[A-Z0-9_]{2,60}$/u`）；Main、Renderer、日志与 `cordis.local.patch.yml` 永远只持有 `${credential:MCP_*}` 引用符，绝对零明文落盘与回显。 |
| **实时挂载状态与可见工具列表** | Host `mcp/tools` 读 `ctx.tools.schemas()`（[bridge-endpoints.ts](../../apps/sage-shell/src/host/bridge-endpoints.ts#L1709-L1741)）；保存前试跑由 Host `mcp/probe` 调用上游 `dsh-mcp-client/src/probe.ts` `probeServer` 提供。 |
| **知识库目录与双形态定义** | `$SAGE_ROOT/knowledge/bases/index.json`（[knowledge-store.ts](../../apps/sage-shell/src/main/knowledge/knowledge-store.ts) `sage.knowledge.bases.v1`）。外部知识库只存业务别名、关联 `mcpServerName` 与使用规程，传输/鉴权不双份存储。 |
| **专家 ↔ 知识库绑定** | 仓内静态推荐 JSON 只读兜底 + 本机覆写文件 `DATA_FILES.knowledgeExpertBindings`（[expert-registry.json](../../assets/experts/expert-registry.json) 53 位内置与自建 `USR-*` 统一索引）。 |
| **工具审批分层与授权账本** | `<root>/approvals/grants.v1`（[approval-grants.ts](../../apps/sage-shell/src/main/authority/approval-grants.ts) `sage.approval-grants.v1`）与固定分类函数 `classifyMcpToolClass`。 |

---

## 2. 持久化数据结构与向后兼容契约

所有新旧写盘动作一律通过 `writeAtomicJson0600`（[ADR-0579](../adr/ADR-0579.md)）完成，且相对路径与唯一写者模块同步登记进 [data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts) 的 `DATA_FILES` 与 `DATA_FILE_WRITERS`（[ADR-0580](../adr/ADR-0580.md)、[ADR-0581](../adr/ADR-0581.md)、[ADR-0582](../adr/ADR-0582.md)）。

### 2.1 `DATA_FILES` 新增条目

1. `extensionsMcpMetadata`: `'extensions/mcp-metadata.json'`
2. `knowledgeExpertBindings`: `'knowledge/expert-bindings.json'`
3. `sessionsContextBindings`: `'sessions/context-bindings.json'`（承载每件事项 `matterRef` 的持久化 `activePresetId` 与手动勾选 `selectedKnowledgeBaseIds`，**不触动** [session-bindings.ts](../../apps/sage-shell/src/main/session/session-bindings.ts) 服务的 `sessions/bindings.json` `{ [matterRef]: sessionId }` 单一映射）。

### 2.2 连接器元数据表 `extensions/mcp-metadata.json`

```ts
export const MCP_METADATA_SCHEMA = 'sage.mcp.metadata.v1'

export interface McpConnectorMetadataEntry {
  readonly serverName: string               // /^[A-Za-z0-9_-]{1,32}$/
  readonly displayName: string              // 中文别名，如 "广告投放知识库"、"NativeAgent知识库"，1..64 字
  readonly transport: 'stdio' | 'streamable-http'
  /** 未施加 sandbox-exec 包装的原始传输配置，仅用于表单无损回显与二次编辑；header 仅存 ${credential:...} 引用 */
  readonly stdio?: {
    readonly command: string
    readonly args: readonly string[]
    readonly cwd: string
    readonly env: Readonly<Record<string, string>>
    readonly additionalWritableRoots: readonly string[] // 0..4 项，经物理路径与黑名单校验
  }
  readonly http?: {
    readonly url: string
    readonly headers: Readonly<Record<string, string>>
  }
  readonly credentialRefs: readonly string[] // 本连接器引用的 MCP_* 凭据键名
  readonly allowFeedbackWithReadonly?: boolean // 默认 false；为 true 时 readonly connector grant 一并覆盖 feedback 类工具
  readonly updatedAt: string
}
```

### 2.3 双形态知识库索引 `sage.knowledge.bases.v1`

在 [knowledge-store.ts](../../apps/sage-shell/src/main/knowledge/knowledge-store.ts#L29-L37) `KnowledgeBaseRecord` 中向后兼容增加可选字段（旧记录缺省即 `'local'`，`parseRecord` 保留无条件兼容）：

```ts
export type KnowledgeBaseKind = 'local' | 'mcp'

export interface McpKnowledgeBinding {
  readonly mcpServerName: string            // 例如 "kb_agent_qa" 或 "kb_nativo"
  readonly usageProtocol: string            // 注入提示词的使用规程（<= 2048 字，运行时截断 <= 1600 字）
  readonly unavailableFallbackText: string  // 服务未挂载/不可用时的诚实声明话术
  readonly recommendedPresetRef?: string    // 如 "kb-agent-qa" | "kb-nativo" 预置模板 id
}

export interface KnowledgeBaseRecord {
  readonly baseId: string
  readonly name: string
  readonly kind?: KnowledgeBaseKind       // 缺省按 'local' 读取，不破坏既有本地库
  readonly scope: 'user' | 'workspace'
  readonly workspaceRefs: readonly string[]
  readonly documentCount: number            // kind === 'mcp' 时反映最新已知可见工具数（仅元数据展示，真值以运行时 mcp/tools 为准）
  readonly updatedAt: string
  readonly citationEnabled?: boolean
  readonly mcpBinding?: McpKnowledgeBinding // 仅当 kind === 'mcp' 时存在且必填
}
```

### 2.4 专家 ↔ 知识库绑定覆盖表 `knowledge/expert-bindings.json`

```ts
export const EXPERT_KB_BINDINGS_SCHEMA = 'sage.knowledge.expert-bindings.v1'

export interface ExpertKnowledgeBindingRecord {
  readonly expertId: string                 // 53 位 MGT-*/AGT-* 或自建 USR-*
  readonly baseId: string                   // 对应 knowledge/bases/index.json 中的 baseId
  readonly role: 'primary' | 'secondary'
  readonly enabled: boolean
  readonly origin: 'recommended' | 'user'   // recommended 为对默认推荐的启用/关闭覆盖；user 为用户新增绑定
  readonly updatedAt: string
}
```

解析规则（Read-time Merge）：
1. 读取所有 `kind === 'mcp'` 的已创建知识库及其中 `recommendedPresetRef`（或 `mcpServerName`）命中的静态推荐专家表。
2. 以 `expert-bindings.json` 中 `(expertId, baseId)` 覆盖或追加绑定关系；未落盘推荐外部知识库时展示「未接入 · 点击前往接入或绑定」，绝不伪造已可用状态。

### 2.5 审批授权账本扩展 `sage.approval-grants.v1`

在 [approval-grants.ts](../../apps/sage-shell/src/main/authority/approval-grants.ts#L35-L47) `ApprovalGrant` 中向后兼容扩展：

```ts
export type McpToolClass = 'readonly' | 'feedback' | 'write'
export type ApprovalGrantToolClassScope = McpToolClass | 'all'

// ApprovalGrant 新增可选字段（旧 sealed 记录缺省视为 'all'）：
readonly toolClass?: ApprovalGrantToolClassScope
```

匹配规则（`coversMatch`）：
- `grant.scope !== 'connector'` 时行为不变。
- `grant.scope === 'connector'` 时：先校验 `approvalConnectorId(input.toolName) === grant.ref`。
- 再确定当前请求的实际层级 `actualClass = classifyMcpToolClass(input.toolName)`。
- 有效覆盖集合：
  - `grant.toolClass` 缺省或为 `'all'`：仅保留向后兼容，**新UI颁发的授权严禁生成 `'all'`**（除非用户显式选旧版）；
  - `grant.toolClass === 'readonly'`：仅当 `actualClass === 'readonly'` 时覆盖；若连接器元数据 `allowFeedbackWithReadonly === true` 且 `actualClass === 'feedback'` 时可一并覆盖；**永远不覆盖 `actualClass === 'write'`**；
  - `grant.toolClass === 'feedback'`：仅覆盖 `'feedback'`；
  - `grant.toolClass === 'write'`：新建 grant **禁止持久化长效 write 授权**（即使尝试写入，`register()` 对 `scope === 'connector' && toolClass === 'write'` 在 `allowedOnce === false` 时拒绝），`kb_ingest_propose` 强制逐次确认。

---

## 3. 安全凭据桥与 Host Bridge 契约

### 3.1 `credentials/*` 扩展 `MCP_*` 仅写命名空间

1. **命名规则**：定义 `export const MCP_CREDENTIAL_NAME = /^MCP_[A-Z0-9_]{2,60}$/u`（[ADR-0334](../adr/ADR-0334.md) 边界下 `credentialRef` 合法识别符）。
2. **`bridge-endpoints.ts` 放行**：在 `credentials/describe`、`credentials/set`、`credentials/unset`（[bridge-endpoints.ts](../../apps/sage-shell/src/host/bridge-endpoints.ts#L2171-L2180)）中，允许 `MCP_CREDENTIAL_NAME.test(name)` 通过 `addressable` 检查。
3. **写后不回显守卫**：`MCP_*` 绝不加入 `PLATFORM_CREDENTIAL_NAMES`（[instance-credential.ts](../../apps/sage-shell/src/main/authority/instance-credential.ts#L21)），也不开放给 `credentials/resolve`；只有 Host 运行时 `dsh-mcp-client/src/credentials.ts` `McpTemplateBinding`（在同一 Host 进程内 `ctx.get('credentials')`）能在请求发出前毫秒级展开 `${credential:MCP_*}` 并立即把解析值加入 `this.secrets` 做全错误/日志 `[redacted]` 替换。
4. **表单自动脱敏管线**：
   - 用户通过表单或 JSON 粘贴 `Authorization: Bearer <secret>` 时，前端与 Main 协作提取凭据名（例如 `MCP_KB_NATIVO_AUTH`）后，Main 先调 `credentials/set` 把整段头值（或 Bearer 值）写入 Host 凭据库，再把 `headers.Authorization` 规范化替换为 `${credential:MCP_KB_NATIVO_AUTH}`，同时设置 `config.expandTemplates = true` 写入 `cordis.local.patch.yml`。
   - 对非 Bearer/API-Key 头部（如自定义无密元数据头）保留普通值；对命中 `/authorization|api[-_]?key|token|secret|cookie/iu` 的头名默认走密码框掩码与凭据库替换。

### 3.2 新增只读桥端点 `mcp/probe`

1. **`protocol.ts` 注册**：在 `BRIDGE_ENDPOINT_MODES`（[protocol.ts](../../apps/sage-shell/src/protocol.ts#L373)）新增 `'mcp/probe': 'read'`。
2. **Host 处理逻辑（[bridge-endpoints.ts](../../apps/sage-shell/src/host/bridge-endpoints.ts)）**：
   - 接收经过 Main 校验与 Seatbelt 包装后的 `Config`（严格按 `dsh-mcp-client` `Config` 字段白名单重建，支持可选临时未保存凭据映射 `ephemeralCredentials?: Record<string, string>`，仅活在该次请求异步栈中，用完即焚、零日志打印）。
   - 构造临时 scoped `Context`（当有 `ephemeralCredentials` 且 `expandTemplates: true` 时包一层只读凭证覆盖，优先读临时值再回退 `ctx.get('credentials')`），调用 `@deepseek-ai/dsh-mcp-client` 导出的 `probeServer(probeCtx, config, { timeoutMs: 10_000 })`。
   - 返回结构：`{ ok: boolean, stage?: 'connect' | 'list', message?: string, serverInfo?: { name?: string, version?: string }, toolNames?: readonly string[], truncated?: boolean, durationMs: number }`；凡经过 `McpTemplateBinding` 的错误文本自动脱敏。

---

## 4. Seatbelt 沙箱精准可写边界与未包装元数据分离

1. **运行态包装与编辑原值解耦**：[mcp.ts](../../apps/sage-shell/src/main/extensions/mcp.ts#L174-L189) 的 `wrapStdioConfig(config, sageRoot, additionalWritableRoots)` 仅在写入 `$SAGE_ROOT/cordis.local.patch.yml` 的 `config` 与派发 `mcp/probe` 前调用；原始 `command`、`args`、`cwd`、`env`、`additionalWritableRoots` 保留在 `extensions/mcp-metadata.json`。
2. **`additionalWritableRoots` 安全校验**：
   - 数量上限：`0..4` 项，单条路径 `<= 512` 字节，无 NUL 字符。
   - 物理目录与反符号链接：必须存在、为目录（`statSync(physical).isDirectory()`）、且 `relative(inputPath, physical) === ''`（拒绝 symlink 别名绕过）。
   - **硬拒绝黑名单**（发现任一直接 `refused: 'mcp-writable-root-forbidden'`）：
     - `$SAGE_ROOT` 及其任意子目录（含先于 write allow 判断的 `readDenyRoots` 重叠检查）；
     - `/`、`$HOME` 用户主目录根、`/System`、`/usr`、`/bin`、`/sbin`、`/etc`、`/Library`、`/Applications`；
     - 仓库自身应用代码根以外或空字符串。
   - `kb-agent-qa` 示例：当用户按提示仅填 `cwd = <AD_PROJECT_ROOT>/src` 时，10 个只读工具与 `src/kb_ops/logs/mcp_calls.jsonl` 正常放行；当用户显式在「额外可写目录」加入 `<AD_PROJECT_ROOT>/staging` 时，`kb_ingest_propose` 可写 `staging/`，其余 `<AD_PROJECT_ROOT>` 源码与 `$SAGE_ROOT` 仍处于 Seatbelt 不可写/不可读保护下。

---

## 5. `/.sage/extensions/mcp`、`/.sage/knowledge` 与宿主受控重启契约

为控制 **L2 路由授权矩阵**增量，全部动作优先收敛在既有两对路由并同步更新 [contracts.ts](../../apps/sage-shell/src/appservice/contracts.ts)、[local-system-runners.ts](../../apps/sage-shell/src/main/local-system-runners.ts) 与 [route-authority-matrix.json](../../apps/sage-shell/src/appservice/route-authority-matrix.json)：

1. **`McpServerView` 兼容扩展**（同步放行 `local-system-runners.ts` `isMcpServerView` 允许键值）：
   - 必填原有 5 键：`id`、`serverName`、`transport`、`state`、`tools`。
   - 新增扩展键：`displayName`、`expandTemplates`、`credentialRefs`、`boundKnowledgeBaseId`（`string | null`）、`editableConfig`（脱敏后的原始形态：`command`/`args`/`cwd`/`envKeys`/`additionalWritableRoots` 或 `url`/`headerEntries` 其中含密头部仅返回 `{ name, credentialRef, configured: true }` 不返回明文值）、`allowFeedbackWithReadonly`（`boolean`）。
2. **`/.sage/extensions/mcp` POST 动作并集**：
   - `save`：新增或按 `serverName` 幂等更新，支持传入 `displayName`、`credentialWrites?: Record<string, string>`、`additionalWritableRoots`、`allowFeedbackWithReadonly`、`autoCreateKnowledgeBase?: { name, usageProtocol, bindRecommendedExperts }`。返回 `{ state: 'saved', server, restartRequired: boolean, createdBaseId?: string }`。
   - `delete`：删除 `cordis.local.patch.yml` 行、移除 `mcp-metadata.json` 记录、同步清除引用但不再使用的 `MCP_*` 凭据（可选）并将关联 MCP 知识库标为连接器已移除。
   - `probe`：传入与 `save` 相同的表单草稿（不写入 `cordis.local.patch.yml`，不触发 `remint`），经 `mcp/probe` 实测连通性与工具列表并返回 `{ state: 'probed', result }`。
   - `restart-host`：遵循 `admitLocalSystemWrite` 鉴权与活跃回合检查（若有会话正在执行工具写入，先返回 `{ state: 'refused', code: 'session-busy-confirm-required' }`，用户确认强制重启或无活跃写流时响应返回后执行 `app.relaunch(); app.exit(0)`）。
3. **`/.sage/knowledge/bases` POST 动作扩展**：
   - 保留现有本地库动作（`base-create`、`note-append`、`document-import`、`citation-toggle`）100% 兼容。
   - 新增：`mcp-base-create`、`mcp-base-update`、`expert-binding-set`（`{ expertId, baseId, role, enabled }`）、`expert-binding-remove`。

---

## 6. 多轮专家知识库路由与 `<sage_context_bar>` 注入规范

### 6.1 会话上下文持久化解析

1. **专家状态跨轮持久化**：在 `session-channel.ts`（首轮或切换专家 `ensureSession` / `send`）与 `main-session-satellites.ts` 中，将生效的 `presetId`（`inferredPreset ?? boundSessionPreset`）持久化写入 `DATA_FILES.sessionsContextBindings` 的 `[matterRef].activePresetId`；并在通过 `session/read` 回读远端会话 metadata 携带 `preset` 时同步自愈恢复，彻底消除第 2 轮专家丢失。
2. **激活知识库集合并集公式**：
   - `A_manual`：用户在 Composer「资料 › 知识库」为该 `matterRef` 勾选的知识库（存在 `sessionsContextBindings[matterRef].selectedBaseIds`）；
   - `A_expert`：若当前存在 `activePresetId`（或关联 `expertId`），从 `expert-kb-bindings` 读取该专家 `enabled === true` 且未在本会话被用户手动取消（`excludedBaseIds`）的知识库；
   - `ActiveBases = dedup(A_manual ∪ A_expert)`（最多保留前 `4` 个）。

### 6.2 `expert-tool-policy.ts` 与 `<sage_context_bar>` `NA-04` 对齐

1. **`expert-tool-policy.ts` 调整**：在 `data-and-commerce-calc`、`read-only-advisory` 与 `workspace-authoring` 的 `allowedCategories` 中按边界纳入 `'mcp'`（针对受控外部连接器只读/授权调用），同时在 `promptDirective` 保留写工具与系统命令最小权限红线。
2. **精简规程注入与诚实降级**：
   - 仅当 `ActiveBases` 非空时，`commerce-session-bridge.ts` 查询实时 `liveMcpTools`（由调用链注入缓存的 `mcp/tools` 结果）：
     - **已挂载（`tools.length > 0`）**：注入 `<mcp_knowledge_protocol base="..." server="mcp__..." state="mounted">` 块，含精简规程、工具总览及冲突/回执提醒；单库严格上限 **`1,600` 字符**，多库总上限 **`3,200` 字符**。
     - **已保存未重启（`saved`）或无工具/断连（`saved-no-tools` / 桥不可达）**：注入明确不可用状态 `<mcp_knowledge_protocol ... state="unavailable">`，要求模型首句或结论前声明对应 `unavailableFallbackText`（如「项目知识库暂不可用」），严禁凭常识编造项目/投放库未覆盖事实。
   - **非相关专家隔离守卫**：当存在已挂载 MCP 知识库但不在当前会话 `ActiveBases` 中时，附加 1 行轻约束（`< 120` 字符）：`【未绑定的外部 MCP 服务仅在用户明确点名时按需调用，不主动作为默认事实来源】`。
   - **`NA-04` 预算归属**：上述块归入 [ADR-0586](../adr/ADR-0586.md) 定义的 7 级尾部上下文降级序的 **第 4 级（知识卡行）**，永远处于 `<sage_context_bar>` 消息尾部的动态段，保持系统前置 KV Cache 字节级稳定。

### 6.3 两大外部库运行时注入精简规程模板

- **广告投放知识库（`kb_agent_qa`）精简模板（约 460 字）**：
  - 范围：Momcozy 广告投放方法论、诊断框架、本体图谱与历史案例（非实时投放数据）。
  - 检索顺序：先 `mcp__kb_agent_qa__kb_search` 定位，再用 `kb_get_card` / `kb_get_qa` 取全文；实体关系优先走 `kb_graph_search` → `kb_graph_neighbors` / `kb_graph_path` / `kb_graph_community`。
  - 冲突裁决：凡输出含 `[待确认]` 或争议点，先调 `kb_conflicts` 核对裁决口径，已裁决主口径优先、未裁决才并列；引用标明卡片或 QA 来源路径。
  - 写提案边界：仅当用户明确要求入库外部资料时调用 `kb_ingest_propose` 投递 staging 待人审。
- **NativeAgent知识库（`kb_nativo`）精简模板（约 540 字）**：
  - 范围：AI 组织变革、AI 岗位契约/Playbook/Preset Blueprint、场景工单、八阶段协同协议、价值流口径、工程方法与 Sage 对照案例。
  - 必查与先手：涉及上述主题必先调 `mcp__kb_nativo__kb_search` 再 `kb_read(source)` / `kb_graph(entity)`，禁止凭先验补全项目事实；岗位分身执行场景先检本岗位 Playbook 与契约。
  - 溯源与未知声明：引用带 `source`（如 `来源：qa/agent-network.md Q3`）；覆盖不足明说「知识库仅覆盖到 X」，无命中直说超出范围不猜测；术语保持原文（如「底座运行时」）。
  - 冲突与回执飞轮：口径冲突并列各来源，每次使用检索结果均调 `kb_feedback(qmid, verdict, comment)`（`up` / `down` / `comment`）。
  - 安全与异常：只读本体+写回执，不可修改知识资产；绝不输出或复述 Token/凭证；超时或 4xx/5xx 报「项目知识库暂不可用」后继续作答。

---

## 7. 工具分级审批矩阵（`classifyMcpToolClass`）

| 分类规则 / 工具模式 | 分级 (`McpToolClass`) | `summarizeApprovalRisk` 风险徽章 | 授权持久化规则 |
| --- | --- | --- | --- |
| 已知只读清单与只读前缀：`kb_search`, `kb_get_*`, `kb_read`, `kb_graph*`, `kb_audit`, `kb_conflicts`, `kb_stats`, `kb_health`, 以及 `^(?:get\|read\|list\|search\|query\|fetch\|stats\|health\|audit\|conflicts\|graph)(?:_\|$)` | **`readonly`** | `低风险 · 外部知识库只读检索` | 审批卡片提供「允许本连接器全部只读检索工具（长期/本会话）」；不覆盖 write/feedback。 |
| 轻量回执：`kb_feedback`, `^(?:feedback\|report_outcome)(?:_\|$)` | **`feedback`** | `中风险 · 提交质量回执` | 独立授权，或连接器开启 `allowFeedbackWithReadonly: true` 时随 readonly 自动放行。 |
| 写与未知工具：`kb_ingest_propose`, `ingest`, `propose`, `write`, `create`, `update`, `delete`, `post`, `put`, `patch`, `push`, `merge`, `send` **及任何未识别名称（fail-closed 默认值）** | **`write`** | `高风险 · 外部连接器写操作` | 禁止颁发持久连接器级免审，必须每次弹窗经用户人工点按确认。 |

Action Dock（[ADR-0585](../adr/ADR-0585.md)）接入方式：不破坏既有 `allowed-once` / `rejected` 核心协议；在审批卡片动作栏新增按分级的授权选项按钮（仅当 `toolClass === 'readonly'` 或 `'feedback'` 时显示「记住此连接器只读类工具」），`kb_ingest_propose` 卡片仅提供「允许这一次」与「拒绝」两个按钮。

---

## 8. 视觉、文案与模块化门禁（`ADR-0560` / `ADR-0575`）

1. **目录与行数约束（[ADR-0560](../adr/ADR-0560.md)）**：
   - 新增组件全部落入 `MODULE_ROSTERS` 已登记子目录（`main/extensions/`、`main/knowledge/`、`product/experts/`、`product/app/desktop/extensions/`、`product/app/desktop/experts/`、`product/app/desktop/composer/`），不增加顶层文件。
   - [styles.ts](../../apps/sage-shell/src/product/app/desktop/styles.ts)（当前近 `800` 行）保持冻结不扩写，新建 MCP 表单/状态样式独立放置于 `product/app/desktop/extensions/styles-mcp.ts`（`< 250` 行）并在桌面壳汇总样式表按现有样式拆分范式引入。
   - 各新建/修改 `.ts`/`.tsx` 严格控制在 `<= 550` 行（远低于 `800` 行上限）。
2. **视觉与无障碍对齐（[ADR-0575](../adr/ADR-0575.md)）**：
   - 零新增 [theme-tokens.ts](../../apps/sage-shell/src/product/theme-tokens.ts) 全局变量，复用 `--sage-surface`、`--sage-border`、`--sage-success`、`--sage-warning`、`--sage-danger` 语义色板与 `4px` 栅格。
   - 删除连接器、清除凭据、强制重启等危险确认统一复用 [dialog.tsx](../../apps/sage-shell/src/product/app/desktop/ui/dialog.tsx) `Modal` + 明确后果说明，禁止使用浏览器 `window.confirm`。
   - 所有中文提示语、徽章标签、降级文案与失败原因翻译统一归口 [copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts) `DESKTOP_COPY.mcp` 与 `DESKTOP_COPY.knowledge`。
