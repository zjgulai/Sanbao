/** Wave 125 (ADR-0429 D65): Static Cross-Border Commerce Catalogs, Relay Stories, and Deliverable Workflows. */
import { EXPERT_PRESET_BUNDLES } from '../experts/expert-skill-bundles.js'
import type { ExpertRecord } from '../expert-registry.generated.js'

export interface McpConnectorToolSpec {
  readonly name: string
  readonly description: string
  readonly sampleArgs: string
}

export const BUILTIN_MCP_TOOL_SCHEMAS: Readonly<Record<string, readonly McpConnectorToolSpec[]>> = {
  'mcp:github': [
    { name: 'search_repositories', description: '检索 GitHub 开源仓库与跨境工具脚本', sampleArgs: '{"query":"amazon sp-api"}' },
    { name: 'get_file_contents', description: '读取仓库内指定配置文件或代码内容', sampleArgs: '{"owner":"org","repo":"app","path":"README.md"}' },
  ],
  'mcp:shopify_admin': [
    { name: 'list_products', description: '拉取 Shopify 独立站商品列表、SKU 与库存状态', sampleArgs: '{"limit":20,"status":"active"}' },
    { name: 'get_orders_summary', description: '统计独立站指定时间窗 GMV、客单价 (AOV) 与复购率', sampleArgs: '{"days":30}' },
    { name: 'update_inventory_level', description: '同步更新指定 SKU 的海外仓可用库存', sampleArgs: '{"sku":"SKU-001","available":150}' },
  ],
  'mcp:amazon_sp_api': [
    { name: 'get_competitive_pricing', description: '查询亚马逊 ASIN BuyBox 价格与竞品价格带', sampleArgs: '{"marketplaceId":"ATVPDKIKX0DER","asin":"SKU-DEMO-01"}' },
    { name: 'list_fba_inventory', description: '查询 FBA 可售库存、在途库存与库龄超期预警', sampleArgs: '{"sellerSku":"AMZ-SKU-01"}' },
  ],
  'mcp:exa_search': [
    { name: 'exa_search', description: 'Exa 全网深度语义检索（海外品牌官网、红人背景、竞品独立站外链分析）', sampleArgs: '{"query":"top DTC pet grooming brands US","numResults":5}' },
  ],
}


export interface ExpertDeliverableWorkflow {
  readonly expertId: string
  readonly planTitle: string
  readonly planSteps: readonly [string, string, string]
  readonly deliverableName: string
  readonly deliverableTemplate: string
}

