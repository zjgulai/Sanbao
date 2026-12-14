# Wave 5 本地 $0 巡检、远程审批端口、签名作战包与体积/零遥测门禁

- 关联 ADR：[ADR-0670](../../../adr/ADR-0670.md)
- 日期：2026-12-14

## Problem

Wave 1~4（[ADR-0666](../../../adr/ADR-0666.md)、[ADR-0667](../../../adr/ADR-0667.md)、[ADR-0668](../../../adr/ADR-0668.md)、[ADR-0669](../../../adr/ADR-0669.md)）交付零信任底座、双 SQLite 事实账本、公式血缘锁与多店铺物理隔离后，商业化 GA 的最后一段闭环卡在四处：

1. **定时自动化成本与挂死**：每次巡检都调模型会烧 Token 并制造群噪音；进程被强杀后停在 `RECONCILING` 的记录没有租约可回收。需要一个确定性、模型调用为 0 的健康判定与有界租约状态机。
2. **远程审批的来源可信度**：IM 文本里的发送人字段是可伪造的声明。没有经已认证传输盖章的发信人与显式武装的核准人时，远程审批不应存在。
3. **可复用作战包与出货边界**：专家工作台需要可导入导出的 `.sagepack`；跨平台兼容只能停留在端口描述层；OAuth 能力已有实现不能重写。
4. **出货与零遥测无可判红门禁**：新增运行时依赖、`.map` 泄露、悬空 `.bin` 软链、更新流清单与 `product.json` 漂移、第三方遥测 SDK 引用都靠人工检查。

## Decision

按 [ADR-0670](../../../adr/ADR-0670.md) D1–D5 实施：

1. `persistence/patrol-sqlite-store.ts` + `main/domain/cybernetic-patrol-engine.ts` + `local-patrol-workflow.ts` + `main-domain-wiring.ts` + `main/index.ts` 的 `authorizePatrolMatter` 注入：复用现有 ledger sqlite 文件，90s 租约/10s 心跳/15s 孤儿回收/CAS 写入；健康判定只读已核准未过期事实并在健康时 `modelCalls=0`；异常转待审批、恶化 ≥20% 进入 `ROLLBACK_REQUIRED` 且不自动回滚；无 active matter 或无读策略拒绝。
2. `main/inbox/im-sender-evidence.ts`、三个 provider、`inbox-remote-commands.ts`、`remote-approver-registry.ts`、`remote-hmac-approval.ts`、`remote-approval-ports.ts` 与 `main-inbox-wiring.ts`：仅在已认证官方 API / WS 对端 / 验签 webhook 后盖章发信人；命令要求已认证发信人且渠道一致；`/matters` `/approve` `/reject` 需要本次启动内存武装的核准人；15 分钟单次 HMAC 码绑定渠道、主体、matter、request、卡片指纹与动词；花费时重读实时卡片。`via: 'remote-im'` 贯穿审批回执。
3. `main/knowledge/sagepack-bundle.ts`（Ed25519/SHA-256、导出前物理剔除敏感内容与绝对路径、导入验签与摘要核对、拒绝路径穿越）与 `base/platform-adapter-port.ts`（仅 `darwin-arm64` 为出货适配器）；复核 `main/extensions/mcp-oauth.ts` 已有 PKCE/DCR/refresh 并复用。
4. `main/domain/auto-golden-eval-harvester.ts` + 审批 `onRejected` + 巡检 `onRollbackRequired` + `DATA_FILES.evalsGoldenCandidates`；`scripts/gates/gate-bundle-footprint.mjs` 与 `scripts/gates/gate-zero-telemetry.mjs` 及其反向自测，注册进 `scripts/gate.mjs` 与 `package.json` 的 `test:gate`。

## Alternatives considered

- **给巡检接入模型调用做健康判断**：否决。健康态本可由已验证事实确定性判断，模型调用会让「健康巡检」持续烧 Token，也违反 `$0` 死区要求。
- **把核准人名单持久化到 `inbox/channels.json`**：否决。该文件是本机同用户可读的普通配置，把审批权等价凭据写入磁盘会扩大暴露面；改用与移动审批桥同构的「本次启动内存武装」模型，重启归零。
- **让 `/approve <requestId>` 直接生效，不引入令牌**：否决。群聊中任一群成员都能伪造发送人声明；两步令牌把审批绑定到具体主体与实时卡片指纹，并由单次消费与 TTL 防重放。
- **重写一套 MCP OAuth 客户端**：否决。`mcp-oauth.ts` 已具备 PKCE S256、RFC 9728/8707、RFC 7591 DCR 与 refresh token 轮换，重写只会引入回归。
- **在门禁里直接启动 Electron 做 30 秒冷启动以测零遥测**：本轮未采用。它会显著拉长 `gate:full` 并引入窗口负载波动；先交付静态扫描与可复用的冷启动观察校验函数，运行时观察留给独立的 Electron 探针。

