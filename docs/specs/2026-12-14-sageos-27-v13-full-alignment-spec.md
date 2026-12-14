---
title: SageOS 2.7 × 单期全量规划 v1.3 增量对齐与四象限收官全栈技术规格书（to-spec）
doc_type: architecture
module: sage-shell
topic: sageos-27-v13-full-alignment-spec
status: proposed
created: 2026-12-14
updated: 2026-12-14
owner: self
source: human+ai
---

# SageOS 2.7 × 单期全量规划 v1.3 增量对齐与四象限收官全栈技术规格书（to-spec）

- **受控决策**：[ADR-0659](../adr/ADR-0659.md)（[Note](../notes/proposed/architecture/2026-12-14-sageos-27-v13-mece-reconciliation-and-wave-s7.md)）
- **总控方案**：[Master Plan](../plans/2026-12-14-sageos-27-v13-mece-master-plan.md)
- **执行票据**：[Wave S7 Tickets](../plans/2026-12-14-sageos-27-v13-wave-s7-execution-tickets.md)
- **代码基线**：`apps/sage-shell`（HEAD `cabde9709`；DSH `0.2.2-rc.5` 只 pin 不改；`packaging-sage/product.json` `0.2.6 / build 1` 不可改；`desktop-bundle.js <= 3,600,000` 字节）

---

## §1 唯一《经营场景对应表》数据契约（`src/domain/business-scenarios-catalog.ts`）

### 1.1 模块纯度与分层约束
- 落盘路径：`apps/sage-shell/src/domain/business-scenarios-catalog.ts`。
- 严格遵守 `ADR-0652 D3.2`：**零 `node:*` / `electron` / `react` 导入**，允许仅 type-import 同层 `evo-registry.js` 或纯类型定义。
- 严格遵循 `WP29.7 / X15`：所有工作流目录、首页模板、专家详情、知识中心及任务标签必须引用本模块导出的 `BusinessScenarioId` 与 `subScenarioId`（细分标识），禁止私自硬编码字符串或擅改第 3 类名称。

### 1.2 核心类型签名

```typescript
export type PlatformTag = 'general' | 'shopify' | 'amazon' | 'tiktok_shop' | 'multi_platform'

export type BusinessScenarioId =
  | 'market_entry_listing'
  | 'product_opportunity_improvement'
  | 'store_growth_promotions'
  | 'customer_service_quality'
  | 'replenishment_sourcing_fulfillment'
  | 'business_review_finance'
  | 'brand_building'
  | 'content_social_media'
  | 'repeat_customers_membership'
  | 'going_global_readiness_policy'

export interface BusinessScenarioCategory {
  readonly id: BusinessScenarioId
  readonly displayOrder: number
  readonly nameZh: string
  readonly nameEn: string
  readonly shortNameEn: string
  readonly leadExpertIds: readonly string[]
  readonly collabExpertIds: readonly string[]
}

export interface BusinessFocusArea {
  readonly subId: string                 // 例如 '1.1'..'10.2', 'SH1'..'SH4', 'AM1'..'AM2', 'TT1'..'TT5', 'MP1'..'MP4'
  readonly scenarioId: BusinessScenarioId
  readonly nameZh: string
  readonly nameEn: string
  readonly platform: PlatformTag
  readonly taskCount: number             // 对应表声明工作数（合计 117 项）
  readonly leadExpertId: string
  readonly storeWorkflowSlugs: readonly string[]
}
```

> **卖家 UI 显示规则（`WP13.5 / Q1 / C4`）**：`subId` 与 `displayOrder` 仅作内部主键与排序依据，**严禁在卖家可见 JSX 文本节点中渲染 `1.1`、`SH1`、`SCN-*` 等内部编号**。

### 1.3 10 类经营场景标准定稿清单（对齐 `规划 v1.3 §7.1–7.2`）

