---
title: SageOS 2.7 与单期全量开发规划 v1.3 四象限 MECE 复核及 Wave S7 收口决策
doc_type: architecture
module: architecture
topic: sageos-27-v13-mece-reconciliation
status: proposed
created: 2026-12-14
updated: 2026-12-14
owner: self
source: human+ai
---

# 决策记录：SageOS 2.7 与单期全量开发规划 v1.3 四象限 MECE 复核及 Wave S7 收口决策

- 决策：[ADR-0659](../../../adr/ADR-0659.md)
- 关联：[ADR-0652](../../../adr/ADR-0652.md)、[ADR-0653](../../../adr/ADR-0653.md)、[ADR-0656](../../../adr/ADR-0656.md)、[ADR-0657](../../../adr/ADR-0657.md)、[ADR-0658](../../../adr/ADR-0658.md)
- 总控方案：[2026-12-14-sageos-27-v13-mece-master-plan.md](../../../plans/2026-12-14-sageos-27-v13-mece-master-plan.md)
- 技术规格：[2026-12-14-sageos-27-v13-full-alignment-spec.md](../../../specs/2026-12-14-sageos-27-v13-full-alignment-spec.md)
- 执行票据：[2026-12-14-sageos-27-v13-wave-s7-execution-tickets.md](../../../plans/2026-12-14-sageos-27-v13-wave-s7-execution-tickets.md)

## Problem

在提交 `cabde9709` 完成前序 `Wave S1–S6` 后，产品端已实现 133 份 Stitch 2.7 原型切片的基础壳层替换、`10` 主题表面 × `3` 视口实壳 CDP 回归零溢出，并通过 `68/68` 严格门禁。然而，对照用户提出的「四象限诊断（133 UI 有/无 × Sage 有/无）」以及仓外三套规划输入：

1. `sage_evo_v5/ui_evo_task/`（`01-MASTER-PLAN`、`02-ADR-0652` 草案、`03-SPEC`、`04-TICKETS`）
2. `sage_evo_v5/stitch_sageos/`（3 份真源规范 Markdown + 133 份 `code.html`）
3. `sage_evo_v5/规划_单期全量开发_扩展体系工作流知识库_v1.3.html`（30 个工作包 `WP0–WP29` 共 225 项 + 第 11 节 `v5 修订单 X1–X20` + 第 14 节 `A1–A20 / V1–V30`）

经对 `cabde9709` 源码逐行审计，发现存在 **7 项跨源权威/语义冲突** 与 **8 项残余/增量 MECE 缺口（`GAP-01` ~ `GAP-08`）** 尚未闭合：

