---
title: T-09 全量基准渲染（133 屏）与 13 页实机对比扩展
doc_type: architecture
module: architecture
topic: stitch-t09-full-baseline-13-page-comparison
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
---

# T-09 全量基准渲染（133 屏）与 13 页实机对比扩展

- 依据：[ADR-0653](../../../adr/ADR-0653.md)（Stitch SageOS 2.7 为唯一视觉权威）、T-09 票据；[P-02](../../../pitfalls-playbook.md)（仪器假绿）
- 上游：[T-09 五屏试点](2026-12-16-stitch-t09-five-screen-pilot.md)、[T-09 视觉对比门禁与视口台账](2026-12-16-stitch-t09-visual-parity-gate-and-viewport-manifest.md)
- 下游：[T-10 逐屏 contract.status 验收口径](2026-12-16-stitch-t10-contract-status-acceptance.md)
- 证据目录：[全量基准渲染读数](evidence/2026-12-16-stitch-t09-baseline-render/baseline-render-summary.json)、[十三页实机对比读数](evidence/2026-12-16-stitch-t09-app-pages-13/app-pages-13-summary.json)
- 脚本：[stitch-suites.mjs](../../../../scripts/visual-fidelity/stitch-suites.mjs)、[stitch-baseline-render.mjs](../../../../scripts/visual-fidelity/stitch-baseline-render.mjs)、[stitch-pilot.mjs](../../../../scripts/visual-fidelity/stitch-pilot.mjs)、[stitch-pilot-probe.mjs](../../../../scripts/visual-fidelity/stitch-pilot-probe.mjs)

## Problem

T-09 五屏试点只覆盖 5 屏 / 3 视口，还有两件事没做：

1. **133 屏全量基准渲染从未跑过**：133 份 `baseline/2.7/<screenId>.html` 只有资产与索引，
   没有一份「全量按各自视口渲出 PNG、尺寸全部等于 manifest」的机器读数。
2. **实机对比覆盖太窄**：13 个实机导航页里只有 3 个有对比读数，其余 10 页在门禁里是盲区；
   探针 `ANCHORS` 只有 3 页，缺 10 页的锚点。

复核（2026-12-16）还发现原实现三个口径问题，一并收紧：

- 导航页配对（同名页）不等于画板具体状态级验收：`page` 与 `approximate` 读数不能支撑 `verified`。
- 旧门禁只校验 summary 四字段，不校验 PNG 实际解码、路径、`grid`/`threshold`、`createdAt` 与源摘要。
- 旧渲染/对比缓存只按尺寸复用，缺少与源 HTML 和全量渲染 summary 的 sha256 绑定。

## Decision

### 1) 全量基准渲染脚本与读数

- 新增 `scripts/visual-fidelity/stitch-baseline-render.mjs`：按
  [viewport manifest](../../../specs/stitch-27-viewport-manifest.json) 的 133 屏逐屏用无头 Chrome
  （`--headless=new --disable-gpu --hide-scrollbars --window-size=W,H --virtual-time-budget=8000`）
  渲染 `assets/stitch-design-system/baseline/2.7/<screenId>.html` → PNG。
- 并发 worker pool；每屏记录 `sourceSha256`（源 HTML 原字节 sha256，等于索引 `rawSha256`）与
  PNG 的 `{width,height,pngBytes,sha256}`；缓存只在「上次 summary 的 sourceSha 与现源一致、
  现存 PNG sha 与 summary 一致、尺寸等于 viewport」时复用；旧记录无 `sourceSha` 或失败时重渲。
  Chrome 偶发 `code_sign_clone` 启动竞态（`exit=null`）时顺序重试最多 3 次，仍失败写 `error`
  并退出 1。schema `sage.stitch-t09-baseline-render.v1`。
