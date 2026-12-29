# Wave D9.6 · 侧栏栅格宪法、四段式流式排版、多产物舞台标签页与 macOS 原生外壳

- 关联 ADR：[ADR-0733](../../../adr/ADR-0733.md)
- 日期：2026-12-29
- 基线：`7811e75e995564c305842e3dff3cf8d6aa894ec9`（Wave D9.5 / `ADR-0732`）

## Problem

1. Wave D9.5 收口后仍留有 3 项非阻塞尾项：
   - `D95-R3-01`：排队追问卡片与 `待继续输入` 列表可能露出未闭合 `<sage_context_bar>` / `<sage_*` 标签碎片。
   - `D95-R3-02`：超长草稿或 `>1,500` 字折叠粘贴芯片写入 `POST /.sage/settings` 易超 `4,096 B` 触发 HTTP `413`，且切页后易丢失。
   - `D95-R2-02`：`70b` 在冷根读不到 DeepSeek 目录时，`applyFallback()` 未用 `reconcileDeepseekModelIds` 同步勾选状态，需额外点击才能一键保存。
2. 桌面壳层需要同步收敛四个结构问题：侧栏顶栏/行内槽位/子代理层级不统一（Loop 01）、流式回答思考块/工具 pill/耗时/引用分散且宽表缺少横向保护与双 rAF 合批（Loop 02）、右侧 `artifact-stage` / `side-chat` / 抽屉 / 旧预览缺乏单一互斥协调器且后开产物覆盖先前交付物（Loop 03）、以及 macOS 原生菜单/选区右键菜单/离屏窗口居中钳制/悬停细滚动条与乐观页缓存缺口（Loop 18）。

## Decision

按文件正交的三条并行车道实现，并在集成车道完成单测、文档登记、Tier 1 快速门禁与真实 Electron Retina 四图验证：

