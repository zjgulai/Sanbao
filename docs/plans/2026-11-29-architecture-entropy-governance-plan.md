---
title: Sage 架构降熵治理计划、任务池与进度
doc_type: workflow
module: sage-shell
topic: architecture-entropy-governance
status: review
created: 2026-11-29
updated: 2026-11-30
owner: self
source: human+ai
---

# Sage 架构降熵治理计划、任务池与进度

本文件是本轮治理的唯一任务池与进度记录。决策理由在各批次的 ADR 与 Note 里，本文件只留链接。

- 工作位置：隔离 worktree，分支 `devin/arch-entropy-governance-20261129`，基线提交 `79f839a7`。
- 范围：`apps/sage-shell/src`（480 个源文件，136,607 行）与 `scripts/gates/`。不改 `vendor/` pin，不改产品行为，不改对外合同。
- 每批闭环：读数 → 迁移全部调用方 → 删除旧实现 → 门禁防回归 → ADR 与 Note → 独立提交。
- G-09 后续执行文档：[原子写债务治理方案](2026-11-30-atomic-write-debt-plan.md)、[规格](../specs/2026-11-30-atomic-write-debt-spec.md)、[票据](2026-11-30-atomic-write-debt-tickets.md)。

## 1. 产品骨架与代码落点

来源：飞书 wiki《Sage.app harness》及其链接的 W48 周报、三份会议纪要、「Sage-2.0 待办规划清单」（51 条）与「Sage 产品进度」（237 行事项、31 条迭代、122 条台账），2026-11-29 读取。

主链路：用户 → 桌面壳（renderer）→ Application Service → Host 运行时 → 本地数据根。云端只有两个端点：Logto 管身份，Django 管账号与商务。

| 产品模块 | 用户可见能力 | 代码落点（`apps/sage-shell/src`） | 新能力的接入位 |
| --- | --- | --- | --- |
| 桌面主壳 | 导航、搜索、外观、快捷键、共享组件 | `product/app/desktop/` 的 `desktop-*`、`settings-*`、`styles*`、`search-*`；`product/theme-tokens.ts` | 新页面进 `product/app/desktop/`，只经 `/.sage/*` 合同取数 |
| 会话与任务 | 会话流、任务详情、收件箱、自动化 | renderer 的 `session-*`、`composer-*`、`inbox-*`、`automation-*`；main 的 `session-*`、`inbox-*`、`automation-*`、`matter-*`；`domain/business-matter*`；`persistence/business-matter-event-store.ts` | 执行器管线（待办 A02）、多岗位交接（A07）、独立复核（A08）接在 main 的会话通道与 `appservice` 准入之后 |
| 扩展生态 | 市场、插件、技能、连接器（MCP）、专家 | main 的 `market/`、`plugin-*`、`skill-*`、`mcp.ts`、`extensions.ts`、`expert-directory-store.ts`；`product/*.generated.ts` | 连接器（C01–C06）与知识库 MCP 走 `main/mcp.ts` 的保存期包装与 `host/` 桥；市场条目走 `scripts/plugin-market/` 生成链 |
| 账号与商业 | Logto 登录、用量与账单 | `security/oidc/`、main 的 `oidc-*`、`identity-*`、`billing-store.ts`；renderer 的 `billing-*`、`usage-*` | 云商务只经 main 的 provider；renderer 不直连云端 |
| 安全与数据归属 | 数据根守卫、沙箱、来源准入、审批 | `profile/paths.ts`、`profile/sage-seatbelt.ts`、`host/sage-sandbox.ts`、`appservice/*-admission.ts`、main 的 `approvals.ts`、`source-*` | 根归属守卫（BR-03）落在 `profile/` 与 main 启动序；新效应类别先进 `appservice` 准入族 |
| 发布与运行时 | 0.2.2-rc.5 基座、首启、签名、公证 | `profile/`、`apps/sage-shell/seed/`、`packaging-sage/` | pin 升级只改 seed 与壳 devDeps，并与行为改动分开提交 |
| 工程质量 | 门禁、预算、证据 | `scripts/gate.mjs`、`scripts/gates/` | 新架构规则进 `sage-architecture-rules`，不新开门禁 |

新增一条 `/.sage/*` 路由的固定触点：`appservice/contracts.ts`（DTO）→ `appservice/route-skeleton.ts`（路由）→ `appservice/composition.ts` 与 `main/app-service.ts`（provider）→ `route-authority-matrix.json` 与授权表（门禁 `sage-route-authority`、`sage-policy-grant-reconcile`）→ renderer 的 client。

## 2. 现状读数（2026-11-29，基线 `79f839a7`）

### 2.1 依赖图

- 跨层 import 463 条；文件级值导入环 0 个。
- 反向依赖 2 条：`profile/bundled-profile.ts` → `main/trial-root-marker`；`profile/plugin-generation-inputs.ts` → `main/dsh-peer-compat`。
- main 经 `product/app/commerce-runtime-contracts` 值导入 renderer 目录下的 `desktop/expert-skill-bundles`、`desktop/overseas-commerce-engine`、`desktop/relay-hub-engine`。业务逻辑住在界面目录。
- `main/` 平铺 195 个文件，`product/app/desktop/` 平铺 199 个文件。模块边界只由文件名前缀表达。（G-11 与 G-11b 后：顶层 19 与 14 个，见 [ADR-0560](../adr/ADR-0560.md)。）
- 6 个文件超过 2,500 行：`appservice/contracts.ts`（4,131）、`appservice/route-skeleton.ts`（3,829）、`persistence/business-matter-event-store.ts`（3,557）、`appservice/composition.ts`（2,968）、`security/compatibility.ts`（2,675）、`host/bridge-endpoints.ts`（2,652）。

### 2.2 重复实现

| 名字 | 定义数 | 语义变体 | 分布 |
| --- | --- | --- | --- |
| `isRecord` | 111 | 2（110 处排除数组；`protocol.ts` 1 处接受数组） | main 60、renderer 39、host 5、其余 7 |
| `isRecordValue` | 3 | 1（与 `isRecord` 相同） | main 2、profile 1 |
| `freezeDeep` | 14 | 6 | security 10、main 2、domain 1、renderer 1 |
| `exactRecord` / `exactString` / `exactArray` / `exactTimestamp` / `inspectPlainRecord` / `canonicalJson` / `compareCodeUnits` / `digest` | 6–12 | 待逐个比对 | security 的 9 个内核文件各带一份 |
| `asAnswer` | 12 | 4 | main |
| `bounded` / `boundedText` | 22 | 10 | main、host |
| `sha256` / `sha256Hex` / `hashUrn` | 14 | 待比对 | profile、main、security |
| `hasExactKeys` | 8 | 5（含 `protocol.ts` 不排序的 1 种） | renderer、main、`protocol.ts` |
| `readEnvelope` / `writeEnvelope` | 各 3 | 1 | main |
| `post`（renderer 请求） | 9 | 9 | renderer |
| `identityRefusal` | 7 | 3 | renderer |
| `timeoutSignal` | 3 | 1 | renderer |

