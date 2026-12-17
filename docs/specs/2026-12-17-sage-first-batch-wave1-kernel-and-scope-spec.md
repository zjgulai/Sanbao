---
title: Sage PRD 首批 Wave-1 桌面仓技术规格：账本证据、交付验收与事项结果分离、命名隔离与 DEV-00 准入（to-spec）
doc_type: architecture
module: sage-shell
topic: first-batch-wave1-kernel-and-scope-spec
status: proposed
created: 2026-12-17
updated: 2026-12-17
owner: self
source: human+ai
---

# Sage PRD 首批 Wave-1 桌面仓技术规格（to-spec）

- **受控决策**：[ADR-0681](../adr/ADR-0681.md)、[ADR-0682](../adr/ADR-0682.md)
- **周计划**：[第 51 周方案](../plans/2026-12-17-sage-week-51-first-batch-and-defect-closure-plan.md)
- **执行票据**：[to-ticket](../plans/2026-12-17-sage-week-51-execution-tickets.md)
- **代码基线**：`apps/sage-shell` @ `9405110be`；DSH 基座只 pin 不改（[ADR-0008](../adr/ADR-0008.md)）。
- **PRD 来源**：`Sage-Native-soul` @ `3b25af8`：决策总册 `docs/architecture/sage-decisions-native-agenticos-stable.md`（D-01～D-65）与开发计划草案 §首批。本规格只引用其编号，不复制正文。

---

## §0 范围与不变量

### 0.1 本规格覆盖

| 章节 | 工作包 | 本周状态 |
| --- | --- | --- |
| §1 | WP-D03-01 只追加账本与严格重放 | 保留已有实现，补契约证据 |
| §2 | WP-D03-02 交付验收与事项结果分离（GAP-01 / CON-06） | 编码 |
| §3 | WP-D04-05 卖家命名隔离 | 补渲染级反例测试 |
| §4 | Store 桌面消费端两项缺陷（ADR-0679 D1/D2/D5） | 编码，依赖 `release/0.2.11` 回流 |
| §5 | 其余 Wave-1 包的 DEV-00 档案格式与对象权威草案 | 只出档案，不编码 |

### 0.2 不变量（违反即判红）

1. 交付物验收（receipt `accepted`）不得产生事项级完成。事项级结果只由经营主责的结果复核事件产生（附件 `02.02` 不变量 1）。
2. 事件只追加。任何修复不得改写、删除或重排已落账事件（不变量 2；[ADR-0682](../adr/ADR-0682.md) D3）。
3. `persistence/business-matter-event-store.ts` 的 SQL 表结构本周零改动。版本演进只在 codec 层发生。
4. 卖家可见文本不得出现内部编号：`SCN-*`、细分编号（`1.1`、`SH1` 形态）、`subId`（不变量 12）。
5. 桌面不得自报价格、余额、运行状态或验收结论；云端事实只读（`ADR-0679` D1，位于 `release/0.2.11`，回流后生效）。
6. 测试只使用合成 fixture，不使用真实客户数据（D-64 / UD-19）。

---

## §1 WP-D03-01：账本契约证据（不改产品代码）

### 1.1 现有实现与 PRD 判据映射

| PRD 判据（附件 11.02 EX-12） | 现有证据 | 结论 |
| --- | --- | --- |
| 只追加 | `business-matter-event-store.ts:306-334`：`stream_version` 与 `previous_digest` 哈希链约束 | 满足 |
| 重复不重复落账 | `test/business-matter-event-store.spec.ts:418` 同 `appendId` 重放返回 `replayed` | 满足 |
| 去重冲突 | `test/business-matter-event-store.spec.ts:436` `idempotency-conflict` | 满足 |
| 版本冲突 | `test/business-matter-event-store-process.spec.ts:762`、`:807` `version-conflict` | 满足 |
| 崩溃后安全重放 | `test/business-matter-event-store-process.spec.ts:849`、`:882` | 满足 |
| 篡改阻断 | `test/business-matter-event-store-process.spec.ts:1147` | 满足 |
| 同 `eventId` 不同内容 | codec `duplicate-event-id`（`business-matter-codec.ts:905-907`） | 有实现，缺与 PRD 反例的显式映射测试 |

