---
title: Wave D6 · Atelier 3.0 Layer 3 主从工作台重塑、IM 远程审批溯源、自动化减噪与 83b 首日空态体系
doc_type: note
module: sage-shell
topic: wave-d6-workbenches-automation-and-empty83b
status: implemented
created: 2026-12-27
updated: 2026-12-27
owner: self
source: human+ai
---

# Wave D6 · Atelier 3.0 Layer 3 主从工作台重塑、IM 远程审批溯源、自动化减噪与 83b 首日空态体系

对应决策：[ADR-0726](../../../adr/ADR-0726.md)。前置基线：Wave D5（[ADR-0725](../../../adr/ADR-0725.md)）、Wave D4（[ADR-0724](../../../adr/ADR-0724.md)）。设计规范：[DESIGN-3.0-ATELIER.md](../../../design/DESIGN-3.0-ATELIER.md)。

## Problem

Wave D5 完成底座层叠、DSH 原生五闭环与发现流减噪后，仍存在四组工作台与空状态收口缺口：

1. **D5 遗留单测债**：`extensions-m5-failures-and-cards.spec.tsx:239` 仍断言已移入 `InfoPopover (i)` 的旧内联文案。
2. **任务与决策工作台噪点**：进行中 / 全部任务 / 编排视图仍含彩色边框胶囊堆叠；收件台缺乏清晰的 `340px` M3 List-Detail 双栏与 IM 远程审批溯源微标；通知中心缺少统一 `Sliding Pill` 与 `6px` 朱泥陶红未读微点。
3. **成果审查与时光机工程味残留**：`55b` 表格审查暴露 `sha256` / `SHA-256` 裸词，`55` 接力卡存在 `译 · 译境` / `律 · 律衡` 叠字，`16c` 缺乏左右分栏与去工程化快照说明。
4. **自动化长文案噪点与首日白板**：`57` 列表存在大段内联提示，`58` 规则配置未收敛为 `2×3` `S3` 规格网格，`15 / 48 / 54 / 57` 零数据态缺乏统一博物馆级空状态原语（`83b`）。

## Decision

1. **清零 D5 单测债**：更新 `extensions-m5-failures-and-cards.spec.tsx` 点击 `InfoPopover` 触发器校验官方源与重启生效说明。
2. **统一空状态与独立样式层**：新增 `ui/atelier-empty-state.tsx`（`20px` `1.5px` 线性图标、无 AI 味短句、单一行动钮、保留 `.state-panel[data-tone="empty"]` 兼容钩子）；新增 `ui/styles-wave-d6.ts` 并在 `styles.ts` 末尾挂载（零 `hex/rgb/hsl/gradient/oklch/var-fallback/opacity<1`，零触碰 `workspace/styles-workspace.ts`）；扩展 `SegmentedControl` 可选 `id / ariaControls / ariaLabel`；在 `url-state.ts` + `harness-m61-surfaces.tsx` + `harness-sse-scenarios.ts` 挂载 `83b-first-day-empty` 四宫格矩阵（不改 `stitch-v2-screen-states.ts`）。
3. **Layer 3 主从工作台重塑**：
   - `15 / 15b / A22 / 21`：`PageHeader` `InfoPopover (i)` + `Sliding Pill` + `S2` `12px` 细线任务容器（`48px`、`<= 2` 行、`6px` `StatusDot`、`24px` 实名专家矿物印章零叠字、`tabular-nums`）；`A22` 保留 5 枚 `aria-pressed` 筛选；`21` 升级为横向泳道阶段卡（`28px` 印章连线 + `credits`）。
   - `48 / 48b / 61`：`48` 升级为 `340px` 左侧队列 + 右侧 `S2` 详情与无边框 `S3` 影响凹槽、Tonal `[驳回]` 与深暖墨 `[批准并执行]`，通过 `page-secondary-views.tsx` 透传 `approvalReceipts` 渲染 **`通过飞书远程批准 · 10:42`**（`via === 'remote-im'`）；`48b` 维持 `400px` 直角无阴影 `z-40` 抽屉并补 `36×22px` `role="switch"` 渠道开关；`61` 升级 `全部 / 未读 / 审批与自动化` `Sliding Pill` 与 `6px` 朱泥陶红未读微点。
   - `54 / 55 / 55b` & `16 / 16b / 16c`：`54` 增设 `全部 / 表格 .xlsx / 合规报告 / 洞察文档` `Sliding Pill` 与来源专家印章；`55` 重塑为 `760px` `S2` 精装纸面并清零 `译 · 译境` / `律 · 律衡` 叠字；`55b` 升级居中 `S4` `16px` `z-50` 金融审查台，文本与 HTML 彻底清除 `sha256` 改为无框 `S3` **`文件校验指纹`**；`16` 改为 `3` 枚 `tabular-nums` 核心指标；`16b` 升级 `Sliding Pill`；`16c` 重塑 `.ws-16c-split` 左右分栏，展示 53 席实名专家与 **`每次修改自动留存快照`** 并剥离 `sha256:` 前缀。
