import { describe, expect, it } from 'vitest'

import type { ArtifactRecord } from '../src/main/matter/artifacts.js'
import { executeDeterministicCalculator } from '../src/domain/deterministic-calculators.js'
import { createToolResults } from '../src/main/session/tool-results.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'

/**
 * Ticket 033 (US-175/176, D-048): typed tool results through Sage-owned components.
 *
 * The declaration is untrusted plugin-side data: a strict parser admits the supported types with
 * bounded sizes, masks sensitive fields, resolves image refs against the 015 store (ready images
 * only), refuses unsupported types BY NAME, and never lets raw payload or extra keys cross the
 * projection. Nothing in the module executes: no scripts, no authoritative action inputs.
 */

const imageRecord = (overrides: Partial<ArtifactRecord> = {}): ArtifactRecord => ({
  artifactId: 'art-1',
  matterRef: 'matter:1',
  workspaceRoot: '/w',
  path: '/w/chart.png',
  name: 'chart.png',
  kind: 'image',
  version: 'v7',
  bytes: 128,
  state: 'ready',
  observedAt: 't',
  ...overrides,
})

const harness = (declarations: readonly unknown[] | undefined, records: readonly ArtifactRecord[] = []) => createToolResults({
  ...(declarations === undefined ? {} : { declarations: () => declarations }),
  artifactRecord: (artifactId) => records.find((record) => record.artifactId === artifactId),
})

const base = { resultId: 'r1', tool: 'web.fetch', title: '抓取结果', at: '2026-10-03T10:00:00.000Z' }

