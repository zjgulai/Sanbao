---
name: "p2s-amazon-account-appeal-strategy"
version: "1.0.0"
title: "Amazon 账号申诉策略（POA 行动计划）"
description: "按根因、纠正措施、预防措施三段式生成 Amazon POA 申诉文案，并给出说服力评分与升级路径。 适用职责：申诉材料准备。权限上限：只读诊断与草案建议（read_only）；缺必填依据或币种/单位未对齐时诚实返回 INDETERMINATE_MISSING_INPUT；严禁模型心算财务、材积、合规尺寸与阶梯采购金额。"
engine_interface_version: "skill-cv-v1"
applicable_scopes:
  dimensions: ["brand", "market", "channel", "product", "period", "campaign"]
  cold_start_bundles: ["BUNDLE-COLD-03"]
  bound_seats: ["AGT-027"]
required_knowledge_tiers: ["K0", "K1", "K2"]
required_calculators: ["listing_compliance_threshold"]
permission_ceiling: "read_only"
evidence_ceiling: "M2_SYNTHETIC_VERIFIED"
llm_freehand_arithmetic_allowed: false
enabled: "true"
disable-model-invocation: "true"
user-invocable: "true"
---

# Amazon 账号申诉策略（POA 行动计划）

> **岗位归属与能力摘要**：服务于 **店铺账号健康与规则（守店）**（职责域：申诉材料准备）。按根因、纠正措施、预防措施三段式生成 Amazon POA 申诉文案，并给出说服力评分与升级路径。
> **净室与证据等级声明**：本技能按净室规范独立编写，证据等级封顶为 `M2_SYNTHETIC_VERIFIED`（合成夹具离线盲测通过），不冒充企业真实经营阴影对照或生产岗位胜任结论。

## 1. 明确输入契约（Input Contract）

调用本技能前，输入上下文必须显式提供并对齐以下依据：
- **核心必填材料 1**：六维经营范围参数（品牌、受检站点、店铺渠道、合成受影响 SKU 标识、监测周期、事件批次）。
- **核心必填材料 2**：店铺绩效健康指标序列（ODR、LSR、VTR、政策警告记录）、平台最新规则变更公告原文或竞品公开价格监测快照。
- **核心必填材料 3**：违规通知原文、批次质检/物流履约真实凭证及待检 Listing 标题/五点/主图参数。
- **币种与物理单位显式锁**：所有金额与费率必须采用精确十进制字符串（最多 6 位小数）并显式标注 `ISO-4217` 币种；所有尺寸、重量、字符与像素阈值必须显式标注物理或计数单位（`cm`、`kg`、`g`、`chars`、`bytes`、`px`），禁止隐式混币种或混公英制计算。

## 2. 标准三步交付结构（Standard 3-Step Delivery）

1. **第一步｜范围锁定与依据完备性核验**：校验六维经营范围（`brand × market × channel × product × period × campaign`）、知识切片时效窗口及必填输入是否齐全；存在缺项、过期规则或单位冲突时立即转入第 4 节诚实弃权。
2. **第二步｜确定性核算与结构化归因**：围绕「申诉材料准备」执行专业诊断——追踪账号健康红线趋势与法规生效倒计时，定位政策触发根因，调用确定性核算器复核整改后 Listing 阈值合规性或跟卖/调价冲击下的毛利保本线。
3. **第三步｜可复核交付件与待审草案输出**：输出 账号风险分级预警卡、根因—纠正—预防（POA）三段式申诉材料草案与受波及 SKU 整改清单，并附带引用依据清单、核算工具版本戳（`formula_version`）与输入快照摘要（`input_snapshot_sha256`），移交独立复核人审定。

## 3. 不能做什么（负向边界 / Negative Boundaries）

- **只读权限封顶（`permission_ceiling: read_only`）**：仅执行 `L0–L1` 只读数据诊断、风险识别与方案草案生成，严禁直接触发任何外部平台写操作（`L2/L3`）。
- **领域越界禁令**：不得伪造发票、授权书、质检报告等任何申诉凭证，亦不得未经人工法务/店长复核直接向平台提交正式申诉信。
- **独立复核不可绕过**：本技能产出的建议草案不得由同一生成会话自审放行，必须经独立有权角色复核签认后方可进入执行排期。
- **证据等级诚实上限（`M2_SYNTHETIC_VERIFIED`）**：严禁将合成数据离线验证通过宣传为企业实盘收益承诺或 `M4` 生产胜任证明。

## 4. 缺依据时的诚实弃权条款（Honest Abstention）

- 凡缺失第 1 节任一必填计算依据（如缺实测退货率、缺外箱尺寸或渠道材积除数、缺目标站点规则集、缺供应商阶梯 MOQ 报价表）或出现跨币种/跨单位未对齐时，必须确定性返回 **`verdict: "INDETERMINATE_MISSING_INPUT"`**，并逐项列出 **`missing_inputs[]`**（契约输出字段 `missing_fields[]`）补证清单。
- **零兜底编造铁律**：严禁凭行业经验默认值、均值猜测或模型补全来填补缺失参数，严禁把未知态（`unknown`）推演为通过或达标。

## 5. 确定性核算器强制工具绑定（严禁 LLM 心算）

- **硬性编译与执行铁律（`llm_freehand_arithmetic_allowed: false`）**：严禁由大语言模型自由心算、估算或使用二进制浮点数直接乘除任何货币金额、费率、材积重、合规尺寸阈值及阶梯采购单价。
- **必绑工具 `mcp__sage-commerce-operators__listing_compliance_threshold`**（平台 Listing 硬性合规尺寸/阈值核算器（calc-listing-compliance-v1.0.0））：凡涉及裁决商品标题字符/UTF-8 字节上限、五点描述单条长度、主图最短边像素、白底占比或商品主体画面占比阈值，必须组装十进制字符串参数调用本工具读取精确结果与 `input_snapshot_sha256`。
- **全域四类跨境核算兜底路由**：执行链一旦触及 ① 毛利与保本 ROAS（`gross_margin_breakeven_roas`）、② 头程材积重与阶梯运费（`first_leg_dimensional_freight`）、③ 平台 Listing 硬性合规尺寸/阈值（`listing_compliance_threshold`）、④ 1688 阶梯采购报价与 MOQ（`tiered_1688_procurement_quote`）四类定量计算中的任意一类，必须 100% 调用 `sage-commerce-operators` 对应确定性核算工具并原样采信其十进制字符串输出；若工具返回 `INDETERMINATE_MISSING_INPUT`，本技能必须同步阻断数值结论并原样透传 `missing_inputs[]`。
