import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { resolveSagePaths } from '../src/profile/paths.js'

import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createActiveMatterContext } from '../src/main/matter/active-matter-context.js'
import { createMatterLinkStore } from '../src/main/matter/matter-workspace-links.js'

/**
 * Loop repair (ticket 033): the assembly point in `main/app-service.ts` was silently dropping
 * whole option families — the spreads in `main/index.ts` passed them, TypeScript's spread rules
 * let them through untyped, and the routes answered `unavailable` under the real window while
 * every function-level test (which wires `createUnavailableFirstService` directly) stayed green.
 *
 * This spec drives the PRODUCTION assembly function: each wired family must carry a distinctive
 * fake all the way to its port. If a family stops being declared/forwarded here again, exactly
 * these assertions go red — 知道 ⇒ 拦住.
 */

const vault = { status: () => 'signed-out', snapshot: () => ({ status: 'signed-out', displayName: null }), signOut: () => undefined, identitySession: () => null, refreshMaterial: () => null }
const adapter = { startLogin: async () => ({ ok: false as const, code: 'probe' }) }

function assemble(overrides: Record<string, unknown>) {
  return createSageAppServiceProviders({
    viewState: null,
    vault: vault as never,
    adapter: adapter as never,
    ...overrides,
  })
}

const marker = (code: string) => async () => ({ state: 'refused' as const, code })

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