describe('the typed tool-results module (ticket 033)', () => {
  it('renders each supported type as its own Sage-owned view, with sensitive fields masked', () => {
    const status = harness([
      { ...base, type: 'text', text: '第一行\n第二行' },
      { ...base, resultId: 'r2', type: 'key-values', fields: [{ name: '状态码', value: '200' }, { name: 'Authorization', value: 'Bearer sk-secret-123', sensitive: true }] },
      { ...base, resultId: 'r3', type: 'table', columns: ['渠道', '数量'], rows: [['直营', '12'], ['分销', '7']] },
      { ...base, resultId: 'r4', type: 'link', label: '官方文档', url: 'https://docs.example.com/guide?x=1' },
      { ...base, resultId: 'r5', type: 'image', artifactId: 'art-1' },
    ], [imageRecord()]).list()
    expect(status.state).toBe('read')
    if (status.state !== 'read') return
    expect(status.results).toHaveLength(5)
    const [text, kv, table, link, image] = status.results as Array<Record<string, unknown>>
    expect((text.fields as Array<Record<string, unknown>>)[0]).toMatchObject({ kind: 'text', text: '第一行\n第二行' })
    const kvField = (kv.fields as Array<Record<string, unknown>>)[0] as { entries: { name: string, value: string }[] }
    expect(kvField.entries).toEqual([{ name: '状态码', value: '200' }, { name: 'Authorization', value: '（已脱敏）' }])
    // The raw secret never crosses this projection.
    expect(JSON.stringify(status)).not.toContain('sk-secret-123')
    expect((table.fields as Array<Record<string, unknown>>)[0]).toMatchObject({ kind: 'table', columns: ['渠道', '数量'], rows: [['直营', '12'], ['分销', '7']] })
    expect((link.fields as Array<Record<string, unknown>>)[0]).toMatchObject({ kind: 'link', label: '官方文档', host: 'docs.example.com' })
    // Image refs resolve to the ready artifact of this run — name + version, never the path.
    expect((image.fields as Array<Record<string, unknown>>)[0]).toMatchObject({ kind: 'image', name: 'chart.png', artifactId: 'art-1', version: 'v7' })
    expect(JSON.stringify(status)).not.toContain('/w/chart.png')
  })

  it('refuses unsupported types by name and never approximates them', () => {
    const status = harness([
      { ...base, type: 'webgl-scene', data: { vertices: 1 } },
      { ...base, resultId: 'r2', type: 'text', text: 'ok' },
    ]).list()
    if (status.state !== 'read') throw new Error('expected read')
    const [unsupported] = status.results as Array<Record<string, unknown>>
    expect(unsupported).toMatchObject({ state: 'unsupported', declaredType: 'webgl-scene', tool: 'web.fetch' })
    // No fields are invented for it — nothing renders as substitute content.
    expect('fields' in unsupported).toBe(false)
  })

  it('keeps per-entry refusals honest: bad links and unpermitted images get codes, not entries', () => {
    const status = harness([
      { ...base, type: 'link', label: '危险链接', url: 'javascript:alert(1)' },
      { ...base, resultId: 'r2', type: 'image', artifactId: 'art-missing' },
      { ...base, resultId: 'r3', type: 'image', artifactId: 'art-text' },
      { ...base, resultId: 'r4', type: 'image', artifactId: 'art-absent' },
    ], [imageRecord({ artifactId: 'art-text', kind: 'text' }), imageRecord({ artifactId: 'art-absent', state: 'absent' })]).list()
    if (status.state !== 'read') throw new Error('expected read')
    const fields = (status.results as Array<{ fields: Array<Record<string, unknown>> }>).map((result) => result.fields[0])
    expect(fields[0]).toEqual({ kind: 'refused', code: 'link-scheme-refused' })
    expect(fields[1]).toEqual({ kind: 'refused', code: 'tool-result-image-not-permitted' })
    expect(fields[2]).toEqual({ kind: 'refused', code: 'tool-result-image-not-permitted' })
    expect(fields[3]).toEqual({ kind: 'refused', code: 'tool-result-image-not-permitted' })
  })

  it('bounds every field and drops extra keys; a throwing source is unavailable, never a partial list', () => {
    const big = harness([
      { ...base, type: 'text', text: 'x'.repeat(9000) },
      { ...base, resultId: 'r2', type: 'table', columns: ['a'], rows: [['1'], ['2'], ['3']], secretExtra: 'boom' },
    ]).list()
    if (big.state !== 'read') throw new Error('expected read')
    const [overlong, table] = big.results as Array<{ fields: Array<Record<string, unknown>> }>
    expect(overlong.fields[0]).toEqual({ kind: 'refused', code: 'tool-result-field-invalid' })
    expect(table.fields[0]).toMatchObject({ kind: 'table' })
    expect(JSON.stringify(big)).not.toContain('secretExtra')
    expect(JSON.stringify(big)).not.toContain('boom')

    const many = harness(Array.from({ length: 40 }, (_value, index) => ({ ...base, resultId: `r${String(index)}`, type: 'text', text: 't' }))).list()
    if (many.state !== 'read') throw new Error('expected read')
    expect(many.results).toHaveLength(32)

    expect(harness(undefined).list()).toEqual({ state: 'unavailable', reason: 'tool-results-provider-unavailable' })
    const throwing = createToolResults({ declarations: () => { throw new Error('down') }, artifactRecord: () => undefined }).list()
    expect(throwing).toEqual({ state: 'unavailable', reason: 'tool-results-read-failed' })
  })
})

