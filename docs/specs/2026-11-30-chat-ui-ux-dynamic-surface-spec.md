---
title: Sage Chat-UI / UX 与动态执行面全维度规格（to-spec）
doc_type: architecture
module: sage-shell
topic: chat-ui-ux-dynamic-surface
status: stable
created: 2026-11-30
updated: 2026-11-30
owner: self
source: human+ai
---

# Sage Chat-UI / UX 与动态执行面全维度规格

- 日期：2026-11-30
- 状态：stable（规范与裁决已于 2026-11-30 签认，见 [ADR-0585](../adr/ADR-0585.md)；产品代码未改）
- 方案文档：[全维度优化方案](../plans/2026-11-30-chat-ui-ux-dynamic-surface-plan.md)
- 执行票据：[全维度执行票据](../plans/2026-11-30-chat-ui-ux-dynamic-surface-tickets.md)
- 决策记录：[决策 Note](../notes/proposed/surface/2026-11-30-chat-ui-ux-dynamic-surface-upgrade.md)
- 继承与协同边界：
  - 本规格基于 [ADR-0546](../adr/ADR-0546.md)（[2026-11-26 会话层规格](2026-11-26-chat-ui-business-ux-spec.md)）、[G-Design 拍板记录](../design-loop/2026-11-28-g-design-session-merge/README.md)、[桌面复用规格](2026-11-26-billing-accounts-desktop-reuse-spec.md)（[ADR-0542](../adr/ADR-0542.md) `BR-08`）与 [ADR-0575](../adr/ADR-0575.md)（[静态设计规则](../../apps/sage-shell/DESIGN.md)）升级整合而成。
  - 三文件发生冲突时：规范细则以本规格为准；原则冲突以 [ADR-0585](../adr/ADR-0585.md) 为准；`BR-08` 45 帧分母以[桌面页面清册](2026-11-26-billing-accounts-desktop-surface-map.json)为准。

---

## 1. 权威定位、受众与扩展术语

### 1.1 受众定义

1. **主用户（默认视图唯一服务对象）**：跨境电商经营者、店铺运营、选品与投放负责人。默认会话视图中**零工程术语**。
2. **次用户（二级路径可达）**：测试人员与高级运营。通过 `[data-tech-detail]` 折叠区或「技术详情」入口可查看原始工具名、参数摘要、stderr/stdout、diff hunk、成本与诊断码，不得删除任何信息，只允许结构分层。

### 1.2 术语与扩展槽

| 术语 | 规范定义 |
| --- | --- |
| **Editorial Task Canvas** | 本规格确立的会话视觉范式：轻底用户气泡 + 开放阅读列 AI 回复 + 三级语义权重动态卡片 |
| **Settling Bridge（无缝交接缓冲）** | SSE 流结束到下一次 `/.sage/state` 耐久轮询返回之间的展示保持态，消除 0–2s 答案闪烁 |
| **Action Dock** | 底部输入区在存在 pending 审批/澄清时接管输入位置的唯一决策卡槽，保留未发草稿 |
| **叙事脊柱** | 主列唯一消息流组织序：`用户消息 → 轮次状态条 → 答案正文 → 成果卡 → 业务结果卡 → 回执行 → 建议胶囊` |
| **预留扩展槽（不阻断当前波次）** | ① 交付物契约齐备度槽（[外部资料规格](2026-11-29-external-assets-integration-spec.md)）；② `MGT-001–003` 顾问标注槽（[Native Agent 规格](2026-11-30-native-agent-gap-spec.md) §5.10）；③ 本机 token 上限告警槽（同上 §5.3） |

---

## 2. 可验收成功标准（S1–S12）