const GROUP_DELIVERABLE_SPEC: Readonly<Record<string, { readonly fileSuffix: string; readonly ext: 'md' | 'csv'; readonly step1: string; readonly step2: string; readonly step3: string; readonly templateHeader: string }>> = {
  '经营与组织': {
    fileSuffix: 'operating-roadmap',
    ext: 'md',
    step1: '盘点当前跨境业务盘面、核心指标基线与资源约束',
    step2: '对比备选投入方案的 ROI、边际贡献与风险边界',
    step3: '输出季度经营优先级路线图与跨部门协同责任表',
    templateHeader: '# 经营目标与资源配置方案\n\n## 1. 经营基线与核心约束\n- 目标市场/渠道：\n- 预算与人力边界：\n\n## 2. 优先级取舍矩阵\n| 业务事项 | 预期增量贡献 | 资源占用 | 裁决结论 |\n|---|---|---|---|\n\n## 3. 阶段里程碑与验收人',
  },
  '产品与创新': {
    fileSuffix: 'voc-product-spec',
    ext: 'md',
    step1: '采集欧美目标站点竞品差评、退货原因与未满足 VOC 痛点',
    step2: '定义差异化卖点、BOM 目标成本、合规标准与打样验证指标',
    step3: '输出新品立项 PRD 规格书与阶段验证（EVT/DVT/PVT）核对单',
    templateHeader: '# 跨境新品 VOC 洞察与立项规格书\n\n## 1. 核心用户痛点与差评归因\n- 竞品高频痛点 Top 3：\n- 使用场景还原：\n\n## 2. 产品差异化定义与目标 BOM\n- 核心改良点：\n- 目标 FOB 成本与终端售价带：\n\n## 3. 样品验证与合规准入要求',
  },
  '供应与履约': {
    fileSuffix: 'supply-rfq-plan',
    ext: 'csv',
    step1: '核对 1688/OEM 供应商产能、MOQ 阶梯报价、交期与良率基线',
    step2: '测算头程海空运材积重、安全库存水位、ROP 补货点与尾程履约成本',
    step3: '输出供应商核价对比表、补货排程单与断货/滞销应急预案',
    templateHeader: 'SKU编码,供应商/仓库,MOQ阶梯,含税出厂价(CNY),头程单价(CNY),安全库存天数,建议补货量,交付周期(LeadTime)',
  },
  '渠道经营': {
    fileSuffix: 'channel-listing-pack',
    ext: 'md',
    step1: '调研目标站点关键词搜索量、竞品 BuyBox 价格带与转化漏斗基线',
    step2: '完成 Listing 标题/五点/A+ 埋词优化、违禁词合规扫描与保本 ROAS 测算',
    step3: '输出高转化 Listing 定稿包、价格促销梯度表与账号健康巡检单',
    templateHeader: '# 渠道运营与高转化 Listing 交付包\n\n## 1. 核心关键词与搜索意图矩阵\n- 主核心词（高转化）：\n- 长尾场景词：\n\n## 2. Listing 标题与五点描述（已过合规扫描）\n- Title：\n- Bullet 1~5：\n\n## 3. 定价、Coupon 与保本 ROAS 测算',
  },
  '品牌与增长': {
    fileSuffix: 'growth-campaign-brief',
    ext: 'md',
    step1: '拆解目标受众分群、渠道归因基线与核心传播痛点钩子（Hook）',
    step2: '设计多变体广告素材脚本、红人建联 Brief 与 AB 实验对照组',
    step3: '输出全漏斗投放架构方案、达人履约排期表与增量复盘看板',
    templateHeader: '# 品牌增长与效果投放执行方案\n\n## 1. 受众洞察与前 3 秒黄金 Hook\n- 核心受众画像：\n- 痛点/视觉钩子：\n\n## 2. 投放架构与达人 Brief\n| 渠道/广告组 | 素材角度 | 预算占比 | 目标 CPA / ROAS |\n|---|---|---|---|\n\n## 3. 增量实验设计与止损线',
  },
  '服务与体验': {
    fileSuffix: 'customer-care-sop',
    ext: 'md',
    step1: '分类汇总售前咨询高频卡点、售后退换货原因与负面评价工单',
    step2: '制定多语种分级响应话术、快速补救授权矩阵与 QA 知识库条目',
    step3: '输出客服标准 SOP 手册、高危客诉升级路径与产品反哺改进单',
    templateHeader: '# 客户体验与售后补救 SOP 手册\n\n## 1. 高频咨询与客诉分级标准\n- L1 常规咨询：\n- L2 质量/物流异常：\n- L3 合规/安全升级：\n\n## 2. 标准多语种回复模板与补救权限\n\n## 3. 体验洞察反哺产研改进项',
  },
  '财务与合规': {
    fileSuffix: 'finance-compliance-audit',
    ext: 'md',
    step1: '核对各站点订单结算、退货退款、广告扣费与库存资金占用账目',
    step2: '排查目的国 VAT 税务、知识产权专利/商标、FCC/CE/FDA 产品准入合规缺口',
    step3: '输出全渠道损益对账单、现金流压力情景表与合规整改闭环清单',
    templateHeader: '# 跨境财务对账与合规风控报告\n\n## 1. 渠道 GMV 结算与净利核对\n- 结算周期与回款率：\n- 异常差异项说明：\n\n## 2. 税务、知产与产品准入合规核查\n| 检查维度 | 当前状态 | 风险等级 | 整改措施 |\n|---|---|---|---|\n\n## 3. 资金安全边界与审批意见',
  },
  '数据与AI运行': {
    fileSuffix: 'data-agent-playbook',
    ext: 'md',
    step1: '统一跨系统业务指标口径、主数据映射关系与数据源时效基线',
    step2: '编排自动化数据管道、MCP 工具契约、权限最小化边界与异常降级策略',
    step3: '输出可复用岗位 Playbook 规范、数据质量监控告警表与运行审计回执',
    templateHeader: '# 数据口径治理与 Agent 运行 Playbook\n\n## 1. 核心业务实体与指标口径定义\n- 指标公式与唯一事实源：\n\n## 2. 工具链/MCP 接口契约与权限边界\n\n## 3. 异常监控、回退机制与验收标准',
  },
}