### 1.2 本周交付

1. 新增 `test/business-matter-ledger-prd-contract.spec.ts`。每个 `it` 名称以 PRD 判据编号开头（例：`EX-12/dup-same-digest`）。用例只调用现有公开接口，不新增产品代码。
2. 补一条反例：同一 `eventId`、不同 payload 的两次追加，第二次必须被拒绝，且账本头摘要不变。
3. 新增 DEV-00 档案 `docs/evidence/dev-00/WP-D03-01.md`（格式见 §5）。采用裁定：**保留已有实现**；来源：SAGE-CORE；许可：Sage 自有代码，无第三方内容。

### 1.3 验收

```bash
cd apps/sage-shell && pnpm vitest run test/business-matter-ledger-prd-contract.spec.ts test/business-matter-event-store.spec.ts
```

变异自测：把 codec 的 `duplicate-event-id` 分支临时改为放行，新增反例必须判红；恢复后转绿。

---

## §2 WP-D03-02：交付验收与事项结果分离（GAP-01 修复）

### 2.1 缺陷定位

- `domain/business-matter.ts:1011-1013`：`receipt-recorded` 的 `verdict === 'accepted'` 分支把 `conclusion` 置为 `'completed'`。
- `conclusion` 的实际职责是**修订级交付闭锁**：`assertNoConclusion`（`business-matter.ts:626-633`）阻止已闭锁修订上的后续动作；`enterEvidence`（`:1076`）要求 `artifact-receipt` 阶段先有闭锁；`revision-entered`（`:878`）把它清空。
- 问题在于值名：`'completed'` 让投影读者把「本修订交付已验收」读成「事项已完成」，违反 D-01 / D-29 / D-51。
- 影响面（实测）：`product/view-state.ts:70`、`:241`、`:430`；测试 6 个文件共 22 处引用；tsx 零处直接渲染 `conclusion`。`conclusionOfMatterTerminal`（`business-matter.ts:40-46`）无生产调用方，只被 `test/business-matter-conclusion.spec.ts` 引用。

### 2.2 类型变更

```typescript
// domain/business-matter.ts
/** Revision-level delivery lock. Never a matter-level outcome (ADR-0682 D1). */
export type BusinessMatterConclusion = 'delivery-accepted' | 'stopped'

/** Matter-level outcome. Only an outcome review by the responsible human can produce *-met / *-missed (ADR-0682 D2). */
export type BusinessMatterOutcome =
  | 'none'
  | 'delivered-observing'
  | 'outcome-reviewed-met'
  | 'outcome-reviewed-missed'
  | 'legacy-delivery-accepted'

export interface OutcomeReviewRecord {
  readonly eventId: string
  readonly revisionId: string
  readonly verdict: 'met' | 'missed'
  readonly reviewer: HumanRoleRef
  readonly goalStatement: string
  readonly targetValue: string
  readonly observedValue: string
  readonly attribution: 'controlled-comparison' | 'unattributable'
  readonly evidence: readonly EvidenceRef[]
  readonly reviewedAt: string
}
```

`BusinessMatterProjection` 新增字段：`outcome: BusinessMatterOutcome`、`outcomeReviews: readonly OutcomeReviewRecord[]`。`conclusion` 字段保留，类型改为上面的新联合类型。

### 2.3 事件与投影规则

