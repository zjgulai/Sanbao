---
title: Stitch 133 份 HTML 全集并集建模、单总控 ADR 组织与 Wave D 遗留 UI 清零门禁
doc_type: architecture
module: architecture
topic: stitch-133-canonical-superset-and-evolution-governance
status: stable
created: 2026-12-13
updated: 2026-12-13
owner: self
source: human+ai
---

# 决策记录：Stitch 133 份 HTML 全集并集建模、总控 ADR 组织与遗留 UI 清零治理

- 决策：[ADR-0658](../../../adr/ADR-0658.md)
- 依据：`five_ui_md/`（133 份 HTML 结构化摘要、Sanbao 仓库基线、Design 规范、Engineering Spec、Contract Matrix）
- 关联：[ADR-0652](../../../adr/ADR-0652.md)、[ADR-0653](../../../adr/ADR-0653.md)、[ADR-0657](../../../adr/ADR-0657.md)

## Problem

在基于 Stitch 2.7 推进桌面端全面演进时，存在三处核心边界争议：
1. **真源裁决范围**：部分声音主张仅以 `prototype_sageos_1280_840` 全景交互原型为底。经对压缩包 270 个条目精确盘点，全景原型仅包含 19 个交互 Route，包内其余 112 份独立切片蕴含了不可替代的业务终态、高危风控状态机与窄窗断点。
2. **文档治理架构**：是否每个 Wave 签发一份 ADR 产生割裂规范。
3. **遗留代码生命周期**：如何平衡分波次秒级回退与最终合入时的「零死代码」要求。

## Decision

1. **D1（全集并集建模）**：以 3 份 MD 规范与 133 份 HTML 全集为唯一并集真源，划分为 C0~C5 6 个 MECE 资产簇，独立切片状态全量补齐全景原型缺失项。
2. **D2（单总控 ADR 治理）**：签发单份总控 ADR（ADR-0658）统领不变量；Spec 与 Ticket 矩阵以 `five_ui_md/sageos_screen_to_code_contract_matrix.md`（122 屏 / 27 票）为唯一权威索引。
3. **D3（两阶段回退与清零）**：Wave A~C 保留受控双轨切换点，Wave D 设立专属「Legacy UI 清零门禁票据」彻底物理删除未引用旧组件与样式。
4. **D4（契约分母对齐）**：将 `docs/specs/2026-12-12-stitch-27-surface-contract.json` 画板数更新为 133。

## Alternatives considered

- 仅以全景原型为基准：丢失 112 份独立切片真实状态，否决。
- 每个 Wave 签发子 ADR：导致状态机与门禁规则跨版本漂移，否决。
- 早期直接删除旧 UI：丧失故障快速回退能力，否决。
