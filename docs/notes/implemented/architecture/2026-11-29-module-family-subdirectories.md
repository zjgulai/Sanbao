---
title: main/ 与 desktop/ 同前缀模块族进子目录记录
doc_type: architecture
module: sage-shell
topic: module-family-subdirectories
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# main/ 与 desktop/ 同前缀模块族进子目录记录

- 决策：[ADR-0557](../../../adr/ADR-0557.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)

## Problem

`src/main/` 与 `src/product/app/desktop/` 各平铺约 190 个文件。一个模块的成员只能靠文件名前缀辨认。

## Decision

1. 前缀相同且成员不少于 4 个的一族文件进同名子目录：`main/` 7 族 56 个文件，`desktop/` 8 族 87 个文件。
2. 组合根、打包固定路径文件、样式表与不成族的文件留在顶层。
3. 迁移用脚本完成，分三步：
   - 移动文件，并重算 `src/`、`test/`、`scripts/` 里每一个解析到被移动文件的相对路径字面量，以及被移动文件内部的全部相对路径。
   - 改写门禁、打包脚本、测试里的仓库路径字面量（`src/<路径>`、`lib/<路径>.js`、`join` 的分段写法、`join(<目录变量>, '<文件名>')`），以及 `docs/` 里 Markdown 链接的目标。
   - 列出脚本无法判定的文件名提及，逐条人工处理。
4. 按目录顶层枚举源文件的 13 处用例里，12 处改为递归枚举并加数量下限；1 处（样式表枚举）的对象没有移动，保持不变。

## Alternatives considered

- **全量按产品模块归类**：约 240 个文件需要逐个判断。
- **只对新文件生效**：两种布局并存。
- **连同 `runtime-*` 迁移**：牵动打包输入脚本。
- **去掉重复前缀改名**：改名与移动叠加。

## Consequences

- 顶层文件数：`main/` 193 → 137，`desktop/` 191 → 104。
- 人工处理的 9 处：一条普查用拼接字符串读取 store 文件；五条普查用 `[…].join('-')` 拼文件名；一条 spec 的目录变量不叫 `desktopDir`；一条普查按精确文件名豁免 `session-window-bag.ts`；一条门禁按源码文本断言相对 import。
- 构建产物目录 `lib/` 不会自动删除旧位置的产物。本批验证前删除了 459 个旧位置的产物文件；否则探针脚本会加载到旧文件，掩盖路径没有改对的情况。
- `src/main/` 余下 137 个与 `desktop/` 余下 104 个顶层文件没有归类，列入任务池 G-11b。
- 提交后发现一处遗漏：三个 publication 维护脚本经本地 helper 以 `lib('main/<文件>.js')` 的形式加载构建产物，脚本没有识别这种写法，9 处路径仍指向旧位置。没有门禁运行这些脚本。已修正路径，并新增 `test/scripts-lib-imports.spec.ts`：`scripts/*.mjs` 里每个 `lib(...)` 与 `../lib/...` 路径必须有对应的源文件。

## Verification

- `apps/sage-shell` 执行 `pnpm run typecheck`：通过。
- `apps/sage-shell` 执行 `pnpm run build`：通过，`file 5423193 bytes`（迁移前同值）。
- `apps/sage-shell` 执行 `pnpm run test`：381 个文件、4124 项通过，1 项跳过。
- `pnpm run test:gate`：460 通过，2 跳过，0 失败。
- `node scripts/gates/docs-links.mjs`：退出码 0。
- `pnpm run gate`（quick）：64/65。失败项是 `sage-shell-quality` 的单测段 1 项（`desktop-client.spec.ts` 的「500-record cap」用例），负载读数 19.21/12.33/11.54（8 核）；同一次运行里 `typecheck`、`build`、`test:electron` 与其余 64 项通过。该 spec 单独执行 72/72 通过；随后整段 `pnpm run test` 再次执行，4124 项通过。失败原因未确认。
- 提交后在 `754a44ef` 上重跑 `pnpm run gate`（quick）：65/65 项通过，objects 1283/1283，退出码 0。
