---
title: Sage 账号与身份跨仓契约
doc_type: architecture
module: security
topic: account-identity-contract
status: stable
created: 2026-11-25
updated: 2026-11-26
owner: self
source: human+ai
---

# Sage 账号与身份跨仓契约

- 日期：2026-11-25
- 状态：生效契约（[ADR-0541](../adr/ADR-0541.md) accepted；实施未开始，以 G0–G7 证据为准）
- 适用范围：Sage 产品仓（本仓）与 Sage-2.0 官网/账号后端仓
- 决策依据：[ADR-0541](../adr/ADR-0541.md)、[ADR-0164](../adr/ADR-0164.md)、[ADR-0463](../adr/ADR-0463.md)、[ADR-0462](../adr/ADR-0462.md)
- 决策记录：[ADR-0541 Note](../notes/proposed/architecture/2026-11-25-account-unification-logto.md)
- 单一事实家：本文件。Sage-2.0 只链接，不复述。修改本文件必须先修订 ADR-0541 或新增 ADR。

## 1. 范围

本契约规定：

1. 哪个系统证明「你是谁」。
2. 哪个系统拥有「你的账号、组织成员与计费数据」。
3. 官网与 App 如何各自建立会话。
4. 两侧如何用同一个 subject 找到同一个账号。
5. 绑定、注销、撤销、删除如何传播。
6. 哪些数据不得进入长期事实或日志。

本契约**不**规定：

- 套餐、Credits、订单、退款、发票的实现与售卖决策。
- 多用户、团队版、企业组织授权。
- Organization Policy Provider 的远端化。
- App 本地数据同步、按账号分区或账号切换。
- 支付渠道、短信/邮件模板内容与营销文案。

上述事项各自需要 ADR。不得借本契约把它们一并上线。

## 2. 权威矩阵

后续桌面复用升级见[ADR-0542](../adr/ADR-0542.md)及[规格](2026-11-26-billing-accounts-desktop-reuse-spec.md)：新增个人商务适配与跨主体禁止自动接管的目标边界；不改变本契约的IdP、Token和本地授权权威。完整多账号分区、云业务同步和售卖批准仍不在账号统一范围。具体数据根归属设计见[ADR-0543](../adr/ADR-0543.md)与[正式规格](2026-11-26-sage-root-ownership-spec.md)；该签认不证明守卫已经实现。

| 事实 | 唯一权威 | 明确不拥有 |
| --- | --- | --- |
| 外部主体认证、凭证、MFA、会话 | 自建 Logto | 账号 UUID、组织角色、计费权益 |
| 账号 UUID、账号状态 | Django `BillingAccount` | 登录凭证、token |
| 商务成员、角色、席位、订单、订阅、Credits、发票 | Django `BillingAccount` / `Membership` / commerce | App 产品授权 |
| App 产品授权（membership / role / grant） | App 本地 `organization-policy.json` | 登录、凭证、商务成员 |
| App 本地业务数据 | 本机 `$SAGE_ROOT` | 账号身份、计费权益 |
| 条款正文与版本 | 官网法律页 | 用户同意记录 |
| 用户同意记录 | Django | 条款正文 |

规则：

- 身份权威与账号权威分离。Logto 证明 `(issuer, subject)`；Django 决定该 subject 对应哪个账号。
- 组织授权与商务成员分离。Logto organization claim 不得授予 App 角色；Django `Membership` 不得直接成为产品授权。
- 账号统一不等于数据统一。App 本地数据继续留在设备。

## 3. 标识与账号模型

### 3.1 外部身份

- `issuer`：`https://auth.sagegogo.com/oidc`。必须逐字比较，禁止前缀或近似匹配。
- `subject`：Logto user ID。绑定后是唯一登录键；不得用邮箱、手机、显示名或 tenant 声称代替。
- `(issuer, subject)` 唯一。一个 subject 只能映射一个 Django user；一个 Django user 可以有多条外部身份，但同一 issuer 下必须先合并为一个 Logto user。

### 3.2 账号

