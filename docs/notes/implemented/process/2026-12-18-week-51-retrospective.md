---
title: Sage 第 51 周执行回顾：门禁全绿收口、GAP-01 修复与首批 Wave-1 DEV-00 准入（W51-T13）
doc_type: note
module: sage-shell
topic: week-51-retrospective
status: stable
created: 2026-12-18
updated: 2026-12-18
owner: self
source: human+ai
---

# Sage 第 51 周执行回顾（W51-T13）

- 关联计划：[第 51 周方案](../../../plans/2026-12-17-sage-week-51-first-batch-and-defect-closure-plan.md)、[第 51 周原子执行票据](../../../plans/2026-12-17-sage-week-51-execution-tickets.md)、[第 52 周执行计划](../../../plans/2026-12-25-sage-week-52-execution-plan.md)
- 受控决策：[ADR-0679](../../../adr/ADR-0679.md)、[ADR-0680](../../../adr/ADR-0680.md)、[ADR-0681](../../../adr/ADR-0681.md)、[ADR-0682](../../../adr/ADR-0682.md)、[ADR-0683](../../../adr/ADR-0683.md)、[ADR-0684](../../../adr/ADR-0684.md)、[ADR-0685](../../../adr/ADR-0685.md)

## Problem

第 51 周启动前，`main` 存在四项 P0 风险与七项文档/契约漂移：

1. 已双公证发布的 `release/0.2.11`（含 `desktop.store` 可选权限与 [ADR-0679](../../../adr/ADR-0679.md)/[ADR-0680](../../../adr/ADR-0680.md)）及 `origin/fix/store-p0` 未合回 `main`。
2. `pnpm run gate` 因 `sage-shell-quality`（`P-94` 并发安装缓存删除竞态、测试夹具墙钟依赖与探针多层超时预算倒挂）持续判红。
3. 事项领域存在 `GAP-01`（`CON-06`）：交付物验收 `accepted` 直接将 `conclusion` 置为 `'completed'`，混淆修订级交付闭锁与事项级经营结果。
4. PRD 首批 Wave-1 工作包尚未建立 `DEV-00` 逐包准入档案，桌面静态 Store fallback 目录仍自报数值占位价。

## Decision

1. 按 [第 51 周原子执行票据](../../../plans/2026-12-17-sage-week-51-execution-tickets.md) 逐票完成 `W51-T01`～`W51-T13`：先合回 `release/0.2.11` 与 `origin/fix/store-p0`，补齐 `ADR-0681`～`ADR-0685`，建立 14 份 `DEV-00` 准入档案（13 份 Wave-1 + 1 份 Wave-2 `WP-D03-02`）。
2. 仅对已获准入签认且无外部许可依赖的 3 个自有代码包执行编码与测试交付：`WP-D03-01`（`W51-T07` 账本契约映射与同 `eventId` 异 payload 反例）、`WP-D03-02`（`W51-T08/T09` 交付验收与事项结果复核分离）、`WP-D04-05`（`W51-T10` 渲染级卖家命名隔离测试），并收口 Store 桌面多个人账户拒绝与静态目录去数值价格（`W51-T12`）。
3. 将门禁排查中复现的 4 类故障转化为可执行测试、门禁修复与 [复发故障总账](../../../pitfalls-playbook.md) 的 `P-94`（更新已落地机制）、`P-96`、`P-97`、`P-98`，保持 `fileParallelism: true`（`maxWorkers=4`）不降级。

## Alternatives considered

| 方案 | 结论 |
| --- | --- |
| 关闭 `vitest.electron.config.ts` 的 `fileParallelism` 换取门禁变绿 | 否决：掩盖共享缓存删除竞态与探针预算倒挂，违反 [P-94 票据](../../../plans/2026-12-16-materialize-install-cache-concurrency-ticket.md) 红线。 |
| 手工删除 `packaging-sage/release/latest-mac.json` 绕过 `bundle-footprint` 版本报错 | 否决：破坏本机 `0.2.10` 历史归档且下次跨工作树升版必复发；改为在采集层严格核验前序归档字节哈希与当期无本地构建条件（`P-98`）。 |
| 本周直接编码未获 `DEV-00` 签认的其余 11 个 Wave-1 包 | 否决：违反 [ADR-0681](../../../adr/ADR-0681.md) D2 启动门约束。 |

