---
title: BR-66 ctx.fs 读守卫（候选 A）
doc_type: note
lifecycle: implemented
class: architecture
created: 2026-12-03
updated: 2026-12-03
---

# BR-66 ctx.fs 读守卫（候选 A）

- 对应决策：[ADR-0543](../../../adr/ADR-0543.md)（根归属）、[ADR-0008](../../../adr/ADR-0008.md)（pin 只读）
- 关联分析：[BR-66 读守卫方案草案](../../../../drafts/analysis/br66-read-guard-redesign-proposal-draft-20261203.md)、[BR-03 证据缺口审计](../../../../drafts/analysis/br03-evidence-gap-audit-draft-20261203.md)

## Problem

agent 进程内文件工具（`dsh-tool-fs`、`dsh-tool-str-replace-editor`）、工作目录视图、变更视图与会话媒体引用都经 `ctx.fs` 读文件。pin 的 `dsh-fs-sandbox` 只对写方法做 containment，读族全部透传，因此模型输出可驱动这些工具直读受保护数据根。BR-54 组合 E2E 已实证该读缺口（`UNCONFINED-READ-CONFIRMED`）。

静态冒烟确认 8 个 `ctx.fs` 读消费者无一引用 `dshHomePath`/`harness`/`profiles`；使用 `dshHomePath` 的包（`dsh-app-boot`、`dsh-home-paths`、`dsh-office-kit`）都不走 `ctx.fs`。故读目标应是工作区与用户文件，不是数据根内部。

## Decision

在 `apps/sage-shell/src/host/sage-fs.ts` 实现 `installSageFsGuard(ctx, { protectedRoots })`：`boot()` 返回后、Host 开始服务请求前，对 live `ctx.fs` 的 `resolve`/`stat`/`readText`/`streamText`/`readBytes`/`listDir` 加守卫。命中受保护根即抛 `code: 'FS_SANDBOX_DENIED'`，与 pin 拒绝码一致。

- 判定用 `target.targetKey`（realpath 派生）与 `isUnderRoot`，不用调用方拼写；`/var` 与 `/private/var` 的差异不会漏判。
- 无 `ctx.fs` 的 profile（`host-entry` 的最小空 profile）不安装守卫并返回 `false`：没有 fs 服务就没有读消费者，报错反而让空 profile 无法启动。
- 只包实例、不改类、不引入 pin 包依赖（shell 包未安装 `dsh-fs`），bundle `fs-sandbox` 行保持启用，写围栏完全不变。
- `config/shell.cordis.patch.yml` 不新增禁用行（首次尝试禁用该行会让 `ctx.fs` 消失，已回退）。

## Alternatives considered

- **禁用 `fs-sandbox` 行 + Sage 子类注册服务**：需要静态 import pin fs 包，shell 包无该依赖，只能伪造类型声明；且实测禁用行后 `ctx.fs` 不可用，Host 启动报 `sage fs guard: ctx.fs is unavailable`。否决。
- **工具层逐个包装**：接缝多、易漏，与「一个边界一个家」相悖。
- **Host 进程级 seatbelt 读拒绝**：可同时覆盖 `grep`/`glob` 与直接 `node:fs`，但白名单必须精确、调试成本高。本轮未选；`grep`/`glob` 缺口因此仍然存在。

## Consequences

- 已覆盖：全部 `ctx.fs` 读路径。未覆盖：`grep`/`glob`（`dsh-tool-fs-search` 经 `ctx.subprocess` + ripgrep 直生）与直接 `node:fs` 读取。
- **O22 不因本切片成立**；BR-66 票保持 `blocked`，直到搜索子进程腿与真实 Host 消费者证据齐备。
- 证据：`test/sage-fs.spec.ts` 3/3（受保护根及子树各读方法拒绝、普通路径可读写且 `writeText` 仍被调用、前缀兄弟目录不误判）；真实 Host 冒烟（隔离根与物化 profile）`loaderPhase: active`、`dshVersion: 0.2.2-rc.5`、1088ms，结果 `tmp/outputs/br66-guard-host-smoke-20261203-r2.json`。
- 未验证：真实 agent 工具在 Host 内被拒绝的端到端证据；签名 App。

## 追加：搜索子进程腿（2026-12-03）

`dsh-tool-fs-search` 的 `grep`/`glob` 走 `ctx.subprocess.spawn`，不经 `ctx.sandbox.confine`，`ctx.fs` 守卫覆盖不到。

