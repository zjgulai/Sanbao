import { describe, expect, it } from 'vitest'

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createActiveMatterContext } from '../src/main/matter/active-matter-context.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'

const SESSION = {
  sessionRef: 'session-ref-1',
  identityHandle: 'handle-1',
  issuer: 'https://issuer.example/oidc',
  authenticatedAt: '2026-10-17T00:00:00.000Z',
  expiresAt: '2026-10-17T01:00:00.000Z',
}

function providers(freshness?: () => Promise<{ state: 'fresh' } | { state: 'signed-out', code: string | null }>) {
  return createSageAppServiceProviders({
    viewState: { status: 'ready', message: 'ready', retryable: false },
    vault: {
      status: () => 'signed-in' as const,
      beginPending: () => 'flow',
      signIn: () => false,
      signOut: () => undefined,
      snapshot: () => ({ status: 'signed-in' as const, displayName: null }),
      identitySession: () => SESSION,
      sessionLease: () => ({ sessionRef: 'session-ref-1', epoch: 1 }),
      refreshMaterial: () => null,
      commitRefresh: () => false,
      clearIfCurrent: () => false,
    },
    adapter: { startLogin: async () => ({ ok: false as const, code: 'login-in-progress' as const }), refreshSession: async () => ({ ok: false as const, code: 'identity-refresh-unavailable' as const }) },
    callerBinding: { correlation: 'caller-1' },
    activeMatterContext: createActiveMatterContext(),
    framePolicySnapshot: () => ({ generation: 3, ready: true, contaminated: false, contaminationReasons: [] }),
    ...(freshness === undefined ? {} : { identityFreshness: freshness }),
  })
}

const state = (binding: ReturnType<typeof providers>) => handleSageServiceRequest(
  new Request('dsh-app://app/.sage/state', { method: 'GET' }),
  { callerBinding: { correlation: 'caller-1' }, providers: binding } as never,
)

describe('identity freshness gate (A3)', () => {
  it('refuses a read with the named identity stage when the session cannot be renewed', async () => {
    const response = await state(providers(async () => ({ state: 'signed-out', code: 'identity-refresh-rejected' })))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      state: 'unavailable',
      code: 'identity-refresh-rejected',
      stage: 'identity',
      retryable: false,
    })
  })

  it('keeps the named code when the provider yields no refresh token', async () => {
    const response = await state(providers(async () => ({ state: 'signed-out', code: null })))
    expect(await response.json()).toMatchObject({ code: 'identity-refresh-unavailable', stage: 'identity' })
  })

  it('lets the read proceed after a fresh or successfully refreshed session', async () => {
    const response = await state(providers(async () => ({ state: 'fresh' })))
    const body = await response.json() as { readonly service?: { readonly auth?: { readonly status?: string } } }
    expect(body.service?.auth?.status).toBe('signed-in')
  })

  it('is inert when no freshness owner is wired (pre-A3 assemblies keep their behavior)', async () => {
    const response = await state(providers())
    const body = await response.json() as { readonly service?: unknown }
    expect(body.service).toBeDefined()
  })

  it('fails closed at stage identity with identity-refresh-unavailable when the freshness port throws or returns an unknown code', async () => {
    const thrown = await state(providers(async () => {
      throw new Error('freshness probe failed')
    }))
    expect(await thrown.json()).toMatchObject({
      state: 'unavailable',
      code: 'identity-refresh-unavailable',
      stage: 'identity',
      retryable: false,
    })

    const unknownCode = await state(providers(async () => ({
      state: 'signed-out',
      code: 'unexpected-code',
    })))
    expect(await unknownCode.json()).toMatchObject({
      state: 'unavailable',
      code: 'identity-refresh-unavailable',
      stage: 'identity',
      retryable: false,
    })
  })
})
