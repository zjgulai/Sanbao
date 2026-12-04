---
title: 运行面 probe/debug 日志原语归一实施记录（N8 / G-12B）
doc_type: note
lifecycle: implemented
class: architecture
status: implemented
created: 2026-12-01
updated: 2026-12-01
owner: self
source: human+ai
adr: ADR-0584
---

# 运行面 probe/debug 日志原语归一实施记录（N8 / G-12B）

- 对应决策：[ADR-0584](../../../adr/ADR-0584.md)
- 前置账本：[ADR-0583](../../../adr/ADR-0583.md)
- 治理总纲：[Sage 架构降熵治理计划](../../../plans/2026-11-29-architecture-entropy-governance-plan.md)

## Problem

在 `G-12A` 建账之前与之后，8 个分布在 `appservice/`、`host/`、`main/session/` 与 `main/matter/` 的模块仍直接检查 `process.env.SAGE_DISPATCH_PROBE`、`SAGE_PREPARE_DEBUG`、`CREDENTIAL_SEAM_PROBE`、`SAGE_CREDENTIAL_PROBE` 与 `SAGE_TURN_CLOSE_DEBUG`，并以分散的 `console.error` / `console.log` 输出格式输出探针诊断信息。由于 `host/bridge-endpoints.ts` 在独立 Host 子进程运行且需 `HOST_LIB_FILES` 覆盖，`main/commerce/commerce-mcp-server.ts` 持有 JSON-RPC stdout 帧，`main/runtime/runtime.ts` 为安全 scrub 边界，需要一个位于 `base/` 的极简探针原语完成精确归一。

## Decision

依据 [ADR-0584](../../../adr/ADR-0584.md) D1–D3：

1. 新建零值导入的 [probe-log.ts](../../../../apps/sage-shell/src/base/probe-log.ts)，导出 `isProbeEnabled`、`isAnyProbeEnabled`、`writeProbeStderr`、`writeProbeStdout`、`emitProbeStderr` 与 `emitProbeStdout`，并在 [layout.ts](../../../../apps/sage-shell/src/profile/layout.ts) 将 `'base/probe-log.js'` 加入 `HOST_LIB_FILES`。
2. 迁移 `appservice/composition.ts`、`host/bridge-endpoints.ts`、`session-prompt-compatibility.ts`、`session-prompt-persistence.ts`、`session-prompt-prepare.ts`、`session-turn-close.ts`、`active-matter-selection.ts`、`matter-rehydrate-port.ts` 等 8 个模块，严格维持原输出流（stderr vs Host stdout）、惰性对象构建、`packaged-first-run-probe.mjs` 兼容性及所有非 probe 边界（`commerce-mcp-server.ts`、`runtime.ts`、`writeLog`、`main/index.ts` 启动错误）。
3. 更新 [sage-architecture-rules.mjs](../../../../scripts/gates/sage-architecture-rules.mjs) 与 [sage-architecture-rules.test.mjs](../../../../scripts/gates/sage-architecture-rules.test.mjs) 注册规范原语与反回归检测（34/34 架构自测通过 + 真实源树 0 违规），并补充 [probe-logging.spec.ts](../../../../apps/sage-shell/test/probe-logging.spec.ts)。

## Alternatives considered

- **把 `main/index.ts` 启动错码与 `writeLog` 接缝一并并入 `base/probe-log.ts`**：未采纳。启动与运行时持久化轮转日志、敏感信息脱敏与崩溃转储属于独立的产品可观测能力（归 `NA-06` `main/observability/` 实施），强行塞入 `base/` 会引入文件系统依赖并违反 `base/` 零外部依赖边界（`ADR-0563`）。

## Consequences

- 运行面所有 probe/debug 开关与控制台探针输出归一至单一原语与门禁保护；`N8`（`G-12`）治理任务全部完成。
- `NA-06` 后续只需专注主进程文件日志与 `crashReporter`，零历史 probe 负担或冲突。
