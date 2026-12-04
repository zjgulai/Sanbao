---
title: 共用业务逻辑迁出界面目录记录
doc_type: architecture
module: sage-shell
topic: shared-product-logic-out-of-ui
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# 共用业务逻辑迁出界面目录记录

- 决策：[ADR-0556](../../../adr/ADR-0556.md)
- 前序：[ADR-0549](../../../adr/ADR-0549.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)

## Problem

电商规则引擎、模型路由引擎、专家技能包与工具策略共九个模块不含界面代码，却住在界面目录里。主进程需要其中七个符号，只能经一个纯转发模块 `commerce-runtime-contracts.ts` 取用。结果是 main 层对 renderer 层有一条被登记的依赖，修改一条业务规则要进界面目录找文件。

## Decision

1. 九个模块迁到 `src/product/experts/`、`src/product/commerce/`、`src/product/models/`。
2. 删除转发模块；`main/` 的四个文件直接 import 归属模块。
3. 层规则里 main → renderer 的指名接缝取消。
4. 生成脚本、门禁与行数普查的路径同步；行数普查改为同时枚举四个目录。

迁移用脚本完成：按「旧路径 → 新路径」映射移动文件，并改写 `src/`、`test/`、`scripts/` 里每一个解析到被移动文件的相对路径字面量；被移动文件自身的相对路径按新位置重算。

## Alternatives considered

- **保留转发模块**：删除后调用方只多三行 import，它不封装复杂性。
- **平铺进 `src/product/`**：19 个文件混放。
- **只迁四个符号所在文件**：依赖闭包不允许。
- **`skill-sop-catalog-c` 留在界面目录**：与同族的 a、b 分离。

## Consequences

- main → renderer 的 import 为 0。
- 28 个源文件与测试文件的 import 路径改变；9 个文件移动；1 个文件删除。
- bundle 字节数不变。

## Verification

- `node scripts/experts/build-skill-bundles.mjs --check`：`✓ expert-skill-bundles.ts up to date (supply∩RA 251/251, AGT refs 300, MGT refs 0)`。
- `node --test scripts/gates/expert-registry-bundles.test.mjs scripts/gates/sage-architecture-rules.test.mjs`：25/25 通过。
- `apps/sage-shell` 执行 `pnpm run typecheck`：通过。
- `apps/sage-shell` 执行 `pnpm run build`：通过，`file 5423193 bytes`（迁移前同值）。
- `apps/sage-shell` 执行 `pnpm run test`：381 个文件、4124 项通过，1 项跳过。
- `apps/sage-shell` 执行 `pnpm run test:electron`：11 个文件、47 项通过，1 项跳过。
- `node scripts/gates/docs-links.mjs`：退出码 0。第一次 `pnpm run gate` 读出一篇历史 Note 链接到 `skill-sop-catalog-c.ts` 的旧路径，已改到新路径。
- `pnpm run gate`（quick）：两次运行都只有 `sage-shell-quality` 失败，其余 64 项通过。两次失败落在不同的 spec（`sanbao-surface-window`、`desktop-send`、一条元数据时序用例），当时负载读数为 23.88 与 34.15（8 核）。负载回落后单独执行上面的 `test` 与 `test:electron` 两段，全部通过。失败原因未确认。
- 含本批的 `754a44ef` 上 `pnpm run gate`（quick）：65/65 项通过，退出码 0。