- 账号 UUID：Django `BillingAccount.id`。
- 个人账号：`kind=personal`，`personal_owner` 指向 Django user。每个用户只有一个个人账号；它承载个人身份与个人订阅。
- 商务账号：`kind=business`，通过 `Membership` 关联用户与角色。商务账号不替代个人账号，也不成为登录身份。
- App 与服务端交换账号时只使用 `BillingAccount.id`，不使用 Django user pk 作为公开账号 ID。返回账号时必须同时给出 `kind` 与当前用户的 `role`；禁止把商务账号当个人身份，也禁止把个人账号当商务成员事实。

### 3.3 映射表

新增 Django 模型 `ExternalIdentity`：

| 字段 | 规则 |
| --- | --- |
| `issuer` | 必填；当前固定为唯一 issuer |
| `subject` | 必填；Logto user ID |
| `user` | 必填；FK 到 Django user，`PROTECT` 或明确删除传播 |
| `linked_at` | 必填；UTC |
| 唯一约束 | `(issuer, subject)` |
| 索引 | `user` |

`ExternalIdentity` 是凭证映射表，不是业务事实表。禁止把它的字段复制到订单、订阅、审计事件、BusinessMatter、AuthorityEvidence、日志、artifact 或导出。它承担 ADR-0164 中可删除 identity vault 的角色：只服务登录映射与删除传播，不是长期业务事实，也不得被当作授权证据。

## 4. OIDC 客户端与端点

| 对象 | 值 |
| --- | --- |
| Issuer | `https://auth.sagegogo.com/oidc` |
| 官网 client | `sage-web`，Traditional Web，confidential |
| 官网回调 | `https://sagegogo.com/api/auth/oidc/callback` |
| 官网登出回调 | `https://sagegogo.com/` |
| App client | `sage-desktop`，Native，public + PKCE |
| App 回调 | `http://127.0.0.1:3000/callback` |
| API resource | `https://api.sagegogo.com` |
| 官网 Scopes | `openid profile email phone`；不使用 `offline_access` |
| App Scopes | `openid profile offline_access`；organization scope 可选，且只作提示 |
| Desktop resource scope | `desktop.commerce.read`（必需；BR-52 在 API resource 登记并授权给 `sage-desktop`；BR-19 资源服务器只接受该 scope）；`desktop.store`（可选；Store 运行权限，见 [ADR-0679](../adr/ADR-0679.md)） |

规则：

- 官网与 App 是两个 client，共用一个 tenant 与用户池。
- 官网只把 `email_verified=true` 的 email 与 `phone_number_verified=true` 的 phone 作为绑定键；未验证标识不能绑定。
- 官网不请求 refresh token；App 的 refresh token 规则见下。
- App 不得持有 client secret，不得使用 embedded WebView。
- 官网 secret 只存在于 Django 服务端，不进入浏览器、日志或仓库。
- 授权请求必须带 `state`、`nonce` 与 PKCE S256（App）；官网按 confidential client 规则执行，仍建议 PKCE。
- 需要 refresh token 的授权请求必须同时带 `prompt=consent` 与 `offline_access`。只带 `offline_access` 不会签发 refresh token（Logto 1.46 实测）。
- 回调必须逐项校验 `iss`、`aud`、签名、`exp`、`nonce`、`state` 与一次性消费。
- 发现文档、JWKS、token 响应必须有大小上限与超时；未知 key、近似 issuer、宽松 redirect 一律 fail closed。

## 5. Token 与会话

### 5.1 App

- ID token 与 access token 只驻留 Electron main 内存；refresh token 只驻留 main-owned 存储。renderer、Host、插件、日志、artifact 不得接触。
- 调 Django 使用 access token，`aud` 必须等于 API resource。禁止把 ID token 当 API token。
- 请求由 main 发起。不使用 Django session，不使用 cookie，不需要 CORS。
- 登出必须撤销 refresh token 并清空本地会话；撤销失败时仍清空本地凭证，并显示 signed-out / unavailable。
- 账号删除、refresh 拒绝、issuer 不匹配、audience 不匹配、会话被替换时，立即废弃运行时授权快照与投影读账本。

### 5.2 官网

