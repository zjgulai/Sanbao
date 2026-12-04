/** The single assembly point for main's /.sage/* providers (WT-02D.1): main wiring and the
 * real-window fixture probe both consume this module, so the injection logic under test is
 * the production logic. WT-02D.2A adds the authorization-path assembly: a real step-2 port
 * (intent assembly + Authority Runtime) and retry's availability probe merged over the
 * fail-closed defaults — steps 3-10 stay fail closed. */
import { randomUUID } from 'node:crypto'
import type { SageMatterViewState } from '../product/view-state.js'
import { createSageFixtureViewState, parseSageFixtureStage } from '../product/view-state.js'
import { createUnavailableFirstService } from '../appservice/composition.js'
import { serviceJson } from '../appservice/errors.js'
import type { ServiceProviders, WorkspaceListStatus, SettingsFamilies, ExtensionsEntries, ExtensionsRuntimeState, SettingsWriteRequest, ProjectionReadCandidate, ProjectionReadRouteRunner, LocalSystemBootstrapState } from '../appservice/contracts.js'

import type { DevicePreferencesState, ProjectionReadValue } from '../appservice/contracts.js'
import { admitDeviceAggregateRead, admitProjectionRead } from '../appservice/projection-read-admission.js'
import type { ProjectionReadScope } from '../appservice/projection-read-admission.js'
import { admitLocalSystemRead, admitLocalSystemWrite } from '../appservice/local-system-admission.js'
import { isMatterStoreFailureCode } from '../appservice/command-contracts.js'
import { createSageAuthorityRuntime } from './authority/authority-runtime.js'
import { createMatterLinkAdmission } from './matter/matter-link-admission.js'
import { sessionCoreIdentityFacts } from './session/session-core-identity.js'
import { assembleSessionCoreAuthorizationRequest } from './authority/authorization-assembly.js'
import { ACTION_AUTHORITY_TABLE } from './authority/action-authority-table.js'
import { loadOrganizationPolicy } from './authority/organization-policy.js'
import type { ActiveMatterContextStatus, CollaborationWriteRequest, ExpertDirectoryWriteRequest, KnowledgeBaseCreateRequest, MemoryWriteRequest, BillingWriteRequest, GraphWriteRequest, ReviewWriteRequest } from '../appservice/contracts.js'
import { projectionReadScope } from './authority/projection-read-scope.js'
import type { CustomExpertRecord, ExpertDirectoryWriteOutcome, ExpertTeamRecord } from './extensions/expert-directory-store.js'
import type { MemoryItemRecord, MemorySettingsRecord, MemoryWriteOutcome } from './memory/memory-store.js'
import type { ReviewFindingRecord, ReviewReportRecord, ReviewWriteOutcome } from './matter/review-store.js'
import type { GraphWriteOutcome, KnowledgeGraphProjection } from './knowledge/graph-store.js'
import type { BillingRead, BillingWriteOutcome } from './commerce/billing-store.js'
import { createAcceptanceDecideRunner, createApprovalGrantRevokeRunner, createArtifactDiffRunner, createArtifactVersionsRunner, createAttachmentThumbnailRunner, createAttentionReadRunner, createAutomationWriteRunner, createDiagnosticsExportRunner, createDiagnosticsOpenCrashDumpsRunner, createDomainWriteRunner, createKnowledgeReadRunner, createMcpReadRunner, createMcpWriteRunner, createNotificationWriteRunner, createPluginInstallReadRunner, createPluginInstallWriteRunner, createRepoWikiGenerateRunner, createWorkspacePickRunner, createWorkspaceRulesReadRunner, createWorkspaceRulesWriteRunner } from './local-system-runners.js'
import { createInboxChannelsReadRunner, createInboxChannelsWriteRunner, createInboxMessagesReadRunner, createInboxMessagesWriteRunner } from './app-service-inbox-runners.js'
import { hasExactKeys, isCanonicalIsoTimestamp } from './dto-validation.js'
import { collaborationRejectionBody, isBillingWriteOutcome, isCollaborationRejection, isCollaborationWriteOutcome, isExpertDirectorySliceRead, isExpertDirectoryWriteOutcome, isExtensionsStoredRead, isKnowledgeGraphReadValue, isGraphWriteOutcome, isKnowledgeWriteOutcome, isLocalSystemBootstrapState, isMemoryReadValue, isMemoryWriteOutcome, isPluginCatalogReadValue, isReviewReadValue, isReviewWriteOutcome, isSettingsSavedReceipt, skillInstallRejection } from './app-service-verdicts.js'
import type { PluginCatalogReadValue } from '../appservice/contracts.js'
import type { CollaborationWriteOutcome, KnowledgeWriteOutcome } from './app-service-verdicts.js'
export type { CollaborationWriteOutcome } from './app-service-verdicts.js'
export type { SageAppServiceOptions } from './app-service-options.js'
import type { SageAppServiceOptions } from './app-service-options.js'
import { createAuthorizationCommandPorts, createSessionCoreProtectedEffectPorts, fixtureProjectionReadScope, isPreparedEditDraftResponse, matchesProjectionReadScope, normalizeIdentityFailureCode } from './app-service-effects.js'

/** WT-02D.1 fixture switch: read once from env. The fixture projection only fills the read-only
 * matter slot for local verification and can never satisfy production authority. */
export function resolveFixtureProjection(env: NodeJS.ProcessEnv): (() => SageMatterViewState) | undefined {
  if (env.SAGE_FIXTURE_PROJECTION !== '1') return undefined
  const stage = env.SAGE_FIXTURE_STAGE === undefined
    ? 'clarification'
    : parseSageFixtureStage(env.SAGE_FIXTURE_STAGE)
  return stage === undefined ? undefined : () => createSageFixtureViewState(stage)
}


/** READ-01A: one production runner owns the entire projection-read admission sequence. The only
 * bypass is the explicit state fixture used by the local window probe; it is visibly fixture-only
 * and cannot authorize any other route. */