- **实跑结果**：`counts = {expected:133, rendered:133, reused:130, failed:0}`，`createdAt 2026-12-16T07:14:39.311Z`。
  - 7 个视口桶分布与 manifest 一致：1280×884×108、1440×1024×8、1280×1024×7、
    800×1120×4、800×1024×3、1024×1024×2、1024×1120×1。
  - 133 个 PNG 的 sha256 互不相同；总体积 18,715,193 B（均值约 140.7 KB/屏）。
  - PNG 落在 `tmp/stitch-baseline-27/`（gitignored），只提交 summary JSON。
  - 首轮 3 并发有 3 屏 Chrome 启动瞬态失败（`chrome exit=null`，`code_sign_clone` 临时框架路径
    `no such file`：`node_1366577412977359955`、`node_15460628564811041309`、`node_9300534118453260936`）；
    `--workers 1` 复跑复用 130 屏、重渲 3 屏后达到 133/133、0 fail；脚本已补自动重试。
  - **sha256 不是永久固定锚**：无头 Chrome 渲染可因时序字节略异；门禁绑定的是「同一批
    render summary 的 sha256 与源 HTML rawSha256」，不钉跨批次固定哈希。

### 2) 十三页实机对比扩展（`--suite app13`）

- `stitch-pilot-probe.mjs` 补齐 13 页锚点（与 `apps/sage-shell/test/support/all-pages-sweep-probe.mjs` 同文案）：
  新任务/搜索/专家/知识中心/扩展/收件/成果/自动化/工作流/进行中/工作区/全部任务/账号与设置。
- `stitch-suites.mjs` 抽出两套无 IO suite 配置（`pilot` 5 屏 / `app13` 13 屏），并冻结
  `COMPARE_GRID=12`、`COMPARE_THRESHOLD=0.9`；两套 suite 的 `appPageMatch` 均为 `page` 或
  `approximate`（只证明导航页级采集链路，不构成状态级验收）。
- `stitch-pilot.mjs` 增加 `--suite app13`（默认 `pilot` 行为保留）：
  - 13 个导航页 × 1280×884，顺序与 surface contract `sweepPages` 一致（账号与设置放最后）；
  - 基准 PNG 优先校验并复用 canonical `tmp/stitch-baseline-27` + 全量 render summary
    （sourceSha、PNG sha、尺寸、字节数全部匹配才复用），否则现渲；
  - 阳性对照取同尺寸另一页基准：新任务 ↔ 工作流互相对照，其余 11 页以新任务基准作对照；
  - compare 显式传 `--grid 12 --threshold 0.9`，JSON 路径归一化为仓内相对路径；
  - probe-results 必须恰好覆盖目标集合且 viewport/dpr=1；
  - summary schema `sage.stitch-t09-app-pages.v1`，每屏记录 baseline（含 `sourceSha256`）、
    candidate、control 的 file/width/height/bytes/sha256 及 compare 指标；
    落 `docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-app-pages-13/app-pages-13-summary.json`
    （证据目录约 4.2 MB：13 基准 + 13 实机 PNG + 13 compare JSON + summary + probe-results）。

### 3) 十三页实机读数（compare v2，grid 12 / threshold 0.9）

| 实机页 | screenId | verdict | alignmentRatio | control | scored | flat | exit |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 新任务 | `node_7122358522196340610` | passed | 1.000 | 0.914 | 70 | 74 | 0 |
| 搜索 | `node_14737326481006823184` | passed | 0.982 | 0.954 | 56 | 88 | 0 |
| 工作流 | `node_8551278938256812716` | passed | 0.951 | 0.914 | 61 | 83 | 0 |
| 专家 | `node_16841272954448933559` | **failed** | 0.889 | 0.864 | 72 | 72 | 1 |
| 知识中心 | `node_11378458243446537301` | passed | 0.932 | 0.845 | 44 | 100 | 0 |
| 扩展 | `node_10803004661731719531` | passed | 0.961 | 0.956 | 51 | 93 | 0 |
| 收件 | `node_10240129445266952018` | passed | 1.000 | 0.915 | 34 | 110 | 0 |
| 成果 | `node_9455389801435077729` | passed | 1.000 | 0.959 | 28 | 116 | 0 |
| 自动化 | `node_15732003075981349621` | passed | 1.000 | 0.921 | 44 | 100 | 0 |
| 进行中 | `node_8555411049583612665` | passed | 1.000 | 0.980 | 31 | 113 | 0 |
| 工作区 | `node_18230488464774649683` | passed | 1.000 | 0.906 | 30 | 114 | 0 |
| 全部任务 | `node_7307877746428915611` | **invalid** | 0.967 | 0.977 | 30 | 114 | 2 |
| 账号与设置 | `node_13479630322728804461` | **failed** | 0.896 | 0.879 | 67 | 77 | 1 |

