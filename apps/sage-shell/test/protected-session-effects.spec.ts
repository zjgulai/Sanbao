import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createSessionCoreIdentityPort } from '../src/main/session/session-core-identity.js'
import { createActiveMatterContext } from '../src/main/matter/active-matter-context.js'
import { resolveSagePaths } from '../src/profile/paths.js'
import type { ServiceProviders } from '../src/appservice/contracts.js'
import type { SessionCoreProtectedEffectIntent } from '../src/appservice/protected-effect-admission.js'

const cleanups: Array<() => void | Promise<void>> = []

afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

/** T05 first cut: a real instance-local policy file plus the read counter the tests assert on. */
async function temporaryAuthority(grants: readonly unknown[]): Promise<{
  readonly wiring: { readonly policyPath: string, readonly readFileBytes: (path: string) => Buffer, readonly now: () => string }
  readonly reads: () => number
}> {
  const container = await mkdtemp(join(tmpdir(), 'sage-session-identity-route-'))
  const home = join(container, 'home')
  await mkdir(home, { recursive: true })
  cleanups.push(() => rm(container, { recursive: true, force: true }))
  const paths = resolveSagePaths({ home, platform: 'darwin', root: join(container, 'Sage') })
  await mkdir(paths.root, { recursive: true })
  await writeFile(paths.organizationPolicyFile, JSON.stringify({
    schemaVersion: 'sage.organization-policy.v1',
    organizationId: 'organization:sage',
    policy: { identity: 'policy:local', version: '1' },
    validFrom: '2026-10-01T00:00:00Z',
    expiresAt: '2027-10-01T00:00:00Z',
    membership: { mode: 'instance-operator', roleRefs: ['role:owner'] },
    grants,
  }), 'utf8')
  let reads = 0
  return {
    wiring: {
      policyPath: paths.organizationPolicyFile,
      readFileBytes: (path: string) => { reads += 1; return readFileSync(path) },
      // Inside the assemble() fixture session's window (2026-10-03T00:00Z–01:00Z), so a denial
      // here can only come from the grant comparison, never from an expired session.
      now: () => '2026-10-03T00:30:00.000Z',
    },
    reads: () => reads,
  }
}

const SESSION_SEND_GRANT = {
  roleRef: 'role:owner',
  operation: 'session.send',
  actionScope: 'session.prompt',
  effectClass: 'external-write',
  requiresDecision: false,
} as const

/** P1-T4: the exact tuples shipped by the fresh-root provisioning sample (ADR-0352 D2). */
const SESSION_CONTROL_GRANTS = [
  {
    roleRef: 'role:owner',
    operation: 'session.stop',
    actionScope: 'session.stop',
    effectClass: 'external-write',
    requiresDecision: false,
  },
  {
    roleRef: 'role:owner',
    operation: 'session.resume',
    actionScope: 'session.resume',
    effectClass: 'local-write',
    requiresDecision: false,
  },
] as const

const vault = {
  status: () => 'signed-out' as const,
  snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
  signOut: () => undefined,
  identitySession: () => null,
}
const adapter = { startLogin: async () => ({ ok: false as const, code: 'probe' }) }
const callerBinding = { correlation: 'caller:session-core' }

const thirdBatchCases = [
  {
    path: '/.sage/session/pending',
    body: { action: 'edit', itemId: 'pending-1', text: 'new pending text' },
    operation: 'session.pending.edit',
    candidate: { kind: 'active-session' },
    payload: { itemId: 'pending-1', text: 'new pending text' },
    envelope: 'pending',
  },
  {
    path: '/.sage/session/pending',
    body: { action: 'remove', itemId: 'pending-2' },
    operation: 'session.pending.remove',
    candidate: { kind: 'active-session' },
    payload: { itemId: 'pending-2' },
    envelope: 'pending',
  },
  {
    path: '/.sage/session/queue',
    body: { action: 'edit', itemId: 'queue-1', text: 'new queue text' },
    operation: 'session.queue.edit',
    candidate: { kind: 'active-session' },
    payload: { itemId: 'queue-1', text: 'new queue text' },
    envelope: 'refused',
  },
  {
    path: '/.sage/session/queue',
    body: { action: 'remove', itemId: 'queue-2' },
    operation: 'session.queue.remove',
    candidate: { kind: 'active-session' },
    payload: { itemId: 'queue-2' },
    envelope: 'refused',
  },
  {
    path: '/.sage/session/clarification-answer',
    body: {
      matterRef: 'matter:active',
      requestId: 'clarification-1',
      answers: [{ questionId: 'question-1', selected: ['answer-1'] }],
    },
    operation: 'session.clarification.answer',
    candidate: { kind: 'matter', matterRef: 'matter:active' },
    payload: {
      requestId: 'clarification-1',
      answers: [{ questionId: 'question-1', selected: ['answer-1'] }],
    },
    envelope: 'refused',
  },
  {
    path: '/.sage/session/edits',
    body: { action: 'save', messageRef: 'message-1', text: 'edited text' },
    operation: 'session.edits.save',
    candidate: { kind: 'active-session' },
    payload: { messageRef: 'message-1', text: 'edited text' },
    envelope: 'refused',
  },
  {
    path: '/.sage/session/edits',
    body: { action: 'resend', editId: 'edit-1', workspaceRoot: '/renderer/must-not-be-authority' },
    operation: 'session.edits.resend',
    candidate: { kind: 'active-session' },
    payload: { editId: 'edit-1' },
    envelope: 'refused',
  },
  {
    path: '/.sage/session/edits',
    body: { action: 'verify', editId: 'edit-2' },
    operation: 'session.edits.verify',
    candidate: { kind: 'active-session' },
    payload: { editId: 'edit-2' },
    envelope: 'refused',
  },
  {
    path: '/.sage/session/plan-mode',
    body: { active: true },
    operation: 'session.plan-mode.switch',
    candidate: { kind: 'active-session' },
    payload: { active: true },
    envelope: 'refused',
  },
  {
    path: '/.sage/session/approval-answer',
    body: { matterRef: 'matter:active', requestId: 'approval-1', outcome: 'allowed-once' },
    operation: 'session.approval.answer',
    candidate: { kind: 'matter', matterRef: 'matter:active' },
    payload: { requestId: 'approval-1', outcome: 'allowed-once' },
    envelope: 'refused',
  },
  {
    path: '/.sage/session/approval-withdraw',
    body: { matterRef: 'matter:active', requestId: 'approval-2' },
    operation: 'session.approval.withdraw',
    candidate: { kind: 'matter', matterRef: 'matter:active' },
    payload: { requestId: 'approval-2' },
    envelope: 'refused',
  },
  {
    path: '/.sage/session/message-flags',
    body: { action: 'flag', kind: 'user-message', ref: 'req-1' },
    operation: 'session.message-flags.flag',
    candidate: { kind: 'active-session' },
    payload: { kind: 'user-message', ref: 'req-1' },
    envelope: 'refused',
  },
  {
    path: '/.sage/session/message-flags',
    body: { action: 'unflag', kind: 'assistant-reply', ref: '3' },
    operation: 'session.message-flags.unflag',
    candidate: { kind: 'active-session' },
    payload: { kind: 'assistant-reply', ref: '3' },
    envelope: 'refused',
  },
] as const

