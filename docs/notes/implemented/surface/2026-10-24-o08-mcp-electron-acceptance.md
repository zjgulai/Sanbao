---
title: O08 MCP 11 行 Electron 验收与视觉证据包（pending-user-review）
doc_type: analysis
module: sage-shell
topic: o08-mcp-electron-acceptance
status: review
created: 2026-10-24
updated: 2026-10-24
owner: self
source: ai
---

# O08 MCP 11 行 Electron 验收（P0-2）

**一句话结论**：11/11 行的 EA 四项读数全部取得。真实重启一次，未保存草稿未持久化。VA 七项读数已采，结论保持 `pending-user-review`。发现 4 条需要 owner 判断的差异。

本文不是签字文件。按 [ADR-0379](../../../adr/ADR-0379.md) D3，`visualAcceptance` 由 owner 逐行签字，本文不写 `verified`。

这 11 行的 `applicationService` 已是 N/A（[ADR-0380](../../../adr/ADR-0380.md)），`hostIntegration` 也是 N/A（ADR-0379 D2）。本次只补 `electronAcceptance` 与 `visualAcceptance`。

## 1. 装置与读数来源

- dev 根：`/Users/pray/Library/Application Support/Sage Dev`。**不是打包版**。
- 窗口：请求内容区 `1270×919`，实际 `1270×919`。dpr=2。截图为 2540×1838（post-restart 截图是 2560×1616，因为重启后窗口回到 1280×808）。
- 采集脚本：[capture-mcp-visual.mjs](../../../../apps/sage-shell/scripts/capture-mcp-visual.mjs)。
- 启动与采集：

  ```bash
  node apps/sage-shell/scripts/dev-debug.mjs --no-build
  node apps/sage-shell/scripts/capture-mcp-visual.mjs --port 9222 --inspect-port 9229
  ```

- 本次运行：`capturedAt = 2026-10-24T14:16:49.119Z`，11/11 断言通过，11/11 行可关，`restart.performed=true`，退出码 0。
- 证据 JSON（tracked）：[2026-10-24-o08-mcp-acceptance-result.json](evidence/2026-10-24-o08-mcp-acceptance-result.json)。采集脚本默认写到 assets 截图目录；本文件是入库副本。
- 截图目录：[2026-10-24-o08-mcp](../../../../assets/sage-reference/screenshots/2026-10-24-o08-mcp)。
  - `sage-o08-extensions-connectors-1270x919@2x.png`（MCP 面板）
  - `sage-o08-mcp-form-empty-1270x919@2x.png`（开态空表单）
  - `sage-o08-mcp-transport-popup-os.png`（原生 select 选项层，窗口区域 OS 截图）
  - `sage-o08-mcp-stdio-1270x919@2x.png`
  - `sage-o08-mcp-http-header-row-1270x919@2x.png`
  - `sage-o08-mcp-sse-name-preview-1270x919@2x.png`
  - `sage-o08-mcp-discard-1270x919@2x.png`
  - `sage-o08-mcp-json-1270x919@2x.png`
  - `sage-o08-mcp-form-320.png`
  - `sage-o08-mcp-before-restart.png`
  - `sage-o08-mcp-form-after-restart-1280x808@2x.png`

## 2. 入口差异（先读）

矩阵 `source.trigger` 写的是 Qoder 路径：设置 → 扩展管理 → 连接器 → 添加。

Sage 当前的产品事实不同：

1. 设置 → 扩展管理 是登记桩。该 pane 的原文是「已安装与市场管理位于侧栏「扩展」页；此处只登记设置入口，不重复管理面。」。读数：`hasExtensionKindTabs=false`、`hasAddMcp=false`。
2. 实际可达入口是侧栏「扩展」→ 连接器 → 添加 MCP。
3. 本次 EA 的输入走实际入口。行的定义仍然是 entry 状态本身，因此入口差异不改变行的可关性。

## 3. 逐行 EA 四项

所有拒绝读数都来自真实坐标点击。`code=null` 是产品事实：当前只给一句拒答文案，没有机器可读 code（[mcp-form.tsx](../../../../apps/sage-shell/src/product/app/desktop/extensions/mcp-form.tsx) 第 65-67 行）。T10 是 ticket 名，不是 code。

