---
title: Sage 第 51 周原子执行票据（W51-T01 至 W51-T13，to-ticket）
doc_type: workflow
module: sage-shell
topic: week-51-execution-tickets
status: implemented
created: 2026-12-17
updated: 2026-12-18
owner: self
source: human+ai
---

# Sage 第 51 周原子执行票据（to-ticket）

- **受控决策**：[ADR-0681](../adr/ADR-0681.md)、[ADR-0682](../adr/ADR-0682.md)
- **周计划**：[第 51 周方案](2026-12-17-sage-week-51-first-batch-and-defect-closure-plan.md)
- **技术规格**：[to-spec](../specs/2026-12-17-sage-first-batch-wave1-kernel-and-scope-spec.md)
- **责任**：制作 周健；独立验收 李梁（D-64）。制作与验收不得为同一人或同一会话。
- **通用准则**：
  1. 每张票按顺序执行：先写失败用例（Red）→ 最小实现（Green）→ 变异自测（把修复改回旧行为必须判红）→ 定向测试 + `pnpm typecheck` → `pnpm run gate` → 单票单提交。
  2. 不接受口头验收。未运行的命令写「未运行」。
  3. 不改 `vendor/`、DSH pin、`persistence/business-matter-event-store.ts` 的 SQL 表结构。
  4. 推送 `origin`、发布、改共享文档前，先展示 diff 与命令，等用户批准。
  5. 只用合成 fixture。不连真实商家，不动用户日常数据根，费用上限 0。

---

## 总览

| 票据 | 日期 | 级别 | 主题 | 依赖 | 关闭缺陷 / 包 |
| --- | --- | --- | --- | --- | --- |
| W51-T01 | 12-18 | P0 | `release/0.2.11` 回流 `main` | — | D-2 |
| W51-T02 | 12-18 | P1 | 提交 seed 瘦身 WIP、对账 ADR 号位并转正 ADR-0681/0682 | T01 | D-6、D-11 |
| W51-T03 | 12-18～12-21 | P0 | 门禁转绿：P-94 修复、时钟依赖 fixture 修复与高负载超时取证 | T02 | D-1、D-9、D-10 |
| W51-T04 | 12-21 | P1 | 文档漂移归零（路由计数、数据根守卫、BR 台账） | T01 | D-4、D-5 |
| W51-T05 | 12-21 | P1 | DEV-00 档案模板与目录 | — | 启动门 1–6 |
| W51-T06 | 12-22 | P1 | 13 份 Wave-1 DEV-00 档案 | T05 | GAP-17、GAP-19 |
| W51-T07 | 12-22 | P1 | WP-D03-01 账本契约证据 | T05 | WP-D03-01 |
| W51-T08 | 12-23 | P0 | WP-D03-02 领域与 codec：交付验收与事项结果分离 | T07、决策 2 | D-3、GAP-01 |
| W51-T09 | 12-23 | P0 | WP-D03-02 投影与旧测试迁移 | T08 | D-3 |
| W51-T10 | 12-24 | P1 | WP-D04-05 渲染级命名隔离反例 | T05 | WP-D04-05 |
| W51-T11 | 12-24 | P1 | PRD 源仓更正反馈清单 | T04 | CON-05 等 |
| W51-T12 | 12-24 | P1 | Store 桌面：合入 `origin/fix/store-p0` 并去除自报价格 | T01、决策 4 | D-7、D-8 |
| W51-T13 | 12-24 | P0 | 联合验收、`gate:full` 与下周计划 | 全部 | 完成定义 §8 |

## 执行进度（2026-12-18 收口）

