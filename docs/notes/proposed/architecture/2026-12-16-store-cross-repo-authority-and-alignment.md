---
title: Store 跨仓产品权威分工、账户上下文与分波次对齐路线决策记录
doc_type: note
module: architecture
topic: store-cross-repo-authority-and-alignment
status: stable
created: 2026-12-16
updated: 2026-12-16
owner: self
source: human+ai
---

# 决策记录：Store 跨仓产品权威分工、账户上下文与分波次对齐路线

- 决策：[ADR-0679](../../../adr/ADR-0679.md)
- 范围：Sage 桌面仓与 Sage-2.0 网站/账号后端仓之间的 Store 能力边界、账户上下文与接线顺序
- 基线：Sage `897ff48e70b5171616633aff0e6b1c12f26ff368`；Sage-2.0 `87373e971b931ad1e3d68364b81291c89975a985`
- 证据等级：源码 S。本轮未运行测试、未访问 staging 或生产、未产生运行或生产证据。

## Problem

第三方开发者对照桌面仓与一个已不存在的 `feat/store-workflows` 分支，提出一份 App 端 Store 缺口清单，列出目录、用量、充值、开通、上传、取消、验收、补材料、重试九项缺失。桌面仓的回复以「本仓没有对应契约」为依据，把缺口判定为网站侧待确认事项，并建议按文件所有权分工后合并。

只读核实表明这份清单与代码事实不符，且双方都缺同一样东西：产品权威与跨仓契约。

1. **缺口清单的证据边界用错了。** 网站桌面入口 `Sage-2.0/backend/desktop_store.py:74-89` 把 `workflows`/`signups` 交给 `store.py`，其余全部交给 `store_web.dispatch`（`Sage-2.0/backend/store_web.py:301-357`）。目录、需求登记、上传、报价、开始、运行列表、详情、取消、验收、申诉、补材料、重试、用量、资金预占都已在同一个 handler 上实现。桌面仓没有这些契约，只能说明桌面没接。
2. **目录已经是两个事实源，且已漂移。** 网站读 `StoreWorkflow` 表（`Sage-2.0/backend/store.py:74-108`），桌面是本地静态表（`apps/sage-shell/src/product/app/desktop/extensions/store-workflow-catalog.ts:36-184`）。网站 canonical slug 为 `content-review`/`storyboard`/`data-collect`/`viral-remake`，桌面用 `industrial-content-audit`/`product-storyboard`/`external-data-collection`/`viral-video-replication`，靠 `WORKFLOW_SLUG_ALIASES`（`Sage-2.0/backend/store.py:26-31`）对齐。价格已不一致：VOC NPS 桌面 200 credits（`store-workflow-catalog.ts:270`），网站 150（`Sage-2.0/backend/store_catalog.py:164`）。交付物也不一致：桌面 admission 写「分析简报、主题编码表、合规客服话术」（`store-workflow-catalog.ts:43`），网站实际三件是情绪与主题报告、评论明细 CSV、主题编码表 CSV（`Sage-2.0/backend/store_catalog.py:112-113`）。
3. **身份与账户上下文断裂，且方向相反。** Store 强制 `desktop.store` scope（`Sage-2.0/backend/desktop_store.py:30-35`），本仓跨仓契约只声明 `desktop.commerce.read`（`docs/specs/2026-11-25-account-identity-contract.md:106`）。Store 按 `X-Billing-Account` 选 Membership，可落到企业账户（`Sage-2.0/backend/desktop_store.py:46-61`）；`/api/desktop/billing` 固定推导个人账户（`Sage-2.0/backend/desktop_billing.py:23-27`）；桌面 Store client 静默取第一个 owner 账户，否则取第一个（`apps/sage-shell/src/main/commerce/desktop-store-client.ts:335-343`）。三者叠加会出现「余额显示个人、运行扣企业」与「看得到余额却无法运行」。
4. **桌面 parser 裁剪掉了产品事实。** 网站 `runs` 返回 `next_offset`、`counts`、`role`、`scope`（`Sage-2.0/backend/store_web.py:200-202`），桌面只取 `items`（`apps/sage-shell/src/main/commerce/desktop-store-client.ts:347-379`），路由合同还不接受 offset（`apps/sage-shell/src/appservice/cloud-commerce-contracts.ts:16`）。`can_cancel`/`can_accept`/`can_appeal`、`accepted_at`、`appeal`、`refunded`、`unit_rows` 全部未接。
5. **产品表面被拆散，且存在确定性失败。** 「进行中」只读本地 `matterList`（`apps/sage-shell/src/product/app/desktop/ui/page-secondary-views.tsx:309-320`）；成果库读取依赖本地产物成功（`apps/sage-shell/src/product/app/desktop/matter/matter-partition-page.tsx:350-359`）；列表 parser 遇任一非 `delivered` run 即整份失败（`apps/sage-shell/src/product/app/desktop/extensions/store-run-client.ts:104-127`），而该读取同时充当连通性探针（`store-workflow-section.tsx:63-69`）。会话无 Store 卡片（`apps/sage-shell/src/product/app/desktop/session/session-card-registry.tsx:137-210`）。额度页读本机 `DesktopUsage`（`apps/sage-shell/src/product/app/desktop/settings/usage-billing-page.tsx:242-305`），主进程已有云端 `credits` 解析却无消费者。
6. **网站侧确有真实缺陷，不能归为「接线缺口」。** 重试只回传 `category` 与文件，结构化工作流会因输入缺失再次失败（`Sage-2.0/backend/store_web.py:236-244`）；终态结算异常写入 `settle_error` 后 `sync_due` 只处理 queued/running，额度长期被占用（`Sage-2.0/backend/store_runs.py:1037-1040,1071-1081`）；草稿复核只有函数没有生产推进入口（`Sage-2.0/backend/store_drafts.py:57-71`）。
7. **旧分支无法复核。** 2026-12-16 在本机 refs、reflog、其他 worktree 与 dangling commit 中均未找到 `feat/store-workflows`。附件所称 22 个冲突文件与三个同名文件内容差异，本机没有可复核来源。

