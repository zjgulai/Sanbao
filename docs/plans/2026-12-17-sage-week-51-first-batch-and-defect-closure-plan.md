---
title: Sage 第 51 周开发方案：PRD 首批 18 包在桌面仓的承接、DEV-00 准入与缺陷收口（2026-12-18 至 2026-12-24）
doc_type: workflow
module: sage-shell
topic: week-51-first-batch-and-defect-closure-plan
status: proposed
created: 2026-12-17
updated: 2026-12-17
owner: self
source: human+ai
---

# Sage 第 51 周开发方案：PRD 首批 18 包承接、DEV-00 准入与缺陷收口

- **受控决策**：[ADR-0681](../adr/ADR-0681.md)（首批承接边界）、[ADR-0682](../adr/ADR-0682.md)（交付验收与事项结果复核分离）
- **技术规格**：[to-spec](../specs/2026-12-17-sage-first-batch-wave1-kernel-and-scope-spec.md)
- **执行票据**：[to-ticket](2026-12-17-sage-week-51-execution-tickets.md)
- **计划窗口**：2026-12-18（周五）至 2026-12-24（周四），共 7 个日历日。周六、周日只排长时验证与缓冲。
- **代码基线**：`main` @ `9405110be`（领先 `origin/main` 2 个提交，另有 12 个未提交文件，见 §2.3）。
- **输入**：用户附件《SageOS依赖产品定位.xlsx》31 张子表；PRD 源仓 `Sage-Native-soul` @ `3b25af8`（附件写的 `9d602a5` 是其前一提交）；开发计划草案 `drafts/docs/sage-plan-dual-product-development-draft-20261216.md`。

> [!IMPORTANT]
> 本文件是计划，不是执行授权。附件与 PRD 草案明确：116 个工作包全部 `engineering_ready=false`，首批 18 包必须逐包通过 DEV-00 六门后才可编码。本计划只对**已有 Sage 实现、来源为 Sage 自有代码、无第三方许可问题**的包安排编码，其余包本周只做 DEV-00 准入与规格。

---

## 1. 结论先行

1. 本周主线是**两件事**：先把仓库恢复到可信基线（门禁全绿、发布分支回流、文档漂移归零），再把首批 18 包中可在 Sage 仓独立交付的部分推进到「DEV-00 通过 + 规格冻结」，其中 2 包进入编码。
2. 本周编码只覆盖 3 个包：`WP-D03-01`（账本，已基本实现，只补契约证据）、`WP-D03-02`（修复 GAP-01：交付验收即结案）、`WP-D04-05`（卖家命名隔离，补证据型测试）。
3. 深度核对发现 **11 项缺陷与漂移**（§3），其中 4 项是 P0：门禁红、P-94 并发竞态、`release/0.2.11` 未回流 `main`、GAP-01 架构缺陷。全部进入本周票据。
4. 本周**不做**：外部经营写、真实扣费、远程真实运行、Store 正式发布、源码迁移、真实客户数据。附件 `14 Store 重构交接` 的 S-01～S-20 属 `Sage-2.0` 仓，本周只承接桌面侧消费端两项缺陷。

---

## 2. 现状基线（2026-12-17 实测）

### 2.1 附件对 Sage 的规划要点

| 附件子表 | 对 Sage 的要求 | 本计划的处置 |
| --- | --- | --- |
| 10.02 首批 BATCH-01 | 18 包、5 条平行轨道、6 个启动门、5 条阻塞边界 | §4 逐包定去向 |
| 08.03 UD-02 / D-62 | 波 1 = 拓扑层 0 的 13 包；波 2 = 层 1 的 5 包 | §6 决策点 1：按包级依赖解读 |
| 08.03 UD-11 / D-64 | 负责人周健，独立验收李梁 | 每张票写明制作与验收分离 |
| 08.03 UD-29 | 首批只用功能与状态机判据，不承诺经营收益 | 所有验收判据均为功能判据 |
| 10.01 CON-06 / 10.03 GAP-01 | `business-matter.ts:1002-1019` 收到 accepted 即结案 | 本周 P0 修复（ADR-0682） |
| 10.01 CON-05 | 路由计数文档与源码漂移，附件记为 105 条 | 实测 106 条，见 §3 缺陷 D-4 |
| 06.02 状态机 | 9 态事项状态机、旧事项迁移为 `legacy_delivery_completed` | 本周只落最小子集（§5.2） |
| 11.03 / UD-19 | 测试数据 DR-01～17 待提供，只允许合成 fixture | 本周全部测试使用合成 fixture |

