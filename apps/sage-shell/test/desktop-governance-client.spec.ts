import { describe, expect, it } from 'vitest'

import { createDesktopGovernanceClient } from '../src/main/commerce/desktop-governance-client.js'

const ENTERPRISE = '12345678-1234-1234-1234-123456789abc'
const PERSONAL = '87654321-4321-4321-4321-cba987654321'
const BUSINESS = '22222222-2222-4222-8222-222222222222'

function clientWith(
  accounts: readonly Record<string, unknown>[],
  options?: { readonly selectedAccountId?: string | null },
) {
  const requests: { readonly url: string; readonly init: RequestInit }[] = []
  const client = createDesktopGovernanceClient({
    baseUrl: 'https://store.example.test',
    accessToken: () => 'test-token',
    rootGeneration: () => 1,
    ...(options?.selectedAccountId === undefined
      ? {}
      : { billingAccountId: () => options.selectedAccountId ?? null }),
    fetchImpl: async (url, init) => {
      requests.push({ url, init })
      return url.endsWith('/api/desktop/store/accounts') ? Response.json({ accounts }) : Response.json({})
    },
  })
  return { client, requests }
}

describe('desktop governance billing account', () => {
  it('uses the selected personal activeBillingAccountId before resolving accounts remotely', async () => {
    const { client, requests } = clientWith([
      { id: ENTERPRISE, name: '公司', kind: 'business', role: 'owner', status: 'active' },
      { id: PERSONAL, name: '我', kind: 'personal', role: 'owner', status: 'active' },
    ], { selectedAccountId: PERSONAL })
    expect(await client.reconcile('op-1')).toEqual({ state: 'read', data: {} })
    expect(requests).toHaveLength(1)
    expect((requests[0]?.init.headers as Record<string, string>)['x-billing-account']).toBe(PERSONAL)
  })

  it('supports a selected enterprise/business activeBillingAccountId without a personal account', async () => {
    const { client, requests } = clientWith([
      { id: PERSONAL, name: '我', kind: 'personal', role: 'owner', status: 'active' },
      { id: BUSINESS, name: '公司', kind: 'business', role: 'owner', status: 'active' },
    ], { selectedAccountId: BUSINESS })
    expect(await client.reconcile('op-1')).toEqual({ state: 'read', data: {} })
    expect(requests).toHaveLength(1)
    expect((requests[0]?.init.headers as Record<string, string>)['x-billing-account']).toBe(BUSINESS)
  })

  it('refuses with store-account-selection-required when several active accounts exist and none is selected', async () => {
    const { client, requests } = clientWith([
      { id: PERSONAL, name: '我', kind: 'personal', role: 'owner', status: 'active' },
      { id: BUSINESS, name: '公司', kind: 'business', role: 'owner', status: 'active' },
    ], { selectedAccountId: null })
    expect(await client.reconcile('op-1')).toEqual({ state: 'refused', code: 'store-account-selection-required' })
    expect(requests).toHaveLength(1)
  })

  it('resolves a single business/enterprise active account without an explicit selection', async () => {
    const { client, requests } = clientWith([
      { id: ENTERPRISE, name: '公司', kind: 'business', role: 'owner', status: 'active' },
    ])
    expect(await client.reconcile('op-1')).toEqual({ state: 'read', data: {} })
    expect(requests).toHaveLength(2)
    expect((requests[1]?.init.headers as Record<string, string>)['x-billing-account']).toBe(ENTERPRISE)
  })

  it('refuses with store-account-unavailable when no active account exists', async () => {
    const { client, requests } = clientWith([
      { id: BUSINESS, name: '公司', kind: 'business', role: 'owner', status: 'disabled' },
    ])
    expect(await client.reconcile('op-1')).toEqual({ state: 'refused', code: 'store-account-unavailable' })
    expect(requests).toHaveLength(1)
  })

  it('rejects a malformed selected activeBillingAccountId without network requests', async () => {
    const { client, requests } = clientWith([], { selectedAccountId: 'not-a-uuid' })
    expect(await client.reconcile('op-1')).toEqual({ state: 'refused', code: 'cloud-request-invalid' })
    expect(requests).toHaveLength(0)
  })
})