## Consequences

- `pnpm run gate`（`77/77`）与 `CI=1 pnpm run gate:full`（`78/78`）在本周交付代码树上全部 `EXIT=0` 通过。
- 领域投影中 `conclusion === 'completed'` 已彻底移除；旧 `v1` 验收事项只读投影为 `legacy-delivery-accepted`，新 `v2` 事件对 `<= 0.2.11` 旧版本 fail-closed（`unsupported-schema`）。
- 11 份未签认的 Wave-1 `DEV-00` 档案停留在规格草案态，编码排入第 52 周及后续波次。

---

## 1. 时间窗与提交足迹（Window & Footprint）

建立窗口命令：

```bash
git log --since="2026-12-16" --pretty=format:'%h|%ad|%an|%s' --date=short
```

第 51 周执行批次覆盖 2026-12-17 至 2026-12-18 凌晨落地于 `main` 的提交链（基线 `9405110be` 之后）：

- **已获用户授权并推送 `origin/main`（截至 `86d6776a4`）**：
  - `00ddd1da6`：`W51-T01` 合入 `release/0.2.11`（含 `ADR-0679`、`ADR-0680` 与 `desktop.store` 可选权限）。
  - `9e28943e1`、`6fee29f13`：`W51-T02` 提交 seed LibreOfficeKit 瘦身，转正 `ADR-0681`/`ADR-0682` 并补号 `ADR-0683`～`ADR-0685`。
  - `a6e0f83dc`：`W51-T04` 消除路由分母硬编码漂移并校准 `AGENTS.md` 数据根守卫现状表述。
  - `189835b30`：`W51-T05` 建立 `DEV-00` 模板与首批 3 份档案（`WP-D03-01`、`WP-D03-02`、`WP-D04-05`）。
  - `1fddbb4bd`：`W51-T12` 前半合入 `origin/fix/store-p0`（`006cb3bfd`、`10ac43f5f`、`1ff9e3148`，作者 `LL`）。
  - `86d6776a4`：记录第 51 周阶段执行进度。
- **本机 `main` 已提交、待用户批准推送（`86d6776a4..HEAD`）**：
  - `1ca3d993c`：登记经用户转达的李梁对 `WP-D03-01`、`WP-D03-02`、`WP-D04-05` 三份档案的准入编码 `PASS`。
  - `b7bd78cc6`：`W51-T11` 在周方案附录 A 增补需回写 `Sage-Native-soul` 的更正反馈清单。
  - `1a5f40d89`：`W51-T12` 后半拒绝多个人计费账户静默首项回退并去除静态目录数值价格。
  - `c07a115af`：`W51-T07` 新增 `WP-D03-01` 账本 `EX-12` 契约映射与同 `eventId` 异 payload 反例测试。
  - `a4a6d8cf0`：`W51-T10` 新增 `WP-D04-05` 卖家可见内部编号渲染级隔离测试。
  - `1fc258967`：`W51-T08` + `W51-T09` 实现 `WP-D03-02` 交付验收与事项经营结果复核分离（`ADR-0682`）。
  - `f754a1145`：`W51-T06` 补齐其余 11 份 Wave-1 `DEV-00` 准入档案。
  - `a3b915bb3`、`3bbf6d9f0`、`652b7b8b5`：`W51-T03` 墓碑式缓存驱逐、全仓测试夹具固定 `mtime`、Electron 探针预算阶梯对齐与跨工作树前序更新源归档判定。
  - `2909cd733`：`W51-T13` 落盘本回顾、第 52 周计划与票据收口状态。
  - 本提交：按 Kander `PMQA` 审查加固三项守卫（`PMQA-001` SemVer 2.0.0 严格前序归档序、`PMQA-002` 三套 Electron 探针全顺序步骤预算阶梯与 `probe-exit.spec.ts` AST 守卫、`PMQA-003` 卖家内部编号边界匹配与嵌入文案阳性对照）并重跑 `pnpm run gate` `77/77` 全绿。

