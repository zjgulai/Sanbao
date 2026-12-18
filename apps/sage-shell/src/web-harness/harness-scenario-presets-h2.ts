import type { ExcelDiffReviewView } from '../appservice/contracts.js'
import type { Page } from '../product/app/desktop/desktop-home-content.js'
import type { HarnessScenarioWireOverrides } from './harness-scenario-presets.js'

export type H2ScenarioId =
  | 'A05c-sentiment-3step-quote'
  | 'A07d-parallel-subruns'
  | 'A07e-first-connector-guide'
  | 'A10a-side-chat'
  | 'A11-companion-browser'
  | 'A12-offline-resilience'
  | '21-multi-expert-dag'
  | '48-48b-inbox-triage-and-channels'
  | '55b-excel-cell-diff'
  | '16c-workspace-undo-stack'

export const H2_SCENARIO_IDS: readonly H2ScenarioId[] = [
  'A05c-sentiment-3step-quote',
  'A07d-parallel-subruns',
  'A07e-first-connector-guide',
  'A10a-side-chat',
  'A11-companion-browser',
  'A12-offline-resilience',
  '21-multi-expert-dag',
  '48-48b-inbox-triage-and-channels',
  '55b-excel-cell-diff',
  '16c-workspace-undo-stack',
]

export const H2_SCENARIO_META: ReadonlyArray<{
  readonly id: H2ScenarioId
  readonly label: string
  readonly defaultPage: Page
  readonly summary: string
}> = [
  { id: 'A05c-sentiment-3step-quote', label: '18 · A05c 情绪分析三步确认报价', defaultPage: '新任务', summary: '一号种子工作流：SYN0000204 变体清洗 → <30 条近 90 天退路 → 内测免扣/准备中 + A08e 律衡解锁' },
  { id: 'A07d-parallel-subruns', label: '19 · A07d 多专家并行子运行态', defaultPage: '新任务', summary: 'queued/running/completed/failed 并行分支、tabular-nums 耗时与同事汇报摘录' },
  { id: 'A07e-first-connector-guide', label: '20 · A07e 首次连接引导与回流横幅', defaultPage: '新任务', summary: '会话流内克制暖白只读权限引导卡，跳转连接器后顶部显示返回原会话横幅' },
  { id: 'A10a-side-chat', label: '21 · A10a 侧边追问与零跳动滚动锁', defaultPage: '新任务', summary: '独立支线 Side-Chat 采纳回流 + 展开侧面板或抽屉时 .conversation 零跳动' },
  { id: 'A11-companion-browser', label: '22 · A11 伴生浏览器实时预览', defaultPage: '新任务', summary: '观察模式 / 人工接管 / 截取当前画面 / 停止浏览器，示例 SYN0000101' },
  { id: 'A12-offline-resilience', label: '23 · A12 断网只读与幂等保护', defaultPage: '新任务', summary: '连接中断只读横幅、重连倒计时、草稿本地保底（零本地存储）与导出差异清单' },
  { id: '21-multi-expert-dag', label: '24 · 21 五阶段多专家编排视图', defaultPage: '编排视图', summary: '理解→研究→分析→复核→交付 五阶段编排与会话顶栏 对话|编排 双向切换' },
  { id: '48-48b-inbox-triage-and-channels', label: '25 · 48/48b 收件拍板与 400px 渠道抽屉', defaultPage: '收件', summary: '一句话决策点、Sage 建议与影响面对比条 + 批准并下一条 + 400px 直角渠道抽屉' },
  { id: '55b-excel-cell-diff', label: '26 · 55b 表格单元格 Diff 红线审查', defaultPage: '成果', summary: '毛利率/保本 ROAS 红线核验条、SHA-256 指纹、WCAG AA 红删绿增与 revisionId 核定' },
  { id: '16c-workspace-undo-stack', label: '27 · 16c 工作区目录与撤销写回堆栈', defaultPage: '工作区', summary: '经校验工作区文件下钻 + 快照版本指纹、Diff 预览与一键回滚' },
]

