---
title: Wave D9.5 · 真机 DeepSeek 实测 12 项缺陷全栈根治与三轮 8/8 闭环
doc_type: note
module: sage-shell
topic: wave-d95-live-deepseek-dogfooding-closure
status: implemented
created: 2026-12-29
updated: 2026-12-29
owner: self
source: human+ai
---

# Wave D9.5 · 真机 DeepSeek 实测 12 项缺陷全栈根治与三轮 8/8 闭环

对应决策：[ADR-0732](../../../adr/ADR-0732.md)。前置基线：`Sage v0.4.0`（commit `5d6b79ba6689c5e7e166f5b273df30585061f202`，[ADR-0731](../../../adr/ADR-0731.md)）。

## Problem

在 `Sage v0.4.0`（`5d6b79ba6689c5e7e166f5b273df30585061f202`）接入真实 DeepSeek 凭据的 8 场景实机走查中，初始成绩为 `1/8 PASS, 6 PARTIAL, 1 FAIL, UX 6.4/10`，定位到 12 项影响主链路可用性、安全性与视觉一致性的缺陷（`P0-1`、`P0-2`、`P1-1` 至 `P1-7`、`P2-1` 至 `P2-3`）：

1. **P0-1（流式帧超限锁死停止）**：长回复超过 512 帧时 `session/follow` 把临时 `assistant-stream` 增量计入 `MAX_BRIDGE_STREAM_FRAMES`，触发 `streamBroken=true` 并锁定 `[■ 停止]`。
2. **P0-2（短超时与不确定态卡死）**：会话控制操作复用 `5_000 ms` 短超时，且 `attempt-status` 返回 `turn-running` 或 `awaiting-evidence` 后无法及时解锁输入门禁。
3. **P1-1（冷根 `70b` 模型下拉为空）**：冷启动尚未拉到 `deepseek-official` 目录时，测试连接虽通过但模型列表为空，导致 `[保存模型]` 被禁用。
4. **P1-2（新建任务丢失工作区绑定）**：侧栏与 `工作区` 二级页新建任务未把目标工作区写入 `pendingWorkspace`，且 `workspace/create` 后异步 `readWorkspaces()` 短暂滞后可能误判未接管。
5. **P1-3（右侧舞台与旧预览并存）**：新的确定性计算器卡片与多模态交付物未自动弹出 `840px` `Live Artifact Stage`，且与旧 `512px` 预览面板缺少互斥门控。
6. **P1-4a（纯文本模型误标与默认模型不同步）**：`TEXT_ONLY_MODEL_RE` 未覆盖全部非 VL DeepSeek 模型，且设置页切换默认模型后首页指引与输入栏模型标签未即时刷新。
7. **P1-4b（窗口失焦暂停轮询与流同步）**：`document.hidden === true` 时暂停了仍在执行的会话轮询，切回前台未立即唤醒。
8. **P1-5（`workspace-write` 审批缺口与 Excel 跨窗刷新）**：`installMcpToolApproval` 仅拦截 `mcp__*` 写工具，未把 `workspace-write` 下的文件写入与可变 shell 命令（含 `/usr/bin/python3`、`/bin/rm` 等绝对路径调用）升级为 `ask`；Excel 回写或撤销后工作区文件页未即时刷新快照列表。
9. **P1-6（侧边追问引用错误与升任务 CAS 冲突）**：打开侧边追问时可能引用状态摘要（例如 `已完成 · 用时 11 秒`）而非选区或助手正文；`promoteSideChatToTask` 后再次 `context/select` 可能触发过期 CAS 拒绝。
10. **P1-7（`local-byok` 重启掉登与陈旧锁阻塞）**：未打包或重启后 `urn:sage:local-byok` 会话未持久化恢复；已退出进程的陈旧 `root-lock.json` 未自动自愈，拒绝弹窗也缺少锁文件事实与一键清理重启入口。
11. **P2-1（默认主题外观）**：新根默认 `theme` 仍为 `'system'`，在深色宿主机下未默认落到浅色 `'light'` 商务体系。
12. **P2-2 / P2-3（复制成功色与 Excel 浮点尾噪）**：高优先级按钮样式覆盖了 `[data-copy-state="copied"]` 的 `var(--sage-success)` 反馈色；OOXML `<v>` 数值文本直接透出 `79.90000000000001` 等 IEEE-754 浮点尾噪。

