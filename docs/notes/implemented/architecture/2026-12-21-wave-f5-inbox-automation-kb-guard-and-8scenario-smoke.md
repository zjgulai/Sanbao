---
title: Wave F5：收件箱实时监控与封存回读、自动化工作区收敛与 C7 三向路由、六层知识库三方真交集守卫、生产默认基址及八场景端到端联调
doc_type: architecture
module: sage-shell
topic: wave-f5-inbox-automation-kb-guard-and-8scenario-smoke
status: accepted
created: 2026-12-21
updated: 2026-12-21
owner: self
source: human+ai
---

- 关联 ADR：[ADR-0702](../../../adr/ADR-0702.md)
- 日期：2026-12-21

## Problem

在完成 Wave F1–F4 启动注水、按需技能装载、云商务五路账本与多计费主体、两条旗舰 Store 工作流（`user-sentiment-analysis` 与 `content-review`）、`AccessPlan` 六类验签挂载器以及 Excel 写回字节级回滚（[ADR-0698](../../../adr/ADR-0698.md)、[ADR-0699](../../../adr/ADR-0699.md)、[ADR-0700](../../../adr/ADR-0700.md)、[ADR-0701](../../../adr/ADR-0701.md)）后，桌面端进入正式发布面收口前仍存在三组需要端到端闭合的工程与安全缺口：

1. **本地路径 `~` 安全展开、`48b` 实时文件投递监控、`TODO-B03` 授权账本回读验封、IM 渠道诚实回执与 `75` 静默时段免打扰尚未收口（`TKT-F5-01a`）**：
   - `B-09` 后半要求收件与自动化领域源声明支持 `~` / `~/` 用户主目录展开，同时严格拦截 `..` 穿越、受保护系统根目录、符号链接逃逸与 `$SAGE_ROOT` 私有数据根（[ADR-0543](../../../adr/ADR-0543.md)）。
   - `48b` 文件投递渠道需在显式启用时以 `0700` 权限建目录并挂载事件驱动 `fs.watch` 实时监控（防抖、双采样写稳校验、SHA-256 去重、过滤 `.DS_Store`/`.tmp`/`.crdownload` 临时文件、停用/退出干净 `close()`），且冷启动未启用文件渠道时必须维持 `0` 个监控句柄以守住空闲渲染 `productFrames = 0`。
   - `approval-grants.ts` 遗留 `TODO-B03` 尚未执行写后 `0600` 权限核验与磁盘密文封存回读校验；飞书长连接与企微 Webhook 在入库异常或 HTTP `200` 业务错误码下存在伪成功回执与轮询写盘触发重连风暴的风险；`75` 系统通知免打扰在非法时间串下存在 `NaN` fail-open 缺口。
2. **自动化交付物落盘漂移、`C7` 三向结算路由、六层知识库运行时三方真交集守卫、`41` 动态知识图谱与 `71 → A08` 记忆物理撤回未完全闭环（`TKT-F5-01b`）**：
   - 无头自动化执行器曾存在将产物落入 `$SAGE_ROOT/automation/deliverables` 的路径漂移，缺少强制 `workspaceRoot` 边界收敛以及按 `C7` 结算结果区分 `stored_deliverable`、`threshold_met` 与 `unbilled_history_only`（`< 30` 条有效评论或运行失败 `0 credits` 不计费）的三向分发闭环。
   - 六层知识库（`mine | org | domain | scenario | company | sage_pack`，[ADR-0695](../../../adr/ADR-0695.md)）在主会话注入（`session-kb-context.ts`）与 MCP 召回（`knowledge-recall-mcp.ts`）两条检索热路径上，需强制执行 `组织授权 ∩ 专家/工作流声明 ∩ KnowledgeSelectionIntent` 运行时三方真交集与零向上冒泡；当 `39b` 外部动态容器处于 `explicit_select` 且状态为 `inaccessible | expired` 时必须 fail-closed 标记 `coverageGap`（严禁回退扫描全工作区）；无权命中的正文与标题必须在入模/返回前物理剥离，仅返回 `有 N 条你无权查看的依据` 并写入 `c07-ledger`。
   - `41` 知识图谱尚缺基于已注册知识库、专家绑定、产物血缘与 Store 交付台账的运行时确定性派生；`71` 记忆删除/丢弃后尚需同步物理擦除工作区 `MEMORY.md` 规则以确保下一轮对话 `0` 残留。
