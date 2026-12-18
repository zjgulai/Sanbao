---
title: Store V2 AccessPlan 桌面配对闭环全栈技术规格书（to-spec）
doc_type: architecture
module: sage-shell
topic: store-v2-access-plan-desktop-pairing-spec
status: proposed
created: 2026-12-18
updated: 2026-12-18
owner: self
source: human+ai
---

# Store V2 AccessPlan 桌面配对闭环全栈技术规格书（to-spec）

- **受控决策**：[ADR-0687](../adr/ADR-0687.md)、[ADR-0679](../adr/ADR-0679.md)、[ADR-0541](../adr/ADR-0541.md)、[ADR-0681](../adr/ADR-0681.md)
- **决策记录**：[Note](../notes/proposed/architecture/2026-12-18-store-v2-access-plan-desktop-pairing.md)
- **执行票据**：[to-tickets](../plans/2026-12-18-store-v2-access-plan-desktop-pairing-tickets.md)
- **关联契约**：[账号与身份跨仓契约](2026-11-25-account-identity-contract.md)、[现行出货壳层契约](2026-12-12-stitch-27-surface-contract.json)、[WP-D08-10 七维能力事实档案](../evidence/dev-00/WP-D08-10.md)
- **阶段纪律**：Stage 1 完成只读盘点与全栈规格初稿；Stage 2 对照上游 `Sage-2.0`（`backend/store_v2_access.py`、`backend/desktop_store.py`）逐字段对齐真实 Wire 契约并进入分批编码。

---

## §0 代码库只读深度盘点基线（Read-Only Reconnaissance）

### 0.1 `Electron main` 协议、身份与云商务请求层

| 核实维度 | 真实文件路径与行号 | 现状核实结论与差距 |
| --- | --- | --- |
| 内部特权协议 `dsh-app://` | `apps/sage-shell/src/main/index.ts:117-122, 1509-1536`<br>`apps/sage-shell/src/main/route.ts:6-16`<br>`apps/sage-shell/src/product/contracts.ts:51, 107-115` | 已注册特权协议 `dsh-app`，仅放行 `dsh-app://app/index.html`（及 `#excel-diff=<uuid>`、`#matter-clipper`）与 `dsh-app://app/.sage/*` 服务调用；外部网页或 OS 无法直接导航该协议。 |
| OS Deep Link `sage://` | `apps/sage-shell/src/main/index.ts:1581-1582, 1634-1640`<br>`packaging-sage/assemble.sh:234-253`<br>`apps/sage-shell/src/product/app/desktop/extensions/workflow-detail-drawer.tsx:65` | **缺口**：`src/` 全树 `setAsDefaultProtocolClient` 与 `app.on('open-url')` 均 `0` 命中；`second-instance` 仅转发自动化唤醒参数；`assemble.sh` 未写 `CFBundleURLTypes`；唯一 `sage://` 字面量为 `workflow-detail-drawer.tsx:65` 剪贴板静态提示词。 |
| Logto OIDC + PKCE + Scope | `apps/sage-shell/src/main/authority/oidc-config.ts:6-19, 82-127`<br>`packaging-sage/scripts/write-oidc-config.mjs:6-13`<br>`apps/sage-shell/src/main/authority/oidc-adapter.ts:91-121, 131-250`<br>`apps/sage-shell/src/main/authority/oidc-runtime.ts:23-72` | Native OIDC + PKCE `S256` + `127.0.0.1` 单次回环监听已就绪；`write-oidc-config.mjs:6` 打包期强校验 `REQUIRED_RESOURCE_SCOPES = ['desktop.commerce.read', 'desktop.store']`；`oidc-adapter.ts:92` 将 `desktop.store` 列为 `OPTIONAL_RESOURCE_SCOPES`。**缺口**：开发态默认 `scopes`（`oidc-config.ts:102`）未含 `desktop.store`，且 `TokenVault` 尚未暴露 `hasGrantedScope('desktop.store')` 本地前置判据。 |
| `safeStorage` 凭证存储 | `apps/sage-shell/src/main/index.ts:456-461, 1119-1131`<br>`apps/sage-shell/src/main/authority/token-vault.ts:18-92`<br>`apps/sage-shell/src/main/authority/token-vault-persistence.ts:34-41, 135-250`<br>`apps/sage-shell/src/main/authority/sealed-credential-store.ts:28, 145-221` | `TokenVault` 内存持有 `accessToken`/`refreshToken` 并以 `sessionLease(sessionRef, epoch)` CAS 防并发串号，经 `safeStorage` 密封于 `$SAGE_ROOT/authority/session-vault.sealed.v1`（`0600`、`O_NOFOLLOW`）；实例密钥密封于 `authority/instance-secrets.vault.json`，连接器密钥密封于 `connectors/secrets.sealed.v1`。 |
| 远端 Store / 云商务客户端 | `apps/sage-shell/src/main/commerce/cloud-commerce-session-service.ts:69-180`<br>`apps/sage-shell/src/main/commerce/cloud-commerce-runner.ts:5-31`<br>`apps/sage-shell/src/main/commerce/desktop-store-client.ts:274-352`<br>`apps/sage-shell/src/main/commerce/desktop-governance-client.ts:141-208` | `desktop-store-client.ts:306-307` 已自动注入 `Authorization: Bearer <token>` 与唯一 `kind === 'personal'` 的 `X-Billing-Account`（`:339-351`，多个人账户拒以 `store-account-selection-required`）。**缺口**：尚未实现 `GET /api/desktop/store/access-plans/<plan_code>`、`HMAC-SHA256` 冻结快照验签及 `POST /api/desktop/store/access-plans/<plan_code>/receipt`。 |

### 0.2 `Host runtime` 与本地 `$SAGE_ROOT` 资源挂载、门禁与账本层

