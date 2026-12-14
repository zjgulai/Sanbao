---
title: Sage 商业化发布 Stage 1 全链路运行时硬化、LobsterAI 能力收敛与 Electron 真机 DeepSeek 端到端闭环
doc_type: architecture
module: sage-shell
topic: commercial-ga-stage1-runtime-hardening
status: stable
created: 2026-12-14
updated: 2026-12-14
owner: self
source: human+ai
---

# 决策记录：Sage 商业化发布 Stage 1 全链路运行时硬化与真机端到端闭环

- 决策：[ADR-0662](../../../adr/ADR-0662.md)
- 范围：`apps/sage-shell` 三进程边界（`base` / `main` / `host` / `persistence` / `appservice` / `product`）及专家目录生成链

## Problem

1. **安全、认证与商业化发布阻断**：移动端审批页存在 DOM/XSS 拼接风险；专家注册表及 SOP 话术残留具体测试品牌示例词；本地凭证在缺少统一 `safeStorage` 封印库时会回退至 `.credentials.yaml`；缺少不依赖云端 OIDC 环境的独立本机 API Key 登录入口；OIDC 回调固定端口存在 `EADDRINUSE` 风险，且缺少公证更新源 URL 配置与渲染端大提示词上限放行。
2. **默认假数与首启运行时断裂**：跨境经营工具在缺失输入时静默回退至默认示例数值，容易将估算伪装为精确核算；新 `$SAGE_ROOT` 首启时未在 Host 启动前物化 `cordis.local.patch.yml` 内置 MCP 客户端行；`shell.cordis.patch.yml` 仍挂载多余上游遥测与账号行；会中切换预设、进行中插话、`Side-Chat` 流式状态投影、全局搜索过滤内部会话与多文件技能包安装存在能力断点。
3. **知识检索、记忆注入与富媒体渲染能力不足**：缺少独立 Embedding 模型设置存储与 UI、混合向量 + FTS 召回接线、`.pptx` / `.doc` / `.xls` 办公文档解析与自动知识图谱三元组沉淀、受控工作区 `MEMORY.md` 安全读取注入，以及零外部 CDN 的离线 SVG Mermaid 流程图/时序图渲染、SSRF 严防网页摘录和 Electron 真机长提示词 Live DeepSeek 全流程实弹验证。

## Decision

1. **P0 安全基座、凭证封印与独立本机密钥入口**：
   - 清零 `apps/sage-shell/src/main/session/mobile-approval-bridge.ts` 不安全 HTML 拼接；清理专家目录（`assets/experts/`、`apps/sage-shell/src/product/experts/`）中样本品牌示例词。
   - 新增 `apps/sage-shell/src/main/authority/sealed-credential-store.ts`，以 `safeStorage` 原子写入 `$SAGE_ROOT/authority/instance-secrets.vault.json`（`0600`，`lstatSync` + `O_NOFOLLOW` 校验）并自动清洗 `.credentials.yaml` 明文；在 `main/index.ts` 保留 `credentialsPort` 统一注入以守住 `ADR-0334` 单一写入权威约束。
   - 新增 `Local BYOK`（`/.sage/login?mode=local-byok`）与本地所有者策略预置（`ensureLocalByokOrganizationPolicy`），在无外部 OIDC 服务下完成隔离身份与授权收敛；修复 OIDC 回调端口 `0` 动态回退、配置官方更新源，并将聊天/草稿上限放宽至 `256 KB` / `65,536` 字符与真实 `/chat/completions` HTTP 连通性探针。
