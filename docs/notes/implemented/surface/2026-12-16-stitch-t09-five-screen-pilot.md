---
title: T-09 五屏视觉对比试点：基准渲染 + 实机截图 + compare v2（附两处仪器缺陷修复）
doc_type: architecture
module: sage-shell
topic: stitch-t09-five-screen-pilot
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
---

# T-09 五屏视觉对比试点：基准渲染 + 实机截图 + compare v2（附两处仪器缺陷修复）

- 依据：[ADR-0653](../../../adr/ADR-0653.md)（Stitch SageOS 2.7 为唯一视觉权威）；T-09 票据（渲染基准 + compare + 门禁）；
  [P-02](../../../pitfalls-playbook.md)（仪器假绿）。
- 证据目录：`docs/notes/implemented/surface/evidence/2026-12-16-stitch-t09-pilot/`
  （[pilot-summary.json](evidence/2026-12-16-stitch-t09-pilot/pilot-summary.json)）。
- 脚本：`scripts/visual-fidelity/stitch-pilot.mjs`、`scripts/visual-fidelity/stitch-pilot-probe.mjs`。

## Problem

T-09 需要把 133 屏视觉对比接成可运行判据。`compare.mjs` v2 已有区分力并进了
`gate:visual-fidelity-selftest`，但整条链路从未跑过：**基准 HTML 能不能渲出 PNG、实机能不能截出同尺寸
PNG、阳性对照在真实截图对之间是否成立**——都没有读数。按 T-09 票据，先做 5 屏试点验证链路，再谈扩 133 屏。

## Decision

### 1) 五屏与三视口（状态：`contract.status` 一律不动）

| id | screenId | 基准屏 | 视口 | 实机页 | 配对性质 |
| --- | --- | --- | --- | --- | --- |
| `new-task-1280x884` | `node_7122358522196340610` | App端 · 03 新建任务 | 1280×884 | 新任务 | page |
| `workflow-1280x884` | `node_8551278938256812716` | App端 · A01 工作流 | 1280×884 | 工作流 | page |
| `conversation-canvas-1440x1024` | `node_15036800567861827009` | Sage 2.7 圆角会话画布与输入区 | 1440×1024 | 新任务 | approximate |
| `settings-narrow-800x1024` | `node_1116639642667508246` | App端 · 106 极窄窗口 800 设置与企业管理 | 800×1024 | 账号与设置 | approximate |
| `settings-billing-1280x884` | `node_13479630322728804461` | App端 · A13 账号与设置 › 用量与账单 | 1280×884 | 账号与设置 | page |

- 视口来源 = `docs/specs/stitch-27-baseline-index.json` 的 `viewport`；800 宽取 800×1024（106 设置与管理，
  与实机 `账号与设置` 对应），不取内容专属的 107–110（800×1120 的会话/卡片屏在空 root 不可达）。
- `conversation-canvas-1440x1024` 与 `settings-narrow-800x1024` 的实机页只是最接近的可达页
  （`appPageMatch: approximate`），只用于验证链路，不构成验收结论。
- 2026-12-16 复核更正：`new-task` / `workflow` / `settings-billing` 原标 `exact` 只证明同名导航页配对，
  不证明画板内容状态与实机空态一致；统一改为 `appPageMatch: page`，五屏均不构成状态级验收证据。

### 2) 链路（两段脚本）

1. **基准渲染**：无头 Chrome（`--headless=new --disable-gpu --hide-scrollbars --window-size=W,H
   --virtual-time-budget=8000 --screenshot=... file://...`）按各屏视口渲染
   `assets/stitch-design-system/baseline/2.7/<screenId>.html`，校验 PNG 宽高等于视口。
2. **实机截图**：orchestrator 建临时 root → `materialize.mjs` → Electron 探针启动真实主进程：
   登录门出现时点「先试用，不登录」（`[aria-label="先试用，不登录"]`）→ POST `/.sage/settings`
   onboarding completed → 等 `[aria-label="新任务"]` → 点击目标页 → `CDP Emulation.setDeviceMetricsOverride`
   固定 `width × height, deviceScaleFactor: 1` → `Page.captureScreenshot` 落盘。
   （首次探针停在登录页并报 `shell-not-mounted`，诊断 diag 显示 S001 登录页；见 Consequences。）
3. **compare**：`node scripts/visual-fidelity/compare.mjs <baseline> <candidate> --control <control> --json`；
   control 取**同视口另一屏的基准渲染**（如新任务 control = 工作流；1440 取圆角模态对话框体系）。
   800×1024 例外：基准屏互比无区分力（见下），改用**同尺寸实机另一页**（新任务 800×1024）作阳性对照。

### 3) 试点中发现并修复的两处仪器缺陷（同时补回归断言）

