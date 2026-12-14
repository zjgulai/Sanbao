---
title: Sage 通用 MCP 宿主底座 Wave 1（MCP-HOST-01 凭证洗密与运行时解析 × MCP-HOST-02 三态传输、45s 异步交接与安全沙箱）
doc_type: architecture
module: extensions
topic: universal-mcp-host-wave1
status: stable
created: 2026-12-14
updated: 2026-12-14
owner: self
source: human+ai
---

# 决策记录：Sage 通用 MCP 宿主底座 Wave 1

- 决策：[ADR-0661](../../../adr/ADR-0661.md)
- 范围：`apps/sage-shell` 三进程边界（`base` / `main` / `host` / `persistence` / `appservice` / `product/app`）

## Problem

1. Sage 既有的 `dsh-mcp-client` 挂载链覆盖基础 `kb-agent-qa`、`kb-nativo`、`kb-agent-qa-prod` 与 `content-audit` 模板，但缺少通用的多产品命名空间隔离、明文密钥自动洗密进 `safeStorage`、macOS `arm64` 确定性运行时解析、Legacy SSE 自动回退、45s 异步工单交接、第三方 L0 未标注工具默认需审以及间接提示词注入污点锁。
2. `AD-Growth 双脑增长与数据枢纽`（`https://aigc.sagegogo.com/mcp`）必须与既有的 `AD-Agent 广告投放知识库`（`https://ad.sagegogo.com/mcp/`）严格隔离、零冲突并存。
3. 直接修改只读基座 `vendor/dsh-desktop/` 或 `business-matter-v1.sqlite3` v1 严格表结构会触发版本与基线门禁阻断，因此需要完全收敛在 `apps/sage-shell` 的严格分层边界内实现。

## Decision

1. **三进程边界与共享纯契约**：在 `apps/sage-shell/src/base/mcp-universal-contract.ts` 定义零外部依赖契约与纯函数治理策略，保持 `vendor/dsh-desktop/` 与 `packaging-sage/product.json` 零修改。
2. **`MCP-HOST-01` 控制平面（`main`）**：
   - `connector-secret-vault.ts` 独占 OS `safeStorage` 密文库（`$SAGE_ROOT/connectors/secrets.sealed.v1`，`0700/0600` 原子写，无可用加密器即 fail-closed）。
   - `secret-scrubber.ts` 自动剥离或拒绝 URL Query 密钥，并将 Headers / `env` 明文密钥替换为 `{{secret:mcp_<productSlug>_<key>}}`，同时清洗 `undefined` / `null` 环境变量键。
   - `connector-registry.ts` 兼容通用 `mcpServers` JSON 与 `sage` 治理块，落盘 `$SAGE_ROOT/connectors/registry.json`（`0700/0600`、`tmp + fsync + rename`），硬隔离 `ad_kb`（`https://ad.sagegogo.com/mcp/`）与 `ad_growth`（`https://aigc.sagegogo.com/mcp`）双预置，并支持 `/.well-known/mcp.json` 与 `/api/v4/mcp-manifest` 探测。
   - `mac-arm64-runtime-resolver.ts` 通过纯 `fs.statSync` 按固定优先级解析 `npx` / `node` / `uvx` / `uv` / `python3` 并构造洁净 `PATH`。
3. **`MCP-HOST-02` 执行与治理平面（`host` + `persistence`）**：
   - `universal-http-mcp-client.ts` 实现 Streamable HTTP (`2025-03-26`) 优先、Legacy SSE (`2024-11-05`) 404/405 自动回退、`L1-EMG` 上下文头与 `45s` 等待预算注入、`X-Idempotency-Key`、`notifications/cancelled`、`ACCEPTED_ASYNC_RUNNING` 识别与跨 Origin 重定向脱敏护栏。
   - `stdio-mcp-sandbox.ts` 强制 `shell: false` 与独立 PGID 进程组启动、最小白名单 env 清洗、敏感 `cwd` 阻断、`stdout` ANSI/横幅净化、`stderr` 脱敏 200 行环形缓冲与父孙进程组彻底回收。
   - `mcp-governance-bridge.ts` 按 `<productSlug>__<toolName>` 零冲突路由、执行 `ToolAnnotations` 三级审批与 L0 默认需审、实现 `openWorldHint` / `_meta.tainted_external_content` 污点锁、`<= 2MB` 工作区内联文件桥及 `> 32KB` / `artifact_url+sha256` 原子 `0600` 归档。
   - `mcp-audit-ledger.ts` 将脱敏调用元数据写入独立 `$SAGE_ROOT/data/mcp-audit/mcp-audit-v1.sqlite3`，不触碰 `business-matter-v1.sqlite3` v1 契约。
   - `mcp-smoke-check.ts` 与 `POST /.sage/extensions/mcp`（`action: 'smoke-check'`）及桥接 `mcp/smoke-check` 提供四步准入自检，不新增顶栏导航且不扩充路由总数。

## Alternatives considered

- 直接向 `business-matter-v1.sqlite3` 追加表：否决；会破坏 v1 数据库严格 schema 校验门禁。
- 在 `vendor/dsh-desktop/` 中改写 `dsh-mcp-client` 实现多态传输与治理：否决；违反 `ADR-0008` 只读基座红线。
- 单独新增 `/.sage/extensions/mcp/smoke-check` 路由：否决；复用现有 `POST /.sage/extensions/mcp` 可保持 102 路由权威边界零漂移。

## Consequences

- 正面：Sage 具备零安装直连 `AD-Growth`（`https://aigc.sagegogo.com/mcp`）与隔离并存 `AD-Agent`（`https://ad.sagegogo.com/mcp/`）的完整底座，并兼顾第三方 Streamable HTTP / Legacy SSE / stdio 工具的凭证安全、进程回收与提示词注入隔离。
- 正面：5 组新增自动化单测与全仓门禁可独立验证洗密、三态传输、45s 异步交接、子进程树回收、治理沙箱与四步烟雾自检。
- 后续（Wave 2）：基于本底座接入 53 席专家事项自动挂载及 `https://aigc.sagegogo.com/mcp` 实弹联调。