export const H2_SCENARIO_DEFAULT_PAGE: Readonly<Record<H2ScenarioId, Page>> = {
  'A05c-sentiment-3step-quote': '新任务',
  'A07d-parallel-subruns': '新任务',
  'A07e-first-connector-guide': '新任务',
  'A10a-side-chat': '新任务',
  'A11-companion-browser': '新任务',
  'A12-offline-resilience': '新任务',
  '21-multi-expert-dag': '编排视图',
  '48-48b-inbox-triage-and-channels': '收件',
  '55b-excel-cell-diff': '成果',
  '16c-workspace-undo-stack': '工作区',
}

export const H2_STREAM_FRAMES: Readonly<Record<H2ScenarioId, readonly Record<string, unknown>[]>> = {
  'A05c-sentiment-3step-quote': [{ text: '已载入「用户情绪分析（主责：听澜）」三步确认卡与三件交付合规门禁。' }],
  'A07d-parallel-subruns': [{ text: '4 位协同专家并行分支运行状态已汇总。' }],
  'A07e-first-connector-guide': [{ text: '检测到该岗位需要店铺只读数据连接；请先授权后返回继续。' }],
  'A10a-side-chat': [{ text: '已保留主任务长上下文，可在侧边抽屉自由追问并采纳结论。' }],
  'A11-companion-browser': [{ text: '右侧伴随浏览器面板已就绪，支持观察与人工接管切换。' }],
  'A12-offline-resilience': [{ text: '连接意外中断，已进入本地只读保底模式并锁定外部写入幂等键。' }],
  '21-multi-expert-dag': [{ text: '已打开五阶段多专家编排图。' }],
  '48-48b-inbox-triage-and-channels': [{ text: '已汇总今日收件待决项与外部渠道接入面板。' }],
  '55b-excel-cell-diff': [{ text: '已加载表格交付隔离 Diff 审查窗。' }],
  '16c-workspace-undo-stack': [{ text: '已加载德国站工作区文件树与写回快照堆栈。' }],
}

export const H2_EXCEL_DIFF_REVIEW_FIXTURE: ExcelDiffReviewView = {
  reviewId: 'rev-h2-55b-de',
  matterRef: 'matter:55b-excel-cell-diff',
  fileName: 'SYN0000101-DE-定价与投放预算重算表.xlsx',
  path: 'finance/SYN0000101-DE-pricing-budget.xlsx',
  originalSha256: 'sha256:88f1c9a0d2e41100b8d7e6f5a4c3b2910022aabbccddeeff1122334455667788',
  draftSha256: 'sha256:99a2d8b1e3f52211c9e8f706b5d4c3a21133bbccddeeff002233445566778899',
  originalBytes: 42680,
  draftBytes: 43120,
  preparedAt: '2026-12-19T00:05:00.000Z',
  changes: [
    {
      sheetName: '德国站定价模型',
      cellRef: 'D4',
      changeType: 'value-changed',
      oldValue: '19.6%',
      newValue: '22.8%',
      oldFormula: 'ROUND((B4-C4)/B4,4)',
      newFormula: 'ROUND((B4-C4)/B4,4)',
      deltaText: '+3.2pp (+16.3%)',
    },
    {
      sheetName: '德国站定价模型',
      cellRef: 'E4',
      changeType: 'value-and-formula-changed',
      oldValue: '3.60',
      newValue: '3.15',
      oldFormula: '1/(D4-0.02)',
      newFormula: '1/D4',
      deltaText: '−0.45 (−12.5%)',
    },
    {
      sheetName: '德国站定价模型',
      cellRef: 'F8',
      changeType: 'added',
      oldValue: null,
      newValue: '€31.90',
      oldFormula: null,
      newFormula: 'B4*1.07',
      deltaText: '新增建议售价',
    },
  ],
  changeCounts: {
    added: 1,
    removed: 0,
    'value-changed': 1,
    'formula-changed': 0,
    'value-and-formula-changed': 1,
  },
  redlines: [
    {
      rule: 'gross-margin',
      label: '净毛利率红线（DE 站）',
      cellRef: 'D4',
      observed: 0.228,
      threshold: 0.15,
      state: 'ok',
      regression: false,
      observedText: '毛利率 22.8%',
      thresholdText: '审查底线 ≥ 15.0%',
    },
    {
      rule: 'break-even-roas',
      label: '保本 ROAS 红线（DE 站）',
      cellRef: 'E4',
      observed: 3.15,
      threshold: 4.0,
      state: 'ok',
      regression: false,
      observedText: '保本 ROAS 3.15',
      thresholdText: '审查上限 ≤ 4.00',
    },
  ],
  truncated: false,
}