export function deriveExpertDeliverableWorkflow(expert: ExpertRecord): ExpertDeliverableWorkflow {
  const bundle = EXPERT_PRESET_BUNDLES[expert.id]
  const spec = (expert.group !== null ? GROUP_DELIVERABLE_SPEC[expert.group] : undefined) ?? GROUP_DELIVERABLE_SPEC['经营与组织']!
  const primarySkill = bundle?.coreSkills[0] ?? 'general-sop'
  const secondarySkill = bundle?.coreSkills[1] ?? primarySkill
  const slug = (bundle?.presetId ?? expert.id).toLowerCase()
  const deliverableName = `${slug}-${spec.fileSuffix}.${spec.ext}`

  return {
    expertId: expert.id,
    planTitle: `「${expert.alias} · ${expert.title}」三步标准交付方案`,
    planSteps: [
      `第 1 步（基线核验 · ${primarySkill}）：${spec.step1}`,
      `第 2 步（核心测算 · ${secondarySkill}）：${spec.step2}`,
      `第 3 步（产物定稿 · ${deliverableName}）：${spec.step3}`,
    ],
    deliverableName,
    deliverableTemplate: `${spec.templateHeader}\n\n> 负责专家：${expert.title}（${expert.alias} · ${bundle?.presetId ?? expert.id}）\n> 使命目标：${expert.mission}`,
  }
}


export interface CrossBorderRelayStory {
  readonly storyId: 'story-01' | 'story-02' | 'story-03'
  readonly title: string
  readonly expertChain: readonly [string, string, string]
  readonly planSteps: readonly [string, string, string]
  readonly handoffPrompt: string
}

export const CROSS_BORDER_RELAY_STORIES: Readonly<Record<CrossBorderRelayStory['storyId'], CrossBorderRelayStory>> = {
  'story-01': {
    storyId: 'story-01',
    title: '工作实录 01：跨境新品 VOC 洞察 → 商业立项 → 毛利与保本 ROAS 定价（3 专家接力）',
    expertChain: ['听澜 (AGT-006)', '定形 (AGT-009)', '衡价 (AGT-026)'],
    planSteps: [
      '第 1 棒【听澜 · AGT-006 需求挖掘】：采集目标站点竞品差评 Top 3 与未满足场景 -> 产出 agt-006-voc-product-spec.md（人工闸口 1：确认主攻改良痛点）',
      '第 2 棒【定形 · AGT-009 商业立项】：承接痛点定义差异化规格与目标 BOM 成本上限 -> 产出立项规格书（人工闸口 2：裁定 Go/No-Go 与目标拿货价）',
      '第 3 棒【衡价 · AGT-026 定价与 ROAS】：运行确定性毛利与保本 ROAS 引擎 -> 产出《跨境毛利与保本 ROAS 核算表》（人工闸口 3：锁定终端售价与最高 CPA）',
    ],
    handoffPrompt: '【多专家跨境接力 · 工作实录 01】请按「听澜(AGT-006 VOC洞察) -> 定形(AGT-009 商业立项) -> 衡价(AGT-026 毛利与保本ROAS定价，$29.99 / 采购 ¥45 / 头程 ¥18)」三棒接力顺序，输出各阶段标准交付物与 3 个人工决策闸口核对表。',
  },
  'story-02': {
    storyId: 'story-02',
    title: '工作实录 02：1688 供应商阶梯核价 → FBA 头程材积测算 → 欧盟 VAT 与合规风控（3 专家接力）',
    expertChain: ['契约 (AGT-015)', '通途 (AGT-019)', '合账 (AGT-042)'],
    planSteps: [
      '第 1 棒【契约 · AGT-015 采购核价】：生成 100/500/2000 pcs 阶梯 FOB 报价单 -> 产出 agt-015-supply-rfq-plan.csv（人工闸口 1：选定首批试单 MOQ）',
      '第 2 棒【通途 · AGT-019 物流材积】：测算外箱 35×25×15cm 材积重与计费重 -> 产出《头程材积重与运费测算表》（人工闸口 2：确认包装压缩方案）',
      '第 3 棒【合账 · AGT-042 税务风控】：核对目的国关税、进口 VAT 抵扣与现金流占用 -> 产出 agt-042-finance-compliance-audit.md（人工闸口 3：财务签核净利率）',
    ],
    handoffPrompt: '【多专家跨境接力 · 工作实录 02】请按「契约(AGT-015 1688阶梯核价) -> 通途(AGT-019 头程材积测算 35x25x15cm) -> 合账(AGT-042 欧盟VAT与合规风控)」三棒接力顺序，输出供应链核价、头程材积与税务合规闭环方案。',
  },
  'story-03': {
    storyId: 'story-03',
    title: '工作实录 03：Amazon 搜索埋词 → 欧美站点 FDA/促销词/商标合规扫描 → 效果广告架构（3 专家接力）',
    expertChain: ['觅位 (AGT-022)', '安界 (AGT-044)', '点火 (AGT-032)'],
    planSteps: [
      '第 1 棒【觅位 · AGT-022 埋词撰写】：生成高转化核心词矩阵与五点描述初稿 -> 产出 agt-022-channel-listing-pack.md（人工闸口 1：确认卖点排序）',
      '第 2 棒【安界 · AGT-044 合规扫描】：排查 FDA 医疗宣称、违规促销词与注册商标 -> 产出《欧美站点 Listing 合规扫描表》（人工闸口 2：确认 0 高危违禁词并回写）',
      '第 3 棒【点火 · AGT-032 广告投放】：结合保本 ROAS 底线设计 SP/SB/SD 分层广告架构 -> 产出 agt-032-growth-campaign-brief.md（人工闸口 3：批准首周日预算与止损 ACOS）',
    ],
    handoffPrompt: '【多专家跨境接力 · 工作实录 03】请按「觅位(AGT-022 搜索埋词) -> 安界(AGT-044 欧美站点Listing合规扫描) -> 点火(AGT-032 SP/SB/SD效果广告架构)」三棒接力顺序，输出合规高转化 Listing 与广告投放方案。',
  },
}

