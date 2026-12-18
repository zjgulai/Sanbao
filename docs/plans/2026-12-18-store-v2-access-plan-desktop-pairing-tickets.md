---
title: Store V2 AccessPlan 桌面配对闭环原子执行工单（AP-T01 至 AP-T04，to-tickets）
doc_type: workflow
module: sage-shell
topic: store-v2-access-plan-desktop-pairing-tickets
status: proposed
created: 2026-12-18
updated: 2026-12-18
owner: self
source: human+ai
---

# Store V2 AccessPlan 桌面配对闭环原子执行工单（to-tickets）

- **受控决策**：[ADR-0687](../adr/ADR-0687.md)、[ADR-0679](../adr/ADR-0679.md)、[ADR-0681](../adr/ADR-0681.md)
- **决策记录**：[Note](../notes/proposed/architecture/2026-12-18-store-v2-access-plan-desktop-pairing.md)
- **技术规格**：[to-spec](../specs/2026-12-18-store-v2-access-plan-desktop-pairing-spec.md)
- **阶段边界**：本文档为 Stage 1 原子工单定稿；进入 Stage 2 编码前须确认对应工作包（含 [WP-D08-10](../evidence/dev-00/WP-D08-10.md)）已完成 `DEV-00` 独立验收签认（[ADR-0681](../adr/ADR-0681.md) D2）。

## 通用施工与门禁红线

1. **红 → 绿 → 变异闭环**：每张工单必须先编写失败用例（Red）→ 落最小实现（Green）→ 执行恒真桩突变自测（把核心守卫临时放行必须判红，恢复后转绿）。
2. **严禁破坏基座与壳层视觉**：
   - 不修改 `vendor/dsh-desktop`、DSH pin 或 `persistence/business-matter-event-store.ts` 的冻结 SQL 表结构；
   - 不新增 `preload`、`contextBridge`、`ipcRenderer` 或第二条 `/.sage/store*` 路由（保持 `EXPECTED_ROUTES = 106`）；
   - 不改动固定左侧栏 `工作`（`工作流 → 进行中 → 收件 → 成果`）与 `资源`（`专家 → 知识中心 → 扩展 → 自动化`）一级结构及 `2026-12-12-stitch-27-surface-contract.json`。
3. **单票独立过严苛门禁**：每张工单交付前必须在合成隔离根 fixture 下独立通过：
   ```bash
   cd apps/sage-shell && pnpm typecheck && pnpm test
   ```
   并在单票工作树干净提交后，于仓库根目录通过零跳过门禁（含 `sage-release-worktree-clean` 与 60s `sage-idle-render`）：
   ```bash
   pnpm run gate:strict
   ```
   要求退出码 `0` 且 `skipped = 0`。未运行的命令如实标注「未运行」。

---

## 工单总览与正交依赖拓扑

```mermaid
flowchart LR
  T01["AP-T01: sage:// 防火墙 + 主进程拉取/HMAC 验签 + ADR 账本"] --> T02["AP-T02: 7 维独立门禁内核 + 5 类资源安全保留装配器"]
  T02 --> T03["AP-T03: AccessReceipt 四态幂等回执队列 + cloud-commerce 接线"]
  T03 --> T04["AP-T04: 扩展→市场 原位引用码导入 + 显式确认与四态恢复 UI"]
```

