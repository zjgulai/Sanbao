---
title: hostIntegration 首行取证（QDR.S01.session.streaming，verified）
doc_type: architecture
module: sage-shell
topic: host-integration-first-row
status: stable
created: 2026-10-24
updated: 2026-10-24
owner: self
source: ai
---

# hostIntegration 首行取证（QDR.S01.session.streaming）

Status: verified（全库第一条 `hostIntegration: verified`；本行总状态仍 `pending`）

## Problem

- 全库 `hostIntegration` 的 `verified` 数为 0/206。
- [ADR-0399](../../../adr/ADR-0399.md) 已裁定 D1–D5 判据。还没有一行按这组判据取证。
- 目标行是 `QDR.S01.session.streaming`。该行 `ui` 与 `applicationService` 都是 `verified`。
- 该行 `applicationService.routeRefs` 只有一条：`GET /.sage/session/stream`。
- 现有唯一 `passed: true` 读数走 `POST /.sage/session/send`、`GET /.sage/state`、
  `POST /.sage/session/attempt-status` 与 `POST /.sage/session/history`。它没有 stream 观测。
- ADR-0399 D3 禁止用 send 读数关闭 stream 行。矩阵里也没有任何行的 `routeRefs` 含 send 路由。
- 第一次尝试因此 blocked：缺 `DEEPSEEK_API_KEY`；探针没有 stream 观测；可用 trial artifact
  落后 HEAD，builder 却按仓库 HEAD 记 commit。
- 本轮补齐三件事：owner 提供 `DEEPSEEK_API_KEY`；探针在同一回合用 CDP Network 观测
  `GET /.sage/session/stream`；builder 读取被启动 artifact 的 `sage-build.json`。

## Decision

`QDR.S01.session.streaming` 的 `hostIntegration` 记 `verified`。依据是同一份
`sage.host-turn-evidence.v2`，`passed: true`：

- 证据：[2026-10-24-packaged-first-run-host-turn.json](../packaging/evidence/2026-10-24-packaged-first-run-host-turn.json)
- 矩阵证据引用：`kind=live-readings`
- 行 `routeRefs`：`GET /.sage/session/stream`（`currentAuthority.status=compliant`）

### D1 · 同一受控执行连接、回合真的结束、不绕过 main

- `send.state=accepted`，`send.mode=queue`。
- `host.rpcIdEqualsReceiptRequestId=true`。`sourceRpcId` 与 `receiptRequestId` 都是
  `req-sage.49faa254-52b3-44d8-81de-88b0663bcf6f`。
- `turn.attempt.status=succeeded`，`turn.durableRun.endReason=completed`（runSeq 4 → endSeq 19）。
- `turn.lastTurnEnd=19:completed`。

### D2 · 定义性内容另有证据

- 本轮真实回复是 Markdown：`## 三步计划` + 三步有序列表。`durableAssistant.textLength=88`。
- [desktop-session.spec.tsx:181-209](../../../../apps/sage-shell/test/product-app/desktop-session.spec.tsx)
  挂载真实 `useDesktopSession` controller。流中到达的 `## 半标题` 渲染为 `<h2>`，
  `- 一项` 渲染为 `<li>`。本地运行 38/38 通过。
- [session.ts:734-767](../../../../apps/sage-shell/src/product/app/desktop/session/session.ts) 的
  `consumeSessionStream` 读取 `data: {"text":...}` 帧。
- [session-controller.ts:130-158](../../../../apps/sage-shell/src/product/app/desktop/session/session-controller.ts)
  在投影报告 `execution === 'executing'` 时启动订阅。

### D3 · 同一回合观测到本行自己的路由

- 矩阵里只有本行的 `routeRefs` 包含 `GET /.sage/session/stream`。
- 同一次驱动运行观测到该路由：1 次请求、1 次响应、`status=200`、
  `mimeType=text/event-stream`。
  - 请求：`2026-10-24T15:09:45.183Z`
  - 响应：`2026-10-24T15:09:45.340Z`
  - `Network.enable`：`2026-10-24T15:09:24.643Z`
- 驱动不直接调用该路由。订阅来自挂载中的产品 UI：它在 2 秒一次的 `/.sage/state` 轮询里
  看到 `execution=executing` 后打开 stream。第一条 prompt 只回答一个数字，回合在 UI 首次
  轮询前结束，stream 请求为 0；换成 Markdown 三步计划后，UI 在同回合内订阅成功。