### 2.3 状态所有权

- 手写 `tmp + rename` 原子写的文件 47 个；使用 `main/atomic-json-store.ts` 的文件 5 个。
- 同一数据文件名出现在多个模块：`flow-runs.json`（`graph-store`、`qoder-domain-stores`、`billing-store`）、`matters/outcomes.json`（`billing-store`、`qoder-domain-stores`）、`graph-entities.json`（`graph-store`、`memory-recall`）、`runs.json`（`graph-store`、`main-playbook-wiring`）、`bindings.json` 与 `schedule-bindings.json`（`index`、`main-session-satellites`、`main-domain-wiring`）、`listing-rework.json`（`commerce-session-bridge`、`qoder-domain-stores`）。
- 数据根路径的权威模块是 `profile/paths.ts`，但多数业务数据文件名在各 store 内自行拼接。

### 2.4 技术方案

- 本地持久化：JSON 文件（主体）、JSONL（3 处）、`node:sqlite`（`persistence/business-matter-event-store.ts`、`main/memory-recall.ts`）。
- renderer 状态：React hooks 加自写 controller，没有状态库；请求走 `fetch`，80 个调用点分布在 46 个文件。
- 环境变量：25 个名字，分布在 16 个文件，没有统一读取模块。
- 日志：`console.*` 18 处；没有统一日志接口。

### 2.5 规范偏离

- 基座版本字面量 `0.2.2-rc.5` 有两个导出常量（`profile/dsh-peer-compat.ts` 与 `product/plugin-market-registry.generated.ts` 的 `SAGE_DSH_PEER_VERSION`），另有 6 处用户可见文案硬编码同一版本。
- 干净检出不能直接通过 `pnpm run gate`：构建读取未跟踪的 `assets/fonts/`；`test/sage-seatbelt.spec.ts` 读取 `seed/node_modules`；Electron 二进制需要联网安装；`docs/notes/implemented/surface/2026-11-20-session-page-w1-redesign.md` 链接到未跟踪的 `drafts/design/session-directions-2026-11-20.html`。
- [ADR-0160](../adr/ADR-0160.md) D1 的约束写「不创建 worktree」。本轮按用户指令在隔离 worktree 执行。

## 3. 任务池

状态词：未开始、进行中、已完成、阻塞、待确认。

| 编号 | 主题 | 要做 | 冲突面 | 状态 |
| --- | --- | --- | --- | --- |
| G-01 | 分层依赖方向 | 门禁执行层归属、方向、指名接缝与值导入环；消除 `profile → main` | 低：2 个文件迁移，11 处 import | 已完成：[ADR-0549](../adr/ADR-0549.md) |
| G-02 | `isRecord` 规范实现 | `base/record.ts` 单一定义；114 处定义改为 import；门禁禁止重复定义 | 中：113 个文件各改 2 处 | 已完成：[ADR-0550](../adr/ADR-0550.md) |
| G-03 | 密封账本读写 | 8 个信封 store 的读写归一到 `atomic-json-store.ts`（现 `persistence/atomic-json-store.ts`，见 [ADR-0572](../adr/ADR-0572.md)）；其余手写原子写并入 G-09 逐个比对 | 中：store 文件是活跃开发面 | 已完成：[ADR-0551](../adr/ADR-0551.md) |
| G-04 | security 内核编解码原语 | **已收口**（2026-11-30）：`freezeDeep`、`canonicalJson`、`hashUrn`、`exactString`、`exactTimestamp`、`inspectPlainRecord`、`exactArray`、`exactRecord`、`exactKeyRecord` 各有唯一定义（[ADR-0565](../adr/ADR-0565.md)–[ADR-0570](../adr/ADR-0570.md)）；两条例外登记在 `PRIMITIVE_EXCEPTIONS`；语义同形扫描防异名副本 | 低 | **完成** |
| G-05 | 哈希原语 | 命名的十六进制 SHA-256 定义 11 → 1（`profile/digest.ts`）。约 37 处内联调用未做：`security/` 不能依赖 `profile`，需要先定归属层 | 低 | 部分完成：[ADR-0561](../adr/ADR-0561.md) |
| G-06 | renderer 请求原语 | `timeoutSignal`（3 → 1）与 `identityRefusal`（7 → 1）归一到 `desktop/client/client-request.ts`。`post`（9 份、9 种写法）与约 80 处内联 `fetch(` 未做：各调用面的应答契约不同；`nonEmpty` 已归一（[ADR-0565](../adr/ADR-0565.md)） | 高：renderer 是会话改版的活跃面，包体预算余量小 | 部分完成：[ADR-0564](../adr/ADR-0564.md) |
| G-07 | 桥应答归一 | 12 份 `asAnswer` 归一为 `main/runtime/bridge-answer.ts` 的 `asBridgeAnswer`；桥的类型离开 `workspace-adoption`。`callBridgeAnswer` 三份保留：兜底拒绝码不同 | 中 | 已完成：[ADR-0562](../adr/ADR-0562.md) |
| G-08 | 基座版本单一来源 | 一个常量源；文案插值；生成链与门禁对齐 | 中：触及生成文件与 `plugin-market-registry` 门禁 | **已完成**（2026-11-30，[ADR-0571](../adr/ADR-0571.md)） |
| G-09 | 数据文件路径与原子写单一来源 | 多模块共享的数据文件名收敛到一个路径模块，并登记每个文件的唯一写者；手写原子写按语义分族并入 `writeAtomicJson0600` / `writeAtomicJson0600Fsync` / `writeAtomicBytes0600`；债务与未枚举清单均清空 | 中 | **已完成**：[ADR-0572](../adr/ADR-0572.md)–[ADR-0582](../adr/ADR-0582.md) |
| G-10 | 业务逻辑迁出界面目录 | 9 个共用模块迁到 `product/experts/`、`commerce/`、`models/`；转发模块删除；main → renderer 接缝取消 | 高：大文件移动 | 已完成：[ADR-0556](../adr/ADR-0556.md) |
| G-11 | `main/` 与 `desktop/` 的同前缀模块族进子目录 | 成员不少于 4 个的 15 个族、143 个文件进同名子目录 | 高：路径改写面大 | 已完成：[ADR-0557](../adr/ADR-0557.md) |
| G-11b | 余下顶层文件的归类 | 按用户确认的归属表迁移 206 个文件；顶层只留 19 与 14 个；顶层名单由门禁执行 | 高 | 已完成：[ADR-0560](../adr/ADR-0560.md) |
| G-12 | 环境变量与日志的统一入口 | `G-12A`（[ADR-0583](../adr/ADR-0583.md) env 账本 37 键 + 门禁）与 `G-12B`（[ADR-0584](../adr/ADR-0584.md) `base/probe-log.ts` + 8 模块归一 + 门禁）收官；持久化文件日志/崩溃转储交接 `NA-06` | 低 | **已完成**：[ADR-0583](../adr/ADR-0583.md) · [ADR-0584](../adr/ADR-0584.md) |
| G-13 | 干净检出可验证 | `assets/fonts/` 入库；Note 的草稿链接改为行内代码路径。`vendor/`、依赖安装与 Electron 二进制仍是本机步骤 | 低 | 已完成：[ADR-0554](../adr/ADR-0554.md) |
| G-14 | 码元序比较原语 | `compareCodeUnits` 与 `compareStrings` 共 15 份归一到 `base/ordering.ts` | 低 | 已完成：[ADR-0553](../adr/ADR-0553.md) |
| G-15 | store 的小原语 | `isIso`、`mintId` 已归一（[ADR-0552](../adr/ADR-0552.md)）；`nullableString` 与 `adoptablePath` 归一到 `main/domain/declaration-fields.ts` | 中 | 已完成：[ADR-0561](../adr/ADR-0561.md) |
| G-16 | `main/index.ts` 装配余量 | attempt 裁决装配（binding 读、send-state 读、durable page、persisted-end、turn-close 与 send reconcile）整块迁入 `main-session-satellites.ts` 的 `createSessionAttemptAdjudication`；行数上限 1680 不变 | 低：机械迁移；门禁按 `index.ts + main-session-satellites.ts` 拼接读源码 | 已完成：1678 → 1615 行，余量 65 行 |

