import { describe, expect, it } from 'vitest'

import { parseModelConfigRouteMetrics } from '../src/product/app/desktop/settings/route-metrics-parsers.js'

/** ADR-0504: the failure-code fields are optional on the wire so a pre-0504 payload still parses;
 *  absent means empty, present-but-malformed still refuses the whole slot. */

const bucket = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  route: 'deepseek/deepseek-chat', turns: 3, turnsWithoutTokens: 0, failedTurns: 1,
  inputTokens: 30, outputTokens: 9, cacheReadTokens: 12, cacheWriteTokens: 3,
  firstAt: 'T1', lastAt: 'T2', ...over,
})

describe('route metrics payload parsing (A17 / ADR-0504)', () => {
  it('defaults the failure-code fields when an older payload omits them', () => {
    const parsed = parseModelConfigRouteMetrics({ routeMetrics: { routes: [bucket()], unattributedTurns: 0 } })
    expect(parsed?.routes[0]).toMatchObject({ failuresByCode: [], failureCodesOmitted: 0 })
  })

  it('reads the codes, the omitted count and their order as sent', () => {
    const parsed = parseModelConfigRouteMetrics({ routeMetrics: { routes: [bucket({
      failuresByCode: [{ code: 'rate_limit', turns: 2 }, { code: 'overloaded', turns: 1 }], failureCodesOmitted: 2,
    })], unattributedTurns: 0 } })
    expect(parsed?.routes[0]?.failuresByCode).toEqual([{ code: 'rate_limit', turns: 2 }, { code: 'overloaded', turns: 1 }])
    expect(parsed?.routes[0]?.failureCodesOmitted).toBe(2)
  })

  it('refuses a present-but-malformed code list instead of reading it as empty', () => {
    expect(parseModelConfigRouteMetrics({ routeMetrics: { routes: [bucket({ failuresByCode: 'nope' })], unattributedTurns: 0 } })).toBeUndefined()
    expect(parseModelConfigRouteMetrics({ routeMetrics: { routes: [bucket({ failuresByCode: [{ code: '', turns: 1 }] })], unattributedTurns: 0 } })).toBeUndefined()
    expect(parseModelConfigRouteMetrics({ routeMetrics: { routes: [bucket({ failureCodesOmitted: -1 })], unattributedTurns: 0 } })).toBeUndefined()
    expect(parseModelConfigRouteMetrics({ routeMetrics: { routes: [bucket({ failuresByCode: [{ code: 'rate_limit', turns: -1 }] })], unattributedTurns: 0 } })).toBeUndefined()
  })
})
