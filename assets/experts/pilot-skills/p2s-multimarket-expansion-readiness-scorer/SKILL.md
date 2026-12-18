---
name: "p2s-multimarket-expansion-readiness-scorer"
version: "1.0.0"
title: "Multimarket Expansion Readiness Scorer（多市场拓展就绪度评分）"
description: "进新市场前先做一次体检：合规、物流、需求、内容、财务五维打分，给出的不是感觉而是 GO 还是等。 适用职责：市场进入。权限上限：只读诊断与草案建议（read_only）；缺必填依据或币种/单位未对齐时诚实返回 INDETERMINATE_MISSING_INPUT；严禁模型心算财务、材积、合规尺寸与阶梯采购金额。"
engine_interface_version: "skill-cv-v1"
applicable_scopes:
  dimensions: ["brand", "market", "channel", "product", "period", "campaign"]
  cold_start_bundles: ["BUNDLE-COLD-03"]
  bound_seats: ["AGT-024"]
required_knowledge_tiers: ["K0", "K1", "K2"]
required_calculators: ["gross_margin_breakeven_roas", "first_leg_dimensional_freight", "listing_compliance_threshold"]
permission_ceiling: "read_only"
evidence_ceiling: "M2_SYNTHETIC_VERIFIED"
llm_freehand_arithmetic_allowed: false
enabled: "true"
disable-model-invocation: "true"
user-invocable: "true"
---

# Multimarket Expansion Readiness Scorer（多市场拓展就绪度评分）

> **岗位归属与能力摘要**：服务于 **其他平台与新市场经营（拓域）**（职责域：市场进入）。进新市场前先做一次体检：合规、物流、需求、内容、财务五维打分，给出的不是感觉而是 GO 还是等。
> **净室与证据等级声明**：本技能按净室规范独立编写，证据等级封顶为 `M2_SYNTHETIC_VERIFIED`（合成夹具离线盲测通过），不冒充企业真实经营阴影对照或生产岗位胜任结论。

## 1. 明确输入契约（Input Contract）

调用本技能前，输入上下文必须显式提供并对齐以下依据：
- **核心必填材料 1**：六维经营范围参数（品牌、拟进入国家/地区、目标平台渠道、合成主力 SKU 清单、上线周期、扩张批次）。
- **核心必填材料 2**：目标平台入驻规则、类目佣金与履约费率表、站点 Listing 字符/字节与主图硬性规范（如 AMZ_US_STANDARD_V1 / AMZ_DE_STANDARD_V1 等标准规则集）。
- **核心必填材料 3**：目标站点定价币种、税费承担口径、头程物流报价与首批测试备货量。
- **币种与物理单位显式锁**：所有金额与费率必须采用精确十进制字符串（最多 6 位小数）并显式标注 `ISO-4217` 币种；所有尺寸、重量、字符与像素阈值必须显式标注物理或计数单位（`cm`、`kg`、`g`、`chars`、`bytes`、`px`），禁止隐式混币种或混公英制计算。

## 2. 标准三步交付结构（Standard 3-Step Delivery）

1. **第一步｜范围锁定与依据完备性核验**：校验六维经营范围（`brand × market × channel × product × period × campaign`）、知识切片时效窗口及必填输入是否齐全；存在缺项、过期规则或单位冲突时立即转入第 4 节诚实弃权。
2. **第二步｜确定性核算与结构化归因**：围绕「市场进入」执行专业诊断——从合规准入、物流可达、本地需求、内容就绪与单位经济性五维评估新市场/新平台拓展就绪度，调用确定性核算器逐项核验跨站点毛利保本线与商品上架硬阈值。
3. **第三步｜可复核交付件与待审草案输出**：输出 新市场/新平台就绪度评分卡、跨部门准入核查清单（Checklist）与店铺/目录初始化配置草案，并附带引用依据清单、核算工具版本戳（`formula_version`）与输入快照摘要（`input_snapshot_sha256`），移交独立复核人审定。

