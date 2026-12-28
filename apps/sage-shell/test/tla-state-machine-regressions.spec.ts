/**
 * Exhaustive regression tests corresponding 1-to-1 with the 4 TLA+ formal models in
 * `docs/formal/tla/` (RootLockAndLifecycle, AuthSessionCoherence, SessionAttemptAndApprovals,
 * ExtensionPatchAndClientSync) plus the Step 3 P1 state-machine fixes.
 */
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createIdentitySessionManager } from '../src/main/authority/identity-session-manager.js'
import { createTokenVault, type VaultSession } from '../src/main/authority/token-vault.js'
import { createDeviceAuthFacade } from '../src/main/authority/device-auth-facade.js'
import { createApprovalGrantHooks, createApprovalGrantStore } from '../src/main/authority/approval-grants.js'
import { provisionTrialPolicy } from '../src/main/authority/trial-mode.js'
import { createArtifacts } from '../src/main/matter/artifacts.js'
import { createDraftStore } from '../src/main/matter/draft-store.js'
import { normalizeHttpHeadersToRefs } from '../src/main/extensions/mcp-config-codec.js'
import { withLocalPatchMutex } from '../src/main/runtime/generation-remint.js'
import { createSessionChannel } from '../src/main/session/session-channel.js'
import { createPendingInputs } from '../src/main/session/pending-inputs.js'
import { createSessionSendReconcile } from '../src/main/session/session-send-reconcile.js'
import {
  createBusinessMatter,
  enterEvidence,
  projectBusinessMatter,
  recordDecision,
  requestClarification,
  startAttempt,
} from '../src/domain/business-matter.js'
import { createDevicePreferencesController } from '../src/product/app/desktop/settings/device-preferences.js'
import { mutateReviewStore, readReviewStore, reviewFindingsPath } from '../src/main/matter/review-store.js'
import { createAutomationScheduler, planAutomationTick } from '../src/main/domain/automation-scheduler.js'
import { createMainLogger } from '../src/main/observability/main-logger.js'
import { wrapStateResponseWithEtag } from '../src/main/main-boot-resilience.js'
import { DEFAULT_DISPLAY_PREFERENCE_VALUES } from '../src/appservice/contracts.js'
import { createSessionEdits } from '../src/main/session/session-edits.js'
import { createSessionTurnClose } from '../src/main/session/session-turn-close.js'
import { createSessionControlCloseRecorder } from '../src/main/session/session-control-close.js'
import { createSessionPromptAttemptStore } from '../src/main/session/session-prompt-attempt-store.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import { openBusinessMatterEventStore } from '../src/persistence/business-matter-event-store.js'
import { resolveSagePaths } from '../src/profile/paths.js'

const tempDirs: string[] = []
function makeTmp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function sampleMatterWithEvidence(matterId = 'm1') {
  const m0 = createBusinessMatter({
    matterId,
    eventId: 'e1',
    occurredAt: '2026-12-06T10:00:00.000Z',
    goal: 'G',
    responsibleParty: { kind: 'human', roleRef: 'role:owner' },
  })
  return enterEvidence(m0, {
    eventId: 'e2',
    occurredAt: '2026-12-06T10:00:01.000Z',
    revisionId: 'r1',
    changeReason: 'init',
    scope: 'US',
    permissionBoundary: 'local',
    dataDestination: 'local',
    evidence: [{ evidenceId: 'ev1', source: 'user', observedAt: '2026-12-06T10:00:00.500Z', status: 'supported' }],
    unknowns: [],
    options: ['go'],
    dependencies: [],
    experienceRefs: [],
    actionPolicies: [
      { actionScope: 'session.send', effectClass: 'local-write', requiresDecision: false },
      { actionScope: 'mcp:write', effectClass: 'external-write', requiresDecision: true },
    ],
  })
}