| 资源 / 基础设施 | 真实文件路径与行号 | 本地 `$SAGE_ROOT` 存储位置与现状差距 |
| --- | --- | --- |
| 数据根与唯一写入者注册表 | `apps/sage-shell/src/profile/paths.ts:52-78, 158-187`<br>`apps/sage-shell/src/persistence/data-files.ts:9-101, 118-210` | 默认根 `~/Library/Application Support/Sage`（拒绝 `~/.dsh`）；所有相对路径与 `writeAtomicJson0600*` 写入模块由 `DATA_FILES` 与 `DATA_FILE_WRITERS` 静态闭锁。 |
| 1. 工作流（Playbook / Store） | `apps/sage-shell/src/main/knowledge/playbook-store.ts:20-63, 99-109, 186-250`<br>`apps/sage-shell/src/product/app/desktop/extensions/store-workflow-catalog.ts` | `$SAGE_ROOT/playbooks/playbooks.json` 与 `playbooks/runs.json`。**差距**：`savedFrom` 仅认 `'delivery' | 'orchestration'`，缺 `store_access_plan` 幂等登记与 Store 托管工作流配对入口。 |
| 2. 专家（53 位岗位专家 + 自建） | `apps/sage-shell/src/product/expert-registry.generated.ts:23-26`<br>`apps/sage-shell/src/host/lazy-expert-presets.ts:159-220`<br>`apps/sage-shell/src/main/extensions/expert-directory-store.ts:25-65, 74, 108-200` | 内置 53 席（3 `managers` + 50 `agents`）只读生成并由 Host `installLazyExpertPresets` 懒挂载；自建落盘 `experts/custom-experts.json`（`USR-*`）与 `experts/teams.json`。**差距**：缺外部 `AccessPlan` 组件到内置 53 席校验/知识绑定及定制专家幂等复用的协调器。 |
| 3. 知识中心（六层归属） | `apps/sage-shell/src/domain/evo-contracts.ts:51-74`<br>`apps/sage-shell/src/main/knowledge/knowledge-store.ts:36-162`<br>`apps/sage-shell/src/main/knowledge/sagepack-bundle.ts:19-62, 160-196`<br>`apps/sage-shell/src/main/knowledge/expert-kb-bindings.ts` | `knowledge/bases/index.json`、`knowledge/expert-bindings.json` 与 `data/recall/recall-index-v1.sqlite3`。**差距**：`KnowledgeOwnershipScope` 六层枚举已定义（`personal | org | business_domain | business_scenario | company | sage_pack`），但 `knowledge-store.ts:152-160` 仅在 `kind === 'mcp'` 上挂载 `ownershipScope`，缺 `local`/`sage_pack` 知识组件的统一六层归口装配。 |
| 4. 扩展（市场/包/连接器/技能） | `apps/sage-shell/src/main/market/market-controller.ts:63-160`<br>`apps/sage-shell/src/main/extensions/plugin-install.ts:60-220`<br>`apps/sage-shell/src/main/extensions/mcp.ts:73-220`<br>`apps/sage-shell/src/main/extensions/connector-registry.ts:49-139`<br>`apps/sage-shell/src/main/extensions/skill-install.ts:19-122`<br>`apps/sage-shell/src/main/extensions/operation-receipt-store.ts:14-71` | 市场源：`extensions/market-sources.json`；扩展包：`plugin-installs.json` + `cordis.local.patch.yml` + 新世代物化（需重启）；连接器：`cordis.local.patch.yml`（`mcp-client-*`）+ `connectors/registry.json` + `applyLocalPatchRemint`（需重启/授权）；技能：`harness/skills/<id>/SKILL.md`（热载）+ `extensions/skills.json`；回执：`extensions/operation-receipts.json`。**差距**：缺跨子类型整单复用比对、分项失败保留及 `unknown_timeout -> unknown` 远端回执上报队列。 |
| 5. 自动化（Automation） | `apps/sage-shell/src/main/domain/automation-store.ts:33-74, 100-200`<br>`apps/sage-shell/src/main/domain/automation-scheduler.ts` | `automation/definitions.v1` 与 `automation/runs.v1`（设备密钥密封 `0600`）。**差距**：缺「整单 `partial_blocked` 或未过 7 维门禁时强制锁定 `enabled: false` 并拦截 `run-now`/调度触发」的门禁钩子。 |
| 权限与预算门禁 | `apps/sage-shell/src/main/authority/organization-policy.ts:17-58`<br>`apps/sage-shell/src/security/capability-registry.ts:11-16, 79-90`<br>`apps/sage-shell/src/main/observability/token-limit-store.ts:22-86` | `organization-policy.json` 管本机操作授权；`token-limits.json` 管本地 Token 限额（与云 Credits 物理隔离）。**差距**：`capability-registry.ts` 仅有一维 `state`，尚未落地 `WP-D08-10` 的 7 维独立布尔门禁校验器。 |
| SQLite 业务事件账本 | `apps/sage-shell/src/persistence/business-matter-event-store.ts:53-58, 223-234`<br>`apps/sage-shell/src/persistence/ledger-sqlite-store.ts:18-22, 110-136, 199-250` | `data/business-matter/business-matter-v1.sqlite3`（事项事件溯源，SQL 表结构冻结）与 `data/ledger/ledger-v1.sqlite3`（`openLedgerSqliteStore.recordAuditCheckpoint`，四检查点 `INITIATED | APPROVED | ASYNC_HANDOFF | TERMINAL`、`<=16 KiB`、自动洗密）。`AccessPlan` 审计应写入 `ledger-v1.sqlite3`。 |

### 0.3 `React renderer` 受控交互层、桥接白名单与门禁契约

| 核实维度 | 真实文件路径与行号 | 现状核实结论 |
| --- | --- | --- |
| 左侧栏一级结构 | `apps/sage-shell/src/product/app/desktop/desktop-sidebar-shell.tsx:32-42`<br>`apps/sage-shell/src/product/app/desktop/ui/sidebar-nav-groups.tsx:7-34`<br>`scripts/gates/stitch-surface-alignment.mjs:91-112` | 固定为未分组 `搜索`、`工作`（`工作流 → 进行中 → 收件 → 成果`）、`资源`（`专家 → 知识中心 → 扩展 → 自动化`），由 `2026-12-12-stitch-27-surface-contract.json` 与 `stitch-surface-alignment` 门禁静态锁死。 |
| 「扩展 → 市场」与设置配对入口 | `apps/sage-shell/src/product/app/desktop/extensions/extensions-page.tsx:52, 161-176, 350-388`<br>`apps/sage-shell/src/product/app/desktop/extensions/extensions-market.tsx:32, 227-408`<br>`apps/sage-shell/src/product/app/desktop/extensions/unified-market-board.tsx:26-50, 113-144`<br>`apps/sage-shell/src/product/app/desktop/settings/settings-sandbox-companions-pane.tsx:51-68, 150-198` | 「扩展」含四签 `['市场', '扩展包', '连接器', '技能']`；本地技能经 `skill-source-pick` 单次 token 导入；`Settings › 安全` 仅承载 6 位手机审批 OTP 配对码；`unified-market-board.tsx:117-132` 单品安装在同一函数内连发 `preview -> confirm`，无跨资源整单确认单。 |
| 受控桥接白名单 | `apps/sage-shell/src/main/shell/window.ts:24-31`<br>`apps/sage-shell/src/main/shell/caller-gate.ts:13, 106-194`<br>`apps/sage-shell/src/appservice/route-skeleton.ts:41-200`<br>`apps/sage-shell/src/appservice/cloud-commerce-contracts.ts:12-42`<br>`scripts/gates/sage-route-authority.mjs:25-33` | 零 `preload` / 零 `ipcRenderer`；渲染层仅通过 `fetch('/.sage/*')` 通信，由 `caller-gate` 注入单次 `x-sage-caller-proof` nonce + `FramePolicy` 校验；路由表固定 `EXPECTED_ROUTES = 106`，云商务统一收敛于 `/.sage/cloud-commerce`。 |
| 门禁测试契约 | `package.json:16-21`<br>`apps/sage-shell/package.json:17-20`<br>`scripts/gate.mjs:8-17, 134-194` | `pnpm run gate` 跑 `quick`（77 项，含 `sage-shell-quality` 的 `typecheck → build → test`）；`pnpm run gate:strict` 跑 `--mode full --require-no-skip`（含 60s `sage-idle-render` `rAF <= 2` 与 `sage-release-worktree-clean` 干净工作树断言，要求 `0 skip`）。 |

