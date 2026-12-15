---
title: R-01 回归排查：上一轮的 168 个测试失败是测量假象
doc_type: architecture
module: sage-shell
topic: r01-regression-triage-official-entrypoint
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
source: human+ai
---

# R-01 回归排查：上一轮的 168 个测试失败是测量假象

- 相关：[禁用态单一来源记录](../surface/2026-12-16-stitch-27-disabled-state-single-source.md)（同批 T-07 改动）
- 同族前科：[复发故障总账](../../../pitfalls-playbook.md) P-02（仪器假绿）、P-93（仪器用错入口）、P-94（并行测试共用安装缓存）
- 执行方式：用户 2026-12-16 明确「不建看板，直接执行」；本仓无 Kander 看板，故未建票，改为在仓内留痕本篇。

## Problem

T-07（默认主题禁用态按 Stitch 2.7 回归实色 `raised`/`faint`）改动后跑全量单元测试，得到：

```
Test Files  25 failed | 575 passed (600)
     Tests  168 failed | 5312 passed | 1 skipped (5481)
```

失败文件集中在调用 `openBusinessMatterEventStore` 的 spec，错误签名是 `The BusinessMatter store requires Electron 43.3.0 / Node 24.18.1.`。看上去像 T-07 引入了大面积回归——但 T-07 只改了两个色值。

## Decision

1. **D1（先查环境，再谈缺陷）**：冻结环境读数（commit / branch / Node / pnpm / Electron / OS / CPU），用**官方入口**重跑，取完整失败名单，再逐项分类。
2. **D2（结论只由官方入口产出）**：确认 `apps/sage-shell/scripts/test.mjs` 是唯一能产出测试结论的入口后，所有「是否通过」的判断只采信它；裸 `vitest` 的读数降级为探索信号。
3. **D3（不改产品代码，不动 `.gitignore`，不碰 `worktrees/`）**：用户明确「不加 ignore」。本票不改 `.gitignore`，不触碰 `worktrees/w1-1-store-scope`（它由用户的另一条工作线创建于 2026-12-16 01:42:51）。
4. **D4（electron 段的并发失败只留痕，不在本地修）**：`materialize.js` 的共享安装缓存竞态属真实产品代码的并发安全设计问题，修改需单独决策与 Red/Green 证据；本轮只如实记录读数与根因。

## Evidence

### 环境（2026-12-16 02:06）

| 项 | 值 |
| --- | --- |
| HEAD | `897ff48e70b5171616633aff0e6b1c12f26ff368` |
| branch | `main` |
| Node | v22.22.0 |
| pnpm | 11.8.0 |
| Electron（依赖） | 43.3.0 |
| macOS | 26.5.2 |

### 对照实验

| 测量方式 | 结果 |
| --- | --- |
| `./node_modules/.bin/vitest run --config vitest.config.ts`（上一轮我用的） | 25 failed / 575 passed 文件；168 failed 测试 |
| **官方入口** `pnpm run test` | **600/600 文件通过；5493 passed / 1 skipped；0 失败**（113.93s） |

### 根因

官方入口用 **Electron 43.3.0 的可执行文件**以 `ELECTRON_RUN_AS_NODE=1` 拉起 vitest，所以：

- `process.versions.electron === '43.3.0'`
- `process.versions.node === '24.18.1'`（Electron 43 内置）

实测：`ELECTRON_RUN_AS_NODE=1 <electron 43.3.0 二进制> -e "..."` → `electron= 43.3.0 node= 24.18.1`。

而 `apps/sage-shell/src/persistence/business-matter-event-store.ts:1390` 的 `assertPinnedRuntime()` 硬要求这两个值同时成立，否则抛 `capability-unavailable`。裸 `vitest` 跑在宿主 Node 上，`process.versions.electron` 为 `undefined` → 守卫必然抛错 → **19 个触及该守卫的 spec 全军覆没**（17 个直接调用 `openBusinessMatterEventStore`，另 2 个间接引用该模块）。

