import { describe, expect, it, vi } from 'vitest'

import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import type { FileReferenceRecord, ProjectionReadCandidate } from '../src/appservice/contracts.js'
import type { ProjectionReadIntent, ProjectionReadScope } from '../src/appservice/projection-read-admission.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders, type SageAppServiceOptions } from '../src/main/app-service.js'
import { createActiveMatterContext, type ActiveMatterContext } from '../src/main/matter/active-matter-context.js'
import { createEditDrafts } from '../src/main/session/edit-drafts.js'
import { projectionReadScope } from '../src/main/authority/projection-read-scope.js'
import { createTokenVault, type TokenVault } from '../src/main/authority/token-vault.js'

const ACTIVE_SCOPE = {
  actorScopeRef: 'actor:policy',
  matterId: 'matter:one',
  revisionId: 'revision:one.1',
  workspaceRef: 'workspace:one',
  trustedWorkspaceRoot: '/trusted/workspace',
  sessionRef: 'session:one',
  frameGeneration: 7,
} as const

function signedInVault(): TokenVault {
  const vault = createTokenVault({ mintSessionRef: () => ACTIVE_SCOPE.sessionRef })
  const flow = vault.beginPending()
  expect(flow).not.toBeNull()
  expect(vault.signIn(flow!, {
    accessToken: 'test-access-token',
    idToken: 'test-id-token',
    displayName: 'Reader',
    // Deliberately not actorScopeRef: authentication identity is not read-policy authority.
    identityHandle: 'identity:not-an-actor-scope',
    issuer: 'https://idp.example.test',
    authenticatedAt: '2026-10-03T00:00:00.000Z',
    expiresAt: '2026-10-03T01:00:00.000Z',
  })).toBe(true)
  return vault
}

function activeContext(): ActiveMatterContext {
  const context = createActiveMatterContext()
  expect(context.activate({ expectedContextGeneration: 0, next: ACTIVE_SCOPE }).ok).toBe(true)
  return context
}

function productionOptions(overrides: Partial<SageAppServiceOptions> = {}): {
  readonly options: SageAppServiceOptions
  readonly context: ActiveMatterContext
  readonly matterRehydrate: ReturnType<typeof vi.fn>
  readonly workspaceList: ReturnType<typeof vi.fn>
} {
  const context = activeContext()
  const matterRehydrate = vi.fn(() => ({ matter: {} as never, current: true as const }))
  const workspaceList = vi.fn(async () => ({
    source: 'workspace-follow' as const,
    state: 'read' as const,
    reason: null,
    entries: [{
      workspaceId: ACTIVE_SCOPE.workspaceRef,
      path: ACTIVE_SCOPE.trustedWorkspaceRoot,
      title: 'Workspace',
      sessionCount: 1,
      createdAt: '2026-10-03T00:00:00.000Z',
      updatedAt: '2026-10-03T00:00:00.000Z',
    }],
    order: [ACTIVE_SCOPE.workspaceRef],
    archivedSessions: 0,
    frames: 1,
    unapplied: 0,
  }))
  const options: SageAppServiceOptions = {
    viewState: null,
    vault: signedInVault(),
    adapter: { startLogin: async () => ({ ok: false as const, code: 'not-used' }) } as never,
    callerBinding: { correlation: 'caller:one' },
    activeMatterContext: context,
    framePolicySnapshot: () => ({ generation: 7, ready: true, contaminated: false, contaminationReasons: [] }),
    authorizeProjectionRead: () => ({ state: 'allowed', actorScopeRef: ACTIVE_SCOPE.actorScopeRef, decisionRef: 'decision:read' }),
    matterRehydrate,
    matterLinks: () => ({
      state: 'read',
      links: [{
        matterRef: ACTIVE_SCOPE.matterId,
        workspaceRef: ACTIVE_SCOPE.workspaceRef,
        workspacePath: ACTIVE_SCOPE.trustedWorkspaceRoot,
        linkedAt: '2026-10-03T00:00:00.000Z',
        isDefault: true,
      }],
      trail: [],
    }),
    workspaceList,
    ...overrides,
  }
  return { options, context, matterRehydrate, workspaceList }
}

