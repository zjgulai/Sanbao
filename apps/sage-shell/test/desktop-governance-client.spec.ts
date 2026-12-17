import { describe, expect, it } from 'vitest'

import { createDesktopGovernanceClient } from '../src/main/commerce/desktop-governance-client.js'

const BUSINESS = '12345678-1234-1234-1234-123456789abc'
const PERSONAL = '87654321-4321-4321-4321-cba987654321'

function clientWith(accounts: readonly Record<string, unknown>[]) {
  const requests: { readonly url: string; readonly init: RequestInit }[] = []
  const client = createDesktopGovernanceClient({
    baseUrl: 'https://store.example.test',
    accessToken: () => 'test-token',
    rootGeneration: () => 1,
    fetchImpl: async (url, init) => {
      requests.push({ url, init })
      return url.endsWith('/api/desktop/store/accounts') ? Response.json({ accounts }) : Response.json({})
    },
  })
  return { client, requests }
}

describe('desktop governance billing account', () => {
  it('sends the personal account even when a business account the user owns is listed first', async () => {
    const { client, requests } = clientWith([
      { id: BUSINESS, name: '公司', kind: 'business', role: 'owner' },
      { id: PERSONAL, name: '我', kind: 'personal', role: 'owner' },
    ])
    expect(await client.reconcile('op-1')).toEqual({ state: 'read', data: {} })
    expect(requests).toHaveLength(2)
    expect((requests[1]?.init.headers as Record<string, string>)['x-billing-account']).toBe(PERSONAL)
  })

  it('refuses with store-account-selection-required when two personal accounts exist and none is selected', async () => {
    const { client, requests } = clientWith([
      { id: PERSONAL, name: '我 A', kind: 'personal', role: 'owner' },
      { id: BUSINESS, name: '我 B', kind: 'personal', role: 'owner' },
    ])
    expect(await client.reconcile('op-1')).toEqual({ state: 'refused', code: 'store-account-selection-required' })
    expect(requests).toHaveLength(1)
  })

  it('refuses locally when the user has only business accounts', async () => {
    const { client, requests } = clientWith([{ id: BUSINESS, name: '公司', kind: 'business', role: 'owner' }])
    expect(await client.reconcile('op-1')).toEqual({ state: 'refused', code: 'store-account-unavailable' })
    expect(requests).toHaveLength(1)
  })
})