| 票据 | 状态 | 证据 |
| --- | --- | --- |
| T01 | 完成（已推送 `origin/main`） | 合并提交 `00ddd1da6`；`main..release/0.2.11` 为空；`test:packaging-sage` 纯契约 16/21 PASS；`tsc` EXIT=0 |
| T02 | 完成（已推送 `origin/main`） | WIP 提交 `9e28943e1`；ADR-0681～0685 登记于 `6fee29f13`；4 项文档门禁通过；定向测试 19/19 |
| T03 | 完成（本地已提交，待批准推送） | `a3b915bb3`、`3bbf6d9f0`、`652b7b8b5` 及 `PMQA` 复审加固提交；`P-94` 墓碑驱逐、`D-10` 全仓测试 `zipSync` 固定 `mtime`（`P-96`）、探针全步骤预算阶梯与 `probe-exit.spec.ts` AST 守卫（`P-97`）、SemVer 2.0.0 严格前序本地更新源归档核验（`P-98`）；`test:electron` 连续多轮 `13/13` EXIT=0；`pnpm run gate` `77/77` EXIT=0 |
| T04 | 完成（已推送 `origin/main`） | `a6e0f83dc`；初稿「BR 台账过期」经核对不成立，已更正 |
| T05 | 完成（准入签认已提交，待批准推送） | 模板与首 3 份档案 `189835b30`；李梁准入编码 PASS 登记于 `1ca3d993c` |
| T06 | 完成（本地已提交，待批准推送） | `f754a1145` 补齐其余 11 份 Wave-1 `DEV-00` 档案（索引共 14 份）；11 份新草案为 `待签` |
| T07 | 完成（本地已提交，待批准推送） | `c07a115af` 新增 `test/business-matter-ledger-prd-contract.spec.ts`（6/6 通过，codec `duplicate-event-id` 变异自测判红通过） |
| T08、T09 | 完成（本地已提交，待批准推送） | `1fc258967` 实现 [ADR-0682](../adr/ADR-0682.md) D1–D5（`GAP01-R1`～`R7` 8/8 红→绿→变异通过；7 套关联测试 158/158 通过；零 `conclusion = 'completed'` 残留） |
| T10 | 完成（本地已提交，待批准推送） | `a4a6d8cf0` 及 `PMQA` 复审加固提交新增 `test/product-app/seller-internal-id-isolation.spec.tsx`（编号边界匹配 + `BUSINESS_FOCUS_AREAS` 目录校验，4/4 含独立与嵌入文案/属性阳性对照通过） |
| T11 | 完成（本地已提交，待批准推送） | `b7bd78cc6` 写入周方案附录 A（6 项回写 `Sage-Native-soul` 更正清单） |
| T12 | 完成（合并已推送，余项待批准推送） | `1fddbb4bd` 合入 `origin/fix/store-p0`（独立审 diff 验收通过）；`1a5f40d89` 多个人账户返回 `store-account-selection-required`、静态目录去数值价格并通过变异自测与 `ui-terminology` 门禁 |
| T13 | 完成（本地已提交，待批准推送） | `CI=1 pnpm run gate:full` 在 `652b7b8b5` 上 `78/78` EXIT=0（`tmp/outputs/w51-t13-gate-full-final.log`）；[第 51 周执行回顾](../notes/implemented/process/2026-12-18-week-51-retrospective.md) 与 [第 52 周执行计划](2026-12-25-sage-week-52-execution-plan.md) 已落盘；本仓新编码交付待李梁做交付后独立复核 |

---

## W51-T01 · `release/0.2.11` 回流 `main`

- **问题**：`release/0.2.11` 已双公证发布，但 6 个提交不在 `main`（`8d86ba1ec`、`d1c41d6c7`、`0b8be0969`、`0eafcc38f`、`d18dde67f`、`3df57d332`）。`main` 的 `packaging-sage/product.json:5` 仍是 `0.2.10`。下次从 `main` 打包会版本回退并丢失 `desktop.store` 可选权限。
- **步骤**：
  1. 先把未提交的 12 个 WIP 文件暂存到独立分支 `wip/seed-libreoffice-slimming`（`git switch -c` + 提交），保持 `main` 工作树干净。不使用 `git stash`。
  2. 在 `main` 执行 `git merge --no-ff release/0.2.11`。合并前已实测 `git merge-tree --write-tree main release/0.2.11` 无冲突。
  3. 核对：`product.json` 为 `0.2.11/1`；`docs/adr/ADR-0679.md`、`ADR-0680.md` 存在；`docs/adr/decisions.json` 由 `node scripts/gates/adr-agent-records.mjs --write` 重新生成后无差异。
  4. 跑 `pnpm run test:packaging-sage` 与 `pnpm run gate`。
  5. 展示 `git log --oneline origin/main..main` 与 `git push origin main` 命令，等用户批准后推送。
- **验收**：`git log main..release/0.2.11` 为空；上述两条命令 EXIT=0（`gate` 的 electron 段若因 T03 仍红，记录读数，不阻塞本票合并）。
- **回退**：`git reset --hard ORIG_HEAD`（仅在未推送前）。

## W51-T02 · 提交 seed 瘦身 WIP 并对账 ADR 号位