## 4. 进度

| 日期 | 批次 | 结果 | 证据 |
| --- | --- | --- | --- |
| 2026-11-29 | 基线 | worktree 首次 `pnpm run gate`：62/63；失败项为 `sage-shell-quality` 的 `test:electron` 段 1 个用例（`result.fatal` 非空）。`test/desktop-first-run.spec.ts` 与 `test/desktop-send.spec.ts` 单独运行各 1/1 通过。失败与机器负载相关，原因未确认 | 运行时负载读数 10.85/14.58/14.71（8 核） |
| 2026-11-29 | G-01 | `profile → main` 反向依赖 2 → 0；门禁 `sage-architecture-rules` 上线；`pnpm run gate` 65/65，退出码 0 | [ADR-0549](../adr/ADR-0549.md)、[Note](../notes/implemented/architecture/2026-11-29-sage-shell-layer-rules.md) |
| 2026-11-29 | G-02 | 记录守卫定义 114 → 1；renderer bundle 减少 2,783 字节；首次 gate 64/65（Host 运行时清单缺 `base/record.js`，`session-control-real` 失败），补清单并新增 Host 运行时闭包规则后 `pnpm run gate` 65/65，退出码 0 | [ADR-0550](../adr/ADR-0550.md)、[Note](../notes/implemented/architecture/2026-11-29-canonical-record-guard.md) |
| 2026-11-29 | G-03 | 信封读写实现 8 → 1；9 个文件净减 182 行；`pnpm run gate` 65/65，退出码 0 | [ADR-0551](../adr/ADR-0551.md)、[Note](../notes/implemented/architecture/2026-11-29-sealed-envelope-store.md) |
| 2026-11-29 | G-14 | 已回退，未提交。迁移后 3 项单测失败：`compatibility.spec.ts`、`compatibility-v2.spec.ts`、`external-capability.spec.ts` 断言 security 内核文件的 import 列表逐项相等，新增 `../base/ordering.js` 即判红。该断言是既有合同，本轮不改 | 失败读数：`expected [ 'node:crypto', 'node:util', …(2) ] to deeply equal [ 'node:crypto', 'node:util', …(1) ]` |
| 2026-11-29 | G-02 补充 | 门禁新增「已退役同义名」规则：`isRecordValue` 再次定义时判红 | `scripts/gates/sage-architecture-rules.mjs` 的 `RETIRED_SYNONYMS` |
| 2026-11-29 | G-15 | `isIso` 7 → 1，`mintId` 5 → 1。第一次 `pnpm run gate` 64/65：单测段 `bundled-profile.spec.ts` 1 项失败（负载 24.68/12.84/11.12）；该 spec 单独运行 11/11 通过，原因未确认。负载回落后重跑 65/65，退出码 0 | [ADR-0552](../adr/ADR-0552.md)、[Note](../notes/implemented/architecture/2026-11-29-canonical-store-primitives.md) |
| 2026-11-29 | 合入活跃分支 | 合入 `1a3c6bb1` 后 `pnpm run gate` 64/65：`adr-note-links` 判红，原因是该提交的 ADR-0548 指向的 Note `2026-11-28-sanbao1-approval-persist-design-gap.md` 正文未回引 ADR-0548。该文件不属于本轮改动，本轮不修。其余 64 项通过 | 失败读数：`正文未引用 ADR-0548（由 docs/adr/ADR-0548.md 指向）` |
| 2026-11-29 | G-14 | 用户放开 security 内核对 `base/` 的 import 后重做：比较函数定义 15 → 1；单测 4111 项通过；`pnpm run gate` 64/65，唯一失败项是合入 `1a3c6bb1` 带来的 `adr-note-links`（同上一行） | [ADR-0553](../adr/ADR-0553.md)、[Note](../notes/implemented/architecture/2026-11-29-canonical-code-unit-ordering.md) |
| 2026-11-29 | G-13 | `assets/fonts/` 4 个文件入库；Note 的草稿链接改为行内代码。删除 worktree 里的草稿副本后 `docs-link-integrity` 通过；`pnpm run gate` 64/65，唯一失败项仍是 `1a3c6bb1` 带来的 `adr-note-links` | [ADR-0554](../adr/ADR-0554.md)、[Note](../notes/implemented/process/2026-11-29-clean-checkout-build-inputs.md) |
| 2026-11-29 | Sanbao#1（用户指令接管） | 合入活跃分支的暂停点 `61b5a1d4`，完成 ADR-0548 S1–S2：审批应答在父 attempt 活跃时可落盘；路由级复现由 `protected-effect-unavailable` 转为 `recorded`；`pnpm run gate` 65/65，退出码 0。S3 待用户签认；实机验证与 `gate:full` 未运行 | [ADR-0555](../adr/ADR-0555.md)、[实施记录](../notes/implemented/architecture/2026-11-29-session-op-recorded-implementation.md) |
| 2026-11-29 | 合入 | 治理分支在 `2a2cf347` fast-forward 合入活跃分支 `docs/billing-accounts-reuse-tickets-20261126`。此后每批在隔离 worktree 验证通过后再 fast-forward | `git merge --ff-only` |
| 2026-11-29 | G-10 | 9 个共用模块迁出界面目录，转发模块删除，main → renderer 的 import 为 0。`pnpm run gate` 两次均 64/65：`sage-shell-quality` 在负载 23.88 与 34.15 时各有不同 spec 失败；负载回落后 `test`（4124 项）与 `test:electron`（47 项）单独执行通过 | [ADR-0556](../adr/ADR-0556.md)、[Note](../notes/implemented/architecture/2026-11-29-shared-product-logic-out-of-ui.md) |
| 2026-11-29 | G-11 | 15 个模块族、143 个文件进子目录；12 处顶层枚举改为递归。`pnpm run gate` 64/65：单测段 1 项在负载 19 时失败，其余（含 `test:electron`）通过；该 spec 单独执行与整段 `pnpm run test` 重跑均通过（4124 项） | [ADR-0557](../adr/ADR-0557.md)、[Note](../notes/implemented/architecture/2026-11-29-module-family-subdirectories.md) |
| 2026-11-29 | G-10、G-11 复验 | 在 `754a44ef` 上重跑 `pnpm run gate`：65/65，objects 1283/1283，退出码 0。随后 fast-forward 活跃分支 | `ok 65/65 项通过（mode=quick…failed=0）` |
| 2026-11-29 | G-04（第一片） | `freezeDeep` 定义 14 → 1；`pnpm run gate` 65/65，退出码 0 | [ADR-0558](../adr/ADR-0558.md)、[Note](../notes/implemented/architecture/2026-11-29-canonical-deep-freeze.md) |
| 2026-11-29 | Sanbao#1 S3 | 用户签认后逐项核实：dispatch 步只能执行 9 个操作，其作用域全部已声明；S3 点名的操作不经 persist 步。S3 关闭，不执行；不变量写成用例 | [ADR-0559](../adr/ADR-0559.md) |
| 2026-11-29 | G-11 补漏 | 三个 publication 脚本的 9 处 `lib('main/…')` 路径随迁移修正；新增用例核对 `scripts/*.mjs` 引用的构建产物都有源文件 | `test/scripts-lib-imports.spec.ts` |
| 2026-11-29 | Sanbao#1 实机验证 | 真实回合里审批 pending 时应答返回 `recorded`，被批准的命令执行完成；事项事件流为 `attempt-started` → `session-op-recorded` → `attempt-succeeded` | [实施记录](../notes/implemented/architecture/2026-11-29-session-op-recorded-implementation.md) |
| 2026-11-29 | G-11b | 用户确认归属表后迁移 206 个文件；顶层源文件 `main/` 19、`desktop/` 14；`MODULE_ROSTERS` 进门禁并验证判红；脚本路径用例扩到探针与打包脚本；`pnpm run gate` 65/65，退出码 0 | [ADR-0560](../adr/ADR-0560.md)、[Note](../notes/implemented/architecture/2026-11-29-module-directories-and-roster.md) |
| 2026-11-29 | 外部资料读取 | 读取飞书根文档列出的六个本机目录；产出匹配方案、规格与 11 张票（draft，决策 D1–D8 待用户确认） | [匹配方案](2026-11-29-external-assets-integration-plan.md) |
| 2026-11-29 | G-05、G-15 | `sha256Hex` 命名定义 11 → 1；两个声明字段谓词 6 → 2；`pnpm run gate` 65/65，退出码 0 | [ADR-0561](../adr/ADR-0561.md) |
| 2026-11-29 | G-07 | `asAnswer` 12 → 1（`asBridgeAnswer`）；桥的类型离开 `workspace-adoption`；`pnpm run gate` 65/65，退出码 0 | [ADR-0562](../adr/ADR-0562.md) |
| 2026-11-29 | G-04 第二片 | `canonicalJson` 8 → 1（`base/canonical-json.ts`）；`base/` 规则收窄为只可 import 本层；`pnpm run gate` 65/65，退出码 0 | [ADR-0563](../adr/ADR-0563.md) |
| 2026-11-29 | G-06 第一片 | `timeoutSignal` 3 → 1、`identityRefusal` 7 → 1（`desktop/client/client-request.ts`）；`pnpm run gate` 65/65，退出码 0 | [ADR-0564](../adr/ADR-0564.md) |

