---
title: Wave M2：全局壳层像素握手归零、68/68b 五主题横卡重铸、双语诚实门控与 25/25b/A13/65 闭环
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-20
updated: 2026-12-20
owner: self
source: human+ai
---

# Wave M2：全局壳层像素握手归零、`68/68b` 五主题横卡重铸、双语诚实门控与 `25/25b/A13/65` 闭环

## Problem

Wave 8 终局封印（`5f719f1da`）后的像素握手实测显示 `Sanbao` 产品壳存在 8 项几何与状态偏差：双层顶栏叠压导致 `h=61px @ y=53`、首页与会话主列 `780px`（多 `20px`）、会话默认收起 `300px` 右轨、`.access-plan-drawer` 宽 `440px @ x=1000`、设置三栏左移悬空 `72px` 且含 `15` 项（较 V2 多 `3` 项）且主题卡为 `140×209px` 竖卡、`800×900` 极窄设置标题下沉至 `y=133px`、`i18n.english-pack` 虚标 `wired` 导致混排风险，以及 `25/25b/A13/65` 缺少更新四态重启浮层、无 `token` 用量浮层与会话上下文琥珀预警联动。

## Decision

本记录对应 [ADR-0693](../../../adr/ADR-0693.md) 的四项决策：

1. **Web Harness `900px` 视口与 M2 剧本升级**：`url-state.ts` 断点预设升级为 `1440×900 / 1024×900 / 800×900`（旧 `840px` URL 保持解析兼容），补齐 `03c-home-sage`、`68b-appearance-switched`、`25-updater-ready-account`、`25b-usage-context-popover`、`65-topup-credits-modal` 与 `a13-context-warning-75` 六组剧本并与覆盖索引绑定。
2. **新增 `ui/styles-v2-shell.ts` 收敛全部 7 项几何偏差**：收敛单层 `42px @ y=0` 顶栏（会话页将 Zone 0 嵌入 `.session-header` 右端）；主侧栏固定 `256px / 52px`、`+ 新任务` `36px`、导航行 `34px`、底栏 `44px @ y=856..900`；主列统一锁定 `760px`；桌面会话 `>=1100px` 有内容时默认展开 `300px` 右轨形成 `256+884+300=1440`；`.access-plan-drawer` 收窄至 `400px @ x=1040` 直角无阴影；设置三栏贴齐 `x=256`（`210px` 导航严格显示 `12` 项 + `840px` 主栏，企业管理收为 4 分段 Tab，旧 `SETTINGS_PANES` 保留程序化跳转兼容）；`<=860px` 切换紧凑横向滚动胶囊条。
3. **`68/68b` 横卡与双语诚实门控**：五主题改造成 `840×70px` 横向单选卡与 `天时/地利/枢衡` 实时头像预览及即时撤销回执条；死守 `fashion-editorial`（`10px`）默认；修正 3 处遗漏 `copy` 传参；`i18n.english-pack` 诚实改为 `deferred` 并在语言下拉框锁定筹备中语言。
4. **`25/25b/A13/65` 与上下文琥珀预警闭环**：`ToplineUpdaterPill` 支持四态与内联重启确认浮层；`AccountEntry` / `UsageEntry` 清除全部可见 `token` 字样；`TopupConfirmModal` 宽 `460px` 并通过主进程 `{ action: 'open-website', section: 'billing-credits' }` 直达 `/pages/billing.html#credits`；`SessionView` 真实读取 `contextWarningPercent (75|90)` 并在越线时点亮顶栏下琥珀预警条。

## Alternatives considered

- **直接删改 `SETTINGS_PANES`（15→12）**：否决。保留 `SETTINGS_PANES` 供既有深链与单测兼容，由 `SETTINGS_V2_VISIBLE_NAV` 专职控制可见 12 项更安全。
- **在渲染层直接拼接官网充值 URL**：否决。维持主进程 `cloud-commerce-session-service.ts` 唯一出站边界，仅扩展可选 `section: 'billing-credits'`。

## Consequences

- 正面：全局壳层在 `1440×900`、`1024×900`、`800×900` 下与定版 `900px` 原型像素级对齐，无混合语言与可见 `token` 黑话，`desktop-bundle.js` 继续满足体积预算。
- 边界：本波不改动 `packaging-sage/product.json`、`apps/sage-shell/DESIGN.md`、`2026-11-26-billing-accounts-*` 冻结清单与 `106` 路由矩阵分母；`DS1-*` 17 屏独立状态机仍归 Wave M5。