4. **自动化减噪（`56 / 57 / 58`）**：`56` 维持 `520px` `S4` `16px` `z-50` 模态严守 C7（物理无费用上限输入框、默认每月、阈值留空）；`57` 将 Mac 开机与三路分流长说明收进 `InfoPopover (i)` 并移除内联 `[data-automation-routing-note]`；`58` 重塑为 `2×3` 无框 `S3` 规格网格与 `credits` 运行历史时间线。
5. **验收缺陷即时根治**：依据无头 `Ego Lite.app` 与真机 `agent-desktop 1.4.1` 首轮反馈，在 `ui/styles-wave-d6.ts` 根治 `48` 选中行深色底反差（改用 `var(--sage-raised)` + 左侧品牌指示线与高对比 `[驳回]` 钮）、`61` 列表行高覆盖、`55b` 红线通过态 `4.48:1` 对比度、`57/58/54` 外框套内框与 `56` 占位符 `3.91:1` 对比度。

## Alternatives considered

- 修改 `workspace/styles-workspace.ts`（否决：会触发既有注释、4px 栅格与圆角集合刚性校验；新增 `ui/styles-wave-d6.ts` 在 `styles.ts` 末尾统一覆写零副作用）。
- 修改 `stitch-v2-screen-states.ts` 增加 `83b`（否决：保持既有屏数矩阵不变，按 `s83-honest-errors` 先例挂载独立剧本 ID `83b-first-day-empty`）。

## Consequences

| 指标 | Wave D6 实测 | 门槛 |
| --- | --- | --- |
| `apps/sage-shell/lib/main/desktop-bundle.js` | **`3,419,451 B`**（bundle `3,407,073 B`） | `<= 3,650,000 B` |
| `compileMinifiedDesktopCss()` | **`440,947 B`** | 零渐变 / 零告警 |
| `src/main/index.ts` / `styles-session.ts` / `desktop-composer.tsx` | **`1431`** / **`223`** / **`561`** 行 | 0 行新增 |
| `page.tsx` / `session-view.tsx` / `styles-overhaul.ts` | **`742`** / **`769`** / **`474`** 行 | `<= 750` / `<= 790` / `<= 799` |
| `83b` 首日空态四宫格留白率 | **`95.1%`** | `>= 55%` |
| `48/48b`、`61`、`55b`、`16c`、`57`、`58`、`56`、`83b` | 全部 **`PASS`** | 全绿 |
| `Wave D2–D5`、`53/53` 印章、`10/10` 主题、`unnamedARIA` | 全 **`PASS`**（`unnamedARIA=0`） | 全绿 |
| 冻结文件相对 `main` diff / 静态路由守恒 | **`0 B`** / **`106/106`** | `0 B` / `106/106` |

## Verification

- **无头 `Ego Lite.app` 验收**：`/private/tmp/sage-design-3-d6/verify-atelier3-craft-report.json`（exit `0`，`ALL ATELIER 3.0 CRAFT ASSERTIONS PASSED.`）。
- **真机 Electron 高清三图（`agent-desktop 1.4.1` 纯无头 CLI，零 `Google Chrome.app`，零 `--headed`）**：
  - `/private/tmp/sage-design-3-d6/d6-01-inbox-list-detail.png`
  - `/private/tmp/sage-design-3-d6/d6-02-excel-diff-and-undo.png`
  - `/private/tmp/sage-design-3-d6/d6-03-automation-and-empty-83b.png`
- **Tier 1 极速 5 件套**：严格串行执行（不跑 17 分钟 `gate:strict`），涵盖 `verify-pin 44/44`、`typecheck`、17 份变更域 `vitest`、静态快门禁（`craft-27`、`bundle-footprint`、`sage-route-authority`、`adr-agent-records`、`docs-links`、热点行数与冻结 diff）及无头 `verify-atelier3-craft.mjs`。