| 编号 | 可量化标准 | 验证方式 |
| --- | --- | --- |
| **S1** | 会话主列仅经 `session-card-registry.tsx` `renderNode` 渲染；单轮常规对话默认 DOM 最多出现 5 类核心节点（`turn-status`、`answer`、`artifact`、`receipt`、`suggestions`），业务结果卡（`delivery-acceptance`、`review-report`、`parallel-subruns`、`model-queue`、`failure`）仅在存在对应权威投影数据时按条件挂载 | 组件单测统计 `[data-node-kind]` 与 DOM 唯一性 |
| **S2** | 会话层默认可见文本（排除 `[data-tech-detail]`）**100% 不含工程禁词表**（见 §7），包括 `requestId`、`toolCallId`、`sessionId`、`unsent`、`KV`、`tokens`、`bash`、`apply_patch`、`/dream`、`有效上下文指纹` 等 | 扩展 [session-copy-voice-gate.spec.tsx](../../apps/sage-shell/test/product-app/session-copy-voice-gate.spec.tsx) 覆盖 8 种会话场景 |
| **S3** | 同一 `callId` 过程事实在默认主列 DOM 中最多只渲染 1 次（位于所属 `turn-status` 展开区）；旧版 `LiveProcessRow`、`TurnProcessFooter`、`ProcessResults`、`StreamToolRow` 内嵌重复路径在 Phase B 全部下线 | 组件测试断言 `callId` 唯一出现且旧选择器数量为 0 |
| **S4** | SSE 流结束到耐久 `turns` 到达期间，`answer` 节点内容不出现空白闪烁帧；流式 `MarkdownText` 更新经 `requestAnimationFrame` 帧合并节流；60 秒空闲态 `productFrames <= 2` | `session-controller` 交接测试 + `sage-idle-render` 门禁 |
| **S5** | 待处理审批或澄清存在时，底部由 `Action Dock` 替换输入框，原草稿与光标保留，Send 快捷键被拦截；审批排在澄清前，多条显示「第 `i / n` 项」；处理完成后插入 `receipt` 节点 | `Action Dock` 组件测试 + 键盘/草稿保活测试 |
| **S6** | 会话内首次出现 `state === 'ready'` 成果时右栏自动切到预览（每会话最多自动打开一次；用户手动关闭后不再自动触发）；多于 3 张成果卡自动折叠 | `use-artifact-autopen` hook 与组件测试 |
| **S7** | 右栏 Tab 严守 `ARTIFACT_RAIL_TAB_LIMIT = 6`；侧聊作为右栏覆层抽屉（`SessionSideChatDrawer`），不占 Tab 槽位且带回主会话需用户显式触发 | `ArtifactRail` 与侧聊抽屉组件测试 |
| **S8** | 全会话组件零残留文本字符图标（`⑂`/`⋯`/`▾`/`▸`/`‹`/`›`/`↓`/`↑`/`×`），全量改用 `ui/icons.tsx` 线性 `<Icon>`；零字面色值与阴影边框双叠 | [theme-tokens.spec.ts](../../apps/sage-shell/test/theme-tokens.spec.ts) + [desktop-design-scale.spec.ts](../../apps/sage-shell/test/product-app/desktop-design-scale.spec.ts) + 图标静态扫描 |
| **S9** | `BR-08` 45 帧（含并行卡 06、交付验收 8 态 08、侧聊 09、编辑/运行 11、作用域 12、右栏 13、额度 14、估算 9 态 `2736:*`、Playbook 4 态 22、内容审核 5 态 23、6 风格与窄窗）全部在隔离样本可抵达并核验 | `45 帧 × 亮暗 × 880/1024/1440` 截图与 DOM 探针核验（审批应答真机路径受 `Sanbao#1` 约束按 §8.4 补验） |
| **S10** | 所有样式符合 `4px` 栅格、7 级字号（`11/12/13/14/16/20/28`）、4 级圆角（`6/10/14/999`）及全 6 套视觉风格深浅色对比度规则 | 设计尺度测试 + 6 风格深浅对比核验 |
| **S11** | 兼容契约 `C1–C12`（§8.1）100% 保持，不降级任何诚实态与授权语义 | 既有会话单测全绿 + 装配层全分支单测 |
| **S12** | 代码行数门禁与模块名册不退化：`styles.ts < 800`、`session-view.tsx < 800`、`desktop-composer.tsx < 800`、`page.tsx < 800`、`main/index.ts < 1680`；新增文件全部落入 `session/` / `composer/` / `main/` 已登记名册 | `paper-tiger-census.spec.ts` + `sage-architecture-rules` + `build-renderer.mjs` |

---

## 3. 视觉系统与 Editorial Task Canvas 规范

### 3.1 Token 零扩展约束与样式落位

- **唯一颜色源**：仅消费 [theme-tokens.ts](../../apps/sage-shell/src/product/theme-tokens.ts) 既定 35 个 `--sage-*` 与 5 个 `--sage-density-*` 变量；禁止新增 CSS 变量、禁止字面 hex/rgb/rgba/gradient（`theme-tokens.spec.ts` 硬守卫）。
- **独立样式模块**：新增会话动态样式一律写入已登记模块 `apps/sage-shell/src/product/app/desktop/session/styles-session.ts`（新建），由 `styles.ts` 汇总导出（`styles.ts` 仅增 ≤ 2 行 import 与模板插值，必须先删等量旧注或迁移旧规则使 `styles.ts < 800`）。`styles-session.ts` 必须加入 `theme-tokens.spec.ts` 与 `desktop-design-scale.spec.ts` 的 `SHEETS` 检查列表。

