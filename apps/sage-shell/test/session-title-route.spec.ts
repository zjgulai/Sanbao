/** X-C14 (ADR-0546 B3): the session-title rename route — grammar at the door, admission on
 *  the session-core chain, the base's own refusal codes passed through named. Three layers:
 *  route parse (400 shapes), composition (admission refusal / dispatch → provider), and the
 *  renderer's thin wrapper (ok only on `renamed`). */
import { describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'

const callerBinding = { correlation: 'caller:session-title' }

function providers(sessionTitle?: (request: { readonly matterRef: string, readonly title: string }) => Promise<{ readonly state: 'renamed' | 'refused', readonly code: string | null }>) {
  const renameSession = vi.fn(async (request: { readonly matterRef: string, readonly title: string }) => {
    if (sessionTitle === undefined) return { state: 'refused' as const, code: 'session-title-unavailable' }
    return sessionTitle(request)
  })
  const service = createUnavailableFirstService(null, {
    sessionTitle: renameSession,
    // The precheck front chain: the four admitted ports (same shape message-flags uses).
    protectedEffectPorts: {
      verifyCaller: async () => ({ state: 'allowed' as const, value: { bindingRef: 'caller:1' } }),
      resolveActiveContext: async () => ({
        state: 'allowed' as const,
        value: { scope: 'request' as const, callerBindingRef: 'caller:1', sessionRef: 's:1', matterRef: 'matter:1', revisionRef: 'rev:1', generation: '1' },
      }),
      matchCandidate: async () => ({ state: 'allowed' as const, value: { candidateRef: 'matter:1' } }),
      resolveIdentityPolicy: async () => ({ state: 'allowed' as const, value: { decisionRef: 'dec:1', actorScopeRef: 'act:1' } }),
    },
  })
  return { service, renameSession }
}

async function post(service: ReturnType<typeof providers>['service'], body: unknown, contentType = 'application/json') {
  return handleSageServiceRequest(new Request('dsh-app://app/.sage/session/title', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body: JSON.stringify(body),
  }), { callerBinding, providers: service })
}

describe('session title route (X-C14)', () => {
  it('dispatches a well-formed ask through the session-core admission to the provider', async () => {
    const harness = providers(async (request) => ({ state: 'renamed', code: null }))
    const response = await post(harness.service, { matterRef: 'matter:1', title: '新标题' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ state: 'renamed', code: null })
    expect(harness.renameSession).toHaveBeenCalledWith({ matterRef: 'matter:1', title: '新标题' })
  })

  it('a chain refusal (no ports) stays named and retries=false-free', async () => {
    const service = createUnavailableFirstService(null, {
      sessionTitle: async () => ({ state: 'renamed', code: null }),
    })
    const response = await post(service, { matterRef: 'matter:1', title: '新标题' })
    expect(response.status).toBe(200)
    const body = await response.json() as { state: string; code: string; retryable: boolean }
    expect(body.state).toBe('refused')
    expect(body.retryable).toBe(true)
    expect(body.code).toContain('protected-effect')
  })
  it('provider refusal passes its own named code through', async () => {
    const harness = providers(async () => ({ state: 'refused', code: 'session/title-invalid' }))
    const response = await post(harness.service, { matterRef: 'matter:1', title: '新标题' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ state: 'refused', code: 'session/title-invalid' })
  })

  it('rejects grammar violations before any admission: empty, over 60, extra keys, bad ref', async () => {
    const harness = providers()
    for (const body of [
      { matterRef: 'matter:1', title: '   ' },
      { matterRef: 'matter:1', title: 'a'.repeat(61) },
      { matterRef: 'matter:1' },
      { matterRef: 'matter:1', title: '新', extra: true },
      { title: '没有事项' },
      { matterRef: '', title: '新' },
    ]) {
      const response = await post(harness.service, body)
      expect(response.status, JSON.stringify(body)).toBe(400)
      expect((await response.json()).code).toBe('invalid-session-request')
    }
    expect(harness.renameSession).not.toHaveBeenCalled()
  })

  it('transport refusals: wrong method, wrong content type', async () => {
    const harness = providers()
    const get = await handleSageServiceRequest(new Request('dsh-app://app/.sage/session/title', { method: 'GET' }), { callerBinding, providers: harness.service })
    expect(get.status).toBe(405)
    const wrongType = await handleSageServiceRequest(new Request('dsh-app://app/.sage/session/title', {
      method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}',
    }), { callerBinding, providers: harness.service })
    expect(wrongType.status).toBe(415)
  })
})
