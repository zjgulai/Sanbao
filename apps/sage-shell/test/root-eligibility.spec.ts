import { describe, expect, it } from 'vitest'

import { createRootEligibility } from '../src/base/root-eligibility.js'

describe('BR-72 root eligibility and access generation', () => {
  it('refuses business before any root is active', () => {
    const gate = createRootEligibility()
    expect(gate.admit()).toEqual({ state: 'refused', code: 'root-not-eligible' })
    expect(gate.current()).toBeNull()
  })

  it('admits the active root and returns the generation it produced', () => {
    const gate = createRootEligibility()
    const snapshot = gate.activate('/data/root')
    expect(gate.admit()).toEqual({ state: 'admitted', snapshot })
    expect(gate.admit(snapshot.generation)).toEqual({ state: 'admitted', snapshot })
  })

  it('refuses stale generations after invalidation and re-activation', () => {
    const gate = createRootEligibility()
    const first = gate.activate('/data/root')
    gate.invalidate()
    expect(gate.admit(first.generation)).toEqual({ state: 'refused', code: 'root-not-eligible' })
    const second = gate.activate('/data/root')
    expect(second.generation).toBeGreaterThan(first.generation)
    // A caller still holding the previous generation gets a named refusal, never old data.
    expect(gate.admit(first.generation)).toEqual({ state: 'refused', code: 'root-generation-stale' })
    expect(gate.admit(second.generation)).toEqual({ state: 'admitted', snapshot: second })
  })

  it('bumps the generation on every activation, even for the same root', () => {
    const gate = createRootEligibility()
    const a = gate.activate('/data/root')
    const b = gate.activate('/data/root')
    expect(b.generation).toBe(a.generation + 1)
  })
})