### 3.2 三级视觉层级与卡片配方

| 层级 | 组件集合 | 精确 CSS 契约 |
| --- | --- | --- |
| **Level 0 静默阅读面** | AI 回复正文、Markdown 块、确认回执行、回复操作条、历史分隔条 | 背景 `transparent`，`border: 0`，`box-shadow: none`。正文宽 `min(100%, 780px)`（`data-content-width="wide"` 时 `1080px`）；正文行高 `1.65`（`14px / 23–24px`），段落间距 `12px`。 |
| **Level 1 轻容器面** | 用户消息气泡、轮次状态条、成果卡、思考过程折叠卡、建议胶囊、排队窄条 | 背景 `--sage-bubble`（用户气泡）或 `--sage-raised`（状态条/成果卡）或 `--sage-surface`（建议胶囊）；单层边框 `1px solid var(--sage-border-tertiary)`；**禁止 `box-shadow`**；圆角：`14px`（用户气泡）、`10px`（状态条/成果卡）、`999px`（建议胶囊）。 |
| **Level 2 语义行动面** | `Action Dock`（审批/澄清/估算/额度）、交付验收卡、内容审核卡、并行子任务卡、失败卡、模型排队卡 | 背景 `--sage-surface`；外框 `1px solid var(--sage-border)`；语义左色条 `border-left: 3px solid var(--sage-<role>)`（审批/排队=`warning`、失败=`danger`、澄清/审核=`brand`、验收通过=`success`）；顶带浅底 `background: color-mix(in srgb, var(--sage-<role>) 10%, var(--sage-surface))`；**仅 `Action Dock` 允许 `box-shadow: var(--sage-shadow)`**，主列卡片禁止叠阴影。 |

### 3.3 深色模式与 6 套视觉风格对比度不变量

- 深色模式下，`--sage-warning`（`#9a5b13`）与 `--sage-success`（`#2e7d5b`）在 `--sage-surface`（`#1d2631`）上对比度低于 WCAG AA 4.5:1。**强制规则**：所有语义卡片的正文、标签、徽标文字在深色模式下必须消费 `--sage-ink` 或 `--sage-muted`（状态徽标底使用 `color-mix(in srgb, var(--sage-<role>) 18%, var(--sage-raised))`），严禁将 `--sage-warning` / `--sage-success` 直接作为深色背景小号字色；`--sage-danger`（深色为 `#f19b9b`）可用于警告/错误短标题。
- 所有胶囊按钮、选项卡与卡片圆角在 `fashion-editorial`（`radius: 3px`）、`sharp-electric`（`radius: 18px`）、`minimal-focus`（`radius: 7px`）、`comfortable-legible`（`radius: 12px`）下保持可读：卡片级用 `var(--sage-radius)` 或 `10px/14px` 阶梯，控件固定 `6px`，徽标与胶囊固定 `999px`。

### 3.4 图标、栅格与交互微反馈清零清单

1. **禁止字符图标**：以下组件必须在实施波中清除字符符号并改为 `<Icon name="..." size={16} />`：
   - `session-reply-actions.tsx`：`⑂` → `Icon("activity" 或 新增 "fork"/"git-branch" 于 ui/icons.tsx)`、`⋯` → `Icon("more")`。
   - `session-message-items.tsx`：`▾` / `▸` → `Icon("down" / "chevron")`、`‹` / `›` → `Icon("back" / "right")`。
   - `session-view.tsx`：`↓ 回到底部` → `Icon("down") + "回到底部"`。
   - `desktop-composer.tsx`：`×` 移除按钮 → `Icon("close", size=12/14)`（SVG `strokeWidth=1.5`）。
   - `session-turn-status.tsx`：running 呼吸点用 `<span className="session-status-dot" aria-hidden="true" />`，completed 用 `Icon("check")`，failed 用 `Icon("close")`，waiting 用 `Icon("clock")`。
2. **栅格与焦环**：所有内边距与外边距必须为 `4px` 倍数；所有可交互控件 `:focus-visible` 仅使用 `outline: none; box-shadow: 0 0 0 2px var(--sage-focus)`；主要/次要按钮按压使用 `transform: scale(0.96)` + `var(--sage-motion)`。

---

## 4. 流式输出状态机与 Markdown 稳定性规格

### 4.1 五态流式生命周期

