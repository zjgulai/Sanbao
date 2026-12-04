---
title: Sage Chat-UI / UX 与动态执行面全维度优化执行票据（Phase A / B / C）
doc_type: workflow
module: sage-shell
topic: chat-ui-ux-dynamic-surface-tickets
status: stable
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# Sage Chat-UI / UX 与动态执行面全维度优化执行票据

- 日期：2026-11-30
- 状态：stable（执行排期与票据定义已于 2026-11-30 签认；代码实施未开始）
- 决策：[ADR-0585](../adr/ADR-0585.md)（整合承接 [ADR-0546](../adr/ADR-0546.md) 与 [G-Design 拍板材料](../design-loop/2026-11-28-g-design-session-merge/README.md)）
- 规范面：[全维度规格](../specs/2026-11-30-chat-ui-ux-dynamic-surface-spec.md)（下文简称「规格 §x」）
- 方案面：[全维度优化方案](2026-11-30-chat-ui-ux-dynamic-surface-plan.md)
- 路径缩写：`S/` = `apps/sage-shell/src/product/app/desktop/session/`；`P/` = `apps/sage-shell/src/product/app/desktop/`；`M/` = `apps/sage-shell/src/main/`；`AS/` = `apps/sage-shell/src/appservice/`；`T/` = `apps/sage-shell/test/`。

---

## 0. 执行总纲与并行协调边界

### 0.1 与既有票据的承接关系

| 既有票据源 | 本执行包承接方式 | 状态说明 |
| --- | --- | --- |
| `X-C01`–`X-C06`、`X-C14`（Phase-1 立即段） | 已合入基线（[session-copy.ts](../../apps/sage-shell/src/product/app/desktop/session/session-copy.ts)、[session-assembly.ts](../../apps/sage-shell/src/product/app/desktop/session/session-assembly.ts)、[session-card-registry.tsx](../../apps/sage-shell/src/product/app/desktop/session/session-card-registry.tsx)、[session-title-edit.tsx](../../apps/sage-shell/src/product/app/desktop/session/session-title-edit.tsx)） | 保留成果，在 Phase A 增量扩展，不推倒重写 |
| `M1 (C07 + BR-08)`、`C08`–`C11` | 整合升版为 **Phase A（`CUX-01`–`CUX-07`）前置预制** + **Phase B（`CUX-08`–`CUX-11`）合并切换** | `CUX-08` 等价且完整覆盖原 `M1` 与 `BR-08` 45 帧 |
| `C12`–`C18`（main 段） | 整合升版为 **Phase C（`CUX-12`–`CUX-17`）**（原 `C14` 标题编辑前端已落地，合并复核） | 等 `main` / `L2` 路由授权矩阵并行收口后启动 |

### 0.2 串行锁点与并行零冲突红线

- **L1（宿主 IPC 桥）**：`src/protocol.ts` + `src/host/bridge-endpoints.ts`。仅 `CUX-15` 若通知深链需要桥端点才可能触碰；绝不改 `vendor/dsh-desktop.pin`。
- **L2（路由与授权矩阵）**：`AS/route-authority-matrix.json` + `M/authority/action-authority-table.ts` + `AS/route-skeleton.ts`。仅 Phase C（`CUX-13`–`CUX-16`）串行触碰；Phase A/B 严禁改动。
- **L3（行数与名册门禁）**：`P/styles.ts`（793/800）、`S/session-view.tsx`（790/800）、`P/composer/desktop-composer.tsx`（762/800）、`P/page.tsx`（795/800）、`M/index.ts`（1616/1680）。一律遵守「先建子模块 / 先删后增」，新文件只进已登记模块目录（`session/`、`composer/`、`ui/`、`main/`）。
- **L4（包体预算）**：原上限 `5,430,000` 字节（[ADR-0547](../adr/ADR-0547.md)）已在 `CUX-01`–`04` 实测 `5,433,197` 字节时依规由 [ADR-0591](../adr/ADR-0591.md) 上调至 `5,460,000` 字节；Phase B 删除 4 处旧过程块后继续核验。
- **L5（并行避让）**：Phase A 禁止触碰 `P/page.tsx`、`S/session-view.tsx`、`M/` 与 `AS/`，从而与正在进行的 `BR-54–78`（数据根守卫）、`AW-06b`（写者台账）、`NA-00–11`（Native Agent 缺口）保持**文件级零交集**。

### 0.3 依赖图（DAG）

```text
Phase A（立即开工 · 零并行冲突）：
  CUX-01 (styles-session + 主题/尺度集成) ──┬──> CUX-04 (核心脊柱与成果/并行/状态卡预制)
                                           ├──> CUX-05 (Action Dock 决策舱：审批/估算9态/澄清/额度)
                                           ├──> CUX-06 (交付验收8态/Playbook4态/审核5态/建议/空态)
                                           └──> CUX-07 (右栏6-Tab收敛与侧聊覆层抽屉预制)
  CUX-02 (流式无缝交接 Settling Bridge + rAF 帧合并) [独立]
  CUX-03 (MarkdownText 语言头/排版 + 全会话线性图标清零 + 扩展禁词) [依赖 CUX-01]

                    ┌── 等待 BR-03 数据根守卫解锁 ──┐
Phase B（主列合并波）：
  (CUX-02..07 + BR-03 + BR-07) ──> CUX-08 (M1 主列切换 + 删旧4重复块 + Action Dock 接线)
                                       ├──> CUX-09 (成果首次自动预览 + 右栏6-Tab与侧聊覆层接线)
                                       └──> CUX-10 (12轮视口折叠 + 滚顶分页 + 空态模板卡激活)
  (CUX-08 + CUX-09 + CUX-10) ──> CUX-11 (包体核验/预算裁决 + 45帧×6风格×深浅×空闲60s 总验收)

                    ┌── 等待 main / L2 矩阵并行收口 ──┐
Phase C（实时与跨会话波 · L2 串行合入）：
  CUX-08 ──> CUX-12 (B1: SSE tool/attention 提示帧，250ms 节流重读)
  CUX-08 ──> CUX-13 (B2: main 审批摘要投影，L2 串行)
  CUX-08 ──> CUX-14 (B4: 模型生成后续建议，L2 串行)
  (CUX-08 + CUX-12) ──> CUX-15 (B5: 跨任务「等你处理」侧栏入口 + 通知深链 + A12捎带，L2 串行)
  CUX-03 ──> CUX-16 (B6: 首轮 send 带 agentPreset，L2 串行；含 C14 标题持久化对齐复核)
  CUX-08 ──> CUX-17 (B7: 运行中「插话」steer 主副钮)
```

### 0.4 每票通用验收口径

