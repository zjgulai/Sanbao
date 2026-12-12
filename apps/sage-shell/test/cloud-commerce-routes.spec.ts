import { describe, expect, it, vi } from 'vitest'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { shouldGateIdentity } from '../src/appservice/identity-route-gate.js'

const read = vi.fn(async () => Response.json({ state: 'ok' }))
const act = vi.fn(async () => Response.json({ state: 'opened' }))
function call(query = '', method = 'GET', body?: unknown, configured = true) {
  const providers = createUnavailableFirstService(null, configured ? { cloudCommerceRead: read, cloudCommerceAction: act } : {})
  return handleSageServiceRequest(new Request(`dsh-app://app/.sage/cloud-commerce${query}`, {
    method, headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), { callerBinding: { correlation: 'cloud:test' }, providers })
}
describe('cloud commerce sealed route', () => {
  it('requires the identity gate', () => { expect(shouldGateIdentity('/.sage/cloud-commerce')).toBe(true) })
  it.each(['account', 'billing', 'subscriptions', 'orders', 'usage', 'store-runs'])('dispatches %s without a caller-selected URL', async resource => {
    read.mockClear()
    expect((await call(`?resource=${resource}`)).status).toBe(200)
    expect(read).toHaveBeenCalledWith({ resource, ...(['orders', 'usage'].includes(resource) ? { offset: 0 } : {}) })
  })
  it('accepts bounded pagination, canonical UUID and store run ids', async () => {
    await call('?resource=orders&offset=999999999')
    expect(read).toHaveBeenLastCalledWith({ resource: 'orders', offset: 999999999 })
    await call('?resource=order-detail&orderId=12345678-1234-1234-1234-123456789abc')
    expect(read).toHaveBeenLastCalledWith({ resource: 'order-detail', orderId: '12345678-1234-1234-1234-123456789abc' })
    await call('?resource=store-run&runId=R123456789')
    expect(read).toHaveBeenLastCalledWith({ resource: 'store-run', runId: 'R123456789' })
    await call('?resource=store-drafts&runId=R123456789')
    expect(read).toHaveBeenLastCalledWith({ resource: 'store-drafts', runId: 'R123456789' })
  })
  it.each(['', '?resource=nope', '?resource=account&url=https://evil.test', '?resource=orders&offset=-1', '?resource=orders&offset=1000000000', '?resource=usage&offset=1.5', '?resource=usage&offset=1e2', '?resource=usage&offset=', '?resource=account&offset=0', '?resource=account&resource=account', '?resource=orders&offset=1&offset=2', '?resource=order-detail', '?resource=order-detail&orderId=../../x', '?resource=order-detail&orderId=12345678-1234-1234-1234-123456789ABC', '?resource=store-run', '?resource=store-run&runId=../../x', '?resource=store-run&runId=r123456789', '?resource=store-drafts&runId=R1', '?resource=store-runs&offset=0'])('rejects malformed query %s before provider', async query => {
    read.mockClear()
    expect((await call(query)).status).toBe(400)
    expect(read).not.toHaveBeenCalled()
  })
  it('accepts the named website action and the store actions without query or URL', async () => {
    act.mockClear()
    const bodies = [
      { action: 'open-website' },
      { action: 'store-estimate', productRef: 'B08C1W5N87', days: 90 },
      { action: 'store-quote', productRef: 'B08C1W5N87', days: 30 },
      { action: 'store-start', quoteId: 'AB12CD' },
      { action: 'store-appeal', runId: 'R123456789', reason: '样本与报告不一致' },
      { action: 'store-draft-export', draftId: '12345678-1234-1234-1234-123456789abc', format: 'copy' },
    ]
    for (const body of bodies) expect((await call('', 'POST', body)).status).toBe(200)
    expect(act).toHaveBeenCalledTimes(bodies.length)
    for (const body of [
      { action: 'open-website', url: 'https://evil.test' }, {}, [], { action: 'other' },
      { action: 'store-estimate', productRef: '', days: 90 },
      { action: 'store-estimate', productRef: 'B08C1W5N87', days: 60 },
      { action: 'store-start', quoteId: 'ab' },
      { action: 'store-appeal', runId: 'R123456789', reason: '' },
      { action: 'store-draft-export', draftId: '../../x', format: 'copy' },
      { action: 'store-draft-export', draftId: '12345678-1234-1234-1234-123456789abc', format: 'delete' },
    ]) {
      act.mockClear()
      expect((await call('', 'POST', body)).status).toBe(400)
      expect(act).not.toHaveBeenCalled()
    }
    expect((await call('?resource=account', 'POST', { action: 'open-website' })).status).toBe(400)
    expect((await call('', 'DELETE')).status).toBe(405)
  })
  it('fails closed when the main provider is absent', async () => {
    for (const [query, method, body] of [
      ['?resource=account', 'GET', undefined],
      ['', 'POST', { action: 'open-website' }],
      ['', 'POST', { action: 'store-estimate', productRef: 'B08C1W5N87', days: 90 }],
    ] as const) {
      expect(await (await call(query, method, body, false)).json()).toEqual({ state: 'refused', code: 'cloud-not-configured' })
    }
  })
})
