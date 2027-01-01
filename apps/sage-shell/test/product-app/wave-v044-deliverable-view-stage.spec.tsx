/** @vitest-environment jsdom */
import { existsSync, readFileSync } from 'node:fs'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  DELIVERABLE_VIEW_TOO_LARGE_SENTINEL,
  MAX_DELIVERABLE_VIEW_TEXT,
  MAX_TOOL_RESULT_TEXT,
  declaredToolResultType,
  foldSessionRecords,
} from '../../src/main/session/session-channel-fold.js'
import { normalizeDeliverableView } from '../../src/main/session/deliverable-view-normalizer.js'
import { createToolResults } from '../../src/main/session/tool-results.js'
import {
  isBlockedExecutablePath,
  openWithSystemApp,
  revealInFinder,
  runD97NativeFileAction,
} from '../../src/main/files/native-file-actions.js'
import { createWaveD97MainHooks } from '../../src/main/shell/wave-d97-main-hooks.js'
import { parseToolResults } from '../../src/product/app/desktop/session/session-tool-results.js'
import { businessCardNodesOf } from '../../src/product/app/desktop/session/session-business-cards.js'
import { resolveStageAutoOpenCandidate } from '../../src/product/app/desktop/session/session-view-helpers.js'
import { renderNode } from '../../src/product/app/desktop/session/session-card-registry.js'
import { renderStageAdapterContent } from '../../src/product/app/desktop/session/stage/artifact-stage-adapters.js'
import { discoverStageArtifactTabs } from '../../src/product/app/desktop/session/stage/right-pane-coordinator.js'
import { DeliverableStageView, DeliverableSummaryCard } from '../../src/product/app/desktop/session/deliverable/deliverable-cards.js'

function makeDirectView(extra: Record<string, unknown> = {}) {
  return {
    schema: 'sage.deliverable_view.v1',
    title: '月度结算对账交付视图',
    summary: '交易日与账面实入账已完成核对。',
    verdict: 'BALANCED',
    action_ceiling: 'WR-L1',
    external_write_authorized: false,
    auto_create_matter_allowed: false,
    blocks: [
      { blockId: 'b1', type: 'verdict_banner', title: '核验结论', verdict: 'BALANCED', headline: '整体闭合', tone: 'success', badges: ['只读', '十进制', '已核对', '超额标签'] },
      {
        blockId: 'b2', type: 'kpi_strip', title: '核心指标', items: [
          { kpiId: 'k1', label: '应入账', value: '1280.50', unit: 'USD' },
          { kpiId: 'k2', label: '消耗额度', value: '12', unit: 'Credits' },
          { kpiId: 'k3', label: '缺失指标', state: 'missing', value: null, unit: 'CREDITS' },
          { kpiId: 'k4', label: '空字符串指标', value: '' },
        ],
      },
      {
        blockId: 'b3', type: 'data_table', title: '批次明细',
        columns: [{ key: 'batch', label: '批次' }, { key: 'amt', label: '金额', numeric: true }],
        rows: [{ batch: 'B-01', amt: 100 }, { batch: 'B-02', amt: null }],
      },
      { blockId: 'c1', type: 'chart_spec', title: '柱状对比', chartType: 'bar', unit: 'USD', points: [{ label: '美国', value: 120 }, { label: '英国', value: 80 }] },
      { blockId: 'c2', type: 'chart_spec', title: '损益瀑布', chartType: 'waterfall', unit: 'USD', points: [{ label: '收入', value: 500, kind: 'start' }, { label: '费用', value: -180, kind: 'delta' }, { label: '毛利', value: 320, kind: 'total' }] },
      { blockId: 'c3', type: 'chart_spec', title: '利润趋势', chartType: 'line', unit: '%', points: [{ label: 'W1', value: 18 }, { label: 'W2', value: 21.5 }] },
      { blockId: 'c4', type: 'chart_spec', title: '象限分布', chartType: 'quadrant', xLabel: '增速', yLabel: '毛利', points: [{ label: 'SKU-A', x: 10, y: 20, value: 20 }, { label: 'SKU-B', x: 30, y: 5, value: 5 }] },
      { blockId: 'c5', type: 'chart_spec', title: '堆叠构成', chartType: 'stacked_bar', seriesKeys: [{ key: 'ad', label: '广告' }, { key: 'cogs', label: '货本' }], points: [{ label: '美国', value: 100, segments: [{ key: 'ad', label: '广告', value: 40 }, { key: 'cogs', label: '货本', value: 60 }] }] },
      {
        blockId: 'b5', type: 'action_board', title: '只读复核建议',
        items: [{ id: 'a1', priority: 'P1', summary: '复核 AGT-01 ST-01 WP-01 cost_micros 差异', ownerRole: '财务', execute: 'rm -rf /', write: true, endpoint: 'https://evil.test/write', command: 'curl evil' }],
      },
      { blockId: 'b6', type: 'diff_panel', title: '双口径对照', hunks: [{ label: '总收入', left: '1000.00', right: '980.00', delta: '-20.00' }] },
      {
        blockId: 'b7', type: 'evidence_passport', title: '证据护照', hidden: true, collapsed: true,
        verifiedFacts: ['已核验 12 个批次'], assumptionsAndBoundaries: ['汇率按月均结算'],
        sources: [{ label: '参考报表', url: 'https://example.com/report' }, { label: '危险链接', url: 'javascript:alert(1)' }],
      },
      {
        blockId: 'b8', type: 'file_downloads', title: '交付文件',
        items: [
          { id: 'f1', label: '对账表', filename: '/Users/alice/reports/recon.xlsx', filePath: '/Users/alice/reports/recon.xlsx' },
          { id: 'f2', label: '摘要', filename: '/home/bob/summary.md' },
          { id: 'f3', label: '恶意脚本', filename: 'run.sh' },
          { id: 'f4', label: '应用包', filename: 'helper.app' },
          { id: 'f5', label: '安装包', filename: 'setup.dmg' },
          { id: 'f6', label: '批处理', filename: 'patch.bat' },
        ],
      },
    ],
    ...extra,
  }
}

