---
title: Wave F3：云端五路商务账本真消费、多计费主体持久化与回退韧性及 Store 报价/取消/验收/申诉核心闭环
doc_type: architecture
module: sage-shell
topic: wave-f3-cloud-ledger-billing-accounts-and-store-lifecycle
status: accepted
created: 2026-12-21
updated: 2026-12-21
owner: self
source: human+ai
---

- 关联 ADR：[ADR-0700](../../../adr/ADR-0700.md)
- 日期：2026-12-21

## Problem

在完成 Wave M3 的 17 张 `DS1-*` 计费与连接韧性视图复刻（[ADR-0694](../../../adr/ADR-0694.md)）以及 Wave F2 主会话执行与幂等闭环（[ADR-0699](../../../adr/ADR-0699.md)）后，桌面端与 `Sage-2.0` 云端商务及 Store 生产链路之间仍存在三组阻碍端到端真机履约的断点：

1. **云端五路商务账本上下文断裂、严格 DTO 拒收与限流/重定向脆弱性（`TKT-F3-01` / `B-01` P0）**：桌面端访问 `/api/desktop/{billing,subscriptions,usage,orders,orders/<uuid>}` 五路账本端点时未端到端透传 `X-Billing-Account` 请求头，导致多账户场景下账单、订阅、用量与订单查询无法按当前选中计费主体对齐；客户端 DTO 解析对云端新增的 `account_context` 等演进字段采取脆弱 `exact()` 整包拒绝，易因服务端前向兼容扩字段而假断连；遭遇 HTTP `429`（`Retry-After`）限流时缺少已缓存余额快照保留与无缓存 `'—'` 诚实占位（存在误渲染假 `0` 余额的风险）；当配置指向 `https://store.sagegogo.com` 时，REST 请求跨子域触发 `301` 重定向会导致 `Authorization` / `X-Billing-Account` 请求头或 POST 请求体丢失；`A13` 与 `25b` 界面尚未消费五路真实云端账本读数。
2. **多计费主体选择未持久化、企业账户失效缺自动回退通知且动态目录/需求登记/官网深链未闭环（`TKT-F3-02` / `B-06` P1）**：`DS1-A2..A5c`、`A13`、`25` 与 `A05` 之间的多计费主体选择（`activeBillingAccountId`、`initialAccountConfirmed`）缺少跨重启持久化，且部分过滤逻辑误按 `kind === 'personal'` 剔除企业账户；已选企业账户被停用或过期时缺乏自动回退至个人账户并弹出 `[知道了]` 可关闭 `fallbackNotice` 的闭环；Store 工作流目录尚未以 `GET /api/desktop/store/workflows` 动态真源配合本地磁盘快照缓存驱动 `DS1-B2a` / `DS1-B2b`；筹备中工作流的 `[登记需求]` 尚未打通 `POST /api/desktop/store/signups` 与 `store-signups.v1` 在线/离线幂等队列；`open-website` 企业与 Store 跳转分区白名单及失败显式报错亦需收口。
3. **Store 通用报价键集、运行中取消部分结算、交付验收锁窗与千字申诉三态时间线未闭合（`TKT-F3-03` / `B-07` P1 核心）**：`store-quote` 需从单一工作流泛化至 `user-sentiment-analysis`、`content-review` 及动态目录工作流，同时严格遵守 `Sage-2.0` `store_web.py` 允许载荷键白名单（传未知键会触发 `400 INVALID_REQUEST`；`/api/desktop/store/files` 多部分图片上传拆归 Wave F4 `TKT-F4-02`）；运行中取消 `/cancel`（`A07b` 部分交付结算与未审预占额度释放）、交付验收 `/accept`（`A08 / 55` 确认验收并关闭申诉窗口 `can_appeal: false`），以及 `A09 / A10b` `1000` 字申诉上限与三态时间线（`appealing / appeal_approved / appeal_rejected`）尚未端到端打通。