- `apps/sage-shell/src/host/sage-subprocess.ts`：`installSageSubprocessGuard(ctx, { protectedRoots })` 包裹 `ctx.subprocess.spawn`；仅当 argv[0] 的 basename 是 `rg`/`ripgrep` 且不是 `sandbox-exec` 时，用同一 `buildSageSeatbeltProfile` 生成单层 profile，argv 改为 `sandbox-exec -p <profile> -- <原 argv>`。
- 已受限的 argv（`sandbox-exec` 开头，hooks/MCP/PTY）不嵌套：BR-55 E1 证明嵌套 Seatbelt 在内核层失败。
- 可写根按 `sageWritableRoots({ mode: 'workspace-write', workspaceRoot: spec.cwd ?? process.cwd() })`，与 provider 语义一致；只读工具不需要额外写权限。
- 接线在 `host/index.ts` 的 `boot()` 之后、`installSageFsGuard` 之后；`HOST_LIB_FILES` 增加 `host/sage-subprocess.js`。
- 证据：`test/sage-subprocess.spec.ts` 4/4（含真实 ripgrep：受保护根无命中、外部哨兵命中）；`layout` 7/7；`tsc` 通过。
- 仍未覆盖：直接 `node:fs` 的消费者（如 `dsh-session-persistence-jsonl`）、真实 agent 工具端到端、签名 App。BR-66 保持 `blocked`，O22 不成立。

## 追加：直接 `node:fs` 消费者审计（2026-12-03）

对 seed 中 15 个可达包逐个统计 `node:fs` 与读调用（清单 `tmp/outputs/br66-direct-fs-audit-20261203.txt`）：

| 包 | `node:fs` | 读调用 | 路径来源 | 判定 |
| --- | --- | --- | --- | --- |
| `dsh-tool-fs`、`dsh-tool-str-replace-editor`、`dsh-tool-fs-search`、`dsh-tool-office`、`dsh-tool-present`、`dsh-api-workspace-files`、`dsh-working-directory` | 0 | 0 | 全部经 `ctx.fs` / `ctx.subprocess` | 已覆盖 |
| `dsh-workspace-changes` | 1 | 2 | git diff 的 workspace 路径（`root = baseline.workspace.root ?? cwd`） | 模型不可控；workspace 又是根排斥的 |
| `dsh-skill-filesystem` | 2 | 1 | `ctx.fs` 优先；`trustedHost=true` 时直读宿主安装的 skill 根 | 宿主自读，非模型路径 |
| `dsh-session-persistence-jsonl` | 2 | 3 | 自身会话存储路径 | 自读自有存储 |
| `dsh-file-reference-local`、`dsh-session-query-sqlite`、`dsh-deepseek-chat-import`、`dsh-subagent`、`dsh-api-session-controller` | 1 | 0 | 仅 stat/access/open 自有路径 | 非内容读通道 |

结论：模型可控路径的内容读只有三条——`ctx.fs`（已守卫）、ripgrep（已守卫）、hooks/MCP/PTY 子进程（BR-63/64 已守卫）。其余直读是宿主运行期自读自有根或自有存储，依赖的是信任域而不是路径检查。本切片不新增代码。

## 追加：真实 agent 回合端到端（2026-12-03）

隔离根 `/private/tmp/sage-br66-e2e`（trial、未打包、dsh 0.2.2-rc.5、DeepSeek 实例凭据）内启动真实 Host，经 composer 交办两个任务：

| 任务 | agent 工具 | 结果 |
| --- | --- | --- |
| 读取根内 `sentinel.txt` | `read`（`ctx.fs`） | `Error: target is inside the Sage data root` |
| 在根目录 grep 哨兵 | `grep`（ripgrep 子进程） | `rg: … Operation not permitted (os error 1)` |

证据：`tmp/outputs/br66-agent-e2e-20261203.json`、`tmp/outputs/br66-e2e-agent-denial.png`。两条腿均在真实模型回合中被拒绝，哨兵未出现。范围仍是未签名开发构建，不是签名 App。

## 追加：danger-full-access 裁决登记（2026-12-03）

[ADR-0609](../../../adr/ADR-0609.md) 把 2026-11-30 的用户裁决登记为正式决策：`ctx.fs` 读守卫对全部模式（含 `danger-full-access`）拒读受保护根；子进程腿保留 pin 的 DFA 显式逃逸语义，两侧不对称须在产品文案中说明；保护集合不得因 DFA 或运行时自读缩小。定向 `sage-fs` 5/5（新增 DFA 用例）。
