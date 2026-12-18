# Sanbao × Stitch 135 屏全栈对齐与 Zero-Fork Web Harness 波次施工单

- 关联规格：[技术规格](../specs/2026-12-19-stitch-135-and-zero-fork-web-harness-spec.md)
- 决策记录：[ADR-0689](../adr/ADR-0689.md)、[Note](../notes/proposed/architecture/2026-12-18-stitch-135-authority-and-zero-fork-web-harness.md)

| 波次 | 范围 | 状态 | 核心交付与验收门槛 |
| :--- | :--- | :---: | :--- |
| **Pre-H0** | 合流 `W2-2a`（`ADR-0688`） | 已完成 | 修复 `ColdStartCleanRoomSkillDescriptor` 重复导出，`gate:strict` `81/81` 全绿后快进合入本地 `main`。 |
| **Wave H0** | `ADR-0689` 基线锁 + `D04-05` 门禁 + Zero-Fork Web Harness | 进行中 | 135 屏基线与增量基准渲染闭合；`gate-ui-terminology.mjs` 升级至 `18/18`；`src/web-harness/` 静态众测包、双模 `fetch/SSE` 与真浏览器 10 表面冒烟通过；`desktop-bundle.js` 零新增膨胀。 |
| **Wave H1** | `A08f` 前端核算卡 + `01b` 启动门控挂载 | 规划中 | 扩充 `ToolResultBusinessCard`、实现 `DeterministicCalculatorCard.tsx` 并挂载 `StartupSecurityGateModal`。 |
| **Wave H2** | 8 大 DTO 后端执行器与 `UI-T18` 闭合 | 规划中 | 补齐 `mcp.ts` `verifiedAccountSummary`、`business-actions` 4 项安全执行器、`review-directory.ts` 精确行号与 `baselineDocument` 透传及跨文档 `lineRange` 定位。 |
| **Wave H3** | 34 屏精修、内联样式清零与全量视觉晋级 | 规划中 | 清理 `desktop/` 残余内联样式，利用 Web Harness 批量采集 `exact` 截图并推进 `stitch-visual-parity` 升态 `verified`。 |
