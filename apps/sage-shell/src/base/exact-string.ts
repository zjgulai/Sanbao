/**
 * The strict string extraction primitive (ADR-0566): a string is accepted only when it is
 * non-empty, carries no leading or trailing whitespace, fits the caller's length cap and
 * matches the caller's pattern. Anything else is `undefined` — never a trimmed or truncated
 * copy, because a security kernel must validate what was written, not a repaired version of it.
 */
export function exactString(value: unknown, pattern?: RegExp, maxLength?: number): string | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.trim() !== value) return undefined
  if (maxLength !== undefined && value.length > maxLength) return undefined
  if (pattern !== undefined && !pattern.test(value)) return undefined
  return value
}
