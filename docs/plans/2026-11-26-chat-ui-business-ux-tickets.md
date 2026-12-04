---
title: Sage 会话层业务化改版执行票据（W1 降噪 · W2 重构 · W3 增强）
doc_type: workflow
module: sage-shell
topic: chat-ui-business-ux-tickets
status: draft
created: 2026-11-26
updated: 2026-11-26
owner: self
source: human+ai
---

# Sage 会话层业务化改版执行票据

- 日期：2026-11-26
- 状态：draft（18 张票据，均未开工）
- 规范面：[改版规格](../specs/2026-11-26-chat-ui-business-ux-spec.md)（下文"规格 §x"指此文件）
- 方案：[改版方案](2026-11-26-chat-ui-business-ux-plan.md)
- 决策：[ADR-0546](../adr/ADR-0546.md)
- 原型：[prototype.html](../design-loop/2026-11-26-chat-ui-business-ux/prototype.html)
- 路径约定：`desktop/` = `apps/sage-shell/src/product/app/desktop/`；`main/` = `apps/sage-shell/src/main/`；`test/` = `apps/sage-shell/test/`。

---

## 0. 执行原则

### 0.1 红线

1. 兼容契约 C1–C12（规格 §8）不得破坏。每张票据的验收都包含"既有会话单测全绿"。
2. 不引入新 UI 依赖（assistant-ui、Tailwind、Radix 等）。只用 `theme-tokens.ts` 既有 token。
3. 每项降噪都保留技术详情二级入口（`[data-tech-detail]`）。不得删除信息，只能移位。
4. 不改 `vendor/dsh-desktop.pin`，不改 host 协议版本。
5. 不写"成功"代替"未知"。读不到就不渲染或显示"未知"。
6. 汇报用 ASD-STE100 风格。门禁未运行必须写"未运行"及原因。

### 0.2 串行锁点

- **L1（宿主 IPC 桥）**：`src/protocol.ts` + `src/host/bridge-endpoints.ts`。本改版仅 C16 可能触碰。
- **L2（路由与授权表）**：`src/appservice/route-authority-matrix.json` + `src/main/action-authority-table.ts`。C13–C17 触碰，必须串行合入。
- **L3（行数门禁）**：`main/index.ts < 1680`（**现 1678，余 2 行**）；`desktop/*.{ts,tsx} < 800`。高危文件：`session-view.tsx` 783、`desktop-composer.tsx` 798、`page.tsx` 798、`session.ts` 785、`client-readout-parsers.ts` 793、`client.ts` 779、`desktop-sidebar-shell.tsx` 773、`styles.ts` 773。**先拆后加。**
- **L4（基座 pin）**：本改版不触碰。

### 0.3 关口

- **G-Design（设计确认）**：W2 开工前，用户确认原型 5 状态，并决定是否回写 Figma。W1 不受此关口约束。
- **G-Wave**：每波结束在隔离实例截图 5 状态（深浅色），对照原型，附入 PR。

### 0.4 波次表

| 波次 | 票据 | 出口 |
| --- | --- | --- |
| **W1 · 降噪** | C01 → C02、C03、C04（C02–C04 可并行） | 会话层默认视图通过禁词门禁；输入框只剩 4 个入口；失败只有一个来源 |
| **W2 · 重构** | C05 → C06 → C07；C05 → C08；C06 → C09 → C10；C11 独立 | 主列只经注册表渲染；处理卡替换输入框；成果卡 + 右栏自动预览；右栏 4 标签 |
| **W3 · 增强** | C12（依赖 C07）；C13（依赖 C08）；C14；C15（依赖 C07）；C16（依赖 C08、C12）；C17（依赖 C03）；C18（依赖 C07） | 实时提示；审批摘要；可重命名；后续建议；等你处理；首轮选专家；插话 |

