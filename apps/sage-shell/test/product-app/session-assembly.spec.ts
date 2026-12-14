/** X-C05 (ADR-0546 §4): the conversation assembly layer. These tests pin the seven
 *  gate contracts (C1/C2/C3/C4/C9/C10/C12) and the key-stability rules the main-column
 *  switch (C07) will lean on — the assembly is the single derivation site, so a drift
 *  here is a drift everywhere. */
import { describe, expect, it } from 'vitest'

import { assembleConversation, type AssemblyInput } from '../../src/product/app/desktop/session/session-assembly.js'
import type { DesktopTurnStream } from '../../src/product/app/desktop/session/session-turns.js'

function turn(overrides: Partial<DesktopTurnStream> = {}): DesktopTurnStream {
  return {
    runSeq: 1, turn: 1, startedAt: 1_000, endedAt: 4_000, endKind: 'completed', endError: null,
    partsTruncated: false,
    parts: [
      { kind: 'user', requestId: 'req-1', text: '查库存', files: [], seq: 0 },
      { kind: 'tool', callId: 'c1', name: 'bash', file: 'run.sh', turn: 1, step: 1,
        state: 'done', startedAt: 1_100, endedAt: 1_200, added: null, removed: null, hunks: [],
        resultType: null, resultText: null, seq: 1 },
      { kind: 'text', turn: 1, step: 2, text: '库存充足。', interrupted: false, seq: 2 },
    ],
    ...overrides,
  }
}

const BASE: AssemblyInput = { executing: false, turns: [turn()] }

describe('C1 — running only from the live execution flag', () => {
  it('accepted end but not executing → complete, never running', () => {
    const nodes = assembleConversation(BASE)
    const status = nodes.find((node) => node.kind === 'turn-status')
    expect(status !== undefined && status.status.type).toBe('complete')
  })
  it('unfinished turn without executing → incomplete unknown, never running', () => {
    const nodes = assembleConversation({ ...BASE, turns: [turn({ endKind: null, endedAt: null })] })
    const status = nodes.find((node) => node.kind === 'turn-status')
    expect(status !== undefined && status.status.type).toBe('incomplete')
    expect(status !== undefined && status.status.type === 'incomplete' && status.status.reason).toBe('unknown')
  })
  it('unfinished turn while executing → running (the only source)', () => {
    const nodes = assembleConversation({ ...BASE, executing: true, turns: [turn({ endKind: null, endedAt: null })] })
    const status = nodes.find((node) => node.kind === 'turn-status')
    expect(status !== undefined && status.status.type).toBe('running')
  })
})

describe('C2 — streaming is display-only', () => {
  it('text in an unfinished turn streams; the same text at turn end does not', () => {
    const live = assembleConversation({ ...BASE, executing: true, turns: [turn({ endKind: null, endedAt: null })] })
    const answer = live.find((node) => node.kind === 'answer')
    expect(answer !== undefined && answer.streaming).toBe(true)
    const settled = assembleConversation(BASE)
    const settledAnswer = settled.find((node) => node.kind === 'answer')
    expect(settledAnswer !== undefined && settledAnswer.streaming).toBe(false)
  })
})

describe('C3 — unknown outcome only verifies', () => {
  it('outcome-unknown yields the verify wording, not a retry', () => {
    const nodes = assembleConversation({ ...BASE, turns: [turn({ endKind: null, endedAt: null })], pendingApprovals: [] })
    // unknown surfaces through the status headline; the failure node never appears for
    // unknown (only for endKind error), so verify lives on the receipt wording.
    const status = nodes.find((node) => node.kind === 'turn-status')
    expect(status !== undefined && status.status.type).toBe('incomplete')
    const failure = nodes.find((node) => node.kind === 'failure')
    expect(failure).toBeUndefined()
  })
})

describe('C4 — retry only when the wire carries it', () => {
  it('error turn without replyActions has no retry action', () => {
    const nodes = assembleConversation({ ...BASE, turns: [turn({ endKind: 'error', endedAt: 2_000 })] })
    const failure = nodes.find((node) => node.kind === 'failure')
    expect(failure !== undefined && failure.actions).toEqual(['open-settings'])
  })
  it('error turn with replyActions retry gains retry first', () => {
    const nodes = assembleConversation({ ...BASE, replyActions: ['retry'], turns: [turn({ endKind: 'error', endedAt: 2_000 })] })
    const failure = nodes.find((node) => node.kind === 'failure')
    expect(failure !== undefined && failure.actions).toEqual(['retry', 'open-settings'])
  })
})

