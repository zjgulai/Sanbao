---
title: Sub-100MB 架构专项 Go/No-Go 终审止损与轨道 A 主线收口记录（MEM100-08）
doc_type: note
module: sage-shell
topic: sub-100mb-go-nogo-closure
status: stable
created: 2026-12-08
updated: 2026-12-08
owner: self
source: human+ai
---

# Sub-100MB 架构专项 Go/No-Go 终审止损与轨道 A 主线收口记录（MEM100-08）

- 日期：2026-12-08
- 决策：[ADR-0644](../../../adr/ADR-0644.md)（替代 [ADR-0629](../../../adr/ADR-0629.md)）
- 关联：[立项提案与实测记录](../../proposed/architecture/2026-12-06-sub-100mb-native-shell-and-lazy-cordis.md)、[分期评估票据](../../../plans/2026-12-06-sub-100mb-memory-project-tickets.md)、[ADR-0634](../../../adr/ADR-0634.md)、[ADR-0643](../../../adr/ADR-0643.md)、[ADR-0008](../../../adr/ADR-0008.md)

## Problem

[ADR-0629](../../../adr/ADR-0629.md) 在 `414.8 MB` 应用层优化基线上单独立项 Sub-100MB 架构专项，规定进入生产迁移必须同时满足两项硬门槛：

1. 实机 `vmmap -summary` 总常驻物理内存 **≤ 100 MB**、总峰值 **≤ 180 MB**；
2. 9 项安全与体验契约（`P1`–`P9`）零降级。

`MEM100-01` 至 `MEM100-05` 在 macOS 26 arm64 隔离环境完成了全部定量消融实验（原始读数载于 [立项提案与实测记录](../../proposed/architecture/2026-12-06-sub-100mb-native-shell-and-lazy-cordis.md)）：

- **轨道 A（Cordis Host）**：53 席重复专家子纤维树占 `+83.5 MB`、闲置 `dsh-web-app` 占 `+43.0 MB`、`dsh-base` 占 `+113.0 MB`、裸 Node 占 `13.7 MB`。
- **轨道 B（桌面壳）**：Electron 外置 `dsh-app://app/app.js` 实测 `221.88 MB`（较内联 `212.51 MB` 反增 `+9.37 MB`）；Swift 6.3.3 `WKWebView` 原生壳承载 `2.11 MB` `desktop-bundle.js` 实测 4 进程常驻 **141.62 MB** / 峰值 **292.22 MB**。

实验结果证明：只要保留 WebView 浏览器渲染引擎与 React SPA，macOS 物理常驻下界即为 `141.62 MB + 126.7 MB = 268.32 MB`，结构性无法达到 `≤ 100 MB` 准入红线。若继续推进 `MEM100-06` / `MEM100-07` 原生 WebView 壳工程化，将投入高昂跨引擎适配成本却注定无法通过 Go 门槛。

## Decision

1. **执行 No-Go 止损裁决（`MEM100-06`–`MEM100-08` 收口）**：正式裁决 WebView 原生换壳（Swift `WKWebView` / Tauri v2）与 Electron 外置脚本路线 **No-Go**；`MEM100-06` 与 `MEM100-07` 因前置物理门槛已证伪按止损跳过，[2026-12-06-sub-100mb-memory-project-tickets.md](../../../plans/2026-12-06-sub-100mb-memory-project-tickets.md) 全表结项。
2. **固化轨道 A 主线收益并衔接 `SRG-08`**：
   - 53 席专家预设按需懒挂载已由 [ADR-0634](../../../adr/ADR-0634.md) D4 合入主线（Host 常驻实测 `-79.1 MB`，首次按需激活 `49 ms`），并随 `Sage 0.2.5`（[ADR-0643](../../../adr/ADR-0643.md)）双公证发布；
   - `dsh-web-app`（`-43.0 MB`）因同时承载 25 项 Host 服务与 `presets/standard.patch.yml`，归入 `SRG-08` 随下一次基座 pin 升级与兼容矩阵重封协同落地；
   - `dsh-base`（`+113.0 MB`）静态导入链遵守 [ADR-0008](../../../adr/ADR-0008.md) 只读基座边界，仅走上游懒导入演进。
3. **更新 `ADR-0629` 状态为 `superseded`**：由 [ADR-0644](../../../adr/ADR-0644.md) 承接终审结论；明确未来若需严格达成全应用 `≤ 100 MB` 常驻，必须以「纯原生 SwiftUI/AppKit UI（零 WebKit/Chromium）+ 上游 `≤ 55 MB` 轻量化 Host」另立新代产品专项。

## Alternatives considered

- **下调目标为 `≤ 280 MB` 并强推 `WKWebView` 换壳**：否决。较当前已减重的 Electron `0.2.5` 主线仅节省约 `72 MB`，却需重做 `WebContentsView` 受控浏览器隔离、`safeStorage` 钥匙串迁移、Squirrel.Mac 自动更新与全套 CDP 门禁，工程风险远大于收益。
- **保持 `ADR-0629` 长期悬空为 `proposed`**：否决。实证数据已完整给出物理不可行证明，及时止损结项可消除长期架构悬念与重复调研。

## Consequences

- `Sub-100MB` 专项闭环收官：高性价比的 `-79.1 MB` Host 懒挂载已在生产公证包生效，低性价比的跨引擎 WebView 换壳按客观测量止损冻结。
- 现行 Electron `0.2.5` 出货链、9 项安全边界与 `63/63` 自动化门禁零扰动。