| 2026-11-29 | G-06 余下 + G-04 片 | `nonEmpty` 9 → 1（`base/non-empty.ts`）；`hashUrn` 3 → 1（`security/hash-urn.ts`）；`pnpm run gate` 65/65，退出码 0 | [ADR-0565](../adr/ADR-0565.md) |
| 2026-11-29 | G-04 片 | `exactString` 10 → 1（`base/exact-string.ts`）；canonical 无默认长度上限，14 处调用补显式上限；`pnpm run gate` 65/65，退出码 0 | [ADR-0566](../adr/ADR-0566.md) |
| 2026-11-29 | G-04 片 | `exactTimestamp` 6 → 1、`parseTimestamp` 3 → 0（`base/exact-timestamp.ts`）；`digest`/`urn`/`urnDigest` 6 份异名副本归一到 `hashUrn`；等价性属性测试先行（3,569 条输入零分歧）；`pnpm run gate` 65/65，退出码 0 | [ADR-0567](../adr/ADR-0567.md) |
| 2026-11-29 | G-04 片 | `inspectPlainRecord` 9 → 1（`security/inspect-plain-record.ts`）；`pnpm run gate` 65/65，退出码 0 | [ADR-0568](../adr/ADR-0568.md) |
| 2026-11-29 | G-04 片 | `exactArray` 7 → 2（`security/exact-array.ts`；profile 副本为首条 `PRIMITIVE_EXCEPTIONS` 登记例外）；`pnpm run gate` 65/65，退出码 0 | [ADR-0569](../adr/ADR-0569.md) |
| 2026-11-30 | G-04 收官 | `exactRecord` 两族分置：族 A 8 → 1（`security/exact-record.ts`）；族 B/C 改名 `exactKeyRecord` 4 → 2（`security/exact-key-record.ts`，第二条登记例外）；新增 URN 语义同形扫描；`pnpm run gate` 65/65，objects 1297/1297，退出码 0 | [ADR-0570](../adr/ADR-0570.md) |
| 2026-11-30 | G-08 | 基座版本单一来源：package.json pin 为正本；`src/base/dsh-peer-version.ts` 镜像；copy 插值 6 处；生成器私有常量与生成文件再导出删除；新门禁 `base-version-single-source`（引入即抓 3 处真实违规，修复后转绿） | [ADR-0571](../adr/ADR-0571.md)、[Note](../notes/implemented/architecture/2026-11-30-base-version-single-source.md) |
| 2026-11-30 | G-09 第一子批 | canonical 迁到 `persistence/atomic-json-store.ts`；新增 `writeAtomicJson0600Fsync`；7 个文件、8 个写点迁移；粗特征手写原子写 35 → 28；`ATOMIC_WRITE_DEBT` 28 条进门禁。第一次 `pnpm run gate` 65/66（load 29.28 下 `business-matter-event-store-process` readiness 断言失败，因果未证实）；第二次 `pnpm run gate` 66/66，objects 1301/1301，退出码 0 | [ADR-0572](../adr/ADR-0572.md)、[Note](../notes/implemented/architecture/2026-11-30-atomic-json-write-single-source.md) |
| 2026-11-30 | G-12 初扫 | 完成环境变量与日志 30 分钟级变体扫描；扫描结果写入 §5c；未做迁移决策，未跑门禁 | 本文件 §5c |
| 2026-11-30 | G-09 AW-01 | 原子写债务方案、规格与票据落盘；28 个债务文件逐写点台账完成。读数：AW-02A 完整文件候选 9 个，plain JSON throw 1 个，sealed/pre-serialized/compact 混合 13 个，硬化写 2 个，raw/fsync/轮转混合 3 个。未改生产代码，未跑门禁 | §5b、[方案](2026-11-30-atomic-write-debt-plan.md)、[票据](2026-11-30-atomic-write-debt-tickets.md) |
| 2026-11-30 | G-09 AW-02A | plain JSON boolean-failure 族迁移完成：9 个文件、10 个写点并入 canonical；无尾换行收敛为 canonical 字节形状；`ATOMIC_WRITE_DEBT` 28→19；`pnpm run gate` 66/66、objects 1301/1301、退出码 0 | [ADR-0573](../adr/ADR-0573.md)、[Note](../notes/implemented/architecture/2026-11-30-atomic-write-plain-json-family.md) |
| 2026-11-30 | G-09 AW-02B | `session-channel.ts` session bindings 写点并入 canonical；原 throw 错误对象证实只在内部控制流出现；公开失败形状保持 `session-binding-outcome-unknown`；`ATOMIC_WRITE_DEBT` 19→18。第一次 `pnpm run gate` 65/66（高负载 readiness 抖动，因果未证实）；第二次 66/66、objects 1301/1301、退出码 0 | [ADR-0574](../adr/ADR-0574.md)、[Note](../notes/implemented/architecture/2026-11-30-atomic-write-session-bindings.md) |
| 2026-11-30 | G-16 | `main/index.ts` 1678 → 1615 行；attempt 裁决装配迁入 `createSessionAttemptAdjudication`；`app-service-wiring.spec.ts` 与 route-authority 自测的一处变异夹具改读迁移后的源码位置；机械迁移，未写 ADR。tsc 退出码 0；受影响 5 个 spec 155 项通过；route-authority 自测 69/69。`pnpm run gate` 65/66：`test:electron` 的 materialize 在外部 `du`/`bfs` 磁盘扫描（load 12.57）下超过 120 秒超时；同一 materialize 单独运行退出码 0、耗时 2 分 33 秒；与本批的因果未证实，整门禁复验见 G-09 后的 ADR-0576 行 | 本文件 §3 G-16 |
| 2026-11-30 | Sanbao#1 第二表现 | slash 命令 attempt 由自身持久化 `command/done` 闭合（方案 b）；Host 回传 `commandId` 并新增只读端点 `session/durable-command`；`isIdleFirstSend` 放行 context 占位；根因 Note 移入 `implemented/`。Red 后 Green：7 个 spec 295 项、6 个 spec 201 项通过；tsc 退出码 0；route-authority 自测 69/69；架构自测 25/25；`pnpm run gate` 66/66、objects 1303/1303、退出码 0（同时覆盖 G-16）；真机复验未运行 | [ADR-0576](../adr/ADR-0576.md)、[Note](../notes/implemented/architecture/2026-11-30-slash-command-attempt-closure.md) |
| 2026-11-30 | BR-66（根守卫 RG04） | 实施尝试未提交并已回退：守卫子类单测通过、Host 直接启动成功，但 `pnpm run gate` 65/66——`test:electron` 的 `desktop-experts-window.spec.ts` 探针超时；回退后同一 spec 通过。按票据停止条件停票，待裁决受保护集合是否排除 profile 等运行时自读路径。用户已裁决的全模式拒读语义保留在票据中 | [根归属票据 BR-66](2026-11-26-sage-root-ownership-tickets.md) |
| 2026-11-30 | BR-61 展开 | RG01、RG02、RG07–RG16 展开为 BR-67–BR-78（各票具名文件、最多 5 项任务、Red/Green、停止条件；依赖无环）；16 项 RG 全部 mapped，均未 verified；BR-03 直接依赖扩为 BR-54–78；BR-61 转 awaiting-signoff；准入门禁期望集合与 6 条负例锚点同批更新，自测 104/104，台账检查通过。三项裁决登记：Keychain 两项核对不存在（未删除）、维护入口 `root-migration.ts`、范围限定 macOS | [根归属票据 §3b](2026-11-26-sage-root-ownership-tickets.md) |
| 2026-11-30 | G-09 AW-03 | sealed/预序列化族归一完成（ADR-0577）：新增 `writeAtomicBytes0600` 逐字节 primitive；13 个文件迁移（false 族 6、undefined 族 3、throw 族 3、schedule-source 整文件 3 写点）；封缄求值保留在写失败折叠边界内（preferences blocker-file 用例证实的可观察行为）；schedule bindings 收敛 canonical 字节形状；`ATOMIC_WRITE_DEBT` 18→5。Red（迁移前字节形状失败）→ Green 106 项测试；tsc 退出码 0；架构自测 25/25 | [ADR-0577](../adr/ADR-0577.md)、[Note](../notes/implemented/architecture/2026-11-30-atomic-write-bytes-family.md) |
| 2026-11-30 | G-09 AW-04 | O_NOFOLLOW 硬化归一完成（ADR-0578）：canonical 统一 openSync O_NOFOLLOW；knowledge-store 3 写点字节逐字节相同迁移；trial-root-marker 登记永久例外（层规则成环风险 + base 零 IO 性质）；门禁新增 ATOMIC_WRITE_EXCEPTIONS；`ATOMIC_WRITE_DEBT` 5→3。tsc 退出码 0；53 项 knowledge 测试通过；架构自测 25/25；真实源树 0 违规 | [ADR-0578](../adr/ADR-0578.md)、[Note](../notes/implemented/architecture/2026-11-30-atomic-write-nofollow-hardening.md) |
| 2026-11-30 | G-09 AW-05 | 原子写债务清空（ADR-0579）：artifacts 2 写点、plugin-install 3 写点迁 canonical（同步孪生升 fsync）；commerce-session-bridge 登记永久例外（用户文件 mode 保留+不建父目录）；`ATOMIC_WRITE_DEBT` 清空、例外 2 项；补 artifact-symlink-refused 回归测试（原零覆盖）；两个 detector 盲点文件转 AW-06 输入。tsc 退出码 0；受影响 4 套件 71 项测试通过；架构自测 25/25；真实源树 0 违规 | [ADR-0579](../adr/ADR-0579.md)、[Note](../notes/implemented/architecture/2026-11-30-atomic-write-debt-closure.md) |
| 2026-11-30 | G-09 AW-06a | 数据文件路径收敛（ADR-0580）：56 个数据文件路径收敛 `persistence/data-files.ts`（94 处内联构造点迁移、残留 0）；门禁禁内联字面量（自测 26/26、真实树 500 文件 0 违规）；workspace-links 迁 canonical、generation-inputs 修 randomUUID tmp；AW-06 拆分 a/b，写者登记与冲突处置转 AW-06b。tsc 退出码 0；受影响 37 项测试通过 | [ADR-0580](../adr/ADR-0580.md)、[Note](../notes/implemented/architecture/2026-11-30-data-file-path-convergence.md) |
| 2026-11-30 | G-09 AW-06b | 唯一写者登记（ADR-0581）：56 键 DATA_FILE_WRITERS 登记（写者=写实现模块，五疑似冲突全部消解）；写者集封闭+UNENUMERATED 清单（AW-06c 遗留 10 模块）；门禁自测 31/31、真实树 0 violations。 |
| 2026-12-01 | G-09 AW-06c | 未枚举数据文件写者清零（[ADR-0582](../adr/ADR-0582.md)）：8 项静态路径入 `DATA_FILES`（56→64），新增 `SHARED_ROOT_FILE_WRITERS` 与 `DYNAMIC_OR_NON_DATA_ROOT_WRITERS`，清空 `UNENUMERATED_DATA_FILE_WRITERS`（10→0）。 | [ADR-0582](../adr/ADR-0582.md)、[Note](../notes/implemented/architecture/2026-12-01-unenumerated-data-file-writers-closure.md) |
| 2026-12-01 | N8 / G-12A | 运行面环境变量唯一账本 `base/env-registry.ts`（37 键）与门禁阻断未登记读取（零行为变化）；架构自测 33/33、tsc 与 quick gate 通过。 | [ADR-0583](../adr/ADR-0583.md)、[Note](../notes/implemented/architecture/2026-12-01-runtime-env-registry-gate.md) |
| 2026-12-01 | N8 / G-12B | 8 模块 probe/debug 日志归一 `base/probe-log.ts` 并进 `HOST_LIB_FILES`；架构自测 34/34、9 个单测文件 163/163、tsc 与 quick gate/full gate 验证（`N8` 全批收官）。 | [ADR-0584](../adr/ADR-0584.md)、[Note](../notes/implemented/architecture/2026-12-01-probe-debug-log-unification.md) |