首轮真机复测后又进一步暴露出两批关键问题：
- **Round 1 发现（`D95-01..06`）**：`70b` 先调 `saveProviderModels` 后存凭据、`adopt.ts` 给人工 `NSOpenPanel` 挂 `5s` 超时、6 列文本表窄压、MCP `INDETERMINATE_MISSING_INPUT` 触发 32 次重试、新任务与升格任务首条发送锁死在 `结果未知`、`16c` 按钮溢出。
- **Round 2 阻塞根因（`D95-R2-01`）与 P3 细节（`D95-R2-02/03/05`）**：`apps/sage-shell/config/shell.cordis.patch.yml` 声明的 `hooks-claude-code` / `hooks-codex` 指向宿主 `os.homedir()/.claude/settings.json` 与 `.codex/hooks.json`，在 `sandbox-exec` 内拉起开发者 CLI hook，导致第 2 个及后续 `session/create` 调用挂起 `> 30,000ms` 并返回 `bridge-result-unknown`。另有 3 项 P3 体验问题：`70b` 保存前下拉单行未同步勾选、`.md-copy-btn` 点击后 `0.6s` 回落默认色、`338px` 文件栏中 `.xlsx` 文件名截断为 `d..`。`D95-R2-04`（`K2 -> [REDACTED]`）属冻结契约 `RULE-KNOWLEDGE-TIER`（`contracts-pin.json` `44/44`）强制要求，不计为缺陷。

## Decision

Wave D9.5 全程以 `5d6b79ba6689c5e7e166f5b273df30585061f202`（`v0.4.0`）为基线，历经 Wave 1 三路并行修复、Round 1 门禁修正、Round 2 实测修复与 Round 3 根因隔离，最终在 `b074be5158ea0cdac9b7da5a1b20acb6eadb0626` 达成总 diff `74 files changed, 3317 insertions(+), 277 deletions(-)` 与真机 **`8/8 PASS`**：

1. **Group A（`40a3c2f05ceb6ba4d2936db2eb21807ae0321308`：P0-1 / P0-2 / P1-4b）**：
   - `bridge-endpoints.ts` 的 `session/follow` 支持可选 `assistantStream?: boolean`（默认 `true`），跳过把 `assistant-stream` 增量帧计入 `MAX_BRIDGE_STREAM_FRAMES`（非增量帧与其他端点维持 `256` 上限）。
   - `main/session/session-channel.ts` 与 `main/session/side-chats.ts` 停止把 `assistant-stream` 压入持久化 `frames` 缓冲（`session-channel` 传入 `assistantStream: false`，`side-chats` 在 `onFrame` 中捕获实时流文本），将持久帧上限升至 `4096`，且在仅因批次上限触发溢出并对账完整时把 `streamBroken` 复原为 `false`。
   - `session-transport.ts` 把 `stop` 动作与 `!session.canSubmit` 解耦，复用既有 `/.sage/session/stop`；`session-controller.ts` 独立处理 `kind === 'stop'`，不被 `inFlight`、`uncertainMatters` 或 `!canSubmit` 拦截，且在空 `paused` 态发消息时自动恢复后发送。
   - `product/contracts.ts` 保留 `SAGE_REQUEST_TIMEOUT_MS = 5_000` 并新增 `SAGE_SESSION_OPERATION_TIMEOUT_MS = 30_000`；`resolveUncertainty` 在 `active === null`、`turn-running` / `turn-ended` 或持久状态推进时解锁；`document.hidden === true` 且存在活跃运行期间保持轮询与流同步，恢复可见立即 `wakeNow()`。
2. **Group B（`29cecad8a9c97f0f3e7b06f881d63169dd121851`：P1-1 / P1-2 后端 / P1-4a 事件 / P1-7）**：
   - `settings-models.ts` 与 `settings-models-route-mutations.ts` 导出 `BUILTIN_DEEPSEEK_FALLBACK_MODELS`（`deepseek-chat`、`deepseek-reasoner`），支持 `allowFallback: true` 与测试通过自动勾选。
   - `model-routes.ts` 导出 `MODEL_DEFAULT_CHANGED_EVENT = 'sage:model-default-changed'`，`home-guide.ts` 与 `model-selector.tsx` 订阅刷新默认模型标签。
   - `workspace-adoption.ts` 在 `workspace/create` 成功后对 `readWorkspaces()` 最多短轮询 4 次（`20ms`），无冲突时凭权威返回值返回 `adopted`。
   - `token-vault-persistence.ts` 复用既有 `authoritySessionVault`（零新增 `$SAGE_ROOT` 文件名）：加密器可用时走 `safeStorage`，`cipher === null` 时仅保存零密钥 `0600` 元数据信封并严拒非空 token。
   - `root-lock-startup.ts` 默认对已退出 PID 的普通非符号链接陈旧 `root-lock.json` 执行一次安全自愈；`root-lock-recovery.ts` 展示锁文件与占用 `PID`，并提供「清理陈旧锁并继续」恢复入口。