| 排序 | `id` | 中文定稿名（卖家可见） | 英文全名（`nameEn`） | 卡片短名（`shortNameEn`） | 细分数 | 工作数 | 牵头专家 ID | Store 绑定工作流 |
| :---: | :--- | :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| 1 | `market_entry_listing` | **新市场进入与上架** | Market entry & listing | Market entry & listing | 9（含平台 5） | 26 | `AGT-024`, `AGT-022`, `AGT-023` | `industrial-content-audit` |
| 2 | `product_opportunity_improvement` | **新品机会与老品改良** | Product opportunities & improvement | Product opportunities | 4（含平台 0） | 8 | `AGT-006`, `AGT-008` | `user-sentiment-analysis`, `external-data-collection`, `voc-opportunity-insight`, `voc-nps-estimation` |
| 3 | `store_growth_promotions` | **店铺增长与促销** | Store growth & promotions | Growth & promotions | 7（含平台 2） | 17 | `AGT-021`, `AGT-023` | `ad-diagnosis` |
| 4 | `customer_service_quality` | **客服、售后与质量事件** | Customer service, returns & quality issues | Service & quality | 7（含平台 2） | 17 | `AGT-037`, `AGT-036` | —（专家对话） |
| 5 | `replenishment_sourcing_fulfillment` | **补货、采购与履约** | Replenishment, sourcing & fulfillment | Replenishment & fulfillment | 5（含平台 2） | 9 | `AGT-016` | —（专家对话） |
| 6 | `business_review_finance` | **经营复盘与财务** | Business review & finance | Review & finance | 4（含平台 1） | 8 | `AGT-003` | —（专家对话） |
| 7 | `brand_building` | **品牌建设** | Brand building | Brand building | 4（含平台 0） | 9 | `AGT-029` | —（专家对话） |
| 8 | `content_social_media` | **内容与社媒** | Content & social media | Content & social | 5（含平台 2） | 11 | `AGT-030`, `AGT-031` | `product-storyboard`, `viral-video-replication` |
| 9 | `repeat_customers_membership` | **老客复购与会员** | Repeat customers & membership | Retention & membership | 4（含平台 0） | 8 | `AGT-034` | —（专家对话） |
| 10 | `going_global_readiness_policy` | **出海准备与政策** | Going global: readiness & policy | Readiness & policy | 3（含平台 1） | 4 | `AGT-024` | —（专家对话） |

### 1.4 52 个细分完整目录（37 通用 + 15 平台专属）

