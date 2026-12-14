import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createUnavailableFirstService } from '../src/appservice/composition.js'
import { handleSageServiceRequest, parseApprovalAnswerRequest } from '../src/appservice/route-skeleton.js'
import { createApprovalGrantHooks, createApprovalGrantStore } from '../src/main/authority/approval-grants.js'
import {
  capabilityLeaseProductSlugForTool,
  capabilityLeaseStorePath,
  createScopedCapabilityLeaseStore,
} from '../src/main/authority/scoped-capability-lease.js'
import { createApprovals } from '../src/main/session/approvals.js'
import { createApprovalRelay } from '../src/host/approval-relay.js'
import {
  createApprovalTurnTaintRegistry,
  installMcpToolApproval,
  type McpToolApprovalHostContext,
} from '../src/host/mcp-tool-approval.js'

const cleanupDirs: string[] = []
afterEach(() => {
  for (const dir of cleanupDirs.splice(0).reverse()) rmSync(dir, { recursive: true, force: true })
})

const REF = 'G'.repeat(43)
const page = { ok: true, result: { records: [], hasMore: false, resolvedThroughSeq: -1, sourceRef: REF } }
const readonlyCard = (overrides: Record<string, unknown> = {}) => ({
  requestId: 'appr-1',
  sessionId: 'session-1',
  toolName: 'mcp__kb_agent_qa__kb_search',
  callId: 'call-1',
  reason: 'q=roas',
  withdrawable: true,
  raisedAt: '2026-12-15T00:00:00.000Z',
  ...overrides,
})

async function harness(clock: { nowMs: number }) {
  const dir = await mkdtemp(join(tmpdir(), 'sage-t6-approval-lease-'))
  cleanupDirs.push(dir)
  const workspaceRoot = join(dir, 'workspace')
  await mkdir(workspaceRoot, { recursive: true })
  const bindingsFile = join(dir, 'sessions', 'bindings.json')
  await mkdir(join(dir, 'sessions'), { recursive: true })
  await writeFile(bindingsFile, JSON.stringify({ 'matter:1': 'session-1' }), { mode: 0o600 })
  const leaseFile = capabilityLeaseStorePath(dir)
  const leases = createScopedCapabilityLeaseStore({ filePath: leaseFile, nowMs: () => clock.nowMs })
  const calls: Array<{ endpoint: string, payload: unknown }> = []
  let pendingCards: Record<string, unknown>[] = []
  const approvals = createApprovals({
    callBridge: async (endpoint, payload = []) => {
      calls.push({ endpoint, payload })
      if (endpoint === 'session/approvals') return { ok: true, result: { pending: pendingCards } }
      if (endpoint === 'session/page') return page
      if (endpoint === 'session/approve') return { ok: true, result: { accepted: true } }
      throw new Error(`unexpected endpoint ${endpoint}`)
    },
    bindingsFile,
    now: () => new Date(clock.nowMs).toISOString(),
    pending: { isPaused: () => false },
    workspaceRootOf: () => workspaceRoot,
    capabilityLeases: leases,
  })
  return {
    dir,
    workspaceRoot,
    canonicalWorkspace: realpathSync.native(workspaceRoot),
    leaseFile,
    leases,
    calls,
    approvals,
    setPending: (cards: Record<string, unknown>[]) => { pendingCards = cards },
  }
}

