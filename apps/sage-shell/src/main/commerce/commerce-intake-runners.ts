/** W4 production runners. Local registry admission is distinct from matter read/write authority.
 *  Intake writes prepare privately, recheck both policies, then commit synchronously after the
 *  last scope/root/frame check. No caller-provided matter id or money enters this seam. */
import { randomUUID } from 'node:crypto'
import { serviceJson } from '../../appservice/errors.js'
import { admitSessionCorePrecheck, type ProtectedEffectAdmissionPorts } from '../../appservice/protected-effect-admission.js'
import type { ProjectionReadScope } from '../../appservice/projection-read-admission.js'
import type { MatterIntakeWriteOutcome, MatterIntakeWriteRequest, ProjectionReadRouteRunner } from '../../appservice/contracts.js'
import type { SageAppServiceOptions } from '../app-service-options.js'
import { matchesProjectionReadScope } from '../app-service-effects.js'
import { projectionReadScope } from '../authority/projection-read-scope.js'

const refused = (code: string): Response => serviceJson({ state: 'refused', code }, 200)

export function createCommerceIntakeRunners(
  options: SageAppServiceOptions,
  readRunner: ProjectionReadRouteRunner,
  protectedPorts: ProtectedEffectAdmissionPorts,
) {
  const matterIntakeScan = async (): Promise<Response> => {
    const scope = projectionReadScope.current()
    if (scope === undefined || matchesProjectionReadScope(options, scope) !== 'allowed') return refused('matter-intake-scope-required')
    return serviceJson(options.matterIntakeScanLocal?.() ?? { state: 'refused', code: 'matter-intake-unavailable' }, 200)
  }

  const matterIntakeWrite = async (request: MatterIntakeWriteRequest): Promise<Response> => {
    const operation = request.action === 'clip-archive' ? 'matter.intake.clip-archive' : 'matter.intake.downloads-import'
    const binding = options.callerBinding
    const correlation = binding?.correlation ?? randomUUID()
    if (options.activeMatterContext?.snapshot() == null) return refused('no-active-matter')
    if (options.identityFreshness === undefined || (await options.identityFreshness()).state !== 'fresh') return refused('matter-intake-identity-not-fresh')
    const root = options.rootEligibility?.admit()
    if (root === undefined || root.state !== 'admitted') return refused('matter-intake-root-unavailable')
    const intent = { family: 'session-core' as const, requestId: randomUUID(), operation, candidate: { kind: 'active-session' as const }, payload: { action: request.action } }
    const precheck = await admitSessionCorePrecheck({ intent, correlation, ports: protectedPorts })
    if (precheck.state !== 'allowed' || precheck.context === undefined) return refused(precheck.state === 'allowed' ? 'matter-intake-scope-required' : precheck.code)
    const admitted = precheck.context
    let commit: (() => MatterIntakeWriteOutcome) | undefined
    let captured: ProjectionReadScope | undefined
    const prepared = await readRunner({ operation: 'matter.intake.prepare', candidate: { kind: 'active-matter' } }, async (scope) => {
      if (scope === null || scope.matterRef !== admitted.matterRef || scope.sessionRef !== admitted.sessionRef
        || scope.revisionRef !== admitted.revisionRef || String(scope.contextGeneration) !== admitted.generation) {
        return refused('matter-intake-context-stale')
      }
      captured = scope
      const candidate = options.matterIntakePrepare?.(request, scope)
      if (candidate === undefined) return refused('matter-intake-unavailable')
      if (typeof candidate !== 'function') return serviceJson(candidate, 200)
      commit = candidate
      return serviceJson({ state: 'prepared' }, 200)
    })
    if (prepared.state !== 'read') return refused(prepared.code)
    if (commit === undefined || captured === undefined) return prepared.value instanceof Response ? prepared.value : refused('matter-intake-unavailable')
    // Re-check write policy after read preparation; authority can change while async readers run.
    const repeated = await admitSessionCorePrecheck({ intent, correlation, ports: protectedPorts })
    if (repeated.state !== 'allowed' || repeated.context?.generation !== admitted.generation
      || repeated.context?.matterRef !== admitted.matterRef || repeated.context?.sessionRef !== admitted.sessionRef) {
      return refused('matter-intake-context-stale')
    }
    const currentRoot = options.rootEligibility?.admit(root.snapshot.generation)
    if (currentRoot?.state !== 'admitted' || matchesProjectionReadScope(options, captured) !== 'allowed') return refused('matter-intake-context-stale')
    // No await between the last checks and the synchronous commit.
    const result = projectionReadScope.run(captured, commit)
    if (matchesProjectionReadScope(options, captured) !== 'allowed') return refused('matter-intake-context-stale')
    return serviceJson(result, 200)
  }
  return { matterIntakeScan, matterIntakeWrite }
}