## 5. 待确认

当前没有待用户决定的事项。

### 已决定（用户，2026-11-29）

- security 内核允许 import `../base/*.js`。G-04 与 G-14 继续（[ADR-0553](../adr/ADR-0553.md)）。
- G-10、G-11 等并行会话任务执行完成后再做。
- 治理分支等并行会话执行完成后再合入活跃分支。在那之前不推送、不合入。
- 并行会话已暂停，全权移交（同日稍后）：接管并完成 Sanbao#1；治理分支合入活跃分支；合入后立即执行 G-10 与 G-11。
- `assets/fonts/` 入库；指向未跟踪草稿的 Note 链接由本轮按推荐方案处置（G-13）。

### 合入时的固定动作

- ADR 编号：本轮最初用 ADR-0548–0551。活跃分支在 `1a3c6bb1` 占用了 ADR-0548，本轮已顺延并合入该提交。**2026-11-30 协调告知**：桌面全应用卖家语文案与视觉改造批占用 [ADR-0575](../adr/ADR-0575.md)（在 `MODULE_ROSTERS` 许可的 `desktop/ui/` 下新增 `copy-catalog.ts`，未改动 `main/` 与 `persistence/`）。后续治理批次（`G-09 AW-03–AW-06`、`G-12`）请从 `ADR-0576` 起顺延编号，`decisions.json` 用脚本重新生成。
- [ADR-0160](../adr/ADR-0160.md) D1 的约束写「不创建 worktree」。本轮按用户指令在隔离 worktree 执行；该约束是否仅限 BASE 重建批次，未确认。

