/**
 * 十步链的端到端半：真实 HTTP、真实发布件、真实数据根。
 *
 * 与 session-prompt-dispatch.spec.ts（三套独立桩的单测）分开，是因为两者的成本与
 * 失败原因不同：改 dispatch 语义不该重新封一套矩阵发布件，改 e2e 装配也不该连带
 * 跑单测桩矩阵。
 */
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { handleSageServiceRequest } from '../src/appservice/route-skeleton.js'
import { createSageAppServiceProviders } from '../src/main/app-service.js'
import { createActiveMatterContext } from '../src/main/matter/active-matter-context.js'
import { createSessionPromptAttemptStore } from '../src/main/session/session-prompt-attempt-store.js'
import { loadSessionPromptRequirementBundle } from '../src/main/runtime/publication-bundle.js'
import { createBundledCapabilityRegistryProvider } from '../src/security/capability-registry-provider.js'
import { createBusinessMatter, enterEvidence, failAttempt, projectBusinessMatter, startAttempt } from '../src/domain/business-matter.js'
import { encodeBusinessMatterEvents } from '../src/domain/business-matter-codec.js'
import { openBusinessMatterEventStore } from '../src/persistence/business-matter-event-store.js'
import {
  createBundledCompatibilityMatrixProviderV2,
  sealCompatibilityMatrixBundleV2,
  sealCompatibilityMatrixRevocationSourceV2,
} from '../src/security/compatibility-matrix-provider.js'
import {
  canonicalizeCompatibilityMatrixV2,
  computeCompatibilityMatrixIdV2,
  type CompatibilityMatrixV2,
  type RuntimeDescriptorV2,
  type RuntimeInventoryEvidenceV2,
} from '../src/security/compatibility.js'
import { resolveSagePaths } from '../src/profile/paths.js'
import { MATTER_ID, OBSERVED, REVISION_ID } from './support/session-prompt-dispatch-fixtures.js'

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url))
const TARGET_SEMANTIC_DIGEST = 'urn:sage:target-semantic:sha256:ac056f91d756aa547b9b0ae947765d9b3edad9b812269167f91b02316c72bfaa'

const reobs = JSON.parse(readFileSync(join(APP_ROOT, 'test/support/reobs-runtime-inventory.json'), 'utf8')) as {
  kind: string
  descriptor: RuntimeDescriptorV2
  evidence: RuntimeInventoryEvidenceV2
}
const observation = { descriptor: reobs.descriptor, evidence: reobs.evidence }

const cleanups: Array<() => void | Promise<void>> = []
afterEach(async () => {
  let cleanup = cleanups.pop()
  while (cleanup !== undefined) {
    await cleanup()
    cleanup = cleanups.pop()
  }
})

