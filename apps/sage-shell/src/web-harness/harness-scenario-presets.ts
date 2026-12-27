import type { HarnessScenarioId } from './url-state.js'

export interface HarnessScenarioWireOverrides {
  readonly execution: 'idle' | 'executing'
  readonly lastTurnEnd: string | null
  readonly streamBroken: boolean
  readonly transcript: readonly {
    readonly role: 'user' | 'assistant'
    readonly text: string
    readonly source: 'history' | 'echo'
    readonly at: string
    readonly attachments: readonly unknown[]
    readonly messageRef?: string
  }[]
  readonly turns: readonly Record<string, unknown>[]
  readonly toolResults: { readonly state: 'read'; readonly results: readonly Record<string, unknown>[] }
  readonly sessionApprovals: Record<string, unknown>
  readonly reply?: { readonly error: { readonly code: string; readonly message: string }; readonly actions?: readonly string[] }
  readonly usage?: Record<string, unknown>
  readonly usageTokens?: Record<string, unknown>
  readonly suggestions: readonly string[]
  readonly agentPreset?: string
  readonly companionBrowserEnabled?: boolean
  readonly sideChats?: Record<string, unknown>
  readonly artifacts?: Record<string, unknown>
  readonly editDrafts?: Record<string, unknown>
  readonly playbooks?: Record<string, unknown>
  readonly playbookRuns?: readonly Record<string, unknown>[]
  readonly expertKnowledgeBindings?: readonly Record<string, unknown>[]
  readonly extraMatterListItems?: readonly Record<string, unknown>[]
  readonly billingAccounts?: Record<string, unknown>
  readonly storeResilience?: Record<string, unknown>
  readonly plans?: Record<string, unknown>
  readonly acceptance?: Record<string, unknown>
}

const AT_1 = '2026-12-19T00:01:00.000Z'
const AT_2 = '2026-12-19T00:01:04.000Z'
const EMPTY_APPROVALS = { state: 'read', pending: [], lapsed: [], receipts: [], activeGrants: [], code: null }

