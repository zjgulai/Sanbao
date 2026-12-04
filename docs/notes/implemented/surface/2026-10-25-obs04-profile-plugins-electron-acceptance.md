---
title: OBS04 账号菜单/快捷外观 + P06 个人资料 + P04 已安装插件 9 行 Electron 验收（pending-user-review）
doc_type: analysis
module: sage-shell
topic: obs04-profile-plugins-electron-acceptance
status: review
created: 2026-10-25
updated: 2026-10-25
owner: self
source: ai
---

# OBS04 + P06 + P04 9 行 Electron 验收与视觉证据包

**一句话结论**：9 行的 EA 四项读数全部取得，`34/34` 断言通过，`9/9` 行 satisfiable。真实重启一次，设备偏好与扩展读数全部恢复。VA 七项读数已按三个面采集，结论保持 `pending-user-review`。发现 2 条需要 owner 判断的差异。

本文不是签字文件。按 [ADR-0379](../../../adr/ADR-0379.md) D3，`visualAcceptance` 由 owner 逐行签字，本文不写 `verified`。EA 的矩阵提议写在 `.scratch/matrix-deltas/w4-ea-obs04-profile-plugins.json`，由整合 worker 串行合并；本文不改矩阵。

## 1. 装置与读数来源

- dev 实例：`node apps/sage-shell/scripts/dev-debug.mjs`。本次读数 `SAGE_TRIAL_MODE=1`。
- 窗口：请求内容区 `1270×919`，实际 `1270×919`，`devicePixelRatio=1`（工作区 2560×1472）。
- 采集脚本：[capture-obs04-profile-plugins-visual.mjs](../../../../apps/sage-shell/scripts/capture-obs04-profile-plugins-visual.mjs)。
- 运行命令：

  ```bash
  node apps/sage-shell/scripts/capture-obs04-profile-plugins-visual.mjs --precheck
  node apps/sage-shell/scripts/capture-obs04-profile-plugins-visual.mjs --port 9222 --inspect-port 9229
  ```

- 本次运行：`capturedAt = 2026-10-24T19:28:42.359Z`（本地 2026-10-25 03:28），`34/34` 断言通过，`9/9` 行 satisfiable，`restart.performed=true`，退出码 0。
- 证据 JSON（tracked）：[2026-10-25-obs04-profile-plugins-acceptance-result.json](evidence/2026-10-25-obs04-profile-plugins-acceptance-result.json)。
- 截图目录：[2026-10-25-obs04-profile-plugins](../../../../assets/sage-reference/screenshots/2026-10-25-obs04-profile-plugins)。
  - `sage-obs04-user-menu-open.png`（账号菜单开态）
  - `sage-obs04-appearance-menu-open.png`（快捷外观子菜单，4 个 select）
  - `sage-p06-settings-profile-default.png`（个人资料默认页）
  - `sage-p06-settings-profile-320.png`（个人资料 320px）
  - `sage-p04-installed-plugins-empty.png`（扩展管理空态）
  - `sage-p04-installed-plugins-320.png`（扩展管理 320px）
  - `sage-obs04-user-menu-after-restart.png`、`sage-p04-installed-plugins-after-restart.png`（重启后复核）

## 2. 逐行 EA 四项

所有输入都是真实坐标点击（`Input.dispatchMouseEvent`）或真实键盘事件（`Input.dispatchKeyEvent`）。select 改值只用 typeahead 键序，不赋 `.value`。