- 回调成功后调用 Django `login()` 建立 session。session cookie 必须 HttpOnly、Secure、SameSite=Lax；状态变更请求必须校验 CSRF。
- 官网 session 只证明本站会话，不是 App 的 token，也不得被 App 读取。
- 登出清 Django session，并调用 Logto end session / revocation。任一步失败都必须清除本地 session。
- 账号切换、改密、注销、角色变更必须使旧 session 失效。

### 5.3 Django 资源服务器

对 `/api/desktop/*`：

- 必须校验 `iss`、`aud`、签名、`exp`、`nbf`（如存在）与 scope。
- 必须用缓存 JWKS；kid 未知时刷新一次；仍未知则拒绝。
- 不得接受 cookie、session、query token 或 body token。
- 不得把原始 token 写入日志、审计或响应。
- 无有效 token、账号 disabled、subject 无映射、映射歧义时一律 fail closed。
- BR-19 的资源服务器实现读取 `SAGE_DESKTOP_OIDC_ISSUER`、`SAGE_DESKTOP_OIDC_JWKS_URI`、`SAGE_DESKTOP_OIDC_AUDIENCE`（默认 `https://api.sagegogo.com`）、`SAGE_DESKTOP_OIDC_CLIENT_ID`（默认 `sage-desktop`）与 `SAGE_DESKTOP_OIDC_SCOPE`（默认 `desktop.commerce.read`）。issuer/JWKS 的实际登记与测试用户授权由 BR-52 在隔离 IdP 完成；本契约不授权修改生产 Logto。Store 运行端点另由 `SAGE_DESKTOP_STORE_SCOPE`（默认 `desktop.store`）校验；`desktop.store` 是可选能力，缺少它只拒绝 Store 调用，不得阻断登录或个人商务读取（[ADR-0679](../adr/ADR-0679.md)）。
- 最小账户读取为 `GET /api/desktop/account`，只返回 Django 用户 id、displayName 与 email；余额、订阅、订单与用量读取归 BR-20。
- BR-20 只读资源：`GET /api/desktop/billing`、`/orders`、`/orders/<id>`、`/subscriptions`、`/usage`。订单与用量用 `offset`/`next_offset` 分页；金额为整数最小货币单位并带 `CNY`；来源标 `django-commerce`。任何请求参数都不能替代身份选择账户；空列表与未建档拒绝分开。

## 6. 绑定与生命周期

### 6.1 首次登录

1. 按 `(issuer, subject)` 查 `ExternalIdentity`。
2. 命中：加载对应 Django user 与个人/激活账号。
3. 未命中：
   - 只允许用**已验证**邮箱或手机匹配存量用户。
   - 唯一匹配：创建 `ExternalIdentity` 并绑定。
   - 零匹配：创建 Django user 与个人 `BillingAccount`，再创建映射。
   - 多重匹配、未验证标识、账号已删除或 disabled：fail closed，转人工，不自动合并。
4. 不得用显示名、tenant domain、group claim、头像或设备 ID 绑定。

### 6.2 绑定后

- `(issuer, subject)` 是唯一键。不得在后续登录中按邮箱重新绑定。
- 邮箱或手机变化只更新 Logto 用户与 Django 资料，不改变映射。
- 一个 Logto user 可以持有邮箱、手机、Google 等身份；这些身份在 Logto 内合并。禁止为同一人创建多个 Django user。
- 已有重复账号的合并必须人工执行并留审计；不得用登录路径自动合并。

### 6.3 登出、撤销、删除

| 事件 | 必须发生 |
| --- | --- |
| App 登出 | 撤销 refresh token；清空 main vault；清空运行时授权与投影读账本 |
| 官网登出 | 清 Django session；登出 Logto；清除相关 cookie |
| 改密 / 撤销 | 撤销 refresh token；使旧 session 与旧 authority snapshot 失效 |
| 账号删除 | 删除 Logto user；撤销会话与 token；删除 `ExternalIdentity`；按法务规则处理 Django 计费数据；本地数据不回收 |
| Logto 用户删除 | 下次请求无映射 → fail closed；不得按邮箱复活旧账号 |

删除传播必须覆盖：Django session、`ExternalIdentity`、Logto session/token、官网缓存、审计索引。App 本地 `$SAGE_ROOT` 不在云端删除射程，必须在产品文案中说明。

