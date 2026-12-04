---
title: Sage 桌面端外部 MCP 知识库与专家绑定执行票据（MKB-01–MKB-10）
doc_type: workflow
module: sage-shell
topic: mcp-external-kb-expert-binding-tickets
status: stable
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
---

# Sage 桌面端外部 MCP 知识库与专家绑定执行票据

- 日期：2026-12-01
- 状态：stable（架构裁决见 [ADR-0588](../adr/ADR-0588.md)；按「先不改动源码、等待并行会话完成」原则保持待开工状态）。
- 决策：[ADR-0588](../adr/ADR-0588.md)，[决策记录](../notes/proposed/architecture/2026-12-01-mcp-external-kb-expert-binding.md)。
- 方案面：[优化方案](2026-12-01-mcp-external-kb-expert-binding-plan.md)。
- 规范面：[规格文档](../specs/2026-12-01-mcp-external-kb-expert-binding-spec.md)（下文简称「规格 §x」）。
- 路径缩写：`M/` = `apps/sage-shell/src/main/`；`H/` = `apps/sage-shell/src/host/`；`PR/` = `apps/sage-shell/src/profile/`；`PE/` = `apps/sage-shell/src/product/experts/`；`D/` = `apps/sage-shell/src/product/app/desktop/`；`AS/` = `apps/sage-shell/src/appservice/`；`T/` = `apps/sage-shell/test/`。

---

## 0. 执行总纲、并行锁点与阶段门