### 2.2 仓库健康读数

| 读数 | 结果 | 证据 |
| --- | --- | --- |
| `pnpm run gate`（quick，第 1 次） | **76/77，EXIT=1** | 唯一红项 `sage-shell-quality`：`test:electron` 失败；读数时 load 42.06（8 核） |
| `pnpm run gate`（quick，第 2 次，22:33） | `sage-shell-quality` 再红：除 `test:electron` 外，单元测试 `excel-diff-engine.spec.ts:240` 失败（load 29.77） | 单跑 3/3 通过；根因见缺陷 D-10 |
| `test:electron` 复跑（2026-12-17 22:22） | 13 个文件中 2 个失败：`session-control-real` 报 `materialize failed (status=null)`；`zero-telemetry-cold-start` 240 秒超时；结束时 load 31.99 | 前者与 P-94 签名一致；见票据 `W51-T03` |
| 路由权威分母 | 106 条唯一路径 | `scripts/gates/sage-route-authority.mjs:25` `EXPECTED_ROUTES = 106` |
| Wave S7 与 post-wave5 T1–T6 | 已全部落地 | 提交 `96f567c9d`…`9c0ccaf38`；`e24fd3d67`…`701e756eb` |
| 打包版本 | `main` = `0.2.10/1`；`release/0.2.11` = `0.2.11/1`（已双公证） | `packaging-sage/product.json:5` |

### 2.3 分支与在途工作

| 对象 | 状态 | 风险 |
| --- | --- | --- |
| `main` | 领先 `origin/main` 2 个提交（`a8ef2f0f1`、`9405110be`），未推送 | 本机单点 |
| 未提交改动 12 个文件 | seed profile 裁掉 LibreOfficeKit WASM 与 `libreoffice-kit@0.1.5`，并恢复重录脚本 | 改变 `artifactSetDigest`；Note 写「0680 起补号」与 `release/0.2.11` 的 ADR-0680 冲突 |
| `release/0.2.11` | 6 个提交不在 `main`：`ADR-0679`、`ADR-0680`、`desktop.store` 可选权限、OIDC 配置、0.2.11 发布证据 | `main` 再次打包会**版本回退并丢失 Store 权限**；`git merge-tree` 实测无冲突 |
| P-94 票 | `proposed`，未修 | 并发 materialize 被信号杀，门禁偶发红 |
| `origin/fix/store-p0` | 3 个 Store P0 修复（含只用个人账户扣费）未合入 `main` | 桌面 Store 继续串账户；见 D-7 |
| `origin/feat/store-workflows` | 3 个提交（`e9f9e6865`）现已可见；ADR-0679 D3 当时记为「未找到」 | 只作能力参考，不直接合并 |

### 2.4 首批 18 包与 Sage 现有实现的差距（逐包实证）