| 行 | 输入（实测） | 结果（实测） | 拒绝/失效 | 重启 |
| --- | --- | --- | --- | --- |
| `QDR.O08.mcp.form.empty` | 侧栏扩展 → 连接器 → 添加 MCP，全部真实坐标点击 | 表单 tab 选中；名称空、占位 `例如 github-search`；传输值空；按钮 `表单/JSON/关闭/取消/添加 MCP`；名称预览不存在；`addMcpDisabled=false` | 添加 MCP → `添加 MCP尚未接通；本次修改不会保存或导入。`，code=null | 通过 |
| `QDR.O08.mcp.transport.open` | 真实坐标点击 `select[aria-label="传输类型"]` | activeElement=`传输类型`；OS 截图显示白色选项层；options 顺序 `传输类型(禁用)/STDIO/HTTP/SSE`；关闭菜单后 renderer 恢复响应 | 添加 MCP → 同上，code=null | 通过 |
| `QDR.O08.mcp.form.stdio` | `typeahead:s`（真实键盘事件）→ `stdio` | 组合框获焦；命令占位 `例如 npx 或 python`；工作目录占位 `/absolute/path`；提示 `只接受绝对路径。`；参数/环境变量各 0 行；`添加参数`、`添加变量` 存在；无 Header | 添加 MCP → 同上，code=null | 通过 |
| `QDR.O08.mcp.stdio.argument-row` | 真实点击 `添加参数` | `参数 1` 占位 `输入一个参数`；`移除参数 1` 存在；焦点留在 `添加参数`；移除后 0 行 | 添加 MCP（参数行存在时）→ 同上，code=null | 通过 |
| `QDR.O08.mcp.stdio.environment-row` | 真实点击 `添加变量` | `环境变量 1 名称/值`，占位 `变量名/变量值`；`移除环境变量 1` 存在；焦点留在 `添加变量`；行在 y=695 可见，`scrollTop 0→0`（1270×919 下无需内部滚动）；移除后 0 行 | 添加 MCP（环境行存在时）→ 同上，code=null | 通过 |
| `QDR.O08.mcp.form.http` | `typeahead:h`（真实键盘事件）→ `http` | 服务地址占位 `https://example.com/mcp`；提示 `支持 HTTP/HTTPS；不要在 URL 中放入 token 或密码。`；Header 0 行；`添加 Header` 存在 | 添加 MCP → 同上，code=null | 通过 |
| `QDR.O08.mcp.http.header-row` | 真实点击 `添加 Header` | `Header 1 名称/值`，占位 `Header 名称/Header 值`；`移除 Header 1` 存在；焦点留在 `添加 Header`；移除后 0 行 | 添加 MCP（Header 行存在时）→ 同上，code=null | 通过 |
| `QDR.O08.mcp.form.sse` | HTTP 已选，`typeahead:s`（真实键盘事件）→ `sse` | 服务地址占位与 HTTP 相同；无 Header 区；名称为空；跨传输记录 `urlRetained=true`，不断言保留算法 | 添加 MCP → 同上，code=null | 通过 |
| `QDR.O08.mcp.name.preview` | 真实键盘输入 `sanbao-fixture` | 名称获焦；预览文案 `Agent 将看到 serverName：sanbao_fixture` | 添加 MCP → 同上，code=null | 通过 |
| `QDR.O08.mcp.discard.open` | 含 `sanbao-fixture` 的 SSE 草稿，真实点击 `取消` | alertdialog `放弃未保存的修改？`；文案「关闭后，本次表单或 JSON 修改不会保留。」；按钮 `继续编辑/放弃修改`；`继续编辑` 初始获焦；`放弃修改` 带 `mcp-discard-confirm`；无 `关闭` 按钮；继续编辑保留名称；放弃后表单关闭；重开名称空、传输空 | 同一草稿先点添加 MCP → 同上，code=null；确认框内没有提交 CTA | 通过 |
| `QDR.O08.mcp.json.default` | 真实点击 `JSON` tab | textarea 含 `mcpServers` / `example` / `"type": "streamable-http"` / `"url": "https://example.com/mcp"`；`预览导入` 存在；JSON 下没有 `添加 MCP`；点回表单后名称空、传输空、无确认弹窗 | 预览导入 → `预览导入尚未接通；本次修改不会保存或导入。`，code=null | 通过 |

