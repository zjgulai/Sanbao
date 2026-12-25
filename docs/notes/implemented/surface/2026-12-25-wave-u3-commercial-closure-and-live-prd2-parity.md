---
title: Wave U3 · 商业闭环 7 屏落地、工艺清零与 155 屏线上 Stitch PRD2 同引擎对拍
doc_type: note
module: sage-shell
topic: wave-u3-commercial-closure-and-live-prd2-parity
status: implemented
created: 2026-12-25
updated: 2026-12-25
owner: self
source: human+ai
---

# Wave U3 · 商业闭环 7 屏落地、工艺清零与 155 屏线上 Stitch PRD2 同引擎对拍

对应决策：[ADR-0715](../../../adr/ADR-0715.md)。前置基线：Wave U2（[ADR-0714](../../../adr/ADR-0714.md)，`1a7d2c1fa1853711b5783773c11e5c791fc8199b`）与 `v0.3.1`（`5b0dd8b076a2eeec73a0ed3aedac631ce57e1674`）。

## Problem

基于 Wave U2 审计产物（`/private/tmp/sage-appui-u0/u2-step1-pixel-geometry.json`）与线上封板 Stitch `SageOS_APP_V2.0`（`projects/11167952065278097692`），尚有三大缺口待闭环：

1. 商业闭环缺少 7 张定稿屏（`A13b` 用量明细与退款记录、`DS3-A05d` 报价过期与重算、`DS3-A05e` 加购到账续跑、`DS3-A07f` 异常中断免重传重试、`DS3-A08f` 部分交付按合格计费、`DS2-A10d` 申诉补充材料弹窗、`DS3-A10c` 申诉双终态）及 `S2-24` / `DS2-Cards` 规范态，上游按钮尚未真实连通。
2. 148 屏工艺审计残余 `33` 处实线盒套盒（`18` 屏），`border-t` 对称率为 `93.37%`（`1168/1251`）；真机 `800×900` 活跃会话 `.session-header` 红绿灯避让在 U2 尚未补测，`app13-extensions`（`0.893`）原因未定界。
3. 尚未对线上最新 155 屏 Stitch PRD2 执行同机同引擎 Chromium 重渲对拍，需要验证 155 屏全绿无错并校准高差模态屏，同时守住 `desktop-bundle.js <= 3,390,000 B`、`106/106` 路由、临界行数区间与 20 个冻结文件零改动。

## Decision

1. **切片 A（`worker-billing-appeal`，`4e0f3552`）**：
   - 实装 `settings/usage-ledger-refunds-page.tsx`（`A13b`）、`session/session-quote-closure-states.tsx`（`DS3-A05d`/`DS3-A05e`）、`extensions/store-run-closure-cards.tsx`（`DS3-A07f`/`DS3-A08f` 防撞号 `ds3-a08f-partial-delivery`）、`session/appeal-supplement-modal.tsx`（`DS2-A10d`）与 `DS3-A10c` 双终态；接通 `A13`/`25b`/`DS1-A2` 的 `[查看用量详情 →]`、`A10b`/`store-run-panel.tsx` 的 `[补充材料]` 及 `DS3-A10c` 的 `[查看退款流水（A13b）]`。
   - 在 `ui/button.tsx` 固化 `S2-24` 实色忙锁（`opacity: 1`、`提交中…`），账单汇总磁贴未同步展示骨架/`—`；新增解析器落入 `client/commerce-closure-parsers.ts`（`172L`），保持 `client-readout-parsers.ts = 613L` 零新增行。
   - 压缩去重 `styles-overhaul.ts`（至 `470L`）与 `store-run-lifecycle-cards.tsx`；100% 演示夹具落入 `src/web-harness/`（`harness-scenario-presets-u3.ts`、`harness-u3-surfaces.tsx`），将 `STITCH_V2_APP_SCREENS` 从 `148` 扩至 `155` 屏（外加 `S2-24`/`DS2-Cards`），Playwright 爬虫实测 `61/61` 控件 `DEAD_NOOP = 0`、`PAGE_ERRORS = 0`。
2. **切片 B（`worker-craft-zero`，`24852d09`）**：
   - 去重 `styles-shell.ts`，拆除 `styles-mcp.ts`、`styles-plugin-drawer.ts`、`styles-craft.ts`、`styles-v2-shell.ts` 中的全部残余嵌套实线边框与不对称底栏；148 屏 `solidBoxInBox` 由 `33/18 屏` 降至 `0/0 屏`，`border-t` 对称率由 `93.37%` 升至 `99.58%`（`1189/1194`）。
   - 启动隔离实机 Electron（`800×900`、`data-macos-traffic-lights="true"`）创建活跃会话并测得：侧栏 `{x:0, y:0, w:52, h:900}`、`.session-header` `{x:52, y:0, w:748, h:42, paddingLeft:"36px"}`、最左按钮 `.session-title-edit` `{x:88, y:6.5, w:244.6, h:28}`，与左上 `x=0..76, y=0..38` 红绿灯零重叠（`anyChildOverlapsTrafficLights=false`、`scrollWidth=800`）。
   - 核实 `app13-extensions`（实时对比 `51/57=0.895`）系冻结 `2026-12-16` 基线仍含旧 `.shell-topline` 布局所致（强移工具栏反降为 `47/55=0.855 invalid`），保持 `extensions-page.tsx`（`310L`）与冻结证据零改动。