- 合计：**10 passed / 2 failed / 1 invalid**（全部 `appPageMatch: page`，只是导航页级采集读数）。
- `专家`（0.889 < 0.9，control 0.864 < 0.889 对照有效）与 `账号与设置`（0.896 < 0.9，
  control 0.879 < 0.896）为 failed。`全部任务` 为 invalid（control 0.977 ≥ 0.967，阳性对照无区分力）。
- 6 屏 ratio = 1.000 且非平坦区域少（scored 28–70），对照 margin 偏薄
  （如 `进行中` control 0.980 vs 1.000、`扩展` 0.956 vs 0.961）：按 compare v2 既有口径计 passed；
  后续若收紧仪器判据或更换对照，须重跑门禁并同步证据。

### 4) 门禁纳入新证据与反例

`scripts/gates/stitch-visual-parity.mjs` 新增/收紧校验：

1. **固定分母**：13 页 suite 屏序必须等于 [出货壳层契约](../../../specs/2026-12-12-stitch-27-surface-contract.json)
   的 `sweepPages`；试点 5 屏与十三页 summary 必须覆盖 suite 全量（删页/多页/改页映射判红）。
2. **真实图片与摘要**：baseline / candidate / control PNG 必须真实存在，`decodePngStrict`
   解码后尺寸、字节数、sha256 必须等于 summary；compare 的 `path` 必须等于 summary 图片引用；
   baseline sha 必须等于全量渲染 summary；control sha 必须等于全量渲染中该对照屏的 sha；
   baseline `sourceSha256` 必须等于索引 `rawSha256`。
3. **compare 契约**：schema、`grid===12`、`threshold===0.9`、verdict、ratio、区域总数/已计/匹配/
   平坦数、`perRegion` 分布、control 计数与 summary 全部一致；verdict 由冻结阈值与阳性对照规则重算。
4. **时间**：summary `createdAt` 必须合法 ISO 且不晚于当前时间；最新 page/failed 读数可使较早
   exact 验收失效。
5. **T-10 验收**：仅 `appPageMatch === 'exact'` 的读数构成验收证据；`verified` 须有最近 exact
   passed 读数；`waived` 须 `owner`、`reason` 非空且 `decisionRef` 指向已有决定记录；
   `contract.verdict` 必须等于最近 exact 读数 verdict（无有效读数时为 `null`）。

反向自测扩到 **26 项**（25 项内存正反例 + 1 项真实仓 smoke；T-10 反例与验收规则见 [T-10 Note](2026-12-16-stitch-t10-contract-status-acceptance.md)）。

### 5) 统一门禁回归修复（本次跑 `node scripts/gate.mjs --scope sage --mode quick` 暴露）

1. **craft-27 `#c6f432` 跨行误报**：`SHARP_ELECTRIC_AS_INK` 原值段 `[^;{}]*` 可跨行跨逗号，
   把 sharp-electric 浅色对象里的 `border: '#d5d1ea'` 与后面的 `accent: '#c6f432'` 连成一条声明。
   改为 `(?<![\w-])` 属性边界 + 值段 `[^;{}:]*`（不跨属性冒号，仍命中 `var(--ink, #c6f432)`、
   `color-mix(..., #c6f432)` 与多行值；`background-color` 不误报）。
   `gate-wave0-selftest.test.mjs` 34/34（含多属性对象不误报与函数内逗号/多行值仍判红用例）。