| 事件 | `eventSchemaVersion` | 投影效果 |
| --- | --- | --- |
| `receipt-recorded`（`accepted`），旧流 | 1 | `conclusion = 'delivery-accepted'`；`outcome = 'legacy-delivery-accepted'`（只读留存，禁止伪造 `outcome-reviewed-met`） |
| `receipt-recorded`（`accepted`），新写入 | 2 | `conclusion = 'delivery-accepted'`；`outcome = 'delivered-observing'` |
| `receipt-recorded`（其他 verdict） | 1 或 2 | 与现状一致：`conclusion = undefined`，`stage = 'failed-retry'`；`outcome` 不变 |
| `matter-outcome-reviewed`（新） | 2 | 追加 `outcomeReviews`；`outcome = 'outcome-reviewed-met'` 或 `'outcome-reviewed-missed'` |
| `matter-stopped` | 1 | 与现状一致：`conclusion = 'stopped'`；`outcome` 不变 |
| `revision-entered` | 1 | 与现状一致：清空 `conclusion`；`outcome` 不变（事项级结果跨修订保留，直到新的验收或复核改变它） |

`recordOutcomeReview(matter, input)` 的前置条件：

1. `outcome` 为 `'delivered-observing'`。`legacy-delivery-accepted` 不可直接复核，需先进入新修订并重新验收（避免伪造旧事项结论）。
2. `input.reviewer.roleRef` 等于 `responsibleParty.roleRef`。本周不支持委托复核；委托复核属 WP-D08-01。
3. `goalStatement`、`targetValue`、`observedValue` 非空；`attribution` 必填。数值以字符串保存，不在本周解析或换算（UD-29：数值口径未冻结）。
4. 违反任一条件抛 `BusinessMatterError('invalid-transition' | 'receipt-authority' | 'invalid-input')`，不追加事件。

### 2.4 Codec 变更

- `business-matter-codec.ts:870`：接受 `eventSchemaVersion` 为 1 或 2。v2 只允许 `receipt-recorded` 与 `matter-outcome-reviewed`；其他类型出现 v2 判 `unsupported-schema`。
- 编码器：新写入的 `receipt-recorded` 一律用 v2；`matter-outcome-reviewed` 一律用 v2。
- 解码 v1 `receipt-recorded` 时向领域事件附带 `legacy: true`；v2 附带 `legacy: false`。领域层只读该布尔值，不读版本号。
- 旧版本 Sage（≤ 0.2.11）读取含 v2 事件的流会以 `unsupported-schema` 失败关闭。这是 [ADR-0682](../adr/ADR-0682.md) D3 的明确后果。

### 2.5 投影与桥接

- `product/view-state.ts`：`conclusion` 类型同步；新增 `outcome` 只读字段。本周不新增 UI 文案。
- `conclusionOfMatterTerminal`：保留函数签名不变的兼容性无生产收益（零调用方）。改为删除，并删除 `test/business-matter-conclusion.spec.ts` 中对应用例；在 Note 中记录理由（AGENTS AI 规则 1：已确认无兼容需求）。
- `main/matter/matter-admin.ts` 的档案 `ground`（用户手动归档词）**不改**。它是用户声明，不是领域结果；在其 JSDoc 中删除「与领域 conclusion 共用词汇」的表述，改为指向 ADR-0682。

### 2.6 测试（红→绿→变异）

新增 `test/business-matter-outcome-review.spec.ts`：

| 用例 ID | 场景 | 期望 |
| --- | --- | --- |
| GAP01-R1 | 附件 `08.04` 回放门禁 1：两次产物验收均 `accepted`，主责复核利润率 8% < 目标 15% | `outcome = 'outcome-reviewed-missed'`；任何时刻 `outcome` 都不是 met；`conclusion` 从不等于 `'completed'` |
| GAP01-R2 | 旧流（全部 v1）含 `receipt-recorded(accepted)` | `outcome = 'legacy-delivery-accepted'`；`recordOutcomeReview` 抛 `invalid-transition` |
| GAP01-R3 | 非主责角色复核 | 抛 `receipt-authority`；事件数不变 |
| GAP01-R4 | 未验收即复核 | 抛 `invalid-transition` |
| GAP01-R5 | v2 出现在非白名单事件类型 | codec 抛 `unsupported-schema` |
| GAP01-R6 | 编码→解码往返 | 字节级 canonical 一致；`legacy` 标志正确 |
| GAP01-R7 | 复核后进入新修订 | `conclusion` 清空；`outcome` 与 `outcomeReviews` 保留 |