## 5a. G-11b 结果

用户确认归属表后，迁移已完成（[ADR-0560](../adr/ADR-0560.md)）。逐文件归属表已删除：目录树是文件归属的唯一事实。模块职责见 [架构地图](../architecture.md) 第 3.1.1 节；顶层名单与模块目录名见 `scripts/gates/sage-architecture-rules.mjs` 的 `MODULE_ROSTERS`。

## 5b. G-09 变体扫描移交分析（2026-11-30，第一子批后更新）

任务两截：(1) 数据文件路径收敛到一个路径模块并登记唯一写者；(2) 手写原子写按语义分族并入 canonical。第 (1) 截仍未扫描。

### 第一子批后的当前读数

- canonical 唯一家：`apps/sage-shell/src/persistence/atomic-json-store.ts`（[ADR-0572](../adr/ADR-0572.md)）。
- `writeAtomicJson0600` 保持非 fsync；`writeAtomicJson0600Fsync` 是显式 fsync-before-rename 变体，父目录不 fsync。
- 基线 `HEAD` 用当前 detector 复核：粗特征手写原子写文件 35 个，不是移交初稿估算的「约 28 个」。
- 第一子批迁移 7 个文件、8 个写点。当前粗特征匹配文件 28 个，全部登记在 `ATOMIC_WRITE_DEBT`；名单外同形副本 0 个。
- `renameSync` 文件总数 40 → 34。余下 5 个非债务 rename 文件是 `main/authority/trial-mode.ts`、`main/extensions/skill-install.ts`、`main/matter/matter-workspace-links.ts`、`main/observability/run-telemetry.ts`、`main/shell/safe-mode.ts`；safe-mode 的残留 rename 是 backup，不是未迁移原子写。

### AW-01 逐写点台账（2026-11-30）

执行文档：[方案](2026-11-30-atomic-write-debt-plan.md)、[规格](../specs/2026-11-30-atomic-write-debt-spec.md)、[票据](2026-11-30-atomic-write-debt-tickets.md)。

术语缩写：`sealed Buffer` 指 `createDeviceSealer.seal(...)` 输出的 compact JSON envelope bytes；`pretty JSON` 指两格缩进且无末尾换行，除非另写；`wx/uuid` 指 uuid tmp、0600、排他创建；`false` / `undefined` / `throw` 指写失败形状。

汇总读数：

- AW-02A 完整文件候选 9 个：plain JSON、boolean-failure、迁移后无 detector 残留。
- plain JSON throw 1 个：`main/session/session-channel.ts`。
- sealed / pre-serialized / compact 混合 13 个。
- `O_NOFOLLOW` 硬化写 2 个。
- raw / fsync / 轮转混合 3 个。
- 9 + 1 + 13 + 2 + 3 = 28，覆盖全部债务文件。