function createProjectionReadRunner(options: SageAppServiceOptions): ProjectionReadRouteRunner {
  return async (intent, read) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    if (options.fixtureProjection !== undefined && intent.operation === 'state.read') {
      const scope = fixtureProjectionReadScope(options)
      try {
        const value = await projectionReadScope.run(scope, () => read(scope))
        return value instanceof Response
          ? { state: 'read', correlation, value }
          : { state: 'unavailable', code: 'projection-read-unavailable', stage: 'read', retryable: true, correlation }
      } catch {
        return { state: 'unavailable', code: 'projection-read-unavailable', stage: 'read', retryable: true, correlation }
      }
    }

    if (options.identityFreshness !== undefined) {
      let fresh: { readonly state: 'fresh' } | { readonly state: 'signed-out', readonly code: string | null }
      try {
        fresh = await options.identityFreshness()
      } catch {
        fresh = { state: 'signed-out', code: 'identity-refresh-unavailable' }
      }
      if (fresh.state !== 'fresh') {
        return {
          state: 'unavailable' as const,
          code: normalizeIdentityFailureCode(fresh.code),
          stage: 'identity' as const,
          retryable: false as const,
          correlation,
        }
      }
    }

    // F-021 (2026-11-11 desktop audit, user decision A, ADR-0456): search.query joins state.read
    // on the session-scoped device read while no matter is active. The query spans every local
    // matter draft and the base session corpus — neither fact is matter-bound, so the matter
    // chain could only ever refuse it. With a matter active the full chain still applies.
    if ((intent.operation === 'state.read' || intent.operation === 'search.query')
      && options.activeMatterContext?.snapshot() === null) {
      const binding = options.callerBinding
      return admitDeviceAggregateRead<Response>({
        operation: intent.operation,
        correlation,
        ports: {
          verifyCaller: async () => binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } },
          verifyIdentitySession: async () => {
            const session = options.vault.identitySession()
            if (session === null) return { state: 'unavailable' as const }
            if (binding?.sessionRef !== undefined && (binding.sessionRef === null || session.sessionRef !== binding.sessionRef)) {
              return { state: 'unavailable' as const }
            }
            return { state: 'allowed' as const, value: { sessionRef: session.sessionRef } }
          },
          verifyFrame: async () => {
            const frame = options.framePolicySnapshot?.()
            if (frame === undefined || !frame.ready || frame.contaminated) {
              return { state: 'unavailable' as const }
            }
            if (binding?.frameGeneration !== undefined && frame.generation !== binding.frameGeneration) {
              return { state: 'unavailable' as const }
            }
            return { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
          },
          read: async () => {
            const value = await read(null)
            return value instanceof Response
              ? { state: 'allowed' as const, value }
              : { state: 'unavailable' as const }
          },
          validatesReadValue: (value: unknown): value is Response => value instanceof Response,
        },
      })
    }

    let readScope: ProjectionReadScope | undefined
    const result = await admitProjectionRead<ProjectionReadCandidate, ProjectionReadValue>({
      intent,
      correlation,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        resolveInitialContext: async ({ caller }) => {
          const binding = options.callerBinding
          if (binding === undefined || binding === null || caller.bindingRef !== binding.correlation) {
            return { state: 'denied' as const }
          }
          const snapshot = options.activeMatterContext?.snapshot()
          const identitySession = options.vault.identitySession()
          if (snapshot === undefined || snapshot === null || snapshot.sessionRef === null || identitySession === null) {
            return { state: 'unavailable' as const }
          }
          if (identitySession.sessionRef !== snapshot.sessionRef) return { state: 'stale' as const }
          if (binding.sessionRef !== undefined && (binding.sessionRef === null || identitySession.sessionRef !== binding.sessionRef)) {
            return { state: 'unavailable' as const }
          }
          return {
            state: 'allowed' as const,
            value: {
              scope: 'request' as const,
              callerBindingRef: binding.correlation,
              sessionRef: snapshot.sessionRef,
              matterRef: snapshot.matterId,
              contextGeneration: snapshot.contextGeneration,
              frameGeneration: snapshot.frameGeneration,
            },
          }
        },
        authorizeRead: async ({ operation, initialContext }) => {
          if (options.callerBinding?.readPolicyBound === false) return { state: 'unavailable' as const }
          const decision = await options.authorizeProjectionRead?.({
            sessionRef: initialContext.sessionRef,
            matterId: initialContext.matterRef,
            operation,
          })
          if (decision === undefined) return { state: 'unavailable' as const }
          if (decision.state === 'denied') return { state: 'denied' as const }
          return {
            state: 'allowed' as const,
            value: { decisionRef: decision.decisionRef, actorScopeRef: decision.actorScopeRef },
          }
        },
        resolveFreshScope: async ({ initialContext, readPolicy }) => {
          const snapshot = options.activeMatterContext?.snapshot()
          const frame = options.framePolicySnapshot?.()
          if (
            snapshot === undefined
            || snapshot === null
            || snapshot.sessionRef === null
            || frame === undefined
            || !frame.ready
            || frame.contaminated
          ) return { state: 'unavailable' as const }
          if (
            snapshot.sessionRef !== initialContext.sessionRef
            || snapshot.matterId !== initialContext.matterRef
            || snapshot.contextGeneration !== initialContext.contextGeneration
            || snapshot.frameGeneration !== initialContext.frameGeneration
            || snapshot.frameGeneration !== frame.generation
            || (options.callerBinding?.frameGeneration !== undefined && frame.generation !== options.callerBinding.frameGeneration)
            || snapshot.actorScopeRef !== readPolicy.actorScopeRef
          ) return { state: 'stale' as const }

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

          return {
            state: 'allowed' as const,
            value: {
              matterRef: snapshot.matterId,
              revisionRef: snapshot.revisionId,
              workspaceRef: snapshot.workspaceRef,
              trustedWorkspaceRoot: snapshot.trustedWorkspaceRoot,
              sessionRef: snapshot.sessionRef,
              actorScopeRef: readPolicy.actorScopeRef,
              contextGeneration: snapshot.contextGeneration,
              frameGeneration: snapshot.frameGeneration,
            },
          }
        },
        matchCandidate: async ({ candidate, scope }) => {
          if (candidate.kind === 'collection') {
            if (candidate.collection === 'search' && options.search !== undefined) {
              return { state: 'allowed' as const, value: { candidateRef: 'collection:search' } }
            }
            return candidate.collection === 'state'
              ? { state: 'allowed' as const, value: { candidateRef: 'collection:state' } }
              : { state: 'unavailable' as const }
          }
          if (candidate.kind === 'active-matter') {
            return { state: 'allowed' as const, value: { candidateRef: `matter:${scope.matterRef}` } }
          }
          if (candidate.kind === 'workspace') {
            return candidate.workspaceRoot === scope.trustedWorkspaceRoot
              ? { state: 'allowed' as const, value: { candidateRef: `workspace:${scope.workspaceRef}` } }
              : { state: 'denied' as const }
          }
          if (candidate.kind === 'matter-workspace') {
            return candidate.matterRef === scope.matterRef && candidate.workspaceRoot === scope.trustedWorkspaceRoot
              ? { state: 'allowed' as const, value: { candidateRef: `matter-workspace:${scope.matterRef}:${scope.workspaceRef}` } }
              : { state: 'denied' as const }
          }
          if (candidate.resource === 'file-reference' && candidate.id !== undefined) {
            const reference = options.fileReferences?.().find((entry) => entry.referenceId === candidate.id)
            return reference !== undefined
              && reference.matterRef === scope.matterRef
              && reference.workspaceRoot === scope.trustedWorkspaceRoot
              ? { state: 'allowed' as const, value: { candidateRef: `file-reference:${reference.referenceId}` } }
              : { state: 'unavailable' as const }
          }
          if (candidate.resource === 'edit-draft' && candidate.id !== undefined) {
            const owned = options.editDraftScope?.(candidate.id)
            return owned !== undefined
              && owned.matterRef === scope.matterRef
              && owned.workspaceRoot === scope.trustedWorkspaceRoot
              ? { state: 'allowed' as const, value: { candidateRef: `edit-draft:${candidate.id}` } }
              : { state: 'unavailable' as const }
          }
          if (candidate.resource === 'artifact' && candidate.id !== undefined) {
            const owned = options.artifactScope?.(candidate.id)
            return owned !== undefined
              && owned.matterRef === scope.matterRef
              && owned.workspaceRoot === scope.trustedWorkspaceRoot
              ? { state: 'allowed' as const, value: { candidateRef: `artifact:${candidate.id}` } }
              : { state: 'unavailable' as const }
          }
          if (candidate.resource === 'current-artifact') {
            const current = options.currentArtifactScope?.()
            return current !== undefined
              && current.matterRef === scope.matterRef
              && current.workspaceRoot === scope.trustedWorkspaceRoot
              ? { state: 'allowed' as const, value: { candidateRef: `current-artifact:${current.artifactId}` } }
              : { state: 'unavailable' as const }
          }
          return { state: 'unavailable' as const }
        },
        checkPreReadFreshness: async ({ scope }) => {
          const state = matchesProjectionReadScope(options, scope)
          return state === 'allowed'
            ? { state: 'allowed' as const, value: { freshnessRef: `${scope.contextGeneration}:${scope.frameGeneration}:${scope.revisionRef}` } }
            : { state }
        },
        read: async ({ scope }) => {
          readScope = scope
          return projectionReadScope.run(scope, async () => ({
            state: 'allowed' as const,
            value: await read(scope),
          }))
        },
        validatesReadValue: (value: unknown): value is ProjectionReadValue => value instanceof Response
          || (intent.operation === 'edit-drafts.create' && isPreparedEditDraftResponse(value)),
        checkPostReadFreshness: async ({ scope }) => {
          const state = matchesProjectionReadScope(options, scope)
          return state === 'allowed'
            ? { state: 'allowed' as const, value: { freshnessRef: `${scope.contextGeneration}:${scope.frameGeneration}:${scope.revisionRef}` } }
            : { state }
        },
      },
    })
    if (result.state !== 'read') return result
    if (result.value instanceof Response) return { ...result, value: result.value }
    const state = readScope === undefined ? 'unavailable' : matchesProjectionReadScope(options, readScope)
    if (state === 'unavailable') {
      return { state, code: 'projection-read-unavailable', stage: 'post-read-freshness', retryable: true, correlation }
    }
    if (state === 'stale') {
      return { state, code: 'projection-read-stale', stage: 'post-read-freshness', retryable: false, correlation }
    }
    return { ...result, value: result.value.commit() }
  }
}

