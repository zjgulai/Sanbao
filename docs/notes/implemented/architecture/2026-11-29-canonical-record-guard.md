---
title: isRecord 规范实现归一记录
doc_type: architecture
module: sage-shell
topic: canonical-record-guard
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# isRecord 规范实现归一记录

- 决策：[ADR-0550](../../../adr/ADR-0550.md)
- 前序：[ADR-0549](../../../adr/ADR-0549.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)

## Problem

`apps/sage-shell/src` 有 114 处记录守卫定义（`isRecord` 111、`isRecordValue` 3），分布在 113 个文件。112 处语义相同，写法有 5 种文本变体与 3 种返回类型；`protocol.ts` 的 1 处不排除数组。没有归属模块可以 import，所以每个新文件再复制一份。

## Decision

1. 新建 `src/base/record.ts`，放唯一定义。
2. 用文本迁移删除 113 个文件的本地定义并加 import；import 插在文件开头的 import 段末尾，文件没有开头 import 段时插在文件头注释之后。
3. 原先经 `session-parse.ts`、`session.ts`、`protected-effect-admission.ts` 再导出的入口全部取消，调用方直接 import `base/record.ts`。
4. `protocol.ts` 改用同一定义；`host/session-page.ts` 的两处 symbol 索引改为 `Reflect.get`。
5. 门禁登记 `isRecord → base/record.ts`。
6. `HOST_LIB_FILES` 加入 `base/record.js`；门禁新增 Host 运行时闭包规则。
7. 门禁新增已退役同义名规则，`isRecordValue` 为首条；没有这条规则时，并入的同义名可以无读数地回来。

## Alternatives considered

- **保留现状**：没有判据发现语义分叉。
- **每层一个共享定义**：仍有 9 个答案位置。
- **放宽规范返回类型**：只为 1 个调用方。
- **`protocol.ts` 保留同名不同义的函数**：与目标相反。
- **引入工具库**：语义不同，且占用包体预算。

## Consequences

- 定义数 114 → 1；renderer bundle 减少 2,783 字节。
- `protocol.ts` 的接受集合不变：3 个调用点都在 `JSON.parse` 之后，且同一条件的下一个子条件检查 `url`、`status` 或 `message` 字段，数组在那里被拒绝。
- `Reflect.get(value, Symbol.dispose)` 与 `value[Symbol.dispose]` 对普通对象是同一次属性读取。
- 合并到活跃分支时，113 个文件的 import 区是冲突面。
- 本批第一次迁移后 `pnpm run gate` 为 64/65：`test:electron` 段 4 项失败，`session-control-real.spec.ts` 报 `sage shell: host IPC disconnected`。原因：`host/*.js` 与 `protocol.js` 新增了对 `base/record.js` 的 import，而物化 profile 时只复制 `HOST_LIB_FILES` 列出的文件。类型检查与 4111 项单测都读不出这个缺件。修复后同一 spec 单独运行 1/1 通过。
- Host 运行时闭包规则把这类缺件从「真实进程 spec 超时」提前到「静态扫描判红」。规则按保守口径计入所有非 `import type` 的 import，所以清单只会被要求多带文件，不会少带。

## Verification

- `apps/sage-shell` 执行 `pnpm run typecheck`：通过。
- `apps/sage-shell` 执行 `pnpm run build`：通过；`build-renderer` 读数 `file 5423193 bytes`。迁移前同一命令读数 `file 5425976 bytes`。
- `apps/sage-shell` 执行 `pnpm run test`：381 个文件、4111 项通过，1 项跳过。同一工作树的前一次运行有 2 项失败，未保存失败用例名；复跑通过，原因未确认。
- `node --test scripts/gates/sage-architecture-rules.test.mjs`：16/16 通过；真实源码树读数 481 个源文件、588 条跨层 import、0 条违规。
- `node scripts/test.mjs run test/layout.spec.ts test/materialize.spec.ts`：2 个文件、28 项通过。
- `node scripts/test.mjs run --config vitest.electron.config.ts test/session-control-real.spec.ts`：修复前失败（`host IPC disconnected`，161 秒后 SIGKILL）；修复后 1/1 通过。
- `pnpm run gate`（quick）：修复前 64/65，退出码 1；修复后 65/65，objects 1282/1282，退出码 0。