1. 定向 `cd apps/sage-shell && node scripts/test.mjs run <spec>` 全绿（必须覆盖本票正反例）。
2. `pnpm --dir apps/sage-shell typecheck && pnpm --dir apps/sage-shell build` 退出码 `0`。
3. `pnpm run gate` 退出码 `0`（Phase B 终验另加 `pnpm run gate:full` 含 `sage-idle-render`）。
4. 涉及视觉的票据须附隔离组件或隔离实例在亮/暗模式与 `prefers-reduced-motion` 下的截图；未运行项如实写「未运行」及原因。

---

## 1. Phase A · 独立预制波（可立即开工，零冲突）

### CUX-01 · 会话独立样式表 `styles-session.ts` 与三级视觉层次底座（已完成 `done` · 2026-12-01）

- **交付证据**：新建 `S/styles-session.ts`（73 行，L0/L1/L2 三级卡片、Action Dock、Side-Chat 抽屉、Markdown 代码语言头/表格、深色 WCAG AA 安全色盘、`[data-executing="true"]` 动画含 `prefers-reduced-motion`；Phase A 暂不入 `P/styles.ts`，留待 `CUX-08` 随删旧块合入），接入 `T/theme-tokens.spec.ts` 与 `T/product-app/desktop-design-scale.spec.ts`，新建 `T/product-app/styles-session.spec.ts` 全绿（3/3 文件、14/14 用例）。
- **依赖**：无。
- **对应**：规格 §3.1–3.3；[ADR-0575](../adr/ADR-0575.md) 4px 栅格与焦环规范。
- **允许文件**：`S/styles-session.ts`（新）、`P/styles.ts`（净增 ≤ 2 行，须同时迁出或精简等量既有 `.session-*` 旧注释/死声明保 `< 800`）、`T/theme-tokens.spec.ts`、`T/product-app/desktop-design-scale.spec.ts`、`T/product-app/styles-session.spec.ts`（新）。
- **实施方案**：
  1. 新建 `S/styles-session.ts`，声明 Editorial Task Canvas 三级层次类：`.sage-chat-user-bubble`（`--sage-bubble` + `--sage-ink`）、`.sage-chat-turn-status`、`.sage-chat-card-l1`、`.sage-chat-card-l2[data-tone="warning|danger|brand|success"]`（`3px` 左色条 + `color-mix(in srgb, ... 10%, var(--sage-surface))`）、`.sage-action-dock`、`.sage-side-chat-drawer`、`.sage-streaming-cursor`（仅 `[data-executing="true"]` 激活）。
  2. 将 `styles-session.ts` 接入 `styles.ts` 汇总串末尾，并同步加入 `theme-tokens.spec.ts` 与 `desktop-design-scale.spec.ts` 扫描白名单。
  3. 校验全部间距为 `4px` 倍数、字号在 `11/12/13/14/16/20/28`、圆角在 `6/10/14/999`、零字面色值、深色模式正文仅用 `--sage-ink`/`--sage-muted`。
- **Red → Green**：插入字面 hex、非 4px 间距或越阶字号时，两项尺度/token 单测必红；清零后全部通过且 `styles.ts < 800` 行。
- **锁点**：L3（`styles.ts` 现 793 行）。
- **停止条件**：`styles.ts` 行数触及 798 而未先迁出旧规则。

### CUX-02 · 流式无缝交接（Settling Bridge）与 rAF 帧合并引擎（已完成 `done` · 2026-12-01）

- **交付证据**：新建 `S/session-stream-buffer.ts`（`StreamRenderPhase`、纯 rAF 帧合并、`enterSettling(): boolean` 与 4,000ms 兜底清理、`dispose` 零残留）；更新 `S/session-controller.ts` 在流结束有缓冲内容时进 `'settling'` 并触发后台刷新、基于基线指纹防第二轮误清；对齐 `T/product-app/desktop-session.spec.tsx:256-379`，新建 `T/product-app/session-stream-buffer.spec.tsx` 全绿（3/3 文件、54/54 用例）。
- **依赖**：无。
- **对应**：规格 §4.1、§8.1（C1、C2、C10）。
- **允许文件**：`S/session-controller.ts`、`S/session-stream-buffer.ts`（新，纯状态机或轻量 hook）、`T/product-app/session-stream-buffer.spec.tsx`（新）。
- **实施方案**：
  1. 新建 `S/session-stream-buffer.ts`：管理 `StreamRenderPhase`（`idle | thinking | streaming | settling | durable`）、rAF 帧合并队列（仅在流接收期间按需调度一帧 `requestAnimationFrame`，结束/卸载立即 `cancelAnimationFrame`）与 `4,000ms` 兜底超时保护。
  2. 修改 `session-controller.ts`：SSE 结束时不再直接 `setStreamingText(null)`，改进入 `'settling'` 并立即调用 `refresh('background')`；收到新 `turns`/`messages` 结算状态、切换 `matterRef`、登出或 `streamBroken` 时无缝退出 `'settling'`。
- **Red → Green**：复现旧行为（SSE 结束即变 `null` 出现 1 帧空内容）为 Red；接入缓冲后，流结束至下一次 poll 返回前文本连续可见、耐久到达后按 C2 精确替换、4s 无响应自动清理、空闲态 rAF 注册数为 0 为 Green。
- **锁点**：无。
- **停止条件**：发现空转递归 rAF 风险。

### CUX-03 · `MarkdownText` 流式稳定性、全会话线性图标清零与扩展禁词（已完成 `done` · 2026-12-01）

- **交付证据**：`P/ui/icons.tsx` 新增 `fork` 1.5px 路径；`markdown.tsx` 代码头显示 `.md-code-lang`、引用胶囊带线性文件图标；`S/session-copy.ts` 新增审批三行模板/`formatModelQueueRetry`/`formatReceiptTime`；清理 `session-reply-actions.tsx`、`session-message-items.tsx`、`session-control-sections.tsx`（592/700 行）字符图标与工程词，原文留于 `[data-tech-detail="true"]`；扩展 `session-copy-voice-gate.spec.tsx` 与新建 `markdown-stream.spec.tsx` 全绿。
- **依赖**：CUX-01。
- **对应**：规格 §3.4、§4.2、§7、扩展 `X-C01` / `X-C02`。
- **允许文件**：`apps/sage-shell/src/product/app/markdown.tsx`、`P/ui/icons.tsx`（仅在缺 `fork` 图标时增 1 个 1.5px 路径）、`S/session-copy.ts`、`S/session-reply-actions.tsx`、`S/session-message-items.tsx`、`S/session-control-sections.tsx`、`T/product-app/session-copy-voice-gate.spec.tsx`、`T/product-app/markdown-stream.spec.tsx`（新）。
- **实施方案**：
  1. `markdown.tsx`：`CodeBlockPre` 从 `language-*` 提取语言显示在头部栏左侧；调整 `.reply-body code` 内边距为 `0 4px` 修正中文行高；`.md-table-wrap` 加 `tabular-nums` 与圆角容器；`CiteStrip` 改用线性图标。
  2. 清除 `session-reply-actions.tsx`（`⑂`/`⋯`）、`session-message-items.tsx`（`▾`/`▸`/`‹`/`›`、`有效上下文指纹`默认外露、`unsent` 英文直出）、`session-control-sections.tsx`（`ModelQueueCard` 的 `provider`/`failureCode` 直出、工具表直接拼接 `/dream` 与提示文案、`ClarificationPendingCard` 改用 `.primary-button`）的视觉与工程词问题，保留原始字段于 `[data-tech-detail]`。
  3. 扩展 `session-copy.ts` 增加审批三行摘要模板、`modelQueue` 卖家语、`receipt` 含时分格式化；扩展 `session-copy-voice-gate.spec.tsx` 增补 `requestId`、`unsent`、`toolCallId`、`有效上下文指纹`、`候选产物` 等禁词断言。
