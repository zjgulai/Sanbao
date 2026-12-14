# Post-Wave 5 生产接线收口专项小票（2026-12-14）

关联：[ADR-0670](../adr/ADR-0670.md)、[Wave 5 决策记录](../notes/implemented/architecture/2026-12-14-wave5-patrol-remote-approval-and-gates.md)

背景：Wave 1–5 主线已合入 `main`（`bb1495c6d`），W5-02 生产接线（武装路由动作、活跃事项适配器、渠道武装 UI）已于 `d5255d953` 收口。本文件把仍未闭环的四类生产接线拆成可独立验收的小票；每张票只描述范围、入口文件、约束与验收命令，不声称已完成。

## T1 · W5-03a 离线永不锁机主权（`ZeroBrickSovereignty`）

- **状态（2026-12-15，已完成）**：`main/authority/offline-sovereignty.ts` + `identity-session-manager` 可选 `enterOfflineSovereign` + `main/index.ts` 注入已交付：刷新遇到 `identity-refresh-unavailable`（或无可刷新令牌）时种入内存态「本地离线操作员」会话（无令牌/无 verifiedClaims → 不落盘），`identity-refresh-rejected` 与未注入回退仍 fail closed。全新未登录且离线时的登录页入口由既有 `/.sage/login?mode=local-byok`（登录页「使用本机密钥直连」，本地供给 operator 策略、无网络依赖）提供。模型路由自动故障转移（Primary Cloud → Secondary Proxy → Local Ollama/LM Studio）已接线：`main/settings/model-routing.ts`（分层/排序/失败分类/冷却）、`main/session/session-route-failover.ts`（真实 `session/select-model` 切换）与 `session-channel.ts`（持久 `turn/end` 错误与发送前健康选路，不自动重放失败回合）通过定向测试与 typecheck。
- **目标**：当 Logto 身份服务不可达 / 外网断联 / 主模型 API 401/429/5xx 时，桌面端不得锁死在登录遮罩。允许进入本地离线主权模式：查阅 `$SAGE_ROOT` 历史事项与知识库、运行本地确定性财务核算器、导出本地交付物；模型路由支持 Primary Cloud → Secondary Proxy → Local Ollama/LM Studio 故障转移。
- **现状（未实现）**：`product/app/desktop/page.tsx` 的 `deriveDesktopShellGate` 在 `auth === 'signed-out'` 且非 `trialEntry` 时固定返回 `'login'`（无论 `identityFailure` 是否为 `identity-refresh-unavailable`）；`main/authority/identity-session-manager.ts` 刷新失败即落 `identity-refresh-unavailable`，本地路由（`state.read` 等）因无身份会话而拒绝。`main/authority/trial-mode.ts` 只在启动期由构建身份 / `SAGE_TRIAL_MODE` 决定，不可在运行期切为离线身份。
- **入口文件**：`main/authority/identity-session-manager.ts`、`main/authority/trial-mode.ts`、`main/authority/organization-policy-reconcile.ts`、`appservice/composition.ts`、`appservice/projection-read-admission.ts`、`product/app/desktop/page.tsx`（`deriveDesktopShellGate`）、`product/app/desktop/login-page.tsx`、`main/index.ts`（行预算 `<1680`）。
- **约束**：
  1. 离线模式不得放宽任何写权限或外部写路由；只允许本地读、本地确定性计算与本地导出。
  2. 不得伪造 `signed-in` 生产身份；离线身份必须是**具名、可审计、显式降级**的本地模式，状态与拒绝原因必须在 bootstrap/DTO 可见。
  3. 不得把 `identity-refresh-rejected`（服务端明确拒绝）误判为离线；只有 `identity-refresh-unavailable` 可触发降级候选。
  4. 现有 `trial-mode` 的构建身份边界（未打包 / `trialBuild` / 拒绝）保持不回退。
  5. 策略与身份改动需遵循 ADR-0164 / ADR-0352；新增可测试的纯函数放在 main/appservice 层，入口需真实走 `handleSageServiceRequest` 组合测试。