| 工单编号 | 正交职责面 | 前置依赖 | 核心安全与功能闭锁 |
| --- | --- | --- | --- |
| `AP-T01` | `Electron main` 协议与验签传输层 + 文档账本同步 | Stage 1 定稿签认 | `sage://` 唯一 `code` 参数强校验、零凭据拦截、`scope=desktop.store` + `X-Billing-Account` 拉取、`canonicalJson` + `HMAC-SHA256` 常量时间验签与单次 `confirmToken` 签发 |
| `AP-T02` | `Security` 7 维内核 + `Main/Host` 五类资源装配与 SQLite 审计层 | `AP-T01`、`WP-D08-10` DEV-00 PASS | 7 维独立布尔门禁实核、5 类资源幂等复用与分项失败安全保留、`partial_blocked` 整单锁定（自动化锁 `enabled: false` + 禁运行派发）、`ledger-v1.sqlite3` 洗密四检查点落账 |
| `AP-T03` | `Persistence` 四态幂等回执队列 + `AppService` 受控路由契约层 | `AP-T02` | `POST /api/desktop/store/access-plans/<code>/receipt` 四态映射（`unknown_timeout -> unknown`）、`0600` 退避重试队列、Host 重启后 `pending -> succeeded` 自动对账、复用 `/.sage/cloud-commerce` 零路由扩张 |
| `AP-T04` | `React renderer` 「扩展 → 市场」原位交互与无静默确认层 | `AP-T03` | `.market-topbar-actions` 嵌入「引用码导入」、`sage://` 唤醒仅开确认抽屉（严禁自动确认）、四区差异确认单、离线只读降级禁用确认、四态回执展示与单步重试 |

---

## `AP-T01` · `sage://` 零凭据唤起、主进程 `AccessPlan` 拉取/HMAC 验签客户端与 ADR 账本收口

- **关联规格**：[to-spec §1、§2.2](../specs/2026-12-18-store-v2-access-plan-desktop-pairing-spec.md)
- **目标**：打通 OS `sage://store/access-plan?code=<plan_code>` 主进程单点安全接入、`GET /api/desktop/store/access-plans/<plan_code>` Bearer + `X-Billing-Account` 拉取、`HMAC-SHA256` 常量时间验签、离线只读快照缓存与一次性 `confirmToken` 铸造，并完成 `ADR-0687` 索引/账本登记。
- **允许新建与修改文件**（严格对齐 `MODULE_ROSTERS`、`DATA_FILES`、`SAGE_ENV_REGISTRY`）：
  - `docs/adr/README.md`（顶行补 `ADR-0687` 索引）与 `docs/adr/decisions.json`（运行 `node scripts/gates/adr-agent-records.mjs --write` 派生）
  - `[新增] apps/sage-shell/src/domain/access-plan-contracts.ts`（跨层只读 DTO 与 `ACCESS_PLAN_CODE_RE`）
  - `[新增] apps/sage-shell/src/main/shell/store-deeplink-intake.ts`（URL 白名单解析、`open-url`/`second-instance`/`argv` 有界队列与 `1500ms` 重放节流）
  - `[新增] apps/sage-shell/src/main/commerce/access-plan-verifier.ts`（`canonicalJson` 摘要核对、`timingSafeEqual` `HMAC-SHA256` 验签、单次七元组 `confirmToken` 签发/消费、`$SAGE_ROOT/commerce/access-plan-cache.v1.json` 离线只读缓存）
  - `apps/sage-shell/src/base/env-registry.ts`（登记 `SAGE_STORE_ACCESS_PLAN_HMAC_KEY`）
  - `apps/sage-shell/src/persistence/data-files.ts`（登记 `commerceAccessPlanCache` 及其唯一写入者 `main/commerce/access-plan-verifier.ts`）
  - `apps/sage-shell/src/main/commerce/desktop-store-client.ts`（新增 `fetchAccessPlan(planCode)`，前置校验 `scope` 含 `desktop.store` 与个人 `X-Billing-Account`）
  - `apps/sage-shell/src/main/index.ts`（仅委托一行 `installStoreDeepLinkIntake`，保持文件总行数 `< 1,680`）
  - `packaging-sage/assemble.sh` 与 `packaging-sage/tests/`（`Info.plist` 声明 `CFBundleURLTypes` `sage` scheme 及纯契约单测）
  - `[新增] apps/sage-shell/test/access-plan-intake-and-verifier.spec.ts`
