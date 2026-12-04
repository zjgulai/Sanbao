import { describe, expect, it } from 'vitest'

import { createDeviceAuthFacade } from '../src/main/authority/device-auth-facade.js'

describe('BR-71 device authentication facade', () => {
  it('answers device status while business stays gated until the root is active', () => {
    let active = false
    const facade = createDeviceAuthFacade({ isRootActive: () => active, isSignedIn: () => true })
    expect(facade.status()).toEqual({ signedIn: true, business: { state: 'unavailable', code: 'root-not-activated' } })
    active = true
    expect(facade.status()).toEqual({ signedIn: true, business: { state: 'available' } })
  })

  it('revokes business availability on sign-out and identity loss through the same path', () => {
    const facade = createDeviceAuthFacade({ isRootActive: () => true, isSignedIn: () => true })
    expect(facade.businessGate()).toEqual({ state: 'available' })
    facade.endSession('identity-lost')
    expect(facade.lastEndReason()).toBe('identity-lost')
    expect(facade.businessGate()).toEqual({ state: 'unavailable', code: 'root-not-activated' })
    expect(facade.status().signedIn).toBe(false)

    const second = createDeviceAuthFacade({ isRootActive: () => true, isSignedIn: () => true })
    second.endSession('sign-out')
    expect(second.businessGate()).toEqual({ state: 'unavailable', code: 'root-not-activated' })
    expect(second.lastEndReason()).toBe('sign-out')
  })

  it('never reports business availability for a signed-out device even with an active root', () => {
    const facade = createDeviceAuthFacade({ isRootActive: () => true, isSignedIn: () => false })
    expect(facade.status().signedIn).toBe(false)
    // Root active + device signed out: the identity layer owns the refusal, not this gate.
    expect(facade.businessGate()).toEqual({ state: 'available' })
  })

  it('re-arms business availability when a new device sign-in completes', () => {
    const facade = createDeviceAuthFacade({ isRootActive: () => true, isSignedIn: () => true })
    facade.endSession('sign-out')
    expect(facade.businessGate()).toEqual({ state: 'unavailable', code: 'root-not-activated' })
    facade.beginSession()
    expect(facade.lastEndReason()).toBeNull()
    expect(facade.businessGate()).toEqual({ state: 'available' })
  })
})