## 2. 实测运行态读数（Verified Live State）

全部代码验证均在最终代码提交 `652b7b8b52c4b26a3dc23fbdae074644afbfe133`（或同代码树 `3bbf6d9f0`）上经官方入口实跑取得：

| 检查命令 | 提交 | 实测结果 | 存档日志 / 备注 |
| --- | --- | --- | --- |
| `CI=1 pnpm run gate:full` | `652b7b8b5` | `EXIT=0`；`78/78` 项通过（`objects: 1346/1346, skipped=0, failed=0`，耗时 `11m50s`；含 `sage-idle-render` 60s `productFrames=0`） | `tmp/outputs/w51-t13-gate-full-final.log`、`tmp/outputs/eval-gate-full.json` |
| `pnpm run gate` | `3bbf6d9f0` | `EXIT=0`；`77/77` 项通过（`objects: 1345/1345, skipped=0, failed=0`，开始至结束峰值 load `36.99`） | `tmp/outputs/w51-t03-gate-quick-pass.log` |
| `cd apps/sage-shell && pnpm run test:electron`（连续 2 轮，`maxWorkers=4`） | `a3b915bb3` | 第 1 轮 `EXIT=0`（`13/13` 文件，`48 passed \| 1 skipped`，`219.59s`，`windowAppearMs=57310`）；第 2 轮 `EXIT=0`（`13/13` 文件，`48 passed \| 1 skipped`，`190.20s`，`windowAppearMs=82847`） | `tmp/outputs/w51-t03-test-electron-pass1.log`、`tmp/outputs/w51-t03-test-electron-pass2.log` |
| `kander check delivery --base 86d6776a4 --json` | `652b7b8b5` | `EXIT=0`；`status: "pass"`，`diff_check: pass`，`added_over_limit: []`，`crossed_limit: []` | 零空白/冲突诊断，零文件跨越 1000 行阈值 |
| 测试文件清点（`apps/sage-shell/test/**/*.spec.ts*`） | `652b7b8b5` | 共 `619` 个 spec 文件（含 `13` 个 `ELECTRON_SPECS` 与 `606` 个单元/渲染 spec） | 本周新增 4 个契约/回归 spec，删除 1 个零调用死桥 spec |

## 3. 跨会话故障挖掘与已落地机械守卫（Pitfalls & Guards）

从前序会话及子代理执行记录中提取原始故障引文，按根因归并为 5 项机械守卫：

1. **绕过官方 Electron 测试入口导致 `node:sqlite` 假红（`P-93` 复发）**
   - 原始记录（`W51-T12` 子代理汇报）：`test/na11-mgt-advisory.spec.tsx 和 test/product-app/desktop-wave-s5c2-settings-enterprise.spec.tsx 报 Cannot bundle Node.js built-in "node:sqlite"`。
   - 根因：直接调用宿主 Node 下的裸 `vitest` 而非 `apps/sage-shell/scripts/test.mjs`（`ELECTRON_RUN_AS_NODE=1` + Electron `43.3.0`）。
   - 处置：全流程定向验证统一走 `node scripts/test.mjs run`，并在 `gate:sage-shell-quality` 全量单元段验证 `0` 失败。
2. **并行测试共用安装缓存被直接 `rm` 删空（`P-94`）**
   - 原始记录（前序门禁复跑）：`session-control-real.spec.ts:70 报 materialize failed (status=null)`。
   - 机械守卫：[apps/sage-shell/src/profile/materialize.ts](../../../../apps/sage-shell/src/profile/materialize.ts) 新增 `evictDefaultInstallCacheEntry`（先原子 `rename` 到 `.tombstone-<uuid>` 再递归删除）+ [apps/sage-shell/test/materialize.spec.ts](../../../../apps/sage-shell/test/materialize.spec.ts) 并发读者不观测半删树与只读 `cacheRoot` 降级用例（变异自测恢复直接删除即判红）。冷热缓存对照验证了 `D-9`：T02 改 seed lockfile 后首轮 4 个 worker 同时缓存未命中跑 `pnpm install` 将 load 推至 `37.54`，但墓碑删除下 `status=null` 仍为 `0` 次。