| 行 | 输入（实测） | 结果（实测） | 拒绝/失效 | 重启 |
| --- | --- | --- | --- | --- |
| `QDR.OBS04.user.menu.open` | 真实点击 `button[aria-label="账号与设置"]` | `[role="menu"][aria-label="账号菜单"]` 打开；状态行 `身份：已登录 · 运行时：已连接`；menuitem `退出登录`、`外观`、`账号与设置页`（可见文本 `账号与设置`） | Escape 关闭菜单，焦点回到 opener（`账号与设置`） | 重启后重开菜单，状态行不变 |
| `QDR.OBS04.appearance.menu.open` | 账号菜单 → 真实点击 `外观` | `[role="menu"][aria-label="快捷外观"]` 打开；4 个 select：`明暗模式['light','dark','system']`=system、`语言['zh','en']`=zh、`字体风格['sans','serif']`=sans、`内容宽度['standard','wide']`=standard | 阻断 POST+GET 路由后尝试保存 → `偏好不可读（device-preferences-unavailable）`，4 个 select 卸载；解除阻断后经设置页重挂载恢复，值未变 | 重启后子菜单与值恢复 |
| `QDR.OBS04.appearance.color-mode.open` | 聚焦 `明暗模式`，真实键序 `d` | select=dark；GET 回读 `requested.theme=dark`；`data-sage-theme-requested/effective=dark`；再按 `s` 恢复 system，effective 回 light | 本行无拒答路径；值只在 POST 回执 + 权威 GET 回读后落地（savedAt 逐步前进） | 重启后 requested=system |
| `QDR.OBS04.appearance.language.open` | 聚焦 `语言`，真实键序 `e` | select=en；GET 回读 `requested.language=en`；`z` 恢复 zh | 同上（savedAt 前进，回读确认） | 重启后 requested=zh |
| `QDR.OBS04.appearance.font-style.open` | 聚焦 `字体风格`，真实键序 `s` 循环 | select=serif；GET 回读 `requested.fontStyle=serif`；`s` 恢复 sans | 同上 | 重启后 requested=sans |
| `QDR.OBS04.appearance.content-width.open` | 聚焦 `内容宽度`，真实键序 `w` | select=wide；GET 回读 `requested.contentWidth=wide`；`s` 恢复 standard | 同上；本行还承担了阻断保存的失效读数（见第 3 节） | 重启后 requested=standard |
| `QDR.P06.settings.profile.entry` | 账号菜单 → 真实点击 `账号与设置页` | `nav[aria-label="设置导航"]` 出现；`button[aria-label="设置项 个人资料"]` 存在；24 个导航项 + `返回应用` + `搜索设置` | 入口是 renderer-local 导航；点击本身不发请求、不显示虚构状态 | 重启后入口可再次到达 |
| `QDR.P06.settings.profile.default` | 真实点击 `设置项 个人资料` | `section[aria-label="个人资料"]`；h2 `个人资料`；身份卡 `已登录` / `Sage 身份会话（本机）` / `退出登录` 按钮；订阅卡 `当前计划` + `未接线` | 账户卡与订阅卡以 `未接线` 诚实状态呈现（`用量与活跃统计未接线：没有真实计量服务，不显示估算数字。`） | 重启后身份卡与 `未接线` 状态不变 |
| `QDR.P04.installed.plugins.empty` | `返回应用` → 真实点击侧栏 `扩展` | `section[aria-label="扩展管理"]`；h1 `扩展管理`；`插件` tab `aria-selected=true` 计数 `0`（技能/连接器/智能体为 `—`）；空态 `暂无已安装扩展` + `从市场安装或本地上传的扩展会显示在这里。`；GET `/.sage/extensions`=`read`、plugins items=0 | `添加插件` → 菜单项（`插件添加 通过 Qoder 创建`）→ `创建/上传尚未接通：扩展安装治理链未建立；不会创建或安装。`；空态不变、无写盘 | 重启后空态与计数 `0` 不变 |

## 3. 拒绝/失效读数汇总

- `user.menu.open` 的失效读数是键盘失效：Escape 关闭菜单且焦点返回 opener。
- `appearance.menu.open` 的失效读数是诱导传输失效：`Network.setBlockedURLs` 同时阻断 `*device-preferences*`（GET）与 `*/.sage/preferences*`（POST），在 `内容宽度` 上发起一次 typeahead 保存。POST 与 GET 都 reject，控制器落在 unavailable（code=null），子菜单退到 `偏好不可读（device-preferences-unavailable）`，select 全部卸载，无任何值落盘。恢复走真实 UI：解除阻断后打开设置 `外观与显示`（同一 controller 在挂载时 refresh），select 回来且值未变。仪器注意：只阻断 GET 的模式会让 POST 成功并把值存进设备；本次双阻断才构成「不落盘」的失效读数。
- 四个 select 行没有产品拒答路径。失效读数记录为「值只在 POST 回执 + 权威 GET 回读后落地」：每次改值 `savedAt` 前进一次，select 值在 saving 期间保持旧值。
- `profile.entry` 是 renderer-local 导航，无请求。
- `profile.default` 的诚实拒绝是 `未接线` 状态芯片：账户卡与订阅卡都不显示估算数据。
- `installed.plugins.empty` 是本批唯一的产品原生拒答：`创建/上传尚未接通：扩展安装治理链未建立；不会创建或安装。`。点击后无写盘、无安装，空态保持。

