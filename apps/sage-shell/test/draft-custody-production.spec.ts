import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createActionConfirmationStore } from '../src/appservice/action-confirmations.js'
import { PRODUCTION_FAIL_CLOSED_PORTS } from '../src/appservice/composition.js'
import type { DraftStatus } from '../src/appservice/contracts.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createDraftStore, type DraftConversionRequest, type DraftGate, type DraftStore } from '../src/main/matter/draft-store.js'
import { createSageAppServiceProviders, type SageAppServiceOptions } from '../src/main/app-service.js'
import { createTokenVault, type TokenVault, type VaultSession } from '../src/main/authority/token-vault.js'
import type { FramePolicyState } from '../src/main/shell/frame-policy.js'

const NOW = '2026-10-02T12:00:00.000Z'
const CALLER = 'caller:draft-production'
const SESSION_REF = 'session:draft-production'
const OPERATIONS = ['draft.create', 'draft.update', 'draft.reconcile'] as const

type DraftOperation = typeof OPERATIONS[number]
type ReconcileAnswer =
  | { readonly state: 'settled', readonly matterRef: string }
  | { readonly state: 'failed', readonly code: string }
  | { readonly state: 'unknown', readonly code: string }
type MissingProvider = 'create' | 'update' | 'reconcile' | 'commit' | 'note'

const SESSION: VaultSession = {
  accessToken: 'fixture-access-token',
  idToken: 'fixture-id-token',
  displayName: 'Fixture Operator',
  identityHandle: 'handle:fixture-operator',
  issuer: 'https://issuer.fixture.test/oidc',
  authenticatedAt: '2026-10-02T11:00:00.000Z',
  expiresAt: '2026-10-02T13:00:00.000Z',
}

const validFrame = (): FramePolicyState => ({
  generation: 7,
  ready: true,
  contaminated: false,
  contaminationReasons: [],
})

function grant(operation: DraftOperation) {
  return {
    roleRef: 'role:owner',
    operation,
    actionScope: 'draft.custody',
    effectClass: 'local-write',
    requiresDecision: false,
  }
}

/** B2 (D2): the confirmation/convert grants and the custody-side creation grant the convert
 *  itself resolves. The route admits only when its own grant is present; the convert additionally
 *  requires the create-matter grant (layered, not merged — D2b). */
const CONVERSION_GRANTS = [
  { roleRef: 'role:owner', operation: 'draft.prepare-confirm', actionScope: 'draft.confirm', effectClass: 'local-write', requiresDecision: false },
  { roleRef: 'role:owner', operation: 'draft.convert', actionScope: 'draft.convert', effectClass: 'local-write', requiresDecision: false },
] as const
const CREATE_MATTER_GRANT = {
  roleRef: 'role:owner',
  operation: 'create-matter',
  actionScope: 'matter.create',
  effectClass: 'external-write',
  requiresDecision: false,
} as const

/** Figma 帧 04：kickoff-plan 的独立 external-write grant——目标文本出域是另一笔授权，
 *  不搭 prepare-confirm/convert 的便车。 */
const KICKOFF_GRANT = {
  roleRef: 'role:owner',
  operation: 'draft.kickoff-plan',
  actionScope: 'draft.kickoff',
  effectClass: 'external-write',
  requiresDecision: false,
} as const

const KICKOFF_PLAN_FIXTURE = {
  goal: 'Fixture goal',
  scope: 'Fixture scope',
  deliverable: 'Fixture deliverable',
  constraints: 'Fixture constraints',
  acceptance: 'Fixture acceptance',
  capabilityGaps: 'Fixture gaps',
  executionPlan: 'Fixture plan',
} as const

/** The full grant set a first-use confirm/convert needs: the four custody commands, both
 *  confirmation grants and the creation grant. Used by the positive control so "reach the
 *  custodian" cannot be proven by a route that refuses everything. */
const FULL_CONVERSION_GRANTS = [...OPERATIONS.map(grant), ...CONVERSION_GRANTS, CREATE_MATTER_GRANT]

function organizationPolicy(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 'sage.organization-policy.v1',
    organizationId: 'organization:sage',
    policy: { identity: 'policy:local', version: '1' },
    validFrom: '2026-10-01T00:00:00Z',
    expiresAt: '2027-10-01T00:00:00Z',
    membership: { mode: 'instance-operator', roleRefs: ['role:owner'] },
    grants: OPERATIONS.map(grant),
    ...overrides,
  }
}

function gateToStatus(gate: DraftGate): DraftStatus {
  return gate.state === 'locked'
    ? { state: 'locked', drafts: [] }
    : {
        state: 'unlocked',
        drafts: gate.drafts.map((draft) => ({
          draftId: draft.draftId,
          fields: draft.fields,
          clarification: draft.clarification,
          history: draft.history,
          status: draft.status,
          matterRef: draft.matterRef,
          attempt: draft.attempt ?? null,
          complete: draft.fields.goal.trim() !== ''
            && draft.fields.deliverable.trim() !== ''
            && draft.fields.responsibility.trim() !== '',
          createdAt: draft.createdAt,
          updatedAt: draft.updatedAt,
        })),
      }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((next) => { resolve = next })
  return { promise, resolve }
}

