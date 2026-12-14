# Stage 3 B 类本机 GA 收口：无头工作流、平台收件控台、写回落盘、邮件投递、多分支与技能压缩包

- 关联 ADR：[ADR-0664](../../../adr/ADR-0664.md)
- 日期：2026-12-14

## Problem

Stage 1–2 完成后，B 类本机可闭环仍余五项工程尾项：
1. 自动化 `workflow_ref` 在有独立 Store MCP Key 时缺少 headless 执行端口；
2. ActionDock `open_workspace_writeback` 未把正文写回工作区文件；
3. 收件新建默认仍停留在 `file`，且授权 IM 缺少 `/status` / `/stop` 会话控制指令，系统通知 `deps.email` 未接线；
4. Chat `< 1/2 >` 仅切换用户气泡文字，`.zip` 含 Python 脚本的多文件技能包尚不能选包安装，53 席工具收敛与 `MEMORY.md` 写入 MCP 工具及孤儿 `side-*` 清理尚未闭合；
5. `Sage` Harness 实弹基线为 `16/20`（4 题因未显式约束分条编号与字数/要素保留而未过）。

## Decision

1. 实现 `src/main/domain/headless-workflow-executor.ts`，仅在配置 `STORE_MCP_API_KEY` 与 Store MCP 地址时走 `/mcp/v1` 完成 `sage_quote -> sage_run -> sage_get_run` 与 E12 路由；未配置时维持 `skipped / workflow-executor-not-wired`，严格守住 CB1。
2. 新增 `src/main/commerce/workspace-writeback-materialize.ts`（`O_NOFOLLOW` + 非覆盖 `.draft` 命名）并接入 `main-session-satellites.ts`；新增 `src/main/notification/email-delivery.ts`（HTTPS Webhook + SMTPS）并接入 `notification-runtime.ts`。
3. 在 `inbox-channels-section.tsx` 将新建默认 `source` 切为 `platform`；新增 `src/main/inbox/inbox-remote-commands.ts` 接入 `main-inbox-wiring.ts` 与 `main-domain-wiring.ts` 响应 `/status` 与 `/stop`。
4. 新增 `session-branch-projection.ts` 联动 `< 1/2 >` 分支回复投影；基于 `fflate` 打通 `.zip` 技能包扫描、重验及脚本 `0o700` 权限；抽取纯 `base/expert-tool-policy-core.ts` 至 `HOST_LIB_FILES` 在 `host/progressive-tool-disclosure.ts` 与 `session/create` 执行 53 席工具收敛，并在 `commerce-mcp-server.ts` 暴露 `workspace_memory_read`/`write` 与 `cleanupOrphanSideSessions`。
5. 新增任务无关的 `SAGE_OUTPUT_HYGIENE_DIRECTIVE` 并接入 `buildCommercePromptEnrichment` 与 `scripts/eval/run.mjs`。

## Alternatives considered

- 修改 `main/index.ts` 传参：会触及 `1,663` 行硬预算；通过现有 `main-domain-wiring.ts`、`notification-runtime.ts` 与 `sealed-credential-store.ts` 内部上下文模块接线，保持 `main/index.ts` 零改动。

## Consequences

- `Sage` 本机闭环单测与 `gate:strict` 全数覆盖并通过。
- `Sage` 不持久化任何明文密钥；所有新增测试均通过 `test/stage3-b-class-closures.spec.ts` 在隔离临时根目录验证。