describe('UI-T14 (T-W3-01) — tolerant projection never swallows a malformed entry', () => {
  it('normalizes scalar cells, short rows and missing names instead of refusing the table', () => {
    const status = harness([
      { ...base, type: 'table', columns: ['SKU', '可用库存', '状态'], rows: [['X1-DE-AIR', 312], [42, true, null]] },
      { ...base, resultId: 'r2', type: 'key-values', fields: [{ name: '状态码', value: 200 }, { name: null, value: null }, { name: 'ready', value: true }] },
    ]).list()
    if (status.state !== 'read') throw new Error('expected read')
    const [table, kvs] = status.results as Array<{ fields: Array<Record<string, unknown>> }>
    expect(table.fields[0]).toEqual({
      kind: 'table',
      columns: ['SKU', '可用库存', '状态'],
      rows: [['X1-DE-AIR', '312', ''], ['42', '是', '']],
    })
    expect(kvs.fields[0]).toEqual({
      kind: 'key-values',
      entries: [
        { name: '状态码', value: '200' },
        { name: '（未命名）', value: '（无值）' },
        { name: 'ready', value: '是' },
      ],
    })
  })

  it('degrades an irrecoverable table to a sanitized fallback with a collapsed diagnostic', () => {
    const status = harness([
      {
        ...base,
        type: 'table',
        columns: ['SKU'],
        rows: [['X1', { warehouseCode: null }]],
        authorization: 'Bearer sk-live-should-never-leak',
        machinePath: '/Users/pray/project/secret/table.json',
      },
      { ...base, resultId: 'r2', type: 'table', columns: ['A'], rows: [['1', 'extra']] },
      { ...base, resultId: 'r3', type: 'key-values', fields: [{ name: '嵌套', value: { nested: { deep: true } } }] },
    ]).list()
    if (status.state !== 'read') throw new Error('expected read')
    // The entry stays: three results, each with a fallback field — not a vanished row.
    expect(status.results).toHaveLength(3)
    for (const result of status.results as Array<{ fields: Array<Record<string, unknown>> }>) {
      expect(result.fields[0]).toMatchObject({ kind: 'fallback', code: 'tool-result-shape-fallback' })
    }
    const serialized = JSON.stringify(status)
    expect(serialized).not.toContain('sk-live-should-never-leak')
    expect(serialized).not.toContain('/Users/pray')
    const detail = (status.results[0] as { fields: Array<{ techDetail?: string }> }).fields[0]?.techDetail ?? ''
    expect(detail.length).toBeLessThanOrEqual(600)
    expect(detail).toContain('表格')
  })

  it('still refuses overlong text and unsupported types by name', () => {
    const status = harness([
      { ...base, type: 'text', text: 'x'.repeat(9000) },
      { ...base, resultId: 'r2', type: 'webgl-scene' },
    ]).list()
    if (status.state !== 'read') throw new Error('expected read')
    expect((status.results[0] as { fields: Array<Record<string, unknown>> }).fields[0]).toEqual({ kind: 'refused', code: 'tool-result-field-invalid' })
    expect(status.results[1]).toMatchObject({ state: 'unsupported', declaredType: 'webgl-scene' })
  })
})