- **Red → Green**：未清零组件跑新禁词测试必红；修复后全部清零通过。
- **锁点**：L3（`session-control-sections.tsx` 现 580 行，控制增量不超 700）。
- **停止条件**：误删 `[data-tech-detail]` 中排障所需的原始数据。

### CUX-04 · 叙事脊柱装配层 v2、注册表 v2 与核心卡预制（状态条 / 成果 / 并行 / 失败 / 回执）（已完成 `done` · 2026-12-01）

- **交付证据**：`S/session-assembly.ts` 与 `S/session-card-registry.tsx` 支持全 13 类 `ConversationNode` 与 `renderConversationNodes`；新建 `S/session-artifact-card.tsx`（`absent` 禁开、>3 张折叠）；升级 `SessionTurnStatus`（线性图标 + executing 呼吸点 + step-0 思考 + `[data-tech-detail]`）、`SessionParallelSubRunsCard`（隐藏机器 `toolCallId`/`sessionId`）、`SessionFailureCard`、`SessionReceiptLine`（`HH:mm` + 可选撤回）；`session-assembly.spec.ts`（18/18）与 `session-card-registry.spec.tsx`（9/9）全绿，另立 [ADR-0591](../adr/ADR-0591.md) 调整渲染包上限至 5,460,000 字节。
- **依赖**：CUX-01、CUX-03。
- **对应**：规格 §5、§6（#2, #3, #5, #6, #10, #11）。
- **允许文件**：`S/session-assembly.ts`、`S/session-card-registry.tsx`、`S/session-turn-status.tsx`、`S/session-artifact-card.tsx`（新）、`S/session-parallel-subruns.tsx`、`S/session-failure-card.tsx`、`S/session-receipt-line.tsx`、`T/product-app/session-assembly.spec.ts`、`T/product-app/session-card-registry.spec.tsx`。
- **实施方案**：
  1. 扩充 `session-assembly.ts` 与 `session-card-registry.tsx` 支持 `artifact`、`parallel-subruns`、`delivery-acceptance`、`review-report`、`model-queue`、`command-result`、`suggestions`、`history-gap` 全 13 类节点，所有 `key` 保持幂等稳定；预留 `mgtAdvisor?: boolean` 与 `localTokenWarning?: string | null` 字段。
  2. 升级 `SessionTurnStatus`：线性状态图标（running 呼吸点 + 本地每秒计时、done 对勾、waiting 琥珀跳转、failed 红叉）、思考过程作第 0 折叠项、步骤列表带业务动词 + basename/域名 + `[data-tech-detail]` 展开。
  3. 新建 `SessionArtifactCard`（类型图标 + 标题 + 类型名词 + 状态 + `预览`/`打开` + >3 张自动折叠）；改造 `SessionParallelSubRunsCard` 隐藏原始 `toolCallId`/`sessionId`（改显示岗位别名），改造 `SessionFailureCard` 与 `SessionReceiptLine` 对齐 Level 2/0 视觉。
- **Red → Green**：未知 `kind` 不吐 JSON；`callId` 只在状态条出现 1 次；`absent` 成果不显示「打开」；C1–C4/C9–C10 全分支单测 100% 通过。
- **锁点**：无（不动 `session-view.tsx`）。
- **停止条件**：发现对未接线路由的硬依赖。

### CUX-05 · `SessionActionDock` 决策舱预制（审批 + `#scope` + 估算 9 态 + 澄清 + 额度提示）（已完成 `done` · 2026-12-01）

- **依赖**：CUX-01、CUX-03。
- **对应**：规格 §6（#9）；原型帧 `672:2`、`2736:*`、`2777:*`、`3311:4118`、`761:2`、`2687:*`；原 `C08`。
- **允许文件**：`S/session-action-dock.tsx`（新）、`S/session-estimate-panel.tsx`（新，承载 9 态估算子视图）、`T/product-app/session-action-dock.spec.tsx`（新）。
- **交付证据**：新建 `S/session-estimate-panel.tsx`（9 态+`rejected-direct` 诚实态不以 0 充数、`761:2` 本月额度用完引导卡）与 `S/session-action-dock.tsx`（`quota -> approval -> clarification -> lapsed` 优先级、`第 i / n 项`、`formatApprovalSummary` 三行摘要、`#scope` 展开与 `[data-tech-detail]`、`Escape` 拦截、失效卡「这项请求已失效」+`知道了`、无 handler 不渲染死按钮），`T/product-app/session-action-dock.spec.tsx`（5/5）全绿。
- **实施方案**：
  1. 编写 `SessionActionDock` 独立组件：支持审批优先于澄清排队、`第 i / n 项` 指示器、三行说明（将要做什么 / 会影响什么 / 有效范围）、主按钮 `允许这一次`、次按钮 `不允许`、撤回按钮、`更多选项 ▾`（展开 `#scope` 作用域选择器）、技术详情折叠（含原始 `toolName`、token 估算原文、参数摘要）。
  2. 编写 `SessionEstimatePanel` 支持 `2736:*` / `2777:*` / `3311:*` 估算 9 态（待估算、核对中、估算完成、已批准、已拒绝待/已估算、估算暂不可用、修改范围、直接拒绝）与 `761:2` 本月额度用完引导卡，全部遵循诚实态（读不到不填 0）。
  3. 集成澄清卡模式（单/多选字母徽标 + 自定义文本 + `.primary-button` 提交）与失效卡（「这项请求已失效」+ `知道了`）。