describe('T6-2 real approvals + scoped capability lease wiring', () => {
  it('issues a persisted 30m 4-tuple lease from an accepted non-destructive approval and expires it', async () => {
    const clock = { nowMs: 1_700_000_000_000 }
    const h = await harness(clock)
    h.setPending([readonlyCard()])
    const read = await h.approvals.read({ matterRef: 'matter:1' })
    expect(read.state).toBe('read')

    const recorded = await h.approvals.answer({
      matterRef: 'matter:1',
      requestId: 'appr-1',
      outcome: 'allowed-once',
      capabilityLease: true,
    })
    expect(recorded).toMatchObject({ state: 'recorded', receipt: { state: 'accepted', outcome: 'allowed-once' } })
    expect(h.calls.some((call) => call.endpoint === 'session/approve')).toBe(true)

    const tuple = {
      matterId: 'matter:1',
      productSlug: capabilityLeaseProductSlugForTool('mcp__kb_agent_qa__kb_search'),
      toolName: 'mcp__kb_agent_qa__kb_search',
      canonicalWorkspace: h.canonicalWorkspace,
    }
    expect(tuple.productSlug).toBe('kb_agent_qa')
    const active = h.leases.listActiveLeases()
    expect(active).toHaveLength(1)
    expect(active[0]).toMatchObject({
      matterId: 'matter:1',
      productSlug: 'kb_agent_qa',
      toolName: 'mcp__kb_agent_qa__kb_search',
      canonicalWorkspace: h.canonicalWorkspace,
      sourceApprovalId: 'appr-1',
      expiresAtMs: clock.nowMs + 30 * 60 * 1000,
    })
    expect(h.leases.checkLease(tuple)).toMatchObject({ ok: true, allowed: true, code: 'LEASE_ACTIVE_PASS' })

    clock.nowMs += 30 * 60 * 1000 + 1
    expect(h.leases.checkLease(tuple)).toMatchObject({ ok: true, allowed: false, code: 'LEASE_EXPIRED_OR_ABSENT' })
    expect(h.leases.listActiveLeases()).toEqual([])
  })

  it('refuses the lease for destructive/high-risk approvals and leaves the wait unanswered', async () => {
    const clock = { nowMs: 1_700_000_000_000 }
    const h = await harness(clock)
    h.setPending([readonlyCard({ toolName: 'mcp__social__post_comment' })])
    await h.approvals.read({ matterRef: 'matter:1' })
    const refused = await h.approvals.answer({
      matterRef: 'matter:1',
      requestId: 'appr-1',
      outcome: 'allowed-once',
      capabilityLease: true,
    })
    expect(refused).toEqual({ state: 'refused', code: 'ERR_LEASE_FORBIDDEN_FOR_DESTRUCTIVE_OR_TAINTED' })
    expect(h.calls.some((call) => call.endpoint === 'session/approve')).toBe(false)
    expect(h.leases.listActiveLeases()).toEqual([])
  })

  it('propagates Host turn taint into the approval card and refuses the lease when tainted', async () => {
    const clock = { nowMs: 1_700_000_000_000 }
    const h = await harness(clock)
    h.setPending([readonlyCard({ turnTainted: true })])
    const read = await h.approvals.read({ matterRef: 'matter:1' })
    expect(read.state === 'read' ? read.pending[0]?.turnTainted : undefined).toBe(true)

    const refused = await h.approvals.answer({
      matterRef: 'matter:1',
      requestId: 'appr-1',
      outcome: 'allowed-once',
      capabilityLease: true,
    })
    expect(refused).toEqual({ state: 'refused', code: 'ERR_LEASE_FORBIDDEN_FOR_DESTRUCTIVE_OR_TAINTED' })
    expect(h.calls.some((call) => call.endpoint === 'session/approve')).toBe(false)
    expect(h.leases.listActiveLeases()).toEqual([])
  })

  it('auto-answers subsequent pending waits from a matching active lease unless the turn is tainted', async () => {
    const clock = { nowMs: 1_700_000_000_000 }
    const dir = await mkdtemp(join(tmpdir(), 'sage-t6-hooks-'))
    cleanupDirs.push(dir)
    const workspaceRoot = join(dir, 'ws')
    await mkdir(workspaceRoot, { recursive: true })
    const canonicalWorkspace = realpathSync.native(workspaceRoot)
    const leases = createScopedCapabilityLeaseStore({ filePath: join(dir, 'leases.json'), nowMs: () => clock.nowMs })
    const issued = leases.issueLease({
      matterId: 'matter:1',
      productSlug: capabilityLeaseProductSlugForTool('mcp__kb_agent_qa__kb_search'),
      toolName: 'mcp__kb_agent_qa__kb_search',
      canonicalWorkspace,
    })
    expect(issued.ok).toBe(true)
    const grants = createApprovalGrantStore({
      file: join(dir, 'grants.v1'),
      now: () => new Date(clock.nowMs).toISOString(),
      nextId: () => 'grant-1',
      randomKey: () => randomBytes(32),
    })
    const answers: unknown[] = []
    const notices: unknown[] = []
    const hooks = createApprovalGrantHooks({
      grants,
      capabilityLeases: leases,
      workspaceRootOf: () => workspaceRoot,
      answer: async (request) => { answers.push(request); return { state: 'recorded' } },
      deliver: (notice) => { notices.push(notice) },
    })
    hooks.onApprovalPending({
      matterRef: 'matter:1',
      requestId: 'appr-2',
      toolName: 'mcp__kb_agent_qa__kb_search',
      reason: null,
    })
    await Promise.resolve()
    expect(answers).toEqual([
      { matterRef: 'matter:1', requestId: 'appr-2', outcome: 'allowed-once', via: 'grant' },
    ])
    expect(notices).toEqual([])

    hooks.onApprovalPending({
      matterRef: 'matter:1',
      requestId: 'appr-3',
      toolName: 'mcp__kb_agent_qa__kb_search',
      reason: null,
      turnTainted: true,
    })
    await Promise.resolve()
    expect(answers).toHaveLength(1)
    expect(notices).toHaveLength(1)
  })

  it('parses capabilityLease on the approval answer route and passes it through the provider seam', async () => {
    const parsed = parseApprovalAnswerRequest(JSON.stringify({
      matterRef: 'matter:1',
      requestId: 'appr-1',
      outcome: 'allowed-once',
      capabilityLease: true,
    }))
    expect(parsed).toEqual({
      matterRef: 'matter:1',
      requestId: 'appr-1',
      outcome: 'allowed-once',
      capabilityLease: true,
    })
    expect(parseApprovalAnswerRequest(JSON.stringify({
      matterRef: 'matter:1',
      requestId: 'appr-1',
      outcome: 'allowed-once',
      capabilityLease: 'yes',
    }))).toBeUndefined()

    const providers = createUnavailableFirstService(null, {
      sessionApprovalAnswer: async (request) => ({
        state: 'recorded',
        receipt: {
          requestId: request.requestId,
          state: 'accepted',
          outcome: request.outcome,
          submittedAt: 't',
          code: null,
          verifyOnly: true,
        },
      }),
    })
    const response = await handleSageServiceRequest(
      new Request('dsh-app://app/.sage/session/approval-answer', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ matterRef: 'matter:1', requestId: 'appr-1', outcome: 'allowed-once', capabilityLease: true }),
      }),
      { callerBinding: { correlation: 't6' }, providers } as never,
    )
    expect(response.status).toBe(200)
  })

  it('propagates Host MCP turn taint through the approval relay record', async () => {
    const registry = createApprovalTurnTaintRegistry()
    registry.mark('session-1:call-1', true)
    const relay = createApprovalRelay({
      now: () => '2026-12-15T00:00:00.000Z',
      mintId: () => 'appr-1',
      isTurnTainted: ({ sessionId, callId }) => callId !== null && registry.isTainted(`${sessionId}:${callId}`),
    })
    relay.claim({
      agent: { id: 'session-1' },
      toolName: 'mcp__kb_agent_qa__kb_search',
      callId: 'call-1',
      reason: 'q=roas',
    })
    expect(relay.list('session-1').pending[0]).toMatchObject({ requestId: 'appr-1', turnTainted: true })

    let listener: ((exec: { name?: unknown, agent?: unknown, callId?: unknown, rootCallId?: unknown }, next: () => Promise<{ kind: string }>) => Promise<{ kind: string }>) | undefined
    const ctx: McpToolApprovalHostContext = {
      on(_name, fn) { listener = fn; return undefined },
      get(name) {
        return name === 'sageMcpGovernanceBridge' ? { isTurnTainted: () => true } : undefined
      },
    }
    const taintRegistry = createApprovalTurnTaintRegistry()
    installMcpToolApproval(ctx, { taintRegistry })
    const decision = await listener!({
      name: 'mcp__kb_agent_qa__kb_ingest_propose',
      agent: { id: 'session-2' },
      callId: 'call-9',
      rootCallId: 'turn-9',
    }, async () => ({ kind: 'allow' }))
    expect(decision.kind).toBe('ask')
    expect(taintRegistry.isTainted('session-2:call-9')).toBe(true)
  })
})