| 工作包 | Sage 现有实现（证据） | 差距 | 采用建议 |
| --- | --- | --- | --- |
| WP-D01-01 租户与主体映射 | `main/authority/organization-policy.ts` 有 `organizationId`、`membership`、`grants` | 无多品牌/法人/经营主体映射；无「已证组织≠请求组织」统一拒因 | 保留 + 扩展，本周只出规格 |
| WP-D01-02 数据根归属与隔离 | `main/authority/root-owner.ts`（BR-70）；`main/shell/root-boot-controller.ts:169-178` 启动期属主封印校验 | 跨主体切换时缓存失效与搜索隔离未成体系；BR-54/56/59 与 BR-03 缺签名 App 实证，保持 blocked | 保留 + 差异补齐，本周出 DEV-00 档案 |
| WP-D01-03 最小共享 + Claim-Check | 全仓 0 处 `claim-check` / `residency` | 全新 | 本周只出规格；跨租户按 D-65 |
| WP-D01-06 多维经营范围 | 无六维范围模型；BOS `SRC-015` 禁抽 | 全新，须 clean-room | 本周只出规格（clean-room 声明） |
| WP-D08-01 双轨授权与即时撤权 | `security/identity-policy.ts`、`main/authority/scoped-capability-lease.ts`（30 分钟四元组租约） | 无个人委托 / 企业委托分轨；撤权后在途意图转 HOLD 未定义 | 保留 + 扩展，本周只出规格 |
| WP-D03-01 只追加账本与严格重放 | `persistence/business-matter-event-store.ts`：SQLite、`previous_digest` 哈希链、`appendId` 幂等重放、`version-conflict`、`idempotency-conflict`、SIGKILL 后重放、账本篡改阻断（`test/business-matter-event-store*.spec.ts`） | 基本满足；缺 DEV-00 档案与「同 eventId 异摘要」反例的显式映射 | **保留已有实现**，本周补证据 |
| WP-D03-02 双层状态机 | `domain/business-matter.ts:1011-1013` accepted 即 `completed`；`domain/business-matter-codec.ts:870` 只接受 `eventSchemaVersion === 1` | GAP-01 / CON-06；无工单层 | **本周编码修复**（ADR-0682） |
| WP-D03-05 八阶段门禁 | 全仓 0 处 `STG-0` | 全新 | 本周只出规格 |
| WP-D03-06 产物交接验签 | 全仓 0 处 `ArtifactEnvelope` / `StageAcceptance` | 全新 | 本周只出规格 |
| WP-D03-07 用途就绪检查 | `DependencyRef.status: ready/blocked/unknown`（`business-matter.ts:72-75`） | 无按用途核验 | 下周 |
| WP-D03-11 接责与交班 | `responsibleParty: HumanRoleRef` | 无范围接责、跨时区续接 | 下周 |
| WP-D04-04 场景双向映射 | `domain/business-scenarios-catalog.ts`（10 类 / 52 细分 / 117 任务，Wave S7A） | 无 SCN-001～020 → 细分映射 | 本周出数据契约；数据需 PRD 源冻结 |
| WP-D04-05 卖家命名隔离 | `ui-terminology` 门禁；`scenario-quick-entry.tsx:6` 注明不渲染内部编号 | 无针对 `SCN-*` / `subId` 渲染结果的反例测试 | **本周补测试** |
| WP-D06-01 口径字典 | 无（`口径` 只出现在文案中） | 全新 | 本周只出规格 |
| WP-D06-02 维度快照 | 无 | 全新 | 本周只出规格 |
| WP-D08-10 能力登记七维 | `security/capability-registry.ts` 只有生命周期状态 `approved`（第 13、149 行） | 七维独立事实未建模 | 本周只出规格 |
| WP-ST-DISCOVERY | 桌面静态目录 `store-workflow-catalog.ts`（324 行） | 依赖 `Sage-2.0` 只读投影 API（附件 S-19） | 本周不做；桌面侧先修 §3 两项缺陷 |
| WP-D10-01 壳层投影 | Stitch 2.7 十三页壳层已落地并有 `stitch-surface-alignment` 门禁 | 无「事项→工单→会话」三级投影（工单概念不存在） | 下周，依赖 D03-02 |

---

## 3. 深度核对发现的缺陷与问题（全部纳入本周）

