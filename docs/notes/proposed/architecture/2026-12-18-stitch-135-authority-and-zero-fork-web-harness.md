---
title: Stitch 135 屏全集基线锁、D04-05 18/18 脱敏门禁与同构零分叉 Web Harness
doc_type: architecture
module: sage-shell
topic: stitch-135-authority-and-zero-fork-web-harness
status: accepted
created: 2026-12-18
updated: 2026-12-19
owner: self
source: human+ai
---

# Stitch 135 屏全集基线锁、`D04-05` 全量脱敏门禁与同构零分叉 Web Harness

- 关联 ADR：[ADR-0689](../../../adr/ADR-0689.md)
- 配套规格：[全栈对齐规格](../../../specs/2026-12-19-stitch-135-and-zero-fork-web-harness-spec.md)
- 施工波次：[波次计划](../../../plans/2026-12-19-sanbao-stitch135-web-harness-waves.md)
- 日期：2026-12-19

## Problem

1. **视觉基线滞后 2 屏**：线上 Stitch 项目 `SageOS`（`projects/9802098687329149060`）已扩至 **135** 屏（新增 `A08f` `node_4784693639263714198` 与 `A20c` `node_9717099689750724769`），但 `docs/specs/stitch-27-baseline-index.json`、`docs/specs/stitch-27-viewport-manifest.json`、全量基准渲染读数与 `scripts/gates/stitch-baseline-integrity.mjs`（`PIN.screenCount`）仍锁定 `133` 屏。
2. **卖家可见文案脱敏规则仅覆盖 3/18**：`scripts/gates/gate-ui-terminology.mjs` 仅拦截 20 个字面词，遗漏 `Sage-Native-soul` `D04-05` 契约中的 15 条正则规则（含 `AGT-\d+`、`MGT-\d+`、`P-\d+`、`GAP-\d+`、`AD-Growth`、`B0[A-Z0-9]{8}` 等），且 `mcp-preset-templates.ts` 残留 2 处 `AD-Growth` 品牌字样。
3. **缺少浏览器端零分叉验证工作台**：`apps/sage-shell/src/product/` 使用 `/assets/...` 根相对资源路径与 `/.sage/*` 本地请求，无法直接在普通浏览器或静态众测预览站回放 5 套主题 × 明暗 10 表面、窄窗断点与 SSE 剧本；若直接写入 `src/product/app/desktop/` 会触发 `<800` 行上限与生产包膨胀风险。

## Decision

1. **D1（135 屏 Stitch 基线锁与增量基准渲染）**：拉取 `A08f`（`1280×884`）与 `A20c`（`1280×1024`）原始画板 HTML 至 `assets/stitch-design-system/baseline/2.7/`，保持既有 133 屏条目与历史 PNG 哈希逐字不变，增量渲染新增 2 屏并更新索引、viewport manifest、`baseline-render-summary.json` 与 `PIN.screenCount = 135`。
2. **D2（`gate-ui-terminology.mjs` 升级为 `18/18` `D04-05` 脱敏门禁）**：在保留既有 `FORBIDDEN_TERMS`、注释、`data-reason` 与 `[data-tech-detail="true"]` 白名单的基础上，接入 `D04_05_FORBIDDEN_RULES` 全量 18 条正则规则并清理 `mcp-preset-templates.ts` 中的 `AD-Growth` 可见标题。
3. **D3（独立 `web-harness` 分层与同构零分叉 Web 工作台）**：
   - 在 `scripts/gates/sage-architecture-rules.mjs` 注册 `web-harness/` 层，仅允许单向导入 `base/domain/security/product/renderer/appservice`，硬性禁止任何生产层反向依赖 `web-harness`。
   - 仅在 `src/product/` 留两处极简接缝：8 行 `src/product/asset-url.ts`（Electron 未设 `__SAGE_WEB_ASSET_BASE__` 时保持 `/assets/...`，Web Harness 设为 `.` 解析为 `./assets/...`）包裹 `expert-avatar.tsx`，以及 `DesktopPage` 增加可选 `initialPage?: Page` 与 `onPageChange?: (page: Page) => void`。
   - 在 `apps/sage-shell/src/web-harness/` 实现双模 `fetch` + `ReadableStream` SSE 传输适配（默认 `fixture` 离线剧本 + 可选 `live` 本地代理）、URL Query 状态同步（零 `localStorage`）、顶部可折叠检视条与静态构建脚本（复用 `esbuild`，0 新增 runtime 依赖，0 `.map` 文件，生产 `desktop-bundle.js` 零字节膨胀）。

## Alternatives considered

- **重渲全部 135 屏基准截图**：否决；重渲旧 133 屏会改变基准 PNG `sha256`，导致 `stitch-visual-parity` 校验既有 `pilot` 与 `app13` 证据摘要失配；增量渲染新增 2 屏最稳妥。
- **在 `src/product/app/desktop/` 内维护 Web mock 分支**：否决；`page.tsx`（758 行）、`client.ts`（795 行）等核心文件逼近 `<800` 行上限，且内联调试面板会污染生产 `desktop-bundle.js` 与 `desktop-orphan-classes`、`gate-ui-terminology` 门禁面。

## Consequences

- 正面：`stitch-baseline-integrity` 与 `stitch-visual-parity` 锁死 `135/135` 屏；`gate-ui-terminology` 完整覆盖 `D04-05` 全量 18 条规则；团队可通过纯静态 `dist/web-harness/` 包离线众测 10 种视觉表面与 9 套流式/异常/安全剧本，且 Electron `desktop-bundle.js` 增加 `0` 字节。
- 边界：Wave H0 聚焦基线锁、术语门禁与 Web Harness 基础设施；`A08f` 前端核算卡、`01b` 启动门控挂载、8 大 DTO 后端执行器与 `125` 屏像素级 `verified` 晋级分别在 Wave H1–H3 完成。