3. **公证正式版缺少零环境变量下的 `https://sagegogo.com` 全链路默认基址收敛、全产品八场景零夹具联调套件及线上只读生产握手证据（`TKT-F5-02`）**：
   - 当公证正式版（`distribution: 'release'`、`trialBuild: false`、`signing.notarized: true`，[ADR-0539](../../../adr/ADR-0539.md)）在构建或运行期未显式注入 `SAGE_BUILD_CLOUD_COMMERCE_*` 或 `SAGE_UPDATE_FEED_URL=""` 为空串时，云商务、官网登录/账单、多计费主体、Store 目录/报价/上传/`AccessPlan` 载荷拉取及 Squirrel.Mac 自动更新源需统一收敛至 `https://sagegogo.com`（同时保留 `https://store.sagegogo.com/install/market.md` 与 `/mcp/v1` 外链语义，且非公证/内测/试用构建继续 fail-closed）。
   - 桌面端尚缺一套在本地 `127.0.0.1` 协议栈上串联全部 8 个核心业务场景的零夹具全产品 E2E 回归套件，以及针对线上 `https://sagegogo.com` 生产端点的只读握手实测记录。

## Decision

1. **安全 `~` 路径展开、`48b` 按需 `0700` 文件投递监控、`TODO-B03` 封存回读校验、诚实 IM 回执退避与 `75` 静默时段免打扰（`TKT-F5-01a` / `D1`）**：
   - **收口 `B-09` 后半（安全 `~` / `~/` 展开）**：在 `apps/sage-shell/src/main/domain/declaration-fields.ts` 新增 `expandAdoptablePath` 并接入 `adoptablePath`（贯通 `watch-source.ts`、`schedule-source.ts`、`webhook-source.ts`、`domain-source-mutations.ts` 与 `inbox-channel-store.ts`），仅对 `~` 与 `~/` 执行主目录展开并在目标存在时解析真实符号链接，强制拦截相对路径、`..` 段、NUL 字节、超长路径、系统受保护根目录（`/`、`/etc`、`/private/etc`、`/System`、`/usr`、`/bin`、`/sbin`、`/Library`、`/var`）以及 `$SAGE_ROOT` 私有目录树；展示面复用 `sanitizeDisplayDataRoot` 脱敏为 `~/...`。
   - **`48b` 按需实时文件投递监控**：在 `inbox-provider-file.ts` 实现 `createInboxFileDropWatcher` 并由 `main-inbox-wiring.ts`（`syncFileWatchers` + `subscribeInboxChannelChanges`）动态对账——冷启动无激活 `file` 渠道时不建目录、不挂 `fs.watch`（`0` 监控句柄，严守 `productFrames = 0`）；用户显式启用后以 `0700` 权限创建投递目录（默认 `~/Documents/Sage-Inbox`），经防抖、双采样文件大小/mtime 写稳确认与 SHA-256 摘要去重后，将业务投递文件（`.xlsx`/`.csv`/`.pdf`/`.docx`/`.md`/`.png`/`.jpg`/`.jpeg`/`.zip` 及向后兼容 `.json`）持久化为 `48 收件` 待处理 `文件投递`，自动忽略 `.DS_Store`、`.tmp`、`.crdownload`、隐藏点文件与 `~$*` 锁文件，并在暂停/移除渠道或应用退出时干净调用 `close()` 释放全部定时器与 `FSWatcher`。
   - **收口 `TODO-B03`（授权账本封存回读校验）**：在 `apps/sage-shell/src/main/authority/approval-grants.ts` 移除 `TODO-B03`，拒绝账本与设备密钥路径上的符号链接，并在原子写盘后强制校验 `0600` 文件权限及完整磁盘密文回读解封一致性（损坏、权限失配或摘要不符一律 fail-closed）。
   - **飞书/企微诚实回执与重连退避**：`inbox-platform-reply.ts` 暴露真实 `httpStatus` 与 `error`（拒绝将 HTTP `200` 业务错误体伪造为成功）；`inbox-provider-wecom-webhook.ts` 在 `onMessage` 抛错时回滚去重键并返回 `500`（杜绝假 `200` 吞消息）同时提供有界 `receipts()`；`inbox-provider-feishu-ws.ts` 在入库失败时记录 `feishu-ws-ingest-failed` 不发假 ACK，在 `channel-poll-record` 中抑制渠道配置变更广播以避免重连风暴，并通过 `inFlightConnects` 并发去重与前置 `scheduleReconnect` / `cleanupChannel` 消除定时器泄漏。
   - **`75` `22:00–08:00` 静默时段免打扰**：在 `notification-delivery.ts` 导出 `isInQuietHoursWindow`，对非法时钟字符串统一回退至 `22:00–08:00`（闭合 `NaN` fail-open），在静默窗口内压制非门控 `kind: 'system'` 系统通知，同时放行审批与安全门控 `needsAction` 高优告警。