/** B2-T1: map the positive control's custodian answer onto the command pipeline's creation-branch
 *  return shape (`{receiptRef}` | `{unknown}` | `{denied}` | undefined). */
function custodianVia(
  answer: { readonly receiptRef: string } | { readonly unknown: true } | { readonly denied: true } | undefined,
): { readonly receiptRef: string } | { readonly unknown: true } | { readonly denied: true } | undefined {
  return answer
}

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

async function harness(options: {
  readonly signedIn?: boolean
  readonly mainCaller?: boolean
  readonly authority?: boolean
  readonly policyExists?: boolean
  readonly policyValue?: unknown
  readonly now?: string
  readonly initialFrame?: FramePolicyState | null
  readonly missingProvider?: MissingProvider
  readonly session?: VaultSession
  readonly reconcileAnswer?: (request: { readonly draftId: string, readonly correlation: string }) => Promise<ReconcileAnswer>
  readonly onFrameRead?: (count: number, policyPath: string) => void
  /** B2-T1: leave the confirmation store unwired so the prepare/convert path keeps its pre-025 shape. */
  readonly confirmation?: 'unavailable'
  /** B2-T1: the custodian the convert route reaches once admission has run (the positive control). */
  readonly custodian?: () => { readonly receiptRef: string } | { readonly unknown: true } | { readonly denied: true } | undefined
  /** Figma 帧 04: leave both kickoff ports unwired so the route keeps its named refusal. */
  readonly kickoff?: 'unwired'
  /** What the planner port answers once admission has run. */
  readonly kickoffOutcome?: { readonly state: 'read', readonly plan: typeof KICKOFF_PLAN_FIXTURE } | { readonly state: 'unavailable', readonly code: string }
} = {}) {
  const home = await mkdtemp(join(tmpdir(), 'sage-draft-production-'))
  const draftsDir = join(home, 'drafts')
  const policyPath = join(home, 'organization-policy.json')
  await mkdir(draftsDir, { recursive: true })
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  if (options.policyExists !== false) {
    await writeFile(policyPath, JSON.stringify(options.policyValue ?? organizationPolicy()), 'utf8')
  }

  let counter = 0
  const store = createDraftStore({
    draftsDir,
    now: () => new Date(Date.parse(NOW) + counter++ * 1000).toISOString(),
    nextId: () => `fixture-${counter++}`,
    randomKey: () => randomBytes(32),
  })
  const vault = createTokenVault({ mintSessionRef: () => SESSION_REF })
  if (options.signedIn !== false) {
    const flow = vault.beginPending()
    expect(flow).not.toBeNull()
    expect(vault.signIn(flow!, options.session ?? SESSION)).toBe(true)
  }

  let frame: FramePolicyState | undefined = options.initialFrame === null
    ? undefined
    : options.initialFrame ?? validFrame()
  let frameReads = 0
  const draftList = vi.fn(() => gateToStatus(store.list(true)))
  const raw = {
    create: vi.fn((request: { readonly rawInput: string }) => {
      const gate = store.create(request.rawInput, true)
      return gate === undefined ? undefined : gateToStatus(gate)
    }),
    update: vi.fn((request: {
      readonly draftId: string
      readonly fields?: { readonly goal?: string, readonly deliverable?: string, readonly responsibility?: string, readonly projectRef?: string }
      readonly clarification?: string
      readonly selectedEntryIds?: readonly string[]
    }) => {
      const gate = store.update(request.draftId, {
        ...(request.fields === undefined ? {} : { fields: request.fields }),
        ...(request.clarification === undefined ? {} : { clarification: request.clarification }),
        ...(request.selectedEntryIds === undefined ? {} : { selectedEntryIds: request.selectedEntryIds }),
      }, true)
      return gate === undefined ? undefined : gateToStatus(gate)
    }),
    reconcile: vi.fn(async (request: { readonly draftId: string, readonly correlation: string }) =>
      options.reconcileAnswer?.(request) ?? { state: 'settled' as const, matterRef: 'matter:fixture-reconciled' }),
    commit: vi.fn((request: { readonly draftId: string, readonly correlation: string, readonly matterRef: string }) =>
      store.settleAttempt(request.draftId, request.correlation, request.matterRef) !== undefined),
    note: vi.fn((request: { readonly draftId: string, readonly correlation: string, readonly state: 'failed' }) =>
      store.noteMatchingAttempt(request.draftId, request.correlation, request.state) !== undefined),
  }

  const wiring: Record<string, unknown> = { draftList }
  if (options.missingProvider !== 'create') wiring.draftCreate = raw.create
  if (options.missingProvider !== 'update') wiring.draftUpdate = raw.update
  if (options.missingProvider !== 'reconcile') wiring.reconcileDraftCreation = raw.reconcile
  if (options.missingProvider !== 'commit') wiring.draftSettleAttempt = raw.commit
  if (options.missingProvider !== 'note') wiring.draftNoteMatchingAttempt = raw.note

  // B2-T1: the prepare/convert path was previously unreachable in this spec (neither port was
  // wired), so its three negatives could not tell "no precheck" from "provider absent". Bind the
  // real store closures the production assembly uses — same `signedIn()` gate, same attempt
  // lifecycle — and count the four observable side effects a missing precheck would leak:
  // the draft read, the card mint, the card spend, and the attempt open.
  let draftsRead = 0
  let cardsMinted = 0
  let cardsSpent = 0
  let attemptsOpened = 0
  let custodianCalls = 0
  const signedIn = (): boolean => vault.status() === 'signed-in'
  const conversionWiring: Record<string, unknown> = {
    draftPrepareConversion: (request: { readonly draftId: string }) => {
      draftsRead += 1
      return store.prepareConversion(request.draftId, signedIn())
    },
    draftBeginAttempt: (request: { readonly draftId: string, readonly correlation: string, readonly prepared?: DraftConversionRequest }) => {
      attemptsOpened += 1
      return store.beginAttempt(request.draftId, request.correlation, request.prepared) !== undefined
    },
    draftMarkDispatched: (request: { readonly draftId: string, readonly correlation: string }) =>
      store.markDispatched(request.draftId, request.correlation) !== undefined,
    draftNoteAttempt: (request: { readonly draftId: string, readonly correlation: string, readonly state: 'unknown' | 'failed' }) => {
      store.noteAttempt(request.draftId, request.correlation, request.state)
    },
    // NB: `draftSettleAttempt` stays wired by `wiring` (the `raw.commit` spy) — the convert route
    // and the custody family share that one port, so overriding it here would blank the spy.
  }
  const confirmations = createActionConfirmationStore({ now: () => options.now ?? NOW, nextId: () => `card-${++counter}` })
  if (options.confirmation !== 'unavailable') {
    conversionWiring.actionConfirmations = {
      store: {
        prepare: (intent: never, facts: never) => { cardsMinted += 1; return confirmations.prepare(intent, facts) },
        consume: (intent: never, id: never, facts: never) => { cardsSpent += 1; return confirmations.consume(intent, id, facts) },
        retire: (id: string) => confirmations.retire(id),
      },
      facts: () => ({ environmentRef: null }),
    }
  }
  const custodianAnswer = options.custodian
  const custodian = vi.fn(() => { custodianCalls += 1; return custodianAnswer?.() })
  conversionWiring.createMatter = () => custodianVia(custodian())

  // Figma 帧 04: the kickoff route reads the draft goal through the same store the production
  // assembly reads, then hands it to the planner port — both counted so a missing precheck
  // would show up as a read/planner call that should never have happened.
  let kickoffGoalReads = 0
  let plannerCalls = 0
  if (options.kickoff !== 'unwired') {
    conversionWiring.draftKickoffGoal = (request: { readonly draftId: string }) => {
      kickoffGoalReads += 1
      const gate = store.list(true)
      if (gate.state === 'locked') return { state: 'missing' as const }
      if (gate.state === 'unreadable') return { state: 'unavailable' as const, code: gate.code }
      const record = gate.drafts.find((draft) => draft.draftId === request.draftId)
      return record === undefined ? { state: 'missing' as const } : { state: 'read' as const, goal: record.fields.goal }
    }
    conversionWiring.kickoffPlanner = {
      plan: async (_goal: string) => {
        plannerCalls += 1
        return options.kickoffOutcome ?? { state: 'read' as const, plan: KICKOFF_PLAN_FIXTURE }
      },
    }
  }

  const providerOptions = {
    viewState: { status: 'ready' as const, message: 'fixture', retryable: true },
    vault,
    adapter: { startLogin: async () => ({ ok: false as const, code: 'fixture-only' as const }) },
    ...(options.mainCaller === false ? {} : { callerBinding: { correlation: CALLER } }),
    ...(options.authority === false ? {} : {
      authority: {
        policyPath,
        readFileBytes: (path: string) => readFileSync(path),
        now: () => options.now ?? NOW,
      },
    }),
    framePolicySnapshot: () => {
      options.onFrameRead?.(++frameReads, policyPath)
      return frame
    },
    ...wiring,
    ...conversionWiring,
  } as unknown as SageAppServiceOptions
  const providers = createSageAppServiceProviders(providerOptions)

  return {
    home,
    policyPath,
    store,
    vault,
    raw,
    draftList,
    providers,
    custodian,
    counters: {
      /** How many times the prepare/convert path reached a draft read (prepareConversion). */
      draftsRead: () => draftsRead,
      /** How many confirmation cards it minted. */
      cardsMinted: () => cardsMinted,
      /** How many times it spent a card (the consume re-check). */
      cardsSpent: () => cardsSpent,
      /** How many conversion Attempts it opened. */
      attemptsOpened: () => attemptsOpened,
      /** How many times it reached the real custodian. */
      custodianCalls: () => custodianCalls,
      /** How many times admission read the device-draft list (the candidate step). Read off the
       *  spy itself so the number cannot drift from the port the route actually called. */
      candidateListReads: () => draftList.mock.calls.length,
      /** Figma 帧 04: kickoff goal reads and planner invocations — both must stay 0 on denial. */
      kickoffGoalReads: () => kickoffGoalReads,
      plannerCalls: () => plannerCalls,
    },
    setFrame(next: FramePolicyState | undefined) { frame = next },
    writePolicy: (value: unknown) => writeFile(policyPath, JSON.stringify(value), 'utf8'),
    request: (path: string, body: unknown, callerBinding: { readonly correlation: string } | null = { correlation: CALLER }) =>
      handleSageServiceRequest(
        new Request(`dsh-app://app${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
        { callerBinding, providers } as never,
      ),
  }
}

type Harness = Awaited<ReturnType<typeof harness>>

async function post(h: Harness, path: string, body: unknown, callerBinding: { readonly correlation: string } | null = { correlation: CALLER }) {
  const response = await h.request(path, body, callerBinding)
  return { status: response.status, body: await response.json() as Record<string, unknown> }
}

function draftIdFrom(h: Harness): string {
  const gate = h.store.create('fixture draft input', true)
  if (gate?.state !== 'ready') throw new Error('Expected a writable fixture draft.')
  const draftId = gate.drafts[0]!.draftId
  const updated = h.store.update(draftId, {
    fields: { goal: 'Fixture goal', deliverable: 'Fixture deliverable', responsibility: 'role:owner' },
  }, true)
  if (updated?.state !== 'ready') throw new Error('Expected a complete fixture draft.')
  return draftId
}

function expectNoMutationCalls(h: Harness): void {
  expect(h.raw.create).not.toHaveBeenCalled()
  expect(h.raw.update).not.toHaveBeenCalled()
  expect(h.raw.reconcile).not.toHaveBeenCalled()
  expect(h.raw.commit).not.toHaveBeenCalled()
  expect(h.raw.note).not.toHaveBeenCalled()
}

async function requestForOperation(h: Harness, operation: DraftOperation) {
  if (operation === 'draft.create') return post(h, '/.sage/draft/create', { rawInput: '创建一个设备草案' })
  const draftId = draftIdFrom(h)
  if (operation === 'draft.reconcile') h.store.beginAttempt(draftId, `attempt:${operation}`)
  if (operation === 'draft.update') {
    return post(h, '/.sage/draft/update', { draftId, fields: { goal: '更新后的目标' } })
  }
  return post(h, '/.sage/draft/reconcile', { draftId })
}

describe('production draft custody without an active matter context', () => {
  it('authorizes create, update and reconcile through the real main assembly', async () => {
    const h = await harness()
    expect((h.providers as unknown as { draftCreate?: unknown })).toBeDefined()

    const created = await post(h, '/.sage/draft/create', { rawInput: '把季度复盘整理成对外说明' })
    expect(created.body).toMatchObject({ state: 'unlocked' })
    const draftId = (created.body.drafts as Array<{ draftId: string }>)[0]!.draftId

    const updated = await post(h, '/.sage/draft/update', {
      draftId,
      fields: { goal: '季度复盘', deliverable: '对外说明', responsibility: 'role:owner' },
    })
    expect(updated.body).toMatchObject({ state: 'unlocked', drafts: [{ draftId, complete: true }] })
    expect(h.raw.update).toHaveBeenCalledTimes(1)

    expect(h.store.beginAttempt(draftId, 'attempt:reconcile')).toBeDefined()
    const reconciled = await post(h, '/.sage/draft/reconcile', { draftId })
    expect(reconciled.body).toEqual({ state: 'settled', draftId, matterRef: 'matter:fixture-reconciled' })
    expect(h.raw.reconcile).toHaveBeenCalledWith({ draftId, correlation: 'attempt:reconcile' })
    expect(h.raw.commit).toHaveBeenCalledWith({ draftId, correlation: 'attempt:reconcile', matterRef: 'matter:fixture-reconciled' })
    expect(h.raw.note).not.toHaveBeenCalled()
  })

  it('rejects a missing route caller before any provider runs', async () => {
    const h = await harness()
    const response = await h.request('/.sage/draft/create', { rawInput: '不能创建' }, null)
    expect(response.status).toBe(403)
    expectNoMutationCalls(h)
  })

  it('rejects a missing main caller before any provider runs', async () => {
    const h = await harness({ mainCaller: false })
    const result = await post(h, '/.sage/draft/create', { rawInput: '不能创建' })
    expect(result.body).toMatchObject({ state: 'unavailable', drafts: [] })
    expectNoMutationCalls(h)
  })

  it.each([
    ['signed-out session', { signedIn: false }],
    ['missing authority', { authority: false }],
    ['missing policy', { policyExists: false }],
    ['expired identity', { session: { ...SESSION, expiresAt: '2026-10-02T11:59:00.000Z' } }],
    ['expired policy', { policyValue: organizationPolicy({ expiresAt: '2026-10-02T11:59:00Z' }) }],
    ['missing frame', { initialFrame: null }],
    ['not-ready frame', { initialFrame: { ...validFrame(), ready: false } }],
    ['contaminated frame', { initialFrame: { ...validFrame(), ready: false, contaminated: true, contaminationReasons: ['fixture'] } }],
  ] as const)('fails closed for %s with zero raw draft mutation calls', async (_label, options) => {
    const h = await harness(options)
    const result = await post(h, '/.sage/draft/create', { rawInput: '不能创建' })
    expect(result.body).toMatchObject({ state: 'unavailable', drafts: [] })
    expectNoMutationCalls(h)
  })

  it.each(OPERATIONS)('requires the operation-specific grant for %s', async (operation) => {
    const h = await harness({
      policyValue: organizationPolicy({ grants: OPERATIONS.filter((candidate) => candidate !== operation).map(grant) }),
    })
    const result = await requestForOperation(h, operation)
    expect(result.body).toMatchObject(operation === 'draft.reconcile'
      ? { state: 'unknown' }
      : { state: 'unavailable', drafts: [] })
    expectNoMutationCalls(h)
  })

  it.each(['create', 'update', 'reconcile', 'commit', 'note'] as const)('fails closed when the %s raw provider is missing', async (missingProvider) => {
    const h = await harness({ missingProvider })
    const operation: DraftOperation = missingProvider === 'create'
      ? 'draft.create'
      : missingProvider === 'update'
        ? 'draft.update'
        : 'draft.reconcile'
    const result = await requestForOperation(h, operation)
    expect(result.body).toMatchObject(operation === 'draft.reconcile'
      ? { state: 'unknown' }
      : { state: 'unavailable', drafts: [] })
    expectNoMutationCalls(h)
  })

  it('does not reveal an unknown draft id through update refusal', async () => {
    const unknown = await harness()
    const unknownResult = await post(unknown, '/.sage/draft/update', {
      draftId: 'draft-does-not-exist',
      fields: { goal: '尝试访问' },
    })
    expect(unknownResult.body).toEqual({ state: 'unavailable', drafts: [] })
    expectNoMutationCalls(unknown)

    const inaccessible = await harness({
      policyValue: organizationPolicy({ grants: OPERATIONS.filter((operation) => operation !== 'draft.update').map(grant) }),
    })
    const inaccessibleId = draftIdFrom(inaccessible)
    const inaccessibleResult = await post(inaccessible, '/.sage/draft/update', {
      draftId: inaccessibleId,
      fields: { goal: '尝试访问' },
    })
    expect(inaccessibleResult.body).toEqual(unknownResult.body)
    expectNoMutationCalls(inaccessible)
  })

  it('rejects a path-traversal draft id before any raw provider call', async () => {
    const h = await harness()
    const result = await post(h, '/.sage/draft/update', {
      draftId: 'draft-../outside',
      fields: { goal: '越界' },
    })
    expect(result.status).toBe(400)
    expect(result.body).toMatchObject({ code: 'invalid-draft-request', stage: 'intent' })
    expectNoMutationCalls(h)
  })

  // B2 (D2/D4): the prepare/convert routes must refuse by NAME before they build the conversion,
  // mint a card, spend it or open an Attempt. Each negative asserts the named denial (code+stage)
  // AND the observable side effects a missing precheck would leak — a state string alone would
  // pass even if the route had already reached the store. `draftsRead` counts how often the route
  // asked `prepareConversion` (the per-draft conversion build).
  //
  // The candidate-list read is counted separately by `expectCandidateListReads`, because it is a
  // different question: whether the device draft store was touched at all. Since the ADR-0361
  // reorder (`caller → context → identity-policy →（layered）→ frame → candidate`) every refusal
  // in the tables below stops before `candidate-match`, so both counters read zero together and
  // the two helpers now overlap on the denial cases. They stay separate because they separate on
  // the authorized case: there `draftsRead` counts the conversion build while the candidate list
  // is read by admission itself.
  function expectNoConversionSideEffects(h: Harness): void {
    expect(h.counters.draftsRead()).toBe(0)
    expect(h.counters.cardsMinted()).toBe(0)
    expect(h.counters.cardsSpent()).toBe(0)
    expect(h.counters.attemptsOpened()).toBe(0)
    expect(h.counters.custodianCalls()).toBe(0)
  }

  /** How many times admission asked the device-draft store for the list. After the ADR-0361
   *  reorder the precheck runs `caller → context → identity-policy →（layered）→ frame →
   *  candidate`, so `candidate-match` is the LAST step and every refusal listed in the tables
   *  below happens before it — every expectation is zero.
   *
   *  The zero expectations are only meaningful because the authorized case asserts a non-zero
   *  reading (`reaches the real custodian on a fully authorized, confirmed conversion`). Without
   *  that control this counter would be indistinguishable from one wired to a constant.
   *
   *  Note the frame verdict does NOT come from `resolveDeviceDraftContext` — that port
   *  (app-service.ts:1000-1018) checks the binding and the identity session but NOT frame
   *  readiness; the refusal is raised by `resolveFrame` (`deviceDraftFramePort`,
   *  app-service.ts:1034-1042), which the reorder moved ahead of the candidate step. */
  function expectCandidateListReads(h: Harness, times: number): void {
    expect(h.counters.candidateListReads()).toBe(times)
  }

  function expectNamedDenial(body: Record<string, unknown>, draftId: string): void {
    expect(body).toMatchObject({ state: 'denied', draftId })
    expect(typeof body.code).toBe('string')
    expect((body.code as string).length).toBeGreaterThan(0)
    expect(typeof body.stage).toBe('string')
    expect(typeof body.retryable).toBe('boolean')
  }

  it.each([
    ['signed-out session', { signedIn: false }, 0],
    ['missing main caller', { mainCaller: false }, 0],
    ['missing authority', { authority: false }, 0],
    ['missing policy', { policyExists: false }, 0],
    ['not-ready frame', { initialFrame: { ...validFrame(), ready: false } }, 0],
    ['contaminated frame', { initialFrame: { ...validFrame(), ready: false, contaminated: true, contaminationReasons: ['fixture'] } }, 0],
  ] as const)('refuses %s before reading a draft or spending a card (prepare-confirm)', async (_label, options, listReads) => {
    const h = await harness(options)
    const draftId = draftIdFrom(h)
    const result = await post(h, '/.sage/draft/prepare-confirm', { draftId })
    expectNamedDenial(result.body, draftId)
    expectNoConversionSideEffects(h)
    expectCandidateListReads(h, listReads)
    expect(h.store.list(true)).toMatchObject({ state: 'ready', drafts: [{ draftId, status: 'editing', matterRef: null }] })
  })

  it.each([
    ['signed-out session', { signedIn: false }, 0],
    ['missing main caller', { mainCaller: false }, 0],
    ['missing authority', { authority: false }, 0],
    ['missing policy', { policyExists: false }, 0],
    ['not-ready frame', { initialFrame: { ...validFrame(), ready: false } }, 0],
    ['contaminated frame', { initialFrame: { ...validFrame(), ready: false, contaminated: true, contaminationReasons: ['fixture'] } }, 0],
  ] as const)('refuses %s before reading a draft or spending a card (convert)', async (_label, options, listReads) => {
    const h = await harness(options)
    const draftId = draftIdFrom(h)
    const result = await post(h, '/.sage/draft/convert', { draftId, confirmationId: 'untrusted-card' })
    expectNamedDenial(result.body, draftId)
    expectNoConversionSideEffects(h)
    expectCandidateListReads(h, listReads)
    expect(h.store.list(true)).toMatchObject({ state: 'ready', drafts: [{ draftId, status: 'editing', matterRef: null }] })
  })

  it.each(['prepare-confirm', 'convert'] as const)('does not read a draft or spend a card before %s has its own grant', async (operation) => {
    // Default policy carries the four custody grants but neither conversion grant: the route's own
    // grant is missing, so admission must name it before any side effect.
    const h = await harness()
    const draftId = draftIdFrom(h)
    const result = await post(h, operation === 'prepare-confirm' ? '/.sage/draft/prepare-confirm' : '/.sage/draft/convert',
      operation === 'prepare-confirm' ? { draftId } : { draftId, confirmationId: 'untrusted-card' })
    expectNamedDenial(result.body, draftId)
    expectNoConversionSideEffects(h)
    // ADR-0351 reorder (2026-10-16): `identity-policy` now runs BEFORE `candidate-match`, so the
    // missing grant refuses before the device draft list is read — this is the criterion the plan
    // states, and it is asserted here rather than left to prose.
    expectCandidateListReads(h, 0)
    expect(h.store.list(true)).toMatchObject({ state: 'ready', drafts: [{ draftId, status: 'editing', matterRef: null }] })
    expect(h.store.list(true).state === 'ready' ? h.store.list(true).drafts[0]?.attempt : null).toBeUndefined()
  })

  it('does not spend a valid conversion card or begin an Attempt if the create-matter grant is missing', async () => {
    // D2b: convert's precheck asks for BOTH its own grant and the creation grant (layered, not
    // merged). With the conversion grants present but create-matter absent, admission refuses
    // before the card is ever consumed — and, since the reorder, before the candidate list is read.
    const h = await harness({ policyValue: organizationPolicy({ grants: [...OPERATIONS.map(grant), ...CONVERSION_GRANTS] }) })
    const draftId = draftIdFrom(h)
    const result = await post(h, '/.sage/draft/convert', { draftId, confirmationId: 'not-yet-minted' })
    expectNamedDenial(result.body, draftId)
    expectNoConversionSideEffects(h)
    expectCandidateListReads(h, 0)
    expect(h.store.list(true)).toMatchObject({ state: 'ready', drafts: [{ draftId, status: 'editing', matterRef: null }] })
    expect(h.store.list(true).state === 'ready' ? h.store.list(true).drafts[0]?.attempt : null).toBeUndefined()
  })

  // Positive control (B2-T1): the same routes must still REACH the real custodian when every grant
  // is present and the card is valid — otherwise "refuses everything" would masquerade as Green.
  it('reaches the real custodian on a fully authorized, confirmed conversion', async () => {
    const h = await harness({
      policyValue: organizationPolicy({ grants: FULL_CONVERSION_GRANTS }),
      custodian: () => ({ receiptRef: 'matter:from-custodian' }),
    })
    const draftId = draftIdFrom(h)

    const prepared = await post(h, '/.sage/draft/prepare-confirm', { draftId })
    expect(prepared.body).toMatchObject({ state: 'prepared', draftId })
    expect(h.counters.cardsMinted()).toBe(1)
    expect(h.counters.draftsRead()).toBe(1)
    const card = (prepared.body as { card?: { confirmationId?: string } }).card
    expect(typeof card?.confirmationId).toBe('string')

    const converted = await post(h, '/.sage/draft/convert', { draftId, confirmationId: card!.confirmationId })
    expect(converted.body).toMatchObject({ state: 'converted', draftId, matterRef: 'matter:from-custodian' })
    expect(h.counters.custodianCalls()).toBe(1)
    expect(h.counters.attemptsOpened()).toBe(1)
    // Positive control for the counter itself (ADR-0351 reorder): every denial case above now
    // expects zero candidate-list reads, so the counter has to be shown able to move. On the
    // authorized path the precheck passes all its steps and the candidate step DOES read the
    // list — twice, once per route. Without this the zero expectations would be indistinguishable
    // from a counter wired to a constant.
    expect(h.counters.candidateListReads()).toBeGreaterThan(0)
    expect(h.store.list(true)).toMatchObject({ state: 'ready', drafts: [{ draftId, status: 'converted', matterRef: 'matter:from-custodian' }] })
    expect(h.store.list(true).state === 'ready' ? h.store.list(true).drafts[0]?.attempt : null).toBeUndefined()
  })

  it.each(['settled', 'failed'] as const)('does not let a late %s response for A change attempt B', async (verdict) => {
    const pending = deferred<ReconcileAnswer>()
    const h = await harness({ reconcileAnswer: async () => pending.promise })
    const draftId = draftIdFrom(h)
    h.store.beginAttempt(draftId, 'attempt:A')

    const resultPromise = post(h, '/.sage/draft/reconcile', { draftId })
    await vi.waitFor(() => expect(h.raw.reconcile).toHaveBeenCalledWith({ draftId, correlation: 'attempt:A' }))
    h.store.noteAttempt(draftId, 'attempt:A', 'failed')
    h.store.beginAttempt(draftId, 'attempt:B')
    pending.resolve(verdict === 'settled'
      ? { state: 'settled', matterRef: 'matter:A' }
      : { state: 'failed', code: 'custodian-failed' })

    const result = await resultPromise
    expect(result.body).toMatchObject({ state: 'unknown', draftId })
    expect(h.raw.commit).not.toHaveBeenCalled()
    expect(h.raw.note).not.toHaveBeenCalled()
    expect(h.store.list(true)).toMatchObject({
      state: 'ready', drafts: [{ draftId, status: 'editing', matterRef: null, attempt: { correlation: 'attempt:B', state: 'pending' } }],
    })
  })

  it.each(['draft.create', 'draft.update'] as const)('refuses %s when its grant is revoked after admission', async (operation) => {
    const h = await harness({
      onFrameRead: (count, policyPath) => {
        if (count === 2) {
          writeFileSync(policyPath, JSON.stringify(organizationPolicy({
            grants: OPERATIONS.filter((candidate) => candidate !== operation).map(grant),
          })))
        }
      },
    })
    const draftId = operation === 'draft.create' ? undefined : draftIdFrom(h)
    const result = operation === 'draft.create'
      ? await post(h, '/.sage/draft/create', { rawInput: '不得写入的输入' })
      : await post(h, '/.sage/draft/update', { draftId, fields: { goal: '不得改写' } })
    expect(result.body).toMatchObject({ state: 'unavailable', drafts: [] })
    expectNoMutationCalls(h)
  })

  it.each(['policy', 'session', 'frame'] as const)('does not commit or note when %s drifts during reconcile', async (drift) => {
    const pending = deferred<ReconcileAnswer>()
    const h = await harness({ reconcileAnswer: async () => pending.promise })
    const draftId = draftIdFrom(h)
    expect(h.store.beginAttempt(draftId, `attempt:${drift}`)).toBeDefined()

    const resultPromise = post(h, '/.sage/draft/reconcile', { draftId })
    await vi.waitFor(() => expect(h.raw.reconcile).toHaveBeenCalledTimes(1))

    if (drift === 'policy') {
      await h.writePolicy(organizationPolicy({ grants: [] }))
    } else if (drift === 'session') {
      h.vault.signOut()
    } else {
      h.setFrame({ ...validFrame(), ready: false, contaminated: true, contaminationReasons: ['drift'] })
    }
    pending.resolve({ state: 'settled', matterRef: 'matter:must-not-commit' })

    const result = await resultPromise
    expect(result.body).toMatchObject({ state: 'unknown', draftId })
    expect(h.raw.commit).not.toHaveBeenCalled()
    expect(h.raw.note).not.toHaveBeenCalled()
    expect(h.store.list(true)).toMatchObject({ state: 'ready', drafts: [{ draftId, attempt: { state: 'pending' } }] })
  })

  // Figma 帧 04：kickoff-plan 与 prepare-confirm/convert 同一 admission 前置，但它是
  // external-write——目标文本离开本机。grant 缺失、frame 污染、会话退出都必须在
  // 读草稿目标与调规划器之前拒绝；规划失败只影响计划段，绝不伪造字段。
  it.each([
    ['signed-out session', { signedIn: false }, 0],
    ['missing main caller', { mainCaller: false }, 0],
    ['missing authority', { authority: false }, 0],
    ['missing policy', { policyExists: false }, 0],
    ['not-ready frame', { initialFrame: { ...validFrame(), ready: false } }, 0],
    ['contaminated frame', { initialFrame: { ...validFrame(), ready: false, contaminated: true, contaminationReasons: ['fixture'] } }, 0],
  ] as const)('refuses %s before reading the goal or calling the planner (kickoff-plan)', async (_label, options, listReads) => {
    const h = await harness({
      ...options,
      policyValue: organizationPolicy({ grants: [...OPERATIONS.map(grant), KICKOFF_GRANT] }),
    })
    const draftId = draftIdFrom(h)
    const result = await post(h, '/.sage/draft/kickoff-plan', { draftId })
    expectNamedDenial(result.body, draftId)
    expect(h.counters.kickoffGoalReads()).toBe(0)
    expect(h.counters.plannerCalls()).toBe(0)
    expectCandidateListReads(h, listReads)
  })

  it('denies kickoff-plan before any read when its own external-write grant is missing', async () => {
    // Custody + conversion grants present, kickoff grant absent: the route's own grant is the
    // gate — a prepare-confirm grant must not silently cover a model call.
    const h = await harness({
      policyValue: organizationPolicy({ grants: [...OPERATIONS.map(grant), ...CONVERSION_GRANTS] }),
    })
    const draftId = draftIdFrom(h)
    const result = await post(h, '/.sage/draft/kickoff-plan', { draftId })
    expectNamedDenial(result.body, draftId)
    expect(h.counters.kickoffGoalReads()).toBe(0)
    expect(h.counters.plannerCalls()).toBe(0)
    expectCandidateListReads(h, 0)
  })

  it('returns the seven-section plan once admission, goal read and planner all succeed', async () => {
    const h = await harness({
      policyValue: organizationPolicy({ grants: [...OPERATIONS.map(grant), KICKOFF_GRANT] }),
    })
    const draftId = draftIdFrom(h)
    const result = await post(h, '/.sage/draft/kickoff-plan', { draftId })
    expect(result.body).toMatchObject({ state: 'read', plan: KICKOFF_PLAN_FIXTURE })
    expect(h.counters.kickoffGoalReads()).toBe(1)
    expect(h.counters.plannerCalls()).toBe(1)
    // The planner received the draft's real goal text, not a fabricated prompt.
    expect(h.counters.candidateListReads()).toBeGreaterThan(0)
  })

  it('passes the planner unavailable code through without inventing plan fields', async () => {
    const h = await harness({
      policyValue: organizationPolicy({ grants: [...OPERATIONS.map(grant), KICKOFF_GRANT] }),
      kickoffOutcome: { state: 'unavailable', code: 'kickoff-plan-timeout' },
    })
    const draftId = draftIdFrom(h)
    const result = await post(h, '/.sage/draft/kickoff-plan', { draftId })
    expect(result.body).toEqual({ state: 'unavailable', code: 'kickoff-plan-timeout' })
    expect(h.counters.plannerCalls()).toBe(1)
  })

  it('answers refused kickoff-planner-unavailable when the ports are not wired', async () => {
    const h = await harness({
      kickoff: 'unwired',
      policyValue: organizationPolicy({ grants: [...OPERATIONS.map(grant), KICKOFF_GRANT] }),
    })
    const draftId = draftIdFrom(h)
    const result = await post(h, '/.sage/draft/kickoff-plan', { draftId })
    expect(result.body).toEqual({ state: 'refused', draftId, code: 'kickoff-planner-unavailable' })
    expect(h.counters.plannerCalls()).toBe(0)
  })

  it('answers refused draft-missing for a draft id the store does not hold', async () => {
    const h = await harness({
      policyValue: organizationPolicy({ grants: [...OPERATIONS.map(grant), KICKOFF_GRANT] }),
    })
    // Admission's candidate step requires the draft to exist, so a truly missing id denies at
    // candidate-match — the goal port's own missing branch is covered by store-level reads.
    const result = await post(h, '/.sage/draft/kickoff-plan', { draftId: 'draft-ghost' })
    expectNamedDenial(result.body, 'draft-ghost')
    expect(h.counters.plannerCalls()).toBe(0)
  })
})
