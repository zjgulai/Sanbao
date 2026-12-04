---
title: Sage 会话层（AI Chat UI）业务用户体验改版规格
doc_type: architecture
module: sage-shell
topic: chat-ui-business-ux
status: draft
created: 2026-11-26
updated: 2026-11-26
owner: self
source: human+ai
---

# Sage 会话层（AI Chat UI）业务用户体验改版规格

- 日期：2026-11-26
- 状态：draft（决策已接受，见 [ADR-0546](../adr/ADR-0546.md)；代码未改）
- 方案文档：[会话层业务化改版方案](../plans/2026-11-26-chat-ui-business-ux-plan.md)
- 执行票据：[会话层业务化改版执行票据](../plans/2026-11-26-chat-ui-business-ux-tickets.md)
- 决策记录：[Note](../notes/proposed/surface/2026-11-26-chat-ui-business-ux.md)
- 静态原型：[prototype.html](../design-loop/2026-11-26-chat-ui-business-ux/prototype.html)
- 作用范围：`apps/sage-shell/src/product/app/desktop/` 会话页（主列、输入框、右栏、侧栏"等你处理"），以及 `main/` 少量投影与路由。
- 不在范围：Harness pin、host 协议版本、模型路由策略、其他 18 个页面的视觉。

本规格是改版的规范面。方案文档讲"为什么"和"长什么样"。本规格讲"必须怎样"。票据讲"按什么顺序做"。三者冲突时，以本规格为准；本规格与 ADR-0546 冲突时，以 ADR 为准。

---

## 1. 目标用户与成功标准

### 1.1 主画像

- 跨境电商经营者、运营、店铺负责人。不写代码。
- 目标：交办一件事，看懂进展，处理需要自己拍板的点，拿到成果。
- 不关心：工具名、模型名、token、缓存命中率、会话 ID、回执号。

### 1.2 次画像

- 内部测试与高级运营。需要排查时能看到原始信息。
- 原始信息一律放"技术详情"二级入口。默认折叠。

### 1.3 成功标准（可验收）

| 编号 | 标准 | 验证方式 |
| --- | --- | --- |
| S1 | 会话主列默认视图中，单轮助手回复最多出现 5 类块：轮次状态条、答案正文、成果卡、回执行、后续建议 | 组件测试统计 `data-node-kind` 种类 |
| S2 | 会话层默认可见文本不含工程词（见 §6.3 禁词表） | 扩展 `test/product-app/desktop-copy-voice.spec.ts` |
| S3 | 同一批过程事实在默认视图只呈现一处（轮次状态条） | 组件测试：工具 callId 在默认 DOM 中只出现一次 |
| S4 | 待审批或待澄清时，输入框位置由处理卡占据；用户不能在处理前发送新消息 | 组件测试 + 原型截图对照 |
| S5 | 本轮出现首个成果时，右栏自动打开成果预览，每个会话只自动打开一次 | 组件测试 |
| S6 | 兼容契约 C1–C12（§8）全部保持 | 既有单测全绿 + 新增契约测试 |
| S7 | 门禁不退化：`desktop/*.tsx < 800` 行、`main/index.ts < 1680` 行、idle render rAF ≤ 2、包体 ≤ 5.4MB | `node scripts/gate.mjs --scope sage` |

---

## 2. 设计原则

1. **一条叙事脊柱。** 用户消息 → 轮次状态条 → 答案正文 → 成果卡 → 下一步。其余信息进详情或右栏。
2. **说用户的话。** 所有工具名、状态、失败码、产物类型经过 §6 用语表。原始值只留在 `data-*` 属性与技术详情中。
3. **只在一处说一件事。** 过程事实只在轮次状态条展开区呈现。右栏"进度"是同一节点集的跨轮视图，不是第二份文案。
4. **先处理，再继续。** 需要用户拍板的事替换输入框。写清将要做什么、影响什么、范围多大。处理后留回执。
5. **成果优先。** 成果在主列有卡片；右栏服务于预览，不是唯一入口。
6. **诚实不变量不动。** 读不到就不渲染，未知显示"未知"，结果未知只核对，重试只认 `reply.actions`。
7. **技术信息可达但不默认。** 每个降噪动作都必须保留一条到原始信息的二级路径。