3. **Group C + D 与 Verifier 复修（`949d83ab89fea6c98d9d3a37fe8d0ac56abca4b3`、`37771c262801fca77dfdc605db052f8f476500ad`：P1-2 前端 / P1-3 / P1-4a 正则 / P1-5 / P1-6 / P2-1 / P2-2 / P2-3）**：
   - `composer-workspace-pick.ts` 与 `page.tsx` 通过 `selectWorkspace` / `newTaskInWorkspace` 绑定工作区；`resolveStageAutoOpenCandidate` 与 `useDeliverableStageAutoOpen` 驱动 `840px` `Live Artifact Stage` 并与旧 `512px` 预览严格互斥。
   - `composer-runtime-bar.tsx` 扩展 `TEXT_ONLY_MODEL_RE` 覆盖非 VL DeepSeek 模型（保留 `deepseek-vl` 为多模态）；`desktop-composer.tsx` 移除 `[■ 停止]` 禁用门控。
   - `host/mcp-tool-approval.ts` 在 `workspace-write` 下将文件写入与可变 shell 命令（含 `/usr/bin/python3`、`/bin/rm`、`/bin/mv`、`/bin/cp` 绝对路径调用）升级为 `ask`。
   - `excel-diff-wiring.ts` 与 `excel-diff-panel.tsx` 通过 `parentWindow` 与 `BroadcastChannel('sage:excel-writeback-sync')` 刷新工作区快照；`resolveSideChatQuotedExcerpt` 排除 `turnStatusSummary`；`selectMatterWithCasRetry` 使用 `preferReadFirst: true`。
   - `DEFAULT_DISPLAY_PREFERENCE_VALUES.theme` 设为 `'light'`（保留 `style: 'sage'`）；提升 `[data-copy-state="copied"]` 高特异性着色；`ooxml.ts` 导出 `normalizeExcelFloatDisplay` 清洗 IEEE-754 尾噪。
4. **收口补齐与 Round 1 修正（`40fee5a8071ae5ed7538b27b5a4d5ecfb6ab9c59`、`2c6f97cb0450b8d5404ac94c0fac503c23ebb9ef`）**：
   - 补齐 `WorkspacePage` 二级页 `onNewTaskInWorkspace` 绑定、12 项回归规格 `wave-d95-live-llm-defects-closure.spec.tsx` 与 `ADR-0732`。
   - `2c6f97cb0` 清理 `host/` 导入边界、行数上限与帧计数断言，并补齐 `docs/adr/README.md` 索引行。
5. **Round 2 实测修复（`dfa8341137926b761b6b3be914f04aeed3982d3d`：`D95-01..06`，18 文件 `+332/-43`）**：
   - `settings-models-route-mutations.ts` 与 `add-model-credential-modal.tsx` 调整为先存凭据再写模型列表并对齐目录标签。
   - `matter/adopt.ts` 将人工 `NSOpenPanel` 调用超时调为 `SAGE_WORKSPACE_PICK_TIMEOUT_MS = 125_000`（不再受 `5s` 误中止）。
   - `main/commerce-mcp-server.ts` 对 `INDETERMINATE_MISSING_INPUT` 返回 `ABSTAIN_FINAL_DO_NOT_RETRY` 阻断重复重试（并在参数错误时补充 JSON 期望形态）；`DeterministicCalculatorCard.tsx` 在点击 `补充头程必填依据` 时直接展开内联表单。
   - `main/runtime/host-process.ts` 为 `session/create`、`session/prompt`、`session/cancel`、`session/resume`、`sideChat/create`、`sideChat/prompt`、`commands/execute`、`workspace/create` 设置 `SESSION_BRIDGE_CALL_TIMEOUT_MS = 30_000`。
   - `main/index.ts`（`+1/-2`，现 `1430L <= 1432L`）将 `attempt.observedTurnEndEdge` 比较改为 `foldEdge !== (attempt.observedTurnEndEdge ?? null)`，解除首轮边界 `undefined` 误判。
   - `styles-atelier-stage.ts` 与 `styles-workspace.ts` 改善 6 列宽表局部滚动与 `16c` 按钮不换行布局。