1. **权威层级与目录错位**：`sage_evo_v5/ui_evo_task/03-SPEC` 仍沿用 `src/shared/`、`src/domains/`（仓内实际在 `src/domain/` 与 `src/product/app/desktop/`），其 §1.3 导航漏列 `工作流` 与 `成果`，其 §2 将 133 切片屏号与实际功能错配，并将仓内已真实落地的 Hybrid RAG v4、Cron/LaunchAgent、CAS 写回与本机估算降格为 `Q4` 契约桩。
2. **《经营场景对应表》真源与空类策略冲突**：`apps/sage-shell/src/domain/evo-registry.ts` 中 `STORE_BUSINESS_SCENARIOS` 仍保留 `v5_Final` 时期的空名单与 `hideEmptyCategories: true`；而 `规划 v1.3`（`Q4 / K17 / X17`）明确要求 `10 类经营场景`（第 3 类定稿改名为「店铺增长与促销」）× `52 个细分`（37 通用 + 15 平台专属标签 `SH1–4 / AM1–2 / TT1–5 / MP1–4`）在 App 工作流页全列，空类显示「即将开放 · 和专家一起做」。
3. **App 五处经营场景入口仅部分就位**：`workflows-pane.tsx` 硬编码了 3 个非标准自造场景名且筛选文案仍写「业务场景」；`03 新建任务` 未设「从一个经营场景开始」；选专家空态 `session-empty-state.tsx` 仍写「常用场景示例」而非「常用工作」；`knowledge-access.ts` 与知识中心第 4 层对外仍显示「业务场景」而非「经营场景」；任务列表 `15/15b` 缺少「经营场景 · 细分」标签。
4. **四类对象接入标准（`WP20 / A19`）与专家工作台入口（`WP8.4 / WP23`）缺失**：尚无纯函数接入守卫校验 `workflow / expert / automation / extension` 必填字段、步骤知识库声明（`WP11.10`）、安装位置自动归口（`WP20.5`）及 Store 放行过滤；`expert-profile-view.tsx` 仍写「员工资料」，且未展示「常参与的经营场景」与三大独立工作台（`AD 广告工作台`、`VOC 洞察工作台`、`内容审核工作台`）受控入口。
5. **扩展市场与术语门禁尾项未收口**：`unified-market-board.tsx` 仍渲染 `来源` Tab 与 `<MarketInstallConfirmDialog>` 确认弹窗，文案残留 `'扩展 › 插件'`；`plugin-market.tsx` 卡片暴露裸 `dsh-*` 包名；`extensions-market.tsx` 分类未按 `WP6.4 / WP6.5 / WP6.8` 绑定 5 扩展点 / 6 系统类型 / 10 经营场景；`gate-ui-terminology.mjs` 尚未纳入 `WP13.5 / X18` 场景内部禁用词。
6. **VOC 双形态目录与全仓英文包遗留**：桌面工作流目录尚未按 `规划 v1.3 M16` 纳入 VOC 两套形态（`voc-opportunity-insight` 与 `voc-nps-estimation`）；象限四仍有 2 个组件使用 checkbox 开关及 5 个面板未完整对齐 2.7 样式；`feature-gate.ts` 中 `i18n.english-pack` 仍为 `deferred`，`33` 个桌面文件仍静态引用 `DESKTOP_COPY.*`（实测 `desktop-bundle.js` 仅 `2,889,007` 字节，距 `3,600,000` 字节上限尚余 `710,993` 字节）。

## Decision

签发 [ADR-0659](../../../adr/ADR-0659.md)，在不推翻前序 `Wave S1–S6` 成果、不突破 `DSH 0.2.2-rc.5` 只读基座与 `macOS arm64-only` 红线的前提下，作出 `D1–D7` 七项架构与范围裁决，并编排 `Wave S7A → S7E`（12 张原子票据 `SAGE-S7-T01` ~ `SAGE-S7-T12`）一次性闭环全部残余缺口：

1. **D1（跨源权威三级消歧律）**：确立「仓内 `ADR-0652..0659` + 出货壳层契约 > Stitch 3 份 MD 与 133 份 `code.html` + `规划 v1.3` 已确认条目 > `ui_evo_task` 早期草案」；保留 `src/domain/`、`src/main/`、`src/product/app/desktop/` 既有分层与已实装本地引擎，绝不退化为 `Q4` 假桩。
2. **D2（锁定导航与一页四签拓扑）**：维持侧栏 9 项（工作流置顶无红点）与扩展一页四签（`市场 / 扩展包 / 连接器 / 技能`）；已连账号只在 `连接器` 管理，`市场 › 连接器` 只展示 6 类目录并跳转管理页。
3. **D3（唯一《经营场景对应表》真源与五处 App 入口）**：新建 `src/domain/business-scenarios-catalog.ts` 收编 10 类 × 52 细分 × 15 平台标签 × 中英标准名 × 专家映射；局部修订 `ADR-0652 D3` 中 `hideEmptyCategories: true` 为 `false`，贯通 App 五处场景入口。
4. **D4（四类对象接入标准与 Store 放行守卫）**：新建 `src/domain/evo-admission.ts` 实施必填字段、零孤儿细分（`A18`）、工作流步骤知识库声明、安装位置识别与 Store 放行裁剪（`A19 / V27`）。
5. **D5（扩展市场官方源单步直装与三对象标准分类）**：保留 `main/market/` SSRF 与多源底层接口兼容 `ADR-0532`，在卖家渲染层隐藏 `来源` Tab、去掉安装确认弹窗改内部串行 `preview + confirm`、隐藏裸包名并修正 `'扩展 › 扩展包'` 文案与分类口径。
6. **D6（VOC 双形态纳管与专家工作台受控入口）**：局部更新 `ADR-0656 D3`，桌面目录同步注册 VOC 两套形态（未部署执行器显 `准备中`）；在 `evo-registry.ts` 登记专家与三大独立工作台绑定关系，未配生产 URL 时诚实标 `独立部署准备中`。
7. **D7（A3 场景词门禁、象限四收口与全仓英文包解锁）**：`gate-ui-terminology.mjs` 纳入 `WP13.5` 场景内部禁用词；象限四清零残留 checkbox 与样式偏差；全仓迁至 `useDesktopCopy()` 并补齐 `7.2` 英文词典，正式解锁 `i18n.english-pack = 'wired'`。

