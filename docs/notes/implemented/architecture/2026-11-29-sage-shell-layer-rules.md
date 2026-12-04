---
title: Sage Shell 分层依赖方向门禁与 profile → main 反向依赖修复记录
doc_type: architecture
module: sage-shell
topic: layer-dependency-rules
status: stable
created: 2026-11-29
updated: 2026-11-29
owner: self
source: human+ai
---

# Sage Shell 分层依赖方向门禁与 profile → main 反向依赖修复记录

- 决策：[ADR-0549](../../../adr/ADR-0549.md)
- 治理计划：[架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)
- 层职责：[architecture.md 第 3 节](../../../architecture.md)

## Problem

`apps/sage-shell/src` 的依赖方向只有两条有判据：`appservice/` 与 `product/` 不得 import `main/`、`host/`。其余方向靠约定。

静态扫描 480 个源文件、463 条跨层 import，读到两条反向依赖：

- `profile/bundled-profile.ts` → `main/trial-root-marker`
- `profile/plugin-generation-inputs.ts` → `main/dsh-peer-compat`

`host/` 依赖 `profile/`，打包脚本也直接 import `lib/profile/*`。`profile → main` 让这两个入口间接加载主进程目录下的模块。两个目标模块本身不 import 任何 `main/` 模块。

## Decision

1. 把 `trial-root-marker.ts` 与 `dsh-peer-compat.ts` 迁到 `src/profile/`，同步 9 个源文件与 3 个测试文件的 import 路径。
2. 新增门禁 `sage-architecture-rules`：层归属、依赖方向（含 type-only）、指名接缝、文件级值导入环、规范原语唯一定义。
3. 既有违规进入 `LAYER_EXCEPTIONS`，只减不增。当前 1 条。
4. 现行规格 `docs/specs/2026-11-26-sage-root-ownership-spec.md` 的源码链接改到新路径；`ADR-0477` D4 追加住址变更指针。

## Alternatives considered

- **只改 import 不加门禁**：同类问题会复发，且没有读数。
- **dependency-cruiser / ESLint**：需要新增依赖；仓库没有 ESLint 配置。门禁框架已有可复用的注释剥离与 import 提取。
- **保留位置，切断 `host → profile`**：改动面更大，不解决方向问题。
- **逐文件模块清单**：维护成本高于路径前缀规则。

## Consequences

- `profile/` 对 `main/` 的依赖为 0。
- 新增顶层目录或新增跨层方向时，门禁先判红，再由决策记录放行。
- type-only 的判定只识别 `import type` 与 `export type`。只含 `type` 限定符的具名导入按值导入计入环检查。当前读数为 0 个环，所以按保守口径执行。
- 门禁只读源码文本，不解析 TypeScript AST。动态拼接的 import 路径不在射程内；当前源码没有这种写法。

## Verification

- `node --test scripts/gates/sage-architecture-rules.test.mjs`：15/15 通过。
- `pnpm run test:gate`：460 通过，2 跳过，0 失败。
- `apps/sage-shell` 执行 `pnpm run typecheck`：通过。
- `node scripts/test.mjs run test/plugin-market.spec.ts test/trial-mode.spec.ts test/trial-root-marker.spec.ts`：3 个文件、78 项通过。
- `pnpm run gate`（quick）：65/65 项通过，objects 1281/1281，退出码 0；`sage-architecture-rules` 读数为 480 个源文件、467 条跨层 import、11 层。
