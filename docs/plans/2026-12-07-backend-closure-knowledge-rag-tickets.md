---
title: Sage 桌面端全量后端闭环与知识中心 RAG 执行票据
doc_type: workflow
module: sage-shell
topic: backend-closure-knowledge-rag-tickets
status: stable
created: 2026-12-07
updated: 2026-12-07
owner: self
source: human+ai
---

# Sage 桌面端全量后端闭环与知识中心 RAG 执行票据

- 日期：2026-12-07
- 规格面：[后端闭环与知识中心 RAG 规格](../specs/2026-12-07-backend-closure-knowledge-rag-and-runtime-spec.md)
- 决策面：[ADR-0633](../adr/ADR-0633.md)
- 实施记录：[决策与架构 Note](../notes/implemented/architecture/2026-12-07-backend-closure-knowledge-rag-and-runtime.md)

> 编号约定：为避免与 `scripts/gates/billing-desktop-reuse-admission.mjs:85` 锁定的 `BR-01`–`78` 台账冲突，本票据集统一采用 `BC-01`–`BC-22`。

## 总览

| 票据 | 波次 | 标题 | 优先级 | 状态 | 依赖 |
| --- | --- | --- | --- | --- | --- |
| BC-01 | Wave A | 修复收件消息生成草稿与转任务 HTTP 400 契约错误 | P0 | done | 无 |
| BC-02 | Wave A | 修复工作区文件树子目录返回与面板下钻导航 | P0 | done | 无 |
| BC-03 | Wave A | 修复 Domain Webhook 真实端口与回调 URL 复制 | P0 | done | 无 |
| BC-04 | Wave A | 补齐知识召回 MCP 打包清单并与电商/记忆总开关解耦 | P0 | done | 无 |
| BC-05 | Wave A | 修复预会话选知识库竞态、相关性召回与库级引用开关 | P0 | done | BC-04 |
| BC-06 | Wave A | 修复 Kickoff 异常中断会话清理并校准 3 处 ADR 索引漂移 | P0 | done | 无 |
| BC-07 | Wave B | 接入纯 JS PDF/DOCX/XLSX 多格式解析器与二进制守卫 | P1 | done | BC-04 |
| BC-08 | Wave B | 升级结构感知 Markdown 分块（标题路径 + 表格/代码块保护） | P1 | done | BC-07 |
| BC-09 | Wave B | 升级 recall.sqlite Schema v4 向量 Hybrid RAG 与 Repo Wiki 索引 | P1 | done | BC-05, BC-08 |
| BC-10 | Wave B | 升级全局搜索 ⌘K 为统一后端检索（全文本 KB/Wiki/自定义专家/收件） | P1 | done | BC-09 |
| BC-11 | Wave C | 受控网页浏览迁移至 Electron WebContentsView 隔离分区 | P1 | done | Wave A–B |
| BC-12 | Wave C | 接通本机参考费用估算器点亮 SessionEstimatePanel（收口 ADR-0600/0601） | P1 | done | Wave A–B |
| BC-13 | Wave C | 飞书 WSClient 出站长连接接入、草稿审发回复与唤醒档位持久化 | P1 | done | BC-01 |
| BC-14 | Wave C | MCP 连接器 OAuth 2.1 + PKCE 与 RFC 8707 授权闭环 | P1 | done | Wave A–B |
| BC-15 | Wave C | 统一 Cron/日/周自动化调度与用户授权唤醒策略 | P1 | done | BC-03 |
| BC-16 | Wave C | 工作区独立文件只读预览器与原子写回一键撤销快照栈 | P1 | done | BC-02 |
| BC-17 | Wave C | 记忆 LLM 真提炼与衰减、Chat 重生成/直存 KB 与产物导出下载 | P1 | done | BC-05, BC-09 |
| BC-18 | Wave D | 完成 ADR-0543 单数据根归属 O01–O22 全链验收并解锁 BR-06..46 | P2 | blocked | 独立安全批 |
| BC-19 | Wave D | 对接生产云端网关（auth.oidc-cloud / billing.* / notifications.email） | P2 | blocked | 云端上线 |
| BC-20 | Wave D | 接入 macOS 公证链自动更新器（app.auto-updater / Squirrel.Mac） | P2 | done | Wave C |
| BC-21 | Wave D | 交付全量 i18n 英文语言包词典（i18n.english-pack） | P2 | done | Wave C |
| BC-22 | Wave D | 长线跟踪 ADR-0629 Sub-100MB 原生壳与 ADR-0500 Computer Use | P2 | blocked | 独立立项 |

