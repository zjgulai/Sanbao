# Store V2 AccessPlan 桌面配对闭环架构记录

- 日期：2026-12-18（2026-12-19 同步 `Sage-Native-soul @ ce84a87` 18 项契约锁）
- 状态：implemented（`AP-T01`～`AP-T04` 全闭环落地，仓根 `contracts-pin.json` 锁定 18 项共享机器契约）
- 决策：[ADR-0687](../../../adr/ADR-0687.md)
- 规范与票据：[to-spec](../../../specs/2026-12-18-store-v2-access-plan-desktop-pairing-spec.md)、[to-tickets](../../../plans/2026-12-18-store-v2-access-plan-desktop-pairing-tickets.md)

## Problem

`Sage-2.0`（Store V2）已交付 `AccessPlan` 冻结签名快照与桌面 Bearer 轨接口（`GET /api/desktop/store/access-plans/<plan_code>`、`POST /api/desktop/store/access-plans/<plan_code>/receipt`）及 `sage://store/access-plan?code=<plan_code>` 唤起约定。但桌面端 `Sanbao`（`apps/sage-shell`）当前缺少 OS `sage://` 协议注册与入参防火墙、主进程 `AccessPlan` 拉取与 `HMAC-SHA256` 验签器、「扩展 → 市场」内的离线引用码导入与跨资源差异确认单、5 类本地资源（工作流、专家、知识中心、扩展、自动化）的整单协调挂载与 7 维门禁（`WP-D08-10`）阻断逻辑，以及 `partial_blocked` 四态回执持久化重试队列。若直接沿用单品市场 `unified-market-board.tsx:113-144` 连发 `preview -> confirm` 的模式或新增未登记 IPC/路由，将破坏零静默装配红线、零 `preload` 沙箱边界与 [ADR-0679](../../../adr/ADR-0679.md) D7 单一云商务通路。

## Decision

按 [ADR-0687](../../../adr/ADR-0687.md) D1–D5 建立桌面配对与跨仓契约锁闭环：

1. **主进程独占协议拦截与拉取核验**：仅放行唯一 `code` 参数匹配 `/^AP-\d{8}-[A-Z0-9]{4,8}$/u` 的 `sage://store/access-plan` URL，零凭据夹带；由 `Electron main` 独占持 Logto OIDC Bearer JWT（`scope=desktop.store`）与个人 `X-Billing-Account` 拉取快照，零客户端硬编码对称密钥，基于 canonical JSON 计算本地 SHA-256 `frozenPlanDigest` 校验 `payload_sha256`、效期、账户归属与确认前 TOCTOU 防篡改（`PLAN_SNAPSHOT_MISMATCH`）。
2. **严禁静默自动装配与零篡改 UI 嵌入**：在既有「扩展 → 市场」工具栏原位嵌入「引用码导入」入口与显式确认抽屉（保持左侧栏「工作 / 资源」一级结构与 Stitch 2.7 Design Tokens 零改动），清晰展示复用 vs 新增组件、权限变化、Credits 预留额度差异与 7 维门禁预检结果；仅当已登录有权用户显式点击确认并提交一次性 `confirmToken` 后才执行挂载，离线降级只读预览强制禁用确认。
3. **安全保留、`partial_blocked` 封锁与四态幂等回执**：分项挂载失败或待重启时保留已就绪安全组件；凡必选 `all` 依赖未 `succeeded` 或 7 维独立布尔门禁未全过，整单锁定 `partial_blocked`、强制自动化 `enabled: false` 并阻断运行派发；经 `$SAGE_ROOT/commerce/access-plan-receipts.v1.json`（`0600`）幂等队列上报 `succeeded | failed | pending | unknown` 四态回执，并在 `ledger-v1.sqlite3` 写入脱敏审计检查点。
4. **复用特权通道与四单正交拆解**：复用 `dsh-app://app/.sage/cloud-commerce` 封闭动作集（零 `preload`、零路由分母扩张），拆分为 `AP-T01`～`AP-T04` 四张可独立过 `pnpm typecheck && pnpm test` 与 `pnpm run gate:strict`（`0 skip`）的原子施工单。
5. **跨仓 18 项 `contracts-pin.json` 锁同步与消费端判据加固**：仓根 `contracts-pin.json` 锁定 `Sage-Native-soul @ ce84a87d3a27a919bbcb6363eb111cf3007d153b` 的 18 份共享契约（上游清单 SHA-256 `7f84f0db2e22ec972acc571a705582e6d23bebf2010f82638aa528ef60ff0262`）；`desktop-store-access-plan.ts` 与消费端单测闭合校验 5 类桌面资源归口桶、不可变 `SeatId`（`MGT-001..003` / `AGT-001..050`）、`gap-*-v*` 挂载阻断（`EXPLICIT_GAP_NOT_MOUNTABLE`）、`partial_blocked` 自动化 `run-now` 硬封锁、`Desktop Bearer v1.1` 账务头策略、`RG-01～RG-07` 双层事项重放及 `sage-deterministic-calculators-v1` / `sage-d04-05-seller-sanitization-v1` Wave 2 前置锁完整性。

## Alternatives considered

- **URL 携带短期拉取 token**：会在 OS URL 路由日志与命令行泄露凭据，被否决。
- **验签通过后静默自动挂载**：剥夺本机授权主体对新增权限、连接范围与预留额度的显式确认权，被否决。
- **新建 `preload` `ipcRenderer` 或 `/.sage/store-access-plan` 路由**：违反 `window.ts` 零 `preload` 契约与 [ADR-0679](../../../adr/ADR-0679.md) D7，被否决。
- **部分失败时全量回滚已就绪安全组件**：破坏幂等恢复体验且对世代级插件造成高昂重复构建代价，被否决。

## Consequences

- `AP-T01`～`AP-T04` 与仓根 18 项 `contracts-pin.json` 同步落地后，桌面端与上游灵魂仓、Store V2 共享同一套黄金夹具与 SHA-256 契约锁，任何上游契约或本机解析漂移均在 `sage-shell-quality` 单测阶段显式判红。
- `ADR-0687` D1–D5 已登记至 `docs/adr/README.md`，并通过 `node scripts/gates/adr-agent-records.mjs --write` 同步派生账本 `docs/adr/decisions.json`，确保 `adr-index`、`adr-note-links` 与 `adr-agent-records` 门禁全绿。