```text
W1: C01 ─┬─> C02
         ├─> C03
         └─> C04
                 [G-Design]
W2: C05 ─┬─> C06 ─┬─> C07 ─┬─> C15 (W3)
         │        │        └─> C18 (W3)
         │        └─> C09 ─> C10
         └─> C08 ─┬─> C13 (W3)
                  └─> C16 (W3, 亦依赖 C12)
    C11（独立）
W3: C12（依赖 C07）、C14（独立）、C17（依赖 C03）；L2 串行顺序：C13 → C14 → C15 → C16 → C17
```

### 0.5 每票通用验收

- `node scripts/test.mjs run`（于 `apps/sage-shell`）中会话相关 spec 全绿。
- `node scripts/gate.mjs --scope sage` 通过（Node ≥ 22）。
- 涉及 UI：隔离实例截图（浅色 + 深色）；减弱动效下无动画。
- 非机械改动附 Note（`docs/notes/implemented/surface/`），回引 ADR-0546。

---

## W1 · 降噪

### C01 · 业务用语表 `session-copy.ts`

- **依赖：** 无。
- **问题与证据：**
  - 工具动词映射散在 `desktop/session-process.tsx:83-94`（`PROCESS_TOOL_ACTION`），内嵌工具行 `desktop/session-turn-stream.tsx:33` 直接显示 `part.name`。
  - 状态文案 `TOOL_STATE_LABEL` 在 `session-turn-stream.tsx:16`；失败文案分散在失败卡与 `endError.message`。
- **实施方案：**
  1. 新建 `desktop/session-copy.ts`，导出：`toolVerb(name)`、`toolTarget(part)`、`toolStateLabel(state)`、`grantScopeLabel(scope)`、`artifactKindLabel(kind)`、`failureCopy(code)`、`outcomeLabel(kind)`。内容按规格 §6。
  2. `session-process.tsx` 的 `PROCESS_TOOL_ACTION` / `processToolAction` 改为从 `session-copy.ts` 再导出，保持现有调用点签名。
  3. `toolTarget`：文件取 basename；URL 取域名；检索取查询词前 30 字；命令不显示。
  4. 未知工具 → "执行步骤"；未知失败码 → 规格 §6.4 兜底文案，不插值 code。
- **允许文件：** `desktop/session-copy.ts`（新）、`desktop/session-process.tsx`、`test/product-app/session-copy.spec.ts`（新）。
- **验收判据：**
  - 单测覆盖规格 §6.1 全部工具名、§6.2 全部状态、未知兜底。
  - `session-process.tsx` 行数不增加。
  - 现有 `processToolAction` 调用结果，除 `bash` 族由"运行命令"变为"处理数据"外，不变（单测断言）。
- **锁点：** 无。

### C02 · 工具行与审批卡去工程词

- **依赖：** C01。
- **问题与证据：**
  - `session-turn-stream.tsx:33` 显示原始工具名；`:27-29` 显示 `+N −M`。
  - 审批卡标题是 toolName，并显示 tokens 估算（`session-control-sections.tsx` 中 `ApprovalPendingCard`）。
  - 回复区"来源：会话 {sessionId}"、"回执 xxx；遥测未启用"等文案。
- **实施方案：**
  1. `StreamToolRow`：显示 `toolVerb` + `toolTarget` + `toolStateLabel`。原始名、diff 计数、`resultText` 移入 `<details data-tech-detail>`，summary 文案"技术详情"。
  2. `ApprovalPendingCard`：标题改"需要你确认：{动词}{目标}"；tokens 估算与原始工具名移入技术详情；作用域按 `grantScopeLabel`。
  3. 回复区与反馈 toast：删除 sessionId、回执号、"遥测"字样；需要时放技术详情。
- **允许文件：** `desktop/session-turn-stream.tsx`、`desktop/session-control-sections.tsx`、`desktop/session-reply-actions.tsx`、`desktop/session-message-items.tsx`、对应 spec。
- **验收判据：**
  - 渲染含 `bash`、`apply_patch` 工具 part 的回合，默认 DOM（排除 `[data-tech-detail]`）不含原始名、`+N`、`tokens`。
  - `data-tool-call` 等 `data-*` 属性保留。
  - 审批允许 / 拒绝 / 撤回行为测试不变。