| 票据 | 阶段 | 前置依赖 | 并行锁点 / 规避边界 | 改动范围（链接 = 既有文件；反引号 = 新建文件） | 核心验收方式 |
| --- | --- | --- | --- | --- | --- |
| `MKB-01` | Phase A（**`done`** · Wave 2B Part 3） | 无 | **无锁冲突**（纯函数新建模块，不碰 `page.tsx`/`main/index.ts`/`L2`；`DATA_FILES.extensionsMcpMetadata` 已登记） | `` `M/extensions/mcp-config-codec.ts` ``、`` `M/extensions/mcp-metadata-store.ts` ``、`` `T/mcp-config-codec.spec.ts` `` | 纯单测覆盖 JSON `cwd`/`env`/`headers` 解析、`${credential:MCP_*}` 脱敏、`additionalWritableRoots` 黑名单拒绝 |
| `MKB-02` | Phase A（**`done`** · Wave 2B Part 2） | 无 | **无锁冲突** | `` `assets/experts/expert-kb-recommendations.json` ``、`` `PE/expert-kb-protocol.ts` ``、`` `PE/mcp-tool-classifier.ts` ``、`` `T/mcp-tool-classifier.spec.ts` `` | 单测覆盖 53 位映射校验、`kb_agent_qa` 10+1 分级、`kb_nativo` 4+1 分级、未知工具 fail-closed 为 `write` |
| `MKB-03` | Phase A（**`done`** · Wave 2B Part 4） | `MKB-01`, `MKB-02` | **无锁冲突**（独立组件与独立样式 `styles-mcp.ts`，不改 `styles.ts`） | `` `D/extensions/mcp-form-v2.tsx` ``、`` `D/extensions/mcp-preset-templates.ts` ``、`` `D/extensions/styles-mcp.ts` ``、`` `T/desktop-mcp-form-v2.spec.tsx` `` | 组件单测覆盖双库一键模板、`cwd`/`headers` JSON 无损导入、密码掩码、`additionalWritableRoots` 与探测态 |
| `MKB-04` | Phase A（**`done`** · Wave 2B Part 4） | `MKB-02` | **无锁冲突**（独立渲染子模块，暂不挂主壳） | `` `D/experts/expert-knowledge-panel.tsx` ``、`` `D/composer/composer-knowledge-submenu.tsx` ``、`` `T/desktop-expert-kb-ui.spec.tsx` `` | 组件单测覆盖专家绑定切换、Composer「资料 › 知识库」子菜单多选与状态徽章 |
| `MKB-05` | Phase B（**`done`** · Wave 2C Part 2） | `MKB-01` + 并行收口 | 占 **`DATA_FILES`** 登记 + **`protocol.ts`**（不碰 L2 HTTP 矩阵） | [data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts)、[protocol.ts](../../apps/sage-shell/src/protocol.ts)、[bridge-endpoints.ts](../../apps/sage-shell/src/host/bridge-endpoints.ts)、[mcp.ts](../../apps/sage-shell/src/main/extensions/mcp.ts)、[mcp-config-codec.ts](../../apps/sage-shell/src/main/extensions/mcp-config-codec.ts)、[sage-seatbelt.ts](../../apps/sage-shell/src/profile/sage-seatbelt.ts)、`` `T/mcp-bridge-seatbelt.spec.ts` `` | 集成单测覆盖 `MCP_*` write-only 写入、`mcp/probe` 试跑、Seatbelt 与原配置解耦及 `$SAGE_ROOT` 拒绝 |
| `MKB-06` | Phase B（**`done`** · Wave 2C Part 2） | `MKB-05` | **L2 路由授权矩阵串行窗口** | [knowledge-store.ts](../../apps/sage-shell/src/main/knowledge/knowledge-store.ts)、`` `M/knowledge/expert-kb-bindings.ts` ``、[contracts.ts](../../apps/sage-shell/src/appservice/contracts.ts)、[local-system-runners.ts](../../apps/sage-shell/src/main/local-system-runners.ts)、[route-authority-matrix.json](../../apps/sage-shell/src/appservice/route-authority-matrix.json)、[app-service-options.ts](../../apps/sage-shell/src/main/app-service-options.ts)、[main-session-satellites.ts](../../apps/sage-shell/src/main/main-session-satellites.ts)、`` `T/knowledge-mcp-bindings.spec.ts` `` | `sage-route-authority` + `sage-architecture-rules` 全绿 + 双形态读写 & 重启前置确认单测 |
| `MKB-07` | Phase B（**`done`** · Wave 2C Part 3） | `MKB-02`, `MKB-05` | 串行改权威审批表与工具策略 | [approval-grants.ts](../../apps/sage-shell/src/main/authority/approval-grants.ts)、[tool-catalog.ts](../../apps/sage-shell/src/main/session/tool-catalog.ts)、[expert-tool-policy.ts](../../apps/sage-shell/src/product/experts/expert-tool-policy.ts)、`` `T/mcp-approval-tiers.spec.ts` `` | 单测证明 `readonly` 连接器授权放行 `kb_search`/`kb_stats`、拒绝覆盖 `kb_ingest_propose`、且 `feedback` 遵循开关 |
| `MKB-08` | Phase B（**`done`** · Wave 2C Part 3） | `MKB-06`, `MKB-07` | 会话通道与上下文注入（已与 `NA-04` 对齐） | `` `M/session/context-bindings-store.ts` ``、[session-channel.ts](../../apps/sage-shell/src/main/session/session-channel.ts)、[main-session-satellites.ts](../../apps/sage-shell/src/main/main-session-satellites.ts)、[commerce-session-bridge.ts](../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts)、[index.ts](../../apps/sage-shell/src/main/index.ts)、`` `T/session-mcp-kb-routing.spec.ts` `` | 3 轮多轮连续发送测试：第 2/3 轮仍保留专家绑定知识库与 `<=1600/3200` 字规程；未挂载必报诚实降级 |
| `MKB-09` | Phase B（**`done`** · Wave 2C Part 4） | `MKB-03`, `MKB-04`, `MKB-06`, `MKB-08` | 与 **`BR-03` / `page.tsx` / `styles` 错峰串行** | [mcp-form.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx)、`` `D/extensions/mcp-actions.ts` ``、[extension-items.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/extension-items.tsx)、[observed-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx)、`` `D/knowledge/mcp-kb-create-dialog.tsx` ``、[experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx)、`` `D/experts/expert-kb-bridge.ts` ``、[composer-materials-entry.tsx](../../apps/sage-shell/src/product/app/desktop/composer/composer-materials-entry.tsx)、`` `D/composer/composer-knowledge-chips.tsx` ``、[desktop-composer.tsx](../../apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx)、[page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx)、[copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts)、[styles-shell.ts](../../apps/sage-shell/src/product/app/desktop/styles-shell.ts)、[session-control-sections.tsx](../../apps/sage-shell/src/product/app/desktop/session/session-control-sections.tsx)、[session-action-dock.tsx](../../apps/sage-shell/src/product/app/desktop/session/session-action-dock.tsx)、`` `T/product-app/desktop-mcp-kb-surfaces.spec.tsx` `` | 交互集成测试 + 现有桌面回归 + 各文件 `<=800` 行门禁通过 |
| `MKB-10` | Phase B（`in_progress` · 自动化 E2E 已完成，真机人工实操待用户验收） | `MKB-09` | 最终门禁与本机真机闭环 | `` `T/mcp-kb-e2e.spec.ts` ``（hermetic mock stdio Python 3 Seatbelt + HTTP E2E；真机路径与密钥现场输入待用户验收） | `mcp-kb-e2e.spec.ts` + 全量 Vitest + `quick` 门禁通过；「广告投放知识库 / NativeAgent知识库」真机人工实操待用户验收 |

---

## 1. Phase A 票据详单（零冲突预制，可立即在隔离分支启动）