function bridgeBackedEditDrafts(references: readonly FileReferenceRecord[], duringRead?: () => void) {
  const calls = { stat: 0, read: 0 }
  let nextDraftId = 0
  const callBridge = async (endpoint: string): Promise<unknown> => {
    if (endpoint === 'workspaceFiles/stat') {
      calls.stat += 1
      return { ok: true, result: { version: 'v1', bytes: 11 } }
    }
    if (endpoint === 'workspaceFiles/read') {
      calls.read += 1
      duringRead?.()
      return { ok: true, result: { version: 'v1', text: 'source text', lines: 1, eof: true } }
    }
    return { ok: false, code: 'bridge-answer-unrecognised' }
  }
  const store = createEditDrafts(callBridge, {
    now: () => '2026-10-03T00:00:00.000Z',
    nextId: () => `draft:production-${nextDraftId += 1}`,
    references: () => references,
    confirmations: {
      store: createActionConfirmationStore({
        now: () => '2026-10-03T00:00:00.000Z',
        nextId: () => `confirmation:production-${nextDraftId += 1}`,
      }),
      facts: () => ({ environmentRef: null }),
    },
  })
  return { calls, store }
}

function run(
  options: SageAppServiceOptions,
  intent: ProjectionReadIntent<ProjectionReadCandidate>,
  read: (scope: ProjectionReadScope | null) => Promise<Response>,
) {
  const runner = createSageAppServiceProviders(options).runProjectionRead
  expect(runner).toBeDefined()
  return runner!(intent, read)
}