- **Red → Green**：9 态估算、审批/澄清/失效、禁止 `Esc` 关闭、无 handler 不渲染死按钮全部单测通过。
- **锁点**：无（暂不挂载进 `desktop-composer.tsx`）。
- **停止条件**：把估算额度与本机 token 上限混为同一数据模型。

### CUX-06 · 交付验收 8 态 / Playbook 4 态 / 审核 5 态 / 建议 / 空态组件升级预制（已完成 `done` · 2026-12-01）

- **依赖**：CUX-01、CUX-04。
- **对应**：规格 §6（#7, #8, #12, #15）；原型帧 `714:2`、`2038:2`、`2089:*`、`2239:*`、`687:2`、`2039:2`、`679:2`、`2294:*`、`2297:14`。
- **允许文件**：`S/delivery-acceptance-card.tsx`、`S/review-reports-section.tsx`、`S/session-suggestions.tsx`（新）、`S/session-empty-state.tsx`（新）、`T/product-app/session-business-cards.spec.tsx`（新）。
- **交付证据**：升级 `S/delivery-acceptance-card.tsx`（Level 2、`待您验收的成果`、`.primary-button`、`DeliverableContractCheck` 缺必填标「不完整」并仅阻断通过，保持 Playbook 4 态与无契约 4 按钮兼容）、升级 `S/review-reports-section.tsx`（Level 2 + `eye` 图标 + `artifactId` 迁入 `[data-tech-detail]`）、新建 `S/session-suggestions.tsx`（≤3 条 ≤24 字胶囊、非空草稿保护、禁用/未完成/空列表静默）与 `S/session-empty-state.tsx`（去占位旧文案、无数据时不伪造模板），`T/product-app/session-business-cards.spec.tsx`（4/4）及既有回归全绿。
- **实施方案**：
  1. 升级 `DeliveryAcceptanceCard` 对齐 Level 2 卡片规范、卖家语（「待您验收的成果」）、预留可选 `deliverableContract?: { items: readonly { label: string; satisfied: boolean; required: boolean }[] }` 展示槽（缺必填时禁止验收通过并标「不完整」）；保持存为 Playbook 4 态闭环。
  2. 升级 `ReviewReportsSection` 对齐 Level 2 视觉，移除 `artifactId` 外露，保持「应用全部改写 → 正在生成 → 已生成 → 核对对比 + 逐条撤销」5 态。
  3. 新建 `SessionSuggestions`（2–3 条 ≤ 24 字胶囊）与 `SessionEmptyState`（问候语 + 专家关联 3–6 张场景模板卡，无数据时隐藏模板区）。
- **Red → Green**：覆盖验收 8 态、Playbook 4 态、审核 5 态、契约缺必填阻断验收、空态无工程词全绿。
- **锁点**：无。
- **停止条件**：验收动作产生任何自动 effect（必须纯用户点击触发）。

### CUX-07 · 右栏 6-Tab 收敛、成果自动预览 Hook 与侧聊覆层抽屉预制（已完成 `done` · 2026-12-01）

- **依赖**：CUX-01、CUX-04。
- **对应**：规格 §6（#14）；原型帧 `683:2`、`653:2`；原 `C09` / `C10`。
- **允许文件**：`S/use-artifact-autopen.ts`（新）、`S/session-rail-tech-detail.tsx`（新）、`S/session-side-chat-drawer.tsx`（新）、`S/session-artifact-rail.tsx`、`T/product-app/session-rail-and-sidechat.spec.tsx`（新）。
- **交付证据**：新建 `S/use-artifact-autopen.ts`（按 `matterRef` 内存记录首次 `ready` 自动打开与手动关闭防复弹）、`S/session-rail-tech-detail.tsx`（`[data-tech-detail]` 默认折叠收纳工程项且无字符图标）、`S/session-side-chat-drawer.tsx`（`[data-panel="side-chat"]` 覆层复用 `SideChatsSection`）并扩展 `S/session-artifact-rail.tsx`（同步 `turnStatusSummary`、不占 `ARTIFACT_RAIL_TAB_LIMIT = 6`），`T/product-app/session-rail-and-sidechat.spec.tsx`（3/3）及 `desktop-p2-gaps` / `desktop-side-chats` 全绿。
- **实施方案**：
  1. 新建 `use-artifact-autopen.ts`：按 `matterRef` 在内存中记录「本会话已自动预览」与「用户已手动关闭」，确保首次出现 `ready` 成果自动触发打开右栏一次，关闭后不再自动弹出。
  2. 拆分 `session-rail-tech-detail.tsx`：收纳终端、后台任务、运行档案与协作流程（默认折叠「技术详情 ▸」）。
  3. 新建 `session-side-chat-drawer.tsx`：作为 `ArtifactRail` 内部覆层抽屉（`?panel=side-chat` 语义），不占 `ARTIFACT_RAIL_TAB_LIMIT = 6` 名额，复用 `SideChatsSection` 的创建/发送/查看/显式「带回主会话」能力；改造 `ArtifactRail` 移除 Tab 中的侧聊项并将进度头部升级为同步显示 `turn-status` 跨轮摘要。
- **Red → Green**：Tab 最多 6 个；侧聊打开覆层不顶掉既有 Tab；首次 `ready` 触发一次 `onAutoOpen`，手动关闭后重复刷态不触发。
- **锁点**：无（`session-view.tsx` 仍可透传旧 props 至 Phase B 切换）。
- **停止条件**：触碰 `session-rail-sections.tsx` 使既有测试破坏。

---

## 2. Phase B · 主列切换与 45 帧合并波（[ADR-0599](../adr/ADR-0599.md) 完成 `CUX-08`–`10`；[ADR-0600](../adr/ADR-0600.md) 完成 `CUX-11` 34 帧实窗总验）

> **推进状态**：`CUX-08`–`10`（代码与单测/探针）已于 2026-12-02 按 [ADR-0599](../adr/ADR-0599.md) 完成并推送（`6277c0c60`）；`CUX-11` 已按 [ADR-0600](../adr/ADR-0600.md) 在隔离 Electron 窗口完成 34 个可达 audit-04 帧 + 2 项 `CUX-10` 场景与 16 项风格/视口矩阵验收并修复 6 项真实 UI/CSS 视觉缺陷；余下 `11` 帧（`2273:2` 待 `CUX-14`、`2736:*`/`2777:*`/`3311:4118` 10 态估算待后端）、`Sanbao#1` 真机审批续跑与 `surface-map.json`（`BR-03`）保持诚实待验。

### CUX-08 · 主列一次性切换 `session-main-column.tsx` 与 Action Dock / 输入舱合流（`M1` · 已完成 `done` · 2026-12-02）