- **锁点：** 无。

### C03 · 输入框降噪与"高级"弹层

- **依赖：** C01。
- **问题与证据：** 绑定行 `desktop/composer-bindings-row.tsx` 显示主责专家 · 模型 · 缓存命中率 · 省略图片 · 压缩 · 上下文环（`composer-context-ring.tsx`）；chips 含目标、工作区、模式、技能、插件。`desktop-composer.tsx` 798 行，无余量。
- **实施方案：**
  1. 先拆：把 `desktop-composer.tsx` 中 chips 与绑定行渲染拆到新文件 `desktop/composer-advanced-popover.tsx` 与 `desktop/composer-hints.tsx`，`desktop-composer.tsx` 净减行数。
  2. 默认可见：输入框、`专家`、`资料`、`附件`、发送按钮。
  3. `高级` 弹层（`⋯` 按钮，`aria-haspopup="dialog"`）：模型、上下文占用、缓存、省略图片、压缩、技能、插件、斜杠命令说明。
  4. 人话提示条（`composer-hints.tsx`）：规格 §5.4.1 三条，条件成立才出现。
- **允许文件：** `desktop/desktop-composer.tsx`、`desktop/composer-bindings-row.tsx`、`desktop/composer-context-ring.tsx`、`desktop/composer-context-extras.tsx`、`desktop/composer-advanced-popover.tsx`（新）、`desktop/composer-hints.tsx`（新）、`desktop/styles-*.ts`（仅新增类）、对应 spec。
- **验收判据：**
  - 默认渲染不含"KV"、"缓存"、"tokens"、模型名。
  - 弹层内容与改动前绑定行信息一一对应（快照比对）。
  - 上下文 ≥ 80% 时出现提示；< 80% 不出现。
  - 中文输入法组字不误发（既有测试保持）。
  - `desktop-composer.tsx` < 790 行。
- **锁点：** L3。

### C04 · 失败、空态与回复操作文案

- **依赖：** C01。
- **问题与证据：** 每轮底部直接显示 `endError.message`，与失败卡并存；空态"当前会话尚无可读消息"；回复操作仅图标，"提炼知识卡片"插入 `/dream`（`session-reply-actions.tsx`）。
- **实施方案：**
  1. 删除轮底 `endError.message` 原文显示，移入失败卡技术详情。失败卡文案统一走 `failureCopy`。
  2. 空态改为问候 + 输入框（场景模板卡留给 C11）。
  3. 回复操作：文字 + 图标（复制 / 更多）；"提炼知识卡片"改名"存为知识卡"，不在 UI 显示 `/dream`（底层仍可发送该命令）。
  4. 扩展 `test/product-app/desktop-copy-voice.spec.ts`：会话层默认渲染快照对规格 §6.3 禁词断言，排除 `[data-tech-detail]`。
- **允许文件：** `desktop/session-view.tsx`（只删不增）、`desktop/session-reply-actions.tsx`、`desktop/session-control-sections.tsx`、`desktop/session-message-items.tsx`、`test/product-app/desktop-copy-voice.spec.ts`、对应 spec。
- **验收判据：**
  - 禁词门禁对会话 5 状态快照全绿。
  - 失败回合 DOM 中只有一处失败文案。
  - `重试` 仍只在 `reply.actions` 含 retry 时出现（C4）；outcome-unknown 只出现"核对一下"（C3）。
- **锁点：** L3（`session-view.tsx` 783 行，只允许净减）。

---

## W2 · 重构（G-Design 通过后开工）

### C05 · 会话装配层 `session-assembly.ts`

- **依赖：** C01。
- **问题与证据：** `DesktopSessionViewProps` 约 70 props（`session-view.tsx:45-146`）；十余个平行数组在视图层分别渲染，导致过程重复 4–5 处。A1 过程装配只覆盖 tool-results（`session-process.tsx:8-15`）。
- **实施方案：**
  1. 新建 `desktop/session-assembly.ts`：`assembleConversation(input): ConversationNode[]`，类型按规格 §4.2–4.3。纯函数。
  2. 复用 `groupProcessResults`、`processToolMeta`，不另立工具分类。
  3. `key` 规则：user=`u:{requestId}`（与消息标记 key 一致）；turn 系节点=`{kind}:{runSeq}:{turn}`；artifact=`a:{artifactRef}`；receipt=`r:{requestId}`。
  4. 本票不改渲染。旧视图并行存在。