2. **自动化 `workspaceRoot` 强隔离收敛与 `C7` 三向结算路由（`TKT-F5-01b` 前半 / `D2`）**：
   - 在 `headless-workflow-executor.ts`、`automation-store.ts`、`automation-scheduler.ts` 与 `main-domain-wiring.ts` 强制校验并透传 `workspaceRoot`（`validateAutomationWorkspaceRoot` + `resolveContainedDeliverablePath`），彻底停止向 `$SAGE_ROOT/automation/deliverables` 倾倒产物；所有交付文件仅允许以 `0600` 原子落盘至受控 `<workspaceRoot>/deliverables/<runFolder>/`，严禁相对路径、`..`、系统根、`$SAGE_ROOT` 或符号链接逃逸；公证正式版无覆盖环境变量时 `defaultResolveStoreMcpUrl` 安全回退至 `https://store.sagegogo.com/mcp/v1`（非公证构建保持 `null` fail-closed）。
   - 落地 `settleAutomationC7Outcome` `C7` 三向结算路由：
     1. `stored_deliverable`：交付物落盘至 `<workspaceRoot>/deliverables/<runFolder>/` 并登记至 `54 成果`（`store-deliverables.v1.json`），`0` 收件告警、`0` 系统通知；
     2. `threshold_met`：同步登记 `54 成果` 并向 `48 收件` 投递未读待拍板 `[高优待处理]` 告警（复用激活渠道或零文件监控句柄的 `paused` `platform` 告警通道）；
     3. `unbilled_history_only`（有效评论 `< 30` 条或预检/运行失败）：严格 `0 credits` 不扣费、`0` 交付物落盘、`0` 收件打扰，仅记录 `58` 自动化运行历史并向 `61 通知中心` 发送单条被动 `taskDone` 提醒。
3. **六层知识库运行时三方真交集守卫、`41` 动态知识图谱派生与 `71 → A08` 记忆物理撤回（`TKT-F5-01b` 后半 / `D3`）**：
   - 新增 `apps/sage-shell/src/main/knowledge/knowledge-intersection-guard.ts` 并同时接入 `session-kb-context.ts`（含 `commerce-session-bridge.ts` 无显式守卫参数调用路径）与 `knowledge-recall-mcp.ts`（含 stdio MCP `tools/call` 实时调用路径）：对 `mine | org | domain | scenario | company | sage_pack` 六层作用域执行零向上冒泡与 `组织授权 ∩ 专家/工作流声明 ∩ KnowledgeSelectionIntent` 运行时三方真交集计算。
   - 当 `39b` 外部动态容器处于 `explicit_select` 且状态为 `inaccessible | expired | stale | connectorRemoved` 时，即使宿主 MCP 工具表面仍挂载，也一律 fail-closed 判定 `coverageGap`（`broadenedToWorkspace: false`，零全工作区回退扩搜）。
   - 检索结果按 `entry.entryId → base.baseId` 精确归属（同名知识库碰撞时对未授权库 fail-closed），在返回前物理剥离全部无权命中的正文、标题与摘要片段，仅向会话/工具面暴露 `有 N 条你无权查看的依据`，并将裁决落盘至 `c07-ledger.ts`。
   - 新增 `graph-runtime-derivation.ts` 接入 `graph-store.ts`（`observed-pages.tsx` 保持 `410L` 零改动），从已注册本地知识库与条目、`expert-kb-bindings`、`artifact-lineage.json` 及 `store-deliverables.v1.json` 动态确定性派生 `41` 知识图谱实体、事实与专家共引协作边。
   - 在 `memory-store.ts`、`workspace-memory-md.ts` 与 `main-collaboration-knowledge-wiring.ts` 闭合 `71 → A08` 物理撤回：`POST /.sage/memory` 的 `item-remove` / `candidate-discard` 物理删除 `MEM-*` / `MCAND-*` JSON 条目、清理悬空 `conflictMemoryId`、触发 SQLite FTS5 `recall-index.sqlite` 刷新，并调用 `retractRuleFromWorkspaceMemoryMd` 物理剥离活跃与绑定工作区 `MEMORY.md` / `.sage/MEMORY.md` 中的撤回规则（托管空文件自动解链），确保下一轮会话 `0` 残留。
