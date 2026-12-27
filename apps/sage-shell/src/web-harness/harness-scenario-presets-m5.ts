import { SAGE_DSH_PEER_VERSION } from '../base/dsh-peer-version.js'
import type { ExcelDiffReviewView } from '../appservice/contracts.js'
import type { Page } from '../product/app/desktop/desktop-home-content.js'
import type { HarnessScenarioWireOverrides } from './harness-scenario-presets.js'

export type M5ScenarioId =
  | 'm5-a14b-ext-read-failed'
  | 'm5-a14c-ext-refresh-failed'
  | 'm5-a20b-market-install-toast'
  | 'm5-a21b-drawer-install-inline'
  | 'm5-a16b-uninstall-impact'
  | 'm5-a01p-market-prelaunch'
  | 'm5-32b-wizard-step6-sandbox'
  | 'm5-33-expert-profile'
  | 'm5-39b-kb-dualmode-5state'
  | 'm5-41-kb-graph'
  | 'm5-42-kb-auth-scope'
  | 'm5-54-empty-deliverables'
  | 'm5-55-preview-relay'
  | 'm5-55b-excel-diff-5col'
  | 'm5-48-inbox-inline'
  | 'm5-a08d-source-locate'

export const M5_SCENARIO_IDS: readonly M5ScenarioId[] = [
  'm5-a14b-ext-read-failed', 'm5-a14c-ext-refresh-failed', 'm5-a20b-market-install-toast', 'm5-a21b-drawer-install-inline',
  'm5-a16b-uninstall-impact', 'm5-a01p-market-prelaunch', 'm5-32b-wizard-step6-sandbox', 'm5-33-expert-profile',
  'm5-39b-kb-dualmode-5state', 'm5-41-kb-graph', 'm5-42-kb-auth-scope', 'm5-54-empty-deliverables',
  'm5-55-preview-relay', 'm5-55b-excel-diff-5col', 'm5-48-inbox-inline', 'm5-a08d-source-locate',
]

export const M5_SCENARIO_DEFAULT_PAGE: Readonly<Record<M5ScenarioId, Page>> = {
  'm5-a14b-ext-read-failed': '扩展',
  'm5-a14c-ext-refresh-failed': '扩展',
  'm5-a20b-market-install-toast': '扩展',
  'm5-a21b-drawer-install-inline': '扩展',
  'm5-a16b-uninstall-impact': '扩展',
  'm5-a01p-market-prelaunch': '扩展',
  'm5-32b-wizard-step6-sandbox': '专家',
  'm5-33-expert-profile': '专家',
  'm5-39b-kb-dualmode-5state': '知识中心',
  'm5-41-kb-graph': '知识中心',
  'm5-42-kb-auth-scope': '知识中心',
  'm5-54-empty-deliverables': '成果',
  'm5-55-preview-relay': '成果',
  'm5-55b-excel-diff-5col': '成果',
  'm5-48-inbox-inline': '收件',
  'm5-a08d-source-locate': '新任务',
}

