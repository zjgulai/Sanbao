/** Session-core protected-effect ports and projection/authorization helpers extracted
 *  from `app-service.ts` (line-count contract). `SageAppServiceOptions` stays the single
 *  options type in `app-service.ts`; this module only consumes it. */
import { PRODUCTION_FAIL_CLOSED_PORTS } from '../appservice/composition.js'
import type { WorkspaceListStatus, PreparedEditDraftResponse } from '../appservice/contracts.js'
import type { ProjectionReadIdentityFailureCode, ProjectionReadScope } from '../appservice/projection-read-admission.js'
import { isMatterStoreFailureCode, CommandPipelinePorts } from '../appservice/command-contracts.js'
import { createSageAuthorityRuntime } from './authority/authority-runtime.js'
import { assembleAuthorizationRequest } from './authority/authorization-assembly.js'
import { createSessionCoreIdentityPort } from './session/session-core-identity.js'
import { isDeviceDraftId, DraftCustodyAdmissionPorts } from '../appservice/draft-custody-admission.js'
import type { MatterGovernanceAdmissionPorts } from '../appservice/matter-governance-admission.js'
import { createDraftCustodyDispatchPort } from './matter/draft-custody-dispatch.js'
import { createMatterAdminDispatchPort } from './matter/matter-admin-dispatch.js'
import { createSessionPromptDispatchPort } from './session/session-prompt-dispatch.js'
import { createSessionPromptPersistencePort } from './session/session-prompt-persistence.js'
import { createSessionDispatchUnknownRecorder } from './session/session-dispatch-unknown.js'
import { createSessionPromptPrepareRunner, SessionPrepareRunner } from './session/session-prompt-prepare.js'
import { createSessionPromptPreflightPort } from './session/session-prompt-preflight.js'
import { createSessionPromptRegistryPort } from './session/session-prompt-registry.js'
import { createSessionPromptTargetPort } from './session/session-prompt-target.js'
import { createSessionPromptCompatibilityPort } from './session/session-prompt-compatibility.js'
import { createGenerationMatrixOverlayLoader } from './runtime/generation-matrix-overlay.js'
import { loadOrganizationPolicy } from './authority/organization-policy.js'
import type { ProtectedEffectAdmissionPorts } from '../appservice/protected-effect-admission.js'
import type { SageAppServiceOptions } from './app-service.js'
import type { IdentityPolicyResolution } from '../security/identity-policy.js'


/** WT-02D.2A: the module's own stable denial for an action type that is not registered for
 * authorization (code from the kernel union, own reason text; surfaces as policy-denied). */
const INVALID_ACTION_DENIAL: IdentityPolicyResolution = Object.freeze({
  kind: 'denied' as const,
  code: 'invalid-request' as const,
  reason: 'The action type is not registered for authorization.',
})

export function createAuthorizationCommandPorts(options: SageAppServiceOptions & { readonly authority: NonNullable<SageAppServiceOptions['authority']> }): CommandPipelinePorts {
  const { vault, authority } = options
  const runtime = createSageAuthorityRuntime({
    vault,
    policyPath: authority.policyPath,
    readFileBytes: authority.readFileBytes,
    now: authority.now,
  })
  const policyInput = { policyPath: authority.policyPath, readFileBytes: authority.readFileBytes }
  return {
    ...PRODUCTION_FAIL_CLOSED_PORTS,
    ...(options.matterRehydrate === undefined ? {} : { strictRehydrate: options.matterRehydrate }),
    ...(options.createMatter === undefined ? {} : { createMatter: options.createMatter }),
    resolveIdentityPolicy: ({ intent }) => {
      if ('type' in intent) return undefined // defensive: retry rides the availability branch, never this port
      const session = vault.identitySession()
      const load = loadOrganizationPolicy(policyInput)
      const assembled = assembleAuthorizationRequest({
        intent,
        sessionRef: session?.sessionRef ?? null,
        organizationRef: load.kind === 'loaded' ? load.policy.organizationId : null,
      })
      if (assembled.kind === 'unavailable') return undefined
      if (assembled.kind === 'invalid') return INVALID_ACTION_DENIAL
      return runtime.resolve(assembled.request)
    },
    checkAuthorizationAvailability: () => runtime.checkAuthorizationAvailability().ok ? { ok: true } : undefined,
  }
}