- **允许文件：** `desktop/session-assembly.ts`（新）、`desktop/session-assembly-types.ts`（新，可选）、`test/product-app/session-assembly.spec.ts`（新）。
- **验收判据：**
  - 单测覆盖：C1（accepted 但未 executing → 非 running）、C2（流式与轮询替换）、C3（unknown → 只有 verify）、C4（无 retry action → 无 retry）、C9（三态 + basename）、C10（缺字段 → null；streamBroken → 扁平）、C12（编辑新版本 → 两个 user 节点）。
  - 同一输入两次调用 key 完全相同；新增一条 part 后旧节点 key 不变。
  - 每文件 < 800 行。
- **锁点：** 无。

### C06 · 卡片注册表

- **依赖：** C05。
- **实施方案：**
  1. 新建 `desktop/session-card-registry.tsx`：`renderNode(node, ctx)`，按 `kind` 分发到组件。
  2. 新建组件文件：`session-turn-status.tsx`（轮次状态条）、`session-artifact-card.tsx`、`session-receipt-line.tsx`、`session-failure-card.tsx`（迁移现有失败卡）。answer / user 复用现有组件。
  3. 未登记 kind：返回 `null`，开发构建 `console.warn` 一次。
- **允许文件：** 上述新文件、`desktop/styles-*.ts`（新增类）、对应 spec。
- **验收判据：** 每种 kind 有组件测试；未知 kind 不渲染原始 JSON。
- **锁点：** 无。

### C07 · 主列叙事切换

- **依赖：** C02、C06。
- **问题与证据：** 主列约 15 类块（见方案 §4）；过程折叠、ProcessResults、回合尾栏、内嵌工具行重复。
- **实施方案：**
  1. 先拆：把 `session-view.tsx` 主列渲染部分移到新文件 `desktop/session-main-column.tsx`，只接收 `nodes` + 回调。
  2. 主列只调用 `renderNode`。
  3. 删除默认视图中的：主列过程折叠、ProcessResults 尾部、回合尾栏统计行、`StreamToolRow` 内嵌行、顶栏六阶段导轨。事实进入轮次状态条展开区（步骤列表 + 每步技术详情）。
  4. 状态条：运行中每秒刷新已用时（本地计时，仅展示）；完成折叠；点开展开步骤；减弱动效下无动画。
  5. 回复操作条：`复制`、`有用`、`没用`、`更多`（规格 §5.2）。有用 / 没用调用 `/.sage/feedback`；仅 accepted 时提示"已记录"。
- **允许文件：** `desktop/session-view.tsx`、`desktop/session-main-column.tsx`（新）、`desktop/session-turn-stream.tsx`、`desktop/session-process.tsx`、`desktop/session-stage-rail.tsx`、`desktop/session-reply-actions.tsx`、`desktop/session-turn-status.tsx`、`desktop/styles-*.ts`、对应 spec。
- **验收判据：**
  - 规格 S1：单轮助手回复默认 DOM 的 `data-node-kind` 种类 ≤ 5。
  - 规格 S3：每个 callId 在默认 DOM（排除展开区与技术详情）出现 0 次；展开后出现 1 次。
  - idle render rAF ≤ 2（既有门禁）。
  - `session-view.tsx` < 700 行。
- **锁点：** L3。

### C08 · 处理卡替换输入框

