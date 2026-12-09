---
title: BC-19 独立云商务路由与网站登录引导
doc_type: note
module: sage-shell
topic: bc19-cloud-route-and-account-guidance
status: draft
created: 2026-12-09
updated: 2026-12-09
owner: self
source: human+ai
---

# BC-19 独立云商务路由与网站登录引导

- 决策：[ADR-0649](../../../adr/ADR-0649.md)
- 票据：[BC-19](../../../plans/2026-12-07-backend-closure-knowledge-rag-tickets.md)

## Problem

既有 `/.sage/billing` 是本机估算接口，享有 device-local 身份豁免。云商务读取不能使用这个权限类别。切片 A 的 main 客户端尚未由路由消费。

## Decision

- 新增 `/.sage/cloud-commerce`，独立 personal-cloud 分类。原 billing GET/POST 不变。
- GET 只接受六个资源及适用的 offset/orderId。POST 只接受固定 `open-website` 动作，不接受 URL、token 或账号选择器。
- main 在通用 freshness gate 之前捕获请求 lease/root；服务调用前后检查可信 caller、frame、lease/root。service 独立 ensureFresh，读取结束再校验。
- 请求期间 lease 变化，包括合法 refresh，返回 `cloud-session-stale`。刷新不回滚。用户显式重读以捕获新 lease。不自动重试。
- 注销立即取消在途云读取。响应不得跨主体或根代次进入 UI。
- API origin 与 website origin 均由 main 显式注入。website 只接受公网 HTTPS origin 根路径。packaged 无条件拒绝配置。不从 audience 推导 URL。
- “仅 staging”是本次操作授权范围，不是代码 DNS 白名单。代码不硬编码服务地址，也不使用无法证明环境的字符串开关。
- 个人资料页独立云账号区域。未绑定时引导同一账号完成网站登录，再显式重读。失败不自动打开浏览器。不创建账号。

## Alternatives considered

- 沿用本机 billing query 分支：拒绝，路由级身份豁免与云权限不一致。
- 合法刷新后将新 lease 写回旧 provider：拒绝，会削弱注销与同主体重新登录的迟到响应隔离。
- renderer 提交网站 URL：拒绝，固定动作只消费 main 配置。

## Consequences

- 首次过期会话读取可能完成刷新后显示“登录状态已更新”。用户需要显式重读。这是本切片的保守体验限制。
- 服务端拒绝码保持切片 A 的精确校验与原样透传。
- 发票、支付方式、退款仍不开放。
- BC-19 保持 blocked，生产与真实登录业务验收未完成。

## Verification

- 在 `apps/sage-shell` 执行 `node scripts/test.mjs run test/cloud-commerce-client.spec.ts test/cloud-commerce-session-service.spec.ts test/cloud-commerce-routes.spec.ts test/billing-routes.spec.ts test/bootstrap-routes.spec.ts test/identity-session-manager.spec.ts test/identity-route-gate.spec.ts test/route-authority-matrix.spec.ts test/product-app/cloud-account-section.spec.tsx test/product-app/desktop-settings-profile.spec.tsx`：10 文件、124 项通过，退出码 0。
- 随后 `pnpm run typecheck` 退出码 0。
- Red：新服务与 UI 模块未实现时对应套件加载失败；独立云路由测试初跑 23 项中 22 项返回 404。
- 组装回归发现存量 vault mock 没有 sessionLease，已改为缺失时仅云路径 fail closed；上述组合已覆盖修复。
- 定向治理检查 `adr-index`、`adr-note-links`、`adr-agent-records`、`docs-link-integrity`、`sage-route-authority`、`sage-appservice-import-firewall`、`sage-architecture-rules` 全部通过；通过 `checksForScope('sage')` 逐项调用真实 `run()`，退出码 0。首次 ADR 索引缺新行判红，补索引后复跑通过。
- `node --test scripts/gates/sage-route-authority.test.mjs scripts/gates/sage-appservice-import-firewall.test.mjs`：80 项通过，退出码 0。反例覆盖云路由身份豁免、权限类别漂移、读取与网站动作后置 admission 缺失、跨层实现导入。
- `git diff --check` 退出码 0。
- 尚未运行本切片 `gate:full`、真实 GUI 与真实 token 联调。当前 fixture 不能证明真实 staging 账号、订单或刷新读取。