```ts
export type StreamRenderPhase =
  | 'idle'       // 无运行中回合，streamingText === null
  | 'thinking'   // execution === 'executing'，尚无正文 delta（仅呼吸点 / 思考块 / 工具进度）
  | 'streaming'  // 正在接收 text delta，按 rAF 合批刷新
  | 'settling'   // SSE 已结束，保留最后缓冲文本等待下一次 /.sage/state 耐久 turns 到达
  | 'durable'    // 耐久 turns 已涵盖本轮输出，渲染正式 ConversationNode 答案节点
```

1. **无缝交接规则（严守 C2）**：
   - 当 `consumeSessionStream` 返回/结束时，`session-controller.ts` **不得**立即执行 `setStreamingText(null)`；须将 `streamPhase` 置为 `'settling'` 并立即调用 `refresh('background')`。
   - 清除缓冲的触发条件（三选一成立即清理）：
     1. 下一次 `state` 投影返回 `execution === 'idle'` 且 `lastTurnEnd !== null` 或最新 `turns` 已包含本轮文本；
     2. 切换了 `matterRef` / 发生退出登录（`epoch` 递增）；
     3. 超过 `4,000ms` 兜底定时器仍未收到结束态，强制清理并触发一次核对读取，防止过期流文本长期滞留。
   - 若 `streamBroken === true`，立即退回平铺 `messages` 降级视图并隐藏流式缓冲（C10）。
2. **rAF 帧合并节流**：
   - SSE `onDelta` / `onReasoning` 到达的文本先写入 `pendingDeltaRef`；若当前无待执行 `requestAnimationFrame`，注册一帧回调集中将累积 delta 合入 React state；组件卸载、停止或切换 `matterRef` 时立即 `cancelAnimationFrame`。
   - **空闲零帧约束**：非 `thinking`/`streaming` 阶段绝不注册任何 `requestAnimationFrame` 或 `setInterval`。

### 4.2 `MarkdownText` 流式增强规格（[markdown.tsx](../../apps/sage-shell/src/product/app/markdown.tsx)）

1. **代码块语言头**：`CodeBlockPre` 从子元素 `code.props.className` 提取 `language-<lang>` 并在顶栏左侧展示只读小号语言标签（如 `python`、`sql`、`json`，无语言时不显示），右侧保留「复制代码 / 已复制」按钮。
2. **内联代码行高修复**：`.reply-body code` 设为 `padding: 0 4px; font-size: 12px; line-height: inherit; vertical-align: baseline`，禁止 `padding-top/bottom: 4px` 导致中文行距错乱。
3. **表格稳定性**：`.md-table-wrap` 加 `border: 1px solid var(--sage-border-tertiary); border-radius: 10px`，表格开启 `font-variant-numeric: tabular-nums`，最小列宽自适应避免流式到达时列宽剧烈跳变。
4. **段落引用与外链**：保持 `CiteStrip` 段落级 `[1] 来源` 胶囊与 `onOpenExternal` 安全按钮拦截，外观升级为 Level 1 轻胶囊。

### 4.3 W3 实时提示帧（Phase C · B1）

- `main/index.ts` `sessionStream` 在 `followLive` 收到 tool/call、tool/result、approval/ask、clarification/ask 事件时，额外写入：
  - `{ event: 'tool', callId: string, name: string, state: 'running' | 'done' | 'failed' }`
  - `{ event: 'attention', kind: 'approval' | 'clarification', requestId: string }`
- `session-transport.ts` 解析 `event` 帧并在 250ms 节流窗内触发一次 `refreshNow()`。**提示帧只负责加速拉取 `/.sage/state`，不直接修改 `ConversationNode` 数据，也不改变 C2 耐久真相语义。**

---

## 5. 统一节点模型 `ConversationNode` v2 与卡片注册表

扩展现有 [session-assembly.ts](../../apps/sage-shell/src/product/app/desktop/session/session-assembly.ts)（不破坏既有 `X-C05` 节点测试），补齐主列业务卡所需 `kind` 联合：