export const M5_SCENARIO_META: ReadonlyArray<{
  readonly id: M5ScenarioId
  readonly label: string
  readonly defaultPage: Page
  readonly summary: string
}> = [
  { id: 'm5-a14b-ext-read-failed', label: '67 · A14b 扩展包读取失败', defaultPage: '扩展', summary: '无缓存目录读取失败整板 StatePanel（重试与查看诊断）' },
  { id: 'm5-a14c-ext-refresh-failed', label: '68 · A14c 扩展包刷新失败', defaultPage: '扩展', summary: '保留上次已加载列表并显示单行刷新失败横幅' },
  { id: 'm5-a20b-market-install-toast', label: '69 · A20b 市场列表安装失败 Toast', defaultPage: '扩展', summary: '右下 44px/14px 持久危险 FloatingToast（不自动消失）' },
  { id: 'm5-a21b-drawer-install-inline', label: '70 · A21b 详情抽屉行内安装失败', defaultPage: '扩展', summary: '400px 直角抽屉内重试安装按钮下行内红字报错' },
  { id: 'm5-a16b-uninstall-impact', label: '71 · A16b 扩展卸载影响与单步恢复', defaultPage: '扩展', summary: '内置包实色禁用卸载与部分成功/待核对单步恢复' },
  { id: 'm5-a01p-market-prelaunch', label: '72 · A01p 市场四期前静默留白', defaultPage: '扩展', summary: '保留完整扩展顶栏与空态留白，不伪造 StatePanel' },
  { id: 'm5-32b-wizard-step6-sandbox', label: '73 · 32b 专家向导第 6 步沙箱测试', defaultPage: '专家', summary: '七步向导、本地草稿断点恢复与第 6 步沙箱试检' },
  { id: 'm5-33-expert-profile', label: '74 · 33 专家资料与协作网络', defaultPage: '专家', summary: '三部分扁平装配边界与 53 席位协作网络' },
  { id: 'm5-39b-kb-dualmode-5state', label: '75 · 39b 外部知识库双模五态弹窗', defaultPage: '知识中心', summary: '640px/14px 弹窗、模式 A/B 双通道与五态徽标' },
  { id: 'm5-41-kb-graph', label: '76 · 41 知识图谱节点联动详情', defaultPage: '知识中心', summary: '点击业务/专家节点同步右侧关联详情面板' },
  { id: 'm5-42-kb-auth-scope', label: '77 · 42 知识中心授权范围', defaultPage: '知识中心', summary: '六层权限不向上冒、53 席位专家名与无权依据提示' },
  { id: 'm5-54-empty-deliverables', label: '78 · 54 成果库空态壳层常驻', defaultPage: '成果', summary: '零成果仍保留完整壳层与一键切跨任务全部' },
  { id: 'm5-55-preview-relay', label: '79 · 55 成果预览与三卡接力', defaultPage: '成果', summary: '语义主题 Markdown 预览与译境/律衡/自动化三卡接力' },
  { id: 'm5-55b-excel-diff-5col', label: '80 · 55b 表格五列 Diff 与回滚入栈', defaultPage: '成果', summary: '后端计算变动差值五列表格与写回前快照入栈' },
  { id: 'm5-48-inbox-inline', label: '81 · 48 收件页内审批验收清零', defaultPage: '收件', summary: '页内批准并下一条不离开收件并支持清零反馈' },
  { id: 'm5-a08d-source-locate', label: '82 · A08d 洞察引用定位与去术语', defaultPage: '新任务', summary: '点击定位来源联动右侧命中原文且零内部术语泄漏' },
]

export const M5_STREAM_FRAMES: Readonly<Record<M5ScenarioId, readonly Record<string, unknown>[]>> = Object.fromEntries(
  M5_SCENARIO_IDS.map((id) => [id, [{ text: `已加载剧本 ${id}。` }]]),
) as unknown as Record<M5ScenarioId, readonly Record<string, unknown>[]>

const AT_1 = '2026-12-20T10:10:00.000Z'
const AT_2 = '2026-12-20T10:10:06.000Z'
const EMPTY_APPROVALS = { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null }

export const M5_META_NOTE = `运行时版本基线 ${SAGE_DSH_PEER_VERSION}`

export const M5_EXTENSIONS_CACHED_RESPONSE = {
  state: 'read',
  capturedAt: AT_2,
  entries: {
    plugins: {
      state: 'read',
      items: [
        { id: 'ppt-generator', displayName: 'PPT 生成', version: 'v1.4', origin: 'user', extensionPoints: ['file_format'], declaredSkills: ['演示文稿生成'], declaredTools: ['export_pptx'] },
        { id: 'sheet-processor', displayName: '表格处理', version: 'v1.2', origin: 'user', extensionPoints: ['file_format'], declaredSkills: ['定价表重算'], declaredTools: ['diff_xlsx'] },
        { id: 'nexscope', displayName: 'Nexscope', version: 'v2.1.0', origin: 'user', extensionPoints: ['context_management'], declaredSkills: ['经营诊断'], declaredConnectors: ['amz-de-store'] },
      ],
    },
    skills: { state: 'read', items: [] },
    connectors: { state: 'read', items: [] },
    agents: { state: 'read', items: [] },
  },
  runtime: {
    state: 'read',
    entries: [
      { entryId: 'rt-ppt', moduleName: 'ppt-generator', enabled: true, fiberPhase: 'active', patchId: null, readOnlyReason: null },
      { entryId: 'rt-sheet', moduleName: 'sheet-processor', enabled: true, fiberPhase: 'active', patchId: null, readOnlyReason: null },
      { entryId: 'rt-nexscope', moduleName: 'nexscope', enabled: true, fiberPhase: 'active', patchId: null, readOnlyReason: null },
    ],
  },
} as const

export const M5_EXTENSIONS_UNAVAILABLE_RESPONSE = {
  code: 'extensions-store-unavailable',
  stage: 'local-system',
  retryable: true,
  correlation: 'corr-m5-ext-read-failed',
} as const