export const H2_SUBRUNS_FIXTURE = {
  state: 'read',
  parentSessionId: 'session:A07d-parallel-subruns',
  subRuns: [
    {
      sessionId: 'sub-h2-1',
      toolCallId: '情感归因与退货簇聚类',
      state: 'completed',
      expertAlias: '听澜',
      stageLabel: '有效评论情感拆解',
      durationMs: 1840,
      excerpt: '听澜：已完成近 90 天 182 条德站评论聚类，密封圈老化占比 34.1%。',
    },
    {
      sessionId: 'sub-h2-2',
      toolCallId: '欧洲站定价与竞品锚点',
      state: 'running',
      expertAlias: '觅位',
      stageLabel: '德法意西四站比价',
      durationMs: 2450,
      excerpt: '觅位：正在汇总德国站前五竞品运费险与税后成交价中位数。',
    },
    {
      sessionId: 'sub-h2-3',
      toolCallId: '食品接触材质合规审查',
      state: 'queued',
      expertAlias: '律衡',
      stageLabel: '德语广告法禁词复核',
      durationMs: 420,
      excerpt: '律衡：已接入评论归因队列，等待改写草案生成后逐句标黄。',
    },
    {
      sessionId: 'sub-h2-4',
      toolCallId: '头程运费历史凭证核对',
      state: 'failed',
      expertAlias: '溯源',
      stageLabel: '物流单号对账',
      durationMs: 910,
      excerpt: '溯源：3 月海运附加费对账单未授权读取，已保持缺省并标记待人工补充。',
    },
  ],
}

export const H2_INBOX_CHANNELS_FIXTURE = {
  state: 'read',
  capturedAt: '2026-12-19T00:05:00.000Z',
  channels: [
    {
      channelId: 'ch-feishu-bot',
      type: 'feishu',
      source: 'platform',
      name: '飞书运营审批机器人',
      chatId: 'oc_de_ops_group',
      credentialsRef: 'FEISHU_BOT_CRED',
      wakePolicy: { mode: 'websocket', intervalSec: 60 },
      deliveryMode: 'realtime',
      status: 'active',
      lastPollAt: '2026-12-19T00:04:00.000Z',
      lastError: null,
      dropDirectory: null,
      webhookEndpoint: null,
      remoteApprovalArmed: true,
      createdAt: '2026-12-15T08:00:00.000Z',
      updatedAt: '2026-12-19T00:04:00.000Z',
    },
    {
      channelId: 'ch-local-drop',
      type: 'wecom',
      source: 'file',
      name: '本地文件投递监听目录',
      chatId: null,
      credentialsRef: null,
      wakePolicy: { mode: 'poll', intervalSec: 60 },
      deliveryMode: 'digest',
      status: 'active',
      lastPollAt: '2026-12-19T00:03:00.000Z',
      lastError: null,
      dropDirectory: '~/Documents/Sage-Inbox',
      webhookEndpoint: null,
      createdAt: '2026-12-15T08:00:00.000Z',
      updatedAt: '2026-12-19T00:03:00.000Z',
    },
  ],
}