- **依赖：** C05、C02。
- **问题与证据：** 审批卡嵌在工具行后（`session-turn-stream.tsx:48-53`），用户可能看不到；处理后无主列回执。
- **实施方案：**
  1. 新建 `desktop/session-action-dock.tsx`：有 pending 审批或澄清时，替换输入框渲染。排序：审批 → 澄清 → 到达时间。显示"第 i / n 项"。
  2. 审批卡结构按规格 §5.4.2：标题、三行说明（W2 由 `toolVerb`/`toolTarget`/`grantScopeLabel` 推导；字段读不到的行不显示）、`允许这一次` / `不允许`、`更多选项 ▾`（长期授权）、技术详情。
  3. 失效卡：`这项请求已失效` + `知道了`。
  4. 处理后：装配层生成 `receipt` 节点；回执行可"撤回"（仅后端仍可撤回时）。
  5. 草稿保留：dock 显示期间输入框卸载但草稿 state 上移保存；恢复时还原光标。
  6. 主列对应轮次状态条显示"等你确认：{动作}"，点击滚动到 dock。
  7. 从 `session-turn-stream.tsx` 移除内嵌审批 / 澄清卡。
- **允许文件：** `desktop/session-action-dock.tsx`（新）、`desktop/desktop-composer.tsx`（仅挂载点，净行数不增）、`desktop/session-turn-stream.tsx`、`desktop/session-control-sections.tsx`、`desktop/session-approvals.ts`、`desktop/session-assembly.ts`、对应 spec。
- **验收判据：**
  - 规格 S4：有 pending 时输入框不在 DOM；发送快捷键无效。
  - 允许一次 / 拒绝 / 授权作用域 / 撤回 / 失效五条路径测试。
  - 回执行文案含动作、范围、时间；无 requestId 外露。
  - 键盘：dock 出现时焦点移到主按钮；`Esc` 不关闭 dock。
- **锁点：** L3。

### C09 · 主列成果卡与右栏自动预览

- **依赖：** C06。
- **实施方案：**
  1. `session-artifact-card.tsx`：类型图标、标题、`artifactKindLabel`、状态、`预览` / `打开`。> 3 个折叠。
  2. 新 hook `desktop/use-artifact-autopen.ts`：会话首次出现 ready 成果 → 打开右栏并选中；用户手动关闭后本会话不再自动打开（内存，按 matterRef）。
  3. absent / unconfirmed 文案按规格 §5.3。
- **允许文件：** `desktop/session-artifact-card.tsx`、`desktop/use-artifact-autopen.ts`（新）、`desktop/session-artifact-rail.tsx`、`desktop/session-view.tsx`（仅挂载）、对应 spec。
- **验收判据：** 规格 S5；absent 不显示"打开"；预览与右栏选中项一致。
- **锁点：** L3。

### C10 · 右栏 4 标签与侧聊抽屉

- **依赖：** C09。
- **问题与证据：** 右栏有进度 / 成果 / 资料 / 参与者 / 浏览器，进度下再嵌侧聊 / 终端 / 任务 / 档案 / 编排（`session-artifact-rail.tsx`、`session-rail-sections.tsx` 613 行）。
- **实施方案：**
  1. 标签收为 `进度`、`成果`、`资料`、`参与者`；浏览器伴随页并入资料预览。
  2. `进度`：复用装配层 turn-status 节点的跨轮列表；底部 `技术详情 ▸` 折叠区含终端、任务、档案、编排。
  3. 侧聊：新建 `desktop/session-side-chat-drawer.tsx`，从回复"更多 → 侧聊"打开；"带回主会话"仍需用户显式发送（C6）。
  4. 顶栏"编排"按钮移除；`⌘⇧G` 快捷键改为打开进度技术详情中的编排。
- **允许文件：** `desktop/session-artifact-rail.tsx`、`desktop/session-rail-sections.tsx`（先拆）、`desktop/session-rail-tech-detail.tsx`（新）、`desktop/session-side-chat-drawer.tsx`（新）、`desktop/session-header-actions.tsx`、`desktop/session-companion-browser.tsx`、对应 spec。
- **验收判据：** 4 标签；技术详情默认折叠；侧聊创建 / 发送 / 带回测试保持；快捷键表更新。
- **锁点：** L3。

### C11 · 空态模板卡与长会话自动上翻

