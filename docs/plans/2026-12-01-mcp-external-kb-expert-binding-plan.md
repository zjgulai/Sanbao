---
title: Sage 桌面端外部 MCP 知识库接入、专家专属知识库绑定与会话可用性闭环方案
doc_type: plan
module: sage-shell
topic: mcp-external-kb-expert-binding
status: accepted
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
---

# Sage 桌面端外部 MCP 知识库接入、专家专属知识库绑定与会话可用性闭环方案

- 日期：2026-12-01
- 决策：[ADR-0588](../adr/ADR-0588.md)，[决策记录](../notes/proposed/architecture/2026-12-01-mcp-external-kb-expert-binding.md)
- 规范面（to-spec）：[外部 MCP 知识库接入与专家绑定规格](../specs/2026-12-01-mcp-external-kb-expert-binding-spec.md)
- 执行票据（to-ticket）：[外部 MCP 知识库与专家绑定执行票据](2026-12-01-mcp-external-kb-expert-binding-tickets.md)
- 基座与协同基线：[ADR-0008](../adr/ADR-0008.md)（只读 pin `@deepseek-ai/dsh-mcp-client` / `dsh-mcp-manager`）、[ADR-0334](../adr/ADR-0334.md)（write-only 凭据桥）、[ADR-0518](../adr/ADR-0518.md)（local patch 世代重铸）、[ADR-0542](../adr/ADR-0542.md)（桌面复用规格）、[ADR-0560](../adr/ADR-0560.md)（`MODULE_ROSTERS` 与文件行数门禁）、[ADR-0575](../adr/ADR-0575.md)（桌面端静态壳视觉与文案表）、[ADR-0579](../adr/ADR-0579.md)（canonical 原子写）、[ADR-0580](../adr/ADR-0580.md)（`DATA_FILES`）、[ADR-0585](../adr/ADR-0585.md)（Chat-UI/UX Action Dock 与上下文栏）、[ADR-0586](../adr/ADR-0586.md)（`NA-04` 7 级上下文预算与 `NA-10` 全局安全锁）、[ADR-0587](../adr/ADR-0587.md)（工作区双视图与并行锁位）。
- 边界声明：本方案仅产出规划、规格、票据、决策 Note 与 ADR 文档，**不改动任何 `apps/`、`assets/`、`scripts/` 源码与 `$SAGE_ROOT`，不运行构建/测试门禁，不干扰并行后台会话**。所有本地项目根均使用占位符 `<AD_PROJECT_ROOT>`，所有远端鉴权凭证均走 `${credential:MCP_*}` 引用，零明文密钥入库。

---

## 1. 目标范围与核心用户价值

本次优化围绕三个明确目标展开：

1. **打通「扩展 → 连接器 → 添加 MCP」完整闭环**：让用户能通过表单或粘贴标准 `mcpServers` JSON 无损接入本地 `stdio` 与远端 `streamable-http` 外部 MCP 服务，支持保存前实时连通性探测（Probe）、凭据库加密脱敏、精确可写目录白名单、中文业务别名与保存后一键重启挂载。
2. **完成两大外部知识库与 53 位专家个人岗位知识库映射**：将「广告投放知识库」（`kb-agent-qa`）与「NativeAgent知识库」（`kb-nativo`）纳入 Sage 双形态知识库体系，并基于 [expert-registry.json](../../assets/experts/expert-registry.json) 的 53 位内置专家（`MGT-001`–`003`、`AGT-001`–`050`）与自建专家（`USR-*`）建立「核心主绑定 + 强相关协同绑定 + UI 自由增删覆盖」机制。
3. **保障选中知识库在真实会话中稳定可用**：消除多轮对话专家状态丢失、`data-and-commerce-calc` 策略遗漏 `'mcp'`、Seatbelt 拦截写 `staging`、每轮全量审批打断与缺少使用规程/降级提示等问题，让专家与用户勾选知识库后可稳定检索、遵循来源与冲突裁决规程、安全写入提案或质量回执。