describe('production projection-read assembly', () => {
  it('stops at the independent read-policy port before store, workspace or raw reads', async () => {
    const { options, matterRehydrate, workspaceList } = productionOptions({ authorizeProjectionRead: undefined })
    const raw = vi.fn(async () => Response.json({ raw: true }))

    const result = await run(options, {
      operation: 'session.history.list',
      candidate: { kind: 'active-matter' },
    }, raw)

    expect(result).toMatchObject({
      state: 'unavailable',
      code: 'projection-read-unavailable',
      stage: 'read-policy',
    })
    expect(matterRehydrate).not.toHaveBeenCalled()
    expect(workspaceList).not.toHaveBeenCalled()
    expect(raw).not.toHaveBeenCalled()
  })

  it('runs an admitted active-matter read inside one immutable request scope', async () => {
    const { options } = productionOptions()
    let callbackScope: ProjectionReadScope | undefined

    const result = await run(options, {
      operation: 'session.history.list',
      candidate: { kind: 'active-matter' },
    }, async (scope) => {
      callbackScope = projectionReadScope.current()
      expect(callbackScope).toEqual(scope)
      expect(callbackScope).not.toBe(scope)
      expect(Object.isFrozen(callbackScope)).toBe(true)
      return Response.json({ ok: true })
    })

    expect(result.state).toBe('read')
    expect(callbackScope).toMatchObject({
      matterRef: ACTIVE_SCOPE.matterId,
      actorScopeRef: ACTIVE_SCOPE.actorScopeRef,
      sessionRef: ACTIVE_SCOPE.sessionRef,
    })
    expect(projectionReadScope.current()).toBeUndefined()
  })

  // T03/A (user decision, ADR-0268): the device `state` aggregate rides the same active-matter
  // grant the rest of the read surface uses — the fresh scope already binds exact session, matter,
  // revision, workspace and generations. This supersedes the earlier conservative default that
  // kept every collection at candidate-match unavailable. Search still spans multiple matters and
  // global sessions, so its collection stays blocked until a main-owned object resolver exists.
  it('widens the granted matter scope to the device state aggregate only (T03/A)', async () => {
    const { options } = productionOptions()
    const raw = vi.fn(async () => Response.json({ raw: true }))

    const result = await run(options, {
      operation: 'state.read',
      candidate: { kind: 'collection', collection: 'state' },
    }, raw)

    expect(result.state).toBe('read')
    expect(raw).toHaveBeenCalledTimes(1)
  })

  it('still keeps the multi-matter search collection at candidate-match unavailable when search provider is unwired, and admits it when wired', async () => {
    const { options } = productionOptions()
    const raw = vi.fn(async () => Response.json({ raw: true }))

    const result = await run(options, {
      operation: 'search.query',
      candidate: { kind: 'collection', collection: 'search' },
    }, raw)

    expect(result).toMatchObject({ state: 'unavailable', stage: 'candidate-match' })
    expect(raw).not.toHaveBeenCalled()

    const { options: wiredOptions } = productionOptions({
      search: async ({ query }) => ({ state: 'read', query, matters: [], sessions: { state: 'available', items: [], hasMore: false } }),
    })
    const wiredRaw = vi.fn(async () => Response.json({ state: 'read' }))
    const wiredResult = await run(wiredOptions, {
      operation: 'search.query',
      candidate: { kind: 'collection', collection: 'search' },
    }, wiredRaw)
    expect(wiredResult.state).toBe('read')
    expect(wiredRaw).toHaveBeenCalledTimes(1)
  })

  it('keeps opaque object reads blocked until a main-owned object-to-scope resolver exists', async () => {
    const { options } = productionOptions()
    const raw = vi.fn(async () => Response.json({ raw: true }))

    const result = await run(options, {
      operation: 'artifacts.open',
      candidate: { kind: 'opaque', resource: 'artifact', id: 'artifact:one' },
    }, raw)

    expect(result).toMatchObject({ state: 'unavailable', stage: 'candidate-match' })
    expect(raw).not.toHaveBeenCalled()
  })

  it('admits current-artifact retry only when the failed preview scope matches the fresh matter and workspace root (ADR-0422)', async () => {
    const { options } = productionOptions({
      currentArtifactScope: () => ({
        artifactId: 'art:failed-1',
        matterRef: ACTIVE_SCOPE.matterId,
        workspaceRoot: ACTIVE_SCOPE.trustedWorkspaceRoot,
      }),
    })
    const raw = vi.fn(async () => Response.json({ state: 'opened' }))

    const result = await run(options, {
      operation: 'artifacts.retry',
      candidate: { kind: 'opaque', resource: 'current-artifact' },
    }, raw)

    expect(result.state).toBe('read')
    expect(raw).toHaveBeenCalledTimes(1)
  })

  it.each([
    { label: 'no failed preview', scope: undefined },
    {
      label: "another matter's failed preview",
      scope: { artifactId: 'art:other-matter', matterRef: 'matter:other', workspaceRoot: ACTIVE_SCOPE.trustedWorkspaceRoot },
    },
    {
      label: 'a failed preview from a stale workspace root',
      scope: { artifactId: 'art:stale-root', matterRef: ACTIVE_SCOPE.matterId, workspaceRoot: '/trusted/other-workspace' },
    },
    { label: 'no currentArtifactScope resolver', scope: null },
  ])('refuses current-artifact retry for $label before the provider runs (ADR-0422)', async ({ scope }) => {
    const { options } = productionOptions(
      scope === null ? {} : { currentArtifactScope: () => scope },
    )
    const raw = vi.fn(async () => Response.json({ state: 'opened' }))

    const result = await run(options, {
      operation: 'artifacts.retry',
      candidate: { kind: 'opaque', resource: 'current-artifact' },
    }, raw)

    expect(result).toMatchObject({ state: 'unavailable', stage: 'candidate-match' })
    expect(raw).not.toHaveBeenCalled()
  })

  it.each([
    { label: 'unknown', reference: undefined },
    {
      label: 'another matter',
      reference: {
        referenceId: 'ref:other-matter',
        matterRef: 'matter:other',
        workspaceRoot: ACTIVE_SCOPE.trustedWorkspaceRoot,
      },
    },
    {
      label: 'another workspace',
      reference: {
        referenceId: 'ref:other-workspace',
        matterRef: ACTIVE_SCOPE.matterId,
        workspaceRoot: '/trusted/other-workspace',
      },
    },
  ])('keeps a $label file reference out of the raw provider', async ({ reference }) => {
    const { options } = productionOptions(reference === undefined ? {} : {
      fileReferences: () => [{
        ...reference,
        absolutePath: `${reference.workspaceRoot}/notes.md`,
        path: 'notes.md',
        version: 'v1',
        createdAt: '2026-10-03T00:00:00.000Z',
        lastUse: 'unused' as const,
      }],
    })
    const raw = vi.fn(async () => Response.json({ raw: true }))

    const result = await run(options, {
      operation: 'workspace.files.use-reference',
      candidate: { kind: 'opaque', resource: 'file-reference', id: reference?.referenceId ?? 'ref:unknown' },
    }, raw)

    expect(result).toMatchObject({ state: 'unavailable', stage: 'candidate-match' })
    expect(raw).not.toHaveBeenCalled()
  })

  it('admits one file reference only when its main-owned binding matches the fresh scope', async () => {
    const record = {
      referenceId: 'ref:one',
      matterRef: ACTIVE_SCOPE.matterId,
      workspaceRoot: ACTIVE_SCOPE.trustedWorkspaceRoot,
      path: 'notes.md',
      absolutePath: `${ACTIVE_SCOPE.trustedWorkspaceRoot}/notes.md`,
      version: 'v1',
      createdAt: '2026-10-03T00:00:00.000Z',
      lastUse: 'unused' as const,
    }
    const { options } = productionOptions({ fileReferences: () => [record] })
    let callbackScope: ProjectionReadScope | undefined
    const raw = vi.fn(async (scope: ProjectionReadScope) => {
      callbackScope = projectionReadScope.current()
      expect(callbackScope).toEqual(scope)
      return Response.json({ text: 'read after admission' })
    })

    const result = await run(options, {
      operation: 'workspace.files.use-reference',
      candidate: { kind: 'opaque', resource: 'file-reference', id: record.referenceId },
    }, raw)

    expect(result.state).toBe('read')
    expect(raw).toHaveBeenCalledTimes(1)
    expect(callbackScope).toMatchObject({
      matterRef: ACTIVE_SCOPE.matterId,
      trustedWorkspaceRoot: ACTIVE_SCOPE.trustedWorkspaceRoot,
    })
  })

  it('admits edit-draft creation only for a matching file-reference scope', async () => {
    const record: FileReferenceRecord = {
      referenceId: 'ref:edit-draft',
      matterRef: ACTIVE_SCOPE.matterId,
      workspaceRoot: ACTIVE_SCOPE.trustedWorkspaceRoot,
      path: 'notes.md',
      absolutePath: `${ACTIVE_SCOPE.trustedWorkspaceRoot}/notes.md`,
      version: 'v1',
      createdAt: '2026-10-03T00:00:00.000Z',
      lastUse: 'unused',
    }
    const { calls, store } = bridgeBackedEditDrafts([record])
    const { options } = productionOptions({
      fileReferences: () => [record],
      editDraftPrepareCreate: store.prepareCreate,
    })
    const providers = createSageAppServiceProviders(options)
    const response = await handleSageServiceRequest(new Request('dsh-app://app/.sage/edit-drafts/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ referenceId: record.referenceId }),
    }), { callerBinding: { correlation: 'caller:one' }, providers })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      state: 'created',
      draft: { matterRef: ACTIVE_SCOPE.matterId, proposedText: 'source text' },
    })
    expect(calls).toEqual({ stat: 1, read: 1 })
    expect(store.list()).toMatchObject({ state: 'read', drafts: [{ matterRef: ACTIVE_SCOPE.matterId }] })
  })

  it.each([
    { label: 'unknown', references: [] },
    {
      label: 'another matter',
      references: [{
        referenceId: 'ref:other-matter', matterRef: 'matter:other', workspaceRoot: ACTIVE_SCOPE.trustedWorkspaceRoot,
      }],
    },
    {
      label: 'another workspace',
      references: [{
        referenceId: 'ref:other-workspace', matterRef: ACTIVE_SCOPE.matterId, workspaceRoot: '/trusted/other-workspace',
      }],
    },
  ])('blocks $label edit-draft creation before any provider read', async ({ references }) => {
    const records: FileReferenceRecord[] = references.map((reference) => ({
      ...reference,
      path: 'notes.md',
      absolutePath: `${reference.workspaceRoot}/notes.md`,
      version: 'v1',
      createdAt: '2026-10-03T00:00:00.000Z',
      lastUse: 'unused' as const,
    }))
    const { calls, store } = bridgeBackedEditDrafts(records)
    const { options } = productionOptions({
      fileReferences: () => records,
      editDraftPrepareCreate: store.prepareCreate,
    })
    const providers = createSageAppServiceProviders(options)
    const referenceId = records[0]?.referenceId ?? 'ref:unknown'
    const response = await handleSageServiceRequest(new Request('dsh-app://app/.sage/edit-drafts/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ referenceId }),
    }), { callerBinding: { correlation: 'caller:one' }, providers })

    expect(response.status).toBe(200)
    // ADR-0324: the admission's typed failure rides the wire — unknown and cross-scope
    // references share the candidate-match stage instead of the route's generic collapse.
    expect(await response.json()).toEqual({
      state: 'unavailable',
      code: 'projection-read-unavailable',
      stage: 'candidate-match',
      retryable: true,
      correlation: 'caller:one',
    })
    expect(calls).toEqual({ stat: 0, read: 0 })
    expect(store.list()).toEqual({ state: 'read', drafts: [] })
  })

  /**
   * The edit-draft resolver: the diff route reads through the projection-read admission, and
   * before this resolver existed every call answered `candidate-match` unavailable. These four
   * cases pin the same contract the file-reference resolver has — bound to the fresh scope,
   * conjunctive on both matter and root, and non-enumerating for anything that does not match.
   */
  it('admits a diff read for a draft whose matter and root both match the fresh scope', async () => {
    const { options } = productionOptions({
      editDraftScope: (draftId: string) => draftId === 'draft:mine'
        ? { matterRef: ACTIVE_SCOPE.matterId, workspaceRoot: ACTIVE_SCOPE.trustedWorkspaceRoot }
        : undefined,
    })
    const raw = vi.fn(async () => Response.json({ state: 'read' }))

    const result = await run(options, {
      operation: 'edit-drafts.diff',
      candidate: { kind: 'opaque', resource: 'edit-draft', id: 'draft:mine' },
    }, raw)

    expect(result.state).toBe('read')
    expect(raw).toHaveBeenCalledTimes(1)
  })

  it.each([
    { label: 'an unknown draft id', draftId: 'draft:unknown', scope: undefined },
    {
      label: "another matter's draft",
      draftId: 'draft:other-matter',
      scope: { matterRef: 'matter:other', workspaceRoot: ACTIVE_SCOPE.trustedWorkspaceRoot },
    },
    {
      label: 'a draft minted against another root',
      draftId: 'draft:other-root',
      scope: { matterRef: ACTIVE_SCOPE.matterId, workspaceRoot: '/trusted/other-workspace' },
    },
    { label: 'no resolver at all', draftId: 'draft:none', scope: null },
  ])('refuses $label before the provider runs, without saying the draft exists', async ({ draftId, scope }) => {
    const { options } = productionOptions(
      scope === null ? {} : {
        editDraftScope: (id: string) => (id === draftId ? scope : undefined),
      },
    )
    const raw = vi.fn(async () => Response.json({ state: 'read' }))

    const result = await run(options, {
      operation: 'edit-drafts.diff',
      candidate: { kind: 'opaque', resource: 'edit-draft', id: draftId },
    }, raw)

    // Every non-matching case answers the same way: the caller cannot tell "not yours" from
    // "does not exist", which is the non-enumerating rule the file-reference resolver set.
    expect(result).toMatchObject({ state: 'unavailable', stage: 'candidate-match' })
    expect(raw).not.toHaveBeenCalled()
  })

  it.each([
    { timing: 'during source read', state: 'unavailable' },
    { timing: 'after post-read freshness', state: 'unavailable' },
    { timing: 'after post-read freshness', state: 'stale' },
  ] as const)(
    'leaves no draft after $state context drift $timing and creates only one on retry', async ({ timing, state }) => {
    const record: FileReferenceRecord = {
      referenceId: 'ref:drift', matterRef: ACTIVE_SCOPE.matterId,
      workspaceRoot: ACTIVE_SCOPE.trustedWorkspaceRoot, path: 'notes.md',
      absolutePath: `${ACTIVE_SCOPE.trustedWorkspaceRoot}/notes.md`, version: 'v1',
      createdAt: '2026-10-03T00:00:00.000Z', lastUse: 'unused',
    }
    const context = activeContext()
    let drift = true
    let sourceRead = false
    const { calls, store } = bridgeBackedEditDrafts([record], () => {
      sourceRead = true
      if (drift && timing === 'during source read') context.invalidate({ expected: context.snapshot()! })
    })
    const observedContext: ActiveMatterContext = {
      ...context,
      match: (expected) => {
        const result = context.match(expected)
        if (result.ok && drift && sourceRead && timing === 'after post-read freshness') {
          queueMicrotask(() => {
            expect(context.invalidate({ expected }).ok).toBe(true)
            if (state === 'stale') {
              expect(context.activate({ expectedContextGeneration: context.contextGeneration(), next: ACTIVE_SCOPE }).ok).toBe(true)
            }
          })
        }
        return result
      },
    }
    const { options } = productionOptions({
      activeMatterContext: observedContext, fileReferences: () => [record], editDraftPrepareCreate: store.prepareCreate,
    })
    const providers = createSageAppServiceProviders(options)
    const create = () => handleSageServiceRequest(new Request('dsh-app://app/.sage/edit-drafts/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ referenceId: record.referenceId }),
    }), { callerBinding: { correlation: 'caller:one' }, providers })

    expect(await (await create()).json()).toMatchObject({
      state, code: `projection-read-${state}`, stage: 'post-read-freshness', retryable: state === 'unavailable',
    })
    expect(calls).toEqual({ stat: 1, read: 1 })
    expect(store.list()).toEqual({ state: 'read', drafts: [] })

    drift = false
    if (state === 'unavailable') {
      expect(context.activate({ expectedContextGeneration: context.contextGeneration(), next: ACTIVE_SCOPE }).ok).toBe(true)
    }
    expect(await (await create()).json()).toMatchObject({
      state: 'created', draft: { matterRef: ACTIVE_SCOPE.matterId, proposedText: 'source text' },
    })
    expect(calls).toEqual({ stat: 2, read: 2 })
    expect(store.list()).toMatchObject({ state: 'read', drafts: [{ matterRef: ACTIVE_SCOPE.matterId }] })
    expect(store.list().drafts).toHaveLength(1)
  })

  it('rejects a renderer-supplied matterRef before edit-draft admission', async () => {
    const createEditDraft = vi.fn(async () => ({ state: 'refused' as const, code: 'not-called' }))
    const { options } = productionOptions({ editDraftPrepareCreate: createEditDraft })
    const providers = createSageAppServiceProviders(options)
    const response = await handleSageServiceRequest(new Request('dsh-app://app/.sage/edit-drafts/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ referenceId: 'ref:one', matterRef: ACTIVE_SCOPE.matterId }),
    }), { callerBinding: { correlation: 'caller:one' }, providers })

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: 'invalid-edit-draft-request', stage: 'intent' })
    expect(createEditDraft).not.toHaveBeenCalled()
  })

  it.each(['active', 'inactive', 'fixture'] as const)('never commits a preparation through the %s state read', async (mode) => {
    const { options } = productionOptions(mode === 'inactive' ? { activeMatterContext: createActiveMatterContext() } : {})
    const runner = createSageAppServiceProviders(mode === 'fixture'
      ? { ...options, fixtureProjection: () => undefined as never }
      : options).runProjectionRead!
    const commit = vi.fn(() => Response.json({ unexpected: true }))
    const result = await runner({ operation: 'state.read', candidate: { kind: 'collection', collection: 'state' } },
      async () => ({ kind: 'edit-draft-create', commit }))
    expect(result).toMatchObject({ state: 'unavailable', stage: 'read' })
    expect(commit).not.toHaveBeenCalled()
  })

  it('drops a value when ActiveContext changes during the raw read', async () => {
    const { options, context } = productionOptions()
    const snapshot = context.snapshot()
    expect(snapshot).not.toBeNull()

    const result = await run(options, {
      operation: 'session.history.detail',
      candidate: { kind: 'active-matter' },
    }, async () => {
      context.invalidate({ expected: snapshot! })
      return Response.json({ stale: true })
    })

    expect(result).toMatchObject({ state: 'unavailable', stage: 'post-read-freshness' })
    expect(result).not.toHaveProperty('value')
  })

  it('permits only the explicit state fixture without production authority', async () => {
    const raw = vi.fn(async () => {
      expect(projectionReadScope.current()?.matterRef).toBe('matter:fixture')
      return Response.json({ fixture: true })
    })
    const options: SageAppServiceOptions = {
      viewState: null,
      vault: createTokenVault({ mintSessionRef: () => 'unused' }),
      adapter: { startLogin: async () => ({ ok: false as const, code: 'not-used' }) } as never,
      fixtureProjection: () => ({
        schemaVersion: 'sage.matter-view-state.v1',
        projectionSource: 'fixture',
        matter: {
          matterId: 'matter:fixture', goal: 'Fixture', responsiblePartyRoleRef: 'role:fixture',
          stage: 'clarifying', conclusion: undefined, outcome: 'none', currentRevisionId: 'revision:fixture.1',
          revisionCount: 1, evidenceCount: 0, unknownCount: 0, dependencyCount: 0,
          pendingClarification: undefined,
        },
        compatibilityOutcome: 'unknown', authorizationState: 'unknown', availabilityState: 'unknown',
        actionability: 'blocked', denialReason: 'fixture-only', actions: [], decisions: [], attempts: [],
        artifacts: [], receipts: [],
      }),
    }

    const fixture = await run(options, {
      operation: 'state.read',
      candidate: { kind: 'collection', collection: 'state' },
    }, raw)
    const nonFixture = await run(options, {
      operation: 'search.query',
      candidate: { kind: 'collection', collection: 'search' },
    }, raw)

    expect(fixture.state).toBe('read')
    expect(nonFixture).toMatchObject({ state: 'unavailable', stage: 'caller' })
    expect(raw).toHaveBeenCalledTimes(1)
    expect(projectionReadScope.current()).toBeUndefined()
  })
})

