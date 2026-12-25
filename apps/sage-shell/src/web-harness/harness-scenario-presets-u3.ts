/** Wave U3 (ADR-0715): 7 live App端 commercial closure scenarios + 2 specimen scenarios & 100% U3 demo fixtures. */
import type { Page } from '../product/app/desktop/desktop-home-content.js'
import type {
  AppealSupplementAttachmentDTO,
  AppealVerdictDetailDTO,
  UsageLedgerSnapshotDTO,
} from '../product/app/desktop/client/commerce-closure-parsers.js'
import type {
  StoreInterruptedCachedUnit,
  StorePartialDeliveryUnit,
} from '../product/app/desktop/extensions/store-run-closure-cards.js'
import type { HarnessScenarioWireOverrides } from './harness-scenario-presets.js'
import { M4_ENTERPRISE_ACCOUNTS } from './harness-scenario-presets-m4.js'

export type U3ScenarioId =
  | 'a13b-usage-ledger-refunds'
  | 'ds3-a05d-quote-expired'
  | 'ds3-a05e-topup-ready-resume'
  | 'ds3-a07f-interrupted-retry'
  | 'ds3-a08f-partial-delivery'
  | 'ds2-a10d-appeal-supplement-modal'
  | 'ds3-a10c-appeal-verdict-dual'
  | 's2-24-loading-button-specimen'
  | 'ds2-cards-lifecycle-specimen'

const U3_DEFS: ReadonlyArray<readonly [U3ScenarioId, string, Page, string]> = [
  ['a13b-usage-ledger-refunds', 'U3 · A13b 用量明细与退款记录', '用量与账单', 'A13 子视图：四卡汇总、筛选芯片、流水明细与 CSV 导出'],
  ['ds3-a05d-quote-expired', 'U3 · DS3-A05d 报价已过期与原账户重算', '新任务', '30 分钟超时释预留、保留 5 张原图缓存与重新获取报价'],
  ['ds3-a05e-topup-ready-resume', 'U3 · DS3-A05e 加购到账后免重传续跑', '新任务', '绿色到账确认条、刷新余额与确认并开始运行'],
  ['ds3-a07f-interrupted-retry', 'U3 · DS3-A07f 运行中断缓存与免重传续跑', '新任务', '已缓存 2/5 张、实扣 0 credits 保护与从第 3 张续跑'],
  ['ds3-a08f-partial-delivery', 'U3 · DS3-A08f 部分交付与按合格计费', '新任务', '4 张合格实扣 40 credits、1 张未合格退回 10 credits'],
  ['ds2-a10d-appeal-supplement-modal', 'U3 · DS2-A10d 补充申诉材料弹窗', '新任务', '480px 居中磨砂弹窗、锁定原主张与补充举证上传'],
  ['ds3-a10c-appeal-verdict-dual', 'U3 · DS3-A10c 申诉终局双态对照', '新任务', '成立退费与维持原判双态切换与 A13b 退款流水联动'],
  ['s2-24-loading-button-specimen', 'U3 · S2-24 按钮与同步加载态规范标本', '新任务', '提交中实心锁定按钮与未读余额骨架/—规范标本'],
  ['ds2-cards-lifecycle-specimen', 'U3 · DS2-Cards 会话工作流卡片全状态标本', '新任务', '8 态工作流商业闭环卡片全状态参照板（主责：律衡）'],
]

export const U3_SCENARIO_IDS: readonly U3ScenarioId[] = U3_DEFS.map((row) => row[0])

export const U3_SCENARIO_DEFAULT_PAGE: Readonly<Record<U3ScenarioId, Page>> = Object.fromEntries(
  U3_DEFS.map(([id, , page]) => [id, page]),
) as Record<U3ScenarioId, Page>

export const U3_SCENARIO_META: ReadonlyArray<{
  readonly id: U3ScenarioId
  readonly label: string
  readonly defaultPage: Page
  readonly summary: string
}> = U3_DEFS.map(([id, label, defaultPage, summary]) => ({ id, label, defaultPage, summary }))

export const U3_STREAM_FRAMES: Readonly<Record<U3ScenarioId, readonly Record<string, unknown>[]>> = Object.fromEntries(
  U3_SCENARIO_IDS.map((id) => [id, [{ text: `已加载商业闭环场景 ${id}。` }]]),
) as unknown as Record<U3ScenarioId, readonly Record<string, unknown>[]>

export const U3_CACHED_IMAGES: readonly string[] = [
  '主图-01.jpg',
  '主图-02.jpg',
  '场景-03.jpg',
  '场景-04.jpg',
  '细节-05.jpg',
]

