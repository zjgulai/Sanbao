/** T05-mid step 6 (ADR-0284): the real compatibility step over the shipped matrix publication.
 *
 *  The port composes the exact V2 resolve input from main-owned facts only:
 *  the published requirement (semantic rebuild), the startup-loaded matrix/revocation publication,
 *  the last trusted runtime observation and the store-validated revision digest. It then asks the
 *  C2 kernel — the kernel's own digest recomputation and binding checks are the sole validation
 *  gate; this module adds nothing and hides nothing.
 *
 *  Evaluation instant: the kernel requires `evaluatedAt` inside the inventory evidence window
 *  `[observedAt, expiresAt)` (30 seconds). Re-observing per request is 50-200s of work and cannot
 *  sit on the request path, so this port evaluates AT the evidence's own observedAt — the last
 *  trusted observation. Wall-clock freshness of runtime observations is a separate mechanism
 *  (host-lifecycle invalidation) registered as the follow-up in ADR-0284; until it lands,
 *  compatibility asserts against the boot-time observation.
 *
 *  Outcome mapping: `equivalent` -> allowed (an opaque evaluation ref); `requires-new-revision`
 *  -> denied (the published rule itself refuses this pairing); everything else -> unavailable.
 *  Every derived digest is domain-separated and deterministic; none of them mints authority.
 */
import { createHash } from 'node:crypto'

import { isProbeEnabled, writeProbeStderr } from '../../base/probe-log.js'

import type { ProtectedEffectAdmissionPorts } from '../../appservice/protected-effect-admission.js'
import {
  computeTargetEvidenceDigestV2,
  resolveCompatibilityV2,
  type CompatibilityTargetEvidenceBodyV2,
  type RuntimeDescriptorV2,
  type RuntimeInventoryEvidenceV2,
} from '../../security/compatibility.js'
import { toCompatibilityMatrixV2ProviderResult } from '../../security/compatibility-matrix-provider.js'
import { ACTION_AUTHORITY_TABLE } from '../authority/action-authority-table.js'
import type { GenerationMatrixOverlayLoad } from '../runtime/generation-matrix-overlay.js'
import { loadOrganizationPolicy } from '../authority/organization-policy.js'
import type { CompatibilityMatrixPublicationLoad, RequirementBundleLoad } from '../runtime/publication-bundle.js'
import type { RuntimeInventoryReadinessPort } from '../runtime/runtime-inventory-readiness.js'
import { matterStoreFailureOf } from './session-prompt-attempt-store.js'
import { buildSessionPromptEvaluationEvidence } from './session-prompt-evaluation-evidence.js'
import { computeTargetSemanticFromRequirement } from '../runtime/target-requirement-candidate.js'

export interface RuntimeInventoryObservation {
  readonly descriptor: RuntimeDescriptorV2
  readonly evidence: RuntimeInventoryEvidenceV2
}

export interface SessionPromptCompatibilityOptions {
  readonly authority: {
    readonly policyPath: string
    readonly readFileBytes: (absolutePath: string) => Buffer
  }
  readonly requirementBundle: RequirementBundleLoad
  readonly matrixPublication: CompatibilityMatrixPublicationLoad
  /** The last trusted runtime observation (startup composition result), or undefined while absent. */
  readonly runtimeObservation: () => RuntimeInventoryObservation | undefined
  /** WT-02D: synchronous readiness of the single inventory read. A scan still running is its own
   *  answer (`runtime-inventory-pending`), never folded into "no observation". */
  readonly runtimeReadiness: RuntimeInventoryReadinessPort
  /** The store-validated committed digest of one revision, or undefined when unknown. */
  readonly revisionDigest: (matterId: string, revisionId: string) => string | undefined
  /** T19 (ADR-0490): the generation-local overlay read, consulted ONLY after the shipped
   *  matrix answered `matrix-pair-not-found`. Called with the trusted observation so the
   *  loader can re-verify the overlay file against the evidence's `receiptDigest`; absent
   *  keeps shipped-only behavior. */
  readonly generationMatrixOverlay?: (observation: RuntimeInventoryObservation) => GenerationMatrixOverlayLoad
  readonly now: () => string
}