1. **侧栏车道（`lane-sidebar`，5 文件 `+375/-222`）**：
   - `desktop-sidebar-shell.tsx`（`605L`）、`styles-sidebar.ts`（`131L`）、`ui/sidebar-nav-groups.tsx`（`78L`）、`ui/sidebar-account-entry.tsx`（`590L`）、新增 `ui/sidebar-subagent-tree.tsx`（`70L`）。
   - `42px` 可拖拽 `.sidebar-top`（左 `76px` 红绿灯留空，保留 `.sg-brand-row` 类名引用；右单一 `32x32` 收起按钮，含 `⌘\` 提示）、`padding: 0 10px` 与 `34px` 主入口对齐、三区 `16px` 节奏、`TREE_GROUP_VISIBLE = 3` 与一级 `16px` 缩进子代理行（`36px` vs 父 `20px`，`6px` 状态点）、单行槽位上限 `<= 3`（休息态与悬停 `...` 经 `display: none <-> inline-flex` 切换，零 `opacity: 0/0.4/0.5`）、`52px` 窄轨居中 `32x32` 图标与 `1px` 分隔线、固定 `56px` 底部账号栏与 `tabular-nums` 单行副行。
   - 兼容记录：保留 `new-task` 的 `title="新任务"`（兼容 `desktop-stitch-800-and-craft.spec.ts`）、保留工作区 `wsMenu` 原菜单项列表并将 `在 ... 新建任务` 留在 `.sidebar-row-slot` 悬停层（兼容 `desktop-sidebar-tree.spec.tsx` 与 `desktop-sidebar-dialogs.spec.tsx`）。
2. **流式与舞台车道（`lane-stream`，14 文件 `+824/-334`）**：
   - 新增 `session/unified-turn-trace.tsx`（`226L`）与 `session/stage/right-pane-coordinator.ts`（`376L`）；更新 `thinking-trace-rail.tsx`（`36L`）、`session-turn-status.tsx`（`38L`）、`session-message-items.tsx`（`379L`）、`session-queued-followup-slot.tsx`（`104L`）、`session-reply-actions.tsx`（`252L`）、`session-main-column.tsx`（`741L`）、`session-view.tsx`（`780L`）、`artifact-stage-pane.tsx`（`621L`）、`use-session-preview-layout.ts`（`90L`）、`stream-frame-coalescer.ts`（`302L`）、`markdown.tsx`（`746L`）、`styles-atelier-stage.ts`（`197L`）。
   - `stripInjectedUserContext` 剥离未闭合 `<sage_*` 尾块与 `【EffectiveContext...` 碎片，导出 `sanitizeQueuedPreviewText`。
   - `UnifiedTurnTrace` 合并四路信号并锁定 `.unified-thinking-scroll` `max-height: 220px`，首字流出自动折叠；正文 `14px/1.72/680px`、`.stream-table-frame` S2 `12px` 横向滚动与粘性表头、`stream-frame-coalescer.ts` 原生默认双 rAF 合批与未闭合围栏/表格稳定化；`.artifact-trigger-card` `56px`；`.reply-actions` `28px` 无边框四主操作尾栏与右对齐 `.reply-tail-elapsed`。
   - `RightPaneCoordinator` 经 `'sage:right-pane-claim'` 保证右侧单一槽位互斥并监听 `'sage:native-context-action'`；`ArtifactStagePane` 累计渲染 `.artifact-stage-tabs`（`role="tablist"`），保留多产物切换。
   - 兼容记录：`session-stream-buffer.ts`（`282L`）保持单帧 rAF 以兼容既有单测；`SessionReplyActions` 保留 `追问` 文本（`aria-label="侧边追问"`）与安静图标按钮以兼容 `wave-d4` / `desktop-session` / `session-copy-voice-gate` / `side-chat-lifecycle`。
3. **macOS 原生外壳与尾项车道（`lane-macos-tail`，16 文件 `+1330/-491`）**：
   - 新增 `main/shell/macos-native-chrome.ts`（`382L`）、`session/local-draft-store.ts`（`310L`）、`composer/composer-slash-dispatch.ts`（`199L`）、`ui/optimistic-page-cache.ts`（`167L`）；更新 `app-menu.ts`（`39L`）、`window-state.ts`（`259L`）、`window.ts`（`168L`）、`session-window-bag.ts`（`408L`）、`composer-paste-and-drop.tsx`（`132L`）、`desktop-composer.tsx`（`421L`）、`settings-models-route-mutations.ts`（`279L`）、`settings-models-pane.tsx`（`443L`）、`add-model-credential-modal.tsx`（`725L`）、`use-desktop-global-shortcuts.ts`（`114L`）、`page.tsx`（`713L`）、`styles-shell.ts`（`445L`）。
   - 零 `localStorage` 字面量实现 `65,536` 字符草稿/折叠芯片三层持久化并守卫 `POST /.sage/settings`（单条 `<= 900 B`、整包 `<= 3,400 B`）；`applyFallback()` 与打开弹窗预加载同步勾选内置 DeepSeek 模型。
   - 7 项中文顶栏菜单（`Sage / 文件 / 编辑 / 视图 / 会话 / 窗口 / 帮助`）、选区中文右键菜单（打包态且非 `SAGE_DEVTOOLS === '1'` 严禁 `检查元素` 并在 `window.ts` 拦截 `devtools-opened`）、`resolveClampedDisplayBounds` 离屏钳制居中、`6px` 语义隐形悬停滚动条与 `<32ms` 乐观页缓存及 `⌘[` / `⌘]` 历史栈。
4. **验证与测试对齐（`lane-qa-gate`）**：
   - 新增 `apps/sage-shell/test/product-app/wave-d96-sidebar-stream-native-chrome.spec.tsx` 覆盖 D9.5 三尾项与 Loop 01/02/03/18 生产模块断言。
   - 对齐 `apps/sage-shell/test/app-menu.spec.ts`（7 菜单中文体系、3 项选区右键菜单）与 `apps/sage-shell/test/product-app/desktop-settings-model-routes.spec.tsx`（`allowFallback: true` 自动回填勾选，点 `全选` 清空后提交按钮仍保持禁用）。

## Alternatives considered

- 在 `src/product/` 使用 `localStorage` 存长草稿：被 `sage-product-boundary` 明确禁止，故采用内存 `Map` + `window.name` + `indexedDB`。
- 将 `macos-native-chrome` 逻辑直接写进 `main/index.ts`：会突破 `main/index.ts == 1430L` `0 B` diff 红线，故下沉至 `main/shell/macos-native-chrome.ts` 并由 `app-menu.ts`/`window.ts`/`window-state.ts` 委托。
- 删除 `SessionReplyActions` 的次级图标或修改 `session-stream-buffer.ts` 为双 rAF：会打破既有锁定单测，故保持向后兼容并将双 rAF 落在 `stream-frame-coalescer.ts` 原生默认路径。

## Consequences

- **热点与冻结面**：`main/index.ts`（`1430L`）、`session-channel.ts`（`1054L`）、`styles-session.ts`（`223L`）与 8 份冻结锚点文件全部 `0 B` diff；`page.tsx` `713L`（`<= 750L`）、`desktop-composer.tsx` `421L`（`<= 561L`）、`session-view.tsx` `780L`（`< 790L`）、`artifact-stage-pane.tsx` `621L`（`< 760L`），`desktop/` 全目录单文件均 `< 800L`。
- **构建包体**：`apps/sage-shell/lib/main/desktop-bundle.js` 实测 `3,554,321 B`（内容 `3,541,672 B`，`<= 3,590,000 B`）。
- **无头 Ego Lite 校验**：`verify-atelier3-craft.mjs --max-bundle 3590000` 退出 `0`（`53s`），默认商务 `sage` `wfCardRadius=14px`、`19/19 bleed=0`、`10/10` 表面 `PASS`、`ALL ATELIER 3.0 CRAFT ASSERTIONS PASSED.`（报告归档于 `TMPDIR/sage-design-3-d96/verify-atelier3-craft-report.json`）。
- **真实 Electron Retina 四图验收**（零 `Google Chrome.app`，`pageErrors=[]`，`TMPDIR/sage-design-3-d96/`）：
  - `d96-01-sidebar-order-business-1440x900.png`（`2880x1800`，`300,479 B`）：`style="sage"`、`bg=rgb(248, 250, 252)`、`sidebarW=256`、`topH=42`、`bottomH=56`、`collapse=[32,32]`、`overflowX=0`。
  - `d96-02-stream-4segment-thinking220-1440x900.png`（`2880x1800`，`369,172 B`）：`hasUnifiedTrace=true`、`thinkingOpen=true`、`thinkingMaxH=220px`、`headingH=28`、`actionsH=28`。
  - `d96-03-stage-multi-tabs-mutex-1440x900.png`（`2880x1800`，`352,030 B`）：`widths=[52,548,840]`、`tabCount=3`（`核算` / `情绪` / `浏览器` 选中）。
  - `d96-04-narrow-800x900-icon-rail.png`（`1600x1800`，`232,381 B`）：`sidebarW=52`、`overflowX=0`、`railBtns=10`。
- **外部基线与未运行项诚实声明**：
  - `test/contracts-pin-integrity.spec.ts` 中本地 `contracts-pin.json`（`9afb0776...`，`0 B` diff）Epoch v1.4 `44/44` 不变量通过，第 2 条对照同级只读仓 `Sage-Native-soul` 时因对方已独立推进至 Epoch 1.5（`388f5cc`，`48/48`，SHA `f897a7b8...`）报预期差异；严守红线未改 `contracts-pin.json`。
  - 未运行 20 分钟 `gate:strict` 与依赖独立 Chrome 的 `wave-m2-shell-geometry-and-appearance.spec.ts`。
