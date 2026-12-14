import { describe, expect, it } from 'vitest'

import { createBusinessActions } from '../src/main/session/business-actions.js'
import type { DiagnosticAction } from '../src/domain/evo-contracts.js'

/**
 * T-W6-01: the controlled chat business-action flow.
 *
 * The store mints one pending wait for a ready, whitelisted intent; the decision never fabricates
 * execution. No executor = unknown receipt (verify only), an executor's own receipt is the only
 * path to `effective`, and a repeat decision returns the recorded receipt without executing twice.
 */

const action = (overrides: Partial<DiagnosticAction> = {}): DiagnosticAction => ({
  actionId: 'act-1',
  label: '调整包邮门槛',
  intent: 'adjust_free_shipping',
  availability: 'ready',
  payload: { threshold: 39 },
  ...overrides,
})

let seq = 0
const store = (invoke?: (action: DiagnosticAction) => Promise<{ ok: true, receiptId: string } | { ok: false, code: string }>) =>
  createBusinessActions({
    now: () => '2026-12-12T12:00:00.000Z',
    nextId: () => `id-${String(++seq)}`,
    ...(invoke === undefined ? {} : { invoke }),
  })

describe('the business-action approval store (T-W6-01)', () => {
  it('mints one amber pending card for a ready whitelisted action', () => {
    const business = store()
    const prepared = business.prepare({ matterRef: 'matter:1', action: action() })
    expect(prepared.state).toBe('prepared')
    if (prepared.state !== 'prepared') return
    expect(prepared.card.requestId).toMatch(/^ba:/u)
    expect(prepared.card.withdrawable).toBe(false)
    expect(prepared.card.businessAction).toEqual({
      actionId: 'act-1',
      intent: 'adjust_free_shipping',
      label: '调整包邮门槛',
    })
    expect(business.list('matter:1').pending).toHaveLength(1)
  })

  it('fails closed for a non-whitelisted intent, an unavailable action and a nested payload', () => {
    const business = store()
    expect(business.prepare({ matterRef: 'matter:1', action: action({ intent: 'delete_everything' }) }))
      .toEqual({ state: 'refused', code: 'business-action-intent-not-whitelisted' })
    expect(business.prepare({ matterRef: 'matter:1', action: action({ availability: 'missing_connector' }) }))
      .toEqual({ state: 'refused', code: 'business-action-unavailable' })
    expect(business.prepare({
      matterRef: 'matter:1',
      action: action({ payload: { nested: { deep: true } } as unknown as DiagnosticAction['payload'] }),
    })).toEqual({ state: 'refused', code: 'business-action-invalid-payload' })
    expect(business.list('matter:1').pending).toEqual([])
  })

  it('refuses a second live wait for the same action id', () => {
    const business = store()
    expect(business.prepare({ matterRef: 'matter:1', action: action() }).state).toBe('prepared')
    expect(business.prepare({ matterRef: 'matter:1', action: action() }))
      .toEqual({ state: 'refused', code: 'business-action-already-pending' })
  })

  it('records a rejection as effective without any executor call', async () => {
    const calls: DiagnosticAction[] = []
    const business = store(async (selected) => { calls.push(selected); return { ok: true, receiptId: 'r' } })
    const prepared = business.prepare({ matterRef: 'matter:1', action: action() })
    if (prepared.state !== 'prepared') throw new Error('expected prepared')
    const outcome = await business.answer({ matterRef: 'matter:1', requestId: prepared.card.requestId, outcome: 'rejected' })
    expect(outcome).toMatchObject({ state: 'recorded', receipt: { state: 'effective', outcome: 'rejected', verifyOnly: false } })
    expect(calls).toEqual([])
    expect(business.list('matter:1').pending).toEqual([])
  })

  it('never reads as executed when no executor is wired', async () => {
    const business = store()
    const prepared = business.prepare({ matterRef: 'matter:1', action: action() })
    if (prepared.state !== 'prepared') throw new Error('expected prepared')
    const outcome = await business.answer({ matterRef: 'matter:1', requestId: prepared.card.requestId, outcome: 'allowed-once' })
    expect(outcome).toMatchObject({
      state: 'recorded',
      receipt: { state: 'unknown', outcome: null, verifyOnly: true, code: 'business-action-executor-unavailable' },
    })
    // A repeat returns the same receipt and executes nothing.
    expect(await business.answer({ matterRef: 'matter:1', requestId: prepared.card.requestId, outcome: 'allowed-once' }))
      .toEqual(outcome)
  })

  it('turns effective only on the executor own receipt, and treats a throw as unknown', async () => {
    const ok = store(async () => ({ ok: true, receiptId: 'exec-1' }))
    const preparedOk = ok.prepare({ matterRef: 'matter:1', action: action() })
    if (preparedOk.state !== 'prepared') throw new Error('expected prepared')
    expect(await ok.answer({ matterRef: 'matter:1', requestId: preparedOk.card.requestId, outcome: 'allowed-once' }))
      .toMatchObject({ state: 'recorded', receipt: { state: 'effective', outcome: 'allowed-once', verifyOnly: false } })

    const thrown = store(async () => { throw new Error('down') })
    const preparedThrown = thrown.prepare({ matterRef: 'matter:1', action: action() })
    if (preparedThrown.state !== 'prepared') throw new Error('expected prepared')
    expect(await thrown.answer({ matterRef: 'matter:1', requestId: preparedThrown.card.requestId, outcome: 'allowed-once' }))
      .toMatchObject({ state: 'recorded', receipt: { state: 'unknown', code: 'business-action-executor-outcome-unknown' } })
  })

  it('refuses an unknown request id and keeps matters isolated', async () => {
    const business = store()
    const prepared = business.prepare({ matterRef: 'matter:1', action: action() })
    if (prepared.state !== 'prepared') throw new Error('expected prepared')
    expect(await business.answer({ matterRef: 'matter:2', requestId: prepared.card.requestId, outcome: 'rejected' }))
      .toEqual({ state: 'refused', code: 'business-action-not-pending' })
    expect(business.list('matter:2').pending).toEqual([])
  })
})