```ts
export type ConversationNodeKind =
  | 'user'                 // 用户消息（纯净正文 + 附件标签，悬停操作：编辑/复制/标为重要）
  | 'turn-status'          // 轮次状态条（运行中/完成/等你确认/未完成 + 折叠步骤含思考过程与工具详情）
  | 'answer'               // 助手答案（MarkdownText + 流式/Settling 状态 + 操作条）
  | 'artifact'             // 成果卡（类型图标/标题/大小与预检状态/预览/打开；>3 折叠）
  | 'parallel-subruns'     // 并行协作子任务卡（团队成员角色 + 状态 + 可展开输出）
  | 'delivery-acceptance'  // 交付验收 8 态 + 存为可复用流程 4 态（含预留交付物契约齐备度槽）
  | 'review-report'        // 内容审核结果卡 5 态（问题分组 + 一键全部改写 + 核对对比 + 单条撤销）
  | 'model-queue'          // 模型队列与退避重试提示卡（卖家语，不露 provider/failureCode 原文）
  | 'receipt'              // 审批/澄清/验收确认单行回执（含可撤回按钮，不露 requestId）
  | 'failure'              // 唯一回合失败卡（C3/C4 受控动作 + 折叠技术详情）
  | 'suggestions'          // 回合完成后 2–3 条下一步建议胶囊
  | 'command-result'       // 斜杠命令结果卡（紧凑 Level 1 提示块）
  | 'history-gap'          // 12 轮视口上限外的历史分页装载条与折叠历史轮次
```

- **Key 稳定性不变量**：所有节点 `key` 必须基于持久标识（`u:${requestId}`、`turn-status:${runSeq}:${turn}`、`answer:${runSeq}:${turn}:${seq}`、`a:${artifactRef}`、`r:${requestId}`、`review:${reportId}`、`accept:${matterRef}`、`subruns:${sessionId}`），同一轮询周期与流式切换不发生 React 重挂载。
- **卡片注册表契约（[session-card-registry.tsx](../../apps/sage-shell/src/product/app/desktop/session/session-card-registry.tsx)）**：`session-main-column.tsx` 只允许通过 `renderNode(node, ctx)` 渲染；未登记 `kind` 返回 `null` 并在 dev 构建打印一次告警，禁止输出原始 JSON。

---

## 6. 15 类动态组件全维度规格（含 `BR-08` 45 帧覆盖）