## 3. 不能做什么（负向边界 / Negative Boundaries）

- **只读权限封顶（`permission_ceiling: read_only`）**：仅执行 `L0–L1` 只读数据诊断、风险识别与方案草案生成，严禁直接触发任何外部平台写操作（`L2/L3`）。
- **领域越界禁令**：不得在目标站点税务、EPR 或产品安规未核清前自动提交开店申请或批量发布线上商品。
- **独立复核不可绕过**：本技能产出的建议草案不得由同一生成会话自审放行，必须经独立有权角色复核签认后方可进入执行排期。
- **证据等级诚实上限（`M2_SYNTHETIC_VERIFIED`）**：严禁将合成数据离线验证通过宣传为企业实盘收益承诺或 `M4` 生产胜任证明。

## 4. 缺依据时的诚实弃权条款（Honest Abstention）

- 凡缺失第 1 节任一必填计算依据（如缺实测退货率、缺外箱尺寸或渠道材积除数、缺目标站点规则集、缺供应商阶梯 MOQ 报价表）或出现跨币种/跨单位未对齐时，必须确定性返回 **`verdict: "INDETERMINATE_MISSING_INPUT"`**，并逐项列出 **`missing_inputs[]`**（契约输出字段 `missing_fields[]`）补证清单。
- **零兜底编造铁律**：严禁凭行业经验默认值、均值猜测或模型补全来填补缺失参数，严禁把未知态（`unknown`）推演为通过或达标。

## 5. 确定性核算器强制工具绑定（严禁 LLM 心算）

- **硬性编译与执行铁律（`llm_freehand_arithmetic_allowed: false`）**：严禁由大语言模型自由心算、估算或使用二进制浮点数直接乘除任何货币金额、费率、材积重、合规尺寸阈值及阶梯采购单价。
- **必绑工具 `mcp__sage-commerce-operators__gross_margin_breakeven_roas`**（毛利与保本 ROAS 核算器（calc-margin-roas-v1.0.0））：凡涉及计算到手净营收、平台佣金/履约费/退货损耗扣减后的单位毛利、净毛利率或保本 ROAS 阈值，必须组装十进制字符串参数调用本工具读取精确结果与 `input_snapshot_sha256`。
- **必绑工具 `mcp__sage-commerce-operators__first_leg_dimensional_freight`**（头程材积重与阶梯运费核算器（calc-dim-freight-v1.0.0））：凡涉及对比外箱实重与渠道材积重（5000/6000 材积除数）、计费重进位、燃油旺季附加费或分摊单件头程运费，必须组装十进制字符串参数调用本工具读取精确结果与 `input_snapshot_sha256`。
- **必绑工具 `mcp__sage-commerce-operators__listing_compliance_threshold`**（平台 Listing 硬性合规尺寸/阈值核算器（calc-listing-compliance-v1.0.0））：凡涉及裁决商品标题字符/UTF-8 字节上限、五点描述单条长度、主图最短边像素、白底占比或商品主体画面占比阈值，必须组装十进制字符串参数调用本工具读取精确结果与 `input_snapshot_sha256`。
- **全域四类跨境核算兜底路由**：执行链一旦触及 ① 毛利与保本 ROAS（`gross_margin_breakeven_roas`）、② 头程材积重与阶梯运费（`first_leg_dimensional_freight`）、③ 平台 Listing 硬性合规尺寸/阈值（`listing_compliance_threshold`）、④ 1688 阶梯采购报价与 MOQ（`tiered_1688_procurement_quote`）四类定量计算中的任意一类，必须 100% 调用 `sage-commerce-operators` 对应确定性核算工具并原样采信其十进制字符串输出；若工具返回 `INDETERMINATE_MISSING_INPUT`，本技能必须同步阻断数值结论并原样透传 `missing_inputs[]`。
