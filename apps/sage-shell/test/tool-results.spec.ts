import { describe, expect, it } from 'vitest'

import type { ArtifactRecord } from '../src/main/matter/artifacts.js'
import { createToolResults } from '../src/main/session/tool-results.js'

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