- **Red → Green → 变异判据**：
  1. **URL 防注入反例**：传入 `sage://store/access-plan?code=AP-20261217-8F3K&token=secret`、`sage://store/access-plan?code=../etc`、带 `#hash` 或 `https://` 混淆串 → 全部返回 `deeplink-parameter-rejected`，网络 `fetch` 调用次数为 `0`。
  2. **Scope 与跨账户反例**：Bearer JWT 缺 `desktop.store` scope 时本地直接返回 `desktop-token-scope-denied`；回包 `accountId !== X-Billing-Account` 或 `expiresAt <= now` 时拒绝，不铸造 `confirmToken`。
  3. **签名篡改与会话换代反例**：篡改组件列表 1 个字符或伪造 `HMAC-SHA256` 签名 → `access-plan-signature-invalid`；签发 `confirmToken` 后触发 `vault.signOut()` 或 `commitRefresh`（`epoch` 递增），原 `confirmToken` 立即消费失败。
  4. **变异自测**：临时注释多余 query key 检查或将 `timingSafeEqual` 改为恒 `true`，对应反例必须判红。
- **验收命令**：
  ```bash
  node scripts/gates/adr-agent-records.mjs --write
  cd apps/sage-shell && pnpm typecheck && pnpm test
  pnpm run test:packaging-sage
  # 提交干净工作树后执行：
  pnpm run gate:strict
  ```

---

## `AP-T02` · 7 维独立事实门禁内核与 5 类本地资源分项安全保留装配器

- **关联规格**：[to-spec §4、§5、§6.3](../specs/2026-12-18-store-v2-access-plan-desktop-pairing-spec.md)
- **前置依赖**：`AP-T01` 完成；[WP-D08-10](../evidence/dev-00/WP-D08-10.md) `DEV-00` 档案获独立验收方 `PASS`。
- **目标**：实现不可折叠的 7 维独立布尔门禁校验器，以及按拓扑序挂载扩展（技能/连接器/扩展包）、知识中心（六层归属）、专家（53 席核验/自建映射）、工作流、自动化的归口装配器，落实分项失败安全保留、`partial_blocked` 整单运行封锁与 `ledger-v1.sqlite3` 脱敏审计。
- **允许新建与修改文件**：
  - `[新增] apps/sage-shell/src/security/capability-facts.ts`（7 维独立布尔事实校验器 `inspectAccessPlanSevenDimGate`，拒绝任何合并单一布尔输入）
  - `[新增] apps/sage-shell/src/main/commerce/access-plan-assembler.ts`（5 类资源复用比对、拓扑序分项挂载、`ready | partial_blocked | failed` 整单裁决、`ledger-v1.sqlite3` 四检查点洗密落账）
  - `apps/sage-shell/src/main/knowledge/playbook-store.ts`（`savedFrom` 向后兼容扩充 `'store_access_plan'`）
  - `apps/sage-shell/src/main/knowledge/knowledge-store.ts`（支持 `local` / `sagepack` 记录持久化六层 `KnowledgeOwnershipScope`，旧记录无损兼容）
  - `apps/sage-shell/src/main/domain/automation-store.ts` 与 `apps/sage-shell/src/main/main-playbook-wiring.ts`（注入 `isTargetBlockedByAccessPlan` 派发前置守卫）
  - `[新增] apps/sage-shell/test/capability-facts-seven-dim.spec.ts`
  - `[新增] apps/sage-shell/test/access-plan-assembler.spec.ts`
- **Red → Green → 变异判据**：
  1. **7 维正交防折叠反例**：构造「官方源已签名 + 已下载落盘 + 已购买预留额度，但 `independentAcceptanceSigned: false` 或 `runtimeDependenciesReady: false`」组件 → 校验器返回精确缺失维度列表，整单判 `partial_blocked`。
  2. **分项失败安全保留与 `partial_blocked` 锁死正反例**：构造含「1 个合规技能 + 1 个 `.sagepack` `sage_pack` 层知识库 + 1 个内置专家绑定 + 1 个待重启扩展包（`pending`）/ 失败连接器（`failed`）+ 1 个自动化规则（`requestedEnabled: true`）」的必选 `all` 计划：
     - 技能 `SKILL.md` 与知识库索引在 `$SAGE_ROOT` 真实落盘保留（不回滚）；
     - 整单状态为 `partial_blocked`；
     - 落盘的自动化定义强制 `enabled === false && nextRunAt === null`，且调用 `run-now` 或 `playbookRun` 被同步拒绝为 `access-plan-partial-blocked`。
  3. **SQLite 零凭据泄露断言**：读取 `$SAGE_ROOT/data/ledger/ledger-v1.sqlite3` 的 `ledger_audit_events` 全表字节，断言包含 `INITIATED`、`APPROVED`、`TERMINAL` 记录，且零处包含测试注入的 Bearer JWT、HMAC 密钥或本机绝对路径。
  4. **变异自测**：把 `partial_blocked` 分支改为允许 `automation.enabled = true` 或跳过第 6 维 `runtimeDependenciesReady`，测试必须立即判红。