export interface WorkspaceRuleFileEntry {
  readonly name: string
  readonly path: string
}

export function filterWorkspaceRuleCandidates(entries: readonly WorkspaceRuleFileEntry[]): readonly WorkspaceRuleFileEntry[] {
  return entries.filter((entry) => {
    const lowerPath = entry.path.toLowerCase()
    const lowerName = entry.name.toLowerCase()
    return (
      lowerName === 'agents.md' ||
      lowerName === 'claude.md' ||
      lowerName === '.cursorrules' ||
      lowerPath.startsWith('.sage/rules/') ||
      (lowerPath.includes('rules') && lowerName.endsWith('.md'))
    )
  })
}

export function buildWorkspaceRulesGuardrailBlock(input?: {
  readonly workspaceRoot?: string
  readonly matchedFiles?: readonly { readonly path: string; readonly version?: string; readonly excerpt?: string }[]
}): string {
  const rootLabel = input?.workspaceRoot !== undefined && input.workspaceRoot !== '' ? input.workspaceRoot : '当前默认工作区'
  const matched = input?.matchedFiles ?? []
  const fileSummary = matched.length > 0
    ? matched.map((f) => `- 已加载工作区规则文件：\`${f.path}\`${f.version !== undefined ? `（version: ${f.version}）` : ''}${f.excerpt !== undefined && f.excerpt.trim() !== '' ? `\n  摘要：${f.excerpt.trim().slice(0, 160)}` : ''}`).join('\n')
    : '- 当前工作区尚未创建自定义 .sage/rules/ 规则文件，已自动启用内置《跨境电商四层红线规则（cross-border-guardrails.md）》'

  return [
    `【工作区规则约束（Workspace Rules · ${rootLabel}）】`,
    fileSummary,
    '1. 合规红线（Compliance First）：欧美站点 Listing 严禁出现未经核实的 FDA 医疗宣称、平台绝对化促销词（Best Seller / #1 Rated）及他人注册商标。',
    '2. 财务与材积确定性（Deterministic Math）：凡涉及终端售价、1688 采购成本、FBA 头程材积重、保本 ROAS / ACOS，一律以 Sage 确定性核算引擎输出为准，禁止口头估算。',
    '3. 受控回写纪律（Writeback Custody）：对工作区源文件的任何修改必须先生成带 basedVersion 的修改稿确认卡，经人工确认后原子回写。',
    '4. 交付验收标准（Outcome 5-Rubric）：每个阶段交付物必须通过 Exists / Content / Evidence / Failure Condition / Exclusion 五项核验。',
  ].join('\n')
}