| # | 动态组件 / 区域 | 对应原型帧 | 形态与层级 | 触发动作与交互规则 | 工程细节去向 |
| --- | --- | --- | --- | --- | --- |
| 1 | **会话顶栏与状态条** | `633:2`, `684:2` | 顶栏：可编辑标题（1–60 字，Enter 存 / Esc 退）+ 主责专家胶囊（`MGT-*` 标注「顾问 · 决策由您本人作出」）+ 简洁状态词 + 右栏开关（闭态有新成果/资料亮提示点）；**移除六阶段导轨** | 点击标题行内编辑；点击右栏开关切换面板 | 编排快捷入口移入右栏进度底部；原 `session-header-actions` `协作流程` 按钮退场 |
| 2 | **用户消息气泡** | `633:2`, `684:2` | Level 1 轻底气泡（`--sage-bubble` + `--sage-ink`），右对齐最大宽 `82%`；纯净剥离 `<sage_context_bar>` 后的用户正文 + 附件名标签；版本切换 `‹ 原文 / v2 ›` 与编辑态仅在多版本或点击时展开 | 悬停/聚焦显示「编辑」「复制」「标为重要」轻量按钮；编辑保存产新版本不覆盖原文（C12） | `有效上下文指纹`、`ecHash`、`memory:`、`unsent` 英文标记全部移入消息「技术详情」 |
| 3 | **轮次状态条 (`turn-status`)** | `681:2`, `684:2` | Level 1 单行胶囊条（高 32px，圆角 10px）：运行中带呼吸点 + 最新业务动词 + 实时秒表；完成态带对勾 + `已完成 · 用时 X · 查阅 N 份资料 · 生成 M 份成果`；等你确认态带琥珀左色条 + 「等你确认：… ↓」；失败态红色提示 | 点击展开垂直时间线步骤列表：第 0 项可为折叠「思考过程」，其后为每步业务动词 + basename/域名 + 耗时；点击「等你确认」自动滚动并聚焦 Action Dock | 每步可再点开 `[data-tech-detail]` 查看原始工具名、diff hunk（`+N −M`）、参数与 `resultText` |
| 4 | **答案正文与操作条 (`answer`)** | `633:2`, `681:2` | Level 0 开放列 `MarkdownText`；代码块带语言名与复制反馈；底部操作条（最后一轮常显，历史轮悬停/聚焦显示）：`复制`、`有用`、`没用`、`更多 ⋯`（`引用追问`、`存为知识卡`、`标为重要`、`从这里另开任务`、`侧聊`） | `有用`/`没用` 发 `/.sage/feedback`，仅 `accepted` 才展示「已记录，感谢反馈」；「存为知识卡」改走后台整理或清晰填入，不在可见提示说 `/dream` | `feedbackRequestId` 仅存于 `data-*` 或技术详情 |
| 5 | **主列成果卡 (`artifact`)** | `633:2`, `2037:2` | Level 1 水平卡：32px 彩色类型图标区（表格/文档/图片/代码/网页/PDF）+ 标题 + 类型名词 + 大小/预检摘要 + `预览`（主按钮）+ `打开`；>3 张时折叠为「本轮共生成 N 份成果 · 查看全部」 | 点击 `预览` 打开并聚焦右栏预览；`absent` 显示「文件已不在工作区」并禁用打开；`unconfirmed` 显示「正在确认文件」 | 原始绝对路径、hash 不外露 |
| 6 | **并行协作子任务卡** | `680:2` | Level 2 轻边界卡（`brand` 左色条）：标题「团队协同分工 · N 项」，列出专家岗位名 + 任务摘要 + 运行状态（进行中 / 已完成 / 没成功），状态与 `turn-status` 同源 | 点击「查看输出」展开该成员阶段汇报；或跳右栏「参与者」 | `toolCallId`、`sessionId` 移入 `data-*` 与技术详情 |
| 7 | **交付验收 8 态 & 存为 Playbook 4 态** | `714:2`, `2038:2`, `2089:*`, `2239:*`, `687:2`, `2039:2` | Level 2 语义卡（`success`/`brand` 左色条）：标题「待您验收的成果」，列出候选产物 + **交付物契约齐备度预留区** + `验收通过`（`.primary-button`） / `退回修改`（必填原因校验）；验收锁定后原位出现「存为可复用流程」表单（4 态） | 仅用户显式点击触发 `/.sage/acceptance/decide` 或 `/.sage/playbook`；退回原因空值禁提并标必填提示 | `artifactVersion` / 锁定态详情进技术详情或精简副文案 |
| 8 | **内容审核结果卡 5 态** | `679:2`, `2294:757..1965`, `2297:14` | Level 2 语义卡（`brand` 左色条）：标题「内容合规审核」+ 风险分类胶囊（高/中/低）+ 发现明细（原文引用 + 改写建议 + 依据）+ `应用全部改写`（4 阶段：起点 → 正在生成改写版本 → 改写版本已生成 → 改写版本核对对比 + 逐条撤销） | 全部使用线性图标与清晰对比排版；导出报告保留 Markdown 导出 | `report.artifactId` 与 findingId 移入 `data-*` |
| 9 | **底部 Action Dock（审批 + 估算 9 态 + 澄清 + 额度）** | `672:2`, `2736:*`, `2777:*`, `3311:4118`, `761:2`, `2687:*` | 替换输入框位置的 Level 2 强决策卡（`warning` 3px 左色条 + `var(--sage-shadow)`）：显示「第 `i / n` 项」、标题「需要你确认：{业务动词}{目标}」、三行表（`将要做什么`、`会影响什么`、`有效范围`）、主按钮 `允许这一次`、次按钮 `不允许`；折叠区承载 `#scope`（本任务/本工作区/有效期/连接器授权）与 `2736:*` 用量估算 9 态；澄清卡展示问题与字母选项 + `.primary-button` `发送答案`；失效卡仅显示「这项请求已失效」+ `知道了`；额度耗尽展示友好停机与前往账单入口 | 草稿 text 与光标上移保活；审批永排澄清前；`Esc` 不关闭 Dock；长期授权不替代 `allowed-once` 主语义（C8） | 原始 `toolName`、token 原始计数、参数 JSON 全部收进 Dock 底部「技术详情 ▸」 |
| 10 | **确认回执行 (`receipt`)** | `2687:43/531` | Level 0 单行静默记录：`✓ 你允许了修改 listing-us.csv（仅这一次）· 14:02` 或 `✕ 你拒绝了处理数据 · 14:03` | 仅当后端仍允许撤回时在右侧显示轻量 `撤回` 按钮 | `requestId` 只存 `data-request-id`，绝不拼接进可见文本 |
| 11 | **失败卡 (`failure`) & 模型排队卡** | — | 失败卡：Level 2（`danger` 左色条），每回合最多 1 张，使用 `session-copy.ts` `failureCopy(code)` 给出一句人话与合法动作（C3 `unknown` 仅 `核对一下`；C4 `reply.actions` 含 retry 才给 `重试`；模型类给 `去设置模型`）。模型排队卡合并进运行中状态区或 Dock 上方轻提示（「模型响应较慢，正在自动重连第 N 次…」） | 点击动作执行重试/核对/跳转设置 | 原始 `endError.message`、`provider`、`failureCode` 进卡底「技术详情 ▸」 |
| 12 | **后续建议胶囊 (`suggestions`)** | `681:2`, `2273:2` | Level 1 水平可折行胶囊（圆角 `999px`，`1px solid var(--sage-border)`）：2–3 条 ≤ 24 字业务下一步建议 | 点击填入输入框草稿（不覆盖已有非空文本，不自动发送）；`incomplete` 回合、关闭偏好或请求失败时静默不显示 | — |
| 13 | **底部精简输入舱 + 排队条 + 条件提示条** | `633:2`, `684:2` | 常规仅展示：`输入框` + `专家`（仅首轮可选，锁定后只读）+ `资料` + `附件(含数量角标)` + 发送四态（发送/加入队列/停止/继续，运行输入时副按钮 `插话`）；输入舱上方紧贴紧凑排队/待继续条（支持行内编辑/移除）与单行条件提示条（容量 ≥ 80% / 暂停带附件 / 超长 / 本机 token 上限告警）；右下 `⋯` 打开「高级」弹层收容模型、上下文环、缓存、压缩读数 | `/` 呼出双分组斜杠指令菜单；拖拽/粘贴文件走既有 `adopt -> upload -> stored` 链；`Enter` / `⌘Enter` 遵守中文输入法组字锁 | 模型名、KV 缓存命中率、压缩释放量全部留在「高级」弹层内 |
| 14 | **右栏 6-Tab 工作区 + 侧聊覆层** | `683:2`, `653:2` | 固定宽 `320px`（`< 1100px` 变浮层抽屉），Tab 严格 ≤ 6：`进度`、`成果`、`资料`、`参与者`（有真实参与者才出）、`浏览器`（opt-in 才出）、`当前打开成果预览`；`进度` 顶部显示跨轮状态条，底部折叠 `技术详情 ▸`（终端 / 后台任务 / 运行档案 / 协作流程）；侧聊 (`653:2`) 为从消息「更多 → 侧聊」或右栏呼出的覆层抽屉，不占 Tab 槽位 | 会话首次出现 `ready` 成果自动打开预览一次；侧聊内支持新建、多轮对话与显式「带回主会话」（C6） | 终端、任务、档案、编排均保留真实只读入口，但默认折叠 |
| 15 | **空态模板卡 & 长会话分页 & 侧栏等你处理** | — | 空态：时间问候语 + 副标题 + 3–6 张按主责专家派生（或首页亲和）场景模板卡 + 输入舱；长会话：首屏完整挂载最近 12 轮，更早轮次默认只挂折叠标题，滚到顶部自动分页加载并补偿 `scrollTop`；侧栏顶部固定「等你处理 (n)`」（审批→澄清→失败），任务行带语义胶囊徽标 | 点击模板卡填入输入框；点击「等你处理」或 OS 通知深链（`matterRef + requestId`）直达任务与 Action Dock；n=0 时隐藏入口 | — |

---

## 7. 业务用语单一事实源与扩展禁词门禁

- **分工边界（P-07 防双家）**：
  - 跨页通用文案（通用操作、首页、专家、扩展、设置等）归 [copy-catalog.ts](../../apps/sage-shell/src/product/app/desktop/ui/copy-catalog.ts)（`DESKTOP_COPY`）。
  - 会话动态面专用词典（工具动词、目标截断、状态词、授权范围、产物类型名词、失败解释、`Action Dock` 三行说明模板、排队/回执人话模板）唯一归 [session-copy.ts](../../apps/sage-shell/src/product/app/desktop/session/session-copy.ts)。
- **新增漏网工程词清零项（扩展 `session-copy-voice-gate.spec.tsx`）**：
  - 原禁词继续保留：`\bbash\b`、`\bapply_patch\b`、`\btool\b`、`\btokens?\b`、`\bKV\b`、`\bCache\b`、`\bsessionId\b`、`\bcallId\b`、`\brunSeq\b`、`遥测`、`KV Cache`、`缓存命中`、`会话 ?ID`、`/dream`。
  - 本规格新增拦截（默认视图 `[data-tech-detail]` 之外不得出现）：`requestId`、`有效上下文指纹`、`候选产物`、`\bunsent\b`、`toolCallId`、`\bprovider\b`、`回执\s+[a-z0-9:-]{6,}`。

---

## 8. 架构约束、兼容契约与 `Sanbao#1` 补验边界