- **验收命令**：
  ```bash
  cd apps/sage-shell && pnpm typecheck && pnpm test
  # 提交干净工作树后执行：
  pnpm run gate:strict
  ```

---

## `AP-T03` · `AccessReceipt` 四态持久化幂等回执队列、重启对账与 `/.sage/cloud-commerce` 契约接线

- **关联规格**：[to-spec §2.3、§6.1、§6.2](../specs/2026-12-18-store-v2-access-plan-desktop-pairing-spec.md)
- **前置依赖**：`AP-T02` 完成。
- **目标**：落地 `$SAGE_ROOT/commerce/access-plan-receipts.v1.json`（`0600`）四态幂等回传队列、`POST /api/desktop/store/access-plans/<plan_code>/receipt` 客户端、Host 重启后 `pending -> succeeded` 自动对账晋升，并在零新增路由的前提下接通 `/.sage/cloud-commerce`。
- **允许新建与修改文件**：
  - `[新增] apps/sage-shell/src/main/commerce/access-plan-receipt-queue.ts`（四态序列化 `unknown_timeout -> unknown`、确定性 `idempotency_key`、指数退避 `2s..300s` 最大 10 次、账户哈希隔离与重启后活跃世代对账）
  - `apps/sage-shell/src/persistence/data-files.ts`（登记 `commerceAccessPlanReceipts` 及唯一写入者 `main/commerce/access-plan-receipt-queue.ts`）
  - `apps/sage-shell/src/main/commerce/desktop-store-client.ts`（新增 `postAccessPlanReceipt(planCode, payload)`，携带 `Idempotency-Key` 头、`Bearer` 与 `X-Billing-Account`）
  - `apps/sage-shell/src/appservice/cloud-commerce-contracts.ts`（扩展 `store-access-plan-pending`、`store-access-plan`、`store-access-plan-receipts` 三项查询与 `store-access-plan-confirm`、`store-access-plan-retry-item`、`store-access-plan-receipt-flush` 三项动作解析器）
  - `apps/sage-shell/src/main/commerce/cloud-commerce-session-service.ts`（挂载 `AccessPlan` 读写协调，登出/会话失效时取消在途请求并冻结回传队列）
  - `[新增] apps/sage-shell/test/access-plan-receipt-queue.spec.ts`
  - `apps/sage-shell/test/desktop-store-client.spec.ts`（补充 `access-plans` 拉取与 `receipt` 回传契约用例）
- **Red → Green → 变异判据**：
  1. **四态与幂等键契约**：含 `succeeded | failed | pending | unknown`（由本地 `unknown_timeout` 归一化）的回执在模拟 `503` 两次后第 3 次 `200` 成功，三次请求的 `idempotency_key` 与 `Idempotency-Key` 头逐字节恒等，且 JSON 载荷零机器路径。
  2. **跨重启晋升对账**：首次挂载因插件 `restartRequired: true` 落账 `pending` + 整单 `partial_blocked`（`receipt_revision: 1`）；模拟重启后 `runtimeInventory` 报告该插件已激活并触发对账 → 分项晋升 `succeeded`、7/7 维全绿、整单解锁为 `ready`，并以 `receipt_revision: 2` 上报新幂等回执。
  3. **跨账户防串号反例**：账户 A 留有待重试回执时登出并切换为账户 B，队列严禁持 B 的 Bearer Token 发送 A 的回执。
  4. **`unknown` 态禁盲目单步重试反例**：对 `unknown` 分项直接发 `store-access-plan-retry-item` 返回拒绝码 `access-plan-item-must-reconcile-first`。
  5. **变异自测**：移除 `accountIdSha256` 比对或把 `unknown_timeout` 原样透传不映射 `'unknown'`，测试必须判红。