---

## §1 `sage://` 入参防火墙与 `Electron main` 独占拉取 / 验签协议

### 1.1 OS 协议注册与唤醒收敛

1. **打包态 Info.plist 声明**：在 `packaging-sage/assemble.sh` 构建 `Sage.app/Contents/Info.plist` 阶段写入 `CFBundleURLTypes`（`CFBundleURLName = com.lute.sage.deeplink`，`CFBundleTypeRole = Viewer`，`CFBundleURLSchemes = ['sage']`）。开发态未打包进程不调用无参 `app.setAsDefaultProtocolClient('sage')`，防止污染宿主 macOS LaunchServices 指向裸 `Electron.app`。
2. **三入口单一收敛器**（`apps/sage-shell/src/main/shell/store-deeplink-intake.ts`）：
   - macOS 热启动 / 冷启动事件：`app.on('open-url', (event, rawUrl) => { event.preventDefault(); intake.accept(rawUrl) })`（在 `bootstrap()` 早期注册队列，主窗 `did-finish-load` 后排空，队列容量上限 `4` 条，超出丢弃最旧项）。
   - 单实例锁转发：`app.on('second-instance', (_event, argv) => ...)` 提取以 `sage://` 开头的参数送入同一 `intake.accept`。
   - 冷启动命令行：`process.argv` 中 `sage://` 参数经同一解析器校验后入队。

### 1.2 URL 强校验、零凭据夹带与防重放规则

`parseStoreAccessPlanDeepLink(rawUrl: string)` 执行严格白名单解析，任一步不满足即返回 `{ ok: false, code: 'deeplink-parameter-rejected' }`：

1. 字符串字节长度 `<= 256`，不含控制字符（`[\u0000-\u001f\u007f]`）或空白符。
2. `new URL(rawUrl)` 解析后必须同时满足：
   - `url.protocol === 'sage:'`
   - `url.hostname === 'store'`
   - `url.pathname === '/access-plan'`
   - `url.username === '' && url.password === '' && url.port === '' && url.hash === ''`
3. 查询参数必须**有且仅有一个键 `code`**（`[...url.searchParams.keys()]` 长度严格为 `1` 且 `url.searchParams.getAll('code').length === 1`）；出现 `token`、`access_token`、`jwt`、`secret`、`key`、`sig`、`signature`、`account`、`redirect`、`callback`、`url` 等任何附加参数立即拒绝。
4. `code` 必须匹配与上游 `Sage-2.0` `_PLAN_CODE_RE` 逐字符一致的封闭正则：
   ```typescript
   export const ACCESS_PLAN_CODE_RE = /^AP-\d{8}-[A-Z0-9]{4,8}$/u
   ```
5. **防抖与重放节流**：主进程维护 `(planCode, lastIntakeAtMs)` 内存窗口（同一 `planCode` `1500ms` 内重复 OS 唤醒合并为单次聚焦；已消费确认并落账 `ready` 的 `(planCode, snapshotDigest)` 再次唤起时仅打开只读已装配回执摘要，不重复铸造可变确认令牌）。

### 1.3 主进程独占拉取、零硬编码密钥完整性核验与 TOCTOU `frozenPlanDigest` 锁

1. **前置身份与 Scope 核验**：
   - 会话必须在 `TokenVault` 中处于 `signed-in`（排除 `urn:sage:local-byok` 离线主权会话与 `trial` 会话），且 `identitySessions.ensureFresh()` 返回 `'fresh'`。
   - 开发态 `oidc-config.ts` 默认 `scopes` 与打包态 `write-oidc-config.mjs` 对齐包含 `'desktop.commerce.read desktop.store'`。
   - 通过既有个人计费账户解析器确定 `X-Billing-Account`（唯一个人账户或用户显式选定的个人账户；多个人账户未选定时返回 `store-account-selection-required`）。
2. **HTTPS 受控 Origin 拉取约束**：
   - 强制通过 `validateMarketHttpsUrl` 校验服务端 HTTPS 受控 Origin。
   - 请求 `GET ${baseUrl}/api/desktop/store/access-plans/${planCode}`，固定 `redirect: 'manual'`、`credentials: 'omit'`、超时 `10_000ms`、响应体上限 `256 KiB`（复用 `readBoundedCloudBody`）。
   - 请求头仅含 `Accept: application/json`、`Authorization: Bearer <accessToken>`、`X-Billing-Account: <accountId>`。
   - 对齐 `Sage-2.0` `_desktop_pull_plan` 真实回包字段：`plan_id`、`plan_code`、`account_id`、`plan_state`、`receipt_overall_state`、`envelope`（`format: 'sage.store.access_plan_envelope.v1'`、`payload`、`payload_sha256`、`signing_key_id`、`signature_alg: 'hmac-sha256'`、`signature`）与 `verification_hint`（`expected_account_id`、`expected_payload_sha256`、`max_permission_tier: 'read_only'`）。
3. **零客户端硬编码 HMAC 密钥与 `frozenPlanDigest` 防篡改校验**（`apps/sage-shell/src/main/commerce/desktop-store-access-plan.ts`）：
   - 上游 `Sage-2.0` 使用服务端内部密钥计算 `envelope.signature`，桌面客户端**零硬编码对称 HMAC 密钥**。
   - 主进程对 `envelope.payload` 调用全仓唯一 `canonicalJson(envelope.payload)`（`apps/sage-shell/src/base/canonical-json.ts`）计算本地 SHA-256 `frozenPlanDigest`：
     1. 强校验 `frozenPlanDigest === envelope.payload_sha256` 且与 `verification_hint.expected_payload_sha256` 一致；
     2. 强校验 `envelope.payload.plan_code === requestedPlanCode`、`envelope.payload.account_id === resolvedAccountId`、`envelope.payload.max_permission_tier === 'read_only'` 且 `Date.parse(envelope.payload.expires_at) > nowMs()`；
     3. 在用户显式点击确认触发装配前，执行 TOCTOU 比对（核对 `planCode + expectedFrozenPlanDigest === currentFrozenPlanDigest`）；若不一致，立即阻断挂载且零文件写入，返回具名错误码 `PLAN_SNAPSHOT_MISMATCH`。