export const H2_INBOX_MESSAGES_FIXTURE = {
  state: 'read',
  capturedAt: '2026-12-19T00:05:00.000Z',
  messages: [
    {
      messageId: 'msg-inbox-h2-1',
      channelId: 'ch-feishu-bot',
      channelType: 'feishu',
      externalId: 'ext-msg-1',
      senderName: '陈晨（德国站运营）',
      text: 'SYN0000101 冬季款竞品提价 €3，请确认是否将我方售价草案调至 €31.90。',
      receivedAt: '2026-12-19T00:03:30.000Z',
      readAt: null,
      matterRef: 'matter:48-48b-inbox-triage-and-channels',
      assignee: '运营负责人',
      delegatedFrom: '听澜（工作流流转）',
      handoverNote: '毛利率预估回升 3.2pp，已通过红线检验',
      createdAt: '2026-12-19T00:03:30.000Z',
    },
  ],
}

export const H2_WORKSPACE_FILES_FIXTURE = {
  state: 'read',
  truncated: false,
  entries: [
    {
      referenceId: 'dir-listings',
      name: 'listings/',
      path: 'listings/',
      version: 'dir-v1',
      sizeBytes: 0,
      modifiedAt: '2026-12-19T00:02:00.000Z',
    },
    {
      referenceId: 'dir-finance',
      name: 'finance/',
      path: 'finance/',
      version: 'dir-v1',
      sizeBytes: 0,
      modifiedAt: '2026-12-19T00:02:00.000Z',
    },
    {
      referenceId: 'file-listing-de',
      name: 'listing-de-v2.md',
      path: 'listings/listing-de-v2.md',
      version: 'sha256:9f8e7d6c5b4a11223344',
      sizeBytes: 1840,
      modifiedAt: '2026-12-19T00:04:00.000Z',
    },
  ],
}

export const H2_EDIT_DRAFT_DIFF_FIXTURE = {
  state: 'read',
  diff: {
    draftId: 'draft-h2-16c-1',
    basedVersion: 'sha256:9f8e7d6c5b4a1122',
    currentVersion: 'sha256:01a2b3c4d5e67788',
    sourceChanged: false,
    addedLines: 1,
    removedLines: 1,
    lines: [
      { kind: 'remove', text: '- 采用医用级抑菌内胆材质，零细菌更安全' },
      { kind: 'add', text: '+ 采用 316L 食品接触级不锈钢内胆，日常易清洗' },
    ],
    truncated: false,
  },
}

const AT_1 = '2026-12-19T00:03:00.000Z'
const AT_2 = '2026-12-19T00:03:08.000Z'
const EMPTY_APPROVALS = { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null }

