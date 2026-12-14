import { describe, expect, it, vi } from 'vitest'
import { createSageAppServiceProviders, type SageAppServiceOptions } from '../src/main/app-service.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { FramePolicy } from '../src/main/shell/frame-policy.js'

function service(signedIn: boolean) {
  const frame = new FramePolicy({ onContamination() {} })
  frame.ownedNavigationIntent('dsh-app://app/index.html')
  frame.onNavigationCommitted({ isMainFrame: true, url: 'dsh-app://app/index.html', singleFrameTree: true })
  const callerBinding = { correlation: 'w4-route', frameGeneration: 1, sessionRef: signedIn ? 'identity-w4' : null, readPolicyBound: true }
  const stores = vi.fn(() => ({ state: 'listed', stores: [] }))
  const write = vi.fn(() => ({ state: 'archived', relPath: 'must-not-write' }))
  const options = {
    viewState: { status: 'ready', message: '', retryable: false },
    vault: { status: () => signedIn ? 'signed-in' : 'signed-out', identitySession: () => signedIn ? { sessionRef: 'identity-w4' } : null, snapshot: () => ({ status: signedIn ? 'signed-in' : 'signed-out', displayName: null }) },
    adapter: {}, callerBinding, framePolicySnapshot: () => frame.snapshot(),
    identityFreshness: async () => signedIn ? { state: 'fresh' } : { state: 'signed-out', code: null },
    commerceStoresLocal: stores, commerceVaultAvailable: () => true, matterIntakeCommit: write,
  } as unknown as SageAppServiceOptions
  const providers = createSageAppServiceProviders(options)
  const post = (path: string, body: unknown, caller = callerBinding as typeof callerBinding | null) => handleSageServiceRequest(
    new Request(`dsh-app://app${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    { providers, callerBinding: caller },
  )
  return { post, stores, write }
}

describe('W4 real app-service and route composition', () => {
  it('routes signed-in device-local store listing to the actual provider', async () => {
    const s = service(true)
    const response = await s.post('/.sage/commerce/stores', { action: 'list' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ state: 'listed', stores: [] })
    expect(s.stores).toHaveBeenCalledTimes(1)
  })
  it('refuses a signed-out registry call before invoking the store', async () => {
    const s = service(false)
    const response = await s.post('/.sage/commerce/stores', { action: 'list' })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ state: 'refused' })
    expect(s.stores).not.toHaveBeenCalled()
  })
  it('refuses an intake write without main-owned active scope and writes nothing', async () => {
    const s = service(true)
    const response = await s.post('/.sage/matter/intake/write', { action: 'clip-archive', sourceText: '售价：20' })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ state: 'refused' })
    expect(s.write).not.toHaveBeenCalled()
  })
  it('keeps CB1 rejection ahead of every new handler', async () => {
    const s = service(true)
    const response = await s.post('/.sage/commerce/stores', { action: 'list' }, null)
    expect(response.status).toBe(403)
    expect(s.stores).not.toHaveBeenCalled()
  })
  it('refuses renderer amount and matter fields rather than treating them as authority', async () => {
    const s = service(true)
    const response = await s.post('/.sage/matter/intake/write', { action: 'clip-archive', sourceText: '售价：20', matterId: 'foreign', netMarginPct: 999 })
    expect(response.status).toBe(400)
    expect(s.write).not.toHaveBeenCalled()
  })
})