| 编号 | 级别 | 问题 | 证据 | 票据 |
| --- | --- | --- | --- | --- |
| D-1 | P0 | 门禁红：`test:electron` 连续两次失败。复跑中 `session-control-real.spec.ts:70` 报 `materialize failed (status=null)`（子进程被信号杀，即 P-94 签名）；`zero-telemetry-cold-start.spec.ts:124` 在高负载下 240 秒超时 | 门禁日志；复跑日志 | W51-T03 |
| D-2 | P0 | `release/0.2.11` 未回流 `main`：`main` 仍是 `0.2.10`，缺 `desktop.store` 可选权限与 ADR-0679/0680 | `packaging-sage/product.json:5`；`git log main..release/0.2.11` 6 个提交 | W51-T01 |
| D-3 | P0 | GAP-01：交付物 accepted 即把事项结论置为 `completed` | `domain/business-matter.ts:1011-1013` | W51-T08、W51-T09 |
| D-4 | P1 | 路由计数漂移：`docs/architecture.md:37` 写 91 条，源码权威 106 条；附件 CON-05 写 105 条 | `scripts/gates/sage-route-authority.mjs:25` | W51-T04 |
| D-5 | P2 | 数据根守卫文档表述不准：`AGENTS.md:51` 写「守卫未实现」，但代码已有实施切片（启动期属主封印校验等）。**更正（2026-12-17 执行中）**：初稿称「BR 台账状态过期」不成立——台账与 12-15 收口 Note 逐条一致，BR-54/56/59/66/69/70 因缺签名 App 实证按 Note 明确保持 `blocked`，台账不改 | `root-boot-controller.ts:169-178`；`docs/notes/implemented/architecture/2026-12-03-br66-ctx-fs-read-guard.md`；`docs/notes/implemented/security/2026-12-15-br69-70-73-75-review-and-o-matrix-status.md` | W51-T04 |
| D-6 | P1 | ADR 号位冲突：未提交 Note 计划「0680 起补号」，但 ADR-0680 已被 `release/0.2.11` 占用；线上视觉权威 Note 也欠 ADR 号 | `docs/notes/implemented/packaging/2026-12-17-seed-profile-libreoffice-slimming.md` 顶部提示 | W51-T02 |
| D-7 | P1 | `main` 的桌面 Store 客户端仍静默选中 owner 或首个账户，违反 ADR-0679 D2。远端 `origin/fix/store-p0`（`10ac43f5f`，只用 `kind === 'personal'`）已修但**未合入 `main`**；与 `main`、`release/0.2.11` 合并均无冲突 | `main/commerce/desktop-store-client.ts:339`；`git log main..origin/fix/store-p0` 3 个提交 | W51-T12 |
| D-8 | P1 | 桌面静态目录硬编码价格「200 credits（占位价）」，违反 ADR-0679 D1/D5（桌面不得自报价格） | `product/app/desktop/extensions/store-workflow-catalog.ts:192` | W51-T12 |
| D-9 | P0（由 P2 上调） | P-94 materialize 安装缓存并发删除竞态仍未修，且已连续两次把门禁打红；「窗口未出现 / 高负载超时」类故障无票。待验证假设：未提交的 seed lockfile 改动使全部 spec 同时缓存未命中，放大了竞态 | `docs/plans/2026-12-16-materialize-install-cache-concurrency-ticket.md` §1 第 433 行 | W51-T03 |

| D-10 | P1 | 时钟依赖的测试 fixture：`excel-diff-engine.spec.ts` 的 `workbook()` 用 `fflate.zipSync` 且未固定 `mtime`，zip 条目写入当前时间（DOS 时间 2 秒粒度）。测试先写入 `draftBytes()`，再重新生成 `draftBytes()` 比对；高负载下跨过 2 秒边界即字节不同。已实证：同内容相隔 2.1 秒生成的 zip 不相等，固定 `mtime` 后相等 | `test/excel-diff-engine.spec.ts:13-21`、`:241` | W51-T03 |
| D-11 | P1 | 新 ADR 无法先于发布分支入库：门禁 `adr-index` 要求编号连续，`ADR-0679`/`ADR-0680` 仍在 `release/0.2.11`。2026-12-17 已随 T01 回流解决，ADR-0681/0682 已转正入 `docs/adr/`。这也说明 T01 不完成就没有人能在 `main` 新增 ADR | 第 2 次门禁日志：「ADR 编号不连续：缺 ADR-0679」 | W51-T01、W51-T02 |

附件内需回写 PRD 源仓的更正（只反馈，不在本仓修改）：

- CON-05 路由数应为 106（不是 105）。
- 附件「本地数据根守卫未实现」类表述需按 D-5 的实测更正为「启动期属主封印校验已实现，跨主体缓存与搜索隔离待补」。

---

## 4. 首批 18 包本周去向