- **依赖：** 无（可与 C05 并行）。
- **实施方案：**
  1. 空态：问候 + 3–6 张场景模板卡，数据取主责专家技能目录（读不到不显示）；点击填入输入框，不自动发送。
  2. 长会话：主列滚到顶部时自动调用 `/.sage/session/history`（`session-family.ts` 现有能力）加载一页；游标失效无游标重读；加载中显示一行"正在加载更早内容"。
  3. 首屏完整挂载最近 12 轮；更早轮次只挂折叠状态条 + 答案首段。
- **允许文件：** `desktop/session-history-banner.tsx`、`desktop/session-scroll.ts`、`desktop/session-empty-state.tsx`（新）、`desktop/session-family.ts`（只读调用）、对应 spec。
- **验收判据：** 30 轮会话滚动加载无跳动（scrollTop 补偿）；cursor-stale 恢复测试；空态无"尚无可读消息"。
- **锁点：** 无。

---

## W3 · 增强（小幅后端扩展）

> 所有 main 侧新代码放 `main/main-session-ux-wiring.ts`（新）。`main/index.ts` 只允许增加 ≤ 2 行挂载。L2 触碰票据按 C13 → C14 → C15 → C16 → C17 串行合入。

### C12 · 会话流提示帧（B1）

- **依赖：** C07。
- **实施方案：**
  1. main：`/.sage/session/stream` 在折叠到 tool/call、tool/result、approval 请求、clarification 请求事件时，推 `{event:'tool',...}` / `{event:'attention',...}` 帧（规格 §7 B1）。
  2. renderer：`session-transport.ts` 解析新帧；收到即触发一次 `/.sage/state` 重读（节流 250ms）；不直接改节点。
  3. 旧客户端忽略未知帧（向后兼容）。
- **允许文件：** `main/main-session-ux-wiring.ts`（新）、`main/session-channel*.ts`（只增帧推送调用）、`desktop/session-transport.ts`、`desktop/session-controller.ts`、对应 spec。
- **验收判据：** 工具开始到状态条更新 < 500ms（隔离实例实测，报告数值）；断开 SSE 时退回 2s 轮询；帧内容与轮询结果冲突时以轮询为准（测试）。
- **锁点：** L3。

### C13 · 审批摘要投影（B2）

- **依赖：** C08。
- **实施方案：** main 在 approval 投影增加 `summary{action,target,scope}`；从工具参数推导；target 只取 basename / 域名；≤ 120 字；推导失败为 `null`。renderer 处理卡优先用 summary，`null` 时回退 C08 推导。
- **允许文件：** `main/approvals.ts`、`main/main-session-ux-wiring.ts`、`src/appservice/contracts.ts`（类型）、`desktop/client-readout-parsers.ts`（先拆，见 L3）、`desktop/session-action-dock.tsx`、对应 spec。
- **验收判据：** 不含绝对路径、命令全文、凭据（测试注入含 token 的参数，断言不外露）；三行说明在 summary 存在时全部显示。
- **锁点：** L2（若新增 action）、L3。

### C14 · 会话重命名（B3）

- **依赖：** 无。
- **实施方案：** 新路由 `POST /.sage/session/title`；写持久标题事件；顶栏标题可点击编辑（Enter 保存、Esc 取消、1–60 字）；与侧栏 matter rename（`desktop-sidebar-shell.tsx` op rename）保持同一标题来源，避免两处不一致。
- **允许文件：** `main/main-session-ux-wiring.ts`、`src/appservice/route-skeleton.ts`、`route-authority-matrix.json`、`main/action-authority-table.ts`、`desktop/session-title-edit.tsx`（新）、对应 spec。
- **验收判据：** 重命名后侧栏、顶栏、通知标题一致；空标题拒绝；授权表登记。
- **锁点：** L2、L3。

### C15 · 后续建议（B4）