describe('T-W6-01 — structured business payloads take their own guarded slot', () => {
  const metric = (value: number, periodLabel = '近 7 天') => ({ state: 'ok', value, periodLabel })
  const action = {
    actionId: 'act-1', label: '调整包邮门槛', intent: 'adjust_free_shipping', availability: 'ready', payload: { threshold: 39 },
  }
  const diagnostics = {
    coreMetrics: {
      sessions: metric(1820),
      conversionRatePct: metric(3.4),
      adSpend: metric(120.5, '近 7 天 · USD'),
      roas: { state: 'missing', periodLabel: '缺广告花费' },
    },
    derivedInsights: [{ hypothesisId: 'h1', statement: '转化率下降可能与主图有关' }],
    actions: [action],
  }
  const insights = [{
    insightId: 'i1',
    evidenceLevel: 'conflict',
    claimText: '竞品价格带存在分歧',
    conflictingClaims: ['样本 A 认为 19.99 是主流', '样本 B 认为 24.99 更稳'],
    occurrenceRefs: [{ docId: 'doc-1', docTitle: '竞品报告', lineRange: [12, 18], excerpt: '价格带对比' }],
  }]
  const review = {
    baselinePackageRevisionId: 'rev-1',
    coverageState: 'partial',
    riskSummary: 'no_known_risk',
    operationState: 'idle',
    proposals: [{
      proposalId: 'p1',
      occurrenceRef: { filePath: 'listing.md', revisionId: 'rev-1', startLine: 3, endLine: 4, exactQuote: '最安全' },
      replacementText: '经过测试',
      ruleCitation: 'A3 绝对化用语',
    }],
  }
  const coverage = {
    queries: [{ queryId: 'q1', libraryLabel: '选品库', state: 'hit', hitCount: 3 }],
    sources: [{ refId: 's1', label: '本地选品表', kind: 'verified_local' }, { refId: 's2', label: '外部竞品页', kind: 'external', url: 'https://example.com/a' }],
    skills: [{ skillId: 'sk1', label: '选品分析', state: 'loaded' }],
  }

  it('admits all four structured payloads as businessCard and keeps fields empty', () => {
    const status = harness([
      { ...base, type: 'commerce-diagnostics', diagnostics },
      { ...base, resultId: 'r2', type: 'market-insights', items: insights },
      { ...base, resultId: 'r3', type: 'content-review', report: review },
      { ...base, resultId: 'r4', type: 'knowledge-coverage', coverage },
    ]).list()
    if (status.state !== 'read') throw new Error('expected read')
    const [commerce, market, content, knowledge] = status.results as Array<{ fields: unknown[], businessCard?: { kind: string } }>
    expect(commerce?.businessCard?.kind).toBe('commerce-diagnostics')
    expect(market?.businessCard?.kind).toBe('market-insights')
    expect(content?.businessCard?.kind).toBe('content-review')
    expect(knowledge?.businessCard?.kind).toBe('knowledge-coverage')
    for (const result of [commerce, market, content, knowledge]) expect(result?.fields).toEqual([])
  })

  it('degrades every malformed payload to a sanitized fallback field', () => {
    const status = harness([
      { ...base, type: 'commerce-diagnostics', diagnostics: { ...diagnostics, coreMetrics: { ...diagnostics.coreMetrics, roas: undefined } } },
      { ...base, resultId: 'r2', type: 'market-insights', items: [{ insightId: 'i1', evidenceLevel: 'conflict', claimText: '缺双栏', occurrenceRefs: [] }] },
      { ...base, resultId: 'r3', type: 'content-review', report: { ...review, proposals: [{ proposalId: 'p1', occurrenceRef: { filePath: 'a', revisionId: 'r', startLine: 1, endLine: 2 }, replacementText: 'x', ruleCitation: 'y' }] } },
      { ...base, resultId: 'r4', type: 'knowledge-coverage', coverage: { ...coverage, queries: [{ queryId: 'q1', libraryLabel: '选品库', state: 'exploded' }] } },
      { ...base, resultId: 'r5', type: 'commerce-diagnostics', diagnostics: { ...diagnostics, coreMetrics: { ...diagnostics.coreMetrics, roas: undefined }, authorization: 'Bearer sk-live-never', machinePath: '/Users/pray/secret/x.json' } },
    ]).list()
    if (status.state !== 'read') throw new Error('expected read')
    for (const result of status.results as Array<{ fields: Array<Record<string, unknown>> }>) {
      expect(result.fields[0]).toMatchObject({ kind: 'fallback', code: 'tool-result-shape-fallback' })
    }
    const serialized = JSON.stringify(status)
    expect(serialized).not.toContain('sk-live-never')
    expect(serialized).not.toContain('/Users/pray')
  })
})