---

## 3. 信息架构

```text
┌ 侧栏 256px ──────┐┌ 顶栏：标题（可重命名）· 主责专家 · 状态 · [右栏开关] ───────────────┐
│ 新任务            ││                                                                     │
│ 等你处理 (n)  ◀── ││ 主列（≤780px）                         │ 右栏 320px（可关闭）         │
│ ─ 任务列表 ─      ││  用户消息                              │ [进度][成果][资料][参与者]    │
│  任务A ●审批      ││  轮次状态条（运行中/已完成·折叠）      │  ─────────────────────────── │
│  任务B            ││  答案正文                              │  已打开成果预览               │
│  …                ││  成果卡 ×n                             │  （进度底部：技术详情 ▸）     │
│                   ││  回执行（审批/澄清）                   │                              │
│                   ││  后续建议 chips                        │                              │
│                   ││ ┌ 输入区 ─────────────────────────────┐│                              │
│                   ││ │ 处理卡（有待处理时替换输入框）       ││                              │
│                   ││ │ 或：输入框 [专家][资料][附件] [发送] ││                              │
│                   ││ └──────────────────────────────────────┘│                              │
└───────────────────┘└─────────────────────────────────────────────────────────────────────┘
```

- 断点沿用 1100 / 860。< 1100 时右栏改为 320px 抽屉；< 860 时侧栏收起。
- 六阶段导轨从顶栏移除，阶段信息并入轮次状态条与右栏"进度"头部。
- "编排"按钮移入右栏"进度"底部技术详情。

---

## 4. 会话装配层（统一节点模型）

### 4.1 位置与职责

- 新文件 `desktop/session-assembly.ts`（纯函数，无 React，无 IO）。
- 输入：现有 `DesktopTurnStream[]` 与平行数组（turnProcess、toolResults、approvals、clarifications、modelQueue、queue、pending、artifacts、acceptance、sideChats、subRuns）。
- 输出：`ConversationNode[]`，按轮次有序。
- 扩展既有 A1 过程装配（`session-process.tsx` 的 `groupProcessResults` / `processToolMeta`），不另起第二套工具分类。

### 4.2 节点类型

```ts
type NodeStatus =
  | { readonly type: 'running' }
  | { readonly type: 'requires-action'; readonly reason: 'approval' | 'clarification' }
  | { readonly type: 'complete' }
  | { readonly type: 'incomplete'; readonly reason: 'stopped' | 'error' | 'unknown' | 'stream-broken' }

type ConversationNode =
  | { kind: 'user'; key: string; requestId: string | null; text: string; attachments: readonly AttachmentRef[]; version: number | null }
  | { kind: 'turn-status'; key: string; turn: number | null; status: NodeStatus; headline: string; stats: TurnStats; steps: readonly StepItem[] }
  | { kind: 'answer'; key: string; turn: number | null; markdown: string; streaming: boolean; reasoning: string | null }
  | { kind: 'artifact'; key: string; turn: number | null; artifactRef: string; title: string; type: ArtifactKind; state: 'ready' | 'absent' | 'unconfirmed' }
  | { kind: 'receipt'; key: string; turn: number | null; subject: 'approval' | 'clarification'; text: string; at: string | null }
  | { kind: 'failure'; key: string; turn: number | null; copy: FailureCopy; actions: readonly ('retry' | 'verify' | 'open-settings')[] }
  | { kind: 'suggestions'; key: string; turn: number; items: readonly string[] }
  | { kind: 'history-gap'; key: string; beforeSeq: number }
```

- `key` 稳定：同一事实在两次轮询间保持同一 key，避免重挂载。
- `status` 借鉴 assistant-ui `MessageStatus` 契约；`running` 只由 `execution === 'executing'` 推出（C1）。
- `incomplete.unknown` 对应 outcome-unknown，只能产生 `verify` 动作（C3）。
- `failure.actions` 中 `retry` 只在 `reply.actions` 含 retry 时出现（C4）。
- 任何字段读不到时为 `null`；渲染层把 `null` 显示为"未知"或不渲染，不显示 0（C10）。

### 4.3 轮次状态条的 headline 与 stats