### `MKB-01` · MCP JSON 导入、凭据引用抽出与 Seatbelt 白名单校验纯模块（`done` · Wave 2B Part 3 已落地）

- **状态**：`done`（2026-12-01 Wave 2B Part 3 落地实现 `mcp-config-codec.ts`、`mcp-metadata-store.ts` 并登记 `DATA_FILES.extensionsMcpMetadata` / `DATA_FILE_WRITERS.extensionsMcpMetadata`，单测 4/4 与 `mcp.spec.ts` 全过）。
- **目标**：修复当前 JSON 导入漏 `cwd`/`env`/`headers`、HTTP Bearer 明文入配置及 `additionalWritableRoots` 缺少白名单校验的问题，以无副作用纯模块先立单测基线。
- **文件范围**：
  - 新增 `apps/sage-shell/src/main/extensions/mcp-config-codec.ts`
  - 新增 `apps/sage-shell/src/main/extensions/mcp-metadata-store.ts`
  - 新增 `apps/sage-shell/test/mcp-config-codec.spec.ts`
- **具体改动**：
  1. 在 `mcp-config-codec.ts` 实现 `parseMcpServersJson(raw: string)`：
     - 完整识别每个条目的 `type` / `transport` / `url` / `headers`（`streamable-http`）与 `command` / `args` / `cwd` / `env`（`stdio`）；显式拦截 `sse` 并返回具名提示。
     - 检测含密请求头（`Authorization` 或命中 `/key|token|secret|cookie/iu`），输出脱敏草案 `{ headerName, suggestedCredentialRef, hasPlaintextValue }`，绝不将原始密钥作为持久默认值。
  2. 实现 `extractCredentialRefs(config)` 与 `normalizeHttpHeadersToRefs(serverName, headers)`，命名遵循 `/^MCP_[A-Z0-9_]{2,60}$/u`（例如 `kb_nativo` 的 `Authorization` 映射为 `MCP_KB_NATIVO_AUTH`）。
  3. 实现 `validateAdditionalWritableRoots(paths, sageRoot, homeDir)`：上限 4 项、`realpath` 无符号链接检查、拒绝 `$SAGE_ROOT` 及系统根（`/`、`$HOME`、`/System`、`/usr`、`/bin`、`/sbin`、`/etc`、`/Library`、`/Applications`）。
  4. 在 `mcp-metadata-store.ts` 实现 `sage.mcp.metadata.v1`（见规格 §2.2）原子读写与损坏备份。
- **Red/Green 与验收**：
  - 使用用户提供的 `kb-agent-qa`（占位路径 `<AD_PROJECT_ROOT>`）与 `kb-nativo` JSON 夹具（含伪造假 token）跑单测：断言 `cwd`、`args`、`headers.Authorization` 100% 保留；导出保存荷载中不得出现假 token 原文，仅出现 `${credential:MCP_KB_NATIVO_AUTH}`；断言把 `$SAGE_ROOT` 或 `/` 传给 `additionalWritableRoots` 时必返回 `mcp-writable-root-forbidden`。
- **回滚/降级边界**：纯新增文件，回滚只需删除三文件，不影响现网任意路径。

---

### `MKB-02` · 工具分层分类器、53 专家默认推荐表与精简规程模板（`done` · Wave 2B Part 2 已落地）

- **状态**：`done`（2026-12-01 Wave 2B Part 2 落地实现 20 席专家推荐表、`classifyMcpToolClass` 严格 fail-closed 分类器及有界 `<mcp_knowledge_protocol>` 模板，单测与 `expert-registry-bundles` 门禁通过）。
- **目标**：建立静态可读的 53 位专家知识库默认推荐表、两套知识库运行时精简规程与严格 fail-closed 的 MCP 工具三分层分类器。
- **文件范围**：
  - 新增 `assets/experts/expert-kb-recommendations.json`
  - 新增 `apps/sage-shell/src/product/experts/expert-kb-protocol.ts`
  - 新增 `apps/sage-shell/src/product/experts/mcp-tool-classifier.ts`
  - 新增 `apps/sage-shell/test/mcp-tool-classifier.spec.ts`