describe('CTX-01C device aggregation read while the context is inactive (ADR-0324)', () => {
  const inactiveOptions = (overrides: Partial<SageAppServiceOptions> = {}) =>
    productionOptions({ activeMatterContext: createActiveMatterContext(), ...overrides })

  it('admits state.read for a signed-in session with no active matter and passes no scope', async () => {
    const { options } = inactiveOptions()
    const raw = vi.fn(async (scope: ProjectionReadScope | null) => {
      expect(scope).toBeNull()
      return Response.json({ aggregate: true })
    })
    const result = await run(options, {
      operation: 'state.read',
      candidate: { kind: 'collection', collection: 'state' },
    }, raw)

    expect(result.state).toBe('read')
    expect(result).toMatchObject({ correlation: 'caller:one' })
    expect(raw).toHaveBeenCalledTimes(1)
  })

  it('admits search.query session-scoped while the context is inactive (F-021, ADR-0456)', async () => {
    // The query spans every local matter draft and the base session corpus — no fact is
    // matter-bound, so the matter chain could only refuse it. Session scope (caller +
    // identity session + ready frame, re-verified after the read) is the whole admission.
    const { options } = inactiveOptions()
    const raw = vi.fn(async (scope: ProjectionReadScope | null) => {
      expect(scope).toBeNull()
      return Response.json({ state: 'read', query: 'roadmap', matters: [], sessions: { state: 'available', items: [], hasMore: false } })
    })
    const result = await run(options, {
      operation: 'search.query',
      candidate: { kind: 'collection', collection: 'search' },
    }, raw)

    expect(result.state).toBe('read')
    expect(raw).toHaveBeenCalledTimes(1)
  })

  it('fails closed at initial-context without a signed-in session and never reads', async () => {
    const { options } = inactiveOptions({ vault: createTokenVault({ mintSessionRef: () => 'unused' }) })
    const raw = vi.fn(async () => Response.json({ aggregate: true }))
    const result = await run(options, {
      operation: 'state.read',
      candidate: { kind: 'collection', collection: 'state' },
    }, raw)

    expect(result).toMatchObject({
      state: 'unavailable', code: 'projection-read-unavailable', stage: 'initial-context', retryable: true,
    })
    expect(raw).not.toHaveBeenCalled()
  })

  it('fails closed at fresh-scope while the frame is not ready and never reads', async () => {
    const { options } = inactiveOptions({
      framePolicySnapshot: () => ({ generation: 7, ready: false, contaminated: false, contaminationReasons: [] }),
    })
    const raw = vi.fn(async () => Response.json({ aggregate: true }))
    const result = await run(options, {
      operation: 'state.read',
      candidate: { kind: 'collection', collection: 'state' },
    }, raw)

    expect(result).toMatchObject({ state: 'unavailable', stage: 'fresh-scope' })
    expect(raw).not.toHaveBeenCalled()
  })

  it('discards the aggregate when the session signs out during the read', async () => {
    const vault = signedInVault()
    const { options } = inactiveOptions({ vault })
    const raw = vi.fn(async () => {
      vault.signOut()
      return Response.json({ aggregate: true })
    })
    const result = await run(options, {
      operation: 'state.read',
      candidate: { kind: 'collection', collection: 'state' },
    }, raw)

    expect(result).toMatchObject({ state: 'unavailable', stage: 'read' })
    expect(result).not.toHaveProperty('value')
  })

  it('keeps every other operation on the full chain while the context is inactive', async () => {
    const { options } = inactiveOptions()
    const raw = vi.fn(async () => Response.json({ history: true }))
    const result = await run(options, {
      operation: 'session.history.list',
      candidate: { kind: 'active-matter' },
    }, raw)

    expect(result).toMatchObject({ state: 'unavailable', stage: 'initial-context' })
    expect(raw).not.toHaveBeenCalled()
  })

  it('serves the aggregate without running matter-scoped providers while the context is inactive', async () => {
    // The real main providers throw outside an admitted matter scope (scopedMatterRef). The
    // inactive assembly must answer each scoped slot with its own unavailable face instead.
    const throwing = vi.fn(() => { throw new Error('projection read scope unavailable') })
    const throwingAsync = vi.fn(async () => { throw new Error('projection read scope unavailable') })
    const { options } = inactiveOptions({
      attachments: throwing as never,
      sideChats: throwing as never,
      toolResults: throwing as never,
      artifacts: throwing as never,
      sessionChannel: throwingAsync as never,
      runMonitor: throwingAsync as never,
      sessionClarifications: throwingAsync as never,
    })
    const providers = createSageAppServiceProviders(options)
    const response = await handleSageServiceRequest(new Request('dsh-app://app/.sage/state'), {
      callerBinding: { correlation: 'caller:one' },
      providers,
    })

    expect(response.status).toBe(200)
    const body = await response.json() as Record<string, unknown>
    expect(body.activeContext).toMatchObject({ state: 'inactive' })
    expect(body.attachments).toMatchObject({ state: 'unavailable', items: [] })
    expect(body.sideChats).toMatchObject({ code: 'side-chat-unavailable', items: [] })
    expect(body.toolResults).toMatchObject({ reason: 'tool-results-provider-unavailable' })
    expect(body.artifacts).toMatchObject({ state: 'unavailable', cards: [] })
    expect(body.sessionChannel).toMatchObject({ state: 'unavailable', transcript: [] })
    expect(body.runMonitor).toMatchObject({ state: 'unavailable', matterRef: null })
    expect(body.sessionClarifications).toMatchObject({ state: 'unavailable', pending: [] })
    expect(throwing).not.toHaveBeenCalled()
    expect(throwingAsync).not.toHaveBeenCalled()
  })

  it('keeps calling matter-scoped providers when no context port is wired (fixture assemblies)', async () => {
    const attachments = vi.fn(() => ({ state: 'read' as const, items: [] }))
    const { options } = productionOptions({
      attachments: attachments as never,
      // The fixture bypass runs the aggregate inside the fixture scope; an absent context port
      // must not change which providers run (the guard only applies to a present, inactive one).
      fixtureProjection: () => ({
        schemaVersion: 'sage.matter-view-state.v1',
        projectionSource: 'fixture',
        matter: {
          matterId: 'matter:fixture', goal: 'Fixture', responsiblePartyRoleRef: 'role:fixture',
          stage: 'clarifying', conclusion: undefined, outcome: 'none', currentRevisionId: 'revision:fixture.1',
          revisionCount: 1, evidenceCount: 0, unknownCount: 0, dependencyCount: 0,
          pendingClarification: undefined,
        },
        compatibilityOutcome: 'unknown', authorizationState: 'unknown', availabilityState: 'unknown',
        actionability: 'blocked', denialReason: 'fixture-only', actions: [], decisions: [], attempts: [],
        artifacts: [], receipts: [],
      }),
    })
    delete (options as { activeMatterContext?: unknown }).activeMatterContext
    const providers = createSageAppServiceProviders(options)
    const response = await handleSageServiceRequest(new Request('dsh-app://app/.sage/state'), {
      callerBinding: { correlation: 'caller:one' },
      providers,
    })

    expect(response.status).toBe(200)
    expect(attachments).toHaveBeenCalledTimes(1)
  })
})