### 3.1 定义范围逐行核对

11 行的 `source.trigger` / `source.exit` 都只描述当前表单内的状态或转换。没有一行需要子页。逐行理由写进证据 JSON 的 `rows[].definitionScope`：

- `triggerDescribesEntry=true`：trigger 是进入表单、切 tab、选传输、点添加行、输入名称或点取消。
- `exitDescribesEntry=true`：exit 是切回表单、选下一个传输、移除行、继续编辑或放弃修改。
- `needsSubpage=false`：全部状态都在 `section[aria-label="扩展管理"]` 内的 `.mcp-form` 组件里。`form.empty` 的入口差异见第 2 节。

## 4. 拒绝/失效读数汇总

- 10 行用 `添加 MCP`。文案统一为 `添加 MCP尚未接通；本次修改不会保存或导入。`。
- `json.default` 用 `预览导入`。文案为 `预览导入尚未接通；本次修改不会保存或导入。`。
- 所有 `code` 都是 `null`。产品没有给 code。本文不发明 code。
- 点击拒答后没有写盘、没有请求、没有安装或授权。表单状态保持。

## 5. 重启读数

1. 重启前：表单打开，名称 `p0-2-restart-draft`，传输为空，`localStorage.length=0`、`sessionStorage.length=0`。截图 `sage-o08-mcp-before-restart.png`。
2. 退出方式：主进程 `app.quit()`。退出前关闭 inspector socket，否则 Electron 会停在「Waiting for the debugger to disconnect」。
3. 进程归属：electron pid `16026`，dev-debug pid `16017`，`userData=/Users/pray/Library/Application Support/Sage Dev/electron/user-data`。只重启这个 Sage Dev 实例。
4. 重新启动：`node apps/sage-shell/scripts/dev-debug.mjs --no-build --no-materialize`，pid `55045`。
5. 重启后：新 electron pid `55054`，窗口 1280×840，内容 1280×808。表单打开，名称空、传输空、预览不存在，`localStorage.length=0`、`sessionStorage.length=0`。
6. 结论：未保存草稿只存在 renderer 内存；真实重启后不持久化。截图 `sage-o08-mcp-form-after-restart-1280x808@2x.png`。

## 6. VA 七项读数

| 项 | 读数 | 状态 |
| --- | --- | --- |
| 布局 | 面板与表单均在视口内。`documentElement/body scrollWidth = 1270`。表单 rect `x=325, width=840`。表单控件全部在表单内。工具栏 `添加 MCP` 78×26，1 行。页脚 `取消` 36×29，1 行；页脚 `添加 MCP` 29×29，**2 行**（详见第 7 节） | 已查（1270×919 默认态） |
| 主题 | `data-sage-theme-requested=system`，`effective=light`。body 背景 `rgb(249,249,249)`。表单白底 `rgb(255,255,255)`，正文 `rgb(20,20,20)`。正文对比度 18.4:1。dark 未切换，未查 | 部分：只覆盖 system→light |
| density | `data-sage-density=comfortable`。输入高 32px。表单正文 `rowGap=10px`，padding top/bottom 0 | 部分：空表单没有单行行距读数 |
| 焦点 | 真实 Tab 走查 6 个表单内停点：`JSON → 关闭 → 名称 → 传输类型 → 取消 → 添加 MCP`，随后离开表单到 `收起侧栏`。每个停点 `outline: 2px solid rgb(59,129,233)`，offset 2px。打开表单后初始焦点在触发按钮 `添加 MCP`，不在名称 | 已查（默认态） |
| 键盘 | 传输选择用真实键盘 typeahead：`s→stdio`、`h→http`、HTTP 下 `s→sse`。放弃路径：`取消` 获焦后 Enter 打开确认框；焦点在 `继续编辑`；Tab 到 `放弃修改`；Enter 关闭表单。Escape 不关闭表单（表单没有 Escape 处理器），这是读数 | 已查（默认态与开态） |
| 320px | `innerWidth/htmlScrollWidth/bodyScrollWidth = 320`。表单 `x=45, width=230, right=275`。没有控件越界。页脚两个按钮尺寸与 1270 相同，`添加 MCP` 仍为 2 行 | 已查（开态表单，截图已滚动到表单） |
| 可访问性 | 表单 `role=region aria-label=添加自定义 MCP`；tablist `配置方式`；tab 有 `aria-selected`；alertdialog `放弃未保存的修改？`；7 个表单控件全部有可读名；拒答 notice `role=status`。正文对比度 18.4:1；hint 对比度未取样（空表单没有 `.mcp-hint`） | 部分：hint 对比度与 320px 控件逐个读屏未做 |

