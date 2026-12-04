import { compareCodeUnits } from './ordering.js'

/**
 * Canonical JSON text of a plain value (ADR-0563): object keys in code-unit order, no
 * whitespace, arrays in their own order. A value JSON cannot encode (undefined, a function,
 * a symbol) throws — a digest must never be computed over a silently dropped member.
 *
 * The bytes this returns are sealed into digests. Changing the output for any input is a
 * data-format change, not a refactor.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((member) => canonicalJson(member)).join(',')}]`
  if (typeof value !== 'object' || value === null) {
    const encoded = JSON.stringify(value)
    if (encoded === undefined) throw new TypeError('Canonical value is invalid.')
    return encoded
  }
  const record = value as Record<string, unknown>
  return `{${Object.keys(record)
    .sort(compareCodeUnits)
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`
}
