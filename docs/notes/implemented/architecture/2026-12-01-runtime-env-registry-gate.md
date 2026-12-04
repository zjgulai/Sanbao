---
title: 运行面环境变量唯一账本与门禁实施记录（N8 / G-12A）
doc_type: note
lifecycle: implemented
class: architecture
status: implemented
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
adr: ADR-0583
---

# 运行面环境变量唯一账本与门禁实施记录（N8 / G-12A）

- 对应决策：[ADR-0583](../../../adr/ADR-0583.md)
- 治理总纲：[Sage 架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)

## Problem

在 `G-12` 初扫之后，运行面（`apps/sage-shell/src`）的环境变量仍处于各模块分散读取状态：直接读取（`SAGE_DISPATCH_PROBE` 等 9 键）、注入环境读取（`SAGE_OIDC_*`、`SAGE_TRIAL_*`、`SAGE_FIXTURE_*`、`SAGE_SANBAO_SURFACE*`、`SAGE_SKIP_LOGIN_SHELL`、`SAGE_NODE_BINARY`、`PATH`、`SHELL`、`DSH_*`、`ELECTRON_RUN_AS_NODE` 等 19 键）、代理键（大小写 6 键）、子进程探针设置键（`TERM`、`DEBIAN_FRONTEND`）及 scrub 边界键（`NODE_OPTIONS`）分布在 16 个文件，没有统一登记账本，也不受提交前门禁约束。

## Decision

依据 [ADR-0583](../../../adr/ADR-0583.md) D1–D3：

1. 新建零 import 的 [env-registry.ts](../../../../apps/sage-shell/src/base/env-registry.ts)，导出 `SAGE_ENV_REGISTRY`（37 个运行面环境键）、`SageEnvSpec`、`SageEnvName` 与 `SAGE_ENV_SCRUB_BOUNDARY`。
2. 遵循零行为变化约束，不触碰 `main/runtime/runtime.ts` 的 Host 环境清理逻辑（也不在代码字面量中重复敏感旧前缀字符串，维持 `sage-data-isolation` 全绿）。
3. 升级 [sage-architecture-rules.mjs](../../../../scripts/gates/sage-architecture-rules.mjs) 与 [sage-architecture-rules.test.mjs](../../../../scripts/gates/sage-architecture-rules.test.mjs)，加入 `parseEnvRegistryKeys` 与 `extractEnvReads`，对未登记 `process.env.<NAME>`、`process.env['<NAME>']` 与 `env.<UPPER_NAME>` 判红；33 项架构自测及真实源树扫描全部通过，TypeScript 类型检查通过。

## Alternatives considered

- **一步到位将所有 16 个文件改为调用统一 env getter**：未采纳。`G-12A` 需保持严格零行为变化并先立住登记与门禁，避免与 `main/runtime/runtime.ts`（BR-66 邻域）及后续 `G-12B` probe 开关迁移混淆。

## Consequences

- 任何运行面新增环境开关都必须先在 `SAGE_ENV_REGISTRY` 入账才能过门禁。
- 下一步 `G-12B` 可直接基于 `SageEnvName` 统一 8 个模块的 probe/debug 日志读取与输出出口。
