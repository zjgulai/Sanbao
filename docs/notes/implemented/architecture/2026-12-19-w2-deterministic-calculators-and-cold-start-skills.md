# Wave 2 内核冲刺（`W2-2a`）：四大跨境确定性核算器实装、`[5, 5, 6]` 核心席位 M2 净室 `SKILL.md` 补齐与 `D-78 / WP-D08-10` 证据闭环

- 关联 ADR：[ADR-0688](../../../adr/ADR-0688.md)
- 日期：2026-12-19

## Problem

在 `ADR-0687` 钉死 `Sage-Native-soul @ ce84a87`（`v1.0.0-constitution-d86`）18 项跨端契约锁后，桌面内核仍存在三项 Wave 2 阻塞缺口：
1. **跨境定量核算缺完整确定性引擎（`GAP-13` / `sage-deterministic-calculators-v1`）**：本仓仅有面向剪藏预览的 `instant-clipper-calc.ts`，尚未实装上游宪法锁定的四大跨境确定性核算器（`gross_margin_breakeven_roas`、`first_leg_dimensional_freight`、`listing_compliance_threshold`、`tiered_1688_procurement_quote`），专家工具链仍缺少零二进制浮点误差与三态诚实弃权（`INDETERMINATE_MISSING_INPUT`）的受控本地 MCP 算子。
2. **三大首发冷启动包 `[5, 5, 6]` 核心席位缺完整净室 `SKILL.md` 正文（`GAP-13` / `D-86 #21`）**：`seat-bindings.v1.json` 锁定的三大首发包（增长包 5 席、新品包 5 席、新市场包 6 席，共 14 个必选 `AGT` 席位、84 项不重复核心预设技能）中，仅有 13 项具备随包 `SKILL.md`，其余 71 项仍为无正文的声明态（`declaration-only`）。
3. **`D-78` 全仓净室扫描证据与双七维门禁术语待闭环（`WP-D01-06` / `WP-D08-10`）**：`overseas-commerce-catalogs.ts` 残留 1 处命中 `\bB0[A-Z0-9]{8}\b` 的示例占位串 `"B08XXXXXXX"`，`WP-D01-06.md` 尚未写入实跑零命中证据；`WP-D08-10.md` 尚未按灵魂仓 106 项标准术语将「供给准入七维门禁（`GATE-ADM-7D`）」与已落地的「运行就绪七维门禁（`GATE-RUN-7D`）」显式消歧。

## Decision

1. **`BigInt` 十进制精准定点运算与四大跨境确定性核算器（`D1`）**：
   - 新增 `apps/sage-shell/src/base/exact-decimal.ts`（`10^18` 定点 `BigInt` 运算与 `ROUND_HALF_UP` 量化器，拒绝二进制浮点 `number`、`-0`、科学计数法与超 6 位小数输入）及纯领域模块 `apps/sage-shell/src/domain/deterministic-calculators.ts`，完整实装 `gross_margin_breakeven_roas`（`calc-margin-roas-v1.0.0`）、`first_leg_dimensional_freight`（`calc-dim-freight-v1.0.0`）、`listing_compliance_threshold`（`calc-listing-compliance-v1.0.0`）与 `tiered_1688_procurement_quote`（`calc-1688-tiered-v1.0.0`）。
   - 实施三态诚实弃权：凡缺失必填依据或单位/币种未对齐，确定性返回 `verdict: "INDETERMINATE_MISSING_INPUT"`、`outputs: null` 与精确 `missing_fields[]`，零兜底估算。
   - 经 `apps/sage-shell/src/main/commerce/deterministic-calculator-service.ts` 计算规范化 JSON `input_snapshot_sha256` 并挂载至内置 `sage-commerce-operators` MCP 服务，同步登记至 `mcp-tool-classifier.ts` 只读工具白名单与 `expert-tool-policy-core.ts` 席位路由，100% 咬合上游 6 正 + 7 反黄金测试向量。
