/** @vitest-environment jsdom */
/** The static refusal family and the composer submit gate.
 *
 *  `matrix-pair-not-found` / `matrix-not-found` / `matrix-ambiguous` / `matrix-request-invalid`
 *  are the compatibility answers whose outcome is a pure function of the loaded publication and
 *  the observed runtime. Re-asking with the same facts cannot change them, so the renderer must
 *  name the real next step (re-publish / fix the publication), never "retry later", and the
 *  composer must not submit against an environment whose capability roster or runtime it can
 *  already see is not ready.
 *
 *  These are the renderer halves of the same grading the admission layer applies per code
 *  (STATIC_REFUSAL_CODES in protected-effect-admission.ts); each home is pinned where the other
 *  is pinned in its own spec. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServiceProviders } from '../src/appservice/contracts.js'
import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import type { DevicePreferencesController } from '../src/product/app/desktop/settings/device-preferences.js'
import type { DesktopBootstrapRead } from '../src/product/app/desktop/client/client.js'
import { classifyDesktopState } from '../src/product/app/desktop/client/client.js'
import { DesktopPage } from '../src/product/app/desktop/page.js'
import { describeControlRefusal, retryableForRefusal } from '../src/product/app/desktop/session/session-controls.js'
import { parseDesktopSession, SUBMIT_GATE_LABEL, SUBMIT_GATE_SENTENCE } from '../src/product/app/desktop/session/session.js'
import { desktopSessionPayload } from './support/desktop-session-fixture.js'

describe('the static refusal family', () => {
  it('names the re-publish step for the version-mismatch codes and never offers a retry', () => {
    for (const code of ['matrix-pair-not-found', 'matrix-not-found']) {
      expect(retryableForRefusal(code)).toBe(false)
      const sentence = describeControlRefusal(code)
      expect(sentence).toBe('版本与运行时发布不匹配，需要更新或重发布。')
      expect(sentence).not.toContain('稍后重试')
    }
  })

  it('names the publication-defect class separately from the version mismatch (one sentence each)', () => {
    // Ambiguity and a malformed request are publication/request defects, not a version mismatch —
    // merging them into one sentence would tell the owner to re-publish when the fix is to repair
    // the publication itself.
    for (const code of ['matrix-ambiguous', 'matrix-request-invalid']) {
      expect(retryableForRefusal(code)).toBe(false)
      const sentence = describeControlRefusal(code)
      expect(sentence).toBe('发布数据异常，需要修复发布。')
      expect(sentence).not.toContain('稍后重试')
    }
  })

  it('keeps the retryable family untouched', () => {
    // The generic refusal stays the "ask again once the prerequisite exists" family.
    expect(retryableForRefusal('protected-effect-unavailable')).toBe(true)
    expect(describeControlRefusal('protected-effect-unavailable')).toContain('可稍后重试')
    expect(retryableForRefusal('protected-effect-outcome-unknown')).toBe(false)
  })
})

describe('the composer submit gate', () => {
  const capability = (observed: boolean) => ({
    source: 'runtime-effective', observed, reason: observed ? null : 'observation-not-read',
    agentPresets: [], external: { state: 'not-wired', reason: 'capability-registry-unavailable' },
  })

  it('blocks the submit, names the reason and writes no retry promise when the roster is unverified', () => {
    const parsed = parseDesktopSession({ ...desktopSessionPayload(), capability: capability(false) })
    expect(parsed?.canSubmit).toBe(false)
    expect(parsed?.submitBlocked).toBe('capability-unverified')
    expect(SUBMIT_GATE_SENTENCE['capability-unverified']).toContain('服务还在准备中')
    expect(SUBMIT_GATE_SENTENCE['capability-unverified']).not.toContain('稍后重试')
    expect(SUBMIT_GATE_LABEL['capability-unverified']).toBe('服务准备中')
  })

  it('blocks the submit while the runtime reports not-ready, and only for real statuses', () => {
    for (const status of ['unavailable', 'recovering'] as const) {
      const parsed = parseDesktopSession({ ...desktopSessionPayload(), runtime: { status, message: '运行时未连接', retryable: true } })
      expect(parsed?.canSubmit).toBe(false)
      expect(parsed?.submitBlocked).toBe('runtime-not-ready')
    }
    const ready = parseDesktopSession(desktopSessionPayload())
    expect(ready?.canSubmit).toBe(true)
  })

  it('keeps the submit path when the roster is observed and nothing else blocks', () => {
    const parsed = parseDesktopSession({ ...desktopSessionPayload(), capability: capability(true) })
    expect(parsed?.canSubmit).toBe(true)
    expect(parsed?.submitBlocked).toBeNull()
  })

  it('treats a malformed claim as unverified', () => {
    for (const malformed of [null, 'unverified', { observed: 'yes' }]) {
      const parsed = parseDesktopSession({ ...desktopSessionPayload(), capability: malformed })
      expect(parsed?.canSubmit).toBe(false)
      expect(parsed?.submitBlocked).toBe('capability-unverified')
    }
  })

  it('treats an absent slot as no claim, never as a false claim', () => {
    // Absence means "the product has no such fact" (payload shapes and fixtures that predate the
    // slot), not "the fact is false". Only an EXPLICIT claim gates: flipping this to blocked would
    // redden a wide swath of specs for no product reason, and nobody would know which change did
    // it. If a future payload wants the stricter reading, that is a deliberate contract change —
    // not an accidental default of this parse.
    const payload = desktopSessionPayload()
    expect('capability' in payload).toBe(false)
    const parsed = parseDesktopSession(payload)
    expect(parsed?.canSubmit).toBe(true)
    expect(parsed?.submitBlocked).toBeNull()
  })
})

// The app-level half of the gate: the button must be disabled and must carry the named reason,
// the click must never fire the route, and the Enter path must still reach the controller, which
// answers with the reason's own sentence (not the old flat "当前会话不可提交操作").
describe('the gated composer in the mounted page', () => {
  const cleanups: Array<() => void> = []
  const unavailableBootstrap = async (): Promise<DesktopBootstrapRead> => ({ kind: 'unavailable', code: null })
  const unavailablePreferences = { kind: 'unavailable' as const, code: null }
  const inertPreferencesController: DevicePreferencesController = {
    snapshot: () => ({ read: unavailablePreferences, saving: false, lastSave: 'idle' }),
    subscribe: () => () => undefined,
    refresh: async () => unavailablePreferences,
    save: async () => ({ outcome: 'refused', read: unavailablePreferences }),
  }

  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
  afterEach(() => { cleanups.splice(0).reverse().forEach(dispose => dispose()); vi.unstubAllGlobals() })

  async function mountGated(gated: boolean) {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const payload = { ...desktopSessionPayload(), capability: {
      source: 'runtime-effective', observed: !gated, reason: gated ? 'observation-not-read' : null,
      agentPresets: [], external: { state: 'not-wired', reason: 'capability-registry-unavailable' },
    } }
    await act(async () => {
      root.render(createElement(DesktopPage, {
        readState: async () => classifyDesktopState(payload),
        readBootstrap: unavailableBootstrap,
        preferencesController: inertPreferencesController,
      }))
    })
    cleanups.push(() => { act(() => root.unmount()); container.remove() })
    const input = container.querySelector('textarea')!
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '一段草稿')
    await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
    return { container, input }
  }

  it('disables the send, names the gate reason and never posts while the roster is unverified', async () => {
    const fetcher = vi.fn(async () => Response.json({ state: 'refused', code: 'must-not-be-reached' }))
    vi.stubGlobal('fetch', fetcher)
    const { container, input } = await mountGated(true)
    const send = container.querySelector<HTMLButtonElement>('button[aria-label="发送任务"]')!
    expect(send.disabled).toBe(true)
    expect(send.getAttribute('data-send-readiness')).toBe('服务准备中')
    await act(async () => { send.click() })
    expect(fetcher.mock.calls.filter(([url]) => url === '/.sage/session/send')).toHaveLength(0)
    // Enter still reaches the controller; the notice is the gate reason's own sentence.
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    const note = container.querySelector('.composer-local-note')?.textContent ?? ''
    expect(note).toContain('服务还在准备中')
    expect(note).toContain('草稿已保留')
    expect(note).not.toContain('稍后重试')
    expect(fetcher.mock.calls.filter(([url]) => url === '/.sage/session/send')).toHaveLength(0)
  })

  it('leaves the send enabled and unclaimed when the roster is observed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ state: 'accepted', sessionId: 'session:one', requestId: 'request:one', mode: 'queue' })))
    const { container } = await mountGated(false)
    const send = container.querySelector<HTMLButtonElement>('button[aria-label="发送任务"]')!
    expect(send.disabled).toBe(false)
    expect(send.getAttribute('data-send-readiness')).toBeNull()
  })
})

// The route-level end of the same fact: the send answer's body must carry the provider's own
// name, not the generic code. A port chain that allows every step before compatibility is the
// minimum that reaches the matrix decision; the raw session provider must stay untouched.
describe('the named matrix refusal reaches the send route body', () => {
  it('serves {state:refused, code:matrix-pair-not-found} and never calls the raw session provider', async () => {
    const callerBinding = { correlation: 'caller:probe' }
    const sessionSend = vi.fn(async () => ({ state: 'accepted' as const, sessionId: 's', requestId: 'r', mode: 'queue' as const }))
    const providers: ServiceProviders = createUnavailableFirstService(null, {
      sessionSend,
      protectedEffectPorts: {
        verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: callerBinding.correlation } }),
        resolveActiveContext: async () => ({
          state: 'allowed',
          value: {
            scope: 'request', callerBindingRef: callerBinding.correlation, sessionRef: 'session:active',
            matterRef: 'matter:active', revisionRef: 'revision:active.1', generation: '1',
          },
        }),
        matchCandidate: async () => ({ state: 'allowed', value: { candidateRef: 'candidate:active' } }),
        resolveIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor-scope:1' } }),
        resolveTarget: async () => ({ state: 'allowed', value: { targetRef: 'target:1' } }),
        resolveCompatibility: async () => ({ state: 'unavailable', code: 'matrix-pair-not-found' }),
      },
    })
    const response = await handleSageServiceRequest(new Request('dsh-app://app/.sage/session/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef: 'matter:active', workspaceRoot: '/trusted/workspace', text: 'run' }),
    }), { callerBinding, providers })

    expect(await response.json()).toEqual({ state: 'refused', code: 'matrix-pair-not-found' })
    expect(sessionSend).not.toHaveBeenCalled()
  })
})