- **验收**：模拟 Logto/模型端不可达 + `identity-refresh-unavailable`，断言 shell gate 进入离线模式、`state.read` 与本地账本/知识读、确定性财务核算、本地导出均可用且 0 外部写入；`identity-refresh-rejected` 仍落登录；在线恢复后重新鉴权；`pnpm typecheck` 与相关 route/authority 测试通过。

## T2 · W5-03b Logto 舰队 OIDC Token 受控透传

- **状态（2026-12-15，已完成）**：`main/extensions/logto-mcp-passthrough.ts`（`mcp-oauth.ts` 导出）实现连接器非秘密声明校验、JWT 声明提取、声明作用域裁剪、跨主体/跨组织/离线令牌拒绝、过期经注入刷新重取一次；`mcp.ts` + `mcp-metadata-store.ts` 仅把声明存 metadata，probe 通过临时 `${credential:...}` 模板 + `ephemeralCredentials` 注入授权头并在 401 时强制刷新重试一次，`cordis.local.patch.yml` 不写令牌/声明；`host/universal-http-mcp-client.ts` 支持逐请求 `dynamicHeaders` 与 401 `refreshHeaders` 单次重试；`main-session-satellites.ts` 接入真实 TokenVault/identitySessions/组织策略；新 spec 覆盖裁剪、拒绝重取与审计账本无明文令牌负控。边界：裁剪的是 Sage 边界上的声明作用域集合，不改写上游 bearer 令牌本身。

- **目标**：内部 `L1-EMG` 产品矩阵 MCP 连接器可直接透传经受控作用域裁剪的 Logto OIDC Token。
- **现状（未实现）**：`main/extensions/mcp-oauth.ts` 已具备 PKCE S256、RFC 9728/8707、RFC 7591 动态注册与 refresh token 轮换及密封存储；但没有 Logto 内部令牌透传分支。
- **入口文件**：`main/extensions/mcp-oauth.ts`、`main/extensions/mcp.ts`、`host/universal-http-mcp-client.ts`。
- **约束**：透传令牌必须按连接器声明的作用域裁剪，不得写入 `cordis.local.patch.yml` 或日志；跨组织/跨主体令牌必须拒绝；不得绕开既有审批与审计账本。
- **验收**：受控作用域裁剪、过期/拒绝重取、审计账本不落明文令牌的负控测试。

## T3 · W5-04a 30s 冷启动零遥测运行时观察

- **状态（2026-12-15，已完成）**：新增 `test/support/zero-telemetry-cold-start-probe.mjs`（真实 Electron fresh-root 试用模式冷启动、webRequest 观察、取消非回环外网、loopback 标记可达性、可选 analytics URL 注入负控）与 `test/zero-telemetry-cold-start.spec.ts`（写入 `tmp/outputs/zero-telemetry-cold-start-observation.json`）；`gate-zero-telemetry.mjs` 强制读取并校验观察文件，缺失/畸形/未完成/静置不足 30s/空观察/遥测域名全部判红（P-02）；探针登记进 `ACTIVE_OBSERVER_FILES` 与 `vitest.electron.config.ts`，`gate.mjs` 已接线。

- **目标**：把 `scripts/gates/gate-zero-telemetry.mjs` 导出的 `checkObservedLifecycleRequests` 接到真实 Electron 冷启动 30 秒静置探针，产出观察文件供门禁读取（替代当前「no runtime observation input (static scan only)」说明）。
- **入口文件**：`scripts/gates/gate-zero-telemetry.mjs`、`apps/sage-shell/test/support/*-probe.mjs`、`apps/sage-shell/vitest.electron.config.ts`、`scripts/gate.mjs`。
- **约束**：探针只做本地冷启动，不登录、不访问真实外网业务接口；不得把空观察或未跑到的探针判绿（P-02）。
- **验收**：Electron 探针统一输出可被 gate 读取的观察 JSON；注入 `https://www.google-analytics.com/x` 负控必须判红。

