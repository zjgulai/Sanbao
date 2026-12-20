---
title: Wave M5：高频工作台闭环、扩展四位失败反馈、专家向导第 6 步沙箱与知识中心双模五态对齐
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-20
updated: 2026-12-20
adr: ADR-0696
---

# Wave M5：高频工作台闭环、扩展四位失败反馈、专家向导第 6 步沙箱与知识中心双模五态对齐

关联决策：[ADR-0696](../../../adr/ADR-0696.md)

## Problem

1. 高频工作台 `54 / 55 / 55b / 48 / A08d` 仍存在空态 `return null`、预览窗硬编码 `#111a18` 且缺三卡接力、`55b` 缺五列 `变动差值` 与写回前 `UndoWritebackStack` 自动入栈、`48` 审批/验收缺页内推进与清零反馈，以及 `A08d` 与审核/诊断卡片泄露内部术语。
2. 扩展管理缺少 `A14b / A14c / A20b / A21b` 四位空间分治失败反馈，`A20` 混入非官方源包，且局部文案残留 `Seller Protocol` / `言觅` / `/mcp/` 示例。
3. 专家新建向导 `32b` 缺少第 6 步沙箱试检与 `uiSession` 草稿断点恢复；`33` 装配边界未完全扁平化；知识中心 `39/39b/41/42` 缺少模式 A/B 双通道五态弹窗闭环、节点详情同步与内部检索术语净化。

## Decision

1. **高频工作台与术语净化**：常驻 `54`（`data-surface="54"`）成果库壳层与 `跨任务全部` 切换；改造 `55`（`artifact-preview.ts` 语义主题 CSS 变量，移除 `#111a18`）并补充 `data-relay-strip="true"`（`AGT-028 译境 / AGT-043 律衡 / 自动化`）三卡接力；对齐 `55b` 五列（后端 `deterministicCellDeltaText`）并在写回前经 `writeAtomicBytes0600` 备份至 `excel-writeback-backups/<reviewId>.xlsx` 与 `matters/excel-writeback.json` 供 `UndoWritebackStack` `一键回滚此版本`；闭合 `48` 页内审批/验收及清零提示；接通 `A08d` `命中原文段落` 定位并净化可见内部术语。
2. **扩展四位失败面（`extensions-page.tsx = 278L <= 395L`）**：按 `DESIGN.md §7/§8` 严格拆分为 `A14b`（`[data-m5-screen="a14b"]`）整板 `StatePanel`、`A14c`（`[data-m5-screen="a14c"]`）保留 `PPT 生成 / 表格处理 / Nexscope v2.1.0` 三卡单行横幅、`A20b` 右下 `44px/14px` 持久危险 `FloatingToast`、`A21b` `400px` 直角抽屉 `[data-install-error-inline="true"]` 行内报错（无 Toast）；同步收敛 `A01/A20/A01p/A16b/45/A18b`（市场排除 `seller-protocol`、53 席 `望 · 望野 / 觅 · 觅位`、`mcp-form-v2.tsx` 示例去 `/mcp/`）。
3. **专家向导与知识中心（`observed-pages.tsx = 410L <= 420L`）**：`32b` 固化七步进度条、复用 `uiSession.draftsByMatter['__sage_new_expert_wizard_draft__']` 保存/恢复草稿（零 `localStorage`）并在第 6 步执行沙箱试检（`已声明 ≠ 已加载`）；`33` 采用扁平 `[data-expert-assembly="three-part"]` 三边界与 53 席 `AGT-043 / AGT-006 / AGT-028 / AGT-016` 协作网络；`39/39b/41/42` 完成术语净化、新建 `knowledge-wide-modal.tsx` `640px/14px` 双模五态弹窗、图谱 `aria-pressed` 节点详情同步与「有 1 条你无权查看的依据」诚实提示。
4. **Harness 与契约映射**：新建 `harness-scenario-presets-m5.ts`（16 个 canonical `m5-*` 剧本，`< 360L`），更新 `url-state.ts`、`harness-sse-scenarios.ts`、`harness-snapshot-fixture.ts`、`harness-fixtures.ts`、`main.tsx`、`stitch-v2-screens.ts` 与 `docs/specs/stitch-27-app125-coverage-map.json` 实现 1:1 叠图锚点绑定（`A16b` 归正为 `扩展`）；`m5-48-inbox-inline` 支持审批/验收队列真排空至清零反馈；`wave-m1-v2-baseline-and-onionskin.spec.ts` 包体积上限仅在合入构建实测超出 `3,180,000` B 时按 ADR-0696 校准至 `<= 3,240,000` B。

## Alternatives considered

- **把所有扩展失败统一放进右下 Toast**：否决，违背 `DESIGN.md §7/§8` 四位空间分治契约。
- **前端重算 `55b` 差值或用 `localStorage` 存向导草稿**：否决，差值须由主进程计算，草稿须复用既有 `uiSession` 设置槽（零 `localStorage`、零新增路由）。

## Consequences

- `16` 张 Wave M5 屏均拥有独立 `m5-*` Web Harness 剧本与 1:1 覆盖索引锚点（总剧本数由 `66` 增至 `82`）。
- 冻结清单 `2026-11-26-billing-accounts-*.json`、`packaging-sage/product.json`、`apps/sage-shell/DESIGN.md`、`src/main/index.ts` 与 `106` 路由分母保持零变动。
- 合入验收阶段需由 `verifier` 同步更新 `wave-h2-full-matrix-parity.spec.ts` 的 `HARNESS_SCENARIO_IDS` 长度断言（`66 -> 82`）并执行实机无头 Chrome 回归。