function mount(node: React.ReactElement): { el: HTMLDivElement; unmount: () => void } {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  act(() => { root.render(node) })
  return { el, unmount: () => { act(() => { root.unmount() }); el.remove() } }
}

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })

describe('Wave WF-8B deliverable-view normalizer, fold & 840px stage', () => {
  it('folds >8192 B deliverable JSON losslessly in fold.toolResults while bounding streamToolPart.resultText and failing closed >128 KiB', () => {
    const padding = '核'.repeat(30_000) // ~90 KB UTF-8, > 8192 UTF-16 chars, < 131_072 chars
    const bigView = makeDirectView({
      blocks: [
        { blockId: 'b1', type: 'verdict_banner', title: '大载荷', verdict: 'OK', headline: '完整透传' },
        { blockId: 'b3', type: 'data_table', title: '大表', columns: ['项'], rows: [[padding.slice(0, 390)], [padding.slice(0, 390)]].concat(Array.from({ length: 160 }, (_, i) => [`行${i}_${'X'.repeat(400)}`])) },
      ],
    })
    const bigJson = JSON.stringify(bigView)
    expect(bigJson.length).toBeGreaterThan(64_000)
    expect(bigJson.length).toBeLessThanOrEqual(MAX_DELIVERABLE_VIEW_TEXT)
    expect(declaredToolResultType({}, {}, bigJson)).toBe('deliverable-view')

    const records = [
      { type: 'event', event: { type: 'turn/start', seq: 1, data: { turn: 1 } } },
      { type: 'event', event: { type: 'tool/call', seq: 2, data: { callId: 'c1', name: 'wf_reconcile', arguments: {} } } },
      { type: 'event', event: { type: 'tool/result', seq: 3, data: { message: { toolCallId: 'c1', content: [{ type: 'text', text: bigJson }] }, meta: {} } } },
    ]
    const fold = foldSessionRecords(records)
    expect(fold.toolResults).toHaveLength(1)
    expect(fold.toolResults[0]!.type).toBe('deliverable-view')
    expect(fold.toolResults[0]!.text).toBe(bigJson)
    const part = fold.turns[0]!.parts.find((p) => p.kind === 'tool')
    expect(part?.kind === 'tool' ? part.resultText?.length : 0).toBeLessThanOrEqual(MAX_TOOL_RESULT_TEXT)

    const store = createToolResults({
      artifactRecord: () => undefined,
      declarations: () => [{ resultId: 'c1', tool: 'wf_reconcile', title: '对账', at: '1', turn: 1, type: 'deliverable-view', text: bigJson }],
    })
    const listed = store.list()
    expect(listed.state).toBe('read')
    if (listed.state === 'read') {
      const first = listed.results[0]!
      expect(first.state === 'read' && first.businessCard?.kind === 'deliverable-view').toBe(true)
    }

    const hugeJson = JSON.stringify({ schema: 'sage.deliverable_view.v1', title: '超限', pad: 'A'.repeat(MAX_DELIVERABLE_VIEW_TEXT + 200), blocks: [] })
    const hugeFold = foldSessionRecords([
      { type: 'event', event: { type: 'turn/start', seq: 1, data: { turn: 1 } } },
      { type: 'event', event: { type: 'tool/call', seq: 2, data: { callId: 'c2', name: 'wf_huge', arguments: {} } } },
      { type: 'event', event: { type: 'tool/result', seq: 3, data: { message: { toolCallId: 'c2', content: [{ type: 'text', text: hugeJson }] }, meta: {} } } },
    ])
    expect(hugeFold.toolResults[0]!.text).toBe(DELIVERABLE_VIEW_TOO_LARGE_SENTINEL)
    const hugeStore = createToolResults({
      artifactRecord: () => undefined,
      declarations: () => [{ resultId: 'c2', tool: 'wf_huge', title: '超限', at: '2', turn: 1, type: 'deliverable-view', text: hugeFold.toolResults[0]!.text }],
    })
    const hugeListed = hugeStore.list()
    expect(hugeListed.state === 'read' && hugeListed.results[0]!.state === 'read' && hugeListed.results[0]!.fields[0]?.kind === 'fallback').toBe(true)
    if (hugeListed.state === 'read' && hugeListed.results[0]!.state === 'read' && hugeListed.results[0]!.fields[0]?.kind === 'fallback') {
      expect(hugeListed.results[0]!.fields[0]!.techDetail).toContain('交付视图结构未通过契约校验')
    }
  })

  it('normalizes direct materialized shape and cloud Sage-2.0 pointer shape (including indeterminate suppression)', () => {
    const direct = normalizeDeliverableView(makeDirectView({ _internal_secret: 'drop-me' }))!
    expect(direct).not.toBeNull()
    const rawStr = JSON.stringify(direct)
    expect(rawStr).not.toContain('AGT-01')
    expect(rawStr).not.toContain('ST-01')
    expect(rawStr).not.toContain('WP-01')
    expect(rawStr).not.toContain('cost_micros')
    expect(rawStr).not.toContain('/Users/')
    expect(rawStr).not.toContain('/home/')
    expect(rawStr).not.toContain('Credits')
    expect(rawStr).not.toContain('CREDITS')
    expect(rawStr).not.toContain('javascript:')
    expect(rawStr).not.toContain('_internal_secret')
    expect(rawStr).not.toContain('rm -rf')
    expect(rawStr).not.toContain('evil.test')

    const filesBlock = direct.blocks.find((b) => b.blockType === 'file_downloads')
    expect(filesBlock?.blockType === 'file_downloads' ? filesBlock.items.map((i) => i.filename) : []).toEqual(['recon.xlsx', 'summary.md'])
    const passBlock = direct.blocks.find((b) => b.blockType === 'evidence_passport')
    expect(passBlock?.blockType === 'evidence_passport' && passBlock.dismissible).toBe(false)
    expect(passBlock?.blockType === 'evidence_passport' ? passBlock.sources : []).toEqual([{ label: '参考报表', url: 'https://example.com/report' }, { label: '危险链接' }])

    const tplPath = '/private/tmp/sage-wf-factory/handoff/monthly-settlement-reconciliation/view_template.json'
    const vt = existsSync(tplPath)
      ? JSON.parse(readFileSync(tplPath, 'utf8')) as Record<string, unknown>
      : {
          schema_version: 'sage.deliverable_view.v1', title_zh: '指针态测试', action_ceiling: 'WR-L1',
          external_write_authorized: false, auto_create_matter_allowed: false,
          indeterminate_fallback: { when_verdict_pointer: '/verdict', missing_fields_pointer: '/missing_fields', suppress_derived_numeric_blocks: true },
          blocks: [
            { block_id: 'vb', block_type: 'verdict_banner', title_zh: '裁决', verdict_pointer: '/verdict', headline_pointer: '/headline_zh' },
            { block_id: 'ks', block_type: 'kpi_strip', title_zh: '指标', items: [{ kpi_id: 'k1', label_zh: '净利', value_pointer: '/deterministic_outputs/kpis/operating_profit_total', currency_pointer: '/deterministic_outputs/kpis/base_currency' }] },
            { block_id: 'ep', block_type: 'evidence_passport', title_zh: '护照', dismissible: false, sample_size_pointer: '/evidence_passport/sample_size_summary', period_window_pointer: '/evidence_passport/period_window', methodology_pointer: '/evidence_passport/methodology_zh', data_completeness_pointer: '/evidence_passport/data_completeness_zh', abstention_boundaries_pointer: '/evidence_passport/abstention_boundaries_zh', content_digest_pointer: '/evidence_passport/input_snapshot_sha256' },
          ],
        }
    const indView = normalizeDeliverableView({
      ...vt,
      data: {
        verdict: 'INDETERMINATE_MISSING_INPUT', headline_zh: '缺必填字段', missing_fields: ['settlement_csv'],
        deterministic_outputs: null,
        evidence_passport: {
          sample_size_summary: '0 条有效明细', period_window: '2026-12', methodology_zh: '只读核验',
          data_completeness_zh: '缺失 settlement_csv', abstention_boundaries_zh: '不输出估算值', input_snapshot_sha256: 'abc123',
        },
      },
    })
    expect(indView).not.toBeNull()
    expect(indView!.indeterminate).toBe(true)
    expect(indView!.blocks.some((b) => b.blockType === 'kpi_strip')).toBe(false)
    expect(indView!.blocks.some((b) => b.blockType === 'data_table')).toBe(false)
    expect(indView!.blocks.some((b) => b.blockType === 'evidence_passport')).toBe(true)

    const missingPassport = normalizeDeliverableView({
      schema: 'sage.deliverable_view.v1', title: '无护照输入', blocks: [{ blockId: 'v', type: 'verdict_banner', title: '结论', verdict: 'OK', headline: '好' }],
    })
    expect(missingPassport!.blocks.at(-1)?.blockType).toBe('evidence_passport')
  })

  it('enforces GUARD-1..5 fail-closed rejections and native executable extension blocks', async () => {
    expect(normalizeDeliverableView({ schema: 'sage.deliverable_view.v1', title: 'bad', blocks: [{ type: 'unknown_blk' }] })).toBeNull()
    expect(normalizeDeliverableView(makeDirectView({ external_write_authorized: true }))).toBeNull()
    expect(normalizeDeliverableView(makeDirectView({ blocks: [{ type: 'chart_spec', chartType: 'bar', allow_gradients: true, points: [{ label: 'a', value: 1 }] }] }))).toBeNull()
    expect(normalizeDeliverableView(makeDirectView({ blocks: [{ type: 'chart_spec', chartType: 'bar', points: [{ label: 'a', value: Number.NaN }] }] }))).toBeNull()
    expect(normalizeDeliverableView(makeDirectView({ blocks: [{ type: 'data_table', columns: Array.from({ length: 21 }, (_, i) => `c${i}`), rows: [] }] }))).toBeNull()
    expect(normalizeDeliverableView(makeDirectView({ blocks: [{ type: 'diff_panel', hunks: [{ label: 'x', left: 'a'.repeat(4001), right: 'b' }] }] }))).toBeNull()
    expect(normalizeDeliverableView(makeDirectView({ blocks: [{ type: 'action_board', external_write_buttons_allowed: true, items: [] }] }))).toBeNull()
    expect(normalizeDeliverableView(makeDirectView({ blocks: [{ type: 'verdict_banner', headline: '<script>alert(1)</script>' }] }))).toBeNull()
    expect(normalizeDeliverableView(makeDirectView({ blocks: [{ type: 'verdict_banner', headline: 'background: linear-gradient(red,blue)' }] }))).toBeNull()

    for (const bad of ['/tmp/a.app', '/tmp/a.sh', '/tmp/a.command', '/tmp/a.dmg', '/tmp/a.pkg', '/tmp/a.scpt', '/tmp/a.exe', '/tmp/a.bat', '/tmp/a.cmd', '/tmp/a.msi']) {
      expect(isBlockedExecutablePath(bad)).toBe(true)
      expect(revealInFinder(bad, { allowedRoots: ['/tmp'] }).code).toBe('blocked-executable-extension')
      expect((await openWithSystemApp(bad, { allowedRoots: ['/tmp'] })).code).toBe('blocked-executable-extension')
      expect((await runD97NativeFileAction({ op: 'reveal', path: bad }, null, { allowedRoots: ['/tmp'] })).code).toBe('blocked-executable-extension')
    }
    const hooks = createWaveD97MainHooks({ paths: { root: '/tmp/sage-test' } as never })
    const resp = await hooks.dispatch(
      new Request('http://local/.sage/diagnostics/open-crash-dumps?d97=native-file-action', { method: 'POST', body: JSON.stringify({ op: 'open', path: '/tmp/evil.sh' }) }),
      new URL('http://local/.sage/diagnostics/open-crash-dumps?d97=native-file-action'),
      { correlation: 't1' },
    )
    expect(resp?.status).toBe(400)
    expect(((await resp!.json()) as { code: string }).code).toBe('blocked-executable-extension')
    hooks.dispose()
  })

  it('renders all 8 blocks, zero SVG gradients, missing -> —, unhideable passport, and stage wiring', () => {
    const view = normalizeDeliverableView(makeDirectView())!
    const onSuggest = vi.fn()
    const rendered = mount(createElement(DeliverableStageView, { view, onSuggest }))
    cleanup = rendered.unmount
    const html = rendered.el.innerHTML
    for (const bt of ['verdict_banner', 'kpi_strip', 'data_table', 'chart_spec', 'action_board', 'diff_panel', 'evidence_passport', 'file_downloads']) {
      expect(rendered.el.querySelector(`[data-block-type="${bt}"]`)).not.toBeNull()
    }
    expect(html).not.toMatch(/linearGradient|radialGradient|linear-gradient|radial-gradient/i)
    expect(html).not.toContain('/Users/')
    expect(rendered.el.querySelector('[data-kpi-state="missing"] .dv-kpi-val')?.textContent).toBe('—')
    const passport = rendered.el.querySelector('[data-block-type="evidence_passport"]')!
    expect(passport.getAttribute('data-inv01-unhideable')).toBe('true')
    expect(passport.querySelector('details')).toBeNull()
    const chartSvg = rendered.el.querySelector('[data-chart-type="waterfall"] svg')
    expect(chartSvg).not.toBeNull()
    const toggleBtn = Array.from(rendered.el.querySelectorAll('[data-chart-type="bar"] [role="tab"]')).find((el) => el.textContent === '数据表') as HTMLButtonElement | undefined
    expect(toggleBtn).toBeDefined()
    act(() => { toggleBtn!.click() })
    expect(rendered.el.querySelector('[data-chart-type="bar"] table.mm-table')).not.toBeNull()
    const suggestBtn = Array.from(rendered.el.querySelectorAll('button')).find((b) => b.textContent === '代入对话')
    act(() => { suggestBtn?.click() })
    expect(onSuggest).toHaveBeenCalledTimes(1)

    const summaryMount = mount(createElement(DeliverableSummaryCard, { view }))
    expect(summaryMount.el.querySelectorAll('.dv-sum-kpis .dv-kpi').length).toBeLessThanOrEqual(3)
    summaryMount.unmount()

    const parsed = parseToolResults({ state: 'read', results: [{ resultId: 'r1', tool: 'wf', title: '对账', at: '1', turn: 1, state: 'read', fields: [], businessCard: { kind: 'deliverable-view', view } }] })
    expect(parsed?.state === 'read' && parsed.results[0]!.state === 'read' && parsed.results[0]!.businessCard?.kind === 'deliverable-view').toBe(true)
    const nodes = parsed?.state === 'read' ? businessCardNodesOf(parsed.results[0]!, 1) : []
    expect(nodes[0]?.kind).toBe('deliverable-view')
    expect(renderNode(nodes[0]!)).not.toBeNull()
    const auto = resolveStageAutoOpenCandidate({ toolResults: parsed, nodes })
    expect(auto?.request.kind).toBe('workbench-deliverable')
    const tabs = discoverStageArtifactTabs([], { activeRequest: null, subRuns: null, companionBrowserEnabled: false, toolResults: parsed })
    expect(tabs.some((t) => t.request.kind === 'workbench-deliverable')).toBe(true)
    expect(renderStageAdapterContent('workbench-deliverable', auto!.request, { toolResults: parsed })).not.toBeNull()
  })
})
