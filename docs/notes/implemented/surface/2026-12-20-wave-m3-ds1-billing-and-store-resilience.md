---
title: Wave M3：17 张 DS1-* 多计费主体与云端 Store 连接韧性全量复刻
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-20
updated: 2026-12-20
owner: self
source: human+ai
---

# Wave M3：17 张 `DS1-*` 多计费主体与云端 Store 连接韧性全量复刻

## Problem

Wave M2（`07d43b5ad`）合入本地 `main` 后，桌面端尚缺 17 张 `DS1-*` 核心异常与计费主体屏：`desktop-store-client.ts` 将细粒度企业报价阻断码压扁为布尔 `blocked: true`，账户列表缺乏多主体切换/失效回退/零可用态状态机，`workflows-pane.tsx` 与 `store-workflow-section.tsx` 在刷新失败时缺乏保留缓存的韧性分流。

## Decision

本记录对应 [ADR-0694](../../../adr/ADR-0694.md) 的三项决策：

1. **共享领域层状态机**：新增 `apps/sage-shell/src/domain/billing-account-state.ts`，在 `desktop-store-client.ts` 中透传结构化 `block_reason`（支持 `personal_balance_insufficient`、`member_shared_cap_reached`、`member_enterprise_balance_insufficient`、`admin_enterprise_balance_insufficient`、`enterprise_no_shared_seat`）及可选多账户元数据，保持既有 `resolveAccount()` 单测兼容与 `106` 路由零新增。
2. **17 张 `DS1-*` 视图复刻**：新增 `ui/styles-v2-ds1.ts`、`settings/billing-account-modals.tsx` 与 `extensions/store-resilience-views.tsx`，补齐 `DS1-A2..A6c` 账户选择器/引导框/确认框/回退横幅/不可用与零账户整板/`律衡` 三联企业缺额报价卡，以及 `DS1-B1a..B5` 市场断连/断网只读、工作流刷新保留缓存与无缓存整板、登录与内测权限异常、静态骨架 + 12s 超时 `AbortController` 取消与同步失败离线禁写（全部实色 `opacity: 1` 且带 `title`）。
3. **17 专属剧本与阈值校准**：新增 `src/web-harness/harness-scenario-presets-m3.ts`，全量绑定 `stitch-v2-screens.ts` 与 `docs/specs/stitch-27-app125-coverage-map.json`；在 `ADR-0694` 授权下将 `wave-m1-v2-baseline-and-onionskin.spec.ts` 的紧贴体积检查校准为 `<= 3,180,000` B。

## Alternatives considered

- **把 `billing-account-state.ts` 放进 `product/app/desktop/client/`**：否决，会触发 `Wave 70` `main -> desktop` 反向依赖红线。
- **在刷新失败时清空 `StoreWorkflowSection` 已加载态**：否决，改为通过 `probeReadyRef` 保留当前就绪内容并提示内联错误。

## Consequences

- 正面：17 张 `DS1-*` 屏全部拥有专属 `(scenario, page)` 叠图锚点与无头 Chrome 硬断言，两份 `2026-11-26` 冻结清单与 `106` 路由矩阵分母保持零改动。
- 边界：`DS1-*` 实网云端账户切换持久化仍依赖个人云后端下发多主体响应，本机单测与 Web Harness 以同一纯状态机和解析器验证。
