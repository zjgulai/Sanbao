/** ADR-0401 D1/D5: a mid-turn followup rides the base's own `agent.followup` and never builds an
 *  attempt. These cases pin the three branches that decide it, plus the ones that must stay on the
 *  pre-ADR path — the branch is the whole change, so a case per edge is the cheap real subset. */
import { describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'

const CALLER_CORRELATION = 'caller:session-core'
const MATTER_ID = 'matter:sage.followup-1'
const REVISION_ID = 'revision:1'

type MidTurn =
  | { readonly state: 'executing', readonly queueAccepting: boolean }
  | { readonly state: 'not-executing' }
  | { readonly state: 'unavailable', readonly code: string }

const call = async (options: {
  readonly midTurn?: MidTurn
  readonly followup?: ReturnType<typeof vi.fn>
  readonly prepare?: ReturnType<typeof vi.fn>
  readonly mode?: 'queue' | 'steer'
  readonly agentPreset?: string
  readonly knowledgeSelection?: {
    readonly mode: 'explicit_none' | 'explicit_selected'
    readonly selectedKbIds: readonly string[]
  }
  readonly probe?: boolean
}) => {
  const previous = process.env.SAGE_DISPATCH_PROBE
  if (options.probe === true) process.env.SAGE_DISPATCH_PROBE = '1'
  const providers = createUnavailableFirstService(null, {
    ...(options.midTurn === undefined
      ? {}
      : { readMidTurnSendState: async () => options.midTurn as never }),
    ...(options.followup === undefined ? {} : { midTurnFollowup: options.followup as never }),
    ...(options.prepare === undefined ? {} : { prepareSessionPrompt: options.prepare as never }),
    protectedEffectPorts: {
      verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: CALLER_CORRELATION } }),
      resolveActiveContext: async () => ({
        state: 'allowed',
        value: {
          scope: 'request',
          callerBindingRef: CALLER_CORRELATION,
          sessionRef: 'session:followup',
          matterRef: MATTER_ID,
          revisionRef: REVISION_ID,
          generation: '1',
        },
      }),
      matchCandidate: async () => ({ state: 'allowed', value: { candidateRef: 'candidate:followup' } }),
      resolveIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' } }),
    },
  })
  try {
    const response = await handleSageServiceRequest(new Request('dsh-app://app/.sage/session/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        matterRef: MATTER_ID,
        workspaceRoot: '/w',
        text: '追加一句',
        ...(options.mode === undefined ? {} : { mode: options.mode }),
        ...(options.agentPreset === undefined ? {} : { agentPreset: options.agentPreset }),
        ...(options.knowledgeSelection === undefined ? {} : { knowledgeSelection: options.knowledgeSelection }),
      }),
    }), { callerBinding: { correlation: 'caller:session-core' }, providers })
    return await response.json() as Record<string, unknown>
  } finally {
    if (previous === undefined) delete process.env.SAGE_DISPATCH_PROBE
    else process.env.SAGE_DISPATCH_PROBE = previous
  }
}