## 7. 需要 owner 判断的差异

1. **页脚 `添加 MCP` 几何**：该按钮带 `.send-button` 类（[styles.ts](../../../../apps/sage-shell/src/product/app/desktop/styles.ts) 第 95 行，29×29 图标尺寸）。文本在按钮内为 2 行。1270 与 320 读数一致。工具栏的同名按钮是 78×26、1 行。可能是图标按钮类误用于文字按钮。
2. **放弃确认的背景**：`.mcp-discard` 是 `inset:0` 覆盖层，背景 72% surface + blur(18px)（styles.ts 第 432 行）。确认框后面的 SSE 名称示例不可读。Qoder 基线保留背景名称示例。
3. **打开表单后的初始焦点**：`activeTab=表单`，但焦点留在 `添加 MCP` 触发按钮。Qoder 观察记录「表单标签选中并获焦」。
4. **原生 select 选项层**：选项层是 macOS OS 菜单，DOM 没有 `aria-expanded`，`Page.captureScreenshot` 拍不到。证据是窗口区域 OS 截图加 options 枚举。Qoder 观察记录白色选项层与 STDIO 灰高亮；截图可见相同形状。

## 8. 边界

1. 本文只覆盖 dev 实例，不覆盖打包版。
2. 没有注入 controller，没有 fixture。所有点击走 CDP 真实坐标。传输选择的值变化来自真实键盘事件；唯一程序化动作是给 select 聚焦（`select.focus()`）以便键盘 typeahead，不直接赋值 `.value`。
3. 原生 select 的打开态只能由 OS 截图证明；DOM 无展开状态。关闭菜单后用一个真实输入探测 renderer 响应，但「菜单何时关闭」没有 DOM 读数。
4. 只做了一次真实重启。profile 目录持久存在，草稿不持久；两者不是同一事实。
5. 拒绝没有机器可读 code。
6. 环境变量行在 1270×919 下已完整可见，`scrollTop` 保持 0；trigger 的「向下滚动」步骤用 `scrollIntoView` 尝试过，但没有实际滚动量。
7. 跨传输字段保留只记录值，不断言算法；秘密值显隐未观察。
8. VA 是面板级与开态读数，不是每个子状态各自一套。VA 结论不属于签字。
9. 设置 → 扩展管理 是登记桩。矩阵 trigger 与 Sage 实际入口的差异已记录，不冒充原路径。
10. 证据 JSON 的 `kind` 是 `sage.o08-mcp-electron-acceptance.v1`。门禁的 `EVIDENCE_VERDICT_SCHEMAS` 没有注册这个 kind，所以门禁只校验 tracked 与非 forbidden，不校验 `passed` 字段。`passed` 由脚本的 11 条断言产出，不由门禁背书。

## 9. 命令与真实输出

```text
$ pnpm run gate
ok 47/47 项通过（mode=quick；objects: expected=767, discovered=767, checked=767, skipped=0, failed=0）
exit 0

$ node apps/sage-shell/scripts/capture-mcp-visual.mjs --port 9222 --inspect-port 9229
capture-mcp-visual: 11/11 assertions passed
capture-mcp-visual: rows closable 11/11
capture-mcp-visual: restart performed=true
capture-mcp-visual: wrote .../o08-mcp-acceptance-result.json
exit 0
```

gate 在开工前跑过一次，全绿后才开始取证。

## 10. 签字状态

- 矩阵 11 行的 `visualAcceptance` 保持 `pending`。
- 本文状态是 `review`，结论是 `pending-user-review`。
- 按 [ADR-0379](../../../adr/ADR-0379.md) D3，视觉由 owner 逐行签字。本文不是签字文件，不包含 `verified`。
- EA 的矩阵提议写在 `.scratch/matrix-deltas/p0-2-o08.json`，由整合 worker 串行合并。本文不改矩阵。
