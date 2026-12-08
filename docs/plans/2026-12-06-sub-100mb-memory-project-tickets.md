# Sub-100MB 架构专项分期执行票据（MEM100）

- 对应 ADR：[ADR-0629](../adr/ADR-0629.md)（已由 [ADR-0644](../adr/ADR-0644.md) Go/No-Go 终审结项）
- 架构提案：[Sub-100MB 提案记录](../notes/proposed/architecture/2026-12-06-sub-100mb-native-shell-and-lazy-cordis.md)；结项记录：[MEM100-08 终审记录](../notes/implemented/architecture/2026-12-08-sub-100mb-go-nogo-closure.md)
- 起点实测基线：`vmmap -summary` 6 进程总常驻 **414.8 MB** / 总峰值 **639.6 MB**（`ADR-0628` 实测）
- 终局准入门槛：实机 `vmmap -summary` 总常驻 **≤ 100 MB**、总峰值 **≤ 180 MB**、9 项安全与体验契约零降级

---

## Phase 0 · 实证解剖与 Cordis 基座边界评估（轨道 A）

| 票据 | 标题 | 核心产物与验证标准 | 状态与实测结论 |
| --- | --- | --- | --- |
| **MEM100-01** | Cordis Host 200.8 MB 堆快照与保留树解剖 | 采集隔离根实机 Host 四组控制变量 `vmmap` 分段 | **已完成（2026-12-07）**：裸 Node `13.7 MB`、`dsh-base` `+113.0 MB`、`dsh-web-app` `+43.0 MB`、53 专家预设 `+83.5 MB`（合计 `253.2 MB`） |
| **MEM100-02** | 53→1 参数化专家挂载与懒加载上游 RFC | 基于 `MEM100-01` 数据产出减重归因与上游改造边界（遵守 `ADR-0008`） | **已完成评估（2026-12-07）**：53→1 折叠 + 去 `dsh-web-app` 可降 **126.5 MB**（至 `126.7 MB`）；`≤ 35 MB` 需上游重构 `dsh-base` 懒导入 |

## Phase 1 · 原生桌面壳与对照组 Spike（轨道 B）

| 票据 | 标题 | 核心产物与验证标准 | 状态与实测结论 |
| --- | --- | --- | --- |
| **MEM100-03** | 对照组：Electron 外置 `/app.js` 与 `codeCache` 实测 | 对比内联 `<script>` 与外置 `/app.js` 的 `vmmap` 降幅 | **已完成（已证伪，2026-12-07）**：内联 `212.51 MB` vs 外置 `221.88 MB`（净增 `+9.37 MB` 负收益），保留现行内联与 `SAGE_DOCUMENT_CSP` |
| **MEM100-04** | WKWebView 安全边界原型（协议、CSP、CB1 绑定） | 独立 Swift `WKWebView` 壳加载真实 2.11 MB `desktop-bundle.js` 并实测 `vmmap` 与截图 | **已完成（2026-12-07）**：P1/P9 渲染一致，4 进程 `vmmap` 合计 **141.62 MB** / 峰值 **292.22 MB**（较 Electron 降 33.8%，推翻 `≤ 65 MB` 估算） |
| **MEM100-05** | Swift/AppKit vs Tauri v2 横向工程评估 | 对比进程数、签名公证（`ADR-0538`/`ADR-0539`）与物理底线 | **已完成裁决（2026-12-07）**：若保留 WebView 壳优先 Swift/AppKit；但严格 `≤ 100 MB` 只能走纯原生 SwiftUI/AppKit（零 WebKit）+ 轻量化 Host |

## Phase 2 · 体验对等验收与 Go/No-Go 裁决（已结项，2026-12-08）

| 票据 | 标题 | 核心产物与验证标准 | 状态与终审结论 |
| --- | --- | --- | --- |
| **MEM100-06** | 预览工作面几何与 WebKit 视觉对账 | 在选定原生壳原型上跑通预览子视图几何命中测试（对应 `P-87`）与主要页面视觉对比 | **已止损跳过（2026-12-08，[ADR-0644](../adr/ADR-0644.md) D1）**：`MEM100-04` 已证 `WKWebView + dsh-base >= 268.32 MB > 100 MB`，按 Go/No-Go 前置门槛终止 WebView 换壳工程化 |
| **MEM100-07** | 自动化内存与空闲功耗对等门禁 | 证明总常驻 **≤ 100 MB** 且总峰值 **≤ 180 MB** | **已止损跳过（2026-12-08，[ADR-0644](../adr/ADR-0644.md) D1）**：物理下界（`268.32 MB`）超出 `≤ 100 MB` 红线 `2.68` 倍，Electron 主线保留既有 `sage-idle-render`（`productFrames = 0`）门禁 |
| **MEM100-08** | 架构评审与 Go/No-Go 升级 ADR | 汇总双轨证据，签认终审 ADR 记录止损结论与主线回流收益 | **已完成（2026-12-08，[ADR-0644](../adr/ADR-0644.md)）**：WebView 换壳判 No-Go；轨道 A `-79.1 MB` 专家懒挂载已由 [ADR-0634](../adr/ADR-0634.md) 合入并随 `0.2.5` 双公证出货，`-43.0 MB` `dsh-web-app` 裁剪归入 `SRG-08` |