### 8.1 兼容契约 C1–C12（全部保持，破坏即阻断）

| 编号 | 契约原文要求 | 本规格落点 |
| --- | --- | --- |
| C1 | 「执行中」只以 `execution === 'executing'` 判定 | `NodeStatus.running` 与流式态唯一触发源 |
| C2 | 流式文本只用于展示，回合结束用轮询耐久结果替换 | Settling Bridge 在收到新耐久 `turns` 后才卸缓冲 |
| C3 | 结果未知只显示「核对」 | `incomplete.unknown` 与提交未知只展示核对动作 |
| C4 | 只有 `reply.actions` 含 `retry` 才显示「重试」 | `SessionFailureCard` 严格受 `actions` 白名单控制 |
| C5 | 请求体 ≤ 16384 字符 / ≤ 4096 字节；附件先暂存；暂停带附件被拒 | 输入舱条件提示条与 `submitDesktopSession` 守卫 |
| C6 | 会话身份由 `matterRef` 决定，前端不生成；侧聊是独立子会话 | 侧聊覆层抽屉与主会话带回动作 |
| C7 | 暂停显示「待继续」列表；队列项三类位置 | 输入舱上方紧凑排队条（保留编辑/移除与截断锁） |
| C8 | 审批只有允许一次 / 拒绝；长期授权只走 grant 台账；失效显示「已失效」 | `Action Dock` 审批卡与 `receipt` 节点 |
| C9 | 工具 part 三态；文件只显示 basename | `toolTarget` 与 `StepItem` |
| C10 | `streamBroken` 退回扁平 transcript；字段缺失显示「未知」或省略，不写 0 | 装配层 `null` 语义与降级分支 |
| C11 | 专家在首次创建时确定，不能中途切换 | `B6` 首轮 `agentPreset` 参数；已创建会话专家锁为只读 |
| C12 | 编辑生成新版本，不就地修改 | `UserMessageItem` 版本历史条 |