const attachmentUploadCase = {
  path: '/.sage/attachments/upload',
  body: {
    itemId: 'attachment-1',
    matterRef: 'matter:active',
    workspaceRoot: '/renderer/attachment-must-not-be-authority',
  },
  operation: 'session.attachment.upload',
  candidate: { kind: 'matter', matterRef: 'matter:active' },
  payload: { itemId: 'attachment-1' },
} as const

const attachmentCancelCase = {
  path: '/.sage/attachments/cancel',
  body: { itemId: 'attachment-1' },
  operation: 'session.attachment.cancel',
  candidate: { kind: 'active-session' },
  payload: { itemId: 'attachment-1' },
} as const

const attachmentAdoptCase = {
  path: '/.sage/attachments/adopt',
  body: { action: 'open', name: 'pasted.png', bytes: 11 },
  operation: 'attachment.adopt',
  candidate: { kind: 'active-session' },
  payload: { action: 'open' },
} as const

function rawSessionEffectSpies() {
  return {
    pendingUpdate: vi.fn(() => ({ ok: true as const })),
    queueItemUpdate: vi.fn(async () => ({ state: 'ok' as const })),
    sessionClarificationAnswer: vi.fn(async () => ({ state: 'refused' as const, code: 'raw-provider-called' })),
    sessionEditsSave: vi.fn(() => ({ state: 'refused' as const, code: 'raw-provider-called' })),
    sessionEditsResend: vi.fn(async () => ({ state: 'refused' as const, code: 'raw-provider-called' })),
    sessionEditsVerify: vi.fn(async () => ({ state: 'refused' as const, code: 'raw-provider-called' })),
    sessionMessageFlagSet: vi.fn(async () => ({ state: 'refused' as const, code: 'raw-provider-called' })),
    sessionPlanModeSwitch: vi.fn(async () => ({ state: 'refused' as const, code: 'raw-provider-called' })),
    sessionApprovalAnswer: vi.fn(async () => ({ state: 'refused' as const, code: 'raw-provider-called' })),
    sessionApprovalWithdraw: vi.fn(async () => ({ state: 'refused' as const, code: 'raw-provider-called' })),
    correctionCreate: vi.fn(async () => ({ state: 'refused' as const, code: 'raw-provider-called' })),
    attachmentsUpload: vi.fn(async () => ({ state: 'refused' as const, code: 'raw-provider-called' })),
    attachmentsCancel: vi.fn(async () => ({ state: 'refused' as const, code: 'raw-provider-called' })),
    attachmentsAdopt: vi.fn(async () => ({ state: 'refused' as const, code: 'raw-provider-called' })),
  }
}

function activeContext() {
  const context = createActiveMatterContext()
  expect(context.activate({
    expectedContextGeneration: 0,
    next: {
      actorScopeRef: 'actor:local',
      matterId: 'matter:active',
      revisionId: 'revision:active.1',
      workspaceRef: 'workspace:active',
      trustedWorkspaceRoot: '/trusted/workspace',
      sessionRef: 'session:active',
      frameGeneration: 7,
    },
  }).ok).toBe(true)
  return context
}