| 去向 | 包 | 理由 |
| --- | --- | --- |
| **编码**（DEV-00 当周通过后） | WP-D03-01、WP-D03-02、WP-D04-05 | 来源为 Sage 自有代码（SAGE-CORE），无许可与第三方内容问题；差距明确；可在隔离 fixture 下验证 |
| **DEV-00 + 规格冻结** | WP-D01-01、WP-D01-02、WP-D08-01、WP-D04-04、WP-D08-10、WP-D10-01 | 有 Sage 基础实现，需先冻结对象权威与接缝 |
| **DEV-00 + clean-room 规格** | WP-D01-03、WP-D01-06、WP-D06-01、WP-D06-02、WP-D03-05、WP-D03-06 | 全新对象；D01-06 原主源 BOS `SRC-015` 禁抽 |
| **下周** | WP-D03-07、WP-D03-11 | 依赖 D08-10 / D08-01 规格冻结 |
| **不在本仓本周** | WP-ST-DISCOVERY | 依赖 `Sage-2.0` 只读目录投影 API（附件 S-19）与待裁 A/B |

---

## 5. 日程

### 5.1 按日安排

| 日期 | 主题 | 票据 | 当日退出判据 |
| --- | --- | --- | --- |
| 12-18 周五 | 基线恢复 | T01、T02、T03（启动） | `release/0.2.11` 合入 `main`；WIP 提交；ADR 号位对账完成 |
| 12-19 周六 | 长时验证 | T03 | `test:electron` 失败根因定位，有可复现读数 |
| 12-20 周日 | 缓冲 | T03 | P-94 红→绿→变异完成或明确阻塞 |
| 12-21 周一 | 门禁全绿 + 文档漂移 | T03（收口）、T04、T05 | `pnpm run gate:full` EXIT=0；文档漂移归零；DEV-00 档案模板定稿 |
| 12-22 周二 | DEV-00 与账本证据 | T06、T07 | 13 份 DEV-00 档案提交李梁复核；D03-01 契约证据齐 |
| 12-23 周三 | GAP-01 修复 | T08、T09 | 双层状态最小子集红→绿→变异；旧事项迁移判据通过 |
| 12-24 周四 | 命名隔离、Store 桌面缺陷、联合验收 | T10、T11、T12、T13 | 李梁独立验收签认；下周计划落盘 |

### 5.2 本周不展开的事项（显式延后）

- 事项状态机 9 态中的 `closed_with_obligations`、`fully_settled`、`reopened` 属 WP-D03-03 / D-29 / D-30，下周排。
- 工单层（`OperatingCase`）与八阶段门禁属 WP-D03-05，本周只出规格。
- 附件 `08.04` 七大回放门禁只实现第 1 条（大促双单达标、事项未达标）。

---

## 6. 用户决策（2026-12-17 已全部采纳）

| # | 决策 | 推荐 | 不确认的后果 |
| --- | --- | --- | --- |
| 1 | D-62 的「波 1 / 波 2」按包级依赖解读：D03-01 通过即可启动 D03-02，不等波 1 全部 13 包 | 采纳 | GAP-01 修复推迟到下周之后 |
| 2 | GAP-01 兼容方案：旧 `receipt-recorded(accepted)` 事项重放为 `legacy-delivery-accepted`（只读），不自动视为达标；新代码写入的 v2 事件旧版本 Sage 无法读取（fail closed） | 采纳（ADR-0682） | 无法开工 T08 |
| 3 | `release/0.2.11` 合入 `main` 后推送 `origin/main` | 本地合并后先展示 diff 与命令，再由用户批准推送 | 远端继续停留在 `b8e9c0d5e` |
| 4 | Store 账户选择：合入已有的 `origin/fix/store-p0`（只用个人账户，无个人账户即拒绝），不另写一套 | 采纳（ADR-0679 D2） | 继续存在串账户风险 |
| 5 | ADR 号位：ADR-0681/0682 由本计划使用；线上视觉权威与 seed 瘦身两篇补号顺延为 0683/0684（执行中另发现 T-10 欠账，补 0685） | 已采纳（2026-12-17） | 号位继续悬空 |

---

