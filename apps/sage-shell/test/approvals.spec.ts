import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useCleanupStack } from './support/test-cleanup.js'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createApprovalGrantHooks, createApprovalGrantStore } from '../src/main/authority/approval-grants.js'
import { createApprovals, type ApprovalsDeps } from '../src/main/session/approvals.js'
import { createBusinessActions } from '../src/main/session/business-actions.js'

/**
 * Ticket 041 (US-197~199) at the module and route seams.
 *
 * The acceptance lines: the pending list is the live relay registry; the decision submitted is
 * exactly the two user words (the one-shot grant or rejection) and a failure never reads as
 * approved; the wait card shows scope + source and is withdrawn by one named request; an expired
 * or vanished wait is 失效 needing a fresh request — old waits never become execution conditions,
 * and nothing here ever converts a lapse into a grant.
 */

const cleanups = useCleanupStack()

async function harness(options: { readonly sessions?: Record<string, string>, readonly paused?: boolean, readonly corruptBindings?: boolean, readonly onNewPending?: (event: { readonly matterRef: string, readonly requestId: string, readonly toolName: string, readonly reason: string | null }) => void, readonly onGrantScopes?: ApprovalsDeps['onGrantScopes'], readonly onRejected?: ApprovalsDeps['onRejected'], readonly grants?: import('../src/main/authority/approval-grants.js').ApprovalGrantStore, readonly workspaceRootOf?: (matterRef: string) => string | undefined, readonly businessActions?: import('../src/main/session/business-actions.js').BusinessActionsStore } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sage-approvals-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  const bindingsFile = join(dir, 'sessions', 'bindings.json')
  const sessions = options.sessions ?? { 'matter:1': 'session-1' }
  if (Object.keys(sessions).length > 0) {
    await mkdir(join(dir, 'sessions'), { recursive: true })
    await writeFile(bindingsFile, JSON.stringify(sessions), { mode: 0o600 })
  }
  // A table that exists but cannot be trusted (still JSON, wrong shape): the reader must answer
  // "unreadable" by name, never "no session", and must not archive (read-only store).
  if (options.corruptBindings === true) {
    await mkdir(join(dir, 'sessions'), { recursive: true })
    await writeFile(bindingsFile, '{"matter:1": 42}', { mode: 0o600 })
  }
  const calls: Array<{ endpoint: string, payload: unknown }> = []
  const approvalsResponses: unknown[] = []
  const pageResponses: unknown[] = []
  const approveResponses: unknown[] = []
  const withdrawResponses: unknown[] = []
  const paused = { value: options.paused === true }
  const store = createApprovals({
    callBridge: async (endpoint, payload = []) => {
      calls.push({ endpoint, payload })
      if (endpoint === 'session/approvals') return approvalsResponses.shift() ?? { ok: true, result: { pending: [] } }
      if (endpoint === 'session/page') return pageResponses.shift() ?? page([])
      if (endpoint === 'session/approve') return approveResponses.shift() ?? { ok: true, result: { accepted: true } }
      if (endpoint === 'session/approval-withdraw') return withdrawResponses.shift() ?? { ok: true, result: { withdrawn: true } }
      throw new Error(`unexpected endpoint ${endpoint}`)
    },
    bindingsFile,
    now: () => '2026-10-03T12:00:00.000Z',
    pending: { isPaused: () => paused.value },
    ...(options.onNewPending === undefined ? {} : { onNewPending: options.onNewPending }),
    ...(options.onGrantScopes === undefined ? {} : { onGrantScopes: options.onGrantScopes }),
    ...(options.onRejected === undefined ? {} : { onRejected: options.onRejected }),
    ...(options.grants === undefined ? {} : { grants: options.grants }),
    ...(options.workspaceRootOf === undefined ? {} : { workspaceRootOf: options.workspaceRootOf }),
    ...(options.businessActions === undefined ? {} : { businessActions: options.businessActions }),
  })
  return { store, calls, approvalsResponses, pageResponses, approveResponses, withdrawResponses, paused, dir }
}

const card = (overrides: Record<string, unknown> = {}) => ({
  requestId: 'appr-1',
  sessionId: 'session-1',
  toolName: 'mcp__shell__run',
  callId: 'call-1',
  reason: '该工具将执行受控命令',
  withdrawable: true,
  raisedAt: '2026-10-03T11:59:00.000Z',
  ...overrides,
})