### T4 · W1 生产调用链接线（2026-12-15）

- **T4-1 TurnMux**：`turn-mux-controller.ts` 唯一实现迁入 `base/`（main 原路径保留 re-export），Host `session/follow` 使用 4MB 信用窗与可等待异步 emitter 背压，主进程 `sessionStream` 以 `ReadableStream` pull 门控与 TurnMux 窗口串联；composer/cancel 触发 `abortTurn()` 与流关闭。
- **T4-2 PowerBlocker**：新增 `main/runtime/power-blocker-runtime.ts`（按 key 引用计数、幂等释放、TTL、全量释放），`sessionChannel.followLive` 上报 `onTurnActive` 边界，`sessionUxWiring` 在 turn 活跃时取得租约并在 turn 结束/取消/`abortAllStreams`（含退出与会话结束排空）释放；`main/index.ts` 仅向 runtime 注入 `powerSaveBlocker` 端口。
- **T4-3 Host 硬化 MCP**：新增 `host/hardened-mcp-config.ts`、`hardened-mcp-clients.ts`、`hardened-mcp-connectors.ts` 与 `host/mcp-audit-ledger.ts`；`runShellHost` 在 boot 前从 patches 剥离上游 `@deepseek-ai/dsh-mcp-client` 行（保留 `mcp-client-*` 配置与 metadata），boot 后按行加载硬化 HTTP/stdio 客户端、经 `mcp-governance-bridge` 注册并以已装 `createMcpToolDefinition` 注册同名 `mcp__<server>__<tool>`；审批保留在 Host `tools/pre-execute`，审计落 SQLite，SSRF 默认拒绝私网；`HOST_LIB_FILES` 已登记全部新增 Host/base 模块。
- **T4-4 ConnectorRegistry**：`/.sage/extensions/mcp` POST 新增 `connector-export` / `connector-discover` / `connector-revoke`（route parser、outcome 校验、main `capabilityWiring.mcpConnectorRegistry`、route-authority 事实同步）；`createConnectorSecretVault` 使用与 authority vault 同一 safeStorage 加密可用性判定。
- 验证：`test/t4-production-wiring-turnmux-power.spec.ts`、`test/t4-hardened-mcp-runtime.spec.ts`（Loopback 51 工具、stdio Electron Node 模式、SSRF 与审计负控）、`test/t4-connector-registry-wiring.spec.ts`、相关回归 spec 与 `pnpm run typecheck` 通过；`node --test scripts/gates/sage-architecture-rules.test.mjs scripts/gates/sage-route-authority.test.mjs` 108/108 通过。

### T5 · W2 生产调用链接线（2026-12-15）

- **T5-1 启动迁移**：新增 `main/migration/startup-schema-migration.ts`，在 `main/index.ts` 的 `enforceElectronStartupRootGate` 之前运行；无 ledger 返回 `skipped`，有 ledger 时从 `schema-seal.v1.json` 与根归属派生密钥校验根封印，再调用 `runSealAwareAtomicMigration`；失败步骤在隔离根回滚 <50ms，封印异常拒绝且不写数据。
- **T5-2 账本与召回打开**：`DATA_FILES` 登记 `ledgerSqliteDatabase` / `recallIndexSqliteDatabase` 与写者 `persistence/ledger-sqlite-store.ts` / `persistence/recall-index-sqlite.ts`（架构门禁将 `new DatabaseSync(` 识别为 SQLite 写信号）；`main/runtime/wave2-storage-runtime.ts` 在启动生命周期打开两库、关闭时释放，并把共享 ledger 传给本地巡检工作流（不提前关闭）。
- **T5-3 `/compact`**：`session-channel` 对 `/compact` 走注入的 `deps.compact` → `wave2Storage.compactSession` → `compactWithLedgerAnchor`，连续 3 次压缩 12 项指标 0% 漂移，并写入 `session/compact` 账本回执与 `commandId`。
- **T5-4 分支/召回/血缘/缩略图**：侧聊 `session/fork` 经 `onForked` 写入场景分支 DAG；业务搜索 `recallKnowledge` 合并 `RecallIndexSqlite.searchRecallIndex` 命中；产物观察经 `artifacts.onObserved` 触发 `artifact-lineage-registry` 登记、`offscreen-thumbnail-worker` 生成 0600 缩略图并绑定 recall，随后调用 `reconcileKnowledgeAndMatterCounts` 对账；血缘登记允许工作区根并保留字节路径。
- **T5-5 专家 DAG 入口**：新增 `main/session/expert-fanout-runtime.ts`，注册 `dispatch_expert` 的 `fanOutLanes` / `expertLanes` / `fanOutSeats` 入口（max 3 lanes），由 `runExpertDagFanOut` 并发执行、剥离中间 tool chatter、合并库存/合规/毛利冲突；未携带该字段时保留既有单专家派发行为。
- 验证：`test/t5-production-wiring-storage-memory.spec.ts`、`wave2-storage-and-memory.spec.ts`、`wave2-expert-dag-and-lineage.spec.ts`、相关回归 spec 与 `tsc --noEmit` 通过；架构与路由门禁自测 108/108 通过。

