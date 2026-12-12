---
title: VOC 第二洞察工作流与方案 A 首发
doc_type: feature
module: store
topic: voc-second-insight-workflow
status: stable
created: 2026-12-12
updated: 2026-12-12
owner: self
source: human+ai
---

# T-W4-09 VOC 第二洞察工作流与方案 A 首发

- 决策：[ADR-0656](../../../adr/ADR-0656.md)
- 票据：`T-W4-09`（`WP19`）
- 交付：VOC 两套方案对比与选定稿、本机 80 条预判脚本、README 同步修订

## Problem

本机未检出 VOC 审计报告与《规划 v1.1》第 8 节原文，`portfolio-planning/` 不存在。
若不先锁定产品形态，采集范围、证据规范、计价单位与内测范围会各自漂移。

## Decision

1. 归属「新品机会与老品改良」第二条洞察工作流；共用 `data_achieve` 与 `证据编号 + URL + 访问日期`。
2. 按每份报告计价。
3. 首发方案 A（单/双竞品快速对比）；方案 B 保留后续，不并轨。
4. 七步链与门槛 ①–⑥ 固定。
5. E7 对外「准备中」，仅内测白名单免扣费。
6. 80 条预判只在本机运行，默认 `sage_evo_v5/private_voc_eval/`，拒绝写入 Git。
7. 只修订本机真实存在的活跃文档；缺失原文登记到总回执。

## Alternatives considered

- 首发 B：采集与证据回溯成本过高，否决。
- A/B 同时上线：验收口径无法分离，否决。
- 按条计价：用户已锁定每份报告，否决。
- 提交 80 条结果：隐私红线，否决。
- 盲建规划原文：制造假事实，否决。

## Consequences

- 方案 A 进入首发实现范围；B 暂不实现、不定价。
- 对外仍「准备中」；白名单免扣费。
- 预判脚本离线自测通过：80 条、72 高把握 / 8 低把握、10 条复核单。
- `README.md` 同步 C1/C2、六层知识归属与 `.xlsx` 单元格 Diff。
- 规划原文、VOC 审计报告与 `portfolio-planning/` 缺失，已在总回执登记。

## Verification

- `python3 sage_evo_v5/tools/voc_predict.py --self-test` → `ok: true, fixture: true, samples: 80, high_confidence: 72, low_confidence: 8, review_items: 10`，退出码 0。
- 未运行：真实 80 条预判（缺原始样本与在线模型 Key）。
- 未运行：真实采集成本、P90 与毛利实测（缺付费采集额度）。
