---
title: Stitch 2.7 缺口闭环与 Wave D 死样式清零
doc_type: architecture
module: sage-shell
topic: stitch-27-gap-closure-and-wave-d
status: stable
created: 2026-12-13
updated: 2026-12-13
owner: self
source: human+ai
---

# Stitch 2.7 缺口闭环与 Wave D 死样式清零

- 决策主干：[ADR-0658](../../../adr/ADR-0658.md)（单主 ADR，不另立新号）
- 相关 ADR：[ADR-0652](../../../adr/ADR-0652.md)、[ADR-0653](../../../adr/ADR-0653.md)
- 壳层契约：[2026-12-12-stitch-27-surface-contract.json](../../../specs/2026-12-12-stitch-27-surface-contract.json)

## Problem

在完成 Stitch SageOS 2.7 主体合入后，仓内对照扫描确认以下工程缺口与 Wave D 待清理项：

1. 桌面主窗口 `minWidth` 仍停留在 `880px`，尚未下调至 Stitch `app_104_800`~`app_110_800` 定义的 `800px` 极窄视口，且 `.sage-action-dock` 在 `styles-session-editorial.ts` 被 `border-radius: 10px` 覆盖、`all-tasks` 侧栏快捷按钮缺少悬停 `title`、3 条禁用态样式仍使用半透明 `opacity`。
2. `app_32b_6` 新建专家向导仍包含卖家可见字面量 `design_only` 与过时注释，且缺少三部分装配边界标注与确定性本地配置沙盒试检。
3. `app_56` 成果资产库与自动化创建表单之间缺少从交付成果直接传入预设草稿的「沉淀为自动化」闭环。
4. 桌面 7 份样式表仍残留 56 个无任何 `src/`、`test/`、`scripts/` 或 `docs/specs/` 引用的 Wave D 遗留死样式类。

## Decision

按三个有序波次完成闭环，并在既有文件边界内收敛：

1. **Wave 1（800px 极窄矩阵与 Craft 禁用态）**：将 `MIN_WINDOW_WIDTH` 与 `createSageWindow` 最小宽度统一下调为 `800`；修正 `.sage-action-dock` 圆角为 `14px` 并补充 `@media (max-width: 800px)` 极窄响应式规则；补全侧栏 `title="全部任务"`；将 3 处禁用态 `opacity` 替换为实色语义令牌（`--sage-raised` / `--sage-faint`）。
2. **Wave 2（`app_32b_6` 与 `app_56` 接线）**：移除 `NewExpertWizardPage` 用户文案中的 `design_only` 与过时注释，新增导出 `evaluateExpertDraftSandbox` 与「执行配置试检」交互，明确「1. 岗位 SOP 职责」「2. 岗位默认知识库（支持按角色沉淀）」「3. 声明取用的扩展能力（已声明 ≠ 已加载）」三部分边界；在 `DeliverablesAssetLibrarySection` → `MatterPartitionPage` → `page.tsx` → `page-secondary-views.tsx` → `AutomationPage` 打通「沉淀为自动化」草稿预填，严格保持 `page.tsx`（794 行）与 `observed-pages.tsx`（794 行）低于 800 行上限。
3. **Wave 3（Wave D 死样式清零与守护）**：精准移除 56 个零引用 CSS 类，保留仅被既有测试引用且不可削弱的 7 个遗留类名白名单（`.activity-card`、`.knowledge-graph-readonly`、`.mcp-discard`、`.plan-write`、`.run-log-panel`、`.session-stages`、`.sg-employee-grid`），并在 `desktop-orphan-classes.spec.ts` 新增只减不增守护测试。
4. **Wave 4（隔离窗 `800px` 对齐、133 画板契约同步与实机 CDP 巡检）**：将 `apps/sage-shell/src/main/files/excel-diff-window.ts` 的 `minWidth` / `minHeight` 统一导入自 `window-state.ts`（`MIN_WINDOW_WIDTH = 800` / `MIN_WINDOW_HEIGHT = 600`），使 `apps/sage-shell/src/` 中硬编码 `880` 清零；将 `2026-12-12-stitch-27-surface-contract.json` 中的 `stitchHits`、`stitchHitsNote`、`'站点'`（`19 → 20`）与 `'试试这些'`（`1 → 3`）同步为 133 份 `code.html` 实测读数（承接 `ADR-0658 D4`）。

## Alternatives considered

- **直接删改既有测试并强行删除那 7 个遗留类名**：否决；遵守门禁红线，不通过削弱或修改既有测试断言换取清理数字。
- **在 Renderer 构造假的模型推理沙盒输出**：否决；违反零 Mock 铁律，改为确定性检查本地表单三部分装配字段。
- **另立 ADR-0659**：否决；遵守 ADR-0658 D2「单主 ADR 收口」决议，只落本篇 implemented 决策记录。

## Consequences

- 桌面窗口与隔离 Diff 窗口 `minWidth` 均收敛至 `800px` 且极窄组件（ActionDock、行动接缝、内容审核卡、Excel Diff 窗口）在 `800×600` 下无横向溢出。
- 56 个零引用死样式清零后，桌面样式表剩余 `1387` 个类名中仅剩 7 个既有测试引用类受白名单收敛，后续新增死样式会在 `pnpm test` 阶段立即阻断。
- `@google/design.md@0.4.0` lint 校验 `apps/sage-shell/DESIGN.md`：`errors: 0, warnings: 2`（仅既有 `colors.quaternary` 与 `colors.dark-quaternary` orphaned-tokens）。
- 实机 Electron CDP 巡检：全板脚本在无宿主 `SAGE_TRIAL_MODE=1` 下通过 `39` 页次（`13` 页 × `1440/1024/800`）、`10/10` 主题、`11/11` Zone 0、`A18`、`39b`、`#excel-diff`，且 `visible_hits=0, overflow=0, console_errors=0, exceptions=0`（`a16_ok=false` 为无宿主基线行为，与 Wave 8 相同）；独立 `800×600` Electron CDP 校验实测 `.product-sidebar` 收起宽度 `52px`、`title="新任务"`/`"全部任务"` 在位、`app_32b_6` 沙盒失败/通过双态准确、`#excel-diff` `800×600` `overflow=false`、`consoleErrors=[]`、`exceptions=[]`。
- `packaging-sage/product.json`、`vendor/dsh-desktop/` 与后端内核安全边界零改动。