/** The evidence fields demand `sha256:<hex>`; the domain only enters the hash preimage. */
function evidenceDigest(domain: string, parts: readonly string[]): string {
  return `sha256:${createHash('sha256').update([domain, ...parts].join('\0'), 'utf8').digest('hex')}`
}

/** Opaque refs keep their urn shape with the domain-separated hash appended. */
function urnDigest(domain: string, parts: readonly string[]): string {
  return domain + createHash('sha256').update([domain, ...parts].join('\0'), 'utf8').digest('hex')
}

export function createSessionPromptCompatibilityPort(
  options: SessionPromptCompatibilityOptions,
): NonNullable<ProtectedEffectAdmissionPorts['resolveCompatibility']> {
  // Bound at construction so an unwired or failed publication is visible at assembly time (and
  // the wiring probe in tests can observe it) instead of only per request.
  const bundleOk = options.requirementBundle.ok
  const publicationOk = options.matrixPublication.ok
  // P1-T25: branch-level diagnosis behind the existing SAGE_DISPATCH_PROBE switch. It prints one
  // line per unavailable branch and never changes the returned admission result.
  const probe = isProbeEnabled('SAGE_DISPATCH_PROBE')
  const probeBranch = (branch: string, detail: Readonly<Record<string, unknown>> = {}): void => {
    if (probe) writeProbeStderr('COMPATIBILITY-PROBE', JSON.stringify({ branch, ...detail }))
  }
  return async ({ intent, context, identityPolicy }) => {
    const bundle = options.requirementBundle
    const publication = options.matrixPublication
    probeBranch('enter', { operation: intent.operation, matterRef: context.matterRef, revisionRef: context.revisionRef })
    // WT-02D: a publication that is missing or failed is a static fact — it can never be fixed by
    // waiting on the scan, so it refuses before readiness is consulted at all.
    if (!bundleOk || !publicationOk || !bundle.ok || !publication.ok) {
      probeBranch('inputs', {
        bundleOk, publicationOk,
        bundleNow: bundle.ok, publicationNow: publication.ok,
      })
      return { state: 'unavailable' }
    }
    // The scan takes 8.8 s warm and had not settled after 24 s on a cold root, while the renderer
    // budgets 5 s per request. Waiting here cannot work, so a still-running scan is answered by
    // name — it is a different fact from "the scan finished and produced nothing usable", and the
    // route must not flatten both into `protected-effect-unavailable`.
    const readiness = options.runtimeReadiness.snapshot()
    if (readiness.state === 'pending') {
      probeBranch('readiness-pending')
      return { state: 'unavailable', code: 'runtime-inventory-pending' }
    }
    if (readiness.result.kind !== 'available') {
      probeBranch('readiness-unavailable', { code: readiness.result.code })
      return { state: 'unavailable', code: 'runtime-inventory-unavailable' }
    }
    const observation = options.runtimeObservation()
    if (observation === undefined) {
      // A DIFFERENT fact from the branch above: the scan succeeded, but the observation it
      // produced is no longer usable this instant — the Host epoch moved, or it aged out
      // (ADR-0294). Naming this `runtime-inventory-unavailable` would report a healthy scan as a
      // failed one and send the reader looking in the wrong place.
      probeBranch('observation-stale')
      return { state: 'unavailable', code: 'runtime-inventory-observation-stale' }
    }

    const entry = ACTION_AUTHORITY_TABLE[intent.operation]
    if (entry === undefined) {
      probeBranch('authority-entry', { operation: intent.operation })
      return { state: 'unavailable' }
    }
    const declaring = bundle.snapshot.entries.filter(candidate => candidate.actionRequirements
      .some(action => action.actionScope === entry.actionScope))
    const requirement = declaring.length === 1 ? declaring[0] : undefined
    if (requirement === undefined) {
      probeBranch('requirement-declaration', { actionScope: entry.actionScope, declaring: declaring.length })
      return { state: 'unavailable' }
    }

    const targetSemantic = computeTargetSemanticFromRequirement(requirement, observation.descriptor)

    let revisionDigest: string | undefined
    try {
      revisionDigest = options.revisionDigest(context.matterRef, context.revisionRef)
    } catch (error) {
      const code = matterStoreFailureOf(error)
      probeBranch('revision-digest', { matterRef: context.matterRef, revisionRef: context.revisionRef, code })
      return code === undefined ? { state: 'unavailable' } : { state: 'unavailable', code }
    }
    if (revisionDigest === undefined) {
      probeBranch('revision-digest', { matterRef: context.matterRef, revisionRef: context.revisionRef })
      return { state: 'unavailable' }
    }

    const policy = loadOrganizationPolicy({ policyPath: options.authority.policyPath, readFileBytes: options.authority.readFileBytes })
    if (policy.kind !== 'loaded') {
      probeBranch('policy', { kind: policy.kind })
      return { state: 'unavailable' }
    }

    // Evaluation instant = the evidence's own observedAt (see the module header). The evidence is
    // observation-stamped, so the kernel window check stays meaningful and never tautological
    // against wall-clock drift.
    const evaluatedAt = observation.evidence.observedAt

    const providerRequest = {
      schemaVersion: 'sage.compatibility-matrix-provider-request.v2' as const,
      targetSemanticDigest: targetSemantic.targetSemanticDigest,
      runtimeDescriptorDigest: observation.descriptor.runtimeDescriptorDigest,
      evaluatedAt,
    }
    let matrix = publication.provider.resolve({ ...providerRequest, matrixId: publication.matrixId })
    if (matrix.kind !== 'available' && matrix.code === 'matrix-pair-not-found'
      && options.generationMatrixOverlay !== undefined) {
      // T19: a pair miss on the shipped artifact may be one the generation itself published
      // at materialize. The loader re-verifies the overlay bytes against the receipt the
      // observation sealed; a broken seal is its own named refusal, never a fallback guess.
      const overlay = options.generationMatrixOverlay(observation)
      if (!overlay.ok) {
        probeBranch('generation-overlay', { state: 'load-failed', code: overlay.code, reason: overlay.reason })
        return { state: 'unavailable', code: 'generation-matrix-overlay-invalid' }
      }
      if (overlay.overlay !== undefined) {
        const candidate = overlay.overlay.provider.resolve({ ...providerRequest, matrixId: overlay.overlay.matrixId })
        if (candidate.kind === 'available') {
          probeBranch('generation-overlay', {
            state: 'paired', matrixId: candidate.matrixId, generation: observation.evidence.activeGeneration,
          })
          matrix = candidate
        } else {
          probeBranch('generation-overlay', { state: 'miss', code: candidate.code, generation: observation.evidence.activeGeneration })
        }
      }
    }
    if (matrix.kind !== 'available') {
      probeBranch('matrix', {
        code: matrix.code,
        reason: matrix.reason,
        matrixId: publication.matrixId,
        targetSemanticDigest: targetSemantic.targetSemanticDigest,
        runtimeDescriptorDigest: observation.descriptor.runtimeDescriptorDigest,
        evaluatedAt,
      })
      // The provider's own named cause reaches the route. A static mismatch — e.g.
      // `matrix-pair-not-found` when the observed runtime half differs from the published one —
      // must not be flattened into the generic refusal: the caller's next step is a re-publish,
      // never another identical attempt (the admission layer grades the retryability per code).
      return { state: 'unavailable', code: matrix.code }
    }

    const issuedAt = options.now()
    const actionIntent = evidenceDigest('urn:sage:action-intent:v1:', [
      intent.operation,
      JSON.stringify(intent.candidate),
      JSON.stringify(intent.payload),
    ])
    const attemptId = `attempt:sage.${intent.requestId}`
    const targetProviderProvenanceDigest = evidenceDigest('urn:sage:compatibility-target-provenance:v1:', [
      bundle.snapshotId,
      requirement.requirementDigest,
    ])
    const targetEvidenceBody: CompatibilityTargetEvidenceBodyV2 = {
      schemaVersion: 'sage.compatibility-target-evidence.v2',
      canonicalizationVersion: 'sage.compatibility-canonical-json.v2',
      targetSemanticDigest: targetSemantic.targetSemanticDigest,
      matterId: context.matterRef,
      revisionId: context.revisionRef,
      revisionDigest,
      actionScope: entry.actionScope,
      actionIntentDigest: actionIntent,
      organizationBoundaryDigest: evidenceDigest('urn:sage:compatibility-boundary.organization:v1:', [policy.policy.policy.digest]),
      accountBoundaryDigest: evidenceDigest('urn:sage:compatibility-boundary.account:v1:', [identityPolicy.actorScopeRef]),
      resourceBoundaryDigest: evidenceDigest('urn:sage:compatibility-boundary.resource:v1:', [context.matterRef, context.revisionRef]),
      decisionDigest: evidenceDigest('urn:sage:compatibility-decision:v1:', [identityPolicy.decisionRef]),
      attemptId,
      issuedAt,
      targetProviderProvenanceDigest,
    }
    const resolved = resolveCompatibilityV2({
      evaluatedAt,
      currentRevision: {
        matterId: context.matterRef,
        revisionId: context.revisionRef,
        digest: revisionDigest,
      },
      targetSemantic,
      targetEvidence: {
        ...targetEvidenceBody,
        targetEvidenceDigest: computeTargetEvidenceDigestV2(targetEvidenceBody),
      },
      runtimeDescriptor: observation.descriptor,
      inventoryEvidence: observation.evidence,
      matrix: toCompatibilityMatrixV2ProviderResult(matrix),
    })

    if (resolved.outcome === 'equivalent') {
      // The sealed evidence this admission actually used (ADR-0288): built from the same
      // in-instant facts, carried in the fact so the persist step writes exactly these bytes.
      const built = buildSessionPromptEvaluationEvidence({
        evaluationId: `evaluation:sage.${intent.requestId}`,
        attemptId,
        matterId: context.matterRef,
        revisionId: context.revisionRef,
        revisionDigest,
        actionScope: entry.actionScope,
        actionIntentDigest: actionIntent,
        targetSemanticDigest: targetSemantic.targetSemanticDigest,
        targetEvidenceDigest: resolved.binding.targetEvidenceDigest,
        runtimeDescriptorDigest: observation.descriptor.runtimeDescriptorDigest,
        inventoryEvidenceDigest: resolved.binding.inventoryEvidenceDigest,
        inventoryProviderProvenanceDigest: observation.evidence.mainObservationProvenanceDigest,
        targetProviderProvenanceDigest,
        matrixResult: matrix,
        matchedRuleId: resolved.binding.matchedRuleId,
        matrixProviderProvenanceDigest: resolved.binding.matrixProviderProvenanceDigest,
        evaluatedAt,
        revocationSource: publication.revocationSource,
      })
      if (!built.ok) {
        probeBranch('evaluation-evidence', { reason: built.reason })
        return { state: 'unavailable' }
      }
      return {
        state: 'allowed',
        value: {
          evaluationRef: urnDigest('urn:sage:compatibility-evaluation:v1:', [
            resolved.binding.matrixId,
            resolved.binding.matchedRuleId,
            resolved.binding.targetEvidenceDigest,
            resolved.binding.inventoryEvidenceDigest,
            resolved.binding.evaluatedAt,
          ]),
          outcome: 'equivalent',
          evidence: built.evidence,
          // T19: the persist step cannot re-derive the local artifact's bytes from the
          // shipped publication — the fact carries the exact bytes the kernel resolved.
          historicalMatrix: built.historicalMatrix,
        },
      }
    }
    if (resolved.outcome === 'requires-new-revision') return { state: 'denied' }
    probeBranch('resolution', { outcome: resolved.outcome })
    return { state: 'unavailable' }
  }
}