## Decision

采纳 ADR-0679 的 D1–D7：

1. **D1 产品中心**：Sage 负责产品入口、会话卡片、进行中、成果与额度体验；Sage-2.0 负责身份、账户、Credits 账本、目录、报价、运行、交付与申诉事实。桌面不自报业务事实。
2. **D2 账户范围**：首批显式个人账户；账户选择是用户可见且会话稳定的事实；企业入口等账单与 Store 共用同一账户查询能力后再开。
3. **D3 旧分支处置**：仅作能力参考，不直接合并；取得可复核 commit 后按能力清单逐项核对。
4. **D4 首个闭环**：情绪分析先闭合，再做 content-review 上传链；上传链独立切片。
5. **D5 目录真源**：网站 canonical 为唯一权威；桌面静态目录降级为带版本 fallback，由同一契约生成。
6. **D6 实施归属**：两端各设接口 owner，共同维护一份机器可读契约，共同运行 consumer contract 测试，联合验收。
7. **D7 不可动边界**：只保留一条云商务通路；令牌与账户选择权只在 main；本地事实不被云端反写。

## Alternatives considered

- **合并旧 `/.sage/store` 实现并保留双路由**：否决。`/.sage/cloud-commerce` 已在 `apps/sage-shell/src/appservice/route-skeleton.ts:227` 与 `apps/sage-shell/src/main/commerce/cloud-commerce-session-service.ts` 统一身份、租约、根代际与 route authority matrix；另开一条会制造未登记的 authority 路径。
- **网站主导、桌面退化为浏览器壳**：否决。桌面是本地执行与工作面入口，退化会丢掉本地业务与受控执行边界。
- **先按文件所有权分工、各自做完再合并**：否决。小 PR 只能降低代码冲突，不能解决权威冲突；两份目录还会继续漂移。
- **先补目录与余额页面，再统一 scope 与账户**：否决。账户上下文未定就接线会放大串账户与余额错配。
- **桌面自建 Store 后端**：否决。Credits 账本、报价规则与申诉退款已在 Sage-2.0 实现，重建会产生第二套账本。
- **按「双方各做一半」推进剩余五项功能**：否决。剩余项的真实形态是「接线缺口 + 三项后端缺陷 + 一个传输边界缺口」，混合分派会掩盖边界。

## Consequences

- 接线顺序固定为 W0–W5：W0 证据固化，W1 契约与授权与账户，W2 只读产品对齐，W3 情绪分析闭环，W4 上传型工作流，W5 按真实可用性扩展。W1 是硬前置。
- 桌面端承担 W1-4 parser 收口、W2 只读对齐、W3 业务闭环、W4 传输边界扩展；网站端承担 W1-1 scope、W1-2 账户查询、W1-3 契约共同维护、W1-5 三项缺陷修复、W5 价格与执行器补齐。
- 每项能力必须分别标注「已实现 / 已接线 / 已在 staging 验证 / 已在生产验证」。源码存在不得写成已上线。
- 未核实项保持未核实：旧分支真实内容、staging 与生产的 `desktop.store` scope 与 0023 迁移状态、线上目录与销售开关、打包产物实际注入的 scopes、真实 token 下的联调结果。
- 本记录不授权部署、发布或生产写入。

## W1-1 设计补充（2026-12-16）

W0-4 只读核对确认：生产 Logto 与打包 `oidc-config.json` 都只有 `desktop.commerce.read`，没有 `desktop.store`；生产 Store 代码与 0023 迁移已上线，但 scope 未绑定。故 W1-1 采用以下兼容边界：

1. `desktop.commerce.read` 保持登录与 refresh 的必需 resource scope。
2. `desktop.store` 由授权请求申请，但作为可选能力；未授予时普通登录、refresh 与个人商务读取不受影响。
3. Store 调用由服务端返回 `403 desktop-token-scope-denied`；Sage 只透传并在产品文案中说明当前账号没有 Store 权限。
4. 发布打包配置必须同时包含两个 resource scope，否则构建中止。

验证：登录与 refresh 的 Store 可选用例先红后绿；Commerce 缺失仍拒绝；打包 scope 校验覆盖缺 Commerce、缺 Store 与写入成功。生产 Logto、staging 镜像、目录上架与销售开关不在本轮写入范围。