---

## §2 `Electron main ↔ Host ↔ React renderer` 受控桥接与类型契约

### 2.1 三进程通信拓扑（零 `preload` / 零路由分母扩张）

1. **`Electron main → React renderer`（深链唤醒通知）**：
   - 沿用 `apps/sage-shell/src/main/session/session-ux-wiring.ts:39-56`（`dispatchAttentionDeepLink`）同构模式：主进程恢复并聚焦主窗口后，通过 `win.webContents.executeJavaScript` 派发只含已校验 `planCode` 的 DOM 事件：
     `window.dispatchEvent(new CustomEvent('sage:store-access-plan-deeplink', { detail: { planCode: 'AP-...' } }))`；同时将最新待检视 `planCode` 保留于主进程内存槽，支持冷启动首屏挂载后通过 `GET /.sage/cloud-commerce?resource=store-access-plan-pending` 一次性拉取排空（避免窗口未挂载监听器时漏事件，且零后台轮询，保障 `sage-idle-render` 空闲 60s `rAF <= 2`）。
2. **`React renderer ↔ Electron main`（预检、显式确认与回执管理）**：
   - 100% 复用 `dsh-app://app/.sage/cloud-commerce`（`caller-gate.ts` 单次 `x-sage-caller-proof` + `FramePolicy` + `cloud-commerce-runner.ts` 四重准入），不新增 `preload`、`ipcRenderer` 或新顶层 `/.sage/*` 路径（`EXPECTED_ROUTES = 106` 保持恒定）。
3. **`Electron main ↔ Host runtime`（资源落地与运行态核验）**：
   - 沿用 `apps/sage-shell/src/protocol.ts`（`SHELL_HOST_PROTOCOL_VERSION = 5`）受控 `host.bridgeCall`（如 `mcp/tools`、`settings/describe`）与主进程代际管线（`applyLocalPatchRemint`、`materializeProfile`、`installSkillFiles`）。`Host` 子进程永不接触 Logto OIDC token、`X-Billing-Account` 或 Store HMAC 密钥。

### 2.2 跨层共享 DTO 契约（`apps/sage-shell/src/domain/access-plan-contracts.ts`）

遵守 `scripts/gates/sage-architecture-rules.mjs:43-69` 的 `LAYER_RULES`（`domain` 仅依赖 `base`，可被 `security`、`appservice`、`product`、`renderer`、`main` 共同导入）：

```typescript
// apps/sage-shell/src/domain/access-plan-contracts.ts
import type { ConnectorSystemCategory, ExternalSourceRange, KnowledgeOwnershipScope } from './evo-contracts.js'

export type AccessPlanResourceCategory =
  | 'workflow'
  | 'expert'
  | 'knowledge'
  | 'extension'
  | 'automation'

export type AccessPlanExtensionSubkind = 'plugin' | 'connector' | 'skill'

export type AccessReceiptItemState = 'succeeded' | 'failed' | 'pending' | 'unknown'

export type AccessPlanOverallStatus = 'ready' | 'partial_blocked' | 'failed'

/** WP-D08-10: 7 orthogonal boolean facts — NEVER collapsed into a single boolean. */
export interface SevenDimCapabilityFacts {
  readonly provenanceAndLicenseVerified: boolean
  readonly officialSourcePinnedAndSigned: boolean
  readonly contractAndBoundaryVerified: boolean
  readonly independentAcceptanceSigned: boolean
  readonly actorAndAccountAuthorized: boolean
  readonly runtimeDependenciesReady: boolean
  readonly versionAndValidityActive: boolean
}

export type SevenDimFactKey = keyof SevenDimCapabilityFacts

export interface AccessPlanComponentDiffItem {
  readonly componentId: string
  readonly category: AccessPlanResourceCategory
  readonly extensionSubkind?: AccessPlanExtensionSubkind
  readonly targetRef: string
  readonly displayName: string
  readonly version: string
  readonly artifactSha256: string
  /** Whether this component is mandatory under `all` dependency gating. */
  readonly required: boolean
  /** `'reused'` when local inventory already satisfies exact ref + compatible version/digest; `'added'` otherwise. */
  readonly disposition: 'reused' | 'added' | 'upgrade_required'
  readonly existingLocalVersion?: string | null
  /** Category-specific sanitized specification (zero secrets, zero raw machine paths). */
  readonly spec: AccessPlanComponentSpec
  readonly sevenDimFacts: SevenDimCapabilityFacts
  readonly unmetDimensions: readonly SevenDimFactKey[]
}

export type AccessPlanComponentSpec =
  | {
      readonly kind: 'workflow'
      readonly mode: 'local_playbook' | 'store_remote_workflow'
      readonly workflowSlug: string
      readonly steps?: readonly { readonly ordinal: number; readonly instruction: string; readonly expertRef: string | null }[]
    }
  | {
      readonly kind: 'expert'
      readonly seatMode: 'builtin_53_seat' | 'custom_expert'
      readonly expertRef: string
      readonly role: string
      readonly dutySummary: string
      readonly boundSkillIds: readonly string[]
      readonly boundKnowledgeBaseRefs: readonly string[]
    }
  | {
      readonly kind: 'knowledge'
      readonly kbKind: 'local' | 'mcp' | 'sagepack'
      readonly ownershipScope: KnowledgeOwnershipScope
      readonly sourceRange?: ExternalSourceRange
      readonly bundlePayloadBase64?: string
      readonly pinnedPublicKeyPem?: string
    }
  | {
      readonly kind: 'extension'
      readonly subkind: AccessPlanExtensionSubkind
      readonly packageNameOrId: string
      readonly installSpec: string
      readonly mountId?: string
      readonly peerRange?: string | null
      readonly connectorCategory?: ConnectorSystemCategory
      readonly transport?: 'stdio' | 'streamable-http'
      readonly endpointUrl?: string
      readonly permissionTier?: 'read_only' | 'draft_write'
      readonly skillFiles?: readonly { readonly path: string; readonly content: string }[]
    }
  | {
      readonly kind: 'automation'
      readonly name: string
      readonly contentKind: 'playbook_ref' | 'workflow_ref'
      readonly targetWorkflowOrPlaybookRef: string
      readonly scheduleSummary: string
      readonly requestedEnabled: boolean
    }

export interface AccessPlanPermissionDelta {
  readonly componentId: string
  readonly subjectLabel: string
  readonly effectClass: 'local-read' | 'local-write' | 'external-read' | 'external-write' | 'privileged'
  readonly changeKind: 'unchanged' | 'new_grant_required' | 'external_scope_expanded' | 'oauth_or_secret_required'
  readonly scopeDescription: string
}

export interface AccessPlanCreditReservationDiff {
  /** Read-only strings/integers issued by Sage-2.0; desktop NEVER fabricates or recalculates prices (ADR-0679 D1). */
  readonly currency: 'CREDITS'
  readonly accountDisplayName: string
  readonly currentAvailableCredits: string
  readonly currentReservedCredits: string
  readonly planAdditionalReservedCredits: string
  readonly postConfirmAvailableCredits: string
  readonly reservationHoldId: string | null
  readonly affordable: boolean
}

/** Renderer-safe preview DTO: zero tokens, zero HMAC keys, zero raw account UUID or OIDC subject. */
export interface AccessPlanPreviewDTO {
  readonly planCode: string
  readonly title: string
  readonly summary: string
  readonly issuedAt: string
  readonly expiresAt: string
  readonly snapshotDigest: string
  readonly dependencyMode: 'all' | 'optional_subset'
  readonly offlineReadonly: boolean
  readonly offlineReasonCode?: string
  /** Present ONLY when online-verified, signed-in, policy-authorized, and within validity window. */
  readonly confirmToken: string | null
  readonly reusedComponents: readonly AccessPlanComponentDiffItem[]
  readonly addedComponents: readonly AccessPlanComponentDiffItem[]
  readonly permissionDeltas: readonly AccessPlanPermissionDelta[]
  readonly creditReservationDiff: AccessPlanCreditReservationDiff | null
  readonly preflightSevenDimPassed: boolean
  readonly preflightBlockingReasons: readonly string[]
}

export interface AccessReceiptComponentResult {
  readonly componentId: string
  readonly category: AccessPlanResourceCategory
  readonly targetRef: string
  readonly required: boolean
  readonly state: AccessReceiptItemState
  readonly reasonCode?: string
  readonly retainedObjectSummary?: string
  readonly restartRequired?: boolean
  readonly unmetDimensions: readonly SevenDimFactKey[]
}

export interface AccessPlanMountReceiptDTO {
  readonly planCode: string
  readonly snapshotDigest: string
  readonly idempotencyKey: string
  readonly overallStatus: AccessPlanOverallStatus
  readonly dispatchLocked: boolean
  readonly items: readonly AccessReceiptComponentResult[]
  readonly upstreamSyncState: 'synced' | 'queued_retry' | 'manual_flush_pending'
  readonly evaluatedAt: string
}
```