describe('the ten-step chain answers real operations end to end', () => {
  const callerBinding = { correlation: 'caller:session-core' }

  function testPublication() {
    const matrix: CompatibilityMatrixV2 = {
      schemaVersion: 'sage.compatibility-matrix.v2',
      canonicalizationVersion: 'sage.compatibility-canonical-json.v2',
      semanticVersion: '2.0.0',
      targetContractVersion: 'sage.compatibility-target-semantic.v2',
      runtimeContractVersion: 'sage.runtime-descriptor.v2',
      issuer: { identity: 'authority:sage-compatibility', version: '2.0.0', digest: `sha256:${'a'.repeat(64)}` },
      // ADR-0326: mirrors the shipped window and always covers the recorded evidence instant.
      validFrom: '2026-10-11T00:00:00.000Z',
      expiresAt: '2027-10-11T00:00:00.000Z',
      rules: [
        {
          ruleId: 'rule:sage-session-prompt-v1',
          targetSemanticDigest: TARGET_SEMANTIC_DIGEST,
          runtimeDescriptorDigest: reobs.descriptor.runtimeDescriptorDigest,
          outcome: 'equivalent',
          reasonCode: 'owner-approved-exact-pair',
          reason: 'test window covering the observed evidence instant',
        },
        // The three control scopes (ADR-0317 stage 2): same pairing, their own shipped semantics.
        {
          ruleId: 'rule:sage-session-approval-v1',
          targetSemanticDigest: 'urn:sage:target-semantic:sha256:6369099caff1229dab7775d500ae0bb6faf0ab04d1cd7de947ddf5c9f9ca3158',
          runtimeDescriptorDigest: reobs.descriptor.runtimeDescriptorDigest,
          outcome: 'equivalent',
          reasonCode: 'owner-approved-exact-pair',
          reason: 'test window covering the observed evidence instant',
        },
        {
          ruleId: 'rule:sage-session-pending-v1',
          targetSemanticDigest: 'urn:sage:target-semantic:sha256:9a5822dfa72b1d7d2328b767e70e531fcbeec9c6b500df1098212c1c14808f74',
          runtimeDescriptorDigest: reobs.descriptor.runtimeDescriptorDigest,
          outcome: 'equivalent',
          reasonCode: 'owner-approved-exact-pair',
          reason: 'test window covering the observed evidence instant',
        },
        {
          ruleId: 'rule:sage-session-queue-v1',
          targetSemanticDigest: 'urn:sage:target-semantic:sha256:05876ce9f21b45893a718a385a7e0c1af58f21ebca411c3fcde727eb86d6084e',
          runtimeDescriptorDigest: reobs.descriptor.runtimeDescriptorDigest,
          outcome: 'equivalent',
          reasonCode: 'owner-approved-exact-pair',
          reason: 'test window covering the observed evidence instant',
        },
      ],
    }
    const canonicalMatrix = canonicalizeCompatibilityMatrixV2(matrix)
    const sealed = sealCompatibilityMatrixBundleV2({
      schemaVersion: 'sage.compatibility-matrix-bundle.v2',
      canonicalizationVersion: 'sage.compatibility-matrix-bundle-canonical-json.v2',
      providerProvenanceDigest: `sha256:${'b'.repeat(64)}`,
      artifacts: [{ matrixId: computeCompatibilityMatrixIdV2(canonicalMatrix), canonicalMatrix }],
    })
    if (!sealed.ok) throw new Error(sealed.reason)
    const revocation = sealCompatibilityMatrixRevocationSourceV2({
      schemaVersion: 'sage.compatibility-matrix-revocation-source.v2',
      canonicalizationVersion: 'sage.compatibility-matrix-revocation-canonical-json.v2',
      createdAt: '2026-10-10T00:00:00.000Z',
      sourceProvenanceDigest: `sha256:${'c'.repeat(64)}`,
      entries: [],
    })
    if (!revocation.ok) throw new Error(revocation.reason)
    return {
      ok: true as const,
      provider: createBundledCompatibilityMatrixProviderV2(sealed.value, revocation.value),
      bundleId: sealed.value.bundleId,
      matrixId: sealed.value.artifacts[0]!.matrixId,
      revocationSourceId: revocation.value.sourceId,
      bundle: sealed.value,
      revocationSource: revocation.value,
    }
  }

  it('POST /.sage/session/send answers accepted with the channel identity, and a second send stays blocked by the open attempt', async () => {
    const container = await mkdtemp(join(await realpath(tmpdir()), 'sage-dispatch-e2e-'))
    cleanups.push(() => rm(container, { recursive: true, force: true }))
    const root = join(container, 'Sage')
    const home = join(container, 'home')
    await mkdir(home, { mode: 0o700 })
    await mkdir(join(root, 'data', 'business-matter'), { mode: 0o700, recursive: true })
    const paths = resolveSagePaths({ home, root, platform: process.platform })
    await writeFile(paths.organizationPolicyFile, JSON.stringify({
      schemaVersion: 'sage.organization-policy.v1',
      organizationId: 'organization:sage',
      policy: { identity: 'policy:local', version: '1' },
      validFrom: '2026-10-01T00:00:00Z',
      expiresAt: '2027-10-01T00:00:00Z',
      membership: { mode: 'instance-operator', roleRefs: ['role:owner'] },
      grants: [{
        roleRef: 'role:owner',
        operation: 'session.send',
        actionScope: 'session.prompt',
        effectClass: 'external-write',
        requiresDecision: false,
      }],
    }), 'utf8')

    // Seed the domain state the chain requires: create → revision entered with the policy.
    const seedStore = openBusinessMatterEventStore({
      sagePaths: paths,
      maxStreamEvents: 32,
      maxPayloadBytes: 64 * 1024,
      busyTimeoutMs: 75,
      clock: () => '2026-10-10T15:00:00.000Z',
    })
    cleanups.push(() => seedStore.close())
    const created = createBusinessMatter({
      matterId: MATTER_ID,
      eventId: `${MATTER_ID}:created`,
      occurredAt: '2026-10-10T10:00:00Z',
      goal: 'Dispatch the first admitted send.',
      responsibleParty: { kind: 'human', roleRef: 'role:owner' },
    })
    const withRevision = enterEvidence(created, {
      eventId: `${MATTER_ID}:revision-1`,
      occurredAt: '2026-10-10T10:01:00Z',
      revisionId: REVISION_ID,
      changeReason: 'Declare the bounded session.prompt action.',
      scope: 'One prompt send under the admitted chain.',
      permissionBoundary: 'No external mutation beyond the session channel.',
      dataDestination: 'Sage session channel.',
      evidence: [{
        evidenceId: 'evidence:dispatch-1',
        source: 'fixture:dispatch',
        observedAt: '2026-10-10T10:00:30Z',
        status: 'supported',
      }],
      unknowns: [],
      options: [],
      dependencies: [],
      experienceRefs: [],
      actionPolicies: [{
        actionScope: 'session.prompt',
        effectClass: 'external-write',
        requiresDecision: false,
      }],
    })
    const seedEvents = encodeBusinessMatterEvents(withRevision).map((event) => ({
      matterId: event.matterId,
      eventId: event.eventId,
      eventType: event.eventType,
      eventSchemaVersion: event.eventSchemaVersion,
      occurredAt: event.occurredAt,
      payloadBytes: event.payloadBytes.slice(),
    }))
    const seeded = seedStore.append({
      matterId: MATTER_ID,
      expectedVersion: { kind: 'not-exists' },
      appendId: 'seed:dispatch-1',
      events: seedEvents,
    })
    expect(seeded.kind).toBe('appended')

    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const sessionSend = vi.fn(async (request: { readonly requestId?: string }) => ({
      state: 'accepted' as const,
      sessionId: 'session:sage.e2e',
      requestId: request.requestId ?? '',
      mode: 'queue' as const,
    }))

    const activeMatterContext = createActiveMatterContext()
    expect(activeMatterContext.activate({
      expectedContextGeneration: 0,
      next: {
        actorScopeRef: 'actor:local',
        matterId: MATTER_ID,
        revisionId: REVISION_ID,
        workspaceRef: 'workspace:active',
        trustedWorkspaceRoot: '/trusted/workspace',
        sessionRef: 'session:active',
        frameGeneration: 7,
      },
    }).ok).toBe(true)

    const registryLoad = JSON.parse(readFileSync(join(APP_ROOT, 'publications', 'session-prompt.capability-registry.json'), 'utf8')) as {
      snapshotId: string
    } & Record<string, unknown>
    const { snapshotId: _ignored, ...registryBody } = registryLoad
    void _ignored

    const providers = createSageAppServiceProviders({
      viewState: null,
      vault: {
        status: () => 'signed-out' as const,
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        signOut: () => undefined,
        identitySession: () => ({
          sessionRef: 'session:active',
          identityHandle: 'actor:local',
          issuer: 'https://issuer.invalid',
          authenticatedAt: '2026-10-01T00:00:00.000Z',
          expiresAt: '2027-01-01T00:00:00.000Z',
        }),
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding,
      activeMatterContext,
      framePolicySnapshot: () => ({ generation: 7, ready: true, contaminated: false, contaminationReasons: [] }),
      matterRehydrate: (() => ({ matter: {} as never, current: true })) as never,
      matterLinks: () => ({
        state: 'read',
        links: [{
          matterRef: MATTER_ID,
          workspaceRef: 'workspace:active',
          workspacePath: '/trusted/workspace',
          linkedAt: '2026-10-01T00:00:00.000Z',
          isDefault: true,
        }],
        trail: [],
      }),
      workspaceList: async () => ({
        source: 'workspace-follow', state: 'read', reason: null,
        entries: [{
          workspaceId: 'workspace:active',
          path: '/trusted/workspace',
          title: 'Workspace', sessionCount: 0,
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-01T00:00:00.000Z',
        }],
        order: ['workspace:active'], archivedSessions: 0, frames: 1, unapplied: 0,
      }),
      sessionSend,
      authority: {
        policyPath: paths.organizationPolicyFile,
        readFileBytes: (path: string) => readFileSync(path),
        now: () => '2026-10-12T00:00:00.000Z',
      },
      requirementBundle: loadSessionPromptRequirementBundle(),
      compatibilityPublication: testPublication(),
      runtimeInventoryObservation: () => observation,
      runtimeInventoryReadiness: { snapshot: () => ({ state: 'settled' as const, result: { kind: 'available' as const, descriptor: observation.descriptor, evidence: observation.evidence } }) },
      capabilityRegistry: createBundledCapabilityRegistryProvider(registryBody as never),
      runtimeEffective: () => OBSERVED,
      sessionPromptAttempts: attempts,
      readSendState: async () => ({ state: 'no-session', execution: 'idle', paused: false, pending: [] }),
      // ADR-0296: no prior turn end in the fixture fold.
      readObservedTurnEndEdge: async () => null,
      revisionDigest: (matterId: string, revisionId: string) => attempts.revisionDigest(matterId, revisionId),
    })

    const post = () => handleSageServiceRequest(new Request('dsh-app://app/.sage/session/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef: MATTER_ID, workspaceRoot: '/renderer/path', text: 'run' }),
    }), { callerBinding, providers })

    const first = await (await post()).json()
    expect(first).toEqual({
      state: 'accepted',
      sessionId: 'session:sage.e2e',
      requestId: sessionSend.mock.calls[0]?.[0].requestId,
      mode: 'queue',
    })
    expect(sessionSend).toHaveBeenCalledTimes(1)
    expect(sessionSend.mock.calls[0]?.[0].requestId).toMatch(/^req-sage\./u)

    // The attempt stays open until the turn-close flow lands (registered follow-up): a second
    // send fails closed at persist and never reaches the channel.
    const second = await (await post()).json()
    expect(second).toEqual({ state: 'refused', code: 'protected-effect-unavailable' })
    expect(sessionSend).toHaveBeenCalledTimes(1)
  })

  // ADR-0548 / Sanbao#1: the second row is the defect itself — an approval is only ever pending
  // while its parent send attempt is active, and the answer must be recorded beside that attempt.
  it.each([false, true])('answers a real approval end to end over the admitted chain (ADR-0317 stage 3; parent attempt active: %s)', async (activeParent) => {
    const PARENT_ATTEMPT_ID = 'attempt:sage.parent-send-1'
    const container = await mkdtemp(join(await realpath(tmpdir()), 'sage-dispatch-approval-e2e-'))
    cleanups.push(() => rm(container, { recursive: true, force: true }))
    const root = join(container, 'Sage')
    const home = join(container, 'home')
    await mkdir(home, { mode: 0o700 })
    await mkdir(join(root, 'data', 'business-matter'), { mode: 0o700, recursive: true })
    const paths = resolveSagePaths({ home, root, platform: process.platform })
    await writeFile(paths.organizationPolicyFile, JSON.stringify({
      schemaVersion: 'sage.organization-policy.v1',
      organizationId: 'organization:sage',
      policy: { identity: 'policy:local', version: '1' },
      validFrom: '2026-10-01T00:00:00Z',
      expiresAt: '2027-10-01T00:00:00Z',
      membership: { mode: 'instance-operator', roleRefs: ['role:owner'] },
      // The strictest grant shape: the answer op IS a decision, so requiresDecision must match.
      grants: [{
        roleRef: 'role:owner',
        operation: 'session.approval.answer',
        actionScope: 'session.approval',
        effectClass: 'external-write',
        requiresDecision: true,
      }],
    }), 'utf8')

    const seedStore = openBusinessMatterEventStore({
      sagePaths: paths,
      maxStreamEvents: 32,
      maxPayloadBytes: 64 * 1024,
      busyTimeoutMs: 75,
      clock: () => '2026-10-10T15:00:00.000Z',
    })
    cleanups.push(() => seedStore.close())
    const created = createBusinessMatter({
      matterId: MATTER_ID,
      eventId: `${MATTER_ID}:created`,
      occurredAt: '2026-10-10T10:00:00Z',
      goal: 'Answer the first admitted approval.',
      responsibleParty: { kind: 'human', roleRef: 'role:owner' },
    })
    const withRevision = enterEvidence(created, {
      eventId: `${MATTER_ID}:revision-1`,
      occurredAt: '2026-10-10T10:01:00Z',
      revisionId: REVISION_ID,
      changeReason: 'Declare the bounded session-control scopes.',
      scope: 'One approval answer under the admitted chain.',
      permissionBoundary: 'No external mutation beyond the approval answer.',
      dataDestination: 'Sage approval store.',
      evidence: [{
        evidenceId: 'evidence:approval-1',
        source: 'fixture:dispatch',
        observedAt: '2026-10-10T10:00:30Z',
        status: 'supported',
      }],
      unknowns: [],
      options: [],
      dependencies: [],
      experienceRefs: [],
      actionPolicies: [
        { actionScope: 'session.prompt', effectClass: 'external-write', requiresDecision: false },
        // The revision declares the scope EXECUTABLE: the domain's requiresDecision (a recorded
        // matter decision before an attempt) must not gate an answer that IS the live decision —
        // the decision-capability requirement lives in the identity grant below, not here.
        { actionScope: 'session.approval', effectClass: 'external-write', requiresDecision: false },
      ],
    })
    const versioned = (identity: string) => ({ identity, version: '1', digest: `sha256:${identity}` })
    const seeded = activeParent
      ? startAttempt(withRevision, {
          eventId: `attempt-started:${PARENT_ATTEMPT_ID}`,
          occurredAt: '2026-10-10T10:02:00Z',
          attemptId: PARENT_ATTEMPT_ID,
          revisionId: REVISION_ID,
          actionScopes: ['session.prompt'],
          decisionIds: [],
          observedTurnEndEdge: null,
          executionSnapshot: {
            provider: versioned('provider:p'), model: versioned('model:m'), agent: versioned('agent:a'),
            preset: versioned('preset:p'), capabilities: [versioned('capability:c')],
          },
          compatibility: { outcome: 'equivalent', matrixId: 'matrix:parent', reason: 'Seeded parent send attempt.' },
        })
      : withRevision
    const seedEvents = encodeBusinessMatterEvents(seeded).map((event) => ({
      matterId: event.matterId,
      eventId: event.eventId,
      eventType: event.eventType,
      eventSchemaVersion: event.eventSchemaVersion,
      occurredAt: event.occurredAt,
      payloadBytes: event.payloadBytes.slice(),
    }))
    expect(seedStore.append({
      matterId: MATTER_ID,
      expectedVersion: { kind: 'not-exists' },
      appendId: 'seed:approval-1',
      events: seedEvents,
    }).kind).toBe('appended')

    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const receipt = {
      requestId: 'approval:1',
      state: 'accepted' as const,
      outcome: 'allowed-once' as const,
      submittedAt: '2026-10-12T00:00:00.000Z',
      code: null,
      verifyOnly: false,
    }
    const sessionApprovalAnswer = vi.fn(async () => ({ state: 'recorded' as const, receipt }))

    const activeMatterContext = createActiveMatterContext()
    expect(activeMatterContext.activate({
      expectedContextGeneration: 0,
      next: {
        actorScopeRef: 'actor:local',
        matterId: MATTER_ID,
        revisionId: REVISION_ID,
        workspaceRef: 'workspace:active',
        trustedWorkspaceRoot: '/trusted/workspace',
        sessionRef: 'session:active',
        frameGeneration: 7,
      },
    }).ok).toBe(true)

    const providers = createSageAppServiceProviders({
      viewState: null,
      vault: {
        status: () => 'signed-out' as const,
        snapshot: () => ({ status: 'signed-out' as const, displayName: null }),
        signOut: () => undefined,
        identitySession: () => ({
          sessionRef: 'session:active',
          identityHandle: 'actor:local',
          issuer: 'https://issuer.invalid',
          authenticatedAt: '2026-10-01T00:00:00.000Z',
          expiresAt: '2027-01-01T00:00:00.000Z',
        }),
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding,
      activeMatterContext,
      framePolicySnapshot: () => ({ generation: 7, ready: true, contaminated: false, contaminationReasons: [] }),
      matterRehydrate: (() => ({ matter: {} as never, current: true })) as never,
      matterLinks: () => ({
        state: 'read',
        links: [{
          matterRef: MATTER_ID,
          workspaceRef: 'workspace:active',
          workspacePath: '/trusted/workspace',
          linkedAt: '2026-10-01T00:00:00.000Z',
          isDefault: true,
        }],
        trail: [],
      }),
      workspaceList: async () => ({
        source: 'workspace-follow', state: 'read', reason: null,
        entries: [{
          workspaceId: 'workspace:active',
          path: '/trusted/workspace',
          title: 'Workspace', sessionCount: 0,
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-01T00:00:00.000Z',
        }],
        order: ['workspace:active'], archivedSessions: 0, frames: 1, unapplied: 0,
      }),
      // The dispatch wiring requires the send port; this chain never reaches it.
      sessionSend: vi.fn(),
      sessionApprovalAnswer,
      authority: {
        policyPath: paths.organizationPolicyFile,
        readFileBytes: (path: string) => readFileSync(path),
        now: () => '2026-10-12T00:00:00.000Z',
      },
      requirementBundle: loadSessionPromptRequirementBundle(),
      compatibilityPublication: testPublication(),
      runtimeInventoryObservation: () => observation,
      runtimeInventoryReadiness: { snapshot: () => ({ state: 'settled' as const, result: { kind: 'available' as const, descriptor: observation.descriptor, evidence: observation.evidence } }) },
      capabilityRegistry: createBundledCapabilityRegistryProvider((() => {
        const registryLoad = JSON.parse(readFileSync(join(APP_ROOT, 'publications', 'session-prompt.capability-registry.json'), 'utf8')) as { snapshotId: string } & Record<string, unknown>
        const { snapshotId: _ignored, ...body } = registryLoad
        void _ignored
        return body
      })() as never),
      runtimeEffective: () => OBSERVED,
      sessionPromptAttempts: attempts,
      readObservedTurnEndEdge: async () => null,
      revisionDigest: (matterId: string, revisionId: string) => attempts.revisionDigest(matterId, revisionId),
    })

    const response = await handleSageServiceRequest(new Request('dsh-app://app/.sage/session/approval-answer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef: MATTER_ID, requestId: 'approval:1', outcome: 'allowed-once' }),
    }), { callerBinding, providers })

    expect(await response.json()).toEqual({ state: 'recorded', receipt })
    expect(sessionApprovalAnswer).toHaveBeenCalledTimes(1)
    expect(sessionApprovalAnswer).toHaveBeenCalledWith({ matterRef: MATTER_ID, requestId: 'approval:1', outcome: 'allowed-once' })

    // ADR-0548: the answer is a decision about an attempt, not an attempt. The matter stream
    // gains one zero-state marker with the user's answer and no attempt event; a parent attempt
    // stays the one active attempt and is named as the answer's parent.
    const read = attempts.readMatter(MATTER_ID)
    if (read === undefined || 'denied' in read) throw new Error('matter must read')
    const parent = activeParent ? PARENT_ATTEMPT_ID : undefined
    expect(read.matter.events.map((event) => event.type).slice(2))
      .toEqual([...(activeParent ? ['attempt-started'] : []), 'session-op-recorded'])
    const afterAnswer = projectBusinessMatter(read.matter)
    expect(afterAnswer.attempts.map((attempt) => attempt.attemptId)).toEqual(activeParent ? [PARENT_ATTEMPT_ID] : [])
    expect(afterAnswer.activeAttemptId).toBe(parent)
    expect(afterAnswer.sessionOps.map((op) => [op.op, op.outcome, op.parentAttemptId]))
      .toEqual([['session.approval.answer', 'allowed-once', parent]])

    const second = await handleSageServiceRequest(new Request('dsh-app://app/.sage/session/approval-answer', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef: MATTER_ID, requestId: 'approval:1', outcome: 'allowed-once' }),
    }), { callerBinding, providers })
    expect(await second.json()).toEqual({ state: 'recorded', receipt })
    expect(sessionApprovalAnswer).toHaveBeenCalledTimes(2)
  })
  it('re-arms a failed-retry matter on the next POST /.sage/session/send and rebinds activeMatterContext to the new revision (ADR-0435)', async () => {
    const container = await mkdtemp(join(await realpath(tmpdir()), 'sage-dispatch-rearm-e2e-'))
    cleanups.push(() => rm(container, { recursive: true, force: true }))
    const root = join(container, 'Sage')
    const home = join(container, 'home')
    await mkdir(home, { mode: 0o700 })
    await mkdir(join(root, 'data', 'business-matter'), { mode: 0o700, recursive: true })
    const paths = resolveSagePaths({ home, root, platform: process.platform })
    await writeFile(paths.organizationPolicyFile, JSON.stringify({
      schemaVersion: 'sage.organization-policy.v1',
      organizationId: 'organization:sage',
      policy: { identity: 'policy:local', version: '1' },
      validFrom: '2026-10-01T00:00:00Z',
      expiresAt: '2027-10-01T00:00:00Z',
      membership: { mode: 'instance-operator', roleRefs: ['role:owner'] },
      grants: [
        {
          roleRef: 'role:owner',
          operation: 'session.prepare',
          actionScope: 'session.prepare',
          effectClass: 'local-write',
          requiresDecision: false,
        },
        {
          roleRef: 'role:owner',
          operation: 'session.send',
          actionScope: 'session.prompt',
          effectClass: 'external-write',
          requiresDecision: false,
        },
      ],
    }), 'utf8')

    let clockMs = Date.parse('2026-10-12T00:00:00.000Z')
    const nextIso = () => {
      clockMs += 1000
      return new Date(clockMs).toISOString()
    }

    const seedStore = openBusinessMatterEventStore({
      sagePaths: paths,
      maxStreamEvents: 32,
      maxPayloadBytes: 64 * 1024,
      busyTimeoutMs: 75,
      clock: nextIso,
    })
    cleanups.push(() => seedStore.close())
    const created = createBusinessMatter({
      matterId: MATTER_ID,
      eventId: `${MATTER_ID}:created`,
      occurredAt: '2026-10-10T10:00:00Z',
      goal: 'Recover from a failed turn and send again.',
      responsibleParty: { kind: 'human', roleRef: 'role:owner' },
    })
    const withRevision = enterEvidence(created, {
      eventId: `${MATTER_ID}:revision-1`,
      occurredAt: '2026-10-10T10:01:00Z',
      revisionId: REVISION_ID,
      changeReason: 'Initial working revision.',
      scope: 'One prompt send under the admitted chain.',
      permissionBoundary: 'No external mutation beyond the session channel.',
      dataDestination: 'Sage session channel.',
      evidence: [{
        evidenceId: 'evidence:rearm-1',
        source: 'fixture:dispatch',
        observedAt: '2026-10-10T10:00:30Z',
        status: 'supported',
      }],
      unknowns: [],
      options: [],
      dependencies: [],
      experienceRefs: [],
      actionPolicies: [{
        actionScope: 'session.prompt',
        effectClass: 'external-write',
        requiresDecision: false,
      }],
    })
    const seedEvents = encodeBusinessMatterEvents(withRevision).map((event) => ({
      matterId: event.matterId,
      eventId: event.eventId,
      eventType: event.eventType,
      eventSchemaVersion: event.eventSchemaVersion,
      occurredAt: event.occurredAt,
      payloadBytes: event.payloadBytes.slice(),
    }))
    expect(seedStore.append({
      matterId: MATTER_ID,
      expectedVersion: { kind: 'not-exists' },
      appendId: 'seed:rearm-1',
      events: seedEvents,
    }).kind).toBe('appended')

    const attempts = createSessionPromptAttemptStore({ sagePaths: paths })
    cleanups.push(() => attempts.close())
    const sessionSend = vi.fn(async (request: { readonly requestId?: string }) => ({
      state: 'accepted' as const,
      sessionId: 'session:sage.e2e',
      requestId: request.requestId ?? '',
      mode: 'queue' as const,
    }))

    const activeMatterContext = createActiveMatterContext()
    expect(activeMatterContext.activate({
      expectedContextGeneration: 0,
      next: {
        actorScopeRef: 'actor:local',
        matterId: MATTER_ID,
        revisionId: REVISION_ID,
        workspaceRef: 'workspace:active',
        trustedWorkspaceRoot: '/trusted/workspace',
        sessionRef: 'session:active',
        frameGeneration: 7,
      },
    }).ok).toBe(true)

    const registryLoad = JSON.parse(readFileSync(join(APP_ROOT, 'publications', 'session-prompt.capability-registry.json'), 'utf8')) as {
      snapshotId: string
    } & Record<string, unknown>
    const { snapshotId: _ignored, ...registryBody } = registryLoad
    void _ignored

    const providers = createSageAppServiceProviders({
      viewState: async () => ({
        schemaVersion: 'sage.view-state.v1',
        service: { reason: 'authenticated', auth: { status: 'signed-in', displayName: 'Local Operator' } },
        runtime: { status: 'ready', message: 'dsh 0.2.1-rc.5', retryable: true },
        matter: null,
      } as never),
      authorizeProjectionRead: async () => ({
        state: 'allowed' as const,
        decisionRef: 'decision:read-state',
        actorScopeRef: 'actor:local',
      }),
      vault: {
        status: () => 'signed-in' as const,
        snapshot: () => ({ status: 'signed-in' as const, displayName: 'Local Operator' }),
        signOut: () => undefined,
        identitySession: () => ({
          sessionRef: 'session:active',
          identityHandle: 'actor:local',
          issuer: 'https://issuer.invalid',
          authenticatedAt: '2026-10-01T00:00:00.000Z',
          expiresAt: '2027-01-01T00:00:00.000Z',
        }),
      } as never,
      adapter: { startLogin: async () => ({ ok: false as const, code: 'probe' }) } as never,
      callerBinding,
      activeMatterContext,
      framePolicySnapshot: () => ({ generation: 7, ready: true, contaminated: false, contaminationReasons: [] }),
      // Real revision currency check: compares the bound revisionId against the store's currentRevisionId.
      matterRehydrate: (({ matterId, revisionId }: { readonly matterId: string, readonly revisionId: string }) => {
        const read = attempts.readMatter(matterId)
        if (read === undefined || 'denied' in read) return { denied: 'not-found' as const }
        const proj = projectBusinessMatter(read.matter)
        return { matter: proj as never, current: proj.currentRevisionId === revisionId }
      }) as never,
      matterLinks: () => ({
        state: 'read',
        links: [{
          matterRef: MATTER_ID,
          workspaceRef: 'workspace:active',
          workspacePath: '/trusted/workspace',
          linkedAt: '2026-10-01T00:00:00.000Z',
          isDefault: true,
        }],
        trail: [],
      }),
      workspaceList: async () => ({
        source: 'workspace-follow', state: 'read', reason: null,
        entries: [{
          workspaceId: 'workspace:active',
          path: '/trusted/workspace',
          title: 'Workspace', sessionCount: 0,
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-01T00:00:00.000Z',
        }],
        order: ['workspace:active'], archivedSessions: 0, frames: 1, unapplied: 0,
      }),
      sessionSend,
      authority: {
        policyPath: paths.organizationPolicyFile,
        readFileBytes: (path: string) => readFileSync(path),
        now: nextIso,
      },
      requirementBundle: loadSessionPromptRequirementBundle(),
      compatibilityPublication: testPublication(),
      runtimeInventoryObservation: () => observation,
      runtimeInventoryReadiness: { snapshot: () => ({ state: 'settled' as const, result: { kind: 'available' as const, descriptor: observation.descriptor, evidence: observation.evidence } }) },
      capabilityRegistry: createBundledCapabilityRegistryProvider(registryBody as never),
      runtimeEffective: () => OBSERVED,
      sessionPromptAttempts: attempts,
      readSendState: async () => ({ state: 'no-session', execution: 'idle', paused: false, pending: [] }),
      readObservedTurnEndEdge: async () => null,
      revisionDigest: (matterId: string, revisionId: string) => attempts.revisionDigest(matterId, revisionId),
    })

    const post = (text: string) => handleSageServiceRequest(new Request('dsh-app://app/.sage/session/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matterRef: MATTER_ID, workspaceRoot: '/renderer/path', text }),
    }), { callerBinding, providers })

    // 1. First send succeeds and opens an attempt on REVISION_ID.
    const first = await (await post('first turn without key')).json()
    expect(first.state).toBe('accepted')

    // 2. Turn ends with MISSING_CREDENTIAL -> attempt-failed recorded -> stage becomes failed-retry.
    const afterFirstSend = attempts.readMatter(MATTER_ID)
    if (afterFirstSend === undefined || 'denied' in afterFirstSend) throw new Error('matter must read')
    const activeAttemptId = projectBusinessMatter(afterFirstSend.matter).activeAttemptId!
    expect(activeAttemptId).toBeDefined()
    const failedMatter = failAttempt(afterFirstSend.matter, {
      eventId: `attempt-failed:${activeAttemptId}`,
      occurredAt: nextIso(),
      attemptId: activeAttemptId,
      source: 'runtime',
      reason: 'MISSING_CREDENTIAL',
      impact: 'no model call made',
    })
    const failEvents = encodeBusinessMatterEvents(failedMatter).slice(afterFirstSend.matter.events.length).map((event) => ({
      matterId: event.matterId,
      eventId: event.eventId,
      eventType: event.eventType,
      eventSchemaVersion: event.eventSchemaVersion,
      occurredAt: event.occurredAt,
      payloadBytes: event.payloadBytes.slice(),
    }))
    expect(attempts.appendRevision({
      matterId: MATTER_ID,
      expectedVersion: { kind: 'exact', value: afterFirstSend.version },
      appendId: 'close:failed-1',
      events: failEvents,
    }).kind).toBe('appended')
    expect(projectBusinessMatter((attempts.readMatter(MATTER_ID) as { matter: typeof failedMatter }).matter).stage).toBe('failed-retry')

    // 3. Second send after configuring credentials: prepare enters a new revision AND rebinds
    //    activeMatterContext so admission sees current === true instead of protected-effect-stale.
    const second = await (await post('second turn after saving key')).json()
    expect(second).toEqual({
      state: 'accepted',
      sessionId: 'session:sage.e2e',
      requestId: sessionSend.mock.calls[1]?.[0].requestId,
      mode: 'queue',
    })
    expect(sessionSend).toHaveBeenCalledTimes(2)
    const reboundSnapshot = activeMatterContext.snapshot()
    expect(reboundSnapshot).not.toBeNull()
    expect(reboundSnapshot!.revisionId).not.toBe(REVISION_ID)
    const afterSecondSend = attempts.readMatter(MATTER_ID)
    if (afterSecondSend === undefined || 'denied' in afterSecondSend) throw new Error('matter must read')
    expect(reboundSnapshot!.revisionId).toBe(projectBusinessMatter(afterSecondSend.matter).currentRevisionId)
    expect(reboundSnapshot!.contextGeneration).toBe(2)

    // 4. Subsequent GET /.sage/state succeeds through resolveFreshScope with the rebound revision
    //    (instead of failing with projection-read-stale at fresh-scope).
    const stateRes = await handleSageServiceRequest(new Request('dsh-app://app/.sage/state', { method: 'GET' }), {
      callerBinding,
      providers,
    })
    const stateBody = await stateRes.json() as {
      readonly state?: string
      readonly code?: string
      readonly activeContext?: { readonly state: string, readonly matterId: string, readonly revisionId: string, readonly contextGeneration: number }
    }
    expect(stateBody.code).toBeUndefined()
    expect(stateBody.activeContext).toMatchObject({
      state: 'active',
      matterId: MATTER_ID,
      revisionId: reboundSnapshot!.revisionId,
      contextGeneration: 2,
    })
  })
})