const pending = (...cards: readonly Record<string, unknown>[]) => ({ ok: true, result: { pending: cards } })
const REF = 'G'.repeat(43)
const page = (records: readonly unknown[]) => {
  const seqs = records.map((record) => (record as { event?: { seq?: number } }).event?.seq ?? -1)
  return { ok: true, result: { records, hasMore: false, resolvedThroughSeq: Math.max(-1, ...seqs), sourceRef: REF } }
}
const asked = (id: string, seq = 8, overrides: Record<string, unknown> = {}) => ({
  type: 'event',
  event: { seq, type: 'approval/asked', data: { id, toolName: 'mcp__shell__run', callId: 'call-1', reason: '该工具将执行受控命令', ...overrides } },
})
const decided = (id: string, outcome: string) => ({ type: 'event', event: { seq: 9, type: 'approval/decided', data: { id, outcome } } })

describe('the approvals store (ticket 041)', () => {
  it('reads the live waits with scope and source; a matter with no session reads no-session', async () => {
    const h = await harness()
    const bare = await h.store.read({ matterRef: 'matter:never-sent' })
    expect(bare.state).toBe('no-session')
    expect(bare.pending).toEqual([])
    expect(h.calls).toEqual([])

    h.approvalsResponses.push(pending(card()))
    const read = await h.store.read({ matterRef: 'matter:1' })
    expect(read.state).toBe('read')
    expect(read.pending).toEqual([{
      requestId: 'appr-1', toolName: 'mcp__shell__run', callId: 'call-1',
      reason: '该工具将执行受控命令', withdrawable: true, raisedAt: '2026-10-03T11:59:00.000Z',
      summary: {
        action: '执行本地命令：该工具将执行受控命令',
        target: '当前工作区',
        scope: '当前任务会话',
      },
    }])
    expect(h.calls).toEqual([{ endpoint: 'session/approvals', payload: [{ sessionId: 'session-1' }] }, { endpoint: 'session/page', payload: [{ sessionId: 'session-1', maxMessages: 200 }] }])

    h.approvalsResponses.push({ ok: false, code: 'approval-relay-unavailable' })
    expect((await h.store.read({ matterRef: 'matter:1' })).state).toBe('unavailable')
  })

  it('answers one live wait with exactly the decision word; a repeat click dispatches nothing', async () => {
    const h = await harness()
    h.approvalsResponses.push(pending(card()))
    await h.store.read({ matterRef: 'matter:1' })

    const recorded = await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once' })
    expect(recorded).toMatchObject({ state: 'recorded', receipt: { requestId: 'appr-1', state: 'accepted', outcome: 'allowed-once', verifyOnly: true } })
    expect(h.calls.map((call) => call.endpoint)).toEqual(['session/approvals', 'session/page', 'session/approve'])
    expect(h.calls.at(-1)?.payload).toEqual([{ requestId: 'appr-1', outcome: 'allowed-once' }])

    // One submission per wait, ever — a repeat returns the same receipt and dispatches nothing.
    const again = await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'rejected' })
    expect(again).toEqual(recorded)
    // relay read + run-binding walk + the one approve; the repeat dispatches nothing.
    expect(h.calls).toHaveLength(3)

    // A wait that was never pending cannot be answered, and no session refuses by name.
    expect(await h.store.answer({ matterRef: 'matter:1', requestId: 'nope', outcome: 'rejected' })).toEqual({ state: 'refused', code: 'approval-not-pending' })
    expect(await h.store.answer({ matterRef: 'matter:never-sent', requestId: 'appr-1', outcome: 'rejected' })).toEqual({ state: 'refused', code: 'approval-no-session' })
  })

  for (const toolName of ['mcp__kb_agent_qa__kb_ingest_propose', 'mcp__kb_agent_qa__mystery_op']) {
    for (const allowedOnce of [true, false]) {
      it(`keeps ${toolName} pending for a manual answer without a write grant, allowedOnce=${allowedOnce}`, async () => {
        const notices: unknown[] = []
        const h = await harness({
          onNewPending: (event) => hooks.onApprovalPending(event),
          onGrantScopes: (input) => hooks.onApprovalGrantScopes(input),
        })
        const file = join(h.dir, 'approvals', 'grants.v1')
        const grants = createApprovalGrantStore({
          file, now: () => '2026-10-03T12:00:00.000Z', nextId: () => 'manual-test', randomKey: () => randomBytes(32),
        })
        expect(grants.register({ scope: 'matter', ref: 'matter:1', allowedOnce: true, expiresAt: null, sourceRequestId: 'appr-old' })).not.toBeNull()
        const before = await readFile(file)
        const hooks = createApprovalGrantHooks({
          grants, workspaceRootOf: () => '/ws/root', answer: (request) => h.store.answer(request),
          deliver: (notice) => { notices.push(notice) },
        })

        h.approvalsResponses.push(pending(card({ toolName })))
        const waiting = await h.store.read({ matterRef: 'matter:1' })
        expect(waiting.pending).toHaveLength(1)
        expect(waiting.receipts).toEqual([])
        expect(notices).toHaveLength(1)
        expect(h.calls.filter((call) => call.endpoint === 'session/approve')).toEqual([])
        expect(await readFile(file)).toEqual(before)

        const recorded = await h.store.answer({
          matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once',
          grantScopes: [{ scope: 'connector', ref: 'kb_agent_qa', toolClass: 'write', allowedOnce, expiresAt: null }],
        })
        expect(recorded).toMatchObject({ state: 'recorded', receipt: { state: 'accepted', outcome: 'allowed-once' } })
        expect(recorded).not.toHaveProperty('receipt.via')
        expect(h.calls.filter((call) => call.endpoint === 'session/approve')).toEqual([
          { endpoint: 'session/approve', payload: [{ requestId: 'appr-1', outcome: 'allowed-once' }] },
        ])
        expect(await readFile(file)).toEqual(before)

        h.approvalsResponses.push(pending(card({ toolName, requestId: 'appr-2' })))
        const next = await h.store.read({ matterRef: 'matter:1' })
        expect(next.pending.map((entry) => entry.requestId)).toEqual(['appr-2'])
        expect(notices).toHaveLength(2)
        expect(h.calls.filter((call) => call.endpoint === 'session/approve')).toHaveLength(1)
        expect(grants.list()).toHaveLength(1)
        expect(await readFile(file)).toEqual(before)
      })
    }
  }

  it('reports grant scopes once on an accepted answer — never on rejected or unconfirmed', async () => {
    const seen: Array<{ scopes: readonly { scope: string, ref: string, allowedOnce: boolean, expiresAt: string | null }[], matterRef: string, requestId: string, toolName: string }> = []
    const h = await harness({ onGrantScopes: (input) => { seen.push(input) } })
    const scopes = [{ scope: 'matter' as const, ref: 'matter:1', allowedOnce: false, expiresAt: null }]

    h.approvalsResponses.push(pending(card()))
    await h.store.read({ matterRef: 'matter:1' })
    const recorded = await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once', grantScopes: scopes })
    expect(recorded.state).toBe('recorded')
    expect(seen).toEqual([{ scopes, matterRef: 'matter:1', requestId: 'appr-1', toolName: 'mcp__shell__run' }])

    // `rejected` ignores scopes entirely — the two words are mutually exclusive.
    h.approvalsResponses.push(pending(card({ requestId: 'appr-2' })))
    await h.store.read({ matterRef: 'matter:1' })
    await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-2', outcome: 'rejected', grantScopes: scopes })
    expect(seen).toHaveLength(1)

    // An unconfirmed submit mints no standing authorization either.
    h.approvalsResponses.push(pending(card({ requestId: 'appr-3' })))
    await h.store.read({ matterRef: 'matter:1' })
    h.approveResponses.push({ ok: false, code: 'bridge-host-not-ready' })
    await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-3', outcome: 'allowed-once', grantScopes: scopes })
    expect(seen).toHaveLength(1)
  })

  it('marks a grant auto-answer on the receipt — the audit distinction', async () => {
    const h = await harness()
    h.approvalsResponses.push(pending(card({ toolName: 'read_file' }), card({ requestId: 'appr-2' })))
    await h.store.read({ matterRef: 'matter:1' })
    const granted = await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once', via: 'grant' })
    expect(granted).toMatchObject({ receipt: { via: 'grant' } })
    const manual = await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-2', outcome: 'allowed-once' })
    expect(manual.state).toBe('recorded')
    expect(manual).not.toHaveProperty('receipt.via')
  })

  it('S054: marks a remote IM decision on the receipt without inventing a via for a desktop click', async () => {
    const h = await harness()
    h.approvalsResponses.push(pending(card({ toolName: 'store.price.update' }), card({ requestId: 'appr-2' })))
    await h.store.read({ matterRef: 'matter:1' })
    const remote = await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'rejected', via: 'remote-im' })
    expect(remote).toMatchObject({ state: 'recorded', receipt: { requestId: 'appr-1', outcome: 'rejected', via: 'remote-im' } })
    const desktop = await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-2', outcome: 'allowed-once' })
    expect(desktop.state).toBe('recorded')
    expect(desktop).not.toHaveProperty('receipt.via')
  })

  it('SAGE-W5-04: fires onRejected only after an ACCEPTED rejection — the golden-eval harvest seam', async () => {
    const seen: unknown[] = []
    const h = await harness({ onRejected: (input) => { seen.push(input) } })
    h.approvalsResponses.push(pending(card({ requestId: 'appr-1' }), card({ requestId: 'appr-2' }), card({ requestId: 'appr-3' })))
    await h.store.read({ matterRef: 'matter:1' })
    await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once' })
    expect(seen).toHaveLength(0)
    h.approveResponses.push({ ok: false, code: 'bridge-host-not-ready' })
    await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-2', outcome: 'rejected' })
    expect(seen).toHaveLength(0)
    const rejected = await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-3', outcome: 'rejected', via: 'remote-im' })
    expect(rejected.state).toBe('recorded')
    expect(seen).toEqual([{ matterRef: 'matter:1', requestId: 'appr-3', toolName: 'mcp__shell__run', reason: '该工具将执行受控命令', via: 'remote-im' }])
  })

  it('lists only the grants relevant to the matter and revokes by id; an unreadable ledger omits the field', async () => {
    const view = (grantId: string, scope: 'matter' | 'workspace' | 'connector', ref: string) =>
      ({ grantId, scope, ref, allowedOnce: false, expiresAt: null, createdAt: '2026-11-14T00:00:00.000Z' })
    const grants = {
      list: () => [view('g-matter', 'matter', 'matter:1'), view('g-workspace', 'workspace', '/ws/root'), view('g-other', 'workspace', '/other'), view('g-conn', 'connector', 'shell')],
      register: () => null,
      covers: () => null,
      revoke: (grantId: string) => grantId === 'g-matter',
    }
    const h = await harness({ grants, workspaceRootOf: (matterRef) => matterRef === 'matter:1' ? '/ws/root' : undefined })
    h.approvalsResponses.push(pending())
    const read = await h.store.read({ matterRef: 'matter:1' })
    expect(read.activeGrants?.map((grant) => grant.grantId)).toEqual(['g-matter', 'g-workspace', 'g-conn'])
    const bare = await h.store.read({ matterRef: 'matter:never-sent' })
    expect(bare.state).toBe('no-session')
    // No workspace root resolves for the other matter: its workspace grant hides; the
    // connector grant is matter-blind and stays listed.
    expect(bare.activeGrants?.map((grant) => grant.grantId)).toEqual(['g-conn'])
    expect(h.store.revokeGrant({ matterRef: 'matter:1', grantId: 'g-matter' })).toEqual({ state: 'recorded', grantId: 'g-matter' })
    expect(h.store.revokeGrant({ matterRef: 'matter:1', grantId: 'g-other' })).toEqual({ state: 'refused', code: 'approval-grant-not-found' })

    const broken = await harness({ grants: { list: () => null, register: () => null, covers: () => null, revoke: () => false } })
    broken.approvalsResponses.push(pending())
    expect((await broken.store.read({ matterRef: 'matter:1' })).activeGrants).toBeUndefined()
    expect(broken.store.revokeGrant({ matterRef: 'matter:1', grantId: 'g-x' })).toEqual({ state: 'refused', code: 'approval-grant-not-found' })
  })

  it('an unconfirmed answer is unknown (verify only) — never a fabricated approval', async () => {
    const h = await harness()
    h.approvalsResponses.push(pending(card()))
    await h.store.read({ matterRef: 'matter:1' })
    h.approveResponses.push({ ok: false, code: 'bridge-host-not-ready' })
    const recorded = await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once' })
    expect(recorded).toMatchObject({ state: 'recorded', receipt: { state: 'unknown', outcome: null, verifyOnly: true, code: 'bridge-host-not-ready' } })
    // And the projection keeps reading it as unknown — there is no path from here to "approved".
    h.approvalsResponses.push(pending())
    const read = await h.store.read({ matterRef: 'matter:1' })
    expect(read.receipts[0]).toMatchObject({ state: 'unknown', outcome: null })
  })

  it('settles effective/lapsed only on durable evidence; a wait gone under the pause lapses without a grant', async () => {
    const h = await harness()
    h.approvalsResponses.push(pending(card()))
    await h.store.read({ matterRef: 'matter:1' })
    await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once' })

    // The wait left the list. The durable pair carries the BASE's approval id — a different
    // domain from the relay's request id — so only the run-bound asked→decided pair can settle it.
    h.approvalsResponses.push(pending())
    h.pageResponses.push(page([{ type: 'event', event: { seq: 0, type: 'turn/start', data: { turn: 1 } } }, asked('base-approval-id'), decided('base-approval-id', 'allowed-once')]))
    let read = await h.store.read({ matterRef: 'matter:1' })
    expect(read.receipts[0]).toMatchObject({ state: 'effective', outcome: 'allowed-once', verifyOnly: false })
    // A1a: the settlement page reads the latest cut through the Sage-owned observation.
    expect(h.calls.filter((call) => call.endpoint === 'session/page')[0]?.payload)
      .toEqual([{ sessionId: 'session-1', maxMessages: 200 }])

    // A cancelled decision in the log is 失效 — need a fresh request; it is NOT an approval.
    const h2 = await harness()
    h2.approvalsResponses.push(pending(card()))
    await h2.store.read({ matterRef: 'matter:1' })
    await h2.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once' })
    h2.approvalsResponses.push(pending())
    h2.pageResponses.push(page([{ type: 'event', event: { seq: 0, type: 'turn/start', data: { turn: 1 } } }, asked('base-approval-id'), decided('base-approval-id', 'cancelled')]))
    read = await h2.store.read({ matterRef: 'matter:1' })
    expect(read.receipts[0]).toMatchObject({ state: 'lapsed', code: 'approval-wait-cancelled' })
    expect(read.receipts[0]?.outcome).not.toBe('allowed-once')

    // Gone while paused, no decision evidence: lapsed as stopped — never effective, never approved.
    const h3 = await harness()
    h3.approvalsResponses.push(pending(card()))
    await h3.store.read({ matterRef: 'matter:1' })
    await h3.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'rejected' })
    h3.paused.value = true
    h3.approvalsResponses.push(pending())
    read = await h3.store.read({ matterRef: 'matter:1' })
    expect(read.receipts[0]).toMatchObject({ state: 'lapsed', code: 'approval-session-paused' })
  })

  it('keeps accepted when the durable ask is ambiguous or absent — never a guessed decision', async () => {
    const h = await harness()
    h.approvalsResponses.push(pending(card()))
    await h.store.read({ matterRef: 'matter:1' })
    await h.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once' })
    h.approvalsResponses.push(pending())
    // Two asks share the call id (a replayed ask) in one run: neither may claim the decision.
    h.pageResponses.push(page([
      { type: 'event', event: { seq: 0, type: 'turn/start', data: { turn: 1 } } },
      asked('base-a', 1), asked('base-b', 2), decided('base-a', 'allowed-once'),
    ]))
    const read = await h.store.read({ matterRef: 'matter:1' })
    expect(read.receipts[0]).toMatchObject({ state: 'accepted' })
  })

  it('preserves a vanished wait as 失效 instead of dropping it, and refuses answers while paused', async () => {
    const h = await harness()
    h.approvalsResponses.push(pending(card()))
    await h.store.read({ matterRef: 'matter:1' })
    h.approvalsResponses.push(pending())
    const read = await h.store.read({ matterRef: 'matter:1' })
    expect(read.pending).toEqual([])
    const { sessionId: _sessionId, ...cardView } = card()
    expect(read.lapsed).toEqual([{
      ...cardView,
      summary: {
        action: '执行本地命令：该工具将执行受控命令',
        target: '当前工作区',
        scope: '当前任务会话',
      },
      lapse: 'gone',
    }])

    // While paused, an answer cannot be dispatched and nothing is recorded (resume stays possible).
    const h2 = await harness({ paused: true })
    h2.approvalsResponses.push(pending(card()))
    await h2.store.read({ matterRef: 'matter:1' })
    expect(await h2.store.answer({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once' })).toEqual({ state: 'refused', code: 'approval-paused' })
    expect(h2.calls.map((call) => call.endpoint)).toEqual(['session/approvals', 'session/page'])
  })

  it('withdraws by one named request with a receipt; a non-withdrawable wait is refused by name', async () => {
    const h = await harness()
    h.approvalsResponses.push(pending(card()))
    await h.store.read({ matterRef: 'matter:1' })
    const recorded = await h.store.withdraw({ matterRef: 'matter:1', requestId: 'appr-1' })
    expect(recorded).toMatchObject({ state: 'recorded', receipt: { requestId: 'appr-1', state: 'accepted', outcome: 'withdrawn', verifyOnly: true } })
    expect(h.calls.at(-1)).toEqual({ endpoint: 'session/approval-withdraw', payload: [{ requestId: 'appr-1' }] })

    const h2 = await harness()
    h2.approvalsResponses.push(pending(card({ withdrawable: false })))
    await h2.store.read({ matterRef: 'matter:1' })
    expect(await h2.store.withdraw({ matterRef: 'matter:1', requestId: 'appr-1' })).toEqual({ state: 'refused', code: 'approval-not-withdrawable' })
  })
})

describe('the approval routes (ticket 041)', () => {
  it('parses exactly and enters admission without calling raw approval providers', async () => {
    const seen: unknown[] = []
    const providers = createUnavailableFirstService(null, {
      sessionApprovalAnswer: async (request) => {
        seen.push({ answer: request })
        return { state: 'recorded', receipt: { requestId: request.requestId, state: 'accepted', outcome: request.outcome, submittedAt: 't', code: null, verifyOnly: true } }
      },
      sessionApprovalWithdraw: async (request) => {
        seen.push({ withdraw: request })
        return { state: 'recorded', receipt: { requestId: request.requestId, state: 'accepted', outcome: 'withdrawn', submittedAt: 't', code: null, verifyOnly: true } }
      },
    })
    const post = (path: string, body: unknown, service = providers) => handleSageServiceRequest(
      new Request(`dsh-app://app${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      { callerBinding: { correlation: 'c-041' }, providers: service } as never,
    )
    expect(await (await post('/.sage/session/approval-answer', { matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(await (await post('/.sage/session/approval-withdraw', { matterRef: 'matter:1', requestId: 'appr-1' })).json())
      .toMatchObject({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(seen).toEqual([])

    // Exactly the declared members; the outcome is one of the two decision words.
    expect((await post('/.sage/session/approval-answer', { matterRef: 'matter:1', requestId: 'appr-1', outcome: 'approved' })).status).toBe(400)
    expect((await post('/.sage/session/approval-answer', { requestId: 'appr-1', outcome: 'rejected' })).status).toBe(400)
    expect((await post('/.sage/session/approval-answer', { matterRef: 'matter:1', requestId: 'appr-1', outcome: 'rejected', extra: 1 })).status).toBe(400)
    expect((await post('/.sage/session/approval-withdraw', { matterRef: 'matter:1' })).status).toBe(400)
    expect((await post('/.sage/session/approval-withdraw', { matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once' })).status).toBe(400)

    const unwired = createUnavailableFirstService(null, {})
    expect(await (await post('/.sage/session/approval-answer', { matterRef: 'matter:1', requestId: 'appr-1', outcome: 'rejected' }, unwired)).json())
      .toMatchObject({ code: 'protected-effect-unavailable' })
    expect(await (await post('/.sage/session/approval-withdraw', { matterRef: 'matter:1', requestId: 'appr-1' }, unwired)).json())
      .toMatchObject({ code: 'protected-effect-unavailable' })
  })

  it('reports each newly-observed pending wait exactly once — the needsAction producer hook', async () => {
    const seen: Array<{ matterRef: string, requestId: string, toolName: string, reason: string | null }> = []
    const h = await harness({ onNewPending: (event) => { seen.push(event) } })

    h.approvalsResponses.push(pending(card()))
    await h.store.read({ matterRef: 'matter:1' })
    expect(seen).toEqual([{ matterRef: 'matter:1', requestId: 'appr-1', toolName: 'mcp__shell__run', reason: '该工具将执行受控命令' }])

    // The same wait still pending on the next poll does not refire.
    h.approvalsResponses.push(pending(card()))
    await h.store.read({ matterRef: 'matter:1' })
    expect(seen).toHaveLength(1)

    // A second, different wait fires once more; the settled first wait stays silent.
    h.approvalsResponses.push(pending(card(), card({ requestId: 'appr-2', toolName: 'mcp__shell__write', reason: null })))
    await h.store.read({ matterRef: 'matter:1' })
    expect(seen.map((event) => event.requestId)).toEqual(['appr-1', 'appr-2'])
    expect(seen[1]).toMatchObject({ toolName: 'mcp__shell__write', reason: null })
  })

  it('an unreadable bindings table answers by name on read, answer and withdraw, and archives nothing', async () => {
    const h = await harness({ corruptBindings: true })
    expect(await h.store.read({ matterRef: 'matter:1' }))
      .toEqual({ state: 'unavailable', pending: [], lapsed: [], receipts: [], code: 'session-bindings-unreadable', at: null })
    expect(await h.store.answer({ matterRef: 'matter:1', requestId: 'approval-1', outcome: 'allowed-once' }))
      .toEqual({ state: 'refused', code: 'session-bindings-unreadable' })
    expect(await h.store.withdraw({ matterRef: 'matter:1', requestId: 'approval-1' }))
      .toEqual({ state: 'refused', code: 'session-bindings-unreadable' })
    const { readdirSync } = await import('node:fs')
    expect(readdirSync(join(h.dir, 'sessions')).filter((name) => name.includes('.corrupt-'))).toEqual([])
  })

  it('T-W4-05 writes one C07 decision row per new pending card', async () => {
    const h = await harness()
    h.approvalsResponses.push(pending(
      card({ requestId: 'appr-write', toolName: 'write_file' }),
      card({ requestId: 'appr-read', toolName: 'read_file' }),
    ))
    await h.store.read({ matterRef: 'matter:1' })
    const doc = JSON.parse(await readFile(join(h.dir, 'authority', 'c07-authorization.v1.json'), 'utf8')) as {
      readonly records: readonly Record<string, unknown>[]
    }
    expect(doc.records).toHaveLength(2)
    expect(doc.records[0]).toMatchObject({ toolName: 'write_file', effect: 'destructive', decision: 'ask' })
    expect(doc.records[1]).toMatchObject({ toolName: 'read_file', effect: 'read_only', decision: 'allow' })
  })

  it('T-W6-01 merges a business action into pending and answers it through its own store', async () => {
    const businessActions = createBusinessActions({
      now: () => '2026-12-12T12:00:00.000Z',
      nextId: () => 'id-1',
      invoke: async () => ({ ok: true, receiptId: 'exec-1' }),
    })
    const h = await harness({ businessActions })
    h.approvalsResponses.push(pending())
    const prepared = businessActions.prepare({
      matterRef: 'matter:1',
      action: { actionId: 'act-1', label: '调整包邮门槛', intent: 'adjust_free_shipping', availability: 'ready', payload: { threshold: 39 } },
    })
    if (prepared.state !== 'prepared') throw new Error('expected prepared')

    const read = await h.store.read({ matterRef: 'matter:1' })
    const card = read.pending.find((entry) => entry.requestId === prepared.card.requestId)
    expect(card?.businessAction).toEqual({ actionId: 'act-1', intent: 'adjust_free_shipping', label: '调整包邮门槛' })

    // The business card is observed once by the same C07 home.
    const doc = JSON.parse(await readFile(join(h.dir, 'authority', 'c07-authorization.v1.json'), 'utf8')) as {
      readonly records: readonly Record<string, unknown>[]
    }
    expect(doc.records.some((record) => record.toolName === 'business-action:adjust_free_shipping')).toBe(true)

    // A local business wait is not withdrawable while it is live.
    expect(await h.store.withdraw({ matterRef: 'matter:1', requestId: prepared.card.requestId }))
      .toEqual({ state: 'refused', code: 'approval-not-withdrawable' })

    const answered = await h.store.answer({ matterRef: 'matter:1', requestId: prepared.card.requestId, outcome: 'allowed-once' })
    expect(answered).toMatchObject({ state: 'recorded', receipt: { state: 'effective', outcome: 'allowed-once', verifyOnly: false } })
    // No relay approve call: a local business action never masquerades as a tool wait.
    expect(h.calls.filter((call) => call.endpoint === 'session/approve')).toEqual([])
    expect((await h.store.read({ matterRef: 'matter:1' })).receipts)
      .toEqual(expect.arrayContaining([expect.objectContaining({ requestId: prepared.card.requestId, state: 'effective' })]))
    expect(await h.store.withdraw({ matterRef: 'matter:1', requestId: prepared.card.requestId }))
      .toEqual({ state: 'refused', code: 'approval-not-pending' })
  })
})