## 4. 重启读数

1. 进程归属：electron pid `83881`，dev-debug pid `83874`，`userData=.../Sage Dev/electron/user-data`。只重启这个实例。
2. 重启前：设备偏好 `{theme:system, language:zh, density:comfortable, fontStyle:sans, contentWidth:standard, terminalTheme:follow, fileIcons:product, iconAppearance:system}`；extensions `read` items=0。
3. 退出方式：主进程 `app.quit()`；退出前关闭 inspector socket。等待 dev-debug 进程真实退出。
4. 重新启动：经 `scripts/lib/real-node.mjs` 的 `nodeCommand()` spawn `dev-debug.mjs --no-build --no-materialize`（[real-node.mjs](../../../../scripts/lib/real-node.mjs)；满足 `gate:node-interpreter`）。dev-debug 默认把 `SAGE_TRIAL_MODE=1` 重新写回环境，试用模式保持。
5. 重启后：`GET /.sage/bootstrap`=`signed-in`/`ready`；`GET /.sage/device-preferences` 八项全部恢复原值；`GET /.sage/extensions`=`read` items=0；账号菜单状态行 `身份：已登录 · 运行时：已连接`；个人资料身份卡 `已登录`/`退出登录`、订阅 `未接线`；扩展管理空态与计数 `0` 不变。
6. 截图 `sage-obs04-user-menu-after-restart.png`、`sage-p04-installed-plugins-after-restart.png`（重启后窗口回到 1280×840）。

## 5. VA 七项读数

VA 按三个面采集（面板级与开态读数，不是每个子状态各一套）：账号菜单+快捷外观（覆盖 OBS04 六行）、设置个人资料（覆盖 P06 两行）、扩展管理（覆盖 P04 一行）。

| 项 | 账号菜单 + 快捷外观 | 设置个人资料 | 扩展管理 |
| --- | --- | --- | --- |
| 布局 | 菜单为 popover；`html/body scrollWidth=1270`；4 个 select 可读（值 system/zh/sans/standard） | pane `x=486,y=34,w=684,h=531`；`scrollWidth=1270` | pane 含 tab 行/工具行/空态；`scrollWidth=1270` |
| 主题 | `requested=system`、`effective=light` | 同左；body `rgb(249, 249, 249)` | 同左 |
| density | `data-sage-density=comfortable` | 同左 | 同左 |
| 焦点 | 从 `明暗模式` 起真实 Tab 走查：`语言→字体风格→内容宽度→账号与设置页` 留在菜单内，随后离开到侧栏；每停点 `2px solid` 焦点环 | pane 内唯一可聚焦控件是 `退出登录`；从它起 Tab 即离开 pane 到 `收起侧栏`。脚本 `.focus()` 起点不触发 `:focus-visible`（读到 `3px none`）；补充真实 Shift+Tab 探针读到标准环 `2px solid rgb(59, 129, 233)` 且 `:focus-visible` 命中 | 从 `插件` tab 起 Tab 走查 8 个停点：`技能→连接器→智能体→刷新已安装项→搜索已安装项→添加插件→插件添加 通过 Qoder 创建→插件添加 上传 Plugin`，全部 `2px solid`（拒答后添加菜单保持展开，Tab 进入菜单项） |
| 键盘 | Escape 关闭并回焦 opener；四个 select 全部用真实 typeahead 改值并恢复 | 设置导航点击到达；pane 内仅 1 个键盘停点 | 添加菜单与菜单项全部真实点击；Tab 可达全部 tab 与工具 |
| 320px | 未断言（popover 不是页面面，见第 6 节差异 4） | `innerWidth/htmlScrollWidth/bodyScrollWidth=320`；pane `x=45,w=210,right=255`；0 个控件越界；截图 `sage-p06-settings-profile-320.png` | `innerWidth/htmlScrollWidth/bodyScrollWidth=320`；pane `x=45,w=230,right=275`；0 个控件越界；截图 `sage-p04-installed-plugins-320.png` |
| 可访问性 | AX 树 146 节点；menu/menuitem/role 结构完整；3 个 menuitem 全部有可读名 | AX 树 254 节点；`section[aria-label]` 三卡（身份/账户计量/订阅）+ `role=status` 空态语义 | AX 树 146 节点；tablist/tab `aria-selected`；空态 `role=status`；`添加插件` 带 `aria-haspopup` |