4. **公证正式版 `https://sagegogo.com` 默认基址收敛、八场景零夹具全产品 E2E 套件与线上生产只读握手实证（`TKT-F5-02` / `D4`）**：
   - 在 `env-registry.ts`、`cloud-commerce-client.ts`、`cloud-commerce-session-service.ts`、`desktop-store-client.ts`、`main-access-plan-wiring.ts` 与 `auto-updater.ts` 收敛正式版默认基址：仅当构建印章满足公证正式版（`distribution === 'release' && !trialBuild && notarized`）且环境/印章覆盖未设置或为空白串时，云商务五路账本、官网登录与账单跳转、多计费主体切换、Store 目录/报价/多部分上传、`AccessPlan` `/artifacts/<slug>` 直拉（`createDirectAccessPlanArtifactPuller`）统一默认指向 `https://sagegogo.com`，Squirrel.Mac 更新源（`resolveMainUpdateFeedUrl`）默认指向 `https://sagegogo.com/releases/latest-mac.json`；未打包、内测、试用或未公证印章继续严格 fail-closed（`cloud-not-configured`）。
   - 对 `store.sagegogo.com` 实施大小写/尾斜杠/`:443` 安全的 Origin 级归一化至 `https://sagegogo.com`，同时显式保留外部安装文档 `https://store.sagegogo.com/install/market.md` 与远程工具端点 `https://store.sagegogo.com/mcp/v1` 不被改写（由离线单测 `apps/sage-shell/test/wave-f5-prod-base-url.spec.ts` 锁定）。
   - 新增全产品零夹具 8 场景端到端联调套件 `apps/sage-shell/test/wave-f5-full-product-8scenarios-e2e.spec.ts`，完全基于本地 `127.0.0.1` 协议栈（`test/` 内 `0` 公网请求）串联校验启动/试用/正式基址、云账本与多计费主体、`user-sentiment-analysis` 三档结算与 `C6` 门控、`content-review` 多部分上传与 `revisionId` 替换、`AccessPlan` 验签六类挂载、Excel 冲突守卫与字节级回滚、`48b` 文件投递 + `TODO-B03` + `75` 免打扰、以及自动化 `workspaceRoot`/`C7` 三向路由 + 六层知识库三方交集/`C07` + `71` 记忆撤回。
   - 在 `test/` 之外对线上生产环境 `https://sagegogo.com` 执行一次性只读 `GET` 握手探针（无凭据写入、无仓库临时脚本残留），实测脱敏读数如下：

| Endpoint (`GET`) | Observed UTC | HTTP | Key Readout Summary |
| --- | --- | --- | --- |
| `https://sagegogo.com/health/ready` | `2026-12-21T04:19:02.783Z` | `200` | `{"status":"ready"}` (`application/json`, `19 B`) |
| `https://sagegogo.com/api/billing/catalog` | `2026-12-21T04:19:03.091Z` | `200` | `version: "2026-12-19.1"`, `terms_version: "purchase-2026-12"`, `policy_version: "2026-11-25.1"`, `currency: "CNY"`, `6` plans (`trial` `0`, `pro` `19900`/`199000`, `pro_plus` `49900`/`499000`, `ultra` `199000`/`1990000`, `teams` `69900`/`699000`, `enterprise` `null`) + `4` credit packs (`11900`, `54900`, `99000`, `469000`) = **`12` priced tiers** (`8` plan cycles + `4` packs); **`¥0.01` / `1`-fen count = `0`** |
| `https://sagegogo.com/api/store/v1/catalog` | `2026-12-21T04:19:03.239Z` | `200` | `authenticated: false`, `perspective: "seller"`, **`25` items** (`summary_counts.total = 25`, `pagination.total_items = 25`; `by_kind`: `workflow: 9, workbench: 3, skill: 3, knowledge_base: 3, extension_package: 3, tool_service: 4`; `by_supply_state`: `runnable: 4, preparing: 15, explicit_gap: 6`) |
| `https://sagegogo.com/releases/latest-mac.json` | `2026-12-21T04:19:03.816Z` | `200` | Valid Squirrel.Mac JSON manifest: `currentRelease: "0.2.11"`, `version: "0.2.11"`, `name: "Sage 0.2.11"`, `url: "https://sagegogo.com/releases/Sage-0.2.11-mac.zip"`, `pub_date: "2026-12-19T09:06:38.295Z"`, `sha256: "c038f7e1578cc1844d6f962d225f89f5c0edc1e72fa4c0040c8be42865517f4d"` |

