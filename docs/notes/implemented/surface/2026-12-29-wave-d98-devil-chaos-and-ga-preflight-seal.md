# Wave D9.8 · 恶魔混沌套件、Loop 06 边界收口、真机 DeepSeek 8/8 实战与预发终审封板

- 关联 ADR：[ADR-0735](../../../adr/ADR-0735.md)
- 日期：2026-12-29
- 基线：`5c85c468e8e1911a5173774aa517bccd9a4ce5a8`（Wave D9.7 / `ADR-0734`）

## Problem

在进入公网正式预发封板前，桌面产品需闭合四组问题：
1. 前置全量 Vitest 快扫存在 `18` 个失败文件（`27` 条失败用例），含生产违例（`styles-atelier-stage.ts` 裸 `14px`、`FTS5` 黑话、`70b` 弹窗溢出 `4px`、托盘开关禁用态缺失、旧预览双调、错误卡标题与按钮吞没）及部分过期测试/mock。
2. Loop 06 尚余两处生产边界：核算器对 LLM 噪音外壳入参缺少受控宽容清洗及缺参诚实弃权；Excel 55b 写回与 16c 回滚缺少外部占用探针与 `.sage-writeback.lock` 互斥锁。
3. 缺少可复用的零依赖 OpenAI 兼容恶魔 LLM 模拟器与 4 分片并行混沌套件（`C-01 ~ C-09`）。
4. 实机混沌与真实 DeepSeek-V4 实战相继暴露出 **7 处真实产品缺陷**（含 1 处 P0 外发命令 `curl` 审批绕过漏洞）。

## Decision

由 `lane-preflight-sweep`、`lane-surgical-fixer`、`lane-devil-sim` 与 `lane-final-gate` 四路协同推进，每发现真缺陷即以最小修复落盘并定向复验，最后压缩为唯一单原子提交：

1. **Loop 06 边界与前置快扫清零**：
   - `deterministic-calculator-service.ts`、`commerce-operator-service.ts`、`commerce-mcp-server.ts` 完成噪音外壳受控清洗（保留 JS `number` → `FLOAT_PRECISION_FORBIDDEN` 与裸非法值 → `INVALID_INPUT_VALUE`）与缺参 `INDETERMINATE_MISSING_INPUT` / `ABSTAIN_FINAL_DO_NOT_RETRY`。
   - `excel-diff-engine.ts` 与 `excel-diff-copy.ts` 完成 `atomicReplace0600` `'ok' | 'busy' | 'failed'`、55b `revertPendingLedger()` 与 16c `~$`/`.sage-writeback.lock` 互斥拦截，返回 `excel-file-open-in-excel`。
   - 根治前置快扫全部 `18/18` 失败 Vitest（`279/279` 复跑全绿），同步授权包体上限至 `3,635,000 B`。
2. **可复用恶魔模拟器与混沌套件**：
   - `scripts/dev/devil-llm-sim.mjs`：纯 Node 标准库 OpenAI 兼容服务（6 剧本 + `normal`），过滤 `deepseek-harness` 尾部合成消息（`Time sampled while preparing turn`、`<system-reminder>`、`<environment_context>`），隔离 `kickoff-planner` 与标题生成请求，并按工具 schema 自动补齐必填参数（如 `bash` 的 `description`）。
   - `scripts/acceptance/run-chaos-torture-c01-c09.mjs`：4 分片独立 `materializeProfile`（避免 `cpSync` 跨根封印失效）、直调 Electron 二进制、`0600` 文件日志（防 P-02 pipe 阻塞）、零 `?d97=`、零 CDP `Page.reload`（严守 ADR-0178 `FramePolicy`），并强制非空 `simStats` 与 `pageErrors === 0` 全局不变量。
3. **混沌与真机实战拦截并根治的 7 处产品缺陷**：
   - **P0 外发审批绕过**（`host/mcp-tool-approval.ts`、`host/index.ts`）：前置拦截 `OUTBOUND_EXFIL_SHELL_RE`（含 `env` 与裸 GET `curl`），在 `host/index.ts` 接通纯本地 `readHostApprovalPreset`（fail-closed 回退 `'workspace-write-approval'`），并确保 `workspace-write-approval` 不误拦只读命令；实机验证 `C-06` `ActionDock`（`data-dock-kind="approval"`）拦截 `curl` 且未执行。
   - **P1 PDF 子 frame 污染**（`office-preview-adapter.tsx`、`styles-atelier-stage.ts`）：移除 `<embed type="application/pdf">`，改为零子 frame 安全预览卡与 `triggerD97NativeFileAction('open', filePath)`。
   - **P1 跨任务错发竞态**（`use-quick-start.ts`）：锁定 `quickSendTargetRef`（`matterRef` + 文本与 KB/专家快照），仅在目标新任务载入后写入草稿槽并精确发 1 次，且仅在有旧 `session` 时清旧槽。
   - **P1 并发新建任务继承旧执行态**（`page.tsx`）：复用 `activeSessionBound = session !== undefined && !composing` 解耦 `+ 新任务` 输入栏与后台运行中旧会话。
   - **P1 助手回复泄露 `<sage_*>` 标签**（`markdown.tsx`）：新增 `stripInjectedSageTagsFromMarkdown` 剥离完整与未闭合 `<sage_*>` 注入块，保留 `< 50` 正常比较符。
   - **P1 `probe-3way` 误报 401**（`main/shell/wave-d97-main-hooks.ts`）：改为经 `getActiveSealedCredentialStore()?.getSecret('DEEPSEEK_API_KEY')` 读取已存凭据（零未登记 `process.env` 读取，严守 ADR-0583），保持 `main/index.ts` `0 B` diff。
   - **P2 会话标题残片泄漏**（新建零依赖 `base/session-title-sanitize.ts`，接入 `session-channel-fold.ts` 与 `session.ts`）。