---

## Wave A · P0 运行时止血与架构解耦

### BC-01 · 修复收件消息生成草稿与转任务 HTTP 400 契约错误
- **范围**：`apps/sage-shell/src/product/app/desktop/lifecycle-actions.ts`、`inbox/inbox-triage-and-funnel.tsx`、`inbox/inbox-messages-section.tsx`。
- **验收**：两处按钮改为先调 `{ rawInput }` 命中 `/.sage/draft/create`、提取 `drafts.at(-1).draftId` 后补调 `/.sage/draft/update` 写入结构化字段；前端单测与后端路由契约双通。

### BC-02 · 修复工作区文件树子目录返回与面板下钻导航
- **范围**：`appservice/{contracts,route-skeleton,composition}.ts`、`main/app-service-options.ts`、`main/workspace/workspace-files.ts`、`product/app/desktop/{composer/files.ts,workspace/workspace-files-tab.tsx}`。
- **验收**：默认保持仅返回 `file`；传入 `includeDirectories: true` 时返回目录+文件且维持未声明字段拒绝契约。

### BC-03 · 修复 Domain Webhook 真实端口与回调 URL 复制
- **范围**：`appservice/contracts.ts`、`main/main-domain-wiring.ts`、`desktop/client/` 解析层、`matter/domain-sources-panel.tsx`。
- **验收**：Webhook 状态对象携带真实端口拼接的 `endpointUrl`（`http://127.0.0.1:<port>/<sourceId>`），点击复制不再产出错误 `/.sage/webhook/...` 地址。

### BC-04 · 补齐知识召回 MCP 打包清单并与电商/记忆总开关解耦
- **范围**：`packaging-sage/scripts/runtime-graph.mjs`、`main/runtime/runtime-capabilities-store.ts`、`appservice/{contracts,route-skeleton}.ts`、`main/{index.ts,commerce/commerce-session-bridge.ts,memory/memory-recall.ts}`、`desktop/settings/settings-sandbox-companions-pane.tsx`。
- **验收**：`RUNTIME_ASSETS` 收录 `knowledge-recall-mcp.js`；独立 `knowledgeRecallMcpEnabled` 开关；关闭 `recallEnabled` 且存在可引用 KB 时不删除知识库索引、仅不写入及不召回个人记忆条目。

### BC-05 · 修复预会话选知识库竞态、相关性召回与库级引用开关
- **范围**：`main/knowledge/session-kb-context.ts`、`desktop/composer/{use-quick-start,composer-knowledge-chips}.tsx`、`desktop/page.tsx`。
- **验收**：显式选中 KB 校验 `base.citationEnabled !== false` 并按提问词元相关性排名前 5；首页未建会话时选中的 KB 在 `startQuickMatter` 成功与首条 `send` 之间同步写入 `selectDesktopInput`。

### BC-06 · 修复 Kickoff 异常中断会话清理并校准 3 处 ADR 索引漂移
- **范围**：`main/session/kickoff-planner.ts`、`docs/adr/{README.md,ADR-0625.md}`。
- **验收**：Kickoff 会话在早退或错误路径触发最佳实践 `session/cancel`；`ADR-0140` 索引改为 `accepted`、`ADR-0625` 清理 `proposed` 过期句、`ADR-0630` 回写 Stage 5 落地状态。

---