- **问题**：WIP Note `docs/notes/implemented/packaging/2026-12-17-seed-profile-libreoffice-slimming.md` 写「0680 起补号」，但 ADR-0680 已被 `release/0.2.11` 占用。线上视觉权威 Note（`docs/notes/implemented/surface/2026-12-16-stitch-online-visual-authority.md`）同样欠号。
- **号位裁定**（决策 5）：ADR-0681、ADR-0682 由本周计划使用；线上视觉权威补号 ADR-0683；seed 瘦身补号 ADR-0684。
- **执行中追加**（2026-12-17）：核对发现第三笔欠账——[T-10 Note](../notes/implemented/surface/2026-12-16-stitch-t10-contract-status-acceptance.md) 让 ADR-0379 D3 转为 superseded，同样在等新号。按决策 5「顺延」原则补号 [ADR-0685](../adr/ADR-0685.md)；0683/0684 的分配不变。
- **步骤**：
  1. 把 `wip/seed-libreoffice-slimming` 变基到 T01 之后的 `main`。
  2. 把 `docs/plans/../adr/ADR-0681.md`、`ADR-0682.draft.md` 移入 `docs/adr/ADR-0681.md`、`ADR-0682.md`：删除顶部「草案存放位置」提示；把 `../../adr/` 前缀改回同目录链接；把 `ADR-0679` 纯文本改为链接；同步修改周方案、to-spec、本票据与两篇 Note 中指向草案的链接。
  3. 写 ADR-0683、ADR-0684（含「## 机器可读决策」块），更新两篇补号 Note 顶部的号位提示；在 `docs/adr/README.md` 登记 0681～0684 四行。
  4. `node scripts/gates/adr-agent-records.mjs --write`。
  5. 按 WIP Note D4 复核重录结果：干净 0700 根 `materialize` 不报 digest 失配。
- **验收**：`adr-index`、`adr-note-links`、`adr-agent-records`、`docs-link-integrity` 四项门禁通过；`pnpm vitest run test/session-prompt-compatibility.spec.ts test/skeleton.spec.ts` 通过。

## W51-T03 · 门禁转绿：P-94 修复与高负载超时取证

- **问题**：`pnpm run gate` 76/77，唯一红项 `sage-shell-quality`。复跑 `test:electron`（2026-12-17 22:22，开始 load 11.18，结束 load 31.99）：
  - `session-control-real.spec.ts:70` 报 `materialize failed (status=null)`。与 P-94 签名一致。
  - `zero-telemetry-cold-start.spec.ts:124` 240 秒超时。
- **范围**：
  1. 执行既有票据 [P-94](2026-12-16-materialize-install-cache-concurrency-ticket.md) 全部判据（Red 并发用例 → 修复 → 变异 → 缓存不可用仍正确）。推荐修法 1「墓碑式删除」，理由：改动最小、原子 rename 已有先例。
  2. 新开子项：高负载超时取证。读数必须同时记录并发度、load、内存，并区分「信号杀」「非零退出」「超时」三类。不得把关闭 `fileParallelism` 当修法。
  3. 验证 §3 D-9 的假设：在 T02 提交前后各跑一次，比较缓存未命中数。
  4. D-10：`test/excel-diff-engine.spec.ts` 的 `workbook()` 给 `zipSync` 传固定 `mtime`（例如 `new Date('2026-01-01T00:00:00Z')`）。Red：先写一条用例，在两次 `draftBytes()` 之间用 `vi.setSystemTime` 推进 3 秒，断言两次字节相等，修复前必红。全仓检索其他未固定 `mtime` 的 `zipSync` / `zip(` 测试 fixture 一并修复，并在 `docs/pitfalls-playbook.md` 登记「测试 fixture 隐含墙钟」一条。
- **验收**：`pnpm run test:electron` 连续 2 次 EXIT=0，日志存 `tmp/outputs/`；`pnpm run gate` EXIT=0。
- **阻塞处理**：若超时类故障在低负载下不复现，记录读数并在 `docs/pitfalls-playbook.md` 补一条 P 编号，不以「重跑就绿」结案。

## W51-T04 · 文档漂移归零

- **问题**：
  1. `docs/architecture.md:37` 写 91 条路由；`scripts/gates/sage-route-authority.mjs:25` 为 106。
  2. `AGENTS.md:51` 写数据根「守卫未实现」；实测 `root-boot-controller.ts:169-178` 已有启动期属主封印校验。
  3. ~~BR 台账状态过期~~：**执行中核对不成立**。台账与 `docs/notes/implemented/security/2026-12-15-o01-o10-layered-criteria-and-br54-60-closure.md` 逐条一致；BR-66/69/70 等按 Note 明确保持 `blocked`。不改台账。
- **步骤**：
  1. `architecture.md` 改为引用源码常量，不写死数字（P-07：一条事实一个家）。
  2. `AGENTS.md` 表述改为「守卫已有实施切片，签名 App 全矩阵验收未闭合（BR-03 blocked）」，并链接 BR-54–60 收口 Note。
- **验收**：`docs-link-integrity` 通过；`rg -n "91 条" docs/architecture.md` 无结果。

## W51-T05 · DEV-00 档案模板与目录

- **交付**：`docs/evidence/dev-00/README.md`（模板，字段见 to-spec §5）。
- **验收**：模板经李梁确认字段齐全。

## W51-T06 · 13 份 Wave-1 DEV-00 档案

