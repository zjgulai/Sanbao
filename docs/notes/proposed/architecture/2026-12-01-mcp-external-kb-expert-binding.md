---
title: ADR-0588 外部 MCP 知识库接入、专家专属知识库绑定与分层审批架构记录
doc_type: note
lifecycle: proposed
class: architecture
status: proposed
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
adr: ADR-0588
---

# ADR-0588 外部 MCP 知识库接入、专家专属知识库绑定与分层审批架构记录

- 日期：2026-12-01
- 对应决策：[ADR-0588](../../../adr/ADR-0588.md)
- 优化方案：[外部 MCP 知识库接入与专家绑定方案](../../../plans/2026-12-01-mcp-external-kb-expert-binding-plan.md)
- 规范文档：[外部 MCP 知识库接入与专家绑定规格](../../../specs/2026-12-01-mcp-external-kb-expert-binding-spec.md)
- 执行票据：[外部 MCP 知识库与专家绑定执行票据](../../../plans/2026-12-01-mcp-external-kb-expert-binding-tickets.md)

## Problem

在将两个具体外部知识库（本地 `stdio` 型「广告投放知识库」`kb-agent-qa` 与远端 `streamable-http` 型「NativeAgent知识库」`kb-nativo`）接入 Sage 并匹配到专属专家时，实码审计暴露九项结构与安全缺陷：