## T4 · W1 生产调用链接线

- **状态（2026-12-15，已完成）**：TurnMux 4MB 背压接入 Host `session/follow` 与主进程 SSE（`base/turn-mux-controller.ts`、`host/bridge-endpoints.ts`、`main/session/session-ux-wiring.ts`）；`power-blocker-runtime` 随真实 turn 活跃/结束、流取消与退出持有/释放租约（`main/runtime/power-blocker-runtime.ts`、`session-channel.ts`、`main/index.ts`）；Host 启动剥离上游 `dsh-mcp-client` 行并由硬化 `universal-http-mcp-client` / `stdio-mcp-sandbox` / `mcp-governance-bridge` 加载、审批与审计，使用 `createMcpToolDefinition` 保留 `mcp__` 命名，新增模块已登记 `HOST_LIB_FILES`；`connector-registry` 的 export/discover/revoke 接入 `/.sage/extensions/mcp` 的 `connector-export`/`connector-discover`/`connector-revoke` 动作并同步路由矩阵与 gate 事实。

- **T4-1 `TurnMuxController`**：接入真实会话流式输出与背压路径（入口：`main/main-session-satellites.ts`、`host/bridge-endpoints.ts`、`main/index.ts`）；保持 4MB 帧预算与取消语义；真实组合测试覆盖大帧背压与客户端取消。
- **T4-2 `power-blocker-lease`**：接入真实长回合 / 异步任务生命周期（入口：`main/index.ts` 行预算内抽模块、`main/runtime/*`）；turn/进程结束必须释放；禁止无租约调用系统电源接口。
- **T4-3 Host 连接器硬化运行时**：把 `host/universal-http-mcp-client.ts` / `stdio-mcp-sandbox.ts` / `mcp-governance-bridge.ts` 接到真实 Host 连接器加载与工具调用（可用已安装 `@deepseek-ai/dsh-mcp-client` 的 `createMcpToolDefinition` / `ToolsService.register` 公共 API），保留既有 `mcp-client-*` 配置、审批与命名；新增模块需登记 `profile/layout.ts` 的 `HOST_LIB_FILES`。
- **T4-4 `connector-registry`**：确认 `revokeConnector` / `exportSanitizedConnectors` / `discoverL1Manifest` 的真实调用点或按需接线；不得保留仅测试调用的死路径。
- **验收**：`LoopbackAdGrowthTwinServer` 经真实 Host 连接器 51 工具联调、硬化客户端错误/SSRF/审计负控、`HOST_LIB_FILES` 物化测试与 `gate:full`。

## T5 · W2 生产调用链接线

- **状态（2026-12-15，已完成）**：启动迁移接入 root-startup-gate 之前（仅已封账本，回滚 <50ms）；启动生命周期打开 ledger/recall SQLite 并登记 `DATA_FILES`/`DATA_FILE_WRITERS` 与关闭释放；`/compact` 在 `session-channel` 走 `ledger-pinned-compactor`（12 项 0% 漂移 + 账本回执）；场景分支随侧聊 fork 投影，召回索引合入搜索与产物索引，血缘/缩略图接入产物观察链并计数对账；专家 DAG 注册到 `dispatch_expert` 的 `fanOutLanes`/`fanOutSeats` 入口（3 路并发与冲突检出）。