- **依赖**：`CUX-02`–`CUX-07`、`BR-03`（`surface-map.json` 仍锁定不动）、`BR-07`。
- **对应**：规格 §5、§6、§8.1；原 `M1 (C07 + BR-08)` + `C08`。
- **允许文件**：`S/session-main-column.tsx`（新）、`S/session-composer-slot.tsx`（新）、`S/session-view.tsx`（实测 `632` 行 `< 800`）、`S/session-action-dock.tsx`、`S/session-assembly.ts`、`S/session-card-registry.tsx`、`S/session-failure-card.tsx`、`S/session-turn-status.tsx`、`S/styles-session.ts`（`83` 行）、`P/styles.ts`（`747` 行）、`P/composer/desktop-composer.tsx`（实测 `797 < 800` 行，注：原票据写 `< 780`，已严守仓内 800 行门禁，待后续拆子模块前禁增量加行）、`P/page.tsx`（实测 `783 < 800` 行）、`T/product-app/cux-phase-b-main-column.spec.tsx`（新）等单测。
- **交付证据**：完成 [ADR-0599](../adr/ADR-0599.md) D1；`DesktopSessionView` 主列切至 `SessionMainColumn` 并移除 `SessionStageRail` / 顶部 `.session-pending` / `SessionTurnStream` / `LiveProcessRow` / `TurnProcessFooter` / `ProcessResults` / `ProcessTurnDetails` / `ProcessTrajectory`；新增 `SessionComposerSlot` 在待审批/澄清时替换 `<Composer>` 并保留恢复草稿/选区/焦点；全量 Vitest `420/420`（`4302` passed，`1` skipped）、`test:electron` `11/11`（`47` passed，`1` skipped）与 `pnpm run gate:full` `67/67`（`sage-idle-render` `productFrames=0`）全绿。诚实边界：`Sanbao#1` 未合入，Action Dock 审批交互单测全绿，真机端到端审批续跑待 `Sanbao#1` 修复后补验。
- **实施方案**：
  1. 新建 `S/session-main-column.tsx`：仅接收 `ConversationNode[]` 与动作端口，统一调用 `renderNode` 渲染主列 13 类节点 + 流式/Settling 缓冲块 + 回底胶囊（用 `<Icon name="down" />`）。
  2. 切换 `session-view.tsx` 主列至 `SessionMainColumn`，**删除**顶栏 `SessionStageRail`、顶部旧 `.session-pending` 滚动条、主列 `StreamToolRow`、`LiveProcessRow`、`ProcessResults`、`TurnProcessFooter` 4 处重复过程输出，清理 `session-view.tsx` 至 `< 700` 行。
  3. 将 `SessionActionDock` 接入输入舱位置（衔接 `BR-07` 输入舱）：有 pending 审批/澄清时卸载输入控件但由上层保留草稿与光标，处理后恢复并落入回执行；同时移除流内 `ApprovalPendingCard` / `ClarificationPendingCard` 重复挂载。
- **Red → Green**：`S1`（默认节点 ≤ 5 类核心 + 条件业务卡）、`S2`（8 态禁词 0 命中）、`S3`（`callId` 唯一 1 处）、`S4`（零闪烁与 `settling` 接力）、`S5`（Action Dock 替换输入、草稿恢复）、`BR-08` Red（`failed→waiting`、`skipped→done`、10s 轮询代替 SSE 均须判红）。
- **锁点**：L3（`session-view.tsx`、`desktop-composer.tsx`、`page.tsx`）。
- **停止条件**：`BR-03` 未解锁；`Sanbao#1` 未立补验记录；`page.tsx` 超 795 行。

### CUX-09 · 成果自动预览、右栏 6-Tab 与侧聊覆层正式接线（已完成 `done` · 2026-12-02）

- **依赖**：CUX-08。
- **对应**：规格 §6（#5, #14）；原 `C09` / `C10`。
- **允许文件**：`S/session-view.tsx`、`S/session-artifact-rail.tsx`、`S/session-header-actions.tsx`、`S/session-reply-actions.tsx`、`S/session-rail-tech-detail.tsx`、`P/page.tsx`（快捷键 `⌘⇧G` 路由到进度技术详情编排）。
- **交付证据**：完成 [ADR-0599](../adr/ADR-0599.md) D2；在 `session-view.tsx` 挂载 `useArtifactAutopen`（仅 `onArtifactOpen` 存在时注册回调，首次 `ready` 自动展开预览且手动关闭后锁定不再复弹）；打通回复「更多 → 侧聊」与右栏顶入口打开 `SessionSideChatDrawer` 覆层（不占 6-Tab 名额，「带回主会话」须显式发送）；删除顶栏独立「协作流程」按钮并在 `page.tsx` 通过 `openRailOrchestrationTick` 将活动会话内 `⌘⇧G` 导向右栏技术详情折叠；`cux-phase-b-main-column.spec.tsx`、`desktop-p2-gaps.spec.tsx`、`desktop-side-chats.spec.tsx` 与全量 Vitest/探针/门禁全绿。
- **实施方案**：
  1. 在 `session-view.tsx` 挂载 `useArtifactAutopen`，首次 `ready` 成果打开右栏并选中预览，手动关闭后置标记不再自动开。
  2. 在 `SessionReplyActions`「更多 → 侧聊」接线打开 `SessionSideChatDrawer` 覆层；移除顶栏独立「协作流程」按钮；将 `ArtifactRail` 进度轨迹切换为直接消费 `nodes` 中 `turn-status` 数据。
- **Red → Green**：`S6`（首次自动开，手动关后不重开）、`S7`（6 Tab 上限 + 侧聊覆层不影响 Tab 数）。
- **锁点**：L3。
- **停止条件**：侧聊带回主会话绕过用户显式发送（违背 C6）。

### CUX-10 · 长会话 12 轮视口折叠、滚顶自动分页与空态模板卡激活（已完成 `done` · 2026-12-02）

- **依赖**：CUX-08。
- **对应**：规格 §6（#15）；原 `C11`。
- **允许文件**：`S/session-history-banner.tsx`、`S/session-scroll.ts`、`S/session-main-column.tsx`、`S/session-view.tsx`、`T/product-app/desktop-session-scroll-policy.spec.ts`、`T/product-app/cux-phase-b-main-column.spec.tsx`。
- **交付证据**：完成 [ADR-0599](../adr/ADR-0599.md) D2；主列首屏默认折叠 `> 12` 轮历史为 `.sage-collapsed-turn` 并支持点击原位展开；监听 `.conversation` `scrollTop < 40` 自动分页加载更早历史（带防重入锁、`scrollHeight` 补偿防跳动及游标失效单次无游标兜底）；无消息空态挂载 `SessionEmptyState` 仅读取真实 `EXPERT_REGISTRY` + `EXPERT_PRESET_BUNDLES` 核心技能；`desktop-session-scroll-policy.spec.ts`、`cux-phase-b-main-column.spec.tsx` 与全量单测全绿。
- **实施方案**：
  1. 首屏完整渲染最近 12 轮 `turns`；更早轮次默认渲染折叠态（状态摘要 + 首段预览），点击原位展开。
  2. 监听 `.conversation` 滚顶阈值（`< 40px`）自动调用既有 `readDesktopRuns` / `readDesktopRunDetail`（防重入锁 + `scrollHeight` 补偿防跳动 + 游标失效无游标重读兜底）。
  3. 无消息空态启用 `SessionEmptyState`，从当前主责专家核心技能目录读取 3–6 条场景模板（读不到不渲染），点击填入输入框不自动发送。
