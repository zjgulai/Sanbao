/**
 * Capability Registry Fact Records (Wave H2-Desktop / SB-Q2).
 *
 * Implements the static GATE-ADM-7D 7-dimension capability admission gate.
 * This is distinct from the runtime GATE-RUN-7D 7-dimension vector.
 */
import { freezeDeep } from '../base/freeze.js'
import { exactRecord } from './exact-record.js'
import { CAPABILITY_SEVEN_DIMENSIONS, type CapabilitySevenDimVector } from './capability-registry.js'

export type CapabilityFactRecord = CapabilitySevenDimVector

export type CapabilityFactGateFailureCode =
  | 'capability-facts-conflation-forbidden'
  | 'capability-seven-dim-invalid'

export interface CapabilityFactGateResult {
  readonly ok: boolean
  readonly code?: CapabilityFactGateFailureCode
  readonly reason?: string
  readonly record?: CapabilityFactRecord
}

/**
 * Validates a static 7-dimension capability admission fact record (GATE-ADM-7D).
 * Fails closed if dimensions are conflated or missing.
 */
export function validateCapabilityFactRecord(rawRecord: unknown): CapabilityFactGateResult {
  const rec = exactRecord(rawRecord, CAPABILITY_SEVEN_DIMENSIONS)
  if (rec === undefined) {
    return {
      ok: false,
      code: 'capability-facts-conflation-forbidden',
      reason: 'All 7 independent boolean dimensions [mounted, observed, enabled, approved, compatible, authorized, available] must be explicitly supplied without conflated keys.',
    }
  }

  for (const key of CAPABILITY_SEVEN_DIMENSIONS) {
    if (typeof rec[key] !== 'boolean') {
      return {
        ok: false,
        code: 'capability-seven-dim-invalid',
        reason: `Dimension ${key} must be a strict boolean.`,
      }
    }
  }

  return {
    ok: true,
    record: freezeDeep({
      mounted: rec.mounted as boolean,
      observed: rec.observed as boolean,
      enabled: rec.enabled as boolean,
      approved: rec.approved as boolean,
      compatible: rec.compatible as boolean,
      authorized: rec.authorized as boolean,
      available: rec.available as boolean,
    }),
  }
}