### T6 · W3 生产调用链接线（2026-12-15）

- **T6-1 公式保护补丁**：`excel-diff-engine.ts` 在确认写回前由 `collectFormulaGuardOps` 收集 draft 中无公式的静态写入/删除操作并调用 `patchSpreadsheetBytes`；original 公式单元格被静态覆盖或被删除时返回 `ERR_FORMULA_CELL_PROTECTED`，写盘零字节且不记 ledger；公式保留（含公式文本更新）时保持 draft 字节精确写回并记录 `formulaPreserved` / `formulaGuard` 摘要。
- **T6-2 审批坞与能力租约**：`main/index.ts` 创建持久化 `ScopedCapabilityLeaseStore`（`approvals/capability-leases.v1.json`）并共享给 `ApprovalStore` 与自动放行 hooks；`ApprovalAnswerRequest` 新增可选 `capabilityLease`，accepted 且非破坏性/非污点的 `allowed-once` 签发 30m 四元组租约，高风险/污点返回 `ERR_LEASE_FORBIDDEN_FOR_DESTRUCTIVE_OR_TAINTED` 且不提交 Host 审批；Host `mcp-tool-approval` 用 `ApprovalTurnTaintRegistry` 记录 `tools/pre-execute` 回合污点，`approval-relay` 在 pending 记录带 `turnTainted`，经 bridge/`approvals.ts` 进入 `ApprovalCardView`/桌面 DTO；后续同四元组 pending 由租约自动放行。`KeyboardApprovalDock` 接入 `SessionActionDock`/`ApprovalPendingCard`，真实 `Space` 预演、`⌘+Enter` 单次允许、`⌘+Shift+Enter` 30m 租约（高风险/污点隐藏并禁用）、`⌘+Backspace` 批注驳回，`capabilityLease` 经 page/session-view/composer-slot/controls 透传到路由。
- **T6-3 流式帧凝聚**：`session-stream-buffer.ts` 文本路径改由 `createStreamFrameCoalescer` 累积与 `stabilizeInFlightMarkdownTable` 稳态化，与 reasoning 共用单一 rAF；`session-view.tsx` 渲染前再次稳态化 streaming 文本；真实 SSE 经 `useDesktopSession` 暴露稳态 GFM 表格。
- **T6-4 工具集检查与自愈/脏表单守卫**：`ConnectorDrawer` 嵌入 `EffectiveToolsetInspector`（使用真实 `server.tools` 与 `allowFeedbackWithReadonly`），在探针失败、`reauth`、`revoked`、`saved-no-tools` 状态展示 `ConnectorSelfHealCard` 并通过 `onRecheck` 调用真实探针；`McpFormV2` 的 dirty 判定改为 `hasDirtyFormChanged`，与 `ConnectorDrawer` 的 `dirty-form-guard` Esc/背景拦截共用同一守卫。
- **T6-5 店铺草稿路由与页面**：新增 `main/commerce/storefront-draft-runtime.ts`、`/.sage/workspace/storefront` 路由（`preview`/`publish`，`local-system` 写准入，`LocalSystemUnavailableCode` 新增 `storefront-draft-unavailable`，路由矩阵与 `sage-route-authority.mjs` 登记 106 路由）；从工作区 `storefront-draft.json` 读取 brief/adHook，调用 `compileStorefrontBundle`、`evaluateStorefrontPrePublishGate` 与 `publishStorefrontDraft`（真实 ledger 审计、默认静态预览 webhook/Shopify 草稿主题端口），`WorkspaceDetailView` → `WorkspaceFilesTab` 渲染 `StorefrontDraftSection` + `BusinessCanvasStorefrontPane`，EU 医疗违规词 `cures mastitis` 返回 `BLOCKED_VETO` 并物理禁用发布按钮。
- 验证：`test/excel-diff-engine.spec.ts`、`test/t6-approval-lease-wiring.spec.ts`、`test/product-app/t6-approval-keyboard-lease-wiring.spec.tsx`、`test/product-app/t6-stream-frame-coalescer-wiring.spec.tsx`、`test/product-app/t6-connector-drawer-self-heal-inspector.spec.tsx`、`test/t6-storefront-workspace-draft-wiring.spec.ts`、`test/product-app/t6-storefront-draft-wiring.spec.tsx` 及既有回归通过；`tsc --noEmit` 通过；路由与架构门禁自测通过。