## Decision

1. **五路云商务账本 `X-Billing-Account` 全透传、前向兼容解析、`429` 限流保态与 REST Origin 归一化（`TKT-F3-01` / `D1`）**：
   - 在 `/api/desktop/billing`、`/api/desktop/subscriptions`、`/api/desktop/usage`、`/api/desktop/orders` 与 `/api/desktop/orders/<uuid>` 五路桌面商务账本端点及账户绑定的 Store 请求上统一携带当前激活的 `X-Billing-Account`。
   - 将客户端响应 DTO 解析由脆弱 `exact()` 拒绝升级为前向兼容结构化解析，原生接纳 `account_context` 与服务端增量字段，确保契约演进不中断既有桌面版本。
   - 对 HTTP `429`（解析 `Retry-After`）实施限流韧性保护：优先保留最近一次有效余额快照，无缓存时统一渲染 `'—'`，严禁把限流或未取数伪造为 `0` 余额。
   - 对桌面商务与 Store REST 基地址执行 `https://store.sagegogo.com` → `https://sagegogo.com` Origin 归一化（保留 `127.0.0.1` / `localhost` 本地回环测试地址不变，且不改动独立 `/mcp/v1` 端点契约），根除 `301` 跨源重定向丢头/丢体；将 `A13` 与 `25b` 接通真实云端账本消费。
2. **多计费主体持久化与失效回退、动态工作流目录磁盘快照、`[登记需求]` 幂等台账及受控外链白名单（`TKT-F3-02` / `D2`）**：
   - 持久化多计费主体状态（`activeBillingAccountId`、`initialAccountConfirmed`），完整保留企业/团队与个人账户供 `DS1-A2..A5c`、`A13`、`25` 与 `A05` 一致消费；当所选企业账户停用、过期或移出时，自动回退至可用个人账户并持久化待确认的 `fallbackNotice`，直至用户点击 `[知道了]` 显式消警。
   - 以 `GET /api/desktop/store/workflows` 作为 Store 工作流目录动态真源（对齐 [ADR-0679](../../../adr/ADR-0679.md) D5），落盘本地快照缓存以支撑 `DS1-B2a` / `DS1-B2b` 离线与弱网降级展示。
   - 接通筹备中工作流 `[登记需求]`：在线调用 `POST /api/desktop/store/signups`（`{ workflow, notify: true }`），并结合本地 `store-signups.v1` 幂等台账支持离线排队与重连去重同步。
   - 扩展 `open-website` 受控分区白名单覆盖 `enterprise-*`、`billing-credits` 与 `store-apply`（成功返回 `200 { state: 'opened' }`），并在跳转失败时向界面显式浮出错误反馈，杜绝静默吞错。
3. **通用 `store-quote` 严格键集、`A07b` 取消部分结算、`A08 / 55` 验收关窗与 `A09 / A10b` 千字申诉三态（`TKT-F3-03` / `D3`）**：
   - 泛化 `store-quote` 支持 `user-sentiment-analysis`、`content-review` 与动态目录工作流报价请求，出站载荷严格裁剪至 `Sage-2.0` `store_web.py` 允许键集合以避免 `400 INVALID_REQUEST`；明确将 `/api/desktop/store/files` `multipart/form-data` 二进制图片上传留归 Wave F4 `TKT-F4-02` 独立切片（遵循 [ADR-0679](../../../adr/ADR-0679.md) D4）。
   - 接通运行中 `/cancel`（`A07b`），如实消费并展示已交付份数、实扣额度与释放的未审预占额度（hold release）。
   - 接通交付 `/accept`（`A08 / 55`），确认验收后即时同步 `can_appeal: false` 关闭申诉入口。
   - 接通 `/appeal`（`A09 / A10b`），实施 `<= 1000` 字符硬上限（实时 `N / 1000` 计数，选 `'其他'` 时强制要求非空说明）并完整投影 `appealing`、`appeal_approved` 与 `appeal_rejected` 三态申诉时间线。