export const M5_EXTENSIONS_INSTALL_STATUS = {
  state: 'read',
  job: null,
  installs: [
    { name: 'ppt-generator', spec: 'official:ppt-generator@1.4.0', mountId: 'ppt-generator', requestedAt: AT_1, state: 'installed', mountDeclared: true },
    { name: 'sheet-processor', spec: 'official:sheet-processor@1.2.0', mountId: 'sheet-processor', requestedAt: AT_1, state: 'installed', mountDeclared: true },
    { name: 'nexscope', spec: 'official:nexscope@2.1.0', mountId: 'nexscope', requestedAt: AT_1, state: 'installed', mountDeclared: true },
  ],
} as const

export const M5_MARKET_INSTALL_FAILED_STATUS = {
  state: 'read',
  job: {
    id: 'job-m5-a20b',
    name: '@wxg-prc-cpg/browser-skill-dsh-plugin',
    spec: 'official:browser-skill@1.2.0',
    mountId: 'browser-skill',
    phase: 'failed',
    startedAt: AT_1,
    finishedAt: AT_2,
    generation: null,
    code: 'plugin-install-network-interrupted',
    detail: '官方源连接中断，未写入本机目录。',
    artifactSetDigest: null,
    pairDrift: false,
  },
  installs: [],
} as const

export const M5_MARKET_V2_SOURCES = {
  state: 'read',
  config: {
    activePluginSourceId: 'sage-official',
    activeSkillSourceId: 'sage-official-skills',
    sources: [
      { id: 'sage-official', kind: 'plugin', name: 'Sage 官方源', adapter: 'registry', url: null, builtin: true, description: 'Sage 官方审核扩展源' },
      { id: 'sage-official-skills', kind: 'skill', name: 'Sage 官方技能源', adapter: 'registry', url: null, builtin: true, description: 'Sage 官方审核技能源' },
    ],
  },
} as const

export const M5_MARKET_V2_PLUGIN_PAGE = {
  state: 'read',
  kind: 'plugin',
  source: M5_MARKET_V2_SOURCES.config.sources[0],
  categories: ['全部', '效率工具', '内容创作', '自动化'],
  total: 1,
  nextOffset: null,
  items: [{
    id: 'browser-skill', kind: 'plugin', sourceId: 'sage-official', name: '@wxg-prc-cpg/browser-skill-dsh-plugin',
    displayName: 'BrowserSkill', summary: '受控只读网页取证与截图辅助套件', category: '效率工具', author: 'Sage 官方',
    version: '1.2.0', trust: 'official', peerStatus: 'ok', installable: true, nonInstallableReason: null,
    blacklistedReason: null, exclusiveOwnerWarning: null, permissions: '仅只读当前受控标签页', homepage: null, manualHint: null,
  }],
} as const

export const M5_ALL_ARTIFACTS_FIXTURE = {
  state: 'read',
  cards: [
    { artifactId: 'art-m5-cross-1', matterRef: 'matter:de-pricing-01', name: '德国站吸奶器定价与毛利分析报告.md', kind: 'markdown', bytes: 5120, state: 'ready', preflight: { status: 'passed', summary: 'UTF-8 编码完好，结构校验通过', checks: ['utf8-clean:passed', 'md-fences:passed'] } },
    { artifactId: 'art-m5-cross-2', matterRef: 'matter:eu-compliance-02', name: '欧盟站五点卖点安全改写稿.md', kind: 'markdown', bytes: 3280, state: 'ready', preflight: { status: 'passed', summary: '预检通过', checks: ['utf8-clean:passed'] } },
  ],
} as const