export type ExtendedRelayStoryId = 'story-01' | 'story-02' | 'story-03' | 'story-04' | 'story-05' | 'story-06'

export interface ExtendedCrossBorderRelayStory {
  readonly storyId: ExtendedRelayStoryId
  readonly title: string
  readonly expertChain: readonly [string, string, string]
  readonly planSteps: readonly [string, string, string]
  readonly handoffPrompt: string
}

export const ALL_CROSS_BORDER_RELAY_STORIES: Readonly<Record<ExtendedRelayStoryId, ExtendedCrossBorderRelayStory>> = {
  ...CROSS_BORDER_RELAY_STORIES,
  'story-04': {
    storyId: 'story-04',
    title: '工作实录 04：大促退货归因分析 → 结构质量改良 → 净利率修复（3 专家接力）',
    expertChain: ['微澜 (AGT-037)', '匠心 (AGT-012)', '算筹 (AGT-040)'],
    planSteps: [
      '第 1 棒【微澜 · AGT-037 退货归因】：拆解 Prime Day / 黑五退货原因 Top 5 与批次缺陷分布 -> 产出 agt-037-return-attribution.md（人工闸口 1：锁定主因缺陷）',
      '第 2 棒【匠心 · AGT-012 质量改良】：制定包材加固与公差改进方案并核算 BOM 增量 -> 产出 agt-012-dvt-improvement.md（人工闸口 2：批准改良打样）',
      '第 3 棒【算筹 · AGT-040 利润修复】：重算退货率下降 5% 后的单件净利与保本 ROAS -> 产出《退货率敏感度与净利修复表》（人工闸口 3：更新财务预算）',
    ],
    handoffPrompt: '【多专家跨境接力 · 工作实录 04】请按「微澜(AGT-037 退货归因) -> 匠心(AGT-012 质量与包装改良) -> 算筹(AGT-040 净利与ROAS修复，售价 $34.99 / 采购 ¥48 / 头程 ¥18)」三棒接力顺序，输出退货治理与利润修复闭环方案。',
  },
  'story-05': {
    storyId: 'story-05',
    title: '工作实录 05：海外红人 BD 建联 → 阶梯佣金合同风控 → 全漏斗 ROI 归因（3 专家接力）',
    expertChain: ['破圈 (AGT-030)', '法度 (AGT-043)', '数枢 (AGT-046)'],
    planSteps: [
      '第 1 棒【破圈 · AGT-030 红人建联】：筛选 TikTok/YouTube 垂类达人并定制前 3 秒黄金 Hook Brief -> 产出 agt-030-influencer-brief.md（人工闸口 1：确认达人名单与寄样预算）',
      '第 2 棒【法度 · AGT-043 合同风控】：拟定保底播放量条款、素材授权期与 FTC 披露合规要求 -> 产出 agt-043-kol-contract-checklist.md（人工闸口 2：法务签核合同模板）',
      '第 3 棒【数枢 · AGT-046 归因复盘】：建立红人专属折扣码与外链 UTM 归因看板 -> 产出 agt-046-attribution-playbook.md（人工闸口 3：裁定复投达人池）',
    ],
    handoffPrompt: '【多专家跨境接力 · 工作实录 05】请按「破圈(AGT-030 红人建联Brief) -> 法度(AGT-043 FTC合规与阶梯佣金合同) -> 数枢(AGT-046 全漏斗ROI归因)」三棒接力顺序，输出海外红人营销全流程交付包。',
  },
  'story-06': {
    storyId: 'story-06',
    title: '工作实录 06：多语种客诉 L1-L3 分级响应 → 售后补救授权 → VOC 反哺产研（3 专家接力）',
    expertChain: ['暖言 (AGT-036)', '守诺 (AGT-038)', '听澜 (AGT-006)'],
    planSteps: [
      '第 1 棒【暖言 · AGT-036 多语种响应】：按 L1 物流查询 / L2 功能异常 / L3 安全合规分级生成英德法日回复模板 -> 产出 agt-036-multilingual-care-sop.md（人工闸口 1：审定高危安抚话术）',
      '第 2 棒【守诺 · AGT-038 售后补救】：制定免退货补发、部分退款与延保授权矩阵 -> 产出 agt-038-remedy-matrix.md（人工闸口 2：锁定客服单笔赔付上限）',
      '第 3 棒【听澜 · AGT-006 反哺产研】：将高频客诉转化为下一代产品改进 Spec 条目 -> 产出 agt-006-voc-feedback-loop.md（人工闸口 3：并入下一代立项池）',
    ],
    handoffPrompt: '【多专家跨境接力 · 工作实录 06】请按「暖言(AGT-036 多语种L1-L3分级话术) -> 守诺(AGT-038 售后补救授权矩阵) -> 听澜(AGT-006 客诉反哺下一代Spec)」三棒接力顺序，输出跨境客服升级与产研闭环方案。',
  },
}

