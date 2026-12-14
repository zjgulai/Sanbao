// T03 authorized read path over the real kernel chain.
//
// The fixtures are fake main-owned facts only: one fixed identity session, one instance policy
// file on a temp disk. Every kernel under test is the production one — the real route table
// (`handleSageServiceRequest`), the real projection-read admission runner, the real active-matter
// selection kernel, the real main-owned read policy (file re-read on every call) and the real
// active-matter context CAS. No network, no Electron. The `selectActiveMatter` option below is a
// deliberate replica of the wiring in `src/main/index.ts` (CTX-01B / T03), refusal mapping
// included, so each receipt assertion pins what the gate-registered wiring actually returns.
import { readFileSync, statSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import type { FileReferenceRecord } from '../src/appservice/contracts.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createActiveMatterContext } from '../src/main/matter/active-matter-context.js'
import { selectActiveMatter } from '../src/main/matter/active-matter-selection.js'
import { EDIT_DRAFT_MAX_LINES, createEditDrafts } from '../src/main/session/edit-drafts.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createProjectionReadPolicy } from '../src/main/authority/projection-read-policy.js'
import type { VaultIdentitySession } from '../src/main/authority/token-vault.js'

const NOW = '2026-10-05T12:00:00.000Z'
const CALLER = { correlation: 'read:allowed-path' } as const

const versionOf = (absolutePath: string): string => {
  const stat = statSync(absolutePath)
  return `${Math.round(stat.mtimeMs)}:${stat.size}`
}

const SESSION: VaultIdentitySession = {
  sessionRef: 'session:one',
  identityHandle: 'handle:operator-001',
  issuer: 'https://issuer.example/oidc',
  authenticatedAt: '2026-10-05T11:00:00.000Z',
  expiresAt: '2026-10-05T13:00:00.000Z',
}

const SELECT_BODY = { matterId: 'matter:one', expectedContextGeneration: 0 }

const SELECTED_RECEIPT = {
  state: 'selected',
  context: {
    state: 'active',
    matterId: 'matter:one',
    revisionId: 'revision:one',
    workspaceRef: 'workspace:one',
    contextGeneration: 1,
    frameGeneration: 7,
  },
}

/** ADR-0324 (CTX-01C): the admission's typed failure rides the wire with its real stage — the
 *  route's own blocked fallback only covers absent runners, malformed results and throws. */
const DENIED_CANDIDATES_RECEIPT = {
  state: 'denied',
  code: 'projection-read-denied',
  stage: 'candidate-match',
  retryable: false,
  correlation: CALLER.correlation,
}
const STALE_CANDIDATES_RECEIPT = {
  state: 'stale',
  code: 'projection-read-stale',
  stage: 'fresh-scope',
  retryable: false,
  correlation: CALLER.correlation,
}
const POLICY_DENIED_CANDIDATES_RECEIPT = {
  state: 'denied',
  code: 'projection-read-denied',
  stage: 'read-policy',
  retryable: false,
  correlation: CALLER.correlation,
}

/** The instance policy file the whole path re-reads. Four local-read grants, no decision
 *  requirement — one selection grant and the canonical projection grants for this read family. */
function policyDocument(overrides: {
  readonly grants?: readonly Record<string, unknown>[]
  readonly version?: string
} = {}): Record<string, unknown> {
  return {
    schemaVersion: 'sage.organization-policy.v1',
    organizationId: 'organization:controlled',
    policy: { identity: 'policy:local', version: overrides.version ?? '1' },
    validFrom: '2026-10-01T00:00:00Z',
    expiresAt: '2027-10-01T00:00:00Z',
    membership: { mode: 'instance-operator', roleRefs: ['role:owner'] },
    grants: overrides.grants ?? [
      { roleRef: 'role:owner', operation: 'matter.read', actionScope: 'matter.read', effectClass: 'local-read', requiresDecision: false },
      { roleRef: 'role:owner', operation: 'workspace.files.list-candidates', actionScope: 'projection.read', effectClass: 'local-read', requiresDecision: false },
      { roleRef: 'role:owner', operation: 'state.read', actionScope: 'projection.read', effectClass: 'local-read', requiresDecision: false },
      { roleRef: 'role:owner', operation: 'edit-drafts.create', actionScope: 'projection.read', effectClass: 'local-read', requiresDecision: false },
    ],
  }
}

const tempRoots: string[] = []

afterEach(async () => {
  while (tempRoots.length > 0) {
    await rm(tempRoots.pop()!, { recursive: true, force: true })
  }
})

/** The production assembly path with fake main-owned facts. */
async function createHarness(options: { readonly session?: VaultIdentitySession | null, readonly invalidateContextDuringSourceRead?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'sage-read-policy-path-'))
  tempRoots.push(root)
  const policyPath = join(root, 'organization-policy.json')
  const writePolicy = async (document: Record<string, unknown>): Promise<void> => {
    await writeFile(policyPath, JSON.stringify(document))
  }
  await writePolicy(policyDocument())

  const sourcePath = join(root, 'plan.md')
  await writeFile(sourcePath, 'source text')
  const reference: FileReferenceRecord = {
    referenceId: 'reference:one',
    matterRef: 'matter:one',
    workspaceRoot: '/controlled/root',
    path: 'plan.md',
    absolutePath: sourcePath,
    version: versionOf(sourcePath),
    bytes: statSync(sourcePath).size,
    createdAt: '2026-10-05T10:00:00.000Z',
    lastUse: 'unused',
  }
  const bridgeCalls = { stat: 0, read: 0 }
  const context = createActiveMatterContext()
  const callBridge = async (endpoint: string, payload: readonly unknown[] = []): Promise<unknown> => {
    const request = (payload[0] ?? {}) as Record<string, unknown>
    if (request.workspaceRoot !== reference.workspaceRoot || request.path !== reference.path) throw new Error('unexpected source path')
    if (endpoint === 'workspaceFiles/stat') {
      bridgeCalls.stat += 1
      return { ok: true, result: { absolutePath: sourcePath, version: versionOf(sourcePath), bytes: statSync(sourcePath).size } }
    }
    if (endpoint === 'workspaceFiles/read') {
      bridgeCalls.read += 1
      const range = request.range as { readonly offset?: unknown, readonly limit?: unknown } | undefined
      if (range?.offset !== 1 || range.limit !== EDIT_DRAFT_MAX_LINES) throw new Error('unexpected read range')
      if (options.invalidateContextDuringSourceRead) {
        const snapshot = context.snapshot()
        if (snapshot !== null) context.invalidate({ expected: snapshot })
      }
      return { ok: true, result: { absolutePath: sourcePath, version: versionOf(sourcePath), text: readFileSync(sourcePath, 'utf8'), lines: 1, eof: true } }
    }
    return { ok: false, code: 'bridge-answer-unrecognised' }
  }
  let nextDraftId = 0
  let nextConfirmationId = 0
  const editDrafts = createEditDrafts(callBridge, {
    now: () => NOW,
    nextId: () => `draft:${++nextDraftId}`,
    references: () => [reference],
    confirmations: {
      store: createActionConfirmationStore({ now: () => NOW, nextId: () => `confirmation:${++nextConfirmationId}` }),
      facts: () => ({ environmentRef: null }),
    },
  })

  const session = options.session === undefined ? SESSION : options.session
  const frame = { generation: 7, ready: true, contaminated: false, contaminationReasons: [] as string[] }

  // T03: one read-policy object serves both authorization points — `authorizeMatterRead` at
  // selection time and `authorizeProjectionRead` at read time — mirrors the gate-registered
  // index.ts wiring. The bound-scope ledger that ties the two lives inside this single instance.
  const policy = createProjectionReadPolicy({
    vault: { identitySession: () => session },
    policyPath,
    readFileBytes: readFileSync,
    now: () => NOW,
  })
  const authorizeMatterRead = vi.spyOn(policy, 'authorizeMatterRead')
  const authorizeProjectionRead = vi.spyOn(policy, 'authorizeProjectionRead')

  const listFileCandidates = vi.fn(async () => ({
    state: 'read' as const,
    code: null,
    entries: [{ name: 'alpha.md', path: 'sub/alpha.md', bytes: 42 }],
    truncated: false,
    path: 'sub',
  }))

  const searchProvider = vi.fn(async () => ({
    state: 'read' as const,
    matters: [{ matterRef: 'matter:one', snippet: 'private-snippet' }],
    sessions: [],
  }))

  const providers = createSageAppServiceProviders({
    viewState: { status: 'ready', message: 'private-runtime-message', retryable: false },
    vault: {
      status: () => 'signed-in' as const,
      beginPending: () => false,
      signIn: () => false,
      signOut: () => undefined,
      snapshot: () => ({ status: 'signed-in' as const, displayName: null }),
      identitySession: () => session,
    },
    adapter: { startLogin: async () => ({ ok: false as const, code: 'login-in-progress' as const }) },
    callerBinding: CALLER,
    activeMatterContext: context,
    framePolicySnapshot: () => frame,
    // CTX-01B replica of index.ts: same port order, same refusal mapping
    // (`read-access-denied` → `active-context-denied`, everything else → `active-context-unavailable`).
    selectActiveMatter: async (candidate) => {
      const result = await selectActiveMatter({
        candidate,
        context,
        ports: {
          readActiveIdentitySession: () => session === null ? undefined : { sessionRef: session.sessionRef },
          authorizeMatterRead: (request) => policy.authorizeMatterRead(request),
          resolveCurrentRevision: ({ matterId }) => ({ matterId, revisionId: 'revision:one' }),
          resolveDefaultWorkspace: ({ matterId }) => ({ matterId, workspaceRef: 'workspace:one' }),
          readFreshWorkspaceFold: () => ({
            state: 'read' as const,
            entries: [{ workspaceId: 'workspace:one', path: '/controlled/root' }],
          }),
          snapshotFramePolicy: () => frame,
        },
      })
      if (result.ok) {
        return { state: 'selected' as const, context: { state: 'active' as const, ...result.projection } }
      }
      if (result.code === 'stale-context-generation') {
        return { state: 'refused' as const, code: 'active-context-stale' as const, retryable: true }
      }
      if (result.code === 'read-access-denied') {
        return { state: 'refused' as const, code: 'active-context-denied' as const, retryable: false }
      }
      return { state: 'refused' as const, code: 'active-context-unavailable' as const, retryable: true }
    },
    authorizeProjectionRead: (request) => policy.authorizeProjectionRead(request),
    matterRehydrate: () => ({ matter: {} as never, current: true }),
    matterLinks: () => ({
      state: 'read' as const,
      links: [{
        matterRef: 'matter:one',
        workspaceRef: 'workspace:one',
        workspacePath: '/controlled/root',
        linkedAt: '2026-10-05T10:00:00.000Z',
        isDefault: true,
      }],
      trail: [],
    }),
    workspaceList: async () => ({
      source: 'workspace-follow' as const,
      state: 'read' as const,
      reason: null,
      entries: [{
        workspaceId: 'workspace:one',
        path: '/controlled/root',
        title: 'Controlled root',
        sessionCount: 1,
        createdAt: '2026-10-05T10:00:00.000Z',
        updatedAt: '2026-10-05T10:00:00.000Z',
      }],
      order: ['workspace:one'],
      archivedSessions: 0,
      frames: 1,
      unapplied: 0,
    }),
    listFileCandidates,
    fileReferences: () => [reference],
    editDraftPrepareCreate: editDrafts.prepareCreate,
    search: searchProvider,
  })

  return {
    providers,
    frame,
    editDrafts,
    bridgeCalls,
    sourcePath,
    reference,
    listFileCandidates,
    searchProvider,
    authorizeMatterRead,
    authorizeProjectionRead,
    writePolicy,
    get: (path: string): Promise<Response> => handleSageServiceRequest(
      new Request(`dsh-app://app${path}`),
      { callerBinding: CALLER, providers },
    ),
    post: (path: string, body: unknown): Promise<Response> => handleSageServiceRequest(
      new Request(`dsh-app://app${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { callerBinding: CALLER, providers },
    ),
  }
}

describe('T03 authorized read path over the real kernel chain', () => {
  it('selects through the real policy and carries one candidate read across every admission stage to the provider', async () => {
    const harness = await createHarness()

    const select = await harness.post('/.sage/context/select', SELECT_BODY)
    expect(select.status).toBe(200)
    expect(await select.json()).toEqual(SELECTED_RECEIPT)
    // Selection-time authority ran through the shared policy with the bound session facts.
    expect(harness.authorizeMatterRead).toHaveBeenCalledTimes(1)
    expect(harness.authorizeMatterRead).toHaveBeenCalledWith({ sessionRef: 'session:one', matterId: 'matter:one' })

    const response = await harness.post('/.sage/workspace/files/candidates', { workspaceRoot: '/controlled/root', path: 'sub' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      state: 'read',
      code: null,
      entries: [{ name: 'alpha.md', path: 'sub/alpha.md', bytes: 42 }],
      truncated: false,
      path: 'sub',
    })
    // Read-time authority is the same policy object (hence the same bound-scope ledger), and the
    // raw provider ran exactly once with the router-parsed request.
    expect(harness.authorizeProjectionRead).toHaveBeenCalledTimes(1)
    expect(harness.authorizeProjectionRead).toHaveBeenCalledWith({
      sessionRef: 'session:one',
      matterId: 'matter:one',
      operation: 'workspace.files.list-candidates',
    })
    expect(harness.listFileCandidates).toHaveBeenCalledTimes(1)
    expect(harness.listFileCandidates).toHaveBeenCalledWith({ workspaceRoot: '/controlled/root', path: 'sub' })
  })

  it('refuses the selection with the denied code when the policy grants nothing', async () => {
    const harness = await createHarness()
    await harness.writePolicy(policyDocument({ grants: [] }))

    const response = await harness.post('/.sage/context/select', SELECT_BODY)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      state: 'refused',
      code: 'active-context-denied',
      retryable: false,
    })
    // The policy answered `denied` (not unavailable) for the granted membership.
    expect(harness.authorizeMatterRead).toHaveBeenCalledTimes(1)
    expect(harness.authorizeMatterRead.mock.results[0]?.value).toEqual({ state: 'denied' })
  })

  it('blocks a candidate naming another workspace root after a granted selection', async () => {
    const harness = await createHarness()
    const select = await harness.post('/.sage/context/select', SELECT_BODY)
    expect(await select.json()).toEqual(SELECTED_RECEIPT)

    const response = await harness.post('/.sage/workspace/files/candidates', { workspaceRoot: '/other/root', path: 'sub' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(DENIED_CANDIDATES_RECEIPT)
    // Policy allowed (so the refusal is the candidate-match denial) and the raw provider never ran.
    expect(harness.authorizeProjectionRead).toHaveBeenCalledTimes(1)
    expect(harness.authorizeProjectionRead.mock.results[0]?.value).toMatchObject({ state: 'allowed' })
    expect(harness.listFileCandidates).not.toHaveBeenCalled()
  })

  it('blocks the read as stale when the frame generation moves after selection', async () => {
    const harness = await createHarness()
    const select = await harness.post('/.sage/context/select', SELECT_BODY)
    expect(await select.json()).toEqual(SELECTED_RECEIPT)

    harness.frame.generation = 8

    const response = await harness.post('/.sage/workspace/files/candidates', { workspaceRoot: '/controlled/root', path: 'sub' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(STALE_CANDIDATES_RECEIPT)
    // The context still names frame generation 7; the fresh frame observation moved to 8.
    expect(harness.authorizeProjectionRead).toHaveBeenCalledTimes(1)
    expect(harness.listFileCandidates).not.toHaveBeenCalled()
  })

  it('blocks the read when the policy version drifts after selection', async () => {
    const harness = await createHarness()
    const select = await harness.post('/.sage/context/select', SELECT_BODY)
    expect(await select.json()).toEqual(SELECTED_RECEIPT)

    await harness.writePolicy(policyDocument({ version: '2' }))

    const response = await harness.post('/.sage/workspace/files/candidates', { workspaceRoot: '/controlled/root', path: 'sub' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(POLICY_DENIED_CANDIDATES_RECEIPT)
    // The fresh file re-read produced another digest, so read time denied the scope that
    // selection had minted under version 1.
    expect(harness.authorizeProjectionRead.mock.results[0]?.value).toEqual({ state: 'denied' })
    expect(harness.listFileCandidates).not.toHaveBeenCalled()
  })

  it('serves the device state aggregate only after the same granted selection, and still blocks search', async () => {
    const harness = await createHarness()
    const select = await harness.post('/.sage/context/select', SELECT_BODY)
    expect(await select.json()).toEqual(SELECTED_RECEIPT)

    // T03/A (user-authorised): the state aggregate rides the active-matter grant.
    const state = await harness.get('/.sage/state')
    expect(state.status).toBe(200)
    const body = await state.json()
    expect(body.activeContext.state).toBe('active')
    expect(body.workspaces.state).toBe('read')
    expect(body.workspaces.entries.map((entry: { workspaceId: string }) => entry.workspaceId)).toEqual(['workspace:one'])
    expect(body.matterLinks.state).toBe('read')
    expect(harness.authorizeProjectionRead).toHaveBeenCalledWith({
      sessionRef: 'session:one',
      matterId: 'matter:one',
      operation: 'state.read',
    })

    // Search spans multiple matters and global sessions: this policy carries no search grant,
    // so the read stops at read-policy with the typed envelope (even with a grant it would
    // stop at candidate match — its collection has no main-owned object resolver yet).
    const search = await harness.post('/.sage/search', { query: 'alpha' })
    expect(search.status).toBe(200)
    expect(await search.json()).toEqual({
      state: 'denied',
      code: 'projection-read-denied',
      stage: 'read-policy',
      retryable: false,
      correlation: CALLER.correlation,
    })
    expect(harness.searchProvider).not.toHaveBeenCalled()
  })

  it('refuses the selection as unavailable without a session and never evaluates read access', async () => {
    const harness = await createHarness({ session: null })

    const response = await harness.post('/.sage/context/select', SELECT_BODY)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      state: 'refused',
      code: 'active-context-unavailable',
      retryable: true,
    })
    // `identity-session-unavailable` maps to the unavailable code, and the policy provider
    // (authorizeMatterRead) was never invoked.
    expect(harness.authorizeMatterRead).not.toHaveBeenCalled()
  })

  it('blocks edit-draft creation before bridge reads when its projection grant is missing', async () => {
    const harness = await createHarness()
    expect(await (await harness.post('/.sage/context/select', SELECT_BODY)).json()).toEqual(SELECTED_RECEIPT)
    await harness.writePolicy(policyDocument({ grants: [
      { roleRef: 'role:owner', operation: 'matter.read', actionScope: 'matter.read', effectClass: 'local-read', requiresDecision: false },
    ] }))

    const response = await harness.post('/.sage/edit-drafts/create', { referenceId: harness.reference.referenceId })
    expect(await response.json()).toEqual(POLICY_DENIED_CANDIDATES_RECEIPT)
    expect(harness.bridgeCalls).toEqual({ stat: 0, read: 0 })
    expect(harness.editDrafts.list().drafts).toEqual([])
  })

  it('blocks edit-draft creation before bridge reads when the policy version moves after selection', async () => {
    const harness = await createHarness()
    expect(await (await harness.post('/.sage/context/select', SELECT_BODY)).json()).toEqual(SELECTED_RECEIPT)
    await harness.writePolicy(policyDocument({ version: '2' }))

    const response = await harness.post('/.sage/edit-drafts/create', { referenceId: harness.reference.referenceId })
    expect(await response.json()).toEqual(POLICY_DENIED_CANDIDATES_RECEIPT)
    expect(harness.bridgeCalls).toEqual({ stat: 0, read: 0 })
    expect(harness.editDrafts.list().drafts).toEqual([])
  })

  it('drops the prepared edit draft when its context changes during the source read', async () => {
    const harness = await createHarness({ invalidateContextDuringSourceRead: true })
    expect(await (await harness.post('/.sage/context/select', SELECT_BODY)).json()).toEqual(SELECTED_RECEIPT)

    const response = await harness.post('/.sage/edit-drafts/create', { referenceId: harness.reference.referenceId })
    expect(await response.json()).toEqual({
      state: 'unavailable', code: 'projection-read-unavailable', stage: 'post-read-freshness',
      retryable: true, correlation: CALLER.correlation,
    })
    expect(harness.bridgeCalls).toEqual({ stat: 1, read: 1 })
    expect(harness.editDrafts.list().drafts).toEqual([])
  })

  it('creates an edit draft through the selected policy scope and the production route', async () => {
    const harness = await createHarness()
    const select = await harness.post('/.sage/context/select', SELECT_BODY)
    expect(await select.json()).toEqual(SELECTED_RECEIPT)

    const response = await harness.post('/.sage/edit-drafts/create', { referenceId: harness.reference.referenceId })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      state: 'created',
      draft: { matterRef: 'matter:one', basedVersion: harness.reference.version, proposedText: 'source text' },
    })
    expect(harness.authorizeProjectionRead).toHaveBeenCalledWith({
      sessionRef: 'session:one', matterId: 'matter:one', operation: 'edit-drafts.create',
    })
    expect(harness.bridgeCalls).toEqual({ stat: 1, read: 1 })
    expect(harness.editDrafts.list().drafts).toHaveLength(1)
    expect(readFileSync(harness.sourcePath, 'utf8')).toBe('source text')
  })
})