5. **路由权威守恒、冻结清单、热点文件行数、渲染层零 Node 隔离与净室红线（`D5`）**：
   - 死守 `106/106` `sage-route-authority` 路由分母守恒（零新增 IPC 或 `/.sage/*` HTTP 路由），完整保留 `cloud-commerce-session-service.ts` 的 4 处 `deps.rootEligibility.admit(root.generation)`、4 处 `if (!sameLease(lease)` 与 2 处 `deps.openExternal(` 字面守卫。
   - 保持 `docs/specs/2026-11-26-billing-accounts-*.json`、`packaging-sage/product.json` 与 `apps/sage-shell/DESIGN.md` 零字节改动（[ADR-0542](../../../adr/ADR-0542.md)）。
   - 严守文件行数与分层预算：`src/main/index.ts <= 1,460L`（保持 `1,426L` 零净增）、`observed-pages.tsx <= 420L`（保持 `410L`）、`client-readout-parsers.ts <= 620L`、`extensions-page.tsx <= 400L`（[ADR-0696](../../../adr/ADR-0696.md)），所有新增或触碰非生成文件 `<= 1,000L`，`desktop-bundle.js <= 3,310,000 B`（[ADR-0701](../../../adr/ADR-0701.md)）。
   - 严禁在 `src/product/` 引入 Node `fs` 或主进程监控/存储模块；严守 `D-78` 净室红线、零本机用户绝对路径与 `test/` 内零公网 HTTP 调用。

## Alternatives considered

- **应用冷启动时无条件创建 `~/Documents/Sage-Inbox` 并常驻开启 `fs.watch`**：否决。用户未显式开启文件投递渠道时擅自创建主目录文件夹违反最小侵入原则，且冷启动常驻后台文件事件源会破坏空闲渲染 `productFrames = 0` 预算。
- **自动化未显式传入工作区时继续把产物回退写入 `$SAGE_ROOT/automation/deliverables`**：否决。`$SAGE_ROOT` 属于应用私有运行态数据根而非用户可见业务工作区（[ADR-0543](../../../adr/ADR-0543.md)），混放会导致 `16c` 工作区文件树与 `54 成果` 血缘失步并引入私有根逃逸面。
- **`39b` 外部动态知识容器 `inaccessible | expired` 时静默退回全工作区检索，或在无权提示中附带被拒文档标题供用户排查**：否决。静默扩搜违反显式选库边界并会混入未选语料；泄露未授权文档标题或片段构成越权信息披露，必须物理剥离并仅返回 `有 N 条你无权查看的依据` + `c07-ledger` 审计记录。
- **对未公证内测/开发构建也无条件默认回退至线上 `https://sagegogo.com`，或在 `vitest` 常驻套件内直接请求线上 `sagegogo.com`**：否决。非公证构建无显式环境配置时必须保持 `cloud-not-configured` fail-closed 以防测试脏流量污染生产账本；常驻测试挂公网违反离线可重复门禁原则，因此生产握手仅以一次性只读探针取证固化，常驻 E2E 全部运行于 `127.0.0.1` 本地协议栈。

## Consequences

- 正面：`B-09` 后半安全 `~` 展开、`48b` 按需 `0700` 文件投递监控、`TODO-B03` `0600` 封存回读校验、飞书/企微诚实回执与重连退避、`75` 静默时段免打扰、自动化 `workspaceRoot` 强收敛与 `C7` 三向结算路由、六层知识库三方真交集守卫（零冒泡、`39b` `coverageGap` 零回退、无权正文物理剥离与 `C07` 台账）、`41` 动态图谱派生、`71 → A08` 记忆物理撤回、公证正式版 `https://sagegogo.com` 全链路默认基址及本地 `127.0.0.1` 八场景零夹具全产品 E2E 在 `106/106` 路由守恒下完整收口。
- 边界与约束：线上 `https://sagegogo.com` 四个核心只读端点（`/health/ready`、`/api/billing/catalog` `purchase-2026-12` 12 档正式价且 `0` 一分钱测试档、`/api/store/v1/catalog` 25 项供给目录、`/releases/latest-mac.json` Squirrel 清单）全部实测 `HTTP 200` 对齐；冻结清单、热点行数上限、渲染层零 Node 隔离与 `D-78` 净室红线完整保持。
- 后续动作：由 [ADR-0702](../../../adr/ADR-0702.md) 登记并同步生成机器可读决策账本 `docs/adr/decisions.json`，供后续公证打包批次与跨仓契约门禁统一消费。