6. **Round 3 根因隔离与 P3 收口（`b074be5158ea0cdac9b7da5a1b20acb6eadb0626`：`D95-R2-01/02/03/05`，8 文件 `+110/-24`）**：
   - **`D95-R2-01`（P1 根因闭合）**：保持 `apps/sage-shell/config/shell.cordis.patch.yml` **`0 B` diff**（`sha256:64a03a641e457fcccd4715c26b25ecfd906f4a2f2c5016be65bd213f1682767c`，保护 Ed25519 签名的 `runtimeDescriptorDigest`）。在 `apps/sage-shell/src/host/composition.ts`（`176L`）新增 `buildRootScopedHookIsolationRows(input.home)` 并紧随 `COMMERCIAL_HOST_HARDENING_ROWS` 展开（位于 `expertPresetsPatchPath` / `localPatchPath` 之前，遵循 `ADR-0162` 覆盖顺序），将 `hooks-claude-code` 与 `hooks-codex` 的 `configPath` 隔离到 `$DSH_HOME`（`$SAGE_ROOT/harness`），文件不存在时设 `disabled: true`。同步在 `apps/sage-shell/test/composition.spec.ts`（`212L`）更新 `ids(patches)` 预期顺序。实测 `session/create` 从 `> 30,000ms` 超时降至 **`3–9ms`**（冷启 `agt-024` **`23ms`**），全程零 `claude-native-bootstrap.js` 进程。
   - **`D95-R2-02`（P3）**：在 `settings-models-route-mutations.ts`（`279L`）导出 `reconcileDeepseekModelIds` 并接入 `loadDeepseekCatalogModels` 与 `submitDeepseekProviderModels`；在 `add-model-credential-modal.tsx`（`712L`）新增 `allDeepseekChecked`（`.every(...)`）驱动 `全选` 状态。遗留 P3 跟进见下文 `applyFallback()`。
   - **`D95-R2-03`（P3）**：在 `styles-atelier-stage.ts`（`187L`）与 `styles-lifecycle.ts`（`304L`）将复制态规则提升为 `html:root .sage-desktop.sage-desktop :is(.text-button,.md-copy-btn,.artifact-trigger-cta,.icon-button)[data-copy-state="copied"]`（含 `:hover:not(:disabled)` 与 `:focus-visible`），零 `!important`。
   - **`D95-R2-05`（P3）**：在 `styles-workspace.ts`（`106L`）让 `.ws-files-row` 允许换行（`flex-wrap:wrap;row-gap:4px;column-gap:8px;padding:8px 12px`），并将 `.ws-files-row > button:first-child` 设为 `min-width:min(168px,100%);flex:1 1 168px`。
   - **`D95-R2-04`（不予修改）**：`K2 -> [REDACTED]` 由冻结契约 `RULE-KNOWLEDGE-TIER`（`contracts-pin.json` `44/44`，`apps/sage-shell/src/domain/seller-sanitization-pipeline.ts:80`）强制要求，保持零改动。
   - 在 `wave-d95-live-llm-defects-closure.spec.tsx`（`750L`，`14` 条用例）追加 `D95-R2-01/02/03/05` 回归断言。

## Alternatives considered

- **直接修改 `apps/sage-shell/config/shell.cordis.patch.yml` 禁用或重写 hooks**：否决。该文件参与 Ed25519 签名的 `runtimeDescriptorDigest`，改写任何字节都会破坏描述符签名校验；改为在 `src/host/composition.ts` 追加覆盖行隔离至 `$DSH_HOME`。
- **放宽 `MAX_BRIDGE_STREAM_FRAMES` 至数万帧来掩盖 `assistant-stream` 计数**：否决。临时流式增量不应挤占持久帧配额。
- **在 `local-byok` 持久化中保存明文 token 或新增 `$SAGE_ROOT` 文件**：否决。破坏零明文红线与 `sage-data-isolation` 注册表。
- **在 CSS 中使用 `!important` 修复复制态颜色**：否决。使用 `html:root .sage-desktop.sage-desktop` 复合选择器覆盖默认/悬停/聚焦态即可。
- **放宽 `RULE-KNOWLEDGE-TIER` 消除 `K2 -> [REDACTED]`（`D95-R2-04`）**：否决。`contracts-pin.json` `44/44` 属冻结契约硬约束。

## Consequences