```ts
interface TurnStats {
  readonly durationMs: number | null
  readonly sourcesRead: number | null    // 检索/读取网页、查看文件 计数
  readonly artifactsMade: number | null  // ready 成果数
  readonly stepCount: number | null
}
interface StepItem {
  readonly callId: string
  readonly verb: string        // 用语表业务动词
  readonly target: string | null // basename 或域名，不含绝对路径
  readonly state: 'running' | 'done' | 'failed'
  readonly detailRef: string   // 指向技术详情的锚
}
```

- 运行中 headline：最近一个 running 步骤的业务动词 + 目标，例如"正在检索网页：亚马逊美国站 退货政策"。没有步骤时为"正在思考"。
- 完成 headline：`已完成 · 用时 {d} · 查阅 {n} 份资料 · 生成 {m} 份成果`。值为 `null` 的段落省略，不写 0。
- 失败与停止：`已停止 · 用时 {d}` / `没有完成 · {失败一句话}`。

### 4.4 卡片注册表

- 新文件 `desktop/session-card-registry.tsx`：`Record<ConversationNode['kind'], (node) => ReactNode>`。
- 未登记的 kind 渲染为空并在开发构建打印一次告警；不得渲染原始 JSON。
- 主列只通过注册表渲染节点，不再在 `session-view.tsx` 中手写块顺序。

---

## 5. 各区规格

### 5.1 轮次状态条（turn-status）

| 状态 | 外观 | 交互 |
| --- | --- | --- |
| 运行中 | 进度点动画（尊重减弱动效）+ headline + 已用时（每秒刷新，本地计时，仅展示） | 点开显示步骤列表，实时追加 |
| 已完成 | 单行灰色 headline，左侧对勾 | 点开显示步骤列表；每步可展开"技术详情"（原始工具名、参数摘要、resultText、diff） |
| 等你处理 | 琥珀色 headline"等你确认：{动作}" | 不可折叠；指向输入区处理卡 |
| 没有完成 | 红色 headline + 一句人话 | 展开显示失败卡动作（重试 / 核对 / 去设置） |

- 思考（reasoning）作为步骤列表首项"思考过程"，默认折叠。
- 子运行（sub-runs）作为步骤中的"团队成员 {名称} · {状态}"，点开跳右栏"参与者"。
- 删除以下重复块：主列过程折叠、ProcessResults 尾部、回合尾栏统计行、内嵌工具行（`StreamToolRow`）。它们的事实全部进入状态条展开区或技术详情。

### 5.2 答案正文（answer）

- 沿用 `MarkdownText`。流式期间渲染流式文本，回合结束后用轮询结果替换（C2）。
- 回复操作条：文字 + 图标，仅在 hover / 聚焦或最后一轮常显。
  - 默认：`复制`、`有用`、`没用`、`更多 ⋯`。
  - 更多：`从这里另开任务`（分叉）、`引用追问`、`标为重要`、`存为知识卡`（原 `/dream`，不显示斜杠命令文本）、`侧聊`（打开侧聊抽屉）。
  - `重试` 只在 `reply.actions` 含 retry 时出现在失败节点上，不出现在操作条。
- `有用/没用` 写入 `/.sage/feedback`；sink 未接线时按钮仍可点，提示"已记录，感谢反馈"仅在 feedback 返回 accepted 时显示，否则不提示成功（诚实）。

### 5.3 成果卡（artifact）

- 主列卡片：类型图标、标题、类型名词（用语表）、状态、两个动作 `预览`（打开右栏）、`打开`（系统应用）。
- `absent` 显示"文件已不在原位置"；`unconfirmed` 显示"正在确认文件"；不显示"成功"。
- 多于 3 个成果时折叠为"本轮生成 {n} 份成果 · 查看全部"，点开跳右栏"成果"。
- **自动打开规则：** 会话内首次出现 `ready` 成果 → 右栏打开并预览该成果。用户手动关闭右栏后，本会话不再自动打开。"本会话已自动打开过"与"用户已手动关闭"两个标记按 matterRef 存在渲染层内存（新 hook `use-artifact-autopen.ts`），不持久化。

### 5.4 输入区

#### 5.4.1 输入框（无待处理时）