## Wave B · 知识中心多格式解析、Hybrid RAG v4 与统一搜索

### BC-07 · 接入纯 JS PDF/DOCX/XLSX 多格式解析器与二进制守卫
- **范围**：`apps/sage-shell/package.json`（`unpdf`、`mammoth`、`fflate`）、`main/knowledge/document-parser.ts`、`main/source/{source-admission,source-pick-wiring,source-token-store}.ts`、`main/main-collaboration-knowledge-wiring.ts`。
- **验收**：支持 PDF / DOCX / XLSX / MD / TXT / CSV 结构化文本抽取并保留原始字节 SHA-256 与保护根校验；未知二进制返回 `'source-unsupported-binary'`；零原生 `.node` 新增依赖。

### BC-08 · 升级结构感知 Markdown 分块
- **范围**：`main/knowledge/knowledge-chunk.ts`。
- **验收**：自动附加 `#`..`######` 标题路径面包屑，保护围栏代码块与 Markdown 表格不断行破坏语义。

### BC-09 · 升级 recall.sqlite Schema v4 向量 Hybrid RAG 与 Repo Wiki 索引
- **范围**：`main/knowledge/embedding-client.ts`、`main/memory/memory-recall.ts`、`desktop/knowledge/knowledge-document-detail.tsx`。
- **验收**：`recall.sqlite` v4 含 `recall_vectors` BLOB 表；支持可选 `/v1/embeddings` 向量写入、Cosine + FTS5 RRF (`k=60`) 融合及平滑 BM25 降级；Repo Wiki 纳入 `ws:<id>` 增量索引。

### BC-10 · 升级全局搜索 ⌘K 为统一后端检索
- **范围**：`appservice/contracts.ts`、`main/{settings/search.ts,index.ts}`、`desktop/knowledge/{search-federated,monitor-and-search-pages}.tsx`。
- **验收**：`POST /.sage/search` 返回基于 `recall.sqlite` v4 的知识正文与 Repo Wiki 片段、自定义专家与持久化收件消息；保留无扩展字段旧单测兼容性。

---

## Wave C–D · 核心交互与长期演进票据索引

- **Wave C（`BC-11`–`BC-17`）**：已完成 Wave C1（`BC-12`、`BC-16`、`BC-17`）与 Wave C2（`BC-11`、`BC-13`–`BC-15`）；规格详述见规格 §4。
- **Wave D（`BC-18`–`BC-22`）**：已完成 `BC-20`、`BC-21`、`ADR-0629` Sub-100MB 专项 Go/No-Go 终审止损收口（[ADR-0644](../adr/ADR-0644.md)）、`BC-18` 全部 macOS 本机产品代码接线（含 [ADR-0645](../adr/ADR-0645.md) 落地的 `BR-76` 旧未绑定根 Host 前交互式归属迁移确认流与 `BR-78` `enforcePackagedSeal=true` 生产封印激活）及两批公证签名版运行时隔离实证（[7 腿实证](../evidence/2026-12-08-signed-0-2-5-root-ownership-verification.json)、[启动迁移与封印 5 腿实证](../evidence/2026-12-08-br76-br78-startup-migration-seal-verification.json)）；`BC-18`（仅余 `BR-54`–`BR-60` 非 darwin 跨平台前置与 `BR-03` 台账汇总解锁）、`BC-19`（桌面侧传输层已按 staging 实测契约重写（[ADR-0648](../adr/ADR-0648.md)，邮件通道见 [ADR-0647](../adr/ADR-0647.md) D2）；staging 基址 `staging.sagegogo.com` 可联调，`api.*.sagegogo.com` 仅是 audience 字符串；生产 `/api/desktop/*` 未部署；路由与引导界面（切片 B）已实施，验收状态见 [ADR-0649](../adr/ADR-0649.md)；带 token 的真机联调未做）、`BC-22`（`ADR-0500` Computer Use 未授权实现）继续诚实保持 `blocked`，规格详述见规格 §5。