- **真实 DeepSeek 8 场景演进（零 Mock、零 `Google Chrome.app`）**：
  - `v0.4.0`（`5d6b79ba6689c5e7e166f5b273df30585061f202`）：`1/8 PASS, 6 PARTIAL, 1 FAIL, UX 6.4/10`
  - Round 1（`2c6f97cb0`）：`3/8 PASS, 5 PARTIAL, 0 FAIL, UX 7.6/10`
  - Round 2（`dfa834113`）：`6/8 PASS, 2 PARTIAL, 0 FAIL, UX 8.5/10`
  - Round 3（`b074be515`）：**`8/8 PASS, 0 PARTIAL, 0 FAIL, UX 9.1/10`**
- **冻结红线与体量指标（`b074be515` 实测）**：
  - `shell.cordis.patch.yml`、`contracts-pin.json`（`44/44`）、`packaging-sage/product.json`（`"0.4.0"`）、`assets/sage/manifest.json`、`docs/evidence/dev-00` 与 `styles-session.ts`（`223L <= 240L`）保持 `0 B` diff。
  - `main/index.ts` 为 `1430L`（`<= 1432L`，仅 Round 2 `3` 行边界修复）、`session-channel.ts` 为 `1054L`（`< 1060L`）、`desktop/` 最大单文件为 `774L`（`store-run-contract.ts`，`< 800L`）。
  - 关键触及文件：`page.tsx` `762L`、`session-view.tsx` `772L`、`artifact-stage-pane.tsx` `750L`、`session-controller.ts` `748L`、`add-model-credential-modal.tsx` `712L`、`desktop-composer.tsx` `566L`、`composition.ts` `176L`、`settings-models-route-mutations.ts` `279L`、`styles-atelier-stage.ts` `187L`、`styles-lifecycle.ts` `304L`、`styles-workspace.ts` `106L`。
  - `desktop-bundle.js = 3,523,456 B`（`<= 3,580,000 B`）；Round 3 改动 CSS 文件零 `!important`；`host/` 零新增越界 import。
- **非阻塞后续跟进（零 P0/P1 遗留）**：
  1. `D95-R2-02`（P3）：`apps/sage-shell/src/product/app/desktop/settings/settings-models-route-mutations.ts:214` 的 `applyFallback()` 未调用 `reconcileDeepseekModelIds`，走回退目录时保存前单行复选框仍未勾选。
  2. `D95-R3-01`（P2）：`S5` 排队任务卡片可见 `<sage_context_bar>` 系统标签，需在排队卡片渲染侧剥离。
  3. `D95-R3-02`（P2）：`S7` 粘贴 `2,090` 字文本芯片后持久化草稿触发 `POST /.sage/settings` HTTP `413`。

## Verification

### 1. Round 3 真机 DeepSeek 8 场景复考矩阵（`b074be515`，来自 `#51`）

安全与卫生实测：`exactKeyHits=0`、`regexSkHits=0`（用户数据/JSON/SQLite/日志/报告均 `0` 命中；另排除物化依赖 `node_modules/@img/sharp-libvips-darwin-arm64/lib/libvips-cpp.8.18.7.dylib` 中的 2 处无关二进制命中）、`reportKeyHits=0`、`claudeNativeBootstrap=false`、`boot2Errors=0`、`orphanProcessClean=true`、`repoClean=true`，测试密钥 `.deepseek_key` 已由协调员在验证后删除（`#52`；`#51` 终测阶段暂留待删）。

物化校验：`<SAGE_ROOT>/harness/profiles/.sage-generations/3b3757a9-3204-42b4-84bb-20b1d02c56f3/sage-host/host/composition.js` 含 `buildRootScopedHookIsolationRows`（`hooks-claude-code` / `hooks-codex`），全程零 `claude-native-bootstrap.js` 进程。

