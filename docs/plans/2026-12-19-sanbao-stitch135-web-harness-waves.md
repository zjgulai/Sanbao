# Sanbao × Stitch 135 屏全栈对齐与 Zero-Fork Web Harness 波次施工单

- 关联规格：[技术规格](../specs/2026-12-19-stitch-135-and-zero-fork-web-harness-spec.md)
- 决策记录：[ADR-0689](../adr/ADR-0689.md)、[ADR-0690](../adr/ADR-0690.md)、[ADR-0691](../adr/ADR-0691.md)、[H0 Note](../notes/proposed/architecture/2026-12-18-stitch-135-authority-and-zero-fork-web-harness.md)、[H2 Note](../notes/implemented/architecture/2026-12-19-wave-h2-session-diff-matrix-final-closure.md)

| 波次 | 范围 | 状态 | 核心交付与验收门槛 |
| :--- | :--- | :---: | :--- |
| **Pre-H0** | 合流 `W2-2a`（`ADR-0688`） | 已完成 | 修复 `ColdStartCleanRoomSkillDescriptor` 重复导出，`gate:strict` `81/81` 全绿后快进合入本地 `main`。 |
| **Wave H0** | `ADR-0689` 基线锁 + `D04-05` 门禁 + Zero-Fork Web Harness | 已完成 | 135 屏基线与增量基准渲染闭合；`gate-ui-terminology.mjs` 升级至 `18/18`；`src/web-harness/` 静态众测包、双模 `fetch/SSE` 与真浏览器 10 表面冒烟通过；`desktop-bundle.js` 零新增膨胀。 |
| **Wave H1** | `ADR-0690` 五大 DTO 接线 + `A08f` 核算卡 + `01b` 门控与静态表面对齐 | 已完成 | 扩充 `ToolResultBusinessCard`、实现 `DeterministicCalculatorCard.tsx`、挂载 `StartupSecurityGateModal`、闭合五大后端 DTO 执行器与 `UI-T18`、对齐 11 页 `Zone 0` 与 8 套 H1 剧本。 |
| **Wave H2** | `ADR-0691` 终局收官波：会话高阶协同、`55b`/`16c`/`48b` 闭环、Craft 2.7 净化、125 屏锁与 `10×4×3` Chrome 全矩阵 | 已完成 | 热点文件前置瘦身至 `<= 720` 行；闭合 Layer 2/3 全专态与工作台；净化静态内联样式；`stitch-27-app125-coverage-map.json` 锁定 `125/125` `App端` 屏；27 套 Web Harness 剧本与 Chrome `10×4×3` 全矩阵全绿。 |
| **Wave H3** | 众测外网部署与逐屏 `exact` 视觉晋级（后续运维批次） | 规划中 | 推送远端并部署众测站，逐屏采集 `exact` 截图推进 `stitch-visual-parity` 升态 `verified`。 |