export function buildH2ScenarioWireState(
  scenarioId: string,
  _streamingSettled: boolean,
): HarnessScenarioWireOverrides | null {
  switch (scenarioId as H2ScenarioId) {
    case 'A05c-sentiment-3step-quote':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '使用一号种子工作流「用户情绪分析」复核 SYN0000204 近 30 天买家评论，并准备三件标准交付。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h2-a05c' },
          { role: 'assistant', text: '已生成「用户情绪分析（主责：听澜）」三步商品确认报价卡与律衡复核门禁面板，请在下方切换或放宽至近 90 天。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: {
          state: 'read',
          results: [{
            resultId: 'res-h2-a05c',
            tool: 'store_sentiment_workflow',
            title: '用户情绪分析三步确认与交付（A05c / A08e）',
            at: AT_2,
            turn: null,
            state: 'read',
            fields: [],
            businessCard: {
              kind: 'store-sentiment',
              card: {
                workflowSlug: 'user-sentiment-analysis',
                title: '用户情绪分析',
                ownerAlias: '听澜',
                productRef: 'SYN0000204',
                days: 30,
                estimatedReviews: 24,
                betaEligible: true,
                unitPrice: 200,
                maxCredits: 200,
                sampleTier: 'ok',
                sampleSize: 68,
                runState: 'delivered',
                mode: 'quote',
              },
            },
          }],
        },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['一键切到近 90 天重新拉取', '切至三件交付与律衡复核'],
      }

    case 'A07d-parallel-subruns':
      return {
        execution: 'executing',
        lastTurnEnd: null,
        streamBroken: false,
        transcript: [
          { role: 'user', text: '同步派发听澜、觅位、律衡、溯源四位专家并行分析德站新品上架风险。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h2-a07d' },
          { role: 'assistant', text: '已启动 4 路并行协作子分支，下方并行工作卡实时展示阶段结论与耗时。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [{
          runSeq: 1,
          turn: 1,
          startedAt: 1766102580000,
          endedAt: null,
          endKind: 'completed',
          endError: null,
          partsTruncated: false,
          parts: [
            { kind: 'user', seq: 1, requestId: 'req-h2-a07d', text: '同步派发多专家并行分析德站新品上架风险。', files: [] },
            { kind: 'tool', seq: 2, turn: 1, callId: 'call-subagent-fanout', name: 'subagent_fanout', state: 'done', resultText: '已派出 4 路并行子任务' },
            { kind: 'text', seq: 3, turn: 1, text: '已启动 4 路并行协作子分支，下方并行工作卡实时展示阶段结论与耗时。' },
          ],
        }],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['切换到编排视图查看分工依赖'],
      }

    case 'A07e-first-connector-guide':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        agentPreset: 'AGT-022',
        expertKnowledgeBindings: [{
          expertId: 'AGT-022',
          baseId: null,
          serverName: 'amazon-seller',
          displayName: 'Amazon 德国站店铺连接器',
          role: 'primary',
          enabled: true,
          origin: 'recommended',
          configured: false,
        }],
        transcript: [
          { role: 'user', text: '拉取德国站近 30 天商品曝光与退货原因明细。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h2-a07e' },
          { role: 'assistant', text: '检测到当前尚未完成德国站店铺只读授权，请通过会话内「首次需要店铺数据」引导卡跳转连接器页面授权，授权完成后可直接返回本会话继续。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['前往连接器完成只读授权'],
      }

    case 'A10a-side-chat': {
      const longTranscript = Array.from({ length: 8 }, (_, idx) => ([
        {
          role: 'user' as const,
          text: `第 ${String(idx + 1)} 轮分析指令：核对德国站保温杯核心规格参数、头程分摊与第 ${String(idx + 1)} 项竞品对标证据。`,
          source: 'history' as const,
          at: AT_1,
          attachments: [],
          messageRef: `req-h2-a10a-${String(idx + 1)}`,
        },
        {
          role: 'assistant' as const,
          text: `第 ${String(idx + 1)} 轮分析结论（SYN0000101）：德国站冬季大容量单品需重点关注欧盟包装回收标识及 316L 内胆清洗表述。详细对比表与原始指标归因已保留在主会话上下文中，滚动阅读历史记录时打开侧边追问抽屉或右侧面板不会打断或重置您当前停留在第 ${String(idx + 1)} 轮的阅读视口位置。`,
          source: 'history' as const,
          at: AT_2,
          attachments: [],
        },
      ])).flat()
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: longTranscript,
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        sideChats: {
          state: 'read',
          code: null,
          items: [{
            sideChatId: 'sc-h2-a10a-1',
            sessionId: 'session:A10a-side-chat',
            atSeq: 4,
            createdAt: AT_2,
            execution: 'idle',
            lastTurnEnd: 'completed',
          }],
        },
        artifacts: {
          state: 'read',
          cards: [{
            artifactId: 'art-h2-a10a-1',
            name: 'SYN0000101-德站竞品复盘摘要.md',
            kind: 'markdown',
            bytes: 3420,
            state: 'ready',
          }],
          preview: { state: 'closed' },
        },
        suggestions: ['打开侧边追问支线', '采纳追问结论到主会话'],
      }
    }

    case 'A11-companion-browser':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        companionBrowserEnabled: true,
        transcript: [
          { role: 'user', text: '在受控伴生浏览器打开合成商品页 SYN0000101 并摘录德国站现价。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h2-a11' },
          { role: 'assistant', text: '右侧面板已展开「浏览器」受控伴生预览页。可使用「观察模式 / 人工接管」切换操作权，并用「截取当前画面」带防注入标签安全摘录回主会话。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['填入示例商品页 SYN0000101 并前往'],
      }

    case 'A12-offline-resilience':
      return {
        execution: 'idle',
        lastTurnEnd: 'error',
        streamBroken: true,
        reply: {
          error: { code: 'TIMEOUT', message: '外部写入确认请求在等待远端响应时超时；当前已锁定幂等键，未发送草稿和历史输出均完整保留在本地。' },
          actions: ['retry'],
        },
        transcript: [
          { role: 'user', text: '将德站改价草案提交至外部定价审批队列。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h2-a12' },
          { role: 'assistant', text: '已整理完德站 3 个变体的建议售价与毛利底线对照表：目标净毛利率 22.8%，保本 ROAS 3.15（支持随时划词选中复制本段只读结论）。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: {
          state: 'read',
          pending: [],
          lapsed: [],
          receipts: [{
            requestId: 'req-h2-timeout-01',
            state: 'submitted',
            outcome: 'allowed-once',
            submittedAt: AT_2,
            verifyOnly: true,
          }],
          activeGrants: [],
          code: null,
        },
        suggestions: ['点击立即重连同步', '导出差异清单进行核对'],
      }

    case '21-multi-expert-dag':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '展示新品上架五阶段多专家协同编排流程图。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h2-21' },
          { role: 'assistant', text: '已切换到多专家协同编排视图，顶栏「返回对话」可直接切回当前活跃会话。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        playbooks: {
          state: 'read',
          playbooks: [{
            playbookRef: 'pb-h2-eu-launch',
            name: '欧洲站新品五阶段全链路协作流',
            savedFrom: 'orchestration',
            createdAt: AT_1,
            steps: [
              { ordinal: 1, instruction: '目标拆解与样本清洗', expertRef: 'AGT-001' },
              { ordinal: 2, instruction: '德站竞品售价与买点调研', expertRef: 'AGT-022', dependsOn: [1] },
              { ordinal: 3, instruction: '成本毛利与保本 ROAS 核算', expertRef: 'AGT-003', dependsOn: [1] },
              { ordinal: 4, instruction: '合规与禁词逐句复核', expertRef: 'AGT-005', dependsOn: [2, 3] },
              { ordinal: 5, instruction: '汇总标准三件套交付', expertRef: 'AGT-001', dependsOn: [4] },
            ],
          }],
        },
        playbookRuns: [{
          runRef: 'run-h2-dag-01',
          playbookRef: 'pb-h2-eu-launch',
          playbookName: '欧洲站新品五阶段全链路协作流',
          stepCount: 5,
          startedAt: AT_1,
          steps: [
            { ordinal: 1, instruction: '目标拆解与样本清洗', expertRef: 'AGT-001', status: 'succeeded', outputRef: '样本 68 条', reason: null, startedAt: AT_1, endedAt: AT_2 },
            { ordinal: 2, instruction: '德站竞品售价与买点调研', expertRef: 'AGT-022', status: 'succeeded', outputRef: '对标 5 款', reason: null, startedAt: AT_1, endedAt: AT_2, dependsOn: [1] },
            { ordinal: 3, instruction: '成本毛利与保本 ROAS 核算', expertRef: 'AGT-003', status: 'running', outputRef: null, reason: null, startedAt: AT_2, endedAt: null, dependsOn: [1] },
            { ordinal: 4, instruction: '合规与禁词逐句复核', expertRef: 'AGT-005', status: 'unrun', outputRef: null, reason: null, startedAt: null, endedAt: null, dependsOn: [2, 3] },
            { ordinal: 5, instruction: '汇总标准三件套交付', expertRef: 'AGT-001', status: 'unrun', outputRef: null, reason: null, startedAt: null, endedAt: null, dependsOn: [4] },
          ],
        }],
        suggestions: ['点击顶部「返回对话」回到原会话'],
      }

    case '48-48b-inbox-triage-and-channels':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '汇总今日待拍板收件事项。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h2-48' },
          { role: 'assistant', text: '已进入「每日 3 分钟拍板台」，支持「批准并下一条」连续推进；点击右上「渠道接入」可打开 400px 贴边渠道配置抽屉。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: {
          state: 'read',
          pending: [{
            requestId: 'req-inbox-48-1',
            toolName: 'price_adjustment_draft',
            callId: 'call-inbox-48-1',
            reason: '德站竞品上调售价 €3.00，建议将 SYN0000101 草稿售价从 €29.90 微调至 €31.90',
            withdrawable: true,
            summary: { action: '生成德站建议调价草案 +€2.00', target: 'SYN0000101 · 德国站', scope: '仅保存调价草稿，不直接改线上定价' },
          }],
          lapsed: [],
          receipts: [],
          activeGrants: [],
          code: null,
        },
        extraMatterListItems: [
          {
            itemId: 'matter:48-48b-inbox-triage-and-channels',
            matterRef: 'matter:48-48b-inbox-triage-and-channels',
            title: '确认 SYN0000101 德站调价草案 +€2.00',
            workspaceRef: 'workspace:demo',
            workspaceTitle: '德国站新品项目工作区',
            partition: 'action',
            triggers: [{ kind: 'pending-inputs', ref: 'trig-48-1', count: 1 }],
            acceptanceCandidateCount: 0,
            lifecycle: 'active',
            updatedAt: AT_2,
            pinned: true,
            unread: true,
            inbox: {
              source: { channelType: 'feishu', channelId: 'ch-feishu-01', senderName: '陈晨（德国站运营）' },
              assignee: '运营负责人',
              delegate: '听澜',
              handoverNote: '毛利率预估回升 3.2pp',
            },
          },
          {
            itemId: 'matter:48-triage-2',
            matterRef: 'matter:48-triage-2',
            title: '复核德语五点卖点安全改写稿',
            workspaceRef: 'workspace:demo',
            workspaceTitle: '德国站新品项目工作区',
            partition: 'action',
            triggers: [{ kind: 'pending-inputs', ref: 'trig-48-2', count: 1 }],
            acceptanceCandidateCount: 1,
            lifecycle: 'active',
            updatedAt: AT_1,
            pinned: false,
            unread: false,
          },
        ],
        suggestions: ['批准并下一条快速清零待办', '打开渠道接入配置抽屉'],
      }

    case '55b-excel-cell-diff':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '对照 SYN0000101 德国站定价测算表写回前单元格 Diff 与红线阈值。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h2-55b' },
          { role: 'assistant', text: '已打开 55b 表格单元格交付审查窗，确认前本地原表字节零改动。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['确认并写回本地文件'],
      }

    case '16c-workspace-undo-stack':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '查看德国站工作区目录结构与历史写回快照。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-h2-16c' },
          { role: 'assistant', text: '已定位德国站新品项目工作区，下方「文件与草稿」可浏览只读目录树并从撤销写回堆栈预览 Diff 或一键回滚至上一快照。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        editDrafts: {
          state: 'read',
          drafts: [
            {
              draftId: 'draft-h2-16c-1',
              matterRef: 'matter:16c-workspace-undo-stack',
              path: 'listings/listing-de-v2.md',
              name: 'listing-de-v2.md',
              proposedText: '采用 316L 食品接触级不锈钢内胆，日常易清洗',
              basedVersion: 'sha256:9f8e7d6c5b4a1122',
              generatedBy: 'file-observation',
              createdAt: AT_1,
              updatedAt: AT_2,
              sourceCharacters: 21,
              proposedCharacters: 26,
              sourceState: 'unchanged',
              writeback: { state: 'written', receiptRef: 'wb-h2-16c-01' },
            },
            {
              draftId: 'draft-h2-16c-2',
              matterRef: 'matter:16c-workspace-undo-stack',
              path: 'finance/margin-notes.md',
              name: 'margin-notes.md',
              proposedText: '德国站标准毛利底线 ≥ 15.0%',
              basedVersion: 'sha256:1a2b3c4d5e6f7788',
              generatedBy: 'file-observation',
              createdAt: '2026-12-18T10:00:00.000Z',
              updatedAt: '2026-12-18T12:00:00.000Z',
              sourceCharacters: 18,
              proposedCharacters: 20,
              sourceState: 'unchanged',
              writeback: { state: 'undone', receiptRef: 'undo-h2-prev' },
            },
          ],
        },
        suggestions: ['预览写回差异并回滚至上一快照'],
      }

    default:
      return null
  }
}