function assemble(options: {
  readonly active: boolean
  readonly frameGeneration?: number
  readonly frameSequence?: readonly number[]
  readonly identity?: 'matching' | 'missing' | 'drift'
  readonly revision?: 'current' | 'stale' | 'unavailable'
  readonly defaultWorkspace?: 'matching' | 'drift' | 'unavailable'
  readonly workspace?: 'matching' | 'drift' | 'unavailable'
  readonly authority?: { readonly policyPath: string, readonly readFileBytes: (path: string) => Buffer, readonly now: () => string }
}) {
  let frameRead = 0
  const sessionSend = vi.fn(async () => ({ state: 'accepted' as const, sessionId: 's', requestId: 'r', mode: 'queue' as const }))
  const sessionStop = vi.fn(async () => ({ state: 'stopped' as const, paused: true, drained: [], consumed: [], dispatched: [], code: null }))
  const sessionResume = vi.fn(async () => ({ state: 'resumed' as const, paused: false, drained: [], consumed: [], dispatched: [], code: null }))
  const rawEffects = rawSessionEffectSpies()
  const activeVault = {
    ...vault,
    identitySession: () => options.identity === 'missing'
      ? null
      : {
          sessionRef: options.identity === 'drift' ? 'session:other' : 'session:active',
          identityHandle: 'actor:local',
          issuer: 'https://issuer.invalid',
          authenticatedAt: '2026-10-03T00:00:00.000Z',
          expiresAt: '2026-10-03T01:00:00.000Z',
        },
  }
  const providers = createSageAppServiceProviders({
    viewState: null,
    vault: activeVault as never,
    adapter: adapter as never,
    callerBinding,
    activeMatterContext: options.active ? activeContext() : createActiveMatterContext(),
    framePolicySnapshot: () => ({
      generation: options.frameSequence?.[Math.min(frameRead++, options.frameSequence.length - 1)]
        ?? options.frameGeneration
        ?? 7,
      ready: true,
      contaminated: false,
      contaminationReasons: [],
    }),
    matterRehydrate: (() => options.revision === 'unavailable'
      ? undefined
      : options.revision === 'stale'
        ? { denied: 'stale-revision' as const }
        : { matter: {} as never, current: true }) as never,
    matterLinks: () => options.defaultWorkspace === 'unavailable'
      ? { state: 'unavailable', links: [], trail: [] }
      : {
          state: 'read',
          links: [{
            matterRef: 'matter:active',
            workspaceRef: options.defaultWorkspace === 'drift' ? 'workspace:other' : 'workspace:active',
            workspacePath: '/trusted/workspace',
            linkedAt: '2026-10-03T00:00:00.000Z',
            isDefault: true,
          }],
          trail: [],
        },
    workspaceList: async () => options.workspace === 'unavailable'
      ? {
          source: 'workspace-follow', state: 'unavailable', reason: 'not-read', entries: [], order: [],
          archivedSessions: 0, frames: 0, unapplied: 0,
        }
      : {
          source: 'workspace-follow', state: 'read', reason: null,
          entries: [{
            workspaceId: 'workspace:active',
            path: options.workspace === 'drift' ? '/trusted/other' : '/trusted/workspace',
            title: 'Workspace', sessionCount: 0,
            createdAt: '2026-10-03T00:00:00.000Z',
            updatedAt: '2026-10-03T00:00:00.000Z',
          }],
          order: ['workspace:active'], archivedSessions: 0, frames: 1, unapplied: 0,
        },
    sessionSend,
    sessionStop,
    sessionResume,
    ...rawEffects,
    ...(options.authority === undefined ? {} : { authority: options.authority }),
  })
  return { providers, sessionSend, sessionStop, sessionResume, rawEffects }
}

function expectRawEffectsUntouched(rawEffects: ReturnType<typeof rawSessionEffectSpies>) {
  for (const provider of Object.values(rawEffects)) expect(provider).not.toHaveBeenCalled()
}

function assembleOperationRecorder() {
  const observed: SessionCoreProtectedEffectIntent[] = []
  const rawEffects = rawSessionEffectSpies()
  const providers = createUnavailableFirstService(null, {
    ...rawEffects,
    protectedEffectCorrelation: () => 'correlation:recorded',
    protectedEffectPorts: {
      verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: callerBinding.correlation } }),
      resolveActiveContext: async () => ({
        state: 'allowed',
        value: {
          scope: 'request',
          callerBindingRef: callerBinding.correlation,
          sessionRef: 'session:active',
          matterRef: 'matter:active',
          revisionRef: 'revision:active.1',
          generation: '1',
        },
      }),
      matchCandidate: async () => ({ state: 'allowed', value: { candidateRef: 'candidate:active' } }),
      resolveIdentityPolicy: async ({ intent }) => {
        observed.push(intent)
        return { state: 'unavailable' }
      },
    },
  })
  return { providers, observed, rawEffects }
}