- 探针改动：`packaged-first-run-probe.mjs` 的 CDP 消息处理器开始接收无 `id` 的事件，
  并在 `connect()` 后 `Network.enable`。证据 builder 新增 `stream` 段；未观测到时写具名
  `reason`，不写 0。

### D4 · provesCurrentHead 与 artifact 绑定

- 本次 artifact：`packaging-sage/staging/Sage.app`，`product.trialBuild=true`，
  `source.commit=379a372178b89941c2b46611b5eff093939b5b17`，
  `source.relevantTrackedWorktreeClean=false`。
- 仓库 HEAD：`3d3547874cd011255958e9d50c5522ceef37731d`。
- 证据 `scope.provesCurrentHead=false`。**这个 artifact 不证明当前 HEAD。**
- builder 现在读取被启动 app 的 `Contents/Resources/sage-build.json`，不再按仓库 HEAD 记
  `artifact.sourceCommit`；`provesCurrentHead` 同时要求 artifact 干净且 commit 等于 HEAD。
- 矩阵的 `hostIntegration.blockers` 写明这条边界。

### D5 · 阴性对照

- [desktop-session.spec.tsx:241-258](../../../../apps/sage-shell/test/product-app/desktop-session.spec.tsx)
  覆盖三种坏帧：无法解析的 JSON、`text` 不是字符串、没有 `data: ` 行。三种帧都不渲染，
  随后一个合法帧正常渲染。本地运行 38/38 通过。
- [projection-read-routes.spec.ts:29](../../../../apps/sage-shell/test/projection-read-routes.spec.ts)
  与第 50-70 行覆盖具名拒绝 `session-stream-unavailable`。没有 read runner 时路由在 raw
  provider 之前 fail closed。本地运行 37/37 通过。

## Alternatives considered

- **用 2026-10-23 的 send 读数关闭本行。** 拒绝。D3 禁止。探针没有 stream 观测。
- **用 `GET /.sage/state` 的投影读取冒充 session 路径。** 拒绝。D3 禁止。
- **直接手写一份 `passed: true` 的 v2 JSON。** 拒绝。D1 与 D6 禁止。
- **用 `/Applications/Sage.app` 重跑。** 拒绝。该 artifact 不是 trial build。实测在 bootstrap
  被 `trial-mode-not-active` 拒绝。
- **不跑真实回合，保持 blocked。** 拒绝。owner 已提供凭据，探针与 builder 的缺口也补齐；
  继续 blocked 会掩盖一条已经可取得的事实。
- **用短 prompt 跑完就引用。** 拒绝。回合完成但 stream 请求为 0，D3 不成立。换成更长的
  Markdown 任务后同回合观测到 stream。

## Consequences

- `hostIntegration`: verified 0 → 1。全库第一条。
- `QDR.S01.session.streaming` 的 `integrationStatus` 仍是 `pending`：`electronAcceptance`
  与 `visualAcceptance` 仍是 pending。`hostIntegration` verified 不等于整行 integrated。
- 证据绑定的是 commit `379a3721` 的 trial artifact，不是当前 HEAD `3d354787`。未来要消除这个
  尾巴，用 HEAD 重建 trial artifact 后重跑。
- 探针与 builder 的改动有纯函数测例：
  `apps/sage-shell/test/packaged-first-run.spec.ts` 覆盖 `artifact-not-trial`、stale artifact
  的 `provesCurrentHead=false`、stream observed / not-observed 两态。12 passed，1 skipped。
- 门禁：见下方命令表。

## 命令与读数

| 命令 | 结果 |
| --- | --- |
| `DEEPSEEK_API_KEY=<env> node apps/sage-shell/test/support/packaged-first-run-probe.mjs packaging-sage/staging/Sage.app <fresh-root> <workspace> <evidence> 9334` | exit 0。send accepted；turn 19:completed；stream 1 request / 1 response / 200 / text/event-stream；host-turn evidence written |
| `cd apps/sage-shell && node scripts/test.mjs run --config vitest.electron.config.ts test/packaged-first-run.spec.ts` | 12 passed，1 skipped |
| `cd apps/sage-shell && node scripts/test.mjs run test/product-app/desktop-session.spec.tsx` | 38 passed |
| `cd apps/sage-shell && node scripts/test.mjs run test/projection-read-routes.spec.ts` | 37 passed |
| `pnpm run gate` | 见提交前最终读数；summary 由 `deriveSummary()` 重算 |

凭据只在运行进程的环境变量里使用。证据文件不含凭据值；builder 的脱敏扫描在写盘前拒绝
`sk-` 形状与机器路径。