export interface SlashCommandSpec {
  readonly command: string
  readonly syntax: string
  readonly category: '执行模式与规划' | '跨境确定性算子' | '多专家协同与治理'
  readonly summary: string
}

export const SLASH_COMMAND_REGISTRY: readonly SlashCommandSpec[] = [
  { command: '/help', syntax: '/help', category: '执行模式与规划', summary: '展开 Sage.app 全部 20 条斜杠指令速查表与参数语法' },
  { command: '/plan', syntax: '/plan', category: '执行模式与规划', summary: '切换会话进入「计划模式（Plan Mode）」，先只读规划再执行' },
  { command: '/spec', syntax: '/spec [业务主题]', category: '执行模式与规划', summary: '生成四段式 Spec-Driven 跨境规格契约并在事项中创建三阶段 Spec 计划' },
  { command: '/optimize', syntax: '/optimize [原始需求]', category: '执行模式与规划', summary: '将口语化跨境需求一键改写为角色+目标+核算口径+交付物四段式指令' },
  { command: '/margin', syntax: '/margin [售价USD] [采购CNY] [头程CNY]', category: '跨境确定性算子', summary: '运行跨境毛利、保本 ROAS、保本 ACOS 与最高 CPA 确定性计算器' },
  { command: '/shipping', syntax: '/shipping [长x宽x高cm] [实重kg]', category: '跨境确定性算子', summary: '运行 FBA 头程材积重、计费重、抛货溢价与缩减包装省钱测算' },
  { command: '/compliance', syntax: '/compliance [Listing标题或五点文本]', category: '跨境确定性算子', summary: '扫描欧美站点 FDA 医疗宣称、违规促销词与注册商标侵权词并给出合规替换词' },
  { command: '/quote', syntax: '/quote [商品名称] [出厂价CNY]', category: '跨境确定性算子', summary: '生成 1688 供应商 100/500/2000 pcs 阶梯 MOQ 与 FOB 美元报价单 CSV' },
  { command: '/relay', syntax: '/relay [1~6]', category: '多专家协同与治理', summary: '启动工作实录 01～06 的 3-专家跨境接力计划（含 3 个人工决策闸口）' },
  { command: '/outcome', syntax: '/outcome [交付物摘要]', category: '多专家协同与治理', summary: '运行 Outcome 5 类确定性交付验收表（联动当前事项真实产物数与计划步数）' },
  { command: '/harness', syntax: '/harness [任务文本]', category: '多专家协同与治理', summary: '运行 Better Harness 五维可靠性自检（上下文/算子/闸口/受控回写/合规安全）' },
  { command: '/rules', syntax: '/rules', category: '多专家协同与治理', summary: '经受保护准入探测并读取工作区 AGENTS.md / CLAUDE.md / .sage/rules/ 规则文件' },
  { command: '/review', syntax: '/review [方案或Listing文本]', category: '多专家协同与治理', summary: '启动 Ultra Review 三视角跨境互审（合规风控 + 财务毛利 + 转化与退货视角）' },
  { command: '/dream', syntax: '/dream [会话或业务笔记]', category: '多专家协同与治理', summary: '执行 Dreams 记忆睡眠整合，去重提炼 3 张可复用跨境知识卡片' },
  { command: '/goal', syntax: '/goal [目标与收敛阈值]', category: '执行模式与规划', summary: '开启 Goal 目标驱动收敛模式（含机器可判定阈值、maxRounds=3 与重启暂停保护）' },
  { command: '/loop', syntax: '/loop [周期如2h] [巡检任务]', category: '执行模式与规划', summary: '生成错峰 cron 节拍与 7 天自动过期的跨境价格/库存/差评定时巡检契约' },
  { command: '/flow', syntax: '/flow [跨境SOP名称]', category: '多专家协同与治理', summary: '生成 WakerFlow 七要素确定性业务流编排表与 completed-with-failures 容错计划' },
  { command: '/insights', syntax: '/insights', category: '多专家协同与治理', summary: '生成 Insights 六维效能与安全审计度量看板（算子覆盖率/合规率/回执率/零明文审计）' },
  { command: '/usage', syntax: '/usage', category: '多专家协同与治理', summary: '运行 Magpie 本地用量账本核算器（统计 Input/Output/CacheRead 90%折扣与 USD/CNY 双币种成本）' },
  { command: '/model', syntax: '/model [fast|balanced|deep|模型名]', category: '执行模式与规划', summary: '生成 Magpie 跨中转站模型路由与三档分流推荐矩阵（含 127.0.0.1:3425 网关与主备容灾诊断）' },
]