async function post(providers: ServiceProviders, path: string, body: unknown) {
  return handleSageServiceRequest(new Request(`dsh-app://app${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), { callerBinding, providers })
}

describe('AUTH-02A session-core route admission', () => {
  it('blocks send, stop and resume before the raw provider when there is no active context', async () => {
    const harness = assemble({ active: false })

    expect(await (await post(harness.providers, '/.sage/session/send', {
      matterRef: 'matter:active', workspaceRoot: '/renderer/path', text: 'run',
    })).json()).toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(await (await post(harness.providers, '/.sage/session/stop', {
      matterRef: 'matter:active',
    })).json()).toMatchObject({ state: 'refused', code: 'protected-effect-unavailable', paused: false })
    expect(await (await post(harness.providers, '/.sage/session/resume', {
      matterRef: 'matter:active', workspaceRoot: '/renderer/path',
    })).json()).toMatchObject({ state: 'refused', code: 'protected-effect-unavailable', paused: false })

    expect(harness.sessionSend).not.toHaveBeenCalled()
    expect(harness.sessionStop).not.toHaveBeenCalled()
    expect(harness.sessionResume).not.toHaveBeenCalled()
  })

  it('matches the main-owned context, then remains unavailable at the missing authority ports', async () => {
    const harness = assemble({ active: true })
    const response = await post(harness.providers, '/.sage/session/send', {
      matterRef: 'matter:active', workspaceRoot: '/renderer/path', text: 'run', mode: 'steer',
    })

    expect(await response.json()).toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(harness.sessionSend).not.toHaveBeenCalled()
  })

  it('names candidate and frame drift as stale and still performs zero dispatch', async () => {
    const matterDrift = assemble({ active: true })
    expect(await (await post(matterDrift.providers, '/.sage/session/stop', {
      matterRef: 'matter:other',
    })).json()).toMatchObject({ state: 'refused', code: 'protected-effect-stale' })
    expect(matterDrift.sessionStop).not.toHaveBeenCalled()

    const frameDrift = assemble({ active: true, frameGeneration: 8 })
    expect(await (await post(frameDrift.providers, '/.sage/session/resume', {
      matterRef: 'matter:active', workspaceRoot: '/renderer/path',
    })).json()).toMatchObject({ state: 'refused', code: 'protected-effect-stale' })
    expect(frameDrift.sessionResume).not.toHaveBeenCalled()
  })

  it('rechecks identity, current revision, default link and fresh workspace before admission', async () => {
    const cases = [
      [assemble({ active: true, identity: 'drift' }), 'protected-effect-stale'],
      [assemble({ active: true, identity: 'missing' }), 'protected-effect-unavailable'],
      [assemble({ active: true, revision: 'stale' }), 'protected-effect-stale'],
      [assemble({ active: true, revision: 'unavailable' }), 'protected-effect-unavailable'],
      [assemble({ active: true, defaultWorkspace: 'drift' }), 'protected-effect-stale'],
      [assemble({ active: true, defaultWorkspace: 'unavailable' }), 'protected-effect-unavailable'],
      [assemble({ active: true, workspace: 'drift' }), 'protected-effect-stale'],
      [assemble({ active: true, workspace: 'unavailable' }), 'protected-effect-unavailable'],
    ] as const

    for (const [harness, code] of cases) {
      expect(await (await post(harness.providers, '/.sage/session/send', {
        matterRef: 'matter:active', workspaceRoot: '/renderer/path', text: 'run',
      })).json()).toEqual({ state: 'refused', code })
      expect(harness.sessionSend).not.toHaveBeenCalled()
      expectRawEffectsUntouched(harness.rawEffects)
    }
  })
})

describe('T05 first cut: the session family evaluates the real identity step (ADR-0275)', () => {
  it('runs the real policy evaluation and still stops at the missing target authority', async () => {
    const granted = await temporaryAuthority([SESSION_SEND_GRANT])
    const harness = assemble({ active: true, authority: granted.wiring })

    const response = await post(harness.providers, '/.sage/session/send', {
      matterRef: 'matter:active', workspaceRoot: '/renderer/path', text: 'run',
    })
    // Past identity now, the chain stops at the still-absent target step: same refusal family,
    // still zero dispatch — and the policy file was really read for the evaluation.
    expect(await response.json()).toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(granted.reads()).toBeGreaterThan(0)
    expect(harness.sessionSend).not.toHaveBeenCalled()
  })

  it('names a policy without the exact grant as a denial, never as not-ready', async () => {
    const ungranted = await temporaryAuthority([{ ...SESSION_SEND_GRANT, actionScope: 'session.other' }])
    const harness = assemble({ active: true, authority: ungranted.wiring })

    expect(await (await post(harness.providers, '/.sage/session/send', {
      matterRef: 'matter:active', workspaceRoot: '/renderer/path', text: 'run',
    })).json()).toEqual({ state: 'refused', code: 'protected-effect-denied' })
    expect(ungranted.reads()).toBeGreaterThan(0)
    expect(harness.sessionSend).not.toHaveBeenCalled()
  })

  it('keeps the step absent without the instance authority', async () => {
    const granted = await temporaryAuthority([SESSION_SEND_GRANT])
    const harness = assemble({ active: true })

    expect(await (await post(harness.providers, '/.sage/session/send', {
      matterRef: 'matter:active', workspaceRoot: '/renderer/path', text: 'run',
    })).json()).toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(granted.reads()).toBe(0)
    expect(harness.sessionSend).not.toHaveBeenCalled()
  })

  it('answers not-ready for an unregistered operation before any policy read', async () => {
    const granted = await temporaryAuthority([SESSION_SEND_GRANT])
    const identityPort = createSessionCoreIdentityPort({
      vault: {
        ...vault,
        identitySession: () => ({
          sessionRef: 'session:active',
          identityHandle: 'actor:local',
          issuer: 'https://issuer.invalid',
          authenticatedAt: '2026-10-03T00:00:00.000Z',
          expiresAt: '2026-10-03T01:00:00.000Z',
        }),
      } as never,
      authority: granted.wiring,
    })

    // `session.clarification.withdraw` has no registered entry in ACTION_AUTHORITY_TABLE:
    // a prerequisite, not a denial — and no read.
    const step = await identityPort({
      intent: {
        family: 'session-core',
        requestId: 'req:unregistered',
        operation: 'session.clarification.withdraw',
        candidate: { kind: 'active-session' },
        payload: {},
      },
      correlation: 'corr:unregistered',
      caller: { bindingRef: callerBinding.correlation },
      context: {
        scope: 'request',
        callerBindingRef: callerBinding.correlation,
        sessionRef: 'session:active',
        matterRef: 'matter:active',
        revisionRef: 'revision:active.1',
        generation: '1',
      },
      candidateMatch: { candidateRef: 'candidate:active' },
    })
    expect(step).toEqual({ state: 'unavailable' })
    expect(granted.reads()).toBe(0)
  })

  it('dispatches stop and resume through the channel port once the authority front allows', async () => {
    const granted = await temporaryAuthority(SESSION_CONTROL_GRANTS)
    const harness = assemble({ active: true, authority: granted.wiring })

    expect(await (await post(harness.providers, '/.sage/session/stop', {
      matterRef: 'matter:active',
    })).json()).toEqual({
      state: 'stopped', paused: true, drained: [], consumed: [], dispatched: [], code: null,
    })
    expect(harness.sessionStop).toHaveBeenCalledTimes(1)
    expect(harness.sessionStop).toHaveBeenCalledWith({ matterRef: 'matter:active' })

    expect(await (await post(harness.providers, '/.sage/session/resume', {
      matterRef: 'matter:active', workspaceRoot: '/renderer/path',
    })).json()).toEqual({
      state: 'resumed', paused: false, drained: [], consumed: [], dispatched: [], code: null,
    })
    expect(harness.sessionResume).toHaveBeenCalledTimes(1)
    // The renderer-submitted root above is only a transport hint; the port receives the
    // main-owned default link's path (ADR-0250 / ADR-0370).
    expect(harness.sessionResume).toHaveBeenCalledWith({
      matterRef: 'matter:active', workspaceRoot: '/trusted/workspace',
    })
    expectRawEffectsUntouched(harness.rawEffects)
  })

  it('names an unsettled control outcome and reads the live pause projection when the port throws', async () => {
    const providers = createUnavailableFirstService(null, {
      protectedEffectCorrelation: () => 'correlation:recorded',
      protectedEffectPorts: {
        verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: callerBinding.correlation } }),
        resolveActiveContext: async () => ({
          state: 'allowed',
          value: {
            scope: 'request',
            callerBindingRef: callerBinding.correlation,
            sessionRef: 'session:active',
            matterRef: 'matter:active',
            revisionRef: 'revision:active.1',
            generation: '1',
          },
        }),
        matchCandidate: async () => ({ state: 'allowed', value: { candidateRef: 'candidate:active' } }),
        resolveIdentityPolicy: async () => ({
          state: 'allowed',
          value: { decisionRef: 'decision:recorded', actorScopeRef: 'actor:recorded' },
        }),
      },
      sessionStop: async () => { throw new Error('transport') },
      // stop pauses before it cancels; a transport failure afterwards leaves paused=true durable.
      sessionChannel: async () => ({ paused: true } as never),
    })

    expect(await (await post(providers, '/.sage/session/stop', {
      matterRef: 'matter:active',
    })).json()).toEqual({
      state: 'refused',
      code: 'protected-effect-outcome-unknown',
      paused: true,
      drained: [],
      consumed: [],
      dispatched: [],
    })
  })
})

describe('AUTH-02B session-family admission', () => {
  it('uses stable operation names, active/matter candidates and authority-free payloads', async () => {
    const harness = assembleOperationRecorder()

    for (const item of thirdBatchCases) {
      const response = await post(harness.providers, item.path, item.body)
      expect(await response.json()).toMatchObject(item.envelope === 'pending'
        ? { ok: false, code: 'protected-effect-unavailable' }
        : { state: 'refused', code: 'protected-effect-unavailable' })
    }

    expect(harness.observed).toEqual(thirdBatchCases.map((item) => ({
      family: 'session-core',
      requestId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u),
      operation: item.operation,
      candidate: item.candidate,
      payload: item.payload,
    })))
    expect(JSON.stringify(harness.observed)).not.toContain('/renderer/must-not-be-authority')
    expect(JSON.stringify(harness.observed)).not.toContain('/renderer/correction-must-not-be-authority')
    expectRawEffectsUntouched(harness.rawEffects)
  })

  it('keeps every raw provider at zero calls without an active context or later authority', async () => {
    for (const active of [false, true]) {
      const harness = assemble({ active })
      for (const item of thirdBatchCases) {
        const response = await post(harness.providers, item.path, item.body)
        expect(await response.json()).toMatchObject(item.envelope === 'pending'
          ? { ok: false, code: 'protected-effect-unavailable' }
          : { state: 'refused', code: 'protected-effect-unavailable' })
      }
      expectRawEffectsUntouched(harness.rawEffects)
    }
  })

  it('reports matter candidate and frame drift as stale before every affected raw provider', async () => {
    const candidateDrift = assemble({ active: true })
    for (const item of thirdBatchCases.filter((entry) => entry.candidate.kind === 'matter')) {
      const body = { ...item.body, matterRef: 'matter:other' }
      expect(await (await post(candidateDrift.providers, item.path, body)).json()).toMatchObject({
        state: 'refused',
        code: 'protected-effect-stale',
      })
    }
    expectRawEffectsUntouched(candidateDrift.rawEffects)

    const frameDrift = assemble({ active: true, frameGeneration: 8 })
    for (const item of thirdBatchCases.filter((entry) => entry.candidate.kind === 'active-session')) {
      const response = await post(frameDrift.providers, item.path, item.body)
      expect(await response.json()).toMatchObject(item.envelope === 'pending'
        ? { ok: false, code: 'protected-effect-stale' }
        : { state: 'refused', code: 'protected-effect-stale' })
    }
    expectRawEffectsUntouched(frameDrift.rawEffects)
  })
})

describe('AUTH-02D attachment upload admission', () => {
  it('uses one stable operation and carries only the opaque item clue in its payload', async () => {
    const harness = assembleOperationRecorder()

    expect(await (await post(harness.providers, attachmentUploadCase.path, attachmentUploadCase.body)).json())
      .toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(harness.observed).toEqual([{
      family: 'session-core',
      requestId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u),
      operation: attachmentUploadCase.operation,
      candidate: attachmentUploadCase.candidate,
      payload: attachmentUploadCase.payload,
    }])
    expect(JSON.stringify(harness.observed)).not.toContain(attachmentUploadCase.body.workspaceRoot)
    expect(harness.rawEffects.attachmentsUpload).not.toHaveBeenCalled()
  })

  it('blocks missing context and later missing authority before the raw upload provider', async () => {
    for (const active of [false, true]) {
      const harness = assemble({ active })

      expect(await (await post(harness.providers, attachmentUploadCase.path, attachmentUploadCase.body)).json())
        .toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
      expect(harness.rawEffects.attachmentsUpload).not.toHaveBeenCalled()
    }
  })

  it('reports matter, revision and frame drift as stale without reaching the raw upload provider', async () => {
    const cases = [
      [assemble({ active: true }), { ...attachmentUploadCase.body, matterRef: 'matter:other' }],
      [assemble({ active: true, revision: 'stale' }), attachmentUploadCase.body],
      [assemble({ active: true, frameSequence: [7, 8] }), attachmentUploadCase.body],
    ] as const

    for (const [harness, body] of cases) {
      expect(await (await post(harness.providers, attachmentUploadCase.path, body)).json())
        .toEqual({ state: 'refused', code: 'protected-effect-stale' })
      expect(harness.rawEffects.attachmentsUpload).not.toHaveBeenCalled()
    }
  })

  it('dispatches upload without renderer workspaceRoot once precheck allows', async () => {
    const attachmentsUpload = vi.fn(async () => ({
      state: 'stored' as const,
      item: { itemId: 'attachment-1', name: 'doc.md', bytes: 12, stage: 'stored' as const, sentBytes: null, code: null },
    }))
    const providers = createUnavailableFirstService(null, {
      attachmentsUpload,
      protectedEffectCorrelation: () => 'correlation:attachment-upload',
      protectedEffectPorts: {
        verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: callerBinding.correlation } }),
        resolveActiveContext: async () => ({
          state: 'allowed',
          value: {
            scope: 'request',
            callerBindingRef: callerBinding.correlation,
            sessionRef: 'session:active',
            matterRef: 'matter:active',
            revisionRef: 'revision:active.1',
            generation: '1',
          },
        }),
        matchCandidate: async () => ({ state: 'allowed', value: { candidateRef: 'candidate:active' } }),
        resolveIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' } }),
        resolveTarget: async () => ({ state: 'allowed', value: { targetRef: 'target:1' } }),
        resolveCompatibility: async () => ({ state: 'allowed', value: { evaluationRef: 'evaluation:1', outcome: 'equivalent' } }),
        resolveRegistry: async () => ({ state: 'allowed', value: { mappingRef: 'mapping:1' } }),
        preflight: async () => ({ state: 'allowed', value: { preflightRef: 'preflight:1' } }),
        persist: async () => ({ state: 'allowed', value: { operationRef: 'operation:1', dispatchRef: 'dispatch:1' } }),
      },
    })

    expect(await (await post(providers, attachmentUploadCase.path, attachmentUploadCase.body)).json())
      .toEqual({
        state: 'stored',
        item: { itemId: 'attachment-1', name: 'doc.md', bytes: 12, stage: 'stored', sentBytes: null, code: null },
      })
    expect(attachmentsUpload).toHaveBeenCalledTimes(1)
    expect(attachmentsUpload).toHaveBeenCalledWith({ itemId: 'attachment-1', matterRef: 'matter:active' })
  })
})

describe('AUTH-02E attachment cancel admission', () => {
  it('uses one stable operation, the active session candidate and only the opaque item clue', async () => {
    const harness = assembleOperationRecorder()

    expect(await (await post(harness.providers, attachmentCancelCase.path, attachmentCancelCase.body)).json())
      .toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(harness.observed).toEqual([{
      family: 'session-core',
      requestId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u),
      operation: attachmentCancelCase.operation,
      candidate: attachmentCancelCase.candidate,
      payload: attachmentCancelCase.payload,
    }])
    expect(Object.keys(harness.observed[0]?.payload ?? {})).toEqual(['itemId'])
    expect(harness.rawEffects.attachmentsCancel).not.toHaveBeenCalled()
  })

  it('blocks missing context and later missing authority before the raw cancel provider', async () => {
    for (const active of [false, true]) {
      const harness = assemble({ active })

      expect(await (await post(harness.providers, attachmentCancelCase.path, attachmentCancelCase.body)).json())
        .toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
      expect(harness.rawEffects.attachmentsCancel).not.toHaveBeenCalled()
    }
  })

  it('reports revision and frame drift as stale without reaching the raw cancel provider', async () => {
    const cases = [
      assemble({ active: true, revision: 'stale' }),
      assemble({ active: true, frameSequence: [7, 8] }),
    ] as const

    for (const harness of cases) {
      expect(await (await post(harness.providers, attachmentCancelCase.path, attachmentCancelCase.body)).json())
        .toEqual({ state: 'refused', code: 'protected-effect-stale' })
      expect(harness.rawEffects.attachmentsCancel).not.toHaveBeenCalled()
    }
  })

  it('dispatches cancel once precheck allows', async () => {
    const attachmentsCancel = vi.fn(async () => ({ state: 'cancelled' as const, itemId: 'attachment-1' }))
    const providers = createUnavailableFirstService(null, {
      attachmentsCancel,
      protectedEffectCorrelation: () => 'correlation:attachment-cancel',
      protectedEffectPorts: {
        verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: callerBinding.correlation } }),
        resolveActiveContext: async () => ({
          state: 'allowed',
          value: {
            scope: 'request',
            callerBindingRef: callerBinding.correlation,
            sessionRef: 'session:active',
            matterRef: 'matter:active',
            revisionRef: 'revision:active.1',
            generation: '1',
          },
        }),
        matchCandidate: async () => ({ state: 'allowed', value: { candidateRef: 'candidate:active' } }),
        resolveIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' } }),
        resolveTarget: async () => ({ state: 'allowed', value: { targetRef: 'target:1' } }),
        resolveCompatibility: async () => ({ state: 'allowed', value: { evaluationRef: 'evaluation:1', outcome: 'equivalent' } }),
        resolveRegistry: async () => ({ state: 'allowed', value: { mappingRef: 'mapping:1' } }),
        preflight: async () => ({ state: 'allowed', value: { preflightRef: 'preflight:1' } }),
        persist: async () => ({ state: 'allowed', value: { operationRef: 'operation:1', dispatchRef: 'dispatch:1' } }),
      },
    })

    expect(await (await post(providers, attachmentCancelCase.path, attachmentCancelCase.body)).json())
      .toEqual({ state: 'cancelled', itemId: 'attachment-1' })
    expect(attachmentsCancel).toHaveBeenCalledTimes(1)
    expect(attachmentsCancel).toHaveBeenCalledWith({ itemId: 'attachment-1' })
  })
})

describe('AUTH-02F attachment adopt admission', () => {
  it('uses one stable operation, the active session candidate and only the action in its payload', async () => {
    const harness = assembleOperationRecorder()

    expect(await (await post(harness.providers, attachmentAdoptCase.path, attachmentAdoptCase.body)).json())
      .toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(harness.observed).toEqual([{
      family: 'session-core',
      requestId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u),
      operation: attachmentAdoptCase.operation,
      candidate: attachmentAdoptCase.candidate,
      payload: attachmentAdoptCase.payload,
    }])
    // The file name and byte count are data for the store, never intent payload.
    expect(JSON.stringify(harness.observed)).not.toContain('pasted.png')
    expect(harness.rawEffects.attachmentsAdopt).not.toHaveBeenCalled()
  })

  it('blocks missing context and later missing authority before the raw adopt provider', async () => {
    for (const active of [false, true]) {
      const harness = assemble({ active })

      expect(await (await post(harness.providers, attachmentAdoptCase.path, attachmentAdoptCase.body)).json())
        .toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
      expect(harness.rawEffects.attachmentsAdopt).not.toHaveBeenCalled()
    }
  })

  it('reports revision and frame drift as stale without reaching the raw adopt provider', async () => {
    const cases = [
      assemble({ active: true, revision: 'stale' }),
      assemble({ active: true, frameSequence: [7, 8] }),
    ] as const

    for (const harness of cases) {
      expect(await (await post(harness.providers, attachmentAdoptCase.path, attachmentAdoptCase.body)).json())
        .toEqual({ state: 'refused', code: 'protected-effect-stale' })
      expect(harness.rawEffects.attachmentsAdopt).not.toHaveBeenCalled()
    }
  })

  it('dispatches adopt once precheck allows, request intact', async () => {
    const attachmentsAdopt = vi.fn(async () => ({ state: 'opened' as const, adoptId: 'adopt-1' }))
    const providers = createUnavailableFirstService(null, {
      attachmentsAdopt,
      protectedEffectCorrelation: () => 'correlation:attachment-adopt',
      protectedEffectPorts: {
        verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: callerBinding.correlation } }),
        resolveActiveContext: async () => ({
          state: 'allowed',
          value: {
            scope: 'request',
            callerBindingRef: callerBinding.correlation,
            sessionRef: 'session:active',
            matterRef: 'matter:active',
            revisionRef: 'revision:active.1',
            generation: '1',
          },
        }),
        matchCandidate: async () => ({ state: 'allowed', value: { candidateRef: 'candidate:active' } }),
        resolveIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' } }),
        resolveTarget: async () => ({ state: 'allowed', value: { targetRef: 'target:1' } }),
        resolveCompatibility: async () => ({ state: 'allowed', value: { evaluationRef: 'evaluation:1', outcome: 'equivalent' } }),
        resolveRegistry: async () => ({ state: 'allowed', value: { mappingRef: 'mapping:1' } }),
        preflight: async () => ({ state: 'allowed', value: { preflightRef: 'preflight:1' } }),
        persist: async () => ({ state: 'allowed', value: { operationRef: 'operation:1', dispatchRef: 'dispatch:1' } }),
      },
    })

    expect(await (await post(providers, attachmentAdoptCase.path, attachmentAdoptCase.body)).json())
      .toEqual({ state: 'opened', adoptId: 'adopt-1' })
    expect(attachmentsAdopt).toHaveBeenCalledTimes(1)
    expect(attachmentsAdopt).toHaveBeenCalledWith(attachmentAdoptCase.body)
  })
})

describe('B batch stage 3: the control routes map dispatched receipts 1:1 (ADR-0317 D4)', () => {
  const receipt = {
    requestId: 'approval:1',
    state: 'accepted' as const,
    outcome: 'allowed-once' as const,
    submittedAt: '2026-10-11T12:00:00Z',
    code: null,
    verifyOnly: false,
  }

  /** The full admitted chain with every pre-dispatch step allowed and a stub dispatch that
   *  returns the one detail under test — the route mapping is what these cases pin. */
  function providersWithDispatch(detail: unknown) {
    return createUnavailableFirstService(null, {
      protectedEffectCorrelation: () => 'correlation:stage-3',
      protectedEffectPorts: {
        verifyCaller: async () => ({ state: 'allowed', value: { bindingRef: callerBinding.correlation } }),
        resolveActiveContext: async () => ({
          state: 'allowed',
          value: {
            scope: 'request',
            callerBindingRef: callerBinding.correlation,
            sessionRef: 'session:active',
            matterRef: 'matter:active',
            revisionRef: 'revision:active.1',
            generation: '1',
          },
        }),
        matchCandidate: async () => ({ state: 'allowed', value: { candidateRef: 'candidate:active' } }),
        resolveIdentityPolicy: async () => ({ state: 'allowed', value: { decisionRef: 'decision:1', actorScopeRef: 'actor:1' } }),
        resolveTarget: async () => ({ state: 'allowed', value: { targetRef: 'target:1' } }),
        resolveCompatibility: async () => ({ state: 'allowed', value: { evaluationRef: 'evaluation:1', outcome: 'equivalent' } }),
        resolveRegistry: async () => ({ state: 'allowed', value: { mappingRef: 'mapping:1' } }),
        preflight: async () => ({ state: 'allowed', value: { preflightRef: 'preflight:1' } }),
        persist: async () => ({ state: 'allowed', value: { operationRef: 'operation:1', dispatchRef: 'dispatch:1' } }),
        dispatch: async () => ({ state: 'receipt', receiptRef: 'receipt:stage-3', detail }),
      } as never,
    })
  }

  it('answers recorded with the handler receipt for the approval answer and withdraw', async () => {
    const answered = await post(
      providersWithDispatch({ kind: 'approval-answer-recorded', requestId: 'approval:1', receipt }),
      '/.sage/session/approval-answer',
      { matterRef: 'matter:active', requestId: 'approval:1', outcome: 'allowed-once' },
    )
    expect(await answered.json()).toEqual({ state: 'recorded', receipt })

    const withdrawnReceipt = { ...receipt, outcome: 'withdrawn' as const }
    const withdrawn = await post(
      providersWithDispatch({ kind: 'approval-withdraw-recorded', requestId: 'approval:1', receipt: withdrawnReceipt }),
      '/.sage/session/approval-withdraw',
      { matterRef: 'matter:active', requestId: 'approval:1' },
    )
    expect(await withdrawn.json()).toEqual({ state: 'recorded', receipt: withdrawnReceipt })
  })

  it('answers ok for the pending and queue receipts that name the exact item', async () => {
    const cases = [
      ['/.sage/session/pending', { action: 'edit', itemId: 'pending:1', text: 'new text' }, { kind: 'pending-edited', itemId: 'pending:1' }, { ok: true }],
      ['/.sage/session/pending', { action: 'remove', itemId: 'pending:1' }, { kind: 'pending-removed', itemId: 'pending:1' }, { ok: true }],
      ['/.sage/session/queue', { action: 'edit', itemId: 'queue:1', text: 'new text' }, { kind: 'queue-edited', itemId: 'queue:1' }, { state: 'ok' }],
      ['/.sage/session/queue', { action: 'remove', itemId: 'queue:1' }, { kind: 'queue-removed', itemId: 'queue:1' }, { state: 'ok' }],
    ] as const
    for (const [path, body, detail, expected] of cases) {
      expect(await (await post(providersWithDispatch(detail), path, body)).json(), detail.kind).toEqual(expected)
    }
  })

  it('keeps a dispatched-but-mismatched detail on the conservative unknown path', async () => {
    const mismatch = await post(
      providersWithDispatch({ kind: 'approval-answer-recorded', requestId: 'approval:other', receipt: { ...receipt, requestId: 'approval:other' } }),
      '/.sage/session/approval-answer',
      { matterRef: 'matter:active', requestId: 'approval:1', outcome: 'allowed-once' },
    )
    expect(await mismatch.json()).toEqual({ state: 'refused', code: 'protected-effect-outcome-unknown' })

    const wrongItem = await post(
      providersWithDispatch({ kind: 'pending-edited', itemId: 'pending:other' }),
      '/.sage/session/pending',
      { action: 'edit', itemId: 'pending:1', text: 'new text' },
    )
    expect(await wrongItem.json()).toEqual({ ok: false, code: 'protected-effect-outcome-unknown' })

    const wrongKind = await post(
      providersWithDispatch({ kind: 'queue-edited', itemId: 'queue:1' }),
      '/.sage/session/queue',
      { action: 'remove', itemId: 'queue:1' },
    )
    expect(await wrongKind.json()).toEqual({ state: 'refused', code: 'protected-effect-outcome-unknown' })
  })
})