### 8.2 模块目录、行数上限与单 writer 锁点

- 遵守 [ADR-0560](../adr/ADR-0560.md) `MODULE_ROSTERS`：renderer 新文件只能落入 `desktop/session/`、`desktop/composer/`、`desktop/ui/`；`main` 层新扩展只能落入 `main/main-session-ux-wiring.ts`（或 `main/session/`）。
- 严格遵守行数上限：`styles.ts < 800`（现 793）、`session-view.tsx < 800`（现 790）、`desktop-composer.tsx < 800`（现 762）、`page.tsx < 800`（现 795）、`main/index.ts < 1680`（现 1616）。
- **包体预算策略**：先在 Phase B 删除旧版 4 处重复过程块与冗余内联样式回收体积；仅当 `build-renderer.mjs` 实测触碰 `5,430,000` 字节时，按 [ADR-0547](../adr/ADR-0547.md) 先例独立立预算 ADR 上调至 `5,460,000` 字节，禁止提前虚增预算或靠裁剪正当功能/注释降体积。

### 8.3 `Sanbao#1` 缺陷停验边界

`2026-11-28` 协调记录确认审批应答链存在组合级缺陷（`activeAttemptId` 单例撞 `active-attempt` 导致 `protected-effect-unavailable`，[协调票据](../plans/2026-11-28-chat-ux-coordination-tickets.md) §0.3）。因此：
- Phase A/B 期间，`Action Dock` 审批交互必须跑通组件级 mock、键盘焦点、草稿保活与禁词单测；
- 真机 Electron 端到端「点击允许一次 → Host 续跑闭环」在 `Sanbao#1` 修复合入前不得宣称真机验收通过，须在对应票据明确标注「真机审批闭环待 `Sanbao#1` 修复后补验」。

---

## 9. 验收矩阵与门禁命令（真实可执行口径）

- 单包类型检查与构建：`pnpm --dir apps/sage-shell typecheck && pnpm --dir apps/sage-shell build`
- 定向单测：`cd apps/sage-shell && node scripts/test.mjs run <spec-path>`
- 电子隔离跑测：`pnpm --dir apps/sage-shell test:electron`
- 仓根快速门禁（提交前）：`pnpm run gate`
- 仓根全量门禁（推送前，含 `sage-idle-render` 与工作树检查）：`pnpm run gate:full`
- 视觉全矩阵验收：Phase B 收口时对隔离实例截图覆盖 `5 核心状态 + 验收/审核/并行/估算扩展态 × 6 套风格 × 亮暗双模式 × 880/1024/1440px`，零横向溢出（`scrollWidth === innerWidth`），空闲 60s `productFrames <= 2`。
