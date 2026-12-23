import { describe, expect, it } from 'vitest'
import { validateCapabilityFactRecord } from '../src/security/capability-facts.js'

describe('GATE-ADM-7D: Capability Fact Record Validation', () => {
  it('validates a correct 7-dimension record', () => {
    const valid = {
      mounted: true,
      observed: true,
      enabled: true,
      approved: true,
      compatible: true,
      authorized: true,
      available: true,
    }
    const result = validateCapabilityFactRecord(valid)
    expect(result.ok).toBe(true)
    expect(result.record).toEqual(valid)
  })

  it('fails closed on conflated input', () => {
    const conflated = { isAdmitted: true }
    const result = validateCapabilityFactRecord(conflated)
    expect(result.ok).toBe(false)
    expect(result.code).toBe('capability-facts-conflation-forbidden')
  })

  it('fails closed on missing dimensions', () => {
    const partial = {
      mounted: true,
      observed: true,
      enabled: true,
    }
    const result = validateCapabilityFactRecord(partial)
    expect(result.ok).toBe(false)
    expect(result.code).toBe('capability-facts-conflation-forbidden')
  })

  it('fails closed on non-boolean values', () => {
    const invalidType = {
      mounted: true,
      observed: true,
      enabled: true,
      approved: true,
      compatible: true,
      authorized: 'true',
      available: true,
    }
    const result = validateCapabilityFactRecord(invalidType)
    expect(result.ok).toBe(false)
    expect(result.code).toBe('capability-seven-dim-invalid')
  })
})