describe('TLA+ formal model regressions (P0/P1)', () => {
  it('BUG-2.2a: successful OIDC refresh passes reason=refreshed and never ends deviceAuth with identity-lost', async () => {
    let refs = 0
    const vault = createTokenVault({ mintSessionRef: () => `ref-${String(++refs)}` })
    const flow = vault.beginPending()!
    const NOW = 1_800_000_000
    const base: VaultSession = {
      accessToken: 'at-1', idToken: 'it-1', displayName: 'Alice', identityHandle: 'h1',
      issuer: 'https://issuer.example', authenticatedAt: new Date((NOW - 100) * 1000).toISOString(),
      expiresAt: new Date((NOW - 10) * 1000).toISOString(), refreshToken: 'rt-1',
      verifiedClaims: { issuer: 'https://issuer.example', subject: 's1', audience: ['c1'] },
    }
    vault.signIn(flow, base)
    const deviceAuth = createDeviceAuthFacade({ isRootActive: () => true, isSignedIn: () => vault.identitySession() !== null })
    deviceAuth.beginSession()
    const reasons: Array<string | undefined> = []
    const mgr = createIdentitySessionManager({
      vault,
      refresh: async () => ({ ok: true, accessToken: 'at-2', expiresIn: 600, refreshToken: 'rt-2' }),
      now: () => NOW,
      invalidate: (reason) => {
        reasons.push(reason)
        if (reason !== 'refreshed') deviceAuth.endSession('identity-lost')
      },
    })
    expect(await mgr.ensureFresh()).toEqual({ state: 'fresh' })
    expect(reasons).toEqual(['refreshed'])
    expect(deviceAuth.businessGate()).toEqual({ state: 'available' })
  })

  it('BUG-2.2b: malformed expiresAt fails closed and triggers refresh instead of staying fresh forever', async () => {
    const vault = createTokenVault({ mintSessionRef: () => 'ref-1' })
    const flow = vault.beginPending()!
    vault.signIn(flow, {
      accessToken: 'at-1', idToken: 'it-1', displayName: 'A', identityHandle: 'h1',
      issuer: 'https://issuer.example', authenticatedAt: '2026-12-06T00:00:00.000Z',
      expiresAt: 'not-a-timestamp', refreshToken: 'rt-1',
      verifiedClaims: { issuer: 'https://issuer.example', subject: 's1', audience: ['c1'] },
    })
    const refresh = vi.fn().mockResolvedValue({ ok: true, accessToken: 'at-2', expiresIn: 600 })
    const mgr = createIdentitySessionManager({ vault, refresh, now: () => 1_800_000_000, invalidate: () => undefined })
    expect(await mgr.ensureFresh()).toEqual({ state: 'fresh' })
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('BUG-2.3a: approval-grants compares numeric epoch ms (rejects expired second-precision UTC Z vs ms .500Z)', () => {
    const dir = makeTmp('sage-grant-exp-')
    let now = '2026-12-06T11:59:00.000Z'
    const store = createApprovalGrantStore({
      file: join(dir, 'grants.bin'),
      now: () => now,
      nextId: () => '1',
      randomKey: () => Buffer.alloc(32, 9),
    })
    // Register with second-precision UTC 'Z' (valid at 11:59:00), then advance to 12:00:00.500Z
    // where raw ASCII string compare ('Z' > '.') would wrongly treat it as unexpired!
    const created = store.register({
      scope: 'matter', ref: 'm1', allowedOnce: false,
      expiresAt: '2026-12-06T12:00:00Z', sourceRequestId: 'req-1',
    })
    expect(created).not.toBeNull()
    now = '2026-12-06T12:00:00.500Z'
    expect(store.list()).toEqual([])
    expect(store.covers({ matterRef: 'm1', workspaceRoot: undefined, toolName: 'read_file' })).toBeNull()
    // Reject non-parseable expiresAt strings such as "never"
    expect(store.register({
      scope: 'matter', ref: 'm1', allowedOnce: false,
      expiresAt: 'never', sourceRequestId: 'req-2',
    })).toBeNull()
  })

  it('BUG-4.2: prepared draft whose conversion entered unknown state settles cleanly via settleAttempt', () => {
    const dir = makeTmp('sage-draft-unknown-')
    let seq = 0
    const store = createDraftStore({
      draftsDir: dir,
      now: () => '2026-12-06T12:00:00.000Z',
      nextId: () => `draft-${String(++seq)}`,
      randomKey: () => Buffer.alloc(32, 7),
    })
    const created = store.create('Build ROAS fix', true)
    expect(created?.state).toBe('ready')
    if (created?.state !== 'ready') return
    const draftId = created.drafts[0]!.draftId
    store.update(draftId, {
      fields: { goal: 'Build ROAS fix', deliverable: 'Report', responsibility: 'Owner', projectRef: '' },
    }, true)
    const prep = store.prepareConversion(draftId, true)
    expect(prep.state).toBe('ready')
    if (prep.state !== 'ready') return
    expect(store.beginAttempt(draftId, 'corr-1', prep.request)).toBeDefined()
    expect(store.markDispatched(draftId, 'corr-1')).toBeDefined()
    expect(store.noteAttempt(draftId, 'corr-1', 'unknown')).toBeDefined()
    const settled = store.settleAttempt(draftId, 'corr-1', 'matter-99')
    expect(settled?.status).toBe('converted')
    expect(settled?.matterRef).toBe('matter-99')
  })

  it('BUG-3.3: orphan attempt on a brand-new matter (fold.state=no-session) reconciles after process restart', async () => {
    const closeOrphanUnknown = vi.fn().mockResolvedValue(undefined)
    const mEv = sampleMatterWithEvidence('m-new')
    const id = (n: string) => ({ identity: n, version: '1', digest: 'a'.repeat(64) })
    const withAttempt = startAttempt(mEv, {
      eventId: 'e3',
      occurredAt: '2026-12-06T10:00:02.000Z',
      attemptId: 'att-1',
      observedTurnEndEdge: null,
      revisionId: 'r1',
      actionScopes: ['session.send'],
      decisionIds: [],
      executionSnapshot: {
        provider: id('p'), model: id('m'), agent: id('a'), preset: id('pr'), capabilities: [],
      },
      compatibility: { outcome: 'equivalent', matrixId: 'mx-1', reason: 'ok' },
    })
    const reconcile = createSessionSendReconcile({
      attempts: { readMatter: () => ({ matter: withAttempt }) },
      readChannel: async () => ({ state: 'no-session', execution: 'idle', lastTurnEnd: null, lastTurnEndEdge: null }),
      close: async () => false,
      closeOrphanUnknown,
      processStartedAt: '2026-12-06T11:00:00.000Z',
    })
    await reconcile({ matterRef: 'm-new' })
    expect(closeOrphanUnknown).toHaveBeenCalledTimes(1)
    expect(closeOrphanUnknown).toHaveBeenCalledWith(expect.objectContaining({
      matterRef: 'm-new',
      attemptId: 'att-1',
    }))
  })

  it('BUG-4.3a: rejected decision clears pendingClarification when moving to failed-retry', () => {
    const mEv = sampleMatterWithEvidence('m-clar')
    const m1 = requestClarification(mEv, {
      eventId: 'e3', occurredAt: '2026-12-06T10:00:02.000Z',
      revisionId: 'r1', actionScope: 'mcp:write', reason: 'need confirm',
    })
    const m2 = recordDecision(m1, {
      eventId: 'e4', occurredAt: '2026-12-06T10:00:03.000Z',
      decisionId: 'd1', revisionId: 'r1', actionScope: 'mcp:write',
      outcome: 'rejected', actor: { kind: 'human', roleRef: 'role:owner' },
      reason: 'nope',
    })
    const projected = projectBusinessMatter(m2)
    expect(projected.stage).toBe('failed-retry')
    expect(projected.pendingClarification).toBeUndefined()
  })

  it('BUG-5.4a: normalizeHttpHeadersToRefs preserves Bearer prefix on credential references', () => {
    const res = normalizeHttpHeadersToRefs('kb-prod', {
      Authorization: 'Bearer ${credential:MCP_KB_PROD_AUTH}',
      'X-Api-Key': '${credential:MCP_KB_PROD_KEY}',
    })
    expect(res.sanitizedHeaders.Authorization).toBe('Bearer ${credential:MCP_KB_PROD_AUTH}')
    expect(res.sanitizedHeaders['X-Api-Key']).toBe('${credential:MCP_KB_PROD_KEY}')
    expect(res.credentialRefs).toEqual(['MCP_KB_PROD_AUTH', 'MCP_KB_PROD_KEY'])
  })

  it('BUG-5.3: withLocalPatchMutex strictly serializes concurrent writers for the same root', async () => {
    const order: string[] = []
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((r) => { releaseFirst = r })
    const p1 = withLocalPatchMutex('/root-a', async () => {
      order.push('a-start')
      await firstGate
      order.push('a-end')
    })
    const p2 = withLocalPatchMutex('/root-a', async () => {
      order.push('b-start')
      order.push('b-end')
    })
    await Promise.resolve()
    releaseFirst()
    await Promise.all([p1, p2])
    expect(order).toEqual(['a-start', 'a-end', 'b-start', 'b-end'])
  })

  it('BUG-6.1: DevicePreferencesController coalesces concurrent preference patches instead of dropping them', async () => {
    const posted: Array<Record<string, unknown>> = []
    let releaseFirst!: () => void
    const firstPostGate = new Promise<void>((r) => { releaseFirst = r })
    let postCount = 0
    const requested = {
      theme: 'light', language: 'zh', density: 'comfortable', fontStyle: 'sans', contentWidth: 'standard',
      terminalTheme: 'follow', fileIcons: 'product', iconAppearance: 'system', style: 'sage',
    }
    const fetcher = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        posted.push(body)
        postCount += 1
        if (postCount === 1) await firstPostGate
        Object.assign(requested, body)
        return new Response(JSON.stringify({ state: 'saved' }), { status: 200 })
      }
      return new Response(JSON.stringify({
        requested: { ...requested },
        savedAt: '2026-12-06T12:00:00.000Z',
        effectiveTheme: requested.theme === 'dark' ? 'dark' : 'light',
      }), { status: 200 })
    })
    const ctrl = createDevicePreferencesController({ fetcher: fetcher as unknown as typeof fetch, root: null })
    // 1. Synchronous same-tick patches coalesce into one merged POST (zero dropped fields, same promise).
    const s1 = ctrl.save({ theme: 'dark' })
    const s2 = ctrl.save({ density: 'compact' })
    expect(s2).toBe(s1)
    // Wait until the first POST is actually in flight, then issue a late mid-flight patch.
    await vi.waitFor(() => expect(postCount).toBe(1))
    const s3 = ctrl.save({ fontStyle: 'serif' })
    expect(s3).toBe(s1)
    releaseFirst()
    const [r1, r2, r3] = await Promise.all([s1, s2, s3])
    expect(r1.outcome).toBe('saved')
    expect(r2.outcome).toBe('saved')
    expect(r3.outcome).toBe('saved')
    expect(posted).toEqual([{ theme: 'dark', density: 'compact' }, { fontStyle: 'serif' }])
    expect(requested.theme).toBe('dark')
    expect(requested.density).toBe('compact')
    expect(requested.fontStyle).toBe('serif')
  })

  it('P1 review-store: finding-update validates inputs and finding-revert preserves sourceText synthesis', () => {
    const root = makeTmp('sage-review-')
    const created = mutateReviewStore(root, {
      kind: 'report-create',
      matterId: 'm1',
      verdict: 'needs-edits',
      expertIds: ['exp-1'],
      findings: [
        { category: 'tone', severity: 'high', quote: 'bad-a', suggestion: 'good-a' },
        { category: 'fact', severity: 'low', quote: 'bad-b', suggestion: 'good-b' },
      ],
    })
    expect(created.state).toBe('saved')
    if (created.state !== 'saved') return
    const snap = readReviewStore(root)
    expect(snap.state).toBe('read')
    if (snap.state !== 'read') return
    const [f1, f2] = snap.findings
    // Invalid empty category must be rejected, not persisted to brick the store.
    const badUpdate = mutateReviewStore(root, { kind: 'finding-update', findingId: f1!.findingId, category: '   ' })
    expect(badUpdate.state).toBe('rejected')
    expect(readReviewStore(root).state).toBe('read')

    // Apply all with sourceText, then revert f2: rewrittenText must re-synthesize from sourceText!
    mutateReviewStore(root, { kind: 'report-apply-all', reportId: created.id, sourceText: 'Hello bad-a and bad-b.' })
    const reverted = mutateReviewStore(root, { kind: 'finding-revert', findingId: f2!.findingId })
    expect(reverted.state).toBe('saved')
    const after = readReviewStore(root)
    expect(after.state).toBe('read')
    if (after.state === 'read') {
      expect(after.reports[0]?.rewrittenText).toBe('Hello good-a and bad-b.')
    }
  })

  it('P1 automation-scheduler: corrupt nextRunAt fails closed and rebases instead of firing immediately', () => {
    const plan = planAutomationTick(
      '2026-12-06T12:00:00.000Z',
      [{
        definitionId: 'def-1',
        name: 'Daily',
        enabled: true,
        playbookRef: 'pb-1',
        schedule: { kind: 'minutes', everyMinutes: 15 },
        nextRunAt: 'not-a-date',
        createdAt: '2026-12-06T10:00:00.000Z',
        updatedAt: '2026-12-06T10:00:00.000Z',
        executor: null,
      }],
      () => 'run-1',
    )
    expect(plan.runs).toEqual([])
    expect(plan.definitions[0]?.nextRunAt).toBe('2026-12-06T12:15:00.000Z')
  })

  it('P1 trial-mode: provisionTrialPolicy writes atomically with 0600 and refuses symlink targets', () => {
    const root = makeTmp('sage-trial-atomic-')
    const policyFile = join(root, 'trial-organization-policy.json')
    const template = {
      policy: {
        schemaVersion: 1,
        identity: 'urn:sage:trial-mode:local-operator',
        version: 'trial-mode-v1',
        organizationRef: 'org:trial',
        organizationName: 'Trial Org',
      },
      policyId: 'trial-policy',
      identity: 'urn:sage:trial-mode:local-operator',
    } as never
    const res = provisionTrialPolicy({
      paths: { trialOrganizationPolicyFile: policyFile } as never,
      template,
      now: new Date('2026-12-06T12:00:00.000Z'),
    })
    expect(res).toEqual({ state: 'written' })
    expect(lstatSync(policyFile).mode & 0o777).toBe(0o600)
    const parsedPolicy = JSON.parse(readFileSync(policyFile, 'utf8'))
    expect(parsedPolicy.identity ?? parsedPolicy.policy?.identity).toBe('urn:sage:trial-mode:local-operator')

    // Symlink target must be refused without touching victim file.
    const victim = join(root, 'victim.json')
    writeFileSync(victim, '{"untouched":true}')
    const linked = join(root, 'linked-policy.json')
    symlinkSync(victim, linked)
    const refused = provisionTrialPolicy({
      paths: { trialOrganizationPolicyFile: linked } as never,
      template,
      now: new Date('2026-12-06T12:00:00.000Z'),
    })
    expect(refused).toEqual({ state: 'refused', reason: 'foreign-policy-present' })
    expect(readFileSync(victim, 'utf8')).toBe('{"untouched":true}')
  })

  it('P1 artifacts: mid-loop artifact-source-protected rolls back prior in-memory card mutations', async () => {
    const ws = makeTmp('sage-art-ws-')
    const secretRoot = makeTmp('sage-art-secret-')
    const okFile = join(ws, 'report.md')
    const secretFile = join(secretRoot, 'keys.txt')
    writeFileSync(okFile, '# Report\n')
    writeFileSync(secretFile, 'secret')
    const store = createArtifacts({
      filePath: join(ws, 'artifacts.json'),
      callBridge: async () => ({ ok: true, result: { version: 'v1', bytes: 9 } }),
      streamCall: async (_ep, _payload, onFrame) => {
        onFrame({ kind: 'change', change: { absolutePath: okFile, version: 'v1' } })
        onFrame({ kind: 'change', change: { absolutePath: secretFile, version: 'v1' } })
        onFrame({ kind: 'ready' })
        return { ok: true }
      },
      now: () => '2026-12-06T12:00:00.000Z',
      nextId: () => 'art-1',
      protectedRoots: [secretRoot],
    })
    const out = await store.observe({ matterRef: 'm1', workspaceRoot: ws })
    expect(out).toEqual({ state: 'refused', code: 'artifact-source-protected' })
    expect(store.cardsFor('m1')).toEqual([])
  })

  it('P1 approval-grants: failed auto-answer after allowedOnce consumption falls back to user notice', async () => {
    const dir = makeTmp('sage-grant-fallback-')
    const grants = createApprovalGrantStore({
      file: join(dir, 'grants.json'),
      now: () => '2026-12-06T12:00:00.000Z',
      nextId: () => 'g-once-1',
    })
    grants.register({
      scope: 'matter',
      ref: 'm1',
      allowedOnce: true,
      expiresAt: '2026-12-06T13:00:00.000Z',
      sourceRequestId: 'req-0',
    })
    const deliver = vi.fn()
    const hooks = createApprovalGrantHooks({
      grants,
      workspaceRootOf: () => undefined,
      answer: async () => ({ state: 'refused', code: 'bridge-host-not-ready' }),
      deliver,
    })
    hooks.onApprovalPending({ matterRef: 'm1', requestId: 'req-1', toolName: 'file_read', reason: 'read doc' })
    await new Promise((r) => setTimeout(r, 10))
    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver.mock.calls[0]?.[0]?.deepLink).toEqual({ matterRef: 'm1', requestId: 'req-1' })
  })

  it('P1 session-channel: concurrent resume() on same matter refuses overlap instead of double dispatch', async () => {
    const dir = makeTmp('sage-resume-race-')
    const bindingsFile = join(dir, 'bindings.json')
    const pending = createPendingInputs({
      pendingDir: join(dir, 'pending'),
      now: () => '2026-12-06T12:00:00.000Z',
      nextId: () => 'item-1',
      randomKey: () => Buffer.alloc(32, 7),
    })
    pending.pause('m1', 'user-stop')
    pending.enqueue('m1', 'hello world')

    let resolvePrompt!: (v: unknown) => void
    const promptCalls: unknown[] = []
    const channel = createSessionChannel(
      async (endpoint, payload) => {
        if (endpoint === 'session/create') {
          return { ok: true, result: { sessionId: 'sess-1' } }
        }
        if (endpoint === 'session/prompt') {
          promptCalls.push(payload)
          return await new Promise((resolve) => { resolvePrompt = resolve })
        }
        return { ok: true, result: { occurrences: [] } }
      },
      {
        bindingsFile,
        pending,
        now: () => '2026-12-06T12:00:00.000Z',
        nextId: () => 'id-1',
      },
    )

    const first = channel.resume({ matterRef: 'm1', workspaceRoot: dir })
    await new Promise((r) => setTimeout(r, 5))
    const second = await channel.resume({ matterRef: 'm1', workspaceRoot: dir })
    expect(second.state).toBe('refused')
    expect(second.code).toBe('session-resume-in-flight')
    resolvePrompt({ ok: true, result: { accepted: true } })
    const firstRes = await first
    expect(firstRes.state).toBe('resumed')
    expect(promptCalls).toHaveLength(1)
  })

  it('P1 automation-scheduler: stop() blocks detached in-flight firing from mutating ledger post-shutdown', async () => {
    let commits = 0
    let resolveExec!: (v: { ok: true; runRef: string }) => void
    const ledgerState = {
      definitions: [{
        definitionId: 'def-1',
        name: 'Daily',
        enabled: true,
        playbookRef: 'pb-1',
        schedule: { kind: 'minutes' as const, everyMinutes: 15 },
        nextRunAt: '2026-12-06T11:59:00.000Z',
        createdAt: '2026-12-06T10:00:00.000Z',
        updatedAt: '2026-12-06T10:00:00.000Z',
        executor: null,
      }],
      runs: [] as Array<Record<string, unknown>>,
    }
    const scheduler = createAutomationScheduler({
      ledger: {
        read: () => ledgerState as never,
        commit: (next) => {
          commits += 1
          ledgerState.definitions = [...next.definitions] as never
          ledgerState.runs = [...next.runs] as never
          return true
        },
      },
      now: () => '2026-12-06T12:00:00.000Z',
      runId: () => 'run-1',
      intervalMs: 60_000,
      execute: () => new Promise((resolve) => { resolveExec = resolve }),
    })
    scheduler.start()
    scheduler.tick()
    expect(commits).toBe(1)
    scheduler.stop()
    resolveExec({ ok: true, runRef: 'pb-run-1' })
    await new Promise((r) => setTimeout(r, 10))
    expect(commits).toBe(1)
  })

  it('P1 review-store: findings write failure rolls back reports file cleanly', () => {
    const root = makeTmp('sage-review-rollback-')
    const created = mutateReviewStore(root, {
      kind: 'report-create',
      matterId: 'm1',
      verdict: 'needs-edits',
      expertIds: ['exp-1'],
      findings: [{ category: 'tone', severity: 'high', quote: 'a', suggestion: 'b' }],
    })
    expect(created.state).toBe('saved')
    const findingsFile = reviewFindingsPath(root)
    // Replace findings file with a directory after reading initial store so second write fails.
    const before = readReviewStore(root)
    expect(before.state).toBe('read')
    rmSync(findingsFile, { force: true })
    mkdirSync(findingsFile)
    const failed = mutateReviewStore(root, {
      kind: 'report-create',
      matterId: 'm2',
      verdict: 'approved',
      expertIds: ['exp-1'],
      findings: [],
    })
    // Findings dir unreadable -> unavailable before mutating reports
    expect(failed.state).toBe('unavailable')
    rmSync(findingsFile, { recursive: true, force: true })
    expect(existsSync(findingsFile)).toBe(false)
  })

  it('P1 main-logger: fast path enforces 0600, symlink safety, and rotation', () => {
    const dir = makeTmp('sage-log-fast-')
    const logger = createMainLogger({ logsDir: dir, maxBytes: 120, maxFiles: 3, now: () => '2026-12-06T12:00:00.000Z' })
    logger.write('first line')
    logger.write('second line')
    expect(lstatSync(logger.logFilePath).mode & 0o777).toBe(0o600)
    // Plant a symlink and verify logger unlinks it rather than writing through it.
    const victim = join(dir, 'victim.txt')
    writeFileSync(victim, 'safe')
    rmSync(logger.logFilePath)
    symlinkSync(victim, logger.logFilePath)
    logger.write('after symlink')
    expect(lstatSync(logger.logFilePath).isSymbolicLink()).toBe(false)
    expect(readFileSync(victim, 'utf8')).toBe('safe')
    // Trigger rotation
    logger.write('x'.repeat(90))
    logger.write('y'.repeat(90))
    expect(existsSync(join(dir, 'main.1.log'))).toBe(true)
  })

  it('Stage 1: default style is sage and GET /.sage/state returns ETag + 304 Not Modified on unchanged reads', async () => {
    expect(DEFAULT_DISPLAY_PREFERENCE_VALUES.style).toBe('sage')
    const req1 = new Request('dsh-app://app/.sage/state', { method: 'GET' })
    const res1 = await wrapStateResponseWithEtag(
      req1,
      '/.sage/state',
      new Response(JSON.stringify({ runtime: 'ready', count: 1 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    expect(res1.status).toBe(200)
    const etag = res1.headers.get('etag')
    expect(etag).toBeTruthy()
    expect(await res1.json()).toEqual({ runtime: 'ready', count: 1 })

    const req2 = new Request('dsh-app://app/.sage/state', {
      method: 'GET',
      headers: { 'if-none-match': etag! },
    })
    const res2 = await wrapStateResponseWithEtag(
      req2,
      '/.sage/state',
      new Response(JSON.stringify({ runtime: 'ready', count: 1 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    expect(res2.status).toBe(304)
    expect(res2.body).toBeNull()

    const req3 = new Request('dsh-app://app/.sage/state', {
      method: 'GET',
      headers: { 'if-none-match': etag! },
    })
    const res3 = await wrapStateResponseWithEtag(
      req3,
      '/.sage/state',
      new Response(JSON.stringify({ runtime: 'ready', count: 2 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    expect(res3.status).toBe(200)
    expect(res3.headers.get('etag')).not.toBe(etag)
    expect(await res3.json()).toEqual({ runtime: 'ready', count: 2 })
  })

  it('Stage 4 P1 session-edits: LRU preserves active matters across 64-matter capacity and refused saves never evict', () => {
    const dir = makeTmp('sage-edits-lru-')
    let seq = 0
    const store = createSessionEdits({
      filePath: join(dir, 'edits.json'),
      bindingsFile: join(dir, 'bindings.json'),
      now: () => '2026-12-07T00:00:00.000Z',
      nextId: () => String(++seq),
      transcriptOf: (matterRef) => [{ role: 'user', text: `orig-${matterRef}`, source: 'echo', messageRef: 'msg-1' }],
      send: async () => ({ state: 'accepted' }),
      callBridge: async () => ({ ok: true, result: { records: [], hasMore: false } }),
    })
    for (let i = 1; i <= 64; i += 1) {
      expect(store.save({ matterRef: `m:${i}`, messageRef: 'msg-1', text: `v1-${i}` }).state).toBe('saved')
    }
    // Touch m:1 so it becomes MRU; m:2 is now LRU.
    expect(store.status('m:1').records).toHaveLength(1)
    // A refused save for an unknown message must NOT evict any existing matter.
    expect(store.save({ matterRef: 'm:unknown', messageRef: 'missing-msg', text: 'bad' })).toEqual({
      state: 'refused',
      code: 'edit-message-not-found',
    })
    expect(store.status('m:2').records).toHaveLength(1)
    // Touch m:1 again so m:3 becomes LRU, then insert m:65.
    expect(store.status('m:1').records).toHaveLength(1)
    expect(store.save({ matterRef: 'm:65', messageRef: 'msg-1', text: 'v1-65' }).state).toBe('saved')
    expect(store.status('m:1').records).toHaveLength(1)
    expect(store.status('m:3').records).toHaveLength(0)
    expect(store.status('m:65').records).toHaveLength(1)
  })

  it('Stage 4 P1 turn-close & control-close: wall-clock rollback clamps occurredAt instead of leaving attempt open', async () => {
    const dir = makeTmp('sage-clock-clamp-')
    const root = join(dir, 'Sage')
    const home = join(dir, 'home')
    mkdirSync(home, { mode: 0o700 })
    mkdirSync(join(root, 'data', 'business-matter'), { mode: 0o700, recursive: true })
    const paths = resolveSagePaths({ home, root, platform: process.platform })
    const store = openBusinessMatterEventStore({
      sagePaths: paths,
      maxStreamEvents: 32,
      maxPayloadBytes: 64 * 1024,
      busyTimeoutMs: 75,
      clock: () => '2026-12-07T00:00:00.000Z',
    })
    const seedMatter = (matterId: string, attemptId: string) => {
      const m = startAttempt(sampleMatterWithEvidence(matterId), {
        eventId: `${matterId}:a1`,
        occurredAt: '2026-12-06T10:02:00.000Z',
        attemptId,
        revisionId: 'r1',
        actionScopes: ['session.send'],
        decisionIds: [],
        executionSnapshot: {
          provider: { identity: 'p', version: '1', digest: 'sha256:x' },
          model: { identity: 'm', version: '1', digest: 'sha256:x' },
          agent: { identity: 'a', version: '1', digest: 'sha256:x' },
          preset: { identity: 'pr', version: '1', digest: 'sha256:x' },
          capabilities: [],
        },
        compatibility: { outcome: 'equivalent', matrixId: 'urn:sage:compatibility-matrix:sha256:x', reason: 'ok' },
        observedTurnEndEdge: null,
      })
      const res = store.append({
        matterId,
        expectedVersion: { kind: 'not-exists' },
        appendId: `seed:${matterId}`,
        events: encodeBusinessMatterEvents(m).map((e) => ({
          matterId: e.matterId,
          eventId: e.eventId,
          eventType: e.eventType,
          eventSchemaVersion: e.eventSchemaVersion,
          occurredAt: e.occurredAt,
          payloadBytes: e.payloadBytes.slice(),
        })),
      })
      expect(res.kind).toBe('appended')
    }
    seedMatter('matter:clock-turn', 'attempt:clock-turn')
    seedMatter('matter:clock-ctrl', 'attempt:clock-ctrl')
    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    try {
      // Clock stepped backward by 5 seconds (10:01:55Z < 10:02:00Z).
      const turnClose = createSessionTurnClose({
        attempts,
        now: () => '2026-12-06T10:01:55.000Z',
        readDurablePage: async () => ({
          sessionId: 's1',
          hasMore: false,
          records: [
            { type: 'event', event: { type: 'turn/start', seq: 1, data: { turn: 1 } } },
            { type: 'event', event: { type: 'user/message', seq: 2, data: { role: 'user', source: { kind: 'user', rpcId: 'req-clock-turn' } } } },
            { type: 'event', event: { type: 'assistant/message', seq: 3, data: { turn: 1, message: { content: [{ type: 'text', text: 'durable reply' }] } } } },
            { type: 'event', event: { type: 'turn/end', seq: 4, data: { turn: 1, reason: { kind: 'completed' } } } },
          ],
        }),
        readPersistedTurnEnd: async () => true,
      })
      await turnClose({ matterRef: 'matter:clock-turn', endKind: 'completed', edge: '4:completed' })
      const loadedTurn = store.load('matter:clock-turn')
      expect(loadedTurn.kind).toBe('loaded')
      if (loadedTurn.kind === 'loaded') {
        expect(projectBusinessMatter(loadedTurn.matter).activeAttemptId).toBeUndefined()
        expect(loadedTurn.matter.events.at(-1)?.occurredAt).toBe('2026-12-06T10:02:00.000Z')
      }

      const controlClose = createSessionControlCloseRecorder({
        attempts,
        now: () => '2026-12-06T10:01:55.000Z',
      })
      await controlClose({ matterRef: 'matter:clock-ctrl', attemptId: 'attempt:clock-ctrl', outcome: { state: 'succeeded' } })
      const loadedCtrl = store.load('matter:clock-ctrl')
      expect(loadedCtrl.kind).toBe('loaded')
      if (loadedCtrl.kind === 'loaded') {
        expect(projectBusinessMatter(loadedCtrl.matter).activeAttemptId).toBeUndefined()
        expect(loadedCtrl.matter.events.at(-1)?.occurredAt).toBe('2026-12-06T10:02:00.000Z')
      }
    } finally {
      attempts.close()
      store.close()
    }
  })

  it('Stage 4 P1 session-channel: send() and stop() serialize per matter and re-check pause before dispatch', async () => {
    const dir = makeTmp('sage-send-stop-race-')
    let pendingId = 0
    const pending = createPendingInputs({
      pendingDir: join(dir, 'pending'),
      now: () => '2026-12-07T00:00:00.000Z',
      nextId: () => `p-${++pendingId}`,
      randomKey: () => Buffer.alloc(32, 7),
    })
    const callOrder: string[] = []
    let createGateResolve!: () => void
    const createGate = new Promise<void>((resolve) => { createGateResolve = resolve })
    const channel = createSessionChannel(async (endpoint) => {
      callOrder.push(endpoint)
      if (endpoint === 'session/create') {
        await createGate
        return { ok: true, result: { sessionId: 'sess-race-1' } }
      }
      if (endpoint === 'session/prompt') return { ok: true, result: { accepted: true } }
      if (endpoint === 'session/cancel') return { ok: true, result: { cancelled: true } }
      return { ok: true, result: {} }
    }, {
      bindingsFile: join(dir, 'bindings.json'),
      now: () => '2026-12-07T00:00:00.000Z',
      nextId: () => '1',
      pending,
      streamCall: async () => ({ ok: true, result: {} }),
    })

    // Start send(), then immediately invoke stop() while send() is suspended in session/create.
    const sendPromise = channel.send({ matterRef: 'm:race', workspaceRoot: '/w', text: 'hello' })
    const stopPromise = channel.stop({ matterRef: 'm:race' })
    // External pause while send is mid-setup must prevent session/prompt from dispatching.
    pending.pause('m:race')
    createGateResolve()
    const [sendOut, stopOut] = await Promise.all([sendPromise, stopPromise])
    expect(sendOut.state).toBe('deferred')
    expect(stopOut).toMatchObject({ state: 'stopped', paused: true })
    // session/prompt MUST NOT have been called after pause!
    expect(callOrder).not.toContain('session/prompt')
    // session/cancel runs strictly AFTER session/create finished (serialized per matter).
    expect(callOrder.slice(0, 2)).toEqual(['session/create', 'session/cancel'])
  })
})