## 7. 授权边界

- Logto 的 `organization_data` / organization claim 只作候选查找线索。禁止直接生成 App `roleRef`、grant、`membership` 或 `organizationId`。
- App 授权继续由本地 `organization-policy.json` 与 Identity / Policy Resolver 求值；每次受保护效果重新求值，fail closed。
- Django `Membership` 只证明官网计费账号内的商务角色，不证明 App 产品授权。
- 未来若引入远端 Organization Policy Provider，必须另立 ADR，定义新鲜度、缓存、撤销与离线语义；不得把 Logto claim 或 Django Membership 直接代授。

## 8. 数据治理

- `ExternalIdentity` 只存最小字段；不存 token、claims 全量、邮箱、手机、显示名或原始 provider 响应。
- 原始 subject 不得进入 BusinessMatter 事件、AuthorityEvidence、审计事件、日志、artifact、导出或备份目录以外的分析面。
- 条款同意版本与时间由 Django 记录；正文以官网法律页为唯一来源。App 只显示链接与版本，不内置第二份正文。
- 账号删除、导出、保留期与 legal hold 按 ADR-0164 的数据分类执行；`ExternalIdentity` 随账号删除传播。
- 日志与错误响应不得包含 token、cookie、refresh token、完整 claims 或可重放 assertion。

## 9. 失败语义

| 失败 | 结果 |
| --- | --- |
| Logto discovery / JWKS 不可达 | 登录与受保护 API fail closed；不得用缓存 assertion 执行写入 |
| ID token 校验失败 | 登录失败；具名错误码；不建 session、不建映射 |
| `(issuer, subject)` 无映射 | API 拒绝；不得回退到邮箱匹配 |
| 映射多重匹配 | fail closed；转人工；不得自动选一个 |
| 账号 disabled / 删除中 | 拒绝登录与 API；清理本地会话 |
| 撤销失败 | 本地凭证仍立即清除；显示 signed-out / unavailable |
| token 过期且 refresh 失败 | 清会话；具名失败码；不得静默降级为本地身份执行受保护效果 |

## 10. 迁移与兼容

- 迁移分 G0–G7，定义见 ADR-0541 D9。
- G7 前保留旧官网登录入口、`LoginIdentity` 与密码哈希，作为回退。
- 旧账号导入优先保留 Django user UUID 作为 Logto 自定义 user ID；Cloud 不支持自定义 ID，故本项目默认自建。
- PBKDF2 导入必须用测试账号验证 Django base64 → Logto hex 的转换；失败时退回「验证邮箱后改密」，不得把明文password写入日志或工单。
- 旧 Logto 验收 tenant（`dk7z03.logto.app`）不得作为生产 issuer。生产必须有独立 tenant / 实例与独立数据。
- 未完成 G6 前，不得删除旧认证路径、旧映射或旧密码哈希。

## 11. 验证门禁

每个阶段必须有真实命令输出；未跑写「未运行」。

| 阶段 | 最低证据 |
| --- | --- |
| G1 | Logto 登录页可开；管理台仅内网可达；DB 备份与 KEK 托管演练 |
| G2 | 测试账号导入后可登录；错误密码被拒；哈希转换有正负例 |
| G3 | 腾讯短信、SES 邮件、Google 各一次真实送达；失败有告警；未打通项保持关闭 |
| G4 | 官网新用户、存量用户、歧义用户、未验证邮箱四条路径全绿；旧登录开关可回退 |
| G5 | App 登录、刷新、登出撤销、token 过期、audience 错误、issuer 错误全绿 |
| G6 | 生产备份、回滚开关、观察窗、监控与告警就绪；账号删除端到端通过 |
| G7 | 旧登录入口关闭不少于一个观察窗；旧哈希删除前有备份与批准记录 |

## 12. 变更控制

- 本契约是唯一规范面；Sage-2.0 只链接。
- 修改 issuer、client、redirect、audience、绑定规则、授权边界、删除传播或数据字段，必须先修订 ADR-0541 或新增 ADR。
- 契约与实现的漂移由后续门禁校验；在门禁落地前，任何「已统一」声明必须附本契约链接与 G0–G7 的阶段证据。