| # | 场景 | v0.4.0 | R1 (`2c6f97cb0`) | R2 (`dfa834113`) | R3 (`b074be515`) | Round 3 关键实证 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 冷根浅色主题 + `70b` 首次保存 | PARTIAL | PARTIAL | PASS | PASS | `#F8FAFC`、`warmBleed=0`、`149ms` 回执、`已选择 2 个模型`、首次 `[保存模型]` 成功（`hasNag=false`）；注 `D95-R2-02`（P3）`applyFallback()` 第 `214` 行 |
| 2 | `NSOpenPanel >6.5s` + 6 列表格 + `1.0s` 复制绿 | PARTIAL | PARTIAL | PASS | PASS | `>6.5s` 安全；6 列 `108/157/104/104/138/96px`、`wrapW=678 wrapScrollW=707`、`1440==1440`、零 `<sage_*>` 泄漏；`D95-R2-03` `.md-copy-btn` 在 `1,000ms` 保持 `rgb(31,122,84)`（`#1F7A54`） |
| 3 | `DeepSeek-V4-Pro` 广播 + 推理轨迹栏 | PASS | PASS | PASS | PASS | 即时显示 `DeepSeek-V4-Pro`；`ThinkingTraceRail` 自动折叠（`open=false`，`已完成 · 用时 23 秒`），`29.2s` / `2,677` 字 |
| 4 | MCP 缺参弃权（零重试）+ `840px` 双舞台 | PARTIAL | PARTIAL | PASS | PASS | `retryCards=0`、`52+548+840=1440px` 自动开舞台、诚实显示 `—`（`calc-1688-tiered-v1.0.0`）、`[补充头程必填依据]` 预填输入栏 |
| 5 | 全新 S5 首条发送 + 队列 + 停止 + 识图守卫 | FAIL | PARTIAL | PARTIAL | **PASS** | `D95-R2-01` 闭合：首条发送 `{"state":"accepted"}`、`3,536ms` 吐出 `268` live tokens（零 `bridge-result-unknown`）；`队列 1`；`[■ 停止]` 即时中止并恢复输入；琥珀色 `当前模型不支持识图`（零 `400`）；注 `D95-R3-01`（P2） |
| 6 | `.xlsx` ActionDock + `16c` 可读文件名 + `55b` + 回滚 | PARTIAL | PASS | PASS | PASS | ActionDock `4s`；`D95-R2-05` `de-x1-profit.draft.xlsx` 与 `de-x1-profit.xlsx` 完整可读 `256px`（`338px` 栏内，`rightOk=true`）；`55b` `79.9->76.9 (-3.0)` 零尾噪；`16c` 自动刷新 `1 条可回滚`；SHA-256 `60ba7bf2… -> 412a216b… -> 60ba7bf2…` 字节精确还原 |
| 7 | 侧边追问升任务 + 升格首条发送 + 粘贴 + `⌘K` | PARTIAL | PARTIAL | PARTIAL | **PASS** | `D95-R2-01` 闭合：升格 `switched=true, hasCas=false`、干净摘要标题、首条 DeepSeek 发送 `{"state":"accepted"}`、`6,035ms` 实时推理并进入 ActionDock `待确认`；`粘贴文本 · 2,090 字`；`⌘K` `专家（53）` 与真实任务；注 `D95-R3-02`（P2） |
| 8 | 陈旧锁自愈 + 重启持久化 | PARTIAL | PASS | PASS | PASS | 死锁 `pid:999999` 自动愈合为 `pid:72018`；`3,045ms` 直达 `03` 首页（`isLoginS001=false`）、`#F8FAFC` `sage`、3 条任务与 S2 `5` 回复/`5` 轨迹栏完整保留、`boot2Errors=0`、正常 `SIGTERM` 移除 `root-lock.json` |

### 2. 自动化门禁与单测记录

- **Wave 1 分支（`#6`、`#7`、`#8`、`#10`、`#11`）**：`engine-p0` 定向 14 文件 `316/316`；`boot-models-ws` 定向 7 文件 `116/116`；`stage-ux-excel` 定向 `308/309`（`excel-diff-engine` `31/31`、`mcp-tool-approval` `8/8`、`wave-d4` `6/6`）。
- **Round 3 提交 `b074be515`（`#48`、`#49`）**：
  - `pnpm --dir apps/sage-shell run typecheck`（`tsc --noEmit`）：`PASS`（exit `0`）。
  - `pnpm --dir apps/sage-shell run build`（`tsc && node scripts/build-renderer.mjs`）：`PASS`（`desktop-bundle.js = 3,523,456 B <= 3,580,000 B`）。
  - `CI=1 pnpm --dir apps/sage-shell exec vitest run test/composition.spec.ts test/product-app/wave-d95-live-llm-defects-closure.spec.tsx test/session-prompt-compatibility.spec.ts test/product-app/desktop-settings-model-routes.spec.tsx`：`4/4` 测试文件、`71/71` 用例 `PASS`（`5.21s`；含 `desktop-settings-model-routes` `28`、`wave-d95` `14`、`session-prompt-compatibility` `16`、`composition` `13`）。
- **最终干净 HEAD Tier 2（`CI=1 pnpm run gate:strict`）**：**待合入压缩（post-squash）后在最终干净 HEAD 实跑**；本文不预填未运行结果或数字。
