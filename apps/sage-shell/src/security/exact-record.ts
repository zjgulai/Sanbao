/**
 * The one strict record extraction primitive for security kernels (ADR-0570): every required key
 * must be present, no key outside required + optional may appear, and the record itself must pass
 * `inspectPlainRecord` (non-proxy, `Object.prototype`, string-only enumerable value properties).
 * Returns the inspected values in insertion order.
 */
import { inspectPlainRecord } from './inspect-plain-record.js'

export function exactRecord(
  value: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[] = [],
): Readonly<Record<string, unknown>> | undefined {
  const snapshot = inspectPlainRecord(value)
  if (snapshot === undefined) return undefined
  const allowed = new Set([...requiredKeys, ...optionalKeys])
  if (
    requiredKeys.some((key) => !snapshot.keys.includes(key)) ||
    snapshot.keys.some((key) => !allowed.has(key))
  ) return undefined
  return snapshot.values
}