- **Red → Green**：30 轮长会话滚顶无跳动、游标失效自动恢复、空态无旧提示语。
- **锁点**：L3。
- **停止条件**：分页加载导致用户正在阅读位置跳回底部或顶部。

### CUX-11 · 包体预算核验、全量 45 帧 × 6 风格 × 空闲渲染终验（`partial / visual-verified-awaiting-br03-sanbao1` · 2026-12-02）

- **依赖**：CUX-08、CUX-09、CUX-10。
- **对应**：规格 §2（S8–S12）、§8.2、§8.3、§9。
- **允许文件**：`apps/sage-shell/scripts/build-renderer.mjs`、`apps/sage-shell/scripts/capture-cux11-visual.mjs`（新）、`docs/specs/2026-11-26-billing-accounts-desktop-surface-map.json`（待 `BR-03` 解锁）、`docs/notes/implemented/surface/2026-12-02-cux11-session-visual-signoff.md`（新）。
- **交付证据（[ADR-0600](../adr/ADR-0600.md)）**：
  1. **S8 字形与 Frame `761:2` 额度 Dock 接线**：清理 [composer-context-extras.tsx](../../apps/sage-shell/src/product/app/desktop/composer/composer-context-extras.tsx) 4 处与 [composer-knowledge-chips.tsx](../../apps/sage-shell/src/product/app/desktop/composer/composer-knowledge-chips.tsx) 1 处删除按钮字面 `×`；将 `usage` 接入 [session-composer-slot.tsx](../../apps/sage-shell/src/product/app/desktop/session/session-composer-slot.tsx) 与 [page.tsx](../../apps/sage-shell/src/product/app/desktop/page.tsx)（`783` 行）并在 [cux-phase-b-main-column.spec.tsx](../../apps/sage-shell/test/product-app/cux-phase-b-main-column.spec.tsx) 增加测试与字面符号禁止回流静态扫描。
  2. **隔离 Electron 实窗视觉验收与 6 项 UI/CSS 缺陷修复**：[capture-cux11-visual.mjs](../../apps/sage-shell/scripts/capture-cux11-visual.mjs) 实证 `36` 场景（`34` 个可达 audit-04 帧 + `CUX-10-fold` + `CUX-10-empty`）、`12` 张截图（`nonBlackRatio=1`）及 `16` 项多维矩阵检查（6 风格 × 亮暗 × 4 视口 + `prefers-reduced-motion`），`consoleErrorCount=0`、`failedLoadCount=0`；在 [session-message-items.tsx](../../apps/sage-shell/src/product/app/desktop/session/session-message-items.tsx) 与 [styles-session.ts](../../apps/sage-shell/src/product/app/desktop/session/styles-session.ts)（`99 <= 240` 行）根治窄屏/桌面输入舱对齐、用户操作横排、右栏 6-Tab 换行省略、Frame `761:2` 单框化、`<details>` 原生箭头去重及 `SideChatDrawer` 窄栏排版；`desktop-bundle.js` 实测 `5,542,380` 字节（`bundle 2,011,466` + `avatars 697,545` + `fonts 2,756,836`）。
  3. **诚实延迟项（保持 `partial` 边界）**：`2273:2`（待 `CUX-14`）、`2736:*`/`2777:*`/`3311:4118` 10 态用量估算帧（待后端估算服务）、`Sanbao#1` 真机审批续跑与 [surface-map.json](../specs/2026-11-26-billing-accounts-desktop-surface-map.json)（`BR-03` 锁定未改）保持待后续解封后补验。
- **实施方案**：
  1. 实跑 `pnpm --dir apps/sage-shell run build` 记录分项字节（包体预算门禁已按 [ADR-0599](../adr/ADR-0599.md) D3 暂缓，头像/字体瘦身延后至 Wave 2E/2F 全部票据完成后执行）。
  2. 在隔离 Electron 实例对可达 audit-04 帧（涵盖 6 套视觉风格、亮暗双模式、`800×900` / `880×600` / `1024×900` / `1440×900`、`prefers-reduced-motion`）截图核验并验证 `sage-idle-render` `productFrames <= 2`。
  3. 对不可到达帧与 `Sanbao#1` 如实登记未就绪状态与待补验清单。
- **Red → Green**：全单测 + `pnpm run gate:full` 退出码 `0`（`sage-idle-render` 通过），45 帧除已登记 `Sanbao#1` 条款外零阻塞缺口。
- **锁点**：L4。
- **停止条件**：用 mock 绿冒充真机审批闭环，或未达 60s 空闲帧标准。

---

## 3. Phase C · 实时感知与跨会话收口波（待 `main` / `L2` 矩阵收口）

> 所有 `main` 侧新增路由与投影编排一律写入新建的 `M/main-session-ux-wiring.ts`，`M/index.ts` 只允许追加 ≤ 2 行挂载调用。触碰 `L2` 的票据严格按 `CUX-13 → CUX-14 → CUX-15 → CUX-16` 串行合入。

### CUX-12 · SSE 轻量工具/审批提示帧（B1 · 已完成 `done` · 2026-12-02）

