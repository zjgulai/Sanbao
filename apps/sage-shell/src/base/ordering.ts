/**
 * The one string comparator for canonical ordering (ADR-0553): UTF-16 code-unit order.
 *
 * Sealed digests, attestation manifests and compatibility matrices sort keys with it, so the
 * order must be identical on every machine. `localeCompare` and `Intl.Collator` depend on the
 * runtime's locale data and must not replace it.
 */
export function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}