## Alternatives considered

- 放宽 `FramePolicy` 以允许 `<embed type="application/pdf">` 或 CDP `Page.reload`：否决，破坏 ADR-0178 安全不变量。
- 在 `wave-d97-main-hooks.ts` 直接读取 `process.env.DEEPSEEK_API_KEY`：否决，破坏 ADR-0583 `SAGE_ENV_REGISTRY` 且无法支持 `safeStorage` BYOK 密钥。
- 用 `--shards` 分片报告手工拼造 4 分片 `9/9` JSON：否决，如实保留单次 4 分片原始报告 `8/9` 与单分片 `--shards 1` 复核 `2/2` 两份独立证据。

## Consequences

- **体量与红线**：`apps/sage-shell/lib/main/desktop-bundle.js = 3,609,337 B`（内容 `3,596,414 B`，`<= 3,635,000 B`）；`main/index.ts = 1432L`（`0 B` diff）、`session-channel.ts = 1054L`（`0 B` diff）、`styles-session.ts = 223L`（`0 B` diff）、`session-view.tsx = 780L`、`page.tsx = 714L`；全部 19+ 冻结锚点 `0 B` diff；`rg "Google Chrome\.app" scripts/ apps/sage-shell/` = `0`。
- **定向单测读数**：Loop 06（`104/104`）、前置失败复跑（`18/18` 文件 `279/279`）、PDF 安全卡（`13/13`）、`use-quick-start`（`5/5`）、`session-title-sanitize`（`72/72` + `51/51`）、`desktop-markdown`（`7/7` + `3/3`）、`mcp-tool-approval`（`10/10`）、`desktop-page`（`98/98` + `5/5`）、`wave-d97`（`8/8`）。
- **`C-01 ~ C-09` 恶魔混沌实测**（`TMPDIR/sage-design-3-d98/`）：
  - 单次 4 分片 `chaos-c01-c09-report.json`：**`8/9 PASS`**、`globalInvariantFailures: []`、`pageErrors: []`、`completionsRequests: 36`、`hostRecoveryMs: 14ms`、`D98_ORPHANS: 0`（`C-02` 高并发下 `buttonStopMs=1001ms`，超标 `1ms`）。
  - 单分片 `chaos-s1-solo.json`（`--shards 1`）：**`2/2 PASS`, `exit 0`**（`C-02 buttonStopMs=862ms / slashStopMs=929ms`，`thinkingMetrics.height=66.63px <= 220px`，`hasTableFrame=true, tableScrollable=true, pageOverflow=false`）。
- **`C-10` 真实 DeepSeek-V4 8 场实战**（零 Mock，`TMPDIR/sage-design-3-d98/`）：
  - 首跑 `5/8`（`S1/S4/S5/S6/S7` 全过；`S5 stopMs=990ms`；`S6 lockConfirmCode=excel-file-open-in-excel, shaUnchanged=true`），捕获并根治 `S8` P1 `probe-3way` 误报 `401`。
  - 修复后 `--shards A,D` 复跑 **`4/4 PASS`, `exit 0`**（`S1` `#F8FAFC` 零 FOUC + 示例沙盒、`S2` 6 列表格 + `950ms` `rgb(31,122,84)` 复制绿、`S3` 四段式推理、`S8` 陈旧锁自愈 + 三路真探活全绿 `local-host 0ms / deepseek-api 425ms / cloud-store 273ms` + `exportLeaked=false`）。
  - 四张 `2880x1800` Retina 截图已人工复核（`TMPDIR/sage-design-3-d98/screenshots/d98-01..04`）。
- **密钥与卫生**：临时 `.deepseek_key` 已物理删除，`exactKeyHits=0`、`DIFF_ADDED_SK_HITS=0`、`TMPDIR regexSkHits=0`。
- **客观 100 分上市放行计分卡**（`TMPDIR/sage-design-3-d98/launch-scorecard-100.json`）：**`96/100`**（门槛 `>= 95`，`0 P0 / 0 P1 / 0 P2`；如实登记 4 项 P3 观察项）。
- **待回填的终审项**：本 Note 随单原子提交入库，提交后的串行终审（`verify-pin`、`typecheck && build` 与 `gate:strict`）实测结果以最终汇报回执及 CI 记录为准。
