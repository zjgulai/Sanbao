---
title: BR-67/68 实现切片：canonical 数据根识别与进程内消费者接入
doc_type: architecture
module: security
topic: root-identity-and-consumers
status: implemented
created: 2026-12-03
updated: 2026-12-03
owner: self
source: human+ai
---

# BR-67/68 实现切片：canonical 数据根识别与进程内消费者接入

- 对应决策：[ADR-0543](../../../adr/ADR-0543.md)
- 决策依据：[归属设计](../../../specs/2026-11-26-sage-root-ownership-spec.md)
- 票据：[根归属票据](../../../plans/2026-11-26-sage-root-ownership-tickets.md) BR-67、BR-68
- 授权：用户 2026-12-03 签认 BR-61 §3b 展开并授权 BR-67–78 实施，先从 BR-67/68 开始

## Problem

BR-66 的隔离诊断确认：读守卫本身可行，但根识别只有 `canonicalProtectedRoots(formalRoot)` 单根，且各消费者各自判断。BR-67 要求一份共享的 canonical 根集合与形状分类；BR-68 要求把已登记的进程内消费者接入同一集合，拒绝必须具名，不能静默变空。

同时，旧记录把专家窗口超时归因于 `ctx.fs` 守卫，但探针不启动 Host、Host 启动期读 profile 走 `node:fs`，该归因未证实。本次实现不以“缩小保护集合”作为修复。

## Decision

1. 新增 `apps/sage-shell/src/profile/root-identity.ts`：
   - `canonicalRootOf`、`isUnderRoot`、`collectProtectedRoots`、`classifyDataRoot`。
   - 分类只依据证据：配置的 formal root、配置的 trial root、有效 trial marker、非空目录＝`legacy-unbound`；空目录＝`ordinary`。
   - 身份无法确立（不可读、非目录、marker 无效、canonical 不可解析）一律 `migration-required`，不按目录名猜。
2. 受保护根集合只由 `collectProtectedRoots({ formalRoot: paths.root })` 派生一次（`src/main/index.ts`），传给消费者；不另建常量。
3. BR-68 首批接入三个具名消费者：
   - `workspace-adoption`：对集合内每个根做 canonical realpath 后复用既有 `overlapsDataRoot`；任一根不可解析即 `workspace-root-unavailable`（fail closed）。
   - `artifacts.observe`：clue canonicalize 后落在受保护根内 → `{ state: 'refused', code: 'artifact-source-protected' }`，不读、不静默丢。
   - `inbox-provider-file`：channelId 必须是单一安全段，且 drop 目录须在 `inbox/drop` 之下，否则 `inbox-drop-path-invalid`。
4. 既有 `canonicalProtectedRoots` / `overlapsDataRoot` 保持原职责；`root-identity` 在其上提供集合与分类，不复制判定逻辑。

## Alternatives considered

- **新增第三套路径归属判定**：否决。`overlapsDataRoot`（双向重叠、词法、caller 补 realpath）与 `isUnderRoot`（canonical 子树）职责不同，但都属于同一事实的两种视角；再写一套会制造第二个家（ADR-0009 / P-07）。
- **按目录名或路径前缀识别旧根**：否决。BR-67 明确禁止；无法确立时只能 `migration-required`。
- **把 profile/harness home 从保护集合排除以规避旧窗口回归**：否决。旧归因未证实，且缩小集合违反用户裁决与停止条件。
- **在 `artifacts` 静默跳过受保护 clue**：否决。静默跳过与“没有文件”在读数上同形（P-02）。

## Consequences

- 正面：根分类与集合有单一实现；三个消费者行为可测、拒绝码具名；workspace 采纳对 trial/legacy 根同样生效。
- 代价：`workspace-adoption` 的 ports 新增可选 `protectedRoots`；未传时保持单根旧行为，调用方需在装配处显式传入共享集合。
- 未覆盖：`artifact-preview` 与 `preview-window` 的实际读取仍经 Host bridge，其守卫依赖 Host 侧 `ctx.fs`（BR-66 实施票）；BR-68 的组合 E2E 与 `gate` 尚未运行，票状态不因本 Note 翻 green。
- 验证：`root-identity` 6/6；`workspace-adoption`、`inbox-provider-file`、`artifacts` 定向 53/53（含新增拒绝用例）；`tsc --noEmit` 通过。全量门禁与组合 E2E 未运行。