export function formatSlashCommandHelpMarkdown(): string {
  const lines = [
    '【Sage.app 斜杠快捷指令全集（共 20 条 · 输入指令后按回车即可展开）】',
    ...SLASH_COMMAND_REGISTRY.map((item) => `- \`${item.syntax}\`（${item.category}）：${item.summary}`),
  ]
  return lines.join('\n')
}

export function optimizeCrossBorderPrompt(rawDraft: string, expertTitle?: string): string {
  const core = rawDraft.trim() || '欧美站点新品上架、成本毛利核算与合规推广方案'
  const roleLabel = expertTitle !== undefined && expertTitle !== '' ? expertTitle : '跨境电商全链路经营专家'
  return [
    `【结构化跨境任务指令 · 角色：${roleLabel}】`,
    `1. 业务目标与上下文：${core}`,
    '2. 确定性核算要求：凡涉及售价、采购成本、FBA 头程材积重、保本 ROAS 或欧美站点违禁词，必须给出明确测算口径与表格对比（参考基准：售价 $29.99 / 采购 ¥45 / 头程 ¥18 / 外箱 35×25×15cm）。',
    '3. 标准交付物与人工闸口（Human Gate）：请按「第 1 步基线核验 -> 第 2 步核心测算 -> 第 3 步标准交付物 (.md/.csv)」输出，并在末尾列出【Outcome 5 类确定性交付验收】核对项。',
  ].join('\n')
}

export function buildCrossBorderSpecContract(rawTopic: string, expertTitle?: string): {
  readonly specTitle: string
  readonly planSteps: readonly [string, string, string]
  readonly specMarkdown: string
} {
  const topic = rawTopic.trim() || '亚马逊/TikTok 美区新品立项、合规埋词与保本 ROAS 投放'
  const owner = expertTitle !== undefined && expertTitle !== '' ? expertTitle : '跨境产品与渠道经营专家组'
  const specTitle = `Spec 规格契约：${topic.slice(0, 36)}`
  return {
    specTitle,
    planSteps: [
      '阶段 1【Spec 边界冻结】：核对目标站点、售价/采购/头程基准参数与非目标（Non-Goals）（人工闸口 1：批准 Spec）',
      '阶段 2【确定性引擎验算】：运行毛利/ROAS、材积重与欧美站点 Listing 合规扫描（人工闸口 2：确认 0 高危违禁词且毛利达标）',
      '阶段 3【交付物生成与 Outcome 验收】：产出 .md/.csv 标准交付物并执行 Outcome 5-Rubric 核验（人工闸口 3：签核回写）',
    ],
    specMarkdown: [
      `# 【Spec-Driven 跨境规格驱动契约】${topic}`,
      `- 负责角色：${owner}`,
      '## 1. 业务目标与范围（In-Scope）',
      `- 核心任务：围绕「${topic}」产出可直接执行、带确定性核算支撑的落地方案。`,
      '## 2. 明确非目标（Non-Goals / 防止范围蔓延）',
      '- 严禁无成本与运费依据的拍脑袋定价；严禁未经 FDA/商标合规扫描直接输出最终五点描述。',
      '## 3. 确定性核算与合规前置约束',
      '- 财务基准：售价 $29.99 / 采购 ¥45 / 头程 ¥18（或按用户指定参数）；Listing 风险等级必须为 PASS。',
      '## 4. 标准交付物与接受闸门（Acceptance Rubric）',
      '- 交付物：阶段计划卡 + 确定性核算表 + 标准文档（.md/.csv），通过 Exists / Content / Evidence / Failure / Exclusion 五维核验。',
    ].join('\n'),
  }
}

