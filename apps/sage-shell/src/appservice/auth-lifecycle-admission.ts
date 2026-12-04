/**
 * E2E-14 (ADR-0607): Device-level caller & frame admission for auth-lifecycle (`/.sage/login`,
 * `/.sage/logout`) and inactive-context local Playbook CRUD (`/.sage/playbook`).
 *
 * Binds no matter or active identity session (login/logout must stay reachable from signed-out
 * state), while failing closed whenever caller binding is missing or the privileged window
 * frame is unready or contaminated. Zero Electron imports (appservice firewall compliant).
 */

export type AuthLifecycleOperation =
  | 'auth.login'
  | 'auth.logout'
  | 'playbook.save'
  | 'playbook.update'
  | 'playbook.delete'

export interface AuthLifecyclePorts {
  readonly verifyCaller: () => Promise<
    | { readonly state: 'allowed'; readonly value: { readonly bindingRef: string } }
    | { readonly state: 'unavailable' }
  >
  readonly verifyFrame: () => Promise<
    | { readonly state: 'allowed'; readonly value: { readonly frameGeneration: number } }
    | { readonly state: 'unavailable' }
  >
}

export type AuthLifecycleAdmissionResult =
  | { readonly state: 'admitted'; readonly correlation: string; readonly frameGeneration: number }
  | {
      readonly state: 'unavailable'
      readonly operation: AuthLifecycleOperation
      readonly code: 'auth-lifecycle-unavailable'
      readonly stage: 'auth-lifecycle'
      readonly retryable: true
      readonly correlation: string
    }

export async function admitAuthLifecycle(input: {
  readonly operation: AuthLifecycleOperation
  readonly correlation: string
  readonly ports: AuthLifecyclePorts
}): Promise<AuthLifecycleAdmissionResult> {
  const unavailable = (): AuthLifecycleAdmissionResult => ({
    state: 'unavailable',
    operation: input.operation,
    code: 'auth-lifecycle-unavailable',
    stage: 'auth-lifecycle',
    retryable: true,
    correlation: input.correlation,
  })
  try {
    const caller = await input.ports.verifyCaller()
    if (caller.state !== 'allowed' || caller.value.bindingRef !== input.correlation) return unavailable()
    const frame = await input.ports.verifyFrame()
    if (frame.state !== 'allowed') return unavailable()
    return { state: 'admitted', correlation: input.correlation, frameGeneration: frame.value.frameGeneration }
  } catch {
    return unavailable()
  }
}