1. **JSON 导入丢弃核心字段**：[mcp-form.tsx](../../../../apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx#L182-L212) `previewJson()` 仅读 `command`/`args` 与 `url`，丢弃 `cwd`/`env`（致 `kb-agent-qa` 报 `No module named kb_ops`）与 `headers`（致 `kb-nativo` 丢失鉴权头）。
2. **远端鉴权密钥明文落盘且脱敏渠道阻断**：[mcp.ts](../../../../apps/sage-shell/src/main/extensions/mcp.ts#L145-L151) 将 `headers` 明文写进 `$SAGE_ROOT/cordis.local.patch.yml` 并进入 `applyLocalPatchRemint` 字节哈希；上游 `@deepseek-ai/dsh-mcp-client`（`src/credentials.ts`、`src/templates.ts`）已提供 `${credential:REF}` 运行时展开与自动 `[redacted]`，但 [bridge-endpoints.ts](../../../../apps/sage-shell/src/host/bridge-endpoints.ts#L2171-L2180) 拒绝非模型路由的 `MCP_*` 凭据名写入。
3. **Seatbelt 写约束与编辑保存双破坏**：[mcp.ts](../../../../apps/sage-shell/src/main/extensions/mcp.ts#L174-L189) 与 [sage-seatbelt.ts](../../../../apps/sage-shell/src/profile/sage-seatbelt.ts#L109-L122) 使 `kb-agent-qa` 的 10 个只读工具可用，但写提案工具 `kb_ingest_propose` 写入 `cwd`（`src/`）外的 `staging/` 目录会被拦截；且 `wrapStdioConfig()` 保存期直接把 `sandbox-exec` 写回 `cordis.local.patch.yml` 覆盖原 `command`/`args`，妨碍二次编辑。
4. **缺少连通探测、编辑态、中文别名与宿主重启触发**：`dsh-mcp-client/src/probe.ts` 已导出无副作用 `probeServer`，但桥端仅暴露 `mcp/tools`；列表无法编辑与按中文别名识别；`hmr` 禁用下未提供保存后受控重启引导；[local-system-runners.ts](../../../../apps/sage-shell/src/main/local-system-runners.ts#L813-L846) 的 `hasExactKeys` 限制了视图与动作直扩。
5. **知识库体系与专家系统断层**：[knowledge-store.ts](../../../../apps/sage-shell/src/main/knowledge/knowledge-store.ts) 只有本地 `notebook.json`；[composer-materials-entry.tsx](../../../../apps/sage-shell/src/product/app/desktop/composer/composer-materials-entry.tsx) 无知识库选区；[expert-registry.json](../../../../assets/experts/expert-registry.json) 53 位内置与自建 `USR-*` 专家缺乏个人知识库绑定；[session-channel.ts](../../../../apps/sage-shell/src/main/session/session-channel.ts#L449) 剥离 `[@preset:...]` 且 `sessions/bindings.json` 不存 `presetId`，导致 [commerce-session-bridge.ts](../../../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts#L112-L117) 第 2 轮起丢失专家绑定与规程；[expert-tool-policy.ts](../../../../apps/sage-shell/src/product/experts/expert-tool-policy.ts#L28-L35) 的 `data-and-commerce-calc` 与 `read-only-advisory` 漏掉 `'mcp'`。
6. **审批粒度过粗与风险误判**：[approval-grants.ts](../../../../apps/sage-shell/src/main/authority/approval-grants.ts#L161-L169) 的 `connector` 授权不区分只读检索与写入提案，`summarizeApprovalRisk()` 仅靠窄正则匹配导致 `kb_ingest_propose` / `kb_feedback` 未精准分级。

## Decision

经用户 2026-12-01 六项 `/grill-me` 决策确认（全部采纳推荐方案），形成架构裁决 D1–D6：

1. **D1 · Host `MCP_*` 凭据展开、`mcp/probe` 探测与受控重启**：`bridge-endpoints.ts` 在 `credentials/describe|set|unset` 放行 `MCP_[A-Z0-9_]{2,60}`（禁止加入 `PLATFORM_CREDENTIAL_NAMES` 或 `credentials/resolve`，write-only 边界见 [ADR-0334](../../../adr/ADR-0334.md)）；HTTP 鉴权头存 `${credential:MCP_*}` 并启 `expandTemplates: true` 保留 `cordis.local.patch.yml` 封口契约（[ADR-0518](../../../adr/ADR-0518.md)）；在 [protocol.ts](../../../../apps/sage-shell/src/protocol.ts) 新增只读 `mcp/probe` 调上游 `probeServer`；补齐 JSON 完整导入、编辑、中文别名与 `/.sage/extensions/mcp` `restart-host` 动作。
2. **D2 · 严格默认只读 + 显式 `additionalWritableRoots` 白名单 + 原值解耦**：保持 `stdio` 默认仅 `cwd` + `/tmp` + `tmpdir` 可写；提供最多 4 项显式额外可写目录（复物理路径/反符号链接校验并硬拒绝 `$SAGE_ROOT` 与系统根目录），按需放行 `<AD_PROJECT_ROOT>/staging`；原始未包装配置单独存盘 `DATA_FILES.extensionsMcpMetadata`（[ADR-0580](../../../adr/ADR-0580.md)），`cordis.local.patch.yml` 在保存/探测时动态包装。
3. **D3 · 双形态知识库模型与统一选区**：[knowledge-store.ts](../../../../apps/sage-shell/src/main/knowledge/knowledge-store.ts) 向后兼容扩展 `kind?: 'local' | 'mcp'` 与 `mcpBinding`；传输/鉴权参数单一归口「扩展 → 连接器」；在「知识中心」与 Composer「资料 › 知识库」统一呈现与勾选，替代向草稿拼接本地路径裸文本（兼容既有文本格式）。
4. **D4 · 核心主绑定 + 协同绑定 53 专家推荐表与 UI 自由覆盖**：新增静态推荐 JSON 与本机覆盖层 `DATA_FILES.knowledgeExpertBindings`；预置「广告投放知识库（`kb_agent_qa`：主 `AGT-032`，协 `MGT-002`、`AGT-021`/`022`/`023`/`030`/`031`/`035`）」与「NativeAgent知识库（`kb_nativo`：主 `AGT-002`/`047`/`048`/`049`/`050`，协 `MGT-001`/`003`、`AGT-004`/`005`/`009`/`045`/`046`）」；支持内置与自建 `USR-*` 专家在资料页自由开关、增删覆盖。
5. **D5 · 多轮上下文持久化路由与 `NA-04` 对齐**：不触动 [session-bindings.ts](../../../../apps/sage-shell/src/main/session/session-bindings.ts) 单一映射，新增 `DATA_FILES.sessionsContextBindings` 持久化每件事项 `activePresetId` 与已选知识库；每轮向 `<sage_context_bar>` 注入经 `mcp/tools` 实证的激活规程（单库 `<= 1600` 字、总计 `<= 3200` 字，纳入 [ADR-0586](../../../adr/ADR-0586.md) `NA-04` 第 4 级有序降级），未挂载或不可达时注入明确诚实降级声明，非绑定库加防误调提示；同步修正 `expert-tool-policy.ts` 补齐 `'mcp'`。
6. **D6 · 审批三分层（`readonly` / `feedback` / `write`）与两阶段排期**：[approval-grants.ts](../../../../apps/sage-shell/src/main/authority/approval-grants.ts) 扩展 `toolClass` 分层，`classifyMcpToolClass` 对未知工具 fail-closed 判 `'write'`；支持整连接器放行全部只读检索工具，禁止对 `'write'`（如 `kb_ingest_propose`）颁布长效免审，`'feedback'` 独立授权且支持连接器显式开关；按 Phase A（`MKB-01`–`MKB-04` 零冲突预制）→ Phase B（`MKB-05`–`MKB-10` 串行锁位接线与实机闭环）实施。

## Alternatives considered

1. **挂载 `@deepseek-ai/dsh-mcp-manager` 实现免重启热加载**：未采纳。动态管理插件在运行期改写注册表与 `cordis.local.patch.yml` 的组合边界，直接冲击 [ADR-0518](../../../adr/ADR-0518.md) 世代封口与 `runtimeInventory` 观测一致性；采用 `mcp/probe` 保存前实时验证 + 保存后一键 `restart-host` 可在不碰运行时基座封口模型的前提下闭环体验。
2. **自动放行 `stdio` MCP 工作目录上级项目根的写权限**：未采纳。自动向上放宽写权会把整个代码库与数据目录暴露给子进程误写风险；采用显式可配置的 `additionalWritableRoots` 白名单既可让 10 个只读工具零配置运行，也能按需仅开放 `staging/`。
3. **按 53 位专家在 `sage-expert-presets.patch.yml` 中分别隔离挂载 MCP 客户端**：未采纳。这会在多专家并发时重复拉起多个重型 Python 或 SSE 子进程并耦合构建期生成的 `sage-expert-presets.patch.yml`；采用共享注册 + 会话持久化 `ActiveBases` 与 `<sage_context_bar>` 动态规程路由即可实现低成本精准隔离。
4. **保持既有整连接器（connector）免审授权或纯逐次弹窗**：未采纳。整连接器放行会让 `kb_ingest_propose` 跳过人工写入确认，而纯逐次弹窗在单轮多次 `kb_search`/`kb_graph`/`kb_feedback` 调用下严重打断对话；三分层精确切分风险与效率。

## Consequences

- **正面**：彻底打通本地 Python `.venv` stdio 与远端加密 HTTP 两类外部 MCP 知识库的配置、脱敏、探测、挂载、多轮专家自动路由、严格溯源/反馈飞轮及安全分层审批闭环；Phase A 四张票据可零冲突先行。
- **约束与门禁**：`MKB-05`/`MKB-06` 须串行占用 `DATA_FILES`（[ADR-0580](../../../adr/ADR-0580.md)）与 **L2 路由授权矩阵**（[route-authority-matrix.json](../../../../apps/sage-shell/src/appservice/route-authority-matrix.json)）；`MKB-09` 须在并行桌面改版收口后接入 `page.tsx`、`experts.tsx` 与 `styles-shell.ts`（不增 [styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts) 行数）；旧 `knowledge/bases/index.json` 与 `approvals/grants.v1` 数据须保持 100% 向后兼容；任何文档、推荐表与测试夹具禁止写入真实 Bearer Token 与本机用户绝对路径。
- **本次产出范围**：仅完成方案、规格、票据、本 Note 与 [ADR-0588](../../../adr/ADR-0588.md) 登记，零代码修改，未触碰并行会话。
