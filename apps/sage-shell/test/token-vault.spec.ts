import { describe, expect, it } from 'vitest'
import { createTokenVault } from '../src/main/authority/token-vault.js'
import type { VaultSession } from '../src/main/authority/token-vault.js'

const SESSION: VaultSession = {
  accessToken: 'at',
  idToken: 'it',
  displayName: 'Alice',
  identityHandle: 'h-1',
  issuer: 'https://issuer.example/oidc',
  authenticatedAt: '2027-01-15T08:00:00.000Z',
  expiresAt: '2027-01-15T09:00:00.000Z',
}

function makeVault() {
  let minted = 0
  let flows = 0
  const vault = createTokenVault({
    mintSessionRef: () => {
      minted += 1
      return `session-ref-${String(minted)}`
    },
    mintFlowRef: () => {
      flows += 1
      return `flow-${String(flows)}`
    },
  })
  return { vault, mintedRefs: () => minted }
}

const begin = (vault: ReturnType<typeof makeVault>['vault']): string => {
  const flow = vault.beginPending()
  expect(flow).not.toBeNull()
  return flow!
}

describe('TokenVault', () => {
  it('starts signed-out with null displayName', () => {
    const { vault } = makeVault()
    expect(vault.status()).toBe('signed-out')
    expect(vault.snapshot()).toEqual({ status: 'signed-out', displayName: null })
  })

  it('transitions signed-out → pending → signed-in and back', () => {
    const { vault } = makeVault()
    const flow = begin(vault)
    expect(vault.status()).toBe('pending')
    expect(vault.signIn(flow, SESSION)).toBe(true)
    expect(vault.snapshot()).toEqual({ status: 'signed-in', displayName: 'Alice' })
    vault.signOut()
    expect(vault.snapshot()).toEqual({ status: 'signed-out', displayName: null })
    expect(vault.status()).toBe('signed-out')
  })

  it('allows only one pending flow at a time', () => {
    const { vault } = makeVault()
    expect(begin(vault)).toBe('flow-1')
    expect(vault.beginPending()).toBeNull()
  })

  it('recovers to signed-out after a failed pending (explicit reset)', () => {
    const { vault } = makeVault()
    vault.beginPending()
    vault.signOut() // adapter failure path uses signOut as reset
    expect(vault.status()).toBe('signed-out')
    expect(vault.beginPending()).toBe('flow-2')
  })

  it('rejects beginPending when already signed-in (spec §4.1: logout required first)', () => {
    const { vault } = makeVault()
    const flow = begin(vault)
    expect(vault.signIn(flow, SESSION)).toBe(true)
    expect(vault.beginPending()).toBeNull()
    expect(vault.status()).toBe('signed-in')
  })

  it('refuses signIn after a sign-out during a pending flow (logout wins, no resurrection)', () => {
    const { vault } = makeVault()
    const flow = begin(vault)
    vault.signOut() // the user logs out while the browser flow is still in flight
    expect(vault.signIn(flow, SESSION)).toBe(false)
    expect(vault.snapshot()).toEqual({ status: 'signed-out', displayName: null })
  })

  it('refuses a callback that belongs to an older flow, never consuming the newer pending one', () => {
    const { vault } = makeVault()
    const stale = begin(vault)
    vault.signOut()
    const current = begin(vault)
    expect(vault.signIn(stale, SESSION)).toBe(false)
    expect(vault.status()).toBe('pending')
    expect(vault.signIn(current, SESSION)).toBe(true)
  })

  it('refuses a second signIn once signed-in (only one session write per pending)', () => {
    const { vault } = makeVault()
    const flow = begin(vault)
    expect(vault.signIn(flow, SESSION)).toBe(true)
    expect(vault.signIn(flow, { ...SESSION, accessToken: 'at2', idToken: 'it2', displayName: 'Mallory', identityHandle: 'h-2' })).toBe(false)
    expect(vault.snapshot()).toEqual({ status: 'signed-in', displayName: 'Alice' })
  })

  it('exposes the session context only via the main-internal accessor (WT-02B.2C / 2E)', () => {
    const { vault } = makeVault()
    expect(vault.identitySession()).toBeNull()
    const flow = begin(vault)
    vault.signIn(flow, SESSION)
    expect(vault.identitySession()).toEqual({
      sessionRef: 'session-ref-1',
      identityHandle: 'h-1',
      issuer: 'https://issuer.example/oidc',
      authenticatedAt: '2027-01-15T08:00:00.000Z',
      expiresAt: '2027-01-15T09:00:00.000Z',
    })
    // The renderer-facing snapshot must never carry the handle, issuer or refs.
    expect(vault.snapshot()).toEqual({ status: 'signed-in', displayName: 'Alice' })
    expect(Object.keys(vault.snapshot()).sort()).toEqual(['displayName', 'status'])
    vault.signOut()
    expect(vault.identitySession()).toBeNull()
  })

  it('keeps refresh material in main memory only and advances it through a lease CAS', () => {
    const { vault } = makeVault()
    const flow = begin(vault)
    expect(vault.signIn(flow, { ...SESSION, refreshToken: 'rt-1' })).toBe(true)
    const lease = vault.sessionLease()
    expect(lease).toEqual({ sessionRef: 'session-ref-1', epoch: 1 })
    // Refresh material is reachable only through the main-internal accessor.
    expect(vault.refreshMaterial()).toMatchObject({ refreshToken: 'rt-1', idToken: 'it' })
    expect(JSON.stringify(vault.snapshot())).not.toContain('rt-1')
    expect(JSON.stringify(vault.identitySession())).not.toContain('rt-1')

    expect(vault.commitRefresh(lease!, {
      accessToken: 'at-2',
      idToken: 'it-2',
      refreshToken: 'rt-2',
      expiresAt: '2027-01-15T10:00:00.000Z',
    })).toBe(true)
    // Every accepted refresh mints a new sessionRef; the old lease is spent.
    expect(vault.sessionLease()).toEqual({ sessionRef: 'session-ref-2', epoch: 2 })
    expect(vault.refreshMaterial()).toMatchObject({ refreshToken: 'rt-2', idToken: 'it-2' })
    expect(vault.commitRefresh(lease!, {
      accessToken: 'at-3', idToken: 'it-3', expiresAt: '2027-01-15T11:00:00.000Z',
    })).toBe(false)
    expect(vault.sessionLease()?.sessionRef).toBe('session-ref-2')
  })

  it('never lets a stale lease clear or overwrite a newer session', () => {
    const { vault } = makeVault()
    expect(vault.signIn(begin(vault), SESSION)).toBe(true)
    const stale = vault.sessionLease()!
    vault.signOut()
    expect(vault.clearIfCurrent(stale)).toBe(false)
    expect(vault.commitRefresh(stale, {
      accessToken: 'x', idToken: 'x', expiresAt: '2027-01-15T10:00:00.000Z',
    })).toBe(false)
    expect(vault.status()).toBe('signed-out')

    // A newer sign-in invalidates the previous lease as well.
    expect(vault.signIn(begin(vault), SESSION)).toBe(true)
    const current = vault.sessionLease()!
    vault.signOut()
    expect(vault.signIn(begin(vault), SESSION)).toBe(true)
    expect(vault.commitRefresh(current, {
      accessToken: 'y', idToken: 'y', expiresAt: '2027-01-15T12:00:00.000Z',
    })).toBe(false)
    expect(vault.clearIfCurrent(current)).toBe(false)
    expect(vault.status()).toBe('signed-in')
    expect(vault.clearIfCurrent(vault.sessionLease()!)).toBe(true)
    expect(vault.status()).toBe('signed-out')
  })

  it('mints a fresh sessionRef per accepted signIn and never for rejected ones', () => {
    const { vault, mintedRefs } = makeVault()
    expect(vault.signIn(begin(vault), SESSION)).toBe(true)
    expect(vault.identitySession()?.sessionRef).toBe('session-ref-1')
    vault.signOut()
    expect(vault.signIn(begin(vault), SESSION)).toBe(true)
    expect(vault.identitySession()?.sessionRef).toBe('session-ref-2')
    vault.signOut()
    expect(mintedRefs()).toBe(2)

    // A signIn outside `pending` is rejected and must not mint a ref.
    expect(vault.signIn('flow-9', SESSION)).toBe(false)
    expect(mintedRefs()).toBe(2)
  })
})