| 类目 | 细分（`subId` · 中文 · 英文 · `platform` · 牵头专家） |
| :--- | :--- |
| **1. 新市场进入与上架 (9)** | `1.1` 进入判断 (`Market entry assessment`, `general`, `AGT-024`) · `1.2` 开店建站 (`Store setup`, `general`, `AGT-022`) · `1.3` 商品上新 (`New launches`, `general`, `AGT-022`) · `1.4` 上架后看护与变更 (`Post-listing care & changes`, `general`, `AGT-022`) · `SH2` 多市场本地化 (`Multi-market localization`, `shopify`, `AGT-028` 译境) · `SH3` 渠道与 AI 购物同步 (`Channel & AI shopping sync`, `shopify`, `AGT-023`) · `AM1` Listing 与品牌内容 (`Listings & brand content`, `amazon`, `AGT-022`) · `TT1` 开店与冷启动 (`Shop setup & cold start`, `tiktok_shop`, `AGT-024`) · `MP1` 商品资料与价格一致 (`Consistent product data & prices`, `multi_platform`, `AGT-024`) |
| **2. 新品机会与老品改良 (4)** | `2.1` 证据收集与监测 (`Evidence and monitoring`, `general`, `AGT-006`) · `2.2` 竞品与机会判断 (`Competitor & opportunity assessment`, `general`, `AGT-007` 望野) · `2.3` 老品改良 (`Existing product improvement`, `general`, `AGT-008` 拓新) · `2.4` 新品立项 (`New product approval`, `general`, `AGT-009` 定形) |
| **3. 店铺增长与促销 (7)** | `3.1` 冷启动起量 (`Cold-start ramp-up`, `general`, `AGT-021`) · `3.2` 店铺问题与机会发现 (`Store issues & opportunities`, `general`, `AGT-021`) · `3.3` 价格与竞品应对 (`Pricing & competitive response`, `general`, `AGT-026` 衡价) · `3.4` 广告投放监控与复盘 (`Ad monitoring and review`, `general`, `AGT-032` 点火) · `3.5` 促销日历与大促 (`Promotion calendar & major sales`, `general`, `AGT-026` 衡价) · `SH1` 站点转化与陈列 (`Site conversion & merchandising`, `shopify`, `AGT-023`) · `TT4` 投放与平台活动 (`Ads & platform campaigns`, `tiktok_shop`, `AGT-032`) |
| **4. 客服、售后与质量事件 (7)** | `4.1` 评论与差评处理 (`Reviews & negative feedback`, `general`, `AGT-037`) · `4.2` 售前咨询 (`Pre-sales inquiries`, `general`, `AGT-036`) · `4.3` 售后原因与质量事件 (`After-sales causes & quality incidents`, `general`, `AGT-038` 回声) · `4.4` 账号健康 (`Account health`, `general`, `AGT-027` 守店) · `4.5` 售后工单与退换货 (`Tickets, returns & exchanges`, `general`, `AGT-037`) · `SH4` 订单风控与拒付 (`Order risk & chargebacks`, `shopify`, `AGT-023`) · `TT5` 店铺健康与合规 (`Shop health & compliance`, `tiktok_shop`, `AGT-027`) |
| **5. 补货、采购与履约 (5)** | `5.1` 补货与库存 (`Replenishment & inventory`, `general`, `AGT-016`) · `5.2` 采购成本 (`Sourcing costs`, `general`, `AGT-015` 契约) · `5.3` 物流与履约 (`Logistics & fulfillment`, `general`, `AGT-019` 通途) · `AM2` FBA 库存与费用 (`FBA inventory & fees`, `amazon`, `AGT-021`) · `MP2` 库存分配 (`Inventory allocation`, `multi_platform`, `AGT-016`) |
| **6. 经营复盘与财务 (4)** | `6.1` 口径与目标 (`Metrics & targets`, `general`, `AGT-003`) · `6.2` 周期复盘 (`Periodic reviews`, `general`, `AGT-003`) · `6.3` 结算、税务与利润 (`Settlement, tax & profit`, `general`, `AGT-040` 清账) · `MP3` 跨平台复盘 (`Cross-platform review`, `multi_platform`, `AGT-003`) |
| **7. 品牌建设 (4)** | `7.1` 品牌定位与品牌资料 (`Brand positioning & assets`, `general`, `AGT-029`) · `7.2` 品牌声量与认知 (`Brand awareness`, `general`, `AGT-029`) · `7.3` 公关与合作复盘 (`PR & partnership reviews`, `general`, `AGT-029`) · `7.4` 品牌保护 (`Brand protection`, `general`, `AGT-043` 律衡) |
| **8. 内容与社媒 (5)** | `8.1` 社媒与广告素材 (`Social and ad creatives`, `general`, `AGT-030`) · `8.2` 站内内容与邮件 (`On-site content & email`, `general`, `AGT-030`) · `8.3` 达人合作 (`Creator partnerships`, `general`, `AGT-033` 结伴) · `TT2` 达人分销 (`Affiliate creators`, `tiktok_shop`, `AGT-033`) · `TT3` 短视频与直播 (`Short video & live`, `tiktok_shop`, `AGT-031` 绘影) |
| **9. 老客复购与会员 (4)** | `9.1` 客户分层与资产盘点 (`Customer segments & base review`, `general`, `AGT-034`) · `9.2` 复购与流失预警 (`Repeat purchase & churn alerts`, `general`, `AGT-034`) · `9.3` 会员、订阅与权益 (`Membership, subscriptions & perks`, `general`, `AGT-034`) · `9.4` 触达旅程与复购项目 (`Journeys & repeat-purchase programs`, `general`, `AGT-034`) |
| **10. 出海准备与政策 (3)** | `10.1` 出海启动 (`Going-global kickoff`, `general`, `AGT-024`) · `10.2` 政策与关税监测 (`Policy & tariff monitoring`, `general`, `AGT-024`) · `MP4` 新平台开通 (`New platform launch`, `multi_platform`, `AGT-024`) |

