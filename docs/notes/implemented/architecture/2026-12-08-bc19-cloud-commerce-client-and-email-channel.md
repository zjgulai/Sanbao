---
title: BC-19 云端商务客户端传输层与邮件投递通道记录
doc_type: note
module: sage-shell
topic: bc19-cloud-commerce-client-and-email-channel
status: stable
created: 2026-12-08
updated: 2026-12-08
owner: self
source: human+ai
---

# BC-19 云端商务客户端传输层与邮件投递通道记录

- 日期：2026-12-08
- 决策：[ADR-0647](../../../adr/ADR-0647.md)
- 关联：[账号身份跨仓契约](../../../specs/2026-11-25-account-identity-contract.md)、[BC 票据](../../../plans/2026-12-07-backend-closure-knowledge-rag-tickets.md)

## Problem

`BC-19` 需云端商务读取与邮件通知通道。公网实测（2026-12-08，`curl`）：`auth.sagegogo.com/oidc/.well-known/openid-configuration` 返回 `200`；`api.sagegogo.com/api/desktop/account` 6 秒连接超时；`sagegogo.com/api/desktop/account` 与随机不存在路径 `/api/nonexistent-route-probe-404` 均返回同一网页会话 `AUTH_REQUIRED`，说明桌面资源路由未部署。邮件 `notification-delivery.ts` 此前无 `email` 适配位。

## Decision

1. 新增 [cloud-commerce-client.ts](../../../../apps/sage-shell/src/main/commerce/cloud-commerce-client.ts)：令牌仅 main 持有，`Authorization` 头发送，`credentials: 'omit'`；复用 `validateMarketHttpsUrl` 的 SSRF 判定；10 秒超时、256 KiB 上限；请求前后比对根代次，变更返回 `cloud-generation-stale`；拒绝码为封闭集合，`403` 按服务端 `error.code` 映射 `desktop-account-not-linked` / `desktop-account-not-provisioned`。
2. 扩展 [notification-delivery.ts](../../../../apps/sage-shell/src/main/notification/notification-delivery.ts)：可选 `email` 端口，按 `${category}Email` 偏好键与勿扰规则投递；端口抛错被隔离。
3. 不接线路由、不开闸：路由矩阵保持 99 条，`FEATURE_GATES` 保持 `cloud-pending`。

## Alternatives considered

- **现在翻转 `billing.cloud-quota` 为 `wired`**：否决。资源服务器不可达，属宣称未验证能力。
- **按原型字段硬编码订单 DTO**：否决。字段形状未对照 S2 源码，只校验已文档化不变量。

## Consequences

- 新增 [cloud-commerce-client.spec.ts](../../../../apps/sage-shell/test/cloud-commerce-client.spec.ts)（10 项）与 [email-delivery.spec.ts](../../../../apps/sage-shell/test/email-delivery.spec.ts)（4 项）；Red 基线：邮件通道 2 项失败、客户端模块缺失；Green：14/14，`pnpm -C apps/sage-shell run typecheck` 退出码 0。
- **未验证（unconfirmed）**：对真实资源服务器的联调、订单条目字段形状、真实邮件中继、`FEATURE_GATES` 开闸。确认方式：资源服务器上线后用隔离 Native 登录取得 `desktop.commerce.read` token 逐端点实测。
- 本批新增传输层暂无生产调用方，需后继卡接线，否则属死代码。