- **具体改动**：
  1. 在 `expert-kb-recommendations.json` 中固化方案 §5 的 20 个关联角色（`kb-agent-qa` 主 `AGT-032`，协 7 席；`kb-nativo` 主 `AGT-002/047/048/049/050`，协 7 席），不包含任何本机路径或凭证；校验所有专家 ID 均真实存在于 [expert-registry.json](../../assets/experts/expert-registry.json)。
  2. 在 `mcp-tool-classifier.ts` 实现 `classifyMcpToolClass(toolName)`：支持 `mcp__kb_agent_qa__*` 11 个工具（10 readonly + 1 `kb_ingest_propose` write）、`mcp__kb_nativo__*` 5 个工具（4 readonly + 1 `kb_feedback` feedback），以及通用命名兜底与 **未知工具强制 fail-closed 为 `'write'`**。
  3. 在 `expert-kb-protocol.ts` 提供两大知识库的精简规程文本生成与字符预算截断函数（单库 `<= 1600` 字，总计 `<= 3200` 字，包含「先检再答、带 `source`、冲突裁决、`kb_feedback` 闭环、绝不输出凭证、不可用声明」全部要点）。
- **Red/Green 与验收**：
  - 单测断言：所有 `expert-kb-recommendations.json` 中的 ID 在 `expert-registry.json` 内无一拼写缺失；`classifyMcpToolClass('mcp__kb_agent_qa__kb_ingest_propose') === 'write'`；`classifyMcpToolClass('mcp__kb_agent_qa__kb_stats') === 'readonly'`；`classifyMcpToolClass('mcp__kb_nativo__kb_feedback') === 'feedback'`；`classifyMcpToolClass('mcp__unknown__do_magic') === 'write'`；`formatProtocolBlock()` 字符数严守预算。
- **回滚/降级边界**：纯静态数据与纯函数，不影响既有专家运行时。

---

### `MKB-03` · 新版 MCP 表单/详情增强组件（独立文件与独立样式 · `done`）

- **状态**：`done`（2026-12-01 Wave 2B Part 4 落地：新增 `mcp-preset-templates.ts`、`styles-mcp.ts`（<= 220 行 / DESIGN 尺度）、`mcp-form-v2.tsx`，单测、文案与尺度校验全通过）。
- **目标**：在不改动现网 `mcp-form.tsx` 与 `styles.ts` 的前提下，预制支持预置模板、完整 JSON 导入、掩码凭据输入、额外可写目录、测试连接探测、编辑态与重启提示卡的全新 `McpFormV2` 及其独立样式。
- **文件范围**：
  - 新增 `apps/sage-shell/src/product/app/desktop/extensions/mcp-preset-templates.ts`
  - 新增 `apps/sage-shell/src/product/app/desktop/extensions/mcp-form-v2.tsx`
  - 新增 `apps/sage-shell/src/product/app/desktop/extensions/styles-mcp.ts`
  - 新增 `apps/sage-shell/test/desktop-mcp-form-v2.spec.tsx`
- **具体改动**：
  1. `mcp-preset-templates.ts` 定义两个快捷模板（`kb-agent-qa` 引导用户补 `<AD_PROJECT_ROOT>` 绝对路径而非写死；`kb-nativo` 预填 URL `https://agent.sagegogo.com/kb/mcp/` 与 `Authorization` 凭据占位输入，绝不内置真实密钥）。
  2. `mcp-form-v2.tsx` 支持：中文业务别名字段（`displayName`）、编辑回显模式（`editingServer`）、含密请求头 `type="password"` 输入框（展示 `已写入凭据库 MCP_*`，不回显值）、折叠高级区「额外可写目录（stdio）」、页尾「测试连接」按钮与即时阶段反馈卡（显示 `connect` / `list` 耗时与发现工具名）、保存后显式顶部「重启 Sage 以挂载」提示条与 `ui/dialog.tsx` 确认弹窗。
  3. `styles-mcp.ts` 严格遵守 [ADR-0575](../adr/ADR-0575.md)（零新 token、普通卡片零阴影、状态徽章复用语义变量、`<= 220` 行）。
- **Red/Green 与验收**：
  - TSX 单测验证 JSON 导入后 `cwd` 与 `Authorization` 掩码框均真实填充，点击「测试连接」触发传入的 `onProbe` 回调而非 `save`，删除/未保存退出弹出焦点受控关闭确认。
- **回滚/降级边界**：未接入桌面壳前完全隔离，可随时丢弃或修订。

---

### `MKB-04` · 专家个人知识库面板与 Composer「资料 › 知识库」子菜单独立组件（`done`）

- **状态**：`done`（2026-12-01 Wave 2B Part 4 落地：新增 `expert-knowledge-panel.tsx` 与 `composer-knowledge-submenu.tsx`，单测与文案门禁通过）。
- **目标**：在零冲突阶段预制专家资料页「个人岗位知识库」管理组件与 Composer「资料」按钮下的第 4 个二级菜单「知识库」，不触碰 `experts.tsx` 与 `composer-materials-entry.tsx` 主文件。
- **文件范围**：
  - 新增 `apps/sage-shell/src/product/app/desktop/experts/expert-knowledge-panel.tsx`
  - 新增 `apps/sage-shell/src/product/app/desktop/composer/composer-knowledge-submenu.tsx`
  - 新增 `apps/sage-shell/test/desktop-expert-kb-ui.spec.tsx`