> **编码前必核**：落盘 `business-scenarios-catalog.ts` 前须对照 `assets/experts/expert-registry.json` 逐一核验上表 17 位专家别名（如 译境、望野、拓新、定形、衡价、点火、回声、守店、契约、通途、清账、律衡、结伴、绘影 等）与真实 `AGT-*` ID 的 1:1 精确映射，禁止臆造 ID。

### 1.5 既有领域常量同步调整
1. `apps/sage-shell/src/domain/evo-registry.ts`：
   - 将 `STORE_BUSINESS_SCENARIOS` 保留向后兼容字段，更新 `hideEmptyCategories: false`，并引用 `BUSINESS_SCENARIO_CATEGORIES`（长度为 10）替代原空占位 `reason`。
   - 新增 `EXPERT_WORKBENCH_BINDINGS`（只读常量表，登记三大独立工作台 `ad-growth` / `voc-workbench` / `content-review` 与专家 ID、描述、权限声明）。
2. `apps/sage-shell/src/domain/knowledge-access.ts`：
   - `OWNERSHIP_LAYER_LABELS.business_scenario` 由 `'业务场景'` 改为 `'经营场景'`；内部类型键值 `'business_scenario'` 保持不变以保兼容性。

---

## §2 四类对象接入标准与 Store 放行声明守卫（`src/domain/evo-admission.ts`）

对应 `规划 v1.3` `WP20.1–20.6, 20.10`、`WP11.10`、`A18`、`A19` 与 `V27`：

```typescript
export type EvoObjectKind = 'workflow' | 'expert' | 'automation' | 'extension'

export interface StoreReleaseDeclaration {
  readonly objectKind: EvoObjectKind
  readonly objectId: string
  readonly releaseState: 'released' | 'internal_only' | 'preparing' | 'withheld'
  readonly allowedUserRoles?: readonly ('internal_beta' | 'seller')[]
}

export interface WorkflowAdmissionSpec {
  readonly kind: 'workflow'
  readonly slug: string
  readonly title: string
  readonly subScenarioId: string         // WP20.10: 只存细分 ID，类与内部场景从对应表派生
  readonly inputsSchemaVersion: string
  readonly deliverables: readonly string[]
  readonly billingUnit: 'per_report' | 'per_run' | 'free'
  readonly requiredConnectors: readonly string[]
  readonly optionalConnectors: readonly string[]
  readonly leadExpertId: string
  readonly skillIds: readonly string[]
  readonly stepKnowledgeBaseIds: readonly string[] // WP11.10
  readonly minVerificationLevel: 'L0' | 'L1' | 'L2' | 'L3'
}
```

**守卫函数契约**：
1. `validateObjectAdmission(spec, releaseMap, validSubIds)`：
   - 缺失任意必填字段（如工作流无 `subScenarioId` / `leadExpertId` / `deliverables`、自动化非 `workflow_ref` 引用或带单次费用上限）返回 `{ ok: false, code: 'admission-missing-field', field }`。
   - `subScenarioId` 不在 52 细分目录内返回 `{ ok: false, code: 'admission-orphan-subscenario' }`（支撑 `A18` 自动化门禁）。
   - `StoreReleaseDeclaration` 为 `withheld` 或非白名单账号访问 `internal_only` 时，`isObjectVisibleToSeller(spec, release, actorRole)` 返回 `false`（App 渲染前裁剪，满足 `A19 / V27`）。
2. `resolveObjectPlacement(kind, entry)`（`WP20.5`）：按归位规则映射至 `workflows`、`experts`、`extensions:plugins`、`extensions:skills`、`extensions:connectors`、`knowledge_center`（知识库 MCP）或 `builtin_tools`。

---

## §3 App 五处经营场景入口、Store 8 工作流目录与专家工作台规格