/** T02: the device-local bootstrap read (runtime enum, auth status, requested theme/density).
 *  No matter or session authority exists here: the request-scoped caller plus a ready,
 *  uncontaminated frame with an unmoved generation are the whole admission, and a read that
 *  races an identity or frame change is discarded instead of presented. */
function createLocalSystemBootstrapRunner(options: SageAppServiceOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<LocalSystemBootstrapState>({
      correlation,
      validatesReadValue: isLocalSystemBootstrapState,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          const beforeStatus = options.vault.status()
          const preferences = options.preferences?.()
          if (preferences === undefined) return { state: 'unavailable' as const }
          if (options.vault.status() !== beforeStatus) return { state: 'unavailable' as const }
          return {
            state: 'allowed' as const,
            value: {
              runtime: { status: options.viewState?.status ?? 'unavailable' },
              auth: { status: beforeStatus },
              display: { theme: preferences.requested.theme, density: preferences.requested.density },
              identityFailure: options.identityFailure?.() ?? null,
            },
          }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

/** Device-local preference read. It deliberately shares no matter/session admission: a verified
 * caller plus one ready, uncontaminated, unmoved frame may read the sealed device record while
 * signed out. Identity-status or frame-generation movement during the read discards the value. */
function createDevicePreferencesRunner(options: SageAppServiceOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<DevicePreferencesState>({
      correlation,
      unavailableCode: 'device-preferences-unavailable',
      validatesReadValue: isDevicePreferencesState,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          const beforeStatus = options.vault.status()
          const preferences = options.preferences?.()
          if (preferences === undefined || options.vault.status() !== beforeStatus) {
            return { state: 'unavailable' as const }
          }
          return {
            state: 'allowed' as const,
            value: {
              requested: preferences.requested,
              savedAt: preferences.savedAt,
              effectiveTheme: preferences.effectiveTheme,
            },
          }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

/** The local settings read. Same admission family as the device preferences — a
 *  verified caller plus one ready, uncontaminated, unmoved frame — with its own exact DTO
 *  ({state:'read', savedAt, families}) and its own route-specific unavailable code. */
function createSettingsReadRunner(options: SageAppServiceOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<{ readonly state: 'read', readonly savedAt: string | null, readonly families: SettingsFamilies }>({
      correlation,
      unavailableCode: 'settings-unavailable',
      validatesReadValue: isSettingsStoredRead,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          const beforeStatus = options.vault.status()
          const settings = options.settings?.()
          if (settings === undefined || options.vault.status() !== beforeStatus) {
            return { state: 'unavailable' as const }
          }
          return { state: 'allowed' as const, value: { state: 'read' as const, savedAt: settings.savedAt, families: settings.families } }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

/** The write half of the same family: caller + frame admission, then the main-owned save port,
 *  with the post-write freshness re-check deciding whether the receipt may stand. */
function createSettingsWriteRunner(options: SageAppServiceOptions): (request: SettingsWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<{ readonly state: 'saved', readonly family: 'general' | 'shortcuts' | 'usage' | 'onboarding' | 'notifications' | 'tokenLimits', readonly savedAt: string | null }>({
      correlation,
      unavailableCode: 'settings-unavailable',
      validatesWriteValue: isSettingsSavedReceipt,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        write: async () => {
          const beforeStatus = options.vault.status()
          const saved = options.settingsSave?.(request)
          if (saved === undefined || options.vault.status() !== beforeStatus) {
            return { state: 'unavailable' as const }
          }
          return { state: 'allowed' as const, value: { state: 'saved' as const, family: request.family, savedAt: saved.savedAt } }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

/** QDR.P07: the collaboration write half — same local-system family as the knowledge write.
 *
 *  A project/issue is device-local data that binds no matter or session, so it enters the same
 *  kernel: caller, ready frame, the write itself, then post-write freshness. The receipt is the
 *  store's own read-back (entity id + resulting status + stamp), never a re-derived projection.
 *
 *  Every domain refusal arrives as `rejected` with its own code and a 200 body, mirroring the
 *  knowledge path: a 200 transport is not a success claim, the body carries the verdict. */
function createCollaborationWriteRunner(options: SageAppServiceOptions): (request: CollaborationWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<CollaborationWriteOutcome>({
      correlation,
      unavailableCode: 'collaboration-store-unavailable',
      validatesWriteValue: isCollaborationWriteOutcome,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        write: async () => {
          const written = options.collaborationWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(isCollaborationRejection(result.value) ? collaborationRejectionBody(result.value, correlation) : result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}


/** T12: the knowledge-base create half. Same local-system family as the settings write — a base is
 *  device-local data that binds no matter or session — so it enters the same kernel, which decides
 *  caller, ready frame, the write itself and the post-write freshness before any receipt stands. */
function createKnowledgeWriteRunner(options: SageAppServiceOptions): (request: KnowledgeBaseCreateRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<KnowledgeWriteOutcome>({
      correlation,
      unavailableCode: 'knowledge-store-unavailable',
      validatesWriteValue: isKnowledgeWriteOutcome,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        write: async () => {
          const saved = options.knowledgeCreate?.(request)
          const outcome = saved === undefined ? undefined : await saved
          if (outcome === undefined) return { state: 'unavailable' as const }
          if (outcome.state === 'saved') {
            return {
              state: 'allowed' as const,
              value: {
                state: 'saved' as const,
                baseId: outcome.baseId,
                savedAt: outcome.savedAt,
                ...(outcome.pairing === undefined ? {} : { pairing: outcome.pairing }),
              },
            }
          }
          // W9-B-2: deterministic skill-payload refusals are receipts, not outages —
          // they reach the caller under their own code instead of the generic store code.
          if (outcome.reason !== 'knowledge-store-unavailable') {
            return { state: 'allowed' as const, value: skillInstallRejection(outcome.reason) }
          }
          return { state: 'unavailable' as const }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}


/** BR-65: a source pick is a device-local read+token act — same local-system admission
 *  family as the extensions read (caller binding, ready uncontaminated frame, post-read
 *  freshness). The pick's own outcome — picked/cancelled/refused — is the read value;
 *  an absent provider or a thrown pick collapses to the admission's named denial. */
function isSourcePickOutcome(value: unknown): value is import('../appservice/contracts.js').ImportSourcePickOutcome | import('../appservice/contracts.js').SkillSourcePickOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.state === 'cancelled') return true
  if (record.state === 'refused') return typeof record.code === 'string' && record.code !== ''
  if (record.state !== 'picked') return false
  return typeof record.token === 'string' && record.token !== ''
}

function createSourcePickRunner(
  options: SageAppServiceOptions,
  pick: (() => Promise<import('../appservice/contracts.js').ImportSourcePickOutcome | import('../appservice/contracts.js').SkillSourcePickOutcome>) | undefined,
  unavailableCode: 'import-source-pick-unavailable' | 'skill-source-pick-unavailable',
): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<import('../appservice/contracts.js').ImportSourcePickOutcome | import('../appservice/contracts.js').SkillSourcePickOutcome>({
      correlation,
      unavailableCode,
      validatesReadValue: isSourcePickOutcome,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          if (pick === undefined) return { state: 'unavailable' as const }
          const outcome = await pick().catch(() => undefined)
          return outcome === undefined
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: outcome }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

function isDevicePreferencesState(value: unknown): value is DevicePreferencesState {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (!hasExactKeys(record, ['effectiveTheme', 'requested', 'savedAt'])) return false
  const requested = record.requested
  if (requested === null || typeof requested !== 'object' || Array.isArray(requested)) return false
  const fields = requested as Record<string, unknown>
  // ADR-0440: `style` is the ninth item. Omitting it here did not merely hide the new control —
  // the exact-key test rejected the whole record, so every preference read answered
  // `device-preferences-unavailable`. A closed key list has to grow with the contract on purpose.
  return hasExactKeys(fields, ['contentWidth', 'density', 'fileIcons', 'fontStyle', 'iconAppearance', 'language', 'style', 'terminalTheme', 'theme'])
    && (fields.theme === 'light' || fields.theme === 'dark' || fields.theme === 'system')
    && (fields.language === 'zh' || fields.language === 'en')
    && (fields.density === 'comfortable' || fields.density === 'compact')
    && (fields.fontStyle === 'sans' || fields.fontStyle === 'serif')
    && (fields.contentWidth === 'standard' || fields.contentWidth === 'wide')
    && (fields.terminalTheme === 'follow' || fields.terminalTheme === 'manual')
    && (fields.fileIcons === 'product' || fields.fileIcons === 'material')
    && (fields.iconAppearance === 'system' || fields.iconAppearance === 'light' || fields.iconAppearance === 'dark')
    && (fields.style === 'sage' || fields.style === 'sharp-electric' || fields.style === 'fashion-editorial'
      || fields.style === 'comfortable-legible' || fields.style === 'minimal-focus' || fields.style === 'dark')
    && (record.savedAt === null || isCanonicalIsoTimestamp(record.savedAt))
    && (record.effectiveTheme === null || record.effectiveTheme === 'light' || record.effectiveTheme === 'dark')
}

/** The closed settings read value — the families record, the confirmed savedAt and
 *  the wire's own read marker; nothing else may ride this DTO. */
function isSettingsStoredRead(value: unknown): value is { readonly state: 'read', readonly savedAt: string | null, readonly families: SettingsFamilies } {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (!hasExactKeys(record, ['families', 'savedAt', 'state'])) return false
  if (record.state !== 'read') return false
  if (record.savedAt !== null && !isCanonicalIsoTimestamp(record.savedAt)) return false
  const families = record.families
  return families !== null && typeof families === 'object' && !Array.isArray(families)
    && Object.hasOwn(families, 'general')
}


function createExtensionsReadRunner(options: SageAppServiceOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<{ readonly state: 'read', readonly capturedAt: string, readonly entries: ExtensionsEntries, readonly runtime: ExtensionsRuntimeState }>({
      correlation,
      unavailableCode: 'extensions-store-unavailable',
      validatesReadValue: isExtensionsStoredRead,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          const beforeStatus = options.vault.status()
          const extensions = options.extensions?.()
          // T16 (ADR-0477): the runtime fold is a best-effort enrichment — a bridge/refusal
          // degrades to its own named unavailable and never demotes the declaration-layer read.
          const runtime: ExtensionsRuntimeState = options.pluginInventory === undefined
            ? { state: 'unavailable', code: 'plugin-inventory-unavailable' }
            : await options.pluginInventory().catch((): ExtensionsRuntimeState => ({ state: 'unavailable', code: 'plugin-inventory-failed' }))
          if (extensions === undefined || options.vault.status() !== beforeStatus) {
            return { state: 'unavailable' as const }
          }
          return { state: 'allowed' as const, value: { state: 'read' as const, capturedAt: extensions.capturedAt, entries: extensions.entries, runtime } }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

/** T16 (ADR-0477): the community catalog read runner — same local-system family as the
 *  extensions read. The provider already answers a closed PluginCatalogRead union; only the
 *  'read' variant may reach the wire as a value, the unavailable variant degrades to the
 *  admission's own named code so a CDN outage never looks like an empty directory. */
function createExtensionsCatalogReadRunner(options: SageAppServiceOptions): (request: import('../appservice/contracts.js').PluginCatalogQuery) => Promise<Response> {
  const v2Runner = createExtensionsCatalogV2ReadRunner(options)
  return async (request) => {
    if (request.v === '2') return v2Runner(request)
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<PluginCatalogReadValue>({
      correlation,
      unavailableCode: 'plugin-catalog-unavailable',
      validatesReadValue: isPluginCatalogReadValue,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          const beforeStatus = options.vault.status()
          if (options.pluginCatalog === undefined) return { state: 'unavailable' as const }
          const catalog = await options.pluginCatalog({ query: request.query, limit: request.limit })
          if (catalog.state !== 'read' || options.vault.status() !== beforeStatus) {
            return { state: 'unavailable' as const }
          }
          return {
            state: 'allowed' as const,
            value: {
              state: 'read' as const,
              capturedAt: catalog.capturedAt,
              query: catalog.query,
              total: catalog.total,
              items: catalog.items,
            },
          }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

/** Wave M3 (ADR-0533): the v2 multi-source market read half of `/.sage/extensions/catalog`.
 *  Same admitted kernel, caller/frame/freshness discipline and two serviceJson exits; the DTO
 *  is the market page-or-sources union, so it validates as a plain record — the legacy runner
 *  above keeps its exact PluginCatalogReadValue pins untouched. */
function createExtensionsCatalogV2ReadRunner(options: SageAppServiceOptions): (request: import('../appservice/contracts.js').PluginCatalogQuery) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<Record<string, unknown>>({
      correlation,
      unavailableCode: 'plugin-catalog-unavailable',
      validatesReadValue: (v): v is Record<string, unknown> =>
        typeof v === 'object' && v !== null && !Array.isArray(v),
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          if (options.marketController === undefined) return { state: 'unavailable' as const }
          const value = request.mode === 'sources'
            ? options.marketController.readSources()
            : await options.marketController.readPage({
              kind: request.kind ?? 'plugin',
              ...(request.sourceId === undefined ? {} : { sourceId: request.sourceId }),
              ...(request.view === undefined ? {} : { view: request.view }),
              query: request.query,
              ...(request.category === undefined ? {} : { category: request.category }),
              limit: request.limit,
              ...(request.offset === undefined ? {} : { offset: request.offset }),
            })
          return { state: 'allowed' as const, value: value as unknown as Record<string, unknown> }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

/** Figma expert directory read half — the same local-system family as the extensions read:
 *  caller, ready frame, the store read, then post-read freshness. Each route slices its own
 *  collection out of the one directory snapshot. */
function createExpertDirectorySliceRunner(
  options: SageAppServiceOptions,
  slice: 'experts' | 'teams',
): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<
      | { readonly state: 'read', readonly capturedAt: string, readonly experts: readonly CustomExpertRecord[] }
      | { readonly state: 'read', readonly capturedAt: string, readonly teams: readonly ExpertTeamRecord[] }
    >({
      correlation,
      unavailableCode: 'expert-directory-store-unavailable',
      validatesReadValue: isExpertDirectorySliceRead,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          const beforeStatus = options.vault.status()
          const directory = options.expertDirectoryRead?.()
          if (directory === undefined || options.vault.status() !== beforeStatus) {
            return { state: 'unavailable' as const }
          }
          const value = slice === 'experts'
            ? { state: 'read' as const, capturedAt: directory.capturedAt, experts: directory.experts }
            : { state: 'read' as const, capturedAt: directory.capturedAt, teams: directory.teams }
          return { state: 'allowed' as const, value }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

/** Figma expert directory write half — same local-system kernel as the collaboration write.
 *  The store's own verdict (saved / rejected / unavailable) is the admitted value, so a domain
 *  refusal keeps its code and message instead of collapsing into store-unavailable. */
function createExpertDirectoryWriteRunner(options: SageAppServiceOptions): (request: ExpertDirectoryWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<ExpertDirectoryWriteOutcome>({
      correlation,
      unavailableCode: 'expert-directory-store-unavailable',
      validatesWriteValue: isExpertDirectoryWriteOutcome,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        write: async () => {
          const written = options.expertDirectoryWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}


/** Figma memory domain (S070): the read answers items + effective settings in one snapshot;
 *  the write keeps the store's own verdict so a domain refusal keeps its code. */
function createMemoryReadRunner(options: SageAppServiceOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<
      | {
        readonly state: 'read'
        readonly capturedAt: string
        readonly items: readonly MemoryItemRecord[]
        readonly settings: MemorySettingsRecord
        readonly proposals: readonly import('../appservice/contracts.js').MemoryProposalView[] | null
      }
    >({
      correlation,
      unavailableCode: 'memory-store-unavailable',
      validatesReadValue: isMemoryReadValue,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          const beforeStatus = options.vault.status()
          const store = options.memoryStoreRead?.()
          if (store === undefined || options.vault.status() !== beforeStatus) {
            return { state: 'unavailable' as const }
          }
          return {
            state: 'allowed' as const,
            value: {
              state: 'read' as const,
              capturedAt: store.capturedAt,
              items: store.items,
              settings: store.settings,
              proposals: store.proposals,
              ...(store.candidates === undefined ? {} : { candidates: store.candidates }),
            },
          }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

function createMemoryWriteRunner(options: SageAppServiceOptions): (request: MemoryWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<MemoryWriteOutcome>({
      correlation,
      unavailableCode: 'memory-store-unavailable',
      validatesWriteValue: isMemoryWriteOutcome,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        write: async () => {
          const written = options.memoryStoreWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}


/** Figma review domain (S023): the read answers reports + findings in one snapshot;
 *  the write keeps the store's own verdict so a domain refusal keeps its code. */
function createReviewReadRunner(options: SageAppServiceOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<
      | { readonly state: 'read', readonly capturedAt: string, readonly reports: readonly ReviewReportRecord[], readonly findings: readonly ReviewFindingRecord[] }
    >({
      correlation,
      unavailableCode: 'review-store-unavailable',
      validatesReadValue: isReviewReadValue,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          const beforeStatus = options.vault.status()
          const store = options.reviewStoreRead?.()
          if (store === undefined || options.vault.status() !== beforeStatus) {
            return { state: 'unavailable' as const }
          }
          return { state: 'allowed' as const, value: { state: 'read' as const, capturedAt: store.capturedAt, reports: store.reports, findings: store.findings } }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

function createReviewWriteRunner(options: SageAppServiceOptions): (request: ReviewWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<ReviewWriteOutcome>({
      correlation,
      unavailableCode: 'review-store-unavailable',
      validatesWriteValue: isReviewWriteOutcome,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        write: async () => {
          const written = options.reviewStoreWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

function createKnowledgeGraphReadRunner(options: SageAppServiceOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<KnowledgeGraphProjection | { readonly state: 'unavailable' }>({
      correlation,
      unavailableCode: 'knowledge-graph-unavailable',
      validatesReadValue: isKnowledgeGraphReadValue,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        read: async () => {
          const beforeStatus = options.vault.status()
          const graph = options.knowledgeGraphRead?.()
          if (graph === undefined || options.vault.status() !== beforeStatus) {
            return { state: 'unavailable' as const }
          }
          return { state: 'allowed' as const, value: graph }
        },
        checkPostReadFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

function createKnowledgeGraphWriteRunner(options: SageAppServiceOptions): (request: GraphWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<GraphWriteOutcome>({
      correlation,
      unavailableCode: 'knowledge-graph-unavailable',
      validatesWriteValue: isGraphWriteOutcome,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        write: async () => {
          const written = options.knowledgeGraphWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}


function createBillingReadRunner(options: SageAppServiceOptions): () => Promise<Response> {
  return async () => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemRead<BillingRead>(
      {
        correlation,
        unavailableCode: 'billing-unavailable',
        validatesReadValue: (value): value is BillingRead =>
          value !== null && typeof value === 'object' && !Array.isArray(value)
          && ((value as Record<string, unknown>).state === 'read'
            || (value as Record<string, unknown>).state === 'unavailable'),
        ports: {
          verifyCaller: async () => {
            const binding = options.callerBinding
            return binding === undefined || binding === null
              ? { state: 'unavailable' as const }
              : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
          },
          verifyFrame: async () => {
            const frame = options.framePolicySnapshot?.()
            return frame === undefined || !frame.ready || frame.contaminated
              ? { state: 'unavailable' as const }
              : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
          },
          read: async () => {
            const beforeStatus = options.vault.status()
            const store = options.billingStoreRead?.()
            if (store === undefined || store.state !== 'read' || options.vault.status() !== beforeStatus) {
              return { state: 'unavailable' as const }
            }
            return { state: 'allowed' as const, value: store }
          },
          checkPostReadFreshness: async (frameGeneration) => {
            const frame = options.framePolicySnapshot?.()
            if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
            return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
          },
        },
      },
    )
    return result.state === 'read'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}

function createBillingWriteRunner(options: SageAppServiceOptions): (request: BillingWriteRequest) => Promise<Response> {
  return async (request) => {
    const correlation = options.callerBinding?.correlation ?? randomUUID()
    const result = await admitLocalSystemWrite<BillingWriteOutcome>({
      correlation,
      unavailableCode: 'billing-unavailable',
      validatesWriteValue: isBillingWriteOutcome,
      ports: {
        verifyCaller: async () => {
          const binding = options.callerBinding
          return binding === undefined || binding === null
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { bindingRef: binding.correlation } }
        },
        verifyFrame: async () => {
          const frame = options.framePolicySnapshot?.()
          return frame === undefined || !frame.ready || frame.contaminated
            ? { state: 'unavailable' as const }
            : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
        },
        write: async () => {
          const written = options.billingStoreWrite?.(request)
          if (written === undefined) return { state: 'unavailable' as const }
          return { state: 'allowed' as const, value: written }
        },
        checkPostWriteFreshness: async (frameGeneration) => {
          const frame = options.framePolicySnapshot?.()
          if (frame === undefined || !frame.ready || frame.contaminated) return { state: 'unavailable' as const }
          return frame.generation === frameGeneration ? { state: 'allowed' as const } : { state: 'stale' as const }
        },
      },
    })
    return result.state === 'saved'
      ? serviceJson(result.value, 200)
      : serviceJson({ code: result.code, stage: result.stage, retryable: result.retryable, correlation: result.correlation }, 200)
  }
}



/** Assemble providers for one request; callers pass a fresh `viewState` per evaluation. */
export function createSageAppServiceProviders(options: SageAppServiceOptions): ServiceProviders {
  const { viewState, vault, adapter } = options
  const sessionCoreAssembly = createSessionCoreProtectedEffectPorts(options)
  return createUnavailableFirstService(viewState, {
    authSnapshot: () => vault.status() === 'pending'
      ? { status: 'pending' as const, displayName: null }
      : vault.snapshot(),
    activeMatterContext: (): ActiveMatterContextStatus => {
      const context = options.activeMatterContext
      if (context === undefined) return { state: 'unavailable', contextGeneration: null }
      const projection = context.projection()
      return projection === null
        ? { state: 'inactive', contextGeneration: context.contextGeneration() }
        : { state: 'active', ...projection }
    },
    ...(options.selectActiveMatter === undefined ? {} : { selectActiveMatter: options.selectActiveMatter }),
    runProjectionRead: createProjectionReadRunner(options),
    bootstrapRead: createLocalSystemBootstrapRunner(options),
    devicePreferencesRead: createDevicePreferencesRunner(options),
    settingsRead: createSettingsReadRunner(options),
    settingsWrite: createSettingsWriteRunner(options),
    knowledgeWrite: createKnowledgeWriteRunner(options),
    knowledgeRead: createKnowledgeReadRunner(options),
    repoWikiGenerate: createRepoWikiGenerateRunner(options),
    importSourcePick: createSourcePickRunner(options, options.importSourcePick, 'import-source-pick-unavailable'),
    skillSourcePick: createSourcePickRunner(options, options.skillSourcePick, 'skill-source-pick-unavailable'),
    acceptanceDecide: createAcceptanceDecideRunner(options),
    notificationWrite: createNotificationWriteRunner(options),
    approvalGrantRevoke: createApprovalGrantRevokeRunner(options),
    automationWrite: createAutomationWriteRunner(options),
    domainWrite: createDomainWriteRunner(options),
    diagnosticsExport: createDiagnosticsExportRunner(options),
    diagnosticsOpenCrashDumps: createDiagnosticsOpenCrashDumpsRunner(options),
    attentionRead: createAttentionReadRunner(options),
    pickWorkspace: createWorkspacePickRunner(options),
    artifactVersions: createArtifactVersionsRunner(options),
    artifactDiff: createArtifactDiffRunner(options),
    attachmentThumbnail: createAttachmentThumbnailRunner(options),
    collaborationWrite: createCollaborationWriteRunner(options),
    extensionsRead: createExtensionsReadRunner(options),
    extensionsCatalogRead: createExtensionsCatalogReadRunner(options),
    mcpRead: createMcpReadRunner(options),
    mcpWrite: createMcpWriteRunner(options),
    pluginInstallRead: createPluginInstallReadRunner(options),
    pluginInstallWrite: createPluginInstallWriteRunner(options),
    expertsRead: createExpertDirectorySliceRunner(options, 'experts'),
    expertsWrite: createExpertDirectoryWriteRunner(options),
    teamsRead: createExpertDirectorySliceRunner(options, 'teams'),
    teamsWrite: createExpertDirectoryWriteRunner(options),
    memoryRead: createMemoryReadRunner(options),
    memoryWrite: createMemoryWriteRunner(options),
    workspaceRulesRead: createWorkspaceRulesReadRunner(options),
    workspaceRulesWrite: createWorkspaceRulesWriteRunner(options),
    reviewRead: createReviewReadRunner(options),
    reviewWrite: createReviewWriteRunner(options),
    knowledgeGraphRead: createKnowledgeGraphReadRunner(options),
    knowledgeGraphWrite: createKnowledgeGraphWriteRunner(options),
    inboxChannelsRead: createInboxChannelsReadRunner(options),
    inboxChannelsWrite: createInboxChannelsWriteRunner(options),
    inboxMessagesRead: createInboxMessagesReadRunner(options),
    inboxMessagesWrite: createInboxMessagesWriteRunner(options),
    billingRead: createBillingReadRunner(options),
    billingWrite: createBillingWriteRunner(options),
    protectedEffectPorts: sessionCoreAssembly.ports,
    matterGovernancePorts: sessionCoreAssembly.matterPorts,
    draftCustodyPorts: sessionCoreAssembly.draftPorts,
    authLifecyclePorts: {
      verifyCaller: async () => options.callerBinding === undefined || options.callerBinding === null
        ? { state: 'unavailable' as const }
        : { state: 'allowed' as const, value: { bindingRef: options.callerBinding.correlation } },
      verifyFrame: async () => {
        const frame = options.framePolicySnapshot?.()
        return frame === undefined || !frame.ready || frame.contaminated
          ? { state: 'unavailable' as const }
          : { state: 'allowed' as const, value: { frameGeneration: frame.generation } }
      },
    },
    ...(sessionCoreAssembly.prepareSessionPrompt === undefined
      ? {}
      : { prepareSessionPrompt: sessionCoreAssembly.prepareSessionPrompt }),
    ...(options.sessionSendReconcile === undefined ? {} : { reconcileSessionAttempt: options.sessionSendReconcile }),
    ...(options.readSendState === undefined || options.sessionSend === undefined
      ? {}
      : {
          readMidTurnSendState: async (request: { readonly matterRef: string }) => {
            const status = await options.readSendState!(request.matterRef)
            if (status === undefined) return { state: 'unavailable' as const, code: 'session-read-unavailable' }
            if (status.state !== 'read' && status.state !== 'no-session') {
              return { state: 'unavailable' as const, code: status.code ?? 'session-read-unavailable' }
            }
            if (status.execution !== 'executing') return { state: 'not-executing' as const }
            return { state: 'executing' as const, queueAccepting: status.queue.state !== 'unavailable' }
          },
          midTurnFollowup: async (request: {
            readonly matterRef: string
            readonly text: string
            readonly mode: 'queue' | 'steer'
          }) => {
            const links = options.matterLinks?.()
            const defaults = links === undefined || links.state !== 'read'
              ? []
              : links.links.filter((link) => link.matterRef === request.matterRef && link.isDefault)
            const workspaceRoot = defaults.length === 1 ? defaults[0]?.workspacePath : undefined
            if (workspaceRoot === undefined) return { state: 'refused' as const, code: 'session-workspace-unavailable' }
            const outcome = await options.sessionSend!({
              matterRef: request.matterRef,
              workspaceRoot,
              text: request.text,
              mode: request.mode,
            })
            if (outcome.state === 'accepted') {
              return {
                state: 'accepted' as const,
                sessionId: outcome.sessionId,
                requestId: outcome.requestId,
                mode: outcome.mode,
                ...(outcome.agentPreset === undefined ? {} : { agentPreset: outcome.agentPreset }),
              }
            }
            if (outcome.state === 'refused') return { state: 'refused' as const, code: outcome.code }
            return { state: 'refused' as const, code: 'session-followup-outcome-unknown' }
          },
        }),
    ...(options.sessionAttemptStatus === undefined ? {} : { sessionAttemptStatus: options.sessionAttemptStatus }),
    ...(options.sessionStream === undefined ? {} : { sessionStream: options.sessionStream }),
    ...(options.sessionSuggestions === undefined ? {} : { sessionSuggestions: options.sessionSuggestions }),
    protectedEffectCorrelation: () => options.callerBinding?.correlation ?? randomUUID(),
    ...(options.fixtureProjection === undefined ? {} : { fixtureProjection: options.fixtureProjection }),
    ...(options.runtimeEffective === undefined ? {} : { runtimeEffective: options.runtimeEffective }),
    ...(options.modelConfig === undefined ? {} : { modelConfig: options.modelConfig }),
    ...(options.routeMetricsRead === undefined ? {} : { routeMetricsRead: options.routeMetricsRead }),
    ...(options.toolsCatalog === undefined ? {} : { toolsCatalog: options.toolsCatalog }),
    ...(options.routingRead === undefined ? {} : { routingRead: options.routingRead }),
    ...(options.adoptWorkspace === undefined ? {} : { adoptWorkspace: options.adoptWorkspace }),
    ...(options.workspaceList === undefined ? {} : { workspaceList: options.workspaceList }),
    ...(options.mutateWorkspace === undefined ? {} : { mutateWorkspace: options.mutateWorkspace }),
    ...(options.listFileCandidates === undefined ? {} : { listFileCandidates: options.listFileCandidates }),
    ...(options.createFileReference === undefined ? {} : { createFileReference: options.createFileReference }),
    ...(options.useFileReference === undefined ? {} : { useFileReference: options.useFileReference }),
    ...(options.fileReferences === undefined ? {} : { fileReferences: options.fileReferences }),
    ...(options.artifactScope === undefined ? {} : { artifactScope: options.artifactScope }),
    ...(options.readout === undefined ? {} : { readout: options.readout }),
    ...(options.draftCreate === undefined ? {} : { draftCreate: options.draftCreate }),
    ...(options.draftUpdate === undefined ? {} : { draftUpdate: options.draftUpdate }),
    ...(options.draftPrepareConversion === undefined ? {} : { draftPrepareConversion: options.draftPrepareConversion }),
    ...(options.draftKickoffGoal === undefined ? {} : { draftKickoffGoal: options.draftKickoffGoal }),
    ...(options.kickoffPlanner === undefined ? {} : { kickoffPlanner: options.kickoffPlanner }),
    ...(options.draftCommitConversion === undefined ? {} : { draftCommitConversion: options.draftCommitConversion }),
    ...(options.draftSettleAttempt === undefined ? {} : { draftSettleAttempt: options.draftSettleAttempt }),
    ...(options.sessionChannel === undefined ? {} : { sessionChannel: options.sessionChannel }),
    ...(options.sessionSend === undefined ? {} : { sessionSend: options.sessionSend }),
    ...(options.settingsLeaves === undefined ? {} : { settingsLeaves: options.settingsLeaves }),
    ...(options.runtimeCapabilities === undefined ? {} : { runtimeCapabilities: options.runtimeCapabilities }),
    ...(options.preferences === undefined ? {} : { preferences: options.preferences }),
    ...(options.preferencesSave === undefined ? {} : { preferencesSave: options.preferencesSave }),
    ...(options.playbooks === undefined ? {} : { playbooks: options.playbooks }),
    ...(options.playbookRuns === undefined ? {} : { playbookRuns: options.playbookRuns }),
    ...(options.playbookSave === undefined ? {} : { playbookSave: options.playbookSave }),
    ...(options.playbookUpdate === undefined ? {} : { playbookUpdate: options.playbookUpdate }),
    ...(options.playbookDelete === undefined ? {} : { playbookDelete: options.playbookDelete }),
    ...(options.playbookRun === undefined ? {} : { playbookRun: options.playbookRun }),
    ...(options.credentials === undefined ? {} : { credentials: options.credentials }),
    ...(options.modelRoutes === undefined ? {} : { modelRoutes: options.modelRoutes }),
    ...(options.sessionStop === undefined ? {} : { sessionStop: options.sessionStop }),
    ...(options.sessionResume === undefined ? {} : { sessionResume: options.sessionResume }),
    ...(options.pendingUpdate === undefined ? {} : { pendingUpdate: options.pendingUpdate }),
    ...(options.queueItemUpdate === undefined ? {} : { queueItemUpdate: options.queueItemUpdate }),
    ...(options.sessionHistory === undefined ? {} : { sessionHistory: options.sessionHistory }),
    ...(options.sessionHistoryList === undefined ? {} : { sessionHistoryList: options.sessionHistoryList }),
    ...(options.sessionHistoryDetail === undefined ? {} : { sessionHistoryDetail: options.sessionHistoryDetail }),
    ...(options.sessionSubRuns === undefined ? {} : { sessionSubRuns: options.sessionSubRuns }),
    ...(options.sessionClarifications === undefined ? {} : { sessionClarifications: options.sessionClarifications }),
    ...(options.sessionClarificationAnswer === undefined ? {} : { sessionClarificationAnswer: options.sessionClarificationAnswer }),
    ...(options.sessionAnchors === undefined ? {} : { sessionAnchors: options.sessionAnchors }),
    ...(options.sessionAnchorsRead === undefined ? {} : { sessionAnchorsRead: options.sessionAnchorsRead }),
    ...(options.sessionAnchorLocate === undefined ? {} : { sessionAnchorLocate: options.sessionAnchorLocate }),
    ...(options.sessionEdits === undefined ? {} : { sessionEdits: options.sessionEdits }),
    ...(options.sessionEditsSave === undefined ? {} : { sessionEditsSave: options.sessionEditsSave }),
    ...(options.sessionEditsResend === undefined ? {} : { sessionEditsResend: options.sessionEditsResend }),
    ...(options.sessionEditsVerify === undefined ? {} : { sessionEditsVerify: options.sessionEditsVerify }),
    ...(options.sessionMessageFlags === undefined ? {} : { sessionMessageFlags: options.sessionMessageFlags }),
    ...(options.sessionMessageFlagSet === undefined ? {} : { sessionMessageFlagSet: options.sessionMessageFlagSet }),
    ...(options.inputSelections === undefined ? {} : { inputSelections: options.inputSelections }),
    ...(options.inputSelectionsSelect === undefined ? {} : { inputSelectionsSelect: options.inputSelectionsSelect }),
    ...(options.inputSelectionsClear === undefined ? {} : { inputSelectionsClear: options.inputSelectionsClear }),
    ...(options.sessionPlanMode === undefined ? {} : { sessionPlanMode: options.sessionPlanMode }),
    ...(options.sessionPlanModeSwitch === undefined ? {} : { sessionPlanModeSwitch: options.sessionPlanModeSwitch }),
    ...(options.sessionApprovals === undefined ? {} : { sessionApprovals: options.sessionApprovals }),
    ...(options.modelQueue === undefined ? {} : { modelQueue: options.modelQueue }),
    ...(options.terminal === undefined ? {} : { terminal: options.terminal }),
    ...(options.terminalRead === undefined ? {} : { terminalRead: options.terminalRead }),
    ...(options.jobs === undefined ? {} : { jobs: options.jobs }),
    ...(options.jobRead === undefined ? {} : { jobRead: options.jobRead }),
    ...(options.scheduleCatalog === undefined ? {} : { scheduleCatalog: options.scheduleCatalog }),
    ...(options.feedback === undefined ? {} : { feedback: options.feedback }),
    ...(options.feedbackSubmit === undefined ? {} : { feedbackSubmit: options.feedbackSubmit }),
    ...(options.feedbackVerify === undefined ? {} : { feedbackVerify: options.feedbackVerify }),
    ...(options.sessionApprovalAnswer === undefined ? {} : { sessionApprovalAnswer: options.sessionApprovalAnswer }),
    ...(options.sessionApprovalWithdraw === undefined ? {} : { sessionApprovalWithdraw: options.sessionApprovalWithdraw }),
    ...(options.draftBeginAttempt === undefined ? {} : { draftBeginAttempt: options.draftBeginAttempt }),
    ...(options.draftMarkDispatched === undefined ? {} : { draftMarkDispatched: options.draftMarkDispatched }),
    ...(options.draftNoteAttempt === undefined ? {} : { draftNoteAttempt: options.draftNoteAttempt }),
    ...(options.draftNoteMatchingAttempt === undefined ? {} : { draftNoteMatchingAttempt: options.draftNoteMatchingAttempt }),
    ...(options.reconcileDraftCreation === undefined ? {} : { reconcileDraftCreation: options.reconcileDraftCreation }),
    ...(options.matterLinks === undefined ? {} : { matterLinks: options.matterLinks }),
    ...(options.matterLinkAdmission === undefined || options.authority === undefined
      || options.callerBinding === undefined || options.callerBinding === null || options.framePolicySnapshot === undefined
      ? {}
      : {
          admitMatterLink: createMatterLinkAdmission({
            ...options.matterLinkAdmission,
            readCaller: () => options.callerBinding?.correlation,
            readIdentitySession: () => options.vault.identitySession(),
            readFrame: options.framePolicySnapshot,
            authorizeAction: (operation) => {
              if (ACTION_AUTHORITY_TABLE[operation] === undefined) return undefined
              const session = options.vault.identitySession()
              const load = loadOrganizationPolicy({
                policyPath: options.authority!.policyPath,
                readFileBytes: options.authority!.readFileBytes,
              })
              const assembled = assembleSessionCoreAuthorizationRequest({
                operation,
                sessionRef: session?.sessionRef ?? null,
                organizationRef: load.kind === 'loaded' ? load.policy.organizationId : null,
              })
              if (assembled.kind !== 'request') return undefined
              const resolution = createSageAuthorityRuntime({ vault: options.vault, ...options.authority! }).resolve(assembled.request)
              return resolution.kind === 'authorized'
                ? { state: 'allowed' as const, actorRef: sessionCoreIdentityFacts(resolution).actorScopeRef }
                : { state: 'denied' as const }
            },
          }),
        }),
    ...(options.verifyEnvironment === undefined ? {} : { verifyEnvironment: options.verifyEnvironment }),
    ...(options.actionConfirmations === undefined ? {} : { actionConfirmations: options.actionConfirmations }),
    ...(options.editDrafts === undefined ? {} : { editDrafts: options.editDrafts }),
    ...(options.editDraftPrepareCreate === undefined ? {} : { editDraftPrepareCreate: options.editDraftPrepareCreate }),
    ...(options.editDraftUpdate === undefined ? {} : { editDraftUpdate: options.editDraftUpdate }),
    ...(options.editDraftDiff === undefined ? {} : { editDraftDiff: options.editDraftDiff }),
    ...(options.editDraftPrepareWriteback === undefined ? {} : { editDraftPrepareWriteback: options.editDraftPrepareWriteback }),
    ...(options.editDraftWriteback === undefined ? {} : { editDraftWriteback: options.editDraftWriteback }),
    ...(options.editDraftScope === undefined ? {} : { editDraftScope: options.editDraftScope }),
    ...(options.matterAdmin === undefined ? {} : { matterAdmin: options.matterAdmin }),
    ...(options.matterAdminArchive === undefined ? {} : { matterAdminArchive: options.matterAdminArchive }),
    ...(options.matterAdminRestore === undefined ? {} : { matterAdminRestore: options.matterAdminRestore }),
    ...(options.matterAdminBatch === undefined ? {} : { matterAdminBatch: options.matterAdminBatch }),
    ...(options.matterAdminRename === undefined ? {} : { matterAdminRename: options.matterAdminRename }),
    ...(options.runMonitor === undefined ? {} : { runMonitor: options.runMonitor }),
    ...(options.runLogRead === undefined ? {} : { runLogRead: options.runLogRead }),
    ...(options.plans === undefined ? {} : { plans: options.plans }),
    ...(options.planCreate === undefined ? {} : { planCreate: options.planCreate }),
    ...(options.planAccept === undefined ? {} : { planAccept: options.planAccept }),
    ...(options.planPrepareStep === undefined ? {} : { planPrepareStep: options.planPrepareStep }),
    ...(options.planExecuteStep === undefined ? {} : { planExecuteStep: options.planExecuteStep }),
    ...(options.attachments === undefined ? {} : { attachments: options.attachments }),
    ...(options.attachmentsPick === undefined ? {} : { attachmentsPick: options.attachmentsPick }),
    ...(options.attachmentsUpload === undefined ? {} : { attachmentsUpload: options.attachmentsUpload }),
    ...(options.attachmentsCancel === undefined ? {} : { attachmentsCancel: options.attachmentsCancel }),
    ...(options.attachmentsAdopt === undefined ? {} : { attachmentsAdopt: options.attachmentsAdopt }),
    ...(options.attachmentsThumbnail === undefined ? {} : { attachmentsThumbnail: options.attachmentsThumbnail }),
    ...(options.artifacts === undefined ? {} : { artifacts: options.artifacts }),
    ...(options.artifactsObserve === undefined ? {} : { artifactsObserve: options.artifactsObserve }),
    ...(options.artifactOpen === undefined ? {} : { artifactOpen: options.artifactOpen }),
    ...(options.artifactClose === undefined ? {} : { artifactClose: options.artifactClose }),
    ...(options.artifactRetry === undefined ? {} : { artifactRetry: options.artifactRetry }),
    ...(options.artifactFullscreen === undefined ? {} : { artifactFullscreen: options.artifactFullscreen }),
    ...(options.artifactWindowOpen === undefined ? {} : { artifactWindowOpen: options.artifactWindowOpen }),
    ...(options.artifactWindowClose === undefined ? {} : { artifactWindowClose: options.artifactWindowClose }),
    ...(options.externalLinkOpen === undefined ? {} : { externalLinkOpen: options.externalLinkOpen }),
    ...(options.search === undefined ? {} : { search: options.search }),
    ...(options.matterList === undefined ? {} : { matterList: options.matterList }),
    // R5/R10/R11/T9: the state-slot read halves. Their write ports ride the local-system
    // runners above; without these forwards every slot answers the named store denial even
    // though main wired a live provider — observed live 2026-11-15 as all four unavailable.
    ...(options.acceptance === undefined ? {} : { acceptance: options.acceptance }),
    ...(options.notifications === undefined ? {} : { notifications: options.notifications }),
    ...(options.automation === undefined ? {} : { automation: options.automation }),
    ...(options.domain === undefined ? {} : { domain: options.domain }),
    ...(options.sideChats === undefined ? {} : { sideChats: options.sideChats }),
    ...(options.sideChatCreate === undefined ? {} : { sideChatCreate: options.sideChatCreate }),
    ...(options.sideChatSend === undefined ? {} : { sideChatSend: options.sideChatSend }),
    ...(options.sideChatRead === undefined ? {} : { sideChatRead: options.sideChatRead }),
    ...(options.sideChatReturn === undefined ? {} : { sideChatReturn: options.sideChatReturn }),
    ...(options.toolResults === undefined ? {} : { toolResults: options.toolResults }),
    ...(options.reviews === undefined ? {} : { reviews: options.reviews }),
    ...(options.onboarding === undefined ? {} : { onboarding: options.onboarding }),
    ...(options.localTokenLimits === undefined ? {} : { localTokenLimits: options.localTokenLimits }),
    ...(options.authority === undefined
      ? {}
      : { commandPorts: createAuthorizationCommandPorts({ ...options, authority: options.authority }) }),
    login: async () => {
      const outcome = await adapter.startLogin(vault)
      if (outcome.ok) options.onSessionStarted?.()
      return serviceJson(
        outcome.ok
          ? { auth: 'signed-in', displayName: outcome.displayName }
          : {
              code: outcome.code,
              stage: 'login',
              retryable: outcome.code !== 'login-in-progress' && outcome.code !== 'login-unconfigured',
              correlation: randomUUID(),
            },
        outcome.ok ? 202 : 200,
      )
    },
    logout: async () => {
      const material = vault.refreshMaterial()
      if (material !== null && material.refreshToken !== null) {
        await adapter.revokeRefreshToken(material.refreshToken)
      }
      const active = options.activeMatterContext
      const snapshot = active?.snapshot()
      if (active !== undefined && snapshot !== undefined && snapshot !== null) {
        active.invalidate({
          expected: {
            contextGeneration: snapshot.contextGeneration,
            actorScopeRef: snapshot.actorScopeRef,
            matterId: snapshot.matterId,
            revisionId: snapshot.revisionId,
            workspaceRef: snapshot.workspaceRef,
            sessionRef: snapshot.sessionRef,
            frameGeneration: snapshot.frameGeneration,
          },
        })
      }
      vault.signOut()
      options.onSessionEnded?.('sign-out')
      return serviceJson({ auth: 'signed-out' }, 200)
    },
  })
}