describe('seller-visible tool result projection', () => {
  it.each(['mcp__diagnostics__read', 'bash'])(
    'projects untrusted %s output through the production readState handler', async (tool) => {
      const url = 'https://example.com/AGT-005?stage=D04-05#A3'
      const raw = [
        { ...base, resultId: 'AGT-005', tool, type: 'text', title: '报告 AGT-005 D04-05 A3', text: '详情 /Users/alice/secret AGT-005 D04-05 A3' },
        { ...base, resultId: 'link', tool, type: 'link', label: '证据 AGT-005', url },
        { ...base, resultId: 'error', tool: 'gross_margin_breakeven_roas', type: 'text', text: JSON.stringify({ ok: false, message: '执行失败 /Users/alice/secret AGT-005 D04-05 A3' }) },
      ]
      const original = structuredClone(raw)
      const store = harness(raw)
      const service = createSageAppServiceProviders({
        viewState: null,
        vault: { status: () => 'signed-out', snapshot: () => ({ status: 'signed-out', displayName: null }) } as never,
        adapter: {} as never,
        toolResults: () => store.list(),
      })
      const response = await service.readState()
      expect(response.status).toBe(200)
      const state = await response.json() as { toolResults: ReturnType<typeof store.list> }
      if (state.toolResults.state !== 'read') throw new Error('expected read')
      expect(state.toolResults.results[0]).toMatchObject({
        resultId: 'AGT-005', tool, title: '报告 [REDACTED] [REDACTED] [REDACTED]',
        fields: [{ kind: 'text', text: '详情 [REDACTED] [REDACTED] [REDACTED] [REDACTED]' }],
      })
      expect(state.toolResults.results[1]).toMatchObject({
        resultId: 'link', tool, fields: [{ kind: 'link', label: '证据 [REDACTED]', url }],
      })
      const error = state.toolResults.results[2]
      if (error?.state !== 'read' || error.fields[0]?.kind !== 'fallback') throw new Error('expected fallback')
      expect(error.fields[0].code).toBe('tool-result-shape-fallback')
      expect(error.fields[0].techDetail).not.toMatch(/\/Users\/alice\/secret|AGT-005|D04-05|\bA3\b/)
      expect(raw).toEqual(original)
    },
  )

  it('returns a named failure without exposing a thrown provider message', async () => {
    const store = createToolResults({
      declarations: () => { throw new Error('/Users/alice/secret AGT-005 D04-05 A3') },
      artifactRecord: () => undefined,
    })
    const service = createSageAppServiceProviders({
      viewState: null,
      vault: { status: () => 'signed-out', snapshot: () => ({ status: 'signed-out', displayName: null }) } as never,
      adapter: {} as never,
      toolResults: () => store.list(),
    })
    const response = await service.readState()
    expect(response.status).toBe(200)
    expect((await response.json() as { toolResults: unknown }).toolResults).toEqual({
      state: 'unavailable', reason: 'tool-results-read-failed',
    })
  })

  it('sanitizes display fields without changing identifiers, URLs, masks or refusals', () => {
    const url = 'https://example.com/ST-01?source=MCP'
    const status = harness([
      { ...base, resultId: 'ST-01', tool: 'MCP', title: 'MCP ST-01', type: 'text', text: 'A3 /Users/alice/secret' },
      { ...base, resultId: 'kv', type: 'key-values', fields: [{ name: 'MCP', value: 'ST-01' }, { name: 'secret', value: 'do-not-show', sensitive: true }] },
      { ...base, resultId: 'table', type: 'table', columns: ['A3', '数量'], rows: [['MCP', 42]] },
      { ...base, resultId: 'link', type: 'link', label: 'MCP', url, text: 'ST-01' },
      { ...base, resultId: 'image', type: 'image', artifactId: 'ST-01' },
      { ...base, resultId: 'bad-link', type: 'link', label: 'MCP', url: 'javascript:alert(1)' },
      { ...base, resultId: 'unknown', type: 'MCP ST-01' },
    ], [imageRecord({ artifactId: 'ST-01', name: 'A3 MCP.png' })]).list()
    if (status.state !== 'read') throw new Error('expected read')
    expect(status.results[0]).toMatchObject({ resultId: 'ST-01', tool: 'MCP', title: '[REDACTED] [REDACTED]', fields: [{ kind: 'text', text: '[REDACTED] [REDACTED]' }] })
    expect(status.results[1]).toMatchObject({ fields: [{ kind: 'key-values', entries: [{ name: '[REDACTED]', value: '[REDACTED]' }, { name: 'secret', value: '（已脱敏）' }] }] })
    expect(status.results[2]).toMatchObject({ fields: [{ kind: 'table', columns: ['[REDACTED]', '数量'], rows: [['[REDACTED]', '42']] }] })
    expect(status.results[3]).toMatchObject({ fields: [{ kind: 'link', label: '[REDACTED]', url }, { kind: 'text', text: '[REDACTED]' }] })
    expect(status.results[4]).toMatchObject({ fields: [{ kind: 'image', artifactId: 'ST-01', version: 'v7', name: '[REDACTED] [REDACTED].png' }] })
    expect(status.results[5]).toMatchObject({ fields: [{ kind: 'refused', code: 'link-scheme-refused' }] })
    expect(status.results[6]).toMatchObject({ state: 'unsupported', declaredType: '[REDACTED] [REDACTED]' })
  })

  it('bounds expanded display text after redaction without admitting overlong input', () => {
    const status = harness([
      { ...base, title: 'A3 '.repeat(50), type: 'text', text: 'A3 '.repeat(2000) },
      { ...base, resultId: 'too-long', type: 'text', text: 'x'.repeat(8193) },
    ]).list()
    if (status.state !== 'read') throw new Error('expected read')
    const result = status.results[0]
    if (result?.state !== 'read' || result.fields[0]?.kind !== 'text') throw new Error('expected text')
    expect(result.title.length).toBeLessThanOrEqual(200)
    expect(result.fields[0].text.length).toBeLessThanOrEqual(8192)
    expect(result.fields[0].text).not.toContain('A3')
    expect(status.results[1]).toMatchObject({ fields: [{ kind: 'refused', code: 'tool-result-field-invalid' }] })
  })

  it('sanitizes and bounds deterministic errors and diagnostic snapshots', () => {
    const status = harness([
      { ...base, tool: 'gross_margin_breakeven_roas', type: 'text', text: JSON.stringify({ ok: false, message: 'MCP ST-01 /Users/alice/private A3 '.repeat(30) }) },
      { ...base, resultId: 'bad-table', type: 'table', columns: ['MCP'], rows: [{ value: 'ST-01 /Users/alice/private A3' }] },
    ]).list()
    if (status.state !== 'read') throw new Error('expected read')
    for (const result of status.results) {
      if (result.state !== 'read' || result.fields[0]?.kind !== 'fallback') throw new Error('expected fallback')
      const detail = result.fields[0].techDetail
      expect(detail.length).toBeLessThanOrEqual(600)
      expect(detail).not.toMatch(/MCP|ST-01|\/Users\/alice|\bA3\b/)
      expect(result.fields[0].code).toBe('tool-result-shape-fallback')
    }
  })

  it('projects only display text in structured cards and preserves action payloads and exact review inputs', () => {
    const metric = { state: 'ok', value: 12, periodLabel: 'MCP ST-01' }
    const diagnostics = {
      coreMetrics: { sessions: metric, conversionRatePct: metric, adSpend: metric, roas: metric },
      derivedInsights: [{ hypothesisId: 'ST-01', statement: 'A3 MCP' }],
      actions: [{ actionId: 'ST-01', label: 'MCP', intent: 'adjust_free_shipping', availability: 'ready', payload: { threshold: 39, note: 'ST-01' }, unavailableHint: 'MCP A3' }],
    }
    const items = [{ insightId: 'ST-01', evidenceLevel: 'conflict', claimText: 'MCP', conflictingClaims: ['A3', 'ST-01'], occurrenceRefs: [{ docId: 'ST-01', docTitle: 'MCP', lineRange: [1, 2], excerpt: 'A3' }] }]
    const report = { baselinePackageRevisionId: 'ST-01', coverageState: 'partial', riskSummary: 'has_risk', operationState: 'idle', proposals: [{ proposalId: 'ST-01', occurrenceRef: { filePath: '/Users/alice/listing.md', revisionId: 'ST-01', startLine: 1, endLine: 1, exactQuote: 'MCP' }, replacementText: 'A3', ruleCitation: 'ST-01' }] }
    const coverage = { queries: [{ queryId: 'ST-01', libraryLabel: 'MCP', state: 'hit', hitCount: 3, detail: 'A3' }], sources: [{ refId: 'ST-01', label: 'MCP', kind: 'external', url: 'https://example.com/ST-01' }], skills: [{ skillId: 'ST-01', label: 'A3', state: 'loaded' }] }
    const status = harness([
      { ...base, type: 'commerce-diagnostics', diagnostics },
      { ...base, resultId: 'market', type: 'market-insights', items },
      { ...base, resultId: 'review', type: 'content-review', report },
      { ...base, resultId: 'coverage', type: 'knowledge-coverage', coverage },
    ]).list()
    if (status.state !== 'read') throw new Error('expected read')
    expect(status.results[0]).toMatchObject({ businessCard: { kind: 'commerce-diagnostics', diagnostics: {
      coreMetrics: { sessions: { state: 'ok', value: 12, periodLabel: '[REDACTED] [REDACTED]' } },
      derivedInsights: [{ hypothesisId: 'ST-01', statement: '[REDACTED] [REDACTED]' }],
      actions: [{ actionId: 'ST-01', label: '[REDACTED]', payload: { threshold: 39, note: 'ST-01' }, unavailableHint: '[REDACTED] [REDACTED]' }],
    } } })
    expect(status.results[1]).toMatchObject({ businessCard: { kind: 'market-insights', items: [{ insightId: 'ST-01', claimText: '[REDACTED]', conflictingClaims: ['[REDACTED]', '[REDACTED]'], occurrenceRefs: [{ docId: 'ST-01', docTitle: '[REDACTED]', lineRange: [1, 2], excerpt: '[REDACTED]' }] }] } })
    expect(status.results[2]).toMatchObject({ businessCard: { kind: 'content-review', report } })
    expect(status.results[3]).toMatchObject({ businessCard: { kind: 'knowledge-coverage', coverage: {
      queries: [{ queryId: 'ST-01', libraryLabel: '[REDACTED]', detail: '[REDACTED]', hitCount: 3 }],
      sources: [{ refId: 'ST-01', label: '[REDACTED]', url: 'https://example.com/ST-01' }],
      skills: [{ skillId: 'ST-01', label: '[REDACTED]' }],
    } } })
    expect(diagnostics.actions[0]?.label).toBe('MCP')
    expect(items[0]?.claimText).toBe('MCP')
  })

  it('sanitizes deterministic calculator card title while preserving exact invocation inputs and outputs', () => {
    const inputs = {
      selling_price: '39.90',
      landed_cogs: '9.20',
      platform_referral_fee: '5.99',
      fulfillment_fee: '4.10',
      return_reserve: '1.20',
      min_target_margin_pct: '20.00',
    }
    const computed = executeDeterministicCalculator('gross_margin_breakeven_roas', inputs, { quantity_unit: 'piece' })
    if (!computed.ok) throw new Error('deterministic fixture failed')
    const invocation = {
      schema_version: '1.0' as const,
      invocation_id: 'inv-ST-01',
      calculator_kind: 'gross_margin_breakeven_roas' as const,
      formula_version: computed.formulaVersion,
      currency: 'EUR',
      unit_declarations: { quantity_unit: 'piece' as const },
      llm_freehand_arithmetic_allowed: false as const,
      input_snapshot_sha256: 'a'.repeat(64),
      inputs,
      verdict: computed.verdict,
      missing_fields: computed.missingFields,
      outputs: computed.outputs,
    }
    const card = {
      title: 'MCP A3 毛利核算',
      skuRef: 'SKU-MCP-01',
      engineVersion: 'MCP-engine-2.7.0',
      invocations: [invocation],
    }
    const status = harness([
      { ...base, resultId: 'det-explicit', title: 'MCP', type: 'deterministic-calculator', card },
      { ...base, resultId: 'det-text', tool: 'gross_margin_breakeven_roas', title: 'MCP', type: 'text', text: JSON.stringify(card) },
    ]).list()
    if (status.state !== 'read') throw new Error('expected read')
    for (const result of status.results) {
      expect(result).toMatchObject({
        title: '[REDACTED]',
        businessCard: {
          kind: 'deterministic-calculator',
          card: {
            title: '[REDACTED] [REDACTED] 毛利核算',
            skuRef: 'SKU-MCP-01',
            engineVersion: 'MCP-engine-2.7.0',
            invocations: [invocation],
          },
        },
      })
    }
  })
})
