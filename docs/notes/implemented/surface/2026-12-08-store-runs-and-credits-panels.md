---
title: 进行中挂 Store 运行与账号与设置 Sage Credits
doc_type: surface
module: sage-shell
topic: store-runs-and-credits-panels
status: stable
created: 2026-12-08
updated: 2026-12-08
owner: self
source: human+ai
---

# 进行中挂 Store 运行（D5.5）与账号与设置 Sage Credits（D5.6）

- 日期：2026-12-08
- 状态：implemented
- 来源：D5.5、D5.6（D5.1–D5.3 已接通 `/.sage/store`，D5.4 已有会话内运行卡片）

## Problem

在会话里或网站上发起 Store 运行后，App 的「进行中」完全看不到它：运行中、排队中、待验收、申诉中都没有入口，用户只能回网站查。「账号与设置」里也没有 credits 余额与本期用量，充值只能自己记网址。PRD 6.2（`SageStore_PRD_v1.6_2026-12-04.md:651,653`）要求运行进「进行中」、余额与用量进「账号与设置」。

## Decision

1. 渲染层新增 `extensions/store-activity-client.ts`：只经 `/.sage/store` 读（runs 列表、funding、usage），逐字段解析，不 import appservice 层。runs 与 credits 各是一个按计费账户缓存的快照（useSyncExternalStore），账户切换才重读，手动「刷新 / 重试」强制重读；两份读取（funding + usage）必须都成功，半个答案按不可用处理，不显示看似合理的数字。
2. 「进行中」页在事项列表之上加「工作流运行」区（`extensions/store-runs-panel.tsx`，挂在 `ui/page-secondary-views.tsx` 的 进行中 分支）。留在区内的判定与 PRD「验收或申诉期结束后任务离开进行中」一致：queued / running、申诉窗口未关（未验收且 appeal_deadline 未过）的 delivered / cancelled、申诉处理中；已验收或窗口已过的运行离开。徽标：排队中（灰）、运行中（绿，取消请求后为「正在取消」灰）、已交付 · 可申诉（橙）、申诉中（橙）、已取消（灰）。
3. 行是只读的：工作流名 + 一行进展（排队提示、已完成 done/total、已扣 X credits · 截止前可验收或申诉、申诉单号、已取消 · 交付 done/total）。动作仍在会话卡片（D5.4）与网站；本批不给行加点击目标，列为待确认。
4. 「账号与设置 › 个人资料」加 Sage Credits 卡（`settings/store-credits-section.tsx`）：余额（funding.available）、本期已用（usage 各工作流 month_charged 合计）、预留中（reserved 合计）、「用量详情」折叠列出各工作流本期与累计。funding 语法必须带 workflow 参数（`appservice/store-contracts.ts:26`），答案是账户级的，故用第一方默认工作流 `content-review` 作探针（`store_web.py:196-212`）。
5. 「去充值」经 `/.sage/external-link` 在系统浏览器打开 `STORE_BILLING_URL`（D5.4 在 `store-run-client.ts:21-24` 定义的 sagegogo.com `billing.html#credits` / `billing-en.html#credits`），与 PRD「充值跳 Sage 计费页」一致；App 不收款、不内嵌支付。
6. 文案放 `copy-catalog.ts` / `copy-catalog-en.ts` 的 `storeRuns`、`storeCredits` 两段，中英键 1:1；错误码只进 `data-reason`。样式进 `extensions/styles-store.ts`，只用 DESIGN.md 字号变量与 6/10/14/999 圆角。

## Alternatives considered

- **把 Store 运行注入 matterList（任务加来源字段）**：E1.8 的完整形态要求主进程事项投影加来源字段、进行中副标题带工作区与工作流名。那要动 `main/matter` 投影与事项行契约，回归面大；本批在页面层加并列的 Store 区，列为后续。
- **侧栏「账号与设置」副行显示「本期已用 N credits」**（PRD 6.2 用量条）：副行现在显示登录状态，换掉会丢登录可见性且影响既有侧栏测试；本批不做，列为待确认。
- **运行失败也留在「进行中」**：失败运行没有申诉窗口、没有可验收物，留在列表只会越积越多；会话卡片已给失败与重试。本批不列入。
- **余额改用官网「我的账单」接口**：桌面 Store 接口只有 funding/usage（`desktop_store.py` 复用网页 Store 处理器）；funding.available 即该账户可用于运行的 credits（个人账户为账户余额，企业成员为席位+共享受限口径），与官网 Sage Credits 同钱包。本批用它并在卡片注明管理入口在官网。

## Consequences

- 「进行中」只读第一页（20 条，按创建时间倒序）；活跃运行几乎都在最新一页，更早的历史运行在网站「运行记录」。
- 余额是企业成员时显示的是「可用于运行的 credits」（受共享上限约束），不是企业池总量；口径与报价卡一致。
- 不做余额不足提醒（PRD 明确不做）；不持久化，每次进页面按缓存账户读一次。
- 新增用例：`test/product-app/desktop-store-activity.spec.tsx`（15 条：运行列表各状态与离开规则、空、加载、读取失败与重试、未登录、刷新重读；余额/本期/预留与用量详情、去充值中英链接、读取失败与重试、未登录、无计费账户、加载、中英键对齐）。
