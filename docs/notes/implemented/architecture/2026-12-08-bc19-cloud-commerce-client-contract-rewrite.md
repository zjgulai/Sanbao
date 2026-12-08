---
title: BC-19 云端商务客户端按 staging 实测契约重写记录
doc_type: note
module: sage-shell
topic: bc19-cloud-commerce-client-contract-rewrite
status: stable
created: 2026-12-08
updated: 2026-12-08
owner: self
source: human+ai
---

# BC-19 云端商务客户端按 staging 实测契约重写记录

- 日期：2026-12-08
- 决策：[ADR-0648](../../../adr/ADR-0648.md)（取代 [ADR-0647](../../../adr/ADR-0647.md) D1/D3）
- 关联：[账号身份跨仓契约](../../../specs/2026-11-25-account-identity-contract.md)、[BC 票据](../../../plans/2026-12-07-backend-closure-knowledge-rag-tickets.md)
- 外部契约：Sage-2.0 分支 `feat/logto-connectors-g3`，`drafts/restricted-deploy/desktop-bearer-contract.md`（`ecd08b8`）

## Problem

[ADR-0647](../../../adr/ADR-0647.md) 推送到 `origin/main`（`23901a346`）的客户端按未核对的形状写成。契约核对发现：账号 `id` 是字符串且被 `account{}` 包裹；失败信封是 `{"state":"refused","code"}`；订单键名是 `amount_minor` 等 11 个键；拒绝码有 20 个。另有地址误判：`api.*.sagegogo.com` 无 DNS，仅是 `aud` 字符串。

## Decision

1. 重写 [cloud-commerce-client.ts](../../../../apps/sage-shell/src/main/commerce/cloud-commerce-client.ts)：六个只读端点、精确键集校验、20 码封闭表绑定 HTTP 状态、`cloud-route-missing` 命名、无重试、根代次防串号。
2. 新增 `resolveCloudCommerceBaseUrl` 与登记 `SAGE_CLOUD_COMMERCE_BASE_URL`（[env-registry.ts](../../../../apps/sage-shell/src/base/env-registry.ts)）：打包版无基址。
3. 订单与支付金额按整数，退款与余额金额按字符串（见下方核对证据）。

## Alternatives considered

- 同时接受字符串与整数：否决，放宽校验会掩盖契约与服务不一致。
- 以契约文字为准强制字符串：否决，与 S2 源码和用户裁决（整数）不符。

## Consequences

### 核对证据（2026-12-08，只读）

- 无 token 的 staging 请求：`GET /api/desktop/{account,billing,orders,usage,subscriptions}` 均返回 `401 {"state": "refused", "code": "desktop-bearer-required"}`；`POST /api/desktop/orders` 返回 `405 desktop-method-not-allowed`；`Bearer abc.def.ghi` 返回 `401 desktop-token-malformed`。首轮 `usage` 与 `subscriptions` 各被连接重置一次，重试得到预期 401。
- `dig +short api.staging.sagegogo.com` 与 `api.sagegogo.com` 无记录；`staging.sagegogo.com` 与 `auth.staging.sagegogo.com` 解析到 `81.68.192.59`。
- 发现文档返回 `authorization_endpoint=https://auth.staging.sagegogo.com/oidc/auth`、`token_endpoint=…/oidc/token`、`revocation_endpoint=…/oidc/token/revocation`，与契约一致。

### 契约与源码不符（已报告用户）

契约第 5 节写"金额一律整数分字符串"。源码：

- `backend/commerce/billing.py` `_order_dict`：`"amount_minor": order.amount_minor`。
- `backend/commerce/billing.py` `order_detail`：`payments[].amount_minor` 为 `fact.amount_minor`。
- `backend/commerce/models.py`：所有 `amount_minor` 均为 `PositiveBigIntegerField`。
- `backend/desktop_billing.py` `_read`：透传，不转字符串。
- 反例：`_credit_refund_dict` 用 `str(item.amount_minor)`，余额 `_text(...)`，所以退款与余额是字符串。

没有 token 与订单，未取得真实原始返回体。用户裁决：订单金额按整数。

### 验证

- [cloud-commerce-client.spec.ts](../../../../apps/sage-shell/test/cloud-commerce-client.spec.ts) 26 项，与 [email-delivery.spec.ts](../../../../apps/sage-shell/test/email-delivery.spec.ts) 4 项共 30 项通过；`pnpm -C apps/sage-shell run typecheck` 退出码 0。Red 基线：重写后首次运行 15 项失败。
- 令牌不外泄由既有测试覆盖：`token-vault-persistence.spec.ts` 断言磁盘无 refresh token 明文，`token-vault.spec.ts` 断言快照与身份会话不含 refresh token。本批新增测试断言拒绝结果不含 access token。

### 未验证（unconfirmed）

- 带真实 token 的已登录读取、refresh 轮换、`desktop-account-not-linked` 的真实表现。确认方式：用户在开发版以 staging 配置登录，令牌只由本机进程使用，不贴入对话。
- `renewal` 与 `snapshot` 的内部形状（契约未给），按不透明对象处理。
- `seat_quantity`、`plan_code`、`billing_cycle` 允许 `null`，依据 `_order_dict` 的 `snapshot.get(...)`。
- 切片 B（路由与引导界面）未做。

### 最终本地复验（2026-12-09）

- 初次全量门禁发现客户端 helper `readEnvelope` 与持久化规范原语重名；已改为 `readCommerceEnvelope`，架构检查与 34 项自测通过。
- 随后多次默认全量门禁在不同存量测试上失败，失败时伴随高机器负载；负载是相关观测，未证明为唯一根因。未放宽断言、超时或默认并发配置。
- 正确 Electron 运行时下，独立完整单测为 477 个文件通过，4754 项通过、1 项跳过。曾误用系统 Node 单跑存储测试而触发 pinned-runtime 拒绝；该次不计产品回归证据。
- 全部 Electron 用例使用 Vitest 单 worker 参数诊断：10 个文件通过，44 项通过、1 项跳过；该诊断结果不替代默认门禁。
- 最终未修改配置的 `pnpm run gate:full` 退出码 0：63/63，expected=964、discovered=964、checked=964、skipped=0、failed=0。`sage-release-worktree-clean` 不在本次 full 模式覆盖范围；eval replay 缺 captured run，report-only 跳过，不计通过。
- 未执行真实 token 联调、生产写入或生产部署。切片 B 尚未执行。