1. **`workflows-pane.tsx`（`A01` / `A01b` / `A01c` / `WP1.4–1.7` / `WP19` / `X6` / `X17`）**：
   - 顶部分类渲染全部 **10 类经营场景**（消费 `BUSINESS_SCENARIO_CATEGORIES`，无编号）。当某类下无工作流（第 4、6、7、9、10 类）时，不隐藏分类，渲染 `即将开放 · 可先和牵头专家聊聊` 引导卡并带跳转 `onOpenExpert(leadExpertId)` 按钮。
   - 二级筛选：选定大类后展开对应 `FocusArea`（细分）；并列平台筛选胶囊（`全部平台` / `平台通用` / `Shopify` / `Amazon` / `TikTok Shop` / `多平台`）。
   - 标准目录纳入 8 项工作流（通过 `validateObjectAdmission` 与 `isObjectVisibleToSeller` 过滤）：
     - `user-sentiment-analysis`（`2.1` 证据收集与监测 · **可试跑 / 200 credits 占位价 / 内测免扣**）
     - `industrial-content-audit`（`1.3` 商品上新 · `已上架/按次计价`）
     - `external-data-collection`（`2.1` 证据收集与监测 · `筹备中`）
     - `ad-diagnosis`（`3.4` 广告投放监控与复盘 · `准备中 / 200 credits 占位价 / 内测白名单`）
     - `product-storyboard`（`8.1` 社媒与广告素材 · `筹备中`）
     - `viral-video-replication`（`8.1` 社媒与广告素材 · `筹备中`）
     - `voc-opportunity-insight`（`2.1` 证据收集与监测 · **VOC 形态一：新品机会点自动化洞察 · 准备中**）
     - `voc-nps-estimation`（`2.1` 证据收集与监测 · **VOC 形态二：NPS 净推荐值推算 · 准备中**）
   - 筛选框无障碍名称改为 `aria-label="经营场景筛选"`，消除「业务场景」。

2. **`desktop-home-content.tsx` & `session-empty-state.tsx`（`WP29.5` / `X19` / `V24`）**：
   - 首页保留 `试试这些` 卡片（守住 `stitch-surface-alignment` `requiredHomeTokens`）；下方新增 `<ScenarioQuickStartSection />`（标题 `从一个经营场景开始`，支持点选 10 类 → 细分/平台筛选 → 点击「交给牵头专家」或「打开工作流」带 `scenarioSubId` 起盘）。
   - `session-empty-state.tsx` 第 44 行「常用场景示例」改为「常用工作」。

3. **`experts.tsx` & `expert-profile-view.tsx`（`WP8.4–8.5` / `WP23` / `WP24.5` / `V26, V29`）**：
   - `expert-profile-view.tsx` 面包屑 `'员工资料'` 改为 `'专家资料'`；概览页增加两个 flat 2.7 区块：
     - **常参与的经营场景**：从对应表实时聚合该专家作为牵头或协作的场景与细分名称，支持一键带场景发起对话。
     - **可访问的工作台**：消费 `EXPERT_WORKBENCH_BINDINGS`，展示 `AD 广告工作台`（`AGT-032`、`AGT-021`）、`VOC 洞察工作台`（`AGT-006`、`AGT-008`）、`内容审核工作台`（`AGT-043`、`AGT-022`）；若部署 URL 未配置，展示实色禁用胶囊 + `'独立部署准备中'` 说明；已配置 HTTPS URL 时经 `shell.openExternal` 受控外跳。
   - `experts.tsx` 增加「按经营场景筛选」下拉或胶囊栏；复核 `WP24.5` 用户头像设置保持「自定义上传图片或姓名首字头像」。

4. **`39 知识中心` & `15/15b 任务列表`（`WP11.4` / `WP29.5`）**：
   - 知识中心第 4 层标签显示为 `经营场景`，支持按 10 类筛选与绑定。
   - 事项/任务元数据扩展可选字段 `scenarioSubId?: string`，在 `15/15b` 列表卡片展示 `'经营场景 · 细分'` 单行细点元信息，支持自由对话由专家推荐后人工切换分类。

---

## §4 扩展市场官方源锁死、单步直装与三对象标准分类（`WP6.2–6.8`）

1. **`unified-market-board.tsx`**：
   - `VIEWS` 收敛为 `['discover', '可安装']`、`['installable', '可安装']`、`['installed', '已安装']`（或 `发现 / 可安装 / 已安装`），**移除 `['sources', '来源']` 页签与 `MarketSourcesPanel` 入口**，默认锁定读取官方源配置。
   - 移除 `<MarketInstallConfirmDialog>` 弹窗：点击条目「获取 / 安装」直接内部串行执行 `preview` → `confirm`，失败时就地渲染 `role="alert"` 行内错误提示条（`WP6.6`）；成功提示改为 `'已安装「...」，已同步至「扩展 › 扩展包」...'`。