2. **实时可执行链路与 LobsterAI 对齐之渐进式会话架构（Steps 3.1b–3.2, 4.1 / B1）**：
   - 移除 `overseas-commerce-engine.ts` 与 `desktop-composer.tsx` 静默示例数值回退，缺失必填参数时显式保持迭代状态；默认启用 `commerceOperatorsMcpEnabled` 并在 `main/index.ts` Boot 时调用 `ensureRuntimeCapabilitiesPatchInitializedSync(paths)` 先于 Host 落盘 `cordis.local.patch.yml`。
   - `mcp-tool-classifier.ts` 补齐 `kb_list*` / `kb_query*` / `ad_*` / `commerce_*` 只读分类；新增 `host/progressive-tool-disclosure.ts` 并登记进 `HOST_LIB_FILES`；打通 `agentPreset` 会中热切换与 `midTurnFollowup` 预设/知识范围透传；导出 `liveChunkDeltaOf` 令 `side-chats.ts` 输出实时流式增量，同时由 `settings/search.ts` 与 `main-session-satellites.ts` 过滤 `side-*` / `internal-*` 内部会话；技能安装放宽至 32 文件 / 单文件 `131,072` / 总量 `524,288` 字符并强化 `SKILL.md` 与 `lstatSync` 符号链接遍历阻断。
3. **混合检索、自动图谱、`MEMORY.md` 与离线富媒体渲染（Steps 4.2–4.3 / B2–B3）**：
   - 新增 `embedding-config-store.ts`（`safeStorage` 密封 `SAGE_EMBEDDING_API_KEY`）与设置页 `settings-embedding-card.tsx`；在 `session-kb-context.ts` 接入 `recallHybridWithQueryVector`；`document-parser.ts` 扩充 `.pptx` / `.doc` / `.xls` 解析；`graph-store.ts` 新增 `extractAndUpsertKnowledgeGraphFromText` 于导入/追加笔记时自动沉淀实体关系。
   - 新增 `main/memory/workspace-memory-md.ts`（`O_NOFOLLOW` 只读去重注入）并在 `commerce-session-bridge.ts` 包裹为 `<untrusted_reference source="workspace-memory">` 非可信引用；新增零依赖零 CDN 的 `base/mermaid-svg.ts` 几何布局引擎，共用驱动主进程预览与渲染层 `<svg class="sage-mermaid-svg">`；提升 `edit-drafts.ts`（`10,000` 行 / `1,048,576` 字符）与 `artifacts.ts`（`1,000` 线索）上限，并抽取零 Electron 依赖的 `companion-url-guard.ts` SSRF 防护供桌面浏览器与 `companion_web_extract` 共用。
4. **Electron 真实界面 Live DeepSeek 实弹闭环验证（Step 3.3）**：
   - 在隔离物理临时 `$SAGE_ROOT`（未设置 `SAGE_TRIAL_MODE`）中启动真实 Electron，完整实操验证首启 `cordis.local.patch.yml` 自动物化、`Local BYOK` 登录、`safeStorage` `0600` 密文落盘与零明文、官方 `api.deepseek.com` HTTP `200` 连通性实测、临时工作区接入与事项激活、发送 `3,591` 字符（`8,493` 字节）超长跨境测算提示词、实时流式增量观察、完整回复落盘与 4 张 Markdown 表格 + 1 张离线 SVG Mermaid 流程图渲染（零控制台错误与零密钥泄露）。

## Alternatives considered

- 在测试/引导阶段保留硬编码默认盈利估算数值以防 UI 空白：否决；商业化产品不得用伪造数值误导卖家决策。
- 从仓库外 CDN 动态加载 `mermaid.js` 渲染流程图：否决；违反桌面端严格 `default-src 'none'` CSP 与离线可用性边界。
- 复用带 Electron 依赖的 `companion-browser.ts` 给 `commerce-mcp-server.ts` 调用网页摘录：否决；`stdio` MCP 运行在 `ELECTRON_RUN_AS_NODE=1` 下，抽取纯净 `companion-url-guard.ts` 可同时守住 SSRF 与零 Electron 耦合。

## Consequences

- 正面：Sage 桌面端首次实现从冷启动无配置桌面、Local BYOK 密钥密封与直连验证，到长上下文实弹 DeepSeek 流式推理、知识混合召回、办公文档/KG/Memory 沉淀与离线 Mermaid SVG 呈现的完整商用闭环。
- 正面：`vendor/dsh-desktop/` 与 `packaging-sage/product.json` 保持零修改；`desktop-bundle.js` 与 `main/index.ts` 行数均维持在门禁阈值以内。
- 后续（Stage 2）：进入 `Sage-2.0` 云端工作流真实执行闭环、多仓协议与类型同步、无头调度器及多端 IM 通道联调规划。