describe('the production assembly forwards every wired family (ticket 033 repair)', () => {
  it('CTX-01B projects and forwards only the explicit main-owned active-context selection', async () => {
    const context = createActiveMatterContext()
    const selectActiveMatter = vi.fn(async (request: { readonly matterId: string; readonly expectedContextGeneration: number }) => ({
      state: 'refused' as const,
      code: 'active-context-unavailable' as const,
      retryable: true,
    }))
    const signOut = vi.fn()
    const service = assemble({
      activeMatterContext: context,
      selectActiveMatter,
      vault: { ...vault, signOut },
      callerBinding: { correlation: 'wiring-caller' },
      framePolicySnapshot: () => ({ generation: 4, ready: true, contaminated: false, contaminationReasons: [] }),
    })

    expect((await (await service.readState()).json() as { activeContext: unknown }).activeContext)
      .toEqual({ state: 'inactive', contextGeneration: 0 })
    expect(await (await service.selectActiveMatter({
      matterId: 'matter:chosen',
      expectedContextGeneration: 0,
    })).json()).toMatchObject({
      state: 'refused',
      code: 'active-context-unavailable',
    })
    expect(selectActiveMatter).toHaveBeenCalledTimes(1)
    expect(selectActiveMatter).toHaveBeenCalledWith({ matterId: 'matter:chosen', expectedContextGeneration: 0 })

    expect(context.activate({
      expectedContextGeneration: 0,
      next: {
        actorScopeRef: 'actor:local',
        matterId: 'matter:chosen',
        revisionId: 'revision:1',
        workspaceRef: 'workspace:1',
        trustedWorkspaceRoot: '/trusted/workspace',
        sessionRef: 'session:1',
        frameGeneration: 4,
      },
    }).ok).toBe(true)
    await service.logout()
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(context.snapshot()).toBeNull()
    expect(context.contextGeneration()).toBe(2)
  })

  it('revokes the refresh token on logout and still signs out when revocation is refused', async () => {
    const signOut = vi.fn()
    const revokeRefreshToken = vi.fn(async () => ({ ok: false as const, code: 'revocation-unavailable' as const }))
    const service = assemble({
      vault: { ...vault, signOut, refreshMaterial: () => ({ refreshToken: 'rt-logout' }) },
      adapter: { ...adapter, revokeRefreshToken },
      callerBinding: { correlation: 'wiring-caller-2' },
      framePolicySnapshot: () => ({ generation: 1, ready: true, contaminated: false, contaminationReasons: [] }),
    })
    const response = await service.logout()
    expect(revokeRefreshToken).toHaveBeenCalledWith('rt-logout')
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(await response.json()).toMatchObject({ auth: 'signed-out' })
  })

  it('artifacts: status, observe, open, close, retry and fullscreen reach their ports', async () => {
    const service = assemble({
      artifacts: () => ({ state: 'read', cards: [], preview: { state: 'closed' } }),
      artifactsObserve: marker('m-artifacts-observe'),
      artifactOpen: marker('m-artifact-open'),
      artifactClose: marker('m-artifact-close'),
      artifactRetry: marker('m-artifact-retry'),
      artifactFullscreen: () => ({ state: 'refused', code: 'm-artifact-fullscreen' }),
    })
    const state = await (await service.readState()).json() as { artifacts: { state: string } }
    expect(state.artifacts.state).toBe('read')
    expect(await (await service.observeArtifacts({ matterRef: 'm', workspaceRoot: '/w' })).json()).toMatchObject({ code: 'm-artifacts-observe' })
    expect(await (await service.openArtifact({ artifactId: 'a' })).json()).toMatchObject({ code: 'm-artifact-open' })
    expect(await (await service.closeArtifact()).json()).toMatchObject({ code: 'm-artifact-close' })
    expect(await (await service.retryArtifact()).json()).toMatchObject({ code: 'm-artifact-retry' })
    expect(await (await service.fullscreenArtifact({ on: true })).json()).toMatchObject({ code: 'm-artifact-fullscreen' })
  })

  it('attachments: status and pick remain wired while upload and cancel cannot bypass admission', async () => {
    const upload = vi.fn(marker('m-attach-upload'))
    const cancel = vi.fn(async () => ({ state: 'cancelled' as const, itemId: 'm-attach-cancel' }))
    const service = assemble({
      attachments: () => ({ state: 'read', items: [] }),
      attachmentsPick: async () => ({ state: 'picked', item: { itemId: 'm-attach-pick', name: 'f', path: '/p', bytes: 1 } }),
      attachmentsUpload: upload,
      attachmentsCancel: cancel,
    })
    const state = await (await service.readState()).json() as { attachments: { state: string } }
    expect(state.attachments.state).toBe('read')
    expect(await (await service.pickAttachments()).json()).toMatchObject({ item: { itemId: 'm-attach-pick' } })
    expect(await (await service.uploadAttachment({ itemId: 'i', matterRef: 'm', workspaceRoot: '/w' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(upload).not.toHaveBeenCalled()
    expect(await (await service.cancelAttachment({ itemId: 'i' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(cancel).not.toHaveBeenCalled()
  })

  it('search and matterList reach their ports; side chats cannot bypass admission', async () => {
    const create = vi.fn(marker('m-side-create'))
    const send = vi.fn(marker('m-side-send'))
    const read = vi.fn(marker('m-side-read'))
    const ret = vi.fn(marker('m-side-return'))
    const service = assemble({
      search: marker('m-search'),
      matterList: () => ({ state: 'read', code: null, items: [], counts: { action: 0, inProgress: 0, acceptance: 0 } }),
      sideChats: () => ({ state: 'read', code: null, items: [] }),
      sideChatCreate: create,
      sideChatSend: send,
      sideChatRead: read,
      sideChatReturn: ret,
    })
    expect(await (await service.search({ query: 'q' })).json()).toMatchObject({ code: 'm-search' })
    const state = await (await service.readState()).json() as { matterList: { state: string }, sideChats: { state: string } }
    expect(state.matterList.state).toBe('read')
    expect(state.sideChats.state).toBe('read')
    // Ticket 024's four commands ride the session-core admission. None is registered in
    // ACTION_AUTHORITY_TABLE, so each answers before its port runs — the same unavailable-first
    // shape the attachment siblings have. The ports must stay uncalled.
    expect(await (await service.createSideChat({ matterRef: 'm' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(await (await service.sendSideChat({ sideChatId: 's', text: 't' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(await (await service.readSideChat({ sideChatId: 's' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(await (await service.returnSideChat({ sideChatId: 's', text: 't' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(create).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
    expect(ret).not.toHaveBeenCalled()
  })

  it('ADR-0389: the side-chat owner resolver sits inside the admission chain, not beside it', async () => {
    // The wire answer alone cannot distinguish "resolver said no" from "resolver never ran", so
    // this pins both halves: with a full front the candidate step consults the resolver, and the
    // create command's matter candidate produces an observable refusal when it disagrees.
    const container = await mkdtemp(join(tmpdir(), 'sage-side-scope-wiring-'))
    cleanups.push(() => rm(container, { recursive: true, force: true }))
    const home = join(container, 'home')
    await mkdir(home, { recursive: true })
    const paths = resolveSagePaths({ home, platform: 'darwin', root: join(container, 'Sage') })
    await mkdir(paths.root, { recursive: true })
    await writeFile(paths.organizationPolicyFile, JSON.stringify({
      schemaVersion: 'sage.organization-policy.v1',
      organizationId: 'organization:sage',
      policy: { identity: 'policy:local', version: '1' },
      validFrom: '2026-10-01T00:00:00Z',
      expiresAt: '2027-10-01T00:00:00Z',
      membership: { mode: 'instance-operator', roleRefs: ['role:owner'] },
      grants: [],
    }), 'utf8')
    const context = createActiveMatterContext()
    expect(context.activate({
      expectedContextGeneration: 0,
      next: {
        actorScopeRef: 'actor:local',
        matterId: 'm-1',
        revisionId: 'revision:1',
        workspaceRef: 'w-1',
        trustedWorkspaceRoot: '/workspace',
        sessionRef: 'session:scope-1',
        frameGeneration: 7,
      },
    }).ok).toBe(true)

    const scope = vi.fn((sideChatId: string) => (sideChatId === 'sc-mine' ? { matterRef: 'm-1' } : undefined))
    const front = {
      callerBinding: { correlation: 'caller-scope' },
      activeMatterContext: context,
      framePolicySnapshot: () => ({ generation: 7, ready: true, contaminated: false, contaminationReasons: [] }),
      matterRehydrate: (() => ({ matter: {} as never, current: true })) as never,
      matterLinks: () => ({
        state: 'read',
        links: [{ matterRef: 'm-1', workspaceRef: 'w-1', workspacePath: '/workspace', linkedAt: 't', isDefault: true }],
        trail: [],
      }),
      workspaceList: async () => ({
        source: 'workspace-follow', state: 'read', reason: null,
        entries: [{ workspaceId: 'w-1', path: '/workspace', title: 'W', sessionCount: 0, createdAt: 't', updatedAt: 't' }],
        order: ['w-1'], archivedSessions: 0, frames: 1, unapplied: 0,
      }),
      vault: {
        ...vault,
        identitySession: () => ({
          sessionRef: 'session:scope-1',
          identityHandle: 'actor:local',
          issuer: 'https://issuer.invalid',
          authenticatedAt: '2026-10-03T00:00:00.000Z',
          expiresAt: '2026-10-03T01:00:00.000Z',
        }),
      },
      authority: {
        policyPath: paths.organizationPolicyFile,
        readFileBytes: (path: string) => readFileSync(path),
        now: () => '2026-10-03T00:30:00.000Z',
      },
      sideChatScope: scope,
      sideChats: () => ({ state: 'read' as const, code: null, items: [] }),
    }

    // With the full front the command reaches the candidate step, which asks the resolver, and
    // then reaches step 4 (identity-policy), which answers denied under the empty grants list.
    const wired = assemble(front)
    expect(await (await wired.readSideChat({ sideChatId: 'sc-mine' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-denied' })
    expect(scope).toHaveBeenCalledWith('sc-mine')

    // create carries a matter candidate, so a disagreement is visible on the wire: the kernel
    // marks it stale before any identity read. The matching matter gets past that step instead.
    expect(await (await wired.createSideChat({ matterRef: 'm-other' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-stale' })
    expect(await (await wired.createSideChat({ matterRef: 'm-1' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-denied' })

    // Contrast: without an active context the chain stops before the candidate step, so the
    // resolver must stay untouched. That is what makes the call above evidence of the wiring.
    scope.mockClear()
    const unwired = assemble({ ...front, activeMatterContext: undefined })
    expect(await (await unwired.readSideChat({ sideChatId: 'sc-mine' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(scope).not.toHaveBeenCalled()
  })

  it('ticket 033 entries: the external-link port and the tool-results slot reach the service', async () => {
    const service = assemble({
      externalLinkOpen: async () => ({ state: 'opened', target: { scheme: 'https', host: 'example.com' } }),
      toolResults: () => ({ state: 'read', results: [] }),
    })
    expect(await (await service.openExternalLink({ url: 'https://example.com/x' })).json()).toMatchObject({ state: 'opened', target: { host: 'example.com' } })
    const state = await (await service.readState()).json() as { toolResults: { state: string } }
    expect(state.toolResults.state).toBe('read')
    // Unwired stays honest: the fallbacks are explicit, never pretend data.
    const bare = assemble({})
    expect(await (await bare.openArtifact({ artifactId: 'a' })).json()).toMatchObject({ code: 'artifact-preview-unavailable' })
    expect((await (await bare.readState()).json() as { toolResults: { state: string, reason: string } }).toolResults)
      .toMatchObject({ state: 'unavailable', reason: 'tool-results-provider-unavailable' })
  })

  it('ADR-0314 review: toolResults reads the fold THIS request refreshed (evaluated after sessionChannel)', async () => {
    let stash = 'previous-poll'
    const service = assemble({
      sessionChannel: async () => {
        stash = 'this-request'
        return {
          state: 'unavailable' as const, sessionId: null, execution: 'idle' as const, lastTurnEnd: null, lastTurnEndEdge: null,
          turnProcess: { durationMs: null, endedAt: null, iterations: null, fileWrites: [] }, contextUsage: null,
          reply: { text: null, endKind: null, failed: false, actions: [] }, transcript: [], reconciled: false, streamBroken: false,
          code: null, records: 0, unapplied: 0, paused: false, pending: [], queue: { state: 'unavailable' as const, occurrences: [] },
        }
      },
      toolResults: () => ({ state: 'unavailable' as const, reason: stash }),
    })
    const state = await (await service.readState()).json() as { toolResults: { state: string, reason: string } }
    expect(state.toolResults).toMatchObject({ state: 'unavailable', reason: 'this-request' })
  })

  it('ticket 038: the input-selections slot and its select/clear reach the service', async () => {
    const service = assemble({
      inputSelections: async () => ({ state: 'read', skills: [{ name: 'm-skill', description: null, source: 'user', provider: 'p', userInvocable: true, modelInvocable: true }], skillsNote: null, plugins: [], pluginsNote: null, selected: [], code: null, at: 't' }),
      inputSelectionsSelect: () => ({ state: 'selected', selected: [{ kind: 'skill', ref: 'm-select' }] }),
      inputSelectionsClear: () => ({ state: 'cleared', selected: [] }),
    })
    const state = await (await service.readState()).json() as { inputSelections: { skills: Array<{ name: string }> } }
    expect(state.inputSelections.skills[0]?.name).toBe('m-skill')
    expect(await (await service.inputSelectionsSelect({ action: 'select', kind: 'skill', ref: 'x' })).json()).toMatchObject({ selected: [{ kind: 'skill', ref: 'm-select' }] })
    expect(await (await service.inputSelectionsClear({ action: 'clear', kind: 'skill' })).json()).toEqual({ state: 'cleared', selected: [] })
    const bare = assemble({})
    expect(await (await bare.inputSelectionsSelect({ action: 'select', kind: 'skill', ref: 'x' })).json()).toMatchObject({ code: 'input-selections-unavailable' })
    expect(await (await bare.inputSelectionsClear({ action: 'clear', kind: 'skill' })).json()).toMatchObject({ code: 'input-selections-unavailable' })
  })

  it('ticket 036/AUTH-02B: the edits read reaches the service while writes cannot bypass admission', async () => {
    const save = vi.fn(() => ({ state: 'refused' as const, code: 'raw-edit-save' }))
    const resend = vi.fn(async () => ({ state: 'refused' as const, code: 'raw-edit-resend' }))
    const verify = vi.fn(async () => ({ state: 'refused' as const, code: 'raw-edit-verify' }))
    const service = assemble({
      sessionEdits: () => ({ state: 'read', records: [{ editId: 'e-1', messageRef: 'r-1', originalText: 'm-edit', activeVersion: 1, versions: [] }], code: null, at: 't' }),
      sessionEditsSave: save,
      sessionEditsResend: resend,
      sessionEditsVerify: verify,
    })
    const state = await (await service.readState()).json() as { sessionEdits: { records: Array<{ originalText: string }> } }
    expect(state.sessionEdits.records[0]?.originalText).toBe('m-edit')
    expect(await (await service.sessionEditsSave({ action: 'save', messageRef: 'r-1', text: 't' })).json()).toMatchObject({ code: 'protected-effect-unavailable' })
    expect(await (await service.sessionEditsResend({ action: 'resend', editId: 'e-1' })).json()).toMatchObject({ code: 'protected-effect-unavailable' })
    expect(await (await service.sessionEditsVerify({ action: 'verify', editId: 'e-1' })).json()).toMatchObject({ code: 'protected-effect-unavailable' })
    expect(save).not.toHaveBeenCalled()
    expect(resend).not.toHaveBeenCalled()
    expect(verify).not.toHaveBeenCalled()
    const bare = assemble({})
    expect(await (await bare.sessionEditsSave({ action: 'save', messageRef: 'r-1', text: 't' })).json()).toMatchObject({ code: 'protected-effect-unavailable' })
    expect(await (await bare.sessionEditsResend({ action: 'resend', editId: 'e-1' })).json()).toMatchObject({ code: 'protected-effect-unavailable' })
    expect(await (await bare.sessionEditsVerify({ action: 'verify', editId: 'e-1' })).json()).toMatchObject({ code: 'protected-effect-unavailable' })
  })

  it('ticket 035: the anchors slot and its two reads reach the service', async () => {
    const service = assemble({
      sessionAnchors: () => ({ state: 'read', anchors: [{ runSeq: 10, turn: 2, promptPreview: 'm-anchor' }], located: null, code: null, at: 't' }),
      sessionAnchorsRead: async () => ({ state: 'read', anchors: [] }),
      sessionAnchorLocate: async () => ({ state: 'missing', runSeq: 9, code: 'm-anchor-locate' }),
    })
    const state = await (await service.readState()).json() as { sessionAnchors: { anchors: Array<{ promptPreview: string }> } }
    expect(state.sessionAnchors.anchors[0]?.promptPreview).toBe('m-anchor')
    expect(await (await service.sessionAnchorsRead({ action: 'read' })).json()).toEqual({ state: 'read', anchors: [] })
    expect(await (await service.sessionAnchorLocate({ action: 'locate', runSeq: 9 })).json()).toMatchObject({ code: 'm-anchor-locate' })
    const bare = assemble({})
    expect(await (await bare.sessionAnchorsRead({ action: 'read' })).json()).toMatchObject({ code: 'session-anchors-unavailable' })
    expect(await (await bare.sessionAnchorLocate({ action: 'locate', runSeq: 9 })).json()).toMatchObject({ code: 'session-anchors-unavailable' })
  })

  it('ticket 034/AUTH-02B: clarification reads remain wired while answers cannot bypass admission', async () => {
    const answer = vi.fn(async () => ({ state: 'refused' as const, code: 'raw-clarification-answer' }))
    const service = assemble({
      sessionClarifications: async () => ({ state: 'read', pending: [], deferred: [], receipts: [], code: null, at: 't' }),
      sessionClarificationAnswer: answer,
    })
    const state = await (await service.readState()).json() as { sessionClarifications: { state: string } }
    expect(state.sessionClarifications.state).toBe('read')
    expect(await (await service.sessionClarificationAnswer({ matterRef: 'm', requestId: 'q-1', answers: [] })).json())
      .toMatchObject({ code: 'protected-effect-unavailable' })
    expect(answer).not.toHaveBeenCalled()
    const bare = assemble({})
    expect(await (await bare.sessionClarificationAnswer({ matterRef: 'm', requestId: 'q-1', answers: [] })).json())
      .toMatchObject({ code: 'protected-effect-unavailable' })
  })

  it('ticket 039/AUTH-02B: plan-mode reads remain wired while switching cannot bypass admission', async () => {
    const switchMode = vi.fn(async () => ({
      state: 'settled' as const, outcome: 'queued' as const, family: 'pending' as const,
      view: { active: false, pending: true }, viewCode: null, at: 'raw-switch',
    }))
    const service = assemble({
      sessionPlanMode: async () => ({ state: 'read', reason: null, active: false, pending: true }),
      sessionPlanModeSwitch: switchMode,
    })
    const state = await (await service.readState()).json() as { sessionPlanMode: { state: string, pending: boolean } }
    expect(state.sessionPlanMode).toMatchObject({ state: 'read', pending: true })
    expect(await (await service.sessionPlanModeSwitch({ active: true })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(switchMode).not.toHaveBeenCalled()
    const bare = assemble({})
    expect(await (await bare.sessionPlanModeSwitch({ active: true })).json())
      .toMatchObject({ code: 'protected-effect-unavailable' })
  })

  it('ticket 041/AUTH-02B: approval reads remain wired while decisions cannot bypass admission', async () => {
    const answer = vi.fn(async () => ({ state: 'recorded' as const, receipt: { requestId: 'r-1', state: 'accepted' as const, outcome: 'allowed-once' as const, submittedAt: 't', code: null } }))
    const withdraw = vi.fn(async () => ({ state: 'refused' as const, code: 'raw-withdraw' }))
    const service = assemble({
      sessionApprovals: async () => ({ state: 'read', pending: [{ requestId: 'r-1', toolName: 'm-tool', callId: null, reason: null, withdrawable: true, raisedAt: 't' }], lapsed: [], receipts: [], code: null, at: null }),
      sessionApprovalAnswer: answer,
      sessionApprovalWithdraw: withdraw,
    })
    const state = await (await service.readState()).json() as { sessionApprovals: { state: string, pending: Array<{ toolName: string }> } }
    expect(state.sessionApprovals).toMatchObject({ state: 'read', pending: [{ toolName: 'm-tool' }] })
    expect(await (await service.sessionApprovalAnswer({ matterRef: 'm', requestId: 'r-1', outcome: 'allowed-once' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(await (await service.sessionApprovalWithdraw({ matterRef: 'm', requestId: 'r-1' })).json())
      .toMatchObject({ code: 'protected-effect-unavailable' })
    expect(answer).not.toHaveBeenCalled()
    expect(withdraw).not.toHaveBeenCalled()
    const bare = assemble({})
    expect(await (await bare.sessionApprovalAnswer({ matterRef: 'm', requestId: 'r-1', outcome: 'rejected' })).json())
      .toMatchObject({ code: 'protected-effect-unavailable' })
    expect(await (await bare.sessionApprovalWithdraw({ matterRef: 'm', requestId: 'r-1' })).json())
      .toMatchObject({ code: 'protected-effect-unavailable' })
  })

  it('ticket 048: the feedback ports reach the service, unwired stays honest', async () => {
    const service = assemble({
      feedback: () => ({ state: 'read', receipts: [{ state: 'accepted', requestId: 'fb-1', at: 't', code: null }] }),
      feedbackSubmit: async () => ({ state: 'accepted', requestId: 'fb-2', at: 't', code: null }),
      feedbackVerify: async () => ({ state: 'unknown', requestId: 'fb-2', at: 't', code: 'x' }),
    })
    const state = await (await service.readState()).json() as { feedback: { receipts: Array<{ requestId: string }> } }
    expect(state.feedback.receipts[0]?.requestId).toBe('fb-1')
    expect(await (await service.feedbackSubmit({ action: 'submit', text: 'x' })).json()).toMatchObject({ state: 'accepted', requestId: 'fb-2' })
    expect(await (await service.feedbackVerify({ action: 'verify', requestId: 'fb-2' })).json()).toMatchObject({ state: 'unknown' })
    const bare = assemble({})
    expect(await (await bare.feedbackSubmit({ action: 'submit', text: 'x' })).json()).toMatchObject({ code: 'feedback-sink-unavailable' })
    expect(await (await bare.feedbackVerify({ action: 'verify', requestId: 'fb-2' })).json()).toMatchObject({ code: 'feedback-sink-unavailable' })
  })

  it('refuses matter links before the raw provider without caller or organization policy', async () => {
    // OFF-3 repair: the spy rides the CURRENT raw write port (`matterLinkAdmission.write`). The
    // earlier `matterLinkApply` option no longer exists in the assembly, which had made the
    // "was not called" assertions vacuous — a spy on nothing could never go red.
    const apply = vi.fn(() => ({ state: 'read' as const, links: [], trail: [] }))
    const withoutCaller = assemble({ matterLinkAdmission: { write: apply } })
    const requested = { action: 'link' as const, matterRef: 'matter:1', workspaceRef: 'ws-1' }
    expect(await (await withoutCaller.linkWorkspace(requested)).json()).toMatchObject({ state: 'unavailable' })
    expect(apply).not.toHaveBeenCalled()
    const withoutAuthority = assemble({ matterLinkAdmission: { write: apply }, callerBinding: { correlation: 'caller-1' } })
    expect(await (await withoutAuthority.linkWorkspace(requested)).json()).toMatchObject({ state: 'unavailable' })
    expect(apply).not.toHaveBeenCalled()
  })

  it('does not promote a raw link store into a command without the main-owned admission ports', async () => {
    const write = vi.fn(() => ({ state: 'read' as const, links: [], trail: [] }))
    const service = assemble({ matterLinkAdmission: { write }, callerBinding: { correlation: 'caller-1' } })
    expect(await (await service.linkWorkspace({ action: 'link', matterRef: 'matter:one', workspaceRef: 'ws-one' })).json())
      .toMatchObject({ state: 'unavailable', code: 'matter-link-unavailable' })
    expect(write).not.toHaveBeenCalled()
  })

  type LinkOutcomeShape = {
    readonly state: string
    readonly links: readonly { readonly matterRef: string, readonly workspaceRef: string, readonly workspacePath: string, readonly isDefault: boolean }[]
    readonly trail: readonly { readonly action: string, readonly matterRef: string, readonly workspaceRef?: string }[]
  }

  it('OFF-3: link, set-default and clear-default ride the real combined assembly before selection', async () => {
    // The first link may precede active matter selection (matter-link-admission). This drives the
    // REAL createSageAppServiceProviders with the whole governance front on one side and the
    // caller-supplied admission ports over the REAL Sage-owned link store on the other:
    // link → set-default → clear-default must each reach the synchronous write and come back as the
    // fold. If the assembly drops any of these families again (ticket-033 style), exactly these
    // assertions go red.
    const container = await mkdtemp(join(tmpdir(), 'sage-link-wiring-'))
    cleanups.push(() => rm(container, { recursive: true, force: true }))
    const home = join(container, 'home')
    await mkdir(home, { recursive: true })
    const paths = resolveSagePaths({ home, platform: 'darwin', root: join(container, 'Sage') })
    await mkdir(paths.root, { recursive: true })
    await writeFile(paths.organizationPolicyFile, JSON.stringify({
      schemaVersion: 'sage.organization-policy.v1',
      organizationId: 'organization:sage',
      policy: { identity: 'policy:local', version: '1' },
      validFrom: '2026-10-01T00:00:00Z',
      expiresAt: '2027-10-01T00:00:00Z',
      membership: { mode: 'instance-operator', roleRefs: ['role:owner'] },
      grants: ['add', 'remove', 'default.set', 'default.clear'].map((suffix) => ({
        roleRef: 'role:owner',
        operation: `matter.link.${suffix}`,
        actionScope: 'matter.link',
        effectClass: 'local-write',
        requiresDecision: false,
      })),
    }), 'utf8')

    const context = createActiveMatterContext()
    let nextId = 0
    const store = createMatterLinkStore({
      linksDir: join(container, 'links'),
      now: () => '2026-10-15T00:00:00.000Z',
      nextId: () => String(++nextId),
    })
    // The write port mirrors main's adapter over the real store (minus the active-context family,
    // which this test keeps inactive on purpose).
    const write = vi.fn((effect: {
      readonly operation: 'matter.link.add' | 'matter.link.remove' | 'matter.link.default.set' | 'matter.link.default.clear'
      readonly matterRef: string
      readonly workspaceRef?: string
      readonly workspacePath?: string
      readonly actorRef: string
    }) => {
      if (effect.operation === 'matter.link.default.clear') {
        return store.clearDefault({ matterRef: effect.matterRef, actorRef: effect.actorRef })
      }
      if (effect.workspaceRef === undefined) return { state: 'unavailable' as const, links: [], trail: [] }
      if (effect.operation === 'matter.link.add') {
        if (effect.workspacePath === undefined) return { state: 'unavailable' as const, links: [], trail: [] }
        return store.link({ matterRef: effect.matterRef, workspaceRef: effect.workspaceRef, workspacePath: effect.workspacePath, actorRef: effect.actorRef })
      }
      if (effect.operation === 'matter.link.remove') {
        return store.unlink({ matterRef: effect.matterRef, workspaceRef: effect.workspaceRef, actorRef: effect.actorRef })
      }
      return store.setDefault({ matterRef: effect.matterRef, workspaceRef: effect.workspaceRef, actorRef: effect.actorRef })
    })

    const front = {
      callerBinding: { correlation: 'caller-off3' },
      vault: {
        ...vault,
        identitySession: () => ({
          sessionRef: 'session:off3',
          identityHandle: 'actor:local',
          issuer: 'https://issuer.invalid',
          authenticatedAt: '2026-10-03T00:00:00.000Z',
          expiresAt: '2026-10-03T01:00:00.000Z',
        }),
      },
      authority: {
        policyPath: paths.organizationPolicyFile,
        readFileBytes: (path: string) => readFileSync(path),
        now: () => '2026-10-03T00:30:00.000Z',
      },
      matterLinkAdmission: {
        authorizeMatterRead: () => ({ state: 'allowed' as const }),
        resolveCurrentMatter: () => ({ revisionId: 'revision:off3' }),
        readWorkspaces: async () => ({
          source: 'workspace-follow' as const, state: 'read' as const, reason: null,
          entries: [{ workspaceId: 'ws-one', path: '/workspace/one', title: 'W', sessionCount: 0, createdAt: 't', updatedAt: 't' }],
          order: ['ws-one'], archivedSessions: 0, frames: 1, unapplied: 0,
        }),
        readLinks: () => store.snapshot(),
        write,
      },
    }
    const service = assemble({
      ...front,
      activeMatterContext: context,
      framePolicySnapshot: () => ({ generation: 5, ready: true, contaminated: false, contaminationReasons: [] }),
    })

    // Premise pinned: no active selection exists — this is exactly the "first link precedes it" case.
    expect((await (await service.readState()).json() as { activeContext: unknown }).activeContext)
      .toEqual({ state: 'inactive', contextGeneration: 0 })

    const linked = await (await service.linkWorkspace({ action: 'link', matterRef: 'matter:one', workspaceRef: 'ws-one' })).json() as LinkOutcomeShape
    expect(linked.state).toBe('read')
    expect(linked.links).toHaveLength(1)
    expect(linked.links[0]).toMatchObject({ matterRef: 'matter:one', workspaceRef: 'ws-one', workspacePath: '/workspace/one', isDefault: false })
    expect(linked.trail.map((record) => record.action)).toEqual(['linked'])

    const defaulted = await (await service.linkWorkspace({ action: 'set-default', matterRef: 'matter:one', workspaceRef: 'ws-one' })).json() as LinkOutcomeShape
    expect(defaulted.state).toBe('read')
    expect(defaulted.links[0]).toMatchObject({ workspaceRef: 'ws-one', isDefault: true })
    expect(defaulted.trail.map((record) => record.action)).toEqual(['linked', 'default-set'])
    expect(store.defaultOf('matter:one')).toEqual({ state: 'read', workspaceRef: 'ws-one' })

    // `clear-default` is spelled as `set-default` without a workspace: one action, one meaning.
    const cleared = await (await service.linkWorkspace({ action: 'set-default', matterRef: 'matter:one' })).json() as LinkOutcomeShape
    expect(cleared.state).toBe('read')
    expect(cleared.links[0]).toMatchObject({ workspaceRef: 'ws-one', isDefault: false })
    expect(cleared.trail.map((record) => record.action)).toEqual(['linked', 'default-set', 'default-cleared'])
    expect(cleared.trail[2]).not.toHaveProperty('workspaceRef')
    expect(store.defaultOf('matter:one')).toEqual({ state: 'read', workspaceRef: undefined })

    // The three operations each reached the synchronous write, named, with the resolved actor ref.
    expect(write).toHaveBeenCalledTimes(3)
    const effects = write.mock.calls.map((call) => call[0])
    expect(effects.map((effect) => effect.operation)).toEqual(['matter.link.add', 'matter.link.default.set', 'matter.link.default.clear'])
    expect(effects[0]).toMatchObject({ matterRef: 'matter:one', workspaceRef: 'ws-one', workspacePath: '/workspace/one' })
    const actorRefs = effects.map((effect) => effect.actorRef)
    expect(actorRefs[0]).toMatch(/^urn:sage:actor-scope:v1:[0-9a-f]{64}$/)
    expect(actorRefs[1]).toBe(actorRefs[0])
    expect(actorRefs[2]).toBe(actorRefs[0])

    // None of the three selected anything: the context is exactly as inactive as before.
    expect(context.snapshot()).toBeNull()
    expect((await (await service.readState()).json() as { activeContext: unknown }).activeContext)
      .toEqual({ state: 'inactive', contextGeneration: 0 })

    // The front is load-bearing family by family (this spec's ticket-033 doctrine): with only the
    // frame family missing, the same ports are refused and the write stays untouched.
    const withoutFrame = assemble(front)
    expect(await (await withoutFrame.linkWorkspace({ action: 'link', matterRef: 'matter:one', workspaceRef: 'ws-one' })).json())
      .toMatchObject({ state: 'unavailable', code: 'matter-link-unavailable' })
    expect(write).toHaveBeenCalledTimes(3)
  })

  it('ticket 044: the artifact-window ports reach the service, unwired stays honest', async () => {
    const service = assemble({
      artifactWindowOpen: async () => ({ state: 'opened', preview: { state: 'ready', artifactId: 'a-1', name: 'n', kind: 'text' as const, version: 'v1', expanded: false, window: true } }),
      artifactWindowClose: () => ({ state: 'closed', preview: { state: 'ready', artifactId: 'a-1', name: 'n', kind: 'text' as const, version: 'v1', expanded: false, window: false } }),
    })
    expect(await (await service.artifactWindowOpen()).json()).toMatchObject({ state: 'opened', preview: { window: true } })
    expect(await (await service.artifactWindowClose()).json()).toMatchObject({ state: 'closed', preview: { window: false } })
    const bare = assemble({})
    expect(await (await bare.artifactWindowOpen()).json()).toMatchObject({ code: 'artifact-window-unavailable' })
    expect(await (await bare.artifactWindowClose()).json()).toMatchObject({ code: 'artifact-window-unavailable' })
  })

  it('ticket 043: the terminal slot and its bounded page read reach the service', async () => {
    const service = assemble({
      terminal: async () => ({ state: 'read', reason: null, terminals: [{ terminalId: 't-marker', name: null, type: 'bash', status: { kind: 'running' } }] }),
      terminalRead: async () => ({ state: 'read', text: 'out', totalLines: 1, lineBegin: 0, lineEnd: 1, truncated: false }),
    })
    const state = await (await service.readState()).json() as { terminal: { state: string, terminals: Array<{ terminalId: string }> } }
    expect(state.terminal.state).toBe('read')
    expect(state.terminal.terminals[0]?.terminalId).toBe('t-marker')
    expect(await (await service.terminalRead({ terminalId: 't-marker' })).json()).toMatchObject({ state: 'read', text: 'out' })
    // The unwired family answers a named 未就绪 with its missing item — never an empty terminal.
    const bare = assemble({})
    const bareState = await (await bare.readState()).json() as { terminal: { state: string, reason: string | null } }
    expect(bareState.terminal).toMatchObject({ state: 'unavailable', reason: 'terminals-provider-unavailable' })
    expect(await (await bare.terminalRead({ terminalId: 't-marker' })).json()).toMatchObject({ code: 'terminals-provider-unavailable' })
  })

  it('ticket 042: the model-queue slot reaches the service, with the honest default', async () => {
    const service = assemble({
      modelQueue: async () => ({ state: 'read', verdict: 'waiting', retries: [{ retryId: 'r-marker', turn: 1, attempt: 1, maxAttempts: 2, delayMs: 500, provider: 'p', failureCode: 'c', started: false }], verifyOnly: false, reason: null, at: null }),
    })
    const state = await (await service.readState()).json() as { modelQueue: { verdict: string, retries: Array<{ retryId: string }> } }
    expect(state.modelQueue.verdict).toBe('waiting')
    expect(state.modelQueue.retries[0]?.retryId).toBe('r-marker')
    // The unwired default is honest and never a fabricated verdict.
    const bare = assemble({})
    const bareState = await (await bare.readState()).json() as { modelQueue: { state: string, verdict: string, reason: string | null } }
    expect(bareState.modelQueue).toMatchObject({ state: 'unavailable', verdict: 'idle', reason: 'model-queue-provider-unavailable' })
  })

  it('passes admitted matterRef into queueItemUpdate and resolves trustedDefaultWorkspaceRoot in main/index.ts', () => {
    const mainSource = readFileSync(new URL('../src/main/index.ts', import.meta.url), 'utf8')
    const queueBlock = mainSource.slice(mainSource.indexOf('queueItemUpdate:'), mainSource.indexOf('modelQueue:'))
    expect(queueBlock).toContain('matterRef: string')
    expect(queueBlock).not.toContain('scopedMatterRef()')
    expect(mainSource).toContain('const trustedDefaultWorkspaceRoot = (matterRef: string): string | undefined => {')
    expect(mainSource.match(/trustedDefaultWorkspaceRoot\(/gu)?.length).toBeGreaterThanOrEqual(5)
    expect(mainSource).not.toContain('ensureSession: (matterRef, workspaceRoot) => sessionChannel.ensureSession(matterRef, workspaceRoot)')
    expect(mainSource).not.toContain('send: (input) => sessionChannel.send(input)')
    expect(mainSource).not.toContain('workspaceRoot: request.workspaceRoot')
    // The attempt-adjudication reads moved to main-session-satellites.ts (line-count contract).
    const satellitesSource = readFileSync(new URL('../src/main/main-session-satellites.ts', import.meta.url), 'utf8')
    const readSendBlock = satellitesSource.slice(
      satellitesSource.indexOf('const readSendState ='),
      satellitesSource.indexOf('const readDurablePage ='),
    )
    expect(readSendBlock).toContain('code: status.code,')
    expect(readSendBlock).not.toContain("status.state !== 'read'")
  })

  it('R5/R10/R11/T9: the four state-slot read halves reach readState (live-observed drop)', async () => {
    // 2026-11-15 live probe: acceptance/notifications/automation/domain all answered the named
    // store denial while main had wired live providers — the assembly dropped the read ports.
    // `usage` stays unwired by design (no provider exists; run-monitor.ts pins unknown-not-zero).
    const service = assemble({
      acceptance: () => ({ state: 'read', decisions: [], locks: [] }),
      notifications: () => ({ state: 'read', items: [], unread: 0 }),
      automation: () => ({ state: 'read', definitions: [], runs: [], schedulerState: 'running' }),
      domain: () => ({ state: 'read', tickets: [], sources: [{ kind: 'fs-watch', watchId: 'w1', directory: '/d', armed: true, reason: null }] }),
    })
    const state = await (await service.readState()).json() as {
      acceptance: { state: string }, notifications: { state: string },
      automation: { state: string }, domain: { state: string, sources: readonly { watchId: string }[] },
    }
    expect(state.acceptance.state).toBe('read')
    expect(state.notifications.state).toBe('read')
    expect(state.automation.state).toBe('read')
    expect(state.domain.state).toBe('read')
    expect(state.domain.sources[0]?.watchId).toBe('w1')
    const bare = assemble({})
    const bareState = await (await bare.readState()).json() as { domain: { state: string, reason: string } }
    expect(bareState.domain).toMatchObject({ state: 'unavailable', reason: 'domain-store-unavailable' })
  })

  it('verifies all sage-facts blocks in docs/notes match the live repository (P1-T42 / ADR-0423)', async () => {
    const { validateNotes } = await import('../../../scripts/check-note-facts.mjs')
    const notesDir = fileURLToPath(new URL('../../../docs/notes', import.meta.url))
    const checked = validateNotes(notesDir, { hookViolations: 0 })
    expect(checked.blocks).toBeGreaterThanOrEqual(3)
    expect(checked.mismatches).toEqual([])
  })
})