---

## 2. 实码深度审计全景（100% 锚定现状代码与上游基座）

### 2.1 外部 MCP 接入层 5 项硬阻塞与体验缺陷

| 编号 | 根因定位（已实测代码） | 阻塞后果 |
| --- | --- | --- |
| **M-01** | [mcp-form.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx#L182-L212) `previewJson()` | `stdio` 分支仅读 `command`/`args`，丢弃 `cwd` 与 `env`（直接引发 `No module named kb_ops`）；`http` 分支仅读 `url`，丢弃 `headers`（导致 `kb-nativo` `Authorization` 鉴权头静默丢失）。 |
| **M-02** | [mcp.ts](../../apps/sage-shell/src/main/extensions/mcp.ts#L145-L151)、[mcp-form.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx#L224-L228) 与 [bridge-endpoints.ts](../../apps/sage-shell/src/host/bridge-endpoints.ts#L2171-L2180) | Bearer Token 明文存入 `$SAGE_ROOT/cordis.local.patch.yml` 并参与 `applyLocalPatchRemint` 字节哈希；上游 `@deepseek-ai/dsh-mcp-client`（`src/credentials.ts`、`src/templates.ts`）已提供 `expandTemplates: true` + `${credential:REF}` + 自动 `[redacted]`，但 `bridge-endpoints.ts` 仅放行 `APP_CREDENTIAL_NAMES` 与模型路由 ref，拒绝 `MCP_*` 凭据写入。 |
| **M-03** | [mcp.ts](../../apps/sage-shell/src/main/extensions/mcp.ts#L163-L189) `wrapStdioConfig()` 与 [sage-seatbelt.ts](../../apps/sage-shell/src/profile/sage-seatbelt.ts#L109-L122) | 10 个只读工具与 `src/kb_ops/logs/mcp_calls.jsonl` 可放行，但 `kb_ingest_propose` 默认写 `<AD_PROJECT_ROOT>/staging`（位于 `cwd` 即 `src/` 之外），将被 Seatbelt 拒绝（`Operation not permitted`）；同时保存期直接把 `sandbox-exec -p ... --` 写回 `cordis.local.patch.yml` 覆盖原 `command`/`args`，导致后续无法无损编辑与重保存。 |
| **M-04** | [mcp-form.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx#L252-L261)、[local-system-runners.ts](../../apps/sage-shell/src/main/local-system-runners.ts#L813-L846) 与 [bridge-endpoints.ts](../../apps/sage-shell/src/host/bridge-endpoints.ts#L1709-L1741) | 列表仅支持新增与删除，缺编辑、中文显示别名（`广告投放知识库`/`NativeAgent知识库`）、保存前探测与一键重启提示；上游 `dsh-mcp-client/src/probe.ts` 已导出 `probeServer(ctx, config)` 但桥端未暴露 `mcp/probe`；且 `isMcpServerView` 使用 `hasExactKeys` 白名单校验，扩展字段须同步升级 DTO 与 L2 矩阵。 |
| **M-05** | [shell.cordis.patch.yml](../../apps/sage-shell/config/shell.cordis.patch.yml#L24-L25) 与上游 `server-context.ts` | 因 `hmr` 禁用，保存 MCP 后必须重启宿主挂载（[main-boot-resilience.ts](../../apps/sage-shell/src/main/main-boot-resilience.ts#L62) 与 [index.ts](../../apps/sage-shell/src/main/index.ts#L1614) 已有 `app.relaunch()` 先例但 MCP 页未暴露）；且上游 `dsh-mcp-client/src/server-context.ts` 会把所有已连接 MCP 的 `instructions` 全量注入全局 `MCP_SERVERS`（order `3100`）。 |

### 2.2 知识库、专家绑定与会话链路 4 项架构断层

| 编号 | 根因定位（已实测代码） | 业务影响 |
| --- | --- | --- |
| **K-01** | [knowledge-store.ts](../../apps/sage-shell/src/main/knowledge/knowledge-store.ts#L29-L37)、[composer-materials-entry.tsx](../../apps/sage-shell/src/product/app/desktop/composer/composer-materials-entry.tsx#L155-L178) 与 [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx#L649-L656) | 知识库索引 `sage.knowledge.bases.v1` 仅支持本地 `notebook.json`，无 `kind: 'mcp'` 外部连接器知识库模型；Composer「资料」菜单只有上传附件与添加文件夹，无知识库勾选入口，唯一方式是在知识中心点击「带入会话」向草稿插入裸文本 `【关联知识库：...】`。 |
| **K-02** | [expert-registry.json](../../assets/experts/expert-registry.json)、[expert-skill-bundles.ts](../../apps/sage-shell/src/product/experts/expert-skill-bundles.ts#L4-L30) 与 [experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx#L288-L330) | 53 位内置专家仅有技能捆绑，无个人/岗位知识库绑定机制与管理面板；自建专家（`USR-*`）仅在资料页展示静态声明 `knowledge` 字符串，写明了「工具与知识范围不代表已授予的运行时能力」。 |
| **K-03** | [session-channel.ts](../../apps/sage-shell/src/main/session/session-channel.ts#L437-L450)、[commerce-session-bridge.ts](../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts#L111-L117) 与 [expert-tool-policy.ts](../../apps/sage-shell/src/product/experts/expert-tool-policy.ts#L28-L35) | `session-channel.ts:449` 在首轮把 `[@preset:...]` 从文本剥离且 `sessions/bindings.json` 仅存 `[matterRef]: sessionId`，导致第 2 轮起 `commerce-session-bridge.ts` 正则匹配不到专家、知识库绑定与规程静默失效；且广告/数据专家命中的 `data-and-commerce-calc` 与合规顾问 `read-only-advisory` 的 `allowedCategories` 未包含 `'mcp'`。 |
| **K-04** | [approval-grants.ts](../../apps/sage-shell/src/main/authority/approval-grants.ts#L161-L169) 与 [expert-tool-policy.ts](../../apps/sage-shell/src/product/experts/expert-tool-policy.ts#L75-L85) | `approval-grants` 对 `scope === 'connector'` 只有整服务器放行与不放行两态：要么用户每调一次 `kb_search`/`kb_read`/`kb_graph` 都弹窗点批准，要么一并把高风险写工具 `kb_ingest_propose` 也免审放行；`kb_feedback`、`kb_ingest_propose` 未在 `summarizeApprovalRisk` 正则中准确分级（含 `ingest`/`propose`/`feedback` 关键词识别缺失）。 |

---

## 3. 目标系统架构与数据流

```mermaid
flowchart LR
  UI_MCP["扩展 → 连接器 (McpForm)"] -->|credentials/set MCP_*| HOST_CRED["Host 凭据库 (write-only)"]
  UI_MCP -->|POST /.sage/extensions/mcp save/probe/restart| MAIN_MCP["Main mcp.ts + mcp-metadata.json"]
  MAIN_MCP -->|bridge mcp/probe| UP_PROBE["dsh-mcp-client probeServer"]
  MAIN_MCP -->|wrapStdioConfig + additionalWritableRoots| PATCH["cordis.local.patch.yml (ADR-0518 remint)"]
  PATCH -->|重启挂载| UP_CLIENT["dsh-mcp-client + ctx.tools (mcp__*)"]

  UI_KB["知识中心 / Composer 资料›知识库"] -->|create-mcp-base / select| MAIN_KB["knowledge-store.ts (local | mcp)"]
  UI_EXP["专家资料页 / 推荐表"] -->|bind/unbind/toggle| MAIN_BIND["expert-kb-bindings.ts"]

  SEND["会话发送 sendWithSelections"] --> BRIDGE["commerce-session-bridge.ts"]
  MAIN_KB --> BRIDGE
  MAIN_BIND --> BRIDGE
  UP_CLIENT -->|mcp/tools 实证| BRIDGE
  BRIDGE -->|Tier 4 NA-04 <=3200字| BAR["&lt;sage_context_bar&gt; + 规程 + 诚实降级"]

  TOOL["模型调用 mcp__server__tool"] --> POLICY["classifyMcpToolClass + approval-grants.ts"]
  POLICY -->|readonly / feedback / write| DOCK["ADR-0585 Action Dock 分层审批"]
```

---

## 4. 两大目标外部知识库接入与治理蓝图

> 合规约定：下文 `<AD_PROJECT_ROOT>` 代表用户本地项目路径占位符；`${credential:MCP_KB_NATIVO_AUTH}` 代表存在 Host 凭据库中的值，运行时由上游 `dsh-mcp-client` 替换，错误与日志强制 `[redacted]`。

### 4.1 「广告投放知识库」（`kb-agent-qa` → 规范名 `kb_agent_qa`）

- **业务定位**：Momcozy 广告投放专家问答库（56 张知识卡 + 281 条原子 QA + 947 节点 / 1976 边领域本体图谱，非实时投放数据源）。
- **连接配置（表单必填）**：
  - 中文显示别名：`广告投放知识库`
  - 名称输入：`kb-agent-qa`（规范工具标识 `kb_agent_qa`，模型侧工具前缀 `mcp__kb_agent_qa__*`）
  - 传输方式：`stdio`
  - 命令：`<AD_PROJECT_ROOT>/.venv/bin/python`
  - 参数：`["-m", "kb_ops.mcp"]`
  - 工作目录（`cwd`，必填绝对路径）：`<AD_PROJECT_ROOT>/src`
  - 环境变量：默认空（可选覆盖 `KB_ROOT` / `STAGING_DIR` / `KB_MCP_LOG`）
  - **额外可写目录（`additionalWritableRoots`，按需选填）**：
    - 默认空：10 个只读工具与 `<AD_PROJECT_ROOT>/src/kb_ops/logs/mcp_calls.jsonl` 正常放行，`kb_ingest_propose` 被 Seatbelt 安全拦截。
    - 需启用知识摄入提案时：显式填入 `<AD_PROJECT_ROOT>/staging`（经物理目录无符号链接校验）。
- **11 个工具清单与审批分级（`classifyMcpToolClass`）**：
  - `readonly`（10 个）：`kb_search`、`kb_get_card`、`kb_get_qa`、`kb_graph_search`、`kb_graph_neighbors`、`kb_graph_path`、`kb_graph_community`、`kb_audit`、`kb_conflicts`、`kb_stats`。
  - `write`（1 个，始终逐次人工审批）：`kb_ingest_propose`。
- **保存与挂载后验收闭环**：
  1. 粘贴含 `cwd` 的 JSON 或通过「广告投放知识库」表单模板预填后，先点「测试连接」触发 `mcp/probe`，预期返回 `ok: true` 与全部 `11` 个工具名，再点保存。
  2. 点击表单顶部的「重启以挂载新连接器」触发受控重启。
  3. 重启后 MCP 列表状态须显示 `已挂载 · 11 个工具对模型可见`，命名空间 `mcp__kb_agent_qa__*` 完整注册，调用 `kb_stats` 返回真实卡片/QA/图谱统计与 commit 摘要。
  4. **分诊映射**：`saved`（待重启）提示重启宿主；`saved-no-tools` 且探测报错 `No module named kb_ops` 明确指向 `cwd` 缺失或 `.venv` 依赖异常；`Operation not permitted` on `kb_ingest_propose` 提示前往连接器补充 `staging` 可写白名单。

### 4.2 「NativeAgent知识库」（`kb-nativo` → 规范名 `kb_nativo`）

- **业务定位**：AI 组织变革项目与 Native Agent 工程方法已确认知识资产（岗位契约、Role Playbook、Preset Blueprint、场景工单、八阶段协同协议、价值流口径、Sage 对照案例、方法论 QA）。
- **连接配置（JSON / 表单等效）**：
  - 中文显示别名：`NativeAgent知识库`
  - 名称输入：`kb-nativo`（规范工具标识 `kb_nativo`，模型侧工具前缀 `mcp__kb_nativo__*`）
  - 传输方式：`streamable-http`
  - 服务地址：`https://agent.sagegogo.com/kb/mcp/`
  - 请求头（凭据脱敏形态）：`Authorization` = `${credential:MCP_KB_NATIVO_AUTH}`（表单内以密码掩码框采集 `Bearer <REDACTED_BEARER_TOKEN>`，提交时先写 Host 凭据库 `MCP_KB_NATIVO_AUTH`，仅将 `${credential:MCP_KB_NATIVO_AUTH}` 写入 `cordis.local.patch.yml` 并自动设为 `expandTemplates: true`）。
- **5 个工具清单与审批分级**：
  - `readonly`（4 个）：`kb_search`、`kb_read`、`kb_graph`、`kb_health`。
  - `feedback`（1 个）：`kb_feedback`（单独回执分级；默认独立确认，可按连接器显式开启随只读放行）。
- **7 条使用规程与 3 条边界（注入 `<sage_context_bar>` 精简版）**：
  - 先检再答：涉及组织设计、AI 岗位边界、场景与产物契约、八阶段协同门禁、价值流口径、工程方法与 Sage 案例时必先 `kb_search`，不得凭先验常识补全项目事实；岗位分身执行场景先检 Playbook/契约。
  - 严格溯源与诚实拒答：引用必带 `source`（如 `来源：qa/agent-network.md Q3`）；覆盖不足明说「知识库仅覆盖到 X」，无命中直说超出范围不猜测；术语保持原文（如「底座运行时」）。
  - 冲突并列与周更飞轮：口径冲突并列各来源并调 `kb_feedback(verdict="comment")`；凡使用检索结果均调一次 `kb_feedback`（`up` / `down` / `comment`）。
  - 安全与降级边界：只读本体+写回执，不可改资产；绝不输出或复述凭证；超时/4xx/5xx 报「项目知识库暂不可用」后基于明确声明继续工作。

---

## 5. 53 位专家 ↔ 个人岗位知识库默认映射矩阵

仓内静态推荐表基于 [expert-registry.json](../../assets/experts/expert-registry.json) 的岗位 `mission` 与 `group` 生成，**完全支持用户在「专家资料页」与「知识中心详情页」双向增删覆盖**；自建专家（`USR-*`）默认不预置硬映射，可在资料页「个人知识库」自由勾选任意本地或 MCP 知识库。

| 目标外部知识库 | 绑定层级 | 专家 ID 与代号 | 岗位名称 | 职责匹配依据 |
| --- | --- | --- | --- | --- |
| **广告投放知识库** (`kb_agent_qa`) | **主绑定 (`primary`)** | `AGT-032` 点火 | 效果广告投放 | 核心业务宿主：预算分配、广告架构诊断、竞价与 ROAS 优化方法论。 |
| 广告投放知识库 (`kb_agent_qa`) | 协同绑定 (`secondary`) | `MGT-002` 地利 | 首席增长官 CGO | 统筹流量、内容、达人与商品可归因增量组合。 |
| 广告投放知识库 (`kb_agent_qa`) | 协同绑定 (`secondary`) | `AGT-021` 北辰 | Amazon业务经营 | Amazon 站内经营增长方案与广告配合诊断。 |
| 广告投放知识库 (`kb_agent_qa`) | 协同绑定 (`secondary`) | `AGT-022` 觅位 | Amazon商品与搜索运营 | 搜索词可见性、关键词结构与广告自然位协同。 |
| 广告投放知识库 (`kb_agent_qa`) | 协同绑定 (`secondary`) | `AGT-023` 自航 | 独立站经营与转化 | Meta / Google 等外站引流承接与独立站转化闭环。 |
| 广告投放知识库 (`kb_agent_qa`) | 协同绑定 (`secondary`) | `AGT-030` 叙事 | 内容与创意策划 | 将需求与产品事实转为可测试广告创意内容。 |
| 广告投放知识库 (`kb_agent_qa`) | 协同绑定 (`secondary`) | `AGT-031` 绘影 | 视觉视频与素材生产 | 按渠道与广告投放诊断结论产出高转化素材。 |
| 广告投放知识库 (`kb_agent_qa`) | 协同绑定 (`secondary`) | `AGT-035` 试真 | 增长实验与增量评估 | 区分真实广告增量、归因偏差与实验显著性。 |
| **NativeAgent知识库** (`kb_nativo`) | **主绑定 (`primary`)** | `AGT-002` 枢衡 | 场景自主编排与异常协调 | 维护场景分类、主岗位选择、Skills 装配与八阶段门禁。 |
| NativeAgent知识库 (`kb_nativo`) | **主绑定 (`primary`)** | `AGT-047` 接桥 | 系统集成与业务工具 | 承接 MCP 接入、工具协议与工程方法契约。 |
| NativeAgent知识库 (`kb_nativo`) | **主绑定 (`primary`)** | `AGT-048` 积知 | 知识技能与Playbook治理 | 直接对齐 Role Playbook、Preset Blueprint 与知识沉淀。 |
| NativeAgent知识库 (`kb_nativo`) | **主绑定 (`primary`)** | `AGT-049` 稳行 | Agent平台与可靠运行 | 对齐底座运行时状态、接管恢复与评测闭环。 |
| NativeAgent知识库 (`kb_nativo`) | **主绑定 (`primary`)** | `AGT-050` 门卫 | 信息安全与权限 | 维护岗位/任务/工具访问边界与权限治理口径。 |
| NativeAgent知识库 (`kb_nativo`) | 协同绑定 (`secondary`) | `MGT-001` 天時 | 首席执行官 CEO | 组织变革 全局资源优先级与跨域取舍决策。 |
| NativeAgent知识库 (`kb_nativo`) | 协同绑定 (`secondary`) | `MGT-003` 人和 | 首席治理官 CGOv | 岗位边界、版本化组织契约与可追溯治理。 |
| NativeAgent知识库 (`kb_nativo`) | 协同绑定 (`secondary`) | `AGT-004` 知人 | 组织能力与人事行政 | AI 岗位组织设计、编制与协同机制。 |
| NativeAgent知识库 (`kb_nativo`) | 协同绑定 (`secondary`) | `AGT-005` 守衡 | 内控审计与独立复核 | 门禁验收、阶段审计与口径一致性复核。 |
| NativeAgent知识库 (`kb_nativo`) | 协同绑定 (`secondary`) | `AGT-009` 定形 | 产品定义与商业立项 | Sage 产品对照案例、规格契约与场景立项。 |
| NativeAgent知识库 (`kb_nativo`) | 协同绑定 (`secondary`) | `AGT-045` 同尺 | 业务口径与主数据 | 价值流口径、术语定义与冲突口径裁决。 |
| NativeAgent知识库 (`kb_nativo`) | 协同绑定 (`secondary`) | `AGT-046` 清源 | 数据工程与质量 | 知识入库数据口径、检索质量与数据产品供给。 |

---

## 6. 交互与视觉体验设计摘要（对齐 `ADR-0575` / `ADR-0585`）

1. **「扩展 → 连接器 → 添加/编辑 MCP」工作台**：
   - 双 Tab 无损切换：**表单**（顶部提供「从模板快速填入：广告投放知识库 / NativeAgent知识库」快捷芯片，含中文别名、名称预览 `serverNamePreview`、HTTPS 头部密码掩码输入、`stdio` 「额外可写目录」折叠高级区）与 **JSON 导入**（完整解析 `command`/`args`/`cwd`/`env` 与 `url`/`headers`，自动识别敏感头并引导脱敏写入凭据库）。
   - **连接验证与生命周期明确化**：页尾提供「测试连接（Probe）」按钮并内联展示阶段结果（连接/列表耗时 + 发现的工具清单）；列表项按四态展示徽章（`未配置`、`已保存 · 待重启挂载`、`已挂载 · N 个工具可用`、`已挂载但无工具 · 附诊断说明`），顶部出现「配置已变更，点击重启 Sage 以挂载新 MCP」即时操作条。
2. **「知识中心」双形态知识库**：
   - 外部 MCP 连接器可在保存成功后一键（或在知识中心「+ 添加外部知识库」）创建关联知识库条目，徽章清晰区分 `本机知识库` vs `外部 MCP 知识库` 及实时挂载态；详情页只读展示「绑定专家列表」与「当前使用规程正文」，保留「前往连接器修改配置」深链（维护单一家原则）。
3. **「专家资料页」个人岗位知识库区**：
   - 紧接 `负责事项` 与 `岗位 Preset 与专属垂类技能包` 之下新增「个人岗位知识库」区块，区分 `默认推荐` 与 `已手动绑定` 标签，支持一键开启/暂停单个知识库绑定或点击「与 TA 对话」时自动带入已启用知识库。
4. **Composer「资料 › 知识库」子菜单与会话 Chips**：
   - 在 [composer-materials-entry.tsx](../../apps/sage-shell/src/product/app/desktop/composer/composer-materials-entry.tsx) 新增第 4 项 `知识库 >` 二级菜单，支持按「本专家绑定优先 / 全部可用库」勾选多份知识库并在输入区上方以轻量 Pill Chip 展示（带实时挂载绿/琥珀状态点），不再向输入框注入破坏排版与隐私的本地路径裸字符串。

---

## 7. 两阶段执行路线与并行锁点管理

为避免干扰当前并行桌面改版任务（如 `BR-03`、[ADR-0587](../adr/ADR-0587.md)），实施切分为互不踩踏的两阶段：

1. **Phase A（`MKB-01`–`MKB-04` · 零冲突预制，可随时并行）**：
   - 只新建/扩充纯逻辑与独立 UI 子模块，**不碰** `page.tsx`、`desktop-sidebar-shell.tsx`、`main/index.ts`、`appservice/`、`persistence/data-files.ts`、`approval-grants.ts`、`route-authority-matrix.json`、`styles.ts`。
   - 内容：JSON 导入+模板凭据解析器、Seatbelt `additionalWritableRoots` 校验器、`classifyMcpToolClass` 与 53 专家默认推荐表、`McpForm` 新版独立组件与 `styles-mcp.ts`、`ExpertKnowledgePanel` 与 `ComposerKnowledgeSubmenu` 独立组件及完整纯函数单元测试。
2. **Phase B（`MKB-05`–`MKB-10` · 串行锁位接线与实机闭环）**：
   - 待并行会话收口后按序占用 `DATA_FILES`（`ADR-0580`）与 **L2 路由授权矩阵**（`route-authority-matrix.json`、`contracts.ts`、`local-system-runners.ts`、`protocol.ts`）：
     - `MKB-05`：Host `MCP_*` 凭据准入 + `mcp/probe` 桥端点 + `mcp.ts` 元数据解耦包装；
     - `MKB-06`：双形态 `knowledge-store.ts` + 专家绑定 store + `/.sage/knowledge` / `/.sage/extensions/mcp` 扩展（含 `restart-host`）与 L2 矩阵同步；
     - `MKB-07`：`approval-grants.ts` `toolClass` 分层与 `expert-tool-policy.ts` 补齐 `'mcp'`；
     - `MKB-08`：多轮 `activePresetId` + `activeKnowledgeBaseIds` 持久化路由、`commerce-session-bridge.ts` `<sage_context_bar>` `NA-04` Tier 4 注入；
     - `MKB-09`：桌面四面 UI 接线（扩展/知识中心/专家/Composer + Action Dock）与 `ui/copy-catalog.ts`；
     - `MKB-10`：全量自动化门禁与「广告投放知识库 / NativeAgent知识库」双库真机 E2E 验收（见 [执行票据](2026-12-01-mcp-external-kb-expert-binding-tickets.md)）。