- **具体改动**：
  1. `expert-knowledge-panel.tsx`：展示当前专家关联的推荐知识库（含「未接入，前往连接器配置」或「已挂载 · N 工具可用 / 待重启」实时标签）与用户手动添加的本地/外部库；支持切换 `enabled`、移除手动绑定、从可用库列表新增绑定。
  2. `composer-knowledge-submenu.tsx`：作为「资料」菜单的子视图渲染：优先置顶「当前专家已绑定库」（默认已勾选或可取消），其次列出其余可选本地/外部 MCP 知识库，勾选结果通过回调同步到输入区 Pills，不再往草稿 textarea 插入裸文本路径。
- **Red/Green 与验收**：
  - 单元测试覆盖多选知识库、取消专家默认绑定（产生本会话排除项）、以及外部 MCP 未挂载时清晰渲染琥珀提示标签。
- **回滚/降级边界**：独立 React 组件，零破坏现网渲染。

---

## 2. Phase B 票据详单（待并行会话收口后按序占锁执行）

### `MKB-05` · Host `MCP_*` 凭据准入、`mcp/probe` 桥端点与 `mcp.ts` 包装解耦（`done` · Wave 2C Part 2 已落地）

- **状态**：`done`（2026-12-01 Wave 2C Part 2 落地；`DATA_FILES.extensionsMcpMetadata` 已在 `MKB-01` 预先登记，`sessionsContextBindings` 因 `ADR-0581` 写者封闭集要求延至 `MKB-08` 与 `context-bindings-store.ts` 同批登记；`mcp-bridge-seatbelt.spec.ts` 全绿）。

- **前置**：`MKB-01` 完成且当前无并行修改 `DATA_FILES` / `bridge-endpoints.ts` 的活动分支。
- **锁点**：`DATA_FILES`（[data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts)）与 `protocol.ts` / `host/bridge-endpoints.ts`。
- **关键改动**：
  1. [data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts) 登记 `extensionsMcpMetadata: 'extensions/mcp-metadata.json'`（同时更新 `data-file-paths` 门禁一致性测试）。
  2. [bridge-endpoints.ts](../../apps/sage-shell/src/host/bridge-endpoints.ts) 在 `credentials/describe|set|unset` 放行 `MCP_CREDENTIAL_NAME`；在 [instance-credential.ts](../../apps/sage-shell/src/main/authority/instance-credential.ts) 的 `APP_CREDENTIAL_NAMES` 旁保留 `PLATFORM_CREDENTIAL_NAMES` 不变（禁 `credentials/resolve` 读取 `MCP_*`）。
  3. [protocol.ts](../../apps/sage-shell/src/protocol.ts) 新增 `'mcp/probe': 'read'`；`bridge-endpoints.ts` 实现 `mcp/probe` 调用上游 `probeServer(probeCtx, config)` 并严格清理临时凭证上下文，日志零密钥。
  4. [sage-seatbelt.ts](../../apps/sage-shell/src/profile/sage-seatbelt.ts) 将物理目录与反符号链接 `additionalRoot` 逻辑提取导出为供 `mcp.ts` 使用的 `validateSeatbeltExtraRoot`，[mcp.ts](../../apps/sage-shell/src/main/extensions/mcp.ts) 持久化未包装原配置至 `mcp-metadata-store.ts`，写 `cordis.local.patch.yml` 时动态合并 `additionalWritableRoots` 后调用 `wrapStdioConfig()` + `applyLocalPatchRemint`，并在启用 `${credential:...}` 时自动设 `expandTemplates: true`。
- **验收**：运行 `apps/sage-shell/test/mcp-bridge-seatbelt.spec.ts`：验证写入 `MCP_KB_NATIVO_AUTH` 后 `describe` 只报 `configured: true` 无明文；`cordis.local.patch.yml` 字节不含 Bearer token；`stdio` `additionalWritableRoots` 对 `<AD_PROJECT_ROOT>/staging` 放行而对 `$SAGE_ROOT` 拒绝；`mcp/probe` 实测错误文本已 `[redacted]`。

---

### `MKB-06` · 双形态 `knowledge-store.ts`、专家绑定 Store、L2 路由授权与宿主重启 Seam（`done` · Wave 2C Part 2 已落地）

- **状态**：`done`（2026-12-01 Wave 2C Part 2 落地；已登记 `DATA_FILES.knowledgeExpertBindings` / `DATA_FILE_WRITERS.knowledgeExpertBindings`，`sessionsContextBindings` 随 `MKB-08` 建仓登记；`knowledge-mcp-bindings.spec.ts`、`sage-route-authority` 96/96 与 `sage-architecture-rules` 全绿）。

