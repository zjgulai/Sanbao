import { describe, expect, it, vi } from 'vitest'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { shouldGateIdentity } from '../src/appservice/identity-route-gate.js'

const read = vi.fn(async () => Response.json({ state: 'ok' }))
const open = vi.fn(async () => Response.json({ state: 'opened' }))
function call(query = '', method = 'GET', body?: unknown, configured = true) {
  const providers = createUnavailableFirstService(null, configured ? { cloudCommerceRead: read, cloudCommerceOpenWebsite: open } : {})
  return handleSageServiceRequest(new Request(`dsh-app://app/.sage/cloud-commerce${query}`, {
    method, headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), { callerBinding: { correlation: 'cloud:test' }, providers })
}
describe('cloud commerce sealed route', () => {
  it('requires the identity gate', () => { expect(shouldGateIdentity('/.sage/cloud-commerce')).toBe(true) })
  it.each(['account', 'billing', 'subscriptions', 'orders', 'usage'])('dispatches %s without a caller-selected URL', async resource => {
    read.mockClear()
    expect((await call(`?resource=${resource}`)).status).toBe(200)
    expect(read).toHaveBeenCalledWith({ resource, ...(['orders', 'usage'].includes(resource) ? { offset: 0 } : {}) })
  })
  it('accepts bounded pagination and canonical UUID', async () => {
    await call('?resource=orders&offset=999999999')
    expect(read).toHaveBeenLastCalledWith({ resource: 'orders', offset: 999999999 })
    await call('?resource=order-detail&orderId=12345678-1234-1234-1234-123456789abc')
    expect(read).toHaveBeenLastCalledWith({ resource: 'order-detail', orderId: '12345678-1234-1234-1234-123456789abc' })
  })
  it.each(['', '?resource=nope', '?resource=account&url=https://evil.test', '?resource=orders&offset=-1', '?resource=orders&offset=1000000000', '?resource=usage&offset=1.5', '?resource=usage&offset=1e2', '?resource=usage&offset=', '?resource=account&offset=0', '?resource=account&resource=account', '?resource=orders&offset=1&offset=2', '?resource=order-detail', '?resource=order-detail&orderId=../../x', '?resource=order-detail&orderId=12345678-1234-1234-1234-123456789ABC'])('rejects malformed query %s before provider', async query => {
    read.mockClear()
    expect((await call(query)).status).toBe(400)
    expect(read).not.toHaveBeenCalled()
  })
  it('only accepts the named website action without query or URL', async () => {
    open.mockClear()
    expect((await call('', 'POST', { action: 'open-website' })).status).toBe(200)
    expect(open).toHaveBeenCalledWith()
    for (const body of [{ action: 'open-website', url: 'https://evil.test' }, {}, [], { action: 'other' }]) {
      open.mockClear()
      expect((await call('', 'POST', body)).status).toBe(400)
      expect(open).not.toHaveBeenCalled()
    }
    expect((await call('?resource=account', 'POST', { action: 'open-website' })).status).toBe(400)
    expect((await call('', 'DELETE')).status).toBe(405)
  })
  it('fails closed when the main provider is absent', async () => {
    for (const [query, method, body] of [['?resource=account', 'GET', undefined], ['', 'POST', { action: 'open-website' }]] as const) {
      expect(await (await call(query, method, body, false)).json()).toEqual({ state: 'refused', code: 'cloud-not-configured' })
    }
  })
})