| 文件 | 写点事实 | 错误、硬化与额外 rename | detector 残留 | 处置 |
| --- | --- | --- | --- | --- |
| `main/authority/approval-grants.ts` | 1×sealed Buffer，compact，无尾换行 | false；wx/uuid | 迁移后无 | AW-03 |
| `main/authority/organization-policy-reconcile.ts` | 1×预序列化 pretty JSON text + `\n` | throw 原错误；wx/uuid；读路径 `O_NOFOLLOW`，写路径无 | 迁移后无 | AW-03；需 text primitive 与错误对象决策 |
| `main/commerce/commerce-session-bridge.ts` | 1×raw utf8 proposedText；保留已有非零 mode，否则 0600；另有 canonical JSON store | 领域失败 `writeback-io-failed`；wx/uuid；corrupt backup 在 canonical store 读侧 | 是：raw 写仍在 | AW-05；raw/mode-preserving 变体，不归 JSON primitive |
| `main/domain/automation-store.ts` | 1×sealed Buffer，compact，无尾换行 | false；wx/uuid | 迁移后无 | AW-03 |
| `main/domain/schedule-source.ts` | 3 个写点：1×compact JSON bindings；2×sealed Buffer state | bindings false；state 一个 false、一个 void swallow；wx/uuid | 是：只迁 JSON 后 sealed 写仍在 | AW-03 整文件处置；不进 AW-02A |
| `main/domain/ticket-store.ts` | 1×sealed Buffer，compact，无尾换行 | false；wx/uuid | 迁移后无 | AW-03 |
| `main/domain/watch-source.ts` | 1×sealed Buffer，compact，无尾换行 | false；wx/uuid | 迁移后无 | AW-03 |
| `main/extensions/extensions.ts` | 2×pretty JSON，无尾换行 | false；wx/uuid | 迁移后无 | AW-02A |
| `main/extensions/mcp.ts` | 1×pretty JSON，无尾换行 | false；wx/uuid | 迁移后无 | AW-02A |
| `main/extensions/plugin-install.ts` | 2×pretty JSON patch 写：async fsync、sync 非 fsync；另 1×log tail raw 轮转 + append | false；async 写 handle.sync；wx/uuid；log 轮转无 `wx` | 是：轮转写仍在 | AW-05 整文件处置；需先决定同一 patch 文件双耐久形状 |
| `main/knowledge/knowledge-store.ts` | 3×pretty JSON + `\n`，`openSync`/`O_NOFOLLOW` | 三个写点分别为 throw、领域 unavailable、false；无 fsync | 迁移后无 | AW-04 |
| `main/matter/acceptance-store.ts` | 1×sealed Buffer，compact，无尾换行 | false；wx/uuid | 迁移后无 | AW-03 |
| `main/matter/artifacts.ts` | 1×registry pretty JSON；1×artifact raw utf8 Buffer | registry false；restore 领域失败；目标 symlink refusal；corrupt backup | 是：raw Buffer 写仍在 | AW-05 整文件处置；registry 是 AW-02 形状但不部分迁移 |
| `main/matter/draft-store.ts` | 1×sealed Buffer draft 写；另有 device-key 直接写，无 tmp/rename | draft write throw；key write throw；wx/uuid | 原子写迁移后无；key 直接写不是 detector 写点 | AW-03；key 直接写在 AW-05/AW-06 登记为 out-of-scope 或单独处置 |
| `main/matter/matter-admin.ts` | 1×pretty JSON，无尾换行 | false；wx/uuid；corrupt backup | 迁移后无 | AW-02A |
| `main/notification/notification-store.ts` | 1×sealed Buffer，compact，无尾换行 | false；wx/uuid | 迁移后无 | AW-03 |
| `main/session/feedback.ts` | 1×pretty JSON，无尾换行 | false；wx/uuid；corrupt backup | 迁移后无 | AW-02A |
| `main/session/input-selections.ts` | 1×pretty JSON，无尾换行 | false；wx/uuid；corrupt backup | 迁移后无 | AW-02A |
| `main/session/message-flags.ts` | 1×pretty JSON，无尾换行 | false；wx/uuid；corrupt backup | 迁移后无 | AW-02A |
| `main/session/pending-inputs.ts` | 1×sealed Buffer，compact，无尾换行 | throw；wx/uuid | 迁移后无 | AW-03；需错误对象决策 |
| `main/session/plans.ts` | 1×pretty JSON，无尾换行 | false；wx/uuid；corrupt backup | 迁移后无 | AW-02A |
| `main/session/session-channel.ts` | 1×pretty JSON，无尾换行，默认 utf8 | throw 原错误；wx/uuid | 迁移后无 | AW-02B completed（ADR-0574）：原错误对象只在内部控制流出现 |
| `main/session/session-edits.ts` | 1×pretty JSON，无尾换行 | false；wx/uuid；corrupt backup | 迁移后无 | AW-02A |
| `main/session/side-chats.ts` | 1×pretty JSON，无尾换行，默认 utf8 | false；wx/uuid | 迁移后无 | AW-02A |
| `main/settings/preferences.ts` | 1×sealed Buffer，compact，无尾换行 | undefined；wx/uuid；corrupt backup | 迁移后无 | AW-03 |
| `main/settings/settings.ts` | 1×sealed Buffer，compact，无尾换行 | undefined；wx/uuid | 迁移后无 | AW-03 |
| `main/workspace/workspace-mutations.ts` | 1×sealed Buffer，compact，无尾换行 | undefined；wx/uuid | 迁移后无 | AW-03 |
| `profile/trial-root-marker.ts` | 1×pretty JSON + `\n`，`openSync`/`O_NOFOLLOW` | throw；无 fsync；受 `profile` 层 import 规则限制 | 迁移后无 | AW-04；需层规则或例外决策 |

### AW-01 后的执行结论

1. AW-02 先只做 9 个完整文件候选：`extensions.ts`、`mcp.ts`、`matter-admin.ts`、`feedback.ts`、`input-selections.ts`、`message-flags.ts`、`plans.ts`、`session-edits.ts`、`side-chats.ts`。
2. `session-channel.ts` 不进 AW-02A。它是唯一的 plain JSON throw 写点。它进入 AW-02B 或保留手写，直到错误对象语义有证据。
3. `artifacts.ts` 与 `plugin-install.ts` 不做部分迁移。它们由 AW-05 整文件收口。
4. `schedule-source.ts` 不做部分迁移。它由 AW-03 整文件收口。
5. `createDeviceSealer` 输出是 compact JSON envelope bytes。AW-03 的自然候选是 bytes/text 级原子写 primitive，而不是把 sealed bytes 当 JSON value。
6. `plugin-install.ts` 同一 patch 文件同时存在 async fsync 写与 sync 非 fsync 写。AW-05 必须先决定这是有意双耐久还是漂移。
7. `commerce-session-bridge.ts` 的 raw writeback 保留目标文件 mode。它不是 0600 JSON store，不能并入现行 canonical。

### AW-02A 结果（2026-11-30，ADR-0573）

- 已迁移 9 个文件、10 个写点：`extensions.ts`（2）、`mcp.ts`、`matter-admin.ts`、`feedback.ts`、`input-selections.ts`、`message-flags.ts`、`plans.ts`、`session-edits.ts`、`side-chats.ts`。
- canonical 末尾换行是本族唯一字节形状；下一次写入的精确文件字节有意改变，JSON.parse 语义不变。
- `mcp.ts` 的 no-op 比较与 generation remint `patchBytes` 现在使用同一 canonical 字节形状。
- `ATOMIC_WRITE_DEBT` 当前 19 个文件；名单外同形副本 0 个。
- `session-channel.ts` 留在 AW-02B；`artifacts.ts`、`plugin-install.ts`、`schedule-source.ts` 不做部分迁移。

### AW-02B 结果（2026-11-30，ADR-0574）

- `main/session/session-channel.ts` 的 session bindings 写点已迁移到 `writeAtomicJson0600`。
- 原 throw 错误对象只在本地 `writeBinding` 的内部控制流出现；两个调用点都折叠为 `session-binding-outcome-unknown`。
- 公开 send/read/stop/resume/queue 错误形状不变。
- `sessions/bindings.json` 在下一次写入时获得 canonical 末尾换行；JSON.parse 语义不变。
- `ATOMIC_WRITE_DEBT` 当前 18 个文件；名单外同形副本 0 个。
- AW-02 系列闭合；AW-03–AW-06 未完成。

