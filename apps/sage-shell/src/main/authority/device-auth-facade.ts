/** BR-71 (RG09): the device-authentication facade.
 *
 *  Device-level authentication (sign-in state, identity loss, sign-out) is one path and never
 *  opens the business data root. Business availability is a separate answer: until the root is
 *  activated, every business caller gets a named `root-not-activated` refusal. Root activation,
 *  drain and lock release belong to BR-69/73–75; this module only defines the gate so routes can
 *  ask one question (BR-72 wires the routes).
 */

export type BusinessGate = { readonly state: 'available' } | { readonly state: 'unavailable', readonly code: 'root-not-activated' }

export interface DeviceAuthStatus {
  readonly signedIn: boolean
  readonly business: BusinessGate
}

export interface DeviceAuthFacadeDeps {
  /** True only after the canonical root has been activated for this process. */
  readonly isRootActive: () => boolean
  /** Device-level sign-in fact; never derives from the business root. */
  readonly isSignedIn: () => boolean
}

export interface DeviceAuthFacade {
  readonly status: () => DeviceAuthStatus
  readonly businessGate: () => BusinessGate
  /** Sign-out and identity loss converge here so both revoke business availability identically. */
  readonly endSession: (reason: 'sign-out' | 'identity-lost') => void
  /** A new device-level sign-in clears the ended latch so an already-active root serves business again. */
  readonly beginSession: () => void
  readonly lastEndReason: () => 'sign-out' | 'identity-lost' | null
}

export function createDeviceAuthFacade(deps: DeviceAuthFacadeDeps): DeviceAuthFacade {
  let ended: 'sign-out' | 'identity-lost' | null = null
  const businessGate = (): BusinessGate => {
    // A lost or ended session revokes business availability even if the root is active.
    if (ended !== null || !deps.isRootActive()) return { state: 'unavailable', code: 'root-not-activated' }
    return { state: 'available' }
  }
  return {
    status: () => ({ signedIn: ended === null && deps.isSignedIn(), business: businessGate() }),
    businessGate,
    endSession: (reason) => { ended = reason },
    beginSession: () => { ended = null },
    lastEndReason: () => ended,
  }
}