## 6. 需要 owner 判断的差异

1. **运行 bundle 与源码的 aria-label 漂移**：运行中的 renderer 把账户卡标为 `aria-label="账户计量"`，而当前源码（[settings-view.tsx](../../../../apps/sage-shell/src/product/app/desktop/settings/settings-view.tsx)）写的是 `aria-label="账户"`。dev 实例以 `--no-build` 启动，bundle 落后于源码。采集脚本按 note 文本/class 读数，不钉 aria-label，所以读数在改名两侧都成立。owner 判断是否需要重建 renderer 后重采。
2. **添加菜单拒答后保持展开**：点击菜单项后 `addMenuOpen` 不复位，菜单继续展开，Tab 走查随后进入菜单项。这是读数不是断言失败；Qoder 基线行为未比对。
3. **`退出登录` 的脚本聚焦读数**：`.focus()` 不触发 `:focus-visible`，armed 停点读到 `3px none`。真实键盘（Shift+Tab）探针读到标准 `2px solid rgb(59, 129, 233)`。差异是仪器语义（脚本聚焦 vs 键盘意图），不是产品缺陷；后续采集脚本是否统一补一次真实键盘停点读数，由 owner 定。
4. **账号菜单 320px 读数未断言**：popover 相对侧栏 opener 定位，不是页面面；本批只对两个页面面断言 320 无横向溢出。若 owner 需要 popover 的 320 读数，需要另立窗口级测量。

## 7. 边界

1. 只覆盖 dev 实例，不覆盖打包版。
2. 没有注入 controller，没有 fixture。全部点击与键盘走 CDP；select 改值只用 typeahead，不赋 `.value`。
3. 偏好值在本批中被真实修改并全部恢复；收尾断言 `appearance-restored-to-original` 确认八项回到原值。`savedAt` 因保存前进，这是真实写盘痕迹。
4. 阻断保存的失效读数是传输失效（code=null），不是路由原生具名拒绝；CDP `Fetch` 在 `dsh-app://` 上不可拦截，这是实测仪器边界（与 [P06 设置入口证据包](2026-10-25-p06-settings-entry-visual-evidence.md) 的结论一致）。
5. dark 主题在 color-mode 往返中短暂生效（`effective=dark`），未采 dark 视觉截图；恢复 system 后 `effective=light`。
6. VA 是三个面的面板级读数，不是 9 个子状态各一套；VA 结论不属于签字。
7. 证据 JSON 的 `kind` 是 `sage.obs04-profile-plugins-acceptance.v1`。矩阵门禁的 `EVIDENCE_VERDICT_SCHEMAS` 没有注册这个 kind，门禁只校验 tracked 与非 forbidden，不校验 `passed`。`passed` 由脚本的 34 条断言产出，不由门禁背书。
8. 补充探针（第 5 节焦点项的 Shift+Tab 读数）记录在本文，不在证据 JSON 内。
9. 只做了一次真实重启。偏好持久化（savedAt 落盘）与扩展存储读取在重启前后各读一次，两者是分开的事实。

## 8. 命令与真实输出

```text
$ node apps/sage-shell/scripts/capture-obs04-profile-plugins-visual.mjs --precheck
capture-obs04-profile-plugins: precheck auth=signed-in status="身份：已登录 · 运行时：已连接" prefs={"theme":"system",...,"contentWidth":"standard"}
exit 0

$ node apps/sage-shell/scripts/capture-obs04-profile-plugins-visual.mjs --port 9222 --inspect-port 9229
capture-obs04-profile-plugins: 34/34 assertions passed
capture-obs04-profile-plugins: rows=9/9; restart=true
capture-obs04-profile-plugins: wrote docs/notes/implemented/surface/evidence/2026-10-25-obs04-profile-plugins-acceptance-result.json
exit 0
```

## 9. 签字状态

- 9 行 `electronAcceptance` 的 `verified` 提议写在 `.scratch/matrix-deltas/w4-ea-obs04-profile-plugins.json`，证据 ref 指向本文第 1 节的 tracked 证据 JSON（`live-readings`，`countsAsVerification=true`）。
- 9 行 `visualAcceptance` 保持 `pending`。按 [ADR-0379](../../../adr/ADR-0379.md) D3，视觉由 owner 逐行签字。
- 本文状态 `review`，结论 `pending-user-review`。本文不包含 `verified` 的视觉结论。