3. **测试夹具 `zipSync` 隐含墙钟时间戳（`P-96` / `D-10`）**
   - 原始记录（前序第 2 次门禁）：`单元测试 excel-diff-engine.spec.ts:240 失败（load 29.77）`。
   - 机械守卫：[apps/sage-shell/test/excel-diff-engine.spec.ts](../../../../apps/sage-shell/test/excel-diff-engine.spec.ts) 新增 `vi.setSystemTime` 跨 3 秒字节相等断言，全仓 7 处测试夹具 `zipSync` 统一固定 `mtime: new Date('2026-01-01T00:00:00Z')`，登记 `P-96`。
4. **并发套件与内层探针 / 双启复合用例超时预算倒挂（`P-97`）**
   - 原始记录（本轮 `test:electron` 与 `gate:full` 取证）：`expected 'Error: the Sage window did not appear' to be null`（`maxWorkers=4` 下 `windowAppearMs` 实测达 `82847ms`，越过旧 `60000ms` 上限）；以及 `CI=1` 串行低负载下 `desktop-send` 进入 `accepted` 后 `60s` 回合结算轮询叠加前置启动越过 `120000ms` watchdog。
   - 机械守卫：对齐 [session-control-real-probe.mjs](../../../../apps/sage-shell/test/support/session-control-real-probe.mjs)、[desktop-send-probe.mjs](../../../../apps/sage-shell/test/support/desktop-send-probe.mjs) 与 [zero-telemetry-cold-start.spec.ts](../../../../apps/sage-shell/test/zero-telemetry-cold-start.spec.ts)（正反例拆为独立 `it`）的 `TEST_TIMEOUT_MS > MATERIALIZE_TIMEOUT_MS + KILLER_TIMEOUT_MS`、`KILLER_TIMEOUT_MS > BASE_WATCHDOG_MS + FORCE_EXIT_MS`、`BASE_WATCHDOG_MS > 全部顺序步骤预算总和` 严格单调阶梯，并在 [probe-exit.spec.ts](../../../../apps/sage-shell/test/probe-exit.spec.ts) 增加 AST 常量阶梯守卫，登记 `P-97`。
5. **跨工作树升版合入后 gitignored 上一代本地 `latest-mac.json` 假红（`P-98`）**
   - 原始记录（本轮首跑 `pnpm run gate`）：`latest-mac.json version "0.2.10" != product.json "0.2.11"`。
   - 机械守卫：[scripts/gates/gate-bundle-footprint.mjs](../../../../scripts/gates/gate-bundle-footprint.mjs) 新增 `resolveLocalUpdateFeedFacts` 与 `isStrictlyOlderSemver`（仅在磁盘 `latest-mac.json` 版本在 SemVer 2.0.0 下严格早于 `product.json`、无当期本地 `.zip`/`staging` 且前序 `.zip` 字节 SHA-256 自洽时识别为前序本地归档并写入 `note`，未来版本或失配一律 fail-closed 判红）+ [scripts/gates/gate-bundle-footprint.test.mjs](../../../../scripts/gates/gate-bundle-footprint.test.mjs) 正反自测，登记 `P-98`。

## 4. 未完成与待决事项盘点（Unfinished Inventory）

对照权威台账 [第 51 周原子执行票据](../../../plans/2026-12-17-sage-week-51-execution-tickets.md) 与 [DEV-00 索引](../../../evidence/dev-00/README.md)，按阻塞类别逐项归档：