- **依赖**：CUX-08。
- **对应**：规格 §4.3；原 `C12`。
- **允许文件**：`M/main-session-ux-wiring.ts`（新）、`M/session/session-channel.ts`（只增回调发射）、`M/index.ts`（≤ 2 行）、`S/session-transport.ts`、`S/session-controller.ts`、对应单测。
- **交付证据（[ADR-0601](../adr/ADR-0601.md) D1）**：主进程 SSE 抽至 [session-ux-wiring.ts](../../apps/sage-shell/src/main/session/session-ux-wiring.ts)（`main/index.ts` `1,625` 行）；纯事件 hint 推导抽至 [session-channel-fold.ts](../../apps/sage-shell/src/main/session/session-channel-fold.ts)（`session-channel.ts` `1,038 < 1,060` 行），`followLive` 发射 `tool`/`attention` hint 帧；[session-transport.ts](../../apps/sage-shell/src/product/app/desktop/session/session-transport.ts) 静默忽略未知帧；[session-controller.ts](../../apps/sage-shell/src/product/app/desktop/session/session-controller.ts) `250ms` 节流 `refresh('background')`、销毁清定时器并坚守轮询 `C2` 权威；[cux-phase-c-stream-approval-suggestions.spec.ts](../../apps/sage-shell/test/cux-phase-c-stream-approval-suggestions.spec.ts) 与 [cux-phase-c-suggestions-ui.spec.tsx](../../apps/sage-shell/test/product-app/cux-phase-c-suggestions-ui.spec.tsx) 全绿。
- **实施方案**：`followLive` 收到 tool/approval/clarification 事件时推 `{event:'tool'|'attention', ...}`；客户端 250ms 节流触发 `refreshNow()`；断开 SSE 时退回 2s 轮询。
- **Red → Green**：工具状态更新延迟 `< 500ms`；提示帧与轮询冲突时以轮询为准（C2）；旧客户端忽略未知帧。
- **锁点**：L3。

### CUX-13 · 后端审批摘要投影（B2 · 已完成 `done` · 2026-12-02）

- **依赖**：CUX-08。
- **对应**：规格 §6（#9）；原 `C13`。
- **允许文件**：`M/session/approvals.ts`、`M/main-session-ux-wiring.ts`、`AS/contracts.ts`、`P/client/client-readout-parsers.ts`（先拆后加，现 791 行）、`S/session-action-dock.tsx`、L2 两表（若改投影字段权限）及单测。
- **交付证据（[ADR-0601](../adr/ADR-0601.md) D2）**：新建 [approval-summary.ts](../../apps/sage-shell/src/main/session/approval-summary.ts) 提取剥离 query 的 basename / hostname 与受控作用域（`<= 120` 字、剥离绝对路径/shell 链/凭据），经 [approvals.ts](../../apps/sage-shell/src/main/session/approvals.ts)（不透传 `rawArgs`）与 [session-approvals.ts](../../apps/sage-shell/src/product/app/desktop/session/session-approvals.ts) 接入 [session-action-dock.tsx](../../apps/sage-shell/src/product/app/desktop/session/session-action-dock.tsx) 优先渲染；[approvals.spec.ts](../../apps/sage-shell/test/approvals.spec.ts)、[cux-phase-c-stream-approval-suggestions.spec.ts](../../apps/sage-shell/test/cux-phase-c-stream-approval-suggestions.spec.ts) 与 [cux-phase-c-suggestions-ui.spec.tsx](../../apps/sage-shell/test/product-app/cux-phase-c-suggestions-ui.spec.tsx) 全绿。
- **实施方案**：main 从工具参数推导 `summary: { action, target, scope }`（`target` 仅 basename 或域名，`<= 120` 字，不得含绝对路径、命令原文或凭据）；`SessionActionDock` 优先消费后端摘要，`null` 时退回本地推导。
- **Red → Green**：注入含 token/绝对路径的工具参数断言绝不外露。
- **锁点**：L2（串行第 1 位）、L3。

### CUX-14 · 模型生成后续建议（B4 · 已完成 `done` · 2026-12-02）

- **依赖**：CUX-08（并在 L2 排在 CUX-13 之后）。
- **对应**：规格 §6（#12）；原 `C15`。
- **允许文件**：`M/main-session-ux-wiring.ts`、`AS/route-skeleton.ts`、`AS/contracts.ts`、L2 两表、`S/session-suggestions.tsx`、`P/settings/` 文案、对应单测。
- **交付证据（[ADR-0601](../adr/ADR-0601.md) D3）**：新建 [session-suggestions.ts](../../apps/sage-shell/src/main/session/session-suggestions.ts) 与 [use-session-suggestions.ts](../../apps/sage-shell/src/product/app/desktop/session/use-session-suggestions.ts)，登记 `'session.suggestions.generate'` 至 `PROJECTION_READ_OPERATIONS`（21 项）、`route-authority-matrix.json`（97 路径 / 109 记录 / 17 只读）、`trial-organization-policy.template.json`（85 条）及 provisioning 样本文档（88 条）；补回 [settings-controller.ts](../../apps/sage-shell/src/product/app/desktop/settings/settings-controller.ts) `saveGeneral` 与 [settings-view.tsx](../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx)「额外使用少量模型额度」说明；真机大模型连通与原型帧 `2273:2` 截图留待后续视觉补验。
- **实施方案**：新增 `POST /.sage/session/suggestions`（仅 `complete` 回合且 `promptSuggestions !== false` 时每回合最多请求 1 次，10s 超时，内存缓存）；生成 2–3 条 ≤ 24 字业务建议，经禁词过滤后交付前端；设置页补明「额外使用少量模型额度」。
- **Red → Green**：偏好关闭零请求；`incomplete` 回合零请求；建议文本过禁词门禁；用量记入本机统计。
- **锁点**：L2（串行第 2 位）、L3。

### CUX-15 · 侧栏「等你处理」聚合、系统通知直达与 A12 捎带（B5 · 已完成 `done` · 2026-12-02）

- **依赖**：CUX-08、CUX-12（并在 L2 排在 CUX-14 之后）。
- **对应**：规格 §6（#15）；原 `C16`。
- **允许文件**：`M/main-session-ux-wiring.ts`、`M/notification/`、`AS/route-skeleton.ts`、L2 两表、`P/desktop-sidebar-shell.tsx`（先拆，现 767 行）、`P/sidebar-attention.tsx`（新）、`P/page.tsx`、必要时 `protocol.ts` + `host/bridge-endpoints.ts`。
- **交付证据（[ADR-0602](../adr/ADR-0602.md) D1）**：新增 [session-attention.ts](../../apps/sage-shell/src/main/session/session-attention.ts) 与 `GET /.sage/attention`（`route-authority-matrix.json` `98` 路径 / `110` 记录 / `45` `local-system`），修复 [local-system-runners.ts](../../apps/sage-shell/src/main/local-system-runners.ts) `isAttentionSummaryView` 字典序校验缺陷；扩展 [notification-delivery.ts](../../apps/sage-shell/src/main/notification/notification-delivery.ts)、[notification-runtime.ts](../../apps/sage-shell/src/main/notification/notification-runtime.ts) 与 [session-ux-wiring.ts](../../apps/sage-shell/src/main/session/session-ux-wiring.ts)（`dispatchAttentionDeepLink`）；新建 [sidebar-attention.tsx](../../apps/sage-shell/src/product/app/desktop/ui/sidebar-attention.tsx) 与 [use-attention-deeplink.ts](../../apps/sage-shell/src/product/app/desktop/session/use-attention-deeplink.ts) 接入侧栏「等你处理 n」、任务行 `待确认`/`待回答`/`没有完成` 徽标与 Action Dock 聚焦，并通过 [cux-phase-c-attention-preset-steer.spec.ts](../../apps/sage-shell/test/cux-phase-c-attention-preset-steer.spec.ts) 与 [cux-phase-c-attention-steer-ui.spec.tsx](../../apps/sage-shell/test/product-app/cux-phase-c-attention-steer-ui.spec.tsx) 验证跨任务聚合排序、通知深链及 A12 未接通 MCP 零工具泄漏与「即将推出」诚实文案。
- **实施方案**：
  1. 新增 `GET /.sage/attention` 跨 matter 汇总 pending 审批、澄清、失败。
  2. 侧栏顶部新增 `等你处理 n` 固定入口（`n=0` 隐藏）与任务行语义徽标（待确认 / 待回答 / 没有完成），按「审批 → 澄清 → 失败」排序。
  3. OS 通知点击携带 `matterRef + requestId` 深链，直达对应任务并滚动聚焦 Action Dock。
  4. **A12 捎带验收**：未接通连接器不进入提示词，未落地入口隐藏或明确标「即将推出」。