export function fixtureProjectionReadScope(options: SageAppServiceOptions): ProjectionReadScope {
  const fixture = options.fixtureProjection?.()
  return {
    matterRef: fixture?.matter.matterId ?? 'fixture:matter',
    revisionRef: fixture?.matter.currentRevisionId ?? 'fixture:revision',
    workspaceRef: 'fixture:workspace',
    trustedWorkspaceRoot: 'fixture:workspace-root',
    sessionRef: 'fixture:session',
    actorScopeRef: 'fixture:actor',
    contextGeneration: 0,
    frameGeneration: 0,
  }
}

export function matchesProjectionReadScope(
  options: SageAppServiceOptions,
  scope: ProjectionReadScope,
): 'allowed' | 'unavailable' | 'stale' {
  const binding = options.callerBinding
  const snapshot = options.activeMatterContext?.snapshot()
  const frame = options.framePolicySnapshot?.()
  const identitySession = options.vault.identitySession()
  if (
    binding === undefined
    || binding === null
    || snapshot === undefined
    || snapshot === null
    || snapshot.sessionRef === null
    || frame === undefined
    || identitySession === null
  ) return 'unavailable'
  if (!frame.ready || frame.contaminated) return 'unavailable'
  if (
    identitySession.sessionRef !== scope.sessionRef
    || snapshot.sessionRef !== scope.sessionRef
    || snapshot.matterId !== scope.matterRef
    || snapshot.revisionId !== scope.revisionRef
    || snapshot.workspaceRef !== scope.workspaceRef
    || snapshot.trustedWorkspaceRoot !== scope.trustedWorkspaceRoot
    || snapshot.actorScopeRef !== scope.actorScopeRef
    || snapshot.contextGeneration !== scope.contextGeneration
    || snapshot.frameGeneration !== scope.frameGeneration
    || frame.generation !== scope.frameGeneration
  ) return 'stale'
  return options.activeMatterContext?.match({
    contextGeneration: scope.contextGeneration,
    actorScopeRef: scope.actorScopeRef,
    matterId: scope.matterRef,
    revisionId: scope.revisionRef,
    workspaceRef: scope.workspaceRef,
    sessionRef: scope.sessionRef,
    frameGeneration: scope.frameGeneration,
  }).ok === true ? 'allowed' : 'stale'
}

export function isPreparedEditDraftResponse(value: unknown): value is PreparedEditDraftResponse {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (value as PreparedEditDraftResponse).kind === 'edit-draft-create'
    && typeof (value as PreparedEditDraftResponse).commit === 'function'
}

export function normalizeIdentityFailureCode(code: unknown): ProjectionReadIdentityFailureCode {
  if (
    code === 'identity-refresh-unavailable'
    || code === 'identity-refresh-rejected'
    || code === 'identity-refresh-superseded'
  ) {
    return code
  }
  return 'identity-refresh-unavailable'
}
/** AUTH-02A/02B assemble caller/context/candidate checks for the admitted session family. Later
 * authority ports remain absent, and composition withholds dispatch, so production stays
 * unavailable-first. Every request rechecks the identity session, current revision, default link,
 * fresh workspace fold and renderer frame before the active snapshot can be reused. */
