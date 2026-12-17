---
title: PRD 首批 18 包在 Sage 桌面仓的承接边界与 DEV-00 逐包准入（ADR-0681 决策记录）
doc_type: architecture
module: architecture
topic: prd-first-batch-adoption-in-sage-desktop
status: proposed
created: 2026-12-17
updated: 2026-12-17
owner: self
source: human+ai
---

# 决策记录：PRD 首批 18 包在 Sage 桌面仓的承接边界与 DEV-00 逐包准入

- 决策：[ADR-0681](../../../adr/ADR-0681.md)
- 关联：[ADR-0682](../../../adr/ADR-0682.md)、[第 51 周方案](../../../plans/2026-12-17-sage-week-51-first-batch-and-defect-closure-plan.md)、[to-spec](../../../specs/2026-12-17-sage-first-batch-wave1-kernel-and-scope-spec.md)、[to-ticket](../../../plans/2026-12-17-sage-week-51-execution-tickets.md)
- 输入：用户附件《SageOS依赖产品定位.xlsx》（31 张子表）；PRD 源仓 `Sage-Native-soul` @ `3b25af8`

## Problem

附件把 Sage 下一阶段定为首批 BATCH-01 18 包，并要求逐包通过 DEV-00 六门。附件没有回答三件事：

1. 18 包中哪些落在 Sage 桌面仓，哪些属于 `Sage-2.0` 或 PRD 源仓。
2. DEV-00 的通过证据放在哪里、由谁签认。
3. D-62 的「波 1 / 波 2」是整波屏障还是包级依赖。

同时，逐包核对发现本仓已有部分实现，附件对这些实现的描述有漂移（路由数写 105，实测 106；数据根守卫写未实现，实测已有启动期属主封印校验）。

## Decision

见 [ADR-0681](../../../adr/ADR-0681.md) D1–D6。要点：

- 17 包桌面侧落本仓；WP-ST-DISCOVERY 由 `Sage-2.0` 提供供给事实。
- DEV-00 档案统一放 `docs/evidence/dev-00/`，独立验收李梁签认后才编码。
- 波次按包级依赖执行（待用户确认）。
- SAGE-CORE 来源优先保留；BOS / red 禁抽；D01-06 clean-room。
- 首批不开外部写、扣费、远程运行、发布与真实数据。
- 本仓事实以源码常量为权威；PRD 漂移以反馈清单回写。

## Alternatives considered

| 方案 | 结论 |
| --- | --- |
| 全量 116 包就绪后启动 | 否决：推迟已知 P0 缺陷。 |
| 18 包本周全部编码 | 否决：违反 PRD 启动门。 |
| 整波屏障 | 不推荐：无安全收益；作为 D3 备选交用户裁定。 |
| 本仓复刻 Store 目录 | 否决：与 `ADR-0679` D1/D5 冲突。 |
| 把 PRD 计数同步进本仓 | 否决：P-07。 |

## Consequences

- 本周编码 3 包（D03-01 证据、D03-02 修复、D04-05 反例测试）；其余 Wave-1 包只出 DEV-00 档案。
- 新增 `docs/evidence/dev-00/` 目录。
- D3 若被否决，ADR-0682 的实施推迟。
- 已验证（2026-12-17 本机实测）：本节引用的现有实现位置均经 `rg` 与 `read_file` 复核，见 to-spec §1、§5.1。
- 未验证：PRD 源中 SCN-001～020 的数据冻结版本；`Sage-2.0` 只读目录投影 API 的上线状态。