- **前置**：`MKB-05`；**串行占用 L2 路由授权矩阵窗口**。
- **关键改动**：
  1. [data-files.ts](../../apps/sage-shell/src/persistence/data-files.ts) 登记 `knowledgeExpertBindings` 与 `sessionsContextBindings`。
  2. [knowledge-store.ts](../../apps/sage-shell/src/main/knowledge/knowledge-store.ts) 向后兼容扩展 `kind?: 'local' | 'mcp'` 与 `mcpBinding`，新增 `createMcpKnowledgeBase` / `updateMcpKnowledgeBase` / `deleteKnowledgeBaseBinding`，旧 `notebook.json` 本地库 100% 原样可用。
  3. 新建 `apps/sage-shell/src/main/knowledge/expert-kb-bindings.ts`，融合 `assets/experts/expert-kb-recommendations.json` 与本机 `knowledge/expert-bindings.json` 提供 `resolveExpertKnowledgeBases(root, expertId)` 与读写方法。
  4. 在 [contracts.ts](../../apps/sage-shell/src/appservice/contracts.ts)、[local-system-runners.ts](../../apps/sage-shell/src/main/local-system-runners.ts)、[app-service-options.ts](../../apps/sage-shell/src/main/app-service-options.ts)、[composition.ts](../../apps/sage-shell/src/appservice/composition.ts) 与 [route-authority-matrix.json](../../apps/sage-shell/src/appservice/route-authority-matrix.json)：
     - 同步放行 `isMcpServerView` / `isMcpWriteOutcome` 的扩展只读字段与 `probe` / `restart-host` 动作（受 `admitLocalSystemWrite` 鉴权与活跃会话防丢保护）；
     - 扩展 `/.sage/knowledge/bases` 支持 `mcp-base-create` / `mcp-base-update` / `expert-binding-set` / `expert-binding-remove`，并将解析后的 `expertKnowledgeBindings` 折叠入读取态。
- **验收**：`node scripts/gates/sage-route-authority.mjs`、`node scripts/gates/sage-architecture-rules.mjs` 与 `knowledge-mcp-bindings.spec.ts` 全绿；验证新建 `mcp` 知识库后旧本地知识库读取不受影响。

---

### `MKB-07` · `approval-grants.ts` 分层授权与 `expert-tool-policy.ts` 权限策略修正（`done` · Wave 2C Part 3 已落地）

- **状态**：`done`（2026-12-01 Wave 2C Part 3 落地：`approval-grants.ts` 扩展 `toolClass` 分层并拒绝 `connector + write + allowedOnce: false` 长效免审；`tool-catalog.ts` 输出 `toolClass` 与 `connectorGrantsByClass`；`expert-tool-policy.ts` 补齐 `'mcp'` 类别并接通 `classifyMcpToolClass`；`mcp-approval-tiers.spec.ts` 全绿）。

- **前置**：`MKB-02`、`MKB-05`。
- **关键改动**：
  1. [approval-grants.ts](../../apps/sage-shell/src/main/authority/approval-grants.ts) 扩展 `ApprovalGrant` 增加可选 `toolClass?: 'readonly' | 'feedback' | 'write' | 'all'`（旧记录缺省按 `'all'` 向后兼容）；`coversMatch()` 结合 `classifyMcpToolClass(input.toolName)` 与连接器元数据 `allowFeedbackWithReadonly` 执行分层匹配；`register()` 对 `scope === 'connector' && toolClass === 'write'` 且 `allowedOnce === false` 直接返回 `null` 拒绝长效授权。
  2. [tool-catalog.ts](../../apps/sage-shell/src/main/session/tool-catalog.ts) 为每个 MCP 工具行附加 `toolClass` 与分层 grant 计数。
  3. [expert-tool-policy.ts](../../apps/sage-shell/src/product/experts/expert-tool-policy.ts) 更新 `data-and-commerce-calc`、`read-only-advisory` 与 `workspace-authoring` 的 `allowedCategories` 纳入受控 `'mcp'`；更新 `summarizeApprovalRisk()` 以接入 `classifyMcpToolClass()`，精确输出 `低风险 · 外部知识库只读检索`、`中风险 · 提交质量回执` 与 `高风险 · 外部连接器写操作`（修正此前 `ingest`/`propose` 漏判为 `medium` 的缺陷）。