## Consequences

- 本地巡检、远程审批输入侧、审批回执 `via=remote-im`、Golden Eval 收割、`.sagepack` 与两个新门禁均已有真实测试与运行证据（具体命令见执行记录）。`pnpm run gate:full` 在 W4 收口时为 69/69；注册新门禁后需以最新运行结果为准。
- **W5-02 生产接线已补（2026-12-14）**：`main/index.ts` 传入 `remoteApproval`（`createRemoteApprovalWiring` 复用 `approvals` 存储，`via: 'remote-im'`）；`/.sage/inbox/channels` POST 新增 `remote-approver-arm`（仅平台渠道，主体写后不回显，授权仅内存有效）；平台渠道卡片渲染 `RemoteApprovalArming`；读投影仅返回布尔 `remoteApprovalArmed`。
- **未闭环项（不得宣称完成）**：
  - `ZeroBrickSovereignty` 第一切片已交付（2026-12-15）：身份刷新遇 `identity-refresh-unavailable` 时降级为内存态本地离线操作员会话，不落盘、不增 grant，刷新被拒仍落登录；全新未登录离线入口已由既有 `local-byok` 登录（登录页「使用本机密钥直连」）提供；模型路由自动故障转移（Primary Cloud → Secondary Proxy → Local Ollama/LM Studio）已接线：`model-routing.ts` 负责分层/排序/失败分类/冷却，`session-route-failover.ts` 驱动真实 Host `session/select-model` 切换，`session-channel.ts` 在持久 `turn/end` 供应商级失败与 `session/prompt` 拒绝时切换且不自动重放失败回合；Logto 舰队受控透传已交付：`logto-mcp-passthrough.ts` 校验连接器声明的非秘密 scopes/主体/组织，输出裁剪后的声明作用域授权，跨主体/跨组织、离线令牌与缺失作用域失败，过期与 probe 401 触发重取一次；声明仅入 metadata，不写入 `cordis.local.patch.yml`、日志或审计账本；`universal-http-mcp-client.ts` 支持逐请求动态头与 401 单次刷新重试；边界是 Sage 边界裁剪声明作用域集合，未改写上游 bearer 令牌本身；
  - 30 秒冷启动运行时遥测观察已交付（T3）：`zero-telemetry-cold-start-probe.mjs` 以 fresh `SAGE_ROOT` 试用模式冷启动真实 Electron 主进程（不登录），通过 `webRequest` 记录请求并取消非回环外网请求，本地 loopback 标记证明观察者可达，30s 静置后输出观察 JSON；`gate-zero-telemetry.mjs` 强制读取观察文件，缺失/未完成/静置不足/空观察/命中遥测域名均判红，注入 `https://www.google-analytics.com/x` 负控经真实观察判红；探针登记进 `ACTIVE_OBSERVER_FILES` 与 `ELECTRON_SPECS`；
  - `TurnMuxController`、`power-blocker-lease`、Host 连接器运行时、启动迁移、`/compact` 压缩器、公式保护确认链等 W1–W3 模块已按 T4–T6 接入真实产品调用链（2026-12-15）；W3 公式保护、审批坞/租约、流式帧凝聚、工具集检查/自愈诊断/脏表单守卫与工作区店铺草稿路由/页面均已接线并有定向测试；仍不得把测试通过等同于公开发布或 DMG 闭环。
- 所有改动只在本地分支提交，没有推送、部署、DMG 或公证。
- 剩余收口小票拆分见：[post-wave5 收口专项小票](../../../plans/2026-12-14-post-wave5-closure-tickets.md)。
