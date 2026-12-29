# Wave D9.7 · 九大闭环深度体验、弹性恢复与纵深安全

- 关联 ADR：[ADR-0734](../../../adr/ADR-0734.md)
- 日期：2026-12-29
- 基线：`3c9d052c2a13faf5b52e45d16631afcfe76ff447`（Wave D9.6 / `ADR-0733`）

## Problem

Wave D9.6 完成桌面壳层视觉与交互骨架后，面向真实高频卖家使用与公网发版还存在 9 组深度闭环缺口：
1. 权限预设与 Host 审批尚未 1:1 强绑定，流式高负载下缺乏前置 `/stop` 与长任务防休眠保活（Loop 04）。
2. 新手冷启缺少 60 秒零风险只读示例沙盒与输入框本地 53 席专家匹配（Loop 11）。
3. 双轨计费（本机 0 credits vs 付费工作流报价）、14px 上下文容量环与充值获焦水合解锁报价卡未形成闭环（Loop 12）。
4. 知识库导入缺少实时进度与扫描件 PDF 诚实告警，过程轨未展示实际装载上下文（Loop 13）。
5. 全仓导出 CSV 缺少统一 UTF-8 BOM，右侧 840px 舞台缺少多 Sheet `.xlsx` / 原生 `.pdf` 预览与 Finder 定位/外拖（Loop 14）。
6. macOS 缺乏受勿扰与 `>20s` 抑制的高价值深链通知、Dock 角标、可选菜单栏 Tray 与错过定时合并询问补跑（Loop 15）。
7. 代理环境缺少 `NO_PROXY` 回环强锁、三路连通探针、Host 自动复活守护与三段式错误恢复卡（Loop 16）。
8. 凭据入口缺少透明出境明示，诊断导出与切号缺乏硬脱敏、非受信围栏与原子清场（Loop 17）。
9. 缺少升级前 SQLite `0600` 快照回滚、69 页安全清缓存、宁静飞行离线态与运行态更新延迟锁（Loop 19）。

## Decision

采用 4 条文件正交 `share` 泳道并行实现，再于主工作树串行无冲突合入并补齐主进程统一接线、单测、门禁与真机截图：

1. **泳道 1（`d97/lane-dsh-billing`，`462794835`，12 文件）**：三档权限预设与 `alertdialog` 二次确认（默认焦点 `[取消]`）、`host/mcp-tool-approval.ts` 绑定、`composer-slash-commands.ts`（`/stop` 前置守卫、`/compact`、`/permission`）、`main/shell/power-save-keeper.ts`、双轨微标、14×14 `ComposerContextRing` 与 `session-billing-hydration.ts` 获焦水合解锁 `SessionQuoteCard`。
2. **泳道 2（`d97/lane-onboarding-kb`，`6419b0231`，13 文件）**：`main/workspace/demo-sandbox-seeder.ts`（`0o444` 只读双表 OOXML 德国站 X1 沙盒）、`composer/smart-expert-router.ts`（纯 `React.createElement`，400ms 本地匹配 53 席）、`document-parser.ts` 扫描件 PDF 诚实告警与进度点、`unified-turn-trace.tsx` 本次实际装载上下文。
3. **泳道 3（`d97/lane-files-notify`，`5a6ea134c`，19 文件）**：零 import `base/csv-bom.ts` 与 `main/files/csv-export-bom.ts` 全仓 CSV `EF BB BF`、`main/files/ooxml.ts` 多 Sheet 解析、`main/files/native-file-actions.ts`（`assertSafePath` + Finder/系统应用/`startDrag`）、`office-preview-adapter.tsx`（多 Sheet 与安全协议 `<embed type="application/pdf">`）、`main/shell/macos-notifications-tray.ts` 与 `coalesceMissedAutomationWindows` 合并补跑。
4. **泳道 4（`d97/lane-resilience-sec`，`b0b03c366`，27 文件）**：`main/runtime/proxy-and-diagnostics.ts`（`NO_PROXY` 回环强锁 + 三路探针）、`main/runtime/host-watchdog.ts`（`500/2000/5000ms` 上限 3 次）、`three-part-error-card.tsx`、`03b`/`70b` 出境明示、`main/diagnostics/diagnostic-redactor.ts`（硬脱敏/非受信围栏/外发审批/切号清场）、`main/persistence/sqlite-upgrade-snapshot.ts`（`0700/0600` 滚动 3 份快照与回滚）、69 安全清缓存、宁静飞行离线态与非打扰更新锁。
5. **集成与收敛（`lane-qa-gate`）**：
   - 新增 `apps/sage-shell/src/main/shell/wave-d97-main-hooks.ts` 统一挂载 `powerSaveKeeper`、`HostWatchdog` 状态读取、`macosNotificationsTray` 与全部已验权 `?d97=<action>` 请求分发（含 `assertSafePath` 保护），复用既有 `/.sage/diagnostics/export` 与 `/.sage/diagnostics/open-crash-dumps`（静态路由保持 `106/106`）。
   - `apps/sage-shell/src/main/index.ts` 仅增 `+2` 行（`1430L -> 1432L`）。
   - 修正 `styles-wave-d7-knowledge.ts` 中 `.d97-demo-entry-btn` 文字色（`var(--sage-brand)` → `var(--sage-tag-text)`），修复 `fashion-editorial:light` 下实测 `4.45:1` 对比度缺口，使 `10/10` 表面全绿。
   - 新增 `apps/sage-shell/test/product-app/wave-d97-depth-resilience-security.spec.tsx`（8 组硬断言，100% 导入真实生产模块）。