## 7. 风险

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| `test:electron` 根因与机器负载相关 | 门禁无法稳定变绿 | 读数层区分信号杀与非零退出；低负载复跑；不以「重跑就绿」结案（P-94 票 §5） |
| GAP-01 修复改变旧事项投影 | 用户看到的「已完成」语义变化 | `conclusion` 只在 `view-state.ts` 投影，tsx 未直接渲染；先盘点 6 个测试文件与投影消费点 |
| v2 事件导致回滚到旧版本后事项不可读 | 降级后数据可读性 | ADR-0682 明确 fail closed 与回滚说明；本周不打包发布 |
| 李梁独立验收时间不足 | DEV-00 无法通过 | DEV-00 档案用统一模板；先送 D03-01、D03-02、D04-05 三份 |
| PRD 源 SCN-001～020 数据未冻结 | D04-04 无法编码 | 本周只出数据契约；数据冻结后编码 |

---

## 8. 完成定义（本周）

1. `pnpm run gate:full` EXIT=0，并保留日志。
2. `main` 包含 `release/0.2.11` 全部提交；打包版本为 `0.2.11`。
3. 13 份 DEV-00 档案提交；D03-01、D03-02、D04-05 三份经李梁签认。
4. GAP-01 修复完成红→绿→变异三步；附件回放门禁 1 的合成 fixture 通过。
5. 缺陷 D-1～D-11 每项有关闭证据或明确的阻塞说明。
6. 下周计划落盘。

---

## 附录 A · 需回写 PRD 源仓的更正（W51-T11）

> 本附录只列事实与证据，不修改 `Sage-Native-soul` 仓。是否转交由用户决定。PRD 基线：`Sage-Native-soul` @ `3b25af8`。

| # | PRD / 附件位置 | PRD 现表述 | Sage 仓实测（2026-12-17） | 证据 |
| --- | --- | --- | --- | --- |
| A1 | 10.01 CON-05；10.01/10.03 GAP-08 | 路由 105 条 | 唯一路径 106 条（`routes` 记录 119 条，同一路径按方法可有多条记录） | `scripts/gates/sage-route-authority.mjs` 的 `EXPECTED_ROUTES`；`apps/sage-shell/src/appservice/route-authority-matrix.json` 的 `denominator.expected` |
| A2 | 02.02 §五「跨主体数据根保护（BR-02）」相关表述；附件引用 AGENTS「守卫未实现」 | 守卫未实现 | 守卫已有实施切片：启动期属主封印校验 `apps/sage-shell/src/main/shell/root-boot-controller.ts:169-178`、`main/authority/root-owner.ts`；签名 App 全矩阵验收未闭合，BR-03 / BR-54 / BR-56 / BR-59 仍 blocked | `docs/notes/implemented/security/2026-12-15-o01-o10-layered-criteria-and-br54-60-closure.md` |
| A3 | 10.01 CON-06；10.03 GAP-01 | `business-matter.ts:1002-1019` accepted 即 completed | 缺陷位置属实（`:1011-1013`）。本仓已裁决修复方案 ADR-0682；修复合入后 PRD 应改为「已修复，见 Sage ADR-0682」 | `docs/adr/ADR-0682.md` |
| A4 | 14 S-08 / S-12 | Sage `main` 领先 origin 2 个提交、有未提交改动、与 `release/0.2.11` 分叉 | 已处置：`release/0.2.11` 与 `origin/fix/store-p0` 已合入 `main` 并推送（`86d6776a4`） | `git log origin/main` |
| A5 | 14 S-12 引用「ADR-0679（分支 8d86ba1ec）」 | ADR-0679 只在分支 | ADR-0679/0680 已在 `main`；本周新增 ADR-0681～0685 | `docs/adr/README.md` |
| A6 | 14 S-07 / ADR-0679 D3 | `feat/store-workflows` 分支不可复核 | 远端 `origin/feat/store-workflows`（`e9f9e6865`，3 个提交）现已可见 | `git log main..origin/feat/store-workflows` |
| A7 | 11.02 EX-12（WP-D03-01） | 只追加账本待建 | 账本已基本实现（SQLite 哈希链、幂等重放、篡改阻断均有测试），采用裁定为「保留已有实现」 | `docs/evidence/dev-00/WP-D03-01.md` |
| A8 | 11.02 EX-21（WP-D04-05） | 命名隔离待建 | 静态禁用词门禁已存在（`scripts/gates/gate-ui-terminology.mjs` 含 `SCN-`）；本周补渲染级测试 | `docs/evidence/dev-00/WP-D04-05.md` |