**仓库声明的 `engines.node` 是 `^22.19.0 || >=24.0.0`，CI 固定 `NODE_VERSION: '22.19.0'`——两者不矛盾**：CI 的 Node 22 只是启动器，vitest 实际跑在 Electron 43.3.0 的 Node 24.18.1 里。

### electron 段（`pnpm run test:electron`）

| 运行 | 结果 |
| --- | --- |
| 全量 13 spec 并行 | 4 failed / 9 passed；4 个全为 `materialize failed (status=null)` |
| 同样 4 个并行（复跑） | **1 failed / 3 passed**；`excel-diff-real`/`desktop-first-run`/`zero-telemetry-cold-start` 通过（105.5s / 111.7s / 202.5s），`session-control-real` 失败且错误签名**不同**：`the Sage window did not appear`（materialize 已成功，真实应用启动后窗口未出现，157s） |
| `excel-diff-real` 单跑 | **1 passed / 46.7s / EXIT=0** |
| `session-control-real` 单跑 | **1 passed / 80.3s / EXIT=0**（`booted:true`） |

**结论：两类不同的失败，都是并发/负载相关的偶发，不是确定性缺陷。** 两个被怀疑的 spec 单跑均绿。

两类失败都**非稳定复现**，且与 T-07 无因果关系：13 个 electron spec **零处**引用色值或禁用态（`grep` 实测 `sage-disabled|#edf2f8|#b9c5d1|#f4f0e8|#656058` 全为 0 命中）。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 把 `materialize.js` 的共享缓存加进程锁 / 改成原子 rename | 否决在本轮做。它是真实产品代码的并发安全设计，改动需单独决策与 Red/Green 证据；且该失败非稳定复现，本轮没有稳定复现就不能改生产代码。已留痕 P-94。 |
| 关闭 electron 段的 `fileParallelism` | 否决。会显著拉长门禁时长（该段本已占门禁预算大头），且掩盖竞态而不是修它。 |
| 把 `assertPinnedRuntime` 放宽成「非 Electron 环境也放行」 | 否决。那是把测试便利写进生产守卫，破坏「该存储只在 pin 过的运行时可用」这条真实契约。 |
| 改 `engines.node` 或 CI 的 Node 版本去迁就断言 | 否决。断言要求的是 Electron 内置的 Node 24.18.1，不是启动器的 Node 版本；改它们对问题无效。 |
| 顺手修 `.gitignore` 让 `worktrees/` 不再污染 `git status` | 否决。用户 2026-12-16 明确「不加 ignore」。 |

## Consequences

- **结论：T-07 未引入任何回归。** 单元段官方入口 600/600 通过；T-07 的变更已实证到达渲染层（`renderSageStyleTokenCss()` 产出的 fashion-editorial 块含 `#f4f0e8` / `#656058`，且不含旧冷蓝 `#edf2f8`；`desktop-document.ts` 的 CSS 拼接顺序是 base 在前、overlay 在后）。
- 新增 [P-93](../../../pitfalls-playbook.md)（仪器用错入口 → 168 个测试假红）与 [P-94](../../../pitfalls-playbook.md)（并行测试共用安装缓存 → `status=null`）两条复发条目，均按「记录读数，不冒充已拦住」写。
- `gate:pitfalls-playbook`、`gate:docs-link-integrity`、`gate:craft-27` 三条门禁在改动后直跑 PASS。
- **仍然欠账**：P-94 的并发竞态未修（属 `materialize.js`），只留痕；其余 4 套主题的 Stitch 对齐与旧 Figma 锚退役未做。

## 附：本次排查自身的两处操作错误（如实记录）

1. **绕过官方入口**：最初直接跑 `./node_modules/.bin/vitest`，得到 168 个假红。已记 P-93。
2. **后台进程编排错误**：第一次跑 electron 段时用了 `&` 后台启动，但父 shell 随工具调用结束而退出，子进程被连带杀掉——日志停在 `RUN` 且无 `EXIT=`。当时一度像「electron 段卡死」，实为自杀式编排。已改用 daemon 方式重跑。教训：**长任务的「看起来没输出」有多种成因，判定卡死前必须先确认进程是否还在**（`pgrep`），不能只看日志。