describe('C9 — three states and basenames', () => {
  it('steps carry verb, basename target and the tool state', () => {
    const nodes = assembleConversation(BASE)
    const status = nodes.find((node) => node.kind === 'turn-status')
    const step = status !== undefined && status.kind === 'turn-status' ? status.steps[0] : undefined
    expect(step?.verb).toBe('处理数据')
    // X-C01 boundary: command-family tools never show a target, even when the wire
    // carried a file name — the basename rule belongs to read/write families.
    expect(step?.target).toBeNull()
    expect(step?.state).toBe('done')
    expect(step?.detailRef).toBe('c1')
  })
  it('a read-family step shows the basename target', () => {
    const nodes = assembleConversation({
      ...BASE,
      turns: [turn({
        parts: [
          { kind: 'user', requestId: 'req-1', text: '看表', files: [], seq: 0 },
          { kind: 'tool', callId: 'c9', name: 'read', file: '/tmp/stock.csv', turn: 1, step: 1,
            state: 'done', startedAt: 1_100, endedAt: 1_200, added: null, removed: null, hunks: [],
            resultType: null, resultText: null, seq: 1 },
        ],
      })],
    })
    const status = nodes.find((node) => node.kind === 'turn-status')
    const step = status !== undefined && status.kind === 'turn-status' ? status.steps[0] : undefined
    expect(step?.verb).toBe('查看资料')
    expect(step?.target).toBe('stock.csv')
  })
})

describe('C10 — absent fields stay null, never 0', () => {
  it('a turn with no tool steps omits sources and step counts', () => {
    const nodes = assembleConversation({
      ...BASE,
      turns: [turn({ parts: [{ kind: 'user', requestId: 'req-1', text: '你好', files: [], seq: 0 }] })],
    })
    const status = nodes.find((node) => node.kind === 'turn-status')
    expect(status !== undefined && status.kind === 'turn-status' && status.stats.sourcesRead).toBeNull()
    expect(status !== undefined && status.kind === 'turn-status' && status.stats.stepCount).toBeNull()
    expect(status !== undefined && status.kind === 'turn-status' && status.headline).toContain('已完成')
    expect(status !== undefined && status.kind === 'turn-status' && status.headline).not.toContain('查阅 0')
  })
  it('streamBroken degrades to the flat transcript only', () => {
    const nodes = assembleConversation({
      ...BASE,
      streamBroken: true,
      messages: [
        { role: 'user', text: '问题' },
        { role: 'assistant', text: '回答' },
      ],
      turns: [turn()],
    })
    expect(nodes.every((node) => node.kind === 'user' || node.kind === 'answer')).toBe(true)
    expect(nodes.filter((node) => node.kind === 'answer')).toHaveLength(1)
    const answer = nodes.find((node) => node.kind === 'answer')
    expect(answer !== undefined && answer.streaming).toBe(false)
  })
})

describe('C12 — edits create versions, not overwrites', () => {
  it('two user parts with distinct requestIds yield two user nodes with distinct keys', () => {
    const edited: DesktopTurnStream = turn({
      parts: [
        { kind: 'user', requestId: 'req-1', text: '原话', files: [], seq: 0 },
        { kind: 'user', requestId: 'req-1:v2', text: '改后的话', files: [], seq: 3 },
        { kind: 'text', turn: 1, step: 2, text: '回答', interrupted: false, seq: 4 },
      ],
    })
    const nodes = assembleConversation({ ...BASE, turns: [edited] })
    const users = nodes.filter((node) => node.kind === 'user')
    expect(users).toHaveLength(2)
    expect(new Set(users.map((node) => node.key)).size).toBe(2)
  })
})