2. **`[5, 5, 6]` 核心席位 71 项 M2 净室 `SKILL.md` 补齐与模块化登记（`D2`）**：
   - 按《六类能力面向 Sage 的接入与验收标准》§2.3（`E91`）在 `assets/experts/pilot-skills/<id>/SKILL.md` 新增 71 份净室 `SKILL.md`（每份严控 `< 100` 行，锁定 `permission_ceiling: "read_only"`、`evidence_ceiling: "M2_SYNTHETIC_VERIFIED"`、`llm_freehand_arithmetic_allowed: false`、`disable-model-invocation: "true"`，具备明确输入契约、标准三步交付、负向边界、缺依据 `INDETERMINATE_MISSING_INPUT` 弃权条款及四大确定性核算工具强制绑定指令）。
   - 将新增技能描述符按首发包拆分为 `cold-start-skill-bodies-{growth,launch,expansion}.ts` 并汇总于 `preset-skill-bodies.ts`，使 `[5, 5, 6]` 核心 14 席技能正文完整度从 `13/84`（`15.48%`）提升至 **`84/84`（`100%`）**（全仓随包 `SKILL.md` 由 `23` 增至 `94`），非首发包仅声明技能（如 `p2s-agentrouter-kg-guided`）维持诚实禁用。
3. **`D-78` 全仓净室零命中固化与 `GATE-ADM-7D / GATE-RUN-7D` 消歧（`D3`）**：
   - 将 `overseas-commerce-catalogs.ts` 示例占位符替换为合成短码 `SKU-DEMO-01`，在 `cold-start-skills-cleanroom.spec.ts` 建立全量源码与技能包（944 文件）`\bBOS\b`、`SRC-015`、`\bB0[A-Z0-9]{8}\b` 零命中常驻回归单测，并将实跑证据写入 `docs/evidence/dev-00/WP-D01-06.md`。
   - 更新 `docs/evidence/dev-00/WP-D08-10.md` 对齐 106 项标准术语，严格区分供给准入静态治理门禁 `GATE-ADM-7D` 与 `capability-registry.ts:710-836` 宿主实时运行态门禁 `GATE-RUN-7D`，同时严守 `D-77` 保持第 7 节独立验收待李梁签认，不执行 AI 自签。

## Alternatives considered

- 使用 JavaScript `number` 双精度浮点计算毛利、ROAS 与阶梯运费并在末尾 `.toFixed(2)`：否决；IEEE-754 二进制浮点在 `0.10 / 0.30`、多步税率扣减与 `ROUND_HALF_UP` 边界会产生分位漂移，违反宪法契约十进制精确字符串要求。
- 将 71 份 `SKILL.md` 全文直接内联打包进渲染层 `desktop-bundle.js`：否决；既违反单文件行数上限又会侵占 `3.6 MB` 渲染包体积预算（`ADR-0608`）。保持 `SKILL.md` 按技能目录落盘于 `assets/experts/pilot-skills/`，渲染层仅持有轻量描述符与 ID 集合最简洁可维护。
- 为缺失的退货率、箱规或材积除数填充“跨境行业默认经验值”（如默认 5% 退货率或 5000 材积除数）：否决；直接违反三态诚实弃权契约，会误导卖家做出亏损定价与备货决策。

## Consequences

- 四大跨境确定性核算器成为全仓专家可调用的受控只读本地 MCP 工具，6 正 + 7 反宪法黄金夹具逐位 100% 咬合，彻底消除核心财务/材积/合规阈值/1688 阶梯核价场景的 LLM 心算误差。
- 三大首发冷启动包 `[5, 5, 6]` 全部 14 个必选专业席位（84 项核心预设技能）实现 100% `M2_SYNTHETIC_VERIFIED` 净室 `SKILL.md` 覆盖，同时 `desktop-bundle.js` 维持 `3.07 MB`（低于 `3.60 MB` 硬顶）。
- 全仓 `apps/sage-shell/src` 与 `assets/experts/pilot-skills`（944 文件）通过 `D-78` 受限源与真实商品码零命中常驻门禁保护，`WP-D01-06` 与 `WP-D08-10` 证据卡完成事实闭环与双七维门禁术语消歧。