export function buildCrossBorderWakerFlow(rawFlow: string): {
  readonly flowId: string
  readonly failurePolicy: 'completed-with-failures'
  readonly flowTitle: string
  readonly ownerExpertIds: readonly [string, string, string]
  readonly handoffContract: string
  readonly planSteps: readonly [string, string, string]
  readonly flowMarkdown: string
  readonly tableColumns: readonly string[]
  readonly tableRows: readonly (readonly string[])[]
} {
  const topic = rawFlow.replace(/^\/flow\s*/iu, '').trim() || '欧美新品从 1688 核价、头程材积测算到合规上架全链路 WakerFlow'
  const flowId = 'wf-cross-border-launch-v1'
  const rows: (readonly [string, string, string])[] = [
    ['1. Flow ID & Version', flowId, '唯一固化流程标识，支持跨事项重放'],
    ['2. Trigger（触发契约）', '手动 /flow 或立项事项激活', '显式触发，禁止后台静默自启动'],
    ['3. Input Schema（输入契约）', 'SKU 名称 + 售价$ + 采购¥ + 头程¥ + 外箱cm', '缺失参数时使用确定性基准值并明示'],
    ['4. Expert Chain（专家编排）', '契约(AGT-015) -> 通途(AGT-019) -> 安界(AGT-044)', '三棒岗位专家责任与边界隔离'],
    ['5. Deterministic Tools（确定性算子）', 'quote_csv + volumetric_shipping + listing_compliance', '100% 走本地确定性引擎核算'],
    ['6. Stage Gates（人工闸口）', 'Gate 1 核价签核 / Gate 2 包装确认 / Gate 3 合规放行', '未过人工闸口禁止进入源文件回写'],
    ['7. Failure Policy（容错降级）', 'completed-with-failures', '单步受阻时保留已完成阶段产物并具名标注阻塞原因'],
  ]
  const ownerExpertIds = ['AGT-015', 'AGT-019', 'AGT-044'] as const
  const handoffContract = 'AGT-015(1688阶梯报价单.csv) -> AGT-019(头程材积重核算表.md) -> AGT-044(欧美站点合规终审回执.md)'
  return {
    flowId,
    failurePolicy: 'completed-with-failures',
    flowTitle: `WakerFlow 七要素业务流：${topic.slice(0, 28)}`,
    ownerExpertIds,
    handoffContract,
    planSteps: [
      'Flow 阶段 1【契约 · ownerExpertId:AGT-015】：执行 1688 阶梯 MOQ 与 FOB 美元报价单算子 -> 产出 1688阶梯报价单.csv（Stage Gate 1）',
      'Flow 阶段 2【通途 · ownerExpertId:AGT-019】：接收报价单并执行外箱材积重与头程运费算子 -> 产出 头程材积重核算表.md（Stage Gate 2）',
      'Flow 阶段 3【安界 · ownerExpertId:AGT-044】：接收材积核算表并执行欧美站点违禁词扫描与 Outcome 5-Rubric 终验 -> 产出 欧美站点合规终审回执.md（Stage Gate 3 · completed-with-failures）',
    ],
    flowMarkdown: [
      `【WakerFlow 七要素跨境业务流】${topic}（Flow ID: ${flowId}）`,
      '- 编排链路：契约(AGT-015 采购核价) -> 通途(AGT-019 头程材积) -> 安界(AGT-044 合规终审)',
      '- 容错契约：completed-with-failures（任一子阶段被拒或超限不丢失前序已落盘产物）。',
    ].join('\n'),
    tableColumns: ['WakerFlow 七要素维度', '契约配置值', '治理与执行保障说明'],
    tableRows: rows,
  }
}