- 可见元素只有：输入框、`专家`（仅首轮可选，C11）、`资料`、`附件`、发送按钮。
- 发送按钮四态沿用：发送 / 加入队列 / 停止 / 继续。运行中输入时按钮文案为"加入队列"，副按钮"插话"由 W3 C17 开启（steer）。
- `高级` 弹层（输入框右下 `⋯`）：模型、上下文占用、缓存、省略图片、压缩、技能、插件、斜杠命令说明。
- 人话提示（只在条件成立时出现在输入框上沿，一行）：
  - 上下文占用 ≥ 80%："对话较长，Sage 会自动整理早期内容"。
  - 附件在暂停时发送被拒："暂停中不能带附件发送，请先继续任务"。
  - 超出 16384 字符 / 4096 字节："内容太长，请拆成几段或作为附件上传"。
- 斜杠菜单保留，输入 `/` 时出现；默认不展示提示文本。

#### 5.4.2 处理卡（有待处理时，替换输入框）

- 出现条件：当前会话存在 pending 审批或澄清。
- 多个待处理时显示"第 1 / 3 项"，审批排在澄清前，同类按到达时间。
- 审批卡结构：
  - 标题：`需要你确认：{业务动词}{目标}`（例："需要你确认：修改文件 listing-us.csv"）。
  - 三行说明：`将要做什么`、`会影响什么`、`有效范围`（一次 / 本任务 / 本工作区 / 此连接器，人话）。W2 由现有字段推导；W3 C13 后端补参数摘要后替换。
  - 主按钮 `允许这一次`，次按钮 `不允许`。长期授权放 `更多选项 ▾`，写明到期与撤销位置（C8）。
  - 技术详情：原始工具名、参数、tokens 估算（从标题移入此处）。
  - 失效卡：`这项请求已失效`，只有 `知道了`。
- 澄清卡：问题原文 + 选项按钮 / 文本框；`跳过` 仅在后端允许时出现。
- 处理后：卡片消失，主列在对应轮次插入 `receipt` 节点（例："你允许了修改 listing-us.csv（仅这一次）· 14:02"）。撤回入口在回执行"撤回"（仅在后端仍可撤回时）。
- 输入框被替换期间，草稿保留；处理完毕后恢复光标与草稿。

### 5.5 右栏

- 4 个标签：`进度`、`成果`、`资料`、`参与者`。浏览器伴随页并入"资料"中的网页项预览。
- `进度`：跨轮的轮次状态条列表（同一节点集），头部显示事项阶段（人话版）。底部 `技术详情 ▸` 默认折叠，内含终端、任务（jobs）、档案（history/anchors）、编排。
- `成果`：本会话全部成果，按轮次分组，支持版本与差异。
- `资料`：本会话用到的附件、工作区文件引用、网页来源、知识召回。
- `参与者`：主责专家、团队成员（sub-runs）、协作者。
- 预览区：选中成果或资料时在标签下方展开；可"在新窗口打开"。
- 侧聊：从回复操作"侧聊"打开右侧抽屉（覆盖右栏），不再作为右栏标签。

### 5.6 侧栏"等你处理"（W3）

- 侧栏顶部固定入口 `等你处理 n`（n=0 时隐藏）。
- 任务行徽标：`待确认`（审批，琥珀）、`待回答`（澄清，蓝）、`没有完成`（失败，红）。
- 列表排序：审批 → 澄清 → 失败；同类按时间倒序。
- 点击条目：切到该任务，滚动到对应轮次，输入区显示处理卡。
- 系统通知点击同样直达（深链 `matterRef` + `requestId`）。

### 5.7 后续建议（W3）

- 回合 `complete` 后异步请求建议，2–3 条，每条 ≤ 24 个汉字。
- 受偏好 `promptSuggestions` 控制；`null` 视为开启（默认开启）。设置页文案："回复结束后给出 2–3 条下一步建议。每次会额外使用少量模型额度。"
- 请求失败、超时（10s）、关闭、`incomplete` 回合：不显示，不提示错误。
- 点击建议：填入输入框，不自动发送。

### 5.8 空态与长会话