describe('a mid-turn followup never builds an attempt (ADR-0401 D1)', () => {
  it('dispatch rides the followup port and never reaches prepare', async () => {
    const followup = vi.fn(async () => ({ state: 'accepted' as const, sessionId: 'session:followup', requestId: 'req-1', mode: 'queue' as const }))
    const prepare = vi.fn(async () => ({ state: 'not-needed' as const }))

    const body = await call({ midTurn: { state: 'executing', queueAccepting: true }, followup, prepare })

    expect(body.state).toBe('accepted')
    expect(body.mode).toBe('queue')
    expect(body.requestId).toBe('req-1')
    expect(followup).toHaveBeenCalledWith({ matterRef: MATTER_ID, text: '追加一句', mode: 'queue' })
    // The whole point: no attempt-building chain runs for a followup.
    expect(prepare).not.toHaveBeenCalled()
  })

  it('answers session-queue-full before dispatching when the snapshot is unreadable', async () => {
    const followup = vi.fn()

    const body = await call({ midTurn: { state: 'executing', queueAccepting: false }, followup })

    expect(body).toEqual({ state: 'refused', code: 'session-queue-full' })
    expect(followup).not.toHaveBeenCalled()
  })

  it('keeps the followup refusal code instead of collapsing it', async () => {
    const followup = vi.fn(async () => ({ state: 'refused' as const, code: 'bridge-session-not-found' }))

    const body = await call({ midTurn: { state: 'executing', queueAccepting: true }, followup })

    expect(body).toEqual({ state: 'refused', code: 'bridge-session-not-found' })
  })

  it('names an unreadable channel read rather than inventing executing', async () => {
    const followup = vi.fn()

    const body = await call({ midTurn: { state: 'unavailable', code: 'session-bindings-unreadable' }, followup })

    expect(body).toEqual({ state: 'refused', code: 'session-bindings-unreadable' })
    expect(followup).not.toHaveBeenCalled()
  })

  it('answers its own unknown code when the channel throws (D5: no generic collapse)', async () => {
    const followup = vi.fn(async () => { throw new Error('probe') })

    const body = await call({ midTurn: { state: 'executing', queueAccepting: true }, followup, probe: true })

    expect(body).toEqual({ state: 'unknown', code: 'session-followup-outcome-unknown' })
  })
})

describe('every other send keeps the pre-ADR path', () => {
  it('an idle channel goes to prepare, never to the followup port', async () => {
    const followup = vi.fn()
    const prepare = vi.fn(async () => ({ state: 'refused' as const, code: 'prepare-refused-probe' }))

    const body = await call({ midTurn: { state: 'not-executing' }, followup, prepare })

    expect(prepare).toHaveBeenCalledTimes(1)
    expect(followup).not.toHaveBeenCalled()
    expect(body).toEqual({ state: 'refused', code: 'prepare-refused-probe' })
  })

  it('a steer send rides the same branch and forwards its own mode', async () => {
    const followup = vi.fn(async () => ({
      state: 'accepted' as const,
      sessionId: 'session:followup',
      requestId: 'req-steer-1',
      mode: 'steer' as const,
    }))
    const prepare = vi.fn(async () => ({ state: 'not-needed' as const }))

    const body = await call({ midTurn: { state: 'executing', queueAccepting: true }, followup, prepare, mode: 'steer' })

    // The base owns the difference (agent.steer vs agent.followup); Sage forwards the user's own choice.
    expect(followup).toHaveBeenCalledWith({ matterRef: MATTER_ID, text: '追加一句', mode: 'steer' })
    expect(prepare).not.toHaveBeenCalled()
    expect(body).toEqual({
      state: 'accepted',
      sessionId: 'session:followup',
      requestId: 'req-steer-1',
      mode: 'steer',
    })
  })

  it('forwards agentPreset and knowledgeSelection through midTurnFollowup when present', async () => {
    const followup = vi.fn(async () => ({
      state: 'accepted' as const,
      sessionId: 'session:followup',
      requestId: 'req-steer-kb',
      mode: 'steer' as const,
      agentPreset: 'agt-002',
    }))
    const body = await call({
      midTurn: { state: 'executing', queueAccepting: true },
      followup,
      mode: 'steer',
      agentPreset: 'agt-002',
      knowledgeSelection: { mode: 'explicit_selected', selectedKbIds: ['kb-compliance'] },
    })
    expect(followup).toHaveBeenCalledWith({
      matterRef: MATTER_ID,
      text: '追加一句',
      mode: 'steer',
      agentPreset: 'agt-002',
      knowledgeSelection: { mode: 'explicit_selected', selectedKbIds: ['kb-compliance'], strictFailClosed: true },
    })
    expect(body.agentPreset).toBe('agt-002')
  })

  it('an unwired deployment behaves exactly as before the ADR', async () => {
    const prepare = vi.fn(async () => ({ state: 'refused' as const, code: 'prepare-refused-probe' }))

    const body = await call({ prepare })

    expect(prepare).toHaveBeenCalledTimes(1)
    expect(body).toEqual({ state: 'refused', code: 'prepare-refused-probe' })
  })
})