## Alternatives considered

- 新增独立 `/.sage/d97/*` 静态路由：拒绝，避免修改冻结的 `route-skeleton.ts` 与 `route-authority-matrix.json`（保持 `106/106`）。
- 在渲染包引入 `pdfjs-dist`：拒绝，避免突破 `desktop-bundle.js <= 3,620,000 B` 硬上限，改用 Chromium 原生安全白名单 `<embed>`。
- 在 `wave-d97-main-hooks.ts` 之外直接改写 `session-channel.ts` / `session-view.tsx` / `styles-session.ts`：拒绝，保持全部热点与冻结文件 `0 B` diff。

## Consequences

- **热点与冻结面**：`main/index.ts` `1432L`（`<= 1432L`）、`session-channel.ts` `1054L`（`0 B` diff）、`styles-session.ts` `223L`（`0 B` diff）、`session-view.tsx` `780L`（`<= 785L`，`0 B` diff）、`desktop-composer.tsx` `454L`（`<= 500L`）、`artifact-stage-pane.tsx` `661L`（`< 720L`）、`settings-models-pane.tsx` `444L`（`<= 455L`）、`add-model-credential-modal.tsx` `726L`（`< 760L`）、`desktop/` 全目录单文件 `< 800L`。全部冻结锚点文件 `0 B` diff。
- **包体**：`apps/sage-shell/lib/main/desktop-bundle.js` 实测 **`3,606,271 B`**（内容字节 `3,593,392 B`，`<= 3,620,000 B`）。
- **Tier 1 门禁实测**：
  - `verify-pin`：对照只读归档 `c2233e45eb30f9ef6b41bb80fa38682ffac521c7`（解压至 `TMPDIR/sage-soul-c2233e45`）`test/contracts-pin-integrity.spec.ts` `3/3 PASS`；`sage-shell-pin` `PASS (0 violations)`；`pin-consistency` `PASS (b830ec950faba0a46dda564be3e2d854afed94f1, 0 violations)`。
  - `typecheck` & `build`：`exit 0`（`28s`）。
  - `sage-architecture-rules`：`1020` 文件 `0` 违规；`sage-architecture-rules.test.mjs` `35/35 PASS`。
  - 静态快门禁：`craft-27` `PASS (1021 files, 0 violations)`、`bundle-footprint` `PASS (3606271 B / 3650000 B cap)`、`sage-route-authority` `PASS (106/106)`、`sage-product-boundary` `PASS (0 violations)`、`ipc-security` `PASS (0 violations)`、`sage-base-path-hygiene` `PASS (0 violations)`。
  - 变更域 Vitest：
    - `wave-d97-depth-resilience-security.spec.tsx`：`8/8 PASS` (`181ms`)
    - 回归批 1（含 `desktop-orphan-classes`、`wave-d88`、`wave-d96`、`wave-d6`、`styles-workspace`、`mcp-tool-approval`、`runtime-capabilities-backfill-and-remint` `8/8`、`desktop-wave-s5c2-settings-enterprise` `7/7`）：除 `wave-d97` 夹具修正前 1 条外其余 `8/8` 文件全绿，`wave-d97` 修正后复跑 `8/8 PASS`
    - 回归批 2（`wave-d5`、`wave-d85`、`mcp-tool-approval`、`host-supervisor`、`runtime`、`mcp-host-02-stdio-sandbox`、`wave1-security-mcp-turnmux`）：`7/7` 文件 `43/43 PASS` (`6.85s`)
  - 无头 Ego Lite：`verify-atelier3-craft.mjs --max-bundle 3620000 --report TMPDIR/sage-design-3-d97/verify-atelier3-craft-report.json` 退出 `0`（`58s`），`Surfaces: 10/10 PASS`、`800x900: home=PASS, settings=PASS`、`Wave D8.8: PASS (wfCardRadius=14px, screens=19/19, bleed=0)`、`gradients=0`、`ALL ATELIER 3.0 CRAFT ASSERTIONS PASSED.`。
- **真实 Electron Retina 四图验收**（零 `Google Chrome.app`，`2880x1800`，`pageErrors=[]`，归档于 `TMPDIR/sage-design-3-d97/`）：
  - `d97-01-dual-track-context-ring-and-smart-expert.png`（`424,911 B`）
  - `d97-02-office-multisheet-stage-and-kb-progress.png`（`423,398 B`）
  - `d97-03-help-73-3way-probe-and-redaction.png`（`445,162 B`）
  - `d97-04-security-69-storage-and-quiet-offline.png`（`557,906 B`）
- **未运行项诚实声明**：未运行 20 分钟 `gate:strict`（按任务约束留待独立排期）。兄弟仓 `Sage-Native-soul` 全程只读零写入（`HEAD == origin/main == 388f5cc6b8297ff68b78b09a7e7b7584a5a77bdf`）。
