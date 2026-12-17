# SemVer 2.0.0 单一事实源收敛与 6/6 Electron `materialize` 探针预算完备守卫

- 关联 ADR：[ADR-0686](../../../adr/ADR-0686.md)
- 日期：2026-12-18

## Problem

第 51 周 `PMQA` 审查登记了两项可机械收敛的非阻塞结构债（`PMQA-NB-01` 与 `PMQA-NB-02`）：
1. **SemVer 双实现分叉（`PMQA-NB-02` / `P-07`）**：`scripts/gates/gate-bundle-footprint.mjs` 独立维护了一套 `parseSemver` 与 `isStrictlyOlderSemver`，与 `apps/sage-shell/src/base/semver.ts` 构成第二份事实家，且门禁侧副本未做 `Number.isSafeInteger` 越界拒绝，遇到超过 `Number.MAX_SAFE_INTEGER` 的畸形版本号会发生浮点舍入漂移。
2. **Electron `materialize` 探针预算阶梯未全集闭合（`PMQA-NB-01` / `P-97`）**：`apps/sage-shell/test/probe-exit.spec.ts` 的 `P-97` AST 预算守卫仅覆盖 3 套探针，其余 3 套在 `vitest.electron.config.ts` 并发运行且执行 `materialize` 的真实 Electron 探针（`desktop-first-run`、`all-pages-sweep`、`excel-diff-real`）仍存在内层顺序步骤总和大于 `WATCHDOG_MS`、`did-finish-load` 无界等待、内联多秒魔法数、`guardProbeStdio()` 置于异步入口之后或缺少 `--sage-probe-root` 孤儿根标签等问题，且缺少对未来新增第 7 套 `materialize` 探针的完备性闭锁。

## Decision

1. **SemVer 2.0.0 单一事实源（`D1`）**：保持 `apps/sage-shell/src/base/semver.ts` 零外部依赖、零 `node:*` 导入且仅使用 Node `>=22.19.0` 原生可擦除 TypeScript 语法；在不改变默认 `parseSemVer` / `compareSemVer` 对 `trim()` 与可选 `[vV]` 前缀向后兼容性的前提下，新增 `ParseSemVerOptions.canonical`（拒绝首尾空白与 `[vV]` 前缀）与永不抛错的 `isStrictlyOlderCanonicalSemVer(older: unknown, newer: unknown): boolean`。删除 `scripts/gates/gate-bundle-footprint.mjs` 本地 SemVer 解析比较实现，改为直接原生 ESM 导入并重导出 `isStrictlyOlderCanonicalSemVer as isStrictlyOlderSemver`。
2. **补齐其余 3 套 `materialize` 探针单调预算阶梯与退出卫生（`D2`）**：在 `desktop-first-run`、`all-pages-sweep`、`excel-diff-real` 三套 spec 与 probe 中统一提取模块顶层步骤预算常量、有界化 `did-finish-load`（含超时清理 listener）、对齐 `materialize` 失败诊断（`status`/`signal`/`error`）、补齐 `--sage-probe-root` 参数、在 `all-pages-sweep-probe.mjs` 顶层前置 `guardProbeStdio()` 与防重入 `FORCE_EXIT_MS` 退出保险，使全部顺序步骤满足 `stepSumMs < BASE_WATCHDOG_MS`、`BASE_WATCHDOG_MS + FORCE_EXIT_MS < KILLER_TIMEOUT_MS`、`MATERIALIZE_TIMEOUT_MS + KILLER_TIMEOUT_MS < TEST_TIMEOUT_MS < 1_200_000`。
3. **6/6 全集 AST 守卫与完备性闭锁（`D3`）**：将 `all-pages-sweep-probe.mjs` 与 `excel-diff-real-probe.mjs` 纳入 `probe-exit.spec.ts` 的 `PROBES`、`GUARDED_PROBES` 与 `--sage-probe-root` 检查；将 `P-97` AST 预算与函数内 `> 1024` 字面量禁令扩展至全部 6/6 套探针（含 `SWEEP_PAGE_COUNT === surfaceContract.sweepPages.length` 对账），并新增扫描 `ELECTRON_SPECS` 中所有含 `function materialize(` 文件的双向完备性断言。

## Alternatives considered

- 在 `scripts/` 下另建一份纯 `.mjs` SemVer 模块供 `apps/sage-shell` 反向引用：否决；会打破 `apps/sage-shell/tsconfig.json` 的 `rootDir: "src"` 编译边界。本仓 `engines.node` 已锁定 `^22.19.0 || >=24.0.0`，宿主 Node 原生支持擦除式 `.ts` ESM 导入，直接以 `apps/sage-shell/src/base/semver.ts` 为唯一事实家最简单且零构建耦合。
- 通过关闭 `vitest.electron.config.ts` 的 `fileParallelism` 缓解探针超时：否决；违反 `P-97` 红线，会掩盖内层预算倒挂并显著拉长门禁耗时。

## Consequences

- 全仓 SemVer 2.0.0 解析与比较收敛至唯一事实源 `apps/sage-shell/src/base/semver.ts`，既有运行时调用方保持 100% 兼容，门禁侧自动继承 `Number.isSafeInteger` 与严格预发布标识校验。
- `ELECTRON_SPECS` 全部 6/6 套 `materialize` 探针均受 `probe-exit.spec.ts` 退出链、根进程标签与单调预算阶梯 AST 守卫约束；未来新增任何含 `function materialize(` 的 Electron 探针若未登记预算阶梯将在单元门禁段直接判红。