- **依赖：** C07。
- **实施方案：**
  1. main：`POST /.sage/session/suggestions`；当前 preset 主路由；提示词要求 2–3 条、≤ 24 字、业务语气、不含工程词；每回合最多一次，内存缓存；10s 超时。
  2. `promptSuggestions`（`appservice/contracts.ts:1690`）：`null` 视为开启；设置页文案按规格 §5.7。
  3. renderer：`suggestions` 节点；点击填入输入框，不自动发送；失败静默。
- **允许文件：** `main/main-session-ux-wiring.ts`、`route-skeleton.ts`、L2 两表、`appservice/contracts.ts`（默认值语义注释）、`desktop/session-suggestions.tsx`（新）、`desktop/settings-*.tsx`（文案）、对应 spec。
- **验收判据：** 关闭偏好后不发请求（网络断言）；incomplete 回合不请求；建议文本通过禁词检查；用量写入既有用量统计。
- **锁点：** L2、L3。

### C16 · 侧栏"等你处理"与通知直达（B5）

- **依赖：** C08、C12。
- **实施方案：**
  1. main：`GET /.sage/attention` 跨 matter 汇总 pending 审批、澄清、失败；随 `/.sage/state` 轮询或提示帧刷新。
  2. 侧栏：顶部入口 `等你处理 n`；任务行徽标（待确认 / 待回答 / 没有完成）；排序规格 §5.6。
  3. 系统通知：点击回调携带 `matterRef` + `requestId`，切换任务并显示处理卡。
- **允许文件：** `main/main-session-ux-wiring.ts`、`main/notification-*.ts`、`route-skeleton.ts`、L2 两表、`desktop/desktop-sidebar-shell.tsx`（先拆）、`desktop/sidebar-attention.tsx`（新）、若需 bridge 则 `protocol.ts` + `bridge-endpoints.ts`、对应 spec。
- **验收判据：** 两个任务各有一条审批时入口显示 2；处理一条后 ≤ 1 个轮询周期内变 1；通知点击直达（隔离实例手测并截图）。
- **锁点：** L1（可能）、L2、L3。

### C17 · 首轮选专家（B6）

- **依赖：** C03。
- **实施方案：** send 请求体新增可选 `agentPreset`；仅首次 `ensureSession` 生效；之后忽略并在响应中返回实际 preset。输入框 `专家` 入口首轮可选，之后显示为只读并提示"专家在任务开始时确定"。去掉前端拼接 `[@expert:agt-xxx]` 文本前缀的路径（保留后端兼容）。
- **允许文件：** `main/session-prompt-*.ts`（只增字段透传）、`appservice/contracts.ts`、L2 两表、`desktop/composer-expert-picker.tsx`、`desktop/session-transport.ts`、对应 spec。
- **验收判据：** 请求体仍 ≤ 4096 字节；第二轮带不同 preset 不生效（测试）；C11 保持。
- **锁点：** L2、L3。

### C18 · 运行中插话（B7）

- **依赖：** C07。
- **实施方案：** 运行中输入框发送区显示主按钮"加入队列"、副按钮"插话"；插话发送 `mode:'steer'`；队列区显示 position `steering`。后端不改。
- **允许文件：** `desktop/desktop-composer.tsx`（净行数不增）、`desktop/composer-state.ts`、`desktop/session-transport.ts`、对应 spec。
- **验收判据：** steer 请求被后端 accepted 后，下一步模型输入包含该消息（隔离实例验证）；暂停时插话按钮不出现。
- **锁点：** L3。

---

## 附：票据与规格映射

| 规格条目 | 票据 |
| --- | --- |
| §4 装配层 | C05、C06 |
| §5.1 轮次状态条 | C07 |
| §5.2 答案与回复操作 | C04、C07 |
| §5.3 成果卡 | C09 |
| §5.4.1 输入框 | C03、C17、C18 |
| §5.4.2 处理卡 | C02、C08、C13 |
| §5.5 右栏 | C10 |
| §5.6 等你处理 | C16 |
| §5.7 后续建议 | C15 |
| §5.8 空态与长会话 | C04、C11 |
| §6 用语表 | C01、C02、C04 |
| §7 后端扩展 | C12–C18 |