1. **`decodePngStrict` 像素索引 bug**：`scripts/visual-fidelity/compare-core.mjs` 里
   `const src = y * stride + x * channels` 用在了 `rows[y][src]`（`rows[y]` 已是行内 buffer），
   导致 y>0 的每一行读成 `undefined` → `0`（**全黑**）；旧测试只断言宽高，没有像素断言 → 仪器假绿。
   修复为 `const src = x * channels`；`compare.test.mjs` 的真实 PNG 用例补断言：采样色 >5 种、
   `dominantColor.share < 0.98`（旧 bug 下实测 sampled.size=3、share=0.9994，能红）。
2. **CLI `--json` 输出截断**：`compare.mjs` 用 `process.stdout.write(...)` 后立即 `process.exit(...)`，
   管道下 >64KB 的输出被截断（`--grid ≥16` 实测 JSON 在 65536 字节处截断）。
   改为 `writeSync(1, ...)` 同步写 fd；`compare.test.mjs` 新增 `--grid 40 --json` 输出 >64KB 的可解析断言。
   `compare.test.mjs` 由 13 项增至 **14 项**，全部通过。

## 试点读数（compare v2，grid 12 / threshold 0.9；2026-12-16 复核重跑）

> 复核对齐：canonical 基准缓存 + 固定 `--grid 12 --threshold 0.9`；summary 增加 `baseline.sourceSha256` 与 PNG `sha256/bytes`；五屏 `appPageMatch` 为 3 page + 2 approximate。

| id | verdict | alignmentRatio | matched/scored | flat | control ratio | exit |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `new-task-1280x884` | passed | 1.000 | 70/70 | 74 | 0.914 | 0 |
| `workflow-1280x884` | passed | 0.951 | 58/61 | 83 | 0.914 | 0 |
| `conversation-canvas-1440x1024` | passed | 0.972 | 70/72 | 72 | 0.933 | 0 |
| `settings-narrow-800x1024` | passed | 0.933 | 42/45 | 99 | 0.907 | 0 |
| `settings-billing-1280x884` | **failed** | 0.896 | 60/67 | 77 | 0.879 | 1 |

- 800×1024 的对照策略：基准屏之间太像——104 `node_1768052018873767049` 与 106 互比 = **1.0**、
  105 `node_2344273444635562040` = 0.964，grid 16/24/32 下也均 invalid
  （明细：[settings-narrow-control-attempts.json](evidence/2026-12-16-stitch-t09-pilot/settings-narrow-control-attempts.json)）。
  改用同尺寸实机另一页（`新任务` 800×1024）作阳性对照：control 0.907 < ratio 0.933 → **passed**（exit 0）。
- `settings-billing-1280x884` 为 failed（0.896 < 0.9），实机 `账号与设置` 与基准 A13「用量与账单」子页本就不同。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 直接上 133 屏 | 否决。链路未验证、两处仪器缺陷未暴露；先 5 屏试点拿读数。 |
| 用 `SAGE_TRIAL_MODE=1` 跳过登录门 | 否决（作为首选）。实机「先试用，不登录」是真实用户路径；试点证明点击入口即可进入壳层。 |
| 只修 decode bug、不加像素断言 | 否决。旧测试只验宽高正是 bug 漏网的原因（P-02），新断言在旧实现下实测变红。 |
| 用基准屏当 800×1024 的阳性对照 | 否决。104/105 与 106 在 grid 12–32 下 control 0.964–1.0 ≥ candidate 0.655–0.933（无区分力）→ invalid；改用同尺寸实机另一页（新任务 800×1024）作对照，control 0.914 < 0.933 → 有效。 |
| 改 `contract.status` 记通过 | 否决。本试点只拿读数；`contract.status` 全部保持 `pending`。 |

## Consequences

- 5 屏链路可复现：`node scripts/visual-fidelity/stitch-pilot.mjs`（约 1 分钟重跑，基准命中已有 PNG 即复用）；
  证据 1.8 MB 落在 evidence 目录（5 基准 + 5 实机 + 2 额外对照 PNG + 5 compare JSON + summary）。
- 修复了两个会让后续 133 屏验收产生假读数/非法输出的仪器缺陷（解码索引 + stdout 截断），并各有回归断言。
- 800×1024 的基准屏互比（1.0 / 0.964）暴露窄屏下网格 12–32 的区分力局限；改用同尺寸实机另一页做对照后拿到有效读数，策略已录入试点脚本。
- 后续：[T-09 全量基准渲染与 13 页实机对比](2026-12-16-stitch-t09-full-baseline-and-13-page-comparison.md) 把基准渲染扩到 133 屏、对比扩到 13 个实机导航页；[T-10 验收口径](2026-12-16-stitch-t10-contract-status-acceptance.md) 按门禁读数更新 `contract.status`。
