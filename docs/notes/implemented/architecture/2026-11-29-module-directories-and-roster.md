---
title: main/ 与 desktop/ 全量进模块目录与顶层名单门禁记录
doc_type: architecture
module: sage-shell
topic: module-directories-and-roster
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# main/ 与 desktop/ 全量进模块目录与顶层名单门禁记录

- 决策：[ADR-0560](../../../adr/ADR-0560.md)
- 前序：[ADR-0557](../../../adr/ADR-0557.md)、[前序记录](2026-11-29-module-family-subdirectories.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)

## Problem

前一批之后，两个目录的顶层还有 239 个不成族的源文件。用户确认了逐文件的归属表。迁移之后需要一条机器规则，防止新文件再落到顶层。

## Decision

1. 按归属表移动 206 个文件；33 个留在顶层。
2. 在门禁 `sage-architecture-rules` 里登记 `MODULE_ROSTERS`，并加四条规则与两条自测。
3. 把 `test/scripts-lib-imports.spec.ts` 的射程扩到探针与打包脚本，并识别四种构建产物路径写法。
4. 删除逐文件归属表；模块职责写进架构地图。

迁移脚本改写了三类引用：相对 import 与相对路径字面量；门禁、打包脚本与测试里的仓库路径字面量；Markdown 链接目标。脚本改不到、由人工处理的位置依赖有四类，共 11 处：

- **以目录为基准的 `import.meta.url` 路径**（3 个文件）：`publication-bundle.ts` 的 `'../../'`、`sanbao-surface-root.ts` 的 `'../../../../'`、`sanbao-surface.ts` 里带模板变量的 preload 路径。它们指向目录或含插值，脚本只识别指向文件的字面量。
- **指向非 TS 源文件的 import**（1 处）：`desktop-document.ts` 导入生成物 `desktop-bundle.js`。
- **字符串拼接出来的路径**（3 处）：一条门禁的 `SOURCE_ROOT + '/main/runtime.ts'` 两行、一个打包脚本的 `join(shellLib, 'main/draft-store.js')`、一条普查的文件名数组。
- **钉住源码文本的断言**（4 处）：门禁里三条 import 文本断言随路径更新；一条「不得 import」的断言改成与目录深度无关的正则，否则文件进子目录后它恒真。

另外三处是迁移脚本改了不该改的地方，已撤回或修正：

- 追踪矩阵 JSON 的 evidence 文本被改写，行摘要门禁判红。已恢复原文件。
- `LAYER_EXCEPTIONS` 的一条豁免按模块路径登记，随目标文件移动更新。
- 源码注释与提示文本里的 33 处旧路径改为新路径。

## Alternatives considered

- **保留逐文件归属表**：与目录树重复。
- **只靠评审防回退**：平铺目录就是这样长出来的。
- **名单放 `docs/specs/`**：与层表、豁免表的位置不一致。
- **`runtime/` 留在顶层**：留下唯一没有归属目录的业务文件。

## Consequences

- 顶层源文件数：`main/` 19，`desktop/` 14。
- 新文件放在顶层时，门禁给出违规路径与可选模块列表。
- 历史文档与追踪矩阵里的旧路径保留。
- 复发故障总账新增 P-85：移动源文件后，相对 import 之外的位置依赖没有编译器替你找。

## Verification

- `node --test scripts/gates/sage-architecture-rules.test.mjs`：19/19 通过。
- 门禁判红验证：在 `src/main/` 顶层新建一个源文件，`sage-architecture-rules` 返回 `passed: false` 与「是 main/ 的新顶层文件」；删除后返回 `passed: true`，`scanned 483 Sage source files`。
- `scripts-lib-imports` 判红验证：把一个打包脚本的路径改回旧位置，用例 1 项失败并点名该路径；恢复后通过。
- `apps/sage-shell` 执行 `pnpm run typecheck`：通过。
- `apps/sage-shell` 执行 `pnpm run build`：通过，`file 5423193 bytes`（迁移前同值）。
- `apps/sage-shell` 执行 `pnpm run test`：382 个文件、4126 项通过，1 项跳过。此前一次在负载 36 时有 2 项 Electron 预检用例超时，负载回落后整段重跑通过。
- `apps/sage-shell` 执行 `pnpm run test:electron`：11 个文件、47 项通过，1 项跳过。
- `pnpm run test:gate`：460 通过，2 跳过，0 失败。
- `pnpm run gate`（quick）：65/65 项通过，objects 1284/1284，退出码 0。