describe('requires-action statuses (C8 semantics untouched)', () => {
  it('pending approval flips the turn to requires-action approval', () => {
    const nodes = assembleConversation({ ...BASE, pendingApprovals: [{ requestId: 'ap-1', callId: 'c1' }] })
    const status = nodes.find((node) => node.kind === 'turn-status')
    expect(status !== undefined && status.status.type).toBe('requires-action')
    expect(status !== undefined && status.status.type === 'requires-action' && status.status.reason).toBe('approval')
  })
  it('pending clarification flips to requires-action clarification', () => {
    const nodes = assembleConversation({ ...BASE, pendingClarifications: [{ requestId: 'cl-1' }] })
    const status = nodes.find((node) => node.kind === 'turn-status')
    expect(status !== undefined && status.status.type === 'requires-action' && status.status.reason).toBe('clarification')
  })
})

describe('key stability (C05 acceptance)', () => {
  it('same input twice produces identical keys in order', () => {
    const first = assembleConversation(BASE).map((node) => node.key)
    const second = assembleConversation(BASE).map((node) => node.key)
    expect(first).toEqual(second)
  })
  it('appending a part keeps every earlier key unchanged', () => {
    const before = assembleConversation(BASE).map((node) => node.key)
    const extended = assembleConversation({
      ...BASE,
      turns: [turn({
        parts: [
          ...turn().parts,
          { kind: 'tool', callId: 'c2', name: 'web_search', file: null, turn: 1, step: 3,
            state: 'done', startedAt: 1_300, endedAt: 1_400, added: null, removed: null, hunks: [],
            resultType: null, resultText: null, seq: 5 },
        ],
      })],
    })
    const after = extended.map((node) => node.key)
    for (let index = 0; index < before.length; index += 1) expect(after[index]).toBe(before[index])
    // The appended tool step is carried inside the same turn-status node (its steps grow),
    // so node count may stay equal — what the gate pins is that no earlier key moved.
  })
  it('receipt keys follow r:{requestId}; suggestions key on the turn', () => {
    const nodes = assembleConversation({
      ...BASE,
      approvalReceipts: [{ requestId: 'ap-9', outcome: 'allowed-once', submittedAt: '2026-11-28T00:00:00Z', verifyOnly: false }],
      suggestions: ['下一步 A', '下一步 B'],
    })
    const receipt = nodes.find((node) => node.kind === 'receipt')
    expect(receipt?.key).toBe('r:ap-9')
    const suggestions = nodes.find((node) => node.kind === 'suggestions')
    expect(suggestions?.key).toBe('suggestions:1')
  })

  it('CUX-04: assembles all 13 ConversationNode kinds deterministically and keeps reserved advisor/warning slots optional', () => {
    const rich = turn({
      parts: [
        { kind: 'user', requestId: 'req-rich', text: '生成站点报告', files: [], seq: 0 },
        { kind: 'reasoning', turn: 1, step: 0, text: '先查清各站点毛利。', interrupted: false, seq: 1 },
        { kind: 'tool', callId: 'c-rich', name: 'bash', file: 'calc.sh', turn: 1, step: 1,
          state: 'done', startedAt: 1_100, endedAt: 1_200, added: 4, removed: 2, hunks: [],
          resultType: null, resultText: null, seq: 2 },
        { kind: 'text', turn: 1, step: 2, text: '站点报告已生成。', interrupted: false, seq: 3 },
      ],
    })
    const nodes = assembleConversation({
      executing: false,
      turns: [rich],
      historyGap: { beforeSeq: 12, hiddenCount: 8 },
      artifacts: [{ artifactId: 'art-1', name: '利润表.csv', kind: 'csv', bytes: 2048, state: 'ready' }],
      parallelSubRuns: {
        state: 'read',
        parentSessionId: 'sess-main',
        subRuns: [{ sessionId: 'sub-1', toolCallId: 'call_1', state: 'completed', excerpt: '已完成核对' }],
      },
      deliveryAcceptance: {
        matterRef: 'matter-1',
        summary: '1 份成果待确认',
        verdict: 'pending',
        items: [{ name: '利润表.csv', state: 'ready' }],
      },
      reviewReport: {
        report: {
          reportId: 'rep-1',
          matterId: 'matter-1',
          artifactId: 'art-1',
          verdict: '待处理',
          expertIds: [],
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
        findings: [],
      },
      modelQueue: { state: 'read', verdict: 'retrying', retries: [], verifyOnly: false, reason: 'rate-limit' },
      commandResult: { command: '/help', title: '快捷指令清单', body: '可用指令已列出。', status: 'ok' },
      approvalReceipts: [{ requestId: 'ap-10', outcome: 'allowed-once', submittedAt: '2026-12-01T08:15:00Z', verifyOnly: false, withdrawable: true }],
      suggestions: ['继续看德国站'],
      mgtAdvisor: true,
      localTokenWarning: '本轮本地用量已接近上限',
    })

    const kinds = new Set(nodes.map((node) => node.kind))
    expect(kinds).toEqual(new Set([
      'history-gap', 'user', 'turn-status', 'answer', 'artifact',
      'parallel-subruns', 'delivery-acceptance', 'review-report',
      'model-queue', 'command-result', 'receipt', 'suggestions',
    ]))
    expect(new Set(nodes.map((node) => node.key)).size).toBe(nodes.length)

    const turnStatus = nodes.find((node) => node.kind === 'turn-status')
    expect(turnStatus?.reasoning).toHaveLength(1)
    expect(turnStatus?.stats.artifactsMade).toBe(1)

    const answer = nodes.find((node) => node.kind === 'answer')
    expect(answer?.mgtAdvisor).toBe(true)
    expect(answer?.localTokenWarning).toBe('本轮本地用量已接近上限')

    const withFailure = assembleConversation({
      executing: false,
      turns: [turn({ endKind: 'error', endedAt: 2_000, endError: { code: 'TIMEOUT', message: 'raw upstream error' } })],
    })
    const failure = withFailure.find((node) => node.kind === 'failure')
    expect(failure?.techDetail).toBe('raw upstream error')
  })
})

describe('UI-T14 — business actions enter the registry as their own node', () => {
  it('folds backend-issued actions into a stable business-actions node without touching other nodes', () => {
    const nodes = assembleConversation({
      ...BASE,
      diagnosticActions: [{
        actionId: 'act-1',
        label: '调整满减阈值',
        intent: 'adjust_free_shipping',
        availability: 'missing_connector',
        unavailableHint: '未接入 Shopify 连接器',
        payload: {},
      }],
    })
    const actionNode = nodes.find((node) => node.kind === 'business-actions')
    expect(actionNode?.kind).toBe('business-actions')
    expect(actionNode?.actions).toHaveLength(1)
    expect(new Set(nodes.map((node) => node.key)).size).toBe(nodes.length)
    // Omitted input keeps the node out entirely.
    expect(assembleConversation(BASE).some((node) => node.kind === 'business-actions')).toBe(false)
  })
})

describe('UI-T16 / UI-T17 — diagnostics and insights enter the registry as their own nodes', () => {
  it('adds commerce-diagnostics and market-insights nodes only when their DTOs are supplied', () => {
    const nodes = assembleConversation({
      ...BASE,
      commerceDiagnostics: {
        coreMetrics: {
          sessions: { state: 'missing', periodLabel: '近 7 天' },
          conversionRatePct: { state: 'missing', periodLabel: '近 7 天' },
          adSpend: { state: 'missing', periodLabel: '近 7 天' },
          roas: { state: 'missing', periodLabel: '近 7 天' },
        },
        derivedInsights: [],
        actions: [],
      },
      marketInsights: [{
        insightId: 'i-1',
        evidenceLevel: 'speculative',
        claimText: '推测结论',
        occurrenceRefs: [],
      }],
    })
    expect(nodes.filter((node) => node.kind === 'commerce-diagnostics')).toHaveLength(1)
    expect(nodes.filter((node) => node.kind === 'market-insights')).toHaveLength(1)
    expect(new Set(nodes.map((node) => node.key)).size).toBe(nodes.length)
    const plain = assembleConversation(BASE)
    expect(plain.some((node) => node.kind === 'commerce-diagnostics' || node.kind === 'market-insights')).toBe(false)
  })
})

describe('UI-T18 — content review enters the registry as its own node', () => {
  it('adds a content-review node only when the report is supplied', () => {
    const nodes = assembleConversation({
      ...BASE,
      contentReview: {
        baselinePackageRevisionId: 'rev-882a',
        coverageState: 'partial',
        riskSummary: 'no_known_risk',
        operationState: 'idle',
        proposals: [],
      },
    })
    const review = nodes.find((node) => node.kind === 'content-review')
    expect(review?.kind).toBe('content-review')
    expect(review?.report.coverageState).toBe('partial')
    expect(new Set(nodes.map((node) => node.key)).size).toBe(nodes.length)
    expect(assembleConversation(BASE).some((node) => node.kind === 'content-review')).toBe(false)
  })
})

describe('T-W6-01 — structured tool results project into Wave 3 cards', () => {
  const diagnostics = {
    coreMetrics: {
      sessions: { state: 'ok' as const, value: 10, periodLabel: '近 7 天' },
      conversionRatePct: { state: 'ok' as const, value: 2.5, periodLabel: '近 7 天' },
      adSpend: { state: 'missing' as const, periodLabel: '缺' },
      roas: { state: 'missing' as const, periodLabel: '缺广告花费' },
    },
    derivedInsights: [],
    actions: [],
  }
  const insights = [{ insightId: 'i1', evidenceLevel: 'speculative' as const, claimText: '推测', occurrenceRefs: [] }]
  const review = {
    baselinePackageRevisionId: 'rev-1', coverageState: 'partial' as const,
    riskSummary: 'no_known_risk' as const, operationState: 'idle' as const, proposals: [],
  }
  const toolResults = {
    state: 'read' as const,
    results: [
      { resultId: 'r1', tool: 'commerce', title: '经营诊断', at: 't', turn: 1, state: 'read' as const, fields: [], businessCard: { kind: 'commerce-diagnostics' as const, diagnostics } },
      { resultId: 'r2', tool: 'commerce', title: '市场洞察', at: 't', turn: 1, state: 'read' as const, fields: [], businessCard: { kind: 'market-insights' as const, items: insights } },
      { resultId: 'r3', tool: 'review', title: '内容审核', at: 't', turn: 1, state: 'read' as const, fields: [], businessCard: { kind: 'content-review' as const, report: review } },
      { resultId: 'r4', tool: 'kb', title: '知识覆盖', at: 't', turn: 1, state: 'read' as const, fields: [], businessCard: { kind: 'knowledge-coverage' as const, coverage: { queries: [], sources: [], skills: [] } } },
      { resultId: 'r5', tool: 'commerce', title: '畸形', at: 't', turn: 1, state: 'read' as const, fields: [{ kind: 'fallback' as const, code: 'tool-result-shape-fallback', techDetail: 'x' }] },
    ],
  }

  it('adds the four card kinds from their tool results and skips the flat coverage block', () => {
    const nodes = assembleConversation({ ...BASE, toolResults })
    expect(nodes.filter((node) => node.kind === 'commerce-diagnostics')).toHaveLength(1)
    expect(nodes.filter((node) => node.kind === 'market-insights')).toHaveLength(1)
    expect(nodes.filter((node) => node.kind === 'content-review')).toHaveLength(1)
    // Knowledge coverage renders as the flat process section, not a conversation card.
    expect(nodes.some((node) => node.key.includes('knowledge-coverage'))).toBe(false)
    expect(new Set(nodes.map((node) => node.key)).size).toBe(nodes.length)
    const keys = nodes.map((node) => node.key)
    expect(keys).toContain('commerce-diagnostics:tool:r1')
    expect(keys).toContain('market-insights:tool:r2')
    expect(keys).toContain('content-review:tool:r3:rev-1')
  })

  it('binds a stamped result to its own turn and an unstamped one to the tail', () => {
    const older = turn({ runSeq: 1, turn: 1 })
    const newer = turn({ runSeq: 2, turn: 2 })
    const nodes = assembleConversation({
      executing: false,
      turns: [older, newer],
      toolResults: {
        state: 'read',
        results: [
          { resultId: 'old', tool: 'commerce', title: '旧卡', at: 't', turn: 1, state: 'read', fields: [], businessCard: { kind: 'commerce-diagnostics', diagnostics } },
          { resultId: 'tail', tool: 'commerce', title: '尾卡', at: 't', turn: null, state: 'read', fields: [], businessCard: { kind: 'market-insights', items: insights } },
        ],
      },
    })
    expect(nodes.find((node) => node.kind === 'commerce-diagnostics')?.turn).toBe(1)
    expect(nodes.find((node) => node.kind === 'market-insights')?.turn).toBe(2)
  })
})
