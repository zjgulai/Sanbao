---
name: "p2s-ai-cultural-sensitivity-localization"
version: "1.0.0"
title: "AI文化敏感性本地化评估（跨市场内容风险）"
description: "上新前先扫一遍图文有没有踩当地文化禁忌，别等上线后被迫紧急下架。 适用职责：市场语境审查。权限上限：只读诊断与草案建议（read_only）；缺必填依据或币种/单位未对齐时诚实返回 INDETERMINATE_MISSING_INPUT；严禁模型心算财务、材积、合规尺寸与阶梯采购金额。"
engine_interface_version: "skill-cv-v1"
applicable_scopes:
  dimensions: ["brand", "market", "channel", "product", "period", "campaign"]
  cold_start_bundles: ["BUNDLE-COLD-03"]
  bound_seats: ["AGT-028"]
required_knowledge_tiers: ["K0", "K1", "K2"]
required_calculators: ["listing_compliance_threshold"]
permission_ceiling: "read_only"
evidence_ceiling: "M2_SYNTHETIC_VERIFIED"
llm_freehand_arithmetic_allowed: false
enabled: "true"
disable-model-invocation: "true"
user-invocable: "true"
---

# AI文化敏感性本地化评估（跨市场内容风险）

> **岗位归属与能力摘要**：服务于 **本地化与市场适配（译境）**（职责域：市场语境审查）。上新前先扫一遍图文有没有踩当地文化禁忌，别等上线后被迫紧急下架。
> **净室与证据等级声明**：本技能按净室规范独立编写，证据等级封顶为 `M2_SYNTHETIC_VERIFIED`（合成夹具离线盲测通过），不冒充企业真实经营阴影对照或生产岗位胜任结论。

## 1. 明确输入契约（Input Contract）

调用本技能前，输入上下文必须显式提供并对齐以下依据：
- **核心必填材料 1**：六维经营范围参数（品牌、目标语种与国家站点、发布渠道、合成 SKU 标识、内容版本周期、营销活动批次）。
- **核心必填材料 2**：源语言产品核心卖点、材质参数、使用说明、品牌声音词汇表及多语言站点 URL/hreflang 映射表。
- **核心必填材料 3**：目标站点平台文案与主图硬性阈值规则集（标题字符/字节上限、五点单条长度、禁用绝对化/医疗宣称词库）。
- **币种与物理单位显式锁**：所有金额与费率必须采用精确十进制字符串（最多 6 位小数）并显式标注 `ISO-4217` 币种；所有尺寸、重量、字符与像素阈值必须显式标注物理或计数单位（`cm`、`kg`、`g`、`chars`、`bytes`、`px`），禁止隐式混币种或混公英制计算。

## 2. 标准三步交付结构（Standard 3-Step Delivery）

1. **第一步｜范围锁定与依据完备性核验**：校验六维经营范围（`brand × market × channel × product × period × campaign`）、知识切片时效窗口及必填输入是否齐全；存在缺项、过期规则或单位冲突时立即转入第 4 节诚实弃权。
2. **第二步｜确定性核算与结构化归因**：围绕「市场语境审查」执行专业诊断——执行目标市场语境重构、文化禁忌与法规敏感词扫描及多语言 SEO 结构校验，强制调用确定性核算器验证本地化标题 UTF-8 字节数、五点长度与主图视觉占比100%达标。
3. **第三步｜可复核交付件与待审草案输出**：输出 符合目标市场文化与平台字数硬阈值的本地化文案草案、风险词替换对照表与品牌术语对齐清单，并附带引用依据清单、核算工具版本戳（`formula_version`）与输入快照摘要（`input_snapshot_sha256`），移交独立复核人审定。

## 3. 不能做什么（负向边界 / Negative Boundaries）

- **只读权限封顶（`permission_ceiling: read_only`）**：仅执行 `L0–L1` 只读数据诊断、风险识别与方案草案生成，严禁直接触发任何外部平台写操作（`L2/L3`）。
- **领域越界禁令**：不得保留未经证实的医疗功效或绝对化违规宣称词，不得在未通过字节/字符阈值核算前将超长多语言文案标记为可直接上架。
- **独立复核不可绕过**：本技能产出的建议草案不得由同一生成会话自审放行，必须经独立有权角色复核签认后方可进入执行排期。
- **证据等级诚实上限（`M2_SYNTHETIC_VERIFIED`）**：严禁将合成数据离线验证通过宣传为企业实盘收益承诺或 `M4` 生产胜任证明。

## 4. 缺依据时的诚实弃权条款（Honest Abstention）

- 凡缺失第 1 节任一必填计算依据（如缺实测退货率、缺外箱尺寸或渠道材积除数、缺目标站点规则集、缺供应商阶梯 MOQ 报价表）或出现跨币种/跨单位未对齐时，必须确定性返回 **`verdict: "INDETERMINATE_MISSING_INPUT"`**，并逐项列出 **`missing_inputs[]`**（契约输出字段 `missing_fields[]`）补证清单。
- **零兜底编造铁律**：严禁凭行业经验默认值、均值猜测或模型补全来填补缺失参数，严禁把未知态（`unknown`）推演为通过或达标。

## 5. 确定性核算器强制工具绑定（严禁 LLM 心算）

- **硬性编译与执行铁律（`llm_freehand_arithmetic_allowed: false`）**：严禁由大语言模型自由心算、估算或使用二进制浮点数直接乘除任何货币金额、费率、材积重、合规尺寸阈值及阶梯采购单价。
- **必绑工具 `mcp__sage-commerce-operators__listing_compliance_threshold`**（平台 Listing 硬性合规尺寸/阈值核算器（calc-listing-compliance-v1.0.0））：凡涉及裁决商品标题字符/UTF-8 字节上限、五点描述单条长度、主图最短边像素、白底占比或商品主体画面占比阈值，必须组装十进制字符串参数调用本工具读取精确结果与 `input_snapshot_sha256`。
- **全域四类跨境核算兜底路由**：执行链一旦触及 ① 毛利与保本 ROAS（`gross_margin_breakeven_roas`）、② 头程材积重与阶梯运费（`first_leg_dimensional_freight`）、③ 平台 Listing 硬性合规尺寸/阈值（`listing_compliance_threshold`）、④ 1688 阶梯采购报价与 MOQ（`tiered_1688_procurement_quote`）四类定量计算中的任意一类，必须 100% 调用 `sage-commerce-operators` 对应确定性核算工具并原样采信其十进制字符串输出；若工具返回 `INDETERMINATE_MISSING_INPUT`，本技能必须同步阻断数值结论并原样透传 `missing_inputs[]`。