2. **`extensions-market.tsx` & `plugin-market.tsx`**：
   - `MARKET_HEADINGS` 中文主标题分别改为 `'扩展包 · 官方扩展点增强'` / `'连接器 · 跨境业务系统目录'` / `'技能 · 经营场景能力库'`（移除 `'Plugins / Skills / Connectors'` 英文生硬混排与泛办公分类）。
   - `MARKET_CATEGORIES.扩展包` 改为基于 `EXTENSION_POINTS`（`主题`、`可视化`、`上下文管理`、`文件与格式`、`系统工具`），无条目的扩展点自动隐藏（`WP6.4`）。
   - `MARKET_CATEGORIES.连接器` 按 6 大系统分类展示，`市场 › 连接器` 只展示目录与 `'已连 N 个'` 跳转「扩展 › 连接器」按钮（`WP6.5`）。
   - `MARKET_CATEGORIES.技能` 从 10 类经营场景动态派生（`WP6.8`）。
   - `plugin-market.tsx` 卡片正面移除裸 `{entry.name}`（如 `dsh-*`）包名展示。
3. **兼容性红线**：`src/main/market/market-sources-store.ts` 与 `catalog-service.ts` 底层 API、`wave-m2-market-engine.spec.ts` 保持 100% 向后兼容。

---

## §5 象限四收口、`A3` 扩展门禁与全仓英文包 `i18n.english-pack` 解锁

1. **象限四最后 7 处 2.7 收口**：
   - `settings-sandbox-companions-pane.tsx` 与 `schedule-panel.tsx`：将残留 `<input type="checkbox">` 开关替换为符合 2.7 的 `<button type="button" role="switch" aria-checked={...}>`（同时注意保留 `desktop-stitch-800-and-craft.spec.ts` / `desktop-wave-s1-design-craft.spec.tsx` 验证所需的样式类名约束，必要时同步更新两份静态 CSS 开关测试）。
   - `inbox-triage-and-funnel.tsx`、`session-history-banner.tsx`、`expert-teams-page.tsx`、`external-kb-scope-edit.tsx`、`appearance-live-preview.tsx`：清理残留内联 `style={{}}`、统一 `PageHeader` / `.usage-card` / `.sage-tone-badge` / `useDesktopCopy()`。
2. **`gate-ui-terminology.mjs` 扩展（`A3 / WP13.5 / X18`）**：
   - 在 `FORBIDDEN_TERMS` 旁新增场景内部词检查：`'经营流'`、`'价值流'`、`'CVS'`、`'FLOW-'`、`'SCN-'`、`'九场景'`、`'业务场景'`（允许代码键名 `'business_scenario'` 与默认折叠技术诊断区/注释白名单豁免），并在 `gate-wave0-selftest.test.mjs` 新增正反例单测。
3. **全仓英文包 `i18n.english-pack` 解锁（`BC-21 / WP29.4 / X20`）**：
   - 清零 33 个静态 `DESKTOP_COPY.` 文件与 17 个未接入双语钩子的象限四组件，统一切入 `useDesktopCopy()`；同步保留 `edit-drafts-view.tsx` 对 `paper-tiger-waves-01-to-68.ts:948` 的兼容函数签名。
   - 在 `copy-catalog.ts` / `copy-catalog-en.ts` 结构化补齐 `Business scenarios`、`Workflow`、`10 类 × 52 细分` 英文词条（使用 `business-scenarios-catalog.ts` 单一数据，零重复手写）。
   - 构建后实测 `lib/main/desktop-bundle.js <= 3,600,000` 字节，在 `feature-gate.ts` 将 `'i18n.english-pack'` `state` 由 `'deferred'` 改为 `'wired'`，并同步更新 `gate0-pseudo-closures.spec.ts` / `feature-gate.spec.tsx` / `desktop-page.spec.tsx` / `e2e11-13-ui.spec.tsx` 中的断言。