- **验收**：`mcp-approval-tiers.spec.ts` 全绿：颁布 `kb_agent_qa` 的 `readonly` 长效 grant 后，`kb_search` / `kb_get_card` / `kb_stats` 自动 `via: 'grant'` 放行，而紧接着的 `kb_ingest_propose` 仍触发待审卡；`kb_nativo` 的 `kb_feedback` 在 `allowFeedbackWithReadonly: false` 时仍独立询问。

---

### `MKB-08` · 多轮专家/知识库持久化路由与 `<sage_context_bar>` `NA-04` 注入（`done` · Wave 2C Part 3 已落地）

- **状态**：`done`（2026-12-01 Wave 2C Part 3 落地：登记 `DATA_FILES.sessionsContextBindings` / `DATA_FILE_WRITERS.sessionsContextBindings`；新增 `context-bindings-store.ts` 与 `session-kb-context.ts`；扩展 `session-channel.ts`、`input-selections.ts`（持久 `'knowledge'` 选区）、`commerce-session-bridge.ts` 接入 `liveMcpTools` 与 `NA-04` 第 4 级有序降级；`session-mcp-kb-routing.spec.ts` 全绿）。

- **前置**：`MKB-06`、`MKB-07`。
- **关键改动**：
  1. 新建 `apps/sage-shell/src/main/session/context-bindings-store.ts`（读写 `DATA_FILES.sessionsContextBindings`），在 [session-channel.ts](../../apps/sage-shell/src/main/session/session-channel.ts) 创建/绑定会话时保存 `matterRef -> { activePresetId, selectedBaseIds, excludedBaseIds }`（不碰 [session-bindings.ts](../../apps/sage-shell/src/main/session/session-bindings.ts)），重启或切回事项时通过 `session/read` 的 `preset` 自动补全。
  2. [input-selections.ts](../../apps/sage-shell/src/main/session/input-selections.ts) 扩展支持知识库选区的持久切换（区分一次性消费的 `skill`/`plugin` 与会延续整场会话的知识库绑定），并在 [main-session-satellites.ts](../../apps/sage-shell/src/main/main-session-satellites.ts) 与 [index.ts](../../apps/sage-shell/src/main/index.ts) 发送前先读取实时 `mcp/tools` 快照传给 [commerce-session-bridge.ts](../../apps/sage-shell/src/main/commerce/commerce-session-bridge.ts)。
  3. 在 `commerce-session-bridge.ts` 实现：即使第 2/3/N 轮用户消息不再包含 `[@preset:...]` 或 `【关联知识库：...】`，只要会话绑定有 `activePresetId` 或 `selectedBaseIds`，均计算 `ActiveBases`（最多 4 项），注入 `<mcp_knowledge_protocol>`（含 1,600/3,200 字上限截断与 `NA-04` 第 4 级降级归类）；若外部 MCP 为 `saved`/`saved-no-tools` 状态，注入明确不可用提示；若存在未关联的已挂载 MCP，注入 1 行非默认调用约束；旧 `【关联知识库：...】` 本地库路径保持兼容。
- **验收**：`session-mcp-kb-routing.spec.ts` 验证：连续发送 3 轮，第 1 轮传 `[@preset:agt-032]`，第 2 轮仅发送纯文本问题，第 3 轮收到上下文仍精确包含 `kb_agent_qa` 规程；模拟 `kb_nativo` 未挂载时，上下文注入 `state="unavailable"` 且提示「项目知识库暂不可用」。

---

### `MKB-09` · 桌面四面 UI 接线、Action Dock 审批卡片与 `copy-catalog.ts` 收敛（`done` · Wave 2C Part 4 已落地）

- **状态**：`done`（2026-12-01 Wave 2C Part 4 落地：新增 `mcp-actions.ts`、`mcp-kb-create-dialog.tsx`、`expert-kb-bridge.ts`、`composer-knowledge-chips.tsx`，完成扩展连接器、知识中心、专家资料与 Composer 四面 UI 及 `session-control-sections.tsx` / `session-action-dock.tsx` MCP 分级审批卡片接线，并立 [ADR-0592](../adr/ADR-0592.md) 调整包体预算至 `5,495,000` 字节；`desktop-mcp-kb-surfaces.spec.tsx` 与桌面回归全绿）。