export function createSessionCoreProtectedEffectPorts(
  options: SageAppServiceOptions,
): {
  readonly ports: ProtectedEffectAdmissionPorts
  readonly prepareSessionPrompt?: SessionPrepareRunner
  /** L1-A (ADR-0320): the matter-governance family rides the same front closures. */
  readonly matterPorts: MatterGovernanceAdmissionPorts
  /** L1-C (ADR-0323): the draft-custody family rides the same front closures. */
  readonly draftPorts: DraftCustodyAdmissionPorts
} {
  const readContextClosure = () => {
    const snapshot = options.activeMatterContext?.snapshot()
    if (snapshot === undefined || snapshot === null || snapshot.sessionRef === null) return null
    return {
      sessionRef: snapshot.sessionRef,
      matterRef: snapshot.matterId,
      revisionRef: snapshot.revisionId,
      contextGeneration: snapshot.contextGeneration,
      frameGeneration: snapshot.frameGeneration,
    }
  }
  const readIdentitySessionClosure = () => options.vault.identitySession()
  const readFrameClosure = () => options.framePolicySnapshot?.()
  const reverifyReads = options.activeMatterContext === undefined
    || options.framePolicySnapshot === undefined
    || options.sessionPromptAttempts === undefined
    || options.runtimeEffective === undefined
    ? undefined
    : {
        readContext: readContextClosure,
        readIdentitySession: readIdentitySessionClosure,
        readFrame: readFrameClosure,
        runtimeEffective: options.runtimeEffective,
        attempts: options.sessionPromptAttempts,
      }
  const targetPort = options.authority === undefined || options.requirementBundle === undefined
    ? undefined
    : createSessionPromptTargetPort({
        bundle: options.requirementBundle,
        now: options.authority.now,
      })
  const registryPort = options.requirementBundle === undefined
    || options.capabilityRegistry === undefined
    || options.runtimeInventoryObservation === undefined
    ? undefined
    : createSessionPromptRegistryPort({
        requirementBundle: options.requirementBundle,
        registryProvider: options.capabilityRegistry,
        runtimeObservation: options.runtimeInventoryObservation,
      })
  const preflightPort = options.requirementBundle === undefined || options.runtimeEffective === undefined
    ? undefined
    : createSessionPromptPreflightPort({
        requirementBundle: options.requirementBundle,
        runtimeEffective: options.runtimeEffective,
      })
  const verifyCallerPort: NonNullable<ProtectedEffectAdmissionPorts['verifyCaller']> = async () => {
      const binding = options.callerBinding
      return binding === undefined || binding === null
        ? { state: 'unavailable' as const }
        : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
  }
  const activeContextPort: NonNullable<ProtectedEffectAdmissionPorts['resolveActiveContext']> = async ({ caller }) => {
      const binding = options.callerBinding
      if (binding === undefined || binding === null || caller.bindingRef !== binding.correlation) {
        return { state: 'denied' as const }
      }
      const snapshot = options.activeMatterContext?.snapshot()
      if (snapshot === undefined || snapshot === null || snapshot.sessionRef === null) {
        return { state: 'unavailable' as const }
      }
      const identitySession = options.vault.identitySession()
      if (identitySession === null) return { state: 'unavailable' as const }
      if (identitySession.sessionRef !== snapshot.sessionRef) return { state: 'stale' as const }

      const currentRevision = options.matterRehydrate?.({
        matterId: snapshot.matterId,
        revisionId: snapshot.revisionId,
      })
      if (currentRevision === undefined || ('denied' in currentRevision && isMatterStoreFailureCode(currentRevision.denied))) return { state: 'unavailable' as const }
      if ('denied' in currentRevision || !currentRevision.current) return { state: 'stale' as const }

      const links = options.matterLinks?.()
      if (links === undefined || links.state !== 'read') return { state: 'unavailable' as const }
      const defaults = links.links.filter((link) => link.matterRef === snapshot.matterId && link.isDefault)
      if (
        defaults.length !== 1
        || defaults[0]?.workspaceRef !== snapshot.workspaceRef
        || defaults[0]?.workspacePath !== snapshot.trustedWorkspaceRoot
      ) return { state: 'stale' as const }

      const readWorkspaceList = options.workspaceList
      if (readWorkspaceList === undefined) return { state: 'unavailable' as const }
      let workspaces: WorkspaceListStatus
      try {
        workspaces = await readWorkspaceList()
      } catch {
        return { state: 'unavailable' as const }
      }
      if (workspaces.state !== 'read') return { state: 'unavailable' as const }
      const matches = workspaces.entries.filter((entry) => entry.workspaceId === snapshot.workspaceRef)
      if (matches.length !== 1 || matches[0]?.path !== snapshot.trustedWorkspaceRoot) {
        return { state: 'stale' as const }
      }

      const frame = options.framePolicySnapshot?.()
      if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
      if (snapshot.frameGeneration !== frame.generation) return { state: 'stale' as const }
      return {
        state: 'allowed' as const,
        value: {
          scope: 'request' as const,
          callerBindingRef: binding.correlation,
          sessionRef: snapshot.sessionRef,
          matterRef: snapshot.matterId,
          revisionRef: snapshot.revisionId,
          generation: String(snapshot.contextGeneration),
        },
      }
  }
  const candidatePort: NonNullable<ProtectedEffectAdmissionPorts['matchCandidate']> = async ({ intent, context }) => {
      const active = options.activeMatterContext
      const frame = options.framePolicySnapshot?.()
      const snapshot = active?.snapshot()
      if (active === undefined || frame === undefined || !frame.ready || frame.contaminated || snapshot === undefined || snapshot === null || snapshot.sessionRef === null) {
        return { state: 'unavailable' as const }
      }
      if (
        snapshot.frameGeneration !== frame.generation
        || String(snapshot.contextGeneration) !== context.generation
        || snapshot.sessionRef !== context.sessionRef
        || snapshot.matterId !== context.matterRef
        || snapshot.revisionId !== context.revisionRef
      ) return { state: 'stale' as const }
      const matched = active.match({
        contextGeneration: snapshot.contextGeneration,
        actorScopeRef: snapshot.actorScopeRef,
        matterId: snapshot.matterId,
        revisionId: snapshot.revisionId,
        workspaceRef: snapshot.workspaceRef,
        sessionRef: snapshot.sessionRef,
        frameGeneration: snapshot.frameGeneration,
      })
      if (!matched.ok) return { state: 'stale' as const }
      const candidate = intent.candidate
      if (candidate.kind === 'side-chat') {
        const owned = options.sideChatScope?.(candidate.sideChatId)
        return owned !== undefined && owned.matterRef === context.matterRef
          ? { state: 'allowed' as const, value: { candidateRef: `side-chat:${candidate.sideChatId}` } }
          : { state: 'unavailable' as const }
      }
      return {
        state: 'allowed' as const,
        value: { candidateRef: `active:${context.matterRef}:${context.revisionRef}:${context.generation}` },
      }
  }
  const deviceDraftContextPort: NonNullable<DraftCustodyAdmissionPorts['resolveDeviceDraftContext']> = async ({ caller }) => {
    const binding = options.callerBinding
    if (binding === undefined || binding === null || caller.bindingRef !== binding.correlation) {
      return { state: 'denied' as const }
    }
    const identitySession = readIdentitySessionClosure()
    if (identitySession === null) return { state: 'unavailable' as const }
    const frame = options.framePolicySnapshot?.()
    if (frame === undefined) return { state: 'unavailable' as const }
    return {
      state: 'allowed' as const,
      value: {
        scope: 'device-draft' as const,
        callerBindingRef: binding.correlation,
        sessionRef: identitySession.sessionRef,
        frameGeneration: frame.generation,
      },
    }
  }
  const deviceDraftCandidatePort: NonNullable<DraftCustodyAdmissionPorts['matchDeviceDraftCandidate']> = async ({ intent, context }) => {
    if (context.scope !== 'device-draft') return { state: 'stale' as const }
    if (intent.candidate.kind !== 'device-draft') return { state: 'stale' as const }
    if (intent.operation === 'draft.create') {
      return { state: 'allowed' as const, value: { candidateRef: 'device-draft:create' } }
    }
    const draftId = intent.candidate.draftId
    if (!isDeviceDraftId(draftId)) return { state: 'stale' as const }
    const status = options.draftList?.()
    if (status === undefined || status.state !== 'unlocked') return { state: 'unavailable' as const }
    const draft = status.drafts.find((entry) => entry.draftId === draftId)
    return draft === undefined
      ? { state: 'unavailable' as const }
      : { state: 'allowed' as const, value: { candidateRef: `device-draft:${draftId}` } }
  }
  const deviceDraftFramePort: NonNullable<DraftCustodyAdmissionPorts['resolveFrame']> = async ({ context }) => {
    if (context.scope !== 'device-draft') return { state: 'stale' as const }
    const frame = options.framePolicySnapshot?.()
    if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
    return {
      state: 'allowed' as const,
      value: { generation: frame.generation, ready: true as const, contaminated: false as const },
    }
  }
  const identityPolicyPort = options.authority === undefined
    ? undefined
    : createSessionCoreIdentityPort({ vault: options.vault, authority: options.authority })
  const sessionCorePorts = {
    verifyCaller: verifyCallerPort,
    resolveActiveContext: activeContextPort,
    matchCandidate: candidatePort,
    ...(identityPolicyPort === undefined ? {} : { resolveIdentityPolicy: identityPolicyPort }),
  }
  const runPrepare = options.callerBinding === undefined || options.callerBinding === null
    || options.authority === undefined
    || options.sessionPromptAttempts === undefined
    || options.requirementBundle === undefined
    || identityPolicyPort === undefined
    ? undefined
    : createSessionPromptPrepareRunner({
        ports: sessionCorePorts,
        attempts: options.sessionPromptAttempts,
        requirementBundle: options.requirementBundle,
        callerCorrelation: options.callerBinding.correlation,
        now: options.authority.now,
      })
  /**
   * The written revision must become the BOUND revision before admission re-reads the context.
   *
   * A `failed-retry` matter (the previous turn ended in a determinate failure) makes the prepare
   * step enter a NEW current revision. Admission then revalidates `snapshot.revisionId` against
   * the store, and a snapshot still pointing at the previous revision refuses the send as
   * `protected-effect-stale` — the user sees "状态已变化：请刷新后重试" and every later projection
   * read answers `projection-read-stale` until they re-select the matter (measured 2026-11-06,
   * event stream: attempt-failed -> revision-entered -> all reads stale).
   *
   * `replace` is the transition that may change the revision while forbidding a matter/workspace/
   * actor-scope move, so it is exactly the right seam. It is CAS-guarded on all seven expected
   * fields; a lost race leaves the binding alone and the send fails closed as before.
   */
  const prepareSessionPrompt = runPrepare === undefined
    ? undefined
    : async (request: { readonly matterRef: string, readonly text: string }) => {
        const outcome = await runPrepare(request)
        if (outcome.state !== 'prepared') return outcome
        const context = options.activeMatterContext
        const snapshot = context?.snapshot()
        if (context === undefined || snapshot === undefined || snapshot === null) return outcome
        if (snapshot.revisionId === outcome.revisionId) return outcome
        const rebound = context.replace({
          expected: {
            contextGeneration: snapshot.contextGeneration,
            actorScopeRef: snapshot.actorScopeRef,
            matterId: snapshot.matterId,
            revisionId: snapshot.revisionId,
            workspaceRef: snapshot.workspaceRef,
            sessionRef: snapshot.sessionRef,
            frameGeneration: snapshot.frameGeneration,
          },
          next: {
            actorScopeRef: snapshot.actorScopeRef,
            matterId: snapshot.matterId,
            revisionId: outcome.revisionId,
            workspaceRef: snapshot.workspaceRef,
            trustedWorkspaceRoot: snapshot.trustedWorkspaceRoot,
            sessionRef: snapshot.sessionRef,
            frameGeneration: snapshot.frameGeneration,
          },
        })
        // A refused rebind is not this seam's verdict: the admission step immediately after will
        // read the same facts and name the real cause (`protected-effect-stale`), which is the
        // honest answer. Swallowing it here would hide why the send was refused.
        if (!rebound.ok) return outcome
        return outcome
      }
  const ports: ProtectedEffectAdmissionPorts = {
    ...sessionCorePorts,
    ...(targetPort === undefined ? {} : { resolveTarget: targetPort }),
    ...(options.authority === undefined
      || options.requirementBundle === undefined
      || options.compatibilityPublication === undefined
      || options.runtimeInventoryObservation === undefined
      || options.runtimeInventoryReadiness === undefined
      || options.revisionDigest === undefined
      ? {}
      : {
          resolveCompatibility: createSessionPromptCompatibilityPort({
            authority: options.authority,
            requirementBundle: options.requirementBundle,
            matrixPublication: options.compatibilityPublication,
            runtimeObservation: options.runtimeInventoryObservation,
            runtimeReadiness: options.runtimeInventoryReadiness,
            revisionDigest: options.revisionDigest,
            // T19: the overlay is derived, not passed — the same paths and revocation
            // source the publication and receipt seals already trust.
            ...((): Pick<Parameters<typeof createSessionPromptCompatibilityPort>[0], 'generationMatrixOverlay'> => {
              if (options.sagePaths === undefined) return {}
              const generationMatrixOverlay = createGenerationMatrixOverlayLoader({ paths: options.sagePaths, publication: options.compatibilityPublication })
              return generationMatrixOverlay === undefined ? {} : { generationMatrixOverlay }
            })(),
            now: options.authority.now,
          }),
        }),
    ...(registryPort === undefined ? {} : { resolveRegistry: registryPort }),
    ...(preflightPort === undefined ? {} : { preflight: preflightPort }),
    ...(options.authority === undefined
      || options.requirementBundle === undefined
      || options.compatibilityPublication === undefined
      || options.runtimeEffective === undefined
      || options.sessionPromptAttempts === undefined
      || options.readObservedTurnEndEdge === undefined
      || reverifyReads === undefined
      ? {}
      : {
          persist: createSessionPromptPersistencePort({
            requirementBundle: options.requirementBundle,
            publication: options.compatibilityPublication,
            ...reverifyReads,
            readObservedTurnEndEdge: options.readObservedTurnEndEdge,
            ...(options.readSendState === undefined ? {} : { readSendState: options.readSendState }),
            now: options.authority.now,
          }),
        }),
    ...(reverifyReads === undefined
      || options.sessionSend === undefined
      || options.matterLinks === undefined
      || options.sessionPromptAttempts === undefined
      || options.authority === undefined
      || targetPort === undefined
      || registryPort === undefined
      || preflightPort === undefined
      ? {}
      : {
          dispatch: createSessionPromptDispatchPort({
            ...reverifyReads,
            sessionSend: options.sessionSend,
            ...(options.readSendState === undefined ? {} : { readSendState: options.readSendState }),
            now: options.authority.now,
            recordDispatchUnknown: createSessionDispatchUnknownRecorder({
              attempts: options.sessionPromptAttempts,
              now: options.authority.now,
            }),
            resolveTarget: targetPort,
            resolveRegistry: registryPort,
            preflight: preflightPort,
            readWorkspaceRoot: (matterRef) => {
              const links = options.matterLinks?.()
              if (links === undefined || links.state !== 'read') return undefined
              const defaults = links.links.filter((link) => link.matterRef === matterRef && link.isDefault)
              return defaults.length === 1 ? defaults[0]?.workspacePath : undefined
            },
            ...(options.sessionApprovalAnswer === undefined ? {} : { approvalAnswer: options.sessionApprovalAnswer }),
            ...(options.sessionApprovalWithdraw === undefined ? {} : { approvalWithdraw: options.sessionApprovalWithdraw }),
            ...(options.pendingUpdate === undefined ? {} : { pendingUpdate: options.pendingUpdate }),
            ...(options.queueItemUpdate === undefined ? {} : { queueItemUpdate: options.queueItemUpdate }),
            ...(options.scheduleCreate === undefined ? {} : { scheduleCreate: options.scheduleCreate }),
            ...(options.scheduleDelete === undefined ? {} : { scheduleDelete: options.scheduleDelete }),
          }),
        }),
  }
  const matterPorts: MatterGovernanceAdmissionPorts = {
    verifyCaller: (request) => verifyCallerPort(request as never),
    resolveActiveContext: (request) => activeContextPort(request as never),
    matchCandidate: (request) => candidatePort(request as never),
    ...(identityPolicyPort === undefined ? {} : { resolveIdentityPolicy: (request) => identityPolicyPort(request as never) }),
    ...(() => {
      const admin = options.matterAdminArchive === undefined
        || options.matterAdminRestore === undefined
        || options.matterAdminBatch === undefined
        || options.matterAdminRename === undefined
        ? undefined
        : createMatterAdminDispatchPort({
            archive: options.matterAdminArchive,
            restore: options.matterAdminRestore,
            batch: options.matterAdminBatch,
            rename: options.matterAdminRename,
            readContext: readContextClosure,
            readIdentitySession: readIdentitySessionClosure,
            readFrame: readFrameClosure,
          })
      if (admin === undefined) return {}
      return {
        dispatch: (request: Parameters<NonNullable<MatterGovernanceAdmissionPorts['dispatch']>>[0]) =>
          admin(request),
      }
    })(),
  }
  const readAttemptCorrelation = (draftId: string): string | undefined => {
    const draft = options.draftList?.()?.drafts.find((entry) => entry.draftId === draftId)
    return draft?.attempt?.correlation
  }
  const draftPorts: DraftCustodyAdmissionPorts = {
    verifyCaller: (request) => verifyCallerPort(request as never),
    resolveActiveContext: (request) => activeContextPort(request as never),
    matchCandidate: (request) => candidatePort(request as never),
    resolveDeviceDraftContext: deviceDraftContextPort,
    matchDeviceDraftCandidate: deviceDraftCandidatePort,
    resolveFrame: deviceDraftFramePort,
    ...(identityPolicyPort === undefined ? {} : { resolveIdentityPolicy: (request) => identityPolicyPort(request as never) }),
    ...(options.draftCreate === undefined
      || options.draftUpdate === undefined
      || options.reconcileDraftCreation === undefined
      || options.draftSettleAttempt === undefined
      || options.draftNoteMatchingAttempt === undefined
      ? {}
      : {
          dispatch: createDraftCustodyDispatchPort({
            create: options.draftCreate,
            update: options.draftUpdate,
            reconcile: async ({ draftId, correlation }) => options.reconcileDraftCreation?.({ draftId, correlation }),
            readAttemptCorrelation,
            commitConversion: options.draftSettleAttempt,
            noteAttempt: options.draftNoteMatchingAttempt,
            readContext: readContextClosure,
            readIdentitySession: readIdentitySessionClosure,
            readFrame: readFrameClosure,
            ...(identityPolicyPort === undefined ? {} : { recheckIdentityPolicy: (request) => identityPolicyPort(request as never) }),
          }),
        }),
  }
  return {
    ports,
    matterPorts,
    draftPorts,
    ...(prepareSessionPrompt === undefined ? {} : { prepareSessionPrompt }),
  }
}