- **范围**：WP-D01-01、D01-02、D01-03、D01-06、D08-01、D03-01、D03-05、D06-01、D06-02、D04-04、D04-05、D08-10、D10-01。
- **要求**：
  1. 每份写现有实现 file:line（以 to-spec §5.1 为起点，逐条复核）。
  2. 依赖数组不得留空；无依赖须写「已核：无接口 / 数据 / 权限依赖」并给出检索依据（GAP-19）。
  3. WP-D01-06 写明 clean-room 声明：不读取、不复制 BOS `SRC-015`（D-63）。
  4. WP-D04-04 写明 SCN-001～020 数据须从 PRD 源仓 `3b25af8` 冻结后才可编码。
- **验收**：13 份提交；D03-01、D03-02（随 T08）、D04-05 三份获李梁 PASS。

## W51-T07 · WP-D03-01 账本契约证据

- **规格**：to-spec §1。
- **允许修改**：`[新增] apps/sage-shell/test/business-matter-ledger-prd-contract.spec.ts`。
- **验收**：to-spec §1.3 命令通过；变异自测记录。

## W51-T08 · WP-D03-02 领域与 codec

- **前置**：用户确认决策 2（ADR-0682）；T07 档案 PASS。
- **规格**：to-spec §2.2–§2.4。
- **允许修改**：
  - `apps/sage-shell/src/domain/business-matter.ts`
  - `apps/sage-shell/src/domain/business-matter-codec.ts`
  - `[新增] apps/sage-shell/test/business-matter-outcome-review.spec.ts`
- **顺序**：先写 GAP01-R1～R7 全部判红 → 改类型与事件 → 改 codec → 转绿 → 变异。
- **验收**：to-spec §2.7 第一条命令通过。

## W51-T09 · WP-D03-02 投影与旧测试迁移

- **规格**：to-spec §2.5–§2.6。
- **允许修改**：
  - `apps/sage-shell/src/product/view-state.ts`
  - `apps/sage-shell/src/main/matter/matter-admin.ts`（只改 JSDoc）
  - 删除 `conclusionOfMatterTerminal` 与 `test/business-matter-conclusion.spec.ts` 对应用例
  - 6 个测试文件中的 `'completed'` 断言改为 `'delivery-accepted'`
- **验收**：`pnpm typecheck`；`pnpm run test` 全部文件通过；`rg -n "conclusion = 'completed'" apps/sage-shell/src` 无结果。

## W51-T10 · WP-D04-05 渲染级命名隔离

- **规格**：to-spec §3。
- **允许修改**：`[新增] apps/sage-shell/test/product-app/seller-internal-id-isolation.spec.tsx`。
- **验收**：用例通过；正对照判红。

## W51-T11 · PRD 源仓更正反馈清单

- **交付**：在本周方案文档附录或独立 Note 中列出需回写 `Sage-Native-soul` 的更正：CON-05 路由数 106；数据根守卫现状；GAP-08 中「105 条路由」同步。
- **边界**：不修改 `Sage-Native-soul` 仓。由用户决定是否转交。

## W51-T12 · Store 桌面：合入已有账户修复并去除自报价格

- **前置**：T01 完成（ADR-0679 在 `main` 生效）；用户确认决策 4。
- **规格**：to-spec §4。
- **步骤**：
  1. 展示 `git log main..origin/fix/store-p0`（3 个提交）与 diff，等用户批准后 `git merge --no-ff origin/fix/store-p0`。合入前已实测无冲突。
  2. 按 to-spec §4.1 复核三点；缺「多个 personal 账户」用例则补。
  3. D-8：按 to-spec §4.2 去除静态目录数值价格。
  4. 记录 `origin/feat/store-workflows` 已可见（`e9f9e6865`，3 个提交），按 `ADR-0679` D3 只作能力参考、不直接合并；在下周计划中安排逐项核对。
- **允许修改**：
  - `apps/sage-shell/src/product/app/desktop/extensions/store-workflow-catalog.ts`
  - `apps/sage-shell/test/desktop-store-client.spec.ts`（仅补用例）
  - `[新增] apps/sage-shell/test/store-workflow-catalog-fallback.spec.ts`
- **独立验收**：`10ac43f5f` 等提交作者为 `LL`。若为李梁本人，该部分由用户另指验收人。
- **验收**：to-spec §4.3 命令通过；`ui-terminology` 门禁通过。

## W51-T13 · 联合验收与下周计划

- **步骤**：
  1. `CI=1 pnpm run gate:full`，日志存档。
  2. 李梁按 DEV-00 档案与票据逐项独立复核，结论写入各档案「签认」节。
  3. 用 week-retro 方式写本周回顾，列出未完成项与原因。
  4. 起草下周计划：WP-D03-07、D03-11、D08-10 实现，D03-03 观察期与未结义务，Store 账户显式选择 UI。
- **验收**：`gate:full` EXIT=0；回顾与下周计划落盘。