变异自测：把 `:1012` 改回 `'completed'` 或把 accepted 分支的 `outcome` 改为 `'outcome-reviewed-met'`，GAP01-R1 必须判红。

更新现有测试：`business-matter.spec.ts`、`view-state.spec.ts`、`projection-read-production.spec.ts`、`session-page-chain.spec.ts`、`sage-readout.spec.ts`、`test/support/desktop-session-fixture.ts` 中的 `'completed'` 断言改为 `'delivery-accepted'`，不得删除断言。

### 2.7 验收

```bash
cd apps/sage-shell && pnpm typecheck && pnpm vitest run test/business-matter-outcome-review.spec.ts test/business-matter.spec.ts test/view-state.spec.ts test/business-matter-rehydration.spec.ts
pnpm run gate
```

---

## §3 WP-D04-05：卖家命名隔离（渲染级反例）

### 3.1 现状

- `scripts/gates/gate-ui-terminology.mjs:43-64` 已把 `SCN-` 列为禁用词，扫描静态字面量。
- 动态渲染不在静态扫描射程：`workflows-pane.tsx:271-275` 用 `area.subId` 作 `key` 与 `aria-pressed`，当前未作可见文本，但无测试防回归。

### 3.2 本周交付

新增 `test/product-app/seller-internal-id-isolation.spec.tsx`：渲染 `workflows-pane`、`scenario-quick-entry` 与知识中心经营场景筛选，收集所有可见文本节点与 `VISIBLE_ATTRIBUTES` 列出的属性值，断言不匹配 `/SCN-\d|^\d{1,2}\.\d{1,2}$|^SH\d+$|subId/`。正对照：同一断言对注入 `SCN-001` 的 fixture 必须判红。

### 3.3 验收

```bash
cd apps/sage-shell && pnpm vitest run test/product-app/seller-internal-id-isolation.spec.tsx
```

---

## §4 Store 桌面消费端缺陷（依赖 `release/0.2.11` 回流）

### 4.1 账户选择（缺陷 D-7）

- 现状：`main/commerce/desktop-store-client.ts:335-344` 取 `role === 'owner'` 或首个账户。`main` 的 `parseAccounts`（`:242-251`）丢弃了服务端返回的 `kind` 字段。
- 已有修复：远端分支 `origin/fix/store-p0` 的 `10ac43f5f`（「Store 与治理客户端只用个人账户扣费」）读取 `kind`，只选 `kind === 'personal'`，无个人账户时返回 `store-account-unavailable`，不回退企业账户；同分支另有 `006cb3bfd`、`1ff9e3148` 两个 Store P0 修复。实测该分支与 `main`、`release/0.2.11` 的 `git merge-tree` 均无冲突。
- 规格：不重写。T01 之后把 `origin/fix/store-p0` 合入 `main`；合入后复核三点：
  1. 多个 `personal` 账户时的行为有测试覆盖；若无，补一条（期望：拒绝并给出命名拒因，不静默取第一个）。
  2. 与 `ADR-0679` D2「账户选择用户可见、会话稳定」一致。
  3. 提交作者为 `LL`。若即独立验收人李梁，则该修复的验收须换人或由用户指定（D-64 制作与验收分离）。

### 4.2 桌面自报价格（缺陷 D-8）

- 现状：`store-workflow-catalog.ts:192` 写 `priceLabel: '200 credits（占位价）'`；网站同一工作流为 150（`ADR-0679` 背景第 2 条）。
- 规格：静态 fallback 目录不得含数值价格。`priceLabel` 统一为「以报价为准」类文案；真实价格只来自云端报价响应。新增测试断言 fallback 目录所有 `priceLabel` 不匹配 `/\d+\s*credits/i`。

