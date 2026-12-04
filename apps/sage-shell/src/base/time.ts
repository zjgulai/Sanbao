/**
 * The one loose timestamp guard for stored and wire records (ADR-0552): any string that
 * `Date.parse` accepts. It does not require the canonical `toISOString()` form — where that
 * exact form is part of a contract, `main/dto-validation.ts` has `isCanonicalIsoTimestamp`.
 */
export function isIso(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}