## Alternatives considered

| 备选方案 | 取舍与否决原因 |
| :--- | :--- |
| 直接照搬 `ui_evo_task/03-SPEC` 目录树重建 `src/shared/` 与 `src/domains/` | **否决**。会触发 `sage-architecture-rules` 规则 1 且推翻 `Waves S1–S6` 已验证的 133 屏实现，违反 `ADR-0652 D3.1` 与继承原则。 |
| 维持 `STORE_BUSINESS_SCENARIOS.hideEmptyCategories = true` 与硬编码 5 个筛选芯片 | **否决**。与 `规划 v1.3` `Q4 / K17 / X17`（「App 10 类全列、空类显即将开放」）及 `V25` 实看验收直接冲突。 |
| 放任各模块自写 10 类 / 52 细分名称或保留 `'业务场景'` 对外显示 | **否决**。违反 `WP29.7`、`X15–X18` 与 `ADR-0009` 单一事实家要求，导致官网 / Store / App 三端命名漂移。 |
| 继续保留 `i18n.english-pack` 为 `deferred` 到下个大版本再做 | **否决**。`规划 v1.3` 已明确单期全量与 `WP29.4 / X20` 英文标准同步；仓内仅剩 33 个 `DESKTOP_COPY` 文件且 bundle 尚余 `710 KB`，具备单波次零风险解锁条件。 |
| 为避免与旧文档冲突而删除或篡改 `ADR-0652` / `ADR-0656` 正文 | **否决**。遵循 `ADR-0653 D6` 时间线原则，历史 ADR 正文与机读块保持不可变，由本 `ADR-0659` 显式标注局部修订条款。 |

## Consequences

- **正面收益**：
  - 打通 `Waves S1–S6` 与 `规划 v1.3`（`WP0–WP29`、`X1–X20`）之间的最后结构断层，形成 App 侧单一可执行总表。
  - 建立 `business-scenarios-catalog.ts` 与 `evo-admission.ts` 两个零副作用领域真源模块，承接官网、Store 与 App 三端一致口径。
  - 解锁全仓双语（`i18n.english-pack`）与扩展后 `A3` 术语门禁，确保卖家界面零内部研发词汇泄露。
- **代价与约束**：
  - 修订 `evo-registry.ts`、`knowledge-access.ts` 与 `feature-gate.ts` 的状态后，必须同步更新对应单测（`evo-contracts.spec.ts`、`knowledge-access.spec.ts`、`gate0-pseudo-closures.spec.ts`、`feature-gate.spec.tsx` 等），严禁静默删改负向安全断言。
  - 跨仓能力（`Sage-2.0`、`sage-store`、`AD-Agent`、`kb-nativo`、`skills-library`、`data_achieve`、三大独立工作台部署与云端支付/OIDC）仍受各自仓库与部署条件约束；本仓只能保证客户端与主进程契约 100% 就绪，未部署远端实体时维持诚实门控（`准备中` / `独立部署准备中` / `FeatureGateNotice`）。