- **T5-1 启动迁移**：在 `main/index.ts` 启动闸门（root-startup-gate）之前接入 `main/migration/seal-aware-migrator.ts`；保留根封印校验，不自动迁移真实用户数据（测试用隔离根）。
- **T5-2 账本打开**：运行时打开 `persistence/ledger-sqlite-store.ts` / `recall-index-sqlite.ts`，登记到 `DATA_FILES` 写者与启动生命周期。
- **T5-3 `/compact`**：真实会话压缩命令走 `main/session/ledger-pinned-compactor.ts`（入口：session control / compactor 路径）；保持 12 项小数 0% 漂移与账本回执。
- **T5-4 场景分支 / 召回索引 / 知识计数 / 血缘与缩略图**：`scenario-fork-projector.ts`、`recall-index-sqlite.ts`、`artifact-lineage-registry.ts`、`offscreen-thumbnail-worker.ts` 分别接到会话分支、搜索/知识读取、计数对账与产物链路。
- **T5-5 专家 DAG**：`expert-dag-coordinator.ts` 接到真实专家并发扇出路径（若当前无真实扇出入口，需显式登记并设计入口）。
- **验收**：隔离根迁移回滚 `<50ms`、连续 3 次压缩 0 漂移、并发扇出与库存冲突检出、血缘伪造拦截门禁。

## T6 · W3 生产调用链接线

- **状态（2026-12-15，已完成）**：公式保护预检接入 `excel-diff-engine.ts` 确认写回（静态覆盖/删除公式返回 `ERR_FORMULA_CELL_PROTECTED` 且零写盘）；`ScopedCapabilityLeaseStore` 持久化接入真实 approvals 与自动放行（30m 四元组、破坏性/污点拒绝，Host 污点经 approval-relay → bridge → 桌面 DTO 传播），`KeyboardApprovalDock` 接入 `SessionActionDock`/`ApprovalPendingCard` 真实审批键盘流；`stream-frame-coalescer` 接入 `session-stream-buffer` 与 `session-view`；`EffectiveToolsetInspector`、`ConnectorSelfHealCard`、`dirty-form-guard` 接入 `ConnectorDrawer`/`McpFormV2`；`storefront-draft-runtime` 与 `/.sage/workspace/storefront` 路由接到工作区 `WorkspaceFilesTab` 的 `BusinessCanvasStorefrontPane`（EU `cures mastitis` → `BLOCKED_VETO` 并锁定发布；`publishStorefrontDraft` 写真实 ledger）。

- **T6-1 公式保护补丁**：`main/files/formula-preserving-patcher.ts` 接到 `.sage/excel-diff` 确认写回链路（入口：`main/index.ts` / `main/main-session-satellites.ts` 的 excelDiff 写回）。
- **T6-2 审批坞与租约**：`keyboard-approval-dock.tsx`、`main/authority/scoped-capability-lease.ts` 接到真实 approvals 存储与桌面审批 UI；保持 30 分钟四元组租约污点失效。
- **T6-3 流式帧凝聚**：`stream-frame-coalescer.ts` 接到真实会话流视图渲染（入口：`desktop/session/session-view.tsx`）。
- **T6-4 工具集检查与脏表单守卫/自愈卡**：`effective-toolset-inspector.tsx`、`dirty-form-guard.ts`、`connector-self-heal-card.tsx` 接到真实连接器抽屉与错误路径。
- **T6-5 店铺草稿服务与面板**：`storefront-compiler.ts` / `storefront-service-bridge.ts` / `business-canvas-storefront-pane.tsx` 接到真实工作区草稿路由与页面。
- **验收**：`ERR_FORMULA_CELL_PROTECTED`、租约污点、审批坞键盘流、欧盟违规医疗词 `BLOCKED_VETO`、草稿预览与 `gate-craft-27` / `desktop-design-scale` / `gate:full`。

## 通用约束（每张票都必须遵守）

1. 受保护路径零 diff：`vendor/`、`packaging-sage/product.json`、`apps/sage-shell/config/shell.cordis.patch.yml`、依赖集、`business-matter-event-store.ts` schema v1、`assets/experts/expert-registry.json`、`cloud-commerce-session-service.ts`。
2. `main/index.ts` 维持 `<1680` 行（`paper-tiger-census.spec.ts`）；新文件 `<=380` 物理行；路由矩阵与 `sage-route-authority.mjs` 事实同步且分母只增不减；`DATA_FILES` 唯一路径登记。
3. 每张票实跑证据：定向测试 + `pnpm typecheck` + `CI=1 pnpm run gate:full`，不接受口头验收。