- **Red → Green**：跨任务计数组合准确，处理后 ≤ 1 轮询周期更新，通知深链直达可截图验证。
- **锁点**：L1（可能）、L2（串行第 3 位）、L3。

### CUX-16 · 首轮选专家服务端持久化与标题重命名路由对齐复核（B6 + C14 复核 · 已完成 `done` · 2026-12-02）

- **依赖**：CUX-03（并在 L2 排在 CUX-15 之后）。
- **对应**：规格 §6（#1, #13）、§8.1（C11）；原 `C17` + `C14` 复核。
- **允许文件**：`M/session/session-prompt-*.ts`、`M/main-session-ux-wiring.ts`、`AS/contracts.ts`、`AS/route-skeleton.ts`、L2 两表、`P/composer/composer-expert-picker.tsx`、`S/session-transport.ts`。
- **交付证据（[ADR-0602](../adr/ADR-0602.md) D2）**：`POST /.sage/session/send` 放行可选 `agentPreset`（正则与 `<= 4096B` 限制），[session-channel.ts](../../apps/sage-shell/src/main/session/session-channel.ts) `ensureSessionTracked`（`1,035 < 1,060` 行）仅在首轮创建持久化 `activePresetId` 并忽略二轮切换/剥离遗留前缀；前端经 [session-transport.ts](../../apps/sage-shell/src/product/app/desktop/session/session-transport.ts)、[use-quick-start.ts](../../apps/sage-shell/src/product/app/desktop/composer/use-quick-start.ts) 直接 JSON 传参且已建会话在 [composer-expert-picker.tsx](../../apps/sage-shell/src/product/app/desktop/composer/composer-expert-picker.tsx) / [composer-bindings-row.tsx](../../apps/sage-shell/src/product/app/desktop/composer/composer-bindings-row.tsx) / [composer-context-extras.tsx](../../apps/sage-shell/src/product/app/desktop/composer/composer-context-extras.tsx) 锁为只读（「专家在任务开始时确定」）；[session-ux-wiring.ts](../../apps/sage-shell/src/main/session/session-ux-wiring.ts) 完成 `sessionTitle` <-> `matterAdminRename` 双端标题同步并补齐双侧单测。
- **实施方案**：
  1. `/.sage/session/send` 支持可选 `agentPreset`，仅在 `ensureSession` 首次创建时写入绑定（不依赖前端拼接 `[@preset:xxx]` 前缀，后端保留兼容）；创建后后续轮次忽略变更，输入框「专家」入口锁为只读并提示「专家在任务开始时确定」（C11）。
  2. 复核 `X-C14` 已接线的 `POST /.sage/session/title` 在新主列顶栏与侧栏任务树的双端同步一致性，补齐缺失边界单测。
- **Red → Green**：请求体 ≤ 4096 字节；第二轮切换 `agentPreset` 被服务端忽略且返回原值；标题修改侧栏/顶栏实时同步。
- **锁点**：L2（串行第 4 位）、L3。

### CUX-17 · 运行中「插话」模式切换（B7 · 已完成 `done` · 2026-12-02）

- **依赖**：CUX-08。
- **对应**：规格 §6（#13）；原 `C18`。
- **允许文件**：`P/composer/desktop-composer.tsx`、`P/composer/composer-state.ts`、`S/session-transport.ts`、对应单测。
- **交付证据（[ADR-0602](../adr/ADR-0602.md) D3）**：抽离 [composer-chip-strip.tsx](../../apps/sage-shell/src/product/app/desktop/composer/composer-chip-strip.tsx) 将 [desktop-composer.tsx](../../apps/sage-shell/src/product/app/desktop/composer/desktop-composer.tsx) 降至 `755 < 800` 行；运行且未暂停且草稿非空时并行渲染「插话」（`data-composer-action="steer"`）与「追加到队列」，经 `midTurnFollowup` 走 `mode: 'steer'`，暂停态与空闲态隐藏「插话」，队列 `position: 'steering'` 行渲染 `插队` 徽标与不可编辑锁，前后端单测全绿。
- **实施方案**：任务运行且输入非空时，发送区主按钮为「加入队列」，副按钮出现「插话」（发送 `mode: 'steer'`）；排队条显示 `插队` 徽标与锁定提示；暂停态隐藏「插话」。
- **Red → Green**：`steer` 被 accepted 后下一轮模型上下文包含该输入；暂停态不渲染插话按钮。
- **锁点**：L3。

---

## 附：规格与 45 帧映射索引

| 规格章节 | 对应票据 |
| --- | --- |
| §3 视觉层次、4px 栅格、线性图标 | CUX-01、CUX-03 |
| §4 流式无缝交接、rAF 节流、MarkdownText、B1 | CUX-02、CUX-03、CUX-12 |
| §5 统一节点模型与注册表 v2 | CUX-04、CUX-08 |
| §6 #1–#6 顶栏/气泡/状态条/答案/成果/并行 | CUX-03、CUX-04、CUX-08、CUX-09 |
| §6 #7–#8 验收 8 态 / Playbook 4 态 / 审核 5 态 | CUX-06、CUX-08 |
| §6 #9–#11 Action Dock / 估算 9 态 / 回执 / 失败 | CUX-05、CUX-08、CUX-13 |
| §6 #12–#15 建议 / 输入舱 / 右栏 6-Tab / 侧聊 / 空态与长会话 | CUX-06、CUX-07、CUX-09、CUX-10、CUX-14–17 |
| §7–§9 禁词门禁 / C1–C12 / 45 帧总验 | CUX-03、CUX-08、CUX-11 |
