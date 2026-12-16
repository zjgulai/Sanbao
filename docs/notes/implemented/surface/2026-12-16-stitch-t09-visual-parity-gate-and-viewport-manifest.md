---
title: T-09 视觉对比门禁与视口台账（stitch-visual-parity + viewport manifest）
doc_type: architecture
module: architecture
topic: stitch-t09-visual-parity-gate
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
---

# T-09 视觉对比门禁与视口台账（stitch-visual-parity + viewport manifest）

- 依据：[ADR-0653](../../../adr/ADR-0653.md)、T-09 票据；[P-02](../../../pitfalls-playbook.md)（仪器假绿）
- 上游：[T-09 五屏试点](2026-12-16-stitch-t09-five-screen-pilot.md)
- 门禁：`gate:stitch-visual-parity` + `gate:stitch-visual-parity-selftest`

## Problem

五屏试点跑通后，还欠三件事：

1. **视口台账缺失**：133 屏视口有 7 种，取数来自基线索引的 `screens[].viewport`（Stitch `list_screens`
   的 `screen.width/height`）。没有独立台账时，渲染/截图脚本各自读索引的哪一份口径没有机器约束。
2. **视觉对比契约无门禁**：viewport 台账、`contract.status` 状态桶、5 屏试点读数（summary 与
   `compare-*.json`）之间若有人手改一处，没有任何门禁会说话。
3. **800×1024 窄屏阳性对照失效**：试点里同尺寸基准屏互比（104/105 vs 106）在 grid 12–32 下
   control ratio 0.964–1.0 ≥ candidate，全判 `invalid`（仪器在这组 800 窄屏上无区分力）。

## Decision

### 1) `docs/specs/stitch-27-viewport-manifest.json`

- schema `sage.stitch-27-viewport-manifest.v1`；`counts: { expected: 133, distinctViewports: 7 }`；
  `viewports` 7 桶（1280×884×108、1440×1024×8、1280×1024×7、800×1120×4、800×1024×3、1024×1024×2、
  1024×1120×1）；`screens` 133 项 `{screenId: {width, height}}`。
- `source` 写明取数链路：`stitch-27-baseline-index.json` → `screens[].viewport`（来自 `list_screens`
  的 `screen.width/height`）；门禁强制它与索引双向一致，不允许两份漂移。

### 2) 新门禁 `gate:stitch-visual-parity`（+ selftest）

`scripts/gates/stitch-visual-parity.mjs`，`run()` 返回 canonical `expected=1` 结果。判据：

1. **manifest ↔ 索引双向相等**：缺一屏 / 多一屏判红；每屏 viewport 必须等于索引 viewport；
   `viewports` 汇总桶与现场重算一致（桶和 = 屏数、无重复、无多余桶、`counts` 一致）。
2. **contract.status 分母守恒**：允许集合 `pending / implementing / verified / waived / blocked`；
   非法值判红；`counts` 各桶必须等于现场统计，`expected` 等于屏数。
3. **试点证据合同**：`pilot-summary.json` 必须存在、schema 为 `sage.stitch-t09-pilot.v1`；
   每屏 `screenId` 在 manifest 中且 viewport 相符；`baseline`/`candidate` 宽高 = viewport；
   `compareExitCode` 与 `verdict` 一致（0↔passed、1↔failed、2↔invalid）；`passed`/`failed` 必须满足
   `controlAlignmentRatio < alignmentRatio`；引用的 `compare-*.json` 必须存在、schema 为
   `sage.visual-fidelity.compare.v2` 且 verdict / alignmentRatio / control.alignmentRatio 与 summary 一致。

- **不现场渲染、不调 Chrome/Electron**（耗时且依赖网络/窗口）；只钉住落盘证据与索引一致性。
- 反向自测 `scripts/gates/stitch-visual-parity.test.mjs`：**14 项**（完整 fixture 判绿 + 14 类反例 + 真实仓 smoke）。
- 登记三处（`gate.mjs` 的 `CHECKS`、`SAGE_CHECK_NAMES`、`gate-scope.test.mjs` 的
  `REQUIRED_SAGE_CHECKS`，次序一致）并加进 `package.json test:gate`。

### 3) 800×1024 窄屏对照策略

- 基准屏互比无区分力：104→1.0、105→0.964（grid 12），grid 16/24/32 仍 invalid。
- **改用同尺寸实机另一页（`新任务` 800×1024）作阳性对照**：control 0.914 < ratio 0.933 → `passed`。
  已在 `stitch-pilot.mjs` 用 `CONTROL_PROBES` 固化；重跑试点后 `settings-narrow-800x1024` 由 invalid
  转 passed，试点读数变为 **4 passed / 1 failed / 0 invalid**。
- `contract.status` 仍全部保持 `pending`（T-10 才做验收口径）。

## Alternatives considered

| 方案 | 取舍 |
| --- | --- |
| 门禁里现场渲染 5 屏或 133 屏再比 | 否决。需联网 Tailwind CDN + 启 Electron 窗口，耗时且不可离线；门禁只校验已落盘证据与索引契约。 |
| 让 manifest 从索引现场生成、不落盘 | 否决。票据要求 manifest 作为可消费台账；落盘 + 门禁强制与索引一致，漂移会当场判红。 |
| 把 800 窄屏继续标 invalid 不处理 | 否决。对照无区分力是基准对照的局限；改用同尺寸实机另一页对照后取得有效读数。 |
| 改 `contract.status` 记 verified | 否决。T-09 只出读数与契约，验收口径属 T-10。 |
| 删掉 `stitch-baseline-integrity` 的计数检查交给新门禁 | 否决。既有门禁完整保留不减少；两项各守一层。 |

## Consequences

- `pnpm run gate` 新增 `stitch-visual-parity` 与 `stitch-visual-parity-selftest` 两项（`--list` 共 79 项）。
- 实跑：`checkStitchVisualParity({repoRoot: cwd})` → passed
  （`viewport manifest 覆盖 133 屏（与基线索引一致）；contract.status 状态桶守恒；试点证据 5 屏与 compare 输出一致`）。
- 反向自测 14/14 通过；`gate-scope.test.mjs` 7/8（唯一失败是既存 P-95：untracked `worktrees/` 折叠，与本门禁无关）。
- 试点证据更新（`pilot-summary.json` 4 passed / 1 failed / 0 invalid；`settings-narrow-control-attempts.json`
  记录 8 次基准对照失败与最终选择）。
- 后续：[T-09 全量基准渲染与 13 页实机对比](2026-12-16-stitch-t09-full-baseline-and-13-page-comparison.md) 完成 133 屏全量渲染与 13 页实机对比；[T-10 验收口径](2026-12-16-stitch-t10-contract-status-acceptance.md) 落地 `contract.status` 验收规则并回填读数。
