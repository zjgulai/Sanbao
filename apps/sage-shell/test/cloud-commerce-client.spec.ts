import { describe, expect, it } from 'vitest'

import { createCloudCommerceClient } from '../src/main/commerce/cloud-commerce-client.js'

const BASE = 'https://api.example.test'
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function make(fetchImpl: (url: string, init: RequestInit) => Promise<Response>, over: { token?: string | null; gen?: number | null } = {}) {
  let generation = over.gen === undefined ? 1 : over.gen
  const client = createCloudCommerceClient({
    baseUrl: BASE,
    fetchImpl,
    accessToken: () => (over.token === undefined ? 'tok-secret' : over.token),
    rootGeneration: () => generation,
  })
  return { client, bump: () => { generation = (generation ?? 0) + 1 } }
}

describe('BC-19 cloud commerce client (BR-21 main-owned transport)', () => {
  it('sends bearer only from main, never cookies or query tokens, and parses the account DTO', async () => {
    let seen: { url: string; init: RequestInit } | undefined
    const { client } = make(async (url, init) => {
      seen = { url, init }
      return json({ id: 7, displayName: 'Alice', email: 'a@example.test' })
    })
    const out = await client.account()
    expect(out).toEqual({ state: 'read', data: { id: 7, displayName: 'Alice', email: 'a@example.test' } })
    expect(seen!.url).toBe(`${BASE}/api/desktop/account`)
    expect((seen!.init.headers as Record<string, string>).authorization).toBe('Bearer tok-secret')
    expect(seen!.init.credentials).toBe('omit')
    expect(seen!.url).not.toContain('tok-secret')
  })

  it('refuses without a session token and never calls the network', async () => {
    let calls = 0
    const { client } = make(async () => { calls += 1; return json({}) }, { token: null })
    expect(await client.account()).toEqual({ state: 'refused', code: 'cloud-signed-out' })
    expect(calls).toBe(0)
  })

  it('refuses non-https base URLs at construction', () => {
    expect(() => createCloudCommerceClient({
      baseUrl: 'http://api.example.test', fetchImpl: async () => json({}), accessToken: () => 't', rootGeneration: () => 1,
    })).toThrow(/https/u)
  })

  it('maps server refusals to named codes and keeps unknown bodies out', async () => {
    const cases: Array<[number, string, string]> = [
      [401, 'desktop-token-invalid', 'cloud-unauthorized'],
      [403, 'desktop-account-not-linked', 'desktop-account-not-linked'],
      [403, 'desktop-account-not-provisioned', 'desktop-account-not-provisioned'],
    ]
    for (const [status, serverCode, expected] of cases) {
      const { client } = make(async () => json({ error: { code: serverCode, message: 'SECRET-DETAIL' } }, status))
      const out = await client.account()
      expect(out).toEqual({ state: 'refused', code: expected })
    }
    const { client } = make(async () => json({ error: { code: 'weird', message: 'x' } }, 500))
    expect(await client.account()).toEqual({ state: 'refused', code: 'cloud-server-error' })
  })

  it('rejects malformed DTOs instead of defaulting to empty or zero', async () => {
    const bad: unknown[] = [
      { id: 'x', displayName: 'A', email: 'a@b.c' },
      { id: 1, displayName: 'A' },
      { id: 1, displayName: 'A', email: 'a@b.c', extra: true },
      [],
      'text',
    ]
    for (const body of bad) {
      const { client } = make(async () => json(body))
      expect(await client.account()).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
    }
  })

  it('parses paged orders with integer minor-unit amounts and next_offset, and rejects float amounts', async () => {
    const order = { id: 'ORD-1', status: 'paid', amount: 1990, currency: 'CNY', created_at: '2026-12-01T00:00:00.000Z' }
    const { client } = make(async (url) => {
      expect(url).toBe(`${BASE}/api/desktop/orders?offset=50`)
      return json({ source: 'django-commerce', items: [order], next_offset: 100 })
    })
    expect(await client.orders(50)).toEqual({ state: 'read', data: { items: [order], nextOffset: 100 } })

    const floaty = make(async () => json({ source: 'django-commerce', items: [{ ...order, amount: 19.9 }], next_offset: null }))
    expect(await floaty.client.orders(0)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })

    const wrongSource = make(async () => json({ source: 'other', items: [], next_offset: null }))
    expect(await wrongSource.client.orders(0)).toEqual({ state: 'refused', code: 'cloud-response-invalid' })
  })

  it('rejects invalid offsets without a request', async () => {
    let calls = 0
    const { client } = make(async () => { calls += 1; return json({}) })
    for (const bad of [-1, 1.5, Number.NaN, 1e12]) {
      expect(await client.orders(bad)).toEqual({ state: 'refused', code: 'cloud-request-invalid' })
    }
    expect(calls).toBe(0)
  })

  it('drops a late response when the root generation changed mid-flight (no cross-subject leak)', async () => {
    let release: (r: Response) => void = () => undefined
    const gate = new Promise<Response>((resolve) => { release = resolve })
    const h = make(() => gate)
    const pending = h.client.account()
    h.bump()
    release(json({ id: 1, displayName: 'A', email: 'a@b.c' }))
    expect(await pending).toEqual({ state: 'refused', code: 'cloud-generation-stale' })
  })

  it('enforces a response size cap and a timeout', async () => {
    const big = make(async () => new Response('x'.repeat(300_000), { status: 200, headers: { 'content-type': 'application/json' } }))
    expect(await big.client.account()).toEqual({ state: 'refused', code: 'cloud-response-too-large' })

    const slow = createCloudCommerceClient({
      baseUrl: BASE,
      timeoutMs: 20,
      fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      }),
      accessToken: () => 't',
      rootGeneration: () => 1,
    })
    expect(await slow.account()).toEqual({ state: 'refused', code: 'cloud-unreachable' })
  })

  it('never leaks the token into refusals', async () => {
    const { client } = make(async () => { throw new Error('boom tok-secret') })
    expect(JSON.stringify(await client.account())).not.toContain('tok-secret')
  })
})