1. **已完成编码与门禁验证、待人工交付复核签认（Done & Gate-Verified, Awaiting Human Post-Delivery Sign-Off）**
   - `WP-D03-01`（`W51-T07`）、`WP-D03-02`（`W51-T08/T09`）、`WP-D04-05`（`W51-T10`）：三份档案已获李梁准入编码 `PASS`（经用户转达口头同意）；按 [ADR-0681](../../../adr/ADR-0681.md) D2「制作与独立验收不得为同一人或同一会话」，编码交付成果保留给李梁独立复核签认。（`LL` 编写的 `origin/fix/store-p0` 三个提交已按用户授权由独立 AI 会话逐行审 diff 验收通过；原 `REFUSAL_TITLE` 原型键查找 P3 已在 `1a5f40d89` 改为 `Object.hasOwn` 一并消除）。
2. **待人工决策 / 签认（Blocked on Decision / Sign-Off）**
   - 本地 `main` 新增提交推送 `origin/main`：等用户审阅 diff 与提交列表后批准执行 `git push origin main`。
   - 11 份新增 Wave-1 `DEV-00` 档案（`WP-D01-01`、`WP-D01-02`、`WP-D01-03`、`WP-D01-06`、`WP-D03-05`、`WP-D04-04`、`WP-D06-01`、`WP-D06-02`、`WP-D08-01`、`WP-D08-10`、`WP-D10-01`）：当前为 `待签` 草案，需李梁签认 `PASS` 后才可进入后续波次编码。
   - `W51-T11`（周方案附录 A）：6 条 PRD 源仓更正清单是否转交 `Sage-Native-soul` 由用户裁定。
3. **待上游外部输入（Blocked on Missing Input）**
   - `WP-D04-04`：需 PRD 源仓 `Sage-Native-soul`（@ `3b25af8`）正式冻结 `SCN-001`～`SCN-020` 到 10 类 / 52 细分的映射数据。
   - `BR-03` / `BR-54` / `BR-56` / `BR-59`：仍缺签名 App 跨主体全矩阵实证，按 [BR-54–60 收口记录](../security/2026-12-15-o01-o10-layered-criteria-and-br54-60-closure.md) 保持 `blocked`。
4. **按包级依赖排入下周及后续波次（Scheduled Next Wave）**
   - 第 52 周计划承接：`WP-D08-10`、`WP-D03-07`、`WP-D03-11`、`WP-D03-03`（观察期与未结义务）、Store 桌面会话级显式账户选择 UI 与 `origin/feat/store-workflows` 能力逐项核对（见 [第 52 周执行计划](../../../plans/2026-12-25-sage-week-52-execution-plan.md)）。
   - `WP-ST-DISCOVERY`：依赖 `Sage-2.0` 只读目录投影 API（S-19）先上线。

## 5. 下一批首动作与验证命令（Next-Batch First Action）

第 52 周首个动作（`W52-T01` 前置）：送审 `WP-D08-10`、`WP-D08-01` 的既有 `DEV-00` 档案并为 `WP-D03-03`、`WP-D03-07`、`WP-D03-11` 起草 `DEV-00` 档案提交李梁签认。首条校验命令：

```bash
node scripts/gate.mjs --scope sage --mode quick
```

详细排期与票据拆分见 [第 52 周执行计划](../../../plans/2026-12-25-sage-week-52-execution-plan.md)。

## 6. 显式未执行与未检查边界（Skipped / Not Checked）

- **未打包 / 未签名 / 未公证**：本周未运行 `packaging-sage/` 构建新安装包；主工作树 `packaging-sage/staging/` 与 `packaging-sage/release/` 仍保留 `0.2.10` 本地历史归档，首个包含 [ADR-0682](../../../adr/ADR-0682.md) `v2` 事件的发布批次须在发版说明中写明对 `<= 0.2.11` 的降级不可读边界。
- **未连接真实商家与生产云写接口**：全部测试均在临时 `0700` 隔离根与合成 fixture 下执行，未触碰用户日常数据根 `~/Library/Application Support/Sage`，费用发生为 `0`。
- **未修改同级兄弟仓库**：未对 `Sage-Native-soul` 或 `Sage-2.0` 执行任何写入。
