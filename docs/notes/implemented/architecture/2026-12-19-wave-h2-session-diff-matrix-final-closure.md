---
title: Wave H2：热点模块瘦身、Layer 2/3 高阶协同与工作台闭合、Craft 2.7 净化及 10×4×3 Chrome 全矩阵终审
doc_type: architecture
module: sage-shell
topic: wave-h2-session-diff-matrix-final-closure
status: accepted
created: 2026-12-19
updated: 2026-12-19
owner: self
source: human+ai
---

# Wave H2：热点模块瘦身、Layer 2/3 高阶协同与工作台闭合、Craft 2.7 净化及 `10×4×3` Chrome 全矩阵终审

- 关联 ADR：[ADR-0691](../../../adr/ADR-0691.md)
- 日期：2026-12-19

## Problem

1. **会话流热点文件贴近 `<800` 行硬顶**：`session-view.tsx`（798 行）、`session-main-column.tsx`（792 行）、`session-assembly.ts`（788 行）已触及可维护性红线，直接叠加 Layer 2 高阶协同能力会触发行数超限。
2. **Layer 2 会话协同与 Layer 3 工作台尚存细节断口**：
   - `A05c`/`A08e` 双路径、多专家并行子运行 `queued` 状态及 `对话 | 编排` 视图切换、`A07e` 店铺首次连接只读引导卡与顶部回流横幅、`A10a` Side-Chat 展开零跳动滚动锁、`A11` 伴随浏览器示例填址及 `A12` 断网倒计时与幂等锁仍需统一闭合。
   - `55b` 表格单元格 Diff 需消费确定性后端十进制字符串并严格区分未获 `revisionId` 前的「状态待核定」；`16c` 撤销写回堆栈与 `48`/`48b` 每日 3 分钟拍板台及 `400px` 贴边直角渠道抽屉需完备闭合。
3. **Craft 2.7 静态净化与 125 屏全矩阵回归未封口**：5 个桌面组件残留静态内联 `style={{}}`；历史上仅有 27 屏主契约被持续守卫，其余 `App端` 定稿屏尚未全部映射进 Web Harness 与无头 Chrome `10 表面 × 4 字号 × 3 断点` 交叉巡检。

## Decision

1. **D1（先瘦身再接线：`<= 720` 行前置子模块抽离）**：
   - 从 `session-assembly.ts`、`session-main-column.tsx`、`session-view.tsx` 无行为变更抽离 7 个内聚子模块（`session-assembly-types.ts`、`session-assembly-helpers.ts`、`session-main-helpers.ts`、`session-offline-banner.tsx`、`use-session-scroll-lock.ts`、`use-session-preview-layout.ts`），三者回落至 `494 / 716 / 688` 行。
2. **D2（Layer 2 会话流高阶人机协同全闭环）**：
   - 打通 `A05c` 三步确认报价（`SYN0000204`、`<30` 条一键切近 90 天、`200 credits` 内测免扣/准备中）与 `A08e`（律衡未复核实色禁用 + 一键安全替换解锁、物理零执行台账入口）。
   - 补齐 `A07d` `queued/running/completed/failed` 与 `durationMs` `tabular-nums` 徽标及 `21` 编排视图 `对话 | 编排` 切换与「返回对话」。
   - 闭合 `A07e` 会话内只读引导卡与「已就绪 · 点击返回原会话继续执行」回流横幅、`A10a` `.conversation` 布局切换零跳动滚动锁、`A11` `SYN0000101` 示例地址与禁用原因 `title`、`A12` 15 秒倒计时、零 `localStorage` 草稿保底、幂等锁及脱敏 Markdown 差异导出。
3. **D3（Layer 3 工作台闭环：`55b` / `16c` / `48-48b`）**：
   - 升级 `excel-diff-engine.ts`、`contracts.ts` 与 `ExcelDiffPanel`（确定性红线字符串直出、SHA-256 指纹、WCAG AA 红删绿增单元格 `2px` 左导轨、`取消` + 唯一实心 `确认并写回本地文件` 及 `revisionId` 门禁 `pending_verification | verified`）。
   - 闭合 `16b/16c` 工作区目录下钻、写回快照堆栈（Diff 预览与 `一键回滚至上一快照`），以及 `48` 一句话决策点 / Sage 默认建议 / 影响面对比条 / `批准并下一条` 与 `48b` `min(400px, 100vw)` 贴边直角（`border-radius: 0`, `box-shadow: none`）渠道抽屉（含 `~/Documents/Sage-Inbox`）。
4. **D4（Craft 2.7 内联样式净化、125 屏覆盖契约与 Chrome 全矩阵终审）**：
   - 净化 5 个组件静态装饰内联样式至 `ui/styles-wave-h2.ts`（仅保留 `Storefront` iframe 动态高度）。
   - 新增 `docs/specs/stitch-27-app125-coverage-map.json` 将全量 `125/125` `App端` 定稿屏显式映射至 34 组 Web Harness `(scenario, page)` 锚点。
   - 在 `src/web-harness/` 新增 10 套 H2 剧本与「上一个剧本 / 下一个剧本」步进器，新增 `test/wave-h2-full-matrix-parity.spec.ts` 在真实无头 Chrome 通过 `10 表面 × 4 字号 × 3 断点 = 120` 组合、`x-large` / `800×840` 溢出与裁切检查及 27 套剧本全交互验证，且保持生产 `desktop-bundle.js` `< 3.60 MB` 与 `web-harness` 零引用。

## Alternatives considered

- **继续直接编辑 `session-view.tsx` / `session-main-column.tsx` / `session-assembly.ts`**：否决，必然触及 `<800` 行硬顶门禁。
- **使用测试替身跳过无头 Chrome 验证或修改 `stitch-27-baseline-index.json`**：否决，违背真实浏览器终审与只读基线锁原则，因此单独建立映射清单 `stitch-27-app125-coverage-map.json` 并在 Chromium CDP 实跑全矩阵。

## Consequences

- 正面：Wave H2 热点文件安全控在 `<= 722` 行（核心三文件 `<= 716` 行）；Layer 2/3、`125/125` 屏映射与 `10×4×3` 矩阵全绿通过；`packaging-sage/product.json`、`desktop-bundle.js` 与左侧一级导航拓扑均保持零污染。
- 边界：`stitch-27-app125-coverage-map.json` 记录架构路由与 Harness 场景覆盖锚点，后续各屏逐像素视觉复核仍遵循 `ADR-0685` 的 `exact` 截图晋级口径。
