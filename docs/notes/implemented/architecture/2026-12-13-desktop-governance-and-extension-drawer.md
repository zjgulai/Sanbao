---
title: 独立桌面治理域、受控云端治理路由与 A16 扩展包抽屉
doc_type: architecture
module: desktop-governance
topic: desktop-governance-boundary-and-extension-drawer
status: stable
created: 2026-12-13
updated: 2026-12-13
owner: self
source: human+ai
---

# T-W7-01 / T-W7-02 / T-W7-03 决策记录：桌面治理边界与扩展包抽屉

- 决策：[ADR-0657](../../../adr/ADR-0657.md)
- 票据：`T-W7-01`、`T-W7-02`、`T-W7-03`；封板补记 `T-W8-01`
- 范围：`Sage-2.0` 后端治理域、`Sage` 受控云传输与壳层抽屉

## Problem

Wave 7 同时改了三处边界，但每处只有实现，没有可引用的决策：

1. `Sage-2.0` 的 `workbench` 有 12 个迁移与 16 个上游独有提交。治理模型若挂进
   `workbench`，本地分支的迁移谱系会与上游基线相撞。
2. `Sage` 已有 `/.sage/cloud-commerce` 受控传输与 CB1 路由矩阵。治理操作若另开路由，
   会多一条未经审查的出站面。
3. A16/A16b 扩展包抽屉的宽度、扩展点顺序、计数语义与禁用表达只存在于代码里。

## Decision

1. `desktop_governance` 独立 app，自有迁移；依赖只到 `backend.0022_store_drafts` 与
   `AUTH_USER_MODEL`。
2. 6 个治理 operation 复用 `/.sage/cloud-commerce`；CB1 矩阵只追加 operation。
3. `ConnectorConnection` 唯一键 `(account, connector_type, external_account_id)`；
   三轴状态分离。
4. 6 层知识库 scope 服务端交集；无权资源不返回原文；预览走服务端范围校验。
5. `operationId` 单步 `retry`；`unknown_timeout` 只核对不重建。
6. A16 抽屉 `min(400px, 100% - 24px)`；5 扩展点稳定顺序；`null` 与 `0` 不混用；
   内置包实色禁用；市场包影响面 + 三态回执。
7. A3 门禁扩展到技能展示名称、SOP 目录标题/简介与预设模板可见字段；技术键与 `sop`
   原文保持白名单。

## Alternatives considered

- 治理模型挂进 `workbench`：迁移谱系相撞，否决。
- 治理另开云路由：绕开 CB1 审查，否决。
- scope 只在渲染层过滤：无权原文先到客户端，否决。
- 抽屉宽度自适应：挤掉主画板，违背 A16 规范，否决。
- 用 `opacity` 表达内置包禁用：违背 Craft v2.7，否决。
- 扫描 `sop` 执行方法原文：会误杀技能执行步骤，否决。

## Consequences

- `Sage-2.0` 治理面可独立迁移与测试，`workbench` 保持上游谱系。
- 治理与 Store 共用同一条受控传输；新增操作只追加矩阵条目。
- A3 门禁覆盖到技能目录与预设模板；7 条真实命中已改写，生成资产零命中。
- 治理测试必须与 Store/情绪分析/草稿律衡测试同库合跑，交叉污染由总回归发现。