### 2.3 `/.sage/cloud-commerce` 封闭请求与动作扩展（`apps/sage-shell/src/appservice/cloud-commerce-contracts.ts`）

在不增加路由路径的前提下，扩展 `CloudCommerceRequest` 与 `CloudCommerceAction` 封闭语法：

- **GET 查询扩展**：
  1. `GET /.sage/cloud-commerce?resource=store-access-plan-pending` → 读取并消费主进程暂存的 OS `sage://` 待打开 `PendingAccessPlanTrigger | null`（`StoreAccessPlanPendingRead`）。
  2. `GET /.sage/cloud-commerce?resource=store-access-plan-preview&code=AP-YYYYMMDD-XXXX` → 主进程拉取远端签名快照、校验完整性并计算 `frozenPlanDigest`、与本机 `$SAGE_ROOT` 实物清单做五类资源复用/新增比对及 7 维门禁预检，返回 `StoreAccessPlanPreviewRead | { state: 'refused', code: string }`（确认前零磁盘写入）。
  3. `GET /.sage/cloud-commerce?resource=store-access-plan-receipts` → 读取本机持久化待发/已同步回执队列状态（`StoreAccessPlanReceiptsRead`）。
- **POST 动作扩展**（精确字段数校验，多余键一律 `400` 拒绝）：
  1. `{ action: 'store-access-plan-confirm', code: string, frozenPlanDigest: string, retainSafeComponents: boolean }` → 强核验 `code + frozenPlanDigest`（TOCTOU 防篡改，不一致返 `PLAN_SNAPSHOT_MISMATCH`），执行 5 类资源归口幂等装配、7 维门禁实核、写入脱敏 `ledger-v1.sqlite3` 审计事件并落盘 `0600` 回执队列后立即触发一次 `POST /api/desktop/store/access-plans/<code>/receipt`，返回 `StoreAccessPlanConfirmRead`。
  2. `{ action: 'store-access-plan-receipt-flush', code?: string }` → 手动或断网恢复后立即重传待同步 `AccessReceipt` 队列，返回 `StoreAccessPlanReceiptsRead`。

---

## §3 「扩展 → 市场」原位导入入口与显式确认 UI 规格

### 3.1 零篡改嵌入位置与视觉契约

1. **导航与壳层零改动**：
   - `desktop-sidebar-shell.tsx:32-42` 的 `navigation` 数组、`desktop-home-content.tsx` 的 `Page` 联合类型及 `2026-12-12-stitch-27-surface-contract.json` **零字节修改**。
   - 保持固定左侧栏一级结构：`工作`（`工作流 → 进行中 → 收件 → 成果`）与 `资源`（`专家 → 知识中心 → 扩展 → 自动化`）。
2. **「扩展 → 市场」原位入口**：
   - 嵌入位置：`apps/sage-shell/src/product/app/desktop/extensions/extensions-market.tsx` 的 `.market-topbar-actions` 操作栏内（紧邻「已安装」按钮左侧），新增按钮 `<button type="button" className="market-back" aria-label="导入 Store 接入计划">导入 Store 接入计划</button>`。
   - 当主进程收到合法 `sage://store/access-plan?code=<plan_code>` 唤醒时，桌面端自动切换活动视图至 `扩展` → `市场` 页签，并打开受控侧边抽屉组件 `AccessPlanPairingDrawer`（`apps/sage-shell/src/product/app/desktop/extensions/access-plan-pairing-drawer.tsx`，100% 复用 `.plugin-drawer` 骨架、语义色 `var(--sage-*)` 与 `var(--sage-fs-*)`，零 CSS 渐变，版本号/数量/配额全面启用 `tabular-nums`）。

### 3.2 交互状态机、防静默装配与离线只读降级

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> CodeInput : 点击「引用码导入」
  Idle --> LoadingPreview : OS 唤起 sage://store/access-plan?code=...
  CodeInput --> LoadingPreview : 提交合法 AP-YYYYMMDD-XXXX
  LoadingPreview --> PreviewConfirmReady : 在线验签通过 + 签发单次 confirmToken
  LoadingPreview --> OfflineReadonlyPreview : 离线/未登录但命中本机已验签快照缓存
  LoadingPreview --> RefusedState : 验签失败 / 过期 / 缺 desktop.store / 离线无缓存
  PreviewConfirmReady --> Mounting : 有权用户显式点击「确认装配」
  Mounting --> SettledReady : 全部必选 succeeded 且 7/7 维门禁全过
  Mounting --> SettledPartialBlocked : 保留安全已装项 + 必选未满或 7 维缺项（锁死运行）
  Mounting --> SettledFailed : 全部组件失败或主权校验拒绝
  SettledPartialBlocked --> Mounting : 单项修复/重启对账后点击「重试未就绪项」