- 空态：问候 + 3–6 张场景模板卡（按主责专家的技能目录取，读不到就不显示）+ 输入框。删除"当前会话尚无可读消息"。
- 长会话：滚动到顶部自动调用 `/.sage/session/history`（beforeSeq）加载更早一页，插入 `history-gap` 节点占位；游标失效时无游标重读。
- 首屏只挂载最近 12 轮的完整节点；更早轮次只渲染折叠的状态条与答案首段，点开再展开。

---

## 6. 业务用语表

单一事实之家：新文件 `desktop/session-copy.ts`。扩展并取代 `session-process.tsx` 中的 `PROCESS_TOOL_ACTION`（后者改为从 `session-copy.ts` 导入）。

### 6.1 工具动词

| 原始工具名 | 业务动词 | 目标显示 |
| --- | --- | --- |
| `bash`、`shell`、`exec`、`run_command`、`terminal` | 处理数据 | 不显示命令原文 |
| `web_search`、`WebSearch`、`search` | 检索网页 | 查询词（≤ 30 字） |
| `web_fetch`、`WebFetch`、`fetch` | 阅读网页 | 域名 |
| `read`、`glob`、`grep`、`ls`、`list`、`file_read` | 查看资料 | basename |
| `write` | 生成文件 | basename |
| `edit`、`apply_patch` | 修改文件 | basename |
| `ask_user_question`、`ask_user`、`question` | 向你提问 | — |
| 子运行 | 安排团队成员 | 成员名 |
| 未知 | 执行步骤 | 不显示原名（原名进技术详情） |

> 与现状差异：`bash` 由"运行命令"改为"处理数据"，因为业务用户不理解"命令"。技术详情中保留"运行命令 · bash"。

### 6.2 状态与动作

| 原始 | 显示 |
| --- | --- |
| running / done / failed | 进行中 / 完成 / 没成功 |
| allowed-once / rejected | 允许这一次 / 不允许 |
| grant scope matter / workspace / connector | 本任务内 / 本工作区内 / 此连接器 |
| outcome-unknown | 结果还没确认（动作：核对一下） |
| stream-broken | 实时显示中断，内容以保存记录为准 |
| deferred(paused) | 已暂停，消息会在继续后发送 |
| ArtifactKind text / markdown / code / image / html / pdf / csv / office / binary | 文本 / 文档 / 代码 / 图片 / 网页 / PDF / 表格 / Office 文件 / 文件 |

### 6.3 会话层默认视图禁词

`bash`、`apply_patch`、`tool`、`token`、`tokens`、`KV Cache`、`缓存命中`、`sessionId`、`会话 ID`、`回执 `+ID、`遥测`、`Host`、`Matter`、`Session`、`Playbook`、`/dream`、`runSeq`、`callId`、原因码插值 `（${code}）`。

- 例外：技术详情区（`[data-tech-detail]` 子树）不受此表约束。
- 门禁：扩展 `apps/sage-shell/test/product-app/desktop-copy-voice.spec.ts`，对会话层默认渲染快照断言。

### 6.4 失败文案

- 失败卡只用一个来源：`session-copy.ts` 的 `failureCopy(code)` → `{ title, body, action }`。
- 删除每轮底部的 `endError.message` 原文；原文进技术详情。
- 未登记的 code：标题"这一步没有完成"，正文"可以稍后重试，或查看技术详情"，不插值 code。

---

## 7. 后端扩展（W3）

所有扩展只在 main 层新增投影或路由，不动 Harness pin（L4），不改 host 协议版本。