export const U3_LEDGER_FIXTURE: UsageLedgerSnapshotDTO = {
  summary: {
    periodLabel: '2026-12-01 至 2026-12-31',
    accountLabel: '众妙之门 · 企业（Teams 共享池）',
    spentCredits: 1180,
    reservedCredits: 120,
    refundedCredits: 60,
    availableCredits: 6820,
    syncComplete: true,
  },
  syncedAt: '2026-12-24 11:20',
  entries: [
    {
      entryId: 'led-rf-122409',
      referenceNo: '#RF-122409',
      occurredAt: '12-24 11:20',
      title: '申诉成立退费 · 吸奶器主图合规审核',
      detail: '场景-03.jpg 第 3 条复核改判，原实扣 10 credits 退回企业池 · 主责：律衡',
      kind: 'refund',
      statusLabel: '已退费',
      creditsDelta: 10,
      creditsDisplay: '+10 credits',
      leadExpert: '律衡',
      runId: 'run-u3-audit-01',
    },
    {
      entryId: 'led-cg-122404',
      referenceNo: '#CG-122404',
      occurredAt: '12-24 10:42',
      title: '工业级内容审核 · 吸奶器主图合规审核',
      detail: '交付 4 张合格（10 credits/张），细节-05.jpg 不合格未计费（退回预留 10 credits）',
      kind: 'charge',
      statusLabel: '按合格实扣',
      creditsDelta: -40,
      creditsDisplay: '-40 credits',
      leadExpert: '律衡',
      runId: 'run-u3-audit-01',
    },
    {
      entryId: 'led-rl-122318',
      referenceNo: '#RL-122318',
      occurredAt: '12-23 18:15',
      title: '运行异常中断自动释放 · 北美站竞品图核验',
      detail: '网络超时中断未交付结果，预留 50 credits 已全额释放回账户',
      kind: 'release',
      statusLabel: '已释放',
      creditsDelta: 50,
      creditsDisplay: '+50 credits',
      leadExpert: '律衡',
    },
    {
      entryId: 'led-cg-122201',
      referenceNo: '#CG-122201',
      occurredAt: '12-22 15:08',
      title: '德国站 Listing 批量发布与同步',
      detail: '12 条 SKU 德语合规校验与 ERP 字段映射 · 全部合格交付',
      kind: 'charge',
      statusLabel: '已扣费',
      creditsDelta: -120,
      creditsDisplay: '-120 credits',
      leadExpert: '律衡',
    },
    {
      entryId: 'led-rs-122103',
      referenceNo: '#RS-122103',
      occurredAt: '12-21 09:30',
      title: '独立站经营诊断 · 欧洲站 Q1 复盘',
      detail: '进行中任务额度预留（交付合格后按实际项数核销）',
      kind: 'reserve',
      statusLabel: '预留中',
      creditsDelta: 120,
      creditsDisplay: '120 credits',
    },
    {
      entryId: 'led-tr-121807',
      referenceNo: '#TR-121807',
      occurredAt: '12-18 14:11',
      title: '首次免费试用抵扣 · 工业级内容审核',
      detail: '新人 5 张免费额度全额抵扣（原价 50 credits）',
      kind: 'trial',
      statusLabel: '免费抵扣',
      creditsDelta: 0,
      creditsDisplay: '0 credits',
      leadExpert: '律衡',
    },
  ],
}

export const U3_A07F_CACHED_UNITS: readonly StoreInterruptedCachedUnit[] = [
  { position: 1, filename: '主图-01.jpg', statusLabel: '已生成草稿' },
  { position: 2, filename: '主图-02.jpg', statusLabel: '已生成草稿' },
]

export const U3_A08F_UNITS: readonly StorePartialDeliveryUnit[] = [
  { position: 1, filename: '主图-01.jpg', summary: '纯白底合规 · 通过', qualified: true, chargedCredits: 10, refundedCredits: 0 },
  { position: 2, filename: '主图-02.jpg', summary: '含英文功能标注 · 不符合 1 项', qualified: true, chargedCredits: 10, refundedCredits: 0 },
  { position: 3, filename: '场景-03.jpg', summary: '第 3 条安全距离无法判断', qualified: true, chargedCredits: 10, refundedCredits: 0 },
  { position: 4, filename: '场景-04.jpg', summary: '母婴场景合规 · 通过', qualified: true, chargedCredits: 10, refundedCredits: 0 },
  { position: 5, filename: '细节-05.jpg', summary: '原图分辨率低于 800px，无法生成有效审核报告', qualified: false, chargedCredits: 0, refundedCredits: 10 },
]