export const M5_EXCEL_DIFF_REVIEW_FIXTURE: ExcelDiffReviewView = {
  reviewId: 'rev-m5-55b-de',
  matterRef: 'matter:m5-55b-excel-diff-5col',
  fileName: 'SYN0000101-DE-定价与投放预算重算表.xlsx',
  path: 'finance/SYN0000101-DE-pricing-budget.xlsx',
  originalSha256: 'sha256:55b0c9a0d2e41100b8d7e6f5a4c3b2910022aabbccddeeff1122334455667788',
  draftSha256: 'sha256:55b1d8b1e3f52211c9e8f706b5d4c3a21133bbccddeeff002233445566778899',
  originalBytes: 42680,
  draftBytes: 43240,
  preparedAt: AT_2,
  changes: [
    { sheetName: '德国站定价模型', cellRef: 'C4', changeType: 'value-changed', oldValue: '€26.90', newValue: '€31.90', oldFormula: null, newFormula: null, deltaText: '+€5.00' },
    { sheetName: '德国站定价模型', cellRef: 'D4', changeType: 'value-changed', oldValue: '19.4%', newValue: '22.8%', oldFormula: 'ROUND((C4-B4)/C4,4)', newFormula: 'ROUND((C4-B4)/C4,4)', deltaText: '+3.4%' },
    { sheetName: '德国站定价模型', cellRef: 'E4', changeType: 'value-and-formula-changed', oldValue: '3.79', newValue: '3.15', oldFormula: '1/(D4-0.02)', newFormula: '1/D4', deltaText: '-0.64' },
    { sheetName: '德国站定价模型', cellRef: 'F4', changeType: 'value-changed', oldValue: '标准定价', newValue: '建议提价复核', oldFormula: null, newFormula: null, deltaText: '—' },
  ],
  changeCounts: { added: 0, removed: 0, 'value-changed': 3, 'formula-changed': 0, 'value-and-formula-changed': 1 },
  redlines: [
    { rule: 'gross-margin', label: '净毛利率红线（DE 站）', cellRef: 'D4', observed: 0.228, threshold: 0.15, state: 'ok', regression: false, observedText: '毛利率 22.8%', thresholdText: '审查底线 ≥ 15.0%' },
    { rule: 'break-even-roas', label: '保本 ROAS 红线（DE 站）', cellRef: 'E4', observed: 3.15, threshold: 4.0, state: 'ok', regression: false, observedText: '保本 ROAS 3.15', thresholdText: '审查上限 ≤ 4.00' },
  ],
  truncated: false,
}

export const M5_KNOWLEDGE_GRAPH_FIXTURE = {
  state: 'read',
  capturedAt: AT_2,
  entities: [
    { entityId: 'ent-market-de', type: 'market', title: '德国站点', summary: '欧盟核心高客单站点，需满足包装法与医疗禁词约束。', status: 'current', facts: [{ text: 'VAT 标准税率 19%', source: '欧盟站合规准则库', at: AT_1, status: 'current' }] },
    { entityId: 'ent-reg-epr', type: 'regulation', title: '欧盟包装与回收法规', summary: '销售前需核验 EPR 注册与回收标识。', status: 'current', facts: [{ text: '涉及食品接触材料需标注材质编号', source: 'Sage 知识包（官方只读）', at: AT_1, status: 'current' }] },
    { entityId: 'ent-prod-01', type: 'product', title: 'SYN0000101 保温杯', summary: '德国站冬季主推款，重点复核退货原因与定价毛利。', status: 'current', facts: [{ text: '目标净毛利率 ≥ 15%', source: '定价测算表', at: AT_2, status: 'current' }] },
  ],
  edges: [
    { edgeId: 'edge-1', fromId: 'ent-prod-01', toId: 'ent-market-de', kind: 'plans-enter' },
    { edgeId: 'edge-2', fromId: 'ent-market-de', toId: 'ent-reg-epr', kind: 'requires' },
  ],
  expertNodes: [
    { nodeId: 'expert:AGT-043', family: 'expert', expertId: 'AGT-043', alias: '律衡', title: '法务与知识产权', origin: 'builtin' },
    { nodeId: 'expert:AGT-022', family: 'expert', expertId: 'AGT-022', alias: '觅位', title: 'Amazon商品与搜索运营', origin: 'builtin' },
  ],
  collaborationEdges: [
    { fromId: 'expert:AGT-022', toId: 'expert:AGT-043', kind: 'executed-handoff', count: 4, lastSeenAt: AT_2, sources: ['matter:de-pricing-01'] },
  ],
} as const

export const M5_EXPERT_KB_BINDINGS = [
  { expertId: 'AGT-043', baseId: 'kb-eu-rules', serverName: null, displayName: '欧盟站合规准则库', role: 'primary', enabled: true, origin: 'user', configured: true },
  { expertId: 'AGT-022', baseId: 'kb-scn-1', serverName: null, displayName: '旺季推广定价场景库', role: 'primary', enabled: true, origin: 'user', configured: true },
] as const