- **验收命令**：
  ```bash
  cd apps/sage-shell && pnpm typecheck && pnpm test
  # 提交干净工作树后执行：
  pnpm run gate:strict
  ```

---

## `AP-T04` · 「扩展 → 市场」原位引用码导入、显式差异确认单与 `partial_blocked` 四态回执 UI

- **关联规格**：[to-spec §2.1、§3](../specs/2026-12-18-store-v2-access-plan-desktop-pairing-spec.md)
- **前置依赖**：`AP-T03` 完成。
- **目标**：在既有「扩展 → 市场」工具栏原位接入离线引用码手动导入与 `sage://` 唤醒确认抽屉，强制展示「复用 vs 新增、权限变化、预留额度差异、7 维门禁状态」四区确认单，落实零静默自动装配、离线只读降级及 `partial_blocked` 分项恢复交互。
- **允许新建与修改文件**：
  - `[新增] apps/sage-shell/src/product/app/desktop/extensions/access-plan-pairing-drawer.tsx`（引用码输入框、四区差异确认单、离线只读横幅、分项四态徽标与失败项单步重试/手动补报回执操作）
  - `[新增] apps/sage-shell/src/product/app/desktop/extensions/access-plan-client.ts`（调用 `/.sage/cloud-commerce` 读写并解析 `AccessPlanPreviewDTO` / `AccessPlanMountReceiptDTO`）
  - `apps/sage-shell/src/product/app/desktop/extensions/extensions-market.tsx`（在 `.market-topbar-actions` 原位嵌入「引用码导入」按钮并挂载抽屉）
  - `apps/sage-shell/src/product/app/desktop/extensions/extensions-page.tsx` 与 `apps/sage-shell/src/product/app/desktop/page.tsx`（监听 `sage:store-access-plan-deeplink` 与冷启动 `store-access-plan-pending`，自动聚焦至「扩展 → 市场」打开预检抽屉，不改 `Page` 联合枚举与左侧栏结构）
  - `apps/sage-shell/src/product/app/desktop/ui/reason-copy.ts`（补充 `access-plan-*` 与 `gate7d-*` 拒绝码的用户可读中文解释，机器码仅置 `data-reason`）
  - `[新增] apps/sage-shell/test/product-app/access-plan-pairing-drawer.spec.tsx`
- **Red → Green → 变异判据**：
  1. **严禁静默自动装配断言**：派发 `CustomEvent('sage:store-access-plan-deeplink', { detail: { planCode: 'AP-20261217-8F3K' } })` 后，断言仅发出 `GET /.sage/cloud-commerce?resource=store-access-plan...` 并渲染四区差异确认单；在模拟用户真实点击「确认装配」按钮前，`POST` 调用次数严格为 `0`。
  2. **离线只读降级断言**：`offlineReadonly: true`（`confirmToken: null`）时，完整渲染冻结组件清单与离线提示横幅，「确认装配」按钮处于 `disabled` 且点击不发任何写请求。
  3. **`partial_blocked` 与术语/视觉契约断言**：渲染 `partial_blocked` 回执时清晰展示「已保留安全组件」与「待重启/失败阻塞项」，仅对 `failed` 项开放单步重试；全组件树无 `SCN-*`、无裸内部拒绝码、无裸 `px` 字号；`stitch-surface-alignment`、`gate-craft-27` 与 `gate-ui-terminology` 全绿。
  4. **空闲零帧回归断言**：抽屉开启静置与关闭静置态均无 `setInterval`/`requestAnimationFrame` 自驱循环，通过 `sage-idle-render`（60s `productFrames <= 2`）。
  5. **变异自测**：在深链 `useEffect` 中改为自动调用 `confirmAccessPlan` 或在离线态移除按钮 `disabled`，用例必须立即判红。
- **验收命令**：
  ```bash
  cd apps/sage-shell && pnpm typecheck && pnpm test
  # 提交干净工作树后执行：
  pnpm run gate:strict
  ```