- **前置**：`MKB-03`、`MKB-04`、`MKB-06`、`MKB-08`（错开并行会话对 `page.tsx`、`styles`、`experts.tsx` 的修改）。
- **关键改动**：
  1. 在 [copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts) 收录 `DESKTOP_COPY.mcp` 与 `DESKTOP_COPY.knowledge` 新状态与操作文案；在 [styles-shell.ts](../../apps/sage-shell/src/product/app/desktop/styles-shell.ts) 引入 `extensions/styles-mcp.js` 样式片段，保持 [styles.ts](../../apps/sage-shell/src/product/app/desktop/styles.ts) 不超 800 行。
  2. 将 [mcp-form.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx) 与 [extension-items.tsx](../../apps/sage-shell/src/product/app/desktop/extensions/extension-items.tsx) 切至 `McpFormV2`，支持点击卡片直接编辑已存配置、中文别名显示、测试连接与「一键绑定到对应知识库/专家」、重启挂载按钮。
  3. [observed-pages.tsx](../../apps/sage-shell/src/product/app/desktop/knowledge/observed-pages.tsx) 增加双形态知识库展示与「+ 创建外部 MCP 知识库」弹窗；[experts.tsx](../../apps/sage-shell/src/product/app/desktop/experts/experts.tsx) 挂载 `ExpertKnowledgePanel` 并把当前专家绑定知识库透传进「与 TA 对话」。
  4. [composer-materials-entry.tsx](../../apps/sage-shell/src/product/app/desktop/composer/composer-materials-entry.tsx)、[desktop-composer.tsx](../../apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx) 与 [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx) 接入「资料 › 知识库」子菜单与输入区知识库 Pill Chips（不污染草稿文本）。
  5. [session-control-sections.tsx](../../apps/sage-shell/src/product/app/desktop/session/session-control-sections.tsx) 审批卡片接入 `classifyMcpToolClass`，对 `readonly` 显示「记住本连接器全部只读检索工具」，对 `kb_ingest_propose` 仅保留「允许这一次 / 拒绝」。
- **验收**：所有修改文件 `< 800` 行，组件交互单测与现有桌面页面测试全绿。

---

### `MKB-10` · 全量门禁验收与两大外部知识库真机端到端验收（`in_progress` · 自动化 E2E 已完成，真机人工实操待用户验收）

- **状态**：`in_progress`（2026-12-01 Wave 2C Part 4 完成自动化全链路集成测试 [mcp-kb-e2e.spec.ts](../../apps/sage-shell/test/mcp-kb-e2e.spec.ts) 与全量自动化验证；真机人工实操闭环待用户现场以真实 `kb-agent-qa` 路径及 `kb-nativo` Bearer 密钥验收）。

- **前置**：`MKB-09`。
- **自动化验证清单**：
  1. 运行 `pnpm run gate:full`（`ADR-0560`、`sage-route-authority`、类型检查、单测全绿）。
  2. 新增 `apps/sage-shell/test/mcp-kb-e2e.spec.ts`：使用环境变量注入测试目录（若未设则用临时 mock stdio Python 脚本 + 本地 mock HTTP MCP server），完整覆盖：JSON 导入 → `MCP_*` 凭据存盘脱敏 → `mcp/probe` → 重启挂载观测 → 选专家 `AGT-032` / `AGT-048` 发起多轮对话 → 分层审批授权。
- **用户真机实操验收闭环（人工 / E2E 核对，环境路径与真实密钥由用户在 UI 现场输入）**：
  1. **广告投放知识库（`kb-agent-qa`）**：
     - 粘贴或模板填入 `<AD_PROJECT_ROOT>/.venv/bin/python`、`args: ["-m", "kb_ops.mcp"]`、`cwd: <AD_PROJECT_ROOT>/src`（如需 `kb_ingest_propose`，在「额外可写目录」填 `<AD_PROJECT_ROOT>/staging`）；
     - 点「测试连接（Probe）」确认返回 11 个工具；保存后点重启 Sage；
     - 重启后确认列表显示 `已挂载 · 11 个工具对模型可见`，命名空间 `mcp__kb_agent_qa__*`；
     - 选中「点火 (`AGT-032`)」提问广告归因或结构诊断问题，验证：首轮/次轮均调用 `kb_stats` / `kb_search`、授予连接器只读放行后次次检索零反复弹窗、调用 `kb_ingest_propose` 仍强制确认。
  2. **NativeAgent知识库（`kb-nativo`）**：
     - 粘贴用户 JSON 或通过模板填入 `https://agent.sagegogo.com/kb/mcp/` 与 Bearer 密钥；
     - 确认系统自动将 Bearer 放入 Host 凭据库 `MCP_KB_NATIVO_AUTH`、表单显示掩码、`cordis.local.patch.yml` 仅含 `${credential:MCP_KB_NATIVO_AUTH}`；
     - 点「测试连接（Probe）」验证 5 工具响应，保存并重启；
     - 选中「积知 (`AGT-048`)」或「接桥 (`AGT-047`)」提问「八阶段协同协议或岗位 Playbook」，验证：首调 `kb_search`、回答带 `来源：...`、末调 `kb_feedback`（且输出全程零令牌回显）、断网/不可达场景下诚实报出「项目知识库暂不可用」。