export function buildM5ScenarioWireState(scenarioId: M5ScenarioId): HarnessScenarioWireOverrides {
  const base: HarnessScenarioWireOverrides = {
    execution: 'idle',
    lastTurnEnd: 'completed',
    streamBroken: false,
    transcript: [],
    turns: [],
    toolResults: { state: 'read', results: [] },
    sessionApprovals: EMPTY_APPROVALS,
    suggestions: [],
    expertKnowledgeBindings: M5_EXPERT_KB_BINDINGS,
  }

  switch (scenarioId) {
    case 'm5-54-empty-deliverables':
      return { ...base, artifacts: { state: 'read', cards: [], preview: { state: 'closed' } } }

    case 'm5-55-preview-relay':
      return {
        ...base,
        artifacts: {
          state: 'read',
          cards: [{
            artifactId: 'art-m5-55-report', name: '德国站吸奶器竞品分析报告.md', kind: 'markdown', bytes: 4860, state: 'ready',
            preflight: { status: 'passed', summary: 'UTF-8 编码完好，结构完整', checks: ['utf8-clean:passed', 'md-fences:passed'] },
          }],
          preview: { state: 'closed' },
        },
      }

    case 'm5-48-inbox-inline':
      return {
        ...base,
        sessionApprovals: {
          state: 'read',
          pending: [{
            requestId: 'req-m5-48-1', toolName: 'price_adjustment_draft', callId: 'call-m5-48-1',
            reason: '建议将 SYN0000101 德站草稿售价微调至 €31.90', withdrawable: true,
            summary: { action: '生成德站建议调价草案 +€5.00', target: 'SYN0000101 · 德国站', scope: '仅写入本地草稿，不直接改动线上价格' },
          }],
          lapsed: [],
          receipts: [{
            requestId: 'req-m5-48-remote-0',
            state: 'effective',
            outcome: 'allowed-once',
            submittedAt: '2026-12-20T02:42:00.000Z',
            code: null,
            verifyOnly: false,
            via: 'remote-im',
          }],
          activeGrants: [],
          code: null,
        },
        extraMatterListItems: [
          {
            itemId: 'matter:m5-48-inbox-inline', matterRef: 'matter:m5-48-inbox-inline', title: '确认 SYN0000101 德站调价草案 +€5.00',
            workspaceRef: 'workspace:demo', workspaceTitle: '德国站新品项目工作区', partition: 'action',
            expertIds: ['AGT-016'],
            triggers: [{ kind: 'pending-inputs', ref: 'trig-m5-48-1', count: 1 }], acceptanceCandidateCount: 0,
            lifecycle: 'active', updatedAt: AT_2, pinned: true, unread: true,
            inbox: { source: { channelType: 'feishu', channelId: 'ch-feishu-01', senderName: '陈晨（德国站运营）' }, assignee: '运营负责人', delegate: '听澜', handoverNote: '毛利率预估回升 3.4pp' },
          },
          {
            itemId: 'matter:m5-48-accept-2', matterRef: 'matter:m5-48-accept-2', title: '验收德语五点卖点安全改写稿',
            workspaceRef: 'workspace:demo', workspaceTitle: '德国站新品项目工作区', partition: 'acceptance',
            expertIds: ['AGT-043'],
            triggers: [{ kind: 'pending-inputs', ref: 'trig-m5-48-2', count: 1 }], acceptanceCandidateCount: 1,
            lifecycle: 'active', updatedAt: AT_1, pinned: false, unread: false,
          },
        ],
      }

    case 'm5-a08d-source-locate':
      return {
        ...base,
        transcript: [
          { role: 'user', text: '汇总北美小家电类目需求证据与来源冲突。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-m5-a08d-1' },
          { role: 'assistant', text: '已按四级证据隔离提取结论；点击引用标签即可在右侧定位命中原文段落。', source: 'history', at: AT_2, attachments: [] },
        ],
        toolResults: {
          state: 'read',
          results: [{
            resultId: 'res-m5-a08d-insights', tool: 'market_insights', title: '市场洞察证据分级', at: AT_2, turn: null, state: 'read', fields: [],
            businessCard: {
              kind: 'market-insights',
              items: [
                { insightId: 'm5-ins-1', evidenceLevel: 'high_confidence', claimText: '可拆洗配件是台式咖啡机复购第一决策要素。', occurrenceRefs: [{ docId: 'doc-reviews-us', docTitle: '北美评论样本归因库', revisionId: 'r1', lineRange: [12, 18], excerpt: '41% 的五星长评提到水箱与冲煮头可整机拆洗。' }] },
                { insightId: 'm5-ins-2', evidenceLevel: 'speculative', claimText: '浅燕麦哑光机身在夏季户外场景可能有更高点击率。', occurrenceRefs: [] },
                { insightId: 'm5-ins-3', evidenceLevel: 'conflict', claimText: '大容量水箱是否提升溢价能力存在来源结论冲突。', conflictingClaims: ['渠道 A 显示客单价提升 18%。', '渠道 B 显示占位差评占比翻倍。'], occurrenceRefs: [{ docId: 'doc-external-arch', docTitle: '外部归档调研报告', revisionId: 'r1', lineRange: [5, 9], excerpt: '跨渠道厨房台面尺寸与客单价对照表。' }] },
              ],
            },
          }],
        },
      }

    default:
      return base
  }
}