export const U3_A10D_ATTACHMENTS: readonly AppealSupplementAttachmentDTO[] = [
  {
    fileId: 'att-u3-spec-01',
    filename: '婴儿床标准尺寸规格书-US.pdf',
    sizeLabel: '1.2 MB',
    note: '含 CPSC 护栏高度参照数据',
    ready: true,
  },
  {
    fileId: 'att-u3-ruler-02',
    filename: '场景-03-标尺比例标注图.png',
    sizeLabel: '840 KB',
    note: '标注暖光灯至护栏实测 48cm',
    ready: true,
  },
]

export const U3_A10C_VERDICTS: {
  readonly approved: AppealVerdictDetailDTO
  readonly rejected: AppealVerdictDetailDTO
} = {
  approved: {
    outcome: 'appeal_approved',
    referenceNo: '#RF-122409',
    decidedAt: '12-24 11:20',
    headline: '退费已到账：原实扣 10 credits 已原路退回「众妙之门 · 企业」共享池',
    creditsLabel: '+10 credits',
    targetSubject: '场景-03.jpg · 第 3 条（暖光灯与婴儿头部安全距离）',
    basisLabel: '运营复核理由',
    basisText: '结合补充的婴儿床护栏规格书与标尺图，确认安全距离可准确测算，原「无法判断」结论不准确，已由律衡同步修正报告。',
  },
  rejected: {
    outcome: 'appeal_rejected',
    referenceNo: '#AP-20261202-03',
    decidedAt: '12-24 11:20',
    reviewerLabel: '复核专员 + 律衡联合复核',
    headline: '计费状态：维持该张实扣 10 credits（本运行单次申诉已完结）',
    creditsLabel: '实扣 10 credits',
    targetSubject: '场景-03.jpg · 第 3 条',
    basisLabel: '维持原判依据',
    basisText: '补充标尺图中的暖光灯与婴儿床护栏处于不同景深平面，广角透视导致比例换算误差超过 ±18%，仍无法作为 Amazon 北美站合规通过依据。',
    suggestionText: '建议补拍正侧面平视场景图后，单独重审该张图片（仅需 10 credits）。',
  },
}

const AT_1 = '2026-12-24T10:31:00.000Z'
const AT_2 = '2026-12-24T10:42:00.000Z'
const EMPTY_APPROVALS = { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null }

export function buildU3ScenarioWireState(scenarioId: U3ScenarioId): HarnessScenarioWireOverrides {
  const assistantIntro: Readonly<Record<U3ScenarioId, string>> = {
    'a13b-usage-ledger-refunds': '已打开用量明细与退款记录视图。',
    'ds3-a05d-quote-expired': '上一份报价已超过 30 分钟有效期并自动释放预留，请重新计算报价后再启动审核。',
    'ds3-a05e-topup-ready-resume': '检测到你的 credits 已补足，5 张待审图片也已保留在会话中。确认后我将立即继续执行「工业级内容审核」。',
    'ds3-a07f-interrupted-retry': '审核第 3 张（场景-03.jpg）时连接超时，前 2 张结果与 5 张原图均已本地缓存，本次实扣 0 credits。',
    'ds3-a08f-partial-delivery': '已完成 5 张图片审核：其中 4 张交付合格审核报告，第 5 张（细节-05.jpg）因原图清晰度不达标未生成报告，系统已按合格数量实扣并自动退回差额。',
    'ds2-a10d-appeal-supplement-modal': '申诉单 #AP-20261202-03 正在运营复核中，可在补充窗口内追加举证材料。',
    'ds3-a10c-appeal-verdict-dual': '申诉单 #AP-20261202-03 已完成终局判定，可在下方切换查看「成立退费」与「维持原判」对照态。',
    's2-24-loading-button-specimen': 'S2-24 按钮、列表与同步加载态规范标本已就绪。',
    'ds2-cards-lifecycle-specimen': 'DS2-Cards 会话内工作流卡片全状态规范板（主责：律衡）已就绪。',
  }

  return {
    execution: 'idle',
    lastTurnEnd: 'completed',
    streamBroken: false,
    billingAccounts: M4_ENTERPRISE_ACCOUNTS,
    transcript: [
      {
        role: 'user',
        text: '帮我审核这 5 张吸奶器主图和场景图，看看能不能上 Amazon 北美站。',
        source: 'history',
        at: AT_1,
        attachments: [],
        messageRef: `req-${scenarioId}-1`,
      },
      {
        role: 'assistant',
        text: assistantIntro[scenarioId],
        source: 'history',
        at: AT_2,
        attachments: [],
      },
    ],
    turns: [],
    toolResults: { state: 'read', results: [] },
    sessionApprovals: EMPTY_APPROVALS,
    suggestions: ['查看合规规则明细', '导出审核摘要'],
  }
}
