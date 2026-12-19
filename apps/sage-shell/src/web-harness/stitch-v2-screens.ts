import type { Page } from '../product/app/desktop/desktop-home-content.js'
import type { HarnessScenarioId } from './url-state.js'

declare const __SAGE_HARNESS_BUNDLED_BASELINES__: boolean | undefined

interface GlobalWithStitchV2PngFlag {
  readonly __SAGE_STITCH_V2_PNG_ENABLED__?: boolean
}

export interface StitchV2AppScreenMeta {
  readonly screenId: string
  readonly code: string
  readonly label: string
  readonly appPage: Page
  readonly harnessScenario: HarnessScenarioId
  readonly width: number
  readonly height: number
}

export const STITCH_V2_APP_SCREENS: readonly StitchV2AppScreenMeta[] = [
  { screenId: "node_6413448376676810961", code: "01", label: "登录", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_3123305812205811806", code: "01b", label: "启动安全门控（数据根归属维护与校验失败）", appPage: "新任务", harnessScenario: "01b-startup-gate", width: 1440, height: 1024 },
  { screenId: "node_11936957703899832161", code: "02", label: "首次引导", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_7122358522196340610", code: "03", label: "新建任务", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_15460628564811041309", code: "03b", label: "首页未配置模型凭证引导态（CredentialGuideCard）", appPage: "新任务", harnessScenario: "03b-credential-guide", width: 1440, height: 1024 },
  { screenId: "node_14815701862067649235", code: "03c", label: "新建任务（标准 · 稳重主题对照）", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_17303802672359014592", code: "04", label: "新任务模板库", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_17415680257413329568", code: "14", label: "本月额度已用完", appPage: "用量与账单", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_8555411049583612665", code: "15", label: "进行中总览", appPage: "进行中", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_7307877746428915611", code: "15b", label: "全部任务列表", appPage: "全部任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_18230488464774649683", code: "16", label: "工作区总览", appPage: "工作区", harnessScenario: "16c-workspace-undo-stack", width: 1440, height: 1024 },
  { screenId: "node_3554431737365149357", code: "16b", label: "工作区详情与规则编辑", appPage: "工作区", harnessScenario: "16c-workspace-undo-stack", width: 1440, height: 1024 },
  { screenId: "node_7974395619070671668", code: "16c", label: "工作区文件下钻与撤销写回堆栈", appPage: "工作区", harnessScenario: "16c-workspace-undo-stack", width: 1440, height: 1024 },
  { screenId: "node_10885075140697103321", code: "21", label: "多专家编排视图", appPage: "编排视图", harnessScenario: "21-multi-expert-dag", width: 1440, height: 1024 },
  { screenId: "node_14225144782582659285", code: "23", label: "内容审核结果卡", appPage: "新任务", harnessScenario: "s23-content-review-partial", width: 1440, height: 1024 },
  { screenId: "node_5737321475447876505", code: "25", label: "侧栏账号浮层与菜单", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_3419772837765231388", code: "25b", label: "侧栏左下角实时用量浮层", appPage: "用量与账单", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_14737326481006823184", code: "26", label: "全局搜索", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_16841272954448933559", code: "27", label: "专家目录", appPage: "专家", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_6069285534699723176", code: "28", label: "专家团队", appPage: "专家", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_12379651102515818588", code: "32", label: "新建专家向导", appPage: "专家", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_18010786260163985697", code: "32b", label: "新建专家向导（能力组装与第 6 步测试验证）", appPage: "专家", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_5472343927034845842", code: "33", label: "专家资料与协作网络", appPage: "专家", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_11378458243446537301", code: "39", label: "知识中心", appPage: "知识中心", harnessScenario: "39b-external-kb-6layer", width: 1440, height: 1024 },
  { screenId: "node_12852286949908843546", code: "39b", label: "外部知识库创建与资料范围编辑弹窗（UI-05 完整态）", appPage: "知识中心", harnessScenario: "39b-external-kb-6layer", width: 1440, height: 1024 },
  { screenId: "node_10397490781725912280", code: "41", label: "知识图谱", appPage: "知识中心", harnessScenario: "39b-external-kb-6layer", width: 1440, height: 1024 },
  { screenId: "node_5733342841184248789", code: "42", label: "知识中心 › 授权范围", appPage: "知识中心", harnessScenario: "39b-external-kb-6layer", width: 1440, height: 1024 },
  { screenId: "node_18357848653277011433", code: "45", label: "技能详情抽屉", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_10240129445266952018", code: "48", label: "收件（待我决定）", appPage: "收件", harnessScenario: "48-48b-inbox-triage-and-channels", width: 1440, height: 1024 },
  { screenId: "node_17557154370774274712", code: "48b", label: "收件渠道配置抽屉（飞书/企微/文件通道）", appPage: "收件", harnessScenario: "48-48b-inbox-triage-and-channels", width: 1440, height: 1024 },
  { screenId: "node_9455389801435077729", code: "54", label: "成果", appPage: "成果", harnessScenario: "55b-excel-cell-diff", width: 1440, height: 1024 },
  { screenId: "node_13802144846580385331", code: "55", label: "成果预览", appPage: "成果", harnessScenario: "55b-excel-cell-diff", width: 1440, height: 1024 },
  { screenId: "node_9176546572798071954", code: "55b", label: "内置表格交付隔离审查窗（单元格级 Diff 与红线核验）", appPage: "成果", harnessScenario: "55b-excel-cell-diff", width: 1440, height: 1024 },
  { screenId: "node_1862025252193715826", code: "56", label: "成果沉淀为自动化规则", appPage: "自动化", harnessScenario: "56-58-automation-3way", width: 1440, height: 1024 },
  { screenId: "node_15732003075981349621", code: "57", label: "自动化", appPage: "自动化", harnessScenario: "56-58-automation-3way", width: 1440, height: 1024 },
  { screenId: "node_13323467976136845628", code: "58", label: "自动化运行历史与规则详情", appPage: "自动化", harnessScenario: "56-58-automation-3way", width: 1440, height: 1024 },
  { screenId: "node_1053840821837595999", code: "61", label: "通知中心", appPage: "通知中心", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_3577048563965316957", code: "65", label: "加购（跳转官网）", appPage: "用量与账单", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_5121386754694372002", code: "68", label: "设置与外观", appPage: "账号与设置", harnessScenario: "streaming-chat", width: 1440, height: 1063 },
  { screenId: "node_17833792154872234352", code: "68b", label: "切换主题页（已切换为 时尚 · 编辑）", appPage: "账号与设置", harnessScenario: "81-enterprise-offboarding", width: 1440, height: 1024 },
  { screenId: "node_4616004870074594912", code: "69", label: "多端登录与权限安全设置", appPage: "账号与设置", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_2668846073739404604", code: "70", label: "设置 › 模型与推理偏好", appPage: "账号与设置", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_5199859330930773204", code: "71", label: "设置 › 长期记忆管理", appPage: "账号与设置", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_8414691721539336194", code: "72", label: "设置 › 快捷键配置", appPage: "账号与设置", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_10260211817254257464", code: "73", label: "设置 › 帮助与诊断", appPage: "账号与设置", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_3186578091939262897", code: "74", label: "设置 › 个人资料（左下角账号直达）", appPage: "账号与设置", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_11915207201387140855", code: "75", label: "设置 › 通知与勿扰", appPage: "账号与设置", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_10912564925155996054", code: "76", label: "设置 › 工具目录", appPage: "账号与设置", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_802778235240470220", code: "77", label: "企业策略与审计", appPage: "账号与设置", harnessScenario: "81-enterprise-offboarding", width: 1440, height: 1024 },
  { screenId: "node_16760468328976603022", code: "78", label: "设置 › 关于 Sage 与更新", appPage: "账号与设置", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_2113004259566864398", code: "79", label: "设置 › 企业成员与角色", appPage: "账号与设置", harnessScenario: "81-enterprise-offboarding", width: 1440, height: 1024 },
  { screenId: "node_17750512257068555225", code: "80", label: "设置 › 企业额度分配", appPage: "账号与设置", harnessScenario: "81-enterprise-offboarding", width: 1440, height: 1024 },
  { screenId: "node_877352763481513301", code: "81", label: "设置 › 成员离职与资产交接", appPage: "账号与设置", harnessScenario: "81-enterprise-offboarding", width: 1440, height: 1024 },
  { screenId: "node_9733762849727246509", code: "82", label: "确认弹窗与撤销提示条", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_17137084656745539887", code: "83", label: "四类通用异常态", appPage: "新任务", harnessScenario: "s83-honest-errors", width: 1440, height: 1024 },
  { screenId: "node_2837468642973585779", code: "98", label: "深色模式任务详情", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_16024185483537330122", code: "98-E1", label: "深色 · 工作流详情抽屉（展开全部）", appPage: "工作流", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_11512468671362175200", code: "98-E2", label: "深色 · 扩展包详情抽屉（已安装）", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_7741730816714966489", code: "98-E3", label: "深色 · 连接器详情抽屉", appPage: "扩展", harnessScenario: "a17-a18-connectors-4states", width: 1440, height: 1024 },
  { screenId: "node_10181055249037503041", code: "98-E4", label: "深色 · 技能详情抽屉", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_10599607239555614605", code: "98-S1", label: "深色 · 会话输出契约与行动接缝", appPage: "新任务", harnessScenario: "a08b-link-fuse-fallback", width: 1440, height: 1024 },
  { screenId: "node_9300534118453260936", code: "98-S2", label: "深色 · 独立站经营诊断卡（查算分离）", appPage: "新任务", harnessScenario: "a08c-missing-spend-roi-fuse", width: 1440, height: 1024 },
  { screenId: "node_7755926201400737356", code: "98-S3", label: "深色 · 市场洞察证据分级与来源高亮", appPage: "新任务", harnessScenario: "a08d-market-insights-evidence", width: 1440, height: 1024 },
  { screenId: "node_17596985140878073932", code: "98-S4", label: "深色 · 内容审核结果卡", appPage: "新任务", harnessScenario: "s23-content-review-partial", width: 1440, height: 1024 },
  { screenId: "node_14698885985268984499", code: "98-S5", label: "深色 · 会话内上传与补充输入（1024 窄屏）", appPage: "新任务", harnessScenario: "streaming-chat", width: 1024, height: 900 },
  { screenId: "node_233162567945495784", code: "98b", label: "深色模式 ActionDock 高危审批", appPage: "新任务", harnessScenario: "action-dock-approval", width: 1440, height: 1024 },
  { screenId: "node_5934828520312074784", code: "99", label: "深色模式设置 › 个人资料与用量", appPage: "账号与设置", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_16589590378450483408", code: "101", label: "窄窗口 1024 任务详情", appPage: "新任务", harnessScenario: "streaming-chat", width: 1024, height: 900 },
  { screenId: "node_1768052018873767049", code: "104", label: "极窄窗口 800 任务详情", appPage: "新任务", harnessScenario: "streaming-chat", width: 800, height: 900 },
  { screenId: "node_2344273444635562040", code: "105", label: "极窄窗口 800 ActionDock 与并行子运行", appPage: "新任务", harnessScenario: "A07d-parallel-subruns", width: 800, height: 900 },
  { screenId: "node_1116639642667508246", code: "106", label: "极窄窗口 800 设置与企业管理", appPage: "账号与设置", harnessScenario: "81-enterprise-offboarding", width: 800, height: 900 },
  { screenId: "node_8011847072697750284", code: "107", label: "极窄窗口 800 会话输出契约与行动接缝", appPage: "新任务", harnessScenario: "a08b-link-fuse-fallback", width: 800, height: 900 },
  { screenId: "node_2323708994817056889", code: "108", label: "极窄窗口 800 独立站经营诊断卡", appPage: "新任务", harnessScenario: "a08c-missing-spend-roi-fuse", width: 800, height: 900 },
  { screenId: "node_4683685695633947521", code: "109", label: "极窄窗口 800 市场洞察证据分级与来源高亮", appPage: "新任务", harnessScenario: "a08d-market-insights-evidence", width: 800, height: 900 },
  { screenId: "node_12190861969561896338", code: "110", label: "极窄窗口 800 内容审核结果卡", appPage: "新任务", harnessScenario: "s23-content-review-partial", width: 800, height: 900 },
  { screenId: "node_8551278938256812716", code: "A01", label: "工作流", appPage: "工作流", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_12161114485164670418", code: "A01b", label: "工作流 › 市场", appPage: "新任务", harnessScenario: "01b-startup-gate", width: 1440, height: 1024 },
  { screenId: "node_17493992275912914426", code: "A01c", label: "市场工作流详情抽屉（多语言 Listing 本地化）", appPage: "工作流", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_1256867964204695381", code: "A01p", label: "扩展管理 › 市场空态占位（四期前）", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_18115711018931527600", code: "A02", label: "详情抽屉（工业级内容审核）", appPage: "工作流", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_2747812994944858937", code: "A02b", label: "详情抽屉（展开全部区块）", appPage: "工作流", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_15864233562769844432", code: "A02c", label: "详情抽屉 › 接入其他 AI 工具（已复制）", appPage: "工作流", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_2883908842700134618", code: "A03", label: "详情抽屉（筹备中 · 商品分镜）", appPage: "工作流", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_14742076851742436615", code: "A04", label: "详情抽屉浮层（1024 窄窗口）", appPage: "工作流", harnessScenario: "a20c-store-access-plan", width: 1024, height: 996 },
  { screenId: "node_17636792941153448861", code: "A04b", label: "Composer 斜杠命令与高阶参数浮层", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_11189239974852120845", code: "A05", label: "会话报价卡（待确认）", appPage: "新任务", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_6063321457949449389", code: "A05b", label: "会话报价卡（余额不足）", appPage: "新任务", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_18093455824781416589", code: "A05c", label: "工作流三步商品确认报价卡（用户情绪分析样板）", appPage: "新任务", harnessScenario: "A05c-sentiment-3step-quote", width: 1440, height: 1024 },
  { screenId: "node_9112274483468860209", code: "A06", label: "会话 Plan Card 计划与步骤编辑态", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_12399757663484004788", code: "A06b", label: "会话内工作流上传与补充输入", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_9285299055372859526", code: "A07", label: "会话运行中", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_14448760317705818188", code: "A07b", label: "会话运行中取消后", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_6800565759867136839", code: "A07c", label: "会话 ActionDock 高危审批与澄清提问态", appPage: "新任务", harnessScenario: "action-dock-approval", width: 1440, height: 1024 },
  { screenId: "node_9479045001780835633", code: "A07d", label: "会话多专家并行子运行态", appPage: "新任务", harnessScenario: "A07d-parallel-subruns", width: 1440, height: 1024 },
  { screenId: "node_17938895866999323449", code: "A07e", label: "会话首次连接店铺跳转引导态（WP8.2）", appPage: "新任务", harnessScenario: "A07e-first-connector-guide", width: 1440, height: 1024 },
  { screenId: "node_12541961277612317876", code: "A08", label: "会话审核报告与交付", appPage: "新任务", harnessScenario: "a08e-compliance-gate", width: 1440, height: 1089 },
  { screenId: "node_4083787565358078263", code: "A08b", label: "会话输出契约与行动接缝", appPage: "新任务", harnessScenario: "a08b-link-fuse-fallback", width: 1440, height: 1024 },
  { screenId: "node_15704219337797919791", code: "A08c", label: "独立站经营诊断卡（查算分离）", appPage: "新任务", harnessScenario: "a08c-missing-spend-roi-fuse", width: 1440, height: 1024 },
  { screenId: "node_5540989374736749866", code: "A08d", label: "市场洞察证据分级与来源高亮", appPage: "新任务", harnessScenario: "a08d-market-insights-evidence", width: 1440, height: 1024 },
  { screenId: "node_596384768125251580", code: "A08e", label: "工作流三件交付、样本三档与律衡复核门禁页（用户情绪分析）", appPage: "新任务", harnessScenario: "a08e-compliance-gate", width: 1440, height: 1024 },
  { screenId: "node_3373369438450972353", code: "A08f", label: "会话确定性业务核算卡（四大跨境核算器契约）", appPage: "新任务", harnessScenario: "a08f-calculators-pass-and-abstain", width: 1280, height: 1024 },
  { screenId: "node_10628344987167959900", code: "A09", label: "会话申诉弹窗", appPage: "新任务", harnessScenario: "a08e-compliance-gate", width: 1440, height: 1024 },
  { screenId: "node_12944188790444619555", code: "A10a", label: "会话 Side-Chat 侧边追问抽屉", appPage: "新任务", harnessScenario: "A10a-side-chat", width: 1440, height: 1024 },
  { screenId: "node_14072270191307377621", code: "A10b", label: "会话 · 申诉中", appPage: "新任务", harnessScenario: "a08e-compliance-gate", width: 1440, height: 1024 },
  { screenId: "node_5420138608378656218", code: "A11", label: "会话伴生浏览器实时预览面板", appPage: "新任务", harnessScenario: "A11-companion-browser", width: 1440, height: 1024 },
  { screenId: "node_6023778055279502451", code: "A12", label: "会话断网只读、未落盘保底与重试态", appPage: "新任务", harnessScenario: "A12-offline-resilience", width: 1440, height: 1024 },
  { screenId: "node_13479630322728804461", code: "A13", label: "账号与设置 › 用量与账单", appPage: "用量与账单", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_10803004661731719531", code: "A14", label: "扩展管理 › 扩展包", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_7b6dfb33-d41b-4ef2-8303-99793d9065f3", code: "A14b", label: "扩展管理 › 扩展包 · 读取失败", appPage: "扩展", harnessScenario: "s83-honest-errors", width: 1440, height: 900 },
  { screenId: "node_4935648391808139151", code: "A14c", label: "扩展管理 › 扩展包 · 刷新失败", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_612012597851293144", code: "A15", label: "扩展管理 › 技能", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_7596196978219764986", code: "A16", label: "扩展包详情抽屉（已安装）", appPage: "工作区", harnessScenario: "16c-workspace-undo-stack", width: 1440, height: 1024 },
  { screenId: "node_15820989902671042435", code: "A16b", label: "扩展包卸载影响确认与对象内单步操作恢复（UI-11）", appPage: "工作区", harnessScenario: "16c-workspace-undo-stack", width: 1440, height: 1024 },
  { screenId: "node_12416808920130513237", code: "A17", label: "扩展管理 › 连接器", appPage: "扩展", harnessScenario: "a17-a18-connectors-4states", width: 1440, height: 1036 },
  { screenId: "node_3160054960252460928", code: "A18", label: "连接器详情抽屉", appPage: "扩展", harnessScenario: "a17-a18-connectors-4states", width: 1440, height: 1024 },
  { screenId: "node_18254295588583364292", code: "A18b", label: "连接配置、授权与分步反馈", appPage: "扩展", harnessScenario: "a17-a18-connectors-4states", width: 1440, height: 1024 },
  { screenId: "node_1181037901457448563", code: "A20", label: "扩展管理 › 市场 › 扩展包", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_13399113581861811938", code: "A20b", label: "扩展管理 › 市场 › 扩展包 · 安装失败", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_13241942479274263746", code: "A20c", label: "扩展管理 › Store 接入计划核验与四态回执抽屉（ADR-0687）", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1280, height: 1024 },
  { screenId: "node_1503490415457888794", code: "A21", label: "市场扩展包详情抽屉（未安装）", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_16001313776044792327", code: "A21b", label: "市场扩展包详情抽屉 · 安装失败", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 1024 },
  { screenId: "node_14072270191307376573", code: "A22/A22b", label: "进行中 · 工作流任务与交付状态", appPage: "进行中", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_3413191178452574397", code: "DS1-A2", label: "当前计费账户选择器（展开态）", appPage: "用量与账单", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_4450549049772811235", code: "DS1-A3", label: "首次计费账户选择引导", appPage: "用量与账单", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_15596539714661900507", code: "DS1-A4", label: "切换计费账户确认弹窗", appPage: "用量与账单", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_13744553329406948605", code: "DS1-A5a", label: "计费账户失效（已回退个人账户）", appPage: "用量与账单", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_13136419000540660897", code: "DS1-A5b", label: "计费账户不可用与未选择状态", appPage: "用量与账单", harnessScenario: "a05-quote-low-balance", width: 1440, height: 900 },
  { screenId: "node_15523690858812541383", code: "DS1-A5c", label: "没有可用计费账户状态", appPage: "用量与账单", harnessScenario: "a05-quote-low-balance", width: 1440, height: 900 },
  { screenId: "node_14391102440108881447", code: "DS1-A6a", label: "企业报价卡（成员共享额度用完）", appPage: "新任务", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_16132621065240075076", code: "DS1-A6b", label: "企业报价卡（成员遇企业余额不足）", appPage: "新任务", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_2152933180788739069", code: "DS1-A6c", label: "企业报价卡（管理员余额不足与无席位共享）", appPage: "新任务", harnessScenario: "a05-quote-low-balance", width: 1440, height: 1024 },
  { screenId: "node_16531025927211659089", code: "DS1-B1a", label: "云端 Store 连不上（首次进入整板）", appPage: "扩展", harnessScenario: "s83-honest-errors", width: 1440, height: 900 },
  { screenId: "node_664353676965731951", code: "DS1-B1b", label: "云端 Store 连接中断（中途断网本地只读）", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 900 },
  { screenId: "node_11320230824777634170", code: "DS1-B2a", label: "工作流目录刷新失败（保留上次读取结果）", appPage: "工作流", harnessScenario: "a20c-store-access-plan", width: 1440, height: 900 },
  { screenId: "node_13293113854413320131", code: "DS1-B2b", label: "工作流目录无法读取（无缓存整板）", appPage: "工作流", harnessScenario: "s83-honest-errors", width: 1440, height: 900 },
  { screenId: "node_5195905806537598379", code: "DS1-B3a", label: "登录与账户关联异常（未登录 · 失效 · 未关联网站）", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 900 },
  { screenId: "node_4403927691144129761", code: "DS1-B3b", label: "Store 权限与环境异常（未开内测 · 登录被拒 · 未配置）", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 900 },
  { screenId: "node_15228504042203928016", code: "DS1-B4", label: "云端 Store 连接加载中与超时取消", appPage: "扩展", harnessScenario: "a20c-store-access-plan", width: 1440, height: 900 },
  { screenId: "node_2853003068094731285", code: "DS1-B5", label: "余额与账户同步失败及离线禁写", appPage: "用量与账单", harnessScenario: "a05-quote-low-balance", width: 1440, height: 900 },
  { screenId: "node_17258961242807656587", code: "T01", label: "主题对照 › 标准 · 稳重 (sage)", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_16753618787873932216", code: "T02", label: "主题对照 › 新锐 · 电光 (sharp-electric)", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_4095843250991807627", code: "T03", label: "主题对照 › 舒适 · 易读 (comfortable-legible)", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_5952037108854074072", code: "T04", label: "主题对照 › 极简 · 专注 (minimal-focus)", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_7236367263549140873", code: "T05", label: "动态字号 › 超大号 (x-large 13–34px)", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_17037796009839463434", code: "T06", label: "深色对照 › 标准 · 稳重 (sage dark)", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_1366577412977359955", code: "T07", label: "深色对照 › 新锐 · 电光 (sharp-electric dark)", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_12793020925077369010", code: "T08", label: "深色对照 › 舒适 · 易读 (comfortable-legible dark)", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
  { screenId: "node_12583455702560583680", code: "T09", label: "深色对照 › 极简 · 专注 (minimal-focus dark)", appPage: "新任务", harnessScenario: "streaming-chat", width: 1440, height: 1024 },
]

const BY_SCREEN_ID = new Map<string, StitchV2AppScreenMeta>(STITCH_V2_APP_SCREENS.map((s) => [s.screenId, s]))
const BY_CODE_LOWER = new Map<string, StitchV2AppScreenMeta>(STITCH_V2_APP_SCREENS.map((s) => [s.code.toLowerCase(), s]))

const PRIMARY_PAGE_CODE: Readonly<Record<Page, string>> = {
  '新任务': 'a07',
  '收件': '47',
  '进行中': '49',
  '成果': '54',
  '全部任务': '50',
  '工作流': 'a01',
  '工作区': '15',
  '专家': '30',
  '知识中心': '39',
  '自动化': '56',
  '扩展': 'a14',
  '通知中心': '51',
  '用量与账单': '65',
  '账号与设置': '68',
  '编排视图': '21',
  '搜索': '26',
  '协作': '33',
  '专家团队': '33',
  '专家协作网络': '33',
  '新建专家': '32',
}

export function areStitchBaselinesAvailable(): boolean {
  if (typeof __SAGE_HARNESS_BUNDLED_BASELINES__ !== 'undefined' && __SAGE_HARNESS_BUNDLED_BASELINES__ === true) {
    return true
  }
  return (globalThis as unknown as GlobalWithStitchV2PngFlag).__SAGE_STITCH_V2_PNG_ENABLED__ === true
}

export function findStitchV2ScreenByRef(refScreen: string): StitchV2AppScreenMeta | null {
  const trimmed = refScreen.trim()
  if (trimmed === '') return null
  return BY_SCREEN_ID.get(trimmed) ?? BY_CODE_LOWER.get(trimmed.toLowerCase()) ?? null
}

export function resolveStitchV2Screen(
  scenario: HarnessScenarioId,
  page: Page,
  refScreen = '',
): { readonly screen: StitchV2AppScreenMeta; readonly autoMatched: boolean } {
  const explicit = findStitchV2ScreenByRef(refScreen)
  if (explicit !== null) return { screen: explicit, autoMatched: false }
  const rawToken = (/^([0-9a-z]+)/iu.exec(scenario)?.[1] ?? '').toLowerCase()
  const token = /^s\d+$/u.test(rawToken) ? rawToken.slice(1) : rawToken
  const byToken = BY_CODE_LOWER.get(token)
  if (byToken !== undefined && byToken.appPage === page) return { screen: byToken, autoMatched: true }
  if (scenario === 'streaming-chat') {
    const primary = BY_CODE_LOWER.get(PRIMARY_PAGE_CODE[page])
    if (primary !== undefined) return { screen: primary, autoMatched: true }
  }
  const exactPair = STITCH_V2_APP_SCREENS.find((item) => item.harnessScenario === scenario && item.appPage === page)
  if (exactPair !== undefined) return { screen: exactPair, autoMatched: true }
  const byPage = BY_CODE_LOWER.get(PRIMARY_PAGE_CODE[page]) ?? STITCH_V2_APP_SCREENS.find((item) => item.appPage === page)
  return { screen: byPage ?? STITCH_V2_APP_SCREENS[0]!, autoMatched: true }
}