3. **切片 C（`worker-live-prd2-diff`，`b6c3f2cf`）**：
   - 将线上 Stitch `11167952065278097692` 最新 155 屏拉取/组装至仓外 `/private/tmp/sage-appui-u0/live-prd2/`（通道：`live_mcp=48` + 同步线上 `sage-craft.css`/`tailwind.config.js` 的 `normalized_offline=107`；视口 `1440×900=145, 1024×900=3, 800×900=7`），同本地 Chromium 与离线字体双端重渲 155 屏。
   - 在 `styles-v2-ds1.ts` 与 `styles-plugin-drawer.ts` 清除 Slice A 新增卡片的 `5` 处嵌套框与 `8` 处 `border-t` 偏差（155 屏最终 `solidBoxInBox=0`、`borderTSymmetry=1201/1206 [99.59%]`），并校准 `32`/`32b`/`55b` 磨砂模态几何（`32` `-26.49%`、`32b` `-16.18%`、`55b` `-5.87%`、`A04` 对齐线上 24% 遮罩 `67.854% → 13.28%`）。

## Alternatives considered

- 在 `web-harness` 克隆静态 Tailwind HTML 或移除 `ProductSidebar` 40px macOS 红绿灯净空以强压 155 屏中位像素差至 `<= 3.0%`（否决：违反反假绿红线并破坏真机体验与包体上限）。
- 修改冻结的 `assets/stitch-design-system/baseline/2.7/coverage-map.json` 解除 `A02b`（`1024×900` vs `1440×900`）与 `A16b`（`drawer-400` vs 居中模态）口径差（否决：本波保持 20 个冻结文件及 `baseline/2.7/**` 零改动，统一留归 Wave U4 原子重封）。

## Consequences

### 155 屏同引擎对拍与工艺清零指标

| 指标 | Wave U2（148 屏） | Wave U3（155 屏） |
| --- | --- | --- |
| `readyOk` / 报错 / 横向溢出 | `148/148` / `0` / `0` | `155/155` / `0` / `0`（`ghosts=0`、`banned=0`） |
| 实线盒套盒 `solidBoxInBox` | `33`（`18` 屏） | `0`（`0` 屏） |
| `border-t` 1:1 对称率 | `1168/1251 (93.37%)` | `1201/1206 (99.59%)` |
| 压扁按钮 / 单行折行按钮 / `opacity<1` | `0` / `0`（8 多行卡）/ `0` | `0` / `0`（8 多行卡）/ `0` |
| `maxCh > 18`（mean / median / p90 / max） | `13.616%` / `12.064%` / `17.386%` / `67.854%` | `13.181%` / `12.250%` / `18.263%` / `48.350%` |
| `pixelmatch (t=0.1)`（mean / median / p90） | `6.187%` / `4.988%` / — | `5.869%` / `4.986%` / `6.955%` |

- Top-5 最高差屏：`A16b`（`48.350%` / pm `43.017%`，冻结 `coverage-map.json` 锁 `drawer-400` vs 居中模态）、`A02b`（`45.512%` / pm `40.781%`，冻结 `coverage-map.json` 锁 `1024×900` vs `1440×900`）、`55b`（`39.009%` / pm `33.072%`）、`32b`（`37.789%` / pm `21.246%`）、`32`（`36.953%` / pm `19.526%`）。
- 7 张新增闭环屏同引擎实测：`DS2-A10d` `6.459%`（pm `2.934%`）、`A13b` `12.250%`（pm `4.986%`）、`DS3-A07f` `12.360%`（pm `5.876%`）、`DS3-A05e` `12.361%`（pm `5.314%`）、`DS3-A05d` `13.679%`（pm `5.613%`）、`DS3-A08f` `15.539%`（pm `5.438%`）、`DS3-A10c` `20.558%`（pm `6.784%`）。
- 结构性底噪定界：真实 React 桌面应用与独立静态 Tailwind 原型之间存在 `ProductSidebar` 40px 红绿灯净空（`~10.5%`）、`#FFFFFF` 与 `#F4F0E8` 表面边界偏移（`|255-232|=23>18`）及独立文本笔画不重叠（`~2.5%×2 ≈ 4.99%` `pixelmatch`）；该结构性底噪及 `A16b`/`A02b`/`app13-extensions` 冻结口径差留归 Wave U4 原子重封。

### 包体、路由与临界行数守恒

- `apps/sage-shell/lib/main/desktop-bundle.js`：`3,387,073 B`（`<= 3,390,000 B`，较 U2 `+38,650 B`，零 `web-harness` 字符串）。
- 路由分母：`106/106`（零新增）；20 个冻结文件与历史 Stitch 基线相对 `5b0dd8b0` 保持 `0` 字节改动。
- 临界行数：`src/main/index.ts=1432`（`<= 1460`）、`observed-pages.tsx=315`（`<= 420`）、`desktop-composer.tsx=548`（`501..580`）、`client-readout-parsers.ts=613`（`551..620`，零新增）、`commerce-closure-parsers.ts=172`、`extensions-page.tsx=310`（`<= 395`）、`styles-overhaul.ts=470`（`451..799`）。