export function buildPresetScenarioWireState(
  scenarioId: HarnessScenarioId,
  streamingSettled: boolean,
): HarnessScenarioWireOverrides {
  switch (scenarioId) {
    case 'streaming-chat':
      return {
        execution: streamingSettled ? 'idle' : 'executing',
        lastTurnEnd: streamingSettled ? 'completed' : null,
        streamBroken: false,
        transcript: streamingSettled
          ? [
              { role: 'user', text: '帮我核对 SKU-DEMO-01 德国站的净毛利率与保本 ROAS。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-u-1' },
              {
                role: 'assistant',
                text: '已核验 **SKU-DEMO-01**（德国站）实测口径：\n\n- 净毛利率：**26.40%**\n- 保本 ROAS：**3.79**\n- 建议头程分摊：按实重与材积 `÷5000` 取大值计费。',
                source: 'history',
                at: AT_2,
                attachments: [],
              },
            ]
          : [{ role: 'user', text: '帮我核对 SKU-DEMO-01 德国站的净毛利率与保本 ROAS。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-u-1' }],
        turns: streamingSettled
          ? [{
              runSeq: 1,
              turn: 1,
              startedAt: 1766102460000,
              endedAt: 1766102464000,
              endKind: 'completed',
              endError: null,
              partsTruncated: false,
              parts: [
                { kind: 'user', requestId: 'req-u-1', text: '帮我核对 SKU-DEMO-01 德国站的净毛利率与保本 ROAS。', files: [], seq: 1 },
                { kind: 'reasoning', turn: 1, step: 1, text: '正在检索德国站点 90 天退货记录与头程材积基准，避免经验值估算。', interrupted: false, seq: 2 },
                { kind: 'tool', callId: 'call-calc-01', name: 'gross_margin_breakeven_roas', file: null, turn: 1, step: 1, state: 'done', startedAt: 1766102461000, endedAt: 1766102462000, added: null, removed: null, hunks: [], resultType: 'deterministic-calculator', resultText: '净毛利率 26.40% · 保本 ROAS 3.79', seq: 3 },
                { kind: 'text', turn: 1, step: 2, text: '已核验 **SKU-DEMO-01**（德国站）实测口径：\n\n- 净毛利率：**26.40%**\n- 保本 ROAS：**3.79**', interrupted: false, seq: 4 },
              ],
            }]
          : [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['按 1688 阶梯采购价复算毛利', '核查德国 EPR 与 VAT 门槛'],
      }

    case 'action-dock-approval':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '将新品五点卖点写入工作区草稿并请求发布。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-u-2' },
          { role: 'assistant', text: '草稿已生成。本次写入需先通过高危动作双步核准。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: {
          state: 'read',
          pending: [{
            requestId: 'req-app-write-01',
            toolName: 'mcp__amazon_seller__store_listing_draft_publish',
            callId: null,
            reason: '写回商品五点卖点到连接器草稿队列',
            withdrawable: true,
            summary: { action: '写回草稿至连接器', target: '德国站 · SKU-DEMO-01', scope: '仅当前事项草稿写权限' },
          }],
          lapsed: [],
          receipts: [],
          activeGrants: [],
          code: null,
        },
        suggestions: ['仅审阅差异后再核准'],
      }

    case 'a05-quote-low-balance':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '估算近 90 天竞品评论情绪分析额度并报价。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-u-3' },
          { role: 'assistant', text: '本次任务预估需 120 额度，当前账户可用余额 35 额度（不足以启动整批采集）。请先确认额度状态。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: {
          state: 'read',
          results: [{
            resultId: 'res-a05-quote',
            tool: 'commerce_quote',
            title: '方案报价与余额核验（A05）',
            at: AT_2,
            turn: 1,
            state: 'read',
            fields: [
              { kind: 'key-values', entries: [{ name: '预估样本量', value: '2,400 条评论' }, { name: '预计消耗', value: '120 额度' }, { name: '当前可用余额', value: '35 额度（余额不足）' }] },
            ],
          }],
        },
        sessionApprovals: EMPTY_APPROVALS,
        usage: { state: 'read', plan: { remaining: 35, total: 1000 }, resources: { remaining: 12, total: 200 }, readAt: AT_2 },
        usageTokens: { state: 'read', pressureTokens: 82000, contextWindow: 128000, readAt: AT_2 },
        suggestions: ['切换 30 天轻量化样本', '前往用量与账单补充额度'],
      }

    case 'a08b-link-fuse-fallback':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '测试异常动作链接熔断与降级诊断展示。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-u-4' },
          {
            role: 'assistant',
            text: '模型文本中的伪动作链接已由语法树熔断：[立即执行危险操作](app://danger/exec)\n\n下方仅展示受控行动与脱敏降级块。',
            source: 'history',
            at: AT_2,
            attachments: [],
          },
        ],
        turns: [],
        toolResults: {
          state: 'read',
          results: [
            {
              resultId: 'res-a08b-malformed',
              tool: 'diagnostics_probe',
              title: '未知结构降级校验（UI-T14）',
              at: AT_2,
              turn: null,
              state: 'read',
              fields: [{ kind: 'unexpected_blob', raw: 'malformed-payload' }],
            },
            {
              resultId: 'res-a08b-actions',
              tool: 'business_actions_fixture',
              title: '受控行动门禁',
              at: AT_2,
              turn: null,
              state: 'read',
              fields: [],
              businessCard: {
                kind: 'commerce-diagnostics',
                diagnostics: {
                  coreMetrics: {
                    sessions: { state: 'ok', value: 6200, periodLabel: '近7天' },
                    conversionRatePct: { state: 'ok', value: 3.4, periodLabel: '近7天' },
                    adSpend: { state: 'ok', value: 1280, currency: 'USD', periodLabel: '近7天' },
                    roas: { state: 'ok', value: 2.85, periodLabel: '近7天' },
                  },
                  derivedInsights: [{ hypothesisId: 'hyp-01', statement: '建议优先补齐高曝光低转化 SKU 的主图卖点对比。' }],
                  actions: [
                    { actionId: 'act-save-1', label: '保存优化方案（待核定）', intent: 'save_deliverable', availability: 'ready', payload: { target: 'SKU-DEMO-01' } },
                    { actionId: 'act-ads-1', label: '调高广告出价（缺连接器）', intent: 'ads_bid_update', availability: 'missing_connector', unavailableHint: '需要先接入广告账户授权', payload: {} },
                  ],
                },
              },
            },
          ],
        },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['查看折叠技术详情中的降级原因'],
      }

    case 'a08c-missing-spend-roi-fuse':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '诊断独立站近 7 天转化与广告 ROI（广告平台暂未授权）。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-u-5' },
          { role: 'assistant', text: '已完成访客与转化率拉取；广告花费未接入，ROAS 保持熔断「-」不补 0。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: {
          state: 'read',
          results: [{
            resultId: 'res-a08c-missing',
            tool: 'commerce_diagnostics',
            title: '独立站经营诊断（A08c）',
            at: AT_2,
            turn: null,
            state: 'read',
            fields: [],
            businessCard: {
              kind: 'commerce-diagnostics',
              diagnostics: {
                coreMetrics: {
                  sessions: { state: 'ok', value: 18420, periodLabel: '近7天' },
                  conversionRatePct: { state: 'ok', value: 4.82, periodLabel: '近7天' },
                  adSpend: { state: 'missing', periodLabel: '近7天' },
                  roas: { state: 'missing', periodLabel: '近7天' },
                },
                derivedInsights: [{ hypothesisId: 'hyp-spend-missing', statement: '转化率高于同品类均值，待补充广告花费后即可评估投产健康度。' }],
                actions: [
                  { actionId: 'act-bind-ads', label: '接入广告数据（未授权）', intent: 'connect_ads', availability: 'unauthorized', payload: {} },
                ],
              },
            },
          }],
        },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['前往扩展接入广告平台连接器'],
      }

    case 'a08d-market-insights-evidence':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '归纳北美小家电类目需求证据与矛盾结论。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-u-6' },
          { role: 'assistant', text: '已按四级证据隔离标准提取洞察，请点击引用标签高亮核验原文。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: {
          state: 'read',
          results: [{
            resultId: 'res-a08d-insights',
            tool: 'market_insights',
            title: '市场洞察四级证据卡片（A08d）',
            at: AT_2,
            turn: null,
            state: 'read',
            fields: [],
            businessCard: {
              kind: 'market-insights',
              items: [
                {
                  insightId: 'ins-1',
                  evidenceLevel: 'high_confidence',
                  claimText: '可拆卸清洗配件成为北美台式咖啡机复购决策第一要素。',
                  occurrenceRefs: [{ docId: 'doc-reviews-us', docTitle: '北美评论样本归因库', revisionId: 'r1', lineRange: [12, 18], excerpt: '超过 41% 的五星长评直接提到水箱和冲煮头可整机拆洗。' }],
                },
                {
                  insightId: 'ins-2',
                  evidenceLevel: 'supported_by_cases',
                  caseCount: 6,
                  claimText: '附带旅行收纳袋的套装在礼赠季退货率低于单机版本。',
                  occurrenceRefs: [{ docId: 'doc-returns-us', docTitle: '季度退货复盘台账', revisionId: 'r2', lineRange: [40, 46], excerpt: '6 个重点对照 SKU 中收纳套装因外观磨损退货占比下降 1.8 个百分点。' }],
                },
                {
                  insightId: 'ins-3',
                  evidenceLevel: 'speculative',
                  claimText: '浅燕麦哑光机身在夏季户外露营场景可能有更高点击率。',
                  occurrenceRefs: [],
                },
                {
                  insightId: 'ins-4',
                  evidenceLevel: 'conflict',
                  claimText: '关于大容量水箱（2.5L 以上）是否提升溢价能力存在相反实测记录。',
                  conflictingClaims: [
                    '渠道 A（商超独立站）显示 2.5L 型号客单价高 18% 且差评极少。',
                    '渠道 B（高周转电商站）显示超过 2L 导致台面占位差评占比翻倍。',
                  ],
                  occurrenceRefs: [{ docId: 'doc-external-arch', docTitle: '外部归档调研报告', revisionId: 'r1', lineRange: [5, 9], excerpt: '跨渠道厨房台面尺寸与客单价对照表。' }],
                },
              ],
            },
          }],
        },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['查看跨文档来源定位'],
      }

    case 's23-content-review-partial':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '复核欧盟站详情页文案合规风险（仅完成部分检查）。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-u-7' },
          { role: 'assistant', text: '已生成内容审核报告：当前覆盖为「部分覆盖」，仅可声明「已检查范围内未发现」，严禁放行绿灯。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: {
          state: 'read',
          results: [{
            resultId: 'res-s23-review',
            tool: 'content_review',
            title: '内容审核报告（23 部分覆盖防误报）',
            at: AT_2,
            turn: null,
            state: 'read',
            fields: [],
            businessCard: {
              kind: 'content-review',
              report: {
                baselinePackageRevisionId: 'pkg-rev-20261219-01',
                coverageState: 'partial',
                riskSummary: 'no_known_risk',
                operationState: 'idle',
                proposals: [{
                  proposalId: 'prop-eu-01',
                  occurrenceRef: {
                    filePath: 'listings/de/bullet-points.md',
                    revisionId: 'pkg-rev-20261219-01',
                    startLine: 14,
                    endLine: 16,
                    exactQuote: '医用级抑菌保证 99.9% 无菌',
                  },
                  replacementText: '食品接触级不锈钢材质，日常清洁更省心',
                  ruleCitation: '欧盟站法规 · 禁用未经认证医疗宣传',
                }],
              },
            },
          }],
        },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['核对修订行号并采用建议'],
      }

    case 'a20c-store-access-plan':
      return {
        execution: 'idle',
        lastTurnEnd: 'completed',
        streamBroken: false,
        transcript: [
          { role: 'user', text: '唤醒 Store 接入计划抽屉 AP-20261219-DEMO1 并演示四态回执。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-u-8' },
          { role: 'assistant', text: '已前往「扩展 → 市场」打开 Store 接入计划核验与装配确认单（A20c）。', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['打开接入计划核验抽屉'],
      }

    case 's83-honest-errors':
    default:
      return {
        execution: 'idle',
        lastTurnEnd: 'error',
        streamBroken: true,
        reply: {
          error: { code: 'upstream-connection-lost', message: '本轮模型响应中途断开，已保留断连前完整记录。' },
          actions: ['retry', 'copy'],
        },
        transcript: [
          { role: 'user', text: '执行跨店库存健康诊断。', source: 'history', at: AT_1, attachments: [], messageRef: 'req-u-9' },
          { role: 'assistant', text: '已完成欧洲 3 仓前序检查……（连接在汇总阶段中断）', source: 'history', at: AT_2, attachments: [] },
        ],
        turns: [],
        toolResults: { state: 'read', results: [] },
        sessionApprovals: EMPTY_APPROVALS,
        suggestions: ['点击顶部「连接断开 / 重试」恢复会话'],
      }
  }
}