### 4.3 验收

```bash
cd apps/sage-shell && pnpm vitest run test/desktop-store-client.spec.ts test/store-workflow-catalog-fallback.spec.ts
```

`test/desktop-store-client.spec.ts` 已存在，扩充多账户用例；`test/store-workflow-catalog-fallback.spec.ts` 为新建文件。

---

## §5 DEV-00 档案格式（每包一份）

路径：`docs/evidence/dev-00/<WP-ID>.md`。字段对应附件 `10.02` 启动门 1–6：

| 节 | 内容 | 对应启动门 |
| --- | --- | --- |
| 目标与差异 | 目标仓/部件、现有实现 file:line、保留/修改/新增标注 | 1 |
| 来源与许可 | 来源行号（附件 09.03）、采用裁定、许可与内容剥离结论；BOS / red 一律禁抽 | 2 |
| 对象与接缝 | 权威对象、状态与拒因、接口、实际依赖（禁止以空数组代替） | 3 |
| 责任 | 制作：周健；独立验收：李梁；权限范围 | 4 |
| 判据 | 正例、反例、观测点；只用功能判据（UD-29） | 5 |
| 环境与授权 | 隔离环境、合成 fixture、费用上限 0；编码范围 | 6 |
| 签认 | 李梁签认日期与结论（PASS / NEED_EVIDENCE / REJECT） | — |

### 5.1 其余 Wave-1 包的对象权威草案（本周只入档案）

| 包 | 权威对象（草案） | 现有基础 | 关键拒因 |
| --- | --- | --- | --- |
| WP-D01-01 | `TenantGovernanceUnit`、`OperatingEntityMap` | `organization-policy.ts`（`organizationId`、`membership`） | `organization-mismatch` |
| WP-D01-02 | `RootOwnerRecord`（已有） | `root-owner.ts`、`root-boot-controller.ts:169-178` | `root-owner-invalid`（已有） |
| WP-D01-03 | `MinimalShareRecord`、`ClaimCheckRef` | 无 | `evidence-ref-is-not-access` |
| WP-D01-06 | `OperatingScope`（brand × market × channel × product × period × campaign） | 无；clean-room，不读 BOS `SRC-015` | `scope-out-of-bounds`（整版拒收） |
| WP-D08-01 | `Delegation`（`personal` / `enterprise`） | `identity-policy.ts`、`scoped-capability-lease.ts` | `delegation-revoked` |
| WP-D06-01 | `MetricDefinition`（提案与冻结分权） | 无 | `metric-not-frozen` |
| WP-D06-02 | `DimensionBinding`（成员快照、币种、时间粒度） | 无 | `dimension-binding-mismatch` |
| WP-D04-04 | `CoreScenarioMap`（SCN-001～020 ↔ 52 细分） | `business-scenarios-catalog.ts` | 分层展示，禁止相加（CON-01） |
| WP-D08-10 | `CapabilityFactRecord`（7 个独立布尔事实） | `capability-registry.ts`（只有 `approved` 生命周期） | 禁止合并为单一「已准入」 |
| WP-D10-01 | 事项 → 工单 → 会话三级投影 | 13 页壳层 | 不新增一级导航 |
| WP-D03-05 | `StageGate`（STG-01～08） | 无 | `stage-input-missing` |
| WP-D03-06 | `ArtifactEnvelope`、`StageAcceptanceRecord` | 无 | `notice-is-not-acceptance` |

---

## §6 回退

- §1、§3：只新增测试，`git revert` 即可。
- §2：v2 事件一旦写入真实根，回退到旧代码会使含 v2 事件的事项不可读（失败关闭）。本周只在隔离根与合成 fixture 中验证，不打包、不在用户日常根运行。
- §4：`git revert` 即可；回退后恢复静默选择账户行为（已知缺陷）。
