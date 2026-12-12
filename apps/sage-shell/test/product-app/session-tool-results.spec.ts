/** UI-T14 (T-W3-01): the renderer-side tool-results parse is tolerant by contract.
 *
 *  A malformed field or row may never blank the whole projection: it degrades to a fallback
 *  field whose diagnostic text is a static shape note (no raw payload, no secret path). An
 *  absent slot stays absent; a present-but-unreadable envelope becomes `unavailable` with its
 *  own reason — never "no results".
 */
import { describe, expect, it } from 'vitest'

import { parseToolResults } from '../../src/product/app/desktop/session/session-tool-results.js'

describe('session tool-results tolerant parse (T-W3-01)', () => {
  it('keeps every row when one row or field is malformed', () => {
    const status = parseToolResults({
      state: 'read',
      results: [
        { resultId: 'r1', tool: 'erp', title: '仓库回传', at: 't', turn: 1, state: 'read', fields: [{ kind: 'table', columns: ['SKU'], rows: [['X1'], ['X2', 'extra']] }] },
        { resultId: 'r2', tool: 'erp', title: '第二行', at: 't', turn: 1, state: 'read', fields: [{ kind: 'mystery' }] },
        { tool: 'x' },
      ],
    })
    if (status === null || status.state !== 'read') throw new Error('expected read')
    expect(status.results).toHaveLength(3)
    const [first, second, third] = status.results as Array<{ fields: Array<Record<string, unknown>>, title: string, resultId: string }>
    expect(first.fields[0]).toMatchObject({ kind: 'fallback', code: 'tool-result-shape-fallback' })
    expect(second.fields[0]).toMatchObject({ kind: 'fallback' })
    expect(third.title).toBe('工具结果结构异常')
    expect(third.resultId).toBe('fallback:2')
    expect(third.fields[0]).toMatchObject({ kind: 'fallback' })
  })

  it('normalizes short rows and scalar cells without dropping the table', () => {
    const status = parseToolResults({
      state: 'read',
      results: [{
        resultId: 'r1', tool: 'erp', title: '库存', at: 't', turn: null, state: 'read',
        fields: [{ kind: 'table', columns: ['SKU', '库存'], rows: [['X1'], ['X2', 12]] }],
      }],
    })
    if (status === null || status.state !== 'read') throw new Error('expected read')
    expect((status.results[0] as { fields: Array<Record<string, unknown>> }).fields[0]).toEqual({
      kind: 'table', columns: ['SKU', '库存'], rows: [['X1', ''], ['X2', '12']],
    })
  })

  it('never carries raw wire payload or a machine path into the fallback diagnostic', () => {
    const status = parseToolResults({
      state: 'read',
      results: [{
        resultId: 'r1', tool: 'erp', title: '库存', at: 't', turn: null, state: 'read',
        fields: [{ kind: 'table', columns: ['A'], rows: [['1', { token: 'sk-live-raw' }]], path: '/Users/pray/secret' }],
      }],
    })
    const serialized = JSON.stringify(status)
    expect(serialized).not.toContain('sk-live-raw')
    expect(serialized).not.toContain('/Users/pray')
  })

  it('absent slot stays null; a malformed envelope is unavailable, never "no results"', () => {
    expect(parseToolResults(undefined)).toBeNull()
    expect(parseToolResults(null)).toBeNull()
    expect(parseToolResults('broken')).toEqual({ state: 'unavailable', reason: 'tool-results-shape-unreadable' })
    expect(parseToolResults({ state: 'read', results: 'nope' })).toEqual({ state: 'unavailable', reason: 'tool-results-shape-unreadable' })
  })
})
