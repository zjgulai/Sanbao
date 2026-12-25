import { SERVER_REFUSAL_HTTP } from '../src/main/commerce/cloud-commerce-client.js'
import { describe, expect, it, vi } from 'vitest'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import { createRootEligibility } from '../src/base/root-eligibility.js'
import { createCloudCommerceRunners } from '../src/main/commerce/cloud-commerce-runner.js'
import type { SageAppServiceOptions } from '../src/main/app-service-options.js'
import { createCloudCommerceSessionService } from '../src/main/commerce/cloud-commerce-session-service.js'
function setup() {
  let seq = 0
  const vault = createTokenVault({ mintSessionRef: () => `session-${++seq}` })
  const login = () => vault.signIn(vault.beginPending()!, { accessToken: 'test-token', idToken: 'test-id', displayName: null, identityHandle: 'identity', issuer: 'issuer', authenticatedAt: '2026-01-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z' })
  login()
  const rootEligibility = createRootEligibility(); rootEligibility.activate('test-root')
  const fetchImpl = vi.fn(async () => Response.json({ state: 'read', account: { id: '2', displayName: 'Test', email: '' } }))
  const ensureFresh = vi.fn(async () => ({ state: 'fresh' as const }))
  const openExternal = vi.fn(async (_url: string) => {})
  const deps = { vault, rootEligibility, identitySessions: { ensureFresh }, fetchImpl, openExternal, isPackaged: false, env: { SAGE_CLOUD_COMMERCE_BASE_URL: 'https://api.example.test', SAGE_CLOUD_COMMERCE_WEBSITE_URL: 'https://web.example.test' } }
  return { deps, vault, login, rootEligibility, fetchImpl, ensureFresh, openExternal }
}
describe('personal commerce session service', () => {
  it.each([undefined, {}])('refuses both cloud ports when the vault is absent or incomplete (%s)', async vault => {
    const s = setup()
    const read = vi.fn(async () => Response.json({ state: 'read' }))
    const open = vi.fn(async () => Response.json({ state: 'opened' }))
    const runner = createCloudCommerceRunners({ vault, rootEligibility: s.rootEligibility,
      callerBinding: { correlation: 'test', frameGeneration: 1, sessionRef: 'session-1' },
      framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }),
      cloudCommerceRead: read, cloudCommerceAction: open } as unknown as SageAppServiceOptions)
    expect(await (await runner.cloudCommerceRead({ resource: 'account' })).json()).toEqual({ state: 'refused', code: 'cloud-session-stale' })
    expect(await (await runner.cloudCommerceAction({ action: 'open-website' })).json()).toEqual({ state: 'refused', code: 'cloud-session-stale' })
    expect(read).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })
  it('reads only after freshness and keeps bearer out of response', async () => {
    const s = setup(); const service = createCloudCommerceSessionService(s.deps)
    expect(await (await service.read({ resource: 'account' })).json()).toEqual({ state: 'read', data: { id: '2', displayName: 'Test', email: '' } })
    expect(s.ensureFresh).toHaveBeenCalledOnce()
  })
  it('fails packaged configuration without network or opener', async () => {
    const s = setup(); const service = createCloudCommerceSessionService({ ...s.deps, isPackaged: true })
    expect((await (await service.read({ resource: 'account' })).json()).code).toBe('cloud-not-configured')
    expect((await (await service.action({ action: 'open-website' })).json()).state).toBe('refused')
    expect(s.fetchImpl).not.toHaveBeenCalled(); expect(s.openExternal).not.toHaveBeenCalled()
  })
  it('rejects root change during refresh', async () => {
    const s = setup(); s.ensureFresh.mockImplementation(async () => { s.rootEligibility.activate('new'); return { state: 'fresh' } })
    expect((await (await createCloudCommerceSessionService(s.deps).read({ resource: 'account' })).json()).code).toBe('cloud-generation-stale')
    expect(s.fetchImpl).not.toHaveBeenCalled()
  })
  it('rejects logout and same identity login during refresh', async () => {
    const s = setup(); s.ensureFresh.mockImplementation(async () => { s.vault.signOut(); s.login(); return { state: 'fresh' } })
    expect((await (await createCloudCommerceSessionService(s.deps).read({ resource: 'account' })).json()).code).toBe('cloud-session-stale')
    expect(s.fetchImpl).not.toHaveBeenCalled()
  })
  it('opens only configured origin and rejects URL payload configuration', async () => {
    const s = setup(); expect(await (await createCloudCommerceSessionService(s.deps).action({ action: 'open-website' })).json()).toEqual({ state: 'opened' })
    expect(s.openExternal).toHaveBeenCalledWith('https://web.example.test')
    for (const url of ['https://web.example.test/pay', 'https://web.example.test/?token=x', 'https://user:pass@web.example.test', 'http://web.example.test']) {
      const service = createCloudCommerceSessionService({ ...s.deps, env: { SAGE_CLOUD_COMMERCE_WEBSITE_URL: url } })
      expect((await (await service.action({ action: 'open-website' })).json()).state).toBe('refused')
    }
  })
  it('rejects a refreshed lease, then permits the next request', async () => {
    const s = setup(); const service = createCloudCommerceSessionService(s.deps)
    s.ensureFresh.mockImplementationOnce(async () => {
      s.vault.commitRefresh(s.vault.sessionLease()!, { accessToken: 'rotated', idToken: 'id', expiresAt: '2099-01-01T00:00:00Z' })
      return { state: 'fresh' }
    })
    expect((await (await service.read({ resource: 'account' })).json()).code).toBe('cloud-session-stale')
    expect((await (await service.read({ resource: 'account' })).json()).state).toBe('read')
  })
  it('aborts pending transport and discards late response', async () => {
    const s = setup(); let finish!: (r: Response) => void; let signal: AbortSignal | undefined
    const service = createCloudCommerceSessionService({ ...s.deps, fetchImpl: async (_url, init) => {
      signal = init.signal as AbortSignal
      return new Promise<Response>((resolve) => { finish = resolve })
    } })
    const pending = service.read({ resource: 'account' }); await Promise.resolve()
    service.cancelPending(); expect(signal?.aborted).toBe(true)
    finish(Response.json({ state: 'read', account: { id: '2', displayName: 'Test', email: '' } }))
    expect((await (await pending).json()).code).toBe('cloud-session-stale')
  })
  it('drops late root and identity changes', async () => {
    for (const transition of ['root', 'identity']) {
      const s = setup(); const service = createCloudCommerceSessionService({ ...s.deps, fetchImpl: async () => {
        if (transition === 'root') s.rootEligibility.activate('new')
        else { s.vault.signOut(); s.vault.signIn(s.vault.beginPending()!, { accessToken: 'other', idToken: 'id', displayName: null, identityHandle: 'other', issuer: 'issuer', authenticatedAt: '2026-01-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z' }) }
        return Response.json({ state: 'read', account: { id: '2', displayName: 'Test', email: '' } })
      } })
      expect((await (await service.read({ resource: 'account' })).json()).code).toBe(transition === 'root' ? 'cloud-generation-stale' : 'cloud-session-stale')
    }
  })
  it('pins runner root before the outer freshness gate', async () => {
    const s = setup(); const service = createCloudCommerceSessionService(s.deps)
    const options = { vault: s.vault, rootEligibility: s.rootEligibility, callerBinding: { correlation: 'test', frameGeneration: 1, sessionRef: s.vault.sessionLease()!.sessionRef }, framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }), cloudCommerceRead: service.read, cloudCommerceAction: service.action } as unknown as SageAppServiceOptions
    const runner = createCloudCommerceRunners(options)
    s.rootEligibility.activate('replacement')
    expect((await (await runner.cloudCommerceRead({ resource: 'account' })).json()).code).toBe('cloud-generation-stale')
    expect(s.fetchImpl).not.toHaveBeenCalled()
  })
  it('runner rejects missing caller and contaminated frame before opening', async () => {
    const s = setup(); const service = createCloudCommerceSessionService(s.deps)
    for (const callerBinding of [null, { correlation: 'test', frameGeneration: 1, sessionRef: s.vault.sessionLease()!.sessionRef }]) {
      const runner = createCloudCommerceRunners({ vault: s.vault, rootEligibility: s.rootEligibility, callerBinding, framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: true, contaminationReasons: [] }), cloudCommerceAction: service.action } as unknown as SageAppServiceOptions)
      expect((await (await runner.cloudCommerceAction({ action: 'open-website' })).json()).state).toBe('refused')
    }
    expect(s.openExternal).not.toHaveBeenCalled()
  })

  it('keeps API and website configuration independent', async () => {
    const s = setup()
    const apiOnly = createCloudCommerceSessionService({ ...s.deps, env: { SAGE_CLOUD_COMMERCE_BASE_URL: s.deps.env.SAGE_CLOUD_COMMERCE_BASE_URL } })
    expect((await (await apiOnly.read({ resource: 'account' })).json()).state).toBe('read')
    expect((await (await apiOnly.action({ action: 'open-website' })).json()).code).toBe('cloud-website-not-configured')
    const websiteOnly = createCloudCommerceSessionService({ ...s.deps, env: { SAGE_CLOUD_COMMERCE_WEBSITE_URL: s.deps.env.SAGE_CLOUD_COMMERCE_WEBSITE_URL } })
    expect((await (await websiteOnly.read({ resource: 'account' })).json()).code).toBe('cloud-not-configured')
    expect((await (await websiteOnly.action({ action: 'open-website' })).json()).state).toBe('opened')
  })
  it('passes every server refusal code unchanged', async () => {
    for (const [code, status] of Object.entries(SERVER_REFUSAL_HTTP)) {
      const s = setup(); const service = createCloudCommerceSessionService({ ...s.deps, fetchImpl: async () => Response.json({ state: 'refused', code }, { status }) })
      expect(await (await service.read({ resource: 'account' })).json()).toEqual({ state: 'refused', code })
    }
  })
  it('rejects an old runner after outer refresh and allows a new runner', async () => {
    const s = setup(); const service = createCloudCommerceSessionService(s.deps)
    const options = () => ({ vault: s.vault, rootEligibility: s.rootEligibility, callerBinding: { correlation: 'test', frameGeneration: 1, sessionRef: s.vault.sessionLease()!.sessionRef }, framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }), cloudCommerceRead: service.read } as unknown as SageAppServiceOptions)
    const old = createCloudCommerceRunners(options())
    s.vault.commitRefresh(s.vault.sessionLease()!, { accessToken: 'rotated', idToken: 'id', expiresAt: '2099-01-01T00:00:00Z' })
    expect((await (await old.cloudCommerceRead({ resource: 'account' })).json()).code).toBe('cloud-session-stale')
    expect((await (await createCloudCommerceRunners(options()).cloudCommerceRead({ resource: 'account' })).json()).state).toBe('read')
  })

  it('opens all 6 whitelisted website sections safely under configured website origin', async () => {
    const s = setup()
    const service = createCloudCommerceSessionService(s.deps)
    const expected: Array<[
      'billing-credits' | 'enterprise-console' | 'enterprise-members' | 'enterprise-quota' | 'enterprise-offboarding' | 'store-apply',
      string,
    ]> = [
      ['billing-credits', 'https://web.example.test/pages/billing.html#credits'],
      ['enterprise-console', 'https://web.example.test/pages/enterprise.html'],
      ['enterprise-members', 'https://web.example.test/pages/profile.html#organization'],
      ['enterprise-quota', 'https://web.example.test/pages/billing.html#quota'],
      ['enterprise-offboarding', 'https://web.example.test/pages/profile.html#organization'],
      ['store-apply', 'https://web.example.test/pages/store.html#apply'],
    ]
    for (const [section, targetUrl] of expected) {
      s.openExternal.mockClear()
      expect(await (await service.action({ action: 'open-website', section })).json()).toEqual({ state: 'opened' })
      expect(s.openExternal).toHaveBeenCalledWith(targetUrl)
    }
  })

  it('falls back to unauthenticated GET /api/store/v1/catalog for store-workflows when signed out or BYOK', async () => {
    const s = setup()
    s.vault.signOut()
    const seen: Array<{ url: string; auth: string | undefined }> = []
    const service = createCloudCommerceSessionService({
      ...s.deps,
      fetchImpl: async (url, init) => {
        const headers = (init.headers ?? {}) as Record<string, string>
        seen.push({ url, auth: headers.authorization })
        return Response.json({
          items: [{
            slug: 'data-collect', canonical_slug: 'data-collect', asset_kind: 'workflow',
            name_zh: '数据采集', name_en: 'Data collect', declared_supply_state: 'preparing', executor_wired: false,
            pricing: { unit_price_credits: 20, unit_label: '每次', price_placeholder: false, display_text: '20 credits / 次' },
          }],
        })
      },
    })
    const res = await (await service.read({ resource: 'store-workflows' })).json()
    expect(res).toMatchObject({
      state: 'read',
      data: { cacheState: 'live', authenticated: false, items: [{ slug: 'data-collect', uiSlug: 'external-data-collection', display_text: '20 credits / 次' }] },
    })
    expect(seen).toEqual([{ url: 'https://api.example.test/api/store/v1/catalog?asset_type=workflow', auth: undefined }])
  })
})