2. **node-interpreter `compare.test.mjs:202`**：CLI `--json` 截断回归测试直接拿 `process.execPath`
   起子进程（pnpm 下是宿主 Electron）；改为 `scripts/lib/real-node.mjs` 的 `nodeCommand()`
   （`command` 与 `env` 成对取）。`stitch-pilot.mjs` 起 compare 子进程同步改用 `nodeCommand()`。
   `compare.test.mjs` 14/14。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 把 133 张基准 PNG 提交进仓库 | 否决。约 18.7 MB 派生资产，可由 HTML + 脚本重建；仓库只留 summary 读数。 |
| 把基准 sha256 钉成跨批次永久门禁锚 | 否决。无头 Chrome 渲染字节可因时序略有差异；门禁绑定同一批 render summary 与源 HTML rawSha256，不钉永久哈希。 |
| 首轮 3 并发 3 屏失败就当门禁红不重试 | 否决。失败是 Chrome 启动瞬态（code_sign_clone 竞态），不是基线缺陷；降并发复跑后 133/133 通过，并在脚本中加顺序重试。 |
| 把 `page` / `approximate` 读数算作状态验收 | 否决。导航同名页/fresh root 空态不证明画板具体状态；只有 `exact` 配对可作为 verified 依据。 |
| 只校验 summary 四字段、不读图片 | 否决。两份 JSON 可互相自洽伪造；必须解码 PNG 并核对 sha256、字节数、尺寸、compare 路径及源/渲染摘要。 |
| 13 页每页重新 Chrome 渲染基准 | 否决。校验 canonical 缓存可直接复用，13 页套件约 1 分 22 秒完成。 |
| 只扩试点 5 屏不扩 13 页 | 否决。10 个实机导航页仍是盲区，且 3 页 anchor 缺失使探针无法覆盖。 |
| 对 failed/invalid 换对照强行拿通过 | 否决。换对照属仪器判据调整；先如实记录，留待后续统一处理。 |
| 在渲染脚本里改 contract.status | 否决。渲染只产出读数；验收口径与门禁合同归 `stitch-visual-parity`（见 T-10 Note）。 |

## Consequences

- `gate:stitch-visual-parity` 通过，note：
  `viewport manifest 覆盖 133 屏（与基线索引一致）；contract.status 状态桶守恒；全量基准渲染 133 屏；试点证据 5 屏与 compare 输出一致；十三页证据 13 屏与 compare 输出一致；状态级验收读数覆盖 0 屏（verified 0 / waived 0）`。
- 反向自测 **26/26** 通过；`stitch-baseline-integrity` 状态桶守恒成立（`pending 133 + verified 0 = 133`）。
- 统一门禁 quick 复核：`sage-shell-quality`（build + test + test:electron）通过（225 s）；其余 78 项
  实跑 **77 通过 / 1 失败**，唯一失败为既存 `sage-gate-scope-selftest`
  （`Sage 门禁射程与 CI workflow 自测失败（退出码 1）`；底层 `scripts/gate-scope.test.mjs`
  报 `untracked 射程被折叠成目录：worktrees/release-0.2.11/、worktrees/w1-1-store-scope/`，P-95；
  未删除/移动 worktrees）。
- 复跑命令（canonical 缓存命中时很快）：
  1. `node scripts/visual-fidelity/stitch-baseline-render.mjs --out tmp/stitch-baseline-27 --summary docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-baseline-render/baseline-render-summary.json --workers 3`
  2. `node scripts/visual-fidelity/stitch-pilot.mjs --suite app13`
  3. `node scripts/visual-fidelity/stitch-pilot.mjs`（5 屏试点默认 suite）
- 133 屏均只有 page / approximate 级读数（无状态级 exact 配对），因此全部保持 `pending` +
  `contract.verdict: null`（T-10 验收口径）；十三页对比只完成导航页级采集覆盖。