### AW-03 结果（2026-11-30，ADR-0577）

- 新增 `writeAtomicBytes0600`：与 JSON 变体同一原子机械，逐字节写入、不重序列化、不加末尾换行。
- 13 个文件迁移完成：false 族 6 个、undefined 族 3 个、throw 族 3 个、schedule-source 整文件 3 写点。
- 封缄求值保留在写失败折叠边界内；throw 族维持抛出契约（原 fs 错误对象三处均证实不可观察）。
- schedule-source bindings 收敛 canonical 字节形状（pretty + 末尾换行）；sealed 写字节不变。
- `ATOMIC_WRITE_DEBT` 当前 5 个文件：commerce-session-bridge、plugin-install、artifacts（AW-05），knowledge-store、trial-root-marker（AW-04）。
- draft-store 的 device-key 直接写不是原子写点，留 AW-05/AW-06 登记处置。

### AW-04 结果（2026-11-30，ADR-0578）

- canonical 统一 O_NOFOLLOW 硬化：两条耐久路径均经 `openSync(O_NOFOLLOW)` 建临时文件，字节与失败语义不变。
- knowledge-store 3 写点迁入 `writeAtomicJson0600`，字节逐字节相同；手写实现 writeSync 失败不清理 tmp 的隐性缺陷随之消失。
- trial-root-marker 登记永久例外（`ATOMIC_WRITE_EXCEPTIONS`）：层规则下 canonical 不可达，marker 是安全关键启动工件。
- `ATOMIC_WRITE_DEBT` 当前 3 个文件：commerce-session-bridge、plugin-install、artifacts，全部归 AW-05。

## 5c. G-12 环境变量与日志变体初扫（2026-11-30）

扫描面：`apps/sage-shell/src` 的 `.ts/.tsx/.cts` 与 `scripts/` 的 `.js/.mjs/.ts`。扫描剥掉行注释与块注释后按词法计数。结果是变体地图，不是语义证明；数组 key、动态 key 与测试 fixture 会低估或放大计数。

### 环境变量读数

- 运行面直接 `process.env`：16 个文件、33 处。11 处是整表传递、复制或动态使用；22 处是命名读取。
- 运行面直接命名读取只有 9 个名字：`SAGE_DISPATCH_PROBE` ×7、`SAGE_PREPARE_DEBUG` ×6、`CREDENTIAL_SEAM_PROBE` ×2、`SAGE_ROOT` ×2，`SAGE_CREDENTIAL_PROBE`、`SAGE_DEVTOOLS`、`SAGE_TURN_CLOSE_DEBUG`、`DSH_TELEMETRY_DISABLED`、`NODE_ENV` 各 ×1。
- 运行面注入 env 读取至少覆盖 7 个文件、19 个实际名字：OIDC 6 个 `SAGE_OIDC_*`；trial 的 `SAGE_TRIAL_MODE`/`SAGE_TRIAL_WORKSPACE`；fixture 的 `SAGE_FIXTURE_PROJECTION`/`SAGE_FIXTURE_STAGE`；`SAGE_SANBAO_SURFACE`/`SAGE_SANBAO_SURFACE_ROOT`；`SAGE_SKIP_LOGIN_SHELL`；`SAGE_NODE_BINARY`；`PATH`/`SHELL`；`DSH_HOME`/`DSH_PERMISSION_MODE`/`ELECTRON_RUN_AS_NODE`。
- `main/shell/system-proxy.ts` 还读取 6 个 proxy key（大小写两族 `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY`）。数组查表形式不在上一条计数内。
- `main/runtime/runtime.ts` 是安全边界，不是普通读取点：它复制 ambient env 时剔除 `NODE_OPTIONS`、`LUTE_SHELL_*`、`SAGE_*` 与 ambient `DSH_HOME`，再写入 Host 子进程专用的 `PATH`、`ELECTRON_RUN_AS_NODE`、可选 `DSH_PERMISSION_MODE` 与 Sage-owned `DSH_HOME`。G-12 不得把这个 scrub 契约合并成普通“读取模块”。
- `scripts/` 是独立面：非测试脚本 16 个文件、31 处 `process.env`；测试与 fixture 另有 8 个文件、28 处。Feishu 同步、acceptance、脚本运行器、witness/attestation 与可视化比对的配置语义不同，不能和运行面共用一个未经切分的读取模块。

### 日志读数

- 运行面 `console.*`：10 个文件、18 处（`error` 15、`log` 2、`warn` 1）。
- 运行面 `process.stdout/stderr.write`：8 个文件、26 处（stdout 17、stderr 9）。
- `scripts/` 非测试文件：`console.*` 10 个文件、31 处；`process.stdout/stderr.write` 22 个文件、108 处。许多 stdout 是 CLI 正输出，不是日志。
- 运行面形态分五类：
  1. probe/debug：`SAGE_DISPATCH_PROBE`、`SAGE_PREPARE_DEBUG`、credential probe、`SAGE_TURN_CLOSE_DEBUG` 背后的 `console.error/log`。
  2. 启动/运行操作员消息：`main/index.ts`、`host/index.ts`、`main-boot-resilience.ts`、`main-session-satellites.ts`、`profile/bundled-profile.ts` 的 stdout/stderr。
  3. 已注入的 `writeLog` 接缝：`main/shell/window-recovery.ts` 与 `main/shell/startup-failure.ts`，由 `main/index.ts`/`main-boot-resilience.ts` 接到 stderr。
  4. renderer 单点 `console.warn`：`session-card-registry.tsx`。
  5. 非日志 stdout：`main/commerce-mcp-server.ts` 的 stdout 是 JSON-RPC 协议帧；scripts 的 stdout 多数是 CLI 输出。两者禁止并入“日志接口”。

### 建议切批

1. 先做 env 账本：登记每个 key 的读取层、默认值、解析器、是否秘密、是否传入 Host、是否被 scrub。此批只建账本和门禁，不改行为。
2. 再迁运行面命名配置读取：probe/debug、`SAGE_ROOT`、`SAGE_DEVTOOLS`、fixture、trial、OIDC 分组处理；整表传递与 Host 环境构造单独决策。
3. 再迁 probe/debug 日志：统一 probe 命名、输出流与开关读取，不碰启动操作员消息。
4. 最后评估操作员消息接口：区分 stdout 正输出、stderr 诊断、GUI 应用日志与 JSON-RPC 协议帧。scripts 是否纳入同一接口在此批单独决策。

G-12 当前只完成扫描。没有迁移决策。没有 ADR。

## 6. 执行环境说明

隔离 worktree 需要的本机输入均未入库，且不随提交：`vendor/dsh-desktop`、`vendor/sanbao-prototype`（符号链接到主检出）、`assets/fonts/`、`drafts/design/session-directions-2026-11-20.html`、`apps/sage-shell/node_modules`、`apps/sage-shell/seed/node_modules`、Electron 二进制。