```

1. **严禁静默自动装配硬约束**：
   - `LoadingPreview` 阶段只发 `GET` 预检，**绝不在 `useEffect` 或深链回调中自动触发 `store-access-plan-confirm`**。
   - 确认抽屉分四块卡片清晰呈现：
     - **A. 复用 vs 新增组件对比区**：分列「直接复用本机已有组件（`N` 项，标注本机版本，零重复下载）」与「本次新增/升级组件（`M` 项，按工作流/专家/知识中心/扩展/自动化分组）」；
     - **B. 权限与外部范围变化区**：逐条列出 `new_grant_required`、`external_scope_expanded`、`oauth_or_secret_required`；
     - **C. 预留额度差异区**：展示当前个人计费账户名、可用 Credits、本次预留冻结 Credits 及确认后剩余可用 Credits（余额不足 `affordable === false` 时禁用确认按钮并给官网充值受控跳转提示）；
     - **D. 7 维门禁预检摘要区**：展示预检可即时判定的维度（来源许可、官方源签名、契约边界、独立签认、主体授权、效期窗口）及待装配后实核的运行依赖维度。
2. **离线只读引用码手动导入降级**：
   - 用户在断网、云端不可达或未登录态手动输入 `AP-YYYYMMDD-XXXX` 时：
     - 若 `$SAGE_ROOT/commerce/access-plan-cache.v1.json` 存有此前在线拉取且 `HMAC-SHA256` 验签通过的冻结快照（未跨其他已绑定主体），或用户在离线输入框粘贴附带离线只读签名包的引用文本且本地验签密钥核验通过，则进入 `OfflineReadonlyPreview`：完整展示冻结组件清单与权限要求，顶部悬挂琥珀色横幅「离线只读预览 · 当前未连接云端账户，无法核实实时额度与执行挂载」，**「确认装配」按钮强制 `disabled`（`confirmToken === null`）**。
     - 若本地既无已验签快照缓存也无法联网验签，则渲染 `StatePanel` 诚实拒绝态（经 `explainRefusal()` 映射中文说明，机器拒绝码仅写入 `data-reason`，遵守 `ADR-0491` D3 与 `gate-ui-terminology`），绝不伪造空差异单或 `0` 额度。

---

## §4 五类目标资源归口装配器映射与失败安全保留规格

主进程 `apps/sage-shell/src/main/commerce/access-plan-assembler.ts` 在消费有效 `confirmToken` 并通过 `organization-policy.json` 本机授权（`operation: 'extensions.install'` / 本地系统写准入）后，严格按以下拓扑顺序逐项执行：

| 顺序 | 目标资源分类 | 现有归口装配模块（精确接缝） | 本地 `$SAGE_ROOT` 落盘路径 | 已有组件复用判据（幂等跳过） | 新增挂载动作与四态判定规则 | 分项失败 / 待重启时的安全保留策略 |
| :-: | --- | --- | --- | --- | --- | --- |
| 1a | **扩展 · 技能** (`extension/skill`) | `main/extensions/skill-install.ts` (`installSkillFiles`) + `extensions.ts` (`writeExtensionsCategoryLayer`) | `harness/skills/<id>/SKILL.md` + `extensions/skills.json` | `skillBodyExists(harnessHome, id)` 为真且文件集 `sha256` 与快照 `artifactSha256` 一致 | 经 `skill-ast-scanner.ts` 静态安全扫描后 `tmp+rename` 原子写入；Host `skill-filesystem` watcher 热载即标 `succeeded`。 | 已装妥的其他技能保留不动；扫描不通过或 I/O 失败标 `failed`。 |
| 1b | **扩展 · 连接器** (`extension/connector`) | `main/extensions/mcp.ts` + `connector-registry.ts` + `mcp-metadata-store.ts` | `cordis.local.patch.yml` (`mcp-client-<name>`) + `connectors/registry.json` + `extensions/mcp-metadata.json` | 同 `connectorType` + `endpointUrl` 已在 `mcpRead` 中处于 `mounted` 且 `authState === 'authorized'` | 写入无明文密钥的连接声明并触发 `applyLocalPatchRemint`；若需用户补填密钥/OAuth 或待 Host 重启挂载工具，如实标 `pending`（绝不伪报 `succeeded`）。 | 连接声明安全保留为待授权/待重启态，不携带任何未验证默认密钥，不触发自动外连。 |
| 1c | **扩展 · 扩展包** (`extension/plugin`) | `main/extensions/plugin-install.ts` + `profile/packaged-plugin-generation.ts` | `plugin-installs.json` + `cordis.local.patch.yml` + `harness/profiles/.sage-generations/<gen>` | `readInstalledPluginVersion(paths, name)` 命中快照版本且在活跃世代 `runtimeInventory` 已激活 | 走单事务世代物化管线并校验 `dshPeerOk`；新世代指针切换成功但当前运行 Host 尚未重启时，标 `pending`（`restartRequired: true`）；超时未决标 `unknown`。 | 若物化失败，`plugin-install.ts:18` 自带单包挂载行清理，不影响同单已落盘的技能与已有活跃世代。 |
| 2 | **知识中心** (`knowledge`) | `main/knowledge/knowledge-store.ts` + `sagepack-bundle.ts` (`importSagepack`) | `knowledge/bases/index.json` + `knowledge/bases/<baseId>/` | 同源 `baseId`（或快照 `artifactSha256`）已存在且 `ownershipScope` 与 `sourceRange` 校验状态有效 | `sagepack` 先跑 Ed25519 + 逐文件 `sha256` 验签与敏感词剥离校验；写入知识库索引并显式持久化六层 `KnowledgeOwnershipScope`（单选，权限不向上冒泡）；若绑定 `mcp` 连接器处于 `pending`，知识库保存但 `validationState: 'pending'`，分项标 `pending`。 | 已验签落盘的只读本地知识库与 `.sagepack` 资料保留；未通过范围核验的外部 MCP 库保持 `validationState: 'pending'`，Composer `strictFailClosed` 阻止越权召回。 |
| 3 | **专家** (`expert`) | `product/expert-registry.generated.ts` + `host/lazy-expert-presets.ts` + `main/extensions/expert-directory-store.ts` + `knowledge/expert-kb-bindings.ts` | `experts/custom-experts.json` (`USR-*`) + `knowledge/expert-bindings.json` | 内置 53 席：`EXPERT_REGISTRY` 存在该席位且 `runtimeEffective` 观测正常；定制专家：同 `(planCode, componentId)` 幂等映射记录已存在 | 内置 53 席**绝不改写生成表**，仅校验席位就绪并写入 `expert-kb-bindings.json`；定制专家在 `custom-experts.json` 幂等创建/更新 `USR-*` 目录项（仅目录数据，不自动授予运行时特权 grant）；若其绑定的必选技能/知识库为 `pending`/`failed`，专家分项标 `pending` 或 `failed`。 | 目录记录与知识绑定保留；未就绪专家在 `expertRuntimeState` 中如实呈现依赖未齐，不可直接发起受控执行。 |
| 4 | **工作流** (`workflow`) | `main/knowledge/playbook-store.ts` (`createPlaybookStore`) | `playbooks/playbooks.json` | 同 `(planCode, workflowSlug)` 的 Playbook 已存在且步骤摘要一致 | 扩展 `PlaybookRecord.savedFrom` 允许 `'store_access_plan'`（向后兼容既有 `'delivery' | 'orchestration'`），原子写入有序步骤与专家引用；若引用专家/连接器未就绪，模板保留但标记前置依赖未齐。 | Playbook 引用型对象无后台自启动副作用（`ADR-0441` D4），安全保留以便用户排障后直接复用。 |
| 5 | **自动化** (`automation`) | `main/domain/automation-store.ts` (`createAutomationStore`) | `automation/definitions.v1`（设备密钥密封 `0600`） | 同 `(planCode, componentId)` 的 `AutomationDefinition` 已存在 | **安全落盘铁律**：装配阶段一律先以 `enabled: false, nextRunAt: null` 写入定义；仅当整单所有前置必选组件全部 `succeeded`、7 维门禁 `7/7` 全过、且用户在确认单显式勾选 `enableAutomationsWhenReady === true` 时，才在收尾步切换为 `enabled: true` 并计算 `nextRunAt`。 | 凡整单为 `partial_blocked` 或 `failed`，自动化定义保留草稿配置但硬锁 `enabled: false, nextRunAt: null`，定时调度器与 LaunchAgent 零唤醒。 |

---

## §5 7 维独立事实门禁本地实核逻辑与 `partial_blocked` 封锁

### 5.1 七维独立布尔事实核验矩阵（扩展 `apps/sage-shell/src/security/capability-registry.ts`）

严格对齐 [WP-D08-10](../evidence/dev-00/WP-D08-10.md) 与宿主装配实测契约，在 `capability-registry.ts` 中确定性计算 `[mounted, observed, enabled, approved, compatible, authorized, available]` 七个正交布尔维（**严禁将任何维度由其他维度推导或折叠为单一布尔字段**）：

| # | 维度字段（`CapabilitySevenDimKey`） | 本地实核数据源与判定充要条件 | 任一不满足时的具名拒因码 |
| :-: | --- | --- | --- |
| 1 | `mounted` | 目标资源已在 `$SAGE_ROOT` 完成归口落盘或确认命中已有可复用资产（如 `skillBodyExists === true`、知识库/专家/Playbook/自动化记录已存在）。 | `gate7d-not-mounted` |
| 2 | `observed` | 运行时或注册表已实测观测到有效载荷（技能无 AST 违例；插件已在活跃世代 `runtimeInventory` 被观测而非待重启 `pending`；连接器已连通观测；签名 `.sagepack` 通过 `importSagepack` 验签）。 | `gate7d-not-observed` |
| 3 | `enabled` | 组件在本地配置层处于启用态且未被 `capability-registry` 标记为 `disabled` / `revoked`（待重启插件或锁定自动化如实为 `false`）。 | `gate7d-not-enabled` |
| 4 | `approved` | 上游冻结计划已通过摘要完整性核验且当前用户已在确认流程显式批准（含无 TOCTOU 漂移）。 | `gate7d-not-approved` |
| 5 | `compatible` | `capability_standard_version`、`engine_interface_version`、SemVer（`base/semver.ts`）及插件 `dshPeerOk` 与当前宿主兼容。 | `gate7d-incompatible` |
| 6 | `authorized` | 当前会话具备 `desktop.store` 授权、`account_id === X-Billing-Account`、`max_permission_tier === 'read_only'` 且连接器鉴权 `authState === 'authorized'`。 | `gate7d-unauthorized` |
| 7 | `available` | 计划处于有效期内（`now < expires_at`）且该组件的下游依赖（绑定连接器/技能/知识库）全部就绪可用。 | `gate7d-unavailable` |

### 5.2 整单聚合状态裁决公式与运行派发封锁

设组件结果集为 $R$，必选集合为 $R_{\text{req}} = \{ r \in R \mid r.\text{required} = \text{true} \}$（`dependency_tier === 'all'` 时必选）：

1. **`succeeded`**：$R$ 非空，$\forall r \in R_{\text{req}},\ r.\text{state} = \text{'succeeded'}$ 且 7 维布尔值 `[mounted, observed, enabled, approved, compatible, authorized, available]` 全为 `true`，且无其他分项未达 `succeeded`。
2. **`failed`**：$R$ 非空且 $\forall r \in R,\ r.\text{state} = \text{'failed'}$（且无保留安全组件）。
3. **`partial_blocked`**：**硬锁规则**——只要存在任一必选（`all`）组件未达 `succeeded` 或 7 维未全绿，即使按 `retain_safe_components: true` 保留了已就绪安全组件，整单聚合状态也强制锁定为 `partial_blocked`。

**运行派发封锁（Dispatch Gate）**：
- 当整单为 `partial_blocked` 时，`AccessPlanCoordinator` 将关联自动化定义强制写入 `enabled: false, nextRunAt: null`，并在 `automation-store.ts` 的 `enable` 与 `run-now` 入口硬拦截，同步拒绝为 `access-plan-partial-blocked`。

---

## §6 `AccessReceipt` 四态幂等回传队列与 SQLite 审计账本

### 6.1 `POST /api/desktop/store/access-plans/<plan_code>/receipt` 报文契约（对齐 `Sage-2.0` `store_v2_access.py:647-773`）

上游 `parse_json_object` 对请求体执行封闭白名单校验（多余字段直接 `422`），桌面端严格只发送以下合法字段：

```json
{
  "idempotency_key": "aprcpt_...",
  "host_instance_id": "sage-desktop-...",
  "host_version": "0.2.11",
  "plan_sha256": "64-hex-payload-sha256",
  "retain_safe_components": true,
  "retained_safe_components": true,
  "reported_at": "2026-12-18T05:00:00.000Z",
  "items": [
    {
      "slug": "voc-nps-cleaning",
      "asset_kind": "skill",
      "required": true,
      "state": "succeeded",
      "retained_safe": true,
      "reason_code": "",
      "message": "mounted"
    },
    {
      "slug": "amazon-seller",
      "asset_kind": "tool_service",
      "required": true,
      "state": "pending",
      "retained_safe": false,
      "reason_code": "gate7d-not-observed",
      "message": "connector pending authorization or host restart"
    }
  ]
}
```

- **状态字面量归一化**：分项状态严格取四态枚举 `'succeeded' | 'failed' | 'pending' | 'unknown'`（本地 `'unknown_timeout'` 统一归一化为 `'unknown'`）；绝不发送任何本机文件路径、环境变量、Bearer Token 或用户目录名。
- **确定性幂等键**：`idempotency_key = "aprcpt_" + sha256Hex(canonicalJson({ planCode, planSha256, accountId, retainSafeComponents, itemsStateVector })).slice(0, 48)`（长度 `<= 128`），同时置于 JSON body 与 `Idempotency-Key` HTTP 头。

### 6.2 持久化重试队列（`apps/sage-shell/src/main/commerce/access-plan-receipt-queue.ts`）

1. **存储路径与唯一写入者登记**：
   - 在 `apps/sage-shell/src/persistence/data-files.ts` 新增：
     - `DATA_FILES.commerceAccessPlanReceipts = 'commerce/access-plan-receipts.v1.json'`
     - `DATA_FILE_WRITERS.commerceAccessPlanReceipts = 'main/commerce/access-plan-receipt-queue.ts'`
   - 先采用 `writeAtomicJson0600Fsync` 原子写入本地 `0600` 待发队列（目录 `0700`），再异步幂等调用 `POST /api/desktop/store/access-plans/<plan_code>/receipt`。
2. **退避重试与会话生命周期隔离**：
   - 立即发送失败（`cloud-unreachable` 或 HTTP `502/503/504/429`）时写入 `nextRetryAt`，按指数退避 `2s → 10s → 30s → 120s → 300s`（上限 `10` 次尝试，超出后置 `upstreamSyncState: 'manual_flush_pending'`，不启动无限定时器，保障空闲零唤醒）。
   - HTTP `401/403/400/409` 等确定性拒绝不盲目自动重试，保留具名 `lastErrorCode` 供用户在确认抽屉核查。
   - **账户与会话隔离**：每条待回传记录保存账户指纹 `accountIdSha256 = sha256Hex(accountId)`（不落明文账户或 token）；`onSessionEnded` 或当前解析的 `X-Billing-Account` 哈希不匹配时，立即中止并跳过该条出站上报，严禁借 B 账户的 Bearer Token 上报 A 账户的回执。
3. **Host 重启后 `pending -> succeeded` 自动对账**：
   - 应用下次启动且 `runtimeInventoryReadiness` settled 后，队列扫描含 `restartRequired === true` 且处于 `pending` 的记录：若对应插件已在活跃世代 `runtimeInventory` 激活且连接器已 `mounted` + `authorized`，重跑 7 维门禁实核；全过则将整单由 `partial_blocked` 解除为 `ready`，并于首次有效登录态下幂等补报最新 `AccessReceipt`。

### 6.3 SQLite 业务事件账本写入（`ledger-v1.sqlite3`）

复用 `wave2Runtime.ledger.recordAuditCheckpoint`（`apps/sage-shell/src/persistence/ledger-sqlite-store.ts:115-118`），以虚拟事项命名空间 `matterId = "store-access-plan:" + planCode`（`autoRegisterMatter: true`）在四个法定检查点落账，并把当前 `accessToken` 与 HMAC 密钥列表传入 `knownSecrets` 执行强制洗密：

1. `INITIATED`：`AccessPlan` 拉取与 `HMAC-SHA256` 验签完成，记录 `{ planCode, snapshotDigest, reusedCount, addedCount, dependencyMode }`。
2. `APPROVED`：用户显式点击确认并成功消费 `confirmToken`，记录 `{ planCode, snapshotDigest, actorRoleRefs, enableAutomationsWhenReady }`。
3. `ASYNC_HANDOFF`（可选）：存在 `pending` 待重启插件/待授权连接器或回执进入退避重试队列时记录待决组件 ID 列表。
4. `TERMINAL`：整单达到 `ready`、`partial_blocked`（稳定锁定态）或 `failed` 且回执完成首次上报尝试，记录 `{ overallStatus, itemStates, sevenDimPassed, idempotencyKey }`。

---

## §7 仓库门禁合规核对表（Stage 2 编码必守契约）

| 门禁名称 | 本规格架构合规设计 |
| --- | --- |
| `sage-product-boundary` | 渲染层零 `ctx.get`、零外部直连 `fetch`，仅请求 `/.sage/cloud-commerce`。 |
| `sage-route-authority` | 复用 `/.sage/cloud-commerce`（`personal-cloud`），`EXPECTED_ROUTES = 106` 与 `route-authority-matrix.json` 零违例。 |
| `sage-architecture-rules` | 共享 DTO 放 `domain/access-plan-contracts.ts`；7 维内核放 `security/capability-facts.ts`；主进程模块放 `main/shell/` 与 `main/commerce/`（均在 `MODULE_ROSTERS` 内）；新文件写入者登记进 `DATA_FILES` / `DATA_FILE_WRITERS`；`SAGE_STORE_ACCESS_PLAN_HMAC_KEY` 登记进 `base/env-registry.ts`；`main/index.ts` 接线抽入 `main/commerce/` 工厂以保持 `< 1,680` 行上限。 |
| `gate-ipc-security` | IPC 边界文件不直接裸调 `writeFileSync`/`unlinkSync`；内部固定路径存储统一经 `persistence/atomic-json-store.ts` 写入。 |
| `stitch-surface-alignment` & `gate-craft-27` & `gate-ui-terminology` | 左侧栏 9 项与两分组零改动；样式全部采用 `var(--sage-fs-*)` 语义字号与四级圆角 Token；界面可见文案零 `SCN-*`、零自报数值价格、零裸英文错误码。 |
| `adr-index` / `adr-note-links` / `adr-agent-records` / `docs-link-integrity` | `ADR-0687` 含合法 `## 机器可读决策` JSON 块并与 Note 双向互链；首张施工单 `AP-T01` 同步更新 `docs/adr/README.md` 与 `docs/adr/decisions.json`。 |
| `sage-idle-render` & `sage-release-worktree-clean` | 深链与回执队列无常驻轮询 `rAF`（空闲 60s `rAF <= 2`）；每张施工单完成后先提交干净工作树再执行 `pnpm run gate:strict`（确保 `skipped=0`）。 |