| 编号 | 扩展 | 形态 | 锁点 |
| --- | --- | --- | --- |
| B1 | 会话流推工具/审批提示帧 | `GET /.sage/session/stream` 新增帧 `{event:'tool', callId, name, state}`、`{event:'attention', kind:'approval'|'clarification', requestId}`。帧只作提示，renderer 收到后立即触发一次 `/.sage/state` 重读；真相仍是轮询折叠结果 | L3 |
| B2 | 审批摘要投影 | approval 投影新增 `summary: { action: string; target: string | null; scope: string | null }`，由 main 从工具参数推导；target 只取 basename / 域名；总长 ≤ 120 字 | L2（若新增 action）、L3 |
| B3 | 会话重命名 | `POST /.sage/session/title {matterRef, title}`，title 1–60 字；写持久事件，读取沿用 `session/title` | L2、L3 |
| B4 | 后续建议 | `POST /.sage/session/suggestions {matterRef, turn}` → `{state:'ready', items[]}` 或 `{state:'off'|'failed'}`；使用当前 preset 的主路由；受 `promptSuggestions` 控制；每回合最多一次，结果缓存于内存 | L2、L3 |
| B5 | 等你处理聚合 | `GET /.sage/attention` → `{items:[{matterRef, kind, requestId, title, at}]}`，跨 matter 汇总 pending 审批、澄清、失败；通知点击回调携带 `matterRef` + `requestId` 深链 | L1（若需新 bridge endpoint）、L2、L3 |
| B6 | 首轮 send 带专家 | send 请求体新增可选 `agentPreset`；仅在 `ensureSession` 首次创建时生效，之后忽略并返回原 preset（C11） | L2、L3 |
| B7 | 插话 | renderer 发送 `mode:'steer'`；后端已支持，不改后端 | — |

- `main/index.ts` 当前 1678 行，余量 2 行。所有新路由与 provider 必须放入新的 `main-session-ux-wiring.ts`，`index.ts` 只增加 ≤ 2 行挂载。
- 新路由必须登记 `route-authority-matrix.json` 与 `action-authority-table.ts`（优先扩展既有封闭 action）。

---

## 8. 兼容契约（不得破坏）

| 编号 | 契约 | 本改版中的落点 |
| --- | --- | --- |
| C1 | "执行中"只以 `execution === 'executing'` 判定 | `NodeStatus.running` 唯一来源 |
| C2 | 流式文本只用于展示，回合结束用轮询结果替换 | `answer.streaming` |
| C3 | 结果未知只显示"核对" | `incomplete.unknown` → `verify` |
| C4 | 只有 `reply.actions` 含 retry 才显示"重试" | `failure.actions` |
| C5 | 请求体 ≤ 16384 字符 / ≤ 4096 字节；附件先暂存；暂停带附件被拒 | 输入区人话提示 |
| C6 | 会话身份由 matterRef 决定，前端不生成；侧聊是独立子会话 | 侧聊抽屉 |
| C7 | 暂停显示"待继续"列表；队列项 position 三类 | 输入框上方队列区（沿用） |
| C8 | 审批只有允许一次 / 拒绝；长期授权只走 grant 台账；失效显示"已失效" | 处理卡 |
| C9 | 工具 part 三态；文件只显示 basename | `StepItem` |
| C10 | streamBroken 退回扁平 transcript；字段缺失显示"未知" | 装配层 `null` 语义 |
| C11 | 专家在首次创建时确定，不能中途切换 | 输入框"专家"仅首轮可选；B6 |
| C12 | 编辑生成新版本，不就地修改 | `user.version` |

---

## 9. 视觉规格（沿用 Sage token）

- 只用 `src/product/theme-tokens.ts` 既有 token，不新增色值。
- 轮次状态条：13px，`muted` 文字，`raised` 底，圆角 10，高 32；运行中左侧 `brand` 进度点。
- 处理卡：`canvas` 底，1px `warning` 左边框 3px，圆角 14，阴影沿用；标题 14px 600。
- 成果卡：`raised` 底，圆角 10，左侧 32px 类型图标；标题 14px，元信息 12px `faint`。
- 回执行：12px `faint`，左侧小对勾或叉。
- 后续建议：圆角 999 chip，1px `divider` 边框，13px。
- 动效：140ms；`prefers-reduced-motion` 时取消进度点动画与展开过渡。
- 深色模式：所有新组件必须在深色 token 下验收截图。

---

## 10. 验收与门禁

- 每张票据附：单测（装配层纯函数必须 100% 分支覆盖关键契约 C1–C4、C10）、组件测试、深浅色截图各一张（隔离实例）。
- 门禁：`node scripts/gate.mjs --scope sage`（Node ≥ 22）。没有运行时必须写"未运行"及原因。
- UI 改动必须在隔离实例打开会话页实际操作：运行中、完成带成果、等待审批、失败、空态五个状态。对照静态原型。
- 设计回写 Figma：W2 合入前由用户确认是否回写；未确认前，本规格与原型是会话层唯一新依据，Figma 其余页面权威不变（ADR-0546 D1）。