4. **路由权威守恒、冻结清单、行数与包体积预算红线（`D4`）**：
   - 严守 `106/106` `sage-route-authority` 路由分母守恒（零新增 IPC 或 `/.sage/*` HTTP 路由），完整保留 `cloud-commerce-session-service.ts` 既有外链调用、4 处 `deps.rootEligibility.admit(root.generation)` 根代际准入与 4 处 `if (!sameLease(lease)` 租约世代守卫。
   - 保持两份冻结清单 `docs/specs/2026-11-26-billing-accounts-*.json`、`packaging-sage/product.json` 与 `apps/sage-shell/DESIGN.md` 零字节改动（对齐 [ADR-0542](../../../adr/ADR-0542.md)）。
   - 严守文件行数预算：`apps/sage-shell/src/main/index.ts <= 1,460L`、`client-readout-parsers.ts <= 620L`，新增非生成源文件一律 `<= 1,000L`；遵守 `D-78` 净室红线（零受限源术语、零真实商品编码、零本机用户绝对路径）。
   - 维持 `wave-m1` 的 `desktop-bundle.js` 回归阈值授权上限 `<= 3,240,000 B`（大幅低于 `3.60 MB` / `3,600,000 B` 正式硬顶）。

## Alternatives considered

- **为多账户切换、动态目录、需求登记与申诉单独新增 `/.sage/store/*` 或 `/.sage/billing/*` 端点**：否决。违反 [ADR-0679](../../../adr/ADR-0679.md) D7 单一云商务通路原则并破坏 `106/106` 路由权威矩阵守恒；在既有 `/.sage/cloud-commerce` 受控 `resource` / `action` 信封内演进即可完整承载且复用同一根代际与登录租约守卫。
- **保留客户端 DTO `exact()` 未知键硬拒绝并在每次 `Sage-2.0` 扩字段时强锁双端同步发版**：否决。云端增补 `account_context` 等只读上下文字段属正常前向兼容演进，`exact()` 会把合法响应打成解析失败并造成桌面假离线。
- **HTTP `429` 限流或尚未取数时将余额兜底为 `0`**：否决。把限流或未知状态渲染成 `0` 会误导用户认为额度耗尽（违背诚实状态投影原则），必须保留上次有效快照或在无快照时显示 `'—'`。
- **在 Wave F3 内顺带塞入 `/api/desktop/store/files` 多部分二进制图片上传**：否决。二进制上传涉及 `multipart/form-data` 内容类型、体积上限与传输解析边界扩展，按 [ADR-0679](../../../adr/ADR-0679.md) D4 与波次切分须在 Wave F4 `TKT-F4-02` 独立闭合。

## Consequences

- 正面：五路桌面商务账本与 Store 核心生命周期统一绑定 `X-Billing-Account`，消除跨子域 `301` 丢头、`429` 假零余额与 `exact()` 拒收；多计费主体持久化、企业失效自动回退 `[知道了]` 通知、动态工作流目录缓存、`[登记需求]` 在线/离线幂等队列以及通用报价/取消部分结算/验收关窗/千字三态申诉形成端到端真实闭环。
- 边界与约束：`106/106` 路由分母、`cloud-commerce-session-service.ts` 根代际与租约守卫、`2026-11-26` 冻结清单、`src/main/index.ts <= 1,460L`、`client-readout-parsers.ts <= 620L`、`D-78` 净室红线及 `desktop-bundle.js <= 3,240,000 B` 回归预算完整保持；`/api/desktop/store/files` 多部分上传留归 Wave F4 `TKT-F4-02`。
- 后续动作：由 [ADR-0700](../../../adr/ADR-0700.md) 登记机器可读决策账本，并在四路切片合入集成工作区后通过跨仓契约对账与全量门禁复核验收。
