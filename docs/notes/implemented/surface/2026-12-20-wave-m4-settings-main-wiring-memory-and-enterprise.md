---
title: Wave M4：Layer 6 设置全子页与深色 99 复刻、主进程真接线、记忆闭环及企业去假
doc_type: note
lifecycle: implemented
class: surface
created: 2026-12-20
updated: 2026-12-20
adr: ADR-0695
---

# Wave M4：Layer 6 设置全子页与深色 99 复刻、主进程真接线、记忆闭环及企业去假

关联决策：[ADR-0695](../../../adr/ADR-0695.md)

## Problem

1. `page.tsx` 行数达到 `756L`，后续接线风险逼近 `800L` 红线。
2. Electron 主进程全局唤起热键仍硬编码 `Alt+Space`，生物识别与 15 分钟闲置自动锁屏未以事件驱动方式接入，`model-routing.ts` 未消费 `modelRoutingStrategy` / `stageModelPrefs`。
3. `71` 记忆管理未联动 `A06` 计划卡与 `A08` 交付后新记忆撤回条；`72` 缺少 `⌘2`（`收件`）直达监听。
4. `enterprise-governance-views.tsx` 仍包含 `DEFAULT_MEMBERS` 假成员与伪造额度/交接数据；`69` / `77` / `78` 存在 `safeStorage`、`data-reason` 与未脱敏路径残留。

## Decision

1. 新建 `src/domain/security-display.ts` 与 `ui/desktop-shell-overlays.tsx`、`ui/use-desktop-account-and-lock.ts`，将 `page.tsx` 压降至 `665L`。
2. 新建 `src/main/settings/desktop-security-guards.ts`，在 `commerce-wiring.ts`、`w4-main-wiring.ts` 与 `main/index.ts` 中接入动态 `rebindShortcut`、Touch ID 硬件探针（无头/测试自动降级）和 `powerMonitor` 事件驱动闲置锁屏；在 `model-routing.ts` 新增 `resolveStrategyAwareRouteChain`；在既有 `ReadoutDiagnostics` 载荷挂载可选 `biometricSupported / rootSealSummary / orgPolicySummary / c07AuditRows`（零新增路由，`106/106` 不变）。
3. 重塑 `69–81`、`99`、`A06`（计划卡记忆沿用条）与 `A08`（新 `session-memory-receipt-bar.tsx` 撤回条），彻底删除 `DEFAULT_MEMBERS` 并在 `77` 接入 90 天本地审计筛选与 CSV 导出，接通 `⌘2` 与 `⇧Tab`。
4. 新建 `harness-scenario-presets-m4.ts`（16 剧本）并在 `stitch-v2-screens.ts` 与 `stitch-27-app125-coverage-map.json` 完成 1:1 锚点绑定。

## Alternatives considered

- **渲染层轮询闲置时间**：否决，破坏 `sage-idle-render` `productFrames = 0` 红线。
- **新增审计或锁屏 IPC 路由**：否决，破坏 `106` 路由分母守恒。

## Consequences

- `69–81`、`99`、`106`、`A06/A08` 具备无头 Chrome 几何、交互与脱敏硬断言，`DEFAULT_MEMBERS` 清零。
- 冻结清单 `2026-11-26-billing-accounts-*.json`、`product.json` 与 `DESIGN.md` 保持零字节改动。
