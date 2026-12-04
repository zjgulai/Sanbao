/**
 * The non-empty-string type guard (ADR-0565): a string of at least one character.
 * Empty string is not a value in the Sage contracts — an absent field is absent,
 * a present-but-empty one is malformed input.
 */
export function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}
